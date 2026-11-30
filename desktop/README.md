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

## 目录

| 文件 | 职责 |
| --- | --- |
| `main.js` | 主进程：BrowserWindow、应用菜单、文件对话框、受限文件 IO、把 bootstrap 注入页面 |
| `start.js` | 开发启动器：清掉宿主 Electron 注入的 `ELECTRON_RUN_AS_NODE` 再拉起窗口 |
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
- `npm install` 报告若干 moderate 级告警，全部来自 `electron-builder` 的构建期传递依赖，
  不进入运行时代码；未跑 `npm audit fix`，避免悄悄改动已锁定的版本。
