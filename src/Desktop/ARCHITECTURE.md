# 桌面端架构与桥协议

> 面向要改桌面端结构的人。只想构建/运行，看同目录的 `README.md`；
> 引擎口径看 `CONTRIBUTING.md` → §数值口径红线 与 `SKILL.md` → §四；
> 本机踩到的 PowerShell / WPF 坑在 `CONTRIBUTING.md` → §取证与调试手册 **8. 桌面端（WPF）开发**。

## 一、它是什么

`src/Desktop/` 是一个 **C# WPF** 应用（WinExe，`net8.0-windows`），只做两件事：

1. 排版：原生窗口、原生控件、三页（单跳计算 / 全技能单发 / 关于与证据）；
2. 取数：起一个 node 子进程跑 `deskrawl-damage-lab/bridge.mjs`，用 stdio 上的 JSON-RPC 拿结果。

**它不含任何算法。** 伤害、乘区、暴击、护甲、DoT、词条聚合全部在
`deskrawl-damage-lab/engine.js` 里；「这一发打多少」的唯一落点是 `Engine.singleShot`，
「全技能单发」是 `Engine.singleShotAll`，网页端与桌面端调的是同一份实现。

## 二、目录结构

```
src/Desktop/
├─ README.md                     # 面向第一次进目录的人：依赖 / build.cmd / run.cmd
├─ ARCHITECTURE.md               # 本页
├─ DeskrawlLab.sln               # 解决方案（一个工程）
├─ build.cmd                     # 构建（默认 Release，可传 debug）
├─ run.cmd                       # 构建 + 分离启动（cmd start，不阻塞 shell）
└─ DeskrawlLab.App/
   ├─ DeskrawlLab.App.csproj     # WinExe / net8.0-windows / AssemblyName=DeskrawlLab
   ├─ app.manifest               # DPI 感知等
   ├─ App.xaml / App.xaml.cs     # 应用入口与全局资源字典（笔刷、样式）
   ├─ MainWindow.xaml / .cs      # 外壳：左侧导航 + 右侧内容宿主 + 状态栏
   ├─ Views/
   │  ├─ SingleShotView.xaml(.cs)   # 单跳计算
   │  ├─ AllSkillsView.xaml(.cs)    # 全技能单发
   │  └─ AboutView.xaml(.cs)        # 关于与证据
   ├─ Services/
   │  ├─ CoreClient.cs           # node 子进程 + JSON-RPC 客户端（唯一 IO 层）
   │  └─ LabSession.cs           # 共享构筑状态（职业/元素/词条/状态/敌人…）
   └─ Models/
      ├─ Dto.cs                  # 桥返回值的 C# 投影
      └─ Json.cs                 # System.Text.Json 配置与转换小工具

deskrawl-damage-lab/
├─ bridge.mjs                    # 桥本身：组装 cfg、调引擎、整形返回
└─ data.js / affix.js / runes.js / minion-data.js / engine.js   # 算法真源
```

构建时 `DeskrawlLab.App.csproj` 会把上面 6 个 JS 文件拷到输出目录的 `core\`
（`CopyToOutputDirectory=PreserveNewest`、`LinkBase="core"`）。所以 **exe 旁边一定有一份
`core\bridge.mjs`**，桌面端只认这一份算法，不会去别处 import。

`CoreClient` 找引擎目录的顺序（`Services/CoreClient.cs` → `FindCoreDir`）：

1. 打包形态：`<exe 目录>\core\bridge.mjs`；
2. 开发形态：从 exe 目录向上最多 10 层找 `deskrawl-damage-lab\bridge.mjs`；
3. 都没有就抛 `找不到引擎目录（deskrawl-damage-lab/bridge.mjs）`。

node 可执行文件的顺序：`<core 目录>\node.exe` → `<exe 目录>\core\node.exe` → PATH 上的 `node`。

进程生命周期：`MainWindow.Loaded` 里 `CoreClient.Create()` + `StartAsync()`，
`Closed` 里 `CoreClient.Dispose()`（`Kill(entireProcessTree: true)`）。`StartAsync()` 读到的
第一条 `ready` 事件决定状态栏显示的引擎版本。

## 三、桥协议

**传输**：UTF-8（无 BOM）、一行一条 JSON，请求走 stdin、响应走 stdout，stderr 只放日志。
一个桌面端进程对应一个 bridge 进程；`CoreClient` 用 `SemaphoreSlim` 串行化请求，`id` 自增。

**启动握手**：通道一打开，`bridge.mjs` 立刻推一条事件，`id` 为 0、带 `event:"ready"`：

```json
{"id":0,"ok":true,"event":"ready","result":{"version":"1.2.0"}}
```

`CoreClient.StartAsync()` 读掉这一行、把 `result.version` 填进 `EngineVersion`，之后显示到状态栏。
之后所有带 `event` 的行都被忽略——未来加推送事件时不用改客户端主循环。

**请求**：

```json
{"id":1,"method":"calc","params":{"classKey":"warrior","skillId":"cleave","states":{"vuln":1,"critHit":1}}}
```

**响应（成功）**：

```json
{"id":1,"ok":true,"result":{"total":123456.7,"hits":1,"perHit":123456.7,"zones":[],"panel":{}}}
```

**响应（失败）**：错误不抛进程，回一条带 `ok:false` 的记录，客户端转成异常：

```json
{"id":1,"ok":false,"error":"singleShot: 未知技能 xxx"}
```

**三种「不是我的响应」**：带 `event` 的行、`id` 对不上的行、空行——客户端一律跳过继续读。
所以桥可以在任意时刻加事件推送，只要带 `event` 字段。

### 方法一览

| method | params | 返回 | 用途 |
| --- | --- | --- | --- |
| `meta` | — | `version`、`stateKeys`、`classes`、`elements`、`enemies`、`gearPresets`、`rarities`、`consumables` | 启动时一次，填下拉框与状态勾选清单 |
| `skills` | `classKey` | `[{id,name,group,groupLabel,ele,type,mana,cd}]` | 技能下拉（按普攻/强力/特殊分组） |
| `calc` | 构筑参数 + `skillId` + `states` / `critHit` / `stacks` | `total/hits/perHit/cc/cd/weaponDamage/zones/parts/panel/untouched/statesOn` | 单跳口径：这一发打多少 |
| `allSkills` | 构筑参数 + `states` / `critHit` / `stacks` | `{rows:[...],weaponDamage,untouched,stacks,statesOn}` | 同一套状态跑遍本职业全部技能（只 `aggregate` 一次） |
| `ping` | — | `{pong: <ms>}` | 探活 |

`calc` / `allSkills` 的构筑参数（`bridge.mjs` → `buildCfg`）：
`classKey`、`element`、`primaryType`、`ilvl`、`rarity`、`enemyId`、`states`、
`critHit`（0/1，缺省=未指定）、`stacks`（静电层数，缺省按引擎默认）、`brittleStacks`、
`brittleZone`、`buffs:{combat,util}`、`autoTalents`。

口径约束在桥里就落地了，不在 C# 里：

- `states` 里的每一项都是 **0/1**，`singleShot` 内部按「命中瞬间」取值，**不摊覆盖率**；
  缺省全开，`untouched:true` 表示「这是上限参照，不是你勾出来的值」，界面必须标出来
  （`SingleShotView` 把它渲染成「上限参照 / 已确认」徽标）。
- 桥只做「组装 cfg / 取数 / 整形」，不做乘区、不做钳制、不做单位换算。

手测一条（不启动 GUI）：

```bash
echo '{"id":1,"method":"meta"}' | node deskrawl-damage-lab/bridge.mjs
```

## 四、为什么用子进程，而不是把引擎翻成 C#

因为「两份实现」是这个项目最贵的 bug 类型。单跳口径的规则已经改过好几轮（暴击 0/1、
状态 0/1、护甲用攻击方等级、DoT 只在 `CanCrit` 时暴击……），每一条都同时影响网页端、
命令行工具与文档里的示例数。如果桌面端另写一份 C#：

- 改一次口径要改两处，漏一处就是「网页 208 万、桌面 195 万」，用户只会认为计算器坏了；
- `data.js` / `affix.js` / `runes.js` 这些数值真源天天在动，C# 侧还得再维护一份数据镜像；
- 回归工具（`calc --check`、`invariants.mjs`、`baseline.mjs --compare`）只覆盖 JS，
  C# 那份实现天然在测试之外。

子进程方案把「唯一实现」变成结构性的：桌面端启动时加载的就是仓库里那份 `engine.js`
（构建时拷到 `core\`，`PreserveNewest` 保证不落后），连数值带算法一起复用。

代价与纪律：

- 多一个进程要管生命周期（`Closed` → `Dispose` → `Kill(entireProcessTree)`）；
- 每次调用有一次 JSON 序列化开销。实测一页只调 1~3 次（`meta` / `skills` / `calc`），
  完全在交互预算内；**不要**把逐帧或逐行计算搬到桥上；
- 构建产物依赖 node。要完全脱离 node，就把 node 一起打包成 `core\node.exe`，
  仍然跑同一份 `bridge.mjs`——这是允许的方向；把算法翻成 C# 不是。

## 五、新增一个页面 / 接一个新方法

假设要加「词条边际收益」页。三步，顺序不能反：

**1）引擎里先有函数。** 打开 `deskrawl-damage-lab/engine.js`，确认要做的事已有现成函数
（词条边际是 `rankAffixes`）。有就直接用；没有就先在引擎里实现，并跑
`calc.mjs --check`、`invariants.mjs`、必要时 `baseline.mjs --compare`——**不要**在 C# 里写临时公式。
新函数记得挂到文件末尾的 `return {...}` 导出表里。

**2）`deskrawl-damage-lab/bridge.mjs` 加一个方法。** 在 `METHODS` 里加一条：

```js
affixRank(p) {
  const cfg = buildCfg(p || {});
  // rankAffixes(cfg, opts) 走 simulate，返回的是周期口径（DPS），不是单跳
  const rows = E.rankAffixes(cfg, { duration: 40 });
  return {
    scope: 'cycle',
    rows: rows.map(r => ({ key: r.key, name: r.name, delta: r.delta, dps: r.dps }))
  };
}
```

规矩：只允许「组装 cfg → 调引擎 → 把结果整成扁平 JSON」；不要在这里做计算、不要返回 DOM
概念、不要返回循环引用（`JSON.stringify` 会炸）。同时把方法名补进 `bridge.mjs` 文件头与本文
第三节的方法表。口径也要照实传出去（上面返回了 `scope:'cycle'`）：词条边际是 **周期口径**，
界面上必须与单跳数字分开呈现，不能混排——这是 `AGENTS.md` §五的红线，桥不替 UI 决定。若要做
单跳口径的同类页，就基于 `singleShot` / `singleShotAll` 的返回聚合，别借用 DPS 数。

**3）WPF 侧接线。** 三个位置：

- `Services/LabSession.cs`：加一个 `Task<XxxDto> XxxAsync()`，内部
  `await Core.CallAsync("affixRank", ToParams())` 再 `Json.To<XxxDto>`；
- `Models/Dto.cs`：加对应的 `record`/`class`，字段名与桥返回的 JSON 完全一致（大小写不敏感，
  但保持一处写法）；
- `Views/`：新建 `XxxView.xaml(.cs)`，构造参数收 `LabSession`；在 `MainWindow.xaml` 加一个
  `RadioButton GroupName="nav"`，在 `MainWindow.xaml.cs` 的 `ShowPage(int)` 里加分支。
  资源 key（笔刷/样式）**不能重名**，见 `CONTRIBUTING.md` §8。

然后 `build.cmd` → `run.cmd` → 截图核对（构建/启动细节见 `README.md`）。验收标准不是
「界面出来了」，而是「界面上的数和 `node deskrawl-damage-lab/agent/tools/calc.mjs` 对得上」。

## 六、常见故障对照

| 现象 | 大概率原因 | 处理 |
| --- | --- | --- |
| 进程在、窗口没有 | XAML 解析异常（如资源 key 重名）或启动期异常被吞 | 重定向 stdout/stderr 拿 `EXIT=`，见 `CONTRIBUTING.md` §8 |
| `XamlParseException: Item has already been added` | 两个资源用了同一个 `x:Key` | 改 key，笔刷与样式分开命名 |
| 状态栏「引擎启动失败」+ 找不到引擎目录 | `core\bridge.mjs` 没拷 / 不在仓库结构里 | 重新构建（csproj 会拷 `core\`），或检查 exe 相对路径 |
| 「引擎进程未运行」/「引擎进程意外退出」 | node 不在 PATH，或 `core\` 下的 JS 被删 | 装 node 或放 `core\node.exe`；看 stderr 日志 |
| 调命令后 shell 一直不返回 | 用 `Start-Process` 起了 GUI，shell 在等子进程 | 用 `run.cmd`（内部 `start ""`）或 `cmd /c start "" ...` |
| 截图错位 / 只截到一角 | 高 DPI 下没声明感知 | 先 `SetProcessDPIAware()` 再 `GetWindowRect` + `CopyFromScreen` |
| exe 能运行但不能构建 | 本机只有运行时、没有 SDK | 装 .NET 8 SDK，或用 `%LOCALAPPDATA%\dotnet\dotnet.exe` |
