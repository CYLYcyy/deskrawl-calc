# 内测验证与已知限制

适用于 `0.1.0原始读数版` 发布构建（程序集版本 `0.1.0`，归档协议 `deskrawl-probe/0.3`）。本版冻结当前的原始读数与命中边界状态归档能力，作为后续正向采集开发的对照基线。功能与安装见 [README.md](README.md)，设计边界见 [DESIGN.md](DESIGN.md)，归档字段见 [docs/SCHEMA.md](docs/SCHEMA.md)。

## 当前验证状态

- Release 构建完成，0 警告、0 错误；`PanelSelfTest` 111 项、`ArchiveSelfTest` 80 项全部通过。
- 归档自测使用合成数据，覆盖字典增量落盘、身份复用、伤害归因、前后快照关联、状态对象与 `DamageOverTimeBehavior` 序列化、`null`/`[]` 区分、警告与双流计数、封存幂等和 UTF-8 JSONL。面板自测覆盖状态、格式、读数恢复、位置换算、拖动策略与点击穿透判定，不渲染真实游戏画面。
- 本次验证构建为 `src\DeskrawlProbe\bin\Release\net6.0\DeskrawlProbe.dll`：189,440 字节，文件版本 `0.1.0.0`，SHA-256 `907853659897b9adbb7e85b24e2c092098edba031548e30c3fb0883a4f581102`。此构建未自动部署或进行实机操作，目标游戏内的状态读取尚待手动验收。
- 以下是内测需要手动确认的项目。离线断言通过不等同于游戏内的数值、排版、拖动或钩子行为已经验收。

## 手动验证

### 1. 安装与启动

1. 完全退出 Deskrawl，将当前构建的 `DeskrawlProbe.dll` 放入 `<游戏目录>\BepInEx\plugins\DeskrawlProbe\`，确认同一目录没有其他启用的同名插件。
2. 启动游戏并进入可操作角色。在 BepInEx 日志中确认 `Loading [Deskrawl Probe 0.1.0]`。
3. 打开 `<游戏目录>\BepInEx\config\DeskrawlProbe\probe.log`，确认出现 `click-through hooks installed; overUi=0x78, hwnd=0x20, clickThrough=0x28`。若出现 `click-through install failed`，保存日志用于排查；面板仍应尝试显示。

### 2. 面板与读数

- 卡片应显示在屏幕左下角，默认逻辑尺寸约 `500 × 260`（1080p）。检查默认 GUI 字体能否正常显示中文、数字是否清晰、文字和徽章是否被裁切或重叠。
- 核对角色名、等级、生命、法力与游戏面板一致。移动、受伤或消耗法力后，读数应在一个采样周期内更新。
- `F8` 只改变采集状态，不隐藏或唤出卡片。状态文字与颜色应能区分关闭、预热、开启和不可用。
- 若某次读数失败，卡片应保留上次成功的角色信息并以独立状态提示；确认 `probe.log` 有具体错误。
- 面板运行中不应遮挡不必要的操作。`probe.log` 中的 `panel first Repaint completed` 只说明绘制调用链正常返回，实际显示仍需目视确认。

### 3. 拖动与点击穿透

在卡片内按住左键拖动，检查以下情况：

1. 短距离拖动：卡片跟随指针，松手后停止移动并保存位置。
2. 从卡片拖出但在游戏窗口内松开：拖动应持续到松开，不提前中断。
3. 拖到屏幕上下左右边缘：卡片应被夹回可见范围。
4. 拖出游戏窗口后松开，再移回窗口：拖动应已结束，卡片能再次被拖动，不残留“按住”状态。
5. 拖动中切换焦点（如 `Alt+Tab`）并在别处松开，再回到游戏：同样应能自动收尾并保存。
6. 连续拖动多次，并在重启游戏后检查是否恢复最后位置。改变窗口大小或分辨率后，卡片应在屏幕内。

每轮松手后检查 `probe.log` 有 `panel position saved: x=…; y=…`。停止拖动且指针离开卡片时，游戏点击应能穿过原卡片位置；指针回到卡片或正在拖动时，卡片必须接收鼠标。拖动期间还应注意是否误触游戏自身的攻击、镜头或移动输入。

### 4. 手动采集归档

1. 进入训练场，保持游戏窗口在前台。确认面板 `采集：关闭`，按 `F8`；记录后应按 `ToggleKey` 的配置变为 `采集：开启`。
2. 攻击训练假人至少十秒，使用普通攻击和不同技能；再按 `F8` 封存。输出根目录默认是 `<游戏目录>\BepInEx\config\DeskrawlProbe\`，新建的归档目录名形如 `<UTC时间>_<角色名>-<等级>`。
3. 检查归档中包含 `manifest.json`、`events.jsonl`、`snapshots.jsonl`。`probe.log` 应记录 `recording started` 与 `archive sealed`。
4. 打开 `manifest.json`，确认 `seal_reason` 为 `manual_stop`，`counts.dropped=0`、`writer_errors=0`，且 `events.jsonl` 末尾存在 `archive_seal`。正常记录应有 `archive_start`、若干 `damage`、`archive_seal`；每次正常返回的伤害调用对应 `before` 与 `after` 两条资源快照。
5. 抽查 `damage` 行：`attacker_id`、`target_id`、`source_id` 能在 `manifest.dictionaries` 中查到；`snapshot_before_id`、`snapshot_after_id` 能在 `snapshots.jsonl` 中找到；`amount`、`hp_delta`、`own_hp_delta` 与入口参数、可观测扣血的区别见归档格式说明。
6. 再按 `F8` 开始一次，确认建立新的独立归档；正常退出游戏时，运行中的归档应以 `exit` 封存。

若“有伤害行但当前玩家生命/法力始终缺失”，先检查 `warnings` 中的 `active_player_unavailable`、`active_player_health_unavailable` 或 `active_player_mana_unavailable`。这些表示该边界没有取得可信读数，不表示角色数值为零。

### 5. Buff / 状态边界读数

1. 在角色已有 buff 或目标带有 debuff 时按 `F8` 开始记录，再对目标施放会施加/消耗状态的技能或普攻。每次正常返回的伤害调用都会留下 `before`、`after` 两条快照；至少命中一次后按 `F8` 封存。
2. 打开 `manifest.json`，确认 `plugin_version="0.1.0"`、`schema_version="deskrawl-probe/0.3"`、`capabilities.statuses=true`，并检查 `limitations` 中的 `statuses_on_hit_boundaries_only` 与 `status_semantics_partially_inferred`。
3. 在 `snapshots.jsonl` 找到对应 `call_id` 的 `before` / `after`，查看 `readings` 中 `target` 与 `active_player` 的 `statuses`。非空数组应逐个显示状态的 `name`、`category`、`remaining_seconds`、`total_duration_seconds`、`stacks`、`stackable`、`max_stacks`、`tick_timer_seconds`、`tick_rate`、`tick_base`、`tick_scale`、`applied_by_actor_id` 与 `behaviors`，并与游戏内图标/说明对照。
4. 确认关系可解析：`definition_id` 指向 `manifest.dictionaries.sources` 中的 `kind="status"` 项，`applied_by_actor_id` 指向 `actors` 项，`instance_id` 在本次归档内唯一。未知 `category` 或 `damage_type` 应保留 `unknown_<原始整数>`；其他行为仅记录 `runtime_type`。
5. 区分三种读取结果：`statuses=[]` 表示成功读到列表且当时为空；`statuses=null` 表示整个列表未读到可信数据。若角色存在但列表读取失败，快照及合并事件 `warnings` 中会出现 `target_statuses_unavailable` / `active_player_statuses_unavailable`；若 `active_player` 整个条目缺失，则看 `active_player_unavailable`，不要把缺失当成没有 buff。`DamageOverTimeBehavior.damage_per_tick=null` 只表示该单个浮点字段不是有限值。若目标状态始终为 `null`，保留 `probe.log` 与样本供排查。
6. 对照两次命中之间是否出现应用、到期、叠加或消耗；若只在命中后才看到变化，这是 `statuses_on_hit_boundaries_only` 的预期边界，不代表完整时间线。请特别验证叠层上限、剩余时间递减、不同类别与多个同时存在的状态；静态布局推断如有偏差应报告为未通过实机验收。

此版本不解码 `LeveledFloat` 等混淆数值，也未穷举状态行为；`damage_per_tick` 等 DOT 配置是观测到的原始配置，不是已经发生的周期伤害，更不是最终伤害。请勿把 `amount`、`hp_delta` 与这些字段替代或相加来复算游戏伤害。

## 故障定位

| 现象 | 查看位置 | 重点 |
| --- | --- | --- |
| 插件未加载 | BepInEx 控制台日志 | `Loading [Deskrawl Probe 0.1.0]`；DLL 位置、启用状态与游戏版本 |
| 面板未显示或读数失败 | `probe.log` | `runtime error` 的首条完整堆栈、`GameAssembly.dll` 指纹不匹配、签名或类型核对失败 |
| 卡片可见但鼠标仍穿透 | `probe.log` | `click-through hooks installed` 或 `click-through install failed` |
| 拖动未结束或位置未保存 | `probe.log` | `panel position saved`、`panel position save failed` 及配置 `[Panel]` |
| 未生成归档或样本缺失 | `probe.log`、归档内 `manifest.json` | `recording started`、`archive sealed`、`dropped`、`writer_errors`、`warnings` 与 `archive_seal` |
| 状态列表缺失或数值异常 | `snapshots.jsonl`、`manifest.json` | `statuses=null` 与 `*_statuses_unavailable`、`status_semantics_partially_inferred`；不要把 `null` 当成空 buff |

报告问题时请附上游戏版本、`probe.log` 中相关片段，以及可复现时的归档 `manifest.json` 与少量事件行；无需提交包含个人信息的存档或完整游戏日志。

## 已知限制

- **构建绑定**：目标环境为 Windows、Unity `6000.3.6f1`、BepInEx 6 / Il2CppInterop。内存映射校验的 `GameAssembly.dll` 为 67,036,672 字节，SHA-256 `a70ffe4a9888a720df9f9ff3f0d3efefaf07a734a5600b2c561686253ffa926f`。游戏更新后指纹、方法签名、字段偏移或虚槽可能变化，探针会拒绝或降级相应读取，不保证跨版本可用。
- **字体与排版**：卡片使用 `GUI.skin.label` 的默认字体。默认字体对中文字形的回退、文字基线、行距、徽章对齐和不同分辨率下的可读性依赖目标运行环境，必须目视确认。
- **拖动与输入**：开始拖动后整个游戏窗口会暂时取消点击穿透，拖动中可能同时收到游戏输入。IMGUI 消费鼠标事件不等同于阻止游戏 Input System；物理左键检查依赖 Windows 的 `GetAsyncKeyState`，查询失败时退回 `MouseUp`。在窗口外松开后的收尾只在回到窗口并收到下一次界面事件时发生。
- **归档范围**：只记录 `Enemy` 伤害入口正常返回的调用，不覆盖主动施放、技能槽、蓝耗归因、buff/debuff 完整时间线、周期性采样、几何、击杀或完整装备/天赋/符文读取。开场 `build` 的完整度受 `reader_warnings` 约束。状态只在命中边界存在时读取，读取到的是该时点的列表，不是区间内的全部状态变化。
- **状态语义**：`statuses` 目前覆盖目标和当前玩家的活动状态列表；`name` 与 `definition_runtime_type` 是运行时观测，不保证是资产唯一身份。`category` 的枚举映射、层数字段、计时范围、施加者指针与 `DamageOverTimeBehavior` 的字段来自目标构建的静态取证，尚未通过实机验收。浮点异常写 `null`，非正层数、超范围层数或负的最大层数也写 `null`，不能解释为不存在该状态。其他行为只保留 `runtime_type`；周期跳数与最终伤害未独立验证。
- **数值语义**：`amount` 是入口原始伤害数，`hp_delta` 是调用边界间同目标生命字段的变化，可能包含其他同时发生的变化，也可以为零或负数；`own_hp_delta` 依赖嵌套子调用读数的完整性。`is_dot` 只是来源运行时类型的代理位，`can_dodge` 只是入口参数；`overkill`、`dodged`、`blocked` 为 `null`。`hp_delta == 99999` 等入口哨兵值不能当作实际扣血。
- **读取失败**：目标/当前玩家字段不可读、值域异常或读取器告警时，相应字段为 `null` 或出现在 `warnings`、`reader_warnings`，不能填充为真实零。缺字段、未发生和版本身份未知应分开处理。
- **面板职责**：只读当前角色与伤害相关数据，不推导详细属性，不读取或修改装备、背包、天赋、存档，也不提供统计汇总。
