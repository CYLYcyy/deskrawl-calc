# 正向伤害链研究 01：直击出手与通用受击

状态：研究记录，**不是已部署的读数格式，也不是“全部增益已覆盖”的结论**。
研究对象：DeskrawlProbe `0.1.0` 基线对应的当前游戏二进制。
范围：先还原一次直接命中从 `DamageEffect` 发出，到受击者扣血的真实控制流和读值点。

版本说明：§1–§7 是最早一轮主线复刻；§8 起继续补齐属性与状态。**§3 的出手侧已被 §15 的指令级复核校正**：未知 V1 已命名，暴击与第二发也已闭合；若与 §15 冲突，以 §15 为准。

## 1. 证据与复核方式

- `C:\Program Files\Steam\steamapps\common\Deskrawl\GameAssembly.dll`
  - 67,036,672 字节，文件时间 2026-12-01。
  - SHA-256：`a70ffe4a9888a720df9f9ff3f0d3efefaf07a734a5600b2c561686253ffa926f`。
- 符号来自 Il2CppDumper 的当前 `dump.cs` / `script.json`，路径为 `C:\Code\Deskrawl-Reverse\data\schema`。
- `tools/forward/il2cpp_audit.py` 只读二进制与符号，不附加进程、不修改游戏。它支持 `disasm`、`constants`、`callers`、`resolve`；本文地址均为相对 `GameAssembly.dll` 的 RVA。
- 复核示例：

  ```powershell
  python tools/forward/il2cpp_audit.py disasm "DamageEffect$$wl" --max-bytes 0x1800 --out .tmp/wl.asm
  python tools/forward/il2cpp_audit.py constants "Character$$bqe" --max-bytes 0x400
  ```

  反汇编注释和常量值均来自当前二进制。`.tmp` 下的完整反汇编是临时证据，不入库。
- 下文把指令直接证明的结论与未展开的部分分开；“槽位语义”“状态修改明细”等未验证内容不作为定论。

## 2. 总览

一次通常的直接命中不是“拿目标面板伤害减去一个抗性”这么简单，而是至少四层：

1. **出手侧装配**：`DamageEffect.wl` 合并施法者、Effect、能力对象、全局玩家加成、暴击和随机浮动，形成一个舍入后的整数“出手伤害”。
2. **目标侧初检**：虚调用进入 `Enemy.bqa` / `Player.bqa`，两者都进入 `Character.bqa`；先判断不可命中、闪避等失败分支。
3. **攻守状态与属性修正**：攻方 `StatusEffectController.blg`，守方 `blg` 之外的 `StatusEffectController.blf`、`Character.bqe`、`bll` 都会在扣血前改变同一个 damage。
4. **扣血与命中后的被动**：写 `Character+0x118`；之后还有受击/死亡触发、状态效果、玩家专属反馈等分支。

所以“只读目标血条”或“只读几个固定属性快照”都不能还原单发伤害。哪怕只关心单发，也必须记录**同一次调用内**这些函数的前后操作数。

## 3. 出手侧：`DamageEffect.wl`

符号：`DamageEffect$$wl`，RVA `0x4a57b0`。入口 `rdi=this(DamageEffect)`，`r13=DamageEffect`，`r12=Eff.BaseDamage`。

### 3.1 基础整数

在施法者存在且仍有效时，函数执行以下装配：

```text
scaled = float(Eff.AttackScaling.bah(c.vh()))
baseInput = double(float(c.mst @ c+0xA0)) + double(scaled)
attackerBase = caster.bov(Eff.BaseDamage, baseInput)    // 虚槽 +0x1F8；返回 double
baseInt = trunc( attackerBase * c.vm(Eff.DamageType) ) // 仅当 c.msg 与 c.msa 均有效
```

- `c` 为施法上下文：`AbilityData @ +0x10`，父/施法上下文 `c* @ +0x18`，目标列表 `List<Character> @ +0x68`，施法者 `Character @ +0x58`，`@ +0xA0/+0xA4/+0xA8/+0xAC` 等为数值状态。
- 这里加的是 `float` 的 `c.mst`（偏移 `+0xA0`）与缩放后的 `AttackScaling`。随后才扩成 double 做乘法并取整。不能用最终属性面板直接替代中间值。
- `caster.bov(long,float)` 是 `Character` 的虚槽 `+0x1F8`（slot 12）。`Player.bov @0x56bfd0` 已闭合：`fwk * (BaseDamage + base * (trunc(baf(20,WeaponDamage)) + baf(3,Damage)))`；`Character.bov @0x696e00` 基类（例如 Enemy 施法者）尚未展开。§3 早期的“未知 V1”指的就是它。

### 3.2 `c.vm(DamageType)`：伤害口径乘区

RVA `0x49ff50`。

```text
x = Character.bpu(caster, type)                  // double；基值 = 1 + baf(65, DamagePercent) + 对应元素属性 baf(23..28)
if type == Arcane(5) 且 caster 是 Player 且 c.AbilityData 有效:
    p = float(Player.gby(player, 0x16, c.AbilityData)) // 0x16 = 22
    if p != 0:
        x += double(bj.baf(0x1C, caster.stat(0x1C))) * double(p)
return x
```

这里的 `0x16`、`0x1C` 是传给玩家/属性读取入口的参数，不应当作十进制文本。

### 3.3 `c.vn`：暴击、暴击伤害与部分条件乘区

RVA `0x4a0120`。输入原伤害 `base`、目标 `T`、`CanCrit`、`IsDirect`，并写出本次是否暴击的 `crit`。现已闭合为：

```text
forced = 0.0f
if (IsDirect && c.vb() && !c.msp && parent=[c+0x18] 存在 && !parent.msp)
    forced = parent.msz                                  // +0xC0，强制暴击阈值兼额外乘数
if (!CanCrit) crit = false
else if (forced > 0.0f) crit = true                      // 必暴，不抽随机，即使 CanCrit=false
else crit = (Character.bpr(caster, T, c.AbilityData) > Random.value)
                                                    // chance = baf(4, stat4 + StatusEffectController.bli + Player.bps)
if (crit) {
    bonus = c.vq(c.AbilityData)                     // = baf(5,caster.stat5) + c.msu + Player.gdq(player,c.msa)
    red = baf(60, T.stat60)                         // CritDamageReduction
    m = (1.0f - max(0.0f, float(red))) * bonus
    m *= (forced > 0.0f ? forced : 1.0f)
    base *= 1.0 + m
    player = c.vi()                                // 运行时 caster 实为仍有效的 Player
    if (player 有效) base *= 1.0 + Player.gby(player, 0x17=23, c.msa)
}
if (IsDirect && c.vb()) {
    ok = T.bpf() || (T 是 Player 且 byte[T+0x1D0]!=0)
    if (ok) base *= parent.msw                      // +0xAC，无额外强制暴击条件
}
return base
```

- `c.vb()` **不是目标扫描，也不是“是否暴击”条件**：它要求 `c.msg` 是有效 `Player`、`parent=[c+0x18]` 非空、`c.msg` 与 `parent.msg` 是同一对象，并且 `c.msa` 与 `parent.msa` 都有效且为同一 `AbilityData`。也就是同施法者的同一技能主记录/通道 tick 记录。`forced`、`vf` 与 `msw` 均受这个链路门控。
- `c.vq` 的无效施法者回退是 `1.5f`；有效时 `Player.gdq`、`bli`、`Player.bps` 是还未逐个展开的 buff/条件修正。`Player.gby(0x17)` 的查表算式已闭合，但 stat23 实际有哪些表项仍须看运行时；见 §15.3.1。`Character.bpr` 的完整公式与 `Player.bpv` 等未闭合项见 §15。
- 普通路径上 `Random.value` 在 `c.vn` 内、每次目标都有机会抽取；其后的 `Random.Range(0.9f,1.1f)` 又是独立一次随机，顺序不能调换。

### 3.4 `c.vq`、`c.vf` 与关键常量

- `c.vq`（RVA `0x4a0510`）无效施法者时返回常量 **1.5**；否则读取施法者属性槽 `5`（经虚属性函数和 `bj.baf`，转 float），加上当前能力相等时的 `this+0xA4`，若施法者是 Player 再叠加 `Player.gdq(player, AbilityData)`。
- `c.vf`（RVA `0x49f770`）在 `c.vb()`、本上下文和父上下文条件成立时返回 `parent+0xC4`，否则返回常量 **1.0**。
- 本次读出的数值常量为：

  | 使用处 | 常量位置（RVA） | 数值 |
  |---|---|---:|
  | `wl` 随机范围 | `0x373c80c` / `0x373c774` | 1.1f / 0.9f |
  | `wl` double 基数 | `0x373c8f0` | 1.0 |
  | `vn` 暴击系数基数 | `0x373c7d8` / `0x373c8f0` | 1.0f / 1.0 |
  | `vf` 回退值 | `0x373c7d8` | 1.0f |
  | `vq` 回退值 | `0x373c840` | 1.5f |

  因而主路径的随机浮动区间实际是 `[0.9, 1.1]`，代码里是明确常量，不是猜测。

### 3.5 主路径乘区顺序

对每个有效目标，若 `Eff.SourceHitFraction > 0`，先走独立的来源分数公式：

```text
x = double(c.msr) * double(Eff.SourceHitFraction) * double(c.msq)
```

它绕开普通基础整数、`c.vn` 与随机区间，之后汇入共同的舍入与受击调用。`SourceHitFraction` 分支的完整游戏语义（例如它具体由哪些反伤/反射效果创建）仍待归类。

普通路径：

```text
x = c.vn(double(baseInt), target, Eff.CanCrit, Eff.IsDirect, out crit)
x *= Random.Range(0.9f, 1.1f)                  // float 结果再提升为 double
if caster 仍有效:
    x *= caster.vtable[+0x228/+0x230](target, c.AbilityData, Eff.DamageType)
if c.AbilityData 仍有效:
    x *= caster.vtable[+0x238/+0x240](c.AbilityData)
if Eff.IsDirect 且 caster 实为 Player:
    x *= Player.gcr(player, c, target)
x *= double(c.msq)
if Eff.IsDirect 且 parent=[c+0x18] 非空:
    x *= double(c.vf()) * double(float(parent+0xA8))
```

这里 `+0x228/+0x230` 是 `bpv`（`Character.bpv` 基类加和表已闭合，`Player.bpv` 覆写仍待闭合），`+0x238/+0x240` 是 `bpy`（`Character.bpy` 唯一实现已闭合为 `(1 + wd0*baf33 + wd1*baf34 + wd2*baf61 + bpz) * StatusEffectController.blh`），`Player.gcr` 是仅 `IsDirect && caster is Player` 的角度/条件乘区，仍未闭合。`bpy` 的 `blh`、`bpz(Player)` 的运行时表项，以及 `Player.bpv` 的 `pow/prf` 循环是出手侧最重要的未闭合 buff 缺口，详见 §15；`Player.gby` 的通用查表算式与 `Player.bpz` 的函数体已在 §15.3.1 静态闭合。

然后调用 `Math.Round`（`0xebe0`；二进制中可见银行家舍入的 0.5/奇偶路径），把 double 舍入成整数；再取施法者等级（有效施法者读 `ObscuredInt(caster+0x20).ljx()`，否则 1）：

```text
rounded = Math.Round(x)
level = caster 仍有效 ? ObscuredInt(caster+0x20).ljx() : 1
```

### 3.6 真正的受击转发

`wl` 在 RVA `0xea80` 的转发器里取目标 `p=[target]`，调用其 `+0x258/+0x260` 方法对，传参：

```text
target.bqa(
    long damage = (long)rounded,
    bool crit,
    DamageType Eff.DamageType,
    int  attackerLevel,
    bool Eff.IsDirect,
    Character caster,
    AbilityData c.AbilityData,
    bool Eff.SuppressTargetHitVFX)
```

符号表确认 `Character` 声明 `virtual bool bqa(long,bool,DamageType,int,bool,Character,ScriptableObject,bool)`；`Enemy`（Slot 18，RVA `0x7de8d0`）和 `Player`（RVA `0x56c0a0`）均显式 `override`。参数类型与栈上传参逐项吻合，因此这里就是进入实际受击结算的边界。插桩前仍应运行时确认目标虚表映射，但它是目前证据最强的直击锚点。

转发返回 `bool`，写回 `wl` 的 `r12`。只有成功且 `IsDirect` 才把目标加入 `c.msj`，但循环本身不检查 `c.msj`，因此同一目标列表内重复项不会被去重跳过。

`wl` 还可能发出**同一目标循环内的第二笔 `bqa`**：首发成功且 `Eff.IsDirect`、目标运行时为 `Player`、`c.vj()` 得到有效 `Enemy` 且 `[enemy+0x128]==0`、`Player.fxd(target)>0` 时，按 `Player` 的荆棘属性对那个 `Enemy` 结算一次反伤。它与首发的随机、舍入、减伤互相独立，参数是 `crit2`、`Physical`、`IsDirect=false`、`caster=null`、`ability=null`，不加入 `c.msj`。完整公式、触发门控和观测点见 §15。

## 4. 目标侧通用结算：`Character.bqa`

RVA `0x698760`。`Enemy.bqa` 是短包装：调用 `Character.bqa`，返回前在仍存活时读取最大生命属性 `7`（`MaxHealth`），用 `hp/maxHealth` 更新 `Enemy+0x1F0` 的非空委托；它不额外改伤害。`Player.bqa` 同样先调用 `Character.bqa`，随后多段玩家专属 UI/反馈调用尚未展开。

### 4.1 入口否决与闪避

```text
if target[+0x128] != 0: return false
if target.bpm():                             // 实际读 StatusEffectController+0x6B
    damage-type irrelevant feedback; return false
if IsDirect:
    dodge = max(0, float(bj.baf(0x16, target stat getter(0x16))))
    if Random.value < dodge:
        target feedback + global event; return false
```

- `Character.bpm()`（RVA `0x697850`）的实现只是检查目标存在且其 `StatusEffectController` 的字节 `+0x6B`；这里是真实的免伤/不可命中门，不是普通属性。
- `Character.bos()`（RVA `0x696d30`）就是读取属性 `0x16` 后 `max(0, value)`；在 `bqa` 中它是闪避概率。
- 这些是随机/分支结果：即便把状态值全录下，纯算术重放不会自动知道这次随机有没有判中。必须把 `crit`、闪避结果、各状态 hook 的返回值作为**本次计算的实际操作数**记录。

### 4.2 攻方状态、守方状态与 `Character.bqe`

在非闪避路径、扣血前：

```text
attacker = arg f (wl 的施法者)
if attacker 仍有效 且 attacker.StatusEffectController(+0x130) 非空:
    damage = attacker.controller.blg(damage, DamageType)

if target.StatusEffectController(+0x130) 非空:
    if controller[+0x68] != 0:
        damage = (long)Math.Round(double(damage) * 1.3)
    if controller 对象仍有效:
        damage = target.controller.blf(damage, DamageType)

damage = Character.bqe(target, damage, DamageType, attackerLevel)
damage = max(damage, 1)

if target.controller 仍有效:
    stopped = target.controller.bll(ref damage)
    if stopped:
        通知目标虚槽 +0x308/+0x310
        if damage <= 0:
            HitFlash.dca(false)
            return true                  // 命中被吸收/抵消，但没扣血
```

- `blg`（RVA `0x4e8ea0`）、`blf`（RVA `0x4e8b60`）、`bll`（RVA `0x4e9bc0`）都是**直接改写 damage 的状态效果总入口**。它们遍历状态集合并调用各状态的处理逻辑；单个状态贡献是下一阶段的首要工作。
- `blg` 是攻方状态直接改输出；`blf` 是守方在基础减伤前改；`bll` 之后还能把伤害压到 0 并阻止扣血。这就是为什么只观察最终攻击面板、或只采一个统一快照不足以给出“全 buff 状态下的单发伤害”。
- `controller+0x68` 为真时先用 **1.3** 缩放并银行家舍入；常量在 RVA `0x373c908`。

### 4.3 `Character.bqa` 实际调用的两个防御函数

#### `Character.bqd`（RVA `0x698e60`）：等级相关护甲/魔抗

```text
level = max(1, attackerLevel)
def = (DamageType == Physical(0)) ? bj.baf(StatType.Armor=8, rawStat(8))
                                 : bj.baf(StatType.MagicResist=9, rawStat(9))
d = double(def)
return d / (d + double(level) * 50.0)
```

其中 `50.0` 位于 RVA `0x373c9d0`。注意是 `bj.baf` 处理后的属性，再化为 double；玩家等级来自施法者的 `ObscuredInt`。

#### `Character.bqe`（RVA `0x698ee0`）：四项减伤

```text
damage = long a
p = Character.bqd(target, DamageType, attackerLevel)
r = clamp(float(bj.baf(typeReductionStat, rawStat)), 0, 1)
s = clamp(float(bj.baf(StatType.DamageReduction=64, rawStat)), 0, 1)
f = bj.baf(StatType.FinalDamageReduction=66, rawStat)     // 取 max(0, finite)

result = (1 - s) * (1 - r) * (1 - p) * double(damage)
result = result - f
return (long)max(0, trunc(result))
```

`DamageType` 到第一项属性槽的跳转表（RVA `0x699114`）实测为：

| DamageType | 值 | 属性槽 | StatType |
|---|---:|---:|---|
| Physical | 0 | `0x33` | PhysicalDamageReduction 51 |
| Fire | 1 | `0x34` | FireDamageReduction 52 |
| Cold | 2 | `0x35` | ColdDamageReduction 53 |
| Lightning | 3 | `0x36` | LightningDamageReduction 54 |
| Poison | 4 | `0x31` | PoisonDamageReduction 49 |
| Arcane | 5 | `0x37` | ArcaneDamageReduction 55 |
| 其他 | >5 | `0x33` | 回退到 PhysicalDamageReduction |

公式里的 `f` 在当前二进制里确实是**从乘积里减去的独立一项**，而不是再乘一个 `(1-f)`；不要根据枚举名把它“修正式”地理解。`bj.baf(stat, incoming)`（RVA `0x4b8290`）封装了 `bj.bad(stat)` 上限比较：把原始属性值限制到由属性槽决定的上限，并对 NaN/Inf 做了保护；每个槽的上限值仍需单独读取 `bj.bad` 的映射。

### 4.4 扣血与命中后

```text
before = target.HP raw @ +0x118
after = max(0, before - damage)
target[+0x118] = after
```

这是本路径里真正改写目标生命的点。随后：

- 根据 `IsDirect` 等条件走受击动画/闪烁、虚槽 `+0x2E8/+0x2F0`（带 damage 和 crit）通知、HP 池相关虚槽 `+0x268/+0x270` 等。
- 若血量为 0，还会走 `0x14f50` 的死亡处理及虚槽 `+0x2C8/+0x2D0`；这些不是扣血算术本身，但可能触发后续伤害、护盾、回血或被动。
- `Enemy.bqa` 返回成功结果并更新 `hp/MaxHealth`；`Character.bqa` 的返回值并不等于“实际扣血数”，例如 `bll` 吸收时它仍可返回 `true`。

## 5. 还没有闭合的部分

以下是当前证据不能跳过、也不能凭名字补写的缺口：

1. **状态贡献明细**：`StatusEffectController.blg/blf/bll` 的循环、类 `bn` 的各子类覆写、`StatusEffectData` 的字段，以及每个效果改的是加算、乘算、减伤、免伤还是响应。未完成前，不能说“全 buff 状态已定义”。
2. **属性合成**：`Character` 的虚属性读取（`vtable+0x1D8/+0x1E0` 指向的动态实现）与 `bj.bad` 各属性上限；`bj.baf` 只完成了包装语义，内部基础属性+装备+buff 的累加仍未拆。
3. **出手侧的具名乘区**：未知虚调用 V1、`caster+0x228`、`caster+0x238`、`Player.gcr`、`Player.gdq/gcd`、`c.vh/vb/vi` 还只有调用形状与已读到的部分行为；`Player.gby` 的浮点查表与 `Player.bpz` 的函数体后来已在 §15.3.1 闭合，但这不等于知道运行时哪些天赋/装备写入了表项。此前 `cal` 的 `status-truth` 是在解释本仓已有读数的重算，不能代替这里的游戏函数。
4. **主路径之后的非扣血分支**：`wl` 在 `0x6282` 附近的第二次 `Enemy.bqa(...direct=false...)` 调用，以及 `c.va`、`c.ve`、`Player.fxd/gdu/ged`、`Enemy` 相关回调，尚未判明是反伤、连携、受击被动还是击杀触发。那里可能产生新伤害，属于后续路径而不是当前已闭合的直击乘法。
5. **其他入口**：周期伤害每跳、仆从/装备/符文来源、护盾/反射、直接改 HP 的代码，都还没有用同样方法证明走或不走此链。

## 6. 下一步：把“原操作数”做成可验收的采集点

在继续静态还原的同时，插桩设计应从当前读数方式改为**按一次计算归属的操作数轨迹**：

1. 首先拆 `blg/blf/bll` 与实际生效的 `StatusEffectData/bn` 子类，得出单个状态分别进入哪些属性或乘区的清单。
2. 在 `DamageEffect.wl` 入口及关键分支处记录：`c`、`Effect`、目标、`BaseDamage`、level、浮点中间值、random/crit 实际结果、每个动态乘区的返回值。仅记录“原始对象快照”不包含随机和函数返回。
3. 在 `Character.bqa` 的真实入参和返回、`bqe/bll` 前后、`+0x118` 写入前后记录同一命中 ID，从而同时得到“出手值、各减伤阶段值、实际 HP 差分、是否闪避/吸收”。
4. 先离线模拟并加测试，再到人工实机验收；不把自动键鼠测试作为验收手段。

这份报告第一轮只闭合直击主路径的结构与多数算术。继续做的是上述 1–3，而不是再给原快照叠加未经验证的解释字段。§8 起是同一二进制上的后续追补，优先于 §5 的首轮缺口清单。

## 7. 与 0.1.0 现行读数的对照

- 现行 `DamageRecorder` 挂在虚方法 **`Enemy.bqa`**（RVA `0x7de8d0`）的 vtable 上，并在原调用前后读取目标 HP 及双方状态。它记录的 `amount` 已经是 `wl` 完成全部出手乘区、随机和舍入之后的 `Enemy.bqa` 入参；之后的 `Character.bqa` 中攻方 `blg`、守方 `blf`、`bqe`、`bll` 还会改变这个数及实际扣血。前后 HP 差分是很好的**结果锚点**，但不能单凭它反推中间哪一层改了多少。
- 现行挂钩只覆盖 `Enemy` 的覆写；`Player.bqa` 是另一份覆写。只靠 Enemy 入口不能说明玩家受击或其它直接改 HP 的路径。
- QoL 的现有挂钩通过替换 IL2CPP 虚表槽工作，因此适合 `Enemy.bqa` 这类虚方法；`DamageEffect.wl` 等直接调用不是同一种挂法。要把出手侧中间量变成实测轨迹，需要另做安全的小范围原生拦截和回退验证，或先只在这些函数的虚调用子入口记录，不应在未验证的情况下直接上线。
- 因此“已有 amount、HP 差分和前后快照”是基线，新的采集应补上其间的函数阶段值与实际分支结果；不是把现有数据换个名字当成新的完整答案。

## 8. 属性合成的落点：游戏实际读取的是加成后的 `Character.boh`

§5 第 2 条所说的“基础值、装备、buff 如何合成”不能只由命名猜。当前二进制的属性读取有一条清楚的分界：

1. `Character.boi(StatType)`（RVA `0x696a20`）从角色自己的混淆字段取基础值。例如：
   - Stat `3` → `+0x50`（`ObscuredLong`）
   - Stat `4` → `+0x84`（`ObscuredFloat`）
   - Stat `5` → `+0x98`（`ObscuredFloat`）
   - Stat `6` → `+0xac`（`ObscuredFloat`）
   - Stat `7` → `+0x30`（`ObscuredLong`）
   - Stat `10` → `+0x70`（`ObscuredFloat`）
   - Stat `14` → `+0xd8`（`ObscuredLong`）
   - Stat `22` → `+0xc0`（`ObscuredFloat`）
   - Stat `8/9/11/12/13` 及其它未列分支在这份基类实现中返回 `0`，不能把 `0` 当成最终值。
2. `Player.boi`（RVA `0x554910`）和 `Enemy.boi`（RVA `0x7de510`）覆写了一部分属性。玩家把 Stat `11/12/13` 分别落到 `+0x1a4/+0x1b8/+0x1cc`，Stat `0/1/2` 走 `Player.fvh` 后再决定是否取 `+0x190`；其余回退基类。敌方的覆写仍待逐项拆完。
3. `Character.boh(StatType)`（RVA `0x6968f0`）先通过虚调用（类对象 `+0x1e8` 槽）取得上面的原始 double；若 `Character+0x130` 的状态控制器存在且处于活动状态（`controller+0x10 != 0`），就**尾调用 `StatusEffectController.blc(controller, stat, raw)`**，否则直接返回 raw。

`StatusEffectController.blc`（RVA `0x4e89d0`）的三个字典查询不是“再叠一层来源不明修正”，而是完整的当前修饰账本：

```text
ncq[stat]   Flat          默认 0
ncr[stat]   PercentAdd    默认 0
ncs[stat]   PercentMult   默认 1

blc(stat, raw) = ncs[stat] * (raw + ncq[stat]) * (1 + ncr[stat])
```

反汇编里可以逐条对上：默认值 `0/0/1.0` 由泛型字典读取调用提供，`1.0` 常量位于 RVA `0x373c8f0`；实际返回值在 `xmm0`。因此 `boh(stat)` 才是伤害代码调用属性 getter 后看到的最终值。

同一控制器的 `blb(StatModifier)`（RVA `0x4e8730`）把三种修正分别归账：

- `ModifierType = 0`（Flat）：`ncq[stat] += actual`；
- `ModifierType = 1`（PercentAdd）：`ncr[stat] += actual`；
- `ModifierType = 2`（PercentMult）：`ncs[stat] *= (1 + actual)`。

`StatModifier` 的 `Stat` 在结构 `+0x0`、`Type` 在 `+0x4`、`ObscuredFloat Value` 在 `+0x8`。`actual` 是混淆值解密后的浮点实数。`blb` 的其它类型直接返回，不写任何字典。`ncp/nct` 两个 `List<StatModifier>` 的生成、清理和 `blg/blf/bll` 与这些字典的调用时序不属于这一条结论，仍需闭环。

## 9. 可核算的状态行为：增伤、减伤与层数幂

以下三个函数是 `StatusEffectBehavior` 虚方法的动态实现，不是靠类名推断。它们都以当前 `bn` 实例与传入的整数伤害为操作数，返回新的整数伤害，属于**“原操作数 → 新操作数”**的直接证据。

- **`DamageAmplificationBehavior.bbm`**（RVA `0x4ba8d0`）：若 `FilterByDamageType`（`this+0x38`）为真，且传入 `DamageType` 不等于 `this+0x3c`，原样返回。否则用 `LeveledFloat.bah(level)`（`this+0x10`，`level = status+0x38`）取百分比；若状态可叠层且当前 `stacks > 1`，乘上 `stacks`；返回 `trunc((1 + pct) * damage)`。
- **`DamageDealtReductionBehavior.bbn`**（RVA `0x4babf0`）：取同一个等级化百分比；层数大于一且 `StatusEffectData.Stackable`（`status+0x10` 指向的数据 `+0x21`）为真时，乘数为 `pow(1 - pct, stacks)`，否则为 `1 - pct`；返回 `trunc(multiplier * damage)`。它没有 `DamageType` 过滤。
- **`DamageReductionBehavior.bbm`**（RVA `0x4bc310`）：数值和叠层规则同上一项，但先做 `FilterByDamageType` / `AffectedDamageType` 检查，不匹配返回原值。

`LeveledFloat.bah`（RVA `0x4b83f0`）返回的是混淆字段解出的等级化百分比，不是展示文本。层数幂与 `1.0` 常量均见实测反汇编；`cvttsd2si` 的截断发生在每项行为返回值上，因此“多项减伤先算总乘数再截断”与“每项分别截断”并不等价，后续多个行为的调用次序必须保留。

状态实例和控制器为后续明细提供了实际内存入口：`StatusEffectController+0x20` 是活动 `List<bn>`；`bn+0x10` 指向 `StatusEffectData`，`bn+0x34` 是当前层数，`bn+0x38` 是行为取等级时使用的整数。基类 `StatusEffectBehavior` 的两个伤害虚槽默认直接返回原伤害（RVA `0x4bfff0`），所以“看到一个状态”与“它改了伤害”是两件事；必须按实际生效类型和实参记账。

## 10. 状态进入单发伤害的真实顺序与“原操作数”

对 §4.2 的调用点继续展开后，可以把扣血前每一次改写写成下面这条**整数伤害流**。`a/b` 等是本次调用实际传入的操作数，不是面板或日志推断值。

```text
d0 = DamageEffect.wl 最终整数（现行 Enemy.bqa 入口记录的 amount）
d1 = attacker.controller.blg(d0, DamageType)             // 攻方，按状态列表正序
d2 = (target.controller+0x68 != 0)
       ? trunc(Math.Round((double)d1 * 1.3))              // 1.3 是独立标记；先 round 再截断
       : d1
d3 = target.controller.blf(d2, DamageType)               // 守方，按状态列表正序
d4 = Character.bqe(target, d3, DamageType, attackerLevel)
d5 = max(d4, 1)
d6 = d5
absorbed = target.controller.bll(ref d6)                 // 护盾，逆序遍历，直接扣 d6
if (!absorbed || d6 > 0):
    HP_after = max(0, HP_before - d6)
```

- `blg`（`0x4e8ea0`）和 `blf`（`0x4e8b60`）都是两层正序枚举：外层 `controller.ncm`，内层 `status.data.Behaviors`（`StatusEffectData+0x60`）；`bn.nbf`（`+0x18`，剩余秒数）不大于 0 的状态被跳过。虚分发器 `0xf470` 的槽号在反汇编中分别是 `0xe`（`blg` → `bbn`）和 `0xd`（`blf` → `bbm`）；两者形参都是 `(bn, long damage, DamageType type)`，其中 `bbn` 的实际实现没有读 `DamageType`。每次行为调用的 `long` 返回值成为下一次调用的输入，而不是最后统一成一个浮点乘积。
- §9 的增/减伤返回都经过 `cvttsd2si`，所以行为次序与“每项都截断还是最后截断”确实会改变整数结果。记录最终 `amount` 无法恢复这些分支的返回序列；必须在同一次 `Character.bqa` / `DamageEffect.wl` 调用里记录每一项的输入、输出与行为实例身份。
- `blf` 前的 `+0x68` 乘数实测是 `mulsd 1.3`、调用取整函数（`0xebe0`，双精度 round-to-even）、再 `cvttsd2si`；`1.3` 位型位于 RVA `0x373c908`。这与状态增伤的先乘后截断不同，不能合并成同一个“总增伤”。
- `bll`（`0x4e9bc0`）逆序遍历 `ncm`。对识别为 `ShieldBehavior` 的状态，取 `bn+0x78` 的剩余吸收量：`absorb=min(shield, *refDamage)`，同时减少两者；护盾归零就调用 `bkz` 移除该状态。它的 `true` 只表示发生过吸收，不代表已经完全抵挡；`Character.bqa` 只有在 `bll` 返回 `true` **且剩余伤害 <= 0** 时才走无扣血的提前返回。`bll` 返回后还会经 `bla` 等重算属性账本。

## 11. 已逐项核实的其它状态贡献

- **属性型状态（先改账本，再由属性 getter 进入公式）**：`bla`（`0x4e7da0`）遍历 `ncm × Behaviors`，对槽 11 调用 `bch`，将生成的 `StatModifier` 写入 `controller+0x58` 的列表，随后逐项调用 §8 的 `blb`。实际覆写者 `StatModifierBehavior.bch`（`0x4bfdc0`）对每个元素取值

  ```text
  base = decryptFloat(elem+0x08)                       // LeveledFloat.Base
  per  = decryptFloat(elem+0x1C)                       // LeveledStatModifier+0x08 + LeveledFloat.PerLevel@+0x14
  n    = max(unchecked(bn.level - 1), 0)               // bn.level 在 +0x38
  value = f32(f32((float)n * per) + base)              // 先单精度乘，再单精度加
  if (stacks > 1 && bn.data.Stackable) value = f32(value * (float)stacks)
  value = f32(value * *(float*)(bn + 0x3c))            // 无条件乘 nbm
  ```

  其中栈数是 `bn+0x34`，`Stackable` 位在 `bn.data`（`bn+0x10`）的 `+0x21`，不要求栈数大于 1 才读取该位；`nbm`（`bn+0x3c`）来自施加时的来源/状态数据映射，`bkn` 中默认 1，`bkm` 路径固定 1。再写入 `StatModifier` 副本（保留元素的 `Stat/Type`）并加入列表。也就是说，状态给的百分比、叠层、技能倍率最后都汇入 `ncq/ncr/ncs`，经 `blc` 和 `Character.boh` 的影子值读取；不能只按状态名称给伤害“加一个独立乘区”。
- **AbilityTag 条件增伤**：`blh(AbilityData)`（`0x4e9190`）遍历 `ncm × Behaviors` 的槽 15，把各 `bbg` 返回值相乘。唯一覆写者 `AbilityTagDamageMultiplierBehavior.bbg`（`0x4ba1a0`）在 `AbilityData.wd(this.tag@+0x10)` 为真时返回 `1.0 + (double)bn+0x3c * LeveledFloat(this+0x14, bn.level) * stacksOrOne`，否则返回 `1.0`；其中 `Stackable` 为真取当前 `stacks`，否则取 `1`。这条由 `Character.bpy` 读取，不是 `blf/blg` 里的逐状态整数流；它和属性倍率共同构成另一条出手侧乘区，最终必须与 §3 的 `c.vq/c.vf` 调用点对齐。
- **DOT 与立即引爆不走 `DamageEffect.wl`**：`StatusEffectController.Update` 的时间驱动 tick 调用行为槽 5 `bbr`，`DamageOverTimeBehavior.bbr`（`0x4bb400`）自行算伤并经共享转发器 `0xea80` 进入目标的 `bqa`；装备触发的 `EquipmentEffect_TriggerDotDetonation` → `bln` → `bbs`（`0x4bb7f0`）也走这个转发器。它们会被现有 `Enemy.bqa` 钩看到（只要目标是敌人），但不会出现在 `DamageEffect.wl` 的出入参上；也不能把 `Enemy.bqa` 的一个 hit 自动归因到玩家某次出手。

目前仍未完成的是“每个状态的每一次实际调用都记录到”：DOT 之外的装备/天赋来源、其它行为虚方法的生效点、控制器条件位与异常上限的完整映射，以及玩家受击分支。下一步实现应围绕这些已知实参点埋只读观测，而不是继续给当前快照增加猜出来的 `buff_multiplier`。

## 12. 状态类别与单发结算的关系图谱

以下按 `StatusEffectBehavior` 的动态实现与其消费点归类；“无直接伤害覆写”不等于状态没有其它玩法效果。

| 行为类别 | 实际入口 | 对一次直击的作用 |
|---|---|---|
| `DamageDealtReductionBehavior` | 攻方 `blg` → `bbn` | 链式减少出手整数伤害 |
| `DamageAmplificationBehavior` | 守方 `blf` → `bbm` | 对受击整数增伤；可按伤害类型过滤 |
| `DamageReductionBehavior` | 守方 `blf` → `bbm` | 对受击整数减伤；可按伤害类型过滤 |
| `VulnerableBehavior` | `bla` 置 `controller+0x68`；`bqa` 读取 | 无伤害方法覆写；硬编码 `Math.Round(d*1.3)` |
| `ImmuneBehavior` | `bla` 置 `controller+0x6B`；`bpm` 读取 | 完全取消本次命中，不进入算术 |
| `ShieldBehavior` | `bll` 检查行为存在，读取 `bn+0x78` | 在 `max(1)` 后吸收并扣减伤害；与输出快照里的“有盾”不同 |
| `StatModifierBehavior` | `bla` → `bch` → `blb` → `blc` → `Character.boh/bj.baf` | 间接改属性池：攻防属性、暴击率/暴伤、护甲/抗性、元素池等均可能使用最终属性 |
| `AbilityTagDamageMultiplierBehavior` | `Character.bpy` → `blh` → `bbg` | 仅对匹配标签的能力乘条件增伤；`1.0 + ...` 作为 double 乘区 |
| `SourceCritChanceBonusBehavior` | `Character.bpr` → `controller.bli` → `bcg` | 加暴击概率，不改已掷出的伤害；应在暴击判定前随实际概率记录 |
| `DamageOverTimeBehavior` | `Update` → `bbr`（tick）或 `bln` → `bbs`（引爆） | 自行产生另一笔伤害并经 `0xea80` 送目标 `bqa`；不是本次直击的乘区 |
| `HealOverTimeBehavior`、`CCDiminishBehavior`、`DialogueBehavior`、`OnEndEffectBehavior` | 各自非伤害虚方法 | 未覆写 `bbm/bbn`；不直接进入直击整数流；治疗/控制/触发效果另行研究 |
| `StunnedBehavior`、`ImmobilizedBehavior`、`PeriodicAreaEffectBehavior` | 无伤害覆写或独立范围效果 | 没发现其直改单发算术；不能由此推断它们对行动轴或区域伤害无影响 |

`bla` 根据行为子类缓存的能力标志落在 `controller+0x68..+0x6F`；与直击已经对上号的是 `+0x68`（易伤增倍）和 `+0x6B`（完全免伤）。DoT 元素标记等其它字节仍属于后续条件增伤/周期路径的待展开部分。`DamageType(0..5)`、`StatType` 的枚举值和实际消费属性槽必须分别保存，不能用显示名互代（例如物理减伤槽为 51、毒减伤槽为 49）。

DOT tick/引爆已证明会把目标 `bqa` 的“是否允许闪避/表现”参数置 0 并携带来源 `Character`/`StatusEffectData`，所以同一条 `Enemy.bqa` 轨迹里可能混入周期伤害、装备引爆与直击；仅凭目标为敌人或时间相邻无法区分来源。实现采集时必须把这些来源参数与调用栈/调用入口一起归档，或者对直击入口本身记录，不能把它们合称同一张“命中榜”的数据来源。

## 13. 混淆属性与等级化修饰的二进制解码

§8、§11 只说明属性 getter 和 `bch` 从哪里取值；要真正读取属性，还必须还原混淆结构本身。以下结论均来自当前 `GameAssembly.dll` 的反汇编，并已由独立的纯离线实现复核。

| 结构/函数 | RVA | 布局与语义 |
|---|---|---|
| `ObscuredFloat` / `lih` | `0x45fae0` | 20 字节：`hash` `+0x00`、`hiddenValue` `+0x04`、`currentCryptoKey` `+0x08`、`fakeValue` `+0x0C`、旧字节缓存 `+0x10`。前三项全为 0 时返回 `+0.0f`；否则交换 `hiddenValue` 的字节 1 与 2，再与 key 按位异或，将所得位型原样解释为 float。 |
| `ObscuredLong` / `lkq` | `0x4610a0` | 32 字节：`hash` `+0x00`、`hiddenValue` `+0x08`、`currentCryptoKey` `+0x10`、`fakeValue` `+0x18`。前三项全为 0 时返回 0；否则返回 `unchecked((hidden - key) ^ key)`，64 位回绕。 |
| `LeveledFloat.bah` | `0x4b83f0` | 40 字节：`Base`（20 字节）`+0x00`、`PerLevel`（20 字节）`+0x14`。`n = max(unchecked(level - 1), 0)`，先 `f32((float)n * PerLevel)`，再加 `Base`；两步都是 binary32 舍入，最后才由调用方扩成 double。 |
| `StatModifierBehavior.bch` | `0x4bfdc0` | `LeveledStatModifier` 元素 0x38 字节：`Stat +0x00`、`Type +0x04`、`LeveledFloat Value +0x08`（故 PerLevel 在元素 `+0x1C`）。数值按 §11 的顺序计算，先等级内乘加，再条件乘栈数，无条件乘 `nbm`，写进新的 `ObscuredFloat` 并追加到 `StatModifier` 列表。 |

补充边界：

- `lih` / `lkq` 的哈希与 cheating detector 只做校验或副作用，正常返回值不因哈希不匹配而改变；`fakeValue`、旧字节缓存不参与解码。不能用 `fakeValue` 替代明文读取。
- 解码必须保留位型：`-0.0f`、次正规数、NaN 的原位型都应原样返回。构造混淆值时可能随机生成 key；读取不需要复现随机或写回结构。
- `bch` 的 `Stackable` 是 `bn+0x10` 指向的 `StatusEffectData+0x21`，不是 `bn` 自身的字节；`nbm`（`bn+0x3C`）不经过 `stacks > 1` 门控。`bkn` 在施加时写默认倍率 1.0，若来源运行时类型恰为 `Player`，再读 `Player.pqz`（`+0x548`）的 `StatusEffectData -> float` 值并取 `1.0f + value`；`bkm` 路径写 1.0。`bch` 读取的是调用当下的实际字段，不能仅凭 `StatusEffectData` 定义静态推导。
- 等级/栈数若在状态创建后被其它刷新逻辑修改，本段没有逐条审计所有写入端；这一点不影响“读取 `bch` 入参实际值并按其公式解码”的正确性，但不能把初始字段当成整个生命周期的最终值。

永久代码位于 `src/DeskrawlProbe/Core/ObscuredValue.cs`：提供 `DecodeFloat`、`DecodeLong`、`LeveledFloatBah`、`StatModifierBehaviorValue` 四个只读纯函数，不依赖游戏运行，不写游戏内存。`tests/ValueSelfTest` 的 30 个向量断言覆盖正常 key、零 key、零哨兵、篡改 hash、NaN/−0/次正规数、64 位回绕、`level-1`、binary32 舍入判别与 `bch` 的栈数/Stackable/nbm 组合；C# 原型与 Python 精确 binary32 原型的结果一致。当前这一步只交付“读得对”的基础解码函数与离线证据，还没有把它接到游戏内存批量读属性；更上层的逐次运算观测仍需按 §6 的轨迹设计接入。

## 14. HP 写入点旁路审计：并非所有伤害都经过 `Enemy.bqa`

对当前二进制的 `Character` 系 HP 写入指令做全量扫描后，除通用受击与治疗外，还存在不会出现在 `Enemy.bqa` 入口钩里的扣血路径。结论分为“可观察伤害”“直接改 HP 的非受击路径”与“明确待证实项”三类：

| 入口 | RVA | 与现有 `Enemy.bqa` 钩的关系 |
|---|---|---|
| `Character.bqa` / `Enemy.bqa` / `Player.bqa` | `0x698760` / `0x7de8d0` / `0x56c0a0` | 通用受击实现及两覆写；现有钩能看敌方目标，不能看玩家目标。 |
| `DamageOverTimeBehavior.bbr`（tick） | `0x4bb400` | 经共享转发器 `0xea80` → 目标 `bqa`；目标是敌人时可在现有钩看到，但入口不是 `DamageEffect.wl`。 |
| `DamageOverTimeBehavior.bbs`（引爆） | `0x4bb7f0` | `EquipmentEffect_TriggerDotDetonation.chd` → `StatusEffectController.bln` → `bbs` → `0xea80` → `bqa`，同样可被 Enemy 钩看到。 |
| **`Enemy.cwf`**（处决/即死） | `0x7dea50` | **直接写 `HP=0`，不调 `bqa`，现有钩完全不可见**。已证两条调用来源：`TalentEffect_AbilityExecute.cqk` 在 `0x7b1d33` 直呼；`c.ve` 在 `0x49f74b` 直呼，后者又被 `DamageEffect.wl`（`0x4a666a`）与 `StatScaledDamageEffect.wl`（`0x4b787b`）在同一施法中调用。因此一次直击可能先产生可见的 `bqa` 伤害，再追加一次不可见的处决。 |
| `Enemy.bqb`（免死） | `0x7dea10` | 在 `Character.bqa` 扣到 0 后经虚槽 `+0x268` 调用；若 `+0x1F8` 关联角色非空且 `+0x128!=0`，把 HP 写回 1。命中入口可见，但“最终实际扣血”必须以返回后的 HP 为准。 |
| `Character.bqh` 系（治疗）/ `bqi`（直接设 HP）/ `Enemy.bqq` 百分比重设 / `Player.fx*` 上限 clamp 等 | `0x699270` / `0x699350` / `0x7deec0` 等 | 可改写 HP，但不是伤害管线；不能把任何 HP 变化都计入单发伤害。 |

`cwf` 自身还有门禁：目标生存标记、`bpm(false)`、遭遇类型、Boss 标记等；两条调用来源都包含概率/阈值判定。现有日志若只看到 `Enemy.bqa`，可能漏掉同一施法中的处决。因此下一步的观测范围不能只围绕 `wl` 和 `bqa`，还应覆盖 `Enemy.cwf`（至少记录进入、目标与调用来源），并把每个受击入口的返回后 HP 写入同一个施法上下文。`cwf` 来源识别需要调用栈或外层调用上下文，仅靠目标 HP 前后差分无法区分普通伤害与即死。

尚未由反汇编闭合的旁路包括陷阱爆炸、自伤等：目前只确认没有发现其它直接写 HP 的指令，不能宣称这些机制一定走或一定不走 `bqa`。**玩家荆棘反伤已在 §15 闭合**：它是 `wl` 同一目标循环中的第二笔 `bqa`，不是另一条直接写 HP 的旁路。DOT tick/引爆的行为字段语义与部分处决概率来源也只按调用形状推断，需在实现轨迹时用运行值验证。

## 15. `DamageEffect.wl` 操作数复核与 §3 校正

本轮对 `DamageEffect.wl`（`0x4a57b0`）从入口到两次受击转发做了完整静态复核，并对 `Character.bpv/bpy`、`Player.bov` 等子树展开。以下 **[实]** 均直接由当前 `GameAssembly.dll` 指令、常量或 `dump.cs` 字段偏移确认；**[未]** 是仍需运行时截获或继续反汇编的缺口。本轮仍未附加游戏进程，不能把静态操作数当成实测 buff 已生效。

### 15.1 首发：基数与逐目标公式

```text
level = c.vh()                                        // 可受 c.mtc 覆盖等影响
base = c.mst + Eff.AttackScaling.bah(level)           // c+0xA0 与等级化 float；仅 c.msg 有效时
baseLong = trunc( caster.bov(Eff.BaseDamage, base) * c.vm(Eff.DamageType) )

对 c.msi 的每个 target：
  跳过 null、无效对象 [target+0x10]==0、或 [target+0x128]!=0    // 循环无 msj 去重
  if (Eff.SourceHitFraction <= 0):
      dmg = c.vn(baseLong, target, Eff.CanCrit, Eff.IsDirect, out crit)
      dmg *= Random.Range(0.9f, 1.1f)                 // float → double
      if (caster 与 c.msa 有效):
          dmg *= caster.bpv(target, c.msa, Eff.DamageType)    // 虚槽 +0x228
          dmg *= caster.bpy(c.msa)                            // 虚槽 +0x238
      if (Eff.IsDirect && caster is Player):
          dmg *= Player.gcr(caster, c, target)        // 仅 Player；por 角度/条件表 [未]
      dmg *= c.msq                                    // +0x8C float→double
      if (Eff.IsDirect):
          dmg *= parent.msv * c.vf()                 // parent=[c+0x18]；msv +0xA8 无门控，vf 默认1
      rounded = Math.Round(dmg)
  else:
      rounded = Math.Round(c.msr * Eff.SourceHitFraction * c.msq)
      crit = false                                    // 不走 vn/Range/bpv/bpy/gcr/vf/msv
  success = target.bqa(long(rounded), crit, Eff.DamageType,
                       有效 caster ? caster.等级(+0x20).ljx() : 1,
                       Eff.IsDirect, caster, c.msa, Eff.SuppressTargetHitVFX)  // 0xea80 → [target.vtable+0x258]
  if (success && Eff.IsDirect) c.msj.AddIfNotPresent(target)
```

- `Player.bov @0x56bfd0`：`fwk * (BaseDamage + base * (trunc(baf(20,WeaponDamage)) + baf(3,Damage)))`。`fwk @0x556bc0` 本身仍 **[未]**；`Character.bov @0x696e00`（非 Player 施法者）仍 **[未]**。因此不能把 Player 闭式套给 Enemy 施法者。
- `c.vm @0x49ff50`：`Character.bpu @0x697fa0` 给出 `1 + baf(65,DamagePercent) + baf(元素属性)`；仅 `DamageType=Arcane(5)` 且施法者为 Player、`c.msa` 有效时再加 `baf(28) * Player.gby(player,22,c.msa)`。`gby` 的查表算式见 §15.3.1；stat22 在运行时有哪些表项、是否对具体能力生效仍 **[未]**。属性数字与显示名只按 dump/绑定对应。
- 首发 `bqa` 返回 false 时是否还会有其它“最终扣血”是 `bqa` 内部问题，不在 `wl`；这里只确认 `wl` 的两次转发点。`bqa` 的完整结算见 §4，`cwf` 处决等旁路见 §14。

### 15.2 暴击、强制暴击与出手侧其它乘子

- 强制判定：`IsDirect && c.vb() && !c.msp && parent && !parent.msp` 时 `forced=parent.msz @+0xC0`。`forced>0` 必暴、不抽随机，即使 `Eff.CanCrit=false`；暴击乘区最后额外乘 `forced`。`CanCrit=false` 且无强制时恒不暴。
- 普通判定：`Character.bpr(caster,target,c.msa) > Random.value`（`0x697dc0`）。`bpr` 的率式是 `baf(4, caster.stat(4) + StatusEffectController.bli(caster.controller,caster) + caster.bps(target,c.msa))`；`bli`、`Player.bps` 仍 **[未]**。随机点是 `Random.value @0x2a1a250`。
- 暴击时 `c.vq(a) @0x4a0510`：施法者有效时 `m = baf(5,caster.stat(5))`；若 `a` 与 `c.msa` 同一有效对象则 `m += c.msu @+0xA4`；若施法者为 Player 且 `a` 有效则 `m += Player.gdq(player,a)` **[未]**。有效时返回 `float m`，施法者无效回退 `1.5f` 不适用正常首发。
- 暴击乘区：`m = (1 - max(0,baf(60,target.stat60))) * (baf(5,caster.stat5) + c.msu + Player.gdq) * (forced>0 ? forced : 1)`；`target.stat60` 是 `CritDamageReduction`。`base *= 1+m`。
- 暴击后若 `c.vi()` 仍得到有效 Player：`base *= 1 + Player.gby(player,23,c.msa)`；`gby` 的通用查表算式见 §15.3.1，但 stat23 的实际表项仍 **[未]**。这条只在暴击分支内。
- 非暴击也执行：若 `IsDirect && c.vb()`，`target.bpf()` 为真 **或** `target` 是 Player 且 `byte[target+0x1D0]!=0` 时 `base *= parent.msw @+0xAC`。`target.bpf` 基类为 false，`Enemy.bpf` 仅 `EncounterType ∈ {1,2}`；`Player+0x1D0` 语义 **[未]**。所以 `msw` 不依赖暴击，但受同施法链门控。
- `c.vb @0x49f270` 已闭合为“同一施法者、同一技能的父/子记录”：`c.msg` 是有效 Player、`parent=[c+0x18]` 非空、二者 `msg` 是同一 Unity 对象，且 `c.msa`/`parent.msa` 为同一有效 `AbilityData`。它不是目标判定。
- `c.vf @0x49f770`：`c.vb() && !c.msp && parent && !parent.msp` 时返回 `parent.mta @+0xC4`，否则 `1.0f`。在普通路径 `IsDirect` 下无条件乘 `parent.msv * c.vf()`。
- `c.va @0x49f160` 只在首发 `crit && success` 时调用，是命中后回调派发，未发现写回伤害；`c.ve` 概率事件不改两发数值。`Math.Round @0xebe0` 后 `cvttsd2si` 取整为 `long` 传给 `bqa`。

### 15.3 `bpv` / `bpy` / `bpz`：基类、`bpy` 骨架与 `Player.bpz`

- `Character.bpv @0x698080` **[实]**：初值 `1.0`，以下是纯加和，返回 `1+Σ`。

| 条件（均针对本次 target） | 加到乘积的项 |
|---|---|
| `hpFrac=HP/MaxHealth`；攻方 `[+0x15C]` 为假且 `hpFrac>0.8`；或攻方该 bool 为真 | `baf(29,攻方 DamageVsHealthy)`；攻方 bool 为真时同时加 30 |
| 攻方 `[+0x15C]` 为假且 `hpFrac<0.3`；或该 bool 为真 | `baf(30,攻方 DamageVsInjured)` |
| `target.bpg()` | `baf(31,攻方 DamageVsSlowed)` |
| `target.bpi() \|\| target.bpk()` | `baf(43,攻方 DamageVsImmobilized)` |
| 目标 controller 有效且 byte `+0x6C/+0x6D/+0x6E` 分别非零 | 分别加 `baf(45/46/63,攻方 DamageVsBleeding/Poisoned/Burned)`（字节语义按相应 stat 归纳，**[推]**） |
| `target.bpf()` | `baf(32,攻方 DamageVsElite)` |
| `target.bpq(attacker,target)` | `baf(58,攻方 DamageVsDistant)` |
| 目标 controller 有效且 byte `+0x68` 非零 | `baf(40,攻方 VulnerableDamage)` |

  `target.controller=[target+0x130]`，有效指非空且 `[+0x10]!=0`。`MaxHealth` 是 `stat(7)` 经 `baf`；`HP` 读 `target+0x118`。`bpg/bpi/bpk/bpq` 都是返回 bool 的独立谓词，其中仅 `bpf` 已闭合；不能只看 controller 字节就断言谓词一定真（反之亦然）。这一整段全是出手前的攻守状态/属性，**应逐项记“谓词结果”与当时属性值**。
- `Player.bpv @0x566fe0` **[未闭合]**：先调基类 `Character.bpv` 得初值；若 `target` 有效、`target.bpf()` 真且 `ability`（本次是 `c.msa`）有效则加 `Player.gcw(ability)` **[未]**。其后是 `Player.pow @+0x390`（`List<(TargetStateCondition,StatusEffectData,DamageType,float Bonus,AbilityData,float BaseBonus,bool Multiplicative)>`）、`Player.prf @+0x578` 等目标状态条件表循环，配套 `Player.gcv/gcg/gce/fvx/StatusEffectController.bmk`。**是否生效、加还是乘、顺序都未闭合，是首发及第二发共用的核心缺口。**
- `Character.bpy @0x698610` **[实]**（唯一实现）：`(1 + wd0*baf(33,BasicAttackDamage) + wd1*baf(34,StrongAttackDamage) + wd2*baf(61,SpecialAbilityDamage) + this.bpz(ability)) * StatusEffectController.blh(controller,ability)`。`wd_i=AbilityData.wd(i) @0x4a1020` **[实]** 就是 `ability.Tags @+0x28` 的 `Contains(i)`（空列表为 false）；`bpz` 基类返回 0，`Player.bpz @0x568240` **[实]** 的完整加项见 §15.3.1；`blh @0x4e9190` 是攻方 controller 状态乘区 **[未]**。`controller` 无效会抛异常。
- `Player.gcr @0x566a40` 只确认初值 1.0、枚举 `Player.por @+0x370` 的 `(AbilityData, float HalfAngle, float Bonus)` 并做角度/条件判断 **[未闭合]**。它不是通用“玩家增伤”，不能凭名字归成某些 buff。
- 第二发中 `target(Player).bpv(enemy,null,Physical)` 走的是 `Player.bpv` 覆写；`ability=null` 时理论上仅依赖 ability 非空的条目会被跳过（**[推]**，未逐条核），但通用承伤/条件仍需按同一套运行时操作数取证，不能拿基类加和表代替。

#### 15.3.1 `Player.bpz @0x568240` **[实]**：技能加伤查表、继承项与法力比例项

对有效的 `AbilityData* ability`（`Character.bpy` 实参为 `c.msa`），`bpz` 不抽随机、不访问目标，只读 Player 自身字段并返回一个 `float` 加伤值。`Character.bpy` 把它直接加到括号内，外面没有额外倍率；`bpz` 自身也没有最后取整或统一乘数。以下均为单精度 `addss/mulss`，`stat(n)` 指文档沿用的虚属性 getter，`baf` 为 `bj.baf @0x4b8290`。

`bpz` 用到的 Player 字段/表，名字与类型直接来自 dump：

| 字段 | 类型 | 偏移 | 在 `bpz` 中的作用 |
|---|---|---|---:|
| `pog` | `float` | `+0x330` | 法力比例项的系数 |
| `ppi` | `Dictionary<AbilityTag,float>` | `+0x3F0` | 按当前技能标签匹配的加项 |
| `pqa` | `Dictionary<AbilityData,float>` | `+0x480` | 按技能对象直接匹配、并可被继承的加项 |
| `pql` | `Dictionary<ValueTuple<TalentEffect_AbilityModifier.ModifiedStat,AbilityData>,float>` | `+0x4D8` | 按（修正类型、技能对象）匹配的加项 |
| `pqm` | `Dictionary<ValueTuple<TalentEffect_AbilityModifier.ModifiedStat,AbilityTag>,float>` | `+0x4E0` | 按（修正类型、技能当前 Tags）匹配的加项 |

记 `D=ModifiedStat.Damage=2`、`T=ability.Tags`、`get(表,key)=存在则取 float、缺失则 0`。按实际执行顺序：

```text
s = 0.0f
for (tag, v) in ppi:                         // +0x3F0，真实字典枚举
    if T.Contains(tag): s += v
s += get(pqa, ability)                       // +0x480

d = ability.InheritsBuffsFrom                // AbilityData+0x30
if d != null && [d+0x10]!=0:                // 仅一层有效继承
    s += get(pqa, d) + get(pql,(D,d))        // gcu(this,ability,pqa,D)

r = 0.0f
cap = baf(14, stat(14))                      // StatType.MaxMana=14，返回 double
cap64 = trunc_toward_zero_i64(cap)           // cvttsd2si
if cap64 > 0:
    raw = float(Player+0x120) / float(cap64) // 当前法力 <nej>，分子不清零、分母截断后再转 float
    if raw < 0: r = 0.0f
    else if raw > 1: r = 1.0f
    else: r = raw                            // NaN 不满足任一比较，原样保留
s += r * pog

// gby(this,D,ability)：+0x4D8 与 +0x4E0 两张表
s += get(pql,(D,ability))
for ((st,tag),v) in pqm:
    if st == D && T.Contains(tag): s += v
return s
```

- **`gby @0x5645a0` 的通用语义**：`gby(player, stat, ability)` 在 ability 空或无效时返回 `0.0f`；否则返回 `pql[(stat,ability)]`，再枚举 `pqm`，把第一元等于 `stat` 且 `AbilityData.wd(tag) @0x4a1020` 为真的值全部 `addss`。`wd(tag)` 实际就是 `Tags @+0x28` 的 `IndexOf(tag)!=-1`（`Tags` 空时为 false），没有额外隐藏条件。这里的匹配是“列表是否含该 tag”，不是按 tag 次序或次数加权；`ppi` 同样。
- **`gcu @0x5685f0` 的继承项**：仅当 `ability.InheritsBuffsFrom` 非空且其 IL2CPP 对象有效（`[+0x10]!=0`）才贡献 `pqa[d]+pql[(D,d)]`。`pqa.get(ability)` 与 `get(pql,(D,ability))` 在直接技能项里各算一次；若有效继承 `d`，又分别以 `d` 为键再加一次。`gcu` 不递归到 `d` 的 `InheritsBuffsFrom`，也不为 `d` 加 `ppi/pqm`；`pql[(D,d)]` 只在 `gcu` 的继承项中出现，`gby(this,D,ability)` 仍按当前 `ability` 查，不按 `d` 查。
- **法力项**：分母先由 Player 自身的 `stat(14)` 读取，再经 `baf(14, …)`，其 double 结果向零截成 `int64`；只有截断后的值 `>0` 才计算。分子是 `float(*(long*)(player+0x120))`，即现有探针所称的当前法力 `<nej>`；除法为单精度浮点。它按的是**法力/经 baf 的 MaxMana** 比例，不是生命比例，也不是 `BaseMaxMana + 0x30` 原始值。比较结果将负数归零、大于 1 归 1；等式边界 `raw==0/1` 分别保留 0/1，NaN 则穿过比较保留。最后乘 `pog` 再加进总和，`pog` 为负或 `r` 为 NaN/Inf 时 `bpz` 自身不再夹取。
- **表的写入证据**：`gcy @0x568e60(float x)` 只有 `player.pog += x`；`fzm @0x55e9d0(tag,x)` 做 `ppi[tag]+=x`；`fzu @0x55f330(ability,x)` 做 `pqa[ability]+=x`；`gbx @0x5640e0(stat,ability,tag,x)` 在 ability 为空/无效时做 `pqm[(stat,tag)]+=x`，否则做 `pql[(stat,ability)]+=x`（忽略 tag）。三个字典写入都先缺键置 0 再累加，证明四张表是可累加的浮点修正表；扫描到 `gbx` 的直接调用候选 `EquipmentEffect_AbilityModifier.cdz+0xfc @0x77c7cc`，`fzm/fzu/gcy` 未扫到直接 `call` 不代表没有 delegate 注册。没有逐一恢复所有调用者前，不能把某个表项硬命名成某个具体天赋/装备或据此声称穷尽全部 Player 增伤。

**闭合边界**：以上闭合的是 `Player.bpz` 的函数体、`gby/gcu` 的查表/继承/法力算术以及 `AbilityData.wd` 的标签谓词。`stat(14)` 更内层的属性合成、`pog` 在何时被谁注册为多少、四张表实际有哪些条目、以及外层 `blh` 的逐状态乘区仍未闭合；运行时应记录这些实际输入/表项，不能仅凭静态表名把一次命中归到某个 buff。此处是同一哈希 `GameAssembly.dll` 的静态反汇编结论，未新增或修改采集代码，也未作新的实机验证。

### 15.4 同一 `wl` 内的第二笔伤害：玩家荆棘反伤

```text
if (!success || !Eff.IsDirect) goto after;
if (!(target is Player)) goto after;
enemy = c.vj()                         // c.msg as Enemy；为 null/无效/[enemy+0x128]!=0 则不触发
fxd = Player.fxd(target)               // @0x557260: trunc(baf(39, target.stat39))，Thorns；<=0 不触发
thornsBase = Character.bpu(target,0) + baf(48,target.stat48)   // bpu(Player,0)=1+baf(65)+baf(23)
dmg2 = (double)fxd * thornsBase * Player.bpv(enemy,null,Physical)  // 0xeb10 → vtable+0x228；Player 覆写
crit2 = false
if (byte[target+0x5AC] != 0):          // Player 的 bool 门控
    crit2 = Character.bpr(target,enemy,null) > Random.value
if (crit2) dmg2 *= 1 + baf(5,target.stat5)   // Character.boq，仅 stat5，无 CritDamageReduction/gdq/gby
dmg2 = Math.Round(dmg2)
enemy.bqa(long(dmg2), crit2, DamageType.Physical=0,
          target.等级(target+0x20).ljx(), IsDirect=false,
          caster=null, ability=null, suppress=false)    // 0xea80 第二处，返回忽略
```

- 第二发固定打 `c.vj()` 的 Enemy；通常 `c.msg` 即该 Enemy，不能据此说一定等于普通攻击者本人，更不能把它并进首发伤害。它是同一次 `wl`、同一目标循环中的独立第二笔 `bqa`：独立随机、独立舍入、独立受击/减伤，不加入 `c.msj`。应记为 `trigger=thorns_reflect`、来源 Player 的 Thorns、目标 `enemy`。
- 第二发不要求首发暴击；`SourceHitFraction>0` 时首发 crit=false 仍可能触发第二发。第二发暴击门控 `[target+0x5AC]` 为 0 时不抽随机、不暴击；为 1 时 `ability=null`，`bli` 被短路但 `target.bps(enemy,null)` 仍调用。`Character.boq` 是 `float baf(5,target.stat5)`。
- 首发 `Random.Range(0.9f,1.1f)` 是每目标正常路径必抽；`c.vn` 的暴击随机在有强制时跳过；第二发随机在首发 `bqa` 成功后由 `target+0x5AC` 门控。顺序是：首发暴击（可选）→ Range（普通路径）→ 第二发暴击（可选）；另外命中后的 `c.ve` 概率随机不改数值。
- 首发成功后仍有 `MoveStutter>0 → target.bqf`、VFX、`Player.gdu` 等表现/状态副作用，不进入两发算术；此处未逐条展开。

### 15.5 下一步运行时该截什么

静态闭式已覆盖已经拆出的 `Character.bpv`、`Character.bpy` 骨架及 `Player.bpz`、`Player.bov`、`Character.bpr` 的率式；要得到“这一次单发实际生效的全 buff”，仍需在运行时记录同一次调用的原操作数。优先捕获顺序：

| 点/RVA | 观测内容 |
|---|---|
| `wl @0x4a57b0` 入口 | `DamageEffect*`、`c*`；读静态配置、`c.msi` 目标、`c.msg/c.msa`、`c.mst/msq/msr/msu/msv/msw/msz/mta/msp/mtc` 标记；不修改 |
| `c.vn @0x4a0120` 入口/返回 | `baseLong,target,CanCrit,IsDirect`；返回的暴击输出及 `baf4/baf5/baf60`、bli/bps/gdq/gby 的实际值或至少最终返回值 |
| `caster.bov @0x56bfd0`、`c.vm` | 攻方 `fwk/baf20/baf3`、bpu 的各项，先分支已闭合部分 |
| `caster.bpv` 虚调（`wl 0x4a5cf4`）及 `Character.bpv @0x698080` / `Player.bpv @0x566fe0` | 入参 `attacker,target,ability,type`、返回值；基类每个 `if` 的谓词结果与当时 stat；Player 覆写的 `pow/prf` 条目匹配、加/乘与顺序（核心） |
| `caster.bpy @0x698610` 及 `bpy` 调用点 | 返回乘区；`wd0/1/2` 与 `bpz` 的函数体已静态闭合，仍需记录实际值；同时记录 `blh` 值和 controller 状态 |
| `Player.gcr @0x566a40` | 返回值和 `por` 表各项、角度条件命中项 |
| 首发 `bqa`（`0xea80` @ `0x4a5fa6`） | 最终 long 伤害、crit、DamageType、level、IsDirect、caster、ability、suppress；进入 `bqa` 后再记录减伤/防御操作数，返回后 HP；不要把 wl 的 long 当成最终扣血 |
| `0x4a6392/0x4a63f9/0x4a6441/0x4a64e5` | 荆棘第二发的 `fxd`、stat48、Player.bpv 结果、`+0x5AC`、bpr+随机、最终参数与返回；按返回地址区分两次 `0xea80` |

没有对 `Player.bpv/bps/gcr`、`bli/blh`、`Player.fwk/gcd/gdq/gcw`、`bpg/bpi/bpk/bpq` 作生效断言，均需运行时读实际操作数或继续静态闭合。`Player.gby` 与 `Player.bpz` 的静态算式已在 §15.3.1 闭合，但实际表项、`pog` 来源与运行时生效仍未经实测。证据与本轮完整反汇编保存在不进仓库的 `.tmp`：各 helper 经 `tools/forward/il2cpp_audit.py rva … --out …` 复核，函数体数据来源为同哈希 `GameAssembly.dll`。

## 16. 状态实例原始值的补采边界

- 目标构建的 `bn`（`StatusEffect`）大小为 `0xC8`。探针在每次命中边界的快照 `statuses[].instance_raw` 中，除已有的 `tick_base`/`tick_scale` 外，还保留 `nbl`、`nbm`、`nbp`、`nbu`、`nbv`、`nbw`、`nbz`、`ncb`、`ncc`、`ncd` 这些标的原始整型、布尔、双精度和单精度值（非有限浮点写 `null`）。这补上的是状态实例自身的等级、叠层相关与计时/计数状态，不把未命名的字段硬解释为最终乘区。
- 仍未采集的对象字段包括 `nbo`（`AbilityData*` 来源技能）、`nca`（施法上下文）及运行时 Unity 对象；行为列表也只解码 `DamageOverTimeBehavior`，其余行为只有 `runtime_type`。原始值字段面向每次命中补齐可复算输入，不提供命中之间持续轮询，也不替代对 `blc/blh/bli/bpv` 等归因函数的运行时截获。
- `ArchiveSelfTest` 新增的原始值断言验证了整数、浮点、布尔、`int64` 与 `null` 的 JSON 序列化；字段契约见 `docs/SCHEMA.md`。这是离线格式覆盖，未进行自动或手动实机验证。

## 17. 独立施伤者边界读数

- 受击入口 `TakeDamage` 除目标 `this` 外还带 `attacker` 与 `source`：前者是角色实参，后者是伤害来源效果对象。旧读数仅观察目标与当前玩家；若敌人攻击玩家（两者同为玩家指针），或独立单位/召唤物造成伤害，出手角色的状态根本没有进入可选范围。本轮在 `before` 与 `after` 两个边界新增可选的 `role="attacker"` 读数，记录该实参自己的生命、法力与状态列表。
- 仅当 `attacker` 非空且与本次 `target`、当前 `active_player` 都不是同一对象指针时才创建 `attacker` 条目，避免同一角色在快照中出现两份可能不同步的读数。若施伤者就是当前玩家或目标，读已有的 `active_player`/`target` 条目。施伤者指针在进入原受击函数前就先行登记（与现有伤害事件的玩家/非玩家分类一致），因此这次边界里的状态 `applied_by_actor_id` 不会抢先把它登记成 `unknown`。
- 这仍只是命中边界的三种角色观测：不轮询两次命中之间的到期/叠层/消耗，不把 `source` 伤害效果对象或 `applied_by_actor_id` 自动当成 `attacker`，也不读取未作为入口实参出现的其它角色。对 `Player.bpv/bps/gby`、`bli/blh` 和真实承伤操作数的运行时截获仍未部署、未验证，新增读数不能单独完成最终乘区归因。
- 归档自测新增一条独立施伤者快照样本：`target`、`active_player`、`attacker` 三条按顺序序列化，施伤者的 `health`、`mana=null`、`statuses=[]` 与局部 `attacker_mana_unavailable` 警告彼此关联；`ArchiveSelfTest` 共 82 项通过。此覆盖为离线合成数据，未自动或手动实机验收。
