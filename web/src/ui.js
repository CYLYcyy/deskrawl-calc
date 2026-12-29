/* Deskrawl Lab Web 2.0 · ui.js
 * 共享渲染组件：属性面板、技能槽、天赋树、传奇列表、场景面板、空态/错误态、边际徽标、图例。
 * 仅拼装 HTML 与可访问性属性；所有数值由 engine 提供。
 */
(function () {
  'use strict';
  var DL = window.DL, D = window.DESKRAWL_DATA, M = DL.model;
  if (!DL || !D || !M) throw new Error('ui.js 需要 core/model 先加载');
  var esc = DL.esc, icon = DL.icon;
  var ui = (DL.ui = {});

  var ELE_NAMES = { physical: '物理', fire: '火焰', cold: '冰霜', lightning: '闪电', poison: '毒素', arcane: '奥术', none: '无' };
  ui.eleName = function (e) { return ELE_NAMES[e] || String(e || ''); };
  ui.eleBadge = function (e) { return '<span class="ele ele-' + esc(e || 'none') + '">' + esc(ui.eleName(e)) + '</span>'; };
  ui.icon = icon;

  /* 统一空态三件套：图标 + 标题 + 说明 + 可选操作 */
  ui.empty = function (o) {
    o = o || {};
    return '<div class="empty" role="status">' +
      '<span class="empty-ic">' + icon(o.icon || 'info') + '</span>' +
      '<strong class="empty-title">' + esc(o.title || '暂无内容') + '</strong>' +
      '<p class="empty-desc">' + esc(o.desc || '') + '</p>' +
      (o.actions ? '<div class="empty-actions">' + o.actions + '</div>' : '') +
      '</div>';
  };
  ui.errorBox = function (msg, extra) {
    return '<div class="errbox" role="alert"><span class="errbox-ic">' + icon('alert') + '</span><div><strong>计算无法完成</strong><p>' + esc(msg || '未知错误') + '</p>' + (extra || '') + '</div></div>';
  };
  ui.busy = function (label) {
    return '<div class="busy" role="status" aria-live="polite"><span class="spinner" aria-hidden="true"></span><span>' + esc(label || '正在计算…') + '</span></div>';
  };
  ui.muted = function (t) { return '<span class="muted">' + esc(t == null ? '—' : t) + '</span>'; };

  /* ---------------- 面板字段 ---------------- */
  function gearFieldHtml(state, f) {
    var v = M.getGearValue(state, f.path);
    var id = 'gear-' + f.path.replace(/\./g, '-');
    var cls = D.CLASSES[state.cls];
    var label = f.path === 'main' ? ('主属性 · ' + cls.statName) : f.label;
    var showHint = f.group === 'attack' || f.group === 'resource';
    return '<label class="gf" for="' + id + '" title="' + esc(f.hint || f.label) + '">' +
      '<span class="gf-label">' + esc(label) + (f.unit ? ' <em>' + esc(f.unit) + '</em>' : '') + '</span>' +
      '<span class="gf-input"><input id="' + id + '" class="num" type="number" inputmode="decimal" autocomplete="off" ' +
        'data-gear="' + esc(f.path) + '" data-fk="' + esc(id) + '" value="' + esc(v) + '" step="' + f.step + '" min="' + f.min + '" max="' + f.max + '"' +
        (showHint ? ' aria-describedby="' + id + '-hint"' : '') + '>' +
        (f.unit ? '<span class="gf-suffix">' + esc(f.unit) + '</span>' : '') + '</span>' +
      (showHint ? '<span class="gf-hint" id="' + id + '-hint">' + esc(f.hint) + '</span>' : '') +
      '</label>';
  }
  ui.gearPanel = function (state) {
    var gb = state && state.gearBuild;
    var bareNote = (gb && Array.isArray(gb.slots) && gb.slots.length)
      ? '<div class="gear-bare-note" role="note">' + icon('info') + '<span><b>已启用「构筑装备」：下面填的是裸面板（不含 12 件装备的词条 / 宝石 / 符文 / 仆从）。</b>最终面板 = 裸面板 + 装备词条 + 宝石 + 符文 + 仆从，由引擎叠加，两边不会重复计算。要改总属性请到「构筑装备」页逐件改词条；要回到「总面板」模式，点「清空装备」。</span></div>'
      : '';
    return bareNote + '<div class="gear-groups">' + M.GEAR_GROUPS.map(function (g) {
      var fields = M.GEAR_FIELDS.filter(function (f) { return f.group === g.id; });
      return '<section class="glass gear-group" aria-labelledby="gg-' + g.id + '">' +
        '<header class="gg-head"><span class="gg-ic">' + icon(g.icon) + '</span><div><h3 id="gg-' + g.id + '">' + esc(g.title) + '</h3><p>' + esc(g.desc) + '</p></div><span class="gg-count">' + fields.length + ' 项</span></header>' +
        '<div class="gear-grid' + (g.id === 'vs' ? ' gear-grid-3' : '') + '">' + fields.map(function (f) { return gearFieldHtml(state, f); }).join('') + '</div>' +
        '</section>';
    }).join('') + '</div>';
  };

  /* ---------------- 技能槽 ---------------- */
  ui.skillSlots = function (state, opts) {
    opts = opts || {};
    var slots = M.skillsOf(state);
    return '<div class="skill-slots">' + slots.map(function (s) {
      var poolKey = s.slot === 'basic' ? 'basic' : s.slot === 'strong' ? 'strong' : 'special';
      var pool = M.skillPool(state.cls, poolKey);
      var cur = s.skill || null;
      var lv = cur ? (state.skillLevels[cur.id] || 10) : 10;
      var options = '<option value="">空槽（不装备）</option>' + pool.map(function (sk) {
        return '<option value="' + esc(sk.id) + '"' + (s.id === sk.id ? ' selected' : '') + '>' + esc(sk.name) + ' · ' + ui.eleName(sk.ele) + ' · ' + (sk.pct || 0) + '%</option>';
      }).join('');
      var selId = (opts.idPrefix || 'skill') + '-' + s.slot;
      var html = '<article class="glass skill-card' + (cur ? '' : ' is-empty') + '" data-slot="' + s.slot + '">' +
        '<header class="skill-head"><span class="skill-ic">' + icon(s.icon) + '</span><div class="skill-headtxt"><span class="skill-type">' + esc(s.label) + '</span><h3>' + (cur ? esc(cur.name) : '空槽') + '</h3></div>' +
        (cur ? ui.eleBadge(cur.ele) : '<span class="badge badge-muted">空槽</span>') + '</header>' +
        '<label class="skill-pick" for="' + selId + '"><span class="sr-only">' + esc(s.label) + '选择技能</span>' +
        '<select id="' + selId + '" data-select="skill" data-slot="' + s.slot + '" data-fk="' + selId + '" aria-label="' + esc(s.label) + '技能">' + options + '</select></label>';
      if (cur) {
        html += '<div class="skill-lv"><label for="' + selId + '-num">技能等级</label>' +
          '<input id="' + selId + '-num" class="num" type="number" inputmode="numeric" min="' + M.MIN_SKILL_LEVEL + '" max="' + M.MAX_SKILL_LEVEL + '" step="1" value="' + lv + '" data-skill-lv="' + s.slot + '" data-mirror="slv-' + s.slot + '" data-fk="' + selId + '-num" aria-label="' + esc(cur.name) + ' 等级">' +
          '<input type="range" min="' + M.MIN_SKILL_LEVEL + '" max="' + M.MAX_SKILL_LEVEL + '" step="1" value="' + lv + '" data-skill-lv="' + s.slot + '" data-mirror="slv-' + s.slot + '" data-fk="' + selId + '-rng" aria-label="' + esc(cur.name) + ' 等级滑块">' +
          '<span class="skill-lv-range">Lv' + M.MIN_SKILL_LEVEL + '–' + M.MAX_SKILL_LEVEL + '</span></div>' +
          '<div class="skill-facts"><span>基础倍率 <strong>' + DL.fmtNum(cur.pct, 0) + '%</strong></span><span>每级 <strong>+' + DL.fmtNum(cur.perLevel, 2) + '%</strong></span><span>蓝耗 <strong>' + DL.fmtNum(cur.mana, 1) + '</strong></span>' + (cur.cd != null ? '<span>冷却 <strong>' + DL.fmtNum(cur.cd, 2) + 's</strong></span>' : '') + '</div>' +
          '<p class="skill-text">' + esc(cur.text || '') + '</p>';
      } else {
        html += '<p class="skill-empty-tip">空槽不施放、不耗蓝、不计冷却。' + (s.slot === 'basic' || s.slot === 'strong' ? ' 普攻/强力槽空置会让对应循环停摆。' : '') + '</p>';
      }
      html += '</article>';
      return html;
    }).join('') + '</div>';
  };

  /* ---------------- 天赋树 ---------------- */
  function marginalBadgeHtml(id) {
    var mg = DL.App && DL.App.marginals;
    if (!mg || !mg.sig) return '<span class="marg is-idle">边际待算</span>';
    if (DL.App && DL.App.state && DL.App.sig && mg.sig !== DL.App.sig(DL.App.state)) return '<span class="marg is-idle">边际待算</span>';
    if (mg.status === 'error') return '<span class="marg is-bad" title="' + esc(mg.error || '') + '">边际不可用</span>';
    var it = mg.items[id];
    if (mg.status === 'running' && !it) return '<span class="marg is-run"><span class="spinner spinner-xs" aria-hidden="true"></span>计算中</span>';
    if (!it) return '<span class="marg is-idle">' + (mg.status === 'running' ? '排队中' : '—') + '</span>';
    if (!it.ok) return '<span class="marg is-bad">—</span>';
    var cls = it.delta > 0 ? 'up' : it.delta < 0 ? 'down' : 'zero';
    var arrow = it.delta > 0 ? '+' : it.delta < 0 ? '−' : '';
    var prefix = it.type === 'switch' ? '⇄ ' : '';
    return '<span class="marg marg-' + cls + '" title="' + esc((it.type === 'switch' ? '切换自「' + (it.fromName || it.from) + '」；' : '') + '下一点后 DPS ' + DL.fmtWan(it.dps)) + '">' + prefix + 'DPS ' + arrow + DL.fmtWan(Math.abs(it.delta)) + ' <em>' + DL.fmtPct(it.pct, 2, true) + '</em></span>';
  }
  ui.marginalBadgeHtml = marginalBadgeHtml;

  ui.talentTree = function (state, opts) {
    opts = opts || {};
    var st = M.talentStatus(state);
    var mode = opts.mode || 'plan';
    var showMarg = mode === 'allocate';
    return '<div class="tal-summary" data-live="tal-summary">' +
        '<div class="tal-pts"><strong>' + st.total + '</strong><span>/ ' + st.cap + ' 点</span></div>' +
        '<div class="tal-meter" role="progressbar" aria-valuemin="0" aria-valuemax="' + st.cap + '" aria-valuenow="' + st.total + '" aria-label="已投入天赋点数"><i style="width:' + (st.total / st.cap * 100).toFixed(1) + '%"></i></div>' +
        '<span class="chip ' + (st.total >= st.cap ? 'chip-accent' : '') + '">剩余 ' + st.remaining + ' 点</span>' +
        '<span class="tal-legend"><i class="dot dot-green"></i>已投入 <i class="dot dot-muted"></i>可点 <i class="dot dot-warn"></i>行门槛 / 互斥</span>' +
      '</div>' +
      '<div class="tal-rows">' + st.rows.map(function (row, ri) {
        var rowCls = 'tal-row' + (row.locked ? ' is-locked' : '') + (row.exclusive ? ' is-exclusive' : '');
        var stateTxt = row.locked ? '未解锁 · 需 ' + row.at + ' 点' : (row.exclusive ? '专精行 · 互斥 · 已投 ' + row.spent : '已投 ' + row.spent + ' 点');
        var html = '<div class="' + rowCls + '" data-row="' + ri + '" data-at="' + row.at + '">' +
          '<div class="tal-row-head"><span class="tal-at">' + row.at + ' 点' + (row.exclusive ? ' · 专精' : '') + '</span><span class="tal-row-state">' + esc(stateTxt) + '</span>' + (row.locked ? '<span class="tal-lock">' + icon('lock') + ' 还差 ' + Math.max(0, row.at - st.total) + ' 点</span>' : '') + '</div>' +
          '<div class="tal-row-grid">';
        row.items.forEach(function (it) {
          var tal = it.tal, rank = it.rank, max = tal.max;
          var blockKind = it.canAdd ? '' : (it.switchFrom ? 'conflict' : 'blocked');
          var cls = 'tal-node' + (rank > 0 ? ' is-taken' : '') + (blockKind === 'conflict' ? ' is-conflict' : '') + (blockKind === 'blocked' ? ' is-blocked' : '');
          var plusClass = 'tal-btn tal-plus' + (it.switchFrom && !it.canAdd ? ' tal-switch' : '');
          var plusDisabled = it.canAdd ? '' : (it.switchFrom ? '' : ' disabled');
          var plusTitle = it.canAdd ? ('加 1 点 ' + tal.name) : (it.switchFrom ? ('切换专精：清空「' + (M.talentIndex(state.cls)[it.switchFrom] || {}).tal.name + '」并改点「' + tal.name + '」1 点') : (it.block || '不可投入'));
          html += '<div class="' + cls + '" data-tal="' + esc(tal.id) + '" data-rank="' + rank + '" data-max="' + max + '">' +
            '<div class="tal-info"><div class="tal-name">' + esc(tal.name) + '<span class="tal-rank" aria-label="' + rank + ' / ' + max + ' 点">' + rank + '<i>/' + max + '</i></span></div>' +
            '<div class="tal-text">' + esc(tal.text || '') + '</div>' +
            (showMarg ? '<div class="tal-marg" data-marg="' + esc(tal.id) + '">' + marginalBadgeHtml(tal.id) + '</div>' : '') +
            (blockKind === 'blocked' && it.block && it.block.indexOf('已点满') < 0 ? '<div class="tal-block">' + esc(it.block) + '</div>' : '') +
            (blockKind === 'conflict' && it.switchFrom ? '<div class="tal-block">互斥：本行已选「' + esc((M.talentIndex(state.cls)[it.switchFrom] || {}).tal.name || it.switchFrom) + '」，点 + 切换</div>' : '') +
            '</div><div class="tal-ctl">' +
            '<button type="button" class="tal-btn tal-minus" data-action="tal-remove" data-id="' + esc(tal.id) + '" data-fk="tal-rm-' + esc(tal.id) + '" ' + (it.canRemove ? '' : 'disabled') + ' aria-label="移除 1 点 ' + esc(tal.name) + '" title="移除 1 点">−</button>' +
            '<span class="tal-val" aria-hidden="true">' + rank + '</span>' +
            '<button type="button" class="' + plusClass + '" data-action="tal-add" data-id="' + esc(tal.id) + '" data-fk="tal-add-' + esc(tal.id) + '" ' + plusDisabled + ' aria-label="' + esc(plusTitle) + '" title="' + esc(plusTitle) + '">' + (it.switchFrom && !it.canAdd ? '⇄' : '+') + '</button>' +
            '</div></div>';
        });
        html += '</div></div>';
        return html;
      }).join('') + '</div>';
  };

  /* ---------------- 传奇 ---------------- */
  ui.legendFilterKey = function (l) {
    return [l.name, l.slot, l.text || '', (l.fx && l.fx.note) || '', l.id].join(' ').toLowerCase();
  };
  ui.legendPanel = function (state, query) {
    var list = M.legendariesFor(state.cls);
    var sel = {};
    state.legendaries.forEach(function (id) { sel[id] = 1; });
    var q = String(query || '').trim().toLowerCase();
    var bySlot = {};
    list.forEach(function (l) { (bySlot[l.slot] = bySlot[l.slot] || []).push(l); });
    var groups = M.LEG_SLOT_ORDER.filter(function (s) { return bySlot[s]; }).map(function (slot) {
      var items = bySlot[slot];
      return '<div class="leg-group" data-leg-group="' + esc(slot) + '">' +
        '<div class="leg-group-head"><span>' + esc(slot) + '</span><span class="leg-group-count">' + items.length + ' 件</span></div>' +
        '<div class="leg-grid">' + items.map(function (l) {
          var on = !!sel[l.id], cm = M.confMeta(l.conf);
          var k = ui.legendFilterKey(l);
          return '<button type="button" class="leg-card' + (on ? ' is-on' : '') + '" data-action="leg-toggle" data-id="' + esc(l.id) + '" data-fk="leg-' + esc(l.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '" data-search="' + esc(k) + '" title="' + esc(l.name + ' · ' + cm.title) + '">' +
            '<span class="leg-top"><span class="leg-name">' + esc(l.name) + '</span><span class="leg-lvl">' + (l.lvl ? 'Lv' + l.lvl : '') + '</span></span>' +
            '<span class="leg-tags"><span class="badge conf-' + esc(cm.cls) + '">' + esc(cm.label) + '</span><span class="leg-slot">' + esc(l.slot) + '</span></span>' +
            '<span class="leg-text">' + esc(l.text || '') + '</span>' +
            (l.fx && l.fx.note ? '<span class="leg-fx">' + icon('info') + ' ' + esc(l.fx.note) + '</span>' : '') +
            '<span class="leg-check" aria-hidden="true">' + (on ? icon('check') : '') + '</span>' +
            '</button>';
        }).join('') + '</div></div>';
    }).join('');
    return groups || ui.empty({ icon: 'crown', title: '当前职业没有可用传奇', desc: '请检查 data.js 的传奇职业过滤字段。' });
  };
  /* 对已渲染的传奇列表应用搜索过滤；返回 {visible, total} */
  ui.applyLegendFilter = function (query) {
    var q = String(query || '').trim().toLowerCase();
    var shown = 0, total = 0;
    var groups = document.querySelectorAll('[data-leg-group]');
    for (var i = 0; i < groups.length; i++) {
      var cards = groups[i].querySelectorAll('.leg-card'), any = 0;
      for (var j = 0; j < cards.length; j++) {
        var k = cards[j].getAttribute('data-search') || '';
        var hit = !q || k.indexOf(q) >= 0;
        cards[j].hidden = !hit;
        if (hit) { any++; shown++; }
        total++;
      }
      groups[i].hidden = any === 0;
    }
    return { visible: shown, total: total, query: q };
  };

  /* ---------------- 场景面板 ---------------- */
  ui.scenarioPanel = function (state) {
    var s = state.scenario;
    function rangeField(f) {
      var v = M.getScenarioValue(state, f.path);
      var id = 'scn-' + f.path;
      var off = f.path === 'dist' && s.distGate === false;
      var dis = off ? ' disabled' : '';
      return '<div class="scn-field' + (off ? ' is-off' : '') + '"' + (off ? ' data-dist-off="1"' : '') + '>' +
        '<div class="scn-label"><label for="' + id + '">' + esc(f.label) + '</label>' + (off ? '<span class="mini-tag">旧口径 · 未启用</span>' : '') + '<span class="scn-val" data-scn-val="' + f.path + '">' + esc(v) + (f.unit ? ' ' + esc(f.unit) : '') + '</span></div>' +
        '<div class="scn-ctl"><input type="range" id="' + id + '" min="' + f.min + '" max="' + f.max + '" step="' + f.step + '" value="' + esc(v) + '" data-scn="' + f.path + '" data-mirror="' + id + '-m" data-fk="' + id + '" aria-label="' + esc(f.label) + '滑块"' + dis + '>' +
        '<input class="num scn-num" type="number" min="' + f.min + '" max="' + f.max + '" step="' + f.step + '" value="' + esc(v) + '" data-scn="' + f.path + '" data-mirror="' + id + '-m" data-fk="' + id + '-m" aria-label="' + esc(f.label) + '"' + dis + '>' +
        (f.unit ? '<span class="scn-unit">' + esc(f.unit) + '</span>' : '') + '</div>' +
        '<p class="scn-hint">' + esc(f.hint || '') + '</p></div>';
    }
    function numField(f) {
      var v = M.getScenarioValue(state, f.path);
      var id = 'scn-' + f.path;
      return '<div class="scn-field">' +
        '<div class="scn-label"><label for="' + id + '">' + esc(f.label) + '</label>' + ((f.path === 'enemySize' || f.path === 'playerSize') ? '<span class="mini-tag" title="体型半径：单位 m，用于 1.0.5 几何命中判定；属于待实测假设，不是真源读数">假设（真源未读出）</span>' : '') + '</div>' +
        '<div class="scn-ctl"><input class="num scn-num scn-num-wide" id="' + id + '" type="number" inputmode="decimal" min="' + f.min + '" max="' + f.max + '" step="' + f.step + '" value="' + esc(v) + '" data-scn="' + f.path + '" data-fk="' + id + '">' +
        (f.unit ? '<span class="scn-unit">' + esc(f.unit) + '</span>' : '') + '</div>' +
        '<p class="scn-hint">' + esc(f.hint || '') + '</p></div>';
    }
    var F = M.SCENARIO_FIELD_BY_PATH;
    var hp = Number(s.enemyHp);
    var presets = D.ENEMIES.map(function (e) {
      var on = Math.abs(e.hp - hp) / Math.max(1, e.hp) < 0.005;
      return '<button type="button" class="chip-btn' + (on ? ' is-on' : '') + '" data-action="scn-enemy" data-id="' + esc(e.id) + '" data-fk="scn-enemy-' + esc(e.id) + '" title="' + esc(e.name + ' · ' + DL.fmtInt(e.hp) + ' HP') + '">' + esc(e.name.replace(/ \(L70\)| \(高层\)/, '')) + '</button>';
    }).join('');
    return '<div class="scn-panel">' +
      '<div class="scn-hero-row">' + rangeField(F.dist) + numField(F.enemyCount) + numField(F.duration) + '</div>' +
      '<div class="scn-field scn-hp"><div class="scn-label"><label for="scn-enemyHp">敌人 HP</label><span class="scn-val">' + esc(DL.fmtInt(s.enemyHp)) + '</span></div>' +
        '<div class="scn-ctl"><input class="num scn-num scn-num-wide" id="scn-enemyHp" type="number" inputmode="numeric" min="1000" max="100000000000" step="1000" value="' + esc(s.enemyHp) + '" data-scn="enemyHp" data-fk="scn-enemyHp">' +
        '<div class="scn-presets" role="group" aria-label="敌人 HP 预设">' + presets + '</div></div>' +
        '<p class="scn-hint">' + esc(F.enemyHp.hint) + '</p></div>' +
      '<div class="scn-grid-2">' + rangeField(F.vulnUptime) +
        '<div class="scn-field"><div class="scn-label"><label for="scn-takenMode">对敌模型</label></div><div class="scn-ctl"><select id="scn-takenMode" data-scn="takenMode" data-fk="scn-takenMode">' +
          F.takenMode.options.map(function (o) { return '<option value="' + o.value + '"' + (s.takenMode === o.value ? ' selected' : '') + '>' + esc(o.label) + '</option>'; }).join('') +
        '</select></div><p class="scn-hint">' + esc(F.takenMode.hint) + '</p></div>' +
      '</div>' +
      '<div class="scn-toggle-row">' +
        '<label class="switch"><input type="checkbox" data-scn="distGate" data-fk="scn-distGate"' + (s.distGate !== false ? ' checked' : '') + '><span class="switch-ui" aria-hidden="true"></span><span>距离与范围门控（几何）</span></label>' +
        '<span class="scn-toggle-hint">开：按 1.0.5 几何判定命中，超射程记 noTarget；关：<b>旧口径 · 不含距离与范围门控</b>，锁定当前距离输入。</span>' +
      '</div>' +
      '<div class="scn-toggle-row">' +
        '<label class="switch"><input type="checkbox" data-scn="enemyElite" data-fk="scn-enemyElite"' + (s.enemyElite ? ' checked' : '') + '><span class="switch-ui" aria-hidden="true"></span><span>精英 / Boss</span></label>' +
        '<span class="scn-toggle-hint">影响「对精英」条件伤与传奇精英条件；不改变播放器等级。</span>' +
      '</div>' +
      '<details class="scn-adv"><summary>' + icon('chevron') + ' 更多场景参数（护甲 / 魔抗 / 暴伤减免 / 健康·受伤·减速·定身覆盖率）</summary>' +
        '<div class="scn-grid-3">' + [F.enemyArmor, F.enemyMr, F.critDR].map(numField).join('') + '</div>' +
        '<div class="scn-grid-2">' + [F.enemySize, F.playerSize].map(numField).join('') + '</div>' +
        '<div class="scn-grid-2">' + [F.healthyUptime, F.injuredUptime, F.slowedUptime, F.immobilizedUptime].map(rangeField).join('') + '</div>' +
      '</details>' +
      '</div>';
  };

  /* ---------------- 指标卡 ---------------- */
  ui.metric = function (label, value, sub, opts) {
    opts = opts || {};
    return '<div class="metric' + (opts.tone ? ' metric-' + opts.tone : '') + '"' + (opts.title ? ' title="' + esc(opts.title) + '"' : '') + '>' +
      '<span class="metric-label">' + esc(label) + '</span>' +
      '<strong class="metric-value">' + value + '</strong>' +
      (sub ? '<span class="metric-sub">' + sub + '</span>' : '') + '</div>';
  };

  /* 周期结果摘要（方案中心 hero / 诊断总览共用） */
  ui.summaryCards = function (r) {
    if (!r) return '';
    var cls = DL.App.state.cls;
    var bd = r.breakdown || {};
    var totalCasts = 0, strongCasts = 0, basicCasts = 0, specialCasts = 0;
    Object.keys(bd).forEach(function (id) {
      var c = bd[id].casts || 0; totalCasts += c;
      var sk = M.skillDef(cls, id);
      if (sk && sk.type === 'basic') basicCasts += c;
      else if (sk && sk.type === 'strong') strongCasts += c;
      else specialCasts += c;
    });
    var castSub = '强力 ' + strongCasts + ' · 普攻 ' + basicCasts + ' · 特殊 ' + specialCasts;
    var noT = Object.keys(r.noTarget || {}).reduce(function (n, k) { return n + (r.noTarget[k] || 0); }, 0);
    var geomOn = !!(DL.App && DL.App.res && DL.App.res.cfg && DL.App.res.cfg.sim && DL.App.res.cfg.sim.active);
    var killTxt = r.killTime != null ? DL.fmtSec(r.killTime) : '未击杀';
    return '<div class="metrics-grid">' +
      ui.metric('周期总伤', DL.fmtWan(r.total), '<span title="精确值 ' + DL.fmtInt(r.total) + '">' + DL.fmtInt(r.total) + '</span>', { title: '整个模拟时长的期望总伤害' }) +
      ui.metric('每轮伤害', DL.fmtWan(r.dmgPerCycle), DL.fmtNum(r.perCyclePct, 1) + '% 武器伤害', { title: '一个技能循环的期望伤害' }) +
      ui.metric('轮转周期', DL.fmtNum(r.cycle, 3) + 's', '普攻间隔 ' + DL.fmtNum(r.basicInterval, 3) + 's', { title: 'gcd 0.75s 与普攻间隔约束下的循环长度' }) +
      ui.metric('施放次数', DL.fmtInt(totalCasts) + ' 次', castSub, { title: '模拟窗口内全部技能施放次数（含未命中）' }) +
      ui.metric('击杀时间', killTxt, r.kills ? ('击杀 ' + r.kills + ' 个') : (r.killTime == null ? '敌人 HP 未被击穿' : '击杀 1 个') , { title: '敌人 HP 被击穿所需时间；极高 HP 为木桩' }) +
      ui.metric('平均剩余法力', DL.fmtPct((r.avgMana || 0) * 100, 1), '蓝耗 ' + DL.fmtInt(r.manaSpent) + ' / 回蓝 ' + DL.fmtInt(r.manaGained), { title: '时间平均剩余法力占比；蓝耗与回蓝按模拟累计' }) +
      '<div class="metric' + (noT ? ' metric-warn' : '') + '" title="几何门控导致未命中的施放次数（noTarget）"><span class="metric-label">未命中施放</span><strong class="metric-value">' + (noT ? DL.fmtInt(noT) + ' 次' : (geomOn ? '0 次' : '未启用')) + '</strong><span class="metric-sub">' + (noT ? Object.keys(r.noTarget).map(function (id) { return M.skillName(DL.App.state.cls, id) + ' ' + r.noTarget[id]; }).join(' · ') : (geomOn ? '全部命中（当前距离与几何）' : '旧口径 · 不含距离与范围门控')) + '</span></div>' +
      '</div>';
  };

  /* 模拟距离摘要 */
  ui.simSummary = function (r, cfg) {
    if (!r || !cfg) return '';
    var g = (r.sim && r.sim.geom) || r.sim || {};
    var distTxt = (cfg.sim.dist == null) ? '旧口径 · 不含距离与范围门控' : DL.fmtDist(cfg.sim.dist);
    var sz = cfg.sim || {};
    return '<div class="sim-line"><span>' + icon('target') + ' 场景：' + distTxt + ' · ' + cfg.enemy.count + ' 敌 · ' + (cfg.enemy.elite ? '精英' : '普通') + ' · HP ' + M.fmtHp(cfg.enemy.hp) + ' · 时长 ' + cfg.duration + 's · 易伤 ' + Math.round((cfg.vulnUptime || 0) * 100) + '%' + (cfg.sim.dist == null ? '' : ' · 敌 r ' + DL.fmtNum(Number(sz.enemySize) || 0.5, 2) + 'm / 我 r ' + DL.fmtNum(Number(sz.playerSize) || 0.5, 2) + 'm（体型为假设）') + '</span></div>';
  };

  /* 顶部/页内锚点 chips */
  ui.anchors = function (items) {
    return '<nav class="anchors" aria-label="页内分区">' + items.map(function (it) {
      return '<a class="anchor" href="#' + esc(it.id) + '" data-scroll="' + esc(it.id) + '">' + esc(it.label) + '</a>';
    }).join('') + '</nav>';
  };
})();
