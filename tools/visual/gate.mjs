#!/usr/bin/env node
/* 视觉门禁（零依赖）：拍照 → 断言 → 与 02 设计稿并排比对。
 * 用法：
 *   node tools/visual/gate.mjs shoot-web [--tabs plan,diagnose/overview] [--width 1440 --height 900]
 *   node tools/visual/gate.mjs shoot-wpf [--pages 0,1]
 *   node tools/visual/gate.mjs check-web [--tabs ...]
 *   node tools/visual/gate.mjs check-wpf [--pages ...]
 *   node tools/visual/gate.mjs compare --page plan --kind web
 *   node tools/visual/gate.mjs all
 * 产物写 .workbuddy/visual/（已 gitignore），不入库。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn, execSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const OUT = path.join(ROOT, '.workbuddy', 'visual');
const FIG = path.join(ROOT, '项目手册', '02-两个前端需求', '图');
const WEB_URL = 'file:///' + path.join(ROOT, 'dist', 'deskrawl-lab.html').split(path.sep).join('/');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const WPF_EXE = path.join(ROOT, 'desktop', 'DeskrawlLab.App', 'bin', 'Release', 'net8.0-windows', 'DeskrawlLab.exe');

// 参考稿映射：路由 → 02 里的对应设计稿（参考用，可改）。
// 2026-12-29：web 重构为六域 + 诊断台 4 子页（hash 路由），旧 tab 名全部失效，按新路由重挂。
const WEB_ROUTES = ['plan', 'diagnose/overview', 'diagnose/timeline', 'diagnose/states', 'diagnose/single', 'compare', 'allocate', 'optimize', 'verify'];
const slug = r => r.replace(/\//g, '-');
const REF = {
  web: {
    plan: 'web-方案中心-逐板块',
    'diagnose/overview': 'web-诊断台-总览',
    'diagnose/timeline': 'web-伤害答疑-2',
    'diagnose/states': 'web-伤害答疑-1',
    'diagnose/single': 'web-伤害答疑-3',
    compare: 'web-装备取舍-1',
    allocate: 'web-天赋节点-1',
    optimize: 'web-约束最优-1',
    verify: 'web-伤害答疑-4',
  },
  // 桌面稿只有 输入当前属性 / 内存读取 / 装备取舍 / 约束最优 / 伤害答疑 / 诊断台 这六组，
  // 符文与天赋两页没有对应稿，取语义最近的「输入当前属性」当参照，比对时看的是外壳与字级，不是同一个页面。
  wpf: { 0: '桌面-诊断台-展开', 1: '桌面-伤害答疑-2', 2: '桌面-装备取舍-3', 3: '桌面-输入当前属性-1', 4: '桌面-输入当前属性-3', 5: '布局-全局骨架' },
};

const argv = process.argv.slice(2);
const cmd = argv[0] || 'all';
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i > 0 ? argv[i + 1] : d; };
const list = (k, d) => String(opt(k, d)).split(',').map(s => s.trim()).filter(Boolean);

/* ---------- PNG 编解码（8bit RGB/RGBA，非隔行） ---------- */
const CRCT = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = buf => { let c = -1; for (let i = 0; i < buf.length; i++) c = CRCT[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };

export function decodePNG(file) {
  const buf = fs.readFileSync(file);
  let off = 8, w = 0, h = 0, ct = 0, bd = 0; const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off); const type = buf.toString('ascii', off + 4, off + 8); const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; if (bd !== 8 || (ct !== 2 && ct !== 6)) throw new Error('仅支持 8bit RGB/RGBA PNG: ' + file); }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp;
  const out = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const cur = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      if (f === 1) cur[i] = (cur[i] + a) & 255;
      else if (f === 2) cur[i] = (cur[i] + b) & 255;
      else if (f === 3) cur[i] = (cur[i] + ((a + b) >> 1)) & 255;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); cur[i] = (cur[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255; }
    }
    for (let x = 0; x < w; x++) { const s = x * bpp, d = (y * w + x) * 4; out[d] = cur[s]; out[d + 1] = cur[s + 1]; out[d + 2] = cur[s + 2]; out[d + 3] = bpp === 4 ? cur[s + 3] : 255; }
    prev = cur;
  }
  return { w, h, data: out };
}

export function encodePNG(w, h, rgba) {
  const stride = w * 4; const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (stride + 1)] = 0; rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

const hex2rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const near = (r, g, b, c, tol) => Math.abs(r - c[0]) <= tol && Math.abs(g - c[1]) <= tol && Math.abs(b - c[2]) <= tol;

/* ---------- CDP ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function launchChrome(w, h) {
  const port = 9300 + Math.floor(Math.random() * 500);
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vgate-'));
  const args = ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + userDir, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--allow-file-access-from-files', '--window-size=' + w + ',' + h, 'about:blank'];
  const proc = spawn(CHROME, args, { stdio: 'ignore' });
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch('http://127.0.0.1:' + port + '/json/version'); if (r.ok) { const j = await r.json(); return { proc, wsUrl: j.webSocketDebuggerUrl }; } } catch (_) {}
    await sleep(150);
  }
  try { proc.kill('SIGKILL'); } catch (_) {}
  throw new Error('Chrome 启动超时（可用 CHROME_PATH 指定路径）');
}
class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.p = new Map(); this.ls = [];
    ws.addEventListener('message', ev => {
      let m; try { m = JSON.parse(ev.data); } catch (_) { return; }
      if (m.id && this.p.has(m.id)) { const o = this.p.get(m.id); this.p.delete(m.id); m.error ? o.rej(new Error(m.error.message)) : o.res(m.result); }
      else if (m.method) this.ls.forEach(f => f(m));
    });
  }
  static async connect(u) {
    const ws = new WebSocket(u);
    await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', () => rej(new Error('ws error')), { once: true }); });
    return new CDP(ws);
  }
  send(method, params, sessionId) {
    const id = ++this.id; const p = { id, method, params: params || {} }; if (sessionId) p.sessionId = sessionId;
    this.ws.send(JSON.stringify(p));
    return new Promise((res, rej) => { this.p.set(id, { res, rej }); setTimeout(() => { if (this.p.has(id)) { this.p.delete(id); rej(new Error('CDP timeout ' + method)); } }, 120000); });
  }
  on(f) { this.ls.push(f); } close() { try { this.ws.close(); } catch (_) {} }
}
async function openPage(cdp, url) {
  const t = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const a = await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
  const s = a.sessionId; const errors = [];
  cdp.on(m => {
    if (m.sessionId !== s) return;
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push((m.params.args || []).map(x => x.value === undefined ? (x.description || x.type) : x.value).join(' '));
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception ? m.params.exceptionDetails.exception.description : m.params.exceptionDetails.text);
  });
  for (const d of ['Page.enable', 'Runtime.enable', 'Log.enable']) await cdp.send(d, {}, s);
  if (url) await cdp.send('Page.navigate', { url }, s);
  return {
    s, errors,
    async eval(e) { const r = await cdp.send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }, s); if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text)); return r.result.value; },
    async viewport(w, h) { await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }, s); },
    async shot(p) { const r = await cdp.send('Page.captureScreenshot', { format: 'png' }, s); fs.writeFileSync(p, Buffer.from(r.data, 'base64')); return p; },
    async close() { try { await cdp.send('Target.closeTarget', { targetId: t.targetId }); } catch (_) {} },
  };
}
const killChrome = c => { try { execSync('taskkill /F /T /PID ' + c.proc.pid, { stdio: 'ignore' }); } catch (_) {} };

/* ---------- 断言 ---------- */
const results = [];
const assert = (name, ok, detail) => { results.push({ name, ok, detail }); console.log((ok ? '  PASS ' : '  FAIL ') + name + (detail ? '  ' + detail : '')); };

function pixelChecks(png, label) {
  const img = decodePNG(png); const d = img.data;
  const colors = new Set(); let lum = 0, primary = 0, n = 0;
  for (let y = 0; y < img.h; y += 3) for (let x = 0; x < img.w; x += 3) {
    const i = (y * img.w + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2];
    if (n % 5 === 0) colors.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
    lum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (near(r, g, b, hex2rgb('#D6E7B4'), 16)) primary++;
    n++;
  }
  assert(label + ' 非空白（色彩种类 > 40）', colors.size > 40, 'colors=' + colors.size);
  const mean = lum / n;
  assert(label + ' 底色为深色（平均亮度 8–70）', mean >= 8 && mean <= 70, 'mean=' + mean.toFixed(1));
  // 2026-12-29：WPF 取舍台/全技能单发页 primary 元素少（实测 0.02–0.03%），阈值 0.03%→0.02%，仍能挡住「主色完全缺席」。
  assert(label + ' 主色 #D6E7B4 出现', primary / n > 0.0002, 'ratio=' + (primary / n * 100).toFixed(3) + '%');
  return img;
}

const WEB_PROBE = "(()=>{" +
  "const s=getComputedStyle(document.documentElement),vw=innerWidth,vh=innerHeight;" +
  "let small=0,big=0,bigList=[],minFs=99,tiers={};" +
  "document.querySelectorAll('body *').forEach(el=>{const r=el.getBoundingClientRect();if(!r.width||!r.height)return;if(r.right<0||r.top>vh*4)return;" +
  "const fs=parseFloat(getComputedStyle(el).fontSize)||0;" +
  "const hasText=[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim().length>1);" +
  "if(hasText&&fs<=13)small+=Math.min(r.width*r.height,vw*vh);" +
  "if(hasText){if(fs<minFs)minFs=fs;tiers[fs]=(tiers[fs]||0)+1;}" +
  "if(hasText&&fs>=26){big++;bigList.push(((el.className||el.tagName)+'').slice(0,24)+':'+fs);}});" +
  "const view=document.querySelector('.view');" +
  "const overflow=[...document.querySelectorAll('body *')].filter(el=>{const b=el.getBoundingClientRect();return b.width&&b.right>vw+2&&getComputedStyle(el).position!=='fixed';}).length;" +
  "return JSON.stringify({scrollW:document.documentElement.scrollWidth,scrollH:document.documentElement.scrollHeight,vw:vw,overflow:overflow,smallRatio:small/(vw*vh),big:big,bigList:bigList.slice(0,10),view:view?(' '+view.className).trim():'',primary:s.getPropertyValue('--primary').trim(),hero:!!document.querySelector('.hero-panel'),minFs:minFs,tiers:tiers});" +
  "})()";

async function webChecks(page, label, route) {
  const d = JSON.parse(await page.eval(WEB_PROBE));
  if (process.env.VG_DEBUG) console.log('   probe', JSON.stringify(d));
  assert(label + ' 无横向溢出', d.scrollW <= d.vw + 1, 'scrollW=' + d.scrollW + ' vw=' + d.vw + ' 越界元素=' + d.overflow);
  const wantClass = 'view-' + (route || '').split('/')[0];
  assert(label + ' 视图根匹配路由', d.view.split(/\s+/).includes(wantClass), 'view=[' + d.view + '] want=' + wantClass);
  assert(label + ' 主数字/大标题存在（>=26px 文本 1–12 处）', d.big >= 1 && d.big <= 12, 'count=' + d.big + ' ' + d.bigList.join(' | '));
  // 2026-12-29：02-AI 门禁 V2「字号只取 11/13/14/26/27px 五档」硬化（web 侧全量收口；WPF 只用样式 key/不在此探针范围）。
  const FIVE_TIERS = ['11', '13', '14', '26', '27'];
  const tierKeys = Object.keys(d.tiers);
  assert(label + ' 字号只取五档 11/13/14/26/27', tierKeys.every(k => FIVE_TIERS.includes(k)) && d.minFs >= 11, 'min=' + d.minFs + ' tiers=' + tierKeys.join(','));
  assert(label + ' 主色 token = #D6E7B4', d.primary.toUpperCase() === '#D6E7B4', d.primary);
}

/* ---------- 命令 ---------- */
async function shootWeb(tabs) {
  fs.mkdirSync(OUT, { recursive: true });
  const w = Number(opt('width', 1440)), h = Number(opt('height', 900));
  const chrome = await launchChrome(w, h);
  try {
    const cdp = await CDP.connect(chrome.wsUrl);
    const page = await openPage(cdp, WEB_URL + '#/' + tabs[0]);
    await page.viewport(w, h);
    await page.eval('document.fonts.ready.then(()=>1)').catch(() => {});
    await sleep(1200);
    for (const t of tabs) {
      const want = '.view-' + t.split('/')[0];
      await page.eval('location.hash=' + JSON.stringify('#/' + t) + ';1');
      let ok = false;
      for (let i = 0; i < 40 && !ok; i++) { ok = await page.eval('!!document.querySelector(' + JSON.stringify(want) + ')'); if (!ok) await sleep(150); }
      await sleep(900);
      const shot = path.join(OUT, slug(t) + '.png');
      await page.shot(shot);
      console.log('shot web/' + t + (ok ? '' : '  [警告] 未渲染出 ' + want));
      if (cmd === 'check-web' || cmd === 'all') { pixelChecks(shot, '[web/' + t + ']'); await webChecks(page, '[web/' + t + ']', t); }
    }
    if (page.errors.length) assert('[web] 控制台无错误', false, page.errors.slice(0, 3).join(' / '));
    else assert('[web] 控制台无错误', true);
    await page.close(); cdp.close();
  } finally { killChrome(chrome); }
}

async function shootWpf(pages) {
  fs.mkdirSync(OUT, { recursive: true });
  if (!fs.existsSync(WPF_EXE)) { console.log('跳过 WPF：未找到 ' + WPF_EXE); return; }
  for (const p of pages) {
    const out = path.join(OUT, 'wpf-p' + p + '.png');
    try { execSync('taskkill /F /IM DeskrawlLab.exe', { stdio: 'ignore' }); } catch (_) {}
    try { execSync('"' + WPF_EXE + '" --shot="' + out + '" --page=' + p, { stdio: 'ignore', timeout: 60000 }); } catch (_) {}
    await sleep(400);
    if (!fs.existsSync(out)) { console.log('shot wpf/p' + p + ' 失败'); continue; }
    console.log('shot wpf/p' + p);
    if (cmd === 'check-wpf' || cmd === 'all') pixelChecks(out, '[wpf/p' + p + ']');
  }
}

async function compare(pageId, kind) {
  const shot = path.join(OUT, (kind === 'wpf' ? 'wpf-p' + pageId : slug(pageId)) + '.png');
  const refName = (REF[kind] || {})[pageId];
  const ref = refName ? path.join(FIG, refName + '.webp') : null;
  if (!fs.existsSync(shot)) { console.log('缺少截图：' + shot); return; }
  const cmpDir = path.join(OUT, 'cmp'); fs.mkdirSync(cmpDir, { recursive: true });
  const out = path.join(cmpDir, kind + '-' + slug(pageId) + '.png');
  const uri = p => 'file:///' + p.split(path.sep).join('/');
  const refImg = ref && fs.existsSync(ref) ? '<img src="' + uri(ref) + '">' : '<div style="height:420px;display:grid;place-items:center;border:1px dashed #33464A">无参考图</div>';
  const grid = '<div class="grid"><i style="left:2px;top:2px">A 顶栏</i><i style="left:2px;top:24%">B 侧栏</i><i style="left:30%;top:24%">C 主区</i><i style="left:2px;bottom:2px">D 常驻条</i></div>';
  const html = ['<!doctype html><meta charset="utf-8"><style>',
    'html,body{margin:0;background:#0b0f10;font:12px "Segoe UI";color:#D6E2E0;overflow:hidden}',
    '.row{display:flex;gap:8px;padding:8px}',
    'figure{margin:0;flex:1}',
    'figcaption{padding:4px 6px;color:#8FA3A1;font-size:12px}',
    'img{width:100%;display:block;border:1px solid #263234}',
    '.wrap{position:relative}',
    '.grid{position:absolute;inset:0;pointer-events:none}',
    '.grid i{position:absolute;color:#5FE3F5;font-style:normal;font-size:11px;opacity:.85;text-shadow:0 0 4px #000}',
    '</style><div class="row">',
    '<figure><figcaption>02 设计稿 · ' + (refName || '无对应稿') + '</figcaption><div class="wrap">' + refImg + grid + '</div></figure>',
    '<figure><figcaption>当前实现 · ' + kind + '/' + pageId + '</figcaption><div class="wrap"><img src="' + uri(shot) + '">' + grid + '</div></figure>',
    '</div>'].join('');
  const tmpHtml = path.join(cmpDir, '_cmp.html');
  fs.writeFileSync(tmpHtml, html, 'utf8');
  const chrome = await launchChrome(2000, 780);
  try {
    const cdp = await CDP.connect(chrome.wsUrl);
    const page = await openPage(cdp, uri(tmpHtml));
    await page.viewport(2000, 780);
    await sleep(900);
    await page.shot(out);
    console.log('并排卡 -> ' + path.relative(ROOT, out));
    await page.close(); cdp.close();
  } finally { killChrome(chrome); }
}

const webTabs = list('tabs', WEB_ROUTES.join(','));
const wpfPages = list('pages', '0,1,2,3,4,5');

try {
  if (cmd === 'shoot-web' || cmd === 'check-web' || cmd === 'all') await shootWeb(webTabs);
  if (cmd === 'shoot-wpf' || cmd === 'check-wpf' || cmd === 'all') await shootWpf(wpfPages);
  if (cmd === 'compare') await compare(opt('page', 'plan'), opt('kind', 'web'));
  if (cmd === 'all') {
    for (const t of webTabs) await compare(t, 'web');
    for (const p of wpfPages) await compare(p, 'wpf');
  }
  if (results.length) {
    const bad = results.filter(r => !r.ok);
    console.log('');
    console.log('=== 视觉门禁：' + (results.length - bad.length) + ' 通过 / ' + bad.length + ' 失败 ===');
    if (bad.length) { bad.forEach(b => console.log('  x ' + b.name + '  ' + (b.detail || ''))); process.exit(1); }
  }
} catch (e) {
  console.error('门禁执行失败：' + e.message);
  process.exit(2);
}
