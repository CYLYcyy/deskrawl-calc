#!/usr/bin/env node
/**
 * check-handbook.mjs — 手册口径 / 文档身份双重防复发门禁（零依赖）
 *
 * 用法：node tools/check-handbook.mjs
 *
 * 背景：U12 事故里 03 手册写死了 `dps 150371`（错误值）和"暴击期望 = 1+暴率×(暴伤总值−100%)"
 *（已证伪口径），却能在 CI 全绿下长期存活——因为文档层没有任何门禁。
 *
 * 本门禁守两组线：
 *   第一组（口径，只查 03 两份）
 *     1. 错误口径不得作为「事实断言」写回（基线 dps 数字、"暴伤总值−100%"、真源条数、engine/ 前缀）。
 *     2. 更根本：03 是工作流约定，不是数值真源——**不得在手册里复写任何流动数值**（双写即漂移源）。
 *   第二组（身份，查 项目手册/** 全量 + README.md + SKILL.md）
 *     文档身份与权威链只有一处定义处：`项目手册/00-文档身份与权威链.md`。
 *     其他文档不得自行声明"唯一真相入口 / 唯一可信入口 / 唯一机制真相 / 最高宪法 / 最高文档"——
 *     这类断言只能指向 00 页。历史事故：13 处旧表述与 00 页并存，维修者读到两套声明。
 *
 * 误伤防护（仅第一组）：说明性文字里"dps 150371 是错误值""禁止用暴伤总值−100%"这类**否定语境**是允许的。
 * 判据 = 同一行出现「数值/错误模式」且**不含**否定标记（错误/证伪/禁止/漂移/删除/过期/复写/改为/错降）。
 * 第二组**不设否定豁免**：正例是"指向 00 页"，不是"解释为什么不再用这句话"。
 * 任一命中 → exit 1。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const FILES = [
  '项目手册/03-AI工作约定/03-AI工作约定.md',
  '项目手册/03-AI工作约定/03-AI工作约定-AI执行版.md',
];

// 否定语境标记：同一行含这些词，说明是在"解释错误/禁止项"，不是把它当事实断言。
const NEG = /错误|证伪|禁止|不可用|不许|漂移|删除|删 |过期|复写|改为|错降|纠正|误判|旧值|不再是|不再写|以.*为准|输出为准/;

// 断言性错误模式（命中且无否定标记 = 复发）
const PATTERNS = [
  { re: /dps\s+\d{5,6}/i, label: '基线 dps 具体数字（应引用工具输出）' },
  { re: /暴伤总值\s*[−\-]\s*100%/, label: '暴击"暴伤总值−100%"（U12 已证伪）' },
  { re: /真源\s*\d+\s*条/, label: '真源条数（应对照真源文件）' },
  { re: /带\s*`?engine\/\s*`?\s*前缀/, label: '命令带 engine/ 前缀（旧 cwd，现为 tools/）' },
];

const hits = [];
for (const rel of FILES) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) { hits.push(`${rel}: 文件缺失`); continue; }
  const lines = fs.readFileSync(p, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (NEG.test(line)) return; // 否定语境：解释错误，放行
    for (const { re, label } of PATTERNS) {
      if (re.test(line)) hits.push(`${rel}:${i + 1}: ${label} → ${line.trim().slice(0, 90)}`);
    }
  });
}

// ── 第二组：文档身份断言（只允许出现在 00 页） ─────────────────────────────
const IDENTITY_PAGE = '项目手册/00-文档身份与权威链.md';
const ID_PATTERNS = [
  { re: /唯一\s*(真相|可信)\s*入口/, label: '"唯一真相入口 / 唯一可信入口"' },
  { re: /唯一\s*真相来源/, label: '"唯一真相来源"' },
  { re: /唯一\s*机制真相(来源)?/, label: '"唯一机制真相"' },
  { re: /最高\s*(宪法|文档)/, label: '"最高宪法 / 最高文档"' },
];

function walkMd(dir, acc = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) walkMd(abs, acc);
    else if (ent.name.endsWith('.md')) {
      acc.push(path.relative(ROOT, abs).split(path.sep).join('/'));
    }
  }
  return acc;
}

const idFiles = [
  ...walkMd(path.join(ROOT, '项目手册')),
  'README.md',
  'SKILL.md',
].filter((rel) => rel !== IDENTITY_PAGE);

const idHits = [];
for (const rel of idFiles) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) continue;
  fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
    for (const { re, label } of ID_PATTERNS) {
      if (re.test(line)) idHits.push(`${rel}:${i + 1}: ${label} 应改为指向 00 页 → ${line.trim().slice(0, 90)}`);
    }
  });
}

if (hits.length || idHits.length) {
  if (hits.length) {
    console.error(`✗ 03 手册口径防复发门禁：${hits.length} 处断言性写法`);
    for (const h of hits) console.error('  ' + h);
    console.error('\n流动数值不得写进 03（双写即漂移源）；错误口径不得作为事实断言。否定语境的解释文字不受影响。');
  }
  if (idHits.length) {
    console.error(`✗ 文档身份门禁：${idHits.length} 处自行声明权威地位`);
    for (const h of idHits) console.error('  ' + h);
    console.error(`\n文档身份只有一个定义处：${IDENTITY_PAGE}。其余文档改为"身份与裁决顺序见 00 页"。`);
  }
  process.exit(1);
}
console.log(
  `OK: 口径 ${FILES.length} 份 03 手册无断言性错误值；身份断言 ${idFiles.length} 份文档全部让位于 00 页`
);
process.exit(0);
