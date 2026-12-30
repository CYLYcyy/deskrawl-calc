# DamageEffect.wl（`0x4a57b0`）可实现规格

> 范围：`DamageEffect.wl` 本体及其直接依赖；`Character.bqa` 只定义入口契约，内部细节归 bqa 规格。
> 真源：`C:\Code\DeskrawlProbe\docs\research\FORWARD-DAMAGE.md`（§2、§3、§15；冲突处以 §15 与反汇编为准）、`C:\Code\Deskrawl-Reverse\data\schema\dump.cs`、`GameAssembly.dll`（SHA-256 `a70ffe4a9888a720df9f9ff3f0d3efefaf07a734a5600b2c561686253ffa926f`）。
> 记号：**【实】**＝当前二进制指令闭合（反汇编见 `.audit/spec-wl/*.asm`，RVA 循 `script.json`）；**【实·§15】**＝真源 §15 已给出但本次未逐指令复核；**【未】**＝缺口；**【推】**＝推断，不作实现依据。指令地址均为 RVA。

---

## 1. 入口契约

### 1.1 函数与参数

```csharp
// dump.cs:375411-375412  RVA 0x4A57B0  Slot 4
public override void wl(c a);          // a = ctx
// 原生寄存器：rcx = this (DamageEffect E)，rdx = ctx (c*)；返回 void
```

`wl` 由 `AbilityEffect` 的出手管线调用；它自身不返回伤害值，全部输出通过 `Character.bqa` 与全局回调/事件产生。

### 1.2 `DamageEffect` 布局（`dump.cs:375390-375416`，继承 `AbilityEffect`）

| 偏移 | 类型 | 字段 | wl 中的用途 |
|---|---|---|---|
| `+0x30` | `long` | `BaseDamage` | 初始 `baseLong`；`caster.bov` 的第一个实参 |
| `+0x38` | `LeveledFloat` (0x28B) | `AttackScaling` | `.bah(level)`，见 §1.4 |
| `+0x60` | `bool` | `CanCrit` | 传给 `c.vn` |
| `+0x61` | `bool` | `IsDirect` | 传给 `c.vn`/`bqa`；门控 `gcr`、`msv*vf` 第二乘区、`msj`、`va` 的直击事件、荆棘第二发 |
| `+0x62` | `bool` | `SuppressTargetHitVFX` | 传给 `bqa`；VFX 抑制在 `AbilityEffect.wp` 内处理 |
| `+0x64` | `DamageType`（int enum） | `DamageType` | `vm` 实参；`bqa` 实参；`bpv` 实参 |
| `+0x68` | `float` | `MoveStutter` | `>0` 时调 `target.bqf(value)`；不参与伤害数值 |
| `+0x6C` | `float` | `SourceHitFraction` | `>0` 走源命中约分分支；否则走常规 `vn` 分支 |
| `+0x70` | `TokenSpec` | `AttackScalingToken` | wl 不读 |
| `+0x78` | `TokenSpec` | `BaseDamageToken` | wl 不读 |
| `+0x80` | `TokenSpec` | `SourceHitFractionToken` | wl 不读 |

`DamageType`：`Physical=0, Fire=1, Cold=2, Lightning=3, Poison=4, Arcane=5`（`dump.cs`）。
`AbilityEffect` 基类字段（Impact VFX/SFX 等）不参与 wl 的数值路径。

### 1.3 `c`（ctx）布局（`dump.cs:374885-374918`）

| 偏移 | 类型 | 字段 | 说明 |
|---|---|---|---|
| `+0x10` | `AbilityData` | `msa` | 本次技能；有效＝非空且 `[ptr+0x10]!=0`（Unity 对象有效位，下同） |
| `+0x18` | `c` | `msb.Cast` | **parent**（下文 `parent` 均指它）；`ValueTuple<c,c>` 第一项 |
| `+0x20` | `c` | `msb.ChannelTick` | 第二项；wl 本体不读（仅 trace 记录） |
| `+0x58` | `Character` | `msg` | 施法者（`caster`） |
| `+0x60` | `Character` | `msh` | primary target；wl 本体不读（仍由 `targets` 驱动） |
| `+0x68` | `List<Character>` | `msi` | 目标列表；wl 遍历它（迭代器，不是快照） |
| `+0x70` | `readonly HashSet<Character>` | `msj` | 直击成功目标去重集合；wl 只 `AddIfNotPresent` |
| `+0x89` | `bool` | `msp` | 门控 flag（`vf`/`vn forced`/`ve`） |
| `+0x8C` | `float` | `msq` | 乘区（普通分支；源分支） |
| `+0x90` | `long` | `msr` | 源分支基数 |
| `+0xA0` | `float` | `mst` | 基数加数 |
| `+0xA4` | `float` | `msu` | `c.vq` 暴击乘区加数（仅当 `c.msa` 与入参 ability 为同一有效对象） |
| `+0xA8` | `float` | `msv` | **本 ctx 的** `msv`；wl 的 `IsDirect` 第二乘区用的是 **`parent.msv`** |
| `+0xAC` | `float` | `msw` | 本 ctx 的；`vn` 用的是 **`parent.msw`** |
| `+0xB0` | `float` | `msx` | `c.ve` 概率参数（推断） |
| `+0xC0` | `float` | `msz` | `vn` 强制暴击值用的是 **`parent.msz`** |
| `+0xC4` | `float` | `mta` | `c.vf` 返回的是 **`parent.mta`** |
| `+0xC8` | `long` | `mtb` | wl 本体不读（trace 记录） |
| `+0xD0` | `Nullable<int>` | `mtc` | `HasValue`＝`byte[+0xD0]!=0`，值在 `+0xD4`；**c.vh 的等级覆写；trace 未记** |

其余字段（`msc/msd/mse`、`msf`、`msk/msl/msm`、`msn`、`mso`、`mss`、`msy`）wl 本体不读。

### 1.4 `wl_enter` 字段 ↔ 效果（`NativeOperandTrace.cs` `HookWl`；`NativeOperandRecord.WlEnter`）

记录时机：`self!=0 && ctx!=0` 时，在调用原 `wl` **之前**一次性读取。**这是调用入口快照，不是 `baseLong`，也不含 parent/目标列表内容/随机数/回调结果**。

| trace 字段 | 读取位置 / 类型 | 与 wl 的对应 | 注意 |
|---|---|---|---|
| `effect_ptr`、`ctx_ptr` | `self`、`ctx`（hex ptr） | 对象身份 | |
| `base_damage` | `*(long*)(self+0x30)` | `E.BaseDamage` | **不是** `baseLong`；仅当 `c.msg` 空/无效时 `baseLong` 才等于它 |
| `attack_scaling_hex` | `self+0x38` 起 40 字节，hex | `AttackScaling` 原始 `LeveledFloat`：`Base` ObscuredFloat 20B（`+0x0`）+ `PerLevel` ObscuredFloat 20B（`+0x14`） | 未解码；需 `ObscuredFloat.lih @0x45fae0` 解码后按 `bah` 计算。`bah(level)=Base+PerLevel*float(max(0,level-1))`（§3） |
| `can_crit` | `byte self+0x60` | `E.CanCrit` | 0/1 |
| `is_direct` | `byte self+0x61` | `E.IsDirect` | 0/1 |
| `suppress_vfx` | `byte self+0x62` | `E.SuppressTargetHitVFX` | 只随 `bqa` 传递，不改变 wl 乘法 |
| `damage_type` | `int32 self+0x64` | `E.DamageType` | |
| `move_stutter` | `f32 self+0x68` | `E.MoveStutter` | 阈值 `>0` 才触发 bqf |
| `source_hit_fraction` | `f32 self+0x6C` | `E.SourceHitFraction` | `<=0` 走常规分支（`comiss; ja`） |
| `ability_ptr` | `*(ptr*)(ctx+0x10)` | `c.msa`（有效时） | |
| `caster_ptr` | `*(ptr*)(ctx+0x58)` | `c.msg`（有效时） | |
| `primary_target_ptr` | `*(ptr*)(ctx+0x60)` | `c.msh` | wl 不使用；不要拿它当循环目标 |
| `targets_ptr` | `*(ptr*)(ctx+0x68)` | `c.msi` 列表对象 | **未记录列表元素**；迭代期间变化不会被捕获 |
| `chain0_ptr` | `*(ptr*)(ctx+0x18)` | `parent` (`c.msb.Cast`) | `parent` 的 `msp/msv/msw/msz/mta` **均未记录** |
| `chain1_ptr` | `*(ptr*)(ctx+0x20)` | `c.msb.ChannelTick` | wl 本体不读 |
| `msp` | `byte ctx+0x89` | 本 ctx 的 `msp` | 仅当 `parent==ctx` 或字段一致时才等价于 wl 用的 `parent.msp` |
| `msq` | `f32 ctx+0x8C` | 乘区 | wl 直接用本 ctx 的 `msq` |
| `msr` | `i64 ctx+0x90` | 源分支基数 | wl 直接用本 ctx 的 `msr` |
| `mst` | `f32 ctx+0xA0` | 基数加数 | wl 直接用本 ctx 的 `mst` |
| `msu` | `f32 ctx+0xA4` | `vq` 加数 | |
| `msv` | `f32 ctx+0xA8` | 本 ctx `msv` | wl 的 `IsDirect` 乘区用 `parent.msv`，**不是**这个字段 |
| `msw` | `f32 ctx+0xAC` | 本 ctx `msw` | `vn` 用 `parent.msw` |
| `msz` | `f32 ctx+0xC0` | 本 ctx `msz` | `vn` 用 `parent.msz` |
| `mta` | `f32 ctx+0xC4` | 本 ctx `mta` | `c.vf` 用 `parent.mta` |
| `mtb` | `i64 ctx+0xC8` | — | wl 不读 |

**未出现在 `wl_enter` 但复算需要的运行时值**：`c.mtc`（等级覆写，`c.vh`）、施法者对象有效性 `[caster+0x10]`、施法者等级 `caster+0x20`、parent 的 `msp/msv/msw/msz/mta`、`c.msi` 元素与各目标字段、Random 抽样值、`bqa` 参数/返回值。

### 1.5 归档中可用的其它事件（`NativeOperandTrace.cs` 已装钩子；只读，调用原函数后记录）

| kind | 参数（除事件公共字段） | 产出者 / 何时出现 | 在 wl 复算中的用途 |
|---|---|---|---|
| `bov_return` | `caster_ptr, base_damage, scaling(f32), result(i64)` | **仅 `Player.bov` 覆写**；`c.msg` 为有效 Player 时出现（非 Player caster 调 `Character.bov` 不会被记录） | `baseLong` 的两因子之一；`scaling` 即 `mst+AttackScaling.bah(level)` 的 f32 结果，可直接核对 |
| `vm_return` | `ctx_ptr, damage_type, result(f64)` | 有效 caster 分支 | `baseLong` 另一因子 |
| `vn_return` | `effect_ptr`（实为 **ctx**）, `target_ptr, input(f64), can_crit, is_direct, crit, result(f64)` | 常规分支每个通过 skip 的目标 | 输入为 `double(baseLong)`；`result` 是 `vn` 返回值；`crit` 用于 `bqa`/`va`/荆棘 |
| `character_bpv_return` | `caster_ptr, target_ptr, ability_ptr, damage_type, result(f64)` | `Character.bpv @0x698080` 返回 | Player caster 时是 `Player.bpv` 内层 base 结果；非 Player caster 时即 wl 乘区 |
| `player_bpv_return` | 同上 | `Player.bpv @0x566fe0` 返回 | Player caster 时 **wl 实际乘的是这个（外层）**；归档确认同一 wl_seq 下先 `character_bpv_return` 后 `player_bpv_return`（T005441804Z seq 9394/9395） |
| `player_bpz_return` | `caster_ptr, ability_ptr, result(f64)` | `Player.bpz @0x568240`（由 `Character.bpy` 虚调） | `bpy` 内部项；不是 wl 直接乘区 |
| `bpy_return` | `caster_ptr, ability_ptr, result(f64)` | `Character.bpy @0x698610` | wl 的 `caster.bpy(c.msa)` 乘区；Player caster 下 `player_bpz_return` 后紧跟 `bpy_return` 成对出现 |
| `gcr_return` | `caster_ptr, ctx_ptr, target_ptr, result(f64)` | `Player.gcr @0x566a40`；仅常规分支 `IsDirect && caster is Player` | wl 乘区 |

**事件归属判别（归档 T005441804Z）**：一个 wl_seq 内 Player caster 的顺序为
`bov → vm → vn → character_bpv → player_bpv → player_bpz → bpy → [gcr] → [额外 player_bpz/bpy/bov 对]`。
其中 `bpy_return` 紧跟在 bpv 之后、gcr 之前的那一对是 wl 自己的 `caster.bpy(c.msa)`；gcr 之后成对出现的 `player_bpz_return`/`bpy_return` 及 `bov_return(base_damage=0, scaling=0.3)` 不属于 wl 本体（见 §8）。
没有针对 `bqa` 参数/返回、`Random.Range`/`Random.value`、`Round`、`msj`、`va/ve/ged/gdu/bqf`、荆棘 `fxd/bpu` 的 trace。

---

## 2. 执行顺序（按 `wl.asm` 指令顺序）

```c
void DamageEffect.wl(c* ctx) {
  DamageEffect* E = this;
  long baseLong = E.BaseDamage;                 // 0x4a58c3; also saved at [rsp+0x168]
  if (ctx == null) throw;                       // 0x4a58cf
  int level = ctx.vh();                         // 0x4a58dd (called even if caster invalid)
  float scaled = E.AttackScaling.bah(level);    // 0x4a58eb
  int dt = E.DamageType;                        // esi = [E+0x64]
  Character caster = ctx.msg;                   // [ctx+0x58]
  if (caster != null && caster.[+0x10] != 0) {   // 0x4a5990-0x4a59af; otherwise skip to 0x4a5a04
      float baseF = ctx.mst + scaled;           // addss f32 (0x4a59b5)
      long r = caster.bov(E.BaseDamage, baseF); // virtual; rcx=caster, rdx=BaseDamage, xmm2=baseF
      double m = ctx.vm(dt);                    // 0x49ff50
      baseLong = (long)((double)r * m);         // cvtsi2sd + mulsd + cvttsd2si (trunc toward 0)
  }
  if (ctx.msi == null) throw;                   // 0x4a5a04-0x4a5a0b
  foreach (Character t in ctx.msi) {            // List<Enumerator>; 迭代期间列表/元素状态实时读取
      if (t == null) continue;                  // 0x4a5b80
      if (t.[+0x10] == 0) continue;             // Unity 对象无效
      if (t.[+0x128] != 0) continue;            // 入参目标必须 flag==0 才处理
      // ... 见 2.3 / 2.4 ...
      long rounded = (long)Math.Round(dmg);     // Math.Round 0xebe0 @0x4a5e96（两分支汇合）；cvttsd2si r8,xmm6 @0x4a5f71
      int lvlArg = 1;
      if (caster != null && caster.[+0x10] != 0)
          lvlArg = caster.Level;                // ObscuredInt at caster+0x20, .ljx() @0x4608e0
      bool success = t.bqa(rounded, crit, dt, lvlArg, E.IsDirect, caster, ctx.msa, E.SuppressTargetHitVFX);
      // ... 见 2.6 ...
  }
}
```

### 2.1 基数细节

- `level = c.vh()`：**先于施法者有效性检查**调用；`bah(level)` 也同样先算（即使 `c.msg` 无效，这两个调用仍发生，但结果不参与后续）。
- `scaled = AttackScaling.bah(level)`：**f32**。`bah @0x4b83f0`：`n = max(0, level-1)`；`PerLevel * (float)n + Base`（`cvtdq2ps; mulss; addss`），即 `Base + PerLevel * float(max(0, level-1))`，返回 float（`Base`、`PerLevel` 为解码后的 f32）。
- `baseF = ctx.mst + scaled`：**`addss` f32**（0x4a59b5）。FORWARD-DAMAGE §15.1 将该加法写作 double；以指令为准。
- caster 无效（空或 `[caster+0x10]==0`）→ **不调用 `bov`/`vm`**，`baseLong` 保持 `E.BaseDamage` 原值（不会加 `msc` 等）。这是首选公式之外的合法分支。
- 有效 caster：`caster.bov(E.BaseDamage, baseF)` 返回 `long`，`ctx.vm(dt)` 返回 `double`；`baseLong = cvttsd2si((double)r * m)`。
- `c.vm` 与 `bov` 都会再次读取 `c.msg`；`vm` 在 `c.msg==null` 时抛 NRE（`0x4a0110 → 0x365eb0`）。wl 只有在 caster 有效时才调入，正常不会触发。

### 2.2 逐目标循环：跳过条件

按 `List<Character>` 枚举顺序，每个元素依次：

1. `t == null` → 跳过（`0x4a5b80`）。
2. `t.[+0x10] == 0`（Unity 对象失效）→ 跳过（`0x4a5b9e`）。
3. `byte t[+0x128] != 0` → 跳过（`0x4a5ba9`，`jne` 回 MoveNext）。
4. 不做 `msj` 去重、不做距离/朝向过滤；同一目标出现多次会被处理多次。

入口处要求 `t[+0x128]==0`；但 bqa 之后又有 `[t+0x128]!=0` 的“死亡/移除回调”分支（§2.6），说明该字节可能在本次 bqa 或同步回调中被改写（【推】死亡/离场标记，见 §7 存疑）。

### 2.3 `SourceHitFraction > 0` 分支（0x4a5e56–0x4a5e7e）

```c
crit = false;                                  // [rsp+0x160] 初始为 0，本分支不回写
dmg = ((double)ctx.msr * (double)E.SourceHitFraction) * (double)ctx.msq;
```

- 指令：`cvtsi2sd xmm6, [rdi+0x90]` → `cvtps2pd xmm0, [r13+0x6c]` → `mulsd` → `cvtps2pd xmm1, [rdi+0x8c]` → `mulsd`。**先乘 `msr*SourceHitFraction`，再乘 `msq`，全程 double**；两个 float 都是先按 bit 升到 double 再乘。
- 本分支**不调用** `vn`、`Random.Range`、`bpv`、`bpy`、`gcr`、`msv*vf`；也不创建随机数消费（除 `vm` 已经发生外）。
- 归档复算：`msr`、`source_hit_fraction`、`msq` 三个输入全在 `wl_enter` 中，可直接得到 `dmg`；判别单测：`msr=5, fraction=f32(0.3), msq=f32(5/3)` → double `2.5000000397…` → banker's round → `3`（若误做 f32 得 `2.5` → `2`）。**以反汇编的 double 语义为准；早期按 float 的推理已被反汇编纠正。**

### 2.4 常规分支（0x4a5bd2–0x4a5e54）

```c
crit = false;
double vnOut = ctx.vn((double)baseLong, t, E.CanCrit, E.IsDirect, out crit);   // 0x4a0120
float  rnd   = Random.Range(0.9f, 1.1f);        // 0x2a1a180, f32
double dmg   = vnOut * (double)rnd;             // cvtss2sd then mulsd
if (casterValid && ctx.msa.valid)
    dmg *= caster.bpv(t, ctx.msa, E.DamageType); // virtual; Player → Player.bpv 覆写
if (ctx.msa.valid)
    dmg *= caster.bpy(ctx.msa);                  // virtual; 唯一实现 Character.bpy
if (E.IsDirect && caster is Player)             // 仅类型检查（c.msg 非空且为 Player；不要求 [+0x10]!=0）
    dmg *= Player.gcr((Player)caster, ctx, t);
dmg *= (double)ctx.msq;                          // 恒执行
if (E.IsDirect) {
    c* parent = ctx.msb.Cast;                    // [ctx+0x18]；为 null 则 NRE（0x4a66c9）
    float vf   = ctx.vf();                       // 0x49f770, f32
    float prod = parent.msv * vf;                // [parent+0xA8] * vf，mulss f32 (0x4a5e3f)
    dmg *= (double)prod;                         // cvtss2sd + mulsd
}
```

关键点与顺序：

1. `vn` 收到 `(double)baseLong`（`cvtsi2sd`）、`t`、`E.CanCrit`、`E.IsDirect`、`out crit`；`crit` 只由 `vn` 写入。`vn` 内部会使用 `c.msa`、`c.msg`、`parent=[c+0x18]` 的 `msp/msz/msw`，并按门控消费 `Random.value`、`vq`、`gcd/gby`、`bpr/value`。详见 §3 与 §7。
2. `Random.Range(0.9f,1.1f)`：float 重载，float 参数、float 返回；`cvtss2sd` 后乘到 `vn` 返回值上（`xmm6 = double(rnd) * xmm7`，结果顺序与交换律无关，但两侧都是 double）。
3. `bpv` 门控是 **`caster valid && c.msa valid`**；`caster valid` 指 `c.msg!=null && [c.msg+0x10]!=0`（0x4a5c97–0x4a5cc0）。不满足则跳过。
4. `bpy` 门控只有 **`c.msa valid`**（0x4a5d6b–0x4a5d96）；若 `c.msa` 有效但 `c.msg==null`，会在 bpy 调用前 NRE（0x4a66be）。Player caster 时 `Character.bpy` 内部再虚调 `Player.bpz`。
5. `gcr` 门控：`E.IsDirect && ctx.msg != null && ctx.msg is Player`（0x4a5dc4–0x4a5e02），类型检查用 vtable class；`c.msg` 无效对象不在此处检查 `[+0x10]`。`gcr` 只在**常规分支**存在，source 分支不调用。
6. `ctx.msq` 恒乘（0x4a5e0b）。
7. `IsDirect` 时：加载 `parent`，为 null 直接抛 NRE；`parent.msv @+0xA8` 与 `ctx.vf()` **先做 f32 `mulss`**，再把该 f32 乘积升为 double 后乘到 `dmg`。FORWARD-DAMAGE §15.1 写作两个 double 相乘；以指令为准。
8. 乘法次序：`((((vn*rnd)*bpv)*bpy)*gcr)*msq*prod`；每一步都是 double 乘法、逐步舍入，复算须按此顺序。`crit` 写回 `[rsp+0x160]`，最后载入 `r15b` 供 `bqa`/`va`（0x4a5e4b）。

### 2.5 舍入、等级与 `bqa` 调用

```c
double roundedD = Math.Round(dmg);              // System.Math.Round(double) @0xebe0；MidpointRounding.ToEven
long   damage   = (long)roundedD;               // cvttsd2si：向零截断（Math.Round 后已是整数值）
int    lvlArg   = (caster != null && caster.[+0x10] != 0)
                  ? caster.[0x20].ljx()          // ObscuredInt 解码；等级
                  : 1;
bool success = target.bqa(damage, crit, dt, lvlArg, E.IsDirect, caster, ctx.msa, E.SuppressTargetHitVFX);
```

- `Math.Round(double)` 默认语义＝**最近偶数（banker's rounding，`MidpointRounding.ToEven`）**：`2.5→2、3.5→4、-2.5→-2、-3.5→-4`。`0xebe0` 对 `0.5/1.0/-0.5` 常量做拆整数/小数比较，确认是银行家舍入路径（`.audit/spec-wl/round.asm`）。
- 随后 `cvttsd2si r8, xmm6` 将已取整的 double 转为 int64；对负数向零截断，但此时已是整数。两个分支在 0x4a5e7e 汇合，共用这次 Round 与后面的转 long。
- `bqa` 为虚方法，声明（`dump.cs:379343`）：
  `public virtual bool bqa(long a, bool b, DamageType c, int d, bool e, Character f, ScriptableObject g, bool h)`，
  语义为 `(damage, crit, damageType, level, isDirect, caster, ability, suppressTargetHitVfx)`。调用点 0x4a5f71 经转发器 `0xea80`；转发器重排为 `vtable[+0x258](this=target, damage, crit, damageType, level, isDirect, caster, ability, suppress)`（`0xea80.asm`）。实现：`Character.bqa 0x698760`、`Player.bqa 0x56c0a0`、`Enemy.bqa 0x7de8d0`，细节归 bqa 规格。
- `caster` 实参就是 `ctx.msg` 原指针（即使无效也照传）；`ability` 实参是 `ctx.msa`（即使无效也照传）；`suppress` 实参是 `E.SuppressTargetHitVFX`。`level` 实参按上面的 fallback 取 1。
- 返回值 `success` 存入 `r12b`；仅用于 §2.6 的 `msj`/`va`/荆棘/`ged→ve` 与最终返回。

### 2.6 `bqa` 之后的同步动作（严格顺序，均发生在当前目标末尾）

1. **`msj` 去重标记**（0x4a5fab–0x4a5fe3）：
   `if (success && E.IsDirect) ctx.msj.AddIfNotPresent(target);`
   两个条件都满足才调；`msj` 是 `readonly HashSet<Character>`。没有“已存在则跳过”的逻辑，只是加入。
2. **死亡/移除回调**（0x4a5fe8–0x4a61b1；此时 `va` 之前的独立分支）：
   - 条件：`target.[+0x128] != 0`（入口要求为 0；只有同步调用把它改写才可能进入）**且** `target is Enemy` **且** `ctx.msa` 有效 **且** `c.vi()` 为非空有效 Player。
   - 动作：取全局单例 `[global+0xB8] → [obj+0x168]` 的事件目标；非空则用其 delegate 派发一次事件，参数含 `caster=ctx.msg`、`ability=ctx.msa`、`target` 等；返回值忽略。
   - **不要求** `success` 或 `IsDirect`。若 `[target+0x128]` 在本次 bqa 中不改变，则该分支不可达（入口已跳过 `!=0`）；归档未提供该回调的触发证据。实现可为 no-op/事件钩子，不参与数值。
3. **`c.va` 命中后回调**（0x4a61b7–0x4a6274）：
   - 条件：`crit && success`（`test r15b, r12b`，r15b=vn 写出的 crit，source 分支恒 false），**且** `caster!=null && [caster+0x10]!=0`。
   - **不要求** `IsDirect` 才调用；但把 `E.IsDirect` 作为实参传进去。
   - 调用：`ctx.va(target, E.IsDirect, (long)roundedD)`（`cvttsd2si r9, xmm6`，与 bqa 同一个 long）；返回 `void`，忽略返回值。
   - 语义：`va` 是纯事件派发（`0x49f160`）：取全局单例 `[global+0xB8]` 的 `+0x148` handler，以 `(caster=ctx.msg, target, ability=ctx.msa, isDirect, damage, extra)` 调用；若 `isDirect` 再取 `+0x150` handler 派发第二次（`rdx=ctx`）；handler 表为空会抛 NRE。**不写回 wl 的任何数值/局部变量**；但 handler 是外部代码，可能改变游戏状态。
4. **第二发：玩家荆棘反伤**（`success && IsDirect` 后，见 §2.7）。
5. **收尾副作用**（0x4a64ea 起；不要求 success/IsDirect，凡通过 skip 的目标都执行）：
   - `if (E.MoveStutter > 0f) target.bqf(E.MoveStutter);`（`comiss; jbe` 跳过；`bqf @0x699130`）
   - 取 `target[+0x110]`（或 `target.transform`）位置，调用 `E.wp(pos)`（`AbilityEffect.wp @0x4a2940`，VFX；`SuppressTargetHitVFX` 在其中处理）。目标 Transform 取不到会 NRE（0x4a66ec）。
   - `Player p = ctx.vi(); if (p != null) Player.gdu(p);`（`op_Inequality`；`gdu @0x56cf60`）
6. **击杀/处决触发**（0x4a65ce–0x4a666f；在收尾副作用之后）：
   - 条件：`success && E.IsDirect` **且** `ctx.vi()` 为非空有效 Player（`op_Inequality(vi,null)`）**且** `target` 是 Enemy（`0xd480(target, Enemy类型)` 返回非空）。
   - 动作：`Player.ged(player, enemy, ctx.msa)`（`0x56d060`），随后 `ctx.ve(enemy)`（`0x49f620`）；二者 `void`/返回值忽略。`ve` 可概率性调用 `Enemy.cwf @0x7dea50` 触发处决，属于外部状态效果，**不改写本发伤害**。
   - `ged`/`ve` 只在 `IsDirect` 的直击成功后调用；`gdu` 对所有 target 调用（不要求 success）。

> 对实现者常问的三点直接回答：  
> ① `c.va` 位于 `msj.AddIfNotPresent` 与死亡回调之后、荆棘之前；条件是 `crit && success && caster valid`，**不要求 IsDirect 才调用**；参数 `(c* this, Character target, bool isDirect, long damage)`，void，不改 wl 数值/`hit`。  
> ② `ged → ve` 位于荆棘与 `bqf/VFX/gdu` 之后，条件 `success && IsDirect && c.vi() valid && target is Enemy`；`c.ve(ctx, enemy)` 参数 `(c* this, Character target)`，void，不改 wl 数值。  
> ③ 归档里“暴击额外效果（二次 `bov(scaling=0.3)` + 额外 `bpz/bpy`）”不属 wl 首发或荆棘闭式（§8）。

### 2.7 第二发：玩家荆棘反伤（§15.4，`0x4a6279–0x4a64e5`）

入口条件（全部满足）：

```
success && E.IsDirect
&& target is Player（vtable 类型检查 0x4a628d–0x4a62b5）
&& (Enemy enemy = ctx.vj()) != null && enemy.[+0x10] != 0   // c.vj @0x49fb50；有效 Enemy
&& byte enemy[+0x128] == 0                                   // 0x4a6380；非零跳过
```

注意：第二发不要求首发暴击；source 分支 `crit=false` 仍可触发。`target` 是本次受伤的 Player（`r14`），`enemy` 由 `ctx.msh` 经 `c.vj()` 取得（`test rax; je 0x4a66dd` 仅 catch 路径；随后用 `[enemy+0x10]` 校验有效性，无效跳过而非抛异常）。

计算（按指令顺序）：

```c
long  fxd   = target.fxd();                       // Player.fxd @0x557260；§15.4：trunc(baf(39,target.stat39))
if (fxd <= 0) skip thorns;                        // 0x4a639a test; jle
double base = target.bpu(0);                      // Character.bpu @0x697fa0
double add  = bj_baf(48, target.stat(48));        // baf @0x4b8290
double thornsBase = base + add;                   // addsd, base first, then add (0x4a63de-0x4a63fe)
double dmg2 = (double)fxd * thornsBase;           // mulsd
double bpv2 = target.bpv(enemy, null, DamageType.Physical);  // 转发器 0xeb10 → Player.bpv vtable+0x228; null ability
dmg2 *= bpv2;                                     // mulsd (0x4a640e)
bool crit2 = false;
if (target.[+0x5AC] != 0) {                       // Player bool field（不是 [target+0x128]）
    crit2 = Character.bpr(target, enemy, null) > Random.value; // bpr @0x697dc0; Random.value @0x2a1a250
}
if (crit2) dmg2 *= (1.0 + (double)target.boq());  // boq @0x696cf0 仅返回 baf(5,target.stat5)；加 1.0 后乘
dmg2 = Math.Round(dmg2);                          // 0xebe0
long d2 = (long)dmg2;                             // cvttsd2si
int  lvl2 = target.[0x20].ljx();                  // target(Player) 的 ObscuredInt 等级（0x4a64a6）
bool ignored = enemy.bqa(d2, crit2, DamageType.Physical /*0*/, lvl2,
                         /*isDirect*/ false, /*caster*/ null, /*ability*/ null, /*suppress*/ false);
// 转发器 0xea80 @0x4a64e5；不入 ctx.msj；无 msj/va/gcr/第二层荆棘
```

- 基数两部分的计算顺序：先 `bpu(target,0)`（`0x4a63ab`），再虚调 `target.stat(0x30=48)` + `baf(0x30, …)`（`0x4a63d9`），最后 `addsd`。`bpu(target,0) = 1 + baf(65,stat65) + baf(23,stat23)`（§3）。
- `Player.bpv` 为虚调覆写（转发器 `0xeb10` 调用 `vtable[+0x228]`）；**第二发用 `Player.bpv`，不是 `Character.bpv`**；传 `ability=null`、`DamageType=Physical`。
- 暴击门控 `[target+0x5AC]` 是 Player 字段；`bpr(target, enemy, null)` 即使 ability 为 null 也会在内部 `bpr` 调用 `bps(enemy,null)`（§15.4）。暴击乘区仅 `1 + baf(5,target.stat5)`，**不含** CritDamageReduction、`gcd`、`gby`。
- 第二次 `bqa` 的 `level` 是 **target（Player）** 的等级，不是 caster；`isDirect=false`、`caster=null`、`ability=null`、`suppress=false`；返回布尔值被忽略。
- 第二发有独立的随机（`Random.value`）、独立舍入、独立 bqa 受击结算；不写 `ctx.msj`；不会递归触发荆棘（因为 `isDirect=false` 且 caster=null）。
- 事件识别：没有专门的 `thorns` trace。`Player.bpv` 已被钩子覆盖，第二发会在同一 wl_seq 内产生额外的 `character_bpv_return`/`player_bpv_return` 嵌套事件；真正的首/二发区分点是 `bqa` 的两次调用（`0x4a5fa6` 与 `0x4a64e5` 两个 `call 0xea80`），当前 trace 不记录 `bqa` 参数，故第二发无法仅凭现有 trace 完全独立复算。

---

## 3. 子函数清单

| 函数 | RVA | 状态 | 公式/结论与缺口 |
|---|---|---|---|
| `c.vh()` | `0x49f850` | 【实】结构 / 【未】内层 | `if (c.mtc.HasValue) return c.mtc.Value;`（`[+0xD0]!=0`，值 `[+0xD4]`）；否则依次门控：第一次 `c.vi()` 为空 → 返回 `1`；`c.msa` 无效 → 返回 `1`；对象 `S=fn_0x4c00a0()`（`S=[[singleton]+0xB8]`，同一取法也出现在 `Player.gbh`）为空/无效 → 返回 `1`；然后第二次调 `c.vi()`，若为空则抛 NRE（`0x49fabe`，`0x365eb0`），否则 `return Player.gbh(player, c.msa)` @`0x562b10`。`mtc` 不在 wl_enter。`Player.gbh` 结构：`max(1, gbg(player,ability) + (book 有效 ? bfj(book,ability) : 1))`，`gbg @0x5629f0`、`PlayerAbilityBook.bfj @0x4d4400` 语义【未】；`0x4c00a0` 单例类型未命名。 |
| `LeveledFloat.bah(int)` | `0x4b83f0` | 【实】 | `Base + PerLevel * (float)max(0, level-1)`，全程 f32（`cvtdq2ps; mulss; addss`）；返回 float。`Base/PerLevel` 用 `ObscuredFloat.lih @0x45fae0` 解码。 |
| `c.vb()` | `0x49f270` | 【实】结构（C# 表达式【推】） | 返回 bool；可观察为：`c.msg` 必须为非空 Player；`parent=[c+0x18]` 必须非空（否则 NRE）；`c.msg` 与 `parent.msg` 按 UnityEngine.Object `==` 语义相等；`c.msa` 与 `parent.msa` 按同一 `==` 语义相等（null 与“无效对象”等价）。可写为 `c.msg is Player && c.msg == parent.msg && c.msa == parent.msa`（Unity 对象 `==` 内联，destroyed 对象与 null 等价）。用于 `vf`/`vn forced`/`ve`。 |
| `c.vf()` | `0x49f770` | 【实】 | 返回 f32：`if (c.vb() && !c.msp && parent!=null && !parent.msp) return parent.mta (@+0xC4); else return 1.0f;`。因 `vb` 先执行，`parent==null` 实际在 `vb` 内抛 NRE；wl 的 `IsDirect` 分支另在调用前检查 parent。 |
| `c.vi()` | `0x49fad0` | 【实】 | 将 `c.msg` 转为 `Player`：`c.msg is Player && c.msg.[+0x10]!=0` 时返回该 Player，否则 null。 |
| `c.vj()` | `0x49fb50` | 【实】 | 将 `c.msh` 转为 `Enemy`：有效（`[+0x10]!=0`）时返回，否则 null。 |
| `c.va(target, isDirect, damage)` | `0x49f160` | 【实】派发 / 【未】handler 语义 | `void`。取全局事件对象 `[global+0xB8]`：`+0x148` handler 必存在（否则 NRE），调用参数 `(caster=ctx.msg, target, ability=ctx.msa, isDirect, damage, extra)`；若 `isDirect`，再取 `+0x150` handler 派发一次（`ctx` 作为实参）。只派发，不改 wl 局部；handler 是外部代码。调用门见 §2.6-3。 |
| `c.ve(target)` | `0x49f620` | 【实】结构 / 【未】概率细节 | `void`。`if (!c.vb()) return;`；取 `c.vi()` 有效 Player；target 有效且 `target.[+0x128]==0`；target 为 Enemy（`0xd480`）；按 `enemy[+0x1CC]` int 与 `Random.value` 做概率判定（参数语义【未】）；命中时调用 `Enemy.cwf(enemy, c.vi(), c.msa)` @`0x7dea50`（处决），返回忽略。不写回 wl 数值。 |
| `c.vm(DamageType a)` | `0x49ff50` | 【实】 | 返回 double。`caster=c.msg`；`caster==null` → NRE。`s = caster.bpu(a)`（double）。若 `a==5 (Arcane)` 且 caster 是 Player 且 `c.msa` 有效：`g = Player.gby(caster, 22, c.msa)`（f32）；若 `g != 0`（NaN 也进入；`ucomiss` + `jp`）则 `s += (double)baf(28, caster.stat(28)) * (double)g`（`mulsd; addsd`）。返回 `s`。 |
| `Character.bpu(int a)` | `0x697fa0` | 【实】 | double。`bpu(a) = 1.0 + baf(idx(a), this.stat(idx(a))) + baf(65, this.stat(65))`。`idx` 表：`a=0→23`，`1→24`，`2→25`，`3→26`，`4→27`，`5→28`，其它（`a>5`/表外）→`23`。故 `bpu(target,0)=1+baf(23,stat23)+baf(65,stat65)`，与 §15.4 一致。`stat(i)` 为虚方法（Character/Player 覆写）。 |
| `bj.baf(int stat, double v)` | `0x4b8290` | 【实】 | `double`。`cap=bj.bad(stat)`；`bj.bad @0x4b81c0` 常量表：`stat∈{4,22,37}→0.85`；`13→0.8`；`{40,49,51,52,53,54,55}→0.9`；`60→1.0`；`64→0.9`；其余→`+inf`。返回：`v` 为 NaN → `v`；否则 `v < cap ? v : cap`，即 **`min(v, cap)`（NaN 透传）**。`baf` 是“属性 + 上限钳制”访问器。 |
| `Player.bov(long baseDamage, float scaling)` | `0x56bfd0` | 【实】体 / 【未】`fwk` 内层 | 返回 long。`fwk = Player.fwk()`（f32，`0x556bc0`）；`result = (long)Math.Truncate(fwk * (double(BaseDamage) + double(base) * (baf(3, stat3) + double(trunc_i64(baf(20, stat20))))))`（按 §15.1 展开：`fwk * (BaseDamage + base*(trunc(baf(20,WeaponDamage))+baf(3,Damage)))`），最终 `cvttsd2si` 截到 long。`baf(3,stat3)` 直接是 double；`baf(20,…)` 先转 int64 再转 double；`base` 是 f32 先升 double；`BaseDamage` 为 long 升 double。`Player.fwk` 表达式【实】但模式来源/内部依赖【未】（`0x556bc0`、`fhv 0x54ff30`）。FORWARD-DAMAGE §15.1 公式与此一致（编译顺序略异，数值一致）。 |
| `Character.bov(long, float)`（虚基类） | `0x696e00` | 【未】 | wl 对非 Player caster 会虚调到它；本次未反汇编；trace 也未挂钩（`bov_return` 仅来自 `Player.bov`）。若内核只遇到 Player caster，可先不实现；否则补。 |
| `Character.bpv(target, ability, damageType)` | `0x698080` | 【实】结构 / 【未】谓词 | double，初值 1.0，纯加和 `1+Σ`；8 类条件（§15.3）：HP 比例/VersusHealthy/VersusInjured、bpg→DamageVsSlowed、bpi|bpk→DamageVsImmobilized、controller 字节→Bleeding/Poisoned/Burned、bpf→DamageVsElite、bpq→DamageVsDistant、controller[+0x68]→Vulnerable。`baf` 封顶见上。`bpg/bpi/bpk/bpq` 与状态字节语义【未】；`bpf` 已闭合。Player caster 时被 `Player.bpv` 调作内层。 |
| `Player.bpv(target, ability, damageType)` | `0x566fe0` | 【未】核心 | 先调 base `Character.bpv`，再对 Player 的目标状态条件表 `pow @+0x390`、`prf @+0x578` 等循环（`gcv/gcg/gce/fvx`、`StatusEffectController.bmk`）；是否生效/加或乘/顺序未定。首发与荆棘第二发共用，是最大缺口；trace 的 `player_bpv_return` 是最终值。 |
| `Character.bpy(ability)` | `0x698610` | 【实】公式 / 【未】blh | double。`(1 + wd0*baf(33, BasicAttackDamage) + wd1*baf(34, StrongAttackDamage) + wd2*baf(61, SpecialAbilityDamage) + this.bpz(ability)) * StatusEffectController.blh(controller, ability)`。`wd_i = AbilityData.wd(i) @0x4a1020 = ability.Tags@+0x28 Contains(i)`（Tags 为 null→false）。Player 无覆写，所有 caster 均走此实现（trace 中 Player caster 亦有 `bpy_return`）。`controller` 空则抛异常。`blh @0x4e9190`（攻方 controller 状态乘区）【未】。 |
| `Player.bpz(ability)`（虚覆写） | `0x568240` | 【实】体 / 【未】表的语义 | 返回 float。`D=ModifiedStat.Damage(2)`，`T=ability.Tags`，缺键 get=0：`s=0f; for(tag,v) in ppi: if T.Contains(tag) s+=v; s+=pqa.get(ability); d=ability.InheritsBuffsFrom(+0x30); if d!=null && d.[+0x10]!=0: s+=pqa.get(d)+pql.get((D,d)); r=0f; cap=baf(14,stat14); cap64=trunc_i64(cap); if cap64>0 { raw=f32(player[+0x120] long)/f32(cap64); r = raw<0?0f : raw>1?1f : raw; s+=r*pog(+0x330) }; s+=pql.get((D,ability)); for((st,tag),v) in pqm: if st==D && T.Contains(tag) s+=v; return s`。全 f32。`pqa/pql/pqm/ppi/pog` 的填充来源【未】；`baf(14,…)` 上限、`player[+0x120]` 语义未命名。`Character.bpz @0x4c0030` 恒返回 0 且未被钩子记录。 |
| `Player.gcr(Player, c, Character)` | `0x566a40` | 【未】 | 仅确认初值 1.0、枚举 `Player.por @+0x370` 的 `(AbilityData, float HalfAngle, float Bonus)` 并做角度/条件判定；非通用增伤（§15.3）。trace `gcr_return` 给最终值。 |
| `c.vn(...)` | `0x4a0120` | 【实】结构（见 §7）；wl 只依赖返回值与 crit | `forced` 仅在 `CanCrit!=0` 时计算（0x4a0179 → 0x4a01d2）；`CanCrit=false` 恒不暴。`forced` 路径：`IsDirect && c.vb() && !c.msp && parent!=null && !parent.msp` → `forced=parent.msz @+0xC0`。普通暴击判定 `target.bpr(caster,target,c.msa) > Random.value`；`bpr @0x697dc0 = baf(4, caster.stat4 + bli(controller,caster) + caster.bps(target,c.msa))`，`bli`、`Player.bps @0x5657c0`【未】。暴击乘区（`vq @0x4a0510` + `Player.gcd @0x564d80`）：`vq` 结果 f32 `m`（基准为 `baf(5,caster.stat5)` 或无效回退 1.5f；`c.msa` 同对象时加 `c.msu`；Player 时加 `Player.gdq(player,ability)`【未】）；`gcd(player,target)` 的 float 再加到 `m`（仅 c.msg 为 Player 时调用）；`critMul = (1 - max(0,f32(baf(60,target.stat60)))) * m * (forced>0 ? forced : 1)` 全 f32；`base *= 1.0 + (double)critMul`。暴击后 `c.vi()` 有效 Player 时 `base *= 1.0 + (double)Player.gby(player,23,c.msa)`。公共段：`if (IsDirect && c.vb())` 且 `(target.bpf() || (target is Enemy && byte[target+0x1D0]!=0))` → `base *= (double)parent.msw`。返回 double；`critOut` 写 crit。`gcd` 结构已闭合、条件谓词（`TargetStateCondition` 0..6 映射 `Vulnerable/Stunned/Slowed/Elite/Immobilized/SpecificStatus/Distant`，依赖 `bpi/bpg/bpf/bpk/bpq`、`gcg`、`bmk`）【未】；`Player.gdq @0x56bad0`【未】。 |
| `Player.gby(Player, int stat, AbilityData)` | `0x5645a0` | 【实】体 / 【未】表 | float。ability 空/无效→0f；否则 `pql.get((stat,ability)) + Σ_{pqm 中 st==stat 且 Tags 含 tag} v`（f32）。表写入者【未】。用于 `vm(Arcane)` 的 stat22、`vn` 暴击后的 stat23。 |
| `Player.fxd(Player)` | `0x557260` | 【实·§15.4】 | `long = trunc_i64(baf(39, target.stat39))`（Thorns）。本次未逐指令复核；trace 未挂钩。 |
| `Character.bpr/Character.bli/Player.bps` | `0x697dc0` / 未列 / `0x5657c0` | 【未】 | 仅 `bpr` 结构由 §15.2 给出；`bli`、`bps` 未闭合。用于首发 `vn` 与荆棘 `crit2`。 |
| `Character.boq()` | `0x696cf0` | 【实·§15.4】 | 荆棘暴击乘区：`baf(5, target.stat5)`（f32）；第二发 `1 + boq`。 |
| `Random.Range(float,float)` | `0x2a1a180` | 外围 | 首发 `0.9f..1.1f`，返回 f32；具体抽样未 trace。 |
| `Random.value` | `0x2a1a250` | 外围 | `vn`、`c.ve`、荆棘 `crit2` 的抽样；未 trace。 |
| `Math.Round(double)` | `0xebe0` | 【实】 | 最近偶数；见 §2.5、§4。 |
| `bqa` 转发器 / 三个实现 | `0xea80` / `0x698760`、`0x56c0a0`、`0x7de8d0` | 入口契约已给；细节归 bqa | 仅定义传参顺序与返回 `success` 语义；不在此展开内部减伤/护盾/死亡处理。 |
| 事件/副作用：`AbilityEffect.wp`、`Character.bqf`、`Player.gdu`、`Player.ged`、`Enemy.cwf` | `0x4a2940`、`0x699130`、`0x56d060`、`0x56cf60`、`0x7dea50` | 只影响状态/VFX；不改本发数值 | 调用门见 §2.6；内部未闭合，不参与首发/荆棘闭式。 |

---

## 4. 精度与语义注意

### 4.1 f32 / f64 转换点

| 步骤 | 精度 | 证据/说明 |
|---|---|---|
| `bah(level)` | f32 | `cvtdq2ps; mulss; addss` |
| `mst + bah` | **f32** | `addss` 0x4a59b5；传给 `bov` 的 `xmm2` 是 f32 |
| `Player.bov` 内部 | f64 中间，f32 `fwk`/`base` 升 double；最终 f64→int64 截断 | `cvttsd2si`；`baf(20)` 额外先截 int64 |
| `baseLong` | int64 = `cvttsd2si(double(r) * vm_result)` | 向零截断（负数向 0）；溢出/NaN 按 x86 得 `0x8000…`（实现可用显式保护，但非正常路径） |
| `vn` 输入 | f64 `(double)baseLong` | `cvtsi2sd`；`|baseLong|>2^53` 时该转换本身会舍入 |
| `Random.Range` → double | f32 结果 bit 级升 f64 | `cvtss2sd` |
| `msv*vf` | **f32 乘积**，再升 f64 | `mulss xmm0,xmm7; cvtss2sd; mulsd` 0x4a5e3f-0x4a5e47 |
| `msq` 普通分支 | f32 bit 级升 f64 后乘 | `movss; cvtps2pd; mulsd` |
| `bpv/bpy/gcr` 返回值 | 均为 f64 参与 double 链 | 内部可为 f32 计算后返 double |
| source 分支 | **f64 连乘**，float 升 f64 | `(double)msr * (double)sf` 先乘，再 `* (double)msq` |
| `Math.Round` | f64 → f64 | 入参已是 double；返回整值 double |
| `bqa` 的 damage | f64 → int64 `cvttsd2si`（向零） | Round 后已是整数 |
| `bpu`、`baf` | f64（`baf` 返回 double） | `bpu` 三项 `addsd`；`boq` 返回 f32，再 `cvtss2sd` 参与双精度 `1+boq` |

**易错点**：`mst+bah` 是 f32；`msv*vf` 是 f32 乘积；source 分支是 f64 连乘；`vq` 乘区全部 f32（`1 - max(...)`、`m`、`forced` 乘积），再升 double 加 1；`gcd`/`gby`/`boq` 的结果是 f32，转 double 前/后位置见各公式。复算每一步必须按代码的转换点，不要统一升 double 或统一 f32。

### 4.2 舍入与截断

- **`Math.Round(double)`**：银行家舍入（nearest even）；`2.5→2`、`3.5→4`、`-2.5→-2`。实现为“先取整值 double，再 `(long)`/`cvttsd2si`”，不是“先转 long 再处理小数”。
- `cvttsd2si` 是 x86 **向零截断**；只在 `Math.Round` 之后使用（两处：bqa damage、荆棘 damage，以及 `va` 的 damage 实参）。
- `Player.bov` 末步也是 `cvttsd2si`（向零）；`baf`/`bad` 为 double；`bh` 的 `level-1` 在 int 域先 `max(0, …)` 再 `cvtdq2ps`。
- C# 的 `(long)double`、`(int)double` 在 IL2CPP 生成的就是 `cvttsd2si`；超出范围不保证等于饱和值。
- `vq` 无效 caster 回退 `1.5f`；`vq` / `gcd` 的 f32 相加可能产生非结合误差，按指令顺序（先 `vq`，再加 `gcd`，再做乘区）。

### 4.3 短路 / 门控条件清单

| 门控 | 语义 |
|---|---|
| `ctx == null` | 开头直接抛 NRE（0x4a58cf），不进入任何计算 |
| `caster 非空 && [caster+0x10]!=0` | 决定是否做 `bov/vm`；否则 `baseLong=E.BaseDamage`，且后续 `bpv` 等会被跳过 |
| `ctx.msi == null` | 抛 NRE（0x4a5a0b） |
| 目标三连 skip | null / `[+0x10]==0` / `[+0x128]!=0` |
| `SourceHitFraction <= 0` vs `>0` | `comiss` + `ja`：`<=0`（含 NaN）走常规；`>0` 走 source 分支。source 分支无 `vn`、无 Range、无 bpv/bpy/gcr/msv*vf，crit 恒 false |
| `c.msa.valid` | `bpy` 唯一门；`bpv` 需 `casterValid && c.msa.valid`；`vm` 的 Arcane 分支需 Player caster 且 c.msa 有效；死亡回调需 c.msa 有效 |
| `IsDirect` | ① 常规分支追加 `parent.msv * vf`（parent 为 null → NRE）② `gcr` ③ `msj` 条件之一 ④ `va` 的第二事件实参 ⑤ 荆棘入口条件之一 ⑥ `ged→ve` 入口条件之一 |
| `crit && success && casterValid` | `c.va` 调用门（不要求 IsDirect） |
| `success && IsDirect && target is Player && c.vj() valid && [enemy+0x128]==0` | 荆棘入口；`fxd<=0` 再跳过；`[target+0x5AC]` 决定是否抽 `crit2` |
| `success && IsDirect && c.vi() valid && target is Enemy` | `ged → ve` 入口；`ve` 内再做 `vb`/`vi`/target/enemy/概率判定 |
| `MoveStutter > 0` | 仅 bqf；不是伤害门 |
| `[target+0x128]` 在 bqa 后变为非零 | 死亡/移除回调的门（入口必须为 0）；否则该分支不可达 |
| `vn` 的 `forced` | 仅 `CanCrit=1` 且 `IsDirect && vb && !msp && parent 非空 && !parent.msp` → `forced=parent.msz`；否则 forced=0。“forced>0 即使 CanCrit=false 也必暴”在反汇编中不成立（见 §7） |
| `vn` 的暴击后 `gby` | 需 `c.vi()` 有效 Player；`vi` 的 null 与对象有效性均检查 |
| `vn` 的 `parent.msw` | 需 `IsDirect && vb()` 且（`target.bpf()` 或 target 为 Enemy 且 byte `[+0x1D0]!=0`） |
| `vq` 的 `msu` 加项 | 需 `a`（入参 ability）与 `c.msa` 为**同一有效对象** |
| `gcd` 调用 | 仅 `c.msg is Player`；`gcd==0` 的非 Player 不调用（不是用 0 值代替） |
| `bqf/VFX/gdu` | 不依赖 success/IsDirect；对每个通过 skip 的目标都会执行 |
| `msj.AddIfNotPresent` | 只在 `success && IsDirect` 成功直击时调用；无“已存在跳过”逻辑 |
| RNG 消费次序 | 先 `vn` 内可能的暴击抽样（`Random.value`），再 `Random.Range`，再 `bpv/bpy/gcr` 内可能的抽样；之后才是荆棘的 `crit2` 抽样。复现随机序列须按此顺序；归档对拍若固定随机种子需注意 |

---

## 5. 复算输入与未决缺口

### 5.1 可直接消费（仅凭 `wl_enter` + 已记录子函数返回值）

1. **source 分支全部**：`ctx.msr`、`source_hit_fraction`、`ctx.msq` 均在 `wl_enter`；按 `((double)msr * (double)sf) * (double)msq`，再 `Math.Round`（banker's），`crit=false`，直接得到该目标应传入 `bqa` 的 `damage`/`crit`（bqa 自身结果不可见）。若 `source_hit_fraction>0`，该目标不应出现 `vn_return`/`gcr_return`。
2. **base 验证**：`bov_return.base_damage == wl_enter.base_damage`；`bov_return.scaling` 应等于 `f32(wl_enter.mst + bah(decoded attack_scaling, level))`（level 需 `vh`，非 trace 字段）；`bov_return.result` 是 `r`；`vm_return.result` 是 `m`；`baseLong = cvttsd2si(double(r)*m)`；然后应等于 `vn_return.input`。若本 wl 无 `bov_return/vm_return`，则走 caster 无效回退：`baseLong = wl_enter.base_damage`。
3. **常规分支逐因子**：`bpv` 值取 `player_bpv_return`（若存在）否则 `character_bpv_return`；`bpy` 值取 wl 自己那对 `player_bpz_return`→`bpy_return` 的 `bpy_return`（位于 bpv 事件后、gcr 前；非 Player caster 仅 `bpy_return`）；`gcr` 值取 `gcr_return`（仅 IsDirect && Player caster）；`ctx.msq` 取 `wl_enter.msq`；`vn` 结果/crit 取 `vn_return.result`/`.crit`。`msv*vf` 需 `parent.msv` 与 `vf`，二者都未记录，不能仅从 `wl_enter` 得到（除非运行时确认 parent 字段与 ctx 一致）。
4. **随机数之外的乘法**：给定 `Random.Range` 抽样值后，`vn_result*rnd*bpv*bpy*gcr*msq*prod` 的 double 链可完全复算（顺序见 §2.4）。
5. **结构检查**：事件存在性/嵌套关系（先 `character_bpv_return` 后 `player_bpv_return`；`player_bpz_return` 后 `bpy_return`；`gcr_return` 仅直接命中）；`gcr` 缺失可判 `IsDirect=0` 或 caster 非 Player；`vn_return.can_crit/is_direct` 应与 `wl_enter` 一致；`vn_return.effect_ptr == wl_enter.ctx_ptr`；`vm_return.ctx_ptr == wl_enter.ctx_ptr` 等。
6. **crit 输出**：`vn_return.crit` 即 `bqa` 的 `crit`、也是 `va` 门控的 crit、`msj` 无关；`source` 分支无 `vn_return`，crit 为 false。

### 5.2 未决缺口（复算必须依赖运行时状态/未闭合子函数）

| 缺口（短标题） | 影响 |
|---|---|
| `Random.Range(0.9f,1.1f)` 抽样值未记录 | 常规分支的最终 `dmg` 不能仅由 trace 重建；只能通过 bqa 结果反推或加探针 |
| `parent` 字段未记录（`msp/msv/msw/msz/mta`） | `vl` 的 `IsDirect` 乘区 `parent.msv*vf` 与 `vn` 的 forced/msw 无法直接由 `wl_enter` 的 ctx 字段替换；需确认 `chain0` 与 `ctx` 关系或新 trace |
| `c.mtc` 未记录、`Player.gbh` / `gbg` / `bfj` 未闭合、`0x4c00a0` 单例未命名 | `c.vh()`（等级）及 `AttackScaling.bah` 的输入 level 不能仅凭 `wl_enter` 得到；`bov_return.scaling` 可作旁证但不能独立预测 |
| `Character.bov` 基类未闭合、仅 Player.bov 有 trace | 非 Player caster 的 `bov` 值无从取得 |
| `Player.bpv` 覆写未闭合（`pow/prf` 状态表） | 首发与荆棘的 `bpv` 因子；trace 值可做黑盒校验，但无法预测/解释 |
| `Character.bpv` 谓词未闭合（`bpg/bpi/bpk/bpq`、controller 字节、`blh`） | 非 Player caster 的 `bpv/bpy` 预测；`bpy` 中 `blh`、`bpz` 表的填充来源 |
| `Player.gcr` 未闭合（`por` 角度/条件） | 直击 `gcr` 因子无法预测 |
| `Player.fwk` / `Character.bov` / `c.vm` 的 `gby` 表项来源、`baf(28)` stat 语义 | `bov`、`vm` 预测；trace 值可校验 |
| `vq` 的 `Player.gdq`、`vq` 内 `msu` 之外的暴击来源、`gcd` 条件谓词（`bpi/bpg/bpk/bpq/gcg/bmk`）、`bpr` 的 `bli/bps` | 首发暴击乘区与命中判定不能独立复算；依赖 `vn_return` |
| 荆棘：`Player.fxd`（仅 §15.4）、`target.[+0x5AC]`、`target.boq`、`target.bpu`、第二发 `Player.bpv`、`crit2` 的 `Random.value`、第二次 `bqa` 返回值 | 第二发的触发/数值/暴击/受击结果均无完整 trace（无 fxd/bpu/bqa2 事件）；仅能由额外 `bpv` 事件间接观察，且依赖未闭合的 `Player.bpv` |
| `bqa` 参数/返回、`msj` 内容、`va/ve/ged/gdu/bqf` 效果 | wl 的 `success`、后续 `va/ged/ve` 是否实际触发、`msj` 是否加入，均不能由 trace 直接确认；需运行时/新探针 |
| `ctx.msi` 与目标字段快照 | 多目标或迭代期间状态变化时，trace 的目标列表非快照；无法仅由 `wl_enter` 复原目标集合与 skip 决策 |
| `bov_return` 仅覆盖 Player | 归档若出现非 Player caster，`bov` 无事件，`baseLong` 只能由其它证据推 |
| `c.vh` 的 `vi/msa/0x4c00a0` 多重门控、`Player.gbh` 的 `PlayerAbilityBook` 状态 | 等级预测（尤其非战斗/无 book 场景） |
| 嵌套 wl 的 `wl_seq` 归属 | `NativeOperandTrace` 的 `_currentWlSeq` 是线程静态单槽、非栈：若 wl 嵌套，内层返回后外层后续事件 `wl_seq=0`；归档若不存在嵌套则无影响，复合效果若未来嵌套需修正 |
| `c.va`/`c.ve` 全局 handler 类型/契约 | 只能按“事件派发/概率处决”建模；`va` handler 表为空会抛 NRE |

---

## 6. 给实现者的验收检查点

建议按一条 wl_seq 的事件组做断言（与内核调用序一致）：

1. **入口快照**：对每个 `wl_enter` 读出的字段与运行前对象一致；`damage_type ∈ 0..5`；`is_direct/can_crit/suppress_vfx ∈ {0,1}`；`targets_ptr` 非空；`source_hit_fraction` 与 `dmg` 分支选择一致（`>0` 时该 wl_seq 不应出现首发 `vn_return`）。
2. **`bov`**：若有 `bov_return`：`caster_ptr == wl_enter.caster_ptr`、`base_damage == wl_enter.base_damage`、`scaling` 等于内核算出的 `f32(mst+bah(level))`；`result` 等于内核 `Player.bov`。无 `bov_return` 时（Player caster 的 wl）应落在 caster 无效回退，`baseLong == base_damage`。
3. **`vm`**：`vm_return.ctx_ptr == ctx_ptr`、`damage_type == wl_enter.damage_type`；内核 `c.vm` 结果与 `result` 一致（若 `c.msg` 空则不应有该事件）。
4. **`baseLong` → `vn.input`**：`cvttsd2si(double(bov.result)*vm.result) == vn_return.input`；若 caster 无效：`vn_return.input == double(base_damage)`。`vn_return.can_crit == wl_enter.can_crit`、`.is_direct == wl_enter.is_direct`、`.effect_ptr == ctx_ptr`；`vn_return.crit` 与内核 `vn` 的 critOut 一致。
5. **`vn_return.result`**：内核 `c.vn` 在其输入、上下文相同的输出与 trace 命中；暴击时校验 `vn_return.crit==1` 才进入 `vq/gcd/gby` 分支。
6. **`bpv`**：Player caster：同一 wl_seq 必有 `character_bpv_return` 后随 `player_bpv_return`；内核 `Player.bpv` 应等于后者，`Character.bpv` 应等于前者；wl 乘区只用后者。非 Player caster：只出现 `character_bpv_return`，wl 用它。
7. **`bpy`**：Player caster 下 wl 自己的 `bpy` 调用产生紧邻的一对 `player_bpz_return`→`bpy_return`（位于 bpv 事件后、gcr 前）；内核 `Player.bpz` 应等于前者、`Character.bpy` 应等于后者。**不要把 gcr 之后成对的 `player_bpz/bpy` 当成 wl 的 `bpy` 乘区**（那是外部的额外出伤，见 §8）。非 Player caster 只有 `bpy_return`，核对数值即可。
8. **`gcr`**：仅 `is_direct==1 && caster is Player` 的常规分支出现；`gcr_return.ctx_ptr == ctx_ptr`、`target_ptr` 为当前目标；内核 `Player.gcr` 结果等于 `result`。source 分支、非 Player caster、IsDirect=0 不应出现。
9. **`msq` 与 `msv*vf`**：`msq` 乘区用 `wl_enter.msq`；`msv*vf` 仅在 IsDirect 且非 source；若运行时可确认 `parent.msv == ctx.msv` 才能用 `wl_enter.msv`，否则需读取 `chain0_ptr+0xA8` 的真实对象（或加 trace 字段）；乘积必须 f32 后再升 double。
10. **舍入与 bqa**：`damage = (long)Math.Round(dmg)`，`Math.Round` 用 ToEven；对 `2.5/3.5/-2.5` 各设一条单测；source 分支单独测 `msr=5, sf=f32(0.3), msq=f32(5/3) → 3`。bqa 参数顺序与 §2.5 一致；`crit` 与 `vn_return.crit` 一致；Player 目标时 `level` 应等于 `caster+0x20` 解码值；无效 caster 时 `level=1`。
11. **bqa 后置动作（若内核加了回调）**：`msj` 仅 `success&&IsDirect`；`va` 仅 `crit&&success&&caster valid`（不入 `IsDirect` 条件，参数带 IsDirect 与同一 long）；`ged/ve` 仅 `success&&IsDirect&&vi valid&&target Enemy`；`bqf` 仅 `MoveStutter>0` 且不依赖 success；`gdu` 不依赖 success。若 `bqa` 不返回 success（实现把 bqa 当黑盒），这些应作为 no-op/事件钩子并注明依赖 runtime。
12. **第二发（荆棘）**：建议在 trace 中加 `fxd/bpu/bqa2` 或运行时钩子后再做数值对拍；当前可核：
   - 仅当 `success && IsDirect && target is Player && c.vj valid && enemy[+0x128]==0` 才应有第二发；`fxd>0` 才继续；
   - `enemy.bqa` 的 `damage` 舍入用 banker's；`crit` 需 `[target+0x5AC]!=0` 且 `bpr(target,enemy,null)>Random.value`；
   - 第二发 `Player.bpv(enemy,null,Physical)` 会产生额外 `character_bpv_return`/`player_bpv_return`；其 `ability_ptr` 为 **0**、`damage_type==0`，可与首发 `bpv` 的 `ability_ptr=wl_enter.ability_ptr`、`damage_type=wl_enter.damage_type` 区分（若归档该字段为 null 指针字符串）。第二次 `bqa` 无 trace，暂以行为/受击结果验证；
   - 第二发 `level` 是 `target(Player)` 的 `+0x20` 值，`isDirect=0, caster=0, ability=0, suppress=0`。
13. **RNG**：若内核可固定种子，按记录顺序复现抽样：`vn` 内暴击抽样 → `Range` → `bpv/bpy/gcr` 内部 → 荆棘 `crit2`。核对 `Random.Range` 的上下界使用 `float` 常量 0.9f/1.1f。

---

## 7. 与 FORWARD-DAMAGE §15/§3 的差异、校正与存疑

已由反汇编确认、本文采用（其中 vn/forced、Enemy 判定、gcd 三项已在实现里程碑另行采纳）：

1. **§15.2/§3.3「forced>0 即使 CanCrit=false 也必暴」错误**：`0x4a0179` 先判 `CanCrit`，为 0 直接跳到非暴击路径（`forced=0`）。正确：`CanCrit=false` 恒不暴；只有 `CanCrit=1` 时才计算 `forced`。本文 §3、§4 按反汇编。
2. **§15.2「msw 门控 target 是 Player 且 +0x1D0」错误**：反汇编是 `target.bpf() || (target is Enemy && byte[target+0x1D0]!=0)`；类型是 **Enemy**。以反汇编为准。
3. **§15.2 vn 暴击乘区漏项**：实际在 `c.vq` 之后还会对 Player caster 调 `Player.gcd(c.msg, target)`，其 float 结果加到 `vq` 结果上（`addss`），再统一乘 `(1-red)` 与 forced；不是独立乘区。`gdq` 在 `c.vq` 内（`Player.gdq`），本文已列。
4. **`mst + AttackScaling.bah(level)` 是 f32 `addss`**，§15.1 公式写作 double 相加；以指令为准。
5. **`parent.msv * c.vf()` 是先 f32 `mulss` 的乘积再升 double**，§15.1 公式写作两个 double 乘；以指令为准。
6. **`SourceHitFraction>0` 是 double 连乘**（`msr`、`sf`、`msq` 逐次升 double 并按 `(msr*sf)*msq`）；早期按 float 的推理已被反汇编纠正；判别单测见 §2.3/§6。
7. **§15.2 `c.va` “命中后回调、不改数值”成立，但未说明其调用门**：实际要求 `crit && success && caster valid`，不要求 IsDirect；`c.ve` 也不是纯空操作，而是可能调用 `Enemy.cwf` 触发处决（`0x49f762→0x7dea50`），只是不写回 wl 数值。`ged/gdu` 的调用门也不同（`ged` 需 success+IsDirect+target Enemy；`gdu` 不要求 success）。
8. **§15.4 第二发**：进入 `c.vj()` 后还必须 `enemy.[+0x10]!=0`（有效对象）且 `[enemy+0x128]==0`；文档已写后者，前者需补。另第二发只在 `fxd > 0` 时执行。
9. **§15.4 的 bqa/BP 细节**：第二发 `Player.bpv` 的 `ability=null`、`DamageType=Physical`；`level` 取 target(Player) 等级；`caster=null`、`isDirect=false`、`suppress=false`；第二次 `bqa` 的返回值被忽略；不写 `msj`。这些在本文 §2.7 固定。
10. **bqa 之后新增的死亡/移除回调**（`target+0x128` 在 bqa 后非 0 → Enemy/msa/vi 门控 → 事件派发）不在 §15 描述中；见 §2.6-2。
11. **老 §3.3/§15.2 的 `vq` 公式未包含的 f32 细节**：`vq` 结果、`gcd` 相加、`(1-max(0,red))` 乘法、`forced` 乘法全在 f32，再 `1.0 + double(critMul)`；`gby` 在暴击后按 `1.0 + double(gby)` 追加。复现需按 f32 顺序。
12. **`c.vh` 的等级来源**：§15.1 只写 `level=c.vh()`；反汇编显示它优先取 `c.mtc`（Nullable<int> 覆写），其次受 `c.msa`/`c.vi()`/单例门控并调用 `Player.gbh`，否则 1。`wl_enter` 未记录 `mtc`。

存疑/未确认（列出供后续里程碑）：

- `c.vb` 的精确 C# 语句只能推为 `c.msg is Player && c.msg == parent.msg && c.msa == parent.msa`（UnityEngine.Object `==` 内联）；结构已由指令闭合，但运算符重载语义未在 dump 中逐行核对。其 `parent==null` 会 NRE。
- `target[+0x128]` 的语义（推断为“已死亡/已移出”标记）及 bqa 是否会置位；决定死亡回调是否可达。入口先跳过 `!=0`、bqa 后又要求 `!=0`，需 bqa 负责人/runtime 确认。
- `[global+0xB8]+0x148/+0x150/+0x168` 的 handler 类型与事件名；`c.va` 的 `extra` 实参；`c.ve` 概率公式与 `enemy[+0x1CC]` 语义。
- `0x4c00a0` 返回的全局对象类型、`Player.gbh` 的 `gbg`/`PlayerAbilityBook.bfj` 语义、`Character.bov` 基类实现。
- Player.bpv 覆写与 Player.gcr 是首发/荆棘共用的最大未闭合项；本规格只能把它们的 trace 返回值作为 oracle。
- 归档中“暴击额外效果”包含额外 `bov(base_damage=0, scaling=0.3)` 与 1–2 对 `player_bpz_return`/`bpy_return`，且只与 `vn_return.crit==1` 同时出现；本次 wl 反汇编中没有相应代码段，故归为 bqa/状态层或其同步回调（§8），不是 wl 首发/荆棘闭式的一部分；具体触发者需 bqa/状态落区实现确认。
- `wl_enter` 记录的 `msv/msw/msz/mta` 是当前 ctx 的字段，而 wl/vn/vf 使用的是 `parent`（`chain0`）的同名字段；归档未见两者不同的反例，但实现不能假设相等，需以真实 `parent` 为准（或在 trace 中补 `chain0` 字段）。

---

## 8. 已确认边界：暴击额外效果不属于 wl 首发/荆棘闭式

- **归档观测**（T005441804Z，同一二进制 SHA）：`vn_return.crit==1` 的 1399 条 wl 窗口全部在首发 `gcr_return` 之后出现额外 `bov_return(base_damage=0, scaling=0.3)` 以及成对（1–2 对）的 `player_bpz_return`/`bpy_return`；`vn_return.crit==0` 的 1106 条全部没有这些额外事件。额外事件与 `is_direct` 无关（IsDirect=0 的 crit 窗口同样有），且 `bov` 的 `base_damage` 恒为 0、`scaling` 恒 0.3。
- **代码反证**：`wl.asm` 全函数只有 **一处** `bov` 调用（`0x4a59d9`，首发基数）；荆棘路径没有 `bov`，也没有第二次 `bpz/bpy` 循环。第二发荆棘的 `bpv` 直接走 `0xeb10`、`ability=null`、`Physical`，并且首发的 `bpy` 在 `gcr` **之前**、每目标只有一次。因此这些额外事件发生在 wl 返回之后的 bqa/受击/状态层或其同步回调。
- **结论**：wl 规格只闭合“首发一击 + 可选的玩家荆棘第二发”；暴击额外效果（`0.3` 系数的二次 `bov` 与额外 `bpz/bpy` 对）交由 bqa/状态层实现，不并入 wl 的伤害乘法链；对拍时若按 wl_seq 归组事件，须把 `gcr` 之后的这组事件视为外部，不能计入本发 `dmg`。

---

## 9. 证据索引

- `FORWARD-DAMAGE.md` §2/§3/§15（§15.1 首发、§15.2 vn、§15.3/15.3.1 bpv/bpy、§15.4 荆棘、§15.5 抓点）。
- `dump.cs`：`DamageEffect` 375390–375416；`c` 374885–374918；`LeveledFloat` 376667–376682；`ObscuredFloat` 669353–669378；`bqa` 签名 379343（Character 基类）。
- 反汇编（`.audit/spec-wl/`）：`wl.asm`（0x4a57b0 全函数）、`vn.asm`、`va.asm`、`ve.asm`、`vb.asm`、`vf.asm`、`vh.asm`、`vi.asm`、`vj.asm`、`vm.asm`、`bpu.asm`、`0x4b8290.asm`（baf）、`0x4b81c0.asm`（bj.bad）、`0x4b83f0.asm`（bah）、`0xea80.asm`/`0xeb10.asm`（bqa/bpv 转发器）、`round.asm`、`Player__bov.asm`、`Player__fwk.asm`、`Player__gbh.asm`、`Player__gcd.asm`。
- trace 结构：`C:\Code\DeskrawlProbe\src\DeskrawlProbe\Core\NativeOperandRecord.cs`；钩子：`C:\Code\DeskrawlProbe\src\DeskrawlProbe\Core\NativeOperandTrace.cs`（`HookWl`、观察事件清单）；归档：`C:\Program Files\Steam\steamapps\common\Deskrawl\BepInEx\config\DeskrawlProbe\20261230T005441804Z_Sorcerer-70\native-operands.jsonl`（另有 `20261230T005322881Z_Sorcerer-70` 对照）。
