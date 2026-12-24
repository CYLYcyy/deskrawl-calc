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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const STEPS = [
  // ---- L0：从外部证据仓重抽真源 ----
  { id: 'ingest:skill-cycles', stage: 'ingest', cmd: ['node', 'tools/build-skill-cycles.mjs'], writes: true,
    why: 'SO dump → truth/skill-cycles.json' },
  { id: 'ingest:ability-parts', stage: 'ingest', cmd: ['python', 'tools/ingest-ability-parts.py', '--out', 'truth/ability-parts.json'], writes: true,
    needsDump: true, needsPy: true,
    why: 'AbilityData 的每个 DamageEffect / EveryNthCastEffect / 粒子段 → truth/ability-parts.json（技能伤害结构）' },
  { id: 'ingest:maps', stage: 'ingest', cmd: ['node', 'tools/build-maps.mjs'] },
  { id: 'ingest:map-enemies', stage: 'ingest', cmd: ['python', 'tools/ingest-map-enemies.py'], writes: true,
    needsDump: true, needsGame: true,
    why: 'MapData 怪位 prefab + sharedassets0（UnityPy）→ truth/map-enemies.json（哪张图刷哪只怪）' },
  { id: 'ingest:progression', stage: 'ingest', cmd: ['node', 'tools/build-progression.mjs'], writes: true,
    why: 'SO dump → truth/progression.json' },
  { id: 'ingest:status-effects', stage: 'ingest', cmd: ['node', 'tools/build-status-effects.mjs'], writes: true,
    why: 'SO dump → truth/status-effects.json（护盾/免疫/控制递减）' },
  { id: 'ingest:reduction-sources', stage: 'ingest', cmd: ['node', 'tools/build-reduction-sources.mjs'], writes: true,
    why: 'SO dump → truth/reduction-sources.json（Stat 64/66 全部来源）' },
  { id: 'ingest:rune-sets', stage: 'ingest', cmd: ['python', 'tools/ingest-rune-sets.py', '--out', 'truth/rune-sets.json'], writes: true,
    needsDump: true, needsPy: true,
    why: 'RuneSetData + EquipmentEffects → truth/rune-sets.json（每档到底有几条效果）' },

  // ---- L1 → L2：生成物 ----
  { id: 'ingest:loot', stage: 'ingest', cmd: ['node', 'tools/build-loot.mjs'], writes: true,
    why: 'LootConfig.json → truth/loot.json（五档掉率 + 全局常数 + Beta 差异）',
    needsDump: true },

  { id: 'build:mechanics', stage: 'build', cmd: ['node', 'tools/build-mechanics.mjs'], writes: true,
    why: 'truth/mechanics.json → engine/data.js 生成块（机制标量唯一可编辑源，取代手抄副本）' },
  { id: 'build:talent-structure', stage: 'build', cmd: ['node', 'tools/build-talent-structure.mjs'], writes: true,
    why: 'truth/talent-structure.json + tools/talent-map.mjs → data.js 生成块（结构型天赋的唯一可编辑源）' },
  { id: 'build:talents', stage: 'build', cmd: ['node', 'tools/build-talents.mjs'], writes: true,
    why: 'truth/talents.json → data.js 生成块（162 节点天赋树唯一可编辑源，节点带 so=SO 身份）' },
  { id: 'build:kb', stage: 'build', cmd: ['node', 'tools/build-kb.mjs'], writes: true,
    why: 'engine/data.js → knowledge/（md + kb.json + kb-data.js）' },
  { id: 'build:standalone', stage: 'build', cmd: ['node', 'tools/build-standalone.mjs'], writes: true,
    why: 'web/ + engine/ → dist/deskrawl-lab.html 单文件' },
  { id: 'build:l0-index', stage: 'build', cmd: ['node', 'tools/build-l0-index.mjs'], writes: true,
    why: 'truth/ + unresolved → 项目手册/01-游戏机制/01-机制索引.md（L0 一页总览）' },
  { id: 'build:coverage', stage: 'build', cmd: ['node', 'tools/coverage.mjs', '--md', '--write'], writes: true,
    why: 'engine/data.js + truth/ → COVERAGE.md（覆盖度总账，生成物）' },
  { id: 'build:skill', stage: 'build', cmd: ['node', 'tools/build-skill.mjs'], writes: true,
    why: 'SKILL.md + tools + engine + truth + knowledge → dist/skill/' },

  // ---- 跨层断言 ----
  { id: 'verify:skill-package', stage: 'verify', cmd: ['node', 'tools/check-skill-package.mjs'],
    why: '产物 skill 自洽：SKILL.md 无仓库维护段、命令都在包内' },
  { id: 'verify:calc', stage: 'verify', cmd: ['node', 'tools/calc.mjs', '--check'],
    why: '计算引擎自检（公式自洽）' },
  { id: 'verify:invariants', stage: 'verify', cmd: ['node', 'tools/invariants.mjs'],
    why: '不变量（写了但没人读的字段、模型契约）' },
  { id: 'verify:brittle', stage: 'verify', cmd: ['node', 'tools/test-brittle.mjs'],
    why: '裁决过的乘区结构' },
  { id: 'verify:stat-registry', stage: 'verify', cmd: ['node', 'tools/check-stat-registry.mjs'],
    why: 'StatType 67 项齐备（0–66）+ 01 §2.1 只给链路摘要（属性全表的机器定义在 truth/）' },
  { id: 'verify:docs', stage: 'verify', group: 'docs', cmd: ['node', 'tools/check-docs.mjs'],
    why: '01 散文 ↔ truth/mechanics.json 一致（data.js 标量已由 build-mechanics 投影，本步只守手册层）' },
  { id: 'verify:mechanics', stage: 'verify', cmd: ['node', 'tools/build-mechanics.mjs', '--check'],
    why: 'data.js 机制投影块 == truth/mechanics.json（含 caps 5 项，消灭双写与漏挂盲区）' },
  { id: 'verify:talent-structure', stage: 'verify', cmd: ['node', 'tools/check-talent-structure.mjs'],
    why: '每条结构型天赋都有去向（已接/等价实现/未接写清缺口），data.js 结构块与 truth 一致' },
  { id: 'verify:talents', stage: 'verify', cmd: ['node', 'tools/check-talents.mjs'],
    why: 'truth/talents.json 自洽 + data.js 天赋树投影一致 + SO dump 可用时对拍 TalentData（so/level/max）' },
  { id: 'verify:handbook', stage: 'verify', group: 'docs', cmd: ['node', 'tools/check-handbook.mjs'],
    why: '手册口径防复发 + 文档身份断言' },
  { id: 'verify:ability-pct', stage: 'verify', cmd: ['node', 'tools/ability-pct.mjs', '--check'],
    why: 'data.js 技能倍率 ↔ truth/ability-pct.json' },
  { id: 'verify:ability-parts', stage: 'verify', cmd: ['node', 'tools/check-ability-parts.mjs', '--check'],
    why: 'data.js 的 parts/cycle/splash ↔ truth/ability-parts.json（多段/多元素/施放次序/溅射）' },
  { id: 'verify:runes', stage: 'verify', cmd: ['node', 'tools/check-runes.mjs'],
    why: '符文多效果：每枚符文的声明效果都进 runeDelta，属性键都有中文标签，套装档位对着 truth/rune-sets.json 数' },
  { id: 'verify:coverage', stage: 'verify', group: 'docs', cmd: ['node', 'tools/coverage.mjs', '--check'],
    why: '传奇/天赋参与度台账（G01）：死数据、未接线、未复核的疑似伤害项一律失败' },
  { id: 'verify:ai-doc', stage: 'verify', group: 'docs', cmd: ['node', 'tools/check-ai-doc.mjs'],
    why: '01-AI 执行版不漂移（数值必有出处 + C 编号自洽）' },
  { id: 'verify:l0-index', stage: 'verify', group: 'docs', cmd: ['node', 'tools/build-l0-index.mjs', '--check'],
    why: 'L0 索引与 truth/ 一致（生成物不得手改）' },
  { id: 'verify:unresolved', stage: 'verify', group: 'docs', cmd: ['node', 'tools/check-unresolved.mjs'],
    why: '未决台账：truth/unresolved.json 自洽 + 01 §14.5 不复制条目' },
  { id: 'verify:skill-cycles', stage: 'verify', cmd: ['node', 'tools/check-skill-cycles.mjs'],
    why: '01 §3.5.2 周期表 ↔ SO 直出真源' },
  { id: 'verify:claims-l1', stage: 'verify', group: 'docs', cmd: ['node', 'tools/check-claims-l1.mjs'],
    why: 'L1 对齐台账：每条 claim 写明引擎怎么对待它（计算/台账/架构/恒为1），路径不得漂移' },
  { id: 'verify:parity', stage: 'verify', cmd: ['node', 'tools/check-parity.mjs'],
    why: '三端拷贝与源一致：dist 内联脚本 / 内联 Worker / skill 包 engine+truth+knowledge / 桌面随包清单' },
  { id: 'verify:desktop-assets', stage: 'verify', cmd: ['node', 'tools/check-desktop-assets.mjs'],
    why: '桌面端素材与资源接线：海报随包且被 MainWindow 用上、所有 xaml 的 StaticResource key 可解析' },
  { id: 'verify:structure', stage: 'verify', cmd: ['node', 'tools/check-repo-structure.mjs'],
    why: '结构自洽：每个脚本都有入口、truth 无孤儿、无构建残留入库、CI 调 flow' },
  { id: 'verify:reduction-sources', stage: 'verify', cmd: ['node', 'tools/check-reduction-sources.mjs'],
    why: 'truth/reduction-sources.json 自洽（64 九处 / 66 一处，SorcererTalent6 perLevel=0）+ 01 §3.6.2 只给口径' },
  { id: 'verify:status-effects', stage: 'verify', cmd: ['node', 'tools/check-status-effects.mjs'],
    why: 'truth/status-effects.json 自洽 + 01 §3.6.3–3.6.5 只给口径（护盾/免疫/控制的机器定义在 truth/）' },
  { id: 'verify:loot', stage: 'verify', cmd: ['node', 'tools/check-loot.mjs'],
    why: 'truth/loot.json 自洽（实例不带 Beta、向量和=100、关键常数）+ 01 §12.5.3 只给口径' },
  { id: 'verify:maps', stage: 'verify', cmd: ['node', 'tools/check-maps.mjs'],
    why: 'truth/maps.json 自洽 + 01 §12.5.1 只给口径（81 张图的机器定义在 truth/）' },
  { id: 'verify:enemy-bosses', stage: 'verify', cmd: ['node', 'tools/check-enemy-bosses.mjs'],
    why: 'truth/enemies(76)+bosses(61) 逐字段对齐 SO Enemy.json（补结构审计§41 门禁缺口；SO 不可用时跳过）' },
  { id: 'verify:progression', stage: 'verify', cmd: ['node', 'tools/check-progression.mjs'],
    why: '01 §12.5.2 / §8.5.1 ↔ SO 直出真源' },
  { id: 'verify:anchor', stage: 'verify', cmd: ['node', 'tools/anchor-e2e.mjs'],
    why: '实机锚点：模型能否还原真游戏飘字' },
  { id: 'verify:trigger-chains', stage: 'verify', cmd: ['node', 'tools/check-trigger-chains.mjs'],
    why: '三件联动装备（战饮腰带/炼血者之履/收割者护肩）引擎↔桥↔桌面端全链路一致' },
  { id: 'verify:flame-aura', stage: 'verify', cmd: ['node', 'tools/check-flame-aura.mjs'],
    why: '烈焰光环每级数据（truth/flame-aura.json）按 LeveledFloat 自洽 + 对拍 SO dump' },
  { id: 'verify:reconcile', stage: 'verify', group: 'docs', cmd: ['node', 'tools/reconcile.mjs', '--write'], writes: true,
    why: '探针/落点/未决登记 → VERIFICATION.md' },

  // C 类 8 条的聚合入口：默认 verify 只跑这一条，内部串行跑上面 8 条、语义不变。
  // 单跑某条用 --only=verify:docs 等（step 定义保留，只是打了 group 标记）。
  { id: 'verify:docs-all', stage: 'verify', cmd: ['node', 'tools/check-docs-all.mjs'], writes: true,
    why: '文档/台账层 8 条门禁聚合（docs/handbook/ai-doc/l0-index/unresolved/claims-l1/coverage/reconcile）' },

  // ---- 视觉回归（重，默认不进 verify）----
  { id: 'visual:gate', stage: 'visual', cmd: ['node', 'tools/visual/gate.mjs'],
    why: '设计图 ↔ 网页截图逐块对比（需 Chrome）' },
];

const STAGE_ORDER = ['ingest', 'build', 'verify', 'visual'];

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

const GEN_PATHS = ['dist', 'knowledge', 'truth', 'VERIFICATION.md', 'COVERAGE.md', '项目手册/01-游戏机制/01-机制索引.md'];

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
