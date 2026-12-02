# 新会话开工单

换 session 时把下面「开工提示词」整段贴进新会话的第一条消息。它只做一件事：让新的我**先读、再验、后改**，别一上来就写代码。

---

## 一、先做三件环境事（只需一次）

1. **重启 DSH**。上一轮装了 `@deepseek-ai/dsh-experimental-session-search`，状态是 `restart-required`；重启后新的我才能检索历史会话（`session_search`），否则只能靠仓库里的文档恢复上下文。
2. 确认 `C:\Code\deskrawl-damage-calc-beta` 是工作区，且 `AGENTS.md` 已加载（它是自动注入的，新会话第一次回复里应该能看到自己的「四条自检」）。
3. 确认 `%LOCALAPPDATA%\dotnet\dotnet.exe` 存在（用户级 SDK 8.0.428），`C:\Code\Deskrawl-Reverse\.venv\Scripts\python.exe` 里有 UnityPy。

## 二、开工提示词（复制这一段）

> 这个仓库是 Deskrawl 伤害计算器。第一产物是「计算 skill + 游戏数据计算知识库」，WPF 桌面端与 web 前端是衍生产物（都要做到好用，但不得自造数值、不得另写一套算法）。周期 DPS 属于下一个目标，本轮不推进。
>
> 动手前按顺序读：`AGENTS.md`（红线与自检）→ `SKILL.md` §四§五（口径）→ `CONTRIBUTING.md`（工程规范与踩坑手册）→ `src/Desktop/ARCHITECTURE.md` → `.workbuddy/HANDOFF.md`（上次断点）→ `OPEN-QUESTIONS.md`（未决项）→ `VERIFICATION.md`（对账台账现状）。
>
> 现在的两个待办：
> 1. **穿装模型收口**（用户已确认问题存在）：卸下（`none`）的槽要整体冻结，词条/传奇/宝石全部禁用；`slots[i].leg` 存在就等于「这件装备自带它的词条与被动」，不许被动单独生效。落点：`app.js` 的 `eqLegIdsFromBuild`、`store.js` 的 `legsFromGearBuild`、`src/Desktop/.../GearView.xaml.cs`（桌面端连传奇编辑口都还没有）。
> 2. **腰带随机词条池**按用户提供的清单改 `affix.js` 的 `SLOT_POOLS`（腰带已经没有护甲主词条，那是上一轮改的）。
>
> 工作方式（这几条是我上一段干得不好的地方，请照做）：
> - 改字段前先 `rg` 列全部消费者，再改，再跑链。
> - 口径类改动**必须**有一次「真实存档 / 真实面板 → 引擎」的端到端对拍；测试全绿不等于对。
> - 数据只有两种状态：有真源路径（写出 `文件:行号` 或 SO `pathid`），或明确标红「待查证」。反推值不许当结论。
> - 一次只推一件事，做完就提交（提交信息写清「改了什么 + 为什么 + 怎么验的」）。
> - 每轮结束更新 `.workbuddy/HANDOFF.md`，并跑完整验证链。
>
> 验证链（顺序固定，全绿才算完）：`build-kb.mjs` → `build-standalone.mjs` → `calc.mjs --check` → `invariants.mjs` → `test-brittle.mjs` → `reconcile.mjs --write` → `ability-pct.mjs --check` → `git status --porcelain` 干净 → `cmd /c "src\Desktop\build.cmd"`。
>
> 我（用户）能提供的东西：游戏内面板截图、存档文件、游戏资源（`C:\Code\Deskrawl-Reverse` 已开放读写）。凡是能从这些地方查到的，不要推给我「去实测」。

## 三、建议开哪些角色（本会话验证过好用）

| 角色 | 什么时候叫 | 提示词要点 |
| --- | --- | --- |
| 只读审计员（代码） | 每次大改前 | 「只读，不许改产品代码；输出 文件:行号 + 公式 + 可疑写法 + 证据等级」 |
| 只读审计员（真值） | 口径有争议时 | 「拿 `Deskrawl-Reverse/docs` 与 SO dump 对账，判定只有 一致/近似/不一致/文档没写」 |
| 逆向取证 | 数据缺口 | 「用 UnityPy 读 `Deskrawl.py` 资源；不许猜；给 pathid 与字段名」 |
| 页面实现 | 一次一页 | 「只新建 `Views/XxxView.xaml(.cs)` 与对应 DTO；禁止改 MainWindow/LabSession/bridge；必须 0 警告」 |

**不要**把「写文档 400 行」这类大活丢给 fork 型子代理——本会话里失败过两次，无产出。

## 四、插件/技能

- 已装够用：`dsh-better-sidebar`（文件树、diff）、`billion-context`（上下文压缩）、`dsh-context`、`session-search`（重启后生效）、`dshmarket`（再找插件）。
- 可以考虑加：`@deepseek-ai/dsh-experimental-auto-review`（Auto 权限档逐工具复核）、`@deepseek-ai/dsh-experimental-forge-bundle`（worktree + 变更请求面板，适合并行改两个前端）。
- 技能：本仓库没有专属 skill；DSH 自身的问题用 `dsh-doc`，Windows 权限问题用 `diagnose-windows-sandbox-acl`。
