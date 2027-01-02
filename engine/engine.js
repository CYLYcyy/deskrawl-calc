/* ==========================================================================
   桌面破坏神 · 伤害引擎
   公式来源: 机制真源（truth/claims.json、truth/mechanics.json）与 kernel/ 规格；不以社区资料或官方文案为证据
   最终伤害 = 基础伤害 × 主属性 × 元素 × 暴击期望 × 条件伤 × 类型伤 × 易伤 × 减伤
   ========================================================================== */
window.Engine = (function () {
  const D = window.DESKRAWL_DATA;
  const CLASSES = D.CLASSES;

  // 归一化技能标签
  Object.values(CLASSES).forEach(c => {
    (c.basics || []).forEach(a => { a.type = 'basic'; });
    (c.strongs || []).forEach(a => { a.type = 'strong'; });
    (c.specials || []).forEach(a => { a.type = 'special'; });
  });

  const GEAR_PRESETS = {
    starter: {
      name: '起步 (70 蓝紫混搭)', main: 320, cc: 15, cd: 120, as: 15,
      ele: 60, type: 30, all: 0, vsElite: 20, vsVuln: 0,
      manaMax: 120, regen: 6, costRed: 5, flat: 20, dps: 200, speed: 1.0, weaponDamage: 200
    },
    mid: {
      name: '中配 (传奇散件)', main: 620, cc: 30, cd: 220, as: 30,
      ele: 120, type: 80, all: 30, vsElite: 50, vsVuln: 40,
      manaMax: 150, regen: 8, costRed: 15, flat: 34, dps: 230, speed: 1.0, weaponDamage: 230
    },
    end: {
      name: '毕业 (古代传奇 +850)', main: 980, cc: 45, cd: 320, as: 50,
      ele: 210, type: 150, all: 60, vsElite: 110, vsVuln: 90,
      manaMax: 180, regen: 10, costRed: 25, flat: 48, dps: 300, speed: 1.0, weaponDamage: 300
    }
  };

  /* 角色页「基础面板」= 装备之外的面板来源（基础值 + 天赋/符文/增益等）。
     装备页逐件词条在此基础上【加算】；两处都不重复计算对方。
     暴伤基础 150% 与暴击率基础 5% 是引擎既有的暴击公式口径（见伤害计算页说明）。 */
  const BASE_GEAR = {
    name: '基础面板（非装备）', main: 0, cc: 5, cd: 150, as: 0,
    all: 0, manaMax: 0, regen: 0, costRed: 0, flat: 0, cdr: 0, dot: 0,
    dps: 200, speed: 1.0, weaponDamage: null,
    eleBonus: { physical: 0, fire: 0, cold: 0, lightning: 0, poison: 0, arcane: 0 },
    typeBonus: { basic: 0, strong: 0, special: 0 },
    vsBonus: { elite: 0, vulnerable: 0, healthy: 0, injured: 0, slowed: 0, immobilized: 0, bleeding: 0, poisoned: 0, burning: 0, distant: 0 }
  };

  const MED = window.DESKRAWL_DATA.MECHANICS;

  /* 并行模块优雅降级：affix.js / runes.js 可能尚未加载 */
  function getAffixMath() {
    return typeof window !== 'undefined' ? window.AffixMath : globalThis.AffixMath;
  }
  function getRuneData() {
    return typeof window !== 'undefined' ? window.RuneData : globalThis.RuneData;
  }
  function getMinionData() {
    return typeof window !== 'undefined' ? window.MinionData : globalThis.MinionData;
  }

  /* ---------------- A1：装备台账 → 传奇身份（全站唯一派生点） ----------------
     传奇身份只存在于 gearBuild.slots[].leg（AGENTS.md 禁区 4），legendaries 是它的只读投影。
     web（app.js / store.js）、求解器（combo-solver.js）、CLI（tools/calc.mjs）必须调这里；
     本函数是这条派生的唯一实现，不得各写一份。
     判定顺序（四条同时为真才承认该传奇生效）：
       1) 卸下件（none / unequipped）不提供传奇特效；
       2) 部位以数字 sl.slot 为准（与 affix.js 的 SLOT_POOLS、engine 的宝石 worn 判定同源），
          部位名只从 AffixMath.SLOT_ORDER_FULL 取，不另存第二份表；
       3) 职业限定不符 / 同 id 重复 / 同部位超上限（戒指 2，其它 1）不认；
       4) 身份在、但主副随机词条都空 ⇒ 这件传奇不生效（原因见 gearIssues）。
     纯函数：不写回入参、不读 cfg。 */

  /* 单件传奇身份的结构校验：只认 legendaries 真源、职业、部位；跨件的重复/上限在 deriveLegendaries 里。 */
  function _legIdentity(sl, classKey, byId) {
    if (!sl || !sl.leg) return { code: 'no-leg' };
    const L = byId[sl.leg];
    if (!L) return { code: 'unknown-leg' };
    if (L.cls && classKey && L.cls.indexOf(classKey) < 0) return { code: 'class-mismatch', L };
    const AF = getAffixMath();
    const order = (AF && AF.SLOT_ORDER_FULL) || [];
    const def = sl.slot == null ? null : order.find(d => d.slot === +sl.slot);
    const slotName = def ? String(def.name).replace(/\s*[①②]/g, '') : '';
    if (slotName !== L.slot) return { code: 'slot-mismatch', L };
    return { L };
  }

  /* 「有传奇身份、但没有任何随机词条」——这本该是「传奇=装备本身」的漏洞，不是合法状态。
     例外：固定词条表稀有度（神圣 / 远古神圣）本来就不掷 4+1 随机词缀，词条在 divineId 里，
     main/secondary 天生为空，不能因此判它「缺词条」，否则神装上的传奇被动会凭空消失。 */
  function _legWithoutAffix(sl, fallbackRarity) {
    const AF = getAffixMath();
    const rawRar = (sl && sl.rarity) || fallbackRarity;
    const rar = AF && typeof AF.normalizeRarity === 'function' ? AF.normalizeRarity(rawRar) : rawRar;
    const model = AF && AF.RARITY_MODEL && AF.RARITY_MODEL[rar];
    if (model && model.fixed) return false;
    const m = Array.isArray(sl && sl.main) ? sl.main : [];
    const s = Array.isArray(sl && sl.secondary) ? sl.secondary : [];
    return !m.length && !s.length;
  }

  function _legendaryIndex() {
    const byId = {};
    (D.LEGENDARIES || []).forEach(L => { byId[L.id] = L; });
    return byId;
  }

  /* 生效的传奇 id 列表（顺序 = 装备槽顺序）。gearBuild 是唯一真源，返回值只用于投影。 */
  function deriveLegendaries(gearBuild, classKey) {
    const slots = (gearBuild && Array.isArray(gearBuild.slots)) ? gearBuild.slots : [];
    const byId = _legendaryIndex();
    const out = [];
    const usedPerSlot = {};
    slots.forEach(sl => {
      if (!sl || sl.none || sl.unequipped) return;
      const hit = _legIdentity(sl, classKey, byId);
      if (!hit.L) return;
      const L = hit.L;
      if (out.indexOf(L.id) >= 0) return;
      const cap = L.slot === '戒指' ? 2 : 1;
      if ((usedPerSlot[L.slot] || 0) >= cap) return;
      if (_legWithoutAffix(sl, gearBuild && gearBuild.rarity)) return;
      out.push(L.id);
      usedPerSlot[L.slot] = (usedPerSlot[L.slot] || 0) + 1;
    });
    return out;
  }

  /* 台账里「装了传奇身份但不生效」的原因（纯数据，界面怎么显示由后续卡定）。
     当前只报一种：leg-without-affix —— 部位/职业都对得上、却被穿成空词条件，
     这件传奇不生效，也**不许自动补词条**（用户还没拍板补还是报错）。 */
  function gearIssues(gearBuild, classKey) {
    const slots = (gearBuild && Array.isArray(gearBuild.slots)) ? gearBuild.slots : [];
    const byId = _legendaryIndex();
    const out = [];
    slots.forEach(sl => {
      if (!sl || sl.none || sl.unequipped) return;
      const hit = _legIdentity(sl, classKey, byId);
      if (!hit.L) return;
      if (!_legWithoutAffix(sl, gearBuild && gearBuild.rarity)) return;
      out.push({ key: sl.key || '', code: 'leg-without-affix', leg: sl.leg });
    });
    return out;
  }

  /* 真源 Stat field（minion-data.js 生成，如 'cc' / 'vs.elite' / 'dr.fire' / 'all'）
     -> engine mods 增量。协同被动按真源 10 级值注入，不吃缰绳成长（协同槽固定 10 级）。 */
  function applyStatField(s, field, value) {
    if (!field || !value) return;
    const setVs = (k, v) => { if (s.vs && k in s.vs) s.vs[k] += v; };
    const setDr = (k, v) => { s.dr = s.dr || {}; s.dr[k] = (s.dr[k] || 0) + v; };
    switch (field) {
      case 'str': case 'dex': case 'int': case 'cc': case 'cd': case 'as':
      case 'all': case 'physical': case 'fire': case 'cold': case 'lightning': case 'poison': case 'arcane':
      case 'basic': case 'strong': case 'special': case 'dot': case 'cdr': case 'costRed':
      case 'manaMax': case 'manaRegen': case 'genFlat': case 'genPct': case 'flatDmg':
      case 'thorns': case 'dodge': case 'hpPct': case 'takenDR':
        s[field] = (s[field] || 0) + value; break;
      case 'hp': s.flatDmg += 0; s.hp = (s.hp || 0) + value; break; // 生存向，不进 DPS
      case 'lifeOnHit': case 'lifeOnKill': case 'hpRegen': case 'manaOnKill':
      case 'goldFind': case 'magicFind': case 'ms': case 'critDR':
        s[field] = (s[field] || 0) + value; break; // 生存/资源向，引擎不用于 DPS
      default:
        if (field.indexOf('vs.') === 0) setVs(field.slice(3), value);
        else if (field.indexOf('dr.') === 0) setDr(field.slice(3), value);
        else s['_' + field] = (s['_' + field] || 0) + value; // 未知字段保留，不丢数据
    }
  }

  const emptyMods = () => ({
    str: 0, dex: 0, int: 0, cc: 0, cd: 0, as: 0,
    all: 0, physical: 0, fire: 0, cold: 0, lightning: 0, poison: 0, arcane: 0,
    basic: 0, strong: 0, special: 0, dot: 0, aoe: 0,
    vs: { healthy: 0, injured: 0, slowed: 0, immobilized: 0, elite: 0, bleeding: 0, poisoned: 0, burning: 0, distant: 0, vulnerable: 0 },
    cdr: 0, costRed: 0, costAdd: 0, manaMax: 0, manaRegen: 0, genFlat: 0, genPct: 0,
    flatDmg: 0, thorns: 0, dodge: 0,
  // 武器伤害层（1.0.4 真源 PercentMult/Type:2 标的是「武器伤害 +per/层」）：清算锤暴击叠层，
  // 2026-12-30 读数实测（005322881Z/005441804Z）为线性加算 wd×(1+per×stacks)，平伤不乘。默认 1=不生效
  weaponDamageMult: 1,
    ccBasic: 0, ccLightning: 0, ccPhysical: 0,
    cdBasic: 0, cdStrong: 0, cdLightning: 0, cdPhysical: 0,
    // 元素/类型条件暴击（奥术之刃护胫这类"某系技能暴伤"必须走这里，
    // 不能塞进 cd 通道，否则火焰构筑也会白拿）
    cdEle: {}, ccEle: {}, cdVs: {}, ccVs: {}, cdAbility: {},
    // 特定技能 × 特定状态的条件乘子（G-15 终斩印戒：裂血连击打已流血目标 ×3.5）
    abVs: {},
    // 传奇装备的可计算增量
    thornsFromArmor: 0, perSummon: {}, basicExtra: null,
    procs: [], procDps: [], multiTarget: {}, manaFree: {},
    hpPct: 0, takenDR: 0, physDRFromDodge: 0,
    ability: {}, flags: {}
  });

  function mergeMods(target, src) {
    if (!src) return target;
    if (src.stat) for (const k in src.stat) target[k] = (target[k] || 0) + src.stat[k];
    if (src.dmg) for (const k in src.dmg) {
      if (k === 'vs') { for (const v in src.dmg.vs) target.vs[v] += src.dmg.vs[v]; }
      else target[k] = (target[k] || 0) + src.dmg[k];
    }
    if (src.vs) for (const v in src.vs) target.vs[v] += src.vs[v];
    if (src.mana) for (const k in src.mana) target[k === 'costRed' ? 'costRed' : k] = (target[k === 'costRed' ? 'costRed' : k] || 0) + src.mana[k];
    if (src.ability) for (const k in src.ability) target.ability[k] = (target.ability[k] || 0) + src.ability[k];
    if (src.flag) target.flags[src.flag] = true;
    if (src.flatDmg) target.flatDmg += src.flatDmg;
    if (src.statPct) target.statPct = Object.assign(target.statPct || {}, src.statPct);
    return target;
  }

  /* 药水 / 附魔（1.2.0 真源 CONSUMABLES）。cfg.buffs = { combat: id|null, util: id|null }。
     StatusEffectData 里是 StatModifierBehavior(Stat, Type:0 加法)，所以直接并进同名加算池：
       6 AttackSpeed → s.as        4 CritChance → s.cc
       32 DamageVsElite → s.vs.elite   34 StrongAttackDamage → s.strong（与 33/61 同池）
       13 CDR → s.cdr   37 ManaCostReduction → s.costRed   22 Dodge → s.dodge
     护甲%/生命%/魔抗% 不进伤害链路，只在角色页展示，故不写 mods。
     一个槽位只挂一条：游戏里战斗位/辅助位各一格，附魔与药剂互斥占位。 */
  /* 巅峰点数（P03 接入）：cfg.paragon 可用两种键——StatType 编号或 data.js 登记的别名，
       { "4": 50, "0": 64 }   /   { cc: 50, str: 64 }
     `points` 字段（巅峰等级）只用于校验总投入，不参与数值。超过单场上限的点数按上限截断
     并计入 capped（游戏里面板就不让再投，这里照抄同一个上限，避免静默超投）。 */
  function paragonToMods(cfg, s) {
    const P = D.MECHANICS && D.MECHANICS.paragon;
    if (!P || !cfg || !cfg.paragon) return null;
    const alloc = cfg.paragon.stat || cfg.paragon.points || cfg.paragon;
    const used = {};
    let total = 0, capped = 0;
    for (const e of P.stats) {
      const keys = [String(e.stat)].concat(e.aliases || []);
      let pts = 0;
      for (const k of keys) if (typeof alloc[k] === 'number') { pts = alloc[k]; break; }
      if (!pts) continue;
      pts = Math.max(0, Math.floor(pts));
      if (e.max > 0 && pts > e.max) { capped++; pts = e.max; }
      total += pts;
      if (!e.field) continue;
      used[e.stat] = pts;
      s[e.field] = (s[e.field] || 0) + pts * e.per * (e.factor || 1);
    }
    return { total, capped, used };
  }
  function consumablesToMods(cfg, s) {
    const list = D.CONSUMABLES;
    if (!list || !cfg || !cfg.buffs) return;
    const MAP = { cc: 'cc', as: 'as', strong: 'strong', cdr: 'cdr', costRed: 'costRed', dodge: 'dodge' };
    for (const slot of ['combat', 'util']) {
      const id = cfg.buffs[slot];
      if (!id) continue;
      const item = list.find(x => x.id === id && x.slot === slot);
      if (!item) continue;
      for (const k in item.stats) {
        if (k === 'vs.elite') s.vs.elite += item.stats[k];
        else if (MAP[k]) s[MAP[k]] += item.stats[k];
      }
      (s.buffs = s.buffs || []).push(item.id);
    }
  }

  /* 一件 gear 对象 -> 基础属性 mods（与原 statsFromCfg 的装备段等价） */
  function gearToMods(g, cfg) {
    const s = emptyMods();
    s[CLASSES[cfg.classKey].stat] = g.main || 0;
    s.cc = g.cc || 0; s.cd = g.cd || 0; s.as = g.as || 0;
    s.all = g.all || 0;
    // 元素伤/类型伤可并存：优先读全量映射（角色页六元素 + 三类型），旧标量字段仅作兼容兜底。
    if (g.eleBonus) {
      for (const k in g.eleBonus) if (k in s && k !== 'all') s[k] += g.eleBonus[k] || 0;
    } else s[cfg.element] = (s[cfg.element] || 0) + (g.ele || 0);
    if (g.typeBonus) {
      ['basic', 'strong', 'special'].forEach(k => { s[k] += g.typeBonus[k] || 0; });
    } else s[cfg.primaryType || 'strong'] += g.type || 0;
    if (g.vsBonus) {
      for (const k in g.vsBonus) if (k in s.vs) s.vs[k] += g.vsBonus[k] || 0;
    } else {
      s.vs.elite = g.vsElite || 0;
      s.vs.vulnerable = g.vsVuln || 0;
    }
    s.manaMax = g.manaMax || 0; s.manaRegen = g.regen || 0; s.costRed = g.costRed || 0;
    s.manaOnKill = g.manaOnKill || 0; // 击杀回蓝（Stat35），simulate 击杀时回蓝
    s.cdr = g.cdr || 0;
    s.dot = g.dot || 0;
    s.flatDmg = g.flat || 0;
    if (g.typeExtra) for (const k in g.typeExtra) s[k] += g.typeExtra[k];
    if (g.vsExtra) for (const k in g.vsExtra) s.vs[k] += g.vsExtra[k];
    return s;
  }

  /* 宝石镶嵌 -> mods。真源 GemData.json：每颗宝石按镶嵌部位类型给三套加成。
      cfg.gems = { [装备 key]: [{ fam, lv }, ...] }，每件装备只能镶自己的孔位（slots[].sockets）；
      旧存档的纯数字槽位键仍兼容（按该槽实际穿着件中最大孔数钳制）。
     武器槽：家族对应元素伤% (0.10~0.70 → 10~70 百分点)，进 s[element]，
             由 eleMultOf 按技能元素取 agg[ele]，与全伤同池；
     护甲槽：主属性(str/dex/int)、cdr、hpPct、thorns（固定值，真源不随等级）；
     饰品槽：对应元素减伤%，存 s.gemDR 仅供生存视图展示，不进 DPS。
     每件宝石数受该件 sockets 约束，超出部分忽略（防御 UI 传入异常）。 */
  function gemsToMods(cfg, s) {
    const G = D.GEMS;
    if (!G || !cfg.gems) return;
    // 未装备的部位不能白拿宝石：以装备台账里真正穿着的件为准。
    // keyed 模式（新）：cfg.gems 的键是 gearBuild.slots[].key（两枚戒指各自独立）；
    // 数字模式（旧）：键是槽位号，取该槽穿着件里最大的 sockets。
    const wornByKey = {};
    const wornBySlot = {};
    let hasSlots = false;
    if (cfg.gearBuild && Array.isArray(cfg.gearBuild.slots) && cfg.gearBuild.slots.length) {
      hasSlots = true;
      cfg.gearBuild.slots.forEach(it => {
        if (!it || it.none || it.unequipped || it.slot == null) return;
        const socks = itemSockets(it, G);
        if (it.key) wornByKey[it.key] = { slot: +it.slot, sockets: socks };
        const cur = wornBySlot[it.slot];
        wornBySlot[it.slot] = cur == null ? socks : Math.max(cur, socks);
      });
    }
    const gemDR = {};
    for (const key in cfg.gems) {
      const list = cfg.gems[key];
      if (!Array.isArray(list)) continue;
      let slot, cap;
      if (wornByKey[key]) {
        slot = wornByKey[key].slot;
        cap = wornByKey[key].sockets;
      } else {
        slot = +key;
        if (!(slot >= 1 && slot <= 11)) continue;
        if (hasSlots) {
          if (wornBySlot[slot] == null) continue;
          cap = wornBySlot[slot];
        } else {
          cap = G.SLOT_CAP[slot] || 0;
        }
      }
      if (!(cap > 0)) continue;
      const type = G.SLOT_TYPE[slot];
      const used = list.slice(0, cap);
      for (const gem of used) {
        if (!gem) continue;
        const fam = G.FAMILIES[gem.fam];
        const lv = Math.max(1, Math.min(G.GRADES.length, gem.lv | 0));
        if (!fam) continue;
        if (type === 'weapon') {
          const pct = G.GRADES[lv - 1].weapon * 100; // 0.70 -> 70
          s[fam.element] = (s[fam.element] || 0) + pct;
        } else if (type === 'armor') {
          const a = fam.armor;
          const v = a.values[lv - 1];
          if (a.stat === 'str' || a.stat === 'dex' || a.stat === 'int') s[a.stat] += v;
          else if (a.stat === 'cdr') s.cdr += v * 100;   // 0.05 -> 5 百分点
          else if (a.stat === 'hpPct') s.hpPct += v * 100;
          else if (a.stat === 'thorns') s.thorns += v;
        } else if (type === 'accessory') {
          const ac = fam.accessory;
          gemDR[ac.stat] = (gemDR[ac.stat] || 0) + ac.values[lv - 1] * 100; // 0.17 -> 17
        }
      }
    }
    s.gemDR = gemDR;
  }

  /* 单件装备的孔数：新数据读 slots[].sockets；旧数据缺省回退到部位上限 G.SLOT_CAP。 */
  function itemSockets(it, G) {
    const g = G || D.GEMS || {};
    const maxCap = (g.SLOT_CAP && g.SLOT_CAP[it && it.slot]) || 0;
    const n = Number(it && it.sockets);
    if (it && it.sockets != null && isFinite(n)) return Math.max(0, Math.min(maxCap, Math.floor(n)));
    return maxCap;
  }

  /* 把一套 mods 的数值标量累加进另一套（目前只用于"仆从装备并入玩家属性池"）。
     注意乘法恒等字段（emptyMods 里默认 1 的）：它们不能相加——1+1 会把武器伤害直接翻倍。
     这类字段从来不由装备/词条提供，遇到就跳过。 */
  const MULT_IDENTITY_KEYS = { weaponDamageMult: 1 };
  function addMods(target, src) {
    for (const k in src) {
      if (MULT_IDENTITY_KEYS[k] === 1) continue;
      if (k === 'vs') { for (const v in src.vs) target.vs[v] = (target.vs[v] || 0) + src.vs[v]; }
      else if (k === 'ability' || k === 'flags' || k === 'cdEle' || k === 'ccEle' || k === 'cdVs' || k === 'ccVs' || k === 'cdAbility' || k === 'abVs' || k === 'perSummon') {
        // 非数值桶：仆从装备不产生这些，跳过避免把对象相加成 NaN
        continue;
      }
      else if (typeof src[k] === 'number') target[k] = (target[k] || 0) + src[k];
    }
  }

  /* 装备/词条 -> 基础属性对象 */
  function statsFromCfg(cfg, gear) {
    const g = gear || cfg.gear;
    const s = gearToMods(g, cfg);
    s.thorns = cfg.thorns != null ? cfg.thorns : 500;
    s.dodge = cfg.dodge || 0;
    /* 荆棘(39) / 闪避(22) 这两条词条在 affix.applyValue 里落进了展示桶 g.other，
       而引擎其实有对应的计算字段：荆棘是「铁荆棘」类技能与荆棘增伤的基数，
       闪避会被「无形」天赋转成暴伤。不并进来 = 这两条词条白写。 */
    const o = (g && g.other) || {};
    s.thorns += Number(o['荆棘']) || 0;
    s.dodge += Number(o['闪避']) || 0;
    /* 法力下限必须在这里落，不能放在 aggregate 的末尾：符文/天赋是**加**到
       s.manaMax 上的，若基数是 0、下限在它们之后才夹，一枚 +15 法力的符文会
       被 Math.max(50, 15) 抹平（241 枚符文里 37 枚「声明了但引擎没算」就是这个）。
       下限属于基值口径，先夹再让别人加。 */
    s.manaMax = Math.max(50, s.manaMax || 0);
    return s;
  }

  /* B1: 装备数值函数接入。cfg.gearBuild 存在且 AffixMath 可用时，
     由 affix.js 按装分×稀有度生成 gear；否则退回 cfg.gear（GEAR_PRESETS 汇总值） */
  function resolveGear(cfg) {
    const AF = getAffixMath();
    if (cfg.gearBuild && AF && typeof AF.buildGear === 'function') {
      try { return AF.buildGear(cfg) || cfg.gear; } catch (e) { return cfg.gear; }
    }
    return cfg.gear;
  }

  /* B2: 技能等级成长。10 级为基准（pct 即 10 级值），N≠10 时按每级增量调整 */
  function pctAtLevel(ab, cfg, id) {
    if (!ab) return 0;
    const base = ab.pct || 0;
    const levels = cfg && cfg.skillLevels;
    const N = (levels && levels[id] != null) ? levels[id] : 10;
    return base + (N - 10) * (ab.perLevel || 0);
  }

  /* B3: 符文 +技能等级（金/大金）写入 cfg.skillLevels。
     兼容形状（与 runes.js 的 grantedLevels 对齐）：优先 runeLevelGrants:[{abilityId, runeLevel}]；
     未给时兼容 runeLevels:{ abilityId: runeLevel }（每个键值展开成一条 grant）。
     等级增量取 grantedLevels(runeLevel, baseLevels) 的返回值：数字或 {abilityId: 增量} 对象都接。 */
  function applyRuneSkillLevels(cfg, RD) {
    if (!RD || typeof RD.grantedLevels !== 'function') return;
    let grants = cfg.runeLevelGrants;
    if (!grants && cfg.runeLevels) {
      grants = [];
      for (const id in cfg.runeLevels) grants.push({ abilityId: id, runeLevel: cfg.runeLevels[id] });
    }
    if (!grants || !grants.length) return;
    // 每次复制，避免 autoTalents/rankAffixes 复用 cfg 引用时等级被反复累加
    cfg.skillLevels = Object.assign({}, cfg.skillLevels || {});
    for (const g of grants) {
      const id = g.abilityId || g.id || g.skill;
      const lv = g.runeLevel != null ? g.runeLevel : g.level;
      if (!id || lv == null) continue;
      const add = RD.grantedLevels(lv, cfg.skillLevels);
      if (typeof add === 'number') cfg.skillLevels[id] = (cfg.skillLevels[id] || 10) + add;
      else if (add && typeof add === 'object') {
        for (const k in add) cfg.skillLevels[k] = (cfg.skillLevels[k] || 10) + add[k];
      }
    }
  }

  /* 汇总：装备 + 天赋 + 套装 + 传奇 + 仆从 */
  function aggregate(cfgIn) {
    /* 纯函数式口径：符文会往 cfg.skillLevels 里**累加**技能等级（applyRunes 里
       `base = cfg.skillLevels[id] || 10` 再 +add），如果直接写调用方的对象，
       同一个 cfg 被反复 simulate（组合求解、词条边际、自动天赋）时等级会一遍遍叠加，
       dps 越算越高——求解器的"最优解"就会是个算飞的假数字。
       这里统一复制一层，外部 cfg 保持只读。 */
    const cfg = Object.assign({}, cfgIn, { skillLevels: Object.assign({}, (cfgIn && cfgIn.skillLevels) || {}) });
    const c = CLASSES[cfg.classKey];
    // B1: 装备可由 affix.js 按 gearBuild 生成；缺模块/无 gearBuild 时走原 preset（cfg.gear）
    const gear = resolveGear(cfg);
    const s = statsFromCfg(cfg, gear);
    s.gear = gear;

    // 宝石镶嵌（真源 GemData）：武器元素伤进元素加算池、护甲主属性/CDR/生命/荆棘、饰品减伤仅展示
    gemsToMods(cfg, s);

    // 药水 / 附魔（真源 ItemData+StatusEffectData）：与装备词条同为加法，并进同一批加算池
    consumablesToMods(cfg, s);

    // 巅峰点数（P03）：与装备/天赋/宝石同属加算池，进 s.str/dex/int/cc/cd/as/cdr/manaMax
    const paragonInfo = paragonToMods(cfg, s);

    // 天赋
    const ranks = cfg.talents || {};
    for (const row of c.talents) for (const tal of row.items) {
      const r = ranks[tal.id] || 0;
      if (!r) continue;
      applyTalent(s, tal, r, cfg, c);
    }

    // 天赋 flag -> 具体数值
    s.cdBasic += (s.flags.precise_rank || 0) * 20;
    s.cdStrong += (s.flags.heavy_rank || 0) * 20;
    s.cdLightning += (s.flags.stormmastery_rank || 0) * 12;
    s.cdPhysical += (s.flags.brutality_rank || 0) * 15;
    s.ccBasic += (s.flags.searing_rank || 0) * 3;
    s.ccPhysical += (s.flags.vigor_rank || 0) * 2.5;
    s.ccLightning += (s.flags.lightcc_rank || 0) * 2.5;
    s.aoe += (s.flags.aoe_rank || 0) * 10;

    // 符文套装只走真源路径：cfg.equippedSets 由逐槽符文统计得出，每件符文自身属性
    // 由 applyRunes 注入。不要用 cfg.setId/setCount 去套 CLASSES 的套装表（该表已移除）：
    // 那只会套 2/4/6 件效果、丢弃每件符文自带属性，系统性低估套装构筑。

    // B3: 符文模块（runes.js）注入。cfg 无符文字段或模块缺席时完全跳过
    const RD = getRuneData();
    if (RD) {
      try {
        if (typeof RD.applyRunes === 'function') RD.applyRunes(cfg, s);
        // 符文套装：cfg.equippedSets = [{ setId, count }]，SETS[].bonus[2|4|6] 为 mods 结构。
        // 触发语义 = 累积：装 n 件则所有 t<=n 的档位都生效（符文页 UI 明确写的
        // `[2,4,6].filter(t => n >= t)`「触发 2/4 件」，引擎必须兑现同一个承诺）。
        // 不可只取 bonus[count] 精确匹配：装 4 件时 2 件的 +50% 物理伤会消失
        // （storm's eye 4 件档只有 flag、没有 dmg，physical 会从 50 掉到 30）。
        for (const eq of (cfg.equippedSets || [])) {
          const rs = (RD.SETS || []).find(x => x.id === eq.setId);
          if (!rs || !rs.bonus) continue;
          [2, 4, 6].forEach(t => {
            if (eq.count >= t && rs.bonus[t]) applySetBonus(s, rs.bonus[t], t, cfg, c);
          });
        }
        applyRuneSkillLevels(cfg, RD);
      } catch (e) { /* 符文数据异常时跳过，不影响主引擎 */ }
    }
    /* 活内存导入的池已包含游戏里原先那组符文的最终属性。桌面端允许改符文后，
       bridge 用同一套 aggregate 求「新符文 − 原符文」的扁平属性差；这里在新符文已应用后补差，
       得到 最终池 − 原符文 + 新符文。手工构筑不带此字段，路径完全不变。 */
    if (cfg.runeStateOffset && typeof cfg.runeStateOffset === 'object') {
      for (const k in cfg.runeStateOffset) {
        const d = Number(cfg.runeStateOffset[k]);
        if (!isFinite(d) || !d) continue;
        s[k] = (Number(s[k]) || 0) + d;
      }
    }

    // 传奇特效（声明式 fx，由 applyLegendary 解释）
    // 职业限定在这里再拦一道：store/UI 已经过滤过，但外部 cfg（CLI --legendaries、手改分享码）
    // 可能带进别的职业的传奇，引擎不能照单全收。
    /* 薛定谔之戒（S30）：「攻击始终同时视为健康与受伤目标」——先置 flags，
       再让 healthy / injured 两份条件词条与 vs 条件伤同时生效（见 legendCondMiss / vsMultiplier）。 */
    (cfg.legendaries || []).forEach(id => {
      const L = D.LEGENDARIES.find(x => x.id === id);
      if (L && L.fx && L.fx.dualHealthyInjured) s.flags.dualHealthyInjured = true;
    });
    /* 南瓜王·丰收之怒（S31）：+60% 全伤，进全伤加算池（L1 = +50%，每级 +2.5 百分点；6 秒）。
       周期口径按 cfg.pumpkinFury（0–1 覆盖率）折算；单跳口径这一发触发即满额；缺省 0 = 不生效。 */
    if (cfg.pumpkinFury != null && cfg.pumpkinFury !== false && cfg.pumpkinFury !== 0) {
      const pLv = Math.max(1, Math.min(10, Math.round(Number(cfg.pumpkinFuryLevel) || 5)));
      const pPct = 50 + 2.5 * (pLv - 1);
      const pCover = cfg._instant ? 1 : (cfg.pumpkinFury === true ? 1 : Math.max(0, Math.min(1, Number(cfg.pumpkinFury))));
      s.all = (s.all || 0) + pPct * pCover;
      s._pumpkinFury = { lv: pLv, pct: pPct, uptime: pCover };
    }
    const activeLegendaries = [];
    (cfg.legendaries || []).forEach(id => {
      const L = D.LEGENDARIES.find(x => x.id === id);
      if (!L) return;
      if (L.cls && L.cls.indexOf(cfg.classKey) < 0) return;
      activeLegendaries.push(L);
      applyLegendary(s, L, cfg);
    });
    /* 三件联动装备（战饮腰带 / 炼血者之履 / 收割者护肩）读的是触发器输入，
       不是静态 uptime。aggregate 始终把推导结果挂在结果上供 UI/CLI 展示；
       只有调用方显式给了 triggerRates 时，才把「平均增益」并入周期伤害，
       没给输入就按 0 计并保留 warnings，不把暴击/喝药等假设混进单发或默认 DPS。 */
    const chain = triggerChains({
      legendaries: activeLegendaries.map(L => L.id),
      classKey: cfg.classKey,
    }, cfg.triggerRates || {});
    s.triggerChains = chain;
    if (!cfg._instant && chain.buff && chain.buff.uptime > 0) {
      s.all = (s.all || 0) + chain.buff.averageAllPct;
    }

    /* 甲壳尖刺肩甲「你 10% 的护甲同时计入荆棘」：引擎没有独立的护甲层，
       取装备词条汇总出的护甲（与装备页「护甲」同源）。旧版只把系数写进
       s.thornsFromArmor 就再没人读，等于这条特效不存在。 */
    if (s.thornsFromArmor) {
      const armor = (gear.other && gear.other['护甲']) || 0;
      if (armor > 0) s.thorns = (s.thorns || 0) + armor * s.thornsFromArmor;
    }

    /* 仆从（1.0.4 真源重构）：
       - 只有召唤中的那一只生效；它的【被动】随技能等级成长（Base+PerLevel×(L-1)），
         缰绳 +5 作用于所有自身技能（可超 10 级）。
       - 【主动技能】：真源 68 只里 16 只有 Abilities，多数是给角色+增益/+状态
         （治愈/顺风/护壳/法力…），只有少数是伤害型。SO dump 的 Effects 为托管引用、
         未展开倍率，故主动技能【不计入 DPS】，仅作机制标注展示（避免伪造数字）。
       - 【协同被动槽】：10 星主仆从可额外带一个"已培养至 10 级的其他仆从的被动"
         （用户实测机制），按真源 Stat/Value 以固定 10 级值注入：Base+PerLevel×9。
       - 【仆从装备】：训练 **5 星**解锁（缰绳不解锁），独立单槽、不分部位、无主副词条之分；
         词条从合并池取（稀有 2 条 / 传奇 3 条），走 gearBuild（无宝石孔），属性并入玩家属性池。
         不再有编造的"攻击型/辅助型/守护型"三类增益。 */
    const min = D.MINIONS.find(x => x.id === cfg.minionId);
    let minionInfo = null;
    if (min) {
      const MM = MED.minion;
      const trainLv = Math.max(MM.levelMin, Math.min(MM.levelMax, cfg.minionLevel != null ? cfg.minionLevel : MM.levelMax));
      const skillLv = cfg.minionSkillLevel != null ? cfg.minionSkillLevel : trainLv;
      const reins = cfg.minionReins ? MM.reinsBonus : 0;
      const inherited = !!cfg.inheritedSkill;
      const eff = inherited ? 10 : skillLv + reins;
      // 星级 = 训练等级：这是唯一真源，不再有独立的 minionStars 字段（同一实体两个写入口会互相打脸）
      const stars = trainLv;

      // 主仆从被动 base
      const bonus = JSON.parse(JSON.stringify(min.bonus || {}));
      if (min.bonus && min.bonus.statPct) {
        for (const k in min.bonus.statPct) s[k] = (s[k] || 0) * (1 + min.bonus.statPct[k] / 100);
      }
      mergeMods(s, bonus);
      // 被动随有效等级成长（真源 Base+PerLevel×(L-1)）
      const perLv = min.bonusPerLevel;
      if (perLv && eff > 1) {
        const extra = JSON.parse(JSON.stringify(min.bonus || {}));
        scaleMods(extra, perLv * (eff - 1));
        mergeMods(s, extra);
      }

      // 协同被动槽：只看**训练星级** ≥10。缰绳只加技能/被动数值，不解锁任何槽位（用户实测）。
      let synergyInfo = null;
      const syn = cfg.minionSynergy;
      if (stars >= (MM.synergyStar || 10) && syn && syn.stat != null) {
        const MD = getMinionData();
        const cand = MD && (MD.PASSIVES || []).find(p => p.stat === syn.stat && (!syn.slave || p.slave === syn.slave));
        if (cand) {
          const v10 = (cand.base || 0) + (cand.per || 0) * 9;  // 协同被动固定 10 级
          applyStatField(s, cand.field, v10);
          synergyInfo = { slave: cand.slave, slaveZh: cand.slaveZh, stat: cand.stat, statName: cand.statName, field: cand.field, value: v10, text: cand.text };
        }
      }

      // 仆从装备（5 星解锁，缰绳不提前解锁）：优先 gearBuild，属性并入玩家属性池
      let minionGearLabel = null;
      const gearOpen = trainLv >= MM.gearStar || cfg.minionGearForce === true;
      if (gearOpen && cfg.minionGearBuild) {
        const AF = getAffixMath();
        if (AF && typeof AF.buildGear === 'function') {
          try {
            /* 关键：拼仆从装备时必须把面板清空。
               buildGear 会先把 cfg.gear（角色面板）当作基数写进 out，再叠词条；
               仆从装备没有"面板"这一层，若沿用玩家面板，gearToMods 会把这些面板值
               再加一遍 = 玩家面板被双计（且随仆从装备解锁凭空暴涨）。 */
            const mg = AF.buildGear(Object.assign({}, cfg, { gearBuild: cfg.minionGearBuild, gear: {} }));
            if (mg) { addMods(s, gearToMods(mg, cfg)); minionGearLabel = 'custom'; }
          } catch (e) { /* 缺模块/数据异常时跳过 */ }
        }
      }
      // 主动技能：标注但不计 DPS（倍率真源未展开）
      const MD = getMinionData();
      const ability = MD && (MD.ABILITIES || []).filter(a => a.dataName === min.name || a.slave === min.srcName)
        .map(a => ({ zh: a.zh, kind: a.kind, cd: a.cd, note: '伤害型倍率真源未展开，不计入 DPS' }));

      minionInfo = {
        id: min.id, name: min.name, level: trainLv, skillLevel: skillLv, eff, stars, inherited,
        gear: gearOpen ? (minionGearLabel || 'none') : null,
        synergy: synergyInfo, ability: ability || []
      };
    }

    // 特殊转化
    if (s.flags.mana_to_int) {
      const r = ranks['reservoir'] || 0;
      s.int += s.manaMax * 0.05 * r;
    }
    if (s.flags.formless) s.cd += s.dodge * 2;
    if (s.flags.lone_hunter && (cfg.enemy.count <= 1)) {
      s.as += 80; s.all += 120; s.strong += 150; s.flags.lone_active = true;
    }
    if (s.flags.charged_ready) s.all += 80 * 0.35;
    if (s.flags.bloodlust) {
      const c2 = CLASSES[cfg.classKey];
      const all = [...c2.basics, ...c2.strongs].filter(a => cfg.skills.basic === a.id || cfg.skills.strong === a.id);
      if (all.some(a => a.dot)) s.all += 50 * 2;
    }
    if (s.flags.flame_ground) s.ability['w_flame'] = (s.ability['w_flame'] || 0) + 90;
    if (s.flags.forge) { s.strong += 75; s.costRed += 20; }
    /* 不变量：这里绝不能写回 cfg（例如把 _vulnBonus += 0.35 写回入参）：
       同一个 cfg 被反复 simulate 时会累加污染，求解器/批量试算越算越高。
       simulate 必须是纯函数式只读入参。 */
    if (s.flags.arcane_exposure) { s.vs.vulnerable += 150; s.vulnBonus = (s.vulnBonus || 0) + 0.35; }
    if (s.flags.shatter) { s.cc += 50 * (cfg._freezeUptime || 0.2); s.cd += 250 * (cfg._freezeUptime || 0.2); }
    if (s.flags.mirror_steps) s.physical += 60 * (cfg._dodgeUptime || 0.15);
    if (s.flags.ghost_chain) s.basic += 33;
    /* 风暴导体/双重射击是**结构型**天赋（多触发一次、多施放一次），不是数值加成：
       不要为它们写技能专属或普通伤数值（等于凭空加点）。它们由 data.js 的
       GENERATED:talent-structure 块（truth/talent-structure.json 投影）驱动，
       在 _singleTriggers 里作为「这一次触发了什么」的候选出现。 */
    if (s.flags.gathered_force) s.strong += 80;
    if (s.flags.chi_expenditure) s.strong += 45;
    if (s.flags.phantom_plus) { s.as += 0; }
    if (s.flags.rimebound) s.ability['s_frostbeam'] = (s.ability['s_frostbeam'] || 0) + 120;
    if (s.flags.exposing_traps) { s.ability['h_trap'] = (s.ability['h_trap'] || 0) + 300; s.ability['h_arctrap'] = (s.ability['h_arctrap'] || 0) + 300; }
    // 静电有多个来源：法师「静电充能」、武僧「充能法球 / 雷鸣」
    if (s.flags.charged_orb || s.flags.thundering) s.flags.static = true;

    // 上限（数值取自 MECHANICS.caps，版本改动只改数据层）
    s.cc = Math.min(MED.caps.cc, s.cc);
    s.cdr = Math.min(MED.caps.cdr, s.cdr);
    s.costRed = Math.min(MED.caps.costRed, s.costRed);
    s.dodge = Math.min(MED.caps.dodge, s.dodge);
    s.critDR = cfg.enemy.critDR || 0;
    s.takenDR = Math.min(MED.caps.dr, s.takenDR || 0);

    // 真源 Player.bjr：武器伤害(stat20)本身就是单跳伤害基项，与武器速度无关，速度只影响出手频率。
    // 真源公式 = trunc((BaseDamage + 倍率×(trunc(F20 WeaponDamage) + F3 Damage)) × (1+主属性/100))。
    //   BaseDamage 是 DamageEffect 的 long 字段、不乘技能倍率但吃主属性与后续全部乘区。
    //   真源实证（2026-10-16 dump，见 BASEDAMAGE_RESEARCH.md）：玩家四职业 49/49 段伤害效果
    //   BaseDamage 全为 0（仅 3 个敌人技能非零 50/1/500）；官方工具链亦把 base 置 0 防止与
    //   武器白字双计——白字走 F20 WeaponDamage、是乘倍率的，切勿塞进 baseDamage。
    //   故玩家侧固定项为 0，口径上记 s.baseDamage=0，不参与计算（数值零差异）。
    //   若将来版本出现非零 BaseDamage，在攻击伤害合成处加 `baseDamage + 倍率×(F20+F3)` 即可。
    s.baseDamage = 0;
    /* 武器伤害（stat20）三态语义：
         null/undefined = 未指定 → 用「武器 DPS ÷ 武器速度」兜底
                          ⚠ 该换算是模型假设，真源只给 stat20 白字、没有 DPS/Speed 换算
                          （见 SKILL.md「未决项」）；预设 speed=1.0 时与 dps 恒等。
         > 0            = 面板或装备词条给的确定值
         <= 0           = 无效值（老存档被 num() 压零的脏数据）→ 同样走兜底，
                          绝不能当成「武器伤害真的等于 0」，否则整站 DPS 归零。 */
    const wdRaw = gear.weaponDamage;
    s.weaponDamage = (typeof wdRaw === 'number' && isFinite(wdRaw) && wdRaw > 0)
      ? wdRaw
      : (gear.dps / Math.max(0.2, gear.speed));
    s.electroStacks = cfg.electroStacks != null ? cfg.electroStacks : 0;
    s.paragon = paragonInfo;
    s.minion = minionInfo;
    // B2/B4: 把等级/口径配置带在 agg 上，供 hitZones/dotTick/takenMultiplier 读取（轻量引用，避免循环）
    // 职业主属性键（真源 Player.fak 返回 STR/DEX/INT 中英雄对应的那一个，
    // 攻击伤害 ×(1+Final(主属性)/100) 只吃这一个，不是三者之和）
    s._cfg = { skillLevels: cfg.skillLevels, takenMode: cfg.takenMode, classStat: c.stat };
    return s;
  }

  /* 传奇 fx 的生效条件：条件不成立 = 整条失效（不是按覆盖率打折）。
     只有「结构上确定不成立」才算 miss——敌人数量、精英与否是硬条件；
     状态类条件只有在调用方显式把覆盖率设成 0 时才判 miss，避免旧 cfg（没带这些字段）
     被静默判死。 */
  function legendCondMiss(cond, cfg, s) {
    if (!cond) return false;
    const en = (cfg && cfg.enemy) || {};
    const dual = !!(s && s.flags && s.flags.dualHealthyInjured);
    switch (cond) {
      case 'elite': return !en.elite;
      case 'single': return (en.count || 1) > 1;
      case 'healthy': return en.healthyUptime === 0 && !dual;
      case 'injured': return en.injuredUptime === 0 && !dual;
      case 'slowed': return en.slowedUptime === 0 && en.immobilizedUptime === 0;
      case 'immobilized': return en.immobilizedUptime === 0;
      case 'bleeding': return en.bleedingUptime === 0;
      case 'poisoned': return en.poisonedUptime === 0;
      case 'burning': return en.burningUptime === 0;
      case 'distant': return en.distant === 0;
      default: return false;   // 没见过的条件不擅自失效，但也不假装它生效（见 data 校验脚本）
    }
  }

  /* 传奇 fx 解释器：把数据层的声明式增量落到属性对象上 */
  function applyLegendary(s, L, cfg) {
    const fx = L.fx || {};
    if (!fx || !Object.keys(fx).length) return;
    /* 条件不满足 → 整条条件收益归零（不是按覆盖率折算，是直接失效）。
       判定必须放在最前面、整条跳过（不能「先加后减」且只退 stat/dmg/ele：
       type/vs/dot/ability 也必须一起不生效）。
       单跳（cfg._instant）不吃覆盖率：这一发「该触发就算触发」，up 恒为 1，
       否则 fx.uptime 会把平均值混进「这一发」，违反红线一。 */
    const up = legendCondMiss(fx.cond, cfg, s) ? 0
      : (cfg._instant ? 1 : (fx.uptime != null ? fx.uptime : 1));
    const add = (k, v) => { s[k] = (s[k] || 0) + v; };
    if (fx.stat) for (const k in fx.stat) add(k, fx.stat[k] * up);
  /* 充能指环（S29 → 2026-12-30 读数修订）：技能伤害随当前法力最多 +50%。
     落点是 Player.bpz 的法力项：bpz += 0.5 × clamp(当前法力/最大法力)，进 bpy = 1 + 类型伤 + bpz
     的括号（与强击 152% 同池加算），不进全伤池 all。12-30 读数 vm（元素+全伤）不随法力变、
     bpy − bpz 恒为 1 + 类型伤，直接证明它不在 all 池。
     单跳口径缺省取 1（上限参照），周期口径缺省 0.7；调用方可用 cfg.manaFill（0–1）显式指定。 */
  const fill = fx.manaFill
    ? Math.max(0, Math.min(1, cfg.manaFill != null ? Number(cfg.manaFill) : (cfg._instant ? 1 : 0.7)))
    : 1;
  if (fx.bpzMana) s.bpzMana = (s.bpzMana || 0) + fx.bpzMana * up * fill;
  if (fx.dmg) for (const k in fx.dmg) add(k, fx.dmg[k] * up * fill);
    /* 铁面暴君之盔（S27）：伤害额外提高 30%，对精英和首领提高至 60%。
       2026-12-30 读数实测（005322881Z/005441804Z 的 native-operands）：pb = (cb + 0.96·燃烧) × 1.6（精英），
       面板 80.5 全伤是普通词条、专属词条不在面板 → 它是独立的 ×1.6 / ×1.3 乘项，**不是**全伤加算。
       挂在 vsMultiplier 末尾（对整段条件伤区再乘）；档位读 state.elite（单跳由 states.elite 决定，
       周期由 cfg.enemy.elite 决定）。 */
    if (fx.enemyDmg) {
      s.enemyDmg = { normal: fx.enemyDmg.normal * up, elite: fx.enemyDmg.elite * up };
    }
    /* 棱彩之心（pathid 65648）：最高元素伤 ×1.25 已体现在面板 / 读数池里（bridge.mjs gearFromRawModel 按
       Player.boh 把 ×1.25 乘进 eleBonus，例如 157.3% → 196.625%）。引擎只吃面板值、不再二次相乘：
       data.js 该件已无 fx（覆盖度口径归「文案级·已接（面板侧）」），eleMultOf 只读 agg 的元素伤与全伤。 */
    if (fx.type) for (const k in fx.type) add(k, fx.type[k] * up);
    if (fx.vs) for (const k in fx.vs) s.vs[k] += fx.vs[k] * up;
    if (fx.dot) add('dot', fx.dot * up);
    if (fx.cdEle) for (const k in fx.cdEle) s.cdEle[k] = (s.cdEle[k] || 0) + fx.cdEle[k];
    if (fx.ccEle) for (const k in fx.ccEle) s.ccEle[k] = (s.ccEle[k] || 0) + fx.ccEle[k];
    if (fx.cdAbility) for (const k in fx.cdAbility) s.cdAbility[k] = (s.cdAbility[k] || 0) + fx.cdAbility[k];
    /* G-15（指令级）：AbilityStatusDamage 注册进 Player.poe，命中时 ApplyStatusEffectEffect.wl
       0x4A4740 读 DamageBonus 后 addss 1.0 再乘命中上下文（0x1804A4A90/0x1804A4AFD）。
       条件 = 目标身上有该状态；覆盖率按状态权重折算，未命中状态时不生效。 */
    if (fx.abVs) for (const k in fx.abVs) {
      const e = fx.abVs[k];
      (s.abVs[k] = s.abVs[k] || []).push({ status: e.status, bonus: e.bonus * (up || 1) });
    }
    if (fx.cdVs) s.cdVs[fx.cdVs.states.join('+')] = { states: fx.cdVs.states.slice(), value: fx.cdVs.value };
    if (fx.ccVs) s.ccVs[fx.ccVs.states.join('+')] = { states: fx.ccVs.states.slice(), value: fx.ccVs.value };
    if (fx.ability) for (const k in fx.ability) s.ability[k] = (s.ability[k] || 0) + fx.ability[k];
    /* 荆棘增伤要写到 agg.thornsPct——DoT 结算读的是 agg.thornsPct（engine.js 的 thorns 分支），
       写进 flags 不会进入伤害链（thornsPct 只由 aggregate/simulate 读取）。 */
    if (fx.thornsPct) s.thornsPct = (s.thornsPct || 0) + fx.thornsPct;
    if (fx.thornsFromArmor) s.thornsFromArmor += fx.thornsFromArmor;
    if (fx.hpPct) s.hpPct += fx.hpPct;
    if (fx.takenDR) s.takenDR += fx.takenDR;
    if (fx.physDRFromDodge) s.physDRFromDodge += fx.physDRFromDodge;
    if (fx.manaRegen) s.manaRegen += fx.manaRegen;
    if (fx.manaOnPotion) s.flags.manaOnPotion = (s.flags.manaOnPotion || 0) + fx.manaOnPotion;
    if (fx.basicExtra) s.basicExtra = { ele: fx.basicExtra.ele, pct: fx.basicExtra.pct };
    if (fx.proc) s.procs.push(fx.proc);
    if (fx.procDps) s.procDps.push(fx.procDps);
    if (fx.multiTarget) for (const k in fx.multiTarget) s.multiTarget[k] = Math.max(s.multiTarget[k] || 1, fx.multiTarget[k]);
    if (fx.manaFree) for (const k in fx.manaFree) s.manaFree[k] = 1 - (1 - (s.manaFree[k] || 0)) * (1 - fx.manaFree[k]);
    if (fx.perSummon) for (const k in fx.perSummon) s.perSummon[k] = (s.perSummon[k] || 0) + fx.perSummon[k];
    // 远古·魔翼之锤：暴击触发的武器伤害层。层数由用户录入 cfg.reckoningStacks（默认0），
    // 不自动按暴击频率推算。2026-12-30 读数实测：bpz = per×层数（加性，B 基 1.52 → 每层 +0.0125），
    // bpy = 1 + 类型伤 + bpz，说明它只加在武器白字上、不进类型伤加算池 —— 线性 1+per×stacks
    //（不可按 (1+per)^stacks 连乘：44 层会算成 1.73 倍，实测 1.46）。平伤不吃（见 wdOf）。
    // 2026-12-30 对账：bpz 另有一路法力项（充能指环，见 applyLegendary 的 fx.bpzMana）——
    // 两者都在 bpy 括号里与类型伤加算；本条只讲层数项。
    if (fx.weaponDamageMult) {
      const w = fx.weaponDamageMult;
      const per = w.perStack || 0;
      const rawStacks = cfg.reckoningStacks != null ? cfg.reckoningStacks : 0;
      const stacks = Math.max(0, Math.min(w.maxStacks || 50, rawStacks));
      s.weaponDamageMult = (s.weaponDamageMult || 1) + per * stacks;
      s._reckoning = { per, stacks, max: w.maxStacks || 50 };
    }
  }

  /* ------------------------------------------------------------ 新传奇的联立触发链
     三条几何/冷却机制不是固定 uptime，也不该由单发口径乘覆盖率：
       战饮腰带      喝药成功 → 全伤 +35%，6 秒
       炼血者之履    击杀事件 → 10% 掉药，内置冷却 1 秒；掉药立即拾取，满层自动喝
       收割者护肩    直接命中 → 10% 触发「一次击杀效果」，内置冷却 0.2 秒
     护肩触发的是掉药这种击杀效果，不是击杀本身，也不造成伤害。输入速率都由调用方
     给出（不许拿面板攻速冒充「直接命中频率」，也不假设击杀数）；反汇编只证实装备把
     概率/冷却加进玩家字段，冷却窗口按标准成功触发后重置做条件期望，稳态可得结果。 */
  function triggerChains(cfgIn, opts) {
    const cfg = cfgIn || {};
    const o = opts || {};
    const legs = cfg.legendaries || [];
    // 从数据层 fx 读取概率/冷却/增益，而不是在引擎里再手写一份 10%/0.2s/35%/6s。
    // 没有对应 fx 的条目不能产生联动。
    const leg = id => D.LEGENDARIES.find(L => L.id === id
      && legs.indexOf(id) >= 0
      && (!L.cls || !cfg.classKey || L.cls.indexOf(cfg.classKey) >= 0));
    const beltL = leg('draught'), bootsL = leg('blooddistiller'), shoulderL = leg('reaperpauldrons');
    const beltFx = (beltL && beltL.fx && beltL.fx.potionDamageBuff) || null;
    const bootsFx = (bootsL && bootsL.fx && bootsL.fx.potionDropOnKill) || null;
    const shoulderFx = (shoulderL && shoulderL.fx && shoulderL.fx.killEffectsOnHit) || null;
    const belt = !!beltFx, boots = !!bootsFx, shoulder = !!shoulderFx;
    const shoulderChance = shoulderFx ? Number(shoulderFx.chance) || 0 : 0;
    const shoulderCd = shoulderFx ? Math.max(0, Number(shoulderFx.cooldown) || 0) : 0;
    const bootsChance = bootsFx ? Number(bootsFx.chance) || 0 : 0;
    const bootsCd = bootsFx ? Math.max(0, Number(bootsFx.cooldown) || 0) : 0;
    const buffAll = beltFx ? Number(beltFx.all) || 0 : 0;
    const buffDuration = beltFx ? Math.max(0, Number(beltFx.duration) || 0) : 0;
    const pos = v => (isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
    const directHits = pos(o.directHitsPerSec != null ? o.directHitsPerSec : o.hitsPerSec);
    const kills = pos(o.killsPerSec);
    const manualDrinks = pos(o.potionUsesPerSec);
    const maxCharges = Math.floor(pos(o.potionMaxCharges));
    const potionCd = o.potionCooldownSec != null ? pos(o.potionCooldownSec) : 5;
    const warnings = [];

    // Poisson 到达经概率稀释后，再受「成功后 τ 秒不再触发」的 dead-time 修正。
    const cooled = (rawRate, cooldown) => rawRate > 0 ? rawRate / (1 + rawRate * cooldown) : 0;
    const shoulderRaw = shoulder ? directHits * shoulderChance : 0;
    const shoulderProcs = cooled(shoulderRaw, shoulderCd);
    const dropAttemptsRaw = boots ? kills * bootsChance + shoulderProcs * bootsChance : 0;
    const drops = cooled(dropAttemptsRaw, bootsCd);
    let autoDrinks = 0;
    if (boots && drops > 0) {
      if (maxCharges > 0) autoDrinks = Math.min(drops / maxCharges, potionCd > 0 ? 1 / potionCd : Infinity);
      else if (o.autoDrink !== false) warnings.push('炼血者之履已装备并会掉药，但未给 potionMaxCharges：只算掉药率，不推算自动喝药次数');
    }
    const drinks = manualDrinks + autoDrinks;
    const buffUptime = belt ? Math.min(1, drinks * buffDuration) : 0;
    if (belt && manualDrinks === 0 && autoDrinks === 0 && o.potionUsesPerSec == null) warnings.push('战饮腰带需要喝药事件：当前未给手动喝药速率/自动喝药条件，增益按 0 计，不按固定覆盖率摊');
    if (shoulder && directHits === 0) warnings.push('收割者护肩需要 directHitsPerSec（直接命中频率）；未给时触发率按 0 计');
    if (boots && kills === 0 && directHits === 0) warnings.push('炼血者之履需要 killsPerSec（击杀频率）；未给时掉药率按 0 计');
    return {
      equipped: { belt, boots, shoulder },
      inputs: { directHitsPerSec: directHits, killsPerSec: kills, potionUsesPerSec: manualDrinks, potionMaxCharges: maxCharges || null, potionCooldownSec: potionCd },
      rates: {
        shoulderRawPerSec: shoulderRaw, shoulderProcsPerSec: shoulderProcs,
        dropAttemptsRawPerSec: dropAttemptsRaw, potionDropsPerSec: drops,
        manualDrinksPerSec: manualDrinks, autoDrinksPerSec: autoDrinks, drinksPerSec: drinks
      },
      buff: belt ? { id: beltL.id, allPct: buffAll, durationSec: buffDuration, uptime: buffUptime, averageAllPct: buffAll * buffUptime } : null,
      warnings
    };
  }

  function scaleMods(m, k) {
    if (m.stat) for (const x in m.stat) m.stat[x] *= k;
    if (m.dmg) for (const x in m.dmg) if (x !== 'vs') m.dmg[x] *= k;
    if (m.vs) for (const x in m.vs) m.vs[x] *= k;
    if (m.ability) for (const x in m.ability) m.ability[x] *= k;
    if (m.flag) delete m.flag;
  }

  function applyTalent(s, tal, r, cfg, c) {
    const m = tal.mods || {};
    if (m.stat) for (const k in m.stat) {
      if (k === 'manaMax') s.manaMax += m.stat[k] * r;
      else s[k] = (s[k] || 0) + m.stat[k] * r;
    }
    if (m.dmg) for (const k in m.dmg) {
      if (k === 'vs') { for (const v in m.dmg.vs) s.vs[v] += m.dmg.vs[v] * r; }
      else s[k] += m.dmg[k] * r;
    }
    if (m.vs) for (const k in m.vs) s.vs[k] += m.vs[k] * r;
    if (m.mana) {
      if (m.mana.genFlat) s.genFlat += m.mana.genFlat * r;
      if (m.mana.regen) s.manaRegen += m.mana.regen * r;
      if (m.mana.costRed) s.costRed += m.mana.costRed * r;
      if (m.mana.costAdd) s.costAdd += m.mana.costAdd * r;
      if (m.mana.genPct) s.genPct += m.mana.genPct * r;
    }
    if (m.ability) for (const k in m.ability) s.ability[k] = (s.ability[k] || 0) + m.ability[k] * r;
    if (m.flatDmg) s.flatDmg += m.flatDmg * r;
    if (m.flag) {
      s.flags[m.flag] = true;
      if (m.flag === 'shout_plus') s.flags.shout_plus_rank = r;
      if (m.flag === 'heavy_blow') s.flags.heavy_blow = true;
      if (m.flag === 'val_vuln') s.flags.val_vuln_rank = r;
      if (m.flag === 'butcher') s.flags.butcher_rank = r;
      if (m.flag === 'knife_storm') s.flags.knife_storm_rank = r;
      if (m.flag === 'dazzling') s.flags.dazzling_rank = r;
      if (m.flag === 'phantom_plus') s.flags.phantom_rank = r;
      if (m.flag === 'aoe_dmg') s.flags.aoe_rank = r;
      if (m.flag === 'ability_cd_only') s.flags.breath_rank = r;
      if (m.flag === 'physical_cd_only') s.flags.brutality_rank = r;
      if (m.flag === 'basic_cd_only') s.flags.precise_rank = r;
      if (m.flag === 'strong_cd_only') s.flags.heavy_rank = r;
      if (m.flag === 'lightning_cd_only') s.flags.stormmastery_rank = r;
      if (m.flag === 'basic_cc_only') s.flags.searing_rank = r;
      if (m.flag === 'physical_cc_only') s.flags.vigor_rank = r;
      if (m.flag === 'lightning_cc_only') s.flags.lightcc_rank = r;
    }
  }

  function applySetBonus(s, b, n, cfg, c) {
    if (b.dmg) for (const k in b.dmg) s[k] += b.dmg[k];
    if (b.stat) for (const k in b.stat) s[k] = (s[k] || 0) + b.stat[k];
    if (b.vs) for (const k in b.vs) s.vs[k] += b.vs[k];
    if (b.ability) for (const k in b.ability) s.ability[k] = (s.ability[k] || 0) + b.ability[k];
    /* 技能×状态条件乘子：与传奇 fx.abVs 同一套聚合桶（abilityStatusMult 消费），
       套装档位里的「某技能对某状态加伤」走这里，不再降级成 flag 只做展示。 */
    if (b.abVs) for (const ab in b.abVs) { const e2 = b.abVs[ab]; (s.abVs[ab] = s.abVs[ab] || []).push({ status: e2.status, bonus: e2.bonus }); }
    if (b.flag) s.flags['set_' + b.flag] = true;
  }

  /* ------------------------------------------------------------ 状态视图（口径硬隔离）
     用户口径纪律（2026-11-30 拍板，最高优先级）：
       · 单跳 instant：命中瞬间 0/1，必须由用户逐项确认，禁止乘任何覆盖率；
       · 周期 coverage：按对敌模型取简化覆盖率，所有状态一视同仁。
     所有消费函数只读 ctx._state 这一个来源，不再散读 cfg.*Uptime / enemy.*Uptime。
     外部直接调 hitZones/perHitTable 传旧格式 ctx 时，会懒构造 coverage 视图兜底（向后兼容）。 */
  const STATE_KEYS = ['vulnerable', 'elite', 'immobilized', 'slowed', 'healthy', 'injured', 'bleeding', 'poisoned', 'burning', 'distant'];

  function makeStateView(raw, opts) {
    if (raw && raw._state) return raw._state;
    const r = raw || {};
    const o = opts || {};
    const instant = o.mode === 'instant';
    const explicit = o.states || {};
    const one = v => (typeof v === 'boolean' ? (v ? 1 : 0) : Math.max(0, Math.min(1, Number(v) || 0)));
    const pick = (key, field, def) => {
      if (instant) return explicit[key] != null ? one(explicit[key]) : (o.defaultAll ? 1 : 0);
      return r[field] != null ? one(r[field]) : one(def);
    };
    return {
      mode: instant ? 'instant' : 'coverage',
      confirmed: instant ? !!o.confirmed : true,
      vulnerable: pick('vulnerable', 'vulnUptime', 0.25),
      elite: instant ? (explicit.elite != null ? one(explicit.elite) : (o.defaultAll ? 1 : 0)) : one(r.elite),
      immobilized: pick('immobilized', 'immobilizedUptime', 0),
      slowed: pick('slowed', 'slowedUptime', 0),
      healthy: pick('healthy', 'healthyUptime', 0.2),
      injured: pick('injured', 'injuredUptime', 0.2),
      bleeding: instant ? (explicit.bleeding != null ? one(explicit.bleeding) : (o.defaultAll ? 1 : 0)) : one(r.bleeding),
      poisoned: instant ? (explicit.poisoned != null ? one(explicit.poisoned) : (o.defaultAll ? 1 : 0)) : one(r.poisoned),
      burning: instant ? (explicit.burning != null ? one(explicit.burning) : (o.defaultAll ? 1 : 0)) : one(r.burning),
      distant: pick('distant', 'distant', 0),
      electroStacks: r.electroStacks != null ? r.electroStacks : (o.staticFlag ? 6 : 0),
      electroPerStack: r.electroPerStack,
      brittleStacks: r.brittleStacks != null ? r.brittleStacks : 0,
      brittleZone: r.brittleZone || 'crit',
      takenMode: r.takenMode,
      // 单跳暴击判定：null=未判定（用暴击期望，周期口径恒为此）；1=这一发确实暴击；0=这一发没暴击
      critHit: instant && explicit.critHit != null ? one(explicit.critHit) : null,
      buffCc: r.buffCc || 0,
      buffCd: r.buffCd || 0
    };
  }

  function stateOf(ctx) {
    if (!ctx._state) ctx._state = makeStateView(ctx, { mode: 'coverage' });
    return ctx._state;
  }

  /* 条件状态权重：暴击类条件按覆盖率折算，而不是"条件存在就给满" */
  function stateWeight(state, ctx) {
    const s = stateOf(ctx);
    switch (state) {
      case 'vulnerable': return s.vulnerable;
      case 'elite': return s.elite;
      case 'immobilized': return s.immobilized;
      case 'slowed': return Math.max(s.slowed, s.immobilized);
      case 'healthy': return s.healthy;
      case 'injured': return s.injured;
      case 'bleeding': return s.bleeding;
      case 'poisoned': return s.poisoned;
      case 'burning': return s.burning;
      case 'distant': return s.distant;
      default: return 0;
    }
  }

  function stateOn(state, ctx) { return stateWeight(state, ctx) > 0; }

  /* 特定技能 × 特定状态的条件乘子（G-15）：
     AbilityStatusDamage 在命中上下文里把 DamageBonus addss 1.0 后乘上去（0x4A4740），
     条件 = 目标带该状态。没有覆盖率输入（uptime=0）时不生效，公式上等价 ×1。 */
  function abilityStatusMult(agg, ab, ctx) {
    const list = agg.abVs && agg.abVs[ab.id];
    if (!list || !list.length) return 1;
    let sum = 0;
    for (const e of list) sum += e.bonus * stateWeight(e.status, ctx);
    return 1 + sum;
  }

  /* 段数解析（纯函数，不修改源数据）：显式 hits 优先；引导技能按 dur/interval 推导。
     不变量：不得把 hits/_prep 写回技能对象（否则未走预处理的调用，如 --hit 冷启动，
     与 simulate 预热后读到的段数不一致，差 6~8 倍）。此处统一为按需推导。 */
  function resolveHits(ab) {
    if (!ab) return 1;
    if (ab.hits != null) return Math.max(1, ab.hits);
    if (ab.channel && ab.channel.interval > 0) {
      return Math.max(1, Math.round(ab.channel.dur / ab.channel.interval));
    }
    return 1;
  }

  function critChance(agg, ab, ele, ctx) {
    let cc = agg.cc + (agg.ccEle[ele] || 0);
    if (ab.type === 'basic') cc += agg.ccBasic;
    if (ele === 'lightning') cc += agg.ccLightning;
    if (ele === 'physical') cc += agg.ccPhysical;
    for (const k in agg.ccVs) {
      const v = agg.ccVs[k];
      v.states.forEach(st => { cc += v.value * stateWeight(st, ctx); });
    }
    return Math.min(MED.caps.cc, cc + stateOf(ctx).buffCc);
  }

  function critDamage(agg, ab, ele, ctx) {
    let cd = agg.cd + (agg.cdEle[ele] || 0) + (agg.cdAbility[ab.id] || 0);
    if (ab.type === 'basic') cd += agg.cdBasic;
    if (ab.type === 'strong') cd += agg.cdStrong;
    if (ele === 'lightning') cd += agg.cdLightning;
    if (ele === 'physical') cd += agg.cdPhysical;
    for (const k in agg.cdVs) {
      const v = agg.cdVs[k];
      v.states.forEach(st => { cd += v.value * stateWeight(st, ctx); });
    }
    // 1.0.4 真源：脆裂增伤来自传奇戒指 LegendaryRing8CritDamage 的 ConditionalCritDamage
    // （进暴伤池：暴伤 += 0.05×层数，ScaleByStatusStacks）。仅在 crit 归属时并入 cd。
    // cd 为百分点单位（200=200%），故 0.05×stacks 换算为 5×stacks 百分点。
    const s = stateOf(ctx);
    if ((s.brittleZone || 'crit') === 'crit' && (s.brittleStacks || 0)) {
      cd += MED.status.brittle.perStackCD * s.brittleStacks;
    }
    return cd + s.buffCd;
  }

  /* 目标"受到伤害增加"通道：易伤固定 30%，静电按层只加闪电
     默认相乘（易伤、静电各自独立乘区 —— 依据：用户 2026-11-21 木桩实测裁决 +
     逆向侧两者分属 VulnerableBehavior / DamageAmplificationBehavior 两种 Behavior）；
     cfg.takenMode==='additive' 时退回同池加算，作敏感性对照 */
  function takenMultiplier(agg, ele, ctx) {
    const ST = MED.status;
    const s = stateOf(ctx);
    const vuln = (ST.vulnerable.taken / 100) * s.vulnerable;
    // 静电系数：1.0.4 真源默认 10%/层；前端未决项 electroPerStack 可覆盖（用户一手实测/旧口径对照）
    const perStack = s.electroPerStack != null ? s.electroPerStack : ST.electrostatic.perStack;
    const elec = ele === 'lightning' ? (perStack / 100) * (s.electroStacks || 0) : 0;
    // 脆裂若被裁决进"受伤区"，则与易伤/静电同通道（层数0时不生效）
    const brit = (s.brittleZone === 'taken') ? (ST.brittle.perStackCD / 100) * (s.brittleStacks || 0) : 0;
    if (s.takenMode === 'additive') return 1 + vuln + elec + brit;
    return (1 + vuln) * (1 + elec) * (1 + brit);
  }

  /* 脆裂放大系数：1.0.4 真源下脆裂(crit 归属)已并入 critDamage 的暴伤池，
     此处恒返回 1，避免重复相乘。'taken' 由 takenMultiplier 处理；'off' 不启用。
     保留此函数只为兼容乘区面板的 note 展示。 */
  function brittleCritMult(ctx) {
    return 1;
  }

  /* 暴伤口径（2026-12-11 定案 r15，取代 2026-12-02 的旧裁决）：
     面板「暴击伤害 150%」是状态值 5 的**裸值**，语义是「额外 +150%」，不是总倍率。
     反汇编 7 条独立链：stat5 走 boh 聚合终值、ctor 播种 1.5 无归一、c.vq 无 sub、
     c$$vn 在 0x4A033E addsd 1.0 后才乘 → 倍率 = 1 + stat5×(1−目标暴伤减免)。裸装 = ×2.5。
     实测（2026-12-11，33 级、仅怒拳7级98%、训练假人）：
       非暴击 77–93（中值 85）、暴击 191–232（中值 211.5）→ 比值 2.49≈2.5，且上下界都吻合 ×U(0.9,1.1)。
     2026-12-02 那次「暴击÷白字=1.5」的读数为误判（当时按 1.5 推翻过公式，现予撤销）。
     目标暴伤减免只削「加成」那一段（白字段不动），与 c$$vn 的 mulss(1−stat60) 一致。 */
  function critTotal(cd, critDR) {
    return 1 + Math.max(0, cd / 100) * (1 - (critDR || 0));
  }
  function critExpected(cc, cd, critDR) {
    return 1 + (Math.min(100, cc) / 100) * (critTotal(cd, critDR) - 1);
  }

  /* 单元素部分的乘区集合 */
  function zoneSet(agg, ab, ctx, ele, pct, critHit, seqMult) {
    const s = stateOf(ctx);
    // 触发类伤害（爆燃）带 critRef=来源技能：暴击按来源技能的上下文结算
    // （实测 2026-12-30：爆燃暴击吃 cdLightning 96 + cdAbility[s_storm] 150 + 光环 buffCd，与主命中同源）。
    const cAb = ab.critRef || ab;
    // 多段技能的暴击口径按技能主元素结算（critRef 优先）：实测烈焰雷电火焰段暴击
    // 也吃「闪电暴伤」（vn_return 同一乘子 5.622），旧实现按段元素取 cd 会漏掉闪电暴伤。
    const cEle = ab.critRef ? (ab.critRef.ele || ele) : (ab.ele || ele);
    const cc = critChance(agg, cAb, cEle, ctx);
    const cd = critDamage(agg, cAb, cEle, ctx);
    const bcrit = brittleCritMult(ctx);
    // 单跳且用户确认了这一发是否暴击 → 按 0/1 结算（脆裂只放大暴击那一下）。
    // 未确认暴击或周期口径 → 用暴击期望，两者绝不混用。
    // critHit 参数：多段/多元素技能里每一段是**独立伤害实例**，可以各判各的；
    // 传 undefined 时沿用全局这一发的判定（单段技能与旧调用的行为不变）。
    const ch = critHit === 0 || critHit === 1 ? critHit : s.critHit;
    const critName = s.mode === 'instant' && ch === 1 ? '这一发暴击'
      : s.mode === 'instant' && ch === 0 ? '这一发未暴击' : '暴击期望';
    const crit = ch === 1
      ? critTotal(cd, agg.critDR)
      : ch === 0
        ? 1
        : 1 + (cc / 100) * (critTotal(cd, agg.critDR) - 1);
    const attr = 1 + attrOf(agg) / 100;
    const eleM = eleMultOf(agg, ele);
    const vs = vsMultiplier(agg, ctx);
    const aoe = 1 + ((ab.tags || []).includes('aoe') ? (agg.aoe || 0) / 100 : 0);
  /* bpy = 1 + 类型伤 + bpz（充能指环法力项，S29 修订）：bpz 与类型伤同括号加算，不是独立乘区。 */
  const type = (1 + ((agg[ab.type] || 0) + (agg.bpzMana || 0)) / 100) * aoe;
    const abm = 1 + (agg.ability[ab.id] || 0) / 100;
    const abCond = abilityStatusMult(agg, ab, ctx);
    const taken = takenMultiplier(agg, ele, ctx);
    const mit = mitigation(agg, ele, ctx);
    const seq = seqMult || 1;
    return {
      cc, cd, crit, attr, ele: eleM, vs, type, ab: abm, abCond, aoe: 1, taken, mit, seq,
      list: [
        { id: 'base', name: '基础武器伤害', mult: agg.weaponDamageMult || 1, value: wdOf(agg), note: '武器伤害 ×(1 + 清算加算)' + (agg._reckoning ? '（' + agg._reckoning.stacks + ' 层 ×' + (agg._reckoning.per * 100).toFixed(2) + '% = +' + (agg._reckoning.per * agg._reckoning.stacks * 100).toFixed(2) + '%）' : '') + ' + 平伤（平伤不吃清算）' },
        { id: 'ability', name: '技能倍率', mult: pct / 100, value: pct / 100, note: (ab.name || '') + ' ' + pct + '%' },
        { id: 'attr', name: '主属性', mult: attr, value: attr, note: '1 + 主属性/100' },
        { id: 'element', name: '元素 + 全伤', mult: eleM, value: eleM, note: '加算：1 + 元素伤% + 全伤%（棱彩之心 ×1.25 已含在面板元素伤里）' },
        { id: 'crit', name: critName, mult: crit, value: crit, note: s.mode === 'instant' && ch != null
          ? (ch === 1 ? '命中瞬间暴击：1 + 暴伤×(1−暴伤减免)' : '命中瞬间未暴击：不乘暴击区')
          : '1 + 暴率×暴伤×(1−暴伤减免)｜' + cc.toFixed(1) + '% / ' + cd.toFixed(0) + '%'
            + ((s.brittleStacks || 0) && (s.brittleZone || 'crit') === 'crit' ? '（暴伤含脆裂 +' + (MED.status.brittle.perStackCD * s.brittleStacks).toFixed(0) + '%）' : '') },
        { id: 'vs', name: '条件伤', mult: vs, value: vs, note: '对精英/健康/减速等，内部加算' },
    { id: 'type', name: '类型伤', mult: type, value: type, note: '普通/强力/特殊 + 充能指环法力项（bpz，同池加算）' },
        { id: 'abilityMod', name: '技能专属加成', mult: abm, value: abm, note: '只作用于该技能' },
        ...(seq !== 1 ? [{ id: 'talentSeq', name: '天赋施放次序', mult: seq, value: seq, note: '每第 N 次施放那一发（CastSequenceDamage）' }] : []),
        ...(abCond !== 1 ? [{ id: 'abilityCond', name: '技能×状态条件伤', mult: abCond, value: abCond, note: (ab.name || '') + ' 打带「' + agg.abVs[ab.id].map((e) => e.status).join('/') + '」的目标' }] : []),
        { id: 'taken', name: '目标受伤增加', mult: taken, value: taken, note: '易伤 30% + 静电（仅闪电）' },
        { id: 'mitigation', name: '护甲/魔抗', mult: 1 - mit, value: 1 - mit, note: '1 − R/(R+50×等级)' }
      ]
    };
  }

  /* 施放次序型技能（真源 AbilityData 的 EveryNthCastEffect，落成 data.js 的 cycle）：
     每 every 次施放，这一次替换成强化形态（mode=replace）或叠加（mode=add）。
     castIndex 是 1 基的「第几次施放」；不传视为普通施放。三重击/震地击/气弹都靠它。 */
  function activeCycle(ab, castIndex) {
    const c = ab && ab.cycle;
    if (!c || !c.every || !castIndex) return null;
    return (castIndex % c.every === 0) ? c : null;
  }

  /* 连环劲（TalentEffect_CastSequenceDamage，MonkTalent12）：每第 N 次施放那一发 +bonusPct% 直伤。
     事实来自 truth/talent-structure.json（SO 只给 castsRequired=3 / bonusPct=100 / directOnly，
     没绑具体技能；data.js 文案与游戏内描述是「每 3 次基础攻击」，引擎按基础攻击结算）。
     这条走乘区链（talentSeq），不是额外实例。 */
  function talentSeqMult(agg, ab, castIndex) {
    const st = D.TALENT_STRUCT && D.TALENT_STRUCT.chain_force;
    if (!st || !castIndex || !(agg.flags && agg.flags.chain_force)) return 1;
    if (st.directOnly && ab.type !== 'basic') return 1;
    return castIndex % st.castsRequired === 0 ? 1 + st.bonusPct / 100 : 1;
  }

  /* 单次命中期望（含多段与双元素）。
     pctOverride：可选，用于 splash 等"同一技能不同目标吃不同倍率"的场景。 */
  function hitZones(agg, ab, ctx, pctOverride, castIndex) {
    // 每一段都是**独立伤害实例**：独立暴击判定、独立 ±10% 浮动、独立截断、独立跳字。
    // 真源：AbilityData._managedRefs 可以挂多个 DamageEffect（烈焰雷电 = 闪电 0.65+0.025/级
    // + 火焰 0.60+0.02/级，两个 DamageEffect 各自 CanCrit/IsDirect）。
    // 旧字段 extraElement 是它的退化写法，保留兼容。
    const N = (agg._cfg && agg._cfg.skillLevels && agg._cfg.skillLevels[ab.id]) || 10;
    // pctOverride 可以是数字（旧用法），也可以是 { pct, ele }（溅射段带自己的元素）
    const po = (pctOverride && typeof pctOverride === 'object') ? pctOverride : null;
    const poPct = po ? po.pct : pctOverride;
    const cyc = poPct == null ? activeCycle(ab, castIndex) : null;
    const pct = poPct != null ? poPct : pctAtLevel(ab, agg._cfg, ab.id);
    const parts = [];
    if (poPct != null) {
      // 溅射等「同一技能不同目标吃不同倍率」：只缩放主段（保持旧行为）
      if (poPct) parts.push({ ele: (po && po.ele) || ab.ele, pct: poPct });
    } else if (cyc) {
      // 第 every 次施放：强化形态替换普通段（mode=replace）或叠加（mode=add）
      if (cyc.mode === 'add') {
        if (Array.isArray(ab.parts) && ab.parts.length) {
          for (const p of ab.parts) parts.push({ ele: p.ele, pct: (p.pct || 0) + (N - 10) * (p.perLevel || 0) });
        } else if (pct) parts.push({ ele: ab.ele, pct: pct });
      }
      for (const p of (cyc.parts || [])) parts.push({ ele: p.ele || ab.ele, pct: (p.pct || 0) + (N - 10) * (p.perLevel || 0) });
    } else if (Array.isArray(ab.parts) && ab.parts.length) {
      for (const p of ab.parts) parts.push({ ele: p.ele, pct: (p.pct || 0) + (N - 10) * (p.perLevel || 0) });
    } else if (pct) {
      parts.push({ ele: ab.ele, pct: pct });
    }
    // cycle 恒为「每第几次换形态」（给界面判断要不要出「第几次施放」），empowered 才是这一发是不是强化
    const cycleEvery = (ab && ab.cycle && ab.cycle.every) ? ab.cycle.every : null;
    if (!parts.length) return { total: 0, hits: 0, zones: [], cc: 0, cd: 0, parts: [], cycle: cycleEvery, empowered: !!cyc };
    // 同目标双元素：无条件作为独立一段，各元素乘区分开算、分开跳字。
    // 旧字段 extra 已拆为 extraElement（同目标）与 splash（周围溅射，不吃主目标）。
    if (ab.extraElement) {
      parts.push({ ele: ab.extraElement.ele, pct: pctAtLevel({ pct: ab.extraElement.pct, perLevel: ab.extraElement.perLevel }, agg._cfg, ab.id) });
    }
    const critParts = Array.isArray(ctx.critParts) ? ctx.critParts : null;
    const seqMult = talentSeqMult(agg, ab, castIndex);
    const wd = wdOf(agg);
    /* 唤雷者（SorcererSetRune3）6 件：每次雷击生成一个闪电球，脉冲 3 次、每次 50% 武器伤害（闪电）。
       2026-12-30 读数实测（005322881Z：球 826 / 主击 273；005441804Z：球 1408 / 主击 477 → 每主击 3 球）：
       球/主 input 比 = 0.163 = 50/307，吃同样的 bpy（强击 +1.52 与 bpz）与暴击；倍率固定 50% 不随等级成长。
       球是独立跳字段（各吃暴击期望），这里作为独立段追加；4 件「风暴溅射」倍率未实测 → 未建模。 */
    if (ab.id === 's_storm' && agg.flags && agg.flags.set_set_lightning_ball_pulse50x3) {
      for (let k = 0; k < 3; k++) parts.push({ ele: 'lightning', pct: 50, ball: true });
    }
    let per = 0;
    let perRaw = 0;   // 截断前的乘区乘积和：给自洽性门禁做「乘区 = 总量」的精确对拍
    let zones = null;
    const partInfo = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      // 逐段暴击：critParts[i] 有明确 0/1 就用它，否则沿用全局这一发的判定（含 null=期望）
      const pc = critParts && (critParts[i] === 0 || critParts[i] === 1) ? critParts[i] : undefined;
      const z = zoneSet(agg, ab, ctx, p.ele, p.pct, pc, seqMult);
      const raw = wd * (p.pct / 100) * z.attr * z.ele * z.crit * z.vs * z.type * z.ab * z.abCond * z.taken * (1 - z.mit) * z.seq;
      /* 取整与保底 1（claims A03，指令级）：DamageEffect.wl 0x4A5F71 是 cvttsd2si
         （截断而非四舍五入），ApplyDamage 之后再保底 max(1,·)。
         逐段各自取整：多实例是多次独立跳字，游戏里每段都单独截断。 */
      const v = raw > 0 ? Math.max(1, Math.trunc(raw)) : 0;
      if (!zones) zones = z.list;
      // 每段独立跳字、独立元素乘区：把该段的完整乘区链随段返回，供 UI/CLI 逐段展示
      partInfo.push({ ele: p.ele, pct: p.pct, value: v, crit: pc === undefined ? null : pc, zones: z.list, ...(p.ball ? { ball: true } : {}) });
      per += v;
      perRaw += raw;
    }
    const hits = resolveHits(ab);
    return { total: per * hits, perHit: per, hits, rawTotal: perRaw * hits, zones, cc: zones ? 0 : 0, parts: partInfo, cycle: cycleEvery, empowered: !!cyc };
  }

  function hitDamage(agg, ab, ctx, pctOverride, castIndex) {
    return hitZones(agg, ab, ctx, pctOverride, castIndex).total;
  }

  function dotTick(agg, dot, ctx) {
    let d;
    const obsBase = Number(dot.tickBase);
    const obsRate = Math.max(0.05, Number(dot.tickRate) || 0.5);
    if (isFinite(obsBase) && obsBase > 0) {
      /* 观测模式（probe 实测对拍）：tickBase 是状态快照里游戏已烘焙好的每跳基数
         （含武器白字/主属性/元素/基础倍率与施加时的 tick_scale）；不重算理论 pct。
         dotTick 统一返回每秒速率，所以这里换算成 tickBase / 每跳间隔。
         常规 simulate 不传 tickBase，仍走下面的理论公式。 */
      d = obsBase / obsRate;
    } else {
      // B2: DoT 倍率随来源技能等级成长（无 src 时按 10 级，与旧版一致）
      /* 池化（Bleeding Pooling）：多次命中的伤害已并进 pool，按池内总量算每跳 */
      const pct = dot.pool > 0 ? dot.pool : pctAtLevel(dot, agg._cfg, dot.src || dot.id);
      const wd = wdOf(agg);
      const dps = wd * (pct / 100) / Math.max(0.1, dot.dur);
      d = dps * (1 + attrOf(agg) / 100);
      /* 真源（docs/04 §6.2.7 DamageOverTimeBehavior.TickDamage）：
           tick = base × ( Final(DamageOverTime=62) + 元素乘区 )
         62 与元素乘区是 **addsd 同池加算**，不是相乘；且 62 不进直击链路、
         技能类型乘区 33/34/61 也不参与 DoT（tick 的 vtable+0x228 是条件池）。
         必须同池加算；写成 (1+元素/100) × (1+dot/100) 相乘会双倍计算。 */
      d *= 1 + ((agg[dot.ele] || 0) + agg.all + (agg.dot || 0)) / 100;
    }
    /* 暴击：真源 CanCrit 逐状态判定（Bleeding/Burn/HunterPoison 全为 false，
       只有 CrowAttack 等少数为 true）。既不一律暴击（会把不暴击的 DoT 高估），
       也不一律不暴击。 */
    if (dot.canCrit) {
      const st = stateOf(ctx);
      const cc = Math.min(MED.caps.cc, agg.cc + (agg.ccEle[dot.ele] || 0));
      const cd = agg.cd + (agg.cdEle[dot.ele] || 0);
      const crit = st.mode === 'instant' && st.critHit === 1 ? critTotal(cd, ctx.critDR)
        : st.mode === 'instant' && st.critHit === 0 ? 1
          : critExpected(cc, cd, ctx.critDR);
      d *= crit;
    }
    /* 叠层：真源 max(1, 叠层) 相乘，叠层 = min(MaxStacks, 施放频率 × 持续)。 */
    if (dot.stacks > 1) d *= dot.stacks;
    d *= vsMultiplier(agg, ctx) * takenMultiplier(agg, dot.ele, ctx);
    d *= 1 - mitigation(agg, dot.ele, ctx);
    return d;
  }

  /* 元素 × 全伤：默认加算；数据层可切到独立乘区。
     唯一例外是「最高元素加成」类乘子（棱彩之心）：真源 boh 把 ×(1+bonus) 只施加到同组最高的那项，
     所以先把该元素的池值乘掉，再与全伤按同一规则结算。 */
  /* 2026-12-30：棱彩之心 ×1.25 已在面板 / 读数池（见 applyLegendary 的说明）。引擎只吃面板值：
     agg[ele] 就是面板上的元素伤，不再有「组内最高元素再 ×1.25」的乘子。
     组内边界（物理不参与）由面板值本身体现（面板证据 2026-12-13：物理 25% 不变成 31.25%）。 */
  function eleMultOf(agg, ele) {
    const ev = agg[ele] || 0;
    return MED.zones.allDamage === 'separate'
      ? (1 + ev / 100) * (1 + agg.all / 100)
      : 1 + (ev + agg.all) / 100;
  }

  /* 职业主属性（真源 bjr：×(1+Final(职业主属性)/100)，只吃 STR/DEX/INT 中对应的那一个）。
     Player.fak() 按英雄职业返回；默认回退到三者之和仅为兼容 agg 未带 _cfg 的旧调用。 */
  function attrOf(agg) {
    const cs = agg._cfg && agg._cfg.classStat;
    if (cs && agg[cs] != null) return agg[cs];
    return agg.str + agg.dex + agg.int;
  }

  /* 武器伤害基项：白字(stat20)×(1+清算线性层) + 平伤（平伤不吃清算）。
     2026-12-30 读数实测：清算层只放大武器白字，平伤保持原值 —— 旧实现把平伤一起乘 (1+per)^层
     会让 44 层时多算 ~29%。所有伤害来源（直击/DoT/触发/地狱风暴）统一走这里，保证口径一致。 */
  function wdOf(agg) { return agg.weaponDamage * (agg.weaponDamageMult || 1) + agg.flatDmg; }

  /* 仆从自身技能的元素：取被动里第一个具体元素，否则物理 */
  function guessEle(min) {
    const b = min.bonus || {};
    const ELS = ['physical', 'fire', 'cold', 'lightning', 'poison', 'arcane'];
    if (b.dmg) for (const k in b.dmg) if (ELS.includes(k)) return k;
    return 'physical';
  }

  function mitigation(agg, ele, ctx) {
    /* 真源（docs/04 §6.2.4 bkt）：armorResist = resist / (resist + 50 × max(1, attackerLevel))
       —— 分母是**攻击方等级**，不是受击方等级。旧实现读 ctx.enemyLevel，
       在敌人等级被改动时会算错；玩家恒为当前等级，故此处置为 attackerLevel。 */
    const lvl = Math.max(1, ctx.attackerLevel || (MED && MED.playerLevel) || 70);
    if (ele === 'physical') return (ctx.armor || 0) / ((ctx.armor || 0) + 50 * lvl);
    return (ctx.mr || 0) / ((ctx.mr || 0) + 50 * lvl);
  }

  function vsMultiplier(agg, ctx) {
    const v = agg.vs;
    const s = stateOf(ctx);
    let m = 1;
    if (s.elite) m += (v.elite || 0) / 100;
    m += (v.vulnerable || 0) / 100 * s.vulnerable;
    if (s.bleeding) m += (v.bleeding || 0) / 100;
    if (s.poisoned) m += (v.poisoned || 0) / 100;
    if (s.burning) m += (v.burning || 0) / 100;
    if (agg.flags && agg.flags.dualHealthyInjured) {
      // 薛定谔之戒（S30）：健康/受伤两套条件伤同时命中（实测 409.7% + 429.7% 同时计入）
      m += ((v.healthy || 0) + (v.injured || 0)) / 100;
    } else {
      m += (v.healthy || 0) / 100 * s.healthy;
      m += (v.injured || 0) / 100 * s.injured;
    }
    m += (v.slowed || 0) / 100 * s.slowed;
    m += (v.immobilized || 0) / 100 * s.immobilized;
    if (s.distant) m += (v.distant || 0) / 100 * s.distant;
    /* 铁面暴君之盔（S27 修订）：独立乘在条件伤区末尾 ×1.6（精英/首领）或 ×1.3（普通）。
       实测 pb = (cb + 0.96·燃烧) × 1.6；面板 80.5 全伤是普通词条，专属不在面板。 */
    if (agg.enemyDmg) m *= 1 + (s.elite ? agg.enemyDmg.elite : agg.enemyDmg.normal) / 100;
    return m;
  }

  /* ------------------------------------------------------------ 模拟 */
  function simulate(cfg, opts) {
    opts = opts || {};
    // 单跳口径：状态一律走 ctx._state 的 instant 视图，由调用方逐项确认 0/1。
    // 不再复制 cfg 并静默把覆盖率写成 1（那等于让覆盖率混进单跳）。
    const single = !!opts.singleHit;
    const c = CLASSES[cfg.classKey];
    const agg = aggregate(cfg);
    const dt = 0.05;
    const duration = opts.duration || 60;
    const lite = !!opts.lite;   // 只算总量，不记录时间轴（词条批量试算用）

    const basic = findAb(c, cfg.skills.basic, 'basics');
    const strong = findAb(c, cfg.skills.strong, 'strongs');
    const sp1 = findAb(c, cfg.skills.special1, 'specials');
    const sp2 = findAb(c, cfg.skills.special2, 'specials');

    // ── 距离与几何（用户 m07878 五步计划第 3 步）──────────────────────────────
    // cfg.sim = { dist, enemySize?, playerSize? }：dist 为玩家↔敌人 XZ 距离（米）。给出时按
    // AbilityData 的 Targeting/Range/AoERadius/ConeAngle/LineWidth 算命中数（几何见 rev-target.md）；
    // 不给时保持旧口径（按 tags 判 aoe → enemy.count），因此所有旧调用的数字不变。
    // SKILL_GEOM 由 tools/build-skill-cycles.mjs 从 truth/skill-cycles.json 生成进 data.js，勿手改。
    const simOpts = cfg.sim || {};
    const simDist = (typeof simOpts.dist === 'number' && isFinite(simOpts.dist) && simOpts.dist >= 0) ? simOpts.dist : null;
    const simEnemyR = simOpts.enemySize != null ? Number(simOpts.enemySize) : 0.5;
    const simPlayerR = simOpts.playerSize != null ? Number(simOpts.playerSize) : 0.5;
    const GEOM = D.SKILL_GEOM || {};
    const geomOf = ab => (ab && GEOM[ab.id]) || null;
    /* 命中数（指令级几何，rev-target.md「命中数形状」）：
       - 0 最近单目标 / 5 随机单目标：d ≤ 1.1×(Range + 敌r + 我r) 才有 1 个目标
       - 1 自身：1（若带 AoERadius 且 Affinity=Enemies → 周围 AoERadius 内全部）
       - 2 点 AoE：先要在 Range 内取到最近敌，落点在其位置 → 其 AoERadius 内的敌人命中
       - 3 扇形：Range 内（假设敌人在正前方，夹角 0 ≤ ConeAngle/2）→ 全部命中
       - 4 自身半径：d ≤ 1.1×(AoERadius + 敌r + 我r) 内全部命中
       - 6 无 / 8 友方 / 10 友方随机：不命中敌人 → 0
       - 9 线形：t ≤ 1.1×((Range+0.5)+敌r+我r) → 沿线全部命中
       返回 null = 无几何数据（退回旧口径）。 */
    function geomTargets(ab) {
      if (simDist == null) return null;
      const g = geomOf(ab);
      if (!g || g.targeting == null) return null;
      const cnt = Math.max(1, enemy.count | 0);
      const T = Number(g.targeting);
      const R = Number(g.range || 0), A = Number(g.aoe || 0);
      const d = simDist;
      const near = rad => d <= 1.1 * (rad + simEnemyR) + 1e-9;                 // 单半径：bck/biv 单目标、bcl 点AoE、bcn 线形
      const near2 = rad => d <= 1.1 * (rad + simEnemyR + simPlayerR) + 1e-9; // 双半径：bix 自身半径、biy 玩家扇形
      switch (T) {
        case 0: case 5: return near(R) ? 1 : 0;
        case 1: return A > 0 ? (near(A) ? cnt : 1) : 1;
        case 2: if (!near(R)) return 0; return near(A) ? cnt : 0;
        case 3: return near2(R) ? cnt : 0;
        case 4: return near2(A) ? cnt : 0;
        case 6: case 8: case 10: return 0;
        case 7: return null; // 目标=玩家（仅敌方技能）；玩家 59 条技能无此枚举
        case 9: return d <= 1.1 * ((R + 0.5) + simEnemyR) + 1e-9 ? cnt : 0;
        default: return null;
      }
    }
    function needsTarget(ab) {
      const g = geomOf(ab);
      if (!g || g.targeting == null) return false;
      return ![1, 6, 8, 10].includes(Number(g.targeting));
    }
    /* 施法锁（bhr 0x4D9071，rev-gate §2.1）：IsStandingUponCasting=true 才写 Combat.castLock(+0x48)。
       - 普攻：StandingTime / aps（把「施法动作结束」延后到计时器起点）
       - 非普攻：StandingTime（引导技取引导时长 dur）
       - 无几何数据时退回旧的占位（特殊 0.3、强击 0.45） */
    function castLockFor(ab) {
      const g = geomOf(ab);
      if (!g || !g.standingUponCast) return 0;
      const stt = Number(g.standing || 0);
      if (!(stt > 0)) return 0;
      if (ab.type === 'basic') return stt / Math.max(0.05, (1 + curAS() / 100) * agg.gear.speed);
      return stt;
    }

    const enemy = cfg.enemy;
    const ctx = {
      elite: !!enemy.elite,
      armor: enemy.armor || 0,
      mr: enemy.mr || 0,
      enemyLevel: 70,
      attackerLevel: MED.playerLevel || 70,
      critDR: enemy.critDR || 0,
      healthyUptime: enemy.healthyUptime != null ? enemy.healthyUptime : 0.2,
      injuredUptime: enemy.injuredUptime != null ? enemy.injuredUptime : 0.2,
      slowedUptime: enemy.slowedUptime || 0,
      immobilizedUptime: enemy.immobilizedUptime || 0,
      distant: typeof enemy.distant === 'number' ? enemy.distant : (enemy.distant ? 1 : 0), count: enemy.count || 1,
      // 奥术暴露（每 4 次强力攻击施易伤）：条件收益里写的是「易伤覆盖率 +35 个百分点」，
      // 这里真正加到模型覆盖率上（封顶 1），否则那条 s.vulnBonus 只是死写入。
      vulnUptime: Math.min(1, (cfg.vulnUptime != null ? cfg.vulnUptime : 0.25) + (agg.vulnBonus || 0)),
      // 静电：点出静电充能后闪电命中必定叠层，按"平均 6 层"给默认值，
      // 用户可以手动覆盖（0–10），UI 里是滑块
      electroStacks: cfg.electroStacks != null ? cfg.electroStacks : (agg.flags.static ? 6 : 0),
      electroPerStack: cfg.electroPerStack, // 前端未决项可覆盖静电系数（默认取 data.js 1.0.4 真源 10%）
      takenMode: cfg.takenMode, // 'additive' 才同池加算；默认相乘（易伤×静电，claims V03）
      // 脆裂：目标身上层数，1.0.4 真源来自传奇戒指暴伤池，默认 crit 归属。
      // 归属 brittleZone: 'crit'(暴击区，默认/文案方向) | 'taken'(受伤区) | 'off'(不启用)。
      brittleStacks: cfg.brittleStacks != null ? cfg.brittleStacks : 0,
      brittleZone: cfg.brittleZone || 'crit',
      // 周期状态覆盖率：流血/中毒/燃烧与其余条件一样走对敌模型；模拟中会被实际 DoT 覆盖。
      bleeding: enemy.bleedingUptime || 0,
      poisoned: enemy.poisonedUptime || 0,
      burning: enemy.burningUptime || 0
    };
    // 唯一状态来源：单跳 = 用户逐项确认的 0/1（未确认时 defaultAll 仅作上限参照）；
    // 周期 = 对敌模型的简化覆盖率。两者构造方式不同，消费函数只读 _state。
    ctx._state = makeStateView(ctx, single ? {
      mode: 'instant',
      states: opts.states || {},
      confirmed: !!opts.statesConfirmed,
      defaultAll: opts.defaultAll !== false,
      staticFlag: !!agg.flags.static
    } : { mode: 'coverage', staticFlag: !!agg.flags.static });
    agg.electroStacks = ctx.electroStacks;
    if (agg.flags && agg.flags.dualHealthyInjured) {
      // 薛定谔之戒（S30）：周期口径下健康/受伤覆盖率恒为 1（与 elapsed time 无关）
      ctx._state.healthy = 1;
      ctx._state.injured = 1;
    }

    const st = {
      mana: agg.manaMax,
      hpFrac: 1,
      t: 0,
      basicT: 0,
      strongCd: 0,
      chi: 0,        // 真气层数（S15）：每 castsRequired 次 Special +1 层
      chiCast: 0,    // 距离下一层的 Special 计次
      cd: {},
      buffs: [],
      dots: [],
      vulnUntil: 0,
      stacks: { fist: 0, fistUntil: 0, focus: 0, charge: 0 },
      castLock: 0,
      gcd: 0, // 公共冷却剩余（S5/r50）：放任何非普攻技能后 0.75×(1−CDR)，夹全部 4 槽含普攻
      vulnActiveTime: 0,
      total: 0,
      taken: 0,
      byAb: {},
      casts: {},
      hits: {},
      dotDmg: 0,
      strongCasts: 0,
      firstStrong: -1,
      lastStrong: -1,
      timeline: [],
      manaTimeline: [],
      events: [],
      // 状态变化轴（2026-12-29）：施放 / buff 生效 / buff 结束，供 UI 画「模拟状态轴」
      stateTimeline: [],
      buffSpans: [],
      buffAcc: {},
      noTarget: {},
      // P2 技能轴：引导技能按 interval 排入的待结算跳，每跳在自身时刻结算并单独入轴
      channelTicks: [],
      channelTickCount: 0,
      targetHp: enemy.hp,
      targetMax: enemy.hp,
      kills: 0,
      // 击杀效果触发链（护肩 proc / 护腿 HoT）诊断计数
      procAcc: 0, procReadyAt: 0, procs: 0, hitsDirect: 0, hotUntil: 0, hotTime: 0
    };

    /* 击杀效果触发链（2026-12-29）：收割者护肩「直接命中 10% 触发击杀效果」+ 魔能护腿「击杀后 +15/s 回蓝 4s」。
       期望模型：命中按 chance 累积确定性预算（不引入随机数），满 1 触发一次并进入 cooldown 秒 ICD；
       触发时结算「击杀效果」= 击杀回蓝（agg.manaOnKill，面板「击杀恢复法力」）+ 护腿 HoT（刷新时长不叠层）。
       真击杀也结算同样效果。爆燃等非 doHit 伤害不算「直接命中」。 */
    const legFx = id => {
      if ((cfg.legendaries || []).indexOf(id) < 0) return null;
      const L = (D.LEGENDARIES || []).find(x => x.id === id);
      if (!L || (L.cls && L.cls.length && L.cls.indexOf(cfg.classKey) < 0)) return null;
      return L.fx || null;
    };
    const shoulderFx = (legFx('reaperpauldrons') || {}).killEffectsOnHit || null;
    const pantsFx = (legFx('manapants') || {}).killEffectHot || null;
    const killProcChance = shoulderFx ? Math.max(0, Math.min(1, Number(shoulderFx.chance) || 0)) : 0;
    const killProcCd = shoulderFx ? Math.max(0, Number(shoulderFx.cooldown) || 0) : 0;
    const hotRegen = pantsFx ? Math.max(0, Number(pantsFx.manaRegen) || 0) : 0;
    const hotDur = pantsFx ? Math.max(0, Number(pantsFx.dur) || 0) : 0;
    const killEffect = () => {
      if (agg.manaOnKill) {
        st.mana = Math.min(agg.manaMax, st.mana + agg.manaOnKill);
        st.gained = (st.gained || 0) + agg.manaOnKill;
      }
      if (hotRegen > 0 && hotDur > 0) st.hotUntil = Math.max(st.hotUntil, st.t + hotDur);
    };

    const abInfo = id => (st.byAb[id] = st.byAb[id] || { dmg: 0, casts: 0, hits: 0, crit: 0 });
    [basic, strong, sp1, sp2].forEach(a => a && abInfo(a.id));

    st.vulnUntil = 0;

    const addBuff = (mods, dur, src) => {
      const until = st.t + dur;
      const b = Object.assign({ until: until, _src: src || 'buff' }, mods);
      st.buffs.push(b);
      st.buffSpans.push({ src: b._src, from: st.t, until: until, mods: Object.keys(mods) });
      if (!lite) st.stateTimeline.push({ t: st.t, kind: 'buff', src: b._src, until: until, mods: mods });
      return b;
    };
    const buffSum = key => st.buffs.reduce((a, b) => a + (b[key] || 0), 0);

    const curCC = ab => {
      let cc = agg.cc;
      if (ab.type === 'basic') cc += agg.ccBasic;
      if (ab.ele === 'lightning') cc += agg.ccLightning;
      if (ab.ele === 'physical') cc += agg.ccPhysical;
      if (ab.type === 'basic' && st.buffs.some(b => b.shout)) cc += 0;
      return Math.min(85, cc);
    };
    const curAS = () => agg.as + buffSum('as') + Math.min(20, st.stacks.fist) * 5 + ((st.buffs.some(b => b.phantom)) ? 0 : 0);

    function enemyState() {
      ctx.bleeding = st.dots.some(d => d.ele === 'physical' && d.bleed);
      ctx.poisoned = st.dots.some(d => d.ele === 'poison');
      ctx.burning = st.dots.some(d => d.ele === 'fire');
      // 动态 DoT 状态同步进统一视图，所有消费函数只读 _state
      ctx._state.bleeding = ctx.bleeding ? 1 : 0;
      ctx._state.poisoned = ctx.poisoned ? 1 : 0;
      ctx._state.burning = ctx.burning ? 1 : 0;
      return ctx;
    }

    /* P2 技能轴：单次跳结算。opts.oneHit=true 时只算「一跳」而不是整段：
       hitZones.perHit 是单跳期望（已含多段/双元素按 hits 分摊前的一次命中），
       供引导技能逐跳落时间轴时复用同一乘区链。opts 还可带 instant 状态覆盖
       （暴击是否命中 / 静电层数），用于逐跳独立判定；不传则走模型覆盖率。 */
    function doHit(ab, mult, pctOverride, opts) {
      opts = opts || {};
      const c2 = enemyState();
      c2.buffCc = buffSum('cc');
      c2.buffCd = buffSum('cd');
      // 关键：critChance / critDamage 读的是 stateOf(ctx)（即 ctx._state），而 _state 在
      // enemyState() 里就已经用 makeStateView 冻结了。只写 c2.xxx 不写 c2._state.xxx，
      // 等于这两个通道永远是 0 —— 法师「烈焰光环」这类 buff 就整条失效。
      c2._state.buffCc = c2.buffCc;
      c2._state.buffCd = c2.buffCd;
      // 逐跳独立覆盖：临时改写 _state 的静电层数/暴击判定，结算后还原，避免污染后续跳
      let restore = null;
      if (opts.overrides) {
        restore = {};
        for (const k in opts.overrides) { restore[k] = c2._state[k]; c2._state[k] = opts.overrides[k]; }
      }
      // 奥数动能（SorcererTalent40）：放特殊技后 5s 内基础攻击 +40% —— 加算进 basic 类型池
      // （与 Stat33 同池相加，不是独立乘区）。
      const bdM = buffSum('basicDmg');
      const agUse = (bdM && ab.type === 'basic') ? Object.assign({}, agg, { basic: (agg.basic || 0) + bdM }) : agg;
      let d;
      try {
        d = (opts.oneHit ? hitZones(agUse, ab, c2, pctOverride, opts.castIndex).perHit : hitDamage(agUse, ab, c2, pctOverride, opts.castIndex)) * (mult || 1);

        // 附加元素伤害（如北境巨人之斧：每次基础攻击附带 50% 冰霜）
        if (ab.type === 'basic' && agg.basicExtra) {
          d += hitDamage(agUse, { id: ab.id, name: ab.name, ele: agg.basicExtra.ele, pct: agg.basicExtra.pct }, c2);
        }
      } finally {
        if (restore) for (const k in restore) c2._state[k] = restore[k];
      }

      if ((ab.type === 'basic' || ab.type === 'strong') && buffSum('mirror')) d *= 1 + buffSum('mirror');
      st.total += d;
      const info = abInfo(ab.id);
      info.dmg += d;
      // 逐跳模式下调用方每跳累加 1；整段模式下沿用 resolveHits，口径完全一致
      info.hits += opts.oneHit ? 1 : resolveHits(ab);
      st.targetHp -= d;
      if (st.targetHp <= 0) st.targetHp = 0;

      // 击杀效果触发链（护肩）：直接伤害命中 → 按 chance 累积期望预算触发；ICD 内的命中不累积
      if (killProcChance > 0) {
        const nh = opts.oneHit ? 1 : resolveHits(ab);
        st.hitsDirect = (st.hitsDirect || 0) + nh;
        for (let i = 0; i < nh; i++) {
          if (st.t < st.procReadyAt - 1e-9) break;
          st.procAcc += killProcChance;
          if (st.procAcc >= 1 - 1e-9) {
            st.procAcc -= 1;
            st.procs = (st.procs || 0) + 1;
            st.procReadyAt = st.t + killProcCd;
            killEffect();
            break;
          }
        }
      }

      // 触发型传奇（地狱风暴：每 10 次基础攻击一次 1000% 闪电）
      if (ab.type === 'basic') {
        st.basicCount = (st.basicCount || 0) + 1;
        (agg.procs || []).forEach(pr => {
          if (pr.everyBasic && st.basicCount % pr.everyBasic === 0) {
            const pd = hitDamage(agg, { id: '__proc', name: '召唤打击', ele: pr.ele, pct: pr.pct }, c2);
            st.total += pd;
            const pi = abInfo('__proc');
            pi.dmg += pd; pi.hits += 1;
            st.targetHp -= pd;
            if (st.targetHp <= 0) st.targetHp = 0;
          }
        });
      }
    }

    /* 命中数（claims S4，指令级）：真源里 N_hit 由几何决定——半径口径 1.1×(技能半径 + 目标 SizeRadius)、
       扇形比较 Vector3.Angle 与 ConeAngle×0.5、线形还要求 perp ≤ 1.1×(LineWidth/2+r)；只在 XZ 平面判定，
       遍历全局敌列表，**没有上限**，也不读 TargetCount（11 个选中目标方法体对 [+0x80] 全为 0）。
       引擎没有敌人坐标输入，所以 N_hit 就是用户给的 enemy.count：aoe 视为全部命中，不再截 6 个。 */
    function targetsFor(ab) {
      // 2026-12-29：cfg.sim.dist 给出时以几何判定为准（geomTargets）；否则沿用旧的 tags 口径。
      const gn = geomTargets(ab);
      let t = gn != null ? gn : ((ab.tags || []).includes('aoe') ? Math.max(1, enemy.count) : 1);
      const mt = agg.multiTarget[ab.id];
      if (mt && enemy.count > 1 && t > 0) t = Math.max(1, Math.min(enemy.count, t * mt));
      return t;
    }

    /* 多段技能的两种语义（用户 2026-11-30 裁定）：
       - spread=true「分布型」：hits 是固定总段数，随机分配到目标。对单=N 段集中在 1 个目标，
         对多=分散到多个目标，**总伤害不随目标数放大**。例：闪电风暴 3 下。
       - 默认「每目标型」：每个目标各吃满 hits 段（AOE 每个敌人都受全套伤害）。
       spread 分支只调一次 doHit，命中段数由 ab.hits 决定，不乘 targets。 */
    function dealMultiHit(ab, mult, opts) {
      const targets = targetsFor(ab);
      if (ab.spread) {
        // 分布型：固定总段数，不随目标数放大
        doHit(ab, mult || 1, null, opts);
        return;
      }
      // 溅射：强化施放（cycle）可以有自己的溅射段，否则用技能静态 splash
      const cyc = activeCycle(ab, opts && opts.castIndex);
      const splashDef = (cyc && cyc.splash && cyc.splash.length) ? cyc.splash : (ab.splash ? [ab.splash] : null);
      if (splashDef) {
        // 溅射型：主目标吃主倍率，周围目标吃 splash 倍率（主目标不吃 splash）。
        // tags=single 的技能 targetsFor 返回 1，但溅射仍按敌人数量波及周围目标。
        doHit(ab, mult || 1, null, opts);
        const spDef = splashDef[0];
        const sp = pctAtLevel(spDef, cfg, ab.id);
        const splashTargets = Math.max(targets, enemy.count); // S4：溅射不截 6 个（真源无上限）
        for (let i = 1; i < splashTargets; i++) doHit(ab, mult || 1, sp, opts);
        return;
      }
      for (let i = 0; i < targets; i++) doHit(ab, mult || 1, null, opts);
    }

    function applyDot(ab, dotOverride) {
      const dot = dotOverride || ab.dot;
      if (!dot) return;
      const existing = st.dots.find(d => d.src === ab.id);
      /* DoT 叠层语义（D03 定论，见 data.js MECHANICS.dotStack）：
           poison → 每命中 +1 层（上限 MaxStacks=200）、刷新时长、每跳 × 层数；
           bleed  → Pooling：不叠层，把多次命中的伤害池化合并到同一个 dot.pool；
           burn   → HighestDamageOverwrite：取伤害最高的一次并刷新时长。 */
      const ds = (MED.dotStack && MED.dotStack[dot.st]) || null;
      const add = dot.stacks || 1;
      if (existing) {
        existing.until = st.t + dot.dur;
        existing.ele = dot.ele;
        existing.canCrit = !!dot.canCrit;
        existing.bleed = (ab.tags || []).includes('bleed');
        if (ds && ds.mode === 'stack') {
          existing.stacks = Math.min(Math.max(1, ds.max || 1), (existing.stacks || 1) + add);
          existing.pct = dot.pct;
        } else if (ds && ds.mode === 'pool') {
          existing.pool = (existing.pool || 0) + dot.pct;
          existing.stacks = 1;
        } else if (ds && ds.mode === 'overwrite') {
          if (dot.pct * add >= (existing.pct || 0) * (existing.stacks || 1)) {
            existing.pct = dot.pct;
            existing.stacks = add;
          }
        } else {
          existing.pct = dot.pct;
          existing.stacks = add;
        }
      } else {
        st.dots.push({
          src: ab.id, pct: dot.pct, dur: dot.dur, ele: dot.ele,
          canCrit: !!dot.canCrit, stacks: add, pool: 0,
          until: st.t + dot.dur, bleed: (ab.tags || []).includes('bleed')
        });
      }
    }

    function castSpecial(ab) {
      if (!ab || (st.cd[ab.id] || 0) > 0) return false;
      if (st.gcd > 0) return false;
      // 几何：需要目标但射程/半径内没有敌人 → 这一帧这一步「尝试失败」，不消耗 CD/GCD（流水线里 mzu/mzv 也不写）
      if (needsTarget(ab) && geomTargets(ab) === 0) { st.noTarget[ab.id] = (st.noTarget[ab.id] || 0) + 1; return false; }
      st.gcd = Math.max(st.gcd, MED.rotation.gcdBase * (1 - agg.cdr / 100)); // S5：GlobalCooldown 0.75×(1−CDR)
      const cdBase = ab.cd || 20;
      st.cd[ab.id] = cdBase * (1 - agg.cdr / 100);
      // 施法锁（bhr）：指令级取 StandingTime；无几何数据时退回旧占位 0.3
      const lk = castLockFor(ab);
      st.castLock = Math.max(st.castLock, lk > 0 ? lk : (geomOf(ab) ? 0 : Math.min(0.3, cfg.gcd || 0.45)));
      const tgN = targetsFor(ab);
      st.events.push({ t: st.t, id: ab.id, kind: 'special', targets: tgN });
      if (!lite) st.stateTimeline.push({ t: st.t, kind: 'cast', slot: 'special', id: ab.id, targets: tgN });
      if (MED.chi && cfg.classKey === 'monk') { // S15：真气是武僧天赋（MonkTalent28 66559），每 2 次 Special 事件 +1 层（cqw 0x7B9EF0）
        st.chiCast = (st.chiCast || 0) + 1;
        if (st.chiCast >= MED.chi.castsRequired) { st.chiCast = 0; st.chi = (st.chi || 0) + MED.chi.stacksPerGrant; st.chiGranted = (st.chiGranted || 0) + MED.chi.stacksPerGrant; }
      }
      abInfo(ab.id).casts++;
      if (pctAtLevel(ab, cfg, ab.id)) { // B2: 等级成长后的倍率大于 0 才结算
        st.castSeq = st.castSeq || {};
        const castIndex = (st.castSeq[ab.id] = (st.castSeq[ab.id] || 0) + 1);
        dealMultiHit(ab, 1, { castIndex: castIndex });
      }
      if (ab.dot) applyDot(ab);
      if (ab.vuln) st.vulnUntil = st.t + ab.vuln.dur;
      if (ab.buff) {
        const b = ab.buff;
        const dur = b.dur || 5;
        const mod = {};
        if (b.as) mod.as = b.as * (1 + (agg.flags.shout_plus_rank || 0) * 0.15);
        if (b.strong) mod.strong = b.strong;
        if (b.costRed) mod.costRed = b.costRed;
        if (b.cc) mod.cc = b.cc;
        if (b.cd) mod.cd = b.cd;
        // 烈焰光环（S28）：暴伤 = 50% + 10%×(技能等级−1)（10 级 +140%）。技能等级取 cfg.skillLevels。
        if (b.cdBase != null) {
          const blv = Math.max(1, Math.min(10, Math.round(Number(((cfg.skillLevels || {})[ab.id] != null) ? cfg.skillLevels[ab.id] : 10))));
          mod.cd = b.cdBase + (blv - 1) * (b.cdPerLevel || 0);
        }
        if (b.mirror) mod.mirror = b.mirror;
        if (b.dodge) mod.dodge = b.dodge;
        addBuff(mod, dur + (b.as ? (agg.flags.shout_plus_rank || 0) * 0.5 : 0), ab.id);
        if (b.manaRestore) {
          const amt = agg.manaMax * b.manaRestore / 100;
          st.mana = Math.min(agg.manaMax, st.mana + amt);
          st.gained = (st.gained || 0) + amt;
        }
      }
      // 奥数动能（SorcererTalent40）：释放特殊技后 5 秒内基础攻击 +40%（加算进 basic 池）
      if (agg.flags && agg.flags.arcane_momentum) {
        addBuff({ basicDmg: 40 }, 5, 'arcane_momentum');
        st.events.push({ t: st.t, id: 'arcane_momentum', kind: 'buff' });
      }
      if (ab.summon) {
        // 火元素：按秒结算
        const ticks = Math.round(ab.summon.dur / ab.summon.interval);
        for (let i = 0; i < ticks; i++) {
          st.dots.push({ src: ab.id + '_summon_' + i, pct: ab.summon.pct * ab.summon.interval, dur: ab.summon.interval, ele: 'fire', until: st.t + (i + 1) * ab.summon.interval, summon: true });
        }
      }
      if (ab.thorns) {
        const td = (agg.thorns || 0) * ab.thorns.mult;
        for (let i = 0; i < ab.thorns.dur; i++) {
          st.dots.push({ src: ab.id + '_t' + i, flat: td, ele: 'physical', until: st.t + i + 1, tickAt: st.t + i + 1, thorns: true });
        }
      }
      return true;
    }

    function castStrong() {
      const ab = strong;
      if (!ab) return false;
      let cost = ab.mana || 0;
      cost *= (1 - agg.costRed / 100) * (1 + agg.costAdd / 100);
      cost *= 1 - buffSum('costRed') / 100;
      cost = Math.max(0, cost);
      if (st.mana < cost - 0.01) return false;
      if ((st.strongCd || 0) > 0) return false;
      if (st.gcd > 0) return false;
      // 几何：强击也需要目标（射程/半径内无敌人 → 失败，不扣蓝、不进 CD/GCD）
      if (needsTarget(ab) && geomTargets(ab) === 0) { st.noTarget[ab.id] = (st.noTarget[ab.id] || 0) + 1; return false; }
      st.gcd = Math.max(st.gcd, MED.rotation.gcdBase * (1 - agg.cdr / 100)); // S5
      st.mana -= cost;
      st.spent = (st.spent || 0) + cost;
      /* S6 附带定论：重击类 SO 的 cdBase 全是 0（蓝耗限速），原来的 `|| cfg.gcd(0.45)`
         是历史占位——真实限速是「蓝耗 + 公共冷却」，不能用假冷却再压一道。 */
      st.strongCd = ab.cd || 0;
      const dur = ab.channel ? ab.channel.dur : 0;
      if (dur) st.channelUntil = st.t + dur;
      // 施法锁：引导技取引导时长；否则按指令级 StandingTime（无几何数据退回旧占位 cfg.gcd）
      if (dur) st.castLock = Math.max(st.castLock, dur);
      else {
        const lk = castLockFor(ab);
        st.castLock = Math.max(st.castLock, lk > 0 ? lk : (geomOf(ab) ? 0 : (cfg.gcd || 0.45)));
      }
      let chiBonus = 0; // S15：Strong 消耗 1 层真气、该次伤害 ×(1+0.8)（cqz 0x7BA390）
      if (MED.chi && cfg.classKey === 'monk' && (st.chi || 0) > 0) { st.chi--; chiBonus = MED.chi.strongBonus; }
      st.events.push({ t: st.t, id: ab.id, kind: 'strong', targets: targetsFor(ab) });
      if (!lite) st.stateTimeline.push({ t: st.t, kind: 'cast', slot: 'strong', id: ab.id, targets: targetsFor(ab) });
      abInfo(ab.id).casts++;
      st.castSeq = st.castSeq || {};
      const castIndex = (st.castSeq[ab.id] = (st.castSeq[ab.id] || 0) + 1);
      if (pctAtLevel(ab, cfg, ab.id)) { // B2
        if (ab.channel && ab.channel.interval > 0) {
          // P2 技能轴：引导技能不再在施法瞬间一次性结算 N 跳，而是按 channel.interval
          // 排入时间轴，每跳在自身时刻独立结算。两条用户裁定在此落实：
          //   · 易伤「整次施法判定一次」→ 快照施法瞬间的易伤值，整次施法所有跳共享。
          //   · 静电「每跳独立叠层」→ 闪电且点出静电充能时，层数按跳序号递增（封顶 max）。
          // 暴击保持周期期望（独立伯努利 trials 的期望＝逐跳期望），与单跳 0/1 口径严格隔离；
          // 不引入随机数，保证 DPS 可复现、基线总量不变（N × perHit === 原 hits × perHit）。
          const castVuln = ctx._state.vulnerable;
          const castElectro = ctx._state.electroStacks || 0;
          const n = resolveHits(ab);
          const isLightning = ab.ele === 'lightning';
          const staticOn = !!agg.flags.static;
          const maxStacks = MED.status.electrostatic.max;
          for (let i = 0; i < n; i++) {
            const overrides = { vulnerable: castVuln };
            if (isLightning && staticOn) overrides.electroStacks = Math.min(maxStacks, castElectro + i);
            st.channelTicks.push({ at: st.t + i * ab.channel.interval, ab, i, n, overrides, castIndex: castIndex });
          }
        } else {
          dealMultiHit(ab, 1 + chiBonus, { castIndex: castIndex }); // S15：真气爆发 ×(1+0.8) 只作用于被消耗这一次
        }
      }
      if (ab.dot) applyDot(ab);
      if (ab.vuln) st.vulnUntil = st.t + ab.vuln.dur;
      if (agg.flags.butcher_rank) abInfo(ab.id).extraHits = (abInfo(ab.id).extraHits || 0);
      st.strongCasts++;
      if (st.firstStrong < 0) st.firstStrong = st.t;
      st.lastStrong = st.t;
      return true;
    }

    let tickAcc = 0;
    const windowDmg = [];
    let winAcc = 0, winStart = 0;

    for (let step = 0; step < duration / dt; step++) {
      st.t = step * dt;
      // 普攻槽冷却（mzu）每帧并行递减，不受 GCD / 施法锁阻挡（rev-gate §2.4：并行计时）
      if (basic) st.basicT -= dt;
      // 诊断：技能轴实际打出的易伤窗口时长（供校准对敌模型的假设覆盖率，不参与伤害计算）
      if (st.vulnUntil > st.t) st.vulnActiveTime += dt;
      // buff 过期
      const buffsBefore = st.buffs;
      st.buffs = buffsBefore.filter(b => b.until > st.t);
      if (!lite && st.buffs.length !== buffsBefore.length) {
        for (const b of buffsBefore) if (b.until <= st.t) st.stateTimeline.push({ t: st.t, kind: 'buffEnd', src: b._src });
      }
      // 覆盖率诊断：实际生效 buff 的「值×时长」累加（结束时 /elapsed 得到平均加成）
      for (const b of st.buffs) for (const k of ['as', 'strong', 'costRed', 'cc', 'cd', 'mirror', 'dodge', 'basicDmg']) {
        if (typeof b[k] === 'number') st.buffAcc[k] = (st.buffAcc[k] || 0) + b[k] * dt;
      }
      if (st.t > st.stacks.fistUntil) st.stacks.fist = 0;

      // 持续型传奇副伤（愤怒壁垒每 3 秒 210%、无尽流之器每秒 160% 等）
      (agg.procDps || []).forEach(pr => {
        const up = pr.uptime != null ? pr.uptime : 1;
        let dd = wdOf(agg) * (pr.pct / 100) * dt * up;
        dd *= 1 + attrOf(agg) / 100;
        dd *= eleMultOf(agg, pr.ele);
        dd *= vsMultiplier(agg, ctx) * takenMultiplier(agg, pr.ele, ctx);
        dd *= 1 - mitigation(agg, pr.ele, ctx);
        st.total += dd; st.dotDmg += dd; st.targetHp -= dd;
        abInfo('传奇副伤').dmg += dd;
      });

      // DoT
      for (const d of st.dots) {
        if (d.thorns) {
          if (d.tickAt <= st.t && !d.done) {
            d.done = true;
            let dd = d.flat * (1 + (agg.thornsPct || 0) / 100);
            dd *= 1 + (agg.physical || 0) / 100 * 0;
            st.total += dd; st.dotDmg += dd; st.targetHp -= dd;
            const k = 'thorns_' + (d.src);
            abInfo('荆棘').dmg += dd;
          }
          continue;
        }
        if (d.summon) {
          if (d.until <= st.t && !d.done) {
            d.done = true;
            const dd = dotTick(agg, { pct: d.pct, dur: 1, ele: d.ele }, enemyState());
            st.total += dd; st.dotDmg += dd; st.targetHp -= dd;
            abInfo('火元素').dmg += dd;
          }
          continue;
        }
        if (d.until <= st.t) continue;
        const tickEvery = 0.2;
        if (!d.next || st.t >= d.next) {
          d.next = (d.next || st.t) + tickEvery;
          const dd = dotTick(agg, d, enemyState()) * tickEvery;
          st.total += dd; st.dotDmg += dd; st.targetHp -= dd;
          abInfo(d.src).dmg += dd;
        }
      }
      st.dots = st.dots.filter(d => d.until > st.t || (!d.done && d.thorns));

      // 冷却（近零归零：0.5−10×0.05=1.7e−17>0 会让闸门多等一帧 → 强击 0.55s 而非 0.5s；
      // 逆向 bhl 判 >0，1e−9 内视同 0）
      const decay = (x) => { const v = x - dt; return v <= 1e-9 ? 0 : v; };
      for (const k in st.cd) st.cd[k] = Math.max(0, decay(st.cd[k]));
      st.strongCd = Math.max(0, decay(st.strongCd));
      st.castLock = Math.max(0, decay(st.castLock));
      st.gcd = Math.max(0, decay(st.gcd));

      // 特殊技能：指令级槽序 3→2→1→0（rev-gate §2.1 / 0x4D7CF0：特殊2 先于特殊1；一帧最多施放一个，
      // 施放后 GCD>0 自然挡住后续槽）
      if (st.castLock <= 0 && st.gcd <= 0) {
        if (sp2 && !sp2.defensive) castSpecial(sp2);
        if (sp1 && !sp1.defensive && st.castLock <= 0 && st.gcd <= 0) castSpecial(sp1);
      }

      // 强力攻击
      if (st.castLock <= 0 && st.gcd <= 0) castStrong();

      // P2 技能轴：结算到期的引导跳。放在施法判定之后，让施法瞬间的第 0 跳
      // 当步就落地（at===st.t）。每跳走 dealMultiHit(oneHit) 只算一段，
      // 但该跳的易伤取施法快照、静电按跳序号独立叠层（见 castStrong 排程）。
      // 事件 kind='channelTick' 让前端施放节奏轴能逐跳绘制。
      if (st.channelTicks.length) {
        const due = st.channelTicks.filter(t => t.at <= st.t + 1e-9);
        if (due.length) {
          const dueSet = new Set(due);
          st.channelTicks = st.channelTicks.filter(t => !dueSet.has(t));
          due.sort((a, b) => a.at - b.at || a.i - b.i);
          for (const t of due) {
            dealMultiHit(t.ab, t.mult || 1, { oneHit: true, overrides: t.overrides, castIndex: t.castIndex }); // S15：真气爆发只作用于这一次施法的跳
            st.channelTickCount++;
            st.events.push({ t: st.t, id: t.ab.id, kind: 'channelTick', tick: t.i, ticks: t.n });
          }
        }
      }

      // 基础攻击：自动攻击，与动作条并行；受 GCD 与施法锁阻挡（rev-gate：castLock 挡全部 4 槽）
      // 允许留空：basic 为 null 时不普攻、不回蓝，只靠法力自然回复。
      if (basic && st.gcd <= 0 && st.castLock <= 0 && st.t >= (st.channelUntil || 0)) {
        // S6 定论：普攻间隔就是 1/aps，没有 max(CD, 1/aps)、也不吃 CDR
        //（PlayerAbilityController.bhd 对 BasicAttack tag 直接 1.0/aps；SO 里的 1.0–1.5s 普攻 CD 是死数据）
        const interval = 1 / ((1 + curAS() / 100) * agg.gear.speed);
        if (st.basicT <= 0) {
          st.basicT = interval;
          const ab = basic;
          const targets = targetsFor(ab);
          if (!targets) {
            // 射程内无目标（如木桩不够近）：这一下打空，不造成伤害、不回蓝
            st.noTarget[ab.id] = (st.noTarget[ab.id] || 0) + 1;
          } else {
            abInfo(ab.id).casts++;
            st.events.push({ t: st.t, id: ab.id, kind: 'basic', targets: targets });
            if (!lite) st.stateTimeline.push({ t: st.t, kind: 'cast', slot: 'basic', id: ab.id, targets: targets });
            st.castSeq = st.castSeq || {};
            const castIndex = (st.castSeq[ab.id] = (st.castSeq[ab.id] || 0) + 1);
            for (let i = 0; i < targets; i++) doHit(ab, 1, null, { castIndex: castIndex });
            // 普攻的施法锁 = StandingTime/aps（IsStandingUponCasting=true 时，bhr 0x4D9071）
            const lk = castLockFor(ab);
            if (lk > 0) st.castLock = Math.max(st.castLock, lk);
            let gen = ab.mana || 0;
            gen += agg.genFlat;
            gen *= 1 + agg.genPct / 100;
            st.mana = Math.min(agg.manaMax, st.mana + gen);
            st.gained = (st.gained || 0) + gen;
            if (ab.vuln) st.vulnUntil = Math.max(st.vulnUntil, st.t + ab.vuln.dur * (ab.vuln.chance / 100) * 0.5);
            if (ab.dot) applyDot(ab);
            if (ab.selfBuff) { st.stacks.fist = Math.min(ab.selfBuff.max, st.stacks.fist + 1); st.stacks.fistUntil = st.t + ab.selfBuff.dur; }
            if (agg.flags.hellstorm) {
              st.stacks.charge = (st.stacks.charge || 0) + 1;
              if (st.stacks.charge >= 10) {
                st.stacks.charge = 0;
                const d = wdOf(agg) * 10 * (1 + attrOf(agg) / 100) * (1 + (agg.lightning || 0) / 100) * (1 + (agg.all || 0) / 100);
                st.total += d; abInfo('地狱风暴').dmg += d; st.targetHp -= d;
              }
            }
          }
        }
      }

      // 法力回复（基础 + 护腿击杀效果 HoT：+15/s，4 秒，刷新不叠层）
      const hotOn = hotRegen > 0 && st.t < st.hotUntil - 1e-9;
      const regenNow = agg.manaRegen + (hotOn ? hotRegen : 0);
      if (hotOn) st.hotTime = (st.hotTime || 0) + dt;
      st.mana = Math.min(agg.manaMax, st.mana + regenNow * dt);
      st.gained = (st.gained || 0) + regenNow * dt;

      // 时间轴采样
      winAcc += 0;
      if (!lite && st.t - winStart >= 1) {
        st.timeline.push(st.total);
        st.manaTimeline.push(st.mana);
        winStart = st.t;
      }

      if (st.targetHp <= 0) {
        if (!st.killTime) st.killTime = st.t;
        st.targetHp = st.targetMax;
        // 击杀：结算「击杀效果」= 击杀恢复法力（Stat35，面板「击杀恢复法力」）+ 护腿 HoT
        st.kills = (st.kills || 0) + 1;
        killEffect();
      }
    }

    const elapsed = duration;
    const dps = st.total / elapsed;
    const cycle = st.strongCasts > 1 ? (st.lastStrong - st.firstStrong) / (st.strongCasts - 1) : elapsed;
    const dmgPerCycle = st.strongCasts ? st.total / st.strongCasts : 0;

    return {
      agg, duration: elapsed, total: st.total, dps,
      dotDmg: st.dotDmg,
      // 诊断值：技能轴实际打出的易伤时间占比（0~1）。仅用于校准对敌模型的假设覆盖率，
      // 不参与伤害计算——周期侧易伤取「对敌模型覆盖率 + 奥术暴露加成」，遵守
      // "单跳禁覆盖率 / 周期用模型覆盖率"的口径。
      vulnUptimeActual: st.vulnActiveTime / elapsed,
      // 报告值取 ctx 上真正用于计算的那个（含奥术暴露的覆盖率加成），
      // 避免出现「显示 45%、实际按 80% 算」这种自带矛盾的数字
      vulnUptimeModel: ctx.vulnUptime,
      breakdown: st.byAb,
      casts: st.strongCasts,
      // S16 诊断值：本次模拟实际授予的真气层数（按「施法事件」计次，与命中目标数无关）
      chiGranted: st.chiGranted || 0,
      // P2 技能轴诊断：引导技能实际落轴的跳数（施法次数 × resolveHits）
      channelTickCount: st.channelTickCount,
      cycle,
      dmgPerCycle,
      perCyclePct: (dmgPerCycle / agg.weaponDamage) * 100,
      dpsPct: (dps / agg.weaponDamage) * 100,
      avgMana: st.manaTimeline.length ? st.manaTimeline.reduce((a, b) => a + b, 0) / st.manaTimeline.length / agg.manaMax : 1,
      manaSpent: st.spent || 0, manaGained: st.gained || 0,
      killTime: st.killTime || null,
      kills: st.kills || 0,
      // 击杀效果触发链（2026-12-29）：护肩期望触发次数 / 直接命中数 / 护腿 HoT 覆盖率（0~1）
      killProcs: st.procs || 0,
      directHits: st.hitsDirect || 0,
      hotUptime: elapsed ? (st.hotTime || 0) / elapsed : 0,
      timeline: st.timeline,
      manaTimeline: st.manaTimeline,
      events: st.events,
      // 状态变化轴（2026-12-29）：cast（slot/id/targets）· buff（src/until/mods）· buffEnd（src）
      stateTimeline: lite ? [] : st.stateTimeline,
      // 实际 buff 生效占比（按 buff 源：Σ该源生效段时长 / 总时长 = 平均同时生效实例数；可 >1 表示平均叠加层数）
      buffUptime: (() => {
        const o = {};
        for (const sp of st.buffSpans) {
          const from = Math.max(0, sp.from), to = Math.min(elapsed, sp.until);
          if (to > from) o[sp.src] = (o[sp.src] || 0) + (to - from);
        }
        for (const k in o) o[k] = o[k] / elapsed;
        return o;
      })(),
      // 实际生效的「值×时长 / 总时长」（如 cc=3.4 表示平均 +3.4 暴击率）
      buffAvg: (() => {
        const o = {};
        for (const k in st.buffAcc) o[k] = st.buffAcc[k] / elapsed;
        return o;
      })(),
      // 几何门控：需要目标但射程内无敌人而被拒的尝试次数（按技能 id）
      noTarget: st.noTarget,
      // 本次模拟的距离输入（active=false 表示未启用几何，走旧的 enemy.count 口径）
      sim: { active: simDist != null, dist: simDist, enemySize: simEnemyR, playerSize: simPlayerR },
      basicInterval: 1 / ((1 + agg.as / 100) * agg.gear.speed),
      targetMax: enemy.hp,
      minion: agg.minion || null,
      electroStacks: ctx.electroStacks,
      paragon: agg.paragon || null,
      // 主技能单跳的乘区明细，供"乘区验算"面板使用
      zones: strong ? hitZones(agg, strong, ctx) : (basic ? hitZones(agg, basic, ctx) : null)
    };
  }

  /* 技能查找：允许留空。id 为空/null/'none' 时返回 null（该槽不装备）。
     不再强制回退到 c[key][0]——用户可选择不带技能以提高周期伤害
     （典型：冰法 6 件套后只带冰普攻，强攻/特殊技能全空）。 */
  function findAb(c, id, key) {
    if (id === null || id === undefined || id === '' || id === 'none') return null;
    // 纯查找：不再写回 a.hits / a._prep。引导段数由 resolveHits 按需推导，
    // 避免污染共享 data 对象导致 --hit 冷启动与 simulate 预热后口径不一致。
    return (c[key] || []).find(x => x.id === id) || null;
  }

  /* 单发期望倍率（面板条件下，不含循环） */
  function perHitTable(cfg) {
    const c = CLASSES[cfg.classKey];
    const agg = aggregate(cfg);
    const enemy = cfg.enemy;
    const ctx = {
      elite: !!enemy.elite, armor: enemy.armor || 0, mr: enemy.mr || 0,
      enemyLevel: 70, attackerLevel: MED.playerLevel || 70, critDR: enemy.critDR || 0,
      healthyUptime: enemy.healthyUptime || 0, injuredUptime: enemy.injuredUptime || 0,
      slowedUptime: enemy.slowedUptime || 0, immobilizedUptime: enemy.immobilizedUptime || 0,
      distant: typeof enemy.distant === 'number' ? enemy.distant : (enemy.distant ? 1 : 0),
      vulnUptime: Math.min(1, (cfg.vulnUptime || 0) + (agg.vulnBonus || 0)),
      count: enemy.count || 1,
      electroStacks: cfg.electroStacks != null ? cfg.electroStacks : (agg.flags.static ? 6 : 0),
      electroPerStack: cfg.electroPerStack,
      takenMode: cfg.takenMode, // B4
      brittleStacks: cfg.brittleStacks != null ? cfg.brittleStacks : 0,
      brittleZone: cfg.brittleZone || 'crit',
      bleeding: true, poisoned: true, burning: true
    };
    return [...c.basics, ...c.strongs, ...c.specials].map(ab => {
      const d = hitDamage(agg, ab, ctx);
      const one = d / resolveHits(ab);
      return {
        id: ab.id, name: ab.name, type: ab.type || (c.basics.includes(ab) ? 'basic' : c.strongs.includes(ab) ? 'strong' : 'special'),
        dmg: d, pct: (one / agg.weaponDamage) * 100, ele: ab.ele,
        mana: ab.mana || 0, cd: ab.cd || 0
      };
    });
  }

  /* 单跳口径（「这一发打多少」）——全站唯一落点。
     规则（用户 2026-11-30 拍板）：对敌状态与暴击一律取命中瞬间的 0/1，禁止摊任何覆盖率；
     状态由调用方逐个确认后传入，缺省 = 全开（上限参照，不是实战值）。
     web 页与桌面端都调这里，不要在 UI 层各写一份。 */
  function _singlePrepare(cfg, opts) {
    const o = opts || {};
    if (!cfg || !cfg.classKey) throw new Error('singleShot: 缺少 classKey');
    if (!CLASSES[cfg.classKey]) throw new Error('singleShot: 未知职业 ' + cfg.classKey);

    // 只读入参：一律深拷贝后再改（simulate/aggregate 不得写回，见项目手册 01/03 红线）
    const sc = JSON.parse(JSON.stringify(cfg));
    /* 单跳的「动态量」一律按命中瞬间的具体值直接代入（用户 2026-12-30 口径）：
       静电层数 stacks / 蓝量充盈 manaFill / 清算层数 reckoningStacks / 脆裂层数 brittleStacks /
       光环 aura / 奥术动能 momentum / 战饮 potionBuff。引擎不做任何推算（不按暴击率、时间、
       命中频率估算层数），也不乘覆盖率；缺省沿用各自的「上限参照」语义。 */
    const dynNum = (k, lo, hi) => {
      const v = o[k];
      if (v == null || v === '') return null;
      const n = Number(v);
      return isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null;
    };
    const flagIn = v => (v === 1 || v === true || v === '1') ? 1 : 0;
    const rawIn = dynNum('stacks', 0, MED.status.electrostatic.max);
    if (rawIn != null) sc.electroStacks = rawIn;   // 必须在 aggregate 之前，与 web 页一致
    const raw = rawIn;                             // 缺省由下面的 static 规则给 6/0（上限参照）
    const fillIn = dynNum('manaFill', 0, 1);
    if (fillIn != null) sc.manaFill = fillIn;      // 充能指环：bpz += 50% × fill，进 bpy 类型伤括号（aggregate 读取）
    const reckIn = dynNum('reckoningStacks', 0, 50);
    if (reckIn != null) sc.reckoningStacks = reckIn;  // 远古·魔翼之锤：暴击叠层按 per×层数 线性加性进武器伤害层（aggregate 读取，上限 50；见 applyLegendary.fx.weaponDamageMult）
    const brittleIn = dynNum('brittleStacks', 0, MED.status.brittle.max);
    if (brittleIn != null) sc.brittleStacks = brittleIn;  // 脆裂：每层暴伤 +5%（或受伤区，看 brittleZone）
    if (o.brittleZone === 'crit' || o.brittleZone === 'taken') sc.brittleZone = o.brittleZone;
    if (o.aura != null) sc.aura = flagIn(o.aura);
    if (o.auraLevel != null && isFinite(Number(o.auraLevel))) {
      sc.auraLevel = Math.max(1, Math.min(10, Math.round(Number(o.auraLevel))));
    }
    const momentumIn = flagIn(o.momentum);   // 奥术动能 T40：放特殊技后 5s 基础攻击 +40%
    const potionIn = flagIn(o.potionBuff);   // 战饮腰带：喝药后 6s 全伤 +35%
    // 单跳不许摊覆盖率：把「对敌状态覆盖率」字段全部对齐成命中瞬间的 0/1。
    // 条件传奇（legendCondMiss）与条件词条目前只认这些 uptime 字段，
    // 不先对齐的话 aggregate 会把「这一发」按平均覆盖率打折——两条口径就混了。
    // 对齐成 0/1 后，覆盖率的乘积恰好退化成 0 或 1，与 instant 视图等价。
    const stConf = {};
    STATE_KEYS.forEach(k => {
      stConf[k] = (o.states && k in o.states) ? (o.states[k] ? 1 : 0) : 1;
    });
    if (o.critHit === 0 || o.critHit === 1) stConf.critHit = o.critHit;
    // 逐段暴击：多段/多元素技能可以分别确认每一段是否暴击；缺项 = 沿用全局判定
    const critParts = Array.isArray(o.critParts)
      ? o.critParts.map(v => (v === 0 || v === 1) ? v : null)
      : null;

    sc.enemy = sc.enemy || {};
    sc.vulnUptime = stConf.vulnerable;
    sc.enemy.healthyUptime = stConf.healthy;
    sc.enemy.injuredUptime = stConf.injured;
    sc.enemy.slowedUptime = stConf.slowed;
    sc.enemy.immobilizedUptime = stConf.immobilized;
    sc.enemy.bleedingUptime = stConf.bleeding;
    sc.enemy.poisonedUptime = stConf.poisoned;
    sc.enemy.burningUptime = stConf.burning;
    sc.enemy.distant = stConf.distant;
    // 铁面暴君之盔（S27）的档位跟这一发确认的精英状态走（见 applyLegendary 的 fx.enemyDmg）
    sc.enemy.elite = stConf.elite === 1;

    // 还有两条不是 STATE_KEYS、但同样是「覆盖率」的通道，单跳必须按 1 处理：
    //   _freezeUptime（碎冰：对冻结目标 +50% 暴率/+250% 暴伤，engine.js:479）
    //   _dodgeUptime （镜像步：闪避后物理增伤，engine.js:480）
    // 以及传奇/词条的 fx.uptime（engine.js:559，gearToMods 见 `cfg._instant`）。
    // 口径：单跳是「全开上限参照」，这一发该触发的一律算触发；用户逐项核对后再下调。
    sc._instant = true;
    sc._freezeUptime = 1;
    sc._dodgeUptime = 1;

    const agg = aggregate(sc);

    /* 上面三个 0/1 动态增益：与 simulate 的 addBuff 落进同一个乘区池，不另起乘区。 */
    if (momentumIn) agg.basic = (agg.basic || 0) + 40;   // 加算进 basic 类型池（与 Stat33 同池）
    if (potionIn) {
      (sc.legendaries || []).forEach(id => {
        const L = D.LEGENDARIES.find(x => x.id === id);
        const b = L && L.fx && L.fx.potionDamageBuff;
        if (b && (!L.cls || L.cls.indexOf(sc.classKey) >= 0)) agg.all = (agg.all || 0) + (b.all || 0);
      });
    }

    // 现场计数类特效：由用户在界面上按「这一刻」的实际情况填整数，和静电层数同一条规矩——
    // 单跳只取这一瞬的计数，不乘任何时间覆盖率；周期口径不给默认值（缺省 0 等于不生效）。
    // 无尽流之器（vessel，pathid 5141）：每层真气 DamagePerStatusStack=2.2，进平伤池。
    // 噬魂肩甲（souldevour，pathid 64198）：半径 3 内每敌 +3% 全伤（BossWeight 5，界面提示按 5 个计）。
    const chi = Math.max(0, Math.min(30, Math.round(Number(o.chi) || 0)));
    const near = Math.max(0, Math.min(10, Math.round(Number(o.near) || 0)));
    const legs = sc.legendaries || [];
    if (chi > 0 && legs.indexOf('vessel') >= 0) agg.flatDmg += 2.2 * chi;
    if (near > 0 && legs.indexOf('souldevour') >= 0) agg.all += 3 * near;

    const stacks = (raw != null && isFinite(raw)) ? raw : ((agg.flags && agg.flags.static) ? 6 : 0);

    /* 烈焰光环（S28）：单跳口径由调用方确认这一发命中瞬间光环是否在（cfg.aura）。
       暴击率 +10% 恒定；暴伤 +50% + 10%×(光环等级−1)（10 级 +140%）。等级取 cfg.auraLevel →
       skillLevels.s_aura → 10。暴击相关走 ctx.buffCc / ctx.buffCd（makeStateView / critChance / critDamage 读取）。 */
    let aura = null;
    if (sc.aura) {
      const aLv = Math.max(1, Math.min(10, Math.round(Number(sc.auraLevel != null ? sc.auraLevel : (((sc.skillLevels || {}).s_aura) != null ? sc.skillLevels.s_aura : 10)))));
      aura = { cc: 10, cd: 50 + 10 * (aLv - 1), lv: aLv };
    }

    const enemy = sc.enemy || {};
    const ctx = {
      armor: enemy.armor || 0, mr: enemy.mr || 0,
      enemyLevel: 70, attackerLevel: MED.playerLevel || 70, critDR: (enemy.critDR || 0),
      count: enemy.count || 1, takenMode: sc.takenMode,
      electroStacks: stacks,
      brittleStacks: sc.brittleStacks || 0,
      brittleZone: sc.brittleZone || 'crit'
    };
    if (aura) { ctx.buffCc = aura.cc; ctx.buffCd = aura.cd; }
    if (critParts) ctx.critParts = critParts;

    ctx._state = makeStateView(ctx, {
      mode: 'instant', states: stConf, confirmed: true,
      staticFlag: !!(agg.flags && agg.flags.static)
    });
    if (agg.flags && agg.flags.dualHealthyInjured) {
      // 薛定谔之戒（S30）：攻击始终同时视为健康与受伤目标
      ctx._state.healthy = 1;
      ctx._state.injured = 1;
    }
    const allOn = STATE_KEYS.every(k => stConf[k] === 1);
    const critUnset = !(o.critHit === 0 || o.critHit === 1);
    const partsAllSet = critParts != null && critParts.every(v => v === 0 || v === 1);
    return {
      agg: agg, ctx: ctx, stacks: stacks, states: stConf, aura: aura,
      critHit: critUnset ? null : o.critHit,
      critParts: critParts,
      chi: chi, near: near,
      manaFill: sc.manaFill != null ? Number(sc.manaFill) : 1,
      reckoningStacks: agg._reckoning ? agg._reckoning.stacks : 0,
      brittleStacks: sc.brittleStacks || 0,
      brittleZone: sc.brittleZone || 'crit',
      momentum: momentumIn, potionBuff: potionIn,
      untouched: allOn && critUnset && !partsAllSet,
      statesOn: STATE_KEYS.filter(k => stConf[k] === 1)
    };
  }

  function _singleFind(cls, skillId) {
    for (const g of ['basics', 'strongs', 'specials']) {
      const hit = (cls[g] || []).find(x => x.id === skillId);
      if (hit) return hit;
    }
    return null;
  }

  /* 这一发附带的持续伤害（只算「本次施放会挂上的那段 DoT 全部跳完」的总量）。
     单独返回、不并入 hz.total：飘字是一跳一跳出来的，把 6 秒的血全塞进「这一发」
     会让人以为一次打出那么多。界面必须分开显示。 */
  /* 「这一次触发了什么」统一通道。
     概率型（暴击后 60% 点燃）、资源型（真气层数）、近敌型（半径内敌人数）都从这里出，
     免得每件传奇各自长一套 UI。三条铁律：
       1) 概率在单跳里取 0/1，由用户在界面上确认，绝不乘覆盖率；
       2) 触发产生的是「这一发之外的额外伤害」，与技能自带 DoT 分开报，不并入 hz.total；
       3) 只有真的穿了那件装备、且技能对得上，才出现在候选里（否则不显示，避免噪音）。 */
  const detonateAbility = prep => {
    const src = (prep && prep.ab) || null;
    const a = { id: 't_detonate', name: '爆燃', ele: 'fire', pct: 900, tags: [] };
    if (src) { a.type = src.type; a.critRef = src; }
    return a;
  };
  const TRIGGERS = {
    // 真源：AbilityData 的 WarriorFlameStrikeGroundFire（pathid 5263）→ SpawnGroundZoneEffect
    //   TriggerCount 3 / TriggerInterval 1 / Lifetime 3 → OnHitEffects 指向 DamageEffect
    //   { DamageType 1(火), CanCrit false, BaseDamage 0, SourceHitFraction 0.75 }
    // 即「每 1 秒取源命中的 75%」，与官方文案「每秒造成该次暴击伤害的 75%」一致。
    cinderheart: {
      kind: 'legendary',
      name: '烬心束带 · 烈焰斩地火',
      leg: 'cinderheart', skill: 'w_flame', needs: 'crit',
      why: '烈焰斩暴击时点燃地面（1.2.0：60% 几率），3 秒内每秒造成该次暴击伤害的 75%',
      dur: 3, ticks: 3, ele: 'fire',
      total: hz => hz.total * 0.75 * 3
    },
    /* 爆燃（SorcererTalent15，Capstone60）：改变伤害结构的**天赋**触发通道。
       真源：TalentEffect_OnKillTriggerEffect 66505，Source=1(AbilityHit，不是击杀；
       类名/内部名 "Burning Enemy Kill Explode" 是历史命名)，RequiredVictimStatus 66328 Burn，
       Chance 0.35，Radius 2.5，TriggeredEffects 一个 DamageEffect：
       AttackScaling 9.0 + 0.1/级、DamageType 1 火、CanCrit true、IsDirect true。
       触发伤害是独立实例：不吃技能专属/条件乘子，暴击按期望（几率本身不折算）。
       2026-12-30 读数额外实测：爆燃吃「强击」类型伤（×2.52），且暴击与主命中同源
       （吃 cdLightning 96 + cdAbility[源技能] 150 + 光环暴伤）→ 用源技能 type 与 critRef。 */
    detonate: {
      kind: 'talent', flag: 'detonate',
      name: '爆燃 · 烈焰爆炸',
      pct: 900, radius: 2.5, canCrit: true,
      needs: 'status', status: 'burning', chance: 0.35,
      /* 独立伤害实例：不吃技能专属/条件乘子；类型伤与暴击按源技能上下文结算（detonateAbility 的 type/critRef）。 */
      independent: true, inherits: ['type', 'crit'],
      why: '技能命中处于灼烧状态的敌人时 35% 引发烈焰爆炸：半径 2.5 内 900% 武器伤害（火，可暴击）',
      dur: 0, ticks: 1, ele: 'fire',
      total: (hz, prep) => hitZones(prep.agg, detonateAbility(prep), prep.ctx).perHit,
      /* 单发详情要展示这一发的乘区链：与 total 走同一次 hitZones，只多取自己的 zones。 */
      zones: (hz, prep) => hitZones(prep.agg, detonateAbility(prep), prep.ctx).zones
    }
  };


  /* 结构型天赋的触发候选：事实来自 data.js 的 TALENT_STRUCT（truth/talent-structure.json 投影），
     不在这里写死数值或概率。只有点出该节点、且技能/状态对得上才出现（同 TRIGGERS 三条铁律）。 */
  function _findSkillById(id) {
    for (const k in CLASSES) { const ab = _singleFind(CLASSES[k], id); if (ab) return ab; }
    return null;
  }

  function _structTriggers(ab, hz, prep, opts) {
    const out = [];
    const ST = D.TALENT_STRUCT || {};
    const want = (opts && opts.triggers) || {};
    const flags = (prep.agg && prep.agg.flags) || {};
    const push = (id, name, why, ele, condOk, condReason, total) => {
      const fired = want[id] === 1 && condOk;
      out.push({ id: id, name: name, why: why, kind: 'talent', active: fired,
        reason: fired ? '' : (condReason || '你还没确认这一次触发了'),
        dur: 0, ticks: 1, ele: ele, total: fired ? total() : 0 });
    };
    const st = ST.double_tap;
    if (st && flags.double_tap) {
      const ok = ab.type === 'basic';
      push('double_tap', st.name + ' · 再施放一次',
        '基础攻击命中后 ' + Math.round(st.chance * 100) + '% 几率立刻再打一次（同倍率、独立掷骰与暴击）',
        ab.ele, ok, ok ? '' : '只有基础攻击能触发', () => hz.perHit);
    }
    const th = ST.thundering;
    if (th && flags.thundering) {
      const stk = (prep.ctx && prep.ctx.electroStacks) || 0;
      const hasStk = stk >= (th.stacks || 1);
      const critOk = !th.critsOnly || prep.critHit === 1;
      const shf = (th.parts && th.parts[0] && th.parts[0].shf) || 0;
      const ok = hasStk && critOk;
      push('thundering', th.name + ' · 静电转闪电',
        '暴击时 ' + Math.round(th.chance * 100) + '% 消耗 ' + (th.stacksConsumed || 1) + ' 层静电，造成该次命中伤害 ×' + shf + ' 的闪电伤害（本身不可暴击）',
        'lightning', ok,
        !hasStk ? '静电层数不足（至少要 ' + (th.stacks || 1) + ' 层）' : (!critOk ? '这次没有暴击，触发不了' : ''),
        () => hz.perHit * shf);
    }
    const sc = ST.storm_conduit;
    if (sc && flags.storm_conduit) {
      const ok = (sc.abilities || []).indexOf(ab.id) >= 0;
      const trig = _findSkillById(sc.triggerSkill);
      const why = '电击/烈焰雷电命中时 ' + Math.round(sc.chance * 100) + '% 触发一次闪电风暴（' + (trig ? trig.name : sc.triggerSkill) + '，独立结算）';
      push('storm_conduit', sc.name + ' · 闪电风暴', why, trig ? trig.ele : 'lightning', ok,
        ok ? '' : '只有电击/烈焰雷电能触发', () => (trig ? hitZones(prep.agg, trig, prep.ctx).perHit : 0));
    }
    const ct = ST.counter;
    if (ct && flags.counter) {
      const p = (ct.parts && ct.parts[0]) || { pct: 0, ele: 'physical' };
      const abC = { id: 't_counter', name: ct.name, ele: p.ele, pct: p.pct, tags: [] };
      push('counter', ct.name + ' · 反击',
        '每受击 ' + ct.hitInterval + ' 次反击一次 ' + p.pct + '% ' + p.ele + ' 伤害（半径 2，可暴击）',
        p.ele, true, '', () => hitZones(prep.agg, abC, prep.ctx).perHit);
    }
    return out;
  }

  function _singleTriggers(cfg, ab, hz, prep, opts) {
    const out = [];
    const want = (opts && opts.triggers) || {};
    const legs = (cfg && Array.isArray(cfg.legendaries)) ? cfg.legendaries : [];
    const flags = (prep.agg && prep.agg.flags) || {};
    for (const id in TRIGGERS) {
      const t = TRIGGERS[id];
      /* 候选来源：装备（必须真穿了、技能对得上）或天赋（点出该节点即可，不绑技能） */
      if (t.kind === 'talent') {
        if (!flags[t.flag]) continue;
      } else {
        if (legs.indexOf(t.leg) < 0) continue;
        if (ab.id !== t.skill) continue;
      }
      let condOk = true;
      let condReason = '';
      if (t.needs === 'crit') {
        condOk = prep.critHit === 1;
        condReason = prep.critHit == null ? '这次暴击与否还没确认' : (!condOk ? '这次没有暴击，触发不了' : '');
      } else if (t.needs === 'status') {
        condOk = stateWeight(t.status, prep.ctx) === 1;
        condReason = condOk ? '' : '目标没有「' + (t.status === 'burning' ? '灼烧' : t.status) + '」状态，触发不了';
      }
      const fired = want[id] === 1 && condOk;
      const row = {
        id: id, name: t.name, why: t.why, kind: t.kind || 'legendary',
        active: fired,
        reason: fired ? '' : (condReason || '你还没确认这一次触发了'),
        dur: t.dur, ticks: t.ticks, ele: t.ele,
        ...(t.pct != null ? { pct: t.pct } : {}),
        ...(t.chance != null ? { chance: t.chance } : {}),
        ...(t.radius != null ? { radius: t.radius } : {}),
        ...(t.status != null ? { status: t.status } : {}),
        ...(t.canCrit != null ? { canCrit: t.canCrit } : {}),
        ...(t.independent ? { independent: true } : {}),
        ...(Array.isArray(t.inherits) ? { inherits: t.inherits.slice() } : {}),
        total: fired ? t.total(hz, Object.assign({}, prep, { ab: ab })) : 0
      };
      if (fired && typeof t.zones === 'function') {
        try { row.zones = t.zones(hz, Object.assign({}, prep, { ab: ab })); } catch (_) { /* 分项只用于展示，失败不影响数值 */ }
      }
      out.push(row);
    }
    // 结构型天赋（多打一次/按状态引爆/受击反击）与装备触发同一条通道，界面不需要区分来源
    return out.concat(_structTriggers(ab, hz, prep, opts));
  }

  function _singleDot(agg, ab, ctx) {
    const d = ab.dot;
    if (!d) return null;
    const dps = dotTick(agg, { pct: d.pct, dur: d.dur, ele: d.ele, canCrit: d.canCrit, stacks: d.stacks || 1, src: ab.id }, ctx);
    return {
      pct: d.pct, dur: d.dur, ele: d.ele, canCrit: !!d.canCrit, stacks: d.stacks || 1,
      dps: dps, total: dps * d.dur,
      ticks: Math.max(1, Math.round(d.dur / (d.tick || 1)))
    };
  }

  function singleShot(cfg, skillId, opts) {
    const o = opts || {};
    const prep = _singlePrepare(cfg, o);
    const c = CLASSES[cfg.classKey];
    let ab = _singleFind(c, skillId);
    if (!ab) { for (const k in CLASSES) { ab = _singleFind(CLASSES[k], skillId); if (ab) break; } }
    if (!ab) throw new Error('singleShot: 未知技能 ' + skillId);
    const hz = hitZones(prep.agg, ab, prep.ctx, null, o.castIndex);
    return Object.assign({
      ab: ab, hz: hz,
      dot: _singleDot(prep.agg, ab, prep.ctx),
      triggers: _singleTriggers(cfg, ab, hz, prep, o)
    }, prep);
  }

  /* 单跳「这一位值多少」：把当前 10 位对敌状态里的某一位翻成相反值，
     用 singleShot().hz.total 的比值回答「勾上它值多少」。
     其余 9 位、暴击判定、静电层数、真气/近敌、技能、装备全部取当前值，只翻这一位；
     不乘任何覆盖率、不走系数表（单跳红线，AGENTS.md §五）。
     这是 web 徽标与桌面徽标的唯一实现：界面不许自己拼 mask、自己相除（AGENTS.md §六.2）。
     纯函数、无缓存：缓存是 UI 事务，引擎保持可重复调用。 */
  function singleShotStateCosts(cfg, skillId, opts) {
    const o = opts || {};
    const given = o.states || {};
    const keys = STATE_KEYS;
    /* 缺省与 _singlePrepare 同口径：没给的位按「成立」算，所以只有显式 0/false 才是关 */
    const on = {};
    keys.forEach(k => { on[k] = (k in given) ? !!given[k] : true; });

    let baseMask = 0;
    keys.forEach((k, i) => { if (on[k]) baseMask |= 1 << i; });

    const totalOf = mask => {
      const states = {};
      keys.forEach((k, i) => { states[k] = ((mask >>> i) & 1) ? 1 : 0; });
      return singleShot(cfg, skillId, {
        states: states, critHit: o.critHit, stacks: o.stacks, chi: o.chi, near: o.near,
        manaFill: o.manaFill, reckoningStacks: o.reckoningStacks,
        brittleStacks: o.brittleStacks, brittleZone: o.brittleZone,
        aura: o.aura, auraLevel: o.auraLevel, momentum: o.momentum, potionBuff: o.potionBuff
      }).hz.total;
    };

    let baseTotal;
    try {
      baseTotal = totalOf(baseMask);
    } catch (e) {
      /* 不抛裸 Error 给 UI：算不出就整表返回可展示的原因（DESIGN §2.4） */
      const dead = {};
      keys.forEach(k => { dead[k] = { pct: null, before: null, after: null, on: on[k] }; });
      return {
        ok: false, reason: 'engine-error', message: String((e && e.message) || e),
        skillId: skillId, states: on, base: null, costs: dead
      };
    }

    const costs = {};
    const seen = {};   /* 同一个 mask 只算一次：全开或全关时 20 次会塌成 11 个 mask */
    const cached = mask => {
      if (!(mask in seen)) seen[mask] = totalOf(mask);
      return seen[mask];
    };
    seen[baseMask] = baseTotal;   /* 基准那一发就是主计算同口径，不必再算一遍 */
    keys.forEach((k, i) => {
      const bit = 1 << i;
      const before = cached(baseMask & ~bit);
      const after = cached((baseMask & ~bit) | bit);
      costs[k] = {
        pct: before > 0 ? (after / before - 1) * 100 : null,
        before: before, after: after, on: on[k]
      };
    });
    return { ok: true, skillId: skillId, states: on, base: baseTotal, costs: costs };
  }

  /* 同一套状态口径跑遍该职业全部技能（「全技能单发」表用；只做一次 aggregate） */
  function singleShotAll(cfg, opts) {
    const o = opts || {};
    const prep = _singlePrepare(cfg, o);
    const c = CLASSES[cfg.classKey];
    const rows = [];
    ['basics', 'strongs', 'specials'].forEach(g => {
      (c[g] || []).forEach(ab => {
        const hz = hitZones(prep.agg, ab, prep.ctx);
        const dt = _singleDot(prep.agg, ab, prep.ctx);
        const tg = _singleTriggers(cfg, ab, hz, prep, o).filter(x => x.active);
        rows.push({
          id: ab.id, name: ab.name, group: g, type: ab.type || g.slice(0, -1),
          ele: ab.ele, mana: ab.mana || 0, cd: ab.cd || 0,
          total: hz.total, hits: hz.hits, perHit: hz.perHit,
          dot: dt ? dt.total : 0, dotDur: dt ? dt.dur : 0,
          trigger: tg.reduce((a, x) => a + x.total, 0),
          pct: (hz.parts && hz.parts.length) ? hz.parts[0].pct : 0,
          instances: (hz.parts || []).length,
          parts: (hz.parts || []).map(p => ({ ele: p.ele, pct: p.pct, value: p.value, crit: p.crit }))
        });
      });
    });
    return {
      agg: prep.agg, rows: rows, stacks: prep.stacks, states: prep.states,
      critHit: prep.critHit, untouched: prep.untouched, statesOn: prep.statesOn,
      weaponDamage: prep.agg.weaponDamage
    };
  }

  /* 单跳技能清单（桌面端下拉用，按职业分组） */
  function skillList(classKey) {
    const c = CLASSES[classKey];
    if (!c) return [];
    const out = [];
    [['basics', '普通攻击'], ['strongs', '强力攻击'], ['specials', '特殊技能']].forEach(([g, label]) => {
      (c[g] || []).forEach(a => out.push({
        id: a.id, name: a.name, group: g, groupLabel: label,
        ele: a.ele, type: a.type || g.slice(0, -1), mana: a.mana || 0, cd: a.cd || 0,
        /* 施放次序型技能（真源 EveryNthCastEffect）：每第 N 次施放替换成强化形态。
           只给界面「要不要显示第几次施放」用，倍率仍在 data.js 的 cycle.parts 里。 */
        cycleEvery: a.cycle && a.cycle.every ? a.cycle.every : null
      }));
    });
    return out;
  }

  /* 黑雾（Black Mist）基底：护腿/肩甲/披风 三格可在工坊重铸任意词条 */
  // 黑雾可重铸基底：护腿、肩甲（披风虽也是黑雾基底，但无属性）
  const FLEX_SLOTS = ['pants', 'shoulder'];

  /* 词条收益排行 */
  function rankAffixes(cfg, opts) {
    opts = opts || {};
    const dur = opts.duration || 40;
    const simOpts = { duration: dur, lite: opts.lite !== false };
    const base = simulate(cfg, simOpts);
    const c = CLASSES[cfg.classKey];
    const list = [];
    const slotMap = cfg.slot || null;
    const flex = !!(slotMap && FLEX_SLOTS.includes(slotMap));
    const add = (key, name, apply) => {
      const clone = JSON.parse(JSON.stringify(cfg));
      apply(clone);
      const r = simulate(clone, simOpts);
      list.push({ key, name, delta: (r.dps / base.dps - 1) * 100, dps: r.dps });
    };
    for (const group in D.AFFIXES) {
      for (const key in D.AFFIXES[group]) {
        const a = D.AFFIXES[group][key];
        if (a.class && !a.class.includes(cfg.classKey)) continue;
        if (a.ele && a.ele !== cfg.element) continue;
        if (!flex && a.slots !== 'all' && slotMap && !a.slots.includes(slotMap)) continue;
        if (key === 'maxHealth') continue;
        add(key, a.name, cl => {
          if (a.flat) cl.gear.flat += a.v;
          else if (key === 'manaMax') cl.gear.manaMax += a.v;
          else if (key === 'cdr') cl.gear.cdr = (cl.gear.cdr || 0) + a.v;
          else if (key === 'costRed') cl.gear.costRed += a.v;
          else if (key === 'cc') cl.gear.cc += a.v;
          else if (key === 'cd') cl.gear.cd += a.v;
          else if (key === 'as') cl.gear.as += a.v;
          else if (key === 'all') cl.gear.all += a.v;
          else if (key === 'dot') cl.gear.dot = (cl.gear.dot || 0) + a.v;
          else if (a.type) { cl.gear.typeExtra = Object.assign({}, cl.gear.typeExtra, { [a.type]: a.v }); }
          else if (a.vs === 'elite') cl.gear.vsElite += a.v;
          else if (a.vs === 'vulnerable') cl.gear.vsVuln += a.v;
          else if (a.vs) { cl.gear.vsExtra = Object.assign({}, cl.gear.vsExtra, { [a.vs]: a.v }); }
          else if (a.ele) cl.gear.ele += a.v;
          else if (['str', 'dex', 'int'].includes(key)) cl.gear.main += a.v;
        });
      }
    }
    list.sort((a, b) => b.delta - a.delta);
    return { base, list };
  }

  /* 天赋自动规划：贪心 + 单点交换精修（专精行互斥，门槛按累计点数解锁） */
  function autoTalents(cfg, points) {
    points = points || 70;
    const c = CLASSES[cfg.classKey];
    const simOpts = { duration: 32, lite: true };
    const score = t => simulate(Object.assign({}, cfg, { talents: t }), simOpts).dps;

    const rows = c.talents;
    const isCap = row => [10, 30, 60].includes(row.at);
    const capPick = {};                     // 行号 → 已投的专精 id
    rows.forEach((row, i) => { if (isCap(row)) capPick[i] = null; });

    const ranks = {};
    let cur = score({});
    for (let p = 0; p < points; p++) {
      const total = Object.values(ranks).reduce((a, b) => a + b, 0);
      let best = null;
      rows.forEach((row, i) => {
        if (total < row.at) return;
        row.items.forEach(tal => {
          const r = ranks[tal.id] || 0;
          if (r >= tal.max) return;
          if (capPick[i] != null && capPick[i] !== tal.id) return;   // 专精互斥
          const d = score(Object.assign({}, ranks, { [tal.id]: r + 1 }));
          if (!best || d > best.dps) best = { id: tal.id, dps: d, row: i };
        });
      });
      if (!best) break;
      ranks[best.id] = (ranks[best.id] || 0) + 1;
      if (capPick[best.row] === null) capPick[best.row] = best.id;
      cur = best.dps;
    }

    // 单点交换：从已投的点挪 1 点到别处，能涨就换（上限 900 次试算）
    const cand = [];
    rows.forEach((row, i) => row.items.forEach(t => cand.push({ t, i })));
    let budget = 900, bestDps = cur, bestR = ranks;
    for (let pass = 0; pass < 3 && budget > 0; pass++) {
      let improved = false;
      const owned = Object.keys(bestR).filter(k => bestR[k] > 0);
      for (const a of owned) {
        if (budget <= 0) break;
        for (const { t, i } of cand) {
          if (budget <= 0) break;
          if (t.id === a) continue;
          const rb = bestR[t.id] || 0;
          if (rb >= t.max) continue;
          if (capPick[i] != null && capPick[i] !== t.id) continue;
          const trial = Object.assign({}, bestR, { [a]: bestR[a] - 1, [t.id]: rb + 1 });
          if (trial[a] <= 0) delete trial[a];
          budget--;
          const d = score(trial);
          if (d > bestDps * 1.0004) {
            if (!trial[a]) {
              const ar = rows.findIndex(r => r.items.some(x => x.id === a));
              if (ar >= 0 && capPick[ar] === a) capPick[ar] = null;
            }
            bestR = trial; bestDps = d; improved = true;
          }
        }
      }
      if (!improved) break;
    }
    return bestR;
  }

  /* 宝石最优镶嵌求解：逐孔贪心，候选 = 空 + 6 家族 × 1..maxGrade。
     评分 = 当前引擎 lite simulate DPS；元素伤只被同元素技能吃，故贪心会自然
     选主技能元素的最高品级；护甲槽按职业主属性/CDR 择优；饰品槽不进 DPS 保持空。
     opts: { maxGrade=7, slots=[1,3,4,7,8], duration=20, onlyDps=true }
     返回 { gems, baseDps, bestDps, delta, pct, detail:[{slot,idx,fam,lv,label,gain}] } */
  function solveGems(cfg, opts) {
    const G = D.GEMS;
    const o = opts || {};
    if (!G) return { gems: {}, baseDps: 0, bestDps: 0, delta: 0, pct: 0, detail: [] };
    const maxGrade = Math.max(1, Math.min(G.GRADES.length, o.maxGrade || G.GRADES.length));
    // 目标件：新模型按 gearBuild 里实际穿着、且有孔的件逐件求解（键 = 件 key，两枚戒指互不共享）；
    // 旧调用（无 gearBuild）仍按数字槽位。
    const targets = [];
    if (cfg.gearBuild && Array.isArray(cfg.gearBuild.slots) && cfg.gearBuild.slots.length) {
      cfg.gearBuild.slots.forEach(it => {
        if (!it || it.none || it.unequipped || it.slot == null) return;
        const cap = itemSockets(it, G);
        if (!(cap > 0)) return;
        const key = it.key || String(it.slot);
        if (Array.isArray(o.slots) && o.slots.indexOf(key) < 0 && o.slots.indexOf(+it.slot) < 0) return;
        targets.push({ key, slot: +it.slot, cap });
      });
    } else {
      (o.slots || [1, 3, 4, 7, 8]).forEach(s => {
        const cap = G.SLOT_CAP[s] || 0;
        if (cap > 0) targets.push({ key: String(s), slot: +s, cap });
      });
    }
    const dur = o.duration || 20;
    const gems = {};
    const score = () => { try { return simulate(Object.assign({}, cfg, { gems }), { duration: dur, lite: true }).dps; } catch (e) { return 0; } };
    let prev = score();
    const baseDps = prev;
    const detail = [];
    const famKeys = Object.keys(G.FAMILIES);
    for (const t of targets) {
      const cap = t.cap;
      const type = G.SLOT_TYPE[t.slot];
      const arr = [];
      gems[t.key] = arr;
      for (let idx = 0; idx < cap; idx++) {
        let best = null, bestDps = prev, bestLabel = '空';
        // 候选：先空，再全家族×品级；饰品槽不进 DPS，直接跳过（保持空）
        const cand = [{ fam: null, lv: 0 }];
        if (type !== 'accessory') {
          for (const fk of famKeys) for (let lv = 1; lv <= maxGrade; lv++) cand.push({ fam: fk, lv });
        }
        for (const c of cand) {
          const trial = arr.slice();
          trial[idx] = c.fam ? { fam: c.fam, lv: c.lv } : null;
          const saved = gems[t.key];
          gems[t.key] = trial;
          const d = score();
          gems[t.key] = saved;
          if (d > bestDps * 1.0002) {
            bestDps = d; best = c.fam ? { fam: c.fam, lv: c.lv } : null;
            bestLabel = c.fam ? (G.name(c.fam, c.lv)) : '空';
          }
        }
        arr[idx] = best;
        const gain = bestDps - prev;
        if (gain > 0) detail.push({ key: t.key, slot: t.slot, idx, fam: best.fam, lv: best.lv, label: bestLabel, gain, gainPct: gain / prev * 100 });
        prev = bestDps;
      }
    }
    const bestDps = prev;
    return {
      gems, baseDps, bestDps, delta: bestDps - baseDps,
      pct: baseDps ? (bestDps - baseDps) / baseDps * 100 : 0,
      detail
    };
  }

  return { GEAR_PRESETS, BASE_GEAR, FLEX_SLOTS, MECHANICS: MED, STATE_KEYS, makeStateView, aggregate, simulate, perHitTable, singleShot, singleShotAll, singleShotStateCosts, triggerChains, skillList, rankAffixes, autoTalents, solveGems, hitDamage, hitZones, zoneSet, takenMultiplier, findAb, dotTick, deriveLegendaries, gearIssues };
})();
