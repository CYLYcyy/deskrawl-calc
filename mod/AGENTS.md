# mod/ · 游戏内模组（第四端） · 工作规则

> 本目录是游戏内交付端：显示、交互、采集会话控制与向引擎提问；经由项目引用使用 `../probe/`。
> 整仓边界见仓库根 `AGENTS.md`；构建与安装见 `README.md`。

## 范围

- 负责游戏内读数卡片、面板、点击穿透与拖动、采集会话启停、向引擎请求构筑概览 / 判定 / 复盘并展示。
- 不实现探测逻辑（由 `../probe/` 提供），不实现公式、评分与求解（由 `../engine/` 提供）。

## 规则

- 数值、构成、判定与建议全部来自引擎（经 `engine/probe-bridge.mjs` 或约定的引擎接口）；不得在 C# 中计算、估算或改写。
- 采集与归档写入只调用 `../probe/`；不复制钩子、读取与序列化逻辑。
- 引擎不可用或字段缺失时显式显示失败原因，不回退到自算或默认值。
- 只读：不改游戏状态、不自动操作、不修改存档；保持 `probe/` 的只读语义。
- 交互、布局、文案与视觉服从 `项目手册/02-产品需求/`；用户可见行为变更同步更新该契约与 `docs/USER-STORIES.md`。
- 路径不硬编码：桥接脚本由 `DESKRAWL_REPO` 或配置 `Engine.BridgeScript` 给出；游戏目录由 `GameDir` 给出。
- 新增游戏内判断或建议时，逻辑归 `../engine/`（或内核），本目录只负责调用、时机与展示。
- 改动范围：`Plugin.cs`、`Core/`（面板、交互、引擎桥、日志）、`tests/PanelSelfTest/`、`docs/`、文档与 csproj。
- 验证：`dotnet build mod/DeskrawlProbe.csproj -c Release`；`mod/tests/PanelSelfTest`；实机验收按 `NOTES.md`。
