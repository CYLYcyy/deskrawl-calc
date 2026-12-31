/* ==========================================================================
   组合最优解求解器 · 交替坐标上升（黑盒，非严格全局最优）
   --------------------------------------------------------------------------
   需求：各系统的最优解能任意排列组合——"给定天赋页 + 技能原型，求其余系统
   的全局最优"。做法：把构筑拆成 6 个系统，每个系统有自己的单步最优求解器；
   用户锁定任意系统，框架只对未锁系统交替优化（固定其他 → 优化一个 → 收敛）。

   设计红线（与 solver.js 一致）：
   - 只通过 score(cfg)=Engine.simulate(cfg).dps 黑盒接触目标，不读引擎公式；
   - 每步用"候选生成 + 全试算取最大"，不假设凸性/梯度；
   - 结果标注为"高质量近似，非严格全局最优"。

   系统：skills / affix / gems / minion / talents / runes
   用法：
     ComboSolver.solveCombo({ cfg, unlock:['skills','affix','gems'], rounds:2, duration:20 })
     // 分片执行（界面不冻结）：
     const it = ComboSolver.solveComboGen({ cfg, ... });   // yield { frac, note, dps }
   兼容：浏览器 window.ComboSolver / Node vm globalThis.ComboSolver。

   --------------------------------------------------------------------------
   2026-11-30 口径修正（上一版会让"报告值 ≠ 应用值"）：
   1) 传奇不再是独立系统。传奇身份的唯一真源是 gearBuild.slots[].leg，引擎
      消费的是由它派生的 cfg.legendaries。旧版 optEffects 往一个漂浮的
      cfg.legendaries 里写、optAffix 用 buildFullGear 把 12 件整套覆盖掉 →
      试算时装备上没有传奇、应用时又被 applyLegsToBuild 补回去，两边不是
      同一个构筑。现在：改 .leg 的地方一律同步重算 legendaries（withBuild）。
   2) 装备词条在**用户当前 12 件台账上逐件搜索随机词缀**（sl.main 的主位 4 条；
      「部位自带主词条」sl.base = 武器伤害/速度/护甲不参与搜索），保留稀有度/装分/
      掷骰/卸下位/传奇身份；不再整套重建（旧版会静默抹掉卸下状态与传奇）。
   3) 符文从用户当前六槽起步（不再从全空开始）、搜索每枚等级 1–6，并且只对
      rarity 5 的套装符文施加"全游戏只能装一枚"（真源 AllowDuplicateEquip）。
   4) 仆从解锁只看训练星级——缰绳 +5 级只加技能/被动数值，不解锁装备与协同槽；
      同时枚举协同被动与单槽仆从装备词条（仆从装备不分部位、无主词条）。
   ========================================================================== */
(function (root) {
  'use strict';
  const D = root.DESKRAWL_DATA || {};
  const E = root.Engine;
  const RD = root.RuneData;
  const MD = root.MinionData;
  const Solver = root.Solver;
  const AF = root.AffixMath;

  const SYSTEMS = ['skills', 'affix', 'gems', 'minion', 'talents', 'runes'];
  const SYS_LABEL = {
    skills: '技能配置', affix: '装备（12 件 + 传奇）', gems: '宝石镶嵌',
    minion: '仆从配置', talents: '天赋页', runes: '符文页'
  };
  const RUNE_LEVEL_MAX = 6;      // 与界面 / store.sanitizeRuneSlots 的等级上限一致
  const SYN_FIELDS = ['all', 'physical', 'fire', 'cold', 'lightning', 'poison', 'arcane',
    'cc', 'cd', 'as', 'cdr', 'basic', 'strong', 'special', 'dot',
    'vs.elite', 'vs.vulnerable', 'vs.injured', 'vs.slowed'];

  const clone = x => JSON.parse(JSON.stringify(x));
  let TRIALS = 0;                // 累计试算次数：结果页如实报出来，便于判断"这轮搜索够不够"
  const score = (cfg, duration) => {
    TRIALS++;
    try { return E.simulate(cfg, { duration: duration || 20, lite: true }).dps; }
    catch (e) { return -1; }
  };

  /* ---------------- 装备通用：部位名映射 / 传奇身份同步 ---------------- */

  /* slot 数字 → 中文部位名（两枚戒指同为「戒指」，传奇槽位上限 2，与 attachLegs 一致） */
  const SLOT_ZH = (() => {
    const m = {};
    ((AF && AF.SLOT_ORDER_FULL) || []).forEach(d => {
      m[d.slot] = String(d.name).replace(/\s*[①②]/g, '');
    });
    return m;
  })();
  const LEG_BY_ID = {};
  (D.LEGENDARIES || []).forEach(L => { LEG_BY_ID[L.id] = L; });
  const slotsOf = gb => (gb && Array.isArray(gb.slots) ? gb.slots : []);
  const capOf = L => (L.slot === '戒指' ? 2 : 1);

  /* 传奇身份派生：唯一实现在 Engine.deriveLegendaries（与 store / app / CLI 同源）——
     卸下件不提供特效、按部位校验、同 id 去重、戒指最多 2 枚、职业不符不生效、有身份无词条不生效。
     求解器将来要进 Worker（Worker 不加载 store.js），所以只能委托 engine.js，不许在这里再写一份。 */
  function legsOfBuild(gb, classKey) {
    return E.deriveLegendaries(gb, classKey);
  }

  /* 关键不变量：patch 了 gearBuild 就必须一起 patch legendaries。
     少这一步 = 引擎读不到传奇特效 = 试算出的"最优"是个没有传奇的假世界。 */
  function withBuild(cfg, gb, classKey) {
    if (!slotsOf(gb).length) return Object.assign({}, cfg, { gearBuild: gb || cfg.gearBuild });
    return Object.assign({}, cfg, { gearBuild: gb, legendaries: legsOfBuild(gb, classKey || cfg.classKey) });
  }

  /* ---------------- A3：不产出「只勾被动」的传奇 ----------------
     Engine.deriveLegendaries 第 4 条：有身份、但主副随机词条全空 ⇒ 这件传奇**不生效**
     （神圣 / 远古神圣是固定词条表，例外）。求解器若只写 .leg 不写词条，交给用户的就是
     「界面显示传奇、身上零词条零被动」的假件；而补救它只能靠补词条——猜词条等于编数值
     （AGENTS.md 禁区 8），所以这里只做「不写」和「摘掉」，绝不生成词条：
       1) 写之前先判 legCapable：要么现在就有词条（或固定词条表），要么阶段 2 确实会把它填上
          （词条数有真源、部位池非空、不是固定表件）。填不上就干脆不写 leg。
       2) 收尾再扫一遍 legHasAffix：仍然空的 leg 一律摘掉——摘掉不改 dps，引擎本来就忽略它，
          改的只是「一件传奇却没有任何属性」这个假身份。 */
  const hasAffix = sl => !!((sl && Array.isArray(sl.main) && sl.main.length) ||
                            (sl && Array.isArray(sl.secondary) && sl.secondary.length));
  /* 逐词条掷骰：改词条列表时保留同 stat 旧掷骰，新词条用整件 roll 兜底（不改变用户已有数值）。 */
  const defaultRollOf = it => {
    const r = it && it.roll != null ? Number(it.roll) : 1;
    return isFinite(r) ? r : 1;
  };
  const syncAffixList = (it, field, list) => {
    const rollsField = field === 'main' ? 'mainRolls' : 'secondaryRolls';
    const old = Array.isArray(it[field]) ? it[field] : [];
    const oldR = Array.isArray(it[rollsField]) ? it[rollsField] : [];
    const def = defaultRollOf(it);
    it[field] = list.slice();
    it[rollsField] = list.map(st => {
      const i = old.indexOf(st);
      return i >= 0 && oldR[i] != null ? Number(oldR[i]) : def;
    });
  };
  const normRarity = r => (AF && typeof AF.normalizeRarity === 'function' ? AF.normalizeRarity(r) : (r === 'ancient' ? 'ancientLegendary' : r));
  const rarityModelOf = (gb, sl) => ((AF && AF.RARITY_MODEL) || {})[normRarity((sl && sl.rarity) || (gb && gb.rarity))] || {};
  /* 与引擎同口径：固定词条表稀有度不算「缺词条」 */
  const legHasAffix = (gb, sl) => !!(rarityModelOf(gb, sl).fixed || hasAffix(sl));
  /* 阶段 2 会不会给这件填上随机词条（决定「现在空、但将来有」能不能先写 leg） */
  function legFillable(gb, sl, classKey) {
    if (!sl) return false;
    const model = rarityModelOf(gb, sl);
    if (!(Number(model.main) > 0)) return false;          // 词条数无真源 / 为 0 的稀有度：阶段 2 会跳过
    if (sl.divineId) return false;                        // 固定表件：阶段 2 跳过
    const cbit = ((AF && AF.CLASS_BITS) || {})[String(classKey || (gb && gb.classKey) || '').toLowerCase()] || 0;
    const pool = ((AF && AF.SLOT_POOLS) || {})[sl.slot] || [];
    const excl = (AF && AF.CLASS_EXCLUDE) || {};
    return pool.some(st => !(cbit && excl[st] && (excl[st] & cbit)));
  }
  const legCapable = (gb, sl, classKey) => legHasAffix(gb, sl) || legFillable(gb, sl, classKey);
  /* 摘掉「有身份、没词条」的死传奇，返回摘掉件数。与 deriveLegendaries 第 4 条同口径：
     固定词条表稀有度例外；卸下件不动（身份留着，等用户重新穿上）。
     摘掉不改 dps——引擎本来就忽略这种身份，所以它是纯状态收口，不是数值改动。 */
  function stripDeadLegs(gb) {
    let n = 0;
    slotsOf(gb).forEach(sl => {
      if (!sl || !sl.leg) return;
      if (sl.none || sl.unequipped) return;
      if (legHasAffix(gb, sl)) return;
      sl.leg = '';
      n++;
    });
    return n;
  }

  /* ---------- 各系统单步最优（生成器：yield {frac,note} 让界面能分片不冻结） ----------
     返回 { patch, dps, info }；patch 是 cfg 字段的增量。 */

  /* 技能：枚举 basic×strong×(特殊1,特殊2) 组合，含留空；特殊不重复。 */
  function* optSkillsGen(cfg, dur) {
    const c = D.CLASSES[cfg.classKey];
    if (!c) return null;
    const basics = [''].concat((c.basics || []).map(a => a.id));
    const strongs = [''].concat((c.strongs || []).map(a => a.id));
    const specials = (c.specials || []).map(a => a.id);
    const spSets = [['', '']];
    specials.forEach(a => spSets.push([a, '']));
    for (let i = 0; i < specials.length; i++)
      for (let j = i + 1; j < specials.length; j++)
        spSets.push([specials[i], specials[j]]);
    let best = null, done = 0;
    const total = basics.length * strongs.length * spSets.length;
    for (const b of basics) {
      for (const s of strongs) for (const sp of spSets) {
        const skills = { basic: b, strong: s, special1: sp[0], special2: sp[1] };
        const dps = score(Object.assign({}, cfg, { skills }), dur);
        if (!best || dps > best.dps) best = { dps, patch: { skills } };
        done++;
      }
      yield { frac: done / total, note: `技能 ${done}/${total}` };
    }
    best.combos = total;
    return best;
  }

  /* 装备（12 件 + 传奇）：两个阶段，全部在用户当前台账上就地改。
     阶段 1 传奇身份：逐个候选传奇试"穿到同部位空位 / 顶掉同部位已有传奇"。
     阶段 2 随机词缀：逐件、逐条贪心——按部位池里"下一条最赚的词条"填满 N 条主位词缀。
     不动的：稀有度 / 装分 / 掷骰 / 卸下位(none) / 神圣固定表(divineId) / 副位词缀 / sl.base 主词条。 */
  function* optAffixGen(cfg, dur) {
    if (!AF || !slotsOf(cfg.gearBuild).length) return null;   // 没有逐件台账 → 无从优化
    const t0 = TRIALS;
    let gb = clone(cfg.gearBuild);
    let curDps = score(withBuild(cfg, gb), dur);
    const model = (AF.RARITY_MODEL || {})[normRarity(gb.rarity)] || {};

    /* --- 阶段 1：传奇身份（等价于界面上"给这一件穿上传奇"） --- */
    const pool = (D.LEGENDARIES || []).filter(L =>
      !L.cls || L.cls.indexOf(cfg.classKey) >= 0 || L.cls === 15);
    for (let round = 0; round < 2 && pool.length; round++) {
      let improved = false;
      for (let li = 0; li < pool.length; li++) {
        const L = pool[li];
        /* 候选位：同部位、已装备、非神圣（界面也不允许给神圣件穿传奇）、当前不是它 */
        const spots = [];
        slotsOf(gb).forEach((sl, i) => {
          if (!sl || sl.none) return;
          if (SLOT_ZH[sl.slot] !== L.slot) return;
          if (sl.rarity === 'divine' || sl.rarity === 'ancientDivine') return;
          if (sl.leg === L.id) return;
          spots.push(i);
        });
        for (const i of spots) {
          const trial = clone(gb);
          trial.slots[i].leg = L.id;
          /* A3：这件拿不到生效的被动的 leg 不写（不猜词条、不造属性） */
          if (!legCapable(gb, trial.slots[i], cfg.classKey)) continue;
          const d = score(withBuild(cfg, trial), dur);
          if (d > curDps + 1e-6) { gb = trial; curDps = d; improved = true; }
        }
        if (li % 6 === 0) yield { frac: (round + li / pool.length) * 0.45 / 2, note: `传奇 ${li + 1}/${pool.length}` };
      }
      /* 也试一次"全摘掉"：极少数情况下传奇特效是负收益 */
      const bare = clone(gb);
      let had = false;
      bare.slots.forEach(s => { if (s && s.leg) { s.leg = ''; had = true; } });
      if (had) {
        const d = score(withBuild(cfg, bare), dur);
        if (d > curDps + 1e-6) { gb = bare; curDps = d; improved = true; }
      }
      if (!improved) break;
    }

    /* --- 阶段 2：随机词缀逐件贪心（神圣件走固定词条表，跳过） --- */
    const cbit = (AF.CLASS_BITS || {})[String(cfg.classKey || '').toLowerCase()] || 0;
    const order = AF.SLOT_ORDER_FULL || [];
    let affixSlots = 0;
    for (let oi = 0; oi < order.length; oi++) {
      const d = order[oi];
      yield { frac: 0.45 + 0.55 * (oi / Math.max(1, order.length)), note: `词条 ${d.name}` };
      const item = slotsOf(gb).find(s => s && s.key === d.key);
      if (!item || item.none || item.divineId) continue;
      const poolStats = AF.SLOT_POOLS[d.slot] || [];
      const avail = poolStats.filter(st => !(cbit && AF.CLASS_EXCLUDE[st] && (AF.CLASS_EXCLUDE[st] & cbit)));
      const want = model.main || (item.main || []).length || 0;
      if (!want || !avail.length) continue;
      affixSlots++;
      const picked = [];
      for (let k = 0; k < want; k++) {
        let bestSt = null, bestD = curDps;
        for (const st of avail) {
          if (picked.indexOf(st) >= 0) continue;
          const trial = clone(gb);
          const it = trial.slots.find(s => s && s.key === d.key);
          syncAffixList(it, 'main', picked.concat(st));
          const dd = score(withBuild(cfg, trial), dur);
          if (dd > bestD + 1e-6) { bestD = dd; bestSt = st; }
        }
        if (bestSt == null) break;
        picked.push(bestSt);
        const it = gb.slots.find(s => s && s.key === d.key);
        syncAffixList(it, 'main', picked.slice());
        curDps = bestD;
      }
    }

    /* A3 收尾：折腾完仍然没有任何随机词条的 leg 一律摘掉。
       求解器不交出「界面是传奇、实际零属性零被动」的解；摘掉不改 dps（引擎本来就忽略它），
       也绝不反向补词条——补的就是编出来的数值。 */
    const legsStripped = stripDeadLegs(gb);

    const legs = legsOfBuild(gb, cfg.classKey);
    return {
      dps: curDps,
      patch: { gearBuild: gb, legendaries: legs },
      info: { trials: TRIALS - t0, affixSlots, legs: legs.length, legsStripped }
    };
  }

  /* 宝石：调用引擎 solveGems（逐孔贪心）。只对**实际穿着**的部位镶孔——卸下件没孔。 */
  function* optGemsGen(cfg, dur) {
    if (!E || !E.solveGems) return null;
    const t0 = TRIALS;
    const worn = [];
    slotsOf(cfg.gearBuild).forEach(s => {
      if (!s || s.none || s.unequipped) return;
      if (worn.indexOf(s.key || s.slot) < 0) worn.push(s.key || s.slot);
    });
    yield { frac: 0.05, note: '宝石逐孔试算' };
    try {
      // 每件装备各自持有自己的孔位（两枚戒指互不共享），所以按件 key 求解、不按数字槽位。
      const r = E.solveGems(cfg, {
        duration: dur,
        maxGrade: (D.GEMS && D.GEMS.GRADES ? D.GEMS.GRADES.length : 7)
      });
      return { dps: r.bestDps, patch: { gems: r.gems }, info: { trials: TRIALS - t0, slots: worn.length } };
    } catch (e) { return null; }
  }

  /* 仆从：主仆从 × 协同被动 × 单槽仆从装备词条。
     规模控制：先按"无协同无装备"跑一遍粗筛，只对前 4 名做细优化（当前在用的必进）。 */
  function* optMinionGen(cfg, dur) {
    const MIN = D.MINIONS || [];
    if (!MIN.length) return null;
    const t0 = TRIALS;
    const MM = (D.MECHANICS || {}).minion || {};
    const stars = cfg.minionLevel != null ? cfg.minionLevel : (MM.levelMax || 10);
    const gearOpen = stars >= (MM.gearStar || 5);        // 只看训练星级：缰绳不解锁
    const synOpen = stars >= (MM.synergyStar || 10);
    const syns = ((MD && MD.PASSIVES) || [])
      .filter(p => SYN_FIELDS.indexOf(p.field) >= 0)
      .map(p => ({ slave: p.slave, stat: p.stat }));

    /* 粗筛 */
    const rough = [null].concat(MIN.map(m => m.id)).map(mid => {
      const dps = score(Object.assign({}, cfg, { minionId: mid, minionSynergy: null }), dur);
      return { mid, dps };
    }).sort((a, b) => b.dps - a.dps);
    yield { frac: 0.2, note: `仆从粗筛 ${MIN.length} 只` };
    const keep = rough.slice(0, 4);
    if (cfg.minionId && !keep.some(k => k.mid === cfg.minionId)) {
      const own = rough.find(k => k.mid === cfg.minionId);
      if (own) keep.push(own);
    }

    /* 仆从装备：单槽、无主副词条之分，从合并池里贪心取 N 条（N 由稀有度定） */
    const mgModel = (AF && AF.MINION_GEAR) || { rarities: { legendary: { affixes: 3 } } };
    const mgPool = (AF && AF.MINION_POOL) || [];
    const mgCur = cfg.minionGearBuild || null;
    const mgRar = normRarity((mgCur && mgCur.rarity) || 'legendary');
    const mgTier = (mgModel.rarities || {})[mgRar] || {};
    const mgCap = mgTier.affixes || 3;
    const mgIlvl = (mgCur && mgCur.ilvl) || 700;
    const mgMaxRoll = (AF.RARITY_SRC && AF.RARITY_SRC.maxRoll) || 1;
    const mgRoll = (mgCur && mgCur.roll) || (mgTier.roll === 'max' ? mgMaxRoll : 1);
    const mgOldItem = mgCur && Array.isArray(mgCur.slots) ? mgCur.slots[0] : null;
    const mkGear = picked => {
      const oldA = (mgOldItem && Array.isArray(mgOldItem.affixes)) ? mgOldItem.affixes : [];
      const oldR = (mgOldItem && Array.isArray(mgOldItem.affixRolls)) ? mgOldItem.affixRolls : [];
      const rolls = picked.map(st => {
        const i = oldA.indexOf(st);
        return i >= 0 && oldR[i] != null ? Number(oldR[i]) : mgRoll;
      });
      return {
        name: '仆从装备', minion: true, ilvl: mgIlvl, rarity: mgRar, roll: mgRoll,
        classKey: cfg.classKey, element: cfg.element,
        slots: [{ minion: true, rarity: mgRar, ilvl: mgIlvl, roll: mgRoll, affixes: picked.slice(), affixRolls: rolls }]
      };
    };
    const gearOf = (mid, syn, baseDps) => {
      if (!gearOpen || !mgPool.length) return { dps: baseDps, gear: mgCur };
      let bestDps = baseDps, picked = [];
      for (let k = 0; k < mgCap; k++) {
        let bestSt = null, bd = bestDps;
        for (const st of mgPool) {
          if (picked.indexOf(st) >= 0) continue;
          const d = score(Object.assign({}, cfg, {
            minionId: mid, minionSynergy: syn, minionGearBuild: mkGear(picked.concat(st))
          }), dur);
          if (d > bd + 1e-6) { bd = d; bestSt = st; }
        }
        if (bestSt == null) break;
        picked.push(bestSt); bestDps = bd;
      }
      return { dps: bestDps, gear: picked.length ? mkGear(picked) : mgCur };
    };

    let best = null, ki = 0;
    for (const k of keep) {
      ki++;
      yield { frac: 0.2 + 0.8 * (ki / keep.length), note: `仆从细算 ${ki}/${keep.length}` };
      const base = Object.assign({}, cfg, { minionId: k.mid });
      let localBest = { dps: k.dps, mid: k.mid, syn: null };
      /* 协同被动（10 星才开） */
      if (synOpen && k.mid) {
        for (const s of syns) {
          const d = score(Object.assign({}, base, { minionSynergy: s }), dur);
          if (d > localBest.dps + 1e-6) localBest = { dps: d, mid: k.mid, syn: s };
        }
      }
      /* 仆从装备（5 星才开） */
      const g = gearOf(localBest.mid, localBest.syn, localBest.dps);
      const fin = { dps: g.dps, mid: localBest.mid, syn: localBest.syn, gear: g.gear };
      if (!best || fin.dps > best.dps) best = fin;
    }
    if (!best) return null;
    return {
      dps: best.dps,
      patch: { minionId: best.mid, minionSynergy: best.syn, minionGearBuild: best.gear || null },
      info: { trials: TRIALS - t0, gearOpen, synOpen, kept: keep.length }
    };
  }

  /* 天赋：走 solver.js 的 solveGen（同一个黑盒坐标下降，但可以分片推进） */
  function* optTalentsGen(cfg, dur) {
    if (!Solver) return null;
    const t0 = TRIALS;
    const req = { cfg, duration: Math.min(dur, 16), tier: 'quick' };
    try {
      if (Solver.createContext && Solver.solveGen) {
        const ctx = Solver.createContext(req);
        const it = Solver.solveGen(ctx);
        let step = it.next();
        while (!step.done) {
          const v = step.value || {};
          yield { frac: Math.min(0.98, (v.pct || 0) / 100), note: '天赋 ' + (v.pct || 0) + '%' };
          step = it.next();
        }
        const r = step.value;
        return { dps: r.dps, patch: { talents: r.talents }, info: { trials: TRIALS - t0 } };
      }
      const r = Solver.solve(req);
      return { dps: r.dps, patch: { talents: r.talents }, info: { trials: TRIALS - t0 } };
    } catch (e) { return null; }
  }

  /* 符文六槽：从用户当前六槽起步，逐槽贪心。
     - 等级：身份在 L6（满级）比，选定后 1–6 扫一遍取最优（等级无资源成本模型）；
     - 重复：只有 rarity 5 的套装符文"全游戏只能装一枚"，其余 121 条允许重复。 */
  function* optRunesGen(cfg, dur) {
    if (!RD || !RD.RUNES) return null;
    const t0 = TRIALS;
    const clsBit = ({ warrior: 1, sorcerer: 2, hunter: 4, monk: 8 })[cfg.classKey] || 1;
    const pool = RD.RUNES.filter(r => r.cls === clsBit || r.cls === 15);
    if (!pool.length) return null;
    const byId = {};
    RD.RUNES.forEach(r => { byId[r.id] = r; });
    const noDup = id => { const d = byId[id]; return !!(d && +d.rarity === 5); };  // AllowDuplicateEquip
    const buildCfg = slots => {
      const runes = slots.filter(Boolean).map(x => ({ id: x.id, level: x.level }));
      const cnt = {};
      runes.forEach(r => { const def = byId[r.id]; if (def && def.setId) cnt[def.setId] = (cnt[def.setId] || 0) + 1; });
      const equippedSets = Object.keys(cnt).map(setId => ({ setId, count: cnt[setId] }));
      return Object.assign({}, cfg, { runes, equippedSets, setId: null, setCount: 0 });
    };
    /* 起点 = 当前六槽（旧版从全空开始，会把已配好的 2/4/6 件套装全部拆掉重来） */
    let slots = (Array.isArray(cfg.runeSlots) ? cfg.runeSlots.slice(0, 6) : []).slice();
    while (slots.length < 6) slots.push(null);
    slots = slots.map(x => (x && x.id && byId[x.id]
      ? { id: x.id, level: Math.max(1, Math.min(RUNE_LEVEL_MAX, x.level || 1)) }
      : null));
    let bestDps = score(buildCfg(slots), dur);

    for (let round = 0; round < 2; round++) {
      let improved = false;
      for (let i = 0; i < 6; i++) {
        yield { frac: (round * 6 + i) / 12, note: `符文槽 ${i + 1}/6` };
        const usedElsewhere = slots.filter((s, j) => j !== i && s).map(s => s.id);
        const blocked = usedElsewhere.filter(noDup);
        let bestId = null, bestLv = RUNE_LEVEL_MAX, bestD = bestDps;
        for (const r of pool) {
          if (noDup(r.id) && blocked.indexOf(r.id) >= 0) continue;
          const trial = slots.slice();
          trial[i] = { id: r.id, level: RUNE_LEVEL_MAX };
          const d = score(buildCfg(trial), dur);
          if (d > bestD + 1e-6) { bestD = d; bestId = r.id; }
        }
        /* 留空也是合法选项（少一件套装件数换别的收益） */
        const empty = slots.slice(); empty[i] = null;
        const dE = score(buildCfg(empty), dur);
        if (dE > bestD + 1e-6) { bestD = dE; bestId = null; }
        /* 等级扫描：等级只改数值，不改合法性 */
        if (bestId) {
          for (let lv = 1; lv <= RUNE_LEVEL_MAX; lv++) {
            const trial = slots.slice();
            trial[i] = { id: bestId, level: lv };
            const d = score(buildCfg(trial), dur);
            if (d > bestD + 1e-6) { bestD = d; bestLv = lv; }
          }
        }
        if (bestD > bestDps + 1e-6) {
          slots[i] = bestId ? { id: bestId, level: bestLv } : null;
          bestDps = bestD;
          improved = true;
        }
      }
      if (!improved) break;
    }
    const built = buildCfg(slots);
    return {
      dps: bestDps,
      patch: {
        runeSlots: slots, runes: built.runes, equippedSets: built.equippedSets,
        setId: null, setCount: 0
      },
      info: { trials: TRIALS - t0, filled: slots.filter(Boolean).length }
    };
  }

  const OPTIMIZERS_GEN = {
    skills: optSkillsGen, affix: optAffixGen, gems: optGemsGen,
    minion: optMinionGen, talents: optTalentsGen, runes: optRunesGen
  };

  /* 同步包装：把生成器一次跑完（Node / 老调用点用） */
  function drain(gen) {
    let r = gen.next();
    while (!r.done) r = gen.next();
    return r.value;
  }
  const OPTIMIZERS = {};
  Object.keys(OPTIMIZERS_GEN).forEach(k => {
    OPTIMIZERS[k] = (cfg, dur) => drain(OPTIMIZERS_GEN[k](cfg, dur));
  });

  /* ---------------- 可解释性：逐步差异（纯函数，不调 score，不改 TRIALS） ----------------
     只读两次配置的 diff，把「这一步到底动了什么」翻成人话。diff 为空就返回空数组，
     不为了凑字数硬编。数值口径与 affix.js 的 buildGear 一致（公式 + 掷骰 + 稀有度换算），
     但这里**只用于描述**，不参与任何打分。 */

  /* 技能 id → 中文名（全职业一次建表，避免每步查数据） */
  const ABILITY_NAMES = (() => {
    const m = {};
    Object.keys(D.CLASSES || {}).forEach(k => {
      const c = D.CLASSES[k] || {};
      [].concat(c.basics || [], c.strongs || [], c.specials || []).forEach(a => { if (a && a.id) m[a.id] = a.name; });
    });
    return m;
  })();
  const SKILL_KEYS = [['basic', '普攻'], ['strong', '强力攻击'], ['special1', '特殊技能 1'], ['special2', '特殊技能 2']];
  const TALENT_NAMES = (() => {
    const m = {};
    Object.keys(D.CLASSES || {}).forEach(k => {
      const c = D.CLASSES[k] || {};
      (c.talents || []).forEach(row => (row.items || []).forEach(t => { if (t && t.id) m[k + ':' + t.id] = t.name; }));
    });
    return m;
  })();
  const RUNE_NAMES = (() => {
    const m = {};
    ((RD && RD.RUNES) || []).forEach(r => { if (r && r.id) m[r.id] = r.name; });
    return m;
  })();
  const RUNE_SET_NAMES = (() => {
    const m = {};
    ((RD && RD.SETS) || []).forEach(s => { if (s && s.id) m[s.id] = s.name; });
    return m;
  })();
  const MINION_NAMES = (() => {
    const m = {};
    (D.MINIONS || []).forEach(x => { if (x && x.id) m[x.id] = x.name; });
    return m;
  })();

  const numText = v => {
    const n = Number(v) || 0;
    return Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1);
  };
  const signed = v => (v > 0 ? '+' : (v < 0 ? '-' : '')) + numText(Math.abs(v));
  const statName = st => (AF && AF.STAT_NAMES && AF.STAT_NAMES[st]) || ('词条' + st);
  const slotNameOf = key => {
    const d = ((AF && AF.SLOT_ORDER_FULL) || []).find(x => x.key === key);
    return d ? String(d.name).replace(/\s*[①②]/g, '') : String(key || '');
  };
  const legName = id => (LEG_BY_ID[id] || {}).name || id;
  const GEM_KEY_ZH = { weapon: '武器', helm: '头盔', shoulder: '肩甲', chest: '胸甲', gloves: '手套', belt: '腰带', pants: '护腿', boots: '靴子', neck: '项链', ring1: '戒指①', ring2: '戒指②', back: '披风' };

  /* 一件装备的词条按「显示单位」求和（与 affix.js affixValue 同式；神圣固定表不按公式，跳过） */
  function affixAgg(gb) {
    const out = {};
    slotsOf(gb).forEach(sl => {
      if (!sl || sl.none || sl.unequipped) return;
      const list = [].concat(Array.isArray(sl.main) ? sl.main : [], Array.isArray(sl.secondary) ? sl.secondary : []);
      if (!list.length) return;
      const rarity = normRarity(sl.rarity || (gb && gb.rarity) || 'legendary');
      if (rarity === 'divine' || rarity === 'ancientDivine') return;
      const black = rarity === 'blackMist' || (rarity === 'legendary' && sl.blackMist === true);
      const ancient = rarity === 'ancientLegendary' || sl.ancient === true;
      const effRarity = (black || ancient) ? 'legendary' : rarity;
      const ilvl = sl.ilvl != null ? Number(sl.ilvl) : (Number(gb && gb.ilvl) || 700);
      const maxRoll = (AF.RARITY_SRC && AF.RARITY_SRC.maxRoll) || 1;
      const defRoll = sl.roll != null ? sl.roll : ((black || ancient) ? maxRoll : 1.0);
      const main = Array.isArray(sl.main) ? sl.main : [], sec = Array.isArray(sl.secondary) ? sl.secondary : [];
      const mainR = Array.isArray(sl.mainRolls) ? sl.mainRolls : [];
      const secR = Array.isArray(sl.secondaryRolls) ? sl.secondaryRolls : [];
      const vals = [];
      main.forEach((st, i) => vals.push([st, mainR[i] != null ? Number(mainR[i]) : defRoll]));
      sec.forEach((st, i) => vals.push([st, secR[i] != null ? Number(secR[i]) : defRoll]));
      vals.forEach(([st, roll]) => {
        if (st == null) return;
        const v = (AF && typeof AF.affixValue === 'function') ? AF.affixValue(ilvl, effRarity, st, roll) : 0;
        const k = String(st);
        if (!out[k]) out[k] = { stat: +st, sum: 0, items: 0 };
        out[k].sum += v;
        out[k].items += 1;
      });
    });
    return out;
  }

  /* 词条差异：按属性汇总成「力量 +72（3 件）」；超过 10 项折叠一句 */
  function diffAffix(prevGb, nextGb, prefix) {
    const a = affixAgg(prevGb), b = affixAgg(nextGb);
    const rows = [];
    Object.keys(Object.assign({}, a, b)).forEach(k => {
      const pa = a[k] || { stat: +k, sum: 0, items: 0 };
      const pb = b[k] || { stat: +k, sum: 0, items: 0 };
      const ds = pb.sum - pa.sum, di = pb.items - pa.items;
      if (Math.abs(ds) < 0.05 && di === 0) return;
      rows.push({ stat: +k, ds, di });
    });
    rows.sort((x, y) => Math.abs(y.ds) - Math.abs(x.ds));
    const out = rows.slice(0, 10).map(r => {
      const cnt = r.di > 0 ? r.di : (r.di < 0 ? -r.di : 1);
      return (prefix || '') + statName(r.stat) + ' ' + signed(r.ds) + '（' + cnt + ' 件）';
    });
    if (rows.length > 10) out.push('…等 ' + rows.length + ' 项词条');
    return out;
  }

  /* 传奇身份：换位 / 摘除 / 换上 */
  function diffLegs(prevGb, nextGb) {
    const idx = gb => {
      const m = {};
      slotsOf(gb).forEach(sl => { if (sl && sl.leg && !sl.none && !sl.unequipped) m[sl.leg] = sl.key; });
      return m;
    };
    const a = idx(prevGb), b = idx(nextGb);
    const out = [];
    Object.keys(a).forEach(id => {
      if (!(id in b)) out.push('「' + legName(id) + '」被摘除（原 ' + slotNameOf(a[id]) + '）');
      else if (a[id] !== b[id]) out.push('「' + legName(id) + '」：' + slotNameOf(a[id]) + ' → ' + slotNameOf(b[id]));
    });
    Object.keys(b).forEach(id => { if (!(id in a)) out.push('「' + legName(id) + '」换上（' + slotNameOf(b[id]) + '）'); });
    return out;
  }

  function diffSkills(prevCfg, nextCfg) {
    const p = prevCfg.skills || {}, n = nextCfg.skills || {}, out = [];
    SKILL_KEYS.forEach(([k, label]) => {
      const a = p[k] || '', b = n[k] || '';
      if (a === b) return;
      out.push(label + '：' + (ABILITY_NAMES[a] || a || '空') + ' → ' + (ABILITY_NAMES[b] || b || '空'));
    });
    return out;
  }

  function gemIndex(gems) {
    const m = {};
    Object.keys(gems || {}).forEach(k => {
      (gems[k] || []).forEach(g => {
        if (!g || !g.fam) return;
        const nm = (D.GEMS && typeof D.GEMS.name === 'function') ? D.GEMS.name(g.fam, g.lv) : (g.fam + ' L' + g.lv);
        m[k] = m[k] || {};
        m[k][nm] = (m[k][nm] || 0) + 1;
      });
    });
    return m;
  }
  const gemText = idx => Object.keys(idx).map(nm => nm + (idx[nm] > 1 ? '×' + idx[nm] : '')).join('、') || '空';

  function diffGems(prevCfg, nextCfg) {
    const a = gemIndex(prevCfg.gems), b = gemIndex(nextCfg.gems), out = [];
    Object.keys(Object.assign({}, a, b)).forEach(k => {
      const sa = gemText(a[k] || {}), sb = gemText(b[k] || {});
      if (sa === sb) return;
      out.push('宝石 ' + (GEM_KEY_ZH[k] || SLOT_ZH[k] || (k + ' 号位')) + '：' + sa + ' → ' + sb);
    });
    return out;
  }

  function passiveTitle(syn) {
    if (!syn || !syn.slave) return '无';
    const p = ((MD && MD.PASSIVES) || []).find(x => x.slave === syn.slave && (syn.stat == null || +x.stat === +syn.stat));
    if (!p) return String(syn.slave);
    return (p.slaveZh && p.slaveZh !== syn.slave ? p.slaveZh + ' · ' : '') + (p.title || '') + (p.statName ? '（' + p.statName + '）' : '');
  }

  function diffMinion(prevCfg, nextCfg) {
    const out = [];
    const a = prevCfg.minionId || '', b = nextCfg.minionId || '';
    if (a !== b) out.push('仆从：' + (MINION_NAMES[a] || a || '无') + ' → ' + (MINION_NAMES[b] || b || '无'));
    const pa = JSON.stringify(prevCfg.minionSynergy || null), pb = JSON.stringify(nextCfg.minionSynergy || null);
    if (pa !== pb) out.push('协同被动：' + passiveTitle(prevCfg.minionSynergy) + ' → ' + passiveTitle(nextCfg.minionSynergy));
    if (prevCfg.minionGearBuild || nextCfg.minionGearBuild) diffAffix(prevCfg.minionGearBuild, nextCfg.minionGearBuild, '仆从装备 ').forEach(x => out.push(x));
    return out;
  }

  function diffTalents(prevCfg, nextCfg, classKey) {
    const a = prevCfg.talents || {}, b = nextCfg.talents || {}, out = [];
    Object.keys(Object.assign({}, a, b)).forEach(id => {
      const pa = +a[id] || 0, pb = +b[id] || 0;
      if (pa === pb) return;
      const nm = TALENT_NAMES[classKey + ':' + id] || id;
      out.push('天赋「' + nm + '」' + (pa === 0 ? ' +' + pb : (pb === 0 ? ' -' + pa : ' ' + pa + ' → ' + pb)));
    });
    return out;
  }

  function diffRunes(prevCfg, nextCfg) {
    const out = [];
    const a = prevCfg.runeSlots || [], b = nextCfg.runeSlots || [];
    const n = Math.max(a.length, b.length, 6);
    for (let i = 0; i < n; i++) {
      const x = a[i], y = b[i];
      const sx = x ? ((RUNE_NAMES[x.id] || x.id) + ' L' + (x.level || 0)) : '无';
      const sy = y ? ((RUNE_NAMES[y.id] || y.id) + ' L' + (y.level || 0)) : '无';
      if (sx === sy) continue;
      out.push('符文 ' + (i + 1) + ' 号槽：' + sx + ' → ' + sy);
    }
    const setText = sets => ((sets || []).slice().sort((p, q) => String(p.setId).localeCompare(String(q.setId)))
      .map(s => (RUNE_SET_NAMES[s.setId] || s.setId) + ' ' + s.count + ' 件').join('、') || '无');
    if (setText(prevCfg.equippedSets) !== setText(nextCfg.equippedSets)) {
      out.push('符文套装：' + setText(prevCfg.equippedSets) + ' → ' + setText(nextCfg.equippedSets));
    }
    return out;
  }

  /* 对外唯一入口：给定两个配置 + 系统名，返回这一系统改动的中文描述数组。
     ——纯函数：不读模块状态、不调 score、不写回入参。 */
  function describePatch(prevCfg, nextCfg, sys, classKey) {
    prevCfg = prevCfg || {};
    nextCfg = nextCfg || {};
    const ck = classKey || nextCfg.classKey || prevCfg.classKey;
    try {
      if (sys === 'skills') return diffSkills(prevCfg, nextCfg);
      if (sys === 'affix') return diffLegs(prevCfg.gearBuild, nextCfg.gearBuild).concat(diffAffix(prevCfg.gearBuild, nextCfg.gearBuild, ''));
      if (sys === 'gems') return diffGems(prevCfg, nextCfg);
      if (sys === 'minion') return diffMinion(prevCfg, nextCfg);
      if (sys === 'talents') return diffTalents(prevCfg, nextCfg, ck);
      if (sys === 'runes') return diffRunes(prevCfg, nextCfg);
      return [];
    } catch (e) { return []; }   // 描述失败绝不影响求解结果
  }

  /* ---------- 主框架：交替坐标上升（生成器版，可分片执行） ---------- */
  function* solveComboGen(opts) {
    opts = opts || {};
    const cfg = clone(opts.cfg || {});
    const duration = opts.duration || 20;
    const rounds = opts.rounds || 2;
    const locked = opts.locked || [];               // 锁定的系统（不优化）
    let unlock = (opts.unlock || SYSTEMS.filter(s => locked.indexOf(s) < 0)).slice();
    unlock = unlock.filter(s => SYSTEMS.indexOf(s) >= 0 && locked.indexOf(s) < 0);
    TRIALS = 0;
    const startDps = score(cfg, duration);
    const history = [{ step: 'start', dps: startDps }];
    let curCfg = cfg, curDps = startDps;
    let step = 0;
    const totalSteps = Math.max(1, rounds * unlock.length);
    for (let round = 0; round < rounds; round++) {
      for (const sys of unlock) {
        const label = `第${round + 1}轮 · ${SYS_LABEL[sys] || sys}`;
        yield { frac: step / totalSteps, note: label, dps: curDps, stage: label };
        const gen = OPTIMIZERS_GEN[sys];
        if (!gen) { step++; continue; }
        let res = null;
        const it = gen(curCfg, duration);
        let r = it.next();
        while (!r.done) {
          const v = r.value || {};
          const frac = (step + Math.max(0, Math.min(0.99, v.frac || 0))) / totalSteps;
          yield { frac, note: label + ' · ' + (v.note || ''), dps: curDps, stage: label };
          r = it.next();
        }
        res = r.value;
        const beforeCfg = curCfg;               // 本步开始前的配置（≈ history 上一行的状态）
        let accepted = false, triedCfg = null;
        if (res && res.patch) {
          const trial = Object.assign({}, curCfg, res.patch);
          triedCfg = trial;
          const d = score(trial, duration);
          if (d > curDps + 1e-6) { curCfg = trial; curDps = d; accepted = true; }
        }
        /* 每步补可解释字段：label / delta（相对上一步的真实变差）/ gainFromStart / accepted / changes。
           describePatch 只读 diff，不调 score、不动 TRIALS；accepted=false 的步照实记（不合并、不隐藏），
           changes 记的是「试过但没被采用」的候选差异。 */
        const prevDps = history[history.length - 1].dps;
        history.push({
          step: step + 1, system: sys, label: label, dps: curDps,
          delta: curDps - prevDps,
          gainFromStart: startDps ? (curDps / startDps - 1) * 100 : 0,
          accepted: accepted,
          trials: res && res.info ? res.info.trials : null,
          changes: describePatch(beforeCfg, accepted ? curCfg : (triedCfg || beforeCfg), sys, curCfg.classKey || cfg.classKey)
        });
        step++;
        yield { frac: step / totalSteps, note: label + ' 完成', dps: curDps, stage: label };
      }
    }
    /* A3 最终收口：上面每个系统只接受「dps 变高」的 patch，所以纯状态修正（摘掉没词条的传奇身份）
       会在那道门被丢掉。这里对最终台账再扫一遍，保证交出去的解里不存在「有身份、拿不到被动」的装备。
       摘身份不改 dps（引擎本来就忽略这种身份），只有解锁了 affix 才动——锁了词条就是用户明确说别碰装备。 */
    if (unlock.indexOf('affix') >= 0 && curCfg && curCfg.gearBuild) {
      const gb = clone(curCfg.gearBuild);
      if (stripDeadLegs(gb)) {
        curCfg = Object.assign({}, curCfg, { gearBuild: gb, legendaries: legsOfBuild(gb, curCfg.classKey) });
      }
    }
    return {
      cfg: curCfg, startDps, dps: curDps, gainPct: startDps ? (curDps / startDps - 1) * 100 : 0,
      unlock, locked, rounds, history, trials: TRIALS,
      approximate: true,
      note: '交替坐标上升的近似最优解：每个系统都在**你当前构筑**上做黑盒候选试算，交替优化至收敛；非严格全局最优。装备只动随机词缀与传奇身份（不动稀有度/装分/卸下位/部位自带主词条），符文等级按满级 L6 取'
    };
  }

  function solveCombo(opts) { return drain(solveComboGen(opts)); }

  root.ComboSolver = {
    SYSTEMS, SYS_LABEL, solveCombo, solveComboGen, score, optimizers: OPTIMIZERS,
    optimizersGen: OPTIMIZERS_GEN, legsOfBuild, withBuild, describePatch, approximate: true
  };
})(typeof window !== 'undefined' ? window : globalThis);
