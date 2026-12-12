#!/usr/bin/env node
// 属性全表门禁：truth/stat-registry.json 是 StatType 67 项的唯一机器定义，01 §2.1 只许给链路摘要。
// 拦四类退化：① registry 结构不自洽（编号 0–66 缺/重/超范围、字段缺失、证据等级非法）
// ③ 01 §2.1 又长回「逐条编号表」（复制真源必漂） ④ 01 链路摘要的编号集合与 registry 不符
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const JSON_PATH = path.join(ROOT, 'truth', 'stat-registry.json');
const DOC_PATH = path.join(ROOT, '项目手册', '01-游戏机制', '01-游戏机制.md');
const CHAINS = ['base', 'multA', 'crit', 'cond', 'type', 'dot', 'rotation', 'defense', 'economy'];
const EVIDENCE = ['指令', '指令+实测', 'SO', '对拍', '推断'];
const fails = [];

let reg;
try {
  reg = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));
} catch (e) {
  console.error('FAIL truth/stat-registry.json 解析失败: ' + e.message);
  process.exit(1);
}

if (!reg.meta || reg.meta.layer !== 'L0') fails.push('meta.layer 必须是 L0');
if (!Array.isArray(reg.stats)) { console.error('FAIL stats 不是数组'); process.exit(1); }
if (reg.meta.count !== reg.stats.length) fails.push('meta.count=' + reg.meta.count + ' 与实际 ' + reg.stats.length + ' 不符');

const byId = new Map();
for (const s of reg.stats) {
  for (const k of ['stat', 'name', 'zh', 'chain', 'evidence', 'note']) {
    if (s[k] === undefined || s[k] === '') fails.push('编号 ' + s.stat + ' 缺字段 ' + k);
  }
  if (byId.has(s.stat)) fails.push('编号重复: ' + s.stat);
  byId.set(s.stat, s);
  if (!CHAINS.includes(s.chain)) fails.push('编号 ' + s.stat + ' 的 chain 非法: ' + s.chain);
  if (!EVIDENCE.includes(s.evidence)) fails.push('编号 ' + s.stat + ' 的 evidence 非法: ' + s.evidence);
}
for (let i = 0; i <= 66; i++) if (!byId.has(i)) fails.push('缺编号 ' + i + '（StatType 0–66 必须连续）');
for (const k of byId.keys()) if (k < 0 || k > 66) fails.push('编号越界: ' + k);

// 01 §2.1：只许摘要 + 指针
const md = fs.readFileSync(DOC_PATH, 'utf8');
const start = md.indexOf('## 2.1');
const end = md.indexOf('## 2.2', start);
if (start < 0) fails.push('01 里找不到 §2.1');
if (end < 0) fails.push('01 里找不到 §2.1 的结束边界（## 2.2）');
const sec = md.slice(start, end);
if (!sec.includes('truth/stat-registry.json')) fails.push('§2.1 必须指向 truth/stat-registry.json');
const copied = sec.split(/\r?\n/).filter((l) => /^\|\s*~?\d+(?:\s*[–\-]\s*\d+)?\s*\|/.test(l));
if (copied.length) fails.push('§2.1 又在复制逐条编号表（' + copied.length + ' 行）：明细只能放 truth/stat-registry.json');

// 链路摘要的编号集合必须与 registry 逐链一致
for (const chain of CHAINS) {
  const want = reg.stats.filter((s) => s.chain === chain).map((s) => s.stat).sort((a, b) => a - b);
  const row = sec.split(/\r?\n/).find((l) => {
    const cells = l.split('|').map((c) => c.trim());
    if (!cells[1]) return false;
    return cells[1].startsWith(reg.meta.chains[chain]);
  });
  if (!row) { fails.push('§2.1 链路摘要缺行: ' + chain + '（' + reg.meta.chains[chain] + '）'); continue; }
  const cells = row.split('|').map((c) => c.trim());
  const got = (cells[2].match(/\d+/g) || []).map(Number).sort((a, b) => a - b);
  if (got.length !== want.length || got.some((v, i) => v !== want[i])) {
    fails.push('链路 ' + chain + ' 的编号集合与 registry 不符：01=' + got.join(',') + ' / registry=' + want.join(','));
  }
}

// 01 §2.2：上限表的唯一机器定义是 truth/mechanics.json 的 CAP.* 组
const mech = JSON.parse(fs.readFileSync(path.join(ROOT, 'truth', 'mechanics.json'), 'utf8'));
const mIds = new Set((mech.groups || []).flatMap((g) => g.entries.map((e) => e.id)));
const CAPS = ['CAP.STAT4.CC','CAP.STAT13.CDR','CAP.STAT22.DODGE','CAP.STAT37.COSTRED','CAP.STAT49.POISON_DR',
  'CAP.STAT51.PHYS_DR','CAP.STAT52.FIRE_DR','CAP.STAT53.COLD_DR','CAP.STAT54.LIGHT_DR','CAP.STAT55.ARCANE_DR',
  'CAP.STAT60.CRIT_DR','CAP.STAT64.DR','CAP.OTHER.UNBOUNDED'];
for (const id of CAPS) if (!mIds.has(id)) fails.push('truth/mechanics.json 缺上限条目 ' + id);
const s2 = md.indexOf('## 2.2');
const e2 = md.indexOf('## 2.3', s2);
if (s2 < 0) fails.push('01 里找不到 §2.2');
else {
  const sec2 = md.slice(s2, e2 < 0 ? undefined : e2);
  if (!sec2.includes('truth/mechanics.json')) fails.push('§2.2 必须指向 truth/mechanics.json 的 CAP.* 组');
  const dup = sec2.split(/\r?\n/).filter((l) => /^\|\s*\d+(?:\s*[–-]\s*\d+)?\s*\|/.test(l) && /\*\*0\.\d+\*\*/.test(l));
  if (dup.length) fails.push('§2.2 又在复制上限表（' + dup.length + ' 行）：上限值只能定义在 truth/mechanics.json');
}

if (fails.length) {
  console.error('FAIL 属性全表（stat-registry）：');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
const cnt = {};
for (const s of reg.stats) cnt[s.chain] = (cnt[s.chain] || 0) + 1;
console.log('OK: StatType 67 项齐全（0–66 连续），链路 ' + CHAINS.length + ' 组 ' + JSON.stringify(cnt) + '，§2.1 只给摘要');
