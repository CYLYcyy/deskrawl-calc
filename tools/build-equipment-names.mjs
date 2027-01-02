#!/usr/bin/env node
/**
 * build-equipment-names.mjs — 装备资产名 → 显示中文名（只读 ground 本地化与 truth 神圣表，写 truth/equipment-names.json）
 *
 * 来源：
 *  - ground/data/loc/equipments_zh.json：名称条目（键不含 '.' 的键值；.Desc/.Story/EquipmentEffect.* 不是装备名）；
 *  - truth/itemization.json：divine.fixed 的 name 与 divine.ancientMap → 远古神圣名 = 「远古·」+ 神圣基底名。
 *
 * 仅用于显示名称（概览装备行、仆从装备行），不参与任何计算。
 *
 * 用法：
 *   node tools/build-equipment-names.mjs          # 生成/更新 truth/equipment-names.json
 *   node tools/build-equipment-names.mjs --check  # 校验文件与来源一致（不一致 exit 1）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOC_PATH = path.join(ROOT, 'ground', 'data', 'loc', 'equipments_zh.json');
const ITEM_PATH = path.join(ROOT, 'truth', 'itemization.json');
const OUT_PATH = path.join(ROOT, 'truth', 'equipment-names.json');

const fail = (msg) => { console.error('FAIL equipment-names: ' + msg); process.exit(1); };

let loc, item;
try { loc = JSON.parse(fs.readFileSync(LOC_PATH, 'utf8').replace(/^\uFEFF/, '')); }
catch (e) { fail('读不到 ' + path.relative(ROOT, LOC_PATH) + '：' + e.message); }
try { item = JSON.parse(fs.readFileSync(ITEM_PATH, 'utf8').replace(/^\uFEFF/, '')); }
catch (e) { fail('读不到 truth/itemization.json：' + e.message); }

const names = {};
for (const [k, v] of Object.entries(loc || {})) {
  if (!k || k.includes('.')) continue;
  const text = typeof v === 'string' ? v.trim() : '';
  if (!text || /[{}]/.test(text)) continue;
  names[k] = text;
}

const divine = (item && item.divine) || {};
const fixedById = new Map();
for (const f of Array.isArray(divine.fixed) ? divine.fixed : []) {
  if (f && f.id && typeof f.name === 'string' && f.name.trim()) fixedById.set(f.id, f.name.trim());
}
for (const [ancient, baseId] of Object.entries(divine.ancientMap || {})) {
  if (names[ancient]) continue;
  const baseName = fixedById.get(baseId);
  if (!baseName) fail('ancientMap.' + ancient + ' → ' + baseId + ' 在 divine.fixed 中没有中文名');
  names[ancient] = '远古·' + baseName;
}

const keys = Object.keys(names).sort();
if (keys.length < 100) fail('名称条目过少（' + keys.length + '），检查本地化文件是否变化');
const sorted = {};
for (const k of keys) sorted[k] = names[k];

const projection = {
  meta: {
    id: 'equipment-names',
    layer: 'L0',
    source: 'ground/data/loc/equipments_zh.json（名称条目）+ truth/itemization.json（divine.fixed / ancientMap）',
    generatedBy: 'node tools/build-equipment-names.mjs',
    count: keys.length,
    note: '装备资产名 → 显示中文名；远古神圣 = 「远古·」+ 神圣基底名。只用于显示，不参与计算。'
  },
  names: sorted
};
const text = JSON.stringify(projection, null, 2) + '\n';

if (process.argv.includes('--check')) {
  let cur = '';
  try { cur = fs.readFileSync(OUT_PATH, 'utf8').replace(/^\uFEFF/, ''); } catch (_) { cur = ''; }
  if (cur !== text) {
    console.error('FAIL: truth/equipment-names.json 与 ground 本地化/神圣表不一致（缺失或过期）');
    console.error('  修复：node tools/build-equipment-names.mjs');
    process.exit(1);
  }
  console.log('OK: truth/equipment-names.json 与来源一致（' + keys.length + ' 条中文显示名）');
  process.exit(0);
}

let before = '';
try { before = fs.readFileSync(OUT_PATH, 'utf8').replace(/^\uFEFF/, ''); } catch (_) { before = ''; }
if (before === text) console.log('OK: 已是最新，无改动（' + keys.length + ' 条）');
else { fs.writeFileSync(OUT_PATH, text); console.log('OK: 已生成 truth/equipment-names.json（' + keys.length + ' 条中文显示名）'); }
