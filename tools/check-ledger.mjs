#!/usr/bin/env node
/**
 * verify:ledger —— 认知账本：claims 落点 / 证据引用 / 未决项 / 对账报告一致（只读）
 *
 * 合并原 check-claims-l1 / check-unresolved / reconcile --write：
 *  - 每条 claim 写明 L1 去向；computed 必须有 probe / verifiedBy / coveredBy；
 *  - site / verifiedBy / coveredBy 指向的文件必须存在；
 *  - 未决项 schema 与自身计数一致；
 *  - VERIFICATION.md 与当前 claims/探针对账结果逐字节一致（由 build:verification 生成）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('FAIL: ' + m); process.exit(1); };
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

/* ---------- 1. claims L1 台账 ---------- */
const claims = JSON.parse(fs.readFileSync(path.join(ROOT, 'truth', 'claims.json'), 'utf8'));
const VALUES = ['computed', 'ledger', 'structural', 'inert'];
if (!claims.meta || !claims.meta.l1) fail('truth/claims.json 缺 meta.l1 说明');
for (const v of VALUES) if (!claims.meta.l1.values.includes(v)) fail('meta.l1.values 缺 ' + v);

const siteStr = (s) => (typeof s === 'string' ? s : Object.values(s || {}).join(' '));
const pathRe = /(?:engine|tools|desktop|web|truth|knowledge|项目手册|dist)\/[A-Za-z0-9_.\-\u4e00-\u9fa5/]+/g;
const cleanPath = (p) => p.replace(/[.,;:)\]]+$/, '');

const bad = [];
const computedNoProbe = [];
const gateCovered = [];
const dist = { computed: 0, ledger: 0, structural: 0, inert: 0 };
for (const c of claims.claims) {
  if (!VALUES.includes(c.l1)) { bad.push(c.id + ' 的 l1=' + JSON.stringify(c.l1) + ' 不在 ' + VALUES.join('/')); continue; }
  dist[c.l1]++;
  if (c.l1 === 'computed') {
    if (c.coveredBy) {
      const gs = c.coveredBy.match(/tools\/[A-Za-z0-9_.\-]+/g) || [];
      if (!gs.length) bad.push(c.id + ' 的 coveredBy 没有指名 tools/ 下的门禁脚本：' + c.coveredBy);
      for (const g of gs) if (!exists(g)) bad.push(c.id + ' 的 coveredBy 指向不存在的脚本：' + g);
      gateCovered.push(c.id + '（' + gs.join(', ') + '）');
    }
    if (!c.probe && !c.verifiedBy && !c.coveredBy) bad.push(c.id + ' 标 computed 但既没有 probe、verifiedBy，也没有 coveredBy');
    if (c.verifiedBy && !exists(c.verifiedBy)) bad.push(c.id + ' 的 verifiedBy 指向不存在的文件：' + c.verifiedBy);
    if (!c.probe && !c.coveredBy) computedNoProbe.push(c.id + (c.verifiedBy ? '（' + c.verifiedBy + '）' : ''));
  } else if (!c.l1Note || c.l1Note.length < 10) {
    bad.push(c.id + ' 标 ' + c.l1 + ' 但没写 l1Note（为什么它不进计算）');
  }
  for (const m of siteStr(c.site).match(pathRe) || []) if (!exists(cleanPath(m))) bad.push(c.id + ' 的 site 指向不存在的文件：' + m);
}
if (bad.length) fail('L1 台账不自洽（' + bad.length + ' 处）：\n  - ' + bad.join('\n  - '));
console.log('  ok   claims L1：' + claims.claims.length + ' 条（computed ' + dist.computed + ' / ledger ' + dist.ledger + ' / structural ' + dist.structural + ' / inert ' + dist.inert + '）；gate 覆盖 ' + gateCovered.length + ' 条');

/* ---------- 2. unresolved 未决项 ---------- */
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'truth', 'unresolved.json'), 'utf8'));
const STATUS = new Set(['open', 'partial', 'undecidable']);
const REQUIRED = ['id', 'area', 'section', 'question', 'impact', 'closeBy', 'plan', 'status'];
const uf = [];
if (!doc.meta || doc.meta.layer !== 'L0') uf.push('meta.layer 必须是 L0');
if (!Array.isArray(doc.meta && doc.meta.consumedBy) || !doc.meta.consumedBy.length) uf.push('meta.consumedBy 缺失');
if (!Array.isArray(doc.items)) uf.push('items 必须是数组');
if (!Array.isArray(doc.recentlyClosed)) uf.push('recentlyClosed 必须是数组');
const seen = new Set();
for (const it of doc.items || []) {
  for (const k of REQUIRED) if (it[k] === undefined || it[k] === '') uf.push('条目 ' + (it.id || '?') + ' 缺字段 ' + k);
  if (seen.has(it.id)) uf.push('编号重复: ' + it.id);
  seen.add(it.id);
  if (!STATUS.has(it.status)) uf.push(it.id + ' 的 status 非法: ' + it.status);
  if (typeof it.status === 'string' && it.status !== it.status.trim()) uf.push(it.id + ' status 首尾有空白');
}
for (const c of doc.recentlyClosed || []) {
  if (seen.has(c.id)) uf.push('编号 ' + c.id + ' 同时在 items 与 recentlyClosed');
  if (!c.oneLine || !c.closedAt) uf.push('recentlyClosed 条目 ' + c.id + ' 缺 oneLine/closedAt');
}
if (!doc.items.length && (doc.meta.openCount || doc.meta.undecidableCount || Object.keys(doc.meta.byArea || {}).length)) uf.push('items 为空时 openCount/undecidableCount/byArea 必须全为 0/空');
const openCount = (doc.items || []).filter((i) => i.status !== 'undecidable').length;
const undecidableCount = (doc.items || []).filter((i) => i.status === 'undecidable').length;
if (doc.meta.openCount !== openCount) uf.push('meta.openCount=' + doc.meta.openCount + ' 与实际 ' + openCount + ' 不符');
if (doc.meta.undecidableCount !== undecidableCount) uf.push('meta.undecidableCount=' + doc.meta.undecidableCount + ' 与实际 ' + undecidableCount + ' 不符');
const byArea = {};
for (const it of doc.items || []) byArea[it.area] = (byArea[it.area] || 0) + 1;
for (const [area, n] of Object.entries(byArea)) if (!doc.meta.byArea || doc.meta.byArea[area]?.total !== n) uf.push('meta.byArea[' + area + '] 与条目数 ' + n + ' 不符');
for (const area of Object.keys(doc.meta.byArea || {})) if (!byArea[area]) uf.push('meta.byArea 里有空领域: ' + area);
if (uf.length) fail('未决台账（' + uf.length + ' 处）：\n  - ' + uf.join('\n  - '));
console.log('  ok   unresolved：' + (doc.items || []).length + ' 条 / open ' + openCount + ' · 不可解 ' + undecidableCount);

/* ---------- 3. VERIFICATION.md 与 claims 对账一致（只读） ---------- */
const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'reconcile.mjs'), '--check'], { cwd: ROOT, encoding: 'utf8' });
const rOut = ((r.stdout || '') + (r.stderr || '')).trim();
if (r.status !== 0) {
  console.error('FAIL: 对账报告不一致：\n' + rOut);
  process.exit(1);
}
console.log('  ok   ' + (rOut.split(/\r?\n/)[0] || 'VERIFICATION.md 一致'));

if (computedNoProbe.length) console.log('  note 无内联探针（静态/文档钉住或门禁覆盖）：' + computedNoProbe.join('、'));
console.log('OK: verify:ledger — claims 落点 / 证据引用 / 未决项 / 对账报告一致');
