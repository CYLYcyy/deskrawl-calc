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

npm run build        # 打包 Windows 便携版 exe 到 desktop/dist/
npm run check        # 全部 JS 语法检查
```

开发前若根目录单文件过期，先在仓库根执行：

```bash
node deskrawl-damage-lab/build-standalone.mjs
```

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
