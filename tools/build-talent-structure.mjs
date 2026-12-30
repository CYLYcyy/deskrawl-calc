#!/usr/bin/env node
/**
 * build-talent-structure.mjs — 把「结构型天赋」从 truth 投影到 engine/data.js
 *
 * 为什么存在：有些天赋改变的不是数字大小，而是**伤害结构**（多打一次、把第 3 次换成强化、
 * 按状态引爆、受击反击）。这类口径如果留在 data.js 手写字符串里，界面与引擎只能靠人读；
 * 如果只留在 truth/talent-structure.json 里，运行时又读不到。所以：
 *   truth/talent-structure.json（SO 直出，唯一可编辑事实）+ tools/talent-map.mjs（SO→引擎 flag 对应表）
 *     → data.js 的 GENERATED:talent-structure 块（TALENT_STRUCT，产物）
 *   → engine.js 按 kind 消费（chain_force 进乘区，其余进「这一次触发了什么」通道）
 *
 * 用法：
 *   node tools/build-talent-structure.mjs          # 生成
 *   node tools/build-talent-structure.mjs --check  # 校验（不一致 exit 1）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ABILITY_MAP } from '../engine/ability-map.mjs';
import { WIRED, MANUAL, UNMODELED } from './talent-map.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TRUTH = path.join(ROOT, 'truth', 'talent-structure.json');
const DATA = path.join(ROOT, 'engine', 'data.js');

const truth = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));
const bySo = new Map(truth.talents.map((t) => [t.so, t]));

const KIND_OF_CLASS = {
  TalentEffect_TriggerAbilityTwice: 'repeatCast',
  TalentEffect_CastSequenceDamage: 'castSequence',
  TalentEffect_StatusStackTriggerEffect: 'statusStacks',
  TalentEffect_AbilityTriggerAbility: 'abilityCast',
  TalentEffect_HitsTakenTriggerEffect: 'hitsTaken'
};

const num = (v) => (typeof v === 'number' && isFinite(v) ? Math.round(v * 1e6) / 1e6 : null);
const normPart = (p) => ({
  ele: p.ele,
  pct: num(p.pct) || 0,
  perLevel: num(p.perLevel) || 0,
  crit: !!p.crit,
  direct: p.direct !== false,
  shf: num(p.shf) || 0
});

function build(flag, meta) {
  const t = bySo.get(meta.so);
  if (!t) throw new Error('truth/talent-structure.json 缺 ' + meta.so + '（talent-map.mjs 的 ' + flag + '）');
  const effs = t.effects.filter((e) => KIND_OF_CLASS[e.class] === meta.kind);
  if (!effs.length) {
    throw new Error(meta.so + ' 在 truth 里没有 ' + meta.kind + ' 类效果（talent-map.mjs 写错 kind？）');
  }
  const out = { so: t.so, name: t.name, kind: meta.kind };
  if (meta.kind === 'repeatCast') {
    out.chance = num(effs[0].chance);
    out.delay = num(effs[0].delay) || 0;
  } else if (meta.kind === 'castSequence') {
    out.castsRequired = effs[0].castsRequired;
    out.bonusPct = num(effs[0].bonusPct);
    out.directOnly = effs[0].directOnly !== false;
  } else if (meta.kind === 'statusStacks') {
    out.status = effs[0].status;
    out.stacks = effs[0].stacks;
    out.chance = num(effs[0].chance);
    out.critsOnly = !!effs[0].critsOnly;
    out.stacksConsumed = effs[0].stacksConsumed || 0;
    out.parts = (effs[0].parts || []).map(normPart);
  } else if (meta.kind === 'abilityCast') {
    const skills = [];
    for (const e of effs) {
      const s = ABILITY_MAP[e.ability];
    if (!s) throw new Error(meta.so + ' 的触发源能力 ' + e.ability + ' 不在 engine/ability-map.mjs');
      if (skills.indexOf(s) < 0) skills.push(s);
    }
    out.chance = num(effs[0].chance);
    out.abilities = skills;
    const trig = effs[0].triggeredAbility;
    if (!trig) throw new Error(meta.so + ' 缺 triggeredAbility');
    out.triggerSkill = ABILITY_MAP[trig];
    if (!out.triggerSkill) throw new Error(meta.so + ' 的触发结果能力 ' + trig + ' 不在 engine/ability-map.mjs');
  } else if (meta.kind === 'hitsTaken') {
    out.hitInterval = effs[0].hitInterval;
    out.parts = (effs[0].parts || []).map(normPart);
  }
  return out;
}

const struct = {};
for (const flag of Object.keys(WIRED)) struct[flag] = build(flag, WIRED[flag]);

const q = (s) => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
const fmt = (v) => {
  if (Array.isArray(v)) return '[' + v.map(fmt).join(', ') + ']';
  if (v && typeof v === 'object') return '{ ' + Object.entries(v).map(([k, x]) => k + ': ' + fmt(x)).join(', ') + ' }';
  return typeof v === 'string' ? q(v) : String(v);
};

const block = [
  '  /* === GENERATED:talent-structure-start — 由 tools/build-talent-structure.mjs 从 truth/talent-structure.json + tools/talent-map.mjs 生成，勿手改 === */',
  '  const TALENT_STRUCT = {',
  ...Object.entries(struct).map(([flag, v], i, arr) => '    ' + flag + ': ' + fmt(v) + (i < arr.length - 1 ? ',' : '')),
  '  };',
  '  /* === GENERATED:talent-structure-end === */'
].join('\n');

const data = fs.readFileSync(DATA, 'utf8');
const START = '  /* === GENERATED:talent-structure-start';
const END = '  /* === GENERATED:talent-structure-end === */';
const s = data.indexOf(START);
const e = data.indexOf(END, s < 0 ? 0 : s);
if (s < 0 || e < 0) {
  console.error('ERROR: engine/data.js 找不到 GENERATED:talent-structure 标记块（start/end 必须成对存在）');
  process.exit(1);
}
const endLine = e + END.length;
const existing = data.slice(s, endLine);
const check = process.argv.includes('--check');

if (check) {
  if (existing !== block) {
    console.error('ERROR: data.js 的天赋结构块与 truth/talent-structure.json 不一致（手改了生成物？）');
    console.error('  修复：node tools/build-talent-structure.mjs 重新生成');
    const a = existing.split('\n'), b = block.split('\n');
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] !== b[i]) { console.error('  行' + (i + 1) + ': 当前=' + a[i]); console.error('  行' + (i + 1) + ': 应为=' + b[i]); break; }
    }
    process.exit(1);
  }
  console.log('OK: data.js 天赋结构块与 truth 一致（' + Object.keys(struct).length + ' 个结构型天赋已接线）');
  process.exit(0);
}

const out = data.slice(0, s) + block + data.slice(endLine);
if (out === data) console.log('OK: 已是最新，无改动');
else { fs.writeFileSync(DATA, out); console.log('OK: 已从 truth/talent-structure.json 重灌 data.js 天赋结构块'); }
