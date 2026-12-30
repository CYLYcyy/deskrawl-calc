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

const ELEMENT_LABEL = {
  physical: '物理', fire: '火焰', cold: '冰霜', lightning: '雷电', poison: '毒素', arcane: '奥术'
};
const RARITY_LABEL = { common: '普通', uncommon: '优秀', rare: '稀有', epic: '史诗', legendary: '传奇', ancient: '远古', divine: '神圣', unique: '独特' };
const GROUP_LABEL = { basic: '基础', strong: '强攻', special: '特殊' };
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

/** 技能目录完全来自引擎 D.CLASSES 的顺序；只作来源名定位。 */
function buildSkillIndex(D) {
  const byRuntime = new Map();
  const order = new Map();
  let pos = 0;
  for (const classKey of Object.keys(D.CLASSES || {})) {
    const cls = D.CLASSES[classKey];
    const prefix = PREFIX[classKey] || classKey;
    for (const [group, field] of [['basic', 'basics'], ['strong', 'strongs'], ['special', 'specials']]) {
      const list = asArray(cls && cls[field]);
      list.forEach((sk, i) => {
        const runtime = prefix + ({ basic: 'BasicAttack', strong: 'StrongAttack', special: 'SpecialAttack' }[group]) + (i + 1);
        byRuntime.set(runtime.toLowerCase(), { classKey, skillId: sk.id, name: clean(sk.name) || sk.id, group, groupLabel: GROUP_LABEL[group] });
        order.set(classKey + ':' + sk.id, pos++);
      });
    }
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

function makeOverview(s, sandbox, D, AF) {
  const cls = classInfo(D, s.classKey, s.hero);
  const equipped = asArray(s.equipped).filter(e => e && clean(e.name));
  const ilvls = equipped.map(e => Number(e.ilvl)).filter(v => Number.isFinite(v) && v > 0);
  let equipment;
  if (!equipped.length) equipment = { id: 'equipment', label: '装备', value: '未读到', detail: '当前构筑快照没有装备条目' };
  else if (ilvls.length !== equipped.length) equipment = { id: 'equipment', label: '装备', value: '装分未完整读取', detail: '已读到 ' + equipped.length + ' 件，其中 ' + ilvls.length + ' 件带装分' };
  else {
    const mean = ilvls.reduce((a, b) => a + b, 0) / ilvls.length;
    // 活内存的 rarityName 可能是旧桥的数字 ordinal；极简概览只报装分与件数，不显示坏标签。
    equipment = { id: 'equipment', label: '装备', value: '平均装分 ' + ceilInt(mean), detail: equipped.length + ' 件' };
  }

  const names = runeNameMap(sandbox);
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
    const isEntries = runes.every(r => r && typeof r === 'object');
    const firstNames = runes.slice(0, 2).map(r => typeof r === 'string' ? (names.get(r) || r) : (names.get(String(r && r.id)) || clean(r && r.name) || clean(r && r.id))).filter(Boolean);
    runeCard = { id: 'runes', label: '符文', value: runes.length + ' 个' + (levelText ? ' · ' + levelText : ''), detail: isEntries && firstNames.length ? firstNames.join('、') + (runes.length > firstNames.length ? ' …' : '') : '' };
  }

  let minionCard;
  const minions = asArray(s.minions || (s.live && s.live.minions));
  if (minions.length) {
    const text = minions.slice(0, 3).map(m => clean(m && (m.name || m.displayName || m.id)) + (m && m.level != null ? ' Lv' + m.level : '')).filter(Boolean);
    minionCard = { id: 'minions', label: '仆从', value: text.join('、') || '已读到', detail: '' };
  } else {
    minionCard = { id: 'minions', label: '仆从', value: '未读取', detail: '当前采集数据没有仆从信息' };
  }

  let talents = asArray(s.talentList).filter(t => t && Number(t.points) > 0);
  let talentCard;
  if (talents.length) {
    const shown = talents.slice(0, 3).map(t => clean(t.label || t.name) + ' ' + Number(t.points) + ' 点').filter(Boolean);
    talentCard = { id: 'talents', label: '天赋', value: talents.length + ' 项', detail: shown.join('、') + (talents.length > shown.length ? ' …' : '') };
  } else if (s.talentList) talentCard = { id: 'talents', label: '天赋', value: '未加点', detail: '当前引擎读到的天赋点数均为 0' };
  else talentCard = { id: 'talents', label: '天赋', value: '未读取', detail: '当前数据没有天赋列表' };

  const warnings = asArray(s.warnings).map(clean).filter(Boolean);
  return {
    schema: 'deskrawl-probe/engine-overview/0.1',
    source: 'engine',
    title: '当前构筑',
    character: cls,
    cards: [equipment, runeCard, minionCard, talentCard],
    notices: warnings,
    missing: minions.length ? [] : ['仆从数据未包含在当前采集快照中'],
  };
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

function makeReview(dir, D, index) {
  const a = loadArchive(dir);
  const m = a.manifest || {};
  const sources = (m.dictionaries && m.dictionaries.sources) || {};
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
        group = { key, label: rawName, groupLabel: kind === 'status' ? '状态来源' : kind === 'ability' ? '未收录技能' : '其他来源', skillId: null, kind: kind || 'unknown', sourceType: runtime || kind || 'unknown', events: [] };
        otherGroups.set(key, group);
      }
      store = otherGroups;
    }
    group.events.push({
      eventRef: String(e.seq != null ? e.seq : e.call_id),
      amount: e.amount,
      amountText: String(e.amount),
      crit: e.crit === true,
      critText: e.crit === true ? '暴击' : '未暴击',
      isDot: e.is_dot === true,
      kindText: e.is_dot === true ? '持续伤害' : '直伤',
      damageType: clean(e.damage_type) || null,
      typeText: ELEMENT_LABEL[clean(e.damage_type)] || clean(e.damage_type) || '未知元素',
      rawType: e.raw_damage_type,
      returned: e.returned,
    });
  }
  const skillSort = k => { const v = index.order.get(k); return v == null ? 1e9 : v; };
  const skills = [...skillGroups.values()].sort((a, b) => skillSort(a.key) - skillSort(b.key));
  const others = [...otherGroups.values()].sort((a, b) => (a.kind === b.kind ? a.label.localeCompare(b.label, 'zh-CN') : a.kind === 'ability' ? -1 : 1));
  const groups = skills.concat(others).map(g => ({ ...g, count: g.events.length }));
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

function formatEngineNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return n.toLocaleString('en-US', { maximumFractionDigits: Number.isInteger(n) ? 0 : 4 });
}

/** 调用既有引擎；只把返回结果整理成界面行，不在这里补算任何乘区。 */
function makeEngineReference(Engine, cfg, mapped, e) {
  if (!Engine || typeof Engine.singleShot !== 'function') {
    return { available: false, reason: '引擎没有提供单发计算入口。', zones: [] };
  }
  let result;
  try {
    // 本发明确记录了是否暴击，直接用引擎自己的“这一发暴击/未暴击”分支。
    result = Engine.singleShot(cfg, mapped.skillId, { critHit: e.crit === true ? 1 : 0 });
  } catch (err) {
    return { available: false, reason: '引擎无法计算这一发：' + clean(err && err.message || err), zones: [] };
  }
  const hz = result && result.hz;
  const parts = asArray(hz && hz.parts);
  if (!hz || !parts.length) {
    return { available: false, reason: '引擎这次没有返回直接伤害的乘区。', zones: [] };
  }
  const partsWithZones = parts.map((part, i) => ({ part, i }));
  const matching = partsWithZones.filter(x => clean(x.part.ele).toLowerCase() === clean(e.damage_type).toLowerCase());
  const basis = [
    '引擎按归档构筑和引擎默认假设给出的单发参照：仅暴击分支取自本发记录，其余动态条件未按本发还原。',
    '归档只能记录部分状态存在和层数，不能确定引擎所需的全部条件，因此这里不生成实测比值、也不判断是否吻合。',
  ].join('\n');
  const zoneRows = chosen => chosen.flatMap(({ part, i }, _j, arr) => {
    const owner = arr.length > 1 ? '第 ' + (i + 1) + ' 段' + (ELEMENT_LABEL[clean(part.ele)] || clean(part.ele)) + ' · ' : '';
    return asArray(part.zones).map(z => ({
      name: owner + (clean(z.name) || clean(z.id) || '乘区'),
      value: z.mult == null ? '' : '×' + formatEngineNumber(z.mult),
      note: clean(z.note),
    }));
  });
  if (matching.length === 1) {
    const chosen = matching[0];
    const engineValue = Number(chosen.part.value);
    return {
      available: true,
      reason: basis,
      value: formatEngineNumber(engineValue),
      zones: zoneRows([chosen]),
      engineValue: Number.isFinite(engineValue) ? engineValue : null,
      parts: 1,
    };
  }
  // 同元素多段或元素没有对上：显示引擎整发全部分段，但不把整发值当这一条实测的除数。
  return {
    available: true,
    reason: basis + '\n引擎整发有 ' + parts.length + ' 个分段，本发无法唯一对应到其中一段；此处只展示引擎全部分段。',
    value: formatEngineNumber(hz.total) + '（引擎整发）',
    zones: zoneRows(partsWithZones),
    engineValue: Number.isFinite(Number(hz.total)) ? Number(hz.total) : null,
    parts: parts.length,
  };
}

function makeHit(dir, eventRef, index, context) {
  const a = loadArchive(dir);
  const m = a.manifest || {};
  const e = a.events.find(row => row && row.kind === 'damage' && String(row.seq != null ? row.seq : row.call_id) === String(eventRef));
  if (!e) throw new Error('归档里找不到这一发伤害：' + eventRef);
  const sources = (m.dictionaries && m.dictionaries.sources) || {};
  const src = sources[clean(e.source_id)] || {};
  const mapped = clean(src.kind) === 'ability' ? runtimeSkill(index, src.name) : null;
  const snap = e.snapshot_before_id ? a.snapshots.find(s => s && s.snapshot_id === e.snapshot_before_id) : null;
  const ownerLabel = { active_player: '玩家', target: '目标', attacker: '攻击者' };
  const observedStatuses = [];
  if (snap) {
    for (const r of asArray(snap.readings)) {
      const owner = ownerLabel[clean(r && r.role)] || clean(r && r.role) || '角色';
      for (const st of asArray(r && r.statuses)) {
        if (!st) continue;
        observedStatuses.push({
          owner, ownerRole: clean(r.role) || null,
          name: clean(st.name) || clean(st.definition_runtime_type) || '未命名状态',
          stacks: st.stacks == null ? null : st.stacks,
          stacksText: st.stacks == null ? '' : String(st.stacks) + ' 层',
          appliedBy: st.applied_by_actor_id || null,
          instanceId: st.instance_id || null,
        });
      }
    }
  }
  let cfg = null;
  let cfgError = '';
  if (mapped && e.is_dot !== true && context && context.Engine) {
    try {
      cfg = context.cfgFromMemory({ memory: m.build });
      if (!cfg) throw new Error('引擎没有返回构筑');
    } catch (err) {
      cfgError = clean(err && err.message || err);
    }
  }
  let reference = null;
  if (mapped && e.is_dot !== true) {
    if (cfgError) reference = { available: false, reason: '引擎无法读取这份归档的构筑：' + cfgError, zones: [] };
    else if (!cfg) reference = { available: false, reason: '这份归档没有可供引擎重算的构筑快照。', zones: [] };
    else reference = makeEngineReference(context.Engine, cfg, mapped, e);
  } else {
    reference = { available: false, reason: e.is_dot === true ? '这一发是持续伤害跳数，不能套用直伤单发理论值。' : '这一发的实际来源未对应到引擎技能表，不能套用技能理论。', zones: [] };
  }
  return {
    schema: 'deskrawl-probe/engine-hit/0.1',
    source: 'engine',
    actual: {
      eventRef: String(e.seq != null ? e.seq : e.call_id),
      amount: e.amount, amountText: String(e.amount),
      crit: e.crit === true, critText: e.crit === true ? '暴击' : '未暴击',
      isDot: e.is_dot === true, kindText: e.is_dot === true ? '持续伤害' : '直伤',
      typeText: ELEMENT_LABEL[clean(e.damage_type)] || clean(e.damage_type) || '未知元素',
      sourceName: clean(src.name) || clean(e.source_id) || '未记录来源',
      sourceKind: clean(src.kind) || null,
      skillName: mapped ? mapped.name : null,
      time: e.t == null ? null : e.t,
      timeText: e.t == null ? '—' : Number(e.t).toFixed(2) + 's',
    },
    // 只列真实快照/事件字段；乘区只来自引擎的返回。状态列是原始观察，不是引擎确认的生效明细。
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
  return {
    overview(params) {
      if (!params || !params.memory) throw new Error('概览需要当前活内存快照；尚未读取到构筑');
      const s = cfgFromMemory({ memory: params.memory });
      return makeOverview(s, sandbox, D, AF);
    },
    review(params) {
      const dir = latestArchive(params && (params.archiveDir || params.rootDir));
      return makeReview(dir, D, index);
    },
    hit(params) {
      const dir = clean(params && params.archiveDir);
      const ref = clean(params && params.eventRef);
      if (!dir || !ref) throw new Error('单发详情需要归档目录和事件引用');
      return makeHit(dir, ref, index, { Engine, cfgFromMemory });
    },
  };
}

export const probeInternals = { buildSkillIndex, latestArchive, makeOverview, makeReview, makeHit };
