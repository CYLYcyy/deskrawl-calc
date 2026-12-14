#!/usr/bin/env node
/* 桌面端素材门禁（verify:desktop-assets）
 *
 * 起因（2026-12-13 真实事故）：仓库根 assets/poster-rooftop.jpg 只有 web 用上了，
 * 桌面端全仓 0 处 ImageBrush、csproj 也没打包这张图 —— 验收过 web 截图就以为「两端都有背景」，
 * 结果桌面端永远是实色底。这是「规范写了、门禁没守」的典型缺口：素材在仓库里存在、
 * XAML 也编译得过，但没人检查「引用了的素材是否随包」。
 *
 * 查四件事：
 *   1) csproj 的 <Resource>/<None> 随包清单里每个文件真实存在（路径写错 = 装完白屏/无图）；
 *   2) 每个 .xaml 里的 {StaticResource}/{DynamicResource} 都能在 App.xaml 或同文件里找到 x:Key 定义
 *      （WPF 缺 key 不报编译错，运行期才炸，和 12-11 的 Background=UnsetValue 崩溃同源）；
 *   3) 海报确实被用起来：App.xaml 有 PosterBrush、MainWindow 引用了它、ImageSource 指向的
 *      正是 csproj 打包的那份文件（且不是占位小图）；
 *   4) web 与桌面端引用同一份素材路径（设计语言里「同一份文件」是硬要求）。
 *
 * 零依赖，只读。退出码 1 = 有缺口。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(p, 'utf8');
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const problems = [];
const fail = (m) => problems.push(m);
const stripComments = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

const APP = path.join(ROOT, 'desktop', 'DeskrawlLab.App');
const CSPROJ = path.join(APP, 'DeskrawlLab.App.csproj');
if (!fs.existsSync(CSPROJ)) {
  console.error('FAIL: 找不到 ' + rel(CSPROJ));
  process.exit(1);
}

/* ---------- 1. csproj 随包清单 ---------- */
const csproj = read(CSPROJ);
const packaged = []; // { include, abs, link }
for (const m of csproj.matchAll(/<(Resource|None|Content)\s+([^>]*?)\/?>/g)) {
  const kind = m[1];
  const attrs = m[2];
  const inc = (attrs.match(/Include="([^"]+)"/) || [])[1];
  if (!inc) continue;
  // CoreScripts 这种间接清单由 check-parity 守，这里只看直接写路径的条目
  const link = (attrs.match(/Link="([^"]+)"/) || [])[1] || null;
  for (const one of inc.split(';').map((s) => s.trim()).filter(Boolean)) {
    if (/[*?%]/.test(one)) continue; // 通配条目跳过
    if (one.startsWith('@(')) continue; // MSBuild 间接清单（CoreScripts 由 check-parity 守）
    const abs = path.resolve(APP, one.replace(/\\/g, '/'));
    packaged.push({ kind, include: one, abs, link: link || one });
    if (!fs.existsSync(abs)) fail('csproj 随包条目指向不存在的文件: ' + one);
  }
}
const posterLink = packaged.find((p) => /poster-rooftop\.jpg$/.test(p.link.replace(/\\/g, '/')));
if (!posterLink) fail('csproj 没有把 assets/poster-rooftop.jpg 打进桌面端（<Resource Include=... Link=...>）');

/* ---------- 2. xaml 资源引用 ---------- */
const xamls = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!/^(bin|obj)$/.test(e.name)) walk(p);
    } else if (/\.xaml$/i.test(e.name)) xamls.push(p);
  }
})(APP);
const keys = new Map(); // key -> 文件
for (const f of xamls) {
  const text = stripComments(read(f));
  for (const m of text.matchAll(/x:Key="([^"]+)"/g)) keys.set(m[1], rel(f));
}
const refs = new Map(); // key -> Set(文件)
for (const f of xamls) {
  const text = stripComments(read(f));
  for (const m of text.matchAll(/\{(?:Static|Dynamic)Resource\s+([^{}\s]+)\s*\}/g)) {
    if (!refs.has(m[1])) refs.set(m[1], new Set());
    refs.get(m[1]).add(rel(f));
  }
}
for (const [k, files] of refs) {
  if (!keys.has(k)) fail('xaml 引用了不存在的资源 key: ' + k + '（' + [...files].join(', ') + '）');
}

/* ---------- 3. 海报真的用起来 ---------- */
const appXaml = stripComments(read(path.join(APP, 'App.xaml')));
let posterSrcNorm = null;
const posterBrush = appXaml.match(/<ImageBrush[^>]*x:Key="PosterBrush"[^>]*\/>/s) || appXaml.match(/<ImageBrush[^>]*x:Key="PosterBrush"[\s\S]*?<\/ImageBrush>/);
if (!posterBrush) {
  fail('App.xaml 缺 PosterBrush（桌面端没有海报笔刷 = 背景永远是实色）');
} else {
  const blk = posterBrush[0];
  const src = (blk.match(/ImageSource="([^"]+)"/) || [])[1];
  if (!src) {
    fail('PosterBrush 缺 ImageSource');
  } else {
    const norm = src.replace(/\\/g, '/').replace(/^\/+/, '');
    posterSrcNorm = norm;
    const hit = packaged.find((p) => p.link.replace(/\\/g, '/').replace(/^\/+/, '') === norm);
    if (!hit) fail('PosterBrush 指向 ' + src + '，但 csproj 没有打包这个路径');
    // 派生资产（-blur.jpg）是从清晰海报烤出来的背景层：它天然压得小（大半径高斯后高频全丢），
    // 用清晰图的 100KB 门槛会误杀。规矩改成「派生版必须能找到它的清晰原图」，而不是放宽门槛本身。
    const derived = /-blur\.(jpe?g|png)$/.test(norm);
    if (derived && !packaged.some((p) => /poster-rooftop\.jpg$/.test(p.link.replace(/\\/g, '/')))) {
      fail('PosterBrush 用的是派生模糊图，但清晰原图 assets/poster-rooftop.jpg 没有随包');
    }
    const floor = derived ? 40 * 1024 : 100 * 1024;
    if (fs.existsSync(hit.abs) && fs.statSync(hit.abs).size < floor) {
      fail('海报文件只有 ' + fs.statSync(hit.abs).size + ' 字节，疑似占位图');
    }
  }
}
const mainXaml = stripComments(read(path.join(APP, 'MainWindow.xaml')));
if (!mainXaml.includes('{StaticResource PosterBrush}')) fail('MainWindow.xaml 没有引用 PosterBrush（笔刷定义了但没人用）');

/* ---------- 3b. 运行期按 pack 路径自检 ---------- */
// 图编进程序集但 pack 路径写错时，界面只是「没有背景」：不抛异常、Res 兜底也看不到。
// App.xaml.cs 启动时要按同一路径解一次，路径必须与 PosterBrush 的 ImageSource 一致。
const appCs = stripComments(read(path.join(APP, 'App.xaml.cs')));
const packUri = appCs.match(/pack:\/\/application:,,,\/([^"]+)/);
if (!packUri) {
  fail('App.xaml.cs 缺海报 pack 路径自检（图取不到只表现为实色底，日志里必须留一行）');
} else if (posterSrcNorm) {
  const got = packUri[1].replace(/\\/g, '/').replace(/^\/+/, '');
  if (got !== posterSrcNorm) fail('App.xaml.cs 自检的 pack 路径是 ' + packUri[1] + '，PosterBrush 用的是 ' + posterSrcNorm);
}

/* ---------- 4. web 与桌面同一份素材 ---------- */
const webIndex = read(path.join(ROOT, 'web', 'index.html'));
if (!/assets\/poster-rooftop\.jpg/.test(webIndex)) {
  fail('web/index.html 不再引用 assets/poster-rooftop.jpg（两端共用同一份素材的约定断了）');
}
// 单文件网页把海报内联成 base64；没内联则 dist 打开就是实色底（同一事故的 web 版）
const DIST = path.join(ROOT, 'dist', 'deskrawl-lab.html');
if (fs.existsSync(DIST)) {
  const dist = read(DIST);
  const m = dist.match(/data:image\/jpeg;base64,([A-Za-z0-9+/=]+)/);
  if (!m) fail('dist/deskrawl-lab.html 没有内联海报（单文件打开会丢背景；跑 flow build）');
  else if (m[1].length < 40000) fail('dist 内联的海报 base64 只有 ' + m[1].length + ' 字符，疑似占位图');
}

/* ---------- 5. 构建按钮（.cmd）真的能跑 ---------- */
// 事故（2026-12-13）：仓库从 src\Desktop 搬到 desktop\ 后，desktop\build.cmd 里还写着
// src\Desktop\DeskrawlLab.sln，一点就 MSB1009「项目文件不存在」——按钮在那儿，但早就坏了。
// 第二个坑：.cmd 必须是 CRLF；LF-only 的批处理在 goto/循环里会错位，报「'SK' 不是内部或外部命令」。
const CMDS = ['build.cmd', 'desktop/build.cmd', 'desktop/run.cmd', 'desktop/publish.cmd'];
for (const c of CMDS) {
  const abs = path.join(ROOT, c);
  if (!fs.existsSync(abs)) { fail('缺构建入口: ' + c); continue; }
  const raw = fs.readFileSync(abs).toString('latin1');
  const lf = (raw.match(/\n/g) || []).length;
  const crlf = (raw.match(/\r\n/g) || []).length;
  if (lf !== crlf) fail(c + ' 是 LF 换行（cmd.exe 在 goto/循环里会错位执行，必须 CRLF）');
  // 注释行（rem / ::）里提到旧路径是历史说明，不算错——只看真正会执行的命令行
  const code = fs.readFileSync(abs, 'utf8')
    .split(/\r?\n/)
    .filter((l) => !/^\s*(rem\b|::)/i.test(l))
    .join('\n');
  if (/src[\\/]Desktop/i.test(code)) fail(c + ' 里还写着 src/Desktop（仓库已搬到 desktop/）');
  for (const m of code.matchAll(/([A-Za-z0-9_.\\/-]+\.(?:sln|csproj))/g)) {
    const p = m[1].replace(/[\\/]+/g, '/');
    if (!/^(desktop|src)\.?\//.test(p) && !/^\.\//.test(p)) continue;
    if (!fs.existsSync(path.join(ROOT, p))) fail(c + ' 指向不存在的工程文件: ' + m[1]);
  }
}

/* ---------- 输出 ---------- */
if (problems.length) {
  console.error('FAIL: 桌面端素材/资源接线 ' + problems.length + ' 处缺口');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log('OK: 海报随包、' + keys.size + ' 个资源 key 全部可解析、MainWindow 背景层已接上（' +
  xamls.length + ' 个 xaml，' + refs.size + ' 个引用）、' + CMDS.length + ' 个 .cmd 构建入口路径与换行正确');