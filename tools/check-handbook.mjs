#!/usr/bin/env node
/**
 * check-handbook.mjs — 03 手册口径防复发门禁（零依赖）
 *
 * 用法：node tools/check-handbook.mjs
 *
 * 背景：U12 事故里 03 手册写死了 `dps 150371`（错误值）和"暴击期望 = 1+暴率×(暴伤总值−100%)"
 *（已证伪口径），却能在 CI 全绿下长期存活——因为文档层没有任何门禁。
 *
 * 本门禁守两条线：
 *   1. 错误口径不得作为「事实断言」写回（基线 dps 数字、"暴伤总值−100%"、真源条数、engine/ 前缀）。
 *   2. 更根本：03 是工作流约定，不是数值真源——**不得在手册里复写任何流动数值**（双写即漂移源）。
 *
 * 误伤防护：说明性文字里"dps 150371 是错误值""禁止用暴伤总值−100%"这类**否定语境**是允许的。
 * 判据 = 同一行出现「数值/错误模式」且**不含**否定标记（错误/证伪/禁止/漂移/删除/过期/复写/改为/错降）。
 * 命中断言性写法 → exit 1。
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

if (hits.length) {
  console.error(`✗ 03 手册口径防复发门禁：${hits.length} 处断言性写法`);
  for (const h of hits) console.error('  ' + h);
  console.error('\n流动数值不得写进 03（双写即漂移源）；错误口径不得作为事实断言。否定语境的解释文字不受影响。');
  process.exit(1);
}
console.log(`OK: ${FILES.length} 份 03 手册无断言性错误值，流动数值均以真源/工具输出为准`);
process.exit(0);
