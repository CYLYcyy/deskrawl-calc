#!/usr/bin/env node
/**
 * check-status-effects.mjs —— 护盾/免疫/控制递减的机器定义门禁
 *
 * 守三件事：
 *  1. truth/status-effects.json 自洽，且关键异常值没被改（500% 法力盾、两值皆 0 的四件套、AddOnReapply=true、BossTenacity 0.5/12s）；
 *  2. 01 §3.6.3–§3.6.5 都指向 truth/status-effects.json（口径可查），
 *     且不再逐条复制表格（复制就会两处不同步）；
 *  3. 每条护盾/免疫/控制的 pathid 都能在 json 里找到，散文里的 pathid 不得是孤儿。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOC = path.join(ROOT, "项目手册", "01-游戏机制", "01-游戏机制.md");
const TRUTH = path.join(ROOT, "truth", "status-effects.json");
const fail = (m) => { console.error("FAIL: " + m); process.exit(1); };

if (!fs.existsSync(TRUTH)) fail("truth/status-effects.json 不存在，跑 node tools/build-status-effects.mjs");
const j = JSON.parse(fs.readFileSync(TRUTH, "utf8"));
const shields = j.shields || [], immune = j.immune || [], cc = j.cc || [], dim = j.diminish || [];
const dr = j.damageReduction || [], ddr = j.dealtReduction || [];

// 1) 规模固定：变了就说明 SO 换了版本或筛选条件改了，必须同步改散文与门禁
const want = { shields: 9, immune: 5, cc: 7, diminish: 1, damageReduction: 4, dealtReduction: 2 };
for (const k of Object.keys(want)) {
  const got = ({ shields, immune, cc, diminish: dim, damageReduction: dr, dealtReduction: ddr })[k].length;
  if (got !== want[k]) fail("truth/status-effects.json 的 " + k + " 有 " + got + " 条，期望 " + want[k] + "（若确为版本变化，请同时更新本门禁与 01）");
}

// 2) 关键异常值
const byName = (arr, n) => arr.find((x) => x.name === n);
const chi = byName(shields, "ChiWardShield");
if (!chi || chi.maxManaPercent.base !== 5) fail("ChiWardShield.MaxManaPercent.base 应为 5（=500% 法力）");
const monk = byName(shields, "MonkSetRune5_Effect4Status");
if (!monk || monk.maxHpPercent.base !== 0 || monk.maxManaPercent.base !== 0) fail("MonkSetRune5_Effect4Status 两个百分比应都是 0（真实量由四件套效果写字段）");
const iron = byName(shields, "WarriorIronward");
if (!iron || iron.addOnReapply !== true) fail("WarriorIronward.AddOnReapply 应为 true（可叠加）");
const bt = byName(dim, "BossTenacity");
if (!bt || bt.durationMultiplier !== 0.5 || bt.resetTime !== 12) fail("BossTenacity 应为 DurationMultiplier 0.5 / ResetTime 12");
if (shields.filter((s) => s.addOnReapply).length !== 1) fail("AddOnReapply=true 的护盾应只有 WarriorIronward 一条");
/* 两类减伤的钉：这些值是「改了就说明 SO 换版本 / 抄错」的点，官方面板与 01 都按它们对齐 */
const drPin = {
  HunterSetRune2_RapidFireGuard: [0.25, 0, 2],
  LegendaryPants2: [0.3, 0, 5],
  MonkIronConstitution: [0.6, 0, 6],
  MonkSpiritStreamDamageReduction: [0.03, 0.03, 3],
};
for (const n of Object.keys(drPin)) {
  const x = byName(dr, n);
  if (!x) { fail("truth/status-effects.json 的 damageReduction 缺 " + n); continue; }
  const [b, pl, du] = drPin[n];
  if (x.reductionPercent.base !== b || x.reductionPercent.perLevel !== pl || x.duration.base !== du) {
    fail(n + " 应为 减伤 " + b + " + " + pl + "/级 / 持续 " + du + "s，实为 " + JSON.stringify(x.reductionPercent) + " / " + JSON.stringify(x.duration));
  }
  if (x.filterByDamageType !== false) fail(n + ".FilterByDamageType 应为 false（这四条都不按伤害类型过滤）");
}
const ddrPin = { NumbingCold: [0.3, 3], WarriorDemoralized: [0.05, 0.05, 3] };
for (const n of Object.keys(ddrPin)) {
  const x = byName(ddr, n);
  if (!x) { fail("truth/status-effects.json 的 dealtReduction 缺 " + n); continue; }
  const p0 = ddrPin[n];
  if (x.reductionPercent.base !== p0[0] || x.reductionPercent.perLevel !== (p0.length === 3 ? p0[1] : 0) || x.duration.base !== p0[p0.length - 1]) {
    fail(n + " 的减伤/持续与登记不符：" + JSON.stringify(x.reductionPercent) + " / " + JSON.stringify(x.duration));
  }
}

// 3) 手册侧
if (!fs.existsSync(DOC)) fail("找不到 01-游戏机制.md");
const doc = fs.readFileSync(DOC, "utf8").split("\r\n").join("\n");
/* §3.6.2 的两张小表（状态减伤 4 条 / 攻方减伤 2 条）与 §3.6.3–3.6.5 同源，r36 起只留口径 */
{
  const a2 = doc.indexOf("### 3.6.2 "), b2 = doc.indexOf("### 3.6.3 ");
  if (a2 < 0 || b2 < 0 || a2 >= b2) fail("定位不到 §3.6.2");
  const sec2 = doc.slice(a2, b2);
  if (!sec2.includes("truth/status-effects.json")) fail("§3.6.2 必须指向 truth/status-effects.json 的 damageReduction / dealtReduction");
  const rows2 = sec2.split("\n").filter((l) => /^\|\s*`[^`]+`\s*\|\s*(585\d|66\d{3})\s*\|/.test(l));
  if (rows2.length) fail("§3.6.2 仍在逐条复制减伤状态表（" + rows2.length + " 行），数值机器定义在 truth/status-effects.json 的 damageReduction/dealtReduction");
}

const start = doc.indexOf("### 3.6.3 护盾");
const end = doc.indexOf("### 3.6.6");
if (start < 0 || end < 0 || start >= end) fail("定位不到 §3.6.3–§3.6.6");
const sec = doc.slice(start, end);
const parts = { "3.6.3": "### 3.6.3", "3.6.4": "### 3.6.4", "3.6.5": "### 3.6.5" };
for (const k of Object.keys(parts)) {
  const a = sec.indexOf(parts[k]);
  const b = k === "3.6.5" ? sec.length : sec.indexOf(k === "3.6.3" ? "### 3.6.4" : "### 3.6.5");
  const body = sec.slice(a, b);
  if (!body.includes("truth/status-effects.json")) fail("§" + k + " 必须指向 truth/status-effects.json");
  const rows = body.split("\n").filter((l) => /^\|\s*`[^`]+`\s*\|\s*\d{4,5}\s*\|/.test(l));
  if (rows.length) fail("§" + k + " 仍在逐条复制状态表（" + rows.length + " 行），数值机器定义在 truth/status-effects.json，散文只留口径与例外。首行：" + rows[0].trim().slice(0, 60));
}
// 4) 散文提到的异常名必须在 json 里存在
for (const n of ["ChiWardShield", "MonkSetRune5_Effect4Status", "WarriorIronward", "BossTenacity", "IceBlock", "FrozenLong"]) {
  if (doc.includes(n) && ![].concat(shields, immune, cc, dim).some((x) => x.name === n)) fail("散文提到 " + n + "，但 truth/status-effects.json 里没有");
}
const allNames = new Set([].concat(shields, immune, cc, dim).map((x) => x.name));
// 只在 §3.6.3–§3.6.6 里查孤儿行；§4 状态叠层另有真源，不归本门禁管
const secIds = [...sec.matchAll(/\|\s*`([A-Za-z0-9_]+)`\s*\|\s*(6?\d{4}|585[0-9])\s*\|/g)].map((m) => m[1]);
const orphans = secIds.filter((n) => !allNames.has(n));
if (orphans.length) fail("§3.6.3–3.6.6 里出现 truth 没有的状态行：" + orphans.join(", "));

console.log("OK: 状态效果真源自洽（护盾 " + shields.length + " / 免疫 " + immune.length + " / 控制 " + cc.length + " / 递减 " + dim.length + " / 状态减伤 " + dr.length + " / 攻方减伤 " + ddr.length + "），§3.6.2–3.6.5 只给口径");
