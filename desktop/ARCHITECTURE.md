# 桌面端架构与宿主桥协议

> 面向要改桌面端结构的人。只想构建/运行，看同目录的 `README.md`；
> 引擎口径看项目手册 01（游戏机制）与 `SKILL.md`；
> 桌面端工程约束与踩坑见项目手册 02「桌面端实现约束」、手册 01-AI执行版「取证与调试」。

## 一、它是什么（WPF 壳 + WebView2 承载同一份 web 前端）

`desktop/` 是一个 **C# WPF 壳**（WinExe，`net8.0-windows`）：窗口里只有一个铺满的
`wv2:WebView2` 控件，加载 `dist/deskrawl-lab.html` —— 与网页端**同一份**单文件页面
（`node tools/flow.mjs build` 从 `web/` 产出，构建时由 csproj 拷到输出目录 `web\`）。
方案中心、诊断台（总览 / 技能轴 / 状态轴 / 单发验算）、取舍台、配点台、最优台、验算台
在桌面端与网页端是同一套实现、同一套数字，桌面端不再另写原生页面。

桌面端只额外做网页做不到的原生能力：

| 能力 | 实现 | 页面入口 |
| --- | --- | --- |
| 只读读取运行中的 Deskrawl 游戏内存 | `Services/MemoryReader.cs` + 嵌入的 `truth/memory-map.json` | 右下角「桌面端原生 · 读取游戏构筑」→ 从游戏内存读取 |
| 读取存档文件（系统文件对话框选 JSON） | `Services/SaveReader.cs` | 同上面板 → 读取存档文件… |
| 启动/加载/错误过渡壳、重试、用默认浏览器打开网页版 | `MainWindow.xaml` 的 Shell | 启动期 |

**它不含任何算法。** 界面与全部计算逻辑都在页面 JS 里：`dist/deskrawl-lab.html` 原样内联了
`engine/`（`data / affix / runes / minion-data / engine / solver / combo-solver`），WebView2 里的页面
直接调用与网页端同一份 `engine/` 函数计算，数字逐位一致。原生侧只做「读进程内存 / 读存档文件 →
用 node 子进程跑 `core\bridge.mjs` 的 `cfgFromMemory` / `cfgFromSave` 整成 cfg」，再经 host bridge
交给页面，由 `web/src/native-bridge.js` 用 `M.stateFromCfg` 写回与手动编辑完全相同的状态模型，
随后 `App.touch() / App.flush()` 走同一引擎重算与自动保存。C# 不算伤害、不维护数值表。

**架构迁移（2026-12-29）**：旧版是「左侧导航 + 右侧内容宿主」的原生 WPF 六页（单跳计算 /
全技能单发 / 装备 / 符文 / 天赋 / 关于，各自调 bridge 的 `calc` / `allSkills`），
与网页端是两套实现，能力长期落后。现在：`MainWindow` = WebView2 填满 + 过渡 Shell；
旧 `Views/*` 不再被 `MainWindow` 装载。旧件未删的原因：`Services/LabSession.cs`、`BuildStore.cs`、
`Models/*` 仍被 `App.xaml.cs` 的 `--save-test` / `--mem-test` 自检使用；`Views/RunesView.xaml.cs`、
`Views/SingleShotView.xaml.cs` 的文案表仍被 `tools/check-runes.mjs`、`tools/check-trigger-chains.mjs`
读取。要清理这些旧件，须同时迁移上述引用。

## 二、目录与随包

```
desktop/
├─ README.md / ARCHITECTURE.md
├─ DeskrawlLab.sln
├─ build.cmd                     # 构建（缺 dist 且 PATH 有 node 时先 flow build）
├─ run.cmd                       # 构建 + 分离启动（cmd start，不阻塞 shell）
├─ publish.cmd                   # self-contained single-file 发布 + 校验 web\core\exe 齐全
└─ DeskrawlLab.App/
   ├─ DeskrawlLab.App.csproj     # WinExe / net8.0-windows / AssemblyName=DeskrawlLab / WebView2 包
   ├─ app.manifest               # DPI 感知等
   ├─ App.xaml / App.xaml.cs     # 全局资源字典（PosterBrush 等）、入口、海报自检、--save-test / --mem-test
   ├─ MainWindow.xaml / .cs      # WPF 壳：WebView2 + 过渡 Shell + 宿主桥 + 自动化参数 + 截图
   ├─ Services/
   │  ├─ CoreClient.cs           # node 子进程 + JSON-RPC 客户端（引擎唯一 IO 层）
   │  ├─ MemoryReader.cs         # 只读内存：进程定位/指纹校验/双读一致/壳·词条·属性池解析 + Probe
   │  ├─ SaveReader.cs           # 存档定位、解密解压、解析
   │  ├─ LabSession.cs           # 旧页/自检用的会话状态（App.xaml.cs --save-test/--mem-test）
   │  └─ BuildStore.cs           # 旧页/自检用的构筑存取
   ├─ Models/                    # 旧页/自检用的 DTO
   ├─ Views/                     # 旧 WPF 页（不再装载；两处文案表仍被 tools 检查）
   ├─ Res.cs / DarkTitleBar.cs   # 资源助手 / 深色标题栏
web/
├─ src/native-bridge.js         # 页面侧原生桥（仅 WebView2 环境生效；web/index.html 末尾引入）
└─ index.html / src/* / styles.css  # 与网页端同一份前端
dist/deskrawl-lab.html          # flow build 产物（桌面端与网页端共用）
```

`DeskrawlLab.App.csproj` 的随包清单：

- `PackageReference Include="Microsoft.Web.WebView2"`：WebView2 托管包；
- `Content ..\..\dist\deskrawl-lab.html` → `Link="web\deskrawl-lab.html"`，
  `CopyToOutputDirectory` / `CopyToPublishDirectory` 均为 `PreserveNewest`，且 `ExcludeFromSingleFile="true"`：
  界面随构建与发布进 `web\`。单文件发布默认会把 `Content` 压进 exe，不加这条 `publish` 目录就没有
  `web\deskrawl-lab.html`，页面起不来；`check-desktop-assets` 守着这一点；
- `CoreScripts` → 输出目录 `core\`：`engine/` 的 JS（`data / affix / runes / minion-data / engine / bridge`）。
  页面里的计算用 `dist` 内联的同一份 `engine/`；`core\` 这组供 `CoreClient`（node 子进程）跑
  `bridge.mjs` 的 `cfgFromMemory` / `cfgFromSave` 与 `App.xaml.cs` 的离线自检，桌面端只认这一份算法；
- `Resource` 两张海报（与 web 同一份 `assets/poster-rooftop*.jpg`，编进程序集；壳层过渡页用 `PosterBrush`）；
- `EmbeddedResource truth/memory-map.json`：内存字段偏移 / 方法锚点 / 属性转换表，运行时与游戏程序集
  SHA-256 比对。

`build.cmd`：缺 `dist\deskrawl-lab.html` 且 PATH 上有 node 时先跑 `node tools\flow.mjs build`；再 `dotnet build`；
成功后校验输出目录的 `DeskrawlLab.exe` 与 `web\deskrawl-lab.html` 都在。
`publish.cmd`：`dotnet publish -r win-x64 --self-contained -p:PublishSingleFile=true …`，
并校验 `core\bridge.mjs`、`DeskrawlLab.exe`、`web\deskrawl-lab.html` 都在；node 随包时拷 `core\node.exe`。

`CoreClient` 找引擎目录：`<exe 目录>\core\bridge.mjs` → 向上最多 10 层找 `engine\bridge.mjs` → 抛错。
node 顺序：`<core 目录>\node.exe` → `<exe 目录>\core\node.exe` → PATH 上的 `node`。
`MainWindow` 在页面就绪后创建 `CoreClient`，`Closed` 时 `Dispose`（`Kill(entireProcessTree: true)`）。

## 三、页面加载与宿主桥协议

### 3.1 加载

1. `CoreWebView2Environment.CreateAsync(null, userDataFolder)` → `EnsureCoreWebView2Async(env)`。
   user data folder（`PickUserDataFolder`）：`--udf=<path>` 指定 → `%LOCALAPPDATA%\DeskrawlLab\WebView2[-auto]`
   → `%TEMP%\DeskrawlLab\...` → `<exe 目录>\webview-data\...`，逐个建目录写探针取第一个可写的
   （受限沙箱或便携场景也能启动；自动化模式用 `-auto` 后缀与交互模式隔离）。
2. `core.SetVirtualHostNameToFolderMapping("deskrawl.app", <exe 目录>\web, Allow)`，导航到
   `https://deskrawl.app/deskrawl-lab.html`：页面内联脚本与资源走同源虚拟主机，不依赖 `file://` 权限。
3. 宿主轮询 `Web.ExecuteScriptAsync("window.__DL_NATIVE_PROBE__()")`，页面 `ready` 且 `dps > 0` 后
   隐藏 Shell 露出 WebView2。超时（默认 45s，`--timeout=` 可改）→ 显示「页面没有就绪」+ 重试 / 用默认浏览器打开。
4. 缺 Runtime → 「缺少 WebView2 运行时」壳 + 安装指引（`winget install Microsoft.EdgeWebView2Runtime`），
   退出码 `3`；缺 `web\deskrawl-lab.html` → 提示先 `flow build`，退出码 `1`。

配置（`ConfigureCore`）：关状态栏 / 右键菜单 / 缩放 / 内置错误页，开 DevTools 与 WebMessage；
`NavigationCompleted` / `ProcessFailed` 失败进壳层；新窗口请求交给系统默认浏览器（外链不占 WebView）。

### 3.2 host bridge 协议

`window.chrome.webview` 只在 WebView2 宿主里存在；`web/src/native-bridge.js` 检测到它才挂
`window.DeskrawlNative` 并渲染右下角入口药丸。普通浏览器下该文件直接 return：
`window.DeskrawlNative === undefined`，网页端无任何变化（`tools/visual/gate.mjs` 有断言）。

- 页面 → 宿主：`chrome.webview.postMessage({ id, cmd, ... })`。
- 宿主 `OnWebMessageReceived` → `Task.Run(HandleCommandAsync)` → `PostWebMessageAsJson({ id, ok, ... })`
  回同 `id`；页面 `request()` 按 `id` 匹配并用超时兜底
  （`status` 6s / `memoryStatus` 12s / `importMemory` 90s / `importSave` 600s）。
- 已知命令：

| cmd | 参数 | 响应 | 说明 |
| --- | --- | --- | --- |
| `status` | — | `{ok:true, host:'deskrawl-wpf', hostVersion, webview, memoryImport:true, saveImport:true, route, dist, runtime}` | 宿主握手/能力声明（不轮询） |
| `memoryStatus` | — | `{ok, code, pid, message, hint, note}` | 只读探测：找进程 + 指纹 + 可读性；不可读也回 `ok:false`、不抛 |
| `importMemory` | — | `{ok:true, cfg, meta}` 或 `{ok:false, code, message, hint}` | `MemoryReader.Read()` → bridge `cfgFromMemory` → 回 cfg + meta（来源/模式/快照时间/件数/警告） |
| `importSave` | — | `{ok:true, cfg, meta}` / `{ok:false, code:'cancelled'}` / 失败对象 | 系统文件对话框选文件 → `SaveReader` 解密解压 → bridge `cfgFromSave` |

- 页面 `applyCfg`：用 `M.stateFromCfg(cfg, prev)` 写回状态（保留场景输入），失败回滚到导入前并提示；
  同一 cfg 只应用一次，成功后原生面板列出「来源 / 快照时间 / 装备·仓库·背包件数 / 主属性与 DPS 前后」
  供核对；导入后的方案走页面自己的自动保存与方案库路径（不另起存储）。
- 失败分类在宿主 `ClassifyFailure`（按异常消息）：`no-process`、`access-denied`、`fingerprint`、
  `verify-failed`、`not-loaded`、`wrong-arch`、`engine-failed`、`save-failed`、`read-failed`；
  页面面板把 `code` 映射成中文提示（`HINTS`），不把原始异常直接甩给用户。
- 限流：页面同一时间只允许一个导入（`state.busy`），内存导入点击后 1 秒内再次点击按 `throttled` 拦截；
  桌面端不在后台轮询游戏内存。
- 自动化夹具：`--fixture=memory|save` 让宿主真的走一遍 `LoadMemoryCfgAsync` / `LoadSaveCfgAsync`，
  把结果按 `{__hostEvent:'fixture', kind, ok:true, cfg, meta}`（或 `{kind, ok:false, code, message, hint}`）
  发给页面，走同一条 `applyCfg` 路径，等 `__DL_NATIVE_PROBE__.fixture` 回报；
  `--fixture-file=<json>` 直接把 `{kind, ok, cfg, meta}` 或失败对象发给页面，不依赖游戏进程或存档文件。

### 3.3 探针与 `--shot` 截图

- `--probe=<json>`：宿主用 `Web.ExecuteScriptAsync("window.__DL_NATIVE_PROBE__()")` 读页面探针，连同宿主状态
  （`ok / state / mode:'webview2' / webview / udf / dist / shot / shotExists / shotBytes / elapsedMs / log / page`）
  写 JSON。`page` 来自 `native-bridge.js` 的 `__DL_NATIVE_PROBE__`：
  `ready / appReady / bootFail / hasState / hasView / view / route / title / stateCls / stateName / dps / err / errors / native / hasNative / dock / fixture / lastImport / scrollW / vw`。
- `--shot=<png>`：页面就绪（及夹具完成）后 `CoreWebView2.CapturePreviewAsync(PNG, stream)` 抓 WebView 表面，
  校验 PNG 非空后写文件。它不依赖 WPF 窗口渲染或桌面合成（旧 `RenderTargetBitmap` 截图环境不稳的问题因此绕开），
  后台/自动化环境可用；截图为窗口客户区像素（约 1424×861，非整窗含标题栏）。
- 退出码：`0` 成功；`1` 启动异常/缺页面；`2` 页面未就绪/截图失败/夹具失败；`3` 缺 WebView2 Runtime。
  交互模式（无自动化参数）不自动退出。

### 3.4 自动化参数（全部落文件；WinExe 无控制台）

| 参数 | 作用 |
| --- | --- |
| `--route=<path>` | 打开 `https://deskrawl.app/deskrawl-lab.html#/<path>`；默认 `plan`；如 `diagnose/overview`、`allocate`、`optimize`。未知路由回落 `plan`（`NormalizeRoute`） |
| `--shot=<png>` | `CapturePreviewAsync` 截图 |
| `--probe=<json>` | 写探针/报告 |
| `--fixture=memory\|save` | 走真实原生导入（`save` 需 `--fixture-save=<file>`；`memory` 无游戏进程时按 `no-process` 失败，退出码 2） |
| `--fixture-file=<json>` | 直接把夹具消息（`{kind, ok, cfg, meta}` 或失败对象）发给页面；验收原生导入全链路用 |
| `--fixture-save=<file>` | `--fixture=save` 用的存档文件 |
| `--udf=<dir>` | 指定 WebView2 用户数据目录（自动化隔离 localStorage；gate 每条路由用独立目录） |
| `--width= --height=` | 窗口尺寸（默认 1440×900） |
| `--timeout= --settle=` | 页面就绪超时（默认 45000ms）/ 就绪后额外静置（默认 1200ms） |

`tools/visual/gate.mjs` 的 WPF 段按上述参数逐路由跑 exe、读探针与截图：
`shoot-wpf [--routes=...] [--no-build]` / `check-wpf [--routes=...] [--no-build]`。
旧 `--shot --page=N` 六页与 `桌面-*` 参考图已退役（`REF.wpf` 与 web 共用设计参考，`compare --kind wpf` 生成
`wpf-<route>.png` 与设计稿的并排卡）。`check-wpf` 断言：进程退出码、`mode=webview2`、页面就绪、
`view/route` 命中、`dps > 0`（有 web 探针时与 web 逐位对拍）、`errors` 为空、`native/hasNative`、
`dock` 可见、无横向溢出、`webview` 版本、截图非空白/深色底/主色 token/尺寸；并校验输出目录的
`web\deskrawl-lab.html` 与 `dist` 逐字节一致（不一致会重建一次兜底）。

## 四、为什么用 WebView2 + node 子进程，而不是把界面/引擎翻成 C#

1. **两份实现是这套项目最贵的 bug 类型**。旧桌面六页与网页端各自排版、各自调 bridge，
   结果口径更新（单跳/群体、几何门控、状态轴、uptime…）永远先在网页端落地，桌面端「完成度更低」。
   现在界面只有一份 `web/` → `dist/`，桌面端就是它的宿主。
2. **引擎同样只有一份**：`web/index.html` 直接加载 `engine/` 的 JS，`tools/build-standalone.mjs`
   把它们原样内联进 `dist/deskrawl-lab.html`；WebView2 里页面算出的数与浏览器里逐位一致（gate 逐路由对拍）。
   C# 不实现算法、不维护数值表。node 子进程只留给原生导入：`cfgFromMemory` / `cfgFromSave` 这类
   「原始内存/存档 → cfg」的字段映射仍在 `engine/bridge.mjs` 里，由 `CoreClient` 调，C# 不做映射；
   `App.xaml.cs` 的离线自检（`--save-test` / `--mem-test`）也走同一条 `CoreClient` 通道。
3. **原生只保留真正需要 OS 权限的部分**：读别的进程内存（`ReadProcessMemory` + 指纹 + 双读一致）、
   读存档文件、文件对话框、窗口/运行时壳。这些经 host bridge 以 JSON 暴露，页面不接触文件路径与句柄。

代价与纪律：

- WebView2 依赖本机安装 Edge WebView2 Runtime（Win10/11 通常自带；缺时壳层给安装指引，不静默失败）。
- 多一个 node 子进程要管生命周期（`Closed` → `Dispose` → `Kill(entireProcessTree)`）；
- 自动化必须严格「落文件 + 退出码」：WinExe 没有控制台，`--shot/--probe/--fixture*` 是 gate 的唯一观测面；
- 页面侧改动仍归 `web/`，桌面端只通过 `web/src/native-bridge.js` 与 `window.DeskrawlNative` 接触原生。

## 五、新增一个能力 / 改 bridge

**页面能力**（新页面、新交互、新计算）只改 `web/` 与 `engine/`，`flow build` 后桌面端自动获得——
这是本轮架构迁移的目的；不要为新页面加 WPF 控件。

**新增原生能力**（例如新增一种导入格式）：

1. C# `MainWindow.HandleCommandAsync` 加一个 `cmd` 分支（必要时加 `Services/*` 解析器）；
2. `web/src/native-bridge.js` 的 `api` 加同名方法并在面板里加按钮/结果展示；
3. 结果经 `M.stateFromCfg` 写回页面状态（或新状态入口），走页面现有重算/保存路径；
4. 更新 `tools/check-desktop-assets.mjs` 的接线断言（桥方法/面板标记）与本页 §3.2 表；
5. `desktop\build.cmd` + `node tools/visual/gate.mjs check-wpf` + `node tools/flow.mjs verify`；
   原生导入链路必须有夹具（`--fixture=...` 或 `--fixture-file`）可离线验收。

**新增/修改桥方法**（`engine/bridge.mjs`）：照旧只做「组装 cfg → 调引擎 → 扁平 JSON」，
不改 C# 算法；页面侧直接调用即可（桌面端与网页端同一条调用路径）。

## 六、常见故障对照

| 现象 | 大概率原因 | 处理 |
| --- | --- | --- |
| 壳层停在「缺少 WebView2 运行时」 | 本机未装 Edge WebView2 Runtime | 按壳层指引安装（`winget install Microsoft.EdgeWebView2Runtime`）后点重试 |
| 壳层停在「缺少网页资源」 | 输出目录没有 `web\deskrawl-lab.html` | 仓库根跑 `node tools/flow.mjs build`，再 `desktop\build.cmd` |
| 壳层停在「页面没有就绪」 | 页面 JS 启动报错 / 引擎没出数 / 超时 | 看 `--probe=` 的 `page.errors`、`page.err`；开发时开 DevTools（`--devtools` 或 F12 默认可用） |
| 壳层提示「无法创建 WebView2 用户数据目录」 | 受限沙箱/无写权限 | 传 `--udf=<可写目录>`；正常桌面环境会用 `%LOCALAPPDATA%\DeskrawlLab\WebView2` |
| `--fixture=memory` 退出码 2、`code:no-process` | 本机没有运行中的 Deskrawl 游戏 | 这是预期失败；离线验收用 `--fixture-file`，或启动游戏后走真实读取 |
| 读内存提示「游戏版本不匹配」 | 游戏更新后 `truth/memory-map.json` 指纹不符 | 更新桌面端 / 内存映射；或改用存档读取 / 手动输入 |
| 读内存提示「值域校验失败」/「重试后仍不一致」 | 游戏处于加载/切图/结算或数值在变 | 回到角色界面稳定几秒再点；**不会**把可疑值写进方案 |
| 自动截图是窗口客户区大小（约 1424×861） | `CapturePreviewAsync` 抓 WebView 表面，不含标题栏与非客户区 | 正常；gate 按 `>=1200×700` 与宽高比≈1.6 断言 |
| `--probe` 没生成 / gate 超时 | 页面卡启动或壳层弹错 | 看 exe 目录 `deskrawl-webview.log`（或在 `--udf` 下的日志）；用 `--route=plan` 单路由排查 |
| exe 能运行但不能构建 | 只有运行时、没装 SDK | 装 .NET 8 SDK，或用 `%LOCALAPPDATA%\dotnet\dotnet.exe` |

## 七、已知遗留（截至 2026-12-29）

- **真游戏内存读取**：`--fixture=memory` 只验到「无游戏进程 → `no-process`」这一条真路径
  （`MemoryReader.TryFindProcess` 的 Toolhelp 枚举确实跑了：34 个进程里只命中自己，`firstErr=0`；
  错误经 `ClassifyFailure` 文案/提示落到页面）；真进程成功路径的最后一跳
  （`MemoryReader.Read()` 成功 + `cfgFromMemory` 全字段）在本机当前会话没有运行中的游戏，未实测。
  已有的成功链路证据是 `--fixture-file` 把真实内存 cfg（`.audit/desk-probe-cfg-mem.json` 的 `result`，
  包成 `{kind:"memory", ok:true, cfg, meta}`）经 host bridge 发给页面：`stateFromCfg → 引擎重算 → 面板展示`
  全通（DPS 39867142.42 → 1346091.50、主属性 802→832、法师 70 级 13 件 6 符文、β 逐件读取）。
  需要真游戏时按 `--fixture=memory` 同路径复验。
- **存档读取**：`--fixture=save` 用真实解密存档 `.workbuddy\save.json` 走通「文件对话框路径以外的全链路」
  （`SaveReader.LoadDecrypted → cfgFromSave → stateFromCfg → 重算`，DPS 134.6 万 → 7.3 万）；
  系统文件对话框本身是 WPF 标准 `OpenFileDialog`，自动化不点它。
- **旧件**：`Views/*`、`LabSession.cs`、`BuildStore.cs`、`Models/*` 仍随工程编译（原因见 §一）；
  旧 dialog 样式与 `App.xaml` 中为其保留的 key 未清理（`check-desktop-assets` 仍要求 xaml 引用的 key 可解析）。
- **发布**：`publish.cmd` 已通过隔离目录发布验证单文件产物含 `web\deskrawl-lab.html`（`ExcludeFromSingleFile`），
  并从发布目录启动拷出的 `.audit\wv\publish\DeskrawlLab.exe` 实跑通过（`--route=diagnose/overview`，DPS
  39867142.42、无控制台错误、原生桥注入）。本机受控会话里 `%TEMP%` 不可写，需设
  `DOTNET_BUNDLE_EXTRACT_BASE_DIR` 指向可写目录才能解包自带运行时；普通用户机不需要。
  默认输出目录仍是 `dist\`（旧约定），发布前确认不会覆盖仓库 `dist` 生成物。
