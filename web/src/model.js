/* Deskrawl Lab Web 2.0 · model.js
 * 方案状态模型：面板字段定义、预设、天赋规则、传奇过滤、场景字段、cfg 组装、存储与导入导出。
 * 这里只描述「用户输入长什么样」，不实现任何伤害公式；数字全部交给 engine/。
 */
(function () {
  'use strict';
  var DL = window.DL, D = window.DESKRAWL_DATA;
  if (!DL || !D) throw new Error('model.js 需要 core.js 与 engine/data.js 先加载');
  var clone = DL.clone;

  var CLASS_KEYS = ['warrior', 'sorcerer', 'hunter', 'monk'];
  var TALENT_CAP = 70;
  var EXCLUSIVE_ROWS = [10, 30, 60];
  var MAX_SKILL_LEVEL = 36;
  var MIN_SKILL_LEVEL = 1;

  /* ============ 面板字段（全属性） ============ */
  var GEAR_GROUPS = [
    { id: 'attack', title: '攻击与武器', icon: 'sword', desc: '武器伤害、平伤、攻速、主属性、暴击与全伤' },
    { id: 'element', title: '元素伤害', icon: 'flame', desc: '六元素各自独立加算，仅技能同元素时计入' },
    { id: 'type', title: '技能类型伤害', icon: 'bolt', desc: '普通 / 强力 / 特殊 三类技能独立乘区' },
    { id: 'vs', title: '对敌条件伤害', icon: 'target', desc: '按敌人类型与状态加算，再以「对敌乘区」相乘' },
    { id: 'resource', title: '法力与冷却', icon: 'clock', desc: '法力池、回复、击杀回蓝、耗蓝减少与冷却缩减' }
  ];

  var GEAR_FIELDS = [
    { path: 'weaponDamage', group: 'attack', label: '武器伤害', hint: '武器白字：单跳伤害基项（与武器速度无关）', step: 1, min: 0, max: 999999 },
    { path: 'flat', group: 'attack', label: '平伤', hint: '附加固定伤害，进基础伤害池', step: 1, min: 0, max: 999999 },
    { path: 'dps', group: 'attack', label: '基础秒伤', hint: '仅在「武器伤害」为 0 时作为兜底基准（通常不改）', step: 1, min: 0, max: 999999 },
    { path: 'speed', group: 'attack', label: '攻速', unit: '次/秒', hint: '武器基础攻速，普攻间隔 = 1 / (攻速 × (1 + 攻速%))', step: 0.01, min: 0.1, max: 5 },
    { path: 'as', group: 'attack', label: '攻速加成', unit: '%', hint: '面板攻速百分比加成', step: 0.1, min: 0, max: 400 },
    { path: 'main', group: 'attack', label: '主属性', hint: '随职业变化：战士=力量、法师=智力、猎人/武僧=敏捷', step: 1, min: 0, max: 200000 },
    { path: 'cc', group: 'attack', label: '暴击率', unit: '%', hint: '面板暴击率（上限 85%）', step: 0.1, min: 0, max: 100 },
    { path: 'cd', group: 'attack', label: '暴击伤害', unit: '%', hint: '暴击伤害加成；期望暴击倍率 = 1 + 暴击率 × 暴伤%', step: 0.1, min: 0, max: 5000 },
    { path: 'all', group: 'attack', label: '全伤', unit: '%', hint: '全伤害加成，与元素伤同池加算', step: 0.1, min: 0, max: 2000 },
    { path: 'dot', group: 'attack', label: '持续伤害', unit: '%', hint: 'DoT 专属加算（仅周期伤害吃到）', step: 0.1, min: 0, max: 2000 },

    { path: 'eleBonus.physical', group: 'element', label: '物理伤害', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'eleBonus.fire', group: 'element', label: '火焰伤害', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'eleBonus.cold', group: 'element', label: '冰霜伤害', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'eleBonus.lightning', group: 'element', label: '闪电伤害', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'eleBonus.poison', group: 'element', label: '毒素伤害', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'eleBonus.arcane', group: 'element', label: '奥术伤害', unit: '%', step: 0.1, min: 0, max: 2000 },

    { path: 'typeBonus.basic', group: 'type', label: '普通攻击伤害', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'typeBonus.strong', group: 'type', label: '强力攻击伤害', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'typeBonus.special', group: 'type', label: '特殊技能伤害', unit: '%', step: 0.1, min: 0, max: 2000 },

    { path: 'vsBonus.elite', group: 'vs', label: '对精英 / Boss', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'vsBonus.vulnerable', group: 'vs', label: '对易伤目标', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'vsBonus.healthy', group: 'vs', label: '对健康目标', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'vsBonus.injured', group: 'vs', label: '对受伤目标', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'vsBonus.slowed', group: 'vs', label: '对减速目标', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'vsBonus.immobilized', group: 'vs', label: '对定身目标', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'vsBonus.bleeding', group: 'vs', label: '对流血目标', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'vsBonus.poisoned', group: 'vs', label: '对中毒目标', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'vsBonus.burning', group: 'vs', label: '对灼烧目标', unit: '%', step: 0.1, min: 0, max: 2000 },
    { path: 'vsBonus.distant', group: 'vs', label: '对远距目标', unit: '%', step: 0.1, min: 0, max: 2000 },

    { path: 'manaMax', group: 'resource', label: '最大法力', hint: '法力池上限（引擎下限 50）', step: 1, min: 50, max: 9999 },
    { path: 'regen', group: 'resource', label: '法力回复', unit: '/秒', hint: '每秒基础回蓝', step: 0.1, min: 0, max: 9999 },
    { path: 'manaOnKill', group: 'resource', label: '击杀回蓝', hint: '击杀敌人时回复的法力（按击杀事件触发）', step: 1, min: 0, max: 9999 },
    { path: 'costRed', group: 'resource', label: '耗蓝减少', unit: '%', hint: '技能耗蓝按百分比降低（上限 85%）', step: 0.1, min: 0, max: 100 },
    { path: 'cdr', group: 'resource', label: '冷却缩减', unit: '%', hint: '特殊技能冷却缩减（上限 80%）', step: 0.1, min: 0, max: 100 }
  ];
  var GEAR_FIELD_BY_PATH = {};
  GEAR_FIELDS.forEach(function (f) { GEAR_FIELD_BY_PATH[f.path] = f; });

  function blankGear() {
    return {
      weaponDamage: 100, flat: 0, dps: 200, speed: 1, as: 0, main: 0, cc: 5, cd: 150, all: 0, dot: 0,
      eleBonus: { physical: 0, fire: 0, cold: 0, lightning: 0, poison: 0, arcane: 0 },
      typeBonus: { basic: 0, strong: 0, special: 0 },
      vsBonus: { elite: 0, vulnerable: 0, healthy: 0, injured: 0, slowed: 0, immobilized: 0, bleeding: 0, poisoned: 0, burning: 0, distant: 0 },
      manaMax: 200, regen: 6, manaOnKill: 0, costRed: 0, cdr: 0
    };
  }

  /* ============ 场景字段 ============ */
  var SCENARIO_FIELDS = [
    { path: 'dist', label: '距离', unit: 'm', min: 0, max: 15, step: 0.5, kind: 'range', hint: '玩家 ↔ 敌人 XZ 距离，驱动技能几何门控（射程 / 半径）' },
    { path: 'enemyCount', label: '敌人数', unit: '个', min: 1, max: 10, step: 1, kind: 'number', hint: '场上敌人数；自身 AoE 技能按命中数结算' },
    { path: 'enemyHp', label: '敌人 HP', min: 1000, max: 100000000000, step: 1000, kind: 'number', hint: '击杀时间与击杀回蓝依赖它；极高值 ≈ 木桩' },
    { path: 'duration', label: '模拟时长', unit: 's', min: 10, max: 120, step: 1, kind: 'number', hint: '周期模拟总时长；含起手 1 秒' },
    { path: 'vulnUptime', label: '易伤覆盖率', unit: '%', min: 0, max: 100, step: 1, kind: 'range', hint: '目标处于易伤的时间占比（+30% 受伤，进入「对敌乘区」）' },
    { path: 'takenMode', label: '对敌模型', kind: 'select', options: [{ value: 'multiplicative', label: '相乘（易伤 × 静态场）' }, { value: 'additive', label: '同池加算（敏感性对照）' }], hint: '默认真源口径为相乘；加算仅用于观察口径敏感性' },
    { path: 'enemyElite', label: '精英 / Boss', kind: 'toggle', hint: '影响「对精英」条件伤与传奇的精英条件' },
    { path: 'enemyArmor', label: '敌人护甲', min: 0, max: 999999, step: 100, kind: 'number', hint: '物理减伤；周期模拟按护甲常数折算' },
    { path: 'enemyMr', label: '敌人魔抗', min: 0, max: 999999, step: 100, kind: 'number', hint: '元素减伤（火冰电毒奥）' },
    { path: 'critDR', label: '暴击伤害减免', unit: '%', min: 0, max: 100, step: 1, kind: 'number', hint: '只削暴伤加成段，白字段不动（真源 1−stat60）' },
    { path: 'healthyUptime', label: '健康覆盖率', unit: '%', min: 0, max: 100, step: 1, kind: 'range', hint: '目标生命 > 阈值的时间占比' },
    { path: 'injuredUptime', label: '受伤覆盖率', unit: '%', min: 0, max: 100, step: 1, kind: 'range', hint: '目标处于受伤状态的时间占比' },
    { path: 'slowedUptime', label: '减速覆盖率', unit: '%', min: 0, max: 100, step: 1, kind: 'range', hint: '目标被减速的时间占比' },
    { path: 'immobilizedUptime', label: '定身覆盖率', unit: '%', min: 0, max: 100, step: 1, kind: 'range', hint: '目标被定身 / 控制的时间占比' }
  ];
  var SCENARIO_FIELD_BY_PATH = {};
  SCENARIO_FIELDS.forEach(function (f) { SCENARIO_FIELD_BY_PATH[f.path] = f; });

  function defaultScenario() {
    return {
      dist: 8, enemyCount: 1, enemyHp: 3000000000, duration: 60, vulnUptime: 45, takenMode: 'multiplicative',
      enemyElite: true, enemyArmor: 0, enemyMr: 0, critDR: 0,
      healthyUptime: 20, injuredUptime: 20, slowedUptime: 0, immobilizedUptime: 0
    };
  }

  /* ============ 配置 A · 70 级燃爆法师（视频2） ============ */
  var CONFIG_A = {
    v: 2,
    name: '配置A · 70级燃爆法师（视频2）',
    cls: 'sorcerer',
    gear: {
      weaponDamage: 473, flat: 108, dps: 200, speed: 0.88, as: 28.7, main: 802, cc: 51.5, cd: 353, all: 80.5, dot: 0,
      eleBonus: { physical: 0, fire: 200, cold: 0, lightning: 157.3, poison: 0, arcane: 0 },
      typeBonus: { basic: 0, strong: 132, special: 0 },
      vsBonus: { elite: 217, vulnerable: 329.1, healthy: 409.7, injured: 429.7, slowed: 0, immobilized: 0, bleeding: 0, poisoned: 0, burning: 0, distant: 0 },
      manaMax: 220, regen: 6, manaOnKill: 37, costRed: 36.5, cdr: 43.5
    },
    skills: { basic: 's_flamelight', strong: 's_storm', special1: 's_nova', special2: 's_aura' },
    skillLevels: { s_flamelight: 10, s_storm: 36, s_nova: 10, s_aura: 10 },
    talents: { detonate: 1, stormmastery: 8, conflag: 8, ignite: 1, searing: 4, momentum: 1, conduit: 6, reservoir: 8, int: 10, manaflow: 5, flameward: 2, stormexec: 10, manaregen: 6 },
    legendaries: ['ancientdivinemace2', 'ancientdivinehelm3', 'runeward', 'LegendaryPants3', 'blooddistiller', 'draught', 'charged', 'AncientDivineRing2', 'prismheart', 'reaperpauldrons', 'stormcaller', 'LegendaryBack3', 'LegendaryMinionGear1'],
    scenario: {
      dist: 8, enemyCount: 1, enemyHp: 3000000000, duration: 60, vulnUptime: 45, takenMode: 'multiplicative',
      enemyElite: true, enemyArmor: 0, enemyMr: 0, critDR: 0,
      healthyUptime: 20, injuredUptime: 20, slowedUptime: 0, immobilizedUptime: 0
    }
  };

  function presetA() { return normalizeState(clone(CONFIG_A)); }

  function blankTemplate(cls) {
    cls = CLASS_KEYS.indexOf(cls) >= 0 ? cls : 'sorcerer';
    var c = D.CLASSES[cls];
    var s = {
      v: 2, name: '空白模板 · ' + c.name, cls: cls, gear: blankGear(),
      skills: {
        basic: c.basics[0] ? c.basics[0].id : '',
        strong: c.strongs[0] ? c.strongs[0].id : '',
        special1: c.specials[0] ? c.specials[0].id : '',
        special2: c.specials[1] ? c.specials[1].id : ''
      },
      skillLevels: {}, talents: {}, legendaries: [], scenario: defaultScenario()
    };
    ['basic', 'strong', 'special1', 'special2'].forEach(function (k) { if (s.skills[k]) s.skillLevels[s.skills[k]] = 10; });
    return s;
  }

  /* ============ 技能 / 职业 ============ */
  function skillPool(cls, slot) {
    var c = D.CLASSES[cls];
    if (!c) return [];
    return slot === 'basic' ? c.basics : slot === 'strong' ? c.strongs : c.specials;
  }
  var SLOT_META = [
    { key: 'basic', type: 'basic', label: '普通攻击', icon: 'sword', hint: '基础技能槽，决定普攻节奏与普攻伤害' },
    { key: 'strong', type: 'strong', label: '强力攻击', icon: 'flame', hint: '主力输出槽，受 GCD、蓝耗与冷却约束' },
    { key: 'special1', type: 'special', label: '特殊技能 1', icon: 'spark', hint: '可空置；特殊技能独立冷却与耗蓝' },
    { key: 'special2', type: 'special', label: '特殊技能 2', icon: 'spark', hint: '可空置；常为增益 / 光环类' }
  ];
  function skillDef(cls, id) {
    if (!id) return null;
    var c = D.CLASSES[cls];
    if (!c) return null;
    var all = c.basics.concat(c.strongs, c.specials);
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }
  function skillName(cls, id) { var s = skillDef(cls, id); return s ? s.name : (id || '空槽'); }
  function skillsOf(state) {
    return SLOT_META.map(function (m) {
      var id = state.skills[m.key] || '';
      return { slot: m.key, type: m.type, label: m.label, icon: m.icon, hint: m.hint, id: id, skill: skillDef(state.cls, id) };
    });
  }
  function switchClass(state, cls) {
    if (CLASS_KEYS.indexOf(cls) < 0 || cls === state.cls) return state;
    var c = D.CLASSES[cls];
    state.cls = cls;
    state.talents = {};
    state.legendaries = [];
    state.skills = {
      basic: c.basics[0] ? c.basics[0].id : '',
      strong: c.strongs[0] ? c.strongs[0].id : '',
      special1: c.specials[0] ? c.specials[0].id : '',
      special2: c.specials[1] ? c.specials[1].id : ''
    };
    state.skillLevels = {};
    ['basic', 'strong', 'special1', 'special2'].forEach(function (k) { if (state.skills[k]) state.skillLevels[state.skills[k]] = 10; });
    state.gear.main = 0;
    state.name = '自定义方案 · ' + c.name;
    return state;
  }

  /* ============ 天赋规则 ============ */
  function talentRows(cls) { return D.CLASSES[cls].talents; }
  function talentIndex(cls) {
    var map = {}, rows = talentRows(cls);
    rows.forEach(function (row, ri) {
      row.items.forEach(function (tal, ii) { map[tal.id] = { tal: tal, row: row, rowIndex: ri, itemIndex: ii, exclusive: EXCLUSIVE_ROWS.indexOf(row.at) >= 0 }; });
    });
    return map;
  }
  function talentPoints(state) {
    var idx = talentIndex(state.cls), total = 0;
    for (var id in state.talents) {
      var d = idx[id]; if (!d) continue;
      var r = Math.floor(Number(state.talents[id]) || 0);
      total += Math.max(0, Math.min(d.tal.max, r));
    }
    return total;
  }
  /* 返回整棵树的实时状态：每项 rank / canAdd / canRemove / block / switchTo */
  function talentStatus(state) {
    var rows = talentRows(state.cls), total = talentPoints(state), out = [];
    var usedByRow = rows.map(function (row) {
      return row.items.reduce(function (n, t) { return n + Math.max(0, Math.min(t.max, Math.floor(Number(state.talents[t.id]) || 0))); }, 0);
    });
    rows.forEach(function (row, ri) {
      var exclusive = EXCLUSIVE_ROWS.indexOf(row.at) >= 0;
      var spent = usedByRow[ri];
      /* 门槛：总点数 ≥ 行门槛，或本行已投入过点数（已解锁的行不会因之后移除而重新上锁，避免死锁） */
      var unlocked = total >= row.at || spent > 0;
      var taken = row.items.filter(function (t) { return (Math.floor(Number(state.talents[t.id]) || 0)) > 0; });
      var items = row.items.map(function (tal) {
        var rank = Math.max(0, Math.min(tal.max, Math.floor(Number(state.talents[tal.id]) || 0)));
        var from = null, block = '';
        if (!unlocked) block = '行门槛：需已投入 ≥ ' + row.at + ' 点（当前 ' + total + '）';
        else if (rank >= tal.max) block = '已点满（' + tal.max + '/' + tal.max + '）';
        else if (exclusive) {
          var other = taken.filter(function (o) { return o.id !== tal.id; })[0];
          if (other) { block = '互斥：本行已选「' + other.name + '」'; from = other.id; }
        }
        if (!block && total >= TALENT_CAP) block = '已达 ' + TALENT_CAP + ' 点上限';
        var canAdd = !block;
        /* 移除：始终允许把已投的点拿回来（不会造成不可恢复的死锁） */
        var canRemove = rank > 0;
        return { tal: tal, rank: rank, exclusive: exclusive, canAdd: canAdd, canRemove: canRemove, block: block, switchFrom: from };
      });
      out.push({ at: row.at, exclusive: exclusive, locked: !unlocked, unlocked: unlocked, spent: spent, taken: taken.length, items: items });
    });
    return { total: total, cap: TALENT_CAP, remaining: Math.max(0, TALENT_CAP - total), rows: out, exclusiveRows: EXCLUSIVE_ROWS.slice() };
  }
  function talentAdd(state, id) {
    var st = talentStatus(state), hit = null;
    st.rows.forEach(function (r) { r.items.forEach(function (it) { if (it.tal.id === id) hit = it; }); });
    if (!hit) return { ok: false, reason: '未知天赋节点' };
    if (!hit.canAdd) return { ok: false, reason: hit.block, switchFrom: hit.switchFrom };
    state.talents[id] = hit.rank + 1;
    return { ok: true, rank: hit.rank + 1 };
  }
  function talentSwitch(state, id) {
    var idx = talentIndex(state.cls), d = idx[id];
    if (!d || !d.exclusive) return { ok: false, reason: '不是专精行节点' };
    var total = talentPoints(state) - (Math.floor(Number(state.talents[id]) || 0));
    d.row.items.forEach(function (t) { if (t.id !== id && state.talents[t.id]) { total -= Math.floor(Number(state.talents[t.id]) || 0); delete state.talents[t.id]; } });
    if (total >= TALENT_CAP) return { ok: false, reason: '已达 ' + TALENT_CAP + ' 点上限' };
    state.talents[id] = 1;
    return { ok: true, rank: 1 };
  }
  function talentRemove(state, id) {
    var idx = talentIndex(state.cls);
    if (!idx[id]) return { ok: false, reason: '未知天赋节点' };
    var cur = Math.floor(Number(state.talents[id]) || 0);
    if (cur <= 0) return { ok: false, reason: '尚未投入' };
    if (cur === 1) delete state.talents[id]; else state.talents[id] = cur - 1;
    return { ok: true, rank: cur - 1 };
  }
  function talentClear(state) { state.talents = {}; return { ok: true }; }
  function talentTaken(state) {
    var idx = talentIndex(state.cls), out = [];
    talentRows(state.cls).forEach(function (row) {
      row.items.forEach(function (tal) {
        var r = Math.floor(Number(state.talents[tal.id]) || 0);
        if (r > 0) out.push({ id: tal.id, name: tal.name, rank: r, max: tal.max, at: row.at, text: tal.text });
      });
    });
    return out;
  }
  /* 当前方案能否被引擎接受的最低条件（用于空态/错误提示） */
  function validateState(state) {
    var errs = [];
    if (CLASS_KEYS.indexOf(state.cls) < 0) errs.push('未知职业');
    if (state.skills.basic && !skillDef(state.cls, state.skills.basic)) errs.push('普通攻击槽技能无效');
    if (state.skills.strong && !skillDef(state.cls, state.skills.strong)) errs.push('强力攻击槽技能无效');
    if (state.skills.special1 && !skillDef(state.cls, state.skills.special1)) errs.push('特殊技能 1 无效');
    if (state.skills.special2 && !skillDef(state.cls, state.skills.special2)) errs.push('特殊技能 2 无效');
    var pts = talentPoints(state);
    if (pts > TALENT_CAP) errs.push('天赋点数超出上限：' + pts + ' > ' + TALENT_CAP);
    return errs;
  }

  /* ============ 传奇 ============ */
  var LEG_SLOT_ORDER = ['武器', '头盔', '肩甲', '胸甲', '手套', '腰带', '护腿', '靴子', '项链', '戒指', '披风', '仆从装备'];
  function legendariesFor(cls) {
    return D.LEGENDARIES.filter(function (l) { return !l.cls || !l.cls.length || l.cls.indexOf(cls) >= 0; }).slice().sort(function (a, b) {
      var sa = LEG_SLOT_ORDER.indexOf(a.slot), sb = LEG_SLOT_ORDER.indexOf(b.slot);
      if (sa !== sb) return sa - sb;
      if ((a.lvl || 0) !== (b.lvl || 0)) return (a.lvl || 0) - (b.lvl || 0);
      return String(a.name).localeCompare(String(b.name), 'zh');
    });
  }
  function legendaryById(id) {
    for (var i = 0; i < D.LEGENDARIES.length; i++) if (D.LEGENDARIES[i].id === id) return D.LEGENDARIES[i];
    return null;
  }
  function toggleLegendary(state, id, on) {
    var i = state.legendaries.indexOf(id);
    if (on === undefined) on = i < 0;
    if (on && i < 0) state.legendaries.push(id);
    else if (!on && i >= 0) state.legendaries.splice(i, 1);
    return on;
  }
  var CONF_META = {
    modeled: { label: '已建模', cls: 'ok', title: '效果已折算进引擎模拟' },
    official: { label: '官方口径', cls: 'accent', title: '按官方描述口径折算，未做逐帧实测' },
    none: { label: '未建模', cls: 'muted', title: '引擎未建模该效果，仅展示文案' },
    mechanism: { label: '机制', cls: 'warn', title: '机制型效果：依赖触发条件，未折算进 DPS' }
  };
  function confMeta(conf) { return CONF_META[conf] || { label: String(conf || '未知'), cls: 'muted', title: '' }; }
  function legendCounts(state) {
    var list = legendariesFor(state.cls), by = {}, total = list.length;
    list.forEach(function (l) { var m = confMeta(l.conf); by[m.label] = (by[m.label] || 0) + 1; });
    return { total: total, by: by, picked: state.legendaries.length };
  }

  /* ============ gear / scenario 读写 ============ */
  function numOr(v, dft) { var n = Number(v); return Number.isFinite(n) ? n : dft; }
  function readPath(obj, path) {
    return String(path).split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }
  function writePath(obj, path, val) {
    var ks = String(path).split('.'), cur = obj;
    for (var i = 0; i < ks.length - 1; i++) { if (cur[ks[i]] == null || typeof cur[ks[i]] !== 'object') cur[ks[i]] = {}; cur = cur[ks[i]]; }
    cur[ks[ks.length - 1]] = val;
  }
  function getGearValue(state, path) {
    var f = GEAR_FIELD_BY_PATH[path], v = readPath(state.gear, path);
    return f && f.unit === '%' ? v : v;
  }
  function setGearValue(state, path, raw) {
    var f = GEAR_FIELD_BY_PATH[path]; if (!f) return false;
    var n = Number(raw);
    if (!Number.isFinite(n)) return false;
    n = Math.min(f.max, Math.max(f.min, n));
    if (f.step >= 1) n = Math.round(n);
    writePath(state.gear, path, n);
    return true;
  }
  function getScenarioValue(state, path) { return readPath(state.scenario, path); }
  function setScenarioValue(state, path, raw) {
    var f = SCENARIO_FIELD_BY_PATH[path]; if (!f) return false;
    if (f.kind === 'toggle') { writePath(state.scenario, path, !!raw); return true; }
    if (f.kind === 'select') { if (f.options.some(function (o) { return o.value === raw; })) writePath(state.scenario, path, raw); return true; }
    var n = Number(raw);
    if (!Number.isFinite(n)) return false;
    n = Math.min(f.max, Math.max(f.min, n));
    if (f.step >= 1) n = Math.round(n);
    writePath(state.scenario, path, n);
    return true;
  }

  /* ============ buildCfg：状态 → engine.simulate cfg ============ */
  function buildCfg(state) {
    var sc = state.scenario || {};
    var cfg = {
      classKey: state.cls,
      gear: clone(state.gear),
      skills: { basic: state.skills.basic || '', strong: state.skills.strong || '', special1: state.skills.special1 || '', special2: state.skills.special2 || '' },
      skillLevels: clone(state.skillLevels || {}),
      talents: clone(state.talents || {}),
      legendaries: clone(state.legendaries || []),
      enemy: {
        hp: numOr(sc.enemyHp, 3e9),
        armor: numOr(sc.enemyArmor, 0),
        mr: numOr(sc.enemyMr, 0),
        count: Math.max(1, Math.round(numOr(sc.enemyCount, 1))),
        elite: !!sc.enemyElite,
        distant: 0,
        healthyUptime: numOr(sc.healthyUptime, 20) / 100,
        injuredUptime: numOr(sc.injuredUptime, 20) / 100,
        slowedUptime: numOr(sc.slowedUptime, 0) / 100,
        immobilizedUptime: numOr(sc.immobilizedUptime, 0) / 100,
        critDR: numOr(sc.critDR, 0) / 100
      },
      vulnUptime: numOr(sc.vulnUptime, 45) / 100,
      takenMode: sc.takenMode === 'additive' ? 'additive' : 'multiplicative',
      duration: Math.max(10, Math.round(numOr(sc.duration, 60))),
      sim: { dist: Math.max(0, numOr(sc.dist, 8)), enemySize: 0.5, playerSize: 0.5 }
    };
    return cfg;
  }

  /* 场景摘要文案 */
  function scenarioTags(state) {
    var s = state.scenario, out = [];
    out.push(fmtDist(s.dist) + ' · ' + (s.enemyCount || 1) + ' 敌 · ' + fmtHp(s.enemyHp));
    out.push((s.enemyElite ? '精英' : '普通') + ' · 易伤 ' + Math.round(s.vulnUptime) + '%');
    return out;
  }
  function fmtDist(d) { var n = Number(d); return (Math.abs(n - Math.round(n)) < 0.05 ? Math.round(n) : n.toFixed(1)) + 'm'; }
  function fmtHp(hp) {
    hp = Number(hp) || 0;
    if (hp >= 1e8) return (hp / 1e8).toFixed(hp >= 1e9 ? 0 : 1) + '亿';
    if (hp >= 1e4) return (hp / 1e4).toFixed(hp >= 1e6 ? 0 : 1) + '万';
    return String(Math.round(hp));
  }

  /* ============ 差异清单（取舍台 A/B 说明） ============ */
  function diffStates(a, b) {
    var out = [];
    if (a.cls !== b.cls) out.push({ kind: 'class', text: '职业：' + D.CLASSES[a.cls].name + ' → ' + D.CLASSES[b.cls].name });
    GEAR_FIELDS.forEach(function (f) {
      var va = readPath(a.gear, f.path), vb = readPath(b.gear, f.path);
      if ((Number(va) || 0) !== (Number(vb) || 0)) out.push({ kind: 'gear', text: f.label + '：' + va + (f.unit || '') + ' → ' + vb + (f.unit || ''), path: f.path });
    });
    SLOT_META.forEach(function (m) {
      var ia = a.skills[m.key] || '', ib = b.skills[m.key] || '';
      if (ia !== ib) out.push({ kind: 'skill', text: m.label + '：' + skillName(a.cls, ia) + ' → ' + skillName(b.cls, ib), slot: m.key });
    });
    var lvIds = {};
    Object.keys(a.skillLevels || {}).forEach(function (k) { lvIds[k] = 1; });
    Object.keys(b.skillLevels || {}).forEach(function (k) { lvIds[k] = 1; });
    Object.keys(lvIds).forEach(function (id) {
      var la = (a.skillLevels || {})[id], lb = (b.skillLevels || {})[id];
      if (la != null && lb != null && la !== lb) out.push({ kind: 'level', text: skillName(b.cls, id) + ' 等级：Lv' + la + ' → Lv' + lb });
      else if (la != null && lb == null) out.push({ kind: 'level', text: skillName(a.cls, id) + ' 等级：Lv' + la + ' → 已移除' });
      else if (la == null && lb != null) out.push({ kind: 'level', text: skillName(b.cls, id) + ' 等级：未配置 → Lv' + lb });
    });
    var talIds = {}; talentRows(a.cls).forEach(function (r) { r.items.forEach(function (t) { talIds[t.id] = t; }); });
    Object.keys(b.talents || {}).forEach(function (id) { if (!talIds[id]) { var d = talentIndex(b.cls)[id]; if (d) talIds[id] = d.tal; } });
    Object.keys(talIds).forEach(function (id) {
      var ra = Math.floor(Number((a.talents || {})[id]) || 0), rb = Math.floor(Number((b.talents || {})[id]) || 0);
      if (ra !== rb) out.push({ kind: 'talent', text: '天赋「' + talIds[id].name + '」：' + ra + ' → ' + rb + ' 点', talent: id });
    });
    var ids = {}; (a.legendaries || []).forEach(function (id) { ids[id] = 1; }); (b.legendaries || []).forEach(function (id) { ids[id] = 1; });
    Object.keys(ids).forEach(function (id) {
      var onA = a.legendaries.indexOf(id) >= 0, onB = b.legendaries.indexOf(id) >= 0, l = legendaryById(id);
      if (onA && !onB) out.push({ kind: 'legend', text: '卸下传奇「' + (l ? l.name : id) + '」', legend: id });
      if (!onA && onB) out.push({ kind: 'legend', text: '装上传奇「' + (l ? l.name : id) + '」', legend: id });
    });
    SCENARIO_FIELDS.forEach(function (f) {
      var va = readPath(a.scenario, f.path), vb = readPath(b.scenario, f.path);
      if (String(va) !== String(vb)) out.push({ kind: 'scenario', text: '场景「' + f.label + '」：' + formatScenarioValue(f, va) + ' → ' + formatScenarioValue(f, vb), path: f.path });
    });
    return out;
  }
  function formatScenarioValue(f, v) {
    if (f.kind === 'toggle') return v ? '开' : '关';
    if (f.kind === 'select') { var o = f.options.filter(function (x) { return x.value === v; })[0]; return o ? o.label : String(v); }
    if (f.path === 'enemyHp') return fmtHp(v);
    return String(v) + (f.unit || '');
  }

  /* ============ 校验与归一化 ============ */
  function normalizeState(raw) {
    if (!raw || typeof raw !== 'object') return blankTemplate('sorcerer');
    var cls = CLASS_KEYS.indexOf(raw.cls) >= 0 ? raw.cls : 'sorcerer';
    var out = blankTemplate(cls);
    out.v = 2;
    if (typeof raw.name === 'string' && raw.name.trim()) out.name = raw.name.trim().slice(0, 80);
    /* gear */
    GEAR_FIELDS.forEach(function (f) {
      var v = readPath(raw.gear || {}, f.path);
      if (DL.isNum(v)) writePath(out.gear, f.path, Math.min(f.max, Math.max(f.min, f.step >= 1 ? Math.round(Number(v)) : Number(v))));
    });
    /* skills */
    var c = D.CLASSES[cls];
    ['basic', 'strong', 'special1', 'special2'].forEach(function (k, i) {
      var pool = i === 0 ? c.basics : i === 1 ? c.strongs : c.specials;
      var v = raw.skills && raw.skills[k];
      if (typeof v === 'string' && v === '') out.skills[k] = '';
      else if (typeof v === 'string' && pool.some(function (s) { return s.id === v; })) out.skills[k] = v;
    });
    /* skill levels */
    out.skillLevels = {};
    ['basic', 'strong', 'special1', 'special2'].forEach(function (k) {
      var id = out.skills[k]; if (!id) return;
      var lv = raw.skillLevels && DL.isNum(raw.skillLevels[id]) ? Math.round(Number(raw.skillLevels[id])) : 10;
      out.skillLevels[id] = Math.min(MAX_SKILL_LEVEL, Math.max(MIN_SKILL_LEVEL, lv));
    });
    /* talents */
    out.talents = {};
    var idx = talentIndex(cls);
    talentRows(cls).forEach(function (row) {
      var exclusiveRank = 0;
      row.items.forEach(function (tal) {
        var r = Math.floor(Number(raw.talents && raw.talents[tal.id]) || 0);
        if (r <= 0) return;
        r = Math.min(tal.max, r);
        if (EXCLUSIVE_ROWS.indexOf(row.at) >= 0) {
          if (exclusiveRank > 0) return;
          exclusiveRank = r;
        }
        out.talents[tal.id] = r;
      });
    });
    /* legendaries */
    var valid = {}; legendariesFor(cls).forEach(function (l) { valid[l.id] = 1; });
    out.legendaries = [];
    if (Array.isArray(raw.legendaries)) raw.legendaries.forEach(function (id) {
      if (typeof id === 'string' && valid[id] && out.legendaries.indexOf(id) < 0) out.legendaries.push(id);
    });
    /* scenario */
    out.scenario = defaultScenario();
    SCENARIO_FIELDS.forEach(function (f) {
      var v = readPath(raw.scenario || {}, f.path);
      if (f.kind === 'toggle') out.scenario[f.path] = v === undefined ? out.scenario[f.path] : !!v;
      else if (f.kind === 'select') { if (f.options.some(function (o) { return o.value === v; })) out.scenario[f.path] = v; }
      else if (DL.isNum(v)) {
        var n = Math.min(f.max, Math.max(f.min, Number(v)));
        if (f.step >= 1) n = Math.round(n);
        out.scenario[f.path] = n;
      }
    });
    return out;
  }

  /* ============ 存储：当前方案 + 方案库 ============ */
  var STORE_CURRENT = 'current';
  var STORE_SAVES = 'saves';
  function saveCurrent(state) { return DL.store.set(STORE_CURRENT, state); }
  function loadCurrent() {
    var raw = DL.store.get(STORE_CURRENT, null);
    return raw ? normalizeState(raw) : null;
  }
  function listPlans() {
    var arr = DL.store.get(STORE_SAVES, []);
    return Array.isArray(arr) ? arr : [];
  }
  function savePlan(state) {
    var arr = listPlans();
    var rec = { id: 'p-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4).toString(36), name: state.name || '未命名方案', savedAt: new Date().toISOString(), state: clone(state) };
    arr.unshift(rec);
    if (arr.length > 40) arr.length = 40;
    DL.store.set(STORE_SAVES, arr);
    return rec;
  }
  function overwritePlan(id, state) {
    var arr = listPlans(), hit = false;
    arr.forEach(function (r) { if (r.id === id) { r.state = clone(state); r.name = state.name || r.name; r.savedAt = new Date().toISOString(); hit = true; } });
    if (hit) DL.store.set(STORE_SAVES, arr);
    return hit;
  }
  function deletePlan(id) {
    var arr = listPlans().filter(function (r) { return r.id !== id; });
    DL.store.set(STORE_SAVES, arr);
  }
  function exportPayload(state) {
    return JSON.stringify({ format: 'deskrawl-lab-plan', version: DL.VERSION, exportedAt: new Date().toISOString(), state: state }, null, 2);
  }
  function importPayload(text) {
    var data;
    try { data = JSON.parse(String(text || '')); } catch (e) { return { ok: false, error: '不是合法的 JSON 文件：' + e.message }; }
    var raw = data && data.format === 'deskrawl-lab-plan' && data.state ? data.state : data;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'JSON 内容不是方案对象' };
    if (!raw.cls || CLASS_KEYS.indexOf(raw.cls) < 0) return { ok: false, error: '缺少合法职业字段（cls 应为 warrior / sorcerer / hunter / monk）' };
    if (!raw.gear || typeof raw.gear !== 'object') return { ok: false, error: '缺少面板字段（gear）' };
    return { ok: true, state: normalizeState(raw) };
  }

  /* ============ 对外 ============ */
  DL.model = {
    CLASS_KEYS: CLASS_KEYS,
    TALENT_CAP: TALENT_CAP,
    EXCLUSIVE_ROWS: EXCLUSIVE_ROWS,
    MAX_SKILL_LEVEL: MAX_SKILL_LEVEL,
    MIN_SKILL_LEVEL: MIN_SKILL_LEVEL,
    GEAR_GROUPS: GEAR_GROUPS,
    GEAR_FIELDS: GEAR_FIELDS,
    GEAR_FIELD_BY_PATH: GEAR_FIELD_BY_PATH,
    SCENARIO_FIELDS: SCENARIO_FIELDS,
    SCENARIO_FIELD_BY_PATH: SCENARIO_FIELD_BY_PATH,
    SLOT_META: SLOT_META,
    LEG_SLOT_ORDER: LEG_SLOT_ORDER,
    CONFIG_A: CONFIG_A,
    presetA: presetA,
    blankTemplate: blankTemplate,
    defaultScenario: defaultScenario,
    normalizeState: normalizeState,
    validateState: validateState,
    buildCfg: buildCfg,
    skillPool: skillPool,
    skillDef: skillDef,
    skillName: skillName,
    skillsOf: skillsOf,
    switchClass: switchClass,
    talentRows: talentRows,
    talentIndex: talentIndex,
    talentPoints: talentPoints,
    talentStatus: talentStatus,
    talentAdd: talentAdd,
    talentSwitch: talentSwitch,
    talentRemove: talentRemove,
    talentClear: talentClear,
    talentTaken: talentTaken,
    legendariesFor: legendariesFor,
    legendaryById: legendaryById,
    toggleLegendary: toggleLegendary,
    confMeta: confMeta,
    legendCounts: legendCounts,
    getGearValue: getGearValue,
    setGearValue: setGearValue,
    getScenarioValue: getScenarioValue,
    setScenarioValue: setScenarioValue,
    scenarioTags: scenarioTags,
    fmtDist: fmtDist,
    fmtHp: fmtHp,
    diffStates: diffStates,
    saveCurrent: saveCurrent,
    loadCurrent: loadCurrent,
    listPlans: listPlans,
    savePlan: savePlan,
    overwritePlan: overwritePlan,
    deletePlan: deletePlan,
    exportPayload: exportPayload,
    importPayload: importPayload
  };
})();
