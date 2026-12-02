# 开发说明

> 这份文件是**给改代码的人（含 AI）看的**，不随 skill 分发到用户机器。
> 玩家需要的操作说明在页面里，运行 skill 需要的规则在 `SKILL.md`。
> 判断一条信息该放哪：**装了 skill 的用户用得上吗？** 用不上就是开发知识，写这里。

## 数据扩展

### 新增仆从（`deskrawl-damage-lab/data.js` → `MINIONS`）

| 字段 | 含义 |
|---|---|
| `bonus` | 被动文本与数值（基础值） |
| `bonusPerLevel` | 每级成长；引擎按 `Base + PerLevel × (L−1)` 计入 |
| `cap` | 车厢容量 |

被动与协同的权威来源是 `minion-data.js` 的 `PASSIVES`（对应真源 `SlaveData.Passives`）。
16 只仆从有主动技能，记在 `ABILITIES`，但真源未展开伤害倍率，**不计入 DPS**，只能作机制标注。

### 新增传奇（`data.js` → `LEGENDARIES`）

- `slot` 必须是 12 部位名之一（戒指写「戒指」，两枚戒指共用）。
- `conf` 三档：`official`（数值可直接用）/ `modeled`（需覆盖率折算）/ `none`（该基底无被动）。
- 传奇身份存在 `gearBuild.slots[].leg` 上，**不要**再引入独立的传奇开关。

### 新增符文（`runes.js`）

每枚符文都有 `stat` 成长与可选 `ability`。套装效果只能由六槽统计触发（2/4/6 件），
**禁止**引入「选套装 + 件数」的简化模式——那会丢掉每枚符文的自身属性。

## 前端约定（这些是给改界面的人看的，不进用户包）

### 1. 一件事只有一个落点

同一信息可以有两处展示，但**不允许有两个可写入口**。
出现「这里改了那里没变」，先怀疑数据模型把同一实体拆成了两份，改模型而不是加同步代码。

历史教训：「传奇特效」曾是独立面板，与 12 件装备并行，于是「切到头盔、列表还列武器传奇」这种错位在结构上必然发生。
现在传奇 id 写在装备记录上，同步这个动作本身就不存在了。

### 2. 选项要带代价

任何让用户在多个选项间选择的控件，**能算收益就必须把收益写在选项旁边**
（这一件 +X% 秒伤、这个词条 ↑y%、这个天赋再投 1 点 ↑z%）。
算不出就明说「待实测」，不摆无量纲的选项堆。

### 3. 主路径不跑重计算

进页面只渲染已有结果；昂贵试算（词条边际 `rankAffixes`、天赋每点收益、组合求解）
必须由用户显式进入某个视图才触发，并按内容指纹缓存。卡顿会被读成「这页不好用」。

### 4. 选择器只有一种交互

选项超过约 10 个时**不要用原生 `<select>`**。统一用 `openPickAll()` / 词条库浮层：
搜索框 + 按乘区/类型分组 + 当前值高亮 + 已占用置灰 + 收益标注。Esc 与点遮罩关闭。

历史教训：装备页曾有 40+ 项原生下拉，用户一屏只能看 8 条、无法搜索、主副词条长得一样。
仆从装备也曾是 5 个下拉，与装备页已经改好的交互并存——**同一类选择出现两种做法本身就是 bug**。

### 5. 单跳与周期两套口径在界面上必须分得开

- 单跳：状态逐项 0/1，**勾选即确认**；结果区顶部必须有横幅说明「当前是全开上限参照，还是已按你勾选的状态」。
- 周期：按覆盖率加权，不出现任何单跳瞬时数字。

两套口径的切换控件必须显式（`#dmScope` 的段按钮），禁止在同一屏混排两种数字。

### 6. 装备页信息架构

三个视图：`装备栏` / `词条收益` / `批量与换算`，不要堆成一条长页面。
装备栏 = 12 部位纸娃娃（武器居中、左右各 5 件、中央角色位）+ 右侧选中件详情
（页签：词条 / 换传奇 / 宝石）。全局「装分 / 掷骰」只在批量视图里显式点按钮才应用到 12 件。

## 数值口径红线（改引擎/求解器前先读）

1. **`simulate(cfg)` 必须只读入参。** 符文会往 `cfg.skillLevels` 里累加技能等级，所以
   `aggregate()` 入口统一复制一层 `cfg` + `skillLevels`。任何"顺手把中间结果写回 cfg"的写法
   （曾有过 `cfg._vulnBonus += …`）都会让**反复 simulate 的分数一路往上飘**：组合求解、
   词条边际、自动天赋都是同一个 cfg 反复打分，飘一次就全错。
   自检方式：同一个 cfg 连跑 200 次，dps 必须逐位不变，且跑完后 `cfg.skillLevels` 仍是原值。
2. **传奇身份只有一处真源：`gearBuild.slots[].leg`。** `cfg.legendaries` 是派生只读视图。
   任何 patch 了 `leg` 的代码路径都必须同步重算 `legendaries`（参考 `ComboSolver.withBuild`），
   否则会出现"报告值有传奇、应用值没有"这类两个构筑的错位。
3. **卸下 = `slot.none`。** 词条聚合、宝石、传奇派生三处都要短路；漏一处就是"没穿装备还吃它的属性"。
4. **仆从装备没有"面板"这一层。** 用 `AF.buildGear({ gearBuild: 仆从装备, gear: {} })` 拼；
   带着玩家 `gear` 拼会把面板算两遍。另外 `addMods` 不能相加乘法恒等字段
   （`emptyMods().weaponDamageMult` 默认 1，1+1=2 会让武器伤害翻倍）。
5. **主词条（`slots[].base`）与随机词缀是两套东西，术语不许混用。** 部位自带主词条 =
   武器 伤害/速度（DPS=伤害×速度 是派生值，不进单跳）、防具 护甲（进 `other['护甲']`，
   供荆棘类逻辑读）；随机词缀才是那 4+1 条。UI/文案里「主词条」只许指前者。
   神圣件走固定表自带护甲，`buildGear` 提前 return **不读 base**——UI 对神圣件不许显示
   可填的主词条输入框。`weaponDamage` 是三态字段：null=未指定（按 DPS÷速度兜底，
   **该换算无真源依据，见 SKILL.md 未决项**）、>0=确定值；**0 一律当未填清掉**，否则整站 DPS 归零。
6. **改 UI 文案时搜一遍旧措辞。** 「4 主 + 1 副」这类旧口径残留会让新模型看起来自相矛盾。

## 取证与调试手册（这些坑都真的踩过）

### 1. 逆向库取数

- **SO dump 是数组不是对象。** `ItemData.json` / `StatusEffectData.json` 顶层是 `"0"`,`"1"`,… 的一堆键，
  当字典遍历会漏。先看第一个元素的字段名，再决定按数组还是按字典读。
- **先全库扫关键词，再定位文件。** 找 1.2.0 的「附魔」时在 `so_dump` 全域 grep `Enchant` 是**零命中**——
  它在数据里只是 `ItemData` 里 `Type===2 && BuffCategory===1` 的普通物品（消耗品 + 一个 Buff 状态）。
  名字是翻译层的事，数据结构里没有这个概念。
- **`BuffEffect.pathID` → `StatusEffectData` → `_managedRefs.__items__[]` → `StatModifierBehavior.Modifiers[]`。**
  这是「增益到底加了哪个属性」的唯一通路：`{ Stat, Type:0 加法, Value.Base.value, Value.PerLevel.value }`。
- **名字会骗人，一律按 `Stat` 号落地。** 1.2.0 的 `FrostmindPotion` 不是冰伤而是 **CDR +10%**（Stat 13），
  `StormheartPotion` 不是闪电而是 **减蓝耗 +10%**（Stat 37），`CinderbloodPotion` 不是火伤而是 **生命 +15%**（Stat 42）。
  按名字猜会做出三个全错的增益。
- **Stat 枚举的真源在 `Deskrawl-Reverse/docs/02-属性系统与枚举.md`**（47 行表），不要用猜的号段。
- **混淆包装要拆 `.value`。** `Enemy.json` 里的血量是
  `{"__type__":"ObscuredLong","value":250}`，直接读字段拿到的是对象不是数。
- **身份靠 `_pathid` 反查，不要靠 `_name`。** `Enemy.json` 的 `_name` 全是空串。

### 2. Windows 上的取证脚本

- **`Test-Path` 骗人。** 判定「脚本有没有产出结果」要同时看 mtime 与文件首行内容，
  同名旧文件会让「跑过了」变成假象。
- **PowerShell 输出中文会乱码**（`Get-Content` 默认编码问题）。读文件用
  `[IO.File]::ReadAllText($p, [Text.Encoding]::UTF8)`，或干脆写 node 脚本。
- **`Get-ChildItem -Recurse` 遇到 `node_modules` 会刷出几万行。**
  `src/Desktop/**/bin` 与 `obj`、以及 `node_modules/` 都会刷出几万行，列目录一律限定层级或跳过它们。
- **前端脚本在 node 里跑要补 window 壳**：`vm.runInContext('var window = globalThis;')`，
  然后按 `data.js → affix.js → runes.js → minion-data.js → engine.js` 顺序注入（`store.js` 只有测试才需要）。

### 3. 引擎侧接新机制

- **`*ToMods` 一律在 caps 钳制之前调用。** 真源的增益都是加法，顺序上不影响结果，
  但放在钳制之后就会绕过上限（85% 暴击 / 80% CDR / 90% 减伤）。
- **判断一条增益属于哪条口径，看它作用在谁身上，不看它叫什么。**
  作用在自己输出上的固定增益（药水、附魔、符文套装、天赋）→ **两条口径都照吃，不摊覆盖率**；
  作用在敌人身上的状态（易伤、碎霜、静电、脆裂、健康/受伤）→ 单跳取命中瞬间 0/1、周期取覆盖率。
- **三态字段不许被 `num()` 洗平。** 本仓库目前只有 `gear.weaponDamage` 一个：
  `null` = 未指定（按 DPS÷速度兜底）、`>0` = 确定值、`0` 一律当未填清成 `null`。
  `num(null, null, 0)` 会把它压成 0，结果就是**整站 DPS 归零**——这条已经让「刷新页面归零」复现过一次。
  新增可空数值字段时，`Store.normalize` 里必须给它单独的清洗分支。

### 4. 不变量测试怎么写才有用

- **只测「变大」不够，必须测「不该变大的没变大」。**
  药水/附魔那 7 条里真正有价值的是「威能只加强力攻击池（普攻 `basic` 必须不变）」
  「槽位错放的增益被忽略」「未知 id 不影响数值」——这三条抓的是**白拿收益**类 bug。
- **每次都要有反例型断言。** 只断言 `b > a` 的测试在「所有池子一起涨」时会全绿。
- **新测试要能指出具体字段名**，失败信息写成 `strong 156.8（应为 156.8）` 这种，别只写 `false`。

### 5. 前端状态为什么要过 `recomputeAll`

- `scheduleDraft()`（700 ms 防抖 → `Store.saveDraft`）**只在 `recomputeAll()` 末尾和 3 个显式位置被调用**。
  任何只改 `state.*` 再单独调一个 `render*()` 的写法都**不会持久化**，刷新即丢。
  历史 bug：单跳状态勾选、单跳暴击、单跳技能三处都是这么丢的。
- **下划线开头的 `_xxx` 是 UI 临时态**，既不在 `PERSIST_KEYS` 也不在 `Store.normalize` 里，
  天然不持久。想让用户的选择活过刷新，就必须提升为正式字段并三处同步：
  `state` 默认值 + `PERSIST_KEYS` + `Store.normalize`（含 `SHORT` 短键与分享码）。

### 6. 浏览器验证

- **元素 id 去 `index.html` 里查，不要按语义猜。** 伤害页的大数字是 `#dmBig` / `#dmUnit`，
  不存在 `#singleBig` / `#cycleBig`；口径切换是 `#dmScope button[data-dm="cycle"|"single"]`。
- **没切到页签时页面不渲染，读到的 `—` 是「没渲染」而不是「算出来是 0」。**
  先 `document.querySelector('nav button[data-tab="damage"]').click()` 再读。
- **两个浮层容器别混**：装备词条是 `#eqPicker`（选项 `.eq-aff[data-pick]`），
  通用技能选择是 `#pickAll`。
- **批量点按钮会卡死**：碰到求解器的「开始计算」会阻塞十几分钟。遍历按钮时必须按文本/选择器跳过重活。

### 7. 产物同步的唯一判据

`git diff --exit-code` 在「产物已改、还没提交」时必然非零，**不能**当同步判据。
可靠做法是幂等性：对 `deskrawl-lab.html` / `kb.json` / `kb-data.js` / `knowledge/*.md`
取 SHA256 → 重跑生成 → 再取一次 → 必须逐字节相同。

### 8. 桌面端（WPF）开发

桌面端在 `src/Desktop/`（工程 `DeskrawlLab.App`，`net8.0-windows`，WinExe）。它**不含任何算法**，
起一个 node 子进程跑 `deskrawl-damage-lab/bridge.mjs`，用 stdio 上的一行一条 JSON 取数。
架构与桥协议见 `src/Desktop/ARCHITECTURE.md`。以下每条都是 2026-12-02 重做桌面端时真踩到的。

- **禁止用 shell 文本管道改写含中文的源码文件。** 本机默认 shell 是 **Windows PowerShell 5.1**，
  它把无 BOM 的 UTF-8 当 GBK 解码：`Get-Content -Raw` 读进来已经是乱码，再用
  `Set-Content -Encoding utf8` 写回就是「乱码 + 可能吃掉引号」的双重损坏，中文源码立刻语法错误。
  本次就是这么把 `engine.js` 写坏、最后从 git 恢复的。**改文件一律用编辑器/补丁工具做字面替换**，
  临时校验用 `node --check` 而不是肉眼比对。必须走 shell 时用
  `[IO.File]::ReadAllText($p, [Text.Encoding]::UTF8)` / `WriteAllText` 显式指定编码。
- **`.ps1` 不能直接 `&` 运行。** 执行策略是 Restricted，报「无法加载文件，因为在此系统上禁止运行脚本」。
  用 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File xxx.ps1` 显式绕过（只对本次进程生效，
  不要改机器策略）。
- **本机 .NET SDK 是用户级安装，不在 PATH 默认位置。** `dotnet.exe` 在 `%LOCALAPPDATA%\dotnet\`，
  系统 `C:\Program Files\dotnet` 只有运行时、**没有 SDK**，直接调 `dotnet` 可能命中运行时而报
  「找不到可用于构建的 SDK」。脚本里要优先 `%LOCALAPPDATA%\dotnet\dotnet.exe`、找不到再退回 PATH
  （`src/Desktop/build.cmd` 就是这么写的）。反过来，只装了运行时的机器能**运行**已编译的 exe，
  所以「本机能跑」不等于「本机能构建」。
- **WPF 是 WinExe，崩溃时没有任何控制台输出。** 启动失败的表现是「进程在、窗口没有」，异常要么在
  `InitializeComponent()` 里被吞、要么随笔误退出。排查必须显式拿退出码与 stderr：
  `cmd /c "...\DeskrawlLab.exe > out.log 2> err.log & echo EXIT=%ERRORLEVEL%"`。只盯窗口是否出现，
  会把「XAML 解析失败」误判成「引擎没起来」。
- **XAML 的 `ResourceDictionary` key 不能重名。** 笔刷 `x:Key="Muted"` 与样式 `x:Key="Muted"` 同时存在，
  `InitializeComponent()` 会抛 `XamlParseException: Item has already been added`——再叠上一条，
  界面上什么都不显示，看起来像白屏。给资源起名时按「笔刷 / 样式 / 模板」加前缀，改完先跑一遍构建 +
  真机启动看窗口。
- **从自动化 shell 里 `Start-Process` 启动 GUI 会让 shell 一直等子进程退出**（命令卡死十几分钟）。
  要分离启动：`cmd /c start "" "...\DeskrawlLab.exe"`，然后另起命令查进程/截图。
  截图验证用 Win32 `GetWindowRect` + `Graphics.CopyFromScreen`，并且**先 `SetProcessDPIAware()`**，
  否则 125% 缩放下截到的是窗口左上角的一块错位区域。
- **桌面端不许实现任何算法。** `Engine.singleShot` / `Engine.singleShotAll` 是单跳口径的唯一落点，
  `bridge.mjs` 只做「组装 cfg / 取数 / 整形」，WPF 只做排版。加新页面时先问「这个数引擎里有没有现成
  函数」，有就加一个桥方法，没有就改引擎并跑回归——**绝不能**在 C# 里重写一遍乘区。
  理由很直接：两份实现必然漂移，而数值红线要求网页端、桌面端、命令行给出同一个数。

- **验收截图不用手点四层。** `DeskrawlLab.exe --page=0 --class=hunter --skill=h_poison --shot=x.png`
  会在启动时直接停在指定页 + 指定技能 + 指定构筑参数上，然后自渲染出图并退出。
  `--page` 0 单跳 / 1 全技能 / 2 装备 / 3 符文 / 4 天赋 / 5 关于；`--class` 与 `--skill` 只影响首屏，
  不传就是正常启动。WinExe 用 `cmd /c start ""` 分离启动后再等几秒取文件。

## 改动后必跑

```bash
node deskrawl-damage-lab/agent/tools/build-kb.mjs       # 重建知识库
node deskrawl-damage-lab/build-standalone.mjs           # 重建单文件
node deskrawl-damage-lab/agent/tools/calc.mjs --check   # 自洽校验（必须 PASS）
node deskrawl-damage-lab/agent/tools/invariants.mjs      # 不变量体检（必须全通过，当前 78 条）
node deskrawl-damage-lab/agent/tools/test-brittle.mjs    # 已裁决的乘法结构
node deskrawl-damage-lab/agent/tools/reconcile.mjs --write   # 对账表：探针/落点/台账三项都不能红
node deskrawl-damage-lab/agent/tools/ability-pct.mjs --check # 技能倍率 × 真源表（7 条已知结构差异见文件头 KNOWN）
git status --porcelain                                   # 产物没同步会有输出（含未跟踪文件）
```

### 技能倍率的真源怎么重新取

`agent/truth/ability-pct.json` 是生成物，不是手写的：读每个 `AbilityData` **自己的** `_managedRefs.__items__` 里的
`DamageEffect`，用 `AttackScaling.Base` 与 `.PerLevel` 算 10 级值 = `(Base + 9 × PerLevel) × 100`。

三个容易踩的点：
- **只读这个能力自己的引用表，别用「全库 hash 注册表 + 深度展开效果图」**。共同引用不等于同一份数据：
  我这么做过一次，英勇打击被展开到别的技能共享的默认效果上，读成 340%（真值 107%），差点把 8 条本来正确的数值改错。
- `AbilityData.Effects` 里只有哈希，哈希到对象的映射散落在所有 dump 文件的 `_managedRefs.__items__` 里；
  但**它是「谁引用了谁」的全集，不是「这个技能用什么」**——用途仅限追嵌套（投射物 onhit、连击 OnHitEffects）。
- `ObscuredFloat` 要取 `.value`，不是 `.hiddenValue`（后者是混淆后的整数）。

一个技能可能挂多个 `DamageEffect`：主段 + 溅射段（震地击 107.5 + 174）、双元素（烈焰闪电 87.5 火 + 78 雷）、
连击第三段（武僧连击 380 + 122.5）。我们的 `pct` 只记主段，段数与连击由 `hits` / `combo` 另算，对账时命中任意一段即算一致。

提取脚本在 `.workbuddy/effect-pct.cjs`（未入库，依赖 `C:\Code\Deskrawl-Reverse` 与 UnityPy）。
`DamageEffect` 里 `IsDirect` / `CanCrit` / `DamageType` 也要一起读——DoT 的暴击与否就是从这里判的。

`invariants.mjs` 是与 `calc --check` 互补的一层：`--check` 验"同一条公式两次算得一样"，
它验"这条公式有没有人消费、方向对不对"。加新词条/传奇/天赋时，字段写进 `s` 但没人读
（旧版 `flags.thornsPct` / `thornsFromArmor` 就是这样）只有这一层能抓到。

高风险改动（`engine.js` 的 `simulate`/`aggregate`、`rankAffixes`、`findAb` 副作用、求解器评分）
前后必须跑 `baseline.mjs --compare baseline-before.json`，逐项确认 diff 在预期内。

## CI 覆盖（`.github/workflows/verify.yml`）

CI 在**仓库根 cwd** 执行上面的必跑清单（重建产物 / `--check` / `invariants` / `test-brittle` / 产物同步），
并额外守住六类历史事故：

| 检查 | 守的是哪次坑 |
| --- | --- |
| 单文件无 `<script src=` 且内联数 = `index.html` 引用数 | 受限预览里相对路径加载失败，app 不初始化 |
| 知识库 / `kb.json` / `kb-data.js` 无 `undefined`/`NaN` | `d18833d` 生成物读到已删除字段 |
| 全部前端与工具脚本 `node --check` | 前端逻辑改动占提交历史大半，此前零语法门禁 |
| 根视角文档命令路径 + 三条 Skill 冒烟（自洽/秒伤/单跳） | `1ea80db` / `52ab7b0` 的 cwd 假设 |
| `git status --porcelain`（含未跟踪文件） | `git diff --exit-code` 看不到新增生成物 |
| `bridge.mjs` 语法 + WPF 工程结构 / 引擎随包路径 | 开发路径 ≠ 打包路径时，装完的 exe 找不到 `core\bridge.mjs`（路径假设类事故的变体） |

`baseline.mjs --compare` **不进 CI**：它只打印 diffs、不做通过判定，而 `baseline-before.json`
是历史快照，正常改动也会带来预期 diff，当门槛会长期误报。高风险改动仍按要求人工逐项确认。
`src/Desktop/` 同理只做零依赖的**静态**校验（sln/csproj 结构、`<CoreScripts>` 里每个引擎文件真实存在、
`bridge.mjs` 在清单里、`LinkBase="core"` 使它能被拷进产物），CI 不装 .NET SDK、不编译、不跑 GUI；
WPF 的编译错误由本地 `src/Desktop/build.cmd` 立刻暴露（那份脚本会自己探 `%LOCALAPPDATA%\dotnet\`）。

**`build.cmd` 默认编 Release**（`build.cmd debug` 才是 Debug）。所以截图、验收、发布一律用
`src\Desktop\DeskrawlLab.App\bin\Release\net8.0-windows\DeskrawlLab.exe`；
`bin\Debug\` 里的产物可能是几小时前的旧二进制，拿它截图会得出「改动没生效」的假结论——
这个坑真的踩过：加了按钮、编译 0 错误、截图里却没按钮，原因是截的是 `Debug` 那份旧 exe。
判断依据不要用「文件在不在」，用 `DeskrawlLab.dll` 的 `LastWriteTime`。

> 新增校验工具时必须同时做两件事：写进上面的必跑清单、**加进 `verify.yml`**。
> `invariants.mjs` / `test-brittle.mjs` 都曾「工具早就有、CI 一直没跑」。
