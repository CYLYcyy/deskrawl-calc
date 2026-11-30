'use strict';

/* 无 GUI 环境下的业务逻辑冒烟（需 Node 22+ 的全局 WebSocket）：
 * Chrome headless + 模拟 contextBridge → 验证 bootstrap.js 的导出/导入闭环。
 * 与 smoke.mjs 互补：那个验真实 Electron 窗口，这个验页面侧逻辑，
 * 在没有可用 Electron 运行时（或 CI 无桌面）时也能跑。
 * 用法：node smoke-browser.mjs，可用 CHROME_PATH 指定浏览器。 */

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(root, '..');
const html = path.join(repo, 'deskrawl-lab.html');
const bootstrap = fs.readFileSync(path.join(root, 'bootstrap.js'), 'utf8');
const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
];
const chrome = candidates.find(p => p && fs.existsSync(p));

if (!chrome) { console.error('找不到 Chrome/Edge，请设置 CHROME_PATH'); process.exit(1); }
if (!fs.existsSync(html)) { console.error('缺少根目录 deskrawl-lab.html'); process.exit(1); }
if (typeof WebSocket === 'undefined') { console.error('需要 Node 22+（全局 WebSocket）'); process.exit(1); }

const port = 9600 + Math.floor(Math.random() * 300);
const profile = path.join(os.tmpdir(), `deskrawl-browser-smoke-${process.pid}`);
const fileUrl = 'file:///' + html.replace(/\\/g, '/');
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* noop */ }
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-first-run', `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`, 'about:blank'
], { stdio: 'ignore', windowsHide: true });

const mock = `
window.__mockFiles = {}; window.__mockHandler = null; window.__mockNotifies = [];
window.deskrawlDesktop = {
  info: async () => ({ electron: 'mock' }),
  pickSave: async () => ({ canceled: false, filePath: 'C:/tmp/mock-config.json' }),
  pickOpen: async () => ({ canceled: false, filePaths: ['C:/tmp/mock-config.json'] }),
  readFile: async p => window.__mockFiles[p],
  writeFile: async (p, d) => { window.__mockFiles[p] = d; },
  notify: async (m, e) => { window.__mockNotifies.push({ m, e }); },
  onCommand: h => { window.__mockHandler = h; return () => {}; }
};`;

const ok = [];
const check = (n, p, d = '') => { ok.push(!!p); console.log(`${p ? '  ok  ' : '  FAIL'} ${n}${d ? '  · ' + d : ''}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function cleanup() {
  if (process.platform === 'win32') {
    try { execFileSync('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { stdio: 'ignore' }); } catch { /* noop */ }
  } else {
    try { proc.kill('SIGKILL'); } catch { /* noop */ }
  }
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* 清理失败不影响结论 */ }
}

let ws;
try {
  let page;
  for (let i = 0; i < 80 && !page; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      page = list.find(t => t.type === 'page');
    } catch { /* 还没起来 */ }
    if (!page) await sleep(150);
  }
  if (!page) throw new Error('浏览器未启动');

  ws = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  let seq = 0;
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const send = (method, params = {}) => new Promise(res => {
    const n = ++seq; pending.set(n, res);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) throw new Error(String(r.result.exceptionDetails.text || 'page error'));
    return r.result && r.result.result ? r.result.result.value : undefined;
  };

  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: mock });
  await send('Page.navigate', { url: fileUrl });
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    ready = await ev('!!(window.__lab && window.Store && window.DESKRAWL_DATA)').catch(() => false);
    if (!ready) await sleep(200);
  }
  check('单文件页面加载完成', ready);

  await ev(bootstrap);
  check('bootstrap 注册命令处理器', await ev('typeof window.__mockHandler === "function" && window.__deskrawlDesktopBooted === true'));

  const exported = await ev(`(async () => {
    await window.__mockHandler('export');
    const text = window.__mockFiles['C:/tmp/mock-config.json'];
    if (!text) return { err: '没有写出文件' };
    const o = JSON.parse(text);
    const parsed = window.Store.parseFile(text);
    return { bytes: text.length, app: o.app, schema: o.schema, game: o.game,
             ok: parsed.ok, err: parsed.error, keys: Object.keys(parsed.snap || {}).length };
  })()`);
  check('导出写出配置', !!(exported && exported.bytes > 100), exported ? `${exported.bytes} 字节` : '');
  check('payload 与网页版同格式', !!(exported && exported.app === 'deskrawl-damage-lab' && exported.schema === 2 && exported.game),
    exported ? `${exported.app} / schema ${exported.schema} / ${exported.game}` : '');
  check('可被 Store.parseFile 解析', !!(exported && exported.ok && exported.keys > 5),
    exported ? `${exported.keys} 个配置字段${exported.err ? ' / ' + exported.err : ''}` : '');

  const imported = await ev(`(async () => {
    const before = window.__mockNotifies.length;
    await window.__mockHandler('import');
    return { added: window.__mockNotifies.length - before,
             last: JSON.stringify((window.__mockNotifies.slice(-1)[0] || {}).m || '').slice(0, 80) };
  })()`);
  check('导入命令闭环（__lab.load 未抛错）', !!(imported && imported.added === 1 && /已导入/.test(imported.last)),
    imported ? imported.last : '');

  const fails = ok.filter(x => !x).length;
  console.log(`\n${ok.length - fails}/${ok.length} 通过`);
  cleanup();
  try { if (ws) ws.close(); } catch { /* noop */ }
  process.exit(fails ? 1 : 0);
} catch (e) {
  console.error('\n浏览器冒烟失败:', e.message);
  cleanup();
  process.exit(1);
}
