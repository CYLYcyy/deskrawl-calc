#!/usr/bin/env node
/**
 * ingest-enemy-bosses.mjs — 从新版 SO + 地图怪位直出敌人与首领真源
 *
 * 用法：node tools/ingest-enemy-bosses.mjs [--dump <so_dump>] [--check]
 *   --check 只校验 truth/enemies.json、truth/bosses.json，不改文件。
 *
 * 输出：
 *   truth/enemies.json — Enemy.json 全表；pathid 是 SO 身份（每次构建可变），
 *                        技能身份靠 Abilities.pathID 反查 AbilityData._name。
 *   truth/bosses.json  — truth/map-enemies.json 的首领槽位展开；world* 是
 *                        truth/maps.json 的 L70 世界首领生命倍率。
 * 两份真源都只依赖仓库内的 truth/ 与 SO dump，运行时不启动游戏。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const check = argv.includes('--check');
const dumpArg = argv.findIndex((x) => x === '--dump' || x.startsWith('--dump='));

function findDump() {
  if (dumpArg >= 0) {
    const v = argv[dumpArg].startsWith('--dump=') ? argv[dumpArg].slice(7) : argv[dumpArg + 1];
    return v && fs.existsSync(path.join(v, 'Enemy.json')) ? path.resolve(v) : null;
  }
  const cands = [
    process.env.REVERSE_DUMP,
    path.resolve(ROOT, 'ground/data/so_dump'),
    path.resolve(ROOT, path.resolve(ROOT, 'ground/data/so_dump')),
  ].filter(Boolean);
  return cands.find((x) => fs.existsSync(path.join(x, 'Enemy.json'))) || null;
}

function fail(msg) {
  console.error('FAIL: ' + msg);
  process.exit(1);
}

const dump = findDump();
if (!dump) {
  if (check) {
    console.log('OK: SO dump 不可用，跳过 enemies/bosses 重生成检查（truth 由 ingest 维护）');
    process.exit(0);
  }
  fail('找不到 SO dump。设置 REVERSE_DUMP 或传入 --dump <目录>');
}

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const soEnemies = readJson(path.join(dump, 'Enemy.json'));
const soAbilities = readJson(path.join(dump, 'AbilityData.json'));
const mapEnemies = readJson(path.join(ROOT, 'truth', 'map-enemies.json'));
const maps = readJson(path.join(ROOT, 'truth', 'maps.json'));
if (!Array.isArray(soEnemies) || !Array.isArray(soAbilities)) fail('Enemy.json / AbilityData.json 不是数组');

const abilityName = new Map(soAbilities.map((a) => [a._pathid, a._name]));
const seen = new Set();
const enemies = soEnemies.map((e) => {
  if (seen.has(e._pathid)) fail('Enemy.json 含重复 _pathid: ' + e._pathid);
  seen.add(e._pathid);
  const abilities = e.Abilities.map((ref) => abilityName.get(ref.pathID));
  if (abilities.some((n) => typeof n !== 'string' || !n)) {
    fail('Enemy ' + e._pathid + ' 含无法反查的技能 pathID');
  }
  for (const [name, value] of [['BaseMaxHealth', e.BaseMaxHealth.value], ['BaseDamage', e.BaseDamage.value],
    ['_level', e._level.value], ['PlannedXP', e.PlannedXP]]) {
    if (typeof value !== 'number') fail('Enemy ' + e._pathid + ' 的 ' + name + ' 不是数值');
  }
  return {
    pathid: e._pathid,
    hpBase: e.BaseMaxHealth.value,
    damageBase: e.BaseDamage.value,
    level: e._level.value,
    xp: e.PlannedXP,
    abilities,
  };
});
if (enemies.length === 0) fail('Enemy.json 为空');

const rows = [];
for (const [map, m] of Object.entries(mapEnemies.maps || {})) {
  const bosses = [['BossEncounter', m.boss], ['SecondBossEncounter', m.boss2]];
  for (const [slot, encounter] of bosses) {
    for (const e of (encounter?.enemies || [])) {
      const source = soEnemies.find((x) => x._pathid === e.enemyPid);
      if (!source) fail(map + ' ' + slot + ' 的 enemyPid ' + e.enemyPid + ' 不在 Enemy.json');
      if (source.BaseMaxHealth.value !== e.hp) {
        fail(map + ' ' + slot + ' prefab ' + e.name + ' hp 与 Enemy.json 不一致');
      }
      const wm = m.mapType === 4 ? (maps.worldBoss || []).find((w) => w.name === map) : null;
      if (m.mapType === 4 && !wm) fail('世界首领 ' + map + ' 缺少 maps.worldBoss 倍率');
      rows.push({
        map,
        mapPid: m.pathid,
        mapType: m.mapType,
        slot,
        prefab: e.name,
        enemyPid: e.enemyPid,
        hpBase: e.hp,
        worldNormal: wm ? wm.multipliers.normal.hp : 1,
        worldNightmare: wm ? wm.multipliers.nightmare.hp : 1,
        worldInferno: wm ? wm.multipliers.inferno.hp : 1,
      });
    }
  }
}
if (rows.length === 0) fail('地图怪位没有可展开的首领槽位');

const bosses = {
  generatedFrom: 'truth/map-enemies.json（MapData 首领槽位 prefab → sharedassets0 → Enemy.json）+ truth/maps.json 世界首领生命倍率',
  note: 'hpBase 是 1 级基数；实战血量 = hpBase × 等级系数（Lv70 = 399.87，见 truth/progression.json）× 地图/世界首领难度系数。同一地图可出现多行，按 SO 槽位如实保留。',
  rows,
};
const outputs = [
  ['truth/enemies.json', JSON.stringify(enemies, null, 1) + '\n'],
  ['truth/bosses.json', JSON.stringify(bosses, null, 1) + '\n'],
];

if (check) {
  for (const [rel, text] of outputs) {
    if (!fs.existsSync(path.join(ROOT, rel)) || fs.readFileSync(path.join(ROOT, rel), 'utf8') !== text) {
      fail(rel + ' 与当前 SO/地图真源不一致，运行 node tools/ingest-enemy-bosses.mjs 重建');
    }
  }
  console.log('OK: truth/enemies.json（' + enemies.length + '）与 truth/bosses.json（' + rows.length +
    ' 行）对齐当前 SO 与地图怪位');
  process.exit(0);
}
for (const [rel, text] of outputs) fs.writeFileSync(path.join(ROOT, rel), text);
console.log('写入 truth/enemies.json（' + enemies.length + ' 条）与 truth/bosses.json（' + rows.length + ' 行）');
