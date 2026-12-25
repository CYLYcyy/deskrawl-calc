/* ==========================================================================
   UI 控制器
   ========================================================================== */
(function () {
  const D = window.DESKRAWL_DATA;
  const E = window.Engine;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  /* ---------- 手册02 §1.3 / §1.5：方案中心 + 五个平级能力域 ---------- */
  const DOMAINS = [
    { id: 'plan', n: '', name: '方案中心', sub: '当前构筑：分板块保存 / 组合 / 手输', side: false, pages: [['builder', '方案库'], ['character', '角色']] },
    { id: 'diag', n: '1', name: '诊断台', sub: '构筑现状 · 打多少、卡在哪', pages: [['overview', '总览'], ['damage', '单发验算'], ['rotation', '技能轴']] },
    { id: 'pick', n: '2', name: '取舍台', sub: '换哪个更赚 · A/B 对比', pages: [['compare', '装备取舍']] },
    { id: 'alloc', n: '3', name: '配点台', sub: '各系统怎么点 · 装备/天赋/技能/符文', pages: [['gear', '装备'], ['talents', '天赋'], ['skills', '技能'], ['runes', '符文'], ['minions', '仆从']] },
    { id: 'best', n: '4', name: '最优台', sub: '全局与约束下怎么最优', pages: [['solver', '最优解']] },
    { id: 'verify', n: '5', name: '验算台', sub: '疑问与依据 · 公式/证据/问答', pages: [['agent', '智能问答'], ['model', '公式与数据']] }
  ];
  const DOM_BY_ID = {};
  const PAGE_DOMAIN = {};
  DOMAINS.forEach(d => { DOM_BY_ID[d.id] = d; d.pages.forEach(pg => { PAGE_DOMAIN[pg[0]] = d.id; }); });

  const CLASS_UI = {
    // 元素 = 职业首个基础技能自带的元素（真源：data.js 里每个技能的 ele）。桌面端与
    // bridge.mjs DEFAULT_ELEMENT（warrior physical / sorcerer fire / hunter poison / monk physical）
    // 用的就是这一口径；两端同一个技能必须同数，所以这里不再各写一套。
    warrior: { element: 'physical', type: 'strong', skills: ['w_val', 'w_flame', 'w_hook', 'w_molten'], set: 'w_eye', legs: ['vigor', 'draught', 'serrated', 'kabuto'] },
    sorcerer: { element: 'fire', type: 'strong', skills: ['s_electro', 's_storm', 's_cloud', 's_elemental'], set: 's_storm', legs: ['vigor', 'stormgaunt', 'amberskull', 'charged'] },
    hunter: { element: 'poison', type: 'strong', skills: ['h_poison', 'h_rapid', 'h_flare', 'h_trap'], set: 'h_deadeye', legs: ['vigor', 'deadeye', 'wolfhunger', 'revelation'] },
    monk: { element: 'physical', type: 'strong', skills: ['m_fist', 'm_judgment', 'm_orbs', 'm_twin'], set: 'm_hundred', legs: ['vigor', 'spiritbound', 'thirdverdict', 'focus'] }
  };

  const ELEMENT_KEYS = Object.keys(D.ELEMENTS || { physical: {}, fire: {}, cold: {}, lightning: {}, poison: {}, arcane: {} });
  const TYPE_KEYS = ['basic', 'strong', 'special'];
  const VS_KEYS = ['elite', 'vulnerable', 'healthy', 'injured', 'slowed', 'immobilized', 'bleeding', 'poisoned', 'burning', 'distant'];
  const zeroMap = keys => keys.reduce((o, k) => (o[k] = 0, o), {});
  function withGearMaps(g) {
    const out = Object.assign({}, g || {});
    ['ele', 'type', 'vsElite', 'vsVuln'].forEach(k => { out[k] = 0; }); // 旧标量字段不再参与计算
    out.eleBonus = Object.assign(zeroMap(ELEMENT_KEYS), out.eleBonus || {});
    out.typeBonus = Object.assign(zeroMap(TYPE_KEYS), out.typeBonus || {});
    out.vsBonus = Object.assign(zeroMap(VS_KEYS), out.vsBonus || {});
    return out;
  }
  function basePanel() {
    const base = (E && E.BASE_GEAR) ? JSON.parse(JSON.stringify(E.BASE_GEAR)) : {};
    return withGearMaps(base);
  }
  /* 传奇是「这件装备的身份证」：leg 写在 gearBuild 的每一件上。
     穿上这件 → 数值与特效同时生效；换掉/卸下 → 两者一起消失。
     state.legendaries 只是它派生出来的只读视图（引擎/分享码仍按数组读）。 */
  function attachLegs(gb, ids) {
    const AF = window.AffixMath;
    if (!gb || !Array.isArray(gb.slots) || !AF) return gb;
    const order = AF.SLOT_ORDER_FULL || [];
    const byId = {};
    (D.LEGENDARIES || []).forEach(L => { byId[L.id] = L; });
    const used = {};
    (ids || []).forEach(id => {
      const L = byId[id];
      if (!L) return;
      const cap = L.slot === '戒指' ? 2 : 1;
      if ((used[L.slot] || 0) >= cap) return;
      const cands = order.filter(d => String(d.name).replace(/\s*[①②]/g, '') === L.slot);
      const hit = cands.map(d => gb.slots.find(s => s && s.key === d.key))
        .find(s => s && !s.leg && s.slot !== 11 && s.rarity !== 'divine' && s.rarity !== 'ancientDivine');
      if (!hit) return;
      hit.leg = L.id;
      used[L.slot] = (used[L.slot] || 0) + 1;
    });
    return gb;
  }

  /* 把一串传奇重新穿回对应部位（求解器/快照/模板回写时用） */
  function applyLegsToBuild(ids) {
    const b = state.gearBuild;
    if (!b || !Array.isArray(b.slots)) return;
    b.slots.forEach(s => { if (s) s.leg = ''; });
    attachLegs(b, ids);
    eqSyncLegs();
  }

  function defaultGearBuild(key, withLegs, element) {
    const ui = CLASS_UI[key] || CLASS_UI.warrior;
    const AF = window.AffixMath;
    if (!AF || typeof AF.buildFullGear !== 'function') return null;
    const ele = element || ui.element;   // 不能读 state：初始化时（下方 state 字面量）它还在 TDZ
    const gb = AF.buildFullGear(700, 'legendary', key, ele, ui.type, 1).gearBuild;
    // withLegs === false：只出一套空身份的裸装备（重掷/换稀有度时用，避免把用户换过的传奇重置）
    return withLegs === false ? gb : attachLegs(gb, ui.legs);
  }

  /* 元素随技能走（与桌面端 A9 同一口径）：命中桶由技能自己的 ele 决定
     （engine.js:944 用 ab.ele 归桶），装备的元素伤按六系分桶。
     装备是用户的劳动成果，所以只在它还是「按旧元素生成的默认 12 件」时才跟着重生成；
     用户改过的一律保留，界面只提示「这套不是这系堆的」。 */
  function eleOfSkill(id) {
    const a = allAbilities().find(x => x.id === id);
    return (a && a.ele) || null;
  }
  function gearIsDefault() {
    if (!state.gearBuild) return false;
    const fresh = defaultGearBuild(state.classKey, undefined, state.element);
    if (!fresh) return false;
    try { return JSON.stringify(state.gearBuild) === JSON.stringify(fresh); } catch (e) { return false; }
  }
  function applySkillElement(id) {
    const ele = eleOfSkill(id);
    if (!ele || ele === state.element) return { changed: false, regenerated: false, ele: state.element };
    const untouched = gearIsDefault();
    state.element = ele;
    if (untouched) {
      state.gearBuild = defaultGearBuild(state.classKey, undefined, ele);
      eqSyncLegs();
    }
    return { changed: true, regenerated: untouched, ele };
  }

  const DEFAULT_TALENTS = {
    warrior: { cc: 5, cd: 8, str: 8, weakness: 8, charged: 1, cleaving: 6, focused: 1, warcrycd: 1, valmana: 8, press: 8, peak: 5, rageinf: 10, forge: 1 },
    sorcerer: { int: 3, conduit: 6, stormexec: 10, icemana: 8, conflag: 8, manaregen: 5, electromana: 6, stormmastery: 8, frostalac: 6, exposure: 1, reservoir: 7, manaflow: 1, static: 1 },
    hunter: { dex: 10, venomlore: 8, efficient: 1, as: 10, secondwind: 1, brutality: 8, deadlytoxin: 8, doubletap: 1, sustained: 8, rapidflare: 1, lethaltraps: 6, lone: 1, quicktraps: 2, deadlytraps: 5 },
    monk: { phys: 8, lightning: 10, lightcc: 8, heavy: 8, gathered: 1, dex: 10, mirror: 1, fundamentals: 5, palms: 8, exploit: 10, expenditure: 1 }
  };

  const state = {
    classKey: 'warrior',
    element: 'fire',
    primaryType: 'strong',
    gear: basePanel(),
    gearBuild: defaultGearBuild('warrior'),  // 默认 12 件传奇装满；装备词条与面板加成加算
    skills: { basic: 'w_val', strong: 'w_flame', special1: 'w_hook', special2: 'w_molten' },
    talents: {},
    setId: null,   // 旧简化模式字段，仅存档兼容读取，不参与计算
    setCount: 0,
    runeSlots: [null, null, null, null, null, null],  // 6 槽逐槽自由配置 { id, level } | null
    legendaries: ['vigor', 'draught', 'serrated', 'kabuto'],
    minionId: 'raptor',
    minionLevel: 10,
    minionReins: false,
    minionGearBuild: null,      // 仆从装备 gearBuild（由 affix.js 词条池构造）
    minionSynergy: null,        // 协同被动 { slave, stat }：10星主仆从带另一个10级仆从的被动
    electroStacks: null,
    brittleStacks: 0,
    brittleZone: 'crit',
    reckoningStacks: 0,   // 清算锤叠层数（1.0.4 真源，暴击触发动态层，用户录入）
    singleMask: 1023,     // 单跳状态确认位掩码（默认全开=上限参照），bit 顺序 = HIT_STATE_IDS
    singleCrit: -1,       // 单跳暴击判定：-1=期望 0=这发未暴击 1=这发暴击
    partCrit: {},         // 多实例技能的逐段暴击判定：{ [skillId]: [ -1|0|1, ... ] }，-1=跟随全局
    castIndex: 1,         // 施放次序型技能（cycle）：这是第几次施放，1 基
    singleSkill: '',      // 单跳看哪个技能（空 = 用第一个可用技能）
    singleStacks: null,   // 单跳静电层数覆盖（null = 自动推算）
    auraOn: false,        // 单跳：这一发命中瞬间烈焰光环是否在身（S28）
    auraLevel: 10,        // 烈焰光环等级（1–10；10 级暴伤 +140%）
    manaFill: null,       // 充能指环法力充盈度 0–100（null = 单跳按满盈上限参照；S29）
    pumpkinOn: false,     // 单跳：这一发是否吃到南瓜王「丰收之怒」（S31）
    pumpkinLevel: 5,      // 丰收之怒等级（1–10；5 级全伤 +60%）
    chi: 0,               // 单跳真气层数（无尽流之器：每层 +2.2 平伤）
    near: 0,              // 单跳半径 3 内敌人数（噬魂肩甲：每敌 +3% 全伤，BOSS 按 5 计）
    scopeMode: 'cycle',   // 计算口径：'cycle' 周期 / 'single' 单跳（持久化：刷新/分享后保持同一口径）
triggers: {},         // 单跳「这一次触发了什么」：{传奇id: 0|1}，由用户逐项确认（不乘概率）
    buffs: { combat: '', util: '' }, // 药水/附魔：战斗位与辅助位各一格（真源 data.js CONSUMABLES，1.2.0）
    gems: {},             // 宝石镶嵌 { [数字槽位]: [{ fam, lv }, ...] }，真源 GemData
    enemy: { hp: 2400000, baseHp: 2400000, armor: 0, mr: 0, count: 1, elite: true, distant: 5, vuln: 45, slow: 10, immob: 25, healthy: 20, injured: 20, critdr: 0, name: '区域首领 (L70)' },
    encounter: null,
    diff: 6,
    slot: 'weapon',
    _equipSlot: 'weapon',
    _runeSlot: 0, _runeQuery: '', _runeType: 'all',
    _affPicker: null,
    duration: 60,
    gcd: 0.45,
    notes: {},              // 证据台账登记：{ [claimId]: { verdict, note, date, ts } }（只是证据，不进引擎）
    _cache: {}
  };

  /* ------------------------------------------------------------ persistence */
  /* 存档模块缺失时退化为空实现，保证主流程不中断 */
  const Store = window.Store || (function () {
    const norm = s => (s && typeof s === 'object' ? s : {});
    return {
      normalize: norm, defaults: () => ({}), save: () => null, remove: () => ({ list: [] }),
      rename: () => ({ list: [] }), activate: () => ({ list: [] }), readSaves: () => ({ list: [] }),
      saveDraft: () => false, readDraft: () => null, clearDraft: () => { },
      exportFile: () => { }, parseFile: () => ({ ok: false, error: '存档模块未加载' }),
      loadPending: () => ({ notes: {}, legacy: [], migrated: false }), savePending: () => false, clearPending: () => { },
      toHash: () => '', fromHash: () => null, available: false,
      getPref: () => null, setPref: () => false,
      diagnose: () => ({ available: false, draftCorrupt: false, savesCorrupt: false }),
      /* C3 快照：存档模块缺失时同样退化为空实现 */
      MAX_SNAPSHOTS: 12, readSnapshots: () => ({ v: 1, list: [] }),
      putSnapshot: () => ({ ok: false, list: [], error: '存档模块未加载' }),
      renameSnapshot: () => ({ ok: false, list: [] }), removeSnapshot: () => ({ ok: false, list: [] }),
      getSnapshot: () => null, snapCfg: () => null, snapMeta: () => ({ ok: false, reasons: ['存档模块未加载'] }),
      compareSnapshots: () => ({ ok: false, reasons: ['存档模块未加载'] })
    };
  })();

  const PERSIST_KEYS = ['classKey', 'element', 'primaryType', 'gear', 'gearBuild', 'skills', 'talents', 'setId', 'setCount', 'runeSlots',
    'legendaries', 'minionId', 'minionLevel', 'minionReins', 'minionGearBuild', 'minionSynergy',
    'electroStacks', 'brittleStacks', 'brittleZone', 'reckoningStacks', 'singleMask', 'singleCrit', 'partCrit', 'castIndex', 'singleSkill', 'singleStacks', 'chi', 'near', 'scopeMode', 'triggers',
    'auraOn', 'auraLevel', 'manaFill', 'pumpkinOn', 'pumpkinLevel',
    'buffs', 'gems', 'enemy', 'encounter', 'diff', 'duration', 'gcd', 'preset', 'slot'];

  function snapshot() { return Store.normalize(Object.assign({}, state, { preset: state._preset })); }

  function applySnapshot(src) {
    const s = Store.normalize(src);
    PERSIST_KEYS.forEach(k => { if (s[k] !== undefined) state[k] = s[k]; });
    state._preset = s.preset || 'mid';
    state._cache = {}; state._affixCache = null; state._gearKey = null;
    state._slotBest = null; state._ringTop = null; state._gearRank = null;
    safeRun('同步控件', () => syncAllInputs());
    safeRun('职业卡片', () => renderClassCards());
    safeRun('技能槽', () => renderSlots());
    recomputeAll();
  }

  /* ------------------------------------------------------------ ui feedback */
  function toast(msg, isErr) {
    const box = $('#toast');
    if (!box) return;
    const d = document.createElement('div');
    if (isErr) d.className = 'err';
    d.textContent = msg;
    while (box.children.length >= 3) box.firstChild.remove();
    box.appendChild(d);
    requestAnimationFrame(() => d.classList.add('on'));
    setTimeout(() => { d.classList.remove('on'); setTimeout(() => d.remove(), 280); }, 2600);
  }

  function showError(title, err) {
    console.error('[' + title + ']', err);
    const bar = $('#errbar'), msg = $('#errbarMsg');
    if (!bar || !msg) return;
    const detail = String((err && err.message) || err || '未知错误').slice(0, 220);
    msg.innerHTML = `<b>${title}</b> · ${detail} <span style="opacity:.6">（其余面板仍可用）</span>`;
    bar.classList.add('on');
  }

  /** 单面板渲染隔离：出错只污染自己 */
  function safeRun(label, fn) {
    try { return fn(); }
    catch (e) { showError(label, e); return null; }
  }

  /** 重计算按钮的轻量 busy 反馈：先让浏览器画出禁用态，再执行耗时逻辑。
      不用 requestAnimationFrame——后台标签页 rAF 会被暂停，按钮会卡在「载入中…」永不执行。
      改用 setTimeout，后台也能正常完成。 */
  function withBusy(btn, label, fn) {
    if (!btn || btn.disabled) return;
    const old = btn.innerHTML;
    btn.disabled = true; btn.classList.add('busy');
    if (label) btn.textContent = label + '…';
    setTimeout(() => {
      try { if (fn) fn(); }
      finally { btn.disabled = false; btn.classList.remove('busy'); btn.innerHTML = old; }
    }, 60);
  }

  let draftTimer = null;
  function scheduleDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      const ok = Store.saveDraft(snapshot(), { dps: state._result ? Math.round(state._result.dps) : 0 });
      setSaveState(ok ? 'saved' : 'local');
    }, 700);
  }

  function setSaveState(kind) {
    const el2 = $('#hdSaveState');
    if (!el2) return;
    const map = {
      saved: ['已自动保存', 'ok'],
      local: ['仅内存', 'dirty'],
      dirty: ['未保存', 'dirty'],
      named: ['已存为配置', 'ok']
    };
    const v = map[kind] || map.dirty;
    el2.textContent = v[0];
    el2.className = 'savepill ' + v[1];
    if (kind === 'saved' || kind === 'named') {
      void el2.offsetWidth;              // 强制重排，让每次保存都重新闪一下
      el2.classList.add('just');
    }
  }

  /* ------------------------------------------------------------ helpers */
  const fmt = n => {
    if (!isFinite(n)) return '—';
    if (n >= 1e8) return (n / 1e8).toFixed(2) + '亿';
    if (n >= 1e4) return (n / 1e4).toFixed(1) + '万';
    return Math.round(n).toLocaleString('en-US');
  };
  const fmt2 = n => (isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—');
  const fmtInt = n => (isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—');
  const pct = n => (isFinite(n) ? (n >= 100 ? n.toFixed(0) : n.toFixed(1)) + '%' : '—');
  const el = (tag, cls, html) => { const x = document.createElement(tag); if (cls) x.className = cls; if (html != null) x.innerHTML = html; return x; };
  const elColor = e => (D.ELEMENTS[e] || {}).color || '#D6E7B4';
  const cfgGcd = () => parseFloat($('#gGcd') ? $('#gGcd').value : 0.45) || 0.45;
  const AB = (id) => {
    const c = D.CLASSES[state.classKey];
    return [...c.basics, ...c.strongs, ...c.specials].find(a => a.id === id);
  };
  const abName = id => {
    const a = AB(id);
    if (a) return a.name;
    const map = { '荆棘': '铁荆棘', '火元素': '火焰元素', '地狱风暴': '地狱风暴' };
    return map[id] || id;
  };

  const CRESTS = {
    sword: '<path d="M20 4v20l-4 4-3-3 4-4V4z" stroke="#D6E7B4" stroke-width="1.3" fill="none"/><path d="M10 24l6 6M8 30l4 4" stroke="#93A87A" stroke-width="1.2"/>',
    staff: '<path d="M20 6v28" stroke="#D6E7B4" stroke-width="1.3"/><circle cx="20" cy="7" r="4" stroke="#D6E7B4" stroke-width="1.2" fill="none"/><path d="M14 14h12" stroke="#93A87A" stroke-width="1.2"/>',
    bow: '<path d="M13 5c9 5 9 25 0 30" stroke="#D6E7B4" stroke-width="1.3" fill="none"/><path d="M13 5v30" stroke="#93A87A" stroke-width="1"/><path d="M13 20h16M29 20l-3-2M29 20l-3 2" stroke="#D6E7B4" stroke-width="1.2"/>',
    fist: '<path d="M11 22v-6a3 3 0 016 0v6M17 22V12a3 3 0 016 0v10M23 22V15a3 3 0 016 0v9c0 6-4 10-9 10s-9-4-9-10v-2" stroke="#D6E7B4" stroke-width="1.25" fill="none" stroke-linejoin="round"/>'
  };
  const crestSVG = key => `<svg viewBox="0 0 40 40" fill="none">${CRESTS[key] || CRESTS.sword}</svg>`;

  /* ------------------------------------------------------------ state init */
  function applyClass(key) {
    const c = D.CLASSES[key];
    const ui = CLASS_UI[key];
    state.classKey = key;
    state.element = ui.element;
    state.skills = { basic: ui.skills[0], strong: ui.skills[1], special1: ui.skills[2], special2: ui.skills[3] };
    // 符文套装走真源六槽：职业默认装对应套装前 4 枚符文（每枚属性都计入）。
    // 旧 setId/setCount 仅保留字段兼容读取，不参与计算。
    state.runeSlots = Store.legacySetToRuneSlots(ui.set, 4, key) || [null, null, null, null, null, null];
    state.setId = null;
    state.setCount = 0;
    state.primaryType = ui.type;
    state.talents = Object.assign({}, DEFAULT_TALENTS[key]);
    state.gear = basePanel();
    state.gearBuild = defaultGearBuild(key); // 换职业重置为该职业默认 12 件（含默认传奇身份）
    state.legendaries = [];                  // 由 gearBuild 派生，见 eqSyncLegs
    eqSyncLegs();
    state.electroStacks = null;   // 静电是推算值，换职业重新推
    state._preset = 'mid';
    state.slot = 'weapon';
    state._equipSlot = 'weapon';
    state._gearQuery = '';
    state._runeSlot = 0; state._runeQuery = ''; state._runeType = 'all'; state._affPicker = null;
    state._legSlot = 'all'; state._legQuery = ''; state._legFilter = 'all';
    state._cache = {}; state._affixCache = null; state._gearKey = null;
    state._slotBest = null; state._ringTop = null; state._gearRank = null;
  }

  /* ------------------------------------------------------------ nav */
  const RENDER_ON_ENTER = {
    skills: renderSkillsPage, gear: renderGear,
    talents: renderTalents, solver: renderSolver, minions: renderMinions,
    model: renderModel, rotation: renderRotation, agent: renderAgent,
    runes: renderRuneSlots, damage: renderDamage, compare: renderCompare, character: () => { }, builder: renderBuilder
  };

  function goto(tab) {
    const page = $('#page-' + tab);
    if (!page) return;
    if (state._eqPick) closePick();   // 词条库是浮层，离开装备页时收起
    if (state._pickAll) closePickAll();
    const domId = PAGE_DOMAIN[tab] || '';
    $$('#topnav button').forEach(x => x.classList.toggle('on', x.dataset.dom === domId));
   $$('#nav .dom').forEach(x => x.classList.toggle('on', x.dataset.dom === domId));
    renderSubnav(domId, tab);
    $$('.page').forEach(p => p.classList.remove('on'));
    page.classList.add('on');
    state._tab = tab;
    const fn = RENDER_ON_ENTER[tab];
    if (fn) safeRun('渲染 ' + tab, fn);
    // 手册02：页面滚动容器从 window 移到 .shell（顶栏/侧栏/常驻条固定）
    try {
      const sc = $('.shell');
      if (sc) sc.scrollTop = 0; else window.scrollTo(0, 0);
      const on = $('#nav .dom.on');
      if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
    } catch (e) { console.warn('[导航] 回到顶部失败', e); }
  }

  /* 外壳渲染：顶栏 = 方案中心 + 五域；侧栏 = 五域入口；主区 = 当前域的子页 */
  function renderShellNav() {
    const hdr = $('#topnav'), side = $('#nav');
    if (hdr) hdr.innerHTML = DOMAINS.map(d =>
      '<button type="button" data-dom="' + d.id + '">' +
      (d.n ? '<span class="n">' + d.n + '</span>' : '') + d.name + '</button>').join('');
    if (side) side.innerHTML = DOMAINS.filter(d => d.side !== false).map(d =>
      '<button type="button" class="dom" data-dom="' + d.id + '">' +
      '<span class="n">' + d.n + '</span>' +
      '<span><span class="dt">' + d.name + '</span><span class="ds">' + d.sub + '</span></span></button>').join('');
    [hdr, side].forEach(nav => {
      if (!nav) return;
      nav.addEventListener('click', e => {
        const b = e.target.closest('button[data-dom]');
        if (!b) return;
        const d = DOM_BY_ID[b.dataset.dom];
        if (d) goto(d.pages[0][0]);
      });
    });
  }
  function renderSubnav(domId, tab) {
    const box = $('#subnav');
    if (!box) return;
    const d = DOM_BY_ID[domId];
    if (!d || d.pages.length < 2) { box.innerHTML = ''; return; }
    box.innerHTML = d.pages.map(pg =>
      '<button type="button" data-page="' + pg[0] + '" class="' + (pg[0] === tab ? 'on' : '') + '">' + pg[1] + '</button>').join('');
    if (!box._bound) {
      box._bound = true;
      box.addEventListener('click', e => {
        const b = e.target.closest('button[data-page]');
        if (b) goto(b.dataset.page);
      });
    }
  }
  window.gotoTab = goto;  // 截图/自动化工具用的入口，行为与点击导航一致
  renderShellNav();
  goto(PAGE_DOMAIN[state._tab] ? state._tab : 'overview');

  /* 角色页子标签 */
  /* 折叠块记忆：角色页的分组、伤害页的高级参数，展开状态存本地，下次进来保持原样 */
  function bindFolds() {
    $$('details[data-fold]').forEach(d => {
      const k = 'deskrawl.fold.' + d.dataset.fold;
      let v = null;
      try { v = localStorage.getItem(k); } catch (e) { console.warn('[折叠记忆] 读取失败', k, e); }
      if (v === '1') d.open = true;
      else if (v === '0') d.open = false;
      d.addEventListener('toggle', () => {
        try { localStorage.setItem(k, d.open ? '1' : '0'); } catch (e) { console.warn('[折叠记忆] 保存失败', k, e); }
      });
    });
  }

  function bindCharTabs() {
    const tabs = $('#charTabs');
    if (!tabs) return;
    tabs.addEventListener('click', e => {
      const btn = e.target.closest('button[data-ct]');
      if (!btn) return;
      const key = btn.dataset.ct;
      $$('#charTabs button').forEach(x => x.classList.toggle('on', x === btn));
      $$('.ctpane').forEach(p => {
        const on = p.id === 'ct-' + key;
        p.classList.toggle('on', on);
        // 与 .on 同步 hidden，避免隐藏态残留与 UA 的 [hidden]{display:none} 冲突
        if (on) p.removeAttribute('hidden'); else p.setAttribute('hidden', '');
      });
      if (key === 'enemy') safeRun('对敌折算', renderEnemyCalc);
    });
  }

  /* ------------------------------------------------------------ character panel */
  function renderClassCards() {
    const box = $('#classCards');
    box.innerHTML = '';
    Object.values(D.CLASSES).forEach(c => {
      const d = el('div', 'classcard' + (c.key === state.classKey ? ' on' : ''));
      d.innerHTML = `<div>${crestSVG(c.crest)}</div><div class="nm serif">${c.name}</div><div class="st">${c.statName}</div>`;
      d.onclick = () => {
        const enc = state.encounter;
        applyClass(c.key);
        renderClassCards();
        if (enc) applyEncounter(enc);
        else { syncAllInputs(); recomputeAll(); }
      };
      box.appendChild(d);
    });
  }

  function setVal(sel, v) {
    const n = $(sel);
    if (!n) return;
    if (n.type === 'checkbox') n.checked = !!v;
    else n.value = v;
  }

  /* 药水 / 附魔选择器。两个槽位各自一格，选项把代价直接写在选项上，不另开说明页。
     数据来自 data.js CONSUMABLES（真源 ItemData.BuffEffect → StatusEffectData.StatModifierBehavior）。 */
  function renderBuffSelects() {
    const list = D.CONSUMABLES || [];
    const conf = state.buffs || (state.buffs = { combat: '', util: '' });
    [['combat', '#buffCombat'], ['util', '#buffUtil']].forEach(pair => {
      const node = $(pair[1]);
      if (!node) return;
      node.innerHTML = '';
      const none = el('option');
      none.value = '';
      none.textContent = pair[0] === 'combat' ? '不喝 · 战斗位空' : '不喝 · 辅助位空';
      node.appendChild(none);
      list.filter(x => x.slot === pair[0]).forEach(x => {
        const o = el('option');
        o.value = x.id;
        o.textContent = x.name + ' — ' + x.text + (x.kind === 'enchant' ? '（48h）' : '（1h）');
        o.selected = x.id === conf[pair[0]];
        node.appendChild(o);
      });
      node.value = conf[pair[0]] || '';
    });
    const note = $('#buffNote');
    if (!note) return;
    const on = list.filter(x => x.id === conf.combat || x.id === conf.util);
    note.innerHTML = on.length
      ? '已生效：' + on.map(x => '<b class="gold">' + x.name + '</b>（' + x.text + '）').join('　') +
        '<br>附魔与药剂占同一格，两个都要只能二选一。这是你自己的固定增益，不是对敌状态，所以单跳与周期两个口径都照吃，不需要覆盖率。'
      : '两个槽位都空着。附魔由魔方制造、持续 48 小时、死亡不掉；药剂持续 1 小时。这两格是<b class="gold">自身固定增益</b>，选了之后单跳与周期都会吃。';
  }

  function syncAllInputs() {
    const c = D.CLASSES[state.classKey] || {};
    const g = state.gear || {};
    txt('#gAps', ((1 + (g.as || 0) / 100) * (g.speed || 1)).toFixed(2));
    setVal('#gDps', g.dps); setVal('#gSpeed', g.speed); setVal('#gMain', g.main);
    setVal('#gCc', g.cc); setVal('#gCd', g.cd); setVal('#gAs', g.as);
    setVal('#gAll', g.all);
    const eb = g.eleBonus || {}, tb = g.typeBonus || {}, vb = g.vsBonus || {};
    setVal('#gElePhysical', eb.physical); setVal('#gEleFire', eb.fire); setVal('#gEleCold', eb.cold);
    setVal('#gEleLightning', eb.lightning); setVal('#gElePoison', eb.poison); setVal('#gEleArcane', eb.arcane);
    setVal('#gTypeBasic', tb.basic); setVal('#gTypeStrong', tb.strong); setVal('#gTypeSpecial', tb.special);
    VS_KEYS.forEach(k => setVal('#gVs' + k.charAt(0).toUpperCase() + k.slice(1), vb[k]));
    setVal('#gMana', g.manaMax); setVal('#gRegen', g.regen); setVal('#gCost', g.costRed); setVal('#gFlat', g.flat);
    setVal('#gGcd', state.gcd || 0.45);
    setVal('#legSearch', state._legQuery || '');
    setVal('#runeSearch', state._runeQuery || '');
    setVal('#zElectro', state.electroStacks != null ? state.electroStacks : (state._result && state._result.electroStacks) || 0);
    setVal('#brittleStacks', state.brittleStacks || 0);
    setVal('#reckoningStacks', state.reckoningStacks || 0);

    $$('#diffSeg button').forEach(b => b.classList.toggle('on', +b.dataset.m === state.diff));

    const es = $('#enemySelect');
    if (es) {
      es.innerHTML = '';
      const known = (D.ENEMIES || []).map(x => x.name);
      if (state.enemy.name && known.indexOf(state.enemy.name) < 0) {
        const o = el('option');
        o.value = '__scene__'; o.textContent = state.enemy.name; o.selected = true;
        es.appendChild(o);
      }
      (D.ENEMIES || []).forEach(e => {
        const o = el('option'); o.value = e.id; o.textContent = e.name;
        o.selected = e.name === state.enemy.name; es.appendChild(o);
      });
    }
    renderBuffSelects();
    const en = state.enemy || {};
    setVal('#eHp', en.hp); setVal('#eArmor', en.armor); setVal('#eMr', en.mr);    setVal('#eCount', en.count); setVal('#eElite', en.elite); setVal('#eDistant', en.distant);
    setVal('#eVuln', en.vuln); setVal('#eSlow', en.slow); setVal('#eImmob', en.immob);
    setVal('#eHealthy', en.healthy); setVal('#eInjured', en.injured);
    setVal('#eBleeding', en.bleeding); setVal('#ePoisoned', en.poisoned); setVal('#eBurning', en.burning);
    setVal('#eCritdr', en.critdr);

    const da = $('#dmAura'); if (da) da.checked = !!state.auraOn;
    setVal('#dmAuraLevel', state.auraLevel || 10);
    setVal('#dmManaFill', state.manaFill == null ? '' : state.manaFill);
    const dp = $('#dmPumpkin'); if (dp) dp.checked = !!state.pumpkinOn;
    setVal('#dmPumpkinLevel', state.pumpkinLevel || 5);
    safeRun('传奇特效', renderLegendaries);
    safeRun('技能槽', renderSlots);
    const tpEl = $('#tpCount');
    if (tpEl) tpEl.textContent = Object.values(state.talents).reduce((a, b) => a + b, 0);
    const tpc = $('#tpClass');
    if (tpc) tpc.textContent = c.name || '—';
    safeRun('场景预设', renderEncRow);
    safeRun('覆盖率依据', renderEncWhy);
  }

  function bindCharacter() {
    const bindNum = (id, get, set, lim) => {
      const node = $('#' + id);
      if (!node) return;
      node.addEventListener('input', e => {
        let v = parseFloat(e.target.value);
        if (!isFinite(v)) v = 0;
        v = lim ? Math.min(lim[1], Math.max(lim[0], v)) : Math.max(0, v);
        set(v); state._cache = {}; recomputeAll();
      });
      node.addEventListener('blur', e => {
        const v = get();
        if (parseFloat(e.target.value) !== v) e.target.value = v;
      });
    };
    const map = {
      gDps: ['dps'], gSpeed: ['speed'], gMain: ['main'], gCc: ['cc'], gCd: ['cd'], gAs: ['as'],
      gAll: ['all'], gMana: ['manaMax'], gRegen: ['regen'], gCost: ['costRed'], gFlat: ['flat']
    };
    // 上限必须与引擎 MECHANICS.caps 一致：暴击率填 90 时 UI 显示 90、引擎按 85 算，
    // 就是「显示与计算不一致」的自带矛盾（与易伤覆盖率的口径纪律同源）。
    const caps = (D.MECHANICS || {}).caps || {};
    const LIMIT = { gSpeed: [0.2, 4], gCc: [0, caps.cc || 85], gCost: [0, caps.costRed || 85], gAs: [-50, 300], gDps: [1, 1e7] };
    Object.keys(map).forEach(id => {
      const key = map[id][0];
      bindNum(id, () => state.gear[key], v => { state.gear[key] = v; }, LIMIT[id]);
    });
    const bonusMap = {
      gElePhysical: ['eleBonus', 'physical'], gEleFire: ['eleBonus', 'fire'], gEleCold: ['eleBonus', 'cold'],
      gEleLightning: ['eleBonus', 'lightning'], gElePoison: ['eleBonus', 'poison'], gEleArcane: ['eleBonus', 'arcane'],
      gTypeBasic: ['typeBonus', 'basic'], gTypeStrong: ['typeBonus', 'strong'], gTypeSpecial: ['typeBonus', 'special']
    };
    VS_KEYS.forEach(k => { bonusMap['gVs' + k.charAt(0).toUpperCase() + k.slice(1)] = ['vsBonus', k]; });
    Object.keys(bonusMap).forEach(id => {
      const [m, k] = bonusMap[id];
      bindNum(id, () => (state.gear[m] || {})[k] || 0, v => { state.gear[m][k] = v; });
    });
    const gg = $('#gGcd');
    if (gg) gg.addEventListener('input', e => {
      const v = Math.min(2, Math.max(0.2, parseFloat(e.target.value) || 0.45));
      state.gcd = v; state._cache = {}; recomputeAll();
    });
    const ze = $('#zElectro');
    if (ze) ze.addEventListener('input', e => {
      const raw = parseInt(e.target.value, 10);
      const v = isFinite(raw) ? Math.max(0, Math.min(10, raw)) : 0;
      state.electroStacks = v; state._cache = {}; recomputeAll();
    });
    const zr = $('#zElectroReset');
    if (zr) zr.onclick = () => { state.electroStacks = null; state._cache = {}; syncAllInputs(); recomputeAll(); toast('静电层数已回到自动推算'); };
    const bs = $('#brittleStacks');
    if (bs) {
      bs.addEventListener('input', e => {
        const raw = parseInt(e.target.value, 10);
        state.brittleStacks = isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 0;
        state._cache = {}; recomputeAll();
      });
      bs.addEventListener('blur', e => {
        if (parseInt(e.target.value, 10) !== state.brittleStacks) e.target.value = state.brittleStacks;
      });
    }
    const rk = $('#reckoningStacks');
    if (rk) {
      rk.addEventListener('input', e => {
        const raw = parseInt(e.target.value, 10);
        state.reckoningStacks = isFinite(raw) ? Math.max(0, Math.min(30, raw)) : 0;
        state._cache = {}; recomputeAll();
      });
      rk.addEventListener('blur', e => {
        if (parseInt(e.target.value, 10) !== state.reckoningStacks) e.target.value = state.reckoningStacks;
      });
    }
    const es = $('#enemySelect');
    if (es) es.addEventListener('change', e => {
      const p = (D.ENEMIES || []).find(x => x.id === e.target.value);
      if (!p) return;
      state.enemy.name = p.name; state.enemy.baseHp = p.hp;
      state.enemy.hp = Math.round(p.hp * state.diff);
      state.enemy.elite = !!p.elite; state.enemy.count = p.count || 1;
      if (p.id === 'mob') { state.enemy.vuln = 30; state.enemy.healthy = 65; state.enemy.injured = 10; }
      else { state.enemy.vuln = 45; state.enemy.healthy = 20; state.enemy.injured = 20; }
      state._cache = {}; syncAllInputs(); recomputeAll();
    });
    // 药水 / 附魔：两格独立，改完走 recomputeAll（其尾部会 scheduleDraft，刷新后保持）
    [['#buffCombat', 'combat'], ['#buffUtil', 'util']].forEach(pair => {
      const node = $(pair[0]);
      if (!node) return;
      node.addEventListener('change', e => {
        state.buffs = Object.assign({ combat: '', util: '' }, state.buffs, { [pair[1]]: e.target.value });
        state._cache = {};
        renderBuffSelects(); recomputeAll();
      });
    });
    const eb = {
      eHp: ['hp', 1, 1e9], eArmor: ['armor', 0, 1e6], eMr: ['mr', 0, 1e6], eCount: ['count', 1, 20],
      eVuln: ['vuln', 0, 100], eSlow: ['slow', 0, 100], eImmob: ['immob', 0, 100],
      eHealthy: ['healthy', 0, 100], eInjured: ['injured', 0, 100], eCritdr: ['critdr', 0, 90],
      eDistant: ['distant', 0, 100], eBleeding: ['bleeding', 0, 100], ePoisoned: ['poisoned', 0, 100],
      eBurning: ['burning', 0, 100]
    };
    Object.keys(eb).forEach(id => {
      const node = $('#' + id);
      if (!node) return;
      const [key, lo, hi] = eb[id];
      node.addEventListener('input', e => {
        let v = parseFloat(e.target.value);
        if (!isFinite(v)) v = lo;
        v = Math.min(hi, Math.max(lo, v));
        state.enemy[key] = v;
        state._cache = {}; recomputeAll();
      });
      node.addEventListener('blur', e => {
        if (parseFloat(e.target.value) !== state.enemy[key]) e.target.value = state.enemy[key];
      });
    });
    const ee = $('#eElite');
    if (ee) ee.addEventListener('change', e => { state.enemy.elite = e.target.checked; state._cache = {}; recomputeAll(); });
    $$('#diffSeg button').forEach(b => b.onclick = () => {
      state.diff = +b.dataset.m;
      $$('#diffSeg button').forEach(x => x.classList.toggle('on', x === b));
      state.enemy.hp = Math.round(state.enemy.baseHp * state.diff);
      setVal('#eHp', state.enemy.hp);
      state._cache = {}; recomputeAll();
    });
  }

  const CONF_LABEL = { official: '官方数值', modeled: '需覆盖率折算', none: '无被动' };
  const legEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const legById = id => (D.LEGENDARIES || []).find(L => L.id === id);
  const legOn = L => !!L && state.legendaries.indexOf(L.id) >= 0;

  /* 传奇部位名与 12 件 key 对齐：戒指 ①② 都归「戒指」 */
  function legSlotName(def) { return String((def && def.name) || '').replace(/\s*[①②]/g, ''); }

  /* 从装备台账派生「当前生效的传奇」：装备是唯一真源，数组是它的投影。
     判定只实现一份：Engine.deriveLegendaries（store / 求解器 / CLI 同源），这里只做委托——
     部位不符、职业不符、同部位超上限、卸下件、有身份无词条，全由它决定，不许在这里再写一遍。 */
  function eqLegIdsFromBuild() {
    return E.deriveLegendaries(state.gearBuild, state.classKey);
  }

  /* A5：哪些槽「挂着传奇身份、却没有随机词条」——这件传奇的被动不生效。
     判定只在 Engine.gearIssues（engine.js 的派生视图，规则不在这里重写）里做；
     这里只把它索引成「槽 key → issue」，给装备槽卡片和装备详情共用。
     引擎缺席 / 抛错 / 返回值不合预期时降级成空表 + 一行 console.warn：
     一条提示不能把整个装备页弄白，但也不许静默。 */
  let _gearIssueWarned = false;
  function gearIssuesSafe() {
    try {
      if (!E || typeof E.gearIssues !== 'function') throw new Error('Engine.gearIssues 不存在');
      const list = E.gearIssues(eqBuild(), state.classKey);
      if (!Array.isArray(list)) throw new Error('Engine.gearIssues 返回值不是数组');
      return list;
    } catch (e) {
      if (!_gearIssueWarned) {
        _gearIssueWarned = true;
        console.warn('[装备提示] Engine.gearIssues 不可用，本次不显示「传奇缺词条」提示', e);
      }
      return [];
    }
  }

  /* A5 文案：槽卡 title 与详情提示共用，避免两处说法漂移（项目手册 02 §0.9：现状 + 为什么 + 下一步）。
     语气说明「暂时不生效」而不是报错——这是一条可修的提示，不是坏档。 */
  const GEAR_ISSUE_WHY = '这件挂着传奇身份，但随机词条是空的 —— 它的传奇被动暂时不生效。';
  const GEAR_ISSUE_FIX = '补一条词条，或换成不带传奇的这件，二选一即可（改完立刻重算）。';

  /* 槽 key → issue。带 key 的才能落到具体一张卡上；老存档里手写的槽可能没有 key，
     定位不到就单独 warn 一次，不静默丢。 */
  let _gearIssueKeylessWarned = false;
  function gearIssueIndex() {
    const idx = {};
    gearIssuesSafe().forEach(x => {
      if (!x || x.code !== 'leg-without-affix') return;
      if (!x.key) {
        if (!_gearIssueKeylessWarned) {
          _gearIssueKeylessWarned = true;
          console.warn('[装备提示] 有条「传奇缺词条」的槽没有 key，无法定位到卡片', x);
        }
        return;
      }
      idx[x.key] = x;
    });
    return idx;
  }

  /* 幂等同步：任何改完 gearBuild 的路径（含载入存档/分享码/快照）都调它 */
  function eqSyncLegs() {
    const ids = eqLegIdsFromBuild();
    if (ids.join(',') === state.legendaries.join(',')) return;
    state.legendaries = ids;
    state._cache = {}; state._eqContrib = null; state._eqGain = null;
  }

  /* 给这一件换传奇身份：穿上传奇 = 数值与特效一起进来，传 '' 或 null = 变回普通件 */
  function eqSetLeg(key, legId) {
    const item = eqItem(key);
    if (!item) return false;
    // 卸下的件不是"角色身上的一件装备"：给它挂传奇只会造出一个看得见、算不到的幽灵特效
    // （eqLegIdsFromBuild 会跳过 none），所以先把这件穿上再说。
    if (legId && item.none) return false;
    const def = eqDef(key);
    const L = legId ? legById(legId) : null;
    if (legId && !L) return false;
    if (L) {
      if (def.key === 'back') return false;                        // 披风纯外观，没有传奇
      if (legSlotName(def) !== L.slot) return false;               // 部位不符
      if (L.cls && L.cls.indexOf(state.classKey) < 0) return false; // 职业限定
      const rar = item.rarity || 'legendary';
      if (rar === 'divine' || rar === 'ancientDivine') return false; // 神圣走固定表，不叠传奇
      // 同一件传奇不能同时穿在两个部位（两枚戒指可各戴一件不同的）
      const held = (state.gearBuild.slots || []).find(s => s && s !== item && s.leg === L.id);
      if (held && L.slot !== '戒指') held.leg = '';
      if (held && L.slot === '戒指' && held.slot === def.slot) held.leg = '';
    }
    item.leg = L ? L.id : '';
    eqSyncLegs();
    state._cache = {}; state._gearKey = null; state._affixCache = null;
    state._eqContrib = null; state._eqGain = null;
    return true;
  }

  /* 兼容旧调用点：语义已改为「换这一件装备」，而不是开关一个独立特效 */
  function setLegendary(L, on) {
    if (!L) return;
    const key = (state._equipSlot && legSlotName(eqDef(state._equipSlot)) === L.slot)
      ? state._equipSlot
      : (EQ_DEFS.find(d => legSlotName(d) === L.slot) || {}).key;
    if (!key) return;
    if (on && !(state._equipSlot === key)) state._equipSlot = key;
    eqSetLeg(key, on ? L.id : '');
    safeRun('装备栏', renderEquipBoard);
    safeRun('单件详情', renderEquipDetail);
    recomputeAll();
  }

  function legOfSlot(def) {
    const slotName = legSlotName(def);
    return (D.LEGENDARIES || [])
      .filter(L => L.slot === slotName && (!L.cls || L.cls.includes(state.classKey)))
      .sort((a, b) => (legOn(b) ? 1 : 0) - (legOn(a) ? 1 : 0) || String(a.name || '').localeCompare(String(b.name || ''), 'zh'));
  }

  /* 这一件的「传奇身份」：不是特效开关，是换装。
     换上 = 这件装备变成那件传奇（数值与特效一起生效）；卸下 = 变回普通件（两者一起没了）。 */
  function renderLegendPane() {
    const box = $('#eqp-legend');
    if (!box) return;
    if (!hasGearBuild()) {
      box.innerHTML = '<div class="note" style="line-height:1.8">先在上方生成 12 件装备，再来给部位换传奇。</div>';
      return;
    }
    const key = state._equipSlot || 'weapon';
    const def = eqDef(key);
    const item = eqItem(key) || {};
    const slotName = legSlotName(def);
    const cur = item.leg ? legById(item.leg) : null;
    const rar = item.rarity || eqBuild().rarity || 'legendary';
    const canLeg = def.key !== 'back' && rar !== 'divine' && rar !== 'ancientDivine';
    let html = `<div class="eqd-sec">
      <div class="eqd-sec-h"><span>${legEsc(def.name)} · 传奇身份</span><em>${cur ? legEsc(cur.name) : '普通装备'}</em></div>
      <div class="note" style="font-size:var(--fs-caption);line-height:1.7;margin-bottom:8px">
        传奇是<b>这一件装备本身</b>，不是单独的开关：穿上它，数值和特效一起生效；换成别的件或卸下，特效一起消失。
      </div>
      <input type="search" id="legSearch" class="eq-search" placeholder="搜名称或效果，如 暴击、火焰、护胫" value="${legEsc(state._legQuery || '')}">
    </div>`;
    if (cur) {
      html += `<div class="eqd-sec"><div class="eqd-sec-h"><span>这件装备的特效</span><em>${legEsc(CONF_LABEL[cur.conf] || '')}</em></div>
        <div class="legrow on">
          <span class="lb"><span class="ln">${legEsc(cur.name || cur.id)}</span><span class="ld">${legEsc(cur.text || '—')}</span></span>
          <button type="button" class="lact" data-leg-clear="1">卸下</button>
        </div></div>`;
    } else if (!canLeg) {
      html += `<div class="eqd-sec"><div class="note" style="line-height:1.8">${
        def.key === 'back' ? '披风是纯外观部位，没有传奇，也不进计算。'
          : '这件当前是神圣装备，走固定词条表，不叠加传奇特效。改回传奇稀有度后才能换传奇。'}</div></div>`;
    }
    html += `<div class="eqd-sec"><div class="eqd-sec-h"><span>${canLeg ? '换成这件' : '该部位可选传奇'}</span><em id="legCnt">—</em></div>
      <div class="leglist" id="legList" style="max-height:400px"></div></div>`;
    box.innerHTML = html;
    renderLegendList();
  }

  function renderLegendList() {
    const box = $('#legList');
    if (!box) return;
    const def = eqDef(state._equipSlot || 'weapon');
    const slotName = legSlotName(def);
    const item = eqItem(state._equipSlot || 'weapon') || {};
    const rar = item.rarity || eqBuild().rarity || 'legendary';
    const canLeg = def.key !== 'back' && rar !== 'divine' && rar !== 'ancientDivine';
    const q = String(state._legQuery || '').trim().toLowerCase();
    const list = legOfSlot(def).filter(L => !q || (String(L.name || '') + ' ' + String(L.text || '')).toLowerCase().indexOf(q) >= 0);
    txt('#legCnt', list.length + ' 件');
    if (!list.length) {
      box.innerHTML = `<div class="empty">${q ? '没有匹配「' + legEsc(state._legQuery.trim()) + '」的传奇' : '该部位暂无可选传奇'}</div>`;
      return;
    }
    box.innerHTML = list.map(L => {
      const on = item.leg === L.id;
      const label = on ? '当前' : (canLeg ? '换成这件' : '不可用');
      return `<div class="legrow${on ? ' on' : ''}">
        <span class="lb"><span class="ln">${legEsc(L.name || L.id)}${L.lvl > 1 ? '<em>Lv' + L.lvl + '</em>' : ''}
        <span class="lc ${L.conf || 'none'}">${legEsc(CONF_LABEL[L.conf] || '')}</span></span>
        <span class="ld">${legEsc(L.text || '—')}</span></span>
        <button type="button" class="lact" data-leg-id="${legEsc(L.id)}"${on || !canLeg ? ' disabled' : ''}>${label}</button></div>`;
    }).join('');
  }

  /* 兼容旧调用点（recomputeAll / 进入装备页） */
  function renderLegendaries() { renderLegendPane(); }
  /* ---------------- 技能页：技能槽属于配装，技能轴只负责推演 ---------------- */
  const SKILL_SLOTS = [
    { key: 'basic', label: '基础攻击', which: 'basics', hint: '不耗蓝 · 按武器速度' },
    { key: 'strong', label: '强力攻击', which: 'strongs', hint: '受冷却与法力约束' },
    { key: 'special1', label: '特殊技能 1', which: 'specials', hint: '优先施放' },
    { key: 'special2', label: '特殊技能 2', which: 'specials', hint: '优先施放' }
  ];
  function skillRows() {
    try { return E.perHitTable(cfg()); }
    catch (e) { showError('技能明细', e); return []; }   // 明细算不出 → 技能页数值会整列变「—」，必须让用户看见
  }
  function renderSkillsPage() {
    const box = $('#skillSlots');
    if (!box) return;
    const rows = skillRows();
    const byId = {};
    rows.forEach(r => { byId[r.id] = r; });
    const r0 = state._result;
    txt('#skDps', r0 ? fmt(r0.dps) : '—');
    txt('#skCycle', r0 ? (r0.cycle || 0).toFixed(1) + 's' : '—');
    box.innerHTML = SKILL_SLOTS.map(s => {
      const id = state.skills[s.key];
      const r = id && byId[id];
      const meta = r
        ? `单发 ×${r.pct.toFixed(0)} 武器伤害 · ${r.mana ? r.mana + ' 法力' : '无消耗'}${r.cd ? ' · ' + r.cd + 's 冷却' : ''} · ${r.ele ? (ELE_LABEL[r.ele] || r.ele) : ''}`
        : s.hint;
      return `<button type="button" class="skill-slot${r ? '' : ' empty'}" data-skillslot="${s.key}">
        <span class="ss-h"><span>${s.label}</span><span class="dim">${r ? (r.type === 'basic' ? '基础' : r.type === 'strong' ? '强力' : '特殊') : '未装备'}</span></span>
        <span class="ss-n">${r ? legEsc(r.name) : '＋ 从技能库选'}</span>
        <span class="ss-m">${meta}</span></button>`;
    }).join('');

    // 右栏：全技能单发排序，标出当前装配
    const info = $('#skillInfo');
    if (info) {
      const used = {};
      SKILL_SLOTS.forEach(s => { if (state.skills[s.key]) used[state.skills[s.key]] = s.label; });
      const list = rows.slice().sort((a, b) => b.pct - a.pct).slice(0, 12);
      // 每行带一条相对条：表格宽的时候，中间的空隙正好用来做"谁比谁强"的视觉尺子
      const maxPct = list.reduce((a, r) => Math.max(a, r.pct || 0), 1);
      info.innerHTML = `<table class="skill-tbl"><thead><tr><th>技能</th><th class="barhead"></th><th class="r">单发</th><th class="r">消耗</th></tr></thead><tbody>
        ${list.map(r => `<tr${used[r.id] ? ' class="on"' : ''}>
          <td>${legEsc(r.name)}<span class="tag ${r.type === 'basic' ? 'b' : r.type === 'strong' ? 's' : 'sp'}">${r.type === 'basic' ? '基础' : r.type === 'strong' ? '强力' : '特殊'}</span>${used[r.id] ? '<span class="usedmark">' + used[r.id] + '</span>' : ''}</td>
          <td class="bar-cell"><i style="width:${Math.max(1, Math.round((r.pct || 0) / maxPct * 100))}%"></i></td>
          <td class="r num gold">×${r.pct.toFixed(0)}</td>
          <td class="r num muted">${r.mana ? r.mana : '—'}</td></tr>`).join('')}
      </tbody></table>`;
    }
  }
  function openSkillSlot(key) {
    const c = D.CLASSES[state.classKey] || {};
    const rows = skillRows();
    const byId = {};
    rows.forEach(r => { byId[r.id] = r; });
    const slot = SKILL_SLOTS.find(s => s.key === key);
    if (!slot) return;
    const otherKey = key === 'special1' ? 'special2' : (key === 'special2' ? 'special1' : null);
    const otherId = otherKey ? state.skills[otherKey] : null;
    const mk = list => (list || []).map(a => {
      const r = byId[a.id] || {};
      const isOther = a.id === otherId;
      return {
        id: a.id, label: a.name, on: state.skills[key] === a.id, disabled: isOther,
        note: (r.mana ? r.mana + ' 法力' : '无消耗') + (r.cd ? ' · ' + r.cd + 's' : '') + (isOther ? ' · 已在另一个特殊槽' : ''),
        right: r.pct != null ? '×' + r.pct.toFixed(0) : ''
      };
    });
    const groups = [];
    if (key === 'basic') groups.push({ name: '基础攻击', items: mk(c.basics) });
    else if (key === 'strong') groups.push({ name: '强力攻击', items: mk(c.strongs) });
    else groups.push({ name: '特殊技能', items: mk(c.specials) });
    groups.unshift({ name: '', items: [{ id: '', label: '不装备（留空）', on: !state.skills[key], note: '基础/强力留空会少输出，特殊留空可省法力' }] });
    openPickAll({
      title: '选择' + slot.label,
      placeholder: '搜技能名，如 闪电风暴、横扫、飞刀',
      cols: 'wide',
      foot: '单发 = 每次命中相对武器伤害的期望倍率（当前面板口径）',
      groups,
      onPick: id => {
        state.skills[key] = id;
        state._cache = {}; state._gearKey = null; state._affixCache = null;
        recomputeAll();
        renderSkillsPage();
        renderSlots();
        toast(id ? '已换上' + abName(id) : slot.label + '已留空');
      }
    });
  }
  /* 技能轴页只读展示（写入口只有技能页一个） */
  function renderSlots() {
    const box = $('#slotReadonly');
    if (!box) return;
    const rows = skillRows();
    const byId = {};
    rows.forEach(r => { byId[r.id] = r; });
    box.innerHTML = SKILL_SLOTS.map(s => {
      const r = state.skills[s.key] ? byId[state.skills[s.key]] : null;
      return `<div class="skill-slot ro${r ? '' : ' empty'}">
        <span class="ss-h"><span>${s.label}</span><span class="dim">${r ? '×' + r.pct.toFixed(0) : '留空'}</span></span>
        <span class="ss-n">${r ? legEsc(r.name) : '—'}</span></div>`;
    }).join('');
  }

  function bindSkillsPage() {
    const box = $('#skillSlots');
    if (box) box.addEventListener('click', e => {
      const b = e.target.closest('[data-skillslot]');
      if (b) openSkillSlot(b.dataset.skillslot);
    });
    const go = $('#goSkills');
    if (go) go.onclick = () => goto('skills');
  }

  /* ------------------------------------------------------------ 符文页（六槽 + 搜索式符文库） */
  const RUNE_CLS = { warrior: 1, sorcerer: 2, hunter: 4, monk: 8 };
  const RUNE_TYPE_LABEL = { blue: '蓝', gold: '金', grand: '大金', set: '套装', common: '蓝', rare: '金', legendary: '大金' };
  const RUNE_TYPE_ORDER = { set: 0, grand: 1, gold: 2, blue: 3 };
  const RUNE_STAT_LABEL = {
    str: '力量', dex: '敏捷', int: '智力', cc: '暴击率', cd: '暴伤', as: '攻速',
    all: '全伤', physical: '物理伤', fire: '火伤', cold: '冰伤', lightning: '雷伤', poison: '毒伤', arcane: '奥术伤',
    cdr: '冷却', manaMax: '法力上限', manaRegen: '回蓝', flatDmg: '平伤', dot: '持续伤害',
    basic: '普攻伤害', strong: '强力伤害', special: '特殊伤害', aoe: '范围伤害',
    maxHealth: '生命上限', hpPct: '生命 %', armor: '护甲', armorPct: '护甲 %',
    magicResist: '魔抗', magicResistPct: '魔抗 %', moveSpeed: '移速', potionFind: '药水掉落',
    lifeOnHit: '击中回复', healingReceived: '受疗效果', thorns: '荆棘', dodge: '闪避',
    critDR: '暴击减免', goldFind: '金币获取', magicFind: '魔法装备'
  };
  const RUNE_VS_LABEL = { elite: '精英', vulnerable: '易伤', healthy: '健康', injured: '受伤', slowed: '减速',
    immobilized: '定身', bleeding: '流血', poisoned: '中毒', burning: '燃烧', distant: '远处' };
  function runeStatLabel(k) {
    if (RUNE_STAT_LABEL[k]) return RUNE_STAT_LABEL[k];
    if (k.indexOf('vs.') === 0) return '对' + (RUNE_VS_LABEL[k.slice(3)] || k.slice(3));
    // 数据里偶尔会漏出 StatType 数字键（如 stat22）。用真源词条名兜底，
    // 别把机器键直接甩到用户脸上（旧版 stat22 就是"闪避"，界面上写着 stat22 2）。
    const m = /^stat(\d+)$/.exec(k);
    if (m) {
      const nm = (window.AffixMath && window.AffixMath.STAT_NAMES || {})[m[1]];
      if (nm) return nm;
    }
    return k; // 仍未收录的保留原键，绝不猜含义
  }
  function runeDesc(r, lv) {
    if (!r) return '';
    const parts = [];
    // 数值口径只认 engine/runes.js 的 runeEffects（与 applyRunes 同一套），
    // 网页与桌面端共用一份，别在这里重算 base+(lv-1)*per。
    const RD = window.RuneData;
    const eff = RD && typeof RD.runeEffects === 'function' ? RD.runeEffects(r, lv) : null;
    if (eff) {
      eff.forEach(e => {
        if (e.kind === 'ability') { parts.push(abName(e.key) + ' +' + e.value + '级'); return; }
        parts.push(runeStatLabel(e.key) + ' ' + (Math.round(e.value * 100) / 100));
      });
    } else {
      Object.keys(r.stat || {}).forEach(k => {
        const g = r.stat[k];
        parts.push(runeStatLabel(k) + ' ' + ((g.base || 0) + (g.per || 0) * (lv - 1)));
      });
      (r.ability || []).forEach(a => parts.push(abName(a.id) + ' +' + (a.levels || 0) + '级'));
    }
    if (r.setId) {
      const set = (window.RuneData && window.RuneData.SETS || []).find(x => x.id === r.setId);
      parts.push('套装 ' + (set ? set.name : r.setId));
    }
    return parts.join(' · ');
  }
  function renderRuneSlots() {
    const box = $('#runeSlotsBox');
    if (!box) return;
    const RD = window.RuneData;
    if (!RD || !RD.RUNES) { box.innerHTML = '<div class="empty">符文数据未加载</div>'; return; }
    const clsBit = RUNE_CLS[state.classKey] || 1;
    const pool = RD.RUNES.filter(r => (r.cls === clsBit || r.cls === 15));
    const byId = {}; RD.RUNES.forEach(r => { byId[r.id] = r; });
    const slots = state.runeSlots || [];
    if (state._runeSlot < 0 || state._runeSlot > 5) state._runeSlot = 0;

    box.innerHTML = '';
    for (let i = 0; i < 6; i++) {
      const cur = slots[i];
      const def = cur && cur.id ? byId[cur.id] : null;
      const lv = cur ? (cur.level || 1) : 1;
      const card = el('div', 'rune-slot' + (state._runeSlot === i ? ' on' : ''));
      card.dataset.runeSlot = i;
      card.innerHTML = `
        <div class="rs-h"><span>槽 ${i + 1}</span><span>${def ? RUNE_TYPE_LABEL[def.type] || def.type : '空'}</span></div>
        <div class="rs-name">${def ? legEsc(def.name) : '<span class="rs-empty">— 空槽 —</span>'}</div>
        <div class="rs-stat">${def ? legEsc(runeDesc(def, lv)) : '点击下方符文库选择'}</div>
        <div class="rs-lv">${[1, 2, 3, 4, 5, 6].map(L => `<button type="button" data-rune-level="${L}" class="${def && lv === L ? 'on' : ''}" ${def ? '' : 'disabled'}>L${L}</button>`).join('')}
          ${def ? '<button type="button" data-rune-clear="1">卸下</button>' : ''}</div>`;
      box.appendChild(card);
    }

    const q = String(state._runeQuery || '').trim().toLowerCase();
    const tf = state._runeType || 'all';
    const list = pool.filter(r => {
      if (tf !== 'all' && r.type !== tf) return false;
      if (!q) return true;
      return (r.name + ' ' + r.id + ' ' + runeDesc(r, 6) + ' ' + (r.setId || '')).toLowerCase().indexOf(q) >= 0;
    }).sort((a, b) => (RUNE_TYPE_ORDER[a.type] || 9) - (RUNE_TYPE_ORDER[b.type] || 9) || String(a.name).localeCompare(String(b.name), 'zh'));
    const hint = $('#runePickerHint');
    if (hint) hint.textContent = `槽 ${state._runeSlot + 1} · 匹配 ${list.length} / ${pool.length} 枚`;
    const picker = $('#runePicker');
    if (picker) {
      // 真源 AllowDuplicateEquip：rarity 5 的套装符文全游戏只能装一枚
      const usedAt = {};
      slots.forEach((s, i) => { if (s && s.id) usedAt[s.id] = i; });
      picker.innerHTML = list.length ? list.map(r => {
        const dup = +r.rarity === 5 && usedAt[r.id] != null && usedAt[r.id] !== state._runeSlot;
        return `
        <button type="button" class="rune-option${slots[state._runeSlot] && slots[state._runeSlot].id === r.id ? ' on' : ''}${dup ? ' used' : ''}" data-rune-id="${legEsc(r.id)}"${dup ? ' disabled' : ''} title="${legEsc(r.name)}\n${legEsc(runeDesc(r, 6))}">
          <span class="ro-t"><span class="ro-n">${legEsc(r.name)}</span><span class="ro-b">${RUNE_TYPE_LABEL[r.type] || r.type}${dup ? ' · 已装槽 ' + (usedAt[r.id] + 1) : ''}</span></span>
          <span class="ro-d">${legEsc(runeDesc(r, 6))}</span>
        </button>`;
      }).join('') : '<div class="empty">没有匹配的符文</div>';
    }

    $$('#runeTypeFilter button').forEach(b => b.classList.toggle('on', b.dataset.rt === tf));
    const cnt = {};
    slots.forEach(s => { if (s && s.id && byId[s.id] && byId[s.id].setId) { const k = byId[s.id].setId; cnt[k] = (cnt[k] || 0) + 1; } });
    const prCount = $('#prCount'); if (prCount) prCount.textContent = slots.filter(Boolean).length + ' / 6';
    const prSet = $('#prSet'); if (prSet) prSet.textContent = Object.keys(cnt).length + ' 套';
    const sum = $('#runeSlotsSummary');
    if (sum) {
      const parts = Object.keys(cnt).map(k => {
        const set = (RD.SETS || []).find(x => x.id === k);
        const n = cnt[k];
        const active = [2, 4, 6].filter(t => n >= t).join('/');
        return `${set ? set.name : k} ×${n}${active ? '（触发 ' + active + ' 件）' : ''}`;
      });
      // 套装 2/4/6 档逐条列出（含未触发的），因为一个档位可能有多条效果，
      // 只写一句「已触发 2/4 件」会把「不止一个效果」这件事藏起来。
      const tierHtml = Object.keys(cnt).map(k => {
        const set = (RD.SETS || []).find(x => x.id === k);
        if (!set || !set.bonus) return '';
        const n = cnt[k];
        const lines = [2, 4, 6].filter(t => set.bonus[t]).map(t => {
          const on = n >= t;
          const txt = legEsc(String(set.bonus[t].text || ''));
          return '<div class="rune-tier' + (on ? ' on' : '') + '" style="margin:2px 0 0 8px;font-size:var(--fs-caption);opacity:' + (on ? '1' : '.55') + '">' + (on ? '●' : '○') + ' ' + t + ' 件 · ' + txt + '</div>';
        }).join('');
        return '<div class="rune-set" style="margin-top:6px"><div style="font-weight:600">' + legEsc(set.name) + ' ' + n + '/6</div>' + lines + '</div>';
      }).join('');
      sum.innerHTML = parts.length
        ? '已装符文套装：' + parts.join('；') + '。每枚符文自带属性均已计入，套装 2/4/6 件效果自动触发。' + tierHtml
        : '尚未配置符文六槽。套装效果与符文属性都从这里逐槽计算。';
    }
  }

  function setRune(slot, id, level) {
    if (id) {
      // 套装符文（rarity 5）不可重复：装到新槽时自动从旧槽取下
      const RD = window.RuneData;
      const def = RD && (RD.RUNES || []).find(r => r.id === id);
      if (def && +def.rarity === 5) {
        state.runeSlots.forEach((s, i) => { if (i !== slot && s && s.id === id) state.runeSlots[i] = null; });
      }
    }
    state.runeSlots[slot] = id ? { id, level: level || 1 } : null;
    state._cache = {}; recomputeAll();
    // 符文页就在眼前时必须立刻重画：否则等级按钮、描述与库里的「已装」标记会停在旧状态
    if (onPage('runes')) safeRun('符文六槽', renderRuneSlots);
  }

  function bindRuneTools() {
    const q = $('#runeSearch');
    if (q) {
      let t = null;
      q.addEventListener('input', e => {
        clearTimeout(t);
        t = setTimeout(() => { state._runeQuery = e.target.value; safeRun('符文库', renderRuneSlots); }, 140);
      });
    }
    const f = $('#runeTypeFilter');
    if (f) f.addEventListener('click', e => {
      const b = e.target.closest('button[data-rt]');
      if (!b) return;
      state._runeType = b.dataset.rt;
      safeRun('符文库', renderRuneSlots);
    });
    const box = $('#runeSlotsBox');
    if (box) box.addEventListener('click', e => {
      const clear = e.target.closest('button[data-rune-clear]');
      const card = e.target.closest('[data-rune-slot]');
      if (!card) return;
      const i = +card.dataset.runeSlot;
      if (clear) { setRune(i, null); return; }
      const lv = e.target.closest('button[data-rune-level]');
      if (lv) {
        const cur = state.runeSlots[i];
        if (cur && cur.id) setRune(i, cur.id, +lv.dataset.runeLevel);
        return;
      }
      state._runeSlot = i; safeRun('符文六槽', renderRuneSlots);
    });
    const picker = $('#runePicker');
    if (picker) picker.addEventListener('click', e => {
      const b = e.target.closest('button[data-rune-id]');
      if (!b) return;
      const cur = state.runeSlots[state._runeSlot];
      setRune(state._runeSlot, b.dataset.runeId, cur && cur.id === b.dataset.runeId ? (cur.level || 1) : 1);
    });
  }

  /* ------------------------------------------------------------ enemy calc */
  function renderEnemyCalc() {
    const box = $('#enemyCalc');
    if (!box) return;
    const r = state._result;
    if (!r) { box.innerHTML = '<div class="empty">暂无计算结果</div>'; return; }
    const agg = r.agg || {};
    const vs = agg.vs || {};
    const e = state.enemy || {};
    const ST = (D.MECHANICS && D.MECHANICS.status) || {};
    const vulnTake = (ST.vulnerable && ST.vulnerable.taken) || 30;
    const perStack = (ST.electrostatic && ST.electrostatic.perStack) || 10;
    const vuln = (e.vuln || 0) / 100;
    const elec = (r.electroStacks || 0) * perStack / 100;
    // 易伤与静电是两个独立乘区（已定论），这里必须与引擎 takenMultiplier 同构
    const taken = (1 + (vulnTake / 100) * vuln) * (state.element === 'lightning' ? (1 + elec) : 1);

    let vsm = 1;
    const parts = [];
    if (e.elite && vs.elite) { vsm += vs.elite / 100; parts.push(`精英 +${vs.elite.toFixed(0)}%`); }
    if (vs.vulnerable) { const v = vs.vulnerable / 100 * vuln; vsm += v; parts.push(`易伤 +${(v * 100).toFixed(1)}%`); }
    if (vs.healthy) { const v = vs.healthy / 100 * (e.healthy || 0) / 100; if (v > 0.0005) { vsm += v; parts.push(`健康 +${(v * 100).toFixed(1)}%`); } }
    if (vs.injured) { const v = vs.injured / 100 * (e.injured || 0) / 100; if (v > 0.0005) { vsm += v; parts.push(`受伤 +${(v * 100).toFixed(1)}%`); } }
    if (vs.slowed) { const v = vs.slowed / 100 * (e.slow || 0) / 100; if (v > 0.0005) { vsm += v; parts.push(`减速 +${(v * 100).toFixed(1)}%`); } }
    if (vs.immobilized) { const v = vs.immobilized / 100 * (e.immob || 0) / 100; if (v > 0.0005) { vsm += v; parts.push(`定身 +${(v * 100).toFixed(1)}%`); } }
    const dpct = (e.distant || 0) / 100;
    if (dpct > 0 && vs.distant) { const v = vs.distant / 100 * dpct; vsm += v; parts.push(`远处 +${(v * 100).toFixed(1)}%`); }

    const ttk = r.dps > 0 ? (e.hp || 0) / r.dps : Infinity;
    const mit = 1 - (r.dps > 0 ? 0 : 0);
    box.innerHTML = `
      <div class="field"><label>受伤乘区（易伤${state.element === 'lightning' ? ' + 静电' : ''}）</label><span class="num gold">×${taken.toFixed(3)}</span></div>
      <div class="field"><label>条件伤乘区</label><span class="num">×${vsm.toFixed(3)}</span></div>
      <div class="field"><label>两项合计</label><span class="num gold">×${(taken * vsm).toFixed(3)}</span></div>
      <div class="field"><label>有效生命</label><span class="num">${fmt(e.hp)}</span></div>
      <div class="field"><label>稳态击杀</label><span class="num">${isFinite(ttk) ? ttk.toFixed(1) + 's' : '—'}</span></div>
      <div class="dhint" style="margin-top:10px">${parts.length ? '条件项：' + parts.join(' · ') : '当前构筑没有吃条件伤的词条，这套敌人模型只影响易伤与减伤。'}</div>`;
  }

  /* ------------------------------------------------------------ encounter presets */
  function currentRange() {
    return (D.CLASS_RANGE || {})[state.classKey] || 'melee';
  }

  function renderEncRow() {
    const box = $('#encRow');
    const list = D.ENCOUNTERS || [];
    if (!box || !list.length) return;
    if (box.children.length !== list.length) {
      box.innerHTML = '';
      list.forEach(e => {
        const b = el('button', 'encbtn');
        b.dataset.enc = e.id;
        b.innerHTML = `<b>${e.name}</b><span>${e.tag}</span>`;
        b.onclick = () => applyEncounter(e.id);
        box.appendChild(b);
      });
    }
    Array.from(box.children).forEach(b => b.classList.toggle('on', b.dataset.enc === state.encounter));
  }

  function applyEncounter(id, silent) {
    const e = (D.ENCOUNTERS || []).find(x => x.id === id);
    if (!e) return;
    const range = currentRange();
    const v = e[range] || e.melee;
    state.encounter = id;
    state.diff = e.diff;
    state.enemy.baseHp = e.hp;
    state.enemy.hp = Math.round(e.hp * e.diff);
    state.enemy.elite = !!e.elite;
    state.enemy.count = e.count;
    state.enemy.name = e.name;
    state.enemy.distant = v.distant;
    state.enemy.healthy = v.healthy;
    state.enemy.injured = v.injured;
    state.enemy.vuln = v.vuln;
    state.enemy.slow = v.slow;
    state.enemy.immob = v.immob;
    state._cache = {}; state._gearKey = null; state._affixCache = null;
    safeRun('同步控件', syncAllInputs);
    recomputeAll();
    if (!silent) toast(`已套用「${e.name}」· ${range === 'ranged' ? '远程' : '近战'}口径`);
  }

  function renderEncWhy() {
    const e = (D.ENCOUNTERS || []).find(x => x.id === state.encounter);
    const map = { distant: '#whyDistant', healthy: '#whyHealthy', injured: '#whyInjured', vuln: '#whyVuln', slow: '#whySlow', immob: '#whyImmob' };
    Object.keys(map).forEach(k => {
      const n = $(map[k]);
      if (n) n.textContent = e && e.why ? (e.why[k] || '') : '';
    });
    const note = $('#encNote');
    if (note) {
      if (!e) {
        note.innerHTML = '选一个场景，下面六个覆盖率会自动填好，并在每个输入框下方写明依据。这些都是<b>时间占比</b>，只用于周期期望与秒伤。';
      } else {
        const range = currentRange();
        note.innerHTML = `<b class="gold">${e.name}</b> · 按${range === 'ranged' ? '远程' : '近战'}职业口径填。${e.note || ''}`;
      }
    }
  }

  /* ------------------------------------------------------------ 未决项 / 口径（一期） */
  const AF = window.AffixMath || null;
  const RD = window.RuneData || null;

  /* 证据台账的数据来自 truth/claims.json（构建期投影到 kb-data.js 的 facts.evidence.items）；
     这里不再有「本地可改值的未决项表」：见本文件「证据台账（B9）」一节。 */

  const clampInt = (v, min, max, d) => { const n = parseInt(v, 10); return isFinite(n) ? Math.max(min, Math.min(max, n)) : d; };
  const finiteNum = v => (typeof v === 'number' && isFinite(v));
  const allAbilities = () => {
    const c = D.CLASSES[state.classKey] || {};
    return [...(c.basics || []), ...(c.strongs || []), ...(c.specials || [])];
  };
  const AFFIX_OPTS = AF ? Object.keys(AF.STAT_NAMES)
    .map(k => ({ id: +k, name: AF.STAT_NAMES[k] }))
    .filter(x => AF.PER_LEVEL[x.id] != null)
    .sort((a, b) => a.id - b.id) : [];

  function updateScopeBadge() {
    const single = state.scopeMode === 'single';
    const b = $('#hdScope');
    if (b) { b.textContent = single ? '单跳瞬时' : '周期期望'; b.classList.toggle('single', single); }
    txt('#hdScopeHint', single ? '逐项确认命中瞬间状态 · 不摊覆盖率' : '按场景时间占比加权');
    /* 入口徽标 = 未定论条数（未建模/待验是常态，只是信息）；
       「变热」只给一种情况：真存在冲突、而且你还没登记过结论——登记后立刻恢复常态，
       否则这条红点会像旧「未决项」一样永久亮着，等于没有信号。 */
    const open = ledgerOpen();
    txt('#hdOpenCount', open.length);
    const lb = $('#btnLedger');
    if (lb) lb.classList.toggle('hot', open.some(x => x.status === 'conflict' && !(NOTES[x.id] && NOTES[x.id].verdict)));
  }

  /* ------------------------------------------------------------ config for engine */
  // 符文六槽 -> cfg.runes（单件属性/技能等级）+ cfg.equippedSets（套装件数自动统计）
  function runeDerived(slots) {
    const runes = (slots || []).filter(Boolean).map(x => ({ id: x.id, level: x.level }));
    const equippedSets = [];
    if (runes.length && window.RuneData && window.RuneData.RUNES) {
      const byId = {}; window.RuneData.RUNES.forEach(r => { byId[r.id] = r; });
      const cnt = {};
      runes.forEach(r => { const def = byId[r.id]; if (def && def.setId) cnt[def.setId] = (cnt[def.setId] || 0) + 1; });
      Object.keys(cnt).forEach(setId => equippedSets.push({ setId, count: cnt[setId] }));
    }
    return { runes, equippedSets };
  }
  function cfg() {
    const rd = runeDerived(state.runeSlots || []);
    // 符文套装只走真源六槽：setId/setCount 是旧简化模式字段，仅保留存档兼容读取，
    // 永不进入计算（引擎已删除 c.sets 分支）。套装效果由 equippedSets 从逐槽符文统计。
    return {
      classKey: state.classKey,
      element: state.element,
      primaryType: state.primaryType,
      gear: state.gear,
      gearBuild: state.gearBuild || null,
      skills: state.skills,
      talents: state.talents,
      runes: rd.runes,
      equippedSets: rd.equippedSets,
      legendaries: state.legendaries,
      minionId: state.minionId,
      minionReins: state.minionReins,
      minionSynergy: state.minionSynergy,
      // 仆从装备：门槛只看训练星级（engine 内部判定），这里不再偷偷改 minionLevel
      minionLevel: state.minionLevel,
      minionGearBuild: state.minionGearBuild || null,
      electroStacks: state.electroStacks,
      brittleStacks: state.brittleStacks || 0,
      // 脆裂进暴伤池 = claims B01 / 1.0.4 真源：归属已收口，不再有可切换口径
      brittleZone: 'crit',
      reckoningStacks: state.reckoningStacks || 0,
      gems: state.gems || {},
      // 药水/附魔：自身固定增益，单跳与周期同吃（真源 CONSUMABLES）
      buffs: state.buffs || { combat: '', util: '' },
      // 动态增益（S28 光环 / S29 充盈度 / S31 丰收之怒）：单跳按这一发实测状态填；
      // 引擎在单跳口径吃 cfg.aura / cfg.auraLevel / cfg.manaFill / cfg.pumpkinFury / cfg.pumpkinFuryLevel
      aura: state.auraOn === true,
      auraLevel: state.auraLevel || 10,
      manaFill: (state.manaFill == null || state.manaFill === '') ? undefined : Math.max(0, Math.min(1, Number(state.manaFill) / 100)),
      pumpkinFury: state.pumpkinOn === true,
      pumpkinFuryLevel: state.pumpkinLevel || 5,
      enemy: {
        hp: state.enemy.hp, armor: state.enemy.armor, mr: state.enemy.mr, count: state.enemy.count,
        elite: state.enemy.elite, distant: (state.enemy.distant || 0) / 100,
        healthyUptime: (state.enemy.healthy || 0) / 100, injuredUptime: (state.enemy.injured || 0) / 100,
        slowedUptime: (state.enemy.slow || 0) / 100, immobilizedUptime: (state.enemy.immob || 0) / 100,
        bleedingUptime: (state.enemy.bleeding || 0) / 100,
        poisonedUptime: (state.enemy.poisoned || 0) / 100,
        burningUptime: (state.enemy.burning || 0) / 100,
        critDR: state.enemy.critdr / 100
      },
      vulnUptime: state.enemy.vuln / 100,
      gcd: cfgGcd(),
      // 已定论项写死在引擎里（受击乘区相乘、静电 10%/层、CDR 上限 80%、横扫 97%、风暴 217%）。
      // 不再有「本地裁决改值」的通道：skillLevels 只由符文 +技能等级写入（engine.applyRuneSkillLevels）。
      skillLevels: {},
      cdrCap: D.MECHANICS.caps.cdr,
    };
  }

  /* ------------------------------------------------------------ recompute */
  const onPage = t => { const p = $('#page-' + t); return !!(p && p.classList.contains('on')); };
  const txt = (sel, v) => {
    const n = $(sel);
    if (n == null || n.textContent === String(v)) return;
    n.textContent = v;
    if (String(v) === '—') {
      if (!n.title) n.title = '尚未计算或该项不适用：完成一次模拟后再看';
      if (n.matches('.metric .v, .dpsrow .v')) {
        let why = n.nextElementSibling;
        if (!why || !why.classList.contains('dashwhy')) { why = el('span', 'dashwhy', '未计算 / 不适用'); n.after(why); }
      }
    } else {
      const why = n.nextElementSibling;
      if (why && why.classList.contains('dashwhy')) why.remove();
    }
  };

  function updateChrome(r) {
    const c = D.CLASSES[state.classKey] || {};
    txt('#hdCls', c.name || '—');
    txt('#hdDps', r ? fmt(r.dps) : '—');
    updateScopeBadge();
    txt('#pcCls', c.name || '—');
    const eqTop = equippedSetSummary();
    txt('#pcSet', eqTop.length ? eqTop[0].name + ' ' + eqTop[0].count + '件' : '无');
    if (!r) return;
    txt('#phCycle', (r.cycle || 0).toFixed(1) + 's');
    const perMin = (r.casts || 0) / Math.max(1, state.duration) * 60;
    txt('#phCast', perMin.toFixed(1));
    if (r.manaSpent != null && r.manaGained != null) {
      const ratio = r.manaGained > 0 ? r.manaSpent / r.manaGained : 0;
      txt('#phMana', ratio ? ratio.toFixed(2) + '×' : '—');
    }
  }

  function recomputeAll() {
    eqSyncLegs();   // 永远以装备台账为准：特效不可能脱离装备存在
    state._affixCache = null;
    state._gearKey = null;
    let r = null;
    try {
      const c = cfg();
      r = E.simulate(c, { duration: state.duration });
      state._result = r;
      state._cfg = c;
    } catch (e) {
      state._result = null;
      showError('计算失败', e);
      updateChrome(null);
      return;
    }
    state._errors = [];
    safeRun('总览', () => renderOverview(r));
    updateChrome(r);
    if (onPage('rotation')) safeRun('技能轴', renderRotation);
    if (onPage('skills')) safeRun('技能页', renderSkillsPage);
    if (onPage('damage')) safeRun('伤害计算页', renderDamage);
    if (onPage('talents')) safeRun('天赋页', renderTalents);
    if (onPage('gear')) safeRun('装备页', renderGear);
    if (onPage('minions')) safeRun('仆从详情', renderMinionPanel);
    if (onPage('runes')) safeRun('符文六槽', renderRuneSlots);
    if (onPage('character')) { safeRun('对敌折算', renderEnemyCalc); }
    // 求解器页的「当前秒伤」必须跟随构筑变化：一键应用最优解后 recomputeAll 会刷新总览，
    // 但求解器页不在按需渲染列表里，漏掉这行会让它一直显示应用前的旧值（用户误以为没生效）。
    // 只更新这一个数字，不整页重渲染——否则缓存 key 含 talents，会把刚算出的求解结果冲掉。
    if (onPage('solver')) txt('#svCurDps', r ? fmt(r.dps) : '—');
    const ze = $('#zElectro');
    if (ze && state.electroStacks == null) ze.value = r.electroStacks;
    scheduleDraft();
  }

  /* ------------------------------------------------------------ overview */
  function renderOverview(r) {
    const c = D.CLASSES[state.classKey];
    $('#ovCrest').innerHTML = crestSVG(c.crest);
    $('#ovClass').textContent = c.name;
    $('#ovTag').textContent = c.tagline;
    $('#ovDps').textContent = fmt(r.dps);
    $('#ovDpsPct').textContent = '×' + (r.dpsPct / 100).toFixed(1);
    $('#ovCyclePct').textContent = '×' + (r.perCyclePct / 100).toFixed(1);
    $('#ovCycle').textContent = r.cycle.toFixed(1) + 's';
    const steadyTtk = r.dps > 0 ? state.enemy.hp / r.dps : Infinity;
    $('#ovTtk').textContent = isFinite(steadyTtk) ? steadyTtk.toFixed(1) + 's' : '—';
    $('#enemyNote').innerHTML = `有效生命 <b class="gold">${fmt(state.enemy.hp)}</b> = 基础 ${fmt(state.enemy.baseHp)} × 难度 ${state.diff}${state.enemy.elite ? ' · 已按精英 ×3 计入预设' : ''}。普通怪默认 0 护甲 / 0 魔抗，Boss 若有减伤请在下方补。`;
    txt('#hdVer', D.VERSION.game);
    txt('#hdDate', D.VERSION.dataDate);

    const agg = r.agg;
    $('#mWd').textContent = Math.round(agg.weaponDamage);
    $('#mAttr').textContent = (1 + (agg.str + agg.dex + agg.int) / 100).toFixed(2) + '×';
    $('#mCrit').textContent = (1 + (agg.cc / 100) * Math.max(0, agg.cd / 100) * (1 - (agg.critDR || 0))).toFixed(2) + '×';
    $('#mDot').textContent = r.total ? ((r.dotDmg / r.total) * 100).toFixed(1) + '%' : '—';
    const strongAb = AB(state.skills.strong) || {};
    const basicAb = AB(state.skills.basic) || {};
    let cost = (strongAb.mana || 0) * (1 - (agg.costRed || 0) / 100);
    const gen = (basicAb.mana || 0) + (agg.genFlat || 0);
    $('#mMana').textContent = gen ? Math.max(0, cost / gen).toFixed(1) + ' 基础/次' : '—';

    const hits = E.perHitTable(cfg()) || [];
    const best = hits.length ? hits.reduce((a, b) => (b.dmg > a.dmg ? b : a), hits[0]) : null;
    const mb = $('#mBest');
    if (mb) { mb.textContent = best ? '×' + (best.pct / 100).toFixed(1) : '—'; mb.title = best ? best.name : ''; }

    renderComposition(r);
    renderOverviewAffix();
    renderDiagnosis(r);
    drawDpsChart(r);
    renderBuildSummary(r);
  }

  function renderComposition(r) {
    const entries = Object.entries(r.breakdown).filter(([k, v]) => v.dmg > 0).sort((a, b) => b[1].dmg - a[1].dmg);
    const total = entries.reduce((a, b) => a + b[1].dmg, 0) || 1;
    const bar = $('#compBar'); bar.innerHTML = '';
    const list = $('#compList'); list.innerHTML = '';
    const palette = ['#D6E7B4', '#5FE3F5', '#93A87A', '#FFB3C4', '#A8B8F0', '#C3D89C', '#7FCFC0', '#E2C7A8'];
    entries.slice(0, 8).forEach(([k, v], i) => {
      const p = (v.dmg / total) * 100;
      const col = palette[i % palette.length];
      const seg = el('div'); seg.style.width = p + '%'; seg.style.background = col; seg.title = abName(k) + ' ' + p.toFixed(1) + '%';
      bar.appendChild(seg);
      const row = el('div', 'comprow');
      row.innerHTML = `<div class="nm"><i style="display:inline-block;width:7px;height:7px;background:${col}"></i>${abName(k)}<span class="tag">${v.casts} 次</span></div>
        <div class="bar"><i style="width:${p}%;background:${col}"></i></div>
        <div class="pc num">${p.toFixed(1)}%</div>`;
      list.appendChild(row);
    });
    if (!entries.length) list.innerHTML = '<div class="dim">无伤害数据</div>';
  }

  function renderDiagnosis(r) {
    const entries = Object.entries(r.breakdown).filter(([k, v]) => v.dmg > 0).sort((a, b) => b[1].dmg - a[1].dmg);
    const total = entries.reduce((a, b) => a + b[1].dmg, 0) || 1;
    const top = entries[0];
    const tips = [];
    if (top) {
      const share = (top[1].dmg / total) * 100;
      if (share > 70) tips.push(`<b class="gold">${abName(top[0])}</b> 占总伤害 <b>${share.toFixed(0)}%</b>，属于单技能主导构筑。单体 Boss 没问题，但遇到高抗性或强制位移会明显失速；建议保留一个不依赖该元素的副输出技能。`);
      else tips.push(`伤害分散在 ${entries.length} 个来源，<b class="gold">${abName(top[0])}</b> 占 ${share.toFixed(0)}%，结构较健康。`);
    }
    if (r.cycle < 0.8) tips.push(`强力技能实际循环 <b>${r.cycle.toFixed(2)}s</b>，已顶到公共施放间隔（${(cfgGcd()).toFixed(2)}s）。此时再堆攻速/回蓝几乎零收益，应该转向<b>提高单发质量</b>：主属性、元素伤、暴击、类型伤与条件伤。`);
    else if (r.avgMana < 0.35) tips.push(`平均法力仅 <b>${(r.avgMana * 100).toFixed(0)}%</b>，处于法力饥饿：优先补减耗、最大法力与基础回蓝，而不是暴击。`);
    else if (r.cycle > 3.2) tips.push(`强力技能循环 <b>${r.cycle.toFixed(2)}s</b> 偏长，说明回蓝跟不上。优先补减耗 / 最大法力，或把基础攻击换成回蓝更高的技能。`);
    else tips.push(`强力技能循环 <b>${r.cycle.toFixed(2)}s</b>，处于健康区间；继续堆攻速只会让基础攻击占比上升。`);
    const tp = Object.values(state.talents).reduce((a, b) => a + b, 0);
    if (tp < 70) tips.push(`天赋仅投入 <b>${tp}/70</b> 点，还有 ${70 - tp} 点未分配，通常还能再拿 20%–60% 输出。`);
    const eqSets = equippedSetSummary();
    if (!eqSets.length) tips.push(`尚未装备符文套装。套装的 2/4/6 件效果往往是构筑核心，可在「角色 → 符文六槽」逐槽配置（每枚符文的属性也会计入）。`);
    else if (eqSets[0].count < 6) tips.push(`符文套装 <b>${eqSets[0].name} ${eqSets[0].count}/6</b> 件，6 件效果往往是整套构筑的核心机制，优先补齐。`);
    const aff = state._affixCache ? state._affixCache.slice(0, 3).map(x => x.name + ' ' + fmtPct(x.delta, 1)).join('、') : '—';
    tips.push(`当前单位词条收益最高：<b class="gold">${aff}</b>。条件伤词条（对精英/对易伤）只在对应目标模型下生效，刷图与打 Boss 需要分开配装。`);
    const steady = r.dps > 0 ? state.enemy.hp / r.dps : Infinity;
    const hpk = isFinite(steady) ? `按稳态秒伤估算击杀约 <b>${steady.toFixed(1)}s</b>` : '当前模型下无法击杀';
    tips.push(`${hpk}（有效生命 ${fmt(state.enemy.hp)}）。`);
    $('#diagnosis').innerHTML = tips.map((t, i) => `<div style="display:flex;gap:12px;padding:7px 0;border-bottom:1px dashed rgba(43,35,24,.6)"><span class="num dim" style="flex:0 0 22px">${String(i + 1).padStart(2, '0')}</span><span style="font-size:var(--fs-small);color:#cfc6b4;line-height:1.75">${t}</span></div>`).join('');
  }

  function drawDpsChart(r) {
    const cv = $('#dpsChart');
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth || 600, h = 190;
    cv.width = w * dpr; cv.height = h * dpr;
    cv.style.height = h + 'px';
    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    const tl = r.timeline;
    let raw = tl.map((v, i) => i === 0 ? v : v - tl[i - 1]);
    raw = raw.slice(1);
    const vals = raw.map((v, i) => {
      const a = raw.slice(Math.max(0, i - 1), i + 2);
      return a.reduce((x, y) => x + y, 0) / a.length;
    });
    if (!vals.length) return;
    const max = Math.max(...vals, 1);
    const padL = 46, padB = 22, padT = 10, padR = 8;
    const iw = w - padL - padR, ih = h - padT - padB;
    // grid
    ctx.strokeStyle = 'rgba(200,225,225,.10)'; ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = padT + ih * i / 3;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
      ctx.fillStyle = '#5B6E6D'; ctx.font = '9px sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(fmt(max * (1 - i / 3)), padL - 6, y + 3);
    }
    const bw = iw / vals.length;
    vals.forEach((v, i) => {
      const bh = (v / max) * ih;
      const x = padL + i * bw, y = padT + ih - bh;
      const g = ctx.createLinearGradient(0, y, 0, padT + ih);
      g.addColorStop(0, 'rgba(214,231,180,.95)');
      g.addColorStop(1, 'rgba(95,227,245,.30)');
      ctx.fillStyle = g;
      ctx.fillRect(x + 1, y, Math.max(1.5, bw - 2), bh);
    });
    // 稳态均值参考线
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const yA = padT + ih - (avg / max) * ih;
    ctx.save();
    ctx.strokeStyle = 'rgba(6,14,16,.85)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(padL, yA); ctx.lineTo(w - padR, yA); ctx.stroke();
    ctx.setLineDash([5, 4]); ctx.strokeStyle = 'rgba(214,231,180,.9)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padL, yA); ctx.lineTo(w - padR, yA); ctx.stroke();
    ctx.restore();
    // 均值放到坐标轴下方，避免压住柱体与纵轴刻度
    ctx.font = '9px sans-serif'; ctx.textAlign = 'left';
    ctx.fillStyle = '#5B6E6D';
    ctx.fillText('1s', padL, h - 6);
    ctx.textAlign = 'right'; ctx.fillText((vals.length + 1) + 's', w - padR, h - 6);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(214,231,180,.9)';
    ctx.fillText('虚线＝稳态均值 ' + fmt(avg), padL + iw / 2, h - 6);
  }

  /* 总览是默认页：全量词条试算不放在首屏跑。滚到这一块才算，且与装备页共用同一份缓存。 */
  function renderOverviewAffix() {
    const box = $('#ovAffix');
    if (!box) return;
    if (state._affixCache) { paintOverviewAffix(box, state._affixCache); return; }
    if (!box.dataset.stub) {
      box.dataset.stub = '1';
      box.innerHTML = '<div class="dim" style="font-size:var(--fs-caption);padding:6px 0">滚动到此处时计算（首次约 1 秒）…</div>';
    }
    if (state._ovAffixIo) return;
    const run = () => {
      delete box.dataset.stub;
      if (!state._affixCache) {
        try { state._affixCache = (E.rankAffixes(cfg()).list || []); }
        catch (e) { state._affixCache = []; showError('词条概览', e); }
      }
      paintOverviewAffix(box, state._affixCache);
    };
    if (typeof IntersectionObserver !== 'function') { run(); return; }
    state._ovAffixIo = new IntersectionObserver(es => {
      if (!es.some(x => x.isIntersecting)) return;
      state._ovAffixIo.disconnect(); state._ovAffixIo = null;
      run();
    }, { rootMargin: '160px' });
    state._ovAffixIo.observe(box);
  }

  function paintOverviewAffix(box, all) {
    const list = (all || []).slice(0, 6);
    if (!list.length) { box.innerHTML = '<div class="dim">—</div>'; return; }
    const mx = Math.max(...list.map(x => x.delta), 0.001);
    box.innerHTML = '';
    list.forEach((a, i) => {
      const row = el('div', 'affrow');
      row.innerHTML = `<div class="nm"><span class="dim num" style="margin-right:6px">${String(i + 1).padStart(2, '0')}</span>${a.name}</div>
        <div class="tr"><i style="width:${Math.max(3, (a.delta / mx) * 100)}%"></i></div>
        <div class="pc num">${fmtPct(a.delta, 1)}</div>`;
      box.appendChild(row);
    });
  }

  // 从逐槽符文统计真源套装：返回 [{ name, count }]（按件数降序）
  function equippedSetSummary() {
    const byId = {}; (window.RuneData && window.RuneData.RUNES || []).forEach(r => { byId[r.id] = r; });
    const cnt = {};
    (state.runeSlots || []).forEach(s => { const def = s && byId[s.id]; if (def && def.setId) cnt[def.setId] = (cnt[def.setId] || 0) + 1; });
    return Object.keys(cnt).map(k => {
      const set = (window.RuneData && window.RuneData.SETS || []).find(x => x.id === k);
      return { name: set ? set.name : k, count: cnt[k] };
    }).sort((a, b) => b.count - a.count);
  }
  function renderBuildSummary(r) {
    const sets = equippedSetSummary();
    const setLabel = sets.length ? sets.map(s => s.name + ' ' + s.count + '件').join('、') : '无套装';
    $('#ovSetName').textContent = setLabel;
    const tp = Object.values(state.talents).reduce((a, b) => a + b, 0);
    const min = D.MINIONS.find(m => m.id === state.minionId);
    const rows = [
      ['技能轴', [state.skills.basic, state.skills.strong, state.skills.special1, state.skills.special2].map(id => abName(id)).filter(Boolean).join(' → ') || '（全部留空）'],
      ['符文', setLabel],
      ['天赋', `${tp} / 70 点`],
      ['仆从', min ? min.name : '—'],
      ['传奇', state.legendaries.length ? state.legendaries.map(id => (D.LEGENDARIES.find(l => l.id === id) || {}).name).filter(Boolean).join('、') : '—'],
      ['敌人', `${state.enemy.name} · ${fmt(state.enemy.hp)} 生命${state.enemy.elite ? ' · 精英' : ''}`]
    ];
    const box = $('#ovBuild'); box.innerHTML = '';
    rows.forEach(([k, v]) => {
      const d = el('div', 'field');
      d.innerHTML = `<label style="flex:0 0 48px">${k}</label><div style="flex:1;text-align:right;font-size:var(--fs-small);color:#cfc6b4;line-height:1.5">${v}</div>`;
      box.appendChild(d);
    });
    const note = el('div', 'note');
    note.style.marginTop = '10px';
    note.innerHTML = `周期内共 <b class="gold">${r.casts}</b> 次强力攻击，平均每 <b class="gold">${r.cycle.toFixed(2)}s</b> 一次；周期倍率按此折算。`;
    box.appendChild(note);
  }

  /* ------------------------------------------------------------ rotation */
  function renderRotation() {
    const r = state._result || E.simulate(cfg(), { duration: state.duration });
    if (!r || !r.breakdown) return;
    const wd = Math.max(1, (r.agg && r.agg.weaponDamage) || 1);
    const rows = Object.entries(r.breakdown).filter(([k, v]) => v.dmg > 0).sort((a, b) => b[1].dmg - a[1].dmg);
    const total = rows.reduce((a, b) => a + b[1].dmg, 0) || 1;
    let html = `<table><thead><tr><th>技能</th><th class="r">施放</th><th class="r">命中</th><th class="r">单跳期望</th><th class="r">总伤害</th><th class="r">占比</th></tr></thead><tbody>`;
    rows.forEach(([id, v]) => {
      const ab = AB(id);
      const per = v.hits ? v.dmg / v.hits : v.dmg;
      const perPct = per / wd;
      html += `<tr><td>${abName(id)}${ab ? `<span class="tag ${ab.type === 'basic' ? 'b' : ab.type === 'strong' ? 's' : 'sp'}">${ab.type === 'basic' ? '基础' : ab.type === 'strong' ? '强力' : '特殊'}</span>` : ''}</td>
        <td class="r num">${v.casts}</td><td class="r num">${v.hits}</td>
        <td class="r num gold">×${perPct.toFixed(1)}</td>
        <td class="r num">${fmt(v.dmg)}</td><td class="r num muted">${((v.dmg / total) * 100).toFixed(1)}%</td></tr>`;
    });
    html += '</tbody></table>';
    const rt = $('#rotTable');
    if (rt) rt.innerHTML = html;

    drawCastTimeline(r);
    drawMana(r);
    // 技能轴页固定展示周期期望乘区，不受伤害计算页口径切换影响（单一验算入口在伤害计算页）
    renderZones(r, { mode: 'cycle' });
  }

  /* ------------------------------------------------------------ 乘区验算 */
  function renderZones(r, opt) {
    opt = opt || {};
    const box = $(opt.box || '#zoneTable');
    if (!box) return;
    const single = opt.mode ? opt.mode === 'single' : state.scopeMode === 'single';
    let z = opt.zones || (r && r.zones);
    if (single && !opt.zones) {
      try {
        const rr = E.simulate(cfg(), { duration: 1, lite: true, singleHit: true });
        z = rr.zones;
      } catch (e) { showError('单跳试算失败', e); }
    }
    if (!z || !z.zones || !z.zones.length) {
      box.innerHTML = '<div class="note">当前技能没有直接伤害倍率（纯 buff / 召唤类）。换一个带倍率的技能再看。</div>';
      return;
    }
    let acc = z.zones[0].value;
    let html = '<div class="ztable">';
    z.zones.forEach((x, i) => {
      if (x.id !== 'base') acc *= x.mult;
      html += `<div class="zrow${x.id === 'taken' ? ' hi' : ''}">
        <span class="zn">${x.name}<em>${x.note}</em></span>
        <span class="zx num">${x.id === 'base' ? '×1' : '×' + x.mult.toFixed(3)}</span>
        <span class="zv num">${fmt2(acc)}</span></div>`;
    });
    html += `<div class="zrow sum"><span class="zn">${single ? '单跳（已确认状态）' : '每跳期望（按覆盖率）'}（×${z.hits} 段）</span><span class="zx num">—</span><span class="zv num gold">${fmt2(z.total)}</span></div>`;
    html += '</div>';
    box.innerHTML = html;

    const diff = Math.abs(acc * z.hits - z.total) / Math.max(1, z.total);
    const hint = $(opt.hint || '#zoneHint');
    if (hint) hint.textContent = `${single ? '单跳' : '周期'} ${fmt2(z.total)} · 连乘误差 ${(diff * 100).toFixed(4)}%`;

    const note = $(opt.note || '#zoneNote');
    if (note) note.innerHTML = single
      ? `<div style="margin-bottom:6px;color:#D6E7B4">单跳口径</div>
         <div class="dim" style="font-size:var(--fs-caption);line-height:1.7">
           假设这一发命中时：目标带易伤、处于健康/受伤段、被减速与定身、且在远处，全部条件按 <b>100%</b> 计。
           这是<b>上限参照</b>，不是平均。实战请按目标此刻的真实状态取 0 或 1。
         </div>`
      : `<div style="margin-bottom:6px">周期期望口径（来源：wikily 逐步表）</div>
         <div class="dim" style="font-size:var(--fs-caption);line-height:1.7">
           基础 → 技能倍率 → 主属性 → <b>元素+全伤（加算）</b> → 暴击期望 → 条件伤 → 类型伤 → 技能专属 → 目标受伤 → 减伤。
           <br>条件伤按「对敌模型」里的时间占比折算，所以同一套装备换个场景，数字会变。
           <br>易伤是目标<b>受到伤害</b>通道的固定 30%，与「对易伤目标 +X%」的条件伤不是同一件事。
           <br>静电只加闪电，每层 10%、层内线性加算（真源 AmplificationPercent=0.10），上限 ${(D.MECHANICS.status.electrostatic || {}).max || 10} 层；静电 × 易伤相乘（已定论）。
         </div>`;
  }

  function drawMana(r) {
    const cv = $('#manaChart');
    if (!cv) return;
    const hint = $('#manaHint');
    if (hint) {
      const per = r.casts ? (r.manaSpent / r.casts) : 0;
      hint.textContent = `0 – ${Math.round(r.duration)} 秒 · 每发强攻耗蓝 ${per.toFixed(1)} · 收支 ${Math.round(r.manaGained)} / ${Math.round(r.manaSpent)}`;
    }
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth || 900, h = 150;
    cv.width = w * dpr; cv.height = h * dpr; cv.style.height = h + 'px';
    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr); ctx.clearRect(0, 0, w, h);
    const vals = r.manaTimeline || [];
    if (!vals.length) return;
    const max = Math.max(...vals, r.agg.manaMax, 1);
    const padL = 44, padR = 10, padT = 10, padB = 18;
    const iw = w - padL - padR, ih = h - padT - padB;
    ctx.strokeStyle = 'rgba(200,225,225,.10)';
    for (let i = 0; i <= 2; i++) {
      const y = padT + ih * i / 2;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
      ctx.fillStyle = '#5B6E6D'; ctx.font = '9px sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(Math.round(max * (1 - i / 2)), padL - 6, y + 3);
    }
    ctx.beginPath();
    vals.forEach((v, i) => {
      const x = padL + (i / Math.max(1, vals.length - 1)) * iw;
      const y = padT + ih - (v / max) * ih;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#5FE3F5'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.lineTo(padL + iw, padT + ih); ctx.lineTo(padL, padT + ih); ctx.closePath();
    ctx.fillStyle = 'rgba(95,227,245,.12)'; ctx.fill();
    ctx.fillStyle = '#5B6E6D'; ctx.font = '9px sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('0s', padL, h - 5);
    ctx.textAlign = 'right'; ctx.fillText(vals.length + 's', w - padR, h - 5);
  }

  function drawCastTimeline(r) {
    const cv = $('#castChart');
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth || 900, h = 190;
    cv.width = w * dpr; cv.height = h * dpr; cv.style.height = h + 'px';
    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr); ctx.clearRect(0, 0, w, h);
    const events = (r.events || []).filter(e => e.t <= 30);
    if (!events.length) return;
    const ids = Array.from(new Set(events.map(e => e.id)));
    const padL = 96, padR = 12, top = 14, rowH = Math.min(34, (h - 40) / Math.max(1, ids.length));
    const span = Math.min(30, r.duration);
    const x = t => padL + (t / span) * (w - padL - padR);
    // axis
    ctx.strokeStyle = 'rgba(200,225,225,.14)';
    for (let s2 = 0; s2 <= span; s2 += 5) {
      ctx.beginPath(); ctx.moveTo(x(s2), top - 4); ctx.lineTo(x(s2), top + rowH * ids.length); ctx.stroke();
      ctx.fillStyle = '#5B6E6D'; ctx.font = '9px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(s2 + 's', x(s2), top + rowH * ids.length + 12);
    }
    ids.forEach((id, i) => {
      const y = top + i * rowH;
      const ab = AB(id);
      const col = elColor(ab ? ab.ele : 'physical');
      ctx.fillStyle = '#8FA3A1'; ctx.font = '10px sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(abName(id).slice(0, 9), padL - 10, y + 11);
      ctx.strokeStyle = 'rgba(255,255,255,.05)';
      ctx.beginPath(); ctx.moveTo(padL, y + 6); ctx.lineTo(w - padR, y + 6); ctx.stroke();
      events.filter(e => e.id === id).forEach(e => {
        // P2 引导逐跳：channelTick 画成极细的浅色点，能看出一次施法后按 interval 展开的每一跳
        const isTick = e.kind === 'channelTick';
        ctx.fillStyle = isTick ? col + '55' : e.kind === 'strong' ? col : e.kind === 'basic' ? col + '77' : col + 'cc';
        const bw = isTick ? 1 : e.kind === 'strong' ? 3 : e.kind === 'basic' ? 1.5 : 2;
        ctx.fillRect(x(e.t) - bw / 2, y + (isTick ? 9 : 2), bw, isTick ? 5 : 9);
      });
    });
    ctx.textAlign = 'left'; ctx.fillStyle = '#5B6E6D'; ctx.font = '9px sans-serif';
    ctx.fillText('前 30 秒施放节奏 · 粗线＝强力攻击，中线＝特殊技能，细线＝基础攻击，底部浅点＝引导逐跳', padL, h - 4);
  }

  /* ------------------------------------------------------------ gear */
  /* 12 格：武器/头盔/肩甲/胸甲/手套/腰带/护腿/靴子/项链/戒指×2/披风
     护腿·肩甲·披风 为黑雾基底，可在工坊重铸任意词条（引擎 FLEX_SLOTS） */
  const SLOTS = [
    ['weapon', '武器'], ['helm', '头盔'], ['shoulder', '肩甲'], ['chest', '胸甲'],
    ['gloves', '手套'], ['belt', '腰带'], ['pants', '护腿'], ['boots', '靴子'],
    ['neck', '项链'], ['ring', '戒指 ①'], ['ring', '戒指 ②'], ['back', '披风']
  ];

  /* 宝石镶嵌面板（真源 GemData）：按数字槽位渲染孔位选择器 + 贡献汇总 */
  /* 宝石按部位编辑：装备栏「宝石」页签与这里共用同一份 state.gems */
  const GEM_SLOT_LABEL = { weapon: '元素伤', armor: '主属性 / 防御', accessory: '元素减伤（不进 DPS）' };

  function renderGemPane() {
    const box = $('#eqp-gem');
    if (!box || !D.GEMS) return;
    if (!hasGearBuild()) {
      box.innerHTML = '<div class="note" style="line-height:1.8">先在上方生成 12 件装备，再按部位镶宝石。</div>';
      return;
    }
    const G = D.GEMS;
    const def = eqDef(state._equipSlot || 'weapon');
    const slot = def.slot;
    const cap = G.SLOT_CAP[slot] || 0;
    if (!cap) {
      box.innerHTML = `<div class="note" style="line-height:1.8">${legEsc(legSlotName(def))}没有宝石孔。<br>有孔部位：武器 3 · 头盔 1 · 胸甲 2 · 护腿 2 · 戒指 1 · 项链 1。</div>`;
      return;
    }
    const type = G.SLOT_TYPE[slot];
    const arr = Array.isArray((state.gems || {})[slot]) ? state.gems[slot] : [];
    const famKeys = Object.keys(G.FAMILIES);
    let html = `<div class="eqd-sec">
      <div class="eqd-sec-h"><span>${legEsc(legSlotName(def))} · ${cap} 孔</span><em>${GEM_SLOT_LABEL[type] || ''}</em></div>`;
    if (slot === 7) html += '<div class="note" style="font-size:var(--fs-caption);margin-bottom:8px">两枚戒指共用这 1 个孔（游戏内按部位计）。</div>';
    for (let i = 0; i < cap; i++) {
      const g = arr[i] || null;
      const famSel = famKeys.map(fk => `<option value="${fk}"${g && g.fam === fk ? ' selected' : ''}>${G.FAMILIES[fk].name}</option>`).join('');
      const lvSel = G.GRADES.map((gr, gi) => `<option value="${gi + 1}"${g && g.lv === (gi + 1) ? ' selected' : ''}>${gr.lv} · ${gr.prefix}${gr.shape}</option>`).join('');
      html += `<div class="eq-gem">
        <span class="eg-i">孔 ${i + 1}</span>
        <select class="gem-fam" data-slot="${slot}" data-idx="${i}">${g ? '' : '<option value="">— 空 —</option>'}${famSel}</select>
        <select class="gem-lv" data-slot="${slot}" data-idx="${i}">${g ? lvSel : '<option value="">—</option>'}</select>
        <button type="button" class="gem-clr" data-slot="${slot}" data-idx="${i}" title="取下这颗" aria-label="取下第 ${i + 1} 孔宝石">×</button>
      </div>`;
    }
    html += '</div><div class="note" style="font-size:var(--fs-caption);line-height:1.7">改完即时重算；全套汇总与「一键最优镶嵌」在「批量与换算」。</div>';
    box.innerHTML = html;
  }

  function setGem(slot, idx, fam, lv, clear) {
    const G = D.GEMS;
    const cap = G.SLOT_CAP[slot] || 0;
    const arr = Array.isArray(state.gems[slot]) ? state.gems[slot].slice() : [];
    if (clear || !fam) { arr[idx] = null; }
    else {
      const cur = arr[idx] || { fam, lv: 7 };
      arr[idx] = { fam, lv: isFinite(lv) && lv >= 1 ? lv : (cur.lv || 7) };
    }
    // 压缩前导空洞但保留位置（孔位有序）
    while (arr.length > cap) arr.pop();
    state.gems[slot] = arr;
    state._cache = {}; state._gearKey = null;
    // recomputeAll 在装备页会经 renderGear → renderGemPane 重绘，这里不重复渲染
    recomputeAll();
    if (!onPage('gear')) { safeRun('宝石面板', renderGemPane); }
  }

  function renderGemSummary() {
    const G = D.GEMS, host = $('#gemSummary');
    if (!host || !G) return;
    const agg = (state._result && state._result.agg) || {};
    const eleParts = [], statParts = [], drParts = [];
    const gemDR = agg.gemDR || {};
    for (const slot in (state.gems || {})) {
      const type = G.SLOT_TYPE[slot];
      (state.gems[slot] || []).forEach(g => {
        if (!g) return;
        const f = G.FAMILIES[g.fam]; if (!f) return;
        if (type === 'weapon') {
          const pct = G.GRADES[g.lv - 1].weapon * 100;
          eleParts.push(`${f.name} ${pct}%`);
        } else if (type === 'armor') {
          const a = f.armor, v = a.values[g.lv - 1];
          statParts.push(`${G.name(g.fam, g.lv)} → ${a.name} ${v > 1 ? v : (v * 100).toFixed(0) + '%'}`);
        }
      });
    }
    for (const k in gemDR) if (gemDR[k]) drParts.push(`${k.replace('DR','')}减伤 ${gemDR[k].toFixed(0)}%`);
    host.innerHTML = `<div class="note" style="line-height:1.9">
      <div><b class="gold">元素伤（进 DPS）</b>：${eleParts.length ? eleParts.join(' + ') : '<span class="dim">未镶嵌武器宝石</span>'}</div>
      <div><b class="gold">护甲槽（进属性）</b>：${statParts.length ? statParts.join(' · ') : '<span class="dim">未镶嵌护甲宝石</span>'}</div>
      <div><b>减伤（生存向，不进 DPS）</b>：${drParts.length ? drParts.join(' · ') : '<span class="dim">—</span>'}</div>
    </div>`;
  }

  /* 一键最优镶嵌：调用引擎逐孔试算 DPS，选家族+品级；结果写入 state 并刷新。
     饰品槽减伤不进 DPS，求解器保持其为空，用户可手动补。 */
  function bindGemSolve() {
    const btn = $('#gemSolve');
    if (!btn || typeof E.solveGems !== 'function') return;
    btn.onclick = () => {
      const hint = $('#gemSolveHint');
      if (hint) hint.textContent = '试算中…';
      // 让浏览器先绘制 hint，再做同步求解（约 0.2–0.5 秒）
      setTimeout(() => {
        try {
          const res = E.solveGems(cfg(), { maxGrade: 7, duration: 20, slots: [1, 3, 4, 7, 8] });
          // 只写有 DPS 增益的槽；清理旧宝石后写入最优
          state.gems = {};
          for (const s in res.gems) if (res.gems[s] && res.gems[s].some(Boolean)) state.gems[s] = res.gems[s];
          state._cache = {}; state._gearKey = null;
          recomputeAll();
          if (hint) hint.innerHTML = `已优化 <b class="gold">${fmtPct(res.pct, 1)}</b>（${Math.round(res.baseDps).toLocaleString()} → ${Math.round(res.bestDps).toLocaleString()}）`;
        } catch (e) {
          if (hint) hint.textContent = '求解失败';
          showError('宝石求解', e);
        }
      }, 30);
    };
  }

  /* ------------------------------------------------------------ 装备页：装备栏 + 单件详情 + 词条库 */
  const EQ_DEFS = ((window.AffixMath && window.AffixMath.SLOT_ORDER_FULL) || [
    { key: 'weapon', slot: 1, name: '武器' }, { key: 'helm', slot: 2, name: '头盔' },
    { key: 'shoulder', slot: 10, name: '肩甲' }, { key: 'chest', slot: 3, name: '胸甲' },
    { key: 'gloves', slot: 9, name: '手套' }, { key: 'belt', slot: 6, name: '腰带' },
    { key: 'pants', slot: 4, name: '护腿' }, { key: 'boots', slot: 5, name: '靴子' },
    { key: 'neck', slot: 8, name: '项链' }, { key: 'ring1', slot: 7, name: '戒指 ①' },
    { key: 'ring2', slot: 7, name: '戒指 ②' }, { key: 'back', slot: 11, name: '披风' }
  ]).map(d => Object.assign({}, d));
  const RARITY_MODEL = (window.AffixMath && window.AffixMath.RARITY_MODEL) || {};
  const eqDef = key => EQ_DEFS.find(d => d.key === key) || EQ_DEFS[0];
  const eqRarityLabel = r => (RARITY_MODEL[r] && RARITY_MODEL[r].name) || r || '传奇';
  const eqAffixName = st => (window.AffixMath && window.AffixMath.STAT_NAMES[st]) || ('词条 ' + st);
  const eqIsPct = st => !!(window.AffixMath && window.AffixMath.PERCENT_STATS && window.AffixMath.PERCENT_STATS.has(+st));

  const ELE_LABEL = { physical: '物理', fire: '火焰', cold: '冰霜', lightning: '闪电', poison: '毒素', arcane: '奥术' };
  const TYPE_LABEL = { basic: '普攻', strong: '强力', special: '特殊' };

  /* 旧存档没 gearBuild 时不静默改造：面板总值含装备，直接叠加会双计 */
  function hasGearBuild() {
    return !!(state.gearBuild && Array.isArray(state.gearBuild.slots) && state.gearBuild.slots.length);
  }
  function eqBuild() {
    if (!hasGearBuild()) return state.gearBuild || { ilvl: 700, rarity: 'legendary', slots: [] };
    // 旧数据可能没有 key，或因两枚戒指同为 slot 7 撞 key：按部位顺序补唯一 key
    const used = {};
    state.gearBuild.slots.forEach((s, i) => {
      if (!s.key || used[s.key]) {
        const cand = EQ_DEFS.filter(d => d.slot === s.slot && !used[d.key]);
        s.key = (cand[0] || EQ_DEFS[i] || {}).key || ('slot' + s.slot + '_' + i);
      }
      used[s.key] = 1;
    });
    return state.gearBuild;
  }
  const eqItem = key => eqBuild().slots.find(s => s.key === key) || null;

  function eqMakeItem(key, rarity, ilvl, roll) {
    const def = eqDef(key);
    const b = eqBuild();
    const rar = rarity || b.rarity || 'legendary';
    const lv = ilvl || b.ilvl || 700;
    const rl = (rar === 'ancient' || rar === 'blackMist') ? 1.15 : (roll == null ? (b.roll || 1) : roll);
    const prev = eqItem(key);
    // 裸件（不带默认传奇身份）：重掷/换稀有度只该重算数值，不能把用户换过的传奇重置回默认
    const built = defaultGearBuild(state.classKey, false);
    let base = built && (built.slots || []).find(s => s.key === key);
    if (!base || rar !== 'legendary') {
      try {
        const fresh = window.AffixMath.buildFullGear(lv, rar, state.classKey, state.element, state.primaryType, rl).gearBuild;
        base = fresh.slots.find(s => s.key === key) || base;
      } catch (e) { console.warn('[换稀有度] affix.js 缺席，退回默认件', e); }
    }
    const item = Object.assign({ key, slot: def.slot, rarity: rar, ilvl: lv, roll: rl, main: [], secondary: [] }, base || {});
    item.key = key; item.slot = def.slot; item.rarity = rar; item.ilvl = lv; item.roll = rl;
    // 换稀有度 / 重掷都作用于「已穿的这一件」，不应顺手把它卸下
    item.none = false;
    // 身份跟着一件装备走：传奇/远古/黑雾之间切换保留原传奇；神圣与披风没有传奇身份
    const keepLeg = (def.key !== 'back' && rar !== 'divine' && rar !== 'ancientDivine') ? (prev && prev.leg) : '';
    item.leg = keepLeg || '';
    // 主词条是这件装备自带的属性：重掷词缀/换稀有度只该重算随机词缀，不该把用户填的伤害/速度/护甲清掉
    if (prev && prev.base && Object.keys(prev.base).length) item.base = Object.assign({}, prev.base);
    return item;
  }

  /* 穿上 / 卸下：卸下不是一个显示状态，而是真的退出计算（数值、传奇特效、宝石全部不生效） */
  function eqWear(key, on) {
    const b = eqBuild();
    let item = eqItem(key);
    if (!item) {
      if (!on) return;
      item = eqMakeItem(key, b.rarity || 'legendary');
      eqReplaceItem(key, item);
    }
    item.none = !on;
    eqReplaceItem(key, item);
    renderEquipBoard(); renderEquipDetail();
    safeRun('宝石汇总', renderGemSummary);
    recomputeAll();
    toast(on ? '已穿上' + eqDef(key).name : '已卸下' + eqDef(key).name + '，该部位数值与特效不再计入');
  }

  function eqReplaceItem(key, item) {
    const b = eqBuild();
    const i = b.slots.findIndex(s => s.key === key);
    if (i >= 0) b.slots[i] = item; else b.slots.push(item);
    eqSyncLegs();   // 传奇身份随装备一起换，state.legendaries 立刻跟上
    state._cache = {}; state._gearKey = null; state._affixCache = null; state._eqContrib = null; state._eqGain = null;
  }

  function eqValue(stat, item) {
    if (!window.AffixMath) return 0;
    const rar = item.rarity || eqBuild().rarity || 'legendary';
    const eff = (rar === 'ancient' || rar === 'blackMist') ? 'legendary' : rar;
    const lv = item.ilvl || eqBuild().ilvl || 700;
    return window.AffixMath.affixValue(lv, eff, stat, item.roll == null ? 1 : item.roll);
  }

  function eqValueText(stat, item) {
    const v = eqValue(stat, item);
    if (eqIsPct(stat)) return (Math.abs(v % 1) < 0.05 ? v.toFixed(0) : v.toFixed(1)) + '%';
    if (v >= 100) return String(Math.round(v));
    return v >= 10 ? String(Math.round(v)) : v.toFixed(1);
  }

  /* 部位词条池：主池按职业掩码过滤，副池不过滤（与反编译 gu.dxf 一致） */
  function eqPools(def) {
    const pool = (window.AffixMath && window.AffixMath.SLOT_POOLS[def.slot]) || [];
    const cbit = { warrior: 1, sorcerer: 2, hunter: 4, monk: 8 }[state.classKey] || 1;
    const excl = (window.AffixMath && window.AffixMath.CLASS_EXCLUDE) || {};
    return {
      main: (pool || []).filter(st => !(excl[st] && (excl[st] & cbit))),
      sub: (pool && pool.secondary) || []
    };
  }

  /* 装备合计：面板（角色页）+ 这 12 件 = 游戏内总面板，让用户能对账 */
  function eqTotals() {
    const b = eqBuild();
    const t = { main: 0, cc: 0, cd: 0, as: 0, all: 0, hp: 0, armor: 0, ele: {}, type: {}, vs: {}, weapon: 0 };
    try {
      const g = window.AffixMath.buildGear({ gearBuild: b, gear: basePanel(), classKey: state.classKey, element: state.element, primaryType: state.primaryType });
      t.main = g.main; t.cc = g.cc; t.cd = g.cd; t.as = g.as; t.all = g.all;
      t.ele = Object.assign({}, g.eleBonus); t.type = Object.assign({}, g.typeBonus); t.vs = Object.assign({}, g.vsBonus);
      t.weapon = g.dps;
      t.hp = g.other['最大生命'] || 0;
      t.armor = g.other['护甲'] || 0;
    } catch (e) { showError('装备合计', e); }   // 失败时下面会显示一排 0，不说一声就是静默错
    return t;
  }

  /* 试算缓存的指纹：这一件 + 整套构筑（天赋/符文/传奇都会改变边际） */
  function eqBuildStamp(key) {
    return key + '|' + state.classKey + state.element + state.primaryType
      + '|' + JSON.stringify(state.gearBuild) + '|' + JSON.stringify(state.talents)
      + '|' + JSON.stringify(state.runeSlots) + '|' + state.legendaries.join(',');
  }

  /* 这一件值多少：把这件词条拿掉后重算秒伤，给出真实边际（缓存到装备内容变化为止） */
  function eqContribution(key) {
    if (!hasGearBuild() || !E || typeof E.simulate !== 'function') return null;
    const item = eqItem(key);
    if (!item || item.none) return null;
    const stamp = eqBuildStamp(key);
    if (state._eqContrib && state._eqContrib.stamp === stamp) return state._eqContrib.pct;
    try {
      const full = cfg();
      if (!full.gearBuild) return null;
      const a = E.simulate(full, { duration: 20, lite: true }).dps;
      const cut = JSON.parse(JSON.stringify(full));
      cut.gearBuild.slots = (cut.gearBuild.slots || []).map(s => s.key === key ? Object.assign({}, s, { main: [], secondary: [] }) : s);
      const d = E.simulate(cut, { duration: 20, lite: true }).dps;
      const pct = (a > 0 && d > 0) ? (a / d - 1) * 100 : 0;
      state._eqContrib = { stamp, pct };
      state._eqContribErr = false;
      return pct;
    } catch (e) {
      // 每次渲染都会走到这里，toast 会刷屏；改成把失败写进单件提示里（见 renderEquipDetail）
      state._eqContribErr = true;
      console.warn('[单件贡献] 试算失败，本件收益显示为「试算失败」', e);
      return null;
    }
  }

  /* 词条库分组：按乘区排，避免 40+ 项一锅原生下拉 */
  const STAT_CATS = [
    { id: 'core', name: '主属性', stats: [0, 1, 2] },
    { id: 'crit', name: '暴击与攻速', stats: [4, 5, 6] },
    { id: 'dmg', name: '直接增伤', stats: [3, 65, 20] },
    { id: 'ele', name: '元素伤害', stats: [23, 24, 25, 26, 27, 28] },
    { id: 'type', name: '技能类型', stats: [33, 34, 61, 62] },
    { id: 'vs', name: '条件增伤', stats: [32, 40, 29, 30, 31, 43, 45, 46, 58, 63] },
    { id: 'def', name: '防御与减伤', stats: [7, 42, 8, 44, 9, 60, 51, 52, 53, 54, 49, 55, 22, 13, 57] },
    { id: 'res', name: '回复与资源', stats: [11, 12, 36, 35, 14, 37] },
    { id: 'util', name: '掉落与功能', stats: [15, 16, 17, 41, 39, 38] }
  ];
  const statCatOf = st => (STAT_CATS.find(c => c.stats.indexOf(+st) >= 0) || { id: 'other', name: '其他' });

  function renderEquipBoard() {
    const board = $('#equipBoard');
    if (!board) return;
    if (!hasGearBuild()) {
      board.innerHTML = `<div class="gear-init" style="grid-column:1/-1">
        <b>当前存档用的是旧版汇总面板，还没有逐件装备。</b>
        <p>生成 12 件传奇后，每件词条都会真正参与计算；角色页面板会重置为「基础面板」（暴击 5%、暴伤 150%），
        因为你原来填的是含装备的总值，继续叠加会重复计算。</p>
        <button type="button" class="btn gold" id="eqInit">按当前职业生成 12 件传奇</button>
      </div>`;
      txt('#eqTotals', '');
      txt('#equipBoardHint', '生成后可按件改稀有度与词条');
      return;
    }
    const b = eqBuild();
    if (!EQ_DEFS.some(d => d.key === state._equipSlot)) state._equipSlot = 'weapon';
    const sel = state._equipSlot;
    const issues = gearIssueIndex();
    const c = D.CLASSES[state.classKey] || {};
    let html = EQ_DEFS.map(def => {
      const item = eqItem(def.key) || { slot: def.slot, rarity: b.rarity || 'legendary', main: [], secondary: [] };
      const rar = item.rarity || b.rarity || 'legendary';
      const wornOn = !item.none;
      const legItem = wornOn && item.leg ? legById(item.leg) : null;
      const fixed = (wornOn && item.divineId && window.AffixMath && window.AffixMath.DIVINE_FIXED[item.divineId])
        ? window.AffixMath.DIVINE_FIXED[item.divineId].name : '';
      const name = wornOn
        ? (legItem ? legItem.name : (fixed || item.type || (def.key === 'back' ? '纯外观' : eqRarityLabel(rar) + ' · ' + def.name)))
        : '未装备';
      const main = wornOn ? (item.main || []) : [], sub = wornOn ? (item.secondary || []) : [];
      let affix = '';
      if (!wornOn) {
        affix = '<i class="more">点击穿上</i>';
      } else if (def.key === 'back') {
        affix = '<i class="more">纯外观 · 无属性</i>';
      } else if (!main.length && !sub.length) {
        affix = `<i class="more">${RARITY_MODEL[rar] && RARITY_MODEL[rar].fixed ? '固定词条表（数值见详情）' : '未选词条'}</i>`;
      } else {
        affix = main.map(st => `<i>${legEsc(eqAffixName(st))}<b>${plusVal(eqValueText(st, item))}</b></i>`).join('')
          + sub.map(st => `<i class="sub">${legEsc(eqAffixName(st))}<b>${plusVal(eqValueText(st, item))}</b></i>`).join('');
      }
      return `<button type="button" class="eq-slot${sel === def.key ? ' on' : ''}${wornOn ? '' : ' off'}" data-eq-key="${def.key}" data-rar="${wornOn ? rar : ''}">
        <span class="es-top"><span class="es-slot">${legEsc(def.name)}</span><span class="es-il">${!wornOn ? '—' : (def.key === 'back' ? '—' : (item.ilvl || b.ilvl || 700))}</span></span>
        <span class="es-name">${legEsc(name)}</span>
        ${issues[def.key] ? `<span class="es-issue" data-issue="${legEsc(issues[def.key].code)}" title="${legEsc(GEAR_ISSUE_WHY + GEAR_ISSUE_FIX)}">传奇被动未生效</span>` : ''}
        <span class="es-aff">${affix}</span>
        ${legItem ? '<span class="es-badge">传奇</span>' : ''}
      </button>`;
    }).join('');

    const wornCount = EQ_DEFS.filter(d => { const it = eqItem(d.key); return it && !it.none; }).length;
    const avgIl = wornCount ? Math.round(EQ_DEFS.reduce((a, d) => {
      const it = eqItem(d.key);
      if (!it || it.none) return a;
      return a + (it.ilvl || b.ilvl || 700);
    }, 0) / wornCount) : 0;
    html += `<div class="eq-figure">${crestSVG(c.crest)}<span class="fg-cls">${legEsc(c.name || '')}</span>
      <span class="fg-meta">已装备 ${wornCount} / ${EQ_DEFS.length}<br>装分均值 ${avgIl}</span></div>`;
    board.innerHTML = html;
    txt('#equipBoardHint', '点部位改这一件 · 卸下即不参与计算');
    txt('#phWorn', wornCount + ' / ' + EQ_DEFS.length);

    const t = eqTotals();
    const tx = $('#eqTotals');
    if (tx) {
      const rows = [
        ['主属性', '+' + Math.round(Number(t.main) || 0)],
        ['暴击率', (Number(t.cc) || 0).toFixed(1) + '%'],
        ['暴击伤害', Math.round(Number(t.cd) || 0) + '%'],
        ['攻速', (Number(t.as) || 0).toFixed(1) + '%'],
        ['全伤', Math.round(Number(t.all) || 0) + '%'],
        [(ELE_LABEL[state.element] || '元素') + '伤', fmtPct(Math.round(Number(t.ele[state.element]) || 0), 0)],
        [(TYPE_LABEL[state.primaryType] || '类型') + '伤', fmtPct(Math.round(Number(t.type[state.primaryType]) || 0), 0)],
        ['生命', '+' + Math.round(Number(t.hp) || 0)],
        ['护甲', '+' + Math.round(Number(t.armor) || 0)]
      ];
      tx.innerHTML = rows.map(([k, v]) => `<span>${k}<b>${v}</b></span>`).join('')
        + `<span class="dim" style="margin-left:auto">角色页面板 + 已穿 ${wornCount} 件 = 游戏内面板</span>`;
    }
  }

  function renderEquipDetail() {
    const key = state._equipSlot || 'weapon';
    const def = eqDef(key);
    const b = eqBuild();
    const item0 = eqItem(key);
    const wornOff = !!(item0 && item0.none);
    const worn = (() => { const it = item0; const L = it && it.leg && !wornOff ? legById(it.leg) : null; return L ? [L] : []; })();
    txt('#eqDetailTitle', def.key === 'back' ? '披风（纯外观）' : def.name + (wornOff ? ' · 未装备' : (worn.length ? ' · ' + worn.map(L => L.name).join(' / ') : '')));
    const rar = (item0 || {}).rarity || b.rarity || 'legendary';
    const model = RARITY_MODEL[rar] || {};
    let hint = wornOff ? '卸下状态：这件不给数值、不给特效、宝石也不生效'
      : eqRarityLabel(rar) + ' · '
        + (model.fixed ? '固定词条表' : (model.main != null ? (model.main + (model.secondary || 0)) + ' 条随机词缀' : '词条数待真源'));
    const contrib = eqContribution(key);
    if (contrib != null) hint += ' · 这一件 ' + fmtPct(contrib, 1) + ' 秒伤';
    else if (state._eqContribErr) hint += ' · 本件收益试算失败';
    txt('#eqDetailHint', hint);
    /* A5：有传奇身份但缺词条 ⇒ 这件传奇的被动不生效。
       放在页头（不是某个子页签里），切到「换传奇 / 宝石」页签时提示也还在；
       颜色只用 warn token，不用错误红——这是可修的提示，不是坏档。 */
    const issueBox = $('#eqDetailIssue');
    if (issueBox) {
      const issue = gearIssueIndex()[key] || null;
      const issueLeg = issue ? legById(issue.leg) : null;
      issueBox.classList.toggle('on', !!issue);
      issueBox.innerHTML = issue
        ? '<b>' + legEsc((issueLeg && issueLeg.name) || '这件传奇') + '的被动暂时不生效</b><br>'
          + GEAR_ISSUE_WHY + '<br>' + GEAR_ISSUE_FIX
        : '';
    }
    setEqPane(state._eqPane || 'affix');
    if (wornOff) {
      const box = $('#eqp-affix');
      if (box) box.innerHTML = `<div class="note" style="line-height:1.9">
        <b class="gold">${legEsc(def.name)}当前未装备。</b><br>
        卸下不是隐藏：这件装备的词条数值、传奇特效、宝石全部退出计算，装备合计也随之减少。<br>
        <button type="button" class="btn gold" data-eqact="wear" style="margin-top:10px">穿上这件</button>
      </div>`;
      ['#eqp-legend', '#eqp-gem'].forEach(s => { const n = $(s); if (n) n.innerHTML = ''; });
      return;
    }
    safeRun('词条编辑', renderAffixPane);
    safeRun('传奇特效', renderLegendPane);
    safeRun('宝石', renderGemPane);
  }

  function renderAffixPane() {
    const box = $('#eqp-affix');
    if (!box) return;
    if (!hasGearBuild()) {
      box.innerHTML = '<div class="note" style="line-height:1.8">当前存档还没有逐件装备。先在上方生成 12 件，之后每件的词条都会真正参与计算。</div>';
      return;
    }
    const key = state._equipSlot || 'weapon';
    const def = eqDef(key);
    const b = eqBuild();
    const item = eqItem(key) || eqMakeItem(key, b.rarity || 'legendary');
    if (item.none) {
      box.innerHTML = `<div class="note" style="line-height:1.9"><b class="gold">${legEsc(def.name)}未装备。</b><br>
        词条、传奇、宝石都不参与计算。<button type="button" class="btn gold" data-eqact="wear" style="margin-top:8px">穿上这件</button></div>`;
      return;
    }
    const rar = item.rarity || b.rarity || 'legendary';
    const model = RARITY_MODEL[rar] || {};
    const AF = window.AffixMath;
    const baseSlot = legSlotName(def);
    const divinePool = Object.keys((AF && AF.DIVINE_FIXED) || {}).filter(id => AF.DIVINE_FIXED[id].slot === baseSlot);
    const worn = (() => { const L = item.leg ? legById(item.leg) : null; return L ? [L] : []; })();
    const fixed = (item.divineId && AF && AF.DIVINE_FIXED[item.divineId]) ? AF.DIVINE_FIXED[item.divineId].name : '';
    const name = worn[0] ? worn[0].name : (fixed || item.type || (def.key === 'back' ? '披风 · 纯外观' : eqRarityLabel(rar) + ' · ' + def.name));

    const rarBtns = ['legendary', 'ancient', 'blackMist'].concat(divinePool.length ? ['divine', 'ancientDivine'] : [])
      .map(r => `<button type="button" data-eqrar="${r}"${r === rar ? ' class="on"' : ''}>${eqRarityLabel(r)}</button>`).join('');

    const affixRow = (kind, i, st, num) => {
      const label = '词缀 ' + (num != null ? num : i + 1);
      const sub = kind === 'sub' ? ' sub' : '';
      if (st == null) {
        return `<button type="button" class="eq-aff empty${sub}" data-pick="${kind}" data-i="${i}">
          <span class="ea-i">${label}</span><span class="ea-n">＋ 选一条词条</span><span class="ea-v">—</span><span class="ea-e">选</span></button>`;
      }
      return `<button type="button" class="eq-aff${sub}" data-pick="${kind}" data-i="${i}">
        <span class="ea-i">${label}</span><span class="ea-n">${legEsc(eqAffixName(st))}</span>
        <span class="ea-v">${plusVal(eqValueText(st, item))}</span><span class="ea-e">改</span></button>`;
    };

    /* 主词条（部位自带）：武器 伤害/速度（DPS 是派生值），防具 护甲。
       和下面那 4+1 条「随机词缀」不是一回事，也不共用「主/副」这个词。
       真源没有基准值 → 未填就是不参与，界面上标待实测，允许逐件手填。 */
    const baseSpec = (AF && AF.BASE_SLOTS && AF.BASE_SLOTS[def.slot]) || null;
    let baseHtml = '';
    if (baseSpec && def.key !== 'back' && model.fixed) {
      // 神圣固定表自带护甲（如神圣头盔 840 @ 850 装分），buildGear 对神圣件不读 base——
      // 这里绝不能摆一个能填数的输入框，否则就是"填了没人读"。
      baseHtml = `<div class="eqd-sec">
        <div class="eqd-sec-h"><span>主词条</span><em>固定表已含（见下方固定属性）</em></div>
        <div class="note" style="line-height:1.7">神圣装备的部位主词条走固定词条表，数值见下，无需也不可另填。</div>
      </div>`;
    } else if (baseSpec && def.key !== 'back') {
      const bb = item.base || {};
      const panel = state.gear || {};
      const panelSpd = Math.max(0.2, Number(panel.speed) || 1);
      const panelWd = panel.weaponDamage != null
        ? Number(panel.weaponDamage)
        : (Number(panel.dps) || 200) / panelSpd;
      if (def.slot === 1) {
        const dmg = bb.damage != null ? bb.damage : null;
        const spd = bb.speed != null ? bb.speed : null;
        const effD = dmg != null ? dmg : panelWd;
        const effS = spd != null ? spd : panelSpd;
        baseHtml = `<div class="eqd-sec">
          <div class="eqd-sec-h"><span>主词条（武器自带）</span><em>速度只改出手频率 · DPS 不进单跳</em></div>
          <div class="eqd-fields">
            <label>武器伤害<input type="number" data-eqbase="damage" min="0" max="100000" step="1" value="${dmg == null ? '' : dmg}" placeholder="继承面板 ${Math.round(panelWd)}"></label>
            <label>武器速度<input type="number" data-eqbase="speed" min="0.2" max="4" step="0.05" value="${spd == null ? '' : spd}" placeholder="继承面板 ${panelSpd.toFixed(2)}"></label>
          </div>
          <div class="eq-chips" style="margin-top:8px">
            <span class="eq-chip">DPS（派生 = 伤害×速度）<b>${Math.round(effD * effS)}</b></span>
            <span class="eq-chip">单跳只吃伤害<b>${Math.round(effD)}</b></span>
            ${(dmg != null || spd != null) ? '<button type="button" class="eq-chip" data-eqact="clearbase" style="cursor:pointer">改回继承面板</button>' : ''}
          </div>
        </div>`;
      } else {
        const armor = bb.armor != null ? bb.armor : null;
        baseHtml = `<div class="eqd-sec">
          <div class="eqd-sec-h"><span>主词条（防具自带）</span><em>护甲 · 真源无数值，未填不参与</em></div>
          <div class="eqd-fields">
            <label>护甲<input type="number" data-eqbase="armor" min="0" max="100000" step="10" value="${armor == null ? '' : armor}" placeholder="待实测（可留空）"></label>
            <label>&nbsp;<button type="button" class="btn ghost" data-eqact="fillbase" style="width:100%">按装分推算</button></label>
          </div>
          <div class="dhint" style="font-size:var(--fs-caption);margin-top:6px">推算 = 装分 × 1.0，锚点是神圣头盔 840 护甲 @ 850 装分。推算值同样可手改。</div>
        </div>`;
      }
    }

    let body;
    if (def.key === 'back') {
      body = '<div class="note" style="line-height:1.8">披风是纯外观部位：没有直属属性、没有词条池、也没有宝石孔，数值不进计算。</div>';
    } else if (model.fixed) {
      const stats = (item.divineId && AF && AF.DIVINE_FIXED[item.divineId]) ? AF.DIVINE_FIXED[item.divineId].stats : null;
      body = `
        <div class="eqd-sec"><div class="eqd-sec-h"><span>神圣装备</span><em>固定词条表，不能增删</em></div>
          <select id="eqDivine" class="eq-select">${divinePool.map(id => `<option value="${id}"${item.divineId === id ? ' selected' : ''}>${legEsc(AF.DIVINE_FIXED[id].name)}</option>`).join('')}</select>
        </div>
        <div class="eqd-sec"><div class="eqd-sec-h"><span>固定属性</span><em>真源原值</em></div>
          <div class="eq-chips">${stats ? Object.keys(stats).map(st => {
            const v = stats[st];
            return `<span class="eq-chip">${legEsc(eqAffixName(st))} <b>${v == null ? '待实测' : (eqIsPct(st) ? (+v).toFixed(1) + '%' : Math.round(v))}</b></span>`;
          }).join('') : '<span class="dim">该件只有属性名，数值待实测</span>'}</div>
        </div>`;
    } else if (model.supported === false) {
      body = '<div class="note" style="line-height:1.8">该稀有度的词条数量还没有可靠真源，<b>暂不参与计算</b>。<br>可精确计算的：传奇（4+1 条随机词缀）、远古传奇 / 黑雾（满掷）、神圣（固定表）。</div>';
    } else {
      const rows = [];
      for (let i = 0; i < (model.main || 0); i++) rows.push(affixRow('main', i, (item.main || [])[i], i + 1));
      for (let i = 0; i < (model.secondary || 0); i++) rows.push(affixRow('sub', i, (item.secondary || [])[i], (model.main || 0) + i + 1));
      body = `<div class="eqd-sec"><div class="eqd-sec-h"><span>随机词缀</span><em>点一条换词缀 · 数值随装分/掷骰联动</em></div>${rows.join('')}</div>`;
    }

    box.innerHTML = `
      <div class="eqd-sec">
        <div class="eqd-name">${legEsc(name)}</div>
        <div class="eqd-sub">${legEsc(def.name)} · ${eqRarityLabel(rar)}${model.note ? ' · ' + legEsc(model.note) : ''}</div>
      </div>
      <div class="eqd-sec"><div class="eqd-sec-h"><span>稀有度</span><em>普通 / 优秀 / 稀有 词条数待真源</em></div>
        <div class="eqrars">${rarBtns}</div></div>
      ${def.key === 'back' ? '' : `<div class="eqd-sec"><div class="eqd-sec-h"><span>基础</span></div>
        <div class="eqd-fields">
          <label>类型 / 基底<input type="text" id="eqItemName" maxlength="16" placeholder="如 双手斧（仅作标识）" value="${legEsc(item.type || '')}"></label>
          <label>装分<input type="number" id="eqIlvlItem" min="100" max="1200" step="10" value="${item.ilvl || b.ilvl || 700}"></label>
          <label>掷骰<select id="eqRollItem">
            <option value="1"${(item.roll || 1) === 1 ? ' selected' : ''}>中值</option>
            <option value="1.15"${(item.roll || 1) > 1 ? ' selected' : ''}>满掷</option></select></label>
        </div></div>`}
      ${baseHtml}
      ${body}
      <div class="eqd-foot">
        <button type="button" data-eqact="reroll">按当前稀有度重掷本件</button>
        <button type="button" data-eqact="clearaffix">清空词条</button>
        <button type="button" data-eqact="unwear" class="del">卸下这件</button>
        <button type="button" data-eqpgo="legend">传奇特效 →</button>
        <button type="button" data-eqpgo="gem">宝石 →</button>
      </div>`;
  }

  /* ---------- 词条库浮层：搜索 + 按乘区分组，点一下就换 ---------- */
  function openAffixPicker(kind, idx) {
    if (!hasGearBuild()) return;
    state._eqPick = { kind, idx };
    state._eqPickQ = '';
    const wrap = $('#eqPicker');
    if (!wrap) return;
    const def = eqDef(state._equipSlot || 'weapon');
    const item = eqItem(state._equipSlot || 'weapon');
    const arr = item ? ((kind === 'main' ? item.main : item.secondary) || []) : [];
    const cur = arr[idx];
    // 序号按「4+1 条随机词缀」连续编号，避免与部位自带的主词条撞名
    const pickRar = (item && item.rarity) || eqBuild().rarity || 'legendary';
    const pickModel = RARITY_MODEL[pickRar] || {};
    const pickNum = kind === 'main' ? idx + 1 : (pickModel.main || 0) + idx + 1;
    wrap.hidden = false;
    wrap.innerHTML = `<div class="eqpick-card" role="dialog" aria-label="选择词条">
      <div class="eqpick-h"><b>${legEsc(def.name)} · 随机词缀 ${pickNum}${cur != null ? ' · 当前 ' + legEsc(eqAffixName(cur)) : ''}</b>
        <button type="button" data-pickclose aria-label="关闭">×</button></div>
      <input type="search" id="eqPickSearch" placeholder="搜词条名，如 暴击、火焰、精英、护甲" autocomplete="off">
      <div class="eqpick-body" id="eqPickList"></div>
      <div class="eqpick-f"><button type="button" data-pickclear>移除这条词条</button><span class="dim">数值按本件装分 × 稀有度 × 掷骰实时换算</span></div>
    </div>`;
    renderAffixPickList();
    const q = $('#eqPickSearch');
    if (q && q.focus) { try { q.focus(); } catch (e) { console.warn('[词条库] 聚焦搜索框失败', e); } }
  }

  /* 逐词条收益：把候选词条真的加到这一件上试算，得到“选它值多少” */
  function eqStatGains() {
    if (!hasGearBuild() || !E || typeof E.simulate !== 'function') return {};
    const key = state._equipSlot || 'weapon';
    const item = eqItem(key);
    if (!item) return {};
    state._eqGainErr = null;
    const stamp = eqBuildStamp(key);
    if (state._eqGain && state._eqGain.stamp === stamp) return state._eqGain.map;
    const pools = eqPools(eqDef(key));
    const stats = pools.main.concat(pools.sub.filter(st => pools.main.indexOf(st) < 0));
    const out = {};
    try {
      const baseCfg = cfg();
      const base = E.simulate(baseCfg, { duration: 20, lite: true }).dps;
      stats.forEach(st => {
        if ((item.main || []).indexOf(st) >= 0 || (item.secondary || []).indexOf(st) >= 0) { out[st] = null; return; }
        const clone = JSON.parse(JSON.stringify(baseCfg));
        const it = (clone.gearBuild && clone.gearBuild.slots || []).find(s => s.key === key);
        if (!it) { out[st] = null; return; }
        it.main = (it.main || []).concat([st]);
        const d = E.simulate(clone, { duration: 20, lite: true }).dps;
        out[st] = base > 0 ? (d / base - 1) * 100 : 0;
      });
    } catch (e) {
      // 证据里最典型的一条：吞掉异常 → 整个词条浮层的 ↑x% 全消失，用户以为是「这游戏没收益」。
      // 屏幕提示走既有错误条，浮层顶部再补一行红字（见 renderAffixPickList）。
      state._eqGainErr = String((e && e.message) || e || '未知错误');
      showError('词条收益试算', e);
      return {};
    }
    state._eqGainErr = null;
    state._eqGain = { stamp, map: out };
    return out;
  }

  function renderAffixPickList() {
    const box = $('#eqPickList');
    const pick = state._eqPick;
    if (!box || !pick) return;
    const def = eqDef(state._equipSlot || 'weapon');
    const item = eqItem(state._equipSlot || 'weapon') || eqMakeItem(state._equipSlot || 'weapon', eqBuild().rarity);
    const pools = eqPools(def);
    const pool = pick.kind === 'main' ? pools.main : pools.sub;
    const arr = (pick.kind === 'main' ? item.main : item.secondary) || [];
    const cur = arr[pick.idx];
    const q = String(state._eqPickQ || '').trim().toLowerCase();
    const gains = eqStatGains();
    const ranked = Object.keys(gains).filter(k => gains[k] != null && gains[k] > 0)
      .sort((a, b) => gains[b] - gains[a]).slice(0, 3).map(Number);

    const groups = [];
    pool.forEach(st => {
      const nm = eqAffixName(st);
      if (q && nm.toLowerCase().indexOf(q) < 0) return;
      const cat = statCatOf(st);
      let g = groups.find(x => x.id === cat.id);
      if (!g) { g = { id: cat.id, name: cat.name, stats: [] }; groups.push(g); }
      g.stats.push(st);
    });
    const order = STAT_CATS.map(c => c.id).concat(['other']);
    groups.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

    let html = '';
    if (state._eqGainErr) {
      html += `<div class="note red" style="padding:4px 0 10px">收益试算失败，本列表只显示词条数值（↑% 暂不可用）· ${legEsc(state._eqGainErr)}</div>`;
    }
    groups.forEach(g => {
      html += `<div class="eqpg"><div class="eqpg-h">${g.name}</div><div class="eqpg-grid">`;
      g.stats.forEach(st => {
        const taken = arr.indexOf(st) >= 0 && st !== cur;
        const nm = eqAffixName(st);
        html += `<button type="button" class="eqopt${st === cur ? ' on' : ''}" data-pickstat="${st}"${taken ? ' disabled' : ''}>
          <span>${legEsc(nm)}${ranked.indexOf(+st) >= 0 ? '<i class="rec">推荐</i>' : ''}</span>
          <b>${taken ? '已选' : plusVal(eqValueText(st, item)) + (gains[st] != null && gains[st] > 0 ? ' ↑' + gains[st].toFixed(1) + '%' : '')}</b></button>`;
      });
      html += '</div></div>';
    });
    if (!html) html = '<div class="empty" style="padding:14px 0">没有匹配的词条</div>';
    box.innerHTML = html;
  }

  function closePick() {
    state._eqPick = null; state._eqPickQ = '';
    const w = $('#eqPicker');
    if (w) { w.hidden = true; w.innerHTML = ''; }
  }

  /* ---------- 通用搜索选择浮层：与词条库同一种交互，供技能 / 仆从装备 / 协同被动复用 ----------
     之所以不复用 openAffixPicker：那个绑死了「当前装备件」，而这里是任意一组选项。
     视觉与操作完全一致（同一个 .eqpick 卡、同一个搜索框、同一个分组网格），避免同一类选择出现两种交互。 */
  function openPickAll(cfg) {
    const wrap = $('#pickAll');
    if (!wrap || !cfg) return;
    state._pickAll = { cfg, q: '' };
    wrap.hidden = false;
    wrap.innerHTML = `<div class="eqpick-card" role="dialog" aria-label="${legEsc(cfg.title || '选择')}">
      <div class="eqpick-h"><b>${legEsc(cfg.title || '选择')}</b>
        <button type="button" data-pkclose aria-label="关闭">×</button></div>
      ${cfg.search === false ? '' : `<input type="search" id="pkSearch" placeholder="${legEsc(cfg.placeholder || '搜索')}" autocomplete="off">`}
      <div class="eqpick-body" id="pkList"></div>
      <div class="eqpick-f"><span class="dim">${legEsc(cfg.foot || '')}</span></div>
    </div>`;
    renderPickAll();
    const q = $('#pkSearch');
    if (q) {
      // 只重画列表，不动输入框，避免每次输入丢焦点
      q.addEventListener('input', ev => {
        if (!state._pickAll) return;
        state._pickAll.q = ev.target.value;
        renderPickAll();
      });
      try { q.focus(); } catch (e) { console.warn('[选择浮层] 聚焦搜索框失败', e); }
    }
  }

  function renderPickAll() {
    const st = state._pickAll;
    const box = $('#pkList');
    if (!st || !box) return;
    const cfg = st.cfg;
    const q = String(st.q || '').trim().toLowerCase();
    const groups = cfg.groups || [{ name: '', items: cfg.items || [] }];
    const colCls = cfg.cols === 1 ? ' one' : (cfg.cols === 'wide' ? ' wide' : '');
    let html = '';
    groups.forEach(g => {
      const items = (g.items || []).filter(it => {
        if (!q) return true;
        return (String(it.label) + ' ' + String(it.note || '') + ' ' + String(it.kw || '')).toLowerCase().indexOf(q) >= 0;
      });
      if (!items.length) return;
      html += `<div class="eqpg">${g.name ? `<div class="eqpg-h">${legEsc(g.name)}</div>` : ''}<div class="eqpg-grid${colCls}">`;
      items.forEach(it => {
        html += `<button type="button" class="eqopt${it.on ? ' on' : ''}" data-pkid="${legEsc(it.id)}"${it.disabled ? ' disabled' : ''}>
          <span>${legEsc(it.label)}${it.rec ? '<i class="rec">推荐</i>' : ''}${it.note ? `<em class="pk-note">${legEsc(it.note)}</em>` : ''}</span>
          <b>${it.right == null ? '' : legEsc(it.right)}</b></button>`;
      });
      html += '</div></div>';
    });
    box.innerHTML = html || '<div class="empty" style="padding:14px 0">没有匹配项</div>';
  }

  function closePickAll() {
    state._pickAll = null;
    const w = $('#pickAll');
    if (w) { w.hidden = true; w.innerHTML = ''; }
  }

  function pickAllChoose(id) {
    const st = state._pickAll;
    if (!st) return;
    const cb = st.cfg.onPick;
    closePickAll();
    if (typeof cb === 'function') cb(id);
  }

  /* 按钮式选择器：原 select 隐藏后当值载体，按钮只负责显示当前值与打开浮层 */
  function setPselBtn(id, text) {
    const b = $('#' + id);
    if (!b) return;
    const t = text || '—';
    b.textContent = t;
    b.title = t;
  }

  function applyPick(stat) {
    const pick = state._eqPick;
    if (!pick) return;
    const item = eqItem(state._equipSlot || 'weapon');
    if (!item) { closePick(); return; }
    const src = ((pick.kind === 'main' ? item.main : item.secondary) || []).slice();
    src[pick.idx] = stat;
    const cleaned = [];
    for (let i = 0; i < src.length; i++) if (src[i] != null) cleaned.push(src[i]);
    if (pick.kind === 'main') item.main = cleaned; else item.secondary = cleaned;
    eqReplaceItem(state._equipSlot || 'weapon', item);
    closePick();
    renderEquipBoard(); renderEquipDetail();
    recomputeAll();
  }

  /* ---------- 视图 / 页签 ---------- */
  function setEqPane(pane) {
    state._eqPane = pane || 'affix';
    $$('#eqDetailTabs [data-eqp]').forEach(b => b.classList.toggle('on', b.dataset.eqp === state._eqPane));
    $$('#page-gear .eqpane').forEach(p => p.classList.toggle('on', p.id === 'eqp-' + state._eqPane));
  }

  /** 词条边际收益是本站最重的同步计算（1 次 40s 模拟 + 11 个部位各一次 rankAffixes）。
      没有忙态时这段整段无响应，用户只会以为死机——所以必须走 withBusy：
      页签按钮禁用 + 文案「计算中…」，同时 pane 里给出同一句话；算完保留原有结果。
      只在 #affixRank 还没有内容时放占位文案，避免有旧结果时闪白。 */
  function runGearGains(btn) {
    const box = $('#affixRank');
    if (box && !box.firstChild) {
      box.innerHTML = '<div class="dim" style="padding:6px 0">计算中…（首次约 40 秒：1 次基准模拟 + 11 个部位排名）</div>';
    }
    const run = () => safeRun('词条收益', renderGearGains);
    if (btn && !btn.disabled) withBusy(btn, '计算中', run);
    else run();
  }

  function setEqView(view) {
    state._eqView = view || 'board';
    $$('#eqTabs [data-eqview]').forEach(b => b.classList.toggle('on', b.dataset.eqview === state._eqView));
    $$('#page-gear .eqview').forEach(v => v.classList.toggle('on', v.id === 'eqview-' + state._eqView));
    if (state._eqView === 'gains') runGearGains($('#eqTabs [data-eqview="gains"]'));
    if (state._eqView === 'tools') {
      safeRun('宝石汇总', renderGemSummary);
      safeRun('换算器', renderAffixLab);
    }
  }

  function selectEqSlot(key) {
    state._equipSlot = key;
    const map = { ring1: 'ring', ring2: 'ring' };
    state.slot = map[key] || key;
    state._gearKey = null;
    state._eqContrib = null; state._eqGain = null;
    state._legQuery = '';
    txt('#phSlot', eqDef(key).name);
    renderEquipBoard();
    renderEquipDetail();
  }

  /* ---------- 词条收益（重活，只在打开这个视图时算） ---------- */
  function renderGearGains() {
    const tabs = $('#slotTabs');
    if (tabs) {
      const seen = {};
      tabs.innerHTML = '';
      SLOTS.forEach(([k, n]) => {
        if (seen[k]) return; seen[k] = 1;
        const b = el('button', 'subtab' + (state.slot === k ? ' on' : ''), k === 'ring' ? '戒指' : n);
        b.onclick = () => {
          state.slot = k;
          state._equipSlot = k === 'ring' ? 'ring1' : k;   // 与装备栏选中保持一致
          state._gearKey = null;
          runGearGains($('#eqTabs [data-eqview="gains"]'));
        };
        tabs.appendChild(b);
      });
    }
    const key = state.classKey + state.slot + state.element + state.primaryType + JSON.stringify(state.gear)
      + JSON.stringify(state.talents) + JSON.stringify(state.runeSlots) + state.legendaries.join();
    if (state._gearKey !== key) {
      try {
        const base = E.simulate(cfg(), { duration: 40, lite: true });
        const res = E.rankAffixes(Object.assign(cfg(), { slot: state.slot }), { duration: 40, lite: false });
        state._gearRank = res.list;
        state._gearBase = base;
        const perSlot = {};
        const uniq = [...new Set(SLOTS.map(s => s[0]))];
        uniq.forEach(sl => {
          if (sl === 'back') return;   // 披风纯外观，不参与词条
          const rr = E.rankAffixes(Object.assign(cfg(), { slot: sl }), { duration: 40, lite: true });
          perSlot[sl] = rr.list[0];
        });
        state._slotBest = perSlot;
        state._gearKey = key;
      } catch (e) {
        showError('词条试算失败', e);
        state._gearRank = [];
      }
    }

    const list = (state._gearRank || []).slice(0, 12);
    const max = Math.max(...list.map(x => x.delta), 0.01);
    if ($('#affixRank')) {
      let html = '<div style="display:grid;gap:2px">';
      if (!list.length) html += '<div class="empty">没有可计算的词条</div>';
      list.forEach((a, i) => {
        html += `<div class="affrow"><div class="nm"><span class="dim num" style="margin-right:6px">${String(i + 1).padStart(2, '0')}</span>${a.name}</div>
          <div class="tr"><i style="width:${Math.max(3, (a.delta / max) * 100)}%"></i></div>
          <div class="pc num">${fmtPct(a.delta)}</div></div>`;
      });
      html += '</div>';
      $('#affixRank').innerHTML = html;
    }
    txt('#phBestAffix', list[0] ? list[0].name + ' ' + fmtPct(list[0].delta) : '—');
    txt('#gearHint', '在 ' + (state.slot === 'ring' ? '戒指' : (SLOTS.find(s => s[0] === state.slot) || [])[1] || state.slot)
      + ' 部位追加一条 ilvl700 传奇中值词条');

    const labels = {};
    SLOTS.forEach(([k, n]) => { if (!labels[k]) labels[k] = k === 'ring' ? '戒指' : n; });
    const best = $('#slotBest');
    if (best) {
      best.innerHTML = Object.keys(labels).filter(k => k !== 'back').map(k => {
        const top = (state._slotBest || {})[k];
        return `<div><span>${labels[k]}</span><b>${top ? legEsc(top.name) + ' ' + fmtPct(top.delta) : '—'}</b></div>`;
      }).join('');
    }

    const agg = (state._gearBase || (state._result || {})).agg || {};
    if ($('#gearSummary')) {
      const vs = agg.vs || {};
      $('#gearSummary').innerHTML = `
        <div class="field"><label>主属性倍率</label><span class="num gold">${(1 + ((agg.str || 0) + (agg.dex || 0) + (agg.int || 0)) / 100).toFixed(2)}×</span></div>
        <div class="field"><label>元素乘区</label><span class="num">${(1 + ((agg[state.element] || 0) + (agg.all || 0)) / 100).toFixed(2)}×</span></div>
        <div class="field"><label>类型乘区</label><span class="num">${(1 + (agg[state.primaryType] || 0) / 100).toFixed(2)}×</span></div>
        <div class="field"><label>暴击期望</label><span class="num">${(1 + (agg.cc || 0) / 100 * (agg.cd || 0) / 100 * (1 - (agg.critDR || 0))).toFixed(2)}×</span></div>
        <div class="field"><label>对易伤</label><span class="num">${(1 + (vs.vulnerable || 0) / 100).toFixed(2)}×</span></div>
        <div class="note" style="margin-top:10px">当前最欠的乘区决定下一条词条的价值。若某项已超过 3×，同数值的边际收益会明显下降。</div>`;
    }
  }

  function renderGear() {
    if (!state._eqView) state._eqView = 'board';
    if (!state._eqPane) state._eqPane = 'affix';
    $$('#eqTabs [data-eqview]').forEach(b => b.classList.toggle('on', b.dataset.eqview === state._eqView));
    $$('#page-gear .eqview').forEach(v => v.classList.toggle('on', v.id === 'eqview-' + state._eqView));
    txt('#phSlot', hasGearBuild() ? eqDef(state._equipSlot || 'weapon').name : '旧版汇总');

    safeRun('装备栏', renderEquipBoard);
    safeRun('单件详情', renderEquipDetail);
    safeRun('宝石汇总', renderGemSummary);
    safeRun('换算器', renderAffixLab);

    if (hasGearBuild()) {
      const b = eqBuild();
      const il = $('#eqIlvl'), ro = $('#eqRoll');
      if (il && document.activeElement !== il) il.value = b.ilvl || 700;
      if (ro && document.activeElement !== ro) ro.value = String(b.roll || 1);
      const sum = $('#eqSummary');
      if (sum) {
        const t = eqTotals();
        const eleMax = Math.max(0, ...Object.keys(t.ele || {}).map(k => Number(t.ele[k]) || 0));
        sum.textContent = `主属性 ${Math.round(Number(t.main) || 0)} · 暴击 ${(Number(t.cc) || 0).toFixed(1)}% · `
          + `暴伤 ${Math.round(Number(t.cd) || 0)}% · 元素最高 +${Math.round(eleMax)}%`;
      }
    }

    if (state._eqView === 'gains') runGearGains($('#eqTabs [data-eqview="gains"]'));
    else {
      const top = (state._slotBest || {})[state.slot];
      txt('#phBestAffix', top ? top.name + ' ' + fmtPct(top.delta) : '—');
    }
  }

  /* 装备页统一事件：视图、部位、页签、词条库、稀有度、传奇、宝石、批量 */
  function bindGearPage() {
    const page = $('#page-gear');
    if (!page) return;

    page.addEventListener('click', e => {
      const t = e.target;
      const viewBtn = t.closest('[data-eqview]');
      if (viewBtn) { setEqView(viewBtn.dataset.eqview); return; }
      const paneBtn = t.closest('[data-eqp]');
      if (paneBtn) { setEqPane(paneBtn.dataset.eqp); return; }
      const goBtn = t.closest('[data-eqpgo]');
      if (goBtn) { setEqPane(goBtn.dataset.eqpgo); return; }
      if (t.closest('[data-pickclose]') || t.id === 'eqPicker') { closePick(); return; }
      if (t.closest('[data-pkclose]') || t.id === 'pickAll') { closePickAll(); return; }
      const pkOpt = t.closest('[data-pkid]');
      if (pkOpt && !pkOpt.disabled) { pickAllChoose(pkOpt.dataset.pkid); return; }
      if (t.closest('[data-pickclear]')) { applyPick(null); return; }
      const opt = t.closest('[data-pickstat]');
      if (opt) { applyPick(opt.dataset.pickstat === '' ? null : +opt.dataset.pickstat); return; }
      const aff = t.closest('[data-pick]');
      if (aff) { openAffixPicker(aff.dataset.pick, +aff.dataset.i); return; }
      if (t.id === 'eqInit') {
        state.gearBuild = defaultGearBuild(state.classKey);
        state.gear = basePanel();
        state._cache = {}; state._gearKey = null; state._affixCache = null; state._eqContrib = null; state._eqGain = null;
        safeRun('同步控件', syncAllInputs);
        recomputeAll();
        toast('已生成 12 件传奇，角色页面板已重置为基础值');
        return;
      }
      const slotBtn = t.closest('[data-eq-key]');
      if (slotBtn) { selectEqSlot(slotBtn.dataset.eqKey); return; }
      const rarBtn = t.closest('[data-eqrar]');
      if (rarBtn) {
        const item = eqItem(state._equipSlot || 'weapon');
        if (!item) return;
        eqReplaceItem(state._equipSlot || 'weapon', eqMakeItem(state._equipSlot || 'weapon', rarBtn.dataset.eqrar, item.ilvl, item.roll));
        renderEquipBoard(); renderEquipDetail();
        recomputeAll();
        return;
      }
      const legBtn = t.closest('[data-leg-id]');
      if (legBtn) {
        const ok = eqSetLeg(state._equipSlot || 'weapon', legBtn.dataset.legId);
        if (ok) { renderEquipBoard(); renderEquipDetail(); recomputeAll(); }
        else toast('这件装不了该传奇：部位 / 职业 / 稀有度不符');
        return;
      }
      if (t.closest('[data-leg-clear]')) {
        eqSetLeg(state._equipSlot || 'weapon', '');
        renderEquipBoard(); renderEquipDetail(); recomputeAll();
        return;
      }
      if (t.classList.contains('gem-clr')) { setGem(+t.dataset.slot, +t.dataset.idx, null, null, true); return; }
      const act = t.closest('[data-eqact]');
      if (act) {
        if (act.dataset.eqact === 'wear') { eqWear(state._equipSlot || 'weapon', true); return; }
        if (act.dataset.eqact === 'unwear') { eqWear(state._equipSlot || 'weapon', false); return; }
        if (act.dataset.eqact === 'fillbase' || act.dataset.eqact === 'clearbase') {
          const it = eqItem(state._equipSlot || 'weapon');
          if (!it) return;
          if (act.dataset.eqact === 'clearbase') {
            it.base = {};
          } else {
            // 推算：装分 × 1.0（锚点 神圣头盔 840 护甲 @ 850 装分）。推算值同样可手改。
            const lv = it.ilvl || eqBuild().ilvl || 700;
            it.base = Object.assign({}, it.base || {}, { armor: Math.round(lv) });
          }
          eqReplaceItem(state._equipSlot || 'weapon', it);
          renderEquipDetail();
          recomputeAll();
          return;
        }
        const item = eqItem(state._equipSlot || 'weapon');
        if (!item || item.none) return;
        if (act.dataset.eqact === 'reroll') {
          eqReplaceItem(state._equipSlot || 'weapon', eqMakeItem(state._equipSlot || 'weapon', item.rarity, item.ilvl, item.roll));
        } else {
          item.main = []; item.secondary = [];
          eqReplaceItem(state._equipSlot || 'weapon', item);
        }
        renderEquipBoard(); renderEquipDetail();
        recomputeAll();
        return;
      }
      if (t.id === 'eqBatchApply') {
        const b = eqBuild();
        const v = Math.max(100, Math.min(1200, parseInt(($('#eqIlvl') || {}).value, 10) || 700));
        const r = parseFloat(($('#eqRoll') || {}).value) || 1;
        b.ilvl = v; b.roll = r;
        b.slots.forEach(s => {
          s.ilvl = v;
          s.roll = (s.rarity === 'ancient' || s.rarity === 'blackMist') ? 1.15 : r;
        });
        state._cache = {}; state._gearKey = null; state._eqContrib = null; state._eqGain = null;
        renderEquipBoard(); renderEquipDetail();
        recomputeAll();
        toast(`12 件已设为装分 ${v} · ${r > 1 ? '满掷' : '中值'}`);
        return;
      }
      if (t.id === 'eqBatchArmor') {
        const b = eqBuild();
        const AFm = window.AffixMath;
        let n = 0;
        b.slots.forEach(sl => {
          // 卸下件不参与计算；神圣件的护甲在固定表里（buildGear 不读它的 base），填了也没人读
          const rr = (sl && sl.rarity) || b.rarity || 'legendary';
          if (!sl || sl.none || sl.unequipped || rr === 'divine' || rr === 'ancientDivine') return;
          if (!sl.slot || sl.slot === 1 || !(AFm && AFm.BASE_SLOTS[sl.slot])) return;
          const lv = sl.ilvl || b.ilvl || 700;
          sl.base = Object.assign({}, sl.base || {}, { armor: Math.round(lv) });
          n++;
        });
        state._cache = {}; state._gearKey = null; state._eqContrib = null; state._eqGain = null;
        renderEquipBoard(); renderEquipDetail();
        recomputeAll();
        toast(`已给 ${n} 件防具按装分填上护甲（推算值，可逐件改）`);
        return;
      }
      if (t.id === 'eqReset') {
        state.gearBuild = defaultGearBuild(state.classKey);
        state._cache = {}; state._gearKey = null; state._affixCache = null; state._eqContrib = null; state._eqGain = null;
        renderEquipBoard(); renderEquipDetail();
        recomputeAll();
        toast('已恢复默认 12 件传奇');
      }
    });

    page.addEventListener('input', e => {
      if (e.target.id === 'eqPickSearch') {
        state._eqPickQ = e.target.value;
        renderAffixPickList();
      } else if (e.target.id === 'legSearch') {
        state._legQuery = e.target.value;
        renderLegendList();
      }
    });

    page.addEventListener('change', e => {
      const t = e.target;
      if (t.classList.contains('gem-fam')) { setGem(+t.dataset.slot, +t.dataset.idx, t.value || null); return; }
      if (t.classList.contains('gem-lv')) { setGem(+t.dataset.slot, +t.dataset.idx, null, +t.value); return; }
      if (t.id === 'eqIlvl' || t.id === 'eqRoll') return;   // 批量输入只改草稿，点按钮才应用
      const item = eqItem(state._equipSlot || 'weapon');
      if (!item) return;
      if (t.dataset && t.dataset.eqbase) {
        const k = t.dataset.eqbase;
        const raw = String(t.value || '').trim();
        const v = parseFloat(raw);
        item.base = Object.assign({}, item.base || {});
        // 0 / 负数 / 非法输入一律视为「清空」：伤害 0 会把整站 DPS 归零，绝不能存进档
        if (raw === '' || !isFinite(v) || v <= 0) delete item.base[k];
        else item.base[k] = v;
        if (!Object.keys(item.base).length) delete item.base;
        eqReplaceItem(state._equipSlot || 'weapon', item);
        renderEquipDetail();
        recomputeAll();
        return;
      }
      if (t.id === 'eqItemName') {
        item.type = String(t.value || '').trim().slice(0, 16);
      } else if (t.id === 'eqDivine') {
        item.divineId = t.value;
      } else if (t.id === 'eqRollItem') {
        item.roll = parseFloat(t.value) || 1;
      } else if (t.id === 'eqIlvlItem') {
        item.ilvl = Math.max(100, Math.min(1200, parseInt(t.value, 10) || 700));
      } else return;
      eqReplaceItem(state._equipSlot || 'weapon', item);
      renderEquipBoard(); renderEquipDetail();
      recomputeAll();
    });

    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (state._eqPick) { closePick(); return; }
      if (state._pickAll) { closePickAll(); return; }
    });
  }

  /* ------------------------------------------------------------ 伤害计算（一期） */
  function eleMetaOf(ele) { return (D.ELEMENTS || {})[ele] || null; }
  function eleName(ele) {
    if (!ele) return '无元素';
    const m = eleMetaOf(ele);
    return m ? m.name : ele;
  }
  /* 只读回显：元素不给用户选，它随技能走；装备按哪个元素生成也在这里只提示不替换。 */
  function renderSkillElementChip(a) {
    const chip = $('#dmEleChip'), dot = $('#dmEleDot'), nm = $('#dmEleName'), note = $('#dmEleNote');
    const ele = (a && a.ele) || null;
    if (chip) {
      chip.classList.toggle('off', !ele);
      if (dot) dot.style.background = ele ? ((eleMetaOf(ele) || {}).color || 'var(--dim)') : 'var(--dim)';
      if (nm) nm.textContent = ele ? eleName(ele) : '无元素';
      chip.title = ele
        ? '元素随技能：' + (a.name || '') + ' 是' + eleName(ele) + '。命中桶由技能决定，装备的元素伤按六系分桶。'
        : '这个技能不带元素伤害：命中桶沿用上一项，切到带元素的技能才会变。';
    }
    if (!note) return;
    const gbEle = state.gearBuild && state.gearBuild.element;
    if (ele && gbEle && gbEle !== ele) {
      note.style.display = '';
      note.innerHTML = '这套装备是按<b class="gold">' + esc(eleName(gbEle)) + '</b>生成的，'
        + esc(eleName(ele)) + '技能吃不到它的元素伤（面板里' + esc(eleName(ele)) + '伤为 0%）。'
        + '要按' + esc(eleName(ele)) + '算，去「装备」页重生成。';
    } else if (note.style.display !== 'none') {
      note.style.display = 'none';
      note.innerHTML = '';
    }
  }
  function dmSkillId() {
    const all = allAbilities();
    const cur = state.singleSkill;
    if (cur && all.some(a => a.id === cur)) return cur;
    return (all[0] || {}).id || '';
  }

  /* 技能选择：56 个塞进原生下拉找不着，改成与词条库同一种「搜索 + 分组」浮层 */
  function openSkillPicker() {
    const c = D.CLASSES[state.classKey] || {};
    const cur = dmSkillId();
    const mk = list => (list || []).map(a => ({ id: a.id, label: a.name, on: a.id === cur }));
    openPickAll({
      title: '选择技能 · ' + (c.name || '—'),
      placeholder: '搜技能名，如 闪电风暴、横扫、飞刀',
      cols: 'wide',
      foot: '共 ' + allAbilities().length + ' 个技能 · 各技能单发伤害见右栏「全技能单发」',
      groups: [
        { name: '普攻（冷却 = 武器速度）', items: mk(c.basics) },
        { name: '强力攻击（受冷却 / 法力约束）', items: mk(c.strongs) },
        { name: '特殊技能', items: mk(c.specials) }
      ],
      onPick: id => {
        state.singleSkill = id;
        const a = allAbilities().find(x => x.id === id);
        txt('#dmSkillBtn', a ? a.name : '—');
        const r = applySkillElement(id);
        if (r.changed) {
          recomputeAll();   // 元素变了：面板元素伤、乘区、装备侧显示一起刷新
          toast(r.regenerated
            ? '元素随技能：' + eleName(r.ele) + '（12 件默认装已按这个元素重生成）'
            : '元素随技能：' + eleName(r.ele) + '（这套装备改过，保留原样；元素伤仍按原系计）');
        }
        safeRun('单跳结果', renderDamageSingle);
        scheduleDraft();
      }
    });
  }

  function setZoneMode(mode) {
    if (mode !== 'cycle' && mode !== 'single') return;
    state.scopeMode = mode;
    $$('#dmScope button').forEach(x => x.classList.toggle('on', x.dataset.dm === mode));
    updateScopeBadge();
    if (onPage('damage')) safeRun('伤害计算页', renderDamage);
    scheduleDraft();
  }

  /* 单跳状态确认：bit 顺序与 Engine.STATE_KEYS 完全一致。
     默认 1023（10 位全 1）= 上限参照；用户逐项取消后按实际 0/1 计，绝不摊覆盖率。 */
  const HIT_STATE_IDS = ['vulnerable', 'elite', 'immobilized', 'slowed', 'healthy', 'injured', 'bleeding', 'poisoned', 'burning', 'distant'];
  const HIT_STATE_LABEL = { vulnerable: '易伤', elite: '精英', immobilized: '定身', slowed: '减速', healthy: '健康', injured: '受伤', bleeding: '流血', poisoned: '中毒', burning: '燃烧', distant: '远处' };
  const HIT_STATE_INPUT = { hsVuln: 'vulnerable', hsElite: 'elite', hsImmob: 'immobilized', hsSlow: 'slowed', hsHealthy: 'healthy', hsInjured: 'injured', hsBleed: 'bleeding', hsPoison: 'poisoned', hsBurn: 'burning', hsDistant: 'distant' };
  function hitStates() {
    const mask = state.singleMask == null ? 1023 : state.singleMask;
    const out = {};
    HIT_STATE_IDS.forEach((k, i) => { out[k] = (mask >> i) & 1; });
    return out;
  }
  function setHitState(key, on) {
    const i = HIT_STATE_IDS.indexOf(key);
    if (i < 0) return;
    const mask = state.singleMask == null ? 1023 : state.singleMask;
    state.singleMask = on ? (mask | (1 << i)) : (mask & ~(1 << i));
  }
  function hitStateNames() {
    const s = hitStates();
    const on = HIT_STATE_IDS.filter(k => s[k]).map(k => HIT_STATE_LABEL[k]);
    return on.length ? on.join('、') : '全部不成立';
  }

  function bindDamage() {
    /* C3：回单跳横幅的「回到最优解」与「收起」 */
    const jb = $('#dmJumpBack');
    if (jb) jb.onclick = () => {
      state._jumpSnap = null;
      renderJumpBanner();
      goto('solver');
      const r = $('#comboResult');
      if (r) r.scrollIntoView({ block: 'center' });
    };
    const jc = $('#dmJumpClose');
    if (jc) jc.onclick = () => { state._jumpSnap = null; renderJumpBanner(); };
    const seg = $('#dmScope');
    if (seg) seg.addEventListener('click', e => {
      const b = e.target.closest('button[data-dm]');
      if (b) setZoneMode(b.dataset.dm);
    });
    const enc = $('#dmEnc');
    if (enc) {
      const opts = [['', '沿用当前敌人'], ...(D.ENCOUNTERS || []).map(x => [x.id, x.name])];
      opts.forEach(([v, n]) => { const o = el('option', null, n); o.value = v; enc.appendChild(o); });
      enc.addEventListener('change', e => { if (e.target.value) safeRun('场景预设', () => applyEncounter(e.target.value, true)); });
    }
    const dur = $('#dmDur');
    if (dur) dur.addEventListener('change', e => {
      state.duration = clampInt(e.target.value, 20, 180, state.duration);
      e.target.value = state.duration;
      recomputeAll();
    });
    const skBtn = $('#dmSkillBtn');
    if (skBtn) skBtn.addEventListener('click', openSkillPicker);
    const castSel = $('#dmCast');
    if (castSel) castSel.addEventListener('change', e => {
      const n = parseInt(e.target.value, 10);
      state.castIndex = isFinite(n) ? Math.max(1, n) : 1;
      safeRun('施放次序', renderDamageSingle);
      scheduleDraft();
    });
    const ie = $('#dmElectro');
    if (ie) ie.addEventListener('input', e => {
      const n = parseInt(e.target.value, 10);
      state.singleStacks = isFinite(n) ? Math.max(0, Math.min(10, n)) : null;
      safeRun('单跳结果', renderDamageSingle);
      scheduleDraft();
    });
    const auto = $('#dmElectroAuto');
    if (auto) auto.onclick = () => {
      state.singleStacks = null;
      const i = $('#dmElectro'); if (i) i.value = '';
      toast('静电层数回到自动推算');
      safeRun('单跳结果', renderDamageSingle);
      scheduleDraft();
    };
    /* 现场计数：真气（无尽流之器）与近敌（噬魂肩甲）。同样只按「这一刻」取整数，不摊覆盖率。 */
    const ichi = $('#dmChi');
    if (ichi) ichi.addEventListener('input', e => {
      const n = parseInt(e.target.value, 10);
      state.chi = isFinite(n) ? Math.max(0, Math.min(30, n)) : 0;
      safeRun('单跳结果', renderDamageSingle);
      scheduleDraft();
    });
    const inear = $('#dmNear');
    if (inear) inear.addEventListener('input', e => {
      const n = parseInt(e.target.value, 10);
      state.near = isFinite(n) ? Math.max(0, Math.min(10, n)) : 0;
      safeRun('单跳结果', renderDamageSingle);
      scheduleDraft();
    });
    /* 动态增益（S28/S29/S31）：单跳只改这一发的实测状态，不摊覆盖率 */
    const dau = $('#dmAura');
    if (dau) dau.addEventListener('change', () => {
      state.auraOn = dau.checked;
      safeRun('单跳结果', renderDamageSingle); scheduleDraft();
    });
    const dalv = $('#dmAuraLevel');
    if (dalv) dalv.addEventListener('input', () => {
      const n = parseInt(dalv.value, 10);
      state.auraLevel = isFinite(n) ? Math.max(1, Math.min(10, n)) : 10;
      safeRun('单跳结果', renderDamageSingle); scheduleDraft();
    });
    const dmfl = $('#dmManaFill');
    if (dmfl) dmfl.addEventListener('input', () => {
      if (dmfl.value === '') state.manaFill = null;
      else { const n = parseFloat(dmfl.value); state.manaFill = isFinite(n) ? Math.max(0, Math.min(100, n)) : null; }
      safeRun('单跳结果', renderDamageSingle); scheduleDraft();
    });
    const dpk = $('#dmPumpkin');
    if (dpk) dpk.addEventListener('change', () => {
      state.pumpkinOn = dpk.checked;
      safeRun('单跳结果', renderDamageSingle); scheduleDraft();
    });
    const dplv = $('#dmPumpkinLevel');
    if (dplv) dplv.addEventListener('input', () => {
      const n = parseInt(dplv.value, 10);
      state.pumpkinLevel = isFinite(n) ? Math.max(1, Math.min(10, n)) : 5;
      safeRun('单跳结果', renderDamageSingle); scheduleDraft();
    });
    Object.keys(HIT_STATE_INPUT).forEach(id => {
      const box = $('#' + id);
      if (!box) return;
      box.addEventListener('change', () => {
        setHitState(HIT_STATE_INPUT[id], box.checked);
        scheduleDraft();
        safeRun('单跳状态', renderDamageSingle);
      });
    });
    const hc = $('#hsCrit');
    if (hc) hc.addEventListener('change', () => {
      state.singleCrit = parseInt(hc.value, 10);
      if (!isFinite(state.singleCrit)) state.singleCrit = -1;
      scheduleDraft();
      safeRun('单跳暴击', renderDamageSingle);
    });
    /* 触发型额外伤害：勾选即「这一次确实触发」。粒度由引擎给的候选列表决定，
       所以用事件委托而不是逐个绑定——候选会随技能/装备变化。 */
    const tw = $('#dmTriggers');
    if (tw) tw.addEventListener('change', ev => {
      const el = ev.target;
      if (!el || !el.dataset || !el.dataset.trig) return;
      state.triggers = state.triggers || {};
      state.triggers[el.dataset.trig] = el.checked ? 1 : 0;
      scheduleDraft();
      safeRun('触发勾选', renderDamageSingle);
    });
    /* 多实例逐段暴击：粒度由引擎给的 parts 决定，所以同样用事件委托。 */
    const pw = $('#dmParts');
    if (pw) pw.addEventListener('change', ev => {
      const el = ev.target;
      if (!el || !el.dataset || el.dataset.partcrit == null) return;
      const idx = parseInt(el.dataset.partcrit, 10);
      const sid = dmSkillId();
      const v = parseInt(el.value, 10);
      state.partCrit = state.partCrit || {};
      const arr = (state.partCrit[sid] = state.partCrit[sid] || []);
      arr[idx] = (v === 0 || v === 1) ? v : -1;
      scheduleDraft();
      safeRun('逐段暴击', renderDamageSingle);
    });
  }

  function renderDamage() {
    const single = state.scopeMode === 'single';
    $$('#dmScope button').forEach(x => x.classList.toggle('on', x.dataset.dm === state.scopeMode));
    const pc = $('#dmPaneCycle'), ps = $('#dmPaneSingle');
    if (pc) pc.style.display = single ? 'none' : '';
    if (ps) ps.style.display = single ? '' : 'none';
    txt('#dmRedline', single
      ? '单跳口径：只看这一发，命中瞬间每个状态是否成立由你逐项勾选（0/1），不摊任何覆盖率。这里不显示任何每秒平均数字。'
      : '周期期望：按场景时间占比加权，得到长期平均每秒伤害。结果里不出现单跳瞬时数字。');
    txt('#dmInputTitle', single ? '单跳条件' : '周期条件');
    txt('#dmInputHint', single ? '手动选技能与这一发的静电层数' : '沿用角色页的敌人与场景');
    txt('#dmBadge', single ? '瞬时状态 · 不摊覆盖率' : '按场景时间占比加权');
    const c = D.CLASSES[state.classKey] || {};
    txt('#dmBuild', (c.name || '—') + ' · ' + (state.gear.name || '自定义装备'));
    const enc = $('#dmEnc'); if (enc && document.activeElement !== enc) enc.value = state.encounter || '';
    const dur = $('#dmDur'); if (dur && document.activeElement !== dur) dur.value = state.duration;
    const curAb = allAbilities().find(a => a.id === dmSkillId());
    txt('#dmSkillBtn', curAb ? curAb.name : '—');
    renderSkillElementChip(curAb);
    renderCastSelect(curAb);
    const confBar = $('#dmConf'); if (confBar) confBar.style.display = single ? '' : 'none';
    const ie = $('#dmElectro'); if (ie && document.activeElement !== ie) ie.value = state.singleStacks == null ? '' : state.singleStacks;
    const ichi = $('#dmChi'); if (ichi && document.activeElement !== ichi) ichi.value = state.chi ? state.chi : '';
    const inear = $('#dmNear'); if (inear && document.activeElement !== inear) inear.value = state.near ? state.near : '';
    const da = $('#dmAura'); if (da) da.checked = !!state.auraOn;
    const dal = $('#dmAuraLevel'); if (dal && document.activeElement !== dal) dal.value = state.auraLevel || 10;
    const dmf = $('#dmManaFill'); if (dmf && document.activeElement !== dmf) dmf.value = state.manaFill == null ? '' : state.manaFill;
    const dp = $('#dmPumpkin'); if (dp) dp.checked = !!state.pumpkinOn;
    const dpl = $('#dmPumpkinLevel'); if (dpl && document.activeElement !== dpl) dpl.value = state.pumpkinLevel || 5;
    const hs = hitStates();
    Object.keys(HIT_STATE_INPUT).forEach(id => {
      const box = $('#' + id);
      if (box) box.checked = !!hs[HIT_STATE_INPUT[id]];
    });
    const hc = $('#hsCrit');
    if (hc && document.activeElement !== hc) hc.value = String(state.singleCrit == null ? -1 : state.singleCrit);
    const badge = $('#dmTaken');
    if (badge) { badge.textContent = '易伤 ×1.3 · 静电 ×(1+10%/层) · 相乘'; badge.className = 'badge good'; }
    if (single) renderDamageSingle(); else renderDamageCycle();
    renderDamagePerHit();
    renderJumpBanner();     /* C3：快照回单跳时页头必须标明这是单跳 0/1 口径 */
  }

  const fieldHtml = rows => rows.map(([k, v]) => `<div class="field"><label>${k}</label><span class="num">${v}</span></div>`).join('');

  function renderDamageCycle() {
    const r = state._result;
    const bd = $('#dmBounds'); if (bd) bd.innerHTML = '';   // 口径边界只属于单跳结果区
    if (!r) { txt('#dmBig', '—'); return; }
    txt('#dmBig', fmt(r.dps)); txt('#dmUnit', '/秒');
    txt('#dmBigLabel', '对当前敌人模型 · 长期平均');
    const box = $('#dmMeta');
    if (box) box.innerHTML = fieldHtml([
      ['总伤', fmt(r.total)], ['击杀时间', finiteNum(r.killTime) ? r.killTime.toFixed(1) + 's' : '—'],
      ['技能轴周期', (r.cycle || 0).toFixed(1) + 's'], ['施法次数', fmtInt(r.casts)],
      ['静电层数', (r.electroStacks || 0) + ' 层']
    ]);
    renderZones(r, { box: '#dmZoneTable', hint: '#dmZoneHint', note: '#dmNote', mode: 'cycle' });
  }

  /* ------------------------------------------------------------ 单跳状态代价徽标（B2 / DESIGN §2.1 §2.2）
     「这一位值多少」的算数只在引擎里有一份：Engine.singleShotStateCosts 翻这一位、
     用 singleShot().hz.total 相除；其余 9 位、暴击判定、静电层数、真气/近敌、技能全取当前值。
     不乘任何覆盖率、不走系数表（单跳红线，AGENTS.md §五）。这里只剩缓存 + 渲染：
     缓存是 UI 事务，引擎保持纯函数；同一份口径不许在界面里再实现一遍（AGENTS.md §六.2）。 */
  let hsCostCache = { sig: '', table: null };

  function hitStateCostSig(c, skillId, o, on) {
    try { return JSON.stringify([skillId, o.critHit, o.stacks, o.chi, o.near, on, c]); }
    catch (e) { return ''; }
  }

  /* 返回引擎原样的 {ok, costs:{k:{pct,before,after,on}}, base, reason?}。
     算不出（ok:false）时把原因抛给渲染层，由它整体隐藏徽标并 console.warn——
     界面不许自己拿 before 再除一次，也不许拿主数字当基准（基准是引擎算的）。
     base 参数保留只为调用点签名不变：以前拿它当「当前 mask 的 total」用，现在引擎自己算，
     界面传进来的数一条都不参与运算。 */
  function hitStateCosts(c, skillId, o, on, base) {
    const sig = hitStateCostSig(c, skillId, o, on);
    if (hsCostCache.sig !== sig) hsCostCache = { sig: sig, table: null };
    if (!hsCostCache.table) {
      const t = E.singleShotStateCosts(c, skillId, {
        states: on, critHit: o.critHit, stacks: o.stacks, chi: o.chi, near: o.near
      });
      if (!t || t.ok !== true) throw new Error((t && (t.message || t.reason)) || '引擎没有返回状态代价');
      hsCostCache.table = t.costs;
    }
    return hsCostCache.table;
  }

  function clearHitStateCosts() {
    const box = $('#dmHitStates'); if (!box) return;
    box.classList.add('costfail');
    box.querySelectorAll('[data-hitcost]').forEach(n => {
      n.textContent = ''; n.removeAttribute('title'); n.removeAttribute('aria-label');
    });
  }

  function renderHitStateCosts(c, skillId, o, on, base) {
    const box = $('#dmHitStates'); if (!box) return;
    const nodes = box.querySelectorAll('[data-hitcost]');
    if (!nodes.length) return;
    let costs;
    try { costs = hitStateCosts(c, skillId, o, on, base); }
    catch (e) {
      clearHitStateCosts();
      console.warn('单跳状态徽标算不出，已整体隐藏（这一发的数字不受影响）：', e);
      return;
    }
    box.classList.remove('costfail');
    nodes.forEach(n => {
      const k = n.dataset.hitcost, x = costs[k], label = HIT_STATE_LABEL[k] || k;
      if (!x || x.pct == null) {
        n.className = 'badge cost na';
        n.textContent = '—';
        n.title = label + '：基准为 0，算不出比率';
        n.setAttribute('aria-label', n.title);
        return;
      }
      const p = x.pct, checked = !!on[k];
      const pair = '不成立 ' + fmt(x.before) + ' → 成立 ' + fmt(x.after) + '（' + fmtPct(p, 2) + '）';
      if (p === 0) {
        n.className = 'badge cost na';
        n.textContent = '—';
        n.title = label + '：这个状态对当前技能的这一发没有影响（引擎给的 Δ 正好是 0）';
      } else if (Math.abs(p) < 0.05) {
        n.className = 'badge cost zero';
        n.textContent = '≈0';
        n.title = label + '：' + pair + '，四舍五入不到 0.1%；' + (checked ? '当前已勾选' : '当前未勾选');
      } else {
        n.className = 'badge cost ' + (p > 0 ? 'up' : 'down');
        n.textContent = (checked ? '已含 ' : '勾上 ') + fmtPct(p, 1);
        n.title = label + '：' + (checked ? '当前已勾选，这一发已含它' : '当前未勾选，勾上才按这个数算')
          + '；' + pair + '；其余状态按你当前勾选固定';
      }
      n.setAttribute('aria-label', n.title);
    });
  }


  /* 施放次序型技能（真源 EveryNthCastEffect）：三重击/震地击/气弹每第 3 次换成强化形态。
     只在这一发是「第几次施放」上切换，不摊平均；默认第 1 次（普通）。 */
  function renderCastSelect(ab) {
    const field = $('#dmCastField'), sel = $('#dmCast'), note = $('#dmCastNote');
    if (!field || !sel) return;
    const c = ab && ab.cycle;
    if (!c || !c.every) { field.style.display = 'none'; sel.innerHTML = ''; if (note) note.textContent = ''; return; }
    field.style.display = '';
    const cur = Math.min(c.every, Math.max(1, state.castIndex || 1));
    state.castIndex = cur;
    const opts = [];
    for (let i = 1; i <= c.every; i++) {
      opts.push('<option value="' + i + '"' + (i === cur ? ' selected' : '') + '>第 ' + i + ' 次' + (i === c.every ? '（强化）' : '') + '</option>');
    }
    sel.innerHTML = opts.join('');
    if (note) note.textContent = '每第 ' + c.every + ' 次施放替换为强化形态，不是同一发叠两段';
  }
  /* 多实例技能：这一发由几个独立伤害实例组成。每段各自算元素乘区、暴击、
     ±10% 浮动与取整，最后相加；所以必须逐段列出，不能只给一个合计数。 */
  function renderParts(hz, skillId) {
    const box = $('#dmParts'); if (!box) return;
    const parts = (hz && hz.parts) || [];
    const cyc = hz && hz.cycle;
    if (parts.length <= 1 && !cyc) { box.innerHTML = ''; return; }
    const total = Math.max(1, hz.total);
    const raw = (state.partCrit && state.partCrit[skillId]) || [];
    const critOpt = v => v === 1 ? '暴击' : v === 0 ? '未暴击' : '跟随全局';
    let html = '';
    if (cyc) {
      html += '<div class="note" style="font-size:var(--fs-caption);line-height:1.7;margin:6px 0 8px">'
        + '<span class="tag">施放次序</span>这是第 <b>' + (state.castIndex || 1) + '</b> 次施放；每第 <b>' + cyc + '</b> 次替换为强化形态（真源 EveryNthCastEffect，<b>不是</b>同一发叠两段）。</div>';
    }
    if (parts.length > 1) {
      html += '<div class="note" style="font-size:var(--fs-caption);line-height:1.7;margin:6px 0 8px">'
        + '这一发由 <b>' + parts.length + '</b> 个<b>独立伤害实例</b>组成：每段各自结算元素乘区、暴击、±10% 浮动与取整，再相加成上面的合计。'
        + '逐段可单独指定暴击；不指定就跟随上面的整发判定。</div>';
    }
    html += '<table class="cmptable"><thead><tr><th>#</th><th>元素</th><th>倍率</th><th>伤害</th><th>暴击口径</th><th>占这一发</th></tr></thead><tbody>';
    parts.forEach((p, i) => {
      const v = raw[i] == null ? -1 : raw[i];
      const sel = [-1, 1, 0].map(k => '<option value="' + k + '"' + (k === v ? ' selected' : '') + '>' + critOpt(k) + '</option>').join('');
      html += '<tr><td class="num">' + (i + 1) + '</td>'
        + '<td>' + (ELE_LABEL[p.ele] || p.ele || '—') + '</td>'
        + '<td class="num">' + (Math.round(p.pct * 10) / 10) + '%</td>'
        + '<td class="num gold">' + fmt(p.value) + '</td>'
        + '<td><select class="selmini" data-partcrit="' + i + '">' + sel + '</select></td>'
        + '<td class="num">' + (p.value / total * 100).toFixed(0) + '%</td></tr>';
    });
    box.innerHTML = html + '</tbody></table>';
  }

  function abCycle() {
    const a = allAbilities().find(x => x.id === dmSkillId());
    return a && a.cycle && a.cycle.every ? a.cycle : null;
  }

  function renderDamageSingle() {
    const c = cfg();
    const skillId = dmSkillId();
    /* 单跳口径只在引擎里实现一次（E.singleShot），本页只负责把结果排版。 */
    const singleOpts = {
      states: hitStates(),
      critHit: (state.singleCrit != null && state.singleCrit >= 0) ? state.singleCrit : undefined,
      stacks: state.singleStacks == null ? undefined : state.singleStacks,
      chi: state.chi || 0,
      near: state.near || 0,
      triggers: state.triggers || {},
      castIndex: (abCycle() ? (state.castIndex || 1) : undefined),
      /* 多实例技能（如烈焰雷电：一段闪电一段火焰）逐段指定暴击。
         -1 表示「跟随上面的整发判定」，引擎会退回到全局 critHit。 */
      critParts: (function () {
        const raw = (state.partCrit && state.partCrit[skillId]) || null;
        if (!raw || !raw.length) return undefined;
        return raw.map(v => (v === 0 || v === 1) ? v : -1);
      })()
    };
    let r;
    try {
      r = E.singleShot(c, skillId, singleOpts);
    } catch (e) {
      /* 主数字都算不出时，旁边那排徽标不能留着上一次技能的旧值。 */
      clearHitStateCosts();
      showError('单跳口径', e); return;
    }
    const ab = r.ab, agg = r.agg, hz = r.hz, stacks = r.stacks, stConf = r.states, untouched = r.untouched;
    /* 状态横幅：放在大数字正上方，替用户回答「现在这个数是什么档」。
       勾选即视为确认（用户 2026-11-30 拍板），所以不再强制额外确认按钮，但必须一眼看出是全开还是已按实际勾选。 */
    const conf = $('#dmConf');
    if (conf) {
      const on = HIT_STATE_IDS.filter(k => stConf[k]).map(k => HIT_STATE_LABEL[k]);
      const multi = !!(r.hz && r.hz.parts && r.hz.parts.length > 1);
      const critTxt = (state.singleCrit === 1 ? '这发暴击' : state.singleCrit === 0 ? '这发未暴击' : '暴击按期望') + (multi ? '（多实例，逐段可在下方单独指定）' : '');
      if (untouched) {
        conf.className = 'dmconf';
        conf.innerHTML = `<span class="tag">上限参照</span>当前 ${on.length} 项状态<b>全开</b>（${on.join('、')}）、${critTxt} —— 这是理论上限，<b>不是实战值</b>。取消不成立的勾选，数字立刻按你确认的状态重算。`;
      } else {
        conf.className = 'dmconf set';
        conf.innerHTML = `<span class="tag">已确认</span>按你勾选的 <b>${on.length} 项</b>成立：${on.length ? on.join('、') : '全部不成立'} · ${critTxt} —— 其余状态一律按 0 计，不摊覆盖率。`;
      }
    }
    txt('#dmBig', fmt(hz.total)); txt('#dmUnit', '这一发');
    txt('#dmBigLabel', ab.name + (untouched ? ' · 全开上限参照，请逐项核对' : ' · 按你确认的状态'));
    const box = $('#dmMeta');
    if (box) box.innerHTML = fieldHtml([
      ['技能', ab.name], ['命中段数', hz.hits + ' 段'],
      ...(hz.parts && hz.parts.length > 1 ? [['伤害实例', hz.parts.length + ' 个（各自独立结算）']] : []),
      ['等效倍率', ((hz.total / Math.max(1, agg.weaponDamage)) * 100).toFixed(0) + '%'],
      ['静电层数', stacks + ' 层'], ['结构口径', '相乘（已定论）'],
      ['确认状态', hitStateNames()],
      ['动态增益', (state.auraOn ? '烈焰光环 Lv' + (state.auraLevel || 10) : '光环 —') + ' · ' + (state.manaFill == null ? '充盈 自动(单跳满盈)' : '充盈 ' + state.manaFill + '%') + ' · ' + (state.pumpkinOn ? '丰收之怒 Lv' + (state.pumpkinLevel || 5) : '丰收之怒 —')],
      ['暴击判定', state.singleCrit === 1 ? '这发暴击' : state.singleCrit === 0 ? '这发未暴击' : '暴击期望'],
      ...(r.dot && r.dot.total > 0
        ? [['附带持续伤害', fmt(r.dot.total) + '（' + r.dot.dur + ' 秒内 ' + r.dot.ticks + ' 跳，不并入这一发）']]
        : []),
      ...(r.triggers || []).filter(t => t.active).map(t => [t.name, fmt(t.total) + (t.kind === 'talent' && !(t.dur > 0)
        ? '（一次性爆炸，按暴击期望，不并入这一发）'
        : '（' + t.dur + ' 秒内 ' + t.ticks + ' 跳，触发型额外伤害，不并入这一发）')])
    ]);
    renderBounds();
    /* 「这一次触发了什么」：只在真有这件传奇、技能也对得上时才出现整块，
       避免没穿的人看到一排无关勾选。勾上就是用户确认这一次触发了。 */
    const tWrap = $('#dmTriggers'), tBox = $('#dmTriggerBox');
    if (tWrap && tBox) {
      const list = r.triggers || [];
      tWrap.style.display = list.length ? '' : 'none';
      if (list.length) {
        tBox.innerHTML = list.map(t => `<label class="fitem" title="${t.why}"><span>${t.name}</span><input type="checkbox" data-trig="${t.id}"${state.triggers && state.triggers[t.id] === 1 ? ' checked' : ''}></label>`).join('')
          + (list.some(t => !t.active && t.reason) ? `<div class="note" style="grid-column:1/-1;font-size:var(--fs-caption)">${list.filter(t => !t.active && t.reason).map(t => t.reason).join('；')}</div>` : '');
      }
    }
    renderParts(hz, skillId);
    renderZones(null, { zones: hz, box: '#dmZoneTable', hint: '#dmZoneHint', note: '#dmNote', mode: 'single' });
    const note = $('#dmNote');
    if (note) note.innerHTML =
      `<div class="dim" style="font-size:var(--fs-caption);line-height:1.7">
        命中瞬间成立的状态：${hitStateNames()}；其余状态一律按 0 计，不摊任何覆盖率。
        静电 ${stacks} 层 × 10%/层（线性加算），静电 × 易伤相乘（已定论）。
      </div>`;
    /* 徽标放最后：先让「这一发」出来，再算 10 个状态各值多少（B2）。 */
    renderHitStateCosts(c, skillId, singleOpts, singleOpts.states, hz.total);
  }

  function renderDamagePerHit() {
    const box = $('#dmPerHit'); if (!box) return;
    let list = [];
    try {
      /* 这张表标的是「单发」，必须与上面的「单跳计算」同口径。
         单跳口径的唯一落点是 E.singleShotAll；旧版调 perHitTable（周期口径、吃覆盖率），
         同一技能会给出两个数（实测差 14.5%），等于把两条口径混用。 */
      const r = E.singleShotAll(cfg(), {
        states: hitStates(),
        critHit: (state.singleCrit != null && state.singleCrit >= 0) ? state.singleCrit : undefined,
        stacks: state.singleStacks == null ? undefined : state.singleStacks
      });
      list = r.rows || [];
    } catch (e) { showError('全技能单发', e); }
    if (!list.length) { box.innerHTML = '<div class="empty">暂无可计算的技能</div>'; return; }
    const typeName = { basic: '普攻', strong: '强力', special: '特殊' };
    let html = '<table class="cmptable"><thead><tr><th>技能</th><th>类型</th><th>单发</th><th>相对武器倍率</th></tr></thead><tbody>';
    list.forEach(x => {
      const hasDmg = x.pct > 0 || x.total > 0;
      html += `<tr><td>${x.name}</td><td>${typeName[x.type] || x.type || '—'}</td>`
        + `<td class="num">${hasDmg ? fmt(x.total) : '<span class="muted">非伤害技能</span>'}</td>`
        + `<td class="num gold">${x.pct ? x.pct.toFixed(0) + '%' : '—'}</td></tr>`;
    });
    box.innerHTML = html + '</tbody></table>';
  }

  /* ------------------------------------------------------------ 证据台账（B9） */
  /* 数据只有一份真源：truth/claims.json（构建期投影到 kb-data.js 的 facts.evidence.items）。
     三区：已定论（aligned，只读）/ 未定论（conflict · gap · unverified，可登记验证结论）/ 未建模（gap，只说明影响与验法）。
     本文件不持有任何「可改值」的口径开关：数值只来自 data.js / engine.js，
     登记只写本机证据（NOTES），不进引擎、不改 claims.json。 */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const LEDGER_ST = {
    conflict: { label: '冲突', cls: 'bad', rank: 0 },
    gap: { label: '未建模', cls: 'warn', rank: 1 },
    unverified: { label: '待验', cls: 'mute', rank: 2 }
  };
  const LEDGER_GRADE = { '官方': 'good', '逆向SO': 'good', '逆向推断': 'mute', '推断': 'mute', '未验证': 'warn' };
  const NOTE_VERDICTS = [['confirmed', '已确认'], ['contradicts', '与真源不符'], ['later', '暂时不验']];
  let NOTES = {};   // { [claimId]: { verdict, note, date, ts } } —— 只是证据登记，不进引擎

  function ledgerEv() {
    const kb = (typeof window !== 'undefined' && window.DESKRAWL_KB) || null;
    return (kb && kb.facts && kb.facts.evidence) || null;
  }
  function ledgerItems() {
    const ev = ledgerEv();
    return (ev && Array.isArray(ev.items)) ? ev.items : [];
  }
  function ledgerOpen() {
    return ledgerItems().filter(x => x.status !== 'aligned')
      .sort((a, b) => ((LEDGER_ST[a.status] ? LEDGER_ST[a.status].rank : 9) - (LEDGER_ST[b.status] ? LEDGER_ST[b.status].rank : 9))
        || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  function firstSentence(t) {
    const s = String(t || '').trim();
    if (!s) return '—';
    const i = s.search(/[。；;]/);
    return i >= 0 ? s.slice(0, i + 1) : s;
  }
  function persistNotes() {
    safeRun('保存台账登记', () => Store.savePending(NOTES));
    scheduleDraft();
    updateScopeBadge();
  }

  /* 单跳结果区的「口径边界」：只列 status=gap 且 affects 含 single 的条目（按编号升序），
     标签用 claims.json 的 short；一条未建模项都没有时整行不渲染（不写「无」这种废话）。 */
  function renderBounds() {
    const box = $('#dmBounds');
    if (!box) return;
    const gaps = ledgerItems()
      .filter(x => x.status === 'gap' && (x.affects || []).indexOf('single') >= 0)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    if (!gaps.length) { box.innerHTML = ''; return; }
    box.innerHTML = '口径边界：本结果不含 '
      + gaps.map(x => `<b>${esc(x.short || x.claim)}</b>（${esc(x.id)}）`).join(' · ')
      + ` · <a data-lg="${esc(gaps[0].id)}">查看台账</a>`;
  }

  function ledgerReg(x, n) {
    const opts = NOTE_VERDICTS.map(([v, label]) => `<option value="${v}"${n.verdict === v ? ' selected' : ''}>${label}</option>`).join('');
    let html = `<div class="lgreg">
      <div class="row"><label>你的结论</label><select data-nv="${esc(x.id)}"><option value="">未登记</option>${opts}</select></div>
      <div class="row"><label>日期</label><input type="date" data-nd="${esc(x.id)}" value="${esc(n.date || '')}"></div>
      <div class="row note"><label>备注</label><input type="text" data-nn="${esc(x.id)}" value="${esc(n.note || '')}" placeholder="怎么测的、测出多少（只存本机，不改数值）"></div>`;
    if (n.verdict === 'contradicts') html += `<div class="lgflag bad">已标红：你登记「与真源不符」。改真源只能改 <code>truth/claims.json</code>，这里不改数。</div>`;
    return html + '</div>';
  }

  function ledgerCard(x) {
    const st = LEDGER_ST[x.status] || { label: x.status, cls: 'mute' };
    const gradeCls = LEDGER_GRADE[x.grade] || 'mute';
    const n = NOTES[x.id] || {};
    let html = `<div class="lgcard" id="lg-${esc(x.id)}" data-id="${esc(x.id)}">
      <div class="hd"><span class="ix">${esc(x.id)}</span><span class="t">${esc(x.claim)}</span>
        <span class="badge ${gradeCls}" title="证据等级">${esc(x.grade)}</span>
        <span class="badge ${st.cls}">${esc(st.label)}</span></div>
      <div class="bd">
        <div class="lgline"><span class="k">我们的做法</span>${esc(x.ours || '—')}</div>
        <div class="lgline"><span class="k">游戏事实</span>${esc(x.truth || '—')}</div>
        ${x.impact ? `<div class="lgline"><span class="k">影响</span>${esc(x.impact)}</div>` : ''}
        ${x.how ? `<div class="lgline"><span class="k">怎么验</span>${esc(x.how)}</div>` : ''}`;
    if (x.status === 'gap') html += '<div class="lgflag">本项未建模 ⇒ 当前结果不含这部分；这里不给输入框，填了也不会进计算。</div>';
    if (x.site) html += `<div class="lgsite">落点：${esc(x.site)}</div>`;
    if (x.status === 'conflict' || x.status === 'unverified') html += ledgerReg(x, n);
    return html + '</div></div>';
  }

  function renderLedger() {
    const box = $('#ledgerBody'); if (!box) return;
    const ev = ledgerEv(), items = ledgerItems();
    if (!items.length) {
      box.innerHTML = '<div class="empty">台账数据没加载：缺 <code>knowledge/kb-data.js</code> 的 facts.evidence.items。跑 <code>node tools/build-kb.mjs</code> 后刷新。</div>';
      return;
    }
    const cnt = s => items.filter(x => x.status === s).length;
    const open = ledgerOpen();
    const aligned = items.filter(x => x.status === 'aligned');
    let html = `<div class="lgsum"><b>${fmtInt(items.length)} 条</b>对账 · 已定论 <b>${fmtInt(aligned.length)}</b> · 未定论 <b>${fmtInt(open.length)}</b>（冲突 ${fmtInt(cnt('conflict'))} · 未建模 ${fmtInt(cnt('gap'))} · 待验 ${fmtInt(cnt('unverified'))}）`
      + (ev.lastReview ? ` · 复核 ${esc(ev.lastReview)}` : '') + '</div>';

    html += `<div class="lgsec"><h4>未定论 · ${fmtInt(open.length)} 条（可登记结论，不改数值）</h4>`;
    if (!open.length) html += '<div class="dhint">全部有定论。</div>';
    open.forEach(x => { html += ledgerCard(x); });
    html += '</div>';

    const byArea = {};
    aligned.forEach(x => { const a = x.area || '其他'; (byArea[a] = byArea[a] || []).push(x); });
    html += `<div class="lgsec"><h4>已定论 · ${fmtInt(aligned.length)} 条（只读）</h4>
      <details class="lgzone"><summary>展开已定论（按领域分组，可搜索）</summary>
      <input class="lgsearch" id="lgSearch" type="text" placeholder="搜编号 / 关键词，例如 A01、静电、暴击">
      <div id="lgRows">`;
    Object.keys(byArea).forEach(area => {
      const list = byArea[area];
      html += `<details class="lgzone" data-area="${esc(area)}"><summary>${esc(area)} · ${fmtInt(list.length)} 条</summary>`;
      list.forEach(x => {
        const q = [x.id, x.claim, x.truth, x.area].join(' ').toLowerCase();
        html += `<div class="lgitem"><div class="lgrow" data-row="${esc(x.id)}" data-q="${esc(q)}">
            <span class="id">${esc(x.id)}</span><span class="q">${esc(x.claim)}</span></div>
          <div class="lgline" data-more="${esc(x.id)}" style="display:none;padding:2px 6px 8px 50px"><span class="k">游戏事实</span>${esc(firstSentence(x.truth))}</div></div>`;
      });
      html += '</details>';
    });
    html += '</div></details></div>';

    html += `<div class="lgsec"><h4>怎么用</h4><div class="lghelp">
      1. <b>回答「这一发打多少」之前</b>先看未定论区：命中哪一条，回答里就要点明边界。<br>
      2. <b>已定论</b>是只读事实（官方 / SO 直出），可以当结论用；<b>未建模</b>表示当前结果根本不含这部分，只能说明影响与验法。<br>
      3. 登记只把「你在游戏里验到了什么」记在本机，<b>不改任何数值</b>；要改结论只能改 <code>truth/claims.json</code>，再跑 <code>node tools/reconcile.mjs --write</code>。<br>
      4. 单跳结果下方的「口径边界」一行，列的就是与本口径相关的未建模项。
    </div></div>`;
    box.innerHTML = html;
  }

  function openLedger() {
    const d = $('#ledgerDrawer'); if (!d) return;
    const sd = $('#saveDrawer'); if (sd) sd.classList.remove('on');
    safeRun('证据台账', renderLedger);
    d.classList.add('on');
    const s = $('#scrim'); if (s) s.classList.add('on');
  }
  function closeLedger() {
    const d = $('#ledgerDrawer'); if (!d) return;
    d.classList.remove('on');
    const s = $('#scrim'); if (s) s.classList.remove('on');
  }
  /* 从结果区「查看台账」跳过来：展开折叠层、滚到该条、高亮 2 秒 */
  function jumpLedger(id) {
    openLedger();
    const card = $('#lg-' + id);
    if (!card) { toast('台账里没有 ' + id + '（kb-data.js 可能未更新）'); return; }
    let p = card.parentElement;
    while (p) { if (p.tagName === 'DETAILS') p.open = true; p = p.parentElement; }
    card.classList.add('hl');
    try { card.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { card.scrollIntoView(); }
    setTimeout(() => card.classList.remove('hl'), 2000);
  }

  function bindLedger() {
    const close = $('#ledgerClose'); if (close) close.onclick = closeLedger;
    const btn = $('#btnLedger'); if (btn) btn.onclick = openLedger;
    const scrim = $('#scrim'); if (scrim) scrim.addEventListener('click', closeLedger);
    const body = $('#ledgerBody'); if (!body) return;
    body.addEventListener('click', e => {
      const row = e.target.closest('[data-row]');
      if (!row) return;
      const more = row.parentElement.querySelector('[data-more]');
      if (more) more.style.display = more.style.display === 'none' ? 'block' : 'none';
    });
    body.addEventListener('input', e => {
      const t = e.target;
      if (t.id !== 'lgSearch') return;
      const q = String(t.value || '').trim().toLowerCase();
      Array.from(body.querySelectorAll('#lgRows details[data-area]')).forEach(g => {
        let hit = 0;
        Array.from(g.querySelectorAll('.lgitem')).forEach(it => {
          const row = it.querySelector('[data-q]');
          const qq = (row && row.dataset.q) || '';
          const on = !q || qq.indexOf(q) >= 0;
          it.style.display = on ? '' : 'none';
          if (on) hit++;
        });
        g.style.display = hit ? '' : 'none';
        if (q) g.open = true;
      });
    });
    body.addEventListener('change', e => {
      const t = e.target;
      const id = t.dataset.nv || t.dataset.nd || t.dataset.nn;
      if (!id) return;
      const cur = NOTES[id] || (NOTES[id] = { verdict: '', note: '', date: '', ts: 0 });
      if (t.dataset.nv != null) cur.verdict = t.value;
      else if (t.dataset.nd != null) cur.date = t.value;
      else cur.note = String(t.value || '').slice(0, 200);
      cur.ts = Date.now();
      if (!cur.verdict && !cur.note && !cur.date) delete NOTES[id];
      persistNotes();
      if (t.dataset.nv != null) safeRun('证据台账', renderLedger);   // 结论变了要立刻显示红点/标红
    });
  }

  /* ------------------------------------------------------------ 装备取舍（一期） */
  let _cmpMode = 'gear', _cmpInputKey = '', _cmpPayload = null;
  const slotLabel = k => (SLOTS.find(s => s[0] === k) || [k, k])[1];
  const RARITIES = [['legendary', '传奇'], ['ancient', '远古传奇'], ['blackMist', '黑雾'], ['divine', '神圣（固定表）']];

  function bindCompare() {
    const mode = $('#cmpMode');
    if (mode) mode.addEventListener('click', e => {
      const b = e.target.closest('button[data-cm]');
      if (!b) return;
      _cmpMode = b.dataset.cm;
      $$('#cmpMode button').forEach(x => x.classList.toggle('on', x === b));
      renderCompareInput(true);
    });
    const enc = $('#cmpEnc');
    if (enc) {
      [['', '沿用当前敌人'], ...(D.ENCOUNTERS || []).map(x => [x.id, x.name])].forEach(([v, n]) => {
        const o = el('option', null, n); o.value = v; enc.appendChild(o);
      });
      enc.addEventListener('change', e => { if (e.target.value) safeRun('场景预设', () => applyEncounter(e.target.value, true)); });
    }
    const run = $('#cmpRun');
    if (run) run.onclick = () => withBusy(run, '对比中', () => safeRun('装备取舍', runCompare));
    const apply = $('#cmpApply'); if (apply) apply.onclick = () => safeRun('应用优者', applyCompareWinner);
    const box = $('#cmpInput');
    if (box) box.addEventListener('click', e => {
      const fill = e.target.closest('[data-fill-tal]');
      if (!fill) return;
      const side = fill.dataset.fillTal;
      $$(`[data-side="${side}"][data-tal]`).forEach(n => {
        const v = state.talents[n.dataset.tal] || 0;
        n.value = Math.min(v, parseInt(n.max, 10) || 1);
      });
      toast('已把当前天赋填入方案 ' + side);
    });
  }

  function cmpCfg() {
    const c = cfg();
    const dur = clampInt(($('#cmpDur') || {}).value, 20, 180, state.duration);
    // 固定周期口径：配装取舍看长期平均。单跳那一发需逐项确认状态，没有配装意义，
    // 已收敛到「伤害计算」页；这里绝不用覆盖率=100% 伪装单跳（那既不确认状态也不是单跳）。
    return { cfg: c, duration: dur, scope: 'cycle' };
  }

  function renderCompare() {
    const enc = $('#cmpEnc'); if (enc && document.activeElement !== enc) enc.value = state.encounter || '';
    const dur = $('#cmpDur'); if (dur && document.activeElement !== dur) dur.value = state.duration;
    txt('#cmpBadge', '周期期望 · 按场景加权');
    renderCompareInput();
  }

  function affixSelect(side, field, chosen) {
    let h = `<select data-side="${side}" data-field="${field}">`;
    AFFIX_OPTS.forEach(o => { h += `<option value="${o.id}" ${+chosen === o.id ? 'selected' : ''}>${o.name}</option>`; });
    return h + '</select>';
  }

  function renderCompareInput(force) {
    const key = _cmpMode + '|' + state.classKey;
    if (!force && _cmpInputKey === key) return;
    _cmpInputKey = key;
    const box = $('#cmpInput'); if (!box) return;
    let h = '';
    if (_cmpMode === 'gear') {
      const col = (side, ilvl, rarity, roll) => `<div class="cmpcol">
        <h4>装备 ${side}</h4>
        <div class="field"><label>装分</label><div class="val"><input type="number" data-side="${side}" data-field="ilvl" min="100" max="1200" step="10" value="${ilvl}" style="width:70px"></div></div>
        <div class="field"><label>稀有度</label><div class="val"><select data-side="${side}" data-field="rarity">${RARITIES.map(([v, n]) => `<option value="${v}" ${v === rarity ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
        <div class="field"><label>掷骰档</label><div class="val"><select data-side="${side}" data-field="roll"><option value="1" ${roll === 1 ? 'selected' : ''}>中值</option><option value="1.15" ${roll === 1.15 ? 'selected' : ''}>满掷</option></select></div></div>
        ${[0, 1, 2, 3].map(i => `<div class="field"><label>随机词缀 ${i + 1}</label><div class="val">${affixSelect(side, 'm' + i, [0, 4, 5, 2][i])}</div></div>`).join('')}
        <div class="field"><label>随机词缀 5</label><div class="val">${affixSelect(side, 'sub', 32)}</div></div>
      </div>`;
      h = `<div class="note" style="margin-bottom:12px">在<b>当前 12 件装备</b>的基础上，只替换所选部位的 A / B 两件各跑一次 simulate——这样差异只来自这一件，不会被“整套换掉”放大。仆从装备在仆从页配置。</div>
        <div class="field" style="max-width:260px;margin-bottom:12px"><label>替换部位</label><div class="val"><select id="cmpGearSlot">${EQ_DEFS.map(d => `<option value="${d.key}" ${d.key === (state._equipSlot || 'weapon') ? 'selected' : ''}>${d.name}</option>`).join('')}</select></div></div>
        <div class="grid2" style="grid-template-columns:1fr 1fr">${col('A', 700, 'legendary', 1)}${col('B', 850, 'legendary', 1.15)}</div>`;
    } else if (_cmpMode === 'talent') {
      const c = D.CLASSES[state.classKey] || {};
      const col = side => {
        let t = `<div class="cmpcol"><h4>方案 ${side}</h4><div class="talentgrid">`;
        (c.talents || []).forEach(row => (row.items || []).forEach(x => {
          t += `<div class="field"><label title="${x.name}">${x.name}${x.max > 1 ? ' ×' + x.max : ''}</label><div class="val"><input type="number" data-side="${side}" data-tal="${x.id}" min="0" max="${x.max || 1}" value="0" style="width:44px"></div></div>`;
        }));
        return t + '</div></div>';
      };
      h = `<div class="note" style="margin-bottom:12px">两套天赋各 70 点以内，专精行互斥与行门槛会校验。可先到「天赋」页点好，再用下面的按钮把当前分配填入 A / B。</div>
        <div class="inlinebtns" style="margin-bottom:12px"><button class="btn ghost" data-fill-tal="A">当前天赋填入 A</button><button class="btn ghost" data-fill-tal="B">当前天赋填入 B</button></div>
        <div class="grid2" style="grid-template-columns:1fr 1fr">${col('A')}${col('B')}</div>`;
    } else {
      const uniq = ['weapon', 'helm', 'shoulder', 'chest', 'gloves', 'belt', 'pants', 'boots', 'neck', 'ring'];
      h = `<div class="note" style="margin-bottom:12px">对指定部位的每条词条做<b>单条孤立试算</b>，按 DPS 增益排序。未计预算/部位竞争，数值取 ilvl700 传奇中值。</div>
        <div class="field" style="max-width:280px"><label>部位</label><div class="val"><select id="cmpSlot">${uniq.map(k => `<option value="${k}" ${k === state.slot ? 'selected' : ''}>${slotLabel(k)}</option>`).join('')}</select></div></div>`;
    }
    box.innerHTML = h;
    safeRun('范围提示', addRangeHints);
  }

  /* 对比用：复制当前 12 件，只把所选部位替换成 A / B 这一件 */
  function readGearBuild(side) {
    const q = f => { const n = $(`[data-side="${side}"][data-field="${f}"]`); return n ? n.value : ''; };
    const rarity = q('rarity');
    const valid = x => AFFIX_OPTS.some(o => o.id === x);
    const mains = ['m0', 'm1', 'm2', 'm3'].map(k => clampInt(q(k), 0, 300, 0)).filter(valid);
    const sub = clampInt(q('sub'), 0, 300, 0);
    const defKey = ($('#cmpGearSlot') || {}).value || state._equipSlot || 'weapon';
    const def = eqDef(defKey);
    const build = JSON.parse(JSON.stringify(eqBuild()));
    const item = {
      key: def.key, slot: def.slot, rarity: rarity, blackMist: rarity === 'blackMist',
      ilvl: clampInt(q('ilvl'), 100, 1200, 700), roll: parseFloat(q('roll')) || 1,
      main: [], secondary: []
    };
    if (rarity === 'divine' || rarity === 'ancientDivine') {
      const id = Object.keys((window.AffixMath && window.AffixMath.DIVINE_FIXED) || {}).find(x => window.AffixMath.DIVINE_FIXED[x].slot === String(def.name).replace(/\s*[①②]/g, ''));
      if (id) item.divineId = id;
    } else {
      item.main = mains;
      item.secondary = valid(sub) ? [sub] : [];
    }
    const i = build.slots.findIndex(x => x.key === def.key);
    if (i >= 0) build.slots[i] = item; else build.slots.push(item);
    build.classKey = state.classKey; build.element = state.element;
    return build;
  }

  function readTalents(side) {
    const out = {};
    $$(`[data-side="${side}"][data-tal]`).forEach(n => {
      const v = clampInt(n.value, 0, parseInt(n.max, 10) || 1, 0);
      if (v > 0) out[n.dataset.tal] = v;
    });
    return out;
  }

  function cmpTable(rows) {
    let h = '<table class="cmptable"><thead><tr><th>指标</th><th>A</th><th>B</th><th>差异</th></tr></thead><tbody>';
    rows.forEach(r => { h += `<tr><td>${r[0]}</td><td class="num">${r[1]}</td><td class="num">${r[2]}</td><td class="num diff">${r[3] || '—'}</td></tr>`; });
    return h + '</tbody></table>';
  }
  const aggRows = (a, b) => {
    const av = (a.agg || {}), bv = (b.agg || {});
    const xs = x => (1 + ((x.str || 0) + (x.dex || 0) + (x.int || 0)) / 100).toFixed(2) + '×';
    const cr = x => (1 + (x.cc || 0) / 100 * (x.cd || 0) / 100 * (1 - (x.critDR || 0))).toFixed(2) + '×';
    return [
      ['主属性倍率', xs(av), xs(bv), ''], ['暴击期望', cr(av), cr(bv), ''],
      ['元素 + 全伤', (1 + ((av[state.element] || 0) + (av.all || 0)) / 100).toFixed(2) + '×',
        (1 + ((bv[state.element] || 0) + (bv.all || 0)) / 100).toFixed(2) + '×', '']
    ];
  };

  function runCompare() {
    const base = cmpCfg();
    const verdict = $('#cmpVerdict'), out = $('#cmpResult'), applyBtn = $('#cmpApply');
    if (applyBtn) applyBtn.style.display = '';
    _cmpPayload = null;
    const warn = '';
    if (_cmpMode === 'gear') {
      if (!AF) { verdict.textContent = '装备数值模块未加载，无法计算。'; return; }
      const gbA = readGearBuild('A'), gbB = readGearBuild('B');
      let rA, rB;
      try {
        rA = E.simulate(Object.assign({}, base.cfg, { gearBuild: gbA }), { duration: base.duration, lite: true });
        rB = E.simulate(Object.assign({}, base.cfg, { gearBuild: gbB }), { duration: base.duration, lite: true });
      } catch (e) { showError('装备 A/B', e); return; }
      const d = rA.dps > 0 ? (rB.dps / rA.dps - 1) * 100 : 0;
      if (verdict) verdict.innerHTML = warn + `B 比 A <b>${fmtPct(d, 2)} DPS</b>（${fmt(rB.dps - rA.dps)} 秒伤）` +
        `<span class="sub">${Math.abs(d) < 0.5 ? '差距在误差内，不建议为它换装' : (d > 0 ? '建议换 B' : '建议留 A')} · 本页口径：周期期望</span>`;
      if (out) out.innerHTML = cmpTable([
        ['DPS', fmt(rA.dps), fmt(rB.dps), fmtPct(d, 2)],
        ['总伤', fmt(rA.total), fmt(rB.total), rA.total ? fmtPct((rB.total / rA.total - 1) * 100, 2) : '—'],
        ['击杀时间', finiteNum(rA.killTime) ? rA.killTime.toFixed(1) + 's' : '—', finiteNum(rB.killTime) ? rB.killTime.toFixed(1) + 's' : '—', ''],
        ...aggRows(rA, rB)
      ]) + '<div class="note" style="margin-top:10px">装备数值由装分×稀有度换算：其余 11 件沿用当前构筑，差异只来自被替换的这一件。仆从装备在仆从页配置。</div>';
      _cmpPayload = { gearBuild: d >= 0 ? gbB : gbA };
      if (applyBtn) applyBtn.textContent = '把优者装备应用到当前构筑（近似）';
    } else if (_cmpMode === 'talent') {
      const tA = readTalents('A'), tB = readTalents('B');
      const sum = t => Object.values(t).reduce((a, b) => a + b, 0);
      const c = D.CLASSES[state.classKey] || {};
      const conflict = t => (c.talents || []).some(row =>
        [10, 30, 60].includes(row.at) && (row.items || []).filter(x => (t[x.id] || 0) > 0).length > 1);
      if (sum(tA) > 70 || sum(tB) > 70 || conflict(tA) || conflict(tB)) {
        verdict.innerHTML = '<span class="red">点数超过 70 或专精行冲突</span><span class="sub">请检查专精行互斥后再对比。</span>';
        return;
      }
      let rA, rB;
      try {
        rA = E.simulate(Object.assign({}, base.cfg, { talents: tA }), { duration: base.duration, lite: true });
        rB = E.simulate(Object.assign({}, base.cfg, { talents: tB }), { duration: base.duration, lite: true });
      } catch (e) { showError('天赋 A/B', e); return; }
      const d = rA.dps > 0 ? (rB.dps / rA.dps - 1) * 100 : 0;
      if (verdict) verdict.innerHTML = warn + `B 比 A <b>${fmtPct(d, 2)} DPS</b>（${fmt(rB.dps - rA.dps)} 秒伤）` +
        `<span class="sub">${Math.abs(d) < 0.5 ? '差距在误差内' : (d > 0 ? '建议用方案 B' : '建议用方案 A')} · A ${sum(tA)} 点 / B ${sum(tB)} 点</span>`;
      if (out) out.innerHTML = cmpTable([
        ['DPS', fmt(rA.dps), fmt(rB.dps), fmtPct(d, 2)],
        ['总伤', fmt(rA.total), fmt(rB.total), ''],
        ['击杀时间', finiteNum(rA.killTime) ? rA.killTime.toFixed(1) + 's' : '—', finiteNum(rB.killTime) ? rB.killTime.toFixed(1) + 's' : '—', ''],
        ...aggRows(rA, rB)
      ]);
      _cmpPayload = { talents: d >= 0 ? tB : tA };
      if (applyBtn) applyBtn.textContent = '把优者天赋应用到当前构筑';
    } else {
      if (!AF) { /* 词条边际不依赖 affix.js，继续 */ }
      const slot = ($('#cmpSlot') || {}).value || state.slot;
      let rr;
      try { rr = E.rankAffixes(Object.assign({}, base.cfg, { slot: slot }), { duration: base.duration, lite: true }); }
      catch (e) { showError('词条边际', e); return; }
      if (verdict) verdict.innerHTML = warn + `已按「${slotLabel(slot)}」部位算出 <b>${(rr.list || []).length} 条</b>词条的边际收益`;
      let h = '<table class="cmptable"><thead><tr><th>词条</th><th>DPS 增益</th></tr></thead><tbody>';
      (rr.list || []).slice(0, 8).forEach(a => { h += `<tr><td>${a.name}</td><td class="num gold">${fmtPct(a.delta)}</td></tr>`; });
      h += '</tbody></table><div class="note" style="margin-top:10px">单条孤立试算，未计预算与部位竞争；数值取 ilvl700 传奇中值。若要按指定装分×稀有度算，见「装备」页的数值面板。</div>';
      if (out) out.innerHTML = h;
      if (applyBtn) applyBtn.style.display = 'none';
    }
    txt('#cmpStamp', new Date().toLocaleTimeString() + ' · 周期期望 · ' + base.duration + 's');
  }

  function applyCompareWinner() {
    if (!_cmpPayload) { toast('请先完成一次对比'); return; }
    if (_cmpPayload.gearBuild && AF) {
      state.gearBuild = JSON.parse(JSON.stringify(_cmpPayload.gearBuild));
      state._cache = {}; state._gearKey = null; state._affixCache = null;
      toast('已把胜出的那一件写回 12 件装备');
    } else if (_cmpPayload.talents) {
      state.talents = Object.assign({}, _cmpPayload.talents);
      toast('已应用胜出天赋');
    }
    safeRun('同步控件', syncAllInputs);
    safeRun('天赋页', renderTalents);
    safeRun('装备页', renderGear);
    recomputeAll();
  }

  /* ------------------------------------------------------------ 装备数值面板（一期） */
  function bindAffixLab() {
    const stat = $('#agStat');
    if (stat && AF) {
      AFFIX_OPTS.forEach(o => { const x = el('option', null, o.name); x.value = o.id; stat.appendChild(x); });
      stat.value = '0';
    }
    let agTimer = null;
    const recalc = () => {
      const spin = $('#agBusy'); if (spin) spin.classList.add('on');
      clearTimeout(agTimer);
      agTimer = setTimeout(() => {
        safeRun('装备数值面板', renderAffixLab);
        if (spin) spin.classList.remove('on');
      }, 130);
    };
    ['#agIlvl', '#agRarity', '#agRoll', '#agStat'].forEach(s => {
      const n = $(s); if (!n) return;
      n.addEventListener('input', recalc);
      n.addEventListener('change', recalc);
    });
  }

  function renderAffixLab() {
    if (!AF) { txt('#agFormula', '数值模块未加载'); return; }
    if (!$('#agStat')) return;
    const stat = clampInt(($('#agStat') || {}).value, 0, 300, 0);
    let ilvl = clampInt(($('#agIlvl') || {}).value, 100, 1200, 700);
    let rarity = ($('#agRarity') || {}).value || 'legendary';
    let roll = parseFloat(($('#agRoll') || {}).value) || 1;
    if (AF.PER_LEVEL[stat] == null) { txt('#agFormula', '该词条暂无反编译系数'); return; }
    if (rarity === 'divine') {
      txt('#agValue', '查固定表'); txt('#agRange', '见资料库'); txt('#agSum', '—');
      txt('#agFormula', '神圣 / 远古神圣走 DIVINE_FIXED 固定属性表，不走装分 × 稀有度公式。');
      return;
    }
    const wasBlack = rarity === 'blackMist';
    if (wasBlack) { ilvl = 850; roll = 1.15; rarity = 'legendary'; }
    const v = AF.affixValue(ilvl, rarity, stat, roll);
    const mid = AF.affixValue(ilvl, rarity, stat, 1);
    const max = AF.affixValue(ilvl, rarity, stat, 1.15);
    const percent = AF.PERCENT_STATS.has(stat);
    const fv = x => percent ? x.toFixed(1) + '%' : (x >= 10 ? String(Math.round(x)) : x.toFixed(2));
    txt('#agValue', fv(v));
    txt('#agRange', fv(mid) + ' / ' + fv(max));
    txt('#agSum', fv(mid * 4 + max) + '（仅数值相加）');
    txt('#agFormula', `公式：(1 + 稀有度加成 ${((AF.RARITY_BONUS[rarity] || 0) * 100).toFixed(0)}%) × 装分 ${ilvl} × 每级系数 ${AF.PER_LEVEL[stat]}${percent ? ' ×100' : ''} × 掷骰 ${roll} = ${v.toFixed(3)}${wasBlack ? '（黑雾按 850 / 满掷换算）' : ''}`);
  }

  /* ------------------------------------------------------------ talents */
  function talentPoints() { return Object.values(state.talents).reduce((a, b) => a + b, 0); }

  function capstoneRowIds(row) { return row.items.map(i => i.id); }

  /* 天赋每点收益：能加点的算「再投 1 点值多少」，已满点的算「洗掉这一点亏多少」。
     满 70 点时后一种才有意义——玩家要靠它判断该把哪一点挪走，所以两种都要出数字。 */
  function talentGains() {
    if (!E || typeof E.simulate !== 'function') return {};
    const stamp = JSON.stringify([state.classKey, state.element, state.primaryType, state.gear,
      state.gearBuild, state.talents, state.runeSlots, state.legendaries]);
    if (state._tpGain && state._tpGain.stamp === stamp) return state._tpGain.map;
    const out = {};
    try {
      const baseCfg = cfg();
      const base = E.simulate(baseCfg, { duration: 20, lite: true }).dps || 0;
      if (!base) return {};
      const c = D.CLASSES[state.classKey] || { talents: [] };
      const total = talentPoints();
      c.talents.forEach(row => {
        const locked = total < row.at;
        const isCap = [10, 30, 60].includes(row.at);
        const capTaken = isCap && row.items.some(o => (state.talents[o.id] || 0) > 0);
        row.items.forEach(tal => {
          const rank = state.talents[tal.id] || 0;
          const canAdd = !locked && rank < tal.max && total < 70 && !(capTaken && rank === 0);
          const canRemove = rank > 0;
          if (!canAdd && !canRemove) { out[tal.id] = null; return; }
          const clone = JSON.parse(JSON.stringify(baseCfg));
          clone.talents = Object.assign({}, clone.talents);
          if (canAdd) clone.talents[tal.id] = rank + 1;
          else if (rank > 1) clone.talents[tal.id] = rank - 1;
          else delete clone.talents[tal.id];
          const d = E.simulate(clone, { duration: 20, lite: true }).dps || 0;
          out[tal.id] = { add: canAdd, pct: (d / base - 1) * 100, maxed: rank >= tal.max };
        });
      });
    } catch (e) { showError('天赋收益试算', e); return {}; }
    state._tpGain = { stamp, map: out };
    return out;
  }

  function renderTalents() {
    const c = D.CLASSES[state.classKey] || { talents: [], name: '—' };
    const total = talentPoints();
    txt('#tpCount', total);
    txt('#phTpCls', c.name || '—');
    txt('#phTpPts', total + ' / 70');
    const tree = $('#talentTree'); tree.innerHTML = '';
    // 点数预算条（70 点上限，满额高亮）
    const budget = el('div', 'tp-budget');
    const pct = Math.min(100, total / 70 * 100);
    budget.innerHTML = `<div class="lbl"><span>天赋点数</span><span><b>${total}</b> / 70</span></div>
      <div class="bar"><i class="${total >= 70 ? 'full' : ''}" style="width:${pct}%"></i></div>`;
    tree.appendChild(budget);
    const gains = talentGains();
    c.talents.forEach(row => {
      const locked = total < row.at;
      const isCap = [10, 30, 60].includes(row.at);
      const r = el('div', 'trow' + (locked ? ' locked' : '') + (isCap ? ' caprow' : ''));
      r.innerHTML = `<div class="tmeta"><b class="num">${row.at}</b>${isCap ? '专精' : '门槛'}</div>`;
      const items = el('div', 'titems');
      row.items.forEach(tal => {
        const rank = state.talents[tal.id] || 0;
        const gain = gains[tal.id];
        const d = el('div', 'tal' + (rank ? ' on' : '') + (rank >= tal.max ? ' max' : ''));
        d.title = `${tal.name}（${rank}/${tal.max}）\n${tal.text}`;
        let gainTxt, gainCls;
        if (gain == null) {
          gainTxt = locked ? '未解锁' : (rank >= tal.max ? '已满' : '专精已占');
          gainCls = 'zero';
        } else if (gain.add) {
          if (gain.pct >= 0.05) { gainTxt = '↑' + gain.pct.toFixed(1) + '% / 点'; gainCls = 'up'; }
          else { gainTxt = '≈0% / 点'; gainCls = 'zero'; }
        } else {
          const loss = Math.abs(gain.pct);
          gainTxt = (gain.maxed ? '已满 · ' : '') + (loss >= 0.05 ? '洗掉亏 ' + loss.toFixed(1) + '%' : '洗掉 ≈0%');
          gainCls = loss >= 0.05 ? 'down' : 'zero';
        }
        // 等级徽章：这一点值多少秒伤（能加看增量，满点看洗掉会亏多少），扫一眼就知道该点哪
        const mag = (gain && isFinite(gain.pct)) ? Math.abs(gain.pct) : -1;
        const gd = mag >= 0
          ? (mag >= 5 ? 's' : mag >= 2 ? 'a' : mag >= 0.8 ? 'b' : 'c')
          : null;
        d.innerHTML = `<div class="n"><span>${tal.name}</span>${gd ? `<span class="gd gd-${gd}" title="按这 1 点的边际秒伤分档：S≥5% · A≥2% · B≥0.8% · C<0.8%">${gd.toUpperCase()}</span>` : ''}<span class="r ${rank >= tal.max ? 'maxr' : ''}">${rank}/${tal.max}</span></div>
          <div class="d">${tal.text}</div>
          <div class="pips">${Array.from({ length: Math.min(tal.max, 10) }, (_, i) => `<i class="${i < rank ? 'f' : ''}"></i>`).join('')}</div>
          <div class="tg ${gainCls}">${gainTxt}</div>`;
        d.onclick = () => {
          if (talentPoints() >= 70 && rank < tal.max) return;
          if (rank >= tal.max) return;
          if (isCap) {
            // 专精互斥：同排其它专精的点会被清掉——必须说出来，否则用户以为白点了
            const cleared = row.items.filter(o => o.id !== tal.id && (state.talents[o.id] || 0) > 0);
            row.items.forEach(o => { if (o.id !== tal.id) delete state.talents[o.id]; });
            if (cleared.length) toast('专精互斥：已清掉「' + cleared.map(o => o.name).join('、') + '」的点数');
          }
          state.talents[tal.id] = rank + 1;
          state._cache = {}; state._gearKey = null; state._affixCache = null;
          renderTalents(); recomputeAll();
        };
        d.oncontextmenu = e => {
          e.preventDefault();
          if (!rank) return;
          state.talents[tal.id] = rank - 1;
          if (!state.talents[tal.id]) delete state.talents[tal.id];
          state._cache = {}; state._gearKey = null; state._affixCache = null;
          renderTalents(); recomputeAll();
        };
        items.appendChild(d);
      });
      r.appendChild(items);
      tree.appendChild(r);
    });
    renderTalentSummary();
  }

  function renderTalentSummary() {
    const box = $('#tpSummary');
    if (!box) return;
    const cur = E.simulate(cfg(), { duration: state.duration, lite: true });
    const zero = Object.assign(cfg(), { talents: {} });
    const base = E.simulate(zero, { duration: state.duration, lite: true });
    const gain = base.dps ? (cur.dps / base.dps - 1) * 100 : 0;
    const tp = talentPoints();
    txt('#phTpGain', fmtPct(gain, 1));
    box.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:1px;background:var(--line);border:1px solid var(--line);margin-bottom:14px">
        <div style="background:var(--panel);padding:14px 16px"><div class="k" style="font-size:var(--fs-caption);color:var(--dim);letter-spacing:1.4px">当前天赋秒伤</div><div class="v num gold" style="font-size:var(--fs-heading)">${fmt(cur.dps)}</div></div>
        <div style="background:var(--panel);padding:14px 16px"><div class="k" style="font-size:var(--fs-caption);color:var(--dim);letter-spacing:1.4px">相对 0 点</div><div class="v num green" style="font-size:var(--fs-heading)">${fmtPct(gain, 1)}</div></div>
        <div style="background:var(--panel);padding:14px 16px"><div class="k" style="font-size:var(--fs-caption);color:var(--dim);letter-spacing:1.4px">每点平均收益</div><div class="v num" style="font-size:var(--fs-title)">${tp ? fmtPct(gain / tp) : '—'}</div></div>
        <div style="background:var(--panel);padding:14px 16px"><div class="k" style="font-size:var(--fs-caption);color:var(--dim);letter-spacing:1.4px">已投入</div><div class="v num" style="font-size:var(--fs-title)">${tp} / 70</div></div>
      </div>
      <div class="dhint">自动规划按「每点秒伤增量」贪心分配，并遵守行门槛与专精互斥。防御向天赋不参与伤害评分，需要时手动补。</div>`;
  }

  function bindTalents() {
    $('#tpClear').onclick = () => { state.talents = {}; state._gearKey = null; state._affixCache = null; renderTalents(); recomputeAll(); };
    $('#tpBuild').onclick = () => {
      const ui = CLASS_UI[state.classKey];
      state.talents = Object.assign({}, DEFAULT_TALENTS[state.classKey]);
      state.skills = { basic: ui.skills[0], strong: ui.skills[1], special1: ui.skills[2], special2: ui.skills[3] };
      state._gearKey = null; state._affixCache = null;
      syncAllInputs(); renderTalents(); recomputeAll();
    };
    $('#tpAuto').onclick = () => {
      const btn = $('#tpAuto');
      btn.textContent = '计算中…';
      setTimeout(() => {
        const res = E.autoTalents(cfg(), 70);
        state.talents = res;
        state._gearKey = null; state._affixCache = null;
        btn.textContent = '自动规划 70 点';
        renderTalents(); recomputeAll();
      }, 30);
    };
  }

  /* ------------------------------------------------------------ 最优解 */
  /* 模板按「技能组 + 元素 + 套装 + 专精行」定义；每个 Tab 独立求解、同口径可比。
     只固定一条专精行作为流派身份，其余专精行仍由求解器精确枚举。 */
  const SOLVER_TEMPLATES = {
    warrior: [
      { id: 'w_forge', name: '火焰强力 · 熔炉', element: 'fire', primaryType: 'strong',
        skills: { basic: 'w_val', strong: 'w_flame', special1: 'w_hook', special2: 'w_molten' },
        set: ['w_eye', 4], specPins: { 60: 'forge' },
        desc: '烈焰斩主输出，夺命钩爪铺易伤，熔火之力回蓝增伤；专精锁定「内焰熔炉」。' },
      { id: 'w_bleed', name: '流血旋风 · 荆棘', element: 'physical', primaryType: 'strong',
        skills: { basic: 'w_blood', strong: 'w_whirl', special1: 'w_thorn', special2: 'w_shout' },
        set: ['w_eye', 6], specPins: { 60: 'bloodlust' },
        desc: '旋风斩 + 铁荆棘持续流血，风暴之眼 6 件允许旋转中施法；专精锁定「嗜血」。' }
    ],
    sorcerer: [
      { id: 's_lightning', name: '闪电风暴 · 静电', element: 'lightning', primaryType: 'strong',
        skills: { basic: 's_electro', strong: 's_storm', special1: 's_cloud', special2: 's_elemental' },
        set: ['s_storm', 4], specPins: { 30: 'static' },
        desc: '电击叠层 + 闪电风暴多段，雷云补足命中数；专精锁定「静电充能」。' },
      { id: 's_fire', name: '火陨石 · 点燃', element: 'fire', primaryType: 'strong',
        skills: { basic: 's_fireball', strong: 's_breath', special1: 's_meteor', special2: 's_aura' },
        set: ['s_infernal', 2], specPins: { 30: 'ignite' },
        desc: '吐息铺垫点燃，陨石爆发，光环补暴击；专精锁定「点燃」。' }
    ],
    hunter: [
      { id: 'h_poison', name: '毒伤陷阱', element: 'poison', primaryType: 'strong',
        skills: { basic: 'h_poison', strong: 'h_venom', special1: 'h_trap', special2: 'h_flare' },
        set: ['h_venom', 2], specPins: { 60: 'injection' },
        desc: '毒射与剧毒弹叠毒，陷阱爆发；专精锁定「暴击注毒」。' },
      { id: 'h_physical', name: '物理速射 · 独行猎手', element: 'physical', primaryType: 'strong',
        skills: { basic: 'h_twin', strong: 'h_rapid', special1: 'h_steady', special2: 'h_phantom' },
        set: ['h_deadeye', 6], specPins: { 60: 'lone' },
        desc: '二连矢 + 急速射击高频输出，神射手 6 件翻倍；专精锁定「独行猎手」。' }
    ],
    monk: [
      { id: 'm_orbs', name: '雷电法球 · 贯劲', element: 'lightning', primaryType: 'strong',
        skills: { basic: 'm_fist', strong: 'm_judgment', special1: 'm_orbs', special2: 'm_twin' },
        set: ['m_hundred', 4], specPins: { 30: 'gathered' },
        desc: '怒拳叠攻速，裁决与法球吃闪电乘区；专精锁定「贯劲」。' },
      { id: 'm_palms', name: '双金掌物理 · 连环劲', element: 'physical', primaryType: 'strong',
        skills: { basic: 'm_three', strong: 'm_palms', special1: 'm_charge', special2: 'm_twin' },
        set: ['m_hundred', 6], specPins: { 10: 'chain' },
        desc: '三连击起手，双金掌穿透，冲锋控场；专精锁定「连环劲」。' }
    ]
  };

  let svRunnerPromise = null;
  let svActiveId = null;
  let svTier = 'quick';
  let svHandle = null;
  let svLastFromCache = false;

  function getSolverRunner() {
    const S = window.Solver;
    if (!S) {
      txt('#svMode', '不可用');
      txt('#svRunnerNote', 'solver.js 未加载，最优解功能不可用。');
      return Promise.resolve(null);
    }
    if (!svRunnerPromise) {
      svRunnerPromise = S.createRunner().then(r => {
        const isMain = r && r.mode === 'main';
        txt('#svMode', isMain ? '主线程分片' : 'Worker 线程');
        txt('#svRunnerNote', isMain
          ? '当前为 file:// 直开或 Worker 不可用，已降级为主线程分片（每片 ≤12ms），界面保持可交互。'
          : '求解在独立 Worker 线程进行，主线程不阻塞；中断可随时生效。');
        return r;
      }).catch(e => { showError('求解器启动失败', e); return null; });
    }
    return svRunnerPromise;
  }

  function templateCfg(t) {
    const slots = t.set ? (Store.legacySetToRuneSlots(t.set[0], t.set[1], state.classKey) || state.runeSlots) : state.runeSlots;
    const rd = runeDerived(slots);
    return Object.assign({}, cfg(), {
      element: t.element,
      primaryType: t.primaryType,
      skills: Object.assign({}, t.skills),
      runeSlots: slots, runes: rd.runes, equippedSets: rd.equippedSets
    });
  }
  function templatePins(t) {
    return Object.keys(t.specPins || {}).map(k => ({ at: +k, id: t.specPins[k] }));
  }
  function currentTemplates() { return SOLVER_TEMPLATES[state.classKey] || []; }
  function activeTemplate() {
    const list = currentTemplates();
    return list.find(t => t.id === svActiveId) || list[0] || null;
  }

  function renderSolverTemplates() {
    const box = $('#svTemplates');
    if (!box) return;
    const list = currentTemplates();
    if (!list.some(t => t.id === svActiveId)) svActiveId = list[0] && list[0].id;
    txt('#svClsName', (D.CLASSES[state.classKey] || {}).name || '—');
    box.innerHTML = '';
    list.forEach(t => {
      const b = el('button', 'svtab' + (t.id === svActiveId ? ' on' : ''));
      b.innerHTML = `${t.name}<span class="dot"></span>`;
      b.dataset.tid = t.id;
      b.onclick = () => selectTemplate(t.id);
      box.appendChild(b);
    });
    const t = activeTemplate();
    const desc = $('#svTemplateDesc');
    if (desc) desc.textContent = t ? t.desc : '当前职业暂无模板，可用「自动规划」代替。';
  }

  function selectTemplate(id) {
    if (svHandle) return;   // 求解中不允许切换
    svActiveId = id;
    renderSolverTemplates();
    const t = activeTemplate();
    const box = $('#svResult');
    if (!box || !t) return;
    const c = templateCfg(t);
    const hit = Store.getSolve(Store.solveKey(c, svTier));
    if (hit) { svLastFromCache = true; renderSolverResult(hit); }
    else {
      svLastFromCache = false;
      box.innerHTML = '<div class="empty">该模板尚未求解。<br>点「开始计算」生成同口径结果。</div>';
      txt('#svResultHint', '尚未计算');
      txt('#svStage', '待机'); txt('#svPct', '0%');
      $('#svBarFill').style.width = '0%';
    }
  }

  function renderSolverResult(res, fromCache) {
    const box = $('#svResult');
    if (!box || !res) return;
    if (fromCache != null) svLastFromCache = fromCache;
    const t = activeTemplate();
    const c = t ? templateCfg(t) : cfg();
    const baseCfg = Object.assign({}, c, { talents: state.talents || {} });
    let baseDps = NaN;
    try { baseDps = E.simulate(baseCfg, { duration: svTier === 'quick' ? 16 : 32, lite: true }).dps; }
    catch (e) { showError('求解基准试算', e); }   // 失败后「相对当前加点」只会显示「—」，不说是算挂了就等于静默
    const gain = isFinite(baseDps) && baseDps > 0 ? (res.dps / baseDps - 1) * 100 : NaN;
    const names = {};
    ((D.CLASSES[state.classKey] || {}).talents || []).forEach(row =>
      (row.items || []).forEach(x => { names[x.id] = { name: x.name, max: x.max, at: row.at }; }));
    const alloc = Object.keys(res.talents || {}).filter(k => res.talents[k] > 0)
      .sort((a, b) => (names[a] ? names[a].at : 0) - (names[b] ? names[b].at : 0));
    const allocHtml = alloc.length
      ? `<div class="svalloc">${alloc.map(k => {
        const d = names[k] || { name: k, max: 1, at: 0 };
        return `<div><span>${d.name}<span class="dim" style="font-size:var(--fs-caption)"> · ${d.at}点门槛</span></span><span class="num">${res.talents[k]}/${d.max}</span></div>`;
      }).join('')}</div>`
      : '<div class="note">无投入</div>';
    txt('#svResultHint', svLastFromCache ? '缓存命中 · 秒开' : `求解完成 · ${res.tier === 'standard' ? '标准档' : '快速档'}`);
    box.innerHTML = `
      <div class="svcard">
        <div class="svmetrics">
          <div><div class="k">最优 DPS</div><div class="v num">${fmt(res.dps)}</div></div>
          <div><div class="k">相对当前加点</div><div class="v num green">${fmtPct(gain, 1)}</div></div>
          <div><div class="k">黑盒调用</div><div class="v num">${fmt(res.calls)}</div></div>
          <div><div class="k">求解耗时</div><div class="v num">${(res.elapsedMs / 1000).toFixed(1)}<span style="font-size:var(--fs-small)">s</span></div></div>
        </div>
        ${allocHtml}
        <div class="note" style="font-size:var(--fs-caption);line-height:1.8">
          模板：<b class="gold">${t ? t.name : '当前构筑'}</b> · 点数 ${Object.values(res.talents || {}).reduce((a, b) => a + b, 0)} / ${res.budget || 70} ·
          记忆化去重 ${fmt(res.cached || 0)} 项 · 随机种子 ${res.seed} · 求解口径 duration ${res.durationOverride || (svTier === 'quick' ? 16 : 32)}s / lite（总览为 60s 完整模拟，数值略有差异）。
        </div>
        <div class="svnote">结果标注：<b class="gold">高质量近似解，非严格全局最优</b>。仅专精选定被精确枚举，阈值与协同靠启发式逼近；调用次数与耗时即收敛证据。</div>
        <div class="inlinebtns"><button class="btn primary" id="svApply">一键应用</button>
          <span class="dim" style="font-size:var(--fs-caption);align-self:center">写入天赋并切换到本模板的技能 / 元素 / 套装</span></div>
      </div>`;
    const apply = $('#svApply');
    if (apply) apply.onclick = () => applySolverResult(res);
  }

  function applySolverResult(res) {
    const t = activeTemplate();
    state.talents = Object.assign({}, res.talents || {});
    if (t) {
      state.element = t.element;
      state.primaryType = t.primaryType;
      state.skills = Object.assign({}, t.skills);
      if (t.set) state.runeSlots = Store.legacySetToRuneSlots(t.set[0], t.set[1], state.classKey) || state.runeSlots;
    }
    state._cache = {}; state._gearKey = null; state._affixCache = null;
    safeRun('同步控件', () => syncAllInputs());
    safeRun('技能槽', () => renderSlots());
    safeRun('天赋树', () => renderTalents());
    recomputeAll();
    toast('已应用最优解，总览已刷新');
  }

  function setSvRunning(running) {
    const s = $('#svStart'), c = $('#svCancel');
    if (s) s.disabled = running;
    if (c) c.disabled = !running;
    $$('.svtab').forEach(b => b.classList.toggle('run', running && b.dataset.tid === svActiveId));
    if (running) { txt('#svStage', '准备'); txt('#svPct', '0%'); $('#svBarFill').style.width = '0%'; }
  }

  function startSolve() {
    if (svHandle) return;
    const t = activeTemplate();
    if (!t) { toast('当前职业暂无模板', true); return; }
    const S = window.Solver;
    if (!S) { toast('求解器未加载', true); return; }
    const cfgT = templateCfg(t);
    const duration = svTier === 'quick' ? 16 : 32;
    const sig = Store.solveKey(cfgT, svTier);
    const hit = Store.getSolve(sig);
    if (hit) {
      svLastFromCache = true; renderSolverResult(hit);
      toast('命中缓存，秒开');
      return;
    }
    setSvRunning(true);
    txt('#svResultHint', '求解中…');
    getSolverRunner().then(runner => {
      if (!runner) { setSvRunning(false); showError('最优解', new Error('求解器不可用')); return; }
      const req = {
        cfg: cfgT, duration, tier: svTier, seed: 20261124,
        specPins: templatePins(t), tierDuration: duration
      };
      svHandle = runner.solve(req, {
        onProgress(pct, stage) {
          txt('#svStage', stage || '—');
          txt('#svPct', (pct || 0) + '%');
          const bar = $('#svBarFill'); if (bar) bar.style.width = Math.max(0, Math.min(100, pct || 0)) + '%';
        },
        onDone(result) {
          svHandle = null; setSvRunning(false);
          result.templateId = t.id;
          result.durationOverride = duration;
          Store.putSolve(sig, result);
          svLastFromCache = false;
          renderSolverResult(result);
          toast(`求解完成：${fmt(result.dps)} DPS / ${result.calls} 次调用`);
        },
        onCancelled() {
          svHandle = null; setSvRunning(false);
          txt('#svStage', '已中断'); txt('#svResultHint', '已中断');
          toast('求解已中断');
        },
        onError(err) {
          svHandle = null; setSvRunning(false);
          showError('最优解求解', err);
          toast('求解失败：' + ((err && err.message) || err), true);
        }
      });
    });
  }

  function cancelSolve() {
    if (svHandle && svHandle.cancel) {
      svHandle.cancel();
      txt('#svStage', '中断中…');
    } else {
      toast('当前没有进行中的求解');
    }
  }

  function renderSolver() {
    txt('#svVer', D.VERSION.game);
    const r = state._result;
    txt('#svCurDps', r ? fmt(r.dps) : '—');
    txt('#svDuration', svTier === 'quick' ? '16' : '32');
    $$('#svTierQuick, #svTierStd').forEach(b => b.classList.remove('gold'));
    $(svTier === 'quick' ? '#svTierQuick' : '#svTierStd').classList.add('gold');
    renderSolverTemplates();
    getSolverRunner();
    const t = activeTemplate();
    if (t) {
      const hit = Store.getSolve(Store.solveKey(templateCfg(t), svTier));
      if (hit) { svLastFromCache = true; renderSolverResult(hit); }
    }
  }

  /* ------------------------------------------------------------ 组合最优解 */
  let _comboResult = null;
  /* C2：进行中的组合求解句柄（null = 空闲）。停止 = 置 cancelled + 清下一片定时器，
     pump 在切片边界退出；生成器被丢弃后不会再跑任何一次试算，不是「只藏进度、后台照跑」。 */
  let _comboJob = null;
  const COMBO_STOP_GUARD = 250;   /* 启动后 250ms 内的第二下视为双击，不误停 */

  /* C2：Worker 路径（可选）。单文件产物里 build-standalone 把 data/minion-data/engine/
     affix/runes/combo-solver 拼进 <script type="text/plain" id="comboWorkerSrc">，运行期
     Blob→Worker；开发态 index.html 没有该元素 → 回落下面的主线程切片。file:// 下 blob:
     Worker 可用（2026-12-09 实测 27.8ms 往返，.workbuddy/c2-worker-probe.json）。
     Worker 只收数据、只跑 ComboSolver.solveComboGen，不摸 DOM。 */
  const COMBO_WORKER_ID = 'comboWorkerSrc';
  let _comboWorkerSrc = null;      /* 内联源文本（null = 还没查过） */
  let _comboWorkerUrl = null;      /* Blob URL：页面生命周期内只建一次 */
  function comboWorkerSource() {
    if (_comboWorkerSrc !== null) return _comboWorkerSrc;
    const el = document.getElementById(COMBO_WORKER_ID);
    const txt = el && typeof el.textContent === 'string' ? el.textContent : '';
    _comboWorkerSrc = txt.length > 2000 ? txt : '';   /* 太小 = 占位/没打包，别拿去建 Worker */
    return _comboWorkerSrc;
  }
  function comboCanWorker() {
    return typeof Worker === 'function' && typeof Blob === 'function' &&
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' &&
      !!comboWorkerSource();
  }
  function comboNewWorker() {
    if (!_comboWorkerUrl) {
      _comboWorkerUrl = URL.createObjectURL(new Blob([comboWorkerSource()], { type: 'text/javascript' }));
    }
    return new Worker(_comboWorkerUrl);
  }

  function comboSetIdle(run) {
    if (!run) return;
    run.disabled = false;
    run.textContent = '求组合最优';
    run.className = 'btn gold';
    run.title = '在当前构筑上交替优化所选系统；求解中同一按钮变为「停止」';
  }

  function comboStop() {
    const job = _comboJob;
    if (!job) return false;
    job.cancelled = true;                       /* 先置位：pump 下一个切片入口直接退出 */
    if (job.timer) { clearTimeout(job.timer); job.timer = null; }
    /* Worker 路径：terminate 立刻停，不留给它跑完当前候选；下次求解会新建一个 */
    if (job.worker) { try { job.worker.terminate(); } catch (e) { } job.worker = null; }
    _comboJob = null;
    _comboResult = null;                        /* 半成品绝不落到「可应用」的结果上 */
    comboSetIdle($('#comboRun'));
    const applyBtn = $('#comboApply'); if (applyBtn) applyBtn.disabled = true;
    const box = $('#comboResult');
    if (box) {
      box.setAttribute('aria-busy', 'false');
      const at = job.lastSeen ? Math.max(0, Math.min(100, Math.round(job.lastSeen.frac * 100))) : 0;
      const where = job.lastSeen ? '（停在 ' + at + '% · ' + comboEsc(job.lastSeen.note || '') + '，这段进度已丢弃）' : '';
      box.innerHTML = '<div class="note">已停止，未应用任何改动' + where + '</div>';
    }
    console.info('[组合求解] 已停止（用时 ' + (Date.now() - job.t0) + 'ms，引擎 ' + job.mode + '），未应用任何改动');
    return true;
  }

  function renderComboBoxes() {
    const box = $('#comboSystems');
    if (!box || !window.ComboSolver) return;
    const SYS = window.ComboSolver.SYSTEMS;
    const LABEL = window.ComboSolver.SYS_LABEL;
    box.innerHTML = '';
    SYS.forEach(sys => {
      const on = state._comboUnlock ? (state._comboUnlock.indexOf(sys) >= 0) : true;
      const lbl = el('label', 'switchrow');
      lbl.style.cssText = 'font-size:var(--fs-caption);border:1px solid rgba(255,255,255,.12);padding:4px 10px;background:rgba(10,16,18,.34);border-radius:999px;backdrop-filter:blur(8px)';
      lbl.innerHTML = `<input type="checkbox" data-combo-sys="${sys}" ${on ? 'checked' : ''}><span>${LABEL[sys] || sys}</span>`;
      box.appendChild(lbl);
    });
  }
  /* ---------------- C1：组合求解结果「逐步明细」（纯展示，不重算） ----------------
     数据只来自 res.history 每步的 label / delta / gainFromStart / accepted / trials / changes；
     这里不调 score、不写 state —— 展开/收起只切 DOM 属性，切换不触发任何计算。 */
  const COMBO_FOLD = 8;   /* 超过 8 步先只展开前 8 行 */
  const comboEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* 涨跌口径沿用 DESIGN §2.2：相对上一步 ≥+0.05% 才算涨、≤-0.05% 才算跌，中间写 ≈ 0。 */
  function comboTone(delta, base) {
    const pct = base ? (delta / base) * 100 : (delta > 0 ? 1 : (delta < 0 ? -1 : 0));
    if (pct >= 0.05) return { cls: 'up', mark: '↑', pct: pct };
    if (pct <= -0.05) return { cls: 'down', mark: '↓', pct: pct };
    return { cls: 'zero', mark: '≈', pct: pct };
  }

  /* 一条改动串：3 条以内全列，超过折叠成「…等 k 项」（完整列表进 title） */
  function comboChangeLine(list) {
    if (!Array.isArray(list) || !list.length) return '';
    const head = list.slice(0, 3).join(' · ');
    return list.length > 3 ? head + ' …等 ' + list.length + ' 项' : head;
  }

  /* 逐步明细表：第 0 行是起点，其余每行一步（含没生效的步，白跑也要看得出来） */
  function comboStepsTable(res) {
    const his = Array.isArray(res.history) ? res.history : [];
    if (his.length < 2) return '';          /* 只有起点 = 没跑出东西，不摆空表 */
    const startDps = Number(res.startDps) || Number(his[0] && his[0].dps) || 0;
    const rows = [];
    rows.push('' +
      '<tr class="cs-start"><td class="cs-step">起点</td><td class="cs-sys">—</td>' +
      '<td class="r num">' + fmt(startDps) + '</td><td class="r">—</td><td class="r">—</td>' +
      '<td class="cs-note">起始构筑 · 后面每一步都在它之上加一步</td></tr>');
    let prev = startDps;
    his.slice(1).forEach((h, i) => {
      const dps = Number(h.dps) || 0;
      const delta = h.delta != null ? (Number(h.delta) || 0) : dps - prev;
      const tone = comboTone(delta, prev);
      prev = dps;
      const gain = h.gainFromStart != null ? Number(h.gainFromStart) : (startDps ? (dps / startDps - 1) * 100 : 0);
      const accepted = h.accepted !== false;
      const line = comboChangeLine(h.changes);
      /* trials 是这一步真实发生的试算次数：0 = 候选集已经试尽，null = 这一步没有可试候选 */
      const held = h.trials == null
        ? '无可试候选，未采用'
        : (h.trials > 0 ? '试算 ' + h.trials + ' 次无更优，未采用' : '试算 0 次（候选已收敛），未采用');
      const noteTxt = accepted
        ? (line ? comboEsc(line) : '已采用 · 字段无变化')
        : (held + (line ? ' · 候选：' + comboEsc(line) : ''));
      const tip = [h.label || '', (h.changes && h.changes.length) ? '改动：' + h.changes.join('；') : '',
        accepted ? '' : held].filter(Boolean).join('\n');
      const dTxt = tone.cls === 'zero' ? '≈ 0' : tone.mark + ' ' + fmt(Math.abs(delta));
      /* 系统列宽 140px 放不下「装备（12 件 + 传奇）」，截断的部分进 title */
      const sysLabel = String((window.ComboSolver && window.ComboSolver.SYS_LABEL[h.system]) || h.system || '—');
      /* title 里给出原值（不做万/亿换算）与 2 位小数百分比，DESIGN §2.2 的「标题带原值」 */
      const dTip = (delta >= 0 ? '+' : '−') + fmt(Math.abs(delta)) + ' 秒伤（原值 ' +
        (delta >= 0 ? '+' : '−') + Math.round(Math.abs(delta)).toLocaleString('en-US') + '） · ' +
        (isFinite(tone.pct) ? (tone.pct >= 0 ? '+' : '') + tone.pct.toFixed(2) + '%' : '—') + ' 相对上一步';
      rows.push('' +
        '<tr class="' + (accepted ? '' : 'cs-off ') + (i >= COMBO_FOLD ? 'cs-more' : '') + '"' + (tip ? ' title="' + comboEsc(tip) + '"' : '') + '>' +
        '<td class="cs-step">' + (h.step != null ? h.step : i + 1) + '</td>' +
        '<td class="cs-sys" title="' + comboEsc(sysLabel) + '">' + comboEsc(sysLabel) + '</td>' +
        '<td class="r num" title="' + comboEsc(Math.round(dps).toLocaleString('en-US')) + ' 秒伤">' + fmt(dps) + '</td>' +
        '<td class="r cs-delta ' + tone.cls + '" title="' + comboEsc(dTip) + '">' + dTxt + '</td>' +
        '<td class="r cs-gain">' + fmtPct(gain, 1) + '</td>' +
        '<td class="cs-note">' + noteTxt + '</td></tr>');
    });
    const total = his.length - 1;
    const more = total > COMBO_FOLD;
    return '' +
      '<div class="cs-wrap" data-expanded="0">' +
        '<div class="cs-head"><span class="cs-title">逐步明细</span>' +
          '<span class="cs-sub">' + total + ' 步 · 每步都是「在你当前构筑上做一次黑盒试算」</span></div>' +
        '<table class="cs-tbl"><thead><tr>' +
          '<th class="cs-step">步骤</th><th>系统</th><th class="r">秒伤</th><th class="r">Δ</th><th class="r">距起点</th><th>说明</th>' +
        '</tr></thead><tbody>' + rows.join('') + '</tbody></table>' +
        (more ? '<button type="button" class="btn ghost cs-more-btn">展开全部 ' + total + ' 步</button>' : '') +
      '</div>';
  }

  /* 表尾：近似性质（沿用 solver 的 note）+ 试算次数 + 耗时 + 轮数，口径按 DESIGN §2.5「有代价」 */
  function comboStepsFoot(res, ms) {
    const note = res.note || '交替坐标上升的近似最优解：每个系统都在当前构筑上做黑盒候选试算，非严格全局最优。';
    const cost = '代价：试算 ' + (res.trials || 0) + ' 次 · 耗时 ' + ((Number(ms) || 0) / 1000).toFixed(1) + 's · ' +
      (res.rounds || 2) + ' 轮 · ' + ((res.unlock || []).length) + ' 个系统 · 候选集与轮数都有上限，穷举不到的组合不会出现在这张表里';
    /* note 是 solver 那边写的 markdown 轻标记（**强调**），这里转成 <b> 而不是把星号露给用户 */
    const noteHtml = comboEsc(note).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    return '<div class="cs-foot"><div class="cs-approx">' + noteHtml + '</div><div class="cs-cost">' + comboEsc(cost) + '</div></div>';
  }

  /* ---------------------------------------------------- C3 快照 / 对比 / 回单跳 */
  let _snapPick = [];            /* 对比勾选（最多 2 条），只活在本次页面生命周期 */
  let _snapEdit = null;          /* 正在行内改名的那条快照 id（不弹 window.prompt） */
  const SNAP_NAME_MAX = 24;
  const classZh = k => ((D.CLASSES[k] || {}).name || k || '未知职业');
  const snapTime = ts => new Date(ts).toLocaleString('zh-CN', {
    hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  });
  const exactNum = n => (typeof n === 'number' && isFinite(n) ? n.toFixed(4) : '—');

  /* 从求解结果 cfg 抽「可重放输入」：只留能重建的字段，派生值（legendaries /
     equippedSets / runes）一律不落库。runeSlots 只在优化符文那一轮才出现在 cfg 里，
     没有就用当前六槽——两者都是这次求解真实用到的槽位。 */
  function comboSnapInput(c) {
    const input = JSON.parse(JSON.stringify(c || {}));
    delete input.legendaries;
    delete input.equippedSets;
    delete input.runes;
    input.runeSlots = Array.isArray(c && c.runeSlots)
      ? JSON.parse(JSON.stringify(c.runeSlots))
      : JSON.parse(JSON.stringify(state.runeSlots || []));
    return input;
  }

  /* 回放：snapCfg() 重建输入 → ComboSolver.score() 现算（与 verify-c3.mjs 同一条路） */
  function comboReplay(rec) {
    if (!window.ComboSolver || !Store.snapCfg) return null;
    const c = Store.snapCfg(rec);
    if (!c) return null;
    const dur = (rec.solve && rec.solve.duration) || 20;
    return { cfg: c, dps: window.ComboSolver.score(c, dur) };
  }
  function comboReplayCheck(rec) {
    const r = comboReplay(rec);
    if (!r || !isFinite(r.dps) || r.dps < 0) return { ok: false, dps: null, cfg: r && r.cfg };
    return { ok: r.dps === rec.result.dps, dps: r.dps, cfg: r.cfg };
  }

  /* 存快照：默认名直接落库（不再弹 window.prompt），随后该行进入行内改名态。
     落库前先回放对账：拿「即将入库的这条记录」走 snapCfg + ComboSolver.score，
     和这次求解的 dps 逐位相等才写；不等就不写，宁可不存，也不留一条打开就显示
     另一个数的脏数据。 */
  function saveComboSnapshot(res, unlock, locked) {
    const rec = {
      name: classZh(state.classKey) + ' · ' + fmt(res.dps),
      input: comboSnapInput(res.cfg),
      result: { dps: res.dps, startDps: res.startDps, gainPct: res.gainPct },
      solve: { unlock: unlock.slice(), locked: locked.slice(), rounds: 2, duration: Math.min(20, state.duration) }
    };
    const chk = comboReplayCheck(rec);
    if (!chk.ok) {
      console.warn('[快照] 回放对账不一致，未保存', chk.dps, res.dps, chk.cfg);
      toast('回放对账不一致，快照未保存（见 console）', true);
      return;
    }
    const out = Store.putSnapshot(rec);
    if (!out.ok) { toast(out.error || '快照保存失败（存储不可用？）', true); return; }
    _snapEdit = out.snapshot.id;
    renderComboSnaps();
    focusSnapEdit();
    toast(out.evicted ? '已存快照 · 淘汰最旧 ' + out.evicted + ' 条' : '已存快照');
  }

  /* 行内改名：Enter / 失焦 = 确认（空值回退原名），Esc = 取消。 */
  function endSnapEdit(commit) {
    const id = _snapEdit;
    if (!id) return;
    _snapEdit = null;
    const inp = document.querySelector('#snapList input[data-edit]');
    const raw = inp ? String(inp.value || '').trim() : '';
    if (commit) {
      const rec = Store.getSnapshot(id);
      if (rec && !raw) {
        toast('名称为空，已保留原名');
      } else if (rec && raw !== rec.name) {
        const out = Store.renameSnapshot(id, raw);
        if (!out.ok && out.error) toast(out.error, true);
      }
    }
    renderComboSnaps();
  }

  function focusSnapEdit() {
    const inp = document.querySelector('#snapList input[data-edit]');
    if (!inp) return;
    inp.focus();
    try { inp.select(); } catch (e) { /* 老浏览器不支持 select() 时忽略 */ }
  }

  function renderComboSnaps() {
    const box = $('#snapList');
    if (!box) return;
    const db = Store.readSnapshots();
    const cur = (D.VERSION && D.VERSION.game) || '';
    _snapPick = _snapPick.filter(id => db.list.some(s => s.id === id));
    const cnt = $('#snapCount');
    if (cnt) cnt.textContent = db.list.length + ' / ' + (Store.MAX_SNAPSHOTS || 12);
    const empty = $('#snapEmpty');
    if (empty) empty.style.display = db.list.length ? 'none' : '';
    const go = $('#snapGoSolve');
    if (go) go.style.display = db.list.length ? 'none' : '';
    if (!db.list.length) { box.innerHTML = ''; renderComboCompare(); return; }
    box.innerHTML = db.list.map(s => {
      const on = _snapPick.indexOf(s.id) >= 0;
      const editing = _snapEdit === s.id;
      const sameVer = s.game === cur;
      const verTag = sameVer ? '' : ' <span style="color:var(--red2)">（当前 ' + comboEsc(cur || '?') + '，不可与当前解直接比）</span>';
      return '<div class="snaprow' + (on ? ' on' : '') + '" data-id="' + s.id + '">' +
        '<label class="snappick"><input type="checkbox" data-snap="' + s.id + '"' + (on ? ' checked' : '') + '></label>' +
        '<div class="snapmain"><div class="snapname">' + (editing
          ? '<input class="snapname-in" data-edit="' + s.id + '" maxlength="' + SNAP_NAME_MAX + '" value="' + comboEsc(s.name) + '" title="Enter / 点空白处确认，Esc 取消；留空保留原名">'
          : comboEsc(s.name)) + '</div>' +
          '<div class="snapmeta">' + snapTime(s.ts) + ' · <b>' + fmt(s.result.dps) + '</b> 秒伤 · 提升 ' +
            fmtPct(s.result.gainPct, 1) + ' · 数据 ' + comboEsc(s.game || '?') + verTag +
          '</div></div>' +
        '<div class="snapbtns">' +
          '<button class="btn ghost" data-act="jump">拿这套去打一发</button>' +
          '<button class="btn ghost" data-act="rename">重命名</button>' +
          '<button class="btn ghost" data-act="del">删除</button>' +
        '</div></div>';
    }).join('');
    renderComboCompare();
  }

  function snapToggle(id, on) {
    _snapPick = _snapPick.filter(x => x !== id);
    if (on) _snapPick.push(id);
    if (_snapPick.length > 2) { _snapPick.shift(); toast('最多勾两条，已取消最早勾选的那条'); }
    renderComboSnaps();
  }

  /* 两解对比：A = 较早保存的那条，B = 较晚保存的那条。
     只有「同版本 + 同数据日期 + 同求解时长 + 同输入集合 + 两边回放逐位一致」才给 Δ%；
     任何一条不满足都只展示构筑差异，不计算提升。 */
  function renderComboCompare() {
    const wrap = $('#comboCompare'), body = $('#cmpBody'), badge = $('#cmpBadge');
    if (!wrap || !body) return;
    const db = Store.readSnapshots();
    _snapPick = _snapPick.filter(id => db.list.some(s => s.id === id));
    const picks = _snapPick.map(id => db.list.find(s => s.id === id)).filter(Boolean);
    if (picks.length < 2) {
      wrap.style.display = picks.length ? '' : 'none';
      if (badge) { badge.textContent = '再勾一条'; badge.style.color = ''; }
      body.innerHTML = picks.length ? '<div class="note">已勾 1 条，再勾一条即可并排对比（最多 2 条）。</div>' : '';
      return;
    }
    const aa = picks.slice().sort((x, y) => x.ts - y.ts);
    const a = aa[0], b = aa[1];
    const ra = comboReplay(a), rb = comboReplay(b);
    const cmp = Store.compareSnapshots(a, b);
    const aOk = !!(ra && isFinite(ra.dps) && ra.dps >= 0);
    const bOk = !!(rb && isFinite(rb.dps) && rb.dps >= 0);
    const replayOk = aOk && bOk && ra.dps === a.result.dps && rb.dps === b.result.dps;
    const comparable = cmp.ok && replayOk;
    wrap.style.display = '';
    if (badge) {
      badge.textContent = comparable ? '可比 · 同版本同口径' : '不可比';
      badge.style.color = comparable ? '' : 'var(--red2)';
    }
    const cell = (k, v) => '<div><div class="cmpk">' + comboEsc(k) + '</div><div class="cmpv">' + v + '</div></div>';
    const aDps = aOk ? fmt(ra.dps) : '—', bDps = bOk ? fmt(rb.dps) : '—';
    let html = '<div class="cmpflow">A（较早）<b>' + comboEsc(a.name) + '</b> → B（较晚）<b>' + comboEsc(b.name) + '</b></div>';
    if (comparable) {
      const d = rb.dps - ra.dps;
      const pct = ra.dps ? (d / ra.dps) * 100 : NaN;
      html += '<div class="cmpgrid">' +
        cell('A 秒伤（回放现算）', aDps) + cell('B 秒伤（回放现算）', bDps) +
        cell('Δ / Δ%', (d >= 0 ? '+' : '') + fmt(d) + ' · ' + fmtPct(pct, 2)) +
        '</div>';
    } else {
      const why = [];
      if (!cmp.ok) why.push((cmp.reasons || []).join('；'));
      if (!replayOk) why.push('回放现算与保存值不一致（A 存 ' + exactNum(a.result.dps) + ' / 回放 ' + exactNum(ra && ra.dps) +
        '，B 存 ' + exactNum(b.result.dps) + ' / 回放 ' + exactNum(rb && rb.dps) + '）');
      html += '<div class="cmpgrid">' + cell('A 秒伤（回放现算）', aDps) + cell('B 秒伤（回放现算）', bDps) +
        cell('Δ / Δ%', '<span style="color:var(--red2)">不可比 · 不给 Δ%</span>') + '</div>';
      html += '<div class="note red" style="margin-top:8px">为什么不可比：' + comboEsc(why.filter(Boolean).join('；')) +
        '。这里只展示两边的构筑差异，不计算提升。</div>';
    }
    const ca = (ra && ra.cfg) || Store.snapCfg(a), cb = (rb && rb.cfg) || Store.snapCfg(b);
    const SYS = (window.ComboSolver && window.ComboSolver.SYSTEMS) || [];
    const LAB = (window.ComboSolver && window.ComboSolver.SYS_LABEL) || {};
    const rows = [];
    if (ca && cb && window.ComboSolver && window.ComboSolver.describePatch) {
      ['affix', 'skills', 'talents', 'gems', 'minion', 'runes'].forEach(sys => {
        if (SYS.indexOf(sys) < 0) return;
        let list = [];
        try { list = window.ComboSolver.describePatch(ca, cb, sys, cb.classKey || ca.classKey) || []; } catch (e) { list = []; }
        if (!list.length) return;
        rows.push('<div class="sys"><div class="sysname">' + comboEsc(LAB[sys] || sys) + '</div><ul>' +
          list.map(t => '<li>' + comboEsc(t) + '</li>').join('') + '</ul></div>');
      });
    }
    /* describePatch 只覆盖六个系统（词条/技能/天赋/宝石/仆从/符文）；面板参数、敌人模型、
       层数这些「可重放输入」不在它的分发里。不给它们补一段差异，用户会看到「没有差异」
       却看到两个不同的秒伤——那是骗人。 */
    const FIELD_LABEL = {
      classKey: '职业', gear: '面板参数', element: '元素', primaryType: '攻击类型',
      gearBuild: '装备台账', gems: '宝石', runeSlots: '符文六槽', talents: '天赋页', skills: '技能配置',
      minionId: '仆从', minionSynergy: '仆从协同', minionGearBuild: '仆从装备', minionReins: '仆从缰绳',
      minionLevel: '仆从等级', enemy: '对敌模型', buffs: '增益勾选', gcd: 'GCD',
      electroStacks: '静电层数', brittleStacks: '脆裂层数', reckoningStacks: '清算层数'
    };
    /* gearBuild 会被 eqSyncLegs/存档规范化补上 leg:''，语义上什么都没变，直接比 JSON 会把
       同一条构筑报成「装备台账变了」。比较前先规范化：丢掉空 leg 与 undefined 字段、键排序。 */
    function stableJSON(v) {
      if (v === undefined) return 'null';
      if (Array.isArray(v)) return '[' + v.map(stableJSON).join(',') + ']';
      if (v && typeof v === 'object') {
        return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined)
          .map(k => JSON.stringify(k) + ':' + stableJSON(v[k])).join(',') + '}';
      }
      return JSON.stringify(v);
    }
    function canonGear(gb) {
      if (!gb || !Array.isArray(gb.slots)) return gb;
      const out = {};
      Object.keys(gb).forEach(k => { if (k !== 'slots' && gb[k] !== undefined) out[k] = gb[k]; });
      out.slots = gb.slots.map(s => {
        const o = {};
        if (s) Object.keys(s).forEach(k => {
          if (s[k] === undefined) return;
          if (k === 'leg' && !s[k]) return;   // 空 leg == 没有传奇
          o[k] = s[k];
        });
        return o;
      });
      return out;
    }
    const fieldDiff = [];
    if (a.input && b.input) {
      Object.keys(FIELD_LABEL).forEach(k => {
        const va = k === 'gearBuild' ? canonGear(a.input[k]) : a.input[k];
        const vb = k === 'gearBuild' ? canonGear(b.input[k]) : b.input[k];
        if (stableJSON(va) !== stableJSON(vb)) fieldDiff.push(FIELD_LABEL[k]);
      });
    }
    const fieldNote = fieldDiff.length
      ? '<div class="note" style="margin:6px 0 2px">describePatch 覆盖的六个系统之外，还有可重放输入不同：<b>' +
        comboEsc(fieldDiff.join('、')) + '</b>（这些字段同样进秒伤，差异不是凭空来的）。</div>'
      : '';
    html += '<div class="cmpdiff"><div class="cmpk" style="padding:8px 0 2px">构筑差异（B − A，由 combo-solver 的 describePatch 生成）</div>' +
      (rows.length ? rows.join('') : '<div class="note">' + (fieldDiff.length
        ? 'describePatch 覆盖的六个系统没有差异。'
        : '两个快照的可重放输入没有差异。') + '</div>') +
      fieldNote + '</div>';
    html += '<div class="note" style="margin-top:8px;font-size:var(--fs-caption)">回放对账：A ' + exactNum(ra && ra.dps) + '（存 ' + exactNum(a.result.dps) + '）· ' +
      'B ' + exactNum(rb && rb.dps) + '（存 ' + exactNum(b.result.dps) + '）· ' + (replayOk ? '逐位相同' : '不一致') + '</div>';
    body.innerHTML = html;
  }

  function bindComboSnaps() {
    const box = $('#comboSnaps');
    if (box) box.addEventListener('click', ev => {
      /* 行内改名输入框里的点击不参与任何行操作（勾选/改名/删除/跳单跳） */
      if (ev.target && ev.target.closest && ev.target.closest('input[data-edit]')) return;
      const btn = ev.target.closest ? ev.target.closest('button[data-act]') : null;
      if (!btn) return;
      const row = btn.closest('.snaprow');
      if (!row) return;
      const id = row.dataset.id;
      const act = btn.dataset.act;
      const rec = Store.getSnapshot(id);
      if (!rec) { renderComboSnaps(); return; }
      if (act === 'del') {
        Store.removeSnapshot(id);
        _snapPick = _snapPick.filter(x => x !== id);
        renderComboSnaps();
        toast('已删除快照');
      } else if (act === 'rename') {
        _snapEdit = id;
        renderComboSnaps();
        focusSnapEdit();
      } else if (act === 'jump') {
        jumpToSingle(id);
      }
    });
    if (box) box.addEventListener('change', ev => {
      const cb = ev.target.closest ? ev.target.closest('input[data-snap]') : null;
      if (!cb) return;
      snapToggle(cb.dataset.snap, cb.checked);
    });
    if (box) box.addEventListener('keydown', ev => {
      const inp = ev.target && ev.target.closest ? ev.target.closest('input[data-edit]') : null;
      if (!inp) return;
      if (ev.key === 'Enter') { ev.preventDefault(); endSnapEdit(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); endSnapEdit(false); }
    });
    /* 失焦即确认；提交/取消后输入框已被重渲染移除，此时的 focusout 是空操作（_snapEdit 已清） */
    if (box) box.addEventListener('focusout', ev => {
      const inp = ev.target && ev.target.closest ? ev.target.closest('input[data-edit]') : null;
      if (!inp) return;
      endSnapEdit(true);
    });
    const go = $('#snapGoSolve');
    if (go) go.onclick = () => {
      const r = $('#comboRun');
      if (r) { r.scrollIntoView({ block: 'center' }); r.focus(); }
    };
  }

  /* 把求解结果的 cfg 写回 state。full=false = 「应用到构筑」（原语义：只写构筑相关，
     词条/技能/天赋受解锁与锁定约束）；full=true = 「拿这套去打一发」，连面板/敌人/
     消耗品/层数一起复原，回放出来的口径才真的是那一套。两个入口共用这一段。 */
  function applyComboCfg(c, full) {
    if (!c) return false;
    const unlock = state._comboUnlock || [];
    const affixOn = full || unlock.indexOf('affix') >= 0;
    if (affixOn && c.gearBuild) {
      /* 求解器给的台账里传奇身份已经挂在件上，整块写回 + 派生 legendaries 即可，
         不要再走 applyLegsToBuild（它会清空 .leg 再按顺序重挂，可能落到别的件上） */
      state.gearBuild = JSON.parse(JSON.stringify(c.gearBuild));
      eqSyncLegs();
      safeRun('装备看板', renderEquipBoard);
      safeRun('装备详情', renderEquipDetail);
      safeRun('词条面板', renderAffixPane);
    } else if (c.legendaries) {
      applyLegsToBuild(c.legendaries);
    }
    if (c.gems) state.gems = JSON.parse(JSON.stringify(c.gems));
    if (c.minionId !== undefined) state.minionId = c.minionId;
    if (c.minionSynergy !== undefined) state.minionSynergy = c.minionSynergy;
    if (c.minionGearBuild !== undefined) state.minionGearBuild = c.minionGearBuild ? JSON.parse(JSON.stringify(c.minionGearBuild)) : c.minionGearBuild;
    if (c.minionReins !== undefined) state.minionReins = c.minionReins;
    if (c.runeSlots) state.runeSlots = JSON.parse(JSON.stringify(c.runeSlots));
    if (c.talents && (full || unlock.indexOf('talents') >= 0)) state.talents = JSON.parse(JSON.stringify(c.talents));
    /* 技能仅当未锁定；full 模式写回快照时不受「锁定」约束——锁的是当时那次求解，不是这次回放 */
    if (c.skills && (full || !(($('#comboKeepSkills') || {}).checked))) state.skills = JSON.parse(JSON.stringify(c.skills));
    if (full) {
      if (c.gear) state.gear = JSON.parse(JSON.stringify(c.gear));
      if (c.element) state.element = c.element;
      if (c.primaryType) state.primaryType = c.primaryType;
      if (c.buffs) state.buffs = JSON.parse(JSON.stringify(c.buffs));
      if (typeof c.minionLevel === 'number') state.minionLevel = c.minionLevel;
      if (typeof c.gcd === 'number') state.gcd = c.gcd;
      if (c.electroStacks !== undefined) state.electroStacks = c.electroStacks;
      if (typeof c.brittleStacks === 'number') state.brittleStacks = c.brittleStacks;
      if (typeof c.reckoningStacks === 'number') state.reckoningStacks = c.reckoningStacks;
      if (c.enemy) {
        const e = state.enemy || (state.enemy = {});
        ['hp', 'armor', 'mr', 'count', 'elite'].forEach(k => {
          if (c.enemy[k] !== undefined) e[k] = c.enemy[k];
        });
        /* cfg 里是 0..1 的覆盖率/减伤，state 里是百分数 */
        [['distant', 'distant'], ['healthyUptime', 'healthy'], ['injuredUptime', 'injured'],
          ['slowedUptime', 'slow'], ['immobilizedUptime', 'immob'], ['bleedingUptime', 'bleeding'],
          ['poisonedUptime', 'poisoned'], ['burningUptime', 'burning'], ['critDR', 'critdr']].forEach(pair => {
            if (typeof c.enemy[pair[0]] === 'number') e[pair[1]] = Math.round(c.enemy[pair[0]] * 100);
          });
        if (typeof c.vulnUptime === 'number') e.vuln = Math.round(c.vulnUptime * 100);
      }
    }
    syncAllInputs(); safeRun('技能槽', renderSlots); safeRun('符文六槽', renderRuneSlots); safeRun('仆从', renderMinions);
    safeRun('仆从装备', renderMnGear);
    state._cache = {}; state._affixCache = null; state._gearKey = null;
    recomputeAll();
    return true;
  }

  /* 「拿这套去打一发」：先回放对账，逐位一致才写回；不一致绝不拿快照里的 dps 冒充答案。 */
  function jumpToSingle(id) {
    const rec = Store.getSnapshot(id);
    if (!rec) { toast('快照不存在', true); return; }
    const chk = comboReplayCheck(rec);
    if (!chk.cfg) { toast('快照无法重建（输入字段缺失）', true); return; }
    if (!chk.ok) {
      console.warn('[快照] 回放对账不一致，拒绝写回', chk.dps, rec.result.dps);
      toast('回放现算与保存值不一致，已中止（见 console）', true);
      return;
    }
    state.duration = (rec.solve && rec.solve.duration) || state.duration;
    state.scopeMode = 'single';
    state._jumpSnap = { id: rec.id, name: rec.name };
    applyComboCfg(chk.cfg, true);
    goto('damage');
    renderJumpBanner();
    toast('已按快照写回构筑 · 当前是单跳口径');
  }

  function renderJumpBanner() {
    const box = $('#dmJump');
    if (!box) return;
    const s = state._jumpSnap;
    box.style.display = s ? '' : 'none';
    if (s) txt('#dmJumpName', s.name);
  }

  function bindCombo() {
    renderComboBoxes();
    renderComboSnaps();
    bindComboSnaps();
    const run = $('#comboRun');
    comboSetIdle(run);
    if (run) run.onclick = () => {
      /* 忙态：这枚按钮此刻是「停止」。启动后 250ms 内的第二下按双击处理，避免连点两下把自己停掉。 */
      if (_comboJob) {
        if (Date.now() - _comboJob.t0 < COMBO_STOP_GUARD) { toast('求解中…（再点一次即停止）'); return; }
        comboStop();
        return;
      }
      if (!window.ComboSolver) { toast('组合求解模块未加载', true); return; }
      const unlock = $$('[data-combo-sys]').filter(x => x.checked).map(x => x.dataset.comboSys);
      const locked = [];
      if ($('#comboKeepSkills') && $('#comboKeepSkills').checked) { locked.push('skills'); const i = unlock.indexOf('skills'); if (i >= 0) unlock.splice(i, 1); }
      if ($('#comboKeepTalents') && $('#comboKeepTalents').checked) { locked.push('talents'); const i = unlock.indexOf('talents'); if (i >= 0) unlock.splice(i, 1); }
      if (!unlock.length) { toast('至少勾选一个要优化的系统', true); return; }
      state._comboUnlock = unlock;
      const resBox = $('#comboResult');
      const applyBtn = $('#comboApply'); if (applyBtn) applyBtn.disabled = true;
      _comboResult = null;              /* 新一次求解开始：上一次未应用的完整结果立即作废 */
      state._jumpSnap = null;           /* 重新求解 = 离开旧快照语境，横幅收起 */
      const job = { t0: Date.now(), cancelled: false, timer: null, lastSeen: null, worker: null, mode: 'main' };
      _comboJob = job;
      /* 按钮不 disabled：求解中它就是「停止」入口 */
      run.textContent = '停止';
      run.className = 'btn danger';
      run.title = '点击停止：丢弃本次进度并回到可操作状态，不改动当前构筑';
      /* 分片执行：每片 ≤12ms，界面不冻结、进度是真的（否则一次同步跑 20~40 秒整页假死） */
      const t0 = job.t0;
      const opts = { cfg: cfg(), unlock, locked, rounds: 2, duration: Math.min(20, state.duration) };
      let last = null, fail = null, logAt = 0, logPct = -1;
      const paint = () => {
        const b = $('#comboResult');
        if (!b || !last) return;
        const pctDone = Math.max(0, Math.min(100, Math.round(last.frac * 100)));
        b.innerHTML = `<div class="note">${last.note} · ${pctDone}% · 当前 ${fmt(last.dps || 0)}</div>
          <div style="height:3px;background:var(--line);margin-top:6px"><div style="height:3px;width:${pctDone}%;background:var(--gold2);transition:width .1s"></div></div>`;
        /* 进度日志：诊断用，也是 c2-stop 判「停止后不再有进度输出」的 console 证据；≥5% 或 ≥1s 一条 */
        const now = Date.now();
        if (pctDone >= logPct + 5 || now - logAt >= 1000) {
          logPct = pctDone; logAt = now;
          console.debug('[组合求解] 进度 ' + pctDone + '% · ' + (last.note || '') + ' · 当前 ' + fmt(last.dps || 0));
        }
      };
      if (resBox) { resBox.setAttribute('aria-busy', 'true'); resBox.innerHTML = '<div class="note">求解中… 交替优化 ' + unlock.length + ' 个系统，逐一黑盒试算中</div>'; }
      const pump = () => {
        job.timer = null;
        if (job.cancelled) return;              /* 停止后绝不再进下一片 */
        try {
          const start = Date.now();
          while (Date.now() - start < 12) {
            if (job.cancelled) return;          /* 切片内也检查：点停止后最迟本片结束时退出 */
            const st = it.next();
            if (st.done) { finish(st.value); return; }
            last = st.value; job.lastSeen = last;
          }
          paint();
          /* 切片之间留一个真实宏任务间隙：否则连片的 setTimeout(0) 会把输入事件排到后面，
             用户点「停止」时要等好几个候选 sweep 才被派发（实测 400~700ms）。 */
          if (!job.cancelled) job.timer = setTimeout(pump, 16);
        } catch (e) { fail = e; console.warn('[组合求解] 试算中断', e); finish(null); }
      };
      const finish = res => {
        if (job.cancelled || _comboJob !== job) return;   /* 已停止：半成品一律丢弃，不覆盖已有结果 */
        if (job.timer) { clearTimeout(job.timer); job.timer = null; }
        if (job.worker) { try { job.worker.terminate(); } catch (e) { } job.worker = null; }
        _comboJob = null;
        comboSetIdle(run);
        if (resBox) resBox.setAttribute('aria-busy', 'false');
        if (fail || !res) {
          const b = $('#comboResult');
          if (b) b.innerHTML = '<div class="note red">求解失败：' + String((fail && fail.message) || fail || '未知错误') + '</div>';
          return;
        }
        _comboResult = res;
        const sysNames = unlock.map(s => (window.ComboSolver.SYS_LABEL[s] || s)).join('、');
        const rejected = (res.history || []).filter(h => h.accepted === false).length;
        if (resBox) resBox.innerHTML = '' +
          '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:1px;background:var(--line);border:1px solid var(--line)">' +
            '<div style="background:var(--panel);padding:10px 12px"><div class="k" style="font-size:var(--fs-caption);color:var(--dim)">起始秒伤</div><div class="num" style="font-size:var(--fs-title)">' + fmt(res.startDps) + '</div></div>' +
            '<div style="background:var(--panel);padding:10px 12px"><div class="k" style="font-size:var(--fs-caption);color:var(--dim)">优化后</div><div class="num gold" style="font-size:var(--fs-title)">' + fmt(res.dps) + '</div></div>' +
            '<div style="background:var(--panel);padding:10px 12px"><div class="k" style="font-size:var(--fs-caption);color:var(--dim)">提升</div><div class="num green" style="font-size:var(--fs-title)">' + fmtPct(res.gainPct, 1) + '</div></div>' +
          '</div>' +
          '<div class="note cs-sum">优化系统：' + comboEsc(sysNames) +
            ' · 锁定：' + comboEsc(locked.length ? locked.map(s => (window.ComboSolver.SYS_LABEL[s] || s)).join('、') : '无') +
            ' · 共 ' + (res.history.length - 1) + ' 步' +
            (rejected ? '，其中 <b>' + rejected + '</b> 步试算后未采用' : '，每步都被采用') + '</div>' +
          comboStepsTable(res) +
          comboStepsFoot(res, Date.now() - t0) +
          '<div class="inlinebtns" style="margin-top:10px">' +
            '<button class="btn gold" id="comboSnapBtn">存快照</button>' +
            '<span class="note" style="font-size:var(--fs-caption)">存「可重放输入 + 结果」· 上限 12 条，超出按保存时间淘汰最旧</span>' +
          '</div>';
        /* 展开/收起：纯前端切 data-expanded，不重算、不重渲染 */
        const moreBtn = resBox && resBox.querySelector('.cs-more-btn');
        if (moreBtn) moreBtn.onclick = () => {
          const wrap = moreBtn.parentNode;
          const open = wrap.getAttribute('data-expanded') === '1';
          wrap.setAttribute('data-expanded', open ? '0' : '1');
          moreBtn.textContent = open ? '展开全部 ' + (res.history.length - 1) + ' 步' : '收起（只看前 ' + COMBO_FOLD + ' 步）';
        };
        const snapBtn = resBox && resBox.querySelector('#comboSnapBtn');
        if (snapBtn) snapBtn.onclick = () => saveComboSnapshot(res, unlock, locked);
        if (applyBtn) applyBtn.disabled = false;
      };
      /* 优先 Worker：停止 = terminate()，点击到界面复原不再被任何一次试算时长拖住。
         每次求解新建一个 Worker：terminate 过的实例绝不复用到下一次。 */
      if (comboCanWorker()) {
        let w = null;
        try { w = comboNewWorker(); } catch (e) { console.warn('[组合求解] Worker 建不起来，回落主线程切片', e); }
        if (w) {
          job.mode = 'worker';
          job.worker = w;
          run.dataset.engine = 'worker';
          console.info('[组合求解] 引擎：Web Worker（内联源 ' + Math.round(comboWorkerSource().length / 1024) + 'KB）');
          w.onmessage = ev => {
            const m = ev.data || {};
            if (job.cancelled || _comboJob !== job) return;      /* 已停止：迟到消息一律丢弃 */
            if (m.kind === 'progress') { last = m.last; job.lastSeen = last; paint(); return; }
            if (m.kind === 'done') { finish(m.res); return; }
            if (m.kind === 'error') { fail = new Error(m.message || 'Worker 求解失败'); finish(null); return; }
            /* ready / stopped / pong 都不需要处理 */
          };
          w.onerror = ev => {
            if (job.cancelled || _comboJob !== job) return;
            fail = new Error('Worker 运行错误：' + ((ev && ev.message) || 'unknown'));
            finish(null);
          };
          try { w.postMessage({ kind: 'solve', opts: opts }); return; }
          catch (e) {
            console.warn('[组合求解] 参数不能结构化克隆，回落主线程切片', e);
            try { w.terminate(); } catch (e2) { }
            job.worker = null; job.mode = 'main';
          }
        }
      }
      /* 回落：主线程分片（开发态 index.html，或 Worker 不可用/启动失败） */
      run.dataset.engine = 'main';
      console.info('[组合求解] 引擎：主线程切片（' + (comboCanWorker() ? 'Worker 启动失败' : '未找到内联 Worker 源') + '），单次停止延迟受单次试算时长约束');
      const it = window.ComboSolver.solveComboGen(opts);
      job.timer = setTimeout(pump, 30);
    };
    const apply = $('#comboApply');
    if (apply) apply.onclick = () => {
      if (!_comboResult) return;
      state._jumpSnap = null;          /* 构筑已变，旧的「回单跳」横幅作废 */
      if (applyComboCfg(_comboResult.cfg, false)) toast('已应用组合最优解');
    };
  }

  function bindSolver() {
    safeRun('组合求解', bindCombo);
    if ($('#svTierQuick')) $('#svTierQuick').onclick = () => {
      if (svHandle) return; svTier = 'quick'; renderSolver(); selectTemplate(svActiveId);
    };
    if ($('#svTierStd')) $('#svTierStd').onclick = () => {
      if (svHandle) return; svTier = 'standard'; renderSolver(); selectTemplate(svActiveId);
    };
    if ($('#svStart')) $('#svStart').onclick = startSolve;
    if ($('#svCancel')) $('#svCancel').onclick = cancelSolve;
  }

  /* ------------------------------------------------------------ minions */
  const BONUS_LABEL = {
    all: '全伤害', physical: '物理', fire: '火焰', cold: '冰霜', lightning: '闪电', poison: '毒素', arcane: '奥术',
    basic: '基础', strong: '强力', special: '特殊', dot: '持续',
    healthy: '健康', injured: '受伤', slowed: '减速', immobilized: '定身', elite: '精英',
    bleeding: '流血', poisoned: '中毒', burning: '燃烧', distant: '远处', vulnerable: '易伤',
    cc: '暴击率', cd: '暴伤', as: '攻速', cdr: '冷却', manaMax: '最大法力',
    str: '力量', dex: '敏捷', int: '智力'
  };
  const bonusText = m => Object.keys(m.bonus || {}).map(k => {
    if (k === 'vs') return Object.entries(m.bonus.vs).map(([x, v]) => `对${BONUS_LABEL[x] || x} +${v}%`).join('，');
    if (k === 'dmg') return Object.entries(m.bonus.dmg).map(([x, v]) => `${BONUS_LABEL[x] || x} +${v}%`).join('，');
    if (k === 'stat') return Object.entries(m.bonus.stat).map(([x, v]) => `${BONUS_LABEL[x] || x} +${v}${x === 'manaMax' ? '' : '%'}`).join('，');
    if (k === 'statPct') return Object.entries(m.bonus.statPct).map(([x, v]) => `${BONUS_LABEL[x] || x} +${v}%`).join('，');
    if (k === 'mana') return '法力消耗 -10%';
    if (k === 'def') return '防御向';
    return '';
  }).filter(Boolean).join('；') || '防御向被动';

  /* 真源成长口径：被动值(L) = base × (1 + bonusPerLevel × (eff-1))。
     只放大数值型被动（vs/dmg/stat/statPct/mana），mana/def 等描述型保持原文。 */
  const bonusTextAtLevel = (m, eff) => {
    const ratio = m.bonusPerLevel || 0;
    const k = 1 + ratio * Math.max(0, (eff || 1) - 1);
    const fmt = v => (Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) : v.toFixed(1));
    return Object.keys(m.bonus || {}).map(key => {
      const scale = v => fmt(v * k);
      if (key === 'vs') return Object.entries(m.bonus.vs).map(([x, v]) => `对${BONUS_LABEL[x] || x} +${scale(v)}%`).join('，');
      if (key === 'dmg') return Object.entries(m.bonus.dmg).map(([x, v]) => `${BONUS_LABEL[x] || x} +${scale(v)}%`).join('，');
      if (key === 'stat') return Object.entries(m.bonus.stat).map(([x, v]) => `${BONUS_LABEL[x] || x} +${scale(v)}${x === 'manaMax' ? '' : '%'}`).join('，');
      if (key === 'statPct') return Object.entries(m.bonus.statPct).map(([x, v]) => `${BONUS_LABEL[x] || x} +${scale(v)}%`).join('，');
      if (key === 'mana') return '法力消耗 -10%';
      if (key === 'def') return '防御向';
      return '';
    }).filter(Boolean).join('；') || '防御向被动';
  };

  /* ---------------- 仆从装备（单槽 · 不分部位 · 无主词条） ----------------
     真源 ItemData 只有 RareMinionGear1–3 与 LegendaryMinionGear1，即只有稀有/传奇两档。
     传奇 3 条、稀有 2 条（均为用户游戏内实测）。
     词条从 affix.js 的 MINION_POOL 合并池随机，没有主/副之分。 */
  const MN_RARITIES = ['rare', 'legendary', 'ancient'];
  function mnModel(r) {
    const AF = window.AffixMath;
    const m = AF && AF.MINION_GEAR && AF.MINION_GEAR.rarities[r];
    return m || { name: r, affixes: 3 };
  }
  const mnStatLabel = st => {
    const AF = window.AffixMath;
    return (AF && AF.STAT_NAMES && AF.STAT_NAMES[st]) || ('词条' + st);
  };
  function mnItem() {
    const b = state.minionGearBuild;
    return b && b.slots && b.slots[0] ? b.slots[0] : null;
  }
  function mnDefaultAffixes(rarity) {
    const AF = window.AffixMath;
    const pool = (AF && AF.MINION_POOL) || [];
    const eleStat = { physical: 23, fire: 24, cold: 25, lightning: 26, poison: 27, arcane: 28 }[state.element];
    const mainStat = { warrior: 0, sorcerer: 2, hunter: 1, monk: 1 }[state.classKey];
    const prefer = [mainStat, eleStat, 5, 4, 65, 6, 3].filter(x => x != null && pool.indexOf(x) >= 0);
    const out = [];
    const cap = mnModel(rarity).affixes;
    prefer.concat(pool).forEach(st => { if (out.length < cap && out.indexOf(st) < 0) out.push(st); });
    return out;
  }
  /* 唯一的写入口：改稀有度/装分/掷骰/某条词条都走这里 */
  function mnSetItem(patch) {
    const cur = mnItem();
    const p = patch || {};
    const rarity = p.rarity || (cur && cur.rarity) || 'legendary';
    const ilvl = p.ilvl != null ? p.ilvl : ((cur && cur.ilvl) || 700);
    const roll = p.roll != null ? p.roll : ((cur && cur.roll) || 1);
    let affixes = p.affixes ? p.affixes.slice() : ((cur && cur.affixes) || []).slice();
    const cap = mnModel(rarity).affixes;
    const fresh = mnDefaultAffixes(rarity);
    while (affixes.length < cap) {
      const add = fresh.find(st => affixes.indexOf(st) < 0);
      if (add == null) break;
      affixes.push(add);
    }
    affixes = affixes.slice(0, cap);
    state.minionGearBuild = {
      name: '仆从装备', minion: true, ilvl, rarity, roll,
      slots: [{ minion: true, rarity, ilvl, roll, affixes }]
    };
    state._cache = {}; state._gearKey = null; state._affixCache = null;
    scheduleDraft();
    recomputeAll();
    renderMnGear();
  }
  function mnClearGear() {
    state.minionGearBuild = null;
    state._cache = {}; state._gearKey = null; state._affixCache = null;
    scheduleDraft();
    recomputeAll();
    renderMnGear();
  }
  function mnPreview() {
    const AF = window.AffixMath;
    const it = mnItem();
    if (!it) return '未带仆从装备。';
    const rar = it.rarity === 'ancient' ? 'legendary' : it.rarity;
    const roll = it.roll == null ? 1 : it.roll;
    const lines = (it.affixes || []).map(st => `${mnStatLabel(st)} <b class="gold">+${AF.affixValue(it.ilvl, rar, st, roll)}</b>`);
    let g = null, gErr = null;
    /* 面板必须清空：buildGear 会先把 cfg.gear 当基数写进结果，仆从装备没有面板层，
       沿用玩家面板会把面板值算成"仆从装备贡献"（预览虚高，且与引擎口径不一致）。 */
    try { g = AF.buildGear(Object.assign({}, cfg(), { gearBuild: state.minionGearBuild, gear: {} })); }
    catch (e) { gErr = e; console.warn('[仆从装备] 数值预览失败', e); }
    const mods = g ? [
      ['主属性', g.main], ['暴击率', g.cc], ['暴伤', g.cd], ['攻速', g.as],
      ['元素伤', g.ele], ['类型伤', g.type], ['全伤', g.all],
      ['对精英', g.vsElite], ['对易伤', g.vsVuln], ['冷却', g.cdr]
    ].filter(x => x[1] > 0).map(x => `${x[0]} +${Math.round(x[1])}`) : [];
    const M = D.MECHANICS.minion;
    const lv = state.minionLevel != null ? state.minionLevel : M.levelMax;
    const locked = lv < M.gearStar;
    return `${lines.join('　') || '未选词条'}<br><span class="dim">并入角色属性池：${mods.join('，') || '无有效输出词条'}</span>`
      + (gErr ? `<br><b class="red">装备数值读取失败：${legEsc(String((gErr && gErr.message) || gErr))}</b>` : '')
      + (locked ? `<br><b class="red">当前 ${lv} 星，未达 ${M.gearStar} 星：装备不生效（缰绳不加星）</b>` : '');
  }
  function renderMnGear() {
    const AF = window.AffixMath;
    const M = D.MECHANICS.minion;
    txt('#mnGearStar', M.gearStar);
    const it = mnItem();
    const on = $('#mnGearOn');
    if (on) on.checked = !!it;
    const rarSel = $('#mnGearRarity');
    if (rarSel) {
      if (rarSel.dataset.list !== MN_RARITIES.join(',')) {
        rarSel.innerHTML = MN_RARITIES.map(r => `<option value="${r}">${mnModel(r).name}</option>`).join('');
        rarSel.dataset.list = MN_RARITIES.join(',');
      }
      rarSel.value = it ? it.rarity : 'legendary';
    }
    setPselBtn('mnGearRarityBtn', it ? mnModel(it.rarity).name + ' · ' + mnModel(it.rarity).affixes + ' 条' : '—');
    const ilvl = $('#mnGearIlvl');
    if (ilvl && document.activeElement !== ilvl) ilvl.value = it ? it.ilvl : 700;
    const roll = $('#mnGearRoll');
    if (roll) roll.value = Math.round(((it ? it.roll : 1) || 1) * 100);
    txt('#mnGearRollVal', ((it ? it.roll : 1) || 1).toFixed(2));

    const box = $('#mnGearAffixes');
    if (box) {
      if (!it) {
        box.innerHTML = '<div class="note" style="font-size:var(--fs-caption);line-height:1.7">勾选上方「带上仆从装备」开始配置。它只有一个槽，词条从合并池随机，没有主词条。</div>';
      } else {
        const cap = mnModel(it.rarity).affixes;
        let html = '';
        for (let i = 0; i < cap; i++) {
          const st = (it.affixes || [])[i];
          html += `<button type="button" class="eq-aff" data-mnaffix="${i}">
            <span class="ea-i">词条 ${i + 1}</span>
            <span class="ea-n">${st == null ? '＋ 选一条词条' : legEsc(mnStatLabel(st))}</span>
            <span class="ea-v">${st == null ? '—' : plusVal(eqValueText(st, it))}</span>
            <span class="ea-e">${st == null ? '选' : '改'}</span></button>`;
        }
        box.innerHTML = html;
      }
    }
    const pv = $('#mnGearPreview');
    if (pv) pv.innerHTML = mnPreview();
  }
  function mnOpenAffix(idx) {
    const AF = window.AffixMath;
    const it = mnItem();
    if (!AF || !it) return;
    const cur = (it.affixes || [])[idx];
    const used = (it.affixes || []).filter((_, i) => i !== idx);
    const groups = [];
    ((AF.MINION_POOL) || []).forEach(st => {
      const cat = statCatOf(st);
      let g = groups.find(x => x.id === cat.id);
      if (!g) { g = { id: cat.id, name: cat.name, items: [] }; groups.push(g); }
      g.items.push({
        id: String(st),
        label: mnStatLabel(st),
        right: plusVal(eqValueText(st, it)),
        on: st === cur,
        disabled: used.indexOf(st) >= 0,
        kw: used.indexOf(st) >= 0 ? '已选' : ''
      });
    });
    const order = STAT_CATS.map(c => c.id).concat(['other']);
    groups.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    openPickAll({
      title: '仆从装备 · 词条 ' + (idx + 1),
      placeholder: '搜词条名，如 暴击、元素、护甲',
      cols: 'wide',
      foot: '仆从装备没有主词条：所有词条同权，不能重复',
      groups,
      onPick: id => {
        const arr = (mnItem().affixes || []).slice();
        arr[idx] = +id;
        mnSetItem({ affixes: arr.filter(x => x != null) });
      }
    });
  }

  /* 协同被动槽（真源 SlaveData.Passives）：**训练星级** ≥10 解锁。
     缰绳只加技能/被动数值，不解锁槽位（用户实测）。 */
  function renderSynergy() {
    const sel = $('#mnSynergy');
    if (!sel) return;
    const MD = window.MinionData;
    const M = D.MECHANICS.minion;
    const stars = Math.max(M.levelMin, Math.min(M.levelMax, state.minionLevel != null ? state.minionLevel : M.levelMax));
    const eff = stars + (state.minionReins ? M.reinsBonus : 0);
    const unlocked = stars >= (M.synergyStar || 10);
    const hint = $('#mnSynStarHint');
    if (hint) hint.textContent = unlocked ? '已解锁 · ' + stars + ' 星' : `需 ${M.synergyStar} 星（当前 ${stars} 星，技能等级 ${eff} 不算星）`;
    sel.innerHTML = '<option value="">— 不带协同被动 —</option>';
    if (!MD || !MD.PASSIVES) return;
    // 按仆从分组，组内按 statName
    const bySlave = {};
    MD.PASSIVES.forEach((p, idx) => {
      const k = p.slave + '|' + p.stat;
      (bySlave[p.slaveZh] || (bySlave[p.slaveZh] = [])).push({ k, p, idx });
    });
    Object.keys(bySlave).forEach(zname => {
      const og = el('optgroup'); og.label = zname;
      bySlave[zname].forEach(x => {
        const o = el('option'); o.value = x.k;
        o.textContent = x.p.statName + ' · ' + x.p.text.replace(x.p.statName + ' ', '');
        og.appendChild(o);
      });
      sel.appendChild(og);
    });
    const cur = state.minionSynergy;
    const curKey = cur && cur.slave != null ? (cur.slave + '|' + cur.stat) : '';
    if (curKey) sel.value = curKey;
    sel.disabled = !unlocked;
    const desc = $('#mnSynDesc');
    if (desc && cur && (MD.PASSIVES || []).length) {
      const p = MD.PASSIVES.find(x => x.slave === cur.slave && x.stat === cur.stat);
      desc.innerHTML = p && unlocked
        ? `<b class="gold">${p.slaveZh} · ${p.statName}</b>：${p.text}（真源 Base+PerLevel×9，10 级固定值）`
        : '10 星（有效等级 10）主仆从可额外携带一个已培养至 10 级的其他仆从的被动。';
    }
    syncMnBtnLabels();
  }

  /* 39 只仆从靠滚动找太费劲：给一个搜索 + 稀有度分段，和参考站的榜单筛选是同一个道理 */
  let mnQuery = '', mnRar = '';

  function renderMinions() {
    const grid = $('#minionGrid'); grid.innerHTML = '';
    const q = mnQuery.trim().toLowerCase();
    const pool = D.MINIONS.filter(m => {
      if (mnRar && m.rarity !== mnRar) return false;
      if (!q) return true;
      return (m.name + ' ' + (m.bonus ? bonusText(m) : '')).toLowerCase().indexOf(q) >= 0;
    });
    pool.forEach(m => {
      const d = el('div', 'minion' + (m.id === state.minionId ? ' on' : ''));
      d.setAttribute('data-rar', m.rarity || '');
      d.innerHTML = `<div class="top"><span class="nm">${m.name}</span><span class="rar">${m.rarity}</span></div>
        <div class="bo">${bonusText(m)}</div><div class="cap">车厢容量 ${m.cap}</div>`;
      d.onclick = () => { state.minionId = m.id; state._cache = {}; state._gearKey = null; state._affixCache = null; renderMinions(); recomputeAll(); };
      grid.appendChild(d);
    });
    if (!pool.length) grid.innerHTML = '<div class="dim" style="font-size:var(--fs-small);padding:8px 2px">没有匹配的仆从。清掉搜索词或切回「全部」。</div>';
    const cnt = $('#mnCount');
    if (cnt) cnt.textContent = pool.length === D.MINIONS.length ? ('共 ' + pool.length + ' 只') : (pool.length + ' / ' + D.MINIONS.length + ' 只');
    const cur = D.MINIONS.find(m => m.id === state.minionId);
    $('#minionCurrent').textContent = cur ? `${cur.name} · ${cur.rarity}` : '—';
    renderMinionPanel();
  }

  function renderMinionPanel() {
    const M = D.MECHANICS.minion;
    const r = state._result;
    const info = r && r.minion;
    const lv = state.minionLevel;
    const eff = state.minionReins ? lv + M.reinsBonus : lv;
    const curMin = (D.MINIONS || []).find(m => m.id === state.minionId);
    txt('#phMinion', curMin ? curMin.name : '—');
    txt('#phMinionLv', lv + ' 星 · 技能 L' + eff + (state.minionReins ? '（缰绳 +' + M.reinsBonus + '）' : ''));
    $('#mnLevel').value = lv;
    $('#mnLevelVal').textContent = lv;
    $('#mnReins').checked = !!state.minionReins;

    renderMnGear();
    renderSynergy();

    // 星级 = 训练等级（唯一真源）。缰绳只加技能等级，不点亮星、不解锁槽位。
    const cell = [];
    for (let i = 1; i <= M.levelMax; i++) cell.push(i);
    $('#mnStars').innerHTML = `
      <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px">
        ${cell.map(i => `<span class="star${i <= lv ? ' on' : ''}" title="${i} 星">★</span>`).join('')}
        ${state.minionReins ? `<span class="star reins" title="传奇缰绳：技能/被动 +${M.reinsBonus} 级，不加星">+${M.reinsBonus}</span>` : ''}
      </div>
      <div class="note" style="font-size:var(--fs-caption);line-height:1.8">
        <div>${lv >= M.gearStar ? '<b class="gold">' + M.gearStar + ' 星</b>：已解锁仆从装备' : '<span class="dim">' + M.gearStar + ' 星：解锁仆从装备</span>'}</div>
        <div>${lv >= M.synergyStar ? '<b class="gold">' + M.synergyStar + ' 星</b>：已解锁协同被动槽' : '<span class="dim">' + M.synergyStar + ' 星：解锁协同被动槽</span>'}</div>
        <div class="dim" style="margin-top:6px">缰绳的 +${M.reinsBonus} 级只作用于技能/被动数值，<b>不点亮星、不解锁任何槽位</b>。</div>
      </div>`;

    if (!info) { $('#mnDetail').innerHTML = '<div class="note">未选择仆从。</div>'; return; }
    const growth = curMin && curMin.bonusPerLevel ? curMin.bonusPerLevel : 0;
    const baseTxt = bonusText(curMin);
    const lvTxt = bonusTextAtLevel(curMin, info.eff);
    const grew = growth > 0 && info.eff > 1;
    const abil = info.ability || [];
    const abilTxt = abil.length ? abil.map(a => `${a.zh}<span class="tag ${a.kind === 'buff' ? 'b' : 'sp'}">${a.kind === 'buff' ? '增益' : '伤害'}</span>`).join('、') : '无主动技能（多数仆从只有被动）';
    const synTxt = info.synergy ? `${info.synergy.slaveZh} · ${info.synergy.text}` : '—';
    $('#mnDetail').innerHTML = `
      <div class="field"><label>被动加成（${grew ? 'L' + info.eff + ' 成长后' : '1 级基准'}</label><span class="num">${grew ? lvTxt : baseTxt}</span></div>
      ${grew ? `<div class="field"><label>被动成长系数</label><span class="num">每级 +${(growth * 100).toFixed(growth < 0.1 ? 2 : 1)}%（相对 1 级）· 真源 PerLevel/Base</span></div>
      <div class="field"><label>1 级基准值</label><span class="num dim">${baseTxt}</span></div>` : ''}
      <div class="field"><label>技能等级 / 强化后</label><span class="num">${info.level} → ${info.eff}${state.minionReins ? '（缰绳 +' + M.reinsBonus + '）' : ''}</span></div>
      <div class="field"><label>主动技能</label><span class="num">${abilTxt}</span></div>
      <div class="field"><label>协同被动（10 星）</label><span class="num gold">${synTxt}</span></div>
      <div class="field"><label>仆从装备</label><span class="num">${info.gear === 'custom' ? '已生效（' + (mnItem() ? mnModel(mnItem().rarity).name + ' · ' + mnModel(mnItem().rarity).affixes + ' 条' : '') + '）' : (mnItem() ? '已配置但未达 ' + M.gearStar + ' 星，不生效' : '—')}</span></div>
      <div class="note" style="margin-top:10px">
        仆从只有被动稳定作用于角色；<b>主动技能多数是给角色加增益/状态</b>（治愈/顺风/护壳/法力…），
        真源 Effects 未展开伤害倍率，故<b>不计入 DPS</b>，仅作机制标注。被动随有效等级成长（真源 <b>Base + PerLevel×(L-1)</b>）。
      </div>`;
  }

  function bindMinions() {
    const q = $('#mnSearch');
    if (q) q.addEventListener('input', e => { mnQuery = e.target.value || ''; renderMinions(); });
    const seg = $('#mnRarSeg');
    if (seg) seg.addEventListener('click', e => {
      const b = e.target.closest('[data-mnrar]'); if (!b) return;
      mnRar = b.dataset.mnrar || '';
      [...seg.querySelectorAll('[data-mnrar]')].forEach(x => x.classList.toggle('on', x === b));
      renderMinions();
    });
    const lv = $('#mnLevel'), reins = $('#mnReins');
    if (lv) lv.addEventListener('input', e => {
      state.minionLevel = Math.max(1, Math.min(10, parseInt(e.target.value, 10) || 1));
      state._cache = {}; state._gearKey = null; state._affixCache = null;
      $('#mnLevelVal').textContent = state.minionLevel;
      renderMinions(); recomputeAll();
    });
    if (reins) reins.addEventListener('change', e => {
      state.minionReins = e.target.checked;
      state._cache = {}; state._gearKey = null; state._affixCache = null;
      renderMinions(); recomputeAll();
    });
    const synSel = $('#mnSynergy');
    if (synSel) synSel.addEventListener('change', e => {
      const v = e.target.value;
      if (!v) state.minionSynergy = null;
      else {
        const [slave, stat] = v.split('|');
        state.minionSynergy = { slave, stat: parseInt(stat, 10) };
      }
      state._cache = {}; recomputeAll();
      safeRun('协同被动', renderSynergy);
    });

    /* ---- 仆从装备：单槽配置，交互与装备页词条库完全一致 ---- */
    const on = $('#mnGearOn');
    if (on) on.addEventListener('change', () => {
      if (on.checked) {
        if (!mnItem()) mnSetItem({ rarity: 'legendary' });
        toast('已带上仆从装备');
      } else { mnClearGear(); toast('已取下仆从装备'); }
    });
    const rarBtn = $('#mnGearRarityBtn');
    if (rarBtn) rarBtn.addEventListener('click', () => {
      const cur = mnItem();
      openPickAll({
        title: '仆从装备稀有度',
        search: false, cols: 1,
        foot: '真源只有稀有 / 传奇两档：传奇 3 条、稀有 2 条；远古 = 传奇基底满掷 1.15',
        items: MN_RARITIES.map(r => ({
          id: r, label: mnModel(r).name, right: mnModel(r).affixes + ' 条',
          note: mnModel(r).note, on: !!cur && cur.rarity === r
        })),
        onPick: id => mnSetItem({ rarity: id })
      });
    });
    const ilvl = $('#mnGearIlvl');
    if (ilvl) ilvl.addEventListener('change', () => {
      if (!mnItem()) return;
      mnSetItem({ ilvl: Math.max(100, Math.min(1000, parseInt(ilvl.value, 10) || 700)) });
    });
    const roll = $('#mnGearRoll');
    if (roll) roll.addEventListener('input', () => {
      const r = (parseInt(roll.value, 10) || 100) / 100;
      txt('#mnGearRollVal', r.toFixed(2));
      if (mnItem()) mnSetItem({ roll: r });
    });
    const aff = $('#mnGearAffixes');
    if (aff) aff.addEventListener('click', e => {
      const b = e.target.closest('[data-mnaffix]');
      if (b) mnOpenAffix(+b.dataset.mnaffix);
    });

    const synBtn = $('#mnSynBtn');
    if (synBtn && $('#mnSynergy')) synBtn.addEventListener('click', () => {
      const sel = $('#mnSynergy');
      if (sel.disabled) { toast('协同槽要 ' + D.MECHANICS.minion.synergyStar + ' 星；缰绳只加技能等级，不加星'); return; }
      const MD = window.MinionData;
      const cur = sel.value;
      const bySlave = {};
      ((MD && MD.PASSIVES) || []).forEach(p => {
        const k = p.slave + '|' + p.stat;
        (bySlave[p.slaveZh] || (bySlave[p.slaveZh] = [])).push({ id: k, label: p.statName, note: p.text, on: k === cur });
      });
      const groups = [{ name: '不带', items: [{ id: '', label: '不带协同被动', on: !cur }] }];
      Object.keys(bySlave).forEach(z => groups.push({ name: z, items: bySlave[z] }));
      openPickAll({
        title: '协同被动 · 取一个已培养至 10 级的其他仆从被动',
        placeholder: '搜仆从名或被动，如 攻速、暴击',
        cols: 'wide',
        foot: '按真源 Base + PerLevel×9 的 10 级固定值生效',
        groups,
        onPick: id => { sel.value = id; sel.dispatchEvent(new Event('change')); }
      });
    });
  }

  /* 按钮文案跟随 select 实际值（选择后、重绘后都要同步） */
  function syncMnBtnLabels() {
    const synSel = $('#mnSynergy');
    if (synSel) {
      const opt = synSel.selectedOptions && synSel.selectedOptions[0];
      setPselBtn('mnSynBtn', synSel.value && opt ? opt.textContent.split(' · ')[0] : '不带协同被动');
    }
  }

  function bindAgent() {
    const send = () => askAgent($('#agInput').value);
    if ($('#agSend')) $('#agSend').addEventListener('click', send);
    if ($('#agInput')) $('#agInput').addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
  }

  /* ------------------------------------------------------------ 智能体 */
  let KB = null;
  let KB_TRIED = false;

  async function loadKB() {
    if (KB || KB_TRIED) return KB;
    KB_TRIED = true;
    // 优先用 <script> 注入的全局数据：file:// 直接打开时 fetch 本地 json 会被浏览器禁止
    if (typeof window !== 'undefined' && window.DESKRAWL_KB) {
      KB = window.DESKRAWL_KB;
      return KB;
    }
    // http 场景下兜底/热更新
    try {
      const r = await fetch('./knowledge/kb.json');
      if (r.ok) KB = await r.json();
    } catch (e) { KB = null; console.warn('[知识库] kb.json 读取失败，改用直答', e); }
    return KB;
  }

  const STOP = ['怎么', '什么', '多少', '么算', '怎样', '为何', '为什', '可以', '需要', '一个', '这个', '那个', '现在', '如何', '请问', '一下', '我的', '应该', '还是', '比较', '么样'];

  function grams(s) {
    const t = String(s).replace(/[^\u4e00-\u9fa5a-z0-9]/gi, '').toLowerCase();
    const out = [];
    for (let i = 0; i < t.length - 1; i++) {
      const g = t.slice(i, i + 2);
      if (!STOP.includes(g)) out.push(g);
    }
    return out;
  }

  function sections(kb) {
    const out = [];
    (kb ? kb.docs : []).forEach(d => {
      const parts = d.text.split(/\n## /);
      parts.forEach((p, i) => {
        const title = (i === 0 ? p.split('\n')[0] : p.split('\n')[0]).replace(/^#\s*/, '');
        out.push({ doc: d.id, title, text: i === 0 ? p : '## ' + p });
      });
    });
    return out;
  }

  let SEC = null;
  function retrieve(q, k) {
    if (!KB) return [];
    if (!SEC) SEC = sections(KB);
    const g = grams(q);
    const uniq = [...new Set(g)];
    const scored = SEC.map(s => {
      const t = s.text.toLowerCase();
      let hit = 0;
      uniq.forEach(x => { if (t.includes(x)) hit += 1; });
      const tg = grams(s.title);
      const th = tg.filter(x => uniq.includes(x)).length;
      // 标题命中权重远高于正文命中，避免泛化段落压过专门章节
      const score = th * 10 + hit;
      return { ...s, score, hit, th };
    }).filter(x => x.hit >= 1 && (x.th > 0 || x.hit >= 2)).sort((a, b) => b.score - a.score);
    return scored.slice(0, k || 3);
  }

  const ALL_AB = () => {
    const out = [];
    Object.entries(D.CLASSES).forEach(([k, c]) => {
      [...c.basics, ...c.strongs, ...c.specials].forEach(a => out.push({ ...a, cls: k }));
    });
    return out;
  };

  function findSkillInQuery(q) {
    const all = ALL_AB();
    return all.find(a => q.includes(a.name)) || null;
  }

  function findLegInQuery(q) {
    return D.LEGENDARIES.find(L => q.includes(L.name)) || null;
  }

  const SLOT_CN = { weapon: '武器', helm: '头盔', shoulder: '肩甲', chest: '胸甲', gloves: '手套', belt: '腰带', pants: '护腿', boots: '靴子', neck: '项链', ring: '戒指', back: '披风' };
  const SLOT_EN = Object.fromEntries(Object.entries(SLOT_CN).map(([k, v]) => [v, k]));

  /** 百分比显示的唯一出口：负号只在这里加。调用方再手写 '+' 就会渲染成 "+-3.20%"。
      d 可指定小数位（默认 2）；非有限值给 '—'，与 fmt() 的空态一致。 */
  function fmtPct(n, d) {
    const v = Number(n);
    if (!isFinite(v)) return '—';
    return (v >= 0 ? '+' : '') + v.toFixed(d == null ? 2 : d) + '%';
  }

  /** 词条数值的加号：词条值是量级、恒非负，但万一数据坏了也不许渲染成 "+-3.2"。
      符号只由 fmtPct / plusVal 两处产生，别处手写 '+' 拼接标签是另一回事。 */
  function plusVal(txt) {
    const s = String(txt == null ? '' : txt);
    return s.charAt(0) === '-' ? s : '+' + s;
  }

  /* 组装回答：返回 { html, trace } */
  function answer(q) {
    const raw = q.trim();
    const qq = raw.toLowerCase();
    const cur = state._result;
    const agg = cur.agg;
    const cls = D.CLASSES[state.classKey];
    const hitWord = ['单跳', '一跳', '每跳', '多少伤害', '打多少', '倍率'].some(w => raw.includes(w));
    const dpsWord = ['秒伤', 'dps', '多久', '击杀', '快不快', '输出'].some(w => qq.includes(w));
    const affixWord = ['词条', '词缀', '附魔', '选什么', '优先', '配装'].some(w => raw.includes(w));
    const talentWord = ['天赋', '点法', '怎么点', '加点'].some(w => raw.includes(w));
    const minionWord = ['仆从', '宠物', '缰绳', '共鸣', '车厢'].some(w => raw.includes(w));
    const mechWord = ['静电', '易伤', '全伤', '乘区', '暴击', '公式', '独立', '加算', '脆裂', '霜裂', '暴击伤害', '受到伤害', '受伤增加', '元素伤', '类型伤', 'dot', '持续伤害'].some(w => qq.includes(w));
    const verWord = ['版本', '更新', '补丁', 'patch'].some(w => qq.includes(w));

    const skill = findSkillInQuery(raw);
    const leg = findLegInQuery(raw);
    const trace = [];

    /* 1) 单跳 */
    if (skill && (hitWord || qq.includes('伤害'))) {
      const c2 = {
        armor: state.enemy.armor, mr: state.enemy.mr,
        enemyLevel: 70, attackerLevel: D.MECHANICS.playerLevel || 70, critDR: state.enemy.critdr / 100,
        count: state.enemy.count,
        electroStacks: state.electroStacks != null ? state.electroStacks : cur.electroStacks,
        brittleStacks: state.brittleStacks || 0,
        brittleZone: 'crit'   // claims B01：脆裂进暴伤池（已定论，无可切换口径）
      };
      // 单跳：用用户逐项确认的 0/1 视图，不读场景覆盖率
      const stConf = hitStates();
      if (state.singleCrit != null && state.singleCrit >= 0) stConf.critHit = state.singleCrit;
      c2._state = E.makeStateView(c2, { mode: 'instant', states: stConf, confirmed: true });
      const z = E.hitZones(agg, skill, c2);
      const rows = z.zones.map((x, i) => {
        const acc = z.zones.slice(0, i + 1).reduce((a, y, j) => (j === 0 ? y.value : a * y.mult), 1);
        return `<span>${x.name}</span><span>×${x.mult.toFixed(2)}</span>`;
      }).join('');
      trace.push({ t: '调用 hitZones()', b: `${skill.name} · ${skill.pct}%${z.hits > 1 ? ' × ' + z.hits + ' 段' : ''} → ${fmt2(z.total)}`, k: 'engine.js · zoneSet' });
      return {
        html: `<b>${skill.name}</b> 在当前面板 + 已确认状态下，单跳期望 <b>${fmt2(z.total)}</b>，约 <code>×${(z.total / agg.weaponDamage).toFixed(1)}</code> 武器伤害。${z.hits > 1 ? `（${z.hits} 段合计）` : ''}
          <div class="kv">${rows}</div>
          口径：单跳瞬时——命中瞬间成立的状态：<b>${hitStateNames()}</b>；其余按 0 计，<b>不摊覆盖率</b>。要算平均秒伤请用总览。
          <div class="src">状态可在「伤害计算 → 单跳状态确认」区逐项勾选修改</div>`,
        trace
      };
    }

    /* 2) 秒伤 */
    if (dpsWord && !affixWord) {
      const rows = Object.entries(cur.breakdown).filter(([, v]) => v.dmg > 0).sort((a, b) => b[1].dmg - a[1].dmg)
        .map(([k, v]) => `<span>${abName(k)}</span><span>${(v.dmg / cur.total * 100).toFixed(1)}%</span>`).join('');
      trace.push({ t: '调用 simulate()', b: `${cls.name} · ${cur.duration}s · ${fmt(cur.dps)} / 秒`, k: 'engine.js · 0.05s 逐帧' });
      return {
        html: `当前构筑秒伤 <b>${fmt(cur.dps)}</b>（约 <code>×${(cur.dpsPct/100).toFixed(0)}</code> 武器伤害/秒），有效生命 ${fmt(state.enemy.hp)} 的目标 ${(state.enemy.hp / cur.dps).toFixed(1)} 秒打完。
          <div class="kv">${rows}</div>
          想要更高，先看占比最大的那项：它的乘区是不是已经堆满了。换一件装备前，用装备页算一下净收益。
          <div class="src">口径：${D.VERSION.game} · ${state.enemy.name} · ${state.gear.name}</div>`,
        trace
      };
    }

    /* 3) 词条 */
    if (affixWord) {
      let slot = state.slot;
      for (const [cn, en] of Object.entries(SLOT_EN)) if (raw.includes(cn)) slot = en;
      const res = E.rankAffixes(Object.assign(cfg(), { slot }), { duration: 30, lite: true });
      const top = res.list.slice(0, 5);
      trace.push({ t: '调用 rankAffixes()', b: `${SLOT_CN[slot]} · 试算 ${res.list.length} 条词缀 · 最优 ${top[0] ? top[0].name : '—'}`, k: 'engine.js · 30s lite' });
      return {
        html: `<b>${SLOT_CN[slot]}</b> 部位现在追加一条 ilvl700 中值词条，收益排序：
          <div class="kv">${top.map((a, i) => `<span>${i + 1}. ${a.name}</span><span>${fmtPct(a.delta)}</span>`).join('')}</div>
          这是"从当前面板再加一条"的边际收益，不是绝对值。同一个乘区堆得越高，同数值的收益越低——所以榜单会随你的配装变化。
          <div class="src">如果想看别的部位，问"头盔词条怎么选"这种</div>`,
        trace
      };
    }

    /* 4) 天赋 */
    if (talentWord) {
      const pts = Object.values(state.talents).reduce((a, b) => a + b, 0);
      const list = Object.entries(state.talents).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);
      const nameOf = id => {
        for (const row of cls.talents) { const t = row.items.find(i => i.id === id); if (t) return t.name; }
        return id;
      };
      trace.push({ t: '读取当前天赋', b: `${pts} 点 · ${list.length} 个天赋`, k: 'state.talents' });
      return {
        html: `当前 <b>${pts}/70</b> 点，主要投入：
          <div class="kv">${list.map(([k, v]) => `<span>${nameOf(k)}</span><span>${v} 点</span>`).join('')}</div>
          10 / 30 / 60 三行是专精行（同排互斥，候选 3–4 个），换专精要把已点的先退掉。要我按当前技能组重算一遍最优分配，点天赋页的「自动规划」——它会逐点比较边际收益，包含专精门槛。
          <div class="src">自动规划是贪心 + 单点交换精修，不是全局最优，但通常优于手点</div>`,
        trace
      };
    }

    /* 5) 仆从 */
    if (minionWord) {
      const info = cur.minion;
      const M = D.MECHANICS.minion;
      trace.push({ t: '读取仆从状态', b: info ? `${info.name} Lv${info.level} → ${info.eff}` : '未选择', k: 'MECHANICS.minion' });
      if (!info) return { html: '当前没有出战仆从。到仆从页选一只。', trace };
      return {
        html: `出战中：<b>${info.name}</b>，技能等级 ${info.level}${state.minionReins ? ` + ${M.reinsBonus}（缰绳）= ${info.eff}` : ''}。
          <div class="kv">
            <span>被动</span><span>${bonusText(D.MINIONS.find(m => m.id === info.id))}</span>
            <span>${M.gearStar} 星装备槽</span><span>${info.stars >= M.gearStar ? '已解锁' : '未解锁（缰绳不加星）'}</span>
            <span>协同被动</span><span>${info.synergy ? info.synergy.text : '未配置'}</span>
            <span>主动技能</span><span>${(info.ability || []).map(a => a.zh).join('、') || '无'}</span>
          </div>
          注意：<b>被动随技能等级成长</b>，缰绳的 +${M.reinsBonus} 级只作用于数值，<b>不解锁装备与协同槽</b>；仆从主动技能多数是给角色加增益，真源未展开伤害倍率，故不计入 DPS。
          <div class="src">只有召唤中的那只生效，换仆从要回城</div>`,
        trace
      };
    }

    /* 6) 具体传奇 */
    if (leg) {
      const on = state.legendaries.includes(leg.id);
      const wearKey = (() => {
        const sl = ((eqBuild().slots) || []).find(s => s && s.leg === leg.id);
        const def = sl && EQ_DEFS.find(d => d.key === sl.key);
        return def ? def.name : '';
      })();
      const same = state.legendaries.filter(id => { const x = D.LEGENDARIES.find(y => y.id === id); return x && x.slot === leg.slot && id !== leg.id; });
      const conf = { official: '数值可直接用', modeled: '需要覆盖率折算，不是实测', none: '该基底没有被动' }[leg.conf];
      trace.push({ t: '查询传奇', b: `${leg.name} · ${leg.slot} · ${leg.conf}`, k: 'data.js · LEGENDARIES' });
      return {
        html: `<b>${leg.name}</b>（${leg.slot}${leg.lvl > 1 ? ` · Lv${leg.lvl}` : ''}${leg.cls ? ' · ' + leg.cls.map(k => D.CLASSES[k].name).join('/') : ' · 通用'}）<br>${leg.text}
          <div class="kv">
            <span>数值口径</span><span>${conf}</span>
            <span>当前状态</span><span>${on ? '已穿在' + wearKey : '未穿'}</span>
            <span>同部位占用</span><span>${same.length ? same.map(x => (D.LEGENDARIES.find(y => y.id === x) || {}).name).join('、') : '无'}</span>
          </div>
          ${leg.conf === 'modeled' ? '这件需要假设覆盖率（击杀后、站定、喝药），实际收益取决于你的战斗节奏，别把这里的数字当实测。' : ''}
          它的数值和特效是同一件装备：要穿/脱，去「装备 → 换传奇」把那个部位换成它。
          <div class="src">同部位只能带 1 件，戒指 2 件</div>`,
        trace
      };
    }

    /* 7) 版本 */
    if (verWord) {
      const p = D.PATCHES.slice(0, 3);
      trace.push({ t: '版本数据', b: `${D.VERSION.game} · ${D.VERSION.gameDate}`, k: 'data.js · PATCHES' });
      return {
        html: `当前数据集 <b>${D.VERSION.game}</b>（${D.VERSION.gameDate}），技能按 10/10 级、等级 70、ilvl700 传奇基准。<br><br>
          ${p.map(x => `<b>${x.v}</b> <span class="dim">${x.d}</span><br>${x.items.join(' · ')}`).join('<br><br>')}
          <div class="src">版本更迭只改 data.js，再跑 build-kb.mjs 重建知识库</div>`,
        trace
      };
    }

    /* 8) 机制 */
    if (mechWord) {
      const hits = retrieve(raw, 2);
      hits.forEach(h => trace.push({ t: h.title, b: h.text.replace(/^#+\s*/gm, '').slice(0, 180) + '…', k: `knowledge · ${h.doc}` }));
      const extra = [];
      if (raw.includes('静电')) extra.push(`你现在静电 <b>${cur.electroStacks} 层</b>，这一项对闪电伤害贡献 ×${(1 + D.MECHANICS.status.electrostatic.perStack * cur.electroStacks / 100).toFixed(2)}，和易伤加算后整条"受伤"乘区是 ×${cur.zones ? (cur.zones.zones.find(x => x.id === 'taken') || {}).mult.toFixed(3) : '—'}。${cur.electroStacks ? '' : '（当前构筑没点静电充能，或者主技能不是闪电。）'}`);
      if (raw.includes('易伤')) extra.push(`当前易伤覆盖 <b>${state.enemy.vuln}%</b> → 目标受伤 ×${(1 + 0.3 * state.enemy.vuln / 100).toFixed(3)}；另有「对易伤目标 +${agg.vs.vulnerable}%」在条件伤乘区。`);
      if (raw.includes('全伤')) extra.push(`全伤当前 <b>${agg.all.toFixed(1)}%</b>，与元素伤 <b>${(agg[state.element] || 0).toFixed(0)}%</b> 加算，合计 ×${(1 + ((agg[state.element] || 0) + agg.all) / 100).toFixed(2)}。`);
      if (qq.includes('脆裂') || qq.includes('霜裂')) {
        const bs = state.brittleStacks || 0;
        const amp = (1 + 0.05 * bs).toFixed(2);
        extra.push(`脆裂当前 <b>${bs} 层</b>、归属 <b>暴击区（只放大暴击部分）</b> → 暴击部分放大 ×${amp}。归属已按 1.0.4 真源收口（+5%/层来自传奇戒指 LegendaryRing8CritDamage 的 ConditionalCritDamage，进暴伤池 1+cc×(cd+0.05×层数)，对账 B01），不再提供切换；层数在伤害计算页「目标状态·脆裂」改。`);
      }
      if (raw.includes('乘区')) extra.push(`当前主技能有 ${cur.zones ? cur.zones.zones.length : 0} 个乘区，最大的一项是 <b>${cur.zones ? cur.zones.zones.slice(1).sort((a, b) => b.mult - a.mult)[0].name : '—'}</b>。`);
      const body = hits.map(h => `<b>${h.title}</b><br>${h.text.replace(/^#+.*\n/, '').replace(/\n{2,}/g, '<br>').slice(0, 520)}`).join('<hr style="border:0;border-top:1px solid #241d14;margin:10px 0">');
      return { html: (extra.length ? extra.join(' ') + '<br><br>' : '') + (body || '没找到对应片段，试试问"静电怎么算"、"易伤和全伤的区别"。'), trace };
    }

    /* 兜底 */
    const hits = retrieve(raw, 2);
    hits.forEach(h => trace.push({ t: h.title, b: h.text.slice(0, 160) + '…', k: `knowledge · ${h.doc}` }));
    return {
      html: `这个问题我还没把握直接算。可以换个问法，比如：<br>
        · <code>烈焰斩单跳多少</code><br>
        · <code>武器词条怎么选</code><br>
        · <code>静电怎么算</code><br>
        · <code>奥术之刃护胫值不值</code><br>
        · <code>现在秒伤多少</code><br>
        也可以直接说职业 + 目标 + 想解决的问题。`,
      trace
    };
  }

  function pushMsg(role, html) {
    const log = $('#agLog');
    const d = el('div', 'msg ' + role, html);
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
  }

  async function askAgent(text) {
    const q = (text || '').trim();
    if (!q) return;
    pushMsg('me', q.replace(/</g, '&lt;'));
    $('#agInput').value = '';
    await loadKB();
    let out;
    try { out = answer(q); }
    catch (e) { console.warn('[问答] 计算失败', e); out = { html: '计算时出错：' + e.message, trace: [] }; }
    pushMsg('bot', out.html);
    if (out.trace && out.trace.length) {
      $('#agTrace').innerHTML = out.trace.map(t => `<div class="trace"><div class="th">${t.t}</div><div class="tb">${t.b}</div><div class="tk">${t.k}</div></div>`).join('');
    }
    if (!KB) $('#agHint').textContent = '未加载知识库（file:// 下 fetch 受限）· 数值仍可算';
  }

  function renderAgent() {
    const panel = $('#agQuick');
    if (!panel) return;
    const cls = D.CLASSES[state.classKey] || { strongs: [] };
    const qs = ['现在秒伤多少', '主攻技能单跳多少', '武器词条怎么选', '静电怎么算', '奥术之刃护胫值不值', '天赋怎么点'];
    panel.innerHTML = '';
    qs.forEach(q => {
      const b = el('button', '', q);
      b.onclick = () => askAgent(q.replace('主攻技能', (cls.strongs[0] || {}).name || '烈焰斩'));
      panel.appendChild(b);
    });
    const log = $('#agLog');
    if (log && !log.dataset.init) {
      log.dataset.init = '1';
      pushMsg('bot', `我是这个实验室的顾问。数据版本 <b>${D.VERSION.game}</b>，当前构筑：${cls.name || '—'} · ${(state.gear && state.gear.name) || '—'} · ${state.enemy.name}。<br>
        我会直接调引擎算，不是背答案。问技能、词条、天赋、传奇、仆从、机制都行。`);
      loadKB().then(k => {
        txt('#phKb', k ? '已加载' : '未加载');
        if (!k && $('#agHint')) $('#agHint').textContent = '未加载知识库（用本地服务器打开可启用）· 数值仍可算';
      });
    }
  }

  /* ------------------------------------------------------------ model */
  function renderModel() {
    const pl = $('#patchList');
    if (pl) pl.innerHTML = (D.PATCHES || []).map(p => `<div style="margin-bottom:8px"><b class="gold">${p.v}</b> <span class="dim">${p.d}</span><div class="dim" style="font-size:var(--fs-caption);line-height:1.6">${p.items.join(' · ')}</div></div>`).join('');
    const dn = $('#dataNote');
    if (dn) dn.innerHTML = `当前数据集：<b>${D.VERSION.game}</b>（${D.VERSION.gameDate}），技能按 <b>10/10</b> 级、角色 70 级、物品等级 700 传奇基准。${D.VERSION.note}。<br>社区推算值（火元素命中数、法球命中次数、引导类 tick 数）已在技能说明中标注。`;
    txt('#phVer', D.VERSION.game);
    txt('#phDate', D.VERSION.dataDate);
  }

  /* ------------------------------------------------------------ saves */
  function tsLabel(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    const pad = n => String(n).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function gearTierLabel(snap) {
    const b = (snap && snap.gearBuild) || state.gearBuild;
    if (!b || !Array.isArray(b.slots) || !b.slots.length) return '旧版面板';
    const m = RARITY_MODEL[b.rarity] || {};
    return (m.name || '传奇') + (b.ilvl ? ' ' + b.ilvl : '');
  }
  function autoName() {
    const c = D.CLASSES[state.classKey] || {};
    const eq = equippedSetSummary();
    return [c.name, eq.length ? eq[0].name + ' ' + eq[0].count + '件' : '', gearTierLabel()].filter(Boolean).join(' · ').slice(0, 40);
  }

  /* 构筑指纹：比裸 DPS 更有意义的存档标记——脱离场景也稳定。
     格式：职业 · 套装N件 · 核心技能 · 天赋N点 · 装分档。
     裸 DPS 之所以会"存档显示≠载入后首页"，是因为它依赖保存那一刻的 duration /
     未决项裁决，而载入会用当前口径重算。指纹只描述构筑本身，不随场景漂移。 */
  function buildFingerprint(snap) {
    const s = snap || {};
    const c = D.CLASSES[s.classKey] || {};
    const all = [...(c.basics || []), ...(c.strongs || []), ...(c.specials || [])];
    const nm = id => { const a = all.find(x => x.id === id); return a ? a.name : null; };
    const byId = {}; (window.RuneData && window.RuneData.RUNES || []).forEach(r => { byId[r.id] = r; });
    const cnt = {};
    (s.runeSlots || []).forEach(sl => { const def = sl && byId[sl.id]; if (def && def.setId) cnt[def.setId] = (cnt[def.setId] || 0) + 1; });
    const topSet = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
    const setObj = topSet && (window.RuneData && window.RuneData.SETS || []).find(x => x.id === topSet);
    const sk = s.skills || {};
    const core = [nm(sk.basic), nm(sk.strong)].filter(Boolean).slice(0, 2).join('/') || '无技能';
    const tp = Object.values(s.talents || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    const preset = gearTierLabel(s);
    const bits = [c.name || s.classKey || '—'];
    if (setObj) bits.push(setObj.name + cnt[topSet] + '件');
    bits.push(core, tp + '点', preset);
    return bits.filter(Boolean).join(' · ').slice(0, 52);
  }

  /* ============================================================ 构筑方案
     每个板块独立保存多套预设，总方案 = 各板块各选一套的组合。 */
  const BUILDER_META = {
    skills:  { tab: 'skills',  icon: 'sword',   desc: '4 个技能槽（可留空）' },
    affix:   { tab: 'gear',    icon: 'shield',  desc: '12 件装备：数值 / 稀有度 / 传奇身份 / 卸下状态' },
    gems:    { tab: 'gear',    icon: 'gem',     desc: '宝石镶嵌（6 家族 × 孔位）' },
    minion:  { tab: 'minions', icon: 'paw',     desc: '出战仆从 / 协同被动 / 单槽仆从装备' },
    talents: { tab: 'talents', icon: 'tree',    desc: '天赋页（70 点分配）' },
    runes:   { tab: 'runes',   icon: 'rune',    desc: '符文六槽（含每枚等级与套装统计）' }
  };
  const BUILDER_ICONS = {
    sword: '<path d="M18 3l3 3-9 9-3-3zM9 12l-4 1 1-4z" stroke="currentColor" fill="none" stroke-width="1.5"/>',
    star: '<path d="M12 3l2.5 6h6l-5 4 2 6-5.5-4-5.5 4 2-6-5-4h6z" stroke="currentColor" fill="none" stroke-width="1.4"/>',
    shield: '<path d="M12 3l7 3v6c0 5-3 8-7 9-4-1-7-4-7-9V6z" stroke="currentColor" fill="none" stroke-width="1.4"/>',
    gem: '<path d="M12 3l6 6-6 12-6-12z" stroke="currentColor" fill="none" stroke-width="1.4"/>',
    paw: '<circle cx="8" cy="9" r="2"/><circle cx="16" cy="9" r="2"/><circle cx="12" cy="6" r="2"/><path d="M12 12c-3 0-5 2-5 4s2 3 5 3 5-1 5-3-2-4-5-4z" stroke="currentColor" fill="none" stroke-width="1.3"/>',
    tree: '<path d="M12 21V8M12 12L7 7M12 14l5-5M7 7l-2-3M7 7l2-3M17 9l-2-3M17 9l2-3" stroke="currentColor" fill="none" stroke-width="1.3"/>',
    rune: '<path d="M12 2l8 10-8 10L4 12z" stroke="currentColor" fill="none" stroke-width="1.4"/><path d="M9 12h6M12 9v6" stroke="currentColor" stroke-width="1.3"/>'
  };
  function captureBlock(kind) {
    switch (kind) {
      case 'skills': return { skills: JSON.parse(JSON.stringify(state.skills)) };
      case 'affix': return { gear: JSON.parse(JSON.stringify(state.gear)), preset: state._preset, gearBuild: state.gearBuild || null };
      case 'gems': return { gems: JSON.parse(JSON.stringify(state.gems || {})) };
      case 'minion': return {
        minionId: state.minionId, minionLevel: state.minionLevel, minionReins: state.minionReins,
        minionSynergy: state.minionSynergy ? JSON.parse(JSON.stringify(state.minionSynergy)) : null,
        minionGearBuild: state.minionGearBuild ? JSON.parse(JSON.stringify(state.minionGearBuild)) : null
      };
      case 'talents': return { talents: JSON.parse(JSON.stringify(state.talents)) };
      case 'runes': return { runeSlots: JSON.parse(JSON.stringify(state.runeSlots || [])) };
      default: return {};
    }
  }
  function applyBlock(kind, data) {
    if (!data) return;
    const set = (k, v) => { if (v !== undefined) state[k] = v; };
    switch (kind) {
      case 'skills': {
        // 跨职业套用技能预设时必须校验：不存在的技能会让引擎读到空技能
        const c = D.CLASSES[state.classKey] || {};
        const ok = id => !id || [...(c.basics || []), ...(c.strongs || []), ...(c.specials || [])].some(a => a.id === id);
        const src = data.skills || {};
        set('skills', {
          basic: ok(src.basic) ? src.basic : '', strong: ok(src.strong) ? src.strong : '',
          special1: ok(src.special1) ? src.special1 : '', special2: ok(src.special2) ? src.special2 : ''
        });
        break;
      }
      case 'affix':
        set('gear', data.gear); set('gearBuild', data.gearBuild);
        if (data.preset) state._preset = data.preset; break;
      case 'gems': set('gems', data.gems); break;
      case 'minion':
        ['minionId', 'minionLevel', 'minionReins', 'minionSynergy', 'minionGearBuild'].forEach(k => set(k, data[k])); break;
      case 'talents': set('talents', data.talents); break;
      case 'runes': set('runeSlots', data.runeSlots); break;
    }
  }
  function blockPreview(kind, data) {
    if (!data) return '';
    const nm = id => abName(id);
    switch (kind) {
      case 'skills': { const s = data.skills || {}; return [s.basic, s.strong, s.special1, s.special2].map(nm).filter(Boolean).join(' → ') || '全空'; }
      case 'affix': {
        const gb = data.gearBuild;
        if (!gb || !Array.isArray(gb.slots) || !gb.slots.length) return '旧版面板（无逐件装备）';
        const worn = gb.slots.filter(x => x && !x.none).length;
        const legs = gb.slots.filter(x => x && x.leg && !x.none).map(x => { const L = legById(x.leg); return L ? L.name : x.leg; });
        return `${worn}/12 件 · ${RARITY_MODEL[gb.rarity] ? RARITY_MODEL[gb.rarity].name : '传奇'} ${gb.ilvl}` + (legs.length ? ' · ' + legs.slice(0, 2).join(' / ') + (legs.length > 2 ? ' 等' + legs.length + ' 件' : '') : '');
      }
      case 'gems': { let n = 0; Object.values(data.gems || {}).forEach(a => { n += (a || []).length; }); return n + ' 颗宝石'; }
      case 'minion': { const m = D.MINIONS.find(x => x.id === data.minionId); return (m ? m.name : '无仆从') + (data.minionSynergy ? ' · 协同' : ''); }
      case 'talents': return Object.values(data.talents || {}).reduce((a, b) => a + (b || 0), 0) + ' 点天赋';
      case 'runes': { const n = (data.runeSlots || []).filter(Boolean).length; return n + ' / 6 符文槽'; }
      default: return '';
    }
  }
  function renderBuilder() {
    const grid = $('#builderGrid');
    if (!grid) return;
    const db = Store.readBlocks ? Store.readBlocks() : {};
    const bp = Store.getBlueprint ? Store.getBlueprint() : {};
    const kinds = Store.BLOCK_KINDS || Object.keys(BUILDER_META);
    grid.innerHTML = '';
    kinds.forEach(kind => {
      const meta = BUILDER_META[kind] || {};
      const list = (db[kind] || []);
      const chosenId = bp[kind];
      const chosen = list.find(x => x.id === chosenId);
      const card = el('div', 'bcard' + (chosen ? ' on' : ''));
      const ic = `<svg viewBox="0 0 24 24">${BUILDER_ICONS[meta.icon] || BUILDER_ICONS.rune}</svg>`;
      const chips = list.length
        ? list.map(x => `<button type="button" class="bchip${x.id === chosenId ? ' on' : ''}" data-bpick="${x.id}" title="点击切换">${legEsc(x.name)}</button>`).join('')
        : '<span class="dim" style="font-size:var(--fs-caption)">还没有保存过这个板块</span>';
      card.innerHTML = `
        <div class="bh"><span class="ic">${ic}</span><h4>${Store.BLOCK_LABEL[kind] || kind}</h4><span class="cnt">${list.length} 套</span></div>
        <div class="cur">${chosen ? blockPreview(kind, chosen.data) : (meta.desc || '')}</div>
        <div class="bchips">${chips}</div>
        <div class="bops">
          <button data-bact="save" data-kind="${kind}">保存当前</button>
          <button data-bact="edit" data-kind="${kind}">去编辑</button>
          <button data-bact="rename" data-kind="${kind}" class="del" title="重命名选中方案">✎</button>
          <button data-bact="del" data-kind="${kind}" class="del" title="删除选中方案">×</button>
        </div>`;
      card.onclick = e => {
        const pick = e.target.closest('[data-bpick]');
        if (pick) {
          bp[kind] = pick.dataset.bpick;
          Store.setBlueprint(bp);
          safeRun('构筑方案', renderBuilder);
          return;
        }
        const btn = e.target.closest('button[data-bact]');
        if (!btn) return;
        const act = btn.dataset.bact, k = btn.dataset.kind;
        if (act === 'edit') { goto(meta.tab || 'character'); return; }
        if (act === 'save') {
          const defName = (Store.BLOCK_LABEL[k] || k) + ' ' + (list.length + 1);
          const name = window.prompt('给这套「' + (Store.BLOCK_LABEL[k] || k) + '」起名', defName);
          if (!name || !name.trim()) return;
          const entry = Store.saveBlock(k, name.trim(), captureBlock(k));
          bp[k] = entry.id; Store.setBlueprint(bp);
          toast('已保存「' + name.trim() + '」'); safeRun('构筑方案', renderBuilder);
        } else if (act === 'rename') {
          const cur = list.find(x => x.id === bp[k]);
          if (!cur) { toast('请先选择一个方案', true); return; }
          const name = window.prompt('新名称', cur.name);
          if (name && name.trim()) { Store.renameBlock(k, cur.id, name.trim()); safeRun('构筑方案', renderBuilder); }
        } else if (act === 'del') {
          const cur = list.find(x => x.id === bp[k]);
          if (!cur) { toast('请先选择一个方案', true); return; }
          if (!window.confirm('删除方案「' + cur.name + '」？')) return;
          Store.removeBlock(k, cur.id); delete bp[k]; Store.setBlueprint(bp);
          safeRun('构筑方案', renderBuilder);
        }
      };
      grid.appendChild(card);
    });
    // 总方案摘要
    const chosen = kinds.filter(k => bp[k]);
    if ($('#bpCount')) $('#bpCount').textContent = chosen.length + ' / ' + kinds.length;
    if ($('#bpDps') && state._result) $('#bpDps').textContent = fmt(state._result.dps);
    const sum = $('#bpSummary');
    if (sum) {
      sum.innerHTML = chosen.length
        ? chosen.map(k => { const l = (db[k] || []).find(x => x.id === bp[k]); return (Store.BLOCK_LABEL[k] || k) + '：<b class="gold">' + (l ? l.name : '?') + '</b>'; }).join('<br>')
        : '尚未选择任何板块预设。';
    }
  }

  function bindBuilder() {
    const apply = $('#bpApply');
    if (apply) apply.onclick = () => {
      const db = Store.readBlocks ? Store.readBlocks() : {};
      const bp = Store.getBlueprint ? Store.getBlueprint() : {};
      const kinds = Store.BLOCK_KINDS || [];
      let n = 0;
      kinds.forEach(k => {
        const id = bp[k];
        if (!id) return;
        const entry = (db[k] || []).find(x => x.id === id);
        if (entry) { applyBlock(k, entry.data); n++; }
      });
      syncAllInputs(); safeRun('职业卡片', renderClassCards); safeRun('技能槽', renderSlots);
      safeRun('符文六槽', renderRuneSlots); safeRun('仆从', renderMinions);
      state._cache = {}; state._affixCache = null; state._gearKey = null;
      recomputeAll(); safeRun('构筑方案', renderBuilder);
      toast('已应用 ' + n + ' 个板块预设');
    };
    const saveFull = $('#bpSaveFull');
    if (saveFull) saveFull.onclick = () => {
      const name = ($('#bpName') && $('#bpName').value.trim()) || autoName() + '·组合';
      const entry = Store.save(snapshot(), { name, dps: state._result ? state._result.dps : 0 });
      toast(entry ? '已存为完整配置「' + name + '」' : '保存失败');
    };
    const clear = $('#bpClear');
    if (clear) clear.onclick = () => {
      if (!window.confirm('清空所有板块的预设选择？（不会删除已保存的预设）')) return;
      Store.setBlueprint({}); safeRun('构筑方案', renderBuilder); toast('已清空板块选择');
    };
  }

  function renderSaveList() {
    const box = $('#saveList');
    if (!box) return;
    const db = Store.readSaves();
    const cur = db.active;
    box.innerHTML = '';
    if (!db.list.length) {
      box.appendChild(el('div', 'empty', '还没有存档<br><span style="font-size:var(--fs-caption)">给上面的输入框起个名字，点「保存当前」</span>'));
      return;
    }
    db.list.forEach(item => {
      const c = D.CLASSES[item.cls] || {};
      const stale = item.game && D.VERSION && item.game !== D.VERSION.game;
      const d = el('div', 'saveitem' + (item.id === cur ? ' on' : ''));
      d.innerHTML = `
        <div class="t">
          <span class="nm">${item.name}</span>
          ${item.id === cur ? '<span class="badge">当前</span>' : ''}
          ${stale ? `<span class="badge warn">${item.game}</span>` : ''}
        </div>
        <div class="m">
          <span class="fp">${buildFingerprint(item.snap)}</span>
          <span>${tsLabel(item.ts)}</span>
        </div>
        <div class="ops">
          <button data-act="load">载入</button>
          <button data-act="rename">改名</button>
          <button data-act="export">导出</button>
          <button data-act="del" class="del">删除</button>
        </div>`;
      d.onclick = e => {
        const btn = e.target.closest('button[data-act]');
        const act = btn ? btn.dataset.act : 'load';
        e.stopPropagation();
        if (act === 'load') {
          applySnapshot(item.snap);
          Store.activate(item.id);
          setSaveState('named');
          const nm = $('#saveName'); if (nm) nm.value = item.name;
          safeRun('存档列表', renderSaveList);
          toast('已载入「' + item.name + '」');
        } else if (act === 'rename') {
          const name = window.prompt('新名称', item.name);
          if (name && name.trim()) {
            Store.rename(item.id, name.trim());
            safeRun('存档列表', renderSaveList);
            toast('已改名');
          }
        } else if (act === 'export') {
          Store.exportFile(item.name, item.snap, { dps: item.dps });
          toast('已导出 JSON');
        } else if (act === 'del') {
          if (!window.confirm('删除配置「' + item.name + '」？此操作不可撤销。')) return;
          Store.remove(item.id);
          safeRun('存档列表', renderSaveList);
          toast('已删除');
        }
      };
      box.appendChild(d);
    });
  }

  function openDrawer() {
    safeRun('存档列表', renderSaveList);
    const nm = $('#saveName');
    if (nm && !nm.value) nm.value = autoName();
    const hint = $('#saveHint');
    if (hint) {
      hint.innerHTML = Store.available
        ? '存档保存在本机浏览器；当前配置改动会自动记为草稿，刷新不丢。'
        : '<span class="red">当前浏览器禁用了本地存储，存档只在本次会话有效</span>，请用「导出 JSON」保存。';
    }
    $('#scrim').classList.add('on');
    $('#saveDrawer').classList.add('on');
  }
  function closeDrawer() {
    const sc = $('#scrim'), dr = $('#saveDrawer');
    if (sc) sc.classList.remove('on');
    if (dr) dr.classList.remove('on');
  }

  function bindSaves() {
    const btn = $('#btnSaves');
    if (btn) btn.onclick = openDrawer;
    const cl = $('#saveClose');
    if (cl) cl.onclick = closeDrawer;
    const sc = $('#scrim');
    if (sc) sc.onclick = closeDrawer;
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closeDrawer();
    });

    const newBtn = $('#saveNew');
    if (newBtn) newBtn.onclick = () => {
      const nm = $('#saveName');
      const name = (nm && nm.value.trim()) || autoName();
      const r = state._result;
      const entry = Store.save(snapshot(), {
        name: name,
        dps: r ? r.dps : 0,
        ttk: r && r.dps > 0 ? state.enemy.hp / r.dps : 0
      });
      setSaveState('named');
      if (nm) nm.value = name;
      safeRun('存档列表', renderSaveList);
      toast(entry ? '已保存「' + name + '」' : '保存失败：本地存储不可用');
    };

    const exp = $('#saveExport');
    if (exp) exp.onclick = () => {
      const nm = $('#saveName');
      Store.exportFile((nm && nm.value.trim()) || autoName(), snapshot(), {
        dps: state._result ? state._result.dps : 0
      });
      toast('已导出 JSON 文件');
    };

    const imp = $('#saveImport');
    const file = $('#saveFile');
    if (imp && file) {
      imp.onclick = () => file.click();
      file.onchange = () => {
        const f = file.files && file.files[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onerror = () => toast('读文件失败', true);
        reader.onload = () => {
          const res = Store.parseFile(String(reader.result || ''));
          if (!res.ok) { showError('导入失败', new Error(res.error)); toast(res.error, true); file.value = ''; return; }
          applySnapshot(res.snap);
          (res.warnings || []).forEach(w => toast(w, true));
          const nm = $('#saveName'); if (nm) nm.value = res.name;
          Store.save(res.snap, { name: res.name, dps: state._result ? state._result.dps : 0 });
          safeRun('存档列表', renderSaveList);
          toast('已导入「' + res.name + '」');
          file.value = '';
        };
        reader.readAsText(f);
      };
    }

    const share = $('#saveShare');
    if (share) share.onclick = () => copyShare();

    const errClose = $('#errbarClose');
    if (errClose) errClose.onclick = () => $('#errbar').classList.remove('on');
  }

  /* ------------------------------------------------------------ 易用性：引导 / 示例 / 快捷入口 */
  const PREF_ONBOARD = 'onboardDismissed.v1';

  /** 载入某职业的推荐构筑（职业/技能/天赋/套装/传奇/装备全配好），口径裁决不动 */
  function loadDemo(cls) {
    if (!D.CLASSES[cls]) { toast('该职业示例暂不可用', true); return; }
    applyClass(cls);
    state._preset = 'mid';
    state.singleStacks = null;
    state.enemy.baseHp = 2400000;
    state.enemy.hp = Math.round(state.enemy.baseHp * state.diff);
    safeRun('示例场景', () => applyEncounter('boss', true));
    safeRun('职业卡片', renderClassCards);
    goto('overview');
    toast('已载入' + (D.CLASSES[cls].name || '示例') + '推荐构筑 · 12 件传奇');
  }

  function resetBuild() {
    if (!window.confirm('重置当前构筑为默认推荐配置？\n证据台账里的登记会保留，当前配置草稿会被覆盖。')) return;
    applyClass('warrior');
    state._preset = 'mid';
    state.singleStacks = null;
    state.enemy.baseHp = 2400000;
    state.enemy.hp = Math.round(state.enemy.baseHp * state.diff);
    safeRun('默认场景', () => applyEncounter('boss', true));
    safeRun('职业卡片', renderClassCards);
    setSaveState('dirty');
    goto('overview');
    toast('已重置为默认推荐构筑');
  }

  async function copyShare() {
    let url;
    try { url = location.href.split('#')[0] + '#b=' + Store.toHash(snapshot()); }
    catch (e) { showError('生成分享码失败', e); return; }
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(url); ok = true; }
    } catch (e) { console.warn('[分享码] clipboard API 不可用，改用 execCommand', e); ok = false; }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = url; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        ok = document.execCommand('copy'); ta.remove();
      } catch (e) { console.warn('[分享码] execCommand 复制失败，改为手动复制', e); ok = false; }
    }
    if (ok) toast('分享码已复制（' + url.length + ' 字符）');
    else window.prompt('复制这个分享码链接', url);
  }

  /** 给数字输入补一行范围提示，减少盲填 */
  function addRangeHints() {
    $$('input[type=number]').forEach(inp => {
      if (inp.dataset.rangeHint) return;
      const lo = inp.getAttribute('min'), hi = inp.getAttribute('max');
      if (lo == null && hi == null) return;
      const label = (lo != null && hi != null) ? `范围 ${lo}–${hi}` : (lo != null ? `最小 ${lo}` : `最大 ${hi}`);
      const hint = el('span', 'rangehint', label);
      const host = inp.closest('.val') || inp.closest('.fitem') || inp.parentElement;
      if (host) { host.appendChild(hint); inp.dataset.rangeHint = '1'; }
    });
  }

  function bindUsability() {
    const bar = $('#onboard');
    let dismissed = false;
    try { dismissed = Store.getPref(PREF_ONBOARD, false) === true; } catch (e) { console.warn('[引导] 读取关闭状态失败', e); }
    if (bar) {
      if (dismissed) bar.hidden = true;
      const close = $('#obClose');
      if (close) close.onclick = () => {
        bar.hidden = true;
        try { Store.setPref(PREF_ONBOARD, true); } catch (e) { console.warn('[引导] 保存关闭状态失败', e); }
        toast('引导已关闭，需要时可从顶部「上手引导」重新打开');
      };
      // 常驻示例入口：引导关闭后仍能从状态栏重新打开（兑现关闭提示的承诺）
      const demoBtn = $('#btnDemo');
      if (demoBtn) demoBtn.onclick = () => {
        if (bar) { bar.hidden = false; bar.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
      };
      const dw = $('#obDemoWarrior'), dm = $('#obDemoMage');
      if (dw) dw.onclick = () => withBusy(dw, '载入中', () => loadDemo('warrior'));
      if (dm) dm.onclick = () => withBusy(dm, '载入中', () => loadDemo('sorcerer'));
    }

    const pop = $('#scopePop'), help = $('#scopeHelp'), px = $('#scopePopX');
    if (help && pop) {
      help.onclick = e => { e.stopPropagation(); pop.classList.toggle('on'); };
      if (px) px.onclick = e => { e.stopPropagation(); pop.classList.remove('on'); };
      document.addEventListener('click', e => {
        if (pop.classList.contains('on') && !e.target.closest('.scope-wrap')) pop.classList.remove('on');
      });
      document.addEventListener('keydown', e => { if (e.key === 'Escape') pop.classList.remove('on'); });
    }

    const rs = $('#btnReset'); if (rs) rs.onclick = () => withBusy(rs, '重置中', resetBuild);
  }

  /* ------------------------------------------------------------ init */
  function init() {
    // 全局兜底：任何未捕获错误都不该把页面变成白屏
    window.addEventListener('error', e => showError('脚本错误', (e && (e.error || e.message)) || '未知'));
    window.addEventListener('unhandledrejection', e => showError('异步错误', (e && e.reason) || '未知'));
    safeRun('宝石求解按钮', bindGemSolve);

    // 存储健康自检：不可用 / 损坏时明确提示，不静默失败
    safeRun('存储自检', () => {
      const diag = (Store.diagnose && Store.diagnose()) || { available: Store.available };
      if (!diag.available) toast('本地存储不可用：配置仅本次会话有效，请用「导出 JSON」保存', true);
      if (diag.draftCorrupt) toast('自动保存的数据已损坏，已按默认配置继续', true);
      if (diag.savesCorrupt) toast('存档数据已损坏，请点右上角「配置」检查', true);
    });

    // 1) 默认流派（战士 / 中配 / 推荐天赋）
    try {
      applyClass('warrior');
      state._preset = 'mid';
      state.enemy.baseHp = 2400000;
      state.enemy.hp = Math.round(state.enemy.baseHp * state.diff);
    } catch (e) { showError('初始化默认值', e); }

    // 2) 绑定交互（绑定早于恢复，恢复后控件自然同步）
    safeRun('技能页', bindSkillsPage);
    safeRun('角色面板', bindCharacter);
    safeRun('折叠记忆', bindFolds);
    safeRun('角色子标签', bindCharTabs);
    safeRun('装备页事件', bindGearPage);
    safeRun('符文工具', bindRuneTools);
    safeRun('天赋', bindTalents);
    safeRun('最优解', bindSolver);
    safeRun('仆从', bindMinions);
    safeRun('构筑方案', bindBuilder);
    safeRun('伤害计算', bindDamage);
    safeRun('证据台账', bindLedger);
    safeRun('装备取舍', bindCompare);
    safeRun('装备数值面板', bindAffixLab);
    safeRun('问答', bindAgent);
    safeRun('存档', bindSaves);
    safeRun('易用性', bindUsability);
    safeRun('范围提示', addRangeHints);
    document.addEventListener('click', e => { const j = e.target.closest('[data-lg]'); if (j) jumpLedger(j.dataset.lg); });

    // 3) 恢复：URL 分享 > 本地草稿 > 默认
    let restored = null, from = '';
    try {
      if (location.hash.indexOf('#b=') === 0) {
        restored = Store.fromHash(location.hash.slice(3));
        if (restored) from = '分享链接';
      }
      if (!restored) {
        const dr = Store.readDraft();
        if (dr && dr.snap) { restored = dr.snap; from = '上次编辑'; }
      }
    } catch (e) { console.warn('恢复配置失败', e); toast('恢复上次配置失败，已载入默认配置', true); }

    if (restored) {
      applySnapshot(restored);
      setSaveState('saved');
      if (from) toast('已载入' + from + '的配置');
    } else {
      safeRun('默认场景', () => applyEncounter('boss', true));
      safeRun('职业卡片', renderClassCards);
      setSaveState('dirty');
    }

    // 证据台账：只恢复「登记结论」，不恢复任何数值（v1 的裁决已按真源收口）
    try {
      const pd = Store.loadPending();
      NOTES = (pd && pd.notes) || {};
      const legacy = (pd && pd.legacy) || [];
      const retired = ['cdrCap', 'sweepPct', 'stormPct', 'brittleZone'].filter(k => legacy.indexOf(k) >= 0);
      if (retired.length) toast('4 项旧裁决已按真源收口（CDR 80% · 横扫 97% · 风暴 217% · 脆裂进暴伤池），不再接受改值');
    } catch (e) { console.warn('恢复证据台账登记失败', e); }
    updateScopeBadge();

    safeRun('仆从列表', renderMinions);
    safeRun('数据页', renderModel);

    const hv = $('#hdVer'); if (hv) hv.textContent = D.VERSION.game;
    const hd = $('#hdDate'); if (hd) hd.textContent = D.VERSION.dataDate;
    const pv = $('#phVer'); if (pv) pv.textContent = D.VERSION.game;
    const pd = $('#phDate'); if (pd) pd.textContent = D.VERSION.dataDate;

    window.__lab = {
      state, cfg, engine: E, setZoneMode, openLedger, ledger: ledgerItems, notes: () => NOTES,
      // 对外 API 必须自洽：applyClass 只重置状态，内部 UI 调用点随后各自重算；
      // 外部脚本直接调 __lab.applyClass 若不重算，__lab.state._result 会停留在旧职业的 DPS。
      recompute: () => recomputeAll(),
      templateCfg: t => templateCfg(t || activeTemplate()),
      solveSig: (t, tier) => Store.solveKey(templateCfg(t || activeTemplate()), tier || svTier),
      applyClass: k => { applyClass(k); recomputeAll(); },
      snapshot: () => snapshot(),
      load: s => applySnapshot(s),
      combo: () => _comboResult,
      save: (name) => Store.save(snapshot(), { name: name || autoName(), dps: state._result ? state._result.dps : 0 })
    };

    // 窄屏导航横滑提示：还有未显示的页签时显示右缘箭头，滚到底自动隐藏
    const navEl = $('#nav'), navHint = $('#navScrollHint');
    function updateNavHint() {
      if (!navEl || !navHint) return;
      const more = navEl.scrollWidth - navEl.clientWidth - navEl.scrollLeft > 6;
      navHint.classList.toggle('off', !more);
    }
    if (navEl) {
      navEl.addEventListener('scroll', updateNavHint, { passive: true });
      updateNavHint();
    }

    let rz = null;
    window.addEventListener('resize', () => {
      clearTimeout(rz);
      rz = setTimeout(() => {
        updateNavHint();
        if (!state._result) return;
        safeRun('秒伤曲线', () => drawDpsChart(state._result));
        if (onPage('rotation')) safeRun('技能轴图表', () => { drawCastTimeline(state._result); drawMana(state._result); });
      }, 160);
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
