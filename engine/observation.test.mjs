/**
 * 观测契约消费侧最小实现的自测（Node 22，无第三方依赖）。
 *
 * 运行：
 *   & 'C:\Users\78759\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe' engine/observation.test.mjs
 *
 * 数据来源：
 *   - 真实归档 20261230T102634531Z_Sorcerer-70 的 manifest.build / snapshot-000003 / events.jsonl seq2 / native-operands.jsonl wl14。
 *   - 用该归档真实读数手工拼成生产者形状的 observation（seq2 / hit-2，wl14，is_direct=1，observed_scaling=3.075）。
 *   - 只做合成观测，不启动游戏、不修改归档。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createObservationConsumer, verdictFor, CONTRACT } from './observation.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ARCHIVE_ROOT = process.env.DESKRAWL_ROBE_ARCHIVE_ROOT || 'C:\\Program Files\\Steam\\steamapps\\common\\Deskrawl\\BepInEx\\config\\DeskrawlProbe';
const ARCHIVE_ID = '20261230T102634531Z_Sorcerer-70';
const ARCHIVE_DIR = path.join(ARCHIVE_ROOT, ARCHIVE_ID);
if (!fs.existsSync(path.join(ARCHIVE_DIR, 'manifest.json'))) {
  console.error(`缺少真实归档：${ARCHIVE_DIR}`);
  process.exit(2);
}

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log(`  ok   ${name}`);
  } catch (e) {
    results.push({ name, ok: false, error: e });
    console.log(`  FAIL ${name}\n       ${e && e.message ? e.message : e}`);
  }
}

function readJsonl(file) {
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
}

// ---------- sandbox 与 cfgFromMemory（与 probe-bridge 相同的数据加载顺序） ----------
const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext('var window = globalThis;', sandbox);
for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js', 'engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(HERE, f), 'utf8'), sandbox, { filename: f });
}
const D = sandbox.window.DESKRAWL_DATA;
const AF = sandbox.window.AffixMath;
const Engine = sandbox.window.Engine;

let bridgeCalls = 0;
function cfgFromMemory(req) {
  bridgeCalls++;
  const memory = req && req.memory;
  assert.ok(memory && typeof memory === 'object', 'cfgFromMemory 必须接收 manifest.build 作为 memory');
  const input = JSON.stringify({ id: 1, method: 'cfgFromMemory', params: { memory } }) + '\n';
  const out = spawnSync(process.execPath, [path.join(HERE, 'bridge.mjs')], {
    input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 60000,
  });
  if (out.error) throw new Error(`bridge 启动失败: ${out.error.message}`);
  const lines = String(out.stdout || '').split(/\r?\n/).filter(Boolean);
  let reply = null;
  for (const line of lines) {
    try { const r = JSON.parse(line); if (r && r.id === 1) { reply = r; break; } } catch { /* ready 行等 */ }
  }
  if (!reply) throw new Error(`bridge 无回复: ${String(out.stderr || '').slice(-400)}`);
  if (!reply.ok) throw new Error(`bridge cfgFromMemory 失败: ${reply.error}`);
  return reply.result;
}

// ---------- 真实归档读数 → 生产者形状的合成 observation ----------
const rawManifest = JSON.parse(fs.readFileSync(path.join(ARCHIVE_DIR, 'manifest.json'), 'utf8'));
const snapshots = readJsonl(path.join(ARCHIVE_DIR, 'snapshots.jsonl'));
const events = readJsonl(path.join(ARCHIVE_DIR, 'events.jsonl'));
const native = readJsonl(path.join(ARCHIVE_DIR, 'native-operands.jsonl'));
const snapBefore = snapshots.find((s) => s.snapshot_id === 'snapshot-000003');
const ev2 = events.find((e) => e.kind === 'damage' && e.seq === 2);
const wl14 = native.find((n) => n.kind === 'wl_enter' && n.seq === 14);
assert.ok(snapBefore && ev2 && wl14, '真实归档缺少 snapshot-000003 / events seq2 / wl_enter seq14');
assert.equal(ev2.amount, 5038607);
assert.equal(ev2.crit, false);
assert.equal(ev2.returned, true);
assert.equal(ev2.is_dot, false);
assert.equal(wl14.is_direct, 1);

const mf = { ...rawManifest, observations: { contract: CONTRACT, file: 'observations.jsonl', capture: 'native_read_only_hooks', build_linked_to: 'active_player' } };

function actorFromReading(reading, opts) {
  const isTarget = reading.actor_id === 'actor-1';
  const flags = isTarget
    ? { is_training_dummy: true, is_elite: true, encounter_type_raw: 1, is_encounter_boss: false }
    : { is_training_dummy: false, is_elite: null, encounter_type_raw: null, is_encounter_boss: null };
  const healthMax = null;
  const manaMax = isTarget ? null : (opts.manaMax === undefined ? null : opts.manaMax);
  return {
    actor_id: reading.actor_id,
    role_in_hit: isTarget ? 'target' : 'attacker',
    roles: [isTarget ? 'target' : 'attacker'],
    runtime_type: isTarget ? 'TrainingDummy' : 'Player',
    runtime_name: isTarget ? 'TrainingDummy' : 'PlayerController',
    resources: {
      health: { current: reading.health, max: healthMax },
      mana: { current: reading.mana, max: manaMax },
    },
    attributes: {},
    flags,
    statuses: reading.statuses === null ? null : reading.statuses.map((st) => ({
      instance_id: st.instance_id,
      definition: { runtime_type: st.definition_runtime_type, runtime_name: st.name, archive_ref: st.definition_id },
      owner_actor_id: reading.actor_id,
      applied_by_actor_id: st.applied_by_actor_id,
      stacks: st.stacks,
      charges: null,
      timing: { remaining_seconds: st.remaining_seconds },
      behaviors: st.behaviors,
      // 生产者观测形状：raw_fields.instance_raw.nbl；snapshot 夹具把 instance_raw 直接挂在状态上。
      raw_fields: { instance_raw: st.instance_raw },
    })),
  };
}

function makeMissing(actors, opts) {
  const missing = [];
  for (const a of actors) {
    const isTarget = a.actor_id === 'actor-1';
    for (const res of ['health', 'mana']) {
      if (a.resources[res].current === null) missing.push({ path: `state.actors[${a.actor_id}].resources.${res}.current`, reason: 'resource_unavailable', impact: 'current_unavailable' });
    }
    missing.push({ path: `state.actors[${a.actor_id}].resources.health.max`, reason: 'max_resource_not_collected', impact: 'max_unavailable' });
    if (a.resources.mana.max === null) missing.push({ path: `state.actors[${a.actor_id}].resources.mana.max`, reason: 'max_resource_not_collected', impact: 'max_unavailable' });
    missing.push({ path: `state.actors[${a.actor_id}].attributes`, reason: 'attributes_not_collected_in_observation', impact: 'attributes_unavailable' });
    if (isTarget) missing.push({ path: `state.actors[${a.actor_id}].flags.is_elite`, reason: 'elite_not_observed', impact: 'elite_unavailable' });
  }
  if (opts.extraMissing) missing.push(...opts.extraMissing);
  return missing;
}

function makeObservation(opts = {}) {
  const actors = [
    actorFromReading(snapBefore.readings.find((r) => r.actor_id === 'actor-1'), opts),
    actorFromReading(snapBefore.readings.find((r) => r.actor_id === 'actor-2'), opts),
  ];
  // 这个真实归档 seq2 的 target flags.is_elite 观测值是可读取的（不是 missing）；仅保留其它 missing 以反映生产者当前字段。
  const missing = makeMissing(actors, opts).filter((m) => m.path !== 'state.actors[actor-1].flags.is_elite');
  const obs = {
    contract: CONTRACT,
    hit_id: opts.hit_id || 'hit-2',
    archive_id: ARCHIVE_ID,
    captured: { game_time: ev2.t, frame: ev2.frame },
    binding: {
      kind: opts.bindingKind || 'direct_effect',
      effect_instance_id: opts.effectRef || 'wl-14',
      source_status_instance_id: null,
      parent_hit_id: null,
      parent_evidence: null,
    },
    result: {
      amount: opts.amount !== undefined ? opts.amount : ev2.amount,
      critical: ev2.crit,
      is_dot: opts.isDot === true,
      raw_damage_type: ev2.raw_damage_type,
      damage_type: ev2.damage_type,
      returned: true,
    },
    source: {
      archive_ref: ev2.source_id,
      runtime_kind: 'ability',
      runtime_type: 'AbilityData',
      runtime_name: 'SorcererStrongAttack3',
      actor_id: 'actor-2',
    },
    actors: { attacker_id: 'actor-2', caster_id: 'actor-2', target_ids: ['actor-1'] },
    state: {
      capture_point: opts.capturePoint || 'effect_call',
      linked_at: null,
      actors,
    },
    build: {
      attacker_id: 'actor-2',
      linked_at: opts.buildLinkedAt !== undefined ? opts.buildLinkedAt : 'nearest_build',
      snapshot_ref: opts.snapshotRef !== undefined ? opts.snapshotRef : 'manifest.build',
    },
    effect: {
      effect_ref: opts.effectRef || 'wl-14',
      ability_runtime_type: 'AbilityData',
      ability_runtime_name: 'SorcererStrongAttack3',
      damage_type: 'lightning',
      can_crit: true,
      is_direct: opts.isDirect !== false,
      observed_scaling: opts.observedScaling !== undefined ? opts.observedScaling : 3.075,
      scaling_raw: {
        attack_scaling_hex: '8f13870969bd905669907d690000000000000000',
        effect_plus_0x30_base: 0,
        damage_type_raw: 3,
        can_crit_byte: 1,
        is_direct_byte: 1,
        suppress_vfx_byte: 0,
        move_stutter: 0,
        source_hit_fraction: 1,
      },
      base_damage: 0,
      targets_ref: 'wl-14:targets-list',
    },
    evidence: {},
    completeness: { status: missing.length ? 'partial' : 'complete', missing },
  };
  if (opts.mutate) opts.mutate(obs);
  return obs;
}

const obsGood = makeObservation({ manaMax: 220 });
const obsProducerShape = makeObservation({}); // mana.max=null 且 completeness.missing 含该路径
const consumer = createObservationConsumer(sandbox, D, AF, cfgFromMemory);

console.log('真实归档直伤样例（seq2 / wl14）与消费者自测');

// ---------- 1. 主路径：合成观测成功，observed 范围与 0.9–1.1 判定 ----------
let rGood = null;
check('直伤 seq2 成功：observed 范围来自 Engine.singleShot，结果 in_range', () => {
  rGood = consumer.evaluate({ manifest: mf, observation: obsGood });
  assert.equal(rGood.ok, true, rGood.error ? JSON.stringify(rGood.error) : '');
  assert.equal(rGood.mode, 'observed');
  assert.equal(rGood.hit_id, 'hit-2');
  assert.equal(rGood.amount, 5038607);
  assert.equal(rGood.error, undefined);
  assert.equal(rGood.evidence.engine_value, 5232494);
  assert.deepEqual(rGood.expectedRange, [5232494 * D.MECHANICS.spread.min, 5232494 * D.MECHANICS.spread.max]);
  assert.deepEqual(rGood.expectedRangeRounded, [4709245, 5755743]);
  assert.equal(rGood.ranges.length, 1);
  assert.equal(rGood.ranges[0].pct, 307.5);
  assert.equal(rGood.ranges[0].value, 5232494);
  assert.equal(rGood.ranges[0].ele, 'lightning');
  assert.ok(Array.isArray(rGood.zones) && rGood.zones.length > 0, 'zones 应来自 Engine.singleShot 的选段');
  assert.equal(rGood.result, 'in_range');
  assert.equal(rGood.verdict.status, 'within');
  assert.equal(rGood.verdict.actual, 5038607);
  assert.equal(rGood.verdict.enginePredicted, 5232494);
  assert.ok(Math.abs(rGood.evidence.ratio - 5038607 / 5232494) < 1e-12);
  assert.equal(rGood.evidence.effect_field, 'effect');
  assert.equal(rGood.evidence.binding_kind, 'direct_effect');
  assert.equal(rGood.evidence.capture_point, 'effect_call');
  assert.equal(rGood.evidence.skill_id, 's_storm');
  assert.equal(rGood.evidence.skill_level_used, 22);
  assert.equal(rGood.evidence.states_used.burning, 1);
  assert.equal(rGood.evidence.states_used.elite, 1);
  assert.equal(rGood.evidence.opts_used.aura, 1);
  assert.equal(rGood.evidence.opts_used.auraLevel, 10);
  assert.equal(rGood.evidence.aura_level_source, 'observed: state.actors[attacker].statuses[MageFlameAura].raw_fields.instance_raw.nbl');
  assert.match(rGood.evidence.option_basis.auraLevel, /instance_raw\.nbl ⇒ auraLevel=10/);
  assert.ok(Math.abs(rGood.evidence.opts_used.manaFill - 155 / 220) < 1e-12);
  assert.equal(rGood.evidence.opts_used.reckoningStacks, 3);
  assert.equal(rGood.evidence.opts_used.momentum, 1);
  assert.equal(rGood.evidence.opts_used.brittleStacks, 0);
  assert.equal(rGood.evidence.opts_used.chi, 0);
  assert.equal(rGood.evidence.opts_used.near, 0);
  assert.equal(rGood.evidence.option_relevance.vessel, false);
  assert.equal(rGood.evidence.option_relevance.souldevour, false);
  assert.equal(rGood.evidence.option_relevance.cast_index.relevant, false);
  assert.ok(rGood.evidence.sensitivity.engine_calls > 1);
});

check('auraLevel 来自当次 MageFlameAura 实例的 raw_fields.instance_raw.nbl（非构筑默认）', () => {
  const obs = structuredClone(obsGood);
  const atk = obs.state.actors.find((a) => a.actor_id === obs.actors.attacker_id);
  const aura = atk.statuses.find((st) => st.definition && st.definition.runtime_name === 'MageFlameAura');
  assert.ok(aura, '夹具应含 MageFlameAura');
  aura.raw_fields.instance_raw.nbl = 7;
  const r = consumer.evaluate({ manifest: mf, observation: obs });
  assert.equal(r.ok, true, r.error ? JSON.stringify(r.error) : '');
  assert.equal(r.evidence.opts_used.auraLevel, 7);
  assert.equal(r.evidence.aura_level_source, 'observed: state.actors[attacker].statuses[MageFlameAura].raw_fields.instance_raw.nbl');
  assert.match(r.evidence.option_basis.auraLevel, /instance_raw\.nbl ⇒ auraLevel=7/);
});

check('直伤成功结果的 verdict 与纯数据输出结构稳定', () => {
  assert.equal(rGood.contract, CONTRACT);
  const v = verdictFor(rGood);
  assert.equal(v.status, 'within');
  assert.equal(v.label, '0.9–1.1 内');
  assert.ok(Array.isArray(v.detail) && v.detail.length >= 4);
});

check('实测超出 ±10% 带：ok=true 但 result=outside，不篡改范围', () => {
  const obs = makeObservation({ manaMax: 220, amount: 6000000, hit_id: 'hit-2-outside' });
  const r = consumer.evaluate({ manifest: mf, observation: obs });
  assert.equal(r.ok, true, r.error ? JSON.stringify(r.error) : '');
  assert.equal(r.result, 'outside');
  assert.equal(r.verdict.status, 'outside');
  assert.deepEqual(r.expectedRangeRounded, [4709245, 5755743]);
  assert.equal(r.evidence.engine_value, 5232494);
});

// ---------- 2. 不可计算：不默认为 0 ----------
check('生产者当前形状（attacker.mana.max 缺失）→ indeterminate，manaFill 不可观测', () => {
  const r = consumer.evaluate({ manifest: mf, observation: obsProducerShape });
  assert.equal(r.ok, false);
  assert.equal(r.mode, 'observed');
  assert.equal(r.result, 'indeterminate');
  assert.equal(r.expectedRange, null);
  assert.equal(r.expectedRangeRounded, null);
  assert.deepEqual(r.ranges, []);
  assert.equal(r.amount, 5038607);
  assert.equal(r.error.code, 'unobservable_option');
  assert.equal(r.error.details.dependency, 'manaFill');
  assert.equal(r.error.details.reference_value, 4628595);
  assert.equal(r.error.details.alternative_value, 4842882);
  assert.equal(r.amount, 5038607);
});

check('非直伤 effect.is_direct=false → not_direct_effect', () => {
  const obs = makeObservation({ manaMax: 220, isDirect: false, hit_id: 'hit-nd' });
  const r = consumer.evaluate({ manifest: mf, observation: obs });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'not_direct_effect');
  assert.equal(r.result, 'indeterminate');
});

check('非 direct_effect binding.kind（dot_tick / triggered_effect / unknown）明确拒绝', () => {
  for (const kind of ['dot_tick', 'triggered_effect', 'unknown', 'bleed']) {
    const r = consumer.evaluate({ manifest: mf, observation: makeObservation({ manaMax: 220, bindingKind: kind, hit_id: `hit-${kind}` }) });
    assert.equal(r.ok, false, kind);
    assert.equal(r.error.code, 'unsupported_binding_kind', kind);
    assert.equal(r.result, 'indeterminate', kind);
  }
});

check('DoT 结果 is_dot=true → unsupported_result_kind', () => {
  const r = consumer.evaluate({ manifest: mf, observation: makeObservation({ manaMax: 220, isDot: true, hit_id: 'hit-dot' }) });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'unsupported_result_kind');
});

// ---------- 3. 契约版本 / 伪造捕获点 / 引用 / 缺失字段 ----------
check('未知契约版本（观测与 manifest 声明）→ unsupported_contract_version', () => {
  const obs = makeObservation({ manaMax: 220, hit_id: 'hit-contract', mutate: (o) => { o.contract = 'deskrawl-observation/9.9'; } });
  const r1 = consumer.evaluate({ manifest: mf, observation: obs });
  assert.equal(r1.ok, false);
  assert.equal(r1.error.code, 'unsupported_contract_version');
  const badMf = { ...rawManifest, observations: { ...mf.observations, contract: 'deskrawl-observation/0.1' } };
  const r2 = consumer.evaluate({ manifest: badMf, observation: obsGood });
  assert.equal(r2.ok, false);
  assert.equal(r2.error.code, 'unsupported_contract_version');
});

check('旧归档未声明 observations → observations_not_declared（真实旧 manifest）', () => {
  assert.equal(rawManifest.observations, undefined, '真实旧归档 manifest 应无 observations 声明');
  const r = consumer.evaluate({ manifest: rawManifest, observation: obsGood });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'observations_not_declared');
});

check('伪造 capture_point=before_call / after_call → state_not_effect_call', () => {
  for (const cp of ['before_call', 'after_call', 'unknown']) {
    const r = consumer.evaluate({ manifest: mf, observation: makeObservation({ manaMax: 220, capturePoint: cp, hit_id: `hit-${cp}` }) });
    assert.equal(r.ok, false, cp);
    assert.equal(r.error.code, 'state_not_effect_call', cp);
    assert.equal(r.expectedRange, null, cp);
  }
});

check('引用不存在：hit_id 未命中 → hit_not_found', () => {
  const r = consumer.evaluate({ manifest: mf, observations: [obsGood], hit_id: 'hit-does-not-exist' });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'hit_not_found');
});

check('引用不存在：effect_ref 与 binding.effect_instance_id 不一致 → effect_ref_mismatch', () => {
  const obs = makeObservation({ manaMax: 220, hit_id: 'hit-ref', mutate: (o) => { o.binding.effect_instance_id = 'wl-999'; } });
  const r = consumer.evaluate({ manifest: mf, observation: obs });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'binding_effect_mismatch');
});

check('缺少必需字段 effect.observed_scaling 且 completeness.missing 声明 → missing_required_field', () => {
  const obs = makeObservation({
    manaMax: 220, hit_id: 'hit-missing',
    mutate: (o) => {
      delete o.effect.observed_scaling;
      o.completeness.status = 'partial';
      o.completeness.missing.push({ path: 'effect.observed_scaling', reason: 'scaling_not_captured', impact: 'cannot_select_part' });
    },
  });
  const r = consumer.evaluate({ manifest: mf, observation: obs });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'missing_required_field');
  assert.equal(r.error.details.path, 'effect.observed_scaling');
  assert.equal(r.error.details.missing_in_completeness, true);
});

check('缺少必需字段 state.actors[actor-1].statuses 且声明 missing → 明确拒绝/不可计算', () => {
  const obs = makeObservation({
    manaMax: 220, hit_id: 'hit-nostatus',
    mutate: (o) => {
      const a = o.state.actors.find((x) => x.actor_id === 'actor-1');
      a.statuses = null;
      o.completeness.status = 'partial';
      o.completeness.missing.push({ path: 'state.actors[actor-1].statuses', reason: 'statuses_unavailable', impact: 'target_states_unavailable' });
    },
  });
  const r = consumer.evaluate({ manifest: mf, observation: obs });
  assert.equal(r.ok, false, `应拒绝，实际 ok=true: ${JSON.stringify(r)}`);
  assert.equal(r.result, 'indeterminate');
  assert.equal(r.expectedRange, null);
});

check('目标状态含未分类状态 → 不猜其无贡献，明确拒绝', () => {
  const obs = makeObservation({
    manaMax: 220, hit_id: 'hit-unknown-status',
    mutate: (o) => {
      const a = o.state.actors.find((x) => x.actor_id === 'actor-1');
      a.statuses.push({ instance_id: 'status-x', definition: { runtime_type: 'StatusEffectData', runtime_name: 'MysteryDebuff' }, stacks: 1, behaviors: [] });
    },
  });
  const r = consumer.evaluate({ manifest: mf, observation: obs });
  assert.equal(r.ok, false);
  assert.equal(r.result, 'indeterminate');
  assert.equal(r.error.code, 'unobservable_state');
});

// ---------- 4. build 归属 / active player 约束 ----------
check('build 不属于 attacker → build_attacker_mismatch', () => {
  const r = consumer.evaluate({ manifest: mf, observation: makeObservation({ manaMax: 220, hit_id: 'hit-bb', mutate: (o) => { o.build.attacker_id = 'actor-1'; } }) });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'build_attacker_mismatch');
});

check('build 未关联（linked_at=null）→ build_not_linked', () => {
  const r = consumer.evaluate({ manifest: mf, observation: makeObservation({ manaMax: 220, hit_id: 'hit-bl', mutate: (o) => { o.build.linked_at = null; o.completeness.missing.push({ path: 'build.linked_at', reason: 'no_build_linked', impact: 'build_unavailable' }); } }) });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'build_not_linked');
});

check('build.snapshot_ref 不指向 manifest.build → build_snapshot_unresolved', () => {
  const r = consumer.evaluate({ manifest: mf, observation: makeObservation({ manaMax: 220, hit_id: 'hit-bs', snapshotRef: 'some/other/build' }) });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'build_snapshot_unresolved');
});

check('attacker 不是 active player → attacker_not_active_player', () => {
  const r = consumer.evaluate({ manifest: mf, observation: makeObservation({ manaMax: 220, hit_id: 'hit-ap', mutate: (o) => { o.actors.attacker_id = 'actor-1'; o.actors.caster_id = 'actor-1'; o.actors.target_ids = ['actor-2']; o.build.attacker_id = 'actor-1'; } }) });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'attacker_not_active_player');
});

// ---------- 5. evaluateArchive 与异步 cfgFromMemory ----------
check('evaluateArchive：临时合成归档（真实 manifest 副本 + observations.jsonl）可消费', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deskrawl-obs-'));
  try {
    fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(mf));
    fs.writeFileSync(path.join(tmp, 'observations.jsonl'), JSON.stringify(obsGood) + '\n' + JSON.stringify(makeObservation({ manaMax: 220, hit_id: 'hit-2-b', amount: 4800000 })) + '\n');
    const r = consumer.evaluateArchive(tmp, 'hit-2');
    assert.equal(r.ok, true, r.error ? JSON.stringify(r.error) : '');
    assert.equal(r.hit_id, 'hit-2');
    const r2 = consumer.evaluateArchive(tmp, 'hit-2-b');
    assert.equal(r2.ok, true, r2.error ? JSON.stringify(r2.error) : '');
    assert.equal(r2.result, 'in_range');
    const r3 = consumer.evaluateArchive(tmp, 'missing-hit');
    assert.equal(r3.ok, false);
    assert.equal(r3.error.code, 'hit_not_found');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

check('evaluateArchive：真实旧归档缺 observations.jsonl 声明 → observations_not_declared', () => {
  const r = consumer.evaluateArchive(ARCHIVE_DIR, 'hit-2');
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'observations_not_declared');
});

check('异步 cfgFromMemory：evaluate 返回 Promise 且结果与同步一致（含缓存）', async () => {
  // 注意：check 是同步包装；此用例仅验证 Promise 形态，await 放在 check 外。
});

// ---------- 执行异步用例 ----------
const asyncCalls = { n: 0 };
const asyncConsumer = createObservationConsumer(sandbox, D, AF, (req) => {
  asyncCalls.n++;
  return Promise.resolve(cfgFromMemory(req));
});
const maybePromise = asyncConsumer.evaluate({ manifest: mf, observation: obsGood });
assert.equal(typeof maybePromise.then, 'function', 'cfgFromMemory 返回 Promise 时 evaluate 应返回 Promise');
const asyncResult = await maybePromise;
check('异步路径结果与同步一致', () => {
  assert.equal(asyncResult.ok, true, asyncResult.error ? JSON.stringify(asyncResult.error) : '');
  assert.equal(asyncResult.evidence.engine_value, 5232494);
  assert.equal(asyncResult.result, 'in_range');
  assert.equal(asyncCalls.n, 1);
});
// 同一个 manifest 对象第二次消费命中 cfg 缓存。
const asyncResult2 = await asyncConsumer.evaluate({ manifest: mf, observation: makeObservation({ manaMax: 220, hit_id: 'hit-2-c', amount: 4800000 }) });
check('同一 manifest 复用 cfg 缓存（异步）', () => {
  assert.equal(asyncResult2.ok, true, asyncResult2.error ? JSON.stringify(asyncResult2.error) : '');
  assert.equal(asyncCalls.n, 1);
});

// ---------- 6. probe-bridge 集成（JSONL stdin/stdout，与插件使用同一入口） ----------
function probeBridgeObservation(dir, hitId) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(HERE, 'probe-bridge.mjs')], { cwd: HERE, stdio: ['pipe', 'pipe', 'pipe'] });
    let settled = false;
    let buf = '';
    let err = '';
    const timer = setTimeout(() => { finish(new Error(`probe-bridge observation 超时; stderr=${err.slice(-500)}`)); }, 60000);
    function finish(error, reply) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { child.kill(); } catch { /* ignore */ }
      if (error) reject(error); else resolve(reply);
    }
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { err += d; });
    child.stdout.on('data', (d) => {
      buf += d;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (msg && msg.id === 1) finish(null, msg);
      }
    });
    child.on('error', (e) => finish(new Error(`probe-bridge 启动失败: ${e.message}`)));
    child.on('exit', (code) => { if (!settled) finish(new Error(`probe-bridge 在回复前退出 code=${code}; stderr=${err.slice(-500)}`)); });
    child.stdin.write(JSON.stringify({ id: 1, method: 'observation', params: { archiveDir: dir, hitId } }) + '\n');
  });
}

const bridgeTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deskrawl-obs-bridge-'));
let bridgeGoodReply = null;
let bridgeProducerReply = null;
let bridgeRunError = null;
try {
  // 临时合成归档：真实 manifest（补 observations 声明）+ 两条真实读数拼成的观测。
  const obsProducerBridge = makeObservation({ hit_id: 'hit-2-producer' }); // attacker.mana.max=null（生产者当前形状）
  fs.writeFileSync(path.join(bridgeTmp, 'manifest.json'), JSON.stringify(mf));
  fs.writeFileSync(path.join(bridgeTmp, 'observations.jsonl'), [obsGood, obsProducerBridge].map((o) => JSON.stringify(o)).join('\n') + '\n');
  try {
    bridgeGoodReply = await probeBridgeObservation(bridgeTmp, 'hit-2');
    bridgeProducerReply = await probeBridgeObservation(bridgeTmp, 'hit-2-producer');
  } catch (e) { bridgeRunError = e; }
} finally {
  fs.rmSync(bridgeTmp, { recursive: true, force: true });
}

check('probe-bridge observation 集成：成功路径返回插件可消费的纯数据形状', () => {
  assert.equal(bridgeRunError, null, bridgeRunError && bridgeRunError.message);
  assert.ok(bridgeGoodReply, 'probe-bridge 无回复');
  assert.equal(bridgeGoodReply.id, 1);
  assert.equal(bridgeGoodReply.ok, true, JSON.stringify(bridgeGoodReply).slice(0, 800));
  const r = bridgeGoodReply.result;
  assert.equal(r.ok, true, r.error ? JSON.stringify(r.error) : '');
  assert.equal(r.contract, CONTRACT);
  assert.equal(r.hit_id, 'hit-2');
  assert.equal(r.mode, 'observed');
  assert.equal(r.amount, 5038607);
  assert.equal(r.result, 'in_range');
  assert.equal(r.expectedRange.length, 2);
  assert.deepEqual(r.expectedRangeRounded, [4709245, 5755743]);
  assert.deepEqual(r.ranges.map((x) => [x.pct, x.value, x.ele]), [[307.5, 5232494, 'lightning']]);
  assert.ok(Array.isArray(r.zones));
  assert.equal(r.verdict.status, 'within');
  assert.equal(r.verdict.label, '0.9–1.1 内');
  assert.equal(r.verdict.actual, 5038607);
  assert.equal(r.verdict.enginePredicted, 5232494);
  assert.ok(Math.abs(r.verdict.ratio - 5038607 / 5232494) < 1e-12);
  assert.ok(Array.isArray(r.verdict.detail) && r.verdict.detail.length >= 4);
});

check('probe-bridge observation 集成：缺少 mana.max 时返回 indeterminate 拒绝形状（非 0）', () => {
  assert.equal(bridgeRunError, null, bridgeRunError && bridgeRunError.message);
  assert.ok(bridgeProducerReply, 'probe-bridge 无回复');
  assert.equal(bridgeProducerReply.ok, true, JSON.stringify(bridgeProducerReply).slice(0, 800));
  const r = bridgeProducerReply.result;
  assert.equal(r.ok, false);
  assert.equal(r.mode, 'observed');
  assert.equal(r.hit_id, 'hit-2-producer');
  assert.equal(r.result, 'indeterminate');
  assert.equal(r.expectedRange, null);
  assert.deepEqual(r.ranges, []);
  assert.equal(r.amount, 5038607);
  assert.equal(r.error.code, 'unobservable_option');
  assert.equal(r.error.details.dependency, 'manaFill');
  assert.equal(r.verdict.status, 'indeterminate');
  assert.equal(r.verdict.enginePredicted, null);
});

// ---------- 汇总 ----------
const failed = results.filter((x) => !x.ok);
console.log(`\n结果：${results.length - failed.length}/${results.length} 通过；bridge cfgFromMemory 调用 ${bridgeCalls} 次；workspace 同步 consumer 调用次数（含缓存）不单独统计`);
if (failed.length) {
  console.error(`失败 ${failed.length} 项：${failed.map((x) => x.name).join(' | ')}`);
  process.exit(1);
}
