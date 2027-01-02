# wl 首发闭式子函数规格（`wl-children`）

> 范围：`DamageEffect.wl @0x4a6c90` **首发闭式**内实际调用的子函数（含荆棘第二发共用的乘区）。`wl` 本体见 [damage-effect-wl.md](damage-effect-wl.md)；`bqp`/受击结算不在本文展开；`c.vp/vt/gih/ghy` 等命中后回调只列调用门。
> 真源：`C:\Code\DeskrawlProbe\docs\research\FORWARD-DAMAGE.md` §15（§15.2/15.3 已被指令级复核局部校正，以本文 §9 为准）；`C:\Code\Deskrawl-Reverse\data\schema\dump.cs`；本文 RVA 对应新 `GameAssembly.dll`（sha256 `ac597e35…`）；反汇编片段在 `.audit/spec-wl/reanchor/*.asm`（新）与 `.audit/spec-wl/*.asm`（旧 1.0.5）。
> 本文只写机制与证据，不复述过程。

## 0. 阅读约定与状态图例

| 标记 | 含义 |
|---|---|
| 【实】 | 指令级闭合：给定输入即可复算出与游戏一致的值/布尔（不含外围采样或表内容） |
| 【实·体】 | 函数体与算术闭合，但数值依赖运行时表/状态内容（须由 `rt` 注入或快照） |
| 【推】 | 由字段名/调用形态归纳，未逐指令证明 |
| 【未】 | 关键分支或语义尚未闭合，必须走 `rt` 回调（或探针补记） |

通用记号：`stat(n)` = `Character` 虚属性 getter（槽 `+0x1D8`，内层合成未闭合，走 `rt.stat(n)`）；`bau(i, v)`/`bas`/`bqj` 见 §1–§2；`trunc_i64(x)` = `cvttsd2si`（向零截断）。

## 1. 公共基础：`bj.bas` / `bj.bau`

### 1.1 `bj.bas(int stat)` @`0x4b96a0` 【实】

按 `stat` 返回 double 上限常量。跳转表 12 项（`0x4b9710`，基址由 `0x4b96b8 lea r8,[rip+…]` 给出），常量地址：`0x3763c08=1.0`、`0x3763bf0=0.9`、`0x3763be0=0.8`、`0x3763be8=0.85`、`0x3764070=+inf`。

| stat | cap | stat | cap |
|---:|---:|---:|---:|
| 4, 22, 37 | 0.85 | 40 | 0.9 |
| 13 | 0.8 | 49 | 0.9 |
| 50 | **+inf** | 51, 52, 53, 54, 55 | 0.9 |
| 56, 57, 58, 59 | **+inf** | 60 | **1.0** |
| 61, 62, 63 | +inf | 64 | 0.9 |
| 其它（含 0–3、5–12、14–21、29–36、…） | +inf | | |

> 校正：FORWARD §3.1 表的“50→0.9”与跳转表不符：`50→+inf`；`60→1.0`、`40→0.9` 核对一致。

### 1.2 `bj.bau(int stat, double v)` @`0x4b9770` 【实】

```text
cap = bas(stat)                 // double
if isNaN(v): return v           // ucomisd / jp：NaN 原样穿透
return v < cap ? v : cap        // 等价 min(v, cap)；-inf 原样，+inf 被钳到 cap
```

调用约定：`ecx=stat, xmm1=v`（double），返回 double。

## 2. 属性阅读函数

### 2.1 `Character.bqj(int type)` @`0x6a1d20` 【实】

返回 double；纯 `addsd`：

```text
idx = (type >= 0 && type <= 5) ? 23 + type : 23   // 0→23,1→24,2→25,3→26,4→27,5→28；表外/负数→23
return 1.0 + bau(idx, this.stat(idx)) + bau(65, this.stat(65))
```

顺序：先元素项，再 `bau(65)`，最后 `+1.0`，double 左结合。`this` 虚分派到 Player 覆写。荆棘用 `bqj(target,0)=1+bau(23,stat23)+bau(65,stat65)`。

### 2.2 `Character.bpg()` @`0x6a0a60` 【实】

```text
return f32(bau(5, this.stat(5)))    // bau 结果 double → cvtsd2ss；只读暴击伤害属性
```

仅荆棘 `crit2` 时用 `1 + (double)bpg(target)`；无暴击伤害减免/ggg/ggb（见 damage-effect-wl §2.7）。

### 2.3 `Player.gbd(Player target)` @`0x5629c0` 【实】

```text
return cvttsd2si(bau(39, target.stat(39)))    // 向零截到 long；Thorns 属性
```

caller 先判 `gbd > 0`，再转 double 作荆棘基数。

### 2.4 `Player.gak()` @`0x562320` 【实·体】 / `Player.fzh()` @`0x55b380` 【未】

先 `k = fzh(this)`（返回枚举 0/1/2），按 k 映射到 stat 下标 0/1/2 调 `bau(k, stat(k))`，然后：

```text
gak = 1.0 + (double)bau(k, this.stat(k)) / 100.0    // divsd 100.0 后 addsd 1.0；结果 double
```

> 校正：现有 §3 写“gak 为 f32”不准确；返回与中间均为 **double**。`fzh` 枚举选择（0/1/2 对应何属性）与内部状态读取未闭合；数值需 `rt.gak` 或补记 `fzh`。

## 3. 基数链（`c.vw → AttackScaling.baw → c.mst → caster.bpl → c.wb`）

### 3.1 `AttackScaling.baw(int level)` @`0x4b98d0` 【实】

`LeveledFloat`（`+0x0 Base`、`+0x14 PerLevel`，各 `ObscuredFloat`，解码 `0x460ae0`）：

```text
return Base + PerLevel * (float)max(0, level - 1)     // 全程 f32：cvtdq2ps; mulss; addss
```

### 3.2 `c.vw()` @`0x4a0d30` 【实·体】；依赖 `Player.gfk` @`0x56e340` 【部分】

`c.mtc` 为 `Nullable<int>`（`+0xD0` bool、`+0xD4` int）。`vw` 返回覆盖值（存在时），否则 `gfk(player, c.msa)`；`gfk` 化简：

```text
gfk(player, ability) = max(1, gfj(player, ability) + (singleton_valid ? bfy(singleton, ability) : 1))
```

`singleton = [[global+0xB8]]`（与 `c.vp` 事件全局对象同一处）；`singleton_valid` 要求非空且 `[+0x10]!=0`。`gfj @0x56e220` 与 `bfy @0x4d58e0` 尚未反汇编 → `vw` 数值依赖 `rt.gfk(caster, ability)`/`rt.vw(ctx)`；`max(1,…)` 与单例门已闭合。证据：`.audit/spec-wl/vw.asm`、`0x56e340.asm`。

### 3.3 `Player.bpl(long baseDamage, float scaling)` @`0x5778a0` 【实·体】

虚槽 `+0x1F8`（Player 覆写）。反汇编逐步：

```text
b20 = bau(20, this.stat(20))          // double
t20 = cvttsd2si(b20)                  // int64
b3  = bau(3, this.stat(3))            // double
sum = b3 + (double)t20                // addsd
fw  = gak(this)                       // double
x   = (double)scaling * sum           // scaling 是 f32 入参，cvtss2sd 后 mul
x   = x + (double)baseDamage          // BaseDamage int64，cvtsi2sd
return cvttsd2si(fw * x)              // 结果 long，向零截断
```

等价：`trunc_i64(gak * (double(BaseDamage) + double(scaling) * (bau(3,stat3) + (double)trunc_i64(bau(20,stat20)))))`。`BaseDamage` 可为负/任意 long。`gak` 依赖 `fzh` → 需 `rt.gak`；其余可复算。

### 3.4 `Character.bpl(long, float)` @`0x6a0b70` 【未】

非 Player 施法者（如 Enemy caster）虚调到基类，本次未展开；trace 的 `bov_return` 仅来自 `Player.bpl`。实现：`caster.bpl` 按虚身份分派；非 Player 走 `rt.bpl`，不得套 Player 公式。

### 3.5 `c.wb(DamageType a)` @`0x4a1430` 【实】

```text
s = caster.bqj(a)                                    // double；caster=c.msg，null→NRE
if a == 5 (Arcane) && caster is Player && c.msa valid:
    g = Player.ggb(caster, 22, c.msa)               // float
    if !(g == 0.0f) || isNaN(g):                    // ucomiss + jp：NaN 也进入
        s += bau(28, caster.stat(28)) * (double)g   // double mul/add
return s
```

`caster==null` 已在 wl 侧门控。`ggb` 的 stat22 表项运行时注入（`rt.ggb`）。证据：`.audit/spec-wl/wb.asm`。

## 4. 上下文谓词与类型转换（`vq/vx/vy/vu`）

### 4.1 `c.vq()` @`0x4a0750` 【实·结构】

```text
if c.msg == null || !(c.msg is Player): return false
parent = c[+0x18]
if parent == null: NRE（实际先解引用，Unity == 语义）
return (c.msg == parent.msg) && (c.msa == parent.msa)   // Unity ==：null 与无效对象等价
```

`parent` 为 null 的路径按代码先解引用；wl 的 `vu`/`wc` 调用点另有 parent 门。**校正**：`c.msg` 非 Player 时 `vq` 立即 false（Enemy 施法者不走 `vu/forced/msw`）。

### 4.2 `c.vx()` @`0x4a0fb0` 【实】 / `c.vy()` @`0x4a1030` 【实】

- `vx`: 读 `c.msg`（`+0x58`），仅 IL2CPP 类型检查（Player 类型对象）；通过则原样返回 `[c+0x58]`，否则 null。**不检查 `[+0x10]`**。
- `vy`: 读 `c.msg`（`+0x58`，与 `msg` 同字段），仅类型检查（Enemy）；通过则返回该引用（可能无效），否则 null。**不检查 `[+0x10]`**。

调用方负责有效性：
- `wc` 的 `gby23`：先 `vx()!=null` 再 `[vx+0x10]!=0`，再调 `ggb`。
- `vt`：`c.vx()` 后按 `[+0x10]!=0` 判有效。
- 荆棘第二发：`c.vy()` 后由 `wl` 检查 `enemy!=null && [enemy+0x10]!=0 && [enemy+0x128]==0`（damage-effect-wl §2.7）。

**校正**：现有 §3 的“vx/vy 有效对象才返回”不准确；实现拆成“类型测试 + 调用方有效性门”。

### 4.3 类型测试与 `c.vu()` @`0x4a0c50` 【实】

```text
if c.vq() && !c.msp && c[+0x18] != null && !parent.msp:
    return f32(parent.mta)        // +0xC4
else:
    return 1.0f
```

`vq()` 先执行，`parent==null` 会在 `vq` 内 NRE；wl 的 `IsDirect` 路径先查 `parent!=null`。`vu` 与 `mta` 是“同一施法链、非持续伤害”的追加倍率，不读目标。

## 5. 暴击链（`Random.value → bqg → wf/ghu → ggg → ggb → msw`）

### 5.1 `Character.bqg(Character target, AbilityData ability)` @`0x6a1b40` 【部分：结构实 / blx·bqh 未】

调用点：`wc` 普通暴击判定**先**抽 `Random.value()`（`0x4a16f3`），**再**算 `bqg(caster,target,c.msa)`（`0x4a1710`），`crit = (r > v)`；荆棘 `crit2`：`bqg(player target, enemy, null)` 与 `Random.value` 比较。

```text
xmm7 = f32(bau(4, this.stat(4)))                       // double→f32
xmm6 = 0.0f
if target != null && target[+0x10] != 0:
    ctrl = target[+0x130]
    if ctrl == null: NRE (0x366ad0)
    xmm6 = blx(ctrl, this)                             // f32；controller 来自 target
x0 = this.bqh(target, ability)                         // 虚槽 +0x218；f32
xmm7 = xmm7 + xmm6                                     // addss
xmm0 = x0 + xmm7                                       // addss
res  = bau(4, (double)xmm0)                            // 再封顶
return cvtsd2ss(res)                                   // f32
```

即 `bqg = f32(bau(4, f32(bau(4, this.stat(4)) + blx(target.controller, this) + this.bqh(target, ability))))`。`this` 是攻击方；`bqh` 虚槽 `+0x218`：基类 `Character.bqh` 恒 0（旧 0x4c0030 的 ICF 零返回 stub；新址未唯一映射），`Player.bqh @0x570ff0`【未】。`blx` 见 §5.4。返回值 0..1 概率（bau(4) 上限 0.85）；`wc` 用 f32 比较 `r > Random.value`（NaN 为 false）。

### 5.2 `c.wf(AbilityData a)` @`0x4a19f0` 【实·体】/ `Player.ghu` 未

```text
if c.msg == null || [c.msg+0x10] == 0: return 1.5f     // 施法者无效回退
m = f32(bau(5, caster.stat(5)))                       // CritDamage；double→f32
if a != null && c.msa != null && a == c.msa (Unity ==):
    m = m + c.msu                                      // addss f32（+0xA4）
if caster is Player && a != null && [a+0x10] != 0:
    m = m + Player.ghu(caster, a)                      // addss f32；@0x5773a0
return m
```

`a == c.msa` 用 Unity `==`；`ghu` 门只要求 `a` 有效（Player 身份由 caster）；`msu` 是 f32。

### 5.3 `Player.ghu(Player this, AbilityData a)` @`0x5773a0` 【未】

仅 `c.wf` 内、Player caster 且 `a` 有效时调用；返回 f32 直接 `addss` 到暴击加成 `m`。需 `rt.ghu(player,ability)`；不参与暴击后的 `gby23`。

### 5.4 `StatusEffectController.blx(Character attacker)` @`0x4ea990` 【实·体】/ `bcg` 未

```text
sum = 0.0f
for status in this[+0x20]:
    if 0 >= status[+0x18]: continue
    data = status[+0x10]; if data == null: NRE
    behaviors = data[+0x60]; if null: NRE
    for beh in behaviors:
        sum += f32(beh.virtual[+0x268](status, attacker))    // bcg
return sum
```

默认 `StatusEffectBehavior.bcg` 恒 0（旧 0x4c0030 的 ICF 零返回 stub；新 script 指向共享 stub `0x437c50`，未逐指令核实）；唯一覆写 `SourceCritChanceBonusBehavior.bcv @0x4c0e00`（dump.cs:377221）未见写 `xmm0`，暂按恒 0 处理，闭合度【未】。`blx` 是各状态对攻击者暴击率的加项之和（用槽 `+0x268`、`addss`）。需要 `rt.blx(controller, attacker)` 或逐状态 `bcg`。

### 5.5 `Player.bqh(Character target, AbilityData ability)` @`0x570ff0` 【未】

虚槽 `+0x218`；基类返回 0（旧 0x4c0030 ICF stub，新址未唯一映射）。新反汇编 393 insns（旧 dump 截断于 318）闭合了结构、未闭合表语义：
- 初值 `s = (ability 有效 [+0x10]!=0) ? Player.ghg(player, ability)@0x574f90 : 0f`（旧名 `gdc`，实现未展开）；`target` 无效直接返回 `s`。
- 表1 `pxk`@`player+0x398` = `List<(TargetStateCondition,float)>`：逐项若 `condHit(cond,target)` 则 `s += bonus`（f32 `addss`）。
- 表2 `pxn`@`player+0x3b0` = `List<(TargetStateCondition,StatusEffectData,float bonus,AbilityData reqAbility,AbilityTag tag)>`：若 `condHit(cond,target) && bf.bam(ability, reqAbility, tag)` 则 `s += bonus`。`bam` 新名（旧名 `baf` 冲突）签名 `static bool bam(AbilityData a, AbilityData b, AbilityTag c)` @`0x4b90f0`，未反汇编。
- `condHit`：0=`byte[controller+0x68]`；1=`Character.bpx(target)`；2=`Character.bpv(target)`；3=`target.bpu()`；4=`Character.bpz(target)`；5=`Player.ggj(status,target)@0x570e40`（旧 `gcg`，未展开）；6=false。
仍提供 `rt.bqh(player,target,ability)`（f32）且不导出；表内容/`ghg`/`ggj`/`bam` 未闭合。

### 5.6 `c.wc(double base, Character target, bool canCrit, bool isDirect, out bool crit)` @`0x4a1600` 【实·体】

参数：`r9b=CanCrit`（`Eff+0x60`），栈 `[rsp+0x90]=IsDirect`（`Eff+0x61`）；`base` 是 `double(baseLong)`。返回 double，写 `crit` out。代码顺序（`wc.asm`）：

```text
// 1) forced 只在 isDirect 时计算（@0x4a1659 先查栈参 IsDirect；CanCrit 不参与）
forced = 0.0f
if isDirect && c.vq() && !c.msp:
    parent = c[+0x18]
    if parent == null: throw (0x4a1998)          // CanCrit=false 时也走到
    if !parent.msp:
        forced = f32(parent.msz)                 // +0xC0

// 2) 是否暴击（CanCrit=false 恒不暴，不抽随机；只门控 crit 结果与暴击乘区）
if !canCrit:
    crit = false
else if forced > 0.0f:
    crit = true                                  // 不抽随机
else:
    v = Random.value()                           // f32 [0,1)：先抽（@0x4a16f3）
    r = Character.bqg(caster, target, c.msa)     // f32：后算（@0x4a1710）
    crit = (r > v)                               // comiss；NaN 为 false

res = base                                       // double
if crit:
    m = c.wf(c.msa)                              // f32
    if c.msg is Player:
        m = f32(m + Player.ggg(caster, target))  // addss；仅 Player caster（@0x5705b0）
    red = f32(bau(60, target.stat(60)))          // double→f32；CritDamageReduction
    m   = (1.0f - max(0.0f, red)) * m * (forced > 0 ? forced : 1.0f)  // 全 f32
    res = res * (1.0 + (double)m)                // double
    if c.vx() != null && vx[+0x10] != 0:
        g = Player.ggb(player, 23, c.msa)        // f32
        res = res * (1.0 + (double)g)            // double

// 3) 仅暴击路径执行（非暴击在 0x4a1729 直接返回 base）
if isDirect && c.vq():
    if target.bpu() || (target is Enemy && byte[target+0x1D0] != 0):
        res = res * (double)parent.msw            // +0xAC parent（不是 c.msw）

critOut = crit
return res
```

**关键校正（`0x4a1659/0x4a1729/0x4a196f`）**：
1. `forced` 只在 `IsDirect` 为真时计算（`0x4a1659` 查栈参 `IsDirect`，`0x4a16b5` 才查 `CanCrit`）；`CanCrit=false` 恒不暴、不进随机/暴击乘区，但 `isDirect=true` 时仍会调用 `vq()`/读取 `parent`（`parent==null` 时 NRE）。不存在 forced 绕过 CanCrit。
2. 非暴击在 `0x4a1729` 直接跳 `0x4a196f` 返回 `base`：**不调 `wf/ggg/ggb`，也不执行 `msw`**；`msw` 只在 crit 路径且 `isDirect && c.vq()` 下执行（`target.bpu()` 真，或 target 是 Enemy 且 `byte[+0x1D0]!=0`）。
3. `msw` 用 `parent.msw`（`[c+0x18]+0xAC`），不是 `c.msw`；target 是 **Enemy** 而非 Player（旧 §15.2 的 Player 写法已废）。
4. `ggg` 只 `addss` 到 `m`，不是独立乘区；只在 `c.msg` 为 Player 时调用。
5. `gby23` 只在 crit 分支内、`ggg/m` 之后；`ggb` f32→double，`1+g` 再 `mulsd`。
6. `red` 是 f32；`max(0,red)`、`1-red`、乘 `m`、乘 `forced` 全 f32，再 `1.0+(double)` 乘 `res`。
7. `r>v` 相等为 false；`Random.value ∈ [0,1)` f32，采样值未 trace；`Random.value` 在 `bqg` 之前调用（数值等价，回调顺序按 asm）。

### 5.7 `Player.ggg(Player this, Character target)` @`0x5705b0` 【结构实·谓词未】

`wc` 暴击分支、caster 为 Player 时调用；f32，`addss` 到 `m`。

```text
s = 0.0f
if target == null || target[+0x10] == 0: return s
for (cond, status, bonus, perStack) in this.pxm[+0x3A8]:
    if condHit(cond, target):
        n = 1.0f
        if perStack && cond == 5 (SpecificStatus):
            n = target.controller.bmz(status)                   // @0x4ec620；controller 无效抛
        s += (float)n * bonus
for (cond, status, bonus) in this.pxo[+0x3B8]:
    if condHit(cond, target): s += bonus
return s
```

`condHit` 映射（`TargetStateCondition`）：

| cond | 名称 | 判定 |
|---:|---|---|
| 0 | Vulnerable | `target.controller != null && byte[target.controller+0x68] != 0`；controller 空走 `0x570bc3` 错误桩 |
| 1 | Stunned | `target.bpx() @0x6a1090`：controller 有效则 `byte[controller+0x69]!=0` |
| 2 | Slowed | `target.bpv() @0x6a0ed0`：`ctrl->njc[MoveSpeed=10]<0 \|\| ctrl->njd[10]<0 \|\| ctrl->nje[10]<1.0`（Dictionary<StatType,double>，缺省 0/0/1.0） |
| 3 | Elite | `target.bpu()` 虚调（Character 基类新址未定位；Enemy 覆写 `Enemy.bpu @0x7ed8f0`） |
| 4 | Immobilized | `target.bpz() @0x6a1330`：controller 有效则 `byte[controller+0x6a]!=0` |
| 5 | SpecificStatus | `Player.ggj(status, target) @0x570e40` |
| 6 | Distant | `Character.bqf(this, target) @0x6a1990`：两 transform 位置 3D 距离（`0x49fcc0` sqrt）`> 6.0f` |
| 其它 | — | false |

`bmz @0x4ec620`、`ggj`、`pxm/pxo` 填充均未闭合（cond 1/2/4/6 谓词已由新反汇编闭合）→ `rt.ggg(player,target)`。

### 5.8 `Player.ggb(Player this, int stat, AbilityData ability)` @`0x56fdd0` 【实·体】

```text
if ability == null || [ability+0x10] == 0: return 0.0f
s = get(this.pza[+0x4E8], (stat, ability))
for ((st, tag), v) in this.pzb[+0x4F0]:
    if st == stat && ability.Tags.Contains(tag):   // ws(tag) @0x4a2500 = Tags@+0x28 Contains
        s += v
return s                                           // f32
```

用于 `wb(Arcane)` 的 22、`wc` 暴击后的 23、`bqo` 的 2、`gha` 的 18。表写入者（`gbx/gcy/fzm/fzu`）未闭合，表内容运行时注入。

## 6. 目标侧乘区（`bqk → bqn → blw → bqo`）

### 6.1 `Character.bqk(Character target, AbilityData ability, DamageType type)` @`0x6a1e00` 【实·结构 / 谓词未】

返回 double；初值 `1.0`，**纯加和** `1+Σ`（`addsd`），无乘法/无随机。逐项（FORWARD §15.3；本次未再逐指令展开指纹）：

| 条件（均对本次 target） | 加到和的项（`bau(stat, attacker.stat(stat))`，double） |
|---|---|
| `hpFrac = f64(target.HP)/f64(MaxHealth)`；攻方 `[+0x15C]` bool 假且 `hpFrac > 0.8`，或该 bool 真 | `bau(29, DamageVsHealthy)`；攻方 bool 真时另加 `bau(30, …)`（见下行） |
| 攻方 `[+0x15C]` 假且 `hpFrac < 0.3`，或该 bool 真 | `bau(30, DamageVsInjured)` |
| `target.bpv()` | `bau(31, DamageVsSlowed)` |
| `target.bpx() \|\| target.bpz()` | `bau(43, DamageVsImmobilized)` |
| `target.controller` 有效且 `byte[ctrl+0x6C/0x6D/0x6E]` 分别非零 | 分别加 `bau(45/46/63, DamageVsBleeding/Poisoned/Burned)`（字节语义【推】） |
| `target.bpu()` | `bau(32, DamageVsElite)` |
| `target.bqf(attacker, target)` | `bau(58, DamageVsDistant)` |
| `target.controller` 有效且 `byte[ctrl+0x68] != 0` | `bau(40, VulnerableDamage)` |

HP 读 `target+0x118`（long）、MaxHealth 由 `stat(7)` 经 `bau`；攻方 bool 在 `attacker+0x15C`。`bpv/bpx/bpz/bqf` 未闭合（仅 `bpu`：基类 false、Enemy 为 EncounterType∈{1,2}、Player 覆写待查）。实现首选 `rt.bqk(caster,target,ability,damageType)` 整函数；内置基类需 `rt.predicate` + `rt.stat` + `rt.hp/maxHp`。

### 6.2 `Player.bqk(...)` @`0x572840` 【部分 / 未闭合】

首发（Player caster）与荆棘第二发（target 为 Player）共用。已验证前缀（`0x572840.asm`）：

```text
v = Character.bqk(this, target, ability, type)        // 0x572b2b；double
if target 有效 && target.bpu() && ability 有效:
    v += Player.gha(ability)                           // 0x574390；f32→double
// 之后遍历 this.pxl[+0x3A0]（List<(TargetStateCondition, StatusEffectData, DamageType, float, AbilityData, float, bool)>）
// 过滤 damageType == 入参 type、ggz(...)；condHit（同 ggg 的 0..6 表）在 ggz 与 ggh/ggj 间选择 bool；
// 命中取 xmm7（基础 float）否则 xmm8；bool 为真时 v *= (1+x) 累乘，否则 v += x；
// 随后继续处理 +0x360/+0x358 字典、+0x368/+0x370/+0x378 列表等至少三段条件表（ggz/ggh/bmz/ggb/…）
```

Player.bqk 的加法/乘法开关已观察到（`pxl` 段的 bool 决定加或乘 `(1+v)`），但四段以上条件表（`pxl/pzu/...`）、谓词 `ggz/ggh/ggj/bmz/bqf/bpx/bpv/bpz` 与表内容未闭合，不能凭 §15.3.1 的 bqo 表代替。**必须由 `rt.bqk(caster,target,ability,type)` 返回最终 double**；仅 `Character.bqk` 的 8 项和可作折中 fallback。`ability=null`（荆棘）时 `gha` 段与部分 ability 条件按有效对象判断跳过（【推】）。

### 6.3 `Character.bqn(AbilityData ability)` @`0x6a2390` 【实】/ `bqo`【实·体】/ `blw`【实·体】

返回 double。完整逐步（`0x6a2390.asm`）：

```text
sum = 1.0                                   // double
if ability == null: NRE
if ability.ws(0) (Tags@+0x28 contains 0): sum += bau(33, this.stat(33))    // BasicAttackDamage
if ability.ws(1):                          sum += bau(34, this.stat(34))    // StrongAttackDamage
if ability.ws(2):                          sum += bau(61, this.stat(61))    // SpecialAbilityDamage
pz = this.bqo(ability)                     // 虚槽 +0x248；Player 覆写；f32
sum += (double)pz                          // cvtss2sd; addsd
ctrl = this[+0x130]; if ctrl == null: NRE
lh = StatusEffectController.blw(ctrl, ability)   // double
return lh * sum                            // mulsd：blw 乘括号总和（含 bqo）
```

三个 `ws(w)` 是 `AbilityData.ws(w) @0x4a2500` = `ability.Tags @+0x28` 是否含 tag `w`；`bqn` stat 项全 double；`bqo` f32 升 double 加进括号；`blw` 在括号外乘。`controller` 空 NRE（`0x366ad0`）。`Character.bqn` 是唯一实现（Player 不覆写）。trace 的 `bpy_return` 为该函数返回；`player_bpz_return` 为 `bqo` 的 f32 返回。

### 6.4 `StatusEffectController.blw(controller, ability)` @`0x4ea690` 【实·体】

```text
prod = 1.0
for status in controller[+0x20]:
    if 0 >= status[+0x18]: continue             // 剩余时长/层? 浮点 <=0 跳过
    data = status[+0x10]; if data == null: NRE
    behaviors = data[+0x60]; if null: NRE
    for beh in behaviors:
        prod *= beh.virtual[+0x228](status, ability)   // bbv；double
return prod
```

默认 `StatusEffectBehavior.bbv @0x4c14e0` 返回常量 `1.0`；**唯一覆写** `AbilityTagDamageMultiplierBehavior.bbv @0x4bb680`：

```text
tag = this[+0x10] (int, AbilityTag)
if !ability.ws(tag): return 1.0
statusData = arg_status[+0x10]; if null NRE
if byte[statusData+0x21] != 0: stacks = int[arg_status+0x34]   // 否则 1
else stacks = 1
level   = int[arg_status+0x38]
bonus   = f32[arg_status+0x3C]
lv      = LeveledFloat(this+0x14).baw(level)     // f32
return 1.0 + (double)bonus * ((double)stacks * (double)lv)
```

每个 `AbilityTagDamageMultiplierBehavior` 对“本技能含该 tag”的状态给 `1 + bonus*stacks*baw(level)` 乘子，多状态/多行为连乘；无匹配为 1。函数体与唯一覆写闭合，剩余是运行时状态内容与 `status[+0x18]` 语义（【推】剩余时长/层数）→ 可内置并喂状态，或 `rt.blw(controller,ability)`。

### 6.5 `Player.bqo(AbilityData ability)` @`0x573b10` 【实·体】

返回 f32。`D = ModifiedStat.Damage = 2`，`T = ability.Tags`；`get(dict,key)` 缺键 0；加/乘均 `addss/mulss`。

```text
s = 0.0f
for (tag, v) in this.pxx[+0x400]:
    if T.Contains(tag): s += v
s += get(this.pyp[+0x490], ability)
d = ability.InheritsBuffsFrom @+0x30
if d != null && [d+0x10] != 0:
    s += ggy(this, ability, this.pyp, D)      // §6.6；= pyp[d] + pza[(D,d)]
r = 0.0f
cap = bau(14, this.stat(14))                  // double
cap64 = cvttsd2si(cap)
if cap64 > 0:
    raw = f32((float)int64[this+0x120]) / f32((float)cap64)   // 单精度；[+0x120] 为当前法力 long【推】
    if raw < 0: r = 0.0f
    else if raw > 1: r = 1.0f
    else: r = raw                             // NaN 不满足两比较，保留
s += r * this.pwu[+0x338]                      // f32
for ((st, tag), v) in this.pzb[+0x4F0]:        // 即 ggb(2)：不再额外查 pza[(2,a)]
    if st == D && T.Contains(tag): s += v
return s
```

`pyp/pza/pzb/pxx` 填充来源（`gbx/gcy/fzm/fzu` 等）与 `stat(14)` 内层未闭合；表内容运行时注入。`bqo` 不访问目标、不随机、无最终钳制；f32 返回被 `bqn` 升 double 加进括号。`0x573d6e–0x573df0`：`pyp[a]` 之后直接 `ggy(this,a,pyp,2)`（= `pza[(2,d)]+pyp[d]`，`d=a.InheritsBuffsFrom`），不存在额外的 `pza[(2,a)]` 项（旧稿此处多写一行，已删）。

### 6.6 `Player.ggy(Player this, AbilityData a, Dictionary<AbilityData,float> b, int c)` @`0x573ec0` 【实·体】

```text
if a == null: NRE
d = a.InheritsBuffsFrom @+0x30
if d == null || [d+0x10] == 0: return 0.0f
return f32(pza[(c, d)] + b[d])               // 先查 pza 再取 b[d]，addss
```

`rbx` 在 `0x573f44` 被换成 `d=a.InheritsBuffsFrom` 并保持；`b` 为形参（`bqo` 传入 `this.pyp`），`pza` 是 `this+0x4E8`；`a==null` 抛 NRE；`d` 空/无效返回 0；`b`/`pza` 为 null 会 NRE。`bqo` 调 `ggy(this,a,pyp,2)` = `pyp[d]+pza[(2,d)]`；`gha` 用同一函数但 `c=18`、`b=this[+0x498]`。

### 6.7 `Player.ggb` 见 §5.8。

### 6.8 `Player.gha(AbilityData ability)` @`0x574390` 【实·体】/ `Player.ggn` @`0x571cd0` 【实】

`gha` 用于 `Player.bqk` 首段（target 有效、`target.bpu()` 真、ability 有效时加项）：

```text
s = 0.0f
for (tag, v) in this[+0x408] (Dictionary<AbilityTag,float>):
    if ability.Tags.Contains(tag): s += v
s += get(this[+0x498] (Dictionary<AbilityData,float>), ability)
s += ggy(this, ability, this[+0x498], 18)     // = this[+0x498][d] + pza[(18,d)]
s += ggb(this, 18, ability)
return s                                       // f32
```

即 `gha = Σ_{[+0x408] tag∈Tags} v + [0x488][ability] + [0x488][d] + pza[(18,d)] + ggb(18,ability)`；`d=ability.InheritsBuffsFrom`。与 `bqo` 同构但字典字段不同（`+0x408/+0x498` vs `+0x400/+0x490`），索引 18（不是 2）；字段名/语义未在 dump 定位（【推】），表项运行时注入。

`ggn(float a, float b)`：`this[+0x344]=a; this[+0x348]=b`（两个 f32 写回，无返回）。

## 7. `Player.ggv(Player this, c ctx, Character target)` @`0x5722a0` 【未】

wl 仅在 `IsDirect && caster is Player`（类型检查）时调用；返回 double 乘进 `dmg`（在 `bqk/bqn` 之后、`msq` 之前）。已确认：初值 `1.0`；枚举 `Player.pxh[+0x380]` 的 `(AbilityData, float HalfAngle, float Bonus)`，对每项做角度/条件判断；不是通用玩家增伤。`pxh` 填充、角度判定与 `Bonus` 的加/乘方式、其它表均未闭合 → 必须 `rt.ggv(caster,ctx,target)`。以 trace `gcr_return` 为最终值。

## 8. 精度、转换与门控总表

### 8.1 f32 / f64 转换点

| 位置 | 精度与顺序 | 证据 |
|---|---|---|
| `bas`/`bau` | double 比较；NaN 原样 | `0x4b96a0/0x4b9770` |
| `bqj` | double 三项加（先元素再 65 再 1.0） | `0x6a1d20` |
| `bpg` | double `bau(5)` → **f32** 返回 | `0x6a0a60` |
| `gbd` | double `bau(39)` → `cvttsd2si` long | `0x5629c0` |
| `AttackScaling.baw` | f32 全程 | `0x4b98d0` |
| `Player.bpl` | `bau`/`gak`/`BaseDamage` double；`base` f32 升 double；最终 `cvttsd2si` | `0x5778a0` |
| `Player.gak` | double（`/100.0`、`+1.0`） | `0x562320` |
| `c.wb` | double `bqj`；Arcane 加项 `double(bau(28))*double(f32 ggb)` | `wb.asm` |
| `bqg` | stat4 double `bau` 后转 f32；`blx/bqh` f32 加；最终 double `bau(4)` 再转 f32 | `0x6a1b40` |
| `wf` | f32：`bau(5)`→f32，`msu/ghu` `addss` | `c__vq.asm` |
| `wc` 暴击乘区 | f32：`1-red`、`m`、`*forced`；最后 `1.0+(double)m` | `wc.asm` |
| `ggg/ggb/ggy/bqo/gha` | f32 内部/返回 | 各 asm |
| `bqn` | stat 项与 sum double；`bqo` f32→double；`blw` double；最后 double 乘 | `0x6a2390` |
| `blw/bbv` | double 乘/返回；`lv` f32 升 double | `0x4ea690/0x4bb680` |
| `ggv` | 返回 double（内部未） | 未 |

### 8.2 短路/门控清单（保持顺序）

| 门 | 位置 | 后果 |
|---|---|---|
| `caster!=null && [caster+0x10]!=0` | wl 基数 | 无效则 `baseLong=Eff.BaseDamage`（不调 bpl/wb） |
| `c.msa` 有效 | wl 的 `bqn` 段、`wb` Arcane | 无效跳过 `bqn`；Arcane 不加 `gby22` |
| `IsDirect` | wl 的 `ggv/vu·msv`、`wc` 的 forced/msw | 关闭对应乘区；`wc` 的 msw 还要求 `vq` 与 crit |
| `CanCrit` | `wc` 暴击分支（`forced` 的计算本身不受其门控） | false 恒不暴，不走 `wf/ggg/ggb/msw`；`isDirect=1` 时仍先算 `forced`（调 `vq()`/读 parent，parent==null 抛） |
| `c.vq()` | `vu`、`wc` forced/msw | 非同一施法者/技能/非 Player 则 vu=1、无 forced、无 msw |
| `c.msp` / `parent.msp` | `vu`、`wc forced` | 任一为真则无 vu 追加、无 forced |
| `parent.msz > 0` | `wc` forced | 且 `CanCrit=true` 才进入不抽随机必暴；否则 `bqg > Random.value`（`CanCrit=false` 恒不暴） |
| `SourceHitFraction <= 0` | wl 整段 | 走完整首发；>0 走 double 连乘，crit=false，不调 wc/range/bqk/bqn/ggv/msv/vu |
| `bqn` 的 ability/controller | `Character.bqn` | null/无效抛异常 |
| `bqo` 的 `cap64>0` | 法力项 | 不满足 `r=0`，仍 `+0*pwu` |
| `ggb` 的 ability 有效 | `ggb` 入口 | null/无效返回 0 |
| `ggy` 的 `d` 有效 | 继承项 | 不满足返回 0 |
| `ggg` 的 target 有效 | `ggg` 入口 | 无效返回 0 |
| `blx/blw` 的 `0 >= status[+0x18]` | 状态循环 | 跳过该状态内 behaviors |
| `wc` 非暴击 | `wc` 0x4a1729 | 直接返回 base，**无 msw** |

### 8.3 随机点

| 点 | 位置 | 消费 |
|---|---|---|
| `Random.value()` f32 `[0,1)` | `wc` 普通暴击；`c.vt`；荆棘 crit2 | `bqg > v`；`wc` 与第二发各自独立抽样 |
| `Random.Range(0.9f,1.1f)` | wl 首发 | f32→double 乘 `wc`；未 trace |
| `gbf` 等 | 首发闭式未发现 | — |

## 9. 对既有规格的校正与置信度

针对 [damage-effect-wl.md](damage-effect-wl.md) §3 / FORWARD §15（已按指令复核）：

| # | 既有写法 | 校正 | 置信度 |
|---:|---|---|---|
| 1 | bas: `50→0.9` | `50→+inf`；`60→1.0`、`40→0.9` 保留 | 高（跳转表） |
| 2 | `vx/vy` 检查 `[+0x10]!=0` | 只做类型检查；有效性由调用方检查 | 高（`0x4a0fb0/0x4a1030`） |
| 3 | `gak` 为 f32 | 返回 double；`1.0 + bau(k,stat(k))/100.0`，k=`fzh` 0/1/2 | 高（`0x562320`） |
| 4 | `Player.bpl` 内 `gak` f32 | `gak` double；`base` f32 升 double；`BaseDamage` 升 double；顺序 `(b3+t20)` | 高（`0x5778a0`） |
| 5 | `wc` 非暴击也走 `msw`；`forced` 无视 `CanCrit`；msw 条件 `target is Player` | `forced` 在 `IsDirect=1` 时计算（不受 `CanCrit` 门控；`CanCrit=false` 仍调 `vq()` 并读 parent，parent==null 时 NRE，但 `crit=0` 直接返回、不使用 forced）；非暴击直接返回（无 msw）；`Random.value` 先于 `bqg`；msw 条件 `target.bpu() || (target is Enemy && byte[+0x1D0]!=0)`，乘 `parent.msw` | 高（`wc.asm`） |
| 6 | `bqg` 的 controller 来源含糊 | `blx(target.controller, caster)`；`bqg = f32(bau(4, f32(bau(4, stat4)+blx+bqh)))` | 高（`0x6a1b40`） |
| 7 | `blw` 【未】 | 已闭合为状态 behaviors 的 `bbv` 连乘；唯一覆写 `AbilityTagDamageMultiplierBehavior.bbv` 公式已给 | 高（`0x4ea690/0x4bb680`） |
| 8 | `bqo` 与 `blw` 关系 | `bqn = blw * (Σstat项 + bqo)`，`bqo` 在括号内，`blw` 在外 | 高（`0x6a2390`） |
| 9 | `Player.bqk` “未闭合” | 已验证前缀：`Character.bqk` + `gha` 项 + `pxl` 表（按 DamageType 过滤、按 bool 加或乘 `(1+v)`）+ `+0x360/+0x358/+0x368/+0x370/+0x378` 至少四段表；数值仍必须 `rt.bqk` | 中高（`0x572840`） |
| 10 | `Player.ggy` 第二键 | 对 `d=InheritsBuffsFrom`：`pza[(c,d)] + b[d]`；`bqo` 用 `c=2,b=pyp`；`gha` 用 `c=18,b=[+0x498]` | 高（`0x573ec0`） |
| 11 | `ggb` 只用于 stat22/23 | 也用于 `bqo` stat2、`gha` stat18 | 高（调用点） |
| 12 | `Character.bqk` 只列 8 项 | 8 项结构可信；`hpFrac` 条件、`[+0x15C]`、`bau(29/30)` 双项、`bpu→32`、`controller+0x68→40` 等沿用 §15.3；谓词 `bpv/bpx/bpz/bqf` 仍未闭合 | 中（§15.3 复核） |
| 13 | `bqo` 在 `ggy` 之外再查 `pza[(2,ability)]` | `0x573dcb` 直接 `ggy(this,a,pyp,2)`、`0x573df0` 后进入法力项；无额外 `pza[(2,a)]` 查找；继承贡献全在 `ggy` 内 | 高（`0x573b10.asm`） |

**存疑/未决**：
- `Player.fzh` 选择语义与 `Player.gak` 数值（U-005）。
- `Player.bqk` 全部条件表（`pxl/pzu`、`+0x358…`）与 `ggz/ggh/ggj/bmz`（U-004）。
- `Character.bqk` 的 `bpv/bpx/bpz/bqf` 谓词与状态字节语义；`bpu` 的 Player 覆写/字段 `+0x1D0`（U-007 组）。
- `Player.bqh`（U-008）、`blx` 的 `bcg` 覆写（`SourceCritChanceBonusBehavior` RVA/公式）、`bqg` 的 `stat(4)` 外层。
- `Player.ghu`、`Player.ggg` 的谓词/`bmz/ggj`、`Player.ggv`（U-009/U-010）。
- `gfk` 的 `gfj/bfy`（`vw` 数值，U-012/U-013）。
- `Character.bpl` 基类（非 Player 施法者，U-001/U-002）。
- `ggb/bqo/gha` 表项内容与 `stat(14)` 内层（U-006 组）；`bqo` 法力项 `+0x120` 语义为【推】。
- 所有 `Random` 采样与 `stat(n)` 数值当前 trace 未记录（见 `docs/requests/probe-readout-v2.md`）。

## 10. 给实现者的接口建议与验收检查点

### 10.1 `children.js` 纯函数与 `rt` 切面

| 导出/回调 | 输入 | 返回 | 说明 |
|---|---|---|---|
| `bas(stat)` / `bau(stat,v)` | int, double | double | 纯；bau 对 NaN 不钳 |
| `bqj(self,type,rt)` | Character 视图, int | double | `rt.stat(self,idx/65)`；`bau` 内置（`idx=bpuIndex(type)`） |
| `bpg(self,rt)` | | f32 | `rt.stat(self,5)`；`bau(5,·)` 内置 |
| `gbd(player,rt)` | | long | `rt.stat(player,39)`；`bau(39,·)` 内置、向零截断 |
| `gak(player,rt)` | | double | 需 `rt.fzh(player)` + stat；`bpl` 另可接受 `rt.gak(player)` 直接给值（否则回退 `rt.fzh`+stat 本地算） |
| `bpl(character, baseDamage, base, rt)`（基线稿曾名 `playerBov`） | Character, int64, f32（`base`=scaling） | int64 | 用 `rt.gak(player)` 或 `rt.fzh`+stat、`rt.stat`；对齐 `wl.js` 的 `rt.bpl` |
| `vw(ctx,rt)` | | int | 优先 `c.mtc` 覆盖；否则顺序门：`vx` 有效（`rt.isCharacterValid`）→ `c.msa` 有效（`rt.isAbilityValid`）→ `rt.isAbilityBookValid()` → `rt.gfk(caster,ability)`（不调 `rt.vw`，避免递归） |
| `wb(ctx,damageType,rt)` | DamageType | double | `rt.stat`（内置 `bqj`）；Arcane 另需 `rt.isAbilityValid`、`rt.ggb(player,22,ability)` |
| `vq(ctx,rt)` / `vu(ctx,rt)` / `vx(ctx)` / `vy(ctx,rt)` | ctx | bool/f32/Player/Enemy | `vq` 需 `rt.isCharacterValid`（`parent.caster==null` 分支）与 `rt.isAbilityValid`（`c.msa` 有效性）；`vu` 经 `vq` 间接依赖同两回调；仅 `vx/vy` 是纯类型结构检查、不做有效性 |
| `wf(ctx,a,rt)` | ability | f32 | `rt.stat(caster,5)`、`rt.ghu(caster,a)`、`rt.isCharacterValid`、`rt.isAbilityValid`；`a` 判同对象 |
| `wc(ctx,baseLong,target,canCrit,isDirect,rt)` | int64, Character, bool, bool | `{value,crit}` | 必须 `rt.bqg`、`rt.randomValue`、`rt.ggb(player,23,ability)`、`rt.ggg(caster,target)`、`rt.stat(target,60)`、`rt.stat(caster,5)`（经 `wf`）、`rt.ghu(caster,ability)`（经 `wf`）、`rt.isAbilityValid`、`rt.isCharacterValid`、`rt.bpu(target)`（或回退 `rt.isEnemy`/`target.isEnemy` + `target.encounterType`）、`rt.isEnemy(target)` + `target.isEncounterBoss`（Enemy +0x1D0）；`CanCrit=false` 时 `isDirect=true` 仍会算 forced 并调 `vq()`/读取 `parent` |
| `bqn(character,ability,rt)` | | double | `ws(0..2)`（`ability.tags` 或 `rt.ws`）；`rt.stat(character,33/34/61)`（按 ws 分支）；内置 `bqo`；`rt.blw(controller,ability)` |
| `bqo(character,ability,rt)` / `playerBpz(player,ability,rt)` | | f32 | 读 `player.pxx/pyp/pza/pzb`；`rt.stat(player,14)`、`rt.ggb(player,2,ability)`、`rt.isAbilityValid`（经 `ggy`）；非 Player 返 0 |
| `ggb(player,stat,ability,rt)`（未导出） | | f32 | 整函数走 `rt.ggb(player,stat,ability)`；内部表 `player.pza/pzb`，数据侧未闭合 |
| `gha(player,ability,rt)`（未导出） | | f32 | 整函数走 `rt.gha(player,ability)`；字段 `+0x408/+0x498` 的表 |
| `ggy(player,ability,modifiedStat,rt)` | | f32 | 读 `player.pyp`/`player.pza`；`rt.isAbilityValid`；`modifiedStat` 为继承表键（`bqo` 传 2） |
| `bqg(caster,target,ability,rt)` | | f32 | `rt.stat(caster,4)`、`rt.isCharacterValid(target)`、`rt.blx(target.controller,caster)`、仅 caster 为 Player 时 `rt.bqh(caster,target,ability)`（否则基类 0）；`bau(4,·)` 内置 |
| `blx(controller,attacker,rt)`（未导出） | | f32 | 整函数走 `rt.blx(controller,attacker)`；状态遍历与 `bcg` 未闭合 |
| `blw(controller,ability,rt)`（未导出） | | double | 整函数走 `rt.blw(controller,ability)`；状态遍历 + `bbv` 唯一覆写（已闭合，可在 rt 侧内置） |
| `ggv(caster,ctx,target,rt)`（未导出） | | double | **必须** `rt.ggv` |
| `bqk(caster,target,ability,type,rt)`（未导出） | | double | **必须** `rt.bqk`（Player 覆写）；基类 8 项可作 fallback |

`ctx` 传给子函数最小字段（按 `children.js` 实际读取）：`caster`（施法者，对应规格中的 `c.msg`）、`ability`（对应 `c.msa`）、`parent`（对应 `c.parent`）、`msu(f32)`、`msp(bool)`、`mtc(Nullable<int> 或 null)`；`vu` 另读 `parent.mta`，`wc` 读 `parent.msz`/`parent.msp`；`msq`/`msr` 仅 `wl` 本体直接使用。`vx/vy` 只看 `caster`；`vw` 经 `vx` 看 `caster`。

实现实际导出（`kernel/src/damage/children.js`，22 个）：`bas`、`bau`、`bpuIndex`、`bqj`、`bpg`、`gbd`、`gak`、`bpl`、`vq`、`vx`、`vy`、`vu`、`vw`、`wf`、`wb`、`ggy`、`playerBpz`、`bqo`、`bqn`、`bqg`、`bpu`、`wc`。`ggb/gha/ggv/blx/blw/bqk` 未导出为纯函数（整函数未闭合），一律留 `rt` 回调；非 Player 施法者不调用 `rt.bqh`（基类恒 0）。`pza` 实现采用 `Map<ability, Map<stat,float>>`，`pyp` 为 `Map<ability,float>`；`ggy` 直接读 `player.pyp/player.pza`。

### 10.2 验收检查点（对应 trace 事件）

| trace 事件 | 预测/检查 |
|---|---|
| `wl_enter` | `attack_scaling_hex` 解出的 Base/PerLevel 与 `base_damage`；`mst/msq/msr/msp/msz/msw/mta` 与 ctx 偏移一致；不可用 `primary_target_ptr` 代替 `targets_ptr` 元素 |
| `bov_return` | `bpl` 复算 == `result`（long）；`scaling` 应等于 `f32(mst+baw(vw))`；无 `bov_return` 说明 caster 非 Player 或无效（前者需 `rt.bpl`） |
| `vm_return` | `bqj + Arcane 项` 复算 == `result`（double） |
| `vn_return` | `input` 应等于 `double(trunc(bov_result*vm_result))`；`crit` 与 `result` 按 §5.6；`result` 是 `msq/bqk/bqn/ggv/msv` 前值 |
| `player_bpv_return` / `character_bpv_return` | 与 `rt.bqk`/`Character.bqk` 复算一致；`player_bpv` 只能运行时验证 |
| `bpy_return` | `bqn` = `sum+bqo` × `blw`；`player_bpz_return` 与 `bqo` 内表/法力项一致 |
| `gcr_return` | 与 `rt.ggv` 一致；未闭合，只作采样对照 |
| 命中后 trace（`vp/vt/gih/ghy`） | 只验调用门/参数，不把返回值算入伤害 |
| 荆棘第二发 | 需新事件（`gbd/bqj/bpg/bqg/bpv2/bqa2`）才能逐操作数对拍；当前可观察额外 `player_bpv_return`/`bpy_return`/`bov_return(base_damage=0, scaling=0.3)`，但这些额外事件已确认来自 bqp/状态层，不是 wl 闭式（见 damage-effect-wl §6 与 docs/recon/trace-findings.md） |

数值单测建议：`bau(50, 5.0)==5.0`、`bau(60, 1.2)==1.0`、`bau(4, 0.9)==0.85`、`bau(13, 0.85)==0.8`、`bau(60, NaN)` 保持 NaN；`bqj(0)=1+b23+b65`；`wc` 非暴击不调 `bau(5)/ghu/ggb/msw`（但 `isDirect=1 && vq && !msp` 时仍会先求值 forced/读 parent；`CanCrit=false` 时 `crit` 恒 false、结果不用 forced；`vq` 真且 parent==null 则抛）；`wc` 普通路径先 `Random.value` 后 `bqg`；`Player.bpl` 的 `bau(20)` 截断先于乘；`ggy` 仅一层继承、`bqo` 不另查 `pza[(2,a)]`；`bqo` 缺键=0、`cap64<=0` 时 `r=0`、`raw` clamp 与 NaN；`bqn` 的 `bqo` 在 `blw` 括号内；`bbv` 未匹配 tag 返回 1。

### 10.3 新二进制（2026-12-31，DLL `ac597e35…`）复核记录

- **闭式结论**：`wl` 本体、`c.wf/ggb/ggg/ggy/ggv/ggn/gha/ghu`、`Character.bqk/bqn/blw/blx/bqg/bpg/bpn/bpu?`（bpu 基类未定位）、`Player.bpl/gak/ggb/ggy/ggv/ghu/gha` 的旧闭式结论仍成立；所有已映射函数只发现地址/字段位移，未发现算术或分支语义变化。
- **因新反汇编补全**：`Character.bpv`（Slowed）、`bpx`（Stunned）、`bpz`（Immobilized）、`bqf`（Distant）四谓词；`Player.bqh` 结构（`ghg` + `pxk` + `pxn` + `bam`）；`Player.bqk` 尾段（`bpx/bpz` 后读 `player+0x34c`）；`Player.ggn`（旧 `gck`）体为 `[+0x344]*=a; [+0x348]*=b`。
- **字段位移**：Player 表字段整体 +0x10（如 `pxh +0x380`、`pxl +0x3A0`、`pxm +0x3A8`、`pxo +0x3B8`、`pzu +0x588`、`qae +0x5BC`、`pxx +0x400`、`pyp +0x490`、`pza +0x4E8`、`pzb +0x4F0`、`pwu +0x338`）；`bqh` 新表 `pxk +0x398`、`pxn +0x3B0`。完整对照见 [docs/recon/rebuild-wl.md](../recon/rebuild-wl.md)。
- **仍未闭合**：`Player.ggv` 全部条件表、`Player.bqk` 表语义、`blx/bcg`、`bqg` 外层、`ghg`、`ggj`、`bam`、`bqg`/`bpy` 的各表内容；`Character.bpu` 基类新址未定位，`Enemy.bpu @0x7ed8f0` 未展开。

## 11. 证据索引

- `FORWARD-DAMAGE.md` §15.1（wl 基数/逐目标）、§15.2（暴击/强制/其它）、§15.3/§15.3.1（bqk/bqn/bqo/ggb/ggy 表）、§15.4（荆棘）；§3 为早期版本，其已知冲突见 §9。
- `.audit/spec-wl/reanchor/`（新二进制；旧 1.0.5 反汇编保留于 `.audit/spec-wl/`）：
  - `wl.asm`、`wc.asm`、`c__wf.asm`、`wb.asm`、`vp.asm`、`vt.asm`、`vq.asm`、`vu.asm`、`vw.asm`、`vx.asm`、`vy.asm`
  - `0x4b96a0.asm`（bas）、`0x4b9770.asm`（bau）、`0x4b98d0.asm`（baw）、`0x5629c0.asm`（gbd）、`0x6a0a60.asm`（bpg）、`0x6a1d20.asm`/`bqj.asm`（bqj）
  - `Player__bpl.asm`/`0x5778a0.asm`、`Player__gak.asm`/`0x562320.asm`、`Player__fzh.asm`/`0x55b380.asm`、`Player__gfk.asm`/`0x56e340.asm`、`Player__ggg.asm`/`0x5705b0.asm`、`0x56fdd0.asm`（ggb）、`0x5773a0.asm`（ghu）、`0x5722a0.asm`（ggv）
  - `0x6a1b40.asm`（bqg）、`0x4ea990.asm`（blx）、`0x570ff0.asm`（Player.bqh）、`0x573b10.asm`（bqo）、`0x573ec0.asm`（ggy）、`0x574390.asm`（gha）、`0x571cd0.asm`（ggn）、`0x6a2390.asm`（bqn）、`0x4ea690.asm`（blw）、`0x4c14e0.asm`（bbv 默认）、`0x4bb680.asm`（AbilityTag bbv）（bcg/bqh 默认：ICF 零返回 stub，新址未唯一映射，无对应 .asm）
  - `0x6a1e00.asm`（Character.bqk）、`0x572840.asm`（Player.bqk）、`0x7ed8f0.asm`（Enemy.bpu）、`0x7f6450.asm`（Enemy.cxa）
  - `0xeb50.asm`/`0xebe0.asm`（bqp/bqk 转发器）、`round.asm`（Math.Round）；`0x4a2500.asm`（AbilityData.ws）
- `dump.cs` 字段：`DamageEffect`（dump.cs:375390 起）、`AbilityEffect`（375192）、`LeveledFloat`（376667）、`Character`/`Player`/`Enemy`、`StatusEffectBehavior`（`bcg` 377221）、`AbilityTagDamageMultiplierBehavior`（`bbv` 覆写）、`TargetStateCondition`。


> **重锚（2026-12-31，新 DLL `ac597e3569650fb4c7f5a00dcdd78c92feefe3c66bacec8981326fc60c24cd2b`）**：本文 RVA 与符号名已按新二进制重锚；旧 1.0.5 名称/RVA 对照、逐函数差异与未映射项见 [docs/recon/rebuild-wl.md](../recon/rebuild-wl.md)。证据指针 `.audit/spec-wl/reanchor/0x<新RVA>.asm` 为按新二进制重生成的反汇编副本；ICF stub（旧 `0x4c0030`）与 `Character.bqa` 基类（旧 `0x698760`）未唯一映射，已在相应处标注。

---

*范围边界*：`bqp`、`msj`、`c.vp/vt/gih/ghy` 内部、`Enemy.cxa` 处决具体结算不在本文；`bqg/blx/bqh` 与 `wc` 仅覆盖首发闭式路径所需部分。`wl` 本体与第二发（荆棘）触发/参数见 [damage-effect-wl.md](damage-effect-wl.md) §2/§7。
