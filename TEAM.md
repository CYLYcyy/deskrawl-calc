# TEAM.md — 这个仓库的协作分工

产品目标见 `AGENTS.md`。这里只规定**谁负责什么、冲突谁来裁、活怎么流转**。

一句话：**决策层定方向，管理层定顺序，执行层动手，质量层把门，支持层供料**。lead（主代理）是集成者，不改别人的活，只改「接缝」。

## 一、角色

| 层 | 角色 | 一句话职责 | 产出物 | 能不能写产品代码 |
| --- | --- | --- | --- | --- |
| 决策 | **arch**（架构） | 该不该做、做成什么形状、选什么技术 | `ARCHITECTURE-DECISIONS.md` | 不能 |
| 管理 | **pm**（计划） | 先做什么、验收标准、谁做、做完了没有 | `WORKPLAN.md` | 不能 |
| 执行 | **eng-core**（引擎） | 数值、算法、乘区、DoT、桥协议 | `deskrawl-damage-lab/**`、`bridge.mjs`、`agent/tools/**` | 能，仅限自己地盘 |
| 执行 | **eng-desktop**（桌面） | WPF 页面、交互、排版、截图 | `src/Desktop/**` | 能，仅限自己地盘 |
| 质量 | **qa**（验证） | 验证链、口径红线、回归、截图基线 | `.workbuddy/reports/*.md` | 不能 |
| 支持 | **rev**（取证） | 从游戏数据里挖真值，别让人猜 | 取证报告 + 探针脚本 | 不能（只写 `.workbuddy/`） |
| 支持 | **docs**（文档） | 把做过的事写成人和 AI 都能用的说明 | `CONTRIBUTING.md`、`CHANGELOG.md`、`README.md`、`src/Desktop/ARCHITECTURE.md` | 只能写文档 |
| 集成 | **lead**（主代理） | 接缝、路由、提交、对外汇报 | 提交与 tag | 能，只改接缝 |

**接缝文件（只有 lead 能改）**：`MainWindow.xaml(.cs)`、`Services/LabSession.cs`、`DeskrawlLab.App.csproj`、`.github/workflows/verify.yml`、`AGENTS.md`。
别人要改接缝，**提请求**，不自己动。理由：这些文件每加一页/一个方法都要动，多人同时改必冲突。

## 二、边界（硬规则）

1. **算法只有一份**，在 `engine.js`。桌面端、桥、测试都不许实现计算，只许调用。
2. **数据只有一份**，在 `data.js`/`affix.js`/`runes.js`/`minion-data.js`。页面里不许出现数值常量（除了纯排版用的像素）。
3. **生成物不许手改**：`agent/knowledge/*.md`、`agent/kb.json`、`agent/kb-data.js`、根 `deskrawl-lab.html`。
4. **中文源码只用编辑器改字面量**，禁止 `Get-Content`/`Set-Content` 管道回写（PS 5.1 按 GBK 解码，会把文件写成乱码）。
5. **临时文件一律进 `.workbuddy/`**（已 gitignore）。
6. 每个执行角色**只提交自己的地盘**，不要 `git add -A`。

## 三、活怎么流转

```
用户 → lead 拆解
        ├─ 方向不清 / 有技术分歧 ──→ arch 出裁决（带备选与重评估条件）
        ├─ 真值不明（某数值到底多少）──→ rev 取证（SO dump 直出，附 pathid）
        ├─ 计划不明（先做哪个）──────→ pm 出任务卡（目标/验收/依赖/归属）
        ├─ 实现 ────────────────────→ eng-core / eng-desktop
        └─ 交付前 ──────────────────→ qa 跑验证链 + 红线审计，出报告
                                        └─ 打回：附「哪条验收没过 + 复现命令」
```

- **任务卡格式**（pm 产出，一行一张）：`[ID] 标题 | 归属 | 验收 | 依赖 | 状态`。
- **打回必须带证据**：命令 + 实际输出 + 期望输出。不许只说「不对」。
- **升级规则**：执行角色遇到「改哪都像对」的口径问题 → 找 rev；遇到「做不做」的问题 → 找 arch；遇到「先做哪个」→ 找 pm；三者都答不了 → 找 lead 并说明卡点。
- 角色之间可以直接 `send_message`，但**结论要抄送 lead**，否则集成时会漏。

## 四、验收口径（qa 用这张表）

| 项 | 命令 | 通过标准 |
| --- | --- | --- |
| 知识库同步 | `node deskrawl-damage-lab/agent/tools/build-kb.mjs` | 无报错，产物有变化才提交 |
| 单文件产物 | `node deskrawl-damage-lab/build-standalone.mjs` | 内联 10 个脚本 |
| 自检 | `node deskrawl-damage-lab/agent/tools/calc.mjs --check` | `selfCheck: PASS`，默认构筑 `dps 183541`（变了要说明原因） |
| 不变量 | `node deskrawl-damage-lab/agent/tools/invariants.mjs` | 全通过（当前 78 条） |
| 脆裂口径 | `node deskrawl-damage-lab/agent/tools/test-brittle.mjs` | 全通过 |
| 产物幂等 | 三个产物 SHA256 → 重跑生成 → 再取 SHA256 | 逐字节相同 |
| 桌面构建 | `cmd /c "src\Desktop\build.cmd"` | 0 警告 0 错误 |
| 桌面能跑 | `DeskrawlLab.exe --page=N --shot=x.png` | 出图、页面无异常、数字非 `NaN`/`0`（除真为 0） |
| 红线 | 人工读 | 单跳不含任何覆盖率；两口径不混用 |

## 五、当前在跑

见 `WORKPLAN.md` 的「进行中」一栏。任何角色开工前先读它，避免撞车。
