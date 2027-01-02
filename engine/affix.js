/* ==========================================================================
   装备数值模块 · 物品等级（装分）× 稀有度 -> 基础数值 / 独立掷骰词条 / 孔位 / 职业池 / 神圣固定表
   数据依据：反汇编 + 实测（truth/itemization.json、truth/rarity.json 为唯一可写定义）
   真源：
     - truth/itemization.json  → tools/build-itemization.mjs → data.js 的 ITEMIZATION 投影
     - truth/rarity.json       → tools/build-rarity.mjs     → data.js 的 RARITY 投影
   本文件不再手写基础表、词条系数、部位池、孔位上限或神圣固定数值；全部从投影派生。
   口径说明：affixValue 返回「游戏显示单位」——百分比类词条 ×100（如暴伤 67.2 而非 0.672）。
     满掷 roll=1.15，普通随机范围 0.85–1.15（每条独立）。远古传奇/黑雾只把掷骰固定为满值。
   兼容：浏览器 window.AffixMath / Node vm globalThis.AffixMath。
   ========================================================================== */

const DATA_SRC = (typeof window !== 'undefined' ? window : globalThis).DESKRAWL_DATA;
const RARITY_SRC = DATA_SRC.RARITY;
const ITEMIZATION_SRC = DATA_SRC.ITEMIZATION;
const RARITY_ALIASES = RARITY_SRC.aliases;
function normalizeRarity(rarity) {
  if (rarity == null) return rarity;
  const k = String(rarity);
  return RARITY_ALIASES[k] || k;
}
const RARITY_BONUS = (function () {
  const out = {};
  RARITY_SRC.equipment.order.forEach(k => { out[k] = RARITY_SRC.equipment.tiers[k].bonus; });
  out.ancient = out.ancientLegendary;   // 旧 cfg 的 'ancient' 别名，affixValue 仍可直调
  return out;
})();
const RARITY_MODEL = RARITY_SRC.equipment.tiers;
const MAX_ROLL = RARITY_SRC.maxRoll;

/* 12 部位真源顺序：戒指两枚用同一 affix slot 7，披风 slot 11 无词条。
   key 用于界面区分两枚戒指。 */
const SLOT_ORDER_FULL = [
  { key: 'weapon', slot: 1, name: '武器' }, { key: 'helm', slot: 2, name: '头盔' },
  { key: 'shoulder', slot: 10, name: '肩甲' }, { key: 'chest', slot: 3, name: '胸甲' },
  { key: 'gloves', slot: 9, name: '手套' }, { key: 'belt', slot: 6, name: '腰带' },
  { key: 'pants', slot: 4, name: '护腿' }, { key: 'boots', slot: 5, name: '靴子' },
  { key: 'neck', slot: 8, name: '项链' }, { key: 'ring1', slot: 7, name: '戒指 ①' },
  { key: 'ring2', slot: 7, name: '戒指 ②' }, { key: 'back', slot: 11, name: '披风' }
];

const ITEM_ILVL = ITEMIZATION_SRC.itemLevel;
const ITEM_BASE = ITEMIZATION_SRC.base;
const ITEM_AFFIX = ITEMIZATION_SRC.affix;
const ITEM_SOCKETS = ITEMIZATION_SRC.sockets;
const ITEM_DIVINE = ITEMIZATION_SRC.divine;
const ITEM_ROLL = ITEMIZATION_SRC.roll;

/* 部位自带基础数值键：武器 伤害/速度；防具 护甲；其余部位无基础数值。 */
const BASE_SLOTS = {};
ITEM_BASE.weapon.slots.forEach(s => { BASE_SLOTS[s] = ['damage', 'speed']; });
ITEM_BASE.armor.slots.forEach(s => { BASE_SLOTS[s] = ['armor']; });
const BASE_LABEL = { damage: '武器伤害', speed: '武器速度', armor: '护甲' };

const PER_LEVEL = ITEM_AFFIX.perLevel;
const PERCENT_STATS = new Set(ITEM_AFFIX.percentStats);
const CLASS_EXCLUDE = ITEM_AFFIX.classExclude;

const SLOT_DISPLAY_NAMES = { 1: '武器', 2: '头盔', 3: '胸甲', 4: '护腿', 5: '靴子', 6: '腰带', 7: '戒指', 8: '项链', 9: '手套', 10: '肩甲', 11: '披风', 12: '仆从' };

/* 部位池：来自 ItemizationConfig.SlotPools；防具护甲槽按 dyq 把 Armor(8) 从主池移除
   （护甲已作基础数值，不能再作为随机词条双计）。数组 = 主池；附 .secondary / .sockets / .name。 */
const SLOT_POOLS = {};
(function () {
  const armorSlots = ITEM_BASE.armor.slots;
  const armorStat = ITEM_BASE.armor.stat;
  const raw = ITEMIZATION_SRC.pools.slots;
  Object.keys(raw).forEach(k => {
    const slot = Number(k);
    const p = raw[k];
    const primary = p.primary.filter(st => !(armorSlots.indexOf(slot) >= 0 && st === armorStat));
    const arr = primary.slice();
    arr.secondary = p.secondary.slice();
    arr.sockets = Number((ITEM_SOCKETS.bySlot || {})[k] || 0);
    arr.name = SLOT_DISPLAY_NAMES[slot] || ('slot' + slot);
    SLOT_POOLS[k] = arr;
  });
})();
const SLOT_POOLS_DETAIL = JSON.parse(JSON.stringify(SLOT_POOLS));

const STAT_NAMES = {
  0: "力量",
  1: "敏捷",
  2: "智力",
  3: "通用增伤",
  4: "暴击率",
  5: "暴击伤害",
  6: "攻击速度%",
  7: "最大生命",
  8: "护甲",
  9: "魔抗",
  11: "击中回血",
  12: "击杀回血",
  13: "冷却缩减",
  14: "最大法力",
  15: "金币获取",
  16: "魔法装备获取",
  17: "药水掉落",
  19: "材料掉落",
  20: "武器伤害",
  21: "武器速度",
  22: "闪避",
  23: "物理伤害%",
  24: "火焰伤害%",
  25: "冰霜伤害%",
  26: "闪电伤害%",
  27: "毒素伤害%",
  28: "奥术伤害%",
  29: "对健康敌人",
  30: "对受伤敌人",
  31: "对减速敌人",
  32: "对精英",
  33: "普攻伤害",
  34: "强力攻击伤害",
  35: "击杀回蓝",
  36: "生命回复",
  37: "法力消耗缩减",
  38: "药水充能",
  39: "荆棘",
  40: "对易伤敌人",
  41: "经验获取",
  42: "最大生命%",
  43: "对定身敌人",
  44: "护甲%",
  45: "对流血的敌人",
  46: "对中毒的敌人",
  48: "荆棘伤害%",
  49: "毒素减伤",
  51: "物理减伤",
  52: "火焰减伤",
  53: "冰霜减伤",
  54: "闪电减伤",
  55: "奥术减伤",
  56: "受治疗加成",
  57: "移动速度%",
  58: "对远处敌人",
  59: "魔法抗性%",
  60: "暴击伤害减免",
  61: "特殊技能加成伤害",
  62: "持续伤害",
  63: "对灼烧的敌人",
  64: "通用减伤",
  65: "全伤害加成%",
  66: "最终减伤",
};

/* 掷骰公式（dyt）：
     base = ilvl*PerLevel[stat] (+5 if stat==20)； v = (1+rarityBonus) * base * roll
     百分比类：round(v*1000)/1000，下限 0.001，输出 ×100 为显示单位（最多 1 位小数）
     平坦类：round(v)，下限 1
     PotionCharges(38) 固定 1.0，不吃装等/稀有度/掷骰。
   校验：affixValue(700,"legendary",0,1.0)===56；affixValue(700,"legendary",5,1.0)===67.2 */
function affixValue(ilvl, rarity, stat, roll) {
  const key = String(stat);
  const special = ITEM_AFFIX.special && ITEM_AFFIX.special[key];
  if (special != null) return special;
  const per = PER_LEVEL[key];
  if (per == null) return 0;
  const rar = normalizeRarity(rarity);
  const mul = RARITY_BONUS[rar] != null ? RARITY_BONUS[rar] : 0;
  roll = (roll == null) ? 1.0 : Number(roll);
  if (!isFinite(roll)) roll = 1.0;
  let v = (1 + mul) * (Number(ilvl) * per + (Number(stat) === 20 ? 5 : 0)) * roll;
  if (PERCENT_STATS.has(Number(stat))) {
    v = Math.round(v * ITEM_AFFIX.percentScale) / ITEM_AFFIX.percentScale;
    v = Math.max(ITEM_AFFIX.percentMin, v) * ITEM_AFFIX.percentDisplayUnit;
    return Math.round(v * 1000) / 1000;
  }
  v = Math.max(ITEM_AFFIX.flatMin, Math.round(v));
  return v;
}

/* ---------- 随机源与物品等级（装分） ---------- */
function rngFn(rng) { return typeof rng === 'function' ? rng : Math.random; }
function rand01(rng) { const r = Number(rngFn(rng)()); return (isFinite(r) && r >= 0 && r < 1) ? r : 0; }
function randRange(min, max, rng) { return min + (max - min) * rand01(rng); }
function randInt(min, max, rng) { return min + Math.floor(rand01(rng) * (max - min + 1)); }

/* 普通掉落物品等级（dye 的 j<0 分支）：[10*max(1,mapLevel-1), 10*mapLevel+9]。 */
function itemLevelForDrop(mapLevel, rng) {
  const nd = ITEM_ILVL.normalDrop;
  const m = Math.max(nd.mapMin, Math.floor(Number(mapLevel)) || nd.mapMin);
  const lo = nd.step * Math.max(1, m - 1);
  const hi = nd.step * m + nd.highOffset;
  return randInt(lo, hi, rng);
}
/* 黑雾物品等级：10*(玩家等级+15)；正式 70 级 → 850。 */
function blackMistItemLevel(playerLevel) {
  const bm = ITEM_ILVL.blackMist;
  const lv = playerLevel != null ? Number(playerLevel) : Number(DATA_SRC.MECHANICS && DATA_SRC.MECHANICS.playerLevel) || 70;
  return bm.perPlayerLevel * (lv + bm.playerLevelOffset);
}
function divineItemLevel() { return ITEM_ILVL.divine; }
function rollRange() { return { min: ITEM_ROLL.min, max: ITEM_ROLL.max }; }
function isMaxRollRarity(rarity) { const t = RARITY_MODEL[normalizeRarity(rarity)]; return !!(t && t.roll === 'max'); }
function rollFor(rarity, rng) {
  return isMaxRollRarity(rarity) ? MAX_ROLL : randRange(ITEM_ROLL.min, ITEM_ROLL.max, rng);
}

/* 孔位（dyh 末尾）：f=满掷（远古/黑雾）直接取上限；否则 Random.RangeInt(0, 上限+1) 含上限。
   仅当 floor(ilvl/10) clamp 后 >= MinLevelForSockets(30) 才有孔。 */
function socketsFor(slot, ilvl, rarity, opts) {
  opts = opts || {};
  const max = Number((ITEM_SOCKETS.bySlot || {})[String(slot)] || 0);
  if (max <= 0) return 0;
  const lvRaw = Math.floor(Number(ilvl) / ITEM_SOCKETS.levelDivisor);
  const maxLv = Number(DATA_SRC.MECHANICS && DATA_SRC.MECHANICS.playerLevel) || 70;
  const lv = Math.min(maxLv, Math.max(ITEM_SOCKETS.minSocketLevel, lvRaw));
  if (lv < ITEM_SOCKETS.minLevelForSockets) return 0;
  if (opts.sockets != null && isFinite(Number(opts.sockets))) {
    return Math.max(0, Math.min(max, Math.round(Number(opts.sockets))));
  }
  if (isMaxRollRarity(rarity)) return max;
  return randInt(0, max, opts.rng);
}

/* 基础数值（dyi）：与词条共用稀有度系数与掷骰；武器速度独立随机 0.80–1.15（步长 0.01）。 */
function makeWeaponBase(ilvl, rarity, opts) {
  opts = opts || {};
  const w = ITEM_BASE.weapon;
  const rar = normalizeRarity(rarity);
  const bonus = RARITY_BONUS[rar] != null ? RARITY_BONUS[rar] : 0;
  const fixedRoll = opts.roll != null ? Number(opts.roll) : (isMaxRollRarity(rar) ? MAX_ROLL : null);
  const roll = fixedRoll != null ? fixedRoll : randRange(ITEM_ROLL.min, ITEM_ROLL.max, opts.rng);
  let speed;
  if (opts.speed != null && isFinite(Number(opts.speed))) speed = Number(opts.speed);
  else {
    const p = Math.pow(10, w.speedDecimals);
    speed = Math.round(randRange(w.speedMin, w.speedMax, opts.rng) * p) / p;
  }
  if (!(speed > 0)) speed = w.speedMin;
  const raw = (1 + bonus) * (Number(ilvl) * w.damagePerLevel + w.damageFlat) * roll / speed;
  const damage = Math.max(w.minDamage, Math.round(raw));
  return { damage, speed };
}
function makeArmorBase(ilvl, rarity, opts) {
  opts = opts || {};
  const a = ITEM_BASE.armor;
  const rar = normalizeRarity(rarity);
  const bonus = RARITY_BONUS[rar] != null ? RARITY_BONUS[rar] : 0;
  const fixedRoll = opts.roll != null ? Number(opts.roll) : (isMaxRollRarity(rar) ? MAX_ROLL : null);
  const roll = fixedRoll != null ? fixedRoll : randRange(ITEM_ROLL.min, ITEM_ROLL.max, opts.rng);
  const armor = Math.max(a.min, Math.round((1 + bonus) * (Number(ilvl) * a.perLevel) * roll));
  return { armor };
}

/* 仆从装备（真源 truth/rarity.json → minionGear；ItemizationConfig SlotPools slot 12）
   - 独立单槽，不分部位；
   - 没有主词条：所有词条同权，从合并池随机（主池先按职业过滤并追加副池，副池不过滤职业）；
   - 档位只到黑雾：稀有 2 条 / 传奇 3 条 / 远古传奇 3 条满掷 / 黑雾 3 个揭示槽；
   - 合并池 = slot12 primary ∪ secondary。 */
const MINION_GEAR = (function () {
  const src = RARITY_SRC.minionGear;
  const rarities = {};
  src.order.forEach(k => { rarities[k] = src.tiers[k]; });
  return { single: src.single, mainAffix: src.mainAffix, rarities, note: '单槽 · 不分部位 · 无主词条 · 稀有 2 / 传奇 3 / 远古 3 / 黑雾 3 槽' };
})();
const MINION_PRIMARY = ((SLOT_POOLS[String(ITEMIZATION_SRC.pools.minionSlot || 12)] || []).slice ? (SLOT_POOLS[String(ITEMIZATION_SRC.pools.minionSlot || 12)] || []).slice() : []);
const MINION_SECONDARY = ((SLOT_POOLS[String(ITEMIZATION_SRC.pools.minionSlot || 12)] || {}).secondary || []).slice();
const MINION_POOL = MINION_PRIMARY.concat(MINION_SECONDARY.filter(st => MINION_PRIMARY.indexOf(st) < 0));

/* 神圣 / 远古神圣固定词条：来自 ItemData.FixedStats（已经转为显示单位）。
   value 全部有值；远古神圣经 truth/itemization.json divine.ancientMap 指向同族神圣基底取同一张表。 */
const DIVINE_FIXED = {};
ITEM_DIVINE.fixed.forEach(f => {
  DIVINE_FIXED[f.id] = { name: f.name, slot: f.slotName, slotIndex: f.slot, pathId: f.pathId, stats: f.stats };
});
const DIVINE_ANCIENT_MAP = ITEM_DIVINE.ancientMap || {};
const DIVINE_LEGACY_ALIASES = ITEM_DIVINE.legacyAliases || {};
function resolveDivineId(id) {
  if (id == null) return null;
  let key = String(id);
  if (DIVINE_FIXED[key]) return key;
  if (DIVINE_ANCIENT_MAP[key] && DIVINE_FIXED[DIVINE_ANCIENT_MAP[key]]) return DIVINE_ANCIENT_MAP[key];
  const legacy = DIVINE_LEGACY_ALIASES[key];
  if (legacy && DIVINE_FIXED[legacy]) return legacy;
  return null;
}

/* 真源 classBits 用游戏 HeroClass 名（barbarian/mage），引擎与界面用 warrior/sorcerer；
   这里补应用层别名，位掩码本身仍唯一来自 truth/itemization.json。 */
const CLASS_BITS = Object.assign({}, ITEM_AFFIX.classBits || {}, {
  warrior: (ITEM_AFFIX.classBits || {}).barbarian || 1,
  sorcerer: (ITEM_AFFIX.classBits || {}).mage || 2,
  wizard: (ITEM_AFFIX.classBits || {}).mage || 2
});

/* 由 gearBuild 生成 engine.js 所用 gear 聚合对象。
   cfg.gearBuild = { ilvl, rarity, slots:[{key,slot,rarity|divineId,main,secondary,mainRolls,secondaryRolls,affixRolls,base,sockets,roll}] }
   - 随机词条逐条消费自己的掷骰：mainRolls[i]/secondaryRolls[i]/affixRolls[i]，缺省回退 sl.roll（旧数据）。
   - 远古传奇/黑雾（档位 roll:'max'）缺省满掷 1.15。
   - 基础数值来自 sl.base（buildFullGear 或界面生成后写入）；未填则不参与，不按公式硬凑。
   - 神圣/远古神圣走固定词条表，不走 base / 随机词条 / 孔位。
   - 仆从装备：affixes + affixRolls，合并池同权。
   - cfg.gear 是「装备之外」的面板加成。 */
function buildGear(cfg) {
  const gb = (cfg && cfg.gearBuild) || {};
  const panel = (cfg && cfg.gear) || {};
  const ELE_KEYS = ["physical", "fire", "cold", "lightning", "poison", "arcane"];
  const TYPE_KEYS = ["basic", "strong", "special"];
  const VS_KEYS = ["elite", "vulnerable", "healthy", "injured", "slowed", "immobilized", "bleeding", "poisoned", "burning", "distant"];
  const element = gb.element || (cfg && cfg.element) || "";
  const primaryType = cfg && cfg.primaryType || "strong";
  const out = { name: gb.name || "自定义装备",
    main:0, cc:0, cd:0, as:0, ele:0, type:0, all:0, vsElite:0, vsVuln:0,
    manaMax:0, regen:0, costRed:0, flat:0, cdr:0, dot:0,
    eleBonus: {}, typeBonus: {}, vsBonus: {},
    weaponDamage: (typeof panel.weaponDamage === "number" && isFinite(panel.weaponDamage) && panel.weaponDamage > 0) ? panel.weaponDamage : null,
    dps: panel.dps || gb.dps || 200,
    speed: panel.speed || gb.speed || 1.0,
    typeExtra:{}, vsExtra:{}, other:{} };
  ELE_KEYS.forEach(k => { out.eleBonus[k] = 0; });
  TYPE_KEYS.forEach(k => { out.typeBonus[k] = 0; });
  VS_KEYS.forEach(k => { out.vsBonus[k] = 0; });

  ["main", "cc", "cd", "as", "all", "flat", "manaMax", "regen", "costRed", "cdr", "dot"].forEach(k => {
    const v = Number(panel[k]);
    if (isFinite(v)) out[k] += v;
  });
  if (panel.eleBonus) ELE_KEYS.forEach(k => { out.eleBonus[k] += Number(panel.eleBonus[k]) || 0; });
  else if (panel.ele) out.eleBonus[element] = (out.eleBonus[element] || 0) + Number(panel.ele) || 0;
  if (panel.typeBonus) TYPE_KEYS.forEach(k => { out.typeBonus[k] += Number(panel.typeBonus[k]) || 0; });
  else if (panel.type) out.typeBonus[primaryType] = (out.typeBonus[primaryType] || 0) + Number(panel.type) || 0;
  if (panel.vsBonus) VS_KEYS.forEach(k => { out.vsBonus[k] += Number(panel.vsBonus[k]) || 0; });
  out.vsBonus.elite += Number(panel.vsElite) || 0;
  out.vsBonus.vulnerable += Number(panel.vsVuln) || 0;
  out.ele = out.eleBonus[element] || 0;
  out.type = out.typeBonus[primaryType] || 0;

  const baseRarity = gb.blackMist ? "blackMist" : normalizeRarity(gb.rarity || "legendary");
  const baseIlvl = Number(gb.ilvl) || 700;
  const ckey = gb.classKey || (cfg && cfg.classKey) || "";
  const cbit = typeof ckey === "number" ? ckey : (CLASS_BITS[String(ckey).toLowerCase()] || 0);
  const ELE = {23:"physical",24:"fire",25:"cold",26:"lightning",27:"poison",28:"arcane"};
  const VS = {29:"healthy",30:"injured",31:"slowed",43:"immobilized",45:"bleeding",46:"poisoned",58:"distant",63:"burning"};
  const TYPE = {33:"basic",34:"strong",61:"special"};

  const applyValue = (stat, v) => {
    if (v == null) return;
    switch (Number(stat)) {
      case 0: case 1: case 2: out.main += v; break;
      case 4: out.cc += v; break; case 5: out.cd += v; break; case 6: out.as += v; break;
      case 14: out.manaMax += v; break; case 13: out.cdr += v; break;
      case 3: out.flat += v; break; case 65: out.all += v; break;
      case 32: out.vsElite += v; out.vsBonus.elite += v; break;
      case 40: out.vsVuln += v; out.vsBonus.vulnerable += v; break;
      case 33: case 34: case 61:
        out.typeBonus[TYPE[stat]] += v;
        if (TYPE[stat] === primaryType) out.type += v;
        break;
      case 62: out.dot += v; break;
      case 11: out.other['击中回血'] = (out.other['击中回血'] || 0) + v; break;
      case 12: out.other['击杀回血'] = (out.other['击杀回血'] || 0) + v; break;
      case 35: out.other['击杀回蓝'] = (out.other['击杀回蓝'] || 0) + v; break;
      case 36: out.other['生命回复'] = (out.other['生命回复'] || 0) + v; break;
      case 37: out.costRed += v; break;
      case 20: out.weaponDamage = v; out.dps = v * out.speed; break;
      case 21: out.speed = v; if (out.weaponDamage != null) out.dps = out.weaponDamage * out.speed; break;
      default:
        if (ELE[stat]) {
          out.eleBonus[ELE[stat]] += v;
          if (ELE[stat] === element) out.ele += v;
        } else if (VS[stat]) out.vsBonus[VS[stat]] += v;
        else { const sk = STAT_NAMES[stat] || ("stat" + stat); out.other[sk] = (out.other[sk] || 0) + v; }
    }
  };

  (gb.slots || []).forEach(sl => {
    if (!sl || sl.none || sl.unequipped) return;
    if (sl.slot == null && !sl.minion) return;
    let rar = normalizeRarity(sl.rarity || baseRarity);
    if (sl.blackMist && rar !== "blackMist") rar = "blackMist";
    else if (sl.ancient && rar === "legendary") rar = "ancientLegendary";
    const ilvl = sl.ilvl != null ? Number(sl.ilvl) : baseIlvl;
    const tier = RARITY_MODEL[rar] || RARITY_MODEL.legendary;

    // 神圣 / 远古神圣：固定词条表，绝不走随机词缀；也不读 base（避免护甲双计）
    if (rar === "divine" || rar === "ancientDivine") {
      const rawId = sl.divineId || sl.item || sl.name;
      const id = resolveDivineId(rawId);
      const fixed = id ? DIVINE_FIXED[id] : null;
      if (fixed) {
        for (const k in fixed.stats) applyValue(k, fixed.stats[k]);
        out.other.divineItems = (out.other.divineItems || []).concat([fixed.name]);
      } else out.other.divine_unknown = rawId || "未指定 divineId";
      return;
    }

    const maxed = tier.roll === "max";
    const legacyRoll = sl.roll != null && isFinite(Number(sl.roll)) ? Number(sl.roll) : (maxed ? MAX_ROLL : 1.0);
    const rollAt = (arr, i) => (Array.isArray(arr) && arr[i] != null && isFinite(Number(arr[i]))) ? Number(arr[i]) : legacyRoll;
    const addStat = (stat, secondary, roll) => {
      if (stat == null) return;
      if (!secondary && cbit && CLASS_EXCLUDE[stat] && (CLASS_EXCLUDE[stat] & cbit)) return;
      if (PER_LEVEL[String(stat)] == null && !(ITEM_AFFIX.special && ITEM_AFFIX.special[String(stat)] != null)) return;
      applyValue(stat, affixValue(ilvl, rar, stat, roll));
    };
    // 仆从装备：单槽，词条同权，合并池；主池部分受职业过滤，副池不过滤
    if (sl.minion) {
      const affixes = sl.affixes || sl.main || [];
      const rolls = sl.affixRolls || sl.mainRolls || [];
      affixes.forEach((st, i) => {
        const sec = MINION_SECONDARY.indexOf(st) >= 0 && MINION_PRIMARY.indexOf(st) < 0;
        addStat(st, sec, rollAt(rolls, i));
      });
      return;
    }
    const pool = SLOT_POOLS[sl.slot];
    if (pool && pool.length) {
      (sl.main || []).forEach((st, i) => {
        if (pool.indexOf(st) < 0) out.other.poolWarning = (out.other.poolWarning || "") + "slot" + sl.slot + ":" + st + " ";
        addStat(st, false, rollAt(sl.mainRolls, i));
      });
    }
    (sl.secondary || []).forEach((st, i) => addStat(st, true, rollAt(sl.secondaryRolls, i)));

    /* 部位基础数值：武器伤害进单跳基项，速度只影响出手频率；护甲进展示桶（荆棘读取）。 */
    const bk = BASE_SLOTS[sl.slot];
    if (bk && sl.base && typeof sl.base === 'object') {
      const b = sl.base;
      if (sl.slot === 1) {
        const hasD = b.damage != null && isFinite(Number(b.damage)) && Number(b.damage) > 0;
        const hasS = b.speed != null && isFinite(Number(b.speed)) && Number(b.speed) > 0;
        const panelSpd = Math.max(0.2, Number(panel.speed) || 1);
        const panelWd = panel.weaponDamage != null ? Number(panel.weaponDamage)
          : (Number(panel.dps) || 200) / panelSpd;
        if (hasD) out.weaponDamage = Number(b.damage);
        else if (hasS && out.weaponDamage == null) out.weaponDamage = panelWd;
        if (hasS) out.speed = Number(b.speed);
        if (hasD || hasS) {
          const wd = out.weaponDamage != null ? out.weaponDamage : panelWd;
          out.dps = wd * out.speed;
        }
      } else if (b.armor != null && isFinite(Number(b.armor)) && Number(b.armor) > 0) {
        out.other['护甲'] = (out.other['护甲'] || 0) + Number(b.armor);
      }
    }
  });
  return out;
}

/* 由「目标装分」生成默认 12 部位 gearBuild。
   - 每件基础数值按公式生成（武器伤害/速度、护甲槽护甲），孔位按部位与档位生成；
   - 随机词条逐条独立掷骰：显式传入 roll 时视为统一掷骰（兼容旧调用），否则按游戏随机；
   - 远古传奇/黑雾满掷 1.15、孔位取上限；黑雾物品等级按玩家等级（850），神圣/远古神圣 990；
   - 神圣按部位分发到 ItemData 固定表（两枚戒指取不同件），没有固定表的部位不伪造词条。
   返回 { gearBuild, parts:[{key,slot,name,rarity,main,secondary,mainRolls,secondaryRolls,base,sockets,values}] }。 */
function buildFullGear(targetIlvl, rarity, cls, element, primaryType, roll, rng) {
  const rar = normalizeRarity(rarity || 'legendary');
  const model = RARITY_MODEL[rar] || RARITY_MODEL.legendary;
  const ilvl = rar === 'blackMist' ? blackMistItemLevel() : ((rar === 'divine' || rar === 'ancientDivine') ? divineItemLevel() : (Number(targetIlvl) || 700));
  const cbit = typeof cls === 'number' ? cls : (CLASS_BITS[String(cls || '').toLowerCase()] || 0);
  const TYPE_STAT = { basic: 33, strong: 34, special: 61, dot: 62 };
  const ELE_STAT = { physical: 23, fire: 24, cold: 25, lightning: 26, poison: 27, arcane: 28 };
  const MAIN_STAT = { warrior: 0, sorcerer: 2, hunter: 1, monk: 1 };
  const mainStat = MAIN_STAT[String(cls || '').toLowerCase()];
  const prefer = [];
  if (mainStat != null) prefer.push(mainStat);
  if (TYPE_STAT[primaryType]) prefer.push(TYPE_STAT[primaryType]);
  if (ELE_STAT[element]) prefer.push(ELE_STAT[element]);
  prefer.push(4, 5, 65, 6, 3, 32, 40, 13, 7);
  const slots = [];
  const parts = [];
  const fixedUsed = {};
  const mainCount = model.main || 0;
  const subCount = model.secondary || 0;
  const R = rngFn(rng);
  const fixedRoll = roll != null && isFinite(Number(roll)) ? Number(roll) : null;
  const maxed = model.roll === 'max';

  SLOT_ORDER_FULL.forEach(({ key, slot, name }) => {
    const pool = SLOT_POOLS[slot];
    const item = { key, slot, rarity: rar, roll: maxed ? MAX_ROLL : (fixedRoll != null ? fixedRoll : 1), main: [], secondary: [] };
    if (model.fixed) {
      const baseSlotName = String(name).replace(/\s*[①②]/g, '');
      const poolIds = ITEM_DIVINE.fixed.filter(f => f.slot === slot).map(f => f.id);
      const n = fixedUsed[baseSlotName] || 0;
      const fixedId = poolIds[n] || poolIds[0];
      fixedUsed[baseSlotName] = n + 1;
      if (fixedId) item.divineId = rar === 'ancientDivine' ? ('Ancient' + fixedId) : fixedId;
    } else {
      // 基础数值与孔位
      if (slot === 1) {
        item.base = makeWeaponBase(ilvl, rar, { roll: fixedRoll, rng: R });
      } else if (ITEM_BASE.armor.slots.indexOf(slot) >= 0) {
        item.base = makeArmorBase(ilvl, rar, { roll: fixedRoll, rng: R });
      }
      item.sockets = socketsFor(slot, ilvl, rar, { rng: R });
      if (pool && pool.length && mainCount) {
        const available = pool.filter(st => !(cbit && CLASS_EXCLUDE[st] && (CLASS_EXCLUDE[st] & cbit)));
        const picked = [];
        prefer.concat(available).forEach(st => { if (picked.length < mainCount && available.indexOf(st) >= 0 && picked.indexOf(st) < 0) picked.push(st); });
        available.forEach(st => { if (picked.length < mainCount && picked.indexOf(st) < 0) picked.push(st); });
        item.main = picked;
        item.mainRolls = picked.map(() => rollFor(rar, R));
        if (fixedRoll != null && !maxed) item.mainRolls = picked.map(() => fixedRoll);
        item.secondary = (pool.secondary || []).slice(0, subCount);
        item.secondaryRolls = item.secondary.map(() => rollFor(rar, R));
        if (fixedRoll != null && !maxed) item.secondaryRolls = item.secondary.map(() => fixedRoll);
      } else {
        item.sockets = slot === 11 ? 0 : item.sockets;
      }
    }
    slots.push(item);
    const values = {};
    if (model.fixed) {
      const fid = resolveDivineId(item.divineId);
      if (fid) {
        const st = DIVINE_FIXED[fid].stats;
        Object.keys(st).forEach(k => { values[STAT_NAMES[k] || ('stat' + k)] = st[k]; });
      }
    } else {
      item.main.forEach((st, i) => { values[STAT_NAMES[st] || ('stat' + st)] = affixValue(ilvl, rar, st, item.mainRolls[i]); });
      item.secondary.forEach((st, i) => { values[STAT_NAMES[st] || ('stat' + st)] = affixValue(ilvl, rar, st, item.secondaryRolls[i]); });
      if (item.base) {
        if (item.base.damage != null) values['武器伤害'] = item.base.damage;
        if (item.base.speed != null) values['武器速度'] = item.base.speed;
        if (item.base.armor != null) values['护甲'] = item.base.armor;
      }
    }
    parts.push({ key, slot, name, rarity: rar, main: item.main, secondary: item.secondary,
      mainRolls: item.mainRolls || [], secondaryRolls: item.secondaryRolls || [],
      base: item.base || null, sockets: item.sockets != null ? item.sockets : 0,
      divineId: item.divineId || null, values });
  });
  const gearBuild = { name: '默认 12 件 · ' + (model.name || rar), ilvl, rarity: rar, roll: maxed ? MAX_ROLL : (fixedRoll != null ? fixedRoll : 1),
    classKey: cls, element, slots };
  return { gearBuild, parts };
}

const API = { RARITY_BONUS, RARITY_MODEL, normalizeRarity, RARITY_SRC, ITEMIZATION_SRC,
  SLOT_ORDER_FULL, PER_LEVEL, PERCENT_STATS, STAT_NAMES, affixValue, CLASS_EXCLUDE,
  SLOT_POOLS, SLOT_POOLS_DETAIL, DIVINE_FIXED, DIVINE_ANCIENT_MAP, DIVINE_LEGACY_ALIASES, resolveDivineId,
  CLASS_BITS, BASE_SLOTS, BASE_LABEL, buildGear, buildFullGear,
  MINION_GEAR, MINION_POOL, MINION_PRIMARY, MINION_SECONDARY,
  itemLevelForDrop, blackMistItemLevel, divineItemLevel, socketsFor, rollFor, rollRange, isMaxRollRarity,
  makeWeaponBase, makeArmorBase, MAX_ROLL };
if (typeof window !== "undefined") window.AffixMath = API;
else globalThis.AffixMath = API;
