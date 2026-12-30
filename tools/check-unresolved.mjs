// 未决台账门禁：truth/unresolved.json 是唯一机器定义，01 §14.5 只许给领域摘要。
// 拦四类退化：① json 结构/计数不自洽 ② 同一编号既在 items 又在 recentlyClosed
// ③ §14.5 又长回「逐条表格」（复制真源必漂） ④ §14.5 的领域计数与 json 不符。
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const JSON_PATH = path.join(ROOT, 'truth', 'unresolved.json');
const DOC_PATH = path.join(ROOT, '项目手册', '01-游戏机制', '01-游戏机制.md');
const STATUS = new Set(['open', 'partial', 'undecidable']);
const REQUIRED = ['id', 'area', 'section', 'question', 'impact', 'closeBy', 'plan', 'status'];
const fails = [];
const warn = [];

function fail(msg) { fails.push(msg); }

let doc;
try {
  doc = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));
} catch (e) {
  console.error('FAIL truth/unresolved.json 解析失败: ' + e.message);
  process.exit(1);
}

if (!doc.meta || doc.meta.layer !== 'L0') fail('meta.layer 必须是 L0');
if (!doc.meta || !Array.isArray(doc.meta.consumedBy) || !doc.meta.consumedBy.length) fail('meta.consumedBy 缺失');
if (!Array.isArray(doc.items)) fail('items 必须是数组');
if (!doc.items.length && (doc.meta.openCount || doc.meta.undecidableCount || Object.keys(doc.meta.byArea || {}).length)) fail('items 为空时 openCount/undecidableCount/byArea 必须全为 0/空');
if (!Array.isArray(doc.recentlyClosed)) fail('recentlyClosed 必须是数组');

const seen = new Set();
for (const it of doc.items || []) {
  for (const k of REQUIRED) {
    if (it[k] === undefined || it[k] === '') fail('条目 ' + (it.id || '?') + ' 缺字段 ' + k);
  }
  if (seen.has(it.id)) fail('编号重复: ' + it.id);
  seen.add(it.id);
  if (!STATUS.has(it.status)) fail(it.id + ' 的 status 非法: ' + it.status);
  if (!['反汇編', '反汇编'].includes(it.closeBy) && !it.closeBy) fail(it.id + ' 的 closeBy 为空');
  if (it.status !== it.status.trim()) fail(it.id + ' status 首尾有空白');
}

for (const c of doc.recentlyClosed || []) {
  if (seen.has(c.id)) fail('编号 ' + c.id + ' 同时在 items 与 recentlyClosed');
  if (!c.oneLine || !c.closedAt) fail('recentlyClosed 条目 ' + c.id + ' 缺 oneLine/closedAt');
}

const openCount = (doc.items || []).filter((i) => i.status !== 'undecidable').length;
const undecidableCount = (doc.items || []).filter((i) => i.status === 'undecidable').length;
if (doc.meta.openCount !== openCount) fail('meta.openCount=' + doc.meta.openCount + ' 与实际 ' + openCount + ' 不符');
if (doc.meta.undecidableCount !== undecidableCount) fail('meta.undecidableCount=' + doc.meta.undecidableCount + ' 与实际 ' + undecidableCount + ' 不符');

// 领域计数必须与 byArea 一致
const byArea = {};
for (const it of doc.items || []) byArea[it.area] = (byArea[it.area] || 0) + 1;
for (const [area, n] of Object.entries(byArea)) {
  if (!doc.meta.byArea || doc.meta.byArea[area]?.total !== n) fail('meta.byArea[' + area + '] 与条目数 ' + n + ' 不符');
}
for (const area of Object.keys(doc.meta.byArea || {})) {
  if (!byArea[area]) fail('meta.byArea 里有空领域: ' + area);
}

// 01 §14.5 只许给摘要
const md = fs.readFileSync(DOC_PATH, 'utf8');
const start = md.indexOf('## 14.5');
if (start < 0) fail('01 里找不到 §14.5');
// §14.5 是 01 的最后一节：以「下一个二级标题」或文件末尾为结束边界（不依赖已被删除的维护台账）。
const next = md.indexOf('\n## ', start + 1);
const end = next < 0 ? md.length : next;
const sec = md.slice(start, end);
if (!sec.includes('truth/unresolved.json')) fail('§14.5 必须指向 truth/unresolved.json');
// 逐条表格行（| U11 | / | ~U11~ | / | G-06 |）出现即视为复制真源
const copied = sec.split('\n').filter((l) => /^\|\s*~?(?:U|S|G-)\d+/.test(l));
if (copied.length) fail('§14.5 又在复制逐条台账（' + copied.length + ' 行）：明细只能放 truth/unresolved.json');

// 领域计数：| 周期（§3.5.6） | 3 |
for (const [area, n] of Object.entries(byArea)) {
  const row = sec.split('\n').find((l) => l.startsWith('| ' + area));
  if (!row) { warn.push('§14.5 摘要表缺领域行: ' + area); continue; }
  const m = row.split('|').map((s) => s.trim());
  const cell = m[2] || '';
  if (!/^\d+$/.test(cell)) { warn.push('§14.5 领域行 ' + area + ' 的条数格不是纯数字: ' + JSON.stringify(cell)); continue; }
  if (Number(cell) !== n) fail('§14.5 领域行 ' + area + ' 写 ' + cell + ' 条，json 实为 ' + n + ' 条');
}


// 01 §14：曾待对拍的 8 条已全部关闭，本节只许给指针（结论正文在 truth/claims.json）
const s14 = md.indexOf('## 14.');
const e14 = md.indexOf('## 14.5', s14);
if (s14 < 0) fail('01 里找不到 §14');
else {
  const sec14 = md.slice(s14, e14 < 0 ? undefined : e14);
  if (!sec14.includes('truth/claims.json')) fail('§14 必须指向 truth/claims.json（已关闭结论的机器定义）');
  const closedIds = ['C05', 'A02', 'A03', 'R01', 'D03', 'A07', 'P03', 'M02'];
  const back = sec14.split(/\r?\n/).filter((l) => {
    const cells = l.split('|').map((c) => c.trim());
    return cells[1] && closedIds.includes(cells[1]);
  });
  if (back.length) fail('§14 又在复制已关闭结论表（' + back.length + ' 行）：结论只能放 truth/claims.json');
}
if (fails.length) {
  console.error('FAIL 未决台账（' + fails.length + ' 处）');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('OK: truth/unresolved.json 自洽（' + (doc.items || []).length + ' 条 / open ' + openCount + ' · 不可解 ' + undecidableCount + '），§14.5 只给领域摘要');
for (const w of warn) console.warn('  warn ' + w);
