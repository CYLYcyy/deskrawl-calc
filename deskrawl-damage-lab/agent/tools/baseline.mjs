#!/usr/bin/env node
/**
 * DPS / 单跳回归基准 —— 改动前后对比用。
 *
 * 用法：
 *   node agent/tools/baseline.mjs --save baseline-before.json     # 存基线
 *   node agent/tools/baseline.mjs --compare baseline-before.json  # 与基线对比
 *   node agent/tools/baseline.mjs                                  # 直接打印
 *
 * 记录四类锚点：
 *   1. 四职业标准配置的周期 DPS / 循环 / 伤害构成
 *   2. 全部多段 / 引导 / 双元素技能的「冷启动」单跳（不预热 findAb）
 *   3. 同一引导技能「预热后」单跳（暴露 _prep 全局副作用）
 *   4. s_storm 在 count=1/2/3 下的 DPS（暴露目标数×段数双计数）
 *
 * 所有配置为固定值，不依赖随机；duration=60，dt=0.05。
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');

function freshEngine() {
  const ctx = { console };
  vm.createContext(ctx);
  vm.runInContext('var window = globalThis;', ctx);
  for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js', 'engine.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
  }
  return { E: ctx.Engine, D: ctx.DESKRAWL_DATA };
}

const { E, D } = freshEngine();

const CLASS_UI = {
  warrior: { element: 'fire', skills: { basic: 'w_val', strong: 'w_flame', special1: 'w_hook', special2: 'w_molten' } },
  sorcerer: { element: 'lightning', skills: { basic: 's_electro', strong: 's_storm', special1: 's_orb', special2: 's_elemental' } },
  hunter: { element: 'physical', skills: { basic: 'h_poison', strong: 'h_steady', special1: 'h_trap', special2: 'h_shock' } },
  monk: { element: 'lightning', skills: { basic: 'm_fist', strong: 'm_judgment', special1: 'm_orbs', special2: 'm_twin' } }
};

function cfgOf(classKey, overrides = {}) {
  const u = CLASS_UI[classKey];
  return Object.assign({
    classKey, element: u.element, primaryType: 'strong',
    gear: Object.assign({}, E.GEAR_PRESETS.mid), gearBuild: null, gems: null,
    skills: Object.assign({}, u.skills), talents: {},
    setId: null, setCount: 0, legendaries: [],
    minionId: null, minionLevel: 10, minionReins: false, minionGear: 'none',
    electroStacks: 0, brittleStacks: 0, brittleZone: 'crit', reckoningStacks: 0,
    enemy: {
      hp: 2e7, armor: 0, mr: 0, count: 1, elite: false, distant: false,
      healthyUptime: 0.2, injuredUptime: 0.2, slowedUptime: 0, immobilizedUptime: 0, critDR: 0
    },
    vulnUptime: 0.45, gcd: 0.45
  }, overrides);
}

const r6 = n => +Number(n).toFixed(6);

function allAbilities() {
  const out = [];
  for (const [clsKey, cls] of Object.entries(D.CLASSES)) {
    for (const ab of [...(cls.basics || []), ...(cls.strongs || []), ...(cls.specials || [])]) {
      out.push({ clsKey, ab });
    }
  }
  return out;
}

function collect() {
  const out = { version: D.VERSION && D.VERSION.game, classes: {}, singleHitCold: {}, singleHitWarm: {}, multiTarget: {}, metadata: {} };

  // 1. 四职业周期 DPS
  for (const classKey of Object.keys(CLASS_UI)) {
    const r = E.simulate(cfgOf(classKey), { duration: 60, lite: true });
    out.classes[classKey] = {
      dps: r6(r.dps), cycle: r6(r.cycle), casts: r.casts,
      breakdown: Object.fromEntries(Object.entries(r.breakdown).map(([k, v]) => [k, { dmg: r6(v.dmg), hits: v.hits, casts: v.casts }]))
    };
  }

  // 2. 冷启动单跳：全新 vm 上下文，逐个技能独立查（避免 _prep 交叉污染）
  const multi = allAbilities().filter(({ ab }) => ab.hits || ab.channel || ab.extra || ab.extraElement || ab.splash);
  for (const { clsKey, ab } of multi) {
    const fresh = freshEngine();
    const c = cfgOf(clsKey);
    // 必须用同一上下文里的技能对象，findAb 修改才能命中同一个实例
    const localAb = findLocalAb(fresh.D, clsKey, ab.id);
    const agg = fresh.E.aggregate(c);
    const z = fresh.E.hitZones(agg, localAb, {
      elite: true, armor: 0, mr: 0, enemyLevel: 70, critDR: 0,
      healthyUptime: 1, injuredUptime: 1, slowedUptime: 1, immobilizedUptime: 1,
      distant: 1, count: 1, vulnUptime: 1, electroStacks: 10, brittleStacks: 0, brittleZone: 'crit'
    });
    out.singleHitCold[ab.id] = {
      clsKey, name: ab.name, dataHits: ab.hits || null,
      channel: ab.channel || null, extra: ab.extra || null,
      extraElement: ab.extraElement || null, splash: ab.splash || null,
      hits: z.hits, perHit: r6(z.perHit), total: r6(z.total),
      parts: (z.parts || []).map(p => ({ ele: p.ele, pct: r6(p.pct), value: r6(p.value) }))
    };
  }

  // 3. 预热后单跳：同一上下文中先对该技能调 findAb（对照 _prep 副作用）
  for (const { clsKey, ab } of multi) {
    const e = freshEngine();
    const c = cfgOf(clsKey);
    const cls = e.D.CLASSES[clsKey];
    const localAb = findLocalAb(e.D, clsKey, ab.id);
    for (const key of ['basics', 'strongs', 'specials']) {
      if ((cls[key] || []).some(x => x.id === ab.id)) { e.E.findAb(cls, ab.id, key); break; }
    }
    const agg = e.E.aggregate(c);
    const z = e.E.hitZones(agg, localAb, {
      elite: true, armor: 0, mr: 0, enemyLevel: 70, critDR: 0,
      healthyUptime: 1, injuredUptime: 1, slowedUptime: 1, immobilizedUptime: 1,
      distant: 1, count: 1, vulnUptime: 1, electroStacks: 10
    });
    out.singleHitWarm[ab.id] = { hits: z.hits, total: r6(z.total) };
  }

  // 4. 多目标放大（s_storm / h_knife 待实测，仅记录当前行为）
  for (const sk of ['s_storm', 'h_knife', 'h_twin']) {
    out.multiTarget[sk] = {};
    for (const count of [1, 2, 3]) {
      const c = cfgOf('sorcerer', {
        skills: { basic: 'none', strong: sk, special1: '', special2: '' },
        enemy: { hp: 2e7, armor: 0, mr: 0, count, elite: false, distant: false, healthyUptime: 0.2, injuredUptime: 0.2, slowedUptime: 0, immobilizedUptime: 0, critDR: 0 }
      });
      // h_knife / h_twin 属 hunter，换 classKey
      if (sk.startsWith('h_')) { c.classKey = 'hunter'; c.element = 'physical'; }
      const r = E.simulate(c, { duration: 60, lite: true });
      out.multiTarget[sk][count] = { dps: r6(r.dps), casts: r.casts };
    }
  }

  out.metadata = {
    createdAt: new Date().toISOString(),
    dt: 0.05, duration: 60,
    note: '冷启动单跳使用独立 vm 上下文，避免 _prep 全局副作用；预热后为同上下文 simulate 后再查。'
  };
  return out;
}

function findLocalAb(D, clsKey, id) {
  const cls = D.CLASSES[clsKey];
  for (const key of ['basics', 'strongs', 'specials']) {
    const a = (cls[key] || []).find(x => x.id === id);
    if (a) return a;
  }
  return null;
}

const data = collect();
const argv = process.argv.slice(2);
const arg = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };

/* 路径基于 cwd 解析（Skill 从仓库根加载）；若 cwd 下找不到则回退到脚本根目录，
   兼容从 deskrawl-damage-lab/ 内运行的旧用法。 */
function resolveArg(p) {
  const fromCwd = path.resolve(process.cwd(), p);
  if (fs.existsSync(fromCwd) || p.startsWith('/') || p.includes('\\')) return fromCwd;
  return path.resolve(root, p);
}

if (arg('--save')) {
  const f = resolveArg(arg('--save'));
  fs.writeFileSync(f, JSON.stringify(data, null, 2) + '\n');
  console.log('saved: ' + f);
} else if (arg('--compare')) {
  const f = resolveArg(arg('--compare'));
  const before = JSON.parse(fs.readFileSync(f, 'utf8'));
  const diffs = [];
  const walk = (a, b, pathStr) => {
    if (typeof a === 'number' && typeof b === 'number') {
      if (Math.abs(a - b) > 1e-4) diffs.push({ path: pathStr, before: a, after: b });
    } else if (a && b && typeof a === 'object' && typeof b === 'object') {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (k === 'createdAt') continue;
        walk(a[k], b[k], pathStr ? `${pathStr}.${k}` : k);
      }
    } else if (JSON.stringify(a) !== JSON.stringify(b)) {
      diffs.push({ path: pathStr, before: a, after: b });
    }
  };
  walk(before, data, '');
  console.log(`diffs: ${diffs.length}`);
  for (const d of diffs.slice(0, 80)) {
    const pct = typeof d.before === 'number' && d.before ? ` (${((d.after / d.before - 1) * 100).toFixed(2)}%)` : '';
    console.log(`  ${d.path}: ${JSON.stringify(d.before)} -> ${JSON.stringify(d.after)}${pct}`);
  }
  if (diffs.length > 80) console.log(`  ... and ${diffs.length - 80} more`);
} else {
  console.log(JSON.stringify(data, null, 2));
}
