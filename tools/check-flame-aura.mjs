#!/usr/bin/env node
/**
 * check-flame-aura.mjs —— 烈焰光环每级数据的真源门禁
 *
 * 守三件事：
 *  1) truth/flame-aura.json 自洽：每级表严格按 LeveledFloat 公式 Base+max(0,L−1)×PerLevel 展开，
 *     L=1..MaxAbilityLevel 连续；modifier 的 Stat/Type 与 truth/stat-registry.json 对齐。
 *  2) 仅在 --so 模式（flow ingest 有 SO dump 时）逐字段对拍 SO（状态修饰、技能、符文、天赋效果）；
 *     默认 verify 不碰环境相关 SO，避免 CI 假绿。
 *  3) 证据文档与 claims 台账指向本真源，不另抄一份表。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TRUTH = path.join(ROOT, 'truth', 'flame-aura.json');
const REGISTRY = path.join(ROOT, 'truth', 'stat-registry.json');
const CLAIMS = path.join(ROOT, 'truth', 'claims.json');
const DOC = path.join(ROOT, '项目手册', '核查', '证据', '反汇编-烈焰光环每级数据.md');
const fail = (m) => { console.error('FAIL: ' + m); process.exit(1); };
const errs = [];
if (!fs.existsSync(TRUTH)) fail('truth/flame-aura.json 不存在');
const j = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));

// ---- 1) 自洽 ----
const st = j.status || {}, ab = j.ability || {}, lf = j.levelFormula || {}, lv = j.levels || [];
const unwrap = (v) => (v && typeof v === 'object' && 'value' in v) ? v.value : v;
const wantLv = lf.maxAbilityLevel || 10;
if (lv.length !== wantLv) errs.push(`levels 有 ${lv.length} 级，期望 ${wantLv}`);
for (let L = 1; L <= wantLv; L++) {
  const row = lv.find((x) => x.level === L);
  if (!row) { errs.push(`缺 L=${L}`); continue; }
  for (const m of st.modifiers || []) {
    const want = Number((m.base + Math.max(0, L - 1) * m.perLevel).toFixed(4));
    const key = m.name === 'CritChance' ? 'critChance' : m.name === 'CritDamage' ? 'critDamage' : null;
    if (key && Math.abs(row[key] - want) > 1e-9) errs.push(`L=${L} ${key} 应为 ${want}，实为 ${row[key]}`);
  }
  const dur = st.duration.base + Math.max(0, L - 1) * st.duration.perLevel;
  if (row.duration !== dur) errs.push(`L=${L} duration 应为 ${dur}`);
}
if ((st.modifiers || []).some((m) => m.type !== 0)) errs.push('状态修饰必须都是 Type=0(Flat)');
if (st.stackable !== false || st.maxStacks !== 1) errs.push('MageFlameAura 不可叠层');

const reg = JSON.parse(fs.readFileSync(REGISTRY, 'utf8'));
const byStat = new Map((reg.stats || []).map((s) => [s.stat, s]));
for (const m of [...(st.modifiers || []), ...((j.talent || {}).modifiers || [])]) {
  const r = byStat.get(m.stat);
  if (!r) errs.push(`stat-registry 缺 stat ${m.stat}`);
  else if (r.name !== m.name) errs.push(`stat ${m.stat} 名称不一致：registry=${r.name} truth=${m.name}`);
}

// ---- 2) SO 对拍：只在 flow ingest（--so）执行 ----
const SO_MODE = process.argv.includes('--so');
function findDump() {
  const av = process.argv.slice(2);
  const di = av.indexOf('--dump');
  const argvDump = di >= 0 ? av[di + 1] : null;
  const cands = [
    argvDump,
    process.env.REVERSE_DUMP,
    '/workspace/Deskrawl-Reverse/data/so_dump',
    path.resolve(ROOT, '../Deskrawl-Reverse/data/so_dump'),
    'C:/Code/Deskrawl-Reverse/data/so_dump'
  ].filter(Boolean);
  for (const c of cands) if (fs.existsSync(path.join(c, 'StatusEffectData.json'))) return c;
  return null;
}
const dump = SO_MODE ? findDump() : null;
if (SO_MODE && !dump) fail('--so 需要 SO dump（设 REVERSE_DUMP 或把 Deskrawl-Reverse 放同级目录）');
let soChecked = 0;
if (dump) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dump, f), 'utf8'));
  const sd = read('StatusEffectData.json').find((e) => e._name === st.so);
  if (!sd) errs.push('StatusEffectData.json 找不到 ' + st.so);
  else {
    const beh = (sd._managedRefs?.__items__ || []).find((x) => x.__type__ === 'StatModifierBehavior');
    if (!beh) errs.push(st.so + ' 无 StatModifierBehavior');
    else {
      const mods = beh.Modifiers || [];
      if (mods.length !== (st.modifiers || []).length) errs.push('SO 修饰条数与 truth 不一致');
      for (const m of st.modifiers || []) {
        const so = mods.find((x) => x.Stat === m.stat);
        if (!so) { errs.push('SO 缺 stat ' + m.stat); continue; }
        const b = unwrap(so.Value?.Base), p = unwrap(so.Value?.PerLevel);
        if (Math.abs(b - m.base) > 1e-6 || Math.abs(p - m.perLevel) > 1e-6)
          errs.push(`stat ${m.stat} Base/PerLevel SO=${b}/${p} truth=${m.base}/${m.perLevel}`);
        if (so.Type !== m.type || so.Token?.Name !== m.token) errs.push(`stat ${m.stat} Type/Token 与 SO 不一致`);
        soChecked++;
      }
    }
    if (sd.Icon?.pathID !== st.icon) errs.push('Icon.pathID 与 SO 不一致');
    if (Math.abs(unwrap(sd.Duration?.Base) - st.duration.base) > 1e-6) errs.push('Duration.Base 与 SO 不一致');
    soChecked++;
  }
  const ad = read('AbilityData.json').find((e) => e._name === ab.so);
  if (!ad) errs.push('AbilityData.json 找不到 ' + ab.so);
  else {
    if (Math.abs(unwrap(ad.Cooldown?.Base) - ab.cooldown.base) > 1e-6) errs.push('Cooldown.Base 与 SO 不一致');
    const eff = (ad._managedRefs?.__items__ || []).find((x) => x.__type__ === 'ApplyStatusEffectEffect');
    if (eff?.StatusEffect?.pathID !== ab.applyStatus.pathid) errs.push('ApplyStatusEffectEffect.StatusEffect 与 SO 不一致');
    soChecked++;
  }
  const rd = read('RuneData.json');
  for (const r of j.runes || []) {
    const so = rd.find((e) => e._name === r.so);
    if (!so) { errs.push('RuneData.json 找不到 ' + r.so); continue; }
    const al = (so.AbilityLevels || [])[0] || {};
    if (al.Ability?.pathID !== ab.pathid || al.Levels !== r.levels || al.EveryNRuneLevels !== r.everyNRuneLevels)
      errs.push(r.so + ' 的 AbilityLevels 与 SO 不一致');
    soChecked++;
  }
  const te = read('TalentEffects.json').find((e) => e._pathid === (j.talent || {}).effect?.pathid);
  if (!te) errs.push('TalentEffects.json 找不到 Flame Aura Defense');
  else {
    const mods = te.Modifiers || [];
    for (const m of (j.talent || {}).modifiers || []) {
      const so = mods.find((x) => x.Stat === m.stat);
      if (!so) { errs.push('天赋效果缺 stat ' + m.stat); continue; }
      if (Math.abs(unwrap(so.Value?.Base) - m.base) > 1e-6 || Math.abs(unwrap(so.Value?.PerLevel) - m.perLevel) > 1e-6)
        errs.push('天赋 stat ' + m.stat + ' Base/PerLevel 与 SO 不一致');
      soChecked++;
    }
  }
  const gc = read('GameConfig.json');
  const g = Array.isArray(gc) ? (gc[0] || {}) : gc;
  if (g.MaxAbilityLevel !== wantLv) errs.push('GameConfig.MaxAbilityLevel 与 levelFormula 不一致');
}

// ---- 3) 指针 ----
if (!fs.existsSync(DOC)) errs.push('证据文档 反汇编-烈焰光环每级数据.md 不存在');
const claims = JSON.parse(fs.readFileSync(CLAIMS, 'utf8'));
if (!(claims.claims || []).some((c) => c.id === 'S28')) errs.push('truth/claims.json 缺 S28（光环每级数据对账项）');

if (errs.length) fail('烈焰光环真源不自洽（' + errs.length + ' 处）：\n  - ' + errs.join('\n  - '));
console.log('OK: truth/flame-aura.json 自洽（L=1–' + wantLv + ' 每级表按 LeveledFloat 展开）'
  + (SO_MODE ? ' · SO 对拍 ' + soChecked + ' 项一致' : ' · S28/证据文档指针齐全'));
