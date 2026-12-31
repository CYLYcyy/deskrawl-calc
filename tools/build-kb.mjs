#!/usr/bin/env node
// Knowledge generator: truth + engine/data.js -> knowledge/*.md
// Usage: node tools/build-kb.mjs [--check]
// --check compares the five generated documents with knowledge/ without writing.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, createContext } from './kb/lib.mjs';
import * as combat from './kb/01-combat.mjs';
import * as skills from './kb/02-skills-talents.mjs';
import * as gear from './kb/03-gear-gems-minions.mjs';
import * as enemies from './kb/04-enemies-patches.mjs';
import * as evidence from './kb/05-evidence-gaps.mjs';

const MODULES = [
  ['01-combat', combat, '伤害模型与状态效果'],
  ['02-skills-talents', skills, '技能、天赋与跨技能结构'],
  ['03-gear-gems-minions', gear, '传奇、词缀、仆从与宝石'],
  ['04-enemies-patches', enemies, '敌人、地图与补丁记录'],
  ['05-evidence-gaps', evidence, '证据等级、未决项与台账指针'],
];

const OUT_DIR = path.join(ROOT, 'knowledge');

function generate() {
  const ctx = createContext();
  return MODULES.map(([id, mod, title]) => {
    const content = mod.render(ctx);
    if (typeof content !== 'string' || !content.trim()) {
      throw new Error(`module ${id} produced empty output`);
    }
    const BAD = /undefined|NaN|\[object Object\]/;
    if (BAD.test(content)) {
      throw new Error(`module ${id} produced unresolved value (undefined/NaN/[object Object])`);
    }
    return {
      id,
      title,
      file: mod.file ?? `${id}.md`,
      content: content.endsWith('\n') ? content : `${content}\n`,
    };
  });
}

function listFiles() {
  if (!fs.existsSync(OUT_DIR)) return [];
  return fs.readdirSync(OUT_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
}

function prune(expectedNames) {
  const expected = new Set(expectedNames);
  const removed = [];
  for (const name of listFiles()) {
    if (expected.has(name)) continue;
    const full = path.join(OUT_DIR, name);
    fs.rmSync(full, { force: true });
    removed.push(name);
  }
  return removed;
}

function main() {
  const check = process.argv.includes('--check');
  let files;
  try {
    files = generate();
  } catch (err) {
    console.error(`[build-kb] generation failed: ${err.stack ?? err}`);
    process.exitCode = 1;
    return;
  }

  if (check) {
    const expected = new Map(files.map((f) => [f.file, f.content]));
    const actual = listFiles();
    const problems = [];
    for (const f of files) {
      if (!actual.includes(f.file)) {
        problems.push(`missing: knowledge/${f.file}`);
        continue;
      }
      const onDisk = fs.readFileSync(path.join(OUT_DIR, f.file), 'utf8');
      if (onDisk !== f.content) problems.push(`different: knowledge/${f.file}`);
    }
    for (const name of actual) {
      if (!expected.has(name)) problems.push(`stale: knowledge/${name}`);
    }
    if (problems.length) {
      console.error('[build-kb --check] knowledge/ is out of date:');
      for (const p of problems) console.error(`  - ${p}`);
      process.exitCode = 1;
      return;
    }
    console.log(`[build-kb --check] knowledge/ matches ${files.length} generated documents.`);
    return;
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const f of files) {
    fs.writeFileSync(path.join(OUT_DIR, f.file), f.content, 'utf8');
  }
  const removed = prune(files.map((f) => f.file));

  console.log(`[build-kb] wrote ${files.length} documents to knowledge/:`);
  for (const f of files) {
    const lines = f.content.split('\n').length - (f.content.endsWith('\n') ? 1 : 0);
    const bytes = Buffer.byteLength(f.content, 'utf8');
    console.log(`  - ${f.file}  (${lines} lines, ${bytes} bytes)  ${f.title}`);
  }
  if (removed.length) {
    console.log(`[build-kb] removed ${removed.length} stale file(s): ${removed.join(', ')}`);
  }
  const left = listFiles();
  if (left.length !== files.length) {
    console.error(`[build-kb] unexpected files left in knowledge/: ${left.join(', ')}`);
    process.exitCode = 1;
  }
}

main();
