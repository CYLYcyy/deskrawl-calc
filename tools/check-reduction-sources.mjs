#!/usr/bin/env node
/**
 * check-reduction-sources.mjs — 守「Stat 64/66 来源」真源与 01 §3.6.2 的指针形态（只读）
 *
 * 断言：
 *  1. truth/reduction-sources.json 规模固定（64 九处 / 66 一处 / 玩家侧九处）
 *  2. 九处玩家侧来源的值逐个钉死；SorcererTalent6 的 perLevel 必须是 0（旧手册写成「每级」的错值回归）
 *  3. 66 只能是 Flat（绝对值），出现 Percent 类即失败
 *  4. 01 §3.6.2 必须指向 truth/reduction-sources.json，且不得长回逐条表（| 64 | ... / | **66** | ...）
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const DOC = path.join(ROOT, "项目手册", "01-游戏机制", "01-游戏机制.md");
const SRC = path.join(ROOT, "truth", "reduction-sources.json");

const fail = [];
const J = JSON.parse(fs.readFileSync(SRC, "utf8"));
const entries = J.sources || [];

const want = (cond, msg) => { if (!cond) fail.push(msg); };
const find = (name, stat) => entries.find((e) => e.owner === name && e.stat === stat);

want(J.meta && J.meta.counts.total === 10, "来源总数应为 10，实际 " + (J.meta && J.meta.counts.total));
want(J.meta && J.meta.counts.stat64 === 9, "64 应为 9 处，实际 " + (J.meta && J.meta.counts.stat64));
want(J.meta && J.meta.counts.stat66 === 1, "66 应为 1 处，实际 " + (J.meta && J.meta.counts.stat66));
want(J.meta && J.meta.counts.player === 9, "玩家侧应为 9 处，实际 " + (J.meta && J.meta.counts.player));

const PIN = [
  ["AncientDivineHelm2_DamageReduction", 64, 0.4, 0],
  ["DivineHelm2_DamageReduction", 64, 0.3, 0],
  ["MonkSetRune4_Effect4Defense", 64, 0.35, 0],
  ["SorcererSetRune5_Effect2Defense", 64, 0.25, 0],
  ["DivineSword1", 64, 0.1, 0],
  ["PotionFish4", 64, 0.1, 0],
  ["SorcererTalent6", 64, 0.1, 0],
  ["Surrounded Damage Reduction", 64, 0.03, 0.03],
  ["LegendaryPants4", 66, 300, 0],
  ["WorldBossPumpkinSelfBuff", 64, 0.35, 0],
];
for (const [name, stat, base, perLevel] of PIN) {
  const e = find(name, stat);
  if (!e) { fail.push("缺来源：" + name + "（Stat " + stat + "）"); continue; }
  if (Math.abs(e.base - base) > 1e-9) fail.push(name + " base 应为 " + base + "，实际 " + e.base);
  if (Math.abs(e.perLevel - perLevel) > 1e-9) fail.push(name + " perLevel 应为 " + perLevel + "，实际 " + e.perLevel);
}
for (const e of entries) {
  if (e.stat === 66 && e.type !== "Flat") fail.push("Stat 66 只能是 Flat（绝对值减法），" + e.owner + " 是 " + e.type);
  if (e.owner === "SorcererTalent6" && e.perLevel !== 0) fail.push("SorcererTalent6 的每级成长必须是 0（旧手册「0.10 + 每级」是错的）");
}

const doc = fs.readFileSync(DOC, "utf8");
const start = doc.indexOf("### 3.6.2");
const next = doc.indexOf("\n### ", start + 4);
const sec = start < 0 ? "" : doc.slice(start, next > 0 ? next : doc.length);
want(start >= 0, "01 找不到 §3.6.2");
want(sec.includes("truth/reduction-sources.json"), "§3.6.2 必须指向 truth/reduction-sources.json");
if (/^\|\s*\*{0,2}64\*{0,2}\s*\|/m.test(sec)) fail.push("§3.6.2 不得再逐条抄 64 的来源表（把表搬进 truth/，散文只留指针）");
if (/^\|\s*\*{0,2}66\*{0,2}\s*\|/m.test(sec)) fail.push("§3.6.2 不得再逐条抄 66 的来源表");
if (sec.includes("0.10 + 每级")) fail.push("§3.6.2 残留错值「0.10 + 每级」（SorcererTalent6 是定值 0.10）");

if (fail.length) {
  console.error("FAIL: 减伤来源真源不合规");
  for (const f of fail) console.error("  - " + f);
  process.exit(1);
}
console.log("OK: 减伤来源真源自洽（64 九处 / 66 一处 / 玩家侧九处，§3.6.2 只给口径与指针）");
