#!/usr/bin/env node
/**
 * 覆盖度总账 —— 把「数据里有、引擎算不算」逐条量出来。
 *
 *   node tools/coverage.mjs
 *   node tools/coverage.mjs --json > .workbuddy/coverage.json
 *
 * 判定口径（重要，别自己发明）：
 *   一条传奇「参与计算」= 它的 fx 里至少有一个**引擎真的会读的键**（见 FX_KEYS）。
 *   只有 note/text 的算「文案级」；fx 有键但引擎不认的算「死数据」。
 *   天赋节点同理：mods 里出现 applyTalent 不处理的键，就算「未接线」。
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', 'engine');
const ctx = { console };
vm.createContext(ctx);
vm.runInContext('var window = globalThis;', ctx);
for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js', 'engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const W = ctx.window;
const D = W.DESKRAWL_DATA;
const E = W.Engine;
const RD = W.RuneData;

// engine.js 的 gearToMods 真正读取的 fx 键（改引擎时这张表要跟着改）
const FX_KEYS = new Set([
  'cond', 'uptime', 'stat', 'dmg', 'type', 'vs', 'dot', 'cdEle', 'ccEle',
  'cdAbility', 'abVs', 'cdVs', 'ccVs', 'ability', 'thornsPct', 'thornsFromArmor', 'hpPct',
  'takenDR', 'physDRFromDodge', 'manaRegen', 'manaOnPotion', 'basicExtra', 'proc',
  'procDps', 'multiTarget', 'manaFree', 'perSummon', 'weaponDamageMult',
  // 铁面暴君之盔 enemyDmg（2026-12-30 读数修订：精英 ×1.6 / 普通 ×1.3，独立乘在条件伤区末尾）、
  // 薛定谔之戒 dualHealthyInjured（healthy+injured 双计）、
  // 充能指环 bpzMana + manaFill（bpz += 50×充盈度，进 bpy 类型伤括号，S29 修订）
  'enemyDmg', 'dualHealthyInjured', 'manaFill', 'bpzMana',
  // 联动触发器：engine.js triggerChains 从这些字段读取概率/冷却/增益
  'potionDamageBuff', 'potionDropOnKill', 'killEffectsOnHit',
  // 2026-12-29 Round 2 落引擎：魔能护腿 manapants 的击杀效果 HoT（simulate 读 fx.killEffectHot）
  'killEffectHot',
]);
// applyTalent 真正读取的 mods 键
const TALENT_KEYS = new Set(['stat', 'dmg', 'vs', 'mana', 'ability', 'flatDmg', 'flag']);
// scaleMods 会处理但 applyTalent 不读的（用于区分「死数据」与「结构保留」）
const IGNORED = new Set(['note', 'text']);

const out = { version: D.VERSION, generatedAt: new Date().toISOString() };

/* 已人工复核过的「文案级但确实有机制」的传奇：写清它到底卡在哪，
   免得每次跑报告都只丢一句「疑似影响伤害」而没人知道下一步。 */
const WIRING = {
  prismheart: { cls: '已接（面板侧）', why: '最高元素伤 ×1.25 已由 bridge.mjs gearFromRawModel 按 Player.boh 乘进 gear.eleBonus（面板 157.3% → 196.6%）；引擎 eleMultOf 只吃面板值、不再二次相乘（claims S17/S19，invariants 第 26 组）' },
  cinderheart: { cls: '已接（触发通道）', why: '烈焰斩暴击 60% 点燃 3 秒、每秒 75% 该次暴击伤害；已走 singleShot 的 triggers 通道，由用户在界面上确认这一次是否触发' },
  thunderbrand: { cls: '单跳无影响', why: '神圣法球暴击后挂易伤，是命中之后的事，只影响周期覆盖率' },
  shatterfrost: { cls: '单跳无影响', why: '冰霜新星命中后挂碎霜 +25% 冰伤，对后续技能有效' },
  rimeguard: { cls: '防御向', why: '冻结时给目标麻木之寒（敌人打我们 -30%），不进我们的伤害链' },
  finalverdict: { cls: '已接（特定技能×状态）', why: 'pathid 5440 → 效果 5251（DamageBonus 2.5，Ability 65708 WarriorHeavyAttack4 裂血连击 / Status 66326 Bleeding）→ ApplyStatusEffectEffect.wl 0x4A4740 addss 1.0 后乘命中上下文；引擎走 fx.abVs，单跳由「目标是否流血」开关，周期按状态覆盖率折算。文案里的旧 id 64251/64857 已作废' },
  vessel: { cls: '已接（现场计数）', why: '每层真气 +2.2 平伤（pathid 5141）；单跳页的「真气 / 近敌」输入直接进 singleShot，按这一刻的层数取整数，不摊覆盖率' },
  souldevour: { cls: '已接（现场计数）', why: '半径 3 内每敌 +3% 全伤、BOSS 按 5 个计（pathid 64198）；单跳页的「真气 / 近敌」输入直接进 singleShot' },
};

/* 文案级传奇「会不会影响伤害」的粗分类——只看文案关键词投票，供人复核后修正。
   这不是真值判定，只是把「显然防御向」和「看起来该进伤害链」的分开。 */
const DMG_WORDS = ['伤害', '暴击', '攻速', '攻击速度', '增伤', '易伤', '静电', '脆裂',
  '中毒', '流血', '灼烧', '技能等级', '法术', '箭', '打击', '武器伤害', '元素',
  '每敌', '近敌', '碎霜', '点燃', 'DamageBonus'];
const DEF_WORDS = ['护甲', '生命', '闪避', '移速', '移动', '减伤', '无敌', '药水',
  '魔抗', '恢复', '治疗', '充能', '受到的伤害'];
function textVote(text) {
  const t = String(text || '');
  let dmg = 0, def = 0;
  for (const w of DMG_WORDS) if (t.includes(w)) dmg++;
  for (const w of DEF_WORDS) if (t.includes(w)) def++;
  if (dmg > def) return '疑似影响伤害';
  if (def > dmg) return '防御向';
  return '看不出';
}

/* ---------- 传奇 ---------- */
const legs = D.LEGENDARIES || [];
const legRows = legs.map(l => {
  const fx = l.fx || {};
  const keys = Object.keys(fx).filter(k => !IGNORED.has(k));
  const used = keys.filter(k => FX_KEYS.has(k));
  const dead = keys.filter(k => !FX_KEYS.has(k));
  return {
    id: l.id, name: l.name, slot: l.slot, cls: (l.cls || []).join('/'), conf: l.conf || 'none',
    keys, used, dead,
    state: used.length ? '参与计算' : (dead.length ? '死数据' : '文案级'),
    vote: used.length ? '' : textVote(l.text),
    wiring: used.length ? null : (WIRING[l.id] || null),
  };
});
const byClass = {};
for (const r of legRows) {
  const k = r.cls || '通用';
  byClass[k] = byClass[k] || { 参与计算: 0, 死数据: 0, 文案级: 0 };
  byClass[k][r.state]++;
}
out.legendaries = {
  total: legRows.length,
  state: legRows.reduce((a, r) => (a[r.state] = (a[r.state] || 0) + 1, a), {}),
  byConf: legRows.reduce((a, r) => (a[r.conf] = (a[r.conf] || 0) + 1, a), {}),
  byClass,
  dead: legRows.filter(r => r.state === '死数据'),
  none: legRows.filter(r => r.state === '文案级'),
  wiring: legRows.filter(r => r.wiring).map(r => ({ id: r.id, name: r.name, cls: r.wiring.cls, why: r.wiring.why })),
};

/* ---------- 符文与套装 ---------- */
const runes = RD.RUNES || [];
const sets = RD.SETS || [];
const runeRows = runes.map(r => {
  const hasStat = r.stat && Object.keys(r.stat).length > 0;
  const hasAbility = r.ability && Object.keys(r.ability).length > 0;
  return { id: r.id, name: r.name, setId: r.setId || null, cls: r.cls || null, hasStat, hasAbility };
});
out.runes = {
  total: runes.length,
  withStat: runeRows.filter(r => r.hasStat).length,
  withAbility: runeRows.filter(r => r.hasAbility).length,
  neither: runeRows.filter(r => !r.hasStat && !r.hasAbility).map(r => r.id),
  sets: sets.length,
  setTiers: sets.map(s => ({ id: s.id, name: s.name, tiers: Object.keys(s.bonus || {}).length })),
};

/* ---------- 天赋 ---------- */
// 判断一个未接线的天赋节点「会不会影响单跳伤害」。只影响生存/位移/回蓝的，不算缺口。
const OFF_STAT = new Set(['main', 'str', 'dex', 'int', 'cc', 'cd', 'as', 'all', 'dot',
  'basic', 'strong', 'special', 'flatDmg', 'weaponDamage',
  'physical', 'fire', 'cold', 'lightning', 'poison', 'arcane']);
const DEF_STAT = new Set(['hpPct', 'maxHealth', 'hp', 'armor', 'armorPct', 'mr', 'magicResist',
  'magicResistPct', 'dodge', 'dr', 'takenDR', 'heal', 'healingReceived', 'moveSpeed',
  'manaMax', 'manaRegen', 'regen', 'costRed', 'lifeOnHit', 'lifeRegen']);
function classifyTalent(mods) {
  const m = mods || {};
  if (m.def) return '仅生存/资源';  // 数据层用 {def:1} 明确标记「防御性、不进伤害链」
  const hits = [];
  if (m.dmg) for (const k of Object.keys(m.dmg)) hits.push(k === 'vs' ? 'vs.*' : k);
  if (m.vs) for (const k of Object.keys(m.vs)) hits.push('vs.' + k);
  if (m.ability) hits.push('ability.*');
  if (m.flatDmg) hits.push('flatDmg');
  if (m.stat) for (const k of Object.keys(m.stat)) hits.push(k);
  if (m.flag) hits.push('flag:' + m.flag);
  const off = hits.filter(h => OFF_STAT.has(h) || h.startsWith('vs.') || h.startsWith('ability.'));
  const def = hits.filter(h => DEF_STAT.has(h));
  if (off.length) return '影响伤害';
  if (def.length) return '仅生存/资源';
  return '未知';
}

const talentReport = {};
for (const key of Object.keys(D.CLASSES)) {
  const c = D.CLASSES[key];
  const rows = [];
  for (const tier of c.talents || []) {
    for (const t of tier.items || []) {
      const mods = t.mods || {};
      const keys = Object.keys(mods).filter(k => !IGNORED.has(k));
      const used = keys.filter(k => TALENT_KEYS.has(k));
      rows.push({ id: t.id, name: t.name, at: tier.at, keys, used, wired: used.length > 0, mods });
    }
  }
  talentReport[key] = {
    tiers: (c.talents || []).length,
    nodes: rows.length,
    wired: rows.filter(r => r.wired).length,
    unwired: rows.filter(r => !r.wired).map(r => ({
      id: r.id, name: r.name, keys: r.keys,
      // 只关心「会不会影响伤害」：把 mods 原样带上，由报告层分类
      mods: r.mods,
    })),
  };
  const un = talentReport[key].unwired;
  talentReport[key].unwiredDamage = un.filter(u => classifyTalent(u.mods) === '影响伤害');
  talentReport[key].unwiredSurvival = un.filter(u => classifyTalent(u.mods) === '仅生存/资源');
  talentReport[key].unwiredUnknown = un.filter(u => classifyTalent(u.mods) === '未知');
}
out.talents = talentReport;

/* ---------- 技能 ---------- */
const skillReport = {};
for (const key of Object.keys(D.CLASSES)) {
  const c = D.CLASSES[key];
  const all = [...(c.basics || []), ...(c.strongs || []), ...(c.specials || [])];
  skillReport[key] = {
    total: all.length,
    withPct: all.filter(s => typeof s.pct === 'number' && s.pct > 0).length,
    withDot: all.filter(s => s.dot).length,
    withVuln: all.filter(s => s.vuln).length,
    noPct: all.filter(s => !(typeof s.pct === 'number' && s.pct > 0)).map(s => ({ id: s.id, name: s.name })),
  };
}
out.skills = skillReport;

/* ---------- 药水 / 仆从 / 敌人 ---------- */
out.consumables = {
  total: (D.CONSUMABLES || []).length,
  withStats: (D.CONSUMABLES || []).filter(x => x.stats && Object.keys(x.stats).length).length,
  displayOnly: (D.CONSUMABLES || []).filter(x => !x.stats || !Object.keys(x.stats).length).map(x => x.name),
};
out.minions = { total: (D.MINIONS || []).length };
out.enemies = {
  enemies: (D.ENEMIES || []).length,
  encounters: (D.ENCOUNTERS || []).length,
  note: 'ENEMIES 是粗档位，ENCOUNTERS 是具体战斗；血量均非逆向真值',
};

/* ---------- --check：G01 参与度台账的严格档 ---------- */
// 这条门禁守的不是「数值对不对」（那由 calc/invariants 守），而是「有没有东西被静默漏掉」：
// ① 死数据：fx 有键但引擎不读 ⇒ 玩家看到文案、引擎没算，等于假账。
// ② 疑似影响伤害的文案级传奇必须有人工复核记录（WIRING），否则就是没查过。
// ③ 天赋里「影响伤害却未接线」或「未知」= 伤害模型缺项。
if (process.argv.includes('--check')) {
  const bad = [];
  const L = out.legendaries;
  const sum = Object.values(L.state).reduce((a, b) => a + b, 0);
  if (sum !== L.total) bad.push('传奇分类没覆盖全：state 合计 ' + sum + ' ≠ 总数 ' + L.total);
  if (L.dead.length) bad.push('死数据 ' + L.dead.length + ' 件（fx 有键但引擎不读）：' + L.dead.map(r => r.name).join('、'));
  const unreviewed = L.none.filter(r => !r.wiring && r.vote === '疑似影响伤害');
  if (unreviewed.length) bad.push('疑似影响伤害却无复核记录 ' + unreviewed.length + ' 件：' + unreviewed.map(r => r.name).join('、'));
  const known = new Set(legRows.map(r => r.id));
  const stale = Object.keys(WIRING).filter(k => !known.has(k));
  if (stale.length) bad.push('WIRING 表里有已不存在的传奇 id：' + stale.join('、'));
  const emptyWhy = legRows.filter(r => r.wiring && !String(r.wiring.why || '').trim());
  if (emptyWhy.length) bad.push('WIRING 条目缺 why：' + emptyWhy.map(r => r.name).join('、'));
  for (const [cls, v] of Object.entries(talentReport)) {
    if (v.unwiredDamage.length) bad.push(cls + ' 天赋影响伤害却未接线：' + v.unwiredDamage.map(u => u.name + '(' + u.id + ')').join('、'));
    if (v.unwiredUnknown.length) bad.push(cls + ' 天赋接线状态未知：' + v.unwiredUnknown.map(u => u.name + '(' + u.id + ')').join('、'));
  }
  const total = Object.values(talentReport).reduce((a, v) => a + v.nodes, 0);
  if (!total) bad.push('天赋总数为 0，数据没装上');
  if (bad.length) {
    console.error('FAIL 覆盖度台账（G01）：');
    for (const b of bad) console.error('  - ' + b);
    console.error('  → 逐条规格见 truth/claims.json 的 G01 与项目手册/核查/；未查清的登记到 truth/unresolved.json。');
    process.exit(1);
  }
  console.log('OK: 传奇 ' + L.total + ' 件（参与 ' + (L.state['参与计算'] || 0) + ' / 文案 ' + (L.state['文案级'] || 0) + ' / 死数据 0）· 天赋 ' + total + ' 节点无未接线 ');
  process.exit(0);
}

if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify(out, null, 2));
  process.exit(0);
}

if (process.argv.includes('--md')) {
  const md = [];
  md.push('# 覆盖度总账（自动生成，勿手改）');
  md.push('');
  md.push('> 由 `flow build` 生成（`node tools/coverage.mjs --md --write`）。');
  md.push(`> 判定口径：一条传奇「参与计算」= 它的 \`fx\` 里至少有一个引擎真的会读的键；天赋节点同理。`);
  md.push('');
  md.push(`Deskrawl ${out.version.game} / 内部补丁 ${out.version.patch} / buildid ${out.version.buildId}`);
  md.push('');
  md.push('## 传奇');
  md.push('');
  md.push(`共 **${legRows.length}** 件：参与计算 **${out.legendaries.state['参与计算']}**、文案级 **${out.legendaries.state['文案级'] || 0}**、死数据 ${out.legendaries.state['死数据'] || 0}。`);
  md.push('');
  md.push('| 建模状态 | 件数 | 含义 |');
  md.push('| --- | --- | --- |');
  const confMean = { modeled: '机制已建模，进计算', official: '只有官方文案，未建模', mechanism: '机制已知但未接线', none: '连文案都没有' };
  for (const [k, v] of Object.entries(out.legendaries.byConf)) md.push(`| ${k} | ${v} | ${confMean[k] || ''} |`);
  md.push('');
  if (out.legendaries.none.length) {
    md.push('### 文案级（数字不动）');
    md.push('');
    md.push('| 名称 | 位置 | 职业 | 影响伤害? | 文案 |');
    md.push('| --- | --- | --- | --- | --- |');
    for (const r of out.legendaries.none) {
      const l = legs.find(x => x.id === r.id);
      md.push(`| ${r.name} | ${r.slot} | ${r.cls || '通用'} | ${r.vote} | ${(l.text || '').replace(/\|/g, '/')} |`);
    }
    md.push('');
  }
  if (out.legendaries.wiring.length) {
    md.push('### 文案有机制、已逐件复核状态');
    md.push('');
    md.push('这些是文案有机制、已逐件复核过的传奇：多数已接线，少数只在周期口径或防御口径里有效。完整状态见 `truth/WIRING-GAPS.md`。');
    md.push('');
    md.push('| 传奇 | 状态 | 具体原因 |');
    md.push('| --- | --- | --- |');
    for (const r of out.legendaries.wiring) md.push(`| ${r.name} | ${r.cls} | ${r.why} |`);
    md.push('');
  }
  md.push('## 符文');
  md.push('');
  md.push(`共 **${runes.length}** 枚（带属性 ${out.runes.withStat}、带技能等级 ${out.runes.withAbility}、两者皆无 ${out.runes.neither.length}）；套装 **${sets.length}** 套。`);
  md.push('');
  md.push('| 套装 | 档位数 |');
  md.push('| --- | --- |');
  for (const s of out.runes.setTiers) md.push(`| ${s.name} | ${s.tiers} |`);
  md.push('');
  md.push('## 天赋');
  md.push('');
  md.push('| 职业 | 层 | 节点 | 已接线 | 影响伤害却未接线 | 仅生存 |');
  md.push('| --- | --- | --- | --- | --- | --- |');
  for (const [k, v] of Object.entries(talentReport)) {
    md.push(`| ${k} | ${v.tiers} | ${v.nodes} | ${v.wired} | ${v.unwiredDamage.length} | ${v.unwiredSurvival.length} |`);
  }
  md.push('');
  md.push('未接线的天赋全部带 `{def:1}` 标记，即数据层明确声明「防御性、不进伤害链」。若其中有实际影响伤害的节点，属于标记错误，需要 `rev` 复核。');
  md.push('');
  md.push('## 技能');
  md.push('');
  md.push('| 职业 | 技能数 | 带倍率 | 带 DoT | 带易伤 | 辅助（无倍率） |');
  md.push('| --- | --- | --- | --- | --- | --- |');
  for (const [k, v] of Object.entries(skillReport)) md.push(`| ${k} | ${v.total} | ${v.withPct} | ${v.withDot} | ${v.withVuln} | ${v.noPct.length} |`);
  md.push('');
  md.push('## 其它');
  md.push('');
  md.push(`- 药水/附魔 ${out.consumables.total} 条（进计算 ${out.consumables.withStats}，仅展示 ${out.consumables.displayOnly.length}：${out.consumables.displayOnly.join('、')}）`);
  md.push(`- 仆从 ${out.minions.total} 只`);
  md.push(`- 敌人档位 ${out.enemies.enemies}、具体战斗 ${out.enemies.encounters}（血量均非逆向真值）`);
  const text = md.join('\n') + '\n';
  if (process.argv.includes('--write')) {
    fs.writeFileSync(path.resolve(here, '..', 'COVERAGE.md'), text, 'utf8');
    console.log('OK: COVERAGE.md 已生成');
  } else {
    process.stdout.write(text);
  }
  process.exit(0);
}

const line = (s = '') => process.stdout.write(s + '\n');
line(`Deskrawl ${out.version.game} / 内部 ${out.version.patch} · 覆盖度总账`);
line('');
line('== 传奇 ==');
line(`  共 ${legRows.length} 件：参与计算 ${out.legendaries.state['参与计算']}、死数据 ${out.legendaries.state['死数据'] || 0}、文案级 ${out.legendaries.state['文案级'] || 0}`);
line(`  建模状态：${Object.entries(out.legendaries.byConf).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
for (const [k, v] of Object.entries(byClass)) line(`  ${k.padEnd(8)} 参与 ${v['参与计算']} / 死 ${v['死数据']} / 文案 ${v['文案级']}`);
if (out.legendaries.dead.length) {
  line('  -- 死数据（有 fx 但引擎不读这些键）--');
  for (const r of out.legendaries.dead) line(`     ${r.name}  keys=${r.keys.join(',')}`);
}
{
  const w = out.legendaries.wiring;
  if (w.length) {
    line(`  -- 文案有机制、已复核过卡点（${w.length} 件）--`);
    for (const r of w) line(`     [${r.cls}] ${r.name}：${r.why}`);
  }
}
line('');
line('== 符文 ==');
line(`  共 ${runes.length} 枚（带属性 ${out.runes.withStat}、带技能等级 ${out.runes.withAbility}、两者皆无 ${out.runes.neither.length}）；套装 ${sets.length} 套`);
if (out.runes.neither.length) line(`  两者皆无：${out.runes.neither.join(', ')}`);
line('');
line('== 天赋 ==');
for (const [k, v] of Object.entries(talentReport)) {
  line(`  ${k.padEnd(9)} ${v.tiers} 层 / ${v.nodes} 节点，已接线 ${v.wired}`);
  if (v.unwired.length) {
    line(`            未接线里 影响伤害 ${v.unwiredDamage.length}、仅生存 ${v.unwiredSurvival.length}、未知 ${v.unwiredUnknown.length}`);
    if (v.unwiredDamage.length) line(`            ⚠ 影响伤害却未接线：${v.unwiredDamage.map(u => `${u.name}(${u.id})`).join('、')}`);
    if (v.unwiredUnknown.length) line(`            ？ 未知：${v.unwiredUnknown.map(u => `${u.name}(${u.id}) mods=${JSON.stringify(u.mods)}`).join('、')}`);
  }
}
line('');
line('== 技能 ==');
for (const [k, v] of Object.entries(skillReport)) {
  line(`  ${k.padEnd(9)} ${v.total} 个：带倍率 ${v.withPct}、带 DoT ${v.withDot}、带易伤 ${v.withVuln}${v.noPct.length ? `；无倍率(辅助) ${v.noPct.length}` : ''}`);
}
line('');
line('== 其它 ==');
line(`  药水/附魔 ${out.consumables.total} 条（进计算 ${out.consumables.withStats}，仅展示 ${out.consumables.displayOnly.length}）`);
line(`  仆从 ${out.minions.total} 只；敌人档位 ${out.enemies.enemies}、具体战斗 ${out.enemies.encounters}`);
