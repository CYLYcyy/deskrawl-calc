# 破晓之眼 · 游戏内模组（DeskrawlProbe / Deskrawl Oracle）

Deskrawl 的独立只读游戏内模组（第四端）。只读探测能力在 [`../probe/`](../probe/)；本目录负责显示、交互、采集会话与向引擎提问。它在游戏画面上显示一张可拖动的角色读数卡片，并把每次受伤的原始参数、可观测的资源变化、命中前后的角色状态效果和调用关系保存为本地归档，用于核对伤害机制与游戏数值。

游戏内名称为 **破晓之眼 · DESKRAWL ORACLE**。

**当前发布：`0.1.0原始读数版`**（Git 标签指向本次发布提交）。当前源码的程序集版本为 `0.1.0`，运行环境为 Windows / .NET `net6.0` / BepInEx IL2CPP，归档协议为 `deskrawl-probe/0.3`。更早的 `0.01内测版` 标签保留为历史基线。

探针不修改伤害、治疗、属性或存档，不自动操作游戏。设计边界见 [设计说明](DESIGN.md)，安装后的验证步骤与已知限制见 [内测验证说明](NOTES.md)，归档字段见 [归档格式说明](docs/SCHEMA.md)，当前构建的直击伤害公式见 [正向还原记录](docs/research/FORWARD-DAMAGE.md)，直接函数只读观测的可行性边界见 [原生挂钩研究](docs/research/OBSERVATION-HOOKS.md)。

## 主要特性

- **常驻角色读数卡片**：显示采集开关、角色与等级、当前生命、当前法力以及上次读数状态。
- **可开合的构筑概览**：点击“破晓之眼”打开或关闭面板。装备、符文、仆从与天赋四栏均可单击展开或收起：装备摘要显示平均装分，明细列出装备与属性；符文摘要显示数量与等级，明细列出译名；仆从摘要显示译名，明细显示星级、技能培养、专属装备与继承技能；天赋按实际投入点数汇总，展开后保留效果顺序并突出核心天赋。所有内容由 `deskrawl-calc` 引擎整理，探针只负责显示。
- **可拖动并记住位置**：在卡片内按住左键拖动，松手即保存归一化位置；重启游戏或改变分辨率后仍保持在屏幕内。拖动期间窗口会接收指针事件，即使指针滑出卡片也能继续拖动。
- **手动归档**：按 `F8` 开始或封存一次采集。每次采集建立独立目录，身份、伤害事件和资源快照分开保存，通过 ID 关联。
- **Buff / 状态边界读数**：每次命中调用前后，随目标、当前玩家以及独立施伤者（入口指针存在且不同于前两者时）的读数记录其状态实例、定义名称与运行时类型、类别、剩余/总时长、层数、施加者、计时与实例原始数值字段（`instance_raw`）及已解码的行为；读不到记为 `null`，确认读到空列表记为 `[]`。
- **实验性命中观测**：开启只读原生观测后，另外写出与命中绑定的 `observations.jsonl`；复盘里点开一条实际伤害，可由消费端引擎显示实测值相对预测区间的判定。该通道默认关闭，未验证的路径明确显示不可判定，不用零值或估算值兜底。
- **只读、不推测**：缺失字段写 `null`，局部缺口写入 `warnings`，不用估算值或默认零代替未观察到的数值。
- **独立运行**：不依赖 DeskrawlQoL 的 DLL，使用自己的配置、日志与归档目录。

## 面板预览

卡片默认位于屏幕左下角，1080p 下逻辑尺寸约 `500 × 260`。示意图：

```text
破晓之眼 · DESKRAWL ORACLE         点击开合 / 拖动
● 采集：关闭                           [F8]
MageHero                            Lv.70

生命                                法力
1,234                               321

上次读数：正常 · 0.4 秒前
```

- 面板默认打开，不需要唤出快捷键；点击“破晓之眼”切换开合，按住拖动则只移动入口而不切换。`F8` 只切换归档的采集状态，不影响面板开合。
- 角色信息每秒从当前游戏角色只读采样一次，并核对 `GameAssembly.dll` 指纹、对象类型和值域。缺失字段显示 `—`，数字 `0` 仍作为有效值显示。
- 左侧状态条、状态点和采集文字只表示采集通道；“上次读数”独立表示读数的正常、过期或失败状态。读数失败时保留上次成功的角色信息和时间。
- 卡片使用目标构建保留的 IMGUI 接口：纯色图形由 `Texture2D`、`GUIStyle` 背景和 `GUI.Label` 绘制，文字使用 `GUI.skin.label` 的默认字体；字体不写入磁盘。
- 面板的构筑概览、技能归类、实际伤害详情和可用的对拍判定都由 `deskrawl-calc` 引擎返回，探针只负责显示；引擎不可用时显示失败原因，不回退到自算数值。运行错误写入日志。
- 状态效果写入伤害归档，并可在实际伤害详情中按引擎返回显示；初始面板仍只显示角色、等级、生命与法力，不直接铺开 buff 列表或倒计时。

## 快速开始

### 环境要求

- Windows；
- .NET SDK（项目目标为 `net6.0`）；
- 已安装 Deskrawl，以及可工作的 BepInEx IL2CPP 运行时。

项目只引用游戏目录中已有的 BepInEx / Il2CppInterop 程序集，不随仓库分发游戏 DLL。

### 构建

在仓库根目录执行：

```powershell
dotnet build .\src\DeskrawlProbe\DeskrawlProbe.csproj -c Release
```

SDK 的原始产物位于 `src\DeskrawlProbe\bin\Release\net6.0\`；Release 构建完成后，可安装的成品会自动同步到仓库根目录的 `dist\DeskrawlProbe.dll`。`bin/`、`obj/` 与 `dist/` 都是本地构建产物，不纳入版本控制。游戏不在默认路径时指定自己的目录：

```powershell
dotnet build .\src\DeskrawlProbe\DeskrawlProbe.csproj -c Release -p:GameDir="D:\Games\Deskrawl"
```

默认的 `GameDir` 是 `C:\Program Files\Steam\steamapps\common\Deskrawl`。

### 安装

1. 完全退出 Deskrawl。
2. 将 `DeskrawlProbe.dll` 复制到 `<游戏目录>\BepInEx\plugins\DeskrawlProbe\`。
3. 该目录只保留一个启用的 `.dll`；`.disabled` 后缀不会被 BepInEx 加载。替换 DLL 后需要重新启动游戏。
4. 启动游戏并进入可操作角色。BepInEx 日志应出现 `Loading [Deskrawl Probe 0.1.0]`，左下角出现读数卡片。

配置位于 `<游戏目录>\BepInEx\config\deskrawl.probe.cfg`；日志和归档默认保存在 `<游戏目录>\BepInEx\config\DeskrawlProbe\`。

## 使用说明

### 查看与拖动面板

进入游戏后，卡片应显示角色名、等级、当前生命和法力。在卡片内按住鼠标左键拖动，松开后新位置写入配置，并在 `probe.log` 记录 `panel position saved: x=…; y=…`。重启游戏后，卡片恢复到上次松手的位置。

拖动期间的行为：

- 开始拖动后，整个游戏窗口暂时保持接收指针事件，指针滑出原卡片时不会立即切回点击穿透。
- 拖动中会检查系统物理左键状态。若在游戏窗口外松开而丢失 IMGUI `MouseUp`，回到窗口收到下一次界面事件时会结束拖动并保存最后位置；物理状态查询失败时仍只依赖 `MouseUp`。
- 停止拖动且指针离开卡片后，卡片区域恢复点击穿透。`probe.log` 中应出现 `click-through hooks installed; overUi=0x78, hwnd=0x20, clickThrough=0x28`；若出现 `click-through install failed`，请保留日志用于排查。

> 拖动基于 IMGUI 鼠标事件，不依赖 `UnityEngine.Input`。IMGUI 的 `Use()` 不保证屏蔽游戏自己的 Input System，因此拖动时是否同时触发游戏操作需要在目标游戏中实际确认。

### 用 F8 采集归档

1. 在面板显示 `采集：关闭` 时按一次 `F8` 开始记录；预热完成后状态显示为绿色 `采集：开启`。
2. 在训练场或战斗中正常游玩。每次受伤调用会被记为一条 `damage` 事件。
3. 再按一次 `F8` 封存当前归档，回到 `采集：关闭`。再次按 `F8` 会建立新的归档目录。
4. 正常退出游戏时，未封存的归档会尝试以 `exit` 封存；异常退出可能留下没有封存记录的样本，读取时应降级处理。

采集状态颜色：`开启` 为绿色，`预热中` 为琥珀色，`不可用` 为红色，`关闭` 为冷灰蓝色。持续显示 `不可用` 或读数失败时，查看 `BepInEx\config\DeskrawlProbe\probe.log`。

### 查看引擎对拍

在配置中启用 `[Experimental] NativeOperandTrace=true` 并重新启动游戏；只收集普通伤害读数时保持默认 `false` 即可。采集并封存后，在面板点 **查看复盘**，选择技能并点一条实际伤害的数字。若该发有 `deskrawl-observation/1.0` 的直伤观测，或原生 `IsDirect=false` 的非直伤效果已被引擎建模（例如唤雷者六件套的闪电球脉冲），详情会显示引擎给出的区间判定、实测值、预测值与比值；缺少必要证据或属于尚未支持的伤害路径时仍显示不可判定。

新观测需要本次版本采集，不会补写旧归档。判定由 `deskrawl-calc` 消费端完成，探针只显示引擎返回的字段，不自行计算区间或伤害。

## 配置

配置文件为 `<游戏目录>\BepInEx\config\deskrawl.probe.cfg`：

| 节 / 键 | 默认 | 含义 |
| --- | --- | --- |
| `[General] OutputDirectory` | `<BepInEx>\config\DeskrawlProbe` | 归档与 `probe.log` 的根目录 |
| `[General] ToggleKey` | `F8` | 开始/封存归档的 `UnityEngine.KeyCode` 名称，忽略大小写 |
| `[Panel] PositionX` | `-1` | 卡片左上角归一化 X（`0` 最左，`1` 最右）；无效值使用默认位置 |
| `[Panel] PositionY` | `-1` | 卡片左上角归一化 Y（`0` 最上，`1` 最下）；与 `PositionX` 一起保存 |
| `[Experimental] NativeOperandTrace` | `false` | 仅开发者：允许只读观测出手入口与关键乘区/暴击计算，生成原生 sidecar 和与命中绑定的 `observations.jsonl`，并启用复盘里的引擎判定；默认关闭，需重启游戏生效，见[原生观测实验](docs/research/OBSERVATION-HOOKS.md#6-首版原生操作数观测实现) |

把 `PositionX`、`PositionY` 都设为 `-1`（或删除这两项）并重启即可恢复默认左下角位置。

## 伤害归档

按 `F8` 开始记录时，插件在输出根目录下建立 `<UTC时间>_<净化后的角色名>-<等级>` 子目录，名称冲突时自动加后缀。事件流、快照流与观测流只追加，不改写已写入的行；新增身份或封存时原子更新 `manifest.json`。

| 文件 | 内容 |
| --- | --- |
| `manifest.json` | 身份字典、开场构筑 `build`、协议与插件版本、能力标、全局限制、最终计数与封存状态 |
| `events.jsonl` | `archive_start`、每次正常返回的伤害调用 `damage`、末尾 `archive_seal`；每行有归档内递增的 `seq` |
| `snapshots.jsonl` | 每次伤害调用前 `before`、返回后 `after` 的目标/当前玩家资源与状态读数；每行有独立的 `snapshot_id` |
| `observations.jsonl` | 启用只读原生观测后的独立证据流，协议为 `manifest.observations.contract`：每次命中绑定实际 `xa` 调用、调用时状态、资源上限与可观测操作数；不完整的回退记录标为 `partial`，不冒充效果调用快照 |

阅读一份归档时：

- `damage.attacker_id`、`target_id`、`source_id` 指向 `manifest.dictionaries` 中的固定身份；同一身份在一次归档内只登记一次。
- `snapshot_before_id` 与 `snapshot_after_id` 分别关联调用前、返回后的目标生命、当前玩家生命/法力和两者的状态列表。`hp_delta` 是目标在边界间的生命差。
- `amount` 是伤害入口传入的原始值，`hp_delta` 是可观测的生命字段变化，`own_hp_delta` 再扣除此调用期间同目标嵌套子调用报告的正向变化；三者含义不同。
- 读不到的可信值写 `null`，本次事件相关的缺口写入 `warnings`；全局采集边界写入 `manifest.limitations`。`overkill`、`dodged`、`blocked` 明确为 `null`，`can_dodge` 只是入口资格参数。
- 每条 `readings` 元素都带 `statuses`。它是数组时为当时读到的状态实例列表，`[]` 是可信的空列表，`null` 是没读到可信列表；读取尝试失败时带 `target_statuses_unavailable` 或 `active_player_statuses_unavailable`，若玩家对象本身缺失则仍以 `active_player_unavailable` 为准。状态的 `instance_id` 只在本次归档内标识实例，`definition_id`/`applied_by_actor_id` 分别引用 `manifest.dictionaries.sources`/`actors`；与普通伤害来源共享的 `sources` 中也可能新增 `kind="status"` 的状态定义。
- 快照是伤害调用边界的读数，不是周期采样或全量属性快照。目标只读生命，当前玩家读生命与法力；目标法力为 `null`。独立施伤者读生命、法力和状态列表，但只覆盖入口的 `attacker` 实参；若施伤者就是当前玩家或目标，读已有角色条目，不重复生成。状态只在命中边界读取这三种角色，不构成完整 buff 时间线：两次命中之间的到期、叠层或消耗可能看不到。归档仍不包含位置/距离、实际施放、蓝耗归因或由 buff 重算的最终伤害。
- 所有文件均为无 BOM 的 UTF-8、LF 换行，整数保持 64 位。`manifest.counts` 区分物理行、已接受伤害数、快照、观测、控制行与各流自己的丢弃数；`dropped=0`、`writer_errors=0` 且存在 `archive_seal` 才表示样本正常完整。

完整字段、类型、引用规则、样例与警告 code 见 [归档格式说明](docs/SCHEMA.md)。

`observations.jsonl` 是附加证据，不改写旧事件或旧快照。`hit_id` 对应消费端复盘使用的命中编号；其中 `state.capture_point="effect_call"`、实际 `xa` 操作数、目标/施法者/活跃玩家当时的资源与状态是引擎判定的输入。只有 `NativeOperandTrace=true` 且命中取得原生调用时才具备该绑定；非直伤的独立 wl 会保留 `non_direct_effect`、原生参数与效果引用，由消费端只匹配已建模的非直伤段。DoT、触发伤害等其它未闭合路径即使有部分观测，也不能借用直伤计算。

## 离线自测

以下测试不加载 BepInEx，不启动或操作游戏：

```powershell
# 面板内容、状态色、过期边界、失败保留与恢复、缩放、位置换算、点击穿透与拖动收尾：120 个断言
dotnet run --project .\tests\PanelSelfTest\PanelSelfTest.csproj -c Release

# 归档：字典增量落盘、前后快照关联、伤害归因、状态与独立施伤者序列化（含实例原始值）与 null/[] 语义、多流计数、封存幂等与 UTF-8 JSONL
dotnet run --project .\tests\ArchiveSelfTest\ArchiveSelfTest.csproj -c Release -- .\.tmp\selftest-archives

# 混淆数值与等级化属性行为：float/long 解码、位型保留、binary32 舍入、栈数与倍率：30 项
dotnet run --project .\tests\ValueSelfTest\ValueSelfTest.csproj -c Release

# 实验性原生只读观测的记录与 JSONL 转义、绑定分类：22 项
dotnet run --project .\tests\NativeOperandSelfTest\NativeOperandSelfTest.csproj -c Release
```

当前源码已通过 Release 编译（0 警告、0 错误）；上述探针离线自测与消费端 `observation.test.mjs` 的观测契约回归通过。消费端回归以新版实机归档为夹具，并把其中一条原始非直伤记录按新版生产者将输出的绑定字段做离线合成；不等于实机验收此版观测或判定。`NativeOperandTrace` 的挂钩默认关闭，运行期 ABI、原生 trampoline 与崩溃风险尚未实机确认；首次验证请按 [内测验证说明](NOTES.md) 手动操作游戏，核对新归档的观测行与面板提示。

## 项目结构

```text
src/DeskrawlProbe/
  Plugin.cs                 BepInEx 入口、配置、热键与归档生命周期
  Core/                     帧宿主、IL2CPP 钩子、点击穿透、归档写入、状态读取、面板渲染与状态
  Services/MemoryReader*    只读指针读取角色读数与可观测生命值
  truth/memory-map.json     目标构建的只读内存映射证据
tests/
  PanelSelfTest/            面板纯逻辑、位置换算与拖动策略离线自测
  ArchiveSelfTest/          归档层离线自测
  ValueSelfTest/            混淆数值解码与等级化属性行为离线自测
docs/SCHEMA.md              归档协议、字段、引用与警告说明
docs/research/              按目标二进制正向还原伤害链的研究记录与证据
DESIGN.md                   设计目标、运行模型与能力边界
NOTES.md                    内测验证步骤与已知限制
THIRD_PARTY_NOTICES.md      第三方参考与许可
```

## 已知限制

- Hook、字段偏移与内存映射绑定目标游戏构建；构建指纹或签名不匹配时在日志说明原因，不保证跨版本兼容。
- 归档覆盖每次正常返回的受伤调用：原始参数、目标/当前玩家的边界资源、独立施伤者的边界资源与状态、目标/当前玩家的状态、嵌套调用与可观测扣血。状态部分记录名称、计时/层数等观测值、实例原始数值字段以及 `DamageOverTimeBehavior` 的配置字段；其余行为类型目前仅保留运行时类名，混淆数值、最终 tick 结算与完整伤害公式仍未解码，探针不会重算游戏伤害。不覆盖主动施放、蓝耗归因、几何、击杀归因、周期性采样或 buff 时间线。
- 目标/当前玩家/独立施伤者的资源与状态读取及统一写盘路径已通过离线构建与自测，仍需在游戏内手动确认。若归档有伤害行而玩家读数始终缺失，检查 `warnings` 中的 `active_player_unavailable`，不要把缺失值当成真实数值为零；若 `statuses` 为 `null`，检查相应的 `target_statuses_unavailable`、`active_player_statuses_unavailable` 或 `attacker_statuses_unavailable` 警告，不要把它当成角色没有任何状态。`attacker` 条目是入口实参的观测，不能替代对 `source` 效果或未知施加者的归因。
- 拖动收尾策略与点击穿透钩子已通过离线测试；卡片文字排版、实际拖动手感、跨窗口拖动和点击穿透需要在目标游戏中确认。
- 面板只提供当前角色读数与位置调整，不提供详细属性推导，也不读取装备、背包、天赋或存档。
- 参考实现与许可信息见 [第三方说明](THIRD_PARTY_NOTICES.md)。
