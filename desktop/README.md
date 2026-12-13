# Deskrawl 桌面端（WPF）

这是 Deskrawl 伤害计算器的 **Windows 桌面客户端**（.NET 8 / WPF）。

它本身**不实现任何算法**：界面把参数通过 stdin/stdout 上的 JSON 行发给 node 子进程，
由仓库里的唯一引擎实现（`engine/`，构建时以 `core\` 形式拷到产物旁边）算完后返回。
所以数值口径永远只有一份，改引擎不用改桌面端。

第一次来这个目录，先看这一页就够了。

## 依赖

- **.NET 8 SDK**：Windows 上用 dotnet-install 装的话 SDK 在用户级目录 `%LOCALAPPDATA%\dotnet\`
  （`dotnet.exe` 也在那里）；`C:\Program Files\dotnet` 往往只带运行时、没有 SDK。
  `build.cmd` 会优先探测用户级路径，找不到才退回 PATH 上的 `dotnet`。
- **Node.js**：必须在 `PATH` 上。桌面端运行时会起 `node bridge.mjs` 子进程（`Services/CoreClient.cs`）。
- 没有 npm、没有前端构建步骤，构建只靠 `dotnet build`。

## 构建

仓库根目录双击 `build.cmd`：一次构建两个前端（网页单文件 + 桌面端）；缺 .NET 8 SDK 的机器只跳过桌面端。

只构建桌面端（在仓库根或本目录都行）：

```bat
desktop\build.cmd
```

默认 `Release`；需要 Debug 时传参：

```bat
desktop\build.cmd debug
```

产物在：

```
desktop\DeskrawlLab.App\bin\<Config>\net8.0-windows\DeskrawlLab.exe
```

退出码：`0` 成功 / `2` 这台机器没装 SDK（不是脚本坏了）/ 其它 = 真失败。

## 运行

```bat
desktop\run.cmd
```

`run.cmd` 会先检查产物，不存在就自动调 `build.cmd`，然后用 `start` **分离启动** GUI
（cmd 不会卡住等窗口关闭）。默认 `Release`，也可以 `run.cmd debug`。

> 不要直接在 cmd 里敲 `DeskrawlLab.exe`：那样 cmd 会一直等窗口关闭。

## 自动化参数（只给截图与回归用）

正常启动不传任何参数，行为完全不变。下面几个参数让首屏直接停在某处，免得每次验收都要手点：

```bat
DeskrawlLab.exe --view=about --shot=out.png   :: 停在「关于」页，渲染成 PNG 后退出
DeskrawlLab.exe --class=monk --skill=s_fist  :: 停在单跳页并选中该技能
```

`--view=` 取值 `single` / `all` / `gear` / `runes` / `talent` / `about`（缺省或未知按 `single`）。
`--shot=` 用 WPF 自己的渲染管线截图（窗口在后台也能拿到正确像素），写完自动关闭。

## 目录说明

| 路径 | 作用 |
| --- | --- |
| `DeskrawlLab.sln` | 解决方案文件 |
| `DeskrawlLab.App/` | WPF 工程（`net8.0-windows`，程序集名 `DeskrawlLab`） |
| `DeskrawlLab.App/Services/CoreClient.cs` | 引擎桥客户端：起 node 子进程，一行一条 JSON 收发 |
| `DeskrawlLab.App/Services/LabSession.cs` | 会话状态与界面/引擎之间的粘合层 |
| `DeskrawlLab.App/Views/` | 页面（单跳、全技能、关于） |
| `DeskrawlLab.App/Models/` | DTO / JSON 模型 |
| `DeskrawlLab.App/bin/`、`obj/` | 构建产物，已被 gitignore |

## 协议

桥协议（请求/响应 JSON 结构、错误约定）见 [ARCHITECTURE.md](ARCHITECTURE.md)。
