/* ==========================================================================
   装备数值模块 · 任意装分 × 稀有度 -> 词条数值 / 部位池 / 职业掩码 / Divine 固定表
   数据证据等级：A（游戏本体字节级反编译）
   来源：
     - limbo947/Deskrawl-Reverse  data/so_dump/AffixRollTable.json  (55 项 PerLevel + rarityMul + 公式)
     - limbo947/Deskrawl-Reverse  data/so_dump/ItemizationConfig.json (Slot 1-11 主/副池 + 孔位)
     - awesomehy/Deskrawl-Assistant data/affix-class-filters.json (primary_exclusion_masks)
     - /root/.codebuddy/artifact/GEAR_RESEARCH.md §2/§3/§3.7（公式裁决 + Divine 固定表）
   口径说明：PER_LEVEL 为反编译原始小数系数（百分比类存小数）；
     affixValue 返回「游戏显示单位」——百分比类词条 ×100（如暴伤 67.2 而非 0.672），
     与本地 data.js AFFIXES.v / engine.js GEAR_PRESETS 的口径一致。满掷 roll=1.15，中值 roll=1.0。
   TODO(D)：PotionCharges(38) 在腰带主池但 AffixRollTable 无系数；
   TODO(D)：6 件 Divine（GrandmothersBow / VioletSkybow / Dreadwing / Soulrender /
            SchrodingersRing / RingOfMomentum）只有属性名无数值，value=null，待游戏内实测（禁止公式外推）。
   TODO(待裁决)：Ancient Divine 仅被动增强、基础词条与 Divine 相同（官方 1.1.11 原文）；逐件增强幅度尚未汇总，不按 Divine 数值外推。
   兼容：浏览器 window.AffixMath / Node vm globalThis.AffixMath。
   ========================================================================== */

const RARITY_BONUS = { common: 0.2, uncommon: 0.4, rare: 0.5, legendary: 0.6, divine: 0, runeSet: 0 };

/* 游戏内官方稀有度名（白色普通 / 蓝色优秀 / 金色稀有 / 橙色传奇 / 绿色神圣）。
   "金装/蓝装"只是玩家俗称，界面一律显示官方名。
   supported=false 的稀有度词条数尚无真源，前端禁用，禁止猜数。 */
const RARITY_MODEL = {
  common:       { name: '普通', main: 0, secondary: 0, formula: true,  supported: false, note: '待真源' },
  uncommon:     { name: '优秀', main: null, secondary: null, formula: true, supported: false, note: '蓝装俗称；词条数待真源' },
  rare:         { name: '稀有', main: null, secondary: null, formula: true, supported: false, note: '金装俗称；词条数待真源' },
  legendary:    { name: '传奇', main: 4, secondary: 1, formula: true,  supported: true,  note: '4 + 1 条随机词缀' },
  ancient:      { name: '远古传奇', main: 4, secondary: 1, formula: true, supported: true, note: '4 + 1 条随机词缀；满掷' },
  blackMist:    { name: '黑雾', main: 4, secondary: 1, formula: true,  supported: true,  note: '可重铸基底；4 + 1 条随机词缀' },
  divine:       { name: '神圣', fixed: true, supported: true, note: '固定词条表，不是 4 + 1 随机词缀' },
  ancientDivine:{ name: '远古神圣', fixed: true, supported: true, note: '固定词条表，不是 4 + 1 随机词缀' }
};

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

// 55 项原始系数（key = StatType 数字，value = AffixRollTable.PerLevel）
const PER_LEVEL = {
  0: 0.05, // 力量
  1: 0.05, // 敏捷
  2: 0.05, // 智力
  3: 0.03, // 通用增伤
  7: 0.45, // 最大生命
  42: 0.0002, // 最大生命%
  14: 0.05, // 最大法力
  4: 8e-05, // 暴击率
  5: 0.0006, // 暴击伤害
  6: 0.00015, // 攻击速度%
  8: 0.5, // 护甲
  44: 0.0002, // 护甲%
  9: 0.5, // 魔抗
  60: 0.0002, // 暴击伤害减免
  51: 0.0001, // 物理减伤
  52: 0.0001, // 火焰减伤
  53: 0.0001, // 冰霜减伤
  54: 0.0001, // 闪电减伤
  49: 0.0001, // 毒素减伤
  55: 0.0001, // 奥术减伤
  13: 0.0001, // 冷却缩减
  57: 0.0001, // 移动速度%
  22: 5e-05, // 闪避
  11: 0.02, // 击中回血
  12: 0.06, // 击杀回血
  36: 0.02, // 生命回复
  35: 0.01, // 击杀回蓝
  15: 0.0002, // 金币获取
  16: 0.0002, // 魔法装备获取
  17: 0.0002, // 药水掉落
  41: 0.0002, // 经验获取
  20: 0.2, // 武器伤害
  23: 0.0008, // 物理伤害%
  24: 0.0008, // 火焰伤害%
  25: 0.0008, // 冰霜伤害%
  26: 0.0008, // 闪电伤害%
  27: 0.0008, // 毒素伤害%
  28: 0.0008, // 奥术伤害%
  29: 0.001, // 对健康敌人
  30: 0.001, // 对受伤敌人
  31: 0.001, // 对减速敌人
  43: 0.001, // 对定身敌人
  45: 0.001, // 对流血的敌人
  46: 0.001, // 对中毒的敌人
  58: 0.001, // 对远处敌人
  62: 0.001, // 持续伤害
  63: 0.001, // 对灼烧的敌人
  32: 0.001, // 对精英
  40: 0.001, // 对易伤敌人
  65: 0.0004, // 全伤害加成%
  33: 0.0007, // 普攻伤害
  34: 0.0007, // 强力攻击伤害
  61: 0.0008, // 特殊技能加成伤害
  37: 0.0001, // 法力消耗缩减
  39: 0.1, // 荆棘
};

// 百分比显示类 StatID（原始系数为小数；输出 ×100 转显示单位）
const PERCENT_STATS = new Set([4,5,6,13,15,16,17,22,23,24,25,26,27,28,29,30,31,32,33,34,37,40,41,42,43,44,45,46,49,51,52,53,54,55,57,58,60,61,62,63,65]);
const STAT_NAMES = {
  0: "力量",
  1: "敏捷",
  2: "智力",
  3: "通用增伤",
  7: "最大生命",
  42: "最大生命%",
  14: "最大法力",
  4: "暴击率",
  5: "暴击伤害",
  6: "攻击速度%",
  8: "护甲",
  44: "护甲%",
  9: "魔抗",
  60: "暴击伤害减免",
  51: "物理减伤",
  52: "火焰减伤",
  53: "冰霜减伤",
  54: "闪电减伤",
  49: "毒素减伤",
  55: "奥术减伤",
  13: "冷却缩减",
  57: "移动速度%",
  22: "闪避",
  11: "击中回血",
  12: "击杀回血",
  36: "生命回复",
  35: "击杀回蓝",
  15: "金币获取",
  16: "魔法装备获取",
  17: "药水掉落",
  41: "经验获取",
  20: "武器伤害",
  23: "物理伤害%",
  24: "火焰伤害%",
  25: "冰霜伤害%",
  26: "闪电伤害%",
  27: "毒素伤害%",
  28: "奥术伤害%",
  29: "对健康敌人",
  30: "对受伤敌人",
  31: "对减速敌人",
  43: "对定身敌人",
  45: "对流血的敌人",
  46: "对中毒的敌人",
  58: "对远处敌人",
  62: "持续伤害",
  63: "对灼烧的敌人",
  32: "对精英",
  40: "对易伤敌人",
  65: "全伤害加成%",
  33: "普攻伤害",
  34: "强力攻击伤害",
  61: "特殊技能加成伤害",
  37: "法力消耗缩减",
  39: "荆棘",
};

/* 掷骰公式：value = (1+rarityMul) × (ilvl×PerLevel[stat] (+5 if stat==20)) × roll
   百分比类再 ×100 转显示单位；保留 3 位，下限 0.001。
   校验：affixValue(700,"legendary",0,1.0)===56；affixValue(700,"legendary",5,1.0)===67.2 */
function affixValue(ilvl, rarity, stat, roll) {
  const per = PER_LEVEL[stat];
  if (per == null) return 0;
  const mul = RARITY_BONUS[rarity] != null ? RARITY_BONUS[rarity] : 0;
  roll = (roll == null) ? 1.0 : roll;
  let base = Number(ilvl) * per;
  if (stat === 20) base += 5; // WeaponDamage 特例（+5 在 rare 乘区之内）
  let v = (1 + mul) * base * roll;
  if (PERCENT_STATS.has(stat)) v *= 100;
  return +Math.max(v, 0.001).toFixed(3);
}

// 职业排除掩码：HeroClass 位标志 战士1 / 法师2 / 猎人4 / 武僧8
const CLASS_EXCLUDE = {
  0: 14, // Stats.Strength
  1: 3, // Stats.Dexterity
  2: 13, // Stats.Intelligence
  23: 2, // Stats.DamagePhysical
  24: 12, // Stats.DamageFire
  25: 13, // Stats.DamageCold
  26: 5, // Stats.DamageLightning
  27: 11, // Stats.DamagePoison
  28: 11, // Stats.DamageArcane
  45: 14, // Stats.DamageVsBleeding
  46: 11, // Stats.DamageVsPoisoned
  58: 9, // Stats.DamageVsDistant
  62: 8, // Stats.DamageOverTime
  63: 13, // Stats.DamageVsBurned
};

// 部位池：数组 = 主池；附 .secondary（副池）/ .sockets（孔）/ .name 属性
const SLOT_POOLS = {
  1: [0, 1, 2, 3, 5, 6, 33, 34, 61, 23, 24, 25, 26, 27, 28, 29, 30, 31, 43, 32, 45, 58, 46, 62, 63, 40],
  2: [0, 1, 2, 7, 14, 13, 8, 9, 22, 44, 54, 55],
  3: [0, 1, 2, 7, 8, 9, 22, 39, 44, 42, 61, 29, 30, 51, 53],
  4: [0, 1, 2, 7, 8, 9, 22, 39, 44, 42, 49, 51],
  5: [0, 1, 2, 7, 8, 9, 22, 37, 53, 52, 60],
  6: [0, 1, 2, 7, 22, 9, 37, 38, 13, 6, 39],
  7: [0, 1, 2, 4, 5, 6, 14, 9, 40, 23, 24, 25, 26, 27, 28, 65],
  8: [0, 1, 2, 4, 5, 6, 13, 9, 33, 34, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 40, 44, 65],
  9: [0, 1, 2, 13, 37, 14, 4, 3, 5, 6, 60, 9],
  10: [0, 1, 2, 7, 8, 9, 22, 13, 49, 52, 60, 39],
  11: [],
};
for (const k in SLOT_POOLS) {
  if (+k === 1) { SLOT_POOLS[k].secondary = [11, 12, 35]; SLOT_POOLS[k].sockets = 3; SLOT_POOLS[k].name = "武器"; }
  if (+k === 2) { SLOT_POOLS[k].secondary = [36, 16, 15, 17, 41]; SLOT_POOLS[k].sockets = 1; SLOT_POOLS[k].name = "头盔"; }
  if (+k === 3) { SLOT_POOLS[k].secondary = [36, 11, 15, 16, 41]; SLOT_POOLS[k].sockets = 2; SLOT_POOLS[k].name = "胸甲"; }
  if (+k === 4) { SLOT_POOLS[k].secondary = [36, 11, 15, 16, 41]; SLOT_POOLS[k].sockets = 2; SLOT_POOLS[k].name = "护腿"; }
  if (+k === 5) { SLOT_POOLS[k].secondary = [17, 57, 11, 16, 15]; SLOT_POOLS[k].sockets = 0; SLOT_POOLS[k].name = "靴子"; }
  if (+k === 6) { SLOT_POOLS[k].secondary = [17, 36, 35, 41]; SLOT_POOLS[k].sockets = 0; SLOT_POOLS[k].name = "腰带"; }
  if (+k === 7) { SLOT_POOLS[k].secondary = [11, 12, 41, 16, 15]; SLOT_POOLS[k].sockets = 1; SLOT_POOLS[k].name = "戒指"; }
  if (+k === 8) { SLOT_POOLS[k].secondary = [57, 11, 16, 41]; SLOT_POOLS[k].sockets = 1; SLOT_POOLS[k].name = "项链"; }
  if (+k === 9) { SLOT_POOLS[k].secondary = [15, 16, 17, 35, 41]; SLOT_POOLS[k].sockets = 0; SLOT_POOLS[k].name = "手套"; }
  if (+k === 10) { SLOT_POOLS[k].secondary = [36, 57]; SLOT_POOLS[k].sockets = 0; SLOT_POOLS[k].name = "肩甲"; }
  if (+k === 11) { SLOT_POOLS[k].secondary = []; SLOT_POOLS[k].sockets = 0; SLOT_POOLS[k].name = "背部"; }
}
// 结构化的完整池（含主/副/孔），供不需要数组兼容写法的调用方使用
const SLOT_POOLS_DETAIL = JSON.parse(JSON.stringify(SLOT_POOLS));

/* 部位自带的「主词条」——和 4 主 1 副那套随机词缀是两码事：
     - 武器：伤害 / 速度；DPS = 伤害 × 速度，只是面板派生值，**不参与单跳伤害**；
     - 防具（头盔/肩甲/胸甲/手套/护腿/靴子）：护甲；**腰带没有护甲主词条**（用户 2026-12-02 游戏内确认）；
     - 项链 / 戒指 / 披风：没有主词条。
   真源里没有给出基准值（只有神圣固定表里的 840 护甲 @ 850 装分这一个锚点），
   所以这里**不编默认数**：item.base 里没有这个键 = 未填 / 不参与。
   界面按「待实测」呈现，允许逐件手填；一键推算的值同样标成推算。 */
const BASE_SLOTS = {
  1: ['damage', 'speed'],
  2: ['armor'], 3: ['armor'], 4: ['armor'], 5: ['armor'],
  9: ['armor'], 10: ['armor']
};
const BASE_LABEL = { damage: '武器伤害', speed: '武器速度', armor: '护甲' };

/* 仆从装备（真源 ItemData：RareMinionGear1–3 / LegendaryMinionGear1；游戏内 5 档稀有度见 01 §11.3）
   - 独立单槽，不分部位；
   - **没有主词条**：所有词条同权，从合并池随机（无主/副之分，仅用于计算平伤/回复之类的落桶）；
   - 词条条数按 rarity（2026-12-11 用户实测）：稀有 2 条（「铁马铠」暴击伤害 +71.2% / 物品发现 +25.8%）、
     传奇 3 条；远古传奇同为 3 条、roll 更高。词条池含减伤类（如冰霜减伤 stat53，来自胸甲/靴子主池）。
   合并池 = 全部人物部位的 主池 ∪ 副池（去重）。武器白字 stat20 不是仆从装备词条，排除。 */
const MINION_GEAR = {
  single: true,
  mainAffix: false,
  rarities: {
    rare:      { name: '稀有', affixes: 2, support: true, note: '2 条 · 用户实测' },
    legendary: { name: '传奇', affixes: 3, support: true, note: '3 条 · 用户实测' },
    ancient:   { name: '远古传奇', affixes: 3, support: true, note: '传奇基底满掷 1.15' }
  },
  note: '单槽 · 不分部位 · 无主词条 · 传奇 3 条 / 稀有 2 条'
};
const MINION_PRIMARY = (() => {
  const out = [];
  Object.keys(SLOT_POOLS).forEach(k => {
    if (+k === 11) return;
    (SLOT_POOLS[k] || []).forEach(st => { if (st !== 20 && out.indexOf(st) < 0) out.push(st); });
  });
  return out;
})();
const MINION_SECONDARY = (() => {
  const out = [];
  Object.keys(SLOT_POOLS).forEach(k => {
    if (+k === 11) return;
    (SLOT_POOLS[k].secondary || []).forEach(st => { if (out.indexOf(st) < 0) out.push(st); });
  });
  return out;
})();
const MINION_POOL = MINION_PRIMARY.concat(MINION_SECONDARY.filter(st => MINION_PRIMARY.indexOf(st) < 0));

/* Divine / Ancient Divine 固定词条（GEAR_RESEARCH §3.7，A 级； Ancient 基础属性完全相同）
   value:null 表示真源只有属性名、无数值（D 级 TODO，禁止用公式外推）。 */
const DIVINE_FIXED = {
  TheGrandmother: { name: "祖母", slot: "武器", stats: {3:50, 34:120, 29:170, 7:850, 35:17, 11:34, 6:0.8, 20:430} },
  GrandmothersBow: { name: "祖母之弓", slot: "武器", stats: {3:null, 34:null, 29:null, 7:null, 35:null, 11:null} },
  VioletSkybow: { name: "紫天弓", slot: "武器", stats: {6:null, 5:null, 58:null, 32:null, 11:null, 15:null} },
  Dreadwing: { name: "恐惧之翼", slot: "武器", stats: {3:null, 34:null, 32:null, 7:null, 11:null, 35:null} },
  Soulrender: { name: "噬魂者", slot: "武器", stats: {31:null, 33:null, 42:null, 64:null, 12:null, 11:null} },
  GloriousGladiatorHelmet: { name: "光荣角斗士头盔", slot: "头盔", stats: {8:840, 44:35, 7:850, 37:17, 14:80, 36:35, 16:35} },
  VisageOfTheUndying: { name: "不朽面容", slot: "头盔", stats: {8:840, 7:850, 42:35, 61:135, 13:17, 17:35} },
  IronTyrantsHelm: { name: "铁暴君头盔", slot: "头盔", stats: {8:840, 7:850, 60:35, 65:70, 13:17, 57:15, 15:35} },
  RemnantOfTheElderSage: { name: "远古贤者遗物", slot: "戒指", stats: {37:17, 13:17, 4:13.5, 5:100, 15:35, 16:35} },
  SchrodingersRing: { name: "薛定谔之戒", slot: "戒指", stats: {4:null, 5:null, 6:null, 9:null, 15:null, 16:null} },
  RingOfMomentum: { name: "动量之戒", slot: "戒指", stats: {4:null, 65:null, 6:null, 9:null, 15:null, 16:null} },
};

const CLASS_BITS = { barbarian:1, warrior:1, mage:2, sorcerer:2, hunter:4, monk:8, wizard:2 };

/* 由 gearBuild 生成 engine.js 所用 gear 聚合对象。
   cfg.gearBuild = { ilvl, rarity, slots:[{key,slot,rarity|divineId,main:[stat...],secondary:[stat...],roll}],
                     classKey?, element?, blackMist?, ancient?, dps?, speed?, divineId? }
   每件装备可单独指定 rarity/divineId；神圣走固定词条表，不走 4+1 随机词缀公式。
   职业过滤：CLASS_EXCLUDE[stat] & classBit 则跳过（次级池不过滤）。
   黑雾：rarity=blackMist -> legendary 基底、roll 1.15。
   cfg.gear 是「装备之外」的面板加成（基础值 + 天赋/符文/增益等非装备来源），
   与逐件词条【加算】后才是游戏内面板总值——这样角色页的手填数值不会被 gearBuild 覆盖。 */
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
    // weaponDamage 三态：null/undefined = 未指定（走 DPS÷速度 兜底）；>0 = 确定值。
    // 注意：DPS÷速度 是按常见 ARPG 面板惯例做的模型假设，真源只给了 stat20 白字，
    // 没有 DPS/Speed 字段或换算（见 SKILL.md「未决项」）。预设 speed=1.0 时恒等。
    // 0 视为「未指定」而不是「真的是 0」——否则武器白字归零会让整站 DPS 变 0。
    weaponDamage: (typeof panel.weaponDamage === "number" && isFinite(panel.weaponDamage) && panel.weaponDamage > 0) ? panel.weaponDamage : null,
    // 面板武器 DPS/速度优先：它们是玩家在角色页填的输入，gearBuild 里的旧值只作兜底
    dps: panel.dps || gb.dps || 200,
    speed: panel.speed || gb.speed || 1.0,
    typeExtra:{}, vsExtra:{}, other:{} };
  ELE_KEYS.forEach(k => { out.eleBonus[k] = 0; });
  TYPE_KEYS.forEach(k => { out.typeBonus[k] = 0; });
  VS_KEYS.forEach(k => { out.vsBonus[k] = 0; });

  // 面板基数（非装备来源）先入池，装备词条在其上累加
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
  // ele/type 标量仅作兼容展示，真值以两张映射为准
  out.ele = out.eleBonus[element] || 0;
  out.type = out.typeBonus[primaryType] || 0;

  const baseRarity = gb.blackMist ? "blackMist" : (gb.rarity || "legendary");
  const baseIlvl = Number(gb.ilvl) || 700;
  const ckey = gb.classKey || (cfg && cfg.classKey) || "";
  const cbit = typeof ckey === "number" ? ckey : (CLASS_BITS[String(ckey).toLowerCase()] || 0);
  const ELE = {23:"physical",24:"fire",25:"cold",26:"lightning",27:"poison",28:"arcane"};
  const VS = {29:"healthy",30:"injured",31:"slowed",43:"immobilized",45:"bleeding",46:"poisoned",58:"distant",63:"burning"};
  const TYPE = {33:"basic",34:"strong",61:"special"};

  /* 数值落桶：神圣固定表与公式词条共用，确保神圣固定词条也真正进引擎 */
  const applyValue = (stat, v) => {
    if (v == null) { out.other["divine_todo_" + stat] = null; return; }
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
      /* 35 击杀回蓝 / 36 生命回复 是生存与资源词条，**不是**每秒法力回复：
         不得加进 regen（否则「生命回复」会变成回蓝、凭空多放技能）。
         11 击中回血 / 12 击杀回血 更不是平伤，不得加进 flat（否则虚增武器伤害）。
         这些一律只进 other（展示层），不参与 DPS。 */
      case 11: out.other['击中回血'] = (out.other['击中回血'] || 0) + v; break;
      case 12: out.other['击杀回血'] = (out.other['击杀回血'] || 0) + v; break;
      case 35: out.other['击杀回蓝'] = (out.other['击杀回蓝'] || 0) + v; break;
      case 36: out.other['生命回复'] = (out.other['生命回复'] || 0) + v; break;
      case 37: out.costRed += v; break;
      case 20: out.weaponDamage = v; out.dps = v * out.speed; break;
      default:
        if (ELE[stat]) {
          out.eleBonus[ELE[stat]] += v;
          if (ELE[stat] === element) out.ele += v;
        } else if (VS[stat]) out.vsBonus[VS[stat]] += v;
        else { const sk = STAT_NAMES[stat] || ("stat" + stat); out.other[sk] = (out.other[sk] || 0) + v; }
    }
  };

  (gb.slots || []).forEach(sl => {
    // 未装备：不产生任何数值。卸下不只是不显示，必须真的退出计算。
    if (!sl || sl.none || sl.unequipped) return;
    if (sl.slot == null && !sl.minion) return;
    const rar = sl.rarity || baseRarity;
    const ilvl = sl.ilvl != null ? Number(sl.ilvl) : baseIlvl;
    // 神圣：每件独立查固定表，固定词条数按表，绝不是 4+1 随机词缀
    if (rar === "divine" || rar === "ancientDivine") {
      const id = sl.divineId || sl.item || sl.name;
      const fixed = DIVINE_FIXED[id];
      if (fixed) {
        for (const k in fixed.stats) applyValue(k, fixed.stats[k]);
        out.other.divineItems = (out.other.divineItems || []).concat([fixed.name]);
      } else out.other.divine_unknown = id || "未指定 divineId";
      return;
    }
    const black = rar === "blackMist" || (rar === "legendary" && sl.blackMist === true);
    const ancient = rar === "ancient" || sl.ancient === true;
    const effRarity = (black || ancient) ? "legendary" : rar;
    const roll = sl.roll != null ? sl.roll : ((black || ancient) ? 1.15 : 1.0);
    const addStat = (stat, secondary) => {
      if (stat == null || PER_LEVEL[stat] == null) return;
      if (!secondary && cbit && CLASS_EXCLUDE[stat] && (CLASS_EXCLUDE[stat] & cbit)) return;
      applyValue(stat, affixValue(ilvl, effRarity, stat, roll));
    };
    // 仆从装备：单槽，词条同权，不走部位池/主副结构
    if (sl.minion) {
      (sl.affixes || sl.main || []).forEach(st => {
        addStat(st, MINION_SECONDARY.indexOf(st) >= 0 && MINION_PRIMARY.indexOf(st) < 0);
      });
      return;
    }
    const pool = SLOT_POOLS[sl.slot];
    if (pool && pool.length) {
      (sl.main || []).forEach(st => {
        if (pool.indexOf(st) < 0) out.other.poolWarning = (out.other.poolWarning || "") + "slot" + sl.slot + ":" + st + " ";
        addStat(st, false);
      });
    }
    // 次级词缀不做职业过滤（反编译 gu.dxf）
    (sl.secondary || []).forEach(st => addStat(st, true));

    /* 部位自带主词条：武器伤害进单跳基项，速度只影响出手频率（DPS 是派生值），
       防具护甲进展示桶（荆棘类特效会读它）。未填就不参与，不拿公式硬凑。 */
    const bk = BASE_SLOTS[sl.slot];
    if (bk && sl.base && typeof sl.base === 'object') {
      const b = sl.base;
      if (sl.slot === 1) {
        // 0 / 负数 = 无效输入，不是「武器伤害真的是 0」——否则整站 DPS 归零
        const hasD = b.damage != null && isFinite(Number(b.damage)) && Number(b.damage) > 0;
        const hasS = b.speed != null && isFinite(Number(b.speed)) && Number(b.speed) > 0;
        // 面板那一份「伤害」要按面板自己的速度换算，别用改造后的 out.speed——
        // 否则只改速度会把伤害一起除下去（等于让 DPS 反过来决定单跳，正好是错的）
        const panelSpd = Math.max(0.2, Number(panel.speed) || 1);
        const panelWd = panel.weaponDamage != null ? Number(panel.weaponDamage)
          : (Number(panel.dps) || 200) / panelSpd;
        if (hasD) out.weaponDamage = Number(b.damage);
        else if (hasS && out.weaponDamage == null) out.weaponDamage = panelWd;  // 只改速度：伤害不动
        if (hasS) out.speed = Number(b.speed);
        if (hasD || hasS) {
          const wd = out.weaponDamage != null ? out.weaponDamage : panelWd;
          out.dps = wd * out.speed;   // 模型假设（无真源）：DPS = 伤害×速度，见 SKILL.md 未决项
        }
      } else if (b.armor != null && isFinite(Number(b.armor)) && Number(b.armor) > 0) {
        out.other['护甲'] = (out.other['护甲'] || 0) + Number(b.armor);
      }
    }
  });
  return out;
}

/* 由「目标装分」生成默认 12 部位 gearBuild：武器/头盔/肩甲/胸甲/手套/腰带/护腿/靴子/项链/戒指×2/披风。
   各部位随机词缀数由 RARITY_MODEL 决定（传奇 4+1，神圣不走公式），披风无词缀。
   主词条按职业/流派优先级从真源主池挑选；数值随 ilvl 联动。
   返回 { gearBuild, parts:[{key,slot,name,main,secondary,values}] }。 */
function buildFullGear(targetIlvl, rarity, cls, element, primaryType, roll) {
  const ilvl = Number(targetIlvl) || 700;
  const rar = rarity || 'legendary';
  const model = RARITY_MODEL[rar] || RARITY_MODEL.legendary;
  const cbit = typeof cls === 'number' ? cls : (CLASS_BITS[String(cls || '').toLowerCase()] || 0);
  const TYPE_STAT = { basic: 33, strong: 34, special: 61, dot: 62 };
  const ELE_STAT = { physical: 23, fire: 24, cold: 25, lightning: 26, poison: 27, arcane: 28 };
  const MAIN_STAT = { warrior: 0, sorcerer: 2, hunter: 1, monk: 1 };
  const mainStat = MAIN_STAT[String(cls || '').toLowerCase()];
  const prefer = [];
  if (mainStat != null) prefer.push(mainStat);   // 主属性是每个部位都常见的核心词条，默认必带
  if (TYPE_STAT[primaryType]) prefer.push(TYPE_STAT[primaryType]);
  if (ELE_STAT[element]) prefer.push(ELE_STAT[element]);
  // 默认四主：主属性 → 暴率 → 暴伤 → 元素/类型（池里有才拿）；剩下按全伤/攻速/精英等补
  prefer.push(4, 5, 65, 6, 3, 32, 40, 13, 7);
  const slots = [];
  const parts = [];
  const fixedUsed = {};   // 两枚戒指不能默认成同一件神圣
  const mainCount = model.main || 0;
  const subCount = model.secondary || 0;
  SLOT_ORDER_FULL.forEach(({ key, slot, name }) => {
    const pool = SLOT_POOLS[slot];
    // 远古/黑雾是满掷基底，掷骰不跟中值走
    const baseRoll = (rar === 'ancient' || rar === 'blackMist') ? 1.15 : (roll == null ? 1 : roll);
    const item = { key, slot, rarity: rar, roll: baseRoll, main: [], secondary: [] };
    if (model.fixed) {
      // 神圣：该部位有固定表才给 divineId，没有固定表的部位留空（不伪造词条）
      const baseSlotName = String(name).replace(/\s*[①②]/g, '');
      const pool = Object.keys(DIVINE_FIXED).filter(id => DIVINE_FIXED[id].slot === baseSlotName);
      const n = fixedUsed[baseSlotName] || 0;
      const fixedId = pool[n] || pool[0];
      fixedUsed[baseSlotName] = n + 1;
      if (fixedId) item.divineId = fixedId;
    } else if (pool && pool.length && mainCount) {
      const available = pool.filter(st => !(cbit && CLASS_EXCLUDE[st] && (CLASS_EXCLUDE[st] & cbit)));
      const picked = [];
      prefer.concat(available).forEach(st => { if (picked.length < mainCount && available.indexOf(st) >= 0 && picked.indexOf(st) < 0) picked.push(st); });
      available.forEach(st => { if (picked.length < mainCount && picked.indexOf(st) < 0) picked.push(st); });
      item.main = picked;
      item.secondary = (SLOT_POOLS[slot].secondary || []).slice(0, subCount);
    }
    slots.push(item);
    const values = {};
    item.main.concat(item.secondary).forEach(st => {
      values[STAT_NAMES[st] || ('stat' + st)] = affixValue(ilvl, model.fixed ? 'legendary' : rar, st, item.roll);
    });
    parts.push({ key, slot, name, rarity: rar, main: item.main, secondary: item.secondary, values });
  });
  // 武器 DPS/速度不写死：由角色页面板（cfg.gear）提供；只有 stat20 到手才覆盖
  const gearBuild = { name: '默认 12 件 · ' + (model.name || rar), ilvl, rarity: rar, roll: roll == null ? 1 : roll,
    classKey: cls, element, slots };
  return { gearBuild, parts };
}

const API = { RARITY_BONUS, RARITY_MODEL, SLOT_ORDER_FULL, PER_LEVEL, PERCENT_STATS, STAT_NAMES, affixValue, CLASS_EXCLUDE, SLOT_POOLS, SLOT_POOLS_DETAIL, DIVINE_FIXED, CLASS_BITS, BASE_SLOTS, BASE_LABEL, buildGear, buildFullGear,
  MINION_GEAR, MINION_POOL, MINION_PRIMARY, MINION_SECONDARY };
if (typeof window !== "undefined") window.AffixMath = API;
else globalThis.AffixMath = API;
