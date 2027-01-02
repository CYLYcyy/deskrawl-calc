#!/usr/bin/env node
/**
 * build-status-texts.mjs — 状态 / 技能 / 装备特效的中文名与效果文案（只读 ground，写 truth/status-texts.json）
 *
 * 来源：
 *  - ground/data/loc/abilities_zh.json、equipments_zh.json：名称与 .Desc 文案；
 *  - ground/data/so_dump/StatusEffectData.json、AbilityData.json：效果数值 token（Token.Name/Base/Format），
 *    用来把 .Desc 里的 {value}/{duration} 等占位符填成具体数值（只取 Base，即 1 级值）；
 *  - truth/talents.json：so（状态/技能名）→ 天赋显示名与说明文字。
 *
 * 只用于显示（概览、详情页 buff 区），不参与任何计算。
 *
 * 用法：
 *   node tools/build-status-texts.mjs          # 生成/更新 truth/status-texts.json
 *   node tools/build-status-texts.mjs --check  # 校验文件与来源一致（不一致 exit 1）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOC_AB = path.join(ROOT, 'ground', 'data', 'loc', 'abilities_zh.json');
const LOC_EQ = path.join(ROOT, 'ground', 'data', 'loc', 'equipments_zh.json');
const SO_STATUS = path.join(ROOT, 'ground', 'data', 'so_dump', 'StatusEffectData.json');
const SO_ABILITY = path.join(ROOT, 'ground', 'data', 'so_dump', 'AbilityData.json');
const TALENTS = path.join(ROOT, 'truth', 'talents.json');
const OUT_PATH = path.join(ROOT, 'truth', 'status-texts.json');

const fail = (msg) => { console.error('FAIL status-texts: ' + msg); process.exit(1); };
const readJson = (p, label) => {
  try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); }
  catch (e) { fail('读不到 ' + label + '（' + path.relative(ROOT, p) + '）：' + e.message); }
};

const ab = readJson(LOC_AB, '技能本地化');
const eq = readJson(LOC_EQ, '装备本地化');
const statusDefs = readJson(SO_STATUS, 'StatusEffectData');
const abilityDefs = readJson(SO_ABILITY, 'AbilityData');
const talents = readJson(TALENTS, 'truth/talents.json');

const trimNum = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n * 1000) / 1000;
  return String(r);
};
const fmtByToken = (base, format) => {
  const n = Number(base);
  if (!Number.isFinite(n)) return null;
  if (String(format || '').includes('%')) {
    const pct = Math.round(n * 100 * 100) / 100;
    return trimNum(pct) + '%';
  }
  return trimNum(n);
};

/** 从一个 SO 对象（含嵌套与 managedRefs）里收集数值 token：{tokenName: 显示值}。 */
function collectTokens(root, out) {
  const seen = new Set();
  const walk = (o) => {
    if (!o || typeof o !== 'object' || seen.has(o)) return;
    seen.add(o);
    if (Array.isArray(o)) { for (const x of o) walk(x); return; }
    if (o.Token && o.Token.Name) {
      const base = (o.Value && o.Value.Base && o.Value.Base.value)
        ?? (o.Base && o.Base.value)
        ?? (o.Value && typeof o.Value.value === 'number' ? o.Value.value : null);
      const v = fmtByToken(base, o.Token.Format);
      if (v != null && !(o.Token.Name in out)) out[o.Token.Name] = v;
    }
    for (const k of Object.keys(o)) {
      if (/Token$/.test(k) && k !== 'Token' && o[k] && o[k].Name) {
        const baseKey = k.slice(0, -5);
        const holder = o[baseKey];
        let base = holder && holder.Base && holder.Base.value;
        if (base == null && holder && typeof holder.value === 'number') base = holder.value;
        const v = fmtByToken(base, o[k].Format);
        if (v != null && !(o[k].Name in out)) out[o[k].Name] = v;
      }
      const v = o[k];
      if (v && typeof v === 'object') walk(v);
    }
  };
  walk(root);
  return out;
}

const statusByName = new Map();
for (const s of Array.isArray(statusDefs) ? statusDefs : []) if (s && s._name) statusByName.set(String(s._name), s);
const abilityByName = new Map();
for (const a of Array.isArray(abilityDefs) ? abilityDefs : []) if (a && a._name) abilityByName.set(String(a._name), a);
const statusByPath = new Map();
for (const s of Array.isArray(statusDefs) ? statusDefs : []) if (s && s._pathid != null) statusByPath.set(Number(s._pathid), s);

/** 名字能拿到的全部 token：同名状态、同名技能及技能引用的状态。 */
function tokensFor(name) {
  const out = {};
  const st = statusByName.get(name);
  if (st) collectTokens(st, out);
  const abDef = abilityByName.get(name);
  if (abDef) {
    collectTokens(abDef, out);
    const items = (abDef._managedRefs && abDef._managedRefs.__items__) || [];
    for (const e of items) {
      if (e && e.StatusEffect && e.StatusEffect.pathID != null) {
        const ref = statusByPath.get(Number(e.StatusEffect.pathID));
        if (ref) collectTokens(ref, out);
      }
    }
  }
  return out;
}

const texts = {};
function addEntry(name, zh, desc) {
  if (!name || !zh || /[{}]/.test(zh)) return;
  const tokens = tokensFor(name);
  const filled = desc
    ? String(desc).replace(/\{(\w+)\}/g, (m, k) => (tokens[k] != null ? tokens[k] : m))
    : '';
  texts[name] = { name: zh.trim(), desc: filled.trim() };
}

for (const [k, v] of Object.entries(ab)) {
  if (!k || k.includes('.') || typeof v !== 'string' || !v.trim()) continue;
  const desc = typeof ab[k + '.Desc'] === 'string' ? ab[k + '.Desc'] : '';
  addEntry(k, v, desc);
}
for (const [k, v] of Object.entries(eq)) {
  if (!k || k.includes('.') || typeof v !== 'string' || !v.trim()) continue;
  const desc = typeof eq[k + '.Desc'] === 'string' ? eq[k + '.Desc'] : '';
  addEntry(k, v, desc);
}
for (const t of (talents.talents || [])) {
  if (!t || !t.so) continue;
  const name = String(t.so);
  const zh = t.label || t.name || '';
  if (!texts[name] && zh) addEntry(name, zh, t.text || '');
}

const keys = Object.keys(texts).sort();
if (keys.length < 100) fail('文案条目过少（' + keys.length + '），检查本地化文件是否变化');
const sorted = {};
for (const k of keys) sorted[k] = texts[k];

const projection = {
  meta: {
    id: 'status-texts',
    layer: 'L0',
    source: 'ground/data/loc/abilities_zh.json + equipments_zh.json + so_dump/StatusEffectData.json + AbilityData.json；truth/talents.json',
    generatedBy: 'node tools/build-status-texts.mjs',
    count: keys.length,
    note: '状态/技能/装备特效名 → 中文名与效果文案（.Desc 中的数值占位符用 SO token Base 值回填，即 1 级值）。只用于显示，不参与计算。'
  },
  texts: sorted
};
const text = JSON.stringify(projection, null, 2) + '\n';

if (process.argv.includes('--check')) {
  let cur = '';
  try { cur = fs.readFileSync(OUT_PATH, 'utf8').replace(/^\uFEFF/, ''); } catch (_) { cur = ''; }
  if (cur !== text) {
    console.error('FAIL: truth/status-texts.json 与 ground 本地化/SO token 不一致（缺失或过期）');
    console.error('  修复：node tools/build-status-texts.mjs');
    process.exit(1);
  }
  console.log('OK: truth/status-texts.json 与来源一致（' + keys.length + ' 条）');
  process.exit(0);
}

let before = '';
try { before = fs.readFileSync(OUT_PATH, 'utf8').replace(/^\uFEFF/, ''); } catch (_) { before = ''; }
if (before === text) console.log('OK: 已是最新，无改动（' + keys.length + ' 条）');
else { fs.writeFileSync(OUT_PATH, text); console.log('OK: 已生成 truth/status-texts.json（' + keys.length + ' 条）'); }
