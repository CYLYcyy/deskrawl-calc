# Deskrawl 伤害计算器

**Deskrawl（桌面破坏神 / Deskrawl Idle ARPG）的构筑实验室。** 把游戏里的伤害与成长机制逆向成可复算的数字，回答三件事：**这一套打多少、为什么低、怎么改能更高。**

一套引擎（`engine/`），三个交付形态：浏览器单文件页（`dist/deskrawl-lab.html`）、Windows 桌面端（`desktop/`，WPF 壳 + WebView2 承载同一份网页）与可安装的 AI skill（`dist/skill/`）。三者共用同一份数值与算法，保证同一个数。

<!-- 数值版本：2026-12-31 补丁（Steam buildid 27797180；程序集指纹与真源见 engine/data.js 的 VERSION） -->

## 能做什么

围绕「方案中心 · 当前构筑」有**五个平级能力域**，任意进出、无强制顺序：

| 能力域 | 回答的问题 |
|---|---|
| 诊断台 | 现在这套打多少、卡在哪、下一步往哪使劲（期望秒伤、伤害构成、技能 / 状态 / 法力三轴、瓶颈卡、提升方向） |
| 取舍台 | 换装备 / 词条 / 符文 / 仆从，哪个更赚 |
| 配点台 | 天赋、技能、符文槽、镶孔怎么点 |
| **最优台** | 全局最优、锁系统 / 锁节点后的最优（技能、装备含词条、宝石、仆从、天赋、符文六大系统 + 约束清单） |
| 验算台 | 这一发 / 这一跳到底怎么算的 |

- **方案中心**：全字段手输与本地方案库（技能 4 槽与等级、天赋 70 点、装备 12 件与 4 主 1 副词条、宝石、符文、仆从、传奇），场景随方案保存；桌面端另可只读导入游戏内存 / 存档。
- **约束最优化**：整系统锁定或节点级铆定；约束清单可拖拽、求解前检查可行性（同排互斥、戒指容量、点数预算）；结果给「起始 → 优化后 → 提升%」、轮次日志、逐系统 / 逐件贡献、目标场景、可复现信息与对比归因，一键应用并撤销。
- **诚实的边界**：数字是按当前引擎与真源算出的期望 / 周期值，不是逐帧手操模拟；未验证的机制不落公式，列在 `truth/unresolved.json`；求解器是黑盒近似（非严格全局最优）；桌面端仅 Windows。详见 [`项目手册/核查/交接/HANDOFF-当前.md`](<项目手册/核查/交接/HANDOFF-当前.md>)。

![诊断台设计分镜（02 需求图，非运行截图）](<项目手册/02-两个前端需求/图/web-诊断台-总览.webp>)

## 先读这个

**动手前先读 [`AGENTS.md`](<AGENTS.md>)。** 它是全仓唯一的结构性文档（结构 / 工作流入口）：这个仓库想做什么、现在能做什么、怎么分层、我该走哪条工作流、什么不该存在、命令怎么跑。系统会自动把它注入 AI 的上下文（所以它是"机器保证会被读到"的那一份）。任务相关的规格再按下面找：

| 文件 | 管什么 |
|---|---|
| [`AGENTS.md`](<AGENTS.md>) | 结构、工作流、作业纪律（唯一的结构性文档，系统自动注入） |
| [`项目手册/01-游戏机制/`](<项目手册/01-游戏机制/>) | 全部游戏机制、数值口径、证据等级、已知与未知边界——"游戏理解" |
| [`项目手册/02-两个前端需求/`](<项目手册/02-两个前端需求/>) | web 与桌面端逐功能逐流程的目标态需求、用户故事、效果分镜图 |
| [`truth/`](<truth/>) | 事实定义：数值的唯一定义处 |
| [`SKILL.md`](<SKILL.md>) | 对外交付的 skill 源（`dist/skill/` 是产物） |

两份手册各有两版：`原名.md` 给人读，`原名-AI执行版.md` 给 AI 读（命令式、机器可判定）。命中数值以 `truth/` 为准，命中结构与工作流以 `AGENTS.md` 为准。基线锚点是 git 标签 `milestone-project-handbook`（标签名稳定，不用 commit 哈希做锚点）。

## 仓库地图

```text
.
├── AGENTS.md                   结构一页（唯一结构性文档；系统自动注入）
├── truth/                      游戏机制真源（唯一可改的事实层）
│   ├── mechanics.json          机制标量入口（data.js 投影基准）
│   ├── claims.json             对账台账：每条结论 + 证据等级 + 落点
│   ├── unresolved.json         未决项（已知边界）
│   └── …                       地图 / 掉落 / 成长 / 敌人 / 技能周期 / 状态 / 基线等
├── engine/                     计算核心与最优化（浏览器侧按 window 全局加载；bridge.mjs 为 Node ESM 入口）
│   ├── data.js / affix.js / runes.js / minion-data.js   表数据层
│   ├── engine.js               伤害与周期模拟
│   ├── solver.js               天赋页黑盒最优
│   ├── combo-solver.js         六系统（技能/装备/宝石/仆从/天赋/符文）约束最优化
│   ├── store.js                配置存档：schema 校验 / 导入导出 / 分享链接
│   └── bridge.mjs              Node 侧桥：calc / allSkills 等 JSON-RPC + 存档 / 内存 → cfg（不含算法）
├── web/                        浏览器前端源码（方案中心 + 五域）
├── desktop/                    Windows 桌面端：WPF 壳 + WebView2 承载同一份网页
│   ├── ARCHITECTURE.md         架构与桥协议
│   └── README.md               构建与运行说明
├── dist/                       产品产物（生成物，禁止手改）
│   ├── deskrawl-lab.html       单文件网页
│   └── skill/                  对外 AI skill 包（由 build-skill.mjs 生成）
├── knowledge/                  机制知识库（生成物：md + kb.json + kb-data.js）
├── tools/                      全部生成 / 校验 / 视觉门禁脚本（唯一入口 tools/flow.mjs）
├── 项目手册/                  01 机制全解 · 02 前端需求（含设计分镜图）· 核查（证据 / 决策 / 交接）
├── SKILL.md                    对外 skill 源（仓库内认知协议）
├── COVERAGE.md / VERIFICATION.md   生成报告（生成物）
├── build.cmd                   两前端一键构建
└── .github/workflows/verify.yml    CI：flow build + verify + fresh
```

数值与证据的上游在独立仓库 `Deskrawl-Reverse`（SO dump、反汇编、存档解密、内存读取）；游戏内实测采集在 `DeskrawlProbe`。本仓库只消费它们的结果，不改写。

## 快速开始

```bash
# 自检：验证引擎基线（从仓库根执行）
node tools/calc.mjs --check

# 网页：直接用浏览器打开单文件产物
#   dist/deskrawl-lab.html

# 命令行分析 / 给 AI 安装 skill：见 SKILL.md 与 dist/skill/
```

改过源码后重建两个前端（一个入口，可双击）：

```bat
build.cmd        # = node tools/flow.mjs build（网页单文件 + knowledge）+ desktop\build.cmd（WPF）
                 # 桌面端 = WPF 壳 + WebView2；缺 .NET 8 SDK 的机器只跳过桌面端；细节见 desktop/README.md
```

非 Windows 环境无法本地编译 WPF/截图，须如实标注未验收。桌面端构建需要 .NET 8 SDK，运行需要 WebView2 Runtime。

## 相关仓库

| 仓库 | 是什么 |
|---|---|
| `Deskrawl-Reverse` | 数值逆向与证据来源：SO dump、完整伤害公式、1333 条静态数值、装备词条规则、存档加解密、内存快照 |
| `DeskrawlProbe` | 只读游戏内探针（BepInEx）：角色读数卡片、受击原始参数与资源变化归档，供对拍与实测回流 |
| `Deskrawl-Kernel`（在建） | 按游戏原代码逐函数 1:1 重实现的下一代计算核心。完成后伤害计算链的知识与实现迁入 Kernel，本仓聚焦链外游戏理解、需求契约、最优化与三端交付（见 AGENTS.md §3.2） |
| `DeskrawlQoL` | 非官方 QoL 插件（DPS 面板 / 金币经验统计），与本仓无代码依赖 |

## 验证链（一条命令）

```bash
node tools/flow.mjs verify     # 改完代码必跑：全量门禁（会重建 VERIFICATION.md；数量看输出）
node tools/flow.mjs fresh      # 只判产物新鲜度（CI 用）
node tools/flow.mjs ship       # 提交前：build + verify + 生成物与 HEAD 逐字节比对
```

产物是否同步看 `flow ship` 的 `fresh` 行，**不看 `git status`**：build 会在同一秒重写生成物，git 的 stat 缓存因此失真，status 会报「M」而字节与 HEAD 完全相同（racy stat，不是真改动）。
提交格式、push 时机、红线等约定见 `AGENTS.md` §8。
