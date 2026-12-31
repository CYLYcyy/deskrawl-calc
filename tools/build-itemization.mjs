#!/usr/bin/env node
/**
 * build-itemization.mjs — 把装备数值体系从 truth/itemization.json 投影到 engine/data.js
 *
 * 为什么存在：物品等级（装分）、武器/护甲基础数值、词条独立掷骰与取整、孔位、职业池、
 * 神圣固定表过去散落在 engine/affix.js、web/src/model.js 与旧 DIVINE_FIXED 手抄表里，
 * 且神圣表字段名与数值都不可追溯。现在 truth/itemization.json 是唯一可编辑定义，
 * data.js 的 GENERATED:itemization 块是产物，引擎与前端一律从 window.DESKRAWL_DATA.ITEMIZATION 派生。
 *
 * 用法：
 *   node tools/build-itemization.mjs          # 生成（写入 engine/data.js 标记块）
 *   node tools/build-itemization.mjs --check  # 校验标记块与 truth 投影一致
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPEC_PATH = path.join(ROOT, 'truth', 'itemization.json');
const RARITY_PATH = path.join(ROOT, 'truth', 'rarity.json');
const DATA_PATH = path.join(ROOT, 'engine', 'data.js');

const spec = JSON.parse(fs.readFileSync(SPEC_PATH, 'utf8'));
const rarity = JSON.parse(fs.readFileSync(RARITY_PATH, 'utf8'));
const fail = (msg) => { console.error('FAIL truth/itemization.json: ' + msg); process.exit(1); };
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

if (!spec.meta || spec.meta.id !== 'itemization') fail('meta.id 必须是 itemization');
if (!Array.isArray(spec.meta.sources) || spec.meta.sources.length < 3) fail('meta.sources 至少 3 条');
if (!Array.isArray(spec.meta.notes) || spec.meta.notes.length < 1) fail('meta.notes 为空');
const il = spec.itemLevel || {};
for (const k of ['normalDrop', 'blackMist', 'divine', 'cubeAncient']) if (!(k in il)) fail('itemLevel 缺 ' + k);
if (!isNum(il.divine) || il.divine <= 0) fail('itemLevel.divine 必须为正数');
for (const k of ['step', 'mapMin', 'lowOffset', 'highOffset']) if (!isNum(il.normalDrop[k])) fail('itemLevel.normalDrop.' + k + ' 必须是数字');
for (const k of ['perPlayerLevel', 'playerLevelOffset']) if (!isNum(il.blackMist[k])) fail('itemLevel.blackMist.' + k + ' 必须是数字');
const roll = spec.roll || {};
if (!isNum(roll.min) || !isNum(roll.max) || roll.min >= roll.max) fail('roll.min/max 非法');
if (roll.max !== rarity.equipment.maxRoll) fail('roll.max 必须等于 truth/rarity.json equipment.maxRoll（满掷共用同一值）');

const base = spec.base || {};
if (!base.weapon || !base.armor) fail('base 缺 weapon/armor');
for (const k of ['speedMin', 'speedMax', 'speedDecimals', 'damagePerLevel', 'damageFlat', 'minDamage']) if (!isNum(base.weapon[k])) fail('base.weapon.' + k + ' 必须是数字');
if (base.weapon.speedMin >= base.weapon.speedMax) fail('base.weapon.speedMin 必须小于 speedMax');
if (!Array.isArray(base.weapon.slots) || !base.weapon.slots.includes(1)) fail('base.weapon.slots 必须含 1');
if (!Array.isArray(base.armor.slots) || base.armor.slots.length === 0) fail('base.armor.slots 不能为空');
for (const k of ['perLevel', 'min']) if (!isNum(base.armor[k])) fail('base.armor.' + k + ' 必须是数字');

const aff = spec.affix || {};
const pl = aff.perLevel || {};
if (Object.keys(pl).length !== 55) fail('affix.perLevel 应有 55 项，实际 ' + Object.keys(pl).length);
for (const [k, v] of Object.entries(pl)) { if (!/^\d+$/.test(k) || !isNum(v) || v <= 0) fail('affix.perLevel.' + k + ' 非法'); }
const pct = aff.percentStats || [];
if (!Array.isArray(pct) || new Set(pct).size !== pct.length) fail('affix.percentStats 必须是去重数组');
for (const s of pct) if (!Number.isInteger(s) || s < 0 || s > 66) fail('affix.percentStats 非法 stat ' + s);
if (pct.indexOf(5) < 0 || pct.indexOf(64) < 0) fail('affix.percentStats 必须含 5 与 64');
if (!aff.special || !isNum(aff.special['38'])) fail('affix.special.38（药水充能固定 1.0）缺失');
for (const k of ['flatMin', 'percentMin', 'percentScale', 'percentDisplayUnit']) if (!isNum(aff[k])) fail('affix.' + k + ' 必须是数字');
const ex = aff.classExclude || {};
if (Object.keys(ex).length < 14) fail('affix.classExclude 不完整');

const slots = (spec.pools && spec.pools.slots) || {};
for (let s = 1; s <= 12; s++) {
  const p = slots[String(s)];
  if (!p || !Array.isArray(p.primary) || !Array.isArray(p.secondary)) fail('pools.slots.' + s + ' 缺 primary/secondary');
  for (const st of p.primary.concat(p.secondary)) if (!Number.isInteger(st) || st < 0 || st > 66) fail('pools.slots.' + s + ' 含非法 stat ' + st);
}
const sock = spec.sockets || {};
if (!Number.isInteger(sock.minLevelForSockets) || sock.minLevelForSockets <= 0) fail('sockets.minLevelForSockets 非法');
if (!Number.isInteger(sock.levelDivisor) || sock.levelDivisor <= 0) fail('sockets.levelDivisor 非法');
for (let s = 1; s <= 12; s++) if (!Number.isInteger(sock.bySlot && sock.bySlot[String(s)])) fail('sockets.bySlot.' + s + ' 缺失');
const div = spec.divine || {};
if (!Array.isArray(div.fixed) || div.fixed.length !== 13) fail('divine.fixed 应有 13 件神圣基底');
const fixedIds = new Set();
for (const f of div.fixed) {
  if (!f.id || fixedIds.has(f.id)) fail('divine.fixed 条目 id 为空或重复');
  fixedIds.add(f.id);
  if (!Number.isInteger(f.slot) || f.slot < 1 || f.slot > 11) fail('divine.fixed.' + f.id + '.slot 非法');
  if (typeof f.name !== 'string' || !f.name) fail('divine.fixed.' + f.id + '.name 为空');
  if (!f.stats || !Object.keys(f.stats).length) fail('divine.fixed.' + f.id + '.stats 为空');
  for (const [k, v] of Object.entries(f.stats)) if (!/^\d+$/.test(k) || !isNum(v)) fail('divine.fixed.' + f.id + '.stats.' + k + ' 非法');
}
if (!Array.isArray(div.cosmeticBacks) || div.cosmeticBacks.length !== 3) fail('divine.cosmeticBacks 应有 3 件纯外观披风');
const am = div.ancientMap || {};
if (Object.keys(am).length !== 13) fail('divine.ancientMap 应有 13 件远古神圣映射');
for (const [a, b] of Object.entries(am)) {
  if (!a.startsWith('AncientDivine')) fail('divine.ancientMap.' + a + ' 应为 AncientDivine*');
  if (!fixedIds.has(b)) fail('divine.ancientMap.' + a + ' 指向不存在的神圣基底 ' + b);
}
for (const f of div.fixed) {
  if (!Object.prototype.hasOwnProperty.call(am, 'Ancient' + f.id)) fail('divine.ancientMap 缺 Ancient' + f.id);
}

const projection = {
  itemLevel: spec.itemLevel,
  roll: spec.roll,
  base: spec.base,
  affix: spec.affix,
  pools: spec.pools,
  sockets: spec.sockets,
  divine: spec.divine
};
const block = [
  '  /* === GENERATED:itemization-start — 由 tools/build-itemization.mjs 从 truth/itemization.json 生成，勿手改 === */',
  '  const ITEMIZATION = ' + JSON.stringify(projection, null, 2).split('\n').join('\n  ') + ';',
  '  /* === GENERATED:itemization-end === */'
].join('\n');

const data = fs.readFileSync(DATA_PATH, 'utf8');
const START = '  /* === GENERATED:itemization-start';
const END = '  /* === GENERATED:itemization-end === */';
let s = data.indexOf(START);
let e = data.indexOf(END, s < 0 ? 0 : s);
let out;
if (s >= 0 && e >= 0) {
  out = data.slice(0, s) + block + data.slice(e + END.length);
} else {
  const RARITY_END = '  /* === GENERATED:rarity-end === */';
  const r = data.indexOf(RARITY_END);
  if (r < 0) { console.error('ERROR: engine/data.js 找不到 GENERATED:rarity-end 锚点'); process.exit(1); }
  const at = r + RARITY_END.length;
  out = data.slice(0, at) + '\n' + block + data.slice(at);
}
const check = process.argv.includes('--check');
if (check) {
  if (s < 0 || data.slice(s, e + END.length) !== block) {
    console.error('ERROR: data.js 装备数值投影块与 truth/itemization.json 不一致（手改了生成物？）');
    console.error('  修复：node tools/build-itemization.mjs 重新生成');
    if (s >= 0) {
      const a = data.slice(s, e + END.length).split('\n'), b = block.split('\n');
      for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) { console.error('  行' + (i + 1) + ': 当前=' + a[i]); console.error('  行' + (i + 1) + ': 应为=' + b[i]); break; }
    }
    process.exit(1);
  }
  console.log('OK: data.js 装备数值投影块与 truth 一致（' + fixedIds.size + ' 件神圣固定表 / ' + Object.keys(slots).length + ' 部位池 / ' + Object.keys(pl).length + ' 项词条系数）');
  process.exit(0);
}
if (process.argv.includes('--emit')) { process.stdout.write(block); process.exit(0); }
if (out === data) console.log('OK: 已是最新，无改动');
else { fs.writeFileSync(DATA_PATH, out); console.log('OK: 已从 truth/itemization.json 重灌 data.js 装备数值投影块'); }
