# Deskrawl 伤害实验室 · 桌面版（Electron）

把仓库根目录的 **`deskrawl-lab.html`**（单文件自包含分发物）装进原生窗口，并补上网页版没有的
**本地配置文件导入 / 导出**。本目录不含任何界面或伤害计算代码——UI 与算法全部来自根目录单文件，
因此网页版更新后桌面版同步生效，不存在两套 UI。

## 运行

```bash
cd desktop
npm install          # Electron 37.10.3 的 postinstall 会下载运行时（约 100 MB）
npm start            # 打开窗口（走 start.js，清掉宿主注入的 ELECTRON_RUN_AS_NODE / NODE_OPTIONS）
npm run smoke        # 真实 Electron 窗口 + CDP 9 项冒烟（需 Node 22+，跑完自动关窗口）
npm run smoke:browser # 无 GUI 时的业务逻辑冒烟（Chrome headless + 模拟桥，6 项）

npm run exe          # 产出可双击的 desktop/dist/DeskrawlLab.exe
npm run build        # 同 exe（build 的 win.target 就是 portable）
npm run check        # 全部 JS 语法检查
```

开发前若根目录单文件过期，先在仓库根执行：

```bash
node deskrawl-damage-lab/build-standalone.mjs
```

## exe 入口（前端的双击启动）

`npm run exe` 在 `desktop/dist/` 生成 **`DeskrawlLab.exe`**：单个 portable 文件，双击即开
原生窗口，**不要求装 Node / npm、不联网、不需要命令行**。里面装的是根目录
`deskrawl-lab.html`（前端与算法）+ `main.js` / `preload.js` / `bootstrap.js`，界面与网页版
逐位一致。前端更新后，先重新构建单文件再打一次 exe 即可：

```bash
node deskrawl-damage-lab/build-standalone.mjs   # 仓库根
npm run exe                                    # desktop/
```

- **离线打包**：`build.electronDist = node_modules/electron/dist` 直接用本地已解压的
  Electron 37.10.3，不再联网下载运行时。`npm install` 的 postinstall 已把二进制备好。
- **配置**：`build.win.target = ["portable"]`、产物名固定 `DeskrawlLab.exe`，
  `build.extraResources` 把单文件放进 `resources/`，`main.js` 用 `app.isPackaged` 读它。
  `electron-builder` 对配置做 schema 校验，`win.arch` 这类字段属于 CLI 参数不是配置项，
  写进去会被整段拒绝（这份配置在首次真正执行打包前一直没暴露过该问题）。
- `dist/` 已 gitignore，exe 与 `win-unpacked/` 都不进版本库；CI 在无 `node_modules` 的
  环境里只校验「入口 + 产物配置 + 资源路径」，不打包、不下载 Electron。
- 便携版首次启动会自解压到系统临时目录，比 `npm start` 稍慢；**未签名**，
  Windows SmartScreen 提示「未知发布者」属预期。
- **重复打包务必校验前端版本**：前端更新后直接重打，electron-builder 可能输出
  `skipped archiving — Archive file is up to date` 并复用旧的 `dist/*.nsis.7z`，把**上一版**
  `deskrawl-lab.html` 打进 exe（本次就撞上了）。稳妥做法是先删掉 `dist/*.nsis.7z` 与旧 exe
  再 `npm run exe`，生成后把 exe 里的前端提出来比对：

  ```bash
  7za e -so dist/DeskrawlLab.exe 'resources\deskrawl-lab.html' 2>/dev/null | sha256sum
  sha256sum ../deskrawl-lab.html    # 两个 hash 必须一致
  ```

  `7za` 可用系统 7-Zip，或 `%LOCALAPPDATA%\electron-builder\Cache\7zip@1.0.0\*\bin\7za.exe`。

## 被 Windows Defender / SmartScreen 拦下时

双击 `DeskrawlLab.exe` 弹「Windows 已保护你的电脑」是**预期行为，不是中毒**。2026-12-01 在本机
实测排查：`Get-AuthenticodeSignature` = `NotSigned`；Defender 近 3 天没有针对该 exe 的 1116/1117
查杀事件（12/1 只有配置变更 5007）；文件也没有 `Zone.Identifier`（本机生成，不是下载来的）。
日志里仅有的两条 `Trojan:Win32/SuspExec.SE` 是 11/30 针对**调试用 `node -e` 命令行**
（spawn Electron / headless Chrome）的启发式判定，与本 exe 无关。

| 看到的提示 | 判定 | 怎么处理 |
| --- | --- | --- |
| 蓝框「Windows 已保护你的电脑」、发行者未知 | SmartScreen 应用信誉拦截（未签名 + 首次出现） | 点「更多信息」→「仍要运行」；**portable 版可能放行后仍无窗口**，见下一节 |
| 病毒和威胁防护通知、报出威胁名 / 文件被隔离 | Defender 启发式误报（portable 自解压壳常见） | 保护历史 → 该项 →「在设备上允许」；并到 Microsoft 安全情报提交误报 |
| 双击无反应、文件仍在 | portable 自解压出的第二个 exe 被静默拦 | 用 `desktop/run.cmd`，见下一节 |
| 双击无反应、文件消失 | 已隔离 | 保护历史里恢复，或改用下面的绿色目录版 |

**为什么会拦**

- 没有代码签名证书。SmartScreen 对每个「新出现、无下载信誉」的 exe 都会拦；**自签名证书不能**
  消除提示，需要受信任 CA 签发的 OV/EV（或 Azure Trusted Signing）+ 时间戳，新证书还有信誉积累期。
- `win.target = portable` 产物是 7z 自解压壳：运行时解压到 `%TEMP%` 再拉起子进程，
  正是 `SuspExec.SE` 这类「可疑执行」启发式最容易误判的形态。

### 点了「仍要运行」却没窗口（2026-12-01 复现）

不是没放行成功，而是 portable 的**双层 exe** 结构：`DeskrawlLab.exe` = 7z 自解压 stub
（外层 50,528 字节）+ 归档 + 288KB 尾部，运行时把 `Deskrawl Damage Lab.exe` 解压到 `%TEMP%`
再拉起。外层被 SmartScreen 放行后，**内层那个同样未签名、又位于临时目录的 exe 会被静默拦掉**，
表现为：无病毒告警、无崩溃日志、无进程残留、无窗口。

本机取证（15:07 之后）：Defender 无 1116/1117/1121/1122 新事件，Application 日志无 1000/1001
崩溃，AppLocker 无阻止记录，Smart App Control = Off，User/Machine 级均无
`ELECTRON_RUN_AS_NODE`（只有 agent 宿主进程里有），任务管理器无残留进程。所以既不是查杀，
也不是应用崩溃。

> **15:26 复查更正**：用户真机双击 `run.cmd` 后，`dist/launch.log` 同样记录「4 秒后进程不存在」；
> agent 宿主里绿色目录版 exe 无参数是 `exit 3`、加 `--no-sandbox --disable-gpu` 是 `exit 139`
> （段错误），都写不出 Chromium 日志。所以**不只是宿主环境限制，本机 Electron/Chromium 运行时
> 本身启动即退出**，绿色目录版不能当可靠入口。根因待 `run.cmd debug` 的真机退出码。

### 现在能用的双击入口：`run-browser.cmd`

桌面壳暂时跑不起来时，用这个替代：**双击 `desktop/run-browser.cmd`**，它会用系统自带的
Edge（或 Chrome）以 `--app` 模式打开根目录 `deskrawl-lab.html` —— 独立窗口、无地址栏，
看起来和桌面应用一样。浏览器已签名，零 SmartScreen、零 Electron 运行时、零安装。
专用 `--user-data-dir` 放在 `dist/browser-profile/`，保证弹出的是独立窗口而不是复用日常
浏览器的标签页；网页版的「配置 → 导出/导入 JSON」仍可用。

```
desktop\run-browser.cmd  ->  Edge/Chrome --app=file:///.../deskrawl-lab.html
```

唯一差别是没有桌面版「文件」菜单里的导入/导出（网页版自带同格式按钮，功能等价）。
想更省事，直接双击根目录 `deskrawl-lab.html` 也行。

**仍要试 Electron 原生窗口**：双击 `desktop/run.cmd`（从脚本启动绿色目录版、清掉宿主注入的
`ELECTRON_RUN_AS_NODE` / `NODE_OPTIONS`、把结果写进 `dist/launch.log`，4 秒后查进程存活），
或跑 `run.cmd debug` 同步运行并把 Electron 的退出码写进日志——把那个码发回来才能继续定位。
命令行启动不弹应用信誉提示，因此绕开了 portable 自解压壳的二次拦截：

```
desktop\run.cmd   ->   dist\win-unpacked\Deskrawl Damage Lab.exe
```

`dist/win-unpacked/` 是同一份程序的绿色目录版，主程序是 Electron 官方原版二进制、
**没有自解压壳**，整个目录复制到任意位置都能用。需要重建目录跑 `npm run green`。

注意：**快捷方式（.lnk）不能绕过 SmartScreen** —— 它最终仍由 Shell 启动同一个未签名 exe，
该弹的还会弹；真正不弹的是 `run.cmd` / `run-browser.cmd` 这种命令行启动。

**本机排查命令**（判断到底是信誉拦截还是真查杀，别混为一谈）：

```powershell
Get-AuthenticodeSignature .\dist\DeskrawlLab.exe | Select-Object Status
Get-MpThreatDetection | Select-Object -First 5 InitialDetectionTime,ThreatID,Resources
Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-Windows Defender/Operational';
  StartTime=(Get-Date).AddDays(-3); Id=@(1116,1117)} | Select-Object TimeCreated,Id,Message
```

**若坚持用单文件 exe**：一次性放行是「更多信息 → 仍要运行」，按文件哈希记录，重打包后要再
放行一次；但 portable 的双层 exe 放行外层后内层仍可能静默被拦（见上一节），所以它不是可靠
入口。长期方案是给 portable exe 与目录内主程序都做代码签名，
在 electron-builder 配 `win.certificateFile` / `certificatePassword`（或 `signtoolOptions`），
这一步需要证书，仓库不内置。管理员权限下给目录加 Defender 排除项也可行，但属于降低本机防护，
不建议作为默认做法。

> 顺带一条验证环境坑：在 agent 终端里用 `node -e` 拼长命令行拉起 Chrome / Electron，会被
> Defender 的 `SuspExec.SE` 启发式当作可疑执行处理（11/30 那两条就是）。真机验证走
> `npm run smoke`，不要在宿主里拼 `node -e`。
>
> **版本一致性**：当前 `dist/DeskrawlLab.exe` 与 `dist/win-unpacked/resources/deskrawl-lab.html`
> 内嵌的是 2026-12-01 00:43 的单文件（SHA-256 `e935241f…`）；仓库根目录 `deskrawl-lab.html`
> 在 01:25 被改过且未提交（`769d146a…`）。根目录单文件定稿后按上一节重建，两个分发形态才会
> 同步带上新前端。

## 目录

| 文件 | 职责 |
| --- | --- |
| `main.js` | 主进程：BrowserWindow、应用菜单、文件对话框、受限文件 IO、把 bootstrap 注入页面 |
| `start.js` | 开发启动器：清掉宿主 Electron 注入的 `ELECTRON_RUN_AS_NODE` 再拉起窗口 |
| `run.cmd` | Electron 双击入口：从脚本启动绿色目录版、清环境变量、写 `dist/launch.log`；`run.cmd debug` 可抓退出码 |
| `run-browser.cmd` | **当前推荐入口**：Edge/Chrome `--app` 模式打开单文件，独立窗口、无签名/无 Electron 依赖 |
| `preload.js` | 隔离 world 桥：`contextBridge` 暴露白名单 API，页面拿不到 Node / ipcRenderer |
| `bootstrap.js` | 注入页面主 world：调用 `window.__lab.snapshot()/load()` 与 `window.Store.parseFile()` 处理菜单命令 |
| `smoke.mjs` | 真机冒烟：CDP 断言页面 / 桥 / 隔离 / IPC / 文件 IO / 导出格式互通，自动清理进程 |
| `smoke-browser.mjs` | 无 GUI 冒烟：Chrome headless + 模拟桥，验证 bootstrap 的导出/导入闭环 |
| `package.json` | 依赖、scripts、electron-builder 打包配置 |

`build.extraResources` 把根目录的 `deskrawl-lab.html` 放进 `resources/`；
`main.js` 用 `app.isPackaged` 切换开发路径与打包路径。

## 菜单

- **文件**：导出配置为 JSON…（`Ctrl+Shift+S`）、导入配置…（`Ctrl+O`）、打开配置目录、退出
- **视图**：重新加载、开发者工具、缩放、全屏
- **帮助**：关于（Electron / Chromium 版本、配置目录）

配置目录默认是 Electron 的 `userData/configs`，导出对话框的默认落点也是它。
导出文件格式与网页版「配置 → 导出 JSON」**完全一致**（`app: deskrawl-damage-lab` /
`schema: 2` / `snapshot`），两边可以互相导入；导入统一走 `Store.parseFile` + `normalize`，
非法字段会被丢弃而不是报错，`applySnapshot` 会自动重算全部结果。

## 安全模型

- `nodeIntegration: false`、`contextIsolation: true`、`sandbox: true`、`webSecurity: true`；
  页面只通过 `window.deskrawlDesktop` 桥访问有限能力。
- 文件读写只接受**绝对路径的 `.json` 文件**，单文件上限 2 MB，路径由系统对话框给出，
  主进程再做一次校验；不向页面暴露 `fs` 或任意路径写入。

## 已知边界

- 页面通过 `file://` 加载；若本机策略禁用了该 origin 的 `localStorage`，网页版「自动草稿 /
  多存档」会退化为内存态（`Store.available === false`），此时请用菜单的文件导入导出来持久化。
- 没有自动更新、代码签名与崩溃上报；`npm run build` 产出的是未签名便携版。
- 打包只配了 Windows x64 `portable`。macOS / Linux 需自行扩展 `build` 字段。
- 重复执行 `npm run exe` 时 electron-builder 会清空 `dist/win-unpacked`；在带**批量删除保护**的
  agent 终端里这会撞上 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`（要一次删 67 个 `locales/*.pak`）。
  不必绕过保护，把 `desktop/dist/win-unpacked` 重命名挪走再打包即可（`dist/` 已 gitignore）。
- 打包工具包（`7zip` / `nsis` / `nsis-resources` / `winCodeSign`）默认从 GitHub releases 下载。
  若报 `Client network socket disconnected before secure TLS connection was established`，
  给打包命令加 `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`
  走国内镜像即可；已下载的工具会缓存在 `%LOCALAPPDATA%\electron-builder\Cache`。
- 菜单命令依赖 `did-finish-load` 时注入的 bootstrap；页面完全加载前点菜单可能无响应，重载即可。
- `npm run smoke` 验证的是菜单所依赖的底层能力（页面初始化、`__lab`、桥、隔离、文件 IO、
  导出格式互通），**不包含真实点击菜单**；菜单交互需在窗口里手动确认一次。
- 从 Electron 宿主（VS Code / WorkBuddy 内置终端）直接跑 `electron .` 会因继承
  `ELECTRON_RUN_AS_NODE=1` 而不开窗口；`npm start` 走 `start.js` 已自动清除。
- **版本**：选 `electron@37.10.3`（与本机已验证可运行的 Electron 宿主同版本）。曾试 45.5.0，
  两者在 WorkBuddy 的 agent 进程上下文里启动 Chromium 都会 `STATUS_BREAKPOINT`
  （`--version` 即崩，脱离沙箱同样；非 headless Chrome 却能正常起），属**验证环境限制而非项目代码问题**。
  因此在你自己的桌面终端执行 `npm run smoke` 才是真机判据；本仓库用 `npm run smoke:browser`
  覆盖页面侧全部逻辑（当前环境 6/6 通过）。
  **2026-12-01 15:26 更正**：真机双击打包产物也启动即退出（`dist/launch.log` 记录 4 秒后
  进程不存在），所以这不只是 agent 宿主限制；在定位出 Electron 运行时问题之前，
  请用 `run-browser.cmd` 作为实际入口，`run.cmd debug` 抓真机退出码。
- `npm install` 报告若干 moderate 级告警，全部来自 `electron-builder` 的构建期传递依赖，
  不进入运行时代码；未跑 `npm audit fix`，避免悄悄改动已锁定的版本。
