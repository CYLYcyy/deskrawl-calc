#!/usr/bin/env node
// 地图与关卡门禁：truth/maps.json 是 83 张图的唯一机器定义，01 §12.5.1 只讲怎么读字段。
// 拦三类退化：① maps.json 自相矛盾（档位合计≠总数、章节不覆盖 70 张、试玩边界不闭合）
// ② 01 §12.5.1 又长回档位分布表/章节表 ③ 散文关键数（83 / 50 / 31 / 10 章）与真源不符
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, "..");
const fails = [];
let maps;
try { maps = JSON.parse(fs.readFileSync(path.join(ROOT, "truth", "maps.json"), "utf8")); }
catch (e) { console.error("FAIL truth/maps.json 解析失败: " + e.message); process.exit(1); }

// ① 真源自洽
const total = maps.meta && maps.meta.count;
if (total !== 83) fails.push("meta.count 应为 83，实际 " + total);
const typeSum = (maps.byType || []).reduce((a, t) => a + t.maps, 0);
if (typeSum !== total) fails.push("档位合计 " + typeSum + " ≠ 总数 " + total);
const waveSum = Object.values(maps.wavesHistogram || {}).reduce((a, b) => a + b, 0);
if (waveSum !== total) fails.push("波次直方图合计 " + waveSum + " ≠ 总数 " + total);
const d = maps.demo || {};
const both = d.lockedAndUnavailable;
if (typeof both !== "number") fails.push("demo 缺 lockedAndUnavailable（同时命中两个标志的图数）");
if (d.lockedInDemo + d.unavailable - both + d.playable !== total) fails.push("试玩边界不闭合: " + d.lockedInDemo + "+" + d.unavailable + "-" + both + "+" + d.playable + " ≠ " + total);
const chs = maps.chapters || [];
if (chs.length !== 10) fails.push("章节应为 10 章，实际 " + chs.length);
const chNames = chs.flatMap((c) => c.maps);
if (new Set(chNames).size !== chNames.length) fails.push("章节之间有重复地图名");
if (chNames.length !== 70) fails.push("10 章合计应有 70 张主线图，实际 " + chNames.length);
for (const c of chs) {
  if (c.maps.length !== 7) fails.push("第 " + c.n + " 章不是 7 张图");
  if (!c.miniBoss) fails.push("第 " + c.n + " 章缺 MiniBoss 图");
  if (!c.final || !c.final.pathid) fails.push("第 " + c.n + " 章缺章终首领 pathid");
  if (!(c.levelMin <= c.levelMax)) fails.push("第 " + c.n + " 章等级段倒置");
}
if ((maps.worldBoss || []).length !== 3) fails.push("世界首领应为 3 个");
for (const w of maps.worldBoss || []) {
  for (const k of ["normal", "nightmare", "inferno"]) {
    if (!w.multipliers || !w.multipliers[k]) fails.push(w.name + " 缺 " + k + " 难度倍率");
  }
}

// ② ③ 01 §12.5.1
const doc = fs.readFileSync(path.join(ROOT, "项目手册", "01-游戏机制", "01-游戏机制.md"), "utf8");
const s = doc.indexOf("### 12.5.1"), e = doc.indexOf("### 12.5.2");
if (s < 0 || e < 0) { console.error("FAIL 01 里找不到 §12.5.1 边界"); process.exit(1); }
const sec = doc.slice(s, e);
if (!sec.includes("truth/maps.json")) fails.push("§12.5.1 必须指向 truth/maps.json");
if (!sec.includes("truth/map-enemies.json")) fails.push("§12.5.1 必须指向 truth/map-enemies.json（怪位映射真源）");
const copied = sec.split(/\r?\n/).filter((l) => /^\|\s*\d+(?:\.\d+)?\s*\|\s*(普通战役|大秘境|训练场|藏宝图|世界首领|英雄试炼|[A-Z][A-Za-z]+\d)/.test(l));
if (copied.length) fails.push("§12.5.1 又在复制档位/章节表（" + copied.length + " 行）：明细在 truth/maps.json");
const need = [
  [total + " 张", "地图总数"],
  [d.lockedInDemo + " 张", "Demo 锁定数"],
  [d.playable + " 张", "可玩数"],
  [chs.length + " 章", "章节数"],
];
for (const [text, what] of need) if (!sec.includes(text)) fails.push("§12.5.1 缺" + what + "（应写 " + text + "）");


// ④ 「哪张图刷哪只怪」真源自洽（truth/map-enemies.json，G-11 关闭的依据）
let me;
try { me = JSON.parse(fs.readFileSync(path.join(ROOT, "truth", "map-enemies.json"), "utf8")); }
catch (e) { console.error("FAIL truth/map-enemies.json 解析失败: " + e.message); process.exit(1); }
const mapNames = new Set((maps.byType || []).flatMap((t) => t.names || []));
const prefIndex = new Map();
for (const p of me.prefabs || []) {
  if (!p.name) fails.push("prefab " + p.prefab + " 没有名字（GameObject m_Name 为空）");
  if (!Number.isInteger(p.enemyPid)) fails.push("prefab " + p.prefab + " 没有 enemyPid");
  prefIndex.set(p.prefab, p);
}
if (!prefIndex.size) fails.push("map-enemies.json 的 prefabs 为空");
for (const [name, rec] of Object.entries(me.maps || {})) {
  if (!mapNames.has(name)) fails.push("map-enemies 里的地图 " + name + " 不在 maps.json");
  const pools = [].concat(rec.normal || [], rec.boss ? [rec.boss] : [], rec.boss2 ? [rec.boss2] : []);
  if (!pools.length && !rec.locked && rec.mapType !== 2) fails.push(name + " 既没有普通遭遇池、也不是锁定图/训练场");
  for (const p of pools) for (const d of p.enemies || []) {
    if (!prefIndex.has(d.prefab)) fails.push(name + " 引用了 prefabs 索引里不存在的 prefab " + d.prefab);
  }
}
for (const name of mapNames) if (!(name in (me.maps || {}))) fails.push("maps.json 的 " + name + " 在 map-enemies.json 里没有条目");

if (fails.length) {
  console.error("FAIL 地图与关卡（maps）：");
  for (const f of fails) console.error("  - " + f);
  process.exit(1);
}
console.log("OK: " + total + " 张图 / " + chs.length + " 章 / 可玩 " + d.playable + " 张（锁 " + d.lockedInDemo + "、不可用 " + d.unavailable + "），§12.5.1 只给口径");
