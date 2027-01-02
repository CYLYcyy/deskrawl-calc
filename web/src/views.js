/* Deskrawl Lab Web 2.0 · views.js
 * 前端界面入口的渲染与交互：方案中心 / 诊断台 / 取舍台 / 配点台 / 最优台 / 验算台。
 * 玩家能力模型（评估 / 求优 / 验算 + 四端接入）见仓库根 README.md。
 * 纯字符串拼装 + 由 app.js 做事件委托与局部 patch；所有数字只来自 Engine。
 */
(function () {
  'use strict';
  var DL = window.DL, D = window.DESKRAWL_DATA, M = DL.model, ui = DL.ui, App = DL.App, E = window.Engine;
  if (!DL || !D || !M || !ui || !App) throw new Error('views.js 需要 core/model/calc/ui 先加载');
  var esc = DL.esc, icon = DL.icon;

  var PALETTE = ['#D6E7B4', '#5FE3F5', '#93A87A', '#FF6B8A', '#E8C16A', '#B39DEE', '#7FD6C0', '#F09A6A'];
  var BUFF_NAMES = { arcane_momentum: '奥术动能（天赋）' };
  var AVG_LABELS = { cc: '平均暴击率加成', cd: '平均暴击伤害加成', basicDmg: '平均基础攻击伤害加成', as: '平均攻速加成', all: '平均全伤加成' };
  var TRIGGER_KIND = { talent: '天赋', skill: '技能', legendary: '传奇', status: '异常', set: '套装', rune: '符文' };
  var SUB_TABS = [
    { id: 'overview', label: '总览', icon: 'grid', hint: 'DPS · 构成 · 覆盖 · 资源 · 目标' },
    { id: 'timeline', label: '技能轴', icon: 'activity', hint: '施放时刻轴' },
    { id: 'states', label: '状态轴', icon: 'layers', hint: '增益区间与覆盖' },
    { id: 'single', label: '单发验算', icon: 'spark', hint: '逐区乘区链' }
  ];
  var views = (DL.views = {});

  function colorAt(i) { return PALETTE[i % PALETTE.length]; }
  function pctStr(part, whole) { return whole > 0 ? (part / whole * 100).toFixed(1) + '%' : '0.0%'; }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function friendly(state, id) {
    var sk = M.skillDef(state.cls, id);
    if (sk) return sk.name;
    if (BUFF_NAMES[id]) return BUFF_NAMES[id];
    var lg = M.legendaryById(id);
    if (lg) return lg.name;
    return String(id || '—');
  }
  function stateLabel(k) { return (App.STATE_LABELS && App.STATE_LABELS[k]) || k; }

  /* 每技能的配色：按伤害占比降序固定，总览 / 技能轴 / 状态轴共用 */
  function skillColorMap(r) {
    var bd = (r && r.breakdown) || {}, order = Object.keys(bd);
    order.sort(function (a, b) { return (bd[b].dmg || 0) - (bd[a].dmg || 0) || String(a).localeCompare(String(b)); });
    var map = {};
    order.forEach(function (id, i) { map[id] = colorAt(i); });
    return map;
  }

  function pageHead(kicker, title, desc, actions) {
    return '<header class="page-head"><div class="page-head-main">' +
      '<p class="eyebrow">' + esc(kicker) + '</p>' +
      '<h1 class="page-title">' + esc(title) + '</h1>' +
      '<p class="page-desc">' + desc + '</p>' +
      '</div>' + (actions ? '<div class="page-actions">' + actions + '</div>' : '') + '</header>';
  }
  function sectionHead(id, title, desc, actions) {
    return '<div class="sec-head"' + (id ? ' id="' + esc(id) + '"' : '') + '><div class="sec-headtxt"><h2>' + esc(title) + '</h2>' + (desc ? '<p>' + desc + '</p>' : '') + '</div>' + (actions ? '<div class="sec-actions">' + actions + '</div>' : '') + '</div>';
  }
  function noResult(state) {
    if (App.busy) return ui.busy('正在计算当前方案…');
    if (App.err) return ui.errorBox(App.err, '<p class="muted">修正输入后会自动重算；也可以点下方按钮立即重试，或点「配置 A」恢复示例方案。</p><p><button type="button" class="btn btn-primary btn-sm" data-action="recalc" data-fk="recalc">' + icon('refresh') + '重新计算</button> <button type="button" class="btn btn-sm" data-action="preset-a" data-fk="preset-a">载入配置 A</button></p>');
    return ui.empty({ icon: 'activity', title: '还没有模拟结果', desc: '填写面板或点击「配置 A · 70 级燃爆法师」后，这里会显示当前方案的计算结果。', actions: '<button type="button" class="btn btn-primary" data-action="preset-a">载入配置 A</button>' });
  }
  function resultFoot(res) {
    if (!res) return '';
    var dt = new Date(res.at || Date.now());
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return '<span class="calc-foot" data-live="calc-foot">' + icon('clock') + ' 最近计算 ' + p(dt.getHours()) + ':' + p(dt.getMinutes()) + ':' + p(dt.getSeconds()) + ' · 引擎耗时 ' + DL.fmtNum(res.ms, 1) + ' ms' + (App.busy ? ' · 输入已变更，正在重算…' : '') + '</span>';
  }

  /* =====================================================================
   * 1. 方案中心
   * ===================================================================== */
  var LEGEND_TIP = '<div class="legend-tip">' +
    '<span class="tip-item"><span class="badge conf-ok">已建模</span> 效果已折算进引擎</span>' +
    '<span class="tip-item"><span class="badge conf-accent">官方口径</span> 按官方描述折算</span>' +
    '<span class="tip-item"><span class="badge conf-warn">机制</span> 依赖触发，未折算进 DPS</span>' +
    '<span class="tip-item"><span class="badge conf-muted">未建模</span> 仅展示文案</span>' +
    '<span class="tip-tail">点击卡片勾选 / 取消，改动 140ms 防抖后重算。</span></div>';

  function legendCountInner(state, filt) {
    var c = M.legendCounts(state), by = c.by || {};
    var parts = [];
    if (by['已建模']) parts.push('已建模 ' + by['已建模']);
    if (by['官方口径']) parts.push('官方口径 ' + by['官方口径']);
    if (by['机制']) parts.push('机制 ' + by['机制']);
    if (by['未建模']) parts.push('未建模 ' + by['未建模']);
    var s = '<strong>' + state.legendaries.length + '</strong> 件已装备 <span class="muted">/ 当前职业共 ' + c.total + ' 件' + (parts.length ? '（' + parts.join(' · ') + '）' : '') + '</span>';
    if (filt && filt.query) s += ' · <span class="filter-hit">筛选命中 ' + filt.visible + ' / ' + filt.total + '</span>';
    return s;
  }
  function planApplyLegendFilter(root, state) {
    var q = (App.ui && App.ui.legendQuery) || '';
    var filt = ui.applyLegendFilter(q);
    var cnt = $('[data-live="plan-legend-count"]', root);
    if (cnt) cnt.innerHTML = legendCountInner(state, filt);
    return filt;
  }
  function libraryInner(state) {
    var list = M.listPlans();
    if (!list.length) {
      return ui.empty({
        icon: 'folder', title: '方案库还是空的',
        desc: '当前方案已自动保存在本机浏览器里；点「保存方案」可再存一份命名快照，之后可读取、覆盖、导出或删除。',
        actions: '<button type="button" class="btn btn-primary" data-action="plan-save" data-fk="lib-save">保存当前方案到方案库</button>'
      });
    }
    return '<div class="lib-list" role="list">' + list.map(function (rec) {
      var st = rec.state || {};
      var cls = D.CLASSES[st.cls] || { name: st.cls || '未知职业' };
      var pts = 0;
      try { pts = M.talentPoints(M.normalizeState(st)); } catch (e) { pts = 0; }
      var legs = (st.legendaries || []).length;
      return '<article class="lib-item" role="listitem" data-plan-id="' + esc(rec.id) + '">' +
        '<div class="lib-main"><div class="lib-title"><span class="lib-cls">' + esc(cls.name) + '</span><strong>' + esc(rec.name || '未命名方案') + '</strong></div>' +
        '<span class="lib-meta">' + icon('layers') + ' 天赋 ' + pts + '/70 · 传奇 ' + legs + ' 件 · 保存于 ' + esc(DL.dateShort(rec.savedAt)) + '</span></div>' +
        '<div class="lib-actions">' +
          '<button type="button" class="btn btn-sm btn-soft" data-action="plan-load" data-id="' + esc(rec.id) + '" data-fk="lib-load-' + esc(rec.id) + '">读取</button>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="plan-overwrite" data-id="' + esc(rec.id) + '" data-fk="lib-over-' + esc(rec.id) + '" title="用当前方案覆盖这份快照">覆盖</button>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="plan-export-one" data-id="' + esc(rec.id) + '" data-fk="lib-exp-' + esc(rec.id) + '">导出</button>' +
          '<button type="button" class="btn btn-sm btn-ghost btn-danger-ghost" data-action="plan-delete" data-id="' + esc(rec.id) + '" data-fk="lib-del-' + esc(rec.id) + '" aria-label="删除方案 ' + esc(rec.name || '') + '">' + icon('trash') + '</button>' +
        '</div></article>';
    }).join('') + '</div>';
  }
  function schemeBar(state) {
    var cls = D.CLASSES[state.cls];
    var opts = M.CLASS_KEYS.map(function (k) { return '<option value="' + esc(k) + '"' + (k === state.cls ? ' selected' : '') + '>' + esc(D.CLASSES[k].name) + ' · ' + esc(D.CLASSES[k].tagline || '') + '</option>'; }).join('');
    return '<div class="glass scheme-bar" role="region" aria-label="方案与预设">' +
      '<div class="scheme-preset"><span class="scheme-ic">' + icon('save') + '</span>' +
        '<button type="button" class="btn btn-primary" data-action="preset-a" data-fk="preset-a" title="载入 70 级燃爆法师示例：70 点天赋 + 传奇装备 + 面板 + 场景">' + icon('star') + ' 配置 A · 70 级燃爆法师</button>' +
        '<button type="button" class="btn btn-ghost" data-action="plan-new" data-fk="plan-new">' + icon('plus') + ' 空白模板</button></div>' +
      '<div class="scheme-fields">' +
        '<label class="scheme-field scheme-cls"><span>职业</span><select data-plan-cls data-fk="plan-cls" aria-label="职业">' + opts + '</select></label>' +
        '<label class="scheme-field scheme-name"><span>方案名</span><input type="text" maxlength="60" data-plan-name data-fk="plan-name" value="' + esc(state.name || '') + '" aria-label="方案名称" autocomplete="off"></label>' +
        '<div class="scheme-btns">' +
          '<button type="button" class="btn btn-soft" data-action="plan-save" data-fk="plan-save">' + icon('save') + ' 保存到方案库</button>' +
          '<button type="button" class="btn btn-ghost" data-action="plan-export" data-fk="plan-export">' + icon('download') + ' 导出 JSON</button>' +
          '<button type="button" class="btn btn-ghost" data-action="plan-import" data-fk="plan-import">' + icon('upload') + ' 导入 JSON</button>' +
        '</div></div>' +
      '<div class="scheme-foot"><span class="scheme-class-note"><i class="dot" style="background:' + esc(cls.color || '#D6E7B4') + '"></i>' + esc(cls.name) + ' · ' + esc(cls.tagline || '') + ' · 主属性 ' + esc(cls.statName || '') + '</span>' +
        '<span class="scheme-autosave">' + icon('check') + ' 改动自动保存到本机 · <button type="button" class="linkbtn" data-action="goto" data-href="#/diagnose/overview">去诊断台看结果 →</button></span></div>' +
      '</div>';
  }

  /* =====================================================================
   * 1b. 方案中心 · 构筑装备（gearBuild / 宝石 / 符文 / 仆从）
   *     数据与合法性全部走 model → AffixMath / RuneData / MinionData。
   * ===================================================================== */
  var RARITY = D.RARITY || {};
  var RARITY_TIERS = (RARITY.equipment && RARITY.equipment.tiers) || {};
  var RARITY_VI = {};
  Object.keys(RARITY_TIERS).forEach(function (k) { RARITY_VI[k] = RARITY_TIERS[k].name || k; });
  var RUNE_ORDER = (RARITY.runes && RARITY.runes.order) || [];
  var BUILD_TABS = [
    { id: 'panel', label: '面板与天赋', icon: 'sliders', hint: '面板值 · 技能槽 · 天赋 · 传奇列表' },
    { id: 'build', label: '构筑装备', icon: 'shield', hint: '12 件装备 · 宝石 · 符文 6 槽 · 仆从' }
  ];
  var BUILD_RUNE_LABEL = {
    str: '力量', dex: '敏捷', int: '智力', as: '攻击速度', cc: '暴击率', cd: '暴击伤害',
    all: '全伤', fire: '火焰伤害', cold: '冰霜伤害', lightning: '闪电伤害', poison: '毒素伤害', physical: '物理伤害', arcane: '奥术伤害',
    basic: '普通攻击伤害', strong: '强力攻击伤害', special: '特殊技能伤害', dot: '持续伤害',
    hp: '生命', hpPct: '生命', maxHealth: '生命', armor: '护甲', armorPct: '护甲', magicResist: '魔抗', magicResistPct: '魔抗',
    cdr: '冷却缩减', manaMax: '法力上限', manaRegen: '法力回复', lifeOnHit: '击中回复', lifeOnKill: '击杀回复', hpRegen: '生命回复',
    moveSpeed: '移动速度', healingReceived: '受疗效果', potionFind: '药水掉落', dodge: '闪避',
    'vs.healthy': '对健康目标', 'vs.injured': '对受伤目标', 'vs.slowed': '对减速目标', 'vs.immobilized': '对定身目标',
    'vs.elite': '对精英', 'vs.bleeding': '对流血目标', 'vs.poisoned': '对中毒目标', 'vs.burning': '对燃烧目标',
    'vs.distant': '对远处目标', 'vs.vulnerable': '对易伤目标'
  };
  var BUILD_MINION_LABEL = {
    str: '力量', dex: '敏捷', int: '智力', all: '全伤', cc: '暴击率', cd: '暴击伤害', as: '攻击速度',
    basic: '普通伤害', strong: '强力伤害', special: '特殊伤害', dot: '持续伤害',
    fire: '火焰伤害', cold: '冰霜伤害', lightning: '闪电伤害', poison: '毒素伤害', physical: '物理伤害', arcane: '奥术伤害',
    hp: '生命', hpPct: '生命', armor: '护甲', cdr: '冷却缩减', manaMax: '法力上限', moveSpeed: '移动速度', dodge: '闪避'
  };
  function planTabId() { return App.ui && App.ui.planTab === 'build' ? 'build' : 'panel'; }
  function planTabBar(active) {
    return '<nav class="subtabs plan-tabs" role="tablist" aria-label="方案中心二级页">' + BUILD_TABS.map(function (t) {
      var on = t.id === active;
      return '<button type="button" role="tab" class="subtab' + (on ? ' is-on' : '') + '" data-action="plan-tab" data-tab="' + t.id + '" data-fk="plan-tab-' + t.id + '" aria-selected="' + (on ? 'true' : 'false') + '">' + icon(t.icon) + '<span><strong>' + esc(t.label) + '</strong><em>' + esc(t.hint) + '</em></span></button>';
    }).join('') + '</nav>';
  }
  function buildGenState(state) {
    var gb = state.gearBuild, g = (App.ui && App.ui.buildGen) || {};
    var element = M.ELEMENT_KEYS.indexOf(g.element) >= 0 ? g.element : ((gb && M.ELEMENT_KEYS.indexOf(gb.element) >= 0) ? gb.element : state.element);
    var primaryType = M.TYPE_KEYS.indexOf(g.primaryType) >= 0 ? g.primaryType : ((gb && M.TYPE_KEYS.indexOf(gb.primaryType) >= 0) ? gb.primaryType : state.primaryType);
    var ilvl = g.ilvl != null && isFinite(g.ilvl) ? g.ilvl : ((gb && gb.ilvl) || 700);
    var rarity = M.RARITY_KEYS.indexOf(g.rarity) >= 0 ? g.rarity : ((gb && M.RARITY_KEYS.indexOf(gb.rarity) >= 0) ? gb.rarity : 'legendary');
    var caps = M.rarityCaps ? M.rarityCaps(rarity) : {};
    var roll = caps.roll === 'max' ? (M.RARITY_MAX_ROLL || 1.15) : (g.roll != null && isFinite(g.roll) ? g.roll : ((gb && gb.roll) || 1));
    return { element: element, primaryType: primaryType, ilvl: ilvl, rarity: rarity, roll: roll };
  }
  function buildIssues(state) {
    var out = [];
    try { out = window.Engine && Engine.gearIssues ? (Engine.gearIssues(state.gearBuild, state.cls) || []) : []; } catch (e) { out = []; }
    if (!out.length) return '';
    return '<div class="build-issues"><span class="build-issues-title">' + icon('info') + ' 构筑提示</span>' + out.map(function (x) {
      var def = x.key ? M.gearDef(x.key) : null;
      var L = x.leg ? M.legendaryById(x.leg) : null;
      var msg = (def ? def.name + '：' : '') + '传奇「' + ((L && L.name) || x.leg || '?') + '」缺少有效词条，暂不生效；请补词条或换掉传奇身份。';
      return '<span class="chip build-issue">' + esc(msg) + '</span>';
    }).join('') + '</div>';
  }
  function buildGenBar(state) {
    var gb = state.gearBuild, gen = buildGenState(state);
    var genMaxRoll = M.rarityCaps && M.rarityCaps(gen.rarity).roll === 'max';
    var elOpts = M.ELEMENT_KEYS.map(function (k) { return '<option value="' + esc(k) + '"' + (k === gen.element ? ' selected' : '') + '>' + esc((M.ELEMENT_LABELS && M.ELEMENT_LABELS[k]) || k) + '</option>'; }).join('');
    var typeOpts = M.TYPE_KEYS.map(function (k) { return '<option value="' + esc(k) + '"' + (k === gen.primaryType ? ' selected' : '') + '>' + esc((M.TYPE_LABELS && M.TYPE_LABELS[k]) || k) + '</option>'; }).join('');
    var rarOpts = M.RARITY_KEYS.map(function (r) { return '<option value="' + esc(r) + '"' + (r === gen.rarity ? ' selected' : '') + '>' + esc(RARITY_VI[r] || r) + '</option>'; }).join('');
    return '<section class="glass build-gen" aria-label="整套装备生成">' +
      '<div class="build-gen-copy"><h3>' + icon('shield') + ' 整套装备生成</h3>' +
      '<p>' + (gb
        ? '12 件装备已就绪。点左侧槽位逐件调整词条、稀有度、装等与传奇身份；重新生成会按口径刷新 12 件，并尽量保留适配的已选传奇。'
        : '一键生成 12 个部位：武器 / 头盔 / 肩甲 / 胸甲 / 手套 / 腰带 / 护腿 / 靴子 / 项链 / 戒指 ① ② / 披风。词条池、数值与合法性全部来自引擎 AffixMath；披风不带词缀。' +
          (!M.panelIsBare || M.panelIsBare(state.gear) ? '' : '<br><b class="warn-text">当前面板是含装备的总面板（如配置 A 的内置总面板）：点生成会先弹确认，把面板重置为裸面板（基础值）再叠加 12 件词条，避免装备属性双算。想保留总面板请点「取消」，用「配置 A · 70 级燃爆法师」可随时恢复。</b>')) +
      '</p></div>' +
      '<div class="build-gen-ctl">' +
        '<label class="build-field"><span>元素口径</span><select data-build-gen="element" data-fk="build-gen-element">' + elOpts + '</select></label>' +
        '<label class="build-field"><span>主技能类型</span><select data-build-gen="primaryType" data-fk="build-gen-type">' + typeOpts + '</select></label>' +
        '<label class="build-field"><span>稀有度</span><select data-build-gen="rarity" data-fk="build-gen-rarity">' + rarOpts + '</select></label>' +
        '<label class="build-field build-field-num"><span>装等</span><input type="number" min="1" max="2000" step="1" value="' + esc(gen.ilvl) + '" data-build-gen="ilvl" data-fk="build-gen-ilvl" aria-label="生成装等"></label>' +
        '<label class="build-field build-field-num"><span>掷骰系数</span><input type="number" min="0.1" max="5" step="0.05" value="' + esc(gen.roll) + '" data-build-gen="roll" data-fk="build-gen-roll" aria-label="生成掷骰系数"' + (genMaxRoll ? ' disabled title="远古传奇 / 黑雾为满掷，系数固定 1.15"' : '') + '></label>' +
        '<div class="build-gen-btns">' +
          '<button type="button" class="btn btn-primary" data-action="build-generate" data-fk="build-generate">' + icon('spark') + ' ' + (gb ? '重新生成整套' : '一键生成整套装备') + '</button>' +
          (gb ? '<button type="button" class="btn btn-ghost btn-sm" data-action="build-clear" data-fk="build-clear">' + icon('trash') + ' 清空装备</button>' : '') +
        '</div>' +
      '</div>' + buildIssues(state) + '</section>';
  }
  function buildEmpty() {
    return '<div class="glass build-empty">' + ui.empty({
      icon: 'shield', title: '还没有整套装备',
      desc: '点上方「一键生成整套装备」会按当前职业 / 元素 / 主技能类型生成 12 个部位；之后可在左侧逐件编辑词条，或单独调整稀有度、装等、掷骰系数与传奇身份。',
      actions: '<button type="button" class="btn btn-primary" data-action="build-generate" data-fk="build-generate-empty">' + icon('spark') + ' 一键生成整套装备</button>'
    }) + '</div>';
  }
  function buildSlotCard(state, item) {
    var def = M.gearDef(item.key) || {};
    var active = (App.ui && App.ui.buildKey) === item.key;
    var leg = item.leg ? M.legendaryById(item.leg) : null;
    return '<button type="button" class="build-slot' + (active ? ' is-on' : '') + (item.none ? ' is-none' : '') + '" data-action="build-select" data-key="' + esc(item.key) + '" data-fk="build-slot-' + esc(item.key) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
      '<span class="build-slot-top"><strong>' + esc(def.name || item.key) + '</strong><span class="build-rar rar-' + esc(item.rarity) + '">' + esc(RARITY_VI[item.rarity] || M.rarityLabel(item.rarity) || item.rarity) + '</span></span>' +
      '<span class="build-slot-mid">装等 ' + esc(item.ilvl != null ? item.ilvl : '—') + ' · 主 ' + ((item.main || []).length) + ' / 副 ' + ((item.secondary || []).length) + ' · 孔 ' + (M.itemSocketsFor ? M.itemSocketsFor(item) : '—') + (item.none ? ' · 未穿戴' : '') + '</span>' +
      (leg ? '<span class="build-slot-leg">' + icon('star') + ' ' + esc(leg.name) + '</span>' : '') +
      '</button>';
  }
  function buildGearLayout(state) {
    var gb = state.gearBuild;
    var slots = gb.slots || [];
    var activeKey = (App.ui && App.ui.buildKey) || '';
    var item = slots.filter(function (it) { return it && it.key === activeKey; })[0];
    if (!item) { item = slots[0]; activeKey = item ? item.key : ''; }
    return '<div class="build-gear">' +
      '<div class="build-slots" role="group" aria-label="装备槽位">' + slots.map(function (it) { return buildSlotCard(state, it); }).join('') + '</div>' +
      (item ? buildItemEditor(state, item) : '') +
      '</div>';
  }
  function affixRowHtml(state, item, kind, list, arr, i) {
    var st = arr[i], gb = state.gearBuild;
    var ilvl = item.ilvl != null ? item.ilvl : (gb && gb.ilvl) || 700;
    var rolls = M.gearAffixRolls ? M.gearAffixRolls(item, kind, arr.length) : [];
    var roll = rolls[i] != null ? rolls[i] : ((item.roll != null) ? item.roll : (gb && gb.roll) || 1);
    var opts = '<option value="">— 移除该词条 —</option>' + list.map(function (x) {
      if (x !== st && arr.indexOf(x) >= 0) return '';
      return '<option value="' + esc(x) + '"' + (x === st ? ' selected' : '') + '>' + esc(M.gearAffixName(x)) + '</option>';
    }).join('');
    var val = M.gearValue(st, item.rarity, ilvl, roll);
    return '<div class="affix-row">' +
      '<span class="affix-slot">' + (kind === 'main' ? '主 ' + (i + 1) : '副词条') + '</span>' +
      '<select class="affix-sel" data-build-affix="' + kind + '" data-key="' + esc(item.key) + '" data-idx="' + i + '" data-fk="build-affix-' + esc(item.key) + '-' + kind + '-' + i + '" aria-label="' + esc((kind === 'main' ? '主词条 ' : '副词条 ') + (i + 1)) + '">' + opts + '</select>' +
      '<span class="affix-value">' + esc(M.formatAffixValue(st, val)) + '</span>' +
      '<button type="button" class="linkbtn affix-del" data-action="build-affix-remove" data-key="' + esc(item.key) + '" data-kind="' + kind + '" data-idx="' + i + '" data-fk="build-del-' + esc(item.key) + '-' + kind + '-' + i + '" aria-label="删除该词条">' + icon('trash') + '</button>' +
      '</div>';
  }
  function affixGroupHtml(state, item, kind, list, arr) {
    var caps = M.rarityCaps(item.rarity);
    var cap = kind === 'main' ? caps.main : caps.secondary;
    var avail = list.filter(function (x) { return arr.indexOf(x) < 0; });
    var addRow = '';
    if (arr.length < cap && avail.length) {
      var aopts = '<option value="">— 选择要添加的词条 —</option>' + avail.map(function (x) { return '<option value="' + esc(x) + '">' + esc(M.gearAffixName(x)) + '</option>'; }).join('');
      addRow = '<div class="affix-add"><select data-build-add="' + kind + '" data-key="' + esc(item.key) + '" data-fk="build-add-' + esc(item.key) + '-' + kind + '" aria-label="' + esc(kind === 'main' ? '新增主词条' : '新增副词条') + '">' + aopts + '</select>' +
        '<button type="button" class="btn btn-sm btn-soft" data-action="build-affix-add" data-kind="' + kind + '" data-key="' + esc(item.key) + '" data-fk="build-addbtn-' + esc(item.key) + '-' + kind + '">' + icon('plus') + ' 添加</button></div>';
    } else {
      addRow = '<div class="affix-cap">' + (arr.length >= cap ? '已满 ' + arr.length + ' / ' + cap + ' 条；移除后可换新词条' : '词条池已无可用词条') + '</div>';
    }
    return '<div class="affix-group"><div class="affix-group-head"><strong>' + (kind === 'main' ? '主词条' : '副词条') + '</strong><span>' + arr.length + ' / ' + cap + '</span></div>' +
      (arr.length ? arr.map(function (st, i) { return affixRowHtml(state, item, kind, list, arr, i); }).join('') : '<p class="build-note">暂无词条。</p>') +
      addRow + '</div>';
  }
  function buildItemEditor(state, item) {
    var gb = state.gearBuild, def = M.gearDef(item.key) || {};
    var caps = M.rarityCaps(item.rarity);
    var isDivine = caps.fixed === true || item.rarity === 'divine' || item.rarity === 'ancientDivine';
    var maxRoll = caps.roll === 'max';
    var ilvl = item.ilvl != null ? item.ilvl : (gb && gb.ilvl) || 700;
    var roll = maxRoll ? (M.RARITY_MAX_ROLL || 1.15) : (item.roll != null ? item.roll : (gb && gb.roll) || 1);
    var rarOpts = M.RARITY_KEYS.map(function (r) { return '<option value="' + esc(r) + '"' + (r === item.rarity ? ' selected' : '') + '>' + esc(RARITY_VI[r] || r) + '</option>'; }).join('');
    var legList = M.legendariesFor(state.cls).filter(function (L) { return L.slot === def.name && item.slot !== 11; });
    var legOpts = '<option value="">— 无传奇身份 —</option>' + legList.map(function (L) {
      return '<option value="' + esc(L.id) + '"' + (L.id === item.leg ? ' selected' : '') + '>' + esc(L.name + ' · Lv' + (L.lvl || 1)) + '</option>';
    }).join('');
    if (item.leg && !legList.some(function (L) { return L.id === item.leg; })) {
      var curL = M.legendaryById(item.leg);
      if (curL) legOpts += '<option value="' + esc(curL.id) + '" selected>' + esc(curL.name + '（当前）') + '</option>';
    }
    var baseHtml = '';
    if (item.slot === 1) {
      baseHtml = '<div class="build-base"><label class="build-field build-field-num"><span>基础伤害覆写</span><input type="number" min="0" step="1" value="' + esc(item.base && item.base.damage != null ? item.base.damage : '') + '" placeholder="自动按装等" data-build-base="damage" data-key="' + esc(item.key) + '" data-fk="build-base-damage-' + esc(item.key) + '"></label>' +
        '<label class="build-field build-field-num"><span>攻击速度覆写</span><input type="number" min="0.1" step="0.01" value="' + esc(item.base && item.base.speed != null ? item.base.speed : '') + '" placeholder="自动按装等" data-build-base="speed" data-key="' + esc(item.key) + '" data-fk="build-base-speed-' + esc(item.key) + '"></label></div>';
    } else if (item.slot !== 11) {
      baseHtml = '<div class="build-base"><label class="build-field build-field-num"><span>护甲覆写</span><input type="number" min="0" step="1" value="' + esc(item.base && item.base.armor != null ? item.base.armor : '') + '" placeholder="自动按装等" data-build-base="armor" data-key="' + esc(item.key) + '" data-fk="build-base-armor-' + esc(item.key) + '"></label></div>';
    }
    var msg = isDivine
      ? '<div class="build-note">' + icon('info') + ' 神圣 / 远古神圣装备使用固定词条' + (item.divineId ? '（' + esc(item.divineId) + '）' : '') + '，词条不可增删；切换到其他稀有度会按池重掷随机词条。</div>'
      : (item.none ? '<div class="build-note">' + icon('info') + ' 这件装备已标记为未穿戴：其词条与镶嵌宝石不计入引擎。</div>' : '');
    var affixes = '';
    if (!isDivine) {
      var pools = M.gearPools(state.cls, item.key);
      affixes = '<div class="affix-groups">' + affixGroupHtml(state, item, 'main', pools.main || [], item.main || []) + affixGroupHtml(state, item, 'secondary', pools.secondary || [], item.secondary || []) + '</div>';
      if (item.slot === 11) affixes = '<div class="build-note">' + icon('info') + ' 披风没有随机词条，只有基础护甲、稀有度、装等与传奇身份。</div>';
    }
    return '<div class="glass build-detail" data-build-detail="' + esc(item.key) + '">' +
      '<div class="build-detail-head"><div><p class="eyebrow">装备编辑 · ' + esc(def.name || item.key) + '</p><h3>' + esc(def.name || item.key) + ' <small>#' + esc(item.slot) + ' · ' + (item.none ? '未穿戴' : '已穿戴') + '</small></h3></div>' +
        '<div class="build-detail-btns">' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="build-reroll-item" data-key="' + esc(item.key) + '" data-fk="build-reroll-' + esc(item.key) + '" title="保留稀有度 / 装等 / 传奇身份，重掷这一件的词条">' + icon('refresh') + ' 重掷本件</button>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="build-toggle-none" data-key="' + esc(item.key) + '" data-fk="build-none-' + esc(item.key) + '">' + (item.none ? '重新穿戴' : '标记未穿戴') + '</button>' +
        '</div></div>' +
      '<div class="build-ctl-grid">' +
        '<label class="build-field"><span>稀有度</span><select data-build-field="rarity" data-key="' + esc(item.key) + '" data-fk="build-rarity-' + esc(item.key) + '">' + rarOpts + '</select></label>' +
        '<label class="build-field build-field-num"><span>装等</span><input type="number" min="1" max="2000" step="1" value="' + esc(ilvl) + '" data-build-field="ilvl" data-key="' + esc(item.key) + '" data-fk="build-ilvl-' + esc(item.key) + '"></label>' +
        '<label class="build-field build-field-num"><span>掷骰系数</span><input type="number" min="0.1" max="5" step="0.05" value="' + esc(roll) + '" data-build-field="roll" data-key="' + esc(item.key) + '" data-fk="build-roll-' + esc(item.key) + '"' + (maxRoll ? ' disabled title="远古传奇 / 黑雾为满掷，系数固定 1.15"' : '') + '></label>' +
        '<label class="build-field build-field-wide"><span>传奇身份' + (item.slot === 11 ? '（披风不承载传奇）' : isDivine ? '（神圣固定词条不承载随机传奇）' : '') + '</span><select data-build-leg="1" data-key="' + esc(item.key) + '" data-fk="build-leg-' + esc(item.key) + '"' + (item.slot === 11 || isDivine ? ' disabled' : '') + '>' + legOpts + '</select></label>' +
      '</div>' + msg + baseHtml + affixes + '</div>';
  }
  function gemsSection(state) {
    var G = (typeof D !== 'undefined' && D.GEMS) || {};
    var caps = G.SLOT_CAP || {}, types = G.SLOT_TYPE || {}, fams = G.FAMILIES || {}, grades = G.GRADES || [];
    var gb = state.gearBuild;
    var slots = (gb && Array.isArray(gb.slots) ? gb.slots : []).filter(function (it) { return it && (caps[it.slot] || 0) > 0; });
    function famOpts(sel) {
      return '<option value="">— 空孔 —</option>' + Object.keys(fams).map(function (k) { return '<option value="' + esc(k) + '"' + (k === sel ? ' selected' : '') + '>' + esc(fams[k].name || k) + '</option>'; }).join('');
    }
    function lvOpts(sel) {
      return grades.map(function (g, i) { var lv = g.lv || (i + 1); return '<option value="' + lv + '"' + (lv === sel ? ' selected' : '') + '>' + esc(M.gemGradeLabel(lv)) + ' · ' + esc(g.prefix || '') + '</option>'; }).join('');
    }
    var rows = slots.map(function (it) {
      var d = M.gearDef(it.key) || {};
      var maxCap = caps[it.slot] || 0, type = types[it.slot] || '';
      var cap = M.itemSocketsFor ? M.itemSocketsFor(it) : maxCap;
      var gems = (state.gems && state.gems[it.key]) || [];
      var socks = '';
      for (var i = 0; i < cap; i++) {
        var gm = gems[i] || null;
        var fam = gm ? gm.fam : '', lv = gm ? gm.lv : 1;
        var eff = gm ? M.gemEffectText(it.slot, gm.fam, gm.lv) : '';
        socks += '<div class="gem-sock" data-gem-key="' + esc(it.key) + '" data-gem-idx="' + i + '">' +
          '<span class="gem-dot" style="background:' + esc((fams[fam] && fams[fam].color) || 'transparent') + '"></span>' +
          '<select data-gem-fam="1" data-fk="gem-fam-' + esc(it.key) + '-' + i + '" aria-label="' + esc((d.name || it.key) + ' 第 ' + (i + 1) + ' 孔宝石') + '">' + famOpts(fam) + '</select>' +
          '<select class="gem-lv" data-gem-lv="1" data-fk="gem-lv-' + esc(it.key) + '-' + i + '" aria-label="宝石等级"' + (gm ? '' : ' disabled') + '>' + lvOpts(lv) + '</select>' +
          '<span class="gem-eff">' + esc(eff || (i === 0 ? '空孔' : '')) + '</span>' +
          '</div>';
      }
      if (!cap) socks = '<div class="build-note">此件当前 0 孔（装等 ≥300 才可能出现孔位；远古传奇 / 黑雾取部位上限 ' + maxCap + ' 孔）。</div>';
      return '<div class="gem-item' + (it.none ? ' is-none' : '') + '">' +
        '<div class="gem-item-name"><strong>' + esc(d.name || it.key) + '</strong><span>' + esc(type === 'weapon' ? '武器孔' : type === 'armor' ? '护甲孔' : '饰品孔') + ' · ' + cap + ' 孔' + (it.none ? ' · 未穿戴（宝石不计）' : '') + '</span></div>' +
        '<div class="gem-socks">' + socks + '</div></div>';
    }).join('');
    return '<section class="glass build-sub" id="sec-build-gems" aria-label="宝石镶嵌">' +
      '<div class="build-sub-head"><div><h3>' + icon('droplet') + ' 宝石镶嵌</h3><p>孔位逐件独立（两枚戒指各算各的）：上限为武器 3 / 胸甲·护腿 2 / 头盔·戒指·项链 1（30 级解锁）；装等 ≥300 才有孔，远古传奇 / 黑雾取上限，其余在 0..上限内随机。空孔不生效；宝石等级 1–' + grades.length + ' 决定数值。</p></div></div>' +
      '<div class="gem-grid">' + rows + '</div></section>';
  }
  function runeSlotDesc(r, lv) {
    if (!r) return '未镶符文';
    var effs = [];
    try { effs = window.RuneData && RuneData.runeEffects ? RuneData.runeEffects(r, lv) : []; } catch (e) { effs = []; }
    var parts = effs.map(function (e) {
      if (e.kind === 'stat') return (BUILD_RUNE_LABEL[e.key] || e.key) + ' +' + DL.fmtNum(e.value, Math.abs(e.value - Math.round(e.value)) > 0.001 ? 1 : 0);
      return '技能等级 +' + e.value;
    });
    if ((r.ability || []).length) {
      (r.ability || []).forEach(function (a) { if (!effs.some(function (e) { return e.kind === 'ability' && e.key === a.id; })) parts.push('技能等级 +' + (2 + Math.floor((lv || 1) / 3))); });
    }
    return parts.join(' · ') || '无数值词条';
  }
  function runesSection(state) {
    var runes = M.classRunes(state.cls) || [];
    var typeOrder = RUNE_ORDER;
    var groups = {};
    runes.forEach(function (r) { (groups[r.type] = groups[r.type] || []).push(r); });
    var typeLabel = {};
    typeOrder.forEach(function (tp) { typeLabel[tp] = M.runeTypeLabel ? M.runeTypeLabel(tp) : tp; });
    var slots = state.runeSlots || [];
    var rows = '';
    for (var i = 0; i < M.RUNE_SLOTS; i++) {
      var cur = slots[i] || null, r = cur ? M.runeById(cur.id) : null;
      var opt = '<option value="">— 空槽 —</option>';
      typeOrder.forEach(function (tp) {
        var list = groups[tp] || [];
        if (!list.length) return;
        opt += '<optgroup label="' + esc(typeLabel[tp] || tp) + '">' + list.map(function (x) { return '<option value="' + esc(x.id) + '"' + (cur && cur.id === x.id ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</optgroup>';
      });
      var lvOpts = '';
      for (var L = 1; L <= (M.RUNE_MAX_LEVEL || 6); L++) lvOpts += '<option value="' + L + '"' + ((cur && cur.level === L) ? ' selected' : '') + '>' + L + ' 级</option>';
      rows += '<div class="rune-row">' +
        '<span class="rune-idx">槽 ' + (i + 1) + '</span>' +
        '<select data-rune-slot="' + i + '" data-fk="rune-slot-' + i + '" aria-label="符文槽 ' + (i + 1) + '">' + opt + '</select>' +
        '<select class="rune-lv" data-rune-level="' + i + '" data-fk="rune-level-' + i + '" aria-label="符文槽 ' + (i + 1) + ' 等级"' + (cur ? '' : ' disabled') + '>' + lvOpts + '</select>' +
        '<span class="rune-desc">' + (r ? '<strong>' + esc(r.name) + '</strong><span>' + esc(runeSlotDesc(r, cur.level)) + '</span>' : '未镶符文') + '</span>' +
        '</div>';
    }
    var sets = [];
    try { sets = M.setsFromRunes(slots) || []; } catch (e) { sets = []; }
    var setHtml = sets.length ? sets.map(function (s) {
      var info = null, list = (window.RuneData && RuneData.SETS) || [];
      for (var k = 0; k < list.length; k++) if (list[k].id === s.setId || list[k].setId === s.setId) { info = list[k]; break; }
      var bonus = (info && info.bonus) || {};
      var tiers = [2, 4, 6].filter(function (t) { return bonus[t]; }).map(function (t) {
        var on = s.count >= t, b = bonus[t];
        return '<span class="rune-tier' + (on ? ' is-on' : '') + '"><b>' + t + ' 件</b>' + esc(b.text || b.note || '') + '</span>';
      }).join('');
      return '<div class="rune-set"><div class="rune-set-head"><strong>' + esc((info && info.name) || M.runeSetName(s.setId) || s.setId) + '</strong><span class="badge ' + (s.count >= 2 ? 'accent' : 'muted') + '">' + s.count + ' 件</span></div>' + tiers + '</div>';
    }).join('') : '<p class="build-note">当前没有激活的套装效果；装备 2 / 4 / 6 件同名套装符文会逐档生效。</p>';
    return '<section class="glass build-sub" id="sec-build-runes" aria-label="符文 6 槽">' +
      '<div class="build-sub-head"><div><h3>' + icon('bolt') + ' 符文 6 槽</h3><p>每槽 1 枚符文，等级 1–' + (M.RUNE_MAX_LEVEL || 6) + '；同名套装符文按 2 / 4 / 6 件解锁档位。属性、技能等级授予与套装文本全部来自符文数据与引擎。</p></div></div>' +
      '<div class="rune-list">' + rows + '</div>' +
      '<div class="rune-sets"><div class="build-sub-head"><h4>套装效果</h4></div>' + setHtml + '</div></section>';
  }
  function minionBonusText(m) {
    if (!m || !m.bonus) return '';
    var parts = [];
    function pushDmg(d) {
      if (!d || typeof d !== 'object') return;
      Object.keys(d).forEach(function (k) {
        var v = d[k];
        if (v && typeof v === 'object') { Object.keys(v).forEach(function (k2) { parts.push((BUILD_MINION_LABEL[k2] || k2) + ' +' + DL.fmtNum(v[k2], 1)); }); }
        else parts.push((BUILD_MINION_LABEL[k] || k) + ' +' + DL.fmtNum(v, 1));
      });
    }
    if (m.bonus.stat) Object.keys(m.bonus.stat).forEach(function (k) { parts.push((BUILD_MINION_LABEL[k] || k) + ' +' + DL.fmtNum(m.bonus.stat[k], 1)); });
    pushDmg(m.bonus.dmg);
    if (m.bonus.statPct) Object.keys(m.bonus.statPct).forEach(function (k) { parts.push((BUILD_MINION_LABEL[k] || k) + ' ×' + (1 + m.bonus.statPct[k] / 100)); });
    return parts.join(' · ');
  }
  function minionGearHtml(state) {
    var mg = M.minionGearItem ? M.minionGearItem(state) : null;
    var AF = window.AffixMath || {};
    var pool = AF.MINION_POOL || [];
    if (!mg) {
      return '<div class="minion-gear-empty"><span class="build-note">尚未生成仆从装备。仆从装备为单槽、不分部位，词条池来自 AffixMath.MINION_POOL；训练 5 星后才计入引擎。</span>' +
        '<button type="button" class="btn btn-soft btn-sm" data-action="minion-gear-gen" data-fk="minion-gear-gen">' + icon('spark') + ' 生成仆从装备</button></div>';
    }
    var rarDef = (AF.MINION_GEAR && AF.MINION_GEAR.rarities) || {};
    var rarKeys = (M.MINION_RARITY_KEYS || Object.keys(rarDef)).filter(function (r) { return !!rarDef[r]; });
    if (!rarKeys.length) rarKeys = Object.keys(rarDef);
    var rarOpts = rarKeys.map(function (r) { return '<option value="' + esc(r) + '"' + (r === mg.rarity ? ' selected' : '') + '>' + esc((rarDef[r] && rarDef[r].name) || r) + '</option>'; }).join('');
    var info = M.minionGearInfo(mg.rarity);
    var mgMaxRoll = info.roll === 'max';
    var mgRoll = mgMaxRoll ? (M.RARITY_MAX_ROLL || 1.15) : (mg.roll != null ? mg.roll : 1);
    var arr = mg.affixes || [];
    var mgRolls = Array.isArray(mg.affixRolls) ? mg.affixRolls : [];
    var rows = arr.map(function (st, i) {
      var used = arr;
      var opts = '<option value="">— 移除该词条 —</option>' + pool.map(function (x) { if (x !== st && used.indexOf(x) >= 0) return ''; return '<option value="' + esc(x) + '"' + (x === st ? ' selected' : '') + '>' + esc(M.gearAffixName(x)) + '</option>'; }).join('');
      var rowRoll = mgRolls[i] != null ? mgRolls[i] : mg.roll;
      var val = M.gearValue(st, mg.rarity, mg.ilvl, rowRoll);
      return '<div class="affix-row"><span class="affix-slot">词条 ' + (i + 1) + '</span>' +
        '<select class="affix-sel" data-minion-affix="' + i + '" data-fk="minion-affix-' + i + '" aria-label="仆从装备词条 ' + (i + 1) + '">' + opts + '</select>' +
        '<span class="affix-value">' + esc(M.formatAffixValue(st, val)) + '</span>' +
        '<button type="button" class="linkbtn affix-del" data-action="minion-affix-remove" data-idx="' + i + '" data-fk="minion-del-' + i + '" aria-label="删除仆从装备词条">' + icon('trash') + '</button></div>';
    }).join('');
    var avail = pool.filter(function (x) { return arr.indexOf(x) < 0; });
    var addRow = '';
    if (arr.length < info.cap && avail.length) {
      addRow = '<div class="affix-add"><select data-minion-add="1" data-fk="minion-add" aria-label="新增仆从装备词条"><option value="">— 选择要添加的词条 —</option>' + avail.map(function (x) { return '<option value="' + esc(x) + '">' + esc(M.gearAffixName(x)) + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="btn btn-sm btn-soft" data-action="minion-affix-add" data-fk="minion-addbtn">' + icon('plus') + ' 添加</button></div>';
    } else {
      addRow = '<div class="affix-cap">' + (arr.length >= info.cap ? '已满 ' + arr.length + ' / ' + info.cap + ' 条（' + esc((rarDef[mg.rarity] && rarDef[mg.rarity].name) || mg.rarity) + '）' : '词条池已无可用词条') + '</div>';
    }
    return '<div class="minion-gear">' +
      '<div class="build-ctl-grid">' +
        '<label class="build-field"><span>稀有度</span><select data-minion-field="gear-rarity" data-fk="minion-gear-rarity">' + rarOpts + '</select></label>' +
        '<label class="build-field build-field-num"><span>装等</span><input type="number" min="1" max="2000" step="1" value="' + esc(mg.ilvl != null ? mg.ilvl : 700) + '" data-minion-field="gear-ilvl" data-fk="minion-gear-ilvl"></label>' +
        '<label class="build-field build-field-num"><span>掷骰系数</span><input type="number" min="0.1" max="5" step="0.05" value="' + esc(mgRoll) + '" data-minion-field="gear-roll" data-fk="minion-gear-roll"' + (mgMaxRoll ? ' disabled title="远古传奇 / 黑雾为满掷，系数固定 1.15"' : '') + '></label>' +
        '<div class="build-detail-btns"><button type="button" class="btn btn-sm btn-ghost" data-action="minion-gear-reroll" data-fk="minion-gear-reroll">' + icon('refresh') + ' 重掷词条</button>' +
        '<button type="button" class="btn btn-sm btn-ghost" data-action="minion-gear-clear" data-fk="minion-gear-clear">' + icon('trash') + ' 移除仆从装备</button></div>' +
      '</div>' +
      '<div class="affix-group"><div class="affix-group-head"><strong>仆从装备词条</strong><span>' + arr.length + ' / ' + info.cap + '</span></div>' + (rows || '<p class="build-note">暂无词条。</p>') + addRow + '</div></div>';
  }
  function minionSection(state) {
    var list = D.MINIONS || [];
    var mid = state.minionId || '';
    var cur = mid ? M.minionById(mid) : null;
    var idOpts = '<option value="">— 不携带仆从 —</option>' + list.map(function (m) { return '<option value="' + esc(m.id) + '"' + (m.id === mid ? ' selected' : '') + '>' + esc(m.name + ' · ' + (m.rarity || '')) + '</option>'; }).join('');
    var body = '';
    if (cur) {
      var lv = state.minionLevel != null ? state.minionLevel : 10;
      var lvOpts = '';
      for (var L = 1; L <= 10; L++) lvOpts += '<option value="' + L + '"' + (L === Number(lv) ? ' selected' : '') + '>' + L + ' 星</option>';
      var passes = M.synergyOptions ? (M.synergyOptions() || []) : [];
      var g = {}, order = [];
      passes.forEach(function (p) { if (!g[p.slave]) { g[p.slave] = []; order.push(p.slave); } g[p.slave].push(p); });
      var curSyn = state.minionSynergy;
      var synOpts = '<option value="">— 不启用协同被动 —</option>';
      order.forEach(function (sl) {
        var arr = g[sl];
        synOpts += '<optgroup label="' + esc(arr[0].slaveZh || arr[0].dataName || sl) + '">' + arr.map(function (p) {
          var sel = curSyn && curSyn.slave === p.slave && Number(curSyn.stat) === Number(p.stat);
          return '<option value="' + esc(p.slave + '|' + p.stat) + '"' + (sel ? ' selected' : '') + '>' + esc(p.statName + ' · ' + p.title) + '</option>';
        }).join('') + '</optgroup>';
      });
      var synCur = null;
      if (curSyn) synCur = passes.filter(function (p) { return p.slave === curSyn.slave && Number(p.stat) === Number(curSyn.stat); })[0] || null;
      body = '<div class="minion-grid">' +
        '<label class="build-field"><span>训练星级（= 技能等级）</span><select data-minion-field="level" data-fk="minion-level">' + lvOpts + '</select></label>' +
        '<label class="switch build-switch"><input type="checkbox" data-minion-field="reins" data-fk="minion-reins"' + (state.minionReins ? ' checked' : '') + '><span class="switch-ui"></span><span>缰绳（追加有效等级）</span></label>' +
        '<label class="build-field build-field-wide"><span>协同被动（训练 10 星生效，固定按 10 级值注入）</span><select data-minion-field="synergy" data-fk="minion-synergy">' + synOpts + '</select></label>' +
        '</div>' +
        '<div class="minion-summary"><span class="chip"><b>' + esc(cur.name) + '</b> · ' + esc(cur.rarity || '') + '</span>' +
          (minionBonusText(cur) ? '<span class="minion-bonus"><span class="muted">被动基数：</span>' + esc(minionBonusText(cur)) + '</span>' : '') + '</div>' +
        (synCur ? '<p class="build-note">' + icon('info') + ' 协同被动「' + esc(synCur.slaveZh || synCur.slave) + ' · ' + esc(synCur.title) + '」：' + esc(synCur.text || '') + '</p>' : '') +
        '<p class="build-note">' + icon('info') + ' 被动随训练星级与缰绳成长、装备在 5 星解锁、协同被动在 10 星生效；实际数值以引擎模拟为准（主动技能不计入 DPS）。</p>' +
        '<div class="build-sub-head"><h4>' + icon('layers') + ' 仆从装备</h4></div>' + minionGearHtml(state);
    } else {
      body = '<p class="build-note">' + icon('info') + ' 选择仆从后可配置训练星级、缰绳、协同被动与仆从装备；未选择时这些字段不进入引擎。仆从数据来自 MinionData。</p>';
    }
    return '<section class="glass build-sub" id="sec-build-minion" aria-label="仆从">' +
      '<div class="build-sub-head"><div><h3>' + icon('star') + ' 仆从</h3><p>仆从被动与装备直接并入玩家属性池。训练星级 1–10 控制被动成长与解锁节点；协同被动与仆从装备全部走引擎既有口径。</p></div>' +
      '<label class="build-field build-field-minion"><span>携带仆从</span><select data-minion-field="id" data-fk="minion-id">' + idOpts + '</select></label></div>' +
      body + '</section>';
  }
  function buildBody(state) {
    var gb = state.gearBuild;
    return '<div data-live="plan-build">' + buildGenBar(state) + (gb ? buildGearLayout(state) : buildEmpty()) +
      (gb ? gemsSection(state) : '') + runesSection(state) + minionSection(state) + '</div>';
  }

  function heroInner(state) {
    var res = App.res, r = res && res.r, cls = D.CLASSES[state.cls];
    var head = '<div class="hero-top"><div class="hero-id">' +
      '<span class="hero-crest" style="--crest:' + esc(cls.color || '#D6E7B4') + '">' + icon(cls.crest || 'logo') + '</span>' +
      '<div class="hero-txt"><p class="eyebrow">当前构筑 · 周期口径 DPS</p>' +
      '<h2 class="hero-name">' + esc(cls.name) + ' <small>' + esc(cls.tagline || '') + '</small></h2>';
    if (!r) {
      return head + '<div class="hero-dps is-empty"><strong data-live="heroDps">—</strong><span class="hero-dps-unit">DPS</span></div></div></div>' +
        '<div class="hero-body">' + noResult(state) + '</div></section>';
    }
    var d = r;
    var counts = M.legendCounts(state);
    var talentsPts = M.talentPoints(state);
    var activeSkills = ['basic', 'strong', 'special1', 'special2'].filter(function (k) { return state.skills[k]; }).length;
    return head +
      '<div class="hero-dps"><strong data-live="heroDps" aria-live="polite">' + DL.fmtWan(d.dps) + '</strong><span class="hero-dps-unit">DPS</span><span class="hero-dps-exact">' + DL.fmtInt(Math.round(d.dps)) + ' / s</span></div>' +
      '<div class="hero-tags"><span class="chip"><b>' + activeSkills + '</b> 技能在槽</span><span class="chip"><b>' + talentsPts + '</b>/70 天赋</span><span class="chip"><b>' + state.legendaries.length + '</b> 传奇</span><span class="chip"><b>' + DL.fmtDist(state.scenario.dist) + '</b> 距离</span></div>' +
      '</div></div>' +
      '<div class="hero-aside">' +
        '<div class="hero-aside-item"><span>周期总伤</span><strong>' + DL.fmtWan(d.total) + '</strong><em>' + DL.fmtInt(d.total) + '</em></div>' +
        '<div class="hero-aside-item"><span>每轮伤害</span><strong>' + DL.fmtWan(d.dmgPerCycle) + '</strong><em>' + DL.fmtNum(d.perCyclePct, 1) + '% 武器伤害</em></div>' +
        '<div class="hero-aside-item"><span>轮转周期</span><strong>' + DL.fmtNum(d.cycle, 3) + 's</strong><em>普攻间隔 ' + DL.fmtNum(d.basicInterval, 3) + 's</em></div>' +
        '<div class="hero-aside-item ' + (d.killTime != null ? 'is-ok' : '') + '"><span>击杀时间</span><strong>' + (d.killTime != null ? DL.fmtSec(d.killTime) : '未击杀') + '</strong><em>' + (d.kills ? '击杀 ' + d.kills + ' 个' : '敌方 HP 未被击穿') + '</em></div>' +
      '</div>' +
      '</div>' +
      '<div class="hero-metrics" data-live="plan-metrics">' + ui.summaryCards(d) + '</div>' +
      '<div class="hero-foot">' + ui.simSummary(d, res.cfg) + resultFoot(res) + '</div>';
  }
  function heroSection(state) {
    return '<section class="glass hero-panel" data-live="plan-hero" aria-label="当前构筑摘要">' + heroInner(state) + '</section>';
  }

  var viewPlan = (views.plan = {
    id: 'plan', label: '方案中心', short: '方案中心', icon: 'sliders', kicker: 'BUILD WORKBENCH',
    render: function (state) {
      var tab = planTabId();
      var anchors = ui.anchors([{ id: 'sec-gear', label: '面板' }, { id: 'sec-skills', label: '技能槽' }, { id: 'sec-talents', label: '天赋' }, { id: 'sec-legends', label: '传奇' }, { id: 'sec-library', label: '方案库' }]);
      var panelBody = '<div data-live="plan-panel">' + anchors +
        sectionHead('sec-gear', '面板属性', '全属性逐数值手输：武器、主属性、暴击、元素/类型伤、对各类条件伤、资源与冷却。单位直接写在输入框后；非法值会被夹回合法区间。', '<span class="sec-note">' + M.GEAR_FIELDS.length + ' 项属性 · 改完自动重算</span>') +
        '<div data-live="plan-gear">' + ui.gearPanel(state) + '</div>' +
        '<section class="sec" id="sec-skills">' + sectionHead('', '技能槽', '四个槽位：普通攻击 / 强力攻击 / 特殊技能 1 / 特殊技能 2；允许空槽（空槽不施放、不耗蓝）。技能等级 1–36 线性影响倍率，同时影响蓝耗。',
          '<button type="button" class="btn btn-sm btn-ghost" data-action="goto" data-href="#/allocate" data-fk="go-alloc">去配点台看边际 →</button>') +
          '<div data-live="plan-skills">' + ui.skillSlots(state) + '</div></section>' +
        '<section class="sec" id="sec-talents">' + sectionHead('', '天赋', '9 行 × 5 节点，每节点最多 6 点；10 / 30 / 60 点为专精行（互斥三选一），总上限 70 点。行门槛、点满、互斥与上限由 model 实时校验，按钮会说明不可点的原因。',
          '<button type="button" class="btn btn-sm btn-ghost" data-action="tal-clear" data-fk="tal-clear">清空天赋</button><button type="button" class="btn btn-sm btn-ghost" data-action="goto" data-href="#/optimize" data-fk="go-opt">去最优台试算 →</button>') +
          '<div data-live="plan-talent">' + ui.talentTree(state, { mode: 'plan' }) + '</div></section>' +
        '<section class="sec" id="sec-legends">' + sectionHead('', '传奇装备', '按当前职业过滤，按槽位分组；搜索命中名称、槽位、效果与内部 id。四档置信徽标区分「已折算 / 官方口径 / 机制 / 未建模」，避免把展示文案误当已计入的伤害。',
          '<button type="button" class="btn btn-sm btn-ghost" data-action="legend-clear" data-fk="legend-clear">' + icon('trash') + ' 清空已选</button>') +
          '<div class="legend-toolbar"><span class="legend-count" data-live="plan-legend-count" aria-live="polite">' + legendCountInner(state) + '</span>' +
          '<span class="legend-searchwrap">' + icon('search') + '<input type="search" class="legend-search" data-legend-search data-fk="legend-search" placeholder="搜索传奇：名称 / 槽位 / 效果 / 关键词" aria-label="搜索传奇装备" value="' + esc((App.ui && App.ui.legendQuery) || '') + '" autocomplete="off"><button type="button" class="btn btn-sm btn-ghost legend-clear-q" data-action="legend-search-clear" data-fk="legend-q-clear" aria-label="清除传奇搜索">' + icon('x') + '</button></span></div>' +
          LEGEND_TIP +
          '<div data-live="plan-legends">' + ui.legendPanel(state, (App.ui && App.ui.legendQuery) || '') + '</div></section>' +
        '<section class="sec" id="sec-library">' + sectionHead('', '方案库', '当前方案自动保存在本机；方案库可存最多 40 份命名快照（存 / 读 / 覆盖 / 导出 / 导入），不联网、不上传。',
          '<button type="button" class="btn btn-sm btn-soft" data-action="plan-save" data-fk="lib-save-top">' + icon('save') + ' 保存当前方案</button>') +
          '<div class="glass lib-card" data-live="plan-library">' + libraryInner(state) + '</div></section>' +
        '</div>';
      return '<div class="view view-plan" data-view="plan">' +
        pageHead('BUILD WORKBENCH · 方案中心', '方案中心', '逐数值手输面板、四槽技能、70 点天赋与传奇装备；也可以在「构筑装备」里一键生成 12 件装备、编辑词条 / 稀有度 / 装等 / 传奇身份，并配置宝石、符文 6 槽与仆从。任何改动 140ms 防抖后由引擎重算，并自动保存到本机。',
          '<button type="button" class="btn btn-ghost" data-action="goto" data-href="#/diagnose/overview" data-fk="go-diag">' + icon('activity') + ' 去诊断台</button>') +
        schemeBar(state) +
        planTabBar(tab) +
        heroSection(state) +
        (tab === 'build' ? buildBody(state) : panelBody) +
        '</div>';
    },
    mounted: function (root, state) {
      planApplyLegendFilter(root, state);
      planScrollPending(root);
    },
    patch: function (root, state, stage) {
      stage = stage || 'state';
      if (stage === 'build') {
        var bb = $('[data-live="plan-build"]', root);
        if (bb) { var tmp = document.createElement('div'); tmp.innerHTML = buildBody(state); if (tmp.firstChild) bb.innerHTML = tmp.firstChild.innerHTML; }
      }
      if (stage === 'talents') { var tl = $('[data-live="plan-talent"]', root); if (tl) tl.innerHTML = ui.talentTree(state, { mode: 'plan' }); }
      if (stage === 'skills') { var sk = $('[data-live="plan-skills"]', root); if (sk) sk.innerHTML = ui.skillSlots(state); }
      if (stage === 'scenario') { /* 方案中心不渲染场景编辑，只更新摘要 */ }
      if (stage === 'legends') { var lg = $('[data-live="plan-legends"]', root); if (lg) lg.innerHTML = ui.legendPanel(state, (App.ui && App.ui.legendQuery) || ''); }
      if (stage === 'library') { var lb = $('[data-live="plan-library"]', root); if (lb) lb.innerHTML = libraryInner(state); }
      var hero = $('[data-live="plan-hero"]', root);
      if (hero) hero.innerHTML = heroInner(state);
      if (stage === 'legend' || stage === 'legends' || stage === 'state' || stage === 'result' || stage === 'busy' || stage === 'all') planApplyLegendFilter(root, state);
    }
  });

  /* 给 app.js 复用生成口径，避免 UI 与生成器各写一份默认值 */
  viewPlan.buildGen = buildGenState;

  /* 方案中心锚点滚动（在 hash 路由下不用 #sec-*；这里直接平滑滚动 + 不写 hash） */
  function planScrollPending(root) {
    if (!App.ui || !App.ui.scrollTo) return;
    var id = App.ui.scrollTo;
    App.ui.scrollTo = '';
    setTimeout(function () { scrollToSec(root, id); }, 30);
  }
  function scrollToSec(root, id) {
    var el = root && root.querySelector('#sec-' + id);
    if (!el) el = root && root.querySelector('#sec-' + id);
    if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* =====================================================================
   * 2. 诊断台
   * ===================================================================== */
  function simGeomOn(res) { var sim = res && res.r && res.r.sim; return !!(sim && sim.active); }
  function diagCaliberNote(res) {
    if (!res || !res.r || simGeomOn(res)) return '';
    return '<div class="oldcal-banner" role="status" data-oldcal="1">' + icon('alert') + '<div><strong>旧口径 · 不含距离与范围门控</strong><span>当前场景未启用距离门控（或 dist 为空）：DPS 与技能轴不应用 1.0.5 几何判定，也不产生 noTarget /「需再近」归因。打开场景中的「距离与范围门控」可查看超射程停施放的真实结果。</span></div></div>';
  }
  /* 按 engine 的几何门控口径反推「需再近多少米」：T0/5 单半径；T2 用施放半径；T3/4 双半径含我r；T9 线宽 +0.5。 */
  function skillGeomHint(state, id, res) {
    if (res && res.r && !simGeomOn(res)) return '';
    var g = (D.SKILL_GEOM || {})[id]; if (!g || g.targeting == null) return '';
    var sc = state.scenario, er = sc.enemySize != null ? Number(sc.enemySize) : 0.5, pr = sc.playerSize != null ? Number(sc.playerSize) : 0.5;
    var T = Number(g.targeting), d = Number(sc.dist) || 0, maxD = null, formula = '';
    if (T === 0 || T === 5 || T === 2) { maxD = 1.1 * ((+g.range || 0) + er); formula = '1.1×(Range+敌r)'; }
    else if (T === 3) { maxD = 1.1 * ((+g.range || 0) + er + pr); formula = '1.1×(Range+敌r+我r)'; }
    else if (T === 4) { maxD = 1.1 * ((+g.aoe || 0) + er + pr); formula = '1.1×(AOE+敌r+我r)'; }
    else if (T === 9) { maxD = 1.1 * ((+g.range || 0) + 0.5 + er); formula = '1.1×((Range+0.5)+敌r)'; }
    if (maxD == null) return '';
    if (T === 2) {
      var hitD = 1.1 * ((+g.aoe || 0) + er);
      if (d > hitD + 1e-9) return '需再近 ' + DL.fmtNum(d - hitD, 2) + 'm 才能命中范围（当前 ' + DL.fmtNum(d, 2) + 'm > 命中上限 ' + DL.fmtNum(hitD, 2) + 'm = 1.1×(AOE+敌r)）';
      return '';
    }
    if (d > maxD + 1e-9) return '需再近 ' + DL.fmtNum(d - maxD, 2) + 'm（当前 ' + DL.fmtNum(d, 2) + 'm > 施放上限 ' + DL.fmtNum(maxD, 2) + 'm = ' + formula + '）';
    return '';
  }
  /* ---- 快照 / 瓶颈 / 提升票 / 法力曲线（故事 2 整改） ---- */
  function diagResNow(res) {
    var r = res && res.r; if (!r) return null;
    var geomOn = simGeomOn(res), sc = App.state.scenario;
    return {
      dps: r.dps || 0, total: r.total || 0, avgMana: r.avgMana || 0,
      manaSpent: r.manaSpent || 0, manaGained: r.manaGained || 0,
      kills: r.kills || 0, killTime: r.killTime != null ? r.killTime : null,
      noT: geomOn ? Object.keys(r.noTarget || {}).reduce(function (n, k) { return n + (r.noTarget[k] || 0); }, 0) : 0,
      geomOn: geomOn, dist: sc.dist, enemyCount: sc.enemyCount, duration: sc.duration,
      elite: !!sc.enemyElite, vuln: sc.vulnUptime, hp: sc.enemyHp
    };
  }
  function diagSig(state, res) {
    if (!res || !res.r) return '';
    /* 用完整引擎输入（含装备 / 技能 / 天赋 / 场景 / 门控开关）做签名：任何影响 simulate 的改动都会让旧快照判 stale。 */
    try { return JSON.stringify(res.cfg || null); } catch (e) { return ''; }
  }
  function diagBottles(r, state, res) {
    var out = [], sc = state.scenario, geomOn = simGeomOn(res);
    if (!r) return out;
    if (geomOn) {
      var noT = 0, parts = [];
      Object.keys(r.noTarget || {}).forEach(function (k) {
        var n = r.noTarget[k] || 0; if (!n) return; noT += n;
        var h = skillGeomHint(state, k, res);
        parts.push(friendly(state, k) + ' ' + n + ' 次' + (h ? '（' + h + '）' : ''));
      });
      if (noT > 0) out.push({ key: 'range', label: '射程 / 范围（几何门控）', body: '当前距离 ' + DL.fmtDist(sc.dist) + '：' + parts.join('；') + '。', action: 'goto', href: '#/diagnose/timeline', actionLabel: '去技能轴看 noTarget 与空窗' });
    }
    var avgM = Number(r.avgMana) || 0;
    var manaOnKill = Number(r.agg && r.agg.manaOnKill) || 0;
    if (avgM < 0.2999) out.push({ key: 'mana', label: '法力（资源）', body: '平均剩余法力仅 ' + DL.fmtPct(avgM * 100, 1) + '（低于 30% 阈值）：窗口蓝耗 ' + DL.fmtInt(r.manaSpent) + ' / 回蓝 ' + DL.fmtInt(r.manaGained) + (r.kills ? '，击杀 ' + r.kills + ' 个' : '，窗口未击杀') + '。', action: 'diag-focus', target: '[data-curve="mana"]', actionLabel: '看当前法力曲线' });
    if (manaOnKill > 0 && !(r.kills > 0)) out.push({ key: 'kill', label: '击杀回蓝（未生效）', body: '本构筑 <code>agg.manaOnKill = ' + DL.fmtNum(manaOnKill, 1) + '</code>，但窗口内 <code>r.kills = ' + (r.kills || 0) + '</code>（HP ' + DL.fmtInt(sc.enemyHp) + ' 未被击穿，<code>killTime = ' + (r.killTime != null ? DL.fmtSec(r.killTime) : 'null') + '</code>）→ <code>killEffect()</code> 未触发，<code>manaGained</code> 不含击杀回蓝。', action: 'diag-focus', target: '[data-curve="mana"]', actionLabel: '看法力曲线与击杀时刻' });
    var gap = rhythmGap(r);
    if (gap.n > 0 && (Number(sc.duration) || 0) >= 5) {
      if (gap.max > 2.0001) out.push({ key: 'rhythm', label: '节奏（施放空窗）', body: '最长空窗 <b>' + DL.fmtNum(gap.max, 2) + 's</b>：' + DL.fmtNum(gap.a, 2) + 's → ' + DL.fmtNum(gap.b, 2) + 's 无任何造成伤害的施放（窗口 ' + sc.duration + 's，共 ' + gap.n + ' 次伤害类事件）。', action: 'goto', href: '#/diagnose/timeline', actionLabel: '去技能轴看空窗时刻' });
    } else if (gap.n === 0 && geomOn) {
      out.push({ key: 'rhythm', label: '节奏（整场无伤害事件）', body: '窗口内没有任何伤害类事件（<code>events</code> 为空或仅增益施放）；若 noTarget 已列出全部施放，请先处理射程 / 范围门控。', action: 'goto', href: '#/diagnose/timeline', actionLabel: '去技能轴核对事件与空窗' });
    }
    var bu = r.buffUptime || {}, over = Object.keys(bu).filter(function (k) { return Number(bu[k]) > 1.0005; });
    if (over.length) out.push({ key: 'buff', label: '增益覆盖（层叠 >100%）', body: over.map(function (k) { return esc(friendly(state, k)) + ' 平均同时生效 <b>×' + DL.fmtNum(bu[k], 2) + '</b>'; }).join('；') + '。<code>buffUptime</code> 按 Σ生效段 ÷ 窗口累加，可 &gt;100%，不截断。', action: 'goto', href: '#/diagnose/states', actionLabel: '去状态轴看堆叠区间' });
    return out;
  }
  function rhythmGap(r) {
    var evs = (r.events || []).filter(function (e) { return e.kind !== 'buff'; }).sort(function (a, b) { return a.t - b.t; });
    if (!evs.length) return { n: 0, max: 0, a: 0, b: 0 };
    var max = 0, a = 0, b = 0, prev = 0;
    evs.forEach(function (e) { var g = e.t - prev; if (g > max) { max = g; a = prev; b = e.t; } prev = e.t; });
    return { n: evs.length, max: max, a: a, b: b };
  }
  function diagSnapFrom(cur, state, res) {
    var bn = diagBottles(res.r, state, res).map(function (b) { return b.key; });
    return Object.assign({ sig: diagSig(state, res), at: new Date(), bn: bn, locked: false }, cur, { sceneSig: diagSceneSig(res) });
  }
  function diagSceneSig(res) {
    var sim = res && res.cfg && res.cfg.sim;
    return sim ? JSON.stringify(sim) : '';
  }
  function diagEnsureSnap(state, res) {
    if (!res || !res.r) return null;
    if (!App.ui) App.ui = {};
    var sig = diagSig(state, res);
    var s = App.ui.diagSnap;
    /* 未锁定：同场景改构筑保留基线以便出 Δ；场景一变自动重设基线（不跨场景假比）。 */
    if (!s || (!s.locked && s.sig !== sig && s.sceneSig !== diagSceneSig(res))) App.ui.diagSnap = diagSnapFrom(diagResNow(res), state, res);
    return App.ui.diagSnap;
  }
  function hmsTxt(d) { function p(n) { return n < 10 ? '0' + n : '' + n; } return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
  function diagDiff(snap, cur) {
    var out = [];
    if (!!snap.geomOn !== !!cur.geomOn) out.push('距离门控 ' + (snap.geomOn ? '开' : '关') + ' → ' + (cur.geomOn ? '开' : '关'));
    else if (snap.geomOn && Number(snap.dist) !== Number(cur.dist)) out.push('距离 ' + DL.fmtNum(snap.dist, 2) + 'm → ' + DL.fmtNum(cur.dist, 2) + 'm');
    if (Number(snap.enemyCount) !== Number(cur.enemyCount)) out.push('敌人数 ' + snap.enemyCount + ' → ' + cur.enemyCount);
    if (Number(snap.hp) !== Number(cur.hp)) out.push('HP ' + DL.fmtInt(snap.hp) + ' → ' + DL.fmtInt(cur.hp));
    if (Number(snap.duration) !== Number(cur.duration)) out.push('时长 ' + snap.duration + 's → ' + cur.duration + 's');
    if (!!snap.elite !== !!cur.elite) out.push('精英 ' + (snap.elite ? '是' : '否') + ' → ' + (cur.elite ? '是' : '否'));
    if (Number(snap.vuln) !== Number(cur.vuln)) out.push('易伤 ' + snap.vuln + '% → ' + cur.vuln + '%');
    return out;
  }
  function manaCurveSvg(r) {
    var mt = r.manaTimeline || [], mmax = Number(r.agg && r.agg.manaMax) || 1;
    var dur = Math.max(1, Number(App.state.scenario.duration) || mt.length || 1);
    var mk = Number(r.agg && r.agg.manaOnKill) || 0;
    var killTxt = r.killTime != null ? ('击杀时刻 ' + DL.fmtSec(r.killTime) + '（kills=' + (r.kills || 0) + '）') : ('窗口内未击杀（kills=' + (r.kills || 0) + '；killTime=null）');
    if (!mt.length) return '<div class="mana-curve" data-curve="mana" data-mana-points="0"><p class="muted">manaTimeline 为空：窗口内没有法力采样。</p></div>';
    var W = 520, H = 120, pad = 8;
    var pts = mt.map(function (v, i) {
      var x = pad + (i + 1) / mt.length * (W - 2 * pad);
      var y = pad + (1 - Math.max(0, Math.min(1, v / mmax))) * (H - 2 * pad);
      return [x, y, v];
    });
    var line = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
    var area = line + ' L' + pts[pts.length - 1][0].toFixed(1) + ' ' + (H - pad) + ' L' + pts[0][0].toFixed(1) + ' ' + (H - pad) + ' Z';
    var minI = 0; mt.forEach(function (v, i) { if (Number(v) < Number(mt[minI])) minI = i; });
    var killSvg = '';
    if (r.killTime != null) {
      var kx = pad + Math.min(1, Math.max(0, Number(r.killTime) / dur)) * (W - 2 * pad);
      killSvg = '<line x1="' + kx.toFixed(1) + '" y1="' + pad + '" x2="' + kx.toFixed(1) + '" y2="' + (H - pad) + '" class="mc-kill"/><text x="' + Math.min(W - 96, kx + 4).toFixed(1) + '" y="' + (pad + 11) + '" class="mc-txt">击杀 ' + DL.fmtSec(r.killTime) + '</text>';
    }
    return '<div class="mana-curve" data-curve="mana" data-mana-points="' + mt.length + '" data-mana-min="' + DL.fmtNum(mt[minI] / mmax * 100, 1) + '">' +
      '<svg class="mana-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="法力曲线：每秒采样 ' + mt.length + ' 点，最低 ' + DL.fmtPct(mt[minI] / mmax * 100, 1) + '">' +
        '<line x1="' + pad + '" y1="' + pad + '" x2="' + (W - pad) + '" y2="' + pad + '" class="mc-ceil"/>' +
        '<line x1="' + pad + '" y1="' + (H - pad) + '" x2="' + (W - pad) + '" y2="' + (H - pad) + '" class="mc-axis"/>' +
        '<path d="' + area + '" class="mc-area"/><path d="' + line + '" class="mc-line"/>' + killSvg +
        '<circle cx="' + pts[minI][0].toFixed(1) + '" cy="' + pts[minI][1].toFixed(1) + '" r="3.2" class="mc-dot"/>' +
        '<text x="' + pad + '" y="' + (H - 1) + '" class="mc-txt">0%</text><text x="' + (W - 44) + '" y="' + (pad + 10) + '" class="mc-txt">100%</text>' +
      '</svg>' +
      '<div class="mc-foot"><span>采样 <b>' + mt.length + '</b> 点（每秒 1 点）</span><span>最低 <b>' + DL.fmtPct(mt[minI] / mmax * 100, 1) + '</b>（第 ' + (minI + 1) + ' 秒）</span><span>均值 ' + DL.fmtPct((r.avgMana || 0) * 100, 1) + '</span></div>' +
      '<p class="card-note">' + icon('info') + ' <code>r.manaTimeline</code> 为每秒末的剩余法力绝对值（按 <code>r.agg.manaMax</code> = ' + DL.fmtInt(mmax) + ' 归一绘图）。' + esc(killTxt) + '；击杀回蓝 <code>agg.manaOnKill</code> = ' + DL.fmtNum(mk, 1) + (mk > 0 ? '，<code>killEffect()</code> 只在击杀时把回蓝计入 <code>st.gained</code>。' : '（无击杀回蓝来源）。') + '</p></div>';
  }
  function diagCockpit(state, res) {
    var r = res && res.r; if (!r) return '';
    var snap = diagEnsureSnap(state, res), cur = diagResNow(res);
    var bottles = diagBottles(r, state, res);
    var sig = diagSig(state, res), stale = !!(snap && snap.sig !== sig);
    var cross = !!(snap && snap.sceneSig && snap.sceneSig !== diagSceneSig(res));
    var dDps = cross ? 0 : cur.dps - snap.dps, dPct = (!cross && snap.dps) ? dDps / snap.dps * 100 : 0;
    var dMana = cross ? 0 : (cur.avgMana - snap.avgMana) * 100, dNoT = cross ? 0 : cur.noT - snap.noT;
    var diffs = diagDiff(snap, cur);
    if (stale && !diffs.length && !cross) diffs.push('构筑 / 装备 / 技能变化（非场景）');
    var curKeys = bottles.map(function (b) { return b.key; });
    var newBn = cross ? [] : curKeys.filter(function (k) { return (snap.bn || []).indexOf(k) < 0; });
    var goneBn = cross ? [] : (snap.bn || []).filter(function (k) { return curKeys.indexOf(k) < 0; });
    var bnName = { range: '射程/范围', mana: '法力', kill: '击杀回蓝', rhythm: '节奏', buff: '增益覆盖' };
    var bnChange = '';
    if (cross) {
      bnChange = '<div class="snap-bnchg" data-snap-bnchg="0"><span class="muted">场景已变：不比较旧场景与新场景的瓶颈集合；下方为当前场景的瓶颈卡。</span></div>';
    } else if (stale || newBn.length || goneBn.length) {
      bnChange = '<div class="snap-bnchg" data-snap-bnchg="1">' + (newBn.length ? '<span class="bn-new">新增瓶颈：' + newBn.map(function (k) { return esc(bnName[k] || k); }).join('、') + '</span>' : '') + (goneBn.length ? '<span class="bn-gone">已消除：' + goneBn.map(function (k) { return esc(bnName[k] || k); }).join('、') + '</span>' : '') + (newBn.length || goneBn.length ? '' : '<span class="muted">瓶颈集合未变</span>') + '</div>';
    }
    var sign = function (v) { return (v > 0 ? '+' : '') + v; };
    var snapHtml = '<div class="snap-grid" data-snap-stale="' + (stale ? '1' : '0') + '" data-snap-cross="' + (cross ? '1' : '0') + '" data-snap-dps="' + DL.fmtNum(snap.dps, 1) + '" data-snap-cur-dps="' + DL.fmtNum(cur.dps, 1) + '">' +
      '<div class="snap-cell snap-base"><span class="snap-k">基线快照 · ' + hmsTxt(snap.at) + '</span><strong>' + DL.fmtWan(snap.dps) + ' <em>DPS</em></strong><span class="snap-sub">avgMana ' + DL.fmtPct(snap.avgMana * 100, 1) + ' · noTarget ' + snap.noT + ' · kills ' + snap.kills + ' · ' + (snap.geomOn ? DL.fmtDist(snap.dist) : '旧口径') + ' · ' + snap.enemyCount + ' 敌 · ' + snap.duration + 's</span></div>' +
      '<div class="snap-cell snap-cur"><span class="snap-k">当前结果（' + (cross ? '新场景 · 场景已变' : stale ? '同场景 · 已变化' : '与快照一致') + '）</span><strong>' + DL.fmtWan(cur.dps) + ' <em>DPS</em></strong><span class="snap-sub">avgMana ' + DL.fmtPct(cur.avgMana * 100, 1) + ' · noTarget ' + cur.noT + ' · kills ' + cur.kills + ' · ' + (cur.geomOn ? DL.fmtDist(cur.dist) : '旧口径') + ' · ' + cur.enemyCount + ' 敌 · ' + cur.duration + 's</span></div>' +
      (cross
        ? '<div class="snap-cell snap-delta is-cross" data-snap-cross="1" data-snap-delta=""><span class="snap-k">Δ 对比（当前 − 快照）</span><strong>—</strong><span class="snap-sub">场景已变 · 跨场景不给环比 Δ</span></div>'
        : '<div class="snap-cell snap-delta' + (dDps > 0.0001 ? ' is-up' : dDps < -0.0001 ? ' is-down' : '') + '" data-snap-cross="0" data-snap-delta="' + DL.fmtNum(dDps, 1) + '" data-snap-dpct="' + DL.fmtNum(dPct, 2) + '"><span class="snap-k">Δ 对比（当前 − 快照）</span><strong>' + DL.fmtSignedWan(dDps) + '</strong><span class="snap-sub">' + (dDps === 0 ? '±0.00%' : DL.fmtPct(dPct, 2, true)) + ' · ΔavgMana ' + sign(DL.fmtNum(dMana, 1)) + 'pp · ΔnoTarget ' + sign(dNoT) + '</span></div>') +
      '</div>' +
      '<div class="snap-diff">' + diffs.map(function (x) { return '<span class="diff-chip">' + esc(x) + '</span>'; }).join('') + '<span class="snap-act"><button type="button" class="btn btn-sm btn-primary" data-action="diag-snap" data-fk="diag-snap">' + icon('check') + ' 把当前结果设为快照</button><button type="button" class="btn btn-sm btn-ghost" data-action="diag-rerun" data-fk="diag-rerun">' + icon('refresh') + ' 按当前方案重跑</button></span></div>' +
      (cross ? '<div class="snap-cross" data-snap-cross="1">' + icon('alert') + ' 场景已变：锁定快照仍停在旧场景，<b>跨场景不给环比 Δ</b>；点「把当前结果设为快照」可重设基线。</div>' : '') + bnChange;
    var bnHtml = '<div class="bn-grid" data-bn-count="' + bottles.length + '">' + (bottles.length ? bottles.map(function (b) {
      return '<div class="bn-card" data-bn="' + esc(b.key) + '"><div class="bn-head"><span class="bn-tag">瓶颈</span><strong>' + esc(b.label) + '</strong></div><p>' + b.body + '</p>' +
        '<button type="button" class="linkbtn bn-go" data-action="' + b.action + '" ' + (b.action === 'goto' ? 'data-href="' + esc(b.href) + '"' : 'data-target="' + esc(b.target) + '"') + '>' + esc(b.actionLabel) + ' →</button></div>';
    }).join('') : '<p class="bn-ok" data-bn="none">' + icon('check') + ' 未发现射程 / 法力 / 节奏 / 增益覆盖 / 击杀回蓝瓶颈（阈值：avgMana ≥ 30%、最长施放空窗 ≤ 2s、无 noTarget、无 buffUptime &gt; 100%、已击杀或无击杀回蓝来源）。</p>') + '</div>';
    var tickets = [];
    function add(id, label, hint) { if (!tickets.some(function (x) { return x.id === id; })) tickets.push({ id: id, label: label, hint: hint }); }
    if (curKeys.indexOf('range') >= 0) add('dist', '距离拉近 0.5m 复跑', '保持其他条件不变：看 noTarget 是否下降、DPS 是否回升。');
    if (curKeys.indexOf('mana') >= 0 || curKeys.indexOf('kill') >= 0) add('hp', '敌人 HP 减半复跑', '看窗口内是否出现击杀、击杀回蓝是否被触发（killTime / kills / manaGained / manaTimeline）。');
    if (curKeys.indexOf('mana') >= 0 || curKeys.indexOf('rhythm') >= 0 || curKeys.indexOf('buff') >= 0) add('duration', '窗口延长 30s 复跑', '更长时间观察法力枯竭、循环空窗与增益层叠是否持续。');
    if (cur.geomOn) add('vuln', '易伤 +25pp 对照复跑', '看周期 DPS 对易伤假设的敏感度（只是场景对照，不是实战建议）。');
    var boostHtml = tickets.length ? '<div class="boost-row"><div class="boost-head"><strong>' + icon('zap') + ' 提升票 · 可交互对照</strong><span>点击即改当前场景并同方案复跑，瓶颈卡按新场景重算。场景变化时未锁定快照会自动重设基线（避免跨场景假 Δ）；同场景改构筑才给 ΔDPS 与瓶颈新增 / 消除。</span></div><div class="boost-grid">' + tickets.map(function (t) {
      return '<button type="button" class="boost-btn" data-action="diag-bump" data-bump="' + t.id + '" data-fk="diag-bump-' + t.id + '"><strong>' + esc(t.label) + '</strong><em>' + esc(t.hint) + '</em></button>';
    }).join('') + '</div></div>' : '';
    return '<section class="dash-card diag-cockpit" data-diag-cockpit="1" aria-label="快照、瓶颈与提升"><h3 class="card-h">' + icon('target') + ' 快照 · 瓶颈 · 提升 <span class="card-h-sub">同场景改构筑自动给 Δ 与瓶颈变化；场景一变自动重设基线（锁定后跨场景只提示不可比）</span></h3>' + snapHtml + bnHtml + boostHtml + '</section>';
  }
  function diagTopInner(state) {
    var res = App.res, r = res && res.r;
    if (!r) return '<div class="glass diag-top">' + noResult(state) + '</div>';
    var geomOn = simGeomOn(res);
    var noT = geomOn ? Object.keys(r.noTarget || {}).reduce(function (n, k) { return n + (r.noTarget[k] || 0); }, 0) : 0;
    return '<div class="glass diag-top"><div class="diag-top-main">' +
      '<div class="diag-top-item"><span>当前 DPS · 周期口径' + (geomOn ? '' : ' · 旧口径') + '</span><strong>' + DL.fmtWan(r.dps) + '</strong><em>' + DL.fmtInt(Math.round(r.dps)) + ' / s</em></div>' +
      '<div class="diag-top-item"><span>周期总伤</span><strong>' + DL.fmtWan(r.total) + '</strong><em>' + DL.fmtInt(r.total) + '</em></div>' +
      (geomOn
        ? '<div class="diag-top-item"><span>技能施放 / 未命中</span><strong>' + DL.fmtInt(totalCastsOf(r)) + ' <i>/ ' + DL.fmtInt(noT) + '</i></strong><em>总施放 / 几何门控未命中</em></div>'
        : '<div class="diag-top-item"><span>技能施放</span><strong>' + DL.fmtInt(totalCastsOf(r)) + '</strong><em>总施放 · 旧口径不计未命中</em></div>') +
      '<div class="diag-top-item"><span>模拟窗口</span><strong>' + state.scenario.duration + 's</strong><em>' + (geomOn ? DL.fmtDist(state.scenario.dist) + ' · 敌 r ' + DL.fmtNum(state.scenario.enemySize != null ? state.scenario.enemySize : 0.5, 2) + 'm / 我 r ' + DL.fmtNum(state.scenario.playerSize != null ? state.scenario.playerSize : 0.5, 2) + 'm' : '旧口径 · 不含距离与范围门控') + ' · ' + state.scenario.enemyCount + ' 敌 · ' + (state.scenario.enemyElite ? '精英' : '普通') + ' · ' + DL.fmtInt(state.scenario.enemyHp) + ' HP · 易伤 ' + Math.round(Number(state.scenario.vulnUptime) || 0) + '%</em></div>' +
      '</div>' + diagCaliberNote(res) + '<p class="cal-foot" data-cal-foot="1">' + icon('info') + ' <b>按当前模拟场景逐帧跑出 · 不是某一发的实测值</b>（场景：' + (geomOn ? DL.fmtDist(state.scenario.dist) + '、敌 r ' + DL.fmtNum(state.scenario.enemySize != null ? state.scenario.enemySize : 0.5, 2) + 'm / 我 r ' + DL.fmtNum(state.scenario.playerSize != null ? state.scenario.playerSize : 0.5, 2) + 'm、' : '旧口径 · 不含距离与范围门控、') + state.scenario.enemyCount + ' 敌、' + DL.fmtInt(state.scenario.enemyHp) + ' HP、' + state.scenario.duration + 's、易伤 ' + Math.round(Number(state.scenario.vulnUptime) || 0) + '%、' + (state.scenario.enemyElite ? '精英' : '普通') + '）。固定口径：本页周期结果 = 当前构筑 + 当前场景输入下 <code>E.simulate(cfg)</code> 的逐事件期望；<b>周期 DPS = 周期总伤 ÷ 模拟时长</b>；不是面板值、不是单发期望、也不是一次随机实测。单发验算见 <button type="button" class="linkbtn" data-action="goto" data-href="#/diagnose/single">诊断台 · 单发验算</button>，口径差异见验算台「单跳 vs 周期」。</p>' + resultFoot(res) + '</div>';
  }
  function totalCastsOf(r) {
    var n = 0, bd = r.breakdown || {};
    Object.keys(bd).forEach(function (id) { n += bd[id].casts || 0; });
    return n;
  }
  function subTabs(active) {
    return '<nav class="subtabs" role="tablist" aria-label="诊断台子页">' + SUB_TABS.map(function (t) {
      var on = t.id === active;
      return '<a role="tab" class="subtab' + (on ? ' is-on' : '') + '" href="#/diagnose/' + t.id + '" aria-selected="' + (on ? 'true' : 'false') + '" data-action="goto" data-href="#/diagnose/' + t.id + '">' + icon(t.icon) + '<span><strong>' + esc(t.label) + '</strong><em>' + esc(t.hint) + '</em></span></a>';
    }).join('') + '</nav>';
  }
  function scnSection(state) {
    return '<section class="sec sec-scn">' + sectionHead('', '场景输入', '距离与敌人参数进入几何门控与对敌乘区；改场景同方案即刻重算，不改变天赋 / 装备。',
      '<button type="button" class="btn btn-sm btn-ghost" data-action="scn-reset" data-fk="scn-reset">恢复默认场景</button>') +
      '<div class="glass scn-card" data-live="scn-panel">' + ui.scenarioPanel(state) + '</div></section>';
  }

  /* ---- 总览 ---- */
  function breakdownRows(state, r) {
    var bd = r.breakdown || {}, total = r.total || 0, cmap = skillColorMap(r);
    var rows = Object.keys(bd).map(function (id) {
      var b = bd[id] || {}, sk = M.skillDef(state.cls, id);
      return { id: id, name: sk ? sk.name : friendly(state, id), ele: sk ? sk.ele : '', kind: sk ? sk.type : '', dmg: b.dmg || 0, casts: b.casts || 0, hits: b.hits || 0, crit: b.crit || 0, noT: (r.noTarget || {})[id] || 0, color: cmap[id] };
    });
    rows.sort(function (a, b) { return b.dmg - a.dmg; });
    rows.forEach(function (row, i) { row.idx = i + 1; });
    return rows;
  }
  function dpsChart(r, state) {
    var tl = r.timeline || [];
    if (!tl.length) return ui.empty({ icon: 'activity', title: '模拟窗口太短', desc: '把场景时长调大（≥ 5 秒）后这里会出现逐秒伤害曲线。' });
    var max = 0, sum = 0;
    tl.forEach(function (v) { if (v > max) max = v; sum += v; });
    if (max <= 0) {
      var geomOn = state ? simGeomOn(App.res) : true;
      var casts = totalCastsOf(r), noT = geomOn ? Object.keys(r.noTarget || {}).reduce(function (n, k) { return n + (r.noTarget[k] || 0); }, 0) : 0;
      var title = casts === 0 ? '整场零施放' : (noT > 0 ? '整场零伤害：全部施放被几何门控拒绝' : '整场零伤害');
      var desc = casts === 0
        ? '窗口内没有产生任何施放记录：检查技能槽、施法条件（起手 / 循环）与场景时长。'
        : (noT > 0
          ? '共 ' + casts + ' 次施放，其中 ' + noT + ' 次因距离 / 体型不满足 1.0.5 几何门控被拒绝（不产生事件与伤害）：' + Object.keys(r.noTarget).map(function (k) { return friendly(state, k) + ' ' + r.noTarget[k] + ' 次'; }).join(' · ') + '。把「距离」拉近或恢复默认场景即可看到对照。'
          : '有施放但没有任何伤害落地：检查技能是否被条件跳过、目标是否已被击杀，或场景假设。');
      return ui.empty({ icon: 'alert', title: title, desc: desc, actions: '<button type="button" class="btn btn-sm btn-primary" data-action="focus-scn" data-fk="focus-scn">去场景调距离</button> <button type="button" class="btn btn-sm" data-action="goto" data-href="#/plan" data-fk="go-plan">回配装调技能</button> <button type="button" class="btn btn-sm" data-action="scn-reset" data-fk="scn-reset-empty">恢复默认场景</button>' });
    }
    var avg = sum / tl.length;
    var bars = tl.map(function (v, i) {
      var h = Math.max(0.8, Math.min(100, v / max * 100));
      return '<span class="dbar' + (v <= 0 ? ' is-zero' : '') + '" style="height:' + h.toFixed(1) + '%" title="' + (i) + '–' + (i + 1) + 's：' + DL.fmtWan(v) + '（' + DL.fmtInt(v) + '）"></span>';
    }).join('');
    var avgPos = Math.min(100, Math.max(0, avg / max * 100));
    var rowsHtml = tl.map(function (v, i) { return '<tr><td>' + i + '–' + (i + 1) + 's</td><td class="num">' + DL.fmtInt(v) + '</td><td class="num">' + pctStr(v, max) + '</td></tr>'; }).join('');
    var calNote = state && !simGeomOn(App.res) ? '<p class="chart-cal-note">' + icon('alert') + ' 口径：<b>旧口径 · 不含距离与范围门控</b>（几何门控未启用，本曲线不含超射程停施放与 noTarget）</p>' : '';
    return '<div class="dchart-wrap">' + calNote +
      '<div class="dchart" role="img" aria-label="每秒伤害柱状图：' + tl.length + ' 个 1 秒区间，峰值 ' + DL.fmtInt(max) + '，均值 ' + DL.fmtInt(avg) + '">' +
        '<div class="dchart-grid"><span style="bottom:100%">' + DL.fmtWan(max) + '</span><span style="bottom:' + avgPos.toFixed(1) + '%">均值 ' + DL.fmtWan(avg) + '</span></div>' +
        '<div class="dchart-avg" style="bottom:' + avgPos.toFixed(1) + '%" aria-hidden="true"></div>' +
        '<div class="dchart-bars">' + bars + '</div>' +
      '</div>' +
      '<div class="dchart-x"><span>0s</span><span>' + Math.round(tl.length / 2) + 's</span><span>' + tl.length + 's</span></div>' +
      '<p class="chart-note">' + icon('info') + ' 每个柱为 1 秒区间的期望伤害；虚线为该区间均值（' + DL.fmtWan(avg) + '），不等于右上角周期 DPS 的「总伤 ÷ 秒数」口径（' + DL.fmtWan(r.dps) + '）。单位：伤害 万/亿 · 时间 s · 距离 m · 速度 m/s · DPS 为 伤害/s。</p>' +
      '<details class="chart-table"><summary>查看逐秒数据表（' + tl.length + ' 行）</summary><div class="tbl-wrap"><table class="tbl"><thead><tr><th>区间</th><th class="num">期望伤害</th><th class="num">占峰值</th></tr></thead><tbody>' + rowsHtml + '</tbody></table></div></details>' +
      '</div>';
  }
  function buffLabel(state, src) { return friendly(state, src); }
  function buffOverview(r, state) {
    var bu = r.buffUptime || {}, ba = r.buffAvg || {};
    var ukeys = Object.keys(bu), akeys = Object.keys(ba);
    var uptimeHtml;
    if (!ukeys.length) uptimeHtml = ui.empty({ icon: 'layers', title: '未追踪到增益覆盖', desc: '当前构筑在模拟窗口内没有产生带有持续时间的增益（buffUptime 为空）。' });
    else {
      var overNames = [];
      uptimeHtml = '<div class="uptime-list">' + ukeys.map(function (k) {
        var raw = Math.max(0, Number(bu[k]) || 0), over = raw > 1.0005, col = colorAt(ukeys.indexOf(k) + 1);
        if (over) overNames.push(buffLabel(state, k));
        return '<div class="uptime-row' + (over ? ' is-over' : '') + '" data-src="' + esc(k) + '"><div class="uptime-head"><span class="uptime-name"><i class="dot" style="background:' + col + '"></i>' + esc(buffLabel(state, k)) + ' <code class="code-sm">' + esc(k) + '</code>' + (over ? ' <span class="over-tag">平均 ×' + DL.fmtNum(raw, 2) + ' 层</span>' : '') + '</span><strong class="num">' + (over ? DL.fmtNum(raw, 2) + '× <em>等效 ' + DL.fmtPct(raw * 100, 1) + '</em>' : DL.fmtPct(raw * 100, 1)) + '</strong></div>' +
          '<div class="bar"><i style="width:' + Math.min(100, raw * 100).toFixed(1) + '%;background:' + col + '"></i></div></div>';
      }).join('') + '</div>' +
        (overNames.length ? '<p class="over-note">' + icon('info') + ' <b>' + esc(overNames.join('、')) + '</b> 的 buffUptime 超过 100%：表示模拟窗口内同一来源的多次 / 重叠施加被累加（平均同时生效实例数 > 1），不是错误也没有截断为 100%；到「状态轴」可看到每次施加的独立区间与堆叠层数。</p>' : '');
    }
    var avgHtml;
    if (!akeys.length) avgHtml = '<p class="muted">没有按覆盖时长加权的增益（buffAvg 为空）。</p>';
    else avgHtml = '<div class="avgchips">' + akeys.map(function (k) {
      var v = Number(ba[k]) || 0;
      return '<span class="avgchip"><em>' + esc(AVG_LABELS[k] || ('buffAvg.' + k)) + '</em><strong class="num">+' + DL.fmtNum(v, 2) + '</strong></span>';
    }).join('') + '</div>';
    return '<div class="dash-grid">' +
      '<div class="uptime-block"><h3 class="card-h">' + icon('layers') + ' 增益覆盖（buffUptime）</h3>' + uptimeHtml +
        '<p class="card-note">按「该来源生效段时长之和 ÷ 模拟窗口」计算 = 平均同时生效实例数；同源重叠 / 多实例累加，可大于 100%（×N），不截断；可对照「状态轴」查看每次施加区间。</p></div>' +
      '<div class="uptime-block"><h3 class="card-h">' + icon('chart') + ' 平均覆盖加成（buffAvg）</h3>' + avgHtml +
        '<p class="card-note">即「按覆盖时长加权的平均加成」= Σ(加成值×生效时长) ÷ 窗口；不是把峰值加成直接叠满，数值可 &gt; 1（如暴击率加成按百分点计），百分比数值与面板同单位。</p></div>' +
      '</div>';
  }
  function resourcesCard(r, state) {
    var vulnModel = Number(r.vulnUptimeModel) || 0, vulnActual = Number(r.vulnUptimeActual) || 0;
    var geomOn = simGeomOn(App.res);
    var noT = geomOn ? Object.keys(r.noTarget || {}).reduce(function (n, k) { return n + (r.noTarget[k] || 0); }, 0) : 0;
    var noTxt = noT ? Object.keys(r.noTarget || {}).map(function (k) { var h = skillGeomHint(state, k, App.res); return friendly(state, k) + ' ' + r.noTarget[k] + ' 次' + (h ? '（' + h + '）' : ''); }).join(' · ') : '全部施放命中（无几何门控损失）';
    var noTRow = geomOn
      ? '<div><dt>未命中施放（noTarget）</dt><dd><strong class="' + (noT ? 'warn-text' : '') + '">' + DL.fmtInt(noT) + ' 次</strong><em>' + esc(noTxt) + '</em></dd></div>'
      : '<div><dt>距离门控</dt><dd><strong>旧口径</strong><em>不含距离与范围门控（未应用 1.0.5 几何判定，noTarget 不启用）</em></dd></div>';
    var mkMana = Number(r.agg && r.agg.manaOnKill) || 0;
    var killManaTxt = mkMana > 0
      ? (r.kills > 0 ? '已触发 ' + r.kills + ' 次（理论上限 ' + DL.fmtInt(r.kills * mkMana) + '，实际受法力上限截断）；首次击杀 ' + DL.fmtSec(r.killTime) : '未触发：窗口内 kills=0（killTime=' + (r.killTime != null ? DL.fmtSec(r.killTime) : 'null') + '），killEffect() 未被调用 → manaGained 不含击杀回蓝')
      : (r.kills > 0 ? '本构筑没有击杀回蓝来源（agg.manaOnKill=0）；窗口内击杀 ' + r.kills + ' 个' : '本构筑没有击杀回蓝来源（agg.manaOnKill=0），窗口内也未击杀');
    var killManaRow = '<div><dt>击杀回蓝（killEffect）</dt><dd><strong>' + (mkMana > 0 ? '每次 +' + DL.fmtNum(mkMana, 1) : '无来源') + '</strong><em>' + esc(killManaTxt) + (r.hotUptime ? '；护腿 HoT 覆盖 ' + DL.fmtPct((r.hotUptime || 0) * 100, 1) : '') + '</em></dd></div>';
    return '<div class="dash-grid dash-grid-2">' +
      '<div class="res-block"><h3 class="card-h">' + icon('droplet') + ' 法力与目标</h3><dl class="kv-list">' +
        '<div><dt>平均剩余法力</dt><dd><strong>' + DL.fmtPct((r.avgMana || 0) * 100, 1) + '</strong><em>时间平均占法力上限比例</em></dd></div>' +
        '<div><dt>蓝耗 / 回蓝</dt><dd><strong>' + DL.fmtInt(r.manaSpent) + ' <i>/</i> ' + DL.fmtInt(r.manaGained) + '</strong><em>窗口内累计（模拟值）</em></dd></div>' +
        killManaRow +
        '<div><dt>击杀时间</dt><dd><strong>' + (r.killTime != null ? DL.fmtSec(r.killTime) : '未击杀') + '</strong><em>' + (r.kills ? '击杀 ' + r.kills + ' 个' : '当前敌方 HP ' + DL.fmtInt(r.targetMax || state.scenario.enemyHp) + ' 未被击穿') + '</em></dd></div>' +
        '<div><dt>易伤覆盖</dt><dd><strong>模型 ' + DL.fmtPct(vulnModel * 100, 1) + ' <i>/</i> 实测 ' + DL.fmtPct(vulnActual * 100, 1) + '</strong><em>模型 = 场景输入假设；实测 = 模拟中实际施加的覆盖</em></dd></div>' +
        noTRow +
        '<div><dt>敌方基础暴击减伤</dt><dd><strong>' + DL.fmtPct((r.critDR || 0) * 100, 1) + '</strong><em>场景输入 critDR；进暴击区 1 + 暴伤 × (1 − critDR)</em></dd></div>' +
      '</dl>' + manaCurveSvg(r) + '</div>' +
      '<div class="res-block"><h3 class="card-h">' + icon('info') + ' 口径说明</h3><ul class="note-list">' +
        '<li><b>周期口径 DPS</b> = 周期总伤 ÷ 模拟时长；每轮伤害 = 一个技能循环的期望伤害，两者不可直接混用。</li>' +
        '<li><b>易伤模型 / 实测</b>：模型进「对敌乘区」的目标受伤增加；实测是本次模拟里由技能 / 天赋实际施加的覆盖时长占比。s_nova 等技能在几何门控下全部未命中时，模型仍按场景输入计，实测会掉到 0。</li>' +
        (geomOn
          ? '<li><b>未命中</b>来自 1.0.5 几何门控（dist / 体型）：需目标技能在门控失败时不产生伤害与事件，只记入 noTarget；本次模拟距离 <b>' + esc(DL.fmtDist(state.scenario.dist)) + '</b>、敌 r <b>' + DL.fmtNum(state.scenario.enemySize != null ? state.scenario.enemySize : 0.5, 2) + 'm</b>、我 r <b>' + DL.fmtNum(state.scenario.playerSize != null ? state.scenario.playerSize : 0.5, 2) + 'm</b>。</li>' +
            (noT ? '<li class="warn-text">距离 / 体型不满足导致 ' + DL.fmtInt(noT) + ' 次施放未命中；把「距离」拉回 0m 可看到对照。</li>' : '')
          : '<li class="warn-text"><b>旧口径 · 不含距离与范围门控</b>：当前场景未启用几何门控（或 dist 为空），本次 DPS 不应用 1.0.5 几何判定，也不产生 noTarget /「需再近」归因。</li>') +
      '</ul></div></div>';
  }

  function overviewInner(state) {
    var res = App.res, r = res && res.r;
    if (!r) return noResult(state);
    var rows = breakdownRows(state, r), total = r.total || 0;
    var dmgRows = rows.filter(function (x) { return x.dmg > 0; });
    var geomOn = simGeomOn(App.res);
    var stops = [], acc = 0;
    dmgRows.forEach(function (row) {
      var a = acc / total * 360; acc += row.dmg; var b = acc / total * 360;
      stops.push(row.color + ' ' + a.toFixed(2) + 'deg ' + b.toFixed(2) + 'deg');
    });
    var donutBg = stops.length ? 'conic-gradient(' + stops.join(',') + ')' : 'conic-gradient(#283538 0deg 360deg)';
    var compHtml;
    if (!rows.length) compHtml = ui.empty({ icon: 'chart', title: '没有技能构成数据', desc: '引擎返回的 breakdown 为空。' });
    else compHtml = '<div class="comp-wrap">' +
      '<div class="donut-box"><div class="donut" style="background:' + donutBg + '" role="img" aria-label="伤害构成环形图：' + esc(rows.map(function (x) { return x.name + ' ' + pctStr(x.dmg, total); }).join('，')) + '"><div class="donut-hole"><span>周期总伤</span><strong>' + DL.fmtWan(total) + '</strong><em>' + DL.fmtInt(total) + '</em></div></div>' +
        '<div class="donut-legend">' + rows.map(function (row) { return '<span class="dlg"><i class="dot" style="background:' + row.color + '"></i>' + esc(row.name) + '<em>' + DL.fmtPct(row.dmg / total * 100, 1) + '</em></span>'; }).join('') + '</div></div>' +
      '<div class="comp-bars">' + rows.map(function (row) {
        var share = total > 0 ? row.dmg / total * 100 : 0;
        var gated = row.noT > 0, gh = gated ? skillGeomHint(state, row.id, res) : '';
        var footNote;
        if (gated) footNote = '<span class="zero-note gate-note">' + icon('target') + ' 距离 / 范围门控拒绝 <b>' + row.noT + '</b> 次（不产生事件与伤害）' + (gh ? ' · ' + esc(gh) : '') + '</span>';
        else if (row.dmg === 0) footNote = '<span class="zero-note">' + (row.casts === 0 ? '未施放（可能被条件/循环跳过）' : '施放 ' + row.casts + ' 次但窗口内未造成伤害') + '</span>';
        else footNote = '<span class="comp-share">占比 ' + DL.fmtPct(share, 1) + '</span>';
        return '<div class="comp-row' + (gated ? ' is-gated' : '') + (row.dmg === 0 ? ' is-zero' : '') + '" data-skill="' + esc(row.id) + '" data-gated="' + row.noT + '">' +
          '<div class="comp-row-head"><span class="comp-name"><i class="dot" style="background:' + row.color + '"></i><strong>' + esc(row.name) + '</strong>' + (row.ele ? ui.eleBadge(row.ele) : '') + '<code class="code-sm">' + esc(row.id) + '</code></span>' +
          '<span class="comp-nums"><strong>' + DL.fmtWan(row.dmg) + '</strong><em>' + DL.fmtInt(row.dmg) + '</em><span class="share">' + DL.fmtPct(share, 1) + '</span></span></div>' +
          '<div class="bar bar-lg"><i style="width:' + share.toFixed(2) + '%;background:' + row.color + '"></i></div>' +
          '<div class="comp-row-foot"><span>' + icon('cast') + ' 施放 <b>' + row.casts + '</b> 次 · 命中 <b>' + row.hits + '</b> · 暴击 <b>' + row.crit + '</b>' + (row.idx === 1 && share > 0 ? ' · 主力输出' : '') + '</span>' +
            footNote + '</div>' +
          '</div>';
      }).join('') + '</div></div>';

    return diagCockpit(state, res) + '<div class="dash-grid dash-main">' +
        '<section class="dash-card dash-comp" aria-label="伤害构成"><h3 class="card-h">' + icon('chart') + ' 伤害构成 <span class="card-h-sub">按技能归因 · 周期总伤 ' + DL.fmtWan(total) + '</span></h3>' + compHtml + '</section>' +
        '<section class="dash-card dash-chart" aria-label="每秒伤害曲线"><h3 class="card-h">' + icon('activity') + ' 每秒伤害曲线 <span class="card-h-sub">逐秒期望伤害 · 均值 ' + DL.fmtWan((r.timeline || []).reduce(function (a, b) { return a + b; }, 0) / Math.max(1, (r.timeline || []).length)) + ' · ' + (geomOn ? '周期口径' : '旧口径 · 不含距离与范围门控') + '</span></h3>' + dpsChart(r, state) + '</section>' +
      '</div>' +
      '<section class="dash-card dash-buff" aria-label="增益覆盖"><h3 class="card-h">' + icon('layers') + ' 增益覆盖 <span class="card-h-sub">buffUptime 平均生效层数（可 &gt;100%）· buffAvg 平均覆盖加成</span></h3>' + buffOverview(r, state) + '</section>' +
      '<section class="dash-card dash-res" aria-label="资源与目标">' + resourcesCard(r, state) + '</section>';
  }

  /* ---- 技能轴 ---- */
  function timelineInner(state) {
    var res = App.res, r = res && res.r;
    if (!r) return noResult(state);
    var duration = Math.max(1, Number(state.scenario.duration) || res.cfg.duration || 1);
    var events = r.events || [], cmap = skillColorMap(r);
    var lanesDef = [
      { key: 'basic', label: '普通攻击' }, { key: 'strong', label: '强力攻击' }, { key: 'special', label: '特殊技能' },
      { key: 'buff', label: '增益 / 触发施放' }, { key: 'channelTick', label: '引导跳伤' }
    ];
    var groups = {};
    events.forEach(function (ev) { (groups[ev.kind] = groups[ev.kind] || []).push(ev); });
    var geomOn = simGeomOn(res);
    var noT = geomOn ? Object.keys(r.noTarget || {}).reduce(function (n, k) { return n + (r.noTarget[k] || 0); }, 0) : 0;
    var noTHtml = '';
    if (noT) {
      var parts = Object.keys(r.noTarget).map(function (k) { var h = skillGeomHint(state, k, res); return '<b>' + esc(friendly(state, k)) + '</b> ' + r.noTarget[k] + ' 次' + (h ? '（' + esc(h) + '）' : ''); }).join('；');
      noTHtml = '<div class="tl-notarget">' + icon('target') + ' 另有 <b>' + noT + '</b> 次施放因几何门控未命中（不产生事件，未画在轴上）：' + parts + '。 <button type="button" class="linkbtn" data-action="goto" data-href="#/diagnose/overview">回总览看距离解释 →</button></div>';
    } else if (!geomOn) {
      noTHtml = '<div class="tl-notarget is-oldcal">' + icon('alert') + ' <b>旧口径 · 不含距离与范围门控</b>：当前未启用几何门控，轴上不会出现 noTarget /「需再近」归因。 <button type="button" class="linkbtn" data-action="focus-scn">去场景开启距离门控 →</button></div>';
    }
    var lanesHtml = lanesDef.filter(function (d) { return d.key !== 'channelTick' || (groups[d.key] || []).length; }).map(function (d) {
      var list = (groups[d.key] || []).slice().sort(function (a, b) { return a.t - b.t; });
      var marks = list.map(function (ev, i) {
        var col = cmap[ev.id] || (ev.kind === 'buff' ? '#D6E7B4' : '#93A87A');
        var left = Math.max(0, Math.min(100, ev.t / duration * 100));
        var label = friendly(state, ev.id) + ' @ ' + ev.t.toFixed(2) + 's' + (ev.targets ? ' · 目标 ' + ev.targets : '');
        return '<button type="button" class="tl-mark' + (ev.kind === 'channelTick' ? ' is-tick' : '') + '" style="left:' + left.toFixed(3) + '%;--mc:' + col + '" data-action="tl-pick" data-t="' + ev.t + '" data-id="' + esc(ev.id) + '" data-kind="' + esc(ev.kind) + '" data-targets="' + (ev.targets || 0) + '" data-fk="tl-' + d.key + '-' + i + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"></button>';
      }).join('');
      var counts = {};
      list.forEach(function (ev) { counts[ev.id] = (counts[ev.id] || 0) + 1; });
      var legend = Object.keys(counts).map(function (id) { return '<span class="tl-count"><i class="dot" style="background:' + (cmap[id] || '#D6E7B4') + '"></i>' + esc(friendly(state, id)) + ' ' + counts[id] + '</span>'; }).join('') || '<span class="muted">空</span>';
      return '<div class="tl-lane" data-lane="' + d.key + '"><div class="tl-lane-head"><strong>' + esc(d.label) + '</strong><span class="tl-lane-n">' + list.length + ' 次</span><div class="tl-lane-counts">' + legend + '</div></div>' +
        '<div class="tl-track" role="group" aria-label="' + esc(d.label) + '施放时刻，共 ' + list.length + ' 次">' + (marks || '<span class="tl-empty">本窗口无此类型事件</span>') + '</div></div>';
    }).join('');
    var step = duration <= 30 ? 5 : duration <= 60 ? 5 : 10;
    var ticks = [];
    for (var t = 0; t <= duration + 1e-9; t += step) { ticks.push('<span style="left:' + Math.min(100, t / duration * 100).toFixed(3) + '%">' + t + 's</span>'); }
    var pick = App.ui && App.ui.tlPick;
    var detailHtml = '';
    if (pick) {
      var col = cmap[pick.id] || '#D6E7B4';
      detailHtml = '<div class="glass tl-detail" role="status"><span class="tl-detail-dot" style="background:' + col + '"></span><div><strong>' + esc(friendly(state, pick.id)) + '</strong> <code class="code-sm">' + esc(pick.id) + '</code> · <b>' + DL.fmtT(pick.t) + '</b> · ' + esc(kindLabel(pick.kind)) + ' · 目标 ' + pick.targets + ' 个' +
        '<span class="tl-detail-pos">占窗口 ' + DL.fmtPct(pick.t / duration * 100, 1) + '</span></div><button type="button" class="btn btn-sm btn-ghost" data-action="tl-pick-clear" data-fk="tl-pick-clear" aria-label="关闭事件详情">' + icon('x') + '</button></div>';
    }
    var gap = rhythmGap(r);
    var gapHtml = gap.n > 0 && gap.max > 2.0001
      ? '<div class="tl-gap" data-gap="' + DL.fmtNum(gap.max, 2) + '">' + icon('clock') + ' 最长施放空窗 <b>' + DL.fmtNum(gap.max, 2) + 's</b>：' + DL.fmtNum(gap.a, 2) + 's → ' + DL.fmtNum(gap.b, 2) + 's 之间没有任何伤害类施放（含起手；不含增益施放）。 <button type="button" class="linkbtn" data-action="goto" data-href="#/diagnose/overview">看瓶颈与提升票 →</button></div>'
      : (gap.n > 0 ? '<div class="tl-gap is-ok" data-gap="' + DL.fmtNum(gap.max, 2) + '">' + icon('check') + ' 最长施放空窗 <b>' + DL.fmtNum(gap.max, 2) + 's</b>（≤ 2s 阈值）</div>' : '');
    var bySkill = {};
    events.forEach(function (ev) { var b = bySkill[ev.id] = bySkill[ev.id] || { id: ev.id, kind: ev.kind, ts: [], targets: 0 }; b.ts.push(ev.t); b.targets += Number(ev.targets) || 0; });
    var skillRows = Object.keys(bySkill).map(function (id) { return bySkill[id]; }).sort(function (a, b) { return Math.min.apply(null, a.ts) - Math.min.apply(null, b.ts); }).map(function (b) {
      var times = b.ts.slice().sort(function (x, y) { return x - y; });
      var shown = times.slice(0, 18).map(function (t) { return t.toFixed(2); }).join(', ') + (times.length > 18 ? ' …（共 ' + times.length + ' 次）' : '');
      return '<tr data-tl-skill="' + esc(b.id) + '"><td><b>' + esc(friendly(state, b.id)) + '</b> <code class="code-sm">' + esc(b.id) + '</code><span class="tl-kind">' + esc(kindLabel(b.kind)) + '</span></td><td class="num">' + b.ts.length + '</td><td class="tl-times">' + esc(shown) + '</td><td class="num">' + b.targets + '</td></tr>';
    }).join('');
    var kindRows = lanesDef.map(function (d) { var l = groups[d.key] || []; if (!l.length) return ''; var ts = l.map(function (e) { return e.t; }); return '<tr><td>' + esc(d.label) + '</td><td class="num">' + l.length + '</td><td class="num">' + Math.min.apply(null, ts).toFixed(2) + 's</td><td class="num">' + Math.max.apply(null, ts).toFixed(2) + 's</td></tr>'; }).join('');
    var listRows = events.slice().sort(function (a, b) { return a.t - b.t; }).map(function (ev) { return '<tr><td class="num">' + ev.t.toFixed(2) + 's</td><td>' + esc(kindLabel(ev.kind)) + '</td><td>' + esc(friendly(state, ev.id)) + ' <code class="code-sm">' + esc(ev.id) + '</code></td><td class="num">' + (ev.targets || 0) + '</td></tr>'; }).join('');
    return '<div class="dash-grid dash-tl">' +
      '<section class="dash-card tl-card" aria-label="技能施放时刻轴"><h3 class="card-h">' + icon('activity') + ' 施放时刻轴 <span class="card-h-sub">events 共 ' + events.length + ' 条 · 窗口 ' + duration + 's · 每次施放一个刻度</span></h3>' +
        '<div class="tl-legend">' + Object.keys(cmap).map(function (id) { return '<span class="tl-lg"><i class="dot" style="background:' + cmap[id] + '"></i>' + esc(friendly(state, id)) + '</span>'; }).join('') + '<span class="tl-lg"><i class="dot" style="background:#93A87A"></i>增益施放</span></div>' +
        detailHtml +
        '<div class="tl-body">' + lanesHtml + '</div>' +
        '<div class="tl-axis"><div class="tl-axis-spacer"></div><div class="tl-axis-track">' + ticks.join('') + '</div></div>' +
        noTHtml + gapHtml +
        '<p class="card-note">' + icon('info') + ' 横轴 0–' + duration + 's 线性等距。刻度颜色按技能区分，与总览构成同色；「增益 / 触发施放」单列，不与伤害技能混算；「引导跳伤」仅当技能产生持续引导时出现。</p>' +
      '</section>' +
      '<aside class="tl-side">' +
        '<section class="dash-card tl-skill-sum"><h3 class="card-h">' + icon('cast') + ' 按技能施放汇总 <span class="card-h-sub">每次施放时刻（s）与目标数合计</span></h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>技能</th><th class="num">次数</th><th>施放时刻</th><th class="num">目标数合计</th></tr></thead><tbody>' + skillRows + '</tbody></table></div><p class="card-note">只读 <code>r.events</code>；未命中的施放不产生事件，见 noTarget 条。</p></section>' +
        '<section class="dash-card"><h3 class="card-h">' + icon('grid') + ' 按类型统计</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>事件类型</th><th class="num">次数</th><th class="num">首次</th><th class="num">末次</th></tr></thead><tbody>' + kindRows + '</tbody></table></div></section>' +
        '<section class="dash-card"><h3 class="card-h">' + icon('list') + ' 事件明细 <span class="card-h-sub">共 ' + events.length + ' 条，按时刻排序</span></h3><div class="tbl-wrap tbl-scroll"><table class="tbl tbl-sm"><thead><tr><th class="num">时刻</th><th>类型</th><th>技能 / 来源</th><th class="num">目标</th></tr></thead><tbody>' + listRows + '</tbody></table></div></section>' +
      '</aside></div>';
  }
  function kindLabel(k) {
    return { basic: '普通攻击', strong: '强力攻击', special: '特殊技能', buff: '增益施放', channelTick: '引导跳伤', cast: '施放', buffEnd: '增益结束' }[k] || k;
  }

  /* ---- 状态轴 ---- */
  function statesInner(state) {
    var res = App.res, r = res && res.r;
    if (!r) return noResult(state);
    var duration = Math.max(1, Number(state.scenario.duration) || res.cfg.duration || 1);
    var stl = r.stateTimeline || [];
    if (!stl.length) return ui.empty({ icon: 'layers', title: '没有可追踪的状态事件', desc: 'stateTimeline 为空：当前构筑在窗口内没有施放记录或增益状态。检查技能槽与场景时长。' });
    var casts = stl.filter(function (x) { return x.kind === 'cast'; });
    var castBySlot = {};
    casts.forEach(function (c) { (castBySlot[c.slot] = castBySlot[c.slot] || []).push(c); });
    var segs = [], apps = {}, rowsBySrc = {};
    /* 每次 buff 施加事件 → 一条独立区间 [t, until]，按引擎 buffUptime 的口径（Σ段长÷窗口，可 >1）还原；
       同源重叠 / 多实例不再合并，按行堆叠绘制。 */
    stl.forEach(function (ev) {
      if (ev.kind !== 'buff') return;
      var src = ev.src || 'buff';
      var a = Math.max(0, Math.min(duration, ev.t));
      var b = Math.max(a, Math.min(duration, ev.until != null ? ev.until : duration));
      var sg = { src: src, t0: a, t1: b, rawT0: ev.t, rawT1: ev.until != null ? ev.until : duration, mods: ev.mods || null, open: ev.until != null && ev.until > duration + 1e-9 };
      segs.push(sg); (rowsBySrc[src] = rowsBySrc[src] || []).push(sg);
      apps[src] = (apps[src] || 0) + 1;
    });
    var srcs = Object.keys(apps).sort(function (a, b) { return apps[b] - apps[a]; });
    var cmap = skillColorMap(r);
    var castCols = { basic: '#93A87A', strong: '#D6E7B4', special: '#5FE3F5' };
    var step = duration <= 30 ? 5 : duration <= 60 ? 5 : 10;
    var ticks = [];
    for (var t = 0; t <= duration + 1e-9; t += step) { ticks.push('<span style="left:' + Math.min(100, t / duration * 100).toFixed(3) + '%">' + t + 's</span>'); }
    var castLanes = ['basic', 'strong', 'special'].map(function (slot) {
      var list = (castBySlot[slot] || []).slice().sort(function (a, b) { return a.t - b.t; });
      var marks = list.map(function (ev, i) {
        return '<span class="g-mark" style="left:' + Math.min(100, ev.t / duration * 100).toFixed(3) + '%;background:' + castCols[slot] + '" title="' + esc(friendly(state, ev.id) + ' @ ' + ev.t.toFixed(2) + 's') + '"></span>';
      }).join('');
      return '<div class="g-lane"><div class="g-lane-head"><strong>' + esc(kindLabel(slot)) + '</strong><span class="g-lane-meta">' + list.length + ' 次施放</span></div><div class="g-track g-track-cast" role="img" aria-label="' + esc(kindLabel(slot)) + '施放时刻，共 ' + list.length + ' 次">' + marks + '</div></div>';
    }).join('');
    var ganttLanes = srcs.map(function (src, si) {
      var list = rowsBySrc[src] || [];
      list.sort(function (a, b) { return a.t0 - b.t0 || a.t1 - b.t1; });
      var maxRow = -1;
      list.forEach(function (sg) {
        var row = 0;
        while (list.some(function (o) { return o.row === row && o.t0 < sg.t1 - 1e-9 && o.t1 > sg.t0 + 1e-9; })) row++;
        sg.row = row; if (row > maxRow) maxRow = row;
      });
      var rowsN = maxRow + 1;
      var covered = 0, stacked = rowsN > 1;
      var col = si === 0 ? '#5FE3F5' : si === 1 ? '#D6E7B4' : colorAt(si + 2);
      var bars = list.map(function (sg, li) {
        var a = sg.t0, b = sg.t1, w = b - a;
        covered += w;
        return '<span class="g-seg' + (sg.open ? ' is-open' : '') + '" data-seg="' + li + '" style="left:' + (a / duration * 100).toFixed(3) + '%;width:' + Math.max(0.6, w / duration * 100).toFixed(3) + '%;background:' + col + ';top:' + (4 + sg.row * 15) + 'px;bottom:auto;height:11px" title="' + esc(friendly(state, src) + '：' + sg.rawT0.toFixed(2) + 's 施加 → ' + (sg.open ? '窗口末（until ' + sg.rawT1.toFixed(2) + 's）' : sg.rawT1.toFixed(2) + 's') + '，生效 ' + w.toFixed(2) + 's · 第 ' + (sg.row + 1) + ' 层') + '"><em>' + DL.fmtNum(w, 2) + 's</em></span>';
      }).join('');
      var ups = covered / duration;
      var upTxt = ups > 1.0005 ? DL.fmtNum(ups, 2) + '×（等效 ' + DL.fmtPct(ups * 100, 1) + '）' : DL.fmtPct(ups * 100, 1);
      var mods = '';
      var first = list[0];
      if (first && first.mods) { mods = Object.keys(first.mods).map(function (k) { return (AVG_LABELS[k] || k).replace('平均', '').replace('加成', '') + ' +' + first.mods[k]; }).join(' · '); }
      return '<div class="g-lane g-lane-buff' + (stacked ? ' is-stacked' : '') + '" data-src="' + esc(src) + '" data-layers="' + rowsN + '"><div class="g-lane-head"><strong><i class="dot" style="background:' + col + '"></i>' + esc(friendly(state, src)) + '</strong><span class="g-lane-meta">' + esc(src) + ' · ' + apps[src] + ' 次施加 · <b>' + upTxt + '</b> 覆盖' + (stacked ? ' · 最高 ' + rowsN + ' 层并发' : '') + (mods ? ' · ' + esc(mods) : '') + '</span></div><div class="g-track' + (stacked ? ' is-stacked' : '') + '"' + (stacked ? ' style="height:' + Math.max(24, rowsN * 15 + 8) + 'px"' : '') + ' role="img" aria-label="' + esc(friendly(state, src) + '增益区间，平均 ' + DL.fmtNum(ups, 2) + ' 层，共 ' + apps[src] + ' 段') + '">' + bars + '</div></div>';
    }).join('');
    var params = [];
    params.push('<span class="pm-chip">gcd <b>' + (D.MECHANICS.gcdBase != null ? D.MECHANICS.gcdBase : 0.75) + 's</b></span>');
    params.push('<span class="pm-chip">施放锁 <b>0.75s</b> 施法锁（GEOM 新）</span>');
    params.push('<span class="pm-chip">易伤模型 <b>' + DL.fmtPct((r.vulnUptimeModel || 0) * 100, 1) + '</b> · 实测 <b>' + DL.fmtPct((r.vulnUptimeActual || 0) * 100, 1) + '</b></span>');
    var detailRows = stl.slice().sort(function (a, b) { return a.t - b.t; }).map(function (ev) {
      var extra = '';
      if (ev.kind === 'buff') { extra = 'src=' + ev.src + (ev.mods ? ' · mods ' + JSON.stringify(ev.mods) : ''); }
      else if (ev.kind === 'buffEnd') extra = 'src=' + ev.src;
      else extra = (ev.slot || '') + ' · ' + (ev.id || '') + ' · 目标 ' + (ev.targets || 0);
      return '<tr><td class="num">' + ev.t.toFixed(2) + 's</td><td>' + esc(kindLabel(ev.kind)) + '</td><td>' + esc(friendly(state, ev.id || ev.src || '')) + '</td><td><code class="code-sm">' + esc(extra) + '</code></td></tr>';
    }).join('');
    return '<div class="dash-grid dash-st">' +
      '<section class="dash-card gantt-card" aria-label="状态时间线甘特图"><h3 class="card-h">' + icon('layers') + ' 状态时间线 <span class="card-h-sub">stateTimeline 共 ' + stl.length + ' 条 · cast ' + casts.length + ' · buff ' + appsTotal(apps) + ' 次施加 · buffEnd ' + stl.filter(function (x) { return x.kind === 'buffEnd'; }).length + '</span></h3>' +
        '<div class="gantt-legend"><span><i class="swatch" style="background:#5FE3F5"></i>增益区间（实测）</span><span><i class="swatch" style="background:#93A87A"></i>普攻施放</span><span><i class="swatch" style="background:#D6E7B4"></i>强力施放</span><span><i class="swatch" style="background:#5FE3F5"></i>特殊施放</span></div>' +
        '<div class="gantt">' + '<div class="gantt-section-title">' + icon('cast') + ' 施放时刻（cast）</div>' + castLanes + '<div class="gantt-section-title">' + icon('layers') + ' 增益区间（每次 buff 施加 → until；同源重叠按行堆叠）</div>' + (ganttLanes || '<p class="muted">窗口内没有增益区间。</p>') +
        '<div class="g-axis"><div class="g-axis-spacer"></div><div class="g-axis-track">' + ticks.join('') + '</div></div></div>' +
        '<div class="pm-row">' + params.join('') + '</div>' +
        '<p class="card-note">' + icon('info') + ' 每次 buff 施加事件还原为一条独立区间 [t, min(until, 窗口)]，不合并；同一来源重叠 / 多实例按行堆叠（最高层数见左侧），条内数字为该段持续秒数。计时覆盖 = Σ段长 ÷ 窗口 = buffUptime，可 &gt;100%（×N = 平均同时生效实例数）；buffEnd 仅用于明细核对。状态轴只展示引擎返回值，不重新计算 DPS。</p>' +
      '</section>' +
      '<aside class="st-side"><section class="dash-card"><h3 class="card-h">' + icon('chart') + ' 来源覆盖汇总</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>来源</th><th class="num">次施加</th><th class="num">计时覆盖</th><th class="num">buffUptime</th></tr></thead><tbody>' +
        srcs.map(function (src) {
          var covered = segs.filter(function (sg) { return sg.src === src; }).reduce(function (n, sg) { return n + Math.max(0, sg.t1 - sg.t0); }, 0);
          var ups = covered / duration, bu = (r.buffUptime && r.buffUptime[src] != null) ? Number(r.buffUptime[src]) : null;
          var covTxt = ups > 1.0005 ? DL.fmtNum(ups, 2) + '× (' + DL.fmtPct(ups * 100, 1) + ')' : DL.fmtPct(ups * 100, 1);
          var buTxt = bu == null ? '—' : (bu > 1.0005 ? DL.fmtNum(bu, 2) + '× (' + DL.fmtPct(bu * 100, 1) + ')' : DL.fmtPct(bu * 100, 1));
          var ok = bu == null ? '' : (Math.abs(ups - bu) < 0.005 ? ' <span class="ok-mark" title="区间求和与引擎 buffUptime 一致">✓</span>' : ' <span class="warn-text" title="区间求和与引擎 buffUptime 不一致">≠</span>');
          return '<tr><td>' + esc(friendly(state, src)) + ' <code class="code-sm">' + esc(src) + '</code></td><td class="num">' + apps[src] + '</td><td class="num">' + covTxt + '</td><td class="num">' + buTxt + ok + '</td></tr>';
        }).join('') + '</tbody></table></div><p class="card-note">「计时覆盖」= 该源所有独立区间长度之和 ÷ 窗口；「buffUptime」来自引擎独立字段。二者应一致（✓ 核对），且可 &gt;100%（×N 为平均同时生效层数）。</p></section>' +
        '<section class="dash-card"><h3 class="card-h">' + icon('list') + ' stateTimeline 明细 <span class="card-h-sub">' + stl.length + ' 条</span></h3><div class="tbl-wrap tbl-scroll"><table class="tbl tbl-sm"><thead><tr><th class="num">t</th><th>kind</th><th>对象</th><th>原始字段</th></tr></thead><tbody>' + detailRows + '</tbody></table></div></section></aside></div>';
  }
  function appsTotal(apps) { return Object.keys(apps).reduce(function (n, k) { return n + apps[k]; }, 0); }

  /* ---- 单发验算 ---- */
  /* 单发动态量控件：这一发命中瞬间的具体值（用户 2026-12-30 口径）。
     只在该构筑 / 该状态存在时才有意义：充能指环 / 魔翼之锤 / 脆裂 / 烈焰光环 / 奥术动能 / 战饮。
     引擎不推算层数、不乘覆盖率；默认值 = 蓝量充盈 100%（上限参照）、其余 0 / 关。 */
  function singleDynHtml(sg) {
    var d = (sg && sg.dyn) || (App.defaultSingleDyn ? App.defaultSingleDyn() : { manaFill: 1, reckoningStacks: 0, brittleStacks: 0, brittleZone: 'crit', aura: 0, auraLevel: 10, momentum: 0, potionBuff: 0 });
    var pct = Math.round((Number(d.manaFill) || 0) * 100);
    function num(k, v, min, max, fk) {
      return '<input class="num" type="number" inputmode="numeric" min="' + min + '" max="' + max + '" step="1" value="' + v + '" data-single-dyn="' + k + '" data-fk="' + fk + '">';
    }
    return '<div class="single-row single-row-top"><span class="single-label">动态量 <button type="button" class="linkbtn" data-action="single-dyn-reset" data-fk="ss-dyn-reset">恢复默认</button></span>' +
      '<div class="single-dyn" role="group" aria-label="这一发命中瞬间的动态量">' +
      '<label class="dyn-field"><span>蓝量充盈</span>' + num('manaFill', pct, 0, 100, 'ss-dyn-fill') + '<em>%</em></label>' +
      '<label class="dyn-field"><span>清算层数</span>' + num('reckoningStacks', Number(d.reckoningStacks) || 0, 0, 50, 'ss-dyn-reck') + '</label>' +
      '<label class="dyn-field"><span>脆裂层数</span>' + num('brittleStacks', Number(d.brittleStacks) || 0, 0, 100, 'ss-dyn-brittle') + '</label>' +
      '<label class="dyn-field"><span>脆裂作用区</span><select data-single-dyn="brittleZone" data-fk="ss-dyn-bzone"><option value="crit"' + (d.brittleZone === 'crit' ? ' selected' : '') + '>暴击区</option><option value="taken"' + (d.brittleZone === 'taken' ? ' selected' : '') + '>受伤区</option></select></label>' +
      '<label class="check-chip' + (d.aura ? ' is-on' : '') + '"><input type="checkbox" data-single-dyn="aura" data-fk="ss-dyn-aura"' + (d.aura ? ' checked' : '') + '><span>烈焰光环</span></label>' +
      '<label class="dyn-field"><span>光环等级</span>' + num('auraLevel', Number(d.auraLevel) || 10, 1, 10, 'ss-dyn-aura-lv') + '</label>' +
      '<label class="check-chip' + (d.momentum ? ' is-on' : '') + '"><input type="checkbox" data-single-dyn="momentum" data-fk="ss-dyn-mom"' + (d.momentum ? ' checked' : '') + '><span>奥术动能</span></label>' +
      '<label class="check-chip' + (d.potionBuff ? ' is-on' : '') + '"><input type="checkbox" data-single-dyn="potionBuff" data-fk="ss-dyn-draught"' + (d.potionBuff ? ' checked' : '') + '><span>战饮</span></label>' +
      '<label class="dyn-field"><span>静电层数</span><input class="num" type="number" inputmode="numeric" min="0" max="10" step="1" value="' + (d.stacks == null ? '' : d.stacks) + '" placeholder="默认" data-single-dyn="stacks" data-fk="ss-dyn-stacks"></label>' +
      '<label class="dyn-field"><span>真气层数</span>' + num('chi', Number(d.chi) || 0, 0, 30, 'ss-dyn-chi') + '</label>' +
      '<label class="dyn-field"><span>近敌数</span>' + num('near', Number(d.near) || 0, 0, 10, 'ss-dyn-near') + '</label>' +
      '</div></div>' +
    '<p class="single-hint single-ctl-note">' + icon('info') + ' <b>动态量</b>：只在该构筑 / 该状态存在的具体值，按这一发命中瞬间代入（引擎不推算层数、不乘覆盖率）。充能指环 = 蓝量充盈 → 类型伤括号 +50%×充盈（bpy = 1 + 类型伤 + bpz，与强击 152% 同池加算）；魔翼之锤 = 暴击叠清算 → 武器白字 ×(1 + 1.25%×层)（≤50，平伤不吃）；脆裂 = 每层暴伤 +5%（或计入受伤区）；烈焰光环 = 暴伤 +50% + 10%×(等级−1)、暴击率 +10%；奥术动能 T40 = 放特殊技后基础攻击 +40%；战饮 = 喝药后全伤 +35%（需穿战饮腰带）；静电层数 = 每层 +10% 闪电受伤（≤10；不填 = 有静电天赋按 6 层上限参照，否则 0）；真气层数 = 无尽流之器每层 +2.2 平伤（≤30）；近敌数 = 噬魂肩甲半径 3 内每敌 +3% 全伤（≤10）。默认蓝量 100% 为上限参照，其余 0 / 关。</p>';
  }
  function singleInner(state) {
    var sg = App.single;
    App.ensureSingle(false);
    var pool = App.singleSkillPool(state.cls);
    var cur = M.skillDef(state.cls, sg.skillId);
    var groups = {};
    pool.forEach(function (x) { (groups[x.group] = groups[x.group] || []).push(x.s); });
    var skillOpts = Object.keys(groups).map(function (g) { return '<optgroup label="' + esc(g) + '">' + groups[g].map(function (sk) { return '<option value="' + esc(sk.id) + '"' + (sk.id === sg.skillId ? ' selected' : '') + '>' + esc(sk.name) + ' · ' + (sk.ele ? ui.eleName(sk.ele) : '无元素') + ' · ' + (sk.pct != null ? sk.pct + '%' : '功能技') + '</option>'; }).join('') + '</optgroup>'; }).join('');
    var stateChecks = '<div class="single-states" role="group" aria-label="单发假设状态">' + E_STATE_KEYS().map(function (k) {
      var on = !!sg.states[k];
      return '<label class="check-chip' + (on ? ' is-on' : '') + '"><input type="checkbox" data-single-state="' + esc(k) + '" data-fk="ss-state-' + esc(k) + '"' + (on ? ' checked' : '') + '><span>' + esc(stateLabel(k)) + '</span></label>';
    }).join('') + '</div>';
    var trigHtml = '';
    var ss = sg.result;
    if (sg.err) trigHtml = ui.errorBox(sg.err);
    else if (!ss) trigHtml = App.busy ? ui.busy('正在验算单发…') : ui.empty({ icon: 'spark', title: '尚未验算', desc: '选择技能后会自动计算这一发的乘区链。' });
    else {
      var baseTrig = ss.triggers || [];
      var injected = sg.triggers || {};
      trigHtml = '<div class="trig-list">' + (baseTrig.length ? baseTrig.map(function (tg) {
        var on = !!injected[tg.id] || tg.active;
        var kindTxt = TRIGGER_KIND[tg.kind] || tg.kind || '触发';
        return '<div class="trig-card' + (tg.active ? ' is-on' : '') + '"><div class="trig-head"><span class="trig-name">' + esc(tg.name || tg.id) + '</span><span class="badge ' + (tg.active ? 'badge-ok' : 'badge-muted') + '">' + (tg.active ? (injected[tg.id] ? '已注入条件 · 生效' : '自动生效') : '未触发') + '</span><span class="badge badge-ghost">' + esc(kindTxt) + '</span>' +
          '<button type="button" class="btn btn-sm ' + (injected[tg.id] ? 'btn-soft' : 'btn-ghost') + ' trig-toggle" data-action="single-trigger" data-id="' + esc(tg.id) + '" data-fk="ss-trig-' + esc(tg.id) + '" aria-pressed="' + (injected[tg.id] ? 'true' : 'false') + '" title="' + esc(tg.active ? '取消注入的触发条件' : '在本次单发中假设触发条件成立') + '">' + (injected[tg.id] ? '取消注入' : '注入触发条件') + '</button></div>' +
          '<p class="trig-text">' + esc(tg.why || '') + '</p>' +
          '<div class="trig-foot">' + (tg.active && tg.total != null ? '<span class="trig-total">本次触发合计 <strong>' + DL.fmtWan(tg.total) + '</strong><em>' + DL.fmtInt(tg.total) + '</em></span>' : '<span class="trig-reason">' + esc(tg.reason || '条件未满足：打开对应假设状态或注入触发条件后再看') + '</span>') +
            (tg.active ? '<span class="trig-meta">' + (tg.dur ? '持续 ' + DL.fmtNum(tg.dur, 2) + 's · ' : '') + (tg.ticks ? '跳数 ' + tg.ticks + ' · ' : '') + (tg.ele ? '元素 ' + ui.eleName(tg.ele) : '') + '</span>' : '') +
          '</div></div>';
      }).join('') : '<p class="muted">引擎未返回该技能的条件触发候选（triggers 为空）。</p>') + '</div>' +
      '<div class="trig-note">' + icon('info') + ' <b>口径隔离：</b>触发类伤害（如爆燃）单列在此，<b>不并入</b>上方「这一发期望伤害」合计；每个触发是否生效由引擎按 states / triggers 判定，未触发时显示原因。注入按钮只是给引擎加假设，不改方案。</div>';
    }
    var headBlock, chainBlock = '', costBlock = '', partBlock = '', extraBlock = '', loopBlock = '';
    if (ss && !sg.err) {
      var hz = ss.hz || { total: 0, perHit: 0, hits: 0, parts: [], zones: [] };
      var other = null;
      try {
        var cfg = M.buildCfg(state);
        var oOpts = { critHit: sg.critHit ? 0 : 1, states: DL.clone(sg.states), triggers: DL.clone(sg.triggers || {}) };
        if (App.singleDynOpts) { var dOpts = App.singleDynOpts(sg); Object.keys(dOpts).forEach(function (k) { oOpts[k] = dOpts[k]; }); }
        other = E.singleShot(cfg, sg.skillId, oOpts);
      } catch (e) { other = null; }
      var altTxt = '';
      if (other && other.hz && hz.total > 0 && other.hz.total > 0) {
        altTxt = '<span class="crit-alt">若' + (sg.critHit ? '不暴击' : '暴击') + '：<b>' + DL.fmtWan(other.hz.total) + '</b> <em>×' + DL.fmtNum(other.hz.total / hz.total, 2) + '</em></span>';
      }
      headBlock = '<div class="single-hero glass">' +
        '<div class="single-hero-main"><p class="eyebrow">这一发期望伤害 · ' + esc(cur ? cur.name : sg.skillId) + ' · ' + (sg.critHit ? '暴击' : '未暴击') + '</p>' +
        '<div class="single-total"><strong data-live="singleTotal">' + DL.fmtWan(hz.total) + '</strong><span class="single-total-exact">' + DL.fmtInt(hz.total) + '</span></div>' +
        '<div class="single-tags">' + (cur && cur.ele ? ui.eleBadge(cur.ele) : '') + '<span class="chip">单次命中 <b>' + DL.fmtWan(hz.perHit) + '</b></span><span class="chip">命中 <b>' + (hz.hits || 0) + '</b> 次</span>' + (hz.rawTotal != null && hz.rawTotal !== hz.total ? '<span class="chip">基础合计 <b>' + DL.fmtWan(hz.rawTotal) + '</b></span>' : '') + altTxt + '</div></div>' +
        '<div class="single-hero-side"><div class="single-crit-toggle" role="group" aria-label="本次命中是否暴击"><button type="button" class="crit-btn' + (!sg.critHit ? ' is-on' : '') + '" data-action="single-crit" data-v="0" data-fk="ss-crit-0" aria-pressed="' + (!sg.critHit) + '">' + icon('shield') + ' 未暴击</button><button type="button" class="crit-btn' + (sg.critHit ? ' is-on' : '') + '" data-action="single-crit" data-v="1" data-fk="ss-crit-1" aria-pressed="' + (!!sg.critHit) + '">' + icon('flame') + ' 暴击</button></div>' +
        '<p class="single-hero-note">「暴击」只决定暴击区是否乘 <b>1 + 暴伤 × (1 − 场景 critDR)</b>；不改变暴击率，也不代表必定发生。单发只对当前这一击按上方状态假设求值：<b>不含自动施放循环中的增益</b>（见下方「自动循环中的增益」）与范围门控。</p></div></div>';

      /* 逐区乘区链：按 parts 展示；每段 zones 从基础到减伤 */
      if (hz.parts && hz.parts.length) {
        partBlock = '<div class="parts-strip">' + hz.parts.map(function (p, pi) {
          return '<div class="part-card"><div class="part-head"><span class="part-idx">段落 ' + (pi + 1) + '</span>' + ui.eleBadge(p.ele) + '<strong class="part-pct">' + DL.fmtNum(p.pct, 2) + '%</strong><span class="part-val">' + DL.fmtWan(p.value) + ' <em>' + DL.fmtInt(Math.round(p.value)) + '</em></span></div>' +
            '<div class="part-zones">' + (p.zones || []).map(function (z, zi) {
              var cls = z.id === 'base' ? ' is-base' : (z.id === 'crit' ? ' is-crit' : '');
              return '<span class="pz' + cls + '" title="' + esc(z.name + '：' + (z.note || '')) + '"><em>' + esc(z.name) + '</em><b>' + (z.id === 'base' ? DL.fmtNum(z.value, 1) : '×' + DL.fmtNum(z.mult, 4)) + '</b><span>=' + DL.fmtWan(z.value) + '</span></span>';
            }).join('<span class="pz-x">→</span>') + '</div></div>';
        }).join('') + '</div>';
      }
      chainBlock = hz.parts && hz.parts.length ? hz.parts.map(function (p, pi) {
        return '<div class="chain-part"><div class="chain-head"><span class="chain-idx">' + (hz.parts.length > 1 ? '段落 ' + (pi + 1) + ' · ' : '') + ui.eleBadge(p.ele) + ' <b>' + DL.fmtNum(p.pct, 2) + '%</b> 武器倍率</span><span class="chain-total">段落合计 <strong>' + DL.fmtInt(Math.round(p.value)) + '</strong>（' + DL.fmtWan(p.value) + '）</span></div>' +
          '<div class="tbl-wrap"><table class="tbl chain-tbl"><thead><tr><th class="num">#</th><th>乘区</th><th>说明</th><th class="num">乘数</th><th class="num">累计值</th></tr></thead><tbody>' + (p.zones || []).map(function (z, zi) {
            return '<tr class="' + (z.id === 'base' ? 'row-base' : z.id === 'crit' ? (sg.critHit ? 'row-crit-on' : 'row-crit-off') : '') + '"><td class="num">' + (zi + 1) + '</td><td><b>' + esc(z.name) + '</b></td><td class="note-cell">' + esc(z.note || '') + '</td><td class="num">' + (z.id === 'base' ? '基础 ' + DL.fmtNum(z.value, 2) : '× ' + DL.fmtNum(z.mult, 4)) + '</td><td class="num"><b>' + DL.fmtInt(Math.round(z.value)) + '</b></td></tr>';
          }).join('') + '</tbody></table></div>' +
          '<div class="chain-check">' + icon('check') + ' 核对：基础 ' + DL.fmtNum((p.zones[0] || {}).value || 0, 2) + ' × 后续乘区之积 = <b>' + DL.fmtInt(Math.round(p.value)) + '</b> = 段落合计（四舍五入误差 ≤ 1）。</div></div>';
      }).join('') : '<div class="empty-inline">' + icon('info') + ' 该技能不造成直接伤害（纯增益 / 功能技），没有逐区乘区链。条件触发类（如爆燃）见下方单列。</div>';

      /* 触发类 / 持续 / 光环 单列 */
      var sdot = ss.dot, saura = ss.aura;
      extraBlock = '<div class="dash-grid dash-grid-2">' +
        '<div class="single-box"><h3 class="card-h">' + icon('flame') + ' 持续伤害（dot）<span class="card-h-sub">单列 · 不并入这一发</span></h3>' + (sdot ? '<pre class="json-mini">' + esc(JSON.stringify(sdot, null, 2)) + '</pre>' : '<p class="muted">本技能不带持续伤害（dot 为 null）。</p>') + '</div>' +
        '<div class="single-box"><h3 class="card-h">' + icon('layers') + ' 光环 / 增益（aura）<span class="card-h-sub">单列 · 不并入这一发</span></h3>' + (saura ? '<pre class="json-mini">' + esc(JSON.stringify(saura, null, 2)) + '</pre>' : '<p class="muted">本技能不带光环 / 增益（aura 为 null）。</p>') + '</div></div>';

      /* 条件状态成本表 */
      var costs = sg.costs;
      if (costs && costs.costs) {
        var cKeys = Object.keys(costs.costs);
        var rowsC = cKeys.map(function (k) {
          var c = costs.costs[k];
          var active = !!c.on;
          var delta = (c.after || 0) - (c.before || 0);
          return '<tr class="' + (active ? 'row-on' : '') + (Math.abs(c.pct || 0) < 0.005 ? ' row-zero' : '') + '"><td><span class="state-name">' + esc(stateLabel(k)) + '</span> <code class="code-sm">' + esc(k) + '</code></td><td class="num">' + (c.pct != null ? DL.fmtNum(c.pct, 2) + '%' : '—') + '</td><td class="num">' + DL.fmtInt(c.before) + '</td><td class="num"><b>' + DL.fmtInt(c.after) + '</b></td><td class="num ' + (delta > 0 ? 'up-text' : '') + '">' + (delta !== 0 ? DL.fmtSignedInt(delta) : '—') + '</td><td>' + (active ? '<span class="badge badge-ok">已开</span>' : '<span class="badge badge-muted">未开</span>') + '</td></tr>';
        }).join('');
        costBlock = '<div class="dash-card single-cost"><h3 class="card-h">' + icon('sliders') + ' 条件状态对单发的影响 <span class="card-h-sub">singleShotStateCosts · 基准 ' + DL.fmtInt(costs.base) + ' · 逐状态开关</span></h3>' +
          '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>条件状态</th><th class="num">权重 pct</th><th class="num">不计该状态（before）</th><th class="num">计入后（after）</th><th class="num">增量</th><th>当前假设</th></tr></thead><tbody>' + rowsC + '</tbody></table></div>' +
          '<p class="card-note">' + icon('info') + ' <b>pct</b> = 该条件在单发条件乘区中的权重（对条件伤池的贡献占比）；<b>before</b> = 仅把该状态从当前假设中关闭后的这一发期望，<b>after</b> = 当前开关下这一发期望；增量 = after − before。当前假设来自上方复选框，不是场景覆盖率。</p></div>';
      }
      /* 其他引擎回显 */
      var misc = [];
      if (ss.chi && (typeof ss.chi === 'object' || ss.chi)) misc.push('气劲 chi：<code>' + esc(JSON.stringify(ss.chi)) + '</code>');
      if (ss.stacks) misc.push('层数 stacks：<b>' + esc(String(ss.stacks)) + '</b>');
      if (ss.near) misc.push('near：<b>' + esc(String(ss.near)) + '</b>');
      if (ss.untouched) misc.push('untouched：<b>' + esc(String(ss.untouched)) + '</b>');
      if (misc.length) extraBlock += '<div class="misc-line">' + icon('info') + ' 引擎回显：' + misc.join(' · ') + '</div>';
    }
    /* 自动施放循环中的 buff：只列出周期模拟实际产生的，并解释为什么没计入这一发 */
    var loopRes = App.res && App.res.r;
    if (loopRes) {
      var lbu = loopRes.buffUptime || {}, lba = loopRes.buffAvg || {}, lkeys = Object.keys(lbu);
      loopBlock = '<section class="dash-card single-loop" aria-label="自动循环中的增益"><h3 class="card-h">' + icon('layers') + ' 自动循环中的增益 <span class="card-h-sub">来自当前周期模拟 · 未计入本单发</span></h3>' +
        (lkeys.length
          ? '<div class="loop-chips">' + lkeys.map(function (k) {
              var v = Number(lbu[k]) || 0;
              return '<span class="loop-chip" data-loop-src="' + esc(k) + '"><i class="dot" style="background:' + colorAt(lkeys.indexOf(k) + 1) + '"></i><b>' + esc(friendly(state, k)) + '</b> <code class="code-sm">' + esc(k) + '</code> · 平均 <b>' + DL.fmtNum(v, 2) + '×</b> 层（等效 ' + DL.fmtPct(v * 100, 1) + '）' + (Object.keys(lba).length ? '' : '') + '</span>';
            }).join('') + '</div>'
          : '<p class="muted">当前构筑在周期模拟窗口内没有产生任何自动循环增益（buffUptime 为空）。</p>') +
        '<p class="card-note">' + icon('info') + ' 这些增益由周期模拟里的自动施放 / 触发产生（例如普攻挂上的循环 buff），只在 <code>E.simulate</code> 中生效；单发验算走 <code>E.singleShot</code>，直接对当前技能的一击按上方状态复选框（0/1 假设）求值，<b>不跑循环、不调用 buff 施加</b>，所以它们<b>没有计入</b>「这一发期望伤害」。若某个循环 buff 的效果等价于某个状态位，可勾选对应「假设状态」在单发中观察；要看它们的真实覆盖与贡献，请到总览「增益覆盖」或状态轴。单发数值与周期总伤 / DPS 不可相加比较。</p></section>';
    }
    return '<div class="single-wrap">' +
      '<div class="dash-grid single-grid">' +
        '<section class="dash-card single-ctl"><h3 class="card-h">' + icon('spark') + ' 验算条件 <span class="card-h-sub">单发独立于循环；不影响方案与自动保存</span></h3>' +
          '<div class="single-row"><label class="single-label" for="ss-skill">技能</label><select id="ss-skill" data-single-skill data-fk="ss-skill">' + skillOpts + '</select></div>' +
          '<div class="single-row"><label class="single-label" for="ss-cast">第几次施放 castIndex</label><input id="ss-cast" class="num" type="number" inputmode="numeric" min="0" max="999" step="1" value="' + (sg.castIndex || 0) + '" data-single-cast data-fk="ss-cast"><span class="single-hint">0 = 默认；部分技能按施放次序变化</span></div>' +
          singleDynHtml(sg) +
          '<div class="single-row single-row-top"><span class="single-label">暴击假设</span><div class="single-crit-inline" role="group" aria-label="暴击假设"><button type="button" class="crit-btn' + (!sg.critHit ? ' is-on' : '') + '" data-action="single-crit" data-v="0" data-fk="ss-crit-0b" aria-pressed="' + (!sg.critHit) + '">未暴击</button><button type="button" class="crit-btn' + (sg.critHit ? ' is-on' : '') + '" data-action="single-crit" data-v="1" data-fk="ss-crit-1b" aria-pressed="' + (!!sg.critHit) + '">暴击</button></div></div>' +
          '<div class="single-row single-row-top"><span class="single-label">假设状态 <button type="button" class="linkbtn" data-action="single-states-reset" data-fk="ss-states-reset">按场景重置</button></span>' + stateChecks + '</div>' +
          '<p class="single-hint single-ctl-note">' + icon('info') + ' 状态复选框是「这一发命中时的敌人状态假设」，与场景覆盖率无关；默认按场景中非零覆盖率的状态置 1（易伤 / 健康等）。' + (cur && cur.text ? ' 技能说明：' + esc(cur.text) : '') + '</p>' +
        '</section>' +
        '<div class="single-result" data-live="single-result">' + headBlock + '</div>' +
      '</div>' +
      (partBlock ? '<section class="dash-card single-parts"><h3 class="card-h">' + icon('zap') + ' 段落与乘区概览 <span class="card-h-sub">每一段从基础到减伤依次相乘</span></h3>' + partBlock + '</section>' : '') +
      (chainBlock ? '<section class="dash-card single-chain"><h3 class="card-h">' + icon('list') + ' 逐区乘区链 <span class="card-h-sub">每行：本乘区 × 上一行累计 = 本行累计</span></h3>' + chainBlock + '</section>' : '') +
      (costBlock || '') +
      '<section class="dash-card single-trig"><h3 class="card-h">' + icon('spark') + ' 条件触发验算 <span class="card-h-sub">' + ((ss && ss.triggers) ? ss.triggers.length : 0) + ' 个候选 · 爆燃等单列不并入</span></h3>' + trigHtml + '</section>' +
      extraBlock +
      loopBlock +
      '</div>';
  }
  function E_STATE_KEYS() { return (window.Engine && window.Engine.STATE_KEYS) ? window.Engine.STATE_KEYS.slice() : ['vulnerable', 'elite', 'healthy', 'injured', 'slowed', 'immobilized', 'bleeding', 'poisoned', 'burning', 'distant']; }

  function diagnoseBody(state, sub) {
    if (sub === 'timeline') return timelineInner(state);
    if (sub === 'states') return statesInner(state);
    if (sub === 'single') return singleInner(state);
    return overviewInner(state);
  }
  var viewDiagnose = (views.diagnose = {
    id: 'diagnose', label: '诊断台', short: '诊断台', icon: 'activity', kicker: 'DIAGNOSE CONSOLE',
    render: function (state, sub) {
      sub = SUB_TABS.some(function (t) { return t.id === sub; }) ? sub : 'overview';
      return '<div class="view view-diagnose" data-view="diagnose" data-sub="' + sub + '">' +
        pageHead('DIAGNOSE CONSOLE · 诊断台', '诊断台',
          sub === 'single' ? '单发验算与周期隔离：选定技能、暴击假设与敌人状态，逐区展开乘区链；爆燃等条件触发单列，不并入这一发。' :
          sub === 'timeline' ? '技能轴：把引擎 events 还原成施放时刻刻度，核对 GCD 0.75s 与施法锁下的循环节奏。' :
          sub === 'states' ? '状态轴：把 stateTimeline 还原为增益区间甘特图，核对 buffUptime / buffAvg 的覆盖与时长。' :
          '总览：周期口径 DPS、技能构成、逐秒曲线、增益覆盖、法力与目标；先看「打多少、怎么构成」，再去技能轴 / 状态轴 / 单发验算查细节。',
          '<button type="button" class="btn btn-ghost" data-action="goto" data-href="#/plan" data-fk="diag-back">' + icon('sliders') + ' 回方案中心编辑</button>') +
        '<div class="diag-busy" data-live="diag-busy" role="status"' + (App.busy ? '' : ' hidden') + '>' + icon('refresh') + ' 正在重算当前方案…下方保留上一次结果（已降透明），计算完成后自动刷新。</div>' +
        '<div data-live="diag-top">' + diagTopInner(state) + '</div>' +
        subTabs(sub) +
        (sub === 'single' ? '' : scnSection(state)) +
        '<div data-live="diag-body" class="diag-body">' + diagnoseBody(state, sub) + '</div>' +
        '</div>';
    },
    mounted: function (root, state) { /* nothing */ },
    patch: function (root, state, stage) {
      var sub = root.getAttribute('data-sub') || 'overview';
      var top = $('[data-live="diag-top"]', root);
      if (top) top.innerHTML = diagTopInner(state);
      if (stage === 'scenario') {
        var scn = $('[data-live="scn-panel"]', root);
        if (scn) scn.innerHTML = ui.scenarioPanel(state);
      }
      var body = $('[data-live="diag-body"]', root);
      if (body) body.innerHTML = diagnoseBody(state, sub);
    },
    actions: {
      'tl-pick': function (el, state) {
        if (!App.ui) App.ui = {};
        App.ui.tlPick = { t: Number(el.getAttribute('data-t')) || 0, id: el.getAttribute('data-id'), kind: el.getAttribute('data-kind'), targets: Number(el.getAttribute('data-targets')) || 0 };
        viewDiagnose.patch(document.querySelector('[data-view="diagnose"]'), state, 'state');
        return true;
      },
      'tl-pick-clear': function (el, state) {
        if (App.ui) App.ui.tlPick = null;
        viewDiagnose.patch(document.querySelector('[data-view="diagnose"]'), state, 'state');
        return true;
      },
      'diag-snap': function (el, state) {
        var res = App.res;
        if (!res || !res.r) { DL.toast('当前还没有可快照的模拟结果', 'warn'); return true; }
        App.ui = App.ui || {};
        var snap = diagSnapFrom(diagResNow(res), state, res);
        snap.at = new Date(); snap.locked = true;
        App.ui.diagSnap = snap;
        var root = document.querySelector('[data-view="diagnose"]');
        if (root) viewDiagnose.patch(root, state, 'state');
        DL.announce('已把当前结果设为快照基线');
        DL.toast('已把当前结果设为快照', 'ok');
        return true;
      },
      'diag-bump': function (el, state) {
        var k = el.getAttribute('data-bump');
        var sc = state.scenario;
        if (k === 'dist') M.setScenarioValue(state, 'dist', Math.max(0, Math.round(((Number(sc.dist) || 0) - 0.5) * 10) / 10));
        else if (k === 'vuln') M.setScenarioValue(state, 'vulnUptime', Math.min(100, Math.round((Number(sc.vulnUptime) || 0) + 25)));
        else if (k === 'duration') M.setScenarioValue(state, 'duration', Math.min(600, Math.round((Number(sc.duration) || 60) + 30)));
        else if (k === 'hp') M.setScenarioValue(state, 'enemyHp', Math.max(1000, Math.round((Number(sc.enemyHp) || 1000) * 0.5 / 1000) * 1000));
        else return true;
        App.touch();
        App.flush();
        var root = document.querySelector('[data-view="diagnose"]');
        if (root) viewDiagnose.patch(root, state, 'scenario');
        DL.announce('已调整场景并同方案复跑');
        return true;
      },
      'diag-rerun': function (el, state) {
        App.touch();
        App.flush();
        var root = document.querySelector('[data-view="diagnose"]');
        if (root) viewDiagnose.patch(root, state, 'state');
        DL.toast('已按当前方案与场景重跑（快照不重置）', 'ok');
        return true;
      },
      'diag-focus': function (el, state) {
        var sel = el.getAttribute('data-target');
        var n = sel ? document.querySelector(sel) : null;
        if (n && n.scrollIntoView) n.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (n && n.setAttribute) { n.classList.add('is-flash'); window.setTimeout(function () { n.classList.remove('is-flash'); }, 1200); }
        return true;
      }
    }
  });
  /* =====================================================================
   * 3. 取舍台（A/B 对比）
   * ===================================================================== */
  function cmpUi() {
    if (!App.ui) App.ui = {};
    if (!App.ui.cmpMode) App.ui.cmpMode = 'b';
    if (!App.ui.cmpKind) App.ui.cmpKind = 'legend';
    if (!App.ui.cmpGearField) App.ui.cmpGearField = 'weaponDamage';
    if (!App.ui.cmpItemSlot) App.ui.cmpItemSlot = 'weapon';
    if (!App.ui.cmpAffixKind) App.ui.cmpAffixKind = 'main';
    if (!App.ui.cmpRuneSlot) App.ui.cmpRuneSlot = 0;
    if (!App.ui.cmpGenRarity) App.ui.cmpGenRarity = 'legendary';
    if (!App.ui.cmpGenIlvl) App.ui.cmpGenIlvl = 700;
    return App.ui;
  }
  function cmpMode() { return cmpUi().cmpMode === 'a' ? 'a' : 'b'; }
  function cmpTargetState() { return cmpMode() === 'a' ? (App.compare && App.compare.a) : App.state; }
  function cmpRestoreInto(dst, src) {
    Object.keys(dst).forEach(function (k) { delete dst[k]; });
    Object.keys(src).forEach(function (k) { dst[k] = DL.clone(src[k]); });
  }
  function cmpPushUndo(targetMode, label) {
    var cur = targetMode === 'a' ? App.compare.a : App.state;
    if (!cur) return;
    App.compare.undo = { target: targetMode, state: DL.clone(cur), label: label || '' };
  }
  function cmpCommit(targetMode, mutate, label) {
    var cur = targetMode === 'a' ? App.compare.a : App.state;
    if (!cur) return;
    cmpPushUndo(targetMode, label || '');
    mutate(cur);
    if (targetMode === 'a') {
      App.setCompareBase(cur);        /* 以当前 A 为准写回缓存与 store */
      App.ensureCompare();
    } else {
      App.touch();
    }
  }
  function cmpApplySpecTo(state, spec) {
    var next = App.applySpec(state, spec);
    state.talents = next.talents;
  }
  function cmpSkillPool(targetState, slot) {
    var c = D.CLASSES[targetState.cls] || { basics: [], strongs: [], specials: [] };
    var meta = M.SLOT_META.filter(function (m) { return m.key === slot; })[0] || {};
    var type = meta.type || 'special';
    if (type === 'basic') return c.basics || [];
    if (type === 'strong') return c.strongs || [];
    return c.specials || [];
  }
  function cmpPicker(state, A, B) {
    var u = cmpUi(), kind = u.cmpKind, target = cmpTargetState(), tm = cmpMode();
    var Dc = window.DLDecide;
    if (!target) return u.errorBox('基准 A 不可用：请先点「把当前设为基准 A」。');
    var html = '';
    if (kind === 'legend') {
      var list = M.legendariesFor(target.cls);
      html = '<div class="cmp-pick-head"><strong>选一件传奇' + (tm === 'a' ? '加到基准 A' : '加到当前 B') + '</strong><span class="muted">点已装备的传奇可卸下 · 共 ' + list.length + ' 件可选 · 高亮 = 当前已装备</span></div>' +
        '<div class="cmp-pick-grid cmp-leg-grid">' + list.map(function (l) {
          var on = target.legendaries.indexOf(l.id) >= 0, cm = M.confMeta(l.conf);
          return '<span class="cmp-leg-wrap"><button type="button" class="cmp-leg' + (on ? ' is-on' : '') + '" data-action="cmp-legend" data-id="' + esc(l.id) + '" data-fk="cml-' + esc(l.id) + '" aria-pressed="' + on + '" title="' + esc(l.text || '') + '"><span class="cmp-leg-name">' + (on ? icon('check') : '') + esc(l.name) + '</span><em>' + esc(l.slot) + ' · ' + cm.label + '</em></button>' + (Dc ? Dc.pinBtn({ kind: 'legend', key: l.id }, '锁定') : '') + '</span>';
        }).join('') + '</div>';
    } else if (kind === 'talent') {
      var st = M.talentStatus(target), specs = App.marginalSpecs(target), removes = [];
      st.rows.forEach(function (r) { r.items.forEach(function (it) { if (it.rank > 0) removes.push({ id: it.tal.id, name: it.tal.name, rank: it.rank, at: r.at }); }); });
      html = '<div class="cmp-pick-head"><strong>对' + (tm === 'a' ? '基准 A' : '当前 B') + '改一个天赋</strong><span class="muted">当前 ' + st.total + '/' + st.cap + ' 点 · 加/切换来自实时校验；负收益也会如实显示 ΔDPS</span></div>';
      if (specs.length) html += '<div class="cmp-pick-sub">加点 / 专精切换（' + specs.length + ' 个候选）</div><div class="cmp-talent-grid">' + specs.map(function (sp) {
        var label = (sp.type === 'switch' ? '切换 → ' : '+1 ') + sp.name, sub = sp.type === 'switch' ? '替换「' + sp.fromName + '」' : '第 ' + sp.nextRank + ' 点 · 门槛行 ' + sp.rowAt;
        return '<span class="cmp-tal-wrap"><button type="button" class="cmp-tal" data-action="cmp-talent" data-id="' + esc(sp.id) + '" data-fk="cmt-' + esc(sp.id) + '" title="' + esc(label + '：' + sub) + '"><span>' + esc(label) + '</span><em>' + esc(sub) + '</em></button>' + (Dc ? Dc.pinBtn({ kind: 'talent', key: sp.id }, '铆定') : '') + '</span>';
      }).join('') + '</div>';
      else html += '<div class="cmp-pick-empty">当前没有可加 / 可切换的天赋候选（已满 70 点或候选行未解锁）。可在下方先移除一点，或去配点台查看全部节点。</div>';
      if (removes.length) html += '<div class="cmp-pick-sub">移除 1 点（' + removes.length + ' 个已点节点）</div><div class="cmp-chiprow">' + removes.map(function (rm) {
        return '<button type="button" class="cmp-tal cmp-tal-rm" data-action="cmp-talent-remove" data-id="' + esc(rm.id) + '" data-fk="cmtr-' + esc(rm.id) + '" title="移除 1 点（当前 ' + rm.rank + ' 点）">− ' + esc(rm.name) + ' <em>' + rm.rank + '→' + (rm.rank - 1) + '</em></button>';
      }).join('') + '</div>';
    } else if (kind === 'skill') {
      html = '<div class="cmp-pick-head"><strong>对' + (tm === 'a' ? '基准 A' : '当前 B') + '换一个技能</strong><span class="muted">空槽也可选（空槽 = 不施放）</span></div><div class="cmp-skill-grid">' + M.SLOT_META.map(function (m) {
        var curId = target.skills[m.key] || '', pool = cmpSkillPool(target, m.key);
        var opts = '<option value="">— 空槽 —</option>' + pool.map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === curId ? ' selected' : '') + '>' + esc(s.name) + ' · ' + (s.pct != null ? s.pct + '%' : '功能') + '</option>'; }).join('');
        return '<label class="cmp-skill-row"><span>' + esc(m.label) + '</span><select data-cmp="skill:' + esc(m.key) + '" data-fk="cms-' + esc(m.key) + '">' + opts + '</select>' + (curId && Dc ? Dc.pinBtn({ kind: 'skill', key: m.key, skillId: curId, slotLabel: m.label, skillName: Dc.skillNameOf(target.cls, curId) }, '铆定') : '') + '</label>';
      }).join('') + '</div>';
    } else if (kind === 'equip') {
      var gb = target.gearBuild, genRar = u.cmpGenRarity, genIl = u.cmpGenIlvl;
      html = '<div class="cmp-pick-head"><strong>对' + (tm === 'a' ? '基准 A' : '当前 B') + '改整套装备</strong><span class="muted">整套生成 = 12 件装备（词条 / 传奇按生成规则）；已有构筑时重新生成会覆盖该侧全部装备</span></div>' +
        (gb ? '<div class="cmp-eq-sum">当前已有整套装备：<b>' + ((gb.slots || []).length) + '</b> 件 · 稀有度 <b>' + esc(RARITY_VI[gb.rarity] || M.rarityLabel(gb.rarity) || gb.rarity || '—') + '</b> · 装分 <b>' + esc(gb.ilvl != null ? gb.ilvl : '—') + '</b>' + (gb.name ? ' · ' + esc(gb.name) : '') + '</div>'
          : '<div class="cmp-pick-empty">' + (tm === 'a' ? '基准 A' : '当前 B') + ' 当前没有装备构筑（gearBuild = null，12 件装备按空槽处理）。先生成一套，再切到「装备」/「词条」标签做单件与单条词条对照。</div>') +
        '<div class="cmp-eq-row"><label><span>生成稀有度</span><select data-cmp="genRarity" data-fk="cmp-genrar">' + M.RARITY_KEYS.map(function (r) { return '<option value="' + esc(r) + '"' + (r === genRar ? ' selected' : '') + '>' + esc(RARITY_VI[r] || M.rarityLabel(r) || r) + '</option>'; }).join('') + '</select></label>' +
        '<label><span>生成装分（ilvl 1–2000）</span><input type="number" data-cmp="genIlvl" data-fk="cmp-genil" min="1" max="2000" step="10" value="' + esc(genIl) + '"></label>' +
        '<button type="button" class="btn btn-primary" data-action="cmp-equip-gen" data-fk="cmp-eqgen">' + (gb ? '重新生成整套装备' : '生成整套装备') + '</button>' +
        (gb ? '<button type="button" class="btn btn-ghost" data-action="cmp-equip-clear" data-fk="cmp-eqclear">清空整套装备</button>' : '') +
        '</div><p class="card-note">' + icon('info') + ' 生成后 A/B 的整套装备差异会计入 ΔDPS 与构成差；可用「撤销上一步」或「让 B 回到 A」回退。细调单件 / 词条请切「装备」/「词条」标签。</p>';
    } else if (kind === 'item') {
      var ikey = u.cmpItemSlot, gd = M.EQ_DEFS.filter(function (d) { return d.key === ikey; })[0] || M.EQ_DEFS[0];
      ikey = gd.key;
      var item = M.gearItem(target, ikey);
      var legList = M.legendariesFor(target.cls).filter(function (l) { return Dc && Dc.normalizeLegendSlot(l.slot) === Dc.normalizeLegendSlot(gd.name); });
      html = '<div class="cmp-pick-head"><strong>对' + (tm === 'a' ? '基准 A' : '当前 B') + '改单件装备</strong><span class="muted">选部位 → 卸下/恢复、稀有度、装分、roll、重掷、传奇身份</span></div>' +
        '<div class="cmp-eq-row"><label><span>装备部位</span><select data-cmp="itemSlot" data-fk="cmp-itemslot">' + M.EQ_DEFS.map(function (d) { return '<option value="' + esc(d.key) + '"' + (d.key === ikey ? ' selected' : '') + '>' + esc(d.name) + '</option>'; }).join('') + '</select></label></div>';
      if (!target.gearBuild) html += '<div class="cmp-pick-empty">该侧没有装备构筑（gearBuild = null）。先切到「整套装备」生成一套，才能逐件编辑。</div>';
      else if (!item) html += '<div class="cmp-pick-empty">整套装备里没有部位「' + esc(gd.name) + '」的记录；可回「整套装备」重新生成。</div>';
      else {
        var itemCaps = M.rarityCaps(item.rarity);
        var itemMaxRoll = itemCaps.roll === 'max';
        var itemRollVal = itemMaxRoll ? (M.RARITY_MAX_ROLL || 1.15) : (item.roll != null ? item.roll : '');
        html += '<div class="cmp-item-card"><div class="cmp-item-head"><b>' + esc(gd.name) + '</b> ' + (item.none ? '<span class="badge badge-warn">已卸下</span>' : '<span class="badge badge-ok">已装备</span>') + ' ' + (Dc ? Dc.pinBtn({ kind: 'item', key: ikey }, '铆定此件') : '') + '<span class="muted">当前主词条 ' + ((item.main || []).length) + ' 条 / 副词条 ' + ((item.secondary || []).length) + ' 条</span></div>' +
          '<div class="cmp-eq-row">' +
            '<button type="button" class="btn btn-sm ' + (item.none ? 'btn-primary' : 'btn-ghost') + '" data-action="cmp-item-none" data-fk="cmp-itemnone">' + (item.none ? '恢复装备' : '卸下这件') + '</button>' +
            '<label><span>稀有度</span><select data-cmp="itemRarity" data-fk="cmp-itemrar">' + M.RARITY_KEYS.map(function (r) { return '<option value="' + esc(r) + '"' + (r === item.rarity ? ' selected' : '') + '>' + esc(RARITY_VI[r] || M.rarityLabel(r) || r) + '</option>'; }).join('') + '</select></label>' +
            '<label><span>装分 ilvl</span><input type="number" data-cmp="itemIlvl" data-fk="cmp-itemilvl" min="1" max="2000" step="10" value="' + esc(item.ilvl != null ? item.ilvl : '') + '"></label>' +
            '<label><span>roll</span><input type="number" data-cmp="itemRoll" data-fk="cmp-itemroll" min="0.1" max="5" step="0.05" value="' + esc(itemRollVal) + '"' + (itemMaxRoll ? ' disabled title="远古传奇 / 黑雾为满掷，系数固定 1.15"' : '') + '></label>' +
            '<button type="button" class="btn btn-sm btn-ghost" data-action="cmp-item-reroll" data-fk="cmp-itemreroll">重掷词条</button>' +
          '</div>' +
          '<div class="cmp-eq-row"><label><span>传奇身份</span><select data-cmp="itemLeg" data-fk="cmp-itemleg"><option value="">— 无传奇 —</option>' + legList.map(function (l) { return '<option value="' + esc(l.id) + '"' + (item.leg === l.id ? ' selected' : '') + '>' + esc(l.name) + '</option>'; }).join('') + '</select></label>' +
          '<span class="muted">词条细调切「词条」标签；改稀有度 / 装分 / roll 会按规则重建该件词条。</span></div></div>';
      }
    } else if (kind === 'affix') {
      var akey = u.cmpItemSlot, adef = M.EQ_DEFS.filter(function (d) { return d.key === akey; })[0] || M.EQ_DEFS[0];
      akey = adef.key;
      var aitem = M.gearItem(target, akey), ak = u.cmpAffixKind === 'secondary' ? 'secondary' : 'main';
      var acaps = M.rarityCaps(aitem ? aitem.rarity : 'legendary');
      var cap = ak === 'secondary' ? acaps.secondary : acaps.main, arr = aitem ? ((ak === 'secondary' ? aitem.secondary : aitem.main) || []) : [];
      html = '<div class="cmp-pick-head"><strong>对' + (tm === 'a' ? '基准 A' : '当前 B') + '改单条词条</strong><span class="muted">选部位与词条类型 → 移除 / 加入单条词条；该件容量：主词条 ' + acaps.main + ' 条、副词条 ' + acaps.secondary + ' 条</span></div>' +
        '<div class="cmp-eq-row"><label><span>装备部位</span><select data-cmp="itemSlot" data-fk="cmp-affslot">' + M.EQ_DEFS.map(function (d) { return '<option value="' + esc(d.key) + '"' + (d.key === akey ? ' selected' : '') + '>' + esc(d.name) + '</option>'; }).join('') + '</select></label>' +
        '<label><span>词条类型</span><select data-cmp="affixKind" data-fk="cmp-affkind"><option value="main"' + (ak === 'main' ? ' selected' : '') + '>主词条（上限 ' + acaps.main + '）</option><option value="secondary"' + (ak === 'secondary' ? ' selected' : '') + '>副词条（上限 ' + acaps.secondary + '）</option></select></label></div>';
      if (!target.gearBuild || !aitem) html += '<div class="cmp-pick-empty">该侧没有装备构筑或缺少「' + esc(adef.name) + '」记录；请先到「整套装备」生成。</div>';
      else {
        var pools = M.gearPools(target.cls, akey), allow = ak === 'main' ? (pools.main || []) : (pools.secondary || []);
        var avail = allow.filter(function (st) { return arr.indexOf(st) < 0; });
        html += '<div class="cmp-aff-card"><div class="cmp-aff-head"><b>' + esc(adef.name) + ' · ' + (ak === 'secondary' ? '副词条' : '主词条') + '</b><span class="muted">' + arr.length + ' / ' + cap + ' 条</span></div>';
        if (arr.length) html += '<div class="cmp-aff-list">' + arr.map(function (st, j) {
          return '<span class="cmp-aff-item"><span class="cmp-aff-name">' + esc(M.gearAffixName(st)) + '</span><button type="button" class="btn btn-sm btn-ghost" data-action="cmp-affix-remove" data-key="' + esc(akey) + '" data-kind="' + esc(ak) + '" data-index="' + j + '" data-fk="cmp-affrm-' + esc(akey + '-' + ak + '-' + j) + '">移除</button>' + (Dc ? Dc.pinBtn({ kind: 'affix', key: akey, affKind: ak, stat: st, statName: M.gearAffixName(st) }, '铆定') : '') + '</span>';
        }).join('') + '</div>';
        else html += '<div class="cmp-pick-empty">当前没有' + (ak === 'secondary' ? '副词条' : '主词条') + '。</div>';
        if (arr.length >= cap) html += '<p class="card-note">' + icon('info') + ' 已达容量上限（' + cap + ' 条）；先移除一条，或切换词条类型后再加入。</p>';
        else if (avail.length) html += '<div class="cmp-eq-row"><label><span>加入一条词条</span><select data-cmp="affixAdd" data-fk="cmp-affadd"><option value="">— 选择要加入的词条（选中即加入） —</option>' + avail.map(function (st) { return '<option value="' + st + '">' + esc(M.gearAffixName(st)) + '</option>'; }).join('') + '</select></label></div>';
        else html += '<p class="card-note">' + icon('info') + ' 该部位在' + (ak === 'secondary' ? '副' : '主') + '词条池里已没有可加入的新词条。</p>';
        html += '</div>';
      }
    } else if (kind === 'rune') {
      var rlist = M.classRunes(target.cls), rslots = target.runeSlots || [];
      html = '<div class="cmp-pick-head"><strong>对' + (tm === 'a' ? '基准 A' : '当前 B') + '改符文页</strong><span class="muted">' + M.RUNE_SLOTS + ' 槽 · 等级 1–' + M.RUNE_MAX_LEVEL + ' · 同一符文不可重复装配 · 选「空槽」即卸下</span></div><div class="cmp-rune-list">';
      for (var ri = 0; ri < M.RUNE_SLOTS; ri++) {
        (function (i) {
          var s = rslots[i] || null, curId = s ? s.id : '';
          var opts = '<option value="">— 空槽 —</option>' + rlist.map(function (r) { return '<option value="' + esc(r.id) + '"' + (r.id === curId ? ' selected' : '') + '>' + esc(r.name) + (r.typeName ? ' · ' + esc(r.typeName) : '') + '</option>'; }).join('');
          html += '<div class="cmp-rune-row"><span class="cmp-rune-idx">#' + (i + 1) + '</span><select data-cmp="runeSlot:' + i + '" data-fk="cmp-rune-' + i + '">' + opts + '</select>' +
            (s ? '<label><span>Lv</span><input type="number" data-cmp="runeLv:' + i + '" data-fk="cmp-runelv-' + i + '" min="1" max="' + M.RUNE_MAX_LEVEL + '" step="1" value="' + s.level + '"></label>' + (Dc ? Dc.pinBtn({ kind: 'rune', id: s.id, idx: i, level: s.level, runeName: ((M.runeById(s.id) || {}).name || s.id) }, '铆定') : '') : '<span class="muted">空</span>') + '</div>';
        })(ri);
      }
      html += '</div><p class="card-note">' + icon('info') + ' 符文套装效果随槽位自动重算；整页差异会计入 ΔDPS 与构成差。</p>';
    } else if (kind === 'minion') {
      var mlist = D.MINIONS || [], curM = target.minionId || '';
      html = '<div class="cmp-pick-head"><strong>对' + (tm === 'a' ? '基准 A' : '当前 B') + '改仆从</strong><span class="muted">最多 1 个仆从 · 等级 1–10 · 备鞍 = 仆从效果 +15%</span></div>' +
        '<div class="cmp-eq-row"><label><span>仆从</span><select data-cmp="minionId" data-fk="cmp-minion"><option value="">— 不带仆从 —</option>' + mlist.map(function (mn) { return '<option value="' + esc(mn.id) + '"' + (mn.id === curM ? ' selected' : '') + '>' + esc(mn.name) + ' · ' + esc(mn.rarity || '') + '</option>'; }).join('') + '</select></label>' + (curM && Dc ? Dc.pinBtn({ kind: 'minion', key: curM }, '铆定此仆从') : '') + '</div>' +
        '<div class="cmp-eq-row"><label><span>仆从等级</span><input type="number" data-cmp="minionLevel" data-fk="cmp-minionlv" min="1" max="10" step="1" value="' + esc(target.minionLevel != null ? target.minionLevel : 10) + '"></label>' +
        '<label class="cmp-check"><input type="checkbox" data-cmp="minionReins" data-fk="cmp-minionreins"' + (target.minionReins ? ' checked' : '') + '><span>备鞍（+15% 仆从效果）</span></label>' +
        (target.minionGearBuild ? '<span class="muted">仆从装备：' + esc(target.minionGearBuild.name || '已配置') + '</span>' : '') + '</div>' +
        '<p class="card-note">' + icon('info') + ' 这里只换仆从身份 / 等级 / 备鞍；仆从装备配置原样保留。差异会计入 ΔDPS 与构成差。</p>';
    } else {
      var field = u.cmpGearField, fd = M.GEAR_FIELDS.filter(function (f) { return f.path === field; })[0] || M.GEAR_FIELDS[0];
      var curVal = M.getGearValue(target, fd.path);
      html = '<div class="cmp-pick-head"><strong>对' + (tm === 'a' ? '基准 A' : '当前 B') + '改一个面板值</strong><span class="muted">选属性 → 输入新值 → 应用；范围 ' + fd.min + '–' + fd.max + (fd.unit ? ' ' + fd.unit : '') + '</span></div>' +
        '<div class="cmp-gear-row"><label><span>属性</span><select data-cmp="gearField" data-fk="cmg-field">' + M.GEAR_FIELDS.map(function (f) { return '<option value="' + esc(f.path) + '"' + (f.path === fd.path ? ' selected' : '') + '>' + esc(f.label) + (f.unit ? '（' + esc(f.unit) + '）' : '') + '</option>'; }).join('') + '</select></label>' +
        '<label><span>新值（当前 ' + esc(curVal) + '）</span><input type="number" id="cmp-gear-val" data-cmp="gearVal" data-fk="cmg-val" step="' + esc(fd.step || 1) + '" value="' + esc(curVal) + '"></label>' +
        '<button type="button" class="btn btn-primary" data-action="cmp-gear-apply" data-fk="cmg-apply">应用这个改动</button></div>' +
        '<p class="card-note">' + icon('info') + ' 只改这一项；应用后 A/B 差异、ΔDPS、构成差会立即刷新，可用下方「撤销上一步」回退。</p>';
    }
    return html;
  }
  function cmpDeltaHtml(A, aRes, B, bRes) {
    var aDps = aRes && aRes.r ? aRes.r.dps : null, bDps = bRes && bRes.r ? bRes.r.dps : null;
    var aTxt = aDps != null ? DL.fmtWan(aDps) : (App.compare.aErr ? '基准 A 无法计算' : '—');
    var bTxt = bDps != null ? DL.fmtWan(bDps) : (App.err ? '当前 B 无法计算' : '—');
    var sc = cmpSceneInfo(A, B);
    var delta = (sc.same && aDps != null && bDps != null) ? bDps - aDps : null;
    var pct = (delta != null && aDps > 0) ? delta / aDps * 100 : null;
    var dCls = delta == null ? '' : (delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : 'is-flat');
    var deltaInner;
    if (!sc.same) deltaInner = '<div class="cmp-scene-warn" role="alert">' + icon('alert') + ' <b>场景不一致，ΔDPS 暂不显示（不同场景的 DPS 不能相减）。</b><span>差异：' + esc(sc.diff.map(function (d) { return d.label + ' ' + d.from + '→' + d.to; }).join('；')) + '。对齐场景后再对比：</span>' + cmpAlignButtons() + '</div>';
    else if (delta == null) deltaInner = '<p class="cmp-delta-empty">A 或 B 当前没有有效结果，无法计算差值。修正输入或换一个合法改动。</p>';
    else if (Math.abs(delta) < 1e-9) deltaInner = '<p class="cmp-delta-empty">A 与 B 当前数值完全一致（ΔDPS = 0）。选一个改动后这里会显示差值。</p>';
    else deltaInner = '<div class="cmp-delta-main"><span class="cmp-delta-arrow">' + (delta > 0 ? '▲' : '▼') + '</span><strong>' + (delta > 0 ? '+' : '') + DL.fmtWan(delta) + '</strong><span class="cmp-delta-pct">' + DL.fmtPct(pct, 2, true) + '</span></div><div class="cmp-delta-sub">按周期口径 DPS 计算：Δ = B − A；百分比 = Δ ÷ A；同场景（全部场景字段一致）</div>';
    return '<section class="glass cmp-result ' + dCls + '" aria-label="A/B 对比结果" aria-live="polite">' +
      '<div class="cmp-scene-row"><span class="cmp-scene-badge ' + (sc.same ? 'is-ok' : 'is-bad') + '" data-cmp-scene="' + (sc.same ? 'same' : 'diff') + '">' + icon(sc.same ? 'check' : 'alert') + ' ' + (sc.same ? '同场景 · 可作差' : '场景不一致 · 不作差') + '</span><span class="cmp-scene-txt" title="A 场景">A：' + esc(sc.aText || '—') + '</span><span class="cmp-scene-txt" title="B 场景">B：' + esc(sc.bText || '—') + '</span></div>' +
      '<div class="cmp-side cmp-side-a"><p class="eyebrow">A · 基准快照</p><div class="cmp-dps">' + aTxt + '</div><span class="cmp-side-name">' + esc((A && A.name) || '基准方案') + '</span>' +
        '<div class="cmp-side-meta">' + (aRes && aRes.r ? '总伤 ' + DL.fmtWan(aRes.r.total) + ' · 周期 ' + DL.fmtNum(aRes.r.cycle, 3) + 's · ' + (aRes.r.killTime != null ? '击杀 ' + DL.fmtSec(aRes.r.killTime) : '未击杀') : esc(App.compare.aErr || '—')) + '</div></div>' +
      '<div class="cmp-vs" aria-hidden="true"><span>VS</span></div>' +
      '<div class="cmp-side cmp-side-b"><p class="eyebrow">B · 当前方案</p><div class="cmp-dps">' + bTxt + '</div><span class="cmp-side-name">' + esc((B && B.name) || '当前方案') + '</span>' +
        '<div class="cmp-side-meta">' + (bRes && bRes.r ? '总伤 ' + DL.fmtWan(bRes.r.total) + ' · 周期 ' + DL.fmtNum(bRes.r.cycle, 3) + 's · ' + (bRes.r.killTime != null ? '击杀 ' + DL.fmtSec(bRes.r.killTime) : '未击杀') : esc(App.err || '—')) + '</div></div>' +
      '<div class="cmp-delta">' + deltaInner + '</div></section>';
  }
  function cmpSceneInfo(A, B) {
    var info = { same: true, diff: [], aText: '', bText: '' };
    try {
      if (window.DLDecide && A && B) {
        var ca = M.buildCfg(A), cb = M.buildCfg(B);
        info.aText = DL.Decide.scenarioText(ca); info.bText = DL.Decide.scenarioText(cb);
        info.same = DL.Decide.scenarioSame(ca, cb);
        info.diff = info.same ? [] : DL.Decide.scenarioDiff(ca, cb);
      }
    } catch (e) { /* 场景信息只做提示，不影响主结果 */ }
    return info;
  }
  function cmpAlignButtons() {
    return '<div class="cmp-scene-btns"><button type="button" class="btn btn-sm btn-primary" data-action="cmp-align-scenario" data-v="a2b" data-fk="cmp-align-a2b" title="把基准 A 的场景字段改成与 B 一致">把 A 的场景对齐到 B</button><button type="button" class="btn btn-sm btn-ghost" data-action="cmp-align-scenario" data-v="b2a" data-fk="cmp-align-b2a" title="把当前 B 的场景字段改成与 A 一致">把 B 的场景对齐到 A</button></div>';
  }
  function cmpGateInfo(aRes, bRes) {
    var out = { totalA: 0, totalB: 0, changed: [], rows: [] };
    if (!aRes || !bRes || !aRes.r || !bRes.r || !window.DLDecide) return out;
    var ha = DL.Decide.hitStats(aRes.r), hb = DL.Decide.hitStats(bRes.r), ids = {};
    Object.keys(ha).forEach(function (k) { ids[k] = 1; }); Object.keys(hb).forEach(function (k) { ids[k] = 1; });
    out.totalA = DL.Decide.noTargetTotal(aRes.r); out.totalB = DL.Decide.noTargetTotal(bRes.r);
    Object.keys(ids).forEach(function (id) {
      var a = ha[id] || {}, b = hb[id] || {};
      var ntA = a.noTarget || 0, ntB = b.noTarget || 0;
      var changed = ntA !== ntB || (a.casts || 0) !== (b.casts || 0) || (a.hits || 0) !== (b.hits || 0) || Math.abs((a.dmg || 0) - (b.dmg || 0)) > 1e-6;
      if (!changed && !ntA && !ntB) return;
      var row = { id: id, name: (M.skillDef(App.state.cls, id) || {}).name || id, a: a, b: b };
      out.rows.push(row);
      if (ntA !== ntB || (a.casts || 0) !== (b.casts || 0) || (a.hits || 0) !== (b.hits || 0)) out.changed.push(row);
    });
    out.rows.sort(function (x, y) { return Math.abs((y.b.dmg || 0) - (y.a.dmg || 0)) - Math.abs((x.b.dmg || 0) - (x.a.dmg || 0)); });
    return out;
  }
  function cmpGateHtml(aRes, bRes) {
    if (!aRes || !bRes || !aRes.r || !bRes.r) return '<p class="muted">A / B 都有有效结果后，这里单列命中 / 门控归因。</p>';
    var g = cmpGateInfo(aRes, bRes);
    var dGate = g.totalB - g.totalA;
    var head;
    if (dGate !== 0) head = '<div class="cmp-gate-alert" role="note">' + icon('alert') + ' <b>门控 / 命中发生变化：</b>noTarget 合计 A ' + g.totalA + ' → B ' + g.totalB + '（' + (dGate > 0 ? '+' : '') + dGate + ' 次）。命中次数变化导致的 ΔDPS 不应归因到乘区 / 数值；逐技能归因见下表（把鼠标悬停 / 点开各技能行看 noTarget 与施放、命中）。</div>';
    else head = '<div class="cmp-gate-ok">' + icon('check') + ' 两侧 noTarget 合计均为 <b>' + g.totalA + '</b>：没有技能因射程 / 命中门控丢失施放。' + (g.rows.length ? '施放 / 命中 / 伤害仍有变化的技能如下表。' : '各技能施放与命中次数完全一致。') + '</div>';
    if (!g.rows.length) return head;
    var rows = g.rows.map(function (r) {
      var a = r.a, b = r.b, dd = (b.dmg || 0) - (a.dmg || 0);
      var attr;
      if ((b.noTarget || 0) > (a.noTarget || 0)) attr = '门控变差：命中被拦下 +' + ((b.noTarget || 0) - (a.noTarget || 0)) + ' 次；该技能伤害 ' + (dd > 0 ? '+' : '') + DL.fmtWan(dd) + ' 属门控失效，不是乘区收益。';
      else if ((b.noTarget || 0) < (a.noTarget || 0)) attr = '门控改善：noTarget 少 ' + ((a.noTarget || 0) - (b.noTarget || 0)) + ' 次；该技能伤害 ' + (dd > 0 ? '+' : '') + DL.fmtWan(dd) + ' 至少有门控改善的贡献。';
      else if ((a.casts || 0) !== (b.casts || 0) || (a.hits || 0) !== (b.hits || 0)) attr = '施放 / 命中变化：casts ' + (a.casts || 0) + '→' + (b.casts || 0) + '，hits ' + (a.hits || 0) + '→' + (b.hits || 0) + '；该技能伤害 ' + (dd > 0 ? '+' : '') + DL.fmtWan(dd) + '，属循环 / 命中变化，不是纯乘区。';
      else attr = '施放 / 命中 / 门控均未变，伤害 ' + (dd > 0 ? '+' : '') + DL.fmtWan(dd) + ' 属乘区 / 数值变化。';
      return '<tr><td><b>' + esc(r.name) + '</b> <code class="code-sm">' + esc(r.id) + '</code></td><td class="num">' + (a.casts || 0) + ' → ' + (b.casts || 0) + '</td><td class="num">' + (a.hits || 0) + ' → ' + (b.hits || 0) + '</td><td class="num ' + ((b.noTarget || 0) - (a.noTarget || 0) > 0 ? 'down-text' : (b.noTarget || 0) - (a.noTarget || 0) < 0 ? 'up-text' : '') + '">' + (a.noTarget || 0) + ' → ' + (b.noTarget || 0) + '</td><td class="num ' + (dd > 0 ? 'up-text' : dd < 0 ? 'down-text' : '') + '">' + (Math.abs(dd) < 1e-6 ? '0' : (dd > 0 ? '+' : '') + DL.fmtWan(dd)) + '</td><td class="cmp-gate-attr">' + esc(attr) + '</td></tr>';
    }).join('');
    return head + '<div class="cmp-gate-wrap"><table class="cmp-gate-table"><thead><tr><th>技能</th><th>施放 A→B</th><th>命中 A→B</th><th>noTarget A→B</th><th>伤害差</th><th>归因（门控 / 命中 vs 乘区）</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  function cmpPinText(p, state) {
    if (p.kind === 'talent') { var idx = M.talentIndex(state.cls), d = idx[p.key]; return '铆定「' + (d ? d.tal.name : p.key) + '」'; }
    if (p.kind === 'legend') { var l = M.legendaryById(p.key); return '锁定「' + (l ? l.name : p.key) + '」'; }
    if (p.kind === 'item') { var def = M.EQ_DEFS.filter(function (d) { return d.key === p.key; })[0]; return '铆定「' + (def ? def.name : p.key) + '」'; }
    if (p.kind === 'skill') return '铆定「' + (p.skillName || p.skillId) + '」';
    if (p.kind === 'rune') return '铆定「' + (p.runeName || p.id) + '」';
    if (p.kind === 'minion') { var mn = M.minionById(p.key); return '铆定「' + (mn ? mn.name : p.key) + '」'; }
    return '＋ 铆定';
  }
  function cmpPinRow(A, B) {
    if (!A || !B || !window.DLDecide) return '';
    var pins = [], seen = {}, Dc = DL.Decide;
    function push(p) { var k = Dc.encode(p); if (seen[k]) return; seen[k] = 1; pins.push(p); }
    var tids = {};
    Object.keys(A.talents || {}).forEach(function (k) { tids[k] = 1; }); Object.keys(B.talents || {}).forEach(function (k) { tids[k] = 1; });
    Object.keys(tids).forEach(function (id) { if ((Math.floor(Number(B.talents[id])) || 0) > (Math.floor(Number(A.talents[id])) || 0)) push({ kind: 'talent', key: id }); });
    (B.legendaries || []).forEach(function (id) { if ((A.legendaries || []).indexOf(id) < 0) push({ kind: 'legend', key: id }); });
    M.SLOT_META.forEach(function (m) {
      var sa = A.skills[m.key] || '', sb = B.skills[m.key] || '';
      if (sa !== sb && sb) push({ kind: 'skill', key: m.key, skillId: sb, slotLabel: m.label, skillName: Dc.skillNameOf(B.cls, sb) });
    });
    M.EQ_DEFS.forEach(function (d) {
      var ia = M.gearItem(A, d.key), ib = M.gearItem(B, d.key);
      if (JSON.stringify(ia || null) !== JSON.stringify(ib || null) && ib && !ib.none) push({ kind: 'item', key: d.key });
    });
    for (var i = 0; i < M.RUNE_SLOTS; i++) {
      var ra = (A.runeSlots || [])[i], rb = (B.runeSlots || [])[i];
      if (JSON.stringify(ra || null) !== JSON.stringify(rb || null) && rb) push({ kind: 'rune', id: rb.id, idx: i, level: rb.level, runeName: (M.runeById(rb.id) || {}).name || rb.id });
    }
    if ((A.minionId || '') !== (B.minionId || '') && B.minionId) push({ kind: 'minion', key: B.minionId });
    if (!pins.length) return '';
    return '<div class="cmp-pin-row"><span class="cmp-pin-label">' + icon('lock') + ' 把 B 相对 A 的改动用「铆定」写进共享约束清单（三台共享；配点台 / 最优台求解时强制落地）：</span><div class="cmp-pin-btns">' + pins.map(function (p) { return Dc.pinBtn(p, cmpPinText(p, B)); }).join('') + '</div></div>';
  }
  function cmpVerdictHtml(A, aRes, B, bRes, sc) {
    if (!A || !B) return '<p class="muted">基准 A 不可用时无法下结论。</p>';
    var ar = aRes && aRes.r, br = bRes && bRes.r;
    var diffs = M.diffStates(A, B).filter(function (d) { return d.kind !== 'scenario'; });
    var aDps = ar ? ar.dps : null, bDps = br ? br.dps : null;
    var delta = (sc.same && aDps != null && bDps != null) ? bDps - aDps : null;
    var pct = (delta != null && aDps > 0) ? delta / aDps * 100 : null;
    var concl, ccls;
    if (!sc.same) { ccls = 'warn'; concl = '场景不一致，暂不能给「留不留」的 ΔDPS 结论。先对齐场景（同一场景下重算 A / B）再看差：不同场景的 DPS 不能相减。'; }
    else if (!diffs.length) { ccls = 'flat'; concl = 'A 与 B 完全相同（没有改动），无取舍可言。在上方选一个候选改动 B（或 A）再回来看结论。'; }
    else if (delta == null) { ccls = 'warn'; concl = '有一侧没有有效结果（见上方错误），无法下结论。'; }
    else if (Math.abs(delta) < 1e-6) { ccls = 'flat'; concl = '同场景下 B 与 A 的周期 DPS 持平（Δ = 0）：仅当你需要非 DPS 收益（功能 / 机制 / 手感）时才值得留在 B，否则留在 A。'; }
    else if (delta > 0) { ccls = 'up'; concl = '同场景下 B 优于 A：DPS +' + DL.fmtWan(delta) + '（' + DL.fmtPct(pct, 2, true) + '）。若下方「代价」可接受，值得把 B 留在方案里。'; }
    else { ccls = 'down'; concl = '同场景下 B 劣于 A：DPS ' + DL.fmtWan(delta) + '（' + DL.fmtPct(pct, 2, true) + '）。除非你明确需要「代价」之外的非 DPS 收益，否则不建议保留 B 的改动。'; }
    var basis = [];
    if (sc.same && delta != null && Math.abs(delta) > 1e-6) basis.push('两套方案用同一场景、同一引擎全量 simulate 算周期 DPS；Δ = B − A（' + DL.fmtWan(bDps) + ' − ' + DL.fmtWan(aDps) + '）。');
    if (diffs.length) basis.push('改动 ' + diffs.length + ' 项：' + diffs.slice(0, 6).map(function (d) { return d.text; }).join('；') + (diffs.length > 6 ? ' …' : '') + '。');
    if (ar && br) {
      var ids = {}, bd = br.breakdown || {}, ad = ar.breakdown || {};
      Object.keys(ad).forEach(function (k) { ids[k] = 1; }); Object.keys(bd).forEach(function (k) { ids[k] = 1; });
      var rowsB = Object.keys(ids).map(function (id) { return { id: id, name: (M.skillDef(B.cls, id) || {}).name || id, dd: ((bd[id] || {}).dmg || 0) - ((ad[id] || {}).dmg || 0) }; });
      rowsB.sort(function (x, y) { return Math.abs(y.dd) - Math.abs(x.dd); });
      var top = rowsB.filter(function (r) { return Math.abs(r.dd) > 1e-6; }).slice(0, 4);
      if (top.length) basis.push('DPS 变化主要来自：' + top.map(function (r) { return r.name + ' ' + (r.dd > 0 ? '+' : '') + DL.fmtWan(r.dd); }).join('，') + '（逐技能明细见下方「构成差」）。');
    }
    var g = cmpGateInfo(aRes, bRes);
    if (g.totalA !== g.totalB || g.changed.length) basis.push('命中 / 门控：noTarget 合计 A ' + g.totalA + ' → B ' + g.totalB + (g.changed.length ? '；' + g.changed.length + ' 个技能的施放 / 命中 / 门控有变化，归因单列在下方「命中 / 门控归因」' : '') + '。');
    else basis.push('命中 / 门控：两侧 noTarget 合计均为 ' + g.totalA + '，没有技能因射程 / 命中门控丢施放。');
    var cost = [];
    if (diffs.length) {
      var removedLeg = diffs.filter(function (d) { return d.kind === 'legend' && /^卸下传奇/.test(d.text); });
      var pa = M.talentPoints(A), pb = M.talentPoints(B), dp = pb - pa;
      cost.push('天赋点：A ' + pa + ' → B ' + pb + (dp !== 0 ? '（' + (dp > 0 ? '+' : '') + dp + ' 点）' : ''));
      cost.push('传奇：A ' + (A.legendaries || []).length + ' 件 → B ' + (B.legendaries || []).length + ' 件' + (removedLeg.length ? '（' + removedLeg.map(function (d) { return '失去 ' + d.text.replace(/^卸下传奇/, ''); }).join('、') + '）' : ''));
      var aMain = 0, aSec = 0, bMain = 0, bSec = 0;
      (A.gearBuild && A.gearBuild.slots || []).forEach(function (s) { if (s && !s.none) { aMain += (s.main || []).length; aSec += (s.secondary || []).length; } });
      (B.gearBuild && B.gearBuild.slots || []).forEach(function (s) { if (s && !s.none) { bMain += (s.main || []).length; bSec += (s.secondary || []).length; } });
      if (aMain !== bMain || aSec !== bSec || (A.gearBuild ? 1 : 0) !== (B.gearBuild ? 1 : 0)) cost.push('装备词条：主词条 A ' + aMain + ' → B ' + bMain + '，副词条 A ' + aSec + ' → B ' + bSec + '（按非卸下装备计）');
      var panelChanged = diffs.filter(function (d) { return d.kind === 'gear'; }).map(function (d) { return d.text; });
      if (panelChanged.length) cost.push('面板值连锁变化：' + panelChanged.slice(0, 4).join('；') + (panelChanged.length > 4 ? ' …' : ''));
      var ned = diffs.filter(function (d) { return d.kind === 'skill' || d.kind === 'level'; });
      if (ned.length) cost.push('技能 / 等级：' + ned.map(function (d) { return d.text; }).join('；'));
      var rd = diffs.filter(function (d) { return d.kind === 'rune' || d.kind === 'minion' || d.kind === 'gem'; });
      if (rd.length) cost.push(rd.map(function (d) { return d.text; }).join('；'));
      if (!removedLeg.length && dp <= 0 && aMain === bMain && aSec === bSec) cost.push('没有明显被移除的资源（天赋点未增、传奇未减、词条未减）；若 Δ 为负，多为乘区稀释 / 阈值掉档 / 门控变化（见归因）。');
    } else cost.push('无改动 → 无代价。');
    var con = window.DLDecide ? DL.Decide.check(B) : null;
    if (con && !con.ok) cost.push('约束清单可行性：未通过 — ' + con.conflicts.map(function (c) { return c.msg; }).join('；'));
    else if (con && con.total) cost.push('约束清单可行性：通过（已满足 ' + (con.total - con.pending) + '/' + con.total + ' 条；' + (con.pending ? '待落地 ' + con.pending + ' 条' : '全部已落地') + '）');
    var checks = [];
    checks.push('到 <b>诊断台</b> 用「诊断当前 B」同场景复跑：' + esc(sc.bText || '按 B 的当前场景') + '；核对全量 DPS 是否等于上方 B。');
    checks.push('在场景区抄下 B 的距离 / 敌数 / 敌血 / 时长 / 易伤 / 精英 / 抗性等参数，确认与 A 完全一致（上方徽标显示「同场景 · 可作差」）。');
    checks.push('看下方「命中 / 门控归因」：若 noTarget 或施放 / 命中次数变化，先把归因落到门控 / 循环，再谈乘区与数值；必要时在诊断台改 dist 重跑确认。');
    checks.push('到 <b>方案中心</b> 保存 B 快照，回诊断台复跑同一快照，验证结果可复现；或在 <b>最优台</b> 跑多系统组合后回到本台复核数字。');
    checks.push('对 Δ 有疑问时用撤销 / 「让 B 回到 A」回退，一次只改一项再复测；满意后「把当前 B 设为基准 A」进入下一轮。');
    var mk = function (t, items) { return '<div class="cmp-vd-part"><h3 class="cmp-vd-h">' + t + '</h3><ul>' + items.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></div>'; };
    return '<div class="cmp-verdict is-' + ccls + '" data-cmp-verdict="' + ccls + '"><div class="cmp-vd-concl"><span class="cmp-vd-tag">' + (ccls === 'up' ? '结论 · 留 B' : ccls === 'down' ? '结论 · 留 A' : ccls === 'flat' ? '结论 · 持平' : '结论 · 待定') + '</span><p>' + esc(concl) + '</p></div>' +
      '<div class="cmp-vd-grid">' + mk('依据', basis) + mk('代价', cost) + mk('验证方法', checks) + '</div></div>';
  }
  function cmpDiffHtml(A, B) {
    var diffs = M.diffStates(A, B);
    if (!diffs.length) return '<div class="cmp-nodiff">' + icon('equals') + ' <b>A 与 B 当前完全一致。</b><span class="muted">在上方选一个传奇 / 天赋 / 技能 / 面板值改动 B（或 A），这里会列出差异。</span></div>';
    return '<div class="cmp-diffchips">' + diffs.map(function (d) { return '<span class="diffchip diff-' + esc(d.kind) + '">' + esc(d.text) + '</span>'; }).join('') + '</div>' + cmpPinRow(A, B);
  }
  function cmpCompHtml(aRes, bRes) {
    if (!aRes || !bRes || !aRes.r || !bRes.r) return '<p class="muted">A / B 都有有效结果后，这里显示逐技能构成差。</p>';
    var ar = aRes.r, br = bRes.r, ids = {}, cmap = skillColorMap(br);
    Object.keys(ar.breakdown || {}).forEach(function (k) { ids[k] = 1; });
    Object.keys(br.breakdown || {}).forEach(function (k) { ids[k] = 1; });
    var order = Object.keys(ids).sort(function (a, b) { return ((br.breakdown[b] || {}).dmg || 0) - ((br.breakdown[a] || {}).dmg || 0); });
    var states = App.state;
    var rows = order.map(function (id) {
      var a = (ar.breakdown || {})[id] || {}, b = (br.breakdown || {})[id] || {};
      var ad = a.dmg || 0, bd = b.dmg || 0, dd = bd - ad;
      var ash = ar.total > 0 ? ad / ar.total * 100 : 0, bsh = br.total > 0 ? bd / br.total * 100 : 0;
      var dcls = Math.abs(dd) < 1e-6 ? '' : (dd > 0 ? 'up-text' : 'down-text');
      var sk = M.skillDef(states.cls, id);
      return '<tr><td><i class="dot" style="background:' + (cmap[id] || '#93A87A') + '"></i> ' + esc(sk ? sk.name : friendly(states, id)) + ' <code class="code-sm">' + esc(id) + '</code></td>' +
        '<td class="num">' + (a.casts || 0) + '</td><td class="num">' + (b.casts || 0) + '</td>' +
        '<td class="num">' + DL.fmtInt(ad) + '</td><td class="num">' + DL.fmtInt(bd) + '</td>' +
        '<td class="num ' + dcls + '">' + (Math.abs(dd) < 1e-6 ? '0' : (dd > 0 ? '+' : '') + DL.fmtInt(dd)) + '</td>' +
        '<td class="num">' + DL.fmtPct(ash, 1) + '</td><td class="num">' + DL.fmtPct(bsh, 1) + '</td><td class="num">' + DL.fmtPct(bsh - ash, 1, true) + '</td></tr>';
    }).join('');
    var aT = ar.total || 0, bT = br.total || 0, dT = bT - aT;
    var dt = Math.abs(dT) < 1e-6 ? '0' : (dT > 0 ? '+' : '') + DL.fmtInt(dT);
    return '<div class="tbl-wrap"><table class="tbl cmp-comp-tbl"><thead><tr><th>技能</th><th class="num">A 施放</th><th class="num">B 施放</th><th class="num">A 伤害</th><th class="num">B 伤害</th><th class="num">Δ伤害</th><th class="num">A 占比</th><th class="num">B 占比</th><th class="num">Δ占比</th></tr></thead><tbody>' + rows +
      '</tbody><tfoot><tr class="row-total"><td><b>周期总伤</b></td><td></td><td></td><td class="num"><b>' + DL.fmtInt(aT) + '</b></td><td class="num"><b>' + DL.fmtInt(bT) + '</b></td><td class="num ' + (Math.abs(dT) < 1e-6 ? '' : (dT > 0 ? 'up-text' : 'down-text')) + '"><b>' + dt + '</b></td><td class="num">100%</td><td class="num">100%</td><td class="num">0</td></tr></tfoot></table></div>' +
      '<p class="card-note">' + icon('info') + ' 行按 B 的伤害降序；Δ = B − A。若某个技能在某一侧未施放（如几何门控未命中），该侧显示 0 并如实计入 Δ。</p>';
  }
  function compareBody() {
    try { App.ensureCompare(); } catch (e) { /* ensureCompare 内部容错，最坏显示错误 */ }
    var A = App.compare && App.compare.a, B = App.state, aRes = App.compare && App.compare.aRes, bRes = App.res;
    var ui2 = cmpUi();
    var undo = App.compare && App.compare.undo;
    var kindBtn = function (k, label, ic) { return '<button type="button" role="tab" aria-selected="' + (ui2.cmpKind === k) + '" class="seg-btn' + (ui2.cmpKind === k ? ' is-on' : '') + '" data-action="cmp-kind" data-v="' + k + '" data-fk="cmk-' + k + '">' + icon(ic) + ' ' + label + '</button>'; };
    return '<div class="cmp-wrap">' +
      cmpDeltaHtml(A, aRes, B, bRes) +
      '<section class="glass cmp-editor" aria-label="改动候选">' +
        '<div class="cmp-editor-head"><div><h2>' + icon('sliders') + ' 改动候选 <span class="muted">改一项，看 B 相对 A 的 ΔDPS 与构成差</span></h2></div>' +
          '<div class="cmp-mode" role="group" aria-label="编辑对象"><span class="cmp-mode-label">编辑对象</span><button type="button" class="seg-btn' + (ui2.cmpMode === 'b' ? ' is-on' : '') + '" data-action="cmp-mode" data-v="b" data-fk="cmm-b" aria-pressed="' + (ui2.cmpMode === 'b') + '">当前 B</button><button type="button" class="seg-btn' + (ui2.cmpMode === 'a' ? ' is-on' : '') + '" data-action="cmp-mode" data-v="a" data-fk="cmm-a" aria-pressed="' + (ui2.cmpMode === 'a') + '">基准 A</button></div></div>' +
        '<div class="cmp-kindtabs" role="tablist" aria-label="改动类型">' + kindBtn('legend', '传奇', 'shield') + kindBtn('talent', '天赋', 'flame') + kindBtn('skill', '技能', 'spark') + kindBtn('gear', '面板值', 'sliders') + kindBtn('equip', '整套装备', 'layers') + kindBtn('item', '单件装备', 'shield') + kindBtn('affix', '单条词条', 'list') + kindBtn('rune', '符文', 'star') + kindBtn('minion', '仆从', 'heart') + '</div>' +
        '<div class="cmp-picker">' + cmpPicker(B, A, B) + '</div>' +
        '<div class="cmp-toolbar"><button type="button" class="btn btn-sm btn-soft" data-action="cmp-copy-b" data-fk="cmp-copy-b" title="把当前方案快照为新的基准 A">' + icon('equals') + ' 把当前 B 设为基准 A</button>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="cmp-reset" data-fk="cmp-reset" title="让当前方案回到与 A 相同">' + icon('refresh') + ' 让 B 回到 A</button>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="cmp-undo" data-fk="cmp-undo" aria-disabled="' + (!undo) + '"' + (undo ? '' : ' disabled') + '>' + icon('undo') + ' 撤销上一步</button>' +
          (undo ? '<span class="cmp-undo-note">可撤销：' + esc(undo.label || '上一步改动') + '</span>' : '<span class="cmp-undo-note muted">每次改动前自动留一份撤销点（仅一步）</span>') +
        '</div>' +
      '</section>' +
      '<section class="glass cmp-section"><div class="cmp-sec-head"><h2>' + icon('layers') + ' 改动差异 <span class="muted">' + (A && B ? M.diffStates(A, B).length : 0) + ' 项</span></h2><span class="muted">A ↔ B 逐项对照（场景字段也会列出）</span></div>' + (A ? cmpDiffHtml(A, B) : '') + '</section>' +
      '<section class="glass cmp-section cmp-verdict-sec" id="cmp-verdict"><div class="cmp-sec-head"><h2>' + icon('verify') + ' 结论 <span class="muted">结论 / 依据 / 代价 / 验证方法</span></h2><span class="muted">ΔDPS 只在 A / B 同场景时给出</span></div>' + cmpVerdictHtml(A, aRes, B, bRes, cmpSceneInfo(A, B)) + '</section>' +
      '<section class="glass cmp-section cmp-gate-sec" id="cmp-gate"><div class="cmp-sec-head"><h2>' + icon('target') + ' 命中 / 门控归因 <span class="muted">noTarget / 施放 / 命中变化单列</span></h2><span class="muted">区分门控失效、循环变化与纯乘区 / 数值</span></div>' + cmpGateHtml(aRes, bRes) + '</section>' +
      '<section class="glass cmp-section cmp-con-sec" id="cmp-con"><div class="cmp-sec-head"><h2>' + icon('lock') + ' 约束清单 <span class="muted">与配点台 / 最优台共享 · 可移除 · 检查可行性</span></h2><span class="muted">铆定项会在求解前强制落地；冲突会挡下求解</span></div>' + (window.DLDecide ? DL.Decide.panel(B, {}) : '<p class="muted">约束清单模块未加载。</p>') + '</section>' +
      '<section class="glass cmp-section"><div class="cmp-sec-head"><h2>' + icon('chart') + ' 构成差 <span class="muted">按技能归因 · 周期总伤 / 施放次数 / 占比</span></h2></div>' + cmpCompHtml(aRes, bRes) + '</section>' +
      '<p class="cmp-foot">' + icon('info') + ' <b>口径：</b>A 是独立基准快照（持久化在本机，仅在取舍台编辑）；B 是当前方案。两者用同一场景与同一引擎全量 simulate，ΔDPS = B − A。把想要的候选保留在 B 后，回方案中心或配点台继续编辑即可。</p>' +
      '</div>';
  }
  var viewCompare = (views.compare = {
    id: 'compare', label: '取舍台', short: '取舍台', icon: 'swap', kicker: 'TRADE-OFF LAB',
    render: function (state) {
      return '<div class="view view-compare" data-view="compare">' +
        pageHead('TRADE-OFF LAB · 取舍台', '取舍台', '把当前方案当作 A 基准，只改一个传奇 / 天赋 / 技能 / 面板值，立刻看到 ΔDPS 与逐技能构成差；再决定这个改动值不值得留。', '') +
        '<div data-live="cmp-body">' + compareBody() + '</div></div>';
    },
    mounted: function (root, state) { cmpUi(); },
    patch: function (root, state, stage) {
      var body = $('[data-live="cmp-body"]', root);
      if (body) body.innerHTML = compareBody();
    },
    actions: {
      'cmp-mode': function (el) {
        cmpUi().cmpMode = el.getAttribute('data-v') === 'a' ? 'a' : 'b';
        viewCompare.patch(document.querySelector('[data-view="compare"]'), App.state, 'ui');
        return true;
      },
      'cmp-kind': function (el) {
        cmpUi().cmpKind = el.getAttribute('data-v') || 'legend';
        viewCompare.patch(document.querySelector('[data-view="compare"]'), App.state, 'ui');
        return true;
      },
      'cmp-legend': function (el) {
        var id = el.getAttribute('data-id'), tm = cmpMode(), target = cmpTargetState();
        if (!target) return true;
        var wasOn = target.legendaries.indexOf(id) >= 0;
        cmpCommit(tm, function (st) { M.toggleLegendary(st, id, !wasOn); }, (wasOn ? '卸下' : '装备') + '传奇「' + friendly(target, id) + '」到 ' + (tm === 'a' ? 'A' : 'B'));
        cmpRefresh();
        return true;
      },
      'cmp-talent': function (el) {
        var id = el.getAttribute('data-id'), tm = cmpMode(), target = cmpTargetState();
        if (!target) return true;
        var sp = App.marginalSpecs(target).filter(function (s) { return s.id === id; })[0];
        if (!sp) return true;
        cmpCommit(tm, function (st) { cmpApplySpecTo(st, sp); }, (sp.type === 'switch' ? '切换专精 → ' : '加点 ') + sp.name + ' 到 ' + (tm === 'a' ? 'A' : 'B'));
        cmpRefresh();
        return true;
      },
      'cmp-talent-remove': function (el) {
        var id = el.getAttribute('data-id'), tm = cmpMode(), target = cmpTargetState();
        if (!target) return true;
        var cur = Math.floor(Number(target.talents[id]) || 0);
        if (cur <= 0) return true;
        cmpCommit(tm, function (st) { if (cur <= 1) delete st.talents[id]; else st.talents[id] = cur - 1; }, '移除天赋「' + friendly(target, id) + '」1 点');
        cmpRefresh();
        return true;
      },
      'cmp-gear-apply': function (el) {
        var root = document.querySelector('[data-view="compare"]');
        var input = root && root.querySelector('[data-cmp="gearVal"]');
        if (!input) return true;
        var raw = Number(input.value);
        if (!Number.isFinite(raw)) { DL.toast('请输入合法数字', 'warn'); return true; }
        var field = cmpUi().cmpGearField, fd = M.GEAR_FIELDS.filter(function (f) { return f.path === field; })[0];
        if (!fd) return true;
        var v = Math.max(fd.min, Math.min(fd.max, raw));
        var tm = cmpMode(), target = cmpTargetState();
        if (!target) return true;
        cmpCommit(tm, function (st) { M.setGearValue(st, field, v); }, '改面板「' + fd.label + '」→ ' + v + (fd.unit || ''));
        if (v !== raw) DL.toast('已夹回合法区间：' + fd.min + '–' + fd.max, 'info');
        cmpRefresh();
        return true;
      },
      'cmp-copy-b': function () {
        var A = App.compare.a;
        if (A && App.state && App.sig(A) === App.sig(App.state) && !(App.compare.undo && App.compare.undo.label === '把当前设为基准')) { DL.toast('当前 B 已经等于基准 A', 'info'); return true; }
        if (A) App.compare.undo = { target: 'a', state: DL.clone(A), label: '设置新基准 A' };
        App.setCompareBase(App.state);
        App.ensureCompare();
        cmpRefresh();
        DL.toast('已把当前方案设为基准 A', 'ok');
        return true;
      },
      'cmp-reset': function () {
        var A = App.compare.a;
        if (!A) return true;
        var diffs = M.diffStates(A, App.state);
        if (!diffs.length) { DL.toast('B 已经与 A 完全一致', 'info'); return true; }
        cmpPushUndo('b', '让 B 回到 A');
        cmpRestoreInto(App.state, A);
        App.touch();
        cmpRefresh();
        DL.toast('已让 B 回到 A（可用撤销上一步恢复）', 'ok');
        return true;
      },
      'cmp-undo': function () {
        var u = App.compare.undo;
        if (!u) return true;
        if (u.target === 'a') {
          if (!App.compare.a) App.compare.a = DL.clone(u.state);
          else cmpRestoreInto(App.compare.a, u.state);
          App.setCompareBase(App.compare.a);
          App.ensureCompare();
        } else {
          cmpRestoreInto(App.state, u.state);
          App.touch();
        }
        App.compare.undo = null;
        cmpRefresh();
        DL.toast('已撤销：' + (u.label || '上一步改动'), 'ok');
        return true;
      },
      'cmp-align-scenario': function (el) {
        var v = el.getAttribute('data-v'), A = App.compare && App.compare.a;
        if (!A || !App.state) return true;
        if (v === 'a2b') {
          cmpCommit('a', function (st) { st.scenario = DL.clone(App.state.scenario || {}); }, '把基准 A 的场景对齐到 B');
          App.ensureCompare();
        } else {
          cmpPushUndo('b', '把 B 的场景对齐到 A');
          App.state.scenario = DL.clone(A.scenario || {});
          App.touch();
        }
        cmpRefresh();
        DL.toast(v === 'a2b' ? '已把 A 的场景对齐到 B' : '已把 B 的场景对齐到 A', 'ok');
        return true;
      },
      'cmp-equip-gen': function () {
        var tm = cmpMode(), target = cmpTargetState(), u = cmpUi();
        if (!target) return true;
        var rarity = M.RARITY_KEYS.indexOf(u.cmpGenRarity) >= 0 ? u.cmpGenRarity : 'legendary';
        var rarityName = RARITY_VI[rarity] || M.rarityLabel(rarity) || rarity;
        var ilvl = Math.max(1, Math.min(2000, Math.round(Number(u.cmpGenIlvl) || 700)));
        var had = !!target.gearBuild;
        cmpCommit(tm, function (st) { M.generateGearBuild(st, { rarity: rarity, ilvl: ilvl, legs: (st.legendaries || []).slice() }); }, (had ? '重新生成' : '生成') + '整套装备（' + rarityName + ' · ilvl ' + ilvl + '）到 ' + (tm === 'a' ? 'A' : 'B'));
        cmpRefresh();
        DL.toast((had ? '已重新生成' : '已生成') + '整套装备（' + rarityName + ' · ilvl ' + ilvl + '）', 'ok');
        return true;
      },
      'cmp-equip-clear': function () {
        var tm = cmpMode(), target = cmpTargetState();
        if (!target || !target.gearBuild) return true;
        cmpCommit(tm, function (st) { M.clearGearBuild(st); }, '清空装备构筑（' + (tm === 'a' ? 'A' : 'B') + '）');
        cmpRefresh();
        DL.toast('已清空整套装备（含该侧传奇）', 'ok');
        return true;
      },
      'cmp-item-none': function () {
        var tm = cmpMode(), target = cmpTargetState();
        if (!target) return true;
        var key = cmpUi().cmpItemSlot, item = M.gearItem(target, key);
        if (!item) return true;
        var def = M.EQ_DEFS.filter(function (d) { return d.key === key; })[0] || { name: key };
        var on = !!item.none;
        cmpCommit(tm, function (st) { M.setGearNone(st, key, !on); }, (on ? '恢复装备「' : '卸下装备「') + def.name + '」在 ' + (tm === 'a' ? 'A' : 'B'));
        cmpRefresh();
        return true;
      },
      'cmp-item-reroll': function () {
        var tm = cmpMode(), target = cmpTargetState();
        if (!target) return true;
        var key = cmpUi().cmpItemSlot, item = M.gearItem(target, key);
        if (!item) return true;
        var def = M.EQ_DEFS.filter(function (d) { return d.key === key; })[0] || { name: key };
        var pools = M.gearPools(target.cls, key) || {};
        function rerollList(cur, pool) {
          cur = (cur || []).slice(); pool = (pool || []).slice();
          if (pool.length < 2 || !cur.length) return cur;
          var start = Math.floor(Math.random() * pool.length);
          for (var t = 0; t < pool.length; t++) {
            var s = (start + t) % pool.length, out = [];
            for (var i = 0; i < cur.length; i++) out.push(pool[(s + i) % pool.length]);
            if (out.join(',') !== cur.join(',')) return out;
          }
          return cur;
        }
        var nm = rerollList(item.main, pools.main), ns = rerollList(item.secondary, pools.secondary);
        var nRoll = [0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15].filter(function (r) { return Math.abs(r - (Number(item.roll) || 1)) > 1e-6; })[Math.floor(Math.random() * 6)] || 1;
        cmpCommit(tm, function (st) { M.setGearItem(st, key, { main: nm, secondary: ns, roll: nRoll }); }, '重掷「' + def.name + '」词条');
        cmpRefresh();
        DL.toast('已重掷「' + def.name + '」的词条', 'ok');
        return true;
      },
      'cmp-affix-remove': function (el) {
        var tm = cmpMode(), target = cmpTargetState();
        if (!target) return true;
        var key = el.getAttribute('data-key') || '', ak = el.getAttribute('data-kind') === 'secondary' ? 'secondary' : 'main';
        var idx = Math.round(Number(el.getAttribute('data-index')));
        var item = M.gearItem(target, key); if (!item) return true;
        var arr = ak === 'secondary' ? (item.secondary || []) : (item.main || []);
        var st = arr[idx]; if (st == null) return true;
        var def = M.EQ_DEFS.filter(function (d) { return d.key === key; })[0] || { name: key };
        cmpCommit(tm, function (s) { M.removeAffix(s, key, ak, idx); }, '移除「' + def.name + '」' + (ak === 'secondary' ? '副' : '主') + '词条「' + M.gearAffixName(st) + '」');
        cmpRefresh();
        return true;
      }
    }
  });
  function cmpRefresh() {
    var root = document.querySelector('[data-view="compare"]');
    if (root) viewCompare.patch(root, App.state, 'state');
  }
  viewCompare.refresh = cmpRefresh;
  viewCompare.onCmp = function (el) {
    var kind = el.getAttribute('data-cmp') || '';
    if (kind === 'gearField') {
      cmpUi().cmpGearField = el.value || 'weaponDamage';
      cmpRefresh();
      return true;
    }
    if (kind.indexOf('skill:') === 0) {
      var slot = kind.slice(6), tm = cmpMode(), target = cmpTargetState();
      if (!target) return true;
      var nextId = el.value || '';
      var label = '技能槽「' + ((M.SLOT_META.filter(function (m) { return m.key === slot; })[0] || {}).label || slot) + '」→ ' + (nextId ? friendly(target, nextId) : '空槽');
      cmpCommit(tm, function (st) { st.skills[slot] = nextId; }, label + '（' + (tm === 'a' ? 'A' : 'B') + '）');
      cmpRefresh();
      return true;
    }
    if (kind === 'genRarity') { cmpUi().cmpGenRarity = el.value || 'legendary'; cmpRefresh(); return true; }
    if (kind === 'genIlvl') { cmpUi().cmpGenIlvl = el.value; return true; }
    if (kind === 'itemSlot') { cmpUi().cmpItemSlot = el.value || 'weapon'; cmpRefresh(); return true; }
    if (kind === 'affixKind') { cmpUi().cmpAffixKind = el.value === 'secondary' ? 'secondary' : 'main'; cmpRefresh(); return true; }
    if (kind === 'itemRarity' || kind === 'itemIlvl' || kind === 'itemRoll' || kind === 'itemLeg') {
      var tm2 = cmpMode(), tg2 = cmpTargetState();
      if (!tg2) return true;
      var k2 = cmpUi().cmpItemSlot, def2 = M.EQ_DEFS.filter(function (d) { return d.key === k2; })[0] || { name: k2, key: k2 };
      var item2 = M.gearItem(tg2, k2);
      if (!item2) return true;
      if (kind === 'itemRarity') {
        var rv = el.value || item2.rarity;
        cmpCommit(tm2, function (st) { M.setGearRarity(st, k2, rv); }, '改「' + def2.name + '」稀有度 → ' + (RARITY_VI[rv] || M.rarityLabel(rv) || rv));
      } else if (kind === 'itemIlvl') {
        var iv = Math.max(1, Math.min(2000, Math.round(Number(el.value))));
        if (!Number.isFinite(iv) || iv === item2.ilvl) { cmpRefresh(); return true; }
        cmpCommit(tm2, function (st) { M.setGearIlvl(st, k2, iv); }, '改「' + def2.name + '」装分 → ' + iv);
      } else if (kind === 'itemRoll') {
        var rlv = Math.max(0.1, Math.min(5, Number(el.value)));
        if (!Number.isFinite(rlv) || rlv === item2.roll) { cmpRefresh(); return true; }
        cmpCommit(tm2, function (st) { M.setGearRoll(st, k2, rlv); }, '改「' + def2.name + '」roll → ' + rlv);
      } else {
        var legId = el.value || '';
        cmpCommit(tm2, function (st) { M.setGearLeg(st, k2, legId); }, '改「' + def2.name + '」传奇身份 → ' + (legId ? ((M.legendaryById(legId) || {}).name || legId) : '无传奇'));
        var after2 = M.gearItem(cmpTargetState(), k2) || {};
        if ((after2.leg || '') !== legId) DL.toast('该传奇不能装在「' + def2.name + '」上（部位 / 职业不符）', 'warn');
      }
      cmpRefresh();
      return true;
    }
    if (kind === 'affixAdd') {
      var akey = cmpUi().cmpItemSlot, ak = cmpUi().cmpAffixKind === 'secondary' ? 'secondary' : 'main';
      var stat = Number(el.value);
      if (el.value === '' || !Number.isFinite(stat)) return true;
      var tm3 = cmpMode(), tg3 = cmpTargetState();
      if (!tg3) return true;
      var def3 = M.EQ_DEFS.filter(function (d) { return d.key === akey; })[0] || { name: akey };
      var okAdd = false, prevUndo = App.compare.undo;
      cmpCommit(tm3, function (st) { okAdd = M.addAffix(st, akey, ak, stat); }, '给「' + def3.name + '」加' + (ak === 'secondary' ? '副' : '主') + '词条「' + M.gearAffixName(stat) + '」');
      if (!okAdd) {
        App.compare.undo = prevUndo;
        var addCaps = M.rarityCaps((M.gearItem(tg3, akey) || {}).rarity);
        DL.toast('加入失败：该部位词条池不含此词条、已重复或已达容量上限（主 ' + addCaps.main + ' / 副 ' + addCaps.secondary + '）', 'warn');
      }
      cmpRefresh();
      return true;
    }
    if (kind.indexOf('runeSlot:') === 0) {
      var ridx = Math.max(0, Math.min(M.RUNE_SLOTS - 1, Math.round(Number(kind.slice(9)))));
      var tm4 = cmpMode(), tg4 = cmpTargetState();
      if (!tg4) return true;
      var rid = el.value || '', oldSlot = (tg4.runeSlots || [])[ridx] || null;
      var rlv2 = oldSlot ? oldSlot.level : 6, rn = rid ? ((M.runeById(rid) || {}).name || rid) : '空槽';
      var okRune = false;
      cmpCommit(tm4, function (st) { okRune = M.setRuneSlot(st, ridx, rid, rlv2); }, '改符文槽 #' + (ridx + 1) + ' → ' + rn);
      if (!okRune) {
        DL.toast(rid ? '该符文不能装入此槽（职业不符或已在其他槽）' : '清空符文槽失败', 'warn');
      }
      cmpRefresh();
      return true;
    }
    if (kind.indexOf('runeLv:') === 0) {
      var lidx = Math.max(0, Math.min(M.RUNE_SLOTS - 1, Math.round(Number(kind.slice(7)))));
      var tm5 = cmpMode(), tg5 = cmpTargetState();
      if (!tg5) return true;
      var ls = (tg5.runeSlots || [])[lidx] || null;
      if (!ls) return true;
      var llv = Math.max(1, Math.min(M.RUNE_MAX_LEVEL, Math.round(Number(el.value))));
      if (!Number.isFinite(llv) || llv === ls.level) { cmpRefresh(); return true; }
      cmpCommit(tm5, function (st) { M.setRuneSlot(st, lidx, ls.id, llv); }, '符文槽 #' + (lidx + 1) + '「' + ((M.runeById(ls.id) || {}).name || ls.id) + '」等级 → Lv' + llv);
      cmpRefresh();
      return true;
    }
    if (kind === 'minionId' || kind === 'minionLevel' || kind === 'minionReins') {
      var tm6 = cmpMode(), tg6 = cmpTargetState();
      if (!tg6) return true;
      if (kind === 'minionId') {
        var mid = el.value || '', mn = mid ? (M.minionById(mid) || {}) : null;
        cmpCommit(tm6, function (st) { M.setMinionId(st, mid); }, '改仆从 → ' + (mn ? mn.name : '不带仆从'));
      } else if (kind === 'minionLevel') {
        var mlv = Math.max(1, Math.min(10, Math.round(Number(el.value))));
        if (!Number.isFinite(mlv) || mlv === tg6.minionLevel) { cmpRefresh(); return true; }
        cmpCommit(tm6, function (st) { M.setMinionLevel(st, mlv); }, '改仆从等级 → ' + mlv);
      } else {
        var mreins = !!el.checked;
        if (mreins === !!tg6.minionReins) return true;
        cmpCommit(tm6, function (st) { M.setMinionReins(st, mreins); }, (mreins ? '开启' : '关闭') + '仆从备鞍');
      }
      cmpRefresh();
      return true;
    }
    return false;
  };

  /* =====================================================================
   * 4. 配点台（天赋边际 + 技能配置）
   * ===================================================================== */
  function allocTop(state) {
    var mg = App.marginals || {}, r = App.res && App.res.r;
    var pts = M.talentPoints(state), cap = M.TALENT_CAP || 70;
    var pctDone = mg.total > 0 ? Math.round((mg.done || 0) / mg.total * 100) : 0;
    var statusTxt = mg.status === 'running' ? '试算中 ' + (mg.done || 0) + ' / ' + (mg.total || 0) : mg.status === 'done' ? '边际试算完成' : mg.status === 'error' ? '边际试算失败' : mg.status === 'idle' ? '等待进入配点台' : '未开始';
    var badge = mg.status === 'running' ? '<span class="live-dot is-busy"></span>' : mg.status === 'done' ? '<span class="live-dot is-ok"></span>' : '<span class="live-dot"></span>';
    return '<div class="glass alloc-top"><div class="alloc-top-main">' +
      '<div class="alloc-stat"><span>当前周期 DPS（全量）</span><strong>' + (r ? DL.fmtWan(r.dps) : '—') + '</strong><em>' + (r ? DL.fmtInt(Math.round(r.dps)) + ' / s' : (App.busy ? '计算中…' : '')) + '</em></div>' +
      '<div class="alloc-stat"><span>天赋点数</span><strong>' + pts + ' <i>/ ' + cap + '</i></strong><em>门槛 10 / 30 / 60 专精行互斥</em></div>' +
      '<div class="alloc-stat"><span>边际基准 DPS（周期全量 · 投前）</span><strong>' + (mg.baseDps != null ? DL.fmtWan(mg.baseDps) : '—') + '</strong><em>同场景 E.simulate 全量 · 当前面板 / 技能 / 传奇 / 场景</em></div>' +
      '<div class="alloc-stat"><span>候选进度</span><strong>' + (mg.done || 0) + ' <i>/ ' + (mg.total || 0) + '</i></strong><em>' + badge + ' ' + esc(statusTxt) + '</em></div>' +
      '</div>' +
      '<div class="alloc-progress" role="progressbar" aria-label="边际试算进度" aria-valuemin="0" aria-valuemax="' + (mg.total || 0) + '" aria-valuenow="' + (mg.done || 0) + '"><i style="width:' + pctDone + '%;' + (mg.status === 'running' ? '' : 'transition:none') + '"></i></div>' +
      '<p class="alloc-top-note">' + icon('info') + ' <b>周期口径边际</b> = 在<strong>同一场景</strong>下只改这一个候选（加 1 点 / 专精切换 / 换一个技能槽），投前与投后各跑一次<strong>全量</strong> <code>E.simulate</code>，取周期 DPS 差（Δ = 投后 − 投前）；被门控（本场景 noTarget > 0）或未接线的节点按 <b>0</b> 显示并单独标注。<b>逐点比较、非联合最优</b>，不含天赋联动折现；需要逐步贪心请去 <button type="button" class="linkbtn" data-action="goto" data-href="#/optimize">最优台</button>。</p></div>';
  }
  function specConflict(state, sp) {
    if (!window.DLDecide || !sp) return '';
    var pins = DL.Decide.list();
    if (!pins.length) return '';
    if (sp.type === 'switch') {
      var p1 = pins.filter(function (it) { return it.kind === 'talent' && it.key === sp.from; })[0];
      if (p1) return '与已铆定「' + (p1.label || sp.fromName) + '」互斥：切换专精会移除它';
    }
    if (sp.type !== 'skill' && sp.rowAt != null) {
      var tidx = M.talentIndex(state.cls);
      var p3 = pins.filter(function (it) {
        if (it.kind !== 'talent' || it.key === sp.id) return false;
        var t = tidx[it.key];
        var at = t && t.row ? t.row.at : (t && t.at);
        return at != null && Math.floor(Number(at)) === Math.floor(Number(sp.rowAt));
      })[0];
      if (p3) return '与已铆定「' + (p3.label || p3.key) + '」同排互斥（' + sp.rowAt + ' 点行）：该行只能保留一个专精';
    }
    if (sp.type === 'skill') {
      var p2 = pins.filter(function (it) { return it.kind === 'skill' && (it.slot || it.key) === sp.slot; })[0];
      if (p2) return '与已铆定技能槽冲突：该槽已铆定「' + (p2.skillName || p2.skillId || '') + '」';
    }
    return '';
  }
  function allocMarg(state) {
    var mg = App.marginals || {};
    if (mg.status === 'error') return ui.errorBox(mg.error || '边际试算失败', '<button type="button" class="btn btn-primary btn-sm" data-action="alloc-recompute" data-fk="alloc-retry">重新试算</button>');
    if (!mg.status || mg.status === 'idle') return ui.empty({ icon: 'sliders', title: '边际试算待启动', desc: '进入配点台后会自动对当前可加点的节点 / 技能槽候选逐个跑同场景全量 simulate（投前 / 投后），被门控的候选按 0 显示并标「本场景被门控」。', actions: '<button type="button" class="btn btn-primary" data-action="alloc-recompute" data-fk="alloc-start">开始边际试算</button>' });
    var specs = mg.specs || [];
    if (!specs.length) return ui.empty({ icon: 'check', title: mg.status === 'running' ? '正在检查候选…' : '当前没有可加点的候选', desc: '天赋已满 70 点、预算用尽或全部节点都在行门槛之外。可在上方天赋树中移除 1 点，再回来看新的边际；或去最优台试算 0→70 的贪心路径。', actions: '<button type="button" class="btn btn-ghost" data-action="goto" data-href="#/optimize" data-fk="alloc-to-opt">去最优台</button>' });
    var items = specs.map(function (sp) {
      var it = mg.items[sp.id];
      var done = !!it;
      return { sp: sp, it: it, done: done, delta: done ? it.delta : -Infinity };
    });
    items.sort(function (a, b) {
      if (a.done && b.done) return b.delta - a.delta;
      if (a.done !== b.done) return a.done ? -1 : 1;
      return 0;
    });
    var base = mg.baseDps || 0, bestDone = items.filter(function (x) { return x.done && x.it.ok && !x.it.gated && !x.it.unwired; })[0];
    var nGated = items.filter(function (x) { return x.done && x.it.ok && x.it.gated; }).length;
    var nUnwired = items.filter(function (x) { return x.done && x.it.ok && x.it.unwired; }).length;
    var rows = items.map(function (x, i) {
      var sp = x.sp, it = x.it, rankNo = i + 1;
      var isSkill = sp.type === 'skill';
      var label, sub, pin, kindIcon;
      if (isSkill) {
        label = '技能槽「' + (sp.slotLabel || sp.slot) + '」→ ' + sp.name;
        sub = '技能替换 · 原为「' + (sp.fromName || '空') + '」';
        kindIcon = 'spark';
        pin = { kind: 'skill', key: sp.slot, slot: sp.slot, slotLabel: sp.slotLabel || sp.slot, skillId: sp.skillId, skillName: sp.name };
      } else {
        label = sp.name;
        sub = sp.type === 'switch' ? '专精切换 · 替换「' + sp.fromName + '」' : '第 ' + sp.nextRank + ' 点 · 门槛行 ' + sp.rowAt;
        kindIcon = 'flame';
        pin = { kind: 'talent', key: sp.id, cls: state.cls };
      }
      var conflict = specConflict(state, sp);
      var badges = '';
      if (sp.type === 'switch') badges += '<span class="badge badge-warn">切换</span>';
      if (sp.rowAt >= 10 && sp.rowAt % 10 === 0 && (sp.rowAt === 10 || sp.rowAt === 30 || sp.rowAt === 60)) badges += '<span class="badge badge-accent">专精行</span>';
      if (x.done && it.ok && it.isStruct) badges += '<span class="badge badge-accent" title="' + esc('改变伤害结构：' + (it.struct || '机制改变') + '（结构变化，不是纯数值）') + '">改变伤害结构</span>';
      if (x.done && it.ok && it.unwired) badges += '<span class="badge badge-warn" title="带 {def:1} 的未接线节点：引擎不消费，收益按 0 展示">未接线</span>';
      if (x.done && it.ok && it.gated) badges += '<span class="badge badge-warn" title="' + esc(it.gatedNote || '本场景被门控') + '">本场景被门控</span>';
      if (conflict) badges += '<span class="badge badge-warn" title="' + esc(conflict) + '">与已铆定冲突</span>';
      var val;
      if (!x.done) val = '<span class="marg-wait"><span class="spinner spinner-sm"></span> 试算中…</span>';
      else if (!it.ok) val = '<span class="marg-err">计算失败</span>';
      else if (it.gated || it.unwired) {
        var why = it.gated
          ? ('本场景被门控：技能「' + (DL.Decide.skillNameOf(state.cls, it.gatedSkill) || it.gatedSkill) + '」noTarget ' + Math.round(Number((it.noTarget || {})[it.gatedSkill] || 0)) + ' 次；投前→投后原始 Δ ' + (it.rawDelta >= 0 ? '+' : '') + DL.fmtWan(it.rawDelta) + '，按 0 记。' + (DL.Decide.noTargetText ? ' 全部 noTarget：' + DL.Decide.noTargetText(it.noTarget) : ''))
          : '未接线：带 {def:1} 的节点，引擎不消费，收益按 0 展示。';
        val = '<span class="marg-delta marg-zero is-flat">0 <em>0.00%</em></span><span class="marg-after">→ ' + DL.fmtWan(it.dps) + '</span><details class="marg-gate-det" data-marg-det="' + esc(sp.id) + '"><summary>noTarget / 原始差</summary><div>' + esc(why) + '</div></details>';
      } else {
        var up = it.delta > 1e-9, flat = Math.abs(it.delta) <= 1e-9;
        val = '<span class="marg-delta ' + (up ? 'is-up' : flat ? 'is-flat' : 'is-down') + '">' + (up ? '+' : '') + DL.fmtWan(it.delta) + ' <em>' + DL.fmtPct(it.pct, 2, true) + '</em></span><span class="marg-after">→ ' + DL.fmtWan(it.dps) + '</span>';
      }
      var canApply = x.done && it.ok && !conflict;
      return '<div class="marg-row' + (x.done ? ' is-done' : '') + (bestDone && bestDone.sp.id === sp.id ? ' is-best' : '') + (x.done && it.ok && (it.gated || it.unwired) ? ' is-gated' : '') + (conflict ? ' is-con-conflict' : '') + '" data-marg-row="' + esc(sp.id) + '" data-marg-type="' + esc(sp.type) + '"' + (x.done && it.ok && it.gated ? ' data-marg-gated="1"' : '') + '>' +
        '<span class="marg-rank">#' + rankNo + '</span>' +
        '<span class="marg-name">' + icon(kindIcon) + ' <strong>' + esc(label) + '</strong>' + badges + '<em>' + esc(sub) + '</em>' + (window.DLDecide ? DL.Decide.pinBtn(pin, '铆定此' + (isSkill ? '技能' : '节点')) : '') + '</span>' +
        '<span class="marg-val">' + val + '</span>' +
        '<button type="button" class="btn btn-sm ' + (canApply && it.delta > 0 ? 'btn-primary' : 'btn-ghost') + ' marg-apply" data-action="alloc-apply-marg" data-id="' + esc(sp.id) + '" data-fk="marg-' + esc(sp.id) + '"' + (canApply ? '' : ' disabled') + ' title="' + esc(!x.done ? '等待该候选试算完成' : conflict ? conflict : it.ok ? '把这个候选应用到当前配点' : '计算失败') + '">应用</button>' +
        '</div>';
    }).join('');
    var progressHead = mg.status === 'running'
      ? '<div class="marg-running"><span class="spinner"></span> 正在逐候选试算（同场景全量 simulate 投前 / 投后）：已出结果 ' + items.filter(function (x) { return x.done; }).length + ' / ' + items.length + '，按边际收益实时排序（未完成的排在后面）。</div>'
      : '<div class="marg-summary">' + icon('check') + ' 试算完成：' + specs.length + ' 个候选（周期全量口径），最高边际 <b>' + (bestDone ? esc(bestDone.sp.name) + ' +' + DL.fmtWan(bestDone.it.delta) : '—') + '</b>（相对基准 ' + DL.fmtWan(base) + '）。' + (nGated ? ' <span class="badge badge-warn">本场景被门控 ' + nGated + ' 项（按 0 显示）</span>' : '') + (nUnwired ? ' <span class="badge badge-warn">未接线 ' + nUnwired + ' 项（按 0 显示）</span>' : '') + '</div>';
    return '<div class="marg-wrap" aria-live="polite">' + progressHead + '<div class="marg-list">' + rows + '</div>' +
      '<p class="card-note">' + icon('info') + ' 排序规则：已出结果的候选按 ΔDPS 降序，未完成的按原顺序排在下方；「应用」= 把该候选写到当前配点（技能候选直接替换对应槽），随后按新配点重算全部边际。口径：同场景全量 simulate 投前 / 投后周期 DPS 差；<b>被门控 / 未接线项按 0 展示</b>（点「noTarget / 原始差」看 noTarget 明细与原始 Δ）；<b>逐点比较 · 非联合最优</b>。</p></div>';
  }
  var viewAllocate = (views.allocate = {
    id: 'allocate', label: '配点台', short: '配点台', icon: 'sliders', kicker: 'ALLOCATION DESK',
    render: function (state) {
      /* 进入配点台后自动启动边际试算（异步分片，路由需已置为 allocate，由 app.renderRoute 设置） */
      if (App.ensureMarginals) App.ensureMarginals(false);
      return '<div class="view view-allocate" data-view="allocate">' +
        pageHead('ALLOCATION DESK · 配点台', '配点台', '先看每个可加节点的边际收益，再决定点哪一点：下方天赋树保留方案中心的完整加点能力，上方是逐个候选跑同场景全量模拟（周期口径）得到的 ΔDPS 排序，以及技能槽的快捷调整。', '<button type="button" class="btn btn-ghost" data-action="goto" data-href="#/optimize" data-fk="alloc-go-opt">' + icon('spark') + ' 去最优台做完整贪心</button>') +
        '<div data-live="alloc-top">' + allocTop(state) + '</div>' +
        '<section class="glass alloc-con-sec" id="alloc-con"><div class="sec-head"><div class="sec-headtxt"><h2>' + icon('lock') + ' 约束清单 <span class="muted">与取舍台 / 最优台共享 · 铆定节点后求解前强制落地</span></h2></div></div>' + (window.DLDecide ? DL.Decide.panel(state, { marginals: true }) : '<p class="muted">约束清单模块未加载。</p>') + '</section>' +
        '<section class="sec" id="alloc-marg-sec"><div class="sec-head"><div class="sec-headtxt"><h2>周期口径边际收益 <span class="sec-badge">节点 + 技能槽</span></h2><p>候选 = 当前可加点节点 + 专精行可切换节点 + 技能槽可换技能；每项 = <strong>同场景</strong>下只改这一个候选，投前 / 投后各跑一次<strong>全量</strong> <code>E.simulate</code> 的周期 DPS 差。被门控 / 未接线项按 0 展示并标注；全过程分片计算，不阻塞页面。</p></div><div class="sec-actions"><button type="button" class="btn btn-sm btn-ghost" data-action="alloc-recompute" data-fk="alloc-recompute">' + icon('refresh') + ' 重算边际</button></div></div>' +
          '<div class="glass marg-card" data-live="alloc-marg">' + allocMarg(state) + '</div></section>' +
        '<section class="sec" id="alloc-talent-sec"><div class="sec-head"><div class="sec-headtxt"><h2>天赋配置 <span class="sec-badge">70 点 · 门槛 · 互斥</span></h2><p>与方案中心共用同一套天赋树：节点右侧徽标实时显示该节点在「当前配点」下的边际 ΔDPS / 待算 / 不可用；点 + / − 直接加点 / 移除。</p></div><div class="sec-actions"><button type="button" class="btn btn-sm btn-ghost" data-action="tal-clear" data-fk="alloc-tal-clear">清空天赋</button></div></div>' +
          '<div data-live="alloc-talent">' + ui.talentTree(state, { mode: 'allocate' }) + '</div></section>' +
        '<section class="sec" id="alloc-skill-sec"><div class="sec-head"><div class="sec-headtxt"><h2>技能槽</h2><p>配点台可直接换技能与调等级；改动会同时触发全量 DPS 与边际候选重算。</p></div><div class="sec-actions"><button type="button" class="btn btn-sm btn-ghost" data-action="goto" data-href="#/plan" data-fk="alloc-to-plan">去方案中心调面板 / 传奇 →</button></div></div>' +
          '<div data-live="alloc-skills">' + ui.skillSlots(state) + '</div></section>' +
        '</div>';
    },
    mounted: function (root, state) {
      if (App.ensureMarginals) App.ensureMarginals(false);
    },
    patch: function (root, state, stage) {
      if (stage === 'skills') { var sk = $('[data-live="alloc-skills"]', root); if (sk) sk.innerHTML = ui.skillSlots(state); }
      var top = $('[data-live="alloc-top"]', root);
      if (top) top.innerHTML = allocTop(state);
      var mg = $('[data-live="alloc-marg"]', root);
      if (mg) mg.innerHTML = allocMarg(state);
      $all('[data-marg]', root).forEach(function (el) { el.innerHTML = ui.marginalBadgeHtml(el.getAttribute('data-marg')); });
    },
    refreshTree: function (root, state) {
      var t = root && $('[data-live="alloc-talent"]', root);
      if (t) t.innerHTML = ui.talentTree(state, { mode: 'allocate' });
    },
    actions: {
      'alloc-recompute': function () { App.ensureMarginals(true); allocRefresh(); return true; },
      'alloc-apply-marg': function (el, state) {
        var id = el.getAttribute('data-id'), mg = App.marginals || {};
        var sp = (mg.specs || []).filter(function (s) { return s.id === id; })[0];
        if (!sp) return true;
        var conflict = specConflict(state, sp);
        if (conflict) { DL.toast('不能应用：' + conflict + '（先到约束清单移除对应铆定项）', 'warn'); return true; }
        var next = DL.Decide ? DL.Decide.applyMarginalSpec(state, sp) : App.applySpec(state, sp);
        state.talents = next.talents;
        if (sp.type === 'skill') state.skills = next.skills;
        App.touch();
        var root = document.querySelector('[data-view="allocate"]');
        if (root) { viewAllocate.refreshTree(root, state); viewAllocate.patch(root, state, 'state'); }
        App.ensureMarginals(false);
        DL.toast('已应用「' + sp.name + '」，正在按新配点重算边际', 'ok');
        return true;
      }
    }
  });
  function allocRefresh() {
    var root = document.querySelector('[data-view="allocate"]');
    if (root) viewAllocate.patch(root, App.state, 'marginals');
  }
  viewAllocate.refresh = function () {
    var root = document.querySelector('[data-view="allocate"]');
    if (!root) return;
    var con = root.querySelector('#alloc-con .con-panel');
    if (con && window.DLDecide) con.outerHTML = DL.Decide.panel(App.state, { marginals: true });
    allocRefresh();
  };
  viewAllocate.refreshMarginals = allocRefresh;

  /* =====================================================================
   * 5. 最优台（天赋贪心试算）
   * ===================================================================== */
  function optLive(state) {
    var opt = App.opt || { status: 'idle' };
    var r = App.res && App.res.r;
    var budget = Math.max(1, Math.min(M.TALENT_CAP || 70, Math.round(Number(opt.budget) || M.TALENT_CAP || 70)));
    var headBtns = '';
    if (opt.status === 'running') headBtns = '<button type="button" class="btn btn-danger" data-action="opt-cancel" data-fk="opt-cancel">' + icon('x') + ' 取消试算</button>';
    else headBtns = '<button type="button" class="btn btn-primary" data-action="opt-start" data-fk="opt-start">' + icon('spark') + (opt.status === 'done' || opt.status === 'cancelled' ? ' 重新试算' : ' 开始天赋贪心试算') + '</button>';
    var startPanel = '<div class="glass opt-intro">' +
      '<div class="opt-intro-main"><h2>' + icon('spark') + ' 天赋贪心试算 <span class="badge badge-warn">逐点贪心 · 非联合最优</span></h2>' +
        '<p>从 <b>0 点天赋</b> 出发（保留当前面板 / 技能 / 传奇 / 场景），每一步枚举所有「可加 1 点 / 可专精切换」的候选，对每个候选跑一次<strong>同场景全量</strong>模拟 <code>E.simulate</code>（与诊断台同口径；被门控 / 未接线候选按 0 记并标注），取边际 DPS 最大的一个；重复直到<b>点数预算</b>用尽 / 70 点或没有正收益候选。最后再做一次全量模拟复核。</p>' +
        '<ul class="opt-limits"><li><b>逐点贪心 · 非联合最优</b>：贪心不回溯、不看组合联动（如先点低收益节点以解锁 10 / 30 / 60 专精行），结果依赖起点与当前构筑；不冒充全局最优，也不替代最优台的组合搜索；</li><li><b>口径</b>：每步与复核都是同场景全量 simulate（含事件 / 状态轴）；被门控 / 未接线节点收益按 0 标注；</li><li><b>代价</b>：每轮对全部候选各跑一次全量模拟，可能耗时数十秒，随时可取消（已算轮次保留）；可逐步撤销最后一步；</li><li><b>应用</b>：只覆盖当前方案的天赋点，不动面板 / 技能 / 传奇 / 场景；撤销应用可用方案库快照或取舍台。</li></ul>' +
        '<div class="opt-start-row">' + headBtns + '<label class="opt-budget-label">点数预算 <input type="number" class="opt-budget-input" data-opt-budget min="1" max="' + (M.TALENT_CAP || 70) + '" step="1" value="' + budget + '" aria-label="额外点数预算"' + (opt.status === 'running' ? ' disabled' : '') + '> <span class="muted" data-opt-budget-label>点数预算 ' + budget + ' / ' + (M.TALENT_CAP || 70) + '</span></label>' +
          '<span class="muted">起始基准（0 天赋）全量 DPS：' + (opt.baseDps != null && opt.status !== 'idle' ? DL.fmtWan(opt.baseDps) : '开始后显示') + ' · 当前方案全量 DPS：' + (r ? DL.fmtWan(r.dps) : '—') + '</span></div></div></div>';

    if (opt.status === 'idle') {
      return startPanel + ui.empty({ icon: 'spark', title: '尚未开始试算', desc: '点「开始天赋贪心试算」后，本页会按轮显示：每一轮选了哪个节点、它的边际 ΔDPS、累计 DPS 轨迹；结束后可一键应用并回到诊断台验证。', actions: '<button type="button" class="btn btn-primary" data-action="opt-start" data-fk="opt-start-empty">' + icon('spark') + ' 开始天赋贪心试算</button>' });
    }
    if (opt.status === 'error') {
      return startPanel + ui.errorBox(opt.error || '试算失败', '<button type="button" class="btn btn-primary" data-action="opt-start" data-fk="opt-retry">重新试算</button>');
    }
    if (opt.status === 'running' || opt.status === 'cancelled') {
      var rounds = opt.rounds || [];
      var pct = Math.min(100, ((opt.done || 0) / Math.max(1, opt.totalRounds || 70)) * 100);
      var recent = rounds.slice(-10).reverse();
      var cancelledNote = opt.status === 'cancelled' ? '<div class="opt-cancel-note">' + icon('alert') + ' 已在第 ' + (opt.done || 0) + ' 轮取消。以下为已算出的中间结果，<b>尚未应用</b>；可重新开始或继续查看轨迹。</div>' : '';
      var runHead = '<div class="glass opt-run" aria-live="polite"><div class="opt-run-head"><div><p class="eyebrow">' + (opt.status === 'cancelled' ? '已取消 · 中间结果' : '贪心试算进行中') + '</p><h2>' + icon('spark') + ' 第 ' + (opt.done || 0) + ' / ' + (opt.totalRounds || 70) + ' 轮 <span class="muted">当前轻量 DPS ' + DL.fmtWan(opt.currentDps || 0) + '</span></h2></div><div class="opt-run-btns">' + headBtns + '</div></div>' +
        '<div class="opt-progress" role="progressbar" aria-label="贪心试算进度" aria-valuemin="0" aria-valuemax="' + (opt.totalRounds || 70) + '" aria-valuenow="' + (opt.done || 0) + '"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
        '<div class="opt-run-stats"><span>基准（0 天赋 · 全量）<b>' + DL.fmtWan(opt.baseDps || 0) + '</b></span><span>当前累计（全量）<b>' + DL.fmtWan(opt.currentDps || 0) + '</b></span><span>候选评估 <b>' + DL.fmtInt(opt.evals || 0) + '</b> 次全量 simulate</span><span>已耗时 <b>' + DL.fmtNum((opt.elapsedMs || 0) / 1000, 1) + 's</b></span><span>预算 <b>' + (opt.rounds || []).length + ' / ' + budget + '</b> 点</span></div>' +
        cancelledNote +
        (recent.length ? '<h3 class="card-h">最近轮次 <span class="card-h-sub">最新在前 · 完整轨迹见结束后的结果</span></h3><div class="tbl-wrap"><table class="tbl tbl-sm"><thead><tr><th class="num">轮</th><th>选中节点</th><th>类型</th><th class="num">本轮 ΔDPS</th><th class="num">累计全量 DPS</th></tr></thead><tbody>' + recent.map(function (rd) {
          return '<tr><td class="num">' + rd.round + '</td><td><b>' + esc(rd.name) + '</b>' + (rd.type === 'switch' ? ' <span class="badge badge-warn">切换自 ' + esc(rd.fromName) + '</span>' : ' <span class="muted">行 ' + rd.rowAt + ' · 第 ' + rd.rank + ' 点</span>') + (rd.gated ? ' <span class="badge badge-warn" title="' + esc(rd.gatedNote || '本场景被门控') + '">被门控</span>' : '') + (rd.struct ? ' <span class="badge badge-accent" title="改变伤害结构">改变伤害结构</span>' : '') + (rd.unwired ? ' <span class="badge badge-warn" title="未接线节点，引擎不消费">未接线</span>' : '') + '</td><td>' + (rd.type === 'switch' ? '专精切换' : '加点') + '</td><td class="num up-text">+' + DL.fmtWan(rd.gain) + ' <em>' + DL.fmtPct(rd.pct, 2, true) + '</em></td><td class="num">' + DL.fmtWan(rd.after) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted opt-wait">' + (opt.status === 'cancelled' ? '还没有完成任何一轮。' : '正在评估第一轮候选（可能需片刻）…') + '</p>') +
        '<p class="opt-hint">' + icon('info') + ' 每轮只让出一个事件循环，页面保持可操作；期间可切到其他页签，试算会继续。离开页面不会中断。</p>' +
        '</div>';
      return startPanel + runHead;
    }
    /* done */
    var res = opt.result || { rounds: [], talents: {}, points: 0, liteDps: 0, fullDps: null, fullError: '', evals: 0, elapsedMs: 0 };
    var allRounds = opt.rounds || [];
    var applied = !!opt.applied;
    var sameState = !!(opt.result && opt.sourceSig && JSON.stringify([App.state.cls, App.state.gear, App.state.skills, App.state.skillLevels, App.state.legendaries, App.state.scenario]) === opt.sourceSig);
    var deltaFull = (res.fullDps != null && r) ? res.fullDps - r.dps : null;
    var resHead = '<div class="glass opt-result" aria-live="polite">' +
      '<div class="opt-res-top"><div>' + '<p class="eyebrow">试算完成 · 预算 ' + (res.budget || budget) + ' 点 · 共 ' + res.points + ' 点 · ' + res.rounds + ' 轮</p><h2>' + icon('check') + ' 贪心结果 <span class="badge badge-warn">逐点贪心 · 非联合最优</span>' + (applied ? ' <span class="badge badge-ok">已应用到当前方案</span>' : '') + '</h2>' +
        '<div class="opt-res-dps"><div><span>起点（0 天赋）全量 DPS</span><strong>' + DL.fmtWan(opt.baseDps || 0) + '</strong></div><div class="opt-arrow">' + icon('arrow') + '</div><div><span>贪心路径末点全量 DPS</span><strong class="up-text">' + DL.fmtWan(res.liteDps || 0) + '</strong><em>×' + DL.fmtNum((res.liteDps || 0) / Math.max(1e-9, opt.baseDps || 1), 2) + '</em></div><div class="opt-arrow">' + icon('arrow') + '</div><div><span>全量复核 DPS</span><strong>' + (res.fullDps != null ? DL.fmtWan(res.fullDps) : '—') + '</strong><em>' + (res.fullDps != null ? '周期总伤 ' + DL.fmtWan(res.fullTotal || 0) : esc(res.fullError || '计算失败')) + '</em></div></div>' +
        '</div><div class="opt-res-btns">' + (applied && sameState ? '<span class="opt-applied">' + icon('check') + ' 已应用：天赋 ' + res.points + ' 点</span>' : '<button type="button" class="btn btn-primary" data-action="opt-apply" data-fk="opt-apply">' + icon('check') + ' 一键应用（覆盖当前天赋为贪心结果）</button>') + '<button type="button" class="btn btn-ghost" data-action="opt-undo-round" data-fk="opt-undo-round"' + (allRounds.length ? '' : ' disabled') + ' title="撤销贪心路径最后一步（逐步可撤销）">' + icon('undo') + ' 撤销最后一步</button>' + '<button type="button" class="btn btn-ghost" data-action="opt-start" data-fk="opt-restart">' + icon('refresh') + ' 重新试算</button></div></div>' +
      (applied ? '<div class="opt-applied-note">' + icon('info') + ' 已应用到当前方案；<button type="button" class="linkbtn" data-action="goto" data-href="#/diagnose/overview" data-fk="opt-go-diag">去诊断台复核总览 →</button> 或 <button type="button" class="linkbtn" data-action="goto" data-href="#/allocate" data-fk="opt-go-alloc">去配点台看新边际 →</button>' + (sameState ? '' : '（注意：应用后当前方案又被改动，下列全量数字为试算当时快照）') + '</div>' : '') +
      '</div>';

    /* 六块结果结构 */
    var blocks = [];
    blocks.push('<section class="glass opt-block"><h3 class="card-h">' + icon('info') + ' ① 方法与口径</h3><ul class="note-list">' +
      '<li><b>算法：</b>0 天赋起点 → 每轮对每个候选（可加点 / 专精切换）做一次同场景<strong>全量</strong> <code>E.simulate</code> → 取 ΔDPS 最大且非负的候选 → 应用到工作副本 → 进入下一轮，直到点数预算 ' + (res.budget || budget) + ' / ' + (M.TALENT_CAP || 70) + ' 用尽或无候选 / 无正收益。</li>' +
      '<li><b>结果性质：</b><span class="warn-text">逐点贪心 · 非联合最优</span>。贪心不回溯、不做组合搜索，也不会为了解锁 10 / 30 / 60 专精行而先点低收益节点；它给出的是「当前构筑下的局部贪心路径」，不冒充全局最优，也不是最优台组合求解的结果。</li>' +
      '<li><b>起点与输入：</b>保留当前面板 / 技能槽 / 传奇 / 场景，仅把天赋清空后重算；因此改面板或场景后重新试算，结果可能不同。</li>' +
      '<li><b>口径：</b>每步决策与最终复核都用全量 simulate（与诊断台同口径，duration / 场景一致）；被门控（本场景 noTarget &gt; 0）或未接线的节点收益按 0 记并在轨迹中标注。</li>' +
      '<li><b>代价：</b>共评估 ' + DL.fmtInt(res.evals || opt.evals || 0) + ' 次全量模拟，用时 ' + DL.fmtNum((res.elapsedMs || opt.elapsedMs || 0) / 1000, 1) + 's；换装备 / 改场景 / 换技能后需重新跑，旧结果不会自动更新。</li></ul></section>');
    blocks.push('<section class="glass opt-block"><h3 class="card-h">' + icon('grid') + ' ② 结果摘要</h3><div class="opt-sum-grid">' +
      '<div class="opt-sum"><span>分配点数</span><strong>' + res.points + ' / 70</strong></div><div class="opt-sum"><span>轮数</span><strong>' + res.rounds + '</strong></div><div class="opt-sum"><span>候选评估次数</span><strong>' + DL.fmtInt(res.evals || opt.evals || 0) + '</strong></div><div class="opt-sum"><span>耗时</span><strong>' + DL.fmtNum((res.elapsedMs || opt.elapsedMs || 0) / 1000, 1) + 's</strong></div>' +
      '<div class="opt-sum"><span>全量 DPS 提升（路径末点）</span><strong class="up-text">+' + DL.fmtPct(((res.liteDps || 0) - (opt.baseDps || 0)) / Math.max(1e-9, opt.baseDps || 1) * 100, 2, true) + '</strong></div><div class="opt-sum"><span>全量复核</span><strong>' + (res.fullDps != null ? DL.fmtWan(res.fullDps) : '—') + '</strong></div></div>' +
      '<div class="opt-dist"><h4>最终天赋分配（' + Object.keys(res.talents || {}).length + ' 个节点）</h4><div class="opt-dist-chips">' + M.talentRows(state.cls).map(function (row) {
        var rowSum = 0, parts = [];
        row.items.forEach(function (t) { var rk = Math.floor(Number((res.talents || {})[t.id]) || 0); if (rk > 0) { rowSum += rk; parts.push(t.name + ' ' + rk); } });
        if (!parts.length) return '';
        return '<span class="opt-dist-row"><em>行 ' + row.at + '</em>' + parts.map(function (p) { return '<b>' + esc(p) + '</b>'; }).join(' · ') + '</span>';
      }).join('') + '</div></div>' +
      (opt.note ? '<p class="card-note warn-text">' + icon('alert') + ' 提前停止原因：' + esc(opt.note) + '</p>' : '') + '</section>');
    blocks.push('<section class="glass opt-block"><h3 class="card-h">' + icon('activity') + ' ③ 每轮轨迹 <span class="card-h-sub">共 ' + allRounds.length + ' 轮，按执行顺序 · 逐步列出选择与边际 · 可撤销最后一步</span></h3><div class="tbl-wrap tbl-scroll"><table class="tbl tbl-sm opt-tbl"><thead><tr><th class="num">轮</th><th>选中节点</th><th>类型</th><th class="num">本轮 ΔDPS</th><th class="num">Δ%</th><th class="num">累计全量 DPS</th></tr></thead><tbody>' + allRounds.map(function (rd) {
      return '<tr><td class="num">' + rd.round + '</td><td><b>' + esc(rd.name) + '</b>' + (rd.type === 'switch' ? ' <span class="badge badge-warn">切换自 ' + esc(rd.fromName) + '</span>' : ' <span class="muted">行 ' + rd.rowAt + ' · 第 ' + rd.rank + ' 点</span>') + (rd.gated ? ' <span class="badge badge-warn" title="' + esc(rd.gatedNote || '本场景被门控') + '">被门控</span>' : '') + (rd.struct ? ' <span class="badge badge-accent" title="改变伤害结构">改变伤害结构</span>' : '') + (rd.unwired ? ' <span class="badge badge-warn" title="未接线节点，引擎不消费">未接线</span>' : '') + '</td><td>' + (rd.type === 'switch' ? '专精切换' : '加点') + '</td><td class="num up-text">+' + DL.fmtWan(rd.gain) + '</td><td class="num">' + DL.fmtPct(rd.pct, 2, true) + '</td><td class="num">' + DL.fmtWan(rd.after) + '</td></tr>';
    }).join('') + '</tbody></table></div></section>');
    blocks.push('<section class="glass opt-block"><h3 class="card-h">' + icon('flame') + ' ④ 约束与代价</h3><div class="opt-constraints">' +
      '<div class="opt-cons"><b>70 点上限</b><span>达到 ' + res.points + ' 点；每轮先校验 total &lt; cap。</span></div>' +
      '<div class="opt-cons"><b>门槛与互斥</b><span>只从 talentStatus 的 unlocked 行取候选；专精行（10/30/60）按「切换」候选处理，保持互斥。</span></div>' +
      '<div class="opt-cons"><b>贪心短视</b><span>每轮只看单节点边际；不回溯、不枚举组合。与真实全局最优可能有差距（尤其专精行与前置门槛）。</span></div>' +
      '<div class="opt-cons"><b>时间成本</b><span>' + DL.fmtInt(res.evals || opt.evals || 0) + ' 次同场景全量模拟 / ' + DL.fmtNum((res.elapsedMs || opt.elapsedMs || 0) / 1000, 1) + 's，本次在本机完成，无网络请求。</span></div>' +
      '<div class="opt-cons"><b>可撤销</b><span>结果区「撤销最后一步」按步回退贪心轨迹（每步重算全量）；应用前可在方案库保存快照；应用只改天赋，其他不变。</span></div>' +
      '</div></section>');
    blocks.push('<section class="glass opt-block"><h3 class="card-h">' + icon('swap') + ' ⑤ 与当前方案对比</h3>' +
      (r ? '<div class="opt-vs"><div><span>当前方案（全量）</span><strong>' + DL.fmtWan(r.dps) + '</strong><em>天赋 ' + M.talentPoints(state) + ' 点</em></div><div class="opt-vs-arrow">' + icon('arrow') + '</div><div><span>贪心结果（全量复核）</span><strong class="' + (deltaFull != null && deltaFull > 0 ? 'up-text' : deltaFull != null && deltaFull < 0 ? 'down-text' : '') + '">' + (res.fullDps != null ? DL.fmtWan(res.fullDps) : '—') + '</strong><em>' + (deltaFull != null ? 'Δ ' + DL.fmtSignedWan(deltaFull) + '（' + DL.fmtPct(r.dps > 0 ? deltaFull / r.dps * 100 : 0, 2, true) + '）' : esc(res.fullError || '')) + '</em></div></div>' +
        '<p class="card-note">' + icon('info') + ' 对比的是「当前方案全量 DPS」与「贪心配点的全量复核 DPS」；若当前方案本身天赋接近贪心结果，差距会很小甚至为负（贪心路径依赖起点）。</p>' + '<div class="opt-vs-btns">' + (applied ? '' : '<button type="button" class="btn btn-primary" data-action="opt-apply" data-fk="opt-apply2">' + icon('check') + ' 一键应用贪心天赋</button>') + '<button type="button" class="btn btn-ghost" data-action="goto" data-href="#/compare" data-fk="opt-go-cmp">去取舍台 A/B 对比 →</button></div>'
        : '<p class="muted">当前方案暂无有效全量结果。</p>') + '</section>');
    blocks.push('<section class="glass opt-block"><h3 class="card-h">' + icon('refresh') + ' ⑥ 复算与验证</h3><p class="opt-verify">应用后建议：① 去 <button type="button" class="linkbtn" data-action="goto" data-href="#/diagnose/overview">诊断台 · 总览</button> 看新 DPS、构成与击杀时间；② 去 <button type="button" class="linkbtn" data-action="goto" data-href="#/allocate">配点台</button> 看新配点下每一点的新边际；③ 若想保留原方案，先去 <button type="button" class="linkbtn" data-action="goto" data-href="#/plan">方案中心</button> 把当前方案保存进方案库。贪心结果不会自动写入方案库，仅在你点「一键应用」后进入当前方案并自动保存。</p></section>');
    return startPanel + resHead + '<div class="opt-blocks">' + blocks.join('') + '</div>';
  }
  var viewOptimize = (views.optimize = {
    id: 'optimize', label: '最优台', short: '最优台', icon: 'spark', kicker: 'OPTIMIZER',
    render: function (state) {
      var combo = (window.DLCombo && typeof window.DLCombo.render === 'function') ? window.DLCombo.render(state) : '';
      return '<div class="view view-optimize" data-view="optimize">' +
        pageHead('OPTIMIZER · 最优台', '最优台', '两条路线：① 全系统组合最优——在当前整套方案上交替优化技能、装备词条、宝石、仆从、天赋、符文（高质量近似，非严格全局最优，可一键应用 / 撤销）；② 保留原「天赋贪心试算」——从 0 点天赋出发只优化天赋。', '<button type="button" class="btn btn-ghost" data-action="goto" data-href="#/allocate" data-fk="opt-go-allocate">' + icon('sliders') + ' 看单点边际（配点台）</button>') +
        '<div data-live="combo-root" class="cmb-host">' + combo + '</div>' +
        '<div class="cmb-divider" role="separator"><span>' + icon('spark') + ' 只优化天赋 · 天赋贪心试算（保留的原有路线）</span></div>' +
        '<div data-live="opt-live">' + optLive(state) + '</div></div>';
    },
    mounted: function (root, state) { },
    patch: function (root, state, stage) {
      var live = $('[data-live="opt-live"]', root);
      if (live) live.innerHTML = optLive(state);
      var combo = $('[data-live="combo-root"]', root);
      if (combo && window.DLCombo && typeof window.DLCombo.sync === 'function' && stage !== 'opt') window.DLCombo.sync(combo, state);
    },
    actions: {
      'opt-start': function () { App.startOptimize(); optRefresh(); return true; },
      'opt-cancel': function () { App.cancelOptimize(); optRefresh(); return true; },
      'opt-undo-round': function () {
        var ok = window.DLDecide && DL.Decide.undoOptimizeRound ? DL.Decide.undoOptimizeRound() : false;
        optRefresh();
        DL.toast(ok ? '已撤销贪心最后一步（剩余 ' + ((App.opt.rounds || []).length) + ' 步）' : '没有可撤销的步（试算进行中或轨迹为空）', ok ? 'ok' : 'warn');
        return true;
      },
      'opt-apply': function (el, state) {
        var res = App.applyOptimize();
        if (!res || !res.ok) { DL.toast('没有可应用的结果', 'warn'); return true; }
        optRefresh();
        DL.toast('已把贪心天赋应用到当前方案（共 ' + ((App.opt.result && App.opt.result.points) || 0) + ' 点）', 'ok');
        return true;
      },
      'combo-start': function () { if (window.DLCombo) window.DLCombo.start(); return true; },
      'combo-stop': function () { if (window.DLCombo) window.DLCombo.stop(); return true; },
      'combo-apply': function (el, state) { if (window.DLCombo) window.DLCombo.apply(state); return true; },
      'combo-undo': function (el, state) { if (window.DLCombo) window.DLCombo.undo(state); return true; },
      'combo-copy-repro': function () { if (window.DLCombo && DLCombo.copyRepro) DLCombo.copyRepro(); return true; }
    }
  });
  function optRefresh() {
    var root = document.querySelector('[data-view="optimize"]');
    if (root) viewOptimize.patch(root, App.state, 'opt');
  }
  viewOptimize.refresh = optRefresh;

  /* =====================================================================
   * 6. 验算台（机制与公式口径，只读数据层）
   * ===================================================================== */
  var ZONE_META = {
    base: { name: '基础武器伤害', formula: '武器伤害 + 平伤（基础池），清算系数按 1.00 计', tag: '基础池' },
    ability: { name: '技能倍率', formula: '技能自带倍率%（1–36 级线性成长）', tag: '技能' },
    attr: { name: '主属性', formula: '1 + 主属性 / 100', tag: '属性' },
    element: { name: '元素 + 全伤', formula: '1 + 本技能元素伤% + 全伤%（同池加算；仅本技能元素）', tag: '加算池' },
    crit: { name: '暴击区', formula: '暴击时 × (1 + 暴伤% × (1 − 暴伤减免))；期望 = 1 + 暴击率 × 暴伤% × (1 − 暴伤减免)', tag: '暴击' },
    vs: { name: '条件伤', formula: '对精英 / 健康 / 受伤 / 减速 / 定身 / 流血 / 中毒 / 灼烧 / 远距 等加算后整体相乘', tag: '加算→乘' },
    type: { name: '类型伤', formula: '普通 / 强力 / 特殊 三类各自加成，独立乘区', tag: '类型' },
    abilityMod: { name: '技能专属加成', formula: '只作用于该技能的加成（天赋 / 传奇折算项）', tag: '专属' },
    taken: { name: '目标受伤增加', formula: '易伤 +30% 与静态场等；默认真源口径为相乘（takenMode=multiplicative）', tag: '乘区' },
    mitigation: { name: '护甲 / 魔抗', formula: '1 − R / (R + 50 × 等级)；物理走护甲，元素走魔抗', tag: '减伤' }
  };
  var CAP_META = { cc: ['暴击率', '%'], cdr: ['冷却缩减', '%'], dr: ['伤害减免', '%'], costRed: ['耗蓝减少', '%'], dodge: ['闪避', '%'] };
  function skillNameGlobal(id) {
    if (!id) return '';
    var keys = Object.keys(D.CLASSES || {});
    for (var i = 0; i < keys.length; i++) {
      var c = D.CLASSES[keys[i]], lists = [c.basics || [], c.strongs || [], c.specials || []];
      for (var j = 0; j < lists.length; j++) for (var k = 0; k < lists[j].length; k++) if (lists[j][k].id === id) return lists[j][k].name;
    }
    return id;
  }
  /* 验算台：直接提问（只引用页面内嵌数据与当前引擎结果，附真源出处） */
  function verifyGeomLimit(g, sc) {
    var er = sc.enemySize != null ? Number(sc.enemySize) : 0.5, pr = sc.playerSize != null ? Number(sc.playerSize) : 0.5;
    var T = Number(g.targeting);
    if (T === 0 || T === 5 || T === 2) return { maxD: 1.1 * ((+g.range || 0) + er), formula: '1.1×(Range+敌r)' };
    if (T === 3) return { maxD: 1.1 * ((+g.range || 0) + er + pr), formula: '1.1×(Range+敌r+我r)' };
    if (T === 4) return { maxD: 1.1 * ((+g.aoe || 0) + er + pr), formula: '1.1×(AOE+敌r+我r)' };
    if (T === 9) return { maxD: 1.1 * ((+g.range || 0) + 0.5 + er), formula: '1.1×((Range+0.5)+敌r)' };
    return null;
  }
  var VER_QA_PRESETS = [
    'DPS 怎么算？', '为什么有施放没命中？', '哪些技能受距离门控？', '单发和周期为什么不一样？',
    'buffUptime 为什么超过 100%？', '蓝够不够？', '击杀回蓝生效了吗？',
    '自动循环里有哪些 buff？', '为什么周期 DPS 只有这些？', '当前版本有哪些关键改动？'
  ];
  /* 验算台回答的元信息：证据等级 / 复算追踪（读的 r 字段与推导）/ 游戏内确认步骤 */
  var VER_META = {
    buff: {
      lv: 'L2 反汇编（addBuff / buffUptime 聚合）+ 引擎模拟复算；覆盖率为模拟值，非实机计时',
      trace: function (state, r) { var bu = (r && r.buffUptime) || {}, ks = Object.keys(bu); return ['读取 <code>r.buffUptime</code>（' + ks.length + ' 个来源）：' + (ks.length ? ks.map(function (k) { return esc(friendly(state, k)) + '=' + DL.fmtNum(bu[k], 2) + '×'; }).join('，') : '空'), '读取 <code>r.buffAvg</code>：' + ((r && r.buffAvg && Object.keys(r.buffAvg).length) || 0) + ' 个来源；窗口 = ' + state.scenario.duration + 's', '推导：buffUptime[src] = Σ(每个实例生效段时长) ÷ 窗口 → 平均同时生效实例数；>1 即同源叠加']; },
      steps: ['总览 → 增益覆盖：对照每个来源的 buffUptime 与加权均值', '状态轴：看同源重叠区间（独立行 = 层数），手算 Σ 段长 ÷ 窗口 与 buffUptime 对照', '游戏内：同一技能连续触发/刷新 buff，观察游戏是否叠加层数（引擎按同源叠加计）']
    },
    single: {
      lv: 'L2 反汇编乘区链 + 引擎单发复算（非实机单发实测）',
      trace: function (state, r) { var ss = App.single && App.single.result, hz = ss && ss.hz; return ['单发：<code>E.singleShot</code> → <code>hz.total</code>=' + (hz ? DL.fmtInt(hz.total) : '未算') + '（perHit ' + (hz ? DL.fmtInt(hz.perHit) + ' × hits ' + hz.hits : '—') + '）', '周期：<code>App.res.r.total</code>=' + (r ? DL.fmtInt(r.total) + '，dps=' + DL.fmtInt(r.dps) : '未算'), '两者分别来自不同引擎入口（E.singleShot vs E.simulate），不存在换算公式']; },
      steps: ['诊断台 → 单发验算：看逐区乘区链、暴击/状态假设、条件触发', '验算台 → 单发 vs 周期：切换口径看当前值（下方口径选择）', '游戏内：同一发命中跳字对照「暴击 / 未暴击」两档（单跳值）']
    },
    geom: {
      lv: 'L2 反汇编（指令级几何判定）+ L3 体型半径假设（默认 0.5m，真源未读出）',
      trace: function (state, r, res) { var sc = state.scenario || {}, nt = (r && r.noTarget) || {}, ns = Object.keys(nt).filter(function (k) { return nt[k] > 0; }); return ['读取 <code>cfg.sim.dist</code>=' + (simGeomOn(res) ? DL.fmtDist(sc.dist) : 'null') + ' → <code>r.sim.active</code>=' + (simGeomOn(res) ? 'true' : 'false'), '读取 <code>r.noTarget</code>：' + (ns.length ? ns.map(function (k) { return k + '=' + nt[k]; }).join('，') : '空'), '逐技能：上限 = 1.1×(Range|AOE + 敌r [+ 我r])，与当前距离 ' + DL.fmtDist(sc.dist) + ' 相减得差距']; },
      steps: ['诊断台 → 时间轴：看 noTarget 条与「需再近」提示', '诊断台 → 总览：看射程/范围瓶颈票，点「拉近 0.5m」同方案复跑', '游戏内：与木桩拉开固定距离施放，超出上限时观察是否不耗蓝/不进 CD']
    },
    rotation: {
      lv: 'L2 反汇编（GCD / 施法锁 / 槽序）+ 引擎时间轴模拟',
      trace: function (state, r) { var ev = (r && r.events) || [], c = {}; ev.forEach(function (e) { c[e.kind] = (c[e.kind] || 0) + 1; }); return ['读取 <code>r.events</code>：' + ev.length + ' 条（' + Object.keys(c).map(function (k) { return k + '=' + c[k]; }).join('，') + '）', '读取 <code>D.MECHANICS.rotation</code>：gcdBase=' + ((D.MECHANICS.rotation || {}).gcdBase) + 's', '施放时刻来自时间轴排布，不是固定循环']; },
      steps: ['诊断台 → 时间轴：看施放时刻与空窗（含 2s 阈值提示）', '状态轴：看 cast 与 buff 区间', '游戏内：用实测插件采集 60s 各技能施放次数，对照时间轴次数（随机触发除外）']
    },
    caps: {
      lv: 'L1/L2 机制标量（truth/mechanics.json，出处见 01 机制全解与 claims）',
      trace: function () { var caps = D.MECHANICS.caps || {}; return ['读取 <code>D.MECHANICS.caps</code>：' + Object.keys(caps).map(function (k) { return k + '=' + caps[k]; }).join('，')]; },
      steps: ['验算台 → 关键上限：逐项对照', '配装页把对应词条堆过上限，看面板/引擎是否按上限夹取', '与 01 机制全解对应章节、truth/mechanics.json 对照']
    },
    dps: {
      lv: '引擎周期模拟复算（确定性；非实测 DPS）',
      trace: function (state, r) { var bd = (r && r.breakdown) || {}, ks = Object.keys(bd).filter(function (k) { return Number(bd[k]) > 0; }), ev = (r && r.events) || []; return ['读取 <code>r.total</code>=' + (r ? DL.fmtInt(r.total) : '—') + '、<code>r.dps</code>=' + (r ? DL.fmtInt(r.dps) : '—') + '，窗口 ' + state.scenario.duration + 's', '读取 <code>r.breakdown</code>（' + ks.length + ' 个技能有伤害）：前 3 为 ' + (ks.slice(0, 3).map(function (k) { return k + '=' + DL.fmtInt(bd[k]); }).join('，') || '—'), '读取 <code>r.events</code>：' + ev.length + ' 条事件；<code>r.timeline</code> ' + ((r && r.timeline && r.timeline.length) || 0) + ' 个逐秒点', '公式：DPS = total ÷ 时长；total = Σ 每次施放事件逐区期望；不是单发 × 次数']; },
      steps: ['诊断台 → 总览：伤害构成、瓶颈卡、提升票', '时间轴：施放时刻与空窗；状态轴：增益覆盖', '游戏内：训练假人同装备打 60s，与模拟 DPS 抽检对照（样本少，允许浮动）']
    },
    version: {
      lv: 'L0 官方公告 / 补丁日志转录（D.VERSION / D.PATCHES）',
      trace: function () { var p0 = (D.PATCHES || [])[0] || {}; return ['读取 <code>D.VERSION</code>：game=' + esc((D.VERSION || {}).game || '—') + '，patch=' + esc((D.VERSION || {}).patch || '—'), '读取 <code>D.PATCHES[0]</code>（' + esc(p0.v || '') + '）：' + ((p0.items || []).length) + ' 条改动']; },
      steps: ['验算台 → 数据更新日志（D.PATCHES 全量）', '与 01 机制全解对应章节和官方公告对照', '游戏内：按改动条目逐项试一次']
    },
    kill: {
      lv: '引擎聚合字段 killEffect()（r.agg.manaOnKill / kills / killTime）+ 模拟复算；击杀回蓝数值来自技能/装备数据',
      trace: function (state, r) { var agg = (r && r.agg) || {}; return ['读取 <code>r.agg.manaOnKill</code>=' + DL.fmtNum(agg.manaOnKill || 0, 1) + '、<code>r.kills</code>=' + ((r && r.kills) || 0) + '、<code>r.killTime</code>=' + (r && r.killTime != null ? DL.fmtSec(r.killTime) : 'null'), '读取 <code>r.manaGained</code>=' + (r ? DL.fmtInt(r.manaGained) : '—') + '、<code>r.manaSpent</code>=' + (r ? DL.fmtInt(r.manaSpent) : '—'), '触发条件：kills>0 才会调用 killEffect()；每次回复 manaOnKill，受法力上限截断']; },
      steps: ['诊断台 → 总览 → 资源卡：看「击杀回蓝（killEffect）」行与法力曲线上的击杀时刻', '把敌方 HP 调低或拉长窗口，让 killTime 落入窗口后复问', '游戏内：清空蓝后击杀小怪，观察蓝量是否抬升（PVE 实测）']
    },
    mana: {
      lv: '引擎周期模拟复算（法力消耗/回复/余量均为模拟值，非实机）',
      trace: function (state, r) { return ['读取 <code>r.manaSpent</code>=' + (r ? DL.fmtInt(r.manaSpent) : '—') + '、<code>r.manaGained</code>=' + (r ? DL.fmtInt(r.manaGained) : '—') + '，窗口 ' + state.scenario.duration + 's', '读取 <code>r.avgMana</code>=' + DL.fmtPct((Number(r && r.avgMana) || 0) * 100, 1) + '（时间平均剩余法力 ÷ 法力上限）', '读取 <code>r.kills</code>=' + ((r && r.kills) || 0) + '、<code>r.buffUptime</code> 中法力相关来源；对比净额 = manaGained − manaSpent']; },
      steps: ['诊断台 → 总览 → 资源卡：看平均剩余法力、蓝耗/回蓝、法力曲线', '时间轴：看空蓝导致的施放空窗', '游戏内：长战斗记录蓝条轨迹，与 avgMana 对照']
    },
    autobuff: {
      lv: 'L2 反汇编（addBuff 只在 simulate 循环中调用）+ 引擎模拟字段 r.buffUptime',
      trace: function (state, r) { var bu = (r && r.buffUptime) || {}, stl = (r && r.stateTimeline) || []; var nb = stl.filter(function (e) { return e.kind === 'buff'; }).length; return ['读取 <code>r.buffUptime</code>：' + Object.keys(bu).length + ' 个来源' + (Object.keys(bu).length ? '（' + Object.keys(bu).map(function (k) { return k + '=' + DL.fmtNum(bu[k], 2) + '×'; }).join('，') + '）' : ''), '读取 <code>r.stateTimeline</code>：buff 类事件 ' + nb + ' 条', '单发 <code>E.singleShot</code> 路径不调用 addBuff → 单发页的状态复选框是手动假设，不是循环增益']; },
      steps: ['诊断台 → 单发验算：底部「自动循环中的增益」与状态复选框对照', '总览 → 增益覆盖 / 状态轴：看实际来源与覆盖', '游戏内：只放循环增益技能，观察增益是否只在自动施放后出现']
    }
  };
  function verAskAnswer(state, qRaw) {
    var q = String(qRaw == null ? '' : qRaw).trim();
    if (!q) return '<div class="ask-empty">' + icon('search') + ' 输入一个问题，或点上方预设。回答只引用本页数据（D.MECHANICS / D.SKILL_GEOM / D.PATCHES / D.VERSION）与当前引擎结果（App.res），不猜测、不编造。</div>';
    var res = App.res, r = res && res.r, low = q.toLowerCase();
    var has = function (ws) { return ws.some(function (w) { return low.indexOf(w) >= 0; }); };
    var mech = D.MECHANICS || {}, ver = D.VERSION || {}, patches = D.PATCHES || [], rot = mech.rotation || {}, caps = mech.caps || {};
    var title = '', body = '', src = '', kind = 'version';
    function fmtNum(v) { return DL.fmtNum(v, 2); }
    if (has(['击杀', 'killeffect', 'killmana', 'kill'])) {
      title = '击杀回蓝（killEffect）生效了吗'; kind = 'kill';
      if (!r) body = '<p>当前还没有周期模拟结果，先等诊断台算完再问。</p>';
      else {
        var mk = Number(r.agg && r.agg.manaOnKill) || 0, kc = Number(r.kills) || 0;
        body = '<p>本构筑击杀回蓝：<b>' + (mk > 0 ? '每次击杀 +' + DL.fmtNum(mk, 1) + ' 法力' : '无来源（0）') + '</b>；窗口内击杀 <b>' + kc + '</b> 次，首次击杀时刻 <b>' + (r.killTime != null ? DL.fmtSec(r.killTime) : '未击杀（killTime=null）') + '</b>。</p>';
        if (mk <= 0) body += '<p><b>结论：未生效。</b><code>agg.manaOnKill=0</code>：这组配装没有任何击杀回蓝来源，即使有击杀也不回蓝；可在配装里检查击杀回蓝词缀/技能。</p>';
        else if (!kc) body += '<p class="warn-text"><b>结论：未触发。</b>有击杀回蓝来源，但窗口内 <code>r.kills=0</code>（敌方 HP ' + DL.fmtInt(r.targetMax || state.scenario.enemyHp) + ' 未被击穿），<code>killEffect()</code> 从未被调用，<code>manaGained</code> 里不含击杀回蓝。</p><p>处理：把敌方 HP 调低、拉长窗口或提高 DPS，让 <code>killTime</code> 落入窗口后再问；总览瓶颈卡会给出「击杀回蓝（未生效）」票与 HP 减半按钮。</p>';
        else body += '<p class="ok-text"><b>结论：已触发 ' + kc + ' 次。</b>理论回复 ' + DL.fmtInt(kc * mk) + ' 法力；实际计入 <code>manaGained</code> 的部分受法力上限截断（满蓝时溢出不计）。</p>';
        body += '<p>当前资源：<code>manaSpent</code>=<b>' + DL.fmtInt(r.manaSpent) + '</b>，<code>manaGained</code>=<b>' + DL.fmtInt(r.manaGained) + '</b>（含自然回复 / 击中回蓝 / 击杀回蓝等全部来源），<code>avgMana</code>=<b>' + DL.fmtPct((Number(r.avgMana) || 0) * 100, 1) + '</b>。总览资源卡的「击杀回蓝（killEffect）」行与法力曲线上的击杀点一一对应。</p>';
      }
      src = '<code>engine/engine.js</code> killEffect() → <code>r.agg.manaOnKill</code> / <code>r.kills</code> / <code>r.killTime</code> / <code>r.manaGained</code>；诊断台总览「资源」卡与法力曲线';
    } else if (has(['蓝够', '蓝量', '法力', '缺蓝', '回蓝', '蓝耗', 'mana'])) {
      title = '蓝够不够：蓝耗 / 回蓝与法力余量'; kind = 'mana';
      if (!r) body = '<p>当前还没有周期模拟结果，先等诊断台算完再问。</p>';
      else {
        var msp = Number(r.manaSpent) || 0, mgn = Number(r.manaGained) || 0, avgM = Number(r.avgMana) || 0, netM = mgn - msp;
        body = '<p>窗口 <b>' + esc(state.scenario.duration) + 's</b>：蓝耗 <b>' + DL.fmtInt(msp) + '</b>，回蓝 <b>' + DL.fmtInt(mgn) + '</b> → ' + (netM >= 0 ? '<span class="ok-text">净盈余 +' + DL.fmtInt(netM) + '</span>' : '<span class="warn-text">净缺口 ' + DL.fmtInt(-netM) + '</span>') + '；平均剩余法力 <b>' + DL.fmtPct(avgM * 100, 1) + '</b>（时间平均，占法力上限比例）。</p>';
        var verdictM = avgM < 0.15 ? '蓝量吃紧：长期低于 15%，空蓝会跳过技能并拉长施放空窗，可在总览瓶颈卡看是否有「法力」票。' : avgM > 0.85 ? '法力大量闲置：长期高于 85%，可考虑把回蓝 / 法力上限词缀换成伤害词缀。' : '余量适中：平均剩余在 15%–85% 区间。';
        body += '<p><b>结论：</b>' + verdictM + (netM < 0 ? ' 窗口内蓝耗大于回蓝，缺口由初始法力垫付，长窗口会枯竭。' : ' 窗口内回蓝覆盖蓝耗。') + '</p>';
        body += '<p>口径：<code>manaSpent</code> 为窗口内实际消耗，<code>manaGained</code> 为实际回复（受法力上限截断），<code>avgMana</code> 为时间平均剩余法力 ÷ 法力上限；三者都是模拟值，不是面板快照。到总览「资源」卡看法力曲线与击杀时刻，或在时间轴看空蓝导致的施放空窗。</p>';
      }
      src = '<code>engine/engine.js</code> 资源字段 <code>r.manaSpent</code> / <code>r.manaGained</code> / <code>r.avgMana</code> / <code>r.kills</code> / <code>r.killTime</code>；诊断台总览「资源」卡与 <code>manaCurveSvg</code> 法力曲线';
    } else if (has(['自动循环', '自动施放', '循环增益', '循环里', '自动增益', '自动buff', '自动 buff', '哪些增益', '增益来源', 'buff 来源', 'buff来源', '哪些buff', '哪些 buff', '有哪些buff', '有哪些 buff', '手动假设', '假设状态'])) {
      title = '自动循环里的增益 vs 手动假设的状态'; kind = 'autobuff';
      if (!r) body = '<p>当前还没有周期模拟结果，先等诊断台算完再问。</p>';
      else {
        var buA = r.buffUptime || {}, ksA = Object.keys(buA), baA = r.buffAvg || {};
        body = '<p><b>区分：</b><code>E.simulate</code> 的自动施放循环在事件时刻调用 <code>addBuff</code>，产生「自动循环增益」，只计入周期口径；<code>E.singleShot</code> 不跑循环、不调用 <code>addBuff</code>，单发页的状态复选框是「这一发命中瞬间的手动假设（0/1）」，不是循环 buff。两类不混算。</p>';
        if (ksA.length) body += '<p>本窗口自动循环实际生效的增益（<code>r.buffUptime</code>，平均同时生效层数）：</p><ul>' + ksA.map(function (k) { var v = Number(buA[k]) || 0; return '<li><b>' + esc(friendly(state, k)) + '</b> <code>' + esc(k) + '</code>：<b>' + DL.fmtNum(v, 2) + '×</b>（等效 ' + DL.fmtPct(v * 100, 1) + '）' + (baA[k] != null ? '，buffAvg=' + DL.fmtNum(baA[k], 2) + '×' : '') + '</li>'; }).join('') + '</ul>';
        else body += '<p>本窗口 <code>r.buffUptime</code> 为空：自动循环里没有实际生效的增益（可能未施放增益技能、被 GCD / 蓝耗 / 几何门控挡住，或增益未持续到窗口内）。</p>';
        body += '<p>口径：单发页底部的「自动循环中的增益」读的是同一份 <code>r.buffUptime</code>（来自当前周期模拟），并显式标注「未计入本单发」；手动假设的状态只在单发页勾选后影响单发乘区。到总览「增益覆盖」或状态轴核对来源与区间。</p>';
      }
      src = '<code>engine/engine.js</code> addBuff() / buffUptime() / buffAvg()；<code>r.buffUptime</code> / <code>r.buffAvg</code> / <code>r.stateTimeline</code>；<code>E.singleShot</code> 不调用 addBuff';
    } else if (has(['buffuptime', 'buffavg', '增益', '覆盖', '叠加', '层数', 'buff'])) {
      title = 'buffUptime / 增益覆盖：为什么可以超过 100%'; kind = 'buff';
      if (!r) body = '<p>当前还没有周期模拟结果，先等诊断台算完再问。</p>';
      else {
        var bu = r.buffUptime || {}, keys = Object.keys(bu);
        if (!keys.length) body = '<p>当前窗口内没有产生任何增益（<code>buffUptime</code> 为空）。</p>';
        else body = '<p>本窗口各来源：</p><ul>' + keys.map(function (k) {
          var v = Number(bu[k]) || 0;
          return '<li><b>' + esc(friendly(state, k)) + '</b> <code>' + esc(k) + '</code>：' + fmtNum(v) + '×（等效 ' + DL.fmtPct(v * 100, 1) + '）' + (v > 1.0005 ? ' — <span class="warn-text">&gt;100%，同源重叠施加叠加</span>' : '') + '</li>';
        }).join('') + '</ul><p>口径：<code>buffUptime[src] = Σ(该源每个实例的生效段时长) ÷ 模拟窗口</code> = 平均同时生效实例数。同一来源的多次 / 重叠施加会累加，所以可大于 1（×N），不截断为 100%；<code>buffAvg</code> = Σ(加成值×生效时长) ÷ 窗口（平均覆盖加成，同样可 &gt;1）。</p>';
      }
      src = '<code>engine/engine.js:1510</code> addBuff / <code>2043</code> buffUptime / <code>2053</code> buffAvg；<code>r.buffUptime</code>、<code>r.buffAvg</code>、<code>r.stateTimeline</code>；01 机制口径与 <code>truth/mechanics.json</code>';
    } else if (has(['单发', '单跳', 'singleshot', '这一发'])) {
      title = '单发（singleShot）与周期（simulate）为什么不一样'; kind = 'single';
      var ssg = App.single && App.single.result;
      body = '<p>单发走 <code>E.singleShot</code>：只算「一次命中」的十区乘区链（基础 → … → 减伤），不跑时间轴，不含 GCD / 冷却 / 蓝耗 / 几何门控，也不含自动施放循环里产生的增益；当前单发假设下这一发期望 = <b>' + (ssg && ssg.hz ? DL.fmtWan(ssg.hz.total) : '尚未计算') + '</b>。</p>' +
        '<p>周期走 <code>E.simulate</code>：按时间轴排布施放、引导、GCD / 施法锁 / 槽序 / 几何门控，并把循环增益计入；当前周期总伤 = <b>' + (r ? DL.fmtWan(r.total) : '尚未计算') + '</b>，DPS = <b>' + (r ? DL.fmtWan(r.dps) : '—') + '</b>。</p>' +
        '<p>因此单发期望 × 施放次数 ≠ 周期总伤；两者不能相加或直接比较。要看循环增益清单，去诊断台「单发验算」页底部的「自动循环中的增益」。</p>';
      src = '<code>engine/engine.js:2370</code> singleShot() / <code>1316</code> simulate()；<code>engine/engine.js:2043</code> buffUptime；诊断台单发页 singleInner()';
    } else if (has(['距离', '命中', '射程', '门控', '未命中', 'notarget', '体型', '远', '需再近'])) {
      title = '几何门控：施放未命中 / 需再近多少米'; kind = 'geom';
      if (!res) body = '<p>当前还没有模拟结果（可能正在计算或输入有误）。</p>';
      else if (!simGeomOn(res)) body = '<p>当前场景是<b>旧口径 · 不含距离与范围门控</b>（<code>cfg.sim.dist = null</code>，<code>r.sim.active = false</code>）：不应用 1.0.5 几何判定，也不产生 <code>noTarget</code> /「需再近」归因。到场景打开「距离与范围门控」并给出距离后再看真实结果。</p>';
      else {
        var noT = r.noTarget || {}, nkeys = Object.keys(noT).filter(function (k) { return noT[k] > 0; });
        var sc = state.scenario, dist = Number(sc.dist) || 0;
        var erG = sc.enemySize != null ? Number(sc.enemySize) : 0.5, prG = sc.playerSize != null ? Number(sc.playerSize) : 0.5;
        var geoAll = D.SKILL_GEOM || {};
        var rowsG = Object.keys(geoAll).map(function (id) {
          var g = geoAll[id], lim = verifyGeomLimit(g, sc); if (!lim) return null;
          var T = Number(g.targeting), over = dist > lim.maxD + 1e-9, hits = 1, hitsTxt = '命中 1 个';
          if (T === 2) { hits = Math.floor(1.1 * ((+g.aoe || 0) + erG) + 1e-9); hitsTxt = '命中数 = floor(1.1×(AOE ' + DL.fmtNum(g.aoe || 0, 1) + ' + 敌r ' + DL.fmtNum(erG, 1) + ')) = ' + Math.max(0, hits) + ' 个' + (hits <= 0 ? '（0 → noTarget）' : ''); }
          else if (T === 4) { hits = Math.floor(1.1 * ((+g.aoe || 0) + erG + prG) + 1e-9); hitsTxt = '命中数 = floor(1.1×(AOE ' + DL.fmtNum(g.aoe || 0, 1) + ' + 敌r ' + DL.fmtNum(erG, 1) + ' + 我r ' + DL.fmtNum(prG, 1) + ')) = ' + Math.max(0, hits) + ' 个' + (hits <= 0 ? '（0 → noTarget）' : ''); }
          else if (T === 9) hitsTxt = '沿直线命中 1 个';
          return { id: id, g: g, lim: lim, over: over, gap: Math.max(0, dist - lim.maxD), hits: hits, hitsTxt: hitsTxt, zero: hits <= 0 };
        }).filter(Boolean);
        var blockedG = rowsG.filter(function (x) { return x.over; });
        var zeroG = rowsG.filter(function (x) { return !x.over && x.zero; });
        body = '<p>当前启用距离门控：距离 <b>' + esc(DL.fmtDist(sc.dist)) + '</b>、敌 r <b>' + fmtNum(erG) + 'm</b>（假设）、我 r <b>' + fmtNum(prG) + 'm</b>（假设）。</p>';
        if (blockedG.length) body += '<p data-geom-verdict="blocked"><b>结论：</b><span class="warn-text">未命中 / 超限 ' + blockedG.length + ' 个技能</span>：' + blockedG.map(function (x) { return esc(skillNameGlobal(x.id)) + ' 超出 ' + fmtNum(x.gap) + 'm' + (x.zero ? '，且命中数 0' : ''); }).join('、') + '。至少要拉近 <b>' + fmtNum(Math.min.apply(null, blockedG.map(function (x) { return x.gap; }))) + 'm</b>（按最近的一个超限技能计）才能让其进入施放范围；按当前距离，这些技能会记入 <code>noTarget</code>。</p>';
        else if (zeroG.length) body += '<p data-geom-verdict="zero-hits"><b>结论：</b>所有受门控技能都在施放距离内，但 ' + zeroG.map(function (x) { return esc(skillNameGlobal(x.id)); }).join('、') + ' 的命中数为 0（AOE 过小）→ 仍记 <code>noTarget</code>，拉近距离无效，需提高 AOE 或体型。</p>';
        else body += '<p data-geom-verdict="ok"><b>结论：</b><span class="ok-text">全部 ' + rowsG.length + ' 个受门控技能都在射程 / 范围上限内且命中数 ≥ 1</span>（当前 ' + fmtNum(dist) + 'm）。</p>';
        if (nkeys.length) body += '<p>本次被拒绝的施放（记入 <code>noTarget</code>，不耗蓝、不进 CD/GCD、不产生事件）：</p><ul>' + nkeys.map(function (k) { var h = skillGeomHint(state, k, res); return '<li><b>' + esc(friendly(state, k)) + '</b> ' + noT[k] + ' 次' + (h ? ' — ' + esc(h) : '') + '</li>'; }).join('') + '</ul>';
        else body += '<p>本次 <code>r.noTarget</code> 为 0：当前距离没有触发施放拒绝（范围型技能仍可能因 AOE 命中数减少，见下）。</p>';
        body += '<p>逐技能上限（按当前体型）：</p><ul>' + rowsG.map(function (x) {
          return '<li data-geom-skill="' + esc(x.id) + '" data-geom-over="' + (x.over ? '1' : '0') + '"><b>' + esc(skillNameGlobal(x.id)) + '</b> <code>' + esc(x.id) + '</code>（targeting ' + esc(x.g.targeting) + '）：上限 <b>' + fmtNum(x.lim.maxD) + 'm</b> = ' + esc(x.lim.formula) + '；当前 ' + fmtNum(dist) + 'm → ' + (x.over ? '<span class="warn-text">还差 <b>' + fmtNum(x.gap) + 'm</b>（至少再拉近 ' + fmtNum(x.gap) + 'm）</span>' : '在范围内（余量 ' + fmtNum(Math.max(0, x.lim.maxD - dist)) + 'm）') + '；' + esc(x.hitsTxt) + '</li>';
        }).join('') + '</ul>';
        body += '<p class="ask-note">范围型（targeting 2 / 4）的命中数 = floor(1.1 × (AOE + 敌r [+ 我r]))：由 <b>AOE 与体型</b>决定，与距离无关；距离只决定能否施放（上限行）。体型半径当前是 <b>假设值</b>（真源未读出，可在场景里改）。</p>';
      }
      src = '<code>engine/engine.js:1337–1373</code> geomTargets()；<code>D.SKILL_GEOM</code>；<code>engine/data.js:514</code> GENERATED:mechanics 由 <code>truth/mechanics.json</code> 投影';
    } else if (has(['gcd', '冷却', '施法锁', '槽序', '节奏', '攻速', '普攻间隔'])) {
      title = 'GCD、施法锁与槽序'; kind = 'rotation';
      body = '<p><code>D.MECHANICS.rotation</code>：</p><ul>' +
        '<li>GCD = <code>gcdBase × (1 − CDR)</code>；gcdBase = <b>' + fmtNum(rot.gcdBase != null ? rot.gcdBase : 0.75) + 's</b>，作用域 <code>' + esc(rot.gcdScope || '—') + '</code>（含普攻的四槽都受 GCD 约束）。</li>' +
        '<li>基础普攻间隔 = <code>' + esc(rot.basicInterval || '1/aps') + '</code>；施法锁由 <code>IsStandingUponCasting</code> 写入 StandingTime：普攻取 StandingTime÷aps，引导技取引导时长，非普攻取 StandingTime。</li>' +
        '<li>每个模拟步按槽序检查：特殊 2 先于 特殊 1（槽 3→2，一帧最多一个），随后强击（蓝耗 + GCD 限速，无假冷却），再普攻（独立计时器）。</li>' +
        '<li>技能轴 / 状态轴上每个事件时刻都是引擎排布结果；节奏会随 CDR / 攻速 / 施法锁变化。</li></ul>';
      src = '<code>D.MECHANICS.rotation</code>；<code>engine/engine.js:1316</code> simulate()（GCD / 施法锁 / 槽序排布）；技能轴 <code>r.events</code>；<code>r.stateTimeline</code>';
    } else if (has(['上限', 'cap', '封顶', '暴击', '暴伤', '减伤', '护甲', '魔抗', '减抗', '冷却缩减'])) {
      title = '关键上限与乘区口径'; kind = 'caps';
      body = '<p><code>D.MECHANICS.caps</code> 当前值：</p><ul>' + Object.keys(caps).map(function (k) { var cm = CAP_META[k] || [k, '']; return '<li><b>' + esc(cm[0]) + '</b> <code>' + esc(k) + '</code>：<b>' + DL.fmtNum(caps[k], 1) + '</b>' + (cm[1] ? '（' + esc(cm[1]) + '）' : '') + '</li>'; }).join('') + '</ul><p>十区乘区顺序：<code>' + esc((mech.zones && mech.zones.order || []).join(' → ')) + '</code>；全伤 / 元素为同一加算池，条件伤、类型伤、对敌、减伤各自成区；暴击区在暴击假设下为 0/1 二值。</p>';
      src = '<code>D.MECHANICS.caps</code> / <code>D.MECHANICS.zones</code>；<code>truth/mechanics.json</code> → <code>engine/data.js:514</code>；<code>engine/engine.js</code> hitZones()';
    } else if (has(['dps', '伤害', '秒伤', '周期', '总伤', '输出', '怎么算'])) {
      title = 'DPS 怎么算：周期口径'; kind = 'dps';
      if (!r) body = '<p>当前还没有模拟结果（可能正在计算或输入有误）。先到诊断台确认方案可算，再问 DPS。</p>';
      else {
        body = '<p>当前周期 DPS = <b>' + DL.fmtWan(r.dps) + '</b>（精确 ' + DL.fmtInt(r.dps) + ' /s）；周期总伤 = <b>' + DL.fmtWan(r.total) + '</b>（' + DL.fmtInt(r.total) + '），窗口 ' + state.scenario.duration + 's。公式：<b>DPS = 周期总伤 ÷ 模拟时长</b>。</p>';
        var bdD = r.breakdown || {}, ksD = Object.keys(bdD).filter(function (k) { return Number(bdD[k]) > 0; }).sort(function (a, b) { return bdD[b] - bdD[a]; });
        var evD = r.events || [], castD = evD.filter(function (e) { return e.kind === 'basic' || e.kind === 'strong' || e.kind === 'special'; }).length, tickD = evD.filter(function (e) { return e.kind === 'channelTick'; }).length;
        body += '<p><b>拆解：</b><code>r.events</code> 共 ' + evD.length + ' 条（直接施放 ' + castD + ' 次、引导跳伤 ' + tickD + ' 次、其余 ' + Math.max(0, evD.length - castD - tickD) + ' 条）。按技能归因前 3：' + (ksD.slice(0, 3).map(function (k) { return esc(friendly(state, k)) + ' <b>' + DL.fmtWan(bdD[k]) + '</b>（' + DL.fmtPct(r.total ? bdD[k] / r.total * 100 : 0, 1) + '）'; }).join('、') || '—') + (ksD.length > 3 ? '；完整 ' + ksD.length + ' 项见总览伤害构成' : '') + '。</p>';
        if (r.kills) body += '<p>击杀：窗口内 ' + r.kills + ' 个，首次 ' + (r.killTime != null ? DL.fmtSec(r.killTime) : '—') + '；目标被击穿后计数重置。击杀回蓝是否生效另见「击杀回蓝」问题。</p>';
        var botD = diagBottles(r, state, res);
        if (botD.length) body += '<p><b>当前瓶颈（与总览瓶颈卡同源）：</b></p><ul>' + botD.slice(0, 4).map(function (b) { return '<li><b>' + esc(b.label) + '</b>：' + b.body + '</li>'; }).join('') + '</ul>';
        else body += '<p>当前没有触发瓶颈阈值（射程 / 法力 / 击杀 / 节奏 / 叠层均未报警）：DPS 偏低主要来自面板数值与乘区，而不是循环被卡住。可到取舍台 / 分配台看边际提升。</p>';
        body += '<p>周期总伤由每个施放事件的十区乘区期望累加；<code>timeline</code> 是逐秒期望伤害（柱状图），其均值与「总伤 ÷ 秒数」口径不同，不可混用。当前口径：' + (simGeomOn(res) ? '几何门控已启用（距离 ' + esc(DL.fmtDist(state.scenario.dist)) + '）' : '<span class="warn-text">旧口径 · 不含距离与范围门控</span>') + '。</p>';
      }
      src = '<code>engine/engine.js:1316</code> simulate() / <code>2040–2062</code> 返回字段；<code>r.total</code> / <code>r.dps</code> / <code>r.timeline</code> / <code>r.breakdown</code>；诊断台总览';
    } else if (has(['版本', '改动', '更新', '新机制', '变化', 'patch', '机制'])) {
      title = '当前版本与关键改动'; kind = 'version';
      var p0 = patches[0] || {};
      body = '<p>游戏版本 <b>' + esc(ver.game || '—') + '</b>（' + esc(ver.gameDate || '') + '），引擎补丁 <b>' + esc(ver.patch || '—') + '</b>，数据日期 ' + esc(ver.dataDate || '—') + '。</p>' +
        '<p>当前版本 <b>' + esc(p0.v || '') + '</b> ' + esc(p0.d || '') + ' 的关键改动：</p><ul class="note-list">' + ((p0.items || []).length ? p0.items.map(function (it) { return '<li>' + esc(it) + '</li>'; }).join('') : '<li>D.PATCHES 首条没有 items。</li>') + '</ul>' +
        '<p>完整更新日志见下方「数据更新日志」。</p>';
      src = '<code>D.VERSION</code> / <code>D.PATCHES[0]</code>；<code>engine/data.js</code>；对应 01 机制全解与 <code>truth/mechanics.json</code>';
    } else {
      return '<div class="ver-ask-card ask-miss" data-ask-hit="none"><h4>' + icon('search') + ' 没有匹配到内置口径：' + esc(q) + '</h4><p>本模块只回答可由页面数据与当前引擎结果核实的问题，不猜测。可点上方预设，或用这些关键词提问：<b>DPS / 周期</b>、<b>距离 / 命中 / 门控</b>、<b>单发 / 周期</b>、<b>buffUptime / 覆盖 / 叠加</b>、<b>自动循环 buff / 手动假设</b>、<b>蓝够不够 / 法力 / 回蓝</b>、<b>击杀回蓝</b>、<b>GCD / 施法锁 / 槽序</b>、<b>上限 / 暴击 / 减伤</b>、<b>版本 / 改动</b>。</p><p class="ask-src"><b>真源入口：</b><code>项目手册/02-产品需求/04-数据与字段契约.md</code> · <code>项目手册/01-游戏机制/</code> · <code>truth/mechanics.json</code> · <code>engine/engine.js</code></p></div>';
    }
    var meta = VER_META[kind] || { lv: '—', trace: null, steps: [] };
    var traceLines = [];
    try { traceLines = typeof meta.trace === 'function' ? (meta.trace(state, r, res) || []) : (meta.trace || []); } catch (e) { traceLines = ['（复算追踪生成失败：' + esc(String(e && e.message || e)) + '）']; }
    var metaHtml = '<div class="ask-meta" data-lv="' + esc(kind) + '"><span class="ev-badge">' + icon('shield') + ' 证据等级：' + esc(meta.lv) + '</span></div>' +
      '<details class="ask-trace" data-trace="1"><summary>' + icon('activity') + ' 复算追踪 · 读取的字段与关键推导</summary><ul>' + traceLines.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul></details>' +
      '<div class="ask-steps" data-steps="1"><h5>' + icon('check') + ' 实测 / 游戏内确认步骤</h5><ol>' + (meta.steps || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></div>';
    return '<div class="ver-ask-card" data-ask-hit="' + esc(kind) + '"><h4>' + icon('info') + ' ' + esc(title) + '</h4><div class="ask-q">问：' + esc(q) + '</div><div class="ask-body">' + body + '</div><p class="ask-src"><b>真源出处：</b>' + src + '</p>' + metaHtml + '</div>';
  }
  /* ---- 验算台：口径选择（单发 vs 周期，实时按所选口径看数） ---- */
  function verCalResult(state) {
    var res = App.res, r = res && res.r, mode = (App.ui && App.ui.verMode) === 'single' ? 'single' : 'cycle';
    if (mode === 'single') {
      App.ensureSingle(false);
      var sg = App.single || {}, ss = sg.result;
      if (!ss || sg.err) return '<p class="muted" data-cal-err="single">单发尚未算出：' + esc((sg.err && (sg.err.message || sg.err)) || '检查技能槽与等级后重试') + '</p>';
      var hz = ss.hz || { total: 0, perHit: 0, hits: 0, parts: [] };
      return '<div class="ver-cal-grid" data-mode="single">' +
        '<div class="ver-cal-stat"><span>单发期望伤害</span><strong data-live="cal-single-total">' + DL.fmtWan(hz.total) + '</strong><em>' + DL.fmtInt(hz.total) + ' · 精确值</em></div>' +
        '<div class="ver-cal-stat"><span>单次命中</span><strong>' + DL.fmtWan(hz.perHit) + '</strong><em>' + DL.fmtInt(hz.perHit) + '</em></div>' +
        '<div class="ver-cal-stat"><span>命中次数</span><strong>' + (hz.hits || 0) + '</strong><em>伤害段 ' + ((hz.parts || []).length) + '</em></div>' +
        '<div class="ver-cal-stat"><span>假设</span><strong>' + (sg.critHit ? '暴击' : '未暴击') + '</strong><em>按命中瞬间状态 0/1</em></div>' +
        '</div><p class="ver-cal-note">单发口径：只对「这一发」按上方手动假设求值，<b>不含</b> GCD / 蓝耗 / 冷却 / 施法锁 / 几何门控 / 自动循环增益。与周期总伤、DPS 不可相加或互相换算。</p>';
    }
    if (!r) return '<p class="muted" data-cal-err="cycle">尚无周期结果（正在计算或输入有误）。</p>';
    var evN = (r.events || []).length, dur = Math.max(1, Number(state.scenario.duration) || 1);
    return '<div class="ver-cal-grid" data-mode="cycle">' +
      '<div class="ver-cal-stat"><span>周期 DPS</span><strong data-live="cal-dps">' + DL.fmtWan(r.dps) + '</strong><em>' + DL.fmtInt(r.dps) + ' /s</em></div>' +
      '<div class="ver-cal-stat"><span>周期总伤</span><strong>' + DL.fmtWan(r.total) + '</strong><em>' + DL.fmtInt(r.total) + '</em></div>' +
      '<div class="ver-cal-stat"><span>窗口</span><strong>' + dur + 's</strong><em>events ' + evN + '</em></div>' +
      '<div class="ver-cal-stat"><span>击杀 / 法力</span><strong>' + (r.kills || 0) + '</strong><em>avgMana ' + DL.fmtPct((Number(r.avgMana) || 0) * 100, 1) + '</em></div>' +
      '</div><p class="ver-cal-note">周期口径：<code>E.simulate</code> 时间轴模拟，含 GCD / 冷却 / 蓝耗 / 施法锁 / 槽序 / 几何门控 / 自动循环 buff；<b>DPS = 总伤 ÷ 时长</b>。口径：' + (simGeomOn(res) ? '几何门控已启用（' + esc(DL.fmtDist(state.scenario.dist)) + '）' : '<span class="warn-text">旧口径 · 不含距离与范围门控</span>') + '。与单发值不可混算。</p>';
  }
  function verCaliberPanel(state) {
    var mode = (App.ui && App.ui.verMode) === 'single' ? 'single' : 'cycle';
    var sg = App.single || {};
    if (mode === 'single') App.ensureSingle(false);
    var pool = App.singleSkillPool(state.cls), groups = {};
    pool.forEach(function (x) { (groups[x.group] = groups[x.group] || []).push(x.s); });
    var skillOpts = Object.keys(groups).map(function (g) { return '<optgroup label="' + esc(g) + '">' + groups[g].map(function (sk) { return '<option value="' + esc(sk.id) + '"' + (sk.id === sg.skillId ? ' selected' : '') + '>' + esc(sk.name) + ' · ' + (sk.ele ? ui.eleName(sk.ele) : '无元素') + ' · ' + (sk.pct != null ? sk.pct + '%' : '功能技') + '</option>'; }).join('') + '</optgroup>'; }).join('');
    var stateChecks = '<div class="single-states" role="group" aria-label="单发假设状态">' + E_STATE_KEYS().map(function (k) {
      var on = !!(sg.states && sg.states[k]);
      return '<label class="check-chip' + (on ? ' is-on' : '') + '"><input type="checkbox" data-single-state="' + esc(k) + '" data-fk="ver-state-' + esc(k) + '"' + (on ? ' checked' : '') + '><span>' + esc(stateLabel(k)) + '</span></label>';
    }).join('') + '</div>';
    var controls = mode === 'single' ? '<div class="ver-cal-ctl">' +
      '<div class="single-row"><label class="single-label" for="ver-skill">技能</label><select id="ver-skill" data-single-skill data-fk="ver-skill">' + skillOpts + '</select></div>' +
      '<div class="single-row"><label class="single-label" for="ver-cast">第几次施放 castIndex</label><input id="ver-cast" class="num" type="number" inputmode="numeric" min="0" max="999" step="1" value="' + (sg.castIndex || 0) + '" data-single-cast data-fk="ver-cast"></div>' +
      singleDynHtml(sg) +
      '<div class="single-row single-row-top"><span class="single-label">暴击假设</span><div class="single-crit-inline" role="group" aria-label="暴击假设"><button type="button" class="crit-btn' + (!sg.critHit ? ' is-on' : '') + '" data-action="single-crit" data-v="0" data-fk="ver-crit-0" aria-pressed="' + (!sg.critHit) + '">未暴击</button><button type="button" class="crit-btn' + (sg.critHit ? ' is-on' : '') + '" data-action="single-crit" data-v="1" data-fk="ver-crit-1" aria-pressed="' + (!!sg.critHit) + '">暴击</button></div></div>' +
      '<div class="single-row single-row-top"><span class="single-label">假设状态 <button type="button" class="linkbtn" data-action="single-states-reset" data-fk="ver-states-reset">按场景重置</button></span>' + stateChecks + '</div>' +
      '<p class="single-hint">改技能 / 暴击 / 状态会同步到诊断台「单发验算」；状态是命中瞬间手动假设 0/1，不是覆盖率。</p></div>' : '';
    return '<div class="ver-cal-panel" data-cal-mode="' + mode + '">' +
      '<div class="ver-cal-tabs" role="tablist" aria-label="验算口径"><button type="button" class="ver-cal-tab' + (mode === 'cycle' ? ' is-on' : '') + '" data-action="ver-mode" data-mode="cycle" data-fk="ver-mode-cycle" role="tab" aria-selected="' + (mode === 'cycle') + '">' + icon('clock') + ' 周期口径 · 模拟循环</button><button type="button" class="ver-cal-tab' + (mode === 'single' ? ' is-on' : '') + '" data-action="ver-mode" data-mode="single" data-fk="ver-mode-single" role="tab" aria-selected="' + (mode === 'single') + '">' + icon('zap') + ' 单发口径 · 这一击</button><span class="ver-cal-hint">选口径看数，不混算</span></div>' +
      controls + '<div data-live="ver-cal-result">' + verCalResult(state) + '</div></div>';
  }
  /* ---- 验算台：乘区链展开（当前配置技能）与同池加算边际 ---- */
  function verChainSkills(state) {
    var slots = [['basic', '普攻'], ['strong', '强力'], ['special1', '特殊1'], ['special2', '特殊2']], list = [];
    slots.forEach(function (m) {
      var id = (state.skills || {})[m[0]]; if (!id) return;
      var s = M.skillDef(state.cls, id);
      if (s) list.push({ id: id, slot: m[0], slotLabel: m[1], name: s.name || id, ele: s.ele, pct: s.pct });
    });
    return list;
  }
  function verChainSkill(state) {
    var list = verChainSkills(state), want = App.ui && App.ui.verChainSkill;
    for (var i = 0; i < list.length; i++) if (list[i].id === want) return list[i];
    var order = ['strong', 'special1', 'basic', 'special2'];
    for (var j = 0; j < order.length; j++) for (var k = 0; k < list.length; k++) if (list[k].slot === order[j]) return list[k];
    return { id: '', slot: '', slotLabel: '', name: '未配置', ele: '' };
  }
  function verChainResult(state) {
    var add = Number(App.ui && App.ui.verChainAdd); if (!isFinite(add) || add < 0) add = 10;
    var sk = verChainSkill(state);
    if (!sk.id) return '<p class="muted">当前配置没有装备技能，无法展开乘区链。</p>';
    var ss;
    try {
      var cfg = M.buildCfg(state), sg = App.single || {};
      var o = { states: DL.clone(sg.states || {}), castIndex: sg.castIndex || 0, triggers: DL.clone(sg.triggers || {}) };
      if (sg.critHit === 0 || sg.critHit === 1) o.critHit = sg.critHit;
      if (App.singleDynOpts) { var dOpts = App.singleDynOpts(sg); Object.keys(dOpts).forEach(function (k) { o[k] = dOpts[k]; }); }
      ss = E.singleShot(cfg, sk.id, o);
    } catch (e) { return '<p class="muted">乘区链计算失败：' + esc(String((e && e.message) || e)) + '</p>'; }
    var hz = ss && ss.hz;
    if (!hz || !hz.parts || !hz.parts.length) return '<p class="muted">该技能在当前配置下不产生直接伤害段（功能技 / 0 倍率），无乘区链可展开。</p>';
    var additive = ((D.MECHANICS.zones || {}).allDamage || 'additive') === 'additive';
    var hits = Math.max(0, Number(hz.hits) || 0);
    var partsHtml = '', curPer = 0, newPer = 0, elemBase = null, elemNew = null;
    hz.parts.forEach(function (p, pi) {
      var zones = p.zones || [];
      var cum0 = zones[0] ? (Number(zones[0].mult) || 1) * (Number(zones[0].value) || 0) : 0;
      var raw = cum0; for (var zi = 1; zi < zones.length; zi++) raw *= (Number(zones[zi].value) || 0);
      var eIdx = -1; zones.forEach(function (z, i) { if (z.id === 'element') eIdx = i; });
      var m1 = eIdx >= 0 ? (Number(zones[eIdx].value) || 1) : 1;
      var m2 = additive ? m1 + add / 100 : m1;
      var raw2 = raw / m1 * m2;
      var v1 = Math.max(1, Math.trunc(raw)), v2 = Math.max(1, Math.trunc(raw2));
      curPer += v1; newPer += v2;
      if (elemBase == null && eIdx >= 0) { elemBase = m1; elemNew = m2; }
      var rows = '', c = cum0;
      zones.forEach(function (z, zi) {
        if (zi > 0) c *= Number(z.value) || 0;
        var isEl = z.id === 'element';
        rows += '<li class="cz' + (isEl ? ' is-elem' : '') + (z.id === 'base' ? ' is-base' : '') + '" data-zone="' + esc(z.id) + '"><span class="cz-idx">' + (zi + 1) + '</span><span class="cz-name">' + esc(z.name) + '</span><span class="cz-note">' + esc(z.note || '') + '</span><span class="cz-mult">' + (z.id === 'base' ? '基础 ' + DL.fmtNum(z.value, 1) : '× ' + DL.fmtNum(z.mult, 4)) + '</span><span class="cz-cum">累计 <b>' + DL.fmtNum(c, 1) + '</b></span></li>';
      });
      partsHtml += '<div class="chain-part" data-part="' + pi + '"><div class="chain-part-head"><b>段落 ' + (pi + 1) + '</b>' + (p.ele ? ui.eleBadge(p.ele) : '') + ' <span>' + DL.fmtNum(p.pct, 2) + '% 倍率</span><span class="chain-part-val">引擎取整后 <b>' + DL.fmtInt(v1) + '</b>（' + DL.fmtWan(v1) + '）</span></div><ol class="chain-zones">' + rows + '</ol></div>';
    });
    var curTotalAll = curPer * hits, newTotalAll = newPer * hits;
    var delta = newTotalAll - curTotalAll, deltaPct = curTotalAll > 0 ? delta / curTotalAll * 100 : 0;
    var m = elemBase != null ? elemBase : 1, poolPct = Math.max(0, (m - 1) * 100);
    var poolTxt = elemBase != null ? ('元素 + 全伤加算池当前合计约 <b>+' + DL.fmtNum(poolPct, 1) + '%</b>（由 element 区乘数 ' + DL.fmtNum(m, 4) + ' 反推）') : '该技能没有 element 乘区';
    var marg = '<div class="chain-marg" data-chain-marg="' + add + '">' +
      '<p><b>同池加算的边际：</b>给「全伤」加算池 +<b>' + add + '%</b> → 元素 + 全伤区 ' + (elemBase != null ? '× ' + DL.fmtNum(m, 4) + ' → × ' + DL.fmtNum(elemNew, 4) : '—') + '；本发单段（取整前）×' + DL.fmtNum(elemNew / m, 4) + '，引擎取整后总伤 <b>' + DL.fmtWan(curTotalAll) + ' → ' + DL.fmtWan(newTotalAll) + '</b>（Δ ' + (delta >= 0 ? '+' : '') + DL.fmtInt(delta) + '，' + (delta >= 0 ? '+' : '') + DL.fmtNum(deltaPct, 2) + '%）。</p>' +
      '<p class="chain-dilute">' + icon('info') + ' <b>稀释：</b>' + poolTxt + '。同池边际 = X ÷ m = ' + add + '% ÷ ' + DL.fmtNum(m, 4) + ' = <b>' + DL.fmtNum(add / m, 2) + '%</b>；若它是独立乘区则为 <b>' + DL.fmtNum(add, 1) + '%</b>，稀释因子 <b>1/m = ' + DL.fmtNum(1 / m, 4) + '</b>。池子越大，同样 +' + add + '% 全伤的实际收益越低（加算不叠乘）。</p>' +
      '<p class="chain-dilute">口径：单发 <code>E.singleShot</code> 的乘区链，不是周期 DPS；取整按引擎逐段 <code>max(1, trunc(raw))</code>，再乘命中次数 ' + hits + '。' + (additive ? '' : '当前 <code>zones.allDamage=' + esc((D.MECHANICS.zones || {}).allDamage) + '</code> 非加算，边际按元素区乘数同比近似，仅供参考。') + '</p></div>';
    return '<div class="chain-wrap" data-chain-skill="' + esc(sk.id) + '" data-chain-add="' + add + '"><p class="chain-sub">当前技能 <b>' + esc(sk.name) + '</b> <code>' + esc(sk.id) + '</code> · 单发口径（暴击 / 状态取单发验算当前假设）· 命中 ' + hits + ' 次 · 当前值 <b>' + DL.fmtWan(curTotalAll) + '</b>（' + DL.fmtInt(curTotalAll) + '）</p>' + partsHtml + marg + '</div>';
  }
  function verChainPanel(state) {
    var list = verChainSkills(state), sk = verChainSkill(state);
    var open = !!(App.ui && App.ui.verChainOpen), add = Number(App.ui && App.ui.verChainAdd); if (!isFinite(add) || add < 0) add = 10;
    var tabs = list.map(function (x) { return '<button type="button" class="chain-tab' + (x.id === sk.id ? ' is-on' : '') + '" data-action="ver-chain-skill" data-id="' + esc(x.id) + '" data-fk="ver-chain-' + esc(x.slot) + '" aria-pressed="' + (x.id === sk.id) + '">' + esc(x.name) + '<em>' + esc(x.slotLabel) + '</em></button>'; }).join('');
    return '<div class="chain-panel">' +
      '<div class="chain-tabs" role="group" aria-label="从当前配置选技能">' + (tabs || '<span class="muted">当前配置没有装备技能</span>') + '</div>' +
      '<button type="button" class="btn btn-soft chain-toggle" data-action="ver-chain-toggle" data-fk="ver-chain-toggle" aria-expanded="' + open + '">' + icon('layers') + ' ' + (open ? '收起乘区链' : '展开当前技能乘区链') + '</button>' +
      (open ? '<div class="chain-body" data-chain-open="1"><div class="chain-add"><label for="chain-add">同池增量：全伤 <b>+<span data-chain-add-val>' + add + '</span>%</b></label><input id="chain-add" type="range" min="0" max="100" step="5" value="' + add + '" data-chain-add aria-label="给全伤加算池增加的百分点"><span class="chain-add-hint">拖动看同池边际（加算会被已有池子稀释）</span></div><div data-live="ver-chain-result">' + verChainResult(state) + '</div></div>' : '') +
      '</div>';
  }
  function verifyBody(state) {
    var mech = D.MECHANICS || {}, ver = D.VERSION || {}, zones = mech.zones || { order: [] }, caps = mech.caps || {}, rot = mech.rotation || {}, plev = mech.playerLevel || 70;
    var verCards = '<div class="ver-cards">' +
      '<div class="ver-card"><span>游戏版本</span><strong>' + esc(ver.game || '—') + '</strong><em>' + esc(ver.gameDate || '') + '</em></div>' +
      '<div class="ver-card"><span>引擎补丁</span><strong>' + esc(ver.patch || '—') + '</strong><em>build ' + esc(ver.buildId || '—') + '</em></div>' +
      '<div class="ver-card"><span>数据日期</span><strong>' + esc(ver.dataDate || '—') + '</strong><em>基准等级 ' + esc(plev) + '</em></div>' +
      '<div class="ver-card ver-card-wide"><span>真源</span><strong>' + esc(ver.trueSource || '—') + '</strong><em>' + esc(ver.note || '') + '</em></div></div>';

    /* 口径选择（单发 / 周期，实时看数） + 单跳 vs 周期 隔离 */
    var calHead = '<section class="glass ver-block ver-cal-block"><div class="cmp-sec-head"><h2>' + icon('swap') + ' 单跳 vs 周期：口径选择与隔离</h2><span class="muted">先选口径，再看对应数值；两者不混算</span></div><div data-live="ver-cal-panel">' + verCaliberPanel(state) + '</div>';

    /* 单跳 vs 周期 隔离 */
    var iso = '<div class="ver-iso"><div class="iso-col iso-single"><h3>' + icon('spark') + ' 单跳 / 单发口径 <code>E.singleShot</code></h3><ul class="note-list">' +
      '<li>只算「一次命中」的乘区链：基础 → 技能倍率 → 主属性 → 元素+全伤 → 暴击区 → 条件伤 → 类型伤 → 专属 → 对敌 → 减伤。</li>' +
      '<li>不含 GCD、施法锁、蓝耗、冷却、几何门控与击杀；<code>critHit</code> 由调用方指定 0 / 1。</li>' +
      '<li>不含自动施放循环里产生的增益：<code>addBuff</code> 只在 <code>E.simulate</code> 中发生，单发不跑循环、不施加 buff；要看循环增益去诊断台「单发验算」页底部的清单。</li>' +
      '<li>条件触发（如爆燃）单独返回在 <code>triggers</code> 中，<b>不并入</b>这一发合计；DoT / 光环也不并入。</li>' +
      '<li>用于诊断台「单发验算」页；逐区数值与合计可在该页核对。</li></ul></div>' +
      '<div class="iso-col iso-cycle"><h3>' + icon('activity') + ' 周期口径 <code>E.simulate</code></h3><ul class="note-list">' +
      '<li>在时间轴上按 GCD / 冷却 / 蓝耗 / 施法锁 / 槽序 / 几何门控排布施放与引导跳伤，再按每个事件的乘区累计。</li>' +
      '<li>DPS = 周期总伤 ÷ 模拟时长；每轮伤害（dmgPerCycle）= 一个循环的期望；二者不可互换。</li>' +
      '<li>几何门控未命中的施放记入 <code>noTarget</code>，不耗蓝 / 不进 CD / 不产生事件。</li>' +
      '<li>增益覆盖 <code>buffUptime</code> 与加权均值 <code>buffAvg</code> 同由本口径产生：前者是 Σ该源生效段时长 ÷ 窗口 = 平均同时生效实例数，可 &gt;1（×N）；后者是 Σ(加成值×生效时长) ÷ 窗口，也可 &gt;1。<code>vulnUptimeActual</code> 是模拟实测，仅供对照，不改伤害。</li></ul></div></div>' +
      '<p class="ver-iso-note">' + icon('alert') + ' <b>口径隔离：</b>单发验算的数值是「一次命中」的理论值，不能与周期总伤 / DPS 相加或直接比较；一个技能的单发期望 × 施放次数 ≠ 周期总伤害（还有暴击随机、覆盖、多段、触发、连击等）。</p>';
    var calHtml = calHead + iso + '</section>';

    /* 十区乘区链 */
    var order = zones.order || [];
    var zoneHtml = '<div class="tbl-wrap"><table class="tbl ver-zone-tbl"><thead><tr><th class="num">顺序</th><th>乘区</th><th>在单发链中的口径</th><th>形态</th></tr></thead><tbody>' + order.map(function (z, i) {
      var zm = ZONE_META[z] || { name: z, formula: '', tag: '' };
      return '<tr><td class="num">' + (i + 1) + '</td><td><b>' + esc(zm.name) + '</b><br><code class="code-sm">' + esc(z) + '</code></td><td>' + esc(zm.formula) + '</td><td><span class="badge badge-ghost">' + esc(zm.tag) + '</span></td></tr>';
    }).join('') + '</tbody></table></div>' +
      '<div class="ver-chips"><span>全伤/元素："' + esc(zones.allDamage || 'additive') + '"</span><span>条件伤："' + esc(zones.vs || '—') + '"</span><span>类型伤："' + esc(zones.type || '—') + '"</span><span>对敌："' + esc(zones.taken || '—') + '"</span><span>真源：' + esc(zones.source || '—') + '</span></div>';

    /* 上限 */
    var capHtml = '<div class="cap-grid">' + Object.keys(caps).map(function (k) {
      var cm = CAP_META[k] || [k, ''];
      return '<div class="cap-card"><span>' + esc(cm[0]) + ' <code class="code-sm">' + esc(k) + '</code></span><strong>' + DL.fmtNum(caps[k], 1) + '<em>' + esc(cm[1]) + '</em></strong><div class="bar"><i style="width:' + Math.min(100, caps[k]) + '%"></i></div></div>';
    }).join('') + '</div><p class="card-note">' + icon('info') + ' 上限值只读自 <code>D.MECHANICS.caps</code>；面板输入在超限时按引擎夹取规则生效。冷却缩减上限 ' + DL.fmtNum(caps.cdr, 0) + '%，耗蓝减少上限 ' + DL.fmtNum(caps.costRed, 0) + '%。</p>';

    /* 1.0.5 新机制 */
    var newMech = '<div class="newmech-grid">' +
      '<div class="newmech"><h4>' + icon('target') + ' 几何门控（SKILL_GEOM）</h4><p>只有当 <code>cfg.sim.dist</code> 是数值（<code>sim.active</code>）时，才按指令级几何决定每次施放是否命中 / 命中几个目标；关闭或旧口径（<code>sim.dist = null</code>）不应用判定、不产生 <code>noTarget</code>。默认敌 / 我半径各 0.5 m（场景可改）：</p><ul><li>索敌型（Targeting 0 / 5）：<code>d ≤ 1.1 × (Range + 敌r)</code> 才命中 1 个，否则 <code>noTarget</code>；</li><li>范围型（2）：<code>d ≤ 1.1 × (Range + 敌r)</code> 才施放（否则 <code>noTarget</code>）；施放后命中数由 <code>1.1 × (AoE + 敌r)</code> 决定（0 则 <code>noTarget</code>）；</li><li>自身型（1）：固定 1 个，带 AoERadius 且 Affinity=Enemies 时结算 AoE；</li><li>目标型（3）/ 区域型（4）：<code>d ≤ 1.1 × (Range|AoE + 敌r + 我r)</code> 才命中，范围随体型缩放；</li><li>线形（9）：<code>d ≤ 1.1 × ((Range + 0.5) + 敌r)</code> 才命中；6 / 8 / 10 等不受距离门控；<code>SKILL_GEOM</code> 当前 ' + Object.keys(D.SKILL_GEOM || {}).length + ' 条技能几何；</li><li>需要目标但超出上限 → 本次尝试失败：记 <code>noTarget</code>，<b>不耗蓝、不进 CD/GCD、不产生事件</b>；诊断台给出「需再近 X m」。</li></ul><p class="newmech-src">真源：<code>engine/engine.js:1337–1373 geomTargets()</code> · <code>D.SKILL_GEOM</code> · <code>truth/mechanics.json</code></p></div>' +
      '<div class="newmech"><h4>' + icon('clock') + ' GCD 与施法锁</h4><p><code>D.MECHANICS.rotation</code>：</p><ul><li>GCD = <code>gcdBase × (1 − CDR)</code> = <b>' + DL.fmtNum(rot.gcdBase != null ? rot.gcdBase : 0.75, 2) + 's</b>；作用域 <code>' + esc(rot.gcdScope || '—') + '</code>（含普攻的四槽全部受 GCD 约束）；</li><li>基础普攻间隔 = <code>' + esc(rot.basicInterval || '1/aps') + '</code>；</li><li>施法锁：<code>IsStandingUponCasting</code> 时写入 StandingTime——普攻取 <code>StandingTime / aps</code>，引导技取引导时长，非普攻取 StandingTime；无几何数据才退回旧占位。</li></ul></div>' +
      '<div class="newmech"><h4>' + icon('layers') + ' 槽序与节奏</h4><p>每个模拟步按指令级槽序检查：</p><ul><li>特殊技能：<b>特殊 2 先于 特殊 1</b>（槽 3 → 2）；一帧最多施放一个，施放后 GCD 自然挡住后续槽；</li><li>随后强击（蓝耗 + GCD 限速，无假冷却），再普攻（独立计时器，不被 GCD / 施法锁阻挡）；</li><li>引导技能按 interval 排入跳伤（events.kind = <code>channelTick</code>，状态轴不画）。</li></ul></div>' +
      '<div class="newmech"><h4>' + icon('activity') + ' 诊断字段（只由全量 simulate 产生）</h4><ul><li><code>events</code>：basic / strong / special / buff / channelTick，不含 noTarget 与防御技能；</li><li><code>stateTimeline</code>：cast / buff / buffEnd，按时刻记录；</li><li><code>buffUptime</code>：Σ该源生效段时长 ÷ 窗口 = 平均同时生效实例数，<b>可 &gt;100%</b>（同源重叠施加叠加，×N，不截断）；<code>buffAvg</code>：Σ(加成值×生效时长) ÷ 窗口，平均覆盖加成，同样可 &gt;1；</li><li><code>avgMana</code>：时间平均剩余法力占比；<code>vulnUptimeModel</code> / <code>vulnUptimeActual</code>：假设 vs 实测；</li><li>以上字段 <code>lite</code> 模式不采集，控制贪心 / 边际算力。</li></ul></div>' +
      '</div>';

    /* 几何表 */
    var geom = D.SKILL_GEOM || {}, gkeys = Object.keys(geom);
    var geomRows = gkeys.slice().sort().map(function (id) {
      var g = geom[id], nm = skillNameGlobal(id);
      return '<tr><td>' + esc(nm) + ' <code class="code-sm">' + esc(id) + '</code></td><td class="num">' + esc(g.targeting) + '</td><td class="num">' + DL.fmtNum(g.range || 0, 1) + '</td><td class="num">' + DL.fmtNum(g.aoe || 0, 1) + '</td><td class="num">' + (g.cone ? g.cone + '°' : '—') + '</td><td class="num">' + (g.lineW ? DL.fmtNum(g.lineW, 1) : '—') + '</td><td class="num">' + (g.targetCount != null ? g.targetCount : '—') + '</td><td class="num">' + DL.fmtNum(g.standing || 0, 2) + 's</td><td>' + (g.standingUponCast ? '<span class="badge badge-accent">是</span>' : '<span class="badge badge-muted">否</span>') + '</td></tr>';
    }).join('');
    var geomHtml = '<details class="ver-geom"><summary>展开技能几何表（' + gkeys.length + ' 条，只读自 D.SKILL_GEOM）</summary><div class="tbl-wrap tbl-scroll tbl-tall"><table class="tbl tbl-sm"><thead><tr><th>技能</th><th class="num">targeting</th><th class="num">range</th><th class="num">aoe</th><th class="num">cone</th><th class="num">lineW</th><th class="num">targetCount</th><th class="num">standing</th><th>施放锁</th></tr></thead><tbody>' + geomRows + '</tbody></table></div></details>';

    /* 其他机制 */
    var extra = [];
    if (mech.chi) extra.push(['气劲 chi', '<pre class="json-mini">' + esc(JSON.stringify(mech.chi, null, 2)) + '</pre>']);
    if (mech.dotStack) extra.push(['持续伤害叠层 dotStack', '<pre class="json-mini">' + esc(JSON.stringify(mech.dotStack, null, 2)) + '</pre>']);
    if (mech.status) extra.push(['状态 status', '<pre class="json-mini">' + esc(JSON.stringify(mech.status, null, 2)) + '</pre>']);
    if (mech.spread) extra.push(['伤害浮动 spread', '<pre class="json-mini">' + esc(JSON.stringify(mech.spread, null, 2)) + '</pre>']);
    if (mech.minion) extra.push(['仆从 minion', '<pre class="json-mini">' + esc(JSON.stringify(mech.minion, null, 2)) + '</pre>']);
    if (mech.paragon) extra.push(['巅峰 paragon', '<pre class="json-mini">' + esc(JSON.stringify(mech.paragon, null, 2)) + '</pre>']);
    var extraHtml = '<div class="ver-extra">' + extra.map(function (x) { return '<details class="ver-extra-item"><summary>' + esc(x[0]) + '</summary>' + x[1] + '</details>'; }).join('') + '</div>';

    /* 数据流：真源 → 投影 → 数据层 → 计算层 → 四端 */
    var chainSteps = [
      ['真源', 'truth/mechanics.json', '机制标量唯一可编辑定义（caps / 状态 / 等级 / 周期 / 浮动 / 巅峰 / rotation / zones）'],
      ['投影生成', 'tools/build-mechanics.mjs', '把 truth 投影进 engine/data.js 的 GENERATED:mechanics 块；产物不手改，verify:mechanics --check 守'],
      ['数据层', 'engine/data.js · D.MECHANICS', 'GENERATED:mechanics → MECHANICS 引用 MV.*；语义字段与 D.SKILL_GEOM / D.PATCHES / D.VERSION 同文件'],
      ['计算层', 'engine/engine.js', 'E.simulate / E.singleShot 只从 D.MECHANICS / D.SKILL_GEOM 取数，不解析 01 散文'],
      ['网页端', 'web/ → dist/deskrawl-lab.html', '经 engine 拿数；本页只读 D.* 与 App.res（当前引擎结果）'],
      ['桌面端', 'desktop/ → bridge.mjs', '同一份 engine 随包打进；只经 bridge 调 engine，不实现算法'],
      ['AI skill', 'dist/skill/', 'build-skill 打包 engine + truth + knowledge；包内自洽，不依赖仓库 cwd'],
      ['验收', 'flow verify / flow visual', 'verify:truth · verify:engine · verify:ledger · verify:delivery · verify:hygiene']
    ];
    var chainHtml = '<ol class="ver-chain">' + chainSteps.map(function (s) {
      return '<li><span class="chain-layer">' + esc(s[0]) + '</span><div class="chain-body"><code class="chain-file">' + esc(s[1]) + '</code><p>' + esc(s[2]) + '</p></div></li>';
    }).join('') + '</ol>';

    /* 当前版本关键改动（D.PATCHES 首条，直接展示） */
    var p0 = (D.PATCHES || [])[0] || {};
    var keyChanges = '<div class="ver-keychanges"><h3>' + icon('spark') + ' 当前版本 ' + esc(p0.v || '') + ' 的关键改动 <span class="muted">' + esc(p0.d || '') + '</span></h3><ul class="note-list">' + ((p0.items || []).length ? p0.items.map(function (it) { return '<li>' + esc(it) + '</li>'; }).join('') : '<li>D.PATCHES 首条没有 items。</li>') + '</ul><p class="card-note">' + icon('info') + ' 直接读自 <code>D.PATCHES[0]</code>；下方「数据更新日志」保留完整历史。</p></div>';

    /* 直接提问：只答页面数据与真源可核实的内容 */
    var askHtml = '<section class="ver-ask"><h3>' + icon('search') + ' 直接提问</h3><p class="card-note">回答只引用本页内嵌数据（D.MECHANICS / D.SKILL_GEOM / D.PATCHES / D.VERSION）与当前引擎结果（App.res），每条都附真源出处；不猜测、不编造。</p>' +
      '<div class="ask-presets">' + VER_QA_PRESETS.map(function (q) { return '<button type="button" class="ask-chip" data-action="ver-ask" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('') + '</div>' +
      '<div class="ask-form"><input type="text" class="ask-input" data-ask-input="1" placeholder="例如：为什么有施放没命中？ / buffUptime 为什么超过 100%？" aria-label="向验算台提问" autocomplete="off"><button type="button" class="btn btn-primary btn-sm" data-action="ver-ask-submit" data-fk="ver-ask-submit">' + icon('search') + ' 提问</button></div>' +
      '<div data-live="ver-ask-answer" aria-live="polite">' + verAskAnswer(state, App.ui && App.ui.verAsk || '') + '</div></section>';
    var askChainHtml = '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('swap') + ' 直接提问 ↔ 乘区链展开 <span class="muted">两个入口并排</span></h2><span class="muted">回答附证据等级 / 复算追踪 / 确认步骤；乘区链从当前配置选技能</span></div><div class="ver-pair"><div class="ver-pair-col ver-ask-col">' + askHtml + '</div><div class="ver-pair-col ver-chain-col"><h3>' + icon('layers') + ' 乘区链展开 <span class="muted">当前配置技能 · 逐区数值 · 同池稀释</span></h3><p class="card-note">对当前配置里已装备的技能展开单发乘区链：从基础到减伤逐区给出乘数与累计；再加一个可调的同池全伤增量，实时看加算边际（池子越大越稀释）。</p><div data-live="ver-chain-panel">' + verChainPanel(state) + '</div></div></div></section>';

    /* 更新日志 */
    var patches = D.PATCHES || [];
    var patchHtml = '<div class="ver-patches">' + patches.map(function (p, pi) {
      return '<details class="ver-patch"><summary><b>' + esc(p.v || '') + '</b> <span class="muted">' + esc(p.d || '') + '</span></summary><ul class="note-list">' + (p.items || []).map(function (it) { return '<li>' + esc(it) + '</li>'; }).join('') + '</ul></details>';
    }).join('') + '</div>';

    return '<div class="ver-wrap">' +
      '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('info') + ' 版本与真源</h2><span class="muted">只读自 D.VERSION</span></div>' + verCards + keyChanges + '</section>' +
      calHtml +
      askChainHtml +
      '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('zap') + ' 十区乘区链 <span class="muted">zones.order ' + order.length + ' 项 · 按此顺序连乘</span></h2><span class="muted">只读自 D.MECHANICS.zones</span></div>' + zoneHtml + '<p class="card-note">' + icon('info') + ' 单发验算页的每一段即按此顺序展开，并逐行给出「本乘区 × 上一行累计 = 本行累计」；<code>crit</code> 区在暴击假设下为 0 / 1 二值。条件伤内部加算后再整体相乘（additive-then-multiply）；类型伤独立；对敌乘区相乘。护甲 / 魔抗的常数式见上表。</p></section>' +
      '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('shield') + ' 关键上限 <span class="muted">caps</span></h2><span class="muted">只读自 D.MECHANICS.caps</span></div>' + capHtml + '</section>' +
      '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('spark') + ' 本版新机制 <span class="muted">1.0.5 几何 / GCD / 施法锁 / 槽序 / 诊断字段</span></h2><span class="muted">几何读自 D.SKILL_GEOM · 节奏读自 rotation</span></div>' + newMech + geomHtml + '</section>' +
      '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('layers') + ' 其他机制读数 <span class="muted">D.MECHANICS 其余字段</span></h2><span class="muted">原样展示，便于对照</span></div>' + extraHtml + '</section>' +
      '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('swap') + ' 数据流 <span class="muted">真源 → 投影 → 数据层 → 计算层 → 四端</span></h2><span class="muted">一条数据链，不双写</span></div>' + chainHtml + '</section>' +
      '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('list') + ' 数据更新日志 <span class="muted">D.PATCHES ' + patches.length + ' 条</span></h2><span class="muted">游戏版本变更记录</span></div>' + patchHtml + '</section>' +
      '<p class="ver-foot">' + icon('info') + ' 本页只读数据层常量与当前引擎结果（<code>App.res</code>），不发起计算、不修改任何方案；直接提问只引用 <code>D.MECHANICS</code> / <code>D.SKILL_GEOM</code> / <code>D.VERSION</code> / <code>D.PATCHES</code> 与 <code>App.res</code>，并逐条给出真源出处。若与 01 机制全解不一致，以 truth 与门禁输出为准。</p>' +
      '</div>';
  }
  var viewVerify = (views.verify = {
    id: 'verify', label: '验算台', short: '验算台', icon: 'book', kicker: 'REFERENCE & AUDIT',
    render: function (state) {
      return '<div class="view view-verify" data-view="verify">' +
        pageHead('REFERENCE & AUDIT · 验算台', '验算台', '机制与公式口径：当前版本关键改动、十区乘区链、上限、1.0.5 新机制（几何门控 / GCD 0.75 / 施法锁 / 槽序 / 诊断字段）、单跳 vs 周期的口径选择与隔离、直接提问（附证据等级 / 复算追踪 / 游戏内确认步骤）与乘区链展开（当前技能逐区数值 + 同池加算边际）、数据流。', '<button type="button" class="btn btn-ghost" data-action="goto" data-href="#/diagnose/single" data-fk="ver-go-single">' + icon('spark') + ' 去单发验算核对 →</button>') +
        '<div data-live="ver-body">' + verifyBody(state || App.state) + '</div></div>';
    },
    mounted: function () { },
    patch: function (root, state) {
      var st = state || App.state;
      var box = root && root.querySelector('[data-live="ver-ask-answer"]');
      if (box) box.innerHTML = verAskAnswer(state || App.state, App.ui && App.ui.verAsk || '');
      var cal = root && root.querySelector('[data-live="ver-cal-panel"]'); if (cal) cal.innerHTML = verCaliberPanel(st);
      var ch = root && root.querySelector('[data-live="ver-chain-panel"]'); if (ch) ch.innerHTML = verChainPanel(st);
    },
    actions: {
      'ver-ask': function (el, state) {
        App.ui = App.ui || {};
        App.ui.verAsk = el.getAttribute('data-q') || '';
        var view = document.querySelector('[data-view="verify"]');
        if (!view) return true;
        var box = view.querySelector('[data-live="ver-ask-answer"]'), inp = view.querySelector('[data-ask-input]');
        if (inp) inp.value = App.ui.verAsk;
        if (box) box.innerHTML = verAskAnswer(state || App.state, App.ui.verAsk);
        return true;
      },
      'ver-ask-submit': function (el, state) {
        var view = document.querySelector('[data-view="verify"]');
        if (!view) return true;
        var inp = view.querySelector('[data-ask-input]'), box = view.querySelector('[data-live="ver-ask-answer"]');
        var q = inp ? String(inp.value || '').trim() : '';
        if (!q) { DL.toast('先输入一个问题，或点上方预设问题', 'warn'); if (inp) inp.focus(); return true; }
        App.ui = App.ui || {};
        App.ui.verAsk = q;
        if (box) box.innerHTML = verAskAnswer(state || App.state, q);
        return true;
      },
      'ver-mode': function (el, state) {
        App.ui = App.ui || {};
        App.ui.verMode = el.getAttribute('data-mode') === 'single' ? 'single' : 'cycle';
        var view = document.querySelector('[data-view="verify"]'), box = view && view.querySelector('[data-live="ver-cal-panel"]');
        if (box) box.innerHTML = verCaliberPanel(state || App.state);
        var b = view && view.querySelector('[data-fk="ver-mode-' + App.ui.verMode + '"]'); if (b && b.focus) b.focus();
        return true;
      },
      'ver-chain-toggle': function (el, state) {
        App.ui = App.ui || {};
        App.ui.verChainOpen = !App.ui.verChainOpen;
        var view = document.querySelector('[data-view="verify"]'), box = view && view.querySelector('[data-live="ver-chain-panel"]');
        if (box) box.innerHTML = verChainPanel(state || App.state);
        var b = view && view.querySelector('[data-fk="ver-chain-toggle"]'); if (b && b.focus) b.focus();
        return true;
      },
      'ver-chain-skill': function (el, state) {
        App.ui = App.ui || {};
        App.ui.verChainSkill = el.getAttribute('data-id') || '';
        var view = document.querySelector('[data-view="verify"]'), box = view && view.querySelector('[data-live="ver-chain-panel"]');
        if (box) box.innerHTML = verChainPanel(state || App.state);
        return true;
      }
    }
  });

  views.verifyCalPanel = verCaliberPanel;
  views.verifyCalResult = verCalResult;
  views.verifyChainPanel = verChainPanel;
  views.verifyChainResult = verChainResult;
  views.tabs = ['plan', 'diagnose', 'compare', 'allocate', 'optimize', 'verify'];
  views.order = views.tabs;
})();
