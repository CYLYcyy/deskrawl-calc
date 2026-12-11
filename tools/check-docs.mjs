#!/usr/bin/env node
/**
 * check-docs.mjs — 零依赖文档/代码一致性闸门
 *
 * 用法：node tools/check-docs.mjs
 *
 * 职责：以 truth/mechanics.json 为唯一数值真源，反向校验：
 *   1) 01 手册（项目手册/01-游戏机制/01-游戏机制.md）里出现的对应数值必须与 spec 一致；
 *   2) data.js 里硬编码的同名常量必须与 spec 一致（data.js 对照项）；
 *   3) spec 内部跨组引用（等级曲线 ↔ GameConfig）必须一致。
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
const DATA_PATH = path.join(ROOT, 'engine', 'data.js');

function fail(msg) {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
}

let spec, doc, data;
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
try {
  data = fs.readFileSync(DATA_PATH, 'utf8');
} catch (e) {
  fail(`无法读取 data.js: ${e.message}`);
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
  gcd: /1\.(\d)×\(1−CDR\) 秒内连普攻也打不出/,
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
  { id: 'CAP.STAT4.CC', re: RE.capNum(4, 'CritChance'), pick: 0, label: '01§2.2 暴击率上限' },
  { id: 'CAP.STAT13.CDR', re: RE.capNum(13, 'CooldownReduction'), pick: 0, label: '01§2.2 CDR上限' },
  { id: 'CAP.STAT22.DODGE', re: RE.capNum(22, 'Dodge'), pick: 0, label: '01§2.2 闪避上限' },
  { id: 'CAP.STAT37.COSTRED', re: RE.capNum(37, 'ManaCostReduction'), pick: 0, label: '01§2.2 蓝耗上限' },
  { id: 'CAP.STAT49.POISON_DR', re: RE.capNum(49, 'PoisonDamageReduction'), pick: 0, label: '01§2.2 毒减伤上限' },
  { id: 'CAP.STAT51.PHYS_DR', re: RE.capElem, pick: 0, label: '01§2.2 物理减伤上限' },
  { id: 'CAP.STAT52.FIRE_DR', re: RE.capElem, pick: 0, label: '01§2.2 火减伤上限' },
  { id: 'CAP.STAT53.COLD_DR', re: RE.capElem, pick: 0, label: '01§2.2 冰减伤上限' },
  { id: 'CAP.STAT54.LIGHT_DR', re: RE.capElem, pick: 0, label: '01§2.2 电减伤上限' },
  { id: 'CAP.STAT55.ARCANE_DR', re: RE.capElem, pick: 0, label: '01§2.2 奥术减伤上限' },
  { id: 'CAP.STAT60.CRIT_DR', re: RE.capNum(60, 'CritDamageReduction'), pick: 0, label: '01§2.2 暴伤减免上限' },
  { id: 'CAP.STAT64.DR', re: RE.capNum(64, 'DamageReduction'), pick: 0, label: '01§2.2 通用减伤上限' },
  { id: 'DC.CRIT.MULT', re: RE.critMult, pick: 0, label: '01§3 暴击倍率' },
  { id: 'DC.SPREAD.MIN', re: RE.spread, pick: 0, label: '01§3 浮动下界' },
  { id: 'DC.SPREAD.MAX', re: RE.spread, pick: 1, label: '01§3 浮动上界' },
  { id: 'DC.VULN.MULT', re: RE.vuln, pick: 0, label: '01§3 易伤倍率' },
  { id: 'DC.ARMOR.FACTOR', re: RE.armor, pick: 0, label: '01§3.6.2 护甲分母系数' },
  { id: 'DC.DOT.ACCEL_FLOOR', re: RE.dot, pick: 0, label: '01§3.5.5 DoT加速下限' },
  { id: 'RO.GCD.BASE', re: RE.gcd, pick: 0, label: '01§3.5.1(A′) 公共冷却', convert: (v) => Number('1.' + v) },
  { id: 'RO.BASIC.INTERVAL', re: RE.basic, pick: 0, label: '01§3.5.1(A) 普攻间隔' },
  { id: 'PA.COUNT', re: RE.paCount, pick: 0, label: '01§2.4 巅峰加成条数' },
  { id: 'PA.STAT.0', re: RE.paMain, pick: 0, label: '01§2.4 主属性每点' },
  { id: 'PA.STAT.4', re: RE.paCc, pick: 0, label: '01§2.4 暴击几率每点', convert: (v) => Number(v) / 100 },
  { id: 'PA.STAT.5', re: RE.paCd, pick: 0, label: '01§2.4 暴击伤害每点', convert: (v) => Number(v) / 100 },
  { id: 'PA.STAT.6', re: RE.paAs, pick: 0, label: '01§2.4 攻击速度每点', convert: (v) => Number(v) / 100 },
  { id: 'PA.STAT.13', re: RE.paCdr, pick: 0, label: '01§2.4 冷却缩减每点', convert: (v) => Number(v) / 100 }
];

// 符文槽：GameConfig 行第 7 组是 "40/45/50/55/60/65"，逐个比对
const RUNE_IDS = [
  'GC.ACTIVE.RUNE.1', 'GC.ACTIVE.RUNE.2', 'GC.ACTIVE.RUNE.3',
  'GC.ACTIVE.RUNE.4', 'GC.ACTIVE.RUNE.5', 'GC.ACTIVE.RUNE.6'
];

// data.js 校验规则
const DATA_RE = {
  caps: /caps:\s*\{\s*cc:\s*(\d+),\s*cdr:\s*(\d+),\s*dr:\s*(\d+),\s*costRed:\s*(\d+),\s*dodge:\s*(\d+)\s*\}/,
  spread: /spread:\s*\{\s*min:\s*([\d.]+),\s*max:\s*([\d.]+)/,
  vulnerable: /vulnerable:\s*\{\s*taken:\s*(\d+),\s*dur:\s*(\d+)/,
  electrostatic: /electrostatic:\s*\{\s*perStack:\s*(\d+),\s*max:\s*(\d+),\s*dur:\s*(\d+)/,
  brittle: /brittle:\s*\{\s*perStackCD:\s*(\d+),\s*max:\s*(\d+)/,
  playerLevel: /playerLevel:\s*(\d+)/,
  rotationGcd: /rotation:\s*\{\s*gcdBase:\s*([\d.]+)/,
  rotationBasic: /basicInterval:\s*'([^']+)'/
};
// data.js 的 caps 用百分数（85）、易伤/静电/脆裂用百分数加成，需先换算成 spec 的比例/倍率口径
const pct = (v) => Number(v) / 100;
const pctToMult = (v) => Number(v) / 100 + 1;
const DATA_CHECKS = [
  { id: 'CAP.STAT4.CC', re: DATA_RE.caps, pick: 0, label: 'data.js caps.cc', convert: pct },
  { id: 'CAP.STAT13.CDR', re: DATA_RE.caps, pick: 1, label: 'data.js caps.cdr', convert: pct },
  { id: 'CAP.STAT64.DR', re: DATA_RE.caps, pick: 2, label: 'data.js caps.dr', convert: pct },
  { id: 'CAP.STAT37.COSTRED', re: DATA_RE.caps, pick: 3, label: 'data.js caps.costRed', convert: pct },
  { id: 'CAP.STAT22.DODGE', re: DATA_RE.caps, pick: 4, label: 'data.js caps.dodge', convert: pct },
  { id: 'DC.SPREAD.MIN', re: DATA_RE.spread, pick: 0, label: 'data.js spread.min' },
  { id: 'DC.SPREAD.MAX', re: DATA_RE.spread, pick: 1, label: 'data.js spread.max' },
  { id: 'DC.VULN.MULT', re: DATA_RE.vulnerable, pick: 0, label: 'data.js vulnerable.taken(30%→1.3)', convert: pctToMult },
  { id: 'DC.VULN.DUR', re: DATA_RE.vulnerable, pick: 1, label: 'data.js vulnerable.dur' },
  { id: 'DC.ELEC.PER', re: DATA_RE.electrostatic, pick: 0, label: 'data.js electrostatic.perStack(10%→0.1)', convert: pct },
  { id: 'DC.ELEC.MAX', re: DATA_RE.electrostatic, pick: 1, label: 'data.js electrostatic.max' },
  { id: 'DC.ELEC.DUR', re: DATA_RE.electrostatic, pick: 2, label: 'data.js electrostatic.dur' },
  { id: 'DC.BRITTLE.PER', re: DATA_RE.brittle, pick: 0, label: 'data.js brittle.perStackCD(5%→0.05)', convert: pct },
  { id: 'LC.MAXLV', re: DATA_RE.playerLevel, pick: 0, label: 'data.js playerLevel' },
  { id: 'RO.GCD.BASE', re: DATA_RE.rotationGcd, pick: 0, label: 'data.js MECHANICS.rotation.gcdBase' },
  { id: 'RO.BASIC.INTERVAL', re: DATA_RE.rotationBasic, pick: 0, label: 'data.js MECHANICS.rotation.basicInterval' }
];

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

for (const c of DATA_CHECKS) compareDocCheck(c, data, 'data.js');

// 巅峰 15 条：data.js MECHANICS.paragon.stats ↔ spec PA.STAT.*（逐条比每点值与上限）
{
  const m = data.match(/paragon:\s*\{[\s\S]*?stats:\s*\[([\s\S]*?)\n\s*\]/);
  if (!m) {
    diffs.push('data.js MECHANICS.paragon.stats: 未找到');
  } else {
    const rows = [...m[1].matchAll(/\{\s*stat:\s*(\d+),[\s\S]*?per:\s*([\d.]+),\s*max:\s*(\d+)/g)];
    if (rows.length !== 15) diffs.push(`data.js paragon.stats 条数=${rows.length}，spec=15`);
    for (const [, stat, per, max] of rows) {
      const id = `PA.STAT.${stat}`;
      if (!entries.has(id)) { diffs.push(`data.js paragon 出现 spec 未登记的 Stat${stat}`); continue; }
      const e = entries.get(id);
      const specMax = /不封顶/.test(String(e.上限)) ? 0 : Number(e.上限);
      checked += 2;
      if (!eq(Number(per), e.值)) diffs.push(`data.js paragon Stat${stat} per=${per} ≠ spec=${show(e.值)}`);
      if (!eq(specMax, Number(max))) diffs.push(`data.js paragon Stat${stat} max=${max} ≠ spec=${show(specMax)}`);
    }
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
