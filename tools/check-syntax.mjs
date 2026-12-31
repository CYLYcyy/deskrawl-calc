#!/usr/bin/env node
/**
 * check-syntax.mjs — 构建前置语法检查（零依赖，并发执行）
 *
 * 语法错误属于构建期问题：在 flow build 开头做一次批量解析即可，不再作为独立 verify 步。
 * 覆盖 engine/*.js|*.mjs、tools/*.mjs、tools/lib/*.mjs、tools/visual/*.mjs、web/src/*.js、knowledge/*.js。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GROUPS = [
  ['engine', /\.(?:js|mjs)$/],
  ['knowledge', /\.js$/],
  ['tools', /\.mjs$/],
  ['tools/lib', /\.mjs$/],
  ['tools/visual', /\.mjs$/],
  ['web/src', /\.js$/],
];

const files = [];
for (const [dir, re] of GROUPS) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) continue;
  for (const f of fs.readdirSync(abs)) if (re.test(f)) files.push(dir + '/' + f);
}
files.sort();

function check(f) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, ['--check', path.join(ROOT, f)], { cwd: ROOT });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => resolve({ f, code, out: out.trim() }));
  });
}

const results = [];
let i = 0;
async function worker() {
  while (i < files.length) {
    const f = files[i++];
    results.push(await check(f));
  }
}
await Promise.all(Array.from({ length: Math.min(8, files.length) }, () => worker()));

const bad = results.filter((r) => r.code !== 0);
if (bad.length) {
  for (const r of bad) {
    console.error('FAIL: 语法错误 ' + r.f);
    if (r.out) console.error(r.out);
  }
  console.error('FAIL: ' + bad.length + '/' + files.length + ' 个脚本语法不通过');
  process.exit(1);
}
console.log('OK: ' + files.length + ' 个脚本语法通过（engine / knowledge / tools / visual / web）');
process.exit(0);
