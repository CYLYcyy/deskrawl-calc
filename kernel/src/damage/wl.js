import { f32, roundHalfEven, truncTowardZero } from '../math.js';

/** DamageType.Physical = 0（荆棘反伤固定用物理）。 */
export const DAMAGE_TYPE_PHYSICAL = 0;

/**
 * DamageEffect.xa @0x4a6c90（旧 1.0.5：DamageEffect.wl @0x4a57b0）——
 * 首发伤害 + 玩家荆棘反伤第二发 + bqp（旧 bqa）后同步调用点。
 *
 * 版本锚点：本文件按新构建（SHA ac597e35…）的符号名/RVA 书写，旧 1.0.5（SHA A70FFE4A…）名
 * 仅在括号内作历史对照；逐函数旧→新映射见 docs/recon/rebuild-wl.md（旧→新：wl→xa、wn→xc、
 * bov→bpl、bpv→bqk、bpy→bqn、bpz→bqo、bqa→bqp 等）。新旧 wl 指令数相同（856），仅 2 处数据偏移
 * （+0x168→+0x170、Player.prp +0x5ac→Player.qae +0x5bc），闭式与门控语义 0 变化，
 * 本模块代码无需按版本改写。导出名 `wl`、`req`/`rt` 的键名沿用旧名（rt 键名与探针 trace 事件名
 * 不随函数改名；按 rebuild-wl §4.5，trace 事件名是线上协议名）。
 *
 * 这是 xa 函数体的 1:1 结构镜像：跨函数操作数通过 `rt`（runtime）回调取得，
 * 本模块只负责游戏里写死的控制流、算术顺序、float/double 落点与取整语义。
 * 依据：docs/specs/damage-effect-wl.md（已按新构建重锚；按 `0x4a6c90_DamageEffect_xa.asm` 指令顺序；
 * FORWARD-DAMAGE §15.1 首发、§15.4 第二发；冲突处按规格 §7 的校正）。
 *
 * @param {object} req
 * @param {object} req.effect  DamageEffect 静态配置
 * @param {number} req.effect.baseDamage         Eff.BaseDamage（long，+0x30）
 * @param {{bah(level:number):number}} req.effect.attackScaling  Eff.AttackScaling.baw(level) @0x4b98d0（旧 bah @0x4b83f0），返回 float；引用键名沿用 `bah`（对拍/工具兼容）
 * @param {boolean} req.effect.canCrit           Eff.CanCrit（+0x60）
 * @param {boolean} req.effect.isDirect          Eff.IsDirect（+0x61）
 * @param {number} req.effect.damageType         Eff.DamageType（+0x64，枚举整数）
 * @param {number} req.effect.sourceHitFraction  Eff.SourceHitFraction（+0x6C，float）
 * @param {boolean} req.effect.suppressTargetHitVFX  Eff.SuppressTargetHitVFX（+0x62）
 * @param {number} [req.effect.moveStutter]     Eff.MoveStutter（+0x68，float；>0 时调 target.bqu @0x6a2eb0（旧 Character.bqf @0x699130），rt 键名沿用 bqf）
 * @param {object} req.ctx     AbilityContext（函数内称 c）
 * @param {number} req.ctx.mst   c+0xA0（float）
 * @param {number} req.ctx.msq   c+0x8C（float）
 * @param {number} req.ctx.msr   c+0x90（long；source 分支转 double 参与乘法，常规分支不读）
 * @param {Array}  req.ctx.targets  c.msi（+0x68）：本次出手的原始目标列表（含无效项，函数内跳过）
 * @param {object|null} req.ctx.ability  c.msa（+0x10）：AbilityData
 * @param {object|null} req.ctx.parent   c+0x18：父链上下文（c.msb.Cast），至少含 msv（+0xA8 float）
 * @param {object|null} req.caster  c.msg（+0x58）：施法者；无效时为 null
 * @param {object} rt  运行时依赖（见下方回调清单；对拍时由 trace 记录值驱动）
 * @returns {{baseLong:number, hits:Array, thorns:Array}}
 *
 * rt 回调与游戏侧对应（rt 键名保留旧名；→ 后为新构建符号 @RVA，括号内为旧 1.0.5 对照）：
 *   isCharacterValid(c)            c 有效（[c+0x10]!=0）
 *   isTargetValid(t)               目标可作用（[t+0x10]!=0 且 [t+0x128]==0）
 *   vh(ctx)                        c.vw() @0x4a0d30（旧 c.vh @0x49f850）：等级
 *   bov(caster, baseDamage, base)  caster.bpl(...) @0x5778a0（旧 Player.bov @0x56bfd0）：double
 *   vm(ctx, damageType)            c.wb(...) @0x4a1430（旧 c.vm @0x49ff50）：double
 *   vn(ctx, baseLong, target, canCrit, isDirect) -> {value:double, crit:boolean}   c.wc(...) @0x4a1600（旧 c.vn @0x4a0120）
 *   randomRange(lo, hi)            Unity Random.Range(float,float) @0x2a3cbc0（旧 @0x2a1a180）→ float
 *   isAbilityValid(a)              AbilityData 对象有效
 *   bpv(caster, target, ability, damageType) -> double   caster.bqk(...) @0x572840（旧 Player.bpv @0x566fe0；Player 覆写）
 *   bpy(caster, ability) -> double caster.bqn(...) @0x6a2390（旧 Character.bpy @0x698610）
 *   gcr(caster, ctx, target) -> double   Player.ggv(caster, c, target) @0x5722a0（旧 Player.gcr @0x566a40）
 *   vf(ctx) -> float               c.vu() @0x4a0c50（旧 c.vf @0x49f770）
 *   bqa(target, hit) -> boolean    target.bqp(...)（转发器 @0xeb50，旧 @0xea80）；hit 字段见下方 hit 构造
 *   msjAddIfNotPresent(ctx, target)  c.msj(+0x70).AddIfNotPresent(target) @0x1728bc0（HashSet.AddIfNotPresent）
 *   vj(ctx) -> enemy|null          c.vy() @0x4a1030（旧 c.vj @0x49fb50）
 *   fxd(target) -> number          Player.gbd(target) @0x5629c0（旧 Player.fxd @0x557260）：trunc(bau(39, target.stat39))，整数
 *   bpu(target, type) -> double    Character.bqj(target, type) @0x6a1d20（旧 Character.bpu @0x697fa0）
 *   bafStat(target, statId) -> double  bj.bau(statId, target.stat(statId)) @0x4b9770（旧 bj.baf @0x4b8290）
 *   bpr(target, enemy, ability) -> double  Character.bqg(...) @0x6a1b40（旧 Character.bpr @0x697dc0），暴击率
 *   randomValue() -> number        Unity Random.value @0x2a3cc90（旧 @0x2a1a250）（[0,1)）
 *   playerThornsCritEnabled(target) -> boolean   byte[target+0x5BC] != 0（Player.qae，旧 Player.prp +0x5AC）
 *   hitLevel(c) -> number          等级：caster+0x20 ObscuredInt.lqj() @0x4618e0（旧 ljx @0x4608e0）
 *
 * 可选钩子（规格 §2.6 的 bqp（旧 bqa）后同步调用点；对拍时归档无对应记录，不提供即为 no-op）：
 *   targetRemovedFlag(target) -> boolean         bqp 后 byte[target+0x128] != 0（死亡/移除标记）
 *   isEnemy(target) -> boolean                   target is Enemy
 *   deathCallback(ctx, target)                   死亡/移除事件派发（[global+0xB8] → [obj+0x170]；旧 +0x168）
 *   va(ctx, target, isDirect, damage)            c.vp @0x4a0640（旧 c.va @0x49f160）：命中后事件派发；crit && success && caster 有效
 *   bqf(target, moveStutter)                     Character.bqu @0x6a2eb0（旧 Character.bqf @0x699130）：MoveStutter > 0 时的目标僵直
 *   wp(ctx, target)                              AbilityEffect.xe @0x4a3e20（旧 wp @0x4a2940）：命中 VFX
 *   gdu(player)                                  Player.ghy @0x578830（旧 Player.gdu @0x56cf60）：施放者收尾
 *   ged(player, enemy, ability)                  Player.gih @0x578930（旧 Player.ged @0x56d060）：击杀触发
 *   ve(ctx, enemy)                               c.vt @0x4a0b00（旧 c.ve @0x49f620）：概率处决（内部可调 Enemy.cxa @0x7f6450，旧 cwf @0x7dea50）
 */
export function wl(req, rt) {
  const { effect: eff, ctx, caster } = req;
  const hits = [];
  const thorns = [];

  const casterValid = caster != null && rt.isCharacterValid(caster);
  const ability = ctx.ability ?? null;
  const abilityValid = ability != null && rt.isAbilityValid(ability);

  // 首发基数前置：c.vw()（旧 c.vh）与 AttackScaling.baw(level)（旧 bah）在施法者有效性检查之前调用
  // （0x4a6dbd / 0x4a6dcb；旧 0x4a58dd / 0x4a58eb），即使 c.msg 无效也会发生，但结果不参与后续。
  const scalingLevel = rt.vh(ctx);
  // req.effect.attackScaling.bah 为兼容对拍/工具而保留的旧键名，游戏侧新名为 AttackScaling.baw @0x4b98d0。
  const scaled = f32(eff.attackScaling.bah(scalingLevel));
  // caster 无效时 baseLong 保持 E.BaseDamage 初值（0x4a6da3；旧 0x4a58c3），不调用 Player.bpl/c.wb。
  let base = 0;
  let baseLong = eff.baseDamage;
  if (casterValid) {
    // base = c.mst + scaled（addss @0x4a6e95，f32）；baseLong = trunc(caster.bpl(...) * c.wb(...))
    // （Player.bpl @0x5778a0 旧 Player.bov；c.wb @0x4a1430 旧 c.vm）
    base = f32(ctx.mst + scaled);
    baseLong = truncTowardZero(rt.bov(caster, eff.baseDamage, base) * rt.vm(ctx, eff.damageType));
  }

  for (const target of ctx.targets) {
    if (!rt.isTargetValid(target)) continue;

    let rounded;
    let crit;

    if (eff.sourceHitFraction <= 0) {
      // 常规分支（0x4a70b2–0x4a7334；旧 0x4a5bd2–0x4a5e54）：
      // c.wc → *double(Random.Range(0.9f,1.1f)) → Player.bqk → Character.bqn → Player.ggv → msq
      // → (IsDirect) parent.msv*c.vu → Math.Round
      // （旧名：vn → Range → bpv → bpy → gcr → msq → msv*vf → Round）
      const wcOut = rt.vn(ctx, baseLong, target, eff.canCrit, eff.isDirect);
      let dmg = wcOut.value;
      crit = wcOut.crit;
      // Unity Random.Range(float, float)：两个边界本身按 float 传入（@0x2a3cbc0，旧 @0x2a1a180）。
      dmg *= rt.randomRange(f32(0.9), f32(1.1));
      // Player.bqk 门控（旧 bpv）：caster 有效 && c.msa 有效（0x4a7177–0x4a71a0；旧 0x4a5c97–0x4a5cc0）。
      if (casterValid && abilityValid) {
        dmg *= rt.bpv(caster, target, ability, eff.damageType);
      }
      // Character.bqn 门控（旧 bpy）：仅 c.msa 有效（0x4a724b–0x4a7276；旧 0x4a5d6b–0x4a5d96）；
      // c.msg 为 null 时在调用前 NRE（0x4a7b9e；旧 0x4a66be）。
      if (abilityValid) {
        if (caster == null) {
          throw new TypeError('wl: caster.bqn() called with c.msg == null（NullReferenceException 0x4a7b9e）');
        }
        dmg *= rt.bpy(caster, ability);
      }
      // Player.ggv 门控（旧 gcr）：E.IsDirect && c.msg != null && c.msg is Player
      // （只做类型检查，不检查 [+0x10]，0x4a72a4–0x4a72e2；旧 0x4a5dc4–0x4a5e02）。
      if (eff.isDirect && caster != null && caster.isPlayer === true) {
        dmg *= rt.gcr(caster, ctx, target);
      }
      dmg *= ctx.msq;
      if (eff.isDirect) {
        // parent = ctx.msb.Cast（+0x18）；为 null 直接 NRE（0x4a7ba9；旧 0x4a66c9）。
        // parent.msv * c.vu()（旧 c.vf）是两个 float 相乘（mulss @0x4a731f–0x4a7327），结果按 float 参与 double 乘法。
        const parent = ctx.parent;
        if (parent == null) {
          throw new TypeError('wl: parent (ctx.msb.Cast) == null（NullReferenceException 0x4a7ba9）');
        }
        dmg *= f32(parent.msv * rt.vf(ctx));
      }
      // Math.Round(double) @0xecb0（旧 @0xebe0；banker's rounding @0x4a7376）。
      rounded = roundHalfEven(dmg);
    } else {
      // SourceHitFraction>0 分支（0x4a7336–0x4a735e）：不走 c.wc/Range/Player.bqk/Character.bqn/
      // Player.ggv/c.vu/msv（旧名 vn/Range/bpv/bpy/gcr/vf/msv），必不暴击。
      // 反汇编（damage-effect-wl §2.3）：long→double 后两次 double 乘法再交 Math.Round：
      //   double d = (double)c.msr * (double)Eff.SourceHitFraction * (double)c.msq
      // 对应 JS：msr 为精确整数，float 字段值为其 float32 精确值，乘法均在 double。
      rounded = roundHalfEven(ctx.msr * eff.sourceHitFraction * ctx.msq);
      crit = false;
    }

    const hit = {
      target,
      damage: rounded,
      crit,
      damageType: eff.damageType,
      level: casterValid ? rt.hitLevel(caster) : 1, // ObscuredInt.lqj() @0x4618e0（旧 ljx @0x4608e0）
      isDirect: eff.isDirect,
      caster: caster ?? null,
      ability,
      suppressTargetHitVFX: eff.suppressTargetHitVFX,
    };
    // rt.bqa 键名沿用旧名：对应 bqp 转发器 @0xeb50（旧 bqa 转发器 @0xea80）→
    // Character.bqp / Player.bqp @0x577970 / Enemy.bqp @0x7f62d0（旧 bqa）。
    const success = rt.bqa(target, hit);
    hit.success = success;
    hits.push(hit);

    // ---- bqp（旧 bqa）之后（规格 §2.6，严格顺序）----
    // 1) msj 去重标记：仅 success && IsDirect（0x4a748b–0x4a74c3；旧 0x4a5fab–0x4a5fe3）。
    //    rt.msjAddIfNotPresent 键名沿用旧名；游戏侧为 c.msj(+0x70).AddIfNotPresent(target) @0x1728bc0。
    if (success && eff.isDirect) rt.msjAddIfNotPresent(ctx, target);

    // 2) 死亡/移除回调：入口跳过 [+0x128]!=0，只有 bqp 同步改写该字节才可达
    //    （0x4a74c8–0x4a7691；旧 0x4a5fe8–0x4a61b1）；派发读 [global+0xB8] → [obj+0x170]（旧 +0x168）。
    if (rt.targetRemovedFlag?.(target) === true && rt.isEnemy?.(target) === true &&
        abilityValid && casterValid && caster.isPlayer === true) {
      rt.deathCallback?.(ctx, target);
    }

    // c.vx()（旧 c.vi @0x49fad0；新 @0x4a0fb0）：c.msg is Player 且有效。
    const player = casterValid && caster.isPlayer === true ? caster : null;

    // 3) c.vp（旧 c.va @0x49f160；新 @0x4a0640）：crit && success && caster 有效（不要求 IsDirect）；
    //    参数带 IsDirect 与 bqp 同一个 long；返回 void，不改 xa 数值
    //    （0x4a7697–0x4a7754；旧 0x4a61b7–0x4a6274）。
    if (crit && success && casterValid) rt.va?.(ctx, target, eff.isDirect, rounded);

    // 4) 第二发：玩家荆棘反伤（§2.7，0x4a7759–0x4a79c5；旧 0x4a6279–0x4a64e5）。
    if (success && eff.isDirect && target.isPlayer) {
      // c.vy() @0x4a1030（旧 c.vj @0x49fb50）；rt.vj 键名沿用旧名。
      const enemy = rt.vj(ctx);
      if (enemy != null && rt.isTargetValid(enemy)) {
        // Player.gbd(target) @0x5629c0（旧 Player.fxd @0x557260）；rt.fxd 键名沿用旧名。
        const gbd = rt.fxd(target);
        if (gbd > 0) {
          // Character.bqj(target, 0) @0x6a1d20（旧 Character.bpu @0x697fa0）+ bj.bau(48, stat(48)) @0x4b9770（旧 bj.baf）。
          const thornsBase = rt.bpu(target, 0) + rt.bafStat(target, 48);
          // Player.bqk(target, enemy, null, Physical) @0x572840（旧 Player.bpv @0x566fe0）。
          let dmg2 = gbd * thornsBase * rt.bpv(target, enemy, null, DAMAGE_TYPE_PHYSICAL);
          let crit2 = false;
          // 暴击门：byte[target+0x5BC]（Player.qae，旧 Player.prp+0x5AC）；Character.bqg @0x6a1b40（旧 bpr）
          // 与 Random.value @0x2a3cc90（旧 @0x2a1a250）比较（均走旧 rt 键名）。
          if (rt.playerThornsCritEnabled(target)) {
            crit2 = rt.bpr(target, enemy, null) > rt.randomValue();
          }
          // Character.bpg(target) @0x6a0a60（旧 Character.boq）：仅 1 + bau(5, stat5) 暴击乘区。
          if (crit2) dmg2 *= 1 + rt.bafStat(target, 5);
          const rounded2 = roundHalfEven(dmg2);
          // 第二发 bqp：Enemy.bqp @0x7f62d0（旧 Enemy.bqa @0x7de8d0）；level = target(Player).Level.lqj() @0x4618e0，
          // isDirect=false、caster=null、ability=null、suppress=false。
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

    // 5) 收尾副作用（0x4a79ca 起；旧 0x4a64ea 起；不依赖 success / IsDirect）。
    //    rt.bqf 键名沿用旧名：对应 Character.bqu @0x6a2eb0（旧 Character.bqf @0x699130）。
    if (eff.moveStutter > 0) rt.bqf?.(target, eff.moveStutter);
    // rt.wp 键名沿用旧名：对应 AbilityEffect.xe @0x4a3e20（旧 wp @0x4a2940）。
    rt.wp?.(ctx, target);
    // rt.gdu 键名沿用旧名：对应 Player.ghy @0x578830（旧 Player.gdu @0x56cf60）。
    if (player != null) rt.gdu?.(player);

    // 6) 击杀/处决触发（0x4a7aae–0x4a7b4f；旧 0x4a65ce–0x4a666f）：
    //    success && IsDirect && c.vx()（旧 c.vi）有效 && target is Enemy。
    //    rt.ged 键名沿用旧名：对应 Player.gih @0x578930（旧 Player.ged @0x56d060）；
    //    rt.ve 键名沿用旧名：对应 c.vt @0x4a0b00（旧 c.ve @0x49f620）。
    if (success && eff.isDirect && player != null && rt.isEnemy?.(target) === true) {
      rt.ged?.(player, target, ability);
      rt.ve?.(ctx, target);
    }
  }

  return { base, baseLong, hits, thorns };
}
