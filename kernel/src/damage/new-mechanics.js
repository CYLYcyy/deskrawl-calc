import { f32, roundHalfEven } from '../math.js';
import { bau, bqj, bpu, vw } from './children.js';

/**
 * 新机制（C1）内核：Mastery / 神圣戒指4尾部因子 / 条件伤害 / 新效果类 / DOT。
 *
 * 版本锚点：新构建（SHA ac597e35…）；旧名只在注释中对照。规格：docs/specs/new-mechanics.md
 * （落盘基准 53eaa67 版 §2–§6）。函数新名 / RVA：
 *   U-035 Mastery：ema@0x4F3770 / elz@0x4F3460 / emb@0x4F3870 / emc@0x4F3930 /
 *                  emd@0x4F39E0 / eme@0x4F3C30 / Player.gbp@0x5662F0
 *   U-036 神圣戒指4：EquipmentEffect_DivineRing4.cer@0x79E080 /
 *                  Player.ggo / Player.ggn@0x571CD0 / Player.gbh@0x562AD0（复位部分）/
 *                  Player.bqk 尾部 0x57399D–0x573A70
 *   U-037 DOT：DamageOverTimeBehavior.bcw@0x4C12A0 / bck@0x4BD4D0 / bcj@0x4BD240 /
 *                  bcf@0x4BC500 / bcg@0x4BC8E0
 *   U-040 条件伤害：EquipmentEffect_ConditionalDamage.cer@0x79C1D0 /
 *                  Player.bqk@0x572840 前半 0x572C0F–0x57399D
 *   U-041 新效果类：EquipmentEffect_AbilityModifier.cer@0x792910 / Player.gga@0x56F910 /
 *                  Player.ggb@0x56FDD0 / EquipmentEffect_DamagePerActiveSummon.cer@0x79C930 /
 *                  EquipmentEffect_AbilityCenterDamage.cer@0x791AF0 / Player.ggv@0x5722A0 /
 *                  EquipmentEffect_AbilityEffectOverride.cer@0x791F10 / cew@0x7924C0 /
 *                  EquipmentEffect_AlwaysHealthConditionalDamage.cer@0x798FE0
 *
 * ## 分工
 * 控制流、门控、算术顺序、f32/f64 落点、取整/截断都在本模块；跨模块/未闭合依赖经 rt 回调注入，
 * 缺必需回调直接抛 TypeError，不伪造值。钳制类（baf/bau）、类型修正（bqj）、Elite 谓词（bpu）、
 * 等级来源（vw）直接复用 children.js。
 *
 * ## 对象形状（调用方适配；camelCase，括号内为构建偏移）
 * - 状态实例 bo：`{ data({ stackable })[+0x10], duration(+0x18), field20(+0x20), field28(+0x28),
 *   stacks(+0x34), level(+0x38), nhy(+0x3C), caster(+0x40), category(+0x54), damage(+0x60) }`
 * - DamageOverTimeBehavior：`{ damagePerTick(+0x10 f32), damageType(+0x14 int), canCrit(+0x18),
 *   reapplyMode(+0x1C int) }`；reapplyMode：0=最高伤害覆盖 / 1=池化 / 2=叠层。
 * - StatModifierBehavior：`{ modifiers: [{ stat, type, value: { base, perLevel } }] }`
 * - 施放上下文 ctx（与 wl.js 同形）：`{ caster(+0x58), ability(+0x10), msq(+0x8C f32), mtc?, … }`
 * - Player：`{ hp(+0x118), mana(+0x120), pvy(+0x290 Map<stat,value>), pxa(+0x34C f32),
 *   pxb(+0x350 f32), pwy(+0x344 f32), pwz(+0x348 f32), pwp(+0x310 Map<ability,overrideEffects>),
 *   pxc(+0x358 Map<ability,count>), pxd(+0x360 [{ ability, perSummon }]),
 *   pxe(+0x368 [{ tag, status, perStack }]),
 *   pxg(+0x378 [{ ability, damageType, damagePerNegativeStatus }]),
 *   pxh(+0x380 [{ ability, halfAngle, damageBonus }]),
 *   pxl(+0x3A0 [{ condition, status, damageType, bonusDamage, ability, baseBonusDamage,
 *   multiplicative }]), pza(+0x4E8 Map<ability,Map<stat,float>>),
 *   pzb(+0x4F0 Map<stat,Map<tag,float>>) }`
 *   pza/pzb：新构建字段名（旧 pql/pqm）；与 children.js 的 ggy / playerBpz 共用同一存储，
 *   pza 的形状必须是 Map<ability, Map<stat, number>>，与 children.ggy 的读取一致。
 * - 效果对象（各 cer 入参）：字段按规格 §5.1 / §6 的 camelCase 命名：
 *   ConditionalDamage `{ condition, status, damageType, bonusDamage, ability, baseBonusDamage,
 *   multiplicative, damagePerNegativeStatus }`；DivineRing4 `{ controlledBonus, slowedBonus }`；
 *   AbilityModifier `{ tag, ability, stat, modifier, multiplyManaCost }`；
 *   DamagePerActiveSummon `{ summoningAbility, damagePerSummon }`；
 *   AbilityCenterDamage `{ ability, halfAngle, damageBonus }`；
 *   AbilityEffectOverride `{ ability, castsRequired, overrideEffects }`（_player/_count 由 cer 写入）。
 * - hit（交给 rt.bqa，与 wl.js / bqa.js 同形，target 作为 bqp 第一参另外传）：
 *   `{ damage, crit, damageType, level, isDirect, caster, ability, source, suppressTargetHitVFX }`
 *   bcg 中 source=bo.data(StatusEffectData)、ability=null、isDirect=false。
 *
 * ## rt 必需回调（走到该分支且缺失 → TypeError，不伪造）
 *   stat(target, statId) -> number              Character.bow（与 children.js 同键）
 *   isCharacterValid(o) -> bool                 [+0x10]!=0（同键）
 *   isAbilityValid(a) -> bool                   [+0x10]!=0（同键）
 *   setGlobalFlag()                             gbp：byte[global+0x180]=1
 *   emh() -> { counts: [{ id, n }] }            Mastery 计数快照（elz 输入）
 *   elk(id) -> int                              计数 id → 点数
 *   bpx(target) / bpz(target) / bpv(target) -> bool
 *                                               Character.bpx@0x6A1090 / bpz@0x6A1330 / bpv@0x6A0ED0
 *   characterBqk(player, target, ability, damageType) -> double
 *                                               Character.bqk@0x6A1E00 基础值（bqkPre 的 S0）
 *   gha(player, ability) -> number (f32)        Player.gha（强敌目标附加项，公式【未】闭合）
 *   condHit(condition, target, status) -> bool  条件判定（含 ggj/bmw 状态查询）
 *   pzuAdd(player, target, ability, damageType) -> double
 *                                               Player.pzu(+0x588) 循环的加算贡献（【未】闭合）
 *   bmz(controller, status, false) -> int       pxe 的状态层数
 *   bpy(caster, ability) -> number (double)     vtable+0x238（Character.bqn / Player.bqn，同键）
 *   bqk(caster, target, ability, damageType) -> double
 *                                               vtable+0x228（Player.bqk@0x572840，同键；ability 传 null）
 *   bqg(caster, target, ability) -> number (f32) Character.bqg@0x6A1B40（同键）
 *   ggg(caster, target) -> number (f32)         Player.ggg@0x5705B0（暴击时玩家附加暴伤）
 *   randomValue() -> number                     Random.value（同键）
 *   bld(data, level, caster, false) -> f32      StatusEffectController.bld@0x4E7700（持续时长）
 *   ble(data, caster, false) -> int             StatusEffectController.ble@0x4E7850（最大层数）
 *   blf(data, caster, false) -> f32             StatusEffectController.blf@0x4E7950（剩余时间）
 *   bla() -> f32                                StatusEffectController.bla@0x4E5CC0（当前时间）
 *   bkm(bo, ctx) / bkn(bo, dur)                 bo.bkm@0x4E5AB0 / bo.bkn@0x4E5BA0
 *   bpl(caster, 0, f32(damagePerTick)) -> long  caster 虚槽 +0x1F8（Player.bpl@0x5778A0 /
 *                                               Character.bpl@0x6A0B70；与 wl.js 的 bov 键不同名）
 *   bqa(target, hit)                            受击转发器 @0xEB50 → bqp（同 wl.js 键）
 *   hitLevel(caster) -> int                     caster 等级（ObscuredInt.lqj @0x4618E0，同 wl.js 键）
 *   ggvAngle(ctx, target) -> number             角度 helper 0x4ECFE0（【未】闭合；半角/单位由 rt 决定）
 *   abilityModifierBranch(player, effect)       AbilityModifier stat 6/8/13 与 1 的未展开分支
 *   registerEffectOverride(handler)             把 cew 处理器注册到 [global+0xB8]+0x80 事件
 * 可选：
 *   ws(ability, tag) -> bool                    AbilityData.ws（旧 wt）；缺省回退 ability.tags.includes
 *   bpu(target) -> bool                         Elite 谓词；缺省交给 children.bpu（Enemy encounterType 1/2）
 *   notifyDotObserver(info)                     bcg 末尾观察者（rt 未提供则跳过；游戏内观察者为空会 NRE）
 *
 * ## 与规格文字的偏差（逐条给 asm 依据；均按新构建 asm 实现）
 * 1. §4.5 bqk 层数乘数：asm 0x4BCAD1 `cmp dword [bo+0x34],1; jle skip` —— 仅 stacks > 1 才乘
 *    （stacks=0 不乘，与 “stacks != 1” 不同）。
 * 2. §4.3 mode==2 的“等值/NaN/Inf 保持旧值”：asm 0x4BC751–0x4BC787 为
 *    `old > new → 旧；否则若 |old| > inf（旧值为 NaN）→ 旧；否则取新`，
 *    即 new=NaN 且 old 为有限/±inf 时写入 NaN（.NET Math.Max 语义：old=NaN 保旧，new=NaN 取新）。
 * 3. §4.3 mode==1 的 wOld/wNew 缺省值：asm 0x4BC5ED 把 1.0f 载入 xmm8（bpy 缺省）并复用于
 *    0x4BC7EE 与 0x4BC7FB–0x4BC808 —— `wOld = oldRem>0 ? duration/oldRem : 1.0`、
 *    `wNew = newRem>0 ? f32(dur/newRem) : 1.0`（规格写的 else 旧值 oldDmg / 0.0 与 asm 不符）。
 *    另：oldRem 用 bo.caster(+0x40) 调 blf，newRem 用 ctx.caster 调 blf。
 * 4. §4.3 mode==1/2 的 common tail 不调 bkn；只有 mode==0 调 bkn(bo, dur)。
 * 5. §6.1 gga/ggb 的字典：规格写 pql/pqm；新构建字段名 pza(+0x4E8)/pzb(+0x4F0)，
 *    且 children.js 的 ggy/playerBpz 已用 pza/pyp 读写；形状分别
 *    Map<ability, Map<stat, float>> / Map<stat, Map<tag, float>>。
 * 6. §4.3 bpy：规格写 f32；asm 0x4BC6E7 直接 `mulsd`（无 cvtss2sd）——回调按 double 返回、不 f32 化。
 * 7. §4.4 bcj 的 crit 判定仅在 `canCrit && bo != null && caster 非空且有效` 时做随机；
 *    进入暴击分支后若 caster 为空 → NRE 0x4BD4BF（asm 0x4BD3A6）。bcg 的 hit.caster 传 bo.caster
 *    原值（即使无效），valid 只影响 bpv 调用与等级取值。
 */

const INT64_MIN = -9223372036854775808;
const INT32_MIN = -2147483648;

/** 取 rt 上的必需回调；缺失直接抛 TypeError。 */
function need(rt, name) {
  const fn = rt == null ? undefined : rt[name];
  if (typeof fn !== 'function') {
    throw new TypeError(`new-mechanics: rt.${name} 是必需回调（缺失则不伪造值）`);
  }
  return fn;
}

/**
 * cvttsd2si 64 位：NaN/越界（含正向 ≥2^63、±inf）→ 0x8000000000000000 = INT64_MIN；
 * 其余向零截断。与 children.js 的 toInt64 同义（x86 对无效输入一律给 INT64_MIN）。
 */
function toInt64(value) {
  if (typeof value === 'bigint') {
    if (value >= 9223372036854775808n || value < -9223372036854775808n) return INT64_MIN;
    return Number(value);
  }
  if (Number.isNaN(value)) return INT64_MIN;
  if (value >= 9223372036854775808) return INT64_MIN;
  if (value < -9223372036854775808) return INT64_MIN;
  return Math.trunc(value);
}

/** cvttsd2si 32 位：NaN/越界 → INT32_MIN；其余向零截断。 */
function toInt32(value) {
  if (Number.isNaN(value)) return INT32_MIN;
  if (value >= 2147483648) return INT32_MIN;
  if (value <= -2147483648) return INT32_MIN;
  return Math.trunc(value);
}

function isPlayer(character) {
  return character != null && character.isPlayer === true;
}

/** 对应 asm 里 `maxsd`/`comisd` 组合出的 Math.Max(old,new)：old>new 取 old；old=NaN 取 old；否则取 new。 */
function mathMaxDouble(oldValue, newValue) {
  if (oldValue > newValue) return oldValue;
  if (Number.isNaN(oldValue)) return oldValue;
  return newValue;
}

/**
 * AbilityData.ws(tag) = Tags.Contains(tag)：优先 `rt.ws(ability, tag)`；缺省读 `ability.tags`。
 * tags == null → NRE（规格 §1.3 0x4A257D）。
 */
function wsContains(ability, tag, rt) {
  if (typeof rt?.ws === 'function') return rt.ws(ability, tag) === true;
  if (ability == null || ability.tags == null) {
    throw new TypeError('new-mechanics: ws: ability.tags (+0x28) == null（NullReferenceException）');
  }
  return ability.tags.includes(tag);
}

/* ------------------------------------------------------------------ *
 * 公共谓词：bam / ggz（规格 §1.2）
 * ------------------------------------------------------------------ */

/**
 * AbilityData.bam(this=ctx.msa, other=ability, tag)（规格 §1.2 / §5.2）—— 技能匹配谓词。
 *   if other != null && other 有效: return a == other
 *   if tag == 9999: return true
 *   return a != null && a 有效 && ws(a, tag)
 * @param {object|null} a
 * @param {object|null} b
 * @param {number} tag
 * @param {object} rt
 * @returns {boolean}
 */
export function bam(a, b, tag, rt) {
  if (b != null && need(rt, 'isAbilityValid')(b)) return a === b;
  if (tag === 9999) return true;
  if (a == null || !need(rt, 'isAbilityValid')(a)) return false;
  return wsContains(a, tag, rt);
}

/**
 * Player.ggz@0x574130(a, b, 9999)（规格 §1.2）—— 条件技能匹配：
 *   b 为空/无效 → true；a == b → true；否则 a.InheritsBuffsFrom == b。
 * @param {object|null} a
 * @param {object|null} b
 * @param {object} rt
 * @returns {boolean}
 */
export function ggz(a, b, rt) {
  if (b == null || !need(rt, 'isAbilityValid')(b)) return true;
  if (a === b) return true;
  return a != null && a.inheritsBuffsFrom === b;
}

/* ------------------------------------------------------------------ *
 * U-035：Mastery → 属性（pvy）
 * ------------------------------------------------------------------ */

/**
 * MasteryConfig.ema(config)@0x4F3770（规格 §2.1）—— 天赋点上限 = PointsPerMajor * MajorBonuses.Count。
 * @param {{ pointsPerMajor: number, pointsPerBonus: number, majorBonuses: object[], bonuses: object[] }} config
 * @returns {number} int
 */
export function ema(config) {
  return config.pointsPerMajor * config.majorBonuses.length;
}

/**
 * MasteryConfig.emc(config, i)@0x4F3930（规格 §2.1）—— `(i + 1) % PointsPerMajor == 0`。
 * @param {{ pointsPerMajor: number }} config
 * @param {number} i
 * @returns {boolean}
 */
export function emc(config, i) {
  return (i + 1) % config.pointsPerMajor === 0;
}

/**
 * MasteryManager.elz()@0x4F3460（规格 §2.1）—— 把 MasteryState.Counts 按 elk 查找表换算成总点数。
 *   total = 0; foreach (id, n) in emh().counts: total += elk(id) * n
 * `rt.emh()` 返回计数快照 `{ counts: [{ id, n }] }`；`rt.elk(id)` 返回该 id 对应的点数。
 * @param {object} rt
 * @returns {number} int
 */
export function elz(rt) {
  const state = need(rt, 'emh')();
  if (state == null) {
    throw new TypeError('new-mechanics: elz: emh() 返回 null（MasteryState 为空）');
  }
  let total = 0;
  for (const c of state.counts ?? []) {
    total += need(rt, 'elk')(c.id) * c.n;
  }
  return total;
}

/**
 * MasteryManager.emb(config)@0x4F3870（规格 §2.1）—— 可分配点数 =
 *   cvttsd2si(min(elz() / PointsPerBonus, ema(config)))
 * @param {{ pointsPerMajor: number, pointsPerBonus: number, majorBonuses: object[] }} config
 * @param {object} rt
 * @returns {number} int32
 */
export function emb(config, rt) {
  const total = elz(rt);
  const quota = total / config.pointsPerBonus;
  return toInt32(Math.min(quota, ema(config)));
}

/**
 * MasteryManager.emd(config, i)@0x4F39E0（规格 §2.1）—— 第 i 个点的属性增量（单条，f32 值）。
 *   q = trunc((i+1) / PointsPerMajor)
 *   若 (i+1) % PointsPerMajor == 0 → MajorBonuses[q-1]
 *   否则                        → Bonuses[(i - q) % Bonuses.Count]
 * @param {{ pointsPerMajor: number, majorBonuses: object[], bonuses: object[] }} config
 * @param {number} i
 * @returns {{ stat: number, value: number }}
 */
export function emd(config, i) {
  const per = config.pointsPerMajor;
  const step = i + 1;
  const q = Math.trunc(step / per);
  let m;
  if (step % per === 0) m = config.majorBonuses[q - 1];
  else m = config.bonuses[(i - q) % config.bonuses.length];
  if (m == null) {
    throw new TypeError(`new-mechanics: emd: 配置越界（i=${i}）`);
  }
  return { stat: m.stat, value: f32(m.value) };
}

/**
 * MasteryManager.eme()@0x4F3C30（规格 §2.1）—— 汇总成 `Map<stat, double>`：
 *   n = emb(config); for i in [0, n): b = emd(config, i); out[b.stat] += b.value   // double 累加，不 f32 化
 * @param {{ pointsPerMajor: number, pointsPerBonus: number, majorBonuses: object[], bonuses: object[] }} config
 * @param {object} rt
 * @returns {Map<number, number>}
 */
export function eme(config, rt) {
  const out = new Map();
  const n = emb(config, rt);
  for (let i = 0; i < n; i += 1) {
    const b = emd(config, i);
    out.set(b.stat, (out.get(b.stat) ?? 0.0) + b.value);
  }
  return out;
}

/**
 * Player.gbp@0x5662F0(player, pvy(+0x290), entries)（规格 §2.2）—— 写入 Mastery 属性并夹持血蓝：
 *   foreach (stat, value) in entries: pvy[stat] = value        // 先写满 pvy
 *   hpCap = cvttsd2si(bau(7, stat7));  if HP(+0x118) > hpCap → HP = hpCap
 *   manaCap = cvttsd2si(bau(14, stat14)); if Mana(+0x120) > manaCap → Mana = manaCap
 *   byte[global+0x180] = 1                                     // rt.setGlobalFlag()
 * entries 为 `[stat, value]` 可迭代对象；player.pvy 必须是 Map（缺省 NRE）。
 * @param {object} player
 * @param {Iterable<[number, number]>} entries
 * @param {object} rt
 */
export function gbp(player, entries, rt) {
  if (player == null) {
    throw new TypeError('new-mechanics: gbp: player == null（NullReferenceException 0x5662F0）');
  }
  const pvy = player.pvy;
  if (pvy == null) {
    throw new TypeError('new-mechanics: gbp: player.pvy (+0x290) == null（NullReferenceException）');
  }
  for (const [stat, value] of entries) pvy.set(stat, value);
  const stat = need(rt, 'stat');
  const hpCap = toInt64(bau(7, stat(player, 7)));
  if (player.hp > hpCap) player.hp = hpCap;
  const manaCap = toInt64(bau(14, stat(player, 14)));
  if (player.mana > manaCap) player.mana = manaCap;
  need(rt, 'setGlobalFlag')();
}

/* ------------------------------------------------------------------ *
 * U-036：神圣戒指4（DivineRing4）注入与 Player.bqk 尾部因子
 * ------------------------------------------------------------------ */

/**
 * Player.gbh@0x562AD0 的复位部分（规格 §3.2 / §6.5）：
 *   pwy(+0x344)=1.0f; pwz(+0x348)=1.0f; pxa(+0x34C)=0.0f; pxb(+0x350)=0.0f;
 *   alwaysHealthConditional(+0x15C)=0
 * 注：gbh 其余逻辑（pvy/pwq 等）未纳入；此处只做已核实的 Start 复位。
 * @param {object} player
 */
export function gbhInit(player) {
  if (player == null) {
    throw new TypeError('new-mechanics: gbhInit: player == null（NullReferenceException 0x562AD0）');
  }
  player.pwy = 1;
  player.pwz = 1;
  player.pxa = 0;
  player.pxb = 0;
  player.alwaysHealthConditional = 0;
}

/**
 * EquipmentEffect_DivineRing4.cer@0x79E080(player, effect)（规格 §3.1）—— 注入控制/减速增伤（f32 累加）：
 *   pxa(+0x34C) = f32(pxa + f32(effect.controlledBonus))
 *   pxb(+0x350) = f32(pxb + f32(effect.slowedBonus))
 * @param {object} player
 * @param {{ controlledBonus: number, slowedBonus: number }} effect
 */
export function divineRing4Cer(player, effect) {
  if (player == null) {
    throw new TypeError('new-mechanics: divineRing4Cer: player == null（NullReferenceException 0x79E080）');
  }
  player.pxa = f32(f32(player.pxa ?? 0) + f32(effect.controlledBonus));
  player.pxb = f32(f32(player.pxb ?? 0) + f32(effect.slowedBonus));
}

/**
 * Player.ggo(a, b)（规格 §3.2 提到 ggo(a,b) 写 pxa/pxb；RVA 未记）：
 *   pxa = f32(pxa + f32(a)); pxb = f32(pxb + f32(b))
 * @param {object} player
 * @param {number} a
 * @param {number} b
 */
export function ggo(player, a, b) {
  player.pxa = f32(f32(player.pxa ?? 0) + f32(a));
  player.pxb = f32(f32(player.pxb ?? 0) + f32(b));
}

/**
 * Player.ggn@0x571CD0(a, b)（规格 §3.2；调用者未找到）：
 *   pwy(+0x344) = f32(pwy * f32(a)); pwz(+0x348) = f32(pwz * f32(b))
 * @param {object} player
 * @param {number} a
 * @param {number} b
 */
export function ggn(player, a, b) {
  player.pwy = f32(f32(player.pwy ?? 1) * f32(a));
  player.pwz = f32(f32(player.pwz ?? 1) * f32(b));
}

/**
 * Player.bqk@0x572840 尾部 0x57399D–0x573A70 的最终因子（规格 §3.2）—— 输入此前累计好的 S（xmm7）：
 *   isControlled = target.bpx() || target.bpz()           // 先 bpx 再 bpz（短路）
 *   isSlowed     = target.bpv()
 *   addC = isControlled ? pxa : 0;  addS = isSlowed ? pxb : 0
 *   isElite = target.bpu()                                 // 虚槽 +0x208 → children.bpu
 *   factor  = isElite ? pwz(+0x348) : pwy(+0x344)
 *   X = (1.0 + addC) + addS                               // double 依次加
 *   return double(factor) * (S * X)
 * 缺 rt.bpx/bpz/bpv → TypeError；bpu 可选（rt.bpu 或 children.bpu 默认）。
 * @param {object} player
 * @param {object} target
 * @param {number} S  double
 * @param {object} rt
 * @returns {number} double
 */
export function bqkTail(player, target, S, rt) {
  const isControlled = need(rt, 'bpx')(target) === true || need(rt, 'bpz')(target) === true;
  const isSlowed = need(rt, 'bpv')(target) === true;
  const addC = isControlled ? f32(player.pxa ?? 0) : 0;
  const addS = isSlowed ? f32(player.pxb ?? 0) : 0;
  const isElite = bpu(target, rt) === true;
  const factor = isElite ? f32(player.pwz ?? 1) : f32(player.pwy ?? 1);
  const X = 1.0 + addC + addS;
  return factor * (S * X);
}

/* ------------------------------------------------------------------ *
 * U-040：条件伤害（ConditionalDamage）注入与 Player.bqk 的 pxl/pxd/pxe/pzu 段
 * ------------------------------------------------------------------ */

/**
 * EquipmentEffect_ConditionalDamage.cer@0x79C1D0(player, effect)（规格 §5.1）—— 注入两条元组：
 *   pxl(+0x3A0).Add((Condition, Status, DamageType, BonusDamage, Ability, BaseBonusDamage, Multiplicative))
 *   if (DamagePerNegativeStatus > 0) pxg(+0x378).Add((Ability, DamageType, DamagePerNegativeStatus))
 * player 为空 → NRE；pxl 为空 → NRE；pxg 为空且需追加 → NRE。f32 字段落盘即 f32 化。
 * @param {object} player
 * @param {object} effect
 */
export function conditionalDamageCer(player, effect) {
  if (player == null) {
    throw new TypeError('new-mechanics: conditionalDamageCer: player == null（NullReferenceException 0x79C1D0）');
  }
  const pxl = player.pxl;
  if (pxl == null) {
    throw new TypeError('new-mechanics: conditionalDamageCer: player.pxl (+0x3A0) == null（NullReferenceException）');
  }
  pxl.push({
    condition: effect.condition,
    status: effect.status ?? null,
    damageType: effect.damageType,
    bonusDamage: f32(effect.bonusDamage),
    ability: effect.ability ?? null,
    baseBonusDamage: f32(effect.baseBonusDamage),
    multiplicative: effect.multiplicative === true,
  });
  if (effect.damagePerNegativeStatus > 0) {
    const pxg = player.pxg;
    if (pxg == null) {
      throw new TypeError('new-mechanics: conditionalDamageCer: player.pxg (+0x378) == null（NullReferenceException）');
    }
    pxg.push({
      ability: effect.ability ?? null,
      damageType: effect.damageType,
      damagePerNegativeStatus: f32(effect.damagePerNegativeStatus),
    });
  }
}

/**
 * Player.bqk@0x572840 的 S0 段（0x572C0F 附近，规格 §5.2 步骤 1）：
 *   S0 = Character.bqk(player, target, ability, damageType)        // rt.characterBqk
 *   if target.bpu() && ability 有效: S0 += double(Player.gha(player, ability))   // f32→double
 * 缺 rt.characterBqk / 走 elite+有效分支缺 rt.gha → TypeError；bpu 可选。
 * @param {object} player
 * @param {object} target
 * @param {object|null} ability
 * @param {number} damageType
 * @param {object} rt
 * @returns {number} double
 */
export function bqkPre(player, target, ability, damageType, rt) {
  let s = need(rt, 'characterBqk')(player, target, ability, damageType);
  if (bpu(target, rt) === true && ability != null && need(rt, 'isAbilityValid')(ability)) {
    s += f32(need(rt, 'gha')(player, ability));
  }
  return s;
}

/**
 * Player.bqk@0x572840 的 pxl / pzu / pxd / pxe 段（0x572C0F–0x57399D，规格 §5.2 步骤 2–7）。
 * 输入 S0（bqkPre 的结果），输出尚未乘尾部因子的 S（double）：
 *   x7 = S0; x9 = 1.0
 *   foreach e in pxl:                                    // 条件段（e.DamageType 必须等于当前 damageType）
 *     if e.DamageType != damageType: continue
 *     if !ggz(ability, e.Ability): continue              // e.Ability 空/无效 ⇒ 恒匹配
 *     hit = CondHit(e.Condition, target, e.Status)
 *     v = f32(hit ? e.BonusDamage : e.BaseBonusDamage)
 *     if e.Multiplicative: x9 *= (1.0 + v)              // double 乘
 *     else:                x7 += v                      // double 加
 *   x7 += pzuAdd(player, target, ability, damageType)    // Player+0x588 列表的加算分支（未闭合，rt 注入）
 *   S = x7 * x9
 *   foreach e in pxd: if pxc.has(e.Ability): S *= (1.0 + f32(f32(count) * f32(e.PerSummon)))
 *   foreach e in pxe: if bam(ability, null, e.Tag): ctrl = target.controller（空→NRE）;
 *                     n = bmz(ctrl, e.Status, false); if n != 0: S *= (1.0 + f32(f32(n) * f32(e.PerStack)))
 * pxf(+0x370) 等其他条件段未展开（规格 §5.4），不在本函数内。
 * @param {object} player
 * @param {object} target
 * @param {object|null} ability
 * @param {number} damageType
 * @param {number} s0
 * @param {object} rt
 * @returns {number} double
 */
export function bqkPxl(player, target, ability, damageType, s0, rt) {
  let x7 = s0;
  let x9 = 1.0;
  for (const e of player.pxl ?? []) {
    if (e.damageType !== damageType) continue;
    if (!ggz(ability, e.ability ?? null, rt)) continue;
    const hit = need(rt, 'condHit')(e.condition, target, e.status ?? null) === true;
    const value = f32(hit ? e.bonusDamage : e.baseBonusDamage);
    if (e.multiplicative) x9 *= 1.0 + value;
    else x7 += value;
  }
  x7 += need(rt, 'pzuAdd')(player, target, ability, damageType);
  let S = x7 * x9;
  for (const e of player.pxd ?? []) {
    const pxc = player.pxc;
    if (pxc == null) {
      throw new TypeError('new-mechanics: bqkPxl: player.pxc (+0x358) == null（NullReferenceException）');
    }
    const count = pxc.get(e.ability);
    if (count === undefined) continue;
    S *= 1.0 + f32(f32(count) * f32(e.perSummon));
  }
  for (const e of player.pxe ?? []) {
    if (!bam(ability, null, e.tag, rt)) continue;
    const ctrl = target == null ? null : target.controller;
    if (ctrl == null) {
      throw new TypeError('new-mechanics: bqkPxl: target.controller (+0x130) == null（NullReferenceException）');
    }
    const n = need(rt, 'bmz')(ctrl, e.status, false);
    if (n !== 0) S *= 1.0 + f32(f32(n) * f32(e.perStack));
  }
  return S;
}

/**
 * Player.bqk 前半段（S0 → pxl/pzu/pxd/pxe）的便捷组合：`bqkPxl(..., bqkPre(...), rt)`。
 * @param {object} player
 * @param {object} target
 * @param {object|null} ability
 * @param {number} damageType
 * @param {object} rt
 * @returns {number} double
 */
export function bqkConditional(player, target, ability, damageType, rt) {
  const s0 = bqkPre(player, target, ability, damageType, rt);
  return bqkPxl(player, target, ability, damageType, s0, rt);
}

/**
 * EquipmentEffect_AlwaysHealthConditionalDamage.cer@0x798FE0(player)（规格 §6.5）：
 *   if (player != null) byte[player+0x15C] = 1
 * 只置位；读取方是 Character.bqk（children.bpk 对应 bau(29)/bau(30) 的读取，不在本模块）。
 * @param {object|null} player
 */
export function alwaysHealthConditionalCer(player) {
  if (player != null) player.alwaysHealthConditional = 1;
}

/* ------------------------------------------------------------------ *
 * U-041：新效果类
 * ------------------------------------------------------------------ */

/**
 * EquipmentEffect_AbilityModifier.cer@0x792910(player, effect)（规格 §6.1）—— 按 ModifiedStat 分派：
 *   stat ∈ {2 Damage, 4, 5 CritChance, 18..23} → Player.gga(player, stat, ability, tag, modifier)（已闭合）
 *   stat ∈ {6 CritDamage, 8, 13, 1 ManaCost}    → 未展开分支（rt.abilityModifierBranch 注入）
 *   其它                                       → Debug.LogError，no-op
 * @param {object} player
 * @param {{ stat: number, ability?: object|null, tag?: number, modifier?: number }} effect
 * @param {object} rt
 */
export function abilityModifierCer(player, effect, rt) {
  if (player == null) {
    throw new TypeError('new-mechanics: abilityModifierCer: player == null（NullReferenceException 0x792910）');
  }
  const stat = effect.stat;
  if (stat === 2 || stat === 4 || stat === 5 || (stat >= 18 && stat <= 23)) {
    gga(player, stat, effect.ability ?? null, effect.tag, effect.modifier, rt);
    return;
  }
  if (stat === 1 || stat === 6 || stat === 8 || stat === 13) {
    need(rt, 'abilityModifierBranch')(player, effect);
    return;
  }
  // 其它 stat：Debug.LogError；无状态效果。
}

/**
 * Player.gga@0x56F910(player, stat, ability, tag, modifier)（规格 §6.1）—— 技能/标签属性修正累加：
 *   if (ability != null && ability 有效):
 *     pza(+0x4E8)[ability][stat] = f32(f32(旧) + f32(modifier))     // 按技能
 *   else:
 *     pzb(+0x4F0)[stat][tag]     = f32(f32(旧) + f32(modifier))     // 按 tag
 * pza/pzb 为空 → NRE。返回值无（void）。
 * @param {object} player
 * @param {number} stat
 * @param {object|null} ability
 * @param {number} tag
 * @param {number} modifier
 * @param {object} rt
 */
export function gga(player, stat, ability, tag, modifier, rt) {
  if (ability != null && need(rt, 'isAbilityValid')(ability)) {
    const pza = player.pza;
    if (pza == null) {
      throw new TypeError('new-mechanics: gga: player.pza (+0x4E8) == null（NullReferenceException）');
    }
    let byStat = pza.get(ability);
    if (byStat == null) {
      byStat = new Map();
      pza.set(ability, byStat);
    }
    byStat.set(stat, f32(f32(byStat.get(stat) ?? 0) + f32(modifier)));
  } else {
    const pzb = player.pzb;
    if (pzb == null) {
      throw new TypeError('new-mechanics: gga: player.pzb (+0x4F0) == null（NullReferenceException）');
    }
    let byTag = pzb.get(stat);
    if (byTag == null) {
      byTag = new Map();
      pzb.set(stat, byTag);
    }
    byTag.set(tag, f32(f32(byTag.get(tag) ?? 0) + f32(modifier)));
  }
}

/**
 * Player.ggb@0x56FDD0(player, stat, ability)（规格 §6.1）—— 查询属性修正（f32）：
 *   if (ability == null || !valid) return 0.0f
 *   sum = f32(pza[ability][stat] ?? 0)
 *   foreach (st, tag, v) in pzb: if st == stat && ws(ability, tag): sum = f32(sum + f32(v))
 *   return sum
 * 注：.NET Dictionary 遍历顺序未定义；本实现按 Map 插入序累加（f32 累加次序可能造成 1ulp 差）。
 * pza/pzb 为空 → NRE（仅当走到读取处）。
 * @param {object} player
 * @param {number} stat
 * @param {object|null} ability
 * @param {object} rt
 * @returns {number} f32
 */
export function ggb(player, stat, ability, rt) {
  if (ability == null || !need(rt, 'isAbilityValid')(ability)) return 0;
  const pza = player.pza;
  if (pza == null) {
    throw new TypeError('new-mechanics: ggb: player.pza (+0x4E8) == null（NullReferenceException）');
  }
  let sum = f32(pza.get(ability)?.get(stat) ?? 0);
  const pzb = player.pzb;
  if (pzb == null) {
    throw new TypeError('new-mechanics: ggb: player.pzb (+0x4F0) == null（NullReferenceException）');
  }
  for (const [st, byTag] of pzb) {
    if (st !== stat) continue;
    for (const [tag, v] of byTag) {
      if (wsContains(ability, tag, rt)) sum = f32(sum + f32(v));
    }
  }
  return sum;
}

/**
 * EquipmentEffect_DamagePerActiveSummon.cer@0x79C930(player, effect)（规格 §6.2）：
 *   pxd(+0x360).Add((SummoningAbility, DamagePerSummon))
 * player/pxd 为空 → NRE。
 * @param {object} player
 * @param {{ summoningAbility?: object|null, damagePerSummon: number }} effect
 */
export function damagePerSummonCer(player, effect) {
  if (player == null) {
    throw new TypeError('new-mechanics: damagePerSummonCer: player == null（NullReferenceException 0x79C930）');
  }
  const pxd = player.pxd;
  if (pxd == null) {
    throw new TypeError('new-mechanics: damagePerSummonCer: player.pxd (+0x360) == null（NullReferenceException）');
  }
  pxd.push({ ability: effect.summoningAbility ?? null, perSummon: f32(effect.damagePerSummon) });
}

/**
 * EquipmentEffect_AbilityCenterDamage.cer@0x791AF0(player, effect)（规格 §6.3）：
 *   pxh(+0x380).Add((Ability, HalfAngle, DamageBonus))
 * player/pxh 为空 → NRE。
 * @param {object} player
 * @param {{ ability?: object|null, halfAngle: number, damageBonus: number }} effect
 */
export function abilityCenterDamageCer(player, effect) {
  if (player == null) {
    throw new TypeError('new-mechanics: abilityCenterDamageCer: player == null（NullReferenceException 0x791AF0）');
  }
  const pxh = player.pxh;
  if (pxh == null) {
    throw new TypeError('new-mechanics: abilityCenterDamageCer: player.pxh (+0x380) == null（NullReferenceException）');
  }
  pxh.push({
    ability: effect.ability ?? null,
    halfAngle: f32(effect.halfAngle),
    damageBonus: f32(effect.damageBonus),
  });
}

/**
 * Player.ggv@0x5722A0(player, ctx, target)（规格 §6.3）—— 中心区域增伤乘数（double）：
 *   res = 1.0
 *   if (ctx.ability 有效):
 *     foreach (ab, halfAngle, bonus) in pxh:
 *       if ab == ctx.ability && ab 有效:
 *         angle = helper 0x4ECFE0(ctx, target)         // 【未】闭合：rt.ggvAngle(ctx, target)
 *         if halfAngle >= angle: res *= (1.0 + f32(bonus))
 *   return res
 * 注：半角单位与 helper 输出口径由 rt.ggvAngle 决定；helper 0x4ECFE0 未读。
 * @param {object} player
 * @param {object} ctx
 * @param {object|null} target
 * @param {object} rt
 * @returns {number} double
 */
export function ggv(player, ctx, target, rt) {
  if (player == null) {
    throw new TypeError('new-mechanics: ggv: player == null（NullReferenceException 0x56F4B0）');
  }
  if (ctx == null) {
    throw new TypeError('new-mechanics: ggv: ctx == null（NullReferenceException 0x5722A0）');
  }
  let res = 1.0;
  const ability = ctx.ability ?? null;
  if (ability != null && need(rt, 'isAbilityValid')(ability)) {
    const pxh = player.pxh;
    if (pxh == null) {
      throw new TypeError('new-mechanics: ggv: player.pxh (+0x380) == null（NullReferenceException）');
    }
    for (const e of pxh) {
      if (e.ability !== ability || e.ability == null || !need(rt, 'isAbilityValid')(e.ability)) continue;
      const angle = need(rt, 'ggvAngle')(ctx, target);
      if (f32(e.halfAngle) >= angle) res *= 1.0 + f32(e.damageBonus);
    }
  }
  return res;
}

/**
 * EquipmentEffect_AbilityEffectOverride.cer@0x791F10(effect, player)（规格 §6.4）：
 *   effect._player(+0x30) = player; effect._count(+0x38) = 0
 *   向 [global+0xB8]+0x80 的事件注册回调（rt.registerEffectOverride(handler)）
 * 返回注册的 handler（`(eventArg, ctx) => cew(effect, ctx, rt)`），便于测试与调用方接入事件总线。
 * 注：事件类型/参数 a 的含义未定（规格 §6.4【未】）；player 为 null 不抛（cew 到写 pwp 时才 NRE）。
 * @param {object} effect
 * @param {object|null} player
 * @param {object} rt
 * @returns {Function}
 */
export function abilityEffectOverrideCer(effect, player, rt) {
  effect._player = player;
  effect._count = 0;
  const handler = (eventArg, ctx) => cew(effect, ctx, rt);
  need(rt, 'registerEffectOverride')(handler);
  return handler;
}

/**
 * EquipmentEffect_AbilityEffectOverride.cew@0x7924C0(eventArg, ctx, effect)（规格 §6.4）：
 *   caster = ctx.caster(+0x58); ability = ctx.ability(+0x10)
 *   if (caster != effect._player) return
 *   if (ability != effect.ability) return
 *   if (effect.overrideEffects == null || Count == 0) return
 *   effect._count += 1
 *   if (effect._count >= max(1, effect.castsRequired)):
 *       effect._count = 0
 *       if (effect._player == null || effect._player.pwp(+0x310) == null) → NRE
 *       effect._player.pwp[ability] = effect.overrideEffects
 * 注：写入的是同一列表引用；“下一次/本次覆盖生效时序”与清除时机未闭合（规格 §6.4【未】）。
 * @param {object} effect
 * @param {object|null} ctx
 * @param {object} rt
 */
export function cew(effect, ctx, rt) {
  const caster = ctx?.caster ?? null;
  const ability = ctx?.ability ?? null;
  if (caster !== effect._player) return;
  if (ability !== (effect.ability ?? null)) return;
  const list = effect.overrideEffects;
  if (list == null || list.length === 0) return;
  effect._count = (effect._count ?? 0) + 1;
  if (effect._count >= Math.max(1, effect.castsRequired ?? 0)) {
    effect._count = 0;
    const p = effect._player;
    if (p == null || p.pwp == null) {
      throw new TypeError('new-mechanics: cew: player.pwp (+0x310) == null（NullReferenceException 0x7924C0）');
    }
    p.pwp.set(ability, list);
  }
}

/* ------------------------------------------------------------------ *
 * U-037：DOT（bcw / bck / bcj / bcf / bcg）
 * ------------------------------------------------------------------ */

/**
 * StatModifierBehavior.bcw@0x4C12A0(this, bo, out)（规格 §4.2）—— 把状态等级换算成 StatModifier 列表：
 *   level = bo.level(+0x38)
 *   foreach m in this.modifiers:
 *     baseT = f32(m.value.base); perT = f32(m.value.perLevel)
 *     t = f32(f32(f32(max(0, level-1)) * perT) + baseT)     // 全 f32
 *     if bo.stacks(+0x34) > 1 && bo.data(+0x10) != null && bo.data.stackable(+0x21):
 *         t = f32(t * f32(bo.stacks))
 *     t = f32(t * f32(bo.nhy(+0x3C)))
 *     out.push({ stat: m.stat, type: m.type, value: t })    // StatModifier{Value=ObscuredFloat(t)}
 * 输出 StatModifier 的消费端（属性账本聚合）未闭合；本函数只产出列表。
 * @param {{ modifiers: Array<{ stat: number, type: number, value: { base: number, perLevel: number } }> }} behavior
 * @param {object} bo
 * @param {Array<{ stat: number, type: number, value: number }>} [out]
 * @returns {Array<{ stat: number, type: number, value: number }>}
 */
export function bcw(behavior, bo, out = []) {
  if (bo == null) {
    throw new TypeError('new-mechanics: bcw: bo == null（NullReferenceException 0x4C136B）');
  }
  // asm 0x4C1379：`mov ebx, dword [bo+0x38]`（int32）；0x4C13BC：`(level - 1)` 按 int32 回绕后
  // `test ecx; cmovns` → max(0, level-1)，再 cvtdq2ps 成 f32。
  const level = bo.level | 0;
  const step = (level - 1) | 0;
  const n = step < 0 ? 0 : step;
  // asm 0x4C13C6：`cmp dword [bo+0x34], 1; jle` —— stacks 为 int32，只有 >1 才进入乘层数分支。
  const stacks = bo.stacks | 0;
  for (const m of behavior.modifiers) {
    const baseT = f32(m.value.base);
    const perT = f32(m.value.perLevel);
    let t = f32(f32(f32(n) * perT) + baseT);
    if (stacks > 1) {
      if (bo.data == null) {
        throw new TypeError('new-mechanics: bcw: bo.data (+0x10) == null（NullReferenceException 0x4C14C2）');
      }
      if (bo.data.stackable) t = f32(t * f32(stacks));
    }
    t = f32(t * f32(bo.nhy));
    out.push({ stat: m.stat, type: m.type, value: f32(t) });
  }
  return out;
}

/**
 * DamageOverTimeBehavior.bck@0x4BD4D0(this, caster, msqBpy)（规格 §4.5）—— DOT 每跳基数（double）：
 *   if (caster == null || !valid(caster)) return 0.0
 *   raw       = caster.bov(0, f32(this.damagePerTick))        // 虚槽 +0x1F8，返回 long；rt.bpl
 *   typeBonus = Character.bqj(caster, this.damageType)        // children.bqj
 *   s62       = bau(62, caster.stat(62))
 *   return (typeBonus + s62) * (double(trunc(raw)) * msqBpy)
 * bck 只调用 rt.bpl / rt.stat / rt.isCharacterValid；bov 的缩放语义在 caster 实现内。
 * @param {{ damagePerTick: number, damageType: number }} behavior
 * @param {object|null} caster
 * @param {number} msqBpy double
 * @param {object} rt
 * @returns {number} double
 */
export function bck(behavior, caster, msqBpy, rt) {
  if (caster == null || !need(rt, 'isCharacterValid')(caster)) return 0.0;
  const raw = toInt64(need(rt, 'bpl')(caster, 0, f32(behavior.damagePerTick)));
  const typeBonus = bqj(caster, behavior.damageType, rt);
  const s62 = bau(62, need(rt, 'stat')(caster, 62));
  return (typeBonus + s62) * (raw * msqBpy);
}

/**
 * DamageOverTimeBehavior.bcj@0x4BD240(this, bo, target, critOut, d)（规格 §4.6）—— DOT 暴击判定与增伤因子：
 *   canCrit = d || this.canCrit(+0x18)
 *   crit = false
 *   if (canCrit):
 *     if (bo == null) → NRE 0x4BD4BF
 *     caster = bo.caster(+0x40)
 *     if (caster != null && valid(caster)):
 *       r = Random.value(); p = f32(Character.bqg(caster, target, null)); crit = p > r
 *   if (!crit) return { crit: false, factor: 1.0 }
 *   caster = bo.caster（为空 → NRE 0x4BD4BF）
 *   critMult = f32(bau(5, caster.stat(5)))
 *   if (caster 是 Player): critMult = f32(critMult + f32(Player.ggg(caster, target)))
 *   if (target == null) → NRE 0x4BD4BF
 *   dr   = f32(bau(60, target.stat(60)))
 *   mult = f32(f32(1.0f - max(0.0f, dr)) * critMult)      // 全 f32；maxss(0, dr) → NaN 透传
 *   return { crit: true, factor: 1.0 + double(mult) }
 * 调用处（bcg）传 d=false；Hydra 毒 CanCrit=false ⇒ 恒不暴击。
 * @param {{ canCrit?: boolean, damageType?: number }} behavior
 * @param {object|null} bo
 * @param {object|null} target
 * @param {boolean} d
 * @param {object} rt
 * @returns {{ crit: boolean, factor: number }}
 */
export function bcj(behavior, bo, target, d, rt) {
  const canCrit = Boolean(d) || Boolean(behavior.canCrit);
  let crit = false;
  if (canCrit) {
    if (bo == null) {
      throw new TypeError('new-mechanics: bcj: bo == null（NullReferenceException 0x4BD4BF）');
    }
    const caster = bo.caster ?? null;
    if (caster != null && need(rt, 'isCharacterValid')(caster)) {
      const r = f32(need(rt, 'randomValue')());
      const p = f32(need(rt, 'bqg')(caster, target, null));
      crit = p > r;
    }
  }
  if (!crit) return { crit: false, factor: 1.0 };

  if (bo == null) {
    throw new TypeError('new-mechanics: bcj: bo == null（NullReferenceException 0x4BD4BF）');
  }
  const caster = bo.caster ?? null;
  if (caster == null) {
    throw new TypeError('new-mechanics: bcj: caster == null（NullReferenceException 0x4BD4BF）');
  }
  let critMult = f32(bau(5, need(rt, 'stat')(caster, 5)));
  if (isPlayer(caster)) {
    critMult = f32(critMult + f32(need(rt, 'ggg')(caster, target)));
  }
  if (target == null) {
    throw new TypeError('new-mechanics: bcj: target == null（NullReferenceException 0x4BD4BF）');
  }
  const dr = f32(bau(60, need(rt, 'stat')(target, 60)));
  const reduced = f32(1.0 - Math.max(0.0, dr));
  const mult = f32(reduced * critMult);
  return { crit: true, factor: 1.0 + mult };
}

/**
 * DamageOverTimeBehavior.bcf@0x4BC500(this, bo, ctx, target)（规格 §4.3）—— 施加 / 重应用 DOT：
 *   if (ctx == null) → NRE 0x4BC8D3
 *   level = toInt32(c.vw(ctx))                               // 新 c.vw@0x4A0D30（children.vw；第二参=0）
 *   msqD  = double(f32(ctx.msq(+0x8C)))
 *   ability = ctx.ability(+0x10); caster = ctx.caster(+0x58)
 *   bpy = (ability 有效 && caster 有效) ? double(ctx.caster.bpy(ability)) : 1.0
 *           // vtable+0x238；按 double 返回（rt.bpy），不 f32 化（asm 0x4BC6E7 mulsd）
 *   msqBpy = msqD * bpy
 *   newDmg = bck(this, caster, msqBpy)
 *   if (bo == null) → NRE 0x4BC8D3
 *   dur = f32(bld(bo.data, level, caster, false))
 *   mode = this.reapplyMode(+0x1C)
 *   mode 0: if (newDmg < old) return; bo.damage = newDmg; bo.level = level;
 *           bkm(bo, ctx); bkn(bo, dur); return
 *   mode 1: oldRem = f32(blf(bo.data, bo.caster, false)); newRem = f32(blf(bo.data, caster, false))
 *           wOld = oldRem > 0 ? bo.duration / oldRem : 1.0
 *           wNew = newRem > 0 ? f32(dur / newRem) : 1.0
 *           num = wOld*oldDmg + wNew*newDmg; if (wNew > 0) num /= wNew; bo.damage = num; → tail
 *   mode 2: bo.damage = MathMax(oldDmg, newDmg)（old>new 或 old=NaN 保旧，否则取新）
 *           bo.stacks = min(bo.stacks + 1, ble(bo.data, caster, false)); → tail
 *   tail（仅 mode 1/2）：bo.level = level; bkm(bo, ctx); bo.field28 = dur; bo.duration = dur;
 *           if (bo.category == 1 || == 2): bo.field20 = double(bla()) + double(dur)
 *   其它 mode：直接返回（bck / bld 仍已被调用）
 * @param {{ reapplyMode: number }} behavior
 * @param {object|null} bo
 * @param {object|null} ctx
 * @param {object|null} target 未使用（接口占位）
 * @param {object} rt
 */
export function bcf(behavior, bo, ctx, target, rt) {
  if (ctx == null) {
    throw new TypeError('new-mechanics: bcf: ctx == null（NullReferenceException 0x4BC8D3）');
  }
  const level = toInt32(vw(ctx, rt));
  const msqD = Number(f32(ctx.msq));
  const ability = ctx.ability ?? null;
  const caster = ctx.caster ?? null;
  let bpy = 1.0;
  if (ability != null && need(rt, 'isAbilityValid')(ability)
      && caster != null && need(rt, 'isCharacterValid')(caster)) {
    bpy = need(rt, 'bpy')(caster, ability);
  }
  const msqBpy = msqD * bpy;
  const newDmg = bck(behavior, caster, msqBpy, rt);
  if (bo == null) {
    throw new TypeError('new-mechanics: bcf: bo == null（NullReferenceException 0x4BC8D3）');
  }
  const dur = f32(need(rt, 'bld')(bo.data, level, caster, false));
  const mode = behavior.reapplyMode;
  const oldDmg = bo.damage;

  if (mode === 0) {
    if (!(newDmg >= oldDmg)) return;
    bo.damage = newDmg;
    bo.level = level;
    need(rt, 'bkm')(bo, ctx);
    need(rt, 'bkn')(bo, dur);
    return;
  }
  if (mode === 1) {
    const oldRem = f32(need(rt, 'blf')(bo.data, bo.caster ?? null, false));
    const newRem = f32(need(rt, 'blf')(bo.data, caster, false));
    const wOld = oldRem > 0 ? bo.duration / oldRem : 1.0;
    const wNew = newRem > 0 ? f32(f32(dur) / newRem) : 1.0;
    let num = wOld * oldDmg + wNew * newDmg;
    if (wNew > 0) num /= wNew;
    bo.damage = num;
    // fallthrough to tail
  } else if (mode === 2) {
    bo.damage = mathMaxDouble(oldDmg, newDmg);
    const maxStacks = need(rt, 'ble')(bo.data, caster, false);
    bo.stacks = Math.min(bo.stacks + 1, maxStacks);
    // fallthrough to tail
  } else {
    return;
  }

  bo.level = level;
  need(rt, 'bkm')(bo, ctx);
  bo.field28 = dur;
  bo.duration = dur;
  if (bo.category === 1 || bo.category === 2) {
    bo.field20 = need(rt, 'bla')() + dur;
  }
}

/**
 * DamageOverTimeBehavior.bcg@0x4BC8E0(this, bo, target)（规格 §4.4）—— 每跳结算（void；返回 hit 供追踪）：
 *   if (target == null || !valid(target) || target.dead(+0x128) != 0) return
 *   if (bo == null) → NRE 0x4BCCBD
 *   caster = bo.caster(+0x40); dmg = bo.damage(+0x60)
 *   if (caster != null && valid(caster)): dmg *= caster.bqk(target, null, this.damageType)   // 虚槽 +0x228
 *   if (bo.stacks(+0x34) > 1): dmg *= double(bo.stacks)      // asm: cmp 1 / jle skip
 *   dmg *= double(f32(bo.nhy(+0x3C)))
 *   { crit, factor } = bcj(this, bo, target, false); dmg *= factor
 *   dmgInt = cvttsd2si(Math.Round(dmg))                      // 银行家舍入
 *   level = (caster 有效) ? hitLevel(caster) : 1
 *   hit = { damage: dmgInt, crit, damageType: this.damageType, level, isDirect: false,
 *           caster: bo.caster（原值，含无效）, ability: null, source: bo.data, suppressTargetHitVFX: false }
 *   bqa(target, hit)                                         // rt.bqa（受击转发器）；忽略返回值
 *   if (rt.notifyDotObserver) rt.notifyDotObserver({ target, source: bo.data, caster, dmgInt, level,
 *                                                    damageType })
 * 注：游戏内观察者（[global+0xB8]+0x20）为空时 NRE；此处做成可选观察钩子，不参与数值。
 * @param {{ damageType: number, canCrit?: boolean }} behavior
 * @param {object|null} bo
 * @param {object|null} target
 * @param {object} rt
 * @returns {object|null} hit（提前返回时为 null）
 */
export function bcg(behavior, bo, target, rt) {
  if (target == null || !need(rt, 'isCharacterValid')(target)) return null;
  if (target.dead) return null;
  if (bo == null) {
    throw new TypeError('new-mechanics: bcg: bo == null（NullReferenceException 0x4BCCBD）');
  }
  const caster = bo.caster ?? null;
  let dmg = bo.damage;
  if (caster != null && need(rt, 'isCharacterValid')(caster)) {
    dmg *= need(rt, 'bqk')(caster, target, null, behavior.damageType);
  }
  // asm 0x4BCAD1：`cmp dword [bo+0x34], 1; jle` —— int32 stacks，仅 >1 时乘层数（cvtdq2pd）。
  const stacks = bo.stacks | 0;
  if (stacks > 1) dmg *= stacks;
  dmg *= f32(bo.nhy);
  const { crit, factor } = bcj(behavior, bo, target, false, rt);
  dmg *= factor;
  const dmgInt = toInt64(roundHalfEven(dmg));
  let casterValid = false;
  if (caster != null && need(rt, 'isCharacterValid')(caster)) casterValid = true;
  const level = casterValid ? need(rt, 'hitLevel')(caster) : 1;
  const damageType = behavior.damageType;
  const hit = {
    damage: dmgInt,
    crit,
    damageType,
    level,
    isDirect: false,
    caster,
    ability: null,
    source: bo.data,
    suppressTargetHitVFX: false,
  };
  need(rt, 'bqa')(target, hit);
  if (typeof rt?.notifyDotObserver === 'function') {
    rt.notifyDotObserver({ target, source: bo.data, caster, dmgInt, level, damageType });
  }
  return hit;
}
