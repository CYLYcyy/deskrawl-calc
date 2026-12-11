# Deskrawl 伤害计算器

Deskrawl（桌面破坏神 / Deskrawl Idle ARPG）的伤害实验室：回答"这一发打多少、为什么伤害低、装备/词条/天赋/宝石/仆从/符文/巅峰怎么取舍、全局怎么最优、铆定约束下怎么最优"。

一套引擎（`engine.js`），两个前端：浏览器单文件页（`dist/deskrawl-lab.html`）与 Windows 桌面端（WPF，`desktop/`）。三者共用同一份数值与算法，保证同一个数。

<!-- 数值版本：游戏 1.2.0（Steam 展示号，对应内部补丁 1.0.5 / SO dump buildid 27046220） -->

## 先读这个

**动手前先读 [`项目手册/00-文档身份与权威链.md`](<项目手册/00-文档身份与权威链.md>)。** 这一页定义本项目的四层权威链——证据（`Deskrawl-Reverse`）→ 事实定义（`truth/`）→ 表述（`项目手册/` 与 `SKILL.md`）→ 可执行（`engine/`）→ 交付物（`dist/`、`desktop/`、`knowledge/`）——并说明每份文档的身份与冲突裁决顺序。无论是人接手还是 AI 干活，都先读它，再按任务读下面的手册：

| 文件 | 管什么 |
|---|---|
| `项目手册/00-文档身份与权威链.md` | 谁说了算：四层权威链、每份文档的身份与裁决顺序、三条红线 |
| `项目手册/编写守则.md` | 这套文档怎么写、怎么维护；整套手册的基线锚点 |
| `项目手册/01-游戏机制/` | 全部游戏机制、数值口径、证据等级、未决项——给 AI 提供"游戏理解" |
| `项目手册/02-两个前端需求/` | web 与桌面端逐功能逐流程的目标态需求、用户故事、效果分镜图 |
| `项目手册/03-AI工作约定/` | 红线、验证链、第0步铁律、Git 约定、多 agent 分工的收益边界 |

三份手册各有两版：`原名.md` 给人读，`原名-AI执行版.md` 给 AI 读（命令式、机器可判定）。命中数值以 `truth/` 为准，命中写法以 `编写守则` 为准，命中流程以 `03` 为准。基线锚点是 git 标签 `milestone-project-handbook`（标签名稳定，不用 commit 哈希做锚点）。

## 仓库地图

```text
.
├── truth/                     结构化游戏机制真源（唯一可改的事实层）
│   ├── mechanics.json         机制标量真源索引（check-docs 门禁基准）
│   ├── claims.json            对账台账：每条结论 + 证据等级 + 落点
│   ├── ability-pct/bosses/enemies.json + WIRING-GAPS.md
│   └── baseline-*.json        DPS 回归基线
├── engine/                    计算核心（运行时 JS，同目录按 window 全局加载）
│   ├── data.js / affix.js / runes.js / minion-data.js   ← 数值数据层
│   ├── engine.js / solver.js / combo-solver.js / *-worker.js  ← 算法（机制变了才改）
│   ├── store.js               配置存档：schema 校验 / 导入导出 / 分享链接
│   └── bridge.mjs             桌面端 JSON-RPC 薄桥（禁止写计算）
├── web/                       浏览器前端源码
│   ├── index.html / app.js
├── knowledge/                 生成物，禁止手改（由 truth + engine 生成）
│   ├── 01-…11-*.md / kb.json / kb-data.js
├── tools/                     全部生成 / 校验 / 视觉门禁脚本
│   ├── calc / invariants / reconcile / anchor-e2e / check-docs / build-kb / build-standalone …
│   └── visual/gate.mjs
├── dist/deskrawl-lab.html     单文件网页产物（由脚本生成，禁止手改）
├── desktop/                   WPF 桌面端（C# / .NET 8，Windows）
│   ├── ARCHITECTURE.md        架构与桥协议
│   └── README.md              构建与运行说明
├── 项目手册/                  人读规格与核查（机制 / 需求 / 协作约定 + 编写守则 + 图）
├── SKILL.md                   仓库内认知协议（源）：口径红线、工具用法、改动纪律；对外 skill 包由 build-skill.mjs 生成
├── README-lab.md              原 lab 目录手册留存
├── CHANGELOG.md               版本历史档案
├── COVERAGE.md                机制覆盖报告（生成物）
└── VERIFICATION.md            真源对账报告（生成物）
```

数值真源在独立仓库 `Deskrawl-Reverse`（1333 条 SO 实测 dump、伤害公式逆向、存档解密、内存读取）；本仓库只消费其结果，不改写。

## 快速开始

```bash
# 自检：验证引擎基线（从仓库根执行）
node tools/calc.mjs --check

# 网页：直接用浏览器打开单文件产物
#   dist/deskrawl-lab.html

# 命令行分析：见 SKILL.md
```

改过源码后重建产物：

```bash
node tools/build-kb.mjs         # 改了 truth 才需要
node tools/build-standalone.mjs             # 改了 web 源码才需要
node tools/build-skill.mjs      # 对外分发 skill 时才需要（源 SKILL.md → dist/skill/ 自包含包）
```

桌面端构建见 `desktop/README.md`（需要 Windows + .NET 8 SDK；非 Windows 环境无法本地编译/截图，须如实标注未验收）。

## 验证链（改完必跑，顺序固定，从仓库根执行）

```bash
node tools/build-kb.mjs
node tools/build-standalone.mjs
node tools/calc.mjs --check
node tools/invariants.mjs
node tools/test-brittle.mjs
node tools/reconcile.mjs --write
node tools/ability-pct.mjs --check
node tools/check-handbook.mjs     # 改过项目手册/README/SKILL 必跑
```

产物同步用 SHA256 幂等判定，不用 `git diff --exit-code`。数值红线、提交格式、push 时机、多 agent 分工边界等约定，全部以 `项目手册/03-AI工作约定/` 为准。
