/* Deskrawl Lab Web 2.0 · combo.js
 * 最优台 · 全系统组合最优（接入 engine/combo-solver.js）。
 * 自包含：状态、分片调度、日志、结果渲染、一键应用 / 撤销都在这里；
 * views.js 只负责挂载 `<div data-live="combo-root">` 与转发 data-action；
 * app.js 只转发 data-combo-sys / data-combo-rounds 的 change。
 *
 * 口径与红线：
 *   - 由 ComboSolver.solveComboGen 逐候选黑盒试算（轻量模拟），六系统交替坐标上升；
 *     是「高质量近似」，不是严格全局最优，界面上醒目标注。
 *   - 不提供巅峰（paragon）入口；combo-solver 本身也不涉及巅峰。
 *   - 不改引擎算法，只编排 generator。
 *   - 停止：保留已完成步骤、当前进度与日志；未完成不生成可回写 cfg。
 *   - 结果三数字（起始 → 优化后 → 提升%）与每系统 diff；一键应用可撤销。
 */
(function () {
  'use strict';
  var DL = window.DL;
  var C = window.ComboSolver;
  if (!DL) throw new Error('combo.js 需要 core.js 先加载');
  var esc = DL.esc, clone = DL.clone, icon = DL.icon;
  var SYSTEMS = (C && C.SYSTEMS) || ['skills', 'affix', 'gems', 'minion', 'talents', 'runes'];
  var SYS_LABEL = (C && C.SYS_LABEL) || {
    skills: '技能配置', affix: '装备（词条 + 传奇）', gems: '宝石镶嵌',
    minion: '仆从配置', talents: '天赋页', runes: '符文页'
  };
  var SYS_DESC = {
    skills: '替换 5 个技能槽，保留技能等级',
    affix: '重铸逐件词条与传奇身份；不动稀有度 / 装分',
    gems: '按已穿戴装备槽重配宝石',
    minion: '切换仆从、协同与仆从装备（按星级解锁）',
    talents: '在 70 点上限内重新分配天赋',
    runes: '枚举 6 个符文槽（L6）与套装'
  };
  var SYS_ICON = { skills: 'bolt', affix: 'sword', gems: 'star', minion: 'users', talents: 'allocate', runes: 'spark' };
  var SLICE_MS = 12;      /* 每片最多占主线程约 12ms，然后让出给定时器 */
  var PAINT_MS = 90;      /* 进度 DOM 节流：约 90ms 一次 */
  var MAX_LOG_ROWS = 80;

  function nowMs() { return (window.performance && window.performance.now) ? window.performance.now() : Date.now(); }
  function msgOf(e) { return String((e && e.message) || e || '未知错误'); }
  function gainPct(start, end) {
    start = Number(start); end = Number(end);
    if (!(start > 0) || !Number.isFinite(end)) return 0;
    return (end / start - 1) * 100;
  }
  function rootEl() { return document.querySelector('[data-live="combo-root"]'); }
  function setText(scope, key, val) {
    var nodes = scope.querySelectorAll('[data-cmb="' + key + '"]');
    for (var i = 0; i < nodes.length; i++) if (nodes[i].textContent !== val) nodes[i].textContent = val;
  }

  /* ============================ 状态 ============================ */
  var selected = {};
  SYSTEMS.forEach(function (s) { selected[s] = true; });
  var STORE = {
    status: 'idle',          /* idle | running | stopped | done | error */
    job: null,               /* 正在跑的 run（含 generator） */
    result: null,            /* 最近一次完整结果（停止 / 重新开始后仍保留） */
    partial: null,           /* 停止时的部分进度（仅展示，不可回写） */
    undo: null,              /* 最近一次应用的「应用前」完整 state 快照 */
    applied: false,          /* 当前 result 是否已应用 */
    appliedSig: '',          /* 应用后的配置签名（用于判断之后是否又被改动） */
    selected: selected,
    rounds: 2,
    error: '',
    log: []
  };
  function defaultSelected() { SYSTEMS.forEach(function (s) { selected[s] = true; }); return selected; }
  function unlockList() { return SYSTEMS.filter(function (s) { return STORE.selected[s] !== false; }); }
  function lockedList() { return SYSTEMS.filter(function (s) { return STORE.selected[s] === false; }); }

  /* ====================== state <-> cfg 映射 ====================== */
  /* 以模型自己的 buildCfg 为准；模型尚未覆盖的字段由 state 补齐（不发明 gearBuild），
     并补齐符文派生字段（runes / equippedSets），避免起点丢符文、优化时才被计入。 */
  function buildCfgFromState(state) {
    if (!state) throw new Error('当前没有方案状态');
    var M = DL.model;
    if (!M || typeof M.buildCfg !== 'function') throw new Error('模型未加载，无法构建求解配置');
    var cfg = clone(M.buildCfg(state));
    if (!cfg || typeof cfg !== 'object') throw new Error('无法构建求解配置');
    if (cfg.gearBuild === undefined && state.gearBuild) cfg.gearBuild = clone(state.gearBuild);
    if (cfg.gearBuild && C && typeof C.legsOfBuild === 'function') {
      try { cfg.legendaries = C.legsOfBuild(cfg.gearBuild, state.cls || cfg.classKey); } catch (e) { /* 留给引擎报错 */ }
    } else if (cfg.legendaries === undefined && state.legendaries) {
      cfg.legendaries = clone(state.legendaries);
    }
    if (cfg.gems === undefined) cfg.gems = clone(state.gems || {});
    if (cfg.runeSlots === undefined) cfg.runeSlots = clone(state.runeSlots || [null, null, null, null, null, null]);
    var rd = window.RuneData || {};
    var byId = {};
    ((rd && rd.RUNES) || []).forEach(function (r) { if (r && r.id) byId[r.id] = r; });
    var slots = Array.isArray(cfg.runeSlots) ? cfg.runeSlots : [];
    if (!Array.isArray(cfg.runes)) {
      cfg.runes = slots.filter(Boolean).map(function (x) {
        var d = byId[x.id];
        return { id: x.id, level: (d && d.type === 'set') ? 6 : (Number(x.level) || 1) };
      });
    }
    if (!Array.isArray(cfg.equippedSets)) {
      var cnt = {};
      (cfg.runes || []).forEach(function (r) {
        var d = byId[r.id];
        if (d && d.setId) cnt[d.setId] = (cnt[d.setId] || 0) + 1;
      });
      cfg.equippedSets = Object.keys(cnt).map(function (setId) { return { setId: setId, count: cnt[setId] }; });
    }
    ['minionId', 'minionLevel', 'minionReins', 'minionGearBuild', 'minionSynergy'].forEach(function (k) {
      if (cfg[k] === undefined && state[k] !== undefined) cfg[k] = clone(state[k]);
    });
    return cfg;
  }
  function sigOf(state) {
    try { return JSON.stringify(buildCfgFromState(state)); } catch (e) { return ''; }
  }
  function writeCfgToState(state, c) {
    if (!state || !c) return;
    if (c.skills && typeof c.skills === 'object') state.skills = clone(c.skills);
    if (c.skillLevels && typeof c.skillLevels === 'object') state.skillLevels = clone(c.skillLevels);
    else {
      state.skillLevels = state.skillLevels || {};
      ['basic', 'strong', 'special1', 'special2'].forEach(function (k) {
        var id = state.skills && state.skills[k];
        if (id && state.skillLevels[id] == null) state.skillLevels[id] = 10;
      });
    }
    if (c.talents && typeof c.talents === 'object') state.talents = clone(c.talents);
    if (c.gearBuild) {
      state.gearBuild = clone(c.gearBuild);
      if (C && typeof C.legsOfBuild === 'function') {
        try { state.legendaries = C.legsOfBuild(c.gearBuild, state.cls || c.classKey); } catch (e) { if (Array.isArray(c.legendaries)) state.legendaries = clone(c.legendaries); }
      } else if (Array.isArray(c.legendaries)) state.legendaries = clone(c.legendaries);
    } else if (Array.isArray(c.legendaries)) {
      state.legendaries = clone(c.legendaries);
    }
    if (c.gems && typeof c.gems === 'object') {
      /* 只写有效宝石：求解器结果里可能有 [null] 空槽占位，模型状态约定空槽不留键 */
      var gm = {};
      Object.keys(c.gems).forEach(function (k) {
        var v = c.gems[k];
        if (Array.isArray(v)) { if (v.some(function (x) { return x != null; })) gm[k] = clone(v); }
        else if (v != null) gm[k] = clone(v);
      });
      state.gems = gm;
    }
    if (Array.isArray(c.runeSlots)) state.runeSlots = clone(c.runeSlots);
    if ('runes' in state && Array.isArray(c.runes)) state.runes = clone(c.runes);
    if ('equippedSets' in state && Array.isArray(c.equippedSets)) state.equippedSets = clone(c.equippedSets);
    if ('setId' in state) state.setId = c.setId == null ? null : c.setId;
    if ('setCount' in state) state.setCount = c.setCount == null ? 0 : c.setCount;
    ['minionId', 'minionLevel', 'minionReins', 'minionGearBuild', 'minionSynergy'].forEach(function (k) {
      if (c[k] !== undefined) state[k] = clone(c[k]);
    });
    if (window.DLDecide && typeof DL.Decide.applyScenarioFromCfg === 'function') {
      try { DL.Decide.applyScenarioFromCfg(state, c); } catch (e) { /* 场景回写失败不阻断构筑回写 */ }
    }
  }
  function restoreState(state, snap) {
    Object.keys(state).forEach(function (k) { if (!(k in snap)) delete state[k]; });
    Object.keys(snap).forEach(function (k) { state[k] = clone(snap[k]); });
  }

  /* ============================ 文案片段 ============================ */
  function logPush(run, item) {
    run.log.push(item);
    if (run.log.length > MAX_LOG_ROWS) run.log.splice(0, run.log.length - MAX_LOG_ROWS);
    run.logDirty = true;
  }
  function logHtml(log) {
    if (!log || !log.length) return '<span class="cmb-log-empty">暂无日志</span>';
    return log.map(function (it) {
      var kind = it.kind || 'info';
      var tag = kind === 'step' ? '开始' : kind === 'done' ? '完成' : kind === 'warn' ? '提示' : '信息';
      return '<div class="cmb-log-row cmb-log-' + esc(kind) + '"><span class="cmb-log-tag">' + tag + '</span><span class="cmb-log-text">' + esc(it.text || '') + '</span></div>';
    }).join('');
  }
  function logWrap(log, live) {
    return '<div class="cmb-log-wrap"><div class="cmb-log-head">' + icon('list') + ' 轮次日志 <span class="muted">每一步开始 / 完成与轻量 DPS 变化</span></div><div class="cmb-log"' + (live ? ' data-cmb="log"' : '') + ' role="log" aria-label="求解轮次日志">' + logHtml(log || []) + '</div></div>';
  }
  function threeHtml(start, end, gain, full) {
    var kind = full ? '全量' : '轻量';
    return '<div class="cmb-three">' +
      '<div class="cmb-three-cell"><span>起始 · ' + kind + ' DPS</span><strong>' + DL.fmtWan(start || 0) + '</strong></div>' +
      '<div class="cmb-three-arrow" aria-hidden="true">' + icon('arrow') + '</div>' +
      '<div class="cmb-three-cell"><span>优化后 · ' + kind + ' DPS</span><strong class="' + (end >= start ? 'up-text' : 'down-text') + '">' + DL.fmtWan(end || 0) + '</strong></div>' +
      '<div class="cmb-three-arrow" aria-hidden="true">' + icon('arrow') + '</div>' +
      '<div class="cmb-three-cell"><span>提升</span><strong class="' + (gain >= 0 ? 'up-text' : 'down-text') + '">' + DL.fmtPct(gain, 2, true) + '</strong><em>相对起始 DPS</em></div>' +
      '</div>';
  }
  function sysStateHtml(state, disabled) {
    return SYSTEMS.map(function (sys) {
      var on = STORE.selected[sys] !== false;
      var pin = window.DLDecide ? DL.Decide.encode({ kind: 'system', key: sys, label: '锁定系统「' + (SYS_LABEL[sys] || sys) + '」' }) : '';
      return '<label class="cmb-sys' + (on ? ' is-on' : ' is-off') + (disabled ? ' is-disabled' : '') + '">' +
        '<input type="checkbox" data-combo-sys="' + sys + '" data-fk="combo-sys-' + sys + '"' + (on ? ' checked' : '') + (disabled ? ' disabled' : '') + '>' +
        '<span class="cmb-sys-ic" draggable="true" data-con-drag="' + pin + '" data-con-syscard="' + sys + '" title="拖到约束清单可锁定该系统">' + icon(SYS_ICON[sys] || 'spark') + '</span>' +
        '<span class="cmb-sys-body"><b>' + esc(SYS_LABEL[sys] || sys) + '</b><em>' + esc(SYS_DESC[sys] || '') + '</em></span>' +
        '<span class="cmb-sys-mark">' + (on ? '参与' : '已锁定') + '</span>' +
        '</label>';
    }).join('');
  }
  function logSummaryHint() {
    return '6 个系统默认全部参与；关掉某个开关 = 本次锁定该系统（保留当前配置，不被求解器改动）。交替轮数越多越慢、结果通常不差于更少轮。';
  }

  /* ============================ 渲染：入口 ============================ */
  function html(state) {
    var running = STORE.status === 'running' && !!STORE.job;
    var sysOn = unlockList().length;
    var startLabel = STORE.status === 'stopped' ? '重新开始求解' : (STORE.result ? '重新求解（完成后替换旧结果）' : '开始全系统组合最优');
    var rounds = STORE.rounds;
    var runBtns = running
      ? '<button type="button" class="btn btn-danger" data-action="combo-stop" data-fk="combo-stop">' + icon('stop') + ' 停止并保留进度</button>'
      : '<button type="button" class="btn btn-primary" data-action="combo-start" data-fk="combo-start">' + icon('spark') + ' ' + esc(startLabel) + '</button>';
    var roundOpts = [1, 2, 3].map(function (n) {
      return '<option value="' + n + '"' + (Number(rounds) === n ? ' selected' : '') + '>' + n + ' 轮' + (n === 2 ? '（默认）' : n === 1 ? '（较快）' : '（更慢）') + '</option>';
    }).join('');
    var curDps = (DL.App && DL.App.res && DL.App.res.r) ? Number(DL.App.res.r.dps) : null;
    var scText = state ? (window.DLDecide ? DL.Decide.scenarioTextState(state) : '') : '';
    var targetCard = '<div class="cmb-target glass">' +
      '<h3>' + icon('target') + ' ① 目标 <span class="badge badge-ok">同场景全量模拟 DPS（周期口径）</span></h3>' +
      '<div class="cmb-target-grid">' +
        '<div><span class="muted">当前目标场景</span><b>' + esc(scText || '—') + '</b></div>' +
        '<div><span class="muted">当前方案 DPS</span><b>' + (curDps == null ? '—' : DL.fmtWan(curDps)) + '</b></div>' +
        '<div><span class="muted">目标函数</span><b>约束满足优先 → 最大化同场景 E.simulate 全量 DPS；轮内用轻量模拟打分（duration ≤ 20s），结束用与诊断台同口径全量复核（duration = ' + DL.fmtInt((state && state.scenario && state.scenario.duration) || 60) + 's）</b></div>' +
      '</div>' +
      '<p class="card-note">' + icon('info') + ' 只搜索所选系统；场景（距离 / 敌数 / 敌血 / 时长 / 易伤 / 精英 / 半径 / 敌我护甲等）不作改动，结果只对上面的场景成立。</p>' +
      '</div>';
    var conErr = STORE.constraintError ? '<div class="cmb-error cmb-con-error" role="alert">' + icon('alert') + ' <b>约束冲突，已拦下求解：</b>' + esc(STORE.constraintError) + '<span class="muted"> 请在上方约束清单移除或调整冲突项后再开始。</span></div>' : '';
    var conPanelHtml = state && window.DLDecide ? '<div class="cmb-con-wrap">' + DL.Decide.panel(state, { combo: true, systems: true }) + conErr + '</div>' : '';
    var controls = '<div class="cmb-controls">' +
      '<div class="cmb-sys-head"><h3>' + icon('sliders') + ' 参与系统 <span class="badge badge-ok">' + sysOn + ' / ' + SYSTEMS.length + ' 参与</span><span class="muted">关 = 锁定</span></h3><span class="muted cmb-sys-hint">' + esc(logSummaryHint()) + '</span></div>' +
      '<div class="cmb-systems" role="group" aria-label="参与优化的系统">' + sysStateHtml(state, running) + '</div>' +
      '<div class="cmb-start-row">' +
        '<label class="cmb-field"><span>交替轮数</span><select data-combo-rounds data-fk="combo-rounds" aria-label="交替轮数"' + (running ? ' disabled' : '') + '>' + roundOpts + '</select></label>' +
        runBtns +
        '<span class="muted cmb-start-hint">' + (running ? '求解中：按开始时的方案快照推进，期间的改动不会进入本次求解。' : '按开始时的方案快照求解；切换到其他页面不会中断。') + '</span>' +
      '</div>' +
      targetCard +
      '<h3 class="cmb-sec-h">' + icon('lock') + ' ② 约束 <span class="muted">铆定项强制保留；系统锁 = 不参与搜索</span></h3>' +
      conPanelHtml +
      '</div>';
    var panels = '';
    if (STORE.status === 'error') {
      panels += '<div class="glass cmb-error" role="alert">' + icon('alert') + ' <b>求解失败：</b>' + esc(STORE.error || '未知错误') + '<span class="muted"> 已有结果与当前方案未被改动，可调整后重试。</span></div>';
    }
    if (running) panels += runHtml(STORE.job);
    else if (STORE.status === 'stopped' && STORE.partial) panels += partialHtml(STORE.partial);
    else if (STORE.status === 'idle' && !STORE.result) {
      panels += '<div class="cmb-empty">' + icon('info') + ' <span>尚未开始。默认 6 个系统 × 2 轮 = 12 步；每个候选都会做一次轻量模拟，整体通常需要数十秒（随构筑、候选数与轮数变化，机器越快越短）。你也可以只保留想优化的系统后开始。</span></div>';
    }
    var result = '';
    if (STORE.result) result = resultHtml(STORE.result, state, running);
    return '<div class="cmb">' +
      '<div class="glass opt-intro cmb-intro">' +
        '<div class="opt-intro-main cmb-intro-main">' +
          '<h2>' + icon('spark') + ' 全系统组合最优 <span class="badge badge-warn">高质量近似 · 非严格全局最优</span></h2>' +
          '<p>不再只动天赋：在<b>你当前整套方案</b>的基础上，让 <b>技能配置 / 装备词条 / 宝石 / 仆从 / 天赋 / 符文</b> 六个系统交替上场——每个系统内部枚举候选、取边际 DPS 最大且非负的改动，多轮交替直到没有正收益。轮内由 <code>engine/combo-solver.js</code> 逐候选跑轻量模拟；结束时再对起点和结果各做一次全量复核。</p>' +
          '<div class="cmb-warn" role="note">' + icon('alert') + ' <span><b>高质量近似，非严格全局最优。</b>算法是交替坐标上升（系统内贪心 / 枚举 + 轮间不回溯），结果取决于当前起点；系统间联动与「先降后升」的路线可能被漏掉。请把它当作高起点的参考解，而不是唯一答案。</span></div>' +
          '<ul class="opt-limits"><li><b>范围：</b>只优化上面勾选的系统；关掉 = 锁定，保持当前配置不动。装备系统只改随机词条与传奇身份（不动稀有度 / 装分 / 部位自带主词条），符文等级按满级 L6 取。</li><li><b>口径：</b>轮内决策与提升判断用轻量模拟 <code>E.simulate(lite)</code>；结果区三个大数字用全量模拟复核（与诊断台同口径），两者可能在小数位上有差异，均会列出。</li><li><b>回写：</b>一键应用会覆盖当前方案里被优化的系统字段；应用前的完整快照自动保留，可一键撤销。「停止」只保留已算出的部分进度，<b>未完成不会生成可回写方案</b>。</li><li><b>无巅峰入口：</b>本求解器不涉及巅峰系统，六域之外的配置原样保留。</li></ul>' +
        '</div>' +
        controls +
      '</div>' +
      '<div class="cmb-body" aria-live="polite">' + panels + result + '</div>' +
      '</div>';
  }

  /* ============================ 渲染：运行中 ============================ */
  function runHtml(run) {
    var gain = gainPct(run.startDps, run.dps);
    var pct = Math.max(0, Math.min(1, run.frac || 0)) * 100;
    return '<div class="glass opt-run cmb-run" data-cmb="live">' +
      '<div class="opt-run-head"><div><p class="eyebrow">全系统组合最优 · 求解中（轻量模拟决策）</p><h2>' + icon('spark') + ' <span data-cmb="stage">' + esc(run.stage || '准备中…') + '</span> <span class="muted">当前轻量 DPS <span data-cmb="cur">' + DL.fmtWan(run.dps || 0) + '</span></span></h2></div>' +
        '<div class="opt-run-btns"><button type="button" class="btn btn-danger" data-action="combo-stop" data-fk="combo-stop">' + icon('stop') + ' 停止并保留进度</button></div></div>' +
      '<div class="opt-progress cmb-progress" role="progressbar" aria-label="组合最优进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(pct) + '"><i data-cmb="bar" style="width:' + pct.toFixed(2) + '%"></i></div>' +
      '<div class="opt-run-stats"><span>起始轻量 DPS <b data-cmb="start">' + DL.fmtWan(run.startDps || 0) + '</b></span><span>当前轻量 DPS <b data-cmb="cur">' + DL.fmtWan(run.dps || 0) + '</b></span><span>实时提升 <b class="up-text" data-cmb="gain">' + DL.fmtPct(gain, 2, true) + '</b></span><span>完成步骤 <b data-cmb="steps">' + (run.doneSteps || 0) + ' / ' + run.totalSteps + '</b></span><span>进度 <b data-cmb="pct">' + pct.toFixed(1) + '%</b></span><span>已耗时 <b data-cmb="elapsed">' + DL.fmtNum((run.elapsedMs || 0) / 1000, 1) + 's</b></span></div>' +
      '<p class="cmb-note">' + icon('info') + ' <span data-cmb="note">' + esc(run.note || '准备中…') + '</span></p>' +
      logWrap(run.log, true) +
      '<p class="opt-hint">' + icon('info') + ' 分片推进：每片最多约 ' + SLICE_MS + 'ms 后让出主线程，按钮与页面保持可操作；到其他页签或页面，求解会继续（后台页签的浏览器定时器可能被降速）。点「停止并保留进度」会保留已完成步骤与日志，但未完成的进度不能回写。</p>' +
      '</div>';
  }

  /* ============================ 渲染：已停止部分进度 ============================ */
  function partialHtml(p) {
    var gain = gainPct(p.startDps, p.dps);
    var pct = Math.max(0, Math.min(1, p.frac || 0)) * 100;
    return '<div class="glass opt-run cmb-run cmb-partial">' +
      '<div class="opt-run-head"><div><p class="eyebrow">已停止 · 保留部分进度</p><h2>' + icon('stop') + ' 已保留当前进度 <span class="badge badge-warn">未完成 · 不可回写</span></h2></div>' +
        '<div class="opt-run-btns"><button type="button" class="btn btn-primary" data-action="combo-start" data-fk="combo-restart">' + icon('refresh') + ' 重新开始求解</button></div></div>' +
      '<div class="opt-progress cmb-progress" role="progressbar" aria-label="已停止时的进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(pct) + '"><i style="width:' + pct.toFixed(2) + '%"></i></div>' +
      '<div class="opt-run-stats"><span>起始轻量 DPS <b>' + DL.fmtWan(p.startDps || 0) + '</b></span><span>停止时轻量 DPS <b>' + DL.fmtWan(p.dps || 0) + '</b></span><span>实时提升 <b class="up-text">' + DL.fmtPct(gain, 2, true) + '</b></span><span>完成步骤 <b>' + (p.doneSteps || 0) + ' / ' + p.totalSteps + '</b></span><span>进度 <b>' + pct.toFixed(1) + '%</b></span><span>已耗时 <b>' + DL.fmtNum((p.elapsedMs || 0) / 1000, 1) + 's</b></span></div>' +
      '<div class="cmb-partial-block"><p class="eyebrow">停止时的轻量模拟三数字（仅观察，未完成）</p>' + threeHtml(p.startDps, p.dps, gain, false) + '</div>' +
      '<p class="cmb-note">' + icon('alert') + ' <span>你在「' + esc(p.stage || '准备阶段') + '」停止，最后一条进度：' + esc(p.note || '—') + '。' + (p.doneSteps || 0) + ' / ' + p.totalSteps + ' 步已完成。以下为已算出的中间结果，<b>不是最终答案</b>，也不能应用到方案；' + (STORE.result ? '上一次完成的结果仍保留在下方，可继续应用或撤销。' : '本次没有完整结果，重新开始会从起点重算。') + '</span></p>' +
      logWrap(p.log || [], false) +
      '</div>';
  }

  /* ============================ 渲染：完整结果 ============================ */
  function metricsOf(res) {
    var full = res.fullStartDps != null && res.fullDps != null;
    var start = full ? res.fullStartDps : res.liteStart;
    var end = full ? res.fullDps : res.liteDps;
    return { full: full, start: start, end: end, gain: gainPct(start, end) };
  }
  function sysCardHtml(sys, res) {
    var rows = (res.history || []).filter(function (r) { return r && r.system === sys; });
    var acc = rows.filter(function (r) { return r.accepted; });
    var rej = rows.filter(function (r) { return !r.accepted; });
    var locked = (res.locked || []).indexOf(sys) >= 0;
    var trials = rows.reduce(function (n, r) { return n + (Number(r.trials) || 0); }, 0);
    var delta = acc.reduce(function (n, r) { return n + (Number(r.delta) || 0); }, 0);
    var head = '<div class="cmb-sysres-head"><span class="cmb-sysres-ic">' + icon(SYS_ICON[sys] || 'spark') + '</span><b>' + esc(SYS_LABEL[sys] || sys) + '</b>' +
      (locked ? '<span class="badge">已锁定</span>' : acc.length ? '<span class="badge badge-ok">采用 ' + acc.length + ' 次</span>' : '<span class="badge">未采用</span>') +
      (!locked && trials ? '<span class="cmb-sysres-trial muted">' + DL.fmtInt(trials) + ' 次候选试算</span>' : '') +
      (!locked && acc.length ? '<span class="cmb-sysres-delta up-text">+' + DL.fmtWan(delta) + '</span>' : '') +
      '</div>';
    var body = '';
    if (locked) {
      body += '<p class="cmb-sysres-empty">本次锁定：保留起始配置，未被求解器改动。</p>';
    } else if (!rows.length) {
      body += '<p class="cmb-sysres-empty">本次没有该系统的执行记录。</p>';
    } else {
      acc.forEach(function (r) {
        var ch = Array.isArray(r.changes) ? r.changes : [];
        body += '<div class="cmb-chg"><div class="cmb-chg-meta"><span class="badge badge-ok">采用</span><span class="muted">' + esc(r.label || '') + ' · ' + DL.fmtInt(r.trials || 0) + ' 次试算 · Δ ' + DL.fmtSignedWan(r.delta || 0) + '（累计 ' + DL.fmtWan(r.dps || 0) + '）</span></div>' +
          (ch.length ? '<ul class="cmb-chg-list">' + ch.map(function (line) { return '<li>' + esc(line) + '</li>'; }).join('') + '</ul>' : '<p class="cmb-sysres-empty">未给出字段级差异（改动已生效于结果配置）。</p>') + '</div>';
      });
      if (rej.length) {
        var rejTrials = rej.reduce(function (n, r) { return n + (Number(r.trials) || 0); }, 0);
        body += '<details class="cmb-rej"><summary>尝试过但未采用：' + rej.length + ' 次' + (rejTrials ? ' · 共 ' + DL.fmtInt(rejTrials) + ' 次候选试算' : '') + '（没有可采纳的正收益）</summary><div class="cmb-rej-body">' +
          rej.map(function (r) {
            var ch = Array.isArray(r.changes) ? r.changes : [];
            return '<div class="cmb-rej-row"><div class="cmb-chg-meta"><span class="badge">未采用</span><span class="muted">' + esc(r.label || '') + ' · ' + DL.fmtInt(r.trials || 0) + ' 次试算 · Δ ' + DL.fmtSignedWan(r.delta || 0) + '</span></div>' +
              (ch.length ? '<ul class="cmb-chg-list">' + ch.map(function (line) { return '<li>' + esc(line) + '</li>'; }).join('') + '</ul>' : '') + '</div>';
          }).join('') + '</div></details>';
      }
      if (!acc.length && rejTrials === 0 && rej.length === 1) {
        body += '<p class="cmb-sysres-empty">该轮没有运行或没有可优化项（0 次试算）——例如起始方案缺少该系统所需的逐件数据。其余系统不受影响。</p>';
      } else if (!acc.length) {
        body += '<p class="cmb-sysres-empty">本轮没有可采纳的正收益改动：保留起始配置。</p>';
      }
    }
    return '<div class="cmb-sysres' + (locked ? ' is-locked' : '') + '" data-cmb-sysres="' + sys + '">' + head + body + '</div>';
  }
  /* ====================== ⑤ 对比 / 贡献 / 约束结果 / ⑥ 复现 ====================== */
  function shortHash(s) {
    s = String(s || '');
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ('00000000' + (h >>> 0).toString(16)).slice(-8);
  }
  function computeContrib(res) {
    var C = window.ComboSolver, M = DL.model;
    if (!C || typeof C.score !== 'function' || !res || !res.cfg || !res.startCfg) return null;
    var start = res.startCfg, end = res.cfg;
    var dur = Math.max(1, Number((res.opts && res.opts.duration) || 20));
    var base = Number(res.liteDps);
    if (!Number.isFinite(base)) return null;
    function score(cfg) {
      try { return Number(C.score(clone(cfg), dur)); } catch (e) { return null; }
    }
    var items = [], parts = [];
    try {
      var sStart = (start.gearBuild && start.gearBuild.slots) || [];
      var sEnd = (end.gearBuild && end.gearBuild.slots) || [];
      for (var i = 0; i < sEnd.length; i++) {
        var a = sStart[i], b = sEnd[i];
        if (JSON.stringify(a || null) === JSON.stringify(b || null)) continue;
        var trial = clone(end);
        if (!trial.gearBuild || !Array.isArray(trial.gearBuild.slots)) continue;
        trial.gearBuild.slots[i] = a ? clone(a) : null;
        if (typeof C.legsOfBuild === 'function') {
          try { trial.legendaries = C.legsOfBuild(trial.gearBuild, end.classKey || end.cls || (DL.App && DL.App.state && DL.App.state.cls)); } catch (e) { /* ignore */ }
        }
        var sc = score(trial);
        if (sc == null) continue;
        var d = base - sc;
        var def = M.EQ_DEFS && M.EQ_DEFS[i];
        items.push({ key: (def && def.key) || ('slot' + i), name: (def && def.name) || ('槽 ' + (i + 1)), delta: d, pct: base > 0 ? d / base * 100 : 0 });
      }
      var partsDef = [
        ['skills', '技能配置'],
        ['talents', '天赋页'],
        ['runes', '符文页'],
        ['gems', '宝石镶嵌'],
        ['minion', '仆从配置']
      ];
      partsDef.forEach(function (pair) {
        var k = pair[0], label = pair[1];
        var changed;
        if (k === 'minion') changed = ['minionId', 'minionLevel', 'minionReins', 'minionSynergy', 'minionGearBuild'].some(function (kk) { return JSON.stringify(start[kk]) !== JSON.stringify(end[kk]); });
        else if (k === 'runes') changed = JSON.stringify(start.runes) !== JSON.stringify(end.runes) || JSON.stringify(start.runeSlots) !== JSON.stringify(end.runeSlots) || JSON.stringify(start.equippedSets) !== JSON.stringify(end.equippedSets);
        else changed = JSON.stringify(start[k]) !== JSON.stringify(end[k]);
        if (!changed) return;
        var trial = clone(end);
        if (k === 'minion') {
          ['minionId', 'minionLevel', 'minionReins', 'minionSynergy', 'minionGearBuild'].forEach(function (kk) { if (start[kk] === undefined) delete trial[kk]; else trial[kk] = clone(start[kk]); });
        } else if (k === 'runes') {
          ['runes', 'runeSlots', 'equippedSets'].forEach(function (kk) { if (start[kk] === undefined) delete trial[kk]; else trial[kk] = clone(start[kk]); });
        } else if (start[k] === undefined) delete trial[k]; else trial[k] = clone(start[k]);
        var sc = score(trial);
        if (sc == null) return;
        var d = base - sc;
        parts.push({ key: k, type: 'system', name: label, delta: d, pct: base > 0 ? d / base * 100 : 0 });
      });
    } catch (e) { return null; }
    items.sort(function (x, y) { return Math.abs(y.delta) - Math.abs(x.delta); });
    parts.sort(function (x, y) { return Math.abs(y.delta) - Math.abs(x.delta); });
    return { base: base, itemCount: items.length, partCount: parts.length, items: items.slice(0, 10), parts: parts.slice(0, 10), duration: dur };
  }
  function conResultOf(res) {
    var out = { pins: [], conflicts: [], total: 0, ok: true };
    try {
      if (!window.DLDecide || !res || !res.cfg) return out;
      var M = DL.model;
      var st = M.stateFromCfg ? M.stateFromCfg(clone(res.cfg)) : null;
      if (!st) return out;
      var ck = DL.Decide.check(st, {});
      out.conflicts = ck.conflicts || [];
      out.pins = (ck.pins || []).filter(function (p) { return p.kind !== 'system'; });
      out.total = out.pins.length;
      out.ok = !out.conflicts.length && out.pins.every(function (p) { return p.ok; });
    } catch (e) { out.error = msgOf(e); out.ok = false; }
    return out;
  }
  function itemDiffHtml(res) {
    var a = res.startCfg && res.startCfg.gearBuild, b = res.cfg && res.cfg.gearBuild;
    if (!a || !b || !Array.isArray(a.slots) || !Array.isArray(b.slots)) return '';
    var M = DL.model, lines = [];
    for (var i = 0; i < b.slots.length; i++) {
      var x = a.slots[i] || {}, y = b.slots[i] || {};
      if (!y || !Object.keys(y).length) continue;
      var parts = [];
      if (JSON.stringify(x.main || []) !== JSON.stringify(y.main || [])) parts.push('主词条 ' + ((x.main || []).join(' / ') || '空') + ' → ' + ((y.main || []).join(' / ') || '空'));
      if (JSON.stringify(x.secondary || []) !== JSON.stringify(y.secondary || [])) parts.push('副词条 ' + ((x.secondary || []).join(' / ') || '空') + ' → ' + ((y.secondary || []).join(' / ') || '空'));
      if ((x.leg || '') !== (y.leg || '')) parts.push('传奇 ' + (x.leg ? ((M.legendaryById(x.leg) || {}).name || x.leg) : '无') + ' → ' + (y.leg ? ((M.legendaryById(y.leg) || {}).name || y.leg) : '无'));
      if (x.rarity !== y.rarity || x.ilvl !== y.ilvl) parts.push('品质/装分 ' + (x.rarity || '?') + ' ' + (x.ilvl || '?') + ' → ' + (y.rarity || '?') + ' ' + (y.ilvl || '?'));
      if (!parts.length) continue;
      lines.push((M.EQ_DEFS[i] && M.EQ_DEFS[i].name || ('槽 ' + (i + 1))) + '：' + parts.join('；'));
    }
    if (!lines.length) return '';
    return '<div class="cmb-itemdiff"><b>逐件配置差异（起点 → 结果）：</b><ul>' + lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul></div>';
  }
  function vsNowHtml(res, state, m, scDiff) {
    if (!m.full) return '';
    var nowDps = (DL.App && DL.App.res && DL.App.res.r) ? Number(DL.App.res.r.dps) : null;
    if (nowDps == null || !Number.isFinite(nowDps)) return '';
    if (scDiff && scDiff.length) return '<div class="cmb-vs-now is-scene-diff">' + icon('alert') + ' <span>当前方案与求解起点的<b>场景不同</b>（' + esc(scDiff.map(function (d) { return d.label + ' ' + d.from + '→' + d.to; }).join('，')) + '）：<b>不作差</b>；场景对齐后再比较。</span></div>';
    var dv = nowDps - m.end;
    var dvPct = m.end > 0 ? dv / m.end * 100 : 0;
    return '<div class="cmb-vs-now"><span>当前方案（同场景）<b>' + DL.fmtWan(nowDps) + '</b></span><span>结果 <b>' + DL.fmtWan(m.end) + '</b></span><span>应用后变化 <b class="' + (dv >= 0 ? 'up-text' : 'down-text') + '">' + DL.fmtSignedWan(dv) + '（' + DL.fmtPct(dvPct, 2, true) + '）</b></span></div>';
  }
  function contribHtml(res) {
    var c = res.contrib;
    var h = '<section class="glass opt-block cmb-block cmb-contrib-block">' +
      '<h3 class="card-h">' + icon('chart') + ' 逐件贡献（每件装备 / 每系统回退到求解起点后的轻量 DPS 差） <span class="card-h-sub">含联动，单件之和不一定等于总提升</span></h3>';
    if (!c || (!c.items.length && !c.parts.length)) {
      h += '<p class="card-note">本次没有可量化的逐件改动（改动为 0，或评分函数不可用）。</p></section>';
      return h;
    }
    var rows = c.items.concat(c.parts).sort(function (x, y) { return Math.abs(y.delta) - Math.abs(x.delta); }).slice(0, 10);
    h += '<details class="cmb-contrib" data-cmb="contrib"><summary>展开逐件贡献前 ' + rows.length + '（共 ' + (c.itemCount + c.partCount) + ' 项有改动；轻量 ' + DL.fmtInt(c.duration) + 's 口径）</summary>' +
      '<div class="cmb-contrib-list">' + rows.map(function (r, i) {
        return '<div class="cmb-contrib-row"><span class="cmb-contrib-rank">#' + (i + 1) + '</span><span class="cmb-contrib-name">' + esc(r.name) + (r.type === 'system' ? ' <span class="badge">系统整体</span>' : '') + '</span><span class="cmb-contrib-delta ' + (r.delta >= 0 ? 'up-text' : 'down-text') + '">' + DL.fmtSignedWan(r.delta) + '</span><span class="muted">' + DL.fmtPct(r.pct, 2, true) + '</span></div>';
      }).join('') + '</div></details></section>';
    return h;
  }
  function conResultHtml(res) {
    var c = res.con;
    if (!c) return '';
    if (!c.pins.length && !c.conflicts.length) {
      return '<section class="glass opt-block cmb-block cmb-con-result"><h3 class="card-h">' + icon('lock') + ' 约束满足情况 <span class="card-h-sub">求解时的铆定约束</span></h3><p class="card-note">本次求解没有铆定项（只有系统锁定/全部参与）；结果未违反任何用户约束。</p></section>';
    }
    var h = '<section class="glass opt-block cmb-block cmb-con-result"><h3 class="card-h">' + icon('lock') + ' 约束满足情况 <span class="card-h-sub">' + (c.ok ? '全部满足' : '存在未满足项') + '</span></h3><ul class="con-reslist" data-con-reslist>';
    c.pins.forEach(function (p) {
      h += '<li class="con-resitem ' + (p.ok ? 'is-ok' : 'is-bad') + '"><span class="con-ico">' + (p.ok ? '✓' : '✗') + '</span><span>' + esc(p.label) + '</span><span class="con-tag ' + (p.ok ? 'is-ok' : 'is-bad') + '">' + (p.ok ? '已满足' : '未满足') + '</span></li>';
    });
    c.conflicts.forEach(function (cf) { h += '<li class="con-resitem is-bad"><span class="con-ico">✗</span><span>' + esc(cf.msg) + '</span><span class="con-tag is-bad">冲突</span></li>'; });
    if (c.error) h += '<li class="con-resitem is-bad"><span>约束核对异常：' + esc(c.error) + '</span></li>';
    h += '</ul></section>';
    return h;
  }
  function reproHtml(res) {
    var D = window.DESKRAWL_DATA || {}, V = D.VERSION || {};
    var dataVer = [V.game || V.name || '', V.patch || '', V.version || V.buildId || V.date || ''].filter(Boolean).join(' · ') || '见 engine/data.js 的 VERSION';
    var csVer = (C && (C.VERSION || C.version)) || '见 engine/combo-solver.js（交替坐标上升 / 枚举贪心）';
    var seedTxt = res.seed != null ? String(res.seed) : '无随机种子（模拟与搜索确定，同一输入重跑得同一结果）';
    var dur = DL.fmtInt((res.startCfg && res.startCfg.duration) || 60);
    var snapshot = '';
    try { snapshot = JSON.stringify(res.startCfg || {}); } catch (e) { snapshot = '{}'; }
    var sigStart = shortHash(res.startSig || snapshot), sigRes = shortHash(JSON.stringify(res.cfg || {}));
    return '<section class="glass opt-block cmb-block cmb-repro" data-cmb="repro">' +
      '<h3 class="card-h">' + icon('save') + ' ⑥ 复现信息 <span class="card-h-sub">同一输入 + 同一版本 → 同一结果</span></h3>' +
      '<div class="cmb-repro-grid">' +
        '<div><span class="muted">数据版本</span><b data-repro="data">' + esc(dataVer) + '</b></div>' +
        '<div><span class="muted">引擎 / 求解器</span><b data-repro="engine">Engine.simulate · ComboSolver（' + esc(csVer) + '）</b></div>' +
        '<div><span class="muted">轮次 / 场景时长</span><b>' + DL.fmtInt(res.rounds || 0) + ' 轮 × ' + DL.fmtInt((res.unlock || []).length) + ' 系统 · 全量复核 duration=' + dur + 's，轮内轻量 duration=' + DL.fmtInt((res.opts && res.opts.duration) || 20) + 's</b></div>' +
        '<div><span class="muted">随机种子</span><b data-repro="seed">' + esc(seedTxt) + '</b></div>' +
        '<div><span class="muted">起点快照签名</span><b><code data-repro="start-sig">' + sigStart + '</code> · 结果签名 <code data-repro="result-sig">' + sigRes + '</code></b></div>' +
        '<div><span class="muted">参与 / 锁定系统</span><b>' + esc((res.unlock || []).map(function (s) { return SYS_LABEL[s] || s; }).join(' / ') || '—') + (res.locked && res.locked.length ? ' ｜ 锁定：' + esc(res.locked.map(function (s) { return SYS_LABEL[s] || s; }).join(' / ')) : '') + '</b></div>' +
      '</div>' +
      '<div class="cmb-repro-acts"><button type="button" class="btn btn-sm" data-action="combo-copy-repro">复制复现信息</button><span class="muted">复现步骤：保留同一份方案快照（起点 JSON）→ 同一组参与系统 / 轮数 / 场景 → 再点开始求解；求解器无随机分支。</span></div>' +
      '<details class="cmb-repro-json-wrap"><summary>展开起点输入快照 JSON（' + DL.fmtInt(snapshot.length) + ' 字符）</summary><pre class="cmb-repro-json">' + esc(snapshot) + '</pre></details>' +
      '</section>';
  }
  function resultHtml(res, state, running) {
    var m = metricsOf(res);
    var sigNow = state ? sigOf(state) : '';
    var sameApplied = STORE.applied && STORE.appliedSig && STORE.appliedSig === sigNow;
    var sameStart = !!res.startSig && res.startSig === sigNow;
    var stale = !!sigNow && !!res.startSig && res.startSig !== sigNow && !sameApplied;
    var full = m.full;
    var liteGain = gainPct(res.liteStart, res.liteDps);
    var appliedBadge = sameApplied ? ' <span class="badge badge-ok">已应用到当前方案</span>' : '';
    var oldLabel = running ? '上一次完成的结果（本次求解完成后替换）' : (STORE.status === 'stopped' ? '上一次完成的结果（本次已停止，未覆盖它）' : '');
    var btns = '';
    if (!running) {
      if (!sameApplied) btns += '<button type="button" class="btn btn-primary" data-action="combo-apply" data-fk="combo-apply">' + icon('check') + ' ' + (STORE.undo && STORE.applied ? '重新应用到当前方案' : '一键应用到当前方案') + '</button>';
      if (STORE.undo) btns += '<button type="button" class="btn btn-ghost" data-action="combo-undo" data-fk="combo-undo">' + icon('undo') + ' 撤销应用（恢复应用前方案）</button>';
    }
    var applyNote = '';
    if (sameApplied) applyNote = '<div class="opt-applied-note">' + icon('check') + ' 已应用到当前方案，可撤销恢复应用前的完整快照；<button type="button" class="linkbtn" data-action="goto" data-href="#/diagnose/overview" data-fk="combo-go-diag">去诊断台复核总览 →</button></div>';
    else if (stale) applyNote = '<div class="cmb-stale" role="note">' + icon('alert') + ' <span>当前方案与开始求解时的快照不同（求解开始后方案被改动过，或应用后又编辑了）。本结果对应<b>开始时的快照</b>；点「一键应用」会把结果里的技能 / 装备词条 / 宝石 / 仆从 / 天赋 / 符文回写到当前方案并覆盖这些字段，应用前会保留当前快照用于撤销。</span></div>';
    else if (STORE.undo) applyNote = '<div class="opt-applied-note">' + icon('info') + ' 当前方案已不是上一次应用后的状态；仍可撤销上一次应用（恢复应用前的完整快照），或重新应用本结果。</div>';
    var fullNote = full
      ? '三个大数字为全量模拟复核（与诊断台同口径，duration = ' + DL.fmtInt((res.startCfg && res.startCfg.duration) || 60) + 's，含事件 / 状态轴）；轮内决策与「提升」判断只看轻量模拟：起始 ' + DL.fmtWan(res.liteStart) + ' → 结果 ' + DL.fmtWan(res.liteDps) + '（' + DL.fmtPct(liteGain, 2, true) + '）。两者口径不同、不要求逐位一致。'
      : '全量复核未完成（' + esc(res.fullError || '未知原因') + '），下方三数字暂时退回轻量口径，仅供参考；应用前建议重新求解或到诊断台复核。';
    var scDiff = [];
    try { if (state && window.DLDecide) scDiff = DL.Decide.scenarioDiff(DL.model.buildCfg(state), res.startCfg); } catch (e) { scDiff = []; }
    var scStaleHtml = (stale && scDiff.length) ? '<div class="cmb-scenario-stale" role="note">' + icon('alert') + ' <span>场景已变 · 结果基于旧场景：' + esc(scDiff.map(function (d) { return d.label + ' ' + d.from + '→' + d.to; }).join('，')) + '。ΔDPS 只对开始求解时的场景成立；请恢复旧场景或重新求解后再应用 / 对比。</span></div>' : '';
    var vsHtml = vsNowHtml(res, state, m, scDiff);
    var itemDiff = itemDiffHtml(res);
    var compareBlock = '<section class="glass opt-block cmb-block cmb-compare"><h3 class="card-h">' + icon('compare') + ' ⑤ 对比：结果 vs 当前方案 / 起点 <span class="card-h-sub">同场景才作差；场景不同只给双方数值</span></h3>' +
      (vsHtml || '<p class="card-note">当前方案暂无 DPS，无法对比。</p>') +
      (itemDiff || '<p class="card-note">起点 → 结果没有逐件装备配置差异。</p>') +
      '</section>';
    var compareAndContrib = compareBlock + contribHtml(res);
    return '<div class="glass opt-result cmb-result"' + (running ? ' data-cmb="old-result"' : '') + '>' +
      '<div class="opt-res-top cmb-res-top"><div class="cmb-res-main">' +
        '<p class="eyebrow">' + (oldLabel ? esc(oldLabel) + ' · ' : '') + '组合最优结果 · ' + DL.fmtInt(res.rounds || 0) + ' 轮 × ' + DL.fmtInt((res.unlock || []).length) + ' 系统 · ' + DL.fmtInt(res.trials || 0) + ' 次候选试算 · 耗时 ' + DL.fmtNum((res.elapsedMs || 0) / 1000, 1) + 's</p>' +
        '<h2>' + icon('check') + ' 全系统组合结果 <span class="badge badge-warn">高质量近似 · 非严格全局最优</span>' + appliedBadge + '</h2>' +
        threeHtml(m.start, m.end, m.gain, full) +
        '<p class="card-note cmb-gain-note">' + icon('info') + ' ' + fullNote + '</p>' +
      '</div><div class="opt-res-btns cmb-res-btns">' + btns + '</div></div>' +
      applyNote +
      scStaleHtml +
      ((res.unlock || []).length < SYSTEMS.length ? '<p class="card-note">' + icon('lock') + ' 本次锁定系统：' + esc((res.locked || []).map(function (s) { return SYS_LABEL[s] || s; }).join(' / ')) + '（保留起始配置，未被改动）。</p>' : '') +
      conResultHtml(res) +
      '<div class="cmb-blocks">' +
        '<section class="glass opt-block cmb-block"><h3 class="card-h">' + icon('compare') + ' 每系统差异 <span class="card-h-sub">只列被优化系统的配置改动；未采用项收在折叠里</span></h3><div class="cmb-sysres-grid">' + SYSTEMS.map(function (sys) { return sysCardHtml(sys, res); }).join('') + '</div></section>' +
        compareAndContrib +
        reproHtml(res) +
        '<section class="glass opt-block cmb-block"><h3 class="card-h">' + icon('info') + ' 方法、口径与边界</h3><ul class="opt-limits cmb-limits">' +
          '<li><b>近似而非最优：</b>' + esc(res.note || '交替坐标上升的近似最优解，非严格全局最优。') + '</li>' +
          '<li><b>起点与范围：</b>以开始时的整套方案为起点；装备只动随机词缀与传奇身份（不动稀有度 / 装分 / 卸下位 / 部位自带主词条），符文按满级 L6 搜索；巅峰不在求解范围内，也没有巅峰入口。</li>' +
          '<li><b>耗时：</b>共 ' + DL.fmtInt(res.trials || 0) + ' 次候选试算、' + DL.fmtInt(res.yields || 0) + ' 次生成器让出，用时 ' + DL.fmtNum((res.elapsedMs || 0) / 1000, 1) + 's（本机完成，无网络请求）。改方案 / 改场景 / 改开关后请重新求解，旧结果不会自动更新。</li>' +
          '<li><b>历史轨迹：</b>下面折叠里是生成器逐步 yield 的轮次日志；每系统的采用 / 未采用与字段 diff 见上方卡片。</li>' +
        '</ul>' +
        '<details class="cmb-log-details"><summary>' + icon('list') + ' 轮次日志（' + (res.log || []).length + ' 行，按时间顺序）</summary>' + logWrap(res.log || [], false) + '</details>' +
        '</section>' +
      '</div>' +
      '</div>';
  }

  /* ============================ 求解生命周期 ============================ */
  function start() {
    var App = DL.App;
    if (STORE.status === 'running') return;
    if (!App || !App.state) { DL.toast('当前没有方案状态，无法求解', 'bad'); return; }
    if (!C || typeof C.solveComboGen !== 'function') { DL.toast('组合求解器未加载（ComboSolver 缺失）', 'bad'); return; }
    var unlock = unlockList();
    if (!unlock.length) { DL.toast('至少打开一个系统才能求解（当前全部锁定）', 'warn'); return; }
    STORE.constraintError = '';
    if (window.DLDecide) {
      var ck0 = DL.Decide.check(App.state, {});
      if (!ck0.ok) {
        STORE.constraintError = '约束冲突 ' + ck0.conflicts.length + ' 项，已拦下求解：' + ck0.conflicts.map(function (c) { return c.msg; }).join('；');
        renderAll();
        DL.toast('约束清单存在冲突，已拦下求解：' + ck0.conflicts[0].msg, 'bad');
        return;
      }
    }
    var locked = lockedList();
    var rounds = Math.max(1, Math.min(3, Number(STORE.rounds) || 2));
    var cfg;
    try { cfg = buildCfgFromState(App.state); } catch (e) { DL.toast('无法构建求解配置：' + msgOf(e), 'bad'); return; }
    var runPinned = [];
    if (window.DLDecide) {
      try {
        var ck1 = DL.Decide.check(App.state, {});
        var realPins = (ck1.pins || []).filter(function (p) { return p.kind !== 'system'; });
        if (realPins.length) {
          var sealed = DL.Decide.sealState(App.state, ck1.pins);
          if (sealed.unsatisfied && sealed.unsatisfied.length) {
            STORE.constraintError = '铆定项无法落地：' + sealed.unsatisfied.map(function (p) { return p.label; }).join('、') + '；请解除或调整约束后再求解';
            renderAll();
            DL.toast('铆定项无法落地，已拦下求解', 'bad');
            return;
          }
          cfg = buildCfgFromState(sealed.state);
          runPinned = realPins;
          sealed.systemLocked.forEach(function (s) { var ui = unlock.indexOf(s); if (ui >= 0) unlock.splice(ui, 1); if (locked.indexOf(s) < 0) locked.push(s); });
          if (!unlock.length) {
            STORE.constraintError = '所有打开的系统都含铆定项而被锁定，没有可优化系统；请解除部分约束，或打开其它系统';
            renderAll();
            DL.toast('铆定约束锁住了全部参与系统，未开始求解', 'warn');
            return;
          }
        }
      } catch (e) { STORE.constraintError = '约束落地失败：' + msgOf(e); renderAll(); DL.toast('约束落地失败：' + msgOf(e), 'bad'); return; }
    }
    var duration = Math.max(10, Math.min(20, Number(cfg.duration) || 20));
    var gen;
    try {
      gen = C.solveComboGen({ cfg: clone(cfg), unlock: unlock.slice(), locked: locked.slice(), rounds: rounds, duration: duration });
    } catch (e) {
      STORE.error = msgOf(e); STORE.status = 'error';
      renderAll();
      DL.toast('无法启动组合求解：' + msgOf(e), 'bad');
      return;
    }
    var run = {
      gen: gen, opts: { unlock: unlock, locked: locked, rounds: rounds, duration: duration },
      pinned: runPinned,
      startCfg: clone(cfg), startSig: sigOf(App.state), startedAt: Date.now(),
      startDps: null, dps: null, prevStepDps: null, frac: 0, note: '准备中…', stage: '', lastStage: '',
      doneSteps: 0, totalSteps: rounds * unlock.length, trials: 0, yields: 0,
      log: [], logDirty: false, lastPaint: nowMs(), elapsedMs: 0, timer: 0
    };
    STORE.job = run; STORE.status = 'running'; STORE.partial = null; STORE.error = '';
    STORE.log = run.log;
    logPush(run, { kind: 'info', text: '开始全系统组合最优：' + unlock.map(function (s) { return SYS_LABEL[s] || s; }).join(' / ') + ' · ' + rounds + ' 轮 × ' + unlock.length + ' 系统 · duration ' + duration + 's（轮内轻量模拟）' });
    if (runPinned.length) logPush(run, { kind: 'info', text: '已消费 ' + runPinned.length + ' 条铆定约束：' + runPinned.map(function (p) { return p.label; }).join('、') + '；对应系统自动锁定不参与搜索，结果保证保留这些项。' });
    try {
      var first = gen.next();
      if (first.done) { finish(run, first.value); return; }
      handleYield(run, first.value);
    } catch (e) { fail(run, e); return; }
    if (STORE.job !== run) return;
    renderAll();
    schedule(run, 0);
  }
  function schedule(run, ms) {
    if (STORE.job !== run) return;
    run.timer = setTimeout(function () { pump(run); }, ms);
  }
  function handleYield(run, v) {
    v = v || {};
    run.yields += 1;
    if (run.startDps == null) { run.startDps = Number(v.dps) || 0; run.prevStepDps = run.startDps; run.dps = run.startDps; }
    if (v.dps != null && Number.isFinite(Number(v.dps))) run.dps = Number(v.dps);
    if (Number.isFinite(Number(v.frac))) run.frac = Math.max(0, Math.min(1, Number(v.frac)));
    run.note = v.note || run.note || '';
    var label = v.stage || '';
    if (label && label !== run.lastStage) {
      run.lastStage = label;
      run.stage = label;
      logPush(run, { kind: 'step', text: '开始 · ' + label + '（第 ' + (run.doneSteps + 1) + ' / ' + run.totalSteps + ' 步）' });
    }
    /* 一个系统的完成 yield：note 以「完成」结尾、stage 为系统标签；同一阶段只记一次 */
    var doneKey = label + '|完成';
    if (/完成\s*$/.test(run.note || '') && label && !run.logKeys) {
      run.logKeys = {};
    }
    if (/完成\s*$/.test(run.note || '') && label && run.logKeys && !run.logKeys[doneKey]) {
      run.logKeys[doneKey] = 1;
      run.doneSteps += 1;
      var delta = run.dps - (run.prevStepDps == null ? run.startDps : run.prevStepDps);
      run.prevStepDps = run.dps;
      run.stage = label;
      logPush(run, { kind: 'done', text: label + ' 完成 · 轻量 DPS ' + DL.fmtWan(run.dps || 0) + '（Δ ' + DL.fmtSignedWan(delta) + '）' });
    }
  }
  function pump(run) {
    if (STORE.job !== run || STORE.status !== 'running') return;
    run.timer = 0;
    var t0 = nowMs();
    while (nowMs() - t0 < SLICE_MS) {
      var r;
      try { r = run.gen.next(); } catch (e) { fail(run, e); return; }
      if (r.done) { finish(run, r.value); return; }
      handleYield(run, r.value);
      if (nowMs() - run.lastPaint >= PAINT_MS) {
        run.elapsedMs = Date.now() - run.startedAt;
        paint(run, false);
      }
    }
    if (STORE.job !== run) return;
    run.elapsedMs = Date.now() - run.startedAt;
    if (nowMs() - run.lastPaint >= 40) paint(run, false);
    else run.logDirty = run.logDirty; /* 日志留到下一次节流刷新 */
    schedule(run, 0);
  }
  function paint(run, force) {
    var root = rootEl();
    if (!root) { if (force) run.lastPaint = nowMs(); return; }
    var live = root.querySelector('[data-cmb="live"]');
    if (!live) { run.lastPaint = nowMs(); return; }
    var t = nowMs();
    if (!force && t - run.lastPaint < 40) return;
    run.lastPaint = t;
    run.elapsedMs = Date.now() - run.startedAt;
    var gain = gainPct(run.startDps, run.dps);
    var pct = Math.max(0, Math.min(1, run.frac || 0)) * 100;
    setText(live, 'stage', run.stage || '准备中…');
    setText(live, 'cur', DL.fmtWan(run.dps || 0));
    setText(live, 'start', DL.fmtWan(run.startDps || 0));
    setText(live, 'gain', DL.fmtPct(gain, 2, true));
    setText(live, 'steps', (run.doneSteps || 0) + ' / ' + run.totalSteps);
    setText(live, 'pct', pct.toFixed(1) + '%');
    setText(live, 'elapsed', DL.fmtNum((run.elapsedMs || 0) / 1000, 1) + 's');
    setText(live, 'note', run.note || '');
    var bar = live.querySelector('[data-cmb="bar"]');
    if (bar) bar.style.width = pct.toFixed(2) + '%';
    var pb = live.querySelector('[role="progressbar"]');
    if (pb) pb.setAttribute('aria-valuenow', String(Math.round(pct)));
    var logEl = live.querySelector('[data-cmb="log"]');
    if (logEl && run.logDirty) {
      logEl.innerHTML = logHtml(run.log);
      run.logDirty = false;
      logEl.scrollTop = logEl.scrollHeight;
    }
  }
  function finish(run, value) {
    if (STORE.job !== run) return;
    if (run.timer) { clearTimeout(run.timer); run.timer = 0; }
    run.elapsedMs = Date.now() - run.startedAt;
    var res = value || {};
    var cfg = res.cfg;
    if (!cfg || typeof cfg !== 'object') { fail(run, new Error('求解器结束但未返回可回写的配置')); return; }
    var startCfg = run.startCfg;
    var dur = Math.max(1, Number(startCfg.duration) || 60);
    var fullStart = null, fullEnd = null, fullErr = '';
    var E = window.Engine;
    if (E && typeof E.simulate === 'function') {
      try { fullStart = E.simulate(clone(startCfg), { duration: dur }); } catch (e) { fullErr = '起始全量复核失败：' + msgOf(e); }
      try { fullEnd = E.simulate(clone(cfg), { duration: dur }); } catch (e) { fullErr = (fullErr ? fullErr + '；' : '') + '结果全量复核失败：' + msgOf(e); }
    } else {
      fullErr = 'Engine 不可用';
    }
    STORE.result = {
      cfg: clone(cfg), startCfg: clone(startCfg),
      liteStart: Number(res.startDps != null ? res.startDps : run.startDps) || 0,
      liteDps: Number(res.dps != null ? res.dps : run.dps) || 0,
      gainPct: Number.isFinite(Number(res.gainPct)) ? Number(res.gainPct) : gainPct(res.startDps, res.dps),
      fullStartDps: fullStart && Number.isFinite(Number(fullStart.dps)) ? Number(fullStart.dps) : null,
      fullDps: fullEnd && Number.isFinite(Number(fullEnd.dps)) ? Number(fullEnd.dps) : null,
      fullStartTotal: fullStart ? Number(fullStart.total) || 0 : null,
      fullTotal: fullEnd ? Number(fullEnd.total) || 0 : null,
      fullError: fullErr,
      unlock: (res.unlock || run.opts.unlock || []).slice(),
      locked: (res.locked || run.opts.locked || []).slice(),
      rounds: Number(res.rounds || run.opts.rounds) || 0,
      history: Array.isArray(res.history) ? clone(res.history) : [],
      trials: Number(res.trials) || 0,
      yields: run.yields,
      approximate: res.approximate !== false,
      note: res.note || '',
      opts: clone(run.opts),
      elapsedMs: run.elapsedMs,
      log: run.log.slice(),
      startSig: run.startSig,
      finishedAt: Date.now()
    };
    STORE.result.pinned = clone(run.pinned || []);
    STORE.result.con = conResultOf(STORE.result);
    STORE.result.contrib = computeContrib(STORE.result);
    STORE.job = null;
    STORE.status = 'done';
    STORE.applied = false;
    STORE.appliedSig = '';
    STORE.log = STORE.result.log;
    logPush(run, { kind: 'done', text: '全部完成：共 ' + run.totalSteps + ' 步 · ' + DL.fmtInt(STORE.result.trials) + ' 次候选试算 · 耗时 ' + DL.fmtNum(run.elapsedMs / 1000, 1) + 's' });
    STORE.result.log = run.log.slice();
    renderAll();
    var m = metricsOf(STORE.result);
    DL.toast('组合最优完成：' + DL.fmtWan(m.start) + ' → ' + DL.fmtWan(m.end) + '（' + DL.fmtPct(m.gain, 2, true) + '）' + (m.full ? '' : ' · 全量复核失败，见结果区'), 'ok');
  }
  function fail(run, err) {
    if (STORE.job !== run) return;
    if (run.timer) { clearTimeout(run.timer); run.timer = 0; }
    run.elapsedMs = Date.now() - run.startedAt;
    STORE.job = null;
    STORE.status = 'error';
    STORE.error = msgOf(err);
    STORE.partial = null;
    STORE.log = run.log;
    renderAll();
    DL.toast('组合求解失败：' + msgOf(err), 'bad');
  }
  function stop() {
    if (STORE.status !== 'running' || !STORE.job) return;
    var run = STORE.job;
    if (run.timer) { clearTimeout(run.timer); run.timer = 0; }
    run.elapsedMs = Date.now() - run.startedAt;
    logPush(run, { kind: 'warn', text: '已停止：保留已完成 ' + (run.doneSteps || 0) + ' / ' + run.totalSteps + ' 步与当前进度（未完成，不可回写）' });
    STORE.partial = {
      startDps: run.startDps || 0, dps: run.dps || 0, gainPct: gainPct(run.startDps, run.dps),
      frac: run.frac || 0, note: run.note || '', stage: run.stage || '',
      doneSteps: run.doneSteps || 0, totalSteps: run.totalSteps || 0,
      elapsedMs: run.elapsedMs, log: run.log.slice(), opts: clone(run.opts), stoppedAt: Date.now()
    };
    STORE.job = null;
    STORE.status = 'stopped';
    STORE.log = run.log;
    renderAll();
    DL.toast('已停止求解：保留当前进度与日志' + (STORE.result ? '；上一次完整结果仍可用' : ''), 'info');
    DL.announce('组合最优已停止，保留部分进度');
  }

  /* ============================ 应用 / 撤销 ============================ */
  function applyResult(state) {
    if (STORE.status === 'running') { DL.toast('求解进行中，请先等待完成或停止', 'warn'); return; }
    var res = STORE.result;
    if (!res || !res.cfg) { DL.toast('没有可应用的完整结果', 'warn'); return; }
    if (!state) state = DL.App && DL.App.state;
    if (!state) return;
    var doApply = function () {
      var snap = clone(state);
      writeCfgToState(state, clone(res.cfg));
      STORE.undo = snap;
      STORE.applied = true;
      STORE.appliedSig = sigOf(state);
      var App = DL.App;
      App.touch();
      if (typeof App.flush === 'function') { try { App.flush(); } catch (e) { /* 计算在 touch 队列里继续 */ } }
      renderAll();
      DL.toast('已把组合最优结果应用到当前方案（可撤销）', 'ok');
      DL.announce('已应用组合最优结果到当前方案');
    };
    var sigNow = sigOf(state);
    var unchanged = !sigNow || !res.startSig || sigNow === res.startSig;
    if (unchanged) { doApply(); return; }
    DL.confirm({
      title: '当前方案与求解起点不同',
      body: '本次求解是按开始时的方案快照计算的，应用会以该快照为基准，把结果里的技能、装备词条、宝石、仆从、天赋、符文写回并覆盖当前方案中的对应字段（其他字段保留）。应用前会保存当前方案快照，可一键撤销。',
      confirmText: '仍然应用（覆盖对应字段）', cancelText: '取消'
    }).then(function (ok) { if (ok) doApply(); });
  }
  function undo(state) {
    if (!STORE.undo) { DL.toast('没有可撤销的应用记录', 'info'); return; }
    if (!state) state = DL.App && DL.App.state;
    if (!state) return;
    var doUndo = function () {
      restoreState(state, STORE.undo);
      STORE.undo = null;
      STORE.applied = false;
      STORE.appliedSig = '';
      var App = DL.App;
      App.touch();
      if (typeof App.flush === 'function') { try { App.flush(); } catch (e) { /* ignore */ } }
      renderAll();
      DL.toast('已撤销应用，恢复为应用前的方案', 'ok');
      DL.announce('已撤销组合最优应用');
    };
    var changed = STORE.appliedSig && sigOf(state) !== STORE.appliedSig;
    if (!changed) { doUndo(); return; }
    DL.confirm({
      title: '撤销并丢弃应用后的改动？',
      body: '应用之后当前方案又被改动过。撤销会恢复到应用前的完整快照，应用后所做的改动将丢失。',
      confirmText: '仍然撤销', cancelText: '取消', danger: true
    }).then(function (ok) { if (ok) doUndo(); });
  }

  /* ============================ 开关 / 轮数 / 同步 ============================ */
  function onToggle(el) {
    var sys = el && el.getAttribute && el.getAttribute('data-combo-sys');
    if (!sys || SYSTEMS.indexOf(sys) < 0) return;
    if (STORE.status === 'running') {
      el.checked = STORE.selected[sys] !== false;
      DL.toast('求解进行中，停止后才能调整参与系统', 'warn');
      return;
    }
    STORE.selected[sys] = !!el.checked;
    if (window.DLDecide) { try { DL.Decide.setSystemLock(sys, !el.checked); } catch (e) { /* 约束清单同步失败不影响开关 */ } }
    renderAll();
  }
  /* 约束清单变化（点击 / 拖拽 / 移除 / 清空 / 检查）后：把 system 类约束同步回六个开关，再刷新。 */
  function onConstraintsChanged() {
    if (STORE.status === 'running') return;
    if (window.DLDecide) {
      SYSTEMS.forEach(function (sys) { STORE.selected[sys] = !DL.Decide.isSystemLocked(sys); });
    }
    renderAll();
  }
  function onRounds(el) {
    if (!el) return;
    if (STORE.status === 'running') { el.value = String(STORE.rounds); return; }
    var n = parseInt(el.value, 10);
    STORE.rounds = (n >= 1 && n <= 3) ? n : 2;
    renderAll();
  }
  function renderAll() {
    var root = rootEl();
    if (!root) return;
    try {
      root.innerHTML = html((DL.App && DL.App.state) || null);
    } catch (e) {
      if (window.console && console.error) console.error('[combo] render failed', e);
      root.innerHTML = '<div class="glass cmb-error" role="alert">' + icon('alert') + ' 渲染失败：' + esc(msgOf(e)) + '</div>';
    }
  }
  /* 由 views.optimize.patch 调用：运行中只刷新进度，不整块替换 DOM（避免打断点击）；其余状态重建。 */
  function sync(root, state) {
    root = root || rootEl();
    if (!root) return;
    if (STORE.status === 'running' && STORE.job && root.querySelector('[data-cmb="live"]')) {
      paint(STORE.job, true);
      return;
    }
    try { root.innerHTML = html(state || (DL.App && DL.App.state) || null); }
    catch (e) { if (window.console && console.error) console.error('[combo] sync failed', e); }
  }
  function resetForTest() {
    if (STORE.job && STORE.job.timer) clearTimeout(STORE.job.timer);
    STORE.status = 'idle'; STORE.job = null; STORE.result = null; STORE.partial = null; STORE.undo = null;
    STORE.applied = false; STORE.appliedSig = ''; STORE.error = ''; STORE.log = [];
    STORE.constraintError = '';
    if (window.DLDecide && DL.Decide.clear) { try { DL.Decide.clear(); } catch (e) { /* ignore */ } }
    STORE.rounds = 2; defaultSelected();
  }
  function reproText() {
    var res = STORE.result;
    if (!res) return '';
    var D = window.DESKRAWL_DATA || {}, V = D.VERSION || {};
    var dataVer = [V.game || V.name || '', V.patch || '', V.version || V.buildId || V.date || ''].filter(Boolean).join(' · ') || '见 engine/data.js 的 VERSION';
    var scText = '';
    try { scText = DL.Decide && DL.Decide.scenarioText ? DL.Decide.scenarioText(res.startCfg) : ''; } catch (e) { scText = ''; }
    var snap = '';
    try { snap = JSON.stringify(res.startCfg || {}); } catch (e) { snap = '{}'; }
    return ['全系统组合最优 · 复现信息',
      '数据版本：' + dataVer,
      '求解器：ComboSolver（交替坐标上升 / 枚举贪心）' + (C && C.VERSION ? ' ' + C.VERSION : ''),
      '参与系统：' + (res.unlock || []).join(', ') + '；锁定：' + (res.locked || []).join(', '),
      '模板轮数：' + res.rounds + '；全量复核 duration=' + ((res.startCfg && res.startCfg.duration) || 60) + 's；轮内 duration=' + ((res.opts && res.opts.duration) || 20) + 's',
      '场景：' + (scText || '—'),
      '起点快照签名：' + shortHash(JSON.stringify(res.startCfg || {})) + '；结果签名：' + shortHash(JSON.stringify(res.cfg || {})),
      '起点输入快照 JSON：' + snap].join('\n');
  }
  function copyRepro() {
    var text = reproText();
    if (!text) { DL.toast('没有可复制的复现信息（尚无完整结果）', 'warn'); return false; }
    STORE.lastReproText = text;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { DL.toast('已复制复现信息（版本 / 场景 / 起点签名 / 轮数 / 快照 JSON）', 'ok'); }, function () { DL.toast('复制失败：浏览器拒绝剪贴板写入（可展开下方 JSON 手动复制）', 'warn'); });
    } else DL.toast('当前环境不支持剪贴板，已展开起点 JSON 供手动复制', 'info');
    return true;
  }

  window.DLCombo = {
    render: function (state) { try { return html(state); } catch (e) { return '<div class="glass cmb-error" role="alert">' + icon('alert') + ' 渲染失败：' + esc(msgOf(e)) + '</div>'; } },
    sync: sync, start: start, stop: stop,
    apply: function (state) { applyResult(state); return true; },
    undo: function (state) { undo(state); return true; },
    onToggle: onToggle, onRounds: onRounds,
    onConstraintsChanged: onConstraintsChanged,
    copyRepro: copyRepro, reproText: reproText,
    buildCfg: buildCfgFromState, writeCfg: writeCfgToState,
    _store: STORE, _reset: resetForTest, _metrics: metricsOf
  };
})();
