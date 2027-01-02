#!/usr/bin/env node
/**
 * check-truth-schema.mjs —— truth/*.json 结构自洽校验（只守结构，不抄真源）
 *
 * 原则：具体数值、条数、实例 pathid、掉落/地图/成长表的字面量只活在 truth/；
 * 门禁只检查「字段齐全、引用闭合、汇总与自身条目一致、关键结构约束成立」。
 * 游戏补丁带来的数值变化由 flow ingest 的 SO 对拍/更新暴露，不靠在这里手抄第二份。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, 'truth', p), 'utf8'));
const errors = [];
const check = (cond, msg) => { if (!cond) errors.push(msg); };
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => typeof v === 'string' && v.trim().length > 0;

function section(name, fn) {
  const before = errors.length;
  try { fn(); } catch (e) { errors.push(name + ' 解析/校验异常：' + (e && e.message ? e.message : e)); }
  if (errors.length === before) console.log('  ok   ' + name);
}

/* ---------- stat-registry + mechanics ---------- */
section('stat-registry / mechanics', () => {
  const reg = readJson('stat-registry.json');
  const mech = readJson('mechanics.json');
  check(reg.meta && reg.meta.layer === 'L0', 'stat-registry: meta.layer 应为 L0');
  check(Array.isArray(reg.stats) && reg.stats.length > 0, 'stat-registry: stats 为空');
  check(reg.meta && reg.meta.count === reg.stats.length, 'stat-registry: meta.count 应等于 stats.length');
  const CHAINS = ['base', 'multA', 'crit', 'cond', 'type', 'dot', 'rotation', 'defense', 'economy'];
  const EVIDENCE = new Set((readJson('claims.json').meta?.grades) || []);
  check(EVIDENCE.size > 0, 'claims: meta.grades 为空（证据等级清单应在 truth/claims.json 定义）');
  const seen = new Set();
  for (const s of reg.stats || []) {
    for (const k of ['stat', 'name', 'zh', 'chain', 'evidence', 'note']) check(s[k] !== undefined && s[k] !== '', 'stat-registry: 编号 ' + s.stat + ' 缺字段 ' + k);
    check(Number.isInteger(s.stat) && s.stat >= 0, 'stat-registry: 非法 stat 编号 ' + s.stat);
    check(!seen.has(s.stat), 'stat-registry: 编号重复 ' + s.stat);
    seen.add(s.stat);
    check(CHAINS.includes(s.chain), 'stat-registry: 编号 ' + s.stat + ' chain 非法 ' + s.chain);
    check(EVIDENCE.has(s.evidence), 'stat-registry: 编号 ' + s.stat + ' evidence 非法 ' + s.evidence);
  }
  for (let i = 0; i < (reg.stats || []).length; i++) check(seen.has(i), 'stat-registry: 缺编号 ' + i + '（StatType 必须从 0 连续）');

  check(Array.isArray(mech.groups) && mech.groups.length > 0, 'mechanics: groups 为空');
  const ids = new Map();
  for (const g of mech.groups || []) {
    check(str(g.group) || str(g.id) || str(g.name), 'mechanics: 分组缺名称');
    for (const e of g.entries || []) {
      check(str(e.id), 'mechanics: 条目缺 id');
      check(!ids.has(e.id), 'mechanics: 重复 id ' + e.id);
      ids.set(e.id, e);
    }
  }
  const CROSS = [
    ['LC.MAXLV', 'GC.ACTIVE.MAXLV'], ['LC.DIFF.NIGHTMARE.HP', 'GC.ACTIVE.NM.HP'], ['LC.DIFF.NIGHTMARE.DMG', 'GC.ACTIVE.NM.DMG'],
    ['LC.GROWTH.HP.0_30', 'GC.ACTIVE.GROWTH.1'], ['LC.GROWTH.HP.31_50', 'GC.ACTIVE.GROWTH.2'], ['LC.GROWTH.HP.51_70', 'GC.ACTIVE.GROWTH.3'],
  ];
  for (const [a, b] of CROSS) {
    if (!ids.has(a) || !ids.has(b)) { errors.push('mechanics: 跨组引用缺 ' + a + ' / ' + b); continue; }
    const va = ids.get(a).值, vb = ids.get(b).值;
    const same = isNum(va) && isNum(vb) ? Math.abs(va - vb) < 1e-9 : String(va).trim() === String(vb).trim();
    check(same, 'mechanics: 跨组不一致 ' + a + '=' + va + ' ≠ ' + b + '=' + vb);
  }
});

/* ---------- loot ---------- */
section('loot', () => {
  const L = readJson('loot.json');
  check(L.meta && str(L.meta.instance && L.meta.instance.name), 'loot: 缺 meta.instance');
  check(!/Beta/i.test(String(L.meta && L.meta.instance && L.meta.instance.name)), 'loot: 实例不能取 Beta');
  check(Array.isArray(L.dropSettings) && L.dropSettings.length > 0, 'loot: dropSettings 为空');
  const fields = new Set();
  for (const d of L.dropSettings || []) {
    check(str(d.字段) && !fields.has(d.字段), 'loot: dropSettings 字段缺失或重复');
    fields.add(d.字段);
    const v = d.值 || {};
    for (const k of ['MinLootVector', 'MaxLootVector']) {
      const vec = v[k];
      if (!isObj(vec)) { errors.push('loot: ' + d.字段 + ' 缺 ' + k); continue; }
      const parts = Object.values(vec);
      check(parts.length > 0 && parts.every(isNum), 'loot: ' + d.字段 + '.' + k + ' 向量值非数字');
      const sum = parts.reduce((a, b) => a + b, 0);
      check(Math.abs(sum - 100) <= 0.5, 'loot: ' + d.字段 + '.' + k + ' 向量和=' + sum.toFixed(3) + '，应约 100');
    }
    check(Number.isInteger(v.RollAttempts) && v.RollAttempts >= 1, 'loot: ' + d.字段 + '.RollAttempts 非正整数');
  }
  check(Array.isArray(L.globals) && L.globals.length > 0, 'loot: globals 为空');
  for (const g of L.globals || []) check(str(g.字段) && g.值 !== undefined, 'loot: global 条目缺字段/值');
  check(Array.isArray(L.betaDiff) && L.betaDiff.length > 0, 'loot: betaDiff 应记录正式与 Beta 的差异');
  for (const x of L.betaDiff || []) check(str(x.字段), 'loot: betaDiff 条目缺字段');
});

/* ---------- status-effects ---------- */
section('status-effects', () => {
  const j = readJson('status-effects.json');
  const lists = ['shields', 'immune', 'cc', 'diminish', 'damageReduction', 'dealtReduction'];
  for (const k of lists) {
    check(Array.isArray(j[k]), 'status-effects: 缺数组 ' + k);
    const names = new Set();
    for (const x of j[k] || []) {
      check(str(x.name), 'status-effects: ' + k + ' 条目缺 name');
      check(!names.has(x.name), 'status-effects: ' + k + ' 重复 ' + x.name);
      names.add(x.name);
      if (x.duration != null) check(isNum(x.duration.base) && isNum(x.duration.perLevel), 'status-effects: ' + x.name + '.duration 非数字');
      for (const f of ['maxHpPercent', 'maxManaPercent', 'reductionPercent']) {
        if (x[f] != null) check(isNum(x[f].base) && isNum(x[f].perLevel), 'status-effects: ' + x.name + '.' + f + ' 非数字');
      }
    }
  }
});

/* ---------- reduction-sources ---------- */
section('reduction-sources', () => {
  const J = readJson('reduction-sources.json');
  check(Array.isArray(J.sources) && J.sources.length > 0, 'reduction-sources: sources 为空');
  const counts = { total: 0, player: 0, worldBoss: 0, stat64: 0, stat66: 0 };
  const seen = new Set();
  for (const e of J.sources || []) {
    for (const k of ['owner', 'type', 'scope']) check(str(e[k]), 'reduction-sources: 条目缺 ' + k);
    check(Number.isInteger(e.stat), 'reduction-sources: ' + e.owner + ' 缺 stat');
    check(isNum(e.base) && isNum(e.perLevel), 'reduction-sources: ' + e.owner + ' base/perLevel 非数字');
    check([64, 66].includes(e.stat), 'reduction-sources: ' + e.owner + ' stat 应为 64/66');
    check(e.stat !== 66 || e.type === 'Flat', 'reduction-sources: Stat 66 只能是 Flat');
    const key = e.owner + '|' + e.stat;
    check(!seen.has(key), 'reduction-sources: 重复来源 ' + key);
    seen.add(key);
    counts.total++;
    if (e.scope === 'player') counts.player++;
    if (e.scope === 'worldBoss') counts.worldBoss++;
    if (e.stat === 64) counts.stat64++;
    if (e.stat === 66) counts.stat66++;
  }
  if (J.meta && J.meta.counts) {
    for (const k of Object.keys(counts)) {
      if (k in J.meta.counts) check(J.meta.counts[k] === counts[k], 'reduction-sources: meta.counts.' + k + '=' + J.meta.counts[k] + ' 与条目统计 ' + counts[k] + ' 不符');
    }
  }
});

/* ---------- maps + map-enemies ---------- */
section('maps / map-enemies', () => {
  const maps = readJson('maps.json');
  const me = readJson('map-enemies.json');
  const total = maps.meta && maps.meta.count;
  const typeSum = (maps.byType || []).reduce((a, t) => a + (t.maps || 0), 0);
  const waveSum = Object.values(maps.wavesHistogram || {}).reduce((a, b) => a + b, 0);
  check(total === typeSum, 'maps: byType 合计 ' + typeSum + ' ≠ meta.count ' + total);
  check(total === waveSum, 'maps: wavesHistogram 合计 ' + waveSum + ' ≠ meta.count ' + total);
  const d = maps.demo || {};
  check(isNum(d.lockedInDemo) && isNum(d.unavailable) && isNum(d.lockedAndUnavailable) && isNum(d.playable), 'maps: demo 计数缺失');
  check(d.lockedInDemo + d.unavailable - d.lockedAndUnavailable + d.playable === total, 'maps: demo 边界等式不闭合');
  check(Array.isArray(d.playableNames) && d.playableNames.length === d.playable, 'maps: playableNames 数量与 playable 不符');
  const chs = maps.chapters || [];
  check(chs.length > 0, 'maps: chapters 为空');
  const chNames = chs.flatMap((c) => c.maps || []);
  check(new Set(chNames).size === chNames.length, 'maps: 章节之间有重复地图名');
  for (const c of chs) {
    check((c.maps || []).length > 0 && !!c.miniBoss && !!(c.final && c.final.pathid), 'maps: 第 ' + c.n + ' 章缺地图/小首领/章终 pathid');
    check(c.levelMin <= c.levelMax, 'maps: 第 ' + c.n + ' 章等级段倒置');
  }
  check(Array.isArray(maps.worldBoss) && maps.worldBoss.length > 0, 'maps: worldBoss 为空');
  for (const w of maps.worldBoss || []) {
    for (const k of ['normal', 'nightmare', 'inferno']) check(w.multipliers && isObj(w.multipliers[k]), 'maps: ' + w.name + ' 缺 ' + k + ' 难度倍率');
  }
  const mapNames = new Set((maps.byType || []).flatMap((t) => t.names || []));
  const prefIndex = new Map();
  for (const p of me.prefabs || []) {
    check(str(p.name) && Number.isInteger(p.enemyPid), 'map-enemies: prefab ' + p.prefab + ' 缺 name/enemyPid');
    prefIndex.set(p.prefab, p);
  }
  check(prefIndex.size > 0, 'map-enemies: prefabs 为空');
  for (const [name, rec] of Object.entries(me.maps || {})) {
    check(mapNames.has(name), 'map-enemies: 地图 ' + name + ' 不在 maps.json');
    const pools = [].concat(rec.normal || [], rec.boss ? [rec.boss] : [], rec.boss2 ? [rec.boss2] : []);
    for (const p of pools) for (const e of p.enemies || []) check(prefIndex.has(e.prefab), 'map-enemies: ' + name + ' 引用不存在的 prefab ' + e.prefab);
  }
  for (const name of mapNames) check(name in (me.maps || {}), 'maps: ' + name + ' 在 map-enemies 缺条目');
});

/* ---------- progression ---------- */
section('progression', () => {
  const P = readJson('progression.json');
  check(Array.isArray(P.groups) && P.groups.length > 0, 'progression: groups 为空');
  const byId = new Map((P.groups || []).map((g) => [g.id, g]));
  for (const gid of ['mythic', 'equipment']) check(byId.has(gid), 'progression: 缺组 ' + gid);
  for (const g of P.groups || []) {
    check(Array.isArray(g.entries) && g.entries.length > 0, 'progression: 组 ' + g.id + ' entries 为空');
    for (const e of g.entries || []) check((str(e.id) || str(e.字段)) && e.值 !== undefined, 'progression: 组 ' + g.id + ' 条目缺 id/字段/值');
  }
  const eq = new Map((byId.get('equipment')?.entries || []).map((e) => [e.id, e.值]));
  for (const id of ['EQ.UPGRADE.MAX_LEVEL', 'EQ.UPGRADE.CHANCES', 'EQ.CUBE.RECIPES', 'EQ.SALVAGE.YIELDS', 'EQ.SOCKET.MATERIAL_AMOUNT']) {
    check(eq.has(id) && eq.get(id) != null, 'progression: equipment 缺 ' + id);
  }
  check(Array.isArray(eq.get('EQ.UPGRADE.CHANCES')) && eq.get('EQ.UPGRADE.CHANCES').length > 0, 'progression: EQ.UPGRADE.CHANCES 应为非空数组');
  check(Array.isArray(eq.get('EQ.CUBE.RECIPES')) && eq.get('EQ.CUBE.RECIPES').length > 0, 'progression: EQ.CUBE.RECIPES 应为非空数组');
});

/* ---------- memory-map：Player 属性池归类 ---------- */
section('memory-map 属性池', () => {
  const mm = readJson('memory-map.json');
  const pools = mm.pools || {};
  const FLAT = new Set();
  const seen = new Map();
  for (const role of ['flat', 'percentAdd', 'economy']) {
    check(Array.isArray(pools[role]), 'memory-map: pools.' + role + ' 应为数组');
    for (const n of pools[role] || []) {
      check(str(n) && !seen.has(n), 'memory-map: 池字段缺失或重复归类 ' + n);
      seen.set(n, role);
      if (role === 'flat') FLAT.add(n);
    }
  }
  check(FLAT.size > 0, 'memory-map: flat 池不能为空');
  check((pools.percentAdd || []).length > 0, 'memory-map: percentAdd 池不能为空');
  const pf = (mm.classes && mm.classes.Player && mm.classes.Player.fields) || {};
  check(Object.keys(pf).length > 0, 'memory-map: 缺 Player 字段表');
  for (const [n, f] of Object.entries(pf)) {
    const ty = (f && f.type) || '';
    if (ty.includes('Dictionary<StatType') && ty.includes('ObscuredDouble')) {
      check(seen.has(n), 'memory-map: Player.' + n + ' 是 StatType 属性池但未列入 pools（flat/percentAdd/economy）');
      check(typeof f.offset === 'number' && f.offset > 0, 'memory-map: Player.' + n + ' 缺偏移');
    }
  }
  for (const n of seen.keys()) {
    check(pf[n] && typeof pf[n].offset === 'number', 'memory-map: pools 引用的 Player.' + n + ' 不在 Player 字段表');
  }
});

/* ---------- 证据等级（清单唯一来源：claims.meta.grades） ---------- */
section('证据等级', () => {
  const cl = readJson('claims.json');
  const grades = (cl.meta && cl.meta.grades) || [];
  check(Array.isArray(grades) && grades.length > 0 && new Set(grades).size === grades.length, 'claims: meta.grades 必须是非空且不重复的数组');
  const GRADES = new Set(grades);
  const seen = new Set();
  for (const c of cl.claims || []) {
    check(str(c.id) && !seen.has(c.id), 'claims: 编号缺失或重复 ' + c.id);
    seen.add(c.id);
    if (c.kind === 'rule') check(c.grade === undefined, 'claims: ' + c.id + ' 是 rule，不应有证据等级');
    else check(GRADES.has(c.grade), 'claims: ' + c.id + ' 证据等级不在 meta.grades：' + c.grade);
  }
  const mech = readJson('mechanics.json');
  for (const g of mech.groups || []) for (const e of g.entries || []) check(GRADES.has(e['证据等级']), 'mechanics: ' + e.id + ' 证据等级非法：' + e['证据等级']);
  for (const f of ['loot.json', 'progression.json']) {
    const j = readJson(f);
    const walk = (o) => {
      if (Array.isArray(o)) return o.forEach(walk);
      if (o && typeof o === 'object') {
        for (const [k, v] of Object.entries(o)) {
          if (k === '证据等级') check(GRADES.has(v), f + ' 证据等级非法：' + v);
          else if (v && typeof v === 'object') walk(v);
        }
      }
    };
    walk(j);
  }
  const sc = readJson('skill-cycles.json');
  for (const r of sc.rows || sc.items || []) if (r && r.evidence !== undefined) check(GRADES.has(r.evidence), 'skill-cycles: 证据等级非法：' + r.evidence);
});

if (errors.length) {
  console.error('FAIL: truth 结构校验未通过（' + errors.length + ' 处）：');
  for (const e of errors.slice(0, 40)) console.error('  - ' + e);
  if (errors.length > 40) console.error('  …还有 ' + (errors.length - 40) + ' 处');
  process.exit(1);
}
console.log('OK: truth 结构自洽（stat-registry / mechanics / loot / status-effects / reduction-sources / maps / map-enemies / progression / claims / 证据等级）');
