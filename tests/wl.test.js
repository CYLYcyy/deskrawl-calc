import test from 'node:test';
import assert from 'node:assert/strict';

import { wl } from '../kernel/src/damage/wl.js';
import { f32 } from '../kernel/src/math.js';

// 注释里的符号名按新构建（docs/recon/rebuild-wl.md）书写，旧 1.0.5 名仅在括号内对照。
// rt 回调键名与 calls 里记录的标签沿用旧名（旧名→新构建符号：vh→vw、bov→bpl、vm→wb、vn→wc、
// bpv→bqk、bpy→bqn、gcr→ggv、vf→vu、bqa→bqp、vj→vy、fxd→gbd、bpu→bqj、bafStat→bau、
// bpr→bqg、va→vp、bqf→bqu、wp→xe、gdu→ghy、ged→gih、ve→vt；trace 事件名是线上协议名，不改）。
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
      // 引用键名沿用 `bah`（游戏侧 AttackScaling.baw @0x4b98d0，旧 bah @0x4b83f0）。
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

test('wl：首发普通路径按 c.wc→Range→Player.bqk→Character.bqn→Player.ggv→msq→(msv*c.vu)→Round 组合（旧名 vn/bpv/bpy/gcr/vf）', () => {
  const { req, target } = makeReq();
  const rt = makeRt();
  const out = wl(req, rt);

  // base = f32(10 + 100) = 110；Player.bpl（旧 bov）= 110 + 100 = 210；c.wb（旧 vm）=2；baseLong = trunc(210*2)=420
  assert.equal(out.base, 110);
  assert.equal(out.baseLong, 420);
  assert.equal(out.hits.length, 1); // null 与 dead 被跳过
  // dmg = 420*10 * 1 * 2 * 3 * 1.5 * 1 * 1 = 37800
  assert.equal(out.hits[0].damage, 37800);
  assert.equal(out.hits[0].crit, true);
  assert.equal(out.hits[0].success, true);
  // 调用顺序（rt 键名/标签沿用旧名）：首发 vn(c.wc) → bpv(Player.bqk, ability) → bqa(bqp) → msj；
  // 随后荆棘 bpv(Player.bqk, ability=null, Physical) → bqa(bqp)
  assert.deepEqual(rt.calls, [
    ['vn', 't1', 420, true, true],
    ['bpv', 'p1', 't1', 'ab', 3],
    ['bqa', 't1', 37800, true, true, null],
    ['msj', 't1'],
    ['bpv', 't1', 'enemy', null, 0],
    ['bqa', 'enemy', 150, true, false, 'thorns_reflect'],
  ]);

  // 第二发：Player.gbd（旧 fxd）=5，thornsBase=Character.bqj（旧 bpu）(2)+bj.bau（旧 baf）48(3)=5，Player.bqk（旧 bpv）=4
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

test('wl：SourceHitFraction>0 时不走 c.wc/Range/Player.bqk/Character.bqn/Player.ggv/c.vu/msv（旧名 vn/bpv/bpy/gcr/vf），必不暴击', () => {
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
  // 只有首发 bqp（旧 bqa）（第二发依赖首发 success 且 isDirect + target 是 Player）
  // 第二发 dmg2 与首发无关：gbd*thornsBase*bqk = 5*5*4=100 → crit → 150（旧名 fxd/bpv）
  assert.equal(out.thorns[0].damage, 150);
  const wcCalls = rt.calls.filter((c) => c[0] === 'vn'); // 标签 'vn' 为 rt 键名（对应 c.wc）
  assert.equal(wcCalls.length, 0);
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

test('wl：IsDirect=false 时不乘 msv/c.vu（旧 vf）、不触发荆棘；bqp（旧 bqa）失败不 msj 不加目标', () => {
  const { req, target } = makeReq();
  req.effect.isDirect = false;
  const rt = makeRt();
  const out = wl(req, rt);
  // 420*10 * 1 * 2 * 3 * 1 = 25200（IsDirect=false：无 Player.ggv（旧 gcr）、无 msv/c.vu（旧 vf））
  assert.equal(out.hits[0].damage, 25200);
  assert.equal(out.thorns.length, 0);

  const rt2 = makeRt({ bqa: () => false });
  const out2 = wl(req, rt2);
  assert.equal(out2.hits[0].success, false);
  assert.equal(rt2.calls.filter((c) => c[0] === 'msj').length, 0);
});

test('wl：非 Player 目标不触发荆棘', () => {
  const { req, target } = makeReq();
  target.isPlayer = false;
  const rt = makeRt();
  const out = wl(req, rt);
  assert.equal(out.thorns.length, 0);
  assert.equal(out.hits.length, 1);
});

test('wl：无 caster 时仍前置 c.vw/c.baw（旧 vh/bah），不计算 Player.bpl/c.wb（旧 bov/vm），baseLong 取 E.BaseDamage；Character.bqn（旧 bpy）前 NRE', () => {
  const r2 = makeReq();
  r2.req.caster = null;
  r2.req.ctx.ability = null; // c.msa 无效 → 不走 Character.bqn（旧 bpy），避免 c.msg==null 的 NRE
  const order = [];
  r2.req.effect.attackScaling = { bah: (level) => { order.push('bah'); return level * 2; } }; // 键名沿用 bah（新名 baw）
  const rt2 = makeRt({
    vh: () => { order.push('vh'); return 50; },
    bov: () => { order.push('bov'); return 0; },
    vm: () => { order.push('vm'); return 1; },
  });
  const out2 = wl(r2.req, rt2);
  assert.deepEqual(order, ['vh', 'bah']);
  assert.equal(out2.baseLong, 100); // E.BaseDamage 初值
  const wcCall = rt2.calls.find((c) => c[0] === 'vn'); // 标签 'vn' 为 rt 键名（对应 c.wc）
  assert.equal(wcCall[2], 100);
  // 首发 Player.bqk（旧 bpv）被跳过（仅荆棘第二发的记录存在）
  assert.equal(rt2.calls.filter((c) => c[0] === 'bpv' && c[1] === 'p1').length, 0);
  // damage = 100*10 * 1 * (无 bqk/bqn/ggv) * msq(1) * (msv*vu)=1 → 1000；荆棘仍走 150（旧名 bpv/bpy/gcr/vf）
  assert.equal(out2.hits[0].damage, 1000);
  assert.equal(out2.thorns[0].damage, 150);

  // caster=null 且 c.msa 有效 → 调用 caster.bqn（旧 bpy）前 NRE（0x4a7b9e；旧 0x4a66be）
  const { req: req2 } = makeReq();
  req2.caster = null;
  assert.throws(() => wl(req2, makeRt()), /NullReferenceException 0x4a7b9e/);
});

test('wl：bqp（旧 bqa）后同步副作用严格按 msj → 死亡回调 → c.vp（旧 va）→ bqu/xe/ghy（旧 bqf/wp/gdu）→ gih/vt（旧 ged/ve）顺序', () => {
  const { req, target } = makeReq();
  target.isPlayer = false;
  req.effect.moveStutter = 2;
  const rt = makeRt({
    isEnemy: (t) => t.id === 't1',
    targetRemovedFlag: () => true,
    deathCallback: (ctx, t) => rt.calls.push(['death', t.id]),
    va: (ctx, t, isDirect, dmg) => rt.calls.push(['va', t.id, isDirect, dmg]),
    bqf: (t, v) => rt.calls.push(['bqf', t.id, v]),
    wp: (ctx, t) => rt.calls.push(['wp', t.id]),
    gdu: (p) => rt.calls.push(['gdu', p.id]),
    ged: (p, e, ab) => rt.calls.push(['ged', p.id, e.id, ab?.id ?? null]),
    ve: (ctx, e) => rt.calls.push(['ve', e.id]),
  });
  const out = wl(req, rt);
  assert.equal(out.hits[0].damage, 37800);
  const names = ['msj', 'death', 'va', 'bqf', 'wp', 'gdu', 'ged', 've'];
  assert.deepEqual(rt.calls.filter((c) => names.includes(c[0])), [
    ['msj', 't1'],
    ['death', 't1'],
    ['va', 't1', true, 37800],
    ['bqf', 't1', 2],
    ['wp', 't1'],
    ['gdu', 'p1'],
    ['ged', 'p1', 't1', 'ab'],
    ['ve', 't1'],
  ]);
});

test('wl：c.vp（旧 va）需 crit&&success；Player.gih/c.vt（旧 ged/ve）仅在直击成功且目标为 Enemy；收尾副作用不依赖 success', () => {
  // bqp（旧 bqa）失败：msj/va/ged/ve 都不调，但 bqf/wp/gdu 照常（括号内均为 rt 键名）
  const { req, target } = makeReq();
  target.isPlayer = false;
  req.effect.moveStutter = 1;
  const calls = [];
  const rt = makeRt({
    bqa: () => false,
    isEnemy: () => true,
    va: () => calls.push('va'),
    bqf: () => calls.push('bqf'),
    wp: () => calls.push('wp'),
    gdu: () => calls.push('gdu'),
    ged: () => calls.push('ged'),
    ve: () => calls.push('ve'),
  });
  wl(req, rt);
  assert.deepEqual(calls, ['bqf', 'wp', 'gdu']);

  // 非暴击成功：不调 c.vp（旧 va）（但成功直击仍触发 Player.gih/c.vt（旧 ged/ve））
  const calls2 = [];
  const rt2 = makeRt({
    vn: (ctx, baseLong) => ({ value: baseLong * 10, crit: false }),
    isEnemy: () => true,
    va: () => calls2.push('va'),
    wp: () => calls2.push('wp'),
    gdu: () => calls2.push('gdu'),
    ged: () => calls2.push('ged'),
    ve: () => calls2.push('ve'),
  });
  wl(makeReq().req, rt2);
  assert.deepEqual(calls2, ['wp', 'gdu', 'ged', 've']);
});
