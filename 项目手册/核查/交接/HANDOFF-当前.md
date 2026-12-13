# 续做交接 · 2026-12-13

> 本页只回答：现在做到哪、下一步动什么。结构 / 工作流 / 纪律见 `AGENTS.md`；机制结论见 01 与 `truth/`。
> 验证条数以 `flow` 输出为准，本页不抄数字。
>
> 上一版（2026-12-12）写的「本机没有 .NET SDK / 桌面端只能静态校验」是 **Linux VM 时段**的结论，
> 不是 Windows 主力机的现状。本页 §0 把两台机器拆开写清。

## 0. 环境：两台机器，结论别跨机器引用

| 项 | Windows 主力（仓库所在，`C:\Code\deskrawl-calc`） | Linux VM（长任务时段，`/workspace/deskrawl-calc`） |
|---|---|---|
| 桌面端 .NET | SDK 8.0.428 在 `%LOCALAPPDATA%\dotnet\dotnet.exe`；`C:\Program Files\dotnet` 只有运行时 8.0.31 | 无 Windows GUI；SDK 装在 `/root/.dotnet8`，只能 `-p:EnableWindowsTargeting=true` 验编译 |
| 桌面端验收 | `build.cmd`（仓库根，一键建两个前端）→ `--shot` 出图 + 日志 `[Poster]` | 编译可验，截图不可验 |
| 网页 | `build.cmd` 或 `node tools/flow.mjs build` | 同左 |

`项目手册/核查/决策/` 里凡写「本环境只能静态校验」「/root/.dotnet8」「/workspace」的页面，
都是 Linux VM 时段的历史快照；判断 Windows 侧能力以本页为准。

## 1. 桌面端三环

- **能编译** ✅ Windows 实测：`build.cmd` → `dotnet build` 通过（Release 与 Debug）。
- **能截图** ✅ `--shot` 出图，日志有 `[Poster] 2560x1440 已载入`（海报随包 + pack 路径自检）。
- **与 calc 对得上** — 同源但未逐位对拍：bridge 只搬运、不实现算法，桌面端与 CLI 吃同一个 engine；
  要做就在桌面端手输一套配置、与 `node tools/calc.mjs` 的结果比。

⇒ 可以写「Windows 上编译 + 截图已实证」；不能写「Linux 上验过桌面端」。

## 2. 未决（以 `truth/unresolved.json` 为准）

**`truth/unresolved.json` 的 `items` 为空**（`openCount = 0`、`undecidableCount = 0`）。

最后一桩 G-11（哪张图刷哪只怪）不是零交集：`MapData` 的怪位指向 `sharedassets0.assets` 里的 GameObject，`Enemy.json` 的 76 条是挂在这些 GameObject 上的 `Enemy` 组件——用 `GameObject.m_Component` 就能连起来。解包结果在 `truth/map-enemies.json`，方法与边界见 `核查/证据/地图怪物映射-prefab解包.md`。

⇒ 已知边界仍然存在，但都不再是「不知道机制」：线上 run plan 覆盖客户端倍率、面板评分不进伤害链、配置数据不等于实际下发。它们写在 01 的对应章节，不占未决台账。

## 3. 结构性未决（不归 `unresolved.json` 管，需人拍板）

- **视觉门禁错位**：`flow visual` 考的是另一副本 `deskrawl-damage-calc-beta`（`feat/02-frontend-overhaul`）的产物，
  本仓 `web/` 没有 02 的视觉 token。二选一未定：并回本仓 / 声明「本仓只验功能、视觉在 beta」。
- **tag `milestone-mechanics-truth`** 仍指向旧提交，是否移动或新建由用户定。
- **panel.aggregation 不结构化**：§2.3.3 的换算表是当期角色快照，不是机制常量；理由见 `核查/决策/`。

## 4. 下一步（优先级）

1. 未决台账已清空。接下来不是关未决，而是**用起来**：把 `truth/map-enemies.json` 接进网页/桌面的「地图 → 怪物」展示（按 §12.5.1 口径，不把配置当实际刷新）。
2. 视觉层：拍板（并回或声明），让 `flow visual` 考本仓产物。
3. 02 / 前端按 02 需求推进；改完照 `AGENTS.md` §8 提交。

## 5. 验证基线（接手 30 秒）

```bash
node tools/flow.mjs verify   # 门禁（会重建 VERIFICATION.md；条数看输出）
node tools/flow.mjs ship     # 提交前：build + verify + fresh 逐字节比对
build.cmd                    # 两个前端一起建；桌面端加 --shot 可截图
```
