#!/usr/bin/env node
/**
 * build-maps.mjs — 从 SO dump 直出生成「地图与关卡」真源（零依赖，确定性输出）
 *
 * 用法：node tools/build-maps.mjs [--check]
 *   REVERSE_DUMP 环境变量可指定 so_dump 目录；默认探测常见路径。
 *   --check：只比对 truth/maps.json 是否与本次生成一致（门禁用，不会写文件）；
 *            SO dump 不可用时打印跳过并 exit 0（truth 由 ingest 维护、已入库）。
 *
 * 输出：truth/maps.json —— 全部地图的档位分布、章节骨架、试玩边界、世界首领倍率。
 * 全部取自 MapData.json，非从手册抄写；章节分组是唯一的人工输入（MAP_GROUPS）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const OUT = path.join(ROOT, "truth", "maps.json");
const CHECK = process.argv.includes("--check");

function findDump() {
  if (process.env.REVERSE_DUMP) return process.env.REVERSE_DUMP;
  const cands = [
    "/workspace/Deskrawl-Reverse/data/so_dump",
    "/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d91-e341e01bc000/Deskrawl-Reverse/data/so_dump",
    path.resolve(ROOT, "../Deskrawl-Reverse/data/so_dump"),
  ];
  for (const c of cands) if (fs.existsSync(path.join(c, "MapData.json"))) return c;
  return null;
}
const dump = findDump();
if (!dump) {
  if (CHECK) { console.log("OK: SO dump 不可用，跳过 maps 比对（truth/maps.json 由 ingest 维护）"); process.exit(0); }
  console.error("找不到 SO dump。设置 REVERSE_DUMP。");
  process.exit(1);
}

const maps = JSON.parse(fs.readFileSync(path.join(dump, "MapData.json"), "utf8"));
if (!Array.isArray(maps) || maps.length === 0) { console.error("MapData.json 解析失败"); process.exit(1); }

const TYPE_NAMES = { 0: "普通战役", 1: "大秘境", 2: "训练场", 3: "藏宝图", 4: "世界首领", 5: "英雄试炼" };
// 章节分组：唯一的人工输入（SO 里只有 Prerequisite 链，没有章号）
const MAP_GROUPS = [
  ["Forest1","Forest2","Forest3","Forest4","Forest5","Forest6","Forest7"],
  ["Dungeon1","Dungeon2","Dungeon3","Dungeon4","DungeonL1","DungeonL2","DungeonL3"],
  ["CorruptForest1","CorruptForest2","CorruptForest3","CorruptForest4","CorruptForest5","CorruptForest6","CorruptForest7"],
  ["Desert1","Desert2","Desert3","Desert4","Desert5","Desert6","Desert7"],
  ["Beach1","Beach2","Beach3","Beach4","Beach5","Beach6","Beach7"],
  ["RedDesert1","RedDesert2","RedDesert3","RedDesert4","RedDesert5","RedDesert6","RedDesert7"],
  ["RedForest1","RedForest2","RedForest3","RedForest4","RedForest5","RedForest6","RedForest7"],
  ["SnowHill1","SnowHill2","SnowHill3","SnowHill4","SnowHill5","SnowHill6","SnowHill7"],
  ["DefiledKeep1","DefiledKeep2","DefiledKeep3","DefiledKeep4","DefiledKeep5","DefiledKeep6","DefiledKeep7"],
  ["Volcano1","Volcano2","Volcano3","Volcano4","Volcano5","Volcano6","Volcano7"],
];
const byName = new Map(maps.map((m) => [m._name, m]));
const r4 = (v) => Math.round(v * 10000) / 10000;
const hasBoss = (m) => !!(m.BossEncounter && Array.isArray(m.BossEncounter.Enemies) && m.BossEncounter.Enemies.length);
const hasSecond = (m) => !!(m.SecondBossEncounter && Array.isArray(m.SecondBossEncounter.Enemies) && m.SecondBossEncounter.Enemies.length);

const byType = Object.keys(TYPE_NAMES).map((k) => {
  const t = Number(k);
  const list = maps.filter((m) => m.MapType === t);
  return {
    type: t,
    name: TYPE_NAMES[k],
    maps: list.length,
    waves: [...new Set(list.map((m) => m.MaxEncounters))].sort((a, b) => a - b),
    eliteChances: [...new Set(list.map((m) => r4(m.EliteChance)))].sort((a, b) => a - b),
    withBoss: list.filter(hasBoss).length,
    withSecondBoss: list.filter(hasSecond).length,
    names: list.map((m) => m._name),
  };
});

const chapters = MAP_GROUPS.map((group, i) => {
  const ms = group.map((n) => byName.get(n)).filter(Boolean);
  if (ms.length !== group.length) { console.error("MAP_GROUPS 里有不存在的图：" + group.join(",")); process.exit(1); }
  const mini = ms.find((m) => m.IsMiniBoss);
  const last = ms[ms.length - 1];
  const lv = ms.flatMap((m) => [m.EnemyMinLevel, m.EnemyMaxLevel]);
  return {
    n: i + 1,
    group: group[0].replace(/\d+$/, "") + "1–" + group.length,
    maps: group,
    levelMin: Math.min(...lv),
    levelMax: Math.max(...lv),
    miniBoss: mini ? { name: mini._name, level: mini.EnemyMinLevel, waves: mini.MaxEncounters } : null,
    final: { name: last._name, level: last.EnemyMaxLevel, pathid: last._pathid },
  };
});

const worldBoss = maps.filter((m) => m.MapType === 4).map((m) => ({
  name: m._name,
  pathid: m._pathid,
  level: m.EnemyMinLevel,
  waves: m.MaxEncounters,
  multipliers: {
    normal: { hp: r4(m.WorldBossNormalHealthMultiplier), dmg: r4(m.WorldBossNormalDamageMultiplier) },
    nightmare: { hp: r4(m.WorldBossNightmareHealthMultiplier), dmg: r4(m.WorldBossNightmareDamageMultiplier) },
    inferno: { hp: r4(m.WorldBossInfernoHealthMultiplier), dmg: r4(m.WorldBossInfernoDamageMultiplier) },
  },
  window: { start: m.StartTime || null, end: m.EndTime || null },
}));

const playable = maps.filter((m) => !m.IsLockedInDemo && !m.IsUnavailable).map((m) => m._name).sort();
const wavesHist = {};
for (const m of maps) wavesHist[m.MaxEncounters] = (wavesHist[m.MaxEncounters] || 0) + 1;
const eliteHist = {};
for (const m of maps) { const k = String(r4(m.EliteChance)); eliteHist[k] = (eliteHist[k] || 0) + 1; }

const out = {
  meta: {
    layer: "L0",
    role: "地图与关卡的机器定义：档位分布、章节骨架、试玩边界、世界首领倍率。01《敌人与关卡》「地图结构」只给口径与算例。",
    source: "so_dump/MapData.json（" + maps.length + " 条）",
    generatedBy: "node tools/build-maps.mjs",
    updated: "2026-12-31",
    count: maps.length,
    consumedBy: ["项目手册/01-游戏机制/敌人与关卡.md「地图结构」", "tools/check-truth-schema.mjs"],
  },
  demo: {
    lockedInDemo: maps.filter((m) => m.IsLockedInDemo).length,
    unavailable: maps.filter((m) => m.IsUnavailable).length,
    lockedAndUnavailable: maps.filter((m) => m.IsLockedInDemo && m.IsUnavailable).length,
    playable: playable.length,
    playableNames: playable,
  },
  wavesHistogram: Object.fromEntries(Object.keys(wavesHist).map(Number).sort((a, b) => a - b).map((k) => [k, wavesHist[k]])),
  eliteChanceHistogram: eliteHist,
  byType,
  chapters,
  worldBoss,
};

const text = JSON.stringify(out, null, 2) + "\n";
if (CHECK) {
  const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
  if (cur !== text) { console.error("FAIL: truth/maps.json 与 SO dump 不一致，跑 node tools/build-maps.mjs 重建"); process.exit(1); }
  console.log("OK: truth/maps.json 与 SO dump 一致（" + maps.length + " 张图，" + chapters.length + " 章，" + worldBoss.length + " 个世界首领）");
  process.exit(0);
}
fs.writeFileSync(OUT, text);
console.log("写入 truth/maps.json（" + maps.length + " 张图 / " + chapters.length + " 章 / 可玩 " + playable.length + " 张）");
