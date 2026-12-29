/* Deskrawl Lab Web 2.0 · views.js
 * 六个平级能力域的渲染与交互：方案中心 / 诊断台 / 取舍台 / 配点台 / 最优台 / 验算台。
 * 纯字符串拼装 + 由 app.js 做事件委托与局部 patch；所有数字只来自 Engine。
 */
(function () {
  'use strict';
  var DL = window.DL, D = window.DESKRAWL_DATA, M = DL.model, ui = DL.ui, App = DL.App;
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
    if (App.err) return ui.errorBox(App.err, '<p class="muted">修正输入后会自动重算；也可以点上方「配置 A」恢复示例方案。</p>');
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
        '<button type="button" class="btn btn-primary" data-action="preset-a" data-fk="preset-a" title="载入视频 2 的 70 级燃爆法师：70 点天赋 + 传奇装备 + 面板 + 场景">' + icon('star') + ' 配置 A · 70 级燃爆法师（视频2）</button>' +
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
  var RARITY_VI = { legendary: '传奇', ancient: '远古传奇', blackMist: '黑雾传奇', divine: '神圣', ancientDivine: '远古神圣' };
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
    var roll = g.roll != null && isFinite(g.roll) ? g.roll : ((gb && gb.roll) || 1);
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
    var elOpts = M.ELEMENT_KEYS.map(function (k) { return '<option value="' + esc(k) + '"' + (k === gen.element ? ' selected' : '') + '>' + esc((M.ELEMENT_LABELS && M.ELEMENT_LABELS[k]) || k) + '</option>'; }).join('');
    var typeOpts = M.TYPE_KEYS.map(function (k) { return '<option value="' + esc(k) + '"' + (k === gen.primaryType ? ' selected' : '') + '>' + esc((M.TYPE_LABELS && M.TYPE_LABELS[k]) || k) + '</option>'; }).join('');
    var rarOpts = M.RARITY_KEYS.map(function (r) { return '<option value="' + esc(r) + '"' + (r === gen.rarity ? ' selected' : '') + '>' + esc(RARITY_VI[r] || r) + '</option>'; }).join('');
    return '<section class="glass build-gen" aria-label="整套装备生成">' +
      '<div class="build-gen-copy"><h3>' + icon('shield') + ' 整套装备生成</h3>' +
      '<p>' + (gb
        ? '12 件装备已就绪。点左侧槽位逐件调整词条、稀有度、装等与传奇身份；重新生成会按口径刷新 12 件，并尽量保留适配的已选传奇。'
        : '一键生成 12 个部位：武器 / 头盔 / 肩甲 / 胸甲 / 手套 / 腰带 / 护腿 / 靴子 / 项链 / 戒指 ① ② / 披风。词条池、数值与合法性全部来自引擎 AffixMath；披风不带词缀。' +
          (!M.panelIsBare || M.panelIsBare(state.gear) ? '' : '<br><b class="warn-text">当前面板是含装备的总面板（如配置 A 实读值）：点生成会先弹确认，把面板重置为裸面板（基础值）再叠加 12 件词条，避免装备属性双算。想保留总面板请点「取消」，用「配置 A · 70 级燃爆法师（视频2）」可随时恢复。</b>')) +
      '</p></div>' +
      '<div class="build-gen-ctl">' +
        '<label class="build-field"><span>元素口径</span><select data-build-gen="element" data-fk="build-gen-element">' + elOpts + '</select></label>' +
        '<label class="build-field"><span>主技能类型</span><select data-build-gen="primaryType" data-fk="build-gen-type">' + typeOpts + '</select></label>' +
        '<label class="build-field"><span>稀有度</span><select data-build-gen="rarity" data-fk="build-gen-rarity">' + rarOpts + '</select></label>' +
        '<label class="build-field build-field-num"><span>装等</span><input type="number" min="1" max="2000" step="1" value="' + esc(gen.ilvl) + '" data-build-gen="ilvl" data-fk="build-gen-ilvl" aria-label="生成装等"></label>' +
        '<label class="build-field build-field-num"><span>掷骰系数</span><input type="number" min="0.1" max="5" step="0.05" value="' + esc(gen.roll) + '" data-build-gen="roll" data-fk="build-gen-roll" aria-label="生成掷骰系数"></label>' +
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
      '<span class="build-slot-top"><strong>' + esc(def.name || item.key) + '</strong><span class="build-rar rar-' + esc(item.rarity) + '">' + esc(RARITY_VI[item.rarity] || item.rarity) + '</span></span>' +
      '<span class="build-slot-mid">装等 ' + esc(item.ilvl != null ? item.ilvl : '—') + ' · 主 ' + ((item.main || []).length) + ' / 副 ' + ((item.secondary || []).length) + (item.none ? ' · 未穿戴' : '') + '</span>' +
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
    var roll = item.roll != null ? item.roll : (gb && gb.roll) || 1;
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
    var cap = kind === 'main' ? M.MIN_AFFIX : M.MAX_SECONDARY;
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
    var isDivine = item.rarity === 'divine' || item.rarity === 'ancientDivine';
    var ilvl = item.ilvl != null ? item.ilvl : (gb && gb.ilvl) || 700;
    var roll = item.roll != null ? item.roll : (gb && gb.roll) || 1;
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
        '<label class="build-field build-field-num"><span>掷骰系数</span><input type="number" min="0.1" max="5" step="0.05" value="' + esc(roll) + '" data-build-field="roll" data-key="' + esc(item.key) + '" data-fk="build-roll-' + esc(item.key) + '"></label>' +
        '<label class="build-field build-field-wide"><span>传奇身份' + (item.slot === 11 ? '（披风不承载传奇）' : isDivine ? '（神圣固定词条不承载随机传奇）' : '') + '</span><select data-build-leg="1" data-key="' + esc(item.key) + '" data-fk="build-leg-' + esc(item.key) + '"' + (item.slot === 11 || isDivine ? ' disabled' : '') + '>' + legOpts + '</select></label>' +
      '</div>' + msg + baseHtml + affixes + '</div>';
  }
  function gemsSection(state) {
    var G = (typeof D !== 'undefined' && D.GEMS) || {};
    var caps = G.SLOT_CAP || {}, types = G.SLOT_TYPE || {}, fams = G.FAMILIES || {}, grades = G.GRADES || [];
    var eq = M.EQ_DEFS.filter(function (d) { return (caps[d.slot] || 0) > 0; });
    var gb = state.gearBuild;
    function famOpts(sel) {
      return '<option value="">— 空孔 —</option>' + Object.keys(fams).map(function (k) { return '<option value="' + esc(k) + '"' + (k === sel ? ' selected' : '') + '>' + esc(fams[k].name || k) + '</option>'; }).join('');
    }
    function lvOpts(sel) {
      return grades.map(function (g, i) { var lv = g.lv || (i + 1); return '<option value="' + lv + '"' + (lv === sel ? ' selected' : '') + '>' + esc(M.gemGradeLabel(lv)) + ' · ' + esc(g.prefix || '') + '</option>'; }).join('');
    }
    var rows = eq.map(function (d) {
      var it = M.gearItem(state, d.key);
      var cap = caps[d.slot] || 0, type = types[d.slot] || '';
      var gems = (state.gems && state.gems[String(d.slot)]) || [];
      var socks = '';
      for (var i = 0; i < cap; i++) {
        var gm = gems[i] || null;
        var fam = gm ? gm.fam : '', lv = gm ? gm.lv : 1;
        var eff = gm ? M.gemEffectText(d.slot, gm.fam, gm.lv) : '';
        socks += '<div class="gem-sock" data-gem-slot="' + esc(d.slot) + '" data-gem-idx="' + i + '">' +
          '<span class="gem-dot" style="background:' + esc((fams[fam] && fams[fam].color) || 'transparent') + '"></span>' +
          '<select data-gem-fam="1" data-fk="gem-fam-' + esc(d.slot) + '-' + i + '" aria-label="' + esc(d.name + ' 第 ' + (i + 1) + ' 孔宝石') + '">' + famOpts(fam) + '</select>' +
          '<select class="gem-lv" data-gem-lv="1" data-fk="gem-lv-' + esc(d.slot) + '-' + i + '" aria-label="宝石等级"' + (gm ? '' : ' disabled') + '>' + lvOpts(lv) + '</select>' +
          '<span class="gem-eff">' + esc(eff || (i === 0 ? '空孔' : '')) + '</span>' +
          '</div>';
      }
      return '<div class="gem-item' + (it && it.none ? ' is-none' : '') + '">' +
        '<div class="gem-item-name"><strong>' + esc(d.name) + '</strong><span>' + esc(type === 'weapon' ? '武器孔' : type === 'armor' ? '护甲孔' : '饰品孔') + ' · ' + cap + ' 孔' + (it && it.none ? ' · 未穿戴（宝石不计）' : '') + '</span></div>' +
        '<div class="gem-socks">' + socks + '</div></div>';
    }).join('');
    return '<section class="glass build-sub" id="sec-build-gems" aria-label="宝石镶嵌">' +
      '<div class="build-sub-head"><div><h3>' + icon('droplet') + ' 宝石镶嵌</h3><p>孔数与每孔上限来自宝石数据：武器 3 孔（元素伤害）、头盔 / 胸甲 / 护腿 2 孔、肩甲 / 手套 1 孔、项链 / 戒指 1 孔（饰品为对应元素减伤）。空孔不生效；宝石等级 1–' + grades.length + ' 决定数值。</p></div></div>' +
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
    var typeOrder = ['set', 'grand', 'gold', 'blue'];
    var groups = {};
    runes.forEach(function (r) { (groups[r.type] = groups[r.type] || []).push(r); });
    var typeLabel = { set: '套装符文', grand: '宏伟符文', gold: '金色符文', blue: '蓝色符文' };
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
    var rarKeys = Object.keys(rarDef);
    if (!rarKeys.length) rarKeys = ['rare', 'legendary', 'ancient'];
    var rarOpts = rarKeys.map(function (r) { return '<option value="' + esc(r) + '"' + (r === mg.rarity ? ' selected' : '') + '>' + esc((rarDef[r] && rarDef[r].name) || r) + '</option>'; }).join('');
    var info = M.minionGearInfo(mg.rarity);
    var arr = mg.affixes || [];
    var rows = arr.map(function (st, i) {
      var used = arr;
      var opts = '<option value="">— 移除该词条 —</option>' + pool.map(function (x) { if (x !== st && used.indexOf(x) >= 0) return ''; return '<option value="' + esc(x) + '"' + (x === st ? ' selected' : '') + '>' + esc(M.gearAffixName(x)) + '</option>'; }).join('');
      var val = M.gearValue(st, mg.rarity, mg.ilvl, mg.roll);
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
        '<label class="build-field build-field-num"><span>掷骰系数</span><input type="number" min="0.1" max="5" step="0.05" value="' + esc(mg.roll != null ? mg.roll : 1) + '" data-minion-field="gear-roll" data-fk="minion-gear-roll"></label>' +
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
  function diagTopInner(state) {
    var res = App.res, r = res && res.r;
    if (!r) return '<div class="glass diag-top">' + noResult(state) + '</div>';
    var noT = Object.keys(r.noTarget || {}).reduce(function (n, k) { return n + (r.noTarget[k] || 0); }, 0);
    return '<div class="glass diag-top"><div class="diag-top-main">' +
      '<div class="diag-top-item"><span>当前 DPS · 周期口径</span><strong>' + DL.fmtWan(r.dps) + '</strong><em>' + DL.fmtInt(Math.round(r.dps)) + ' / s</em></div>' +
      '<div class="diag-top-item"><span>周期总伤</span><strong>' + DL.fmtWan(r.total) + '</strong><em>' + DL.fmtInt(r.total) + '</em></div>' +
      '<div class="diag-top-item"><span>技能施放 / 未命中</span><strong>' + DL.fmtInt(totalCastsOf(r)) + ' <i>/ ' + DL.fmtInt(noT) + '</i></strong><em>总施放 / 几何门控未命中</em></div>' +
      '<div class="diag-top-item"><span>模拟窗口</span><strong>' + state.scenario.duration + 's</strong><em>' + DL.fmtDist(state.scenario.dist) + ' · ' + state.scenario.enemyCount + ' 敌 · ' + DL.fmtInt(state.scenario.enemyHp) + ' HP</em></div>' +
      '</div>' + resultFoot(res) + '</div>';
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
      return { id: id, name: sk ? sk.name : friendly(state, id), ele: sk ? sk.ele : '', kind: sk ? sk.type : '', dmg: b.dmg || 0, casts: b.casts || 0, hits: b.hits || 0, crit: b.crit || 0, color: cmap[id] };
    });
    rows.sort(function (a, b) { return b.dmg - a.dmg; });
    rows.forEach(function (row, i) { row.idx = i + 1; });
    return rows;
  }
  function dpsChart(r) {
    var tl = r.timeline || [];
    if (!tl.length) return ui.empty({ icon: 'activity', title: '模拟窗口太短', desc: '把场景时长调大（≥ 5 秒）后这里会出现逐秒伤害曲线。' });
    var max = 0, sum = 0;
    tl.forEach(function (v) { if (v > max) max = v; sum += v; });
    if (max <= 0) return ui.empty({ icon: 'alert', title: '窗口内没有任何伤害', desc: '技能全部未命中或未装备可造成伤害的技能：检查技能槽、距离（远距会因几何门控未命中）与场景。' });
    var avg = sum / tl.length;
    var bars = tl.map(function (v, i) {
      var h = Math.max(0.8, Math.min(100, v / max * 100));
      return '<span class="dbar' + (v <= 0 ? ' is-zero' : '') + '" style="height:' + h.toFixed(1) + '%" title="' + (i) + '–' + (i + 1) + 's：' + DL.fmtWan(v) + '（' + DL.fmtInt(v) + '）"></span>';
    }).join('');
    var avgPos = Math.min(100, Math.max(0, avg / max * 100));
    var rowsHtml = tl.map(function (v, i) { return '<tr><td>' + i + '–' + (i + 1) + 's</td><td class="num">' + DL.fmtInt(v) + '</td><td class="num">' + pctStr(v, max) + '</td></tr>'; }).join('');
    return '<div class="dchart-wrap">' +
      '<div class="dchart" role="img" aria-label="每秒伤害柱状图：' + tl.length + ' 个 1 秒区间，峰值 ' + DL.fmtInt(max) + '，均值 ' + DL.fmtInt(avg) + '">' +
        '<div class="dchart-grid"><span style="bottom:100%">' + DL.fmtWan(max) + '</span><span style="bottom:' + avgPos.toFixed(1) + '%">均值 ' + DL.fmtWan(avg) + '</span></div>' +
        '<div class="dchart-avg" style="bottom:' + avgPos.toFixed(1) + '%" aria-hidden="true"></div>' +
        '<div class="dchart-bars">' + bars + '</div>' +
      '</div>' +
      '<div class="dchart-x"><span>0s</span><span>' + Math.round(tl.length / 2) + 's</span><span>' + tl.length + 's</span></div>' +
      '<p class="chart-note">' + icon('info') + ' 每个柱为 1 秒区间的期望伤害；虚线为该区间均值（' + DL.fmtWan(avg) + '），不等于右上角周期 DPS 的「总伤 ÷ 秒数」口径（' + DL.fmtWan(r.dps) + '）。</p>' +
      '<details class="chart-table"><summary>查看逐秒数据表（' + tl.length + ' 行）</summary><div class="tbl-wrap"><table class="tbl"><thead><tr><th>区间</th><th class="num">期望伤害</th><th class="num">占峰值</th></tr></thead><tbody>' + rowsHtml + '</tbody></table></div></details>' +
      '</div>';
  }
  function buffLabel(state, src) { return friendly(state, src); }
  function buffOverview(r, state) {
    var bu = r.buffUptime || {}, ba = r.buffAvg || {};
    var ukeys = Object.keys(bu), akeys = Object.keys(ba);
    var uptimeHtml;
    if (!ukeys.length) uptimeHtml = ui.empty({ icon: 'layers', title: '未追踪到增益覆盖', desc: '当前构筑在模拟窗口内没有产生带有持续时间的增益（buffUptime 为空）。' });
    else uptimeHtml = '<div class="uptime-list">' + ukeys.map(function (k) {
      var v = Math.max(0, Math.min(1, Number(bu[k]) || 0)), col = colorAt(ukeys.indexOf(k) + 1);
      return '<div class="uptime-row"><div class="uptime-head"><span class="uptime-name"><i class="dot" style="background:' + col + '"></i>' + esc(buffLabel(state, k)) + ' <code class="code-sm">' + esc(k) + '</code></span><strong class="num">' + DL.fmtPct(v * 100, 1) + '</strong></div>' +
        '<div class="bar"><i style="width:' + (v * 100).toFixed(1) + '%;background:' + col + '"></i></div></div>';
    }).join('') + '</div>';
    var avgHtml;
    if (!akeys.length) avgHtml = '<p class="muted">没有按覆盖时长加权的增益（buffAvg 为空）。</p>';
    else avgHtml = '<div class="avgchips">' + akeys.map(function (k) {
      var v = Number(ba[k]) || 0;
      return '<span class="avgchip"><em>' + esc(AVG_LABELS[k] || ('buffAvg.' + k)) + '</em><strong class="num">+' + DL.fmtNum(v, 2) + '</strong></span>';
    }).join('') + '</div>';
    return '<div class="dash-grid">' +
      '<div class="uptime-block"><h3 class="card-h">' + icon('layers') + ' 增益覆盖（buffUptime）</h3>' + uptimeHtml +
        '<p class="card-note">按「实际处于增益状态的时间 ÷ 模拟窗口」计算；可对照「状态轴」查看每次施加区间。</p></div>' +
      '<div class="uptime-block"><h3 class="card-h">' + icon('chart') + ' 平均覆盖加成（buffAvg）</h3>' + avgHtml +
        '<p class="card-note">即「按覆盖时长加权的平均加成」，不是把峰值加成直接叠满；百分比数值与面板同单位。</p></div>' +
      '</div>';
  }
  function resourcesCard(r, state) {
    var vulnModel = Number(r.vulnUptimeModel) || 0, vulnActual = Number(r.vulnUptimeActual) || 0;
    var noT = Object.keys(r.noTarget || {}).reduce(function (n, k) { return n + (r.noTarget[k] || 0); }, 0);
    var noTxt = noT ? Object.keys(r.noTarget || {}).map(function (k) { return friendly(state, k) + ' ' + r.noTarget[k] + ' 次'; }).join(' · ') : '全部施放命中（无几何门控损失）';
    return '<div class="dash-grid dash-grid-2">' +
      '<div class="res-block"><h3 class="card-h">' + icon('droplet') + ' 法力与目标</h3><dl class="kv-list">' +
        '<div><dt>平均剩余法力</dt><dd><strong>' + DL.fmtPct((r.avgMana || 0) * 100, 1) + '</strong><em>时间平均占法力上限比例</em></dd></div>' +
        '<div><dt>蓝耗 / 回蓝</dt><dd><strong>' + DL.fmtInt(r.manaSpent) + ' <i>/</i> ' + DL.fmtInt(r.manaGained) + '</strong><em>窗口内累计（模拟值）</em></dd></div>' +
        '<div><dt>击杀时间</dt><dd><strong>' + (r.killTime != null ? DL.fmtSec(r.killTime) : '未击杀') + '</strong><em>' + (r.kills ? '击杀 ' + r.kills + ' 个' : '当前敌方 HP ' + DL.fmtInt(r.targetMax || state.scenario.enemyHp) + ' 未被击穿') + '</em></dd></div>' +
        '<div><dt>易伤覆盖</dt><dd><strong>模型 ' + DL.fmtPct(vulnModel * 100, 1) + ' <i>/</i> 实测 ' + DL.fmtPct(vulnActual * 100, 1) + '</strong><em>模型 = 场景输入假设；实测 = 模拟中实际施加的覆盖</em></dd></div>' +
        '<div><dt>未命中施放（noTarget）</dt><dd><strong class="' + (noT ? 'warn-text' : '') + '">' + DL.fmtInt(noT) + ' 次</strong><em>' + esc(noTxt) + '</em></dd></div>' +
        '<div><dt>敌方基础暴击减伤</dt><dd><strong>' + DL.fmtPct((r.critDR || 0) * 100, 1) + '</strong><em>场景输入 critDR；进暴击区 1 + 暴伤 × (1 − critDR)</em></dd></div>' +
      '</dl></div>' +
      '<div class="res-block"><h3 class="card-h">' + icon('info') + ' 口径说明</h3><ul class="note-list">' +
        '<li><b>周期口径 DPS</b> = 周期总伤 ÷ 模拟时长；每轮伤害 = 一个技能循环的期望伤害，两者不可直接混用。</li>' +
        '<li><b>易伤模型 / 实测</b>：模型进「对敌乘区」的目标受伤增加；实测是本次模拟里由技能 / 天赋实际施加的覆盖时长占比。s_nova 等技能在几何门控下全部未命中时，模型仍按场景输入计，实测会掉到 0。</li>' +
        '<li><b>未命中</b>来自 1.0.5 几何门控（dist / 体型），未命中的施放列入 noTarget 且不产生伤害与事件；本次模拟距离 <b>' + esc(DL.fmtDist(state.scenario.dist)) + '</b>。</li>' +
        (noT ? '<li class="warn-text">距离变大导致 ' + DL.fmtInt(noT) + ' 次施放未命中；把「距离」拉回 0m 可看到对照。</li>' : '') +
      '</ul></div></div>';
  }

  function overviewInner(state) {
    var res = App.res, r = res && res.r;
    if (!r) return noResult(state);
    var rows = breakdownRows(state, r), total = r.total || 0;
    var dmgRows = rows.filter(function (x) { return x.dmg > 0; });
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
        return '<div class="comp-row" data-skill="' + esc(row.id) + '">' +
          '<div class="comp-row-head"><span class="comp-name"><i class="dot" style="background:' + row.color + '"></i><strong>' + esc(row.name) + '</strong>' + (row.ele ? ui.eleBadge(row.ele) : '') + '<code class="code-sm">' + esc(row.id) + '</code></span>' +
          '<span class="comp-nums"><strong>' + DL.fmtWan(row.dmg) + '</strong><em>' + DL.fmtInt(row.dmg) + '</em><span class="share">' + DL.fmtPct(share, 1) + '</span></span></div>' +
          '<div class="bar bar-lg"><i style="width:' + share.toFixed(2) + '%;background:' + row.color + '"></i></div>' +
          '<div class="comp-row-foot"><span>' + icon('cast') + ' 施放 <b>' + row.casts + '</b> 次 · 命中 <b>' + row.hits + '</b> · 暴击 <b>' + row.crit + '</b>' + (row.idx === 1 && share > 0 ? ' · 主力输出' : '') + '</span>' +
            (row.dmg === 0 ? '<span class="zero-note">' + (row.casts === 0 ? '未施放（可能被条件/循环跳过）' : '施放 ' + row.casts + ' 次但窗口内未造成伤害') + '</span>' : '<span class="comp-share">占比 ' + DL.fmtPct(share, 1) + '</span>') + '</div>' +
          '</div>';
      }).join('') + '</div></div>';

    return '<div class="dash-grid dash-main">' +
        '<section class="dash-card dash-comp" aria-label="伤害构成"><h3 class="card-h">' + icon('chart') + ' 伤害构成 <span class="card-h-sub">按技能归因 · 周期总伤 ' + DL.fmtWan(total) + '</span></h3>' + compHtml + '</section>' +
        '<section class="dash-card dash-chart" aria-label="每秒伤害曲线"><h3 class="card-h">' + icon('activity') + ' 每秒伤害曲线 <span class="card-h-sub">逐秒期望伤害 · 均值 ' + DL.fmtWan((r.timeline || []).reduce(function (a, b) { return a + b; }, 0) / Math.max(1, (r.timeline || []).length)) + '</span></h3>' + dpsChart(r) + '</section>' +
      '</div>' +
      '<section class="dash-card dash-buff" aria-label="增益覆盖"><h3 class="card-h">' + icon('layers') + ' 增益覆盖 <span class="card-h-sub">buffUptime 覆盖率 · buffAvg 平均覆盖加成</span></h3>' + buffOverview(r, state) + '</section>' +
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
    var noT = Object.keys(r.noTarget || {}).reduce(function (n, k) { return n + (r.noTarget[k] || 0); }, 0);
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
    var kindRows = lanesDef.map(function (d) { var l = groups[d.key] || []; if (!l.length) return ''; var ts = l.map(function (e) { return e.t; }); return '<tr><td>' + esc(d.label) + '</td><td class="num">' + l.length + '</td><td class="num">' + Math.min.apply(null, ts).toFixed(2) + 's</td><td class="num">' + Math.max.apply(null, ts).toFixed(2) + 's</td></tr>'; }).join('');
    var listRows = events.slice().sort(function (a, b) { return a.t - b.t; }).map(function (ev) { return '<tr><td class="num">' + ev.t.toFixed(2) + 's</td><td>' + esc(kindLabel(ev.kind)) + '</td><td>' + esc(friendly(state, ev.id)) + ' <code class="code-sm">' + esc(ev.id) + '</code></td><td class="num">' + (ev.targets || 0) + '</td></tr>'; }).join('');
    return '<div class="dash-grid dash-tl">' +
      '<section class="dash-card tl-card" aria-label="技能施放时刻轴"><h3 class="card-h">' + icon('activity') + ' 施放时刻轴 <span class="card-h-sub">events 共 ' + events.length + ' 条 · 窗口 ' + duration + 's · 每次施放一个刻度</span></h3>' +
        '<div class="tl-legend">' + Object.keys(cmap).map(function (id) { return '<span class="tl-lg"><i class="dot" style="background:' + cmap[id] + '"></i>' + esc(friendly(state, id)) + '</span>'; }).join('') + '<span class="tl-lg"><i class="dot" style="background:#93A87A"></i>增益施放</span></div>' +
        detailHtml +
        '<div class="tl-body">' + lanesHtml + '</div>' +
        '<div class="tl-axis"><div class="tl-axis-spacer"></div><div class="tl-axis-track">' + ticks.join('') + '</div></div>' +
        (noT ? '<div class="tl-notarget">' + icon('target') + ' 另有 <b>' + noT + '</b> 次施放因几何门控未命中（不产生事件，未画在轴上）：' + esc(Object.keys(r.noTarget).map(function (k) { return friendly(state, k) + ' ' + r.noTarget[k] + ' 次'; }).join(' · ')) + '。 <button type="button" class="linkbtn" data-action="goto" data-href="#/diagnose/overview">回总览看距离解释 →</button></div>' : '') +
        '<p class="card-note">' + icon('info') + ' 横轴 0–' + duration + 's 线性等距。刻度颜色按技能区分，与总览构成同色；「增益 / 触发施放」单列，不与伤害技能混算；「引导跳伤」仅当技能产生持续引导时出现。</p>' +
      '</section>' +
      '<aside class="tl-side">' +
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
    var open = {}, segs = [], apps = {};
    stl.forEach(function (ev) {
      if (ev.kind === 'buff') {
        var src = ev.src || 'buff';
        if (open[src] != null) { segs.push({ src: src, t0: open[src].t, t1: ev.t, mods: open[src].mods, open: false }); }
        open[src] = { t: ev.t, mods: ev.mods || null, until: ev.until };
        apps[src] = (apps[src] || 0) + 1;
      } else if (ev.kind === 'buffEnd') {
        var s = ev.src || 'buff';
        if (open[s] != null) { segs.push({ src: s, t0: open[s].t, t1: ev.t, mods: open[s].mods, open: false }); delete open[s]; }
      }
    });
    Object.keys(open).forEach(function (s) { segs.push({ src: s, t0: open[s].t, t1: Math.max(open[s].t, Math.min(duration, open[s].until != null ? open[s].until : duration)), mods: open[s].mods, open: true }); });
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
      var list = segs.filter(function (sg) { return sg.src === src; });
      var covered = 0;
      var bars = list.map(function (sg) {
        var a = Math.max(0, Math.min(duration, sg.t0)), b = Math.max(a, Math.min(duration, sg.t1)), w = b - a;
        covered += w;
        var col = si === 0 ? '#5FE3F5' : si === 1 ? '#D6E7B4' : colorAt(si + 2);
        return '<span class="g-seg' + (sg.open ? ' is-open' : '') + '" style="left:' + (a / duration * 100).toFixed(3) + '%;width:' + Math.max(0.6, w / duration * 100).toFixed(3) + '%;background:' + col + '" title="' + esc(friendly(state, src) + '：' + a.toFixed(2) + 's → ' + b.toFixed(2) + 's（' + w.toFixed(2) + 's）') + '"><em>' + DL.fmtNum(w, 2) + 's</em></span>';
      }).join('');
      var uptime = Math.max(0, Math.min(1, covered / duration));
      var mods = '';
      var first = list[0];
      if (first && first.mods) { mods = Object.keys(first.mods).map(function (k) { return (AVG_LABELS[k] || k).replace('平均', '').replace('加成', '') + ' +' + first.mods[k]; }).join(' · '); }
      return '<div class="g-lane g-lane-buff" data-src="' + esc(src) + '"><div class="g-lane-head"><strong><i class="dot" style="background:' + (si === 0 ? '#5FE3F5' : si === 1 ? '#D6E7B4' : colorAt(si + 2)) + '"></i>' + esc(friendly(state, src)) + '</strong><span class="g-lane-meta">' + esc(src) + ' · ' + apps[src] + ' 次施加 · <b>' + DL.fmtPct(uptime * 100, 1) + '</b> 覆盖' + (mods ? ' · ' + esc(mods) : '') + '</span></div><div class="g-track" role="img" aria-label="' + esc(friendly(state, src) + '增益区间，覆盖 ' + DL.fmtPct(uptime * 100, 1)) + '">' + bars + '</div></div>';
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
        '<div class="gantt">' + '<div class="gantt-section-title">' + icon('cast') + ' 施放时刻（cast）</div>' + castLanes + '<div class="gantt-section-title">' + icon('layers') + ' 增益区间（buff → buffEnd，区间长度 = 覆盖时长）</div>' + (ganttLanes || '<p class="muted">窗口内没有增益区间。</p>') +
        '<div class="g-axis"><div class="g-axis-spacer"></div><div class="g-axis-track">' + ticks.join('') + '</div></div></div>' +
        '<div class="pm-row">' + params.join('') + '</div>' +
        '<p class="card-note">' + icon('info') + ' 区间由引擎 stateTimeline 的 buff 施加时刻与 buffEnd / until 还原，多个来源各占一行；同一来源重复施加会切成多段。条内数字为该段持续秒数。状态轴仅展示引擎返回值，不重新计算 DPS；法术施放（cast）用细刻度标出，点击请看技能轴。</p>' +
      '</section>' +
      '<aside class="st-side"><section class="dash-card"><h3 class="card-h">' + icon('chart') + ' 来源覆盖汇总</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>来源</th><th class="num">次施加</th><th class="num">计时覆盖</th><th class="num">buffUptime</th></tr></thead><tbody>' +
        srcs.map(function (src) {
          var covered = segs.filter(function (sg) { return sg.src === src; }).reduce(function (n, sg) { return n + Math.max(0, Math.min(duration, sg.t1) - Math.max(0, sg.t0)); }, 0);
          var bu = (r.buffUptime && r.buffUptime[src] != null) ? r.buffUptime[src] : null;
          return '<tr><td>' + esc(friendly(state, src)) + ' <code class="code-sm">' + esc(src) + '</code></td><td class="num">' + apps[src] + '</td><td class="num">' + DL.fmtPct(covered / duration * 100, 1) + '</td><td class="num">' + (bu != null ? DL.fmtPct(bu * 100, 1) : '—') + '</td></tr>';
        }).join('') + '</tbody></table></div><p class="card-note">「计时覆盖」由区间长度求和；「buffUptime」来自引擎独立字段，二者应一致，可用于核对。</p></section>' +
        '<section class="dash-card"><h3 class="card-h">' + icon('list') + ' stateTimeline 明细 <span class="card-h-sub">' + stl.length + ' 条</span></h3><div class="tbl-wrap tbl-scroll"><table class="tbl tbl-sm"><thead><tr><th class="num">t</th><th>kind</th><th>对象</th><th>原始字段</th></tr></thead><tbody>' + detailRows + '</tbody></table></div></section></aside></div>';
  }
  function appsTotal(apps) { return Object.keys(apps).reduce(function (n, k) { return n + apps[k]; }, 0); }

  /* ---- 单发验算 ---- */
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
    var headBlock, chainBlock = '', costBlock = '', partBlock = '', extraBlock = '';
    if (ss && !sg.err) {
      var hz = ss.hz || { total: 0, perHit: 0, hits: 0, parts: [], zones: [] };
      var other = null;
      try {
        var cfg = M.buildCfg(state);
        other = E.singleShot(cfg, sg.skillId, { critHit: sg.critHit ? 0 : 1, states: DL.clone(sg.states), triggers: DL.clone(sg.triggers || {}) });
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
        '<p class="single-hero-note">「暴击」只决定暴击区是否乘 <b>1 + 暴伤 × (1 − 场景 critDR)</b>；不改变暴击率，也不代表必定发生。</p></div></div>';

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
    return '<div class="single-wrap">' +
      '<div class="dash-grid single-grid">' +
        '<section class="dash-card single-ctl"><h3 class="card-h">' + icon('spark') + ' 验算条件 <span class="card-h-sub">单发独立于循环；不影响方案与自动保存</span></h3>' +
          '<div class="single-row"><label class="single-label" for="ss-skill">技能</label><select id="ss-skill" data-single-skill data-fk="ss-skill">' + skillOpts + '</select></div>' +
          '<div class="single-row"><label class="single-label" for="ss-cast">第几次施放 castIndex</label><input id="ss-cast" class="num" type="number" inputmode="numeric" min="0" max="999" step="1" value="' + (sg.castIndex || 0) + '" data-single-cast data-fk="ss-cast"><span class="single-hint">0 = 默认；部分技能按施放次序变化</span></div>' +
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
    if (!target) return u.errorBox('基准 A 不可用：请先点「把当前设为基准 A」。');
    var html = '';
    if (kind === 'legend') {
      var list = M.legendariesFor(target.cls);
      html = '<div class="cmp-pick-head"><strong>选一件传奇' + (tm === 'a' ? '加到基准 A' : '加到当前 B') + '</strong><span class="muted">点已装备的传奇可卸下 · 共 ' + list.length + ' 件可选 · 高亮 = 当前已装备</span></div>' +
        '<div class="cmp-pick-grid cmp-leg-grid">' + list.map(function (l) {
          var on = target.legendaries.indexOf(l.id) >= 0, cm = M.confMeta(l.conf);
          return '<button type="button" class="cmp-leg' + (on ? ' is-on' : '') + '" data-action="cmp-legend" data-id="' + esc(l.id) + '" data-fk="cml-' + esc(l.id) + '" aria-pressed="' + on + '" title="' + esc(l.text || '') + '"><span class="cmp-leg-name">' + (on ? icon('check') : '') + esc(l.name) + '</span><em>' + esc(l.slot) + ' · ' + cm.label + '</em></button>';
        }).join('') + '</div>';
    } else if (kind === 'talent') {
      var st = M.talentStatus(target), specs = App.marginalSpecs(target), removes = [];
      st.rows.forEach(function (r) { r.items.forEach(function (it) { if (it.rank > 0) removes.push({ id: it.tal.id, name: it.tal.name, rank: it.rank, at: r.at }); }); });
      html = '<div class="cmp-pick-head"><strong>对' + (tm === 'a' ? '基准 A' : '当前 B') + '改一个天赋</strong><span class="muted">当前 ' + st.total + '/' + st.cap + ' 点 · 加/切换来自实时校验；负收益也会如实显示 ΔDPS</span></div>';
      if (specs.length) html += '<div class="cmp-pick-sub">加点 / 专精切换（' + specs.length + ' 个候选）</div><div class="cmp-talent-grid">' + specs.map(function (sp) {
        var label = (sp.type === 'switch' ? '切换 → ' : '+1 ') + sp.name, sub = sp.type === 'switch' ? '替换「' + sp.fromName + '」' : '第 ' + sp.nextRank + ' 点 · 门槛行 ' + sp.rowAt;
        return '<button type="button" class="cmp-tal" data-action="cmp-talent" data-id="' + esc(sp.id) + '" data-fk="cmt-' + esc(sp.id) + '" title="' + esc(label + '：' + sub) + '"><span>' + esc(label) + '</span><em>' + esc(sub) + '</em></button>';
      }).join('') + '</div>';
      else html += '<div class="cmp-pick-empty">当前没有可加 / 可切换的天赋候选（已满 70 点或候选行未解锁）。可在下方先移除一点，或去配点台查看全部节点。</div>';
      if (removes.length) html += '<div class="cmp-pick-sub">移除 1 点（' + removes.length + ' 个已点节点）</div><div class="cmp-chiprow">' + removes.map(function (rm) {
        return '<button type="button" class="cmp-tal cmp-tal-rm" data-action="cmp-talent-remove" data-id="' + esc(rm.id) + '" data-fk="cmtr-' + esc(rm.id) + '" title="移除 1 点（当前 ' + rm.rank + ' 点）">− ' + esc(rm.name) + ' <em>' + rm.rank + '→' + (rm.rank - 1) + '</em></button>';
      }).join('') + '</div>';
    } else if (kind === 'skill') {
      html = '<div class="cmp-pick-head"><strong>对' + (tm === 'a' ? '基准 A' : '当前 B') + '换一个技能</strong><span class="muted">空槽也可选（空槽 = 不施放）</span></div><div class="cmp-skill-grid">' + M.SLOT_META.map(function (m) {
        var curId = target.skills[m.key] || '', pool = cmpSkillPool(target, m.key);
        var opts = '<option value="">— 空槽 —</option>' + pool.map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === curId ? ' selected' : '') + '>' + esc(s.name) + ' · ' + (s.pct != null ? s.pct + '%' : '功能') + '</option>'; }).join('');
        return '<label class="cmp-skill-row"><span>' + esc(m.label) + '</span><select data-cmp="skill:' + esc(m.key) + '" data-fk="cms-' + esc(m.key) + '">' + opts + '</select></label>';
      }).join('') + '</div>';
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
    var delta = (aDps != null && bDps != null) ? bDps - aDps : null;
    var pct = (delta != null && aDps > 0) ? delta / aDps * 100 : null;
    var dCls = delta == null ? '' : (delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : 'is-flat');
    var deltaInner;
    if (delta == null) deltaInner = '<p class="cmp-delta-empty">A 或 B 当前没有有效结果，无法计算差值。修正输入或换一个合法改动。</p>';
    else if (Math.abs(delta) < 1e-9) deltaInner = '<p class="cmp-delta-empty">A 与 B 当前数值完全一致（ΔDPS = 0）。选一个改动后这里会显示差值。</p>';
    else deltaInner = '<div class="cmp-delta-main"><span class="cmp-delta-arrow">' + (delta > 0 ? '▲' : '▼') + '</span><strong>' + (delta > 0 ? '+' : '') + DL.fmtWan(delta) + '</strong><span class="cmp-delta-pct">' + DL.fmtPct(pct, 2, true) + '</span></div><div class="cmp-delta-sub">按周期口径 DPS 计算：Δ = B − A；百分比 = Δ ÷ A</div>';
    return '<section class="glass cmp-result ' + dCls + '" aria-label="A/B 对比结果" aria-live="polite">' +
      '<div class="cmp-side cmp-side-a"><p class="eyebrow">A · 基准快照</p><div class="cmp-dps">' + aTxt + '</div><span class="cmp-side-name">' + esc((A && A.name) || '基准方案') + '</span>' +
        '<div class="cmp-side-meta">' + (aRes && aRes.r ? '总伤 ' + DL.fmtWan(aRes.r.total) + ' · 周期 ' + DL.fmtNum(aRes.r.cycle, 3) + 's · ' + (aRes.r.killTime != null ? '击杀 ' + DL.fmtSec(aRes.r.killTime) : '未击杀') : esc(App.compare.aErr || '—')) + '</div></div>' +
      '<div class="cmp-vs" aria-hidden="true"><span>VS</span></div>' +
      '<div class="cmp-side cmp-side-b"><p class="eyebrow">B · 当前方案</p><div class="cmp-dps">' + bTxt + '</div><span class="cmp-side-name">' + esc((B && B.name) || '当前方案') + '</span>' +
        '<div class="cmp-side-meta">' + (bRes && bRes.r ? '总伤 ' + DL.fmtWan(bRes.r.total) + ' · 周期 ' + DL.fmtNum(bRes.r.cycle, 3) + 's · ' + (bRes.r.killTime != null ? '击杀 ' + DL.fmtSec(bRes.r.killTime) : '未击杀') : esc(App.err || '—')) + '</div></div>' +
      '<div class="cmp-delta">' + deltaInner + '</div></section>';
  }
  function cmpDiffHtml(A, B) {
    var diffs = M.diffStates(A, B);
    if (!diffs.length) return '<div class="cmp-nodiff">' + icon('equals') + ' <b>A 与 B 当前完全一致。</b><span class="muted">在上方选一个传奇 / 天赋 / 技能 / 面板值改动 B（或 A），这里会列出差异。</span></div>';
    return '<div class="cmp-diffchips">' + diffs.map(function (d) { return '<span class="diffchip diff-' + esc(d.kind) + '">' + esc(d.text) + '</span>'; }).join('') + '</div>';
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
        '<div class="cmp-kindtabs" role="tablist" aria-label="改动类型">' + kindBtn('legend', '传奇', 'shield') + kindBtn('talent', '天赋', 'flame') + kindBtn('skill', '技能', 'spark') + kindBtn('gear', '面板值', 'sliders') + '</div>' +
        '<div class="cmp-picker">' + cmpPicker(B, A, B) + '</div>' +
        '<div class="cmp-toolbar"><button type="button" class="btn btn-sm btn-soft" data-action="cmp-copy-b" data-fk="cmp-copy-b" title="把当前方案快照为新的基准 A">' + icon('equals') + ' 把当前 B 设为基准 A</button>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="cmp-reset" data-fk="cmp-reset" title="让当前方案回到与 A 相同">' + icon('refresh') + ' 让 B 回到 A</button>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="cmp-undo" data-fk="cmp-undo" aria-disabled="' + (!undo) + '"' + (undo ? '' : ' disabled') + '>' + icon('undo') + ' 撤销上一步</button>' +
          (undo ? '<span class="cmp-undo-note">可撤销：' + esc(undo.label || '上一步改动') + '</span>' : '<span class="cmp-undo-note muted">每次改动前自动留一份撤销点（仅一步）</span>') +
        '</div>' +
      '</section>' +
      '<section class="glass cmp-section"><div class="cmp-sec-head"><h2>' + icon('layers') + ' 改动差异 <span class="muted">' + (A && B ? M.diffStates(A, B).length : 0) + ' 项</span></h2><span class="muted">A ↔ B 逐项对照（场景字段也会列出）</span></div>' + (A ? cmpDiffHtml(A, B) : '') + '</section>' +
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
      }
    }
  });
  function cmpRefresh() {
    var root = document.querySelector('[data-view="compare"]');
    if (root) viewCompare.patch(root, App.state, 'state');
  }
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
      '<div class="alloc-stat"><span>边际基准 DPS（轻量）</span><strong>' + (mg.baseDps != null ? DL.fmtWan(mg.baseDps) : '—') + '</strong><em>E.simulate(lite) · 当前面板 / 技能 / 传奇 / 场景</em></div>' +
      '<div class="alloc-stat"><span>候选进度</span><strong>' + (mg.done || 0) + ' <i>/ ' + (mg.total || 0) + '</i></strong><em>' + badge + ' ' + esc(statusTxt) + '</em></div>' +
      '</div>' +
      '<div class="alloc-progress" role="progressbar" aria-label="边际试算进度" aria-valuemin="0" aria-valuemax="' + (mg.total || 0) + '" aria-valuenow="' + (mg.done || 0) + '"><i style="width:' + pctDone + '%;' + (mg.status === 'running' ? '' : 'transition:none') + '"></i></div>' +
      '<p class="alloc-top-note">' + icon('info') + ' 边际 = 在当前配点基础上只加 1 点（或做一次专精切换）后的轻量 DPS − 当前轻量 DPS；<b>不是全局最优</b>，也不含天赋之间的联动折现。需要逐步贪心请去 <button type="button" class="linkbtn" data-action="goto" data-href="#/optimize">最优台</button>。</p></div>';
  }
  function allocMarg(state) {
    var mg = App.marginals || {};
    if (mg.status === 'error') return ui.errorBox(mg.error || '边际试算失败', '<button type="button" class="btn btn-primary btn-sm" data-action="alloc-recompute" data-fk="alloc-retry">重新试算</button>');
    if (!mg.status || mg.status === 'idle') return ui.empty({ icon: 'sliders', title: '边际试算待启动', desc: '进入配点台后会自动对当前可加点的候选逐个跑轻量模拟；如果停留在本页，稍等片刻。', actions: '<button type="button" class="btn btn-primary" data-action="alloc-recompute" data-fk="alloc-start">开始边际试算</button>' });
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
    var base = mg.baseDps || 0, bestDone = items.filter(function (x) { return x.done && x.it.ok; })[0];
    var rows = items.map(function (x, i) {
      var sp = x.sp, it = x.it, rankNo = i + 1;
      var label = sp.name, sub = sp.type === 'switch' ? '专精切换 · 替换「' + sp.fromName + '」' : '第 ' + sp.nextRank + ' 点 · 门槛行 ' + sp.rowAt;
      var val;
      if (!x.done) val = '<span class="marg-wait"><span class="spinner spinner-sm"></span> 试算中…</span>';
      else if (!it.ok) val = '<span class="marg-err">计算失败</span>';
      else {
        var up = it.delta > 1e-9, flat = Math.abs(it.delta) <= 1e-9;
        val = '<span class="marg-delta ' + (up ? 'is-up' : flat ? 'is-flat' : 'is-down') + '">' + (up ? '+' : '') + DL.fmtWan(it.delta) + ' <em>' + DL.fmtPct(it.pct, 2, true) + '</em></span><span class="marg-after">→ ' + DL.fmtWan(it.dps) + '</span>';
      }
      return '<div class="marg-row' + (x.done ? ' is-done' : '') + (bestDone && bestDone.sp.id === sp.id ? ' is-best' : '') + '">' +
        '<span class="marg-rank">#' + rankNo + '</span>' +
        '<span class="marg-name"><strong>' + esc(label) + '</strong>' + (sp.type === 'switch' ? '<span class="badge badge-warn">切换</span>' : '') + (sp.rowAt >= 10 && sp.rowAt % 10 === 0 && (sp.rowAt === 10 || sp.rowAt === 30 || sp.rowAt === 60) ? '<span class="badge badge-accent">专精行</span>' : '') + '<em>' + esc(sub) + '</em></span>' +
        '<span class="marg-val">' + val + '</span>' +
        '<button type="button" class="btn btn-sm ' + (x.done && it.ok && it.delta > 0 ? 'btn-primary' : 'btn-ghost') + ' marg-apply" data-action="alloc-apply-marg" data-id="' + esc(sp.id) + '" data-fk="marg-' + esc(sp.id) + '"' + (x.done && it.ok ? '' : ' disabled') + ' title="' + esc(x.done && it.ok ? '把这个候选应用到当前天赋' : '等待该候选试算完成') + '">应用</button>' +
        '</div>';
    }).join('');
    var progressHead = mg.status === 'running' ? '<div class="marg-running"><span class="spinner"></span> 正在逐候选试算：已出结果 ' + items.filter(function (x) { return x.done; }).length + ' / ' + items.length + '，按边际收益实时排序（未完成的排在后面）。</div>' : '<div class="marg-summary">' + icon('check') + ' 试算完成：' + specs.length + ' 个候选，最高边际 <b>' + (bestDone ? esc(bestDone.sp.name) + ' +' + DL.fmtWan(bestDone.it.delta) : '—') + '</b>（相对基准 ' + DL.fmtWan(base) + '）。</div>';
    return '<div class="marg-wrap" aria-live="polite">' + progressHead + '<div class="marg-list">' + rows + '</div>' +
      '<p class="card-note">' + icon('info') + ' 排序规则：已出结果的候选按 ΔDPS 降序，未完成的按原顺序排在下方；「应用」会直接把该候选加到当前配点，随后按新配点重算全部边际（需再看一轮）。轻量模拟（lite）不含事件 / 状态轴采集，数值口径与全量 DPS 可能有极小差异。</p></div>';
  }
  var viewAllocate = (views.allocate = {
    id: 'allocate', label: '配点台', short: '配点台', icon: 'sliders', kicker: 'ALLOCATION DESK',
    render: function (state) {
      /* 进入配点台后自动启动边际试算（异步分片，路由需已置为 allocate，由 app.renderRoute 设置） */
      if (App.ensureMarginals) App.ensureMarginals(false);
      return '<div class="view view-allocate" data-view="allocate">' +
        pageHead('ALLOCATION DESK · 配点台', '配点台', '先看每个可加节点的边际收益，再决定点哪一点：下方天赋树保留方案中心的完整加点能力，右侧（上方）是逐个候选跑轻量模拟得到的 ΔDPS 排序，以及技能槽的快捷调整。', '<button type="button" class="btn btn-ghost" data-action="goto" data-href="#/optimize" data-fk="alloc-go-opt">' + icon('spark') + ' 去最优台做完整贪心</button>') +
        '<div data-live="alloc-top">' + allocTop(state) + '</div>' +
        '<section class="sec" id="alloc-marg-sec"><div class="sec-head"><div class="sec-headtxt"><h2>天赋边际收益</h2><p>候选 = 当前可加点节点 + 专精行可切换节点；每项 = 只改这一个候选后 <code>E.simulate(lite)</code> 的 DPS 差。全过程分片计算，不阻塞页面。</p></div><div class="sec-actions"><button type="button" class="btn btn-sm btn-ghost" data-action="alloc-recompute" data-fk="alloc-recompute">' + icon('refresh') + ' 重算边际</button></div></div>' +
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
        var next = App.applySpec(state, sp);
        state.talents = next.talents;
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
  viewAllocate.refreshMarginals = allocRefresh;

  /* =====================================================================
   * 5. 最优台（天赋贪心试算）
   * ===================================================================== */
  function optLive(state) {
    var opt = App.opt || { status: 'idle' };
    var r = App.res && App.res.r;
    var headBtns = '';
    if (opt.status === 'running') headBtns = '<button type="button" class="btn btn-danger" data-action="opt-cancel" data-fk="opt-cancel">' + icon('x') + ' 取消试算</button>';
    else headBtns = '<button type="button" class="btn btn-primary" data-action="opt-start" data-fk="opt-start">' + icon('spark') + (opt.status === 'done' || opt.status === 'cancelled' ? ' 重新试算' : ' 开始天赋贪心试算') + '</button>';
    var startPanel = '<div class="glass opt-intro">' +
      '<div class="opt-intro-main"><h2>' + icon('spark') + ' 天赋贪心试算 <span class="badge badge-warn">近似解</span></h2>' +
        '<p>从 <b>0 点天赋</b> 出发（保留当前面板 / 技能 / 传奇 / 场景），每一步枚举所有「可加 1 点 / 可专精切换」的候选，对每个候选跑一次轻量模拟 <code>E.simulate(lite)</code>，取边际 DPS 最大的一个；重复直到 70 点或没有正收益候选。最后再做一次全量模拟复核。</p>' +
        '<ul class="opt-limits"><li><b>近似而非最优</b>：贪心不回溯、不看组合联动（如先点低收益节点以解锁 10 / 30 / 60 专精行），结果依赖起点与当前构筑；</li><li><b>口径</b>：轻量模拟不含事件 / 状态轴，数值接近全量但不逐位相等；全量结果在「结果」里单列；</li><li><b>代价</b>：每轮对全部候选各跑一次 lite，可能耗时数秒到几十秒，随时可取消；</li><li><b>应用</b>：只覆盖当前方案的 70 点天赋，不动面板 / 技能 / 传奇 / 场景，可撤销（重新读取方案库快照）。</li></ul>' +
        '<div class="opt-start-row">' + headBtns + '<span class="muted">起始基准（0 天赋）轻量 DPS：' + (opt.baseDps != null && opt.status !== 'idle' ? DL.fmtWan(opt.baseDps) : '开始后显示') + ' · 当前方案全量 DPS：' + (r ? DL.fmtWan(r.dps) : '—') + '</span></div></div></div>';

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
        '<div class="opt-run-stats"><span>基准（0 天赋）<b>' + DL.fmtWan(opt.baseDps || 0) + '</b></span><span>当前累计 <b>' + DL.fmtWan(opt.currentDps || 0) + '</b></span><span>候选评估 <b>' + DL.fmtInt(opt.evals || 0) + '</b> 次</span><span>已耗时 <b>' + DL.fmtNum((opt.elapsedMs || 0) / 1000, 1) + 's</b></span></div>' +
        cancelledNote +
        (recent.length ? '<h3 class="card-h">最近轮次 <span class="card-h-sub">最新在前 · 完整轨迹见结束后的结果</span></h3><div class="tbl-wrap"><table class="tbl tbl-sm"><thead><tr><th class="num">轮</th><th>选中节点</th><th>类型</th><th class="num">本轮 ΔDPS</th><th class="num">累计轻量 DPS</th></tr></thead><tbody>' + recent.map(function (rd) {
          return '<tr><td class="num">' + rd.round + '</td><td><b>' + esc(rd.name) + '</b>' + (rd.type === 'switch' ? ' <span class="badge badge-warn">切换自 ' + esc(rd.fromName) + '</span>' : ' <span class="muted">行 ' + rd.rowAt + ' · 第 ' + rd.rank + ' 点</span>') + '</td><td>' + (rd.type === 'switch' ? '专精切换' : '加点') + '</td><td class="num up-text">+' + DL.fmtWan(rd.gain) + ' <em>' + DL.fmtPct(rd.pct, 2, true) + '</em></td><td class="num">' + DL.fmtWan(rd.after) + '</td></tr>';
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
      '<div class="opt-res-top"><div>' + '<p class="eyebrow">试算完成 · 共 ' + res.points + ' 点 · ' + res.rounds + ' 轮</p><h2>' + icon('check') + ' 贪心结果 <span class="badge badge-warn">近似解</span>' + (applied ? ' <span class="badge badge-ok">已应用到当前方案</span>' : '') + '</h2>' +
        '<div class="opt-res-dps"><div><span>起点（0 天赋）轻量 DPS</span><strong>' + DL.fmtWan(opt.baseDps || 0) + '</strong></div><div class="opt-arrow">' + icon('arrow') + '</div><div><span>贪心结果轻量 DPS</span><strong class="up-text">' + DL.fmtWan(res.liteDps || 0) + '</strong><em>×' + DL.fmtNum((res.liteDps || 0) / Math.max(1e-9, opt.baseDps || 1), 2) + '</em></div><div class="opt-arrow">' + icon('arrow') + '</div><div><span>全量复核 DPS</span><strong>' + (res.fullDps != null ? DL.fmtWan(res.fullDps) : '—') + '</strong><em>' + (res.fullDps != null ? '周期总伤 ' + DL.fmtWan(res.fullTotal || 0) : esc(res.fullError || '计算失败')) + '</em></div></div>' +
        '</div><div class="opt-res-btns">' + (applied && sameState ? '<span class="opt-applied">' + icon('check') + ' 已应用：天赋 ' + res.points + ' 点</span>' : '<button type="button" class="btn btn-primary" data-action="opt-apply" data-fk="opt-apply">' + icon('check') + ' 一键应用（覆盖当前 70 点天赋）</button>') + '<button type="button" class="btn btn-ghost" data-action="opt-start" data-fk="opt-restart">' + icon('refresh') + ' 重新试算</button></div></div>' +
      (applied ? '<div class="opt-applied-note">' + icon('info') + ' 已应用到当前方案；<button type="button" class="linkbtn" data-action="goto" data-href="#/diagnose/overview" data-fk="opt-go-diag">去诊断台复核总览 →</button> 或 <button type="button" class="linkbtn" data-action="goto" data-href="#/allocate" data-fk="opt-go-alloc">去配点台看新边际 →</button>' + (sameState ? '' : '（注意：应用后当前方案又被改动，下列全量数字为试算当时快照）') + '</div>' : '') +
      '</div>';

    /* 六块结果结构 */
    var blocks = [];
    blocks.push('<section class="glass opt-block"><h3 class="card-h">' + icon('info') + ' ① 方法与口径</h3><ul class="note-list">' +
      '<li><b>算法：</b>0 天赋起点 → 每轮对每个候选（可加点 / 专精切换）做一次 <code>E.simulate(lite)</code> → 取 ΔDPS 最大且非负的候选 → 应用到工作副本 → 进入下一轮，直到 70 点或无候选。</li>' +
      '<li><b>结果性质：</b><span class="warn-text">近似解</span>。贪心不回溯、不做组合搜索，也不会为了解锁 10 / 30 / 60 专精行而先点低收益节点；它给出的是「当前构筑下的局部贪心路径」，不是全局最优。</li>' +
      '<li><b>起点与输入：</b>保留当前面板 / 技能槽 / 传奇 / 场景，仅把天赋清空后重算；因此改面板或场景后重新试算，结果可能不同。</li>' +
      '<li><b>轻量 vs 全量：</b>轮内决策用 lite（不含 events / stateTimeline 采集），结束用全量 simulate 复核；两者都计入同一套乘区与循环规则，仅诊断采集差异。</li>' +
      '<li><b>代价：</b>共评估 ' + DL.fmtInt(res.evals || opt.evals || 0) + ' 次 lite 模拟，用时 ' + DL.fmtNum((res.elapsedMs || opt.elapsedMs || 0) / 1000, 1) + 's；换装备 / 改场景 / 换技能后需重新跑，旧结果不会自动更新。</li></ul></section>');
    blocks.push('<section class="glass opt-block"><h3 class="card-h">' + icon('grid') + ' ② 结果摘要</h3><div class="opt-sum-grid">' +
      '<div class="opt-sum"><span>分配点数</span><strong>' + res.points + ' / 70</strong></div><div class="opt-sum"><span>轮数</span><strong>' + res.rounds + '</strong></div><div class="opt-sum"><span>候选评估次数</span><strong>' + DL.fmtInt(res.evals || opt.evals || 0) + '</strong></div><div class="opt-sum"><span>耗时</span><strong>' + DL.fmtNum((res.elapsedMs || opt.elapsedMs || 0) / 1000, 1) + 's</strong></div>' +
      '<div class="opt-sum"><span>轻量 DPS 提升</span><strong class="up-text">+' + DL.fmtPct(((res.liteDps || 0) - (opt.baseDps || 0)) / Math.max(1e-9, opt.baseDps || 1) * 100, 2, true) + '</strong></div><div class="opt-sum"><span>全量复核</span><strong>' + (res.fullDps != null ? DL.fmtWan(res.fullDps) : '—') + '</strong></div></div>' +
      '<div class="opt-dist"><h4>最终天赋分配（' + Object.keys(res.talents || {}).length + ' 个节点）</h4><div class="opt-dist-chips">' + M.talentRows(state.cls).map(function (row) {
        var rowSum = 0, parts = [];
        row.items.forEach(function (t) { var rk = Math.floor(Number((res.talents || {})[t.id]) || 0); if (rk > 0) { rowSum += rk; parts.push(t.name + ' ' + rk); } });
        if (!parts.length) return '';
        return '<span class="opt-dist-row"><em>行 ' + row.at + '</em>' + parts.map(function (p) { return '<b>' + esc(p) + '</b>'; }).join(' · ') + '</span>';
      }).join('') + '</div></div>' +
      (opt.note ? '<p class="card-note warn-text">' + icon('alert') + ' 提前停止原因：' + esc(opt.note) + '</p>' : '') + '</section>');
    blocks.push('<section class="glass opt-block"><h3 class="card-h">' + icon('activity') + ' ③ 每轮轨迹 <span class="card-h-sub">共 ' + allRounds.length + ' 轮，按执行顺序</span></h3><div class="tbl-wrap tbl-scroll"><table class="tbl tbl-sm opt-tbl"><thead><tr><th class="num">轮</th><th>选中节点</th><th>类型</th><th class="num">本轮 ΔDPS</th><th class="num">Δ%</th><th class="num">累计轻量 DPS</th></tr></thead><tbody>' + allRounds.map(function (rd) {
      return '<tr><td class="num">' + rd.round + '</td><td><b>' + esc(rd.name) + '</b>' + (rd.type === 'switch' ? ' <span class="badge badge-warn">切换自 ' + esc(rd.fromName) + '</span>' : ' <span class="muted">行 ' + rd.rowAt + ' · 第 ' + rd.rank + ' 点</span>') + '</td><td>' + (rd.type === 'switch' ? '专精切换' : '加点') + '</td><td class="num up-text">+' + DL.fmtWan(rd.gain) + '</td><td class="num">' + DL.fmtPct(rd.pct, 2, true) + '</td><td class="num">' + DL.fmtWan(rd.after) + '</td></tr>';
    }).join('') + '</tbody></table></div></section>');
    blocks.push('<section class="glass opt-block"><h3 class="card-h">' + icon('flame') + ' ④ 约束与代价</h3><div class="opt-constraints">' +
      '<div class="opt-cons"><b>70 点上限</b><span>达到 ' + res.points + ' 点；每轮先校验 total &lt; cap。</span></div>' +
      '<div class="opt-cons"><b>门槛与互斥</b><span>只从 talentStatus 的 unlocked 行取候选；专精行（10/30/60）按「切换」候选处理，保持互斥。</span></div>' +
      '<div class="opt-cons"><b>贪心短视</b><span>每轮只看单节点边际；不回溯、不枚举组合。与真实全局最优可能有差距（尤其专精行与前置门槛）。</span></div>' +
      '<div class="opt-cons"><b>时间成本</b><span>' + DL.fmtInt(res.evals || opt.evals || 0) + ' 次轻量模拟 / ' + DL.fmtNum((res.elapsedMs || opt.elapsedMs || 0) / 1000, 1) + 's，本次在本机完成，无网络请求。</span></div>' +
      '<div class="opt-cons"><b>可撤销</b><span>应用前可在方案库保存一份快照；应用只改天赋，其他不变。</span></div>' +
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
      'combo-undo': function (el, state) { if (window.DLCombo) window.DLCombo.undo(state); return true; }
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
  function verifyBody() {
    var mech = D.MECHANICS || {}, ver = D.VERSION || {}, zones = mech.zones || { order: [] }, caps = mech.caps || {}, rot = mech.rotation || {}, plev = mech.playerLevel || 70;
    var verCards = '<div class="ver-cards">' +
      '<div class="ver-card"><span>游戏版本</span><strong>' + esc(ver.game || '—') + '</strong><em>' + esc(ver.gameDate || '') + '</em></div>' +
      '<div class="ver-card"><span>引擎补丁</span><strong>' + esc(ver.patch || '—') + '</strong><em>build ' + esc(ver.buildId || '—') + '</em></div>' +
      '<div class="ver-card"><span>数据日期</span><strong>' + esc(ver.dataDate || '—') + '</strong><em>基准等级 ' + esc(plev) + '</em></div>' +
      '<div class="ver-card ver-card-wide"><span>真源</span><strong>' + esc(ver.trueSource || '—') + '</strong><em>' + esc(ver.note || '') + '</em></div></div>';

    /* 单跳 vs 周期 隔离 */
    var iso = '<div class="ver-iso"><div class="iso-col iso-single"><h3>' + icon('spark') + ' 单跳 / 单发口径 <code>E.singleShot</code></h3><ul class="note-list">' +
      '<li>只算「一次命中」的乘区链：基础 → 技能倍率 → 主属性 → 元素+全伤 → 暴击区 → 条件伤 → 类型伤 → 专属 → 对敌 → 减伤。</li>' +
      '<li>不含 GCD、施法锁、蓝耗、冷却、几何门控与击杀；<code>critHit</code> 由调用方指定 0 / 1。</li>' +
      '<li>条件触发（如爆燃）单独返回在 <code>triggers</code> 中，<b>不并入</b>这一发合计；DoT / 光环也不并入。</li>' +
      '<li>用于诊断台「单发验算」页；逐区数值与合计可在该页核对。</li></ul></div>' +
      '<div class="iso-col iso-cycle"><h3>' + icon('activity') + ' 周期口径 <code>E.simulate</code></h3><ul class="note-list">' +
      '<li>在时间轴上按 GCD / 冷却 / 蓝耗 / 施法锁 / 槽序 / 几何门控排布施放与引导跳伤，再按每个事件的乘区累计。</li>' +
      '<li>DPS = 周期总伤 ÷ 模拟时长；每轮伤害（dmgPerCycle）= 一个循环的期望；二者不可互换。</li>' +
      '<li>几何门控未命中的施放记入 <code>noTarget</code>，不耗蓝 / 不进 CD / 不产生事件。</li>' +
      '<li>增益覆盖 <code>buffUptime</code> 与加权均值 <code>buffAvg</code> 同由本口径产生；<code>vulnUptimeActual</code> 是模拟实测，仅供对照，不改伤害。</li></ul></div></div>' +
      '<p class="ver-iso-note">' + icon('alert') + ' <b>口径隔离：</b>单发验算的数值是「一次命中」的理论值，不能与周期总伤 / DPS 相加或直接比较；一个技能的单发期望 × 施放次数 ≠ 周期总伤害（还有暴击随机、覆盖、多段、触发、连击等）。</p>';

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
      '<div class="newmech"><h4>' + icon('target') + ' 几何门控（SKILL_GEOM）</h4><p>给定 <code>cfg.sim={dist, enemySize?, playerSize?}</code> 时，按指令级几何决定每次施放命中几个目标：</p><ul><li>索敌型（Targeting 0 / 5）：<code>d ≤ 1.1 × (Range + 敌r + 我r)</code> 才命中 1 个；</li><li>自身型（1）：固定 1 个，带 AoERadius 且 Affinity=Enemies 时结算 AoE；</li><li>默认敌 / 我半径各 0.5 m；<code>SKILL_GEOM</code> 当前 ' + Object.keys(D.SKILL_GEOM || {}).length + ' 条技能几何；</li><li>需要目标但射程 / 半径内无敌人 → 本次尝试失败：记 <code>noTarget</code>，<b>不耗蓝、不进 CD/GCD、不产生事件</b>。</li></ul></div>' +
      '<div class="newmech"><h4>' + icon('clock') + ' GCD 与施法锁</h4><p><code>D.MECHANICS.rotation</code>：</p><ul><li>GCD = <code>gcdBase × (1 − CDR)</code> = <b>' + DL.fmtNum(rot.gcdBase != null ? rot.gcdBase : 0.75, 2) + 's</b>；作用域 <code>' + esc(rot.gcdScope || '—') + '</code>（含普攻的四槽全部受 GCD 约束）；</li><li>基础普攻间隔 = <code>' + esc(rot.basicInterval || '1/aps') + '</code>；</li><li>施法锁：<code>IsStandingUponCasting</code> 时写入 StandingTime——普攻取 <code>StandingTime / aps</code>，引导技取引导时长，非普攻取 StandingTime；无几何数据才退回旧占位。</li></ul></div>' +
      '<div class="newmech"><h4>' + icon('layers') + ' 槽序与节奏</h4><p>每个模拟步按指令级槽序检查：</p><ul><li>特殊技能：<b>特殊 2 先于 特殊 1</b>（槽 3 → 2）；一帧最多施放一个，施放后 GCD 自然挡住后续槽；</li><li>随后强击（蓝耗 + GCD 限速，无假冷却），再普攻（独立计时器，不被 GCD / 施法锁阻挡）；</li><li>引导技能按 interval 排入跳伤（events.kind = <code>channelTick</code>，状态轴不画）。</li></ul></div>' +
      '<div class="newmech"><h4>' + icon('activity') + ' 诊断字段（只由全量 simulate 产生）</h4><ul><li><code>events</code>：basic / strong / special / buff / channelTick，不含 noTarget 与防御技能；</li><li><code>stateTimeline</code>：cast / buff / buffEnd，按时刻记录；</li><li><code>buffUptime</code>：各 buff 来源实际覆盖 ÷ 窗口；<code>buffAvg</code>：按覆盖时长加权的加成均值；</li><li><code>avgMana</code>：时间平均剩余法力占比；<code>vulnUptimeModel</code> / <code>vulnUptimeActual</code>：假设 vs 实测；</li><li>以上字段 <code>lite</code> 模式不采集，控制贪心 / 边际算力。</li></ul></div>' +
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

    /* 更新日志 */
    var patches = D.PATCHES || [];
    var patchHtml = '<div class="ver-patches">' + patches.map(function (p, pi) {
      return '<details class="ver-patch"' + (pi === 0 ? ' open' : '') + '><summary><b>' + esc(p.v || '') + '</b> <span class="muted">' + esc(p.d || '') + '</span></summary><ul class="note-list">' + (p.items || []).map(function (it) { return '<li>' + esc(it) + '</li>'; }).join('') + '</ul></details>';
    }).join('') + '</div>';

    return '<div class="ver-wrap">' +
      '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('info') + ' 版本与真源</h2><span class="muted">只读自 D.VERSION</span></div>' + verCards + '</section>' +
      '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('swap') + ' 单跳 vs 周期：口径隔离</h2><span class="muted">两种口径不混算</span></div>' + iso + '</section>' +
      '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('zap') + ' 十区乘区链 <span class="muted">zones.order ' + order.length + ' 项 · 按此顺序连乘</span></h2><span class="muted">只读自 D.MECHANICS.zones</span></div>' + zoneHtml + '<p class="card-note">' + icon('info') + ' 单发验算页的每一段即按此顺序展开，并逐行给出「本乘区 × 上一行累计 = 本行累计」；<code>crit</code> 区在暴击假设下为 0 / 1 二值。条件伤内部加算后再整体相乘（additive-then-multiply）；类型伤独立；对敌乘区相乘。护甲 / 魔抗的常数式见上表。</p></section>' +
      '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('shield') + ' 关键上限 <span class="muted">caps</span></h2><span class="muted">只读自 D.MECHANICS.caps</span></div>' + capHtml + '</section>' +
      '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('spark') + ' 本版新机制 <span class="muted">1.0.5 几何 / GCD / 施法锁 / 槽序 / 诊断字段</span></h2><span class="muted">几何读自 D.SKILL_GEOM · 节奏读自 rotation</span></div>' + newMech + geomHtml + '</section>' +
      '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('layers') + ' 其他机制读数 <span class="muted">D.MECHANICS 其余字段</span></h2><span class="muted">原样展示，便于对照</span></div>' + extraHtml + '</section>' +
      '<section class="glass ver-block"><div class="cmp-sec-head"><h2>' + icon('list') + ' 数据更新日志 <span class="muted">D.PATCHES ' + patches.length + ' 条</span></h2><span class="muted">游戏版本变更记录</span></div>' + patchHtml + '</section>' +
      '<p class="ver-foot">' + icon('info') + ' 本页只读数据层与常量，不发起计算、不修改任何方案；所有数字来自 <code>engine/data.js</code> 的 <code>D.MECHANICS</code> / <code>D.SKILL_GEOM</code> / <code>D.VERSION</code> / <code>D.PATCHES</code>。若与 01 机制全解不一致，以 truth 与门禁输出为准。</p>' +
      '</div>';
  }
  var viewVerify = (views.verify = {
    id: 'verify', label: '验算台', short: '验算台', icon: 'book', kicker: 'REFERENCE & AUDIT',
    render: function () {
      return '<div class="view view-verify" data-view="verify">' +
        pageHead('REFERENCE & AUDIT · 验算台', '验算台', '机制与公式口径：十区乘区链、上限、1.0.5 新机制（几何门控 / GCD 0.75 / 施法锁 / 槽序 / 诊断字段），并明确标注单跳与周期两种口径的隔离。', '<button type="button" class="btn btn-ghost" data-action="goto" data-href="#/diagnose/single" data-fk="ver-go-single">' + icon('spark') + ' 去单发验算核对 →</button>') +
        '<div data-live="ver-body">' + verifyBody() + '</div></div>';
    },
    mounted: function () { },
    patch: function () { /* 静态页，不需要重算 */ }
  });

  views.tabs = ['plan', 'diagnose', 'compare', 'allocate', 'optimize', 'verify'];
  views.order = views.tabs;
})();
