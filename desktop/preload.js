'use strict';

/* 隔离 world 的桥：页面拿不到 Node / ipcRenderer，只能用下面这组白名单方法。
   onCommand 把主进程菜单事件转发给 bootstrap.js 注册的处理器。 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deskrawlDesktop', {
  info: () => ipcRenderer.invoke('desktop:info'),
  pickSave: name => ipcRenderer.invoke('desktop:save-dialog', name),
  pickOpen: () => ipcRenderer.invoke('desktop:open-dialog'),
  readFile: p => ipcRenderer.invoke('desktop:read', p),
  writeFile: (p, data) => ipcRenderer.invoke('desktop:write', p, data),
  notify: (message, isError) => ipcRenderer.invoke('desktop:notify', String(message), !!isError),

  onCommand: handler => {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, cmd) => {
      Promise.resolve()
        .then(() => handler(cmd))
        .catch(err => ipcRenderer.invoke('desktop:notify', String(err && err.message || err), true));
    };
    ipcRenderer.on('desktop:command', listener);
    return () => ipcRenderer.removeListener('desktop:command', listener);
  }
});
