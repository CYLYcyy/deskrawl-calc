#!/usr/bin/env node
/* 对账器：拿 truth/claims.json 里每一条「我们怎么算」去真的跑一遍引擎，
   看它和 claims.json 里记的期望值是否一致，然后渲染成 VERIFICATION.md（生成物，勿手改）。

   设计原则（为什么要有这个文件）：
   - 手抄的常量表一定会漂。凡是能由脚本从引擎里读出来的，就不要写死在文档里。
   - probe 只做「结构/常量是否还如所记」的核对，不做「游戏事实是否正确」的判定 ——
     后者只能靠实测，由 claims.json 的 grade/status 字段记录。
   - 有 probe 且对不上的，直接 exit 1，让 CI 咬人。
   - 没 probe 的条目照样进表，只是不参与自动判定。
   - 每条必须写 site（规则在哪个文件的哪个函数）。落点也由脚本核对：文件要在、
     符号要在，否则「落点」只是空话。行号会漂，所以只认文件名 + 符号名。

   用法：
     node tools/reconcile.mjs            # 只打印摘要
     node tools/reconcile.mjs --md         # 打印 markdown
     node tools/reconcile.mjs --write      # 写回 VERIFICATION.md
     node tools/reconcile.mjs --only conflict
*/
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LAB = path.resolve(HERE, '..', 'engine');         // engine
const ROOT = path.resolve(LAB, '..');                 // 仓库根
const CLAIMS = path.join(ROOT, 'truth', 'claims.json');
const OUT = path.join(ROOT, 'VERIFICATION.md');

const argv = process.argv.slice(2);
const has = f => argv.includes(f);
const only = (() => { const i = argv.indexOf('--only'); return i >= 0 ? argv[i + 1] : null; })();

/* ---------- 装载引擎（与 calc.mjs 同一条路径，保证跑的就是产品代码） ---------- */
const ctx = { console };
vm.createContext(ctx);
vm.runInContext('var window = globalThis;', ctx);
for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js', 'engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(LAB, f), 'utf8'), ctx, { filename: f });
}
const D = ctx.window.DESKRAWL_DATA;
const E = ctx.window.Engine;
const AF = ctx.window.AffixMath;
const R = ctx.window.RuneData;
const scope = { D, E, AF, R, Math, JSON };

/* ---------- 跑 probe ---------- */
const data = JSON.parse(fs.readFileSync(CLAIMS, 'utf8'));
const rows = [];
let pass = 0, fail = 0, na = 0;
const noSite = [];
const noProbe = [];
const covered = [];
const badSite = [];
const noLedger = [];
const siteCache = new Map();

/* 未对齐（冲突/缺口/未验证）的条目，必须在 truth/unresolved.json 里登记（条目引用该编号）。
   未决只有一份机器台账；01 主题册只给领域摘要。 */
const UNRESOLVED = path.join(ROOT, 'truth', 'unresolved.json');
const unresolvedText = fs.existsSync(UNRESOLVED) ? fs.readFileSync(UNRESOLVED, 'utf8') : '';

/* site 形如 "engine/engine.js hitZones()"：核对文件在、符号在。
   有的 site 用 " + " 串起多处（data.js + engine.js），逐个核。 */
/* site 允许两种写法：字符串 "a.js fn()"，或对象 { file, symbol }（历史遗留）。
   统一成字符串再核对，否则对象会被 String() 成 "[object Object]"，落点列等于没写。 */
function siteStr(s) {
  if (s == null) return '';
  if (typeof s === 'string') return s;
  return [s.file, s.symbol].filter(Boolean).join(' ');
}

function checkSite(c) {
  const parts = siteStr(c.site).split(' + ').map(s => s.trim()).filter(Boolean);
  if (!parts.length) return;
  for (const p of parts) {
    // 注意：`\\.json` 必须以 json 优先匹配，否则 `ability-pct.json` 会被正则回退成 `ability-pct.js`。
    const m = p.match(/^([A-Za-z0-9_./\\-]+?\.(?:json|mjs|js|cs|md))(?![A-Za-z0-9])/);
    if (!m) continue;                       // 纯文字说明，跳过
    const rel = m[1].replace(/\\/g, '/');
    const abs = path.resolve(ROOT, rel);
    if (!fs.existsSync(abs)) { badSite.push(`${c.id}: 文件不存在 ${rel}`); continue; }
    let text = siteCache.get(abs);
    if (text == null) { text = fs.readFileSync(abs, 'utf8'); siteCache.set(abs, text); }
    const sym = p.slice(m[1].length).match(/[A-Za-z_$][A-Za-z0-9_$]*/);
    if (!sym) continue;                     // 只指到文件，不校验符号
    const name = sym[0];
    if (!text.includes(name)) badSite.push(`${c.id}: ${rel} 里找不到 ${name}`);
  }
}

for (const c of data.claims) {
  const row = { ...c, probeOk: null, actual: null, probeErr: null };
  // 「落点」是硬要求：说不清规则在哪实现的条目，等于没法审计
  if (!c.site) noSite.push(c.id);
  else checkSite(c);
  if (c.status !== 'aligned' && !new RegExp('(^|[^A-Za-z0-9])' + c.id + '([^A-Za-z0-9]|$)').test(unresolvedText)) noLedger.push(c.id);
  if (!c.probe) (c.coveredBy ? covered : noProbe).push(c.id);
  if (c.probe) {
    try {
      const actual = vm.runInContext(`(${c.probe.expr})`, vm.createContext({ ...scope }));
      row.actual = typeof actual === 'object' ? JSON.stringify(actual) : String(actual);
      if (actual === undefined && c.probe.optional) {
        row.probeOk = 'na'; na++;
      } else if (c.probe.expect !== undefined) {
        const tol = c.probe.tol == null ? 0 : c.probe.tol;
        const ok = typeof c.probe.expect === 'number'
          ? Math.abs(Number(actual) - c.probe.expect) <= tol
          : String(actual) === String(c.probe.expect);
        row.probeOk = ok;
        ok ? pass++ : fail++;
      } else {
        row.probeOk = 'na'; na++;
      }
    } catch (e) {
      row.probeOk = false; fail++; row.probeErr = String(e && e.message || e);
    }
  }
  rows.push(row);
}

const show = only ? rows.filter(r => r.status === only) : rows;
const count = s => rows.filter(r => r.status === s).length;

/* ---------- markdown ---------- */
const ICON = { aligned: '✅', conflict: '⚠️', gap: '❌', unverified: '❔' };
const PROBE = v => v === true ? '✓' : v === false ? '**✗**' : v === 'na' ? '—' : '';

function md() {
  const L = [];
  L.push('# 算法对账总表（算法 vs 游戏事实）');
  L.push('');
  L.push('> 这份文件由 `node tools/reconcile.mjs --write` 生成，**不要手改**。');
  L.push('> 真相源是 `truth/claims.json`；改判定请改那个 JSON 再重跑。');
  L.push('');
  L.push(`最后核对：${data.meta.lastReview}　|　共 ${rows.length} 条：` +
    `✅ 一致 ${count('aligned')}　⚠️ 冲突 ${count('conflict')}　❌ 缺口 ${count('gap')}　❔ 未验证 ${count('unverified')}`);
  L.push('');
  L.push('**证据等级**：只表示该结论被哪类证据确认，无高低次序——`反汇编`（指令 / 字段布局 / dump.cs、script.json 元数据）、`SO`（静态表字段直出）、`实测`（面板 / 木桩 / 读档读内存 / 实机归档），组合表示两类都有；`口径` 行是口径定义或工程约束，不产生游戏事实断言。官方文案、社区资料、推断只作线索，不是证据。');
  L.push('');
  L.push('「引擎探针」一列是脚本真跑一遍引擎读出来的值；**✗ 表示代码已经和这条记录不一致**（要么代码退化了，要么记录过期了）。');
  L.push('');
  L.push('| # | 环节 | 结论 | 落点（规则在哪实现） | 我们怎么算 | 游戏事实 | 证据 | 状态 | 探针 | 实际值 |');
  L.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of show) {
    L.push(`| ${r.id} | ${r.area} | ${esc(r.claim)} | ${esc(siteStr(r.site) || '—')} | ${esc(r.ours)} | ${esc(r.truth)} | ${r.kind === 'rule' ? '口径' : (r.grade || '—')} | ${ICON[r.status] || r.status} | ${PROBE(r.probeOk)} | ${esc(r.actual || '')} |`);
  }
  const notes = show.filter(r => r.note);
  if (notes.length) {
    L.push('');
    L.push('## 逐条说明（只列有话说得清的）');
    L.push('');
    for (const r of notes) L.push(`- **${r.id}**（${r.area}）：${r.note}`);
  }
  L.push('');
  L.push('## 这份表怎么用');
  L.push('');
  L.push('1. **⚠️ 冲突** = 我们知道两边不一样，但还没裁决。这些条目登记在 `truth/unresolved.json`。');
  L.push('2. **❌ 缺口** = 游戏里有、我们根本没建。看 `note` 里写的量级，决定要不要排期。');
  L.push('3. **❔ 未验证** = 我们填了个数，但没有硬证据。别拿去对外当结论。');
  L.push('4. **探针 ✗** = 代码和记录分家了。先跑 `invariants.mjs`，再决定是改代码还是改这条记录。');
  return L.join('\n') + '\n';
}

function esc(s) { return String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n/g, ' '); }

/* ---------- 输出 ---------- */
if (has('--write')) {
  fs.writeFileSync(OUT, md(), 'utf8');
  console.log(`已写 ${path.relative(ROOT, OUT)}（${rows.length} 条：✅${count('aligned')} ⚠️${count('conflict')} ❌${count('gap')} ❔${count('unverified')}）`);
  console.log(`引擎探针：通过 ${pass} · 不符 ${fail} · 不适用 ${na}`);
} else if (has('--check')) {
  const want = md();
  if (!fs.existsSync(OUT)) {
    console.error('FAIL: 缺少 VERIFICATION.md（先跑 node tools/flow.mjs build）');
    process.exit(1);
  }
  const got = fs.readFileSync(OUT, 'utf8');
  if (got !== want) {
    console.error('FAIL: VERIFICATION.md 与 truth/claims.json 当前对账结果不一致（生成物过期或被手改；跑 flow build）');
    process.exit(1);
  }
  console.log(`OK: VERIFICATION.md 与 claims 对账一致（${rows.length} 条；探针通过 ${pass} · 不符 ${fail}）`);
} else if (has('--md')) {
  console.log(md());
} else {
  for (const r of show) {
    const p = r.probeOk === true ? 'ok ' : r.probeOk === false ? 'BAD' : r.probeOk === 'na' ? ' --' : '   ';
    console.log(`  ${p}  ${r.id}  ${r.area} · ${r.status}${r.actual ? ` · 实测值 ${r.actual}` : ''}${r.probeErr ? ` · ${r.probeErr}` : ''}`);
  }
  console.log(`\n${rows.length} 条对账：✅${count('aligned')} ⚠️${count('conflict')} ❌${count('gap')} ❔${count('unverified')}`);
  console.log(`引擎探针：通过 ${pass} · 不符 ${fail} · 不适用 ${na}`);
}

if (fail > 0) {
  console.error(`\n✗ ${fail} 条探针与 claims.json 记录不符：代码可能退化了，或记录过期了。`);
}
if (noSite.length) {
  console.error(`\n✗ ${noSite.length} 条缺「落点」（site 字段）：${noSite.join(', ')}`);
}
if (badSite.length) {
  console.error(`\n✗ ${badSite.length} 条落点对不上（文件或符号不在了）：\n  ` + badSite.join('\n  '));
}
if (noLedger.length) {
  console.error(`\n✗ ${noLedger.length} 条未对齐但 truth/unresolved.json 里没有登记：${noLedger.join(', ')}`);
}
if (fail > 0 || noSite.length || badSite.length || noLedger.length) process.exit(1);
if (covered.length) {
  const txt = covered.map((id) => { const c = data.claims.find((x) => x.id === id); return id + "（" + (c && c.coveredBy || "?") + "）"; }).join("、");
  console.log("\n提示：" + covered.length + " 条没有内联探针，由门禁覆盖：" + txt);
}
if (noProbe.length) {
  console.log(`\n提示：${noProbe.length} 条没有可执行探针（只有文字判定）：${noProbe.join(', ')}`);
}
