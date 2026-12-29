/* Deskrawl Lab · 桌面端原生桥（WPF + WebView2 host bridge）
 *
 * 只在 WebView2 宿主里生效：window.chrome.webview 存在时挂 window.DeskrawlNative，
 * 并在右下角挂一个「桌面端原生 · 读取游戏构筑」入口（内存只读导入 / 存档文件读取）。
 * 普通浏览器（flow visual 的 web 断言）下本文件什么都不做：
 * window.DeskrawlNative === undefined，页面与网页端完全一致。
 *
 * 职责边界：本文件只负责「取数 → 交给桌面端宿主」；读取、文件对话框、引擎调用都在 C# / bridge.mjs。
 * 导入后的方案写回沿用页面自己的路径（同一状态模型、同一字段、同一自动保存）；不实现任何算法。
 */
(function () {
  'use strict';

  var wv = window.chrome && window.chrome.webview;
  if (!wv || typeof wv.postMessage !== 'function') return;

  /* ---------- 错误收集（gate 用它断言桌面端页面无控制台错误） ---------- */
  var errors = [];
  window.addEventListener('error', function (e) {
    errors.push(String((e && e.message) || 'error'));
  });
  window.addEventListener('unhandledrejection', function (e) {
    errors.push('unhandledrejection: ' + String((e && e.reason && e.reason.message) || (e && e.reason) || ''));
  });
  if (window.console && typeof console.error === 'function' && !console.error.__dlNativeWrapped) {
    var origError = console.error.bind(console);
    var wrappedError = function () {
      try {
        errors.push(Array.prototype.slice.call(arguments).map(function (x) {
          return (x && x.stack) ? String(x.stack) : String(x);
        }).join(' '));
      } catch (e) { /* noop */ }
      origError.apply(console, arguments);
    };
    wrappedError.__dlNativeWrapped = true;
    console.error = wrappedError;
  }

  /* ---------- 请求/响应通道 ---------- */
  var seq = 0;
  var pending = {};
  var fixtureResult = null;
  var lastImport = null;

  wv.addEventListener('message', function (ev) {
    var m = ev.data;
    if (!m || typeof m !== 'object') return;
    if (m.__hostEvent === 'fixture') { handleFixture(m); return; }
    var p = m.id != null ? pending[m.id] : null;
    if (p) { delete pending[m.id]; p.resolve(m); }
  });

  function request(payload, timeoutMs) {
    return new Promise(function (resolve) {
      var id = 'n' + (++seq);
      var timer = null;
      var settled = false;
      function finish(r) {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        delete pending[id];
        resolve(r);
      }
      pending[id] = { resolve: finish };
      payload.id = id;
      if (timeoutMs) {
        timer = setTimeout(function () {
          finish({ ok: false, code: 'timeout', message: '桌面端宿主没有在 ' + Math.round(timeoutMs / 1000) + ' 秒内响应。' });
        }, timeoutMs);
      }
      try { wv.postMessage(payload); } catch (e) {
        finish({ ok: false, code: 'bridge-send-failed', message: '与桌面端宿主通信失败：' + errText(e) });
      }
    });
  }

  function errText(e) { return String((e && e.message) || e || '未知错误'); }

  /* ---------- 公开 API（host bridge） ---------- */
  var api = {
    host: 'deskrawl-wpf',
    available: true,
    status: function () { return request({ cmd: 'status' }, 6000); },
    memoryStatus: function () { return request({ cmd: 'memoryStatus' }, 12000); },
    importMemory: function () { return request({ cmd: 'importMemory' }, 90000); },
    importSave: function () { return request({ cmd: 'importSave' }, 600000); }
  };
  window.DeskrawlNative = api;

  var HINTS = {
    'no-process': '请先启动 Deskrawl 游戏并进入角色界面，再回来重试；也可以点「读取存档文件…」，或关闭本面板后在页面里手动输入构筑。',
    'access-denied': '游戏和桌面端请在同一用户会话下运行；如果游戏以管理员身份启动，桌面端也要以管理员身份启动。',
    'fingerprint': '游戏可能已更新，内存偏移与当前桌面端不匹配。请更新桌面端，或改用「读取存档文件…」/ 手动输入。',
    'verify-failed': '请回到角色界面、等游戏稳定（不要在加载/切图/结算中）后再点一次；也可以读取存档文件。',
    'not-loaded': '请让游戏停留在角色界面（不要停在登录/加载/结算），然后再试一次。',
    'wrong-arch': '请使用 64 位桌面端读取 64 位游戏进程。',
    'engine-failed': '引擎计算没有完成；可以重试，或关闭面板后在页面里手动核对。',
    'throttled': '桌面端不会在后台轮询：请等 1 秒后再点一次。',
    'timeout': '宿主没有及时响应，可以重试；若反复超时请重启桌面端。',
    'cancelled': ''
  };
  function hintOf(res) {
    if (res && res.hint) return res.hint;
    return HINTS[res && res.code] || '可以重试；若仍失败，请改用手动输入或读取存档文件。';
  }
  /* 失败面板显式回答「哪一步」：按错误码映射到读取 / 应用链路中的具体步骤。 */
  var STEP_BY_CODE = {
    'no-process': '读取第 1 步 · 定位游戏进程',
    'wrong-arch': '读取第 1 步 · 检查进程架构',
    'not-loaded': '读取第 2 步 · 检查 GameAssembly.dll 加载',
    'fingerprint': '读取第 3 步 · 校验版本指纹',
    'access-denied': '读取第 4 步 · 只读打开游戏进程',
    'engine-failed': '读取第 5 步 · 读取并解析属性池',
    'timeout': '读取 · 等待桌面端响应',
    'throttled': '按钮防连点 · 未发起读取',
    'engine-not-ready': '应用前 · 等待页面引擎就绪',
    'validate-failed': '应用第 1 步 · 校验导入后的方案',
    'map-failed': '应用第 1 步 · 映射导入数据到当前构筑',
    'apply-failed': '应用第 2 步 · 写回当前方案',
    'compute-failed': '应用第 3 步 · 引擎重算',
    'save-failed': '读取 · 读取存档文件'
  };

  /* 换数据源作新起点：导入成功后，旧角色上的撤销点与旧解不再可能回写当前方案。
     只清「能回到旧角色」的栈：A/B 撤销点、组合最优的撤销/结果、天赋贪心结果；
     保留玩家显式设置的 A/B 基准 A（口径参照，不是可回写快照）。 */
  function invalidateOldSolutions() {
    var DL = window.DL || {};
    var App = DL.App || {};
    try { if (App.compare) App.compare.undo = null; } catch (e) { /* noop */ }
    try {
      var cs = window.DLCombo && window.DLCombo._store;
      if (cs) {
        if (cs.job && cs.job.timer) clearTimeout(cs.job.timer);
        cs.job = null;
        cs.status = 'idle';
        cs.result = null;
        cs.partial = null;
        cs.undo = null;
        cs.applied = false;
        cs.appliedSig = '';
        cs.error = '';
        cs.log = [];
      }
    } catch (e2) { /* noop */ }
    try {
      var opt = App.opt;
      if (opt) {
        if (typeof opt.token === 'number') opt.token += 1;
        opt.status = 'idle';
        opt.rounds = [];
        opt.done = 0;
        opt.baseDps = null;
        opt.currentDps = null;
        opt.result = null;
        opt.error = '';
        opt.note = '';
        opt.applied = false;
        opt.evals = 0;
        opt.startedAt = 0;
        opt.elapsedMs = 0;
      }
    } catch (e3) { /* noop */ }
  }

  /* ---------- cfg → 当前方案（沿用页面自己的状态模型与自动保存） ---------- */
  /* engine/bridge.mjs 的 cfgFromMemory / cfgFromSave 把技能读成 skillsSeen 数组
     （[{id, level, raw}]），而 state.skills 是四槽对象。数组/非对象不写入：
     保留当前技能栏，避免 normalizeState 回退成默认技能并丢掉 skillLevels。 */
  function isNonSlotSkills(s) {
    return s == null || typeof s !== 'object' || Array.isArray(s);
  }

  function applyCfg(cfg, meta) {
    var DL = window.DL || {};
    var M = DL.model, App = DL.App;
    if (!M || !App || !App.state) {
      return { ok: false, code: 'engine-not-ready', message: '页面引擎尚未就绪，暂时无法导入。' };
    }
    var prev = App.state;
    var beforeDps = (App.res && App.res.r && isFinite(Number(App.res.r.dps))) ? Number(App.res.r.dps) : null;
    var beforeMain = (prev.gear && isFinite(Number(prev.gear.main))) ? Number(prev.gear.main) : null;
    var next;
    try {
      if (typeof M.stateFromCfg === 'function') {
        var stateCfg = cfg;
        if (isNonSlotSkills(cfg && cfg.skills)) {
          stateCfg = Object.assign({}, cfg);
          delete stateCfg.skills;
        }
        next = M.stateFromCfg(stateCfg, prev);
      } else next = fallbackFromCfg(cfg, prev);
    } catch (e) {
      return { ok: false, code: 'map-failed', message: '导入数据无法映射到当前方案：' + errText(e) };
    }
    var verr = [];
    try { verr = (typeof M.validateState === 'function' ? M.validateState(next) : []) || []; } catch (e) { verr = ['校验异常：' + errText(e)]; }
    if (verr.length) {
      return { ok: false, code: 'validate-failed', message: '导入后的方案未通过校验：' + verr.join('；') };
    }
    try {
      /* 与 app.js 的 loadStateIntoApp 同一条写回路径：换 state → 清影子态 → touch（自动保存）→ flush（重算）→ 重渲染 */
      App.state = next;
      if (App.single) { App.single.sig = ''; App.single.result = null; App.single.got = undefined; }
      if (App.opt) App.opt.applied = false;
      if (!App.ui) App.ui = {};
      if (App.ui.tlPick) App.ui.tlPick = null;
      App.touch();
      App.flush();
      window.dispatchEvent(new Event('hashchange'));
    } catch (e2) {
      try { App.state = prev; App.touch(); App.flush(); window.dispatchEvent(new Event('hashchange')); } catch (e3) { /* noop */ }
      return { ok: false, code: 'apply-failed', message: '写回当前方案失败：' + errText(e2) };
    }
    if (!App.res || !App.res.r || App.err) {
      var msg = App.err || '引擎没有返回结果';
      try { App.state = prev; App.touch(); App.flush(); window.dispatchEvent(new Event('hashchange')); } catch (e4) { /* noop */ }
      return { ok: false, code: 'compute-failed', message: '导入的数据读取成功，但应用到当前方案后计算失败：' + msg, hint: '已恢复导入前的方案，没有留下半截状态。' };
    }
    /* 校验、重算都已通过，才把旧数据源的撤销点与旧解作废；失败/回滚路径不动它们。 */
    invalidateOldSolutions();
    try { window.dispatchEvent(new Event('hashchange')); } catch (eRe) { /* noop */ }
    var afterDps = isFinite(Number(App.res.r.dps)) ? Number(App.res.r.dps) : null;
    var afterMain = (App.state.gear && isFinite(Number(App.state.gear.main))) ? Number(App.state.gear.main) : null;
    var summary = summarize(cfg, meta);
    var pct = (beforeMain != null && afterMain != null && beforeMain > 0) ? ((afterMain / beforeMain - 1) * 100) : null;
    var out = {
      ok: true, applied: true, summary: summary,
      mainBefore: beforeMain, mainAfter: afterMain, mainPct: pct,
      dpsBefore: beforeDps, dpsAfter: afterDps,
      at: new Date().toISOString()
    };
    lastImport = out;
    window.__DL_NATIVE_LAST_IMPORT__ = out;
    /* 只读诊断镜像：仅供探针/后续「桌面端候选来自内存仓库」核对，页面不回读、不写回、不参与计算。 */
    try {
      window.__DL_NATIVE_IMPORTED__ = {
        cfg: cfg, meta: Object.assign({}, meta || {}),
        summary: summary, at: out.at
      };
    } catch (eImp) { /* noop */ }
    return out;
  }

  function isMinionEquipped(it) {
    return !!(it && (it.slotId === 'Minion' || Number(it.slot) === 12));
  }

  function summarize(cfg, meta) {
    var DL = window.DL || {};
    var info = (cfg && cfg.importInfo) || {};
    var src = (meta && meta.source) || 'memory';
    var modeRaw = info.mode || (meta && meta.mode) || '';
    var mode = modeRaw === 'beta' ? 'β 逐件读取' : modeRaw === 'alpha' ? 'α 聚合读取' : (src === 'save' ? '存档读取' : '内存读取');
    var classKey = (cfg && (cfg.classKey || cfg.cls)) || '';
    var D = window.DESKRAWL_DATA || {};
    var clsName = (D.CLASSES && D.CLASSES[classKey] && D.CLASSES[classKey].name) || classKey || '—';
    var hero = (cfg && cfg.hero) || (info.heroData && info.heroData.heroName) || '';
    var heroName = '';
    if (hero) heroName = (DL.heroName && typeof DL.heroName === 'function') ? DL.heroName(hero) : hero;
    var level = (cfg && cfg.level != null) ? cfg.level : (info.level != null ? info.level : null);
    /* 装备计数以 12 件主装备（槽 1..11，戒指两枚）为准；仆从装备单列，不混进「装备 12 件」。
       不用 importInfo.equipmentCount 直接展示：它把 slot 12 的 Minion 也算进去了（13）。 */
    var eqList = (cfg && Array.isArray(cfg.equipped)) ? cfg.equipped : null;
    var eqTotal, eqMinion = 0, eqMain;
    if (eqList) {
      eqMinion = eqList.filter(isMinionEquipped).length;
      eqMain = eqList.length - eqMinion;
      eqTotal = eqList.length;
    } else {
      eqTotal = info.equipmentCount != null ? (Number(info.equipmentCount) || 0) : 0;
      eqMinion = info.minionEquipmentCount != null ? (Number(info.minionEquipmentCount) || 0) : 0;
      eqMain = Math.max(0, eqTotal - eqMinion);
    }
    /* 符文数量：内存快照的计数来自 importInfo.runeCount（runeDisplay 长度）；
       存档路径的 importInfo 没有该字段，按实际写回 state.runeSlots 的有效槽位计数。 */
    var infoRunes = (info.runeCount != null) ? (Number(info.runeCount) || 0) : 0;
    var stateSlots = (DL.App && DL.App.state && Array.isArray(DL.App.state.runeSlots)) ? DL.App.state.runeSlots : [];
    var runesWritten = stateSlots.filter(Boolean).length;
    var runeCount = (src === 'save') ? runesWritten : (infoRunes || runesWritten);
    var runeNote = (src === 'save')
      ? (runesWritten ? '已写入当前符文槽' : '当前未写入符文槽')
      : (infoRunes && !runesWritten ? '内存快照计数；符文槽保留当前' : '');
    return {
      source: src,
      mode: mode,
      modeRaw: modeRaw,
      time: info.time || (meta && meta.time) || (src === 'save' ? '存档文件（无内存快照时间）' : '—'),
      hero: heroName, clsName: clsName, level: level,
      equipmentCount: eqMain,
      equipmentTotalCount: eqTotal,
      minionEquipmentCount: eqMinion,
      inventoryCount: info.inventoryCount != null ? info.inventoryCount : 0,
      storageCount: info.storageCount != null ? info.storageCount : 0,
      runeCount: runeCount,
      runeNote: runeNote,
      skillsPreserved: isNonSlotSkills(cfg && cfg.skills),
      skillsNote: isNonSlotSkills(cfg && cfg.skills)
        ? (src === 'save' ? '保留当前（存档快照未含技能槽位）' : '保留当前（内存快照未含技能栏）')
        : '',
      warnings: (cfg && cfg.warnings) || [],
      note: (cfg && cfg.note) || ''
    };
  }

  /* 兜底：若某个版本的 model.js 没有导出 stateFromCfg，用最小映射把 cfg 写进旧面板结构。 */
  function fallbackFromCfg(cfg, prev) {
    var DL = window.DL || {};
    var M = DL.model;
    var raw = JSON.parse(JSON.stringify(prev || {}));
    if (cfg.classKey) raw.cls = cfg.classKey;
    if (cfg.gear && typeof cfg.gear === 'object') raw.gear = Object.assign({}, raw.gear || {}, cfg.gear);
    if (cfg.skills && typeof cfg.skills === 'object' && !Array.isArray(cfg.skills)) raw.skills = Object.assign({}, raw.skills || {}, cfg.skills);
    if (cfg.skillLevels && typeof cfg.skillLevels === 'object') raw.skillLevels = Object.assign({}, raw.skillLevels || {}, cfg.skillLevels);
    if (cfg.talents && typeof cfg.talents === 'object') raw.talents = Object.assign({}, raw.talents || {}, cfg.talents);
    if (Array.isArray(cfg.legendaries)) raw.legendaries = cfg.legendaries.slice();
    else if (Array.isArray(cfg.equipped)) {
      var legs = [];
      cfg.equipped.forEach(function (it) { if (it && it.legendId && legs.indexOf(it.legendId) < 0) legs.push(it.legendId); });
      raw.legendaries = legs;
    }
    return M.normalizeState(raw);
  }

  /* ---------- 宿主 fixture（自动化探针：--fixture=memory|save 或 --fixture-file=...） ---------- */
  function handleFixture(m) {
    var out = { kind: m.kind || 'memory', ok: false, code: '', error: '', hint: '' };
    try {
      if (!m.ok) {
        out.code = m.code || 'read-failed';
        out.error = m.message || '宿主读取失败';
        out.hint = m.hint || hintOf({ code: out.code });
      } else {
        var r = applyCfg(m.cfg, { source: m.kind === 'save' ? 'save' : 'memory', mode: m.mode });
        out = Object.assign({ kind: out.kind }, r);
        if (!r.ok) out.error = r.message || '应用失败';
      }
    } catch (e) {
      out.ok = false;
      out.code = 'fixture-exception';
      out.error = errText(e);
    }
    out.at = Date.now();
    fixtureResult = out;
    window.__DL_NATIVE_FIXTURE__ = out;
    showFixtureResult(out);
  }

  /* ---------- 原生入口 UI ---------- */
  var ui = { root: null, panel: null, status: null, result: null, memoryBtn: null, saveBtn: null, retryBtn: null };
  var state = { busy: false, precheckOk: false, precheckPid: 0, lastClickAt: 0, open: false };

  var CSS = [
    '.dl-native{position:fixed;right:18px;bottom:18px;z-index:70;font-family:"Microsoft YaHei UI","Microsoft YaHei","Segoe UI",sans-serif;color:#DCE7E3;font-size:13px;line-height:1.55;}',
    '.dl-native *{box-sizing:border-box;}',
    '.dl-native-pill{display:flex;align-items:center;}',
    '.dl-native-pill button{appearance:none;border:1px solid rgba(214,231,180,.55);background:#D6E7B4;color:#14201C;border-radius:999px;padding:9px 15px 9px 12px;font:600 13px/1 "Microsoft YaHei UI","Microsoft YaHei","Segoe UI",sans-serif;letter-spacing:.02em;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.38);display:flex;align-items:center;gap:8px;}',
    '.dl-native-pill button:hover{background:#E3F0C8;}',
    '.dl-native-pill button:focus-visible,.dl-native-btn:focus-visible,.dl-native-x:focus-visible{outline:2px solid #9FD8E0;outline-offset:2px;}',
    '.dl-native-dot{width:7px;height:7px;border-radius:50%;background:#1E3A32;display:inline-block;box-shadow:0 0 0 2px rgba(30,58,50,.18);}',
    '.dl-native-panel[hidden]{display:none;}',
    '.dl-native-panel{position:fixed;right:18px;bottom:74px;width:424px;max-width:calc(100vw - 36px);max-height:calc(100vh - 104px);overflow:auto;background:linear-gradient(180deg,rgba(18,29,31,.97),rgba(13,22,24,.98));border:1px solid #31474A;border-radius:16px;padding:18px 18px 14px;box-shadow:0 24px 64px rgba(0,0,0,.55);}',
    '.dl-native-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:8px;}',
    '.dl-native-kicker{font-size:11px;letter-spacing:.16em;color:#9FB7AE;font-weight:600;margin-bottom:4px;}',
    '.dl-native-title{margin:0;font-size:19px;line-height:1.3;font-weight:600;color:#F0F5EF;font-family:"Noto Serif SC","Songti SC","STSong",serif;}',
    '.dl-native-x{appearance:none;border:1px solid transparent;background:transparent;color:#9FB7AE;font-size:20px;line-height:1;width:30px;height:30px;border-radius:8px;cursor:pointer;flex:none;}',
    '.dl-native-x:hover{background:rgba(255,255,255,.06);color:#F0F5EF;}',
    '.dl-native-desc{margin:0 0 12px;color:#A9BCB6;font-size:12.5px;line-height:1.65;}',
    '.dl-native-status{border-radius:10px;padding:10px 12px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.07);font-size:13px;color:#DCE7E3;word-break:break-word;}',
    '.dl-native-status:empty{display:none;}',
    '.dl-native-status.is-ok{border-color:rgba(159,216,224,.35);background:rgba(159,216,224,.07);color:#DDF1F1;}',
    '.dl-native-status.is-fail{border-color:rgba(240,138,122,.4);background:rgba(240,138,122,.08);color:#FFD9D2;}',
    '.dl-native-status.is-checking{color:#C9D8D2;}',
    '.dl-native-hint{display:block;margin-top:6px;color:#B9CBC4;font-size:12.5px;line-height:1.6;}',
    '.dl-native-result{margin-top:10px;border-radius:12px;border:1px solid #31474A;padding:12px 13px;background:rgba(214,231,180,.045);}',
    '.dl-native-result[hidden]{display:none;}',
    '.dl-native-result.is-fail{border-color:rgba(240,138,122,.4);background:rgba(240,138,122,.06);}',
    '.dl-native-ok-head{display:flex;align-items:center;gap:8px;font-weight:600;color:#E9F2CD;font-size:14px;margin-bottom:8px;}',
    '.dl-native-fail-head{display:flex;align-items:center;gap:8px;font-weight:600;color:#FFC9C0;font-size:14px;margin-bottom:6px;}',
    '.dl-native-check{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:#D6E7B4;color:#14201C;font-size:12px;font-weight:700;flex:none;}',
    '.dl-native-cross{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:#F08A7A;color:#2A0F0B;font-size:12px;font-weight:700;flex:none;}',
    '.dl-native-msg{color:#FFE3DE;word-break:break-word;}',
    '.dl-native-grid{display:grid;grid-template-columns:96px 1fr;gap:6px 10px;margin:0;}',
    '.dl-native-grid dt{color:#93A8A1;font-size:12.5px;margin:0;}',
    '.dl-native-grid dd{color:#EDF4EE;font-size:13px;margin:0;word-break:break-word;font-variant-numeric:tabular-nums;}',
    '.dl-native-sub{margin-top:2px;color:#93A8A1;font-size:11.5px;line-height:1.5;}',
    '.dl-native-em{color:#D6E7B4;font-weight:600;}',
    '.dl-native-note{margin-top:9px;padding-top:8px;border-top:1px dashed rgba(255,255,255,.1);color:#A9BCB6;font-size:12px;line-height:1.6;}',
    '.dl-native-warn{margin-top:7px;color:#F3D7A0;font-size:12px;line-height:1.6;}',
    '.dl-native-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:13px;}',
    '.dl-native-btn{appearance:none;border:1px solid #3C5559;background:rgba(255,255,255,.045);color:#E5EEE9;border-radius:9px;padding:8px 12px;font:500 13px/1.2 "Microsoft YaHei UI","Microsoft YaHei","Segoe UI",sans-serif;cursor:pointer;}',
    '.dl-native-btn:hover{background:rgba(255,255,255,.09);}',
    '.dl-native-btn:disabled{opacity:.45;cursor:not-allowed;}',
    '.dl-native-btn-primary{background:#D6E7B4;border-color:#D6E7B4;color:#14201C;font-weight:600;}',
    '.dl-native-btn-primary:hover{background:#E3F0C8;}',
    '.dl-native-btn-ghost{background:transparent;color:#B9CBC4;}',
    '.dl-native-btn[hidden]{display:none;}',
    '.dl-native-foot{margin-top:11px;color:#7F948E;font-size:11.5px;line-height:1.6;}',
    '@media (max-width:620px){.dl-native{right:10px;bottom:10px;}.dl-native-panel{right:10px;bottom:64px;max-width:calc(100vw - 20px);}}'
  ].join('\n');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtNum(n) {
    if (n == null || !isFinite(Number(n))) return '—';
    var v = Number(n);
    return (Math.round(v * 100) / 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  }
  function fmtDps(n) {
    if (n == null || !isFinite(Number(n))) return '—';
    var DL = window.DL || {};
    try { if (typeof DL.fmtWan === 'function') return DL.fmtWan(Number(n)); } catch (e) { /* noop */ }
    return Math.round(Number(n)).toLocaleString('zh-CN');
  }
  function toast(msg, kind) {
    try {
      var DL = window.DL || {};
      if (typeof DL.toast === 'function') DL.toast(msg, kind || 'ok');
    } catch (e) { /* noop */ }
  }

  function mountUi() {
    if (ui.root || !document.body) return;
    var style = document.createElement('style');
    style.id = 'dl-native-style';
    style.textContent = CSS;
    document.head.appendChild(style);

    var root = document.createElement('div');
    root.id = 'dl-native';
    root.className = 'dl-native';
    root.setAttribute('data-dl-native', '1');
    root.innerHTML = [
      '<div class="dl-native-pill">',
      '  <button type="button" data-nat="open" title="桌面端原生能力：只读导入游戏内存 / 读取存档文件">',
      '    <span class="dl-native-dot"></span><span>桌面端原生 · 读取游戏构筑</span>',
      '  </button>',
      '</div>',
      '<div class="dl-native-panel" data-nat="panel" hidden role="dialog" aria-label="桌面端原生导入">',
      '  <div class="dl-native-head">',
      '    <div><div class="dl-native-kicker">DESKTOP · NATIVE</div><h2 class="dl-native-title">从游戏读取当前构筑</h2></div>',
      '    <button type="button" class="dl-native-x" data-nat="close" aria-label="关闭">×</button>',
      '  </div>',
      '  <p class="dl-native-desc">只读读取正在运行的 Deskrawl 游戏（不写入、不注入、不在后台轮询）。导入后与网页端共用同一套引擎、同一状态模型与自动保存；只替换角色数据，场景口径保留。</p>',
      '  <div class="dl-native-status" data-nat="status"></div>',
      '  <div class="dl-native-result" data-nat="result" hidden></div>',
      '  <div class="dl-native-actions">',
      '    <button type="button" class="dl-native-btn dl-native-btn-primary" data-nat="memory" disabled>从游戏内存读取</button>',
      '    <button type="button" class="dl-native-btn" data-nat="save">读取存档文件…</button>',
      '    <button type="button" class="dl-native-btn dl-native-btn-ghost" data-nat="retry" hidden>重试检查</button>',
      '  </div>',
      '  <div class="dl-native-foot">只在你点击时读取 · 成功后会显示快照时间、模式、装备/仓库件数、主属性提升与 DPS 变化，便于核对</div>',
      '</div>'
    ].join('\n');
    document.body.appendChild(root);
    ui.root = root;
    ui.panel = root.querySelector('[data-nat="panel"]');
    ui.status = root.querySelector('[data-nat="status"]');
    ui.result = root.querySelector('[data-nat="result"]');
    ui.memoryBtn = root.querySelector('[data-nat="memory"]');
    ui.saveBtn = root.querySelector('[data-nat="save"]');
    ui.retryBtn = root.querySelector('[data-nat="retry"]');
    root.addEventListener('click', onUiClick);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.open) { e.stopPropagation(); closePanel(); }
    }, true);
  }

  function onUiClick(e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-nat]') : null;
    if (!el || !ui.root.contains(el)) return;
    var act = el.getAttribute('data-nat');
    if (act === 'open') { e.preventDefault(); openPanel(); return; }
    if (act === 'close') { e.preventDefault(); closePanel(); return; }
    if (act === 'retry') { e.preventDefault(); precheck(); return; }
    if (act === 'memory') { e.preventDefault(); onImportMemory(); return; }
    if (act === 'save') { e.preventDefault(); onImportSave(); return; }
  }

  function openPanel() {
    if (!ui.root) return;
    state.open = true;
    ui.panel.hidden = false;
    ui.result.hidden = true;
    ui.result.innerHTML = '';
    precheck();
  }
  function closePanel() {
    state.open = false;
    if (ui.panel) ui.panel.hidden = true;
  }

  function setStatus(kind, html) {
    if (!ui.status) return;
    ui.status.className = 'dl-native-status' + (kind ? ' is-' + kind : '');
    ui.status.innerHTML = html || '';
  }
  function setBusy(b) {
    state.busy = !!b;
    if (ui.memoryBtn) ui.memoryBtn.disabled = !!b || !state.precheckOk;
    if (ui.saveBtn) ui.saveBtn.disabled = !!b;
    if (ui.retryBtn) ui.retryBtn.disabled = !!b;
  }
  function showResult(kind, html) {
    if (!ui.result) return;
    ui.result.hidden = false;
    ui.result.className = 'dl-native-result' + (kind === 'fail' ? ' is-fail' : '');
    ui.result.innerHTML = html;
  }

  function precheck() {
    if (state.busy) return;
    state.precheckOk = false;
    state.precheckPid = 0;
    if (ui.memoryBtn) ui.memoryBtn.disabled = true;
    if (ui.retryBtn) ui.retryBtn.hidden = true;
    setStatus('checking', '正在检查游戏进程与版本指纹…（只读，不读取游戏数据）');
    api.memoryStatus().then(function (res) {
      if (!res || !res.ok) {
        var msg = (res && res.message) || '前置检查失败';
        var hint = hintOf(res);
        setStatus('fail', '✗ 前置检查未通过：' + esc(msg) + (hint ? '<span class="dl-native-hint">' + esc(hint) + '</span>' : ''));
        if (ui.retryBtn) ui.retryBtn.hidden = false;
        setBusy(false);
        return;
      }
      state.precheckOk = true;
      state.precheckPid = res.pid || 0;
      var line = '✓ 已找到 Deskrawl 进程' + (res.pid ? '（PID ' + esc(res.pid) + '）' : '') + ' · 版本指纹自检通过';
      if (res.note) line += '<span class="dl-native-hint">' + esc(res.note) + '</span>';
      setStatus('ok', line);
      if (ui.retryBtn) ui.retryBtn.hidden = true;
      setBusy(false);
    });
  }

  function onImportMemory() {
    if (state.busy) return;
    if (!state.precheckOk) { precheck(); return; }
    var now = Date.now();
    if (now - state.lastClickAt < 1000) {
      showResult('fail', failHtml('操作太快了：请 1 秒后再试。', HINTS.throttled, 'throttled'));
      return;
    }
    state.lastClickAt = now;
    ui.result.hidden = true;
    setBusy(true);
    setStatus('checking', '正在只读读取内存快照（双读一致性校验，最多 3 次重试）…');
    api.importMemory().then(function (res) {
      setBusy(false);
      if (!res || !res.ok) {
        var code = (res && res.code) || 'read-failed';
        var msg = (res && res.message) || '读取失败';
        var hint = hintOf(res);
        setStatus('fail', '✗ 没有导入：' + esc(msg));
        showResult('fail', failHtml(msg, hint, code));
        toast('导入未完成：' + msg, 'warn');
        return;
      }
      var out = applyCfg(res.cfg, res.meta || { source: 'memory' });
      if (!out.ok) {
        setStatus('fail', '✗ 没有导入：' + esc(out.message || '应用失败'));
        showResult('fail', failHtml(out.message || '应用失败', hintOf(out), out.code));
        return;
      }
      state.precheckOk = true;
      setStatus('ok', '✓ 快照已读取并导入，页面已用同一引擎重新计算。');
      showResult('ok', successHtml(out));
      toast('已从游戏内存读取当前构筑并重算', 'ok');
    });
  }

  function onImportSave() {
    if (state.busy) return;
    ui.result.hidden = true;
    setBusy(true);
    setStatus('checking', '请在系统文件对话框中选择 Deskrawl 存档（JSON）…');
    api.importSave().then(function (res) {
      setBusy(false);
      if (res && !res.ok && res.code === 'cancelled') {
        setStatus('', '已取消选择存档文件，当前方案未改动。');
        return;
      }
      if (!res || !res.ok) {
        var code = (res && res.code) || 'save-failed';
        var msg = (res && res.message) || '读取存档失败';
        var hint = hintOf(res);
        setStatus('fail', '✗ 没有导入：' + esc(msg));
        showResult('fail', failHtml(msg, hint, code));
        toast('导入未完成：' + msg, 'warn');
        return;
      }
      var out = applyCfg(res.cfg, res.meta || { source: 'save' });
      if (!out.ok) {
        setStatus('fail', '✗ 没有导入：' + esc(out.message || '应用失败'));
        showResult('fail', failHtml(out.message || '应用失败', hintOf(out), out.code));
        return;
      }
      setStatus('ok', '✓ 存档已读取并导入，页面已用同一引擎重新计算。');
      showResult('ok', successHtml(out));
      toast('已读取存档并重算当前构筑', 'ok');
    });
  }

  function failHtml(message, hint, code) {
    var step = STEP_BY_CODE[code] || '导入 · 未完成';
    return [
      '<div class="dl-native-fail-head"><span class="dl-native-cross">✗</span><span>没有导入，当前方案未改动</span></div>',
      '<div class="dl-native-sub"><b>哪一步</b>：' + esc(step) + '</div>',
      '<div class="dl-native-msg">' + esc(message) + '</div>',
      hint ? '<div class="dl-native-note"><b>出路</b>：' + esc(hint) + '</div>' : '',
      '<div class="dl-native-note">可以点上面的「重试检查 / 从游戏内存读取」，或改用「读取存档文件…」；也可以关闭本面板在页面里手动输入。' + (code ? '（错误码：' + esc(code) + '）' : '') + '</div>'
    ].join('');
  }

  function successHtml(out) {
    var s = out.summary || {};
    var srcLine = s.source === 'save' ? ('存档文件 · ' + esc(s.mode)) : esc(s.mode) + '（只读内存）';
    if (s.clsName && s.clsName !== '—') srcLine += ' · ' + esc(s.clsName) + (s.level != null ? ' Lv.' + esc(s.level) : '');
    var mainLine;
    if (out.mainPct != null) {
      var sign = out.mainPct >= 0 ? '+' : '';
      mainLine = '<span class="dl-native-em">' + sign + out.mainPct.toFixed(1) + '%</span> ' + esc(fmtNum(out.mainBefore) + ' → ' + fmtNum(out.mainAfter));
    } else {
      mainLine = '—（导入前方案没有可比较的主属性 / 导入后无主属性）';
    }
    var eqLine = esc((s.equipmentCount || 0) + ' 件 / ' + (s.storageCount || 0) + ' 件 / ' + (s.inventoryCount || 0) + ' 件');
    if (s.minionEquipmentCount) eqLine += '<div class="dl-native-sub">另含仆从装备 ' + esc(String(s.minionEquipmentCount)) + ' 件（不计入 12 件主装备）</div>';
    var rows = [
      ['读取来源', srcLine],
      ['快照时间', esc(s.time || '—')],
      ['装备 / 仓库 / 背包', eqLine]
    ];
    if (s.runeCount != null) rows.push(['符文数量', esc(String(s.runeCount) + ' 个' + (s.runeNote ? '（' + s.runeNote + '）' : ''))]);
    if (s.skillsPreserved) rows.push(['技能栏', esc(s.skillsNote || '保留当前（内存快照未含技能栏）')]);
    rows.push(['主属性提升', mainLine]);
    rows.push(['DPS（导入前 → 后）', esc(fmtDps(out.dpsBefore) + ' → ' + fmtDps(out.dpsAfter))]);
    var html = [
      '<div class="dl-native-ok-head"><span class="dl-native-check">✓</span><span>已导入并重算当前方案</span></div>',
      '<dl class="dl-native-grid">'
    ];
    rows.forEach(function (r) { html.push('<dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd>'); });
    html.push('</dl>');
    if (s.warnings && s.warnings.length) {
      html.push('<div class="dl-native-warn">读取提醒：' + s.warnings.map(esc).join('；') + '</div>');
    }
    html.push('<div class="dl-native-note">已写回当前方案（自动保存同一条路径）；需要留档可到「方案中心」保存到方案库。' + (s.note ? ' ' + esc(s.note) : '') +
      ' <b>口径提示</b>：页面数值是写回的构筑与保留的当前技能栏经引擎即时重算的结果（页面不直接读取内存属性池快照）；与游戏面板是否逐位一致，需在真游戏可读时复核。</div>');
    return html.join('');
  }

  function showFixtureResult(out) {
    try {
      if (!ui.root) return;
      if (!state.open) { state.open = true; ui.panel.hidden = false; }
      if (out.ok) {
        setStatus('ok', '✓ 自动化夹具读取成功并已重算。');
        showResult('ok', successHtml(out));
      } else {
        setStatus('fail', '✗ 自动化夹具读取失败：' + esc(out.error || out.message || '未知错误'));
        showResult('fail', failHtml(out.error || out.message || '未知错误', out.hint || hintOf(out), out.code));
      }
    } catch (e) { /* noop */ }
  }

  /* ---------- 自动化探针（--probe 输出它；gate 用其结果作断言） ---------- */
  window.__DL_NATIVE_PROBE__ = function () {
    var DL = window.DL || {};
    var App = DL.App || {};
    var st = App.state || null;
    var r = App.res && App.res.r;
    var viewEl = document.querySelector('.view');
    var hash = String(location.hash || '').replace(/^#\/?/, '');
    var bootFail = !!document.querySelector('.boot-fail');
    var dps = (r && isFinite(Number(r.dps))) ? Number(r.dps) : null;
    return {
      native: true, host: 'deskrawl-wpf',
      ready: !!(DL.App && App.ready === true && st && dps != null && !bootFail),
      appReady: App.ready === true,
      hasState: !!st,
      bootFail: bootFail,
      dps: dps,
      route: hash,
      view: viewEl ? (viewEl.getAttribute('data-view') || '') : '',
      hasView: !!viewEl,
      stateCls: st ? st.cls : '',
      stateName: st ? st.name : '',
      hasNative: !!(window.DeskrawlNative && window.DeskrawlNative.available),
      dock: !!document.getElementById('dl-native'),
      // 布局探针：供 tools/visual/gate.mjs 的 WPF 段断言「无横向溢出」（与 web 段同一口径）
      scrollW: document.documentElement.scrollWidth || 0,
      vw: window.innerWidth || 0,
      errors: errors.slice(0),
      err: App.err || '',
      fixture: fixtureResult || window.__DL_NATIVE_FIXTURE__ || null,
      lastImport: lastImport || window.__DL_NATIVE_LAST_IMPORT__ || null,
      title: document.title || ''
    };
  };
  window.DeskrawlNative.probe = window.__DL_NATIVE_PROBE__;

  /* ---------- 等页面就绪后挂 UI ---------- */
  function init() {
    mountUi();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
