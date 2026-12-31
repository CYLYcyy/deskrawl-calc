#!/usr/bin/env node
/**
 * check-handbook.mjs — 文档身份 / 根视角命令路径门禁（零依赖）
 *
 * 用法：node tools/check-handbook.mjs
 *
 * 为什么只剩这一条：文档层不再有"谁说了算"的争议——结构、工作流与纪律只有一处，
 * 即仓库根的 AGENTS.md（系统自动注入 AI 上下文）。但历史上有 13 处散文自行声明
 * "唯一真相入口 / 最高宪法"，维修者读到两套声明，于是需要一条机器断言：
 * 除 AGENTS.md 之外的任何文档，**不得自行声明排他性权威地位**。
 *
 * 不设否定豁免：正例是"指向 AGENTS.md"，不是"解释为什么不用那句话"——
 * 解释性引用同样会被下一个读者当成声明。
 *
 * 同时守根视角文档（README / SKILL / 项目手册）的工具命令必须带 tools/ 前缀，
 * 不得出现旧子目录裸命令（agent/、build-standalone、solver）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRUCTURE_PAGE = 'AGENTS.md';

const PATTERNS = [
  { re: /唯一\s*(真相|可信)\s*入口/, label: '"唯一真相入口 / 唯一可信入口"' },
  { re: /唯一\s*真相来源/, label: '"唯一真相来源"' },
  { re: /唯一\s*机制真相(来源)?/, label: '"唯一机制真相"' },
  { re: /最高\s*(宪法|文档)/, label: '"最高宪法 / 最高文档"' },
];
const ROOT_FACING_CMD = /(?:node|python3)\s+(?:agent\/|build-standalone|solver)/;

function walkMd(dir, acc = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) walkMd(abs, acc);
    else if (ent.name.endsWith('.md')) acc.push(path.relative(ROOT, abs).split(path.sep).join('/'));
  }
  return acc;
}

const files = [
  ...walkMd(path.join(ROOT, '项目手册')),
  'README.md',
  'SKILL.md',
].filter((rel) => rel !== STRUCTURE_PAGE && fs.existsSync(path.join(ROOT, rel)));

const hits = [];
const pathHits = [];
for (const rel of files) {
  fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n').forEach((line, i) => {
    for (const { re, label } of PATTERNS) {
      if (re.test(line)) hits.push(`${rel}:${i + 1}: ${label} → ${line.trim().slice(0, 90)}`);
    }
    if (ROOT_FACING_CMD.test(line)) pathHits.push(`${rel}:${i + 1}: 根视角文档含子目录裸命令 → ${line.trim().slice(0, 90)}`);
  });
}

if (hits.length || pathHits.length) {
  if (hits.length) console.error(`✗ 文档身份门禁：${hits.length} 处自行声明权威地位`);
  for (const h of hits) console.error('  ' + h);
  if (hits.length) console.error(`\n结构与工作流只有一个定义处：${STRUCTURE_PAGE}。其余文档改为"见 ${STRUCTURE_PAGE}"。`);
  if (pathHits.length) {
    console.error(`✗ 根视角命令路径门禁：${pathHits.length} 处旧子目录裸命令；应统一带 tools/ 前缀`);
    for (const h of pathHits) console.error('  ' + h);
  }
  process.exit(1);
}
console.log(`OK: 身份断言 ${files.length} 份文档均未自行声明权威地位（结构只在 ${STRUCTURE_PAGE}）、根视角命令路径均带 tools/ 前缀`);
process.exit(0);
