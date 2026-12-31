#!/usr/bin/env node
/**
 * check-kb-clean.mjs — 知识库生成物干净门禁（verify:kb-clean，零依赖）
 *
 * 为什么存在：build-kb 曾因读取已删除字段，把 undefined 写进知识库与 kb.json/kb-data.js。
 * 只扫知识库产物；单文件网页内含 JS 源码，undefined/NaN 是合法字面量，不扫。
 * 用法：node tools/check-kb-clean.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KDIR = path.join(ROOT, 'knowledge');
const BAD = /undefined|NaN|\[object Object\]/;

if (!fs.existsSync(KDIR)) {
  console.error('FAIL: 缺少 knowledge/（先跑 node tools/flow.mjs build）');
  process.exit(1);
}

const files = [
  ...fs.readdirSync(KDIR).filter((f) => f.endsWith('.md')).sort().map((f) => path.join(KDIR, f)),
  path.join(KDIR, 'kb.json'),
  path.join(KDIR, 'kb-data.js'),
];
let hits = 0;
for (const fp of files) {
  if (!fs.existsSync(fp)) {
    console.error('FAIL: 缺少知识库生成物 ' + path.relative(ROOT, fp));
    process.exit(1);
  }
  const lines = fs.readFileSync(fp, 'utf8').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (BAD.test(lines[i])) {
      hits++;
      console.error(path.relative(ROOT, fp) + ':' + (i + 1) + ': ' + lines[i].trim().slice(0, 140));
    }
  }
}
if (hits) {
  console.error('FAIL: 知识库生成物含 ' + hits + ' 处未解析值（undefined/NaN/[object Object]）');
  process.exit(1);
}
console.log('OK: 知识库 ' + files.length + ' 个产物无未解析值');
process.exit(0);
