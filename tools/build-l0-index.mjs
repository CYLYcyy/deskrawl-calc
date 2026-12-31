#!/usr/bin/env node
/**
 * build-l0-index.mjs —— 生成 L0 机制索引（零依赖，确定性输出）
 *
 * 为什么存在：L0 的事实散在 truth/*.json、01 散文、truth/unresolved.json 三处，
 * 「现在到底知道什么、还有什么不知道」没有一页能看。这一页从三处实读生成，
 * 所以不会漂移；一致性由 node tools/flow.mjs verify 的 verify:l0-index 守。
 *
 * 用法：
 *   node tools/build-l0-index.mjs            写 项目手册/01-游戏机制/01-机制索引.md
 *   node tools/build-l0-index.mjs --check    只比对不写（门禁用）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '项目手册', '01-游戏机制', '01-机制索引.md');

const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const claims = readJson('truth/claims.json').claims;
const unresolved = readJson('truth/unresolved.json');

const countOf = (rel) => {
  const j = readJson(rel);
  if (Array.isArray(j)) return j.length;
  if (Array.isArray(j.claims)) return j.claims.length;
  if (Array.isArray(j.items)) return j.items.length;
  if (Array.isArray(j.stats)) return j.stats.length;
  if (j.meta && typeof j.meta.count === 'number' && Array.isArray(j.chapters)) return j.meta.count;
  if (Array.isArray(j.groups)) return j.groups.reduce((a, g) => a + ((g.entries || []).length), 0);
  if (j.classes) return Object.keys(j.classes).length;
  if (j.equipment && j.equipment.tiers && j.minionGear && j.minionGear.tiers && j.runes && j.runes.tiers) {
    return Object.keys(j.equipment.tiers).length + Object.keys(j.minionGear.tiers).length + Object.keys(j.runes.tiers).length;
  }
  return 0;
};

// 领域 → 载体。改索引结构就改这里（唯一可写入口）
const DOMAINS = [
  { name: '属性、面板与上限', sections: ['§2', '§2.1', '§2.2', '§2.3'], truth: ['truth/stat-registry.json', 'truth/mechanics.json'], areas: ['面板', '属性'] },
  { name: '伤害链（单跳 / 每秒）', sections: ['§3', '§3.5'], truth: ['truth/mechanics.json', 'truth/ability-pct.json', 'truth/skill-cycles.json'], areas: ['周期'] },
  { name: '承伤口径（减伤 / 护盾 / 控制）', sections: ['§3.6'], truth: ['truth/mechanics.json', 'truth/status-effects.json', 'truth/reduction-sources.json'], areas: [] },
  { name: '状态效果与资源叠层', sections: ['§4'], truth: ['truth/mechanics.json'], areas: ['资源'] },
  { name: '职业、天赋与传奇', sections: ['§5', '§6', '§7'], truth: ['truth/ability-pct.json'], areas: [] },
  { name: '装备、词条与成长链', sections: ['§8', '§8.5', '§8.6'], truth: ['truth/progression.json', 'truth/rarity.json'], areas: ['装备成长'] },
  { name: '宝石、符文与消耗品', sections: ['§8.6', '§9', '§10', '§10.5'], truth: [], areas: [] },
  { name: '仆从', sections: ['§11', '§11.3'], truth: [], areas: ['仆从'] },
  { name: '敌人、关卡与档位', sections: ['§12', '§12.5'], truth: ['truth/enemies.json', 'truth/bosses.json', 'truth/maps.json'], areas: ['敌人', '秘境'] },
  { name: '经济与掉落', sections: ['§8.5', '§12.5'], truth: ['truth/progression.json', 'truth/loot.json'], areas: ['掉落'] },
  { name: '版本与证据等级', sections: ['§13'], truth: ['truth/baseline-before.json'], areas: [] },
];

const gradeCount = {};
for (const c of claims) gradeCount[c.grade || '未标'] = (gradeCount[c.grade || '未标'] || 0) + 1;
const aligned = claims.filter((c) => c.status === 'aligned').length;
const openItems = unresolved.items;
const esc = (s) => String(s).replace(/\|/g, '\\|');
const code = (s) => '`' + s + '`';

const lines = [];
const P = (s) => lines.push(s);
P('# L0 机制索引（自动生成，请勿手改）');
P('');
P('> 生成：' + code('node tools/build-l0-index.mjs') + '　校验：' + code('node tools/flow.mjs verify') + '（' + code('verify:l0-index') + ' 逐字节比对）。');
P('> 这一页只回答两个问题：**已经确定知道了什么**（§1）、**还不知道什么**（§2）。');
P('> 数值不在这里——数值定义在 ' + code('truth/') + '；口径与解释在 ' + code('01-游戏机制.md') + '；未决的唯一机器定义在 ' + code('truth/unresolved.json') + '。');
P('');
P('## 1. 领域覆盖');
P('');
P('| 领域 | 人读口径 | 机器载体 | 条目 | 未决 |');
P('|---|---|---|---|---|');
for (const d of DOMAINS) {
  const cnt = d.truth.map((t) => path.basename(t) + ' ' + countOf(t)).join(' · ') || '—';
  const un = openItems.filter((it) => d.areas.includes(it.area)).map((it) => it.id).join(' / ') || '—';
  const tr = d.truth.length ? d.truth.map((t) => code(t.replace('truth/', ''))).join(' · ') : '—';
  P('| ' + d.name + ' | ' + d.sections.join(' ') + ' | ' + tr + ' | ' + cnt + ' | ' + un + ' |');
}
P('');
P('## 2. 未决清单（' + openItems.length + ' 条，逐条来自 ' + code('truth/unresolved.json') + '）');
P('');
P('| 编号 | 领域 | 位置 | 问题 | 会算错什么 | 怎么关 | 状态 |');
P('|---|---|---|---|---|---|---|');
for (const it of openItems) {
  const st = it.status === 'undecidable' ? '当前手段不可解' : it.status === 'partial' ? '部分已知' : '未解';
  P('| ' + it.id + ' | ' + it.area + ' | ' + it.section + ' | ' + esc(it.question) + ' | ' + esc(it.impact) + ' | ' + esc(it.closeBy) + ' | ' + st + ' |');
}
P('');
P('');
P('## 3. 证据分布');
P('');
P('| 证据等级 | 条数 |');
P('|---|---|');
for (const k of Object.keys(gradeCount).sort((a, b) => gradeCount[b] - gradeCount[a])) P('| ' + k + ' | ' + gradeCount[k] + ' |');
P('');
P('对拍状态：claims 共 ' + claims.length + ' 条，其中 aligned ' + aligned + ' 条。');
P('');
if (unresolved.recentlyClosed.length) {
  P('## 4. 最近关闭');
  P('');
  P('| 编号 | 结论 | 日期 |');
  P('|---|---|---|');
  for (const r of unresolved.recentlyClosed) P('| ' + r.id + ' | ' + esc(r.oneLine) + ' | ' + r.closedAt + ' |');
  P('');
}
const out = lines.join('\n');

if (process.argv.includes('--check')) {
  const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (cur !== out) {
    console.error('FAIL: 项目手册/01-游戏机制/01-机制索引.md 与生成器输出不一致；跑 node tools/build-l0-index.mjs 重建');
    process.exit(1);
  }
  console.log('OK: L0 索引与 truth/ 一致（' + openItems.length + ' 条未决）');
  process.exit(0);
}
fs.writeFileSync(OUT, out, 'utf8');
console.log('写入 ' + path.relative(ROOT, OUT) + '（' + out.split('\n').length + ' 行）');
