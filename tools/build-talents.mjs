#!/usr/bin/env node
/**
 * build-talents.mjs — 把「162 节点天赋树」从 truth/talents.json 投影到 engine/data.js
 *
 * 为什么存在：天赋树曾经 162 个节点整张手写在 data.js 里，没有 truth 真源、没有 SO 身份
 * （节点只有拼音短 id，没有 TalentData._name）——内存导入读到的 SO 天赋名无处可 join（天赋页 0 点），
 * 而且这 162 条与游戏是否一致也没有任何机器能对拍。
 * 现在：
 *   truth/talents.json（唯一可编辑真源：so = TalentData._name 身份，id/name/text/mods = 计算器建模）
 *     → data.js 的 GENERATED:talents 块（warrior/sorcerer/hunter/monk.talents 赋值，产物，勿手改）
 *
 * 用法：
 *   node tools/build-talents.mjs          # 生成
 *   node tools/build-talents.mjs --check  # 校验（不一致 exit 1）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TRUTH = path.join(ROOT, 'truth', 'talents.json');
const DATA = path.join(ROOT, 'engine', 'data.js');
const CLASSES = ['warrior', 'sorcerer', 'hunter', 'monk'];

const truth = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));

const q = (s) => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n') + "'";
const isIdent = (k) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k);
const fmt = (v) => {
  if (Array.isArray(v)) return '[' + v.map(fmt).join(', ') + ']';
  if (v && typeof v === 'object') {
    return '{ ' + Object.entries(v).map(([k, x]) => (isIdent(k) ? k : q(k)) + ': ' + fmt(x)).join(', ') + ' }';
  }
  if (typeof v === 'string') return q(v);
  if (typeof v === 'number' || typeof v === 'boolean' || v === null) return String(v);
  throw new Error('build-talents: 不支持的 mods 值类型 ' + typeof v);
};

const byClass = Object.fromEntries(CLASSES.map((c) => [c, []]));
for (const t of truth.talents) {
  if (!byClass[t.class]) throw new Error('truth/talents.json 的 class 不在 ' + CLASSES.join('/') + '：' + t.class);
  byClass[t.class].push(t);
}

const ordering = (a, b) => a.level - b.level;
const lines = [];

for (const cls of CLASSES) {
  const list = byClass[cls].slice();
  if (!list.length) continue;
  list.sort(ordering);
  const tiers = [];
  for (const t of list) {
    let tier = tiers[tiers.length - 1];
    if (!tier || tier.at !== t.level) { tier = { at: t.level, items: [] }; tiers.push(tier); }
    tier.items.push(t);
  }
  lines.push('  ' + cls + '.talents = [');
  tiers.forEach((tier, ti) => {
    lines.push('    { at: ' + tier.at + ', items: [');
    tier.items.forEach((n, ni) => {
      const item = '{ id: ' + q(n.id) + ', so: ' + q(n.so) + ', name: ' + q(n.name) + ', max: ' + n.max +
        ', text: ' + q(n.text) + ', mods: ' + fmt(n.mods || {}) + ' }';
      lines.push('      ' + item + (ni < tier.items.length - 1 ? ',' : ''));
    });
    lines.push('    ] }' + (ti < tiers.length - 1 ? ',' : ''));
  });
  lines.push('  ];');
}

const block = [
  '  /* === GENERATED:talents-start — 由 tools/build-talents.mjs 从 truth/talents.json 生成，勿手改 === */',
  ...lines,
  '  /* === GENERATED:talents-end === */'
].join('\n');

const data = fs.readFileSync(DATA, 'utf8');
const START = '  /* === GENERATED:talents-start';
const END = '  /* === GENERATED:talents-end === */';
const s = data.indexOf(START);
const e = data.indexOf(END, s < 0 ? 0 : s);
if (s < 0 || e < 0) {
  console.error('ERROR: engine/data.js 找不到 GENERATED:talents 标记块（start/end 必须成对存在）');
  process.exit(1);
}
const endLine = e + END.length;
const existing = data.slice(s, endLine);
const check = process.argv.includes('--check');

if (check) {
  if (existing !== block) {
    console.error('ERROR: data.js 的天赋树块与 truth/talents.json 不一致（手改了生成物？）');
    console.error('  修复：node tools/build-talents.mjs 重新生成');
    const a = existing.split('\n'), b = block.split('\n');
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] !== b[i]) { console.error('  行' + (i + 1) + ': 当前=' + a[i]); console.error('  行' + (i + 1) + ': 应为=' + b[i]); break; }
    }
    process.exit(1);
  }
  console.log('OK: data.js 天赋树块与 truth/talents.json 一致（' + truth.talents.length + ' 节点）');
  process.exit(0);
}

const out = data.slice(0, s) + block + data.slice(endLine);
if (out === data) console.log('OK: 已是最新，无改动');
else { fs.writeFileSync(DATA, out); console.log('OK: 已从 truth/talents.json 重灌 data.js 天赋树（' + truth.talents.length + ' 节点）'); }
