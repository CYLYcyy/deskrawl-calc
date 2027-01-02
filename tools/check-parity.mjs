/* 三端一致性门禁（verify:delivery 子检查）
 *
 * 一句话：L2 的三个消费者各自持有一份 L1 的拷贝，这份拷贝必须与 engine/ 逐字节相同。
 * 这是「三端数字一致」唯一能机器判定的部分——算法只有一份，谁都不许自带一份改过的。
 *
 * 查三件事：
 *   1) dist/deskrawl-lab.html：web/index.html 引用的每个 <script src> 都必须内联，且内联内容 == web/ 源文件
 *      （含 comboWorkerSrc 里的 6 个 Worker 依赖）。
 *   2) dist/skill/：包内 engine/ truth/ knowledge/ 与 TOOLS/FILES 必须与仓库源逐字节相同，
 *      且包内不许出现源里没有的 engine/truth/knowledge 文件（避免产物夹带旧版本或私货）。
 *   3) desktop：csproj 的 CoreScripts 必须等于桌面端运行所需的 6 个文件；
 *      engine/ 顶层新增了 .js/.mjs 就必须决定它进不进桌面端（显式白名单）。
 *
 * 为什么用「读生成器的清单」而不是自己再抄一份：清单只能有一处可写入口。
 * build-standalone.mjs 的 WORKER_DEPS、build-skill.mjs 的 TOOLS/DIRS/FILES 都直接从源脚本解析。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(p, 'utf8');
const norm = (s) => s.replace(/\r\n/g, '\n');
const safe = (s) => s.replace(/<\/script>/gi, '<\\/script>');
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

const problems = [];
const notes = [];
const fail = (m) => problems.push(m);

/* ---------- 1. 单文件网页 ---------- */
const WEB = path.join(ROOT, 'web');
const DIST = path.join(ROOT, 'dist', 'deskrawl-lab.html');
if (!fs.existsSync(DIST)) {
  fail('缺 dist/deskrawl-lab.html（跑 node tools/flow.mjs build）');
} else {
  const html = norm(read(path.join(WEB, 'index.html')));
  const dist = norm(read(DIST));
  const srcRefs = [...html.matchAll(/<script\s+src=["']([^"']+)["']\s*><\/script>/g)].map((m) => m[1]);
  const inlined = new Map();
  for (const m of dist.matchAll(/<script data-src="([^"]+)">\n([\s\S]*?)\n<\/script>/g)) inlined.set(m[1], m[2]);
  for (const src of srcRefs) {
    const fp = path.join(WEB, src);
    if (!fs.existsSync(fp)) { fail('web/index.html 引用了不存在的文件: ' + src); continue; }
    if (!inlined.has(src)) { fail('dist 未内联: ' + src); continue; }
    const want = norm(safe(read(fp)));
    const got = inlined.get(src);
    if (got !== want) fail('dist 内联内容与 web/' + src + ' 不一致（dist 是旧的，或有人手改过 dist）');
  }
  if (inlined.size !== srcRefs.length) {
    fail('dist 内联脚本 ' + inlined.size + ' 个，index.html 引用 ' + srcRefs.length + ' 个');
  }
  // 单文件分发的立项目的就是消除 <script src> 相对路径加载失败导致 app 不初始化。
  if (/<script\s+src=["']/.test(dist)) fail('dist 单文件仍含外部 <script src> 引用（内联不完整）');

  // Worker 依赖：build-standalone.mjs 的 WORKER_DEPS 数组
  const bs = read(path.join(ROOT, 'tools', 'build-standalone.mjs'));
  const wm = bs.match(/const WORKER_DEPS = \[([^\]]+)\]/);
  if (!wm) {
    fail('build-standalone.mjs 里找不到 WORKER_DEPS 数组（生成器改了名则本门禁需同步）');
  } else {
    const deps = [...wm[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
    const wb = dist.match(/<script type="text\/plain" id="comboWorkerSrc">\n([\s\S]*?)\n<\/script>/);
    if (!wb) fail('dist 缺 comboWorkerSrc 内联块');
    else {
      const body = wb[1];
      for (const dep of deps) {
        const fp = path.join(WEB, dep);
        if (!fs.existsSync(fp)) { fail('Worker 依赖不存在: ' + dep); continue; }
        if (!body.includes(norm(safe(read(fp))))) fail('comboWorkerSrc 里的 ' + dep + ' 与源不一致');
      }
      notes.push('dist 内联 ' + srcRefs.length + ' 个页面脚本 + ' + deps.length + ' 个 Worker 依赖，逐字节一致');
    }
  }
}

/* ---------- 2. skill 包 ---------- */
const PKG = path.join(ROOT, 'dist', 'skill', 'deskrawl-damage-analyst');
if (!fs.existsSync(PKG)) {
  notes.push('dist/skill 未生成，跳过包内比对（flow build 会生成）');
} else {
  const bsk = read(path.join(ROOT, 'tools', 'build-skill.mjs'));
  const arr = (name) => {
    const m = bsk.match(new RegExp('const ' + name + ' = \\[([\\s\\S]*?)\\];'));
    if (!m) return null;
    return [...m[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]);
  };
  const TOOLS = arr('TOOLS');
  const DIRS = arr('DIRS');
  const FILES = [...bsk.matchAll(/\[\s*'([^']+)'\s*,\s*'([^']+)'\s*\]/g)].map((m) => m[1]);
  if (!TOOLS || !DIRS) fail('build-skill.mjs 里解析不到 TOOLS / DIRS 数组');
  else {
    for (const d of DIRS) {
      const srcDir = path.join(ROOT, d);
      const dstDir = path.join(PKG, d);
      if (!fs.existsSync(dstDir)) { fail('skill 包缺目录 ' + d + '/'); continue; }
      const walk = (p, base) => {
        const out = [];
        for (const e of fs.readdirSync(p, { withFileTypes: true })) {
          const abs = path.join(p, e.name);
          if (e.isDirectory()) out.push(...walk(abs, base));
          else out.push(path.relative(base, abs).split(path.sep).join('/'));
        }
        return out;
      };
      const srcFiles = new Set(walk(srcDir, srcDir));
      const dstFiles = new Set(walk(dstDir, dstDir));
      for (const f of srcFiles) {
        if (!dstFiles.has(f)) { fail('skill 包缺 ' + d + '/' + f); continue; }
        if (norm(read(path.join(srcDir, f))) !== norm(read(path.join(dstDir, f)))) {
          fail('skill 包 ' + d + '/' + f + ' 与源不一致（包是旧的）');
        }
      }
      for (const f of dstFiles) if (!srcFiles.has(f)) fail('skill 包夹带了源里没有的文件: ' + d + '/' + f);
    }
    for (const t of TOOLS) {
      const a = path.join(ROOT, 'tools', t), b = path.join(PKG, 'tools', t);
      if (!fs.existsSync(b)) { fail('skill 包缺 tools/' + t); continue; }
      if (norm(read(a)) !== norm(read(b))) fail('skill 包 tools/' + t + ' 与源不一致');
    }
    for (const f of FILES) {
      if (f === 'SKILL.md') continue; // 生成时会把仓库维护段换成包内命令，内容本来不同
      const b = path.join(PKG, f);
      if (!fs.existsSync(b)) { fail('skill 包缺 ' + f); continue; }
      if (norm(read(path.join(ROOT, f))) !== norm(read(b))) fail('skill 包 ' + f + ' 与源不一致');
    }
    // SKILL.md 是唯一的「生成时改写」文件：必须带产物横幅，且不得残留仓库维护段
    const pkgSkill = path.join(PKG, 'SKILL.md');
    if (!fs.existsSync(pkgSkill)) fail('skill 包缺 SKILL.md');
    else {
      const t = read(pkgSkill);
      if (!/生成产物/.test(t)) fail('skill 包 SKILL.md 缺「生成产物」横幅（可能被手改）');
      if (/^node tools\/build-/m.test(t)) fail('skill 包 SKILL.md 残留仓库维护命令（node tools/build-*）');
      if (/^> \*\*源 \/ 产物分工\*\*/m.test(t)) fail('skill 包 SKILL.md 仍写着「源 / 产物分工」（对使用者自相矛盾）');
    }
    notes.push('skill 包 engine/' + 'truth/' + 'knowledge/ 与 tools/ 逐字节一致');
  }
}

/* ---------- 3. 桌面端随包清单 ---------- */
const CSPROJ = path.join(ROOT, 'desktop', 'DeskrawlLab.App', 'DeskrawlLab.App.csproj');
if (!fs.existsSync(CSPROJ)) {
  fail('缺 desktop/DeskrawlLab.App/DeskrawlLab.App.csproj');
} else {
  const cs = read(CSPROJ);
  const m = cs.match(/<CoreScripts Include="([^"]+)"/);
  const EXPECT = ['data.js', 'affix.js', 'runes.js', 'minion-data.js', 'engine.js', 'bridge.mjs'];
  // 桌面端不需要的引擎文件：
  //   浏览器侧：状态容器、求解器、Worker（由 web 单文件内联或由页面自身加载）
  //   外部插件/观测对拍：probe*.mjs、hit-compare.mjs、observation*.mjs、ability-map.mjs（供 tools/ 与探针用，不进 WPF）
  const DESKTOP_UNUSED = [
    'store.js', 'solver.js', 'combo-solver.js', 'combo-worker.js', 'solver-worker.js',
    'probe.mjs', 'probe-bridge.mjs', 'hit-compare.mjs', 'observation.mjs', 'observation.test.mjs', 'ability-map.mjs', 'slaves-zh.mjs', 'zone-breakdown.mjs',
  ];
  if (!m) fail('csproj 里找不到 CoreScripts Include');
  else {
    const listed = m[1].split(';').map((s) => s.trim()).filter(Boolean).map((s) => path.basename(s.replace(/\\/g, '/')));
    for (const f of EXPECT) if (!listed.includes(f)) fail('桌面端随包清单缺 engine/' + f);
    for (const f of listed) if (!EXPECT.includes(f)) fail('桌面端随包清单有意外文件 engine/' + f + '（如确需随包，请同步本门禁的 EXPECT）');
    const onDisk = fs.readdirSync(path.join(ROOT, 'engine')).filter((f) => /\.(js|mjs)$/.test(f));
    for (const f of onDisk) {
      if (!listed.includes(f) && !DESKTOP_UNUSED.includes(f)) {
        fail('engine/' + f + ' 未进桌面端清单，也不在非桌面白名单里——请决定它属于哪边');
      }
    }
    notes.push('桌面端随包 ' + listed.length + ' 个引擎文件，与 engine/ 顶层清单吻合');
  }
}

/* ---------- 4. 探针构筑页：天赋展示取已分配总账，不取运行时子集 ---------- */
try {
  const { probeInternals } = await import('../engine/probe.mjs');
  const rows = [
    [6, '冰寒惩戒', 1, 'core'], [10, '燎原之火', 8, ''], [42, '风暴精通', 8, ''],
    [5, '点燃', 1, 'core'], [20, '风暴处决者', 10, ''], [39, '奥术储能', 8, ''],
    [1, '法力涌流', 8, ''], [4, '灼热之刃', 4, ''], [15, '爆燃', 1, 'core'],
    [0, '奥术洞察', 10, ''], [3, '奥术延伸', 3, ''], [21, '烈焰守护', 8, ''],
  ];
  // 固定回归样本：存档已分配 12 项/70 点，Player.pvn 运行时字典只剩 37 点。
  const allocatedTalentList = rows.map(([id, label, points, core]) => ({ name: 'T' + id, label, points, core }));
  const overview = probeInternals.makeOverview(
    { allocatedTalentList, talentList: [{ name: 'runtime-only', points: 37 }], equipped: [], runes: [], classKey: 'sorcerer' },
    { window: {} }, {}, {}, {},
  );
  const card = overview.cards.find(c => c.id === 'talents');
  if (!card || card.value !== '已投入 70 点') fail('构筑页天赋展示没有采用已分配总账（应显示已投入 70 点）');
  else if (card.lines.length !== 12 || !card.lines.every(x => typeof x === 'string')) fail('构筑页天赋展示缺实际效果，或核心行破坏旧版字符串协议');
  else if (!card.lines.slice(0, 3).every(x => x.startsWith('核心 · ')) || card.lines[3].startsWith('核心 · ')) fail('构筑页天赋展示未把三项核心置顶');
  else notes.push('探针构筑页回归：已分配 12 项/70 点，不再误取运行时 37 点');
} catch (e) {
  fail('探针构筑页回归无法执行: ' + (e && e.message ? e.message : String(e)));
}

/* ---------- 汇总 ---------- */
if (problems.length) {
  console.error('FAIL: 三端拷贝与源不一致 ' + problems.length + ' 处');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log('OK: 三端拷贝与源一致');
for (const n of notes) console.log('  · ' + n);
