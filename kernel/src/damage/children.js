import { f32 } from '../math.js';

/**
 * DamageEffect.wl 首发闭式内的子函数层（Character / Player / c 的方法）。
 *
 * 版本锚点（2026-12-31 重锚）：注释中的符号名与 RVA 以新构建（SHA ac597e35…）为准；
 * 旧 1.0.5 名仅在括号内作历史对照（例如 bau←baf、bqj←bpu、bqo←bpz、bqn←bpy、bqg←bpr、
 * bpu←bpf、bpg←boq、gbd←fxd、gak←fwk、bpl←bov、vq←vb、vx←vi、vy←vj、vu←vf、vw←vh、
 * wf←vq、wb←vm、ggy←gcu、wc←vn）。逐函数重锚见 docs/recon/rebuild-wl.md §1，逐函数规格见
 * docs/specs/wl-children.md（§1–§10）；rt 回调键名同步改为新名，不保留旧名。
 * 新旧语义按 FuncIdentity 逐条复核为 0 变化；个别旧规格的简化描述按新反汇编取实（见各函数注）。
 *
 * 与 `wl.js` 同一分工：控制流、门控、算术顺序、f32/f64 落点、取整/截断都在本模块；
 * 跨函数或尚未闭合的值通过 `rt`（runtime）回调注入。缺必要回调时直接抛错，不伪造值。
 *
 * ## 对象形状（调用方适配）
 * - Character / Player：`{ isPlayer?, isEnemy?, controller, ... }`；`isEnemy` 也可由
 *   `rt.isEnemy(obj)` 提供。有效性走 `rt.isCharacterValid`（[+0x10]!=0）。
 * - AbilityData：`{ tags?: number[], inheritsBuffsFrom?: AbilityData|null, ... }`。
 *   `tags` 对应 `AbilityData.Tags`（+0x28）；`inheritsBuffsFrom` 对应 +0x30。
 * - ctx（AbilityContext，等价于 wl.js 的 ctx 再加 caster）：
 *   `{ caster, ability, parent, msp?, msu?, mtc? }`
 *   - `caster` = c.msg（+0x58；也是 c.vy 的 c.msh 同字段）
 *   - `ability` = c.msa（+0x10）
 *   - `parent` = c+0x18（Cast）：`{ caster, ability, msp, msw, msz, mta, ... }`
 *     其中 parent.caster=parent.msg（+0x58）、parent.ability=parent.msa（+0x10）、
 *     parent.msp=+0x89、parent.msw=+0xAC、parent.msz=+0xC0、parent.mta=+0xC4。
 *   - `msp`=c+0x89；`msu`=c+0xA4；`mtc`=c+0xD0 Nullable<int>：`null`（无值）或
 *     `{ hasValue: boolean, value: number }`。
 * - Player 额外字段（+0x400 起等为 2026-12-31 重锚新偏移）：`controller`=+0x130；
 *   `pxx`=+0x400 `Map<tag, float>`；`pyp`=+0x490 `Map<ability, float>`；
 *   `pza`=+0x4E8 `Map<ability, Map<stat, float>>`（游戏内为
 *   `Dictionary<(ModifiedStat, AbilityData), float>`；本模块按 wl-children §10.1 采用以
 *   ability 为外键的嵌套 Map，ggy 查 `pza.get(d).get(c)`）；`pzb`=+0x4F0（bqo 链不直接读）；
 *   `pwu`=+0x338 float；`nkv`=+0x120 long（旧 nej）。
 * - Enemy 额外字段：`encounterType`=+0x1CC（int，bpu 用）；`isEncounterBoss`=+0x1D0（bool）。
 *
 * ## rt 回调（新名；未闭合的整函数一律留在 rt）
 * 基础：
 *   stat(character, statId) -> number           Character.stat(StatType) 虚方法，double
 *   isCharacterValid(obj) -> boolean            [+0x10]!=0
 *   isAbilityValid(ability) -> boolean          AbilityData [+0x10]!=0
 *   isEnemy(obj) -> boolean                     可选；缺省回退 obj.isEnemy === true
 *   ws(ability, tag) -> boolean                 可选；AbilityData.ws(tag)=Tags.Contains(tag)，
 *                                               缺省回退 ability.tags.includes(tag)；Tags 为 null 时抛错（NRE）
 * -- c.vw --
 *   gfk(player, ability) -> int                 Player.gfk（内部 gbg/bfj 未闭合）
 *   isAbilityBookValid() -> boolean             c.vw 的 0x4c00a0() 单例门控：
 *                                               S = [[global+0xB8]] 非空且 [S+0x10]!=0
 * -- Player.gak / bpl --
 *   gak(player) -> double                       Player.gak；缺省时若提供 fzh 则用本地 gak()
 *   fzh(player) -> int                          Player.fzh（模式 0 射击 / 1 法术 / 2 其它；其余回落 1.0）
 * -- c.wf / wc --
 *   randomValue() -> number                     UnityEngine.Random.value（f32）
 *   ghu(player, ability) -> float               Player.ghu
 *   ggb(player, stat, ability) -> float         Player.ggb（内部未闭合；wb 以 22、bqo 以 2、wc 以 23 调用）
 *   ggg(player, target) -> float                Player.ggg（内部谓词未闭合）
 *   blx(controller, character) -> float         StatusEffectController.blx；bqg 以 target.controller 与 caster 调用
 *   bqh(caster, target, ability) -> float       Player.bqh（仅 Player 覆写；基类恒 0，非 Player 不调用本回调）
 *   bpu(target) -> boolean                      可选；缺省按 Character/Enemy.bpu 语义计算
 * -- Character.bqn / Player.bqo --
 *   blw(controller, ability) -> double          StatusEffectController.blw（未闭合）
 * -- c.wb --
 *   ggb / stat / isAbilityValid 同上
 * 门控短路时不会多调回调；单测断言调用序列。
 */

const INT64_MIN = -9223372036854775808; // -2^63；cvttsd2si 溢出/NaN 的落点
const RANDOM_CRIT_FALLBACK = 1.5; // 新构建 0x3763b58（旧 0x373a…）；c.wf 的 caster 空/无效回退

function need(rt, name) {
  const fn = rt?.[name];
  if (typeof fn !== 'function') {
    throw new TypeError(`children: rt.${name} 是必需回调（缺失则不伪造值）`);
  }
  return fn;
}

/** x86 `cvttsd2si r64, xmm`：NaN/越界得 0x8000000000000000（= -2^63），否则向零截断。 */
function toInt64(x) {
  if (Number.isNaN(x) || x >= 9223372036854775808 || x < -9223372036854775808) {
    return INT64_MIN;
  }
  return Math.trunc(x);
}

function isPlayer(obj) {
  return obj != null && obj.isPlayer === true;
}

function isEnemy(obj, rt) {
  if (obj == null) return false;
  if (typeof rt?.isEnemy === 'function') return rt.isEnemy(obj) === true;
  return obj.isEnemy === true;
}

/**
 * AbilityData.ws(tag)：`Tags.Contains(tag)`（@0x4a2500；bqn 以虚调 0x4a2500 调它）。
 * `rt.ws` 存在时以回调为准；否则直接读 `ability.tags`（Tags +0x28 为 null 时抛 NRE，
 * 地址由调用点传入：bqn=0x4a257d、bqo 内联=0x573ea8）。
 */
function wsContains(ability, tag, rt, nreAt) {
  if (typeof rt?.ws === 'function') return rt.ws(ability, tag) === true;
  if (ability?.tags == null) {
    throw new TypeError(`children: AbilityData.ws: Tags (+0x28) == null（NullReferenceException ${nreAt}）`);
  }
  return ability.tags.includes(tag);
}

/* ------------------------------------------------------------------ *
 * 属性上限：bk.bas / bk.bau（旧 bj.bad / bj.baf）
 * ------------------------------------------------------------------ */

/**
 * bk.bas(int stat) @0x4b96a0（旧 bj.bad @0x4b81c0）—— 属性上限表（double）。未列出的属性上限为 +inf。
 * 跳转表 0x4b9710（旧 0x4b8230，12 项，索引 stat-49）：49→0.9；50→+inf；51–55→0.9；
 * 56–59→+inf；60→1.0。另：<=22 分支里 4/22/37→0.85、4/22 其余→+inf、13→0.8；
 * 37 之后 40→0.9、64→0.9。新构建常量：0x3763be0=0.8、0x3763be8=0.85、
 * 0x3763bf0=0.9、0x3763c08=1.0、0x3764070=+inf（旧 0x373c8c8/…/0x373cd50；值不变，
 * wl-children §10.3 复核）。
 * @param {number} statId
 * @returns {number} double
 */
export function bas(statId) {
  switch (statId) {
    case 4:
    case 22:
    case 37:
      return 0.85;
    case 13:
      return 0.8;
    case 40:
    case 49:
    case 51:
    case 52:
    case 53:
    case 54:
    case 55:
    case 64:
      return 0.9;
    case 60:
      return 1.0;
    default:
      return Infinity;
  }
}

/**
 * bk.bau(int stat, double v) @0x4b9770（旧 bj.baf @0x4b8290）—— 属性值 + 上限钳制。
 * cap = bas(stat)；`cap > v` → 返回 v；否则 v 为 NaN → 返回 NaN；否则返回 cap。
 * 等价于 min(v, cap) 且 NaN 透传（+inf 会被钳到 cap；-inf 原样返回）。
 * @param {number} statId
 * @param {number} value
 * @returns {number}
 */
export function bau(statId, value) {
  const cap = bas(statId);
  if (cap > value) return value;
  if (Number.isNaN(value)) return value;
  return cap;
}

/* ------------------------------------------------------------------ *
 * Character.bqj / bpg / Player.gbd / gak / bpl
 * ------------------------------------------------------------------ */

/**
 * bqj 的索引表：DamageType 0..5 → StatType [23,24,25,26,27,28]；其它（含负数/越界）→ 23。
 * @param {number} damageType
 * @returns {number}
 */
export function bpuIndex(damageType) {
  if (damageType >= 0 && damageType <= 5) return 23 + damageType;
  return 23;
}

/**
 * Character.bqj(int a) @0x6a1d20（旧 Character.bpu @0x697fa0）—— 伤害倍率基础项（double）。
 * `i = bpuIndex(a)`；`x = bau(i, this.stat(i))`；`y = bau(65, this.stat(65))`；
 * 返回 `(x + 1.0) + y`（double）。stat 为虚调用：先 stat(i)，后 stat(65)。
 * @param {object} character
 * @param {number} damageType
 * @param {object} rt
 * @returns {number}
 */
export function bqj(character, damageType, rt) {
  const stat = need(rt, 'stat');
  const idx = bpuIndex(damageType);
  const x = bau(idx, stat(character, idx));
  const y = bau(65, stat(character, 65));
  return (x + 1.0) + y;
}

/**
 * Character.bpg() @0x6a0a60（旧 Character.boq @0x696cf0）—— 暴击伤害加成（float）：`(float)bau(5, this.stat(5))`。
 * @param {object} character
 * @param {object} rt
 * @returns {number} f32
 */
export function bpg(character, rt) {
  const stat = need(rt, 'stat');
  return f32(bau(5, stat(character, 5)));
}

/**
 * Player.gbd() @0x5629c0（旧 Player.fxd @0x557260）—— 荆棘基数（long）：`trunc_i64(bau(39, this.stat(39)))`。
 * @param {object} player
 * @param {object} rt
 * @returns {number} int64 值（JS number；溢出/NaN 按 cvttsd2si 得 -2^63）
 */
export function gbd(player, rt) {
  const stat = need(rt, 'stat');
  return toInt64(bau(39, stat(player, 39)));
}

/**
 * Player.gak() @0x562320（旧 Player.fwk @0x556bc0）—— 模式倍率（double）。
 * `i = fzh(player)`；i∈{0,1,2} 时 `bau(i, stat(i)) / 100.0 + 1.0`，其它 `0 / 100.0 + 1.0`。
 * 全 double（divsd/addsd），不是 f32。
 * @param {object} player
 * @param {object} rt  需要 rt.fzh；stat 仅在 i∈{0,1,2} 时需要
 * @returns {number}
 */
export function gak(player, rt) {
  const i = need(rt, 'fzh')(player);
  let v = 0;
  if (i === 0 || i === 1 || i === 2) {
    v = bau(i, need(rt, 'stat')(player, i));
  }
  return v / 100.0 + 1.0;
}

/**
 * Player.bpl(long baseDamage, float scaling) @0x5778a0（旧 Player.bov @0x56bfd0）—— 基伤结果（long）。
 * 展开（按指令顺序）：
 *   t20 = (double)trunc_i64(bau(20, stat(20)))
 *   s   = bau(3, stat(3)) + t20                        // double
 *   r   = gak * (f32(scaling) * s + (double)baseDamage) // double，最后 cvttsd2si
 * 即 `gak * (BaseDamage + base * (bau3 + trunc(bau20)))`，全程 double 中间，末尾向零截断。
 * @param {object} player
 * @param {number} baseDamage  long（BaseDamage）
 * @param {number} base        f32（c.mst + AttackScaling.bah(level)）
 * @param {object} rt
 * @returns {number} long
 */
export function bpl(player, baseDamage, base, rt) {
  const stat = need(rt, 'stat');
  const b20 = toInt64(bau(20, stat(player, 20)));
  const b3 = bau(3, stat(player, 3));
  let gakValue;
  if (typeof rt?.gak === 'function') {
    gakValue = rt.gak(player);
  } else if (typeof rt?.fzh === 'function') {
    gakValue = gak(player, rt);
  } else {
    throw new TypeError('children: bpl 需要 rt.gak(player)（或 rt.fzh 以本地计算 Player.gak）');
  }
  const s = b3 + b20;
  const base32 = f32(base);
  const r = gakValue * (base32 * s + baseDamage);
  return toInt64(r);
}

/* ------------------------------------------------------------------ *
 * c 的谓词 / 选择器：c.vq / c.vx / c.vy / c.vu / c.vw
 * ------------------------------------------------------------------ */

/**
 * c.vq() @0x4a0750（旧 c.vb @0x49f270）—— “同一施法链”谓词。
 * `c.msg` 必须是非空 Player（仅类型检查）；`parent=[c+0x18]` 必须非空（否则 NRE 0x4a0a52）。
 * `c.msg` 与 `parent.msg` 按 UnityEngine.Object == 语义相等（parent.msg 为空时要求
 * `c.msg` 无效 `[+0x10]==0`）；随后 `c.msa` 必须非空且有效，且与 `parent.msa` 相等
 * （parent.msa 为空 → false，此时汇编会再查一次 c.msa 有效性）。
 * @param {object} ctx
 * @param {object} rt
 * @returns {boolean}
 */
export function vq(ctx, rt) {
  const caster = ctx?.caster ?? null;
  if (!isPlayer(caster)) return false;
  const parent = ctx.parent;
  if (parent == null) {
    throw new TypeError('children: vq: parent (c+0x18) == null（NullReferenceException 0x4a0a52）');
  }
  const pMsg = parent.caster ?? null;
  let msgEq;
  if (pMsg != null) {
    msgEq = caster === pMsg;
  } else {
    msgEq = !need(rt, 'isCharacterValid')(caster);
  }
  if (!msgEq) return false;

  const ability = ctx.ability ?? null;
  if (ability == null) return false;
  const isValidAbility = need(rt, 'isAbilityValid');
  if (!isValidAbility(ability)) return false;
  const pAbility = parent.ability ?? null;
  if (pAbility != null) return ability === pAbility;
  // parent.msa 为空：asm 再看 c.msa 是否有效（此处必为有效）→ false。
  return !isValidAbility(ability);
}

/**
 * c.vx() @0x4a0fb0（旧 c.vi @0x49fad0）—— 把 `c.msg` 转成 Player：仅 `c.msg is Player`（不检查 [+0x10]）。
 * @param {object} ctx
 * @returns {object|null}
 */
export function vx(ctx) {
  const caster = ctx?.caster ?? null;
  return isPlayer(caster) ? caster : null;
}

/**
 * c.vy() @0x4a1030（旧 c.vj @0x49fb50）—— 把 `c.msg`/`c.msh`（同 +0x58 字段）转成 Enemy：仅类型检查，
 * 不检查 [+0x10]。
 * @param {object} ctx
 * @param {object} rt
 * @returns {object|null}
 */
export function vy(ctx, rt) {
  const candidate = ctx?.caster ?? null;
  return isEnemy(candidate, rt) ? candidate : null;
}

/**
 * c.vu() @0x4a0c50（旧 c.vf @0x49f770）—— 直接命中额外乘区（float）。
 * `vq() && !c.msp` → `parent` 非空时看 `!parent.msp` → `(float)parent.mta`；否则 `1.0f`。
 * 因先调 vq，parent==null 在 vq 内先抛 NRE（0x4a0a52）；parent 判空（0x4a0ca0）保留以备非 Player 路径。
 * @param {object} ctx
 * @param {object} rt
 * @returns {number} f32
 */
export function vu(ctx, rt) {
  if (!vq(ctx, rt)) return f32(1.0);
  if (ctx.msp) return f32(1.0);
  const parent = ctx.parent;
  if (parent == null) {
    throw new TypeError('children: vu: parent == null（NullReferenceException 0x4a0ca0）');
  }
  if (parent.msp) return f32(1.0);
  return f32(parent.mta);
}

/**
 * c.vw() @0x4a0d30（旧 c.vh @0x49f850）—— 等级来源（int）。
 * 1) `c.mtc.HasValue`（+0xD0）→ 返回 `c.mtc.Value`（+0xD4），不再访问其它。
 * 2) 否则依次：`c.vx()` 为空 → 1；`c.vx()` 无效 → 1；`c.msa` 为空/无效 → 1；
 *    `0x4c00a0()` 单例 S 为空/无效（`rt.isAbilityBookValid()`）→ 1；
 *    再取 `c.vx()`（为空则 NRE 0x4a0f9e）→ `Player.gfk(player, c.msa)`（`rt.gfk`）。
 * @param {object} ctx
 * @param {object} rt
 * @returns {number} int
 */
export function vw(ctx, rt) {
  const mtc = ctx?.mtc ?? null;
  if (mtc != null && mtc.hasValue) return mtc.value;
  const player1 = vx(ctx);
  if (player1 == null) return 1;
  if (!need(rt, 'isCharacterValid')(player1)) return 1;
  const ability = ctx.ability ?? null;
  if (ability == null) return 1;
  if (!need(rt, 'isAbilityValid')(ability)) return 1;
  if (!need(rt, 'isAbilityBookValid')()) return 1;
  const player2 = vx(ctx);
  if (player2 == null) {
    throw new TypeError('children: vw: vx() == null（NullReferenceException 0x4a0f9e）');
  }
  return need(rt, 'gfk')(player2, ability);
}

/* ------------------------------------------------------------------ *
 * c.wf / c.wb
 * ------------------------------------------------------------------ */

/**
 * Unity UnityEngine.Object == 语义（AbilityData）：
 * 双方 null → true；一方 null → 另一方无效 `[+0x10]==0` 则相等；双方非空 → 裸引用相等。
 * 游戏里是内联展开（wf 0x4a1b81 起、bqo 0x573d… 各一份）；这里收敛为一个语义等价函数。
 */
function abilityRefEq(a, b, rt) {
  const aNull = a == null;
  const bNull = b == null;
  if (aNull && bNull) return true;
  if (aNull) return !need(rt, 'isAbilityValid')(b);
  if (bNull) return !need(rt, 'isAbilityValid')(a);
  return a === b;
}

/**
 * c.wf(AbilityData a) @0x4a19f0（旧 c.vq @0x4a0510）—— 暴击倍率基项（float）。
 * - `c.msg` 为空或无效 → 1.5f（常量 0x3763b58）；
 * - `m = (float)bau(5, caster.stat(5))`；
 * - 若 `a` 与 `c.msa` 按 Unity == 相等 → `m += c.msu`（+0xa4）；
 *   等价矩阵：双方 null、一方 null 另一方无效、同一对象 → 加；其余不加。
 * - 若 `c.msg is Player` 且 `a` 非空有效 → `m += Player.ghu(player, a)`（`rt.ghu`）；
 * 所有加法 `addss`（f32）。汇编里的 0x4a1d06 NRE 只出现在双方 null 的分支之后（不可达）。
 * 注意：c.wc 调用时传 `a = c.msa`，所以 msu 恒被加入，ghu 以 c.msa 有效为门。
 * @param {object} ctx
 * @param {object|null} ability
 * @param {object} rt
 * @returns {number} f32
 */
export function wf(ctx, ability, rt) {
  const caster = ctx?.caster ?? null;
  if (caster == null) return f32(RANDOM_CRIT_FALLBACK);
  if (!need(rt, 'isCharacterValid')(caster)) return f32(RANDOM_CRIT_FALLBACK);
  let m = f32(bau(5, need(rt, 'stat')(caster, 5)));
  const same = abilityRefEq(ctx.ability ?? null, ability ?? null, rt);
  m = f32(m + (same ? f32(ctx.msu ?? 0) : 0));
  if (isPlayer(caster) && ability != null && need(rt, 'isAbilityValid')(ability)) {
    m = f32(m + f32(need(rt, 'ghu')(caster, ability)));
  }
  return m;
}

/**
 * c.wb(DamageType a) @0x4a1430（旧 c.vm @0x49ff50）—— 伤害类型倍率（double）。
 * - `c.msg` 为空 → NRE 0x4a15f0；
 * - `s = caster.bqj(a)`；
 * - 若 `a == 5 (Arcane)` 且 caster 是 Player 且 `c.msa` 有效：
 *   `g = (float)Player.ggb(caster, 22, c.msa)`；`g != 0`（NaN 也进入）时
 *   `s += bau(28, caster.stat(28)) * (double)g`；返回 s（double 落点）。
 * @param {object} ctx
 * @param {number} damageType
 * @param {object} rt
 * @returns {number} double
 */
export function wb(ctx, damageType, rt) {
  const caster = ctx?.caster ?? null;
  if (caster == null) {
    throw new TypeError('children: wb: c.msg == null（NullReferenceException 0x4a15f0）');
  }
  let s = bqj(caster, damageType, rt);
  if (damageType === 5 && isPlayer(caster)) {
    const ability = ctx.ability ?? null;
    if (ability != null && need(rt, 'isAbilityValid')(ability)) {
      const g = f32(need(rt, 'ggb')(caster, 22, ability));
      if (g !== 0) {
        s += bau(28, need(rt, 'stat')(caster, 28)) * g;
      }
    }
  }
  return s;
}

/* ------------------------------------------------------------------ *
 * Player.ggy / Player.bqo / Character.bqo / Character.bqn
 * ------------------------------------------------------------------ */

/**
 * Player.ggy(Player this, AbilityData a, Dictionary pyp, int c) @0x573ec0（旧 Player.gcu @0x5685f0）
 * —— 继承技能修正（float）。
 * `d = a.InheritsBuffsFrom`（+0x30）；若 d 非空且有效 → `pza[(c,d)] + pyp[d]`（addss），否则 0。
 * 顺序：a 空 → NRE 0x574117；d 空/无效 → 0（不读任何表）；pyp 空 → NRE 0x574123；
 * pza 空 → NRE 0x574123。`b` 参数即 player.pyp（bqo 传 +0x490）。
 * @param {object} player
 * @param {object} ability
 * @param {number} modifiedStat  ModifiedStat 枚举（Player.bqo 传 2 = Damage）
 * @param {object} rt
 * @returns {number} f32
 */
export function ggy(player, ability, modifiedStat, rt) {
  if (ability == null) {
    throw new TypeError('children: ggy: ability == null（NullReferenceException 0x574117）');
  }
  const d = ability.inheritsBuffsFrom ?? null;
  if (d == null) return 0;
  if (!need(rt, 'isAbilityValid')(d)) return 0;
  const pyp = player.pyp;
  if (pyp == null) {
    throw new TypeError('children: ggy: player.pyp (+0x490) == null（NullReferenceException 0x574123）');
  }
  const pza = player.pza;
  if (pza == null) {
    throw new TypeError('children: ggy: player.pza (+0x4E8) == null（NullReferenceException 0x574123）');
  }
  const x = f32(pyp.get(d) ?? 0);
  const y = f32(pza.get(d)?.get(modifiedStat) ?? 0);
  return f32(y + x);
}

/**
 * Player.bqo(AbilityData a) @0x573b10（旧 Player.bpz @0x568240）—— 技能伤害修正（float），全 f32。
 * 按 0x573b10 指令顺序（新构建把 pxx/pyp/pza/pwu/nkv 重锚到新偏移）：
 *   s = 0f
 *   for (tag, v) in player.pxx (+0x400):
 *       [每项先查 ability 非空（NRE 0x573eae）；a.Tags.Contains(tag)（Tags 空 NRE 0x573ea8）]
 *       命中 → s += v
 *   s += player.pyp.get(a) ?? 0            // pyp +0x490 空 → NRE 0x573ea2
 *   s  = player.ggy(a, pyp, 2) + s
 *   cap64 = trunc_i64(bau(14, stat(14)));  r = 0
 *   if cap64 > 0: raw = f32(player.nkv) / f32(cap64); r = raw<0 ? 0 : raw>1 ? 1 : raw
 *   s  = (r * f32(player.pwu)) + s          // pwu +0x338
 *   s  = Player.ggb(player, 2, a) + s
 * 其中 ggy 已闭合（table 形状见模块头），写入 s 的顺序按 `addss` 逐次 f32。
 * 注：`playerBpz` 名沿用 wl-children §10.1 的导出清单（L594）；实现即 Player.bqo。
 * @param {object} player
 * @param {object} ability
 * @param {object} rt
 * @returns {number} f32
 */
export function playerBpz(player, ability, rt) {
  const pxx = player.pxx;
  if (pxx == null) {
    throw new TypeError('children: Player.bqo: player.pxx (+0x400) == null（NullReferenceException 0x573ea2）');
  }
  let s = 0;
  for (const [tag, v] of pxx) {
    // asm：循环体每项先 `test rdi,rdi; je 0x573eae`，再取 [ability+0x28]
    if (ability == null) {
      throw new TypeError('children: Player.bqo: ability == null（NullReferenceException 0x573eae）');
    }
    if (wsContains(ability, tag, rt, '0x573ea8')) s = f32(s + f32(v));
  }
  const pyp = player.pyp;
  if (pyp == null) {
    throw new TypeError('children: Player.bqo: player.pyp (+0x490) == null（NullReferenceException 0x573ea2）');
  }
  s = f32(s + f32(pyp.get(ability) ?? 0));
  const g = ggy(player, ability, 2, rt);
  const s1 = f32(g + s);

  let r = 0;
  const cap64 = toInt64(bau(14, need(rt, 'stat')(player, 14)));
  if (cap64 > 0) {
    const raw = f32(f32(player.nkv) / f32(cap64));
    if (raw < 0) r = 0;
    else if (raw > 1) r = 1;
    else r = raw;
  }
  const s2 = f32(f32(r * f32(player.pwu)) + s1);
  return f32(f32(need(rt, 'ggb')(player, 2, ability)) + s2);
}

/**
 * Character.bqo(AbilityData a) —— 基类恒返回 0f；Player 覆写走 Player.bqo（playerBpz）。
 * 槽位 +0x248/0x250。新构建中 Character 基类 stub 的新名/RVA 未唯一落定（旧 0x4c0030，
 * 见 rebuild-wl §1 / U-043 文档条目），语义按 wl-children §6.3/§10.1 为恒 0f；
 * Player 覆写 = Player.bqo @0x573b10。
 * @param {object} character
 * @param {object|null} ability
 * @param {object} rt
 * @returns {number} f32
 */
export function bqo(character, ability, rt) {
  return isPlayer(character) ? playerBpz(character, ability, rt) : f32(0);
}

/**
 * Character.bqn(AbilityData a) @0x6a2390（旧 Character.bpy @0x698610）—— 技能伤害乘区（double）。
 * `a==null` → NRE 0x6a24d5。`ws_i = AbilityData.ws(i) = a.Tags.Contains(i)`（Tags 为 null → NRE 0x4a257d）。
 *   sum = 1.0
 *   if ws(0) sum += bau(33, stat(33))
 *   if ws(1) sum += bau(34, stat(34))
 *   if ws(2) sum += bau(61, stat(61))
 *   sum += (double)(float)this.bqo(a)          // Player 覆写 / Character 恒 0（f32→double）
 *   return blw(controller, a) * sum            // controller=[+0x130] 为空则 NRE 0x6a24d5
 * 注：sum += bqo(a) 以 double 加；blw 乘整个 sum。
 * @param {object} character
 * @param {object} ability
 * @param {object} rt
 * @returns {number} double
 */
export function bqn(character, ability, rt) {
  if (ability == null) {
    throw new TypeError('children: bqn: ability == null（NullReferenceException 0x6a24d5）');
  }
  const stat = need(rt, 'stat');
  let sum = 1.0;
  if (wsContains(ability, 0, rt, '0x4a257d')) sum += bau(33, stat(character, 33));
  if (wsContains(ability, 1, rt, '0x4a257d')) sum += bau(34, stat(character, 34));
  if (wsContains(ability, 2, rt, '0x4a257d')) sum += bau(61, stat(character, 61));
  sum += bqo(character, ability, rt);
  const controller = character.controller;
  if (controller == null) {
    throw new TypeError('children: bqn: controller (+0x130) == null（NullReferenceException 0x6a24d5）');
  }
  return need(rt, 'blw')(controller, ability) * sum;
}

/* ------------------------------------------------------------------ *
 * Character.bqg / bpu（Elite 谓词）
 * ------------------------------------------------------------------ */

/**
 * Character.bqg(Character target, AbilityData ability) @0x6a1b40（旧 Character.bpr @0x697dc0）—— 暴击率（float）。
 *   x = (float)bau(4, caster.stat(4))
 *   b = 0；若 target 非空且有效：controller=target[+0x130]（空则 NRE 0x6a1cb7）；
 *       b = (float)StatusEffectController.blx(controller, caster)   // 注意参数：(controller, caster)
 *   p = (float)caster.bqh(target, ability)       // 虚槽 +0x218：Player 覆写（rt.bqh）；基类恒 0
 *   返回 (float)bau(4, (double)f32(f32(x + b) + p))
 * 调用处：c.wc 里 `caster.bqg(target, c.msa)`；荆棘 crit2 里 `target.bqg(enemy, null)`。
 * @param {object} caster
 * @param {object} target
 * @param {object|null} ability
 * @param {object} rt
 * @returns {number} f32
 */
export function bqg(caster, target, ability, rt) {
  const x = f32(bau(4, need(rt, 'stat')(caster, 4)));
  let blxValue = 0;
  if (target != null && need(rt, 'isCharacterValid')(target)) {
    const controller = target.controller;
    if (controller == null) {
      throw new TypeError('children: bqg: target.controller (+0x130) == null（NullReferenceException 0x6a1cb7）');
    }
    blxValue = f32(need(rt, 'blx')(controller, caster));
  }
  // Character.bqh 虚槽 +0x218：基类恒 0；仅 Player 覆写（rt.bqh）。非 Player 不调用回调。
  const bqhValue = isPlayer(caster) ? f32(need(rt, 'bqh')(caster, target, ability ?? null)) : 0;
  return f32(bau(4, f32(f32(x + blxValue) + bqhValue)));
}

/**
 * Character/Enemy.bpu()（旧 bpf）—— msw 门控的第一项（Elite 谓词）。
 * Character.bpu 基类恒 false；Enemy.bpu @0x7ed8f0 覆写为
 * `encounterType([+0x1CC]) == 1 || == 2`。提供 `rt.bpu(target)` 时以其为准。
 * 新构建的 4 个新谓词（bpv/bpx/bpz/bqf）只在 Character.bqk/bqh 内部使用，不在本层。
 * @param {object} target
 * @param {object} rt
 * @returns {boolean}
 */
export function bpu(target, rt) {
  if (target == null) return false;
  if (typeof rt?.bpu === 'function') return rt.bpu(target) === true;
  if (!isEnemy(target, rt)) return false;
  return target.encounterType === 1 || target.encounterType === 2;
}

/* ------------------------------------------------------------------ *
 * c.wc
 * ------------------------------------------------------------------ */

/**
 * c.wc(double base, Character target, bool canCrit, bool isDirect, bool* critOut) @0x4a1600
 * （旧 c.vn @0x4a0120；wl.js 的 rt.wc 回调即此函数）。
 *
 * 与 wl.js 的 `rt.wc` 返回形状一致：`{ value, crit }`（value 为 double，crit 为 bool）。
 * 指令顺序（0x4a1637 起；所有 NRE 汇于 0x4a1998）：
 *  1. 若 isDirect：若 vq() && !c.msp && parent!=null && !parent.msp → forced = (float)parent.msz；
 *     （parent 为空时 NRE；CanCrit 为假时这一步仍执行，结果不用）
 *  2. canCrit 为假 → crit=false，直接返回 base（不进随机/暴击路径）
 *  3. forced > 0 → crit=true；否则随机：r=Random.value()（f32）；
 *     caster 空 → NRE；chance=caster.bqg(target, c.msa)（f32）；crit = chance > r（NaN → false）。
 *  4. crit=false → 直接返回 base（wf/ggg/ggb/msw 全部不执行）。
 *  5. 暴击：m = c.wf(c.msa)（f32）；若 c.msg 非空且 is Player：m = f32(m + ggg(c.msg,target))；
 *     red = (float)bau(60, target.stat(60))；t1 = f32(1 - max(0, red))；
 *     cm = f32(f32(t1 * m) * (forced>0 ? forced : 1.0f))；
 *     base *= 1.0 + (double)cm；
 *  6. c.vx() 非空且有效 → base *= 1.0 + (double)(float)ggb(player, 23, c.msa)；
 *  7. isDirect && vq() && (target.bpu() || (target is Enemy && target[+0x1D0]!=0))
 *     → base *= (double)(float)parent.msw（parent 为空则 NRE）。
 * 返回 { value: base, crit }。
 * @param {object} ctx
 * @param {number} baseLong  (double)baseLong（long 转 double）
 * @param {object} target
 * @param {boolean} canCrit
 * @param {boolean} isDirect
 * @param {object} rt
 * @returns {{value:number, crit:boolean}}
 */
export function wc(ctx, baseLong, target, canCrit, isDirect, rt) {
  let base = baseLong;
  let forced = 0;
  if (isDirect) {
    if (vq(ctx, rt)) {
      if (!ctx.msp) {
        const parent = ctx.parent;
        if (parent == null) {
          throw new TypeError('children: wc: parent == null（NullReferenceException 0x4a1998）');
        }
        if (!parent.msp) forced = f32(parent.msz);
      }
    }
  }

  let crit;
  if (!canCrit) {
    crit = false;
  } else if (forced > 0) {
    crit = true;
  } else {
    const rnd = f32(need(rt, 'randomValue')());
    const caster = ctx?.caster ?? null;
    if (caster == null) {
      throw new TypeError('children: wc: c.msg == null in crit roll（NullReferenceException 0x4a1998）');
    }
    const chance = bqg(caster, target, ctx?.ability ?? null, rt);
    crit = chance > rnd;
  }

  if (!crit) return { value: base, crit: false };

  // ---- 暴击路径（0x4a175d 起）----
  const caster = ctx?.caster ?? null;
  let m = wf(ctx, ctx?.ability ?? null, rt);
  if (caster != null && isPlayer(caster)) {
    m = f32(m + f32(need(rt, 'ggg')(caster, target)));
  }
  if (target == null) {
    throw new TypeError('children: wc: target == null（NullReferenceException 0x4a1998）');
  }
  const red = f32(bau(60, need(rt, 'stat')(target, 60)));
  const t1 = f32(1.0 - Math.max(0, red));
  const forcedFactor = forced > 0 ? forced : f32(1.0);
  const critMul = f32(f32(t1 * m) * forcedFactor);
  base = base * (1.0 + critMul);

  const player = vx(ctx);
  if (player != null && need(rt, 'isCharacterValid')(player)) {
    const player2 = vx(ctx);
    if (player2 == null) {
      throw new TypeError('children: wc: vx() == null（NullReferenceException 0x4a1998）');
    }
    const g = f32(need(rt, 'ggb')(player2, 23, ctx?.ability ?? null));
    base = base * (1.0 + g);
  }

  if (isDirect) {
    if (vq(ctx, rt)) {
      if (bpu(target, rt) || (isEnemy(target, rt) && Boolean(target.isEncounterBoss))) {
        const parent = ctx.parent;
        if (parent == null) {
          throw new TypeError('children: wc: parent == null（NullReferenceException 0x4a1998）');
        }
        base = base * f32(parent.msw);
      }
    }
  }
  return { value: base, crit: true };
}
