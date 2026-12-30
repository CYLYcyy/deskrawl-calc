#!/usr/bin/env node
// 真实归档对拍：用 native-operands.jsonl 的算子返回值驱动 kernel 的 wl 重实现，
// 校验首发算术链的每个操作数，并把最终 Math.Round 结果与 events.jsonl 的
// damage.amount 逐条精确比对。
//
// 设计原则：记录值只作为「跨函数操作数」喂给 runtime 回调；控制流、算术顺序、
// float/double 落点与取整全部由 kernel/src/damage/wl.js 决定。
// 唯一无法从记录直接观测的量是 Unity Random.Range(0.9f,1.1f) 的本轮抽样值，
// 因此由 amount 反推隐含随机系数，并独立校验它落在 [0.9f,1.1f] 内。
//
// 用法：
//   node tools/replay-wl.mjs                     # 默认扫描 readout 根目录下所有含算子记录的归档
//   node tools/replay-wl.mjs --archive <名称|目录>  # 指定单个归档（可重复）
//   node tools/replay-wl.mjs --limit 50 --verbose
//   node tools/replay-wl.mjs --json
import fs from 'node:fs';
import path from 'node:path';

import { f32 } from '../kernel/src/math.js';
import { wl } from '../kernel/src/damage/wl.js';

const DEFAULT_READOUT_ROOT =
  'C:/Program Files/Steam/steamapps/common/Deskrawl/BepInEx/config/DeskrawlProbe';
const FORMAT = 'deskrawl-probe/native-operands/0.1';

function usage() {
  return [
    '用法: node tools/replay-wl.mjs [选项]',
    '',
    '选项:',
    '  --root <目录>        readout 根目录（默认: 游戏 BepInEx/config/DeskrawlProbe）',
    '  --archive <名称|目录> 指定归档；可重复。缺省时扫描根目录下所有含 native-operands.jsonl 的归档',
    '  --limit <N>         每个归档最多回放 N 条 wl（默认全部）',
    '  --verbose           打印前若干条样例明细',
    '  --json              输出 JSON 报告',
    '  -h, --help          显示本帮助',
  ].join('\n');
}

function parseArgs(argv) {
  const opts = { root: DEFAULT_READOUT_ROOT, archives: [], limit: Infinity, verbose: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') opts.root = argv[++i];
    else if (a === '--archive') opts.archives.push(argv[++i]);
    else if (a === '--limit') opts.limit = Number(argv[++i]);
    else if (a === '--verbose') opts.verbose = true;
    else if (a === '--json') opts.json = true;
    else if (a === '-h' || a === '--help') { console.log(usage()); process.exit(0); }
    else if (!a.startsWith('-')) opts.archives.push(a);
    else { console.error(`未知选项: ${a}\n\n${usage()}`); process.exit(2); }
  }
  if (!Number.isFinite(opts.limit) && opts.limit !== Infinity) opts.limit = Infinity;
  return opts;
}

function readJsonl(file) {
  const text = fs.readFileSync(file, 'utf8');
  return text.split(/\r?\n/).filter((l) => l.trim() !== '').map((l, i) => {
    try { return JSON.parse(l); } catch (e) { throw new Error(`${file}:${i + 1} JSON 解析失败: ${e.message}`); }
  });
}

function resolveArchives(opts) {
  const out = [];
  if (opts.archives.length > 0) {
    for (const a of opts.archives) {
      const direct = path.resolve(a);
      const underRoot = path.join(opts.root, a);
      const dir = fs.existsSync(direct) && fs.statSync(direct).isDirectory() ? direct : underRoot;
      if (!fs.existsSync(dir)) { console.error(`归档不存在: ${a}`); process.exit(2); }
      out.push(dir);
    }
    return out;
  }
  if (!fs.existsSync(opts.root)) {
    console.error(`readout 根目录不存在: ${opts.root}\n请用 --root 指定，或直接传归档目录。`);
    process.exit(2);
  }
  const dirs = fs.readdirSync(opts.root, { withFileTypes: true }).filter((d) => d.isDirectory())
    .map((d) => path.join(opts.root, d.name))
    .filter((d) => fs.existsSync(path.join(d, 'native-operands.jsonl')) && fs.existsSync(path.join(d, 'events.jsonl')))
    .sort();
  if (dirs.length === 0) { console.error(`根目录下没有含 native-operands.jsonl 的归档: ${opts.root}`); process.exit(2); }
  return dirs;
}

/** 读取归档的最小环境：事件、算子记录、角色映射、build 等级。 */
function loadArchive(dir) {
  const ops = readJsonl(path.join(dir, 'native-operands.jsonl'));
  const eventsAll = readJsonl(path.join(dir, 'events.jsonl'));
  const events = eventsAll.filter((e) => e.kind === 'damage' && !e.is_dot).sort((a, b) => a.seq - b.seq);
  const manifestPath = path.join(dir, 'manifest.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : null;
  const level = manifest?.build?.level ?? null;

  // 角色映射：从第一个快照的 readings 里取 actor_id → role。
  const roles = {};
  const snapPath = path.join(dir, 'snapshots.jsonl');
  if (fs.existsSync(snapPath)) {
    const first = readJsonl(snapPath)[0];
    for (const r of first?.readings ?? []) roles[r.actor_id] = r.role;
  }

  // 按 wl_seq 分组（只保留 wl 调用期间的记录；wl_seq=0 是 wl 之外的记录）。
  const groups = new Map();
  const outside = [];
  for (const o of ops) {
    if (!o.wl_seq) { if (o.kind) outside.push(o); continue; }
    if (!groups.has(o.wl_seq)) groups.set(o.wl_seq, []);
    groups.get(o.wl_seq).push(o);
  }
  for (const g of groups.values()) g.sort((a, b) => a.seq - b.seq);
  const seqs = [...groups.keys()].sort((a, b) => a - b);
  return { dir, name: path.basename(dir), ops, events, manifest, level, roles, groups, seqs, outside };
}

class CheckFailure extends Error {}

function assert(cond, message) {
  if (!cond) throw new CheckFailure(message);
}

const F32_09 = f32(0.9);
const F32_11 = f32(1.1);

/**
 * 回放一个 wl 组。
 * @returns {{ok:boolean, failures:string[], hit:object|null, r:number|null, stats:object}}
 */
function replayOne(env, group, event) {
  const failures = [];
  const stats = {
    base: true, vmType: true, vnInput: true, vnFlags: true, bpv: true, bpy: true,
    gcrCall: true, gcrValue: true, rInRange: true, amount: true, crit: true,
    damageType: true, leftoverBov: 0, leftoverBpy: 0, bpyCalls: 0, bovCalls: 0, gcrCalls: 0,
  };
  const wlEnter = group[0];
  if (!wlEnter || wlEnter.kind !== 'wl_enter') {
    return { ok: false, failures: [`组首不是 wl_enter（实际 ${wlEnter?.kind}）`], hit: null, r: null, stats };
  }

  const recs = (kind) => group.filter((o) => o.kind === kind);
  const bovs = recs('bov_return');
  const vms = recs('vm_return');
  const vns = recs('vn_return');
  const pbpvs = recs('player_bpv_return');
  const cbpvs = recs('character_bpv_return');
  const bpys = recs('bpy_return');
  const gcrs = recs('gcr_return');

  // 主持人（caster）按事件侧角色图判定是否为 Player；Player.bpv 记录存在也应一致。
  const attackerIsPlayer = env.roles[event.attacker_id] === 'active_player';
  const targetIsPlayer = env.roles[event.target_id] === 'active_player';
  assert(pbpvs.length > 0, '缺少 player_bpv_return 记录');
  assert(attackerIsPlayer === true, `归档事件 attacker=${event.attacker_id} 角色为 ${env.roles[event.attacker_id]}，不是 active_player`);

  // ---- 由 wl_enter 还原 effect / ctx / caster / targets ----
  const wlRec = wlEnter;
  const caster = wlRec.caster_ptr && wlRec.caster_ptr !== '0'
    ? { id: wlRec.caster_ptr, isPlayer: attackerIsPlayer }
    : null;
  const ability = wlRec.ability_ptr && wlRec.ability_ptr !== '0' ? { id: wlRec.ability_ptr } : null;
  const target = { id: wlRec.primary_target_ptr, isPlayer: targetIsPlayer };
  const mst = f32(wlRec.mst);
  const msq = f32(wlRec.msq);
  const msv = f32(wlRec.msv);
  const msr = wlRec.msr;
  const eff = {
    baseDamage: wlRec.base_damage,
    // 记录里只有 wl 传给 bov 的「base = mst + AttackScaling.bah(level)」结果（bov.scaling，float）。
    // 这里据此回推 bah(level)，再由内核自己算 base；bov 回调处校验两者一致。
    attackScaling: { bah: () => f32(f32(bovs[0].scaling) - mst) },
    canCrit: !!wlRec.can_crit,
    isDirect: !!wlRec.is_direct,
    damageType: wlRec.damage_type,
    sourceHitFraction: f32(wlRec.source_hit_fraction),
    suppressTargetHitVFX: !!wlRec.suppress_vfx,
    moveStutter: f32(wlRec.move_stutter ?? 0),
  };
  const ctx = {
    mst,
    msq,
    msr,
    msv,
    targets: [target],
    ability,
    parent: { msv }, // 归档未记录 parent(+0x18)+0xA8；用 wl_enter 的 msv 代理（见 README 已知边界）
  };

  // 记录游标：wl 按调用顺序消耗同 kind 的记录；剩余记录说明该 kind 有 wl 之外的调用者。
  const used = { bov: 0, bpy: 0, gcr: 0, vh: 0, vf: 0, bpv: 0 };
  const take = (arr, name) => {
    used[name]++;
    assert(used[name] <= arr.length, `${name} 调用次数超过记录数（第 ${used[name]} 次，记录 ${arr.length} 条）`);
    return arr[used[name] - 1];
  };

  const firstBov = bovs[0];
  assert(firstBov != null, '缺少 bov_return 记录');
  const firstVm = vms[0];
  assert(firstVm != null, '缺少 vm_return 记录');
  const firstVn = vns[0];
  assert(firstVn != null, '缺少 vn_return 记录');
  const firstPbpv = pbpvs[0];
  const firstBpy = bpys[0];
  assert(firstBpy != null, '缺少 bpy_return 记录');
  const firstGcr = gcrs[0] ?? null;

  // 隐含随机系数：r = amount / (vn.result * player_bpv * bpy * gcr * msq * (parent.msv*vf))
  // 仅用作校验与喂给 randomRange；它不是记录值，落点见模块头注释。
  const fwk = f32(msv * 1);
  const P = firstVn.result * firstPbpv.result * firstBpy.result * (firstGcr ? firstGcr.result : 1) * msq * fwk;
  const r = event.amount / P;

  let bqaHit = null;
  let bqaResult = event.returned !== false;

  const rt = {
    isCharacterValid: (c) => c != null,
    isTargetValid: (t) => t != null,
    vh: () => { used.vh++; return env.level ?? 1; },
    bov: (c, baseDamage, base) => {
      const rec = take(bovs, 'bov');
      stats.bovCalls++;
      if (base !== f32(rec.scaling)) {
        stats.base = false;
        failures.push(`bov base 不一致: kernel=${base}, 记录=${f32(rec.scaling)}`);
      }
      if (baseDamage !== rec.base_damage) failures.push(`bov baseDamage 不一致: kernel=${baseDamage}, 记录=${rec.base_damage}`);
      return rec.result;
    },
    vm: (c, damageType) => {
      stats.vmType = stats.vmType && damageType === firstVm.damage_type && damageType === wlRec.damage_type;
      if (damageType !== firstVm.damage_type) failures.push(`vm damageType 不一致: kernel=${damageType}, 记录=${firstVm.damage_type}`);
      return firstVm.result;
    },
    vn: (c, baseLong, t, canCrit, isDirect) => {
      if (baseLong !== firstVn.input) {
        stats.vnInput = false;
        failures.push(`vn.input 不一致: kernel trunc(bov*vm)=${baseLong}, 记录=${firstVn.input}`);
      }
      if (!!canCrit !== !!firstVn.can_crit || !!isDirect !== !!firstVn.is_direct) {
        stats.vnFlags = false;
        failures.push(`vn 标志不一致: kernel canCrit=${!!canCrit} isDirect=${!!isDirect}, 记录 canCrit=${!!firstVn.can_crit} isDirect=${!!firstVn.is_direct}`);
      }
      return { value: firstVn.result, crit: !!firstVn.crit };
    },
    randomRange: (lo, hi) => {
      assert(lo === F32_09 && hi === F32_11, `randomRange 边界不是 0.9f/1.1f: ${lo}, ${hi}`);
      if (!(r >= lo && r <= hi)) {
        stats.rInRange = false;
        failures.push(`隐含随机系数越界: r=${r} 不在 [${lo}, ${hi}]`);
      }
      return r;
    },
    isAbilityValid: (a) => a != null,
    bpv: (c, t, ab, damageType) => {
      const rec = take(pbpvs, 'bpv');
      const ok = c.id === rec.caster_ptr && t.id === rec.target_ptr && ab?.id === rec.ability_ptr &&
        damageType === rec.damage_type && ab?.id === firstPbpv.ability_ptr;
      stats.bpv = stats.bpv && ok;
      if (!ok) failures.push(`bpv 参数不一致: kernel caster=${c.id} target=${t.id} ability=${ab?.id} type=${damageType}, 记录 caster=${rec.caster_ptr} target=${rec.target_ptr} ability=${rec.ability_ptr} type=${rec.damage_type}`);
      return rec.result;
    },
    bpy: (c, ab) => {
      const rec = take(bpys, 'bpy');
      stats.bpyCalls++;
      const ok = ab?.id === rec.ability_ptr;
      stats.bpy = stats.bpy && ok;
      if (!ok) failures.push(`bpy 参数不一致: kernel ability=${ab?.id}, 记录=${rec.ability_ptr}`);
      return rec.result;
    },
    gcr: (c, cx, t) => {
      const rec = gcrs[used.gcr];
      stats.gcrCalls++;
      assert(rec != null, `gcr 被调用但记录中该 wl 没有 gcr_return（第 ${used.gcr + 1} 次）`);
      used.gcr++;
      const ok = c.id === rec.caster_ptr && t.id === rec.target_ptr;
      stats.gcrValue = stats.gcrValue && ok;
      if (!ok) failures.push(`gcr 参数不一致: kernel caster=${c.id} target=${t.id}, 记录 caster=${rec.caster_ptr} target=${rec.target_ptr}`);
      return rec.result;
    },
    vf: () => { used.vf++; return 1; },
    bqa: (t, hit) => {
      bqaHit = { target: t.id, damage: hit.damage, crit: hit.crit, isDirect: hit.isDirect, damageType: hit.damageType, level: hit.level };
      return bqaResult;
    },
    msjAddIfNotPresent: () => {},
    // 以下为荆棘第二发路径（目标为 Player 时）的回调；本批归档的目标均为敌人，不应触发。
    vj: () => { throw new CheckFailure('触发了荆棘路径 vj()，但当前对拍环境未提供第二发记录'); },
    fxd: () => { throw new CheckFailure('触发了荆棘路径 fxd()，但当前对拍环境未提供第二发记录'); },
    bpu: () => { throw new CheckFailure('触发了荆棘路径 bpu()，但当前对拍环境未提供第二发记录'); },
    bafStat: () => { throw new CheckFailure('触发了荆棘路径 bafStat()，但当前对拍环境未提供第二发记录'); },
    bpr: () => { throw new CheckFailure('触发了荆棘路径 bpr()，但当前对拍环境未提供第二发记录'); },
    randomValue: () => { throw new CheckFailure('触发了荆棘路径 randomValue()，但当前对拍环境未提供第二发记录'); },
    playerThornsCritEnabled: () => { throw new CheckFailure('触发了荆棘路径 playerThornsCritEnabled()，但当前对拍环境未提供第二发记录'); },
    hitLevel: (c) => env.level ?? 1,
  };

  let out = null;
  try {
    out = wl({ effect: eff, ctx, caster }, rt);
  } catch (e) {
    failures.push(e instanceof CheckFailure ? e.message : `回放异常: ${e.stack || e.message}`);
    return { ok: false, failures, hit: bqaHit, r, stats };
  }

  // ---- 结果比对 ----
  assert(out.hits.length === 1, `命中记录数=${out.hits.length}，期望 1`);
  const hit = out.hits[0];
  if (hit.damage !== event.amount) {
    stats.amount = false;
    failures.push(`amount 不一致: kernel=${hit.damage}, 事件=${event.amount}`);
  }
  if (!!hit.crit !== !!event.crit) {
    stats.crit = false;
    failures.push(`crit 不一致: kernel=${!!hit.crit}, 事件=${!!event.crit}`);
  }
  if (hit.damageType !== event.raw_damage_type) {
    stats.damageType = false;
    failures.push(`damageType 不一致: kernel=${hit.damageType}, 事件 raw=${event.raw_damage_type}`);
  }
  if (bqaHit == null || bqaHit.damage !== hit.damage) failures.push('bqa 未被调用或收到不同 damage');

  // gcr 调用与记录应一一对应（IsDirect && caster is Player）
  if (used.gcr !== gcrs.length) {
    stats.gcrCall = false;
    failures.push(`gcr 调用次数=${used.gcr}, 记录=${gcrs.length}`);
  }
  if (used.bpv !== pbpvs.length) failures.push(`player_bpv 调用次数=${used.bpv}, 记录=${pbpvs.length}`);
  // 剩余未消耗记录
  stats.leftoverBov = bovs.length - used.bov;
  stats.leftoverBpy = bpys.length - used.bpy;
  if (stats.leftoverBov < 0) failures.push('bov 记录数少于调用数');
  if (stats.leftoverBpy < 0) failures.push('bpy 记录数少于调用数');

  return { ok: failures.length === 0, failures, hit, r, stats };
}

function summarize(env, results, limit) {
  const total = results.length;
  const passed = results.filter((x) => x.ok).length;
  const failed = total - passed;
  const agg = {
    base: 0, vmType: 0, vnInput: 0, vnFlags: 0, bpv: 0, bpy: 0, gcrCall: 0, gcrValue: 0,
    rInRange: 0, amount: 0, crit: 0, damageType: 0,
    bpyCalls: 0, bovCalls: 0, gcrCalls: 0, leftoverBov: 0, leftoverBpy: 0,
  };
  const rs = [];
  for (const x of results) {
    rs.push(x.r);
    for (const k of Object.keys(agg)) agg[k] += x.stats[k] ?? 0;
  }
  const okKeys = ['base', 'vmType', 'vnInput', 'vnFlags', 'bpv', 'bpy', 'gcrCall', 'gcrValue', 'rInRange', 'amount', 'crit', 'damageType'];
  const okCounts = Object.fromEntries(okKeys.map((k) => [k, agg[k]]));
  const fin = rs.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const q = (p) => (fin.length ? fin[Math.min(fin.length - 1, Math.floor(p * (fin.length - 1)))] : null);
  const summary = {
    archive: env.name,
    wlCount: env.seqs.length,
    eventCount: env.events.length,
    replayed: total,
    passed,
    failed,
    okCounts,
    random: { n: fin.length, min: fin[0] ?? null, q1: q(0.25), median: q(0.5), q3: q(0.75), max: fin[fin.length - 1] ?? null },
    calls: { bov: agg.bovCalls, bpy: agg.bpyCalls, gcr: agg.gcrCalls },
    leftover: { bov: agg.leftoverBov, bpy: agg.leftoverBpy },
    outsideWl: countKinds(env.outside),
    failures: results.flatMap((x, i) => x.failures.map((m) => ({ index: i, wlSeq: env.seqs[i], message: m }))).slice(0, 20),
  };
  return { summary, results };
}

function countKinds(arr) {
  const m = {};
  for (const o of arr) m[o.kind] = (m[o.kind] ?? 0) + 1;
  return m;
}

function printReport(env, summary, results, verbose) {
  const L = [];
  L.push(`== ${summary.archive}`);
  L.push(`   wl 组 ${summary.wlCount}，非 DOT 伤害事件 ${summary.eventCount}，回放 ${summary.replayed} 条：通过 ${summary.passed}，失败 ${summary.failed}`);
  const o = summary.okCounts;
  L.push(`   分量一致（通过/回放）: base ${o.base}/${summary.replayed}，vm.type ${o.vmType}，vn.input ${o.vnInput}，vn.flags ${o.vnFlags}，player_bpv ${o.bpv}，bpy ${o.bpy}，gcr 调用/记录 ${o.gcrCall}，gcr 参数 ${o.gcrValue}`);
  const r = summary.random;
  if (r.n) {
    L.push(`   隐含随机系数 r: min ${r.min.toFixed(6)}，q1 ${r.q1.toFixed(6)}，中位 ${r.median.toFixed(6)}，q3 ${r.q3.toFixed(6)}，max ${r.max.toFixed(6)}；r∈[0.9f,1.1f] 内 ${o.rInRange}/${r.n}`);
  }
  L.push(`   终值比对: Math.Round 命中 amount ${o.amount}/${summary.replayed}，crit ${o.crit}，damageType ${o.damageType}`);
  L.push(`   记录消耗: 首次 bov ${summary.calls.bov} 次（共 ${summary.calls.bov + summary.leftover.bov} 条，剩 ${summary.leftover.bov}），bpy 调用 ${summary.calls.bpy} 次（剩 ${summary.leftover.bpy} 条），gcr ${summary.calls.gcr} 次`);
  const osk = Object.entries(summary.outsideWl).map(([k, v]) => `${k} ${v}`).join('，');
  if (osk) L.push(`   wl_seq=0（wl 之外，如 DOT 等）: ${osk}`);
  if (summary.failures.length) {
    L.push('   失败样例:');
    for (const f of summary.failures.slice(0, 5)) L.push(`     wl_seq=${f.wlSeq}: ${f.message}`);
  }
  if (verbose) {
    L.push('   样例（前 3 条）:');
    for (let i = 0; i < Math.min(3, results.length); i++) {
      const x = results[i];
      L.push(`     wl_seq=${env.seqs[i]} → ${x.ok ? 'PASS' : 'FAIL'}  r=${x.r?.toFixed(6)}  hit=${JSON.stringify(x.hit)}  ${x.failures.join('; ')}`);
    }
  }
  console.log(L.join('\n'));
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const dirs = resolveArchives(opts);
  const reports = [];
  let anyFail = false;
  for (const dir of dirs) {
    const env = loadArchive(dir);
    if (env.seqs.length !== env.events.length) {
      console.error(`[警告] ${env.name}: wl 组 ${env.seqs.length} 与非 DOT 事件 ${env.events.length} 不相等，将按较短一方截断配对`);
    }
    const n = Math.min(env.seqs.length, env.events.length, opts.limit);
    const results = [];
    for (let i = 0; i < n; i++) {
      results.push(replayOne(env, env.groups.get(env.seqs[i]), env.events[i]));
    }
    const { summary } = summarize(env, results, opts.limit);
    if (summary.failed > 0) anyFail = true;
    reports.push({ summary, results });
    if (!opts.json) {
      printReport(env, summary, results, opts.verbose);
      console.log('');
    }
  }
  if (opts.json) {
    console.log(JSON.stringify(reports.map((r) => r.summary), null, 2));
  }
  process.exit(anyFail ? 1 : 0);
}

main();
