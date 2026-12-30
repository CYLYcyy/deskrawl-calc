// 技能「伤害结构」对账：truth/ability-parts.json（真源 AbilityData 的实例分解）↔ engine/data.js。
//
// 为什么需要它：pct 只记「一次施放对主目标」的倍率，会把三类结构抹平——
//   · 多段/多元素（烈焰雷电 = 闪电 87.5% + 火 78%，两个独立实例）
//   · 按施放次序替换（三重击/震地击/气弹 = 每第 3 次换成强化形态）
//   · 主目标 + 粒子溅射（圣裁之击 = 主 508%，周围 136%）
// 旧门禁 ability-pct 只比「等于任意一段」，所以 m_three/m_seismic 把强化值当每次值也能过。
//
//   node tools/check-ability-parts.mjs           # 打印对账表
//   node tools/check-ability-parts.mjs --check   # 有冲突则 exit 1
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { ABILITY_MAP } from '../engine/ability-map.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const TRUTH = path.join(ROOT, 'truth/ability-parts.json');

const ctx = vm.createContext({ window: {} });
vm.runInContext('var window = globalThis;', ctx);
for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine', f), 'utf8'), ctx);
}
const D = ctx.window.DESKRAWL_DATA;
const truth = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));
const bySo = new Map(truth.abilities.map((r) => [r.so, r]));

const find = (id) => {
  for (const ck of ['warrior', 'sorcerer', 'hunter', 'monk']) {
    const c = D.CLASSES[ck];
    for (const g of ['basics', 'strongs', 'specials']) {
      const s = c[g].find((x) => x.id === id);
      if (s) return s;
    }
  }
  return null;
};

const near = (a, b) => Math.abs(a - b) <= 0.01;
const partsOf = (list) => (list || []).map((p) => ({ ele: p.ele, pct10: p.pct10 != null ? p.pct10 : p.pct }));
const structural = (t) => !!(t && (t.normal.length > 1 || t.splash || t.cycle));

const rows = [];
const problems = [];
const seenIds = new Set();

for (const [so, id] of Object.entries(ABILITY_MAP)) {
  const t = bySo.get(so);
  const s = find(id);
  if (!t) { problems.push(`${id}: truth 里没有 ${so}`); continue; }
  if (!s) { problems.push(`${id}: data.js 里找不到技能`); continue; }
  seenIds.add(id);
  const checks = [];

  // 显示名也必须等于 SO 真源名（与天赋同理：玩家/手册/UI 共用一套官方名，旧意译名不该在界面出现）
  if (s.name !== t.name) checks.push(`显示名 ${s.name} ≠ 真源 ${t.name}`);

  if (structural(t)) {
    // 普通施放：单段也要对拍（结构型技能最容易把强化值当每次值）
    if (t.normal.length === 1 && !(Array.isArray(s.parts) && s.parts.length)) {
      const p = t.normal[0];
      const pct10 = p.pct10 != null ? p.pct10 : p.pct;
      if (!near(s.pct, pct10)) checks.push(`普通倍率 ${s.pct} ≠ 真源 ${pct10}`);
      if (Math.abs((s.perLevel || 0) - (p.perLevel || 0)) > 0.01) checks.push(`普通每级 ${s.perLevel || 0} ≠ 真源 ${p.perLevel}`);
      if (s.ele !== p.ele) checks.push(`普通元素 ${s.ele} ≠ 真源 ${p.ele}`);
    }
    // 多段：data.js 必须用 parts 表达，且每段的元素/10 级倍率一致
    if (t.normal.length > 1) {
      if (!Array.isArray(s.parts) || s.parts.length !== t.normal.length) {
        checks.push(`多段：真源 ${t.normal.length} 段，data.js ${(s.parts || []).length} 段`);
      } else {
        t.normal.forEach((p, i) => {
          const q = s.parts[i];
          if (q.ele !== p.ele) checks.push(`第 ${i + 1} 段元素 ${q.ele} ≠ 真源 ${p.ele}`);
          const pct10 = p.pct10 != null ? p.pct10 : p.pct;
          if (!near(q.pct + 0, pct10)) checks.push(`第 ${i + 1} 段倍率 ${q.pct} ≠ 真源 ${pct10}`);
          if (Math.abs((q.perLevel || 0) - (p.perLevel || 0)) > 0.01) checks.push(`第 ${i + 1} 段每级 ${q.perLevel || 0} ≠ 真源 ${p.perLevel}`);
        });
      }
    }
    // 施放次序：every/mode/强化段逐位对拍
    if (t.cycle) {
      if (!s.cycle) checks.push(`缺 cycle（每 ${t.cycle.every} 次施放替换为强化形态）`);
      else {
        if (s.cycle.every !== t.cycle.every) checks.push(`cycle.every ${s.cycle.every} ≠ 真源 ${t.cycle.every}`);
        if ((s.cycle.mode || 'replace') !== t.cycle.mode) checks.push(`cycle.mode ${s.cycle.mode} ≠ 真源 ${t.cycle.mode}`);
        const tp = partsOf(t.cycle.parts);
        const sp = s.cycle.parts || [];
        if (sp.length !== tp.length) checks.push(`强化段数 ${sp.length} ≠ 真源 ${tp.length}`);
        tp.forEach((p, i) => {
          const q = sp[i];
          if (!q) return;
          if (q.ele !== p.ele) checks.push(`强化段 ${i + 1} 元素 ${q.ele} ≠ 真源 ${p.ele}`);
          if (!near(q.pct, p.pct10)) checks.push(`强化段 ${i + 1} 倍率 ${q.pct} ≠ 真源 ${p.pct10}`);
        });
      }
    }
    // 溅射：静态 splash 或 cycle.splash 都算
    if (t.splash && t.splash.length) {
      const tp = partsOf(t.splash);
      const sp = s.splash || (s.cycle && s.cycle.splash && s.cycle.splash[0]) || null;
      if (!sp) checks.push(`缺 splash（真源 ${tp.map((p) => p.pct10 + '%').join('/')}）`);
      else {
        if (sp.ele !== tp[0].ele) checks.push(`splash 元素 ${sp.ele} ≠ 真源 ${tp[0].ele}`);
        if (!near(sp.pct, tp[0].pct10)) checks.push(`splash 倍率 ${sp.pct} ≠ 真源 ${tp[0].pct10}`);
      }
    }
  }
  rows.push({ id, so, name: s.name, structural: structural(t), checks });
  checks.forEach((c) => problems.push(`${id}(${so}): ${c}`));
}

// 反向：data.js 里带结构字段的技能必须来自真源，不能手写一个没有出处的结构
for (const ck of ['warrior', 'sorcerer', 'hunter', 'monk']) {
  const c = D.CLASSES[ck];
  for (const g of ['basics', 'strongs', 'specials']) {
    for (const s of c[g]) {
      if ((s.cycle || (Array.isArray(s.parts) && s.parts.length) || s.splash) && !seenIds.has(s.id)) {
        problems.push(`${s.id}: data.js 有 parts/cycle/splash，但不在 ABILITY_MAP 里（没有真源对照）`);
      }
    }
  }
}

const mode = process.argv.includes('--check') ? 'check' : 'print';
if (mode === 'print') {
  for (const r of rows) {
    const mark = r.checks.length ? '✗' : (r.structural ? '✓ 结构' : '·');
    console.log(`${mark} ${r.id.padEnd(14)} ${r.name.padEnd(8)} ${r.so}`);
    r.checks.forEach((c) => console.log('    ' + c));
  }
  console.log(`\n${rows.length} 条映射：结构型 ${rows.filter((r) => r.structural).length} · 冲突 ${problems.length}`);
}
if (problems.length) {
  console.error('\n✗ 技能伤害结构与真源不符：');
  problems.forEach((p) => console.error('  - ' + p));
  if (mode === 'check') process.exit(1);
}
