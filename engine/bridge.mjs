#!/usr/bin/env node
/**
 * 桌面 GUI ↔ 引擎桥（JSON-RPC over stdio，一行一条 JSON）
 *
 * 桌面端（desktop/，WPF）不重写任何算法：起一个 node 子进程跑本文件，
 * 通过 stdin/stdout 收发 JSON。所有数值口径都落在 engine.js 的唯一实现里
 * （单跳 = E.singleShot），本文件只做「组装 cfg / 取数 / 排版无关的整理」。
 *
 * 请求： {"id":1,"method":"calc","params":{...}}
 * 响应： {"id":1,"ok":true,"result":{...}}  或  {"id":1,"ok":false,"error":"..."}
 *
 * 手测： echo '{"id":1,"method":"meta"}' | node engine/bridge.mjs
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext('var window = globalThis;', sandbox);
// 加载顺序：纯数据 → 数值/符文模块 → 引擎（引擎运行时从 window 取 AffixMath / RuneData）
for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js', 'engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(here, f), 'utf8'), sandbox, { filename: f });
}
const E = sandbox.window.Engine;
const D = sandbox.window.DESKRAWL_DATA;
const AF = sandbox.window.AffixMath;
const RARITY = D.RARITY || {};
const normRarity = AF.normalizeRarity || (r => (r == null ? r : ((RARITY.aliases && RARITY.aliases[String(r)]) || String(r))));

/* ItemRarity 6 枚举（存档/内存原始值）→ 中文基础名；展示档名与远古/黑雾状态一律查 truth/rarity.json 投影，不再手写 RAR 表。 */
const ITEM_RARITY = (() => {
  const m = { byCode: {}, byKey: {}, byEnum: {}, keyByCode: {}, keyByEnum: {} };
  const ir = RARITY.itemRarity || { order: [], values: {} };
  for (const name of ir.order || []) {
    const v = ir.values[name];
    if (!v) continue;
    m.byCode[String(v.code)] = v.label;
    m.byKey[v.key] = v.label;
    m.byEnum[name] = v.label;
    m.keyByCode[String(v.code)] = v.key;
    m.keyByEnum[name] = v.key;
  }
  return m;
})();
function rarityDisplay(item) {
  const tiers = (RARITY.equipment && RARITY.equipment.tiers) || {};
  const tierName = k => (tiers[k] && tiers[k].name) || '';
  const rawR = item.rarityId != null ? String(item.rarityId) : String(item.rarity != null ? item.rarity : '');
  const rawName = item.rarityName != null ? String(item.rarityName) : '';
  const baseKey = ITEM_RARITY.keyByCode[rawR] || ITEM_RARITY.keyByEnum[rawR] || (ITEM_RARITY.byKey[rawR] ? rawR : '')
    || ITEM_RARITY.keyByEnum[rawName] || ITEM_RARITY.keyByCode[rawName] || (ITEM_RARITY.byKey[rawName] ? rawName : '');
  const baseLabel = ITEM_RARITY.byCode[rawR] || ITEM_RARITY.byKey[rawR] || ITEM_RARITY.byEnum[rawR]
    || ITEM_RARITY.byEnum[rawName] || ITEM_RARITY.byKey[rawName] || ITEM_RARITY.byCode[rawName]
    || (rawR && !/^\d+$/.test(rawR) ? rawR : '')
    || (rawName && !/^\d+$/.test(rawName) ? rawName : '');
  const nm = String(item.name || '');
  /* 远古神圣是独立资产（AncientOf，实例 Rarity 仍为 Divine），活内存只给生成名，故名字前缀也认。 */
  if (item.ancientDivine || rawR === 'ancientDivine' || rawName === 'ancientDivine' || /^AncientDivine/.test(nm) || /^远古神圣/.test(nm))
    return tierName('ancientDivine') || baseLabel;
  if (item.blackMist || rawR === 'blackMist') return tierName('blackMist') || baseLabel;
  if (rawR === 'ancientLegendary') return tierName('ancientLegendary') || baseLabel;
  if (item.ancient) return tierName(baseKey === 'divine' ? 'ancientDivine' : 'ancientLegendary') || baseLabel;
  return baseLabel;
}

const PRIMARY = { warrior: 'strength', sorcerer: 'intelligence', hunter: 'dexterity', monk: 'dexterity' };

/* 活内存天赋是 SO 名（SorcererTalent10）；中文名取全量 truth/talents.json，避免只出现在特效表的天赋退成 SO 名。 */
const TALENT_LABELS = {};
const TALENT_CORE = {};
for (const file of ['talents.json', 'talent-structure.json']) {
  try {
    const ts = JSON.parse(fs.readFileSync(path.join(here, '..', 'truth', file), 'utf8'));
    for (const t of (ts.talents || [])) if (t && t.so && !TALENT_LABELS[t.so]) TALENT_LABELS[t.so] = t.name || t.so;
    for (const [group, rows] of Object.entries(ts.exclusiveGroups || {}))
      for (const t of (rows || [])) if (t && t.so && !TALENT_CORE[t.so]) TALENT_CORE[t.so] = group;
  } catch (e) { /* 缺表时退回 SO 名，不阻断导入 */ }
}

/* 留痕只走这一个出口：同一键只提示一次，免得每次重算刷屏。
   桌面端看不到引擎内部的静默回退（未知稀有度按传奇算、未知传奇直接跳过），
   这类「键打错但界面照常出数」的坑必须在这里留痕——别在每个调用点再复制一份 Set。 */
const warned = new Set();
function warnOnce(key, msg) {
  if (!key || warned.has(key)) return;
  warned.add(key);
  console.warn(msg);
}

/* 未知稀有度只提示、不改行为：真正的回退在 affix.js RARITY_MODEL 查不到时按传奇处理。
   桌面端曾写死 'magic'，结果界面上选「蓝装」实际按传奇 4+1 算，看不出来。 */
function warnUnknownRarity(rar) {
  if (!rar) return;
  const k = normRarity(rar);
  if (AF.RARITY_MODEL[k]) return;
  warnOnce('rarity:' + k, '[bridge] 未知稀有度 "' + k + '" 不在 affix.js RARITY_MODEL 里，引擎会按传奇处理');
}

/* 传奇身份只存在于 gearBuild.slots[].leg（AGENTS.md 禁区 4），真源是 data.js 的 LEGENDARIES。
   引擎遇到不认识的 leg 会静默跳过（engine.js _legIdentity → unknown-leg），桌面端只会看到
   「这件传奇没效果」却没有任何线索。这里按真源留痕；职业/部位不符由引擎判定，不在这里重复。 */
const LEG_BY_ID = {};
(D.LEGENDARIES || []).forEach(L => { LEG_BY_ID[L.id] = L; });
function warnUnknownLeg(leg) {
  if (!leg || LEG_BY_ID[leg]) return;
  warnOnce('leg:' + leg, '[bridge] 未知传奇 "' + leg + '" 不在 data.js LEGENDARIES 里，引擎不会认它（这件只按普通装备算）');
}
const DEFAULT_ELEMENT = { warrior: 'physical', sorcerer: 'fire', hunter: 'poison', monk: 'physical' };

function enemyOf(id) {
  const list = D.ENEMIES || [];
  const e = list.find(x => x.id === id) || list.find(x => x.id === 'boss') || list[0] || {};
  return {
    id: e.id, name: e.name, hp: e.hp,
    elite: !!e.elite, count: e.count || 1,
    armor: e.armor || 0, mr: e.mr || 0, critDR: e.critDR || 0,
    distant: typeof e.distant === 'number' ? e.distant : (e.distant ? 1 : 0)
  };
}

/* 存档里的 SelectedHero 是 "MageHero"/"MonkHero" 这种，不是 classKey */
function classOfHero(hero) {
  const h = String(hero || '').toLowerCase();
  if (h.indexOf('mage') >= 0 || h.indexOf('sorcerer') >= 0) return { key: 'sorcerer' };
  if (h.indexOf('monk') >= 0) return { key: 'monk' };
  if (h.indexOf('hunter') >= 0 || h.indexOf('ranger') >= 0) return { key: 'hunter' };
  return { key: 'warrior' };
}

function groupArray(classKey, kind) {
  const c = D.CLASSES[classKey] || {};
  if (kind === 'basic') return c.basics;
  if (kind === 'strong') return c.strongs;
  if (kind === 'special') return c.specials;
  return null;
}

/* 存档里的技能英文名 → 计算器技能 id。
   只有「有专属名」的技能需要写在这里；"Monk Basic Attack 3" 这种序号名由正则按位置解析。
   没收录的名字会进 warnings，绝不猜。 */
const SKILL_ALIAS = {
  sorcerer: {
    'fire ball': 's_fireball', 'ice shards': 's_ice', 'lightning attack': 's_electro',
    'flame lightning': 's_flamelight', 'flame breathe': 's_breath', 'flame breath': 's_breath',
    'ice meteor': 's_icemeteor', 'lightning storm': 's_storm', 'ice beam': 's_frostbeam',
    'frost beam': 's_frostbeam', 'ice nova': 's_nova', 'fire elemental': 's_elemental',
    'ice block': 's_iceblock', 'ice barrier': 's_iceblock', 'fire meteor': 's_meteor',
    'flame aura': 's_aura', 'lightning cloud': 's_cloud'
  },
  monk: {
    'chi bolt': 'm_chi', 'golden palms': 'm_palms', 'charge': 'm_charge',
    'spirit twin': 'm_twin', 'wind steps': 'm_wind', 'divine thunder': 'm_thunder'
  },
  hunter: {
    'poison arrow': 'h_poison', 'poison shot': 'h_poison',
    'arcane bomb': 'h_bomb', 'knife throw': 'h_knife', 'knife barrage': 'h_knife',
    'twin shot': 'h_twin', 'hunter basic attack 4': 'h_twin', 'hunter basic attack4': 'h_twin',
    'steady shot': 'h_steady', 'multishot': 'h_multi',
    'rapid fire': 'h_rapid', 'venom bolt': 'h_venom', 'poison trap': 'h_trap',
    'shockwave': 'h_shock', 'flare': 'h_flare', 'hunter special 6': 'h_flare',
    'arcane arrow storm': 'h_arrowstorm', 'rain of arrows': 'h_arrowstorm', 'hunter special 4': 'h_arrowstorm',
    'phantom form': 'h_phantom', 'hunter special 5': 'h_phantom',
    'arcane trap': 'h_arctrap', 'frost trap': 'h_arctrap', 'hunter special 3': 'h_arctrap'
  },
  warrior: {
    // 官方英文名优先（rev 用 TalentData/AbilityData 目录核对过）；旧译名保留只为兼容手写构筑
    'valiant strike': 'w_val', 'heroic strike': 'w_val',
    'cleave': 'w_cleave',
    'bloodblade': 'w_blood', 'blood blade': 'w_blood',
    'steady blow': 'w_steady', 'flame strike': 'w_flame', 'half moon slash': 'w_half',
    'whirlwind': 'w_whirl',
    'rending onslaught': 'w_rend', 'rend': 'w_rend',
    'rage shout': 'w_shout', 'battle shout': 'w_shout',
    'rage shield': 'w_shield',
    'deadly hook': 'w_hook', 'death hook': 'w_hook',
    'earthstrike': 'w_earth', 'earthquake': 'w_earth',
    'iron thorn': 'w_thorn', 'iron thorns': 'w_thorn',
    'molten might': 'w_molten'
  }
};

/* 客户端传上来的 gearBuild 是不可信输入（可能被手改过的构筑文件喂进来），
   这里只做「结构合法就放行」的浅校验：12 个槽位、每个槽位有 key/slot，
   main/secondary 必须是数字数组。数值本身由 affix.js 的公式决定，不做二次解释。 */
/* 宝石形状跟着引擎走：每孔一个 { fam, lv } 或 null（engine.js gemsToMods 逐项 if (!gem) continue，
   null 就是空格占位）。这里只清洗结构，不按 G.SLOT_CAP 截断——上限只在 engine.js 一处生效，
   两处截断就是两个真源，将来改上限必定一边改一边忘。 */
function sanitizeSockets(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(g => {
    if (!g || typeof g !== 'object') return null;
    const fam = typeof g.fam === 'string' ? g.fam : '';
    const lv = Number(g.lv);
    if (!fam || !isFinite(lv)) return null;
    return { fam, lv };
  });
}

/* 各部位孔位上限：与 truth/itemization.json sockets.bySlot 同源（走 affix.js 投影）。 */
const G_SOCKETS = Object.assign({}, ((AF && AF.ITEMIZATION_SRC && AF.ITEMIZATION_SRC.sockets) || {}).bySlot || {});

function sanitizeGearBuild(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.slots)) return null;
  if (raw.slots.length !== 12) return null;
  const slots = [];
  for (const s of raw.slots) {
    if (!s || typeof s !== 'object') return null;
    const key = typeof s.key === 'string' ? s.key : null;
    const slot = Number(s.slot);
    if (!key || !isFinite(slot) || slot <= 0) return null;
    const nums = a => Array.isArray(a) ? a.map(Number).filter(x => isFinite(x)) : [];
    warnUnknownRarity(s.rarity);   // 旧存档里的 'magic' 会在这里被发现
    // 卸下件：桌面端切装备通常只置 none，leg/gems 会留在原地，真源里这两个旗标同义
    const none = !!(s.none || s.unequipped);
    const leg = (typeof s.leg === 'string' && s.leg) ? s.leg : '';
    if (leg) warnUnknownLeg(leg);
    /* 卸下 = 整槽冻结：leg/gems 一律清掉。engine.js 的 deriveLegendaries 与 gemsToMods 都先看
       none/unequipped，但「卸下后残留的传奇身份」不该走到 cfg 里——这里断掉，只有一个出口。 */
    const gems = none ? [] : sanitizeSockets(s.gems);
    const base = {};
    if (s.base && typeof s.base === 'object') {
      ['damage', 'speed', 'armor'].forEach(k => { const n = Number(s.base[k]); if (isFinite(n) && n > 0) base[k] = n; });
    }
    const rollsOf = (rawList, count) => {
      const a = Array.isArray(rawList) ? rawList : [];
      return a.slice(0, count).map(x => { const n = Number(x); return isFinite(n) ? Math.max(0.5, Math.min(5, n)) : 1; });
    };
    const main = nums(s.main), secondary = nums(s.secondary);
    const capSock = (G_SOCKETS[slot] || 0);
    const sockets = s.sockets == null ? undefined : Math.max(0, Math.min(capSock, Math.floor(Number(s.sockets) || 0)));
    slots.push({
      key, slot,
      type: typeof s.type === 'string' ? s.type.slice(0, 16) : '',
      rarity: normRarity(s.rarity) || 'legendary',
      divineId: s.divineId || undefined,
      roll: isFinite(Number(s.roll)) ? Number(s.roll) : 1,
      main,
      secondary,
      mainRolls: rollsOf(s.mainRolls, main.length),
      secondaryRolls: rollsOf(s.secondaryRolls, secondary.length),
      ilvl: s.ilvl != null && isFinite(Number(s.ilvl)) ? Number(s.ilvl) : undefined,
      blackMist: !!s.blackMist,
      ancient: !!s.ancient,
      ...(Object.keys(base).length ? { base } : {}),
      ...(sockets !== undefined ? { sockets } : {}),
      none,
      ...(leg && !none ? { leg } : {}),
      ...(gems.length ? { gems } : {})
    });
  }
  return {
    name: typeof raw.name === 'string' ? raw.name : '自定义 12 件',
    ilvl: Math.max(1, Math.min(1000, Number(raw.ilvl) || 700)),
    rarity: normRarity(raw.rarity) || 'legendary',
    roll: isFinite(Number(raw.roll)) ? Number(raw.roll) : 1,
    classKey: raw.classKey || undefined,
    element: raw.element || undefined,
    slots
  };
}

/* ── 活内存原始模型：面板池 + 装备词条 → 引擎 gear ─────────────────────────
   内存导入与换装对比共用这一个出口。必须与 cfgFromMemory 的历史口径逐字一致：
   - 词条强化：v × (1 + 0.05 × 命中次数)，2L 次从 idx0 顺序推进、n 条绕回（逆向 item_draft.py）
   - 宝石：武器槽按元素 stat、护甲槽按 armor.stat、饰品槽按 accessory.stat，全部落 flat 池（type 0）
   - 属性转换：天赋转换先算、装备转换后算，各自按当前 valFinal 顺序叠加
   任何一条改动都会让「导入后的面板」与「对比页的候选面板」不再同源。 */
const GEM_ELEMENT_STAT = { physical: 23, fire: 24, cold: 25, lightning: 26, poison: 27, arcane: 28 };
const GEM_ARMOR_STAT = { str: 0, dex: 1, int: 2, cdr: 13, hpPct: 42, thorns: 39 };
const GEM_ACCESSORY_STAT = { physicalDR: 51, fireDR: 52, coldDR: 53, lightningDR: 54, poisonDR: 49, arcaneDR: 55 };

/** 把「原始词条 + 强化等级」折算成 raw 词条数组；不改入参。 */
function applyUpgradeToMods(modifiers, upgradeLevel) {
  const mods = Array.isArray(modifiers) ? modifiers : [];
  const ups = Math.max(0, Math.floor(Number(upgradeLevel) || 0));
  const hits = mods.map(() => 0);
  for (let k = 0; k < 2 * ups && mods.length; k++) hits[k % mods.length]++;
  return mods.map((m, i) => ({
    stat: Number(m && m.stat) || 0,
    type: Number(m && m.type) || 0,
    value: (Number(m && m.value) || 0) * (1 + 0.05 * hits[i])
  }));
}

/** 单件装备已镶宝石的 raw 贡献列表：{gem, stat, value, kind}。 */
function gemRawEntries(item) {
  const out = [];
  if (!item || typeof item !== 'object') return out;
  const gemIds = Array.isArray(item.socketedGemBaseIds) ? item.socketedGemBaseIds
    : (Array.isArray(item.socketed_gems) ? item.socketed_gems : []);
  const slotType = Number(item.equipSlotType || item.equip_slot_type) || 0;
  const kind = D.GEMS && D.GEMS.SLOT_TYPE ? D.GEMS.SLOT_TYPE[slotType] : null;
  const families = (D.GEMS && D.GEMS.FAMILIES) || {};
  const grades = (D.GEMS && D.GEMS.GRADES) || [];
  for (const key of gemIds) {
    const mm = /^Gem([A-Za-z]+)(\d+)$/.exec(String(key));
    if (!mm) continue;
    const fam = families[mm[1].toLowerCase()];
    const lv = Math.max(1, Math.min(grades.length, Number(mm[2]) || 1));
    if (!fam || !kind) continue;
    if (kind === 'weapon') {
      const stat = GEM_ELEMENT_STAT[fam.element];
      const g = grades[lv - 1];
      if (stat != null && g) out.push({ gem: String(key), kind, stat, value: g.weapon });
    } else if (kind === 'armor') {
      const stat = GEM_ARMOR_STAT[fam.armor && fam.armor.stat];
      const v = fam.armor && fam.armor.values ? fam.armor.values[lv - 1] : null;
      if (stat != null && v != null) out.push({ gem: String(key), kind, stat, value: v });
    } else if (kind === 'accessory') {
      const stat = GEM_ACCESSORY_STAT[fam.accessory && fam.accessory.stat];
      const v = fam.accessory && fam.accessory.values ? fam.accessory.values[lv - 1] : null;
      if (stat != null && v != null) out.push({ gem: String(key), kind, stat, value: v });
    }
  }
  return out;
}

/** 单件装备 + 已镶宝石对 flat 池的 raw 贡献（stat id → raw 数值）。 */
function itemRawStats(item) {
  const out = {};
  if (!item || typeof item !== 'object') return out;
  const add = (stat, val) => {
    const s = Number(stat), v = Number(val);
    if (!isFinite(s) || !isFinite(v) || !v) return;
    out[s] = (out[s] || 0) + v;
  };
  applyUpgradeToMods(item.modifiers, item.upgradeLevel).forEach(m => add(m.stat, m.value));
  gemRawEntries(item).forEach(e => add(e.stat, e.value));
  return out;
}

/** 由 raw 模型（base/flat/pct + 转换规则 + 已穿装备名集合）重算完整 gear。
    与 cfgFromMemory 里原来的内联逻辑逐字等价，抽出来给换装对比复用。 */
function gearFromRawModel(model, warnings) {
  const warn = Array.isArray(warnings) ? warnings : [];
  const base = (model && model.base) || {};
  const flat = (model && model.flat) || {};
  const pct = (model && model.pct) || {};
  const convs = (model && model.convRules) || {};
  const talentPts = (model && model.talentPts) || {};
  const equippedSet = (model && model.equippedSet) || {};
  const mainStatId = model ? model.mainStatId : null;
  const convAdd = {};
  const valFinal = id => ((base[id] || 0) + (flat[id] || 0) + (convAdd[id] || 0)) * (1 + (pct[id] || 0));
  for (const c of (convs.talents || [])) {
    const pts = talentPts[c.talent] || 0;
    if (!pts) continue;
    if (c.requiredStatus) {
      warn.push('属性转换 ' + c.talent + '（' + c.sourceName + '→' + c.targetName + '）带条件状态 ' + c.requiredStatus + '，活读判断不了是否生效，已跳过');
      continue;
    }
    const frac = Number(c.base || 0) + Number(c.perLevel || 0) * (pts - 1);
    if (!frac) continue;
    convAdd[c.target] = (convAdd[c.target] || 0) + valFinal(c.source) * frac;
  }
  for (const c of (convs.equipment || [])) {
    if (!equippedSet[c.item]) continue;
    const frac = Number(c.fraction || 0);
    if (!frac) continue;
    convAdd[c.target] = (convAdd[c.target] || 0) + valFinal(c.source) * frac;
  }
  const F = id => valFinal(id);
  const P = id => F(id) * 100;
  const eleBonus = { physical: P(23), fire: P(24), cold: P(25), lightning: P(26), poison: P(27), arcane: P(28) };
  const poh = Number(model && model.poh) || 0;
  if (poh > 0 && !(model && model.pohDisabled)) {
    let bestK = null, bestV = 0;
    ['fire', 'cold', 'lightning', 'poison', 'arcane'].forEach(k => { if (eleBonus[k] > bestV) { bestV = eleBonus[k]; bestK = k; } });
    if (bestK && bestV > 0) eleBonus[bestK] = bestV * (1 + poh);
  }
  const mainVal = F(mainStatId);
  const gear = {
    main: mainVal, cc: P(4), cd: P(5), as: P(6), all: P(65), flat: F(3),
    cdr: P(13), dot: P(62), manaMax: F(14), regen: F(47), costRed: P(37),
    weaponDamage: F(20) > 0 ? F(20) : null,
    speed: F(21) > 0 ? F(21) : 1.0,
    eleBonus,
    typeBonus: { basic: P(33), strong: P(34), special: P(61) },
    vsBonus: { healthy: P(29), injured: P(30), slowed: P(31), elite: P(32), vulnerable: P(40),
      distant: P(58), bleeding: P(45), poisoned: P(46), burning: P(63), immobilized: 0 },
    other: { '荆棘': F(39), '闪避': P(22) },
    hpPct: P(42),
    armor: F(8),
    mr: ((flat[9] || 0) + (convAdd[9] || 0) + mainVal) * (1 + (pct[9] || 0)),
    maxHealth: ((base[7] || 0) + (flat[7] || 0) + (convAdd[7] || 0)) * (1 + F(42)),
    lifeOnHit: Number(model && model.lifeOnHit) || 0
  };
  if (gear.weaponDamage == null) gear.dps = 0;
  return gear;
}

/** 组装一份完整的 cfg（与 web 页 cfg() 同构；差别只在没接 minion/gems 编辑） */
function equippedSetsFromRunes(runes) {
  const RD = sandbox.window.RuneData;
  const out = [];
  if (!Array.isArray(runes) || !RD || !Array.isArray(RD.RUNES)) return out;
  const byId = {};
  RD.RUNES.forEach(r => { byId[r.id] = r; });
  const cnt = {};
  runes.forEach(r => { const d = byId[r && r.id]; if (d && d.setId) cnt[d.setId] = (cnt[d.setId] || 0) + 1; });
  Object.keys(cnt).forEach(setId => out.push({ setId, count: cnt[setId] }));
  return out;
}

/** 同一套引擎算「符文 A → 符文 B」的数值差；只取最终状态里的数字，不在这里重写任何词条公式。 */
function runeStateOffset(classKey, element, primaryType, oldRunes, newRunes) {
  const mk = runes => {
    const cfg = {
      classKey, element, primaryType, gear: Object.assign({}, E.BASE_GEAR),
      runes: Array.isArray(runes) ? runes : [], equippedSets: equippedSetsFromRunes(runes),
      skillLevels: {}, talents: {}, legendaries: [],
      // aggregate 的公共尾部会读敌方减暴，不能给半成品 cfg；这不是战斗配置，只为取符文差值。
      enemy: enemyOf(undefined)
    };
    return E.aggregate(cfg) || {};
  };
  const a = mk(oldRunes), b = mk(newRunes), out = {};
  const skip = new Set(['gear', 'triggerChains', 'flags', 'vs', 'eleBonus', 'typeBonus']);
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (skip.has(k) || typeof a[k] === 'object' || typeof b[k] === 'object') continue;
    if (typeof a[k] !== 'number' && typeof b[k] !== 'number') continue;
    const d = (Number(b[k]) || 0) - (Number(a[k]) || 0);
    if (isFinite(d) && Math.abs(d) > 1e-12) out[k] = d;
  }
  return out;
}

function buildCfg(p) {
  const o = p || {};
  const classKey = D.CLASSES[o.classKey] ? o.classKey : 'warrior';
  const element = (D.ELEMENTS && D.ELEMENTS[o.element]) ? o.element : DEFAULT_ELEMENT[classKey];
  const primaryType = o.primaryType || PRIMARY[classKey];
  const ilvl = Math.max(1, Math.min(1000, Number(o.ilvl) || 700));
  /* 装备来源：客户端带着自己编辑过的 gearBuild 就用它（装备页就是从这里落地的），
     没有就按「装分 + 稀有度」生成一套传奇怪，保证任何调用方都能算。 */
  warnUnknownRarity(o.rarity);
  const given = sanitizeGearBuild(o.gearBuild);
  /* 存档导入：装备数值取自游戏存档，是游戏自己算的那一份，重算只会漂。
     所以走面板通道（cfg.gear），并把 gearBuild 清空——两者加算，同时给会双计。 */
  const panel = (o.gearPanel && typeof o.gearPanel === 'object') ? o.gearPanel : null;
  const built = panel ? { gearBuild: null }
    : (given ? { gearBuild: given } : AF.buildFullGear(ilvl, normRarity(o.rarity) || 'legendary', classKey, element, primaryType, 1));
  /* 宝石：装备页把宝石存在 slots[].gems（每孔一个），引擎只认 cfg.gems 这个平铺表。
     显式 o.gems 优先（调用方按槽位指定时以它为准），没被覆盖的槽位才用台账里的。
     这里不替引擎删「未穿槽位」——engine.js gemsToMods 的 worn 判定是唯一出口。 */
  const gems = {};
  if (built.gearBuild) {
    for (const sl of built.gearBuild.slots) {
      if (sl.gems && sl.gems.length) gems[sl.key || sl.slot] = sl.gems.slice();
    }
  }
  if (o.gems && typeof o.gems === 'object') {
    for (const k in o.gems) if (Array.isArray(o.gems[k])) gems[k] = o.gems[k];
  }
  /* 传奇：唯一真源是 gearBuild.slots[].leg，legendaries 只能是它的派生投影（AGENTS.md 禁区 4，
     与 web / 求解器 / CLI 同一个派生点 Engine.deriveLegendaries）。旧版这里写死 []，
     桌面端因此永远「没带传奇」。显式 legendaries 只在【没有 gearBuild】时保留
     （存档面板通道 / 旧调用方）；两者同时给时以台账为准并留痕，绝不出现两个写入口。 */
  const explicitLegs = Array.isArray(o.legendaries) ? o.legendaries.map(String).filter(Boolean) : null;
  let legendaries;
  if (built.gearBuild) {
    legendaries = E.deriveLegendaries(built.gearBuild, classKey);
    if (explicitLegs && explicitLegs.length) {
      warnOnce('legs:both', '[bridge] 同时收到 legendaries 与 gearBuild：以装备台账 slots[].leg 为准，忽略显式 legendaries');
    }
  } else {
    legendaries = explicitLegs || [];
  }
  const selectedRunes = Array.isArray(o.runes) ? o.runes : [];
  const cfg = {
    classKey, element, primaryType,
    // gearBuild 生效时 cfg.gear 只放「装备之外」的面板基数
    gear: Object.assign({}, E.BASE_GEAR, panel || {}),
    gearBuild: built.gearBuild,
    gems: Object.keys(gems).length ? gems : null,
    skills: o.skills || {}, talents: o.talents || {}, skillLevels: o.skillLevels || {},
    runes: o.runes || {},
    equippedSets: equippedSetsFromRunes(selectedRunes),
    setId: null, setCount: 0,
    legendaries,
    minionId: null, minionLevel: 10, minionReins: false, minionGear: 'none',
    brittleStacks: Number(o.brittleStacks) || 0,
    brittleZone: o.brittleZone || 'crit',
    reckoningStacks: Number(o.reckoningStacks) || 0,
    /* 2026-12-25 实测补入的动态量（S27–S31）：全部是 cfg 级字段，calc / allSkills / 单跳 /
       对比件都从同一份 cfg 读，不各自算。缺省值 = 旧行为（不生效/上限参照），不破坏既有调用。 */
    manaFill: o.manaFill != null ? Math.max(0, Math.min(1, Number(o.manaFill))) : undefined,
    aura: o.aura === true || o.aura === 1,
    auraLevel: o.auraLevel != null ? Number(o.auraLevel) : undefined,
    pumpkinFury: (o.pumpkinFury === true || o.pumpkinFury === false || o.pumpkinFury == null) ? o.pumpkinFury : Math.max(0, Math.min(1, Number(o.pumpkinFury))),
    pumpkinFuryLevel: o.pumpkinFuryLevel != null ? Number(o.pumpkinFuryLevel) : undefined,
    // 引擎只认 'multiplicative'（engine.js takenMultiplier）；这里做命名归一，
    // 不要把 'multiply' 直接透传——那会让「相乘」档静默退化成加算。
    // 默认相乘（易伤/静电各自独立乘区，用户 2026-11-21 裁决）；只有显式要加算才退回
    takenMode: (o.takenMode === 'additive' || o.takenMode === 'add') ? 'additive' : 'multiplicative',
    /* 三件联动装备（战饮腰带 / 炼血者之履 / 收割者护肩）的触发速率输入。
       引擎 triggerChains 只读 cfg.triggerRates；不在这里透传，桌面端/网页端调用 calc 时
       战饮腰带永远按 0 计并留 warnings，哪怕装备已穿、联动链已在 engine.js 实现。
       单跳口径（_instant）不吃这份平均增益，仍由用户逐项确认这一发是否触发。 */
    triggerRates: (o.triggerRates && typeof o.triggerRates === 'object') ? o.triggerRates : undefined,
    enemy: enemyOf(o.enemyId),
    vulnUptime: 0.45,
    gcd: 0.45,
    buffs: { combat: (o.buffs && o.buffs.combat) || '', util: (o.buffs && o.buffs.util) || '' }
  };
  if (Array.isArray(o.importedRunesBase)) {
    cfg.runeStateOffset = runeStateOffset(classKey, element, primaryType, o.importedRunesBase, selectedRunes);
  }
  if (o.autoTalents) {
    try {
      cfg.talents = E.autoTalents(cfg, 70) || {};
    } catch (e) { cfg.talents = {}; }
  }
  return cfg;
}

const METHODS = {
  meta() {
    return {
      version: D.VERSION,
      stateKeys: E.STATE_KEYS,
      classes: Object.keys(D.CLASSES).map(k => ({
        key: k,
        name: (D.CLASSES[k] && D.CLASSES[k].name) || k,
        element: DEFAULT_ELEMENT[k],
        primaryType: PRIMARY[k]
      })),
      elements: Object.keys(D.ELEMENTS || {}).map(k => ({ key: k, name: D.ELEMENTS[k].name, color: D.ELEMENTS[k].color })),
      enemies: (D.ENEMIES || []).map(e => ({ id: e.id, name: e.name, hp: e.hp, elite: !!e.elite, count: e.count || 1 })),
      gearPresets: Object.keys(E.GEAR_PRESETS || {}),
      /* 稀有度以 affix.js 的 RARITY_MODEL 为唯一真源：逐键派生，不写死数组。
         以前这里写死过 ['common','magic',...]，magic 在真源里根本不存在，
         桌面端一选它就静默按传奇 4+1 算（affix.js:462 的回退）。以后加稀有度只改真源。 */
      rarities: Object.keys(AF.RARITY_MODEL).map(k => {
        const r = AF.RARITY_MODEL[k];
        return {
          key: k,
          name: r.name,
          main: typeof r.main === 'number' ? r.main : null,
          secondary: typeof r.secondary === 'number' ? r.secondary : null,
          // 缺省一律按「无真源」处理：宁可禁用，也不许猜词条数（AGENTS.md 禁区 8）
          supported: r.supported === true,
          fixed: !!r.fixed
        };
      }),
      consumables: (D.CONSUMABLES || []).map(c => ({ id: c.id, name: c.name, slot: c.slot, kind: c.kind, dur: c.dur, text: c.text })),
      /* 传奇清单：只做字段投影，喂给桌面端的「某部位有哪些传奇」下拉。
         过滤/排序/职业匹配一律在消费端按 cls+slot 自己做（web 的 legOfSlot 同口径），
         这里不许写任何判定——身份与生效判定唯一实现是 engine.js 的 deriveLegendaries。
         cls 为 null 表示不限职业（与 data.js 一致）。 */
      legendaries: (D.LEGENDARIES || []).map(L => ({ id: L.id, name: L.name, slot: L.slot, cls: L.cls || null }))
    };
  },

  skills(p) {
    const classKey = (p && p.classKey) || 'warrior';
    return E.skillList(classKey);
  },

  /* ── 装备编辑 ─────────────────────────────────────────────────────────────
     装备页需要的是「这一件允许出现哪些词条」这件事实，不是数值：数值由
     affix.affixValue 按装分/稀有度/掷骰算，所以这里只给池子和数量上限。
     传奇身份（slots[].leg）与神圣固定词条（divineId）都在 buildGear 里消费，此处一并列出。 */
  gearPlan() {
    const statName = id => AF.STAT_NAMES[id] || ('stat' + id);
    const pairs = arr => (arr || []).map(id => ({ id: Number(id), name: statName(id) }));
    const slots = AF.SLOT_ORDER_FULL.map(({ key, slot, name }) => ({
      key, slot, name,
      base: (AF.BASE_SLOTS[slot] || []).map(k => ({ key: k, label: AF.BASE_LABEL[k] || k })),
      main: pairs((AF.SLOT_POOLS[slot] || []).length ? AF.SLOT_POOLS[slot] : []),
      secondary: pairs((AF.SLOT_POOLS[slot] || {}).secondary || []),
      divine: Object.keys(AF.DIVINE_FIXED)
        .filter(id => AF.DIVINE_FIXED[id].slot === String(name).replace(/\s*[①②]/g, ''))
        .map(id => ({
          id,
          name: AF.DIVINE_FIXED[id].name,
          stats: Object.keys(AF.DIVINE_FIXED[id].stats).map(st => ({
            id: Number(st), name: statName(st), value: AF.DIVINE_FIXED[id].stats[st]
          }))
        }))
    }));
    return {
      slots,
      statNames: AF.STAT_NAMES,
      rarityModel: Object.keys(AF.RARITY_MODEL).map(r => ({
        key: r, name: AF.RARITY_MODEL[r].name, main: AF.RARITY_MODEL[r].main || 0,
        secondary: AF.RARITY_MODEL[r].secondary || 0, fixed: !!AF.RARITY_MODEL[r].fixed
      })),
      classExclude: AF.CLASS_EXCLUDE
    };
  },

  /** 按「装分 + 稀有度 + 职业」生成一套 12 件，作为装备页的起点 */
  defaultGear(p) {
    const o = p || {};
    const classKey = D.CLASSES[o.classKey] ? o.classKey : 'warrior';
    const element = (D.ELEMENTS && D.ELEMENTS[o.element]) ? o.element : DEFAULT_ELEMENT[classKey];
    const primaryType = o.primaryType || PRIMARY[classKey];
    warnUnknownRarity(o.rarity);
    const built = AF.buildFullGear(
      Math.max(1, Math.min(1000, Number(o.ilvl) || 700)),
      o.rarity || 'legendary', classKey, element, primaryType, null
    );
    return { gearBuild: built.gearBuild, parts: built.parts };
  },

  /* 只读：当前这套台账里「传奇身份没生效」的部位。判定只有 engine.js 的 gearIssues 一处，
     这里不写任何规则、不自己拼 code，只把引擎返回的数组原样带出去（key/code/leg）。
     入参：{ gearBuild, classKey }；gearBuild 缺省 = 空表（页面还没读到装备时不算错）。 */
  gearIssues(p) {
    const o = p || {};
    if (!o.gearBuild || typeof o.gearBuild !== 'object') return { issues: [] };
    const gb = sanitizeGearBuild(o.gearBuild);
    if (!gb) throw new Error('gearIssues: gearBuild 需要 12 个槽位（每槽 key/slot），当前结构不合法');
    const classKey = D.CLASSES[o.classKey] ? o.classKey : 'warrior';
    return { issues: E.gearIssues(gb, classKey) };
  },

  /* ── 符文 / 天赋 ─────────────────────────────────────────────────────────
     符文套装只能由六槽逐件统计触发（禁区 3），所以这里只给「有哪些符文、每一级给什么」，
     套装档位由引擎按槽位算，界面不许自己套 setId+setCount。 */
  runePlan(p) {
    const o = p || {};
    const classKey = D.CLASSES[o.classKey] ? o.classKey : 'warrior';
    const bit = AF.CLASS_BITS[classKey] || 0;
    const R = sandbox.window.RuneData || { RUNES: [], SETS: [] };
    const skillName = {};
    try { E.skillList(classKey).forEach(sk => { skillName[sk.id] = sk.name; }); } catch (e) { /* 无技能表就只显示 id */ }
    const runes = (R.RUNES || [])
      .filter(r => !r.cls || !bit || (r.cls & bit))
      .map(r => ({
        id: r.id, name: r.name, type: r.type, rarity: r.rarity,
        setId: r.setId || null,
        levelBase: r.levelBase || 0, levelGrow: r.levelGrow || 0,
        stat: r.stat || {},
        ability: (r.ability || []).map(a => ({
          id: a.id, name: skillName[a.id] || a.id, levels: a.levels || 0, everyN: a.everyN || 0
        }))
      }));
    const sets = (R.SETS || [])
      .filter(s => !s.cls || !bit || (s.cls & bit))
      .map(s => ({
        id: s.id, name: s.name,
        tiers: [2, 4, 6].filter(t => s.bonus && s.bonus[t]).map(t => ({ count: t, text: s.bonus[t].text || '' , bonus: s.bonus[t] }))
      }));
    return { runes, sets };
  },

  /* 符文「这一枚到底给了什么」：不写任何公式，靠引擎自己算两遍再相减。
     历史：旧桌面端 RunesView 曾在 UI 里重算 base+(lv-1)*per 造成漂移，已删除；现在网页端与桌面端页面共用这份实现。 */
  runeDelta(p) {
    const o = p || {};
    const classKey = D.CLASSES[o.classKey] ? o.classKey : 'warrior';
    const level = Math.max(1, Math.min(6, Number(o.level) || 1));
    const bit = AF.CLASS_BITS[classKey] || 0;
    const R = sandbox.window.RuneData || { RUNES: [] };
    const cls = D.CLASSES[classKey] || {};
    const primaryType = o.primaryType || (cls.stat === 'int' ? 'intelligence' : cls.stat === 'dex' ? 'dexterity' : 'strength');
    const element = o.element || 'physical';
    const mk = (runes) => E.aggregate({
      classKey,
      gear: Object.assign({}, E.BASE_GEAR),
      element, primaryType,
      legendaries: [], runes, gems: [], skills: {}, talents: {}, enemy: {}
    });
    const zero = mk([]);
    const skillName = {};
    try { E.skillList(classKey).forEach(sk => { skillName[sk.id] = sk.name; }); } catch (e) { /* 没技能表就显示 id */ }
    const round = (n) => Math.round(n * 1e6) / 1e6;
    const picks = Array.isArray(o.picks) && o.picks.length
      ? o.picks.filter(x => x && x.id).map(x => ({ id: String(x.id), level: Math.max(1, Math.min(6, Number(x.level) || 1)) }))
      : (R.RUNES || [])
        .filter(r => !r.cls || !bit || (r.cls & bit))
        .map(r => ({ id: r.id, level }));
    const rows = picks.map(pk => {
      const a = mk([{ id: pk.id, level: pk.level }]);
      const stats = {};
      /* 引擎「实际算到了什么」：取并集而不是交集。要求 baseline 里也有这个键，会丢弃
         maxHealth/armor/magicResist 这类「零构筑里根本不存在」的键；vs.* 是对象、
         会被 typeof 判断挡掉，导致对减速/对易伤类符文不显示。 */
      const seen = {};
      for (const k of Object.keys(a).concat(Object.keys(zero))) {
        if (k === 'vs' || seen[k]) continue;
        seen[k] = 1;
        const av = a[k], zv = zero[k];
        if (typeof av !== 'number') continue;
        if (zv != null && typeof zv !== 'number') continue;
        const d = round(av - (typeof zv === 'number' ? zv : 0));
        if (Math.abs(d) > 1e-9) stats[k] = d;
      }
      const avs = a.vs || {}, zvs = zero.vs || {};
      for (const k of Object.keys(avs).concat(Object.keys(zvs))) {
        const d = round((avs[k] || 0) - (zvs[k] || 0));
        if (Math.abs(d) > 1e-9) stats['vs.' + k] = d;
      }
      const ability = [];
      const za = zero.runeAbilityLevels || {}, aa = a.runeAbilityLevels || {};
      for (const k of Object.keys(aa)) {
        const d = (aa[k] || 0) - (za[k] || 0);
        if (d) ability.push({ id: k, name: skillName[k] || k, levels: d });
      }
      /* 声明项：唯一实现是 runes.js 的 runeEffects（与 applyRunes 同一套数值口径）。
         applied 只回答「引擎这次是否真的动到了这个字段」，不做任何新运算。 */
      const def = (R.RUNES || []).find(x => x.id === pk.id) || null;
      const effects = (def && typeof R.runeEffects === 'function')
        ? R.runeEffects(def, pk.level).map(e => ({
          kind: e.kind, key: e.key, value: e.value,
          applied: e.kind === 'ability'
            ? ability.some(x => x.id === e.key)
            : Object.prototype.hasOwnProperty.call(stats, e.key)
        }))
        : [];
      return { id: pk.id, level: pk.level, stats, ability, effects };
    });
    return { level, rows };
  },

  talentPlan(p) {
    const o = p || {};
    const classKey = D.CLASSES[o.classKey] ? o.classKey : 'warrior';
    const tiers = ((D.CLASSES[classKey] || {}).talents || []).map(t => ({
      level: t.at, nodes: (t.items || []).map(n => ({
        /* so = TalentData._name：内存导入的 talentList 用它作 key，页面导入与自检靠这个字段把 SO 名翻成节点 id */
        id: n.id, so: n.so || null, name: n.name, max: n.max, text: n.text, mods: n.mods || {}
      }))
    }));
    return { tiers };
  },

  /* ── 从存档导入角色 ────────────────────────────────────────────────────────
     存档（DDS2，AES-256-CBC + HMAC）由 C# 解开后把 Data 原样送进来，这里只做两件事：
     ① 把 C# 枚举名译成引擎字段；② 换算单位（存档里 0.135 表示 13.5%）。
     **不重算任何一行装备数值**——存档里写的就是游戏自己算的那一份，重算只会漂。
     因为 affix.js 的 buildGear 是按公式从 (装分, 稀有度, 投骰) 反推的，表达不了实测值，
     所以这里走 cfg.gear（面板）通道，并且明确告诉调用方：不要把 gearBuild 一起喂进来。 */
  cfgFromSave(p) {
    /* 入参必须是「解密后的槽位 Data 对象」，不是文件路径。
       以前传错类型会静默退化成默认战士，算出一个看似正常的数 —— 这种错必须吵出来。 */
    const raw = p && p.save;
    if (typeof raw === 'string') {
      throw new Error('cfgFromSave 需要解密后的 Data 对象，不接受路径；解密在桌面端 SaveReader 做');
    }
    const save = (raw && typeof raw === 'object') ? raw : {};
    if (!save.SelectedHero && !save.Level && !(save.EquipmentSlots || []).length) {
      throw new Error('cfgFromSave 拿到的 Data 里没有 SelectedHero / Level / EquipmentSlots，可能选错了槽位或没解密');
    }
    const warnings = [];
    const cls = classOfHero(save.SelectedHero);
    const itemByUid = {};
    (save.ItemRegistryEntries || []).forEach(it => { if (it && it.Uid) itemByUid[it.Uid] = it; });

    /* 存档 → 引擎字段。单位：PCT 的 ×100 变成百分点；其余原样。
       键是 C# 的 StatType 枚举名（docs/02 属性表与 affix.STAT_NAMES 同源）。 */
    const FLAT = {
      Strength: 'main', Dexterity: 'main', Intelligence: 'main',
      Armor: 'armor', MagicResist: 'mr', MaxHealth: 'maxHealth', MaxMana: 'manaMax',
      LifeRegen: 'regen', LifeOnHit: 'lifeOnHit', Thorns: 'thorns',
      WeaponDamage: 'weaponDamage', WeaponSpeed: 'speed',
      GoldFind: 'goldFind', MagicFind: 'magicFind', XPGain: 'xpGain',
      MoveSpeed: 'moveSpeed'
    };
    const PCT = {
      CritChance: 'cc', CritDamage: 'cd', AttackSpeed: 'as', DamagePercent: 'all',
      Dodge: 'dodge', CooldownReduction: 'cdr', ManaCostReduction: 'costRed',
      DamageOverTime: 'dot',
      StrongAttackDamage: '@strong', BasicAttackDamage: '@basic',
      SpecialAbilityDamage: '@special', MaxHealthPercent: 'hpPct', ArmorPercent: 'armorPct',
      MagicResistPercent: 'mrPct', VulnerableDamage: 'vs.vulnerable',
      DamageVsElite: 'vs.elite', DamageVsHealthy: 'vs.healthy', DamageVsInjured: 'vs.injured',
      DamageVsSlowed: 'vs.slowed', DamageVsImmobilized: 'vs.immobilized',
      DamageVsBleeding: 'vs.bleeding', DamageVsPoisoned: 'vs.poisoned',
      DamageVsBurning: 'vs.burning', DamageVsDistant: 'vs.distant'
    };
    const ELE = {
      DamagePhysical: 'physical', DamageFire: 'fire', DamageCold: 'cold',
      DamageLightning: 'lightning', DamagePoison: 'poison', DamageArcane: 'arcane'
    };

    const gear = { main: 0, cc: 0, cd: 0, as: 0, all: 0, flat: 0, cdr: 0, dot: 0,
      manaMax: 0, regen: 0, costRed: 0, weaponDamage: null, speed: null,
      eleBonus: {}, typeBonus: {}, vsBonus: {}, other: {} };
    const ignore = new Set(['LifeOnHit', 'Thorns', 'GoldFind', 'MagicFind', 'XPGain',
      'MoveSpeed', 'MoveSpeedPercent', 'PhysicalDamageReduction', 'FireDamageReduction', 'ColdDamageReduction',
      'PoisonDamageReduction', 'LifeOnKill', 'HpPotionFind', 'Armor', 'MagicResist']);
    const unmapped = new Set();

    const apply = (name, type, value) => {
      const v = Number(value);
      if (!isFinite(v)) return;
      if (name === 'WeaponDamage') { gear.weaponDamage = v; return; }
      if (name === 'WeaponSpeed') { gear.speed = v; return; }
      if (ELE[name]) { const k = ELE[name]; gear.eleBonus[k] = (gear.eleBonus[k] || 0) + v * 100; return; }
      if (PCT[name]) {
        const k = PCT[name];
        if (k.charAt(0) === '@') {
          const t = k.slice(1);
          gear.typeBonus[t] = (gear.typeBonus[t] || 0) + v * 100;
        } else if (k.indexOf('vs.') === 0) { const s = k.slice(3); gear.vsBonus[s] = (gear.vsBonus[s] || 0) + v * 100; }
        else gear[k] = (gear[k] || 0) + v * 100;
        return;
      }
      if (FLAT[name]) {
        const k = FLAT[name];
        const pctKey = { hpPct: 1, armorPct: 1, mrPct: 1 };
        if (pctKey[k]) return;
        gear[k] = (gear[k] || 0) + v;
        return;
      }
      if (ignore.has(name)) return;
      unmapped.add(name);
    };

    /* 装备：存档里是 {SlotId, ItemUid} 指向 ItemRegistryEntries 的词条清单 */
    const equipped = [];
    const slotNum = { Weapon: 1, Helm: 2, Chest: 3, Pants: 4, Boots: 5, Belt: 6,
      Ring: 7, Ring1: 7, Ring2: 7, Necklace: 8, Gloves: 9, Shoulder: 10, Back: 11, Cloak: 11 };
    for (const s of (save.EquipmentSlots || [])) {
      const it = itemByUid[s.ItemUid];
      if (!it) { warnings.push(`装备 ${s.SlotId}(${s.ItemName}) 在物品表里找不到，已跳过`); continue; }
      (it.Modifiers || []).forEach(m => apply(m.Stat, m.Type, m.Value));
      equipped.push({
        slotId: s.SlotId, name: s.ItemName, slot: slotNum[s.SlotId] || 0,
        ilvl: it.ItemLevel, rarity: it.Rarity, ancient: !!it.IsAncient,
        blackMist: !!it.IsBlackMist, socket: it.SocketCount || 0,
        mods: (it.Modifiers || []).length
      });
    }

    /* 主属性：存档里角色自带 BasePrimaryStat + Paragon 加点 */
    if (isFinite(Number(save.BasePrimaryStat))) {
      gear.main += Number(save.BasePrimaryStat);
    }
    (save.ParagonStats || []).forEach(ps => {
      if (!ps || !ps.Stat) return;
      if (FLAT[ps.Stat] === 'main') gear.main += Number(ps.Points) || 0;
      else { unmapped.add('Paragon:' + ps.Stat); }
    });
    if (isFinite(Number(save.BaseMaxHealth))) { /* 只用于展示，不参与伤害 */ }
    if (gear.weaponDamage != null && gear.speed != null) gear.dps = gear.weaponDamage * gear.speed;

    /* 技能等级：存档用英文名/序号名，data.js 用中文名 —— 两边都得对得上才导 */
    const skillIds = {};
    try { E.skillList(cls.key).forEach(sk => { skillIds[sk.id] = sk.name; }); } catch (e) { /* 忽略 */ }
    const alias = SKILL_ALIAS[cls.key] || {};
    const idByName = {};
    for (const id in skillIds) idByName[skillIds[id]] = id;
    const groups = { basic: ['basics', 1], strong: ['strongs', 2], special: ['specials', 3] };
    const skillLevels = {};
    const skillsSeen = [];
    const resolveAbility = raw => {
      const n = String(raw || '').trim();
      if (!n) return null;
      const low = n.toLowerCase();
      if (alias[low]) return alias[low];
      // 占位名形态不止 "hunter special 6"：还有 "hunter basic attack4"（attack 和数字之间没空格，
      // 甚至 attack 直接粘着数字），正则必须同时吃下空格与无空格两种写法。
      const g = low.match(/^(?:monk |mage |hunter |warrior )?(basic|heavy|strong|special)s?[ ]?(?:attack[ ]?)?(\d+)$/);
      if (g) {
        const kind = g[1] === 'heavy' ? 'strong' : g[1];
        const idx = Number(g[2]) - 1;
        const arr = groupArray(cls.key, kind);
        if (arr && arr[idx]) return arr[idx].id;
      }
      // 英文名直配（部分职业在 data 里也存了英文名，命中就算）
      const hit = Object.keys(idByName).find(k => String(k).toLowerCase() === low);
      return hit ? idByName[hit] : null;
    };
    (save.LearnedAbilities || []).forEach(a => {
      const id = resolveAbility(a.AbilityName);
      if (!id) { warnings.push(`技能「${a.AbilityName}」没有对应到计算器里的技能，已跳过`); return; }
      const lv = Number(a.Level) || 1;
      // 引擎以 10 级为基准，存档里可能是 9 级（未满）——原样传，不许补成 10
      if (lv !== 10) skillLevels[id] = lv;
      skillsSeen.push({ id, level: lv, raw: a.AbilityName });
    });
    const skillLevelsBase = Object.assign({}, skillLevels);

    /* 符文：ItemName 就是 runes.js 的 id（LegendaryRune_Xxx），等级在物品条目里。
       注意等级字段是 SavedRegistryEntry.RuneLevel（+0x3C，1..6），不是 UpgradeLevel（装备强化用，符文恒 0）。
       不可读 UpgradeLevel：否则符文等级恒为 1（技能等级授予少算、属性按 1 级算）。 */
    const runes = [];
    (save.RuneSlots || []).forEach(rs => {
      if (!rs || !rs.ItemName) return;
      const it = itemByUid[rs.ItemUid];
      const rl = it && isFinite(Number(it.RuneLevel)) && Number(it.RuneLevel) > 0
        ? Number(it.RuneLevel)
        : (it && isFinite(Number(it.UpgradeLevel)) ? Number(it.UpgradeLevel) + 1 : 1);
      runes.push({ id: rs.ItemName, level: Math.max(1, Math.min(6, rl)) });
    });

    if (unmapped.size) warnings.push('这些属性没进计算：' + [...unmapped].join('、'));
    /* 元素：取装备上最高的一条元素伤当构筑元素（存档里没有「我主玩哪个元素」这个字段，
       只能从词条反推；并列时按 physical/fire/cold/lightning/poison/arcane 的顺序取第一个）。 */
    const ORDER = ['physical', 'fire', 'cold', 'lightning', 'poison', 'arcane'];
    let element = null, best = 0;
    ORDER.forEach(k => { const v = gear.eleBonus[k] || 0; if (v > best) { best = v; element = k; } });
    return {
      classKey: cls.key, hero: save.SelectedHero || '',
      level: Number(save.Level) || 0,
      element, primaryType: PRIMARY[cls.key],
      gear, gearBuild: null,
      skillLevels, runes, equipped,
      skills: skillsSeen,
      equips: equipped,
      talents: {},
      warnings,
      note: '装备数值取自存档实测，没有按装分公式重算；因此这套构筑不再叠加 gearBuild。'
    };
  },

  /** 内存导入：直接吃游戏活进程读到的面板（Character 基值 + 7 个属性池 + 属性转换）。
      与 cfgFromSave 的根本区别：存档里是「装备词条」，运行时会被强化/远古/宝石/天赋/符文/巅峰
      重新聚合成 7 个 Dictionary 池——池才是游戏面板的唯一事实（见 01《属性与面板》「面板值：七池 + 三条附加规则」）。
      所以这里只读池重建面板，不把存档词条回灌，也不传 talents / paragon / runes 属性 / legendaries
      （它们的效果已经在池里，再传一次就是双计）。技能等级、符文授予的等级、装备展示仍从
      活内存里同一个 SaveData 读。 */
  cfgFromMemory(p) {
    const m = (p && p.memory) || {};
    const save = (m.save && typeof m.save === 'object') ? m.save : {};
    const live = (m.live && typeof m.live === 'object') ? m.live : null;
    const pools = (m.pools && typeof m.pools === 'object') ? m.pools : null;
    if (!pools) throw new Error('cfgFromMemory 需要 memory.pools（7 个属性池的活读值）');
    const liveEq = Array.isArray(live && live.equipment) ? live.equipment : [];
    const liveInv = Array.isArray(live && live.inventory) ? live.inventory : [];
    const liveSto = Array.isArray(live && live.storage) ? live.storage : [];
    const liveRunes = Array.isArray(live && live.runes) ? live.runes : [];
    const liveTalents = Array.isArray(live && live.talents) ? live.talents : [];
    const liveParagon = Array.isArray(live && live.paragon) ? live.paragon : [];
    if (!save.SelectedHero && !save.Level && !(save.EquipmentSlots || []).length
        && !liveEq.length && !liveInv.length && !liveSto.length) {
      throw new Error('cfgFromMemory 的 memory.save/live 都是空的：活内存没读到当前角色、装备或背包');
    }
    const warnings = [];
    // 活内存优先：装备/背包/仓库/符文/天赋/巅峰读自活单例；存档仅作回退与技能等级来源。
    const useLiveEq = liveEq.length > 0;
    const useLiveRunes = liveRunes.length > 0;
    const cls = classOfHero(m.hero || save.SelectedHero);
    const mainStatId = { warrior: 0, hunter: 1, monk: 1, sorcerer: 2 }[cls.key];
    /* 池角色见 truth/memory-map.json 的 pools（Disasm docs/08 §15 核对过）：
       0x208/0x228/0x278/0x288 平坦相加；0x210/0x230/0x280 百分比加算。 */
    const PERCENT_POOLS = Array.isArray(m.percentPools) ? m.percentPools : ['pmv', 'pmz', 'pnj'];
    const FLAT_POOLS = Array.isArray(m.flatPools) ? m.flatPools : ['pmu', 'pmy', 'pni', 'pnk'];
    const flat = {}, pct = {};
    const addPool = (dst, name) => {
      const d = pools[name];
      if (!d || typeof d !== 'object') return;
      for (const k in d) { const v = Number(d[k]); if (isFinite(v)) dst[k] = (dst[k] || 0) + v; }
    };
    FLAT_POOLS.forEach(n => addPool(flat, n));
    PERCENT_POOLS.forEach(n => addPool(pct, n));

    const bases = m.bases || {};
    const base = {};
    if (mainStatId != null && isFinite(Number(bases.primaryStat))) base[mainStatId] = Number(bases.primaryStat);
    base[4] = Number(bases.critChance) || 0;
    base[5] = Number(bases.critDamage) || 0;
    base[22] = Number(bases.dodgeChance) || 0;
    base[7] = Number(bases.maxHealth) || 0;
    /* 法力上限的基值（bases.maxMana=100）：池里只有装备/天赋/巅峰的加项，不补这条
      会少 100 点法力（08:54 读数：B 档 220 = 100 基值 + 20 天赋 + 100 巅峰；A 档 200）。 */
    base[14] = Number(bases.maxMana) || 0;

    /* 属性转换（01《属性与面板》「三条附加规则」）：SourceStat 面板值 × Fraction 加到 TargetStat 的平坦层。
       真源表由 truth/memory-map.json 提供（C# 侧嵌入程序集后原样传进来）。
       条件型转换（RequiredStatus 非空）活读判断不了是否生效，跳过并留痕。 */
    /* 活读成功时以 live 为准——「0 天赋」也是合法状态：liveTalents=[] 时若回退到
       save.AllocatedTalents（游戏落盘前的旧分配），会把旧天赋的转换/条件加成算进来
       （08:54 A 档 0 天赋：存档仍留着爆燃树，reservoir 8 点的 0.4×法力→智力会多算 40）。 */
    const talentPts = {};
    if (liveTalents.length || live) {
      liveTalents.forEach(t => { if (t && t.name) talentPts[t.name] = Number(t.points) || 0; });
    } else {
      (save.AllocatedTalents || []).forEach(t => { if (t && t.TalentName) talentPts[t.TalentName] = Number(t.Points) || 0; });
    }
    const equippedSet = {};
    if (useLiveEq || live) liveEq.forEach(e => { if (e && e.name) equippedSet[e.name] = true; });
    else (save.EquipmentSlots || []).forEach(s => { if (s && s.ItemName) equippedSet[s.ItemName] = true; });
    const convs = m.conversions || {};
    /* 棱彩之心（Player.poh，01《属性与面板》「最高元素加成（棱彩之心）」）：只乘「五种非物理元素里最高的一项」，物理不参与。
       这个倍率不在池里（走 Final 出口 Player.boh），所以在这里补上；不传 legendaries 防双计。 */
    const poh = Number(m.pohEleBonus != null ? m.pohEleBonus : m.highestEleBonus) || 0;
    /* 原始模型随导入结果一起返回：桌面端换装对比据此把旧件词条从池里减掉、把候选件加上，
       而不是拿显示用的 gear 字段做二次换算。 */
    const rawModel = {
      mainStatId, base, flat, pct, convRules: convs, talentPts, equippedSet,
      poh, pohDisabled: !!m.pohDisabled, lifeOnHit: Number(bases.lifeOnHit) || 0
    };
    /* 桌面端对活内存导入的装备调强化等级：装备与已镶宝石都是 raw 池的加项，
       所以只需用同一份 upgrade 公式求新、旧 raw 的差，再从聚合池里加/减回来。
       原始 payload 不改；同一份 edits 重放结果确定，不会累加漂移。 */
    const UPG_MAX = Number(E.MAX_UPGRADE) || 13;
    const upgradeEdits = (p && p.gearUpgradeEdits && typeof p.gearUpgradeEdits === 'object')
      ? p.gearUpgradeEdits : {};
    const appliedUpgrades = {};
    if (useLiveEq) {
      for (const e of liveEq) {
        if (!e || !e.generated) continue;
        const key = String(e.uid || '');
        if (!key || !Object.prototype.hasOwnProperty.call(upgradeEdits, key)) continue;
        const want = Math.max(0, Math.min(UPG_MAX, Math.trunc(Number(upgradeEdits[key]) || 0)));
        const g = e.generated;
        if (g.upgradeLevel == null) {
          warnings.push('装备「' + (e.name || key) + '」没有强化等级字段，已忽略这次调整');
          continue;
        }
        const oldLv = Math.max(0, Math.trunc(Number(g.upgradeLevel) || 0));
        if (want === oldLv) continue;
        const before = itemRawStats({ ...g, upgradeLevel: oldLv });
        const after = itemRawStats({ ...g, upgradeLevel: want });
        const stats = new Set([...Object.keys(before), ...Object.keys(after)]);
        for (const st of stats) {
          const d = Number(after[st] || 0) - Number(before[st] || 0);
          if (!isFinite(d) || !d) continue;
          flat[st] = Number(flat[st] || 0) + d;
          if (!isFinite(flat[st])) flat[st] = 0;
        }
        appliedUpgrades[key] = want;
      }
    }
    const gear = gearFromRawModel(rawModel, warnings);

    /* 技能等级 + 面版展示：沿用 cfgFromSave 的存档翻译（技能名 ↔ 计算器技能 id） */
    const itemByUid = {};
    (save.ItemRegistryEntries || []).forEach(it => { if (it && it.Uid) itemByUid[it.Uid] = it; });
    const skillIds = {};
    try { E.skillList(cls.key).forEach(sk => { skillIds[sk.id] = sk.name; }); } catch (e) { /* 忽略 */ }
    const alias = SKILL_ALIAS[cls.key] || {};
    const idByName = {};
    for (const id in skillIds) idByName[skillIds[id]] = id;
    const skillLevels = {};
    const skillsSeen = [];
    const resolveAbility = raw => {
      const n = String(raw || '').trim();
      if (!n) return null;
      const low = n.toLowerCase();
      if (alias[low]) return alias[low];
      const g = low.match(/^(?:monk |mage |hunter |warrior )?(basic|heavy|strong|special)s?[ ]?(?:attack[ ]?)?(\d+)$/);
      if (g) {
        const kind = g[1] === 'heavy' ? 'strong' : g[1];
        const idx = Number(g[2]) - 1;
        const arr = groupArray(cls.key, kind);
        if (arr && arr[idx]) return arr[idx].id;
      }
      const hit = Object.keys(idByName).find(k => String(k).toLowerCase() === low);
      return hit ? idByName[hit] : null;
    };
    (save.LearnedAbilities || []).forEach(a => {
      const id = resolveAbility(a.AbilityName);
      if (!id) { warnings.push('技能「' + a.AbilityName + '」没有对应到计算器里的技能，已跳过'); return; }
      const lv = Number(a.Level) || 1;
      if (lv !== 10) skillLevels[id] = lv;
      skillsSeen.push({ id, level: lv, raw: a.AbilityName });
    });
    // 存档学到的等级先留一份：符文会在下面继续加授予等级，
    // 桌面端显示基准与读数分开记，不能把加过符文的最终值当成基线。
    const skillLevelsBase = Object.assign({}, skillLevels);

    /* 符文：属性不进引擎（活池里已是最终值，是否含符文属性以池为准，不重复加），
       但符文授予的技能等级必须补进 skillLevels —— 逻辑与 runes.js applyRunes 逐字一致
       （base = 已有等级 ?? 10，再 += grantedLevels(runeLevel, a.levels ?? 2)）。 */
    const RD = sandbox.window.RuneData || { RUNES: [], grantedLevels: (lv, b) => (b == null ? 2 : b) + Math.floor((Number(lv) || 0) / 3) };
    const runeById = {};
    (RD.RUNES || []).forEach(r => { runeById[r.id] = r; if (r.name) runeById[r.name] = r; });
    const runeDisplay = [];
    const applyOneRune = (name, lvl) => {
      if (!name) return;
      const r = runeById[name];
      /* 名字归一：读活内存来的可能是符文 id，也可能只是物品名（_itemNames 的字符串）。
         页面只按 RUNES 的 id 认槽位；runeById 已按 id 和 name 双查，能对上就落 canonical id，
         对不上保留原串不猜（真源认不出就让它显空，不伪造）。 */
      runeDisplay.push({ id: (r && r.id) || name, level: lvl });
      if (!r) return;
      for (const a of (r.ability || [])) {
        if (!a || !a.id) continue;
        const add = RD.grantedLevels(lvl, a.levels == null ? 2 : a.levels);
        const b = skillLevels[a.id] != null ? skillLevels[a.id] : 10;
        skillLevels[a.id] = b + add;
      }
    };
    if (useLiveRunes) {
      liveRunes.forEach(rr => {
        if (!rr || !rr.name) return;
        const lvl = Math.max(1, Math.min(6, Number(rr.level) || 1));
        applyOneRune(rr.name, lvl);
      });
    } else {
      (save.RuneSlots || []).forEach(rs => {
        if (!rs || !rs.ItemName) return;
        const it = itemByUid[rs.ItemUid];
        const rl = it && isFinite(Number(it.RuneLevel)) && Number(it.RuneLevel) > 0
          ? Number(it.RuneLevel)
          : (it && isFinite(Number(it.UpgradeLevel)) ? Number(it.UpgradeLevel) + 1 : 1);
        applyOneRune(rs.ItemName, Math.max(1, Math.min(6, rl)));
      });
    }

    const equipped = [];
    /* 活内存只给出生成名（如 LegendaryBelt3），传奇身份表在 data.js。
       这里只把生成名对回展示用 id；是否生效、怎么算仍由引擎判定。 */
    const legByBase = {};
    (D.LEGENDARIES || []).forEach(L => { if (L.base) legByBase[L.base] = L; });
    const slotNum = { Weapon: 1, Helm: 2, Chest: 3, Pants: 4, Boots: 5, Belt: 6,
      Ring: 7, Ring1: 7, Ring2: 7, Necklace: 8, Gloves: 9, Shoulder: 10, Back: 11, Cloak: 11, Minion: 12 };
    const slotNameByType = { 1: 'Weapon', 2: 'Helm', 3: 'Chest', 4: 'Pants', 5: 'Boots', 6: 'Belt',
      7: 'Ring', 8: 'Necklace', 9: 'Gloves', 10: 'Shoulder', 11: 'Back', 12: 'Minion' };
    const shapeCandidates = (arr, where) => arr.map(r => {
      const g = (r && r.generated) || null;
      const mods = (g && Array.isArray(g.modifiers) ? g.modifiers : []).map(m => ({
        stat: Number(m && m.stat) || 0, type: Number(m && m.type) || 0, value: Number(m && m.value) || 0
      }));
      return {
        where, uid: String(r.uid || ''), count: Number(r.count) || 0, name: String(r.name || ''),
        itemType: Number(r.itemType) || 0, itemTypeName: r.itemTypeName || '',
        equipSlotType: Number(r.equipSlotType) || 0,
        equipSlotName: slotNameByType[Number(r.equipSlotType) || 0] || '',
        ilvl: g ? g.itemLevel : null, rarity: g ? g.rarityId : null, rarityName: g ? g.rarity : '',
        ancient: !!(g && g.isAncient), blackMist: !!(g && g.isBlackMist),
        upgradeLevel: g ? g.upgradeLevel : null, runeLevel: g ? g.runeLevel : null,
        socketCount: g ? g.socketCount : null,
        socketedGemBaseIds: (g && Array.isArray(g.socketedGemBaseIds)) ? g.socketedGemBaseIds : [],
        mods: mods.length, modifiers: mods, locked: !!(r.locked || (g && g.locked))
      };
    });
    const inventory = shapeCandidates(liveInv, 'inventory');
    const storage = shapeCandidates(liveSto, 'storage');
    if (useLiveEq) {
      for (const e of liveEq) {
        const g = (e && e.generated) || null;
        const slotId = e.slotName || slotNameByType[Number(e.equipSlotType) || 0] || '';
        const leg = legByBase[e && e.name] || null;
        const editedLv = appliedUpgrades[String(e.uid || '')];
        equipped.push({
          slotId, name: e.name || '', slot: slotNum[slotId] || Number(e.equipSlotType) || 0,
          legendId: leg ? leg.id : null, legendName: leg ? leg.name : '', legendText: leg ? leg.text : '',
          uid: e.uid || '', itemType: e.itemType || 0, equipSlotType: e.equipSlotType || 0,
          ilvl: g ? g.itemLevel : null, rarity: g ? g.rarityId : null, rarityName: g ? g.rarity : '',
          equipSlotName: slotNameByType[Number(e.equipSlotType) || 0] || slotId,
          ancient: !!(g && g.isAncient), blackMist: !!(g && g.isBlackMist),
          socket: (g && g.socketCount) || 0, socketCount: (g && g.socketCount) || 0,
          mods: (g && g.modifiers ? g.modifiers.length : 0),
          modifiers: (g && Array.isArray(g.modifiers) ? g.modifiers : []).map(m => ({
            stat: Number(m && m.stat) || 0, type: Number(m && m.type) || 0, value: Number(m && m.value) || 0
          })),
          upgradeLevel: g ? (editedLv != null ? editedLv : g.upgradeLevel) : null,
          baseUpgradeLevel: g ? g.upgradeLevel : null, upgradeMax: UPG_MAX,
          runeLevel: g ? g.runeLevel : null,
          socketedGemBaseIds: (g && g.socketedGemBaseIds) || []
        });
      }
    } else {
      for (const s of (save.EquipmentSlots || [])) {
        const it = itemByUid[s.ItemUid];
        equipped.push({
          slotId: s.SlotId, name: s.ItemName, slot: slotNum[s.SlotId] || 0,
          ilvl: it ? it.ItemLevel : null, rarity: it ? it.Rarity : null, ancient: !!(it && it.IsAncient),
          blackMist: !!(it && it.IsBlackMist), socket: (it && it.SocketCount) || 0,
          mods: (it && it.Modifiers || []).length
        });
      }
    }

    const ORDER = ['physical', 'fire', 'cold', 'lightning', 'poison', 'arcane'];
    let element = null, best = 0;
    ORDER.forEach(k => { const v = gear.eleBonus[k] || 0; if (v > best) { best = v; element = k; } });

    const importInfo = {
      mode: (m.meta && m.meta.mode) || (useLiveEq ? 'beta' : 'alpha'),
      time: (m.meta && m.meta.time) || null,
      pid: (m.meta && m.meta.pid) || null,
      slotIndex: (m.meta && m.meta.slotIndex) != null ? m.meta.slotIndex : null,
      equipmentCount: equipped.length, inventoryCount: inventory.length, storageCount: storage.length,
      runeCount: runeDisplay.length, talentCount: liveTalents.length, paragonCount: liveParagon.length,
      abilities: Array.isArray(live && live.abilities) ? live.abilities : []
        || (live && live.heroData && Array.isArray(live.heroData.abilities) ? live.heroData.abilities : []),
      heroData: (live && live.heroData) || null
    };
    // 只读活内存的完整配置：装备/背包/仓库/符文/天赋/巅峰/技能，供前端展示与候选对比。
    const pick = (r, keys) => { const o = {}; keys.forEach(k => { if (r && r[k] !== undefined) o[k] = r[k]; }); return o; };
    const talentList = liveTalents.map(t => ({
      name: t.name || '', label: TALENT_LABELS[t.name] || t.name || '', points: Number(t.points) || 0,
      core: TALENT_CORE[t.name] || '',
    }));
    // Player.pvn 只是运行时仍参与条件/触发计算的条目，不是已分配点数账本：
    // 已在属性池中结算的静态天赋会被游戏从该字典移除，直接求和会把 70 点读成 37 点。
    // 构筑展示与伤害计算分开：计算继续用上面的 live talentList，展示用当前存档槽的分配清单。
    const allocatedTalentList = (save.AllocatedTalents || []).map(t => ({
      name: t.TalentName || '', label: TALENT_LABELS[t.TalentName] || t.TalentName || '', points: Number(t.Points) || 0,
      core: TALENT_CORE[t.TalentName] || '',
    }));
    const paragonList = liveParagon.map(p => ({ stat: Number(p.stat) || 0, points: Number(p.points) || 0 }))
      .concat((save.ParagonStats || []).filter(p => !liveParagon.length).map(p => ({ stat: Number(p.Stat) || 0, points: Number(p.Points) || 0 })));
    return {
      classKey: cls.key, hero: m.hero || save.SelectedHero || '',
      level: Number(m.level != null ? m.level : save.Level) || 0,
      element, primaryType: PRIMARY[cls.key],
      gear, gearBuild: null,
      skillLevels, runes: [], runeDisplay, equipped,
      skillLevelsBase,
      skills: skillsSeen,
      equips: equipped,
      inventory, storage,
      talents: {},
      talentList, allocatedTalentList, paragon: paragonList,
      minions: (live && live.minions) || null,
      activeSlave: save.ActiveSlave || '',
      slaveEquip: save.SlaveEquip || null,
      /* 活内存原始模型：供 compareGear 在换装时把旧件从池里减去、把候选件加上后重算面板。 */
      liveState: rawModel,
      appliedUpgrades, upgradeMax: UPG_MAX,
      importInfo,
      warnings,
      note: '角色数值直接取自游戏活进程的 7 个属性池（含属性转换），不是从存档词条重算；'
        + '装备/背包/仓库/符文/天赋/巅峰/技能读自活单例（不依赖存档落盘）。'
        + '不再叠加 gearBuild / 天赋 / 符文属性 / 巅峰（它们的效果已在池里），符文仅补技能等级授予。'
    };
  },

  /** 单件装备展示：把原始词条按强化公式折算、加上已镶宝石贡献，返回带中文名与显示单位的行。
      只用于桌面端/对比页展示，不参与计算（计算走 itemRawStats / cfgFromMemory）。 */
  describeItem(p) {
    const item = (p && p.item && typeof p.item === 'object') ? p.item : (p || {});
    const statName = st => AF.STAT_NAMES[st] || (st === 21 ? '武器速度' : ('属性' + st));
    const pctSet = AF.PERCENT_STATS;
    const fmt = (st, v) => {
      const num = Number(v) || 0;
      if (pctSet && typeof pctSet.has === 'function' && pctSet.has(st)) return (num * 100).toFixed(1) + '%';
      return String(Math.round(num * 1000) / 1000);
    };
    const FAMILY_CN = { diamond: '钻石', ruby: '红宝石', sapphire: '蓝宝石', topaz: '黄玉', emerald: '翡翠', amethyst: '紫水晶' };
    const gemLabel = key => {
      const mm = /^Gem([A-Za-z]+)(\d+)$/.exec(String(key));
      if (!mm) return String(key);
      const cn = FAMILY_CN[mm[1].toLowerCase()] || mm[1];
      return cn + ' ' + mm[2] + ' 级';
    };
    const mods = applyUpgradeToMods(item.modifiers, item.upgradeLevel);
    const modifiers = mods.map((m, i) => ({
      stat: m.stat, type: m.type, value: m.value,
      baseValue: (Number(item.modifiers && item.modifiers[i] && item.modifiers[i].value) || 0),
      label: statName(m.stat), display: fmt(m.stat, m.value)
    }));
    const gemIds = Array.isArray(item.socketedGemBaseIds) ? item.socketedGemBaseIds
      : (Array.isArray(item.socketed_gems) ? item.socketed_gems : []);
    const gemLines = gemRawEntries(item).map(e => ({
      gem: e.gem, label: gemLabel(e.gem), stat: e.stat, statLabel: statName(e.stat),
      value: e.value, display: fmt(e.stat, e.value)
    }));
    const rarityLabel = rarityDisplay(item);
    return {
      name: String(item.name || ''), uid: String(item.uid || ''), where: item.where || '',
      slotName: String(item.equipSlotName || item.slotName || item.slotId || ''),
      itemLevel: item.ilvl != null ? Number(item.ilvl) : null,
      rarityLabel, upgradeLevel: Number(item.upgradeLevel) || 0,
      ancient: !!item.ancient, blackMist: !!item.blackMist,
      sockets: Number(item.socketCount != null ? item.socketCount : (item.socket != null ? item.socket : gemIds.length)) || 0,
      gems: gemIds.map(g => ({ key: String(g), label: gemLabel(g) })),
      modifiers, gemLines
    };
  },

  /** 换装对比：用活内存原始池重算「当前件 vs 背包/仓库候选」，再按同一技能口径各算一发。
      入参 = 会话 ToParams() + { slotId（如 'Weapon'）, candidate（importInventory/Storage 里的一件） }。
      只读：不改会话配置；候选件支持强化等级与已镶宝石（与内存导入同一套 itemRawStats）。 */
  compareGear(p) {
    const o = p || {};
    const ls = o.liveState;
    if (!ls || typeof ls !== 'object') throw new Error('compareGear 需要 liveState：先从游戏活内存导入一次角色');
    const slotId = String(o.slotId || '');
    const cand = (o.candidate && typeof o.candidate === 'object') ? o.candidate : null;
    if (!slotId) throw new Error('compareGear 需要 slotId（要替换的槽位）');
    if (!cand) throw new Error('compareGear 需要 candidate（背包/仓库里的一件装备）');
    const equipped = Array.isArray(o.importEquipped) ? o.importEquipped
      : (Array.isArray(o.equipped) ? o.equipped : []);
    const cur = (o.equippedUid ? equipped.find(e => e && e.uid === o.equippedUid) : null)
      || equipped.find(e => e && (e.slotId === slotId || e.equipSlotName === slotId)) || null;
    if (!cur) throw new Error('当前构筑里没有槽位 ' + slotId + ' 的装备，无法对比');

    const curRaw = itemRawStats(cur);
    const candRaw = itemRawStats(cand);
    const flatCand = Object.assign({}, ls.flat);
    for (const k in curRaw) flatCand[k] = (flatCand[k] || 0) - curRaw[k];
    for (const k in candRaw) flatCand[k] = (flatCand[k] || 0) + candRaw[k];
    const setCand = Object.assign({}, ls.equippedSet || {});
    const curName = cur.name || '';
    if (curName && !equipped.some(e => e !== cur && e && e.name === curName)) delete setCand[curName];
    if (cand.name) setCand[cand.name] = true;

    const mkModel = (flat, equippedSet) => ({
      mainStatId: ls.mainStatId, base: ls.base, flat, pct: ls.pct, convRules: ls.convRules,
      talentPts: ls.talentPts, equippedSet, poh: ls.poh, pohDisabled: ls.pohDisabled, lifeOnHit: ls.lifeOnHit
    });
    const warnCur = [], warnCand = [];
    const gearCur = gearFromRawModel(mkModel(ls.flat, Object.assign({}, ls.equippedSet || {})), warnCur);
    const gearCand = gearFromRawModel(mkModel(flatCand, setCand), warnCand);

    /* 用活内存面板重建的 cfg：池里已经包含天赋/符文/巅峰等全部效果，所以强制清空这些二次入口。 */
    const baseOpts = Object.assign({}, o, { runes: [], talents: {}, gearBuild: null });
    delete baseOpts.candidate; delete baseOpts.slotId; delete baseOpts.liveState;
    const classKey = D.CLASSES[baseOpts.classKey] ? baseOpts.classKey : 'warrior';
    baseOpts.classKey = classKey;
    const list = E.skillList(classKey);
    const skillId = baseOpts.skillId && list.some(x => x.id === baseOpts.skillId) ? baseOpts.skillId : (list[0] && list[0].id);
    if (!skillId) throw new Error('该职业没有可用技能');
    const common = {
      states: baseOpts.states || undefined,
      stacks: (baseOpts.stacks == null || baseOpts.stacks === '') ? undefined : Number(baseOpts.stacks),
      chi: (baseOpts.chi == null || baseOpts.chi === '') ? undefined : Number(baseOpts.chi),
      near: (baseOpts.near == null || baseOpts.near === '') ? undefined : Number(baseOpts.near),
      castIndex: (baseOpts.castIndex == null || baseOpts.castIndex === '') ? undefined : Number(baseOpts.castIndex),
      triggers: (baseOpts.triggers && typeof baseOpts.triggers === 'object') ? baseOpts.triggers : undefined,
      critParts: Array.isArray(baseOpts.critParts) ? baseOpts.critParts : undefined
    };
    const shotOf = gear => {
      const cfg = buildCfg(Object.assign({}, baseOpts, { gearPanel: gear }));
      const w = E.singleShot(cfg, skillId, Object.assign({}, common, { critHit: 0 }));
      const c = E.singleShot(cfg, skillId, Object.assign({}, common, { critHit: 1 }));
      const e = E.singleShot(cfg, skillId, common);
      const ele = (e.ab && e.ab.ele) || cfg.element;
      return {
        white: w.hz.total, crit: c.hz.total, expected: e.hz.total,
        weaponDamage: e.agg.weaponDamage, cc: e.agg.cc, cd: e.agg.cd,
        primary: e.agg[(D.CLASSES[cfg.classKey] || {}).stat] || 0,
        attackSpeed: e.agg.as, allDmg: e.agg.all, eleDmg: e.agg[ele] || 0,
        // 生命/护甲/魔抗是面板字段，不在 agg 里（agg 的 armor/mr 是敌人减伤上下文）
        maxHealth: gear.maxHealth || 0, armor: gear.armor || 0, mr: gear.mr || 0
      };
    };
    const shotCur = shotOf(gearCur);
    const shotCand = shotOf(gearCand);
    const diff = (a, b) => {
      const out = {};
      for (const k of ['white', 'crit', 'expected', 'weaponDamage', 'cc', 'cd', 'primary', 'attackSpeed', 'allDmg', 'eleDmg', 'maxHealth', 'armor', 'mr'])
        out[k] = (Number(b[k]) || 0) - (Number(a[k]) || 0);
      return out;
    };
    const pct = (a, b) => {
      const f = (x, y) => x ? (y / x - 1) * 100 : 0;
      return { white: f(a.white, b.white), crit: f(a.crit, b.crit), expected: f(a.expected, b.expected) };
    };
    const sk = list.find(x => x.id === skillId) || {};
    const rd = v => Math.round(v);
    return {
      slotId,
      skill: { id: skillId, name: sk.name, group: sk.groupLabel, ele: sk.ele },
      current: { name: cur.name || '', gear: gearCur, shot: shotCur },
      candidate: { name: cand.name || '', uid: cand.uid || '', gear: gearCand, shot: shotCand },
      delta: diff(shotCur, shotCand),
      deltaPct: pct(shotCur, shotCand),
      rounded: {
        current: { white: rd(shotCur.white), crit: rd(shotCur.crit), expected: rd(shotCur.expected) },
        candidate: { white: rd(shotCand.white), crit: rd(shotCand.crit), expected: rd(shotCand.expected) },
        delta: { white: rd(shotCand.white - shotCur.white), crit: rd(shotCand.crit - shotCur.crit), expected: rd(shotCand.expected - shotCur.expected) }
      },
      warnings: Array.from(new Set(warnCur.concat(warnCand)))
    };
  },

  /** 单跳口径：这一发打多少（状态 0/1，不摊覆盖率） */
  calc(p) {
    const o = p || {};
    const cfg = buildCfg(o);
    const skills = E.skillList(o.classKey || 'warrior');
    const skillId = o.skillId && skills.some(s => s.id === o.skillId) ? o.skillId : (skills[0] && skills[0].id);
    if (!skillId) throw new Error('该职业没有可用技能');
    const r = E.singleShot(cfg, skillId, {
      states: o.states || undefined,
      critHit: (o.critHit === 0 || o.critHit === 1) ? o.critHit : undefined,
      stacks: (o.stacks == null || o.stacks === '') ? undefined : Number(o.stacks),
      chi: (o.chi == null || o.chi === '') ? undefined : Number(o.chi),
      near: (o.near == null || o.near === '') ? undefined : Number(o.near),
      triggers: (o.triggers && typeof o.triggers === 'object') ? o.triggers : undefined,
      critParts: Array.isArray(o.critParts) ? o.critParts : undefined,
      /* 施放次序型技能：第几次施放（1 基）。缺省 = 第 1 次（普通形态）。 */
      castIndex: (o.castIndex == null || o.castIndex === '') ? undefined : Number(o.castIndex)
    });
    const parts = r.hz.parts || [];
    /* hitZones 的 zones 就是第一段的乘区链（z.list），多段技能按段返回 */
    const zones = parts.length ? (parts[0].zones || []) : (r.hz.zones || []);
    return {
      total: r.hz.total,
      hits: r.hz.hits,
      perHit: r.hz.perHit,
      /* 施放次序：cycle = 每第几次施放换形态（null = 不是这类技能），empowered = 这一发是强化形态 */
      cycle: r.hz.cycle == null ? null : r.hz.cycle,
      empowered: !!r.hz.empowered,
      dot: r.dot ? { total: r.dot.total, dur: r.dot.dur, ticks: r.dot.ticks, ele: r.dot.ele, canCrit: r.dot.canCrit, stacks: r.dot.stacks } : null,
      triggers: (r.triggers || []).map(t => ({ id: t.id, kind: t.kind || 'legendary', name: t.name, why: t.why, active: !!t.active, reason: t.reason || '', total: t.total || 0, dur: t.dur, ticks: t.ticks, ele: t.ele })),
      /* 三件联动装备的联立推导结果：装备了却没给触发速率时，warnings 会原样带出，
         不静默按 0 也不暗摊覆盖率——桌面端把 warnings 显示出来，用户才知道要补哪几个输入。 */
      triggerChains: r.agg.triggerChains || null,
      cc: r.agg.cc,
      cd: r.agg.cd,
      weaponDamage: r.agg.weaponDamage,
      untouched: r.untouched,
      stacks: r.stacks,
      chi: r.chi,
      near: r.near,
      states: r.states,
      statesOn: r.statesOn,
      critHit: r.critHit,
      skill: { id: r.ab.id, name: r.ab.name, type: r.ab.type, ele: r.ab.ele, group: (skills.find(s => s.id === skillId) || {}).group },
      zones: zones.map(x => ({ id: x.id, name: x.name, mult: x.mult, note: x.note })),
      parts: parts.map(x => ({ ele: x.ele, pct: x.pct, value: x.value, crit: x.crit == null ? null : x.crit })),
      panel: {
        primary: r.agg[(D.CLASSES[cfg.classKey] || {}).stat] || 0,
        critChance: r.agg.cc, critDamage: r.agg.cd,
        attackSpeed: r.agg.as, allDmg: r.agg.all, ele: r.agg[r.ab.ele] || 0,
        strong: r.agg.strong || 0, special: r.agg.special || 0, basic: r.agg.basic || 0,
        dot: r.agg.dot || 0
      }
    };
  },

  /** 对拍卡：给「导入的真实角色 + 一个技能」，算出游戏里应当看到的白字 / 暴击 / 区间。
      这是唯一能确认「计算器 == 游戏」的路径：同一个角色、同一发、同一组状态，比一个数字。
      参数：{ save, skillId?, states?（10 个 0/1，缺省全关）, stacks?, element?, primaryType? } */
  calibrate(p) {
    const o = p || {};
    const s = METHODS.cfgFromSave({ save: o.save });
    const cfg = buildCfg({
      classKey: s.classKey,
      element: o.element || s.element,
      primaryType: o.primaryType || s.primaryType,
      gearPanel: s.gear,
      runes: s.runes,
      skillLevels: s.skillLevels,
      talents: {},
      buffs: { combat: '', util: '' }
    });
    const list = E.skillList(s.classKey);
    const skillId = o.skillId && list.some(x => x.id === o.skillId) ? o.skillId : (list[0] && list[0].id);
    if (!skillId) throw new Error('该职业没有可用技能');
    const sk = list.find(x => x.id === skillId) || {};

    /* 对拍要的是「可复现的干净条件」：默认十个状态全关，用户只需站在木桩前不挂任何 debuff */
    const states = {};
    for (const k of E.STATE_KEYS) states[k] = o.states && o.states[k] != null ? (o.states[k] ? 1 : 0) : 0;
    const stacks = (o.stacks == null || o.stacks === '') ? 0 : Number(o.stacks);
    const common = { states, stacks };

    const white = E.singleShot(cfg, skillId, Object.assign({ critHit: 0 }, common));
    const crit = E.singleShot(cfg, skillId, Object.assign({ critHit: 1 }, common));
    const exp = E.singleShot(cfg, skillId, common);

    /* 直伤有 ±10% 随机浮动（DoT 没有），所以「落在区间内」就算对上 */
    const SP = (D.MECHANICS && D.MECHANICS.spread) || { min: 0.9, max: 1.1 };
    const round = v => Math.round(v);
    return {
      classKey: s.classKey,
      hero: s.hero,
      level: s.level,
      skill: { id: skillId, name: sk.name, group: sk.groupLabel, ele: sk.ele, hits: white.hz.hits },
      states,
      stacks,
      weaponDamage: white.agg.weaponDamage,
      panel: { primary: white.agg[(D.CLASSES[s.classKey] || {}).stat] || 0, cc: white.agg.cc, cd: white.agg.cd },
      white: round(white.hz.total),
      whiteRange: [round(white.hz.total * SP.min), round(white.hz.total * SP.max)],
      crit: round(crit.hz.total),
      critRange: [round(crit.hz.total * SP.min), round(crit.hz.total * SP.max)],
      expected: round(exp.hz.total),
      hits: white.hz.hits,
      perHit: round(white.hz.perHit),
      warnings: s.warnings || []
    };
  },

  /** 全技能单发一览：同一套状态口径跑遍本职业全部技能（只做一次 aggregate） */
  allSkills(p) {
    const o = p || {};
    const cfg = buildCfg(o);
    const r = E.singleShotAll(cfg, {
      states: o.states || undefined,
      critHit: (o.critHit === 0 || o.critHit === 1) ? o.critHit : undefined,
      stacks: (o.stacks == null || o.stacks === '') ? undefined : Number(o.stacks)
    });
    return {
      rows: r.rows,
      weaponDamage: r.weaponDamage,
      untouched: r.untouched,
      stacks: r.stacks,
      statesOn: r.statesOn
    };
  },

  /** 只读：单跳「这一位值多少」。算数唯一实现是 Engine.singleShotStateCosts，这里只搬参数。
      两种入参：{ cfg, skillId, opts? } —— 直接把网页同一个 cfg 对象喂给引擎（B3 对拍用）；
      或者桌面端那套扁平参数（buildCfg 组装 + 平铺 states/critHit/stacks/chi/near）。
      结果原样返回（ok/costs/base），不加工、不缓存：缓存是 UI 事务。 */
  singleShotStateCosts(p) {
    const o = p || {};
    const cfg = (o.cfg && typeof o.cfg === 'object') ? o.cfg : buildCfg(o);
    const cls = (cfg && cfg.classKey) || o.classKey || 'warrior';
    const skills = E.skillList(cls);
    const skillId = (o.skillId == null || o.skillId === '') ? (skills[0] && skills[0].id) : o.skillId;
    /* 给了技能就必须真的属于当前职业：静默换成第一个会「选了 A 却看到 B 的代价」，
       桌面端切职业时缓存里的旧 id 正好会踩到这一脚。 */
    if (o.skillId != null && o.skillId !== '' && !skills.some(s => s.id === o.skillId)) {
      const dead = {};
      for (const k of E.STATE_KEYS) dead[k] = { pct: null, before: null, after: null, on: true };
      return {
        ok: false, reason: 'no-skill', skillId: String(o.skillId), states: {}, base: null, costs: dead,
        message: '这个技能不属于当前职业（' + cls + '），先重选一个技能再看这一发的代价'
      };
    }
    if (!skillId) throw new Error('该职业没有可用技能');
    const src = (o.opts && typeof o.opts === 'object') ? o.opts : o;
    return E.singleShotStateCosts(cfg, skillId, {
      states: src.states || undefined,
      critHit: (src.critHit === 0 || src.critHit === 1) ? src.critHit : undefined,
      stacks: (src.stacks == null || src.stacks === '') ? undefined : Number(src.stacks),
      chi: (src.chi == null || src.chi === '') ? undefined : Number(src.chi),
      near: (src.near == null || src.near === '') ? undefined : Number(src.near)
    });
  },

  ping() { return { pong: Date.now() }; }
};

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const s = line.trim();
  if (!s) return;
  let req;
  try { req = JSON.parse(s); } catch (e) {
    process.stdout.write(JSON.stringify({ id: null, ok: false, error: 'JSON 解析失败: ' + e.message }) + '\n');
    return;
  }
  const id = req.id == null ? null : req.id;
  try {
    const fn = METHODS[req.method];
    if (!fn) throw new Error('未知方法: ' + req.method);
    const result = fn(req.params || {});
    process.stdout.write(JSON.stringify({ id, ok: true, result }) + '\n');
  } catch (e) {
    process.stdout.write(JSON.stringify({ id, ok: false, error: String((e && e.message) || e) }) + '\n');
  }
});
rl.on('close', () => process.exit(0));
process.stdout.write(JSON.stringify({ id: 0, ok: true, event: 'ready', result: { version: D.VERSION.game } }) + '\n');
