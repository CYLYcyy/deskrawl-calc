'use strict';

/* 桌面版启动冒烟（本地用，需 Node 22+ 的全局 WebSocket）：
 * 启动 Electron → 连 CDP → 断言页面/桥/存档接口/文件 IO 与网页版格式互通 → 清理进程。
 * 菜单点击属人工交互，这里验证的是它依赖的全部底层能力。
 * 用法：node smoke.mjs（在 desktop/ 下先 npm install）。 */

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
if (typeof WebSocket === 'undefined') {
  console.error('需要 Node 22+（全局 WebSocket）');
  process.exit(1);
}
let exe;
try { exe = require('electron'); } catch (e) {
  console.error('缺少 Electron 运行时，请先 npm install：' + e.message);
  process.exit(1);
}

const port = 9400 + Math.floor(Math.random() * 500);
const tmpFile = path.join(os.tmpdir(), `deskrawl-desktop-smoke-${process.pid}.json`);
// 宿主是 Electron 应用时注入的两个变量会让 electron.exe 退化成纯 Node / 启动即崩
const env = Object.assign({}, process.env);
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_NO_ATTACH_CONSOLE;
delete env.NODE_OPTIONS;
const child = spawn(exe, [root, `--remote-debugging-port=${port}`], {
  cwd: root, env, stdio: 'ignore', windowsHide: true
});

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? '  ok  ' : '  FAIL'} ${name}${detail ? '  · ' + detail : ''}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

let ws;

function cleanup() {
  try { fs.rmSync(tmpFile, { force: true }); } catch { /* noop */ }
  try { if (ws) ws.close(); } catch { /* noop */ }
  if (process.platform === 'win32') {
    try { execFileSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'ignore' }); } catch { /* noop */ }
  } else {
    try { child.kill('SIGKILL'); } catch { /* noop */ }
  }
}

try {
  let page;
  for (let i = 0; i < 80 && !page; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      page = list.find(t => t.type === 'page' && t.url.includes('deskrawl-lab.html'));
    } catch { /* 还没起来 */ }
    if (!page) await sleep(150);
  }
  if (!page) throw new Error('Electron 窗口未在超时内出现');

  ws = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  let seq = 0;
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const send = (method, params = {}) => new Promise(res => {
    const n = ++seq;
    pending.set(n, res);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) {
      throw new Error(String(r.result.exceptionDetails.text || '页面脚本异常'));
    }
    return r.result && r.result.result ? r.result.result.value : undefined;
  };

  // 等页面初始化完成（__lab 由 app.js 在初始化末尾挂上）
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    ready = await ev('!!(window.__lab && window.__deskrawlDesktopBooted)').catch(() => false);
    if (!ready) await sleep(200);
  }
  check('页面加载并注入 bootstrap', ready);
  const title = String(await ev('document.title'));
  check('标题正确', /桌面破坏神/.test(title), title);
  check('__lab 快照接口可用', await ev('typeof window.__lab.snapshot === "function" && typeof window.__lab.load === "function"'));
  check('contextBridge 桥已暴露', await ev('typeof window.deskrawlDesktop === "object"'));
  check('页面拿不到 Node（隔离生效）', await ev('typeof window.require === "undefined" && typeof window.process === "undefined"'));
  check('Store / 真源全局可用', await ev('!!(window.Store && window.DESKRAWL_DATA && window.DESKRAWL_DATA.VERSION)'));
  // file:// 下 localStorage 可能被策略禁用：这是信息项，不是失败（README 已说明退化为内存态）
  console.log(`  info  localStorage: ${await ev('window.Store.available === true') ? '可用' : '不可用（内存态，用菜单导入导出持久化）'}`);

  const info = await ev('window.deskrawlDesktop.info()');
  check('主进程 IPC 可用', !!(info && info.electron), info ? `Electron ${info.electron}` : '');

  // 走一遍真实的文件 IO 桥 + Store.parseFile，验证桌面版导出格式与网页版互通
  const p = tmpFile.replace(/\\/g, '/');
  const roundTrip = await ev(`(async () => {
    const api = window.deskrawlDesktop;
    const V = window.DESKRAWL_DATA.VERSION;
    const payload = {
      app: 'deskrawl-damage-lab', schema: 2, game: V.game, dataDate: V.dataDate,
      exportedAt: new Date().toISOString(), name: 'smoke', meta: {},
      snapshot: window.Store.normalize(window.__lab.snapshot())
    };
    await api.writeFile(${JSON.stringify(p)}, JSON.stringify(payload, null, 2));
    const text = await api.readFile(${JSON.stringify(p)});
    const parsed = window.Store.parseFile(text);
    return { bytes: text.length, ok: parsed.ok, err: parsed.error, keys: Object.keys(parsed.snap || {}).length };
  })()`);
  check('文件写入 / 读取桥可用', !!(roundTrip && roundTrip.bytes > 100), roundTrip ? `${roundTrip.bytes} 字节` : '');
  check('导出格式可被网页版解析', !!(roundTrip && roundTrip.ok && roundTrip.keys > 5),
    roundTrip ? `${roundTrip.keys} 个配置字段` : String(roundTrip && roundTrip.err));

  const fail = results.filter(r => !r.pass);
  console.log(`\n${results.length - fail.length}/${results.length} 通过`);
  cleanup();
  process.exit(fail.length ? 1 : 0);
} catch (e) {
  console.error('\n冒烟失败:', e.message);
  check('启动流程', false, e.message);
  cleanup();
  process.exit(1);
} finally {
  try { if (ws) ws.close(); } catch { /* noop */ }
}
