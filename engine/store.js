/* ==========================================================================
   配置存档层
   - 任何来源（localStorage / 导入文件 / URL）的数据都要先过 normalize()
   - normalize 做三件事：字段兜底、类型纠正、与当前数据版本做交叉校验
   - 存储不可用时（隐私模式 / file:// 限制）自动降级为内存，功能不中断
   ========================================================================== */
(function () {
  const D = window.DESKRAWL_DATA || {};
  const KEY_SAVES = 'deskrawl.lab.saves.v2';
  const KEY_DRAFT = 'deskrawl.lab.draft.v2';
  const KEY_NOTES = 'deskrawl.lab.pending.v2';    // 证据台账登记（证据记录，不进引擎）
  const KEY_NOTES_V1 = 'deskrawl.lab.pending.v1';  // 旧未决项裁决（只读一次，用于迁移提示）
  const KEY_SOLVE = 'deskrawl.lab.solve.v1';      // 最优解缓存（数据版本变更即失效）
  const KEY_PREF = 'deskrawl.lab.pref.v1';        // UI 偏好（引导条关闭状态等）
  const MAX_SAVES = 40;
  const MAX_SOLVES = 40;
  const MAX_SNAPSHOTS = 12;   // C3：组合快照上限，按 ts 淘汰最旧

  const GEAR_KEYS = ['dps', 'speed', 'main', 'cc', 'cd', 'as', 'ele', 'type', 'all', 'vsElite', 'vsVuln', 'manaMax', 'regen', 'costRed', 'flat', 'cdr', 'weaponDamage'];
  const CLASS_KEYS = Object.keys(D.CLASSES || {});
  const ELEMENTS = Object.keys(D.ELEMENTS || {});
  const TYPES = ['basic', 'strong', 'special'];
  const VS_KEYS = ['elite', 'vulnerable', 'healthy', 'injured', 'slowed', 'immobilized', 'bleeding', 'poisoned', 'burning', 'distant'];
  /* 稀有度档位从 truth/rarity.json 投影（D.RARITY）派生，不再手写数组 */
  const RARITY = D.RARITY || {};
  const EQ_RARITIES = RARITY.equipment.order;
  const MINION_RARITIES = RARITY.minionGear.order;
  const normRarity = (v) => {
    if (v == null) return v;
    const k = String(v);
    return (RARITY.aliases && RARITY.aliases[k]) || k;
  };
  const MAX_ROLL = RARITY.maxRoll;
  const zeroMap = keys => keys.reduce((o, k) => (o[k] = 0, o), {});
  const sanitizeMap = (v, keys, fallback) => {
    const out = Object.assign({}, fallback || zeroMap(keys));
    if (!v || typeof v !== 'object') return out;
    // 缺键时 num() 会拿 undefined 当默认值，算出 NaN（旧档只有部分 vsBonus 就会让
    // 8 个条件伤变成 NaN，一路流到角色页输入框与引擎）。缺键按 0 补。
    keys.forEach(k => {
      const d = (typeof out[k] === 'number' && isFinite(out[k])) ? out[k] : 0;
      out[k] = num(v[k], d, 0, 100000);
    });
    return out;
  };

  /* ---------------------------------------------------------------- storage */
  function probe() {
    try {
      const k = '__probe__';
      window.localStorage.setItem(k, '1');
      window.localStorage.removeItem(k);
      return true;
    } catch (e) { return false; }
  }
  const hasLS = typeof window !== 'undefined' && probe();
  const mem = Object.create(null);

  const raw = {
    get(k) {
      try { return hasLS ? window.localStorage.getItem(k) : (k in mem ? mem[k] : null); }
      catch (e) { return null; }
    },
    set(k, v) {
      try {
        if (hasLS) window.localStorage.setItem(k, v);
        else mem[k] = v;
        return true;
      } catch (e) {
        mem[k] = v;                       // 配额满 / 被禁用时退到内存
        return false;
      }
    },
    del(k) {
      try { if (hasLS) window.localStorage.removeItem(k); } catch (e) { }
      delete mem[k];
    }
  };

  const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } };

  /* ---------------------------------------------------------------- coercion */
  const num = (v, d, min, max) => {
    let n = typeof v === 'number' ? v : parseFloat(v);
    if (!isFinite(n)) n = d;
    if (min != null) n = Math.max(min, n);
    if (max != null) n = Math.min(max, n);
    return n;
  };
  const int = (v, d, min, max) => Math.round(num(v, d, min, max));
  const pick = (v, list, d) => (list.indexOf(v) >= 0 ? v : d);
  const bool = (v, d) => (typeof v === 'boolean' ? v : (v === 1 || v === '1' ? true : (v === 0 || v === '0' ? false : !!d)));
  const arr = (v) => (Array.isArray(v) ? v : []);

  const PRESETS = (window.Engine && window.Engine.GEAR_PRESETS) || {};
  const BASE_GEAR = (window.Engine && window.Engine.BASE_GEAR) || PRESETS.mid || {};

  function defaultGear(preset) {
    // 旧 preset（起步/中配/毕业）已废弃：默认只给「装备之外」的基础面板，
    // 装备本体由 gearBuild 的 12 件逐件词条提供，两者在 affix.buildGear 中加算。
    const p = BASE_GEAR;
    const g = {};
    GEAR_KEYS.forEach(k => { g[k] = typeof p[k] === 'number' ? p[k] : 0; });
    g.name = p.name || '基础面板（非装备）';
    g.weaponDamage = typeof p.weaponDamage === 'number' ? p.weaponDamage : null;
    // 元素/类型/条件伤不再互斥：标量字段仅兼容旧档，真正使用这三张映射
    g.eleBonus = Object.assign(zeroMap(ELEMENTS), p.eleBonus || {});
    g.typeBonus = Object.assign(zeroMap(TYPES), p.typeBonus || {});
    g.vsBonus = Object.assign(zeroMap(VS_KEYS), p.vsBonus || {});
    return g;
  }

  /* 该职业的兜底技能组：取前三类各第一个；特殊技能只有一个时第二槽留空（不重复带） */
  function fallbackSkills(classKey) {
    const c = D.CLASSES[classKey] || {};
    const b = (c.basics || [])[0], s = (c.strongs || [])[0], sp = (c.specials || [])[0], sp2 = (c.specials || [])[1];
    return { basic: b && b.id, strong: s && s.id, special1: sp && sp.id, special2: (sp2 && sp2.id) || '' };
  }

  /* 技能槽规范化：
     - 显式 '' / null / 'none' = 该槽不装备（留空）；用于"为提高周期伤害不带技能"
     - 未提供该键（旧存档）才回退到职业默认；无效 id 也回退
     - 特殊技能双向去重：两个特殊槽不得装备同一个技能 */
  function sanitizeSkills(classKey, v) {
    const c = D.CLASSES[classKey] || {};
    const pool = { basic: (c.basics || []).map(a => a.id), strong: (c.strongs || []).map(a => a.id), special1: (c.specials || []).map(a => a.id), special2: (c.specials || []).map(a => a.id) };
    const fb = fallbackSkills(classKey);
    const out = {};
    ['basic', 'strong', 'special1', 'special2'].forEach(k => {
      const has = v && Object.prototype.hasOwnProperty.call(v, k);
      const want = has ? v[k] : undefined;
      if (want === '' || want === null || want === 'none') out[k] = '';       // 显式留空
      else if (pool[k].indexOf(want) >= 0) out[k] = want;                      // 合法技能
      else out[k] = fb[k] || '';                                              // 缺省/无效回退
    });
    // 双向去重：特殊槽 2 与特殊槽 1 相同则换一个，换不到则留空（绝不重复带）
    if (out.special1 && out.special2 && out.special1 === out.special2) {
      out.special2 = pool.special2.find(x => x !== out.special1) || '';
    }
    return out;
  }

  function sanitizeTalents(classKey, v) {
    const c = D.CLASSES[classKey] || {};
    const defs = {};
    (c.talents || []).forEach(row => (row.items || []).forEach(t => { defs[t.id] = t.max || 1; }));
    const out = {};
    let total = 0;
    if (!v || typeof v !== 'object') return out;
    Object.keys(v).forEach(k => {
      if (!(k in defs)) return;                       // 数据版本变了之后清掉不存在的天赋
      const n = int(v[k], 0, 0, defs[k]);
      if (n > 0) { out[k] = n; total += n; }
    });
    // 点数超上限（换版本/手改文件）时按比例截断，避免引擎按超配算
    const CAP = 70;   // 与 solver.js BUDGET、engine.js autoTalents 保持一致
    if (total > CAP) {
      let left = CAP;
      const keys = Object.keys(out).sort((a, b) => out[b] - out[a]);
      keys.forEach(k => { const keep = Math.min(out[k], left); left -= keep; if (keep > 0) out[k] = keep; else delete out[k]; });
    }
    return out;
  }

  /* 数字部位 → 中文部位名（与 data.js LEGENDARIES.slot 对齐；披风 slot 11 无传奇） */
  const SLOT_ZH = { 1: '武器', 2: '头盔', 3: '胸甲', 4: '护腿', 5: '靴子', 6: '腰带', 7: '戒指', 8: '项链', 9: '手套', 10: '肩甲', 11: '披风' };

  /* 传奇身份属于装备：从 12 件台账派生「当前生效的传奇」。
     判定只有一份实现：Engine.deriveLegendaries（app / 求解器 / CLI 同源，见 engine.js）。
     部位不符 / 职业不符 / 同部位超上限 / 重复 / 卸下件 / 有身份无词条全由它决定，这里只委托。 */
  function legsFromGearBuild(gb, classKey) {
    return window.Engine.deriveLegendaries(gb, classKey);
  }

  /* 旧档迁移：以前传奇是一串独立特效 id，现在必须落到具体那一件装备上 */
  function migrateLegsToGear(gb, ids, classKey) {
    if (!gb || !Array.isArray(gb.slots) || !ids.length) return gb;
    const byId = {};
    (D.LEGENDARIES || []).forEach(L => { byId[L.id] = L; });
    const cnt = {};
    ids.forEach(id => {
      const L = byId[id];
      if (!L) return;
      if (L.cls && L.cls.indexOf(classKey) < 0) return;
      if (L.slot === '披风' || L.slot === '仆从装备') return;
      const cap = L.slot === '戒指' ? 2 : 1;
      if ((cnt[L.slot] || 0) >= cap) return;
      const hit = gb.slots.find(s => s && !s.leg && s.slot !== 11
        && SLOT_ZH[s.slot] === L.slot
        && s.rarity !== 'divine' && s.rarity !== 'ancientDivine');
      if (!hit) return;
      hit.leg = id;
      cnt[L.slot] = (cnt[L.slot] || 0) + 1;
    });
    return gb;
  }

  function sanitizeLegendaries(classKey, v) {
    const list = arr(v);
    const byId = {};
    ((D.LEGENDARIES) || []).forEach(L => { byId[L.id] = L; });
    const out = [];
    const slotCount = {};
    list.forEach(id => {
      const L = byId[id];
      if (!L) return;                                  // 不存在的传奇直接丢
      if (L.cls && L.cls.indexOf(classKey) < 0) return; // 职业限定不符
      const cap = L.slot === '戒指' ? 2 : 1;
      slotCount[L.slot] = slotCount[L.slot] || 0;
      if (slotCount[L.slot] >= cap) return;
      slotCount[L.slot]++;
      if (out.indexOf(id) < 0) out.push(id);
    });
    return out;
  }

  /* 主装备 gearBuild（目标装分生成）：结构较深，宽松校验防类型污染即可 */
  function sanitizeGearBuild(v) {
    if (!v || typeof v !== 'object') return null;
    const out = JSON.parse(JSON.stringify(v));
    out.ilvl = int(out.ilvl, 700, 100, 1200);
    out.rarity = pick(normRarity(out.rarity), EQ_RARITIES, 'legendary');
    out.roll = num(out.roll, 1, 0.5, MAX_ROLL);
    if (Array.isArray(out.slots)) {
      out.slots = out.slots.slice(0, 12).map(s => {
        const item = s && typeof s === 'object' ? s : {};
        const roll = num(item.roll, out.roll, 0.5, MAX_ROLL);
        const main = arr(item.main).slice(0, 6).map(x => int(x, 0, 0, 70));
        const secondary = arr(item.secondary).slice(0, 4).map(x => int(x, 0, 0, 70));
        const rawMainRolls = arr(item.mainRolls), rawSecRolls = arr(item.secondaryRolls);
        const capSock = (D.GEMS && D.GEMS.SLOT_CAP && D.GEMS.SLOT_CAP[item.slot]) || 0;
        return {
          key: typeof item.key === 'string' ? item.key : '',
          type: typeof item.type === 'string' ? item.type.slice(0, 16) : '',
          slot: int(item.slot, 1, 1, 11),
          // 卸下：这件不属于角色，数值/特效/宝石都不参与计算
          none: !!item.none,
          rarity: item.rarity ? pick(normRarity(item.rarity), EQ_RARITIES, out.rarity) : out.rarity,
          divineId: typeof item.divineId === 'string' ? item.divineId : '',
          main,
          secondary,
          // 逐词条独立掷骰系数（与 main/secondary 位置一一对应；缺省回退到整件 roll）
          mainRolls: main.map((_, i) => num(rawMainRolls[i], roll, 0.5, MAX_ROLL)),
          secondaryRolls: secondary.map((_, i) => num(rawSecRolls[i], roll, 0.5, MAX_ROLL)),
          roll,
          ilvl: item.ilvl != null ? int(item.ilvl, out.ilvl, 100, 1200) : undefined,
          blackMist: !!item.blackMist,
          ancient: !!item.ancient,
          leg: typeof item.leg === 'string' ? item.leg.slice(0, 40) : '',  // 传奇身份（合法性与部位校验在 normalize）
          // 部位自带主词条（武器 伤害/速度、防具 护甲）。没有这个键 = 未填，不参与计算。
          base: sanitizeItemBase(item.base),
          // 该件自己的孔位数（0..部位上限）；缺省表示旧数据，由引擎回退到部位上限
          sockets: item.sockets != null ? Math.max(0, Math.min(capSock, int(item.sockets, 0, 0, capSock))) : undefined
        };
      }).filter(s => s.slot >= 1);
    }
    return out;
  }

  /* 单件装备的主词条：只认 damage/speed/armor 三个键，其余一律丢掉。
     0 / 负数一律清掉——「伤害 0」会让引擎把整站 DPS 归零，必须当未填处理。
     空对象 / 全空 → undefined（存档里不写无意义的 {}）。 */
  function sanitizeItemBase(v) {
    if (!v || typeof v !== 'object') return undefined;
    const o = {};
    const put = (k, raw, lo, hi) => {
      if (raw == null) return;
      const n = num(raw, 0, lo, hi);
      if (n > 0) o[k] = n;
    };
    put('damage', v.damage, 0, 1e6);
    put('speed', v.speed, 0.2, 4);
    put('armor', v.armor, 0, 1e6);
    return Object.keys(o).length ? o : undefined;
  }

  /* 仆从装备：独立单槽、不分部位、没有主词条；只有稀有(2 条) / 传奇(3 条) / 远古传奇(满掷 3 条) / 黑雾(3 槽)。
     旧档的 { slots:[{slot, main, secondary}] } 自动迁移成合并后的 affixes 列表。 */
  function sanitizeMinionGearBuild(v) {
    if (!v || typeof v !== 'object') return null;
    const AF = window.AffixMath;
    const model = (AF && AF.MINION_GEAR) || { rarities: {} };
    const rarity = pick(normRarity(v.rarity), MINION_RARITIES, 'legendary');
    const tier = (model.rarities && model.rarities[rarity]) || {};
    const cap = Number(tier.affixes) || 0;
    let raw = arr(v.affixes);
    if (!raw.length && Array.isArray(v.slots)) {
      // 旧档：把逐部位的主/副词条按顺序合并
      v.slots.forEach(sl => { if (!sl) return; raw = raw.concat(arr(sl.main), arr(sl.secondary)); });
    }
    const affixes = [];
    raw.forEach(x => {
      const st = int(x, -1, 0, 70);
      if (st >= 0 && affixes.indexOf(st) < 0) affixes.push(st);
    });
    const ilvl = int(v.ilvl, 700, 100, 1000);
    const roll = num(v.roll, tier.roll === 'max' ? MAX_ROLL : 1, 0.5, MAX_ROLL);
    const finalAffixes = affixes.slice(0, cap);
    const rawRolls = arr(v.affixRolls);
    const affixRolls = finalAffixes.map((_, i) => num(rawRolls[i], roll, 0.5, MAX_ROLL));
    const item = { minion: true, rarity, ilvl, roll, affixes: finalAffixes, affixRolls };
    return {
      name: '仆从装备',
      minion: true, ilvl, rarity, roll,
      classKey: typeof v.classKey === 'string' ? v.classKey : '',
      element: typeof v.element === 'string' ? v.element : '',
      slots: [item]
    };
  }

  function sanitizeEnemy(v, diff, fallbackName) {
    const e = v && typeof v === 'object' ? v : {};
    const baseHp = num(e.baseHp, 2400000, 1000);
    const d = num(diff, 6, 1, 20);
    const preset = (D.ENEMIES || []).find(x => x.name === e.name);
    return {
      name: typeof e.name === 'string' && e.name ? e.name : (preset ? preset.name : (fallbackName || '区域首领 (L70)')),
      baseHp: baseHp,
      hp: num(e.hp, Math.round(baseHp * d), 0) > 0 ? num(e.hp, Math.round(baseHp * d), 0) : Math.round(baseHp * d),
      armor: num(e.armor, 0, 0, 1e6),
      mr: num(e.mr, 0, 0, 1e6),
      count: int(e.count, 1, 1, 20),
      elite: bool(e.elite, true),
      distant: typeof e.distant === 'boolean' ? (e.distant ? 100 : 0) : num(e.distant, 0, 0, 100),
      vuln: num(e.vuln, 45, 0, 100),
      slow: num(e.slow, 10, 0, 100),
      immob: num(e.immob, 25, 0, 100),
      healthy: num(e.healthy, 20, 0, 100),
      injured: num(e.injured, 20, 0, 100),
      bleeding: num(e.bleeding, 0, 0, 100),
      poisoned: num(e.poisoned, 0, 0, 100),
      burning: num(e.burning, 0, 0, 100),
      critdr: num(e.critdr, 0, 0, 90)
    };
  }

  /* ---------------------------------------------------------------- notes */
  /* 证据台账的「登记验证结论」：只是证据记录，不带数值、不进引擎、也不改 claims.json。
     结构 {v:2, game, ts, notes:{<claimId>:{verdict,note,date,ts}}}；
     verdict ∈ confirmed(已确认) / contradicts(与真源不符) / later(暂时不验)。
     v1 的未决项裁决（decisions）已按真源收口：只读一次用于提示，之后不再进任何计算。 */
  const NOTE_VERDICTS = ['confirmed', 'contradicts', 'later'];
  function sanitizeNotes(v) {
    const out = {};
    if (!v || typeof v !== 'object') return out;
    Object.keys(v).forEach(id => {
      const d = v[id];
      if (!d || typeof d !== 'object') return;
      out[id] = {
        verdict: NOTE_VERDICTS.indexOf(d.verdict) >= 0 ? d.verdict : 'later',
        note: String(d.note == null ? '' : d.note).slice(0, 200),
        date: String(d.date == null ? '' : d.date).slice(0, 20),
        ts: num(d.ts, 0, 0)
      };
    });
    return out;
  }

  function loadPending() {
    const game = (D.VERSION && D.VERSION.game) || '';
    const cur = parse(raw.get(KEY_NOTES));
    if (cur && typeof cur === 'object' && cur.v === 2 && cur.notes && typeof cur.notes === 'object') {
      return { notes: sanitizeNotes(cur.notes), legacy: [], migrated: false, game: game };
    }
    const old = parse(raw.get(KEY_NOTES_V1));
    const legacy = [];
    if (old && old.decisions && typeof old.decisions === 'object') {
      Object.keys(old.decisions).forEach(id => {
        const d = old.decisions[id];
        if (d && (d.mode === 'alt' || d.mode === 'measured')) legacy.push(id);
      });
    }
    try {
      raw.set(KEY_NOTES, JSON.stringify({ v: 2, game: game, ts: Date.now(), notes: {}, migratedFrom: old ? 1 : 0 }));
    } catch (e) { /* 存储不可用时台账仍可读，只是登记不落盘 */ }
    return { notes: {}, legacy: legacy, migrated: !!old, game: game };
  }
  function savePending(notes) {
    return raw.set(KEY_NOTES, JSON.stringify({
      v: 2,
      game: (D.VERSION && D.VERSION.game) || '',
      ts: Date.now(),
      notes: sanitizeNotes(notes)
    }));
  }
  function clearPending() { raw.del(KEY_NOTES); raw.del(KEY_NOTES_V1); }

  /* 符文六槽：真源 RuneSlotUnlockLevels=[30,35,40,45,50,55]，6 槽逐槽自由配置。
     每槽 { id: RuneData id, level: 1-6 } 或 null（空槽）。 */
  const RUNE_UNLOCK = [30, 35, 40, 45, 50, 55];
  function sanitizeRuneSlots(v) {
    const out = [null, null, null, null, null, null];
    if (!Array.isArray(v)) return out;
    const valid = {};
    const RD = window.RuneData;
    if (RD && Array.isArray(RD.RUNES)) RD.RUNES.forEach(r => { valid[r.id] = r; });
    const usedNoDup = {};
    for (let i = 0; i < 6; i++) {
      const slot = v[i];
      if (!slot || typeof slot !== 'object' || !slot.id) continue;
      // 有 RuneData 时校验 id 合法性；无则保留（模块未加载不丢数据）
      if (Object.keys(valid).length && !valid[slot.id]) continue;
      // 真源 AllowDuplicateEquip：rarity 5 的套装符文全游戏只能装一枚，其他符文可重复
      const def = valid[slot.id];
      const noDup = !!(def && +def.rarity === 5);
      if (noDup && usedNoDup[slot.id]) continue;
      if (noDup) usedNoDup[slot.id] = 1;
      out[i] = { id: String(slot.id).slice(0, 60), level: int(slot.level, 1, 1, 6) };
    }
    return out;
  }

  /* 旧「符文套装简化模式」迁移：旧存档只有 setId + setCount（data.js 编造套装），
     没有逐槽符文，且简化模式只套 2/4/6 件效果、丢弃每件符文自身属性。
     这里把旧字段映射为真源 RuneData 套装的前 N 枚符文，让老存档打开后
     既有套装件数效果、也算上每枚符文自带属性（str/dex/cd/物理伤/技能等级授予）。
     映射依据 data.js 编造套装的效果文本与 runes.js 真源套装逐条对应。 */
  const LEGACY_SET_MAP = {
    w_eye: 'WarriorSetRune2', w_harvest: 'WarriorSetRune4', w_weight: 'WarriorSetRune3',
    w_atheron: 'WarriorSetRune1', s_storm: 'SorcererSetRune3', s_infernal: 'SorcererSetRune1',
    s_frozen: 'SorcererSetRune2', h_deadeye: 'HunterSetRune2', h_venom: 'HunterSetRune3',
    h_trapper: 'HunterSetRune1', m_hundred: 'MonkSetRune1', m_wheel: 'MonkSetRune2',
    m_serpent: 'MonkSetRune3'
  };
  function legacySetToRuneSlots(setId, setCount, fallbackCls) {
    const n = int(setCount, 0, 0, 6);
    const real = LEGACY_SET_MAP[setId];
    if (!real || !n || !window.RuneData || !Array.isArray(window.RuneData.RUNES)) return null;
    const ids = window.RuneData.RUNES.filter(r => r.setId === real)
      .sort((a, b) => {
        const k = x => parseInt(String(x.id).split('_').pop(), 10) || 0;
        return k(a) - k(b);
      }).slice(0, n).map(r => r.id);
    if (ids.length !== n) return null;
    const slots = [null, null, null, null, null, null];
    ids.forEach((id, i) => { slots[i] = { id, level: 1 }; });
    return slots;
  }

  /* 协同被动槽：{ slave: 真源英文名, stat: Stat id }，需主仆从 10 星 */
  function sanitizeSynergy(v) {
    if (!v || typeof v !== 'object' || v.stat == null) return null;
    const stat = int(v.stat, 0, 0, 100);
    const slave = typeof v.slave === 'string' ? v.slave.slice(0, 60) : '';
    return { slave, stat };
  }

  /* 宝石镶嵌 { [装备 key]: [{ fam, lv }, ...] }：每件装备只能镶自己的 sockets 个孔，
     两枚戒指（ring1 / ring2）各存各的。旧存档的纯数字槽位 {7: [...]} 在这里迁到对应件
     （优先该槽第一件有孔的穿着件），无穿着件则丢弃。家族 6 类、品级 1-7。 */
  const GEM_FAMS = ['diamond', 'ruby', 'sapphire', 'topaz', 'emerald', 'amethyst'];
  const GEM_CAP = (D.GEMS && D.GEMS.SLOT_CAP) ||
    { 1: 3, 2: 1, 3: 2, 4: 2, 5: 0, 6: 0, 7: 1, 8: 1, 9: 0, 10: 0, 11: 0 };
  function itemGemCap(it) {
    if (!it) return 0;
    const cap = GEM_CAP[it.slot] || 0;
    if (it.sockets == null) return cap;
    return Math.max(0, Math.min(cap, int(it.sockets, 0, 0, cap)));
  }
  function sanitizeGems(v, gearBuild) {
    const out = {};
    if (!v || typeof v !== 'object') return out;
    const items = (gearBuild && Array.isArray(gearBuild.slots))
      ? gearBuild.slots.filter(s => s && !s.none && !s.unequipped) : null;
    const byKey = {}, bySlot = {};
    (items || []).forEach(it => {
      if (it.key) byKey[it.key] = it;
      if (it.slot != null) (bySlot[it.slot] = bySlot[it.slot] || []).push(it);
    });
    const put = (outKey, raw, cap) => {
      if (!(cap > 0) || !Array.isArray(raw)) return;
      const gems = raw.slice(0, cap).map(g => ({
        fam: pick(g && g.fam, GEM_FAMS, GEM_FAMS[0]),
        lv: int(g && g.lv, 1, 1, 7)
      }));
      if (gems.length) out[outKey] = gems;
    };
    Object.keys(v).forEach(sk => {
      if (!Array.isArray(v[sk])) return;
      if (byKey[sk]) { put(sk, v[sk], itemGemCap(byKey[sk])); return; }
      if (!/^\d+$/.test(sk)) return;
      const slot = parseInt(sk, 10);
      if (!(slot >= 1 && slot <= 11)) return;
      if (!items) { put(String(slot), v[sk], GEM_CAP[slot] || 0); return; }
      const list = bySlot[slot] || [];
      const target = list.find(it => itemGemCap(it) > 0);
      if (target) put(target.key || String(slot), v[sk], itemGemCap(target));
    });
    return out;
  }

  /* ---------------------------------------------------------------- snapshot */
  function defaults() {
    const cls = CLASS_KEYS[0] || 'warrior';
    return {
      classKey: cls,
      element: ELEMENTS[0] || 'physical',
      primaryType: 'strong',
      gear: defaultGear('mid'),
      gearBuild: null,
      skills: fallbackSkills(cls),
      talents: {},
      setId: null,
      setCount: 0,
      runeSlots: [null, null, null, null, null, null],
      legendaries: [],
      minionId: (D.MINIONS && D.MINIONS[0] && D.MINIONS[0].id) || null,
      minionLevel: 10,
      minionReins: false,
      minionGearBuild: null,
      minionSynergy: null,
      electroStacks: null,
      brittleStacks: 0,
      brittleZone: 'crit',
      reckoningStacks: 0,
      auraOn: false, auraLevel: 10, manaFill: null, pumpkinOn: false, pumpkinLevel: 5,
      gems: {},
      enemy: sanitizeEnemy({}, 6),
      encounter: null,
      diff: 6,
      duration: 60,
      gcd: 0.45,
      preset: 'mid',
      slot: 'weapon'
    };
  }

  /** 任何外部数据都从这里进入系统 */
  function normalize(src) {
    const base = defaults();
    const s = src && typeof src === 'object' ? src : {};

    const classKey = pick(s.classKey || s.c, CLASS_KEYS, base.classKey);
    const c = D.CLASSES[classKey] || {};

    // 职业默认流派（用于兜底，不依赖 app.js）
    const ui = {
      warrior: ['fire', 'strong'], sorcerer: ['lightning', 'strong'],
      hunter: ['physical', 'strong'], monk: ['lightning', 'strong']
    }[classKey] || [base.element, 'strong'];

    const element = pick(s.element || s.e, ELEMENTS, ui[0]);
    const primaryType = pick(s.primaryType || s.t, TYPES, ui[1]);

    const gRaw = s.gear || s.g;
    const g = gRaw && typeof gRaw === 'object' ? gRaw : {};
    const gear = defaultGear(s.preset || s.pr || 'mid');
    GEAR_KEYS.forEach(k => { if (k in g) gear[k] = num(g[k], gear[k], 0); });
    /* weaponDamage 是三态字段：null/undefined = 未指定（由 DPS÷速度 兜底，该换算无真源依据，
       见 SKILL.md 未决项），>0 = 确定值。num() 会把 null 压成 0，那等于宣称「武器伤害真的是 0」，
       整站 DPS 会归零（刷新后崩掉的根因）。这里保留 null 语义。 */
    if ('weaponDamage' in g) {
      const wd = g.weaponDamage;
      gear.weaponDamage = (typeof wd === 'number' && isFinite(wd) && wd > 0) ? wd : null;
    }
    // 旧存档的单一元素/类型/易伤精英值迁移到全量映射，避免继续被下拉框语义限制
    const eleFallback = {}; ELEMENTS.forEach((k, i) => { eleFallback[k] = i === ELEMENTS.indexOf(element) ? gear.ele : 0; });
    gear.eleBonus = sanitizeMap(g.eleBonus || g.eb || s.eleBonus || s.eb, ELEMENTS, eleFallback);
    const typeFallback = {}; TYPES.forEach(k => { typeFallback[k] = k === primaryType ? gear.type : 0; });
    gear.typeBonus = sanitizeMap(g.typeBonus || g.tb || s.typeBonus || s.tb, TYPES, typeFallback);
    gear.vsBonus = sanitizeMap(g.vsBonus || g.vb || s.vsBonus || s.vb, VS_KEYS, { elite: gear.vsElite, vulnerable: gear.vsVuln });
    gear.ele = 0; gear.type = 0; gear.vsElite = 0; gear.vsVuln = 0;
    gear.dps = num(gear.dps, 200, 1);
    gear.speed = num(gear.speed, 1, 0.2, 4);
      gear.name = typeof g.name === 'string' ? g.name : gear.name;
      // 传奇身份长在装备上：gearBuild 的 leg 字段是唯一真源，legendaries 是派生视图。
      // srcHasLeg 用来区分「新存档（leg 全空 = 真的没传奇）」和「旧存档（压根没这个字段）」。
      const srcGb = s.gearBuild || s.gb;
      const srcHasLeg = !!(srcGb && Array.isArray(srcGb.slots)
        && srcGb.slots.some(x => x && typeof x === 'object' && 'leg' in x));
      let gearBuild = sanitizeGearBuild(srcGb);
      const rawLegs = sanitizeLegendaries(classKey, s.legendaries || s.lg);
      if (gearBuild) {
        if (!srcHasLeg && rawLegs.length) gearBuild = migrateLegsToGear(gearBuild, rawLegs, classKey);
        // 只保留真正能生效的身份：部位不符、职业不符、同部位超上限、重复的 leg 一律清空
        const live = legsFromGearBuild(gearBuild, classKey);
        /* 有身份、但主副词条都空的件：传奇不生效，但**不清空 leg**——清空就把「为什么不生效」
           一起抹掉，用户只会看到一件凭空变普通的装备。原因交给 Engine.gearIssues 展示。 */
        const noAffix = {};
        window.Engine.gearIssues(gearBuild, classKey).forEach(x => { noAffix[x.key + '|' + x.leg] = 1; });
        const seen = {};
        gearBuild.slots = gearBuild.slots.map(s2 => {
          const keepIssue = !!(s2.leg && noAffix[s2.key + '|' + s2.leg]);
          const keep = keepIssue || (s2.leg && live.indexOf(s2.leg) >= 0 && !seen[s2.leg]);
          if (keep && !keepIssue) seen[s2.leg] = 1;   // 无词条件不占「同 id 只能穿一次」的名额
          return Object.assign({}, s2, { leg: keep ? s2.leg : '' });
        });
      }
      const legendaries = gearBuild ? legsFromGearBuild(gearBuild, classKey) : rawLegs;

      const encIds = (D.ENCOUNTERS || []).map(x => x.id);
    const encRaw = s.encounter !== undefined ? s.encounter : s.ec;
    const encounter = encIds.indexOf(encRaw) >= 0 ? encRaw : null;
    const encDef = (D.ENCOUNTERS || []).find(x => x.id === encounter);

    // 旧简化模式字段：仅用于迁移与展示兼容，不再参与计算。不再用 setIds[0] 兜底，
    // 否则新存档（无这些字段）会被误判为旧存档、凭空迁移出一套默认符文。
    const rawSetId = s.setId != null ? s.setId : s.si;
    const setId = rawSetId || null;
    const setCount = int(s.setCount != null ? s.setCount : s.sc, 0, 0, 6);

    // 旧存档迁移：有旧套装字段、但没有逐槽符文 → 转成真源符文槽（含每枚符文属性）
    let runeSlots = sanitizeRuneSlots(s.runeSlots || s.rs);
    if (!runeSlots.some(Boolean) && setCount > 0) {
      const migrated = legacySetToRuneSlots(setId, setCount, classKey);
      if (migrated) runeSlots = migrated;
    }

    const minionIds = (D.MINIONS || []).map(m => m.id);
    const minionId = minionIds.indexOf(s.minionId || s.mi) >= 0 ? (s.minionId || s.mi) : base.minionId;

    return {
      classKey: classKey,
      element: element,
      primaryType: primaryType,
      gear: gear,
      gearBuild: gearBuild,
      skills: sanitizeSkills(classKey, s.skills || s.s),
      talents: sanitizeTalents(classKey, s.talents || s.tl),
      setId: setId,
      setCount: setCount,
      runeSlots: runeSlots,
      legendaries: legendaries,
      minionId: minionId,
      minionLevel: int(s.minionLevel != null ? s.minionLevel : s.ml, 10, 1, 10),
      minionReins: bool(s.minionReins != null ? s.minionReins : s.mr, false),
      minionGearBuild: sanitizeMinionGearBuild(s.minionGearBuild || s.m13),
      minionSynergy: sanitizeSynergy(s.minionSynergy || s.mSyn),
      electroStacks: (s.electroStacks === undefined ? s.es : s.electroStacks) == null ? null : int(s.electroStacks !== undefined ? s.electroStacks : s.es, 0, 0, 10),
      brittleStacks: int(s.brittleStacks != null ? s.brittleStacks : s.bs, 0, 0, 100),
      brittleZone: pick(s.brittleZone || s.bz, ['crit', 'taken', 'off'], 'crit'),
      reckoningStacks: int(s.reckoningStacks != null ? s.reckoningStacks : s.rk, 0, 0, 30),
      // 动态增益（S28 光环 / S29 充盈度 / S31 丰收之怒）：单跳实测状态，随存档/分享保留
      auraOn: (s.auraOn !== undefined ? s.auraOn : s.au) === true || (s.auraOn !== undefined ? s.auraOn : s.au) === 1,
      auraLevel: int(s.auraLevel != null ? s.auraLevel : s.al, 10, 1, 10),
      manaFill: (function () {
        const v = s.manaFill !== undefined ? s.manaFill : s.mf;
        if (v == null || v === '') return null;
        return num(v, null, 0, 100);
      })(),
      pumpkinOn: (s.pumpkinOn !== undefined ? s.pumpkinOn : s.po) === true || (s.pumpkinOn !== undefined ? s.pumpkinOn : s.po) === 1,
      pumpkinLevel: int(s.pumpkinLevel != null ? s.pumpkinLevel : s.pl, 5, 1, 10),
      // 单跳状态确认位掩码：bit 顺序 = Engine.STATE_KEYS（vulnerable/elite/immob/slow/healthy/injured/bleed/poison/burn/distant）
      // 默认全 1（1023）= 上限参照；用户逐项取消后按实际 0/1 计，不摊覆盖率。
      singleMask: int(s.singleMask != null ? s.singleMask : s.sm, 1023, 0, 1023),
      singleCrit: int(s.singleCrit != null ? s.singleCrit : s.sk, -1, -1, 1), // -1=期望 0=这发未暴击 1=这发暴击
      // 单跳看哪个技能（空 = 用第一个可用技能）；单跳静电层数覆盖（null = 自动推算）；计算口径
      singleSkill: typeof (s.singleSkill != null ? s.singleSkill : s.ss) === 'string' ? String(s.singleSkill != null ? s.singleSkill : s.ss) : '',
      singleStacks: (s.singleStacks !== undefined ? s.singleStacks : s.st) == null ? null : int(s.singleStacks !== undefined ? s.singleStacks : s.st, 0, 0, 10),
      // 现场计数：真气层数（无尽流之器）与半径 3 内敌人数（噬魂肩甲）。0 等于不生效。
      chi: int(s.chi != null ? s.chi : s.ch, 0, 0, 30),
      near: int(s.near != null ? s.near : s.nr, 0, 0, 10),
      scopeMode: pick(s.scopeMode != null ? s.scopeMode : s.mo, ['cycle', 'single'], 'cycle'),
      // 单跳「这一次触发了什么」：{传奇id: 0|1}。只收 0/1，键做长度限制，未知键交给引擎忽略
      triggers: (function () {
        const t = (s.triggers != null ? s.triggers : s.tg) || {};
        const out = {};
        if (t && typeof t === 'object' && !Array.isArray(t)) {
          for (const k of Object.keys(t)) {
            if (typeof k !== 'string' || !k.length || k.length > 40) continue;
            out[k] = t[k] === 1 || t[k] === true ? 1 : 0;
          }
        }
        return out;
      })(),
      // 药水/附魔：战斗位与辅助位各一条 id，空串=不喝。未知 id 由引擎忽略，这里只做类型清洗
      buffs: (function () {
        const b = (s.buffs != null ? s.buffs : s.bf) || {};
        const out = { combat: '', util: '' };
        if (typeof b.combat === 'string') out.combat = b.combat;
        if (typeof b.util === 'string') out.util = b.util;
        return out;
      })(),
      gems: sanitizeGems(s.gems || s.gm, gearBuild),
      enemy: sanitizeEnemy(s.enemy || s.en, s.diff != null ? s.diff : s.df, encDef ? encDef.name : null),
      encounter: encounter,
      diff: num(s.diff != null ? s.diff : s.df, 6, 1, 20),
      duration: int(s.duration || s.du, 60, 20, 180),
      gcd: num(s.gcd || s.gc, 0.45, 0.2, 3),
      preset: pick(s.preset || s.pr, ['starter', 'mid', 'end'], 'mid'),
      slot: pick(s.slot || s.sl, ['weapon', 'helm', 'shoulder', 'chest', 'gloves', 'belt', 'pants', 'boots', 'neck', 'ring', 'back'], 'weapon')
    };
  }

  /* 紧凑键名：URL 分享用，短一半左右 */
  const SHORT = {
    classKey: 'c', element: 'e', primaryType: 't', gear: 'g', skills: 's', talents: 'tl',
    setId: 'si', setCount: 'sc', legendaries: 'lg', minionId: 'mi', minionLevel: 'ml',
    minionReins: 'mr', minionGearBuild: 'm13', minionSynergy: 'mSyn',
    electroStacks: 'es', encounter: 'ec', brittleStacks: 'bs', brittleZone: 'bz', reckoningStacks: 'rk', gems: 'gm', singleMask: 'sm', singleCrit: 'sk',
    singleSkill: 'ss', singleStacks: 'st', chi: 'ch', near: 'nr', scopeMode: 'mo', buffs: 'bf', triggers: 'tg',
    auraOn: 'au', auraLevel: 'al', manaFill: 'mf', pumpkinOn: 'po', pumpkinLevel: 'pl',
    gearBuild: 'gb', runeSlots: 'rs',
    enemy: 'en', diff: 'df', duration: 'du', gcd: 'gc', preset: 'pr', slot: 'sl'
  };

  function encode(snap) {
    const o = {};
    Object.keys(SHORT).forEach(k => {
      if (snap[k] === undefined || snap[k] === null) return;
      o[SHORT[k]] = snap[k];
    });
    o.g = {}; GEAR_KEYS.forEach(k => { o.g[k] = snap.gear[k]; });
    // 三张映射随 gear 一起编码，避免分享码丢元素/类型/条件伤
    o.g.eb = snap.gear.eleBonus; o.g.tb = snap.gear.typeBonus; o.g.vb = snap.gear.vsBonus;
    if (o.en && o.en.name && snap.encounter) { o.en = Object.assign({}, o.en); delete o.en.name; }
    return o;
  }

  function b64url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach(b => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64url(str) {
    const s = str.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(s + '==='.slice((s.length + 3) % 4));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  const toHash = (snap) => b64url(JSON.stringify(encode(snap)));
  function fromHash(h) {
    if (!h) return null;
    try { return normalize(JSON.parse(unb64url(h))); } catch (e) { return null; }
  }

  /* ---------------------------------------------------------------- saves */
  function readSaves() {
    const o = parse(raw.get(KEY_SAVES));
    if (!o || !Array.isArray(o.list)) return { v: 2, list: [], active: null };
    o.list = o.list.filter(x => x && x.id && x.snap).map(x => ({
      id: String(x.id),
      name: String(x.name || '未命名').slice(0, 40),
      cls: String(x.cls || ''),
      ele: String(x.ele || ''),
      dps: num(x.dps, 0, 0),
      ttk: num(x.ttk, 0, 0),
      game: String(x.game || ''),
      conf: num(x.conf, 0, 0, 100),
      ts: num(x.ts, Date.now(), 0),
      snap: normalize(x.snap)
    }));
    return { v: 2, list: o.list, active: o.active || null };
  }

  function writeSaves(db) {
    const trimmed = { v: 2, active: db.active || null, list: db.list.slice(0, MAX_SAVES) };
    return raw.set(KEY_SAVES, JSON.stringify(trimmed));
  }

  const uid = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function save(snap, meta) {
    const db = readSaves();
    const m = meta || {};
    const entry = {
      id: m.id || uid(),
      name: String(m.name || '未命名配置').slice(0, 40),
      cls: snap.classKey,
      ele: snap.element,
      dps: num(m.dps, 0, 0),
      ttk: num(m.ttk, 0, 0),
      game: (D.VERSION && D.VERSION.game) || '',
      conf: num(m.conf, 0, 0, 100),
      ts: Date.now(),
      snap: normalize(snap)
    };
    const i = db.list.findIndex(x => x.id === entry.id);
    if (i >= 0) db.list[i] = entry; else db.list.unshift(entry);
    db.active = entry.id;
    writeSaves(db);
    return entry;
  }

  function remove(id) {
    const db = readSaves();
    db.list = db.list.filter(x => x.id !== id);
    if (db.active === id) db.active = null;
    writeSaves(db);
    return db;
  }
  function rename(id, name) {
    const db = readSaves();
    const e = db.list.find(x => x.id === id);
    if (e) e.name = String(name || e.name).slice(0, 40);
    writeSaves(db);
    return db;
  }
  function activate(id) {
    const db = readSaves();
    db.active = db.list.some(x => x.id === id) ? id : null;
    writeSaves(db);
    return db;
  }

  /* ---------------------------------------------------------------- draft */
  function saveDraft(snap, meta) {
    const o = { ts: Date.now(), game: (D.VERSION && D.VERSION.game) || '', meta: meta || {}, snap: normalize(snap) };
    return raw.set(KEY_DRAFT, JSON.stringify(o));
  }
  function readDraft() {
    const o = parse(raw.get(KEY_DRAFT));
    if (!o || !o.snap) return null;
    return { ts: num(o.ts, 0, 0), game: String(o.game || ''), meta: o.meta || {}, snap: normalize(o.snap) };
  }
  function clearDraft() { raw.del(KEY_DRAFT); }

  /* ---------------------------------------------------------------- 最优解缓存 */
  /* key = 职业 + 技能组 + 元素 + 套装 + 敌模型 + 数据版本 + 档位
     （额外纳入装备/传奇/仆从/裁决，避免口径不同时误命中旧结果） */
  /* gearBuild 稳定投影：solveKey 必须把「UI 原始对象」和「normalize 后的存档」
     映射到同一个 key。normalize 会给每个槽补 type:''/none:false/divineId:'' 等默认字段，
     旧实现直接 JSON.stringify(c.gearBuild)，导致求解时写的缓存刷新后永远不命中
     （用户被迫重跑 5~42 秒）。这里固定字段顺序与缺省值，只留影响 DPS 的内容。 */
  function stableGearBuild(gb) {
    if (!gb || typeof gb !== 'object') return null;
    const nums = a => (Array.isArray(a) ? a.map(Number) : []);
    const baseOf = b => {
      if (!b || typeof b !== 'object') return null;
      const o = {};
      ['damage', 'speed', 'armor'].forEach(k => { if (b[k] != null && isFinite(Number(b[k]))) o[k] = Number(b[k]); });
      return Object.keys(o).length ? o : null;
    };
    const slot = s => ({
      key: String(s.key || ''), slot: Number(s.slot) || 0, rarity: String(s.rarity || ''),
      ilvl: Number(s.ilvl) || 0, roll: s.roll == null ? 1 : Number(s.roll) || 1,
      main: Array.isArray(s.main) ? s.main : [], secondary: Array.isArray(s.secondary) ? s.secondary : [],
      mainRolls: nums(s.mainRolls), secondaryRolls: nums(s.secondaryRolls),
      affixes: nums(s.affixes), affixRolls: nums(s.affixRolls),
      sockets: s.sockets == null ? null : Number(s.sockets) || 0,
      base: baseOf(s.base),
      divineId: String(s.divineId || ''), blackMist: !!s.blackMist, ancient: !!s.ancient,
      leg: String(s.leg || ''), none: !!s.none, type: String(s.type || '')
    });
    return {
      ilvl: Number(gb.ilvl) || 0, rarity: String(gb.rarity || ''),
      roll: gb.roll == null ? 1 : Number(gb.roll) || 1,
      classKey: String(gb.classKey || ''), element: String(gb.element || ''),
      blackMist: !!gb.blackMist, ancient: !!gb.ancient, divineId: String(gb.divineId || ''),
      slots: (Array.isArray(gb.slots) ? gb.slots : []).map(s => slot(s || {}))
    };
  }
  function solveKey(cfg, tier) {
    const c = cfg || {}, en = c.enemy || {}, g = c.gear || {};
    const V = D.VERSION || {};
    // 缓存键要跟"数据修订"走，而不是只跟 Steam 展示号走：同一个展示版本下
    // 修了真源数值（本次 DoT/易伤/脆裂就属这类），也必须让旧缓存失效。
    const game = [V.game || '', V.patch || ''].join('/');
    return [
      game, c.classKey || '', c.element || '', c.primaryType || '', tier || 'quick',
      JSON.stringify(c.skills || {}),
      JSON.stringify([en.name, en.hp, en.baseHp, en.armor, en.mr, en.count, en.elite,
        en.distant, en.vuln, en.slow, en.immob, en.healthy, en.injured, en.bleeding, en.poisoned, en.burning, en.critdr,
        en.healthyUptime, en.injuredUptime, en.slowedUptime, en.immobilizedUptime, c.vulnUptime]),
      JSON.stringify(c.legendaries || []),
      // 符文六槽 / 套装 / 宝石都直接影响 DPS：漏进 key 会让改完符文或宝石后
      // 仍命中旧缓存，给出与当前构筑不符的"最优解"（与装备/传奇漏码同类 bug）。
      JSON.stringify(c.runeSlots || []),
      JSON.stringify(c.equippedSets || {}),
      JSON.stringify(c.gems || {}),
      JSON.stringify([g.dps, g.speed, g.main, g.cc, g.cd, g.as, g.ele, g.type, g.all,
        g.vsElite, g.vsVuln, g.manaMax, g.regen, g.costRed, g.flat, g.cdr, g.weaponDamage, g.name,
        g.eleBonus, g.typeBonus, g.vsBonus]),
      JSON.stringify([c.minionId, c.minionLevel, c.minionReins]),
      JSON.stringify(stableGearBuild(c.gearBuild)),
      JSON.stringify(stableGearBuild(c.minionGearBuild))
    ].join('|');
  }
  function hashSig(sig) {
    let h = 2166136261;
    for (let i = 0; i < sig.length; i++) { h ^= sig.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  function readSolveDb() {
    const o = parse(raw.get(KEY_SOLVE));
    if (!o || typeof o !== 'object' || !o.map || typeof o.map !== 'object') return { v: 1, map: {} };
    const game = (D.VERSION && D.VERSION.game) || '';
    const map = {};
    Object.keys(o.map).forEach(k => {
      const e = o.map[k];
      if (e && e.game === game && e.sig && e.result) map[k] = e;   // 数据版本变更即失效
    });
    return { v: 1, map };
  }
  function getSolve(sig) {
    if (!sig) return null;
    const e = readSolveDb().map[hashSig(sig)];
    return (e && e.sig === sig) ? e.result : null;
  }
  function putSolve(sig, result) {
    if (!sig || !result) return false;
    const db = readSolveDb();
    db.map[hashSig(sig)] = { sig: sig, game: (D.VERSION && D.VERSION.game) || '', ts: Date.now(), result: result };
    const keys = Object.keys(db.map);
    if (keys.length > MAX_SOLVES) {
      keys.sort((a, b) => db.map[b].ts - db.map[a].ts);
      keys.slice(MAX_SOLVES).forEach(k => { delete db.map[k]; });
    }
    return raw.set(KEY_SOLVE, JSON.stringify(db));
  }
  function clearSolve() { raw.del(KEY_SOLVE); }

  /* ------------------------------------------------------- 组合快照（C3）
     一条快照 = 「可重放输入」+ 一次求解的结果摘要。result.dps 只用于对账与展示，
     重放一律用 snapCfg() 重建 cfg 后交给 ComboSolver.score() 现算 —— 绝不把存下的
     dps 当答案。input 里不放 legendaries / equippedSets / runes 这些派生值，
     重建时分别由 Engine.deriveLegendaries 与六槽统计现推。

     版本判定：game + dataDate 不同 = 不可比（但保留可见，便于回看旧数据）。
     输入判定：solve.duration / unlock / locked 任一不同 = 不可比。
     坏数据：JSON 解析失败整库丢弃、单条缺字段丢弃，都只 console.warn 一次。 */
  const KEY_SNAPSHOT = 'deskrawl.lab.snapshots.v1';
  let snapWarned = false;
  const snapWarn = msg => {
    if (snapWarned) return;
    snapWarned = true;
    try { console.warn('[快照] ' + msg + '（同类问题不再重复提示）'); } catch (e) { }
  };
  const isPlain = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const snapId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

  function snapValid(e) {
    if (!isPlain(e) || !e.id || !isPlain(e.input) || !isPlain(e.result)) return false;
    if (typeof e.result.dps !== 'number' || !isFinite(e.result.dps)) return false;
    if (typeof e.game !== 'string' || !e.game) return false;
    if (!isFinite(e.ts)) return false;
    /* 没有职业 / 没有任何装备信息 = 重建不出同一个构筑，不算快照 */
    if (typeof e.input.classKey !== 'string' || !e.input.classKey) return false;
    if (!isPlain(e.input.gearBuild) && !isPlain(e.input.gear)) return false;
    return true;
  }

  function normalizeSnap(e) {
    const ts = Number(e.ts);
    const sv = isPlain(e.solve) ? e.solve : {};
    return {
      id: String(e.id),
      name: String(e.name || '').trim().slice(0, 24) || ('快照 ' + new Date(ts).toLocaleString('zh-CN', { hour12: false })),
      ts: ts,
      game: String(e.game || ''),
      dataDate: String(e.dataDate || ''),
      input: e.input,
      result: {
        dps: Number(e.result.dps),
        startDps: Number(e.result.startDps || 0),
        gainPct: Number(e.result.gainPct || 0)
      },
      solve: {
        unlock: Array.isArray(sv.unlock) ? sv.unlock.slice() : [],
        locked: Array.isArray(sv.locked) ? sv.locked.slice() : [],
        rounds: Number(sv.rounds || 0),
        duration: Number(sv.duration || 0)
      }
    };
  }

  function readSnapshots() {
    const text = raw.get(KEY_SNAPSHOT);
    if (!text) return { v: 1, list: [] };
    const o = parse(text);
    if (!isPlain(o) || !Array.isArray(o.list)) { snapWarn('快照库不是合法 JSON，整库已丢弃'); return { v: 1, list: [] }; }
    const list = [];
    let dropped = 0;
    o.list.forEach(e => { if (snapValid(e)) list.push(normalizeSnap(e)); else dropped++; });
    list.sort((a, b) => b.ts - a.ts);
    if (list.length > MAX_SNAPSHOTS) { dropped += list.length - MAX_SNAPSHOTS; list.length = MAX_SNAPSHOTS; }
    if (dropped) snapWarn('丢弃 ' + dropped + ' 条无效 / 超出上限的快照');
    return { v: 1, list: list };
  }

  function writeSnapshots(list) {
    const ordered = list.slice().sort((a, b) => b.ts - a.ts).slice(0, MAX_SNAPSHOTS);
    return { ok: raw.set(KEY_SNAPSHOT, JSON.stringify({ v: 1, list: ordered })), list: ordered };
  }

  /* 保存一条快照；id/ts/game/dataDate 由这里统一打，调用方只给 input/result/solve/name */
  function putSnapshot(rec) {
    const db = readSnapshots();
    const ts = Date.now();
    const e = normalizeSnap(Object.assign({}, rec, {
      id: (rec && rec.id) || snapId(),
      ts: ts,
      game: (D.VERSION && D.VERSION.game) || '',
      dataDate: (D.VERSION && D.VERSION.dataDate) || ''
    }));
    if (!snapValid(e)) return { ok: false, list: db.list, error: '快照字段不完整，未保存' };
    db.list.unshift(e);
    const before = db.list.length;
    const out = writeSnapshots(db.list);
    return { ok: out.ok, list: out.list, snapshot: e, evicted: Math.max(0, before - out.list.length) };
  }
  function renameSnapshot(id, name) {
    const db = readSnapshots();
    const e = db.list.find(x => x.id === id);
    if (!e) return { ok: false, list: db.list, error: '快照不存在' };
    e.name = String(name || '').trim().slice(0, 24) || e.name;
    const out = writeSnapshots(db.list);
    return { ok: out.ok, list: out.list };
  }
  function removeSnapshot(id) {
    const db = readSnapshots();
    const out = writeSnapshots(db.list.filter(x => x.id !== id));
    return { ok: out.ok, list: out.list };
  }
  function getSnapshot(id) {
    return readSnapshots().list.find(x => x.id === id) || null;
  }

  function setsFromRunes(runes) {
    const out = [];
    const RD = window.RuneData;
    if (!Array.isArray(runes) || !RD || !Array.isArray(RD.RUNES)) return out;
    const byId = {};
    RD.RUNES.forEach(r => { byId[r.id] = r; });
    const cnt = {};
    runes.forEach(r => { const d = byId[r && r.id]; if (d && d.setId) cnt[d.setId] = (cnt[d.setId] || 0) + 1; });
    Object.keys(cnt).forEach(setId => out.push({ setId: setId, count: cnt[setId] }));
    return out;
  }

  /* 快照 -> 引擎 cfg：只补派生值，其余字段原样克隆。
     这是重放的唯一入口（页面与 verify-c3.mjs 共用），不许绕开它自己拼 cfg。 */
  function snapCfg(rec) {
    const input = rec && rec.input ? rec.input : rec;
    if (!isPlain(input)) return null;
    const c = JSON.parse(JSON.stringify(input));
    const slots = Array.isArray(c.runeSlots) ? c.runeSlots.slice(0, 6) : [];
    c.runes = slots.filter(Boolean).map(x => ({ id: x.id, level: x.level }));
    c.equippedSets = setsFromRunes(c.runes);
    c.legendaries = (window.Engine && window.Engine.deriveLegendaries)
      ? window.Engine.deriveLegendaries(c.gearBuild, c.classKey) : [];
    c.setId = null; c.setCount = 0;
    return c;
  }

  function snapMeta(rec) {
    const s = (rec && rec.solve) || {};
    return {
      game: (rec && rec.game) || '',
      dataDate: (rec && rec.dataDate) || '',
      duration: Number(s.duration || 0),
      unlock: (Array.isArray(s.unlock) ? s.unlock.slice() : []).sort(),
      locked: (Array.isArray(s.locked) ? s.locked.slice() : []).sort()
    };
  }

  /* 「能不能直接比」的唯一判据：数据版本 + 求解时长 + 系统开关。
     返回的 reasons 是给人看的中文原因，对比区据此决定是否显示 Δ%。 */
  function compareSnapshots(a, b) {
    const reasons = [];
    if (!a || !b) return { ok: false, reasons: ['需要恰好两条快照'] };
    const ma = snapMeta(a), mb = snapMeta(b);
    if (ma.game !== mb.game || ma.dataDate !== mb.dataDate) {
      reasons.push('数据版本不同（' + (ma.game || '未知') + (ma.dataDate ? ' / ' + ma.dataDate : '') +
        ' 与 ' + (mb.game || '未知') + (mb.dataDate ? ' / ' + mb.dataDate : '') + '）');
    }
    if (ma.duration !== mb.duration) reasons.push('求解时长不同（' + ma.duration + 's 与 ' + mb.duration + 's）');
    if (ma.unlock.join(',') !== mb.unlock.join(',') || ma.locked.join(',') !== mb.locked.join(',')) {
      reasons.push('优化系统开关不同（解锁 / 锁定集合不一致）');
    }
    return { ok: reasons.length === 0, reasons: reasons };
  }

  /* ---------------------------------------------------------------- file io */
  function exportFile(name, snap, meta) {
    const payload = {
      app: 'deskrawl-damage-lab',
      schema: 2,
      game: (D.VERSION && D.VERSION.game) || '',
      dataDate: (D.VERSION && D.VERSION.dataDate) || '',
      exportedAt: new Date().toISOString(),
      name: name || '未命名配置',
      meta: meta || {},
      snapshot: normalize(snap)
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `deskrawl-${(name || 'build').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30)}-${payload.game}.json`;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
  }

  /** 返回 {ok, snap, name, warning} */
  function parseFile(text) {
    const o = parse(text);
    if (!o || typeof o !== 'object') return { ok: false, error: '不是合法的 JSON 文件' };
    // 必须显式带 snapshot/snap 才认：否则 {"app":"deskrawl-damage-lab"} 这种残片
    // 会被当成空配置导入，一键覆盖用户当前构筑（且 normalize 填空后毫无提示）。
    // 裸配置对象（用户直接编辑 JSON 的场景）仍兼容，但至少要含一个已知字段。
    const hasWrap = o.snapshot != null || o.snap != null;
    const snapSrc = hasWrap ? (o.snapshot || o.snap) : o;
    if (!snapSrc || typeof snapSrc !== 'object') return { ok: false, error: '文件里没有配置数据' };
    if (!hasWrap && !['classKey','gear','gearBuild','skills','enemy'].some(k => k in snapSrc)) {
      return { ok: false, error: '文件里没有配置数据（缺少 snapshot 或构筑字段）' };
    }
    if (o.app && o.app !== 'deskrawl-damage-lab') return { ok: false, error: '这个文件不是本工具导出的（app 标识不符）' };
    const snap = normalize(snapSrc);
    const warnings = [];
    if (o.game && D.VERSION && o.game !== D.VERSION.game) warnings.push(`存档来自 ${o.game}，当前数据 ${D.VERSION.game}，已按当前数值重算`);
    return { ok: true, snap, name: String(o.name || '导入的配置').slice(0, 40), warnings };
  }

  /* ---------------------------------------------------------------- UI 偏好 */
  /* 与存档共用同一套 storage 降级层（不可用时写内存），命名空间 deskrawl.lab.* */
  function readPrefs() {
    const o = parse(raw.get(KEY_PREF));
    return o && typeof o === 'object' ? o : {};
  }
  function getPref(k, d) {
    const o = readPrefs();
    return Object.prototype.hasOwnProperty.call(o, k) ? o[k] : d;
  }
  function setPref(k, v) {
    const o = readPrefs();
    o[k] = v;
    return raw.set(KEY_PREF, JSON.stringify(o));
  }

  /* ---------------------------------------------------------------- 板块预设
     受游戏内置"天赋页保存"启发：每个板块（技能/装备特效/词条/宝石/仆从/天赋/符文）
     独立保存多个命名方案；总配置方案 = 各板块各选一个预设的组合。
     数据结构：{ skills:[{id,name,ts,data}], effects:[...], ... } */
  /* 板块 = 「一个系统一个落点」。传奇身份长在装备上，所以没有独立的「装备特效」板块：
     装备板块（gearBuild，含 leg）本身就包含数值 + 传奇 + 宝石孔位以外的全部信息。 */
  const KEY_BLOCKS = 'deskrawl.lab.blocks.v1';
  const BLOCK_KINDS = ['skills', 'affix', 'gems', 'minion', 'talents', 'runes'];
  const BLOCK_LABEL = {
    skills: '技能配置', affix: '装备（12 件 + 传奇）', gems: '宝石镶嵌',
    minion: '仆从配置', talents: '天赋页', runes: '符文页'
  };
  const bid = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  function readBlocks() {
    const o = parse(raw.get(KEY_BLOCKS));
    const out = {};
    BLOCK_KINDS.forEach(k => { out[k] = (o && Array.isArray(o[k])) ? o[k] : []; });
    return out;
  }
  function writeBlocks(db) {
    const clean = {};
    BLOCK_KINDS.forEach(k => { clean[k] = Array.isArray(db[k]) ? db[k].slice(0, 30) : []; });
    return raw.set(KEY_BLOCKS, JSON.stringify(clean));
  }
  function saveBlock(kind, name, data) {
    if (BLOCK_KINDS.indexOf(kind) < 0) return null;
    const db = readBlocks();
    const entry = { id: bid(), name: String(name || '未命名').slice(0, 24), ts: Date.now(), data: data || {} };
    db[kind].unshift(entry);
    writeBlocks(db);
    return entry;
  }
  function renameBlock(kind, id, name) {
    const db = readBlocks();
    const e = (db[kind] || []).find(x => x.id === id);
    if (e) { e.name = String(name || e.name).slice(0, 24); writeBlocks(db); }
    return e || null;
  }
  function removeBlock(kind, id) {
    const db = readBlocks();
    db[kind] = (db[kind] || []).filter(x => x.id !== id);
    writeBlocks(db);
    return db;
  }
  /* 总配置方案 = 各板块选中的预设 id 组合 */
  function getBlueprint() {
    const o = parse(raw.get(KEY_BLOCKS + '.blueprint')) || {};
    return o; // { skills: id, effects: id, ... }
  }
  function setBlueprint(bp) {
    return raw.set(KEY_BLOCKS + '.blueprint', JSON.stringify(bp || {}));
  }

  /** 存储健康诊断：UI 用它在启动时给出友好提示，而不是静默失败 */
  function diagnose() {
    const draftRaw = raw.get(KEY_DRAFT);
    const savesRaw = raw.get(KEY_SAVES);
    const prefRaw = raw.get(KEY_PREF);
    return {
      available: hasLS,
      draftCorrupt: !!(draftRaw && !parse(draftRaw)),
      savesCorrupt: !!(savesRaw && !parse(savesRaw)),
      prefCorrupt: !!(prefRaw && !parse(prefRaw))
    };
  }

  window.Store = {
    normalize, defaults, legacySetToRuneSlots, LEGACY_SET_MAP, save, remove, rename, activate, readSaves,
    legsFromGearBuild, migrateLegsToGear, SLOT_ZH,
    saveDraft, readDraft, clearDraft,
    loadPending, savePending, clearPending,
    solveKey, getSolve, putSolve, clearSolve,
    readSnapshots, putSnapshot, renameSnapshot, removeSnapshot, getSnapshot, snapCfg, snapMeta, compareSnapshots, MAX_SNAPSHOTS,
    exportFile, parseFile, toHash, fromHash,
    getPref, setPref, diagnose,
    readBlocks, writeBlocks, saveBlock, renameBlock, removeBlock, getBlueprint, setBlueprint,
    BLOCK_KINDS: BLOCK_KINDS.slice(), BLOCK_LABEL: BLOCK_LABEL,
    available: hasLS,
    KEY: { saves: KEY_SAVES, draft: KEY_DRAFT, pending: KEY_NOTES, solve: KEY_SOLVE, pref: KEY_PREF, blocks: KEY_BLOCKS, snapshot: KEY_SNAPSHOT }
  };
})();
