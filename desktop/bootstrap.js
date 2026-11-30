'use strict';

/* 由主进程在 did-finish-load 后注入页面主 world。
   这里能访问 window.__lab / window.Store / window.DESKRAWL_DATA，
   又只能通过 preload 暴露的 deskrawlDesktop 桥操作文件系统。
   不修改、不重新打包根目录的 deskrawl-lab.html。 */

(() => {
  if (window.__deskrawlDesktopBooted) return;
  const api = window.deskrawlDesktop;
  if (!api) return;
  window.__deskrawlDesktopBooted = true;

  const D = window.DESKRAWL_DATA || {};
  const V = D.VERSION || {};

  function lab() {
    if (!window.__lab || typeof window.__lab.snapshot !== 'function') {
      throw new Error('页面尚未就绪，请等页面加载完成后再试');
    }
    return window.__lab;
  }

  /* 与 Store.exportFile 同一格式，桌面版导出的文件网页版可直接导入，反之亦然。 */
  function buildPayload(snap, name) {
    const st = window.__lab && window.__lab.state;
    return {
      app: 'deskrawl-damage-lab',
      schema: 2,
      game: V.game || '',
      dataDate: V.dataDate || '',
      exportedAt: new Date().toISOString(),
      name: name || '未命名配置',
      meta: { dps: st && st._result ? Math.round(st._result.dps) : 0 },
      snapshot: window.Store.normalize(snap)
    };
  }

  async function exportConfig() {
    const snap = lab().snapshot();
    const day = new Date().toISOString().slice(0, 10);
    const name = `deskrawl-${day}${V.game ? '-' + V.game : ''}`;
    const picked = await api.pickSave(`${name}.json`);
    if (!picked || picked.canceled || !picked.filePath) return;
    await api.writeFile(picked.filePath, JSON.stringify(buildPayload(snap, name), null, 2));
    await api.notify(`已导出配置：\n${picked.filePath}`);
  }

  async function importConfig() {
    const picked = await api.pickOpen();
    if (!picked || picked.canceled || !picked.filePaths || !picked.filePaths[0]) return;
    const text = await api.readFile(picked.filePaths[0]);
    const res = window.Store.parseFile(text);
    if (!res || !res.ok) throw new Error(res && res.error || '配置文件解析失败');
    lab().load(res.snap);
    const warnings = (res.warnings || []).join('\n');
    await api.notify(`已导入「${res.name}」${warnings ? '\n' + warnings : ''}`);
  }

  api.onCommand(async cmd => {
    if (cmd === 'export') return exportConfig();
    if (cmd === 'import') return importConfig();
  });
})();
