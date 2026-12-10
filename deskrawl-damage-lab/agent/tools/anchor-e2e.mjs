#!/usr/bin/env node
/* 端到端实测锚点（anchor）：拿「游戏里真实打出的飘字」去校引擎，不是校文档。
   与 reconcile.mjs 的分工：
     - reconcile.mjs 守「代码/文档是否还和 claims 一致」（内部一致）
     - 本文件守「模型是否还原游戏手感」（外部一致）—— 它才是防「模型自洽但错」的那道闸
   每条锚点必须写：输入（面板可读值）、实测区间、出处。判定用**区间**，不用单点：
   游戏有 ±10% 逐发浮动（R01），单点比对只会被浮动误杀。
   用法：
     node deskrawl-damage-lab/agent/tools/anchor-e2e.mjs          # 打印摘要，不达标 exit 1
     node deskrawl-damage-lab/agent/tools/anchor-e2e.mjs --json
   新增锚点规则（重要）：
     - 只收「能一票否决若干假说」的实测，不收随手截图（单点无法区分浮动与错算）
     - inputs 里不许出现引擎推导值，只能是面板/武器卡上能直接读到的数
     - 记 measured 原区间，不记你「觉得应该」的数
*/
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LAB = path.resolve(HERE, '..', '..');
const argv = process.argv.slice(2);
const asJson = argv.includes('--json');

/* 装载引擎：与 reconcile.mjs / calc.mjs 同一条路径，跑的就是产品代码 */
const ctx = { console };
vm.createContext(ctx);
vm.runInContext('var window = globalThis;', ctx);
for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js', 'engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(LAB, f), 'utf8'), ctx, { filename: f });
}
const E = ctx.window.Engine;

/* 单跳视图必须把「对敌状态」全关：训练假人不减速、不易伤、不流血。
   引擎默认把状态当成立（单跳=全开上限），不关会把武器卡的
   +32.5% 对减速 / +32.1% 对易伤 白算进去。 */
const statesOff = () => {
  const o = {};
  (E.STATE_KEYS || []).forEach(k => { o[k] = false; });
  return o;
};

const flat = extra => Object.assign({
  name: 'anchor',
  main: 0, cc: 0, cd: 150, as: 0, all: 0,
  eleBonus: { physical: 0, fire: 0, cold: 0, lightning: 0, poison: 0, arcane: 0 },
  typeBonus: { basic: 0, strong: 0, special: 0 },
  vsBonus: {}, manaMax: 0, regen: 0, costRed: 0, flat: 0, dps: 0,
  speed: 1.0, weaponDamage: 64
}, extra || {});

const ANCHORS = [
  {
    id: 'A01',
    date: '2026-12-11',
    title: '33 级武僧 · 怒拳 7 级 · 训练假人',
    source: '项目手册/核查/实测锚点-2026-12-11-33级怒拳.md',
    /* 输入全部来自面板/武器卡直读：
       武器卡 64 伤害 0.97 速度 62.1 DPS；角色页 敏捷 10 / 物理伤害 25% / 攻击速度加成 100% / 暴击几率 10% / 暴击伤害 150%；
       技能面板 怒拳 7 级 98%；武器卡主词条 对减速 +32.5% / 对易伤 +32.1% / 特殊技能 22.9%（后三条在对假人时不生效）。 */
    inputs: {
      classKey: 'monk', level: 33,
      gear: flat({
        name: '实测 33 级', main: 10, cc: 10, cd: 150, as: 100,
        eleBonus: { physical: 25, fire: 0, cold: 0, lightning: 0, poison: 0, arcane: 0 },
        vsBonus: { vulnerable: 32.1, slowed: 32.5 },
        typeBonus: { basic: 0, strong: 0, special: 22.9 },
        speed: 0.97, weaponDamage: 64, manaMax: 100
      }),
      skillLevels: { m_fist: 7 },
      enemy: { level: 1, armor: 0 }
    },
    skill: 'm_fist',
    measured: { nonCrit: [77, 93], crit: [191, 232], note: '每类 6–8 发，取区间' },
    /* 允许偏差：实测中值为 85 / 211.5，模型算 86.24 / 215.6 → 1.5% / 1.9%。
       阈值 5% 是「不是同一个模型」与「浮动没采样满」的分界。 */
    tolerance: 0.05
  }
];

const mid = r => (r[0] + r[1]) / 2;
const results = [];

for (const a of ANCHORS) {
  const states = statesOff();
  const opts = { states, critHit: 0 };
  const nonCrit = E.singleShot(a.inputs, a.skill, opts).hz.total;
  const crit = E.singleShot(a.inputs, a.skill, Object.assign({}, opts, { critHit: 1 })).hz.total;
  const expNon = mid(a.measured.nonCrit), expCrit = mid(a.measured.crit);
  const dNon = Math.abs(nonCrit - expNon) / expNon;
  const dCrit = Math.abs(crit - expCrit) / expCrit;
  results.push({
    id: a.id, title: a.title, date: a.date, source: a.source,
    skill: a.skill, measured: a.measured,
    model: { nonCrit, crit },
    dev: { nonCrit: dNon, crit: dCrit },
    tolerance: a.tolerance,
    ok: dNon <= a.tolerance && dCrit <= a.tolerance
  });
}

if (asJson) {
  console.log(JSON.stringify(results, null, 2));
} else {
  const pct = x => (x * 100).toFixed(1) + '%';
  for (const r of results) {
    console.log(`${r.id} ${r.title}  [${r.date}]`);
    console.log(`   实测  非暴击 ${r.measured.nonCrit[0]}–${r.measured.nonCrit[1]} · 暴击 ${r.measured.crit[0]}–${r.measured.crit[1]}（${r.measured.note || ''}）`);
    console.log(`   模型  非暴击 ${r.model.nonCrit.toFixed(2)}  偏差 ${pct(r.dev.nonCrit)} | 暴击 ${r.model.crit.toFixed(2)}  偏差 ${pct(r.dev.crit)}（阈值 ${pct(r.tolerance)}）`);
    console.log(`   ${r.ok ? '✅ 通过' : '❌ 不符'}   出处 ${r.source}`);
  }
  const bad = results.filter(x => !x.ok);
  console.log(`\n锚点 ${results.length - bad.length}/${results.length} 通过`);
  if (bad.length) process.exit(1);
}
