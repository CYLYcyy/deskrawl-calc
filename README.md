# Deskrawl 伤害计算器

Deskrawl（桌面破坏神 / Deskrawl Idle ARPG）的伤害实验室：回答"这一发打多少、为什么伤害低、装备/词条/天赋/宝石/仆从/符文/巅峰怎么取舍、全局怎么最优、铆定约束下怎么最优"。

一套引擎层（`engine/`：伤害/词条/符文/配装求解/桥接），三个消费者：浏览器单文件页（`dist/deskrawl-lab.html`）、Windows 桌面端（`desktop/`，WPF 壳 + WebView2 承载同一份网页）与可安装的 AI skill（`dist/skill/`）。三者共用同一份数值与算法，保证同一个数。

<!-- 数值版本：游戏 1.2.0（Steam 展示号，对应内部补丁 1.0.5 / SO dump buildid 27046220） -->

## 先读这个

**动手前先读 [`AGENTS.md`](<AGENTS.md>)。** 它是全仓唯一的结构性文档（结构/工作流入口）：这是干什么的、我该走哪条工作流、哪层依赖哪层、什么不该存在、命令怎么跑。系统会自动把它注入 AI 的上下文（所以它是"机器保证会被读到"的那一份）。任务相关的规格再按下面找：

| 文件 | 管什么 |
|---|---|
| `AGENTS.md` | 结构、工作流、作业纪律（唯一的结构性文档，系统自动注入） |
| `项目手册/01-游戏机制/` | 全部游戏机制、数值口径、证据等级、已知与未知边界——"游戏理解" |
| `项目手册/02-两个前端需求/` | web 与桌面端逐功能逐流程的目标态需求、用户故事、效果分镜图 |
| `truth/` | 事实定义：数值的唯一定义处 |
| `SKILL.md` | 对外交付的 skill 源（`dist/skill/` 是产物） |

两份手册各有两版：`原名.md` 给人读，`原名-AI执行版.md` 给 AI 读（命令式、机器可判定）。命中数值以 `truth/` 为准，命中结构与工作流以 `AGENTS.md` 为准。基线锚点是 git 标签 `milestone-project-handbook`（标签名稳定，不用 commit 哈希做锚点）。

## 仓库地图

```text
.
├── truth/                     结构化游戏机制真源（唯一可改的事实层）
│   ├── mechanics.json         机制标量入口（check-docs 门禁基准）
│   ├── claims.json            对账台账：每条结论 + 证据等级 + 落点
│   ├── unresolved.json        未决项（已知边界）
│   └── …                      地图/掉落/成长/敌人/技能周期/状态/基线等真源见目录
├── engine/                    计算核心（浏览器侧按 window 全局加载；`bridge.mjs` 为 Node ESM JSON-RPC 入口）
│   ├── data.js / affix.js / runes.js / minion-data.js   ← 数值数据层
│   ├── engine.js / solver.js / combo-solver.js          ← 伤害与配装算法（机制变了才改）
│   ├── store.js               配置存档：schema 校验 / 导入导出 / 分享链接
│   └── bridge.mjs             Node 侧桥：calc/allSkills 等 JSON-RPC + 存档/内存 → cfg（不含算法）
├── web/                       浏览器前端源码
│   ├── index.html / styles.css / src/…（结构见目录）
├── knowledge/                 生成物，禁止手改（由 truth + engine 生成）
│   ├── 01-…11-*.md / kb.json / kb-data.js
├── tools/                     全部生成 / 校验 / 视觉门禁脚本
│   ├── calc / invariants / reconcile / anchor-e2e / check-docs / build-kb / build-standalone …
│   └── visual/gate.mjs
├── dist/deskrawl-lab.html     单文件网页产物（由脚本生成，禁止手改）
├── dist/skill/                对外 skill 包（由 build-skill.mjs 生成）
├── desktop/                   WPF 壳 + WebView2，承载同一份网页产物（C# / .NET 8，Windows）
│   ├── ARCHITECTURE.md        架构与桥协议
│   └── README.md              构建与运行说明
├── 项目手册/                  机制全解、前端需求、核查与实测记录（+ 图）
├── SKILL.md                   仓库内认知协议（源）：口径红线、工具用法、改动纪律；对外 skill 包由 build-skill.mjs 生成
├── COVERAGE.md                机制覆盖报告（生成物）
└── VERIFICATION.md            真源对账报告（生成物）
```

数值真源在独立仓库 `Deskrawl-Reverse`（SO dump、伤害公式逆向、存档解密、内存读取）；本仓库只消费其结果，不改写。

## 快速开始

```bash
# 自检：验证引擎基线（从仓库根执行）
node tools/calc.mjs --check

# 网页：直接用浏览器打开单文件产物
#   dist/deskrawl-lab.html

# 命令行分析：见 SKILL.md
```

改过源码后重建两个前端（一个入口，可双击）：

```bat
build.cmd        # = node tools/flow.mjs build（网页单文件 + knowledge）+ desktop\build.cmd（WPF）
                 # 桌面端 = WPF 壳 + WebView2；缺 .NET 8 SDK 的机器只跳过桌面端；细节见 desktop/README.md
```

非 Windows 环境无法本地编译 WPF/截图，须如实标注未验收。

## 验证链（一条命令）

```bash
node tools/flow.mjs verify     # 改完代码必跑：全量门禁（会重建 VERIFICATION.md；数量看输出）
node tools/flow.mjs fresh      # 只判产物新鲜度（CI 用）
node tools/flow.mjs ship       # 提交前：build + verify + 生成物与 HEAD 逐字节比对
```

产物是否同步看 `flow ship` 的 `fresh` 行，**不看 `git status`**：build 会在同一秒重写生成物，git 的 stat 缓存因此失真，status 会报「M」而字节与 HEAD 完全相同。
提交格式、push 时机、红线等约定见 `AGENTS.md` §8。
