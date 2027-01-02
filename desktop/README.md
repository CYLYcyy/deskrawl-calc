# 破晓之眼 · 桌面端（WPF 壳 + WebView2）

这是「破晓之眼 · Deskrawl Oracle」（四个端统一名）的 **Windows 桌面客户端**（.NET 8 / WPF），也是四端里适合「读真实角色 + 复杂求解」的一端。

桌面端是 **WPF 壳 + WebView2 承载与网页端同一份 web 前端**（`dist/deskrawl-lab.html`，由 `node tools/flow.mjs build` 从 `web/` 产出，构建时拷到输出目录 `web\`）。
方案中心、诊断台、取舍台、配点台、最优台、验算台在两端是同一套实现、同一套数字；桌面端只额外提供网页做不到的原生能力（只读读取游戏内存、读取存档文件、系统文件对话框），经 WebView2 host bridge 暴露给页面。
**它不含任何算法**：页面直接调内联的 `engine/`；原生侧只把内存 / 存档原始数据经 `core\bridge.mjs`（node 子进程）的 `cfgFromMemory` / `cfgFromSave` 整成 cfg。引擎口径见 01 机制全解与 `SKILL.md`；产品需求见 `项目手册/02-产品需求/`。

## 依赖

- **.NET 8 SDK**：构建桌面端需要；`build.cmd` 优先探测用户级 `%LOCALAPPDATA%\dotnet\dotnet.exe`，找不到再用 PATH 上的 `dotnet`。
- **Microsoft Edge WebView2 Runtime**：运行桌面端需要。缺失时程序会显示安装指引（`winget install Microsoft.EdgeWebView2Runtime`），装完点「重试」即可，无需重装桌面端。
- **Node.js**：构建脚本与 engine 需要它；桌面端运行时用 `node` 跑 `core\bridge.mjs` 的 `cfgFromMemory` / `cfgFromSave`（`publish.cmd` 会把 `node.exe` 一起拷进 `core\node.exe`）。
- **NuGet**：首次 restore 需拉取 `Microsoft.Web.WebView2` 包。
- 没有 npm、没有前端构建步骤：界面产物由根目录的 `node tools/flow.mjs build` 产出，桌面端构建只靠 `dotnet build`。

## 构建与运行

仓库根目录双击 `build.cmd`：一次构建两个前端（网页单文件 + 桌面端）；未找到 .NET 8 SDK 时跳过桌面端并以 0 退出。

只构建桌面端（在仓库根或本目录都行）：

```bat
desktop\build.cmd
```

- `dist\deskrawl-lab.html` 不存在时，脚本会先跑 `node tools\flow.mjs build`；
- 默认 `Release`；需要 Debug 时传参 `desktop\build.cmd debug`；
- 构建成功后脚本会确认输出目录里 `DeskrawlLab.exe` 与 `web\deskrawl-lab.html` 都在；
- 退出码：`0` 成功 / `2` 未找到可用的 .NET 8 SDK（不是脚本坏了）/ 其它 = 真失败。

产物在 `desktop\DeskrawlLab.App\bin\<Config>\net8.0-windows\DeskrawlLab.exe`。

发布单文件（self-contained，自带 node）：`desktop\publish.cmd [out-dir]`（默认 `dist\`；建议先传独立目录再拷走）。
发布脚本会校验 `core\bridge.mjs`、`DeskrawlLab.exe`、`web\deskrawl-lab.html` 三样齐全。

```bat
desktop\run.cmd
```

`run.cmd` 会先检查产物，不存在就自动调 `build.cmd`，然后用 `start` **分离启动** GUI（cmd 不会卡住等窗口关闭）。默认 `Release`，也可以 `run.cmd debug`。不要直接在 cmd 里敲 `DeskrawlLab.exe`：那样 cmd 会一直等窗口关闭。

窗口右下角有「桌面端原生 · 读取游戏构筑」药丸：点开可「从游戏内存读取」或「读取存档文件…」；导入后沿用页面自己的状态模型自动重算并写入当前方案（与手动输入完全同一条路径）。

## 目录

```
desktop/
├─ README.md                      # 本页：构建 / 运行 / 协议 / 工程约束
├─ DeskrawlLab.sln
├─ build.cmd                      # 构建（缺 dist 且 PATH 有 node 时先 flow build）
├─ run.cmd                        # 构建 + 分离启动（cmd start，不阻塞 shell）
├─ publish.cmd                    # self-contained single-file 发布 + 校验 web\core\exe 齐全
└─ DeskrawlLab.App/
   ├─ DeskrawlLab.App.csproj      # WinExe / net8.0-windows / AssemblyName=DeskrawlLab / WebView2 包
   ├─ app.manifest                # DPI 感知等
   ├─ App.xaml / App.xaml.cs      # 全局资源字典（PosterBrush 等）、入口、海报自检、--save-test / --mem-test
   ├─ MainWindow.xaml / .cs       # WPF 壳：WebView2 + 过渡 Shell + 宿主桥 + 自动化参数 + 截图
   ├─ Services/
   │  ├─ CoreClient.cs            # node 子进程 + JSON-RPC 客户端（原生导入唯一 IO 层）
   │  ├─ MemoryReader.cs          # 只读内存：进程定位/指纹校验/双读一致/壳·词条·属性池解析 + Probe
   │  ├─ SaveReader.cs            # 存档定位、解密解压、解析
   │  ├─ LabSession.cs            # 自检用会话状态（App.xaml.cs --save-test/--mem-test）
   │  └─ BuildStore.cs            # 自检用构筑存取
   └─ Models/                     # 自检用 DTO
web/src/native-bridge.js         # 页面侧原生桥（仅 WebView2 宿主内生效；web/index.html 末尾引入）
dist/deskrawl-lab.html           # flow build 产物（桌面端与网页端共用）
```

**它是什么**：`desktop/` 是一个 C# WPF 壳（WinExe，`net8.0-windows`）：窗口里只有一个铺满的 `wv2:WebView2` 控件，加载 `dist/deskrawl-lab.html`。桌面端额外做三件网页做不到的事：

| 能力 | 实现 | 页面入口 |
| --- | --- | --- |
| 只读读取运行中的 Deskrawl 游戏内存 | `Services/MemoryReader.cs` + 嵌入的 `truth/memory-map.json` | 「桌面端原生 · 读取游戏构筑」→ 从游戏内存读取 |
| 读取存档文件（系统文件对话框选 JSON） | `Services/SaveReader.cs` | 同上面板 → 读取存档文件… |
| 启动/加载/错误过渡壳、重试、用默认浏览器打开网页版 | `MainWindow.xaml` 的 Shell | 启动期 |

**不含算法**：界面与全部计算逻辑都在页面 JS 里：`dist/deskrawl-lab.html` 原样内联了 `engine/`（`data / affix / runes / minion-data / engine / solver / combo-solver`），WebView2 里的页面直接调用与网页端同一份 `engine/` 函数计算，数字逐位一致。原生侧只做「读进程内存 / 读存档文件 → 用 node 子进程跑 `core\bridge.mjs` 的 `cfgFromMemory` / `cfgFromSave` 整成 cfg」，再经 host bridge 交给页面，由 `web/src/native-bridge.js` 用 `M.stateFromCfg` 写回与手动编辑完全相同的状态模型，随后 `App.touch() / App.flush()` 走同一引擎重算与自动保存。C# 不算伤害、不维护数值表。

**架构迁移（2026-12-29）**：旧版是原生 WPF 六页（单跳计算 / 全技能单发 / 装备 / 符文 / 天赋 / 关于，各自调 bridge 的 `calc` / `allSkills`），与网页端是两套实现，能力长期落后。现在 `MainWindow` = WebView2 填满 + 过渡 Shell。旧 WPF `Views/*`、只为它们存在的 `Res.cs` 与旧对话框样式已删除；`Services/LabSession.cs`、`BuildStore.cs`、`Models/*` 仍被 `App.xaml.cs` 的 `--save-test` / `--mem-test` 自检链使用，保留随工程编译。要清理它们，须同时迁移 `App.xaml.cs` 的自检。

**随包清单**（`DeskrawlLab.App.csproj`）：

- `PackageReference Include="Microsoft.Web.WebView2"`：WebView2 托管包；
- `Content ..\..\dist\deskrawl-lab.html` → `Link="web\deskrawl-lab.html"`，`CopyToOutputDirectory` / `CopyToPublishDirectory` 均为 `PreserveNewest`，且 `ExcludeFromSingleFile="true"`：界面随构建与发布进 `web\`。单文件发布默认会把 `Content` 压进 exe，不加这条 `publish` 目录就没有 `web\deskrawl-lab.html`，页面起不来；`check-desktop-assets` 守着这一点；
- `CoreScripts` → 输出目录 `core\`：`engine/` 的 JS（`data / affix / runes / minion-data / engine / bridge`）。页面里的计算用 `dist` 内联的同一份 `engine/`；`core\` 这组供 `CoreClient`（node 子进程）跑 `bridge.mjs` 的 `cfgFromMemory` / `cfgFromSave` 与 `App.xaml.cs` 的离线自检，桌面端只认这一份算法；
- `Resource` 两张海报（与 web 同一份 `assets/poster-rooftop*.jpg`，编进程序集；壳层过渡页用 `PosterBrush`）；
- `EmbeddedResource truth/memory-map.json`：内存字段偏移 / 方法锚点 / 属性转换表，运行时与游戏程序集 SHA-256 比对。

`CoreClient` 找引擎目录：`<exe 目录>\core\bridge.mjs` → 向上最多 10 层找 `engine\bridge.mjs` → 抛错。node 顺序：`<core 目录>\node.exe` → `<exe 目录>\core\node.exe` → PATH 上的 `node`。`MainWindow` 在页面就绪后创建 `CoreClient`，`Closed` 时 `Dispose`（`Kill(entireProcessTree: true)`）。

## 页面加载与宿主桥协议

### 加载

1. `CoreWebView2Environment.CreateAsync(null, userDataFolder)` → `EnsureCoreWebView2Async(env)`。user data folder（`PickUserDataFolder`）：`--udf=<path>` 指定 → `%LOCALAPPDATA%\DeskrawlLab\WebView2[-auto]` → `%TEMP%\DeskrawlLab\...` → `<exe 目录>\webview-data\...`，逐个建目录写探针取第一个可写的（自动化模式用 `-auto` 后缀与交互模式隔离）。
2. `core.SetVirtualHostNameToFolderMapping("deskrawl.app", <exe 目录>\web, Allow)`，导航到 `https://deskrawl.app/deskrawl-lab.html`：页面内联脚本与资源走同源虚拟主机，不依赖 `file://` 权限。
3. 宿主轮询 `Web.ExecuteScriptAsync("window.__DL_NATIVE_PROBE__()")`，页面 `ready` 且 `dps > 0` 后隐藏 Shell 露出 WebView2。超时（默认 45s，`--timeout=` 可改）→ 显示「页面没有就绪」+ 重试 / 用默认浏览器打开。
4. 缺 Runtime → 「缺少 WebView2 运行时」壳 + 安装指引（`winget install Microsoft.EdgeWebView2Runtime`），退出码 `3`；缺 `web\deskrawl-lab.html` → 提示先 `flow build`，退出码 `1`。

配置（`ConfigureCore`）：关状态栏 / 右键菜单 / 缩放 / 内置错误页，开 DevTools 与 WebMessage；`NavigationCompleted` / `ProcessFailed` 失败进壳层；新窗口请求交给系统默认浏览器（外链不占 WebView）。

### host bridge 协议

`window.chrome.webview` 只在 WebView2 宿主里存在；`web/src/native-bridge.js` 检测到它才挂 `window.DeskrawlNative` 并渲染右下角入口药丸。普通浏览器下该文件直接 return：`window.DeskrawlNative === undefined`，网页端无任何变化（`tools/visual/gate.mjs` 有断言）。

- 页面 → 宿主：`chrome.webview.postMessage({ id, cmd, ... })`。
- 宿主 `OnWebMessageReceived` → `Task.Run(HandleCommandAsync)` → `PostWebMessageAsJson({ id, ok, ... })` 回同 `id`；页面 `request()` 按 `id` 匹配并用超时兜底（`status` 6s / `memoryStatus` 12s / `importMemory` 90s / `importSave` 600s）。
- 已知命令：

| cmd | 参数 | 响应 | 说明 |
| --- | --- | --- | --- |
| `status` | — | `{ok:true, host:'deskrawl-wpf', hostVersion, webview, memoryImport:true, saveImport:true, route, dist, runtime}` | 宿主握手/能力声明（不轮询） |
| `memoryStatus` | — | `{ok, code, pid, message, hint, note}` | 只读探测：找进程 + 指纹 + 可读性；不可读也回 `ok:false`、不抛 |
| `importMemory` | — | `{ok:true, cfg, meta}` 或 `{ok:false, code, message, hint}` | `MemoryReader.Read()` → bridge `cfgFromMemory` → 回 cfg + meta（来源/模式/快照时间/件数/警告） |
| `importSave` | — | `{ok:true, cfg, meta}` / `{ok:false, code:'cancelled'}` / 失败对象 | 系统文件对话框选文件 → `SaveReader` 解密解压 → bridge `cfgFromSave` |

- 页面 `applyCfg`：用 `M.stateFromCfg(cfg, prev)` 写回状态（保留场景输入），失败回滚到导入前并提示；同一 cfg 只应用一次，成功后原生面板列出「来源 / 快照时间 / 装备·仓库·背包件数 / 主属性与 DPS 前后」供核对；导入后的方案走页面自己的自动保存与方案库路径（不另起存储）。
- 失败分类在宿主 `ClassifyFailure`（按异常消息）：`no-process`、`access-denied`、`fingerprint`、`verify-failed`、`not-loaded`、`wrong-arch`、`engine-failed`、`save-failed`、`read-failed`；页面面板把 `code` 映射成中文提示（`HINTS`），不把原始异常直接甩给用户。
- 限流：页面同一时间只允许一个导入（`state.busy`），内存导入点击后 1 秒内再次点击按 `throttled` 拦截；桌面端不在后台轮询游戏内存。
- 自动化夹具：`--fixture=memory|save` 让宿主真的走一遍 `LoadMemoryCfgAsync` / `LoadSaveCfgAsync`，把结果按 `{__hostEvent:'fixture', kind, ok:true, cfg, meta}`（或 `{kind, ok:false, code, message, hint}`）发给页面，走同一条 `applyCfg` 路径，等 `__DL_NATIVE_PROBE__.fixture` 回报；`--fixture-file=<json>` 直接把 `{kind, ok, cfg, meta}` 或失败对象发给页面，不依赖游戏进程或存档文件。

### 探针与 `--shot` 截图

- `--probe=<json>`：宿主用 `Web.ExecuteScriptAsync("window.__DL_NATIVE_PROBE__()")` 读页面探针，连同宿主状态（`ok / state / mode:'webview2' / webview / udf / dist / shot / shotExists / shotBytes / elapsedMs / log / page`）写 JSON。`page` 来自 `native-bridge.js` 的 `__DL_NATIVE_PROBE__`：`ready / appReady / bootFail / hasState / hasView / view / route / title / stateCls / stateName / dps / err / errors / native / hasNative / dock / fixture / lastImport / scrollW / vw`。
- `--shot=<png>`：页面就绪（及夹具完成）后 `CoreWebView2.CapturePreviewAsync(PNG, stream)` 抓 WebView 表面，校验 PNG 非空后写文件。它不依赖 WPF 窗口渲染或桌面合成（绕开旧 `RenderTargetBitmap` 截图不稳定的问题）；截图为窗口客户区像素（约 1424×861，非整窗含标题栏）。
- 退出码：`0` 成功；`1` 启动异常/缺页面；`2` 页面未就绪/截图失败/夹具失败；`3` 缺 WebView2 Runtime。交互模式（无自动化参数）不自动退出。

## 自动化参数（全部落文件；WinExe 无控制台）

正常启动不传任何参数。自动化参数全部落文件，完整协议见上文。

```bat
DeskrawlLab.exe --route=plan --shot=out.png --probe=out.json --udf=udf-dir
DeskrawlLab.exe --route=diagnose/overview --shot=diag.png --probe=diag.json --udf=udf-diag
DeskrawlLab.exe --route=plan --fixture-file=fixture-memory.json --shot=out.png --probe=out.json --udf=udf-fx
DeskrawlLab.exe --fixture=memory --probe=probe.json --udf=udf-mem    :: 真走一遍内存读取（未检测到游戏进程时按 no-process 失败，退出码 2）
DeskrawlLab.exe --fixture=save --fixture-save=save.json --probe=probe.json --udf=udf-save
```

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

旧版 WPF 六页的 `--view= --page= --class= --skill=` 等参数已随六页退役。

## 视觉门禁（WPF 段）

```bat
node tools\visual\gate.mjs check-wpf --no-build          :: 只查桌面端（各 web 路由逐条跑 exe + 探针 + 截图断言）
node tools\visual\gate.mjs check-wpf                     :: 先 desktop\build.cmd 再查
node tools\visual\gate.mjs check-wpf --routes plan,diagnose/overview
node tools\flow.mjs visual                               :: web + wpf 全量，并生成并排对比卡
```

`check-wpf` 逐路由启动 exe，读 `--probe` 与 `--shot`，断言：退出码 0、`mode=webview2`、页面就绪、`view/route` 命中、`dps > 0`（有 web 探针时与网页端逐位对拍）、控制台无错误、`DeskrawlNative` 已注入、原生药丸可见、无横向溢出、截图非空白/深色底/主色 token/尺寸；并校验输出目录的 `web\deskrawl-lab.html` 与 `dist` 逐字节一致。`REF.wpf` 与 web 共用设计参考，`compare --kind wpf` 生成 `wpf-<route>.png` 与设计稿的并排卡。

## 为什么用 WebView2 + node 子进程，而不是把界面/引擎翻成 C#

1. **两份实现是这套项目最贵的 bug 类型**。旧桌面六页与网页端各自排版、各自调 bridge，结果口径更新（单跳/群体、几何门控、状态轴、uptime…）永远先在网页端落地，桌面端「完成度更低」。现在界面只有一份 `web/` → `dist/`，桌面端就是它的宿主。
2. **引擎同样只有一份**：`web/index.html` 直接加载 `engine/` 的 JS，`tools/build-standalone.mjs` 把它们原样内联进 `dist/deskrawl-lab.html`；WebView2 里页面算出的数与浏览器里逐位一致（gate 逐路由对拍）。C# 不实现算法、不维护数值表。node 子进程只留给原生导入：`cfgFromMemory` / `cfgFromSave` 这类「原始内存/存档 → cfg」的字段映射仍在 `engine/bridge.mjs` 里，由 `CoreClient` 调，C# 不做映射；`App.xaml.cs` 的离线自检（`--save-test` / `--mem-test`）也走同一条 `CoreClient` 通道。
3. **原生只保留真正需要 OS 权限的部分**：读别的进程内存（`ReadProcessMemory` + 指纹 + 双读一致）、读存档文件、文件对话框、窗口/运行时壳。这些经 host bridge 以 JSON 暴露，页面不接触文件路径与句柄。

代价与纪律：

- WebView2 依赖 Edge WebView2 Runtime；缺失时壳层给安装指引，不静默失败。
- 多一个 node 子进程要管生命周期（`Closed` → `Dispose` → `Kill(entireProcessTree)`）；
- 自动化必须严格「落文件 + 退出码」：WinExe 没有控制台，`--shot/--probe/--fixture*` 是 gate 的唯一观测面；
- 页面侧改动仍归 `web/`，桌面端只通过 `web/src/native-bridge.js` 与 `window.DeskrawlNative` 接触原生。

## 新增一个能力 / 改 bridge

**页面能力**（新页面、新交互、新计算）只改 `web/` 与 `engine/`，`flow build` 后桌面端自动获得——不要为新页面加 WPF 控件。

**新增原生能力**（例如新增一种导入格式）：

1. C# `MainWindow.HandleCommandAsync` 加一个 `cmd` 分支（必要时加 `Services/*` 解析器）；
2. `web/src/native-bridge.js` 的 `api` 加同名方法并在面板里加按钮/结果展示；
3. 结果经 `M.stateFromCfg` 写回页面状态（或新状态入口），走页面现有重算/保存路径；
4. 更新 `tools/check-desktop-assets.mjs` 的接线断言（桥方法/面板标记）与本页 host bridge 表；
5. `desktop\build.cmd` + `node tools/visual/gate.mjs check-wpf` + `node tools/flow.mjs verify`；原生导入链路必须有夹具（`--fixture=...` 或 `--fixture-file`）可离线验收。

**新增/修改桥方法**（`engine/bridge.mjs`）：照旧只做「组装 cfg → 调引擎 → 扁平 JSON」，不改 C# 算法；页面侧直接调用即可（桌面端与网页端同一条调用路径）。

## 常见故障对照

| 现象 | 大概率原因 | 处理 |
| --- | --- | --- |
| 壳层停在「缺少 WebView2 运行时」 | 未安装 Edge WebView2 Runtime | 按壳层指引安装（`winget install Microsoft.EdgeWebView2Runtime`）后点重试 |
| 壳层停在「缺少网页资源」 | 输出目录没有 `web\deskrawl-lab.html` | 仓库根跑 `node tools/flow.mjs build`，再 `desktop\build.cmd` |
| 壳层停在「页面没有就绪」 | 页面 JS 启动报错 / 引擎没出数 / 超时 | 看 `--probe=` 的 `page.errors`、`page.err`；开发时开 DevTools（`--devtools` 或 F12 默认可用） |
| 壳层提示「无法创建 WebView2 用户数据目录」 | 用户数据目录无写权限 | 传 `--udf=<可写目录>`；默认路径为 `%LOCALAPPDATA%\DeskrawlLab\WebView2` |
| `--fixture=memory` 退出码 2、`code:no-process` | 没有运行中的 Deskrawl 游戏 | 这是预期失败；离线验收用 `--fixture-file`，或启动游戏后走真实读取 |
| 读内存提示「游戏版本不匹配」 | 游戏更新后 `truth/memory-map.json` 指纹不符 | 更新桌面端 / 内存映射；或改用存档读取 / 手动输入 |
| 读内存提示「值域校验失败」/「重试后仍不一致」 | 游戏处于加载/切图/结算或数值在变 | 回到角色界面稳定几秒再点；**不会**把可疑值写进方案 |
| 自动截图是窗口客户区大小（约 1424×861） | `CapturePreviewAsync` 抓 WebView 表面，不含标题栏与非客户区 | 正常；gate 按 `>=1200×700` 与宽高比≈1.6 断言 |
| `--probe` 没生成 / gate 超时 | 页面卡启动或壳层弹错 | 看 exe 目录 `deskrawl-webview.log`（或在 `--udf` 下的日志）；用 `--route=plan` 单路由排查 |
| exe 能运行但不能构建 | 未安装 .NET 8 SDK | 安装 .NET 8 SDK，或使用 `%LOCALAPPDATA%\dotnet\dotnet.exe` |

## 已知限制（截至 2026-12-31）

- **真游戏运行中内存读取**：`--fixture=memory` 已验证「无游戏进程 → `no-process`」路径（`MemoryReader.TryFindProcess` 的 Toolhelp 枚举、错误经 `ClassifyFailure` 文案/提示落到页面）；真进程成功路径的最后一跳（`MemoryReader.Read()` 成功 + `cfgFromMemory` 全字段）尚未实机实测。已有成功链路证据是 `--fixture-file` 把真实内存 cfg 经 host bridge 发给页面：`stateFromCfg → 引擎重算 → 面板展示` 全通。真游戏内验证按 `--fixture=memory` 同路径复验。
- **存档读取**：`--fixture=save` 用真实解密存档（临时夹具不入库）走通「文件对话框路径以外的全链路」（`SaveReader.LoadDecrypted → cfgFromSave → stateFromCfg → 重算`）；系统文件对话框本身是 WPF 标准 `OpenFileDialog`，自动化不点它。
- **自检链**：`LabSession.cs`、`BuildStore.cs`、`Models/*` 仅被 `App.xaml.cs` 的 `--save-test` / `--mem-test` 使用，仍随工程编译（见上文架构迁移）。`App.xaml` 已裁剪到壳与启动过渡层实际用到的资源。
- **发布**：`publish.cmd` 已通过隔离目录发布验证单文件产物含 `web\deskrawl-lab.html`（`ExcludeFromSingleFile`），并从发布目录启动拷出的 exe 实跑通过（`--route=diagnose/overview`，无控制台错误、原生桥注入）。单文件运行时若 `%TEMP%` 不可写，需把 `DOTNET_BUNDLE_EXTRACT_BASE_DIR` 指向可写目录以解包自带运行时。默认输出目录仍是 `dist\`，发布前确认不会覆盖仓库 `dist` 生成物。
