# 只读观测的原生挂钩可行性

本文记录对当前安装的 BepInEx 核心、IL2CPP interop 与游戏程序入口的静态核对，目的是让“每次伤害的原操作数轨迹”有可落地的观测手段。**这里没有在游戏中安装或触发新 detour，也没有修改运行时代码**；ABI 与失败行为必须在人工验收中逐项确认。

## 1. 现有钩子覆盖什么

- `Enemy.bqa` 的现有钩子通过 `Il2CppHooks.HookVirtual` 改写派生类虚表槽。它适合虚调用，能看见进入 `Character.bqa` 的最终入参与前后 HP；看不到 `Character.bqa` 内部每次状态行为改了多少，也看不到直接调用函数内部的中间值。
- 直接 `call`（`DamageEffect.wl`、状态行为的具体实现、`Enemy.cwf` 的调用点等）不会查询虚表，也不依赖 `MethodInfo.methodPointer` 槽。只用 `HookVirtual` 或现有 `HookMethodInfo` 无法拦截这些入口；改调用方机器码不可取。
- 因而后续应保留已部署的虚表钩子作为边界锚点，另设独立的直接入口观测通道，并避免同一函数同时被两种方式截获。

## 2. 当前环境可用工具（静态核对）

| 组件 | 核对结果 |
|---|---|
| BepInEx | `BepInEx.Core.dll`、`BepInEx.Unity.IL2CPP.dll` 6.0.0；已有项目引用。 |
| Dobby | `BepInEx\core\dobby.dll` 存在；BepInEx 配置 `DetourProviderType=Default`，环境无 `funchook.dll`，该核心的默认原生 detour 后端是 Dobby。 |
| `INativeDetour` | `BepInEx.Unity.IL2CPP.Hook` 的公开接口；核心自身用它包装 `il2cpp_runtime_invoke`，说明该栈中已用到这套 API。 |
| IL2CPP 元数据 | `Il2CppInterop.Runtime` 1.5.3 提供 `IL2CPP.*` 的只读查询/GC/线程包装；`GameAssembly.dll` 导出表中**没有**任意方法取指针或 detour 的 IL2CPP API。 |
| 其他 detour 库 | `MonoMod.RuntimeDetour`、`0Harmony`、`Il2CppInterop.HarmonySupport` 文件存在，但在本栈未被用作首选的原生只读观测后端，不把它们的存在当作运行时保证。 |

## 3. 目标入口与安装顺序

从生成的 interop 方法取 `Il2CppMethodInfo*`，通过 `UnityVersionHandler.Wrap((Il2CppMethodInfo*)mi).MethodPointer` 获取真实函数入口，而不是写死结构体偏移。该版本组合（引擎 6000.3.6f1、metadata v39、interop 1.5.3）是静态假设，若返回空/抛异常/入口不在可执行模块，应停用该观测。

```csharp
// 形状示意，非已编译/已运行代码。
var detour = INativeDetour.Create<HookDelegate>(target, hook);
var original = detour.GenerateTrampoline<HookDelegate>(); // 此处才执行 Dobby Prepare
if (original == null || detour.TrampolinePtr == IntPtr.Zero) { /* 停用，不重试 */ }
detour.Apply(); // Dobby Commit；公开 API 不返回 Dobby 错误码
// detour、传给 Create 的 hook 委托、original 委托均长期静态保活；不运行期卸载。
```

`IsApplied == true` 不能证明 Commit 成功：BepInEx 封装丢弃 Dobby 的准备/提交返回码。只有 `GenerateTrampoline` 未抛异常、`TrampolinePtr` 非零且 original 委托非空才可进入下一步；正式启用时若需要真实错误码，可另评估直接调用已确认导出的 `DobbyPrepare/DobbyCommit`，但本仓未采用。安装失败只写日志并沿用旧读数，不让探针或游戏失败。

## 4. 原生委托 ABI 风险

- 使用 `[UnmanagedFunctionPointer(CallingConvention.Cdecl)]`；x64 上即实际调用约定。实例方法首参 `IntPtr self`，静态方法无 self；两者末尾都固定补一个 `IntPtr methodInfo`。
- `bool` 用 `byte` 避免封送宽度歧义；枚举按底层整数；引用参数用 `IntPtr`；`ref/out` 用显式指针；`float/double` 保持原宽度，不能偷换成整数；按值/返回 struct 必须 blittable 且 x64 ABI 未在本游戏实测，优先从原始类型签名的方法开始验证。
- 虚方法可能同时有直接入口与虚派发入口；新通道首轮只考虑非虚的直接方法，虚方法继续走既有虚表路径。开放泛型、接口、引用返回、构造器等跳过。
- 钩体内先观测再**恰好调用一次 original**，原样返回其结果与 `*ref` 变化；不得改写游戏状态。所有观测异常在边界内吞掉并限速记录，不能把 managed 异常越过原生帧。用 `[ThreadStatic]` 深度标记防重入；缓冲/队列需要线程安全；快速路径不写文件、不刷日志。
- 默认不调用 `il2cpp_gc_disable`：Boehm 非移动 GC，参数由原生调用方保活，全局关闭 GC 有副作用。在游戏原生线程的钩内不额外 `il2cpp_thread_attach`。

## 5. 对下一阶段实现的约束

1. 在未实机验证前，不把入口 detour 放进正式发布的默认采集路径。可先实现独立实验构建并保留旧钩子作为对照；由用户手动启动确认日志、感觉不到行为变化、常规命中仍正常，再考虑扩大目标范围。
2. 观测目标要与报告里的算术一一对应：出手侧 `DamageEffect.wl` 的原始字段/各动态函数返回值/随机浮动/暴击结果/最终整数，受击侧 `Character.bqa` 的入参、返回和写入后 HP，以及 `Enemy.cwf` 进入与调用来源。只记录“看到对象”不算原操作数。
3. 现有采集器只读快照，不提供周期时间线。对“单发伤害时的全 buff 状态”，优先在本次计算的边界抓取该时刻的实际状态列表、每个生效行为及其输入输出；两次命中之间的过期/消耗不应再被当成无影响。

这份可行性结论只来自静态核对，不代表 detour 已在游戏进程中成功提交或稳定运行。

## 6. 首版原生操作数观测实现

首版实现位于 `src/DeskrawlProbe/Core/NativeOperandTrace.cs`，格式器为 `NativeOperandRecord.cs`。只有配置 `[Experimental] NativeOperandTrace = true` 才会尝试安装；默认关闭，旧采集路径不依赖它。

- 目标一：`DamageEffect.wl` 的原生入口。原函数调用前记录效应对象中的基础伤害、`AttackScaling` 的 40 原始字节、暴击/直击标志、伤害类型、硬度与来源分数，以及 `c` 上的对象指针、`msr/mst/msu/msv/msw/msz/mta/mtb` 等原始值。字段偏移来自生成 `dump.cs`，不是对已解码的业务结果作推测；`AttackScaling` 仅保留字节，未在钩子内调用托管解码。
- 目标二：`c.vn` 返回。先调用原函数，再记录原始输入、随机/暴击相关入参、目标指针、回写的 `crit` 与 `double` 返回值，并用线程静态 `wl_seq` 关联同线程的 `wl_enter`。不截断、不改写任何参数或返回值。
- 目标三至五：`c.vm`、`Player.bov`、`Player.gcr` 返回。分别记录伤害类型倍率的输入/返回、基础伤害换算的输入/整数返回、直击角度相关乘区的施法上下文/目标/返回；它们同样先调原函数，且不写参数或返回值。三者正是出手式中的真实计算边界，但仍只记录返回值，不声称已解释函数内部的每条 buff 来源。
- 目标六至九：`Character.bpv` 与 `Player.bpv` 覆写、`Character.bpy`、`Player.bpz` 返回。分别记录受击目标的最终承伤倍率、施法者最终输出倍率分量、武器/技能倍率的玩家覆写；记录参数中的对象指针、伤害类型与返回值，类型保持 `double`/`float` 的原始宽度。未在游戏内验证原生 ABI，因此这九处目前都是源码可见、离线可编译的实验点位。
- 写入：开始归档时在本次归档目录创建 `native-operands.jsonl`，每次开始覆盖上一份；每次结束先排空队列再封存。每条带 `format=deskrawl-probe/native-operands/0.1`、`kind`、自增 `seq`、`qpc`、`thread`；指针是十六进制字符串，非有限浮点写 `null`。队列超限丢新行，封存日志分别报告 `native_lines/native_dropped/native_errors`。它是实验 sidecar，未加入 `manifest.json` 或稳定 `deskrawl-probe/0.3` 协议。

**验证边界：** Release 编译通过（0 警告 0 错误），`NativeOperandSelfTest` 的 18 条 JSON 往返断言通过，旧值解码回归通过。未部署到游戏、未启动游戏，也未在进程内验证 Dobby 提交、ABI、数组/对象生命周期或崩溃风险；不得把 `Installed` 当成游戏已成功挂钩。打开开关前应自行备份存档并确认可承受进程崩溃。它只冻结这九个观测点的输入/输出，不是全 buff 读数，也不替代 `FORWARD-DAMAGE.md` 中尚未闭合的 `Player.bpv/bps/bli/blh` 内部归因；`Player.gby/bpz` 的静态查表与加法已在 `FORWARD-DAMAGE.md` §15.3.1 闭合，但实际表项仍须运行时取证。观测到 `Player.bpv/gcr` 的返回值不等于已经知道其内部每个 `pow/prf/por` 条件。
