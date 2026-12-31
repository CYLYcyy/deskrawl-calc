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
// 配对规则（新构建归档起，一个 wl 调用可命中多个目标）：
//   · native 记录按 wl_seq 分组，一个组 = 一次 wl 调用；
//   · 组内每个 vn_return 轮次对应一个目标、一条非 DOT damage 事件；
//   · 组间、轮次按出现顺序与事件顺序一一对齐，每轮独立校验目标指针、
//     算子入参、隐含随机系数与最终 amount/crit/damageType。
//   旧归档（一 wl 一事件）同样满足该规则（组内 1 轮）。
//
// 用法：
//   node tools/replay-wl.mjs                     # 默认扫描 readout 根目录下所有含算子记录的归档
//   node tools/replay-wl.mjs --archive <名称|目录>  # 指定单个归档（可重复）
//   node tools/replay-wl.mjs --limit 50 --verbose
//   node tools/replay-wl.mjs --json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
    '  --limit <N>         每个归档最多回放 N 个 wl 组（默认全部）',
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
  // 组按首条记录的 seq 排序（不假设 wl_seq 严格递增）。
  const seqs = [...groups.keys()].sort((a, b) => groups.get(a)[0].seq - groups.get(b)[0].seq);
  const rounds = seqs.reduce((n, s) => n + groups.get(s).filter((o) => o.kind === 'vn_return').length, 0);
  return { dir, name: path.basename(dir), ops, events, manifest, level, roles, groups, seqs, rounds, outside };
}

class CheckFailure extends Error {}

function assert(cond, message) {
  if (!cond) throw new CheckFailure(message);
}

const F32_09 = f32(0.9);
const F32_11 = f32(1.1);

/**
 * 回放一个 wl 组：一次 wl 调用可循环多个目标，组内每个 vn_return 轮次 = 一次命中 = 一条事件。
 * @returns {{ok:boolean, failures:string[], hits:object[], rs:number[], stats:object}}
 */
function replayOne(env, group, events, hooks = {}) {
  const failures = [];
  const stats = {
    rounds: 0,
    baseOk: 0, baseTotal: 0,
    vmTypeOk: 0, vmTypeTotal: 0,
    vnInputOk: 0, vnInputTotal: 0,
    vnFlagsOk: 0, vnFlagsTotal: 0,
    bpvOk: 0, bpvTotal: 0,
    bpyOk: 0, bpyTotal: 0,
    gcrCallOk: 0, gcrCallTotal: 0,
    gcrValueOk: 0, gcrValueTotal: 0,
    rInRange: 0, rTotal: 0,
    amountOk: 0, amountTotal: 0,
    critOk: 0, critTotal: 0,
    dtOk: 0, dtTotal: 0,
    bqaOk: 0,
    leftoverBov: 0, leftoverBpy: 0, leftoverBpv: 0, leftoverGcr: 0, leftoverVn: 0,
    bpyCalls: 0, bovCalls: 0, gcrCalls: 0,
  };
  const fail = (msg) => failures.push(msg);

  const wlEnter = group[0];
  if (!wlEnter || wlEnter.kind !== 'wl_enter') {
    return { ok: false, failures: [`组首不是 wl_enter（实际 ${wlEnter?.kind}）`], hits: [], rs: [], stats };
  }

  const recs = (kind) => group.filter((o) => o.kind === kind);
  const bovs = recs('bov_return');
  const vms = recs('vm_return');
  const vns = recs('vn_return');
  const pbpvs = recs('player_bpv_return');
  const bpys = recs('bpy_return');
  const gcrs = recs('gcr_return');
  const rounds = vns.length;
  stats.rounds = rounds;
  if (rounds === 0) {
    return { ok: false, failures: ['组内没有 vn_return 记录（无法确定命中轮次）'], hits: [], rs: [], stats };
  }
  if (events.length !== rounds) {
    return { ok: false, failures: [`vn 轮数=${rounds} 与对齐到的伤害事件数=${events.length} 不相等`], hits: [], rs: [], stats };
  }

  // 主持人（caster）按事件侧角色图判定是否为 Player。
  const attackerId = events[0].attacker_id;
  const attackerIsPlayer = env.roles[attackerId] === 'active_player';
  assert(attackerIsPlayer === true, `归档事件 attacker=${attackerId} 角色为 ${env.roles[attackerId]}，不是 active_player（当前回放仅覆盖玩家出手）`);
  for (let i = 0; i < rounds; i++) {
    assert(events[i].attacker_id === attackerId, `第 ${i + 1} 轮事件 attacker=${events[i].attacker_id} 与组内首轮 ${attackerId} 不一致`);
  }
  const wlRec = wlEnter;
  const caster = wlRec.caster_ptr && wlRec.caster_ptr !== '0' ? { id: wlRec.caster_ptr, isPlayer: attackerIsPlayer } : null;
  const ability = wlRec.ability_ptr && wlRec.ability_ptr !== '0' ? { id: wlRec.ability_ptr } : null;
  const targets = vns.map((v, i) => ({
    id: v.target_ptr,
    isPlayer: env.roles[events[i].target_id] === 'active_player',
  }));
  const mst = f32(wlRec.mst);
  const msq = f32(wlRec.msq);
  const msv = f32(wlRec.msv);
  const msr = wlRec.msr;
  const eff = {
    baseDamage: wlRec.base_damage,
    // 记录里只有 wl 传给 bov 的「base = mst + AttackScaling.bah(level)」结果（bov.scaling，float）。
    // 这里据此回推 bah(level)，再由内核自己算 base；bov 回调处校验两者一致。
    attackScaling: { bah: () => f32(f32(bovs[0]?.scaling ?? 0) - mst) },
    canCrit: !!wlRec.can_crit,
    isDirect: !!wlRec.is_direct,
    damageType: wlRec.damage_type,
    sourceHitFraction: f32(wlRec.source_hit_fraction),
    suppressTargetHitVFX: !!wlRec.suppress_vfx,
    moveStutter: f32(wlRec.move_stutter ?? 0),
  };
  const ctx = {
    mst, msq, msr, msv,
    targets,
    ability,
    parent: { msv }, // 归档未记录 parent(+0x18)+0xA8；用 wl_enter 的 msv 代理（见 README 已知边界）
  };

  // ---- 隐含随机系数（每轮一个）：r_i = amount_i / (vn.result * player_bpv * bpy * gcr * msq * fwk) ----
  // 仅用作校验与喂给 randomRange；它不是记录值，落点见模块头注释。
  // gcr 门控（E.IsDirect && caster is Player）与 wl 一致；无 gcr 记录时按 1 计。
  const gcrExpected = eff.isDirect && attackerIsPlayer === true;
  const fwk = f32(msv * 1);
  const rs = [];
  for (let i = 0; i < rounds; i++) {
    const vn = vns[i];
    const pbpv = pbpvs[i];
    const bpy = bpys[i];
    const gcr = gcrExpected ? gcrs[i] : undefined;
    if (!pbpv || !bpy || (gcrExpected && !gcr)) { rs.push(NaN); continue; }
    const P = vn.result * pbpv.result * bpy.result * (gcr ? gcr.result : 1) * msq * fwk;
    rs.push(events[i].amount / P);
  }

  // 记录游标：wl 按调用顺序消耗同 kind 的记录。
  const used = { bov: 0, vm: 0, vn: 0, bpv: 0, bpy: 0, gcr: 0, vh: 0, vf: 0, random: 0 };
  const next = (arr, key, name) => {
    const i = used[key];
    used[key] = i + 1;
    assert(i < arr.length, `${name} 调用次数超过记录数（第 ${i + 1} 次，记录 ${arr.length} 条）`);
    return arr[i];
  };

  const bqaHits = [];
  let roundIdx = 0;
  const rt = {
    isCharacterValid: (c) => c != null,
    isTargetValid: (t) => t != null,
    vh: () => { used.vh++; return env.level ?? 1; },
    bov: (c, baseDamage, base) => {
      const rec = next(bovs, 'bov', 'bov');
      stats.bovCalls++;
      stats.baseTotal++;
      let ok = true;
      if (base !== f32(rec.scaling)) { ok = false; fail(`bov base 不一致: kernel=${base}, 记录=${f32(rec.scaling)}`); }
      if (baseDamage !== rec.base_damage) { ok = false; fail(`bov baseDamage 不一致: kernel=${baseDamage}, 记录=${rec.base_damage}`); }
      if (ok) stats.baseOk++;
      return rec.result;
    },
    vm: (c, damageType) => {
      const rec = next(vms, 'vm', 'vm');
      stats.vmTypeTotal++;
      const ok = damageType === rec.damage_type && damageType === wlRec.damage_type;
      if (!ok) fail(`vm damageType 不一致: kernel=${damageType}, 记录=${rec.damage_type}`);
      else stats.vmTypeOk++;
      return rec.result;
    },
    vn: (c, baseLong, t, canCrit, isDirect) => {
      const i = used.vn;
      const rec = next(vns, 'vn', 'vn');
      stats.vnInputTotal++;
      stats.vnFlagsTotal++;
      let okIn = true;
      if (baseLong !== rec.input) { okIn = false; fail(`第 ${i + 1} 轮 vn.input 不一致: kernel trunc(bov*vm)=${baseLong}, 记录=${rec.input}`); }
      else stats.vnInputOk++;
      let okFl = true;
      if (!!canCrit !== !!rec.can_crit || !!isDirect !== !!rec.is_direct) {
        okFl = false;
        fail(`第 ${i + 1} 轮 vn 标志不一致: kernel canCrit=${!!canCrit} isDirect=${!!isDirect}, 记录 canCrit=${!!rec.can_crit} isDirect=${!!rec.is_direct}`);
      } else stats.vnFlagsOk++;
      if (t.id !== rec.target_ptr) fail(`第 ${i + 1} 轮 vn 目标不一致: kernel=${t.id}, 记录=${rec.target_ptr}`);
      return { value: rec.result, crit: !!rec.crit };
    },
    randomRange: (lo, hi) => {
      const i = used.random;
      used.random++;
      assert(lo === F32_09 && hi === F32_11, `randomRange 边界不是 0.9f/1.1f: ${lo}, ${hi}`);
      stats.rTotal++;
      const r = rs[i];
      if (r == null || Number.isNaN(r)) {
        fail(`第 ${i + 1} 轮缺少可反推 r 的记录（player_bpv/bpy/gcr 记录不足）`);
        return 1;
      }
      if (!(r >= lo && r <= hi)) {
        fail(`第 ${i + 1} 轮隐含随机系数越界: r=${r} 不在 [${lo}, ${hi}]`);
      } else stats.rInRange++;
      return r;
    },
    isAbilityValid: (a) => a != null,
    bpv: (c, t, ab, damageType) => {
      const i = used.bpv;
      const rec = next(pbpvs, 'bpv', 'player_bpv');
      stats.bpvTotal++;
      const ok = c.id === rec.caster_ptr && t.id === rec.target_ptr && ab?.id === rec.ability_ptr &&
        damageType === rec.damage_type && ab?.id === pbpvs[0].ability_ptr;
      if (!ok) fail(`第 ${i + 1} 轮 player_bpv 参数不一致: kernel caster=${c.id} target=${t.id} ability=${ab?.id} type=${damageType}, 记录 caster=${rec.caster_ptr} target=${rec.target_ptr} ability=${rec.ability_ptr} type=${rec.damage_type}`);
      else stats.bpvOk++;
      return rec.result;
    },
    bpy: (c, ab) => {
      const i = used.bpy;
      const rec = next(bpys, 'bpy', 'bpy');
      stats.bpyCalls++;
      stats.bpyTotal++;
      const ok = ab?.id === rec.ability_ptr;
      if (!ok) fail(`第 ${i + 1} 轮 bpy 参数不一致: kernel ability=${ab?.id}, 记录=${rec.ability_ptr}`);
      else stats.bpyOk++;
      return rec.result;
    },
    gcr: (c, cx, t) => {
      const i = used.gcr;
      const rec = gcrs[i];
      stats.gcrCalls++;
      stats.gcrValueTotal++;
      if (rec == null) {
        used.gcr++;
        assert(false, `第 ${i + 1} 轮 gcr 被调用但记录中该 wl 没有对应 gcr_return`);
      }
      used.gcr++;
      const ok = c.id === rec.caster_ptr && t.id === rec.target_ptr;
      if (!ok) fail(`第 ${i + 1} 轮 gcr 参数不一致: kernel caster=${c.id} target=${t.id}, 记录 caster=${rec.caster_ptr} target=${rec.target_ptr}`);
      else stats.gcrValueOk++;
      return rec.result;
    },
    vf: () => { used.vf++; return 1; },
    bqa: (t, hit) => {
      const ev = events[roundIdx];
      bqaHits.push({ target: t.id, damage: hit.damage, crit: hit.crit, isDirect: hit.isDirect, damageType: hit.damageType, level: hit.level });
      let returned;
      if (typeof hooks.bqa === 'function') {
        returned = hooks.bqa({ target: t, hit, event: ev, roundIdx, env, group, wlRec });
      } else {
        returned = ev ? ev.returned !== false : true;
      }
      roundIdx++;
      return returned;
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
    fail(e instanceof CheckFailure ? e.message : `回放异常: ${e.stack || e.message}`);
    return { ok: false, failures, hits: bqaHits, rs, stats };
  }

  // ---- 结果比对（逐轮）----
  if (out.hits.length !== rounds) {
    fail(`命中记录数=${out.hits.length}，期望 ${rounds}`);
  }
  for (let i = 0; i < Math.min(out.hits.length, rounds); i++) {
    const hit = out.hits[i];
    const event = events[i];
    stats.amountTotal++;
    if (hit.damage !== event.amount) fail(`第 ${i + 1} 轮 amount 不一致: kernel=${hit.damage}, 事件=${event.amount}`);
    else stats.amountOk++;
    stats.critTotal++;
    if (!!hit.crit !== !!event.crit) fail(`第 ${i + 1} 轮 crit 不一致: kernel=${!!hit.crit}, 事件=${!!event.crit}`);
    else stats.critOk++;
    stats.dtTotal++;
    if (hit.damageType !== event.raw_damage_type) fail(`第 ${i + 1} 轮 damageType 不一致: kernel=${hit.damageType}, 事件 raw=${event.raw_damage_type}`);
    else stats.dtOk++;
  }
  if (bqaHits.length !== out.hits.length) fail(`bqa 调用次数=${bqaHits.length} 与命中数=${out.hits.length} 不一致`);
  for (let i = 0; i < Math.min(bqaHits.length, out.hits.length); i++) {
    if (bqaHits[i].damage === out.hits[i].damage) stats.bqaOk++;
    else fail(`第 ${i + 1} 轮 bqa 收到不同 damage: bqa=${bqaHits[i].damage}, hit=${out.hits[i].damage}`);
  }
  if (out.thorns.length !== 0) fail(`出现 ${out.thorns.length} 条荆棘第二发，但当前对拍环境未提供其记录`);

  // ---- 记录消耗与结构化核对 ----
  stats.gcrCallTotal++;
  {
    const expected = gcrExpected ? rounds : 0;
    const ok = gcrs.length === expected && stats.gcrCalls === expected;
    if (!ok) fail(`gcr 记录/调用/应有 = ${gcrs.length}/${stats.gcrCalls}/${expected} 不一致`);
    else stats.gcrCallOk++;
  }
  if (pbpvs.length !== rounds || used.bpv !== rounds) fail(`player_bpv 记录=${pbpvs.length}，调用=${used.bpv}，应有=${rounds}`);
  if (bpys.length !== rounds || used.bpy !== rounds) fail(`bpy 记录=${bpys.length}，调用=${used.bpy}，应有=${rounds}`);
  if (vns.length !== used.vn) fail(`vn 记录=${vns.length}，调用=${used.vn}`);
  if (bovs.length !== 1 || used.bov !== 1) fail(`bov 记录=${bovs.length}，调用=${used.bov}，应有=1`);
  if (vms.length !== 1 || used.vm !== 1) fail(`vm 记录=${vms.length}，调用=${used.vm}，应有=1`);
  stats.leftoverBov = bovs.length - used.bov;
  stats.leftoverBpy = bpys.length - used.bpy;
  stats.leftoverBpv = pbpvs.length - used.bpv;
  stats.leftoverGcr = gcrs.length - used.gcr;
  stats.leftoverVn = vns.length - used.vn;

  return { ok: failures.length === 0, failures, hits: out.hits.length, rs, stats };
}

function summarize(env, results, limit) {
  const total = results.length;
  const passed = results.filter((x) => x.ok).length;
  const agg = {
    rounds: 0, baseOk: 0, baseTotal: 0, vmTypeOk: 0, vmTypeTotal: 0, vnInputOk: 0, vnInputTotal: 0,
    vnFlagsOk: 0, vnFlagsTotal: 0, bpvOk: 0, bpvTotal: 0, bpyOk: 0, bpyTotal: 0,
    gcrCallOk: 0, gcrCallTotal: 0, gcrValueOk: 0, gcrValueTotal: 0, rInRange: 0, rTotal: 0,
    amountOk: 0, amountTotal: 0, critOk: 0, critTotal: 0, dtOk: 0, dtTotal: 0, bqaOk: 0,
    bpyCalls: 0, bovCalls: 0, gcrCalls: 0,
  };
  const rs = [];
  for (const x of results) {
    rs.push(...x.rs);
    for (const k of Object.keys(agg)) agg[k] += x.stats[k] ?? 0;
  }
  const fin = rs.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const q = (p) => (fin.length ? fin[Math.min(fin.length - 1, Math.floor(p * (fin.length - 1)))] : null);
  const summary = {
    archive: env.name,
    wlCount: env.seqs.length,
    replayedGroups: total,
    roundsReplayed: agg.rounds,
    totalRounds: env.rounds,
    eventCount: env.events.length,
    passed,
    failed: total - passed,
    okCounts: {
      base: `${agg.baseOk}/${agg.baseTotal}`,
      vmType: `${agg.vmTypeOk}/${agg.vmTypeTotal}`,
      vnInput: `${agg.vnInputOk}/${agg.vnInputTotal}`,
      vnFlags: `${agg.vnFlagsOk}/${agg.vnFlagsTotal}`,
      bpv: `${agg.bpvOk}/${agg.bpvTotal}`,
      bpy: `${agg.bpyOk}/${agg.bpyTotal}`,
      gcrCall: `${agg.gcrCallOk}/${agg.gcrCallTotal}`,
      gcrValue: `${agg.gcrValueOk}/${agg.gcrValueTotal}`,
      rInRange: `${agg.rInRange}/${agg.rTotal}`,
      amount: `${agg.amountOk}/${agg.amountTotal}`,
      crit: `${agg.critOk}/${agg.critTotal}`,
      damageType: `${agg.dtOk}/${agg.dtTotal}`,
      bqa: `${agg.bqaOk}/${agg.amountTotal}`,
    },
    random: { n: fin.length, min: fin[0] ?? null, q1: q(0.25), median: q(0.5), q3: q(0.75), max: fin[fin.length - 1] ?? null },
    calls: { bov: agg.bovCalls, bpy: agg.bpyCalls, gcr: agg.gcrCalls },
    leftovers: results.reduce((o, x) => ({
      bov: o.bov + x.stats.leftoverBov, bpy: o.bpy + x.stats.leftoverBpy,
      bpv: o.bpv + x.stats.leftoverBpv, gcr: o.gcr + x.stats.leftoverGcr, vn: o.vn + x.stats.leftoverVn,
    }), { bov: 0, bpy: 0, bpv: 0, gcr: 0, vn: 0 }),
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
  L.push(`   wl 组 ${summary.wlCount}（回放 ${summary.replayedGroups}，共 ${summary.totalRounds} 轮命中），非 DOT 伤害事件 ${summary.eventCount}；通过 ${summary.passed} 组，失败 ${summary.failed} 组`);
  const o = summary.okCounts;
  L.push(`   分量一致（通过/总数）: base ${o.base}，vm.type ${o.vmType}，vn.input ${o.vnInput}，vn.flags ${o.vnFlags}，player_bpv ${o.bpv}，bpy ${o.bpy}，gcr 调用 ${o.gcrCall}，gcr 参数 ${o.gcrValue}`);
  const r = summary.random;
  if (r.n) {
    L.push(`   隐含随机系数 r: min ${r.min.toFixed(6)}，q1 ${r.q1.toFixed(6)}，中位 ${r.median.toFixed(6)}，q3 ${r.q3.toFixed(6)}，max ${r.max.toFixed(6)}；r∈[0.9f,1.1f] 内 ${o.rInRange}`);
  }
  L.push(`   终值比对: Math.Round 命中 amount ${o.amount}，crit ${o.crit}，damageType ${o.damageType}，bqa 收到同值 ${o.bqa}`);
  const lo = summary.leftovers;
  L.push(`   记录消耗: bov 调用 ${summary.calls.bov} 次，bpy 调用 ${summary.calls.bpy} 次，gcr 调用 ${summary.calls.gcr} 次；剩余记录 bov ${lo.bov}，bpy ${lo.bpy}，player_bpv ${lo.bpv}，gcr ${lo.gcr}，vn ${lo.vn}`);
  const osk = Object.entries(summary.outsideWl).map(([k, v]) => `${k} ${v}`).join('，');
  if (osk) L.push(`   wl_seq=0（wl 之外，如 DOT 等）: ${osk}`);
  if (summary.failures.length) {
    L.push('   失败样例:');
    for (const f of summary.failures.slice(0, 8)) L.push(`     wl_seq=${f.wlSeq}: ${f.message}`);
  }
  if (verbose) {
    L.push('   样例（前 3 组）:');
    for (let i = 0; i < Math.min(3, results.length); i++) {
      const x = results[i];
      L.push(`     wl_seq=${env.seqs[i]} → ${x.ok ? 'PASS' : 'FAIL'}  rounds=${x.stats.rounds}  r=[${x.rs.map((v) => (Number.isFinite(v) ? v.toFixed(4) : 'NaN')).join(', ')}]  hit=${JSON.stringify(x.hits)}  ${x.failures.join('; ')}`);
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
    if (env.rounds !== env.events.length) {
      console.error(`[警告] ${env.name}: vn 轮次 ${env.rounds} 与非 DOT 事件 ${env.events.length} 不相等，将按出现顺序尽量对齐`);
    }
    const results = [];
    let eventCursor = 0;
    for (const seq of env.seqs) {
      if (results.length >= opts.limit) break;
      const group = env.groups.get(seq);
      const rounds = group.filter((o) => o.kind === 'vn_return').length;
      const evs = env.events.slice(eventCursor, eventCursor + rounds);
      eventCursor += rounds;
      results.push(replayOne(env, group, evs));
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

const invokedDirectly =
  process.argv[1] != null &&
  path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (invokedDirectly) main();

export { CheckFailure, loadArchive, main, parseArgs, readJsonl, replayOne, resolveArchives, summarize };
