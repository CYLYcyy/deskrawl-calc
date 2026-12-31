#!/usr/bin/env node
/* 掉落真源门禁：truth/loot.json 自洽 + 01 §12.5.3 只给口径不抄表
 *
 * 为什么需要它：§12.5.3 旧版把 BetaLootConfig 与 LootConfig 混在一张表里
 * （掉率取线上版、符文与材料取 Beta 版），没有任何断言能发现。这里钉住实例、
 * 钉住几个"取错就会错一倍"的常数，并禁止 01 再出现逐档掉率表。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = [];
const ok = (c, m) => { if (!c) fail.push(m); };

const L = JSON.parse(fs.readFileSync(path.join(ROOT, 'truth', 'loot.json'), 'utf8'));
const md = fs.readFileSync(path.join(ROOT, '项目手册', '01-游戏机制', '01-游戏机制.md'), 'utf8');

/* ---------- 1. 实例与规模 ---------- */
ok(L.meta && L.meta.instance && L.meta.instance.name === 'LootConfig', '必须取 _name=LootConfig 的实例（不带 Beta 前缀）');
ok(L.meta.instance.pathid === 67880, 'LootConfig 的 pathid 应为 67880（2026-12-31 实测）');
ok(Array.isArray(L.dropSettings) && L.dropSettings.length === 5, '掉率档位必须 5 档');
const FIELDS = ['NormalDropSettings', 'EliteDropSettings', 'MiniBossDropSettings', 'BossDropSettings', 'MythicBossDropSettings'];
for (const f of FIELDS) ok(L.dropSettings.some((d) => d.字段 === f), '缺档位 ' + f);

/* ---------- 2. 每档向量自洽 ---------- */
for (const d of L.dropSettings) {
  const v = d.值 || {};
  for (const k of ['MinLootVector', 'MaxLootVector']) {
    const vec = v[k];
    if (!vec) { fail.push(d.字段 + '.' + k + ' 缺失'); continue; }
    const sum = ['NoDrop', 'Common', 'Uncommon', 'Rare', 'Legendary'].reduce((a, x) => a + (Number(vec[x]) || 0), 0);
    ok(Math.abs(sum - 100) <= 0.5, d.字段 + '.' + k + ' 五项之和应为 100，实为 ' + sum.toFixed(3));
  }
  ok(Number.isInteger(v.RollAttempts) && v.RollAttempts >= 1 && v.RollAttempts <= 5, d.字段 + '.RollAttempts 必须是 1–5 的整数');
}

/* ---------- 3. 关键常数（取错实例就会错） ---------- */
const g = Object.fromEntries(L.globals.map((x) => [x.字段, x.值]));
const pin = (name, want) => {
  const got = g[name];
  if (name === 'RuneDrops') {
    ok(got && got.MinDropLevel === want.MinDropLevel, 'RuneDrops.MinDropLevel 应为 ' + want.MinDropLevel + '（Beta 版是 27）');
    ok(got && got.MiniBossChanceMultiplier === want.MiniBossChanceMultiplier, 'RuneDrops.MiniBossChanceMultiplier 应为 ' + want.MiniBossChanceMultiplier + '（Beta 版是 0.5）');
    ok(got && got.DropChance === want.DropChance, 'RuneDrops.DropChance 应为 0.02');
    return;
  }
  ok(got === want, name + ' 应为 ' + want + '（Beta 版不同；若确实要改，先确认实例没取错）');
};
pin('BossMaterialLevelsPerUnit', 10);
pin('RuneDrops', { DropChance: 0.02, MiniBossChanceMultiplier: 0.75, MinDropLevel: 40 });
pin('BlackMistChance', 0.0042);
pin('TreasureNodeMaterialChance', 0.0005);
pin('MinLegendaryLevel', 10);
const mythic = L.dropSettings.find((d) => d.字段 === 'MythicBossDropSettings').值;
ok(mythic.RollAttempts === 4, '秘境首领 RollAttempts 应为 4');
ok(Array.isArray(mythic.SpecialDrops) && mythic.SpecialDrops.length === 3, '秘境首领应有 3 条 SpecialDrops');

/* ---------- 4. Beta 差异必须被记录 ---------- */
const diffKeys = (L.betaDiff || []).map((x) => x.字段);
ok(diffKeys.length >= 8, 'betaDiff 应记录 ≥8 个差异字段（实测 10）');
for (const k of ['RuneDrops', 'BossMaterialLevelsPerUnit', 'EliteDropSettings']) {
  ok(diffKeys.includes(k), 'betaDiff 缺关键差异字段 ' + k + '——说明实例选择或差异比对坏了');
}

/* ---------- 5. 01 §12.5.3 只给口径 ---------- */
const sec = md.slice(md.indexOf('### 12.5.3'), md.indexOf('### 12.5.4'));
ok(sec.length > 100, '找不到 §12.5.3');
ok(sec.includes('truth/loot.json'), '§12.5.3 必须指向 truth/loot.json');
ok(sec.includes('BetaLootConfig'), '§12.5.3 必须写明 Beta 实例的存在（否则下一个人还会取错）');
ok(!/\|\s*普通\s*\|\s*`NormalDropSettings`/.test(sec), '§12.5.3 不得再抄逐档掉率表（数值只在 truth/loot.json）');
ok(!/BossMaterialLevelsPerUnit\s*=\s*\d/.test(sec), '§12.5.3 不得复述 BossMaterialLevelsPerUnit 的数值');
ok(!/MinDropLevel\s*=?\s*2?7|MinDropLevel 27/.test(sec), '§12.5.3 不得复述 RuneDrops.MinDropLevel 的旧值');

if (fail.length) {
  console.error('FAIL: 掉落真源不一致（' + fail.length + ' 条）');
  for (const f of fail) console.error('  - ' + f);
  process.exit(1);
}
console.log('OK: 掉落真源自洽（5 档 / 11 个全局常数 / Beta 差异 ' + diffKeys.length + ' 项），§12.5.3 只给口径');
