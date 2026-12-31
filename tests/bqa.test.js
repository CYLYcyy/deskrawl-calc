import test from 'node:test';
import assert from 'node:assert/strict';

import { f32 } from '../kernel/src/math.js';
import {
  bqp, characterBqp, playerBqp, enemyBqp,
  bqb, bpi, bqs, bqt, bqq, playerBqq, enemyBqq, bqr, bre,
} from '../kernel/src/damage/bqa.js';

/**
 * 记录每次 rt 回调（名字 + 对象参数取 id），并按 handlers 覆盖默认实现。
 * 默认实现都是“中性但真实”的桩：stat=0、caster 有效、随机数 0、blv/blu 原样返回、
 * bma 不吸收、boa=false、bnz/time=0、isSpecialAbility=false、事件/表现钩子 no-op。
 */
function makeRt(handlers = {}) {
  const calls = [];
  const impl = {
    stat: () => 0,
    isCharacterValid: (c) => c != null && c.valid !== false,
    isEnemy: (c) => c != null && c.isEnemy === true,
    randomValue: () => 0,
    blv: (_c, dmg) => dmg,
    blu: (_c, dmg) => dmg,
    bma: (_c, dmg) => ({ absorbed: false, damage: dmg }),
    boa: () => false,
    bnz: () => 0,
    time: () => 0,
    git: () => {},
    ocl: () => {},
    ocm: () => {},
    ocq: () => {},
    oct: () => {},
    isSpecialAbility: () => false,
    // 可选表现/观察钩子
    popup: () => {},
    audio: () => {},
    animTrigger: () => {},
    hitFlashOff: () => {},
    vfxHit: () => {},
    bre: () => {},
    dbn: () => {},
    playerBqr: () => {},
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

const ctrl = (extra = {}) => ({ id: 'ctrl', valid: true, vulnerable: false, immune: false, ...extra });
const target = (extra = {}) => ({
  id: 't1', isPlayer: false, isEnemy: false, hp: 100, dead: false,
  controller: ctrl(), animator: null, lastHitTime: 0, ...extra,
});
const player = (extra = {}) => target({ id: 'p1', isPlayer: true, deathPreventers: [], ...extra });
const enemy = (extra = {}) => target({
  id: 'e1', isEnemy: true,
  linkedCharacter: { id: 'link', dead: false },
  hpRatioCallback: () => {},
  ...extra,
});
const ability = (extra = {}) => ({ id: 'a1', flag160: 0, ...extra });
const caster = (extra = {}) => ({ id: 'c1', valid: true, controller: ctrl({ id: 'ctrl-c1' }), ...extra });
const hit = (extra = {}) => ({
  damage: 10, crit: false, damageType: 0, level: 1,
  isDirect: false, caster: null, ability: null, suppressTargetHitVFX: false, ...extra,
});
const names = (rt) => rt.calls.map((c) => c[0]);
const called = (rt, name) => rt.calls.filter((c) => c[0] === name);

/* ================================================================== *
 * 分派 / 入口否决 / 免疫
 * ================================================================== */

test('bqp：按目标类型分派到 Character / Player / Enemy', () => {
  // Character：无额外事件
  const rtC = makeRt();
  const c = target();
  assert.equal(bqp(c, hit(), rtC), true);
  assert.equal(c.hp, 90);
  assert.equal(c.dead, false);
  assert.equal(called(rtC, 'ocq').length, 0);
  assert.equal(called(rtC, 'stat').some((x) => x[2] === 7), false);

  // Player：HP 变化触发玩家侧事件；无敌人回调字段也工作
  const rtP = makeRt();
  const p = player();
  p.hpRatioCallback = undefined;
  assert.equal(bqp(p, hit(), rtP), true);
  assert.equal(p.hp, 90);
  assert.deepEqual(names(rtP).filter((n) => ['git', 'dbn', 'ocq', 'oct'].includes(n)),
    ['git', 'dbn', 'ocq', 'oct']);
  assert.deepEqual(called(rtP, 'oct')[0], ['oct', 10]);

  // Enemy：非死亡时上报 HP 比例
  let ratio;
  const rtE = makeRt({ stat: (t, slot) => (slot === 7 ? 100 : 0) });
  const e = enemy({ hpRatioCallback: (r) => { ratio = r; } });
  assert.equal(bqp(e, hit(), rtE), true);
  assert.equal(e.hp, 90);
  assert.equal(ratio, f32(90 / 100));
});

test('bqp：入口 dead!=0 直接 false，不触发任何回调、不扣血', () => {
  const t = target({ dead: 1, hp: 50 });
  const rt = makeRt();
  assert.equal(characterBqp(t, hit(), rt), false);
  assert.deepEqual(rt.calls, []);
  assert.equal(t.hp, 50);
  assert.equal(t.dead, 1);

  // 走分派也只多一次 isEnemy 类型检查，随后同样短路
  const rt2 = makeRt();
  const t2 = target({ dead: true, hp: 50 });
  assert.equal(bqp(t2, hit(), rt2), false);
  assert.deepEqual(names(rt2), ['isEnemy']);
  assert.equal(t2.hp, 50);
});

test('bqp：bqb 免伤（controller.immune）→ 音频 + Immune 飘字 + false', () => {
  const t = target({ controller: ctrl({ immune: true }) });
  const rt = makeRt();
  assert.equal(characterBqp(t, hit({ isDirect: true }), rt), false);
  assert.deepEqual(names(rt), ['audio', 'popup']);
  assert.deepEqual(rt.calls[0], ['audio', 0x27, false, false]);
  assert.deepEqual(rt.calls[1], ['popup', 't1', 'immune']);
  assert.equal(t.hp, 100);
  assert.equal(t.dead, false);
});

test('bqb：controller 非空且 [+0x10]!=0 才返回 byte[+0x6B]', () => {
  assert.equal(bqb(target({ controller: null })), false);
  assert.equal(bqb(target({ controller: ctrl({ valid: false, immune: true }) })), false);
  assert.equal(bqb(target({ controller: ctrl({ immune: false }) })), false);
  assert.equal(bqb(target({ controller: ctrl({ immune: true }) })), true);
});

/* ================================================================== *
 * 闪避（仅 isDirect）
 * ================================================================== */

test('bqp：闪避只在 isDirect；dodge<=0 不抽随机数', () => {
  // 非直击：不读闪避率、不抽随机
  const rt1 = makeRt({ stat: (t, slot) => (slot === 22 ? 0.5 : 0) });
  const t1 = target();
  assert.equal(characterBqp(t1, hit({ isDirect: false }), rt1), true);
  assert.equal(called(rt1, 'randomValue').length, 0);
  assert.equal(called(rt1, 'stat').some((x) => x[2] === 22), false);

  // 直击但 dodge<=0：不抽随机
  const rt2 = makeRt({ stat: () => 0 });
  const t2 = target();
  assert.equal(characterBqp(t2, hit({ isDirect: true }), rt2), true);
  assert.equal(called(rt2, 'randomValue').length, 0);

  // 直击且 dodge>0：随机数只抽一次；bpi 再读一次 bow(0x16)
  const slots = [];
  const rt3 = makeRt({
    stat: (t, slot) => { slots.push(slot); return slot === 22 ? 0.5 : 0; },
    randomValue: () => 0.9,
  });
  const t3 = target();
  assert.equal(characterBqp(t3, hit({ isDirect: true }), rt3), true);
  assert.equal(called(rt3, 'randomValue').length, 1);
  assert.deepEqual(slots, [22, 22, 8, 51, 64, 66]);
  assert.equal(t3.hp, 90);
});

test('bqp：闪避成功（bpi > roll 严格）→ Dodge 飘字 + ep.ocl → false；相等不闪', () => {
  const rt = makeRt({
    stat: (t, slot) => (slot === 22 ? 0.5 : 0),
    randomValue: () => 0.25,
  });
  const t = target({ controller: ctrl({ immune: true }) }); // 免疫优先于闪避→不加 immune 更直接
  t.controller = ctrl({ immune: false });
  assert.equal(characterBqp(t, hit({ isDirect: true }), rt), false);
  assert.deepEqual(names(rt).filter((n) => n === 'popup' || n === 'ocl'), ['popup', 'ocl']);
  assert.deepEqual(called(rt, 'popup')[0], ['popup', 't1', 'dodge']);
  assert.deepEqual(called(rt, 'ocl')[0], ['ocl', 't1']);
  assert.equal(t.hp, 100);
  assert.equal(t.dead, false);
  assert.equal(called(rt, 'hitFlashOff').length, 0);

  // roll == bpi（0.5）→ 严格大于不成立，命中
  const rt2 = makeRt({
    stat: (t, slot) => (slot === 22 ? 0.5 : 0),
    randomValue: () => 0.5,
  });
  const t2 = target();
  assert.equal(characterBqp(t2, hit({ isDirect: true }), rt2), true);
  assert.equal(t2.hp, 90);
  assert.equal(called(rt2, 'ocl').length, 0);
});

test('bqp：闪避率读两次（dodge 门与 bpi 各自 bow(0x16)）', () => {
  let n = 0;
  const rt = makeRt({
    stat: (t, slot) => {
      if (slot === 22) return ++n === 1 ? 0.5 : 0; // 第一读>0；第二读 bpi=0
      return 0;
    },
    randomValue: () => 0,
  });
  const t = target();
  assert.equal(characterBqp(t, hit({ isDirect: true }), rt), true);
  assert.equal(called(rt, 'randomValue').length, 1);
  assert.equal(n, 2);
  assert.equal(t.hp, 90);
});

test('bqp：NaN 闪避率不抽随机、不闪；NaN 减伤读数经 bqt 归 0 后抬到 1', () => {
  const rt = makeRt({ stat: () => NaN });
  const t = target();
  assert.equal(characterBqp(t, hit({ isDirect: true }), rt), true);
  assert.equal(called(rt, 'randomValue').length, 0);
  assert.equal(t.hp, 99);
});

test('bpi：max(0, f32(baf(0x16, bow(0x16))))；上限 0.85', () => {
  assert.equal(bpi(target(), makeRt({ stat: () => 0.5 })), 0.5);
  assert.equal(bpi(target(), makeRt({ stat: () => 0.9 })), f32(0.85)); // bad(22)=0.85
  assert.equal(bpi(target(), makeRt({ stat: () => -2 })), 0);
  assert.ok(Number.isNaN(bpi(target(), makeRt({ stat: () => NaN }))));
  assert.equal(bpi(target(), makeRt({ stat: () => 0.123456789 })), f32(0.123456789));
});

/* ================================================================== *
 * blv / 易伤 ×1.3 / blu / bqt / max1
 * ================================================================== */

test('bqp：caster 为 null 或无效时跳过 blv', () => {
  const rt = makeRt({ blv: () => 999 });
  const t = target();
  assert.equal(characterBqp(t, hit({ caster: { id: 'c1', valid: false, controller: ctrl() } }), rt), true);
  assert.equal(called(rt, 'blv').length, 0);
  assert.equal(called(rt, 'isCharacterValid').length, 1);
  assert.equal(t.hp, 90);

  const rt2 = makeRt({ blv: () => 999 });
  const t2 = target();
  assert.equal(characterBqp(t2, hit({ caster: null }), rt2), true);
  assert.equal(called(rt2, 'isCharacterValid').length, 0);
  assert.equal(t2.hp, 90);
});

test('bqp：blv 写回伤害且先于易伤/blu/bqt；caster[+0x130] 为空→TypeError', () => {
  const rt = makeRt({ blv: (_c, dmg) => dmg + 5 });
  const t = target();
  assert.equal(characterBqp(t, hit({ caster: caster() }), rt), true);
  assert.equal(t.hp, 85);
  assert.deepEqual(called(rt, 'blv')[0], ['blv', 'ctrl-c1', 10, 0]);
  assert.deepEqual(names(rt).slice(0, 2), ['isCharacterValid', 'blv']);

  const t2 = target();
  assert.throws(
    () => characterBqp(t2, hit({ caster: { id: 'c2', valid: true, controller: null } }), makeRt()),
    TypeError,
  );
  const rt3 = makeRt();
  delete rt3.isCharacterValid;
  assert.throws(() => characterBqp(target(), hit({ caster: caster() }), rt3), TypeError);
});

test('bqp：易伤 ×1.3 用 double Math.Round(ToEven) 后截断（5→6、15→20、25→32、45→58）', () => {
  const cases = [[5, 6], [15, 20], [25, 32], [45, 58]];
  for (const [dmg, expected] of cases) {
    const rt = makeRt();
    const t = target({ controller: ctrl({ vulnerable: true }) });
    assert.equal(characterBqp(t, hit({ damage: dmg }), rt), true);
    assert.equal(t.hp, 100 - expected, `dmg=${dmg}`);
  }
});

test('bqp：易伤只看 Ctrl 非空与 [+0x68]，不看 [+0x10]；blu/bma 则要求有效', () => {
  const rt = makeRt();
  const t = target({ controller: ctrl({ valid: false, vulnerable: true, immune: true }) });
  assert.equal(characterBqp(t, hit({ damage: 10 }), rt), true);
  assert.equal(t.hp, 87); // 10*1.3=13
  assert.equal(called(rt, 'blu').length, 0);
  assert.equal(called(rt, 'bma').length, 0);
  assert.deepEqual(called(rt, 'popup')[0], ['popup', 't1', 'hit', 13, false]);
});

test('bqp：target[+0x130] 为空 → TypeError（NRE）', () => {
  const t = target({ controller: null });
  assert.throws(() => characterBqp(t, hit(), makeRt()), TypeError);
});

test('bqp：blu 写回且先于 bqt；入参是易伤后的 long', () => {
  const log = [];
  const rt = makeRt({
    blv: (_c, dmg) => { log.push(['blv', dmg]); return dmg; },
    blu: (_c, dmg) => { log.push(['blu', dmg]); return 20; },
    stat: (t, slot) => { log.push(['stat', slot]); return 0; },
  });
  const t = target({ controller: ctrl({ vulnerable: true }) });
  assert.equal(characterBqp(t, hit({ damage: 10, caster: caster() }), rt), true);
  assert.deepEqual(log.slice(0, 4), [['blv', 10], ['blu', 13], ['stat', 8], ['stat', 51]]);
  assert.equal(log.filter((x) => x[0] === 'stat').length, 4);
  assert.equal(t.hp, 80);
});

test('bqp：bqt 无条件读槽 8/类型槽/0x40/0x42（dt=0）', () => {
  const slots = [];
  const rt = makeRt({ stat: (t, slot) => { slots.push(slot); return 0; } });
  const t = target();
  assert.equal(characterBqp(t, hit({ damage: 7, damageType: 0 }), rt), true);
  assert.deepEqual(slots, [8, 0x33, 0x40, 0x42]);
  assert.equal(t.hp, 93);
});

test('bqt：四项减伤按 (((1-d)*dmg)*(1-r))*(1-s)-f 的 f64 顺序计算', () => {
  const stats = { 8: 50, 0x33: 0.5, 0x40: 0.25, 0x42: 0.5 };
  const slots = [];
  const rt = makeRt({ stat: (t, slot) => { slots.push(slot); return stats[slot] ?? 0; } });
  assert.equal(bqt(target(), 100, 0, 1, rt), 18); // 50*0.5*0.75-0.5=18.25 → 18
  assert.deepEqual(slots, [8, 0x33, 0x40, 0x42]);

  // r/s 先转 f32 再夹取；顺序逐次 f64 乘法
  const s2 = { 8: 10, 0x33: 0.3, 0x40: 0.2, 0x42: 0.1 };
  const rt2 = makeRt({ stat: (t, slot) => s2[slot] ?? 0 });
  const d = f32(10) / (f32(10) + 50.0);
  const r = f32(0.3);
  const s = f32(0.2);
  const expected = Math.trunc((((1.0 - d) * 123) * (1.0 - r)) * (1.0 - s) - 0.1);
  assert.equal(bqt(target(), 123, 0, 1, rt2), expected);
});

test('bqs：level=max(1,level)、Physical→槽8、其余→槽9、x 先转 f32', () => {
  const seen = [];
  const rt = makeRt({
    stat: (t, slot) => { seen.push(slot); return slot === 8 ? 50 : 100; },
  });
  assert.equal(bqs(target(), 0, 1, rt), 0.5);
  assert.deepEqual(seen, [8]);
  assert.equal(bqs(target(), 1, 0, rt), 100 / 150); // level 0→1；槽 9
  assert.equal(bqs(target(), 4, -3, rt), 100 / 150); // 负数→1
  assert.equal(bqs(target(), 1, 2, rt), 100 / 200); // x=100, 100+50*2

  const rt2 = makeRt({ stat: () => 0.1 });
  const x = f32(0.1);
  assert.equal(bqs(target(), 0, 1, rt2), x / (x + 50));
  assert.notEqual(bqs(target(), 0, 1, rt2), 0.1 / (0.1 + 50));
});

test('bqt：伤害类型槽映射（Phys51/Fire52/Cold53/Lightning54/Poison49/Arcane55，其它 51）', () => {
  const cases = [
    [0, 8, 0x33], [1, 9, 0x34], [2, 9, 0x35], [3, 9, 0x36],
    [4, 9, 0x31], [5, 9, 0x37], [6, 9, 0x33], [-1, 9, 0x33], [99, 9, 0x33],
  ];
  for (const [dt, defSlot, typeSlot] of cases) {
    const slots = [];
    const rt = makeRt({ stat: (t, slot) => { slots.push(slot); return 0; } });
    assert.equal(bqt(target(), 10, dt, 1, rt), 10);
    assert.deepEqual(slots, [defSlot, typeSlot, 0x40, 0x42], `dt=${dt}`);
  }
});

test('bqt：r/s 以 f32 夹 [0,1]（NaN 透传），f 仅正有限生效', () => {
  // 负 r/s → 0
  let rt = makeRt({ stat: (t, slot) => (slot === 0x33 ? -1 : slot === 0x40 ? -2 : 0) });
  assert.equal(bqt(target(), 10, 0, 1, rt), 10);

  // f=-5 / +Infinity / NaN 都被忽略
  for (const fv of [-5, Infinity, NaN]) {
    rt = makeRt({ stat: (t, slot) => (slot === 0x42 ? fv : 0) });
    assert.equal(bqt(target(), 10, 0, 1, rt), 10, `f=${fv}`);
  }
  // f 正有限才减
  rt = makeRt({ stat: (t, slot) => (slot === 0x42 ? 3 : 0) });
  assert.equal(bqt(target(), 10, 0, 1, rt), 7);

  // r=NaN 透传 → v 非有限 → 0
  rt = makeRt({ stat: (t, slot) => (slot === 0x33 ? NaN : 0) });
  assert.equal(bqt(target(), 10, 0, 1, rt), 0);

  // 类型槽/0x40 的 baf 上限 0.9：2 → 0.9；(1-0.9)*(1-0.9)*10=0.1 → 0
  rt = makeRt({ stat: (t, slot) => (slot === 0x33 || slot === 0x40 ? 2 : 0) });
  assert.equal(bqt(target(), 10, 0, 1, rt), 0);
});

test('bqt：v<=0 或非有限返回 0；+Infinity 的 f 被忽略', () => {
  let rt = makeRt({ stat: (t, slot) => (slot === 0x42 ? 20 : 0) });
  assert.equal(bqt(target(), 10, 0, 1, rt), 0); // 10-20 < 0
  rt = makeRt({ stat: () => NaN });
  assert.equal(bqt(target(), 10, 0, 1, rt), 0);
  rt = makeRt({ stat: (t, slot) => (slot === 0x42 ? Infinity : 0) });
  assert.equal(bqt(target(), 10, 0, 1, rt), 10);
});

test('bqp：bqt 归 0 后 max1 抬到 1；HP 下限 0', () => {
  // blv 返回 0 → bqt(0)=0 → 1
  const rt = makeRt({ blv: () => 0 });
  const t = target({ hp: 5 });
  assert.equal(characterBqp(t, hit({ damage: 10, caster: caster() }), rt), true);
  assert.equal(t.hp, 4);

  // HP 5 - 100 → 0
  const rt2 = makeRt();
  const t2 = target({ hp: 5 });
  assert.equal(characterBqp(t2, hit({ damage: 100 }), rt2), true);
  assert.equal(t2.hp, 0);
  assert.equal(t2.dead, true);
});

/* ================================================================== *
 * 护盾 bma
 * ================================================================== */

test('bqp：bma 全吸收（absorbed 且 ref<=0）→ Absorbed 飘字 + hitFlashOff + true 早退', () => {
  const rt = makeRt({ bma: () => ({ absorbed: true, damage: 0 }) });
  const t = target({ hp: 40 });
  assert.equal(characterBqp(t, hit({ damage: 10, isDirect: true, caster: caster() }), rt), true);
  assert.equal(t.hp, 40);
  assert.equal(t.dead, false);
  assert.deepEqual(called(rt, 'popup').map((c) => c[2]), ['absorbed']);
  assert.equal(called(rt, 'hitFlashOff').length, 1);
  assert.equal(called(rt, 'vfxHit').length, 0);
  assert.equal(called(rt, 'animTrigger').length, 0);
  assert.equal(called(rt, 'boa').length, 0);
  assert.equal(called(rt, 'bre').length, 0);
});

test('bqp：bma absorbed=true 且 ref>0（部分吸收）→ 继续扣血', () => {
  const rt = makeRt({ bma: (_c, dmg) => ({ absorbed: true, damage: dmg - 6 }) });
  const t = target({ hp: 100 });
  assert.equal(characterBqp(t, hit({ damage: 10 }), rt), true);
  assert.equal(t.hp, 96);
  assert.deepEqual(called(rt, 'popup').map((c) => c[2]), ['absorbed', 'hit']);
  assert.equal(t.dead, false);
});

test('bqp：bma absorbed=false 时 ref 写回值仍生效（0x6a298d reload）', () => {
  const rt = makeRt({ bma: () => ({ absorbed: false, damage: 3 }) });
  const t = target({ hp: 100 });
  assert.equal(characterBqp(t, hit({ damage: 10 }), rt), true);
  assert.equal(t.hp, 97);
  assert.deepEqual(called(rt, 'popup').map((c) => c[2]), ['hit']);
});

test('bqp：rt.bma 返回形状非法、缺回调或省略 damage 的契约', () => {
  assert.throws(() => characterBqp(target(), hit(), makeRt({ bma: () => true })), TypeError);
  assert.throws(
    () => characterBqp(target(), hit(), makeRt({ bma: () => ({ absorbed: 1, damage: 0 }) })),
    TypeError,
  );
  assert.throws(
    () => characterBqp(target(), hit(), makeRt({ bma: () => ({ absorbed: true, damage: 'x' }) })),
    TypeError,
  );
  const rt = makeRt();
  delete rt.bma;
  assert.throws(() => characterBqp(target(), hit(), rt), TypeError);

  // 省略 damage → 保持原 dmg（ref 未写）
  const rt2 = makeRt({ bma: () => ({ absorbed: false }) });
  const t2 = target();
  assert.equal(characterBqp(t2, hit({ damage: 10 }), rt2), true);
  assert.equal(t2.hp, 90);
});

/* ================================================================== *
 * 表现：受击动画 / hitFlash / VFX 门 / 飘字
 * ================================================================== */

test('bqp：非直击不读 boa/time/bnz，但仍关 hitFlash 与 hit 飘字', () => {
  const rt = makeRt();
  const t = target();
  assert.equal(characterBqp(t, hit({ isDirect: false }), rt), true);
  for (const name of ['boa', 'bnz', 'time', 'animTrigger', 'vfxHit']) {
    assert.equal(called(rt, name).length, 0, name);
  }
  assert.equal(called(rt, 'hitFlashOff').length, 1);
  assert.deepEqual(called(rt, 'popup')[0], ['popup', 't1', 'hit', 10, false]);
  assert.equal(t.lastHitTime, 0);
});

test('bqp：受击动画门（isDirect && boa && now>=last+bnz）；间隔未到不触发', () => {
  const rt = makeRt({ boa: () => true, bnz: () => 1, time: () => 5 });
  const t = target({ lastHitTime: 4.5, animator: { id: 'anim' } });
  assert.equal(characterBqp(t, hit({ isDirect: true }), rt), true);
  assert.deepEqual(
    names(rt).filter((n) => ['boa', 'time', 'bnz', 'animTrigger'].includes(n)),
    ['boa', 'time', 'bnz'],
  );
  assert.equal(called(rt, 'animTrigger').length, 0);
  assert.equal(t.lastHitTime, 4.5);
});

test('bqp：动画触发时 Animator 非空才 SetTrigger；last 写第二次 Time.time（f32）', () => {
  // animator 为空：不调 SetTrigger，但仍写 last
  const times = [10, 11];
  const rt = makeRt({ boa: () => true, bnz: () => 1, time: () => times.shift() });
  const t = target({ lastHitTime: 4, animator: null });
  assert.equal(characterBqp(t, hit({ isDirect: true }), rt), true);
  assert.equal(called(rt, 'animTrigger').length, 0);
  assert.equal(called(rt, 'time').length, 2);
  assert.equal(t.lastHitTime, 11);

  // animator 非空：SetTrigger + last
  const times2 = [10, 12.5];
  const rt2 = makeRt({ boa: () => true, bnz: () => 1, time: () => times2.shift() });
  const t2 = target({ lastHitTime: 4, animator: { id: 'anim' } });
  assert.equal(characterBqp(t2, hit({ isDirect: true }), rt2), true);
  assert.deepEqual(called(rt2, 'animTrigger')[0], ['animTrigger', 't1']);
  assert.equal(t2.lastHitTime, 12.5);
});

test('bqp：动画比较用 f32 addss；NaN 时间/间隔不触发', () => {
  // addss：f32(1) + f32(1e-8) = 1；now=f32(1.000000005)=1 → 1>=1 触发
  let rt = makeRt({ boa: () => true, bnz: () => 1e-8, time: () => 1.000000005 });
  let t = target({ lastHitTime: 1, animator: null });
  assert.equal(characterBqp(t, hit({ isDirect: true }), rt), true);
  assert.equal(called(rt, 'time').length, 2);
  assert.equal(t.lastHitTime, f32(1.000000005));

  // NaN time：不触发、不再读第二次 time
  rt = makeRt({ boa: () => true, bnz: () => 1, time: () => NaN });
  t = target({ lastHitTime: 0, animator: null });
  assert.equal(characterBqp(t, hit({ isDirect: true }), rt), true);
  assert.equal(called(rt, 'time').length, 1);
  assert.equal(t.lastHitTime, 0);

  // NaN bnz：不触发
  rt = makeRt({ boa: () => true, bnz: () => NaN, time: () => 5 });
  t = target({ lastHitTime: 0, animator: null });
  assert.equal(characterBqp(t, hit({ isDirect: true }), rt), true);
  assert.equal(called(rt, 'time').length, 1);
});

test('bqp：受击 VFX 门（isDirect && !suppress；特殊 ability 且 flag160!=0 跳过）', () => {
  const cases = [
    // [isDirect, suppress, special, flag160, expectVfx]
    [false, false, false, 0, false],
    [true, true, false, 0, false],
    [true, false, false, 0, true],
    [true, false, false, 1, true],
    [true, false, true, 0, true],
    [true, false, true, 1, false],
    [true, false, true, 2, false],
  ];
  for (const [isDirect, suppress, special, flag160, expectVfx] of cases) {
    const ab = special === false && flag160 === 0 ? null : ability({ flag160 });
    const rt = makeRt({ isSpecialAbility: () => special });
    const t = target();
    assert.equal(
      characterBqp(t, hit({ isDirect, suppressTargetHitVFX: suppress, ability: ab }), rt),
      true,
    );
    assert.equal(called(rt, 'vfxHit').length, expectVfx ? 1 : 0,
      JSON.stringify([isDirect, suppress, special, flag160]));
    if (expectVfx) {
      assert.deepEqual(called(rt, 'vfxHit')[0], ['vfxHit', 't1', ab ? 'a1' : null]);
    }
  }
});

test('bqp：ability 非空且到 VFX 判定时缺 isSpecialAbility → TypeError；ability 为 null 不需要', () => {
  const rt = makeRt();
  delete rt.isSpecialAbility;
  assert.throws(
    () => characterBqp(target(), hit({ isDirect: true, ability: ability() }), rt),
    TypeError,
  );
  const rt2 = makeRt();
  delete rt2.isSpecialAbility;
  assert.equal(characterBqp(target(), hit({ isDirect: true, ability: null }), rt2), true);
});

test('bqp：hitFlashOff → vfxHit → popup(hit) 顺序；crit 只透传飘字、不改伤害', () => {
  const rt = makeRt();
  const t = target();
  assert.equal(characterBqp(t, hit({ isDirect: true, ability: null, crit: true }), rt), true);
  assert.equal(t.hp, 90);
  assert.deepEqual(
    names(rt).filter((n) => ['hitFlashOff', 'vfxHit', 'popup'].includes(n)),
    ['hitFlashOff', 'vfxHit', 'popup'],
  );
  assert.deepEqual(called(rt, 'popup')[0], ['popup', 't1', 'hit', 10, true]);

  const rt2 = makeRt();
  const t2 = target({ id: 't2' });
  assert.equal(characterBqp(t2, hit({ isDirect: true, ability: null, crit: false }), rt2), true);
  assert.equal(t2.hp, 90);
  assert.deepEqual(called(rt2, 'popup')[0], ['popup', 't2', 'hit', 10, false]);
});

/* ================================================================== *
 * 死亡：bqq / bqr / bre
 * ================================================================== */

test('bqp：致死流程 HP→hitFlashOff→popup→bre；存活不触发 bre', () => {
  const rt = makeRt();
  const t = target({ hp: 5 });
  assert.equal(characterBqp(t, hit({ damage: 10 }), rt), true);
  assert.equal(t.hp, 0);
  assert.equal(t.dead, true);
  assert.deepEqual(
    names(rt).filter((n) => ['hitFlashOff', 'popup', 'bre'].includes(n)),
    ['hitFlashOff', 'popup', 'bre'],
  );

  const rt2 = makeRt();
  const t2 = target({ hp: 100 });
  assert.equal(characterBqp(t2, hit({ damage: 10 }), rt2), true);
  assert.equal(t2.dead, false);
  assert.equal(called(rt2, 'bre').length, 0);
});

test('bqp：Player 免死回调任一为真 → HP=0、dead 不置位、跳过 bqr/bre、仍派发掉血事件', () => {
  const calls = [];
  const rt = makeRt({ playerBqr: () => calls.push('bqr') });
  const p = player({
    hp: 10,
    deathPreventers: [
      () => { calls.push('p1'); return false; },
      () => { calls.push('p2'); return true; },
      () => { calls.push('p3'); return true; },
    ],
  });
  assert.equal(playerBqp(p, hit({ damage: 100 }), rt), true);
  assert.equal(p.hp, 0);
  assert.equal(p.dead, false);
  assert.deepEqual(calls, ['p1', 'p2']); // 第三项未调；bqr 未调
  assert.equal(called(rt, 'bre').length, 0);
  assert.equal(called(rt, 'playerBqr').length, 0);
  assert.deepEqual(
    names(rt).filter((n) => ['git', 'dbn', 'ocq', 'oct', 'ocl', 'ocm'].includes(n)),
    ['git', 'dbn', 'ocq', 'oct'],
  );
  assert.deepEqual(called(rt, 'oct')[0], ['oct', 10]);
  assert.deepEqual(called(rt, 'git')[0], ['git', 'p1', false]);
});

test('bqp：Player 免死全假 → bqr(playerBqr 钩子) → bre 置 dead；返回 true', () => {
  const order = [];
  const rt = makeRt({
    playerBqr: () => order.push('bqr'),
    bre: () => order.push('bre'),
  });
  const p = player({ hp: 10, deathPreventers: [() => false] });
  assert.equal(
    playerBqp(p, hit({
      damage: 20, crit: true, damageType: 2, caster: caster(), ability: ability({ id: 'a9' }),
    }), rt),
    true,
  );
  assert.equal(p.hp, 0);
  assert.equal(p.dead, true);
  assert.deepEqual(order, ['bqr', 'bre']);
  assert.deepEqual(called(rt, 'playerBqr')[0], ['playerBqr', 'p1', 20, 2, true, 'c1', 'a9']);
});

test('Player.bqq：空列表/缺省 → false；任一回调真值 → true', () => {
  assert.equal(playerBqq(player({ deathPreventers: [] })), false);
  const p = player();
  delete p.deathPreventers;
  assert.equal(playerBqq(p), false);
  assert.equal(playerBqq(player({ deathPreventers: [() => 0, () => 'x'] })), true);
});

test('Enemy.bqq：关联角色已死 → HP=1,true（dead 不置位）；未死 → false；关联为空 → TypeError', () => {
  const e = enemy({ hp: 5, linkedCharacter: { id: 'l', dead: true } });
  assert.equal(bqq(e, makeRt()), true);
  assert.equal(e.hp, 1);
  assert.equal(e.dead, false);

  const e2 = enemy({ hp: 5, linkedCharacter: { id: 'l', dead: false } });
  assert.equal(bqq(e2, makeRt()), false);
  assert.equal(e2.hp, 5);

  assert.throws(() => bqq(enemy({ linkedCharacter: null }), makeRt()), TypeError);
});

test('bqp：Enemy 关联角色已死 → 免死 hp=1、dead=false、跳过 bre，并上报比例 f32(1/maxHp)', () => {
  const ratios = [];
  const rt = makeRt({ stat: (t, slot) => (slot === 7 ? 100 : 0) });
  const e = enemy({
    hp: 5,
    linkedCharacter: { id: 'l', dead: true },
    hpRatioCallback: (r) => ratios.push(r),
  });
  assert.equal(enemyBqp(e, hit({ damage: 100 }), rt), true);
  assert.equal(e.hp, 1);
  assert.equal(e.dead, false);
  assert.deepEqual(ratios, [f32(1 / 100)]);
  assert.equal(called(rt, 'bre').length, 0);
});

test('bqp：Enemy 关联角色未死 → 正常死亡（dead=true），不上报比例', () => {
  const ratios = [];
  const rt = makeRt({ stat: (t, slot) => (slot === 7 ? 100 : 0) });
  const e = enemy({
    hp: 5,
    linkedCharacter: { id: 'l', dead: false },
    hpRatioCallback: (r) => ratios.push(r),
  });
  assert.equal(enemyBqp(e, hit({ damage: 100 }), rt), true);
  assert.equal(e.hp, 0);
  assert.equal(e.dead, true);
  assert.equal(called(rt, 'bre').length, 1);
  assert.deepEqual(ratios, []);
});

test('bqr：基类/Enemy 空操作返回 false；Player 仅触发 playerBqr 钩子', () => {
  const rt = makeRt();
  assert.equal(bqr(target(), 10, 0, false, null, null, rt), false);
  assert.equal(bqr(enemy(), 10, 0, false, null, null, rt), false);
  assert.equal(bqr(player(), 10, 0, false, null, null, rt), false);
  assert.deepEqual(called(rt, 'playerBqr')[0], ['playerBqr', 'p1', 10, 0, false, null, null]);
});

test('bre：Character 置 dead=true；Enemy 先清 field23C；rt.bre 在 dead 置位后调用', () => {
  const seen = [];
  const rt = makeRt({ bre: (t) => seen.push([t.id, t.dead, t.field23C]) });
  const c = target({ field23C: 7 });
  bre(c, rt);
  assert.equal(c.dead, true);
  assert.equal(c.field23C, 7); // 基类/Player 不清

  const e = enemy({ field23C: 9 });
  bre(e, rt);
  assert.equal(e.dead, true);
  assert.equal(e.field23C, 0);

  assert.deepEqual(seen, [['t1', true, 7], ['e1', true, 0]]);
});

/* ================================================================== *
 * Player.bqp 覆写
 * ================================================================== */

test('Player.bqp：HP 变化派发 git→dbn→ocq→oct；lost=oldHP-nowHP 而非入参 damage', () => {
  const rt = makeRt();
  const p = player({ hp: 10, deathPreventers: [() => true] });
  assert.equal(playerBqp(p, hit({ damage: 40 }), rt), true);
  assert.equal(p.hp, 0);
  assert.equal(p.dead, false);
  assert.deepEqual(
    names(rt).filter((n) => ['git', 'dbn', 'ocq', 'oct'].includes(n)),
    ['git', 'dbn', 'ocq', 'oct'],
  );
  assert.deepEqual(called(rt, 'oct')[0], ['oct', 10]); // 10-0，非 40

  // dbn 是可选观察钩子：缺失仍工作
  const rt2 = makeRt();
  delete rt2.dbn;
  const p2 = player({ hp: 10 });
  assert.equal(playerBqp(p2, hit({ damage: 3 }), rt2), true);
  assert.equal(p2.hp, 7);
  assert.deepEqual(
    names(rt2).filter((n) => ['git', 'ocq', 'oct'].includes(n)),
    ['git', 'ocq', 'oct'],
  );
});

test('Player.bqp：HP 未变（免疫/闪避/全吸收/已死）不派发 git/ocq/oct', () => {
  // 免疫
  let rt = makeRt();
  let p = player({ controller: ctrl({ immune: true }) });
  assert.equal(playerBqp(p, hit(), rt), false);
  assert.equal(p.hp, 100);
  assert.deepEqual(names(rt).filter((n) => ['git', 'ocq', 'oct'].includes(n)), []);

  // 闪避
  rt = makeRt({ stat: (t, slot) => (slot === 22 ? 0.5 : 0), randomValue: () => 0.1 });
  p = player();
  assert.equal(playerBqp(p, hit({ isDirect: true }), rt), false);
  assert.equal(p.hp, 100);
  assert.deepEqual(names(rt).filter((n) => ['git', 'ocq', 'oct'].includes(n)), []);

  // 全吸收
  rt = makeRt({ bma: () => ({ absorbed: true, damage: 0 }) });
  p = player();
  assert.equal(playerBqp(p, hit(), rt), true);
  assert.equal(p.hp, 100);
  assert.deepEqual(names(rt).filter((n) => ['git', 'ocq', 'oct'].includes(n)), []);

  // 入口已死
  rt = makeRt();
  p = player({ dead: true });
  assert.equal(playerBqp(p, hit(), rt), false);
  assert.deepEqual(names(rt).filter((n) => ['git', 'ocq', 'oct'].includes(n)), []);
});

test('Player.bqp：敌人直击事件门 isDirect && success && 未死 && caster 为 Enemy（非 crit 门控）', () => {
  const e = caster({ id: 'e9', isEnemy: true });

  // 命中存活：触发
  let rt = makeRt();
  let p = player();
  assert.equal(playerBqp(p, hit({ damage: 10, isDirect: true, caster: e }), rt), true);
  assert.deepEqual(called(rt, 'ocm')[0], ['ocm', 'e9', null]);

  // 非直击：不触发
  rt = makeRt();
  p = player();
  assert.equal(playerBqp(p, hit({ damage: 10, isDirect: false, caster: e }), rt), true);
  assert.equal(called(rt, 'ocm').length, 0);

  // caster 是 Player：不触发
  rt = makeRt();
  p = player();
  assert.equal(playerBqp(p, hit({ damage: 10, isDirect: true, caster: player({ id: 'p2' }) }), rt), true);
  assert.equal(called(rt, 'ocm').length, 0);

  // caster 为 null：不触发
  rt = makeRt();
  p = player();
  assert.equal(playerBqp(p, hit({ damage: 10, isDirect: true, caster: null }), rt), true);
  assert.equal(called(rt, 'ocm').length, 0);

  // 闪避（success=false）：不触发
  rt = makeRt({ stat: (t, slot) => (slot === 22 ? 0.5 : 0), randomValue: () => 0.1 });
  p = player();
  assert.equal(playerBqp(p, hit({ damage: 10, isDirect: true, caster: e }), rt), false);
  assert.equal(called(rt, 'ocm').length, 0);

  // 命中致死：不触发
  rt = makeRt();
  p = player({ hp: 5 });
  assert.equal(playerBqp(p, hit({ damage: 10, isDirect: true, caster: e }), rt), true);
  assert.equal(called(rt, 'ocm').length, 0);

  // 全吸收：success=true、HP 不变、未死 → 触发
  rt = makeRt({ bma: () => ({ absorbed: true, damage: 0 }) });
  p = player();
  assert.equal(playerBqp(p, hit({ damage: 10, isDirect: true, caster: e }), rt), true);
  assert.deepEqual(called(rt, 'ocm')[0], ['ocm', 'e9', null]);
});

test('Player.bqp：ocm 第二参仅当 ability 为令牌类型时传对象，否则 null；缺回调→TypeError', () => {
  const e = caster({ id: 'e9', isEnemy: true });

  let rt = makeRt({ isSpecialAbility: () => true });
  let p = player();
  assert.equal(
    playerBqp(p, hit({ damage: 10, isDirect: true, caster: e, ability: ability({ id: 'a7' }) }), rt),
    true,
  );
  assert.deepEqual(called(rt, 'ocm')[0], ['ocm', 'e9', 'a7']);

  rt = makeRt({ isSpecialAbility: () => false });
  p = player();
  assert.equal(
    playerBqp(p, hit({ damage: 10, isDirect: true, caster: e, ability: ability({ id: 'a7' }) }), rt),
    true,
  );
  assert.deepEqual(called(rt, 'ocm')[0], ['ocm', 'e9', null]);

  // ability 为 null → null，且不需要 isSpecialAbility
  rt = makeRt();
  delete rt.isSpecialAbility;
  p = player();
  assert.equal(
    playerBqp(p, hit({ damage: 10, isDirect: true, caster: e, ability: null }), rt),
    true,
  );
  assert.deepEqual(called(rt, 'ocm')[0], ['ocm', 'e9', null]);

  // ability 非空、ocm 路径到达但缺 isSpecialAbility → TypeError
  rt = makeRt();
  delete rt.isSpecialAbility;
  p = player();
  assert.throws(
    () => playerBqp(p, hit({ damage: 10, isDirect: true, caster: e, ability: ability() }), rt),
    TypeError,
  );
});

/* ================================================================== *
 * Enemy.bqp 覆写
 * ================================================================== */

test('Enemy.bqp：非死亡时上报 HP 比例（f32；MaxHealth 截断；<=0→0f；已死跳过）', () => {
  const cases = [
    // [stat7, hp, damage, deadBefore, expectedRatio]
    // 比例读的是受击后的 HP：先扣 bqt 后伤害，再 (float)(hp/maxHp)
    [200, 50, 10, false, f32(40 / 200)],
    [3, 40, 10, false, f32(30 / 3)],
    [100.9, 50, 10, false, f32(40 / 100)], // cvttsd2si 截断
    [0, 50, 10, false, 0],
    [-5, 50, 10, false, 0],
  ];
  for (const [mh, hp, damage, deadBefore, expectedRatio] of cases) {
    let got;
    const rt = makeRt({ stat: (t, slot) => (slot === 7 ? mh : 0) });
    const e = enemy({ hp, dead: deadBefore, hpRatioCallback: (r) => { got = r; } });
    assert.equal(enemyBqp(e, hit({ damage }), rt), true);
    assert.equal(got, expectedRatio, `stat7=${mh} hp=${hp}`);
    assert.equal(called(rt, 'stat').some((x) => x[2] === 7), true);
  }

  // 已死入口：base false，不读 stat(7)、不调回调
  let got;
  const rt = makeRt();
  const e = enemy({ hp: 50, dead: true, hpRatioCallback: (r) => { got = r; } });
  assert.equal(enemyBqp(e, hit({ damage: 10 }), rt), false);
  assert.equal(got, undefined);
  assert.equal(called(rt, 'stat').length, 0);
});

test('Enemy.bqp：base 返回 false（免疫）但未死 → 仍上报比例', () => {
  const ratios = [];
  const rt = makeRt({ stat: (t, slot) => (slot === 7 ? 100 : 0) });
  const e = enemy({
    hp: 80,
    controller: ctrl({ immune: true }),
    hpRatioCallback: (r) => ratios.push(r),
  });
  assert.equal(enemyBqp(e, hit({ damage: 10 }), rt), false);
  assert.equal(e.hp, 80);
  assert.deepEqual(ratios, [f32(0.8)]);
});

test('Enemy.bqp：hpRatioCallback 为空 → TypeError（NRE 0x366ad0）；已死时不检查', () => {
  const rt = makeRt();
  const e = enemy({ hp: 50 });
  delete e.hpRatioCallback;
  assert.throws(() => enemyBqp(e, hit({ damage: 10 }), rt), TypeError);

  const e2 = enemy({ dead: true });
  delete e2.hpRatioCallback;
  assert.equal(enemyBqp(e2, hit({ damage: 10 }), rt), false);
});

/* ================================================================== *
 * 必需回调缺失 → TypeError
 * ================================================================== */

test('bqp：必需回调缺失在到达分支时抛 TypeError（不伪造值）', () => {
  const throwsType = (rt, run, label) => {
    assert.throws(() => run(rt), TypeError, label);
  };

  // 数值/门控依赖
  {
    const rt = makeRt();
    delete rt.stat;
    throwsType(rt, (r) => characterBqp(target(), hit(), r), 'stat');
  }
  {
    const rt = makeRt({ stat: (t, slot) => (slot === 22 ? 0.5 : 0) });
    delete rt.randomValue;
    throwsType(rt, (r) => characterBqp(target(), hit({ isDirect: true }), r), 'randomValue');
  }
  {
    const rt = makeRt();
    delete rt.isCharacterValid;
    throwsType(rt, (r) => characterBqp(target(), hit({ caster: caster() }), r), 'isCharacterValid');
  }
  {
    const rt = makeRt();
    delete rt.blv;
    throwsType(rt, (r) => characterBqp(target(), hit({ caster: caster() }), r), 'blv');
  }
  {
    const rt = makeRt();
    delete rt.blu;
    throwsType(rt, (r) => characterBqp(target(), hit(), r), 'blu');
  }
  {
    const rt = makeRt();
    delete rt.bma;
    throwsType(rt, (r) => characterBqp(target(), hit(), r), 'bma');
  }
  {
    const rt = makeRt();
    delete rt.boa;
    throwsType(rt, (r) => characterBqp(target(), hit({ isDirect: true }), r), 'boa');
  }
  {
    const rt = makeRt({ boa: () => true });
    delete rt.time;
    throwsType(rt, (r) => characterBqp(target(), hit({ isDirect: true }), r), 'time');
  }
  {
    const rt = makeRt({ boa: () => true });
    delete rt.bnz;
    throwsType(rt, (r) => characterBqp(target(), hit({ isDirect: true }), r), 'bnz');
  }
  {
    const rt = makeRt({
      stat: (t, slot) => (slot === 22 ? 0.5 : 0),
      randomValue: () => 0,
    });
    delete rt.ocl;
    throwsType(rt, (r) => characterBqp(target(), hit({ isDirect: true }), r), 'ocl');
  }
  {
    const rt = makeRt();
    delete rt.isSpecialAbility;
    throwsType(rt, (r) => characterBqp(target(), hit({ isDirect: true, ability: ability() }), r), 'isSpecialAbility');
  }

  // Player 覆写
  for (const name of ['git', 'ocq', 'oct']) {
    const rt = makeRt();
    delete rt[name];
    throwsType(rt, (r) => playerBqp(player(), hit(), r), name);
  }
  {
    const rt = makeRt();
    delete rt.ocm;
    const e = caster({ id: 'e9', isEnemy: true });
    throwsType(rt, (r) => playerBqp(player(), hit({ isDirect: true, caster: e }), r), 'ocm');
  }
});
