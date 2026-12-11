#!/usr/bin/env node
/**
 * check-claims-l1.mjs —— L1 对齐台账门禁
 *
 * truth/claims.json 的每条 claim 都是「算法 vs 游戏事实」的对账项，但过去没写清
 * 引擎到底拿它怎么办：是参与计算、只是台账、还是架构断言。于是「已 aligned」可以
 * 掩盖「引擎根本没实现」——这正是 P3 阶段要关的口子。
 *
 * 本门禁要求每条 claim 带 l1：
 *   computed   参与计算 → 必须有 probe（reconcile 真跑）或 verifiedBy（静态证据/别的工具）
 *   ledger     数量/参与度台账 → 必须有 l1Note 说明由谁守
 *   structural 架构断言 → 必须有 l1Note
 *   inert      机制存在但当前数据下恒为 1 → 必须有 l1Note 说明为什么不影响数字
 * 另外校验 site / verifiedBy 指到的文件真的存在（防止路径漂移后没人发现）。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fail = (m) => { console.error("FAIL: " + m); process.exit(1); };
const claims = JSON.parse(fs.readFileSync(path.join(ROOT, "truth", "claims.json"), "utf8"));
const VALUES = ["computed", "ledger", "structural", "inert"];

if (!claims.meta || !claims.meta.l1) fail("truth/claims.json 缺 meta.l1 说明（枚举含义要写在文件里）");
for (const v of VALUES) if (!claims.meta.l1.values.includes(v)) fail("meta.l1.values 缺 " + v);

const siteStr = (s) => (typeof s === "string" ? s : Object.values(s || {}).join(" "));
const pathRe = /(?:engine|tools|desktop|web|truth|knowledge|项目手册|dist)\/[A-Za-z0-9_.\-\u4e00-\u9fa5/]+/g;
const exists = (p) => {
  const clean = p.replace(/[.,;:)\]]+$/, "");
  return fs.existsSync(path.join(ROOT, clean));
};

const bad = [];
const computedNoProbe = [];
const gateCovered = [];
const docPinned = [];
const dist = { computed: 0, ledger: 0, structural: 0, inert: 0 };
for (const c of claims.claims) {
  if (!VALUES.includes(c.l1)) bad.push(c.id + " 的 l1=" + JSON.stringify(c.l1) + " 不在 " + VALUES.join("/"));
  dist[c.l1] = (dist[c.l1] || 0) + 1;

  if (c.l1 === "computed") {
    if (c.coveredBy) {
      // coveredBy：这条 claim 的机器断言不在 reconcile 里，而在别的门禁里 —— 必须指名 tools/ 下的脚本且文件存在，
      // 否则「已被覆盖」就是一句空话。
      const gs = c.coveredBy.match(/tools\/[A-Za-z0-9_.\-]+/g) || [];
      if (!gs.length) bad.push(c.id + " 的 coveredBy 没有指名 tools/ 下的门禁脚本：" + c.coveredBy);
      for (const g of gs) if (!exists(g)) bad.push(c.id + " 的 coveredBy 指向不存在的脚本：" + g);
      gateCovered.push(c.id + "（" + gs.join(", ") + "）");
    }
    if (!c.probe && !c.verifiedBy && !c.coveredBy) bad.push(c.id + " 标 computed 但既没有 probe、没有 verifiedBy、也没有 coveredBy（等于声称引擎算了，却没有任何东西钉住）");
    if (c.verifiedBy && !exists(c.verifiedBy)) bad.push(c.id + " 的 verifiedBy 指向不存在的文件：" + c.verifiedBy);
    if (!c.probe && !c.coveredBy) {
      computedNoProbe.push(c.id + (c.verifiedBy ? "（" + c.verifiedBy + "）" : ""));
      if (c.verifiedBy && !c.verifiedBy.startsWith("tools/")) docPinned.push(c.id + "（" + c.verifiedBy + "）");
    }
  } else {
    if (!c.l1Note || c.l1Note.length < 10) bad.push(c.id + " 标 " + c.l1 + " 但没写 l1Note（为什么它不进计算）");
  }

  for (const m of siteStr(c.site).match(pathRe) || []) {
    if (!exists(m)) bad.push(c.id + " 的 site 指向不存在的文件：" + m);
  }
}

if (bad.length) fail("L1 台账不自洽（" + bad.length + " 处）：\n  - " + bad.join("\n  - "));

const execPinned = dist.computed - computedNoProbe.length;
console.log("OK: " + claims.claims.length + " 条 claim 都写明了 L1 去向（computed " + dist.computed
  + " / ledger " + dist.ledger + " / structurally " + dist.structural + " / inert " + dist.inert + "）");
console.log("    可执行钉住 " + execPinned + " 条；由别的门禁钉住或只有静态证据 " + computedNoProbe.length + " 条："
  + (computedNoProbe.join(", ") || "无"));
if (gateCovered.length) console.log("    另有 " + gateCovered.length + " 条由别的门禁覆盖：" + gateCovered.join("、"));
if (docPinned.length) console.log("    注意：其中 " + docPinned.length + " 条只有指令级反汇编证据、没有可执行断言（"
  + docPinned.join(", ") + "）——它们是目前理解与实现之间最薄的一环，后续补不变量优先照顾。");
