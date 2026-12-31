// 未决台账门禁：truth/unresolved.json 是唯一机器定义。
// 拦三类退化：① json 结构/计数不自洽 ② 同一编号既在 items 又在 recentlyClosed
// ③ 领域计数与 byArea 不符。手册层只给指针与摘要，不做散文对拍。
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const JSON_PATH = path.join(ROOT, 'truth', 'unresolved.json');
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

if (fails.length) {
  console.error('FAIL 未决台账（' + fails.length + ' 处）');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('OK: truth/unresolved.json 自洽（' + (doc.items || []).length + ' 条 / open ' + openCount + ' · 不可解 ' + undecidableCount + '）');
for (const w of warn) console.warn('  warn ' + w);
