/* 把多文件前端打包成单文件自包含 HTML
 * 用法：node build-standalone.mjs
 * 产出：仓库根目录的 deskrawl-lab.html —— 任何环境双击即可用（无外部脚本依赖）
 * 背景：受限预览面板/沙箱 iframe 里 <script src="./x.js"> 相对路径加载失败，
 *       导致整个 app 不初始化、tab 点了没反应。内联后彻底消除该问题。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');

// 按 index.html 中的出现顺序抽取 <script src="..."></script>
const scriptRe = /<script\s+src=["']([^"']+)["']\s*><\/script>/g;
const files = [];
let m;
while ((m = scriptRe.exec(html)) !== null) files.push(m[1]);

// 防御：JS 内容里若出现 </script> 会提前闭合标签，需转义
const safe = s => s.replace(/<\/script>/gi, '<\\/script>');

let out = html;

/* 样式表内联：<link rel="stylesheet" href="./styles.css"> → <style>。单文件产物在 file:// 下
 * 没有相对路径可解析，外链 CSS 会 404、整页裸奔；内联后再统一跑 assets 的 url() 内联。 */
const linkRe = /<link\s+rel=["']stylesheet["']\s+href=["']([^"']+)["']\s*\/?>/g;
let cssCount = 0;
out = out.replace(linkRe, (whole, rel) => {
  const fp = path.join(WEB, rel);
  if (!fs.existsSync(fp)) { console.error('缺少样式:', rel); process.exit(1); }
  cssCount++;
  const css = fs.readFileSync(fp, 'utf8').replace(/<\/style>/gi, '<\\/style>');
  return `<style data-href="${rel}">\n${css}\n</style>`;
});
for (const rel of files) {
  const fp = path.join(WEB, rel);
  if (!fs.existsSync(fp)) {
    console.error('缺少文件:', rel);
    process.exit(1);
  }
  const code = fs.readFileSync(fp, 'utf8');
  const tag = `<script src="${rel}"></script>`;
  const inline = `<script data-src="${rel}">\n${safe(code)}\n</script>`;
  if (!out.includes(tag)) {
    console.error('未在 HTML 中找到引用:', tag);
    process.exit(1);
  }
  // 关键：replacement 必须用函数形式，否则 inline 里的 $$ / $& / $` 会被
  // String.replace 当作特殊替换模式（app.js 的 `const $$` 曾被改成 `const $` 导致重复声明）
  out = out.replace(tag, () => inline);
}

/* C2：组合求解 Worker 的源码（内联成 <script type="text/plain" id="comboWorkerSrc">）
 * 为什么内联：单文件产物不许有外链，而 new Worker('./combo-worker.js') 在 file:// 下必被拦；
 *   blob: Worker 在 file:// 下可用（2026-12-09 实测，见 .workbuddy/c2-worker-probe.json），
 *   所以运行期 Blob(内联文本) → Worker。开发态 index.html 没有这个元素，app.js 回落主线程切片。
 * 顺序不可颠倒：prelude 先给 Worker 补 window 别名（data.js 的 window.DESKRAWL_DATA 没有 typeof 守卫），
 *   然后才是 6 个依赖，最后是胶水（combo-worker.js，页面不单独加载）。 */
const WORKER_DEPS = ['../engine/data.js', '../engine/minion-data.js', '../engine/engine.js', '../engine/affix.js', '../engine/runes.js', '../engine/combo-solver.js'];
const workerParts = ['/* 前导：Worker 里没有 window，源文件用 window.X 挂全局 */\nself.window = self;'];
for (const rel of WORKER_DEPS) {
  const fp = path.join(WEB, rel);
  if (!fs.existsSync(fp)) { console.error('缺少 Worker 依赖:', rel); process.exit(1); }
  workerParts.push(fs.readFileSync(fp, 'utf8'));
}
workerParts.push(fs.readFileSync(path.join(WEB, '../engine/combo-worker.js'), 'utf8'));
const workerSrc = safe(workerParts.join('\n;\n'));
const workerTag = `<script type="text/plain" id="comboWorkerSrc">\n${workerSrc}\n</script>`;
if (!out.includes('</body>')) { console.error('HTML 里没有 </body>，无法插入 Worker 源'); process.exit(1); }
out = out.replace('</body>', () => workerTag + '\n</body>');

/* 视觉资产内联：单文件产物不许有外链，海报等图按 data URI 嵌入（站内 .webp 是文档稿，不进产物） */
const assetRe = /url\("(\.\.\/assets\/[^"]+)"\)/g;
const assetHits = new Set();
out = out.replace(assetRe, (whole, rel) => {
  const fp = path.join(WEB, rel);
  if (!fs.existsSync(fp)) { console.error('缺少资产:', rel); process.exit(1); }
  const ext = path.extname(fp).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  const b64 = fs.readFileSync(fp).toString('base64');
  assetHits.add(rel);
  return 'url("data:' + mime + ';base64,' + b64 + '")';
});
const outPath = path.join(WEB, '..', 'dist', 'deskrawl-lab.html');
fs.writeFileSync(outPath, out, 'utf8');
console.log('已打包:', outPath);
console.log('内联资产:', assetHits.size, [...assetHits].join(', '));
console.log('内联脚本数:', files.length);
console.log('内联样式表:', cssCount);
console.log('内联文件:', files.join(', '));
console.log('单文件大小:', (Buffer.byteLength(out, 'utf8') / 1024).toFixed(0) + ' KB');
console.log('Worker 内联源:', WORKER_DEPS.concat('../engine/combo-worker.js').join(', '),
  '·', (Buffer.byteLength(workerSrc, 'utf8') / 1024).toFixed(0) + ' KB');
