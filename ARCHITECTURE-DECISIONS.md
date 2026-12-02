# 桌面端架构决策（ARCHITECTURE-DECISIONS）

> 适用对象：Deskrawl 伤害计算器的 WPF 桌面端与它的引擎桥。
> 事实基线：2026-12-02，HEAD `22de55a`，另有并行未提交改动（见 §4 风险 5）。
> 本文件只做裁决，不写实现。凡标「现状」的，都能在仓库里落到具体文件与行号。
> 证据等级沿用 `AGENTS.md:76`：官方 > 游戏本体逆向（SO 直出）> 社区数据库 > 推断 > 查不到。

**一句话结论**：桌面端是**壳**，不是第二个计算器。所有数字只有一个出口——`engine.js` 的
`singleShot`/`singleShotAll`，桌面只能通过 `bridge.mjs` 的 stdio JSON-RPC 去要。
围绕这条线，其余选择（WPF、code-behind、JSON 文件、单文件发布）都是从「别让第二份实现长出来」倒推的。

---

## 1. 目录与工程结构决策

### 1.1 现状盘点（先看清已经在跑什么）

| 层 | 实物 | 规模 | 职责 | 硬约束 |
| --- | --- | --- | --- | --- |
| 数值真源 | `deskrawl-damage-lab/data.js`、`affix.js`、`runes.js`、`minion-data.js` | — | 唯一数据 | 改数值只改这里（`AGENTS.md:20-23`） |
| 算法 | `deskrawl-damage-lab/engine.js` | 1779 行 | 唯一算法 | 单跳唯一落点 `singleShot`（`AGENTS.md:24`） |
| 桥 | `deskrawl-damage-lab/bridge.mjs` | 513 行 | stdio JSON-RPC 薄封装 | 不许写计算（`AGENTS.md:25`） |
| 桌面壳 | `src/Desktop/DeskrawlLab.App/` | 单工程，net8.0-windows | 页面与交互 | 不许实现算法（`AGENTS.md:25`、`src/Desktop/ARCHITECTURE.md:9-16`） |
| 进程客户端 | `Services/CoreClient.cs` | 136 行 | 起 node、串行收发、超时/退出 | 只搬 JSON（`:103-129`） |
| 共享会话 | `Services/LabSession.cs` | 约 170 行 | 一份构筑、一次 `ToParams()` | `Extras` 是 `Dictionary<string,object?>`（`:32`） |
| 存档 | `Services/SaveReader.cs` | 125 行 | DDS2 头 + HMAC + AES | 固定口令（`:25`），只解不猜 |
| 构筑存档 | `Services/BuildStore.cs` | 227 行 | `%APPDATA%\DeskrawlLab\builds.json` | 原子写、深拷贝（`:121-123`、`:225-226`） |
| 页面 | `Views/` 8 个 xaml + 8 个 cs | 约 2900 行 | 单跳/全技能/装备/符文/关于 | 装备页最大 761 行 |
| 构建 | `src/Desktop/build.cmd`、`run.cmd`、`publish.cmd` | — | 构建/启动/发布 | 无 npm、无前端构建（`src/Desktop/README.md:13-17`） |
| CI | `.github/workflows/verify.yml` | 151 行 | JS 回归 + 桌面**静态**校验 | 不装 .NET SDK（`:75-108`） |

现状里最刺眼的三处结构问题：

1. **加一页要改 4–6 处**：导航 XAML（`MainWindow.xaml:27-31`）、页面字段与实例化（`MainWindow.xaml.cs:14-20`、`30-57`）、
   `Checked` 绑定（`:59-63`）、`ShowPage` 的 switch 与回设（`:102-118`）、`--page` 白名单（`:120-130`）。
   并行分支里 `TalentView.xaml.cs` 已经写好却**还没接线**，就是这个成本的现成代价。
2. **共享状态是字符串键**：`LabSession.Extras`（`:32`）加上一条魔法规则
   `if (key == "gearBuild" && value != null) Extras.Remove("gearPanel");`（`:40`），
   下游 `BuildStore` 再用 `is GearBuildDto` / `is JsonElement` 逐个探测（`BuildStore.cs:171-180`）。
   类型信息在传递中被擦掉，谁都能往里塞，谁也不知道塞了什么。
3. **UI 里长出了第二份公式**：`RunesView.xaml.cs:183` 算 `Base + (level-1)*Per`，
   `:191` 算 `a.Levels + level/3`；而引擎真正的入口是 `engine.js:345` 的 `RD.applyRunes(cfg, s)`。
   现在两边**碰巧**一致，但没有任何机制保证下次也一致。

### 1.2 目标目录树

```text
C:\Code\deskrawl-damage-calc-beta\
├─ AGENTS.md                        # 规则（接缝文件，只有 lead 改）
├─ CONTRIBUTING.md  SKILL.md  TEAM.md
├─ ARCHITECTURE-DECISIONS.md        # 本文件
├─ deskrawl-damage-lab\             # 数值/算法/桥，唯一真源
│  ├─ data.js  affix.js  runes.js  minion-data.js
│  ├─ engine.js  solver.js  combo-solver.js
│  ├─ bridge.mjs                    # 只做协议与参数整形
│  ├─ build-standalone.mjs
│  ├─ agent\tools\                  # 现有回归：calc / invariants / test-brittle / baseline
│  └─ tests\                        # 【新增】桥契约测试，node:test，零依赖
│     └─ bridge-contract.test.mjs
├─ src\Desktop\
│  ├─ DeskrawlLab.sln               # 仍然只有一个工程
│  ├─ build.cmd  run.cmd  publish.cmd
│  └─ DeskrawlLab.App\
│     ├─ App.xaml(.cs)              # 进程级日志、--save-test、异常兜底
│     ├─ MainWindow.xaml(.cs)       # 壳：路由表 + 导航（接缝文件）
│     ├─ Models\                    # Dto / GearDto / RuneDto / TalentDto / BuildState / Json
│     ├─ Services\                  # CoreClient / LabSession / SaveReader / BuildStore
│     └─ Views\                     # 6 个页面 + ImportDialog / NameDialog
├─ .github\workflows\verify.yml     # 唯一 CI
└─ .workbuddy\                      # 临时物（gitignore）
```

与现状的差异只有三处，**都是加文件，不是换架构**：`deskrawl-damage-lab/tests/`、
`Models/BuildState.cs`、`Views/TalentView`（已有，待接线）。

### 1.3 五个具体裁决

#### 裁决 A：桥客户端**不**抽独立类库

| 方案 | 代价 | 收益 | 结论 |
| --- | --- | --- | --- |
| 抽 `DeskrawlLab.Core`（`Process` + 协议 + DTO） | 改 sln、改 csproj、CI 静态校验全要跟着改；多一个要维护的接缝 | 可在无 GUI 下单测 | **现在不做** |
| 保持 `DeskrawlLab.App/Services/CoreClient.cs` | 单工程、单 exe、零配置 | 只能整进程启动来测 | **选这个** |

理由不是「以后再说」，而是**现在抽出来没有第二个消费者**：`CoreClient` 只有 `LabSession` 一个调用方
（`LabSession.cs:67-101`），抽库等于给一个类造一层 csproj。MAA 那种「C++ 核心 + C# 外壳 + 绑定层」
是因为核心是原生库、有 dyld/P-Invoke 边界；我们的核心是一个 node 进程，边界就是两根管道，
再多包一层只会得到**空壳层**。

抽库的触发条件（满足任意一条再动）：出现第二个消费者（CLI、QA 批量跑分、Web 预览）；
`CoreClient.cs` 超过 400 行；需要在不启动 WPF 的情况下做协议级压测。

#### 裁决 B：`tests/` 放哪——三层，不许有第四层

| 层 | 位置 | 跑什么 | 何时建 |
| --- | --- | --- | --- |
| 数值回归（已有） | `deskrawl-damage-lab/agent/tools/` | `calc.mjs --check`、`invariants.mjs`、`test-brittle.mjs` | 已存在，不动 |
| 桥契约（新增） | `deskrawl-damage-lab/tests/` | `node --test`：ready 首行、`cfgFromSave` 形状、`calc` 信封、非法方法 | M2 |
| 桌面单测（暂不建） | `src/Desktop/DeskrawlLab.Tests/` | xUnit 测 `SaveReader`/`BuildStore` | 等 CI 能装 .NET SDK（M4 之后） |

**仓库根目录不建 `tests/`**。根目录现在连 `README.md` 都没有（`AGENTS.md:27` 提到但仓库里不存在），
再加一个顶层目录只会让「测试在哪跑」变成第二个需要解释的问题。`package.json` 也不建——
一旦有了 `package.json`，`npm test` 就会成为事实上的第二套入口，而现有回归是 `node xxx.mjs` 直接跑。

#### 裁决 C：打包与 CI 各只有一个入口

- 打包：`src/Desktop/publish.cmd`（`:12` 已用 `-r win-x64 --self-contained true -p:PublishSingleFile=true`，
  `:21-27` 把 PATH 上的 `node.exe` 拷进 `core\`）。**它就是唯一发布入口**，不再写第二个 PowerShell 版本。
- CI：`.github/workflows/verify.yml` 是唯一工作流。它今天**不编译桌面端**（`:75-108` 只是文件存在性与
  csproj 文本校验），这是刻意的：装 .NET SDK 会让每次 PR 多 1–2 分钟，而桌面端真正的验收是
  「界面数字 == 引擎数字」，那要靠 `--save-test` 和 `--shot`，不是 `dotnet build` 通过。
  M4 才新增一个 `windows-latest` 的 `desktop-build` job，且用路径过滤，只在 `src/Desktop/**` 变动时跑。

#### 裁决 D：对照 MAA——学四条，不学四条

MAA 的形态（C++ 核心 `MaaCore` + C# WPF 外壳 + 绑定层 + 集成测试）是**外部参照，未在本次核对源码，
证据等级：推断**。我们能学的只有结构原则，不能学它的分层数量。

| 学 | 具体怎么落到我们这 | 理由 |
| --- | --- | --- |
| 核心自报版本 | `bridge.mjs:528` 的 `ready` 行带 `D.VERSION.game`，界面「关于」显示（`AboutView.xaml.cs:11-19`） | 壳与核心版本错配是最难查的故障 |
| 核心/外壳单向依赖 | 壳 → 桥 → 引擎，箭头不回头（§1.4） | 反向依赖一出现，算法就会开始往 C# 渗 |
| 结构化日志 + 崩溃兜底 | `App.xaml.cs:18-35` 的日志落点、`:39-47` 的三个异常钩子 | GUI 崩了没有控制台，日志是唯一现场 |
| 自包含发布 | `publish.cmd:12` 单文件 + 内附 node | 用户机器不保证有 .NET 与 Node |

| 不学 | 为什么不学 |
| --- | --- |
| 独立核心类库 + 绑定层 | 我们核心是 node 进程，绑定层就是 JSON，再包一层是空壳 |
| P/Invoke / 原生互操作 | 没有原生依赖；引入即多一个 ABI 风险 |
| 全量 MVVM 框架 + DI 容器 | 6 个页面、1 个开发者；收益在绑定层，而我们的风险在数值层 |
| 多仓库/多解决方案拆分 | 单 exe、单 CI 是当前最大的交付优势，拆开只会增加发版步骤 |

#### 裁决 E：现在**不该建**的目录

| 不该建 | 建了会怎样 | 什么时候才建 |
| --- | --- | --- |
| 根 `tests/` | 与 `agent/tools/`、`deskrawl-damage-lab/tests/` 三足鼎立，没人知道跑哪个 | 不建 |
| `src/Desktop/DeskrawlLab.Core/` | 一个只包 `Process.Start` 的工程 | 见裁决 A 触发条件 |
| `docs/` | 现有文档已经散在 `AGENTS.md`/`CONTRIBUTING.md`/`src/Desktop/ARCHITECTURE.md`，再加一层等于三份真相 | 出现面向玩家的长文手册时 |
| `deskrawl-damage-lab/web/` | 网页端就是根目录单文件 `deskrawl-lab.html`，构建脚本已固化 | 不建 |
| `plugins/`、`packages/` | 没有插件模型，先建目录等于先造隐喻 | 有第三方扩展需求时 |
| `.github/workflows/desktop.yml` | 第二个工作流会和 `verify.yml` 的必跑清单打架 | M4 用 `verify.yml` 内新 job 解决，不新建文件 |
| `assets/`、`i18n/` | 图标走 XAML 内联、文案目前只有中文 | 真要出多语言时 |

### 1.4 依赖方向（写进 code review 检查单）

```text
Views/*.xaml.cs ──▶ LabSession ──▶ CoreClient ──▶ bridge.mjs ──▶ engine.js
      │                  │                              │
      └── BuildStore ◀───┘（只做序列化，不算数）        └──▶ data/affix/runes
```

三条禁令：Views 不许 `using System.Diagnostics` 起进程；Services 不许出现伤害公式；
`bridge.mjs` 不许出现 `data.js` 之外的常数。

### 1.5 目录所有权与提交粒度

`TEAM.md:20-21` 已经划了接缝文件，但没写「一个提交装多少」。`AGENTS.md` §七 新增的
「做完一小块就提交」需要落到可执行的判据上，否则会因为「这算不算一小块」吵起来。

| 范围 | 所有者 | 谁可以改 | 一个提交装什么 | 完成判据 |
| --- | --- | --- | --- | --- |
| `deskrawl-damage-lab/*.js`、`bridge.mjs` | eng-core | 仅 eng-core | 一个机制 / 一批数值 / 一个桥方法 | `calc --check` + `invariants` 全绿 |
| `src/Desktop/*/Views/**` | eng-desktop | 仅 eng-desktop | 一个页面或一个交互修复 | 能编译 + 能截图 |
| 接缝：`MainWindow.xaml(.cs)`、`LabSession.cs`、csproj、`verify.yml`、`AGENTS.md` | lead | 仅 lead | 一次接线（新增文件与接线分开提交） | 能编译 + 六页都能进 |
| `ARCHITECTURE-DECISIONS.md` | arch | arch | 一次裁决或一次修订 | 行号引用可核 |
| `.workbuddy/**` | 任何人 | 任何人 | 不进 git | — |

判定「一小块」的三问：能不能单独编译？能不能单独回滚？失败时能不能用一句话说清是哪个改动？
三问都「能」就提交，否则继续拆。**禁止 `git add -A`**（`TEAM.md:30`）：写作这一轮，
`TalentView`/`TalentDto`、`BuildStore`、`NameDialog`、`publish.cmd` 四组新文件与四个被改文件
（`App.xaml.cs`、`LabSession.cs`、`SingleShotView.xaml`、`SingleShotView.xaml.cs`）混在同一个工作区里，
既没法 bisect 也没法单独回退，正是这条规则的反例。

---

## 2. 里程碑拆解

### 2.0 基线（已完成，作为验收锚点）

`22de55a` 已达成「导入真实存档 → 单跳出数」。本会话实测（2026-12-02）：把
`.workbuddy/save-dec.json` 的 `LocalSlots[0].Data` 喂给 `bridge.mjs` 的 `cfgFromSave`，返回
`sorcerer / MageHero / Lv70 / lightning`、13 件装备、6 枚符文、14 个技能、`warnings=[]`；
同一份参数走 `calc` 得 `火球术 total=59646.98128876468`、`cc=35.4`、`cd=263.1`、`untouched=true`
（未传 `states` 即全开上限参照，符合 `engine.js:1488-1491` 的语义）。这个数字就是 M1–M3 的回归锚。

### 2.1 四个承诺里程碑

| # | 里程碑 | 交付物 | 可执行验收 | 依赖 | 粗估（文件×复杂度） |
| --- | --- | --- | --- | --- | --- |
| M1 | **接线收口**：路由表 + 天赋页 + 构筑存档串起来 | `MainWindow.xaml.cs` 改成 `PageRoute[]` 驱动；`ShowPage(string key)`；导航由路由表生成；`TalentView` 接入；`BuildStore` 的保存/载入在单跳页可用 | ① `cmd /c "src\Desktop\build.cmd"` 0 警告 0 错误；② `DeskrawlLab.exe --page=5 --shot=.workbuddy\shots\talent.png` 出图；③ 源码里 `Nav*.IsChecked` 的逐个赋值只剩路由构建一处；④ 存构筑 → 重启 → 载入后 `ToParams()` 与保存前逐键相等 | 现状即可 | 4 文件 × M ≈ 2 人日 |
| M2 | **单一口径**：把 UI 里的公式收回去 + 桥契约测试 | `bridge.mjs` 新增 `runeStats`（返回展示字符串与生效数值）；`RunesView.StatLine` 改为纯渲染；`Models/BuildState.cs` 承接 `LabSession` 的强类型视图；`deskrawl-damage-lab/tests/bridge-contract.test.mjs` | ① `node --test deskrawl-damage-lab/tests/` 全绿；② `rg "\.Per" src/Desktop/` 无命中；③ 6 枚符文 L1/L6 的展示值与 `runes.js` 生效值逐项相等；④ 三页对同一会话算出的 `total` 与 `calc.mjs` 一致 | M1 | 6 文件 × M ≈ 3 人日 |
| M3 | **可发布**：冷启动 < 2s、无存档降级 | `publish.cmd` 硬化（node 版本固定、校验 `core\` 完整、输出 zip）；`--save-test` 增加计时与断言；启动路径三态（有存档/无存档/存档损坏） | ① `publish.cmd` 产出 `dist\DeskrawlLab.exe` + `core\{bridge.mjs,node.exe,engine.js...}`，exe 体积与 node 版本打印在日志；② 冷启动 `Start`→`ready` < 2000ms（三次取中位数）；③ 删掉 `%APPDATA%\DeskrawlLab\builds.json` 与存档目录后启动，出现「未找到存档」提示且不抛异常；④ 把 `builds.json` 写成 `{{{` 后启动，走 `.broken` 备份分支（`BuildStore.cs:108-113`）仍能进主界面 | M2 | 3 文件 × S ≈ 1.5 人日 |
| M4 | **CI 兜底**：桌面构建进流水线 | `verify.yml` 新增 `desktop-build` job（`windows-latest` + `setup-dotnet`，路径过滤 `src/Desktop/**`）；job 产出 `dist` artifact | ① PR 只改 `deskrawl-damage-lab/**` 时该 job 跳过；② 改 `src/Desktop/**` 时 10 分钟内绿；③ 现有 12 项校验无一退化（`verify.yml:30-151`）；④ artifact 里 exe 可启动 | M3 | 2 文件 × S ≈ 1 人日 |

合计约 **7.5 人日**（单人、含自测）。顺序不可交换：M2 的契约测试是 M3 发布前的安全网，
M4 的 job 又依赖 M3 已经能稳定产出 `dist`。

每个里程碑同时声明**不做什么**，否则「顺手」会把工期翻倍：

| 里程碑 | 本阶段明确不做 | 理由 |
| --- | --- | --- |
| M1 | 不重构 `LabSession` 状态（那是 M2）、不改视觉、不加第 7 页 | 路由与状态两个重构同时动，冲突时无法 bisect |
| M2 | 不动 `engine.js` 的数值与乘区、不碰发布脚本 | 口径重构必须与数值改动分开提交，否则基线 diff 说不清是谁引起的 |
| M3 | 不做自动更新、不做安装包、不做代码签名 | 第一版的目标是「拷过去能跑」，不是「装得像商业软件」 |
| M4 | 不在 CI 里跑 GUI 截图、不引入 UI 自动化 | 见 §4 风险 13；截图失败率会毁掉红灯的可信度 |

### 2.2 明确不进第一版：内存读取（M5，下一版再议）

| 维度 | 事实 | 结论 |
| --- | --- | --- |
| 价值 | 存档是**事件驱动写盘**，可能比内存旧（`.workbuddy/mem-probe/REPORT.md:121` 记录存档比日志旧 16 分钟）；内存读法唯一独有场景是「游戏开着、实时跟着变」 | 只有实时跟随时才值 |
| 数值正确性 | 存档导入走的是 `gearPanel` 面板通道（`bridge.mjs:129-169` 明确 `gearPanel` 与 `gearBuild` 二选一），数值是**游戏自己算的那一份**，不重算 | 存档路径已经拿到最可信的数 |
| 成本 | C# 侧 200–300 行读取器 + 现有 Python 导入层（`memory_import.py` 43,864 B）的转换逻辑要重写；`memory_offsets.json` 15,877 B 的锚点要按版本维护（REPORT.md:36-47、59） | 一次性投入大，且年年要修 |
| 风险 | `OpenProcess` 是否需管理员在游戏进程上**未验证**（REPORT.md:28 只验证了 chrome）；IL2CPP 每次更新偏移失效；反作弊与封号风险未知 | 不可控风险高 |

**裁决：第一版只做存档导入，不做内存读取。** 但补一个廉价的折中：单跳页加「重新读取存档」
按钮（重跑 `FindSaveFile → LoadDecrypted → cfgFromSave`），覆盖「游戏里刚改完装备、忘了存盘」之外
的绝大多数刷新需求，成本约 0.5 人日，不需要任何权限。

重新评估内存读取的条件（三条同时满足才立项）：① 用户明确提出「要游戏内实时跟随」而不是「要准」；
② 存档导入连续 3 个游戏版本无需改代码；③ 有一套能在游戏更新后 1 小时内重新定位偏移的流程。
在此之前，任何「内存读取重构」提案都按 §5 第 6 条拒绝。

### 2.3 验收命令一览（可直接复制）

| 用途 | 命令 | 通过标准 |
| --- | --- | --- |
| 构建 | `cmd /c "src\Desktop\build.cmd"` | `Build succeeded`，0 警告 0 错误 |
| 截图 | `DeskrawlLab.exe --page=N --shot=.workbuddy\shots\pN.png` | 出图、中文正常、无 `NaN` |
| 存档自检 | `DeskrawlLab.exe --save-test=<save> --report=.workbuddy\save-test.txt` | 报告含槽位与 `warnings`，无未解释缺项 |
| 桥契约 | `node --test deskrawl-damage-lab/tests/` | 全绿（M2 起才有） |
| 数值锚 | `node deskrawl-damage-lab/agent/tools/calc.mjs --check` | `selfCheck: PASS` |
| 不变量 | `node deskrawl-damage-lab/agent/tools/invariants.mjs` | 全通过 |
| 脆裂口径 | `node deskrawl-damage-lab/agent/tools/test-brittle.mjs` | 全通过 |
| 发布 | `src\Desktop\publish.cmd .workbuddy\dist` | `dist\` 内 exe + `core\` 齐全 |
| 产物幂等 | 四产物 SHA256 → 重跑生成 → 再取 SHA256 | 逐字节相同（`AGENTS.md:40`） |

一句实话：本轮实测 `--save-test` 只打到日志第一行 `Start: 启动 8.0.34` 就结束
（`--report` 文件未生成），说明当时 `bin\Release` 的二进制滞后于源码或参数未被扫描。
所以 **M1 的第一条验收就是先把这个自检跑通**——它是「界面数字 == 引擎数字」唯一不依赖人眼的证据，
在它能跑之前，M2 的契约测试只是 JS 侧的自证。

### 2.4 工作区里已经存在但没接线的东西，归谁

写作当天工作区有 4 组未提交改动（`git status`：4 个 M + 8 个 ??）。它们不是「未来计划」，是
**已经写了一半的现实**，必须在里程碑里点名吸收，否则会被误当成已完成：

| 已有实物 | 归属 | 还差什么 | 不吸收的后果 |
| --- | --- | --- | --- |
| `Views/TalentView.xaml(.cs)` + `Models/TalentDto.cs` | M1 | 路由条目、导航项、`--page` 白名单（现在 `MainWindow.xaml.cs:120-130` 只到 4） | 页面写好但永远打不开，`talents` 键也没人写 |
| `Services/BuildStore.cs` | M1 | 单跳页保存/载入已接（`SingleShotView.xaml.cs:37`、`:57`、`:72`），缺 `schemaVersion` 与同名覆盖提示（`BuildStore.cs:135-141`） | 字段一改名，老构筑静默丢一半 |
| `Views/NameDialog.xaml(.cs)` | M1 | 空名 / 重名 / Esc 三个分支要定行为 | 用户连点两次会得到两条同名构筑 |
| `src/Desktop/publish.cmd` | M3 | node 版本固定、`dist` 完整性与 SHA256 输出 | 发布物带的是机器上的任意 node |
| `App.xaml.cs` 的 `--save-test`（`:48-92`） | M1 | 让它真的跑完并断言（本轮只输出首行） | 没有端到端证据，M2 之后全靠人眼 |

---

## 3. 技术选型表

| 决策点 | 选了什么 | 备选 | 为什么 | 何时重新评估 | 证据等级 |
| --- | --- | --- | --- | --- | --- |
| UI 框架 | WPF，`net8.0-windows`，单工程 | WinUI 3 / Avalonia / Electron | 五个页面已跑通、单 exe、零 npm；Electron 版已在 `1381b1f` 删除，回头等于把删掉的东西再装回来 | 需要 macOS/Linux，或 WinUI 3 模板与打包链稳定到能省掉自绘 | 官方（`DeskrawlLab.App.csproj:3-9`） |
| 架构模式 | code-behind + `LabSession` 事件 | CommunityToolkit.Mvvm 全量 MVVM | 页面 6 个、开发者 1 个；MVVM 先要重写 5 个页面的绑定，而真正的风险在数值而不在绑定 | 页面 > 10，或同一份状态要喂给第二个前端 | 推断（基于 `GearView.xaml.cs` 761 行中绝大多数是布局代码） |
| 进程边界 | node 子进程 + stdio JSON-RPC | 本地 HTTP / 内嵌 Jint | `bridge.mjs` 已实现且 CI 可静态校验；`bridge.mjs:14-28` 用 `vm` 沙箱按序注入，Jint 没有等价模块，换运行时等于重写加载器；HTTP 要端口、鉴权、生命周期 | 需要多客户端并发或远程调用 | 官方（`bridge.mjs:508-528`、`CoreClient.cs:66-101`） |
| 消息格式 | 一行一条 JSON，`id` 自增配对 | LSP 风格 `Content-Length` 头 | 人类可 grep、日志友好；`CoreClient.cs:103-129` 已有「跳过 event/空行/id 不符」的容错 | 出现二进制 payload 或 > 1MB 的单条结果 | 官方（`CoreClient.cs:103-129`） |
| 页面路由 | `PageRoute[]` 路由表，按 key 导航 | `ShowPage(int)` + 一串 `Nav*.IsChecked` | 现在每加一页改 4–6 处（`MainWindow.xaml.cs:59-63`、`:102-118`、`:120-130`，`MainWindow.xaml:27-31`）；`TalentView` 已写好却因接线成本未接 | 页面需要参数化（详情页/深链）或懒加载 | 官方（上述行号） |
| 共享状态 | 强类型 `BuildState`（M2 落地），`Extras` 退化为序列化适配层 | 继续 `Dictionary<string,object?>` | 现状靠魔法字符串维持不变量（`LabSession.cs:40`），下游靠类型探测还原（`BuildStore.cs:171-180`）——这是「改了这里那里没变」的结构性病因（`AGENTS.md:64`） | 需要撤销/重做栈或跨进程共享 | 官方（`LabSession.cs:32`、`:40`、`:83`） |
| 持久化 | `%APPDATA%\DeskrawlLab\builds.json`，临时文件 + `File.Move` 原子替换 | SQLite / 回写游戏存档 | 构筑几十个字段、无查询需求；`BuildStore.cs:121-123` 已实现原子写，`:70-97` 已实现目录可写探测与回退；回写游戏存档会毁玩家角色 | 需要版本迁移、多设备同步，或快照 > 500 条 | 官方（`BuildStore.cs:65`、`:70-97`、`:121-123`） |
| 发布形态 | `--self-contained -p:PublishSingleFile=true`，内附 `core\node.exe` | framework-dependent / MSIX | 用户机器不保证有 .NET 与 Node；`publish.cmd:12` 已参数化，`:21-27` 已处理 node 拷贝 | 需要代码签名、自动更新，或安装包体积成为投诉点 | 官方（`publish.cmd:12`、`CoreClient.cs:57-64`） |
| 日志 | 追加文本，`%TEMP%` 写不进就落 exe 目录 | Serilog / NLog | 零依赖；`App.xaml.cs:18-35` 已经踩过沙箱拒写并做了回退，再加库只是多一个要配的 sink | 需要结构化检索或按级别分流 | 官方（`App.xaml.cs:18-35`、`:118-124`） |
| 测试策略 | 现有 node 回归 + 新增 `node:test` 桥契约；C# 单测暂不建 | xUnit 全量 / Playwright UI 自动化 | CI 不装 .NET SDK（`verify.yml:75-108`）；GUI 截图在无桌面会话的 runner 上不稳定；真正会错的是协议与口径，不是 UI 控件 | CI 已装 SDK，且 UI 回归失败率可接受 | 官方（`verify.yml:75-108`） |
| 源码编码 | UTF-8 **无 BOM**，只经编辑器改中文字面量 | 全仓转 GBK / 批量加 BOM「修复乱码」 | PowerShell 5.1 按 GBK 解码无 BOM 文件（`CONTRIBUTING.md:176-181`）；本会话实测 `Get-Content` 读 `REPORT.md` 乱码，而 `[IO.File]::ReadAllText(path, UTF8)` 正常——文件本来是好的 | 工具链统一到 UTF-8 且不再用 PS 5.1 | 官方（`CONTRIBUTING.md:176-181`）+ 实测 |
| node 运行时 | 优先 `core\node.exe`，其次 exe 旁，最后 PATH | 强制用户装 Node / 内嵌 QuickJS | `CoreClient.cs:57-64` 已三级查找；用户机器不保证有 node；QuickJS 无 `vm`，引擎加载器要重写 | 出现无 node 且不允许内附二进制的分发渠道 | 官方（`CoreClient.cs:57-64`） |
| 单跳状态口径 | 桥内 `makeStateView('instant')`，0/1，缺省全开=上限参照 | C# 侧算覆盖率 | 单跳红线（`AGENTS.md:57`）；唯一落点 `engine.js:1492-1547`，`untouched` 在 `:1544` 由 `allOn && critUnset` 产生，界面必须显示 | **永不复评**（红线） | 官方（`engine.js:1488-1491`、`:1544`） |

三段补充，避免表格承担过多论证：

- **为什么不上 MVVM**：`GearView.xaml.cs` 的 761 行里，真正与数值有关的是 `Recalc`（`:580-606`）和
  `UpdateDeltaAsync`（`:625-658`），其余是控件树与布局。换成 MVVM 只是把这些行搬到 ViewModel，
  不会减少一行公式风险，却会新增绑定调试成本。
- **为什么不上 Jint**：`bridge.mjs:14-28` 依赖 node 的 `vm` 模块按 `data → affix → runes → minion-data → engine`
  顺序注入并共享 `globalThis`。Jint 要在 C# 里复刻这套加载顺序与沙箱语义，等于把桥重写一遍，
  且一旦语义有差，误差会藏在数值里而不是报错里——这是最坏的失败模式。
- **为什么不上 SQLite**：构筑存档的唯一操作是「全量读、按名覆盖、按名删」（`BuildStore.cs:135-148`）。
  用 SQLite 会换来一个 native 依赖、一次 schema 迁移，以及单文件发布的额外 native 资产，收益为零。

### 3.1 被正式否决的方案（留档，避免反复讨论）

| 方案 | 否决理由 | 唯一翻案条件 |
| --- | --- | --- |
| gRPC / WebSocket 替代 stdio | 单机、单客户端；端口、TLS、依赖全是净成本，而 stdio 没有这些问题 | 出现远程调用或多客户端并发 |
| Jint 内嵌引擎 | 无 node `vm` 语义，加载顺序与沙箱要重写；一旦有出入，误差藏在数值里而不报错 | `bridge.mjs` 不再依赖 `vm` 注入 |
| 命名管道 / 共享内存 | 权限与跨平台复杂，省下的序列化开销在单跳量级不可测 | 单次结果 > 10MB |
| N-API 原生模块 | 需要 native 工具链，与「没有构建系统」直接冲突 | 需要亚毫秒级批量打分 |
| 每个页面各自持有 `CoreClient` | 多进程会重复加载 6 个 JS，启动变慢且版本可能分叉 | 不翻案 |

### 3.2 版本与兼容策略

| 兼容点 | 现状（可核） | 决策 | 重新评估的触发 |
| --- | --- | --- | --- |
| 桥协议 | `ready` 行只带游戏版本，没有协议版本（`bridge.mjs:520-528`） | 增加 `protocol: 1`，`CoreClient` 校验主版本，不符则明确报错而不是半死不活 | 桥需要同时维护两版调用方 |
| 数据版本 vs 游戏版本 | `SKILL.md:3`：数据 1.0.5 对应 Steam 1.2.0 | 关于页同时显示两者，不做换算、不猜 | 数据版本与游戏版本脱钩 |
| 构筑文件 | `Snapshot` 没有 `schemaVersion`（`BuildStore.cs:21-48`） | M2 加 `Version=1`；读到更高版本只读不写并提示；旧文件缺字段按默认值补 | 首次出现字段改名或类型变更 |
| 游戏存档 | 用 `DDS2` 头 + HMAC 自证，没有版本号（`SaveReader.cs:10-22`） | 校验失败即提示「格式可能已更新」，保留原件到 `.workbuddy/`，不猜 | 游戏加入新头或换密钥 |
| 单文件发布 | 版本号在 csproj（`DeskrawlLab.App.csproj:12-14`） | 版本号与「关于」页、发布日志三处一致，发布脚本读 csproj 而不是手写 | 出现热更新或安装包 |

---

## 4. 风险清单（按「会毁掉第一版」排序）

排序标准不是发生概率，而是**发生后第一版还能不能要**。

| # | 风险 | 为什么能毁掉第一版 | 证据（可核） | 止血方案 | 验收信号 |
| --- | --- | --- | --- | --- | --- |
| 1 | **桌面/网页口径漂移** | 计算器唯一价值是「算得对」。一旦桌面显示与 `calc.mjs` 差一点，用户无法判断该信谁，产品直接失去信任 | UI 已长出第二份符文公式：`RunesView.xaml.cs:183`、`:191`；引擎入口 `engine.js:345`；`AboutView.xaml.cs:20-25` 还写着「符文套装尚未接入」，而 `RunesView` 早已存在——文案与代码已经开始不同步 | ① M2 把展示值下沉到 `bridge` 的 `runeStats`；② 加契约测试：同一构筑下界面取数与 `calc.mjs` 的 `total` 必须逐位相等；③ code review 检查单：Views 里出现 `* Per` / `+` 等数值运算即打回 | `rg "\.Per" src/Desktop/` 无命中；契约测试绿 |
| 2 | **存档格式随游戏更新变化** | 导入是桌面端入口功能；格式一变，用户点「导入」就报错，第一版等于没发布 | `SaveReader.cs:10-22` 固定了 `DDS2` 头、HMAC 位置、AES-CBC；`:25` 是固定口令；`:54-86` 把任何一步失败都变成异常 | ① 失败不崩：捕获后提示「存档格式可能已更新」并把原始字节另存到 `.workbuddy/`；② `cfgFromSave` 的 `warnings` 必须显示（`bridge.mjs:282-445` 已经在收集）；③ 缺字段按「未填」处理，禁止猜 | 用损坏/截断存档启动，出提示且主界面可用 |
| 3 | **中文源码编码陷阱** | 一次「修复乱码」的批量转码会把所有中文字面量写成 `?`，且编译照过、界面全变问号，回滚不及时就发版 | `CONTRIBUTING.md:176-181`；本会话实测：`Get-Content` 读 UTF-8 无 BOM 的 `REPORT.md` 显示乱码，`read` 工具与 `[IO.File]::ReadAllText(path, UTF8)` 正常——**看着像乱码其实文件是好的** | ① 禁止 `Get-Content`/`Set-Content` 管道回写；② 核实一律 `[IO.File]::ReadAllText($p,[Text.Encoding]::UTF8)`；③ 禁止批量加 BOM/转码；④ 改动前后对文件取 SHA256，字面量行未变即视为未损坏 | 界面中文正常；`git diff` 不出现整文件“重写” |
| 4 | **`%TEMP%` 在某些沙箱不可写** | 启动即崩或日志静默丢失，用户只看到闪退，无现场可查 | `App.xaml.cs:18-35` 已做 `%TEMP%` → exe 目录回退；`BuildStore.cs:78-97` 用「真写一个文件」探测而非只 `CreateDirectory` | 新增任何写盘点都复用这两个模式：先探测可写，再回退，最后在界面/日志明说；禁止裸 `Path.GetTempPath()` 直接写 | 只读 TEMP 环境下启动不崩，日志落在 exe 旁 |
| 5 | **多子代理并行改同一文件** | 接缝文件（`MainWindow.xaml.cs`、`LabSession.cs`、csproj、`verify.yml`）每加一页都要动，两路同时改必冲突，且冲突常在提交时才暴露 | `TEAM.md:20-21` 已把接缝文件收归 lead；本会话 16:08–16:14 实测 `App.xaml.cs`、`LabSession.cs`、`SingleShotView.xaml(.cs)` 同时被改，新增 `TalentView`/`BuildStore` 尚未接线 | ① 接缝文件只由 lead 改；② 执行角色开工前重读文件、改完即报；③ 集成前 `git status --porcelain` 对照 `TEAM.md` 分工，禁止 `git add -A`；④ 大改前先拆「新增文件」与「接线」两个提交 | 每轮集成 `git status` 可逐条对应到责任人 |
| 6 | **生成物被手改** | `deskrawl-lab.html`、`kb.json`、`kb-data.js`、`agent/knowledge/*.md` 手改后，下一次生成即覆盖，且 CI 的 `git status --porcelain` 会红，淹掉真问题 | `AGENTS.md:26`；`verify.yml:142-151` 以工作区干净为通过条件 | ① 只跑生成脚本；② 幂等判据用「四产物 SHA256 → 重跑生成 → 再取 SHA256」（`AGENTS.md:40`），不用 `git diff --exit-code`；③ 生成物 diff 里出现手工措辞即打回 | 四产物哈希重跑前后逐字节相同 |
| 7 | **单文件发布后 `core\` 找不到** | 发布成功但一启动就「找不到引擎目录」，且只在干净机器上复现，本地永远测不出 | `CoreClient.cs:33-55` 先找 `exe\core`，再向上 10 层找 `deskrawl-damage-lab`；单文件模式下若误用 `Assembly.Location` 会指向解压临时目录 | ① 一律用 `AppContext.BaseDirectory` / `Environment.ProcessPath`，禁止 `Assembly.Location`；② 发布脚本末尾自检 `core\bridge.mjs` 存在（`publish.cmd:32-33` 已有）；③ M3 验收必须在「拷到另一个目录」后跑一次 | 换目录双击 exe，`ready` 行出现在日志 |
| 8 | **`Extras` 字符串键继续膨胀** | 每加一页多一个魔法键，类型靠调用方猜；某次删键漏了，就会出现「切构筑后上一份装备还在」这类脏状态，且极难复现 | `LabSession.cs:32`、`:40`、`:83`；`BuildStore.cs:171-180` 的类型探测；`Apply` 里手工清五个键（`:205-215`） | ① M2 引入 `BuildState`，键在编译期消失；② 过渡期给 `Extras` 加白名单常量与 Debug 断言；③ 序列化只走 `BuildStore`，页面不直接读 JSON | 搜 `Extras[` 只剩 `LabSession`/`BuildStore` 两处 |
| 9 | **内附的 node.exe 版本漂移 / 杀软拦截** | 若随包的是旧版 node 或一个 shim，故障会表现成「偶发 JSON 解析失败」，极难归因；单文件内附可执行文件又容易被 SmartScreen 拦，用户直接放弃 | `publish.cmd:21-27` 用 `where node` 取第一个结果，既不锁版本也不回显版本 | ① 发布时打印 `node -v` 并写进「关于」页（`AboutView.xaml.cs:18-19` 已显示路径，扩展一行即可）；② 固定一个已验证版本，版本号进发布记录；③ 发布说明附 exe 的 SHA256 | 发布日志含 node 版本；干净机器首次启动无拦截 |

止血优先级：**先 1 再 2**。1 是「数错了」，2 是「进不来」；两个都在第一版的主路径上，
其余风险要么有现成兜底（4、6、7），要么是流程问题（3、5、8）。

### 4.1 止血落地时间盒

| 风险 | 责任人 | 时间盒 | 完成标志 |
| --- | --- | --- | --- |
| 1 口径漂移 | eng-desktop + arch | M2 内（约 3 人日） | `rg "\.Per" src/Desktop/` 无命中，契约测试绿 |
| 2 存档格式 | eng-desktop | M1 内 | 损坏存档不崩、提示可读、`warnings` 上屏 |
| 3 编码 | 全员 | 立即，写入 `CONTRIBUTING.md` §8 | 任何人不用 `Get-Content` 回写源码 |
| 4 `%TEMP%` | eng-desktop | 新增写盘点前必做 | 只读 TEMP 下启动不崩 |
| 5 并行改接缝 | lead | 持续 | 每轮 `git status` 可逐条对应责任人 |
| 6 生成物 | qa | 持续 | 四产物哈希幂等 |
| 7 `core\` 定位 | eng-desktop | M3 内 | 换目录双击可启动 |
| 8 `Extras` 膨胀 | arch + eng-desktop | M2 内 | `BuildState` 合入，键消失 |
| 9 node 版本 | eng-desktop | M3 内 | 发布日志含版本号 |

---

## 5. 不要做什么

| # | 不要做 | 一句理由 |
| --- | --- | --- |
| 1 | 在 C# 里实现任何伤害公式（含「先算个大概再和引擎对」） | 两份实现必然漂移，而回归只覆盖 JS（`src/Desktop/ARCHITECTURE.md:127-147`） |
| 2 | 在 `bridge.mjs` 里写计算或补规则 | 桥一旦有算法，它就成了第二个 `engine.js`（`AGENTS.md:25`） |
| 3 | 现在抽 `DeskrawlLab.Core` 类库 / 把 sln 拆成多工程 | 没有第二个消费者，抽出来只是一个包 `Process` 的空壳（§1.3 A） |
| 4 | 引入 MVVM 框架、DI 容器、消息总线 | 6 个页面 1 个开发者，收益在绑定层，风险在数值层（§3 补充） |
| 5 | 换 WinUI 3 / Avalonia / Electron 重写壳 | Electron 已被删除一次（`1381b1f`）；换框架不解决任何一个真实 bug |
| 6 | 第一版做内存读取 / 游戏内实时跟随 | 存档路径已拿到游戏自算的那份数；内存法权限未验证、偏移随版本失效（§2.2） |
| 7 | 上 SQLite 或任何本地数据库 | 只有「全量读/按名覆盖/按名删」三种操作（`BuildStore.cs:135-148`），换来的只有依赖与迁移 |
| 8 | 新增第三个测试目录、或引入 `package.json` 作为第二套入口 | 现有回归是 `node xxx.mjs`，多一个入口就多一套「该跑哪个」的解释成本（§1.3 B） |
| 9 | 手改 `agent/knowledge/*.md`、`kb.json`、`kb-data.js`、`deskrawl-lab.html` | 下次生成即覆盖，还会让 CI 的干净工作区检查变红（`AGENTS.md:26`） |
| 10 | 用 `Get-Content`/`Set-Content` 回写中文源码，或批量加 BOM「修乱码」 | PS 5.1 按 GBK 解码，会把好的 UTF-8 写成乱码（`CONTRIBUTING.md:176-181`） |
| 11 | 为同一条信息再开一个可写入口（如页面里再存一份 `gearPanel`） | 「这里改了那里没变」的结构性病因，应该改数据模型而不是加同步代码（`AGENTS.md:64`） |
| 12 | 把覆盖率乘进单跳，或在界面上把两种口径混排 | 单跳红线：命中瞬间 0/1，禁止任何覆盖率（`AGENTS.md:57`） |
| 13 | 在 CI 里跑 GUI 截图或依赖真实存档的端到端 | 无桌面会话的 runner 上不稳，失败会训练大家忽略红灯（`verify.yml:75-108` 只做静态校验） |
| 14 | 把 `--page=N` 的白名单、`Nav*.IsChecked` 回设继续手写下去 | 每加一页就多一处漏改点，且漏改只在截图时才暴露（`MainWindow.xaml.cs:102-130`） |

---

## 附：本文件的证据与复现

| 结论 | 复现方式 |
| --- | --- |
| 导入数字锚点 59646.98 | `bridge.mjs` 先喂 `cfgFromSave`（`LocalSlots[0].Data`），再喂 `calc`；**响应取第二行**，首行恒为 `ready` |
| 协议只有一行一条 JSON | `deskrawl-damage-lab/bridge.mjs:508-528`；`CoreClient.cs:103-129` 的跳过逻辑 |
| 单跳 0/1 语义 | `engine.js:1488-1491`、`:1492-1547`；`untouched` 只在全开且暴击未指定时为真 |
| 符文成长公式只有一份的现状 | `RunesView.xaml.cs:183`、`:191` 与 `engine.js:345` 的 `RD.applyRunes` 对照 |
| 存档加密布局 | `SaveReader.cs:10-22`、`:25`；`.workbuddy/mem-probe/REPORT.md:75-82` 独立复核一致 |
| 内存读取的真实成本 | `.workbuddy/mem-probe/REPORT.md:36-59` |
