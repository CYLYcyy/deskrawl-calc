#!/usr/bin/env node
/* 桌面端素材门禁（verify:delivery 子检查）
 *
 * 起因（2026-12-13 真实事故）：仓库根 assets/poster-rooftop.jpg 只有 web 用上了，
 * 桌面端全仓 0 处 ImageBrush、csproj 也没打包这张图 —— 验收过 web 截图就以为「两端都有背景」，
 * 结果桌面端永远是实色底。这是「规范写了、门禁没守」的典型缺口：素材在仓库里存在、
 * XAML 也编译得过，但没人检查「引用了的素材是否随包」。
 *
 * 逐项查以下内容：
 *   1) csproj 的 <Resource>/<None> 随包清单里每个文件真实存在（路径写错 = 装完白屏/无图）；
 *   2) 每个 .xaml 里的 {StaticResource}/{DynamicResource} 都能在 App.xaml 或同文件里找到 x:Key 定义
 *      （WPF 缺 key 不报编译错，运行期才炸，和 12-11 的 Background=UnsetValue 崩溃同源）；
 *   3) 海报确实被用起来：App.xaml 有 PosterBrush、MainWindow 引用了它、ImageSource 指向的
 *      正是 csproj 打包的那份文件（且不是占位小图）；
 *   4) web 与桌面端引用同一份素材路径（设计语言里「同一份文件」是硬要求）；
 *   5) 桌面壳 = WPF + WebView2，承载与网页端同一份 dist/deskrawl-lab.html：包引用、随包/复制、
 *      XAML 控件、宿主桥（虚拟主机/WebMessage/CapturePreview）、native-bridge 接线与 dist 内联。
 *      （2026-12-29 起旧 WPF 六页退役：桌面端不再自带一套界面，能力与网页端同一份源码产出。）
 *   6) 构建入口（.cmd）换行/旧路径，以及桌面工程接线（sln 引用、net8.0-windows、CoreScripts
 *      随包路径真实存在且拷到 core\）——不跑 dotnet build，CI 与本地跑同一段断言。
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
  // CoreScripts 这种间接清单由本文件第 7 节与 check-parity 守，这里只看直接写路径的条目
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

/* ---------- 5. 桌面壳 = WPF + WebView2，承载同一份 web 前端 ---------- */
// 2026-12-29 架构迁移：旧 WPF 六页退役，桌面端改为「WPF 壳 + WebView2 承载 dist/deskrawl-lab.html」。
// 这一组断言守的是「同一份界面」真的接上了：页面随包/复制 → XAML 有 WebView2 控件 →
// 宿主桥（虚拟主机 + WebMessage + CapturePreview）在位 → 页面侧 native-bridge 被 index 引用并内联进 dist。
const csprojWv = csproj.match(/<PackageReference\s+Include="Microsoft\.Web\.WebView2"\s+Version="([^"]+)"/);
if (!csprojWv) fail('csproj 缺 Microsoft.Web.WebView2 包引用（桌面壳用 WebView2 承载 web 前端，旧 WPF 六页已退役）');
const distEntry = packaged.find((p) => /(^|[\\/])dist[\\/]deskrawl-lab\.html$/.test(p.include) && p.kind === 'Content');
if (!distEntry) {
  fail('csproj 没有把 dist/deskrawl-lab.html 作为 <Content> 随包（桌面端界面就是它，缺了启动只能停在壳层）');
} else {
  const linkNorm = distEntry.link.replace(/\\/g, '/').replace(/^\/+/, '');
  if (linkNorm !== 'web/deskrawl-lab.html') {
    fail('dist/deskrawl-lab.html 的 Link 应为 web\\deskrawl-lab.html（MainWindow 从输出目录 web\\ 找页面），现在是 ' + distEntry.link);
  }
  const tag = csproj.match(/<Content[^>]*dist[\\/]deskrawl-lab\.html[^>]*>/);
  if (tag && (!/CopyToOutputDirectory="(PreserveNewest|Always)"/.test(tag[0]) || !/CopyToPublishDirectory="(PreserveNewest|Always)"/.test(tag[0]))) {
    fail('csproj 的 dist/deskrawl-lab.html <Content> 缺 CopyToOutputDirectory / CopyToPublishDirectory（构建或发布后输出目录会没有页面）');
  }
  if (tag && !/ExcludeFromSingleFile="true"/.test(tag[0])) {
    fail('csproj 的 dist/deskrawl-lab.html <Content> 缺 ExcludeFromSingleFile="true"（PublishSingleFile 会把页面压进 exe，发布目录就没有 web\\deskrawl-lab.html，publish.cmd 第 4 步会失败）');
  }
}
if (!/xmlns:wv2="clr-namespace:Microsoft\.Web\.WebView2\.Wpf[;"]/.test(mainXaml) || !/<wv2:WebView2\b/.test(mainXaml)) {
  fail('MainWindow.xaml 没有 WebView2 控件（xmlns:wv2 + <wv2:WebView2>）—— 桌面壳没把页面承载起来');
}
const mainCsAll = read(path.join(APP, 'MainWindow.xaml.cs'));
const HOST_MARKERS = [
  ['CoreWebView2Environment.CreateAsync', 'CoreWebView2Environment.CreateAsync（创建 WebView2 环境）'],
  ['SetVirtualHostNameToFolderMapping', 'SetVirtualHostNameToFolderMapping（把输出目录 web\\ 映射为页面虚拟主机）'],
  ['PostWebMessageAsJson', 'PostWebMessageAsJson（宿主 → 页面消息通道）'],
  ['CapturePreviewAsync', 'CapturePreviewAsync（--shot 截图）'],
  ['Arg(args, "route")', '--route 路由参数'],
  ['Arg(args, "shot")', '--shot 截图参数'],
  ['Arg(args, "probe")', '--probe 探针参数'],
  ['"deskrawl-lab.html"', '输出目录 deskrawl-lab.html 页面定位'],
];
for (const [needle, label] of HOST_MARKERS) if (!mainCsAll.includes(needle)) fail('MainWindow.xaml.cs 缺 ' + label + '（WebView2 壳/宿主桥接线不完整）');
// 页面侧原生桥：只在 WebView2 宿主里挂 window.DeskrawlNative；普通浏览器下为 undefined（网页端不受影响）。
const bridgeAbs = path.join(ROOT, 'web', 'src', 'native-bridge.js');
if (!fs.existsSync(bridgeAbs)) {
  fail('缺 web/src/native-bridge.js（桌面端原生导入的页面侧桥：只读内存 / 存档读取）');
} else {
  const bridge = read(bridgeAbs);
  for (const [needle, label] of [
    ['window.chrome', 'window.chrome.webview 宿主探测（非桌面环境不挂桥）'],
    ['window.DeskrawlNative', 'window.DeskrawlNative 暴露'],
    ['__DL_NATIVE_PROBE__', '__DL_NATIVE_PROBE__ 门禁探针'],
    ['stateFromCfg', '导入后经 stateFromCfg 写回同一状态模型'],
  ]) if (!bridge.includes(needle)) fail('native-bridge.js 缺 ' + label);
}
const appTagPos = webIndex.indexOf('<script src="./src/app.js"></script>');
const bridgeTagPos = webIndex.search(/<script\s+src="\.\/src\/native-bridge\.js"\s*><\/script>/);
if (bridgeTagPos < 0) fail('web/index.html 没有引入 ./src/native-bridge.js');
else if (appTagPos >= 0 && bridgeTagPos < appTagPos) fail('web/index.html 的 native-bridge.js 应在 app.js 之后引入（等 App 先就绪）');
if (fs.existsSync(DIST)) {
  const dist = read(DIST);
  if (!/data-src="\.\/src\/native-bridge\.js"/.test(dist) || !dist.includes('window.DeskrawlNative') || !dist.includes('__DL_NATIVE_PROBE__')) {
    fail('dist/deskrawl-lab.html 没有内联 native-bridge.js（桌面端加载的页面没有原生导入入口；跑 flow build）');
  }
}

/* ---------- 6. 构建按钮（.cmd）真的能跑 ---------- */
// 事故（2026-12-13）：仓库从 src\Desktop 搬到 desktop\ 后，desktop\build.cmd 里还写着
// src\Desktop\DeskrawlLab.sln，一点就 MSB1009「项目文件不存在」——按钮在那儿，但早就坏了。
// 第二个坑：.cmd 必须是 CRLF；LF-only 的批处理在 goto/循环里会错位，报「'SK' 不是内部或外部命令」。
const CMDS = ['build.cmd', 'desktop/build.cmd', 'desktop/run.cmd', 'desktop/publish.cmd', 'mod/build.cmd'];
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
    if (!/^desktop\//.test(p) && !/^\.\//.test(p)) continue;
    if (!fs.existsSync(path.join(ROOT, p))) fail(c + ' 指向不存在的工程文件: ' + m[1]);
  }
}

/* ---------- 7. 桌面工程接线（不跑 dotnet build 的静态校验） ---------- */
// 旧 Electron 壳的「开发路径 ≠ 打包路径」事故换了载体仍然存在：CoreClient 只认 core\bridge.mjs，
// 而「引擎随包」靠 csproj 的 CoreScripts 相对路径 + LinkBase=core。路径写错时本地可能能跑、
// 装完的 exe 直接没有引擎。这段断言原先只存在于 CI 的内联脚本，本地 verify 覆盖不到；
// 现在收进本门禁，CI 只跑 flow verify。
const SLN = path.join(ROOT, 'desktop', 'DeskrawlLab.sln');
if (!fs.existsSync(SLN)) fail('缺 desktop/DeskrawlLab.sln');
else if (!read(SLN).includes('DeskrawlLab.App\\DeskrawlLab.App.csproj')) fail('sln 未引用 App csproj（入口路径写错）');
if (!/<UseWPF>\s*true\s*<\/UseWPF>/i.test(csproj)) fail('csproj 未启用 <UseWPF>true</UseWPF>');
if (!/<TargetFramework>\s*net8\.0-windows\s*<\/TargetFramework>/i.test(csproj)) fail('csproj TargetFramework 必须是 net8.0-windows');
const coreMatch = csproj.match(/<CoreScripts\s+Include="([^"]+)"/);
if (!coreMatch) fail('csproj 缺少 CoreScripts 引擎文件清单（CoreClient 只找 core\\bridge.mjs）');
else {
  const coreNames = [];
  for (const relPath of coreMatch[1].split(';').map((s) => s.trim()).filter(Boolean)) {
    const abs = path.resolve(APP, relPath.replace(/\\/g, '/'));
    if (!fs.existsSync(abs)) { fail('CoreScripts 引擎随包路径不存在: ' + relPath); continue; }
    coreNames.push(path.basename(abs));
  }
  if (!coreNames.includes('bridge.mjs')) fail('CoreScripts 必须含 bridge.mjs（CoreClient 只找 core\\bridge.mjs）');
}
if (!/<None\s+Include="@\(CoreScripts\)"[^>]*CopyToOutputDirectory="PreserveNewest"[^>]*LinkBase="core"/.test(csproj)) {
  fail('csproj 缺 None Include="@(CoreScripts)" ... CopyToOutputDirectory="PreserveNewest" LinkBase="core"（引擎不会拷到 core\\）');
}

/* ---------- 输出 ---------- */
if (problems.length) {
  console.error('FAIL: 桌面端素材/资源接线 ' + problems.length + ' 处缺口');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log('OK: 海报随包、' + keys.size + ' 个资源 key 全部可解析、MainWindow 背景层已接上（' +
  xamls.length + ' 个 xaml，' + refs.size + ' 个引用）、WebView2 壳与 native-bridge 接线完整（第 ' +
  csprojWv[1] + ' 包、dist 已内联桥）、' + CMDS.length + ' 个 .cmd 构建入口路径与换行正确、sln/csproj 接线与 CoreScripts 随包路径有效');
