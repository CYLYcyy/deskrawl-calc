#!/usr/bin/env node
/**
 * check-docs.mjs — 零依赖文档/代码一致性闸门
 *
 * 用法：node tools/check-docs.mjs
 *
 * 职责：以 truth/mechanics.json 为唯一数值真源，反向校验：
 *   1) 01 手册（项目手册/01-游戏机制/01-游戏机制.md）里出现的对应数值必须与 spec 一致；
 *   2) spec 内部跨组引用（等级曲线 ↔ GameConfig）必须一致；
 *   3) 01 §2.4 只给口径与指针，不复刻逐条巅峰数值。
 *
 * data.js 的机制标量曾是第二处手抄副本（靠本脚本双向对拍），已改为从 truth 生成的
 * 投影块——那部分一致性现由 tools/build-mechanics.mjs --check 全量校验（47 项，
 * 含此前漏挂的 caps 5 项），本脚本不再对拍 data.js。
 *
 * 任一处不一致 → 打印差异并 process.exit(1)；全部一致 → 打印 OK 并 exit(0)。
 * 典型验收：把 spec 的 LC.LV70.HP_COEF 从 399.87 改成 447.85 → 必须 exit 1。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SPEC_PATH = path.join(ROOT, 'truth', 'mechanics.json');
const DOC_PATH = path.join(ROOT, '项目手册', '01-游戏机制', '01-游戏机制.md');

function fail(msg) {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
}

let spec, doc;
try {
  spec = JSON.parse(fs.readFileSync(SPEC_PATH, 'utf8'));
} catch (e) {
  fail(`无法读取 truth/mechanics.json: ${e.message}`);
}
try {
  doc = fs.readFileSync(DOC_PATH, 'utf8');
} catch (e) {
  fail(`无法读取 01 手册: ${e.message}`);
}

// ---- spec 索引 ----
const entries = new Map();
for (const g of spec.groups) {
  for (const e of g.entries) {
    if (entries.has(e.id)) fail(`spec 出现重复 id: ${e.id}`);
    entries.set(e.id, e);
  }
}
const specValue = (id) => {
  if (!entries.has(id)) fail(`spec 缺少 id=${id}`);
  return entries.get(id).值;
};

// ---- 比较工具：数值按 number 比（带浮点容差），其余按字符串比 ----
function normalize(v) {
  if (typeof v === 'number') return v;
  const s = String(v).trim();
  return /^-?\d+(?:\.\d+)?$/.test(s) ? Number(s) : s;
}
function eq(a, b) {
  const x = normalize(a);
  const y = normalize(b);
  if (typeof x === 'number' && typeof y === 'number') return Math.abs(x - y) < 1e-9;
  return String(x) === String(y);
}
const show = (v) => (typeof v === 'number' ? String(v) : String(v));

// ---- 01 手册数值提取正则（均已在当前手册上验证唯一命中）----
const RE = {
  hp: /等级 70 的等级倍率[^\n]*生命 ×([\d.]+)、伤害 ×([\d.]+)/,
  gc: /\|\s*`GameConfig`\s*←\s*\*\*唯一有效\*\*\s*\|\s*false\s*\|\s*(\d+)\s*\|\s*([\d.]+)\s*\/\s*([\d.]+)\s*\|\s*([\d.]+)\s*\/\s*([\d.]+)\s*\/\s*([\d.]+)\s*\|\s*([\d/]+)\s*\|/,
  capNum: (n, name) => new RegExp(`\\|\\s*${n}\\s*\\|\\s*${name}\\s*\\|[^\\n]*\\*\\*([\\d.]+)\\*\\*`),
  capElem: /\|\s*51–55\s*\|[^\n]*\*\*([\d.]+)\*\*/,
  critMult: /倍率 = 1 \+ stat5 = ×([\d.]+)/,
  spread: /Uniform\((\d+\.\d+), (\d+\.\d+)\)/,
  vuln: /目标受到伤害 \*\*×([\d.]+)\*\*/,
  armor: /R \+ (\d+) × max\(1, 攻击方等级\)/,
  dot: /TickRate \/ max\(([\d.]+), 1 \+/,
  // S5/S6（r27）：01§3.5.1(A)/(A′)
  gcd: /0\.(\d+)×\(1−CDR\) 秒内连普攻也打不出/,
  basic: /普攻间隔就是 `([^`]+)`/,
  // P03（r28）：01§2.4 巅峰点数表
  paCount: /共 (\d+) 条加成/,
  paMain: /\|\s*基础\s*\|\s*力量 \/ 敏捷 \/ 智力\s*\|\s*([\d.]+) 点\s*\|/,
  paCc: /\|\s*战斗\s*\|\s*暴击几率\s*\|\s*([\d.]+)%/,
  paCd: /\|\s*战斗\s*\|\s*暴击伤害\s*\|\s*([\d.]+)%/,
  paAs: /\|\s*战斗\s*\|\s*攻击速度\s*\|\s*([\d.]+)%/,
  paCdr: /\|\s*战斗\s*\|\s*冷却缩减\s*\|\s*([\d.]+)%/
};

// 01 手册校验规则：id → 从手册捕获的第几个分组（pick），可选 transform
const DOC_CHECKS = [
  { id: 'LC.LV70.HP_COEF', re: RE.hp, pick: 0, label: '01§12 Lv70生命系数' },
  { id: 'LC.LV70.DMG_COEF', re: RE.hp, pick: 1, label: '01§12 Lv70伤害系数' },
  { id: 'GC.ACTIVE.MAXLV', re: RE.gc, pick: 0, label: '01§13.1 GameConfig MaxLv' },
  { id: 'GC.ACTIVE.NM.HP', re: RE.gc, pick: 1, label: '01§13.1 噩梦生命' },
  { id: 'GC.ACTIVE.NM.DMG', re: RE.gc, pick: 2, label: '01§13.1 噩梦伤害' },
  { id: 'GC.ACTIVE.GROWTH.1', re: RE.gc, pick: 3, label: '01§13.1 成长段1' },
  { id: 'GC.ACTIVE.GROWTH.2', re: RE.gc, pick: 4, label: '01§13.1 成长段2' },
  { id: 'GC.ACTIVE.GROWTH.3', re: RE.gc, pick: 5, label: '01§13.1 成长段3' },
  { id: 'DC.CRIT.MULT', re: RE.critMult, pick: 0, label: '01§3 暴击倍率' },
  { id: 'DC.SPREAD.MIN', re: RE.spread, pick: 0, label: '01§3 浮动下界' },
  { id: 'DC.SPREAD.MAX', re: RE.spread, pick: 1, label: '01§3 浮动上界' },
  { id: 'DC.VULN.MULT', re: RE.vuln, pick: 0, label: '01§3 易伤倍率' },
  { id: 'DC.ARMOR.FACTOR', re: RE.armor, pick: 0, label: '01§3.6.2 护甲分母系数' },
  { id: 'DC.DOT.ACCEL_FLOOR', re: RE.dot, pick: 0, label: '01§3.5.5 DoT加速下限' },
  { id: 'RO.GCD.BASE', re: RE.gcd, pick: 0, label: '01§3.5.1(A′) 公共冷却', convert: (v) => Number('0.' + v) },
  { id: 'RO.BASIC.INTERVAL', re: RE.basic, pick: 0, label: '01§3.5.1(A) 普攻间隔' },
  { id: 'PA.COUNT', re: RE.paCount, pick: 0, label: '01§2.4 巅峰加成条数' },
];

// 符文槽：GameConfig 行第 7 组是 "40/45/50/55/60/65"，逐个比对
const RUNE_IDS = [
  'GC.ACTIVE.RUNE.1', 'GC.ACTIVE.RUNE.2', 'GC.ACTIVE.RUNE.3',
  'GC.ACTIVE.RUNE.4', 'GC.ACTIVE.RUNE.5', 'GC.ACTIVE.RUNE.6'
];

// data.js 的机制标量由 tools/build-mechanics.mjs 从 truth 投影，一致性由该脚本 --check 全量校验，
// 本文件不再用正则对拍 data.js（那既是双写、也曾漏挂 caps 5 项）。

// spec 内部跨组一致性（等级曲线 ↔ GameConfig）
const CROSS_CHECKS = [
  { id: 'LC.MAXLV', other: 'GC.ACTIVE.MAXLV', label: '等级上限' },
  { id: 'LC.DIFF.NIGHTMARE.HP', other: 'GC.ACTIVE.NM.HP', label: '噩梦生命' },
  { id: 'LC.DIFF.NIGHTMARE.DMG', other: 'GC.ACTIVE.NM.DMG', label: '噩梦伤害' },
  { id: 'LC.GROWTH.HP.0_30', other: 'GC.ACTIVE.GROWTH.1', label: '成长段1' },
  { id: 'LC.GROWTH.HP.31_50', other: 'GC.ACTIVE.GROWTH.2', label: '成长段2' },
  { id: 'LC.GROWTH.HP.51_70', other: 'GC.ACTIVE.GROWTH.3', label: '成长段3' }
];

const diffs = [];
let checked = 0;

function compareDocCheck(c, text, sourceLabel) {
  const m = text.match(c.re);
  if (!m) {
    diffs.push(`${sourceLabel} ${c.label}: 未能从文档提取数值（正则未命中），spec=${show(specValue(c.id))}`);
    return;
  }
  let actual = m[c.pick + 1];
  if (c.convert) actual = c.convert(actual);
  const expected = specValue(c.id);
  checked++;
  if (!eq(actual, expected)) {
    diffs.push(`${sourceLabel} ${c.label} [${c.id}]: spec=${show(expected)} ≠ ${sourceLabel}=${show(actual)}`);
  }
}

for (const c of DOC_CHECKS) compareDocCheck(c, doc, '01手册');

// 符文槽逐个比对
{
  const m = doc.match(RE.gc);
  if (!m) {
    diffs.push('01手册 §13.1 GameConfig 行: 正则未命中，无法校验符文槽');
  } else {
    const runes = m[7].split('/');
    RUNE_IDS.forEach((id, i) => {
      const expected = specValue(id);
      checked++;
      if (!eq(runes[i], expected)) {
        diffs.push(`01手册 01§13.1 符文槽${i + 1} [${id}]: spec=${show(expected)} ≠ 01手册=${show(runes[i])}`);
      }
    });
  }
}

// 01§2.4 只许给口径与指针：逐条巅峰数值只能存在于 truth/mechanics.json（r35 起）
{
  const s14 = doc.indexOf('## 2.4 ');
  const e14 = s14 < 0 ? -1 : doc.indexOf('\n## 3. ', s14);
  checked++;
  if (s14 < 0 || e14 < 0) {
    diffs.push('01 里找不到 §2.4 巅峰点数小节');
  } else {
    const sec = doc.slice(s14, e14);
    if (!sec.includes('truth/mechanics.json')) diffs.push('01§2.4 必须指向 truth/mechanics.json 的 PA.* 真源');
    if (/^\|\s*(基础|战斗|防御|效用)\s*\|/m.test(sec)) diffs.push('01§2.4 又长回逐条巅峰表：逐条数值只能放 truth/mechanics.json');
  }
}

for (const c of CROSS_CHECKS) {
  const a = specValue(c.id);
  const b = specValue(c.other);
  checked++;
  if (!eq(a, b)) {
    diffs.push(`spec内部 ${c.label}: ${c.id}=${show(a)} ≠ ${c.other}=${show(b)}`);
  }
}

console.log('Deskrawl 文档一致性校验（真源: truth/mechanics.json）');
console.log(`truth 条目 ${entries.size} 条 / ${spec.groups.length} 组；比对 ${checked} 项`);
if (diffs.length) {
  console.error(`\n发现 ${diffs.length} 处不一致：`);
  for (const d of diffs) console.error(`  - ${d}`);
  console.error('\nFAIL: 文档/代码与 spec 不一致');
  process.exit(1);
}
console.log('OK: 全部一致');
process.exit(0);
