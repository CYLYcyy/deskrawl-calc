import { f32 } from '../math.js';

/**
 * DamageEffect.wl 首发闭式内的子函数层（Character / Player / c 的方法）。
 *
 * 版本锚点：注释中的 RVA/符号名出自 1.0.5（SHA A70FFE4A…）证据（旧名：bov/bpv/bpy/bpz/bpr/
 * bpf/bpu/boq/gby/gcr/gcd/blh/bli…）；新构建（SHA ac597e35…）逐函数重锚见
 * docs/recon/rebuild-wl.md §1（旧→新并非整体平移，例如 bov→bpl、bpv→bqk、bpy→bqn、
 * bpz→bqo、bpr→bqg、bpf→bpu、bpu→bqj、boq→bpg、gcr→ggv、gcd→ggg、blh→blw、bli→blx），
 * 新构建的 4 个谓词 bqk/bpv… 见 docs/specs/wl-children.md §5.7。新旧语义 0 变化；
 * 本模块实现与常量不随构建改写，rt 回调键名沿用旧名（探针 trace 事件名不随函数改名）。
 *
 * 与 `wl.js` 同一分工：控制流、门控、算术顺序、f32/f64 落点、取整/截断都在本模块；
 * 跨函数或尚未闭合的值通过 `rt`（runtime）回调注入。缺必要回调时直接抛错，不伪造值。
 * 依据：反汇编（`.audit/spec-wl/*.asm`）、docs/specs/damage-effect-wl.md §3、
 * docs/specs/wl-children.md（落盘后对齐）。
 *
 * ## 对象形状（调用方适配）
 * - Character / Player：`{ isPlayer?, isEnemy?, controller, ... }`；`isEnemy` 也可由
 *   `rt.isEnemy(obj)` 提供。有效性走 `rt.isCharacterValid`（[+0x10]!=0）。
 * - AbilityData：`{ tags?: number[], inheritsBuffsFrom?: AbilityData|null, ... }`。
 *   `tags` 对应 `AbilityData.Tags`（+0x28）；`inheritsBuffsFrom` 对应 +0x30。
 * - ctx（AbilityContext，等价于 wl.js 的 ctx 再加 caster）：
 *   `{ caster, ability, parent, msp?, msu?, mtc? }`
 *   - `caster` = c.msg（+0x58；也是 c.vj 的 c.msh 同字段）
 *   - `ability` = c.msa（+0x10）
 *   - `parent` = c+0x18（msb.Cast）：`{ caster, ability, msp, msw, msz, mta, ... }`
 *     其中 parent.caster=parent.msg（+0x58）、parent.ability=parent.msa（+0x10）、
 *     parent.msp=+0x89、parent.msw=+0xAC、parent.msz=+0xC0、parent.mta=+0xC4。
 *   - `msp`=c+0x89；`msu`=c+0xA4；`mtc`=c+0xD0 Nullable<int>：`null`（无值）或
 *     `{ hasValue: boolean, value: number }`。
 * - Player 额外字段：`controller`=+0x130；`ppi`=+0x3F0 `Map<tag, float>`；
 *   `pqa`=+0x480 `Map<ability, float>`；`pql`=+0x4D8 `Map<ability, Map<stat, float>>`
 *   （原键为 `(ModifiedStat, AbilityData)` 元组）；`pog`=+0x330 float；`nej`=+0x120 long。
 * - Enemy 额外字段：`encounterType`=+0x1CC（int，bpf 用）；`isEncounterBoss`=+0x1D0（bool）。
 *
 * ## rt 回调
 * 基础：
 *   stat(character, statId) -> number           Character.stat(StatType) 虚方法，double
 *   isCharacterValid(obj) -> boolean            [+0x10]!=0
 *   isAbilityValid(ability) -> boolean          AbilityData [+0x10]!=0
 *   isEnemy(obj) -> boolean                     可选；缺省回退 obj.isEnemy === true
 *   wd(ability, tag) -> boolean                 可选；AbilityData.wd(tag)=Tags.Contains(tag)，
 *                                               缺省回退 ability.tags.includes(tag)；Tags 为 null 时抛错（NRE）
 * -- c.vh --
 *   gbh(player, ability) -> int                 Player.gbh（内部 gbg/bfj 未闭合）
 *   isAbilityBookValid() -> boolean             c.vh 的 0x4c00a0() 单例门控：
 *                                               S = [[global+0xB8]] 非空且 [S+0x10]!=0
 * -- Player.fwk / bov --
 *   fwk(player) -> double                       Player.fwk；缺省时若提供 fvh 则用本地 fwk()
 *   fvh(player) -> int                          Player.fvh（模式 0/1/2/其它）
 * -- c.vq / vn --
 *   randomValue() -> number                     UnityEngine.Random.value（f32）
 *   gdq(player, ability) -> float               Player.gdq
 *   gby(player, stat, ability) -> float         Player.gby
 *   gcd(player, target) -> float                Player.gcd（内部谓词未闭合）
 *   bli(controller, character) -> float         StatusEffectController.bli；bpr 以 target.controller 与 caster 调用
 *   bps(caster, target, ability) -> float       Character.bps（仅 Player 覆写；基类恒 0，非 Player 不调用本回调）
 *   bpf(target) -> boolean                      可选；缺省按 Character/Enemy.bpf 语义计算
 * -- c.vm --
 *   stat/isAbilityValid/gby 同上
 * -- Character.bpy / Player.bpz --
 *   blh(controller, ability) -> double          StatusEffectController.blh（未闭合）
 */

const INT64_MIN = -9223372036854775808; // 2^63 的 double 精确值；cvttsd2si 溢出/NaN 的结果
const RANDOM_CRIT_FALLBACK = 1.5;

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

function abilityContainsTag(ability, tag, rt) {
  if (typeof rt?.wd === 'function') return rt.wd(ability, tag) === true;
  if (ability?.tags == null) {
    throw new TypeError('children: ability.tags == null（NullReferenceException 0x5685d8）');
  }
  return ability.tags.includes(tag);
}

/* ------------------------------------------------------------------ *
 * 属性上限：bj.bad / bj.baf
 * ------------------------------------------------------------------ */

/**
 * bj.bad(int stat) @0x4b81c0（新构建：bk.bas @0x4b96a0）—— 属性上限表（double）。未列出的属性上限为 +inf。
 * 跳转表 0x4b8230（新 0x4b9710，12 项，索引 stat-49）：49→0.9；50→+inf；51–55→0.9；
 * 56–59→+inf；60→1.0。另：<=22 分支里 4/22/37→0.85、4/22 其余→+inf、13→0.8；
 * 37 之后 40→0.9、64→0.9。实测常量：0x373c8c8=0.8、0x373c8d0=0.85、
 * 0x373c8d8=0.9、0x373c8f0=1.0、0x373cd50=+inf（新构建：0x3763be0=0.8、0x3763be8=0.85、
 * 0x3763bf0=0.9、0x3763c08=1.0、0x3764070=+inf；值不变）。
 */
export function bad(statId) {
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
 * bj.baf(int stat, double v) @0x4b8290 —— 属性值 + 上限钳制。
 * cap = bad(stat)；`cap > v` → 返回 v；否则 v 为 NaN → 返回 NaN；否则返回 cap。
 * 等价于 min(v, cap) 且 NaN 透传（+inf 会被钳到 cap；-inf 原样返回）。
 * @param {number} statId
 * @param {number} value
 * @returns {number}
 */
export function baf(statId, value) {
  const cap = bad(statId);
  if (cap > value) return value;
  if (Number.isNaN(value)) return value;
  return cap;
}

/* ------------------------------------------------------------------ *
 * Character.bpu / dbq / fxd / fwk / bov
 * ------------------------------------------------------------------ */

/**
 * bpu 的索引表：DamageType 0..5 → StatType [23,24,25,26,27,28]；其它（含负数/越界）→ 23。
 * @param {number} damageType
 * @returns {number}
 */
export function bpuIndex(damageType) {
  if (damageType >= 0 && damageType <= 5) return 23 + damageType;
  return 23;
}

/**
 * Character.bpu(int a) @0x697fa0 —— 伤害倍率基础项（double）。
 * `i = bpuIndex(a)`；`x = baf(i, this.stat(i))`；`y = baf(65, this.stat(65))`；
 * 返回 `(x + 1.0) + y`（double）。stat 为虚调用：先 stat(i)，后 stat(65)。
 * @param {object} character
 * @param {number} damageType
 * @param {object} rt
 * @returns {number}
 */
export function bpu(character, damageType, rt) {
  const stat = need(rt, 'stat');
  const idx = bpuIndex(damageType);
  const x = baf(idx, stat(character, idx));
  const y = baf(65, stat(character, 65));
  return (x + 1.0) + y;
}

/**
 * Character.boq() @0x696cf0（新构建：Character.bpg @0x6a0a60）—— 暴击伤害加成（float）：`(float)baf(5, this.stat(5))`。
 * @param {object} character
 * @param {object} rt
 * @returns {number} f32
 */
export function boq(character, rt) {
  const stat = need(rt, 'stat');
  return f32(baf(5, stat(character, 5)));
}

/**
 * Player.fxd() @0x557260 —— 荆棘基数（long）：`trunc_i64(baf(39, this.stat(39)))`。
 * @param {object} player
 * @param {object} rt
 * @returns {number} int64 值（JS number；溢出/NaN 按 cvttsd2si 得 -2^63）
 */
export function fxd(player, rt) {
  const stat = need(rt, 'stat');
  return toInt64(baf(39, stat(player, 39)));
}

/**
 * Player.fwk() @0x556bc0 —— 模式倍率（double）。
 * `i = fvh(player)`；i∈{0,1,2} 时 `baf(i, stat(i)) / 100.0 + 1.0`，其它 `0 / 100.0 + 1.0`。
 * 全 double（divsd/addsd），不是 f32。
 * @param {object} player
 * @param {object} rt  需要 rt.fvh；stat 仅在 i∈{0,1,2} 时需要
 * @returns {number}
 */
export function fwk(player, rt) {
  const i = need(rt, 'fvh')(player);
  let v = 0;
  if (i === 0 || i === 1 || i === 2) {
    v = baf(i, need(rt, 'stat')(player, i));
  }
  return v / 100.0 + 1.0;
}

/**
 * Player.bov(long baseDamage, float scaling) @0x56bfd0 —— 基伤结果（long）。
 * 展开（按指令顺序）：
 *   t20 = (double)trunc_i64(baf(20, stat(20)))
 *   s   = baf(3, stat(3)) + t20                       // double
 *   r   = fwk * (f32(scaling) * s + (double)baseDamage) // double，最后 cvttsd2si
 * 即 `fwk * (BaseDamage + base * (baf3 + trunc(baf20)))`，全程 double 中间，末尾向零截断。
 * @param {object} player
 * @param {number} baseDamage  long（BaseDamage）
 * @param {number} base        f32（c.mst + AttackScaling.bah(level)）
 * @param {object} rt
 * @returns {number} long
 */
export function bov(player, baseDamage, base, rt) {
  const stat = need(rt, 'stat');
  const b20 = toInt64(baf(20, stat(player, 20)));
  const b3 = baf(3, stat(player, 3));
  let fwkValue;
  if (typeof rt?.fwk === 'function') {
    fwkValue = rt.fwk(player);
  } else if (typeof rt?.fvh === 'function') {
    fwkValue = fwk(player, rt);
  } else {
    throw new TypeError('children: bov 需要 rt.fwk(player)（或 rt.fvh 以本地计算 Player.fwk）');
  }
  const s = b3 + b20;
  const base32 = f32(base);
  const r = fwkValue * (base32 * s + baseDamage);
  return toInt64(r);
}

/* ------------------------------------------------------------------ *
 * c 的谓词 / 选择器：c.vb / c.vi / c.vj / c.vf / c.vh
 * ------------------------------------------------------------------ */

/**
 * c.vb() @0x49f270 —— “同一施法链”谓词。
 * `c.msg` 必须是非空 Player（仅类型检查）；`parent=[c+0x18]` 必须非空（否则 NRE）。
 * `c.msg` 与 `parent.msg` 按 UnityEngine.Object == 语义相等（parent.msg 为空时要求
 * `c.msg` 无效 `[+0x10]==0`）；随后 `c.msa` 必须非空且有效，且与 `parent.msa` 相等
 * （parent.msa 为空 → false）。
 * @param {object} ctx
 * @param {object} rt
 * @returns {boolean}
 */
export function vb(ctx, rt) {
  const caster = ctx?.caster ?? null;
  if (!isPlayer(caster)) return false;
  const parent = ctx.parent;
  if (parent == null) {
    throw new TypeError('children: vb: parent (c+0x18) == null（NullReferenceException 0x49f572）');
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
 * c.vi() @0x49fad0 —— 把 `c.msg` 转成 Player：仅 `c.msg is Player`（不检查 [+0x10]）。
 * @param {object} ctx
 * @returns {object|null}
 */
export function vi(ctx) {
  const caster = ctx?.caster ?? null;
  return isPlayer(caster) ? caster : null;
}

/**
 * c.vj() @0x49fb50 —— 把 `c.msg`/`c.msh`（同 +0x58 字段）转成 Enemy：仅类型检查，
 * 不检查 [+0x10]。
 * @param {object} ctx
 * @param {object} rt
 * @returns {object|null}
 */
export function vj(ctx, rt) {
  const candidate = ctx?.caster ?? null;
  return isEnemy(candidate, rt) ? candidate : null;
}

/**
 * c.vf() @0x49f770 —— 直接命中额外乘区（float）。
 * `vb() && !c.msp && parent!=null && !parent.msp` → `(float)parent.mta`；否则 `1.0f`。
 * 因先调 vb，parent==null 在 vb 内抛 NRE（Player caster 时）。
 * @param {object} ctx
 * @param {object} rt
 * @returns {number} f32
 */
export function vf(ctx, rt) {
  if (!vb(ctx, rt)) return f32(1.0);
  if (ctx.msp) return f32(1.0);
  const parent = ctx.parent;
  if (parent == null) {
    throw new TypeError('children: vf: parent == null（NullReferenceException 0x49f7c0）');
  }
  if (parent.msp) return f32(1.0);
  return f32(parent.mta);
}

/**
 * c.vh() @0x49f850 —— 等级来源（int）。
 * 1) `c.mtc.HasValue`（+0xD0）→ 返回 `c.mtc.Value`（+0xD4），不再访问其它。
 * 2) 否则依次：`c.vi()` 为空 → 1；`c.vi()` 无效 → 1；`c.msa` 为空/无效 → 1；
 *    `0x4c00a0()` 单例 S 为空/无效（`rt.isAbilityBookValid()`）→ 1；
 *    再取 `c.vi()`（为空则 NRE）→ `Player.gbh(player, c.msa)`（`rt.gbh`）。
 * @param {object} ctx
 * @param {object} rt
 * @returns {number} int
 */
export function vh(ctx, rt) {
  const mtc = ctx?.mtc ?? null;
  if (mtc != null && mtc.hasValue) return mtc.value;
  const player1 = vi(ctx);
  if (player1 == null) return 1;
  if (!need(rt, 'isCharacterValid')(player1)) return 1;
  const ability = ctx.ability ?? null;
  if (ability == null) return 1;
  if (!need(rt, 'isAbilityValid')(ability)) return 1;
  if (!need(rt, 'isAbilityBookValid')()) return 1;
  const player2 = vi(ctx);
  if (player2 == null) {
    throw new TypeError('children: vh: vi() == null（NullReferenceException 0x49fabe）');
  }
  return need(rt, 'gbh')(player2, ability);
}

/* ------------------------------------------------------------------ *
 * c.vq / Player.gby / c.vm
 * ------------------------------------------------------------------ */

function abilityRefEq(a, b, rt) {
  const aNull = a == null;
  const bNull = b == null;
  if (aNull && bNull) return true;
  if (aNull) return !need(rt, 'isAbilityValid')(b);
  if (bNull) return !need(rt, 'isAbilityValid')(a);
  return a === b;
}

/**
 * c.vq(AbilityData a) @0x4a0510 —— 暴击倍率基项（float）。
 * - `c.msg` 为空或无效 → 1.5f；
 * - `m = (float)baf(5, caster.stat(5))`；
 * - 若 `a` 与 `c.msa` 按 Unity == 相等（含双方 null、或将无效对象视作 null）→ `m += c.msu`；
 * - 若 `c.msg is Player` 且 `a` 非空有效 → `m += Player.gdq(player, a)`（`rt.gdq`）；
 * 所有加法 `addss`（f32）。
 * 注意：c.vn 调用时传 `a = c.msa`，所以 msu 恒被加入，gdq 以 c.msa 有效为门。
 * @param {object} ctx
 * @param {object|null} ability
 * @param {object} rt
 * @returns {number} f32
 */
export function vq(ctx, ability, rt) {
  const caster = ctx?.caster ?? null;
  if (caster == null) return f32(RANDOM_CRIT_FALLBACK);
  if (!need(rt, 'isCharacterValid')(caster)) return f32(RANDOM_CRIT_FALLBACK);
  let m = f32(baf(5, need(rt, 'stat')(caster, 5)));
  const same = abilityRefEq(ctx.ability ?? null, ability ?? null, rt);
  m = f32(m + (same ? f32(ctx.msu ?? 0) : 0));
  if (isPlayer(caster) && ability != null && need(rt, 'isAbilityValid')(ability)) {
    m = f32(m + f32(need(rt, 'gdq')(caster, ability)));
  }
  return m;
}

/**
 * c.vm(DamageType a) @0x49ff50 —— 伤害类型倍率（double）。
 * - `c.msg` 为空 → NRE；
 * - `s = caster.bpu(a)`；
 * - 若 `a == 5 (Arcane)` 且 caster 是 Player 且 `c.msa` 有效：
 *   `g = (float)Player.gby(caster, 22, c.msa)`；`g != 0`（NaN 也进入）时
 *   `s += baf(28, caster.stat(28)) * (double)g`；返回 s。
 * @param {object} ctx
 * @param {number} damageType
 * @param {object} rt
 * @returns {number} double
 */
export function vm(ctx, damageType, rt) {
  const caster = ctx?.caster ?? null;
  if (caster == null) {
    throw new TypeError('children: vm: c.msg == null（NullReferenceException 0x4a0110）');
  }
  let s = bpu(caster, damageType, rt);
  if (damageType === 5 && isPlayer(caster)) {
    const ability = ctx.ability ?? null;
    if (ability != null && need(rt, 'isAbilityValid')(ability)) {
      const g = f32(need(rt, 'gby')(caster, 22, ability));
      if (g !== 0) {
        s += baf(28, need(rt, 'stat')(caster, 28)) * g;
      }
    }
  }
  return s;
}

/* ------------------------------------------------------------------ *
 * Character.bpz / Player.bpz / Player.gcu / Character.bpy
 * ------------------------------------------------------------------ */

/**
 * Player.gcu(AbilityData a, dict pqa, ModifiedStat c) @0x5685f0 —— 继承技能修正（float）。
 * `d = a.InheritsBuffsFrom`；若 d 非空且有效 → `pql.get((c,d)) + pqa.get(d)`（addss），否则 0。
 * @param {object} player
 * @param {object} ability
 * @param {number} modifiedStat  ModifiedStat 枚举（Player.bpz 传 2 = Damage）
 * @param {object} rt
 * @returns {number} f32
 */
export function gcu(player, ability, modifiedStat, rt) {
  if (ability == null) {
    throw new TypeError('children: gcu: ability == null（NullReferenceException 0x568847）');
  }
  const d = ability.inheritsBuffsFrom ?? null;
  if (d == null) return 0;
  if (!need(rt, 'isAbilityValid')(d)) return 0;
  const pqa = player.pqa;
  if (pqa == null) {
    throw new TypeError('children: gcu: player.pqa == null（NullReferenceException）');
  }
  const pql = player.pql;
  if (pql == null) {
    throw new TypeError('children: gcu: player.pql == null（NullReferenceException 0x568853）');
  }
  const x = f32(pqa.get(d) ?? 0);
  const y = f32(pql.get(d)?.get(modifiedStat) ?? 0);
  return f32(y + x);
}

/**
 * Player.bpz(AbilityData a) @0x568240 —— 技能伤害修正（float），全 f32。
 * 按 0x568240 指令顺序：
 *   s = 0f
 *   for (tag, v) in player.ppi: if a.Tags.Contains(tag) s += v
 *   s += player.pqa.get(a) ?? 0
 *   s  = player.gcu(a, pqa, 2) + s
 *   cap64 = trunc_i64(baf(14, stat(14)));  r = 0
 *   if cap64 > 0: raw = f32(player.nej) / f32(cap64); r = raw<0 ? 0 : raw>1 ? 1 : raw
 *   s  = (r * f32(player.pog)) + s
 *   s  = Player.gby(player, 2, a) + s
 * 其中 gbu 已闭合，写入 s 的顺序按 `addss` 逐次 f32。
 * @param {object} player
 * @param {object} ability
 * @param {object} rt
 * @returns {number} f32
 */
export function playerBpz(player, ability, rt) {
  if (ability == null) {
    throw new TypeError('children: bpz: ability == null（NullReferenceException）');
  }
  const stat = need(rt, 'stat');
  const ppi = player.ppi;
  if (ppi == null) {
    throw new TypeError('children: bpz: player.ppi == null（NullReferenceException 0x5685d2）');
  }
  let s = 0;
  for (const [tag, v] of ppi) {
    if (abilityContainsTag(ability, tag, rt)) s = f32(s + f32(v));
  }
  const pqa = player.pqa;
  if (pqa == null) {
    throw new TypeError('children: bpz: player.pqa == null（NullReferenceException 0x5685d2）');
  }
  s = f32(s + f32(pqa.get(ability) ?? 0));
  const g = gcu(player, ability, 2, rt);
  const s1 = f32(g + s);

  let r = 0;
  const cap64 = toInt64(baf(14, stat(player, 14)));
  if (cap64 > 0) {
    const raw = f32(f32(player.nej) / f32(cap64));
    if (raw < 0) r = 0;
    else if (raw > 1) r = 1;
    else r = raw;
  }
  const s2 = f32(f32(r * f32(player.pog)) + s1);
  return f32(f32(need(rt, 'gby')(player, 2, ability)) + s2);
}

/**
 * Character.bpz(AbilityData a) @0x4c0030 —— 基类恒返回 0f；Player 覆写走 Player.bpz。
 * @param {object} character
 * @param {object|null} ability
 * @param {object} rt
 * @returns {number} f32
 */
export function bpz(character, ability, rt) {
  return isPlayer(character) ? playerBpz(character, ability, rt) : f32(0);
}

/**
 * Character.bpy(AbilityData a) @0x698610 —— 技能伤害乘区（double）。
 * `a==null` → NRE。`wd_i = AbilityData.wd(i) = a.Tags.Contains(i)`（Tags 为 null → NRE）。
 *   sum = 1.0
 *   if wd(0) sum += baf(33, stat(33))
 *   if wd(1) sum += baf(34, stat(34))
 *   if wd(2) sum += baf(61, stat(61))
 *   sum += (double)(float)this.bpz(a)          // Player 覆写 / Character 恒 0
 *   return blh(controller, a) * sum            // controller=[+0x130] 为空则 NRE
 * @param {object} character
 * @param {object} ability
 * @param {object} rt
 * @returns {number} double
 */
export function bpy(character, ability, rt) {
  if (ability == null) {
    throw new TypeError('children: bpy: ability == null（NullReferenceException 0x698755）');
  }
  const stat = need(rt, 'stat');
  let sum = 1.0;
  if (wd(ability, 0, rt)) sum += baf(33, stat(character, 33));
  if (wd(ability, 1, rt)) sum += baf(34, stat(character, 34));
  if (wd(ability, 2, rt)) sum += baf(61, stat(character, 61));
  sum += bpz(character, ability, rt);
  const controller = character.controller;
  if (controller == null) {
    throw new TypeError('children: bpy: controller (+0x130) == null（NullReferenceException 0x698755）');
  }
  return need(rt, 'blh')(controller, ability) * sum;
}

function wd(ability, tag, rt) {
  if (typeof rt?.wd === 'function') return rt.wd(ability, tag) === true;
  if (ability?.tags == null) {
    throw new TypeError('children: AbilityData.wd: Tags (+0x28) == null（NullReferenceException 0x4a1050）');
  }
  return ability.tags.includes(tag);
}

/* ------------------------------------------------------------------ *
 * Character.bpr / bpf
 * ------------------------------------------------------------------ */

/**
 * Character.bpr(Character target, AbilityData ability) @0x697dc0 —— 暴击率（float）。
 *   x = (float)baf(4, caster.stat(4))
 *   b = 0；若 target 非空且有效：controller=target[+0x130]（空则 NRE）；
 *       b = (float)controller.bli(target)        // 注意参数：(controller, caster)
 *   p = (float)caster.bps(target, ability)       // 虚调用：Player 覆写（rt.bps）；基类恒 0
 *   返回 (float)baf(4, (double)f32(f32(x + b) + p))
 * 调用处：c.vn 里 `caster.bpr(target, c.msa)`；荆棘 crit2 里 `target.bpr(enemy, null)`。
 * @param {object} caster
 * @param {object} target
 * @param {object|null} ability
 * @param {object} rt
 * @returns {number} f32
 */
export function bpr(caster, target, ability, rt) {
  const x = f32(baf(4, need(rt, 'stat')(caster, 4)));
  let bliValue = 0;
  if (target != null && need(rt, 'isCharacterValid')(target)) {
    const controller = target.controller;
    if (controller == null) {
      throw new TypeError('children: bpr: target.controller (+0x130) == null（NullReferenceException 0x697f37）');
    }
    bliValue = f32(need(rt, 'bli')(controller, caster));
  }
  // Character.bps 虚槽 +0x218：基类 @0x4c0030 恒 0；仅 Player 覆写（rt.bps）。
  const bpsValue = isPlayer(caster) ? f32(need(rt, 'bps')(caster, target, ability ?? null)) : 0;
  return f32(baf(4, f32(f32(x + bliValue) + bpsValue)));
}

/**
 * Character/Enemy.bpf() —— msw 门控的第一项。
 * Character.bpf 恒 false（0x42d020），Enemy.bpf 覆写为 `encounterType([+0x1CC]) == 1 || == 2`
 * （0x7d5ef0）。提供 `rt.bpf(target)` 时以其为准。
 * @param {object} target
 * @param {object} rt
 * @returns {boolean}
 */
export function bpf(target, rt) {
  if (target == null) return false;
  if (typeof rt?.bpf === 'function') return rt.bpf(target) === true;
  if (!isEnemy(target, rt)) return false;
  return target.encounterType === 1 || target.encounterType === 2;
}

/* ------------------------------------------------------------------ *
 * c.vn
 * ------------------------------------------------------------------ */

/**
 * c.vn(double base, Character target, bool canCrit, bool isDirect, bool* critOut) @0x4a0120。
 *
 * 与 wl.js 的 `rt.vn` 返回形状一致：`{ value, crit }`（value 为 double，crit 为 bool）。
 * 指令顺序（0x4a0179 起）：
 *  1. 若 isDirect：若 vb() && !c.msp && parent!=null && !parent.msp → forced = (float)parent.msz；
 *     （parent 为空时 NRE；CanCrit 为假时这一步仍会执行，但结果不用）
 *  2. canCrit 为假 → crit=false，直接返回 base（不调 vq/gby/msw）；
 *  3. forced > 0 → crit=true；否则随机：r=Random.value()（f32）；
 *     caster 空 → NRE；chance=caster.bpr(target, c.msa)（f32）；crit = chance > r。
 *  4. crit=false → 直接返回 base（vq/gcd/gby/msw 全部不执行）。
 *  5. 暴击：m = c.vq(c.msa)（f32）；若 c.msg 非空且 is Player：m = f32(m + gcd(c.msg,target))；
 *     red = (float)baf(60, target.stat(60))；t1 = f32(1 - max(0, red))；
 *     cm = f32(f32(t1 * m) * (forced>0 ? forced : 1.0f))；
 *     base *= 1.0 + (double)cm；
 *  6. c.vi() 非空且有效 → base *= 1.0 + (double)(float)gby(player, 23, c.msa)；
 *  7. isDirect && vb() && (target.bpf() || (target is Enemy && target[+0x1D0]!=0))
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
export function vn(ctx, baseLong, target, canCrit, isDirect, rt) {
  let base = baseLong;
  let forced = 0;
  if (isDirect) {
    if (vb(ctx, rt)) {
      if (!ctx.msp) {
        const parent = ctx.parent;
        if (parent == null) {
          throw new TypeError('children: vn: parent == null（NullReferenceException 0x4a04b8）');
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
      throw new TypeError('children: vn: c.msg == null in crit roll（NullReferenceException 0x4a04b8）');
    }
    const chance = bpr(caster, target, ctx?.ability ?? null, rt);
    crit = chance > rnd;
  }

  if (!crit) return { value: base, crit: false };

  // ---- 暴击路径（0x4a024f 起）----
  const caster = ctx?.caster ?? null;
  let m = vq(ctx, ctx?.ability ?? null, rt);
  if (caster != null && isPlayer(caster)) {
    m = f32(m + f32(need(rt, 'gcd')(caster, target)));
  }
  if (target == null) {
    throw new TypeError('children: vn: target == null（NullReferenceException 0x4a04b8）');
  }
  const red = f32(baf(60, need(rt, 'stat')(target, 60)));
  const t1 = f32(1.0 - Math.max(0, red));
  const forcedFactor = forced > 0 ? forced : f32(1.0);
  const critMul = f32(f32(t1 * m) * forcedFactor);
  base = base * (1.0 + critMul);

  const player = vi(ctx);
  if (player != null && need(rt, 'isCharacterValid')(player)) {
    const player2 = vi(ctx);
    if (player2 == null) {
      throw new TypeError('children: vn: vi() == null（NullReferenceException 0x4a04b8）');
    }
    const g = f32(need(rt, 'gby')(player2, 23, ctx?.ability ?? null));
    base = base * (1.0 + g);
  }

  if (isDirect) {
    if (vb(ctx, rt)) {
      if (bpf(target, rt) || (isEnemy(target, rt) && Boolean(target.isEncounterBoss))) {
        const parent = ctx.parent;
        if (parent == null) {
          throw new TypeError('children: vn: parent == null（NullReferenceException 0x4a04b8）');
        }
        base = base * f32(parent.msw);
      }
    }
  }
  return { value: base, crit: true };
}
