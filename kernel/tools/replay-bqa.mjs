#!/usr/bin/env node
// 真实归档对拍（bqa 层）：用 replay-wl.mjs 的 wl 回放输出（amount/crit/raw_damage_type）
// 驱动 kernel 的 Character/Enemy.bqp 入口，验证 events 的 returned 与 before/after 快照 HP。
//
// 口径（详见 docs/recon/replay-bqa.md）：
//   · events ↔ snapshots 的关联使用事件自带的 snapshot_before_id / snapshot_after_id（不靠顺序猜）；
//   · events ↔ observations 用 result.amount/critical/raw_damage_type 与 actors.target_ids 唯一匹配；
//   · wl 输出由 replay-wl.mjs 真实计算；bqa 入口真实调用 kernel/src/damage/bqa.js 的 bqp()；
//   · 归档只记录了目标 HP 当前值/状态、没有目标的属性（闪避 stat22、减伤 stat8/9/51..55/49/40/42/60、
//     maxHP 等）。本脚本只在「目标未记录属性 = 0、maxHp = 命中前 HP」的中性假设下实跑，
//     无法用归档输入复现的分支（如 returned=false 的闪避）记为 unresolved，绝不改写为通过。
//   · 目标 HP 在 1e17 量级时超过 binary64 精确整数范围（2^53），快照 HP 的 ULP=16；
//     默认把 |replayHpAfter - hpAfter| <= 1 ULP 单独记作 passWithinDoubleUlp（不混同 exact），
//     --strict-hp 可要求逐位精确。低于 2^53 的 HP 仍要求严格相等。
//
// 用法：
//   node tools/replay-bqa.mjs
//   node tools/replay-bqa.mjs --archive 20261231T032021032Z_Sorcerer-70
//   node tools/replay-bqa.mjs --verbose --json
import fs from 'node:fs';
import path from 'node:path';

import { bqp } from '../kernel/src/damage/bqa.js';
import { loadArchive, readJsonl, replayOne, summarize } from './replay-wl.mjs';

const DEFAULT_READOUT_ROOT =
  'C:/Program Files/Steam/steamapps/common/Deskrawl/BepInEx/config/DeskrawlProbe';

function usage() {
  return [
    '用法: node tools/replay-bqa.mjs [选项]',
    '',
    '选项:',
    '  --root <目录>          readout 根目录（默认: 游戏 BepInEx/config/DeskrawlProbe）',
    '  --archive <名称|目录>  指定归档；可重复。缺省时扫描根目录下含 events/snapshots/observations 的归档',
    '  --verbose              打印未决/失败样例',
    '  --strict-hp            目标 HP 要求严格相等（不允许 binary64 1 ULP 容差）',
    '  --json                 输出 JSON 报告',
    '  -h, --help             显示本帮助',
  ].join('\n');
}

function parseArgs(argv) {
  const opts = { root: DEFAULT_READOUT_ROOT, archives: [], verbose: false, json: false, strictHp: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') opts.root = argv[++i];
    else if (a === '--archive') opts.archives.push(argv[++i]);
    else if (a === '--verbose') opts.verbose = true;
    else if (a === '--strict-hp') opts.strictHp = true;
    else if (a === '--json') opts.json = true;
    else if (a === '-h' || a === '--help') { console.log(usage()); process.exit(0); }
    else if (!a.startsWith('-')) opts.archives.push(a);
    else { console.error(`未知选项: ${a}\n\n${usage()}`); process.exit(2); }
  }
  return opts;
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
    .filter((d) => ['events.jsonl', 'snapshots.jsonl', 'observations.jsonl']
      .every((f) => fs.existsSync(path.join(d, f))))
    .sort();
  if (dirs.length === 0) { console.error(`根目录下没有含 observations.jsonl 的归档: ${opts.root}`); process.exit(2); }
  return dirs;
}

class MissingInput extends Error {}

function ulpOf(x) {
  const m = Math.abs(x);
  if (!(m > 0) || !Number.isFinite(m)) return 0;
  return 2 ** (Math.floor(Math.log2(m)) - 52);
}

/**
 * 仅在值超过 binary64 精确整数范围（2^53）时允许 1 ULP 的表示差。
 * reference 用于取共同量级，避免拿差值本身当量级。
 */
function withinOneBinary64Ulp(a, b, reference = null) {
  const m = Math.max(Math.abs(a), Math.abs(b), Math.abs(reference ?? 0));
  if (!(m > Number.MAX_SAFE_INTEGER)) return false;
  return Math.abs(a - b) <= ulpOf(m);
}

function sameResult(a, b) {
  return a?.result?.amount === b.amount &&
    !!a?.result?.critical === !!b.crit &&
    a?.result?.raw_damage_type === b.raw_damage_type &&
    (a?.actors?.target_ids ?? []).includes(b.target_id);
}

function pickObservation(plan, observations, index) {
  const matches = observations.filter((o) => sameResult(o, plan.event));
  if (matches.length === 1) return { obs: matches[0], method: 'unique_amount_crit_type_target' };
  // 相同结果出现多次时：若顺序恰与 observations 对齐则按同索引，否则记未决。
  if (observations[index] && sameResult(observations[index], plan.event)) {
    return { obs: observations[index], method: 'same_index_after_ambiguous_match', ambiguous: true };
  }
  return { obs: matches[0] ?? null, method: matches.length ? 'ambiguous_first' : 'none', ambiguous: true };
}

function safeOptional(obj, fn) {
  try { return fn(obj); } catch { return null; }
}

/**
 * 从 events/snapshots/observations 为每个非 DOT 命中构建回放计划。
 * 注意 plan.healthBefore/After 都只读快照；observation 仅用于目标 flags/来源绑定。
 */
function buildPlans(env, snapshots, observations) {
  const snapById = new Map(snapshots.map((s) => [s.snapshot_id, s]));
  const snapIndex = new Map(snapshots.map((s, i) => [s.snapshot_id, i]));
  const plans = [];
  const checks = {
    beforeSnapshotFound: 0, afterSnapshotFound: 0,
    targetBeforeFound: 0, targetAfterFound: 0,
    targetStatusesKnown: 0, targetFlagsKnown: 0,
    observationUnique: 0, observationAny: 0,
    hpDeltaMatches: 0, hpDeltaWithinDoubleUlp: 0,
    snapshotPairOrder: 0, returnedHpConsistent: 0,
    wlSeqKnown: 0,
  };

  env.events.forEach((ev, i) => {
    const before = snapById.get(ev.snapshot_before_id);
    const after = snapById.get(ev.snapshot_after_id);
    if (before) checks.beforeSnapshotFound++;
    if (after) checks.afterSnapshotFound++;
    if (before && after && before.stage === 'before' && after.stage === 'after' &&
      snapIndex.get(ev.snapshot_before_id) < snapIndex.get(ev.snapshot_after_id)) {
      checks.snapshotPairOrder++;
    }
    const tb = before?.readings?.find((r) => r.actor_id === ev.target_id);
    const ta = after?.readings?.find((r) => r.actor_id === ev.target_id);
    if (tb) checks.targetBeforeFound++;
    if (ta) checks.targetAfterFound++;
    const healthBefore = typeof tb?.health === 'number' ? tb.health : null;
    const healthAfter = typeof ta?.health === 'number' ? ta.health : null;
    const obsPick = pickObservation({ event: ev }, observations, i);
    const obs = obsPick.obs;
    if (obs) checks.observationAny++;
    if (obs && obsPick.method === 'unique_amount_crit_type_target') checks.observationUnique++;
    const obsTarget = obs?.state?.actors?.find((a) => a.actor_id === ev.target_id) ?? null;
    const flags = obsTarget?.flags ?? null;
    const flagsKnown = flags != null && Number.isInteger(flags.encounter_type_raw) &&
      typeof flags.is_encounter_boss === 'boolean';
    if (flagsKnown) checks.targetFlagsKnown++;
    const statusesKnown = Array.isArray(tb?.statuses);
    if (statusesKnown) checks.targetStatusesKnown++;
    const statusNames = statusesKnown ? tb.statuses.map((s) => s?.name).filter(Boolean) : [];
    if (healthBefore != null && healthAfter != null) {
      const hpDeltaExact = ev.hp_delta === healthBefore - healthAfter;
      if (hpDeltaExact) checks.hpDeltaMatches++;
      else if (withinOneBinary64Ulp(healthBefore - healthAfter, ev.hp_delta, healthBefore)) {
        checks.hpDeltaWithinDoubleUlp++;
      }
    }
    const retFalse = ev.returned === false;
    if (healthBefore != null && healthAfter != null) {
      if ((retFalse && healthAfter === healthBefore) || (!retFalse && healthAfter < healthBefore)) {
        checks.returnedHpConsistent++;
      }
    }
    const wlSeq = obs?.evidence?.native_operand_trace?.wl_seq ??
      safeOptional(obs, (o) => o.evidence?.native_operand_trace?.wl_seq) ?? null;
    if (wlSeq != null) checks.wlSeqKnown++;
    plans.push({
      index: i, event: ev, before, after, targetBefore: tb ?? null, targetAfter: ta ?? null,
      observation: obs, observationMatch: obsPick.method, observationAmbiguous: !!obsPick.ambiguous,
      healthBefore, healthAfter, statusesKnown, statusNames,
      vulnerable: statusesKnown && statusNames.includes('Vulnerable'),
      flagsKnown,
      encounterType: flagsKnown ? flags.encounter_type_raw : 0,
      isEncounterBoss: flagsKnown ? flags.is_encounter_boss === true : false,
      wlSeq,
    });
  });
  return { plans, checks };
}

function makeTargetAndRt(plan) {
  const noop = () => {};
  const target = {
    id: plan.event.target_id,
    isPlayer: false,
    isEnemy: true,
    hp: plan.healthBefore,
    dead: plan.healthBefore != null && plan.healthBefore <= 0,
    controller: {
      valid: true,
      // Vulnerable 是 bqa 入口内直接 ×1.3 的 controller 位，由快照目标状态名推断。
      vulnerable: plan.vulnerable === true,
      immune: false, // 归档无 Immune 状态；按未免疫处理，作为明示中性假设。
    },
    encounterType: plan.encounterType,
    isEncounterBoss: plan.isEncounterBoss,
    // Enemy.bqq 需要 linkedCharacter；归档未记录。观测 lethal 后 HP=0（未回拉 1），故取 dead=false。
    linkedCharacter: { dead: false },
    deathPreventers: [],
    lastHitTime: 0,
    field23C: 0,
    hpRatioCallback: (ratio) => { plan.hpRatioCallback = ratio; },
  };
  const rt = {
    stat(_target, id) {
      if (id === 7) return plan.healthBefore; // 目标 maxHp 未归档；仅用于非致死时的 hpRatioCallback
      return 0; // 目标属性未归档：闪避/减伤等一律中性 0（明示假设，不是记录值）
    },
    isCharacterValid: (c) => c != null,
    isAbilityValid: (a) => a != null,
    isEnemy: (o) => o?.isEnemy === true,
    randomValue: () => { throw new MissingInput('target.stat(22)dodge/Random.value 未归档'); },
    // 目标/施法者状态行为层（blv/blu/bma）未闭合：以 identity/no-absorb 作为中性假设。
    blv: (_ctrl, dmg) => dmg,
    blu: (_ctrl, dmg) => dmg,
    bma: (_ctrl, dmg) => ({ absorbed: false, damage: dmg }),
    boa: () => false,
    bnz: () => 0,
    time: () => plan.event.t,
    isSpecialAbility: () => false,
    git: noop, dbn: noop, ocq: noop, oct: noop, ocm: noop,
    ocl: noop, popup: noop, audio: noop, vfxHit: noop, hitFlashOff: noop,
    animTrigger: noop, bre: noop, playerBqr: noop,
  };
  return { target, rt };
}

function classifyReplay(plan, hit, replayReturned, error, target, opts = {}) {
  const observedReturned = plan.event.returned === true;
  if (plan.healthBefore == null || plan.healthAfter == null) {
    return { status: 'unresolved', reason: 'missing_snapshot_target_health', targetHp: target?.hp ?? null };
  }
  if (error) {
    return {
      status: error instanceof MissingInput ? 'unresolved' : 'fail',
      reason: error instanceof MissingInput ? `missing_input:${error.message}` : `bqa_error:${error.message}`,
      targetHp: target?.hp ?? null,
    };
  }
  if (!observedReturned) {
    // 归档 returned=false，但目标闪避成功率/随机数未记录；中性 stat22=0 下 bqa 不会闪避。
    // 这里是「归档缺输入」而不是把 neutral 结果冒充通过。
    return {
      status: 'unresolved',
      reason: 'missing_dodge_inputs: returned=false 需要 target.stat(22) 与 Random.value，归档只有 can_dodge 形参',
      targetHp: target?.hp ?? null,
      replayReturned,
    };
  }
  const hpExact = target.hp === plan.healthAfter;
  const hpWithinUlp = !hpExact &&
    withinOneBinary64Ulp(target.hp, plan.healthAfter, plan.healthBefore);
  const hpOk = hpExact || (hpWithinUlp && opts.strictHp !== true);
  const deadOk = !!target.dead === (plan.healthAfter === 0);
  if (replayReturned === true && hpOk && deadOk) {
    return {
      status: 'pass',
      reason: hpExact
        ? 'neutral_target_stats=0; maxHp assumed=before health'
        : `hp_within_binary64_ulp: delta=${target.hp - plan.healthAfter} (<=1 ULP)`,
      targetHp: target.hp,
      hpExact,
      hpWithinUlp,
      hpDelta: target.hp - plan.healthAfter,
    };
  }
  return {
    status: 'fail',
    reason: `mismatch replay returned=${replayReturned} hp=${target.hp} dead=${target.dead}; observed returned=${observedReturned} hp=${plan.healthAfter} (delta=${target.hp - plan.healthAfter}, exact=${hpExact}, within1Ulp=${hpWithinUlp})`,
    targetHp: target.hp,
    replayReturned,
    hpExact,
    hpWithinUlp,
    hpDelta: target.hp - plan.healthAfter,
  };
}

function runArchive(dir, opts) {
  const env = loadArchive(dir);
  const snapPath = path.join(dir, 'snapshots.jsonl');
  const obsPath = path.join(dir, 'observations.jsonl');
  const snapshots = fs.existsSync(snapPath) ? readJsonl(snapPath) : [];
  const observations = fs.existsSync(obsPath) ? readJsonl(obsPath) : [];
  const manifest = env.manifest;
  const { plans, checks } = buildPlans(env, snapshots, observations);
  const plansBySeq = new Map(plans.map((p) => [p.event.seq, p]));
  const bqaResults = [];

  const hook = ({ target: wlTarget, hit, event, wlRec }) => {
    const plan = event ? plansBySeq.get(event.seq) : null;
    if (!plan) {
      bqaResults.push({
        index: -1, seq: event?.seq ?? null, callId: event?.call_id ?? null,
        wlSeq: null, targetId: event?.target_id ?? wlTarget?.id ?? null,
        isDirect: hit?.isDirect === true, canDodge: event?.can_dodge ?? null,
        status: 'fail', reason: 'bqa hook 找不到该事件的回放计划', replayReturned: null,
        targetHp: null, observedReturned: event?.returned ?? null,
      });
      return event ? event.returned !== false : true;
    }
    const { target, rt } = makeTargetAndRt(plan);
    const casterForBqa = hit.caster == null
      ? null
      : { ...hit.caster, controller: { valid: true } };
    const hitForBqa = { ...hit, caster: casterForBqa, ability: hit.ability ?? null };
    let replayReturned = null;
    let error = null;
    try {
      replayReturned = bqp(target, hitForBqa, rt);
    } catch (e) {
      error = e;
    }
    const cls = classifyReplay(plan, hitForBqa, replayReturned, error, target, opts);
    bqaResults.push({
      index: plan.index,
      seq: plan.event.seq,
      callId: plan.event.call_id,
      wlSeq: plan.wlSeq,
      targetId: plan.event.target_id,
      targetName: plan.observation?.state?.actors?.find((a) => a.actor_id === plan.event.target_id)?.runtime_name ?? null,
      isDirect: hit?.isDirect === true,
      canDodge: plan.event.can_dodge ?? null,
      observedReturned: plan.event.returned ?? null,
      replayReturned,
      hpBefore: plan.healthBefore,
      hpAfter: plan.healthAfter,
      replayHpAfter: target.hp,
      hpRatioCallback: plan.hpRatioCallback ?? null,
      status: cls.status,
      reason: cls.reason,
      hpExact: cls.hpExact ?? null,
      hpWithinUlp: cls.hpWithinUlp ?? null,
      hpDelta: cls.hpDelta ?? null,
      wlAmount: hit?.damage ?? null,
      eventAmount: plan.event.amount,
      wlCrit: hit?.crit ?? null,
      eventCrit: plan.event.crit,
      hitLevel: hit?.level ?? null,
      targetFlagsKnown: plan.flagsKnown,
      targetStatusesKnown: plan.statusesKnown,
      vulnerable: plan.vulnerable,
    });
    return replayReturned === true;
  };

  // 与 replay-wl.mjs 完全相同的组↔事件顺序对齐；只额外传 bqa hook。
  const replayResults = [];
  let eventCursor = 0;
  for (const seq of env.seqs) {
    const group = env.groups.get(seq);
    const rounds = group.filter((o) => o.kind === 'vn_return').length;
    const evs = env.events.slice(eventCursor, eventCursor + rounds);
    eventCursor += rounds;
    replayResults.push(replayOne(env, group, evs, { bqa: hook }));
  }
  const { summary: wlSummary } = summarize(env, replayResults, Infinity);

  const counts = { pass: 0, unresolved: 0, fail: 0 };
  const reasons = {};
  for (const r of bqaResults) {
    counts[r.status] = (counts[r.status] ?? 0) + 1;
    if (r.status !== 'pass') reasons[`${r.status}:${r.reason}`] = (reasons[`${r.status}:${r.reason}`] ?? 0) + 1;
  }
  const unresolved = bqaResults.filter((r) => r.status === 'unresolved');
  const failures = bqaResults.filter((r) => r.status === 'fail');
  const passes = bqaResults.filter((r) => r.status === 'pass');

  const summary = {
    archive: env.name,
    events: env.events.length,
    observations: observations.length,
    snapshots: snapshots.length,
    wlReplay: {
      groups: wlSummary.wlCount,
      replayedGroups: wlSummary.replayedGroups,
      passedGroups: wlSummary.passed,
      failedGroups: wlSummary.failed,
      rounds: wlSummary.roundsReplayed,
      amountOk: wlSummary.okCounts.amount,
      critOk: wlSummary.okCounts.crit,
      damageTypeOk: wlSummary.okCounts.damageType,
    },
    pairing: {
      beforeSnapshotFound: `${checks.beforeSnapshotFound}/${env.events.length}`,
      afterSnapshotFound: `${checks.afterSnapshotFound}/${env.events.length}`,
      targetBeforeFound: `${checks.targetBeforeFound}/${env.events.length}`,
      targetAfterFound: `${checks.targetAfterFound}/${env.events.length}`,
      snapshotPairOrder: `${checks.snapshotPairOrder}/${env.events.length}`,
      targetStatusesKnown: `${checks.targetStatusesKnown}/${env.events.length}`,
      targetFlagsKnown: `${checks.targetFlagsKnown}/${env.events.length}`,
      observationUnique: `${checks.observationUnique}/${env.events.length}`,
      observationAny: `${checks.observationAny}/${env.events.length}`,
      hpDeltaMatches: `${checks.hpDeltaMatches}/${env.events.length}`,
      hpDeltaWithinDoubleUlp: `${checks.hpDeltaWithinDoubleUlp}/${env.events.length}`,
      returnedHpConsistent: `${checks.returnedHpConsistent}/${env.events.length}`,
      wlSeqKnown: `${checks.wlSeqKnown}/${env.events.length}`,
    },
    bqa: {
      total: bqaResults.length,
      pass: counts.pass ?? 0,
      passExact: passes.filter((r) => r.hpExact).length,
      passWithinDoubleUlp: passes.filter((r) => !r.hpExact).length,
      unresolved: counts.unresolved ?? 0,
      fail: counts.fail ?? 0,
      passDirect: passes.filter((r) => r.isDirect).length,
      passNonDirect: passes.filter((r) => !r.isDirect).length,
      passLethalHp0: passes.filter((r) => r.replayHpAfter === 0 && r.hpAfter === 0).length,
      hpTolerance: {
        strictHp: !!opts.strictHp,
        scope: 'HP magnitude > 2^53 (binary64 1 ULP); below that exact only',
      },
      breakdown: counts,
      reasons,
      unresolvedEvents: unresolved.map((r) => ({
        seq: r.seq, call_id: r.callId, wl_seq: r.wlSeq, target: r.targetId,
        is_direct: r.isDirect, can_dodge: r.canDodge, observed_returned: r.observedReturned,
        replay_returned: r.replayReturned, reason: r.reason,
      })),
      failures: failures.map((r) => ({
        seq: r.seq, call_id: r.callId, wl_seq: r.wlSeq, target: r.targetId,
        reason: r.reason, replayHpAfter: r.replayHpAfter, hpAfter: r.hpAfter,
      })),
    },
    gaps: [
      '目标 HP 在 1e17 量级（>2^53）超过 binary64 精确整数范围：快照 HP 被量化到 16 的倍数，逐位比较会把恰好 1 ULP 的差值记为失败；默认把这一层单列为 passWithinDoubleUlp，不混同 exact，--strict-hp 可要求逐位相等。低于 2^53 的档仍严格相等。',
      'state.actors[target].attributes 为空：target dodge(stat22)/减伤(stat8/9/49/51/52/53/54/55)/critReduction(stat60) 未记录，回放只能按 0 中性假设',
      'state.actors[target].resources.health.max 为 null：目标 maxHp 未记录，回放由命中前 HP 代理，仅影响非致死分支的 hpRatioCallback（该回调值也未记录）',
      'events.can_dodge 只是形参；returned=false 的条目需要 target.stat(22) 与 Random.value，归档未记录，无法复现闪避',
      'StaticElectricity（+10% 闪电伤害，目标状态）等状态行为走 blv/blu/bma，未闭合；Vulnerable 由快照状态名映射 controller.vulnerable，其余状态层用 identity/no-absorb 中性假设',
      'Enemy.bqq 的 linkedCharacter（+0x1F8）未记录：回放按 dead=false 代理；若 linkedCharacter.dead=true，lethal 结果会回拉 HP=1',
      '命中 level 未归档：沿用 replay-wl 的 manifest.build.level=70；在目标减伤 stat=0 的当前档不影响 bqa 输出',
    ],
    assumptions: {
      targetStats: 'unrecorded target stats = 0; stat7(maxHp) = before-health for hpRatioCallback only',
      statusLayers: 'blv/blu identity; bma no absorption; boa=false; immune=false',
      linkedCharacter: '{dead:false} (observed lethal after-HP=0 implies bqq did not pull HP back to 1)',
      hitLevel: manifest?.build?.level ?? null,
      hpRounding: 'binary64 snapshot HP; passWithinDoubleUlp allows |replay-observed| <= 1 ULP only above 2^53; strict mode disables',
    },
  };
  return { summary, bqaResults, replayResults };
}

function printReport(summary, bqaResults, opts) {
  const L = [];
  L.push(`== ${summary.archive}`);
  L.push(`   wl 基线: 组 ${summary.wlReplay.passedGroups}/${summary.wlReplay.replayedGroups}，轮次 ${summary.wlReplay.rounds}，amount ${summary.wlReplay.amountOk}，crit ${summary.wlReplay.critOk}，damageType ${summary.wlReplay.damageTypeOk}`);
  L.push(`   配对: before/after 快照 ${summary.pairing.beforeSnapshotFound}/${summary.pairing.afterSnapshotFound}，前后序 ${summary.pairing.snapshotPairOrder}，目标读数 ${summary.pairing.targetBeforeFound}/${summary.pairing.targetAfterFound}，observations 唯一 ${summary.pairing.observationUnique}，hp_delta 精确 ${summary.pairing.hpDeltaMatches} / 1-ULP ${summary.pairing.hpDeltaWithinDoubleUlp}，returned↔HP 一致 ${summary.pairing.returnedHpConsistent}`);
  L.push(`   bqa 实跑（中性目标属性假设${summary.bqa.hpTolerance.strictHp ? '；--strict-hp' : ''}）: 总 ${summary.bqa.total}，通过 ${summary.bqa.pass}（exact ${summary.bqa.passExact} + 1-ULP ${summary.bqa.passWithinDoubleUlp}；直接 ${summary.bqa.passDirect} / 非直接 ${summary.bqa.passNonDirect}，致死 HP=0 ${summary.bqa.passLethalHp0}），未决 ${summary.bqa.unresolved}，失败 ${summary.bqa.fail}`);
  for (const [reason, n] of Object.entries(summary.bqa.reasons)) L.push(`     未决/失败原因 ×${n}: ${reason}`);
  if (opts.verbose) {
    for (const r of summary.bqa.unresolvedEvents) {
      L.push(`     未决: seq=${r.seq} call=${r.call_id} wl_seq=${r.wl_seq} target=${r.target} isDirect=${r.is_direct} canDodge=${r.can_dodge} observed=${r.observed_returned} replay=${r.replay_returned}`);
    }
    for (const r of summary.bqa.failures) {
      L.push(`     失败: seq=${r.seq} call=${r.call_id} wl_seq=${r.wl_seq} target=${r.target} ${r.reason}`);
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
    const { summary, bqaResults } = runArchive(dir, opts);
    reports.push(summary);
    if (summary.bqa.fail > 0 || summary.wlReplay.failedGroups > 0) anyFail = true;
    if (!opts.json) { printReport(summary, bqaResults, opts); console.log(''); }
  }
  if (opts.json) console.log(JSON.stringify(reports.length === 1 ? reports[0] : reports, null, 2));
  process.exit(anyFail ? 1 : 0);
}

main();
