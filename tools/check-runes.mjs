#!/usr/bin/env node
/**
 * check-runes.mjs —— 符文「多效果」完整性门禁
 *
 * 背景：一枚符文可能同时有【属性】和【技能等级】两栏（241 枚里 124 枚如此，
 * 其中 2 枚还有两条属性）。界面曾只显示其中一条：bridge 的 runeDelta 要求
 * baseline 里也有同一个键，于是 maxHealth/armor/magicResist 被整体丢弃，
 * vs.*（对象）被 typeof 挡掉 —— 112 枚少报、37 枚空白。
 *
 * 守三件事（都是可执行断言，不是文案）：
 *  1. 每枚符文「声明的效果」必须一条不少地出现在 runeDelta 的 effects 里，键与数值都要对上；
 *  2. 数值口径只有一个实现：engine/runes.js 的 runeEffects（= applyRunes 的 base+(lv-1)*per）；
 *  3. 每个属性键都要有中文标签（网页 RUNE_STAT_LABEL/RUNE_VS_LABEL），
 *     不许把机器键（stat22、vs.xxx）甩到用户脸上。
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SO_TO_ID } from "./build-skill-cycles.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fail = (m) => { console.error("FAIL: " + m); process.exit(1); };
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

// ── 1) 在 vm 里装引擎，拿到唯一实现 runeEffects ─────────────────────────────
const ctx = { window: {}, console, Math, JSON, Object, Array, Number, String, Boolean, Date };
ctx.globalThis = ctx; ctx.window = ctx;
vm.createContext(ctx);
for (const f of ["data.js", "affix.js", "runes.js", "minion-data.js", "engine.js"]) {
  vm.runInContext(read("engine/" + f), ctx, { filename: f });
}
const RD = ctx.window.RuneData;
if (!RD || !Array.isArray(RD.RUNES)) fail("engine/runes.js 没有导出 RUNES");
if (typeof RD.runeEffects !== "function") fail("engine/runes.js 没有导出 runeEffects（展示项的唯一实现）");

// ── 1b) 每枚符文的 so→id 必须等于 engine/ability-map.mjs 的统一映射 ─────────
// 历史上 h_flare（照明弹）与 h_arctrap（奥术陷阱）在 5 枚符文中互换，旧门禁只核
// 数值对账、不核技能身份，静默通过。这里钉死 SO 真源 id 与引擎技能 id 的对应。
const mapBad = [];
for (const r of RD.RUNES) {
  for (const a of (r.ability || [])) {
    if (!a || !a.so || !a.id) continue;
    const want = SO_TO_ID[a.so];
    if (want !== a.id) mapBad.push(r.id + "：so=" + a.so + " 应映射为 " + (want || "（未登记）") + "，却声明 id=" + a.id);
  }
}
if (mapBad.length) fail("符文技能映射与 SO→技能统一表不符（" + mapBad.length + " 处）：\n  " + mapBad.slice(0, 20).join("\n  "));

const declared = (r) => {
  const out = [];
  for (const k of Object.keys(r.stat || {})) out.push("stat:" + k);
  for (const a of (r.ability || [])) if (a && a.id) out.push("ability:" + a.id);
  return out;
};

// ── 2) 向 bridge 要「引擎实际算到了什么」（每个等级都过一遍 1 与 6）───────
const bridge = path.join(ROOT, "engine", "bridge.mjs");
const ask = (level) => {
  const req = { id: "l" + level, method: "runeDelta", params: { classKey: "warrior", level, picks: RD.RUNES.map((r) => ({ id: r.id, level })) } };
  const res = spawnSync(process.execPath, [bridge], { input: JSON.stringify(req) + "\n", encoding: "utf8" });
  if (res.status !== 0) fail("bridge 退出码 " + res.status + "：" + (res.stderr || "").slice(0, 400));
  const line = (res.stdout || "").split(/\r?\n/).find((x) => x.indexOf('"id":"l' + level + '"') >= 0);
  if (!line) fail("bridge 没有返回 level=" + level + " 的 runeDelta 结果");
  const el = JSON.parse(line);
  if (!el.ok) fail("runeDelta 报错：" + JSON.stringify(el.error || el).slice(0, 300));
  const byId = {};
  for (const row of el.result.rows || []) byId[row.id] = row;
  return byId;
};

const bad = [];
for (const level of [1, 6]) {
  const rows = ask(level);
  for (const r of RD.RUNES) {
    const row = rows[r.id];
    if (!row) { bad.push(r.id + " L" + level + "：runeDelta 里没有这一枚"); continue; }
    const want = declared(r);
    const got = (row.effects || []).map((e) => e.kind + ":" + e.key);
    if (want.length !== got.length) {
      bad.push(r.id + " L" + level + "：声明 " + want.length + " 条（" + want.join("/") + "），展示 " + got.length + " 条（" + got.join("/") + "）");
      continue;
    }
    for (const w of want) if (got.indexOf(w) < 0) bad.push(r.id + " L" + level + "：少了 " + w);
    // 数值必须与 runeEffects 逐位一致（防两处各算一套）
    const ref = RD.runeEffects(r, level);
    for (const e of row.effects || []) {
      const m = ref.find((x) => x.kind === e.kind && x.key === e.key);
      if (!m) { bad.push(r.id + " L" + level + "：runeEffects 里没有 " + e.kind + ":" + e.key); continue; }
      if (Math.abs((Number(e.value) || 0) - (Number(m.value) || 0)) > 1e-6) {
        bad.push(r.id + " L" + level + "：" + e.key + " 数值 " + e.value + " ≠ runeEffects " + m.value);
      }
      // 声明了却没进属性池 = 引擎没算它（旧 bug 的形态：生命/护甲/对减速整条丢失）。
      // 数值为 0 的条目不进池是正常的（applyRunes 会跳过 0）。
      if (e.applied !== true && Math.abs(Number(m.value) || 0) > 1e-9) {
        bad.push(r.id + " L" + level + "：" + e.key + " 声明了但引擎没算（applied=false）");
      }
    }
  }
}
if (bad.length) fail("符文效果展示不完整（" + bad.length + " 处）：\n  " + bad.slice(0, 20).join("\n  "));

// ── 3) 每个属性键都要有中文标签 ────────────────────────────────────────────
// 新 web 架构（Web 2.0）：标签唯一映射表在 web/src/rune-labels.js；同时扫 web/src 其余源码，
// 兼容旧版把标签内联在 app.js 的写法。不再依赖已移除的 web/app.js。
const web = fs.readdirSync(path.join(ROOT, "web", "src"))
  .filter((f) => f.endsWith(".js"))
  .map((f) => read("web/src/" + f))
  .join("\n");
const missingLabel = [];
const seen = new Set();
for (const r of RD.RUNES) for (const k of Object.keys(r.stat || {})) seen.add(k);
for (const k of seen) {
  const bare = k.indexOf("vs.") === 0 ? k.slice(3) : k;
  const inWeb = web.indexOf("'" + k + "'") >= 0 || web.indexOf('"' + k + '"') >= 0 || web.indexOf(bare + ":") >= 0 || web.indexOf(bare + "'") >= 0;
  if (!inWeb) missingLabel.push("web/src 缺 " + k);
}
if (missingLabel.length) fail("属性键没有中文标签，界面会把机器键甩给用户：\n  " + missingLabel.join("\n  "));

// ── 4) 两条属性的符文与套装 III 的已知真源（回归锚点）────────────────────
const w12 = RD.RUNES.find((r) => r.id === "WarriorSetRune1_2");
if (!w12 || Object.keys(w12.stat || {}).length !== 2) fail("WarriorSetRune1_2 应有两条属性（最大生命+护甲）");
const m43 = RD.RUNES.find((r) => r.id === "MonkSetRune4_3");
if (!m43 || !m43.stat || !m43.stat.special) fail("MonkSetRune4_3 应是 Stat61 特殊技能伤（SO: 15 + 1.5/级），不是技能等级");
if ((m43.ability || []).length) fail("MonkSetRune4_3 的 AbilityLevels 在 SO 里为空，不该有技能等级");

// ── 5) 套装档位：SO 给的每条效果都要在引擎的 SETS 里有着落 ────────────────
// 一个档位可以有 2–3 个 EquipmentEffect（truth/rune-sets.json 的 effects 数组）。
// 引擎只建模一部分，但**不能漏登记**：档位必须有 text（用户看得到），
// 且多效果档必须有 note（作者读过 SO，知道不止一条）。
const RS = JSON.parse(read("truth/rune-sets.json"));
const SETS = RD.SETS || [];
const setBad = [];
const multiTiers = [];
for (const name of Object.keys(RS.sets || {})) {
  const so = RS.sets[name];
  const eng = SETS.find((x) => x.id === name);
  if (!eng) { setBad.push(name + "：engine/runes.js 的 SETS 里没有这套"); continue; }
  for (const t of so.tiers || []) {
    const b = (eng.bonus || {})[t.count];
    if (!b) { setBad.push(name + " " + t.count + " 件：SETS 缺这一档"); continue; }
    if (!b.text || !String(b.text).trim()) setBad.push(name + " " + t.count + " 件：档位没有 text");
    if ((t.effects || []).length >= 2) {
      multiTiers.push(name + "@" + t.count);
      if (!b.note || !String(b.note).trim()) setBad.push(name + " " + t.count + " 件：SO 有 " + t.effects.length + " 条效果，档位却没有 note");
    }
    // Stat64 是承伤属性 takenDR；这里只校验「有如实登记」，不是说它已计入输出。
    // 百分比界面用 24/25/30，truth 保存小数；逐档相加兼容同档多条减伤。
    const wantDr = (t.modifiers || []).filter((m) => m.stat === 64).reduce((n, m) => n + Number(m.base || 0) * 100, 0);
    const gotDr = Number(b.stat && b.stat.takenDR || 0);
    if (Math.abs(wantDr - gotDr) > 1e-4) {
      setBad.push(name + " " + t.count + " 件：SO Stat64 承伤减 " + wantDr + "% 登记为 takenDR " + gotDr + "%");
    }
  }
}
if (setBad.length) fail("套装档位与真源不符（" + setBad.length + " 处）：\n  " + setBad.slice(0, 20).join("\n  "));

console.log("OK: " + RD.RUNES.length + " 枚符文在 L1/L6 的声明效果与 runeDelta 逐条对齐；属性键全部有中文标签；" + SETS.length + " 套套装 " + multiTiers.length + " 个多效果档都有 text/note，Stat64 承伤减免登记与真源一致");
