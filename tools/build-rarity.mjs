#!/usr/bin/env node
/**
 * build-rarity.mjs — 把稀有度体系从 truth/rarity.json 投影到 engine/data.js
 *
 * 为什么存在：稀有度档位、词条数上限、系数加成、符文标签、仆从装备档位过去散落在
 * engine/affix.js、web/src/model.js、web/src/views.js、web/src/decide.js 与 bridge.mjs，
 * 每处各抄一份，且口径互相矛盾（例如符文档位一处写“宏伟符文”、一处写“传奇符文”）。
 * 现在 truth/rarity.json 是唯一可编辑定义，data.js 的 GENERATED:rarity 块是产物；
 * 引擎与前端一切稀有度表都从 window.DESKRAWL_DATA.RARITY 派生。
 *
 * 用法：
 *   node tools/build-rarity.mjs          # 生成（写入 engine/data.js 标记块）
 *   node tools/build-rarity.mjs --check  # 校验标记块与 truth 投影一致（不一致 exit 1）
 *
 * 幂等：重复运行输出字节一致；--check 让“产物不得手改”在 verify 阶段可判定。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPEC_PATH = path.join(ROOT, 'truth', 'rarity.json');
const DATA_PATH = path.join(ROOT, 'engine', 'data.js');

const spec = JSON.parse(fs.readFileSync(SPEC_PATH, 'utf8'));
const fail = (msg) => { console.error('FAIL truth/rarity.json: ' + msg); process.exit(1); };
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

if (!spec.meta || spec.meta.id !== 'rarity') fail('meta.id 必须是 rarity');
if (!spec.aliases || typeof spec.aliases !== 'object') fail('缺 aliases');
if (!spec.equipment || !spec.minionGear || !spec.runes || !spec.itemRarity) fail('缺 equipment/minionGear/runes/itemRarity');
for (const [k, v] of Object.entries(spec.aliases)) {
  if (!spec.equipment.tiers || !spec.equipment.tiers[v]) fail(`aliases.${k} 指向不存在的装备档位 ${v}`);
}
if (!isNum(spec.equipment.maxRoll) || spec.equipment.maxRoll <= 0) fail('equipment.maxRoll 必须是正数');
if (!isNum(spec.equipment.minAffix) || !isNum(spec.equipment.maxSecondary)) fail('equipment.minAffix/maxSecondary 必须是数字');
if (!spec.itemRarity.values || !Array.isArray(spec.itemRarity.order)) fail('itemRarity 缺 order/values');

function checkTiers(label, block, required) {
  const keys = Object.keys(block.tiers || {});
  if (!Array.isArray(block.order) || !block.order.length) fail(label + '.order 必须是非空数组');
  if (new Set(block.order).size !== block.order.length) fail(label + '.order 有重复');
  if (block.order.length !== keys.length || block.order.some((k) => !block.tiers[k])) fail(label + '.order 与 tiers 键不一致');
  for (const k of keys) {
    const t = block.tiers[k];
    for (const f of required) if (!(f in t)) fail(`${label}.tiers.${k} 缺字段 ${f}`);
    if (required.includes('name') && (typeof t.name !== 'string' || !t.name)) fail(`${label}.tiers.${k}.name 为空`);
    if (!t.itemRarity || !spec.itemRarity.values[t.itemRarity]) fail(`${label}.tiers.${k}.itemRarity 不在 itemRarity.values 里`);
  }
}
checkTiers('equipment', spec.equipment, ['order', 'name', 'itemRarity', 'bonus', 'main', 'secondary', 'roll', 'state', 'fixed', 'supported']);
for (const k of spec.equipment.order) {
  const t = spec.equipment.tiers[k];
  if (!['normal', 'max', 'none'].includes(t.roll)) fail(`equipment.tiers.${k}.roll 非法: ${t.roll}`);
  if (!isNum(t.bonus)) fail(`equipment.tiers.${k}.bonus 必须是数字`);
  if (!Number.isInteger(t.main) || !Number.isInteger(t.secondary)) fail(`equipment.tiers.${k} 主/副词条数必须是整数`);
  if (typeof t.fixed !== 'boolean' || typeof t.supported !== 'boolean') fail(`equipment.tiers.${k} fixed/supported 必须是布尔`);
}
if (spec.equipment.tiers.legendary.main !== 4 || spec.equipment.tiers.legendary.secondary !== 1) fail('legendary 必须是 4 主 + 1 副');
checkTiers('minionGear', spec.minionGear, ['order', 'name', 'itemRarity', 'affixes', 'roll', 'state', 'support']);
for (const k of spec.minionGear.order) {
  const t = spec.minionGear.tiers[k];
  if (!['normal', 'max', 'none'].includes(t.roll)) fail(`minionGear.tiers.${k}.roll 非法: ${t.roll}`);
  if (!Number.isInteger(t.affixes) || t.affixes <= 0) fail(`minionGear.tiers.${k}.affixes 必须是正整数`);
}
if (spec.minionGear.tiers.divine || spec.minionGear.tiers.common || spec.minionGear.tiers.uncommon) fail('仆从装备只到黑雾：不得含普通/优秀/神圣');
checkTiers('runes', spec.runes, ['rank', 'label', 'groupLabel', 'type', 'runeRarity', 'itemRarity']);
const runeTypes = new Set();
for (const k of spec.runes.order) {
  const t = spec.runes.tiers[k];
  if (t.type !== k) fail(`runes.tiers.${k}.type 必须等于 key`);
  if (runeTypes.has(t.type)) fail(`runes.tiers.${k}.type 重复`);
  runeTypes.add(t.type);
  if (!Number.isInteger(t.runeRarity)) fail(`runes.tiers.${k}.runeRarity 必须是整数`);
}
if (!Array.isArray(spec.rules) || !spec.rules.length) fail('rules 必须是非空数组');

// 投影：只带运行时需要的字段，不把 meta 散文塞进 data.js
const projection = {
  aliases: spec.aliases,
  maxRoll: spec.equipment.maxRoll,
  minAffix: spec.equipment.minAffix,
  maxSecondary: spec.equipment.maxSecondary,
  equipment: { order: spec.equipment.order, tiers: spec.equipment.tiers },
  minionGear: { order: spec.minionGear.order, single: spec.minionGear.single, mainAffix: spec.minionGear.mainAffix, tiers: spec.minionGear.tiers },
  runes: { order: spec.runes.order, tiers: spec.runes.tiers },
  itemRarity: spec.itemRarity,
  rules: spec.rules
};

const q = (v) => JSON.stringify(v);
const tierLines = (obj, indent) => Object.entries(obj).map(([k, v], i, arr) => `${indent}${k}: ${q(v)}${i < arr.length - 1 ? ',' : ''}`);
const block = [
  '  /* === GENERATED:rarity-start — 由 tools/build-rarity.mjs 从 truth/rarity.json 生成，勿手改 === */',
  '  const RARITY = {',
  `    aliases: ${q(projection.aliases)},`,
  `    maxRoll: ${q(projection.maxRoll)},`,
  `    minAffix: ${q(projection.minAffix)},`,
  `    maxSecondary: ${q(projection.maxSecondary)},`,
  '    equipment: {',
  `      order: ${q(projection.equipment.order)},`,
  '      tiers: {',
  ...tierLines(projection.equipment.tiers, '        '),
  '      }',
  '    },',
  '    minionGear: {',
  `      order: ${q(projection.minionGear.order)},`,
  `      single: ${q(projection.minionGear.single)},`,
  `      mainAffix: ${q(projection.minionGear.mainAffix)},`,
  '      tiers: {',
  ...tierLines(projection.minionGear.tiers, '        '),
  '      }',
  '    },',
  '    runes: {',
  `      order: ${q(projection.runes.order)},`,
  '      tiers: {',
  ...tierLines(projection.runes.tiers, '        '),
  '      }',
  '    },',
  '    itemRarity: {',
  `      order: ${q(projection.itemRarity.order)},`,
  '      values: {',
  ...tierLines(projection.itemRarity.values, '        '),
  '      }',
  '    },',
  '    rules: [',
  ...projection.rules.map((r, i, arr) => `      ${q(r)}${i < arr.length - 1 ? ',' : ''}`),
  '    ]',
  '  };',
  '  /* === GENERATED:rarity-end === */'
].join('\n');

const data = fs.readFileSync(DATA_PATH, 'utf8');
const START = '  /* === GENERATED:rarity-start';
const END = '  /* === GENERATED:rarity-end === */';
const s = data.indexOf(START);
const e = data.indexOf(END, s < 0 ? 0 : s);
if (s < 0 || e < 0) {
  console.error('ERROR: engine/data.js 找不到 GENERATED:rarity 标记块（start/end 必须成对存在）');
  process.exit(1);
}
const endLine = e + END.length;
const existing = data.slice(s, endLine);
const check = process.argv.includes('--check');

if (check) {
  if (existing !== block) {
    console.error('ERROR: data.js 稀有度投影块与 truth/rarity.json 不一致（手改了生成物？）');
    console.error('  修复：node tools/build-rarity.mjs 重新生成');
    const a = existing.split('\n'), b = block.split('\n');
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] !== b[i]) { console.error(`  行${i + 1}: 当前=${a[i]}`); console.error(`  行${i + 1}: 应为=${b[i]}`); break; }
    }
    process.exit(1);
  }
  console.log(`OK: data.js 稀有度投影块与 truth 一致（装备 ${spec.equipment.order.length} 档 + 仆从装备 ${spec.minionGear.order.length} 档 + 符文 ${spec.runes.order.length} 档 + 基础枚举 ${spec.itemRarity.order.length} 值）`);
  process.exit(0);
}

if (process.argv.includes('--emit')) { process.stdout.write(block); process.exit(0); }

const out = data.slice(0, s) + block + data.slice(endLine);
if (out === data) {
  console.log('OK: 已是最新，无改动');
} else {
  fs.writeFileSync(DATA_PATH, out);
  console.log('OK: 已从 truth/rarity.json 重灌 data.js 稀有度投影块');
}
