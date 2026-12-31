#!/usr/bin/env node
/**
 * check-syntax.mjs — 前端 / 工具 / 引擎脚本语法门禁（verify:syntax，零依赖）
 *
 * 为什么存在：前端逻辑改动占提交历史大半；build 只内联不解析 JS，语法错误要到
 * 浏览器运行才暴露。覆盖 engine/*.js|*.mjs、knowledge/*.js、tools/*.mjs、
 * tools/visual/*.mjs、web/src/*.js。
 * 用法：node tools/check-syntax.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GROUPS = [
  ['engine', /\.(?:js|mjs)$/],
  ['knowledge', /\.js$/],
  ['tools', /\.mjs$/],
  ['tools/visual', /\.mjs$/],
  ['web/src', /\.js$/],
];

const files = [];
for (const [dir, re] of GROUPS) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) continue;
  for (const f of fs.readdirSync(abs)) {
    if (re.test(f)) files.push(dir + '/' + f);
  }
}
files.sort();

let bad = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', path.join(ROOT, f)], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) {
    bad++;
    console.error('FAIL: 语法错误 ' + f);
    console.error(((r.stderr || '') + (r.stdout || '')).trim());
  }
}
if (bad) {
  console.error('FAIL: ' + bad + '/' + files.length + ' 个脚本语法不通过');
  process.exit(1);
}
console.log('OK: ' + files.length + ' 个脚本语法通过（engine / knowledge / tools / visual / web）');
process.exit(0);
