#!/usr/bin/env node
/**
 * check-repo-structure.mjs —— 仓库结构门禁（把「结构」变成可执行断言）
 *
 * 守的是 AGENTS.md §6 的三问与 §9 的文件地图，不是代码细节：
 *  1. tools/ 下每个脚本（.mjs/.py/.ps1）都必须有入口（flow 阶段）或在 MANUAL 里带理由——不允许「写了一次就忘」的脚本；
 *  2. truth/ 下每份 json 都至少被一个别的文件引用——不允许孤儿真源；
 *  3. flow.mjs 引用的文件都存在（防止改了文件名忘了改工作流）；
 *  4. git 只跟踪该跟踪的：无死目录、无 bin/obj、生成物只允许白名单；
 *  5. CI 调 flow，不另写一份命令清单；
 *  6. 生成物目录与 AGENTS.md 的地图一致。
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fail = (m) => { console.error("FAIL: " + m); process.exit(1); };
const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");

// 手动工具：不对应自动化阶段，但必须有理由（写在这里等于承认它靠人跑）
const MANUAL = {
  "tools/baseline.mjs": "DPS 前后对比，diff 需人工判读，故不进 verify（用法写在脚本头部）",
  "tools/talent-map.mjs": "纯数据映射（TalentData 的 SO 名 → engine flag）＋未接清单，被 build/check-talent-structure 共用，没有自己的阶段",
  "tools/bake-poster-blur.py": "设计资产烘焙工具：改海报时才手工重跑，产物 assets/poster-rooftop-blur.jpg 入库（不是每次构建都重生成）",
  "tools/cross_validate.py": "双引擎交叉校验：需外部 Deskrawl-Reverse 的 deskrawl_calc 作者引擎（设 REVERSE_TOOLS 或放同级仓库），进不了 CI",
  "tools/ingest-memory-map.py": "生成 truth/memory-map.json：依赖本机游戏安装与 GameAssembly.dll 指纹，游戏更新后手工重跑（--check）",
  "tools/live-save-state.py": "L0 证据工具：读活进程内存的巅峰/装备/天赋/技能态，需游戏运行 + 外部 mem_probe，不进构建",
  "tools/live_read.py": "L0 证据工具：只读内存探针（七池聚合 + Character 字段），需游戏运行 + 外部 mem_probe，不进构建",
  "tools/save-read.ps1": "L0 证据工具：只读解密 DDS2 存档到 .audit（不入库），手工运行",
};

// 允许入库的生成物（其余生成物只该在 dist/ 且被 .gitignore 覆盖）
const GENERATED_TRACKED = [
  /^dist\/deskrawl-lab\.html$/,
  /^knowledge\//,
  /^VERIFICATION\.md$/,
  /^COVERAGE\.md$/,
  /^项目手册\/01-游戏机制\/01-机制索引\.md$/,
];

const flowPath = path.join(ROOT, "tools", "flow.mjs");
if (!fs.existsSync(flowPath)) fail("tools/flow.mjs 不存在——工作流入口是唯一入口，不能删");
const flow = fs.readFileSync(flowPath, "utf8");
// 步骤表在 2026-12-30 拆到 flow-steps.mjs；脚本入口与引用要按两张表合起来判
const stepsPath = path.join(ROOT, "tools", "flow-steps.mjs");
const flowAll = flow + "\n" + (fs.existsSync(stepsPath) ? fs.readFileSync(stepsPath, "utf8") : "");

// 1+3) tools 有入口；flow 引用的文件存在
const toolDirs = [path.join(ROOT, "tools"), path.join(ROOT, "tools", "visual")];
const tools = [];
for (const d of toolDirs) {
  if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d)) if (/\.(mjs|py|ps1)$/.test(f)) tools.push(rel(path.join(d, f)));
}
const noEntry = tools.filter((t) => !flowAll.includes(path.basename(t)) && !MANUAL[t]);
if (noEntry.length) fail("这些脚本既不在 flow 阶段里，也没在 MANUAL 里说明理由：" + noEntry.join(", "));
for (const [t, why] of Object.entries(MANUAL)) {
  if (!fs.existsSync(path.join(ROOT, t))) fail("MANUAL 里的 " + t + " 已不存在，请删掉这条（理由：" + why + "）");
}
const flowRefs = new Set([...flowAll.matchAll(/["'](tools\/[A-Za-z0-9_\-\/]+\.(?:mjs|py|ps1))["']/g)].map((m) => m[1]));
for (const r of flowRefs) if (!fs.existsSync(path.join(ROOT, r))) fail("flow.mjs 引用了不存在的文件：" + r);

// 2) truth/ 无孤儿
const truthDir = path.join(ROOT, "truth");
const truthFiles = fs.readdirSync(truthDir).filter((f) => f.endsWith(".json"));
const textExt = /\.(mjs|js|json|md|yml|cs|xml|ps1)$/;
const corpus = [];
const SKIP_DIRS = new Set([".git", "node_modules", ".workbuddy", ".audit", "dist", "bin", "obj"]);
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (textExt.test(e.name)) corpus.push({ rel: rel(p), text: fs.readFileSync(p, "utf8") });
  }
})(ROOT);
const orphanTruth = truthFiles.filter((t) => !corpus.some((c) => c.rel !== "truth/" + t && c.text.includes(t)));
if (orphanTruth.length) fail("truth/ 里这些文件没有任何消费者（孤儿真源）：" + orphanTruth.join(", "));

// 4) git 只跟踪该跟踪的
let tracked = [];
try {
  tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
} catch (e) {
  fail("读不到 git ls-files（需要在 git 仓库根运行）：" + e.message);
}
const dead = tracked.filter((f) => /^src\//.test(f) || /\/(bin|obj)\//.test(f));
if (dead.length) fail("仓库里跟踪了构建残留/死目录（应删或 gitignore）：" + dead.slice(0, 8).join(", ") + (dead.length > 8 ? " …共 " + dead.length + " 个" : ""));
// truth/ 不是生成物，是可写的真源层（L0），本书不在此管
const badGen = tracked.filter((f) => /^(knowledge|dist)\//.test(f) && !GENERATED_TRACKED.some((re) => re.test(f)));
if (badGen.length) fail("这些生成物不该入库（或需加入白名单并说明）：" + badGen.slice(0, 8).join(", "));

// 5) CI 只调 flow，不另写命令清单
const ciPath = path.join(ROOT, ".github", "workflows", "verify.yml");
if (!fs.existsSync(ciPath)) fail(".github/workflows/verify.yml 不存在——CI 是主链的第二道闸");
const ci = fs.readFileSync(ciPath, "utf8");
const runCmds = [...ci.matchAll(/^\s*run:\s*(.+?)\s*$/gm)].map((m) => m[1].trim());
const badRuns = runCmds.filter((c) => !/^node tools\/flow\.mjs (build|verify|fresh)$/.test(c));
if (badRuns.length) fail("CI 的 run 步骤只允许 node tools/flow.mjs build|verify|fresh，禁止另写命令清单：" + badRuns.join(" | "));
for (const stage of ["build", "verify", "fresh"]) {
  const cmd = "node tools/flow.mjs " + stage;
  if (!runCmds.includes(cmd)) fail("CI 没调 " + cmd);
}

// 6) 目录地图与 AGENTS.md 一致
for (const need of ["AGENTS.md", "README.md", "SKILL.md", "truth", "engine", "tools", "web", "desktop", "项目手册", "项目手册/核查/证据", "项目手册/核查/决策", "项目手册/核查/交接"]) {
  if (!fs.existsSync(path.join(ROOT, need))) fail("AGENTS.md §9 列出的 " + need + " 不存在");
}
const agents = fs.readFileSync(path.join(ROOT, "AGENTS.md"), "utf8");
for (const cmd of ["verify", "build", "ingest", "ship", "fresh", "visual"]) {
  if (!agents.includes("node tools/flow.mjs " + cmd)) fail("AGENTS.md §7 缺少 flow 阶段 " + cmd);
}

console.log("OK: 结构自洽（" + tools.length + " 个脚本都有入口、truth " + truthFiles.length + " 份无孤儿、跟踪 " + tracked.length + " 个文件无残留、CI 调 flow）");
