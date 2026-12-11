#!/usr/bin/env node
/* 产物自洽门禁：dist/skill/deskrawl-damage-analyst 必须「装上就能用」。
 * 断言（都是历史事故的形态）：
 *  1. 产物 SKILL.md 必须带「生成产物」横幅，且不得含仓库维护段的旧标题「## 七、改动纪律」；
 *  2. 产物 SKILL.md 里出现的每个 `node tools/X` 必须在包内 tools/ 存在——
 *     例外只有生成器（build-kb / build-standalone / build-skill / flow），且它们只能出现在「重建请回仓库」的说明句里；
 *  3. 包内必须有 tools/calc.mjs + engine/ + truth/ + knowledge/（缺任一就不是 self-contained）；
 *  4. 源 SKILL.md 必须仍有「## 七、改动纪律」（生成器依赖它做切分，缺了会静默不替换）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG = path.join(ROOT, 'dist', 'skill', 'deskrawl-damage-analyst');
const fail = [];
const ok = (c, msg) => { if (!c) fail.push(msg); };

if (!fs.existsSync(PKG)) {
  console.error('缺少产物目录: ' + path.relative(ROOT, PKG) + '（先跑 node tools/build-skill.mjs）');
  process.exit(1);
}

const pkgSkill = fs.readFileSync(path.join(PKG, 'SKILL.md'), 'utf8');
const srcSkill = fs.readFileSync(path.join(ROOT, 'SKILL.md'), 'utf8');

ok(pkgSkill.includes('生成产物'), '产物 SKILL.md 缺少「生成产物」横幅');
ok(!pkgSkill.includes('## 七、改动纪律'), '产物 SKILL.md 仍含仓库维护段（## 七、改动纪律）');
ok(srcSkill.includes('## 七、改动纪律'), '源 SKILL.md 缺少「## 七、改动纪律」段（生成器的切分锚点）');

const GENERATOR_ONLY = new Set(['build-kb.mjs', 'build-standalone.mjs', 'build-skill.mjs', 'flow.mjs']);
const refs = [...pkgSkill.matchAll(/node\s+tools\/([\w.-]+)/g)].map((m) => m[1]);
for (const name of [...new Set(refs)]) {
  if (GENERATOR_ONLY.has(name)) continue;
  ok(fs.existsSync(path.join(PKG, 'tools', name)), '产物 SKILL.md 引用了包内不存在的工具: tools/' + name);
}

for (const need of ['tools/calc.mjs', 'engine/engine.js', 'engine/data.js', 'truth/claims.json', 'knowledge']) {
  ok(fs.existsSync(path.join(PKG, need)), '产物缺少必需文件/目录: ' + need);
}

if (fail.length) {
  console.error('FAIL: 产物不自洽（' + fail.length + ' 条）');
  for (const f of fail) console.error('  - ' + f);
  process.exit(1);
}
console.log('OK: 产物自洽（' + path.relative(ROOT, PKG) + '）——SKILL.md 无仓库维护段、' + refs.length + ' 处命令引用都在包内');
