#!/usr/bin/env node
/**
 * 桌面 GUI ↔ 引擎桥（JSON-RPC over stdio，一行一条 JSON）
 *
 * 桌面端（src/Desktop，WPF）不重写任何算法：起一个 node 子进程跑本文件，
 * 通过 stdin/stdout 收发 JSON。所有数值口径都落在 engine.js 的唯一实现里
 * （单跳 = E.singleShot），本文件只做「组装 cfg / 取数 / 排版无关的整理」。
 *
 * 请求： {"id":1,"method":"calc","params":{...}}
 * 响应： {"id":1,"ok":true,"result":{...}}  或  {"id":1,"ok":false,"error":"..."}
 *
 * 手测： echo '{"id":1,"method":"meta"}' | node deskrawl-damage-lab/bridge.mjs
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

/** 组装一份完整的 cfg（与 web 页 cfg() 同构；差别只在没接 minion/gems 编辑） */
function buildCfg(p) {
  const o = p || {};
  const classKey = D.CLASSES[o.classKey] ? o.classKey : 'warrior';
  const element = (D.ELEMENTS && D.ELEMENTS[o.element]) ? o.element : DEFAULT_ELEMENT[classKey];
  const primaryType = o.primaryType || PRIMARY[classKey];
  const built = AF.buildFullGear(
    Math.max(1, Math.min(1000, Number(o.ilvl) || 700)),
    o.rarity || 'legendary',
    classKey, element, primaryType, 1
  );
  const cfg = {
    classKey, element, primaryType,
    // gearBuild 生效时 cfg.gear 只放「装备之外」的面板基数
    gear: Object.assign({}, E.BASE_GEAR),
    gearBuild: built.gearBuild,
    gems: null,
    skills: {}, talents: {}, skillLevels: {}, runes: {},
    setId: null, setCount: 0,
    legendaries: [],
    minionId: null, minionLevel: 10, minionReins: false, minionGear: 'none',
    brittleStacks: Number(o.brittleStacks) || 0,
    brittleZone: o.brittleZone || 'crit',
    reckoningStacks: Number(o.reckoningStacks) || 0,
    takenMode: o.takenMode === 'multiply' ? 'multiply' : 'additive',
    enemy: enemyOf(o.enemyId),
    vulnUptime: 0.45,
    gcd: 0.45,
    buffs: { combat: (o.buffs && o.buffs.combat) || '', util: (o.buffs && o.buffs.util) || '' }
  };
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
      rarities: ['common', 'magic', 'rare', 'legendary', 'divine', 'ancient'],
      consumables: (D.CONSUMABLES || []).map(c => ({ id: c.id, name: c.name, slot: c.slot, kind: c.kind, dur: c.dur, text: c.text }))
    };
  },

  skills(p) {
    const classKey = (p && p.classKey) || 'warrior';
    return E.skillList(classKey);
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
      stacks: (o.stacks == null || o.stacks === '') ? undefined : Number(o.stacks)
    });
    const parts = r.hz.parts || [];
    /* hitZones 的 zones 就是第一段的乘区链（z.list），多段技能按段返回 */
    const zones = parts.length ? (parts[0].zones || []) : (r.hz.zones || []);
    return {
      total: r.hz.total,
      hits: r.hz.hits,
      perHit: r.hz.perHit,
      cc: r.agg.cc,
      cd: r.agg.cd,
      weaponDamage: r.agg.weaponDamage,
      untouched: r.untouched,
      stacks: r.stacks,
      states: r.states,
      statesOn: r.statesOn,
      critHit: r.critHit,
      skill: { id: r.ab.id, name: r.ab.name, type: r.ab.type, ele: r.ab.ele, group: (skills.find(s => s.id === skillId) || {}).group },
      zones: zones.map(x => ({ id: x.id, name: x.name, mult: x.mult, note: x.note })),
      parts: parts.map(x => ({ ele: x.ele, pct: x.pct, value: x.value })),
      panel: {
        primary: r.agg[(D.CLASSES[cfg.classKey] || {}).stat] || 0,
        critChance: r.agg.cc, critDamage: r.agg.cd,
        attackSpeed: r.agg.as, allDmg: r.agg.all, ele: r.agg[r.ab.ele] || 0,
        strong: r.agg.strong || 0, special: r.agg.special || 0, basic: r.agg.basic || 0,
        dot: r.agg.dot || 0
      }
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
