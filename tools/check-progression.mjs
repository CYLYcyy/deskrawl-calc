#!/usr/bin/env node
/**
 * check-progression.mjs — 成长系统真源结构自检（零依赖）
 *
 * 用法：node tools/check-progression.mjs
 * 校验 truth/progression.json（SO 直出）保留大秘境与装备成长链两组必需条目，且数值类型正确。
 * 手册层已不再抄写这些表，故不做散文对拍。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const truth = JSON.parse(fs.readFileSync(path.join(ROOT, 'truth', 'progression.json'), 'utf8'));
const mythicG = truth.groups.find((g) => g.id === 'mythic');
const equipG = truth.groups.find((g) => g.id === 'equipment');
const diffs = [];

if (!mythicG || !Array.isArray(mythicG.entries) || mythicG.entries.length !== 18) {
  diffs.push(`mythic 组应为 18 条，实为 ${mythicG?.entries?.length}`);
}
if (!equipG || !Array.isArray(equipG.entries) || equipG.entries.length !== 6) {
  diffs.push(`equipment 组应为 6 条，实为 ${equipG?.entries?.length}`);
}
const mythic = new Map((mythicG?.entries || []).map((e) => [e.字段, e.值]));
const equip = new Map((equipG?.entries || []).map((e) => [e.id, e.值]));

for (const field of [
  'MythicBaseHP', 'MythicBaseDamage', 'MythicBossBaseHP', 'MythicBossBaseDamage',
  'MythicBand1EndTier', 'MythicBand1HealthMultiplierPerTier', 'MythicBand1DamageMultiplierPerTier',
  'MythicBand2HealthMultiplierPerTier', 'MythicBand2DamageMultiplierPerTier',
]) {
  const v = mythic.get(field);
  if (typeof v !== 'number' || Number.isNaN(v)) diffs.push(`mythic.${field} 缺失或非数字`);
}
for (const id of ['EQ.UPGRADE.MAX_LEVEL', 'EQ.UPGRADE.CHANCES', 'EQ.CUBE.RECIPES', 'EQ.SALVAGE.YIELDS', 'EQ.SOCKET.MATERIAL_AMOUNT']) {
  if (!equip.has(id) || equip.get(id) == null) diffs.push(`equipment 缺 ${id}`);
}
const chances = equip.get('EQ.UPGRADE.CHANCES');
if (!Array.isArray(chances) || chances.length !== 13) diffs.push('EQ.UPGRADE.CHANCES 应为 13 段数组');
if (!Array.isArray(equip.get('EQ.CUBE.RECIPES')) || equip.get('EQ.CUBE.RECIPES').length < 1) diffs.push('EQ.CUBE.RECIPES 应为非空数组');

console.log(`成长系统真源结构（真源: truth/progression.json，SO 直出）mythic ${mythic.size} 条 / equipment ${equip.size} 组`);
if (diffs.length) {
  console.error(`\n发现 ${diffs.length} 处不一致：`);
  for (const d of diffs) console.error('  - ' + d);
  process.exit(1);
}
console.log('OK: 成长系统真源结构完整');
process.exit(0);
