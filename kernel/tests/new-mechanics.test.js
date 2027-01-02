import test from 'node:test';
import assert from 'node:assert/strict';
import * as nm from '../kernel/src/damage/new-mechanics.js';
import { f32, roundHalfEven } from '../kernel/src/math.js';

const {
  bam, ggz, ema, emc, emd, elz, emb, eme, gbp, gbhInit, divineRing4Cer, ggo, ggn, bqkTail,
  conditionalDamageCer, bqkPre, bqkPxl, bqkConditional, alwaysHealthConditionalCer,
  abilityModifierCer, gga, ggb, damagePerSummonCer, abilityCenterDamageCer, ggv,
  abilityEffectOverrideCer, cew, bcw, bck, bcj, bcf, bcg,
} = nm;

/** 构造带调用记录的 rt：函数型回调自动记录参数；缺失键不补（用于缺回调抛错用例）。 */
function R(defs = {}, calls = []) {
  const rt = { calls };
  for (const [k, v] of Object.entries(defs)) {
    if (typeof v === 'function') {
      rt[k] = (...a) => {
        calls.push([k, ...a]);
        return v(...a);
      };
    } else {
      rt[k] = v;
    }
  }
  return rt;
}
const names = (calls) => calls.map((c) => c[0]);

/* ================================================================== *
 * 导出面
 * ================================================================== */

test('导出面：32 个新机制函数全部导出且为函数', () => {
  const expected = [
    'bam', 'ggz', 'ema', 'emc', 'emd', 'elz', 'emb', 'eme', 'gbp', 'gbhInit',
    'divineRing4Cer', 'ggo', 'ggn', 'bqkTail', 'conditionalDamageCer', 'bqkPre',
    'bqkPxl', 'bqkConditional', 'alwaysHealthConditionalCer', 'abilityModifierCer',
    'gga', 'ggb', 'damagePerSummonCer', 'abilityCenterDamageCer', 'ggv',
    'abilityEffectOverrideCer', 'cew', 'bcw', 'bck', 'bcj', 'bcf', 'bcg',
  ];
  for (const k of expected) assert.equal(typeof nm[k], 'function', k);
  assert.equal(Object.keys(nm).length, expected.length);
});

/* ================================================================== *
 * 公共谓词：bam / ggz（规格 §1.2）
 * ================================================================== */

test('bam：b 有效时只有引用相等才匹配（tag 9999 不绕过，也不调 ws）', () => {
  const wsCalls = [];
  const ab = { tags: [1] };
  const b = { tags: [] };
  const rt = R({
    isAbilityValid: (x) => x.valid !== false,
    ws: (a, tag) => { wsCalls.push([a, tag]); return a.tags.includes(tag); },
  });
  assert.equal(bam(ab, b, 9999, rt), false);
  assert.equal(bam(ab, b, 1, rt), false);
  assert.equal(bam(b, b, 9999, rt), true);
  assert.equal(wsCalls.length, 0);
  assert.deepEqual(names(rt.calls), ['isAbilityValid', 'isAbilityValid', 'isAbilityValid']);
});

test('bam：b 为空或无效时 tag 9999 恒真，否则按 a 有效 + ws(a,tag)', () => {
  const ab = { valid: true, tags: [3] };
  const other = { valid: true, tags: [4] };
  const invalid = { valid: false, tags: [3] };
  const rt = R({ isAbilityValid: (x) => x.valid !== false });
  assert.equal(bam(ab, null, 9999, rt), true);
  assert.equal(bam(null, null, 9999, rt), true);
  assert.equal(bam(invalid, null, 9999, rt), true);
  assert.equal(bam(ab, null, 3, rt), true); // 缺省走 ability.tags
  assert.equal(bam(other, null, 3, rt), false);
  assert.equal(bam(ab, invalid, 9999, rt), true); // b 无效 → 走 tag 分支
  assert.equal(bam(null, invalid, 3, rt), false); // a 为空
  assert.equal(bam(invalid, null, 3, rt), false); // a 无效
});

test('bam：rt.ws 覆盖 tags；tags 为 null → NRE（TypeError）', () => {
  const ab = { valid: true, tags: null };
  const rt = R({ isAbilityValid: () => true, ws: (a, tag) => tag === 42 });
  assert.equal(bam(ab, null, 42, rt), true);
  assert.equal(bam(ab, null, 43, rt), false);
  assert.deepEqual(rt.calls, [
    ['isAbilityValid', ab], ['ws', ab, 42],
    ['isAbilityValid', ab], ['ws', ab, 43],
  ]);

  const rt2 = R({ isAbilityValid: () => true });
  assert.throws(() => bam(ab, null, 42, rt2), /\.tags.*null/);
});

test('bam：缺 isAbilityValid 且 b 非空 → TypeError', () => {
  assert.throws(() => bam({}, {}, 1, {}), /rt\.isAbilityValid/);
});

test('ggz：b 为空/无效恒真且不调 isAbilityValid；a==b 或继承来源匹配', () => {
  const b = { valid: true };
  const a = { valid: true, inheritsBuffsFrom: b };
  const other = { valid: true };
  const r1 = R({ isAbilityValid: (x) => x.valid !== false });
  assert.equal(ggz(null, null, r1), true);
  assert.equal(ggz(null, { valid: false }, r1), true);
  assert.deepEqual(names(r1.calls), ['isAbilityValid']); // ggz(null,null) 不调；ggz(null,{valid:false}) 调一次即返回 true

  const r2 = R({ isAbilityValid: (x) => x.valid !== false });
  assert.equal(ggz(a, b, r2), true); // InheritsBuffsFrom == b
  assert.equal(ggz(a, other, r2), false);
  assert.equal(ggz(b, b, r2), true); // a == b
  assert.equal(ggz({ valid: true }, b, r2), false);
  assert.equal(ggz(null, b, r2), false);
  assert.deepEqual(names(r2.calls), ['isAbilityValid', 'isAbilityValid', 'isAbilityValid', 'isAbilityValid', 'isAbilityValid']);
});

test('ggz：缺 isAbilityValid → TypeError', () => {
  assert.throws(() => ggz({}, {}, {}), /rt\.isAbilityValid/);
});

/* ================================================================== *
 * U-035：Mastery
 * ================================================================== */

test('ema：天赋点上限 = PointsPerMajor * MajorBonuses.Count', () => {
  assert.equal(ema({ pointsPerMajor: 3, pointsPerBonus: 2, majorBonuses: [1, 2, 3, 4], bonuses: [] }), 12);
  assert.equal(ema({ pointsPerMajor: 3, pointsPerBonus: 2, majorBonuses: [], bonuses: [] }), 0);
});

test('emc：(i + 1) % PointsPerMajor == 0', () => {
  const cfg = { pointsPerMajor: 3 };
  assert.equal(emc(cfg, 0), false);
  assert.equal(emc(cfg, 1), false);
  assert.equal(emc(cfg, 2), true);
  assert.equal(emc(cfg, 5), true);
  assert.equal(emc({ pointsPerMajor: 1 }, 0), true);
});

test('emd：Major 命中优先；否则 Bonuses[(i - q) % Count]；值 f32 化', () => {
  const cfg = {
    pointsPerMajor: 3,
    majorBonuses: [{ stat: 1, value: 5 }, { stat: 11, value: 7 }],
    bonuses: [{ stat: 2, value: 1 }, { stat: 3, value: 2 }],
  };
  assert.deepEqual(emd(cfg, 0), { stat: 2, value: 1 });
  assert.deepEqual(emd(cfg, 1), { stat: 3, value: 2 });
  assert.deepEqual(emd(cfg, 2), { stat: 1, value: 5 });
  assert.deepEqual(emd(cfg, 3), { stat: 2, value: 1 });
  assert.deepEqual(emd(cfg, 4), { stat: 3, value: 2 });
  assert.deepEqual(emd(cfg, 5), { stat: 11, value: 7 });
  // f32 落点
  const cfg2 = { pointsPerMajor: 1, majorBonuses: [{ stat: 1, value: 0.1 }], bonuses: [] };
  assert.equal(emd(cfg2, 0).value, f32(0.1));
  assert.notEqual(emd(cfg2, 0).value, 0.1);
  // 越界
  assert.throws(() => emd(cfg, 8), /配置越界/);
});

test('elz：按 elk 查找表换算计数总和', () => {
  const rt = R({ emh: () => ({ counts: [{ id: 1, n: 2 }, { id: 2, n: 3 }] }), elk: (id) => (id === 1 ? 10 : 5) });
  assert.equal(elz(rt), 35);
  assert.deepEqual(names(rt.calls), ['emh', 'elk', 'elk']);

  const empty = R({ emh: () => ({ counts: [] }), elk: () => 99 });
  assert.equal(elz(empty), 0);

  assert.throws(() => elz(R({ elk: () => 1 })), /rt\.emh/);
  assert.throws(() => elz(R({ emh: () => null, elk: () => 1 })), /MasteryState/);
  assert.throws(() => elz(R({ emh: () => ({ counts: [{ id: 1, n: 1 }] }) })), /rt\.elk/);
});

test('emb：cvttsd2si(min(elz/PointsPerBonus, ema))，夹持与向零截断', () => {
  const cfg = { pointsPerMajor: 3, pointsPerBonus: 2, majorBonuses: [1, 2], bonuses: [] }; // ema = 6
  assert.equal(emb(cfg, R({ emh: () => ({ counts: [{ id: 1, n: 10 }] }), elk: () => 1 })), 5);
  assert.equal(emb(cfg, R({ emh: () => ({ counts: [{ id: 1, n: 14 }] }), elk: () => 1 })), 6);
  assert.equal(emb(cfg, R({ emh: () => ({ counts: [{ id: 1, n: -10 }] }), elk: () => 1 })), -5);
  // 2.5 → trunc 2
  const cfg4 = { pointsPerMajor: 3, pointsPerBonus: 4, majorBonuses: [1, 2], bonuses: [] }; // ema = 6
  assert.equal(emb(cfg4, R({ emh: () => ({ counts: [{ id: 1, n: 10 }] }), elk: () => 1 })), 2);
  // -2.5 → trunc -2
  assert.equal(emb(cfg4, R({ emh: () => ({ counts: [{ id: 1, n: -10 }] }), elk: () => 1 })), -2);
  // NaN → cvttsd2si = INT32_MIN
  assert.equal(emb(cfg4, R({ emh: () => ({ counts: [{ id: 1, n: NaN }] }), elk: () => 1 })), -2147483648);
});

test('eme：逐点 emd 累加成 Map<stat,double>（double 累加，不 f32 化）', () => {
  const cfg = {
    pointsPerMajor: 2,
    pointsPerBonus: 1,
    majorBonuses: [{ stat: 1, value: 10 }, { stat: 1, value: 20 }],
    bonuses: [{ stat: 2, value: 0.1 }, { stat: 3, value: 0.2 }],
  };
  const rt = R({ emh: () => ({ counts: [{ id: 7, n: 4 }] }), elk: () => 1 });
  const out = eme(cfg, rt);
  assert.deepEqual([...out.keys()], [2, 1, 3]);
  assert.equal(out.get(2), f32(0.1));
  assert.equal(out.get(1), 30);
  assert.equal(out.get(3), f32(0.2));

  // double 累加 vs f32 累加的判别向量：0.1f + 0.2f + 0.3f
  const cfg2 = {
    pointsPerMajor: 1,
    pointsPerBonus: 1,
    majorBonuses: [{ stat: 5, value: 0.1 }, { stat: 5, value: 0.2 }, { stat: 5, value: 0.3 }],
    bonuses: [],
  };
  const out2 = eme(cfg2, R({ emh: () => ({ counts: [{ id: 1, n: 3 }] }), elk: () => 1 }));
  const doubleAccum = f32(0.1) + f32(0.2) + f32(0.3);
  const floatAccum = f32(f32(f32(0.1) + f32(0.2)) + f32(0.3));
  assert.notEqual(doubleAccum, floatAccum);
  assert.equal(out2.get(5), doubleAccum);

  // ema = 0 → 空表；负 elz → 空表
  const cfg0 = { pointsPerMajor: 1, pointsPerBonus: 1, majorBonuses: [], bonuses: [] };
  assert.equal(eme(cfg0, R({ emh: () => ({ counts: [{ id: 1, n: 5 }] }), elk: () => 1 })).size, 0);
  const cfgNeg = { pointsPerMajor: 1, pointsPerBonus: 1, majorBonuses: [1, 2], bonuses: [] };
  assert.equal(eme(cfgNeg, R({ emh: () => ({ counts: [{ id: 1, n: -3 }] }), elk: () => 1 })).size, 0);
});

test('gbp：写 pvy → 夹持 HP/Mana(cvttsd2si) → setGlobalFlag；顺序与 double 写入', () => {
  const calls = [];
  const pvy = new Map();
  const player = { hp: 100, mana: 50, pvy };
  const rt = R({
    stat: (p, id) => {
      // 回调时 pvy 已写完
      assert.equal(p.pvy.get(3), 7.5);
      assert.equal(id === 7 ? 200 : 30, id === 7 ? 200 : 30);
      return id === 7 ? 200 : 30;
    },
    setGlobalFlag: () => {},
  }, calls);
  gbp(player, [[3, 7.5], [4, 0.1]], rt);
  assert.equal(pvy.get(3), 7.5); // 原样 double，不 f32 化
  assert.equal(pvy.get(4), 0.1);
  assert.equal(player.hp, 100);
  assert.equal(player.mana, 30);
  assert.deepEqual(names(calls), ['stat', 'stat', 'setGlobalFlag']);
  assert.equal(calls[2][0], 'setGlobalFlag');
  assert.equal(calls[0][1], player);
  assert.equal(calls[0][2], 7);
  assert.deepEqual(calls[1].slice(1), [player, 14]);
});

test('gbp：HP/Mana 超上限截断；向零截断、负值、NaN/Inf → INT64_MIN', () => {
  // 100.9 → 100；hp 500 → 100
  let p = { hp: 500, mana: 50, pvy: new Map() };
  gbp(p, [], R({ stat: (_, id) => (id === 7 ? 100.9 : 20.9), setGlobalFlag: () => {} }));
  assert.equal(p.hp, 100);
  assert.equal(p.mana, 20);

  // 负上限：-3.5 → -3；hp 100 → -3（hp 大于 cap）
  p = { hp: 100, mana: 50, pvy: new Map() };
  gbp(p, [], R({ stat: (_, id) => (id === 7 ? -3.5 : 0), setGlobalFlag: () => {} }));
  assert.equal(p.hp, -3);
  assert.equal(p.mana, 0);

  // 当前值已低于上限 → 不动
  p = { hp: -1000, mana: 1, pvy: new Map() };
  gbp(p, [], R({ stat: (_, id) => (id === 7 ? -5 : 5), setGlobalFlag: () => {} }));
  assert.equal(p.hp, -1000);
  assert.equal(p.mana, 1);

  // NaN → bau 透传 NaN → cvttsd2si = INT64_MIN；Inf → bau 返回 cap inf → 同样 INT64_MIN
  p = { hp: 500, mana: 50, pvy: new Map() };
  gbp(p, [], R({ stat: (_, id) => (id === 7 ? NaN : Infinity), setGlobalFlag: () => {} }));
  assert.equal(p.hp, -9223372036854775808);
  assert.equal(p.mana, -9223372036854775808);
});

test('gbp：entries 支持 Map；空 entries 也夹持并置位；缺回调/空对象抛错', () => {
  const calls = [];
  const p = { hp: 999, mana: 1, pvy: new Map() };
  gbp(p, new Map([[5, 9]]), R({ stat: (_, id) => (id === 7 ? 10 : 5), setGlobalFlag: () => {} }, calls));
  assert.equal(p.pvy.get(5), 9);
  assert.equal(p.hp, 10);
  assert.equal(p.mana, 1);
  assert.equal(p.pvy.size, 1);

  assert.throws(() => gbp(null, [], R({ stat: () => 0, setGlobalFlag: () => {} })), /player == null/);
  assert.throws(() => gbp({ hp: 1, mana: 1, pvy: null }, [], R({ stat: () => 0, setGlobalFlag: () => {} })), /pvy/);
  // pvy 已写、hp 未读写时缺 stat → 抛错
  const q = { hp: 5, mana: 5, pvy: new Map() };
  assert.throws(() => gbp(q, [[8, 1]], R({ setGlobalFlag: () => {} })), /rt\.stat/);
  assert.equal(q.pvy.get(8), 1);
  // 缺 setGlobalFlag：hp/mana 已经夹持后才抛
  const r = { hp: 5, mana: 5, pvy: new Map() };
  assert.throws(() => gbp(r, [], R({ stat: () => 0 })), /rt\.setGlobalFlag/);
  assert.equal(r.hp, 0);
});

test('gbhInit：pwy/pwz=1.0、pxa/pxb=0、alwaysHealthConditional=0', () => {
  const p = { pwy: 9, pwz: 8, pxa: 7, pxb: 6, alwaysHealthConditional: 1 };
  gbhInit(p);
  assert.equal(p.pwy, 1);
  assert.equal(p.pwz, 1);
  assert.equal(p.pxa, 0);
  assert.equal(p.pxb, 0);
  assert.equal(p.alwaysHealthConditional, 0);
  assert.throws(() => gbhInit(null), /player == null/);
});

test('divineRing4Cer：pxa/pxb 以 f32 累加 effect 的 f32 字段', () => {
  const p = { pxa: 0.1, pxb: 0.2 };
  divineRing4Cer(p, { controlledBonus: 0.2, slowedBonus: 0.3 });
  assert.equal(p.pxa, f32(f32(0.1) + f32(0.2)));
  assert.equal(p.pxa, 0.30000001192092896);
  assert.notEqual(p.pxa, 0.1 + 0.2);
  assert.equal(p.pxb, f32(f32(0.2) + f32(0.3)));

  // 缺省从 0 起；连续注入以 f32 累加
  const q = {};
  divineRing4Cer(q, { controlledBonus: 0.1, slowedBonus: 0.2 });
  divineRing4Cer(q, { controlledBonus: 0.2, slowedBonus: 0.3 });
  assert.equal(q.pxa, f32(f32(0) + f32(0.1)) + 0 === 0 ? 0 : q.pxa); // 占位不参与
  assert.equal(q.pxa, f32(f32(f32(0.1)) + f32(0.2)));
  assert.equal(q.pxb, f32(f32(f32(0.2)) + f32(0.3)));

  // NaN 透传
  const n = { pxa: NaN, pxb: 0 };
  divineRing4Cer(n, { controlledBonus: 0.2, slowedBonus: 0.3 });
  assert.ok(Number.isNaN(n.pxa));
  assert.equal(n.pxb, f32(0.3));
  const m = { pxa: 0, pxb: 0 };
  divineRing4Cer(m, { controlledBonus: NaN, slowedBonus: NaN });
  assert.ok(Number.isNaN(m.pxa) && Number.isNaN(m.pxb));

  assert.throws(() => divineRing4Cer(null, {}), /player == null/);
});

test('ggo / ggn：f32 累加与相乘、缺省初值', () => {
  const p = { pxa: 0.1, pxb: 0 };
  ggo(p, 0.2, 0.3);
  assert.equal(p.pxa, f32(f32(0.1) + f32(0.2)));
  assert.equal(p.pxb, f32(0.3));
  ggo(p, 0.1, 0.1);
  assert.equal(p.pxa, f32(f32(f32(0.1) + f32(0.2)) + f32(0.1)));

  const q = {};
  ggn(q, 0.2, 3);
  assert.equal(q.pwy, f32(f32(1) * f32(0.2)));
  assert.equal(q.pwz, f32(f32(1) * f32(3)));
  ggn(q, 0.5, 2);
  assert.equal(q.pwy, f32(f32(f32(0.2)) * f32(0.5)));
  assert.equal(q.pwz, f32(f32(3) * f32(2)));
});

test('bqkTail：X=(1+addC)+addS；double 因子 * (S*X)；控制/减速/Elite 门控与短路', () => {
  const calls = [];
  const player = { pxa: 0.1, pxb: 0.2, pwy: 1.5, pwz: 2.0 };
  const target = { isEnemy: true, encounterType: 1 }; // Elite（缺省 children.bpu）
  let bpzCalls = 0;
  const rt = R({
    bpx: () => true,
    bpz: () => { bpzCalls += 1; return true; },
    bpv: () => true,
  }, calls);
  const S = 10;
  const got = bqkTail(player, target, S, rt);
  const addC = f32(0.1);
  const addS = f32(0.2);
  const X = (1.0 + addC) + addS;
  assert.equal(got, 2.0 * (S * X));
  assert.notEqual(got, (1.0 + 0.1 + 0.2) * S * 2.0); // f32 落点可判别
  assert.equal(bpzCalls, 0); // bpx 已 true，bpz 短路
  assert.deepEqual(names(calls), ['bpx', 'bpv']); // bpu 走 children.bpu 默认，不经过 rt

  // bpx false → 调 bpz；bpz true 也算 controlled；非 Elite 用 pwy
  const calls2 = [];
  const rt2 = R({
    bpx: () => false,
    bpz: () => true,
    bpv: () => false,
    bpu: () => false,
  }, calls2);
  const target2 = { isEnemy: false };
  const got2 = bqkTail(player, target2, 10, rt2);
  const X2 = (1.0 + addC) + 0.0;
  assert.equal(got2, 1.5 * (10 * X2));
  assert.deepEqual(names(calls2), ['bpx', 'bpz', 'bpv', 'bpu']);
  assert.deepEqual(calls2[0], ['bpx', target2]);
  assert.deepEqual(calls2[1], ['bpz', target2]);
  assert.deepEqual(calls2[2], ['bpv', target2]);
  assert.deepEqual(calls2[3], ['bpu', target2]);

  // 都不触发：X=1，非 Elite → pwy
  const calls3 = [];
  const rt3 = R({ bpx: () => false, bpz: () => false, bpv: () => false }, calls3);
  assert.equal(bqkTail(player, { isEnemy: true, encounterType: 3 }, 7, rt3), 1.5 * (7 * 1.0));
  assert.deepEqual(names(calls3), ['bpx', 'bpz', 'bpv']);

  // NaN：pxa=NaN 且 controlled → X NaN
  const n = { pxa: NaN, pxb: 0.2, pwy: 1.5, pwz: 2 };
  const rtN = R({ bpx: () => true, bpz: () => false, bpv: () => false });
  assert.ok(Number.isNaN(bqkTail(n, { isEnemy: false }, 10, rtN)));
  // bpv false → addS=0（即便 pxb NaN 也不参与）
  const m = { pxa: 0.1, pxb: NaN, pwy: 1.5, pwz: 2 };
  const rtM = R({ bpx: () => true, bpz: () => false, bpv: () => false });
  assert.equal(bqkTail(m, { isEnemy: false }, 4, rtM), 1.5 * (4 * (1.0 + f32(0.1))));

  // 缺回调
  assert.throws(() => bqkTail(player, { isEnemy: false }, 1, R({ bpv: () => false })), /rt\.bpx/);
  assert.throws(() => bqkTail(player, { isEnemy: false }, 1, R({ bpx: () => false, bpv: () => false })), /rt\.bpz/);
  assert.throws(() => bqkTail(player, { isEnemy: false }, 1, R({ bpx: () => true, bpz: () => false })), /rt\.bpv/);
});

/* ================================================================== *
 * U-040：条件伤害注入 + bqk 条件段
 * ================================================================== */

test('conditionalDamageCer：注入 pxl 七元组；DamagePerNegativeStatus>0 才追加 pxg；f32 字段', () => {
  const ab = { id: 'ab' };
  const st = { id: 'st' };
  const player = { pxl: [], pxg: [] };
  const eff = {
    condition: 2, status: st, damageType: 3, bonusDamage: 0.1, ability: ab,
    baseBonusDamage: 0.2, multiplicative: true, damagePerNegativeStatus: 0.3,
  };
  conditionalDamageCer(player, eff);
  assert.equal(player.pxl.length, 1);
  assert.equal(player.pxl[0].condition, 2);
  assert.equal(player.pxl[0].status, st);
  assert.equal(player.pxl[0].damageType, 3);
  assert.equal(player.pxl[0].bonusDamage, f32(0.1));
  assert.equal(player.pxl[0].ability, ab);
  assert.equal(player.pxl[0].baseBonusDamage, f32(0.2));
  assert.equal(player.pxl[0].multiplicative, true);
  assert.equal(player.pxg.length, 1);
  assert.deepEqual(player.pxg[0], { ability: ab, damageType: 3, damagePerNegativeStatus: f32(0.3) });

  // 缺省字段归一化；DamagePerNegativeStatus<=0 / NaN 不追加，且不强求 pxg 存在
  const p2 = { pxl: [] };
  conditionalDamageCer(p2, { condition: 5, damageType: 0, bonusDamage: 1, baseBonusDamage: 2, damagePerNegativeStatus: 0 });
  assert.equal(p2.pxl[0].status, null);
  assert.equal(p2.pxl[0].ability, null);
  assert.equal(p2.pxl[0].multiplicative, false);
  conditionalDamageCer(p2, { condition: 6, damageType: 0, bonusDamage: 1, baseBonusDamage: 2, damagePerNegativeStatus: -1 });
  conditionalDamageCer(p2, { condition: 7, damageType: 0, bonusDamage: 1, baseBonusDamage: 2, damagePerNegativeStatus: NaN });
  assert.equal(p2.pxl.length, 3);
  assert.equal(p2.pxg, undefined);

  // pxg 追加 + 空/无效归并
  const p3 = { pxl: [], pxg: [] };
  conditionalDamageCer(p3, { condition: 1, damageType: 1, bonusDamage: 1, baseBonusDamage: 2, damagePerNegativeStatus: 0.5, ability: undefined });
  assert.deepEqual(p3.pxg[0], { ability: null, damageType: 1, damagePerNegativeStatus: f32(0.5) });

  // 错误
  assert.throws(() => conditionalDamageCer(null, {}), /player == null/);
  assert.throws(() => conditionalDamageCer({ pxg: [] }, { damagePerNegativeStatus: 0 }), /pxl/);
  assert.throws(
    () => conditionalDamageCer({ pxl: [], pxg: null }, { condition: 1, damageType: 0, bonusDamage: 1, baseBonusDamage: 1, damagePerNegativeStatus: 1 }),
    /pxg/,
  );
});

test('bqkPre：characterBqk 基础值 + Elite 且 ability 有效时加 f32(gha)', () => {
  const player = { id: 'p' };
  const ability = { valid: true };
  const nonElite = { isEnemy: true, encounterType: 3 };
  const elite = { isEnemy: true, encounterType: 2 };

  const r1 = R({ characterBqk: () => 10.5, isAbilityValid: () => true, gha: () => 0.1 });
  assert.equal(bqkPre(player, nonElite, ability, 3, r1), 10.5);
  assert.deepEqual(names(r1.calls), ['characterBqk']);
  assert.deepEqual(r1.calls[0], ['characterBqk', player, nonElite, ability, 3]);

  const r2 = R({ characterBqk: () => 10.5, isAbilityValid: () => true, gha: () => 0.1 });
  assert.equal(bqkPre(player, elite, ability, 3, r2), 10.5 + f32(0.1));
  assert.notEqual(bqkPre(player, elite, ability, 3, r2), 10.5 + 0.1);
  assert.deepEqual(names(r2.calls), ['characterBqk', 'isAbilityValid', 'gha', 'characterBqk', 'isAbilityValid', 'gha']);
  assert.deepEqual(r2.calls[1], ['isAbilityValid', ability]);
  assert.deepEqual(r2.calls[2], ['gha', player, ability]);

  // ability 无效 / 为空 → 不加 gha
  const r3 = R({ characterBqk: () => 10.5, isAbilityValid: () => false, gha: () => 0.1 });
  assert.equal(bqkPre(player, elite, ability, 3, r3), 10.5);
  assert.deepEqual(names(r3.calls), ['characterBqk', 'isAbilityValid']);
  const r4 = R({ characterBqk: () => 10.5, gha: () => 0.1 });
  assert.equal(bqkPre(player, elite, null, 0, r4), 10.5);
  assert.deepEqual(names(r4.calls), ['characterBqk']);

  // rt.bpu 覆盖（目标非 Enemy 也走 Elite 分支）；gha NaN 透传
  const r5 = R({ characterBqk: () => 1, bpu: () => true, isAbilityValid: () => true, gha: () => NaN });
  assert.ok(Number.isNaN(bqkPre(player, {}, ability, 0, r5)));
  assert.deepEqual(names(r5.calls), ['characterBqk', 'bpu', 'isAbilityValid', 'gha']);

  assert.throws(() => bqkPre(player, nonElite, ability, 0, R({})), /rt\.characterBqk/);
  assert.throws(() => bqkPre(player, elite, ability, 0, R({ characterBqk: () => 1, isAbilityValid: () => true })), /rt\.gha/);
});

test('bqkPxl：pxl 条件/技能匹配/加减乘因子 + pzuAdd 顺序（x7+=pzu 后乘 x9）', () => {
  const ability = { valid: true, inheritsBuffsFrom: null, tags: [] };
  const otherAb = { valid: true, tags: [] };
  ability.inheritsBuffsFrom = otherAb;
  const unrelated = { valid: true, tags: [] };
  const invalidOther = { valid: false, tags: [] };
  const s2 = { id: 's2' };
  const player = {
    pxl: [
      { condition: 1, status: null, damageType: 3, bonusDamage: 0.1, ability: null, baseBonusDamage: 0.2, multiplicative: false },
      { condition: 2, status: s2, damageType: 3, bonusDamage: 0.3, ability, baseBonusDamage: 0.4, multiplicative: true },
      { condition: 3, status: null, damageType: 4, bonusDamage: 9, ability: null, baseBonusDamage: 9, multiplicative: false },
      { condition: 4, status: null, damageType: 3, bonusDamage: 8, ability: otherAb, baseBonusDamage: 7, multiplicative: false },
      { condition: 5, status: null, damageType: 3, bonusDamage: 6, ability: invalidOther, baseBonusDamage: 5, multiplicative: false },
      { condition: 6, status: null, damageType: 3, bonusDamage: 4, ability: unrelated, baseBonusDamage: 3, multiplicative: false },
    ],
    pxd: [],
    pxe: [],
    pxc: new Map(),
  };
  const target = { id: 't' };
  const rt = R({
    isAbilityValid: (x) => x.valid !== false,
    condHit: (cond) => cond === 1,
    pzuAdd: () => 2.5,
  });
  const S = bqkPxl(player, target, ability, 3, 100, rt);
  const x7 = 100 + f32(0.1) + 7 + 5 + 2.5;
  const x9 = 1.0 + f32(0.4);
  assert.equal(S, x7 * x9);
  assert.deepEqual(names(rt.calls), [
    'condHit', 'isAbilityValid', 'condHit', 'isAbilityValid', 'condHit',
    'isAbilityValid', 'condHit', 'isAbilityValid', 'pzuAdd',
  ]);
  assert.deepEqual(rt.calls[0], ['condHit', 1, target, null]);
  assert.deepEqual(rt.calls[2], ['condHit', 2, target, s2]);
  assert.deepEqual(rt.calls[4], ['condHit', 4, target, null]);
  assert.deepEqual(rt.calls[6], ['condHit', 5, target, null]);
  assert.deepEqual(rt.calls[8], ['pzuAdd', player, target, ability, 3]);

  // 空 pxl：S = (s0 + pzuAdd) * 1
  const empty = { pxl: [], pxd: [], pxe: [], pxc: new Map() };
  const r2 = R({ pzuAdd: () => 1.25 });
  assert.equal(bqkPxl(empty, target, ability, 0, 10, r2), 11.25);

  // 缺回调
  assert.throws(() => bqkPxl(empty, target, ability, 0, 10, R({})), /rt\.pzuAdd/);
  assert.throws(() => bqkPxl(player, target, ability, 3, 10, R({ isAbilityValid: () => true })), /rt\.condHit/);
  assert.throws(
    () => bqkPxl(player, target, ability, 3, 10, R({ isAbilityValid: () => true, condHit: () => true })),
    /rt\.pzuAdd/,
  );
  assert.throws(
    () => bqkPxl(player, target, ability, 3, 10, R({ isAbilityValid: () => true, pzuAdd: () => 0, ws: () => false })),
    /rt\.condHit/,
  );
});

test('bqkPxl：pxd 按 pxc 计数乘 (1 + f32(f32(count)*f32(perSummon)))，缺失计数跳过', () => {
  const abA = { id: 'A' };
  const abB = { id: 'B' };
  const abC = { id: 'C' };
  const abD = { id: 'D' };
  const player = {
    pxl: [],
    pxe: [],
    pxc: new Map([[abA, 3], [abB, 0], [abC, 2.5]]),
    pxd: [
      { ability: abA, perSummon: 0.1 },
      { ability: abB, perSummon: 0.2 },
      { ability: abC, perSummon: 0.3 },
      { ability: abD, perSummon: 0.4 },
    ],
  };
  const rt = R({ pzuAdd: () => 0 });
  const S = bqkPxl(player, {}, { valid: true }, 0, 100, rt);
  const expected = 100 * (1.0 + f32(f32(3) * f32(0.1))) * (1.0 + f32(f32(2.5) * f32(0.3)));
  assert.equal(S, expected);
  assert.deepEqual(names(rt.calls), ['pzuAdd']);

  // pxd 非空但 pxc 为 null → NRE
  const bad = { pxl: [], pxe: [], pxd: [{ ability: abA, perSummon: 1 }], pxc: null };
  assert.throws(() => bqkPxl(bad, {}, { valid: true }, 0, 1, R({ pzuAdd: () => 0 })), /pxc/);
});

test('bqkPxl：pxe 按 tag 匹配（bam）→ bmz 层数 → (1+f32(f32(n)*f32(perStack)))，n=0 跳过', () => {
  const st = { id: 'st' };
  const st2 = { id: 'st2' };
  const ctrl = { id: 'ctrl' };
  const target = { controller: ctrl };
  const ability = { valid: true, inheritsBuffsFrom: null, tags: [7] };
  const player = {
    pxl: [], pxd: [], pxc: new Map(),
    pxe: [
      { tag: 7, status: st, perStack: 0.1 },
      { tag: 9999, status: st2, perStack: 0.2 },
      { tag: 8, status: st, perStack: 0.4 },
    ],
  };
  const rt = R({
    isAbilityValid: (x) => x.valid !== false,
    pzuAdd: () => 0,
    bmz: (c, s) => (s === st ? 2 : 0),
  });
  const S = bqkPxl(player, target, ability, 0, 100, rt);
  assert.equal(S, 100 * (1.0 + f32(f32(2) * f32(0.1))));
  assert.deepEqual(names(rt.calls), ['pzuAdd', 'isAbilityValid', 'bmz', 'bmz', 'isAbilityValid']);
  assert.deepEqual(rt.calls[1], ['isAbilityValid', ability]);
  assert.deepEqual(rt.calls[2], ['bmz', ctrl, st, false]);
  assert.deepEqual(rt.calls[3], ['bmz', ctrl, st2, false]);

  // 能力无效时 tag!=9999 的 pxe 被 bam 拒绝（不访问 controller）
  const badAbility = { valid: false, inheritsBuffsFrom: null, tags: [7] };
  const p2 = { pxl: [], pxd: [], pxc: new Map(), pxe: [{ tag: 7, status: st, perStack: 0.1 }] };
  const r2 = R({ isAbilityValid: () => false, pzuAdd: () => 0, bmz: () => 2 });
  assert.equal(bqkPxl(p2, { controller: null }, badAbility, 0, 50, r2), 50);
  assert.deepEqual(names(r2.calls), ['pzuAdd', 'isAbilityValid']);

  // 匹配到 pxe 但 controller 为空 → NRE
  assert.throws(
    () => bqkPxl(player, { controller: null }, ability, 0, 100, R({ isAbilityValid: () => true, pzuAdd: () => 0, bmz: () => 1 })),
    /controller/,
  );

  // rt.ws 覆盖 tags=null 的缺省 NRE
  const abNullTags = { valid: true, inheritsBuffsFrom: null, tags: null };
  const p3 = { pxl: [], pxd: [], pxc: new Map(), pxe: [{ tag: 7, status: st, perStack: 0.1 }] };
  const r3 = R({ isAbilityValid: () => true, pzuAdd: () => 0, ws: (a, tag) => tag === 7, bmz: () => 3 });
  assert.equal(bqkPxl(p3, { controller: ctrl }, abNullTags, 0, 100, r3), 100 * (1.0 + f32(f32(3) * f32(0.1))));
  // 缺省路径 tags=null → NRE
  assert.throws(
    () => bqkPxl(p3, { controller: ctrl }, abNullTags, 0, 100, R({ isAbilityValid: () => true, pzuAdd: () => 0, bmz: () => 3 })),
    /\.tags.*null/,
  );
});

test('bqkPxl：NaN 透传（s0 / 加算 bonus / 乘算 bonus）', () => {
  const rt = R({ pzuAdd: () => 0 });
  const empty = { pxl: [], pxd: [], pxe: [], pxc: new Map() };
  assert.ok(Number.isNaN(bqkPxl(empty, {}, null, 0, NaN, rt)));

  const player = {
    pxl: [{ condition: 1, status: null, damageType: 0, bonusDamage: NaN, ability: null, baseBonusDamage: 1, multiplicative: false }],
    pxd: [], pxe: [], pxc: new Map(),
  };
  const r2 = R({ isAbilityValid: () => true, condHit: () => true, pzuAdd: () => 0 });
  assert.ok(Number.isNaN(bqkPxl(player, {}, { valid: true }, 0, 10, r2)));
});

test('bqkConditional：bqkPre + bqkPxl 组合，调用顺序 characterBqk → condHit → pzuAdd', () => {
  const player = {
    pxl: [{ condition: 1, status: null, damageType: 0, bonusDamage: 1, ability: null, baseBonusDamage: 0, multiplicative: false }],
    pxd: [], pxe: [], pxc: new Map(),
  };
  const target = { isEnemy: true, encounterType: 3 };
  const ability = { valid: true };
  const rt = R({ characterBqk: () => 10, isAbilityValid: () => true, condHit: () => true, pzuAdd: () => 1 });
  assert.equal(bqkConditional(player, target, ability, 0, rt), (10 + 1 + 1) * 1);
  assert.deepEqual(names(rt.calls), ['characterBqk', 'condHit', 'pzuAdd']);
});

test('alwaysHealthConditionalCer：player 非空置 1；空安全', () => {
  const p = {};
  alwaysHealthConditionalCer(p);
  assert.equal(p.alwaysHealthConditional, 1);
  assert.equal(alwaysHealthConditionalCer(null), undefined);
  assert.equal(alwaysHealthConditionalCer(undefined), undefined);
});

/* ================================================================== *
 * U-041：新效果类
 * ================================================================== */

test('abilityModifierCer：stat 分派（gga / 未展开分支 / 无操作）', () => {
  const calls = [];
  const ab = { valid: true };
  const rt = R({
    isAbilityValid: (x) => x.valid !== false,
    abilityModifierBranch: (player, effect) => { calls.push(['branch', effect]); },
  });
  // 走 gga 的 stat：2/4/5/18..23
  for (const stat of [2, 4, 5, 18, 19, 20, 21, 22, 23]) {
    const player = { pza: new Map(), pzb: new Map() };
    abilityModifierCer(player, { stat, ability: ab, tag: 0, modifier: 1 }, rt);
    assert.equal(player.pza.get(ab).get(stat), 1, `stat ${stat}`);
  }
  // 未展开分支：1/6/8/13
  for (const stat of [1, 6, 8, 13]) {
    const player = { pza: new Map(), pzb: new Map() };
    const eff = { stat, ability: ab, tag: 0, modifier: 1 };
    abilityModifierCer(player, eff, rt);
    assert.equal(player.pza.size + player.pzb.size, 0);
    assert.equal(calls.length >= 1, true);
    assert.equal(calls[calls.length - 1][0], 'branch');
    assert.equal(calls[calls.length - 1][1], eff);
  }
  // 其它 stat：不调 branch，不写表
  const before = calls.length;
  for (const stat of [0, 3, 7, 17, 24, 999]) {
    const player = { pza: new Map(), pzb: new Map() };
    abilityModifierCer(player, { stat, ability: ab, tag: 0, modifier: 1 }, rt);
    assert.equal(player.pza.size + player.pzb.size, 0);
  }
  assert.equal(calls.length, before);
  assert.equal(calls.length, 4);
  assert.throws(() => abilityModifierCer(null, { stat: 2 }, R({ isAbilityValid: () => true })), /player == null/);
});

test('gga：ability 有效 → pza[ability][stat] 累加；否则 pzb[stat][tag] 累加；均 f32', () => {
  const ab = { valid: true };
  const ab2 = { valid: true };
  const inv = { valid: false };
  const p = { pza: new Map(), pzb: new Map() };
  const rt = R({ isAbilityValid: (x) => x.valid !== false });
  gga(p, 2, ab, 0, 0.1, rt);
  gga(p, 2, ab, 5, 0.2, rt);
  assert.equal(p.pza.get(ab).get(2), f32(f32(0.1) + f32(0.2)));
  assert.equal(p.pza.get(ab).get(2), 0.30000001192092896);
  assert.notEqual(p.pza.get(ab).get(2), 0.1 + 0.2);
  gga(p, 3, ab, 0, 0.5, rt);
  assert.equal(p.pza.get(ab).get(3), 0.5);
  gga(p, 2, ab2, 0, 1.25, rt);
  assert.equal(p.pza.get(ab2).get(2), 1.25);
  assert.equal(p.pza.size, 2);
  // 值先 f32 再累加
  gga(p, 2, ab, 0, 0.4, rt);
  assert.equal(p.pza.get(ab).get(2), f32(f32(f32(0.1) + f32(0.2)) + f32(0.4)));

  // invalid ability → tag 表
  gga(p, 2, inv, 7, 0.1, rt);
  assert.equal(p.pzb.get(2).get(7), f32(0.1));
  gga(p, 2, null, 7, 0.2, rt);
  assert.equal(p.pzb.get(2).get(7), f32(f32(0.1) + f32(0.2)));
  gga(p, 2, inv, 9999, 0.3, rt);
  assert.equal(p.pzb.get(2).get(9999), f32(0.3));

  // 错误
  assert.throws(() => gga({ pza: null, pzb: new Map() }, 2, ab, 0, 1, rt), /pza/);
  assert.throws(() => gga({ pza: new Map(), pzb: null }, 2, null, 0, 1, rt), /pzb/);
});

test('ggb：有效 ability 才查询；f32(pza 基础 + pzb 同 stat 且 ws 命中的 tag)', () => {
  const ab = { valid: true, tags: [7, 9999] };
  const p = { pza: new Map(), pzb: new Map() };
  p.pza.set(ab, new Map([[2, 0.5]]));
  p.pzb.set(2, new Map([[7, 0.1], [8, 0.2]]));
  p.pzb.set(3, new Map([[7, 9]]));
  const rt = R({ isAbilityValid: (x) => x.valid !== false, ws: (a, tag) => a.tags.includes(tag) });
  const expected = f32(f32(0.5) + f32(0.1)); // ab.tags=[7,9999]：tag 8 不命中
  assert.equal(ggb(p, 2, ab, rt), expected);
  assert.equal(expected, 0.6000000238418579);
  // 顺序：isAbilityValid → ws(7) → ws(8)
  assert.deepEqual(names(rt.calls), ['isAbilityValid', 'ws', 'ws']);
  // 注：rt 回调与缺省 tags 回退在下面（pNull）单独覆盖
  assert.deepEqual(rt.calls[1], ['ws', ab, 7]);
  assert.deepEqual(rt.calls[2], ['ws', ab, 8]);

  // 无 pza 基础项 / 无 pzb 命中项
  assert.equal(ggb({ pza: new Map(), pzb: new Map([[2, new Map([[8, 0.3]])]]) }, 2, ab, R({ isAbilityValid: () => true })), 0);
  assert.equal(ggb({ pza: new Map(), pzb: new Map([[3, new Map([[7, 9]])]]) }, 2, ab, R({ isAbilityValid: () => true })), 0);
  // 新 ability 对象：pza 无该技能基础项（仅 ab 有 0.5），pzb 的 tag 也不命中 → 0
  assert.equal(ggb(p, 2, { valid: true, tags: [] }, R({ isAbilityValid: () => true })), 0);

  // ability 空/无效：直接 0，不访问 pza/pzb
  const rEmpty = R({ isAbilityValid: () => false });
  assert.equal(ggb({}, 2, null, rEmpty), 0);
  assert.equal(ggb({}, 2, { valid: false }, rEmpty), 0);
  assert.deepEqual(names(rEmpty.calls), ['isAbilityValid']);

  // ws 回调覆盖
  const rWs = R({ isAbilityValid: () => true, ws: (a, tag) => tag === 8 });
  assert.equal(ggb(p, 2, ab, rWs), f32(f32(0.5) + f32(0.2)));

  // 缺省 tags 为 null → NRE；缺回调
  const pNull = { pza: new Map(), pzb: new Map([[2, new Map([[7, 0.1]])]]) };
  assert.throws(() => ggb(pNull, 2, { valid: true, tags: null }, R({ isAbilityValid: () => true })), /\.tags.*null/);
  assert.throws(() => ggb(p, 2, ab, R({})), /rt\.isAbilityValid/);
  assert.throws(() => ggb({ pza: null, pzb: new Map() }, 2, ab, R({ isAbilityValid: () => true })), /pza/);
  assert.throws(() => ggb({ pza: new Map(), pzb: null }, 2, ab, R({ isAbilityValid: () => true })), /pzb/);
});

test('damagePerSummonCer：pxd 追加 {ability, f32(perSummon)}；空对象 NRE', () => {
  const ab = { id: 'summon' };
  const p = { pxd: [] };
  damagePerSummonCer(p, { summoningAbility: ab, damagePerSummon: 0.1 });
  assert.equal(p.pxd.length, 1);
  assert.equal(p.pxd[0].ability, ab);
  assert.equal(p.pxd[0].perSummon, f32(0.1));
  damagePerSummonCer(p, { damagePerSummon: 2 });
  assert.equal(p.pxd[1].ability, null);
  assert.equal(p.pxd[1].perSummon, 2);
  assert.throws(() => damagePerSummonCer(null, {}), /player == null/);
  assert.throws(() => damagePerSummonCer({ pxd: null }, {}), /pxd/);
});

test('abilityCenterDamageCer：pxh 追加 {ability, f32(halfAngle), f32(damageBonus)}；空对象 NRE', () => {
  const ab = { id: 'aoe' };
  const p = { pxh: [] };
  abilityCenterDamageCer(p, { ability: ab, halfAngle: 30.5, damageBonus: 0.1 });
  assert.equal(p.pxh.length, 1);
  assert.equal(p.pxh[0].ability, ab);
  assert.equal(p.pxh[0].halfAngle, f32(30.5));
  assert.equal(p.pxh[0].damageBonus, f32(0.1));
  assert.throws(() => abilityCenterDamageCer(null, {}), /player == null/);
  assert.throws(() => abilityCenterDamageCer({ pxh: null }, {}), /pxh/);
});

test('ggv：仅 ctx.ability 有效时遍历 pxh；halfAngle>=angle 则乘 (1+f32(bonus))', () => {
  const ab = { valid: true, tags: [] };
  const other = { valid: true };
  const invalid = { valid: false };
  const ctx = { ability: ab, id: 'ctx' };
  const target = { id: 't' };
  const player = {
    pxh: [
      { ability: ab, halfAngle: 30, damageBonus: 0.1 },
      { ability: ab, halfAngle: 10, damageBonus: 0.25 },
      { ability: invalid, halfAngle: 30, damageBonus: 9 },
      { ability: other, halfAngle: 30, damageBonus: 8 },
      { ability: ab, halfAngle: 10, damageBonus: 0.2 },
    ],
  };
  const rt = R({ isAbilityValid: (x) => x.valid !== false, ggvAngle: () => 20 });
  assert.equal(ggv(player, ctx, target, rt), 1.0 + f32(0.1));
  assert.deepEqual(names(rt.calls), [
    'isAbilityValid', 'isAbilityValid', 'ggvAngle',
    'isAbilityValid', 'ggvAngle', 'isAbilityValid', 'ggvAngle',
  ]);
  assert.deepEqual(rt.calls[0], ['isAbilityValid', ab]);
  assert.deepEqual(rt.calls[2], ['ggvAngle', ctx, target]);

  // 多个命中：double 连乘
  const p2 = {
    pxh: [
      { ability: ab, halfAngle: 40, damageBonus: 0.1 },
      { ability: ab, halfAngle: 50, damageBonus: 0.2 },
      { ability: ab, halfAngle: 10, damageBonus: 9 },
    ],
  };
  const r2 = R({ isAbilityValid: () => true, ggvAngle: () => 20 });
  assert.equal(ggv(p2, ctx, target, r2), (1.0 + f32(0.1)) * (1.0 + f32(0.2)));

  // 边界：相等命中；halfAngle 按 f32 落点比较；angle NaN → 不命中
  const pEq = { pxh: [{ ability: ab, halfAngle: 0.1, damageBonus: 0.2 }] };
  assert.equal(ggv(pEq, ctx, target, R({ isAbilityValid: () => true, ggvAngle: () => f32(0.1) })), 1.0 + f32(0.2));
  assert.notEqual(f32(0.1), 0.1000000001);
  // f32(0.1) = 0.10000000149011612：0.1000000001 小于它 → 命中（若按 double 原始 0.1 比较会不命中）
  assert.equal(ggv(pEq, ctx, target, R({ isAbilityValid: () => true, ggvAngle: () => 0.1000000001 })), 1.0 + f32(0.2));
  assert.equal(ggv(pEq, ctx, target, R({ isAbilityValid: () => true, ggvAngle: () => 0.100000002 })), 1.0);
  assert.equal(ggv(pEq, ctx, target, R({ isAbilityValid: () => true, ggvAngle: () => NaN })), 1.0);

  // 门控：ability 空/无效则返回 1.0 且不访问 pxh / 不调 ggvAngle
  const rOff = R({ isAbilityValid: () => false, ggvAngle: () => 0 });
  assert.equal(ggv({}, { ability: null }, target, rOff), 1.0); // ability 空门控先于 player.pxh 访问
  assert.equal(ggv({}, { ability: ab }, target, rOff), 1.0);
  assert.deepEqual(names(rOff.calls), ['isAbilityValid']);

  // 错误
  assert.throws(() => ggv(null, ctx, target, R({ isAbilityValid: () => true })), /player == null/);
  assert.throws(() => ggv(player, null, target, R({ isAbilityValid: () => true })), /ctx == null/);
  assert.throws(() => ggv({ pxh: null }, ctx, target, R({ isAbilityValid: () => true })), /pxh/);
  assert.throws(() => ggv(pEq, ctx, target, R({ isAbilityValid: () => true })), /rt\.ggvAngle/);
});

test('abilityEffectOverrideCer + cew：注册 handler；逐条件放行；计数达时写 pwp', () => {
  const ab = { id: 'override' };
  const list = [{ effect: 1 }];
  const player = { pwp: new Map() };
  const registered = [];
  const effect = { ability: ab, castsRequired: 2, overrideEffects: list };
  const rt = R({ registerEffectOverride: (h) => { registered.push(h); } });
  const handler = abilityEffectOverrideCer(effect, player, rt);
  assert.equal(effect._player, player);
  assert.equal(effect._count, 0);
  assert.equal(registered.length, 1);
  assert.equal(registered[0], handler);
  assert.equal(typeof handler, 'function');

  assert.equal(handler(null, { caster: player, ability: ab }), undefined);
  assert.equal(effect._count, 1);
  assert.equal(player.pwp.size, 0);
  handler(null, { caster: player, ability: ab });
  assert.equal(effect._count, 0);
  assert.equal(player.pwp.get(ab), list);
  assert.equal(player.pwp.get(ab), list); // 同一列表引用
  // 进入下一轮
  handler(null, { caster: player, ability: ab });
  assert.equal(effect._count, 1);
  assert.equal(player.pwp.get(ab), list);

  // 缺 registerEffectOverride
  assert.throws(() => abilityEffectOverrideCer({ ability: ab }, player, R({})), /rt\.registerEffectOverride/);
});

test('cew：caster/ability 不匹配、overrideEffects 空、计数未达 → 直接返回', () => {
  const ab = { id: 'ab' };
  const ab2 = { id: 'ab2' };
  const p = { pwp: new Map() };
  const p2 = { pwp: new Map() };
  const eff = { _player: p, _count: 0, ability: ab, castsRequired: 2, overrideEffects: [1] };
  cew(eff, { caster: p2, ability: ab }, R({})); // caster 不匹配
  assert.equal(eff._count, 0);
  cew(eff, { caster: p, ability: ab2 }, R({})); // ability 不匹配
  assert.equal(eff._count, 0);
  cew(eff, { caster: p }, R({})); // ability undefined != ab
  assert.equal(eff._count, 0);
  assert.equal(p.pwp.size, 0);

  // overrideEffects 空 / null：计数不动
  const e2 = { _player: p, _count: 0, ability: ab, castsRequired: 1, overrideEffects: [] };
  cew(e2, { caster: p, ability: ab }, R({}));
  assert.equal(e2._count, 0);
  const e3 = { _player: p, _count: 0, ability: ab, castsRequired: 1, overrideEffects: null };
  cew(e3, { caster: p, ability: ab }, R({}));
  assert.equal(e3._count, 0);
  assert.equal(p.pwp.size, 0);

  // 计数 1/2：不写；2/2：写
  cew(eff, { caster: p, ability: ab }, R({}));
  assert.equal(eff._count, 1);
  assert.equal(p.pwp.size, 0);
  cew(eff, { caster: p, ability: ab }, R({}));
  assert.equal(eff._count, 0);
  assert.equal(p.pwp.get(ab) && p.pwp.get(ab)[0], 1);
});

test('cew：castsRequired 0/undefined/负数按 max(1,n) 立即触发；ability=null 可作 Map 键', () => {
  const p = { pwp: new Map() };
  const list = [7];
  for (const castsRequired of [0, undefined, -3]) {
    const e = { _player: p, _count: 0, ability: null, castsRequired, overrideEffects: list };
    cew(e, { caster: p, ability: null }, R({}));
    assert.equal(e._count, 0);
    assert.equal(p.pwp.get(null), list);
  }
  // ctx 为 null：caster/ability 均为 null；_player/_ability 也为 null 时匹配成功，写 pwp 时 p 为 null → NRE
  const e = { _player: null, _count: 0, ability: null, castsRequired: 1, overrideEffects: [1] };
  assert.throws(() => cew(e, null, R({})), /pwp/);
  // _player null 但 ctx.caster 非空 → 门控直接返回
  const e2 = { _player: null, _count: 0, ability: null, castsRequired: 1, overrideEffects: [1] };
  cew(e2, { caster: p, ability: null }, R({}));
  assert.equal(e2._count, 0);
});

test('cew：达阈值时 pwp 为空 → NRE；未达阈值不访问 pwp', () => {
  const ab = { id: 'ab' };
  const p = { pwp: null };
  const e = { _player: p, _count: 0, ability: ab, castsRequired: 2, overrideEffects: [1] };
  cew(e, { caster: p, ability: ab }, R({})); // 1/2，不写
  assert.equal(e._count, 1);
  assert.throws(() => cew(e, { caster: p, ability: ab }, R({})), /pwp/);
  // 已清零后重试仍抛
  const e2 = { _player: p, _count: 0, ability: ab, castsRequired: 1, overrideEffects: [1] };
  assert.throws(() => cew(e2, { caster: p, ability: ab }, R({})), /pwp/);
});

/* ================================================================== *
 * U-037：DOT
 * ================================================================== */

test('bcw：等级/层数/stackable/nhy 全 f32；等级取整后 max(0, level-1)', () => {
  const behavior = {
    modifiers: [
      { stat: 1, type: 0, value: { base: 1, perLevel: 0.5 } },
      { stat: 2, type: 1, value: { base: 0.1, perLevel: 0 } },
    ],
  };
  const out = [];
  const bo = { level: 3, stacks: 1, data: { stackable: true }, nhy: 1 };
  const ret = bcw(behavior, bo, out);
  assert.equal(ret, out);
  assert.deepEqual(out, [
    { stat: 1, type: 0, value: 2 },
    { stat: 2, type: 1, value: f32(0.1) },
  ]);
  assert.equal(out[1].value, 0.10000000149011612);

  // level 0 / 负数 → n=0 → base
  for (const level of [0, -5]) {
    const r = bcw({ modifiers: [{ stat: 1, type: 0, value: { base: 0.3, perLevel: 9 } }] }, { level, stacks: 1, data: null, nhy: 1 });
    assert.equal(r[0].value, f32(0.3));
  }
  // level 2.9 按 int32 读 = 2 → n=1
  assert.equal(bcw({ modifiers: [{ stat: 1, type: 0, value: { base: 1, perLevel: 2 } }] }, { level: 2.9, stacks: 1, data: null, nhy: 1 })[0].value, 3);

  // NaN nhy 透传
  assert.ok(Number.isNaN(bcw({ modifiers: [{ stat: 1, type: 0, value: { base: 1, perLevel: 0 } }] }, { level: 1, stacks: 1, data: null, nhy: NaN })[0].value));

  // 缺省 out；空 modifiers
  assert.deepEqual(bcw({ modifiers: [] }, { level: 1, stacks: 1, data: null, nhy: 1 }), []);
  assert.throws(() => bcw({ modifiers: [] }, null), /bo == null/);
});

test('bcw：stacks>1 且 stackable 才乘层数；stacks 为 int32；data 为空且需乘 → NRE', () => {
  const behavior = { modifiers: [{ stat: 1, type: 0, value: { base: 1, perLevel: 0 } }] };
  const mk = (bo) => bcw(behavior, bo)[0].value;
  assert.equal(mk({ level: 1, stacks: 3, data: { stackable: true }, nhy: 0.5 }), 1.5); // f32(3)*0.5
  assert.equal(mk({ level: 1, stacks: 2, data: { stackable: false }, nhy: 1 }), 1);
  assert.equal(mk({ level: 1, stacks: 0, data: { stackable: true }, nhy: 1 }), 1);
  assert.equal(mk({ level: 1, stacks: 1, data: { stackable: true }, nhy: 1 }), 1);
  assert.equal(mk({ level: 1, stacks: -2, data: { stackable: true }, nhy: 1 }), 1);
  assert.equal(mk({ level: 1, stacks: 2.9, data: { stackable: true }, nhy: 1 }), 2); // int32 读 → 2
  assert.equal(mk({ level: 1, stacks: 2, data: {}, nhy: 1 }), 1); // stackable undefined
  assert.throws(() => mk({ level: 1, stacks: 2, data: null, nhy: 1 }), /bo\.data/);
  // 层数乘完再乘 nhy，f32 连续落点
  assert.equal(
    mk({ level: 1, stacks: 3, data: { stackable: true }, nhy: 0.1 }),
    f32(f32(1 * f32(3)) * f32(0.1)),
  );
});

test('bck：caster 无效返回 0；=(bqj+bau62)*(raw*msqBpy)，double 运算', () => {
  const behavior = { damagePerTick: 10.5, damageType: 0 };
  const caster = { valid: true };
  const st = { 23: 1.25, 65: 0.5, 62: 0.75 };
  const rt = R({
    isCharacterValid: (c) => c.valid !== false,
    bpl: () => 100n,
    stat: (c, id) => st[id] ?? 0,
  });
  // bqj = (1.25+1.0)+0.5 = 2.75；s62 = 0.75；raw=100；msqBpy=2 → 3.5*200
  assert.equal(bck(behavior, caster, 2, rt), 700);
  assert.deepEqual(names(rt.calls), ['isCharacterValid', 'bpl', 'stat', 'stat', 'stat']);
  assert.deepEqual(rt.calls[1], ['bpl', caster, 0, f32(10.5)]);
  assert.deepEqual(rt.calls[2], ['stat', caster, 23]);
  assert.deepEqual(rt.calls[3], ['stat', caster, 65]);
  assert.deepEqual(rt.calls[4], ['stat', caster, 62]);

  // caster 空/无效 → 0.0，不调后续
  const r0 = R({ isCharacterValid: (c) => c.valid !== false });
  assert.equal(bck(behavior, null, 2, r0), 0);
  assert.equal(bck(behavior, { valid: false }, 2, r0), 0);
  assert.deepEqual(names(r0.calls), ['isCharacterValid']);

  // damageType 索引：0→23、5→28、其它→23
  for (const [type, idx] of [[0, 23], [5, 28], [6, 23], [-1, 23]]) {
    const r = R({
      isCharacterValid: () => true,
      bpl: () => 1,
      stat: (c, id) => (id === idx ? 2 : 0),
    });
    assert.equal(bck({ damagePerTick: 1, damageType: type }, caster, 1, r), (2 + 1) * (1 * 1), `type ${type}`);
    assert.equal(r.calls[2][2], idx);
  }

  // raw 按 int64 截断；f32(damagePerTick)
  const r2 = R({ isCharacterValid: () => true, bpl: () => 3.9, stat: () => 0 });
  // (0+1)*(3*2) = 6
  assert.equal(bck({ damagePerTick: 0.1, damageType: 0 }, caster, 2, r2), 6);
  assert.equal(r2.calls[1][3], f32(0.1));

  // NaN 透传（stat 65/62 非有限）
  const rN = R({ isCharacterValid: () => true, bpl: () => 1, stat: (c, id) => (id === 62 ? NaN : 0) });
  assert.ok(Number.isNaN(bck(behavior, caster, 1, rN)));
  const rN2 = R({ isCharacterValid: () => true, bpl: () => 1, stat: (c, id) => (id === 23 ? NaN : 0) });
  assert.ok(Number.isNaN(bck(behavior, caster, 1, rN2)));

  // 缺回调
  assert.throws(() => bck(behavior, caster, 1, R({ isCharacterValid: () => true })), /rt\.bpl/);
  assert.throws(() => bck(behavior, caster, 1, R({ isCharacterValid: () => true, bpl: () => 1 })), /rt\.stat/);
  assert.throws(() => bck(behavior, caster, 1, R({})), /rt\.isCharacterValid/);
});

test('bcj：canCrit 门控与 bo 空 NRE；caster 空/无效不随机；p>r 才暴击（f32 比较）', () => {
  for (const d of [false, undefined]) {
    const rt = R({});
    assert.deepEqual(bcj({ canCrit: false }, null, null, d, rt), { crit: false, factor: 1.0 });
    assert.equal(rt.calls.length, 0);
  }
  // 强制暴击（d=true）：bo 为空 → NRE
  assert.throws(() => bcj({ canCrit: false }, null, {}, true, R({})), /bo == null/);
  assert.throws(() => bcj({ canCrit: true }, null, {}, false, R({})), /bo == null/);

  // bo 存在但 caster 为空 → 不暴击，不调随机
  const rt1 = R({ isCharacterValid: () => true });
  assert.deepEqual(bcj({ canCrit: true }, { caster: null }, {}, false, rt1), { crit: false, factor: 1.0 });
  assert.equal(rt1.calls.length, 0);

  // caster 无效 → 不暴击；只调 isCharacterValid
  const rt2 = R({ isCharacterValid: () => false, randomValue: () => 0, bqg: () => 1 });
  assert.deepEqual(bcj({ canCrit: false }, { caster: { valid: false } }, {}, true, rt2), { crit: false, factor: 1.0 });
  assert.deepEqual(names(rt2.calls), ['isCharacterValid']);

  // p <= r → 不暴击；相等也不暴击；随后不再 stat
  const mk = (random, prob) => R({
    isCharacterValid: () => true,
    randomValue: () => random,
    bqg: () => prob,
    stat: () => 9,
  });
  const rEq = mk(0.25, 0.25);
  assert.deepEqual(bcj({ canCrit: true }, { caster: {} }, { id: 't' }, false, rEq), { crit: false, factor: 1.0 });
  assert.deepEqual(names(rEq.calls), ['isCharacterValid', 'randomValue', 'bqg']);
  assert.equal(bcj({ canCrit: true }, { caster: {} }, {}, false, mk(0.9, 0.2)).crit, false);

  // f32 比较：raw 0.100000001(f64) 与 0.1(f64) 在 f32 下相等 → 不暴击（若按 double 比较会误判暴击）
  const rF32 = R({ isCharacterValid: () => true, randomValue: () => 0.1, bqg: () => 0.100000001 });
  assert.equal(bcj({ canCrit: true }, { caster: {} }, {}, false, rF32).crit, false);
  // 0.1f < 0.10000001 → 暴击（f32 化后 0.10000001f > 0.1f）
  const rF32b = R({ isCharacterValid: () => true, randomValue: () => 0.1, bqg: () => 0.10000001, stat: (c, id) => (id === 5 ? 1 : 0) });
  assert.equal(bcj({ canCrit: true }, { caster: {} }, {}, false, rF32b).crit, true);
});

test('bcj：暴击后 = 1 + f32(f32(1 - max(0,dr)) * critMult)；dr=bau(60)，Player 加 ggg', () => {
  const target = { id: 't' };
  const caster = { isPlayer: false };
  const st = { 5: 1.5, 60: 0.3 };
  const rt = R({
    isCharacterValid: () => true,
    randomValue: () => 0.1,
    bqg: () => 0.2,
    stat: (ch, id) => st[id] ?? 0,
  });
  const r = bcj({ canCrit: true }, { caster }, target, false, rt);
  const critMult = f32(1.5);
  const dr = f32(0.3);
  const expected = 1.0 + f32(f32(1.0 - Math.max(0.0, dr)) * critMult);
  assert.equal(r.crit, true);
  assert.equal(r.factor, expected);
  assert.deepEqual(names(rt.calls), ['isCharacterValid', 'randomValue', 'bqg', 'stat', 'stat']);
  assert.deepEqual(rt.calls[3], ['stat', caster, 5]);
  assert.deepEqual(rt.calls[4], ['stat', target, 60]);

  // stat(60)=5 → bau(60,5)=cap 1.0 → dr=1 → 1-dr=0 → factor 1
  const rCap = R({
    isCharacterValid: () => true, randomValue: () => 0, bqg: () => 1,
    stat: (ch, id) => (id === 5 ? 1.5 : 5),
  });
  assert.equal(bcj({ canCrit: true }, { caster }, target, false, rCap).factor, 1.0);

  // dr 为负 → max(0,dr)=0 → factor = 1 + f32(1*critMult)
  const rNeg = R({
    isCharacterValid: () => true, randomValue: () => 0, bqg: () => 1,
    stat: (ch, id) => (id === 5 ? 1.5 : -2),
  });
  assert.equal(bcj({ canCrit: true }, { caster }, target, false, rNeg).factor, 1.0 + f32(1.0 * f32(1.5)));

  // dr NaN → max(0,NaN)=NaN → 1-NaN=NaN → factor NaN
  const rDrNaN = R({
    isCharacterValid: () => true, randomValue: () => 0, bqg: () => 1,
    stat: (ch, id) => (id === 5 ? 1.5 : NaN),
  });
  assert.ok(Number.isNaN(bcj({ canCrit: true }, { caster }, target, false, rDrNaN).factor));

  // critMult NaN（stat(5)=NaN）→ factor NaN
  const rCritNaN = R({
    isCharacterValid: () => true, randomValue: () => 0, bqg: () => 1,
    stat: (ch, id) => (id === 5 ? NaN : 0.3),
  });
  assert.ok(Number.isNaN(bcj({ canCrit: true }, { caster }, target, false, rCritNaN).factor));

  // Player：critMult = f32(f32(bau(5,stat5)) + f32(ggg(caster,target)))；顺序 stat(5) → ggg → stat(60)
  const pc = { isPlayer: true };
  const rtP = R({
    isCharacterValid: () => true,
    randomValue: () => 0,
    bqg: () => 1,
    stat: (ch, id) => (id === 5 ? 1.5 : 0.3),
    ggg: () => 0.1,
  });
  const rp = bcj({ canCrit: true }, { caster: pc }, target, false, rtP);
  const pCrit = f32(f32(1.5) + f32(0.1));
  assert.equal(rp.factor, 1.0 + f32(f32(1.0 - Math.max(0.0, f32(0.3))) * pCrit));
  assert.deepEqual(names(rtP.calls), ['isCharacterValid', 'randomValue', 'bqg', 'stat', 'ggg', 'stat']);
  assert.deepEqual(rtP.calls[4], ['ggg', pc, target]);

  // Player 且 ggg NaN → factor NaN
  const rtPN = R({
    isCharacterValid: () => true, randomValue: () => 0, bqg: () => 1,
    stat: (ch, id) => (id === 5 ? 1.5 : 0.3), ggg: () => NaN,
  });
  assert.ok(Number.isNaN(bcj({ canCrit: true }, { caster: pc }, target, false, rtPN).factor));

  // 非 Player 不要求 rt.ggg；target 为空且已暴击 → NRE（在 stat(5) 之后）
  const rtT = R({ isCharacterValid: () => true, randomValue: () => 0, bqg: () => 1, stat: () => 1.5 });
  assert.throws(() => bcj({ canCrit: true }, { caster }, null, false, rtT), /target == null/);
  assert.deepEqual(names(rtT.calls), ['isCharacterValid', 'randomValue', 'bqg', 'stat']);
});

test('bcj：缺必需回调 → TypeError', () => {
  const bo = { caster: {} };
  assert.throws(() => bcj({ canCrit: true }, bo, {}, false, R({})), /rt\.isCharacterValid/);
  assert.throws(() => bcj({ canCrit: true }, bo, {}, false, R({ isCharacterValid: () => true })), /rt\.randomValue/);
  assert.throws(
    () => bcj({ canCrit: true }, bo, {}, false, R({ isCharacterValid: () => true, randomValue: () => 0 })),
    /rt\.bqg/,
  );
  assert.throws(
    () => bcj({ canCrit: true }, bo, {}, false, R({ isCharacterValid: () => true, randomValue: () => 0, bqg: () => 1 })),
    /rt\.stat/,
  );
});

/** bcf 测试公用：默认 rt（可覆盖任意键；用 null 删除键） */
function bcfRt(over = {}, calls = []) {
  const defs = {
    isAbilityValid: (a) => a.valid !== false,
    isCharacterValid: (c) => c.valid !== false,
    bpl: () => 100,
    stat: () => 0,
    bld: () => 10,
    bkm: () => {},
    bkn: () => {},
    blf: () => 5,
    ble: () => 5,
    bla: () => 100.5,
    bpy: () => 1.5,
    ...over,
  };
  for (const k of Object.keys(defs)) if (defs[k] == null) delete defs[k];
  return R(defs, calls);
}

const BCF_BEHAVIOR = { reapplyMode: 0, damagePerTick: 10, damageType: 0, canCrit: false };
const BCF_CASter = { valid: true, isPlayer: false };
const BCF_OLD_CASTER = { valid: true, isPlayer: false, id: 'old' };

function bcfCtx(over = {}) {
  return { caster: BCF_CASter, ability: { valid: true }, msq: 2.0, mtc: { hasValue: true, value: 3 }, ...over };
}
function bcfBo(over = {}) {
  return {
    data: { stackable: true }, caster: BCF_OLD_CASTER, duration: 8, damage: 300,
    level: 2, stacks: 1, nhy: 1, category: 0, field20: 7, field28: 3, ...over,
  };
}

test('bcf：mode0 新值≥旧值则覆盖并 bkm+bkn；顺序与入参（ctx.caster/bld/level 截断）', () => {
  const calls = [];
  const bo = bcfBo();
  const ctx = bcfCtx();
  bcf(BCF_BEHAVIOR, bo, ctx, {}, bcfRt({}, calls));
  // newDmg = (1+0)*(100 * (2*1.5)) = 300
  assert.equal(bo.damage, 300);
  assert.equal(bo.level, 3);
  assert.equal(bo.duration, 8); // mode0 不改时长
  assert.equal(bo.field28, 3);
  assert.deepEqual(names(calls), [
    'isAbilityValid', 'isCharacterValid', 'bpy', 'isCharacterValid', 'bpl',
    'stat', 'stat', 'stat', 'bld', 'bkm', 'bkn',
  ]);
  assert.deepEqual(calls[2], ['bpy', BCF_CASter, ctx.ability]);
  assert.deepEqual(calls[3], ['isCharacterValid', BCF_CASter]);
  assert.deepEqual(calls[7], ['stat', BCF_CASter, 62]);
  assert.deepEqual(calls[8], ['bld', bo.data, 3, BCF_CASter, false]);
  assert.deepEqual(calls[9], ['bkm', bo, ctx]);
  assert.deepEqual(calls[10], ['bkn', bo, 10]);
});

test('bcf：mode0 新值小于旧值（或旧值 NaN）→ 直接返回；bck/bld 仍已调用', () => {
  const calls = [];
  const bo = bcfBo({ damage: 500 });
  bcf(BCF_BEHAVIOR, bo, bcfCtx(), {}, bcfRt({}, calls));
  assert.equal(bo.damage, 500);
  assert.equal(bo.level, 2);
  assert.equal(bo.duration, 8);
  assert.ok(names(calls).includes('bld'));
  assert.equal(names(calls).includes('bkm'), false);
  assert.equal(names(calls).includes('bkn'), false);

  const calls2 = [];
  const boN = bcfBo({ damage: NaN });
  bcf(BCF_BEHAVIOR, boN, bcfCtx(), {}, bcfRt({}, calls2));
  assert.ok(Number.isNaN(boN.damage));
  assert.equal(boN.level, 2);
  assert.equal(names(calls2).includes('bkm'), false);
});

test('bcf：mode1 加权重算（oldRem 用 bo.caster、newRem 用 ctx.caster；缺省 1.0）；tail 不调 bkn', () => {
  const calls = [];
  const bo = bcfBo({ damage: 200 });
  const ctx = bcfCtx();
  // oldRem=4（bo.caster）、newRem=5（ctx.caster）→ wOld=8/4=2，wNew=f32(10/5)=2 → (2*200+2*300)/2
  const rt = bcfRt({ blf: (data, c) => (c === BCF_OLD_CASTER ? 4 : 5) }, calls);
  bcf({ ...BCF_BEHAVIOR, reapplyMode: 1 }, bo, ctx, {}, rt);
  assert.equal(bo.damage, 500);
  assert.equal(bo.level, 3);
  assert.equal(bo.duration, 10);
  assert.equal(bo.field28, 10);
  assert.equal(bo.field20, 7); // category 0 不改
  const order = names(calls);
  assert.deepEqual(order.slice(order.indexOf('bld')), ['bld', 'blf', 'blf', 'bkm']);
  const blfs = calls.filter((c) => c[0] === 'blf');
  assert.deepEqual(blfs[0], ['blf', bo.data, BCF_OLD_CASTER, false]);
  assert.deepEqual(blfs[1], ['blf', bo.data, BCF_CASter, false]);
  assert.equal(order.includes('bkn'), false);

  // oldRem=0 / newRem=0 → 用缺省 1.0：wOld=1、wNew=1 → 200+300
  const bo2 = bcfBo({ damage: 200 });
  bcf({ ...BCF_BEHAVIOR, reapplyMode: 1 }, bo2, ctx, {}, bcfRt({ blf: () => 0 }));
  assert.equal(bo2.damage, 500);
  // newRem=0 但 oldRem=4：wOld=2、wNew=1 → 2*200+1*300
  const bo3 = bcfBo({ damage: 200 });
  bcf({ ...BCF_BEHAVIOR, reapplyMode: 1 }, bo3, ctx, {}, bcfRt({ blf: (d, c) => (c === BCF_OLD_CASTER ? 4 : 0) }));
  assert.equal(bo3.damage, 700);

  // category 1/2：field20 = f32(bla()) + f32(dur)
  for (const category of [1, 2]) {
    const b = bcfBo({ damage: 200, category });
    bcf({ ...BCF_BEHAVIOR, reapplyMode: 1 }, b, ctx, {}, bcfRt());
    assert.equal(b.field20, 100.5 + 10);
  }
  const b4 = bcfBo({ damage: 200, category: 3 });
  bcf({ ...BCF_BEHAVIOR, reapplyMode: 1 }, b4, ctx, {}, bcfRt());
  assert.equal(b4.field20, 7);
});

test('bcf：mode2 Math.Max(old,new) 语义（old 大/NaN 保旧，new NaN 取新）+ 层数 min(stacks+1, ble)', () => {
  const cmp = (oldDmg, newDmgExpr) => {
    const bo = bcfBo({ damage: oldDmg, stacks: 1 });
    // 用 stat(62) 控制新值：bck = (1 + stat62) * (100 * 2) = 200*(1+s62) → 需 200 或 201 等
    // 简化：用 bpl 控制 raw → newDmg = 2 * raw
    let raw = 100;
    const rt = bcfRt({ bpl: () => raw, bpy: () => 1.0 });
    raw = newDmgExpr;
    const ctx = bcfCtx();
    bcf({ ...BCF_BEHAVIOR, reapplyMode: 2 }, bo, ctx, {}, rt);
    return { bo, ctx };
  };
  // newDmg = 2*raw（bck: (1+0)*(raw*2)）
  assert.equal(cmp(200, 150).bo.damage, 300); // 300 > 200 → new
  assert.equal(cmp(500, 150).bo.damage, 500); // 300 < 500 → old
  // new NaN（bpl 返回 NaN → cvttsd2si INT64_MIN → raw*2 = -1.84e19；不是 NaN）
  // 用 stat(62)=NaN 让 bck 为 NaN
  {
    const bo = bcfBo({ damage: 300 });
    bcf({ ...BCF_BEHAVIOR, reapplyMode: 2 }, bo, bcfCtx(), {}, bcfRt({ stat: (c, id) => (id === 62 ? NaN : 0) }));
    assert.ok(Number.isNaN(bo.damage)); // old 有限 + new NaN → new 胜
  }
  {
    const bo = bcfBo({ damage: NaN });
    bcf({ ...BCF_BEHAVIOR, reapplyMode: 2 }, bo, bcfCtx(), {}, bcfRt());
    assert.ok(Number.isNaN(bo.damage)); // old NaN → 保旧
  }
  {
    const bo = bcfBo({ damage: 300 });
    bcf({ ...BCF_BEHAVIOR, reapplyMode: 2 }, bo, bcfCtx(), {}, bcfRt({ stat: (c, id) => (id === 62 ? NaN : 0) }));
    assert.ok(Number.isNaN(bo.damage));
  }

  // 层数：stacks+1 与 ble 取 min；tail 写 level/field28/duration 且 bkm、不 bkn
  const calls = [];
  const bo = bcfBo({ damage: 200, stacks: 1 });
  const ctx = bcfCtx();
  bcf({ ...BCF_BEHAVIOR, reapplyMode: 2 }, bo, ctx, {}, bcfRt({ ble: () => 5 }, calls));
  assert.equal(bo.damage, 300);
  assert.equal(bo.stacks, 2);
  assert.equal(bo.level, 3);
  assert.equal(bo.field28, 10);
  assert.equal(bo.duration, 10);
  const order = names(calls);
  assert.deepEqual(order.slice(order.indexOf('bld')), ['bld', 'ble', 'bkm']);
  assert.deepEqual(calls.find((c) => c[0] === 'ble'), ['ble', bo.data, BCF_CASter, false]);
  assert.equal(order.includes('bkn'), false);

  // 上限：stacks=5、ble=5 → 5；stacks=0、ble=5 → 1
  const bo2 = bcfBo({ damage: 200, stacks: 5 });
  bcf({ ...BCF_BEHAVIOR, reapplyMode: 2 }, bo2, bcfCtx(), {}, bcfRt({ ble: () => 5 }));
  assert.equal(bo2.stacks, 5);
  const bo3 = bcfBo({ damage: 200, stacks: 0 });
  bcf({ ...BCF_BEHAVIOR, reapplyMode: 2 }, bo3, bcfCtx(), {}, bcfRt({ ble: () => 5 }));
  assert.equal(bo3.stacks, 1);
});

test('bcf：门控/短路（ability 或 caster 无效/为空 → bpy=1.0 不调 bpy；mode 未知不写）', () => {
  // ability 为空；caster 有效 → 不调 bpy，msqBpy = 2*1 → newDmg=200
  const calls = [];
  const bo = bcfBo({ damage: 100 });
  bcf(BCF_BEHAVIOR, bo, bcfCtx({ ability: null }), {}, bcfRt({ bpy: null }, calls));
  assert.equal(bo.damage, 200);
  assert.equal(names(calls).includes('bpy'), false);

  // ability 无效
  const calls2 = [];
  const bo2 = bcfBo({ damage: 100 });
  bcf(BCF_BEHAVIOR, bo2, bcfCtx({ ability: { valid: false } }), {}, bcfRt({ bpy: null }, calls2));
  assert.equal(bo2.damage, 200);
  assert.equal(calls2.filter((c) => c[0] === 'isAbilityValid').length, 1);
  assert.equal(names(calls2).includes('bpy'), false);

  // caster 无效：bpy 不调；bck 返回 0 → newDmg 0；mode0: 0>=0（旧值 0）→ 覆盖
  const calls3 = [];
  const bo3 = bcfBo({ damage: 0 });
  bcf(BCF_BEHAVIOR, bo3, bcfCtx({ caster: { valid: false } }), {}, bcfRt({ bpy: null }, calls3));
  assert.equal(bo3.damage, 0);
  assert.equal(bo3.level, 3);
  assert.equal(names(calls3).includes('bpy'), false);
  assert.equal(names(calls3).includes('bkm'), true);
  assert.equal(names(calls3).includes('bkn'), true);

  // 未知 mode（3）：bck、bld 仍已调；bo 不写、不调 bkm/blf/ble/bkn
  const calls4 = [];
  const bo4 = bcfBo({ damage: 100, level: 2, duration: 8, field28: 3 });
  bcf({ ...BCF_BEHAVIOR, reapplyMode: 3 }, bo4, bcfCtx(), {}, bcfRt({}, calls4));
  assert.equal(bo4.damage, 100);
  assert.equal(bo4.level, 2);
  assert.equal(bo4.duration, 8);
  assert.equal(bo4.field28, 3);
  const n4 = names(calls4);
  assert.equal(n4.includes('bld'), true);
  for (const k of ['bkm', 'bkn', 'blf', 'ble']) assert.equal(n4.includes(k), false, k);
});

test('bcf：f32/double 落点、bpy 不 f32 化、level 截断、ctx/bo NRE', () => {
  // msq 先 f32：0.1f * bpy(1.5) = 0.1500000022351742；raw=100 → newDmg = 15.000000223517418
  const bo = bcfBo({ damage: 0 });
  const calls = [];
  bcf(BCF_BEHAVIOR, bo, bcfCtx({ msq: 0.1 }), {}, bcfRt({ bpy: () => 1.5 }, calls));
  assert.equal(bo.damage, 100 * (f32(0.1) * 1.5));

  // bpy 直接 double：2 * 3.3 → 100*(2*3.3)
  const bo2 = bcfBo({ damage: 0 });
  bcf(BCF_BEHAVIOR, bo2, bcfCtx(), {}, bcfRt({ bpy: () => 3.3 }));
  assert.equal(bo2.damage, 100 * (2 * 3.3));

  // level = toInt32(vw)：mtc 3.7 → 3；NaN → INT32_MIN；无 mtc 且 ability null → vw=1
  const bo3 = bcfBo({ damage: 0, level: 0 });
  bcf(BCF_BEHAVIOR, bo3, bcfCtx({ mtc: { hasValue: true, value: 3.7 } }), {}, bcfRt());
  assert.equal(bo3.level, 3);
  const bo4 = bcfBo({ damage: 0, level: 0 });
  const calls4 = [];
  bcf(BCF_BEHAVIOR, bo4, bcfCtx({ mtc: { hasValue: true, value: NaN } }), {}, bcfRt({}, calls4));
  assert.equal(bo4.level, -2147483648);
  assert.deepEqual(calls4.find((c) => c[0] === 'bld'), ['bld', bo4.data, -2147483648, BCF_CASter, false]);
  const bo5 = bcfBo({ damage: 0, level: 0 });
  bcf(BCF_BEHAVIOR, bo5, bcfCtx({ ability: null, mtc: { hasValue: false } }), {}, bcfRt({ bpy: null }));
  assert.equal(bo5.level, 1);

  // ctx 为空 → NRE，未调任何回调
  const c0 = [];
  assert.throws(() => bcf(BCF_BEHAVIOR, bcfBo(), null, {}, bcfRt({}, c0)), /ctx == null/);
  assert.equal(c0.length, 0);

  // bo 为空：bck 已调，bld 之前抛
  const c1 = [];
  assert.throws(() => bcf(BCF_BEHAVIOR, null, bcfCtx(), {}, bcfRt({}, c1)), /bo == null/);
  assert.equal(names(c1).includes('bpl'), true);
  assert.equal(names(c1).includes('bld'), false);

  // 缺回调
  assert.throws(() => bcf(BCF_BEHAVIOR, bcfBo(), bcfCtx(), {}, bcfRt({ bpy: null })), /rt\.bpy/);
  assert.throws(() => bcf(BCF_BEHAVIOR, bcfBo(), bcfCtx(), {}, bcfRt({ bld: null })), /rt\.bld/);
  assert.throws(() => bcf({ ...BCF_BEHAVIOR, reapplyMode: 1 }, bcfBo(), bcfCtx(), {}, bcfRt({ blf: null })), /rt\.blf/);
  assert.throws(() => bcf({ ...BCF_BEHAVIOR, reapplyMode: 2 }, bcfBo(), bcfCtx(), {}, bcfRt({ ble: null })), /rt\.ble/);
  assert.throws(() => bcf(BCF_BEHAVIOR, bcfBo(), bcfCtx(), {}, bcfRt({ bkm: null })), /rt\.bkm/);
  assert.throws(() => bcf(BCF_BEHAVIOR, bcfBo(), bcfCtx(), {}, bcfRt({ bkn: null })), /rt\.bkn/);
});

/** bcg 测试公用 */
function bcgRt(over = {}, calls = []) {
  const defs = {
    isCharacterValid: (c) => c.valid !== false,
    isAbilityValid: (a) => a.valid !== false,
    bqk: () => 1,
    hitLevel: () => 70,
    bqa: () => true,
    randomValue: () => 0.9,
    bqg: () => 0.1,
    stat: () => 0,
    bpl: () => 100,
    ggg: () => 0,
    ...over,
  };
  for (const k of Object.keys(defs)) if (defs[k] == null) delete defs[k];
  return R(defs, calls);
}
const BCG_BEHAVIOR = { damageType: 0, canCrit: false };
const BCG_DOT_DATA = { id: 'hydra', stackable: true };
const BCG_CASTER = { valid: true, isPlayer: false, id: 'caster' };
const BCG_TARGET = { valid: true, dead: 0, id: 'target' };

test('bcg：正常结算（bqk×nhy×bcj→Math.Round→cvttsd2si；hit 形状；bqa 转发）', () => {
  const calls = [];
  const bo = { damage: 100.6, stacks: 1, nhy: 1, data: BCG_DOT_DATA, caster: BCG_CASTER };
  const rt = bcgRt({}, calls);
  const hit = bcg(BCG_BEHAVIOR, bo, BCG_TARGET, rt);
  assert.equal(hit.damage, 101);
  assert.equal(hit.crit, false);
  assert.equal(hit.damageType, 0);
  assert.equal(hit.level, 70);
  assert.equal(hit.isDirect, false);
  assert.equal(hit.caster, BCG_CASTER);
  assert.equal(hit.ability, null);
  assert.equal(hit.source, BCG_DOT_DATA);
  assert.equal(hit.suppressTargetHitVFX, false);
  assert.deepEqual(names(calls), ['isCharacterValid', 'isCharacterValid', 'bqk', 'isCharacterValid', 'hitLevel', 'bqa']);
  assert.deepEqual(calls[2], ['bqk', BCG_CASTER, BCG_TARGET, null, 0]);
  assert.deepEqual(calls[3], ['isCharacterValid', BCG_CASTER]);
  assert.deepEqual(calls[4], ['hitLevel', BCG_CASTER]);
  assert.equal(calls[5][1], BCG_TARGET);
  assert.equal(calls[5][2], hit); // 同一 hit 对象
  // 无观察者回调：不抛
});

test('bcg：目标 null/无效/已死 → 提前返回 null（不触碰 bo / 不调 bqk）', () => {
  const rt0 = bcgRt({}, []);
  // target null：连 isCharacterValid 都不调（rt 缺回调也不抛）
  assert.equal(bcg(BCG_BEHAVIOR, null, null, {}), null);
  assert.equal(bcg(BCG_BEHAVIOR, null, null, rt0), null);
  assert.equal(rt0.calls.length, 0);

  const r1 = bcgRt({}, []);
  assert.equal(bcg(BCG_BEHAVIOR, null, { valid: false }, r1), null);
  assert.deepEqual(names(r1.calls), ['isCharacterValid']);

  const r2 = bcgRt({}, []);
  assert.equal(bcg(BCG_BEHAVIOR, null, { valid: true, dead: 1 }, r2), null);
  assert.deepEqual(names(r2.calls), ['isCharacterValid']);
  // 死亡判定在 bo 空检查之前
  assert.equal(bcg(BCG_BEHAVIOR, null, { valid: true, dead: 1 }, r2), null);
});

test('bcg：bo 为空且目标有效存活 → NRE（0x4BCCBD）', () => {
  assert.throws(() => bcg(BCG_BEHAVIOR, null, BCG_TARGET, bcgRt()), /bo == null/);
});

test('bcg：caster 无效/为空 → 不调 bqk、不调 hitLevel（level=1），caster 原值进 hit', () => {
  // 无效 caster
  const calls = [];
  const invalidCaster = { valid: false, id: 'bad' };
  const bo = { damage: 100.6, stacks: 1, nhy: 1, data: BCG_DOT_DATA, caster: invalidCaster };
  const hit = bcg(BCG_BEHAVIOR, bo, BCG_TARGET, bcgRt({ bqk: null, hitLevel: null }, calls));
  assert.equal(hit.damage, 101);
  assert.equal(hit.level, 1);
  assert.equal(hit.caster, invalidCaster);
  assert.deepEqual(names(calls), ['isCharacterValid', 'isCharacterValid', 'isCharacterValid', 'bqa']);

  // 空 caster：不调 isCharacterValid(caster)
  const calls2 = [];
  const bo2 = { damage: 100.6, stacks: 1, nhy: 1, data: BCG_DOT_DATA, caster: null };
  const hit2 = bcg(BCG_BEHAVIOR, bo2, BCG_TARGET, bcgRt({ bqk: null, hitLevel: null }, calls2));
  assert.equal(hit2.level, 1);
  assert.equal(hit2.caster, null);
  assert.deepEqual(names(calls2), ['isCharacterValid', 'bqa']);
});

test('bcg：层数仅 int32>1 才乘；nhy 先 f32 后 double；NaN/越界 → INT64_MIN', () => {
  const mkHit = (over, rtOver) => {
    const bo = { damage: 100.5, stacks: 1, nhy: 1, data: BCG_DOT_DATA, caster: BCG_CASTER, ...over };
    return bcg(BCG_BEHAVIOR, bo, BCG_TARGET, bcgRt({ hitLevel: () => 1, ...rtOver }));
  };
  // banker's rounding：100.5 → 100（偶数）；×2 → 201；×3 → round(301.5)=302
  assert.equal(mkHit({ stacks: 1 }).damage, 100);
  assert.equal(mkHit({ stacks: 2 }).damage, 201);
  assert.equal(mkHit({ stacks: 3 }).damage, 302);
  assert.equal(mkHit({ stacks: 0 }).damage, 100);
  assert.equal(mkHit({ stacks: -3 }).damage, 100);
  assert.equal(mkHit({ stacks: 2.9 }).damage, 201);

  // nhy f32 落点判别：5 * f32(0.1) = 0.5000000074505806 → round 1；若按 double 0.5 → round 0
  assert.equal(mkHit({ damage: 5, nhy: 0.1, stacks: 1 }).damage, 1);

  // 已有 caster（bqk×1）：bqk 返回 2.5 → 100 * 2.5 = 250（用 caster 有效路径）
  const calls = [];
  const bo = { damage: 100, stacks: 1, nhy: 1, data: BCG_DOT_DATA, caster: BCG_CASTER };
  const hit = bcg(BCG_BEHAVIOR, bo, BCG_TARGET, bcgRt({ bqk: () => 2.5 }, calls));
  assert.equal(hit.damage, 250);
  assert.deepEqual(calls.find((c) => c[0] === 'bqk'), ['bqk', BCG_CASTER, BCG_TARGET, null, 0]);

  // NaN → round 得 NaN → cvttsd2si INT64_MIN；1e19 越界 → INT64_MIN
  assert.equal(mkHit({ damage: NaN }).damage, -9223372036854775808);
  assert.equal(mkHit({ damage: 1e19 }).damage, -9223372036854775808);
  assert.equal(mkHit({ damage: 100, nhy: NaN }).damage, -9223372036854775808);
  assert.equal(mkHit({ damage: 100, stacks: 1 }, { bqk: () => NaN }).damage, -9223372036854775808);
});

test('bcg：harmless 浮点负半值；bcg 的 crit=true 路径（bcj 门控：仅 canCrit）', () => {
  // 负数 banker's：-2.5 → -2
  assert.equal(roundHalfEven(-2.5), -2);
  const boNeg = { damage: -2.5, stacks: 1, nhy: 1, data: BCG_DOT_DATA, caster: null };
  assert.equal(bcg(BCG_BEHAVIOR, boNeg, BCG_TARGET, bcgRt()).damage, -2);

  // canCrit=false 且 d=false：bcj 不调 randomValue/bqg
  const calls = [];
  const bo = { damage: 100, stacks: 1, nhy: 1, data: BCG_DOT_DATA, caster: BCG_CASTER };
  const hit = bcg({ canCrit: false, damageType: 1 }, bo, BCG_TARGET, bcgRt({}, calls));
  assert.equal(hit.crit, false);
  assert.equal(hit.damage, 100);
  assert.equal(hit.damageType, 1);
  assert.equal(names(calls).includes('randomValue'), false);

  // canCrit=true，p>r：暴击因子接入；hit.damageType=1
  const critSt = { 5: 1.5, 60: 0.3 };
  const calls2 = [];
  const rt2 = bcgRt({
    randomValue: () => 0.1,
    bqg: () => 0.2,
    stat: (ch, id) => critSt[id] ?? 0,
    hitLevel: () => 70,
  }, calls2);
  const bo2 = { damage: 100, stacks: 1, nhy: 1, data: BCG_DOT_DATA, caster: BCG_CASTER };
  const hit2 = bcg({ canCrit: true, damageType: 1 }, bo2, BCG_TARGET, rt2);
  const factor = 1.0 + f32(f32(1.0 - Math.max(0.0, f32(0.3))) * f32(1.5));
  assert.equal(hit2.crit, true);
  assert.equal(hit2.damageType, 1);
  assert.equal(hit2.damage, roundHalfEven(100 * factor));
  assert.deepEqual(names(calls2), [
    'isCharacterValid', 'isCharacterValid', 'bqk', 'isCharacterValid',
    'randomValue', 'bqg', 'stat', 'stat', 'isCharacterValid', 'hitLevel', 'bqa',
  ]);
  assert.deepEqual(calls2[5], ['bqg', BCG_CASTER, BCG_TARGET, null]);
  assert.deepEqual(calls2[6], ['stat', BCG_CASTER, 5]);
  assert.deepEqual(calls2[7], ['stat', BCG_TARGET, 60]);

  // canCrit=true 但 p<=r：crit=false，factor=1
  const calls3 = [];
  const rt3 = bcgRt({ randomValue: () => 0.5, bqg: () => 0.2 }, calls3);
  const hit3 = bcg({ canCrit: true, damageType: 0 }, bo, BCG_TARGET, rt3);
  assert.equal(hit3.crit, false);
  assert.equal(hit3.damage, 100);
  assert.equal(names(calls3).includes('stat'), false);
});

test('bcg：可选 notifyDotObserver 在 bqa 之后收到摘要', () => {
  const calls = [];
  const bo = { damage: 100.6, stacks: 1, nhy: 1, data: BCG_DOT_DATA, caster: BCG_CASTER };
  const seen = [];
  const rt = bcgRt({ notifyDotObserver: (info) => { seen.push(info); } }, calls);
  const hit = bcg({ canCrit: false, damageType: 0 }, bo, BCG_TARGET, rt);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0], {
    target: BCG_TARGET, source: BCG_DOT_DATA, caster: BCG_CASTER,
    dmgInt: hit.damage, level: 70, damageType: 0,
  });
  assert.deepEqual(names(calls).slice(-2), ['bqa', 'notifyDotObserver']);
});

test('bcg：缺必需回调 → TypeError（bqa/bqk/hitLevel/isCharacterValid）', () => {
  const bo = { damage: 100, stacks: 1, nhy: 1, data: BCG_DOT_DATA, caster: BCG_CASTER };
  assert.throws(() => bcg(BCG_BEHAVIOR, bo, BCG_TARGET, R({})), /rt\.isCharacterValid/);
  assert.throws(() => bcg(BCG_BEHAVIOR, bo, BCG_TARGET, bcgRt({ bqa: null })), /rt\.bqa/);
  assert.throws(() => bcg(BCG_BEHAVIOR, bo, BCG_TARGET, bcgRt({ bqk: null })), /rt\.bqk/);
  assert.throws(() => bcg(BCG_BEHAVIOR, bo, BCG_TARGET, bcgRt({ hitLevel: null })), /rt\.hitLevel/);
  assert.throws(() => bcg(BCG_BEHAVIOR, bo, BCG_TARGET, bcgRt({ bqa: null, hitLevel: null, bqk: null })), /rt\.bqk/);
});
