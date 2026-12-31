#!/usr/bin/env node
/**
 * check-itemization.mjs —— 装备数值体系真源门禁（verify:itemization）
 *
 * 守五件事：
 *  1. truth/itemization.json 自洽：物品等级 / 战场掉落公式参数、独立掷骰区间与 rarity.maxRoll 一致、
 *     部位孔位上限完整、神圣固定表与远古映射闭合。
 *  2. 引擎运行时从投影派生（AffixMath）：affixValue 取整口径与特殊词条、物品等级推导、孔位规则、
 *     掷骰区间与满掷档。
 *  3. 12 件生成（buildFullGear）：逐词条独立掷骰、逐件孔位、远古/黑雾满掷取上限、神圣固定表。
 *  4. 引擎消费逐词条掷骰（buildGear 按位置读取 mainRolls / secondaryRolls；缺省回退整件 roll）。
 *  5. web model 逐件孔位 / 逐件宝石键 / 逐词条掷骰 / 旧数字槽位迁移与满掷锁 1.15。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const readJson = (p) => JSON.parse(read(p));
const errors = [];
const check = (cond, msg) => { if (!cond) errors.push(msg); };
const near = (a, b, eps = 1e-9) => Math.abs(Number(a) - Number(b)) <= eps;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

const T = readJson('truth/itemization.json');
const R = readJson('truth/rarity.json');
const D = readJson('truth/stat-registry.json');

// ── 1) truth 自洽 ────────────────────────────────────────────────────────────
check(T.meta && T.meta.id === 'itemization', 'truth/itemization.json：meta.id 应为 itemization');
check(Array.isArray(T.meta && T.meta.sources) && T.meta.sources.length >= 3, 'meta.sources 不足（至少 3 条）');
check(Array.isArray(T.meta && T.meta.notes) && T.meta.notes.length >= 1, 'meta.notes 为空');
const il = T.itemLevel || {};
for (const k of ['normalDrop', 'blackMist', 'divine', 'cubeAncient']) check(k in il, 'itemLevel 缺 ' + k);
check(isNum(il.divine) && il.divine > 0, 'itemLevel.divine 应为正数');
check(isNum(il.cubeAncient) && il.cubeAncient > 0, 'itemLevel.cubeAncient 应为正数');
for (const k of ['step', 'mapMin', 'lowOffset', 'highOffset']) check(Number.isFinite(il.normalDrop && il.normalDrop[k]), 'itemLevel.normalDrop.' + k + ' 缺失');
for (const k of ['perPlayerLevel', 'playerLevelOffset']) check(Number.isFinite(il.blackMist && il.blackMist[k]), 'itemLevel.blackMist.' + k + ' 缺失');
check(T.roll && isNum(T.roll.min) && isNum(T.roll.max) && T.roll.min < T.roll.max, 'roll 区间非法');
check(T.roll && T.roll.max === R.equipment.maxRoll, 'roll.max 应等于 truth/rarity.json equipment.maxRoll');

const sock = T.sockets || {};
check(Number.isInteger(sock.minLevelForSockets) && sock.minLevelForSockets > 0, 'sockets.minLevelForSockets 非法');
check(Number.isInteger(sock.levelDivisor) && sock.levelDivisor > 0, 'sockets.levelDivisor 非法');
for (let s = 1; s <= 12; s++) check(Number.isInteger(sock.bySlot && sock.bySlot[String(s)]), 'sockets.bySlot.' + s + ' 缺失');
check(sock.fullRollTakesMax === true && sock.randomIncludesMax === true, 'sockets 满掷取上限 / 随机含上限标记应为 true');

const aff = T.affix || {};
const plKeys = Object.keys(aff.perLevel || {});
check(plKeys.length > 0, 'affix.perLevel 为空');
check(Array.isArray(aff.percentStats) && new Set(aff.percentStats).size === aff.percentStats.length, 'affix.percentStats 应去重');
check(aff.percentStats && aff.percentStats.indexOf(5) >= 0 && aff.percentStats.indexOf(64) >= 0, 'affix.percentStats 应含暴伤 5 与减伤 64');
check(aff.special && Object.values(aff.special).every(isNum), 'affix.special 应为数值表');
const regIds = new Set((D.stats || D.registry || D.items || []).map ? (D.stats || D.registry || D.items || []).map(x => x.stat) : []);
if (regIds.size) {
  const bad = plKeys.filter(k => !regIds.has(Number(k)));
  check(bad.length === 0, 'affix.perLevel 含不在 stat-registry 的 stat：' + bad.slice(0, 8).join(','));
}

const div = T.divine || {};
check(Array.isArray(div.fixed) && div.fixed.length > 0, 'divine.fixed 为空');
const fixedIds = new Set((div.fixed || []).map(f => f.id));
for (const f of div.fixed || []) {
  check(f.id && fixedIds.has(f.id), 'divine.fixed 条目 id 缺失');
  check(Number.isInteger(f.slot) && f.slot >= 1 && f.slot <= 11, 'divine.fixed.' + f.id + '.slot 非法');
  check(f.stats && Object.keys(f.stats).length > 0, 'divine.fixed.' + f.id + '.stats 为空');
}
check(Array.isArray(div.cosmeticBacks), 'divine.cosmeticBacks 缺失');
check(div.ancientMap && Object.keys(div.ancientMap).length > 0, 'divine.ancientMap 为空');
for (const [a, b] of Object.entries(div.ancientMap || {})) {
  check(a.startsWith('AncientDivine'), 'ancientMap key 应为 AncientDivine*：' + a);
  check(fixedIds.has(b), 'ancientMap.' + a + ' 指向不存在的神圣基底 ' + b);
}
for (const f of div.fixed || []) check(div.ancientMap && div.ancientMap['Ancient' + f.id] === f.id, 'ancientMap 缺 Ancient' + f.id);

// ── 2) 引擎运行时（AffixMath）────────────────────────────────────────────────
const ctx = { window: {}, console, Math, JSON, Object, Array, Number, String, Boolean, Date };
ctx.globalThis = ctx; ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js', 'engine.js']) {
  vm.runInContext(read('engine/' + f), ctx, { filename: f });
}
const AF = ctx.window.AffixMath;
const DATA = ctx.window.DESKRAWL_DATA;
check(!!AF, 'engine/affix.js 未导出 AffixMath');
if (errors.length || !AF) { console.error('FAIL:\n  ' + errors.join('\n  ')); process.exit(1); }
check(!!DATA.ITEMIZATION, 'engine/data.js 未导出 ITEMIZATION 投影');
check(JSON.stringify(AF.ITEMIZATION_SRC) === JSON.stringify(DATA.ITEMIZATION), 'AffixMath.ITEMIZATION_SRC 未取自 data.js 投影');

// affixValue：显示单位 / 取整 / 特殊词条
const spKey = Object.keys(aff.special || {})[0];
if (spKey) check(near(AF.affixValue(700, 'legendary', Number(spKey), T.roll.min), aff.special[spKey]), 'affix.special 词条应固定为真源值，不吃装等/稀有度/掷骰');
const vPct = AF.affixValue(777, 'rare', 5, 0.93);
check(Number.isFinite(vPct) && Math.abs(vPct * 10 - Math.round(vPct * 10)) < 1e-6, '百分比词条显示值应最多 1 位小数（实际 ' + vPct + '）');
const vFlat = AF.affixValue(777, 'rare', 0, 0.93);
check(Number.isInteger(vFlat), '平坦词条应取整（实际 ' + vFlat + '）');
check(AF.affixValue(800, 'legendary', 5, T.roll.max) > AF.affixValue(800, 'legendary', 5, T.roll.min), '掷骰系数升高应提升词条值');

// 物品等级推导
const nd = il.normalDrop;
check(AF.itemLevelForDrop(5, () => 0) === nd.step * Math.max(1, 5 - 1), '掉落物品等级下限应为 10×(mapLevel-1)');
check(AF.itemLevelForDrop(5, () => 0.999999) === nd.step * 5 + nd.highOffset, '掉落物品等级上限应为 10×mapLevel+9');
check(near(AF.blackMistItemLevel(70), il.blackMist.perPlayerLevel * (70 + il.blackMist.playerLevelOffset)), '黑雾物品等级应等于 truth 公式（70 级）');
check(near(AF.blackMistItemLevel(35), il.blackMist.perPlayerLevel * (35 + il.blackMist.playerLevelOffset)), '黑雾物品等级应等于 truth 公式（35 级）');
check(AF.divineItemLevel() === il.divine, '神圣物品等级应等于 truth' );

// 孔位与掷骰
check(AF.socketsFor(1, 299, 'legendary', { rng: () => 0.99 }) === 0, '装等 299 应无孔（30 级门槛）');
check(AF.socketsFor(1, 300, 'legendary', { rng: () => 0 }) === 0, '普通档随机孔位应含 0');
const wCap = sock.bySlot['1'], chestCap = sock.bySlot['3'];
check(AF.socketsFor(1, 300, 'legendary', { rng: () => 0.999999 }) === wCap, '普通档随机孔位应含上限');
check(AF.socketsFor(1, 800, 'ancientLegendary') === wCap, '远古传奇应取武器孔位上限');
check(AF.socketsFor(3, 800, 'blackMist') === chestCap, '黑雾应取胸甲孔位上限');
check(AF.socketsFor(11, 800, 'ancientLegendary') === 0, '披风不应有孔');
check(near(AF.rollFor('legendary', () => 0), T.roll.min), '普通档掷骰下限应等于 truth');
check(near(AF.rollFor('legendary', () => 0.999999), T.roll.max, 1e-6), '普通档掷骰上限应等于 truth');
check(near(AF.rollFor('ancientLegendary'), R.equipment.maxRoll), '远古传奇掷骰应为满掷');
check(near(AF.rollFor('blackMist'), R.equipment.maxRoll), '黑雾掷骰应为满掷');

// 12 件生成：逐件孔位 / 逐词条掷骰 / 满掷与固定表
let seqN = 0;
const seqRng = () => { seqN = (seqN + 0.137) % 1; return seqN; };
const lg = AF.buildFullGear(800, 'legendary', 'sorcerer', 'lightning', 'strong', null, seqRng).gearBuild;
check(lg && lg.slots.length === 12, 'buildFullGear 应生成 12 件');
for (const sl of lg.slots || []) {
  const maxCap = sock.bySlot[String(sl.slot)] || 0;
  if (sl.slot === 11) check(sl.sockets === 0, '披风孔位应为 0');
  else {
    check(Number.isInteger(sl.sockets) && sl.sockets >= 0 && sl.sockets <= maxCap, '槽 ' + sl.key + ' 孔位越界：' + sl.sockets + ' / ' + maxCap);
    check((sl.main || []).length === (sl.mainRolls || []).length, '槽 ' + sl.key + ' 主词条与 mainRolls 长度不一致');
    check((sl.secondary || []).length === (sl.secondaryRolls || []).length, '槽 ' + sl.key + ' 副词条与 secondaryRolls 长度不一致');
    for (const r of (sl.mainRolls || []).concat(sl.secondaryRolls || [])) {
      check(r >= T.roll.min - 1e-9 && r <= T.roll.max + 1e-9, '槽 ' + sl.key + ' 掷骰越界：' + r);
    }
  }
}
const someDiffRolls = (lg.slots || []).some(sl => (sl.mainRolls || []).some(r => Math.abs(r - 1) > 1e-6));
check(someDiffRolls, '传奇随机掷骰不应全部等于 1（应逐条独立随机）');
const anc = AF.buildFullGear(800, 'ancientLegendary', 'sorcerer', 'lightning', 'strong', null, seqRng).gearBuild;
for (const sl of anc.slots || []) {
  if (sl.rarity !== 'ancientLegendary') continue;
  for (const r of (sl.mainRolls || []).concat(sl.secondaryRolls || [])) check(near(r, R.equipment.maxRoll), '远古传奇掷骰应满掷');
  if (sl.slot !== 11) check(sl.sockets === (sock.bySlot[String(sl.slot)] || 0), '远古传奇孔位应取上限：' + sl.key);
}
const bm = AF.buildFullGear(500, 'blackMist', 'sorcerer', 'lightning', 'strong', null, seqRng).gearBuild;
check(bm.ilvl === AF.blackMistItemLevel(70), '黑雾生成装等应等于 truth 公式（实际 ' + bm.ilvl + '）');
for (const sl of bm.slots || []) {
  for (const r of (sl.mainRolls || []).concat(sl.secondaryRolls || [])) check(near(r, R.equipment.maxRoll), '黑雾掷骰应满掷');
  if (sl.slot !== 11) check(sl.sockets === (sock.bySlot[String(sl.slot)] || 0), '黑雾孔位应取上限：' + sl.key);
}
const dv = AF.buildFullGear(700, 'divine', 'sorcerer', 'lightning', 'strong', null, seqRng).gearBuild;
check(dv.ilvl === il.divine, '神圣生成装等应等于 truth');
const withFixed = (dv.slots || []).filter(sl => sl.divineId);
check(withFixed.length > 0, '神圣生成应分发固定词条表（divineId）');
for (const sl of withFixed) {
  check((sl.main || []).length === 0 && (sl.secondary || []).length === 0, '神圣固定词条档不应生成随机词条');
  check(!!AF.resolveDivineId(sl.divineId), 'divineId 无法解析到固定表：' + sl.divineId);
}
check(fixedIds.size > 0 && [...fixedIds].every(id => !!AF.DIVINE_FIXED[id]), 'DIVINE_FIXED 未覆盖 truth 的全部神圣基底');
for (const [a, b] of Object.entries(AF.DIVINE_ANCIENT_MAP || {})) check(!!AF.resolveDivineId(a) && AF.resolveDivineId(a) === b, '远古神圣映射未落到同族神圣表：' + a);

// 引擎消费逐词条掷骰（独立位置各自生效，缺省回退整件 roll）
const lowHigh = AF.buildGear({ gearBuild: { ilvl: 700, rarity: 'legendary', slots: [{ key: 'weapon', slot: 1, rarity: 'legendary', main: [4, 5], mainRolls: [T.roll.min, T.roll.max] }] } });
check(near(lowHigh.cc, AF.affixValue(700, 'legendary', 4, T.roll.min)), 'buildGear 主词条应读 mainRolls[0]（实际 cc=' + lowHigh.cc + '）');
check(near(lowHigh.cd, AF.affixValue(700, 'legendary', 5, T.roll.max)), 'buildGear 主词条应读 mainRolls[1]（实际 cd=' + lowHigh.cd + '）');
const fallback = AF.buildGear({ gearBuild: { ilvl: 700, rarity: 'legendary', slots: [{ key: 'weapon', slot: 1, rarity: 'legendary', roll: 1.05, main: [4, 5] }] } });
check(near(fallback.cc, AF.affixValue(700, 'legendary', 4, 1.05)) && near(fallback.cd, AF.affixValue(700, 'legendary', 5, 1.05)), 'buildGear 缺 mainRolls 时应回退整件 roll');
const swap = AF.buildGear({ gearBuild: { ilvl: 700, rarity: 'legendary', slots: [{ key: 'weapon', slot: 1, rarity: 'legendary', main: [4, 4], mainRolls: [T.roll.min, T.roll.max] }] } });
check(near(swap.cc, AF.affixValue(700, 'legendary', 4, T.roll.min) + AF.affixValue(700, 'legendary', 4, T.roll.max)), 'buildGear 同属性两条词条应分别按各自掷骰求和');
const noRolls = AF.buildGear({ gearBuild: { ilvl: 700, rarity: 'ancientLegendary', slots: [{ key: 'weapon', slot: 1, rarity: 'ancientLegendary', main: [5] }] } });
check(near(noRolls.cd, AF.affixValue(700, 'ancientLegendary', 5, R.equipment.maxRoll)), '远古传奇缺 mainRolls 时应按满掷 1.15');

// ── 3) web model：逐件孔位 / 键控宝石 / 逐词条掷骰 ───────────────────────────
vm.runInContext(read('web/src/core.js'), ctx, { filename: 'core.js' });
vm.runInContext(read('web/src/model.js'), ctx, { filename: 'model.js' });
const M = ctx.window.DL && ctx.window.DL.model;
check(!!M, 'web/src/model.js 未导出 DL.model');
if (M) {
  const ringItem = { key: 'ring1', slot: 7, sockets: 1 };
  const ringCap = sock.bySlot['7'];
  check(M.itemSocketsFor && M.itemSocketsFor(ringItem) === Math.min(1, ringCap), 'web model itemSocketsFor 应读逐件 sockets');
  check(M.itemSocketsFor({ key: 'ring2', slot: 7, sockets: 99 }) === ringCap, 'web model itemSocketsFor 应钳到部位上限');
  check(M.itemSocketsFor({ key: 'ring2', slot: 7 }) === ringCap, 'web model itemSocketsFor 缺 sockets 时应回退部位上限');

  const gb2 = {
    ilvl: 800, rarity: 'legendary',
    slots: [
      { key: 'ring1', slot: 7, rarity: 'legendary', ilvl: 800, roll: 1, main: [4], mainRolls: [0.9], secondary: [], secondaryRolls: [], sockets: 1 },
      { key: 'ring2', slot: 7, rarity: 'legendary', ilvl: 800, roll: 1, main: [4], mainRolls: [1.1], secondary: [], secondaryRolls: [], sockets: 0 }
    ]
  };
  const migrated = M.sanitizeGems({ 7: [{ fam: 'ruby', lv: 3 }] }, gb2);
  check(Array.isArray(migrated.ring1) && migrated.ring1.length === 1, '旧数字槽位宝石应迁到该槽有孔的第一件（ring1）');
  check(!migrated.ring2, '无孔的第二枚戒指不应拿到宝石');
  const dup = M.sanitizeGems({ ring1: [{ fam: 'ruby', lv: 7 }, { fam: 'ruby', lv: 7 }], ring2: [{ fam: 'ruby', lv: 7 }] }, gb2);
  check(dup.ring1.length === 1 && !dup.ring2, 'sanitizeGems 应按逐件孔数截断，两枚戒指互不共享');
  const st = { gems: {}, gearBuild: gb2 };
  check(M.setGem(st, 'ring1', 0, 'ruby', 5) === true && st.gems.ring1 && st.gems.ring1[0].lv === 5, 'setGem 应按装备 key 写入');
  check(M.setGem(st, 'ring2', 0, 'ruby', 5) === false, '无孔戒指 setGem 应失败');
  const st2 = { gems: {}, gearBuild: gb2 };
  M.setGem(st2, 'ring1', 0, 'ruby', 5);
  M.setGem(st2, 'ring2', 1, 'ruby', 5);
  check(st2.gems.ring1 && st2.gems.ring1.length === 1 && !st2.gems.ring2, 'setGem 下标超孔数应被钳制/拒绝，不溢出到别的戒指');

  const item = gb2.slots[0];
  const rolls0 = M.gearAffixRolls(item, 'main', 1);
  check(Array.isArray(rolls0) && near(rolls0[0], 0.9), 'gearAffixRolls 应读取 mainRolls');
  check(M.setGearAffixRoll({ gearBuild: gb2 }, 'ring1', 'main', 0, T.roll.max) === true, 'setGearAffixRoll 应能改单词条掷骰');
  check(near(gb2.slots[0].mainRolls[0], T.roll.max) && near(gb2.slots[1].mainRolls[0], 1.1), 'setGearAffixRoll 只改目标词条');
  const ancItem = { key: 'ring1', slot: 7, rarity: 'ancientLegendary', main: [4], mainRolls: [R.equipment.maxRoll] };
  check(M.setGearAffixRoll({ gearBuild: { slots: [ancItem] } }, 'ring1', 'main', 0, 0.85) === true && near(ancItem.mainRolls[0], R.equipment.maxRoll), '满掷档单词条掷骰应锁 1.15');

  // normalizeState 往返保留逐词条掷骰 / 逐件孔位 / 键控宝石
  const norm = M.normalizeState({ cls: 'sorcerer', gearBuild: gb2, gems: { ring1: [{ fam: 'ruby', lv: 5 }] } });
  const nslot = norm.gearBuild && norm.gearBuild.slots && norm.gearBuild.slots.find(s => s.key === 'ring1');
  check(nslot && Array.isArray(nslot.mainRolls) && near(nslot.mainRolls[0], T.roll.max), 'normalizeState 应保留 mainRolls');
  check(nslot && nslot.sockets === 1, 'normalizeState 应保留逐件 sockets');
  check(norm.gems && Array.isArray(norm.gems.ring1) && norm.gems.ring1.length === 1, 'normalizeState 应保留键控 gems');

  // 生成 12 件：逐词条掷骰 / 逐件孔位存在
  const genState = M.normalizeState({ cls: 'sorcerer' });
  const gen = M.generateGearBuild(genState, { rarity: 'legendary', ilvl: 800, roll: null });
  const genGb = gen && genState.gearBuild;
  check(!!genGb && genGb.slots.length === 12, 'generateGearBuild 应生成 12 件');
  if (genGb) {
    for (const sl of genGb.slots) {
      if (sl.slot === 11) continue;
      check(Number.isInteger(sl.sockets) && sl.sockets >= 0 && sl.sockets <= (sock.bySlot[String(sl.slot)] || 0), 'generateGearBuild 槽 ' + sl.key + ' 缺逐件孔位');
      check(Array.isArray(sl.mainRolls) && sl.mainRolls.length === (sl.main || []).length, 'generateGearBuild 槽 ' + sl.key + ' 缺 mainRolls');
    }
  }
}

if (errors.length) {
  console.error('FAIL: 装备数值体系真源门禁未通过（' + errors.length + ' 处）：\n  ' + errors.slice(0, 30).join('\n  '));
  if (errors.length > 30) console.error('  …还有 ' + (errors.length - 30) + ' 处');
  process.exit(1);
}
console.log('OK: 装备数值体系一致（truth ↔ data.js 投影 ↔ AffixMath ↔ web model；逐词条掷骰 / 逐件孔位 / 固定表）');
