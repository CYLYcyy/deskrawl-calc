# wl 首发闭式子函数规格（`wl-children`）

> 范围：`DamageEffect.wl @0x4a57b0` **首发闭式**内实际调用的子函数（含荆棘第二发共用的乘区）。`wl` 本体见 [damage-effect-wl.md](damage-effect-wl.md)；`bqa`/受击结算不在本文展开；`c.va/ve/ged/gdu` 等命中后回调只列调用门。
> 真源：`C:\Code\DeskrawlProbe\docs\research\FORWARD-DAMAGE.md` §15（§15.2/15.3 已被指令级复核局部校正，以本文 §9 为准）；`C:\Code\Deskrawl-Reverse\data\schema\dump.cs`；本文所有 RVA 对应 `GameAssembly.dll` sha256 见证据文件头（a70ffe4a…）。反汇编片段在 `.audit/spec-wl/*.asm`。
> 本文只写机制与证据，不复述过程。

## 0. 阅读约定与状态图例

| 标记 | 含义 |
|---|---|
| 【实】 | 指令级闭合：给定输入即可复算出与游戏一致的值/布尔（不含外围采样或表内容） |
| 【实·体】 | 函数体与算术闭合，但数值依赖运行时表/状态内容（须由 `rt` 注入或快照） |
| 【推】 | 由字段名/调用形态归纳，未逐指令证明 |
| 【未】 | 关键分支或语义尚未闭合，必须走 `rt` 回调（或探针补记） |

通用记号：`stat(n)` = `Character` 虚属性 getter（槽 `+0x1D8`，内层合成未闭合，走 `rt.stat(n)`）；`baf(i, v)`/`bad`/`bpu` 见 §1–§2；`trunc_i64(x)` = `cvttsd2si`（向零截断）。

## 1. 公共基础：`bj.bad` / `bj.baf`

### 1.1 `bj.bad(int stat)` @`0x4b81c0` 【实】

按 `stat` 返回 double 上限常量。跳转表 12 项（`0x4b8230`，基址由 `0x4b81d8 lea r8,[rip+…]` 给出），常量地址：`0x373c8f0=1.0`、`0x373c8d8=0.9`、`0x373c8c8=0.8`、`0x373c8d0=0.85`、`0x373cd50=+inf`。

| stat | cap | stat | cap |
|---:|---:|---:|---:|
| 4, 22, 37 | 0.85 | 40 | 0.9 |
| 13 | 0.8 | 49 | 0.9 |
| 50 | **+inf** | 51, 52, 53, 54, 55 | 0.9 |
| 56, 57, 58, 59 | **+inf** | 60 | **1.0** |
| 61, 62, 63 | +inf | 64 | 0.9 |
| 其它（含 0–3、5–12、14–21、29–36、…） | +inf | | |

> 校正：FORWARD §3.1 表的“50→0.9”与跳转表不符：`50→+inf`；`60→1.0`、`40→0.9` 核对一致。

### 1.2 `bj.baf(int stat, double v)` @`0x4b8290` 【实】

```text
cap = bad(stat)                 // double
if isNaN(v): return v           // ucomisd / jp：NaN 原样穿透
return v < cap ? v : cap        // 等价 min(v, cap)；-inf 原样，+inf 被钳到 cap
```

调用约定：`ecx=stat, xmm1=v`（double），返回 double。

## 2. 属性阅读函数

### 2.1 `Character.bpu(int type)` @`0x697fa0` 【实】

返回 double；纯 `addsd`：

```text
idx = (type >= 0 && type <= 5) ? 23 + type : 23   // 0→23,1→24,2→25,3→26,4→27,5→28；表外/负数→23
return 1.0 + baf(idx, this.stat(idx)) + baf(65, this.stat(65))
```

顺序：先元素项，再 `baf(65)`，最后 `+1.0`，double 左结合。`this` 虚分派到 Player 覆写。荆棘用 `bpu(target,0)=1+baf(23,stat23)+baf(65,stat65)`。

### 2.2 `Character.boq()` @`0x696cf0` 【实】

```text
return f32(baf(5, this.stat(5)))    // baf 结果 double → cvtsd2ss；只读暴击伤害属性
```

仅荆棘 `crit2` 时用 `1 + (double)boq(target)`；无暴击伤害减免/gcd/gby（见 damage-effect-wl §2.7）。

### 2.3 `Player.fxd(Player target)` @`0x557260` 【实】

```text
return cvttsd2si(baf(39, target.stat(39)))    // 向零截到 long；Thorns 属性
```

caller 先判 `fxd > 0`，再转 double 作荆棘基数。

### 2.4 `Player.fwk()` @`0x556bc0` 【实·体】 / `Player.fvh()` @`0x54ff30` 【未】

先 `k = fvh(this)`（返回枚举 0/1/2），按 k 映射到 stat 下标 0/1/2 调 `baf(k, stat(k))`，然后：

```text
fwk = 1.0 + (double)baf(k, this.stat(k)) / 100.0    // divsd 100.0 后 addsd 1.0；结果 double
```

> 校正：现有 §3 写“fwk 为 f32”不准确；返回与中间均为 **double**。`fvh` 枚举选择（0/1/2 对应何属性）与内部状态读取未闭合；数值需 `rt.fwk` 或补记 `fvh`。

## 3. 基数链（`c.vh → AttackScaling.bah → c.mst → caster.bov → c.vm`）

### 3.1 `AttackScaling.bah(int level)` @`0x4b83f0` 【实】

`LeveledFloat`（`+0x0 Base`、`+0x14 PerLevel`，各 `ObscuredFloat`，解码 `0x45fae0`）：

```text
return Base + PerLevel * (float)max(0, level - 1)     // 全程 f32：cvtdq2ps; mulss; addss
```

### 3.2 `c.vh()` @`0x49f850` 【实·体】；依赖 `Player.gbh` @`0x562b10` 【部分】

`c.mtc` 为 `Nullable<int>`（`+0xD0` bool、`+0xD4` int）。`vh` 返回覆盖值（存在时），否则 `gbh(player, c.msa)`；`gbh` 化简：

```text
gbh(player, ability) = max(1, gbg(player, ability) + (singleton_valid ? bfj(singleton, ability) : 1))
```

`singleton = [[global+0xB8]]`（与 `c.va` 事件全局对象同一处）；`singleton_valid` 要求非空且 `[+0x10]!=0`。`gbg @0x5629f0` 与 `bfj @0x4d4400` 尚未反汇编 → `vh` 数值依赖 `rt.gbh(caster, ability)`/`rt.vh(ctx)`；`max(1,…)` 与单例门已闭合。证据：`.audit/spec-wl/vh.asm`、`0x562b10.asm`。

### 3.3 `Player.bov(long baseDamage, float scaling)` @`0x56bfd0` 【实·体】

虚槽 `+0x1F8`（Player 覆写）。反汇编逐步：

```text
b20 = baf(20, this.stat(20))          // double
t20 = cvttsd2si(b20)                  // int64
b3  = baf(3, this.stat(3))            // double
sum = b3 + (double)t20                // addsd
fw  = fwk(this)                       // double
x   = (double)scaling * sum           // scaling 是 f32 入参，cvtss2sd 后 mul
x   = x + (double)baseDamage          // BaseDamage int64，cvtsi2sd
return cvttsd2si(fw * x)              // 结果 long，向零截断
```

等价：`trunc_i64(fwk * (double(BaseDamage) + double(scaling) * (baf(3,stat3) + (double)trunc_i64(baf(20,stat20)))))`。`BaseDamage` 可为负/任意 long。`fwk` 依赖 `fvh` → 需 `rt.fwk`；其余可复算。

### 3.4 `Character.bov(long, float)` @`0x696e00` 【未】

非 Player 施法者（如 Enemy caster）虚调到基类，本次未展开；trace 的 `bov_return` 仅来自 `Player.bov`。实现：`caster.bov` 按虚身份分派；非 Player 走 `rt.bov`，不得套 Player 公式。

### 3.5 `c.vm(DamageType a)` @`0x49ff50` 【实】

```text
s = caster.bpu(a)                                    // double；caster=c.msg，null→NRE
if a == 5 (Arcane) && caster is Player && c.msa valid:
    g = Player.gby(caster, 22, c.msa)               // float
    if !(g == 0.0f) || isNaN(g):                    // ucomiss + jp：NaN 也进入
        s += baf(28, caster.stat(28)) * (double)g   // double mul/add
return s
```

`caster==null` 已在 wl 侧门控。`gby` 的 stat22 表项运行时注入（`rt.gby`）。证据：`.audit/spec-wl/vm.asm`。

## 4. 上下文谓词与类型转换（`vb/vi/vj/vf`）

### 4.1 `c.vb()` @`0x49f270` 【实·结构】

```text
if c.msg == null || !(c.msg is Player): return false
parent = c[+0x18]
if parent == null: NRE（实际先解引用，Unity == 语义）
return (c.msg == parent.msg) && (c.msa == parent.msa)   // Unity ==：null 与无效对象等价
```

`parent` 为 null 的路径按代码先解引用；wl 的 `vf`/`vn` 调用点另有 parent 门。**校正**：`c.msg` 非 Player 时 `vb` 立即 false（Enemy 施法者不走 `vf/forced/msw`）。

### 4.2 `c.vi()` @`0x49fad0` 【实】 / `c.vj()` @`0x49fb50` 【实】

- `vi`: 读 `c.msg`（`+0x58`），仅 IL2CPP 类型检查（Player 类型对象）；通过则原样返回 `[c+0x58]`，否则 null。**不检查 `[+0x10]`**。
- `vj`: 读 `c.msg`（`+0x58`，与 `msg` 同字段），仅类型检查（Enemy）；通过则返回该引用（可能无效），否则 null。**不检查 `[+0x10]`**。

调用方负责有效性：
- `vn` 的 `gby23`：先 `vi()!=null` 再 `[vi+0x10]!=0`，再调 `gby`。
- `ve`：`c.vi()` 后按 `[+0x10]!=0` 判有效。
- 荆棘第二发：`c.vj()` 后由 `wl` 检查 `enemy!=null && [enemy+0x10]!=0 && [enemy+0x128]==0`（damage-effect-wl §2.7）。

**校正**：现有 §3 的“vi/vj 有效对象才返回”不准确；实现拆成“类型测试 + 调用方有效性门”。

### 4.3 类型测试与 `c.vf()` @`0x49f770` 【实】

```text
if c.vb() && !c.msp && c[+0x18] != null && !parent.msp:
    return f32(parent.mta)        // +0xC4
else:
    return 1.0f
```

`vb()` 先执行，`parent==null` 会在 `vb` 内 NRE；wl 的 `IsDirect` 路径先查 `parent!=null`。`vf` 与 `mta` 是“同一施法链、非持续伤害”的追加倍率，不读目标。

## 5. 暴击链（`Random.value → bpr → vq/gdq → gcd → gby → msw`）

### 5.1 `Character.bpr(Character target, AbilityData ability)` @`0x697dc0` 【部分：结构实 / bli·bps 未】

调用点：`vn` 普通暴击判定**先**抽 `Random.value()`（`0x4a0213`），**再**算 `bpr(caster,target,c.msa)`（`0x4a0230`），`crit = (r > v)`；荆棘 `crit2`：`bpr(player target, enemy, null)` 与 `Random.value` 比较。

```text
xmm7 = f32(baf(4, this.stat(4)))                       // double→f32
xmm6 = 0.0f
if target != null && target[+0x10] != 0:
    ctrl = target[+0x130]
    if ctrl == null: NRE (0x365eb0)
    xmm6 = bli(ctrl, this)                             // f32；controller 来自 target
x0 = this.bps(target, ability)                         // 虚槽 +0x218；f32
xmm7 = xmm7 + xmm6                                     // addss
xmm0 = x0 + xmm7                                       // addss
res  = baf(4, (double)xmm0)                            // 再封顶
return cvtsd2ss(res)                                   // f32
```

即 `bpr = f32(baf(4, f32(baf(4, this.stat(4)) + bli(target.controller, this) + this.bps(target, ability))))`。`this` 是攻击方；`bps` 虚槽 `+0x218`：基类 `Character.bps @0x4c0030` 恒 0，`Player.bps @0x5657c0`【未】。`bli` 见 §5.4。返回值 0..1 概率（baf(4) 上限 0.85）；`vn` 用 f32 比较 `r > Random.value`（NaN 为 false）。

### 5.2 `c.vq(AbilityData a)` @`0x4a0510` 【实·体】/ `Player.gdq` 未

```text
if c.msg == null || [c.msg+0x10] == 0: return 1.5f     // 施法者无效回退
m = f32(baf(5, caster.stat(5)))                       // CritDamage；double→f32
if a != null && c.msa != null && a == c.msa (Unity ==):
    m = m + c.msu                                      // addss f32（+0xA4）
if caster is Player && a != null && [a+0x10] != 0:
    m = m + Player.gdq(caster, a)                      // addss f32；@0x56bad0
return m
```

`a == c.msa` 用 Unity `==`；`gdq` 门只要求 `a` 有效（Player 身份由 caster）；`msu` 是 f32。

### 5.3 `Player.gdq(Player this, AbilityData a)` @`0x56bad0` 【未】

仅 `c.vq` 内、Player caster 且 `a` 有效时调用；返回 f32 直接 `addss` 到暴击加成 `m`。需 `rt.gdq(player,ability)`；不参与暴击后的 `gby23`。

### 5.4 `StatusEffectController.bli(Character attacker)` @`0x4e9490` 【实·体】/ `bcg` 未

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

默认 `StatusEffectBehavior.bcg @0x4c0030` 恒 0；唯一覆写 `SourceCritChanceBonusBehavior.bcg`（dump.cs:377221；RVA 待确认）未闭合。`bli` 是各状态对攻击者暴击率的加项之和（用槽 `+0x268`、`addss`）。需要 `rt.bli(controller, attacker)` 或逐状态 `bcg`。

### 5.5 `Player.bps(Character target, AbilityData ability)` @`0x5657c0` 【未】

虚槽 `+0x218`；基类 `0x4c0030` 返回 0，Player 覆写未展开。提供 `rt.bps(player,target,ability)`（f32）；非 Player 走基类 0。

### 5.6 `c.vn(double base, Character target, bool canCrit, bool isDirect, out bool crit)` @`0x4a0120` 【实·体】

参数：`r9b=CanCrit`（`Eff+0x60`），栈 `[rsp+0x90]=IsDirect`（`Eff+0x61`）；`base` 是 `double(baseLong)`。返回 double，写 `crit` out。代码顺序（`vn.asm`）：

```text
// 1) forced 只在 isDirect 时计算（@0x4a0179 先查栈参 IsDirect；CanCrit 不参与）
forced = 0.0f
if isDirect && c.vb() && !c.msp:
    parent = c[+0x18]
    if parent == null: throw (0x4a04b8)          // CanCrit=false 时也走到
    if !parent.msp:
        forced = f32(parent.msz)                 // +0xC0

// 2) 是否暴击（CanCrit=false 恒不暴，不抽随机；只门控 crit 结果与暴击乘区）
if !canCrit:
    crit = false
else if forced > 0.0f:
    crit = true                                  // 不抽随机
else:
    v = Random.value()                           // f32 [0,1)：先抽（@0x4a0213）
    r = Character.bpr(caster, target, c.msa)     // f32：后算（@0x4a0230）
    crit = (r > v)                               // comiss；NaN 为 false

res = base                                       // double
if crit:
    m = c.vq(c.msa)                              // f32
    if c.msg is Player:
        m = f32(m + Player.gcd(caster, target))  // addss；仅 Player caster（@0x564d80）
    red = f32(baf(60, target.stat(60)))          // double→f32；CritDamageReduction
    m   = (1.0f - max(0.0f, red)) * m * (forced > 0 ? forced : 1.0f)  // 全 f32
    res = res * (1.0 + (double)m)                // double
    if c.vi() != null && vi[+0x10] != 0:
        g = Player.gby(player, 23, c.msa)        // f32
        res = res * (1.0 + (double)g)            // double

// 3) 仅暴击路径执行（非暴击在 0x4a0249 直接返回 base）
if isDirect && c.vb():
    if target.bpf() || (target is Enemy && byte[target+0x1D0] != 0):
        res = res * (double)parent.msw            // +0xAC parent（不是 c.msw）

critOut = crit
return res
```

**关键校正（`0x4a0179/0x4a0249/0x4a048f`）**：
1. `forced` 只在 `IsDirect` 为真时计算（`0x4a0179` 查栈参 `IsDirect`，`0x4a01d5` 才查 `CanCrit`）；`CanCrit=false` 恒不暴、不进随机/暴击乘区，但 `isDirect=true` 时仍会调用 `vb()`/读取 `parent`（`parent==null` 时 NRE）。不存在 forced 绕过 CanCrit。
2. 非暴击在 `0x4a0249` 直接跳 `0x4a048f` 返回 `base`：**不调 `vq/gcd/gby`，也不执行 `msw`**；`msw` 只在 crit 路径且 `isDirect && c.vb()` 下执行（`target.bpf()` 真，或 target 是 Enemy 且 `byte[+0x1D0]!=0`）。
3. `msw` 用 `parent.msw`（`[c+0x18]+0xAC`），不是 `c.msw`；target 是 **Enemy** 而非 Player（旧 §15.2 的 Player 写法已废）。
4. `gcd` 只 `addss` 到 `m`，不是独立乘区；只在 `c.msg` 为 Player 时调用。
5. `gby23` 只在 crit 分支内、`gcd/m` 之后；`gby` f32→double，`1+g` 再 `mulsd`。
6. `red` 是 f32；`max(0,red)`、`1-red`、乘 `m`、乘 `forced` 全 f32，再 `1.0+(double)` 乘 `res`。
7. `r>v` 相等为 false；`Random.value ∈ [0,1)` f32，采样值未 trace；`Random.value` 在 `bpr` 之前调用（数值等价，回调顺序按 asm）。

### 5.7 `Player.gcd(Player this, Character target)` @`0x564d80` 【结构实·谓词未】

`vn` 暴击分支、caster 为 Player 时调用；f32，`addss` 到 `m`。

```text
s = 0.0f
if target == null || target[+0x10] == 0: return s
for (cond, status, bonus, perStack) in this.pox[+0x398]:
    if condHit(cond, target):
        n = 1.0f
        if perStack && cond == 5 (SpecificStatus):
            n = target.controller.bmk(status)                   // @0x4eb110；controller 无效抛
        s += (float)n * bonus
for (cond, status, bonus) in this.poz[+0x3A8]:
    if condHit(cond, target): s += bonus
return s
```

`condHit` 映射（`TargetStateCondition`）：

| cond | 名称 | 判定 |
|---:|---|---|
| 0 | Vulnerable | `target.controller != null && byte[target.controller+0x68] != 0`；controller 空走 `0x565393` 错误桩 |
| 1 | Stunned | `target.bpi() @0x697310` |
| 2 | Slowed | `target.bpg() @0x697160` |
| 3 | Elite | `target.bpf()` 虚调 |
| 4 | Immobilized | `target.bpk() @0x6975b0` |
| 5 | SpecificStatus | `Player.gcg(status, target) @0x565610` |
| 6 | Distant | `Character.bpq(this, target) @0x697c10` |
| 其它 | — | false |

`bmk @0x4eb110`、`gcg`、`pox/poz` 填充均未闭合 → `rt.gcd(player,target)`。

### 5.8 `Player.gby(Player this, int stat, AbilityData ability)` @`0x5645a0` 【实·体】

```text
if ability == null || [ability+0x10] == 0: return 0.0f
s = get(this.pql[+0x4D8], (stat, ability))
for ((st, tag), v) in this.pqm[+0x4E0]:
    if st == stat && ability.Tags.Contains(tag):   // wd(tag) @0x4a1020 = Tags@+0x28 Contains
        s += v
return s                                           // f32
```

用于 `vm(Arcane)` 的 22、`vn` 暴击后的 23、`bpz` 的 2、`gcw` 的 18。表写入者（`gbx/gcy/fzm/fzu`）未闭合，表内容运行时注入。

## 6. 目标侧乘区（`bpv → bpy → blh → bpz`）

### 6.1 `Character.bpv(Character target, AbilityData ability, DamageType type)` @`0x698080` 【实·结构 / 谓词未】

返回 double；初值 `1.0`，**纯加和** `1+Σ`（`addsd`），无乘法/无随机。逐项（FORWARD §15.3；本次未再逐指令展开指纹）：

| 条件（均对本次 target） | 加到和的项（`baf(stat, attacker.stat(stat))`，double） |
|---|---|
| `hpFrac = f64(target.HP)/f64(MaxHealth)`；攻方 `[+0x15C]` bool 假且 `hpFrac > 0.8`，或该 bool 真 | `baf(29, DamageVsHealthy)`；攻方 bool 真时另加 `baf(30, …)`（见下行） |
| 攻方 `[+0x15C]` 假且 `hpFrac < 0.3`，或该 bool 真 | `baf(30, DamageVsInjured)` |
| `target.bpg()` | `baf(31, DamageVsSlowed)` |
| `target.bpi() \|\| target.bpk()` | `baf(43, DamageVsImmobilized)` |
| `target.controller` 有效且 `byte[ctrl+0x6C/0x6D/0x6E]` 分别非零 | 分别加 `baf(45/46/63, DamageVsBleeding/Poisoned/Burned)`（字节语义【推】） |
| `target.bpf()` | `baf(32, DamageVsElite)` |
| `target.bpq(attacker, target)` | `baf(58, DamageVsDistant)` |
| `target.controller` 有效且 `byte[ctrl+0x68] != 0` | `baf(40, VulnerableDamage)` |

HP 读 `target+0x118`（long）、MaxHealth 由 `stat(7)` 经 `baf`；攻方 bool 在 `attacker+0x15C`。`bpg/bpi/bpk/bpq` 未闭合（仅 `bpf`：基类 false、Enemy 为 EncounterType∈{1,2}、Player 覆写待查）。实现首选 `rt.bpv(caster,target,ability,damageType)` 整函数；内置基类需 `rt.predicate` + `rt.stat` + `rt.hp/maxHp`。

### 6.2 `Player.bpv(...)` @`0x566fe0` 【部分 / 未闭合】

首发（Player caster）与荆棘第二发（target 为 Player）共用。已验证前缀（`0x566fe0.asm`）：

```text
v = Character.bpv(this, target, ability, type)        // 0x5672cb；double
if target 有效 && target.bpf() && ability 有效:
    v += Player.gcw(ability)                           // 0x568ac0；f32→double
// 之后遍历 this.pow[+0x390]（List<(TargetStateCondition, StatusEffectData, DamageType, float, AbilityData, float, bool)>）
// 过滤 damageType == 入参 type、gcv(...)；condHit（同 gcd 的 0..6 表）在 gcv 与 gce/gcg 间选择 bool；
// 命中取 xmm7（基础 float）否则 xmm8；bool 为真时 v *= (1+x) 累乘，否则 v += x；
// 随后继续处理 +0x350/+0x348 字典、+0x358/+0x360/+0x368 列表等至少三段条件表（gcv/gce/bmk/gby/…）
```

Player.bpv 的加法/乘法开关已观察到（`pow` 段的 bool 决定加或乘 `(1+v)`），但四段以上条件表（`pow/prf/...`）、谓词 `gcv/gce/gcg/bmk/bpq/bpi/bpg/bpk` 与表内容未闭合，不能凭 §15.3.1 的 bpz 表代替。**必须由 `rt.bpv(caster,target,ability,type)` 返回最终 double**；仅 `Character.bpv` 的 8 项和可作折中 fallback。`ability=null`（荆棘）时 `gcw` 段与部分 ability 条件按有效对象判断跳过（【推】）。

### 6.3 `Character.bpy(AbilityData ability)` @`0x698610` 【实】/ `bpz`【实·体】/ `blh`【实·体】

返回 double。完整逐步（`0x698610.asm`）：

```text
sum = 1.0                                   // double
if ability == null: NRE
if ability.wd(0) (Tags@+0x28 contains 0): sum += baf(33, this.stat(33))    // BasicAttackDamage
if ability.wd(1):                          sum += baf(34, this.stat(34))    // StrongAttackDamage
if ability.wd(2):                          sum += baf(61, this.stat(61))    // SpecialAbilityDamage
pz = this.bpz(ability)                     // 虚槽 +0x248；Player 覆写；f32
sum += (double)pz                          // cvtss2sd; addsd
ctrl = this[+0x130]; if ctrl == null: NRE
lh = StatusEffectController.blh(ctrl, ability)   // double
return lh * sum                            // mulsd：blh 乘括号总和（含 bpz）
```

三个 `wd(w)` 是 `AbilityData.wd(w) @0x4a1020` = `ability.Tags @+0x28` 是否含 tag `w`；`bpy` stat 项全 double；`bpz` f32 升 double 加进括号；`blh` 在括号外乘。`controller` 空 NRE（`0x365eb0`）。`Character.bpy` 是唯一实现（Player 不覆写）。trace 的 `bpy_return` 为该函数返回；`player_bpz_return` 为 `bpz` 的 f32 返回。

### 6.4 `StatusEffectController.blh(controller, ability)` @`0x4e9190` 【实·体】

```text
prod = 1.0
for status in controller[+0x20]:
    if 0 >= status[+0x18]: continue             // 剩余时长/层? 浮点 <=0 跳过
    data = status[+0x10]; if data == null: NRE
    behaviors = data[+0x60]; if null: NRE
    for beh in behaviors:
        prod *= beh.virtual[+0x228](status, ability)   // bbg；double
return prod
```

默认 `StatusEffectBehavior.bbg @0x4c0000` 返回常量 `1.0`；**唯一覆写** `AbilityTagDamageMultiplierBehavior.bbg @0x4ba1a0`：

```text
tag = this[+0x10] (int, AbilityTag)
if !ability.wd(tag): return 1.0
statusData = arg_status[+0x10]; if null NRE
if byte[statusData+0x21] != 0: stacks = int[arg_status+0x34]   // 否则 1
else stacks = 1
level   = int[arg_status+0x38]
bonus   = f32[arg_status+0x3C]
lv      = LeveledFloat(this+0x14).bah(level)     // f32
return 1.0 + (double)bonus * ((double)stacks * (double)lv)
```

每个 `AbilityTagDamageMultiplierBehavior` 对“本技能含该 tag”的状态给 `1 + bonus*stacks*bah(level)` 乘子，多状态/多行为连乘；无匹配为 1。函数体与唯一覆写闭合，剩余是运行时状态内容与 `status[+0x18]` 语义（【推】剩余时长/层数）→ 可内置并喂状态，或 `rt.blh(controller,ability)`。

### 6.5 `Player.bpz(AbilityData ability)` @`0x568240` 【实·体】

返回 f32。`D = ModifiedStat.Damage = 2`，`T = ability.Tags`；`get(dict,key)` 缺键 0；加/乘均 `addss/mulss`。

```text
s = 0.0f
for (tag, v) in this.ppi[+0x3F0]:
    if T.Contains(tag): s += v
s += get(this.pqa[+0x480], ability)
d = ability.InheritsBuffsFrom @+0x30
if d != null && [d+0x10] != 0:
    s += gcu(this, ability, this.pqa, D)      // §6.6；= pqa[d] + pql[(D,d)]
r = 0.0f
cap = baf(14, this.stat(14))                  // double
cap64 = cvttsd2si(cap)
if cap64 > 0:
    raw = f32((float)int64[this+0x120]) / f32((float)cap64)   // 单精度；[+0x120] 为当前法力 long【推】
    if raw < 0: r = 0.0f
    else if raw > 1: r = 1.0f
    else: r = raw                             // NaN 不满足两比较，保留
s += r * this.pog[+0x330]                      // f32
for ((st, tag), v) in this.pqm[+0x4E0]:        // 即 gby(2)：不再额外查 pql[(2,a)]
    if st == D && T.Contains(tag): s += v
return s
```

`pqa/pql/pqm/ppi` 填充来源（`gbx/gcy/fzm/fzu` 等）与 `stat(14)` 内层未闭合；表内容运行时注入。`bpz` 不访问目标、不随机、无最终钳制；f32 返回被 `bpy` 升 double 加进括号。`0x56849e–0x568520`：`pqa[a]` 之后直接 `gcu(this,a,pqa,2)`（= `pql[(2,d)]+pqa[d]`，`d=a.InheritsBuffsFrom`），不存在额外的 `pql[(2,a)]` 项（旧稿此处多写一行，已删）。

### 6.6 `Player.gcu(Player this, AbilityData a, Dictionary<AbilityData,float> b, int c)` @`0x5685f0` 【实·体】

```text
if a == null: NRE
d = a.InheritsBuffsFrom @+0x30
if d == null || [d+0x10] == 0: return 0.0f
return f32(pql[(c, d)] + b[d])               // 先查 pql 再取 b[d]，addss
```

`rbx` 在 `0x568674` 被换成 `d=a.InheritsBuffsFrom` 并保持；`b` 为形参（`bpz` 传入 `this.pqa`），`pql` 是 `this+0x4D8`；`a==null` 抛 NRE；`d` 空/无效返回 0；`b`/`pql` 为 null 会 NRE。`bpz` 调 `gcu(this,a,pqa,2)` = `pqa[d]+pql[(2,d)]`；`gcw` 用同一函数但 `c=18`、`b=this[+0x488]`。

### 6.7 `Player.gby` 见 §5.8。

### 6.8 `Player.gcw(AbilityData ability)` @`0x568ac0` 【实·体】/ `Player.gck` @`0x5664a0` 【实】

`gcw` 用于 `Player.bpv` 首段（target 有效、`target.bpf()` 真、ability 有效时加项）：

```text
s = 0.0f
for (tag, v) in this[+0x3F8] (Dictionary<AbilityTag,float>):
    if ability.Tags.Contains(tag): s += v
s += get(this[+0x488] (Dictionary<AbilityData,float>), ability)
s += gcu(this, ability, this[+0x488], 18)     // = this[+0x488][d] + pql[(18,d)]
s += gby(this, 18, ability)
return s                                       // f32
```

即 `gcw = Σ_{[+0x3F8] tag∈Tags} v + [0x488][ability] + [0x488][d] + pql[(18,d)] + gby(18,ability)`；`d=ability.InheritsBuffsFrom`。与 `bpz` 同构但字典字段不同（`+0x3F8/+0x488` vs `+0x3F0/+0x480`），索引 18（不是 2）；字段名/语义未在 dump 定位（【推】），表项运行时注入。

`gck(float a, float b)`：`this[+0x33c]=a; this[+0x340]=b`（两个 f32 写回，无返回）。

## 7. `Player.gcr(Player this, c ctx, Character target)` @`0x566a40` 【未】

wl 仅在 `IsDirect && caster is Player`（类型检查）时调用；返回 double 乘进 `dmg`（在 `bpv/bpy` 之后、`msq` 之前）。已确认：初值 `1.0`；枚举 `Player.por[+0x370]` 的 `(AbilityData, float HalfAngle, float Bonus)`，对每项做角度/条件判断；不是通用玩家增伤。`por` 填充、角度判定与 `Bonus` 的加/乘方式、其它表均未闭合 → 必须 `rt.gcr(caster,ctx,target)`。以 trace `gcr_return` 为最终值。

## 8. 精度、转换与门控总表

### 8.1 f32 / f64 转换点

| 位置 | 精度与顺序 | 证据 |
|---|---|---|
| `bad`/`baf` | double 比较；NaN 原样 | `0x4b81c0/0x4b8290` |
| `bpu` | double 三项加（先元素再 65 再 1.0） | `0x697fa0` |
| `boq` | double `baf(5)` → **f32** 返回 | `0x696cf0` |
| `fxd` | double `baf(39)` → `cvttsd2si` long | `0x557260` |
| `AttackScaling.bah` | f32 全程 | `0x4b83f0` |
| `Player.bov` | `baf`/`fwk`/`BaseDamage` double；`base` f32 升 double；最终 `cvttsd2si` | `0x56bfd0` |
| `Player.fwk` | double（`/100.0`、`+1.0`） | `0x556bc0` |
| `c.vm` | double `bpu`；Arcane 加项 `double(baf(28))*double(f32 gby)` | `vm.asm` |
| `bpr` | stat4 double `baf` 后转 f32；`bli/bps` f32 加；最终 double `baf(4)` 再转 f32 | `0x697dc0` |
| `vq` | f32：`baf(5)`→f32，`msu/gdq` `addss` | `c__vq.asm` |
| `vn` 暴击乘区 | f32：`1-red`、`m`、`*forced`；最后 `1.0+(double)m` | `vn.asm` |
| `gcd/gby/gcu/bpz/gcw` | f32 内部/返回 | 各 asm |
| `bpy` | stat 项与 sum double；`bpz` f32→double；`blh` double；最后 double 乘 | `0x698610` |
| `blh/bbg` | double 乘/返回；`lv` f32 升 double | `0x4e9190/0x4ba1a0` |
| `gcr` | 返回 double（内部未） | 未 |

### 8.2 短路/门控清单（保持顺序）

| 门 | 位置 | 后果 |
|---|---|---|
| `caster!=null && [caster+0x10]!=0` | wl 基数 | 无效则 `baseLong=Eff.BaseDamage`（不调 bov/vm） |
| `c.msa` 有效 | wl 的 `bpy` 段、`vm` Arcane | 无效跳过 `bpy`；Arcane 不加 `gby22` |
| `IsDirect` | wl 的 `gcr/vf·msv`、`vn` 的 forced/msw | 关闭对应乘区；`vn` 的 msw 还要求 `vb` 与 crit |
| `CanCrit` | `vn` 暴击分支（`forced` 的计算本身不受其门控） | false 恒不暴，不走 `vq/gcd/gby/msw`；`isDirect=1` 时仍先算 `forced`（调 `vb()`/读 parent，parent==null 抛） |
| `c.vb()` | `vf`、`vn` forced/msw | 非同一施法者/技能/非 Player 则 vf=1、无 forced、无 msw |
| `c.msp` / `parent.msp` | `vf`、`vn forced` | 任一为真则无 vf 追加、无 forced |
| `parent.msz > 0` | `vn` forced | 且 `CanCrit=true` 才进入不抽随机必暴；否则 `bpr > Random.value`（`CanCrit=false` 恒不暴） |
| `SourceHitFraction <= 0` | wl 整段 | 走完整首发；>0 走 double 连乘，crit=false，不调 vn/range/bpv/bpy/gcr/msv/vf |
| `bpy` 的 ability/controller | `Character.bpy` | null/无效抛异常 |
| `bpz` 的 `cap64>0` | 法力项 | 不满足 `r=0`，仍 `+0*pog` |
| `gby` 的 ability 有效 | `gby` 入口 | null/无效返回 0 |
| `gcu` 的 `d` 有效 | 继承项 | 不满足返回 0 |
| `gcd` 的 target 有效 | `gcd` 入口 | 无效返回 0 |
| `bli/blh` 的 `0 >= status[+0x18]` | 状态循环 | 跳过该状态内 behaviors |
| `vn` 非暴击 | `vn` 0x4a0249 | 直接返回 base，**无 msw** |

### 8.3 随机点

| 点 | 位置 | 消费 |
|---|---|---|
| `Random.value()` f32 `[0,1)` | `vn` 普通暴击；`c.ve`；荆棘 crit2 | `bpr > v`；`vn` 与第二发各自独立抽样 |
| `Random.Range(0.9f,1.1f)` | wl 首发 | f32→double 乘 `vn`；未 trace |
| `gbf` 等 | 首发闭式未发现 | — |

## 9. 对既有规格的校正与置信度

针对 [damage-effect-wl.md](damage-effect-wl.md) §3 / FORWARD §15（已按指令复核）：

| # | 既有写法 | 校正 | 置信度 |
|---:|---|---|---|
| 1 | bad: `50→0.9` | `50→+inf`；`60→1.0`、`40→0.9` 保留 | 高（跳转表） |
| 2 | `vi/vj` 检查 `[+0x10]!=0` | 只做类型检查；有效性由调用方检查 | 高（`0x49fad0/0x49fb50`） |
| 3 | `fwk` 为 f32 | 返回 double；`1.0 + baf(k,stat(k))/100.0`，k=`fvh` 0/1/2 | 高（`0x556bc0`） |
| 4 | `Player.bov` 内 `fwk` f32 | `fwk` double；`base` f32 升 double；`BaseDamage` 升 double；顺序 `(b3+t20)` | 高（`0x56bfd0`） |
| 5 | `vn` 非暴击也走 `msw`；`forced` 无视 `CanCrit`；msw 条件 `target is Player` | `forced` 在 `IsDirect=1` 时计算（不受 `CanCrit` 门控；`CanCrit=false` 仍调 `vb()` 并读 parent，parent==null 时 NRE，但 `crit=0` 直接返回、不使用 forced）；非暴击直接返回（无 msw）；`Random.value` 先于 `bpr`；msw 条件 `target.bpf() || (target is Enemy && byte[+0x1D0]!=0)`，乘 `parent.msw` | 高（`vn.asm`） |
| 6 | `bpr` 的 controller 来源含糊 | `bli(target.controller, caster)`；`bpr = f32(baf(4, f32(baf(4, stat4)+bli+bps)))` | 高（`0x697dc0`） |
| 7 | `blh` 【未】 | 已闭合为状态 behaviors 的 `bbg` 连乘；唯一覆写 `AbilityTagDamageMultiplierBehavior.bbg` 公式已给 | 高（`0x4e9190/0x4ba1a0`） |
| 8 | `bpz` 与 `blh` 关系 | `bpy = blh * (Σstat项 + bpz)`，`bpz` 在括号内，`blh` 在外 | 高（`0x698610`） |
| 9 | `Player.bpv` “未闭合” | 已验证前缀：`Character.bpv` + `gcw` 项 + `pow` 表（按 DamageType 过滤、按 bool 加或乘 `(1+v)`）+ `+0x350/+0x348/+0x358/+0x360/+0x368` 至少四段表；数值仍必须 `rt.bpv` | 中高（`0x566fe0`） |
| 10 | `Player.gcu` 第二键 | 对 `d=InheritsBuffsFrom`：`pql[(c,d)] + b[d]`；`bpz` 用 `c=2,b=pqa`；`gcw` 用 `c=18,b=[+0x488]` | 高（`0x5685f0`） |
| 11 | `gby` 只用于 stat22/23 | 也用于 `bpz` stat2、`gcw` stat18 | 高（调用点） |
| 12 | `Character.bpv` 只列 8 项 | 8 项结构可信；`hpFrac` 条件、`[+0x15C]`、`baf(29/30)` 双项、`bpf→32`、`controller+0x68→40` 等沿用 §15.3；谓词 `bpg/bpi/bpk/bpq` 仍未闭合 | 中（§15.3 复核） |
| 13 | `bpz` 在 `gcu` 之外再查 `pql[(2,ability)]` | `0x5684fb` 直接 `gcu(this,a,pqa,2)`、`0x568520` 后进入法力项；无额外 `pql[(2,a)]` 查找；继承贡献全在 `gcu` 内 | 高（`0x568240.asm`） |

**存疑/未决**：
- `Player.fvh` 选择语义与 `Player.fwk` 数值（U-005）。
- `Player.bpv` 全部条件表（`pow/prf`、`+0x348…`）与 `gcv/gce/gcg/bmk`（U-004）。
- `Character.bpv` 的 `bpg/bpi/bpk/bpq` 谓词与状态字节语义；`bpf` 的 Player 覆写/字段 `+0x1D0`（U-007 组）。
- `Player.bps`（U-008）、`bli` 的 `bcg` 覆写（`SourceCritChanceBonusBehavior` RVA/公式）、`bpr` 的 `stat(4)` 外层。
- `Player.gdq`、`Player.gcd` 的谓词/`bmk/gcg`、`Player.gcr`（U-009/U-010）。
- `gbh` 的 `gbg/bfj`（`vh` 数值，U-012/U-013）。
- `Character.bov` 基类（非 Player 施法者，U-001/U-002）。
- `gby/bpz/gcw` 表项内容与 `stat(14)` 内层（U-006 组）；`bpz` 法力项 `+0x120` 语义为【推】。
- 所有 `Random` 采样与 `stat(n)` 数值当前 trace 未记录（见 `docs/requests/probe-readout-v2.md`）。

## 10. 给实现者的接口建议与验收检查点

### 10.1 `children.js` 纯函数与 `rt` 切面

| 导出/回调 | 输入 | 返回 | 说明 |
|---|---|---|---|
| `bad(stat)` / `baf(stat,v)` | int, double | double | 纯；baf 对 NaN 不钳 |
| `bpu(self,type,rt)` | Character 视图, int | double | `rt.stat(self,idx/65)`；`baf` 内置（`idx=bpuIndex(type)`） |
| `boq(self,rt)` | | f32 | `rt.stat(self,5)`；`baf(5,·)` 内置 |
| `fxd(player,rt)` | | long | `rt.stat(player,39)`；`baf(39,·)` 内置、向零截断 |
| `fwk(player,rt)` | | double | 需 `rt.fvh(player)` + stat；`bov` 另可接受 `rt.fwk(player)` 直接给值（否则回退 `rt.fvh`+stat 本地算） |
| `bov(character, baseDamage, base, rt)`（基线稿曾名 `playerBov`） | Character, int64, f32（`base`=scaling） | int64 | 用 `rt.fwk(player)` 或 `rt.fvh`+stat、`rt.stat`；对齐 `wl.js` 的 `rt.bov` |
| `vh(ctx,rt)` | | int | 优先 `c.mtc` 覆盖；否则顺序门：`vi` 有效（`rt.isCharacterValid`）→ `c.msa` 有效（`rt.isAbilityValid`）→ `rt.isAbilityBookValid()` → `rt.gbh(caster,ability)`（不调 `rt.vh`，避免递归） |
| `vm(ctx,damageType,rt)` | DamageType | double | `rt.stat`（内置 `bpu`）；Arcane 另需 `rt.isAbilityValid`、`rt.gby(player,22,ability)` |
| `vb(ctx,rt)` / `vf(ctx,rt)` / `vi(ctx)` / `vj(ctx,rt)` | ctx | bool/f32/Player/Enemy | `vb` 需 `rt.isCharacterValid`（`parent.caster==null` 分支）与 `rt.isAbilityValid`（`c.msa` 有效性）；`vf` 经 `vb` 间接依赖同两回调；仅 `vi/vj` 是纯类型结构检查、不做有效性 |
| `vq(ctx,a,rt)` | ability | f32 | `rt.stat(caster,5)`、`rt.gdq(caster,a)`、`rt.isCharacterValid`、`rt.isAbilityValid`；`a` 判同对象 |
| `vn(ctx,baseLong,target,canCrit,isDirect,rt)` | int64, Character, bool, bool | `{value,crit}` | 必须 `rt.bpr`、`rt.randomValue`、`rt.gby(player,23,ability)`、`rt.gcd(caster,target)`、`rt.stat(target,60)`、`rt.stat(caster,5)`（经 `vq`）、`rt.gdq(caster,ability)`（经 `vq`）、`rt.isAbilityValid`、`rt.isCharacterValid`、`rt.bpf(target)`（或回退 `rt.isEnemy`/`target.isEnemy` + `target.encounterType`）、`rt.isEnemy(target)` + `target.isEncounterBoss`（Enemy +0x1D0）；`CanCrit=false` 时 `isDirect=true` 仍会算 forced 并调 `vb()`/读取 `parent` |
| `bpy(character,ability,rt)` | | double | `wd(0..2)`（`ability.tags` 或 `rt.wd`）；`rt.stat(character,33/34/61)`（按 wd 分支）；内置 `bpz`；`rt.blh(controller,ability)` |
| `bpz(character,ability,rt)` / `playerBpz(player,ability,rt)` | | f32 | 读 `player.ppi/pqa/pql/pqm`；`rt.stat(player,14)`、`rt.gby(player,2,ability)`、`rt.isAbilityValid`（经 `gcu`）；非 Player 返 0 |
| `gby(player,stat,ability,rt)`（未导出） | | f32 | 整函数走 `rt.gby(player,stat,ability)`；内部表 `player.pql/pqm`，数据侧未闭合 |
| `gcw(player,ability,rt)`（未导出） | | f32 | 整函数走 `rt.gcw(player,ability)`；字段 `+0x3F8/+0x488` 的表 |
| `gcu(player,ability,modifiedStat,rt)` | | f32 | 读 `player.pqa`/`player.pql`；`rt.isAbilityValid`；`modifiedStat` 为继承表键（`bpz` 传 2） |
| `bpr(caster,target,ability,rt)` | | f32 | `rt.stat(caster,4)`、`rt.isCharacterValid(target)`、`rt.bli(target.controller,caster)`、仅 caster 为 Player 时 `rt.bps(caster,target,ability)`（否则基类 0）；`baf(4,·)` 内置 |
| `bli(controller,attacker,rt)`（未导出） | | f32 | 整函数走 `rt.bli(controller,attacker)`；状态遍历与 `bcg` 未闭合 |
| `blh(controller,ability,rt)`（未导出） | | double | 整函数走 `rt.blh(controller,ability)`；状态遍历 + `bbg` 唯一覆写（已闭合，可在 rt 侧内置） |
| `gcr(caster,ctx,target,rt)`（未导出） | | double | **必须** `rt.gcr` |
| `bpv(caster,target,ability,type,rt)`（未导出） | | double | **必须** `rt.bpv`（Player 覆写）；基类 8 项可作 fallback |

`ctx` 传给子函数最小字段（按 `children.js` 实际读取）：`caster`（施法者，对应规格中的 `c.msg`）、`ability`（对应 `c.msa`）、`parent`（对应 `c.parent`）、`msu(f32)`、`msp(bool)`、`mtc(Nullable<int> 或 null)`；`vf` 另读 `parent.mta`，`vn` 读 `parent.msz`/`parent.msp`；`msq`/`msr` 仅 `wl` 本体直接使用。`vi/vj` 只看 `caster`；`vh` 经 `vi` 看 `caster`。

实现实际导出（`kernel/src/damage/children.js`，22 个）：`bad`、`baf`、`bpuIndex`、`bpu`、`boq`、`fxd`、`fwk`、`bov`、`vb`、`vi`、`vj`、`vf`、`vh`、`vq`、`vm`、`gcu`、`playerBpz`、`bpz`、`bpy`、`bpr`、`bpf`、`vn`。`gby/gcw/gcr/bli/blh/bpv` 未导出为纯函数（整函数未闭合），一律留 `rt` 回调；非 Player 施法者不调用 `rt.bps`（基类恒 0）。`pql` 实现采用 `Map<ability, Map<stat,float>>`，`pqa` 为 `Map<ability,float>`；`gcu` 直接读 `player.pqa/player.pql`。

### 10.2 验收检查点（对应 trace 事件）

| trace 事件 | 预测/检查 |
|---|---|
| `wl_enter` | `attack_scaling_hex` 解出的 Base/PerLevel 与 `base_damage`；`mst/msq/msr/msp/msz/msw/mta` 与 ctx 偏移一致；不可用 `primary_target_ptr` 代替 `targets_ptr` 元素 |
| `bov_return` | `bov` 复算 == `result`（long）；`scaling` 应等于 `f32(mst+bah(vh))`；无 `bov_return` 说明 caster 非 Player 或无效（前者需 `rt.bov`） |
| `vm_return` | `bpu + Arcane 项` 复算 == `result`（double） |
| `vn_return` | `input` 应等于 `double(trunc(bov_result*vm_result))`；`crit` 与 `result` 按 §5.6；`result` 是 `msq/bpv/bpy/gcr/msv` 前值 |
| `player_bpv_return` / `character_bpv_return` | 与 `rt.bpv`/`Character.bpv` 复算一致；`player_bpv` 只能运行时验证 |
| `bpy_return` | `bpy` = `sum+bpz` × `blh`；`player_bpz_return` 与 `bpz` 内表/法力项一致 |
| `gcr_return` | 与 `rt.gcr` 一致；未闭合，只作采样对照 |
| 命中后 trace（`va/ve/ged/gdu`） | 只验调用门/参数，不把返回值算入伤害 |
| 荆棘第二发 | 需新事件（`fxd/bpu/boq/bpr/bpv2/bqa2`）才能逐操作数对拍；当前可观察额外 `player_bpv_return`/`bpy_return`/`bov_return(base_damage=0, scaling=0.3)`，但这些额外事件已确认来自 bqa/状态层，不是 wl 闭式（见 damage-effect-wl §6 与 docs/recon/trace-findings.md） |

数值单测建议：`baf(50, 5.0)==5.0`、`baf(60, 1.2)==1.0`、`baf(4, 0.9)==0.85`、`baf(13, 0.85)==0.8`、`baf(60, NaN)` 保持 NaN；`bpu(0)=1+b23+b65`；`vn` 非暴击不调 `baf(5)/gdq/gby/msw`（但 `isDirect=1 && vb && !msp` 时仍会先求值 forced/读 parent；`CanCrit=false` 时 `crit` 恒 false、结果不用 forced；`vb` 真且 parent==null 则抛）；`vn` 普通路径先 `Random.value` 后 `bpr`；`Player.bov` 的 `baf(20)` 截断先于乘；`gcu` 仅一层继承、`bpz` 不另查 `pql[(2,a)]`；`bpz` 缺键=0、`cap64<=0` 时 `r=0`、`raw` clamp 与 NaN；`bpy` 的 `bpz` 在 `blh` 括号内；`bbg` 未匹配 tag 返回 1。

## 11. 证据索引

- `FORWARD-DAMAGE.md` §15.1（wl 基数/逐目标）、§15.2（暴击/强制/其它）、§15.3/§15.3.1（bpv/bpy/bpz/gby/gcu 表）、§15.4（荆棘）；§3 为早期版本，其已知冲突见 §9。
- `.audit/spec-wl/`：
  - `wl.asm`、`vn.asm`、`c__vq.asm`、`vm.asm`、`va.asm`、`ve.asm`、`vb.asm`、`vf.asm`、`vh.asm`、`vi.asm`、`vj.asm`
  - `0x4b81c0.asm`（bad）、`0x4b8290.asm`（baf）、`0x4b83f0.asm`（bah）、`0x557260.asm`（fxd）、`0x696cf0.asm`（boq）、`0x697fa0.asm`/`bpu.asm`（bpu）
  - `Player__bov.asm`/`0x56bfd0.asm`、`Player__fwk.asm`/`0x556bc0.asm`、`Player__fvh.asm`/`0x54ff30.asm`、`Player__gbh.asm`/`0x562b10.asm`、`Player__gcd.asm`/`0x564d80.asm`、`0x5645a0.asm`（gby）、`0x56bad0.asm`（gdq）、`0x566a40.asm`（gcr）
  - `0x697dc0.asm`（bpr）、`0x4e9490.asm`（bli）、`0x5657c0.asm`（Player.bps）、`0x568240.asm`（bpz）、`0x5685f0.asm`（gcu）、`0x568ac0.asm`（gcw）、`0x5664a0.asm`（gck）、`0x698610.asm`（bpy）、`0x4e9190.asm`（blh）、`0x4c0000.asm`（bbg 默认）、`0x4ba1a0.asm`（AbilityTag bbg）、`0x4c0030.asm`（bcg/bps 默认）
  - `0x698080.asm`（Character.bpv）、`0x566fe0.asm`（Player.bpv）、`Character__bpf.asm`、`Enemy__bpf.asm`、`0x698580.asm`（Enemy.cwf）
  - `0xea80.asm`/`0xeb10.asm`（bqa/bpv 转发器）、`round.asm`（Math.Round）；`0x4a1020.asm`（AbilityData.wd）
- `dump.cs` 字段：`DamageEffect`（dump.cs:375390 起）、`AbilityEffect`（375192）、`LeveledFloat`（376667）、`Character`/`Player`/`Enemy`、`StatusEffectBehavior`（`bcg` 377221）、`AbilityTagDamageMultiplierBehavior`（`bbg` 覆写）、`TargetStateCondition`。

---

*范围边界*：`bqa`、`msj`、`c.va/ve/ged/gdu` 内部、`Enemy.cwf` 处决具体结算不在本文；`bpr/bli/bps` 与 `vn` 仅覆盖首发闭式路径所需部分。`wl` 本体与第二发（荆棘）触发/参数见 [damage-effect-wl.md](damage-effect-wl.md) §2/§7。
