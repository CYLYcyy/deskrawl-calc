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
import { execFileSync } from 'node:child_process';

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

/* ---------- 产物 SKILL.md：把「改动纪律」换成只依赖包内路径的命令清单 ---------- */
// 源 SKILL.md 是仓库内的认知协议（维护者视角，含 build-kb / build-standalone 等生成器命令）；
// 装到别人机器上的产物不能带这些命令——包内没有 web/，也没有生成器。所以这一段在产物里替换掉。
const pkgSkillPath = path.join(OUT, 'SKILL.md');
let pkgMd = fs.readFileSync(pkgSkillPath, 'utf8');
const CUT = '## 七、改动纪律';
if (!pkgMd.includes(CUT)) {
  console.error('源 SKILL.md 缺少「' + CUT + '」段：产物无法生成包内命令清单');
  process.exit(1);
}
const pkgTail = [
  '## 七、包内命令（本文件是生成产物）',
  '',
  '本 skill 是**生成产物**，不依赖 deskrawl-calc 仓库：下面每条命令都以本目录为 cwd。',
  '要重建产物请回仓库跑 `node tools/flow.mjs build`（生成器 `build-kb` / `build-standalone` 不在包内）。',
  '',
  '```bash',
  'node tools/calc.mjs --check                                   # 自洽校验（必须 PASS）',
  'node tools/invariants.mjs                                     # 不变量',
  'node tools/baseline.mjs --compare truth/baseline-before.json  # 回归比对',
  'node tools/anchor-e2e.mjs                                     # 实机锚点对拍',
  'node tools/reconcile.mjs                                      # 台账与探针一致',
  'node tools/ability-pct.mjs --check                            # 技能倍率表',
  'node tools/coverage.mjs --check                               # 覆盖率台账（传奇/天赋）',
  '```',
  ''
].join('\n');
pkgMd = pkgMd.slice(0, pkgMd.indexOf(CUT)) + pkgTail + '\n';
pkgMd = pkgMd.replace(/^(# .*)$/m, '$1' + '\n' + '\n' + '> 本文件是**生成产物**（源在 deskrawl-calc 仓库的 `SKILL.md`，由 `node tools/build-skill.mjs` 生成）。');
// 源里那段「源 / 产物分工」是写给仓库维护者的（说本文件不能独立运行），装到别人机器上会自相矛盾；
// 产物里换成对使用者有意义的一句。这是唯一允许「生成时改写散文」的地方，因为它是安装说明而不是口径。
if (!/^> \*\*源 \/ 产物分工\*\*/m.test(pkgMd)) {
  console.error('源 SKILL.md 缺「源 / 产物分工」说明段（生成器依赖它做替换，缺了会静默跳过）');
  process.exit(1);
}
pkgMd = pkgMd.replace(/^> \*\*源 \/ 产物分工\*\*.*$/m,
  '> **本包安装即用**：下面所有命令都在本目录内执行（cwd=包根），不依赖 deskrawl-calc 仓库。' +
  '要改口径请回仓库改源 `SKILL.md` 后重跑 `node tools/build-skill.mjs`，不要手改本副本。');
fs.writeFileSync(pkgSkillPath, pkgMd);

/* ---------- 断言：产物 SKILL.md 里出现的每个 tools/ 文件都必须在包里 ---------- */
const refs = [...pkgMd.matchAll(/node\s+tools\/([\w.-]+)/g)].map(m => m[1]);
// 生成器类工具故意不进包（包内没有 web/，重建请回仓库）；它们只允许出现在「怎么重建产物」的说明里。
const GENERATOR_ONLY = new Set(['build-kb.mjs', 'build-standalone.mjs', 'build-skill.mjs', 'flow.mjs']);
const missing = [...new Set(refs)].filter(n => !GENERATOR_ONLY.has(n) && !fs.existsSync(path.join(OUT, 'tools', n)));
if (missing.length) {
  console.error('产物 SKILL.md 引用了包内不存在的工具:', missing.join(', '));
  process.exit(1);
}

/* ---------- 真自检：在包目录内（cwd=包根）跑命令，证明「装上就能用」 ---------- */
const SELF_CHECKS = [['tools/calc.mjs', ['--check']], ['tools/invariants.mjs', []]];
for (const [script, args] of SELF_CHECKS) {
  try {
    execFileSync(process.execPath, [script, ...args], { cwd: OUT, stdio: 'pipe' });
    console.log('  自检 ok  node ' + script + ' ' + args.join(' '));
  } catch (e) {
    console.error('  自检 FAIL  node ' + script + ' ' + args.join(' ') + '（cwd=包根）');
    console.error(String(e.stderr || e.message).slice(-800));
    process.exit(1);
  }
}

manifest.sort();
console.log('已生成 self-contained skill 产物:', path.relative(ROOT, OUT));
console.log('包含文件（' + manifest.length + ' 个）:');
for (const m of manifest) console.log('  ' + m);
console.log('总大小:', (totalBytes / 1024).toFixed(0) + ' KB');
console.log('\n安装：把整个目录放到下述任一 skills 目录后即可加载（源 SKILL.md 仍在仓库，此目录是产物）:');
console.log('  ~/.workbuddy/skills/deskrawl-damage-analyst/');
console.log('  ~/.codebuddy/skills/deskrawl-damage-analyst/');
console.log('\n包内自检已实际执行（cwd=包根）：calc --check / invariants');
