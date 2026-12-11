#!/usr/bin/env node
/**
 * check-progression.mjs — 成长系统真源一致性门禁（Q3+Q4 配套，零依赖）
 *
 * 用法：node tools/check-progression.mjs
 * 校验 01 手册 §12.5.2 大秘境表、§8.5.1 强化成功率表与 truth/progression.json（SO 直出）一致。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const doc = fs.readFileSync(path.join(ROOT, '项目手册', '01-游戏机制', '01-游戏机制.md'), 'utf8');
const truth = JSON.parse(fs.readFileSync(path.join(ROOT, 'truth', 'progression.json'), 'utf8'));
const mythic = new Map(truth.groups.find((g) => g.id === 'mythic').entries.map((e) => [e.字段, e.值]));
const equip = new Map(truth.groups.find((g) => g.id === 'equipment').entries.map((e) => [e.id, e.值]));

const diffs = [];
let checked = 0;
const near = (a, b, tol = 0.0011) => Math.abs(a - b) <= tol;

// §12.5.2 大秘境：散文只给口径，参数表在 truth/progression.json（SO 直出）
// 三条断言：① 必须指 truth/progression.json ② 六个关键数逐位一致 ③ 若又长出参数表，逐行照旧校验（防退化）
const s = doc.indexOf('### 12.5.2'), e = doc.indexOf('### 12.5.3');
const sec = doc.slice(s, e);
if (!sec.includes('truth/progression.json')) diffs.push('§12.5.2 必须指向 truth/progression.json（参数表已搬进真源）');
const grab = (re) => { const m = sec.match(re); return m ? parseFloat(m[1].replace(/\*/g, '')) : null; };
const keyNums = [
  ['MythicBaseHP', /小怪基血\s*\*{0,2}([\d.]+)/],
  ['MythicBaseDamage', /小怪基伤\s*\*{0,2}([\d.]+)/],
  ['MythicBossBaseHP', /首领基血\s*\*{0,2}([\d.]+)/],
  ['MythicBossBaseDamage', /首领基伤\s*\*{0,2}([\d.]+)/],
  ['MythicBand1EndTier', /MythicBand1EndTier\s*=\s*([\d.]+)/],
];
for (const [field, re] of keyNums) {
  const v = grab(re);
  if (v === null) { diffs.push(`${field}: §12.5.2 里找不到这个数（口径被删或改写）`); continue; }
  const tt = mythic.get(field);
  if (tt == null) { diffs.push(`${field}: truth 无此字段`); continue; }
  checked++;
  if (!near(v, tt)) diffs.push(`${field}: 手册 ${v} ≠ truth ${tt}`);
}
const b1 = sec.match(/Band1 生命\s*([\d.]+)\/层、伤害\s*([\d.]+)\/层/);
const b2 = sec.match(/Band2 是\s*([\d.]+)\s*\/\s*([\d.]+)/);
if (!b1) diffs.push('§12.5.2 缺「Band1 生命 x/层、伤害 y/层」口径');
if (!b2) diffs.push('§12.5.2 缺「Band2 是 x / y」口径');
if (b1 && b2) {
  const pairs = [
    ['MythicBand1HealthMultiplierPerTier', parseFloat(b1[1])],
    ['MythicBand1DamageMultiplierPerTier', parseFloat(b1[2])],
    ['MythicBand2HealthMultiplierPerTier', parseFloat(b2[1])],
    ['MythicBand2DamageMultiplierPerTier', parseFloat(b2[2])],
  ];
  for (const [field, v] of pairs) {
    const tt = mythic.get(field);
    checked++;
    if (tt == null || !near(v, tt)) diffs.push(`${field}: 手册 ${v} ≠ truth ${tt}`);
  }
}
for (const line of sec.split('\n')) {
  const m = line.match(/^\|\s*`(Mythic\w+)`\s*\|\s*\*{0,2}([\d.]+)\*{0,2}\s*\|/);
  if (!m) continue;
  const [, field, raw] = m;
  const tt = mythic.get(field);
  if (tt == null) { diffs.push(`${field}: 手册有、truth 无`); continue; }
  checked++;
  if (!near(parseFloat(raw), tt)) diffs.push(`${field}: 手册 ${raw} ≠ truth ${tt}`);
}
// §8.5.1 强化成功率：| 成功率 | 100% | 75% | 50% | 40% | 30% | 20% | 10% | 100% | 100% | 50% |
// SO 序列 [1,1,1,1,0.75,0.5,0.4,0.3,0.2,0.1,1,1,0.5]，手册把 1-4 压成"100%"一格 + 5..13 共 10 格
// §8.5：三张表已搬进 truth/progression.json 的 equipment 组，散文只许给指针（防「表删了但门禁静默零比对」）
const s85 = doc.indexOf('## 8.5'), e85 = doc.indexOf('## 9.', s85);
const sec85 = doc.slice(s85, e85);
for (const id of ['EQ.UPGRADE.CHANCES', 'EQ.CUBE.RECIPES', 'EQ.SALVAGE.YIELDS', 'EQ.SOCKET.MATERIAL_AMOUNT']) {
  if (!sec85.includes(id)) diffs.push('§8.5 必须点名 ' + id + '（明细在 truth/progression.json）');
}
checked++;
const chances = equip.get('EQ.UPGRADE.CHANCES');
const row = doc.match(/\|\s*成功率\s*\|\s*([^\n]+)/);
if (row && chances) {
  const cells = row[1].split('|').map((x) => x.trim()).filter(Boolean);
  const got = cells.map((c) => parseFloat(c) / 100);
  // 手册第 1 格是 "100%" 代表 1-4 级，展开成 4 个 1
  const expanded = [got[0], got[0], got[0], got[0], ...got.slice(1)];
  checked++;
  if (expanded.length !== chances.length || expanded.some((v, i) => !near(v, chances[i]))) {
    diffs.push(`强化成功率: 手册展开 ${JSON.stringify(expanded)} ≠ truth ${JSON.stringify(chances)}`);
  }
}
const maxLv = equip.get('EQ.UPGRADE.MAX_LEVEL');
if (maxLv != null && !new RegExp(`MaxEquipmentUpgradeLevel = ${maxLv}`).test(doc)) {
  diffs.push(`强化上限: 手册未见 ${maxLv}`);
}
checked++;

console.log('成长系统真源一致性（真源: truth/progression.json，SO 直出）');
console.log(`mythic ${mythic.size} 条 / equipment ${equip.size} 组；比对 ${checked} 项`);
if (diffs.length) {
  console.error(`\n发现 ${diffs.length} 处不一致：`);
  for (const d of diffs) console.error('  - ' + d);
  process.exit(1);
}
console.log('OK: 手册 §12.5.2 / §8.5.1 与 SO 真源一致');
process.exit(0);
