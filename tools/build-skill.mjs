/* 生成 self-contained、安装即用的 Agent Skill 产物
 * 用法：node tools/build-skill.mjs（从仓库根执行，零依赖）
 * 产出：dist/skill/deskrawl-damage-analyst/ —— 整个目录丢进 ~/.workbuddy/skills/ 或
 *       ~/.codebuddy/skills/ 即可加载；源 SKILL.md 仍留在仓库，本脚本只生成产物。
 *
 * 为什么不用重写路径：源 SKILL.md 里的命令都是"仓库根相对路径"
 *   （node tools/calc.mjs --check、node tools/baseline.mjs --compare truth/baseline-before.json、
 *    python3 tools/cross_validate.py）。包内只要保持
 *   SKILL.md + tools/ + engine/ + truth/ + knowledge/ 这套相对结构原样，
 *   命令在包目录内（cwd=包根）就能直接跑——所有工具都用 import.meta.url 相对定位 engine/truth，
 *   与 cwd 无关。这是最干净的"源/产物身份拆分"：源在仓库、产物在 dist/、脚本保证一致。
 *
 * 工具取舍（取舍依据是实测的依赖，见文末注释）：
 *   必带：calc / baseline / invariants / test-brittle / anchor-e2e / reconcile / ability-pct /
 *         coverage（只读 engine/ + truth/）+ cross_validate.py（缺外部依赖时按原逻辑跳过）。
 *   reconcile.mjs 还会读 项目手册/01 两份 md 做登记校验、写 VERIFICATION.md：
 *     实测发现这两份 md 缺失时 LEDGERS=[] 导致所有 unaligned 条目被判 noLedger → 非零退出。
 *     故一并打包这两份 md（放在与仓库相同的 项目手册/01-游戏机制/ 相对位置）。
 *   实测还发现 claims.json 的 M01 条目 site 指向 desktop/…/RunesView.xaml.cs 的 StatLine 符号，
 *     缺该文件会让 reconcile 判 badSite 非零退出；一并打包这一个 C# 文件（仅为满足落点审计）。
 *   reconcile 写 VERIFICATION.md 到包根，是 self-contained 包内的本地产物，无跨仓副作用。
 *   不带：check-docs.mjs（强依赖 项目手册/01 全文）、build-standalone.mjs（依赖 web/）、
 *         visual/gate.mjs（依赖 Chrome/设计图/dist）、build-kb.mjs（生成器，knowledge/ 已随包发布）。
 *
 * 幂等：每次先清空产物目录再生成。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist', 'skill', 'deskrawl-damage-analyst');

// 要复制的算数相关工具（保持文件名，落在包内 tools/）
const TOOLS = [
  'calc.mjs',
  'baseline.mjs',
  'invariants.mjs',
  'test-brittle.mjs',
  'anchor-e2e.mjs',
  'reconcile.mjs',
  'ability-pct.mjs',
  'coverage.mjs',
  'cross_validate.py',
];

// 整目录原样复制（相对结构不变，工具用 import.meta.url 相对定位）
const DIRS = ['engine', 'truth', 'knowledge'];

// 单文件复制：[仓库根相对路径, 包内相对路径]
const FILES = [
  ['SKILL.md', 'SKILL.md'],
  // reconcile.mjs 的登记校验依赖这两份 01 手册；缺失会 noLedger 非零退出
  ['项目手册/01-游戏机制/01-游戏机制.md', '项目手册/01-游戏机制/01-游戏机制.md'],
  ['项目手册/01-游戏机制/01-游戏机制-AI执行版.md', '项目手册/01-游戏机制/01-游戏机制-AI执行版.md'],
  // reconcile 的 M01 落点审计指向该 C# 文件的 StatLine 符号，缺它判 badSite 非零退出
  ['desktop/DeskrawlLab.App/Views/RunesView.xaml.cs', 'desktop/DeskrawlLab.App/Views/RunesView.xaml.cs'],
];

const manifest = []; // 包内相对路径清单
let totalBytes = 0;

function put(srcAbs, relInPkg) {
  if (!fs.existsSync(srcAbs)) {
    console.error('源文件缺失:', path.relative(ROOT, srcAbs));
    process.exit(1);
  }
  const dst = path.join(OUT, relInPkg);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(srcAbs, dst);
  totalBytes += fs.statSync(dst).size;
  manifest.push(relInPkg);
}

function putTree(srcAbs, relInPkg) {
  if (!fs.existsSync(srcAbs)) {
    console.error('源目录缺失:', path.relative(ROOT, srcAbs));
    process.exit(1);
  }
  for (const ent of fs.readdirSync(srcAbs, { withFileTypes: true })) {
    const s = path.join(srcAbs, ent.name);
    const r = path.join(relInPkg, ent.name);
    if (ent.isDirectory()) putTree(s, r);
    else if (ent.isFile()) put(s, r);
  }
}

// 幂等：清空产物目录
if (fs.existsSync(OUT)) fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

for (const name of TOOLS) put(path.join(ROOT, 'tools', name), path.join('tools', name));
for (const dir of DIRS) putTree(path.join(ROOT, dir), dir);
for (const [from, to] of FILES) put(path.join(ROOT, from), to);

manifest.sort();
console.log('已生成 self-contained skill 产物:', path.relative(ROOT, OUT));
console.log('包含文件（' + manifest.length + ' 个）:');
for (const m of manifest) console.log('  ' + m);
console.log('总大小:', (totalBytes / 1024).toFixed(0) + ' KB');
console.log('\n安装：把整个目录放到下述任一 skills 目录后即可加载（源 SKILL.md 仍在仓库，此目录是产物）:');
console.log('  ~/.workbuddy/skills/deskrawl-damage-analyst/');
console.log('  ~/.codebuddy/skills/deskrawl-damage-analyst/');
console.log('\n自检（在包目录内，cwd=包根）: node tools/calc.mjs --check');
