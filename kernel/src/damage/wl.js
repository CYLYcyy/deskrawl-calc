import { f32, roundHalfEven, truncTowardZero } from '../math.js';

/** DamageType.Physical = 0（荆棘反伤固定用物理）。 */
export const DAMAGE_TYPE_PHYSICAL = 0;

/**
 * DamageEffect.wl @0x4a57b0（旧 1.0.5 名）/ DamageEffect.xa @0x4a6c90（新构建）——
 * 首发伤害 + 玩家荆棘反伤第二发 + bqa 后同步调用点。
 *
 * 版本锚点：本文件注释里的 RVA/符号名出自 1.0.5（SHA A70FFE4A…）证据；新构建（SHA ac597e35…）
 * 逐函数重锚见 docs/recon/rebuild-wl.md（旧→新：wl→xa、wn→xc、bov→bpl、bpv→bqk、bpy→bqn、
 * bpz→bqo、bqa→bqp 等）。新旧 wl 指令数相同、仅 2 处字段偏移，闭式与门控语义 0 变化，
 * 本模块代码无需按版本改写；rt 回调键名沿用旧名（探针 trace 事件名不随函数改名）。
 *
 * 这是 wl 函数体的 1:1 结构镜像：跨函数操作数通过 `rt`（runtime）回调取得，
 * 本模块只负责游戏里写死的控制流、算术顺序、float/double 落点与取整语义。
 * 依据：docs/specs/damage-effect-wl.md（按 `wl.asm` 指令顺序；FORWARD-DAMAGE §15.1 首发、
 * §15.4 第二发；冲突处按规格 §7 的校正）。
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
 * @param {number} [req.effect.moveStutter]     Eff.MoveStutter（float，>0 时调 target.bqf）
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
 *
 * 可选钩子（规格 §2.6 的 bqa 后同步调用点；对拍时归档无对应记录，不提供即为 no-op）：
 *   targetRemovedFlag(target) -> boolean         bqa 后 byte[target+0x128] != 0（死亡/移除标记）
 *   isEnemy(target) -> boolean                   target is Enemy
 *   deathCallback(ctx, target)                   死亡/移除事件派发（[singleton+0xB8]+0x168）
 *   va(ctx, target, isDirect, damage)            c.va：命中后事件派发；crit && success && caster 有效
 *   bqf(target, moveStutter)                     MoveStutter > 0 时的目标僵直
 *   wp(ctx, target)                              AbilityEffect.wp：命中 VFX
 *   gdu(player)                                  Player.gdu：施放者收尾
 *   ged(player, enemy, ability)                  Player.ged：击杀触发
 *   ve(ctx, enemy)                               c.ve：概率处决（内部可调 Enemy.cwf）
 */
export function wl(req, rt) {
  const { effect: eff, ctx, caster } = req;
  const hits = [];
  const thorns = [];

  const casterValid = caster != null && rt.isCharacterValid(caster);
  const ability = ctx.ability ?? null;
  const abilityValid = ability != null && rt.isAbilityValid(ability);

  // 首发基数前置：c.vh() 与 AttackScaling.bah(level) 在施法者有效性检查之前调用
  // （0x4a58dd / 0x4a58eb），即使 c.msg 无效也会发生，但结果不参与后续。
  const scalingLevel = rt.vh(ctx);
  const scaled = f32(eff.attackScaling.bah(scalingLevel));
  // caster 无效时 baseLong 保持 E.BaseDamage 初值（0x4a58c3），不调用 bov/vm。
  let base = 0;
  let baseLong = eff.baseDamage;
  if (casterValid) {
    // base = c.mst + scaled（addss，f32）；baseLong = trunc(caster.bov(...) * c.vm(...))
    base = f32(ctx.mst + scaled);
    baseLong = truncTowardZero(rt.bov(caster, eff.baseDamage, base) * rt.vm(ctx, eff.damageType));
  }

  for (const target of ctx.targets) {
    if (!rt.isTargetValid(target)) continue;

    let rounded;
    let crit;

    if (eff.sourceHitFraction <= 0) {
      // 常规分支（0x4a5bd2–0x4a5e54）：
      // vn → *double(Random.Range(0.9f,1.1f)) → bpv → bpy → gcr → msq → (IsDirect) msqv*vf → Math.Round
      const vn = rt.vn(ctx, baseLong, target, eff.canCrit, eff.isDirect);
      let dmg = vn.value;
      crit = vn.crit;
      // Unity Random.Range(float, float)：两个边界本身按 float 传入。
      dmg *= rt.randomRange(f32(0.9), f32(1.1));
      // bpv 门控：caster 有效 && c.msa 有效（0x4a5c97–0x4a5cc0）。
      if (casterValid && abilityValid) {
        dmg *= rt.bpv(caster, target, ability, eff.damageType);
      }
      // bpy 门控：仅 c.msa 有效（0x4a5d6b–0x4a5d96）；c.msg 为 null 时在调用前 NRE（0x4a66be）。
      if (abilityValid) {
        if (caster == null) {
          throw new TypeError('wl: caster.bpy() called with c.msg == null（NullReferenceException 0x4a66be）');
        }
        dmg *= rt.bpy(caster, ability);
      }
      // gcr 门控：E.IsDirect && c.msg != null && c.msg is Player（只做类型检查，不检查 [+0x10]，0x4a5dc4–0x4a5e02）。
      if (eff.isDirect && caster != null && caster.isPlayer === true) {
        dmg *= rt.gcr(caster, ctx, target);
      }
      dmg *= ctx.msq;
      if (eff.isDirect) {
        // parent = ctx.msb.Cast（+0x18）；为 null 直接 NRE（0x4a66c9）。
        // parent.msv * c.vf() 是两个 float 相乘（mulss），结果按 float 参与 double 乘法。
        const parent = ctx.parent;
        if (parent == null) {
          throw new TypeError('wl: parent (ctx.msb.Cast) == null（NullReferenceException 0x4a66c9）');
        }
        dmg *= f32(parent.msv * rt.vf(ctx));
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

    // ---- bqa 之后（规格 §2.6，严格顺序）----
    // 1) msj 去重标记：仅 success && IsDirect（0x4a5fab–0x4a5fe3）。
    if (success && eff.isDirect) rt.msjAddIfNotPresent(ctx, target);

    // 2) 死亡/移除回调：入口跳过 [+0x128]!=0，只有 bqa 同步改写该字节才可达（0x4a5fe8–0x4a61b1）。
    if (rt.targetRemovedFlag?.(target) === true && rt.isEnemy?.(target) === true &&
        abilityValid && casterValid && caster.isPlayer === true) {
      rt.deathCallback?.(ctx, target);
    }

    // c.vi()：c.msg is Player 且有效。
    const player = casterValid && caster.isPlayer === true ? caster : null;

    // 3) c.va：crit && success && caster 有效（不要求 IsDirect）；参数带 IsDirect 与 bqa 同一个 long；
    //    返回 void，不改 wl 数值（0x4a61b7–0x4a6274）。
    if (crit && success && casterValid) rt.va?.(ctx, target, eff.isDirect, rounded);

    // 4) 第二发：玩家荆棘反伤（§2.7，0x4a6279–0x4a64e5）。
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

    // 5) 收尾副作用（0x4a64ea 起；不依赖 success / IsDirect）。
    if (eff.moveStutter > 0) rt.bqf?.(target, eff.moveStutter);
    rt.wp?.(ctx, target);
    if (player != null) rt.gdu?.(player);

    // 6) 击杀/处决触发（0x4a65ce–0x4a666f）：success && IsDirect && c.vi() 有效 && target is Enemy。
    if (success && eff.isDirect && player != null && rt.isEnemy?.(target) === true) {
      rt.ged?.(player, target, ability);
      rt.ve?.(ctx, target);
    }
  }

  return { base, baseLong, hits, thorns };
}
