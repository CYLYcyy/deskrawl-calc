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

const PRIMARY = { warrior: 'strength', sorcerer: 'intelligence', hunter: 'dexterity', monk: 'dexterity' };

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
  if (!rar || AF.RARITY_MODEL[rar]) return;
  warnOnce('rarity:' + rar, '[bridge] 未知稀有度 "' + rar + '" 不在 affix.js RARITY_MODEL 里，引擎会按传奇处理');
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
    slots.push({
      key, slot,
      rarity: s.rarity || 'legendary',
      divineId: s.divineId || undefined,
      roll: isFinite(Number(s.roll)) ? Number(s.roll) : 1,
      main: nums(s.main),
      secondary: nums(s.secondary),
      none,
      ...(leg && !none ? { leg } : {}),
      ...(gems.length ? { gems } : {})
    });
  }
  return {
    name: typeof raw.name === 'string' ? raw.name : '自定义 12 件',
    ilvl: Math.max(1, Math.min(1000, Number(raw.ilvl) || 700)),
    rarity: raw.rarity || 'legendary',
    roll: isFinite(Number(raw.roll)) ? Number(raw.roll) : 1,
    classKey: raw.classKey || undefined,
    element: raw.element || undefined,
    slots
  };
}

/** 组装一份完整的 cfg（与 web 页 cfg() 同构；差别只在没接 minion/gems 编辑） */
function buildCfg(p) {
  const o = p || {};
  const classKey = D.CLASSES[o.classKey] ? o.classKey : 'warrior';
  const element = (D.ELEMENTS && D.ELEMENTS[o.element]) ? o.element : DEFAULT_ELEMENT[classKey];
  const primaryType = o.primaryType || PRIMARY[classKey];
  /* 内存导入的 7 个属性池是游戏最终值（已含装备/符文/天赋/巅峰/转化）。
     桌面端在 cfgFromMemory 后给会话打 poolsFinal 标记——之后每次 calc 都带着它：
     runes/talents 只用于界面展示，绝不能再叠进引擎，否则符文属性与天赋会被算两遍。 */
  const poolsFinal = o.poolsFinal === true;
  const ilvl = Math.max(1, Math.min(1000, Number(o.ilvl) || 700));
  /* 装备来源：客户端带着自己编辑过的 gearBuild 就用它（装备页就是从这里落地的），
     没有就按「装分 + 稀有度」生成一套传奇怪，保证任何调用方都能算。 */
  warnUnknownRarity(o.rarity);
  const given = sanitizeGearBuild(o.gearBuild);
  /* 存档导入：装备数值取自游戏存档，是游戏自己算的那一份，重算只会漂。
     所以走面板通道（cfg.gear），并把 gearBuild 清空——两者加算，同时给会双计。 */
  const panel = (o.gearPanel && typeof o.gearPanel === 'object') ? o.gearPanel : null;
  const built = panel ? { gearBuild: null }
    : (given ? { gearBuild: given } : AF.buildFullGear(ilvl, o.rarity || 'legendary', classKey, element, primaryType, 1));
  /* 宝石：装备页把宝石存在 slots[].gems（每孔一个），引擎只认 cfg.gems 这个平铺表。
     显式 o.gems 优先（调用方按槽位指定时以它为准），没被覆盖的槽位才用台账里的。
     这里不替引擎删「未穿槽位」——engine.js gemsToMods 的 worn 判定是唯一出口。 */
  const gems = {};
  if (built.gearBuild) {
    for (const sl of built.gearBuild.slots) {
      if (sl.gems && sl.gems.length) gems[sl.slot] = sl.gems.slice();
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
  const cfg = {
    classKey, element, primaryType,
    // gearBuild 生效时 cfg.gear 只放「装备之外」的面板基数
    gear: Object.assign({}, E.BASE_GEAR, panel || {}),
    gearBuild: built.gearBuild,
    gems: Object.keys(gems).length ? gems : null,
    skills: o.skills || {}, talents: poolsFinal ? {} : (o.talents || {}), skillLevels: o.skillLevels || {},
    runes: poolsFinal ? [] : (o.runes || {}),
    setId: null, setCount: 0,
    legendaries,
    minionId: null, minionLevel: 10, minionReins: false, minionGear: 'none',
    brittleStacks: Number(o.brittleStacks) || 0,
    brittleZone: o.brittleZone || 'crit',
    reckoningStacks: Number(o.reckoningStacks) || 0,
    // 引擎只认 'multiplicative'（engine.js takenMultiplier）；这里做命名归一，
    // 不要把 'multiply' 直接透传——那会让「相乘」档静默退化成加算。
    // 默认相乘（易伤/静电各自独立乘区，用户 2026-11-21 裁决）；只有显式要加算才退回
    takenMode: (o.takenMode === 'additive' || o.takenMode === 'add') ? 'additive' : 'multiplicative',
    enemy: enemyOf(o.enemyId),
    vulnUptime: 0.45,
    gcd: 0.45,
    buffs: { combat: (o.buffs && o.buffs.combat) || '', util: (o.buffs && o.buffs.util) || '' }
  };
  if (o.autoTalents && !poolsFinal) {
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
      o.rarity || 'legendary', classKey, element, primaryType, 1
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
     桌面端原来在 RunesView 里重算 base+(lv-1)*per，是真源漂移，这里把它收回引擎。 */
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
      /* 引擎「实际算到了什么」：取并集而不是交集。旧实现要求 baseline 里也有这个键，
         于是 maxHealth/armor/magicResist 这类「零构筑里根本不存在」的键被整体丢弃；
         vs.* 是对象、被 typeof 判断挡掉，导致对减速/对易伤类符文一行都不显示。
         两者叠加的后果：241 枚符文里有 112 枚少报、37 枚空白（桌面符文页只剩技能等级一条）。 */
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
        id: n.id, name: n.name, max: n.max, text: n.text, mods: n.mods || {}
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

    /* 符文：ItemName 就是 runes.js 的 id（LegendaryRune_Xxx），等级在物品条目里。
       注意等级字段是 SavedRegistryEntry.RuneLevel（+0x3C，1..6），不是 UpgradeLevel（装备强化用，符文恒 0）。
       旧实现只读 UpgradeLevel 导致所有符文等级恒为 1（技能等级授予少算、属性按 1 级算）。 */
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
      重新聚合成 7 个 Dictionary 池——池才是游戏面板的唯一事实（见 01 §2.3）。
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

    /* 属性转换（01 §2.3.2）：SourceStat 面板值 × Fraction 加到 TargetStat 的平坦层。
       真源表由 truth/memory-map.json 提供（C# 侧嵌入程序集后原样传进来）。
       条件型转换（RequiredStatus 非空）活读判断不了是否生效，跳过并留痕。 */
    const convAdd = {};
    const talentPts = {};
    if (liveTalents.length) {
      liveTalents.forEach(t => { if (t && t.name) talentPts[t.name] = Number(t.points) || 0; });
    } else {
      (save.AllocatedTalents || []).forEach(t => { if (t && t.TalentName) talentPts[t.TalentName] = Number(t.Points) || 0; });
    }
    const equippedSet = {};
    if (useLiveEq) liveEq.forEach(e => { if (e && e.name) equippedSet[e.name] = true; });
    else (save.EquipmentSlots || []).forEach(s => { if (s && s.ItemName) equippedSet[s.ItemName] = true; });
    const convs = m.conversions || {};
    const valFinal = id => ((base[id] || 0) + (flat[id] || 0) + (convAdd[id] || 0)) * (1 + (pct[id] || 0));
    for (const c of (convs.talents || [])) {
      const pts = talentPts[c.talent] || 0;
      if (!pts) continue;
      if (c.requiredStatus) { warnings.push('属性转换 ' + c.talent + '（' + c.sourceName + '→' + c.targetName + '）带条件状态 ' + c.requiredStatus + '，活读判断不了是否生效，已跳过'); continue; }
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
    /* 棱彩之心（Player.poh，01 §2.3.4）：只乘「五种非物理元素里最高的一项」，物理不参与。
       这个倍率不在池里（走 Final 出口 Player.boh），所以在这里补上；不传 legendaries 防双计。 */
    const poh = Number(m.pohEleBonus != null ? m.pohEleBonus : m.highestEleBonus) || 0;
    if (poh > 0 && !m.pohDisabled) {
      let bestK = null, bestV = 0;
      ['fire', 'cold', 'lightning', 'poison', 'arcane'].forEach(k => { if (eleBonus[k] > bestV) { bestV = eleBonus[k]; bestK = k; } });
      if (bestK && bestV > 0) eleBonus[bestK] = bestV * (1 + poh);
    }

    const mainVal = F(mainStatId);
    const gear = {
      /* all(全伤%) = Stat65（池 65 存小数，×100 成百分点）；flat(平伤) = Stat3（池 3 已是百分点数值 101.0，与武器白字同层相加，不再除 100） */
      main: mainVal, cc: P(4), cd: P(5), as: P(6), all: P(65), flat: F(3),
      cdr: P(13), dot: P(62), manaMax: F(14), regen: F(47), costRed: P(37),
      weaponDamage: F(20) > 0 ? F(20) : null,
      speed: F(21) > 0 ? F(21) : 1.0,
      eleBonus,
      typeBonus: { basic: P(33), strong: P(34), special: P(61) },
      vsBonus: { healthy: P(29), injured: P(30), slowed: P(31), elite: P(32), vulnerable: P(40),
        distant: P(58), bleeding: P(45), poisoned: P(46), burning: P(63), immobilized: 0 },
      /* 引擎这两项只认 gear.other（engine.js statsFromCfg 合并「荆棘」「闪避」） */
      other: { '荆棘': F(39), '闪避': P(22) },
      hpPct: P(42),
      armor: F(8),
      /* 魔抗 = (池9 + 主属性面板值) × (1 + 池9%)；01 §2.3.3 第 ⑤ 条 */
      mr: ((flat[9] || 0) + (convAdd[9] || 0) + mainVal) * (1 + (pct[9] || 0)),
      /* 生命 = (BaseMaxHealth + 池7) × (1 + 池42)；42 是 MaxHealthPercent 不是 7 */
      maxHealth: ((base[7] || 0) + (flat[7] || 0) + (convAdd[7] || 0)) * (1 + F(42)),
      lifeOnHit: Number(bases.lifeOnHit) || 0
    };
    if (gear.weaponDamage == null) gear.dps = 0;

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
         RunesView 只按 RUNES 的 id 认槽位；runeById 已按 id 和 name 双查，能对上就落 canonical id，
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
        equipped.push({
          slotId, name: e.name || '', slot: slotNum[slotId] || Number(e.equipSlotType) || 0,
          uid: e.uid || '', itemType: e.itemType || 0, equipSlotType: e.equipSlotType || 0,
          ilvl: g ? g.itemLevel : null, rarity: g ? g.rarityId : null, rarityName: g ? g.rarity : '',
          equipSlotName: slotNameByType[Number(e.equipSlotType) || 0] || slotId,
          ancient: !!(g && g.isAncient), blackMist: !!(g && g.isBlackMist),
          socket: (g && g.socketCount) || 0, mods: (g && g.modifiers ? g.modifiers.length : 0),
          modifiers: (g && Array.isArray(g.modifiers) ? g.modifiers : []).map(m => ({
            stat: Number(m && m.stat) || 0, type: Number(m && m.type) || 0, value: Number(m && m.value) || 0
          })),
          upgradeLevel: g ? g.upgradeLevel : null, runeLevel: g ? g.runeLevel : null,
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
    const talentList = liveTalents.map(t => ({ name: t.name || '', points: Number(t.points) || 0 }));
    const paragonList = liveParagon.map(p => ({ stat: Number(p.stat) || 0, points: Number(p.points) || 0 }))
      .concat((save.ParagonStats || []).filter(p => !liveParagon.length).map(p => ({ stat: Number(p.Stat) || 0, points: Number(p.Points) || 0 })));
    return {
      classKey: cls.key, hero: m.hero || save.SelectedHero || '',
      level: Number(m.level != null ? m.level : save.Level) || 0,
      element, primaryType: PRIMARY[cls.key],
      gear, gearBuild: null,
      skillLevels, runes: [], runeDisplay, equipped,
      skills: skillsSeen,
      equips: equipped,
      inventory, storage,
      talents: {},
      talentList, paragon: paragonList,
      importInfo,
      warnings,
      note: '角色数值直接取自游戏活进程的 7 个属性池（含属性转换），不是从存档词条重算；'
        + '装备/背包/仓库/符文/天赋/巅峰/技能读自活单例（不依赖存档落盘）。'
        + '不再叠加 gearBuild / 天赋 / 符文属性 / 巅峰（它们的效果已在池里），符文仅补技能等级授予。'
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
