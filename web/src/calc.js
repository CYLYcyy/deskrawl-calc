/* Deskrawl Lab Web 2.0 · calc.js
 * 应用状态机与计算调度：当前方案重算（防抖）、A/B 对比、天赋边际、贪心试算、单发验算。
 * 全部数字只来自 Engine.simulate / Engine.singleShot / Engine.singleShotStateCosts。
 */
(function () {
  'use strict';
  var DL = window.DL, D = window.DESKRAWL_DATA, E = window.Engine, M = DL.model;
  if (!DL || !D || !E || !M) throw new Error('calc.js 需要 core/model/engine 先加载');

  var App = (DL.App = {
    ready: false,
    state: null,
    res: null,
    err: '',
    busy: false,
    computedAt: 0,
    route: { view: 'plan', sub: '' },
    onChrome: null,
    afterCompute: null,
    onOptimizeProgress: null,
    onMarginalsProgress: null,
    single: { skillId: '', critHit: 0, states: {}, triggers: {}, castIndex: 0, dyn: null, result: null, costs: null, err: '', sig: '' },
    compare: { a: null, aRes: null, aErr: '', aMs: 0, aSig: '', aDuration: 0 },
    marginals: { sig: '', status: 'idle', baseDps: null, items: {}, specs: [], done: 0, total: 0, error: '', token: 0 },
    opt: { status: 'idle', rounds: [], totalRounds: M.TALENT_CAP, done: 0, baseDps: null, currentDps: null, result: null, error: '', elapsedMs: 0, evals: 0, token: 0, startedAt: 0, sourceSig: '', applied: false, note: '' }
  });

  function now() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }
  function errText(e) { return String((e && e.message) || e || '未知错误'); }
  function sig(s) { return JSON.stringify([s.cls, s.gear, s.skills, s.skillLevels, s.talents, s.legendaries, s.scenario]); }
  function sigNoTalents(s) { return JSON.stringify([s.cls, s.gear, s.skills, s.skillLevels, s.legendaries, s.scenario]); }

  /* ---------------- 当前方案计算 ---------------- */
  function doCompute() {
    var t0 = now();
    var errs = M.validateState(App.state);
    if (App.inputErr) errs.unshift(App.inputErr);
    if (errs.length) {
      App.res = null; App.err = errs.join('；'); App.busy = false; App.computedAt = Date.now();
      if (App.afterCompute) App.afterCompute();
      return;
    }
    try {
      var cfg = M.buildCfg(App.state);
      var r = E.simulate(cfg, { duration: cfg.duration });
      App.res = { r: r, cfg: cfg, ms: now() - t0, at: Date.now() };
      App.err = '';
    } catch (e) {
      App.res = null; App.err = '引擎模拟失败：' + errText(e);
    }
    App.busy = false;
    App.computedAt = Date.now();
    if (App.afterCompute) App.afterCompute();
  }
  App.doCompute = doCompute;

  var debouncedCompute = DL.debounce(function () { doCompute(); }, 140);
  App.touch = function (opts) {
    opts = opts || {};
    M.saveCurrent(App.state);
    App.busy = true;
    if (App.onChrome) App.onChrome();
    debouncedCompute();
  };
  App.flush = function () {
    debouncedCompute.cancel();
    doCompute();
  };

  /* 单次、不落盘的影子模拟（用于对比 / 探索） */
  function simulateState(state, opts) {
    opts = opts || {};
    var t0 = now();
    try {
      var cfg = M.buildCfg(state);
      var r = E.simulate(cfg, { duration: cfg.duration, lite: !!opts.lite });
      return { ok: true, r: r, cfg: cfg, ms: now() - t0 };
    } catch (e) {
      return { ok: false, error: errText(e), ms: now() - t0 };
    }
  }
  function liteDps(state) {
    var res = simulateState(state, { lite: true });
    return res.ok ? res.r.dps : NaN;
  }
  App.simulateState = simulateState;
  App.liteDps = liteDps;

  /* ---------------- A/B 对比 ---------------- */
  var COMPARE_KEY = 'compareBase';
  App.loadCompareBase = function () {
    var raw = DL.store.get(COMPARE_KEY, null);
    if (raw) {
      try { App.compare.a = M.normalizeState(raw); } catch (e) { App.compare.a = null; }
    }
    if (!App.compare.a && App.state) { App.compare.a = DL.clone(App.state); DL.store.set(COMPARE_KEY, App.compare.a); }
  };
  App.setCompareBase = function (state) {
    App.compare.a = DL.clone(state);
    App.compare.aRes = null; App.compare.aSig = ''; App.compare.aErr = '';
    DL.store.set(COMPARE_KEY, App.compare.a);
  };
  App.ensureCompare = function () {
    if (!App.compare.a) App.loadCompareBase();
    if (!App.compare.a) App.setCompareBase(App.state);
    var a = App.compare.a;
    var wantSig = sig(a);
    if (App.compare.aSig === wantSig && (App.compare.aRes || App.compare.aErr)) return;
    var res = simulateState(a);
    App.compare.aSig = wantSig;
    if (res.ok) { App.compare.aRes = res; App.compare.aErr = ''; App.compare.aMs = res.ms; }
    else { App.compare.aRes = null; App.compare.aErr = res.error; App.compare.aMs = res.ms; }
  };
  App.compareA = function () { App.ensureCompare(); return App.compare.a; };
  /* 当前（B）的周期结果直接复用 App.res；B 就是当前方案 */
  App.compareB = function () { return App.res; };

  /* ---------------- 天赋边际（配点台） ---------------- */
  /* 候选：当前可加的 +1 点；专精行内已选别项时为「切换」候选；门槛未解锁/已满/预算用尽不产生候选 */
  function marginalSpecs(state) {
    var st = M.talentStatus(state), idx = M.talentIndex(state.cls), out = [];
    st.rows.forEach(function (row) {
      if (!row.unlocked) return;
      row.items.forEach(function (it) {
        if (it.canAdd) out.push({ id: it.tal.id, type: 'add', name: it.tal.name, from: null, rowAt: row.at, nextRank: it.rank + 1 });
        else if (it.switchFrom) {
          var fromRank = Math.floor(Number(state.talents[it.switchFrom]) || 0);
          if (st.total - fromRank + 1 <= st.cap) {
            out.push({ id: it.tal.id, type: 'switch', name: it.tal.name, from: it.switchFrom, fromName: idx[it.switchFrom] ? idx[it.switchFrom].tal.name : it.switchFrom, rowAt: row.at, nextRank: 1 });
          }
        }
      });
    });
    return out;
  }
  function applySpec(state, spec) {
    var next = DL.clone(state);
    if (spec.type === 'switch') {
      var idx = M.talentIndex(next.cls), d = idx[spec.id];
      if (d) d.row.items.forEach(function (t) { if (t.id !== spec.id) delete next.talents[t.id]; });
      next.talents[spec.id] = 1;
    } else {
      next.talents[spec.id] = (Math.floor(Number(next.talents[spec.id]) || 0)) + 1;
    }
    return next;
  }
  App.applySpec = applySpec;
  App.marginalSpecs = marginalSpecs;

  App.ensureMarginals = function (force) {
    var s = App.state;
    var sSig = sig(s);
    var mg = App.marginals;
    if (!force && mg.sig === sSig && (mg.status === 'done' || mg.status === 'running')) return;
    mg.token += 1;
    var token = mg.token;
    mg.sig = sSig; mg.status = 'running'; mg.items = {}; mg.done = 0; mg.total = 0; mg.error = '';
    mg.baseDps = null;
    var base = liteDps(s);
    if (!Number.isFinite(base)) { mg.status = 'error'; mg.error = '基准 DPS 计算失败'; if (App.onMarginalsProgress) App.onMarginalsProgress(); return; }
    var specs = marginalSpecs(s);
    mg.specs = specs; mg.total = specs.length; mg.baseDps = base;
    if (!specs.length) {
      mg.status = 'done'; mg.done = 0;
      if (App.onMarginalsProgress) App.onMarginalsProgress();
      return;
    }
    if (App.onMarginalsProgress) App.onMarginalsProgress();
    var i = 0;
    function chunk() {
      if (token !== App.marginals.token) return;
      if (App.route.view !== 'allocate') { mg.status = 'idle'; return; }
      var t0 = now();
      var count = 0;
      while (i < specs.length && count < 4 && now() - t0 < 24) {
        var sp = specs[i++];
        var next = applySpec(s, sp);
        var d = liteDps(next);
        if (Number.isFinite(d)) mg.items[sp.id] = { dps: d, delta: d - base, pct: base > 0 ? (d - base) / base * 100 : 0, type: sp.type, from: sp.from, fromName: sp.fromName, nextRank: sp.nextRank, ok: true };
        else mg.items[sp.id] = { ok: false, delta: NaN, pct: NaN, type: sp.type, from: sp.from, nextRank: sp.nextRank };
        mg.done = i; count++;
      }
      if (i >= specs.length) {
        mg.status = 'done';
        if (App.onMarginalsProgress) App.onMarginalsProgress();
      } else {
        if (App.onMarginalsProgress) App.onMarginalsProgress();
        setTimeout(chunk, 0);
      }
    }
    setTimeout(chunk, 0);
  };

  /* ---------------- 最优台：天赋贪心试算 ---------------- */
  App.startOptimize = function () {
    var opt = App.opt;
    opt.token += 1;
    var token = opt.token;
    opt.status = 'running'; opt.rounds = []; opt.done = 0; opt.totalRounds = M.TALENT_CAP;
    opt.baseDps = null; opt.currentDps = null; opt.result = null; opt.error = ''; opt.note = '';
    opt.evals = 0; opt.applied = false; opt.startedAt = now(); opt.elapsedMs = 0;
    var source = DL.clone(App.state);
    source.talents = {};
    opt.sourceSig = sigNoTalents(source);
    opt.baseStateSig = sig(source);
    var baseDps = liteDps(source);
    if (!Number.isFinite(baseDps)) {
      opt.status = 'error'; opt.error = '起始 DPS 计算失败，无法开始试算';
      if (App.onOptimizeProgress) App.onOptimizeProgress();
      return;
    }
    opt.baseDps = baseDps;
    opt.currentDps = baseDps;
    if (App.onOptimizeProgress) App.onOptimizeProgress();
    var work = source;
    var curDps = baseDps;

    function round() {
      if (token !== App.opt.token) return;
      var st = M.talentStatus(work);
      if (st.total >= st.cap) { finish(); return; }
      var specs = marginalSpecs(work);
      if (!specs.length) { finish('候选节点为空，提前停止'); return; }
      var best = null;
      for (var k = 0; k < specs.length; k++) {
        var sp = specs[k];
        var next = applySpec(work, sp);
        var d = liteDps(next);
        opt.evals += 1;
        if (!Number.isFinite(d)) continue;
        var gain = d - curDps;
        if (!best || gain > best.gain + 1e-9) best = { spec: sp, next: next, dps: d, gain: gain };
      }
      if (!best) { finish('所有候选节点均无法计算，提前停止'); return; }
      if (best.gain < 0) { finish('所有候选节点的边际收益均为负，提前停止（贪心不采纳负收益）'); return; }
      var before = curDps;
      work = best.next; curDps = best.dps;
      opt.rounds.push({
        round: opt.rounds.length + 1, id: best.spec.id, name: best.spec.name, type: best.spec.type,
        fromName: best.spec.fromName || '', rowAt: best.spec.rowAt, rank: best.spec.nextRank,
        before: before, after: best.dps, gain: best.gain, pct: before > 0 ? best.gain / before * 100 : 0
      });
      opt.done = opt.rounds.length;
      opt.currentDps = curDps;
      opt.elapsedMs = now() - opt.startedAt;
      if (App.onOptimizeProgress) App.onOptimizeProgress();
      setTimeout(round, 0);
    }

    function finish(note) {
      if (token !== App.opt.token) return;
      opt.note = note || '';
      opt.elapsedMs = now() - opt.startedAt;
      var finalState = DL.clone(work);
      var fullRes = simulateState(finalState, { lite: false });
      opt.result = {
        talents: DL.clone(work.talents),
        points: M.talentPoints(work),
        liteDps: curDps,
        fullDps: fullRes.ok ? fullRes.r.dps : null,
        fullTotal: fullRes.ok ? fullRes.r.total : null,
        fullError: fullRes.ok ? '' : fullRes.error,
        rounds: opt.rounds.length,
        evals: opt.evals,
        elapsedMs: opt.elapsedMs
      };
      opt.status = 'done';
      opt.currentDps = curDps;
      if (App.onOptimizeProgress) App.onOptimizeProgress();
    }

    setTimeout(round, 0);
  };
  App.cancelOptimize = function () {
    var opt = App.opt;
    if (opt.status !== 'running') return;
    opt.token += 1;
    opt.status = 'cancelled';
    opt.elapsedMs = now() - opt.startedAt;
    if (App.onOptimizeProgress) App.onOptimizeProgress();
  };
  App.applyOptimize = function () {
    var opt = App.opt;
    if (!opt.result) return { ok: false };
    App.state.talents = DL.clone(opt.result.talents);
    opt.applied = true;
    App.touch();
    return { ok: true };
  };

  /* ---------------- 单发验算（诊断台 · 单发） ---------------- */
  App.STATE_LABELS = {
    vulnerable: '易伤', elite: '精英 / Boss', healthy: '健康', injured: '受伤', slowed: '减速', immobilized: '定身',
    bleeding: '流血', poisoned: '中毒', burning: '灼烧', distant: '远距'
  };
  App.defaultSingleStates = function (state) {
    var sc = state.scenario || {}, out = {};
    E.STATE_KEYS.forEach(function (k) {
      if (k === 'vulnerable') out[k] = (Number(sc.vulnUptime) || 0) > 0 ? 1 : 0;
      else if (k === 'elite') out[k] = sc.enemyElite ? 1 : 0;
      else if (k === 'healthy') out[k] = (Number(sc.healthyUptime) || 0) > 0 ? 1 : 0;
      else if (k === 'injured') out[k] = (Number(sc.injuredUptime) || 0) > 0 ? 1 : 0;
      else if (k === 'slowed') out[k] = (Number(sc.slowedUptime) || 0) > 0 ? 1 : 0;
      else if (k === 'immobilized') out[k] = (Number(sc.immobilizedUptime) || 0) > 0 ? 1 : 0;
      else out[k] = 0;
    });
    return out;
  };
  /* 单发页可选技能：当前职业全部技能（普攻 / 强力 / 特殊；含未上槽的，便于验算） */
  App.singleSkillPool = function (cls) {
    var c = D.CLASSES[cls];
    var out = [];
    c.basics.forEach(function (s) { out.push({ s: s, group: '普通攻击' }); });
    c.strongs.forEach(function (s) { out.push({ s: s, group: '强力攻击' }); });
    c.specials.forEach(function (s) { out.push({ s: s, group: '特殊技能' }); });
    return out;
  };
  /* 单发「动态量」（用户 2026-12-30 口径）：这一发命中瞬间的具体值，由用户直接填。
     不是覆盖率、不由引擎推算；只在该构筑/该状态存在时才有意义。
  manaFill 0–1（充能指环按蓝量充盈折算 bpz，进 bpy 类型伤括号）；reckoningStacks 0–50（魔翼之锤暴击叠层）；
     brittleStacks 0–100（脆裂每层暴伤 +5%，作用区 crit/taken）；aura/auraLevel（烈焰光环）；
     momentum（奥术动能：放特殊技后基础攻击 +40%）；potionBuff（战饮：喝药后全伤 +35%）。 */
  App.defaultSingleDyn = function () {
    return { manaFill: 1, reckoningStacks: 0, brittleStacks: 0, brittleZone: 'crit', aura: 0, auraLevel: 10, momentum: 0, potionBuff: 0, stacks: null, chi: 0, near: 0 };
  };
  App.singleDynOpts = function (sg) {
    var d = (sg && sg.dyn) || App.defaultSingleDyn();
    return {
      manaFill: d.manaFill, reckoningStacks: d.reckoningStacks, brittleStacks: d.brittleStacks,
      brittleZone: d.brittleZone, aura: d.aura, auraLevel: d.auraLevel, momentum: d.momentum, potionBuff: d.potionBuff,
      stacks: (d.stacks == null || d.stacks === '') ? null : Number(d.stacks),
      chi: Number(d.chi) || 0, near: Number(d.near) || 0
    };
  };
  App.ensureSingle = function (sync) {
    var state = App.state, sg = App.single;
    var pool = App.singleSkillPool(state.cls);
    var ids = pool.map(function (x) { return x.s.id; });
    if (!sg.skillId || ids.indexOf(sg.skillId) < 0) {
      var prefer = [state.skills.strong, state.skills.basic, state.skills.special1, state.skills.special2].filter(function (x) { return x && ids.indexOf(x) >= 0; })[0] || ids[0];
      sg.skillId = prefer; sg.triggers = {}; sg.castIndex = 0;
    }
    if (!sg.states || !Object.keys(sg.states).length || sg._cls !== state.cls) {
      sg.states = App.defaultSingleStates(state); sg._cls = state.cls;
    }
    E.STATE_KEYS.forEach(function (k) { if (sg.states[k] == null) sg.states[k] = 0; sg.states[k] = sg.states[k] ? 1 : 0; });
    sg.critHit = sg.critHit ? 1 : 0;
    if (!sg.dyn || typeof sg.dyn !== 'object') sg.dyn = App.defaultSingleDyn();
    var dyn = sg.dyn;
    dyn.manaFill = isFinite(Number(dyn.manaFill)) ? Math.max(0, Math.min(1, Number(dyn.manaFill))) : 1;
    dyn.reckoningStacks = isFinite(Number(dyn.reckoningStacks)) ? Math.max(0, Math.min(50, Math.round(Number(dyn.reckoningStacks)))) : 0;
    dyn.brittleStacks = isFinite(Number(dyn.brittleStacks)) ? Math.max(0, Math.min(100, Math.round(Number(dyn.brittleStacks)))) : 0;
    dyn.brittleZone = dyn.brittleZone === 'taken' ? 'taken' : 'crit';
    dyn.aura = dyn.aura ? 1 : 0;
    dyn.auraLevel = isFinite(Number(dyn.auraLevel)) ? Math.max(1, Math.min(10, Math.round(Number(dyn.auraLevel)))) : 10;
    dyn.momentum = dyn.momentum ? 1 : 0;
    dyn.potionBuff = dyn.potionBuff ? 1 : 0;
    dyn.stacks = (dyn.stacks == null || dyn.stacks === '') ? null : (isFinite(Number(dyn.stacks)) ? Math.max(0, Math.min(10, Math.round(Number(dyn.stacks)))) : null);
    dyn.chi = isFinite(Number(dyn.chi)) ? Math.max(0, Math.min(30, Math.round(Number(dyn.chi)))) : 0;
    dyn.near = isFinite(Number(dyn.near)) ? Math.max(0, Math.min(10, Math.round(Number(dyn.near)))) : 0;
    var mySig = JSON.stringify([sig(state), sg.skillId, sg.critHit, sg.states, sg.triggers, sg.castIndex, dyn]);
    if (sg.sig === mySig && sg.result && !sync) return sg.result;
    sg.sig = mySig;
    try {
      var cfg = M.buildCfg(state);
      var opts = { critHit: sg.critHit, states: DL.clone(sg.states), triggers: DL.clone(sg.triggers) };
      Object.keys(App.singleDynOpts(sg)).forEach(function (k) { opts[k] = sg.dyn[k]; });
      if (sg.castIndex) opts.castIndex = sg.castIndex;
      var ss = E.singleShot(cfg, sg.skillId, opts);
      var cOpts = { critHit: sg.critHit, states: DL.clone(sg.states) };
      Object.keys(App.singleDynOpts(sg)).forEach(function (k) { cOpts[k] = sg.dyn[k]; });
      var costs = E.singleShotStateCosts(cfg, sg.skillId, cOpts);
      sg.result = ss; sg.costs = costs; sg.err = '';
      /* 若调用方给了非法 castIndex，引擎可能抛错；已在上方捕获 */
    } catch (e) {
      sg.result = null; sg.costs = null; sg.err = '单发验算失败：' + errText(e);
    }
    return sg.result;
  };

  /* ---------------- 启动 ---------------- */
  App.boot = function () {
    var saved = null;
    try { saved = M.loadCurrent(); } catch (e) { saved = null; }
    App.state = saved || M.presetA();
    App.loadCompareBase();
    App.ready = true;
  };

  /* 常用派生：当前结果是否可展示 */
  App.hasRes = function () { return !!(App.res && App.res.r); };
  App.sig = function (s) { return sig(s); };
})();
