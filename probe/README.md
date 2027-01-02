# probe/ · 只读探测能力库

**只读探测能力层**：只读读取游戏运行时并原样记录，不做解释、不算公式、不碰 UI。

- 钩子与读点：`DamageRecorder`（受击链）、`NativeOperandTrace` / `NativeOperandRecord` / `Il2CppHooks`（wl / c.wc 操作数）、`StatusProbeReader`（活动状态实例）
- 只读模型：`MemoryReader`（角色基值 / 属性池 / 装备 / 天赋 / 技能，偏移取自 `truth/memory-map.json`）、`ObscuredValue`（混淆值解码）
- 共享只读数据层（`Shared/`，`Deskrawl.Probe.Shared.csproj`）：`MemoryReader`（含面板轻量读数 `MemoryReader.Hud`）、`CharacterReadout`、`GameNotReadyException`，内嵌 `truth/memory-map.json`；只依赖 .NET，不引用 BepInEx / Unity，插件侧与桌面端共同引用
- 证据归档：`ArchiveSession` / `ArchiveWriter` / `ArchiveRecords`（`deskrawl-probe/0.3`）、`ObservationRecorder` / `ObservationBinding`（`deskrawl-observation/1.0`，schema 见 `docs/SCHEMA.md`）
- 自测：`tests/`（Archive / NativeOperand / Value）；研究笔记：`docs/research/`

`mod/`（游戏内模组）通过 `ProjectReference` 使用本库；`desktop/` 通过 `ProjectReference` 直接引用 `Shared/` 的只读数据层；跨程序集可见性由 `InternalsVisibleTo` 打开。`probe` 不反向引用 `mod/` 的类型：宿主回调（错误汇、当前采集会话）经 `Core/ProbeHost.cs` 注入。

- 构建：`dotnet build probe/Deskrawl.Probe.Shared.csproj -c Release`（共享只读层，无 BepInEx 依赖）与 `dotnet build probe/Deskrawl.Probe.csproj -c Release`（插件侧能力库，需要 `GameDir` 下的 BepInEx / Il2Cpp 程序集）；仓库根目录执行。
- 归档协议与观测契约的 schema 由本层定义；`mod/`、`engine/`、`kernel/` 只消费、不重新定义。
- 自测：`dotnet run --project probe/tests/<X>SelfTest/...`（Archive / NativeOperand / Value；`mod/tests/PanelSelfTest` 测模组面板）。
