import { f32, roundHalfEven, truncTowardZero } from '../math.js';
import { baf } from './children.js';

/**
 * 受击入口 Character.bqp / Player.bqp / Enemy.bqp（旧名 bqa）。
 *
 * 版本锚点：本模块按新构建（SHA ac597e35…）命名与 RVA 实现；旧名只在注释中对照。
 *   Character.bqp 0x6a24e0（旧 bqa 0x698760）
 *   Player.bqp   0x577970（旧 bqa 0x56c0a0）
 *   Enemy.bqp    0x7f62d0（旧 bqa 0x7de8d0）
 *   bqb 0x6a15d0（旧 bpm，免伤/免疫谓词）、bpi 0x6a0aa0（旧 bos，闪避率）、
 *   bqs 0x6a2be0（旧 bqd）、bqt 0x6a2c60（旧 bqe）、bqq 0x42e020（旧 bqb，基类 stub；
 *   Player 0x561430、Enemy 0x7f6410）、bqr 0x437c50（旧 bqc，基类 ret 0；
 *   Player 0x577e10）、bre 0x6a3c20（旧 bqp；Enemy 0x7f6690）。
 *   blv/blu/bma = 旧 blg/blf/bll（0x4ea3a0 / 0x4ea060 / 0x4eb0c0，状态层，未闭合）。
 *   事件中心 ep = 旧 eo；ep.ocl/ocm/ocq/oct/ocp/ocj = 旧 nvv/nvw/nwa/nwd/nvz/nvt；
 *   ep.dbn 0x7fce40 = 旧 eo.daq。Player.git 0x57a140 = 旧 Player.geq。
 *
 * 依据：docs/specs/character-bqa.md（已闭合、已按新构建重锚）、.audit/rebuild-bqa/。
 * 分工同 wl.js / children.js：控制流、门控、算术顺序、f32/f64 落点、取整/截断都在本模块；
 * 跨模块/未闭合依赖通过 rt 回调注入，缺必需回调直接抛 TypeError，不伪造值。
 *
 * ## 对象形状（调用方适配）
 * - 目标 Character / Player / Enemy：`{ id?, isPlayer?, isEnemy?, hp, dead?, controller,
 *   lastHitTime?, animator?, hitFlash?, ... }`
 *     hp        = +0x118 long
 *     dead      = +0x128 byte（0/1；JS 用 truthy/false）
 *     controller= +0x130 StatusEffectController：`{ valid?, vulnerable?, immune? }`
 *                 valid 对应 [+0x10]!=0（缺省 true）；vulnerable=+0x68(ncv)；immune=+0x6B(ncy)
 *     lastHitTime = +0x158 float（受击动画上次触发时间，初始 0）
 *     animator  = +0x138（null 时不调 SetTrigger）
 *     hitFlash  = +0x150（表现层；仅由可选钩子观察）
 *   额外字段：Player.deathPreventers = +0x3E0 `List<Func<bool>>`（缺省 []）；
 *             Player.isPlayer=true；Enemy.isEnemy=true、Enemy.linkedCharacter = +0x1F8、
 *             Enemy.hpRatioCallback = +0x1F0（f32 → void 的委托；非死亡路径必需，缺省 NRE）。
 * - ability：`{ id?, flag160? }`，flag160 对应未决字段 AbilityData 子类 [+0x160]（G-10）。
 * - hit（与 wl.js 的 buildHit 同形）：
 *   `{ damage(long), crit(bool), damageType(int), level(int), isDirect(bool),
 *      caster(Character|null), ability(AbilityData|null), suppressTargetHitVFX(bool) }`
 *
 * ## rt 必需回调（走到该分支且缺失 → TypeError，不伪造）
 *   stat(target, statId) -> double                 Character.bow(statId)（+0x1d8；0x6a0660）
 *   isCharacterValid(character) -> bool            [+0x10]!=0；仅 caster != null 时调用
 *   randomValue() -> number                        UnityEngine.Random.value（f32）
 *   blv(controller, damage, damageType) -> long    仅 caster 有效时调用（旧 blg，状态层）
 *   blu(controller, damage, damageType) -> long    仅 controller 非空且有效时调用（旧 blf）
 *   bma(controller, damage) -> {absorbed:boolean, damage:number}
 *       仅 controller 非空且有效时调用（旧 bll）；`damage` 是 ref long 写回值，
 *       无论 absorbed 真假都会重新参与扣血（新构建 0x6a298d 的 reload）。
 *   boa(target) -> bool                           目标受击动画开关（槽 +0x188，新名未核，G-09）
 *   bnz(target) -> number                        目标受击动画间隔 f32（槽 +0x178，G-09）
 *   time() -> number                              Time.time（f32）
 *   git(player, false)                            仅 Player.bqp 且 HP 变化时调用（旧 geq）
 *   ocl(target)                                    闪避成功后的 ep.ocl 事件（委托空→NRE）
 *   ocm(caster, abilityOrNull)                     Player.bqp 敌人直击事件（委托空→NRE）
 *   ocq()                                          Player.bqp HP 变化无参事件（委托空→NRE）
 *   oct(lost)                                      Player.bqp HP 变化事件，lost=oldHP-newHP
 *   isSpecialAbility(ability) -> bool              ability 类型是否为令牌 0x3b59248
 *                                                  （VFX 门与 ocm 第二参共用；G-10）
 * 目标/关联对象字段缺失按 NRE 归纳为 TypeError：
 *   bqp 流程中 this[+0x130]==null、Enemy.bqp 的 hpRatioCallback 为空、
 *   Enemy.bqq 的 linkedCharacter 为空、ability 非空时 isSpecialAbility 缺失。
 *
 * ## rt 可选钩子（纯表现/观察，缺省 no-op；不参与数值）
 *   popup(target, kind, damage?, crit?)           kind: immune|dodge|absorbed|hit
 *   audio(id, p1, p2)                             AudioManager.dgg（免疫时 0x27,false,false）
 *   animTrigger(target)                           Animator.SetTrigger（仅 animator 非空时）
 *   hitFlashOff(target)                           HitFlash.dcw(false)
 *   vfxHit(target, ability)                       brb（受击 VFX；Player 0.5s 节流未建模）
 *   playerBqr(target, damage, damageType, crit, caster, ability)  Player.bqr 日志（旧 bqc）
 *   bre(target)                                   bre 的表现/状态清理（旧 bqp；G-07）
 *   dbn()                                         ep.dbn() 置 ocp=true（旧 eo.daq）
 *
 * ## 数值口径（详见规格 §2/§6）
 * - 易伤：`dmg = cvttsd2si(Math.Round((double)dmg * 1.3d))`，Round=ToEven。
 * - bqt：f64 结合顺序 `(((1-d)*dmg)*(1-r))*(1-s)-f`；r/s 以 f32 读入并夹 [0,1]；
 *   f 以 f64 读入且仅 `>0 && finite` 生效；`v<=0 || !finite → 0`，否则向零截断。
 * - 下限 1：`max(dmg, 1)`（有符号 64 位）；扣血：`max(0, HP - dmg)`。
 * - 匿名/示意常量：dodge 上限由 baf(0x16=22) 得 0.85；bqt 类型槽 Phys 51/Fire 52/
 *   Cold 53/Lightning 54/Poison 49/Arcane 55，其它 51；s 槽 0x40，f 槽 0x42。
 */

const INT64_MIN = -9223372036854775808; // cvttsd2si 溢出/NaN 落点（同 children.js）

/* ------------------------------------------------------------------ *
 * 基础工具
 * ------------------------------------------------------------------ */

function need(rt, name) {
  const fn = rt?.[name];
  if (typeof fn !== 'function') {
    throw new TypeError(`bqa: rt.${name} 是必需回调（缺失则不伪造值）`);
  }
  return fn;
}

/** cvttsd2si 语义：NaN/越界得 INT64_MIN，否则向零截断。 */
function toInt64(x) {
  if (Number.isNaN(x) || x >= 9223372036854775808 || x < -9223372036854775808) {
    return INT64_MIN;
  }
  return truncTowardZero(x);
}

function isPlayer(obj) {
  return obj != null && obj.isPlayer === true;
}

function isEnemy(obj, rt) {
  if (obj == null) return false;
  if (typeof rt?.isEnemy === 'function') return rt.isEnemy(obj) === true;
  return obj.isEnemy === true;
}

/** Ctrl[+0x10] != 0（Unity m_CachedPtr）。对象字段 `valid` 缺省视作活。 */
function controllerAlive(controller) {
  return controller != null && controller.valid !== false;
}

/** f32 clamp01（NaN 透传；对应 maxss/minss/条件跳转后的 f32 夹取）。 */
function clamp01f(v) {
  if (Number.isNaN(v)) return v;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

function assertNumber(value, label) {
  if (typeof value !== 'number') {
    throw new TypeError(`bqa: ${label} 必须是 number（当前 ${typeof value}）`);
  }
  return value;
}

/* ------------------------------------------------------------------ *
 * 受击子函数（新构建名）
 * ------------------------------------------------------------------ */

/**
 * Character.bqb() @0x6a15d0 —— 免伤/免疫谓词（旧 bpm）。
 * `Ctrl != null && Ctrl[+0x10] != 0` 时返回 `byte[Ctrl+0x6b]`（immune），否则 false。
 * @param {object} target
 * @returns {boolean}
 */
export function bqb(target) {
  const controller = target?.controller;
  if (controller == null) return false;
  if (controller.valid === false) return false;
  return controller.immune === true;
}

/**
 * Character.bpi() @0x6a0aa0 —— 闪避率（f32，旧 bos）。
 * `max(0f, (float)bk.bau(0x16, this.bow(0x16)))`：
 * stat(0x16=22) 为 double；baf(22, ·) 上限 0.85；再转 f32；maxss(0, ·)。
 * @param {object} target
 * @param {object} rt
 * @returns {number} f32
 */
export function bpi(target, rt) {
  const stat = need(rt, 'stat');
  const x = f32(baf(0x16, stat(target, 0x16)));
  return Math.max(0, x);
}

/**
 * Character.bqs(DamageType dt, int level) @0x6a2be0 —— 防御减伤率（double，旧 bqd）。
 * `lvl=max(1,level)`；`slot = (dt==0) ? 8 : 9`；
 * `x = (float)baf(slot, bow(slot))`；返回 `x / (x + 50.0*(double)lvl)`。
 * @param {object} target
 * @param {number} damageType
 * @param {number} level
 * @param {object} rt
 * @returns {number} double
 */
export function bqs(target, damageType, level, rt) {
  const stat = need(rt, 'stat');
  let lvl = Math.trunc(level);
  if (!(lvl >= 1)) lvl = 1; // max(1, level)；int32 语义
  const slot = damageType === 0 ? 8 : 9;
  const x = f32(baf(slot, stat(target, slot)));
  return x / (x + 50.0 * lvl);
}

/** 伤害类型 → bqt 类型减伤槽：0→0x33,1→0x34,2→0x35,3→0x36,4→0x31,5→0x37，其它→0x33。 */
const BQT_TYPE_SLOT = {
  0: 0x33,
  1: 0x34,
  2: 0x35,
  3: 0x36,
  4: 0x31,
  5: 0x37,
};

/**
 * Character.bqt(long dmg, DamageType dt, int level) @0x6a2c60 —— 四项减伤（long，旧 bqe）。
 * 规格 §6：
 *   d = bqs(dt, level)
 *   v = (1.0 - d) * (double)dmg
 *   r = clamp01_f32((float)baf(typeSlot, bow(typeSlot)))
 *   v = (1.0 - (double)r) * v
 *   s = clamp01_f32((float)baf(0x40, bow(0x40)))
 *   v = (1.0 - (double)s) * v
 *   f = baf(0x42, bow(0x42))；仅 >0 且有限保留，否则 0
 *   v = v - f
 *   v<=0 或非有限 → 0；否则向零截断
 * @param {object} target
 * @param {number} damage long
 * @param {number} damageType
 * @param {number} level
 * @param {object} rt
 * @returns {number} long
 */
export function bqt(target, damage, damageType, level, rt) {
  const stat = need(rt, 'stat');
  const d = bqs(target, damageType, level, rt);
  let v = (1.0 - d) * damage;
  const typeSlot = BQT_TYPE_SLOT[damageType] ?? 0x33;
  const r = clamp01f(f32(baf(typeSlot, stat(target, typeSlot))));
  v = (1.0 - r) * v;
  const s = clamp01f(f32(baf(0x40, stat(target, 0x40))));
  v = (1.0 - s) * v;
  let f = baf(0x42, stat(target, 0x42));
  if (!(f > 0 && Number.isFinite(f))) f = 0;
  v = v - f;
  if (v <= 0 || !Number.isFinite(v)) return 0;
  return truncTowardZero(v);
}

/**
 * Character.bqq() @0x42e020 —— 基类恒 false（旧 bqb 基类 stub）；按目标类型分派。
 * @param {object} target
 * @param {object} rt
 * @returns {boolean}
 */
export function bqq(target, rt) {
  if (isPlayer(target)) return playerBqq(target, rt);
  if (isEnemy(target, rt)) return enemyBqq(target, rt);
  return false;
}

/**
 * Player.bqq() @0x561430 —— 免死回调列表（旧 Player.bqb）。
 * 字段 `deathPreventers`（+0x3E0，旧 +0x3D0）为 `List<Func<bool>>`；
 * 逐项无参调用，任一真 → true；空列表/缺省 → false。
 * @param {object} player
 * @param {object} rt
 * @returns {boolean}
 */
export function playerBqq(player, rt) {
  const list = player.deathPreventers ?? [];
  if (!Array.isArray(list)) {
    throw new TypeError('bqa: player.deathPreventers (+0x3E0) 必须是数组');
  }
  for (const fn of list) {
    if (typeof fn !== 'function') {
      throw new TypeError('bqa: player.deathPreventers 的元素必须是函数（Func<bool>）');
    }
    if (fn()) return true;
  }
  return false;
}

/**
 * Enemy.bqq() @0x7f6410 —— 关联角色（+0x1F8）已死则把自身 HP 拉回 1 并返回 true（旧 Enemy.bqb）。
 * 关联角色为空 → NRE（0x366ad0 归纳为 TypeError）；`dead` 不置位。
 * @param {object} enemy
 * @param {object} rt
 * @returns {boolean}
 */
export function enemyBqq(enemy, rt) {
  const linked = enemy.linkedCharacter;
  if (linked == null) {
    throw new TypeError('bqa: enemyBqq: linkedCharacter (+0x1F8) == null（NullReferenceException 0x366ad0）');
  }
  if (linked.dead) {
    enemy.hp = 1;
    return true;
  }
  return false;
}

/**
 * Character.bqr / Player.bqr / Enemy.bqr（旧 bqc）—— 致死回调，返回 bool 仅占位。
 * 基类 ret 0；Enemy 继承；Player 只写本地化日志（无伤害/HP 写回），由可选钩子
 * `rt.playerBqr(target, damage, damageType, crit, caster, ability)` 观察。
 * @returns {boolean} 恒 false
 */
export function bqr(target, damage, damageType, crit, caster, ability, rt) {
  if (isPlayer(target) && typeof rt?.playerBqr === 'function') {
    rt.playerBqr(target, damage, damageType, crit === true, caster ?? null, ability ?? null);
  }
  return false;
}

/**
 * Character.bre / Enemy.bre（旧 bqp）—— 死亡处理核心：置 `dead`（+0x128）=1。
 * Enemy.bre 先清未命名 dword[+0x23C]，再调基类（G-07；对象字段名 `field23C`）。
 * 其余清理（动画/闪白/状态数组/协程/冻结尸体）为表现/状态层，交可选钩子 `rt.bre(target)`
 * 在 dead 置位之后调用（缺省 no-op）。
 * @param {object} target
 * @param {object} rt
 */
export function bre(target, rt) {
  if (isEnemy(target, rt)) target.field23C = 0;
  target.dead = true;
  rt?.bre?.(target);
}

/* ------------------------------------------------------------------ *
 * Character.bqp 主流程
 * ------------------------------------------------------------------ */

/**
 * Character.bqp(long damage, bool crit, DamageType damageType, int level, bool isDirect,
 *                Character caster, ScriptableObject ability, bool suppressVfx) @0x6a24e0
 *
 * 按指令顺序（规格 §2；新构建 RVA）：
 *  1) dead!=0 → false
 *  2) bqb() 真 → audio + brj("Immune") → false
 *  3) isDirect：dodge=max(0f,f32(baf(0x16,bow(0x16))))；>0 才抽 Random.value；
 *     bpi() > roll（f32 严格 >）→ brh("Dodge") + ep.ocl(this) → false
 *  4) caster!=null && caster[+0x10]!=0 → dmg = caster[+0x130].blv(dmg, dt)
 *  5) Ctrl=this[+0x130]（空→NRE）；Ctrl[+0x68]!=0 → dmg = cvttsd2si(Round(dmg*1.3d))
 *  6) Ctrl!=null && Ctrl[+0x10]!=0 → dmg = Ctrl.blu(dmg, dt)
 *  7) dmg = bqt(dmg, dt, level)（无条件）
 *  8) dmg = max(dmg, 1)
 *  9) Ctrl!=null && Ctrl[+0x10]!=0 → absorbed = Ctrl.bma(ref dmg)；重载 ref 写回值；
 *     absorbed 时 bri("Absorbed")；若 dmg<=0 → hitFlash.dcw(false) → true（早退）
 * 10) HP = max(0, HP - dmg)
 * 11) isDirect && boa() && Time.time >= last + bnz() →（Animator 非空时 SetTrigger）last=Time.time
 * 12) hitFlash.dcw(false)（无条件）
 * 13) isDirect && !suppressVfx → 若 ability==null 或 !(isSpecialAbility(ability) && flag160!=0) → brb
 * 14) brg(dmg, crit)
 * 15) HP>0 → true
 * 16) bqq() → true 时直接 true（跳过 bqr/bre）
 * 17) bqr(...)
 * 18) bre() → true
 *
 * @param {object} target
 * @param {object} hit
 * @param {object} rt
 * @returns {boolean} success
 */
export function characterBqp(target, hit, rt) {
  // 1) 入口已死早退：不触发任何回调/飘字。
  if (target.dead) return false;

  const damage0 = assertNumber(hit.damage, 'hit.damage');
  const crit = hit.crit === true;
  const dt = hit.damageType;
  const level = hit.level;
  const isDirect = hit.isDirect === true;
  const caster = hit.caster ?? null;
  const ability = hit.ability ?? null;
  const suppressVfx = hit.suppressTargetHitVFX === true;

  // 2) 免伤/免疫：音频（单例非空才调）+ "Immune" 飘字。
  if (bqb(target)) {
    rt?.audio?.(0x27, false, false);
    rt?.popup?.(target, 'immune');
    return false;
  }

  // 3) 闪避仅 isDirect；dodge>0 才消费随机数；bpi 再读一次属性。
  if (isDirect) {
    const dodge = f32(baf(0x16, need(rt, 'stat')(target, 0x16)));
    if (dodge > 0) {
      const roll = f32(need(rt, 'randomValue')());
      if (bpi(target, rt) > roll) {
        rt?.popup?.(target, 'dodge');
        need(rt, 'ocl')(target);
        return false;
      }
    }
  }

  let dmg = damage0;

  // 4) 攻方增伤：caster 非空且有效；caster[+0x130] 为空 → NRE。
  if (caster != null && need(rt, 'isCharacterValid')(caster)) {
    const casterCtrl = caster.controller;
    if (casterCtrl == null) {
      throw new TypeError('bqa: bqp: caster.controller (+0x130) == null（NullReferenceException）');
    }
    dmg = need(rt, 'blv')(casterCtrl, dmg, dt);
  }

  // 5) 易伤：Ctrl 只做非空断言（不检查 +0x10）；×1.3 走 double Round(ToEven) 再截断。
  const ctrl = target.controller;
  if (ctrl == null) {
    throw new TypeError('bqa: bqp: target.controller (+0x130) == null（NullReferenceException 0x6a273a）');
  }
  if (ctrl.vulnerable) {
    dmg = toInt64(roundHalfEven(dmg * 1.3));
  }

  // 6) 守方减伤。
  if (controllerAlive(ctrl)) {
    dmg = need(rt, 'blu')(ctrl, dmg, dt);
  }

  // 7) 四项减伤（无条件）。
  dmg = bqt(target, dmg, dt, level, rt);

  // 8) 下限 1（cmovle：<=1 → 1）。
  if (dmg <= 1) dmg = 1;

  // 9) 护盾吸收：bma 经 ref 写回 dmg；返回 true 仅表“发生吸收”（不等于归零）。
  if (controllerAlive(ctrl)) {
    const res = need(rt, 'bma')(ctrl, dmg);
    if (res == null || typeof res !== 'object') {
      throw new TypeError('bqa: rt.bma 必须返回 { absorbed:boolean, damage:number }');
    }
    if (typeof res.absorbed !== 'boolean') {
      throw new TypeError('bqa: rt.bma 返回的 absorbed 必须是 boolean');
    }
    const nextDmg = res.damage === undefined ? dmg : res.damage;
    if (typeof nextDmg !== 'number') {
      throw new TypeError('bqa: rt.bma 返回的 damage 必须是 number');
    }
    dmg = nextDmg; // 0x6a2942 / 0x6a298d：ref 写回值在两条路径都重载
    if (res.absorbed === true) {
      rt?.popup?.(target, 'absorbed');
      if (dmg <= 0) {
        rt?.hitFlashOff?.(target);
        return true; // 吸收后 dmg<=0：早退，仍返回 true（0x6a2961→0x6a2966）
      }
    }
  }

  // 10) 扣血：max(0, HP - dmg)，写回 long。
  const hpBefore = assertNumber(target.hp, 'target.hp (+0x118)');
  const diff = hpBefore - dmg;
  target.hp = diff > 0 ? diff : 0;

  // 11) 受击动画（仅 isDirect）：f32 比较 Time.time >= last + bnz()。
  if (isDirect) {
    if (need(rt, 'boa')(target)) {
      const now1 = f32(need(rt, 'time')());
      const last = assertNumber(target.lastHitTime ?? 0, 'target.lastHitTime (+0x158)');
      const interval = f32(need(rt, 'bnz')(target));
      const sum = f32(f32(last) + interval); // addss xmm0, xmm6
      if (now1 >= sum) { // comiss + jb：NaN / now<sum → 跳过
        if (target.animator != null) rt?.animTrigger?.(target);
        target.lastHitTime = f32(need(rt, 'time')()); // 第二次 Time.time；movss 写 f32
      }
    }
  }

  // 12) 受击闪白关：无条件。
  rt?.hitFlashOff?.(target);

  // 13) 受击 VFX 门（仅 isDirect 且未 suppress）；特殊 AbilityData 子类且 flag160!=0 时跳过。
  if (isDirect && !suppressVfx) {
    let skipBrb = false;
    if (ability != null) {
      const special = need(rt, 'isSpecialAbility')(ability) === true;
      if (special && (ability.flag160 ?? 0) !== 0) skipBrb = true;
    }
    if (!skipBrb) rt?.vfxHit?.(target, ability);
  }

  // 14) 伤害飘字记录：无条件；crit 只影响样式，不改数值。
  rt?.popup?.(target, 'hit', dmg, crit);

  // 15) 存活返回 true。
  if (target.hp > 0) return true;

  // 16) 免死：为真直接返回 true，跳过 bqr 与 bre（不置 dead）。
  if (bqq(target, rt)) return true;

  // 17) 致死回调（旧 bqc）。
  bqr(target, dmg, dt, crit, caster, ability, rt);

  // 18) 死亡处理（旧 bqp）：置 dead=1。
  bre(target, rt);
  return true;
}

/* ------------------------------------------------------------------ *
 * Player.bqp / Enemy.bqp 覆写
 * ------------------------------------------------------------------ */

/**
 * Player.bqp(…同一 9 参) @0x577970 —— 非虚调用 Character.bqp 全透传，随后：
 *  - HP 变化（oldHP != nowHP）时：lost=oldHP-nowHP；
 *      git(this,false) → ep.dbn() → ep.ocq() → ep.oct(lost)   （后两者委托空→NRE）
 *    注意 lost 是实际扣血，不是入参 damage。
 *  - isDirect && success && byte[this+0x128]==0 && caster 为 Enemy 时：
 *      ep.ocm(caster, abilityOrNull)（仅当 ability 为令牌 0x3b59248 类型才传 ability）
 * 返回 base 的 success；本身不改伤害/HP。
 * @param {object} player
 * @param {object} hit
 * @param {object} rt
 * @returns {boolean}
 */
export function playerBqp(player, hit, rt) {
  const oldHp = player.hp;
  const isDirect = hit.isDirect === true;
  const result = characterBqp(player, hit, rt);
  const nowHp = player.hp;

  // HP 变化：无论 base 返回 true/false 都派发（实际只有真掉血才会变化）。
  if (nowHp !== oldHp) {
    const lost = oldHp - nowHp; // long；实际扣血
    need(rt, 'git')(player, false);
    rt?.dbn?.();
    need(rt, 'ocq')();
    need(rt, 'oct')(lost);
  }

  // 敌人直击事件：非 crit 门控；满吸收（success=true、HP 未变、未死）也会触发。
  const caster = hit.caster ?? null;
  const ability = hit.ability ?? null;
  if (isDirect && result && !player.dead && caster != null && isEnemy(caster, rt)) {
    let abilityArg = null;
    if (ability != null) {
      if (need(rt, 'isSpecialAbility')(ability) === true) abilityArg = ability;
    }
    need(rt, 'ocm')(caster, abilityArg);
  }

  return result;
}

/**
 * Enemy.bqp(…同一 9 参) @0x7f62d0 —— 非虚调用 Character.bqp 全透传，随后：
 *  - 若 byte[this+0x128]!=0（已死）：跳过比例回调，直接返回 base success；
 *  - 否则 MaxHealth = (long)baf(7, bow(7))；ratio = maxHP>0 ? (float)(hp/maxHP) : 0f；
 *      调 `hpRatioCallback`（+0x1F0 委托，入参 f32 ratio；委托为空→NRE 0x366ad0）。
 * 返回 base success；不改伤害/HP。
 * @param {object} enemy
 * @param {object} hit
 * @param {object} rt
 * @returns {boolean}
 */
export function enemyBqp(enemy, hit, rt) {
  const result = characterBqp(enemy, hit, rt);

  if (enemy.dead) return result;

  const maxHpD = baf(7, need(rt, 'stat')(enemy, 7));
  const maxHp = toInt64(maxHpD);
  let ratio;
  if (maxHp > 0) {
    const hp = assertNumber(enemy.hp, 'enemy.hp (+0x118)');
    ratio = f32(hp / maxHp);
  } else {
    ratio = f32(0);
  }

  const callback = enemy.hpRatioCallback;
  if (typeof callback !== 'function') {
    throw new TypeError('bqa: enemyBqp: hpRatioCallback (+0x1F0) == null（NullReferenceException 0x366ad0）');
  }
  callback(ratio);
  return result;
}

/**
 * bqp —— 按目标类型分派的受击入口（供 wl 的 `rt.bqa(target, hit)` 直接挂接）。
 * Player（isPlayer=true）→ Player.bqp；Enemy（isEnemy/rt.isEnemy）→ Enemy.bqp；否则 Character.bqp。
 * @param {object} target
 * @param {object} hit
 * @param {object} rt
 * @returns {boolean} success
 */
export function bqp(target, hit, rt) {
  if (isPlayer(target)) return playerBqp(target, hit, rt);
  if (isEnemy(target, rt)) return enemyBqp(target, hit, rt);
  return characterBqp(target, hit, rt);
}
