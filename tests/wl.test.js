import test from 'node:test';
import assert from 'node:assert/strict';

import { wl } from '../kernel/src/damage/wl.js';
import { f32 } from '../kernel/src/math.js';

function makeRt(overrides = {}) {
  const calls = [];
  const rt = {
    calls,
    isCharacterValid: (c) => c != null,
    isTargetValid: (t) => t != null && t.id !== 'dead',
    vh: () => 50,
    bov: (c, baseDamage, base) => base + baseDamage,
    vm: () => 2,
    vn: (ctx, baseLong, target, canCrit, isDirect) => {
      calls.push(['vn', target.id, baseLong, canCrit, isDirect]);
      return { value: baseLong * 10, crit: true };
    },
    randomRange: () => 1,
    isAbilityValid: (a) => a != null,
    bpv: (c, target, ability, type) => {
      calls.push(['bpv', c.id, target.id, ability?.id ?? null, type]);
      return ability == null ? 4 : 2;
    },
    bpy: () => 3,
    gcr: () => 1.5,
    vf: () => 1,
    bqa: (target, hit) => {
      calls.push(['bqa', target.id, hit.damage, hit.crit, hit.isDirect, hit.trigger ?? null]);
      return true;
    },
    msjAddIfNotPresent: (ctx, target) => calls.push(['msj', target.id]),
    vj: () => ({ id: 'enemy' }),
    fxd: () => 5,
    bpu: () => 2,
    bafStat: (target, statId) => (statId === 48 ? 3 : 0.5),
    bpr: () => 0.5,
    randomValue: () => 0.25,
    playerThornsCritEnabled: () => true,
    hitLevel: () => 70,
    ...overrides,
  };
  return rt;
}

function makeReq(overrides = {}) {
  const target = { id: 't1', isPlayer: true };
  const req = {
    effect: {
      baseDamage: 100,
      attackScaling: { bah: (level) => level * 2 },
      canCrit: true,
      isDirect: true,
      damageType: 3,
      sourceHitFraction: 0,
      suppressTargetHitVFX: false,
    },
    ctx: {
      mst: 10,
      msq: 1,
      msr: 0,
      msv: 1,
      targets: [null, target, { id: 'dead', isPlayer: false }],
      ability: { id: 'ab' },
      parent: { msv: 1 },
    },
    caster: { id: 'p1', isPlayer: true },
  };
  return { req, target, ...overrides };
}

test('wl：首发普通路径按 vn→Range→bpv→bpy→gcr→msq→(msv*vf)→Round 组合', () => {
  const { req, target } = makeReq();
  const rt = makeRt();
  const out = wl(req, rt);

  // base = f32(10 + 100) = 110；bov = 110 + 100 = 210；baseLong = trunc(210*2)=420
  assert.equal(out.base, 110);
  assert.equal(out.baseLong, 420);
  assert.equal(out.hits.length, 1); // null 与 dead 被跳过
  // dmg = 420*10 * 1 * 2 * 3 * 1.5 * 1 * 1 = 37800
  assert.equal(out.hits[0].damage, 37800);
  assert.equal(out.hits[0].crit, true);
  assert.equal(out.hits[0].success, true);
  // 调用顺序：首发 vn → bpv(ability) → bqa → msj；随后荆棘 bpv(ability=null, Physical) → bqa
  assert.deepEqual(rt.calls, [
    ['vn', 't1', 420, true, true],
    ['bpv', 'p1', 't1', 'ab', 3],
    ['bqa', 't1', 37800, true, true, null],
    ['msj', 't1'],
    ['bpv', 't1', 'enemy', null, 0],
    ['bqa', 'enemy', 150, true, false, 'thorns_reflect'],
  ]);

  // 第二发：fxd=5，thornsBase=bpu(2)+baf48(3)=5，Player.bpv=4
  // dmg2 = 5*5*4 = 100；crit2（0.5>0.25）=true → *=1+0.5 → 150
  assert.equal(out.thorns.length, 1);
  assert.equal(out.thorns[0].target.id, 'enemy');
  assert.equal(out.thorns[0].damage, 150);
  assert.equal(out.thorns[0].crit, true);
  assert.equal(out.thorns[0].isDirect, false);
  assert.equal(out.thorns[0].caster, null);
  assert.equal(out.thorns[0].trigger, 'thorns_reflect');
  assert.equal(out.thorns[0].level, 70);
  assert.equal(out.thorns[0].success, true);
});

test('wl：SourceHitFraction>0 时不走 vn/Range/bpv/bpy/gcr/vf/msv，必不暴击', () => {
  const { req } = makeReq();
  req.effect.sourceHitFraction = 0.25;
  req.ctx.msr = 10;
  req.ctx.msq = 1;
  req.ctx.mst = 0;
  const rt = makeRt();
  const out = wl(req, rt);

  // 首发：msr*f*msq = 2.5 → Math.Round(2.5)=2（五成双）
  assert.equal(out.hits[0].damage, 2);
  assert.equal(out.hits[0].crit, false);
  // 只有首发 bqa（第二发依赖首发 success 且 isDirect + target 是 Player）
  // 第二发 dmg2 与首发无关：fxd*thornsBase*bpv = 5*5*4=100 → crit → 150
  assert.equal(out.thorns[0].damage, 150);
  const vnCalls = rt.calls.filter((c) => c[0] === 'vn');
  assert.equal(vnCalls.length, 0);
});

test('wl：SourceHitFraction>0 分支按 double 连乘（反汇编 cvtsi2sd/mulsd），不是 float 连乘', () => {
  // 判别向量：msr=5, fraction=f32(0.3), msq=f32(5/3)
  //   double 连乘 = 2.5000000397364275 → Math.Round = 3
  //   若误做成 float 连乘 = 2.5f → Math.Round(2.5) = 2（五成双）
  // 取 caster=null 隔离首发：baseLong=0，命中值只来自该分支。
  const { req } = makeReq();
  req.caster = null;
  req.effect.sourceHitFraction = f32(0.3);
  req.ctx.msr = 5;
  req.ctx.msq = f32(5 / 3);
  const out = wl(req, makeRt());
  assert.equal(out.hits[0].damage, 3);
  assert.equal(out.hits[0].crit, false);
});

test('wl：IsDirect=false 时不乘 msv/vf、不触发荆棘；bqa 失败不 msj 不加目标', () => {
  const { req, target } = makeReq();
  req.effect.isDirect = false;
  const rt = makeRt();
  const out = wl(req, rt);
  // 420*10 * 1 * 2 * 3 * 1 = 25200（IsDirect=false：无 gcr、无 msv/vf）
  assert.equal(out.hits[0].damage, 25200);
  assert.equal(out.thorns.length, 0);

  const rt2 = makeRt({ bqa: () => false });
  const out2 = wl(req, rt2);
  assert.equal(out2.hits[0].success, false);
  assert.equal(rt2.calls.filter((c) => c[0] === 'msj').length, 0);
});

test('wl：非 Player 目标不触发荆棘；无 caster 时不计算 bov/vm', () => {
  const { req, target } = makeReq();
  target.isPlayer = false;
  const rt = makeRt();
  const out = wl(req, rt);
  assert.equal(out.thorns.length, 0);
  assert.equal(out.hits.length, 1);

  const r2 = makeReq();
  r2.req.caster = null;
  const rt2 = makeRt();
  const out2 = wl(r2.req, rt2);
  assert.equal(out2.baseLong, 0);
  assert.equal(rt2.calls.filter((c) => c[0] === 'vn' && c[2] === 0).length, 1);
});
