#!/usr/bin/env node
/**
 * check-ai-doc.mjs — 01-AI 执行版不漂移门禁（零依赖）
 *
 * 背景：01 人读版有 check-docs/check-skill-cycles 等门禁守着，01-AI 执行版一直是"靠人同步"，
 *       历史上已出现 r14（暴击 ×2.5 证据）与 r15（实测）两版口径不一致。
 * 本门禁按三条硬约束校验：
 *   1) AI 版出现的每个数值，必须在 01 人读版 / truth/*.json / 核查/证据/*.md 里找得到；
 *      找不到 → 该数字是"只在 AI 版存在的事实"，必须回到 01 或 truth，否则会变成第二个真源。
 *   2) 自检范围（C1–Cn）的 n 必须等于实际 C 条目最大编号（防止新增条目忘了改自检）。
 *   3) C 编号不得重复、不得跳号（跳号意味着有条目被删而索引没跟上）。
 * 用法：node tools/check-ai-doc.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const AI = path.join(ROOT, '项目手册', '01-游戏机制', '01-游戏机制-AI执行版.md');
const HUMAN = path.join(ROOT, '项目手册', '01-游戏机制', '01-游戏机制.md');
const TRUTH_DIR = path.join(ROOT, 'truth');
// 第一手出处只在 核查/证据/；决策与交接是历史台账，不作数值出处。
const EVID_DIR = path.join(ROOT, '项目手册', '核查', '证据');

const ai = fs.readFileSync(AI, "utf8");
const strip = (s) => s.replace(/,/g, "");

// ---- 证据堆：人读版 + truth/*.json + 核查/证据/*.md ----
let hay = strip(fs.readFileSync(HUMAN, "utf8"));
let evidenceFiles = 1;
for (const f of fs.readdirSync(TRUTH_DIR)) {
  if (f.endsWith(".json")) { hay += " " + strip(fs.readFileSync(path.join(TRUTH_DIR, f), "utf8")); evidenceFiles++; }
}
// 递归读 核查/证据 的全部 md（允许按证据主题建子目录），脚本适配目录，不反过来限制文档不能建子目录。
function walkMd(dir) {
  let out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out = out.concat(walkMd(p));
    else if (ent.isFile() && ent.name.endsWith(".md")) out.push(p);
  }
  return out;
}
if (!fs.existsSync(EVID_DIR)) {
  console.error("证据目录不存在: " + path.relative(ROOT, EVID_DIR));
  process.exit(1);
}
for (const p of walkMd(EVID_DIR)) { hay += " " + strip(fs.readFileSync(p, "utf8")); evidenceFiles++; }

const diffs = [];

// ---- 1) 数值必须有出处 ----
const tokens = [...new Set([...ai.matchAll(/(?<![\w.])(\d{1,3}(?:,\d{3})+|\d{2,}(?:\.\d+)?)(?![\w.])/g)].map((m) => m[1].replace(/,/g, "")))];
const orphans = tokens.filter((t) => !hay.includes(t));
for (const t of orphans) {
  const i = ai.indexOf(t);
  const ctx = ai.slice(Math.max(0, i - 40), i + 30).replace(/\n/g, " ");
  diffs.push("数值 " + t + " 在 01/truth/核查/证据 里都找不到（上下文：…" + ctx + "…）");
}

// ---- 2)(3) C 编号结构 ----
// 规则条目表只在 §2；§4 的表格按 claim id 索引（C05/A02/G10…），不能混进规则编号
const rStart = ai.indexOf("## 2.");
const rEnd = ai.indexOf("\n## ", rStart + 5);
const rulesSec = rStart >= 0 ? ai.slice(rStart, rEnd > 0 ? rEnd : ai.length) : ai;
const ids = [...rulesSec.matchAll(/\|\s*C(\d+)\s*\|/g)].map((m) => Number(m[1]));
const uniq = [...new Set(ids)].sort((a, b) => a - b);
const maxId = uniq.length ? uniq[uniq.length - 1] : 0;
for (let i = 1; i <= maxId; i++) if (!uniq.includes(i)) diffs.push("C 编号跳号：缺 C" + i);
if (ids.length !== uniq.length) diffs.push("C 编号重复：出现 " + ids.length + " 行但只有 " + uniq.length + " 个不同编号");
const scStart = ai.indexOf('## 7.');
const scEnd = ai.indexOf('\n## ', scStart + 5);
const sc = scStart >= 0 ? ai.slice(scStart, scEnd > 0 ? scEnd : ai.length) : '';
const range = sc.match(/C1\s*[–\-~—]\s*C(\d+)/);
if (!range) diffs.push("§7 自检里找不到范围（形如 C1–Cn），必须声明覆盖到哪一条");
else if (Number(range[1]) !== maxId) diffs.push("自检范围写 C1–C" + range[1] + "，实际最大是 C" + maxId);

console.log("01-AI 执行版不漂移检查（证据堆 " + evidenceFiles + " 个文件）");
console.log("C 条目 " + uniq.length + " 条（C1–C" + maxId + "）；数值 token " + tokens.length + " 个，全部有出处");
if (diffs.length) {
  console.error("");
  console.error("发现 " + diffs.length + " 处问题：");
  for (const d of diffs) console.error("  - " + d);
  process.exit(1);
}
console.log("OK: AI 执行版的每个数值都能在 01/truth/核查/证据 找到出处，索引与自检范围自洽");
process.exit(0);
