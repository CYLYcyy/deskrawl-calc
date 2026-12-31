#!/usr/bin/env node
/**
 * verify:delivery —— 三端交付物一致、skill 包自洽、桌面接线、视觉基线仍在（聚合入口）
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WEB_REF } from './visual/baselines.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG = path.join(ROOT, 'dist', 'skill', 'deskrawl-damage-analyst');
const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };
let passed = 0;

function sub(id, script) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', script)], { cwd: ROOT, encoding: 'utf8', timeout: 600000 });
  const lines = ((r.stdout || '') + (r.stderr || '')).trim().split(/\r?\n/).filter(Boolean);
  if (r.status === 0) {
    console.log('  ✔ ' + id.padEnd(18) + ' ' + (lines.slice(-1)[0] || ''));
    passed++;
  } else {
    console.log('  ✘ ' + id.padEnd(18) + ' exit=' + r.status);
    for (const l of lines.slice(-10)) console.log('    | ' + l);
    fails.push(id);
  }
}

/* 1. 产物与源逐字节一致 / 桌面资源接线 */
sub('parity', 'check-parity.mjs');
sub('desktop-assets', 'check-desktop-assets.mjs');

/* 2. skill 包自身自洽（命令都在包内 + 必需文件 + 生成横幅） */
const pkgSkill = path.join(PKG, 'SKILL.md');
if (!fs.existsSync(pkgSkill)) {
  fails.push('skill 包缺 SKILL.md');
} else {
  const before = fails.length;
  const pkgMd = fs.readFileSync(pkgSkill, 'utf8');
  const srcMd = fs.readFileSync(path.join(ROOT, 'SKILL.md'), 'utf8');
  ok(pkgMd.includes('生成产物'), '产物 SKILL.md 缺少「生成产物」横幅');
  ok(!pkgMd.includes('## 七、改动纪律'), '产物 SKILL.md 仍含仓库维护段');
  ok(srcMd.includes('## 七、改动纪律'), '源 SKILL.md 缺少「七、改动纪律」（生成器切分锚点）');
  const GENERATOR_ONLY = new Set(['build-kb.mjs', 'build-standalone.mjs', 'build-skill.mjs', 'flow.mjs']);
  const refs = [...pkgMd.matchAll(/node\s+tools\/([\w.-]+)/g)].map((m) => m[1]);
  for (const name of [...new Set(refs)]) {
    if (GENERATOR_ONLY.has(name)) continue;
    ok(fs.existsSync(path.join(PKG, 'tools', name)), '产物 SKILL.md 引用了包内不存在的工具: tools/' + name);
  }
  for (const need of ['tools/calc.mjs', 'engine/engine.js', 'engine/data.js', 'truth/claims.json', 'knowledge']) {
    ok(fs.existsSync(path.join(PKG, need)), 'skill 包缺少必需文件: ' + need);
  }
  if (fails.length === before) { console.log('  ✔ ' + 'skill-package'.padEnd(18) + ' 包内命令与必需文件自洽'); passed++; }
}

/* 3. 视觉基线参考图仍在（像素回归由 flow visual 负责） */
const FIG = path.join(ROOT, '项目手册', '02-产品需求', '设计参考');
const missing = [];
const sizes = [];
for (const name of [...new Set(Object.values(WEB_REF))]) {
  const f = path.join(FIG, name + '.webp');
  if (!fs.existsSync(f)) { missing.push(name + '.webp'); continue; }
  const st = fs.statSync(f);
  if (st.size < 1000) sizes.push(name + '.webp(' + st.size + 'B)');
}
if (missing.length || sizes.length) fails.push('视觉基线参考图缺失或过小：' + missing.concat(sizes).join(', '));
else { console.log('  ✔ ' + 'visual-baseline'.padEnd(18) + ' ' + new Set(Object.values(WEB_REF)).size + ' 张基线参考图存在'); passed++; }

if (fails.length) {
  console.error('FAIL: verify:delivery — ' + fails.length + ' 处：\n  - ' + fails.join('\n  - '));
  process.exit(1);
}
console.log('OK: verify:delivery — ' + passed + ' 项交付物检查通过');
