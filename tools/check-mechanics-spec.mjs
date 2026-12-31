#!/usr/bin/env node
/**
 * check-mechanics-spec.mjs — truth/mechanics.json 内部一致性校验
 *
 * 用法：node tools/check-mechanics-spec.mjs
 *
 * 只校验机器真源自身：id 不重复、跨组引用（等级曲线 ↔ GameConfig）一致。
 * 手册层不再抄写这些标量，因此不再做 01 文档对拍；data.js 投影一致性由
 * tools/build-mechanics.mjs --check 负责。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPEC_PATH = path.join(ROOT, 'truth', 'mechanics.json');

function fail(msg) {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
}

let spec;
try {
  spec = JSON.parse(fs.readFileSync(SPEC_PATH, 'utf8'));
} catch (e) {
  fail(`无法读取 truth/mechanics.json: ${e.message}`);
}

const entries = new Map();
for (const g of spec.groups) {
  for (const e of g.entries) {
    if (entries.has(e.id)) fail(`spec 出现重复 id: ${e.id}`);
    entries.set(e.id, e);
  }
}
const specValue = (id) => {
  if (!entries.has(id)) fail(`spec 缺少 id=${id}`);
  return entries.get(id).值;
};
const eq = (a, b) => {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-9;
  return String(a).trim() === String(b).trim();
};

// spec 内部跨组一致性（等级曲线 ↔ GameConfig）
const CROSS_CHECKS = [
  { id: 'LC.MAXLV', other: 'GC.ACTIVE.MAXLV', label: '等级上限' },
  { id: 'LC.DIFF.NIGHTMARE.HP', other: 'GC.ACTIVE.NM.HP', label: '噩梦生命' },
  { id: 'LC.DIFF.NIGHTMARE.DMG', other: 'GC.ACTIVE.NM.DMG', label: '噩梦伤害' },
  { id: 'LC.GROWTH.HP.0_30', other: 'GC.ACTIVE.GROWTH.1', label: '成长段1' },
  { id: 'LC.GROWTH.HP.31_50', other: 'GC.ACTIVE.GROWTH.2', label: '成长段2' },
  { id: 'LC.GROWTH.HP.51_70', other: 'GC.ACTIVE.GROWTH.3', label: '成长段3' },
];

const diffs = [];
for (const c of CROSS_CHECKS) {
  const a = specValue(c.id);
  const b = specValue(c.other);
  if (!eq(a, b)) diffs.push(`spec内部 ${c.label}: ${c.id}=${a} ≠ ${c.other}=${b}`);
}

console.log('Deskrawl 机制规格内部一致性校验（truth/mechanics.json）');
console.log(`truth 条目 ${entries.size} 条 / ${spec.groups.length} 组；跨组比对 ${CROSS_CHECKS.length} 项`);
if (diffs.length) {
  console.error(`\n发现 ${diffs.length} 处不一致：`);
  for (const d of diffs) console.error(`  - ${d}`);
  process.exit(1);
}
console.log('OK: 全部一致');
process.exit(0);
