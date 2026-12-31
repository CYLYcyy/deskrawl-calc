#!/usr/bin/env node
/**
 * flow.mjs —— 仓库唯一的工作流入口（零依赖）
 *
 * 为什么存在：全链原本是 12 条散落命令 + CI 里另写一遍，
 * 跑完会脏工作区（core.autocrlf=mixed 导致 14 个空 diff 的 "M"），
 * 于是"产物是否同步"这条工作流在本地无法判定。这里把每一跳变成一个命名阶段，
 * 顺序、依赖、失败即停都在代码里，人只需记一条命令。
 *
 * 用法：
 *   node tools/flow.mjs verify    门禁（改完代码必跑；会重建 VERIFICATION.md）
 *   node tools/flow.mjs build     生成 knowledge/ + dist/（engine/truth 变更后跑）
 *   node tools/flow.mjs ingest    从 Deskrawl-Reverse 的 SO dump 重抽 truth/（逆向仓更新后跑）
 *   node tools/flow.mjs ship      build + verify + 产物新鲜度判定（提交前跑）
 *   node tools/flow.mjs visual    设计图视觉回归（需 Chrome，默认不进 verify）
 *   node tools/flow.mjs all       ingest(可跳) + build + verify + fresh
 *
 * 选项：--json 机读输出；--only=a,b 只跑指定 step id；--verbose 失败时打全量输出。
 *
 * 阶段与层级对应（见 AGENTS.md）：
 *   ingest  = L0  truth/  ← Deskrawl-Reverse 证据
 *   build   = L1→L2  engine/ + truth/ → knowledge/ dist/
 *   verify  = 跨层断言（散文↔truth↔engine、实机锚点、不变量）
 *   fresh   = 生成物与已提交版本一致（本地也能判，不再依赖 git status 的假阳性）
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STEPS } from './flow-steps.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function findDump() {
  const cands = [
    process.env.REVERSE_DUMP,
    'C:/Code/Deskrawl-Reverse/data/so_dump',
    path.resolve(ROOT, '../Deskrawl-Reverse/data/so_dump'),
  ].filter(Boolean);
  for (const c of cands) {
    try { if (fs.statSync(c).isDirectory()) return c; } catch {}
  }
  return null;
}

// 游戏资源（解 prefab 用）：装 Steam 版就有；CI 没有，靠 needsGame 跳过。
function findGame() {
  const cands = [
    process.env.DESKRAWL_ASSETS,
    'C:/Program Files/Steam/steamapps/common/Deskrawl/Deskrawl_Data/sharedassets0.assets',
  ].filter(Boolean);
  for (const c of cands) {
    try { if (fs.statSync(c).isFile()) return c; } catch {}
  }
  return null;
}

// UnityPy 在 Deskrawl-Reverse 的 venv 里；没有就退回 PATH 上的 python。
function findPy() {
  const cands = [
    process.env.REVERSE_PY,
    'C:/Code/Deskrawl-Reverse/.venv/Scripts/python.exe',
  ].filter(Boolean);
  for (const c of cands) {
    try { if (fs.statSync(c).isFile()) return c; } catch {}
  }
  return 'python';
}

function run(step, opts) {
  const t0 = Date.now();
  const r = spawnSync(step.cmd[0], step.cmd.slice(1), {
    cwd: ROOT, encoding: 'utf8', timeout: 600000,
    env: { ...process.env, FORCE_COLOR: '0' },
  });
  const ms = Date.now() - t0;
  const out = ((r.stdout || '') + (r.stderr || '')).trim();
  const lines = out.split(/\r?\n/).map((s) => s.trimEnd()).filter((s) => s && !/^[\s{}\[\](),]+$/.test(s));
  const tail = lines.slice(-1)[0] || '';
  return { id: step.id, stage: step.stage, ok: r.status === 0, code: r.status, ms, tail, out,
           error: r.error ? String(r.error.message) : null };
}

// truth/ 是可写真源（L0），不在此列——只有 build 的产物才归 fresh 管。
const GEN_PATHS = ['dist', 'knowledge', 'VERIFICATION.md', 'COVERAGE.md', '项目手册/01-游戏机制/01-机制索引.md'];

function git(args, input) {
  return spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', input });
}

// 产物是否同步：按**内容哈希**比对 HEAD，不用 git status。
// 为什么不用 status：build 会在同一秒内重写 13 个文件，git 的 stat 缓存因此进入
// racy 状态，之后 status 一直报「M」而 diff 为空（工作区字节与 HEAD 完全相同），
// 「产物同步」这条工作流就此失去可信信号。哈希比对对 stat 免疫。
function freshCheck() {
  const tree = git(['ls-tree', '-r', 'HEAD', '--', ...GEN_PATHS]);
  const tracked = new Map();
  for (const line of (tree.stdout || '').split(/\r?\n/)) {
    const m = line.match(/^\d+ blob ([0-9a-f]+)\t(.+)$/);
    if (m) tracked.set(m[2], m[1]);
  }
  const paths = [...tracked.keys()];
  const changed = [];
  const equal = [];
  if (paths.length) {
    const h = git(['hash-object', '--stdin-paths'], paths.join('\n') + '\n');
    const oids = (h.stdout || '').split(/\r?\n/);
    paths.forEach((p, i) => {
      if (!oids[i]) { changed.push(p + '（工作区缺失）'); return; }
      if (oids[i] !== tracked.get(p)) changed.push(p);
      else equal.push(p);
    });
  }
  const un = git(['ls-files', '--others', '--exclude-standard', '--', ...GEN_PATHS]);
  const added = (un.stdout || '').split(/\r?\n/).filter(Boolean);

  // 假 M 提示：内容与 HEAD 一致，但 status 仍报改动（racy stat）
  const st = git(['status', '--porcelain', '--', ...GEN_PATHS]);
  const statusDirty = (st.stdout || '').split(/\r?\n/).filter(Boolean).length;
  const falseM = statusDirty > 0 && changed.length === 0 && added.length === 0;

  return { ok: changed.length === 0 && added.length === 0, changed, added, falseM };
}

function main() {
  const argv = process.argv.slice(2);
  const json = argv.includes('--json');
  const verbose = argv.includes('--verbose');
  const onlyArg = argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice(7).split(',').map((s) => s.trim()).filter(Boolean) : null;
  const stage = argv.find((a) => !a.startsWith('--')) || 'verify';

  const known = ['ingest', 'build', 'verify', 'visual', 'ship', 'all', 'fresh'];
  if (!known.includes(stage)) {
    console.error('用法: node tools/flow.mjs <' + known.join('|') + '> [--json] [--only=a,b] [--verbose]');
    process.exit(2);
  }

  const day = findDump();
  // group 成员（如 C 类 8 条）默认不单列——由同阶段的聚合 step 统一调度；
  // 但 --only= 显式点名时仍放行，保留单跑能力。
  const inPlan = (s) => !only && !!s.group ? false : true;
  let plan;
  // fresh 阶段不跑任何 step，只做产物新鲜度判定（CI 用它取代旧的 git status 检查）
  if (stage === 'fresh') plan = [];
  else if (stage === 'ship') plan = STEPS.filter((s) => (s.stage === 'build' || s.stage === 'verify') && inPlan(s));
  else if (stage === 'all') plan = STEPS.filter((s) => s.stage !== 'visual' && inPlan(s));
  else plan = STEPS.filter((s) => s.stage === stage && inPlan(s));
  if (only) plan = STEPS.filter((s) => only.includes(s.id));

  const results = [];
  const skips = [];
  const game = findGame();
  const py = findPy();
  if (!json) console.log('flow ' + stage + (day ? '' : '  (未找到 SO dump：ingest 将跳过)'));

  for (const step of plan) {
    if (step.stage === 'ingest' && !day) {
      skips.push({ id: step.id, reason: 'SO dump 不存在（设 REVERSE_DUMP 或克隆 Deskrawl-Reverse 到同级目录）' });
      if (!json) console.log('  - ' + step.id.padEnd(20) + ' 跳过：' + skips[skips.length - 1].reason);
      continue;
    }
    if (step.needsPy && step.cmd[0] === 'python') step.cmd[0] = py;
    if (step.needsDump && !step.cmd.includes('--dump')) step.cmd = [...step.cmd, '--dump', day];
    if (step.needsGame) {
      if (!game) {
        skips.push({ id: step.id, reason: '找不到 sharedassets0.assets（设 DESKRAWL_ASSETS）' });
        if (!json) console.log('  - ' + step.id.padEnd(20) + ' 跳过：' + skips[skips.length - 1].reason);
        continue;
      }
      step.cmd = [py, 'tools/ingest-map-enemies.py', '--dump', day, '--sharedassets', game];
    }
    const res = run(step);
    results.push(res);
    if (!json) {
      console.log((res.ok ? '  \u2714 ' : '  \u2718 ') + res.id.padEnd(20) +
        String(res.ms).padStart(6) + 'ms  ' + (res.ok ? res.tail : 'exit=' + res.code + '  ' + res.tail));
    }
    if (!res.ok) {
      if (!json) {
        const lines = (res.out || res.error || '').split(/\r?\n/).filter(Boolean);
        const show = verbose ? lines : lines.slice(-12);
        console.log('  ---- ' + res.id + ' 输出 ----');
        for (const l of show) console.log('  | ' + l);
        console.log('FAIL: ' + res.id + ' 退出码 ' + res.code + '（后续步骤已停止）');
      }
      emit({ json, stage, results, skips, failed: res.id, fresh: null });
      process.exit(1);
    }
  }

  // ship / all：产物新鲜度
  let fresh = null;
  if (stage === 'ship' || stage === 'all' || stage === 'fresh') {
    fresh = freshCheck();
    if (!json) {
      if (fresh.ok) {
        console.log('  \u2714 fresh             生成物与已提交版本一致');
        if (fresh.falseM) console.log('     （git status 仍报改动：build 在同一秒重写导致 stat 失真，内容与 HEAD 字节相同；提交前 git add --renormalize 即可清）');
      } else {
        console.log('  \u2718 fresh             生成物与已提交版本不一致：');
        for (const l of fresh.changed) console.log('     M ' + l);
        for (const l of fresh.added) console.log('     ? ' + l);
        console.log('     → 这些是 build 的产出，确认无误后一并提交；否则说明生成器读到了你未预期的输入');
      }
    }
  }

  const total = results.reduce((a, r) => a + r.ms, 0);
  const failed = results.filter((r) => !r.ok).length + (fresh && !fresh.ok ? 1 : 0);
  if (!json) {
    if (stage === 'fresh') {
      console.log(fresh && fresh.ok ? 'OK: 产物新鲜' : 'FAIL: 产物陈旧或与 HEAD 不一致');
    } else {
      console.log((failed ? 'FAIL: ' : 'OK: ') + results.length + '/' + (results.length + skips.length) +
        ' 通过 · ' + (total / 1000).toFixed(1) + 's');
    }
  }
  emit({ json, stage, results, skips, failed: failed ? 'fresh' : null, fresh });
  process.exit(failed ? 1 : 0);
}

function emit({ json, stage, results, skips, failed, fresh }) {
  if (!json) return;
  console.log(JSON.stringify({
    stage, ok: !failed, failed,
    steps: results.map((r) => ({ id: r.id, ok: r.ok, code: r.code, ms: r.ms, tail: r.tail })),
    skipped: skips,
    fresh: fresh ? { ok: fresh.ok, changed: fresh.changed, added: fresh.added, falseM: fresh.falseM } : null,
  }, null, 2));
}

main();
