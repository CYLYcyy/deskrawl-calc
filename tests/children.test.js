import test from 'node:test';
import assert from 'node:assert/strict';

import { f32 } from '../kernel/src/math.js';
import {
  bad, baf, bpuIndex, bpu, boq, fxd, fwk, bov,
  vb, vi, vj, vf, vh, vq, vm, gcu, playerBpz, bpz, bpy, bpr, bpf, vn,
} from '../kernel/src/damage/children.js';

const INT64_MIN = -9223372036854775808; // -2^63，cvttsd2si 溢出/NaN 的落点

/**
 * 记录每次 rt 回调（名字 + 对象参数取 id），并按 handlers 覆盖默认实现。
 * 默认实现都是“中性但真实”的桩：stat=0、有效=非空且 valid!==false、gby/gcd/bli/bps/blh=0。
 */
function makeRt(handlers = {}) {
  const calls = [];
  const impl = {
    stat: () => 0,
    isCharacterValid: (c) => c != null && c.valid !== false,
    isAbilityValid: (a) => a != null && a.valid !== false,
    isEnemy: (c) => c != null && c.isEnemy === true,
    isAbilityBookValid: () => true,
    gbh: () => 50,
    fvh: () => 7,
    gby: () => 0,
    gdq: () => 0,
    gcd: () => 0,
    randomValue: () => 0,
    bli: () => 0,
    bps: () => 0,
    blh: () => 0,
    ...handlers,
  };
  const rt = { calls };
  for (const [name, fn] of Object.entries(impl)) {
    rt[name] = (...args) => {
      calls.push([name, ...args.map((a) => (a != null && typeof a === 'object' ? (a.id ?? null) : a))]);
      return fn(...args);
    };
  }
  return rt;
}

const player = (extra = {}) => ({
  id: 'p1', isPlayer: true, valid: true, controller: { id: 'ctrl-p1', owner: 'p1' }, ...extra,
});
const enemy = (extra = {}) => ({
  id: 'e1', isEnemy: true, valid: true, encounterType: 0, isEncounterBoss: false,
  controller: { id: 'ctrl-e1', owner: 'e1' }, ...extra,
});
const ability = (extra = {}) => ({ id: 'a1', valid: true, tags: [], inheritsBuffsFrom: null, ...extra });
const ctxOf = (extra = {}) => ({ caster: null, ability: null, parent: null, msp: false, msu: 0, mtc: null, ...extra });
const names = (rt) => rt.calls.map((c) => c[0]);
const called = (rt, name) => rt.calls.filter((c) => c[0] === name);

/* ================================================================== *
 * bad / baf
 * ================================================================== */

test('bad：属性上限表（默认 +inf；0.8/0.85/0.9/1.0 四档）', () => {
  for (const id of [4, 22, 37]) assert.equal(bad(id), 0.85);
  assert.equal(bad(13), 0.8);
  assert.equal(bad(60), 1.0);
  for (const id of [40, 49, 51, 52, 53, 54, 55, 64]) assert.equal(bad(id), 0.9);
  for (const id of [0, 1, 2, 3, 5, 14, 20, 23, 28, 33, 34, 39, 50, 56, 57, 58, 59, 61, 62, 63, 65, 99, -1]) {
    assert.equal(bad(id), Infinity);
  }
});

test('baf：v<cap 返回 v、v>=cap 返回 cap、NaN 透传、-inf 原样', () => {
  assert.equal(baf(4, 0.5), 0.5);
  assert.equal(baf(4, 0.8), 0.8);
  assert.equal(baf(4, 0.85), 0.85);
  assert.equal(baf(4, 0.9), 0.85);
  assert.equal(baf(4, Infinity), 0.85);
  assert.equal(baf(4, -Infinity), -Infinity);
  assert.equal(baf(60, 0.75), 0.75);
  assert.equal(baf(60, 0.79), 0.79);
  assert.equal(baf(60, 1.0), 1.0);
  assert.equal(baf(60, 1.2), 1.0);
  assert.equal(baf(60, -0.5), -0.5);
  assert.equal(baf(60, Infinity), 1.0);
  assert.ok(Number.isNaN(baf(60, NaN)));
  assert.equal(baf(60, -0), -0);
  // 其他档位：40 → 0.9；13 → 0.8；50（cap=+inf）不被钳
  assert.equal(baf(40, 0.9), 0.9);
  assert.equal(baf(40, 0.95), 0.9);
  assert.equal(baf(40, Infinity), 0.9);
  assert.equal(baf(13, 0.85), 0.8);
  assert.equal(baf(50, 5), 5);
  assert.equal(baf(56, 2), 2); // 56 的 cap=+inf：原样通过
  // 未列出的属性 cap=+inf：原样返回
  assert.equal(baf(3, 123.456), 123.456);
  assert.equal(baf(3, Infinity), Infinity);
  assert.equal(baf(3, -Infinity), -Infinity);
});

/* ================================================================== *
 * bpu / boq / fxd / fwk / bov
 * ================================================================== */

test('bpuIndex：DamageType 0..5 → StatType 23..28，越界回落 23', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(bpuIndex), [23, 24, 25, 26, 27, 28]);
  for (const t of [-1, 6, 7, 99, 1000]) assert.equal(bpuIndex(t), 23);
});

test('bpu：(baf(idx,stat idx)+1.0)+baf(65,stat65)，double 顺序与 stat 调用序', () => {
  const stats = { 23: 2, 24: 0.5, 26: 1.25, 65: 0.5 };
  const rt = makeRt({ stat: (c, id) => stats[id] ?? 0 });
  assert.equal(bpu(player(), 0, rt), (2 + 1) + 0.5);
  assert.deepEqual(rt.calls, [
    ['stat', 'p1', 23], ['stat', 'p1', 65],
  ]);

  rt.calls.length = 0;
  assert.equal(bpu(player(), 3, rt), (1.25 + 1) + 0.5);
  assert.deepEqual(rt.calls, [['stat', 'p1', 26], ['stat', 'p1', 65]]);

  // 越界类型按 23 取
  rt.calls.length = 0;
  assert.equal(bpu(player(), 99, rt), (2 + 1) + 0.5);
  assert.deepEqual(rt.calls, [['stat', 'p1', 23], ['stat', 'p1', 65]]);
});

test('bpu：加法顺序是 (x+1)+y 而非 (x+y)+1（double）', () => {
  const rt = makeRt({ stat: (c, id) => (id === 23 ? 1e16 : id === 65 ? -1e16 : 0) });
  // 1e16+1 在 double 里舍入回 1e16，再 -1e16 = 0；若先相加则得 1。
  assert.equal(bpu(player(), 0, rt), 0);
});

test('boq：(float)baf(5, stat5)，落 f32 而非 double', () => {
  const rt = makeRt({ stat: (c, id) => (id === 5 ? 0.1 : 0) });
  assert.equal(boq(player(), rt), f32(0.1));
  assert.notEqual(boq(player(), rt), 0.1);
  assert.equal(boq(player(), makeRt({ stat: () => 2.5 })), 2.5);
});

test('fxd：trunc_i64(baf(39, stat39))，向零截断、NaN/越界落 -2^63', () => {
  assert.equal(fxd(player(), makeRt({ stat: () => 5.9 })), 5);
  assert.equal(fxd(player(), makeRt({ stat: () => -5.9 })), -5);
  assert.equal(fxd(player(), makeRt({ stat: () => 0 })), 0);
  assert.equal(fxd(player(), makeRt({ stat: () => NaN })), INT64_MIN);
  assert.equal(fxd(player(), makeRt({ stat: () => Infinity })), INT64_MIN);
  assert.equal(fxd(player(), makeRt({ stat: () => -Infinity })), INT64_MIN);
  const rt = makeRt({ stat: () => 7 });
  fxd(player(), rt);
  assert.deepEqual(rt.calls, [['stat', 'p1', 39]]);
});

test('fwk：fvh 模式 0/1/2 取对应 stat，其它模式回落 1.0（且不取 stat）；double 除法', () => {
  const rt = makeRt({ fvh: () => 2, stat: (c, id) => (id === 2 ? 50 : 0) });
  assert.equal(fwk(player(), rt), 50 / 100 + 1);
  assert.deepEqual(rt.calls, [['fvh', 'p1'], ['stat', 'p1', 2]]);

  const rtOther = makeRt({ fvh: () => 7, stat: () => 10 });
  assert.equal(fwk(player(), rtOther), 1.0);
  assert.deepEqual(rtOther.calls, [['fvh', 'p1']]);

  const rt1 = makeRt({ fvh: () => 1, stat: (c, id) => (id === 1 ? 33 : 0) });
  assert.equal(fwk(player(), rt1), 33 / 100 + 1); // 1.33
  assert.notEqual(fwk(player(), rt1), f32(1.33)); // double 落点
});

test('bov：fwk*(BaseDamage + f32(base)*(baf3+trunc(baf20)))，double 中间、末尾向零截断', () => {
  // stat20=10.9 → 10；stat3=0.5；fwk=2；base=20（f32 精确）；BaseDamage=100
  // 2*(100 + 20*(0.5+10)) = 620
  const rt = makeRt({
    stat: (c, id) => ({ 20: 10.9, 3: 0.5 }[id] ?? 0),
    fwk: () => 2.0,
  });
  assert.equal(bov(player(), 100, 20, rt), 620);
  assert.deepEqual(names(rt), ['stat', 'stat', 'fwk']);
  assert.deepEqual(rt.calls, [['stat', 'p1', 20], ['stat', 'p1', 3], ['fwk', 'p1']]);

  // 负数向零截断：fwk=1，base=1，stat3=0，stat20=-3.9 → sum=-3；baseDamage=0 → -3
  assert.equal(bov(player(), 0, 1, makeRt({ stat: (c, id) => (id === 20 ? -3.9 : 0), fwk: () => 1 })), -3);
  // 正数尾部：2.9 → 2
  assert.equal(bov(player(), 0, 1, makeRt({ stat: (c, id) => (id === 20 ? 2.9 : 0), fwk: () => 1 })), 2);

  // baf(20) 先截断再参与 baf(3)+ 加法
  // stat20=0.9 → 0；stat3=0.5；base=10；baseDamage=3；fwk=1 → 3 + 10*0.5 = 8
  assert.equal(bov(player(), 3, 10, makeRt({ stat: (c, id) => ({ 20: 0.9, 3: 0.5 }[id] ?? 0), fwk: () => 1 })), 8);

  // base 是 f32：1.1 的 f32 = 1.100000023841858；×1e8 = 110000002.3841858 → 110000002
  // 若 base 按 double 1.1 算：1.1*1e8 = 110000000.00000001 → 110000000
  const rtBase = makeRt({ stat: (c, id) => (id === 3 ? 1e8 : 0), fwk: () => 1 });
  assert.equal(bov(player(), 0, 1.1, rtBase), 110000002);
  assert.notEqual(bov(player(), 0, 1.1, rtBase), 110000000);
});

test('bov：NaN/截断落点与 fwk 回调/回退', () => {
  // stat20=NaN → bav=NaN → trunc 得 -2^63；stat3=0；Math 上 0 + (-2^63) 保留 → 结果 -2^63
  const rtB20 = makeRt({ stat: (c, id) => (id === 20 ? NaN : 0), fwk: () => 1 });
  assert.equal(bov(player(), 0, 1, rtB20), INT64_MIN);

  // fwk=NaN → 结果 NaN → 截断落 -2^63
  const rtFwk = makeRt({ stat: () => 0, fwk: () => NaN });
  assert.equal(bov(player(), 10, 1, rtFwk), INT64_MIN);

  // 未给 rt.fwk 但给了 rt.fvh → 本地 fwk()
  const rtFallback = makeRt({ stat: (c, id) => (id === 2 ? 50 : 0), fvh: () => 2 });
  // fwk=1.5；stat20=0 stat3=0；base=1；baseDamage=10 → 1.5*10 = 15
  assert.equal(bov(player(), 10, 1, rtFallback), 15);

  // 两者都没有 → 抛错，不伪造
  assert.throws(() => bov(player(), 10, 1, { stat: () => 0 }), TypeError);

  // +Infinity 结果 → cvttsd2si 落 -2^63
  assert.equal(bov(player(), 1e308, 1e308, makeRt({ stat: (c, id) => (id === 3 ? 1e308 : 0), fwk: () => 1e308 })), INT64_MIN);
});

/* ================================================================== *
 * c.vb / c.vi / c.vj / c.vf / c.vh
 * ================================================================== */

test('vb：非 Player 短路、parent 空 NRE、Cast 链 raw 相等', () => {
  const caster = player({ id: 'p' });
  const parent = { caster, ability: null, msp: false, msw: 1, msz: 0, mta: 1 };
  const a = ability({ id: 'a' });
  const rt = makeRt();

  assert.equal(vb(ctxOf({ caster: null, parent: null }), rt), false);
  assert.equal(vb(ctxOf({ caster: enemy({ id: 'e' }), parent: null }), rt), false);
  assert.deepEqual(rt.calls, []); // 非 Player 不碰 parent/callback

  assert.throws(() => vb(ctxOf({ caster, parent: null, ability: a }), rt), TypeError);

  // parent.caster 不同 → 直接 false（不调用有效性）
  parent.caster = player({ id: 'other' });
  assert.equal(vb(ctxOf({ caster, parent, ability: a }), rt), false);
  assert.deepEqual(names(rt), []);

  // parent.caster 与 caster 相同，但 msa 为空 → false
  parent.caster = caster;
  rt.calls.length = 0;
  assert.equal(vb(ctxOf({ caster, parent, ability: null }), rt), false);
  assert.deepEqual(names(rt), []);

  // msa 无效 → false
  rt.calls.length = 0;
  assert.equal(vb(ctxOf({ caster, parent, ability: ability({ id: 'bad', valid: false }) }), rt), false);
  assert.deepEqual(names(rt), ['isAbilityValid']);

  // parent.ability 为空 → false（即使 c.msa 有效）
  // 汇编：p.msa 空时再把 c.msa 的有效性查一遍（此处必有效）→ false
  rt.calls.length = 0;
  assert.equal(vb(ctxOf({ caster, parent, ability: a }), rt), false);
  assert.deepEqual(names(rt), ['isAbilityValid', 'isAbilityValid']);

  // parent.ability 是不同对象 → false
  parent.ability = ability({ id: 'other' });
  rt.calls.length = 0;
  assert.equal(vb(ctxOf({ caster, parent, ability: a }), rt), false);
  assert.deepEqual(names(rt), ['isAbilityValid']);

  // parent.ability 同一对象 → true
  parent.ability = a;
  rt.calls.length = 0;
  assert.equal(vb(ctxOf({ caster, parent, ability: a }), rt), true);
  assert.deepEqual(names(rt), ['isAbilityValid']);
});

test('vb：parent.caster 为空时用有效性做 Unity ==（无效 caster 视同 null）', () => {
  const a = ability({ id: 'a' });
  const parent = { caster: null, ability: a, msp: false };
  const rt = makeRt();

  // caster 有效且 parent.caster 为空 → 不等
  const validCaster = player({ id: 'pv' });
  assert.equal(vb(ctxOf({ caster: validCaster, parent, ability: a }), rt), false);
  assert.deepEqual(names(rt), ['isCharacterValid']);

  // caster 无效 → 与 parent.caster(null) 相等；msa 相等 → true
  rt.calls.length = 0;
  const invalidCaster = player({ id: 'pi', valid: false });
  assert.equal(vb(ctxOf({ caster: invalidCaster, parent, ability: a }), rt), true);
  assert.deepEqual(names(rt), ['isCharacterValid', 'isAbilityValid']);

  // caster 无效但 parent.ability 不同 → false
  parent.ability = ability({ id: 'other' });
  rt.calls.length = 0;
  assert.equal(vb(ctxOf({ caster: invalidCaster, parent, ability: a }), rt), false);
});

test('vi：仅 Player 类型转换（不查有效性）；vj：仅 Enemy 类型', () => {
  const p = player({ id: 'p' });
  const inv = player({ id: 'pi', valid: false });
  assert.equal(vi(ctxOf({ caster: p })), p);
  assert.equal(vi(ctxOf({ caster: inv })), inv);
  assert.equal(vi(ctxOf({ caster: enemy() })), null);
  assert.equal(vi(ctxOf({ caster: null })), null);

  const e = enemy({ id: 'e' });
  assert.equal(vj(ctxOf({ caster: e })), e); // 不传 rt 也可按 isEnemy 字段回退
  assert.equal(vj(ctxOf({ caster: player() })), null);
  assert.equal(vj(ctxOf({ caster: null })), null);
  // rt.isEnemy 优先
  const plain = { id: 'x' };
  assert.equal(vj(ctxOf({ caster: plain }), { isEnemy: () => true }), plain);
  assert.equal(vj(ctxOf({ caster: enemy() }), { isEnemy: () => false }), null);
});

test('vf：vb 短路 → 1.0f；c.msp / parent.msp 门控；否则 f32(parent.mta)', () => {
  const a = ability({ id: 'a' });
  const caster = player({ id: 'p' });
  const parent = { caster, ability: a, msp: false, mta: 0.1 };
  const rt = makeRt();

  // 非 Player / parent 空：vb 短路，不 NRE
  assert.equal(vf(ctxOf({ caster: null, parent: null }), rt), 1);
  assert.equal(vf(ctxOf({ caster: enemy(), parent: null }), rt), 1);

  // vb 成立 → c.msp 门控
  assert.equal(vf(ctxOf({ caster, ability: a, parent, msp: true }), rt), 1);
  // parent.msp 门控
  parent.msp = true;
  assert.equal(vf(ctxOf({ caster, ability: a, parent, msp: false }), rt), 1);
  // 双 msp 为假 → f32(parent.mta)
  parent.msp = false;
  const v = vf(ctxOf({ caster, ability: a, parent, msp: false }), rt);
  assert.equal(v, f32(0.1));
  assert.notEqual(v, 0.1);
  // vb 不成立（parent.caster 不同）→ 1.0
  parent.mta = 2.5;
  const parentDiff = { caster: player({ id: 'other' }), ability: a, msp: false, mta: 2.5 };
  assert.equal(vf(ctxOf({ caster, ability: a, parent: parentDiff }), rt), 1);
  // Player caster 且 parent 为空 → vb 抛 NRE
  assert.throws(() => vf(ctxOf({ caster, ability: a, parent: null }), rt), TypeError);
});

test('vh：mtc.HasValue 直接返回 value（不触达任何回调）', () => {
  const rt = makeRt();
  const ctx = ctxOf({ caster: player(), ability: ability(), mtc: { hasValue: true, value: 77 } });
  assert.equal(vh(ctx, rt), 77);
  assert.deepEqual(rt.calls, []);

  // mtc 存在但无值 → 走门控链
  const rt2 = makeRt({ gbh: () => 42 });
  const ctx2 = ctxOf({
    caster: player(), ability: ability(), mtc: { hasValue: false, value: 99 },
    parent: null,
  });
  assert.equal(vh(ctx2, rt2), 42);
  assert.deepEqual(names(rt2), ['isCharacterValid', 'isAbilityValid', 'isAbilityBookValid', 'gbh']);
});

test('vh：门控链短路（vi 空/无效 → msa 空/无效 → book 单例），全通过才 gbh', () => {
  const gates = { char: false, ability: false, book: false };
  const gbhArgs = [];
  const rt = makeRt({
    isCharacterValid: (c) => !gates.char && c != null && c.valid !== false,
    isAbilityValid: (ab) => !gates.ability && ab != null && ab.valid !== false,
    isAbilityBookValid: () => !gates.book,
    gbh: (p, a) => { gbhArgs.push([p.id, a.id]); return 42; },
  });
  const a = ability({ id: 'a' });

  // 非 Player / caster 空 → 1，且不调用任何校验
  assert.equal(vh(ctxOf({ caster: enemy(), ability: a }), rt), 1);
  assert.equal(vh(ctxOf({ caster: null, ability: a }), rt), 1);
  assert.deepEqual(rt.calls, []);

  // vi 无效 → 1
  gates.char = true;
  assert.equal(vh(ctxOf({ caster: player({ id: 'p' }), ability: a }), rt), 1);
  assert.deepEqual(names(rt), ['isCharacterValid']);
  gates.char = false;

  rt.calls.length = 0;
  // msa 空 → 1
  assert.equal(vh(ctxOf({ caster: player({ id: 'p' }), ability: null }), rt), 1);
  assert.deepEqual(names(rt), ['isCharacterValid']);

  // msa 无效 → 1
  rt.calls.length = 0;
  assert.equal(vh(ctxOf({ caster: player({ id: 'p' }), ability: ability({ id: 'x', valid: false }) }), rt), 1);
  assert.deepEqual(names(rt), ['isCharacterValid', 'isAbilityValid']);

  // book 单例无效 → 1
  rt.calls.length = 0;
  gates.book = true;
  assert.equal(vh(ctxOf({ caster: player({ id: 'p' }), ability: a }), rt), 1);
  assert.deepEqual(names(rt), ['isCharacterValid', 'isAbilityValid', 'isAbilityBookValid']);
  gates.book = false;

  // 全通过 → gbh(player, msa)
  rt.calls.length = 0;
  assert.equal(vh(ctxOf({ caster: player({ id: 'p' }), ability: a }), rt), 42);
  assert.deepEqual(names(rt), ['isCharacterValid', 'isAbilityValid', 'isAbilityBookValid', 'gbh']);
  assert.deepEqual(gbhArgs, [['p', 'a']]);
});

/* ================================================================== *
 * c.vq / c.vm
 * ================================================================== */

test('vq：caster 空/无效 → 1.5f，且不取 stat', () => {
  let statCalls = 0;
  const rt = makeRt({ stat: () => { statCalls += 1; return 99; } });
  assert.equal(vq(ctxOf({ caster: null }), null, rt), 1.5);
  assert.equal(vq(ctxOf({ caster: player({ valid: false }) }), null, rt), 1.5);
  assert.equal(statCalls, 0);
});

test('vq：baf(5)+msu+（Player 且 a 有效）gdq，f32 逐次加', () => {
  const a = ability({ id: 'a' });
  const caster = player({ id: 'p' });
  const rt = makeRt({ stat: (c, id) => (id === 5 ? 2 : 0), gdq: () => 0.5 });
  const ctx = ctxOf({ caster, ability: a, msu: 0.25 });

  // f32(f32(2 + 0.25) + 0.5) = 2.75
  assert.equal(vq(ctx, a, rt), f32(f32(2 + 0.25) + 0.5));
  assert.deepEqual(names(rt), ['isCharacterValid', 'stat', 'isAbilityValid', 'gdq']);
  assert.deepEqual(called(rt, 'stat'), [['stat', 'p', 5]]);
  assert.deepEqual(called(rt, 'gdq'), [['gdq', 'p', 'a']]);

  // 非 Player：不加 gdq（即便 a 有效）
  const rtEnemy = makeRt({ stat: () => 2, gdq: () => 100 });
  assert.equal(vq(ctxOf({ caster: enemy(), ability: a, msu: 0.25 }), a, rtEnemy), f32(2 + 0.25));
  assert.deepEqual(names(rtEnemy), ['isCharacterValid', 'stat']);

  // Player，但 a 为空 / 无效 → 不加 gdq
  const rtNull = makeRt({ stat: () => 2, gdq: () => 100 });
  assert.equal(vq(ctxOf({ caster, ability: a, msu: 0 }), null, rtNull), 2);
  assert.ok(!names(rtNull).includes('gdq'));
  const rtBad = makeRt({ stat: () => 2, gdq: () => 100 });
  assert.equal(vq(ctxOf({ caster, ability: a, msu: 0 }), ability({ id: 'bad', valid: false }), rtBad), 2);
  assert.ok(!names(rtBad).includes('gdq'));
});

test('vq：a 与 c.msa 的 Unity == 矩阵（双方 null/单方 null 无效对象）', () => {
  const stat = { 5: 2.0 };
  const msu = 0.5;
  const run = (msa, arg) => {
    const rt = makeRt({ stat: (c, id) => stat[id] ?? 0 });
    return vq(ctxOf({ caster: enemy({ id: 'e' }), ability: msa, msu }), arg, rt);
  };
  const a = ability({ id: 'a' });
  const b = ability({ id: 'b' });
  const badges = ability({ id: 'bad', valid: false });

  assert.equal(run(null, null), f32(2 + msu)); // 双方 null
  assert.equal(run(a, a), f32(2 + msu)); // 同一对象
  assert.equal(run(null, badges), f32(2 + msu)); // c.msa 空，a 无效 → 视同相等
  assert.equal(run(badges, null), f32(2 + msu)); // c.msa 无效，a 空 → 相等
  assert.equal(run(null, a), f32(2)); // 空 vs 有效 → 不等
  assert.equal(run(a, null), f32(2)); // 有效 vs 空 → 不等
  assert.equal(run(a, b), f32(2)); // 不同有效对象
  assert.equal(run(a, badges), f32(2)); // 不同对象，即使 a 无效也 raw 不等
  assert.equal(run(badges, ability({ id: 'bad2', valid: false })), f32(2));
});

test('vq：f32 落点（stat 值先 f32；msu/gdq 加法逐次 f32）', () => {
  // stat5=0.1 → f32；msu=0.2 → f32；m = f32(f32(0.1)+f32(0.2))
  const rt = makeRt({ stat: (c, id) => (id === 5 ? 0.1 : 0) });
  const m = vq(ctxOf({ caster: enemy(), ability: null, msu: 0.2 }), null, rt);
  assert.equal(m, f32(f32(0.1) + f32(0.2)));
  assert.notEqual(m, 0.1 + 0.2);

  // gdq 也走 f32：2 + 0.1f → f32
  const a = ability({ id: 'a' });
  const caster = player({ id: 'p' });
  const rt2 = makeRt({ stat: () => 2, gdq: () => 0.1 });
  const m2 = vq(ctxOf({ caster, ability: a, msu: 0 }), a, rt2);
  assert.equal(m2, f32(f32(2) + f32(0.1)));
});

test('vm：基础 bpu；非 Arcane 不走 gby；caster 空 NRE', () => {
  const caster = player({ id: 'p' });
  const stats = { 23: 2, 26: 1.25, 65: 0.5, 28: 3 };
  const rt = makeRt({ stat: (c, id) => stats[id] ?? 0, gby: () => 100 });

  assert.equal(vm(ctxOf({ caster }), 0, rt), (2 + 1) + 0.5);
  assert.equal(vm(ctxOf({ caster }), 3, rt), (1.25 + 1) + 0.5);
  assert.ok(!names(rt).includes('gby'));

  assert.throws(() => vm(ctxOf({ caster: null }), 0, makeRt()), TypeError);
});

test('vm：Arcane(5) 的 Player 分支：g=0 不取 stat28；gby=NaN 仍进入；double 乘区', () => {
  const a = ability({ id: 'a' });
  const caster = player({ id: 'p' });
  const base = (stat) => (c, id) => stat[id] ?? 0;

  // bpu(type=5) 取 stat28；g=1.5、stat28=3 → (3+1)+0.5 + 3*1.5 = 9.0
  const rt = makeRt({ stat: base({ 23: 2, 65: 0.5, 28: 3 }), gby: () => 1.5 });
  assert.equal(vm(ctxOf({ caster, ability: a }), 5, rt), (3 + 1) + 0.5 + 3 * 1.5);
  assert.deepEqual(called(rt, 'gby')[0], ['gby', 'p', 22, 'a']);

  // g=0 → 不取 stat28（也不做加法）
  const rtZero = makeRt({ stat: base({ 23: 2, 65: 0.5, 28: 3 }), gby: () => 0 });
  assert.equal(vm(ctxOf({ caster, ability: a }), 5, rtZero), (3 + 1) + 0.5);
  assert.deepEqual(called(rtZero, 'stat').map((c) => c[2]), [28, 65]);

  // g=NaN → g !== 0 为真 → 取 stat28，结果 NaN
  const rtNan = makeRt({ stat: base({ 23: 2, 65: 0.5, 28: 3 }), gby: () => NaN });
  assert.ok(Number.isNaN(vm(ctxOf({ caster, ability: a }), 5, rtNan)));
  assert.deepEqual(called(rtNan, 'stat').map((c) => c[2]), [28, 65, 28]);

  // double 落点：0.1 * (double)f32(1/3)（不是 f32 乘法）
  const g = f32(1 / 3);
  const rtDouble = makeRt({ stat: base({ 23: 2, 65: 0.5, 28: 0.1 }), gby: () => 1 / 3 });
  const v = vm(ctxOf({ caster, ability: a }), 5, rtDouble);
  assert.equal(v, (0.1 + 1) + 0.5 + 0.1 * g);
  assert.notEqual(v, (0.1 + 1) + 0.5 + f32(0.1 * g));

  // 非 Player：不走 Arcane 分支
  const rtEnemy = makeRt({ stat: base({ 23: 2, 65: 0.5, 28: 3 }), gby: () => 1.5 });
  assert.equal(vm(ctxOf({ caster: enemy({ id: 'e' }), ability: a }), 5, rtEnemy), (3 + 1) + 0.5);
  assert.ok(!names(rtEnemy).includes('gby'));

  // Player，但 ability 空/无效 → 不走分支
  const rtNoAb = makeRt({ stat: base({ 23: 2, 65: 0.5, 28: 3 }), gby: () => 1.5 });
  assert.equal(vm(ctxOf({ caster, ability: null }), 5, rtNoAb), (3 + 1) + 0.5);
  assert.ok(!names(rtNoAb).includes('gby'));
  const rtBadAb = makeRt({ stat: base({ 23: 2, 65: 0.5, 28: 3 }), gby: () => 1.5 });
  assert.equal(vm(ctxOf({ caster, ability: ability({ id: 'bad', valid: false }) }), 5, rtBadAb), (3 + 1) + 0.5);
  assert.ok(!names(rtBadAb).includes('gby'));
});

/* ================================================================== *
 * gcu / Player.bpz / bpz / bpy
 * ================================================================== */

test('gcu：d 有效 → pql(d,stat)+pqa(d)；d 空/无效 → 0；f32 加法', () => {
  const d = ability({ id: 'd' });
  const a = ability({ id: 'a', inheritsBuffsFrom: d });
  const pql = new Map([[d, new Map([[2, 0.25], [1, 9]])]]);
  const pp = player({ pqa: new Map([[d, 0.5]]), pql });
  const rt = makeRt();

  assert.equal(gcu(pp, a, 2, rt), f32(0.25 + 0.5));
  assert.equal(gcu(pp, a, 1, rt), f32(9 + 0.5));
  assert.equal(gcu(pp, a, 3, rt), 0.5); // pql 无该 stat → 0 + pqa
  assert.equal(gcu(pp, ability({ id: 'n', inheritsBuffsFrom: null }), 2, rt), 0);
  const badD = ability({ id: 'd2', valid: false });
  assert.equal(gcu(pp, ability({ id: 'b', inheritsBuffsFrom: badD }), 2, rt), 0);

  // pqa 缺 d → 只有 pql 项
  assert.equal(gcu(player({ pqa: new Map(), pql }), a, 2, rt), 0.25);
  // pql 缺 d → 只有 pqa 项
  assert.equal(gcu(player({ pqa: new Map([[d, 0.75]]), pql: new Map() }), a, 2, rt), 0.75);

  // 0.2f + 0.1f 的 f32 加法
  const rt2 = makeRt();
  const pp2 = player({ pqa: new Map([[d, 0.1]]), pql: new Map([[d, new Map([[2, 0.2]])]]) });
  assert.equal(gcu(pp2, a, 2, rt2), f32(f32(0.2) + f32(0.1)));
  assert.notEqual(gcu(pp2, a, 2, rt2), 0.3);

  // 表缺失/ability 空：抛错，不伪造
  assert.throws(() => gcu(player({ pqa: null, pql }), a, 2, rt), TypeError);
  assert.throws(() => gcu(player({ pqa: new Map([[d, 0.5]]), pql: null }), a, 2, rt), TypeError);
  assert.throws(() => gcu(pp, null, 2, rt), TypeError);
});

test('bpz：Character 恒返回 0，且不读表/不调回调', () => {
  const rt = makeRt();
  assert.equal(bpz(enemy({ id: 'e' }), null, rt), 0);
  assert.equal(bpz(enemy({ id: 'e' }), ability({ id: 'a' }), rt), 0);
  assert.equal(bpz({ id: 'plain' }, ability({ id: 'a' }), rt), 0);
  assert.equal(bpz(null, null, rt), 0);
  assert.deepEqual(rt.calls, []);
});

test('Player.bpz：ppi 标签循环 + pqa + gcu + clamp*pog + gby（f32 累加）', () => {
  const d = ability({ id: 'd' });
  const a = ability({ id: 'a', tags: [2, 0], inheritsBuffsFrom: d });
  const pp = player({
    id: 'p',
    ppi: new Map([[0, 0.25], [1, 0.5], [2, 0.125]]),
    pqa: new Map([[a, 0.25], [d, 0.5]]),
    pql: new Map([[d, new Map([[2, 0.125]])]]),
    nej: 5,
    pog: 2,
  });
  const stat = { 14: 10 };
  const rt = makeRt({ stat: (c, id) => stat[id] ?? 0, gby: (c, s, ab) => (s === 2 ? 0.75 : 0) });

  const v = playerBpz(pp, a, rt);
  // s = 0.25 + 0.125 = 0.375; + pqa 0.25 = 0.625; gcu = 0.125+0.5 = 0.625;
  // s1 = 1.25; cap64=10 > 0, raw=0.5, r=0.5; r*pog=1 → s2=2.25; + gby 0.75 = 3.0
  assert.equal(v, 3.0);
  assert.deepEqual(called(rt, 'stat'), [['stat', 'p', 14]]);
  assert.deepEqual(called(rt, 'gby'), [['gby', 'p', 2, 'a']]);
});

test('Player.bpz：clamp 各分支（nej<0 / =cap / >cap / cap<=0 / NaN）与 f32 除法', () => {
  const run = ({ stat14 = 10, nej = 5, pog = 1, gby = 0 } = {}) => {
    const a = ability({ id: 'a' });
    const pp = player({
      id: 'p', ppi: new Map(), pqa: new Map(), pql: new Map(), nej, pog,
    });
    const rt = makeRt({ stat: (c, id) => (id === 14 ? stat14 : 0), gby: () => gby });
    return playerBpz(pp, a, rt);
  };

  assert.equal(run({ nej: -5 }), 0); // raw=-0.5 → 0
  assert.equal(run({ nej: 10 }), 1); // raw=1
  assert.equal(run({ nej: 25 }), 1); // raw=2.5 → 1
  assert.equal(run({ nej: 5, stat14: 0 }), 0); // cap64=0 → r=0
  assert.equal(run({ nej: 5, stat14: -3 }), 0); // cap64<0 → r=0
  assert.equal(run({ nej: 5, stat14: 0.9 }), 0); // trunc→0 → r=0
  assert.ok(Number.isNaN(run({ nej: NaN }))); // NaN 透传

  // f32 除法：f32(f32(1)/f32(3))
  assert.equal(run({ nej: 1, stat14: 3 }), f32(1 / 3));
  // pog 乘法先 f32：r=0.5，pog=0.1 → f32(0.5*0.1f)
  assert.equal(run({ nej: 5, stat14: 10, pog: 0.1 }), f32(0.5 * f32(0.1)));
});

test('Player.bpz：缺表/ability 空抛错；Tags 为 null 抛 NRE；pqa 缺失按 0；rt.wd 覆盖', () => {
  const a = ability({ id: 'a', tags: [] });
  const base = { id: 'p', ppi: new Map(), pqa: new Map(), pql: new Map(), nej: 0, pog: 0 };

  assert.throws(() => playerBpz({ ...base, ppi: null }, a, makeRt()), TypeError);
  assert.throws(() => playerBpz({ ...base, pqa: null }, a, makeRt()), TypeError);
  assert.throws(() => playerBpz(base, null, makeRt()), TypeError);

  // ppi 有项但 Tags=null（无 rt.wd）→ NRE
  const aNullTags = ability({ id: 'a', tags: null });
  const ppNullTags = { ...base, ppi: new Map([[0, 1]]), nej: 1 };
  assert.throws(() => playerBpz(ppNullTags, aNullTags, makeRt()), TypeError);

  // pqa 缺 a → 按 0；gby=0；cap64=0
  const rt = makeRt({ stat: () => 0 });
  const pp = { ...base, ppi: new Map([[0, 0.5]]), nej: 1 };
  assert.equal(playerBpz(pp, ability({ id: 'a', tags: [0] }), rt), 0.5);

  // rt.wd 覆盖：ability.tags 为空/无关，wd 决定标签命中
  const wdCalls = [];
  const rtWd = makeRt({
    stat: () => 0,
    wd: (ab, tag) => { wdCalls.push(tag); return tag === 1; },
  });
  const pp2 = { ...base, ppi: new Map([[0, 1], [1, 2]]), nej: 1 };
  assert.equal(playerBpz(pp2, ability({ id: 'a', tags: null }), rtWd), 2);
  assert.deepEqual(wdCalls, [0, 1]);
});

test('bpy：Character 路径（wd 门控/stat 调用序/1.0 基数/blh 乘）', () => {
  const c = enemy({ id: 'e1' });
  const a = ability({ id: 'a', tags: [0, 2] });
  const rt = makeRt({
    wd: (ab, tag) => tag === 0 || tag === 2,
    stat: (ch, id) => ({ 33: 0.5, 34: 0.7, 61: 1.25 }[id] ?? 0),
    blh: () => 1.2,
  });
  const v = bpy(c, a, rt);
  assert.equal(v, 1.2 * (((1.0 + 0.5) + 0) + 1.25 + 0));
  assert.deepEqual(names(rt), ['wd', 'stat', 'wd', 'wd', 'stat', 'blh']);
  assert.deepEqual(called(rt, 'wd').map((x) => x[2]), [0, 1, 2]);

  // 无标签命中：sum=1.0，无 stat
  const rtNone = makeRt({ stat: () => 9, blh: () => 2 });
  assert.equal(bpy(c, ability({ id: 'a', tags: [] }), rtNone), 2);
  assert.deepEqual(names(rtNone), ['blh']); // 内部 wd 非 rt 回调，默认 Tags 无命中

  // rt.wd 覆盖 ability.tags
  const rtWd = makeRt({
    wd: (ab, tag) => tag === 1,
    stat: (ch, id) => (id === 34 ? 0.7 : 0),
    blh: () => 1,
  });
  assert.equal(bpy(c, ability({ id: 'a', tags: [0] }), rtWd), 1.7);
  assert.deepEqual(called(rtWd, 'stat'), [['stat', 'e1', 34]]);

  // Tags=null 且无 rt.wd → AbilityData.wd 抛 NRE（0x4a1020：Tags==null → 0x365eb0）
  const rtNullTags = makeRt({ blh: () => 2 });
  assert.throws(() => bpy(c, ability({ id: 'a', tags: null }), rtNullTags), TypeError);

  // ability null / controller null → NRE
  assert.throws(() => bpy(c, null, makeRt()), TypeError);
  const cNoCtrl = enemy({ id: 'e2' });
  delete cNoCtrl.controller;
  assert.throws(() => bpy(cNoCtrl, ability({ id: 'a', tags: [] }), makeRt()), TypeError);
});

test('bpy：Player 路径走 Player.bpz，f32 结果以 double 并入 sum', () => {
  const a = ability({ id: 'a', tags: [0] });
  const pp = player({
    id: 'p1',
    ppi: new Map([[0, 0.5]]),
    pqa: new Map(),
    pql: new Map(),
    nej: 0,
    pog: 0,
  });
  const rt = makeRt({
    stat: (ch, id) => (id === 14 ? 0 : 0),
    gby: (pl, s) => (s === 2 ? 1.25 : 0),
    blh: () => 2,
  });
  // bpz = 0.5 + 1.25 = 1.75；bpy sum = 1 + 0 + 1.75 = 2.75；×2 = 5.5
  assert.equal(bpy(pp, a, rt), 5.5);
  assert.deepEqual(called(rt, 'gby')[0], ['gby', 'p1', 2, 'a']);
  assert.deepEqual(called(rt, 'blh')[0], ['blh', 'ctrl-p1', 'a']);

  // f32 落点：ppi=0.1 → bpz 为 f32(0.1)，再以 double 加到 sum
  const rtF = makeRt({
    stat: () => 0,
    gby: () => 0,
    blh: () => 1,
  });
  const ppF = player({
    id: 'p2', ppi: new Map([[0, 0.1]]), pqa: new Map(), pql: new Map(), nej: 0, pog: 0,
  });
  const v = bpy(ppF, ability({ id: 'a', tags: [0] }), rtF);
  assert.equal(v, 1.0 + f32(0.1));
  assert.notEqual(v, 1.1);
});

/* ================================================================== *
 * bpr / bpf
 * ================================================================== */

test('bpr：基本 f32 链、baf(4) 上限、target 无效跳过 bli', () => {
  const caster = player({ id: 'p' });
  const target = enemy({ id: 'e', valid: true });
  const a = ability({ id: 'a' });

  const rt = makeRt({
    stat: (c, id) => (id === 4 ? 0.1 : 0),
    bli: () => 0.2,
    bps: () => 0.1,
  });
  const expected = f32(baf(4, f32(f32(f32(baf(4, 0.1)) + f32(0.2)) + f32(0.1))));
  assert.equal(bpr(caster, target, a, rt), expected);
  assert.notEqual(bpr(caster, target, a, rt), 0.1 + 0.2 + 0.1);

  // baf(4) 上限：0.9 + bli 0.1 + bps 0 → 先钳到 0.85
  const rtCap = makeRt({ stat: () => 0.9, bli: () => 0.1, bps: () => 0 });
  assert.equal(bpr(caster, target, a, rtCap), f32(0.85));
  assert.notEqual(bpr(caster, target, a, rtCap), 0.85);
  // 0.84+0.02 = 0.86 → 0.85
  const rtCap2 = makeRt({ stat: () => 0.84, bli: () => 0.02, bps: () => 0 });
  assert.equal(bpr(caster, target, a, rtCap2), f32(0.85));

  // target 无效 → 不调 bli（不碰 controller），bps 仍调用
  let bliCalls = 0;
  const rtDead = makeRt({
    stat: () => 0.5,
    bli: () => { bliCalls += 1; return 0.5; },
    bps: () => 0.3,
  });
  const dead = enemy({ id: 'dead', valid: false });
  const vDead = bpr(caster, dead, a, rtDead);
  assert.equal(bliCalls, 0);
  assert.equal(vDead, f32(baf(4, f32(f32(0.5) + 0.3))));
  assert.deepEqual(called(rtDead, 'bps').length, 1);
});

test('bpr：回调参数与调用顺序（stat → isCharacterValid → bli → bps）', () => {
  const seq = [];
  const rt = {
    stat: (c, id) => { seq.push(['stat', c.id, id]); return 0.5; },
    isCharacterValid: (t) => { seq.push(['isCharacterValid', t.id]); return true; },
    bli: (ctrl, t) => { seq.push(['bli', ctrl.owner, t.id]); return 0.1; },
    bps: (c, t, ab) => { seq.push(['bps', c.id, t.id, ab?.id ?? null]); return 0.2; },
  };
  const caster = player({ id: 'p' });
  const target = enemy({ id: 'e' });
  const v = bpr(caster, target, null, rt);
  assert.equal(v, f32(baf(4, f32(f32(f32(0.5) + 0.1) + 0.2))));
  assert.deepEqual(seq, [
    ['stat', 'p', 4],
    ['isCharacterValid', 'e'],
    ['bli', 'e1', 'p'],
    ['bps', 'p', 'e', null],
  ]);

  // target 有效但 target.controller 为空 → NRE（取的是 target[+0x130]）
  const targetNoCtrl = enemy({ id: 'e2' });
  delete targetNoCtrl.controller;
  assert.throws(() => bpr(caster, targetNoCtrl, null, makeRt({
    isCharacterValid: () => true, bli: () => 0, bps: () => 0,
  })), TypeError);

  // caster 自身没有 controller 不影响 bpr
  const casterNoCtrl = player({ id: 'p2' });
  delete casterNoCtrl.controller;
  assert.doesNotThrow(() => bpr(casterNoCtrl, target, null, makeRt({
    isCharacterValid: () => true, bli: () => 0, bps: () => 0,
  })));

  // target 为空 → 跳过 bli，bps 仍以 (caster, null, ability) 调用
  const seq2 = [];
  const rt2 = makeRt({
    stat: () => 0,
    bps: (c, t, ab) => { seq2.push([c.id, t?.id ?? null, ab]); return 0 },
  });
  bpr(caster, null, null, rt2);
  assert.deepEqual(seq2, [['p', null, null]]);
});

test('bpf：Character 恒 false；Enemy 仅 encounterType 1/2 为 true；rt.bpf 优先', () => {
  assert.equal(bpf(enemy({ encounterType: 1 })), true);
  assert.equal(bpf(enemy({ encounterType: 2 })), true);
  assert.equal(bpf(enemy({ encounterType: 0 })), false);
  assert.equal(bpf(enemy({ encounterType: 3 })), false);
  assert.equal(bpf(player({ encounterType: 1 })), false);
  assert.equal(bpf(null), false);
  assert.equal(bpf({ encounterType: 1 }), false); // 无 isEnemy 标记，非 Enemy

  assert.equal(bpf(player(), { bpf: () => true }), true);
  assert.equal(bpf(enemy({ encounterType: 1 }), { bpf: () => false }), false);
  assert.equal(bpf({ encounterType: 2 }, { isEnemy: () => true }), true);
});

/* ================================================================== *
 * c.vn
 * ================================================================== */

test('vn：canCrit=false 且 isDirect=false → 返回 base，零回调', () => {
  const a = ability({ id: 'a' });
  const rt = makeRt();
  const ctx = ctxOf({ caster: player(), ability: a });
  assert.deepEqual(vn(ctx, 100, enemy(), false, false, rt), { value: 100, crit: false });
  assert.deepEqual(rt.calls, []);
});

test('vn：canCrit=false 但 isDirect=true → forced 判定仍执行；crit=false，不进暴击/随机路径', () => {
  const a = ability({ id: 'a' });
  const caster = player({ id: 'p' });
  const parent = { caster, ability: a, msp: false, msw: 1, msz: 2, mta: 1 };
  const ctx = ctxOf({ caster, ability: a, parent });
  const rt = makeRt();
  const r = vn(ctx, 100, enemy(), false, true, rt);
  assert.deepEqual(r, { value: 100, crit: false });
  // vb 已执行（isAbilityValid），但没有 randomValue/bpr/vq/gby/gcd
  assert.deepEqual(names(rt), ['isAbilityValid']);

  // isDirect=true、canCrit=false、parent 空：vb 抛 NRE（force 判定在 CanCrit 检查之前）
  const rt2 = makeRt();
  assert.throws(() => vn(ctxOf({ caster, ability: a, parent: null }), 100, enemy(), false, true, rt2), TypeError);
  assert.deepEqual(names(rt2), []);
});

test('vn：随机暴击成功 → vq+gdq+gcd、red 缩放、gby23 乘区；f32 critMul 与 f64 base', () => {
  const a = ability({ id: 'a' });
  const caster = player({ id: 'p' });
  const target = enemy({ id: 'e' });
  const parent = { caster, ability: a, msp: false, msw: 5, msz: 0, mta: 1 };
  const ctx = ctxOf({ caster, ability: a, parent, msp: false, msu: 0 });

  const statMap = { 4: 0.5, 5: 2.0, 23: 2.0, 60: 0.2, 65: 0 };
  const rt = makeRt({
    stat: (c, id) => statMap[id] ?? 0,
    gcd: () => 1.0,
    gdq: () => 0.5,
    gby: (p, s) => (s === 23 ? 0.5 : 0),
    bli: () => 0,
    bps: () => 0.5,
    randomValue: () => 0.25,
  });

  const r = vn(ctx, 100, target, true, false, rt);

  // 期望按指令逐步复算：
  // bpr = f32(baf(4, f32(f32(0.5)+0)+0.5)) = 0.85（bps 0.5 使和到 1.0 被 baf(4) 钳到 0.85）> 0.25
  // m = f32(f32(baf(5,2)+0) + gdq 0.5) = 2.5；+ gcd 1.0 → 3.5
  // t1 = f32(1 - f32(0.2))；cm = f32(t1*3.5*1)
  const m0 = f32(baf(5, 2.0) + 0);
  const m1 = f32(m0 + f32(0.5));
  const m2 = f32(m1 + f32(1.0));
  const t1 = f32(1.0 - Math.max(0, f32(baf(60, 0.2))));
  const cm = f32(f32(t1 * m2) * f32(1.0));
  const afterCrit = 100 * (1.0 + cm);
  const expected = afterCrit * (1.0 + f32(0.5));
  assert.deepEqual(r, { value: expected, crit: true });
  // 0.2 不是二进制精确数 → t1 在 f32 下为 0.8000000119…，结果 != 570
  assert.notEqual(expected, 570);

  // 关键调用存在且顺序正确片段：randomValue 先于 BPR 的 stat4；gcd 在 gdq 后；stat60 在 gcd 后；gby23 最后
  assert.deepEqual(called(rt, 'gby'), [['gby', 'p', 23, 'a']]);
  assert.deepEqual(called(rt, 'gcd'), [['gcd', 'p', 'e']]);
  assert.deepEqual(called(rt, 'gdq'), [['gdq', 'p', 'a']]);
  const ns = names(rt);
  assert.ok(ns.indexOf('randomValue') < ns.indexOf('gcd'));
  assert.ok(ns.indexOf('gdq') < ns.indexOf('stat60') || called(rt, 'stat').some((c) => c[2] === 60));
  assert.equal(ns[ns.length - 1], 'gby');

  // 本次 isDirect=false：即使 parent.msw=5 也不乘 msw
  assert.equal(vn({ ...ctx }, 100, target, true, false, rt).value, expected);
});

test('vn：随机暴击失败（chance <= random / 相等 / NaN）→ crit=false，返回 base，无暴击路径调用', () => {
  const a = ability({ id: 'a' });
  const caster = player({ id: 'p' });
  const baseRt = (handlers) => makeRt({
    stat: (c, id) => (id === 4 ? 0.5 : 0),
    bps: () => 0.5, // bpr = 0.85
    ...handlers,
  });
  const ctx = ctxOf({ caster, ability: a });

  const rtEq = baseRt({ randomValue: () => f32(0.85) }); // 0.85 > 0.85 false（seta）
  assert.deepEqual(vn(ctx, 100, enemy(), true, false, rtEq), { value: 100, crit: false });
  assert.ok(!names(rtEq).includes('gby'));
  assert.ok(!names(rtEq).includes('gcd'));
  assert.ok(!called(rtEq, 'stat').some((c) => c[2] === 5));

  const rtAbove = baseRt({ randomValue: () => 0.9 });
  assert.deepEqual(vn(ctx, 100, enemy(), true, false, rtAbove), { value: 100, crit: false });

  const rtNan = baseRt({ randomValue: () => NaN });
  assert.deepEqual(vn(ctx, 100, enemy(), true, false, rtNan), { value: 100, crit: false });

  const rtChanceNan = baseRt({ randomValue: () => 0.25, bps: () => NaN });
  assert.deepEqual(vn(ctx, 100, enemy(), true, false, rtChanceNan), { value: 100, crit: false });
});

test('vn：forced 暴击（CanCrit=1、IsDirect=1、vb 成立、双 msp 假）→ 跳过 Random/bpr，forced 乘区、gby、msw 生效', () => {
  const a = ability({ id: 'a' });
  const caster = player({ id: 'p' });
  const target = enemy({ id: 'e', encounterType: 1 }); // bpf → true
  const parent = { caster, ability: a, msp: false, msw: 2, msz: 2, mta: 1 };
  const ctx = ctxOf({ caster, ability: a, parent, msp: false, msu: 0 });

  const statMap = { 5: 2.0, 60: 0.2 };
  const rt = makeRt({
    stat: (c, id) => statMap[id] ?? 0,
    gcd: () => 1.0,
    gdq: () => 0.5,
    gby: (p, s) => (s === 23 ? 0.5 : 0),
  });
  const r = vn(ctx, 100, target, true, true, rt);
  assert.equal(r.crit, true);

  const m = f32(f32(f32(baf(5, 2.0) + 0) + f32(0.5)) + 1.0);
  const t1 = f32(1.0 - Math.max(0, f32(baf(60, 0.2))));
  const cm = f32(f32(t1 * m) * f32(2.0));
  const afterCrit = 100 * (1.0 + cm);
  const afterGby = afterCrit * (1.0 + f32(0.5));
  const expected = afterGby * f32(2.0);
  assert.deepEqual(r, { value: expected, crit: true });

  // 没有走 random / bpr
  assert.ok(!names(rt).includes('randomValue'));
  assert.ok(!called(rt, 'stat').some((c) => c[2] === 4));
  assert.ok(!names(rt).includes('bps'));
  assert.ok(!names(rt).includes('bli'));
  // 两次 vb（forced 判定 + msw 门控），gby23 在 msw 前
  assert.equal(called(rt, 'gby').length, 1);
  assert.ok(names(rt).indexOf('gby') < names(rt).indexOf('isEnemy')); // msw 的 bpf 在其后
});

test('vn：forced 门控矩阵（CanCrit=0 / IsDirect=0 / c.msp / parent.msp / ms z<=0 或 NaN / vb false）', () => {
  const build = (over = {}) => {
    const a = ability({ id: 'a' });
    const caster = player({ id: 'p' });
    const target = enemy({ id: 'e' });
    const parent = {
      caster, ability: a, msp: false, msw: 2, msz: 3, mta: 1, ...(over.parent ?? {}),
    };
    const ctx = ctxOf({ caster, ability: a, parent, msp: false, msu: 0, ...(over.ctx ?? {}) });
    const rt = makeRt({
      stat: (c, id) => (id === 4 ? 0.5 : id === 5 ? 2 : 0),
      bps: () => 0.5, // bpr = 0.85
      randomValue: () => 0.9, // 0.85 > 0.9 false → 非暴击
      ...(over.rt ?? {}),
    });
    return { target, ctx, rt };
  };

  const gates = [
    ['IsDirect=0', { callDirect: false }],
    ['c.msp=1', { ctx: { msp: true } }],
    ['parent.msp=1', { parent: { msp: true } }],
    ['parent.msz=0', { parent: { msz: 0 } }],
    ['parent.msz=-1', { parent: { msz: -1 } }],
    ['parent.msz=NaN', { parent: { msz: NaN } }],
    ['vb=false（parent.caster 不同）', { parent: { caster: player({ id: 'other' }) } }],
  ];
  for (const [label, over] of gates) {
    const s = build(over);
    const isDirect = over.callDirect ?? true;
    const r = vn(s.ctx, 100, s.target, true, isDirect, s.rt);
    assert.deepEqual(r, { value: 100, crit: false }, label);
    assert.ok(names(s.rt).includes('randomValue'), `randomValue called: ${label}`);
    assert.ok(!names(s.rt).includes('gby'), `gby skipped: ${label}`);
    assert.ok(!called(s.rt, 'stat').some((c) => c[2] === 5), `vq skipped: ${label}`);
  }

  // 对照：同数据、msz=3、isDirect=1、双 msp 假 → forced 暴击，不走 random
  const ok = build({});
  const rOk = vn(ok.ctx, 100, ok.target, true, true, ok.rt);
  assert.equal(rOk.crit, true);
  assert.ok(!names(ok.rt).includes('randomValue'));
  assert.ok(rOk.value > 100);
});

test('vn：vq 无效 caster 回退 1.5、gby23 有效性门控（无效 Player 不走 gby/gdq/stat5，仍走 gcd）', () => {
  const a = ability({ id: 'a' });
  const caster = player({ id: 'p', valid: false });
  const target = enemy({ id: 'e' });
  const parent = { caster, ability: a, msp: false, msw: 2, msz: 2, mta: 1 };
  const ctx = ctxOf({ caster, ability: a, parent, msu: 0 });
  const statMap = { 5: 2, 60: 0 };
  const rt = makeRt({
    stat: (c, id) => statMap[id] ?? 0,
    gcd: () => 0,
    gdq: () => 5,
    gby: () => 5,
  });
  // vb 只看 parent.caster===caster 与 msa，不看 caster 有效性 → forced=2 暴击
  const r = vn(ctx, 100, target, true, true, rt);
  // vq：caster 无效 → 1.5；gcd 0 → m=1.5；red=0；cm = f32(1*1.5*2)=3；base=400；gby 跳过；msw 门控 false
  assert.deepEqual(r, { value: 400, crit: true });
  assert.ok(!called(rt, 'stat').some((c) => c[2] === 5));
  assert.ok(!names(rt).includes('gdq'));
  assert.ok(!names(rt).includes('gby'));
  assert.equal(called(rt, 'gcd').length, 1);
  assert.ok(names(rt).includes('isCharacterValid'));
});

test('vn：非 Player caster 的随机暴击 → 无 gcd/gby；isDirect=false 不乘 msw', () => {
  const a = ability({ id: 'a' });
  const caster = enemy({ id: 'c' });
  const target = enemy({ id: 't' });
  const parent = { caster, ability: a, msp: false, msw: 2, msz: 0, mta: 1 };
  const ctx = ctxOf({ caster, ability: a, parent, msu: 0 });

  const rt = makeRt({
    stat: (c, id) => ({ 4: 0.5, 5: 2, 60: 0 }[id] ?? 0),
    bps: () => 0.5,
    bli: () => 0,
    randomValue: () => 0.25,
    gcd: () => 100,
    gdq: () => 100,
    gby: () => 100,
  });
  const r = vn(ctx, 100, target, true, false, rt);
  // m = f32(2+0)=2；cm = f32(1*2*1)=2；base=300；无 gby；无 msw
  assert.deepEqual(r, { value: 300, crit: true });
  assert.ok(!names(rt).includes('gcd'));
  assert.ok(!names(rt).includes('gdq'));
  assert.ok(!names(rt).includes('gby'));
  // 基类 Character.bps 恒 0：非 Player 不调用 rt.bps（bpr = f32(baf(4, 0.5)) = 0.5）
  assert.ok(!names(rt).includes('bps'));
});

test('vn：f32/f64 落点（critMul 全 f32、gby/msw 为 float→double、base 保持 double）', () => {
  const a = ability({ id: 'a' });

  // --- 随机暴击、非 Player：m 的 f32 链 vs 纯 double ---
  {
    const caster = enemy({ id: 'c' });
    const ctx = ctxOf({ caster, ability: a, msu: 0.2 });
    const rt = makeRt({
      stat: (c, id) => ({ 4: 0.5, 5: 0.1, 60: 0.3 }[id] ?? 0),
      bps: () => 0.5,
      randomValue: () => 0.25,
    });
    const r = vn(ctx, 1e6, enemy({ id: 't' }), true, false, rt);
    const m = f32(f32(baf(5, 0.1)) + f32(0.2));
    const t1 = f32(1.0 - Math.max(0, f32(baf(60, 0.3))));
    const cm = f32(f32(t1 * m) * f32(1.0));
    assert.equal(r.value, 1e6 * (1.0 + cm));
    const doubleChain = 1e6 * (1.0 + (1.0 - 0.3) * (0.1 + 0.2 + 0.2));
    assert.notEqual(r.value, doubleChain);
    assert.equal(r.crit, true);
  }

  // --- Player 有效：gby=0.1f 以 (double) 乘 ---
  {
    const caster = player({ id: 'p' });
    const ctx = ctxOf({ caster, ability: a, msu: 0 });
    const rt = makeRt({
      stat: (c, id) => ({ 4: 0.5, 5: 2, 60: 0 }[id] ?? 0),
      gcd: () => 0,
      gdq: () => 0,
      bps: () => 0.5,
      randomValue: () => 0.25,
      gby: (p, s) => (s === 23 ? 0.1 : 0),
    });
    const r = vn(ctx, 100, enemy({ id: 't' }), true, false, rt);
    assert.equal(r.value, 300 * (1.0 + f32(0.1)));
    assert.notEqual(r.value, 330);
  }

  // --- forced 暴击：msw=0.1f 以 (double) 乘（target.bpf 为 true） ---
  {
    const caster = player({ id: 'p' });
    const target = enemy({ id: 't', encounterType: 1 });
    const parent = { caster, ability: a, msp: false, msw: 0.1, msz: 1, mta: 1 };
    const ctx = ctxOf({ caster, ability: a, parent, msu: 0 });
    const rt = makeRt({
      stat: (c, id) => ({ 5: 2, 60: 0 }[id] ?? 0),
      gcd: () => 0,
      gdq: () => 0,
      gby: () => 0,
    });
    const r = vn(ctx, 100, target, true, true, rt);
    assert.equal(r.value, 300 * f32(0.1));
    assert.notEqual(r.value, 30);
  }
});

test('vn：canCrit=true 且无 forced 时 caster 空先调 random 再抛 NRE；target 空在暴击路径抛错', () => {
  const a = ability({ id: 'a' });

  // caster 空：randomValue 已调，随后抛 TypeError
  const rt = makeRt();
  assert.throws(() => vn(ctxOf({ caster: null, ability: a }), 100, enemy(), true, false, rt), TypeError);
  assert.deepEqual(names(rt), ['randomValue']);

  // 非 Player caster 暴击、target 为空 → 在 target.stat(60) 前抛错
  const caster = enemy({ id: 'c' });
  const rt2 = makeRt({
    stat: (c, id) => ({ 4: 0.5, 5: 2 }[id] ?? 0),
    bps: () => 0.5,
    randomValue: () => 0.25,
  });
  assert.throws(() => vn(ctxOf({ caster, ability: a }), 100, null, true, false, rt2), TypeError);
});

test('vn：msw 门控矩阵（bpf / Enemy.IsEncounterBoss / 类型与 validity / rt.bpf 覆盖 / vb 门）', () => {
  const runForced = (target, rtOverrides = {}) => {
    const a = ability({ id: 'a' });
    const caster = player({ id: 'p' });
    const parent = { caster, ability: a, msp: false, msw: 2, msz: 2, mta: 1 };
    const ctx = ctxOf({ caster, ability: a, parent, msu: 0 });
    const rt = makeRt({
      stat: (c, id) => ({ 5: 2, 60: 0 }[id] ?? 0),
      gcd: () => 0, gdq: () => 0, gby: () => 0,
      ...rtOverrides,
    });
    // 期望：m=2, forced=2, red=0 → cm = f32(1*2*2)=4 → base=500；msw=2 → 1000
    return vn(ctx, 100, target, true, true, rt).value;
  };

  assert.equal(runForced(enemy({ encounterType: 1 })), 1000);
  assert.equal(runForced(enemy({ encounterType: 2 })), 1000);
  assert.equal(runForced(enemy({ encounterType: 0, isEncounterBoss: true })), 1000);
  assert.equal(runForced(enemy({ encounterType: 0, isEncounterBoss: false })), 500);
  assert.equal(runForced(enemy({ encounterType: 3, isEncounterBoss: false })), 500);
  // target 非 Enemy，即使带 IsEncounterBoss 也不触发
  assert.equal(runForced(player({ id: 't', encounterType: 1, isEncounterBoss: true })), 500);
  // target 无效不影响 bpf 类型门控
  assert.equal(runForced(enemy({ encounterType: 1, valid: false })), 1000);
  // rt.bpf 覆盖第一项
  assert.equal(runForced(enemy({ encounterType: 1 }), { bpf: () => false }), 500);
  assert.equal(runForced(player({ id: 't' }), { bpf: () => true }), 1000);
  // 第二项用 rt.isEnemy 判定
  assert.equal(runForced({ id: 'x', valid: true, controller: { owner: 'x' }, isEncounterBoss: true }, { isEnemy: () => true }), 1000);
  assert.equal(runForced({ id: 'x', valid: true, controller: { owner: 'x' }, isEncounterBoss: true }, { isEnemy: () => false }), 500);

  // isDirect=true 但 vb=false：随机暴击后 msw 仍不生效
  const a = ability({ id: 'a' });
  const caster = player({ id: 'p' });
  const parentDiff = { caster: player({ id: 'other' }), ability: a, msp: false, msw: 2, msz: 0, mta: 1 };
  const ctx = ctxOf({ caster, ability: a, parent: parentDiff, msu: 0 });
  const rtCrit = makeRt({
    stat: (c, id) => ({ 4: 0.5, 5: 2, 60: 0 }[id] ?? 0),
    bps: () => 0.5,
    randomValue: () => 0.25,
    gcd: () => 0, gdq: () => 0, gby: () => 0,
  });
  // vb false → forced 0 → 随机暴击；m=2 → cm=f32(1*2*1)=2 → base=300；msw 门控的 vb false → 不乘 2
  const r = vn(ctx, 100, enemy({ id: 't', encounterType: 1 }), true, true, rtCrit);
  assert.deepEqual(r, { value: 300, crit: true });
  assert.ok(names(rtCrit).includes('randomValue'));
});
