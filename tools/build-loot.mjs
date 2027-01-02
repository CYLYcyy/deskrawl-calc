#!/usr/bin/env node
/**
 * build-loot.mjs — 从 SO dump 直出"掉落与经济"真源（零依赖）
 *
 * 用法：node tools/build-loot.mjs [--check]
 *   REVERSE_DUMP 可指定 so_dump；默认探测仓库相邻路径。
 *
 * 输出：truth/loot.json
 *   实例选择：_name === 'LootConfig'（不带 Beta 前缀）。dump 里还有一个 BetaLootConfig(_pathid=5167)，
 *   与线上版在 精英/首领/秘境掉率、符文、材料、黑雾上不同——取错就是整表错，
 *   所以本文件同时记下 betaDiff（哪几个字段不同），供回答"为什么和旧文档不一样"。
 *
 * 为什么这件事必须自动化：01《敌人与关卡》「掉落」 曾把两个实例的数混在一张表里（掉率取自线上版、
 *   符文与材料取自 Beta 版），肉眼看不出来。只有逐字段对拍才查得出。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT = path.join(ROOT, 'truth', 'loot.json');
const CHECK = process.argv.includes('--check');

function findDump() {
  if (process.env.REVERSE_DUMP) return process.env.REVERSE_DUMP;
  const cands = [
    path.resolve(ROOT, 'ground/data/so_dump'),
    path.resolve(ROOT, path.resolve(ROOT, 'ground/data/so_dump')),
    path.resolve(ROOT, 'ground/data/so_dump'),
  ];
  for (const c of cands) if (fs.existsSync(path.join(c, 'LootConfig.json'))) return c;
  return null;
}
const dump = findDump();
if (!dump) { console.error('找不到 SO dump（含 LootConfig.json）。设置 REVERSE_DUMP。'); process.exit(1); }

const all = JSON.parse(fs.readFileSync(path.join(dump, 'LootConfig.json'), 'utf8'));
const live = all.find((x) => x._name === 'LootConfig');
const beta = all.find((x) => x._name === 'BetaLootConfig');
if (!live) { console.error('SO dump 里没有 _name=LootConfig 的实例'); process.exit(1); }

const r = (v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1e6) / 1e6 : v);
const plain = (v) => {
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') {
    if ('fileID' in v && 'pathID' in v && Object.keys(v).length === 2) return { pathid: v.pathID };
    const o = {};
    for (const k of Object.keys(v)) o[k] = plain(v[k]);
    return o;
  }
  return r(v);
};

const SETTINGS = [
  ['normal', 'NormalDropSettings', '普通'],
  ['elite', 'EliteDropSettings', '精英'],
  ['miniBoss', 'MiniBossDropSettings', '区域首领'],
  ['boss', 'BossDropSettings', '首领'],
  ['mythicBoss', 'MythicBossDropSettings', '秘境首领'],
];
const dropSettings = SETTINGS.map(([id, field, cn]) => ({
  id, 中文: cn, 字段: field,
  值: plain(live[field]),
  来源: 'LootConfig(_pathid=' + live._pathid + ').' + field,
  证据等级: 'L1',
}));

const GLOBALS = [
  'BossMaterialLevelsPerUnit', 'TreasureNodeMaterialChance', 'MinLegendaryLevel',
  'AncientChance', 'BlackMistChance', 'OfflineTradableDropMultiplier',
  'MinBlackMistDifficulty', 'MinDivineDifficulty', 'MinSetDifficulty',
];
const globals = GLOBALS.map((k) => ({ id: 'LOOT.' + k, 字段: k, 值: plain(live[k]), 来源: 'LootConfig(_pathid=' + live._pathid + ').' + k, 证据等级: 'L1' }));
globals.push({ id: 'LOOT.RuneDrops', 字段: 'RuneDrops', 值: plain(live.RuneDrops), 来源: 'LootConfig(_pathid=' + live._pathid + ').RuneDrops', 证据等级: 'L1' });
globals.push({ id: 'LOOT.RandomEquipmentLootVector', 字段: 'RandomEquipmentLootVector', 值: plain(live.RandomEquipmentLootVector), 来源: 'LootConfig(_pathid=' + live._pathid + ').RandomEquipmentLootVector', 证据等级: 'L1' });

// 两份实例的差异（只记数值字段；引用差异 fileID 无关）
const betaDiff = [];
if (beta) {
  const keys = new Set([...Object.keys(live), ...Object.keys(beta)]);
  for (const k of keys) {
    if (k.startsWith('_')) continue;
    const a = JSON.stringify(plain(live[k])), b = JSON.stringify(plain(beta[k]));
    if (a !== b) betaDiff.push({ 字段: k, 线上: plain(live[k]), Beta: plain(beta[k]) });
  }
}

const out = {
  meta: {
    source: 'Deskrawl-Reverse/data/so_dump/LootConfig.json',
    instance: { name: live._name, pathid: live._pathid, file: live._file },
    selection: '取 _name=LootConfig 的实例；BetaLootConfig 是演示/旧档，不参与任何数值',
    counts: { dropSettings: dropSettings.length, globals: globals.length, betaDiff: betaDiff.length },
    updated: '2026-12-31',
    notes: [
      '插值与难度：掉落向量在 Min..Max 之间按 t 插值，t=clamp((level-1)/(MaxPlayerLevel-1),0,1)；秘境把 t 换成 clamp(tier/100,0,1)。口径见 01《敌人与关卡》「掉落」。',
      '秘境非首领不掉装备（LootManager$$egv）。',
      '掉率字段名与 SO 一一对应，未做任何重命名；调用方按字段名取值。',
    ],
  },
  dropSettings,
  globals,
  betaDiff,
};

const text = JSON.stringify(out, null, 2) + '\n';
if (CHECK) {
  if (!fs.existsSync(OUT)) { console.error('缺 truth/loot.json（先跑 node tools/build-loot.mjs）'); process.exit(1); }
  if (fs.readFileSync(OUT, 'utf8') !== text) { console.error('truth/loot.json 与 SO dump 不一致，跑 node tools/build-loot.mjs 重建'); process.exit(1); }
  console.log('OK: truth/loot.json 与 SO dump 一致（5 档掉率 / ' + globals.length + ' 个全局常数 / Beta 差异 ' + betaDiff.length + ' 项）');
} else {
  fs.writeFileSync(OUT, text);
  console.log('已生成 truth/loot.json：5 档掉率 / ' + globals.length + ' 个全局常数 / Beta 差异 ' + betaDiff.length + ' 项');
}
