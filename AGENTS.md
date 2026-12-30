# Deskrawl 数值仓库 · 结构一页

> 这是本仓库唯一的结构性文档（系统会自动把它注入 AI 的上下文）。
> 它回答：这是干什么的、我该走哪条工作流、哪层依赖哪层、什么不该存在。
> 不含数值（数值定义在 `truth/`），不含口径（口径在 01），不含需求（需求在 02）。
> 状态：草案。

## 0. 进来先定位：我在哪条工作流

| 工作流 | 入口 | 产物 | 红线 | 验收命令 |
|---|---|---|---|---|
| 机制挖掘 / 校正 | `Deskrawl-Reverse` 的证据 | `truth/*.json` + 01 | 实测与反汇编结论**只能**落成 `claims.json` 的 evidence 或 `unresolved.json` 条目 | `flow ingest` → `flow verify` |
| 引擎与门禁改动 | `engine/` `tools/` | 确定性数字 | 机制标量只改 `truth/mechanics.json` 后 `flow build`（data.js 投影块勿手改）；其余新事实先进 `truth/` | `flow verify` |
| 网页前端 | `web/` | `dist/deskrawl-lab.html` | 只经 `engine/` 拿数，不解析 01 散文 | `flow build`（+ `flow visual`） |
| 桌面端 | `desktop/` | WPF 壳 + WebView2 承载同源网页 | 页面与 web 是同一份 `dist/deskrawl-lab.html`；原生只读采集经 `bridge.mjs` 出 cfg，C# 与 bridge 都不实现算法 | `build.cmd`（根目录）· `desktop\build.cmd` · `--shot` · `flow verify`（`verify:desktop-assets` 守素材接线与构建脚本） |
| 02 需求写作 | 02 两份 | 需求与分镜 | **手艺活，不门禁化**（见 §6） | 人工评审 |
| 回答玩家 / 分发 | `SKILL.md` | `dist/skill/` | 包内必须自洽（不依赖仓库 cwd） | `flow build`（生成时真跑 calc/invariants）· `verify:skill-package` |

## 1. 这是什么

对《Deskrawl》伤害与成长机制的**逆向理解**（L0），把它翻译成**界面与需求的契约**（02），
再变成可复现数字的**引擎**（L1），最后由**三个独立工具**消费（L2：网页、桌面端、可安装的 AI skill）。

## 2. 三层，加一条转译

| 层 | 产出 | 唯一形态 | 验收标准 |
|---|---|---|---|
| **L0 机制全理解** | 这游戏怎么算的，以及**哪里还不确定** | `truth/*.json`（机器）+ 01 机制全解（人读） | 每条机制要么「有值 + 证据等级」，要么在 `truth/unresolved.json`；**不允许第三种状态** |
| **02 转译** | 机制 → 界面该长什么样 | 02 需求（人读）+ 02-AI（执行） | 每一跳都能指出它依赖 01 的哪条口径；手艺活，靠判断不靠门禁 |
| **L1 生成与计算** | 把 L0 变成确定性数字 | `engine/` + `tools/` | 同一 L0 输入 → 同一数字；重跑一致 |
| **L2 三个消费者** | 网页 / 桌面 / skill | `web/` `desktop/` `dist/skill/` | 装上就能用；三端数字一致 |

**流水线里没有"平级文档"。** 01 对逆向是产物、对 02 是源；02 对 01 是产物、对前端是契约。
"既是源又是产物"不是矛盾，是任何中间节点的正常身份。

**四条契约**（本仓库的规则都长这样，不再有散文条款）：

1. L2 只能通过 L1 的接口拿数，**不得解析 01 的散文**。
2. L1 只能从 `truth/*.json` 读事实，**不得解析 01 的散文**。
3. L0 的散文不承担断言职责：写数值必须引用 `truth` 的 id；要被机器检查的只能存在于 json。
4. 02 是唯一允许"只有一份、没有门禁"的规范——因为它的对错是手艺判断，机器守不住（见 §6）。

### 与 Kernel 的分工（目标态；Kernel 完成后执行，现在不动结构）

`Deskrawl-Kernel` 正在把伤害计算层按游戏代码 1:1 重实现。它完成后，本仓与它的边界按"能不能算"划，不按文件类型划：

- **Kernel = 一切要算的**：属性账本、出手 `wl` / 受击 `bqa`、状态行为、DOT / 引爆 / 处决 / 荆棘 / 仆从，以及让公式跑起来的战斗时序（GCD / 施法锁 / 自动施放循环 / 资源 / 目标几何 / 状态叠层与到期）。伤害链的机制知识、数值、证据与未决项归 Kernel；本仓对这部分只留指针，不再维护第二份公式全解。
- **本仓 = 一切不用算的 + 消费**：伤害链之外的游戏理解（敌人 / 关卡 / 掉落与经验 / 成长 / 装备与词条池 / 玩法循环）、02 需求与口径契约、最优化求解、三端交付；展示性表数据（名称 / 图标 / 文案）仍是本仓的 UI 资源。
- **迁移在 Kernel 完成后**：`truth/` 与 01 里伤害链相关的条目迁走或标废止，只留对拍快照；在此之前按现行动线维护，不提前拆。

## 3. 数据流

```
Deskrawl-Reverse（外部仓，字节级真相）
        │ 抽取 · 反汇编 · 内存实测
        ▼
L0  truth/ + 01 机制全解        ← 认知账本：已知（值+证据等级）/ 未知（unresolved）
        │ 转译（机制 → 界面契约）
        ▼
02  前端需求（人读 + AI 执行）   ← 对上游是产物，对下游是源
        │ 落地
        ▼
L1  engine/ + tools/             ← data.js（表数据）· engine.js · affix · runes · minion-data · solver/combo-solver · store · bridge（桌面 cfg 桥接）
        │
        ▼
L2  web/ → dist/deskrawl-lab.html 单文件
    desktop/ → WPF 壳 + WebView2（同源单文件），原生采集经 bridge.mjs 出 cfg
    dist/skill/ → SKILL.md + tools + engine + truth + knowledge
```

## 4. 三个结构性张力（当前实际拓扑的三处错位）

**① L1 里藏着 L0（已收口）。** 曾几何时 `engine/data.js` 是机制标量的**第二处手写定义**，
`truth/mechanics.json` 靠 `check-docs` 双向对拍防漂移——是双写，且曾漏挂 caps 5 项。
现在机制标量（caps / 状态 / 等级 / 周期 / 浮动 / 巅峰，逐项见 `truth/mechanics.json`）由 `tools/build-mechanics.mjs`
从 `truth/mechanics.json` **投影生成**到 `engine/data.js` 的 `GENERATED:mechanics` 块，
`MECHANICS` 引用 `MV.*`，语义字段仍手写。`verify:mechanics --check` 守住"产物不得手改"，
`check-docs` 退回只守手册层。**唯一可编辑定义 = truth，data.js 是产物。** data.js 的技能倍率/
传奇/仆从等表数据仍是手写（非标量双写），由各自门禁对拍 SO 真源：它们没有同构、可机械投影的真源，
强行生成会丢人工语义（见 `项目手册/核查/决策/表数据生成化边界.md`）。

**② skill 定位（已收口）。** 曾经的缺陷是：源 `SKILL.md` 带着仓库维护段（`build-kb` / `build-standalone`）
被原样打进产物，装到别人机器上必断。现在 `tools/build-skill.mjs` 会把该段换成**只依赖包内路径的命令**（条数看生成器输出），
并在生成时**真跑** `calc --check` 与 `invariants`（cwd = 包根）；`tools/check-skill-package.mjs` 守「产物无仓库维护段、
引用的工具都在包内」。生成器与前端不进包——重建回仓库跑 `flow build`。

**③ 认知账本没进生成链。** 01 的人读版与 AI 执行版双写、靠人工同步；
它既不是纯源头也不是纯产物。

**共同根因**：目录按「文件类型」分层，但数据依赖是「真源 → 处理 → 产出」的**流向型**，两者错位。

## 5. 正反馈环（本项目靠什么变对）

```
源头更对 ──► 前端更准 ──► 前端更准越能暴露源头的错 ──► 源头更对
   ▲                                                       │
   └───────── 证据回流（唯一窄通道）◄──────────────────────┘
```

- 正向：L0 准 → L1 算得对 → L2 数字对。
- 反向：L2 的实机对拍 / 实测结果**回流为证据**，用来推翻 L0。
- **反向流只有一条窄通道**：实测结论写进 `truth/claims.json` 的 `evidence`，或新增
  `unresolved.json` 条目；**不得直接改散文说服自己**。
- 实例：33 级怒拳锚点（`tools/anchor-e2e.mjs`）用实测区间同时验掉三个假说，
  把「暴击 ×1.5」改成「×2.5」。

**02 的输入标准**：源头处于「当前已被实测 / 对拍 / 反汇编验证过的最对状态」，
不是「已经穷尽全对」。后者是死循环——证明全对只能靠这个环自己转出来。

## 6. 什么不该存在

新东西进仓库前，三问必答：**属于哪层？消费者是谁？验收命令是什么？** 答不上任一，不进。

**能进系统的进系统（不会忘），进不了系统的只留一份（不双写）。**
02 的交互规矩机器守不住，所以它只能是**一份**——三端各写一份就是上一次 16 处偏离的复发。

已知不合法的几类：死目录与旧构建残留、入库的生成物（除产品分发包）、
只为让门禁跑通而存在的文档、给维护者看却不承载任何断言的散文。

## 7. 工作流命令（唯一入口）

两个**前端**的构建按钮：仓库根目录 `build.cmd`（双击或命令行）。它跑 `flow build`（网页单文件 + knowledge）
再调 `desktop\build.cmd`（WPF 壳 + WebView2）；缺 .NET 8 SDK 的机器只跳过桌面端并以 0 退出。
`desktop\*.cmd` 必须保持 CRLF（`cmd.exe` 按字节偏移跳转，LF-only 会在 goto 里错位——`verify:desktop-assets` 守这条）。

```bash
node tools/flow.mjs verify   # 改完代码必跑：全量门禁（会重建 VERIFICATION.md；数量与耗时以输出为准）
node tools/flow.mjs build    # engine/ 或 truth/ 改动后重建 knowledge/ 与 dist/
node tools/flow.mjs ingest   # 逆向仓更新后从 SO dump 重抽 truth/（需 Deskrawl-Reverse）
node tools/flow.mjs ship     # 提交前：build + verify + 生成物与 HEAD 逐字节比对
node tools/flow.mjs fresh    # 只判产物新鲜度（CI 用；内容哈希，不靠 git status）
node tools/flow.mjs visual   # 设计图视觉回归（需 Chrome，默认不进 verify）
```

单跑一项：`node tools/flow.mjs verify --only=verify:docs`（C 类文档聚合在 `verify:docs-all`，
单跑仍可用 `--only=verify:docs` 等原 id）。
为什么不是一堆命令：顺序、失败即停、产物是否同步都在 `tools/flow.mjs` 里，人只记一个入口。
轻量文本门禁默认由 `verify:docs-all` 一次调度，逐条语义不变，只省去重复的进程启动开销。

**产物是否同步看 `flow fresh` / `flow ship` 的 `fresh` 行，不看 `git status`**——build 会在同一秒重写生成物，
git 的 stat 缓存因此失真，status 报「M」而字节与 HEAD 完全相同（racy stat，不是真改动）。
CI 已统一走 `flow fresh`，不再用 `git status --porcelain` 兜底。

## 8. 作业纪律（只有这几条是硬的）

- 提交：`type(scope): 描述`（中文，写清改了什么 / 为什么 / 怎么验）；做完一小块就提交；**默认不 push**，等明确指令。
- 禁手改生成物：`knowledge/`、`dist/`、`VERIFICATION.md`、`COVERAGE.md` 只由 `flow build` 产出。
- 同一信息不得有两个可写入口。改数据模型，不加同步代码。
- 桌面端：`bridge.mjs` 与 C# 不实现算法；桌面壳改动以「能编译 + 能截图 + 算数与 web / `calc` 对得上」为准，缺一即未完成。
- 不确定不写成结论：要么给出真源路径（truth/ 条目或 RVA），要么标红进 `truth/unresolved.json`。
- **文档只写两类数字**：① 带真源出处的机制结论（`×2.5`、`399.87`、cap `85%`…它们是事实本身）；② 指向真源的指针（路径 / 章节 / 工具名 / "看输出"）。**禁止第三类——关于"当前有多少"的过程元数字**（门禁条数、命令条数、测试项数、dps 基线、耗时、标量项数）：它们一写就过期，要写就写"去哪查"。**永不过期靠写作纪律，不靠事后门禁**——门禁守结果，文档是过程，拿门禁守门禁永远追不完。
- 临时探针 / 日志 / 截图放 `.audit/`（gitignore），不进产品目录。
- 交接写进 `项目手册/核查/`（按日期 + 主题一页）：做了什么、验证链基线、未决项、下一步。
- 软契约到此为止：AI 执行版的 C 口径 / G 门禁 / 自检清单靠 AI 读后遵守，硬化成机器断言才可靠；它们是稳定口径与禁令，不是会变的量。**不再为已根治的旧值新增禁令条目**（禁令留着只会让清单膨胀，历史在 git log）；新增规则先问"能否硬化"，不能则默认不加。

## 9. 仓库里还有哪些文件

| 文件 | 身份 |
|---|---|
| `AGENTS.md`（本页） | 结构、工作流、纪律。系统自动注入 |
| `项目手册/01-游戏机制/` | 机制全解（散文面，人读 + AI 执行版）+ `01-机制索引.md`（生成物：知道什么 / 还不知道什么） |
| `项目手册/02-两个前端需求/` | 前端需求（对 01 是产物，对前端是源） |
| `项目手册/核查/` | 审计与实测记录（历史台账，不作真源），按职责分三目录，见下表 |
| `truth/` | 事实定义 |
| `engine/` + `tools/` | 可执行层 |
| `SKILL.md` | 对外交付的 skill 源（产物在 `dist/skill/`） |
| `COVERAGE.md` / `VERIFICATION.md` | 生成报告（变更历史看 `git log`） |

`项目手册/核查/` 子目录（按职责检索，不当时间线流水读）：

| 子目录 | 职责 / 什么时候读 |
|---|---|
| `证据/` | 数值与机制的**第一手出处**（反汇编、实测锚点 A01、角色实读、存档原始数据、Lv70 复核）。质疑"这数怎么来的"时读；`check-ai-doc` 递归读它做数值溯源 |
| `决策/` | **当初为什么这么定**（不拆仓、表数据生成化边界、内存读取与玻璃砖选型）。争议"为什么这样设计"时读；结论以 01/truth 与落地代码为准 |
| `交接/` | `HANDOFF-当前.md`：开工时读"做到哪、下一步"；旧 HANDOFF 已删，历史在 `git log` |
