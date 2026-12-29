# Deskrawl 桌面端（WPF 壳 + WebView2）

这是 Deskrawl 伤害计算器的 **Windows 桌面客户端**（.NET 8 / WPF）。

自 2026-12-29 起，桌面端是 **WPF 壳 + WebView2 承载与网页端同一份 web 前端**
（`dist/deskrawl-lab.html`，由 `node tools/flow.mjs build` 从 `web/` 产出，构建时拷到输出目录 `web\`）。
方案中心、诊断台、取舍台、配点台、最优台、验算台在两端是同一套实现、同一套数字；
桌面端只额外提供网页做不到的原生能力（只读读取游戏内存、读取存档文件、系统文件对话框），
经 WebView2 host bridge 暴露给页面。**它不含任何算法**：页面直接调内联的 `engine/`；
原生侧只把内存/存档原始数据经 `core\bridge.mjs`（node 子进程）的 `cfgFromMemory` / `cfgFromSave` 整成 cfg。

第一次来这个目录，先看这一页就够了；改结构看 [ARCHITECTURE.md](ARCHITECTURE.md)。

## 依赖

- **.NET 8 SDK**：Windows 上用 dotnet-install 装的话 SDK 在用户级目录 `%LOCALAPPDATA%\dotnet\`
  （`dotnet.exe` 也在那里）；`C:\Program Files\dotnet` 往往只带运行时、没有 SDK。
  `build.cmd` 会优先探测用户级路径，找不到才退回 PATH 上的 `dotnet`。
- **Microsoft Edge WebView2 Runtime**：Win10/11 通常已自带（Edge 同源）。缺失时程序会显示安装指引
  （`winget install Microsoft.EdgeWebView2Runtime`），装完点「重试」即可，无需重装桌面端。
- **Node.js**：这个仓库的构建脚本与 engine 都需要它；桌面端运行时用 `node` 跑 `core\bridge.mjs`
  的 `cfgFromMemory` / `cfgFromSave`（`publish.cmd` 会把 `node.exe` 一起拷进 `core\node.exe`）。
- **首次 restore 需要 NuGet**（`Microsoft.Web.WebView2` 包）；之后离线可构建。
- 没有 npm、没有前端构建步骤：界面产物由根目录的 `node tools/flow.mjs build` 产出，桌面端构建只靠 `dotnet build`。

## 构建

仓库根目录双击 `build.cmd`：一次构建两个前端（网页单文件 + 桌面端）；缺 .NET 8 SDK 的机器只跳过桌面端。

只构建桌面端（在仓库根或本目录都行）：

```bat
desktop\build.cmd
```

- `dist\deskrawl-lab.html` 不存在且 PATH 上有 node 时，脚本会先跑 `node tools\flow.mjs build`；
- 默认 `Release`；需要 Debug 时传参 `desktop\build.cmd debug`；
- 构建成功后脚本会确认输出目录里 `DeskrawlLab.exe` 与 `web\deskrawl-lab.html` 都在。

产物在：

```
desktop\DeskrawlLab.App\bin\<Config>\net8.0-windows\DeskrawlLab.exe
```

退出码：`0` 成功 / `2` 这台机器没装 SDK（不是脚本坏了）/ 其它 = 真失败。

发布单文件（self-contained，自带 node）：`desktop\publish.cmd [out-dir]`（默认 `dist\`；建议先传独立目录再拷走）。
发布脚本会校验 `core\bridge.mjs`、`DeskrawlLab.exe`、`web\deskrawl-lab.html` 三样齐全。

## 运行

```bat
desktop\run.cmd
```

`run.cmd` 会先检查产物，不存在就自动调 `build.cmd`，然后用 `start` **分离启动** GUI
（cmd 不会卡住等窗口关闭）。默认 `Release`，也可以 `run.cmd debug`。

> 不要直接在 cmd 里敲 `DeskrawlLab.exe`：那样 cmd 会一直等窗口关闭。

窗口右下角有「桌面端原生 · 读取游戏构筑」药丸：点开可「从游戏内存读取」或「读取存档文件…」；
导入后沿用页面自己的状态模型自动重算并写入当前方案（与手动输入完全同一条路径）。

## 自动化参数（截图 / 回归 / 原生导入夹具）

正常启动不传任何参数。自动化参数全部落文件（WinExe 无控制台），完整协议见
[ARCHITECTURE.md §3.3–3.4](ARCHITECTURE.md)：

```bat
DeskrawlLab.exe --route=plan --shot=out.png --probe=out.json --udf=udf-dir
DeskrawlLab.exe --route=diagnose/overview --shot=diag.png --probe=diag.json --udf=udf-diag
DeskrawlLab.exe --route=plan --fixture-file=fixture-memory.json --shot=out.png --probe=out.json --udf=udf-fx
DeskrawlLab.exe --fixture=memory --probe=probe.json --udf=udf-mem    :: 真走一遍内存读取（无游戏进程时按 no-process 失败，退出码 2）
DeskrawlLab.exe --fixture=save --fixture-save=save.json --probe=probe.json --udf=udf-save
```

- `--route=`：页面路由（`plan` / `diagnose/overview` / `diagnose/timeline` / `diagnose/states` / `diagnose/single` /
  `compare` / `allocate` / `optimize` / `verify`，默认 `plan`）。
- `--shot=`：页面就绪后用 `CoreWebView2.CapturePreviewAsync` 截图（WebView 客户区，约 1424×861），写完退出。
- `--probe=`：写探针 JSON（`ok / state / mode / webview / udf / page{ready,dps,errors,view,route,native,dock,…}`）。
- `--fixture-file=`：把 `{kind, ok, cfg, meta}`（或失败对象）经 host bridge 直接发给页面，离线验收原生导入全链路。
- `--fixture=memory|save`：让宿主走真实原生读取路径；`save` 配 `--fixture-save=<file>`。
- `--udf=`：WebView2 用户数据目录（隔离 localStorage；门禁每条路由用独立目录）。
- `--width= --height= --timeout= --settle=`：窗口尺寸、就绪超时、就绪后静置。

旧版 WPF 六页的 `--view= --page= --class= --skill=` 等参数已随六页退役。

## 视觉门禁（WPF 段）

```bat
node tools\visual\gate.mjs check-wpf --no-build          :: 只查桌面端（9 条 web 路由逐条跑 exe + 探针 + 截图断言）
node tools\visual\gate.mjs check-wpf                     :: 先 desktop\build.cmd 再查
node tools\visual\gate.mjs check-wpf --routes plan,diagnose/overview
node tools\flow.mjs visual                               :: web + wpf 全量，并生成并排对比卡
```

`check-wpf` 逐路由启动 exe，读 `--probe` 与 `--shot`，断言：退出码 0、`mode=webview2`、页面就绪、
`view/route` 命中、`dps > 0`（有 web 探针时与网页端逐位对拍）、控制台无错误、`DeskrawlNative` 已注入、
原生药丸可见、无横向溢出、截图非空白/深色底/主色 token/尺寸；并校验输出目录的 `web\deskrawl-lab.html`
与 `dist` 逐字节一致。

## 目录说明

| 路径 | 作用 |
| --- | --- |
| `DeskrawlLab.sln` | 解决方案文件 |
| `DeskrawlLab.App/` | WPF 壳工程（`net8.0-windows`，程序集名 `DeskrawlLab`） |
| `DeskrawlLab.App/MainWindow.xaml(.cs)` | WebView2 壳 + 过渡 Shell + host bridge + 自动化/截图 |
| `DeskrawlLab.App/Services/MemoryReader.cs` | 只读游戏内存（指纹校验、双读一致、属性池解析） |
| `DeskrawlLab.App/Services/SaveReader.cs` | 存档定位、解密解压、解析 |
| `DeskrawlLab.App/Services/CoreClient.cs` | 引擎桥客户端：起 node 子进程，一行一条 JSON 收发（原生导入映射与自检） |
| `DeskrawlLab.App/Services/LabSession.cs`、`BuildStore.cs`、`Models/` | 旧页 / `App.xaml.cs` 自检用（`--save-test` / `--mem-test`） |
| `DeskrawlLab.App/Views/` | 旧 WPF 六页（不再被 MainWindow 装载；两处文案表仍被 tools 检查引用） |
| `web/src/native-bridge.js` | 页面侧原生桥：只在 WebView2 里挂 `window.DeskrawlNative`，普通浏览器下无影响 |
| `DeskrawlLab.App/bin/`、`obj/` | 构建产物，已被 gitignore |

## 协议

宿主桥协议（命令表、错误分类、夹具、探针字段）与架构说明见 [ARCHITECTURE.md](ARCHITECTURE.md)。
