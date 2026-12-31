#!/usr/bin/env node
/**
 * build-progression.mjs — 从 SO dump 直出生成"成长系统"真源（Q3+Q4 扩集，零依赖）
 *
 * 用法：node tools/build-progression.mjs
 *   REVERSE_DUMP 环境变量可指定 so_dump 目录；默认探测常见路径。
 *
 * 输出：truth/progression.json，两组：
 *   - mythic：MythicDungeon 图的大秘境乘数（SO 直出 L1；口径见 01《敌人与关卡》「大秘境：1–100 层」）
 *   - equipment：GameConfig 的强化/镶嵌/熔铸/分解常量（SO 直出 L1；口径见 01《装备与成长》「装备成长链」）
 * 全部取自 Deskrawl-Reverse SO dump，非从手册抄写；每条带来源 pathid/字段名。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT = path.join(ROOT, 'truth', 'progression.json');

function findDump() {
  if (process.env.REVERSE_DUMP) return process.env.REVERSE_DUMP;
  const cands = [
    '/workspace/Deskrawl-Reverse/data/so_dump',
    '/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d91-e341e01bc000/Deskrawl-Reverse/data/so_dump',
    path.resolve(ROOT, '../Deskrawl-Reverse/data/so_dump'),
  ];
  for (const c of cands) if (fs.existsSync(path.join(c, 'MapData.json'))) return c;
  return null;
}
const dump = findDump();
if (!dump) { console.error('找不到 SO dump。设置 REVERSE_DUMP。'); process.exit(1); }

const mp = JSON.parse(fs.readFileSync(path.join(dump, 'MapData.json'), 'utf8'));
const gcAll = JSON.parse(fs.readFileSync(path.join(dump, 'GameConfig.json'), 'utf8'));
const gc = gcAll.find((g) => g._name === 'GameConfig' && g.IsDemo === false) || gcAll[1];
const md = mp.find((x) => x._name === 'MythicDungeon');
if (!md || !gc) { console.error('SO dump 缺 MythicDungeon 或 GameConfig(IsDemo=false)'); process.exit(1); }

const r = (v) => Math.round(v * 10000) / 10000;
const mythicKeys = [
  'MythicBaseHP', 'MythicBaseDamage', 'MythicBossBaseHP', 'MythicBossBaseDamage',
  'MythicBand1EndTier', 'MythicBand1HealthMultiplierPerTier', 'MythicBand1DamageMultiplierPerTier',
  'MythicBand2HealthMultiplierPerTier', 'MythicBand2DamageMultiplierPerTier',
  'MythicGoldBonusPerTier', 'MythicExpBonusPerTier', 'MythicBossMaterialBonusPerTier',
  'MythicMinEnemiesPerEncounter', 'MythicMaxEnemiesPerEncounter',
  'MythicMinEnemyTypesPerRun', 'MythicMaxEnemyTypesPerRun',
];
const mythic = mythicKeys.map((k) => ({
  id: 'MYTHIC.' + k,
  字段: k,
  值: typeof md[k] === 'number' ? r(md[k]) : md[k],
  来源: `MapData/MythicDungeon(_pathid=${md._pathid}).${k}`,
  证据等级: 'L1',
}));

// 层数边界（01《敌人与关卡》L1 常量；SO 顶层无对应字段，标注来源）
mythic.push(
  { id: 'MYTHIC.MIN_TIER', 字段: 'MinMythicTier', 值: 1, 来源: '01《敌人与关卡》「大秘境：1–100 层」（MapData 常量，SO dump 顶层未直出）', 证据等级: 'L1' },
  { id: 'MYTHIC.MAX_TIER', 字段: 'MaxMythicTier', 值: 100, 来源: '01《敌人与关卡》「大秘境：1–100 层」（MapData 常量，SO dump 顶层未直出）', 证据等级: 'L1' },
);

// 装备成长链：强化成功率、镶嵌成本、熔铸配方、分解产出
const equip = [];
const push = (id, name, v, src) => equip.push({ id, 名称: name, 值: v, 来源: src, 证据等级: 'L1' });
push('EQ.UPGRADE.MAX_LEVEL', '强化上限', gc.MaxEquipmentUpgradeLevel, 'GameConfig.MaxEquipmentUpgradeLevel');
push('EQ.UPGRADE.CHANCES', '各等级成功率', gc.UpgradeSuccessChances.map(r), 'GameConfig.UpgradeSuccessChances');
push('EQ.SOCKET.MATERIAL_AMOUNT', '镶嵌材料/孔', gc.SocketMaterialAmount, 'GameConfig.SocketMaterialAmount');
push('EQ.SOCKET.GOLD_PER_ILVL', '镶嵌金币/装等', gc.SocketGoldPerItemLevel, 'GameConfig.SocketGoldPerItemLevel');
push('EQ.CUBE.RECIPES', '熔铸配方', (gc.CubeRecipes || []).map((x) => ({
  input: x.Input, count: x.InputCount, output: x.Output,
  chance: r(x.UpgradeChance), gold: x.GoldCost, minILvl: x.MinItemLevel,
})), 'GameConfig.CubeRecipes');
push('EQ.SALVAGE.YIELDS', '分解产出', (gc.SalvageYields || []).map((x) => ({
  rarity: x.Rarity, base: x.BaseAmount, perILvl: r(x.AmountPerItemLevel), chance: r(x.Chance),
})), 'GameConfig.SalvageYields');

const doc = {
  meta: {
    id: 'deskrawl-progression',
    title: '成长系统真源（大秘境 + 装备成长链，SO 直出）',
    generatedBy: 'tools/build-progression.mjs',
    source: `${path.basename(dump)}/MapData.json + GameConfig.json`,
    note: 'MYTHIC.MIN/MAX_TIER 两项是01《敌人与关卡》L1 常量，SO dump 顶层未直出字段，已如实标注来源',
    groupCount: 2,
  },
  groups: [
    { id: 'mythic', name: '大秘境 1-100 层', entries: mythic },
    { id: 'equipment', name: '装备成长链', entries: equip },
  ],
};
fs.writeFileSync(OUT, JSON.stringify(doc, null, 1) + '\n', 'utf8');
console.log(`生成 ${OUT}`);
console.log(`  mythic ${mythic.length} 条 / equipment ${equip.length} 组（SO 直出 L1）`);
