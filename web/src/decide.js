/* Deskrawl Lab Web 2.0 · decide.js
 * 决策层共享模块（web-decide）：约束清单、可行性检查、场景一致性、周期口径边际、全量口径贪心与预算。
 * 只经 model/engine 取数；不实现伤害公式，不直接改其它模块的 DOM。
 */
(function () {
  'use strict';
  var DL = window.DL, D = window.DESKRAWL_DATA, E = window.Engine, M = DL && DL.model;
  if (!DL || !D || !E || !M) throw new Error('decide.js 需要 core/model/engine 先加载');
  var esc = DL.esc, clone = DL.clone, toast = DL.toast;

  function A() { return DL.App; }
  function nowMs() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }
  function num(v, d) { var n = Number(v); return Number.isFinite(n) ? n : d; }

  var SYS_KEYS = ['skills', 'affix', 'gems', 'minion', 'talents', 'runes'];
  var SYS_LABEL = { skills: '技能配置', affix: '装备与词条', gems: '宝石镶嵌', minion: '仆从配置', talents: '天赋页', runes: '符文页' };
  var RARITY_EQ = (D.RARITY && D.RARITY.equipment) || {};
  var RARITY_CN = {};
  Object.keys(RARITY_EQ.tiers || {}).forEach(function (k) { RARITY_CN[k] = RARITY_EQ.tiers[k].name || k; });
  var SLOT_NAME = {};
  M.EQ_DEFS.forEach(function (d) { SLOT_NAME[d.key] = d.name; });

  /* =====================================================================
   * 1. 约束清单（持久化 + 订阅）
   * ===================================================================== */
  var KEY = 'deskrawl.constraints.v1';
  var ST = { items: [], seq: 1, listeners: [], lastCheck: null, dragPayload: '' };
  var KINDS = { talent: 1, legend: 1, item: 1, affix: 1, rune: 1, minion: 1, skill: 1, gem: 1, system: 1 };

  function loadStore() {
    try {
      var raw = DL.store.get(KEY, null);
      if (raw && Array.isArray(raw.items)) {
        ST.items = raw.items.filter(function (it) { return it && KINDS[it.kind]; });
        ST.seq = Math.max(num(raw.seq, 1), ST.items.length + 1);
        ST.items.forEach(function (it) { if (!it.id) it.id = 'con' + (ST.seq++); });
      }
    } catch (e) { /* 存量损坏则按空清单 */ }
  }
  function persist() { try { DL.store.set(KEY, { items: ST.items, seq: ST.seq }); } catch (e) { /* ignore */ } }

  function itemKey(p) {
    return [p.kind, p.key == null ? '' : p.key, p.skillId || '', p.idx == null ? '' : p.idx, p.affKind || '', p.stat == null ? '' : p.stat, p.fam || '', p.slot == null ? '' : p.slot].join('|');
  }

  function normLabel(p) {
    if (p.label) return String(p.label);
    if (p.kind === 'legend') { var lg = M.legendaryById(p.key); return '锁定被动「' + (lg ? lg.name : p.key) + '」'; }
    if (p.kind === 'item') return '铆定装备「' + (SLOT_NAME[p.key] || p.key) + '」';
    if (p.kind === 'affix') return '铆定词条「' + (p.statName || p.stat) + '」@' + (SLOT_NAME[p.key] || p.key);
    if (p.kind === 'talent') { var idx = M.talentIndex && p.cls ? M.talentIndex(p.cls) : null; var d = idx && idx[p.key]; return '铆定天赋「' + (d ? d.tal.name : p.key) + '」'; }
    if (p.kind === 'skill') return '铆定技能「' + (p.slotLabel || p.slot || '') + ' = ' + (p.skillName || p.skillId) + '」';
    if (p.kind === 'rune') return '铆定符文 #' + ((num(p.idx, 0)) + 1) + '「' + (p.runeName || p.id || '') + '」';
    if (p.kind === 'minion') { var mn = M.minionById ? M.minionById(p.key) : null; return '铆定仆从「' + (mn ? mn.name : p.key) + '」'; }
    if (p.kind === 'gem') return '铆定宝石「' + (p.famName || p.fam) + ' Lv' + (p.lv == null ? '?' : p.lv) + '」@' + (SLOT_NAME[p.key] || p.key);
    if (p.kind === 'system') return '锁定系统「' + (SYS_LABEL[p.key] || p.key) + '」';
    return String(p.label || p.key || p.kind);
  }

  function normalize(p) {
    if (!p || !KINDS[p.kind]) return null;
    var out = {};
    Object.keys(p).forEach(function (k) { if (p[k] !== undefined && p[k] !== null) out[k] = p[k]; });
    if (out.kind === 'talent' && !out.cls && A() && A().state) out.cls = A().state.cls;
    out.label = normLabel(out);
    return out;
  }

  function emit() {
    ST.listeners.slice().forEach(function (fn) { try { fn(); } catch (e) { /* 监听器异常不影响清单 */ } });
  }
  function add(p) {
    p = normalize(p);
    if (!p) return null;
    var k = itemKey(p), hit = null;
    ST.items.forEach(function (it) { if (itemKey(it) === k) hit = it; });
    if (hit) { hit.label = p.label; hit.ts = Date.now(); persist(); emit(); return hit; }
    p.id = 'con' + (ST.seq++); p.ts = Date.now();
    ST.items.push(p); persist(); emit();
    return p;
  }
  function remove(id) {
    var n = ST.items.length;
    ST.items = ST.items.filter(function (it) { return it.id !== id; });
    if (ST.items.length !== n) { persist(); emit(); return true; }
    return false;
  }
  function removeByKey(kind, key) {
    var n = ST.items.length;
    ST.items = ST.items.filter(function (it) { return !(it.kind === kind && it.key === key); });
    if (ST.items.length !== n) { persist(); emit(); return true; }
    return false;
  }
  function clear() { ST.items = []; ST.lastCheck = null; persist(); emit(); }
  function has(kind, key) { return ST.items.some(function (it) { return it.kind === kind && it.key === key; }); }
  function isSystemLocked(sys) { return ST.items.some(function (it) { return it.kind === 'system' && it.key === sys; }); }
  function setSystemLock(sys, on) {
    if (on) add({ kind: 'system', key: sys, label: '锁定系统「' + (SYS_LABEL[sys] || sys) + '」' });
    else removeByKey('system', sys);
  }
  function encode(p) { try { return encodeURIComponent(JSON.stringify(p)); } catch (e) { return ''; } }
  function decode(s) { try { return JSON.parse(decodeURIComponent(String(s || ''))); } catch (e) { return null; } }
  function pinBtn(p, text) {
    var np = normalize(p); if (!np) return '';
    var locked = ST.items.some(function (it) { return itemKey(it) === itemKey(np); });
    var attrs = locked ? '' : ' data-action="con-pin" data-pin="' + encode(np) + '"';
    return '<button type="button" class="con-pinbtn' + (locked ? ' is-on' : '') + '"' + attrs + (locked ? ' disabled' : '') + ' title="' + esc(np.label) + '">' + (locked ? '🔒 已铆定' : (text || '＋ 铆定')) + '</button>';
  }
  function pinAttr(p) { return ' data-action="con-pin" data-pin="' + encode(p) + '"'; }

  /* =====================================================================
   * 2. 可行性检查（互斥 / 容量 / 已知性；当前是否已满足另列）
   * ===================================================================== */
  function normLegendSlot(slot) { return String(slot || '').replace(/\s*[①②③]/g, ''); }

  function check(state, opts) {
    opts = opts || {};
    var items = ST.items.slice();
    var conflicts = [], notes = [], pins = [];
    if (!state) return { ok: false, conflicts: [{ msg: '当前方案状态为空，无法检查约束' }], notes: notes, pins: pins };
    function bad(msg, kind, id) { conflicts.push({ msg: msg, kind: kind || '', id: id || '' }); }
    var idx = M.talentIndex(state.cls);
    var hasGear = !!(state.gearBuild && Array.isArray(state.gearBuild.slots) && state.gearBuild.slots.length);

    /* --- 天赋：同排互斥 / 预算 --- */
    var byRow = {};
    items.forEach(function (it) {
      if (it.kind !== 'talent') return;
      var d = idx[it.key];
      if (!d) { bad('铆定的天赋「' + it.label + '」不属于当前职业天赋树', 'talent', it.id); return; }
      if (d.exclusive) (byRow[d.rowIndex] = byRow[d.rowIndex] || []).push({ it: it, d: d });
    });
    Object.keys(byRow).forEach(function (ri) {
      var arr = byRow[ri], ids = {}, names = [];
      arr.forEach(function (x) { if (!ids[x.it.key]) { ids[x.it.key] = 1; names.push('「' + x.it.label + '」'); } });
      if (names.length > 1) bad('同排互斥：专精行（' + arr[0].d.row.at + ' 点）不能同时铆定 ' + names.join(' 与 ') + '；请移除其一', 'talent-row');
    });
    var pinnedTalents = items.filter(function (it) { return it.kind === 'talent' && idx[it.key]; });
    var pinTalentPts = 0;
    pinnedTalents.forEach(function (it) { pinTalentPts += Math.max(1, num(it.rank, 1)); });
    if (pinTalentPts > M.TALENT_CAP) bad('天赋点数预算 ' + M.TALENT_CAP + ' 点不足以容纳已铆定的天赋（至少需要 ' + pinTalentPts + ' 点）', 'talent-budget');
    pinnedTalents.forEach(function (it) {
      var tal = idx[it.key].tal;
      if (talentUnwired(tal)) notes.push('铆定的天赋「' + tal.name + '」带 {def:1}，属未接线节点：引擎不消费，收益按 0 展示');
    });

    /* --- 技能：4 槽 / 2 特殊槽 --- */
    var skillBySlot = {};
    items.forEach(function (it) {
      if (it.kind !== 'skill') return;
      if (!it.skillId || !M.skillDef(state.cls, it.skillId)) { bad('铆定的技能「' + it.label + '」不属于当前职业技能池', 'skill', it.id); return; }
      if (['basic', 'strong', 'special1', 'special2'].indexOf(it.key) < 0) { bad('铆定的技能槽位「' + it.key + '」不存在', 'skill', it.id); return; }
      var arr = skillBySlot[it.key] = skillBySlot[it.key] || [];
      if (!arr.some(function (x) { return x.skillId === it.skillId; })) arr.push(it);
    });
    Object.keys(skillBySlot).forEach(function (slot) {
      if (skillBySlot[slot].length > 1) bad('技能槽「' + slot + '」被铆定为多个不同技能；一个槽只能放 1 个', 'skill-slot');
    });
    var specialPins = {};
    items.forEach(function (it) { if (it.kind === 'skill' && (it.key === 'special1' || it.key === 'special2')) specialPins[it.skillId] = 1; });
    if (Object.keys(specialPins).length > 2) bad('特殊技能槽只有 2 个（special1 / special2），已铆定 ' + Object.keys(specialPins).length + ' 个不同特殊技能', 'skill-special');
    items.forEach(function (it) {
      if (it.kind !== 'skill') return;
      if (it.skillId && (it.key === 'basic' || it.key === 'strong')) {
        var allowed = (D.CLASSES[state.cls][it.key === 'basic' ? 'basics' : 'strongs'] || []).some(function (s) { return s.id === it.skillId; });
        if (!allowed) bad('铆定的技能「' + it.label + '」不能放入 ' + it.key + ' 槽', 'skill-kind', it.id);
      }
    });

    /* --- 传奇 / 装备：槽位容量 --- */
    var legBySlot = {};
    items.forEach(function (it) {
      if (it.kind !== 'legend') return;
      var lg = M.legendaryById(it.key);
      if (!lg) { bad('铆定的传奇「' + it.label + '」不存在于真源表', 'legend', it.id); return; }
      var sl = normLegendSlot(lg.slot);
      if (sl === '仆从装备') { bad('「' + lg.name + '」属于仆从装备栏，不能直接铆定（请在仆从配置中装配）', 'legend-minion', it.id); return; }
      if (!M.EQ_DEFS.some(function (d) { return normLegendSlot(d.name) === sl; })) { bad('铆定的传奇「' + lg.name + '」槽位「' + lg.slot + '」不在 12 件装备槽中', 'legend-slot', it.id); return; }
      (legBySlot[sl] = legBySlot[sl] || []).push(it);
    });
    Object.keys(legBySlot).forEach(function (sl) {
      var cap = sl === '戒指' ? 2 : 1, arr = legBySlot[sl];
      if (arr.length > cap) bad('槽位「' + sl + '」只能装备 ' + cap + ' 件传奇，已铆定 ' + arr.length + ' 件（' + arr.map(function (x) { return '「' + x.label + '」'; }).join('、') + '）', 'legend-cap');
    });
    items.forEach(function (it) {
      if (it.kind !== 'item' && it.kind !== 'affix' && it.kind !== 'gem') return;
      if (!SLOT_NAME[it.key]) bad('铆定的装备槽「' + it.key + '」不存在', it.kind, it.id);
    });
    if (!hasGear && items.some(function (it) { return it.kind === 'item' || it.kind === 'affix' || it.kind === 'gem'; })) {
      bad('当前方案没有装备构筑（gearBuild）：无法满足装备/词条/宝石类铆定，请先生成整套装备', 'gear-missing');
    }

    /* --- 词条容量 / 宝石容量 --- */
    if (hasGear) {
      var affCount = {};
      items.forEach(function (it) {
        if (it.kind !== 'affix') return;
        var k = it.key + '|' + (it.affKind === 'secondary' ? 'secondary' : 'main');
        var seen = affCount[k] = affCount[k] || {};
        if (it.stat != null) seen[String(it.stat)] = 1;
      });
      Object.keys(affCount).forEach(function (k) {
        var parts = k.split('|'), key = parts[0], ak = parts[1], cnt = Object.keys(affCount[k]).length;
        var capItem = M.gearItem(state, key), capCaps = M.rarityCaps(capItem ? capItem.rarity : 'legendary');
        var cap = ak === 'secondary' ? capCaps.secondary : capCaps.main;
        if (cnt > cap) bad('装备槽「' + (SLOT_NAME[key] || key) + '」' + (ak === 'secondary' ? '副词条' : '主词条') + '上限 ' + cap + ' 条，已铆定 ' + cnt + ' 条', 'affix-cap');
      });
      var gemCount = {};
      items.forEach(function (it) {
        if (it.kind !== 'gem') return;
        gemCount[it.key] = (gemCount[it.key] || 0) + 1;
      });
      Object.keys(gemCount).forEach(function (key) {
        var d = null; M.EQ_DEFS.forEach(function (x) { if (x.key === key) d = x; });
        var worn = M.gearItem ? M.gearItem(state, key) : null;
        var cap = (worn && worn.sockets != null) ? worn.sockets : ((d && D.GEMS && D.GEMS.SLOT_CAP && D.GEMS.SLOT_CAP[d.slot]) || 0);
        if (!cap) bad('装备槽「' + (SLOT_NAME[key] || key) + '」不能镶嵌宝石，已铆定 ' + gemCount[key] + ' 颗', 'gem-cap');
        else if (gemCount[key] > cap) bad('装备槽「' + (SLOT_NAME[key] || key) + '」宝石上限 ' + cap + ' 颗，已铆定 ' + gemCount[key] + ' 颗', 'gem-cap');
      });
    }

    /* --- 符文：6 槽 / 等级 --- */
    var runeSeen = {}, runeIdxSeen = {};
    items.forEach(function (it) {
      if (it.kind !== 'rune') return;
      var r = M.runeById ? M.runeById(it.id) : null;
      if (!r) { bad('铆定的符文「' + it.label + '」不存在于真源表', 'rune', it.id); return; }
      if (num(it.idx, -1) < 0 || num(it.idx, -1) >= M.RUNE_SLOTS) { bad('铆定符文槽 #' + ((num(it.idx, 0)) + 1) + ' 超出范围（共 ' + M.RUNE_SLOTS + ' 槽）', 'rune', it.id); return; }
      if (num(it.level, 1) > M.RUNE_MAX_LEVEL) bad('铆定符文「' + r.name + '」等级 ' + it.level + ' 超过上限 ' + M.RUNE_MAX_LEVEL, 'rune-level', it.id);
      if (runeSeen[it.id]) bad('符文「' + r.name + '」被铆定到多个槽位（同一符文只能装 1 次）', 'rune-dup', it.id);
      runeSeen[it.id] = 1;
      if (runeIdxSeen[it.idx]) bad('符文槽 #' + (num(it.idx, 0) + 1) + ' 被铆定为多个不同符文', 'rune-slot', it.id);
      runeIdxSeen[it.idx] = 1;
    });

    /* --- 仆从：最多 1 个 --- */
    var minionPins = items.filter(function (it) { return it.kind === 'minion'; });
    minionPins.forEach(function (it) { if (it.key && !M.minionById(it.key)) bad('铆定的仆从「' + it.label + '」不存在', 'minion', it.id); });
    var distinctMinions = {}; minionPins.forEach(function (it) { if (it.key) distinctMinions[it.key] = 1; });
    if (Object.keys(distinctMinions).length > 1) bad('同时只能携带 1 个仆从，已铆定 ' + Object.keys(distinctMinions).length + ' 个', 'minion-cap');

    /* --- 逐条：当前状态是否已满足 --- */
    items.forEach(function (it) {
      pins.push({ id: it.id, kind: it.kind, key: it.key, label: it.label, ok: satisfied(state, it, idx) });
    });
    var pending = pins.filter(function (p) { return !p.ok; }).length;
    if (items.length) notes.push('当前方案已满足 ' + (pins.length - pending) + '/' + pins.length + ' 条铆定' + (pending ? '；待落地 ' + pending + ' 条（求解/应用时强制落地，检查只看互斥与容量）' : ''));
    return { ok: conflicts.length === 0, conflicts: conflicts, notes: notes, pins: pins, pending: pending, total: items.length };
  }

  function satisfied(state, it, idx) {
    try {
      idx = idx || M.talentIndex(state.cls);
      if (it.kind === 'talent') {
        if (!idx[it.key]) return false;
        var rank = Math.max(0, Math.floor(num(state.talents && state.talents[it.key], 0)));
        return rank >= Math.max(1, Math.floor(num(it.rank, 1)));
      }
      if (it.kind === 'legend') return (state.legendaries || []).indexOf(it.key) >= 0;
      if (it.kind === 'item') { var gi = state.gearBuild && M.gearItem(state, it.key); return !!(gi && !gi.none); }
      if (it.kind === 'affix') {
        var item = state.gearBuild && M.gearItem(state, it.key); if (!item) return false;
        var arr = it.affKind === 'secondary' ? (item.secondary || []) : (item.main || []);
        return arr.some(function (x) { return String(x) === String(it.stat); });
      }
      if (it.kind === 'skill') return !!(state.skills && state.skills[it.key] === it.skillId);
      if (it.kind === 'rune') {
        var rs = state.runeSlots && state.runeSlots[it.idx];
        return !!(rs && rs.id === it.id && num(rs.level, 1) >= num(it.level, 1));
      }
      if (it.kind === 'minion') return state.minionId === it.key;
      if (it.kind === 'gem') {
        var def = null; M.EQ_DEFS.forEach(function (x) { if (x.key === it.key) def = x; });
        if (!def) return false;
        var gs = (state.gems || {})[it.key] || (state.gems || {})[String(def.slot)] || [];
        return gs.some(function (g) { return g && g.fam === it.fam && num(g.lv, 0) >= num(it.lv, 0); });
      }
      if (it.kind === 'system') return true;
    } catch (e) { return false; }
    return false;
  }

  /* 把约束清单里的非 system 铆定项落到实处：返回 { state, pins, systemLocked, unsatisfied }。
   * 求解/贪心启动前调用：铆定项落地到起点的深拷贝；含铆定项的系统由调用方自动锁定为不参与搜索。 */
  function pinSystemOf(kind) {
    return { talent: 'talents', legend: 'affix', item: 'affix', affix: 'affix', gem: 'gems', rune: 'runes', minion: 'minion', skill: 'skills' }[kind] || '';
  }
  function sealState(state, pins) {
    var st = clone(state);
    pins = (pins || []).filter(function (p) { return p && p.kind !== 'system'; });
    var idx = M.talentIndex(st.cls);
    var pt = {};
    pins.forEach(function (p) { if (p.kind === 'talent') pt[p.key] = Math.max(pt[p.key] || 0, Math.max(1, Math.floor(num(p.rank, 1)))); });
    if (Object.keys(pt).length) {
      st.talents = clone(st.talents || {});
      Object.keys(pt).forEach(function (id) {
        var d = idx[id]; if (!d || !d.exclusive) return;
        (M.talentRows(st.cls) || []).forEach(function (row) {
          if (row.at !== d.row.at) return;
          row.items.forEach(function (it) { if (it.id !== id) st.talents[it.id] = 0; });
        });
      });
      Object.keys(pt).forEach(function (id) {
        var d = idx[id]; if (!d) return;
        st.talents[id] = Math.min(d.tal.max, Math.max(st.talents[id] || 0, pt[id]));
      });
      var pts = M.talentPoints(st);
      if (pts > M.TALENT_CAP) {
        var others = Object.keys(st.talents).filter(function (id) { return !pt[id] && st.talents[id] > 0; });
        others.sort(function (a, b) { return (idx[b] ? idx[b].row.at : 0) - (idx[a] ? idx[a].row.at : 0); });
        for (var i = 0; i < others.length && pts > M.TALENT_CAP; i++) {
          var take = Math.min(st.talents[others[i]], pts - M.TALENT_CAP);
          st.talents[others[i]] -= take; pts -= take;
        }
      }
    }
    var locked = {};
    pins.forEach(function (p) {
      var sys = pinSystemOf(p.kind);
      if (sys) locked[sys] = 1;
      try {
        if (p.kind === 'skill') {
          if (['basic', 'strong', 'special1', 'special2'].indexOf(p.key) >= 0 && p.skillId) {
            st.skills = clone(st.skills || {}); st.skills[p.key] = p.skillId;
          }
        } else if (p.kind === 'legend') {
          var L = M.legendaryById(p.key);
          if (L && st.gearBuild) {
            var want = normLegendSlot(L.slot), def = null;
            M.EQ_DEFS.forEach(function (d) { if (normLegendSlot(d.name) === want) def = d; });
            if (def) { var before = clone(st.gearBuild); if (!M.setGearLeg(st, def.key, p.key)) st.gearBuild = before; }
          } else if (L) {
            st.legendaries = clone(st.legendaries || []);
            if (st.legendaries.indexOf(p.key) < 0) st.legendaries.push(p.key);
          }
        } else if (p.kind === 'item') {
          if (st.gearBuild) M.setGearNone(st, p.key, false);
        } else if (p.kind === 'affix') {
          if (st.gearBuild) {
            var it = M.gearItem(st, p.key), ak = p.affKind === 'secondary' ? 'secondary' : 'main';
            if (it && String((it[ak === 'secondary' ? 'secondary' : 'main'] || []).indexOf(String(p.stat))) < 0) {
              if (!M.addAffix(st, p.key, ak, p.stat)) {
                var arr = it[ak === 'secondary' ? 'secondary' : 'main'] || [];
                if (arr.length) M.setAffix(st, p.key, ak, arr.length - 1, p.stat);
              }
            }
          }
        } else if (p.kind === 'rune') {
          if (p.id && num(p.idx, -1) >= 0) {
            st.runeSlots = Array.isArray(st.runeSlots) ? clone(st.runeSlots) : [];
            while (st.runeSlots.length < M.RUNE_SLOTS) st.runeSlots.push(null);
            st.runeSlots = st.runeSlots.map(function (x) { return (x && x.id === p.id) ? null : x; });
            st.runeSlots[num(p.idx, 0)] = { id: p.id, level: Math.max(1, Math.min(M.RUNE_MAX_LEVEL, Math.round(num(p.level, M.RUNE_MAX_LEVEL)))) };
          }
        } else if (p.kind === 'minion') {
          if (p.key) st.minionId = p.key;
        } else if (p.kind === 'gem') {
          if (st.gearBuild) {
            var gd = null; M.EQ_DEFS.forEach(function (d) { if (d.key === p.key) gd = d; });
            var sk = p.key || (gd ? gd.key : String(p.slot != null ? p.slot : ''));
            if (!sk) return;
            var wornIt = M.gearItem ? M.gearItem(st, sk) : null;
            var skCap = (wornIt && wornIt.sockets != null) ? wornIt.sockets : ((gd && D.GEMS && D.GEMS.SLOT_CAP && D.GEMS.SLOT_CAP[gd.slot]) || 0);
            st.gems = clone(st.gems || {});
            var gs = (st.gems[sk] || []).slice(0, skCap);
            if (skCap && gs.length < skCap && !gs.some(function (g) { return g && g.fam === p.fam && num(g.lv, 0) >= num(p.lv, 0); })) gs.push({ fam: p.fam, lv: Math.max(1, Math.round(num(p.lv, 1))) });
            if (gs.length) st.gems[sk] = gs; else delete st.gems[sk];
          }
        }
      } catch (e) { /* 单条落地异常留给 unsatisfied 报告 */ }
    });
    var after = check(st, {});
    var unsat = (after.pins || []).filter(function (p) { return p.kind !== 'system' && !p.ok; });
    var systemLocked = [];
    SYS_KEYS.forEach(function (s) { if (locked[s]) systemLocked.push(s); });
    return { state: st, pins: pins, systemLocked: systemLocked, unsatisfied: unsat, conflict: after.conflicts || [] };
  }

  /* =====================================================================
   * 3. 场景一致性（A/B 对照与快照/应用）
   * ===================================================================== */
  function scenarioOfCfg(cfg) {
    cfg = cfg || {};
    var en = cfg.enemy || {}, sim = cfg.sim || {};
    return {
      dist: (sim.dist != null) ? num(sim.dist, null) : null,
      enemySize: sim.enemySize != null ? num(sim.enemySize, 0.5) : 0.5,
      playerSize: sim.playerSize != null ? num(sim.playerSize, 0.5) : 0.5,
      enemyCount: Math.max(1, Math.round(num(en.count, 1))),
      enemyHp: num(en.hp, 3e9),
      duration: Math.max(10, Math.round(num(cfg.duration, 60))),
      vulnUptime: num(cfg.vulnUptime, 0.45),
      takenMode: cfg.takenMode === 'additive' ? 'additive' : 'multiplicative',
      enemyElite: !!en.elite,
      enemyArmor: num(en.armor, 0),
      enemyMr: num(en.mr, 0),
      healthyUptime: num(en.healthyUptime, 0.2),
      injuredUptime: num(en.injuredUptime, 0.2),
      slowedUptime: num(en.slowedUptime, 0),
      immobilizedUptime: num(en.immobilizedUptime, 0),
      critDR: num(en.critDR, 0)
    };
  }
  var SC_LABEL = {
    dist: '距离(门控)', enemySize: '敌半径', playerSize: '我半径', enemyCount: '敌数', enemyHp: '敌血',
    duration: '时长', vulnUptime: '易伤覆盖', takenMode: '承伤合并', enemyElite: '精英', enemyArmor: '敌护甲',
    enemyMr: '敌魔抗', healthyUptime: '健康覆盖', injuredUptime: '受伤覆盖', slowedUptime: '减速覆盖',
    immobilizedUptime: '定身覆盖', critDR: '暴击抗性'
  };
  function fmtScVal(k, v) {
    if (v == null) return '无';
    if (k === 'enemyHp') return (M.fmtHp ? M.fmtHp(v) : String(v));
    if (k === 'dist') return (M.fmtDist ? M.fmtDist(v) : v + 'm');
    if (/Uptime$/.test(k) || k === 'critDR') return Math.round(v * 100) + '%';
    if (k === 'enemyElite') return v ? '是' : '否';
    if (k === 'takenMode') return v === 'additive' ? '加法' : '乘法';
    return String(+Number(v).toFixed(3));
  }
  function scenarioSame(a, b) {
    var sa = scenarioOfCfg(a), sb = scenarioOfCfg(b), eps = 1e-6;
    for (var k in sa) {
      if (typeof sa[k] === 'number' && Math.abs(sa[k] - sb[k]) > eps) return false;
      if (typeof sa[k] !== 'number' && sa[k] !== sb[k]) return false;
    }
    return true;
  }
  function scenarioDiff(a, b) {
    var sa = scenarioOfCfg(a), sb = scenarioOfCfg(b), out = [];
    Object.keys(SC_LABEL).forEach(function (k) {
      var x = sa[k], y = sb[k], eq = (typeof x === 'number' && typeof y === 'number') ? Math.abs(x - y) <= 1e-6 : x === y;
      if (!eq) out.push({ key: k, label: SC_LABEL[k], from: fmtScVal(k, x), to: fmtScVal(k, y) });
    });
    return out;
  }
  function scenarioText(cfg) {
    var s = scenarioOfCfg(cfg);
    return [SC_LABEL.dist + ' ' + fmtScVal('dist', s.dist), SC_LABEL.enemyCount + ' ' + s.enemyCount, SC_LABEL.enemyHp + ' ' + fmtScVal('enemyHp', s.enemyHp),
      SC_LABEL.duration + ' ' + s.duration + 's', SC_LABEL.vulnUptime + ' ' + fmtScVal('vulnUptime', s.vulnUptime), SC_LABEL.enemyElite + ' ' + fmtScVal('enemyElite', s.enemyElite),
      SC_LABEL.enemySize + ' ' + s.enemySize + ' / ' + SC_LABEL.playerSize + ' ' + s.playerSize].join(' · ');
  }
  function scenarioTextState(state) { try { return scenarioText(M.buildCfg(state)); } catch (e) { return ''; } }
  function applyScenarioFromCfg(state, cfg) {
    if (!state || !cfg) return state;
    if (!state.scenario) state.scenario = {};
    var sc = state.scenario, en = cfg.enemy || {}, sim = cfg.sim || {};
    if (cfg.duration != null) sc.duration = Math.max(10, Math.round(num(cfg.duration, 60)));
    if (cfg.vulnUptime != null) sc.vulnUptime = Math.round(num(cfg.vulnUptime, 0.45) * 100);
    sc.takenMode = cfg.takenMode === 'additive' ? 'additive' : 'multiplicative';
    if (cfg.enemy) {
      sc.enemyHp = num(en.hp, 3e9);
      sc.enemyCount = Math.max(1, Math.round(num(en.count, 1)));
      sc.enemyElite = !!en.elite;
      sc.enemyArmor = num(en.armor, 0);
      sc.enemyMr = num(en.mr, 0);
      sc.healthyUptime = Math.round(num(en.healthyUptime, 0.2) * 100);
      sc.injuredUptime = Math.round(num(en.injuredUptime, 0.2) * 100);
      sc.slowedUptime = Math.round(num(en.slowedUptime, 0) * 100);
      sc.immobilizedUptime = Math.round(num(en.immobilizedUptime, 0) * 100);
      sc.critDR = Math.round(num(en.critDR, 0) * 100);
    }
    if (sim.dist != null) { sc.distGate = true; sc.dist = num(sim.dist, 8); }
    else if (cfg.sim !== undefined) { sc.distGate = false; }
    if (sim.enemySize != null) sc.enemySize = num(sim.enemySize, 0.5);
    if (sim.playerSize != null) sc.playerSize = num(sim.playerSize, 0.5);
    return state;
  }

  /* =====================================================================
   * 4. 命中 / 门控归因（compare 结论用）
   * ===================================================================== */
  function hitStats(r) {
    var m = {}, nt = (r && r.noTarget) || {}, bd = (r && r.breakdown) || {};
    (r && r.events || []).forEach(function (e) {
      if (!e || !e.id) return;
      var s = m[e.id] = m[e.id] || { casts: 0, hits: 0, events: 0, channelTicks: 0 };
      s.events += 1;
      var tg = (e.targets != null) ? num(e.targets, 0) : 0;
      if (e.kind === 'channelTick') { s.channelTicks += 1; s.hits += tg || 1; }
      else { s.casts += 1; s.hits += tg; }
    });
    Object.keys(bd).forEach(function (id) { (m[id] = m[id] || { casts: 0, hits: 0, events: 0, channelTicks: 0 }); });
    Object.keys(nt).forEach(function (id) { (m[id] = m[id] || { casts: 0, hits: 0, events: 0, channelTicks: 0 }); });
    Object.keys(m).forEach(function (id) {
      m[id].noTarget = num(nt[id], 0);
      m[id].dmg = bd[id] ? num(bd[id].dmg, 0) : 0;
    });
    return m;
  }
  function noTargetTotal(r) {
    var nt = (r && r.noTarget) || {}, n = 0;
    Object.keys(nt).forEach(function (k) { n += num(nt[k], 0); });
    return n;
  }
  function noTargetText(r) {
    var nt = (r && r.noTarget) || {}, ks = Object.keys(nt).filter(function (k) { return num(nt[k], 0) > 0; });
    if (!ks.length) return '无';
    return ks.map(function (k) { return k + '×' + Math.round(num(nt[k], 0)); }).join('、');
  }

  /* =====================================================================
   * 5. 天赋标签：改伤结构 / 未接线 / 同排互斥
   * ===================================================================== */
  function structOf(tal) {
    if (!tal || !D.TALENT_STRUCT) return null;
    var bySo = null, byId = D.TALENT_STRUCT[tal.id] || null;
    if (!byId) {
      Object.keys(D.TALENT_STRUCT).forEach(function (k) { if (D.TALENT_STRUCT[k] && D.TALENT_STRUCT[k].so === tal.so) bySo = D.TALENT_STRUCT[k]; });
    }
    var st = byId || bySo;
    return st ? { key: byId ? tal.id : '', name: st.name || tal.name, kind: st.kind || '' } : null;
  }
  function talentUnwired(tal) {
    if (!tal || !tal.mods) return false;
    var mods = tal.mods, defOnly = false, wired = false;
    Object.keys(mods).forEach(function (k) {
      var v = mods[k];
      if (k === 'def') { if (Number(v) === 1) defOnly = true; return; }
      if (v && typeof v === 'object') {
        var inner = Object.keys(v).some(function (kk) { return num(v[kk], 0) !== 0; });
        if (inner) wired = true;
      } else if (v !== 0 && v !== '' && v != null) wired = true;
    });
    return defOnly && !wired;
  }
  function talentMeta(tal) {
    var st = structOf(tal), unwired = talentUnwired(tal);
    var tags = [];
    if (st) tags.push('<span class="tag tag-struct" title="改变伤害结构的节点：引擎按结构分支消费（' + esc(st.name) + '）">结构·改伤</span>');
    if (unwired) tags.push('<span class="tag tag-unwired" title="mods 只有 {def:1}，引擎不消费该数值">未接线</span>');
    if (!st && !unwired) tags.push('<span class="tag tag-num">数值</span>');
    return { isStruct: !!st, struct: st, unwired: unwired, tags: tags.join('') };
  }
  function rowMeta(cls, rowAt) {
    var ex = (M.EXCLUSIVE_ROWS || []).indexOf(rowAt) >= 0;
    var r = M.talentRows(cls).filter(function (x) { return x.at === rowAt; })[0];
    return { exclusive: ex, count: r ? r.items.length : 0 };
  }

  /* =====================================================================
   * 6. 周期口径边际（覆盖 calc.js 的 lite 边际）+ 技能槽候选
   * ===================================================================== */
  function fullSig(s) {
    return JSON.stringify([s.cls, s.gear, s.skills, s.skillLevels, s.talents, s.legendaries, s.scenario, s.gearBuild, s.gems, s.runeSlots,
      s.minionId, s.minionLevel, s.minionReins, s.minionSynergy, s.minionGearBuild]);
  }
  function allSkills(cls) {
    var c = D.CLASSES[cls] || {}, out = [];
    ['basics', 'strongs', 'specials'].forEach(function (k) { (c[k] || []).forEach(function (s) { out.push(s); }); });
    return out;
  }
  function skillNameOf(cls, id) {
    if (!id) return '';
    var d = M.skillDef ? M.skillDef(cls, id) : null;
    if (d) return d.name;
    var c = D.CLASSES[cls] || {};
    var all = allSkills(cls);
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i].name;
    return id;
  }
  function skillSpecs(state) {
    var out = [], c = D.CLASSES[state.cls] || {}, cur = state.skills || {};
    var groups = [
      { slot: 'basic', label: '普通攻击', list: c.basics || [] },
      { slot: 'strong', label: '强力攻击', list: c.strongs || [] },
      { slot: 'special1', label: '特殊技能 1', list: c.specials || [] },
      { slot: 'special2', label: '特殊技能 2', list: c.specials || [] }
    ];
    groups.forEach(function (g) {
      var curId = cur[g.slot];
      g.list.forEach(function (sk) {
        if (sk.id === curId) return;
        if (cur.basic === sk.id || cur.strong === sk.id || cur.special1 === sk.id || cur.special2 === sk.id) return;
        out.push({ id: 'skill:' + g.slot + ':' + sk.id, type: 'skill', slot: g.slot, slotLabel: g.label, skillId: sk.id, name: sk.name, from: curId || null, fromName: curId ? skillNameOf(state.cls, curId) : '空', nextRank: 1 });
      });
    });
    return out;
  }
  function applyMarginalSpec(state, sp) {
    if (sp.type === 'skill') {
      var n = clone(state);
      n.skills = clone(state.skills || {});
      n.skills[sp.slot] = sp.skillId;
      return n;
    }
    return A().applySpec(state, sp);
  }
  function talentBySpec(state, sp) {
    try { var idx = M.talentIndex(state.cls), d = idx[sp.id]; return d ? d.tal : null; } catch (e) { return null; }
  }
  function gatedTalentSkill(tal, state, r) {
    var nt = (r && r.noTarget) || {}, ids = Object.keys(nt).filter(function (k) { return num(nt[k], 0) > 0; });
    if (!ids.length || !tal) return '';
    var mods = '';
    try { mods = JSON.stringify(tal.mods || {}); } catch (e) { mods = ''; }
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i], nm = skillNameOf(state.cls, id);
      if (mods.indexOf(id) >= 0) return id;
      if (nm && tal.text && tal.text.indexOf(nm) >= 0) return id;
      if (nm && nm.length > 2 && tal.text && tal.text.indexOf(nm.slice(0, 2)) >= 0) return id;
    }
    return '';
  }
  function ensureMarginals(force) {
    var App = A(), s = App.state, sSig = fullSig(s), mg = App.marginals;
    if (!force && mg.sig === sSig && (mg.status === 'done' || mg.status === 'running')) return;
    mg.token = (mg.token || 0) + 1;
    var token = mg.token;
    mg.sig = sSig; mg.status = 'running'; mg.items = {}; mg.done = 0; mg.total = 0; mg.error = '';
    mg.cycle = true; mg.baseDps = null; mg.baseNoTarget = null;
    var baseRes = App.simulateState(s);
    if (!baseRes.ok) { mg.status = 'error'; mg.error = '基准 DPS 计算失败：' + (baseRes.error || ''); if (App.onMarginalsProgress) App.onMarginalsProgress(); return; }
    var base = baseRes.r.dps;
    if (!Number.isFinite(base)) { mg.status = 'error'; mg.error = '基准 DPS 计算失败'; if (App.onMarginalsProgress) App.onMarginalsProgress(); return; }
    mg.baseDps = base; mg.baseTotal = baseRes.r.total; mg.baseNoTarget = baseRes.r.noTarget || {}; mg.baseKill = baseRes.r.killTime;
    var specs = App.marginalSpecs(s).concat(skillSpecs(s));
    mg.specs = specs; mg.total = specs.length;
    if (App.onMarginalsProgress) App.onMarginalsProgress();
    if (!specs.length) { mg.status = 'done'; mg.done = 0; if (App.onMarginalsProgress) App.onMarginalsProgress(); return; }
    var i = 0;
    function chunk() {
      if (token !== App.marginals.token) return;
      if (App.route.view !== 'allocate') { mg.status = 'idle'; return; }
      var t0 = nowMs(), count = 0;
      while (i < specs.length && count < 2 && nowMs() - t0 < 40) {
        var sp = specs[i++];
        var next = applyMarginalSpec(s, sp);
        var res = App.simulateState(next);
        var item = { type: sp.type, from: sp.from, fromName: sp.fromName || '', nextRank: sp.nextRank, ok: false };
        if (sp.type === 'skill') { item.slot = sp.slot; item.slotLabel = sp.slotLabel || ''; item.skillId = sp.skillId; item.skillName = sp.name; }
        if (res.ok) {
          var d = res.r.dps;
          var tid = sp.type === 'skill' ? '' : gatedTalentSkill(talentBySpec(s, sp), s, res.r);
          var gid = sp.type === 'skill' ? ((res.r.noTarget || {})[sp.skillId] > 0 ? sp.skillId : '') : tid;
          var tal = sp.type === 'skill' ? null : talentBySpec(s, sp);
          item.dps = d; item.rawDelta = d - base; item.pct = base > 0 ? item.rawDelta / base * 100 : 0;
          item.unwired = !!(tal && talentUnwired(tal));
          item.isStruct = !!(tal && structOf(tal));
          item.struct = tal ? structOf(tal) : null;
          item.gated = !!gid; item.gatedSkill = gid || '';
          item.gatedNote = gid ? ('本场景被门控：' + skillNameOf(s.cls, gid) + ' noTarget ' + Math.round(num((res.r.noTarget || {})[gid], 0)) + ' 次；实际收益按 0 记') : '';
          item.noTarget = res.r.noTarget || {};
          if (item.gated || item.unwired) { item.delta = 0; item.pct = 0; } else item.delta = item.rawDelta;
          item.note = item.unwired ? '未接线（引擎不消费，收益按 0 展示）' : (item.gated ? '本场景被门控' : '');
          item.ok = true;
        } else { item.delta = NaN; item.pct = NaN; item.error = res.error || '模拟失败'; }
        mg.items[sp.id] = item;
        mg.done = i; count += 1;
      }
      if (i >= specs.length) { mg.status = 'done'; if (App.onMarginalsProgress) App.onMarginalsProgress(); }
      else { if (App.onMarginalsProgress) App.onMarginalsProgress(); setTimeout(chunk, 0); }
    }
    setTimeout(chunk, 0);
  }

  /* =====================================================================
   * 7. 贪心试算（全量 simulate + 预算 + 可撤销 + 标签）
   * ===================================================================== */
  function startOptimize() {
    var App = A(), opt = App.opt;
    opt.token = (opt.token || 0) + 1;
    var token = opt.token;
    var budget = Math.max(1, Math.min(M.TALENT_CAP, Math.round(num(opt.budget, M.TALENT_CAP))));
    opt.budget = budget;
    opt.status = 'running'; opt.rounds = []; opt.done = 0; opt.totalRounds = budget;
    opt.baseDps = null; opt.currentDps = null; opt.result = null; opt.error = ''; opt.note = '';
    opt.evals = 0; opt.applied = false; opt.startedAt = nowMs(); opt.elapsedMs = 0;
    var source = clone(App.state); source.talents = {};
    opt.source = clone(source);
    opt.sourceSig = JSON.stringify([source.cls, source.gear, source.skills, source.skillLevels, source.legendaries, source.scenario]);
    var baseRes = App.simulateState(source);
    if (!baseRes.ok) { opt.status = 'error'; opt.error = '起始 DPS 计算失败，无法开始试算'; if (App.onOptimizeProgress) App.onOptimizeProgress(); return; }
    var baseDps = baseRes.r.dps;
    opt.baseDps = baseDps; opt.currentDps = baseDps;
    if (App.onOptimizeProgress) App.onOptimizeProgress();
    var work = source, curDps = baseDps;
    function finish(note) {
      if (token !== App.opt.token) return;
      opt.note = note || '';
      opt.elapsedMs = nowMs() - opt.startedAt;
      var fullRes = App.simulateState(work);
      opt.result = {
        talents: clone(work.talents), points: M.talentPoints(work), liteDps: curDps,
        fullDps: fullRes.ok ? fullRes.r.dps : null, fullTotal: fullRes.ok ? fullRes.r.total : null,
        fullError: fullRes.ok ? '' : fullRes.error, rounds: opt.rounds.length, evals: opt.evals,
        elapsedMs: opt.elapsedMs, budget: budget, mode: 'full', greedy: true
      };
      opt.status = 'done'; opt.currentDps = curDps;
      if (App.onOptimizeProgress) App.onOptimizeProgress();
    }
    function round() {
      if (token !== App.opt.token) return;
      var st = M.talentStatus(work);
      if (opt.rounds.length >= budget) { finish('已达点数预算 ' + budget + ' / ' + M.TALENT_CAP + '，提前停止'); return; }
      if (st.total >= st.cap) { finish('已达天赋点上限 ' + st.cap); return; }
      var specs = App.marginalSpecs(work);
      if (!specs.length) { finish('候选节点为空，提前停止'); return; }
      var best = null;
      for (var k = 0; k < specs.length; k++) {
        var sp = specs[k];
        var next = App.ensureMarginals && false ? null : applyMarginalSpec(work, sp);
        var res = App.simulateState(next);
        opt.evals += 1;
        if (!res.ok) continue;
        var d = res.r.dps, gain = d - curDps;
        if (!best || gain > best.gain + 1e-9) best = { spec: sp, next: next, dps: d, gain: gain, r: res.r };
      }
      if (!best) { finish('所有候选节点均无法计算，提前停止'); return; }
      if (best.gain < -1e-9) { finish('所有候选节点的边际收益均为负，提前停止（贪心不采纳负收益）'); return; }
      var tal = talentBySpec(work, best.spec), gid = gatedTalentSkill(tal, work, best.r);
      var before = curDps; work = best.next; curDps = best.dps;
      opt.rounds.push({
        round: opt.rounds.length + 1, id: best.spec.id, name: best.spec.name, type: best.spec.type,
        fromName: best.spec.fromName || '', rowAt: best.spec.rowAt, rank: best.spec.nextRank,
        before: before, after: best.dps, gain: best.gain, pct: before > 0 ? best.gain / before * 100 : 0,
        spec: { id: best.spec.id, type: best.spec.type, from: best.spec.from, name: best.spec.name, rowAt: best.spec.rowAt, nextRank: best.spec.nextRank },
        gated: !!gid, gatedNote: gid ? ('被门控：' + skillNameOf(work.cls, gid)) : '',
        struct: tal ? structOf(tal) : null, unwired: !!(tal && talentUnwired(tal))
      });
      opt.done = opt.rounds.length; opt.currentDps = curDps; opt.elapsedMs = nowMs() - opt.startedAt;
      if (App.onOptimizeProgress) App.onOptimizeProgress();
      setTimeout(round, 0);
    }
    setTimeout(round, 0);
  }
  function undoOptimizeRound() {
    var App = A(), opt = App.opt;
    if (opt.status === 'running') return false;
    if (!opt.result || !opt.rounds || !opt.rounds.length || !opt.source) return false;
    opt.rounds.pop();
    var work = clone(opt.source);
    opt.rounds.forEach(function (r) { if (r.spec) work = applyMarginalSpec(work, r.spec); });
    var res = App.simulateState(work);
    var d = res.ok ? res.r.dps : NaN;
    opt.currentDps = d; opt.done = opt.rounds.length; opt.evals = Math.max(0, opt.evals - 1);
    opt.result = {
      talents: clone(work.talents), points: M.talentPoints(work), liteDps: d,
      fullDps: res.ok ? res.r.dps : null, fullTotal: res.ok ? res.r.total : null,
      fullError: res.ok ? '' : (res.error || ''), rounds: opt.rounds.length, evals: opt.evals,
      elapsedMs: nowMs() - (opt.startedAt || nowMs()), budget: opt.budget || M.TALENT_CAP, mode: 'full', greedy: true
    };
    opt.note = '已撤销最后一步；剩余 ' + opt.rounds.length + ' 步';
    if (App.onOptimizeProgress) App.onOptimizeProgress();
    return true;
  }

  /* =====================================================================
   * 8. 约束面板渲染 / 动作 / 拖拽
   * ===================================================================== */
  function conPanel(state, opts) {
    opts = opts || {};
    var ck = check(state, opts);
    var n = ST.items.length;
    var h = '<section class="con-panel glass" data-con-panel aria-label="约束清单">';
    h += '<div class="con-head"><div class="con-title"><b>约束清单</b><span class="con-count badge">' + n + ' 条</span><span class="con-hint">铆定的项在求解/优化时强制保留；系统锁定 = 不参与搜索</span></div>';
    h += '<div class="con-actions"><button type="button" class="btn btn-sm" data-action="con-check">检查可行性</button><button type="button" class="btn btn-sm btn-ghost" data-action="con-clear"' + (n ? '' : ' disabled') + '>清空</button></div></div>';
    h += '<div class="con-drop" data-con-drop="1">把系统卡 / 候选条目拖到这里；或点各处的「铆定 / 锁定」按钮加入清单</div>';
    if (!n) h += '<div class="con-empty">清单为空：不锁定任何项；求解器按所选系统自由探索。</div>';
    else {
      h += '<ul class="con-list">';
      ST.items.forEach(function (it) {
        var pin = null;
        ck.pins.forEach(function (p) { if (p.id === it.id) pin = p; });
        var stateTxt = it.kind === 'system' ? '锁定 · 不参与搜索' : (pin && pin.ok ? '已满足' : '待落地');
        h += '<li class="con-item con-kind-' + it.kind + '" data-con-id="' + esc(it.id) + '"><span class="con-ico">🔒</span><span class="con-label">' + esc(it.label) + '</span><span class="con-tag ' + (pin && pin.ok ? 'is-ok' : 'is-pending') + '">' + stateTxt + '</span><button type="button" class="con-rm" data-action="con-remove" data-con-id="' + esc(it.id) + '" title="从约束清单移除">移除</button></li>';
      });
      h += '</ul>';
    }
    if (opts.systems) {
      h += '<div class="con-sysrow"><span class="con-syslabel">可锁定系统：</span>';
      SYS_KEYS.forEach(function (sys) {
        var locked = isSystemLocked(sys);
        if (locked) {
          var hit = ST.items.filter(function (it) { return it.kind === 'system' && it.key === sys; })[0];
          h += '<button type="button" class="con-sysbtn is-on" data-action="con-remove" data-con-id="' + esc(hit ? hit.id : '') + '" title="点击解除锁定">🔒 ' + esc(SYS_LABEL[sys]) + '</button>';
        } else {
          h += '<button type="button" class="con-sysbtn" data-action="con-pin" data-pin="' + encode({ kind: 'system', key: sys, label: '锁定系统「' + SYS_LABEL[sys] + '」' }) + '" title="拖拽或点击锁定该统">＋ ' + esc(SYS_LABEL[sys]) + '</button>';
        }
      });
      h += '</div>';
    }
    if (ck.ok) h += '<div class="con-result is-ok" data-con-result="ok">✓ 可行性检查通过：' + n + ' 条约束无互斥 / 无超容' + (ck.pending ? '（待落地 ' + ck.pending + ' 条）' : '') + '</div>';
    else h += '<div class="con-result is-bad" data-con-result="bad">✗ 约束冲突 ' + ck.conflicts.length + ' 项（求解前须解除）：' + ck.conflicts.map(function (c) { return '<span class="con-conflict">' + esc(c.msg) + '</span>'; }).join('') + '</div>';
    if (ck.notes.length) h += '<div class="con-notes">' + ck.notes.map(function (x) { return '<div class="con-note">· ' + esc(x) + '</div>'; }).join('') + '</div>';
    if (opts.combo) h += '<div class="con-combohint">进入「运行」时如清单存在冲突会被拦下并给出原因；锁定系统 = 该系统的候选不参与搜索（保持当前配置）。</div>';
    h += '</section>';
    return h;
  }

  function onAction(action, el) {
    var App = A();
    if (!action || action.indexOf('con-') !== 0) return false;
    if (action === 'con-pin') {
      var p = decode(el && el.getAttribute ? el.getAttribute('data-pin') : '');
      if (p) {
        var added = add(p);
        if (added) toast('已加入约束清单：' + added.label, 'ok');
        rerender();
      }
      return true;
    }
    if (action === 'con-remove') {
      var id = el && el.getAttribute ? el.getAttribute('data-con-id') : '';
      if (id && remove(id)) rerender();
      return true;
    }
    if (action === 'con-clear') {
      if (ST.items.length) { clear(); toast('已清空约束清单', 'info'); rerender(); }
      return true;
    }
    if (action === 'con-check') {
      var ck = check(App && App.state);
      ST.lastCheck = { ok: ck.ok, n: ST.items.length, conflicts: ck.conflicts.length, at: Date.now() };
      if (window.DLCombo && window.DLCombo.onConstraintsChanged) { try { window.DLCombo.onConstraintsChanged(); } catch (e) { /* ignore */ } }
      else rerender();
      if (!ck.ok) toast('约束冲突 ' + ck.conflicts.length + ' 项：' + ck.conflicts[0].msg, 'bad');
      else toast('可行性检查通过：' + ST.items.length + ' 条约束无互斥 / 无超容', 'ok');
      return true;
    }
    return false;
  }

  function rerender() {
    var App = A();
    if (!App) return;
    var v = App.route && App.route.view;
    if (window.DLCombo && window.DLCombo.onConstraintsChanged && v === 'optimize') {
      try { window.DLCombo.onConstraintsChanged(); return; } catch (e) { /* fall back to views refresh */ }
    }
    var view = DL.views && DL.views[v];
    if (view && typeof view.refresh === 'function') {
      try { view.refresh(); return; } catch (e) { /* ignore */ }
    }
    var root = document.querySelector('[data-view="' + v + '"]');
    if (view && root && typeof view.patch === 'function') {
      try { view.patch(root, App.state, 'state'); return; } catch (e3) { /* ignore */ }
    }
    if (window.DLCombo && window.DLCombo.onConstraintsChanged) { try { window.DLCombo.onConstraintsChanged(); } catch (e2) { /* ignore */ } }
  }

  function hasDrop(t) { return !!(t && t.closest && t.closest('[data-con-drop]')); }
  function installDrag() {
    if (ST._dragBound || typeof document === 'undefined') return;
    ST._dragBound = true;
    document.addEventListener('dragstart', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-con-drag]') : null;
      if (!el) return;
      ST.dragPayload = el.getAttribute('data-con-drag') || '';
      try { if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', ST.dragPayload); } } catch (err) { /* ignore */ }
    });
    document.addEventListener('dragover', function (e) {
      if (!hasDrop(e.target)) return;
      e.preventDefault();
      try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; } catch (err) { /* ignore */ }
      var z = e.target.closest('[data-con-drop]'); if (z) z.classList.add('is-over');
    });
    document.addEventListener('dragleave', function (e) {
      var z = e.target && e.target.closest ? e.target.closest('[data-con-drop]') : null;
      if (z) z.classList.remove('is-over');
    });
    document.addEventListener('drop', function (e) {
      var z = e.target && e.target.closest ? e.target.closest('[data-con-drop]') : null;
      if (!z) return;
      e.preventDefault();
      z.classList.remove('is-over');
      var raw = ST.dragPayload;
      try { if (e.dataTransfer && !raw) raw = e.dataTransfer.getData('text/plain'); } catch (err) { /* ignore */ }
      var p = decode(raw);
      if (p) {
        var added = add(p);
        if (added) toast('已加入约束清单：' + added.label, 'ok');
        ST.dragPayload = '';
        rerender();
      }
    });
  }

  /* =====================================================================
   * 9. 安装 & 导出
   * ===================================================================== */
  function install() {
    var App = A();
    if (!App) return;
    loadStore();
    App.ensureMarginals = ensureMarginals;
    App.startOptimize = startOptimize;
    App.undoOptimizeRound = undoOptimizeRound;
    if (!(Number(App.opt.budget) >= 1)) App.opt.budget = M.TALENT_CAP;
    installDrag();
  }

  DL.Decide = {
    install: install,
    check: check,
    sealState: sealState,
    pinSystemOf: pinSystemOf,
    isSystemLocked: isSystemLocked,
    add: add,
    remove: remove,
    clear: clear,
    list: function () { return ST.items.slice(); },
    has: has,
    panel: conPanel,
    onAction: onAction,
    rerender: rerender,
    pinBtn: pinBtn,
    pinAttr: pinAttr,
    encode: encode,
    scenarioSame: scenarioSame,
    scenarioDiff: scenarioDiff,
    scenarioOfCfg: scenarioOfCfg,
    scenarioText: scenarioText,
    scenarioTextState: scenarioTextState,
    applyScenarioFromCfg: applyScenarioFromCfg,
    hitStats: hitStats,
    noTargetTotal: noTargetTotal,
    noTargetText: noTargetText,
    structOf: structOf,
    talentUnwired: talentUnwired,
    talentMeta: talentMeta,
    rowMeta: rowMeta,
    skillNameOf: skillNameOf,
    SYS_KEYS: SYS_KEYS,
    SYS_LABEL: SYS_LABEL,
    RARITY_CN: RARITY_CN,
    SLOT_NAME: SLOT_NAME,
    normalizeLegendSlot: normLegendSlot,
    ensureMarginals: ensureMarginals,
    applyMarginalSpec: applyMarginalSpec,
    startOptimize: startOptimize,
    undoOptimizeRound: undoOptimizeRound,
    _store: ST
  };
  window.DLDecide = DL.Decide;
})();
