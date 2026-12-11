#!/usr/bin/env node
/**
 * check-skill-cycles.mjs — 技能周期真源一致性门禁（Q1 扩集配套，零依赖）
 *
 * 用法：node tools/check-skill-cycles.mjs
 *
 * 职责：以 truth/skill-cycles.json（SO 直出）为真源，校验 01 手册 §3.5.2 周期表：
 *   1) 手册表格里每条技能的 CD / 引导时长×tick / 蓝耗 / 站定 与真源逐字段一致；
 *   2) 真源 59 条技能都在 §3.5.2 章节内被提及（防手册漏列）。
 * 任一项不一致 → exit 1。这把手册 §3.5.2 从"无机器校验的散文表"变成受门禁保护的真源视图。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DOC = path.join(ROOT, '项目手册', '01-游戏机制', '01-游戏机制.md');
const TRUTH = path.join(ROOT, 'truth', 'skill-cycles.json');

const doc = fs.readFileSync(DOC, 'utf8');
const truth = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));
const rows = truth.groups[0].entries;
const bySo = new Map(rows.map((r) => [r.so, r]));

// 精确切出 §3.5.2 章节（到 §3.5.3 为止）
const s = doc.indexOf('### 3.5.2');
const e = doc.indexOf('### 3.5.3');
if (s < 0 || e < 0) { console.error('ERROR: 01 手册找不到 §3.5.2 / §3.5.3 章节边界'); process.exit(1); }
const sec = doc.slice(s, e);

const diffs = [];
let checked = 0;
const near = (a, b, tol = 0.011) => Math.abs(a - b) <= tol;

// 表格行：| `SkillName` | CD | 引导 | 蓝耗 | 蓝回 | 站定 | 周期 | 多段 |
for (const line of sec.split('\n')) {
  const m = line.match(/^\|\s*`([A-Z][A-Za-z0-9]+)`\s*\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|/);
  if (!m) continue;
  const [, so, cdRaw, chanRaw, manaRaw, regenRaw, standRaw] = m;
  const t = bySo.get(so);
  if (!t) { diffs.push(`${so}: 手册有、truth 无`); continue; }

  // CD：形如 "30" 或 "30（−0.5/级）"
  const cd = parseFloat(cdRaw.trim());
  if (!isNaN(cd) && !near(cd, t.cdBase)) {
    diffs.push(`${so} CD: 手册 ${cd} ≠ truth ${t.cdBase}`); checked++;
  } else checked++;

  // 引导：形如 "4.0×0.32" 或 "—"
  const ch = chanRaw.match(/([\d.]+)\s*×\s*([\d.]+)/);
  if (ch) {
    const dur = parseFloat(ch[1]), tick = parseFloat(ch[2]);
    if (!near(dur, t.channelDuration) || !near(tick, t.channelTick)) {
      diffs.push(`${so} 引导: 手册 ${dur}×${tick} ≠ truth ${t.channelDuration}×${t.channelTick}`);
    }
    checked++;
  } else if (t.channelDuration > 0) {
    diffs.push(`${so} 引导: 手册标"—"但 truth 有引导 ${t.channelDuration}×${t.channelTick}`);
    checked++;
  }

  // 蓝耗 / 站定
  const mana = parseFloat(manaRaw.trim());
  if (!isNaN(mana) && !near(mana, t.manaCost)) {
    diffs.push(`${so} 蓝耗: 手册 ${mana} ≠ truth ${t.manaCost}`); checked++;
  } else checked++;
  const stand = parseFloat(standRaw.trim());
  if (!isNaN(stand) && !near(stand, t.standing)) {
    diffs.push(`${so} 站定: 手册 ${stand} ≠ truth ${t.standing}`); checked++;
  } else checked++;

  // 回蓝（手册第 5 列）
  const regen = parseFloat(regenRaw.trim());
  if (!isNaN(regen) && !near(regen, t.manaGain)) {
    diffs.push(`${so} 回蓝: 手册 ${regen} ≠ truth ${t.manaGain}`); checked++;
  } else checked++;
}

// 反向：truth 59 条都在 §3.5.2 章节文本内被提及（表格或正文）
for (const r of rows) {
  if (!sec.includes('`' + r.so + '`')) diffs.push(`${r.so}: truth 有、手册 §3.5.2 章节未提及`);
}

console.log('技能周期真源一致性（真源: truth/skill-cycles.json，SO 直出）');
console.log(`truth ${rows.length} 条；比对 ${checked} 项`);
if (diffs.length) {
  console.error(`\n发现 ${diffs.length} 处不一致：`);
  for (const d of diffs) console.error('  - ' + d);
  process.exit(1);
}
console.log('OK: 手册 §3.5.2 周期表与 SO 真源逐字段一致');
process.exit(0);
