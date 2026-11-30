'use strict';

/* 统一启动器。Electron 宿主（WorkBuddy / VS Code 等）会往子进程注入两个环境变量：
     ELECTRON_RUN_AS_NODE=1  → electron.exe 退化成纯 Node，不开窗口
     NODE_OPTIONS=--require=<host shim> → Chromium 启动时加载 Node shim，直接 STATUS_BREAKPOINT
   两者都必须在 spawn 前清掉；require('electron') 会在二进制缺失时自动下载。 */

const { spawn } = require('node:child_process');

const env = Object.assign({}, process.env);
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_NO_ATTACH_CONSOLE;
delete env.NODE_OPTIONS;

const electron = require('electron');
const child = spawn(electron, [__dirname], {
  cwd: __dirname,
  env,
  stdio: 'inherit',
  windowsHide: true
});

child.on('exit', code => process.exit(code == null ? 0 : code));
child.on('error', err => {
  console.error('启动 Electron 失败:', err.message);
  process.exit(1);
});
