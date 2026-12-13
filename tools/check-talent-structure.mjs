#!/usr/bin/env node
/**
 * check-talent-structure.mjs — 结构型天赋的覆盖率门禁
 *
 * 守三件事：
 *  1) truth/talent-structure.json 里**每一条**结构型天赋，都在 tools/talent-map.mjs 的
 *     WIRED / MANUAL / UNMODELED 三张表里恰好出现一次（不许漏登记、不许两边都写）。
 *  2) WIRED 的 kind 与 SO 的效果类对得上；生成的 data.js 块与 truth 一致（调 builder --check）。
 *  3) 每条 WIRED 在 data.js 的天赋树里真的有对应 flag；UNMODELED 的理由不是空话。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { WIRED, MANUAL, UNMODELED } from './talent-map.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const truth = JSON.parse(fs.readFileSync(path.join(ROOT, 'truth', 'talent-structure.json'), 'utf8'));
const data = fs.readFileSync(path.join(ROOT, 'engine', 'data.js'), 'utf8');

const KIND_OF_CLASS = {
  TalentEffect_TriggerAbilityTwice: 'repeatCast',
  TalentEffect_CastSequenceDamage: 'castSequence',
  TalentEffect_StatusStackTriggerEffect: 'statusStacks',
  TalentEffect_AbilityTriggerAbility: 'abilityCast',
  TalentEffect_HitsTakenTriggerEffect: 'hitsTaken'
};

const errs = [];
const bySo = new Map(truth.talents.map((t) => [t.so, t]));

// 1) 三张表恰好覆盖 truth
const seen = new Map();
const claim = (so, bucket) => {
  if (!bySo.has(so)) { errs.push(bucket + ' 里登记了 truth 里没有的天赋 ' + so); return; }
  if (seen.has(so)) errs.push(so + ' 同时出现在 ' + seen.get(so) + ' 与 ' + bucket);
  else seen.set(so, bucket);
};
Object.keys(WIRED).forEach((flag) => claim(WIRED[flag].so, 'WIRED'));
Object.keys(MANUAL).forEach((so) => claim(so, 'MANUAL'));
Object.keys(UNMODELED).forEach((so) => claim(so, 'UNMODELED'));
for (const t of truth.talents) {
  if (!seen.has(t.so)) errs.push('truth 里的 ' + t.so + '（' + t.name + '）没有在 tools/talent-map.mjs 登记去向');
}

// 2) kind 对得上 + 生成的块是最新
for (const flag of Object.keys(WIRED)) {
  const meta = WIRED[flag];
  const t = bySo.get(meta.so);
  if (!t) continue;
  const kinds = new Set(t.effects.map((e) => KIND_OF_CLASS[e.class]).filter(Boolean));
  if (!kinds.has(meta.kind)) errs.push(flag + ' 的 kind=' + meta.kind + ' 与 ' + meta.so + ' 的 SO 效果类不符（实际 ' + [...kinds].join('/') + '）');
  // data.js 天赋树里必须有这个 flag（否则结构块生成了但没人消费）
  if (!new RegExp("flag: '" + flag + "'").test(data)) errs.push('data.js 天赋树里没有 flag: ' + flag + '（' + meta.so + ' 生成了结构却没人消费）');
}

// 3) UNMODELED 理由必须具体
for (const so of Object.keys(UNMODELED)) {
  if (String(UNMODELED[so]).length < 12) errs.push('UNMODELED.' + so + ' 的理由太短，写清缺什么');
}

if (errs.length) {
  console.error('ERROR: 结构型天赋登记不合格：');
  errs.forEach((e) => console.error('  - ' + e));
  process.exit(1);
}

try {
  execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build-talent-structure.mjs'), '--check'], { stdio: 'pipe' });
} catch (e) {
  console.error('ERROR: data.js 天赋结构块不是 truth 的最新投影');
  console.error(String(e.stdout || '') + String(e.stderr || ''));
  process.exit(1);
}

const wired = Object.keys(WIRED).length, manual = Object.keys(MANUAL).length, un = Object.keys(UNMODELED).length;
console.log('OK: ' + truth.talents.length + ' 条结构型天赋全部有去向（已接 ' + wired + ' / 等价实现 ' + manual + ' / 未接 ' + un + '），data.js 结构块与 truth 一致');
