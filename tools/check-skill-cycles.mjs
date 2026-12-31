#!/usr/bin/env node
/**
 * check-skill-cycles.mjs — 技能周期真源自洽 + SO→data.js 映射
 *
 * data.js 的 GENERATED:skill-geom 投影新鲜度由 build-skill-cycles.mjs --check 统一守；
 * 本检查只守 truth 自身结构与映射，不再重复比对 projection。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SO_TO_ID, GEOM_FIELDS } from './build-skill-cycles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const truth = JSON.parse(fs.readFileSync(path.join(ROOT, 'truth', 'skill-cycles.json'), 'utf8'));
const rows = truth.groups[0].entries;
const diffs = [];
const seen = new Set();
const derivedRe = /SetRune|GroundFire|Splash/;
const TARGETINGS = new Set([0, 1, 2, 3, 4, 5, 6, 8, 9, 10]);
const NUM = ['cdBase', 'standing', 'manaCost', 'manaGain', 'channelDuration', 'channelTick'];

for (const r of rows) {
  if (!r.so) diffs.push('truth 有缺 so 的行');
  else if (seen.has(r.so)) diffs.push('truth 重复 so: ' + r.so);
  else seen.add(r.so);
  for (const k of NUM) if (typeof r[k] !== 'number' || Number.isNaN(r[k])) diffs.push(r.so + ': 字段 ' + k + ' 不是有效数字');
  if (!r.pathid) diffs.push(r.so + ': truth 缺 pathid（无 SO 证据）');
  for (const k of ['targeting', ...GEOM_FIELDS.filter((k) => k !== 'standing' && k !== 'standingUponCast'), 'levelRequirement', 'affinity']) {
    if (typeof r[k] !== 'number' || Number.isNaN(r[k])) diffs.push(r.so + ': 几何字段 ' + k + ' 不是有效数字');
  }
  if (!Number.isInteger(r.targeting) || !TARGETINGS.has(r.targeting)) diffs.push(r.so + ': targeting=' + r.targeting + ' 不在合法枚举内');
  if (typeof r.standingUponCast !== 'boolean') diffs.push(r.so + ': standingUponCast 非布尔');
  if (typeof r.targetsFarthest !== 'boolean') diffs.push(r.so + ': targetsFarthest 非布尔');
  if (!Array.isArray(r.tags) || r.tags.some((x) => typeof x !== 'number')) diffs.push(r.so + ': tags 非数字数组');
  if (r.range < 0 || r.aoe < 0 || r.cone < 0 || r.lineW < 0 || !Number.isInteger(r.targetCount) || r.targetCount < 0) diffs.push(r.so + ': 几何字段为负/非整数');
  if (!derivedRe.test(r.so) && !SO_TO_ID[r.so]) diffs.push(r.so + ': 未映射到 data.js 技能 id（且不是派生条目）');
}
for (const so of Object.keys(SO_TO_ID)) if (!rows.some((r) => r.so === so)) diffs.push('SO_TO_ID 含 truth 里不存在的技能: ' + so);
const mappedIds = rows.filter((r) => SO_TO_ID[r.so]).map((r) => SO_TO_ID[r.so]);
if (new Set(mappedIds).size !== mappedIds.length) diffs.push('SO→data.js 技能 id 映射有重复');

const nzCd = rows.filter((r) => r.cdBase > 0).length;
const nChan = rows.filter((r) => r.channelDuration > 0).length;
const nZero = rows.filter((r) => r.cdBase === 0).length;
if (diffs.length) {
  console.error('FAIL: 技能周期真源不自洽（' + diffs.length + ' 处）：');
  for (const d of diffs) console.error('  - ' + d);
  process.exit(1);
}
console.log('OK: truth/skill-cycles.json 自洽（' + rows.length + ' 条：非零冷却 ' + nzCd + ' / 真引导 ' + nChan + ' / CD=0 ' + nZero + '），映射 ' + mappedIds.length + ' 个技能 id');
