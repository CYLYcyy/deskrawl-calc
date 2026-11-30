'use strict';

/* Deskrawl 伤害实验室 · Electron 主进程
 * 只做窗口 / 菜单 / 文件对话框 / 文件 IO，伤害计算与界面全部来自根目录
 * deskrawl-lab.html（单文件分发物），本目录不含任何 UI 代码。 */

const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const DEV_ROOT = path.join(__dirname, '..');
const BOOTSTRAP = path.join(__dirname, 'bootstrap.js');
const MAX_CONFIG_BYTES = 2 * 1024 * 1024;

const htmlPath = () => app.isPackaged
  ? path.join(process.resourcesPath, 'deskrawl-lab.html')
  : path.join(DEV_ROOT, 'deskrawl-lab.html');
const configDir = () => path.join(app.getPath('userData'), 'configs');

let win = null;

function sendCommand(cmd) {
  if (win && !win.isDestroyed()) win.webContents.send('desktop:command', cmd);
}

/* 文件 IO 的边界：只接受绝对路径的 .json 文件，内容有大小上限。
   路径来自用户选择的系统对话框，仍在这里兜一层，避免 IPC 被误用。 */
function safePath(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p)) throw new Error('配置路径必须是绝对路径');
  if (path.extname(p).toLowerCase() !== '.json') throw new Error('只读写 .json 配置文件');
  return p;
}

async function createWindow() {
  const file = htmlPath();
  if (!fs.existsSync(file)) {
    dialog.showErrorBox('缺少分发物', '找不到 deskrawl-lab.html。\n请先运行：node deskrawl-damage-lab/build-standalone.mjs');
    app.quit();
    return;
  }

  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 680,
    title: '桌面破坏神 · 伤害实验室',
    backgroundColor: '#f7f8fa',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  win.on('closed', () => { win = null; });

  // 引导脚本注入到页面主 world：那里能同时看到 __lab / Store 和 contextBridge 暴露的桥。
  win.webContents.on('did-finish-load', async () => {
    try {
      const code = await fsp.readFile(BOOTSTRAP, 'utf8');
      if (win && !win.isDestroyed()) await win.webContents.executeJavaScript(code);
    } catch (e) {
      console.error('[desktop] bootstrap 注入失败:', e.message);
    }
  });

  await win.loadFile(file);
}

function buildMenu() {
  const template = [
    {
      label: '文件',
      submenu: [
        { label: '导出配置为 JSON…', accelerator: 'CmdOrCtrl+Shift+S', click: () => sendCommand('export') },
        { label: '导入配置…', accelerator: 'CmdOrCtrl+O', click: () => sendCommand('import') },
        { type: 'separator' },
        {
          label: '打开配置目录',
          click: async () => {
            const dir = configDir();
            await fsp.mkdir(dir, { recursive: true });
            await shell.openPath(dir);
          }
        },
        { type: 'separator' },
        { label: '退出', role: 'quit' }
      ]
    },
    {
      label: '视图',
      submenu: [
        { label: '重新加载', role: 'reload' },
        { label: '开发者工具', role: 'toggleDevTools' },
        { type: 'separator' },
        { label: '实际大小', role: 'resetZoom' },
        { label: '放大', role: 'zoomIn' },
        { label: '缩小', role: 'zoomOut' },
        { type: 'separator' },
        { label: '全屏', role: 'togglefullscreen' }
      ]
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '关于',
          click: () => dialog.showMessageBox(win, {
            type: 'info',
            title: '关于',
            message: '桌面破坏神 · 伤害实验室',
            detail: `桌面壳 v1.1.0\nElectron ${process.versions.electron} / Chromium ${process.versions.chrome}\n配置目录：${configDir()}\n数据版本见页面内页脚`,
            buttons: ['确定']
          })
        }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpc() {
  ipcMain.handle('desktop:info', () => ({
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    packaged: app.isPackaged,
    configDir: configDir(),
    htmlPath: htmlPath()
  }));

  ipcMain.handle('desktop:save-dialog', async (_e, suggested) => {
    const dir = configDir();
    await fsp.mkdir(dir, { recursive: true });
    return dialog.showSaveDialog(win, {
      title: '导出配置',
      defaultPath: path.join(dir, String(suggested || 'deskrawl-config.json')),
      filters: [{ name: 'JSON 配置', extensions: ['json'] }]
    });
  });

  ipcMain.handle('desktop:open-dialog', () => dialog.showOpenDialog(win, {
    title: '导入配置',
    properties: ['openFile'],
    filters: [{ name: 'JSON 配置', extensions: ['json'] }]
  }));

  ipcMain.handle('desktop:read', async (_e, p) => {
    const target = safePath(p);
    const stat = await fsp.stat(target);
    if (!stat.isFile() || stat.size > MAX_CONFIG_BYTES) throw new Error('配置文件不存在或过大');
    return fsp.readFile(target, 'utf8');
  });

  ipcMain.handle('desktop:write', async (_e, p, data) => {
    const target = safePath(p);
    if (typeof data !== 'string' || Buffer.byteLength(data, 'utf8') > MAX_CONFIG_BYTES) {
      throw new Error('配置内容异常或过大');
    }
    await fsp.writeFile(target, data, 'utf8');
    return target;
  });

  ipcMain.handle('desktop:notify', (_e, message, isError) => dialog.showMessageBox(win, {
    type: isError ? 'error' : 'info',
    title: isError ? '操作失败' : '桌面版',
    message: String(message || ''),
    buttons: ['确定']
  }));
}

app.whenReady().then(() => {
  registerIpc();
  buildMenu();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
