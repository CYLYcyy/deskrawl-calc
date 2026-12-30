import { f32, roundHalfEven, truncTowardZero } from '../math.js';

/** DamageType.Physical = 0（荆棘反伤固定用物理）。 */
export const DAMAGE_TYPE_PHYSICAL = 0;

/**
 * DamageEffect.wl @0x4a57b0 —— 首发伤害 + 玩家荆棘反伤第二发。
 *
 * 这是 wl 函数体的 1:1 结构镜像：跨函数操作数通过 `rt`（runtime）回调取得，
 * 本模块只负责游戏里写死的控制流、算术顺序、float/double 落点与取整语义。
 * 依据：DeskrawlProbe `docs/research/FORWARD-DAMAGE.md` §15.1（首发）、§15.4（第二发）。
 *
 * @param {object} req
 * @param {object} req.effect  DamageEffect 静态配置
 * @param {number} req.effect.baseDamage         Eff.BaseDamage（float）
 * @param {{bah(level:number):number}} req.effect.attackScaling  Eff.AttackScaling.bah(level)，返回 float
 * @param {boolean} req.effect.canCrit           Eff.CanCrit
 * @param {boolean} req.effect.isDirect          Eff.IsDirect
 * @param {number} req.effect.damageType         Eff.DamageType（枚举整数）
 * @param {number} req.effect.sourceHitFraction  Eff.SourceHitFraction（float）
 * @param {boolean} req.effect.suppressTargetHitVFX  Eff.SuppressTargetHitVFX
 * @param {object} req.ctx     AbilityContext（函数内称 c）
 * @param {number} req.ctx.mst   c+0xA0（float）
 * @param {number} req.ctx.msq   c+0x8C（float）
 * @param {number} req.ctx.msr   c+0x90（long；参与 float 乘法前先隐式提升为 float）
 * @param {Array}  req.ctx.targets  c.msi：本次出手的原始目标列表（含无效项，函数内跳过）
 * @param {object|null} req.ctx.ability  c.msa：AbilityData
 * @param {object|null} req.ctx.parent   c+0x18：父链上下文，至少含 msv（+0xA8 float）
 * @param {object|null} req.caster  c.msg：施法者；无效时为 null
 * @param {object} rt  运行时依赖（见下方 WlRuntime；对拍时由 trace 记录值驱动）
 * @returns {{baseLong:number, hits:Array, thorns:Array}}
 *
 * rt 回调与游戏侧对应关系：
 *   isCharacterValid(c)            c 有效（[c+0x10]!=0）
 *   isTargetValid(t)               目标可作用（[t+0x10]!=0 且 [t+0x128]==0）
 *   vh(ctx)                        c.vh()：等级
 *   bov(caster, baseDamage, base)  caster.bov(...)：double
 *   vm(ctx, damageType)            c.vm(...)：double
 *   vn(ctx, baseLong, target, canCrit, isDirect) -> {value:double, crit:boolean}   c.vn(...)
 *   randomRange(lo, hi)            Unity Random.Range(float,float) → float
 *   isAbilityValid(a)              AbilityData 对象有效
 *   bpv(caster, target, ability, damageType) -> double   caster.bpv(...)
 *   bpy(caster, ability) -> double caster.bpy(...)
 *   gcr(caster, ctx, target) -> double   Player.gcr(caster, c, target)
 *   vf(ctx) -> float               c.vf()（v.i. @0x49f770）
 *   bqa(target, hit) -> boolean    target.bqa(...)；hit 字段见 buildHit
 *   msjAddIfNotPresent(ctx, target)  c.msj.AddIfNotPresent(target)
 *   vj(ctx) -> enemy|null          c.vj()
 *   fxd(target) -> number          Player.fxd(target)：trunc(baf(39, target.stat39))，整数
 *   bpu(target, type) -> double    Character.bpu(target, type)
 *   bafStat(target, statId) -> double  bj.baf(statId, target.stat(statId))
 *   bpr(target, enemy, ability) -> double  Character.bpr(...)，暴击率
 *   randomValue() -> number        Random.value（[0,1)）
 *   playerThornsCritEnabled(target) -> boolean   byte[target+0x5AC] != 0
 *   hitLevel(c) -> number          等级(+0x20).ljx()
 */
export function wl(req, rt) {
  const { effect: eff, ctx, caster } = req;
  const hits = [];
  const thorns = [];

  const casterValid = caster != null && rt.isCharacterValid(caster);
  const ability = ctx.ability ?? null;

  // 首发基数：仅 caster（c.msg）有效时计算。
  // base = c.mst + Eff.AttackScaling.bah(c.vh())（float 加法）
  // baseLong = trunc(caster.bov(Eff.BaseDamage, base) * c.vm(Eff.DamageType))
  let base = 0;
  let baseLong = 0;
  if (casterValid) {
    const level = rt.vh(ctx);
    base = f32(ctx.mst + f32(eff.attackScaling.bah(level)));
    baseLong = truncTowardZero(rt.bov(caster, eff.baseDamage, base) * rt.vm(ctx, eff.damageType));
  }

  for (const target of ctx.targets) {
    if (!rt.isTargetValid(target)) continue;

    let rounded;
    let crit;

    if (eff.sourceHitFraction <= 0) {
      // 普通路径：vn → 随机浮动 → bpv → bpy → gcr → msq → (IsDirect) parent.msv*c.vf() → Math.Round
      const vn = rt.vn(ctx, baseLong, target, eff.canCrit, eff.isDirect);
      let dmg = vn.value;
      crit = vn.crit;
      // Unity Random.Range(float, float)：两个边界本身按 float 传入。
      dmg *= rt.randomRange(f32(0.9), f32(1.1));
      if (casterValid && ability != null && rt.isAbilityValid(ability)) {
        dmg *= rt.bpv(caster, target, ability, eff.damageType);
        dmg *= rt.bpy(caster, ability);
      }
      if (eff.isDirect && casterValid && caster.isPlayer) {
        dmg *= rt.gcr(caster, ctx, target);
      }
      dmg *= ctx.msq;
      if (eff.isDirect) {
        // parent.msv * c.vf() 是两个 float 相乘，结果按 float 参与 double 乘法。
        dmg *= f32(ctx.parent.msv * rt.vf(ctx));
      }
      rounded = roundHalfEven(dmg);
    } else {
      // SourceHitFraction>0：不走 vn/Range/bpv/bpy/gcr/vf/msv，必不暴击。
      // 反汇编（spec-wl）：long→double 后三次 double 乘法再交 Math.Round：
      //   double d = (double)c.msr * (double)Eff.SourceHitFraction * (double)c.msq
      // 对应 JS：msr 为精确整数，float 字段值为其 float32 精确值，三次乘法均在 double。
      rounded = roundHalfEven(ctx.msr * eff.sourceHitFraction * ctx.msq);
      crit = false;
    }

    const hit = {
      target,
      damage: rounded,
      crit,
      damageType: eff.damageType,
      level: casterValid ? rt.hitLevel(caster) : 1,
      isDirect: eff.isDirect,
      caster: caster ?? null,
      ability,
      suppressTargetHitVFX: eff.suppressTargetHitVFX,
    };
    const success = rt.bqa(target, hit);
    hit.success = success;
    hits.push(hit);

    if (success && eff.isDirect) rt.msjAddIfNotPresent(ctx, target);

    // ---- 第二发：玩家荆棘反伤（§15.4）----
    if (success && eff.isDirect && target.isPlayer) {
      const enemy = rt.vj(ctx);
      if (enemy != null && rt.isTargetValid(enemy)) {
        const fxd = rt.fxd(target);
        if (fxd > 0) {
          const thornsBase = rt.bpu(target, 0) + rt.bafStat(target, 48);
          let dmg2 = fxd * thornsBase * rt.bpv(target, enemy, null, DAMAGE_TYPE_PHYSICAL);
          let crit2 = false;
          if (rt.playerThornsCritEnabled(target)) {
            crit2 = rt.bpr(target, enemy, null) > rt.randomValue();
          }
          if (crit2) dmg2 *= 1 + rt.bafStat(target, 5); // Character.boq：仅 stat5
          const rounded2 = roundHalfEven(dmg2);
          const hit2 = {
            target: enemy,
            damage: rounded2,
            crit: crit2,
            damageType: DAMAGE_TYPE_PHYSICAL,
            level: rt.hitLevel(target),
            isDirect: false,
            caster: null,
            ability: null,
            suppressTargetHitVFX: false,
            trigger: 'thorns_reflect',
          };
          hit2.success = rt.bqa(enemy, hit2);
          thorns.push(hit2);
        }
      }
    }
  }

  return { base, baseLong, hits, thorns };
}
