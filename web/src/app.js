/* Deskrawl Lab Web 2.0 · app.js
 * 应用外壳：hash 路由、事件委托（click / input / change）、顶栏与底栏 chrome、
 * 异步生命周期回调（afterCompute / marginals / optimize）、方案库与导入导出动作。
 * 所有数字只来自 engine；本文件不实现任何伤害公式。
 */
(function () {
  'use strict';
  var DL = window.DL, D = window.DESKRAWL_DATA, App = DL.App, M = DL.model, ui = DL.ui, views = DL.views;
  if (!DL || !D || !App || !M || !ui || !views) throw new Error('app.js 需要 core/model/calc/ui/views 先加载');
  var root = document.getElementById('view');
  var SUBS = ['overview', 'timeline', 'states', 'single'];
  var VIEW_IDS = ['plan', 'diagnose', 'compare', 'allocate', 'optimize', 'verify'];

  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $all(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }
  function cssEsc(v) { return String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }
  function safe(fn, label) {
    try { return fn(); }
    catch (e) {
      if (window.console && console.error) console.error('[app] ' + label, e);
      DL.toast('操作失败：' + ((e && e.message) || e), 'bad');
      return undefined;
    }
  }

  /* ================= 路由 ================= */
  function parseHash() {
    var h = String(location.hash || '').replace(/^#\/?/, '');
    var parts = h.split('/').filter(Boolean);
    var view = parts[0] || 'plan';
    if (VIEW_IDS.indexOf(view) < 0) view = 'plan';
    var sub = view === 'diagnose' ? (SUBS.indexOf(parts[1]) >= 0 ? parts[1] : 'overview') : '';
    return { view: view, sub: sub };
  }
  function updateNav() {
    $all('[data-nav]').forEach(function (a) {
      var on = a.getAttribute('data-nav') === App.route.view;
      a.classList.toggle('is-on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  function renderRoute(opts) {
    opts = opts || {};
    App.route = parseHash();
    var v = views[App.route.view] || views.plan;
    var html;
    try {
      html = App.route.view === 'diagnose' ? v.render(App.state, App.route.sub) : v.render(App.state);
    } catch (e) {
      if (window.console && console.error) console.error('[app] render ' + App.route.view, e);
      html = '<div class="view"><div class="glass">' + ui.errorBox('页面渲染失败：' + ((e && e.message) || e), '<p class="card-note">请刷新页面重试；若仍失败，请查看控制台错误。</p>') + '</div></div>';
    }
    root.innerHTML = html;
    safe(function () { if (v.mounted) v.mounted(root, App.state); }, 'mounted ' + App.route.view);
    updateNav();
    updateChrome();
    if (opts.keepScroll !== true) {
      try { window.scrollTo(0, 0); } catch (e) { /* noop */ }
    }
    if (App.ui && App.ui._scrollScn) {
      App.ui._scrollScn = false;
      setTimeout(function () {
        var sec = root.querySelector('.sec-scn');
        if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 70);
    }
  }
  function gotoHash(hash) {
    if (!hash) return;
    if (location.hash === hash) { renderRoute({ keepScroll: false }); return; }
    location.hash = hash;
  }
  window.addEventListener('hashchange', function () { renderRoute(); });

  /* ================= Chrome（顶栏 / 底栏） ================= */
  function setChrome(key, text) {
    $all('[data-chrome="' + key + '"]').forEach(function (el) { el.textContent = text; });
  }
  function updateChrome() {
    var state = App.state;
    if (!state) return;
    var sc = state.scenario || {};
    var busy = !!App.busy;
    var r = App.res && App.res.r;
    var dpsEl = document.getElementById('hdrDps');
    if (dpsEl) {
      if (r && Number.isFinite(r.dps)) dpsEl.textContent = DL.fmtWan(r.dps);
      else if (App.err) dpsEl.textContent = '错误';
      else dpsEl.textContent = '—';
    }
    setChrome('buildName', state.name || '未命名方案');
    var cls = D.CLASSES[state.cls] || {};
    setChrome('classTag', cls.name || state.cls || '—');
    setChrome('pointsTag', '天赋 ' + M.talentPoints(state) + ' / ' + (M.TALENT_CAP || 70));
    var distTag = sc.distGate === false ? '旧口径（无距离门控）' : DL.fmtDist(sc.dist);
    setChrome('scenarioTags', distTag + ' · ' + sc.enemyCount + ' 敌 · ' + DL.fmtInt(sc.enemyHp) + ' HP · ' + sc.duration + 's');
    setChrome('scenarioMini', (sc.distGate === false ? '旧口径' : DL.fmtDist(sc.dist)) + ' · ' + sc.duration + 's');
    setChrome('savedState', busy ? '正在重算…' : '已自动保存');
    var dot = document.getElementById('savedDot');
    if (dot) { dot.classList.toggle('is-busy', busy); dot.classList.toggle('is-ok', !busy); }
    /* 诊断台重算忙态：旧结果降透明（App.touch 立即调用本函数），计算完成后 patch 去掉该 class */
    var liveBodies = document.querySelectorAll('[data-live="diag-body"], [data-live="diag-top"]');
    for (var li = 0; li < liveBodies.length; li++) liveBodies[li].classList.toggle('is-stale', busy);
    var busyBar = document.querySelector('[data-live="diag-busy"]');
    if (busyBar) busyBar.hidden = !busy;
    setChrome('dataVersion', '数据版本 ' + ((D.VERSION && (D.VERSION.patch || D.VERSION.game)) || '—') + ' · 真源 ' + ((D.VERSION && D.VERSION.dataDate) || '—'));
  }

  /* ================= 局部刷新（焦点与输入保持） ================= */
  function activeKey() {
    var a = document.activeElement;
    if (!a || !root.contains(a)) return '';
    return a.getAttribute ? (a.getAttribute('data-fk') || '') : '';
  }
  function restoreFocus(fk) {
    if (!fk) return;
    var cur = document.activeElement;
    if (cur && cur.getAttribute && cur.getAttribute('data-fk') === fk) return;
    /* 动作本身已把焦点移入场景面板（如「去场景调距离」聚焦距离输入）时不再抢回按钮 */
    if (cur && cur.matches && cur.matches('input, select, textarea') && cur.closest && cur.closest('[data-live="scn-panel"]')) return;
    var n = root.querySelector('[data-fk="' + cssEsc(fk) + '"]');
    if (n && n.focus) { try { n.focus({ preventScroll: true }); } catch (e) { try { n.focus(); } catch (e2) { /* noop */ } } }
  }
  function patchView(stage, fn) {
    var r = root.querySelector('[data-view="' + App.route.view + '"]');
    if (!r) return;
    var act = document.activeElement;
    var inside = !!(act && r.contains(act));
    var fk = inside ? (act.getAttribute('data-fk') || '') : '';
    var sel = null;
    if (inside && typeof act.selectionStart === 'number') {
      try { sel = [act.selectionStart, act.selectionEnd]; } catch (e) { sel = null; }
    }
    var gi = r.querySelector('[data-cmp="gearVal"]');
    var keepGear = !!(gi && gi === act);
    var gv = keepGear ? gi.value : null;
    var gsel = null;
    if (keepGear && typeof gi.selectionStart === 'number') { try { gsel = [gi.selectionStart, gi.selectionEnd]; } catch (e) { gsel = null; } }
    var ok = safe(function () { fn(r); }, 'patch ' + App.route.view);
    if (ok === undefined && r.innerHTML === '') return;
    var gi2 = r.querySelector('[data-cmp="gearVal"]');
    if (keepGear && gi2 && document.activeElement !== gi2) {
      gi2.value = gv;
      try { gi2.focus({ preventScroll: true }); if (gsel) gi2.setSelectionRange(gsel[0], gsel[1]); } catch (e) { /* noop */ }
    }
    if (fk) {
      var n = r.querySelector('[data-fk="' + cssEsc(fk) + '"]');
      if (n && n !== document.activeElement && n.focus) {
        try {
          n.focus({ preventScroll: true });
          if (sel && typeof n.setSelectionRange === 'function') n.setSelectionRange(sel[0], sel[1]);
        } catch (e) { /* noop */ }
      }
    }
  }
  function currentViewRoot() { return root.querySelector('[data-view="' + App.route.view + '"]'); }

  /* ================= 计算完成回调 ================= */
  function afterCompute() {
    updateChrome();
    var w = currentViewRoot();
    if (!w) return;
    try {
      if (App.route.view === 'plan') {
        patchView('result', function (r) { views.plan.patch(r, App.state, 'result'); });
      } else if (App.route.view === 'diagnose') {
        patchView('state', function (r) { views.diagnose.patch(r, App.state, 'state'); });
      } else if (App.route.view === 'compare') {
        patchView('state', function (r) { views.compare.patch(r, App.state); });
      } else if (App.route.view === 'allocate') {
        patchView('state', function (r) {
          views.allocate.refreshTree(r, App.state);
          views.allocate.patch(r, App.state, 'state');
        });
        App.ensureMarginals(false);
      } else if (App.route.view === 'optimize') {
        /* opt 面板在 optLive 中读取 App.res 但只在回调时刷新；计算完成后刷新一次以保持复算区最新 */
        patchView('opt', function (r) { views.optimize.patch(r, App.state, 'result'); });
      } else if (App.route.view === 'verify') {
        patchView('state', function (r) { views.verify.patch(r, App.state, 'state'); });
      }
    } catch (e) {
      if (window.console && console.error) console.error('[app] afterCompute patch failed', e);
    }
    if (App.busy) { App.busy = false; updateChrome(); }
  }
  var margRaf = 0, optRaf = 0;
  function onMargProgress() {
    if (App.route.view !== 'allocate') return;
    if (margRaf) return;
    margRaf = (window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); })(function () {
      margRaf = 0;
      if (App.route.view === 'allocate') {
        try { if (views.allocate.refreshMarginals) views.allocate.refreshMarginals(); } catch (e) { console.error('[app] marginals patch failed', e); }
      }
    });
  }
  function onOptProgress() {
    if (App.route.view !== 'optimize') return;
    if (optRaf) return;
    optRaf = (window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); })(function () {
      optRaf = 0;
      if (App.route.view === 'optimize') {
        try { if (views.optimize.refresh) views.optimize.refresh(); } catch (e) { console.error('[app] optimize patch failed', e); }
        updateChrome();
      }
    });
  }

  /* ================= 场景 / 面板 / 技能 / 单发 ================= */
  function onGear(el, isChange) {
    var path = el.getAttribute('data-gear');
    var f = M.GEAR_FIELD_BY_PATH && M.GEAR_FIELD_BY_PATH[path];
    var raw = String(el.value == null ? '' : el.value).trim();
    var num = Number(raw);
    var bad = raw === '' || !Number.isFinite(num) ||
      !!(f && ((f.min != null && num < f.min) || (f.max != null && num > f.max)));
    if (bad) {
      if (isChange) {
        /* 非法输入不写回模型、不夹取：进入可恢复的错误态，保留上次有效构筑。 */
        var label = (f && f.label) || path || '数值';
        var range = f && f.min != null && f.max != null ? '（允许 ' + f.min + '–' + f.max + (f.unit ? ' ' + f.unit : '') + '）' : '';
        App.inputErr = '「' + label + '」输入非法：' + (raw === '' ? '不能为空' : '「' + raw + '」超出范围' + range) + '。已保留上次有效值';
        App.touch();
        App.flush();
      }
      return;
    }
    if (App.inputErr) App.inputErr = '';
    M.setGearValue(App.state, path, num);
    App.touch();
    if (isChange) {
      var v = M.getGearValue(App.state, path);
      el.value = v;
      patchView('result', function (r) { views.plan.patch(r, App.state, 'result'); });
      var cur = App.state && App.state.cls;
      if (cur) updateChrome();
    }
  }
  function scnLabel(path, v) {
    var f = M.SCENARIO_FIELD_BY_PATH[path];
    if (!f) return String(v);
    return String(v) + (f.unit ? ' ' + f.unit : '');
  }
  function onScn(el, isChange) {
    var path = el.getAttribute('data-scn');
    if (!path) return;
    var f = M.SCENARIO_FIELD_BY_PATH[path];
    if (!f) return;
    var isRange = el.type === 'range';
    var isCheck = el.type === 'checkbox';
    if (isCheck) {
      M.setScenarioValue(App.state, path, el.checked);
      App.touch();
      patchScenario();
      return;
    }
    if (el.tagName === 'SELECT') {
      M.setScenarioValue(App.state, path, el.value);
      App.touch();
      patchScenario();
      return;
    }
    if (el.value === '' || !Number.isFinite(Number(el.value))) {
      if (isChange && !isRange) patchScenario();
      return;
    }
    var ok = M.setScenarioValue(App.state, path, Number(el.value));
    if (!ok) return;
    var v = M.getScenarioValue(App.state, path);
    /* 同步滑块 / 数字镜像与标签 */
    var peers = $all('[data-scn="' + cssEsc(path) + '"]', currentViewRoot() || root);
    peers.forEach(function (p) {
      if (p === el) return;
      p.value = v;
    });
    var lab = currentViewRoot() ? currentViewRoot().querySelector('[data-scn-val="' + cssEsc(path) + '"]') : null;
    if (lab) lab.textContent = scnLabel(path, v);
    /* 预设 chip 高亮（enemyHp） */
    if (path === 'enemyHp' && currentViewRoot()) {
      $all('[data-action="scn-enemy"]', currentViewRoot()).forEach(function (b) {
        var e = D.ENEMIES.filter(function (x) { return x.id === b.getAttribute('data-id'); })[0];
        if (e) b.classList.toggle('is-on', Math.abs(e.hp - Number(v)) / Math.max(1, e.hp) < 0.005);
      });
    }
    App.touch();
    if (isChange && !isRange) {
      if (Number(el.value) !== v) el.value = v;
      /* 数字框失焦后把整块场景面板对齐到模型值（含提示与已联动项） */
      if (el.getAttribute('data-fk') !== 'scn-enemyHp') patchScenarioLight();
    }
  }
  function patchScenario() {
    patchView('scenario', function (r) { views.diagnose.patch(r, App.state, 'scenario'); });
    updateChrome();
  }
  function patchScenarioLight() {
    /* 仅当路由是诊断台且存在场景面板时刷新；保留焦点由 patchView 处理 */
    if (App.route.view === 'diagnose' && currentViewRoot() && currentViewRoot().querySelector('.sec-scn')) patchScenario();
  }
  function onSkillLv(el, isChange) {
    var slot = el.getAttribute('data-skill-lv');
    var id = App.state.skills[slot];
    if (!id) return;
    var raw = el.value === '' ? NaN : Number(el.value);
    var w = currentViewRoot() || root;
    var peers = $all('input[data-skill-lv="' + cssEsc(slot) + '"]', w).filter(function (p) { return p !== el; });
    if (!Number.isFinite(raw)) {
      if (isChange) {
        var cur = App.state.skillLevels[id] || 10;
        el.value = cur;
        peers.forEach(function (p) { p.value = cur; });
      }
      return;
    }
    var lv = Math.round(Math.min(M.MAX_SKILL_LEVEL, Math.max(M.MIN_SKILL_LEVEL, raw)));
    App.state.skillLevels[id] = lv;
    peers.forEach(function (p) { p.value = lv; });
    if (isChange && Number(el.value) !== lv) el.value = lv;
    App.touch();
  }
  function onPlanName(el) {
    var v = String(el.value || '').slice(0, 80);
    App.state.name = v;
    M.saveCurrent(App.state);
    setChrome('buildName', v || '未命名方案');
  }
  function onLegendSearch(el) {
    if (!App.ui) App.ui = {};
    App.ui.legendQuery = String(el.value || '');
    patchView('legends', function (r) { views.plan.patch(r, App.state, 'legends'); });
  }
  function onSingleCast(el, isChange) {
    var raw = el.value === '' ? 0 : Number(el.value);
    var n = Math.max(0, Math.floor(Number.isFinite(raw) ? raw : 0));
    var sg = App.single;
    sg.castIndex = n;
    if (isChange && Number(el.value) !== n) el.value = n;
    App.ensureSingle(true);
    if (App.route.view === 'diagnose') {
      patchView('single', function (r) { views.diagnose.patch(r, App.state, 'single'); });
    }
    refreshVerifyCal(!!isChange);
  }
  /* 验算台：口径面板 / 乘区链随单发假设与场景实时刷新（full=true 重建控件，false 只刷结果避免输入失焦） */
  function refreshVerifyCal(full) {
    if (App.route.view !== 'verify') return;
    var view = document.querySelector('[data-view="verify"]');
    if (!view) return;
    if (full) {
      var box = view.querySelector('[data-live="ver-cal-panel"]');
      if (box) box.innerHTML = views.verifyCalPanel(App.state);
    }
    var res = view.querySelector('[data-live="ver-cal-result"]');
    if (res) {
      var panel = res.closest ? res.closest('.ver-cal-panel') : null;
      var mode = (App.ui && App.ui.verMode) === 'single' ? 'single' : 'cycle';
      if (!panel || panel.getAttribute('data-cal-mode') === mode) res.innerHTML = views.verifyCalResult(App.state);
    }
  }
  function onSkillSelect(el) {
    var slot = el.getAttribute('data-slot');
    var val = el.value || '';
    var state = App.state;
    if (!slot || !M.SLOT_META.some(function (m) { return m.key === slot; })) return;
    if (val) {
      var poolKey = slot === 'basic' ? 'basic' : slot === 'strong' ? 'strong' : 'special';
      var ok = M.skillPool(state.cls, poolKey).some(function (s) { return s.id === val; });
      if (!ok) { el.value = state.skills[slot] || ''; return; }
      state.skills[slot] = val;
      if (!state.skillLevels[val]) state.skillLevels[val] = 10;
    } else {
      state.skills[slot] = '';
    }
    App.touch();
    if (App.route.view === 'plan') {
      patchView('skills', function (r) { views.plan.patch(r, App.state, 'skills'); });
    } else if (App.route.view === 'allocate') {
      patchView('skills', function (r) { views.allocate.patch(r, App.state, 'skills'); });
      App.ensureMarginals(false);
    } else if (App.route.view === 'compare') {
      patchView('state', function (r) { views.compare.patch(r, App.state); });
    }
    updateChrome();
  }

  /* ================= 方案库动作 ================= */
  function planLibraryPatch() {
    if (App.route.view !== 'plan') return;
    patchView('library', function (r) { views.plan.patch(r, App.state, 'library'); });
  }
  function safeFileName(name) {
    return String(name || 'deskrawl-plan').replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'deskrawl-plan';
  }
  function loadStateIntoApp(next, toastText) {
    App.state = next;
    App.inputErr = '';
    App.single.sig = '';
    App.single.result = null;
    App.single.got = undefined;
    App.opt.applied = false;
    if (!App.ui) App.ui = {};
    App.ui.legendQuery = App.ui.legendQuery || '';
    if (App.ui.tlPick) App.ui.tlPick = null;
    App.touch();
    App.flush();
    renderRoute();
    if (toastText) DL.toast(toastText, 'ok');
  }

  var actions = {
    'goto': function (el) {
      var hash = el.getAttribute('data-href') || el.getAttribute('href') || '';
      if (hash) gotoHash(hash);
      return true;
    },
    'goto-scenario': function () {
      if (!App.ui) App.ui = {};
      App.ui._scrollScn = true;
      gotoHash('#/diagnose/overview');
      return true;
    },
    'recalc': function () {
      App.flush();
      DL.toast('已重新计算当前方案', 'info');
      return true;
    },
    'focus-scn': function () {
      var p = document.querySelector('[data-live="scn-panel"]');
      if (p) {
        if (p.scrollIntoView) p.scrollIntoView({ behavior: 'smooth', block: 'center' });
        var first = p.querySelector('input[data-scn="dist"], select[data-scn], input[data-scn]');
        if (first && first.focus) { try { first.focus({ preventScroll: true }); } catch (e) { first.focus(); } }
      }
      return true;
    },
    'preset-a': function () {
      var preset = M.presetA();
      function apply() {
        loadStateIntoApp(preset, '已恢复预设：' + preset.name);
      }
      if (App.sig(App.state) === App.sig(preset)) { DL.toast('当前方案已经是预设 A', 'info'); return true; }
      DL.confirm({
        title: '恢复预设 A',
        body: '将把当前方案替换为「配置 A · 70 级燃爆法师」。当前方案若未保存到方案库，改动会被覆盖（自动保存的当前方案也会更新）。',
        confirmText: '恢复预设 A', cancelText: '取消'
      }).then(function (ok) { if (ok) apply(); });
      return true;
    },
    'plan-new': function () {
      DL.confirm({
        title: '新建空白方案',
        body: '将用「空白模板 · ' + ((D.CLASSES[App.state.cls] || {}).name || App.state.cls) + '」替换当前方案。如需保留当前构筑，请先点「保存当前方案到方案库」。',
        confirmText: '新建空白', cancelText: '取消', danger: true
      }).then(function (ok) {
        if (!ok) return;
        var blank = M.blankTemplate(App.state.cls);
        loadStateIntoApp(M.normalizeState(blank), '已新建空白方案（' + ((D.CLASSES[blank.cls] || {}).name || blank.cls) + '）');
      });
      return true;
    },
    'plan-save': function () {
      var name = String(App.state.name || '').trim();
      if (!name) {
        DL.toast('请先在上方填写方案名称，再保存到方案库', 'warn');
        var inp = root.querySelector('[data-plan-name]');
        if (inp && inp.focus) inp.focus();
        return true;
      }
      var rec = M.savePlan(App.state);
      planLibraryPatch();
      DL.toast('已保存到方案库：' + rec.name, 'ok');
      DL.announce('方案已保存到方案库');
      return true;
    },
    'plan-overwrite': function (el) {
      var id = el.getAttribute('data-id');
      var rec = M.listPlans().filter(function (r) { return r.id === id; })[0];
      if (!rec) { DL.toast('未找到该方案，可能已被删除', 'warn'); planLibraryPatch(); return true; }
      DL.confirm({
        title: '覆盖方案库快照',
        body: '用当前方案覆盖方案库中的「' + rec.name + '」？原快照内容将不可恢复。',
        confirmText: '覆盖', cancelText: '取消', danger: true
      }).then(function (ok) {
        if (!ok) return;
        var done = M.overwritePlan(id, App.state);
        planLibraryPatch();
        if (done) DL.toast('已覆盖方案「' + rec.name + '」', 'ok'); else DL.toast('覆盖失败：方案不存在', 'bad');
      });
      return true;
    },
    'plan-load': function (el) {
      var id = el.getAttribute('data-id');
      var rec = M.listPlans().filter(function (r) { return r.id === id; })[0];
      if (!rec) { DL.toast('未找到该方案，可能已被删除', 'warn'); planLibraryPatch(); return true; }
      DL.confirm({
        title: '读取方案',
        body: '读取方案库中的「' + rec.name + '」将替换当前方案（当前自动保存会被覆盖；如需保留请先保存）。',
        confirmText: '读取并替换', cancelText: '取消'
      }).then(function (ok) {
        if (!ok) return;
        var next;
        try { next = M.loadPlan(id) || M.normalizeState(DL.clone(rec.state)); }
        catch (e) { DL.toast('方案数据异常，无法读取：' + ((e && e.message) || e), 'bad'); return; }
        if (!App.ui) App.ui = {};
        App.ui.scrollTo = 'library';
        loadStateIntoApp(next, '已读取方案「' + rec.name + '」');
      });
      return true;
    },
    'plan-delete': function (el) {
      var id = el.getAttribute('data-id');
      var rec = M.listPlans().filter(function (r) { return r.id === id; })[0];
      if (!rec) { planLibraryPatch(); return true; }
      DL.confirm({
        title: '删除方案库快照',
        body: '删除方案库中的「' + rec.name + '」？此操作不可恢复（当前方案不受影响）。',
        confirmText: '删除', cancelText: '取消', danger: true
      }).then(function (ok) {
        if (!ok) return;
        M.deletePlan(id);
        planLibraryPatch();
        DL.toast('已删除方案「' + rec.name + '」', 'ok');
      });
      return true;
    },
    'plan-export': function () {
      var name = safeFileName(App.state.name) + '.json';
      var ok = DL.download(name, M.exportPayload(App.state), 'application/json');
      if (ok) { DL.toast('已导出当前方案：' + name, 'ok'); DL.announce('已导出当前方案 JSON'); }
      else DL.toast('导出失败：浏览器不支持下载', 'bad');
      return true;
    },
    'plan-export-one': function (el) {
      var id = el.getAttribute('data-id');
      var rec = M.listPlans().filter(function (r) { return r.id === id; })[0];
      if (!rec) { DL.toast('未找到该方案', 'warn'); planLibraryPatch(); return true; }
      var name = safeFileName(rec.name) + '.json';
      var ok = DL.download(name, M.exportPayload(rec.state), 'application/json');
      DL.toast(ok ? '已导出方案 JSON：' + name : '导出失败：浏览器不支持下载', ok ? 'ok' : 'bad');
      return true;
    },
    'plan-import': function () {
      DL.pickFile().then(function (file) {
        if (!file) return;
        var res = M.importPayload(file.text);
        if (!res.ok) { DL.toast('导入失败：' + res.error, 'bad'); DL.announce('导入失败：' + res.error); return; }
        loadStateIntoApp(res.state, '已导入方案：' + (res.state.name || file.name));
        DL.announce('方案已导入');
      }).catch(function (err) {
        DL.toast('导入失败：' + ((err && err.message) || err), 'bad');
      });
      return true;
    },
    /* ---- 方案中心 · 二级页 / 构筑装备 ---- */
    'plan-tab': function (el) {
      if (!App.ui) App.ui = {};
      App.ui.planTab = el.getAttribute('data-tab') === 'build' ? 'build' : 'panel';
      renderRoute({ keepScroll: false });
      return true;
    },
    'build-generate': function () {
      var gen = views.plan.buildGen ? views.plan.buildGen(App.state) : null;
      if (!gen || !M.generateGearBuild) { DL.toast('装备生成模块未加载', 'bad'); return true; }
      var doGenerate = function () {
        var gb = M.generateGearBuild(App.state, gen);
        if (!gb || !gb.slots) { DL.toast('生成失败：当前职业或装备数据不完整', 'bad'); return; }
        if (!App.ui) App.ui = {};
        App.ui.buildGen = { element: gen.element, primaryType: gen.primaryType, ilvl: gen.ilvl, rarity: gen.rarity, roll: gen.roll };
        if (!App.ui.buildKey || !gb.slots.some(function (it) { return it.key === App.ui.buildKey; })) App.ui.buildKey = gb.slots[0].key;
        App.touch();
        refreshBuild();
        DL.toast('已生成 12 件装备（装等 ' + gen.ilvl + '）', 'ok');
        DL.announce('已生成整套 12 件装备');
      };
      /* 面板是「含装备的总面板」（如配置 A 的内置总面板）时，12 件装备词条会叠加在这个面板上
         → 装备属性被算两遍。生成前先让用户确认：面板重置为裸面板（基础值），再由词条重新累加。 */
      if (!App.state.gearBuild && M.panelIsBare && !M.panelIsBare(App.state.gear)) {
        var before = (App.res && App.res.r && isFinite(App.res.r.dps)) ? App.res.r.dps : 0;
        var preview = '';
        try {
          if (window.Engine && window.Engine.simulate) {
            var probe = JSON.parse(JSON.stringify(App.state));
            probe.gear = M.bareGear();
            probe.gearBuild = null;
            var gbProbe = M.generateGearBuild(probe, gen);
            if (gbProbe && gbProbe.slots) {
              var after = Math.round(window.Engine.simulate(M.buildCfg(probe)).dps || 0);
              preview = '<p class="build-reset-preview">按当前生成参数预览：DPS <b>' + DL.fmtWan(before) + '</b> → <b>' + DL.fmtWan(after) + '</b>（裸面板 + 新生成的 12 件装备）。这只是起点，之后可逐件改词条、宝石、符文、仆从和天赋把强度拉回来。</p>';
            }
          }
        } catch (e) { preview = ''; }
        DL.confirm({
          title: '当前面板含装备，生成前先重置为裸面板',
          html: true,
          body: '<p>当前面板是<b>已含装备的总面板</b>（例如配置 A 的 70 级法师示例面板）。新生成的 12 件装备词条会在这个面板上再加算——直接生成会把装备属性<b>重复计算</b>，DPS 虚高。</p>' +
            '<p>继续后会先把面板重置为<b>裸面板（基础值）</b>：主属性 0、暴击 5%、暴伤 150%、全伤 0、元素 / 类型 / 条件伤 0、武器白字走 DPS÷速度兜底、法力上限 0、回蓝 0；再由 12 件装备词条重新累加。生成的装备来自词条池模板，和配置 A 内置的装备数值不同。</p>' +
            preview +
            '<p>想保留当前配置：点「取消」即可；「配置 A · 70 级燃爆法师」按钮随时能回到内置总面板，也可先到方案库「保存到方案库」存一份快照。</p>',
          confirmText: '重置面板并生成', cancelText: '取消'
        }).then(function (ok) {
          if (!ok) return;
          App.state.gear = M.bareGear();
          doGenerate();
        });
        return true;
      }
      doGenerate();
      return true;
    },
    'build-clear': function () {
      if (!App.state.gearBuild) return true;
      DL.confirm({
        title: '清空整套装备',
        body: '将移除当前的 12 件装备、全部已选传奇与已镶嵌宝石（符文 6 槽、仆从、天赋与技能不受影响）。清空后面板保持为「裸面板」基础值（不含装备的基础数值）；想回到配置 A 的内置总面板，可点「配置 A · 70 级燃爆法师」。当前方案已自动保存到本机，如需保留请先到方案库保存快照。',
        confirmText: '清空装备', cancelText: '取消', danger: true
      }).then(function (ok) {
        if (!ok) return;
        try { M.clearGearBuild(App.state); } catch (e) { DL.toast('清空失败：' + ((e && e.message) || e), 'bad'); return; }
        App.state.gems = {};
        if (!App.ui) App.ui = {};
        App.ui.buildGen = null;
        App.ui.buildKey = '';
        App.touch();
        refreshBuild();
        DL.toast('已清空整套装备、传奇与宝石', 'ok');
      });
      return true;
    },
    'build-select': function (el) {
      if (!App.ui) App.ui = {};
      App.ui.buildKey = el.getAttribute('data-key') || '';
      refreshBuild();
      return true;
    },
    'build-reroll-item': function (el) {
      var key = el.getAttribute('data-key');
      var item = M.gearItem(App.state, key);
      if (!item) return true;
      var ok = M.rerollGearItem(App.state, key);
      if (!ok) { DL.toast('这件装备当前无法重掷词条', 'warn'); refreshBuild(); return true; }
      App.touch();
      refreshBuild();
      DL.toast('已重掷「' + ((M.gearDef(key) || {}).name || key) + '」的词条', 'ok');
      return true;
    },
    'build-toggle-none': function (el) {
      var key = el.getAttribute('data-key');
      var item = M.gearItem(App.state, key);
      if (!item) return true;
      var ok = M.setGearNone(App.state, key, !item.none);
      if (!ok) { DL.toast('切换穿戴状态失败', 'warn'); refreshBuild(); return true; }
      App.touch();
      refreshBuild();
      DL.toast((!item.none ? '已重新穿戴' : '已标记未穿戴') + '「' + ((M.gearDef(key) || {}).name || key) + '」', 'ok');
      return true;
    },
    'build-affix-remove': function (el) {
      var key = el.getAttribute('data-key'), kind = el.getAttribute('data-kind'), idx = Number(el.getAttribute('data-idx'));
      var ok = M.removeAffix(App.state, key, kind, idx);
      if (!ok) { DL.toast('移除词条失败', 'warn'); refreshBuild(); return true; }
      App.touch();
      refreshBuild();
      return true;
    },
    'build-affix-add': function (el) {
      var key = el.getAttribute('data-key'), kind = el.getAttribute('data-kind');
      var sel = root.querySelector('[data-build-add="' + kind + '"][data-key="' + cssEsc(key) + '"]');
      var stat = sel ? sel.value : '';
      if (!stat) { DL.toast('请先在下拉框选择要添加的词条', 'info'); return true; }
      var ok = M.addAffix(App.state, key, kind, stat);
      if (!ok) { DL.toast('该词条不可用于此部位、已存在，或词条数已满', 'warn'); refreshBuild(); return true; }
      App.touch();
      refreshBuild();
      return true;
    },
    'minion-gear-gen': function () {
      if (!M.generateMinionGear) { DL.toast('仆从模块未加载', 'bad'); return true; }
      var mg = M.generateMinionGear(App.state, {});
      if (!mg) { DL.toast('生成仆从装备失败：请先选择仆从', 'warn'); refreshBuild(); return true; }
      App.touch();
      refreshBuild();
      DL.toast('已生成仆从装备', 'ok');
      return true;
    },
    'minion-gear-clear': function () {
      if (!App.state.minionGearBuild) return true;
      M.clearMinionGear(App.state);
      App.touch();
      refreshBuild();
      DL.toast('已移除仆从装备', 'ok');
      return true;
    },
    'minion-gear-reroll': function () {
      var mg = M.setMinionGear(App.state, { reroll: true });
      if (!mg) { DL.toast('当前没有可重掷的仆从装备', 'warn'); refreshBuild(); return true; }
      App.touch();
      refreshBuild();
      DL.toast('已重掷仆从装备词条', 'ok');
      return true;
    },
    'minion-affix-add': function () {
      var sel = root.querySelector('[data-minion-add]');
      var stat = sel ? sel.value : '';
      if (!stat) { DL.toast('请先在下拉框选择要添加的词条', 'info'); return true; }
      var ok = M.addMinionAffix(App.state, stat);
      if (!ok) { DL.toast('该词条已存在，或仆从装备词条数已满', 'warn'); refreshBuild(); return true; }
      App.touch();
      refreshBuild();
      return true;
    },
    'minion-affix-remove': function (el) {
      var idx = Number(el.getAttribute('data-idx'));
      var ok = M.removeMinionAffix(App.state, idx);
      if (!ok) { DL.toast('移除仆从装备词条失败', 'warn'); refreshBuild(); return true; }
      App.touch();
      refreshBuild();
      return true;
    },
    'legend-clear': function () {
      if (!App.state.legendaries.length) { DL.toast('当前没有已选传奇', 'info'); return true; }
      var n = App.state.legendaries.length;
      App.state.legendaries = [];
      if (App.state.gearBuild && Array.isArray(App.state.gearBuild.slots)) {
        App.state.gearBuild.slots.forEach(function (it) { if (it) it.leg = ''; });
      }
      App.touch();
      patchView('legends', function (r) { views.plan.patch(r, App.state, 'legends'); refreshBuild(); });
      DL.toast('已清空 ' + n + ' 件已选传奇', 'ok');
      return true;
    },
    'legend-search-clear': function () {
      if (!App.ui) App.ui = {};
      App.ui.legendQuery = '';
      patchView('legends', function (r) { views.plan.patch(r, App.state, 'legends'); });
      var inp = root.querySelector('[data-legend-search]');
      if (inp && inp.focus) { try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); } }
      return true;
    },
    'leg-toggle': function (el) {
      var id = el.getAttribute('data-id');
      var on = App.state.legendaries.indexOf(id) >= 0;
      M.toggleLegendary(App.state, id, !on);
      App.touch();
      updateChrome();
      if (App.route.view === 'plan') {
        patchView('legends', function (r) { views.plan.patch(r, App.state, 'legends'); });
      } else if (App.route.view === 'compare') {
        patchView('state', function (r) { views.compare.patch(r, App.state); });
      }
      return true;
    },
    'tal-add': function (el) {
      var id = el.getAttribute('data-id');
      var res = M.talentAdd(App.state, id);
      if (!res.ok) {
        if (res.switchFrom) {
          var res2 = M.talentSwitch(App.state, id);
          if (!res2.ok) { DL.toast('无法切换专精：' + (res2.reason || '未知原因'), 'warn'); return true; }
        } else {
          DL.toast('无法加点：' + (res.reason || '未知原因'), 'warn');
          return true;
        }
      }
      App.touch();
      var w = currentViewRoot();
      if (App.route.view === 'plan' && w) {
        patchView('talents', function (r) { views.plan.patch(r, App.state, 'talents'); });
      } else if (App.route.view === 'allocate' && w) {
        patchView('talents', function (r) {
          views.allocate.refreshTree(r, App.state);
          views.allocate.patch(r, App.state, 'state');
        });
        App.ensureMarginals(false);
      } else if (App.route.view === 'compare' && w) {
        patchView('state', function (r) { views.compare.patch(r, App.state); });
      }
      updateChrome();
      return true;
    },
    'tal-remove': function (el) {
      var id = el.getAttribute('data-id');
      var res = M.talentRemove(App.state, id);
      if (!res.ok) { DL.toast('无法移除：' + (res.reason || '未知原因'), 'warn'); return true; }
      App.touch();
      var w = currentViewRoot();
      if (App.route.view === 'plan' && w) {
        patchView('talents', function (r) { views.plan.patch(r, App.state, 'talents'); });
      } else if (App.route.view === 'allocate' && w) {
        patchView('talents', function (r) {
          views.allocate.refreshTree(r, App.state);
          views.allocate.patch(r, App.state, 'state');
        });
        App.ensureMarginals(false);
      } else if (App.route.view === 'compare' && w) {
        patchView('state', function (r) { views.compare.patch(r, App.state); });
      }
      updateChrome();
      return true;
    },
    'tal-clear': function () {
      if (!Object.keys(App.state.talents || {}).length) { DL.toast('当前没有已点天赋', 'info'); return true; }
      var pts = M.talentPoints(App.state);
      DL.confirm({
        title: '清空天赋',
        body: '将移除当前已点的 ' + pts + ' 点天赋，配点归零（可通过方案库快照回退）。',
        confirmText: '清空 ' + pts + ' 点', cancelText: '取消', danger: true
      }).then(function (ok) {
        if (!ok) return;
        M.talentClear(App.state);
        App.touch();
        var w = currentViewRoot();
        if (App.route.view === 'plan' && w) patchView('talents', function (r) { views.plan.patch(r, App.state, 'talents'); });
        else if (App.route.view === 'allocate' && w) {
          patchView('talents', function (r) { views.allocate.refreshTree(r, App.state); views.allocate.patch(r, App.state, 'state'); });
          App.ensureMarginals(false);
        }
        updateChrome();
        DL.toast('已清空天赋', 'ok');
      });
      return true;
    },
    'scn-enemy': function (el) {
      var id = el.getAttribute('data-id');
      var e = D.ENEMIES.filter(function (x) { return x.id === id; })[0];
      if (!e) return true;
      M.setScenarioValue(App.state, 'enemyHp', e.hp);
      App.touch();
      patchScenario();
      DL.announce('敌人 HP 已设为 ' + e.name);
      return true;
    },
    'scn-reset': function () {
      App.state.scenario = M.defaultScenario();
      App.touch();
      patchScenario();
      DL.toast('已恢复默认场景', 'ok');
      return true;
    },
    'single-crit': function (el) {
      App.single.critHit = el.getAttribute('data-v') === '1' ? 1 : 0;
      App.ensureSingle(true);
      patchView('single', function (r) { views.diagnose.patch(r, App.state, 'single'); });
      refreshVerifyCal(true);
      return true;
    },
    'single-trigger': function (el) {
      var id = el.getAttribute('data-id');
      if (!id) return true;
      App.single.triggers = App.single.triggers || {};
      App.single.triggers[id] = App.single.triggers[id] ? 0 : 1;
      App.ensureSingle(true);
      patchView('single', function (r) { views.diagnose.patch(r, App.state, 'single'); });
      refreshVerifyCal(true);
      return true;
    },
    'single-states-reset': function () {
      App.single.states = App.defaultSingleStates(App.state);
      App.ensureSingle(true);
      patchView('single', function (r) { views.diagnose.patch(r, App.state, 'single'); });
      refreshVerifyCal(true);
      DL.toast('已按当前场景重置单发假设状态', 'ok');
      return true;
    },
    'single-dyn-reset': function () {
      App.single.dyn = App.defaultSingleDyn();
      App.ensureSingle(true);
      patchView('single', function (r) { views.diagnose.patch(r, App.state, 'single'); });
      refreshVerifyCal(true);
      DL.toast('单发动态量已恢复默认（蓝量 100%，其余 0 / 关）', 'ok');
      return true;
    }
  };

  /* ================= 事件委托 ================= */
  function onClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var scrollEl = t.closest('[data-scroll]');
    if (scrollEl) {
      e.preventDefault();
      var sid = scrollEl.getAttribute('data-scroll');
      var sec = sid ? document.getElementById(sid) : null;
      if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    var el = t.closest('[data-action]');
    if (!el) return;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    var action = el.getAttribute('data-action');
    if (action && action.indexOf('con-') === 0 && window.DLDecide) {
      if (window.DLDecide.onAction(action, el, App.state)) return;
    }
    var view = views[App.route.view];
    var handler = (view && view.actions && typeof view.actions[action] === 'function') ? view.actions[action] :
      (typeof actions[action] === 'function' ? actions[action] : null);
    if (!handler) {
      if (window.console && console.warn) console.warn('[app] 未处理的 data-action：' + action);
      return;
    }
    if (el.tagName === 'A') e.preventDefault();
    var act = document.activeElement;
    var fk = (act && act.getAttribute && act.getAttribute('data-fk')) || el.getAttribute('data-fk') || '';
    try {
      var ret = handler(el, App.state);
      if (ret && typeof ret.then === 'function') ret.catch(function (err) { console.error('[app] action failed: ' + action, err); DL.toast('操作失败：' + ((err && err.message) || err), 'bad'); });
    } catch (err) {
      if (window.console && console.error) console.error('[app] action failed: ' + action, err);
      DL.toast('操作失败：' + ((err && err.message) || err), 'bad');
    }
    if (fk) restoreFocus(fk);
  }

  function onChange(e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    if (el.matches('[data-combo-sys]')) { if (window.DLCombo) window.DLCombo.onToggle(el); return; }
    if (el.matches('[data-combo-rounds]')) { if (window.DLCombo) window.DLCombo.onRounds(el); return; }
    if (el.hasAttribute('data-opt-budget')) {
      var ob = Math.max(1, Math.min(M.TALENT_CAP, Math.round(Number(el.value) || M.TALENT_CAP)));
      App.opt.budget = ob; el.value = String(ob);
      var obl = document.querySelector('[data-opt-budget-label]');
      if (obl) obl.textContent = '点数预算 ' + ob + ' / ' + M.TALENT_CAP;
      return;
    }
    if (el.matches('[data-build-gen]')) { onBuildGen(el); return; }
    if (el.matches('[data-build-field]')) { onBuildField(el); return; }
    if (el.matches('[data-build-base]')) { onBuildBase(el); return; }
    if (el.matches('[data-build-affix]')) { onBuildAffix(el); return; }
    if (el.matches('[data-build-leg]')) { onBuildLeg(el); return; }
    if (el.matches('[data-gem-fam]') || el.matches('[data-gem-lv]')) { onGemChange(el); return; }
    if (el.matches('[data-rune-slot]') || el.matches('[data-rune-level]')) { onRuneChange(el); return; }
    if (el.matches('[data-minion-field]')) { onMinionField(el); return; }
    if (el.matches('[data-minion-affix]')) { onMinionAffix(el); return; }
    if (el.matches('[data-gear]')) { onGear(el, true); return; }
    if (el.matches('select[data-scn]') || el.matches('input[data-scn]')) { onScn(el, true); return; }
    if (el.matches('input[data-skill-lv]')) { onSkillLv(el, true); return; }
    if (el.matches('[data-plan-cls]')) { onClassChange(el); return; }
    if (el.matches('select[data-select="skill"]')) { onSkillSelect(el); return; }
    if (el.hasAttribute('data-plan-name')) { onPlanName(el); return; }
    if (el.hasAttribute('data-legend-search')) { return; }
    if (el.matches('select[data-single-skill]')) { onSingleSkill(el); return; }
    if (el.matches('input[data-single-cast]')) { onSingleCast(el, true); return; }
    if (el.matches('input[data-single-state]')) { onSingleState(el); return; }
    if (el.matches('[data-single-dyn]')) { onSingleDyn(el); return; }
    if (el.matches('[data-cmp]')) {
      var fn = views.compare && views.compare.onCmp;
      if (fn) {
        var fk = el.getAttribute('data-fk') || '';
        try { fn(el); } catch (err) { console.error('[app] compare change failed', err); DL.toast('操作失败：' + ((err && err.message) || err), 'bad'); }
        if (fk) restoreFocus(fk);
      }
      return;
    }
  }
  function onInput(e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    if (el.matches('[data-gear]')) { onGear(el, false); return; }
    if (el.matches('input[data-scn]')) { if (el.type !== 'checkbox') onScn(el, false); return; }
    if (el.matches('input[data-skill-lv]')) { onSkillLv(el, false); return; }
    if (el.hasAttribute('data-plan-name')) { onPlanName(el); return; }
    if (el.hasAttribute('data-legend-search')) { onLegendSearch(el); return; }
    if (el.matches('input[data-single-cast]')) { onSingleCast(el, false); return; }
    if (el.matches('input[data-chain-add]')) {
      App.ui = App.ui || {};
      var n = Number(el.value); if (!isFinite(n) || n < 0) n = 0;
      App.ui.verChainAdd = n;
      var vview = document.querySelector('[data-view="verify"]');
      if (vview) {
        var lab = vview.querySelector('[data-chain-add-val]'); if (lab) lab.textContent = String(n);
        var cres = vview.querySelector('[data-live="ver-chain-result"]'); if (cres) cres.innerHTML = views.verifyChainResult(App.state);
      }
      return;
    }
  }
  function onClassChange(el) {
    var cls = el.value;
    if (!M.CLASS_KEYS || M.CLASS_KEYS.indexOf(cls) < 0) { el.value = App.state.cls; return; }
    if (cls === App.state.cls) return;
    var cname = (D.CLASSES[cls] || {}).name || cls;
    DL.confirm({
      title: '切换职业',
      body: '切换到「' + cname + '」会重置天赋、传奇、技能槽与主属性（面板其余数值保留，并按新职业重建冷却/资源约束）。当前方案已自动保存；如需保留请先到方案库保存。',
      confirmText: '切换到 ' + cname, cancelText: '取消'
    }).then(function (ok) {
      if (!ok) { el.value = App.state.cls; return; }
      M.switchClass(App.state, cls);
      App.single.sig = '';
      App.single.skillId = '';
      App.single.triggers = {};
      App.single.castIndex = 0;
      App.single.states = {};
      if (App.ui) { App.ui.legendQuery = ''; App.ui.tlPick = null; }
      App.touch();
      App.flush();
      renderRoute();
      DL.toast('已切换到「' + cname + '」', 'ok');
      DL.announce('已切换职业为 ' + cname);
    });
  }
  function onSingleSkill(el) {
    var id = el.value;
    if (!id) return;
    App.single.skillId = id;
    App.single.triggers = {};
    App.single.castIndex = 0;
    App.ensureSingle(true);
    if (App.route.view === 'diagnose') patchView('single', function (r) { views.diagnose.patch(r, App.state, 'single'); });
    refreshVerifyCal(true);
  }
  function onSingleState(el) {
    var k = el.getAttribute('data-single-state');
    if (!k) return;
    App.single.states = App.single.states || {};
    App.single.states[k] = el.checked ? 1 : 0;
    App.ensureSingle(true);
    if (App.route.view === 'diagnose') patchView('single', function (r) { views.diagnose.patch(r, App.state, 'single'); });
    refreshVerifyCal(true);
  }
  /* 单发动态量（用户 2026-12-30 口径）：这一发命中瞬间的具体值，由用户直接填；
     引擎不推算层数、不乘覆盖率。蓝量充盈界面用 0–100%，存 0–1。 */
  function onSingleDyn(el) {
    var k = el.getAttribute('data-single-dyn');
    if (!k) return;
    App.single.dyn = App.single.dyn || App.defaultSingleDyn();
    if (el.type === 'checkbox') App.single.dyn[k] = el.checked ? 1 : 0;
    else if (el.tagName === 'SELECT') App.single.dyn[k] = el.value;
    else {
      if (k === 'stacks' && el.value === '') App.single.dyn[k] = null;
      else {
        var n = Number(el.value);
        if (!isFinite(n)) n = 0;
        if (k === 'manaFill') n = Math.max(0, Math.min(100, n)) / 100;
        App.single.dyn[k] = n;
      }
    }
    App.ensureSingle(true);
    if (App.route.view === 'diagnose') patchView('single', function (r) { views.diagnose.patch(r, App.state, 'single'); });
    refreshVerifyCal(true);
  }

  /* ================= 方案中心 · 构筑装备 ================= */
  function refreshBuild() {
    if (App.route.view !== 'plan') return;
    patchView('build', function (r) { views.plan.patch(r, App.state, 'build'); });
  }
  function onBuildGen(el) {
    if (!App.ui) App.ui = {};
    var g = App.ui.buildGen || (App.ui.buildGen = {});
    var k = el.getAttribute('data-build-gen');
    if (k === 'ilvl') {
      var n = Number(el.value);
      g.ilvl = Number.isFinite(n) && el.value !== '' ? Math.min(2000, Math.max(1, Math.round(n))) : 700;
    } else if (k === 'roll') {
      var r = Number(el.value);
      g.roll = Number.isFinite(r) && el.value !== '' ? Math.min(5, Math.max(0.1, r)) : 1;
    } else g[k] = el.value;
  }
  function onBuildField(el) {
    var key = el.getAttribute('data-key');
    var field = el.getAttribute('data-build-field');
    if (!key || !field) return;
    var ok = true;
    if (field === 'rarity') {
      if (M.RARITY_KEYS.indexOf(el.value) < 0) ok = false;
      else {
        var it = M.setGearRarity(App.state, key, el.value);
        if (!it) { ok = false; DL.toast('切换稀有度失败：该部位无法按此稀有度重建', 'warn'); }
        else if (it.rarity !== el.value) { ok = false; DL.toast('该稀有度不可用，已保留原稀有度', 'warn'); }
      }
    } else if (field === 'ilvl') {
      var raw = el.value === '' ? NaN : Number(el.value);
      if (!Number.isFinite(raw)) { ok = false; DL.toast('装等需为 1–2000 的整数', 'warn'); }
      else { if (!M.setGearIlvl(App.state, key, raw)) { ok = false; DL.toast('设置装等失败', 'warn'); } }
    } else if (field === 'roll') {
      var r = el.value === '' ? NaN : Number(el.value);
      if (!Number.isFinite(r)) { ok = false; DL.toast('掷骰系数需为 0.1–5', 'warn'); }
      else { if (!M.setGearRoll(App.state, key, r)) { ok = false; DL.toast('设置掷骰系数失败', 'warn'); } }
    } else return;
    if (ok) App.touch();
    refreshBuild();
  }
  function onBuildBase(el) {
    var key = el.getAttribute('data-key'), field = el.getAttribute('data-build-base');
    if (!key || !field) return;
    var ok = M.setGearBase(App.state, key, field, el.value);
    if (!ok) { DL.toast('设置基础值覆写失败', 'warn'); refreshBuild(); return; }
    App.touch();
    refreshBuild();
  }
  function onBuildAffix(el) {
    var key = el.getAttribute('data-key'), kind = el.getAttribute('data-build-affix'), idx = Number(el.getAttribute('data-idx'));
    var stat = el.value;
    var ok = stat === '' ? M.removeAffix(App.state, key, kind, idx) : M.setAffix(App.state, key, kind, idx, stat);
    if (!ok) DL.toast('该词条不可用于此部位、已存在，或删除失败', 'warn');
    if (ok) App.touch();
    refreshBuild();
  }
  function onBuildLeg(el) {
    var key = el.getAttribute('data-key'), leg = el.value || '';
    var ok = M.setGearLeg(App.state, key, leg);
    if (!ok) DL.toast('该传奇身份与当前部位 / 职业 / 稀有度不适配', 'warn');
    if (ok) App.touch();
    refreshBuild();
  }
  function onGemChange(el) {
    var row = el.closest('.gem-sock');
    if (!row) return;
    var slot = row.getAttribute('data-gem-key') || row.getAttribute('data-gem-slot'), idx = Number(row.getAttribute('data-gem-idx'));
    var famEl = row.querySelector('[data-gem-fam]'), lvEl = row.querySelector('[data-gem-lv]');
    var fam = famEl ? famEl.value : '';
    var lv = lvEl ? Number(lvEl.value) || 1 : 1;
    var ok = M.setGem(App.state, slot, idx, fam, lv);
    if (!ok) DL.toast('宝石镶嵌失败：该孔位或宝石家族不可用', 'warn');
    App.touch();
    refreshBuild();
  }
  function onRuneChange(el) {
    var row = el.closest('.rune-row');
    if (!row) return;
    var isSlot = el.hasAttribute('data-rune-slot');
    var idx = Number(isSlot ? el.getAttribute('data-rune-slot') : el.getAttribute('data-rune-level'));
    var idEl = row.querySelector('[data-rune-slot]'), lvEl = row.querySelector('[data-rune-level]');
    var id = idEl ? idEl.value : '';
    var lv = lvEl ? Number(lvEl.value) || 1 : 1;
    var ok = M.setRuneSlot(App.state, idx, id, lv);
    if (!ok) DL.toast(id ? '该符文不可用，或已镶在其它槽位' : '清空符文槽失败', 'warn');
    App.touch();
    refreshBuild();
  }
  function onMinionField(el) {
    var f = el.getAttribute('data-minion-field');
    var st = App.state, ok = true;
    if (f === 'id') {
      if (!M.setMinionId(st, el.value || '')) { ok = false; DL.toast('该仆从不可用', 'warn'); }
      else if (!el.value) { /* 清空仆从保留等级与装备设置，回选时继续沿用 */ }
    } else if (f === 'level') {
      ok = M.setMinionLevel(st, el.value) !== false;
    } else if (f === 'reins') {
      ok = M.setMinionReins(st, !!el.checked) !== false;
    } else if (f === 'synergy') {
      var v = el.value || '';
      if (!v) ok = M.setMinionSynergy(st, '') !== false;
      else { var p = v.split('|'); ok = M.setMinionSynergy(st, p[0], Number(p[1])) !== false; }
      if (!ok) DL.toast('该协同被动不可用', 'warn');
    } else if (f === 'gear-rarity') {
      ok = M.setMinionGear(st, { rarity: el.value }) !== null;
      if (!ok) DL.toast('切换仆从装备稀有度失败', 'warn');
    } else if (f === 'gear-ilvl') {
      var n = el.value === '' ? NaN : Number(el.value);
      ok = Number.isFinite(n) && M.setMinionGear(st, { ilvl: n }) !== null;
      if (!ok) DL.toast('仆从装备装等需为 1–2000 的整数', 'warn');
    } else if (f === 'gear-roll') {
      var r = el.value === '' ? NaN : Number(el.value);
      ok = Number.isFinite(r) && M.setMinionGear(st, { roll: r }) !== null;
      if (!ok) DL.toast('仆从装备掷骰系数需为 0.1–5', 'warn');
    } else return;
    if (ok) App.touch();
    refreshBuild();
  }
  function onMinionAffix(el) {
    var idx = Number(el.getAttribute('data-minion-affix'));
    var val = el.value;
    var ok = val === '' ? M.removeMinionAffix(App.state, idx) : M.setMinionAffix(App.state, idx, val);
    if (!ok) DL.toast('该词条不可用于仆从装备或已存在', 'warn');
    if (ok) App.touch();
    refreshBuild();
  }

  /* ================= 启动 ================= */
  function onKeydown(e) {
    var t = e.target;
    if (!t || !t.matches || !t.matches('[data-ask-input]')) return;
    if (e.key !== 'Enter' && e.keyCode !== 13) return;
    e.preventDefault();
    var btn = t.parentNode && t.parentNode.querySelector('[data-action="ver-ask-submit"]');
    if (btn) btn.click();
  }
  function bind() {
    root.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', onKeydown);
  }
  function boot() {
    try {
      App.boot();
      if (window.DLDecide) window.DLDecide.install();
    } catch (e) {
      if (window.console && console.error) console.error('[app] boot failed', e);
      if (root) root.innerHTML = '<div class="view boot-fail"><div class="glass">' + ui.errorBox('应用启动失败：' + ((e && e.message) || e)) + '</div></div>';
      return;
    }
    App.onChrome = updateChrome;
    App.afterCompute = afterCompute;
    App.onMarginalsProgress = onMargProgress;
    App.onOptimizeProgress = onOptProgress;
    bind();
    renderRoute();
    /* 首次计算：同步 flush，避免首屏空等；App.touch 同时落盘当前方案 */
    App.touch();
    App.flush();
    updateChrome();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
