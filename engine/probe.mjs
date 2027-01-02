/**
 * Deskrawl Probe 的引擎只读视图。
 *
 * 这里只整理引擎已有结果和游戏已经写下的实测证据，不建立新的伤害公式：
 * - 构筑概览：把 cfgFromMemory 返回的装备/符文/天赋整理成极少量的显示文本；
 * - 实测复盘：原样保留每次伤害，只按来源对应的引擎技能分组；
 * - 单发详情：取这一发相邻的 before 快照；没有足够证据的条件不补造。
 *
 * “来源名 → 技能”只是目录定位（例如 SorcererStrongAttack3 → 引擎强攻 3），
 * 不表示这一发等于整条技能理论循环，也不把其他来源的伤害并入技能总数。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ABILITY_MAP } from './ability-map.mjs';
import { compareHit } from './hit-compare.mjs';
import { createObservationConsumer } from './observation.mjs';
import { SLAVE_ZH } from './slaves-zh.mjs';
import { buildTriggerView, buildZoneBreakdown, shortTriggerName } from './zone-breakdown.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TALENT_SHOWN_TEXT = new Map();
try {
  const source = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'truth', 'talents.json'), 'utf8').replace(/^\uFEFF/, ''));
  for (const t of source.talents || []) if (t && t.so) TALENT_SHOWN_TEXT.set(String(t.so), cleanText(t.text));
} catch (_) { /* 没有说明表时仍显示名称与已点等级，不把缺少文案伪装成没有天赋。 */ }
/* 装备中文显示名：truth/equipment-names.json（ground 本地化 + 神圣/远古映射的投影）；只用于显示。 */
const EQUIP_NAMES = new Map();
try {
  const source = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'truth', 'equipment-names.json'), 'utf8').replace(/^\uFEFF/, ''));
  for (const [k, v] of Object.entries(source.names || {})) if (k && v) EQUIP_NAMES.set(String(k), String(v));
} catch (_) { /* 缺名称表时回退到装备资产名，不猜中文名。 */ }
function equipNameZh(raw) {
  const key = cleanText(raw);
  return EQUIP_NAMES.get(key) || key;
}
/* 状态 / 技能 / 装备特效的中文名与效果文案：truth/status-texts.json（ground 本地化 + SO token 回填的投影）。 */
const STATUS_TEXT = new Map();
try {
  const source = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'truth', 'status-texts.json'), 'utf8').replace(/^\uFEFF/, ''));
  for (const [k, v] of Object.entries(source.texts || {})) if (k && v) STATUS_TEXT.set(String(k), v);
} catch (_) { /* 缺文案表时回退到原始状态名，不编造说明。 */ }
/* 显示标签：只做中文名映射，不做数值计算。 */
const SLOT_ZH = { Weapon: '武器', Helm: '头盔', Chest: '胸甲', Pants: '护腿', Boots: '靴子', Belt: '腰带', Ring: '戒指', Ring1: '戒指', Ring2: '戒指', Necklace: '项链', Gloves: '手套', Shoulder: '肩甲', Back: '披风', Cloak: '披风', Minion: '仆从' };
const RUNE_STAT_LABEL = {
  str: '力量', dex: '敏捷', int: '智力', cc: '暴击率', cd: '暴伤', as: '攻速',
  all: '全伤', physical: '物理伤', fire: '火伤', cold: '冰伤', lightning: '雷伤', poison: '毒伤', arcane: '奥术伤',
  cdr: '冷却', manaMax: '法力上限', manaRegen: '回蓝', flatDmg: '平伤', dot: '持续伤害',
  basic: '普攻伤害', strong: '强力伤害', special: '特殊伤害', aoe: '范围伤害',
  maxHealth: '生命上限', hpPct: '生命 %', armor: '护甲', armorPct: '护甲 %',
  magicResist: '魔抗', magicResistPct: '魔抗 %', moveSpeed: '移速', potionFind: '药水掉落',
  lifeOnHit: '击中回复', healingReceived: '受疗效果', thorns: '荆棘', dodge: '闪避',
  critDR: '暴击减免', goldFind: '金币获取', magicFind: '魔法装备',
};
const RUNE_VS_LABEL = { elite: '精英', vulnerable: '易伤', healthy: '健康', injured: '受伤', slowed: '减速', immobilized: '定身', bleeding: '流血', poisoned: '中毒', burning: '燃烧', distant: '远处' };
function runeStatLabel(k) {
  if (RUNE_STAT_LABEL[k]) return RUNE_STAT_LABEL[k];
  if (k && k.indexOf('vs.') === 0) return '对' + (RUNE_VS_LABEL[k.slice(3)] || k.slice(3));
  return k;
}

function cleanText(v) { return String(v == null ? '' : v).trim(); }
function slaveNameZh(raw) {
  const key = cleanText(raw);
  return SLAVE_ZH[key] || cleanText(raw);
}
function line(value, tone) { return tone ? { text: value, tone } : value; }
function compactNumber(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return cleanText(v);
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

const ELEMENT_LABEL = {
  physical: '物理', fire: '火焰', cold: '冰霜', lightning: '雷电', poison: '毒素', arcane: '奥术'
};
const RARITY_LABEL = { common: '普通', uncommon: '优秀', rare: '稀有', epic: '史诗', legendary: '传奇', ancient: '远古', divine: '神圣', unique: '独特' };
const GROUP_LABEL = { basic: '基础', strong: '强攻', special: '特殊' };
const STATUS_SOURCE_ZH = { burn: '灼烧', bleed: '流血', poison: '中毒', hunterpoison: '中毒' };
const PREFIX = { sorcerer: 'Sorcerer', warrior: 'Warrior', hunter: 'Hunter', monk: 'Monk' };

const ceilInt = v => (Number.isFinite(Number(v)) ? Math.ceil(Number(v)) : null);
const asArray = v => Array.isArray(v) ? v : [];
const clean = v => String(v == null ? '' : v).trim();

function safeJson(text, label) {
  try { return JSON.parse(text); }
  catch (e) { throw new Error(label + ' 不是有效的 JSON: ' + e.message); }
}

function readJsonFile(file, label) {
  let text;
  try { text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); }
  catch (e) { throw new Error('读不到' + label + '：' + file + '（' + e.message + '）'); }
  return safeJson(text, label);
}

function readJsonLines(file, label) {
  let text;
  try { text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); }
  catch (e) { throw new Error('读不到' + label + '：' + file + '（' + e.message + '）'); }
  const rows = [];
  let bad = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch (_) { bad++; }
  }
  return { rows, bad };
}

/** 技能目录来自引擎 D.CLASSES；运行时来源名（AbilityData 的 SO 名）到技能 id 只认 engine/ability-map.mjs。 */
function buildSkillIndex(D) {
  const byRuntime = new Map();
  const order = new Map();
  const bySkillId = new Map();
  let pos = 0;
  for (const classKey of Object.keys(D.CLASSES || {})) {
    const cls = D.CLASSES[classKey];
    for (const [group, field] of [['basic', 'basics'], ['strong', 'strongs'], ['special', 'specials']]) {
      const list = asArray(cls && cls[field]);
      list.forEach(sk => {
        const entry = { classKey, skillId: sk.id, name: clean(sk.name) || sk.id, group, groupLabel: GROUP_LABEL[group] };
        bySkillId.set(sk.id, entry);
        order.set(classKey + ':' + sk.id, pos++);
      });
    }
  }
  // 不按组内序号推断运行时来源名：猎人 Special3/4 与技能表顺序并不一致，战士普攻也没有序号。
  for (const [so, id] of Object.entries(ABILITY_MAP)) {
    const entry = bySkillId.get(id);
    if (entry) byRuntime.set(clean(so).toLowerCase(), entry);
  }
  return { byRuntime, order };
}

function runtimeSkill(index, runtimeType) {
  const hit = index.byRuntime.get(clean(runtimeType).toLowerCase());
  return hit ? { ...hit } : null;
}

function classInfo(D, classKey, hero) {
  const cls = (D.CLASSES || {})[classKey];
  if (!cls) return { classKey: classKey || null, className: clean(hero) || '未知角色', primary: null };
  const primary = cls.stat ? { key: cls.stat, name: cls.statName || cls.stat } : null;
  return { classKey, className: clean(cls.name) || classKey, hero: clean(hero) || null, primary };
}

function runeNameMap(sandbox) {
  const map = new Map();
  const R = sandbox.window.RuneData || {};
  for (const r of asArray(R.RUNES)) {
    if (!r) continue;
    for (const k of [r.id, r.so, r.name]) if (k) map.set(String(k), clean(r.name) || String(k));
  }
  return map;
}

function makeOverview(s, sandbox, D, AF, memory) {
  const cls = classInfo(D, s.classKey, s.hero);
  const allEquipped = asArray(s.equipped).filter(e => e && clean(e.name));
  const isMinionItem = e => Number(e && (e.equipSlotType != null ? e.equipSlotType : e.slot)) === 12 || /^minion$/i.test(clean(e && (e.slotName || e.slotId)));
  const minionItem = allEquipped.find(isMinionItem) || null;
  // EquipSlotId.Minion=12 是仆从的专属装备，不混入玩家的十二件与平均装分。
  const equipped = allEquipped.filter(e => !isMinionItem(e));
  const modText = m => {
    const stat = Number(m && m.stat);
    // STAT_NAMES 里部分词条名自带尾随 '%'（如「攻击速度%」），值又统一带 '%' 会显示成双百分号；
    // 名称只保留文字部分，百分比由数值按引擎词条口径（percentStats 为小数 ×100）补一次。
    const name = ((AF && AF.STAT_NAMES || {})[stat] || clean(m && m.name) || ('属性 ' + clean(m && m.stat))).replace(/%$/, '');
    const value = Number(m && m.value);
    if (!Number.isFinite(value)) return name + ' 数值未读到';
    const isPercent = !!(AF && AF.PERCENT_STATS && AF.PERCENT_STATS.has(stat));
    return name + ' +' + compactNumber(isPercent ? Number((value * 100).toFixed(2)) : value) + (isPercent ? '%' : '');
  };
  const itemMods = e => asArray(e && e.modifiers).map(modText);
  const itemText = e => equipNameZh(e && e.name) + ' · ' + (itemMods(e).length ? itemMods(e).join('，') : '未读到附加属性');
  const BASE_STATS = [8, 20, 21];
  const equipmentLines = e => {
    const slotKey = clean(e && (e.slotId || e.equipSlotName || ''));
    const slotZh = SLOT_ZH[slotKey] || slotKey || '装备';
    const rarityZh = RARITY_LABEL[clean(e && e.rarityName).toLowerCase()] || '';
    const ilvl = Number(e && e.ilvl);
    const upg = Number(e && e.upgradeLevel);
    const head = [slotZh, equipNameZh(e && e.name)];
    if (rarityZh) head.push(rarityZh);
    if (Number.isFinite(ilvl) && ilvl > 0) head.push('装分 ' + compactNumber(ilvl));
    if (Number.isFinite(upg) && upg > 0) head.push('强化 +' + compactNumber(upg));
    const out = [line(head.join(' · '))];
    const legend = clean(e && e.legendText);
    if (legend) out.push(line('专属被动：' + legend));
    const mods = asArray(e && e.modifiers);
    const isDivine = /divine/i.test(clean(e && e.rarityName));
    const isMinionSlot = Number(e && e.slot) === 12 || /minion/i.test(slotKey);
    if (isMinionSlot) {
      out.push(line('词条：' + (mods.length ? mods.map(modText).join('，') : '无词条')));
      return out;
    }
    if (isDivine) {
      // 神圣 / 远古神圣走固定词条表（dyo），不是 4 主 + 1 副随机词条。
      out.push(line('固定词条：' + (mods.length ? mods.map(modText).join('，') : '无词条')));
      return out;
    }
    const pool = AF && AF.SLOT_POOLS ? AF.SLOT_POOLS[String(Number(e && e.slot))] : null;
    const prim = new Set(Array.isArray(pool) ? pool : []);
    const sec = new Set((pool && pool.secondary) || []);
    const main = [], sub = [], base = [], other = [];
    for (const m of mods) {
      const st = Number(m && m.stat);
      if (sec.has(st)) sub.push(m);
      else if (prim.has(st)) main.push(m);
      else if (BASE_STATS.includes(st)) base.push(m);
      else other.push(m);
    }
    out.push(line('主词条：' + (main.length ? main.map(modText).join('，') : '无')));
    out.push(line('副词条：' + (sub.length ? sub.map(modText).join('，') : '无')));
    if (base.length) out.push(line('基础：' + base.map(modText).join('，')));
    if (other.length) out.push(line('其他词条：' + other.map(modText).join('，')));
    return out;
  };
  const ilvls = equipped.map(e => Number(e.ilvl)).filter(v => Number.isFinite(v) && v > 0);
  let equipment;
  if (!equipped.length) equipment = { id: 'equipment', label: '装备', value: '未读到', detail: '当前构筑快照没有装备条目' };
  else if (ilvls.length !== equipped.length) equipment = { id: 'equipment', label: '装备', value: '装分未完整读取', detail: '已读到 ' + equipped.length + ' 件，其中 ' + ilvls.length + ' 件带装分' };
  else {
    const mean = ilvls.reduce((a, b) => a + b, 0) / ilvls.length;
    equipment = { id: 'equipment', label: '装备', value: '平均装分 ' + ceilInt(mean), detail: '仅统计玩家装备 ' + equipped.length + ' 件', lines: equipped.flatMap(equipmentLines) };
  }

  const names = runeNameMap(sandbox);
  const RD = (sandbox && sandbox.window && sandbox.window.RuneData) || {};
  const runeById = new Map(asArray(RD.RUNES).filter(Boolean).map(r => [String(r.id), r]));
  const runeSkillNames = new Map();
  for (const ck of Object.keys(D.CLASSES || {})) {
    const c = D.CLASSES[ck] || {};
    for (const key of ['basics', 'strongs', 'specials']) {
      for (const sk of asArray(c[key])) if (sk && sk.id) runeSkillNames.set(String(sk.id), clean(sk.name) || String(sk.id));
    }
  }
  const runes = asArray(s.runeDisplay || s.runes);
  let runeCard;
  if (!runes.length) runeCard = { id: 'runes', label: '符文', value: '未读到', detail: '当前构筑快照没有符文条目' };
  else {
    const levels = {};
    for (const r of runes) {
      const lv = Number(r && r.level);
      if (Number.isFinite(lv) && lv > 0) levels[lv] = (levels[lv] || 0) + 1;
    }
    const levelText = Object.keys(levels).map(Number).sort((a, b) => b - a).map(k => 'Lv' + k + ' ×' + levels[k]).join(' · ');
    const label = r => typeof r === 'string' ? (names.get(r) || r)
      : (names.get(String(r && r.id)) || names.get(String(r && r.so)) || clean(r && r.name) || clean(r && r.id) || '未命名符文');
    const runeDef = r => {
      if (!r || typeof r !== 'object') return null;
      return runeById.get(String(r.id)) || [...runeById.values()].find(x => clean(x.name) === clean(r.name)) || null;
    };
    const runeEffectText = r => {
      const lv = Number(r && r.level);
      const def = runeDef(r);
      if (!def || !Number.isFinite(lv) || lv <= 0) return '';
      let effs = [];
      try { effs = typeof RD.runeEffects === 'function' ? RD.runeEffects(def, lv) : []; } catch (_) { effs = []; }
      return effs.map(e => {
        if (e.kind === 'stat') return runeStatLabel(e.key) + ' +' + compactNumber(e.value);
        const nm = runeSkillNames.get(String(e.key));
        return (nm ? nm + ' ' : '') + '技能等级 +' + compactNumber(e.value);
      }).join(' · ');
    };
    const lines = runes.map((r, i) => {
      const lv = Number(r && r.level);
      const eff = runeEffectText(r);
      return (i + 1) + '. ' + label(r) + ' · ' + (Number.isFinite(lv) && lv > 0 ? 'Lv' + lv : '等级未读到') + (eff ? ' · ' + eff : '');
    });
    // 套装：按已镶同名套装件数展示已达成的 2/4/6 档功能（文本取 RuneData.SETS）。
    const setCounts = new Map();
    for (const r of runes) {
      const def = runeDef(r);
      const sid = def && clean(def.setId);
      if (sid) setCounts.set(sid, (setCounts.get(sid) || 0) + 1);
    }
    for (const [sid, count] of setCounts) {
      if (count < 2) continue;
      const set = asArray(RD.SETS).find(x => x && clean(x.id) === sid);
      if (!set) continue;
      lines.push(line('套装 · ' + (clean(set.name) || sid) + '（' + count + ' 件）', 'core'));
      for (const tier of [2, 4, 6]) {
        const b = set.bonus && set.bonus[tier];
        if (count >= tier && b) lines.push(line(tier + ' 件：' + (clean(b.text) || clean(b.note) || '')));
      }
    }
    runeCard = {
      id: 'runes', label: '符文', value: runes.length + ' 个' + (levelText ? ' · ' + levelText : ''),
      detail: '',
      lines,
    };
  }

  let minionCard;
  const rawMinions = s.minions != null ? s.minions : (s.live && s.live.minions);
  const minionData = Array.isArray(rawMinions) ? { records: rawMinions } : (rawMinions && typeof rawMinions === 'object' ? rawMinions : {});
  const minionRecords = asArray(minionData.records);
  const rawActive = minionData.active && typeof minionData.active === 'object' && clean(minionData.active.name) ? minionData.active : null;
  const activeBase = rawActive || (clean(s.activeSlave) ? { name: clean(s.activeSlave) } : null);
  // 出战对象可能只读到名字（active 未填全）；等级/星级/经验/培养进度用 records 里同名记录补全，不另算。
  const activeRecord = activeBase ? (minionRecords.find(r => r && clean(r.name) === clean(activeBase.name)) || null) : null;
  const pickFromRecord = (k, positiveOnly) => {
    const fromBase = activeBase ? Number(activeBase[k]) : NaN;
    if (Number.isFinite(fromBase) && (!positiveOnly || fromBase > 0)) return fromBase;
    const fromRecord = activeRecord ? Number(activeRecord[k]) : NaN;
    return Number.isFinite(fromRecord) ? fromRecord : undefined;
  };
  const activeMinion = activeBase ? {
    name: clean(activeBase.name),
    level: pickFromRecord('level', true),
    rarity: pickFromRecord('rarity', false),
    xp: pickFromRecord('xp', false),
    passives: asArray(activeBase.passives).length ? asArray(activeBase.passives) : asArray(activeRecord && activeRecord.passives),
    abilities: asArray(activeBase.abilities).length ? asArray(activeBase.abilities) : asArray(activeRecord && activeRecord.abilities),
  } : null;
  const borrowed = s.slaveEquip && typeof s.slaveEquip === 'object' ? s.slaveEquip : null;
  const borrowedName = clean(borrowed && borrowed.BorrowedSlave);
  if (activeMinion || minionRecords.length) {
    const lines = [];
    if (activeMinion) {
      const minionName = slaveNameZh(activeMinion.name);
      const lv = Number(activeMinion.level);
      const xp = Number(activeMinion.xp);
      // 游戏内星级随经验成长：初始 0 星即 1 级，最高 10 星（11 级）。显示星数而不是等级。
      const stars = Number.isFinite(lv) && lv >= 1 ? Math.max(0, Math.min(10, lv - 1)) : NaN;
      lines.push(line('出战：' + minionName + (Number.isFinite(stars) ? ' · ' + stars + ' 星' : ' · 星级未读到')));
      if (Number.isFinite(xp)) lines.push(line('经验：' + xp));
      const passives = asArray(activeMinion.passives);
      const abilities = asArray(activeMinion.abilities);
      const tabData = sandbox.window.MinionData || {};
      const passiveDefs = asArray(tabData.PASSIVES);
      const abilityDefs = asArray(tabData.ABILITIES);
      lines.push(line('技能效果'));
      if (!passives.length && !abilities.length) lines.push(line('暂无已读到的技能培养记录'));
      for (const p of passives) {
        const raw = clean(p.title);
        const lvP = Number(p.level) || 0;
        // 先按该仆从 + 被动名找到 SO 定义：有 statName/base/per 就显示当前等级的实际加成。
        let hit = passiveDefs.find(x => x && clean(x.slave) === clean(activeMinion.name) && clean(x.title) === raw) || null;
        if (!hit) hit = passiveDefs.find(x => x && clean(x.title) === raw) || null;
        let effect = '';
        if (hit && clean(hit.statName) && Number.isFinite(Number(hit.base))) {
          const val = Number(hit.base) + Math.max(0, lvP - 1) * (Number(hit.per) || 0);
          effect = clean(hit.statName) + ' +' + compactNumber(val) + (hit.pct ? '%' : '');
        }
        if (!effect) effect = SLAVE_ZH['SlavePassive.' + raw] || clean(hit && hit.statName) || raw || ('技能 ' + (Number(p.index) + 1));
        lines.push(line('被动 · ' + effect + ' · Lv' + lvP));
      }
      for (const a of abilities) {
        const raw = clean(a.name);
        let hit = abilityDefs.find(x => x && (clean(x.skill) === raw || clean(x.zh) === raw));
        if (!hit) {
          // 活内存只给技能显示名；按该仆从的主动技能定义对齐（唯一时直接取，多条时按序号）。
          const own = abilityDefs.filter(x => x && clean(x.slave) === clean(activeMinion.name));
          if (own.length === 1) hit = own[0];
          else {
            const idx = Number(a.index);
            if (Number.isInteger(idx) && idx >= 0 && idx < own.length) hit = own[idx];
          }
        }
        const translated = (hit && clean(hit.zh)) || raw || ('技能 ' + (Number(a.index) + 1));
        const skillKey = clean(hit && hit.skill);
        const tx = (skillKey && STATUS_TEXT.get(skillKey)) || STATUS_TEXT.get(raw) || null;
        const effect = tx && tx.desc ? clean(tx.desc) : '';
        const cd = hit ? Number(hit.cd) : NaN;
        let text = '主动 · ' + translated + (Number.isFinite(cd) && cd > 0 ? '（CD ' + compactNumber(cd) + ' 秒）' : '') + ' · Lv' + (Number(a.level) || 0);
        if (effect) text += '：' + effect;
        lines.push(line(text));
      }
      lines.push(line(minionItem ? '仆从装备：' + itemText(minionItem) : '仆从装备：未装备（当前槽位为空）', minionItem ? 'core' : ''));
    } else lines.push(line('未读到出战仆从'));
    if (borrowedName) {
      const kind = Number(borrowed.BorrowedKind) === 0 ? '被动' : Number(borrowed.BorrowedKind) === 1 ? '主动' : '类型未读到';
      const slot = Number(borrowed.BorrowedIndex);
      lines.push(line('继承技能：' + slaveNameZh(borrowedName) + ' · ' + kind + (Number.isFinite(slot) && slot >= 0 ? ' · 第 ' + (slot + 1) + ' 项' : ''), 'core'));
    }
    minionCard = {
      id: 'minions', label: '仆从',
      value: activeMinion ? slaveNameZh(activeMinion.name) : '已读到 ' + minionRecords.length + ' 只培养记录',
      detail: '',
      lines,
    };
  } else {
    minionCard = { id: 'minions', label: '仆从', value: '未读取', detail: '当前采集数据没有仆从信息' };
  }

  // live.talentList / Player.pvn 只保留仍由运行时逐项处理的触发、条件与转换天赋；
  // 纯属性天赋已结算进属性池，不在该字典里。引擎构图另有 rawModel.talentPts 负责伤害计算，
  // 概览显示不能用它求和，否则会把实际 70 点显示成 37 点。新桥的 allocatedTalentList
  // 来自当前存档槽的已分配清单，是展示口径；旧输入没有此字段时仍兼容原 talentList。
  const talentEntries = Array.isArray(s.allocatedTalentList) ? s.allocatedTalentList : asArray(s.talentList);
  const talents = talentEntries.filter(t => t && Number(t.points) > 0);
  let talentCard;
  if (talents.length) {
    const total = talents.reduce((sum, t) => sum + (Number(t.points) || 0), 0);
    // 顺序属于游戏构筑信息：核心先列，组内保留引擎/游戏的读取顺序。
    const ordered = talents.filter(t => clean(t.core)).concat(talents.filter(t => !clean(t.core)));
    const lines = ordered.map(t => {
      const isCore = !!clean(t.core);
      const name = clean(t.label || t.name);
      const effect = TALENT_SHOWN_TEXT.get(clean(t.name)) || clean(t.text) || '效果说明未读到';
      // 概览协议 0.2 的 lines 原本就是字符串；仍在运行旧插件的进程只认识字符串。
      // 核心行用固定文字前缀交给新版渲染器强调，未重启的旧版也不会漏掉这几条效果。
      return (isCore ? '核心 · ' : '') + name + ' · ' + Number(t.points) + ' 点：' + effect;
    });
    talentCard = { id: 'talents', label: '天赋', value: '已投入 ' + total + ' 点', detail: '', lines };
  } else if (Array.isArray(s.allocatedTalentList) || s.talentList) talentCard = { id: 'talents', label: '天赋', value: '未加点', detail: '当前引擎读到的天赋点数均为 0' };
  else talentCard = { id: 'talents', label: '天赋', value: '未读取', detail: '当前数据没有天赋列表' };

  // 巅峰（Paragon）：点数分配来自 live.paragon / 存档 ParagonStats（已折算进属性池）；
  // 每点效果与上限取引擎机制标量 D.MECHANICS.paragon.stats，不另写规则。
  let paragonCard;
  const paragonDefs = asArray(D.MECHANICS && D.MECHANICS.paragon && D.MECHANICS.paragon.stats);
  const paragonAlloc = asArray(s.paragon).filter(p => p && Number(p.points) > 0);
  if (!paragonAlloc.length) {
    paragonCard = { id: 'paragon', label: '巅峰', value: '未加点', detail: '当前构筑没有巅峰点数分配' };
  } else {
    const pctOf = st => !!(AF && AF.PERCENT_STATS && AF.PERCENT_STATS.has(st));
    const fmtParagonValue = (st, v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return '—';
      return pctOf(st) ? compactNumber(Number((n * 100).toFixed(2))) + '%' : compactNumber(Number(n.toFixed(2)));
    };
    const order = new Map(paragonDefs.map((x, i) => [Number(x.stat), i]));
    const sorted = paragonAlloc.slice().sort((a, b) => {
      const oa = order.has(Number(a.stat)) ? order.get(Number(a.stat)) : 999;
      const ob = order.has(Number(b.stat)) ? order.get(Number(b.stat)) : 999;
      return oa - ob;
    });
    let total = 0;
    const lines = sorted.map(p => {
      const st = Number(p.stat);
      const pts = Number(p.points) || 0;
      total += pts;
      const def = paragonDefs.find(x => Number(x.stat) === st) || null;
      const name = clean(def && def.zh) || (((AF && AF.STAT_NAMES || {})[st] || ('属性 ' + st)).replace(/%$/, ''));
      const per = def ? Number(def.per) : NaN;
      const max = def ? Number(def.max) : NaN;
      let text = name + ' +' + pts + ' 点';
      if (Number.isFinite(per)) {
        text += '（每点 ' + fmtParagonValue(st, per) + '，合计 +' + fmtParagonValue(st, pts * per);
        if (Number.isFinite(max) && max > 0) text += '；上限 ' + max + ' 点';
        text += '）';
      }
      return line(text);
    });
    paragonCard = { id: 'paragon', label: '巅峰', value: '已投入 ' + total + ' 点', detail: '', lines };
  }

  // 精通（Mastery）：探针读取 Mastery 注入后的属性池 pvy（flat 价），显示当前实际生效的精通加成。
  let masteryCard;
  const rawPools = (memory && memory.pools) || {};
  const pvy = rawPools.pvy && typeof rawPools.pvy === 'object' ? rawPools.pvy : null;
  if (!pvy) {
    masteryCard = { id: 'mastery', label: '精通', value: '未读取', detail: '当前采集数据没有精通池（pvy；需新版探针读取）' };
  } else {
    const entries = Object.entries(pvy)
      .map(([k, v]) => [Number(k), Number(v)])
      .filter(([k, v]) => Number.isFinite(k) && Number.isFinite(v) && v !== 0);
    if (!entries.length) {
      masteryCard = { id: 'mastery', label: '精通', value: '无已生效加成', detail: '精通池 pvy 为空' };
    } else {
      const lines = entries.map(([st, v]) => {
        const nm = (((AF && AF.STAT_NAMES || {})[st] || ('属性 ' + st)).replace(/%$/, ''));
        const isPct = !!(AF && AF.PERCENT_STATS && AF.PERCENT_STATS.has(st));
        return line(nm + ' +' + compactNumber(isPct ? Number((v * 100).toFixed(2)) : Number(v.toFixed(2))) + (isPct ? '%' : ''));
      });
      masteryCard = { id: 'mastery', label: '精通', value: '已生效 ' + lines.length + ' 项加成', detail: '来自精通注入池 pvy（已折算进属性池）', lines };
    }
  }

  const warnings = asArray(s.warnings).map(clean).filter(Boolean);
  return {
    schema: 'deskrawl-probe/engine-overview/0.2',
    source: 'engine',
    title: '当前构筑',
    character: cls,
    cards: [equipment, runeCard, minionCard, talentCard, paragonCard, masteryCard],
    notices: warnings,
    missing: (activeMinion || minionRecords.length || borrowedName) ? [] : ['未读到仆从或借力技能'],
  };
}

function archiveEntry(dir) {
  let m = {};
  try { m = readJsonFile(path.join(dir, 'manifest.json'), '归档清单'); } catch (_) { m = {}; }
  let mtime = 0;
  try { mtime = fs.statSync(path.join(dir, 'manifest.json')).mtimeMs; } catch (_) { mtime = 0; }
  return {
    id: clean(m.archive_id) || path.basename(dir),
    dir: path.resolve(dir),
    startedAt: m.started_at || null,
    endedAt: m.ended_at || null,
    hero: (m.build && (m.build.hero || m.build.heroName)) || m.hero || null,
    pluginVersion: m.plugin_version || null,
    damage: Number(m.counts && m.counts.damage_lines) || null,
    mtime,
  };
}

/** 磁盘上这份实测根目录里的每一份采数（有 manifest + events 的子目录），按归档 id 倒序（最新在前）。 */
function scanArchives(rootDir) {
  const root = clean(rootDir);
  if (!root) return null;
  if (fs.existsSync(path.join(root, 'manifest.json')) && fs.existsSync(path.join(root, 'events.jsonl'))) return [archiveEntry(root)];
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (_) { return null; }
  const list = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const dir = path.join(root, e.name);
    if (fs.existsSync(path.join(dir, 'manifest.json')) && fs.existsSync(path.join(dir, 'events.jsonl'))) list.push(archiveEntry(dir));
  }
  list.sort((a, b) => String(b.id).localeCompare(String(a.id)) || (b.mtime - a.mtime));
  return list;
}

function latestArchive(rootDir) {
  const root = clean(rootDir);
  if (!root) throw new Error('未配置实测归档目录');
  if (fs.existsSync(path.join(root, 'manifest.json')) && fs.existsSync(path.join(root, 'events.jsonl'))) return root;
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); }
  catch (e) { throw new Error('读不到归档目录：' + root + '（' + e.message + '）'); }
  const candidates = entries.filter(e => e.isDirectory()).map(e => path.join(root, e.name))
    .filter(d => fs.existsSync(path.join(d, 'manifest.json')) && fs.existsSync(path.join(d, 'events.jsonl')))
    .map(d => ({ d, t: fs.statSync(path.join(d, 'manifest.json')).mtimeMs }));
  if (!candidates.length) throw new Error('归档目录里还没有可复盘的实测归档：' + root);
  candidates.sort((a, b) => b.t - a.t || b.d.localeCompare(a.d));
  return candidates[0].d;
}

function loadArchive(dir) {
  const manifest = readJsonFile(path.join(dir, 'manifest.json'), '归档清单');
  const eventRead = readJsonLines(path.join(dir, 'events.jsonl'), '实测事件');
  const snapshotRead = readJsonLines(path.join(dir, 'snapshots.jsonl'), '资源快照');
  return {
    manifest,
    events: eventRead.rows,
    badEventLines: eventRead.bad,
    snapshots: snapshotRead.rows,
    badSnapshotLines: snapshotRead.bad,
  };
}

/** 只保留复盘分类需要的观测字段（逐行解析即丢弃，不把整份观测留在内存）。 */
function readObservationEffects(dir) {
  const file = path.join(dir, 'observations.jsonl');
  if (!fs.existsSync(file)) return [];
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) { return []; }
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let o;
    try { o = JSON.parse(line); } catch (_) { continue; }
    if (!o || !o.result || o.result.is_dot === true) continue;
    const effect = o.effect || {};
    const scaling = Number(effect.observed_scaling);
    if (!Number.isFinite(scaling) || scaling <= 0) continue;
    const srcName = clean((o.source && o.source.runtime_name) || effect.ability_runtime_name);
    if (!srcName) continue;
    const ele = clean(effect.damage_type || o.result.damage_type).toLowerCase();
    if (!ele) continue;
    const hitId = clean(o.hit_id);
    if (!hitId) continue;
    out.push({ callKey: hitId.replace(/^hit-/, ''), srcName, ele, scaling });
  }
  return out;
}

/** 复盘列表的触发标签：事件的倍率既不是技能分段，又能对上引擎已生效的触发通道（如爆燃 900%）。
 *  判定只经 Engine.singleShot 的 parts/triggers 输出，不复制倍率规则；缺观测或引擎失败时回退旧标签。 */
function detectReviewTriggers(dir, index, context) {
  const out = new Map();
  const ctx = context || {};
  if (!ctx.Engine || !ctx.sandbox || typeof ctx.cfgFromMemory !== 'function') return out;
  const obsRows = readObservationEffects(dir);
  if (!obsRows.length) return out;
  let manifest;
  try { manifest = readJsonFile(path.join(dir, 'manifest.json'), '归档清单'); } catch (_) { return out; }
  if (!manifest || !manifest.build) return out;
  let cfg, enr;
  try { cfg = ctx.cfgFromMemory({ memory: manifest.build }); } catch (_) { return out; }
  if (!cfg) return out;
  try { enr = buildProbeEnr(ctx.D, ctx.sandbox, manifest, cfg); } catch (_) { return out; }
  const Engine = ctx.Engine;
  const partCache = new Map();
  const triggerCache = new Map();
  for (const row of obsRows) {
    const mapped = runtimeSkill(index, row.srcName);
    if (!mapped) continue;
    let parts = partCache.get(mapped.skillId);
    if (!parts) {
      try {
        const shot = Engine.singleShot(enr, mapped.skillId, { critHit: 0 });
        parts = asArray(shot && shot.hz && shot.hz.parts).map(p => ({ ele: clean(p.ele).toLowerCase(), pct: Number(p.pct) }));
      } catch (_) { parts = []; }
      partCache.set(mapped.skillId, parts);
    }
    const wantPct = row.scaling * 100;
    if (parts.some(p => p.ele === row.ele && Number.isFinite(p.pct) && Math.abs(p.pct - wantPct) <= 0.06)) continue;
    const key = mapped.skillId + '|' + row.ele + '|' + row.scaling;
    if (!triggerCache.has(key)) {
      let trig = null;
      try {
        const shot = Engine.singleShot(enr, mapped.skillId, { critHit: 0, states: { burning: 1 }, triggers: { detonate: 1 } });
        const hit = asArray(shot && shot.triggers).find(t => t && t.active === true && clean(t.ele).toLowerCase() === row.ele && t.pct != null && Math.abs(Number(t.pct) - wantPct) <= 0.06);
        if (hit) trig = { id: clean(hit.id), name: shortTriggerName(hit.name), fullName: clean(hit.name) };
      } catch (_) { trig = null; }
      triggerCache.set(key, trig);
    }
    const trig = triggerCache.get(key);
    if (trig) out.set(row.callKey, trig);
  }
  return out;
}

/* ---------------- 复盘缓存：已算过的复盘结果（分组、逐条比值与通过状态等）按归档落盘 ----------------
 * 判定逐条要跑 Engine.singleShot，全量判完一份 6000+ 条的归档要数秒。同一归档再次复盘时
 * 直接复用上次的结果。缓存 key 同时绑定引擎脚本内容指纹与归档文件（manifest/events/observations
 * 的大小与修改时间），引擎或归档任一变化都会自动重算，不会读到过期结论。 */
const REVIEW_CACHE_SCHEMA = 'deskrawl-probe/review-cache/1';
const REVIEW_CACHE_ENGINE_FILES = [
  'data.js', 'affix.js', 'runes.js', 'minion-data.js', 'engine.js',
  'observation.mjs', 'probe.mjs', 'zone-breakdown.mjs', 'ability-map.mjs', 'slaves-zh.mjs', 'hit-compare.mjs',
];
let reviewEngineFingerprintMemo = null;
function reviewEngineFingerprint() {
  if (reviewEngineFingerprintMemo) return reviewEngineFingerprintMemo;
  const h = crypto.createHash('sha1');
  for (const f of REVIEW_CACHE_ENGINE_FILES) {
    h.update(f);
    try { h.update(fs.readFileSync(path.join(HERE, f))); } catch (_) { h.update('missing'); }
  }
  reviewEngineFingerprintMemo = h.digest('hex');
  return reviewEngineFingerprintMemo;
}
function reviewCacheKey(dir) {
  const id = p => { try { const st = fs.statSync(p); return p + '|' + st.size + '|' + Math.round(st.mtimeMs); } catch (_) { return p + '|missing'; } };
  const parts = [
    REVIEW_CACHE_SCHEMA,
    reviewEngineFingerprint(),
    id(path.join(dir, 'manifest.json')),
    id(path.join(dir, 'events.jsonl')),
    id(path.join(dir, 'observations.jsonl')),
  ];
  return crypto.createHash('sha1').update(parts.join('\n')).digest('hex');
}
function reviewCacheLocations(dir) {
  const name = path.basename(dir).replace(/[^\w.\-]+/g, '_') + '.json';
  const beside = path.join(path.dirname(dir), '.review-cache', name);
  const fallback = path.join(os.tmpdir(), 'deskrawl-oracle-review-cache', name);
  return [beside, fallback];
}
function readReviewCache(dir, key) {
  for (const p of reviewCacheLocations(dir)) {
    try {
      const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (doc && doc.schema === REVIEW_CACHE_SCHEMA && doc.key === key && doc.payload) return doc;
    } catch (_) { /* 没缓存或已损坏：当作未命中 */ }
  }
  return null;
}
function writeReviewCache(dir, key, payload) {
  const doc = JSON.stringify({ schema: REVIEW_CACHE_SCHEMA, key, savedAt: new Date().toISOString(), payload });
  for (const p of reviewCacheLocations(dir)) {
    let tmp = null;
    try {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      tmp = p + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, doc, 'utf8');
      fs.renameSync(tmp, p);
      return p;
    } catch (_) { if (tmp) { try { fs.unlinkSync(tmp); } catch (_) {} } }
  }
  return null;
}

/** 复盘事件行用的判定比值：实测 / 引擎理论值，三位小数；通过（带内）/ 不通过（带外）/ 不可判定。 */
function buildReviewRatios(dir, index, manifest, context) {
  const out = new Map();
  const ctx = context || {};
  const D = ctx.D;
  const AF = ctx.AF || (ctx.sandbox && ctx.sandbox.window && ctx.sandbox.window.AffixMath);
  if (!manifest || !ctx.Engine || !ctx.sandbox || typeof ctx.cfgFromMemory !== "function") return out;
  let rows;
  try {
    rows = fs.readFileSync(path.join(dir, "observations.jsonl"), "utf8").split(/\r?\n/).filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean);
  } catch (_) { return out; }
  if (!rows.length) return out;
  // 同一归档所有观测共用一份构筑 cfg；判定会对同一技能/选项反复调用 Engine.singleShot，
  // 这里按 (cfg, 技能, 选项) 记忆化只读结果，避免每条事件重算一次。
  const perCfg = new WeakMap();
  const cachedEngine = Object.create(ctx.Engine);
  cachedEngine.singleShot = function (cfg, skillId, opts) {
    let memo = perCfg.get(cfg);
    if (!memo) { memo = new Map(); perCfg.set(cfg, memo); }
    const key = String(skillId) + "|" + (opts ? JSON.stringify(opts) : "{}");
    if (memo.has(key)) return memo.get(key);
    const shot = ctx.Engine.singleShot(cfg, skillId, opts);
    memo.set(key, shot);
    return shot;
  };
  const reviewSandbox = Object.create(ctx.sandbox);
  reviewSandbox.Engine = cachedEngine;
  let consumer;
  try { consumer = createObservationConsumer(reviewSandbox, D, AF, ctx.cfgFromMemory); } catch (_) { return out; }
  for (const o of rows) {
    const hitId = clean(o && o.hit_id);
    if (!hitId) continue;
    let r = null;
    try { r = consumer.evaluate({ manifest, observation: o }); } catch (_) { r = null; }
    if (r && r.ok === true && r.evidence && Number.isFinite(Number(r.evidence.ratio))) {
      out.set(hitId, { ratioText: Number(r.evidence.ratio).toFixed(3), ratioState: r.result === "in_range" ? "pass" : "fail" });
    } else {
      out.set(hitId, { ratioText: "", ratioState: "na" });
    }
  }
  return out;
}

function groupKindSummary(g) {
  let direct = 0, dot = 0;
  const trig = new Map();
  for (const ev of g.events) {
    if (ev.isDot) dot++;
    else if (ev.trigger) trig.set(ev.trigger.name, (trig.get(ev.trigger.name) || 0) + 1);
    else direct++;
  }
  const parts = [];
  if (direct) parts.push('直伤 ' + direct);
  if (dot) parts.push('持续伤害 ' + dot);
  for (const [k, n] of trig) parts.push(k + ' ' + n);
  return parts.join(' · ');
}

function makeReview(dir, D, index, context) {
  const a = loadArchive(dir);
  const m = a.manifest || {};
  const sources = (m.dictionaries && m.dictionaries.sources) || {};
  const triggerByCall = detectReviewTriggers(dir, index, context);
  const ratiosByHit = buildReviewRatios(dir, index, m, Object.assign({ D: D }, context || {}));
  const skillGroups = new Map();
  const otherGroups = new Map();
  const damage = a.events.filter(e => e && e.kind === 'damage');
  for (const e of damage) {
    const sourceId = clean(e.source_id);
    const src = sources[sourceId] || {};
    // 字典里的 runtime_type 是 C# 类名（AbilityData）；来源名才是游戏技能运行时名。
    const runtime = clean(src.name);
    const kind = clean(src.kind);
    const rawName = clean(src.name) || sourceId || '未记录来源';
    const statusSourceName = kind === 'status' ? (STATUS_SOURCE_ZH[clean(rawName).toLowerCase()] || rawName) : rawName;
    const mapped = kind === 'ability' ? runtimeSkill(index, runtime) : null;
    let group, store;
    if (mapped) {
      const key = mapped.classKey + ':' + mapped.skillId;
      group = skillGroups.get(key);
      if (!group) {
        group = { key, label: mapped.name, groupLabel: mapped.groupLabel, skillId: mapped.skillId, kind: 'skill', sourceType: runtime, events: [] };
        skillGroups.set(key, group);
      }
      store = skillGroups;
    } else {
      const key = kind + ':' + sourceId;
      group = otherGroups.get(key);
      if (!group) {
        group = { key, label: statusSourceName, groupLabel: kind === 'status' ? '状态来源' : kind === 'ability' ? '未收录技能' : '其他来源', skillId: null, kind: kind || 'unknown', sourceType: runtime || kind || 'unknown', events: [] };
        otherGroups.set(key, group);
      }
      store = otherGroups;
    }
    const trig = e.is_dot === true ? null : (triggerByCall.get(String(e.call_id != null ? e.call_id : '')) || null);
    const observationHitId = e.call_id != null ? 'hit-' + e.call_id : null;
    const judged = observationHitId ? (ratiosByHit.get(observationHitId) || null) : null;
    group.events.push({
      eventRef: String(e.seq != null ? e.seq : e.call_id),
      observationHitId: observationHitId,
      amount: e.amount,
      amountText: String(e.amount),
      crit: e.crit === true,
      critText: e.crit === true ? '暴击' : '未暴击',
      isDot: e.is_dot === true,
      kindText: e.is_dot === true ? '持续伤害' : (trig ? '触发 · ' + trig.name : '直伤'),
      ...(trig ? { trigger: { id: trig.id, name: trig.name, fullName: trig.fullName } } : {}),
      damageType: clean(e.damage_type) || null,
      typeText: ELEMENT_LABEL[clean(e.damage_type)] || clean(e.damage_type) || '未知元素',
      rawType: e.raw_damage_type,
      returned: e.returned,
      ratioText: judged ? judged.ratioText : '',
      ratioState: judged ? judged.ratioState : 'na',
    });
  }
  const skillSort = k => { const v = index.order.get(k); return v == null ? 1e9 : v; };
  const skills = [...skillGroups.values()].sort((a, b) => skillSort(a.key) - skillSort(b.key));
  const others = [...otherGroups.values()].sort((a, b) => (a.kind === b.kind ? a.label.localeCompare(b.label, 'zh-CN') : a.kind === 'ability' ? -1 : 1));
  // 组级统计：暴击率（按该组全部实际伤害条数）与通过率（已判定 = pass + fail，不含不可判定 na）。
  const rateText = (n, d) => d > 0 ? String(Number((n / d * 100).toFixed(1))) + '%' : '—';
  const groupStats = g => {
    let crit = 0, pass = 0, fail = 0, na = 0;
    for (const ev of g.events) {
      if (ev.crit) crit++;
      if (ev.ratioState === 'pass') pass++;
      else if (ev.ratioState === 'fail') fail++;
      else na++;
    }
    const total = g.events.length, judged = pass + fail;
    return {
      total, crit, critRateText: rateText(crit, total),
      judged, pass, fail, na, passRateText: rateText(pass, judged),
    };
  };
  const groups = skills.concat(others).map(g => ({ ...g, count: g.events.length, summary: groupKindSummary(g), stats: groupStats(g) }));
  return {
    schema: 'deskrawl-probe/engine-review/0.1',
    source: 'engine',
    archive: {
      dir: dir,
      id: clean(m.archive_id) || path.basename(dir),
      startedAt: m.started_at || null,
      endedAt: m.ended_at || null,
      hero: (m.build && (m.build.hero || m.build.heroName)) || m.hero || null,
      pluginVersion: m.plugin_version || null,
    },
    groups,
    counts: { damage: damage.length, groups: groups.length, skillGroups: skills.length, otherGroups: others.length },
    notices: []
      .concat(a.badEventLines ? ['事件档案有 ' + a.badEventLines + ' 行无法解析，已忽略'] : [])
      .concat(a.badSnapshotLines ? ['快照档案有 ' + a.badSnapshotLines + ' 行无法解析，已忽略'] : [])
      .concat(asArray(m.reader_warnings).map(clean).filter(Boolean)),
  };
}


/** 供界面展示的数值格式：只改变写法，不参与计算。 */
function formatEngineNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return n.toLocaleString('en-US', { maximumFractionDigits: Number.isInteger(n) ? 0 : 4 });
}

const STATE_KEYS_FALLBACK = ['vulnerable', 'elite', 'immobilized', 'slowed', 'healthy', 'injured', 'bleeding', 'poisoned', 'burning', 'distant'];
const STATE_LABEL = { vulnerable: '易伤', elite: '精英', immobilized: '定身', slowed: '减速', healthy: '健康', injured: '受伤', bleeding: '流血', poisoned: '中毒', burning: '灼烧', distant: '远距' };
const TARGET_STATE_TRY = [[1, 1, 0], [1, 1, 1], [1, 0, 1], [1, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [0, 0, 0]];
const ELE_KEYS = ['physical', 'fire', 'cold', 'lightning', 'poison', 'arcane'];
const TYPE_KEYS = ['basic', 'strong', 'special'];
const VS_KEYS = ['healthy', 'injured', 'slowed', 'elite', 'vulnerable', 'distant', 'bleeding', 'poisoned', 'burning', 'immobilized'];

function cloneGear(gear) {
  const src = gear || {};
  const g = { ...src, eleBonus: { ...(src.eleBonus || {}) }, typeBonus: { ...(src.typeBonus || {}) }, vsBonus: { ...(src.vsBonus || {}) } };
  for (const k of ELE_KEYS) g.eleBonus[k] = Number(g.eleBonus[k]) || 0;
  for (const k of TYPE_KEYS) g.typeBonus[k] = Number(g.typeBonus[k]) || 0;
  for (const k of VS_KEYS) g.vsBonus[k] = Number(g.vsBonus[k]) || 0;
  return g;
}

/** 从 manifest + cfgFromMemory 的结果整理 singleShot 所需输入；不实现第二套面板算法。
 *  bridge 已经把静态属性（装备/宝石/符文单件/符文套装数值档/已折算天赋/巅峰/棱彩之心）折进 gear 池，
 *  这里只把引擎会按 cfg 再展开的项（天赋、符文套装、传奇 fx）按同一口径交回引擎，避免双计。 */
export function buildProbeEnr(D, sandbox, mf, cfg) {
  const R = (sandbox && sandbox.window && sandbox.window.RuneData) || {};
  const sets = asArray(R.SETS);
  const runeSet = new Map();
  for (const r of asArray(R.RUNES)) {
    if (!r) continue;
    for (const k of [r.id, r.name, r.so]) if (k) runeSet.set(String(k), r.setId || null);
  }
  // 天赋：SO 名 → 引擎 talent key（目录来自 D.CLASSES[classKey].talents）
  const talMap = new Map();
  const cls = ((D && D.CLASSES) || {})[cfg.classKey] || {};
  for (const row of asArray(cls.talents)) {
    for (const item of asArray(row && row.items)) {
      if (item && item.so && item.id) talMap.set(clean(item.so), clean(item.id));
    }
  }
  // bridge 已把 conversions.talents 里无 requiredStatus 的天赋折算进 gear 池，引擎不能再加一遍
  const converted = new Set();
  for (const c of asArray(mf && mf.build && mf.build.conversions && mf.build.conversions.talents)) {
    if (c && c.talent && !c.requiredStatus) converted.add(clean(c.talent));
  }
  const talents = {};
  for (const t of asArray(cfg.talentList)) {
    const so = clean(t && t.name);
    const key = talMap.get(so);
    const pts = Number(t && t.points);
    if (!key || !(pts > 0) || converted.has(so)) continue;
    talents[key] = (talents[key] || 0) + pts;
  }
  const g = cloneGear(cfg.gear);
  // 符文套装：面板池已含数值档（dmg/vs/stat）；引擎 aggregate 会按 equippedSets 再加一次，先减后加
  const counts = new Map();
  const addRune = name => {
    const sid = runeSet.get(clean(name));
    if (sid) counts.set(sid, (counts.get(sid) || 0) + 1);
  };
  for (const rd of asArray(cfg.runeDisplay)) addRune(rd && (rd.id || rd.name));
  if (!counts.size) for (const r of asArray(cfg.runes)) addRune(typeof r === 'string' ? r : (r && (r.id || r.name)));
  const subtractTier = bonus => {
    if (!bonus) return;
    for (const [k, v] of Object.entries(bonus.dmg || {})) {
      const n = Number(v); if (!Number.isFinite(n)) continue;
      if (TYPE_KEYS.includes(k)) g.typeBonus[k] -= n;
      else if (k in g.eleBonus) g.eleBonus[k] -= n;
    }
    for (const [k, v] of Object.entries(bonus.vs || {})) {
      const n = Number(v); if (!Number.isFinite(n)) continue;
      if (k in g.vsBonus) g.vsBonus[k] -= n;
    }
    for (const [k, v] of Object.entries(bonus.stat || {})) {
      const n = Number(v); if (!Number.isFinite(n)) continue;
      if (typeof g[k] === 'number') g[k] -= n;
    }
  };
  const equippedSets = [];
  for (const [setId, count] of counts) {
    const def = sets.find(s => s && s.id === setId);
    if (!def) continue;
    for (const t of [2, 4, 6]) if (count >= t && def.bonus && def.bonus[t]) subtractTier(def.bonus[t]);
    equippedSets.push({ setId, count });
  }
  const legendaries = asArray(cfg.equipped).map(e => clean(e && e.legendId)).filter(Boolean);
  // 只把引擎计算要用的字段交给 singleShot；背包/仓库/装备原表/导入信息不参与伤害计算，
  // 留在 cfg 里只会让每次 singleShot 的深拷贝变大（storage 单字段就有数十 KB）。
  const { storage, equips, equipped, inventory, talentList, allocatedTalentList, importInfo, ...leanCfg } = cfg;
  return {
    ...leanCfg,
    enemy: { hp: 1e17, armor: 0, mr: 0, count: 1, elite: false, distant: false },
    vulnUptime: 0,
    sim: { dist: 3, enemySize: 0.5, playerSize: 0.5 },
    gear: g,
    legendaries,
    equippedSets,
    talents,
  };
}

function skillPctsAtLevel(ab, lv) {
  if (!ab) return [];
  const list = [];
  const add = (base, per) => { const v = Number(base) + (lv - 10) * (Number(per) || 0); if (Number.isFinite(v) && v > 0) list.push(v); };
  if (asArray(ab.parts).length) { for (const p of ab.parts) if (p) add(p.pct, p.perLevel); }
  else if (Number(ab.pct) > 0) add(ab.pct, ab.perLevel);
  if (ab.extraElement && Number(ab.extraElement.pct) > 0) add(ab.extraElement.pct, ab.extraElement.perLevel);
  return list;
}

/** 技能等级：cfgFromMemory 对活内存等级不全（有的技能不在 skillLevels 里），用本档原生 bov_return.scaling 反推。
 *  0.25–0.35 是状态第二效果（灼烧每跳 0.3），不参与直伤倍率匹配。 */
function inferSkillLevels(D, enr, rows) {
  const cfgLevels = { ...(enr.skillLevels || {}) };
  const cls = ((D && D.CLASSES) || {})[enr.classKey] || {};
  const all = [].concat(asArray(cls.basics), asArray(cls.strongs), asArray(cls.specials));
  const bySkill = new Map();
  for (const r of rows) {
    if (!r || !r.skill) continue;
    if (!bySkill.has(r.skill)) bySkill.set(r.skill, new Set());
    for (const sc of asArray(r.scalings)) {
      const v = Number(sc);
      if (!Number.isFinite(v) || v <= 0 || (v >= 0.25 && v <= 0.35)) continue;
      bySkill.get(r.skill).add(v);
    }
  }
  const skillLevels = { ...cfgLevels };
  const report = [];
  for (const [skill, set] of bySkill) {
    const ab = all.find(x => x && x.id === skill);
    if (!ab) continue;
    const scalings = [...set];
    if (!scalings.length) continue;
    const cfgLv = Number.isFinite(Number(cfgLevels[skill])) ? Number(cfgLevels[skill]) : 10;
    let best = null;
    for (let lv = 1; lv <= 40; lv++) {
      const exp = skillPctsAtLevel(ab, lv);
      if (!exp.length) continue;
      let matched = 0, errSum = 0;
      for (const sc of scalings) {
        let e = Infinity;
        for (const p of exp) { const d = Math.abs(sc * 100 - p); if (d < e) e = d; }
        if (e <= 0.06) { matched++; errSum += e; }
      }
      const cand = { lv, matched, errSum, tie: Math.abs(lv - cfgLv) };
      if (!best || cand.matched > best.matched || (cand.matched === best.matched && (cand.errSum < best.errSum - 1e-9 || (Math.abs(cand.errSum - best.errSum) <= 1e-9 && cand.tie < best.tie)))) best = cand;
    }
    if (best && best.matched > 0) skillLevels[skill] = best.lv;
    const level = best && best.matched > 0 ? best.lv : cfgLv;
    report.push({
      skill, cfgLevel: cfgLv, level, matched: best ? best.matched : 0, total: scalings.length,
      err: best && best.matched > 0 ? best.errSum : null,
      nativePcts: scalings.map(sc => sc * 100),
      enginePcts: skillPctsAtLevel(ab, level),
    });
  }
  return { skillLevels, report };
}

function summarizeGroup(g) {
  const pick = kind => g.ops.find(o => o && o.kind === kind) || null;
  const numOrNull = o => { if (!o) return null; const v = Number(o.result); return Number.isFinite(v) ? v : null; };
  const bovs = g.ops.filter(o => o && o.kind === 'bov_return');
  const scalings = bovs.map(b => Number(b.scaling)).filter(v => Number.isFinite(v));
  const vn = pick('vn_return');
  return {
    wl_seq: g.wl_seq,
    wl: pick('wl_enter'),
    scalings,
    maxScaling: scalings.length ? Math.max(...scalings) : null,
    playerBpv: numOrNull(pick('player_bpv_return')),
    charBpv: numOrNull(pick('character_bpv_return')),
    crit: vn && typeof vn.crit === 'boolean' ? vn.crit : null,
  };
}

function loadNativeGroups(dir) {
  const file = path.join(dir, 'native-operands.jsonl');
  if (!fs.existsSync(file)) return [];
  let rows;
  try { rows = readJsonLines(file, '原生操作数').rows; } catch (_) { return []; }
  const byWl = new Map();
  for (const o of rows) {
    if (!o || o.wl_seq == null) continue;
    let g = byWl.get(o.wl_seq);
    if (!g) { g = { wl_seq: o.wl_seq, ops: [] }; byWl.set(o.wl_seq, g); }
    g.ops.push(o);
  }
  return [...byWl.values()]
    .filter(g => g.ops.some(o => o && o.kind === 'wl_enter'))
    .sort((a, b) => a.wl_seq - b.wl_seq)
    .map(summarizeGroup);
}

function archiveContext(dir, context) {
  const key = 'archive:' + path.resolve(dir);
  const cache = context && context.cache;
  if (cache && cache.has(key)) return cache.get(key);
  const a = loadArchive(dir);
  const m = a.manifest || {};
  const snaps = new Map();
  for (const s of asArray(a.snapshots)) if (s && s.snapshot_id) snaps.set(s.snapshot_id, s);
  const events = asArray(a.events).filter(e => e && e.kind === 'damage');
  const entry = {
    a, m, snaps, events,
    directEvents: events.filter(e => e.is_dot !== true),
    groups: loadNativeGroups(dir),
    cfg: null, cfgError: '', enr: null, levelInfo: new Map(), targetHint: null, prepared: false,
  };
  if (cache) cache.set(key, entry);
  return entry;
}

function groupForEvent(entry, e, i) {
  if (entry.groups.length !== entry.directEvents.length) return null;
  const g = entry.groups[i];
  if (!g || !g.wl) return null;
  const a = g.wl.damage_type, b = e.raw_damage_type;
  const sameType = a === b || Number(a) === Number(b) || clean(a).toLowerCase() === clean(b).toLowerCase();
  if (!sameType) return null;
  if (g.crit != null && (g.crit ? 1 : 0) !== (e.crit === true ? 1 : 0)) return null;
  return g;
}

function snapshotInfo(snap, cfg, keys) {
  const readings = asArray(snap && snap.readings);
  const pl = readings.find(r => r && clean(r.role) === 'active_player') || null;
  const tg = readings.find(r => r && clean(r.role) === 'target') || null;
  const pstat = new Map();
  for (const st of asArray(pl && pl.statuses)) if (st) pstat.set(clean(st.name), st);
  const tstat = new Map();
  const targetStatuses = [];
  for (const st of asArray(tg && tg.statuses)) { if (!st) continue; tstat.set(clean(st.name), st); targetStatuses.push(st); }
  const states = {};
  for (const k of keys) states[k] = 0;
  const hasT = re => [...tstat.keys()].some(n => re.test(n));
  if (hasT(/^burn/i)) states.burning = 1;
  if (hasT(/vulnerab/i)) states.vulnerable = 1;
  if (hasT(/slow|chill/i)) states.slowed = 1;
  if (hasT(/bleed/i)) states.bleeding = 1;
  if (hasT(/poison/i)) states.poisoned = 1;
  if (hasT(/immobil|stun|freez|root/i)) states.immobilized = 1;
  if (hasT(/distant/i)) states.distant = 1;
  const mana = pl && pl.mana != null && Number.isFinite(Number(pl.mana)) ? Number(pl.mana) : null;
  const manaMax = Number(cfg && cfg.gear && cfg.gear.manaMax);
  const manaFill = mana != null && Number.isFinite(manaMax) && manaMax > 0 ? Math.max(0, Math.min(1, mana / manaMax)) : 0;
  const rec = pstat.get('AncientReckoning');
  const auraSkill = Number(cfg && cfg.skillLevels && cfg.skillLevels.s_aura);
  return {
    states,
    mana,
    manaFill,
    aura: pstat.has('MageFlameAura') ? 1 : 0,
    auraLevel: Number.isFinite(auraSkill) && auraSkill > 0 ? Math.max(1, Math.min(10, auraSkill)) : 10,
    momentum: pstat.has('SorcererTalent40') ? 1 : 0,
    potionBuff: pstat.has('LegendaryBelt3') ? 1 : 0,
    reckoningStacks: rec && Number.isFinite(Number(rec.stacks)) ? Math.max(0, Math.min(50, Number(rec.stacks))) : 0,
    targetStatuses,
  };
}

function baseOptions(info, crit, enr) {
  const o = {
    states: { ...info.states },
    critHit: crit ? 1 : 0,
    stacks: 0,
    reckoningStacks: info.reckoningStacks,
    manaFill: info.manaFill,
    aura: info.aura ? 1 : 0,
    auraLevel: info.auraLevel,
    momentum: info.momentum ? 1 : 0,
    potionBuff: info.potionBuff ? 1 : 0,
  };
  if (enr.talents && enr.talents.detonate) o.triggers = { detonate: 1 };
  return o;
}

function vsOf(result) {
  const parts = asArray(result && result.hz && result.hz.parts);
  const zones = asArray(parts[0] && parts[0].zones);
  const row = zones.find(z => z && z.id === 'vs');
  const m = row ? Number(row.mult) : null;
  return Number.isFinite(m) ? m : null;
}

/** 目标精英/健康/受伤：引擎条件伤乘区（zones 的 vs 行）与原生 player_bpv_return.result 对拍，
 *  唯一匹配的那组就是本发实际生效的 0/1 状态；不复制 vsMultiplier 公式。 */
function inferTargetStates(Engine, enr, skillId, baseOpts, targetVs) {
  if (!Engine || typeof Engine.singleShot !== 'function' || targetVs == null) return null;
  const tol = Math.max(0.0005, Math.abs(targetVs) * 0.001);
  for (const [elite, healthy, injured] of TARGET_STATE_TRY) {
    const states = { ...baseOpts.states, elite, healthy, injured };
    let r;
    try { r = Engine.singleShot(enr, skillId, { ...baseOpts, states }); } catch (_) { continue; }
    const vs = vsOf(r);
    if (vs != null && Math.abs(vs - targetVs) <= tol) return { result: r, states, elite, healthy, injured, vs };
  }
  return null;
}

function stateText(states, keys) {
  return keys.map(k => (STATE_LABEL[k] || k) + '=' + (states[k] ? 1 : 0)).join('、');
}

function optText(o, enr) {
  const parts = [
    '暴击分支=' + (o.critHit === 1 ? '这一发暴击' : '这一发未暴击'),
    '静电层数=' + (o.stacks || 0),
    '清算层数=' + (o.reckoningStacks || 0),
    '法力=' + Math.round((o.manaFill || 0) * 100) + '%（充能指环 bpz=' + formatEngineNumber(50 * (o.manaFill || 0)) + '）',
    '烈焰光环=' + (o.aura ? '开（等级 ' + o.auraLevel + '）' : '关'),
    '奥术动能=' + (o.momentum ? '开' : '关'),
    '战饮=' + (o.potionBuff ? '开' : '关'),
  ];
  if (enr.legendaries && enr.legendaries.length) parts.push('传奇=' + enr.legendaries.join('/'));
  if (enr.equippedSets && enr.equippedSets.length) parts.push('符文套装=' + enr.equippedSets.map(s => s.setId + '×' + s.count).join('/'));
  if (enr.talents && Object.keys(enr.talents).length) parts.push('天赋=' + Object.keys(enr.talents).map(k => k + ':' + enr.talents[k]).join('/'));
  if (o.triggers && o.triggers.detonate) parts.push('触发确认=爆燃');
  return parts.join('、');
}

function levelText(entry, skillId) {
  const info = entry.levelInfo && entry.levelInfo.get(skillId);
  if (!info) return skillId + ' 10 级（本档没有该技能的原生记录，沿用 cfgFromMemory/引擎默认）';
  const native = info.nativePcts.map(v => formatEngineNumber(v) + '%').join(' / ');
  const eng = info.enginePcts.map(v => formatEngineNumber(v) + '%').join(' / ');
  return skillId + ' ' + info.level + ' 级（native 倍率 ' + native + ' → 引擎 ' + eng + '；cfgFromMemory 读到 ' + info.cfgLevel + ' 级）';
}

function makeReason(entry, skillId, opts, states, keys, attribBasis, stateBasis, snapBasis, extra) {
  const lines = [
    '引擎按本发还原的条件给出参照值，不判断是否吻合。',
    '状态：' + stateText(states, keys),
    '动态参数：' + optText(opts, entry.enr),
  ];
  if (extra) lines.push(extra);
  lines.push('归因：' + attribBasis + '。');
  lines.push('技能等级：' + levelText(entry, skillId) + '。');
  lines.push('目标状态依据：' + stateBasis + '。');
  lines.push('状态来源：' + snapBasis + '。');
  return lines.join('\n');
}

function zoneRowsFrom(zones, owner) {
  return asArray(zones).map(z => ({
    name: owner + (clean(z.name) || clean(z.id) || '乘区'),
    value: z.mult == null ? '' : '×' + formatEngineNumber(z.mult),
    note: clean(z.note),
  }));
}

function pickTrigger(triggers, ele) {
  const list = asArray(triggers).filter(t => t && t.active && Number(t.total) > 0 && clean(t.ele).toLowerCase() === ele);
  return list.length === 1 ? list[0] : null;
}

function partChoice(part, i, parts, note) {
  return {
    value: Number(part.value),
    zones: asArray(part.zones),
    owner: parts.length > 1 ? '第 ' + (i + 1) + ' 段 · ' : '',
    note,
  };
}

function buildDirectReference(Engine, entry, index, e, group, snap, snapBasis, context) {
  const keys = Engine.STATE_KEYS || STATE_KEYS_FALLBACK;
  const sources = (entry.m.dictionaries && entry.m.dictionaries.sources) || {};
  const src = sources[clean(e.source_id)] || {};
  const mapped = clean(src.kind) === 'ability' ? runtimeSkill(index, src.name) : null;
  if (!mapped) return null;
  const info = snapshotInfo(snap, entry.cfg, keys);
  const opts = baseOptions(info, e.crit === true, entry.enr);
  let result = null;
  let stateBasis = '';
  if (group && group.playerBpv != null) {
    const found = inferTargetStates(Engine, entry.enr, mapped.skillId, opts, group.playerBpv);
    if (found) {
      result = found.result;
      Object.assign(opts.states, { elite: found.elite, healthy: found.healthy, injured: found.injured });
      stateBasis = '本发原生 player_bpv=' + formatEngineNumber(group.playerBpv) + ' 与引擎条件伤乘区 ×' + formatEngineNumber(found.vs) + ' 吻合，反推精英=' + found.elite + '/健康=' + found.healthy + '/受伤=' + found.injured;
    }
  }
  if (!result) {
    if (entry.targetHint) {
      Object.assign(opts.states, entry.targetHint.states);
      stateBasis = '本发没有原生 player_bpv 证据，沿用' + entry.targetHint.basis;
    } else {
      stateBasis = '归档没有可用于本发的原生 player_bpv 证据，精英/健康/受伤按 0 传入';
    }
    try { result = Engine.singleShot(entry.enr, mapped.skillId, opts); }
    catch (err) { return { available: false, reason: '引擎无法计算这一发：' + clean(err && err.message || err), zones: [] }; }
  }
  const hz = result && result.hz;
  const parts = asArray(hz && hz.parts);
  if (!hz || !parts.length) return { available: false, reason: '引擎这次没有返回直接伤害的乘区。', zones: [] };
  const triggers = asArray(result.triggers).filter(t => t && t.active && Number(t.total) > 0);
  const ele = clean(e.damage_type).toLowerCase();
  let chosen = null;
  let attribBasis = '';
  if (group && group.maxScaling != null) {
    const wantPct = group.maxScaling * 100;
    const cands = parts.map((p, i) => ({ p, i })).filter(x => clean(x.p.ele).toLowerCase() === ele && Math.abs(Number(x.p.pct) - wantPct) <= 0.06);
    if (cands.length) {
      cands.sort((a, b) => (a.p.ball ? 1 : 0) - (b.p.ball ? 1 : 0) || a.i - b.i);
      const pick = cands[0];
      chosen = partChoice(pick.p, pick.i, parts, '');
      attribBasis = '本发原生操作数（wl_seq=' + group.wl_seq + '）伤害倍率 ' + formatEngineNumber(wantPct) + '% 对上引擎第 ' + (pick.i + 1) + ' 段（' + (ELEMENT_LABEL[clean(pick.p.ele)] || clean(pick.p.ele)) + ' ' + formatEngineNumber(pick.p.pct) + '%' + (pick.p.ball ? '，唤雷球' : '') + '）';
    } else {
      const t = pickTrigger(triggers, ele);
      if (t) {
        chosen = { value: Number(t.total), zones: asArray(t.zones), owner: (clean(t.name) || clean(t.id) || '触发') + ' · ', note: '', trigger: t };
        attribBasis = '本发原生操作数（wl_seq=' + group.wl_seq + '）伤害倍率 ' + formatEngineNumber(wantPct) + '% 不对应任何直伤分段，按元素对上引擎触发通道「' + (clean(t.name) || clean(t.id)) + '」';
      } else {
        return { available: false, reason: '本发原生伤害倍率 ' + formatEngineNumber(wantPct) + '% 与引擎 ' + mapped.skillId + ' 的分段（' + parts.map(p => formatEngineNumber(p.pct) + '%').join(' / ') + '）和生效触发都对不上，无法唯一归因。', zones: [] };
      }
    }
  } else {
    // 没有可对应的原生操作数：只在引擎里能唯一确定时归因，不猜
    const same = parts.map((p, i) => ({ p, i })).filter(x => clean(x.p.ele).toLowerCase() === ele);
    const uniq = new Map();
    for (const x of same) { const k = formatEngineNumber(x.p.pct) + '|' + (x.p.ball ? 'ball' : 'main'); if (!uniq.has(k)) uniq.set(k, x); }
    const trigList = triggers.filter(t => clean(t.ele).toLowerCase() === ele);
    if (uniq.size === 1 && trigList.length === 0) {
      const only = [...uniq.values()][0];
      chosen = partChoice(only.p, only.i, parts, '');
      attribBasis = '归档没有可对应的原生操作数；本发元素 ' + (ELEMENT_LABEL[ele] || ele) + ' 在引擎里只有唯一倍率 ' + formatEngineNumber(only.p.pct) + '% 的分段';
    } else if (uniq.size === 0 && trigList.length === 1) {
      const t = trigList[0];
      chosen = { value: Number(t.total), zones: asArray(t.zones), owner: (clean(t.name) || clean(t.id) || '触发') + ' · ', note: '', trigger: t };
      attribBasis = '归档没有可对应的原生操作数；本发元素 ' + (ELEMENT_LABEL[ele] || ele) + ' 没有直伤分段，按引擎触发通道「' + (clean(t.name) || clean(t.id)) + '」';
    } else {
      return { available: false, reason: '归档缺少可对应的原生操作数，且引擎里本发元素 ' + (ELEMENT_LABEL[ele] || ele) + ' 有多个候选（分段 ' + parts.filter(p => clean(p.ele).toLowerCase() === ele).map(p => formatEngineNumber(p.pct) + '%').join(' / ') + '；生效触发 ' + trigList.map(t => clean(t.name) || clean(t.id)).join(' / ') + '），无法唯一归因。', zones: [] };
    }
  }
  const engineValue = Number(chosen.value);
  if (!Number.isFinite(engineValue)) return { available: false, reason: '引擎这次没有返回有效的分段数值。', zones: [] };
  const trigger = chosen.trigger ? buildTriggerView(chosen.trigger, { sourceSkillId: mapped.skillId, sourceSkillName: mapped.name }) : null;
  return {
    available: true,
    reason: makeReason(entry, mapped.skillId, opts, opts.states, keys, attribBasis, stateBasis, snapBasis),
    value: formatEngineNumber(engineValue),
    zones: zoneRowsFrom(chosen.zones, chosen.owner),
    ...(trigger ? { trigger } : {}),
    breakdown: buildZoneBreakdown(chosen.zones, engineValue, trigger),
    engineValue,
    parts: 1,
  };
}

function pickDotStatus(statuses, srcName, ele) {
  const list = asArray(statuses).filter(st => {
    const beh = asArray(st && st.behaviors).find(b => b && clean(b.runtime_type) === 'DamageOverTimeBehavior');
    if (!beh) return false;
    const dt = clean(beh.damage_type).toLowerCase();
    return !dt || dt === ele;
  });
  if (!list.length) return null;
  const named = list.find(st => clean(st.name).toLowerCase() === clean(srcName).toLowerCase());
  return named || list[0];
}

function dotCarrierFor(D, enr, ele) {
  const classes = (D && D.CLASSES) || {};
  const gather = cls => [].concat(asArray(cls && cls.basics), asArray(cls && cls.strongs), asArray(cls && cls.specials));
  const own = gather(classes[enr.classKey]);
  const hitOwn = own.find(ab => ab && ab.dot && clean(ab.dot.ele).toLowerCase() === ele);
  if (hitOwn) return hitOwn;
  for (const key of Object.keys(classes)) {
    const hit = gather(classes[key]).find(ab => ab && ab.dot && clean(ab.dot.ele).toLowerCase() === ele);
    if (hit) return hit;
  }
  return own[0] || null;
}

function buildDotReference(Engine, entry, index, e, snap, snapBasis, context) {
  const keys = Engine.STATE_KEYS || STATE_KEYS_FALLBACK;
  const info = snapshotInfo(snap, entry.cfg, keys);
  let stateBasis;
  if (entry.targetHint) {
    Object.assign(info.states, entry.targetHint.states);
    stateBasis = '本跳没有原生 player_bpv 证据，目标精英/健康/受伤沿用' + entry.targetHint.basis;
  } else {
    stateBasis = '归档没有可用的原生 player_bpv 证据，精英/健康/受伤按 0 传入';
  }
  const ele = clean(e.damage_type).toLowerCase();
  const sources = (entry.m.dictionaries && entry.m.dictionaries.sources) || {};
  const src = sources[clean(e.source_id)] || {};
  const srcName = clean(src.name);
  const dotStatus = pickDotStatus(info.targetStatuses, srcName, ele);
  if (!dotStatus) return { available: false, reason: '这一跳是持续伤害，但 before 快照的目标状态里没有对应 ' + (ELEMENT_LABEL[ele] || ele) + ' 的持续伤害状态（缺 tick_base）。', zones: [] };
  const carrier = dotCarrierFor(context.D, entry.enr, ele);
  if (!carrier || typeof Engine.dotTick !== 'function') return { available: false, reason: '引擎没有提供可持续伤害载体或 dotTick 入口。', zones: [] };
  const opts = baseOptions(info, false, entry.enr);
  let result;
  try { result = Engine.singleShot(entry.enr, carrier.id, opts); }
  catch (err) { return { available: false, reason: '引擎无法建立持续伤害的乘区上下文：' + clean(err && err.message || err), zones: [] }; }
  const rate = Number(dotStatus.tick_rate) > 0 ? Number(dotStatus.tick_rate) : 0.5;
  const behavior = asArray(dotStatus.behaviors).find(b => b && clean(b.runtime_type) === 'DamageOverTimeBehavior') || null;
  const stacks = Number(dotStatus.stacks) > 1 ? Number(dotStatus.stacks) : 1;
  const canCrit = !!(behavior && behavior.can_crit === true);
  const tickBase = Number(dotStatus.tick_base) > 0 ? Number(dotStatus.tick_base) : null;
  let dotArg = null;
  let dotBasis = '';
  if (tickBase != null) {
    dotArg = { tickBase, tickRate: rate, ele, canCrit, stacks };
    dotBasis = '每跳基数取自本跳 before 快照中「' + (clean(dotStatus.name) || srcName || '持续伤害') + '」的 tick_base=' + formatEngineNumber(tickBase) + (dotStatus.tick_scale != null ? '（tick_scale=' + formatEngineNumber(dotStatus.tick_scale) + '，施加时由游戏烘焙）' : '') + '、tick_rate=' + rate + '、层数=' + stacks + '、可暴击=' + (canCrit ? '是' : '否') + '；目标侧条件伤/受伤增加/减伤乘区由引擎 dotTick 计算';
  } else if (carrier.dot && clean(carrier.dot.ele).toLowerCase() === ele) {
    dotArg = { pct: carrier.dot.pct, dur: carrier.dot.dur, ele, canCrit: !!carrier.dot.canCrit, stacks: carrier.dot.stacks || 1, tickRate: rate, src: carrier.id };
    dotBasis = '快照没有可用的 tick_base，按引擎技能表 ' + carrier.id + ' 的持续伤害定义（' + carrier.dot.pct + '% / ' + carrier.dot.dur + ' 秒）理论计算';
  } else {
    return { available: false, reason: '这一跳是持续伤害，但快照没有可读的 tick_base，引擎技能表里也没有对应的 DoT 定义。', zones: [] };
  }
  let perTick;
  try { perTick = Engine.dotTick(result.agg, dotArg, result.ctx) * rate; }
  catch (err) { return { available: false, reason: '引擎无法计算这一跳：' + clean(err && err.message || err), zones: [] }; }
  const engineValue = Number(perTick);
  if (!Number.isFinite(engineValue)) return { available: false, reason: '引擎这次没有返回有效的持续伤害跳数。', zones: [] };
  const reasonLines = [
    '引擎按本跳还原的条件给出参照值，不判断是否吻合。',
    '状态：' + stateText(info.states, keys),
    '动态参数：' + optText(opts, entry.enr),
    '持续伤害：' + dotBasis + '。',
    '目标状态依据：' + stateBasis + '。',
    '状态来源：' + snapBasis + '。',
  ];
  return { available: true, reason: reasonLines.join('\n'), value: formatEngineNumber(engineValue), zones: [], engineValue, parts: 0,
    breakdown: { available: false, reason: '持续伤害单跳按状态实例的 tick_base 观测值计算，引擎未提供逐项乘区拆解。', steps: [] } };
}

function prepareArchive(dir, index, context) {
  const entry = archiveContext(dir, context);
  if (entry.prepared) return entry;
  entry.prepared = true;
  if (!context.Engine || !context.D || !context.sandbox || typeof context.cfgFromMemory !== 'function') return entry;
  if (!entry.m || !entry.m.build) { entry.cfgError = '归档清单里没有构筑快照（build）。'; return entry; }
  try {
    const cfg = context.cfgFromMemory({ memory: entry.m.build });
    if (!cfg) throw new Error('引擎没有返回构筑');
    entry.cfg = cfg;
  } catch (err) { entry.cfgError = clean(err && err.message || err); return entry; }
  entry.enr = buildProbeEnr(context.D, context.sandbox, entry.m, entry.cfg);
  const sources = (entry.m.dictionaries && entry.m.dictionaries.sources) || {};
  const rows = [];
  for (let i = 0; i < entry.directEvents.length; i++) {
    const e = entry.directEvents[i];
    const g = groupForEvent(entry, e, i);
    if (!g) continue;
    const src = sources[clean(e.source_id)] || {};
    const mapped = clean(src.kind) === 'ability' ? runtimeSkill(index, src.name) : null;
    if (!mapped) continue;
    rows.push({ skill: mapped.skillId, scalings: g.scalings });
  }
  const inferred = inferSkillLevels(context.D, entry.enr, rows);
  entry.enr.skillLevels = inferred.skillLevels;
  entry.levelInfo = new Map(inferred.report.map(x => [x.skill, x]));
  entry.levels = inferred.report;
  // 目标侧精英/健康/受伤：用本档第一条带原生 player_bpv 的直击反推，供 DoT 等无原生证据的事件复用
  try {
    const keys = context.Engine.STATE_KEYS || STATE_KEYS_FALLBACK;
    for (let i = 0; i < entry.directEvents.length; i++) {
      const e = entry.directEvents[i];
      const g = groupForEvent(entry, e, i);
      if (!g || g.playerBpv == null) continue;
      const src = sources[clean(e.source_id)] || {};
      const mapped = clean(src.kind) === 'ability' ? runtimeSkill(index, src.name) : null;
      if (!mapped) continue;
      const snap = e.snapshot_before_id ? entry.snaps.get(e.snapshot_before_id) : (e.snapshot_after_id ? entry.snaps.get(e.snapshot_after_id) : null);
      if (!snap) continue;
      const info = snapshotInfo(snap, entry.cfg, keys);
      const opts = baseOptions(info, e.crit === true, entry.enr);
      const found = inferTargetStates(context.Engine, entry.enr, mapped.skillId, opts, g.playerBpv);
      if (found) {
        entry.targetHint = {
          states: { elite: found.elite, healthy: found.healthy, injured: found.injured },
          basis: '本档直击 seq=' + String(e.seq != null ? e.seq : e.call_id) + ' 的原生 player_bpv=' + formatEngineNumber(g.playerBpv) + ' 与引擎条件伤乘区 ×' + formatEngineNumber(found.vs) + ' 吻合，反推精英=' + found.elite + '/健康=' + found.healthy + '/受伤=' + found.injured,
        };
        break;
      }
    }
  } catch (_) { entry.targetHint = null; }
  return entry;
}

function makeHit(dir, eventRef, index, context) {
  const ctx = context || {};
  const entry = archiveContext(dir, ctx);
  const m = entry.m;
  const e = entry.events.find(row => row && row.kind === 'damage' && String(row.seq != null ? row.seq : row.call_id) === String(eventRef));
  if (!e) throw new Error('归档里找不到这一发伤害：' + eventRef);
  const sources = (m.dictionaries && m.dictionaries.sources) || {};
  const src = sources[clean(e.source_id)] || {};
  const mapped = clean(src.kind) === 'ability' ? runtimeSkill(index, src.name) : null;
  const snap = e.snapshot_before_id ? entry.snaps.get(e.snapshot_before_id) || null : null;
  const ownerLabel = { active_player: '玩家', target: '目标', attacker: '攻击者' };
  const observedStatuses = [];
  if (snap) {
    for (const r of asArray(snap.readings)) {
      const owner = ownerLabel[clean(r && r.role)] || clean(r && r.role) || '角色';
      for (const st of asArray(r && r.statuses)) {
        if (!st) continue;
        const rawName = clean(st.name) || clean(st.definition_runtime_type) || '未命名状态';
        const tx = STATUS_TEXT.get(rawName) || null;
        let effect = tx && tx.desc ? clean(tx.desc) : '';
        const totalDur = Number(st.total_duration_seconds);
        if (/\{duration\}/.test(effect) && Number.isFinite(totalDur) && totalDur > 0) {
          effect = effect.replace(/\{duration\}/g, compactNumber(totalDur));
        }
        const rem = Number(st.remaining_seconds);
        observedStatuses.push({
          owner, ownerRole: clean(r.role) || null,
          name: rawName,
          zh: tx && tx.name ? clean(tx.name) : rawName,
          stacks: st.stacks == null ? null : st.stacks,
          stacksText: st.stacks == null ? '' : String(st.stacks) + ' 层',
          remainingText: Number.isFinite(rem) && rem >= 0 ? '剩余 ' + compactNumber(Number(rem.toFixed(1))) + ' 秒' : '',
          effect,
          appliedBy: st.applied_by_actor_id || null,
          instanceId: st.instance_id || null,
        });
      }
    }
  }
  let reference = null;
  const hasEngine = !!(ctx.Engine && ctx.D && ctx.sandbox && typeof ctx.cfgFromMemory === 'function');
  if (!hasEngine) {
    reference = { available: false, reason: '当前视图没有接入引擎与构筑读取器，无法重算这一发。', zones: [] };
  } else if (!m.build) {
    reference = { available: false, reason: '这份归档没有可供引擎重算的构筑快照。', zones: [] };
  } else {
    const prepared = prepareArchive(dir, index, ctx);
    if (prepared.cfgError) reference = { available: false, reason: '引擎无法读取这份归档的构筑：' + prepared.cfgError, zones: [] };
    else if (!prepared.cfg || !prepared.enr) reference = { available: false, reason: '这份归档没有可供引擎重算的构筑快照。', zones: [] };
    else if (e.is_dot === true) {
      let snap2 = e.snapshot_before_id ? prepared.snaps.get(e.snapshot_before_id) : null;
      let snapBasis = 'before 快照';
      if (!snap2 && e.snapshot_after_id) { snap2 = prepared.snaps.get(e.snapshot_after_id); snapBasis = 'after 快照（before 缺失）'; }
      if (!snap2) reference = { available: false, reason: '这一跳持续伤害没有相邻快照，无法还原状态与 tick_base。', zones: [] };
      else reference = buildDotReference(ctx.Engine, prepared, index, e, snap2, snapBasis, ctx);
    } else if (!mapped) {
      reference = { available: false, reason: '这一发的实际来源未对应到引擎技能表，不能套用技能理论。', zones: [] };
    } else {
      let snap2 = e.snapshot_before_id ? prepared.snaps.get(e.snapshot_before_id) : null;
      let snapBasis = 'before 快照';
      if (!snap2 && e.snapshot_after_id) { snap2 = prepared.snaps.get(e.snapshot_after_id); snapBasis = 'after 快照（before 缺失）'; }
      if (!snap2) reference = { available: false, reason: '这一发没有相邻快照，无法还原状态。', zones: [] };
      else {
        const i = prepared.directEvents.indexOf(e);
        const g = i >= 0 ? groupForEvent(prepared, e, i) : null;
        reference = buildDirectReference(ctx.Engine, prepared, index, e, g, snap2, snapBasis, ctx);
        if (!reference) reference = { available: false, reason: '这一发的实际来源未对应到引擎技能表，不能套用技能理论。', zones: [] };
      }
    }
  }
  const refTrigger = reference && reference.trigger ? reference.trigger : null;
  const dotOwnerZh = { burn: '灼烧', bleed: '流血', poison: '中毒' }[clean(src.name).toLowerCase()] || null;
  const titleName = (refTrigger ? refTrigger.fullName : null)
    || (mapped ? mapped.name : null)
    || (e.is_dot === true ? dotOwnerZh : null)
    || clean(src.name) || clean(e.source_id) || '未记录来源';
  const kindText = e.is_dot === true ? '持续伤害' : (refTrigger ? '触发 · ' + refTrigger.name : '直伤');
  return {
    schema: 'deskrawl-probe/engine-hit/0.1',
    source: 'engine',
    comparison: compareHit({ D: ctx.D, actual: { amount: e.amount, isDot: e.is_dot === true }, reference }),
    actual: {
      eventRef: String(e.seq != null ? e.seq : e.call_id),
      amount: e.amount, amountText: String(e.amount),
      crit: e.crit === true, critText: e.crit === true ? '暴击' : '未暴击',
      isDot: e.is_dot === true, kindText,
      titleName,
      typeText: ELEMENT_LABEL[clean(e.damage_type)] || clean(e.damage_type) || '未知元素',
      sourceName: clean(src.name) || clean(e.source_id) || '未记录来源',
      sourceKind: clean(src.kind) || null,
      skillName: mapped ? mapped.name : null,
      time: e.t == null ? null : e.t,
      timeText: e.t == null ? '—' : Number(e.t).toFixed(2) + 's',
    },
    // 只列真实快照/事件字段；乘区只来自引擎的返回。observedStatuses 是原始观察，reference 才是引擎按还原条件算出的参照。
    evidence: [
      { label: '原始伤害类型', value: e.raw_damage_type == null ? '—' : String(e.raw_damage_type) + ' · ' + (ELEMENT_LABEL[clean(e.damage_type)] || clean(e.damage_type) || '未知') },
      { label: '是否由游戏判定命中', value: e.returned === true ? '是' : e.returned === false ? '否' : '—' },
      { label: '前后实际生命差', value: e.hp_delta == null ? '未读到（目标生命不可读）' : String(e.hp_delta) },
    ],
    observedStatuses,
    reference,
    snapshots: { beforeFound: !!snap, beforeId: e.snapshot_before_id || null, statusCount: observedStatuses.length },
  };
}

/** 供 probe-bridge 使用的纯同步视图；cfgFromMemory 仍由既有 bridge 负责。 */
export function createProbe(sandbox, D, AF, cfgFromMemory) {
  const index = buildSkillIndex(D);
  const Engine = sandbox.window.Engine;
  const consumer = createObservationConsumer(sandbox, D, AF, cfgFromMemory);
  const hitCache = new Map();
  return {
    overview(params) {
      if (!params || !params.memory) throw new Error('概览需要当前活内存快照；尚未读取到构筑');
      const s = cfgFromMemory({ memory: params.memory });
      return makeOverview(s, sandbox, D, AF, params.memory);
    },
    review(params) {
      const p = params || {};
      const explicit = clean(p.archiveDir);
      const root = clean(p.rootDir);
      let dir;
      if (explicit) {
        if (!fs.existsSync(path.join(explicit, 'manifest.json')) || !fs.existsSync(path.join(explicit, 'events.jsonl'))) {
          throw new Error('这份采数目录不存在或缺少 manifest/events：' + explicit);
        }
        dir = explicit;
      } else {
        dir = latestArchive(explicit || root);
      }
      const cacheKey = reviewCacheKey(dir);
      const cached = readReviewCache(dir, cacheKey);
      let res;
      let cacheHit = false;
      if (cached) {
        res = cached.payload;
        cacheHit = true;
      } else {
        res = makeReview(dir, D, index, { Engine, cfgFromMemory, sandbox, D, AF, cache: hitCache });
        writeReviewCache(dir, cacheKey, res);
      }
      const list = scanArchives(root || (explicit ? path.dirname(explicit) : '')) || [];
      const resolved = path.resolve(dir);
      res.archive = Object.assign({}, res.archive, { dir: dir });
      res.archives = list;
      res.archiveIndex = list.findIndex(x => path.resolve(x.dir) === resolved);
      res.reviewCache = { hit: cacheHit, key: cacheKey };
      return res;
    },
    archives(params) {
      const root = clean(params && params.rootDir);
      if (!root) throw new Error('归档列表需要实测归档根目录');
      const list = scanArchives(root);
      if (!list) throw new Error('读不到归档目录：' + root);
      return { schema: 'deskrawl-probe/engine-archives/0.1', source: 'engine', rootDir: path.resolve(root), archives: list };
    },
    hit(params) {
      const dir = clean(params && params.archiveDir);
      const ref = clean(params && params.eventRef);
      if (!dir || !ref) throw new Error('单发详情需要归档目录和事件引用');
      return makeHit(dir, ref, index, { Engine, cfgFromMemory, sandbox, D, cache: hitCache });
    },
    observation(params) {
      const dir = clean(params && params.archiveDir);
      const hitId = clean(params && params.hitId);
      if (!dir || !hitId) throw new Error('引擎观测判定需要归档目录和观测 hit_id');
      return consumer.evaluateArchive(dir, hitId);
    },
  };
}

export const probeInternals = { buildSkillIndex, latestArchive, makeOverview, makeReview, makeHit };
