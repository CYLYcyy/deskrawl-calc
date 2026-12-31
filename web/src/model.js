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

  /* ============ 装备构筑（12 件） / 宝石 / 符文 / 仆从 ============ */
  var ELEMENT_KEYS = ['physical', 'fire', 'cold', 'lightning', 'poison', 'arcane'];
  var ELEMENT_LABELS = { physical: '物理', fire: '火焰', cold: '冰霜', lightning: '闪电', poison: '毒素', arcane: '奥术' };
  var TYPE_KEYS = ['basic', 'strong', 'special'];
  var TYPE_LABELS = { basic: '普攻', strong: '强力', special: '特殊' };
  /* 稀缺度档位一律从 truth/rarity.json 投影（D.RARITY）派生；web 不再手写档位表。 */
  var RARITY = D.RARITY || {};
  var RARITY_TIERS = (RARITY.equipment && RARITY.equipment.tiers) || {};
  var RARITY_KEYS = (RARITY.equipment && RARITY.equipment.order) || [];
  var MINION_RARITY_KEYS = (RARITY.minionGear && RARITY.minionGear.order) || [];
  var RARITY_ALIASES = RARITY.aliases || {};
  var RARITY_MAX_ROLL = RARITY.maxRoll;
  function canonRarity(r) { return (r != null && RARITY_ALIASES[r]) || r; }
  function rarityTier(r) { return RARITY_TIERS[canonRarity(r)] || null; }
  function rarityLabel(r) { var t = rarityTier(r); return (t && t.name) || String(r || ''); }
  function rarityCaps(r) {
    var t = rarityTier(r) || {};
    return { main: Number(t.main) || 0, secondary: Number(t.secondary) || 0, fixed: !!t.fixed, roll: t.roll || 'normal' };
  }
  function rarityDefaultRoll(r, fallback) {
    return rarityCaps(r).roll === 'max' ? RARITY_MAX_ROLL : (fallback != null ? fallback : 1);
  }
  var CLASS_ELEMENT = { warrior: 'physical', sorcerer: 'fire', hunter: 'poison', monk: 'physical' };
  var CLASS_BIT = { warrior: 1, sorcerer: 2, hunter: 4, monk: 8 };
  var MAIN_STAT_BY_CLASS = { warrior: 0, sorcerer: 2, hunter: 1, monk: 1 };
  var ELE_STAT = { physical: 23, fire: 24, cold: 25, lightning: 26, poison: 27, arcane: 28 };
  var EQ_DEFS = ((window.AffixMath && window.AffixMath.SLOT_ORDER_FULL) || [
    { key: 'weapon', slot: 1, name: '武器' }, { key: 'helm', slot: 2, name: '头盔' },
    { key: 'shoulder', slot: 10, name: '肩甲' }, { key: 'chest', slot: 3, name: '胸甲' },
    { key: 'gloves', slot: 9, name: '手套' }, { key: 'belt', slot: 6, name: '腰带' },
    { key: 'pants', slot: 4, name: '护腿' }, { key: 'boots', slot: 5, name: '靴子' },
    { key: 'neck', slot: 8, name: '项链' }, { key: 'ring1', slot: 7, name: '戒指 ①' },
    { key: 'ring2', slot: 7, name: '戒指 ②' }, { key: 'back', slot: 11, name: '披风' }
  ]).map(function (d) { return { key: d.key, slot: d.slot, name: d.name }; });
  var MIN_AFFIX = RARITY.equipment && RARITY.equipment.minAffix, MAX_SECONDARY = RARITY.equipment && RARITY.equipment.maxSecondary;
  var RUNE_SLOTS = 6;
  var RUNE_MAX_LEVEL = 6;

  function elementOf(cls) { return CLASS_ELEMENT[cls] || 'physical'; }
  function gearDef(key) {
    for (var i = 0; i < EQ_DEFS.length; i++) if (EQ_DEFS[i].key === key) return EQ_DEFS[i];
    return null;
  }
  function gearDefBySlot(slot) {
    for (var i = 0; i < EQ_DEFS.length; i++) if (EQ_DEFS[i].slot === +slot) return EQ_DEFS[i];
    return null;
  }
  function baseSlotName(name) { return String(name || '').replace(/\s*[①②]/g, ''); }
  function clampInt(v, min, max, def) {
    var n = Number(v);
    if (v === null || v === '' || v === undefined || !Number.isFinite(n)) return def;
    return Math.min(max, Math.max(min, Math.round(n)));
  }
  function clampNum(v, min, max, def) {
    var n = Number(v);
    if (v === null || v === '' || v === undefined || !Number.isFinite(n)) return def;
    return Math.min(max, Math.max(min, n));
  }
  function affixStat(v) {
    var n = Number(v);
    if (!Number.isFinite(n)) return null;
    n = Math.round(n);
    var AFm = window.AffixMath;
    if (AFm && AFm.PER_LEVEL && AFm.PER_LEVEL[n] == null) return null;
    return n;
  }
  function cleanAffixList(list, cap) {
    var out = [];
    (list || []).forEach(function (v) {
      var st = affixStat(v);
      if (st == null || out.indexOf(st) >= 0) return;
      if (out.length < cap) out.push(st);
    });
    return out;
  }
  function minionGearInfo(rarity) {
    var AFm = window.AffixMath;
    var table = (AFm && AFm.MINION_GEAR && AFm.MINION_GEAR.rarities) || {};
    var want = canonRarity(rarity);
    var rar = table[want] ? want : (MINION_RARITY_KEYS.indexOf('legendary') >= 0 ? 'legendary' : MINION_RARITY_KEYS[0]);
    var e = table[rar];
    var cap = typeof e === 'number' ? e : Number(e && e.affixes) || 0;
    return { rarity: rar, cap: cap, name: (e && e.name) || rarityLabel(rar), roll: (e && e.roll) || 'normal' };
  }
  function cleanMinionAffixes(list, cap) {
    var AFm = window.AffixMath;
    var pool = (AFm && AFm.MINION_POOL) || [];
    var out = [];
    (list || []).forEach(function (v) {
      var n = Math.round(Number(v));
      if (!Number.isFinite(n) || pool.indexOf(n) < 0 || out.indexOf(n) >= 0) return;
      if (out.length < cap) out.push(n);
    });
    return out;
  }
  function defaultMinionAffixes(cls, element, rarity) {
    var AFm = window.AffixMath;
    var info = minionGearInfo(rarity);
    var pool = (AFm && AFm.MINION_POOL) || [];
    var prefer = [MAIN_STAT_BY_CLASS[cls], ELE_STAT[element || elementOf(cls)], 5, 4, 65, 6, 3];
    var out = [];
    prefer.forEach(function (st) {
      if (out.length < info.cap && st != null && pool.indexOf(st) >= 0 && out.indexOf(st) < 0) out.push(st);
    });
    pool.forEach(function (st) { if (out.length < info.cap && out.indexOf(st) < 0) out.push(st); });
    return out;
  }
  function minionDefaults(cls, element) {
    var rar = (element === 'fire' || element === 'arcane') ? 'legendary' : 'legendary';
    return { rarity: rar, affixes: defaultMinionAffixes(cls, element, rar) };
  }
  function legendFitsItem(L, item, cls) {
    if (!L || !item) return false;
    if (baseSlotName(gearDefBySlot(item.slot) ? gearDefBySlot(item.slot).name : '') !== L.slot) return false;
    if (!(!L.cls || !L.cls.length || L.cls.indexOf(cls) >= 0)) return false;
    if (item.slot === 11) return false;
    if (item.rarity === 'divine' || item.rarity === 'ancientDivine') return false;
    return true;
  }
  function makeFullGear(cls, element, type, ilvl, rarity, roll) {
    var AFm = window.AffixMath;
    if (!AFm || typeof AFm.buildFullGear !== 'function') return null;
    try {
      var res = AFm.buildFullGear(ilvl, rarity, cls, element, type, roll);
      return res && res.gearBuild ? res.gearBuild : null;
    } catch (e) { return null; }
  }
  function gearValue(stat, rarity, ilvl, roll) {
    var AFm = window.AffixMath;
    if (!AFm || typeof AFm.affixValue !== 'function') return 0;
    var rar = canonRarity(rarity) || 'legendary';
    try { return AFm.affixValue(ilvl, rar, stat, roll); } catch (e) { return 0; }
  }
  function legendarySlotsFor(id) {
    var L = legendaryById(id);
    if (!L) return [];
    return EQ_DEFS.filter(function (d) { return baseSlotName(d.name) === L.slot; });
  }
  /* 把一串传奇重新穿回对应部位（与旧 web attachLegs 同口径）；返回实际写入数 */
  function attachLegs(gb, ids) {
    if (!gb || !Array.isArray(gb.slots)) return 0;
    var cls = gb.classKey || 'sorcerer', used = {}, n = 0;
    (ids || []).forEach(function (id) {
      var L = legendaryById(id);
      if (!L) return;
      var cap = L.slot === '戒指' ? 2 : 1;
      if ((used[L.slot] || 0) >= cap) return;
      var cands = EQ_DEFS.filter(function (d) { return baseSlotName(d.name) === L.slot; });
      var hit = cands.map(function (d) { return gb.slots.filter(function (s) { return s && s.key === d.key; })[0]; })
        .filter(function (s) { return s && !s.leg && s.slot !== 11 && s.rarity !== 'divine' && s.rarity !== 'ancientDivine'; })[0];
      if (!hit) return;
      hit.leg = L.id; used[L.slot] = (used[L.slot] || 0) + 1; n++;
    });
    return n;
  }
  function assignLegendToBuild(gb, id, cls) {
    var L = legendaryById(id);
    if (!L || !gb || !Array.isArray(gb.slots)) return false;
    cls = cls || gb.classKey || 'sorcerer';
    if (L.cls && L.cls.length && L.cls.indexOf(cls) < 0) return false;
    var cands = legendarySlotsFor(id).map(function (d) { return gb.slots.filter(function (s) { return s && s.key === d.key; })[0]; }).filter(Boolean);
    if (cands.some(function (s) { return s.leg === id; })) return true;
    var cap = L.slot === '戒指' ? 2 : 1;
    var used = cands.filter(function (s) { return !!s.leg; });
    if (used.length >= cap) {
      var rep = used.filter(function (s) { return s.rarity !== 'divine' && s.rarity !== 'ancientDivine' && s.slot !== 11; })[0];
      if (!rep) return false;
      rep.leg = '';
    }
    attachLegs(gb, [id]);
    return cands.some(function (s) { return s.leg === id; });
  }
  function deriveLegs(gb, cls) {
    if (!gb || !Array.isArray(gb.slots)) return [];
    cls = cls || gb.classKey || 'sorcerer';
    if (window.Engine && typeof window.Engine.deriveLegendaries === 'function') {
      try { return window.Engine.deriveLegendaries(gb, cls) || []; } catch (e) { /* fall through */ }
    }
    var out = [], used = {};
    gb.slots.forEach(function (s) {
      if (!s || !s.leg || s.none) return;
      var L = legendaryById(s.leg);
      if (!L || !legendFitsItem(L, s, cls)) return;
      if ((s.main || []).length + (s.secondary || []).length === 0) return;
      var cap = L.slot === '戒指' ? 2 : 1;
      if ((used[L.slot] || 0) >= cap || out.indexOf(L.id) >= 0) return;
      used[L.slot] = (used[L.slot] || 0) + 1; out.push(L.id);
    });
    return out;
  }
  function syncLegendaries(state) {
    if (!state) return [];
    if (state.gearBuild) state.legendaries = deriveLegs(state.gearBuild, state.cls);
    return state.legendaries || [];
  }
  /* 逐词条掷骰系数（游戏：每词条独立 0.85–1.15；远古/黑雾满掷 1.15） */
  function cleanRollList(raw, len, fallback) {
    var arr = Array.isArray(raw) ? raw : [], out = [];
    for (var i = 0; i < len; i++) out.push(clampNum(arr[i], 0.1, 5, fallback == null ? 1 : fallback));
    return out;
  }
  function randomRoll() { return 0.85 + Math.random() * 0.30; }
  function defaultRollOfItem(item) {
    return rarityCaps(item && item.rarity).roll === 'max' ? RARITY_MAX_ROLL : ((item && item.roll != null) ? item.roll : 1);
  }
  function rollOrRandom(rarity, value) {
    if (rarityCaps(rarity).roll === 'max') return RARITY_MAX_ROLL;
    return value != null ? clampNum(value, 0.1, 5, 1) : randomRoll();
  }
  function itemSocketsFor(item) {
    var G = D.GEMS || {};
    var cap = (G.SLOT_CAP || {})[(item && item.slot) || 0] || 0;
    if (!item || item.sockets == null) return cap;
    return Math.max(0, Math.min(cap, Math.round(Number(item.sockets) || 0)));
  }
  function syncRolls(item, kind, list) {
    var field = kind === 'secondary' ? 'secondaryRolls' : 'mainRolls';
    var def = rarityCaps(item.rarity).roll === 'max' ? RARITY_MAX_ROLL : (item.roll != null ? item.roll : 1);
    var old = (kind === 'secondary' ? item.secondary : item.main) || [];
    var oldR = Array.isArray(item[field]) ? item[field] : [];
    item[field] = (list || []).map(function (st) {
      var i = old.indexOf(st);
      return i >= 0 && oldR[i] != null ? oldR[i] : def;
    });
  }
  function sanitizeGearBuild(raw, cls, element, primaryType) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.slots) || !raw.slots.length) return null;
    var rawBase = canonRarity(raw.rarity);
    var baseRar = RARITY_KEYS.indexOf(rawBase) >= 0 ? rawBase : (raw.blackMist ? 'blackMist' : (raw.ancient ? 'ancientLegendary' : 'legendary'));
    var baseIlvl = clampInt(raw.ilvl, 1, 2000, 700);
    var baseRoll = clampNum(raw.roll, 0.1, 5, 1);
    var slots = [], seen = {};
    raw.slots.forEach(function (s) {
      if (!s || typeof s !== 'object') return;
      var def = s.key ? gearDef(s.key) : null;
      if (!def && s.slot != null) def = gearDefBySlot(s.slot);
      if (!def) return;
      if (seen[def.key]) return;
      seen[def.key] = 1;
      /* 旧档可能用 legendary + ancient/blackMist 旗标；归一到 canonical 档位，旗标信息不丢。 */
      var rawSlot = canonRarity(s.rarity);
      if (s.blackMist) rawSlot = 'blackMist';
      else if (s.ancient && (!rawSlot || rawSlot === 'legendary')) rawSlot = 'ancientLegendary';
      var rar = RARITY_KEYS.indexOf(rawSlot) >= 0 ? rawSlot : baseRar;
      var caps = rarityCaps(rar);
      var maxed = caps.roll === 'max';
      var itemRoll = maxed ? RARITY_MAX_ROLL : clampNum(s.roll, 0.1, 5, baseRoll);
      var main = cleanAffixList(s.main, caps.main);
      var secondary = cleanAffixList(s.secondary, caps.fixed ? 0 : caps.secondary);
      var mainRolls = cleanRollList(s.mainRolls, main.length, itemRoll);
      var secondaryRolls = cleanRollList(s.secondaryRolls, secondary.length, itemRoll);
      if (maxed) {
        mainRolls = mainRolls.map(function () { return RARITY_MAX_ROLL; });
        secondaryRolls = secondaryRolls.map(function () { return RARITY_MAX_ROLL; });
      }
      var sockCap = (D.GEMS && D.GEMS.SLOT_CAP && D.GEMS.SLOT_CAP[def.slot]) || 0;
      var sockets = s.sockets == null ? undefined : Math.max(0, Math.min(sockCap, Math.round(Number(s.sockets) || 0)));
      var it = {
        key: def.key, slot: def.slot, rarity: rar,
        ilvl: clampInt(s.ilvl, 1, 2000, baseIlvl),
        roll: itemRoll,
        main: main,
        secondary: secondary,
        mainRolls: mainRolls,
        secondaryRolls: secondaryRolls,
        none: !!s.none
      };
      if (sockets !== undefined) it.sockets = sockets;
      if (caps.fixed) {
        if (typeof s.divineId === 'string' && s.divineId) it.divineId = s.divineId;
        it.main = cleanAffixList(s.main, caps.main); it.secondary = []; it.mainRolls = cleanRollList([], it.main.length, itemRoll); it.secondaryRolls = [];
      } else if (typeof s.divineId === 'string' && s.divineId) {
        it.divineId = s.divineId;
      }
      if (typeof s.leg === 'string' && s.leg) {
        var L = legendaryById(s.leg);
        if (legendFitsItem(L, it, cls)) it.leg = s.leg;
      }
      if (s.base && typeof s.base === 'object') {
        if (def.slot === 1) {
          var bd = {}, dmg = Number(s.base.damage), spd = Number(s.base.speed);
          if (Number.isFinite(dmg) && dmg > 0) bd.damage = Math.min(1e7, dmg);
          if (Number.isFinite(spd) && spd > 0) bd.speed = Math.min(10, spd);
          if (bd.damage != null || bd.speed != null) it.base = bd;
        } else {
          var ar = Number(s.base.armor);
          if (Number.isFinite(ar) && ar > 0) it.base = { armor: Math.min(1e7, ar) };
        }
      }
      slots.push(it);
    });
    if (!slots.length) return null;
    return {
      name: typeof raw.name === 'string' ? raw.name.slice(0, 80) : ('装备构筑 · ' + (D.CLASSES[cls] ? D.CLASSES[cls].name : cls)),
      ilvl: baseIlvl, rarity: baseRar, roll: baseRoll,
      classKey: cls, element: ELEMENT_KEYS.indexOf(element) >= 0 ? element : elementOf(cls),
      primaryType: TYPE_KEYS.indexOf(primaryType) >= 0 ? primaryType : 'strong',
      slots: slots
    };
  }
  /* 宝石按「装备 key」存（两枚戒指各自独立）；每件上限 = 该件 sockets。
     旧存档的数字槽位键在这里迁到该槽第一件有孔的穿着件；无 gearBuild 时保留旧数字行为。 */
  function sanitizeGems(raw, gearBuild) {
    var G = D.GEMS || {}, out = {};
    if (!raw || typeof raw !== 'object') return out;
    var caps = G.SLOT_CAP || {};
    var items = (gearBuild && Array.isArray(gearBuild.slots))
      ? gearBuild.slots.filter(function (s) { return s && !s.none; }) : null;
    var byKey = {}, bySlot = {};
    (items || []).forEach(function (it) {
      if (it.key) byKey[it.key] = it;
      if (it.slot != null) (bySlot[it.slot] = bySlot[it.slot] || []).push(it);
    });
    function put(outKey, rawList, cap) {
      if (!(cap > 0) || !Array.isArray(rawList)) return;
      var clean = [];
      rawList.forEach(function (g) {
        if (clean.length >= cap || !g || !G.FAMILIES || !G.FAMILIES[g.fam]) return;
        clean.push({ fam: g.fam, lv: clampInt(g.lv, 1, (G.GRADES || []).length || 7, 1) });
      });
      if (clean.length) out[outKey] = clean;
    }
    Object.keys(raw).forEach(function (sk) {
      if (!Array.isArray(raw[sk])) return;
      if (byKey[sk]) { put(sk, raw[sk], itemSocketsFor(byKey[sk])); return; }
      if (!/^\d+$/.test(sk)) return;
      var slot = parseInt(sk, 10);
      if (!(slot >= 1 && slot <= 12)) return;
      if (!items) { put(String(slot), raw[sk], caps[slot] || 0); return; }
      var list = bySlot[slot] || [], target = null;
      for (var i = 0; i < list.length; i++) if (itemSocketsFor(list[i]) > 0) { target = list[i]; break; }
      if (target) put(target.key || String(slot), raw[sk], itemSocketsFor(target));
    });
    return out;
  }
  function setGem(state, key, index, fam, lv) {
    var G = D.GEMS || {};
    key = String(key);
    var it = null;
    if (state.gearBuild && Array.isArray(state.gearBuild.slots)) {
      state.gearBuild.slots.forEach(function (s) { if (s && (s.key === key || String(s.slot) === key)) it = it || s; });
    }
    var cap;
    if (it) cap = itemSocketsFor(it);
    else {
      cap = (G.SLOT_CAP || {})[key] || 0;
      if (!cap && state.gearBuild && Array.isArray(state.gearBuild.slots)) {
        state.gearBuild.slots.forEach(function (s) {
          if (s && s.key === key) cap = itemSocketsFor(s);
        });
      }
    }
    if (!cap) return false;
    if (!state.gems || typeof state.gems !== 'object') state.gems = {};
    var arr = Array.isArray(state.gems[key]) ? state.gems[key].slice() : [];
    index = Math.max(0, Math.min(cap - 1, Math.round(Number(index) || 0)));
    if (!fam) {
      arr.splice(index, 1);
    } else {
      if (!G.FAMILIES || !G.FAMILIES[fam]) return false;
      var g = { fam: fam, lv: clampInt(lv, 1, (G.GRADES || []).length || 7, 1) };
      if (index < arr.length) arr[index] = g; else arr.push(g);
    }
    arr = arr.filter(Boolean).slice(0, cap);
    if (arr.length) state.gems[key] = arr; else delete state.gems[key];
    return true;
  }
  function gemFamilyName(fam) {
    var G = D.GEMS || {};
    return (G.FAMILIES && G.FAMILIES[fam] && G.FAMILIES[fam].name) || fam || '—';
  }
  function gemGradeLabel(lv) {
    var G = D.GEMS || {}, g = (G.GRADES || [])[(+lv || 1) - 1];
    return g ? (g.prefix || ('' + g.lv)) : ('Lv' + lv);
  }
  function gemEffectText(slot, fam, lv) {
    var G = D.GEMS || {}, f = G.FAMILIES && G.FAMILIES[fam];
    if (!f) return '';
    var type = (G.SLOT_TYPE || {})[slot], idx = Math.min((G.GRADES || []).length, Math.max(1, +lv || 1)) - 1;
    if (type === 'weapon') return (ELEMENT_LABELS[f.element] || f.element) + '伤害 +' + DL.fmtNum((G.GRADES[idx] || {}).weapon * 100 || 0, 1) + '%';
    if (type === 'armor' && f.armor) return (f.armor.name || '') + ' +' + DL.fmtNum((f.armor.values || [])[idx] * (f.armor.isPct ? 100 : 1) || 0, 1) + (f.armor.isPct ? '%' : '');
    if (type === 'accessory' && f.accessory) return (f.accessory.name || '') + ' +' + DL.fmtNum((f.accessory.values || [])[idx] * 100 || 0, 1) + '%';
    return '';
  }
  function runeData() { return window.RuneData || null; }
  function runeById(id) {
    var R = runeData();
    if (!R || !R.RUNES) return null;
    for (var i = 0; i < R.RUNES.length; i++) if (R.RUNES[i].id === id) return R.RUNES[i];
    return null;
  }
  function classRunes(cls) {
    var R = runeData();
    if (!R || !R.RUNES) return [];
    var bit = CLASS_BIT[cls] || 0;
    return R.RUNES.filter(function (r) { return r.cls === bit || r.cls === 15; });
  }
  function runeClassAllowed(rune, cls) {
    if (!rune) return false;
    var bit = CLASS_BIT[cls] || 0;
    return rune.cls === bit || rune.cls === 15;
  }
  function sanitizeRuneSlots(raw, cls) {
    var out = [];
    for (var i = 0; i < RUNE_SLOTS; i++) {
      var s = Array.isArray(raw) ? raw[i] : null;
      if (!s || typeof s !== 'object' || !s.id) { out.push(null); continue; }
      var r = runeById(s.id);
      if (!r || !runeClassAllowed(r, cls)) { out.push(null); continue; }
      if (out.some(function (x) { return x && x.id === s.id; })) { out.push(null); continue; }
      out.push({ id: s.id, level: clampInt(s.level, 1, RUNE_MAX_LEVEL, 1) });
    }
    return out;
  }
  function setRuneSlot(state, index, id, level) {
    index = Math.round(Number(index));
    if (!(index >= 0 && index < RUNE_SLOTS)) return false;
    if (!Array.isArray(state.runeSlots)) state.runeSlots = [null, null, null, null, null, null];
    while (state.runeSlots.length < RUNE_SLOTS) state.runeSlots.push(null);
    if (!id) {
      state.runeSlots[index] = null;
    } else {
      var r = runeById(id);
      if (!r || !runeClassAllowed(r, state.cls)) return false;
      for (var i = 0; i < state.runeSlots.length; i++) {
        if (i !== index && state.runeSlots[i] && state.runeSlots[i].id === id) return false;
      }
      state.runeSlots[index] = { id: id, level: clampInt(level, 1, RUNE_MAX_LEVEL, 1) };
    }
    state.equippedSets = setsFromRunes(state.runeSlots);
    return true;
  }
  function runeList(state) {
    var out = [];
    (state && state.runeSlots || []).forEach(function (s) {
      if (s && s.id && runeById(s.id)) out.push({ id: s.id, level: clampInt(s.level, 1, RUNE_MAX_LEVEL, 1) });
    });
    return out;
  }
  function setsFromRunes(slots) {
    var R = runeData(), out = [], by = {};
    if (!R || !R.SETS) return out;
    (slots || []).forEach(function (s) {
      if (!s || !s.id) return;
      var r = runeById(s.id);
      if (!r || !r.setId) return;
      if (by[r.setId] == null) { by[r.setId] = out.length; out.push({ setId: r.setId, count: 0 }); }
      out[by[r.setId]].count++;
    });
    return out;
  }
  function runeSetName(setId) {
    var R = runeData();
    var list = (R && R.SETS) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === setId || list[i].setId === setId) return list[i].name || setId;
    return setId;
  }
  function runeTypeLabel(type) {
    var tier = RARITY.runes && RARITY.runes.tiers && RARITY.runes.tiers[type];
    return (tier && (tier.groupLabel || tier.label)) || type || '符文';
  }
  function minionById(id) {
    var list = D.MINIONS || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function synergyOptions() {
    var MD = window.MinionData;
    return (MD && Array.isArray(MD.PASSIVES)) ? MD.PASSIVES : [];
  }
  function sanitizeMinionSynergy(raw) {
    if (!raw || typeof raw !== 'object' || !raw.slave) return null;
    var stat = Number(raw.stat), hit = null;
    synergyOptions().forEach(function (p) { if (!hit && p.slave === raw.slave && Number(p.stat) === stat) hit = p; });
    if (!hit) return null;
    return { slave: raw.slave, stat: stat };
  }
  function setMinionId(state, id) {
    id = id || '';
    if (id && !minionById(id)) return false;
    if ((state.minionId || '') !== id) {
      state.minionId = id;
      state.minionSynergy = null;
    }
    return true;
  }
  function setMinionLevel(state, lv) { state.minionLevel = clampInt(lv, 1, 10, 10); return true; }
  function setMinionReins(state, on) { state.minionReins = !!on; return true; }
  function setMinionSynergy(state, slave, stat) {
    if (!slave) { state.minionSynergy = null; return true; }
    var n = sanitizeMinionSynergy({ slave: slave, stat: stat });
    if (!n) return false;
    state.minionSynergy = n; return true;
  }
  function sanitizeMinionGear(raw, cls, element) {
    if (!raw || typeof raw !== 'object') return null;
    var sl = Array.isArray(raw.slots) ? raw.slots[0] : raw;
    if (!sl || typeof sl !== 'object') return null;
    var info = minionGearInfo(raw.rarity || sl.rarity);
    var ilvl = clampInt(sl.ilvl != null ? sl.ilvl : raw.ilvl, 1, 2000, 700);
    var roll = info.roll === 'max' ? RARITY_MAX_ROLL : clampNum(sl.roll != null ? sl.roll : raw.roll, 0.1, 5, 1);
    var affixes = cleanMinionAffixes(sl.affixes || sl.main || raw.affixes, info.cap);
    if (!affixes.length) affixes = defaultMinionAffixes(cls, element, info.rarity);
    var rawRolls = Array.isArray(sl.affixRolls) ? sl.affixRolls : (Array.isArray(raw.affixRolls) ? raw.affixRolls : []);
    var maxed = info.roll === 'max';
    var affixRolls = affixes.map(function (_, i) {
      return maxed ? RARITY_MAX_ROLL : clampNum(rawRolls[i], 0.1, 5, roll);
    });
    return {
      name: typeof raw.name === 'string' ? raw.name.slice(0, 80) : '仆从装备',
      minion: true, classKey: cls, ilvl: ilvl, rarity: info.rarity, roll: roll,
      slots: [{ minion: true, rarity: info.rarity, ilvl: ilvl, roll: roll, affixes: affixes, affixRolls: affixRolls }]
    };
  }
  function generateMinionGear(state, opts) {
    opts = opts || {};
    var info = minionGearInfo(opts.rarity || (state.minionGearBuild && state.minionGearBuild.rarity));
    var ilvl = clampInt(opts.ilvl != null ? opts.ilvl : (state.minionGearBuild && state.minionGearBuild.ilvl), 1, 2000, 700);
    var maxed = info.roll === 'max';
    var fixedRoll = opts.roll != null ? clampNum(opts.roll, 0.1, 5, 1) : null;
    var roll = maxed ? RARITY_MAX_ROLL : (fixedRoll != null ? fixedRoll : 1);
    var affixes = Array.isArray(opts.affixes) ? cleanMinionAffixes(opts.affixes, info.cap) : defaultMinionAffixes(state.cls, state.element || elementOf(state.cls), info.rarity);
    if (!affixes.length) affixes = defaultMinionAffixes(state.cls, state.element || elementOf(state.cls), info.rarity);
    var affixRolls = affixes.map(function () { return maxed ? RARITY_MAX_ROLL : (fixedRoll != null ? fixedRoll : randomRoll()); });
    state.minionGearBuild = {
      name: '仆从装备', minion: true, classKey: state.cls, ilvl: ilvl, rarity: info.rarity, roll: roll,
      slots: [{ minion: true, rarity: info.rarity, ilvl: ilvl, roll: roll, affixes: affixes, affixRolls: affixRolls }]
    };
    return state.minionGearBuild;
  }
  function clearMinionGear(state) { state.minionGearBuild = null; return true; }
  /* 同步仆从装备词条与逐条掷骰：同 stat 保留旧 roll，新 stat 用整件 roll 兜底；满掷档一律 1.15。 */
  function syncMinionRolls(it, list) {
    var oldA = Array.isArray(it.affixes) ? it.affixes : [];
    var oldR = Array.isArray(it.affixRolls) ? it.affixRolls : [];
    var maxed = minionGearInfo(it.rarity).roll === 'max';
    var def = maxed ? RARITY_MAX_ROLL : (it.roll != null ? it.roll : 1);
    it.affixes = (list || []).slice();
    it.affixRolls = it.affixes.map(function (st, i) {
      if (maxed) return RARITY_MAX_ROLL;
      if (st === oldA[i] && oldR[i] != null) return clampNum(oldR[i], 0.1, 5, def);
      var j = oldA.indexOf(st);
      return j >= 0 && oldR[j] != null ? clampNum(oldR[j], 0.1, 5, def) : def;
    });
  }
  function setMinionGear(state, patch) {
    patch = patch || {};
    var g = state.minionGearBuild;
    if (!g || !Array.isArray(g.slots) || !g.slots[0]) return null;
    var it = g.slots[0];
    if (!Array.isArray(it.affixRolls) || it.affixRolls.length !== (it.affixes || []).length) syncMinionRolls(it, it.affixes || []);
    if (patch.rarity != null) {
      var info = minionGearInfo(patch.rarity);
      it.rarity = info.rarity; g.rarity = info.rarity;
      if (info.roll === 'max') { it.roll = RARITY_MAX_ROLL; g.roll = RARITY_MAX_ROLL; }
      var list = (it.affixes || []).slice(0, info.cap);
      if (!list.length) list = defaultMinionAffixes(state.cls, state.element || elementOf(state.cls), info.rarity);
      syncMinionRolls(it, list);
    }
    if (patch.ilvl != null) { it.ilvl = clampInt(patch.ilvl, 1, 2000, 700); g.ilvl = it.ilvl; }
    if (patch.roll != null) {
      var minfo = minionGearInfo(it.rarity);
      it.roll = minfo.roll === 'max' ? RARITY_MAX_ROLL : clampNum(patch.roll, 0.1, 5, 1); g.roll = it.roll;
      it.affixRolls = (it.affixes || []).map(function () { return it.roll; });
    }
    if (Array.isArray(patch.affixes)) syncMinionRolls(it, cleanMinionAffixes(patch.affixes, minionGearInfo(it.rarity).cap));
    if (patch.reroll) {
      var maxed = minionGearInfo(it.rarity).roll === 'max';
      var fresh = defaultMinionAffixes(state.cls, state.element || elementOf(state.cls), it.rarity);
      it.affixes = fresh;
      it.affixRolls = fresh.map(function () { return maxed ? RARITY_MAX_ROLL : randomRoll(); });
    }
    return g;
  }
  function setMinionAffix(state, index, stat) {
    var g = state.minionGearBuild;
    if (!g || !g.slots || !g.slots[0]) return false;
    var it = g.slots[0], cap = minionGearInfo(it.rarity).cap;
    var arr = (it.affixes || []).slice();
    index = Math.round(Number(index));
    if (!(index >= 0 && index < arr.length)) return false;
    if (stat === '' || stat == null) { arr.splice(index, 1); }
    else {
      var st = Math.round(Number(stat)), AFm = window.AffixMath;
      if (!Number.isFinite(st) || !AFm || (AFm.MINION_POOL || []).indexOf(st) < 0) return false;
      for (var i = 0; i < arr.length; i++) if (i !== index && arr[i] === st) return false;
      arr[index] = st;
    }
    syncMinionRolls(it, cleanMinionAffixes(arr, cap)); return true;
  }
  function addMinionAffix(state, stat) {
    var g = state.minionGearBuild;
    if (!g || !g.slots || !g.slots[0]) return false;
    var it = g.slots[0], cap = minionGearInfo(it.rarity).cap;
    var arr = (it.affixes || []).slice();
    var st = Math.round(Number(stat)), AFm = window.AffixMath;
    if (arr.length >= cap || !Number.isFinite(st) || !AFm || (AFm.MINION_POOL || []).indexOf(st) < 0 || arr.indexOf(st) >= 0) return false;
    arr.push(st); syncMinionRolls(it, arr); return true;
  }
  function removeMinionAffix(state, index) {
    var g = state.minionGearBuild;
    if (!g || !g.slots || !g.slots[0]) return false;
    var it = g.slots[0];
    var arr = (it.affixes || []).slice();
    index = Math.round(Number(index));
    if (!(index >= 0 && index < arr.length)) return false;
    arr.splice(index, 1); syncMinionRolls(it, arr); return true;
  }
  function setMinionAffixRoll(state, index, roll) {
    var g = state.minionGearBuild;
    if (!g || !g.slots || !g.slots[0]) return false;
    var it = g.slots[0], arr = it.affixes || [];
    index = Math.round(Number(index));
    if (!(index >= 0 && index < arr.length)) return false;
    var maxed = minionGearInfo(it.rarity).roll === 'max';
    if (!Array.isArray(it.affixRolls)) it.affixRolls = arr.map(function () { return it.roll != null ? it.roll : 1; });
    it.affixRolls[index] = maxed ? RARITY_MAX_ROLL : clampNum(roll, 0.1, 5, 0.85);
    return true;
  }
  function gearIssues(state) {
    if (!state || !state.gearBuild || !window.Engine || typeof window.Engine.gearIssues !== 'function') return [];
    try { return window.Engine.gearIssues(state.gearBuild, state.cls) || []; } catch (e) { return []; }
  }
  function gearPools(cls, key) {
    var out = { main: [], secondary: [] };
    var AFm = window.AffixMath, def = gearDef(key);
    if (!def || !AFm || !AFm.SLOT_POOLS) return out;
    var pool = AFm.SLOT_POOLS[def.slot];
    if (!pool) return out;
    var cbit = CLASS_BIT[cls] || 0, ex = AFm.CLASS_EXCLUDE || {};
    out.main = pool.filter(function (st) { return !(cbit && ex[st] && (ex[st] & cbit)); });
    out.secondary = (pool.secondary || []).slice();
    return out;
  }
  function gearPoolsDetail(cls, key) {
    var AFm = window.AffixMath, def = gearDef(key), out = { main: [], secondary: [] };
    if (!def || !AFm || !AFm.SLOT_POOLS_DETAIL) return out;
    var d = AFm.SLOT_POOLS_DETAIL[def.slot];
    if (!d) return out;
    var cbit = CLASS_BIT[cls] || 0, ex = AFm.CLASS_EXCLUDE || {};
    function row(st) {
      var r = d[st] || {};
      return { stat: st, name: gearAffixName(st), pct: isPctStat(st), value: gearValue(st, 'legendary', 700, 1) };
    }
    (d.main || []).forEach(function (st) { if (!(cbit && ex[st] && (ex[st] & cbit))) out.main.push(row(st)); });
    (d.secondary || []).forEach(function (st) { out.secondary.push(row(st)); });
    return out;
  }
  function gearAffixName(stat) {
    var AFm = window.AffixMath;
    return (AFm && AFm.STAT_NAMES && AFm.STAT_NAMES[stat]) || ('词条 ' + stat);
  }
  function isPctStat(stat) {
    var AFm = window.AffixMath;
    return !!(AFm && AFm.PERCENT_STATS && AFm.PERCENT_STATS.has && AFm.PERCENT_STATS.has(+stat));
  }
  function formatAffixValue(stat, val) {
    if (!Number.isFinite(val)) return '—';
    var pct = isPctStat(stat);
    var abs = Math.abs(val);
    var txt = abs >= 100 ? String(Math.round(abs)) : abs.toFixed(abs >= 10 ? 1 : 2).replace(/\.?0+$/, '');
    return '+' + txt + (pct ? '%' : '');
  }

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
  /* 裸面板（装备之外的基础值）：与引擎 BASE_GEAR 同口径。
     面板为「含装备的总面板」（如配置 A 内置总面板）时，生成 gearBuild 前要先重置成它，
     否则面板 + 12 件词条会双算装备属性（旧 web 的 eqInit 同样先 basePanel()）。 */
  function bareGear() {
    var g = blankGear();
    var b = (typeof window !== 'undefined' && window.Engine && window.Engine.BASE_GEAR) || null;
    if (!b) return g;
    ['weaponDamage', 'flat', 'dps', 'speed', 'as', 'main', 'cc', 'cd', 'all', 'dot', 'manaMax', 'regen', 'costRed', 'cdr'].forEach(function (k) {
      if (b[k] !== undefined) g[k] = b[k];
    });
    ['eleBonus', 'typeBonus', 'vsBonus'].forEach(function (k) {
      if (!b[k]) return;
      Object.keys(g[k]).forEach(function (x) { if (typeof b[k][x] === 'number') g[k][x] = b[k][x]; });
    });
    /* 与 normalizeState 的字段夹取对齐，保证「刷新恢复」后状态不变：
       - weaponDamage：引擎对 <=0 与 null 同走「DPS÷速度」兜底，存 0（面板字段 min=0，不会丢值）；
       - manaMax：引擎下限 50、面板字段 min 50，存 50 而不是 0，否则刷新后被夹成 50 造成漂移。 */
    g.weaponDamage = 0;
    g.manaMax = Math.max(50, g.manaMax || 0);
    return g;
  }
  function samePanel(a, b) {
    if (!a || !b) return false;
    var keys = ['weaponDamage', 'flat', 'dps', 'speed', 'as', 'main', 'cc', 'cd', 'all', 'dot', 'manaMax', 'regen', 'manaOnKill', 'costRed', 'cdr'];
    for (var i = 0; i < keys.length; i++) {
      if (Math.abs(Number(a[keys[i]] || 0) - Number(b[keys[i]] || 0)) > 1e-6) return false;
    }
    var maps = ['eleBonus', 'typeBonus', 'vsBonus'];
    for (var m = 0; m < maps.length; m++) {
      var ma = a[maps[m]] || {}, mb = b[maps[m]] || {};
      var names = Object.keys(mb);
      for (var n = 0; n < names.length; n++) {
        if (Math.abs(Number(ma[names[n]] || 0) - Number(mb[names[n]] || 0)) > 1e-6) return false;
      }
    }
    return true;
  }
  /* 面板是否「裸面板」（不含装备贡献）：与空白模板或引擎 BASE_GEAR 同值即视为裸面板。
     返回 false 说明当前面板是含装备的总面板——生成 gearBuild 会双算，需先重置。 */
  function panelIsBare(gear) {
    if (!gear) return true;
    if (samePanel(gear, blankGear())) return true;
    if (typeof window !== 'undefined' && window.Engine && window.Engine.BASE_GEAR && samePanel(gear, bareGear())) return true;
    return false;
  }

  /* ============ 场景字段 ============ */
  var SCENARIO_FIELDS = [
    { path: 'dist', label: '距离', unit: 'm', min: 0, max: 15, step: 0.5, kind: 'range', hint: '玩家 ↔ 敌人 XZ 距离，驱动技能几何门控（射程 / 半径）；关闭「距离门控」后不参与判定' },
    { path: 'distGate', label: '距离门控', kind: 'toggle', hint: '开：按 1.0.5 几何门控判定每次施放是否命中（1.1×射程 / 半径）；关：旧口径，不含距离与范围门控（不产生 noTarget）' },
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
    { path: 'immobilizedUptime', label: '定身覆盖率', unit: '%', min: 0, max: 100, step: 1, kind: 'range', hint: '目标被定身 / 控制的时间占比' },
    { path: 'enemySize', label: '敌人碰撞半径', unit: 'm', min: 0, max: 2, step: 0.1, kind: 'number', hint: '几何门控用：命中判定 d ≤ 1.1×(Range + 敌r + 我r)。真源未读出读数，0.5 为假设占位' },
    { path: 'playerSize', label: '玩家碰撞半径', unit: 'm', min: 0, max: 2, step: 0.1, kind: 'number', hint: '几何门控用；真源未读出读数，0.5 为假设占位' }
  ];
  var SCENARIO_FIELD_BY_PATH = {};
  SCENARIO_FIELDS.forEach(function (f) { SCENARIO_FIELD_BY_PATH[f.path] = f; });

  function defaultScenario() {
    return {
      dist: 8, distGate: true, enemyCount: 1, enemyHp: 3000000000, duration: 60, vulnUptime: 45, takenMode: 'multiplicative',
      enemyElite: true, enemyArmor: 0, enemyMr: 0, critDR: 0,
      healthyUptime: 20, injuredUptime: 20, slowedUptime: 0, immobilizedUptime: 0,
      enemySize: 0.5, playerSize: 0.5
    };
  }

  /* ============ 配置 A · 70 级燃爆法师（内置示例） ============ */
  var CONFIG_A = {
    v: 2,
    name: '配置A · 70级燃爆法师',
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
      dist: 8, distGate: true, enemyCount: 1, enemyHp: 3000000000, duration: 60, vulnUptime: 45, takenMode: 'multiplicative',
      enemyElite: true, enemyArmor: 0, enemyMr: 0, critDR: 0,
      healthyUptime: 20, injuredUptime: 20, slowedUptime: 0, immobilizedUptime: 0,
      enemySize: 0.5, playerSize: 0.5
    }
  };

  function presetA() { return normalizeState(clone(CONFIG_A)); }

  function blankTemplate(cls) {
    cls = CLASS_KEYS.indexOf(cls) >= 0 ? cls : 'sorcerer';
    var c = D.CLASSES[cls];
    var s = {
      v: 2, name: '空白模板 · ' + c.name, cls: cls, gear: blankGear(),
      element: elementOf(cls), primaryType: 'strong',
      gearBuild: null, gems: {}, runeSlots: [null, null, null, null, null, null], equippedSets: [],
      minionId: '', minionLevel: 10, minionReins: false, minionSynergy: null, minionGearBuild: null,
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
    state.element = elementOf(cls);
    state.primaryType = 'strong';
    state.gearBuild = null;
    state.gems = {};
    state.runeSlots = [null, null, null, null, null, null];
    state.equippedSets = [];
    state.minionSynergy = null;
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
    if (state.gearBuild && Array.isArray(state.gearBuild.slots)) {
      if (on) {
        if (!assignLegendToBuild(state.gearBuild, id, state.cls)) return false;
      } else {
        state.gearBuild.slots.forEach(function (s) { if (s && s.leg === id) s.leg = ''; });
      }
      syncLegendaries(state);
      return on;
    }
    if (on && i < 0) state.legendaries.push(id);
    else if (!on && i >= 0) state.legendaries.splice(i, 1);
    return on;
  }
  var CONF_META = {
    modeled: { label: '已建模', cls: 'ok', title: '效果已折算进引擎模拟' },
    official: { label: '官方口径', cls: 'accent', title: '按官方描述口径折算，未做实机校准' },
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
      /* distGate 开且 dist 有值 → 进几何门控；distGate 关或 dist 为空/未启用 → sim.dist=null（旧口径，引擎以 simDist != null 判 active） */
      sim: { dist: (sc.distGate !== false && sc.dist !== null && sc.dist !== undefined && sc.dist !== '' && Number.isFinite(Number(sc.dist))) ? Math.max(0, Number(sc.dist)) : null, enemySize: Math.max(0, numOr(sc.enemySize, 0.5)), playerSize: Math.max(0, numOr(sc.playerSize, 0.5)) }
    };
    /* 装备构筑：12 件可编辑装备；有 gearBuild 时面板为角色裸面板，装备词条由引擎叠加 */
    if (state.gearBuild && Array.isArray(state.gearBuild.slots) && state.gearBuild.slots.length) {
      cfg.gearBuild = clone(state.gearBuild);
      cfg.element = ELEMENT_KEYS.indexOf(state.element) >= 0 ? state.element : elementOf(state.cls);
      cfg.primaryType = TYPE_KEYS.indexOf(state.primaryType) >= 0 ? state.primaryType : 'strong';
      if (ELEMENT_KEYS.indexOf(state.gearBuild.element) >= 0) cfg.element = state.gearBuild.element;
      if (TYPE_KEYS.indexOf(state.gearBuild.primaryType) >= 0) cfg.primaryType = state.gearBuild.primaryType;
    }
    var gems = sanitizeGems(state.gems, state.gearBuild);
    if (Object.keys(gems).length) cfg.gems = gems;
    var runes = runeList(state);
    if (runes.length) {
      cfg.runes = runes;
      cfg.equippedSets = clone(setsFromRunes(state.runeSlots));
    }
    if (state.minionId && minionById(state.minionId)) {
      cfg.minionId = state.minionId;
      cfg.minionLevel = clampInt(state.minionLevel, 1, 10, 10);
      cfg.minionReins = !!state.minionReins;
      if (state.minionSynergy && state.minionSynergy.slave) cfg.minionSynergy = clone(state.minionSynergy);
      if (state.minionGearBuild) cfg.minionGearBuild = clone(state.minionGearBuild);
    }
    return cfg;
  }

  /* 场景摘要文案 */
  function scenarioTags(state) {
    var s = state.scenario, out = [];
    out.push((s.distGate === false ? '旧口径 · 无距离门控' : fmtDist(s.dist)) + ' · ' + (s.enemyCount || 1) + ' 敌 · ' + fmtHp(s.enemyHp));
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
    /* 归一化后再比对：置入新字段（gearBuild.element/primaryType、runeSlots 等）时键序可能不同，
       直接 JSON.stringify 会把「同一状态」误报为有改动；normalizeState 产出稳定字段序。 */
    a = normalizeState(a);
    b = normalizeState(b);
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
    if (JSON.stringify(a.gearBuild || null) !== JSON.stringify(b.gearBuild || null)) {
      if (!a.gearBuild || !b.gearBuild) out.push({ kind: 'build', text: (a.gearBuild ? '清除' : '生成') + '装备构筑（' + EQ_DEFS.length + ' 件）' });
      else {
        var changed = [];
        EQ_DEFS.forEach(function (d) {
          var ia = (a.gearBuild.slots || []).filter(function (s) { return s && s.key === d.key; })[0];
          var ib = (b.gearBuild.slots || []).filter(function (s) { return s && s.key === d.key; })[0];
          if (JSON.stringify(ia || null) !== JSON.stringify(ib || null)) changed.push(d.name);
        });
        out.push({ kind: 'build', text: '装备构筑：' + (changed.length ? changed.join('、') + ' 有改动' : '词条 / 参数已变化') });
      }
    }
    if (JSON.stringify(a.gems || {}) !== JSON.stringify(b.gems || {})) out.push({ kind: 'gem', text: '宝石配置已变化' });
    if (JSON.stringify(a.runeSlots || []) !== JSON.stringify(b.runeSlots || [])) {
      var rl = [];
      for (var ri = 0; ri < RUNE_SLOTS; ri++) {
        var ra = (a.runeSlots || [])[ri], rb = (b.runeSlots || [])[ri];
        if (JSON.stringify(ra || null) !== JSON.stringify(rb || null)) {
          var rna = ra && ra.id ? ((runeById(ra.id) || {}).name || ra.id) : '空';
          var rnb = rb && rb.id ? ((runeById(rb.id) || {}).name || rb.id) : '空';
          rl.push('符文 ' + (ri + 1) + '：' + rna + ' → ' + rnb);
        }
      }
      out.push({ kind: 'rune', text: rl.length ? rl.join('；') : '符文配置已变化' });
    }
    if ((a.minionId || '') !== (b.minionId || '')) {
      var ma = minionById(a.minionId), mb = minionById(b.minionId);
      out.push({ kind: 'minion', text: '仆从：' + (ma ? ma.name : '无') + ' → ' + (mb ? mb.name : '无') });
    } else if (a.minionId && JSON.stringify([a.minionLevel, a.minionReins, a.minionSynergy, a.minionGearBuild]) !== JSON.stringify([b.minionLevel, b.minionReins, b.minionSynergy, b.minionGearBuild])) {
      out.push({ kind: 'minion', text: '仆从配置已变化' });
    }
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
    /* 装备构筑 / 宝石 / 符文 / 仆从 */
    out.element = ELEMENT_KEYS.indexOf(raw.element) >= 0 ? raw.element : elementOf(cls);
    out.primaryType = TYPE_KEYS.indexOf(raw.primaryType) >= 0 ? raw.primaryType : 'strong';
    out.gearBuild = sanitizeGearBuild(raw.gearBuild, cls, out.element, out.primaryType);
    if (out.gearBuild) {
      out.element = out.gearBuild.element;
      out.primaryType = out.gearBuild.primaryType;
      out.legendaries = deriveLegs(out.gearBuild, cls);
    }
    out.gems = sanitizeGems(raw.gems, out.gearBuild);
    out.runeSlots = sanitizeRuneSlots(raw.runeSlots, cls);
    out.equippedSets = setsFromRunes(out.runeSlots);
    out.minionId = (raw.minionId && minionById(raw.minionId)) ? raw.minionId : '';
    out.minionLevel = clampInt(raw.minionLevel, 1, 10, out.minionLevel);
    out.minionReins = raw.minionReins !== undefined ? !!raw.minionReins : out.minionReins;
    out.minionSynergy = out.minionId ? sanitizeMinionSynergy(raw.minionSynergy) : null;
    out.minionGearBuild = out.minionId ? sanitizeMinionGear(raw.minionGearBuild, cls, out.element) : null;
    /* scenario */
    out.scenario = defaultScenario();
    var rawScn = raw.scenario || {};
    if (Object.prototype.hasOwnProperty.call(rawScn, 'dist') && (rawScn.dist == null || rawScn.dist === '') && rawScn.distGate === undefined) out.scenario.distGate = false;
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
  /* 方案库读取统一入口：取快照 → normalizeState（旧存档缺 gearBuild/gems/runeSlots/minion 字段时自动兜底） */
  function loadPlan(id) {
    var rec = listPlans().filter(function (r) { return r.id === id; })[0];
    if (!rec || !rec.state) return null;
    return normalizeState(clone(rec.state));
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
  function gearItem(state, key) {
    var gb = state && state.gearBuild;
    if (!gb || !Array.isArray(gb.slots)) return null;
    for (var i = 0; i < gb.slots.length; i++) if (gb.slots[i] && gb.slots[i].key === key) return gb.slots[i];
    return null;
  }
  function generateGearBuild(state, opts) {
    opts = opts || {};
    if (!state || !state.cls) return null;
    var cls = state.cls;
    var element = ELEMENT_KEYS.indexOf(opts.element) >= 0 ? opts.element : (ELEMENT_KEYS.indexOf(state.element) >= 0 ? state.element : elementOf(cls));
    var type = TYPE_KEYS.indexOf(opts.primaryType) >= 0 ? opts.primaryType : (TYPE_KEYS.indexOf(state.primaryType) >= 0 ? state.primaryType : 'strong');
    var ilvl = clampInt(opts.ilvl, 1, 2000, 700);
    var optRar = canonRarity(opts.rarity);
    var rarity = RARITY_KEYS.indexOf(optRar) >= 0 ? optRar : 'legendary';
    var maxed = rarityCaps(rarity).roll === 'max';
    var fixedRoll = opts.roll != null && opts.roll !== '' ? clampNum(opts.roll, 0.1, 5, 1) : null;
    var roll = maxed ? RARITY_MAX_ROLL : (fixedRoll != null ? fixedRoll : 1);
    // 不传 opts.roll 时按游戏规则逐词条独立随机（0.85–1.15），基础值/孔位/武器速度也各自随机
    var gb = makeFullGear(cls, element, type, ilvl, rarity, maxed ? RARITY_MAX_ROLL : fixedRoll);
    if (!gb) return null;
    gb.name = '整套装备 · ' + ((D.CLASSES[cls] || {}).name || cls);
    gb.classKey = cls; gb.element = element; gb.primaryType = type; gb.ilvl = ilvl; gb.rarity = rarity; gb.roll = roll;
    gb.slots.forEach(function (it) { it.ilvl = ilvl; it.none = false; });
    attachLegs(gb, opts.legs != null ? opts.legs : (state.legendaries || []));
    state.gearBuild = gb;
    state.element = element;
    state.primaryType = type;
    syncLegendaries(state);
    return gb;
  }
  function clearGearBuild(state) {
    state.gearBuild = null;
    state.legendaries = [];
    state.equippedSets = state.equippedSets || [];
    return state;
  }
  function applyItemLeg(state, item, legId) {
    var gb = state.gearBuild;
    if (!gb || !item) return false;
    legId = legId || '';
    if (legId) {
      var L = legendaryById(legId);
      if (!L || !legendFitsItem(L, item, state.cls)) return false;
      gb.slots.forEach(function (s) { if (s && s !== item && s.leg === legId) s.leg = ''; });
      item.leg = legId;
    } else {
      item.leg = '';
    }
    syncLegendaries(state);
    return true;
  }
  function setGearLeg(state, key, legId) {
    var item = gearItem(state, key);
    if (!item) return false;
    return applyItemLeg(state, item, legId || '');
  }
  function setGearNone(state, key, on) {
    var item = gearItem(state, key);
    if (!item) return null;
    item.none = !!on;
    syncLegendaries(state);
    return item;
  }
  function rebuildGearItem(state, item, next) {
    var gb = state.gearBuild;
    if (!gb || !item) return false;
    var cls = state.cls;
    var element = ELEMENT_KEYS.indexOf(gb.element) >= 0 ? gb.element : elementOf(cls);
    var type = TYPE_KEYS.indexOf(gb.primaryType) >= 0 ? gb.primaryType : 'strong';
    var nextRar = canonRarity(next.rarity);
    if (RARITY_KEYS.indexOf(nextRar) < 0) return false;
    var nextCaps = rarityCaps(nextRar);
    var maxed = nextCaps.roll === 'max';
    var nextRoll = maxed ? RARITY_MAX_ROLL : next.roll;
    // 重掷本件：非满掷档逐词条随机；改稀有度/装等时按既有整件系数重建
    var rollArg = next.reroll && !maxed ? null : nextRoll;
    var fresh = makeFullGear(cls, element, type, next.ilvl, nextRar, rollArg);
    var fs = fresh && fresh.slots.filter(function (s) { return s.key === item.key; })[0];
    if (!fs) return false;
    item.rarity = nextRar;
    item.ilvl = next.ilvl;
    item.roll = fs.roll != null ? fs.roll : nextRoll;
    item.main = (fs.main || []).slice();
    item.secondary = (fs.secondary || []).slice();
    item.mainRolls = (fs.mainRolls || []).slice();
    item.secondaryRolls = (fs.secondaryRolls || []).slice();
    if (fs.base && typeof fs.base === 'object') item.base = clone(fs.base); else delete item.base;
    if (fs.sockets != null) item.sockets = fs.sockets; else delete item.sockets;
    if (fs.divineId) item.divineId = fs.divineId; else delete item.divineId;
    if (nextRar === 'blackMist') item.blackMist = true; else delete item.blackMist;
    if (nextRar === 'ancientLegendary') item.ancient = true; else delete item.ancient;
    if (nextRar === 'divine' || nextRar === 'ancientDivine' || item.slot === 11) item.leg = '';
    return true;
  }
  function applyItemBase(item, base) {
    var out = {};
    if (base && typeof base === 'object') {
      if (item.slot === 1) {
        var d = Number(base.damage), sp = Number(base.speed);
        if (base.damage !== '' && base.damage != null && Number.isFinite(d) && d > 0) out.damage = Math.min(1e7, d);
        if (base.speed !== '' && base.speed != null && Number.isFinite(sp) && sp > 0) out.speed = Math.min(10, sp);
      } else {
        var a = Number(base.armor);
        if (base.armor !== '' && base.armor != null && Number.isFinite(a) && a > 0) out.armor = Math.min(1e7, a);
      }
    }
    if (out.damage != null || out.speed != null || out.armor != null) item.base = out;
    else delete item.base;
    return item;
  }
  function setGearItem(state, key, patch) {
    patch = patch || {};
    var gb = state && state.gearBuild;
    if (!gb || !Array.isArray(gb.slots)) return null;
    var item = gearItem(state, key);
    if (!item) return null;
    var curIlvl = item.ilvl != null ? item.ilvl : (gb.ilvl != null ? gb.ilvl : 700);
    var curRoll = item.roll != null ? item.roll : (gb.roll != null ? gb.roll : 1);
    var patchRar = canonRarity(patch.rarity);
    var rarity = RARITY_KEYS.indexOf(patchRar) >= 0 ? patchRar : canonRarity(item.rarity);
    var ilvl = patch.ilvl != null ? clampInt(patch.ilvl, 1, 2000, curIlvl) : curIlvl;
    var caps = rarityCaps(rarity);
    var roll = caps.roll === 'max' ? RARITY_MAX_ROLL
      : (patch.roll != null ? clampNum(patch.roll, 0.1, 5, curRoll)
        : (rarity !== item.rarity ? rarityDefaultRoll(rarity, curRoll) : curRoll));
    var needRebuild = rarity !== item.rarity || ilvl !== curIlvl || roll !== curRoll || !!patch.reroll;
    if (needRebuild) {
      if (!rebuildGearItem(state, item, { rarity: rarity, ilvl: ilvl, roll: roll, reroll: !!patch.reroll })) return null;
      if (!Array.isArray(patch.main) && !Array.isArray(patch.secondary)) {
        // 重建后的 rolls/base/sockets 已随 fs 写入；这里只兜底旧数据
      }
    }
    if (Array.isArray(patch.main)) {
      var nextMain = cleanAffixList(patch.main, caps.main);
      syncRolls(item, 'main', nextMain);
      item.main = nextMain;
    }
    if (Array.isArray(patch.secondary)) {
      var nextSub = cleanAffixList(patch.secondary, caps.fixed ? 0 : caps.secondary);
      syncRolls(item, 'secondary', nextSub);
      item.secondary = nextSub;
    }
    if (patch.none !== undefined) item.none = !!patch.none;
    if (patch.base !== undefined) applyItemBase(item, patch.base);
    if (patch.leg !== undefined) {
      if (patch.leg === '' || patch.leg == null) item.leg = '';
      else if (!applyItemLeg(state, item, patch.leg)) return null;
    }
    syncLegendaries(state);
    return item;
  }
  function setGearRarity(state, key, rarity) { return setGearItem(state, key, { rarity: rarity }); }
  function setGearIlvl(state, key, ilvl) { return setGearItem(state, key, { ilvl: ilvl }); }
  function setGearRoll(state, key, roll) { return setGearItem(state, key, { roll: roll }); }
  function rerollGearItem(state, key) { return setGearItem(state, key, { reroll: true }); }
  function gearAffixList(item, kind) { return (kind === 'secondary' ? item.secondary : item.main) || []; }
  function gearAffixRolls(item, kind, len) {
    var field = kind === 'secondary' ? 'secondaryRolls' : 'mainRolls';
    var old = Array.isArray(item[field]) ? item[field] : [];
    var def = defaultRollOfItem(item), out = [];
    for (var i = 0; i < len; i++) out.push(clampNum(old[i], 0.1, 5, def));
    return out;
  }
  function commitGearAffixes(item, kind, list, rolls) {
    if (kind === 'secondary') { item.secondary = list; item.secondaryRolls = rolls; }
    else { item.main = list; item.mainRolls = rolls; }
  }
  function setAffix(state, key, kind, index, stat) {
    var item = gearItem(state, key);
    if (!item) return false;
    kind = kind === 'secondary' ? 'secondary' : 'main';
    var arr = gearAffixList(item, kind).slice();
    if (!Array.isArray(kind === 'main' ? item.main : item.secondary)) return false;
    index = Math.round(Number(index));
    if (!(index >= 0 && index < arr.length)) return false;
    var rolls = gearAffixRolls(item, kind, arr.length);
    if (stat === '' || stat == null) {
      arr.splice(index, 1); rolls.splice(index, 1);
      commitGearAffixes(item, kind, arr, rolls);
      syncLegendaries(state);
      return true;
    }
    var st = affixStat(stat);
    if (st == null) return false;
    var pools = gearPools(state.cls, key), allow = kind === 'main' ? pools.main : pools.secondary;
    if (allow.indexOf(st) < 0) return false;
    for (var i = 0; i < arr.length; i++) if (i !== index && arr[i] === st) return false;
    arr[index] = st;
    // 原位换词条：沿用该位置的掷骰系数（同一条装备槽位的随机值）
    commitGearAffixes(item, kind, arr, rolls);
    syncLegendaries(state);
    return true;
  }
  function addAffix(state, key, kind, stat) {
    var item = gearItem(state, key);
    if (!item) return false;
    kind = kind === 'secondary' ? 'secondary' : 'main';
    var arr = gearAffixList(item, kind).slice();
    if (!Array.isArray(kind === 'main' ? item.main : item.secondary)) return false;
    var caps = rarityCaps(item.rarity);
    if (caps.fixed) return false;
    var cap = kind === 'main' ? caps.main : caps.secondary;
    if (arr.length >= cap) return false;
    var st = affixStat(stat);
    if (st == null || arr.indexOf(st) >= 0) return false;
    var pools = gearPools(state.cls, key), allow = kind === 'main' ? pools.main : pools.secondary;
    if (allow.indexOf(st) < 0) return false;
    var rolls = gearAffixRolls(item, kind, arr.length);
    arr.push(st);
    rolls.push(rarityCaps(item.rarity).roll === 'max' ? RARITY_MAX_ROLL : 1);
    commitGearAffixes(item, kind, arr, rolls);
    syncLegendaries(state);
    return true;
  }
  function removeAffix(state, key, kind, index) {
    var item = gearItem(state, key);
    if (!item) return false;
    kind = kind === 'secondary' ? 'secondary' : 'main';
    var arr = gearAffixList(item, kind).slice();
    index = Math.round(Number(index));
    if (!(index >= 0 && index < arr.length)) return false;
    var rolls = gearAffixRolls(item, kind, arr.length);
    arr.splice(index, 1); rolls.splice(index, 1);
    commitGearAffixes(item, kind, arr, rolls);
    syncLegendaries(state);
    return true;
  }
  function setGearAffixRoll(state, key, kind, index, roll) {
    var item = gearItem(state, key);
    if (!item) return false;
    kind = kind === 'secondary' ? 'secondary' : 'main';
    var arr = gearAffixList(item, kind);
    index = Math.round(Number(index));
    if (!(index >= 0 && index < arr.length)) return false;
    var maxed = rarityCaps(item.rarity).roll === 'max';
    var rolls = gearAffixRolls(item, kind, arr.length);
    rolls[index] = maxed ? RARITY_MAX_ROLL : clampNum(roll, 0.1, 5, 0.85);
    commitGearAffixes(item, kind, arr.slice(), rolls);
    return true;
  }
  function setGearBase(state, key, field, value) {
    var item = gearItem(state, key);
    if (!item) return false;
    var base = clone(item.base || {});
    if (value === '' || value == null) delete base[field];
    else {
      var n = Number(value);
      if (!Number.isFinite(n) || n <= 0) delete base[field]; else base[field] = n;
    }
    if (item.slot === 1) {
      if (base.damage != null && base.speed == null) { /* 只覆盖伤害时保留速度空 */ }
    } else {
      base = base.armor != null ? { armor: base.armor } : {};
    }
    applyItemBase(item, base);
    return true;
  }
  function minionGearItem(state) {
    var g = state && state.minionGearBuild;
    return g && Array.isArray(g.slots) ? g.slots[0] : null;
  }
  /* 把外部引擎 cfg（bridge 内存 / 存档导入）写回方案：只替换角色数据，场景口径保留 prev */
  function stateFromCfg(cfg, prevState) {
    var prev = prevState && typeof prevState === 'object' ? prevState : null;
    if (!cfg || typeof cfg !== 'object') return prev ? normalizeState(clone(prev)) : blankTemplate('sorcerer');
    var raw = prev ? clone(prev) : blankTemplate(cfg.classKey || 'sorcerer');
    if (CLASS_KEYS.indexOf(cfg.classKey) >= 0) raw.cls = cfg.classKey;
    if (cfg.gear && typeof cfg.gear === 'object') raw.gear = clone(cfg.gear);
    // bridge 的 cfgFromMemory / cfgFromSave 返回 skills=skillsSeen（数组，无槽位信息）；数组不是槽对象，保留当前技能栏
    if (cfg.skills && typeof cfg.skills === 'object' && !Array.isArray(cfg.skills)) raw.skills = clone(cfg.skills);
    if (cfg.skillLevels && typeof cfg.skillLevels === 'object') raw.skillLevels = clone(cfg.skillLevels);
    if (cfg.talents && typeof cfg.talents === 'object') raw.talents = clone(cfg.talents);
    if (Array.isArray(cfg.legendaries)) raw.legendaries = clone(cfg.legendaries);
    else if (!cfg.gearBuild) raw.legendaries = [];
    raw.gearBuild = cfg.gearBuild ? clone(cfg.gearBuild) : null;
    if (cfg.gearBuild) {
      raw.element = cfg.element || cfg.gearBuild.element || elementOf(raw.cls);
      raw.primaryType = cfg.primaryType || cfg.gearBuild.primaryType || 'strong';
    }
    raw.gems = cfg.gems ? clone(cfg.gems) : {};
    var slots = [null, null, null, null, null, null];
    if (Array.isArray(cfg.runes)) cfg.runes.forEach(function (r, i) { if (i < RUNE_SLOTS && r && r.id) slots[i] = { id: r.id, level: r.level }; });
    raw.runeSlots = slots;
    raw.equippedSets = setsFromRunes(slots);
    raw.minionId = cfg.minionId || '';
    raw.minionLevel = cfg.minionLevel != null ? cfg.minionLevel : (raw.minionLevel != null ? raw.minionLevel : 10);
    raw.minionReins = cfg.minionReins != null ? !!cfg.minionReins : !!raw.minionReins;
    raw.minionSynergy = cfg.minionSynergy ? clone(cfg.minionSynergy) : null;
    raw.minionGearBuild = cfg.minionGearBuild ? clone(cfg.minionGearBuild) : null;
    if (prev && prev.scenario) raw.scenario = clone(prev.scenario);
    if (prev && prev.name) raw.name = prev.name;
    return normalizeState(raw);
  }

  DL.model = {
    CLASS_KEYS: CLASS_KEYS,
    TALENT_CAP: TALENT_CAP,
    EXCLUSIVE_ROWS: EXCLUSIVE_ROWS,
    MAX_SKILL_LEVEL: MAX_SKILL_LEVEL,
    MIN_SKILL_LEVEL: MIN_SKILL_LEVEL,
    GEAR_GROUPS: GEAR_GROUPS,
    GEAR_FIELDS: GEAR_FIELDS,
    MIN_AFFIX: MIN_AFFIX,
    MAX_SECONDARY: MAX_SECONDARY,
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
    loadPlan: loadPlan,
    overwritePlan: overwritePlan,
    deletePlan: deletePlan,
    exportPayload: exportPayload,
    importPayload: importPayload,
    /* 装备构筑 / 宝石 / 符文 / 仆从 */
    ELEMENT_KEYS: ELEMENT_KEYS, ELEMENT_LABELS: ELEMENT_LABELS, TYPE_KEYS: TYPE_KEYS, TYPE_LABELS: TYPE_LABELS,
    RARITY_KEYS: RARITY_KEYS, MINION_RARITY_KEYS: MINION_RARITY_KEYS, RARITY_MAX_ROLL: RARITY_MAX_ROLL,
    canonRarity: canonRarity, rarityTier: rarityTier, rarityLabel: rarityLabel, rarityCaps: rarityCaps, rarityDefaultRoll: rarityDefaultRoll,
    EQ_DEFS: EQ_DEFS, RUNE_SLOTS: RUNE_SLOTS, RUNE_MAX_LEVEL: RUNE_MAX_LEVEL,
    gearDef: gearDef, gearDefBySlot: gearDefBySlot, elementOf: elementOf,
    gearItem: gearItem, generateGearBuild: generateGearBuild, clearGearBuild: clearGearBuild,
    bareGear: bareGear, panelIsBare: panelIsBare,
    attachLegs: attachLegs, syncLegendaries: syncLegendaries, gearIssues: gearIssues,
    setGearItem: setGearItem, setGearLeg: setGearLeg, setGearNone: setGearNone, setGearRarity: setGearRarity,
    setGearIlvl: setGearIlvl, setGearRoll: setGearRoll, rerollGearItem: rerollGearItem,
    setAffix: setAffix, addAffix: addAffix, removeAffix: removeAffix, setGearBase: setGearBase, setGearAffixRoll: setGearAffixRoll, rerollGearAffix: setGearAffixRoll,
    gearPools: gearPools, gearPoolsDetail: gearPoolsDetail, gearAffixName: gearAffixName, isPctStat: isPctStat,
    gearValue: gearValue, formatAffixValue: formatAffixValue, itemSocketsFor: itemSocketsFor, gearAffixRolls: gearAffixRolls,
    sanitizeGems: sanitizeGems, setGem: setGem, gemFamilyName: gemFamilyName, gemGradeLabel: gemGradeLabel, gemEffectText: gemEffectText,
    runeData: runeData, runeById: runeById, classRunes: classRunes, runeList: runeList, setsFromRunes: setsFromRunes,
    runeSetName: runeSetName, runeTypeLabel: runeTypeLabel, sanitizeRuneSlots: sanitizeRuneSlots, setRuneSlot: setRuneSlot,
    minionById: minionById, synergyOptions: synergyOptions, sanitizeMinionSynergy: sanitizeMinionSynergy,
    setMinionId: setMinionId, setMinionLevel: setMinionLevel, setMinionReins: setMinionReins, setMinionSynergy: setMinionSynergy,
    sanitizeMinionGear: sanitizeMinionGear, generateMinionGear: generateMinionGear, clearMinionGear: clearMinionGear,
    setMinionGear: setMinionGear, setMinionAffix: setMinionAffix, addMinionAffix: addMinionAffix, removeMinionAffix: removeMinionAffix, setMinionAffixRoll: setMinionAffixRoll,
    minionGearItem: minionGearItem, minionGearInfo: minionGearInfo, defaultMinionAffixes: defaultMinionAffixes,
    stateFromCfg: stateFromCfg
  };
})();
