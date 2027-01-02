/**
 * 观测契约（deskrawl-observation/1.0）的消费侧最小实现。
 *
 * 定位：
 *  - 只消费归档里的 obs（manifest.observations / observations.jsonl + manifest.build）。
 *  - 绝不 import / 调用生产者（DeskrawlProbe）代码；引擎只在本进程 sandbox 里跑。
 *  - 不使用旧 probe.mjs 的 inferTargetStates / maxScaling 选段 / skillLevels 反推技能等级。
 *  - 直伤只接受 binding.kind === "direct_effect" 且 effect.is_direct === true；
 *    另接受由独立 wl effect 绑定、IsDirect=false 的 "non_direct_effect"，但它只能匹配
 *    Engine.singleShot 明确标为 ball 的已建模段（当前为唤雷者六件套的闪电球脉冲）。
 *    不把未知的非直伤路径混进直伤，也不凭倍率猜段；dot_tick / triggered_effect /
 *    unknown 等没有相应证据的 kind 明确拒绝，不默认 0。
 *  - 缺失依赖（state/option）不猜：凡是无法从 effect_call 当次原始读数确定、又会影响
 *    Engine.singleShot 结果的输入，一律返回 ok:false + result:"indeterminate"。
 *
 * 契约版本：deskrawl-observation/1.0。范围来自 Engine.singleShot(cfg, skillId, opts)
 * 实际返回的 hz.parts[].value；倍率来自同一返回的 hz.parts[].pct。±10% 的 min/max
 * 取自 D.MECHANICS.spread（不硬编码）；分段取整规则与 engine/hit-compare.mjs 一致。
 */
import fs from 'node:fs';
import path from 'node:path';
import { ABILITY_MAP } from './ability-map.mjs';
import { buildProbeEnr } from './probe.mjs';
import { buildTriggerView, buildZoneBreakdown } from './zone-breakdown.mjs';

export const CONTRACT = 'deskrawl-observation/1.0';
export const OBSERVATIONS_FILE = 'observations.jsonl';
export const SUPPORTED_BINDING_KINDS = Object.freeze(['direct_effect', 'non_direct_effect', 'dot_tick', 'triggered_effect']);
const SAFE_BEHAVIOR_TYPES = Object.freeze(new Set(['ImmuneBehavior', 'DialogueBehavior', 'CCDiminishBehavior', 'ImmobilizedBehavior']));
export const SCALING_TOLERANCE = 1e-4;

/** 目标状态 runtime_name → 引擎 states 键（精确白名单；不做正则近似）。 */
const TARGET_STATE_BY_STATUS = Object.freeze({
  Burn: 'burning',
  Vulnerable: 'vulnerable',
  Bleeding: 'bleeding',
  HunterPoison: 'poisoned',
});
const TARGET_ELECTRO_STATUS = 'StaticElectricity';
const TARGET_BRITTLE_STATUS = 'Brittle';
/** 已确认对引擎 states 没有贡献的目标状态（仅用于判断“缺席类状态”可确认）。 */
const TARGET_SAFE_STATUSES = Object.freeze(new Set(['BossTenacity']));
const TARGET_STATE_KEYS = Object.freeze(['burning', 'vulnerable', 'bleeding', 'poisoned']);

const BUILD_LINKED_AT = Object.freeze(['nearest_build', 'captured_build']);
const PLAYER_STATUS_KEYS = Object.freeze({
  AncientReckoning: 'reckoningStacks',
  MageFlameAura: 'aura',
  SorcererTalent40: 'momentum',
  LegendaryBelt3: 'potionBuff',
});

function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function isThenable(v) { return v !== null && (typeof v === 'object' || typeof v === 'function') && typeof v.then === 'function'; }
function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

function makeReject(code, message, details, extra) {
  const e = extra || {};
  const out = {
    ok: false,
    contract: e.contract !== undefined ? e.contract : CONTRACT,
    hit_id: e.hit_id !== undefined ? e.hit_id : null,
    mode: 'observed',
    amount: Number.isInteger(e.amount) ? e.amount : null,
    expectedRange: null,
    expectedRangeRounded: null,
    ranges: [],
    zones: [],
    result: 'indeterminate',
    error: { code, message },
    evidence: e.evidence || {},
  };
  if (details !== undefined) out.error.details = details;
  out.verdict = verdictFor(out);
  return out;
}

const VERDICT_LABELS = Object.freeze({
  not_applicable: '不适用：这一发未生效或不属于玩家输出',
  dot_status_instance_missing: '不可计算：DoT 来源状态实例不在当次目标状态中',
  dot_behavior_missing: '不可计算：DoT 状态实例没有 DamageOverTimeBehavior',
  dot_tick_base_missing: '不可计算：DoT 状态实例缺 tick_base（不能用技能表理论值替代）',
  unsupported_binding_kind: '不支持：仅直伤及已建模的非直伤效果',
  unsupported_result_kind: '不支持：非直伤结果',
  not_direct_effect: '不支持：effect.is_direct=false',
  non_direct_effect_mismatch: '拒绝：non_direct_effect 却标记 effect.is_direct=true',
  unsupported_non_direct_effect: '不可计算：非直伤效果没有对应的已建模段',
  state_not_effect_call: '拒绝：状态不是 effect_call',
  missing_required_field: '不可计算：缺少必需观测字段',
  unobservable_state: '不可计算：状态无法由当次原始读数确定',
  unobservable_option: '不可计算：动态输入无法由当次原始读数确定',
  unobservable_critical: '不可计算：暴击结果未知',
  unobservable_dependency: '不可计算：未知输入会改变引擎结果',
  unsupported_contract_version: '拒绝：未知契约版本',
  observations_not_declared: '拒绝：归档未声明观测契约',
  archive_id_mismatch: '拒绝：归档标识不一致',
  build_not_linked: '拒绝：命中未关联到 active player 的原始 build',
  build_snapshot_unresolved: '拒绝：构筑快照无法解析到 manifest.build',
  attacker_not_active_player: '拒绝：攻击者不是 active player',
  unsupported_source_kind: '不支持：非技能直伤来源',
  unsupported_ability: '不支持：技能未在已确认映射表中',
  unsupported_source_ability: '不支持：来源技能未在已确认映射表中',
  source_ability_mismatch: '拒绝：来源技能与效果技能不一致',
  scaling_unmapped: '不可计算：观测倍率在引擎候选中无对应段',
  scaling_ambiguous: '不可计算：观测倍率对应多个不同取值的段',
  missing_observations_file: '拒绝：缺少观测数据文件',
  observations_file_missing: '拒绝：观测数据文件不可读',
  hit_not_found: '拒绝：观测数据中没有该命中',
  duplicate_hit_id: '拒绝：观测数据中 hit_id 重复',
  invalid_observations_jsonl: '拒绝：观测数据文件格式错误',
  invalid_manifest: '拒绝：manifest 不完整',
  cfg_unavailable: '不可计算：构筑快照无法还原为引擎 cfg',
  cfg_invalid: '不可计算：构筑快照还原结果无效',
  engine_error: '不可计算：引擎执行失败',
  spread_unavailable: '不可计算：站点倍率区间不可用',
});

function pctText(n) {
  return `${(Number(n) * 100).toFixed(4).replace(/\.?0+$/, '')}%`;
}

/**
 * 把 evaluate / evaluateArchive 的结果压成面板可直接显示的简洁判定。
 * 纯函数，不读文件、不读内存、不再调用引擎。
 * status: 'within' | 'outside' | 'indeterminate'
 */
export function verdictFor(result) {
  if (!isObj(result)) return { status: 'indeterminate', label: '不可计算', headline: '无结果对象', actual: null, enginePredicted: null, ratio: null, detail: [] };
  if (result.ok === true) {
    const ev = result.evidence || {};
    const within = result.result === 'in_range';
    const isDotEv = ev.binding_kind === 'dot_tick';
    const label = within ? (isDotEv ? '一致（取整后）' : '0.9–1.1 内') : (isDotEv ? '不一致（取整后）' : '0.9–1.1 外');
    const headline = within
      ? (isDotEv ? '实测与引擎 DoT 单跳一致（取整后）' : '实测在引擎预测的 ±10% 带内')
      : (isDotEv ? '实测与引擎 DoT 单跳不一致（取整后）' : '实测在引擎预测的 ±10% 带外');
    const src = ev.source || {};
    const parts = Array.isArray(ev.engine_parts) ? ev.engine_parts : [];
    const detail = [];
    if (ev.matched_trigger) detail.push(`触发伤害：${ev.matched_trigger}（倍率 ${ev.observed_scaling} 为触发倍率，继承源技能上下文）`);
    else if (isDotEv) detail.push(`DoT 单跳：${(ev.dot && ev.dot.runtime_name) || src.runtime_name || '?'}（status_instance=${(ev.dot && ev.dot.status_instance_id) || '?'}，tick_base=${(ev.dot && ev.dot.tick_base) ?? '?'}，tick_rate=${(ev.dot && ev.dot.tick_rate) ?? '?'}）`);
    detail.push(`来源：${src.runtime_name ?? '?'}（skill=${ev.skill_id ?? '—'}，binding=${ev.binding_kind ?? '?'}，capture=${ev.capture_point ?? '?'}）`);
    const matched = parts.filter((p) => (ev.matched_part_indices || []).includes(p.index));
    detail.push(`观测倍率 ${ev.observed_scaling == null ? '—' : pctText(ev.observed_scaling)} → 引擎段 ${matched.map((p) => `#${p.index}:${p.ele ?? '?'} ${p.pct}%`).join(' / ') || (ev.matched_part_indices || []).join(',') || (isDotEv ? 'dotTick' : '—')}（容差 ${ev.scaling_tolerance}）`);
    detail.push(isDotEv
      ? `引擎单跳值 ${ev.engine_value}；取整后 [${(result.expectedRangeRounded || [])[0]}, ${(result.expectedRangeRounded || [])[1]}]（DoT 无随机浮动带）`
      : `引擎选段值 ${ev.engine_value}；±10% 区间：原始 [${(ev.engine_value * ev.spread.min).toFixed(3)}, ${(ev.engine_value * ev.spread.max).toFixed(3)}]，取整后 [${(result.expectedRangeRounded || [])[0]}, ${(result.expectedRangeRounded || [])[1]}]（spread=${ev.spread.min}–${ev.spread.max}）`);
    detail.push(`实测 ${result.amount}；实测/引擎 = ${ev.ratio !== null && ev.ratio !== undefined ? Number(ev.ratio).toFixed(4) : '?'}；判定：${label}`);
    detail.push(`采用状态：${JSON.stringify(ev.states_used)}`);
    detail.push(`采用选项：${JSON.stringify(ev.opts_used)}`);
    detail.push(`敏感性检查：${ev.sensitivity?.matching_scenarios ?? '?'}/${ev.sensitivity?.scenario_count ?? '?'} 个候选场景、${ev.sensitivity?.engine_calls ?? '?'} 次 Engine.singleShot 调用，选段值全部一致`);
    detail.push(`构筑：attacker=${ev.build?.attacker_id ?? '?'}，hero=${ev.build?.build_hero ?? '?'}，linked_at=${ev.build?.linked_at ?? '?'}，snapshot_ref=${ev.build?.snapshot_ref ?? '?'}`);
    if (ev.state_basis) {
      for (const k of Object.keys(ev.states_used || {})) detail.push(`状态 ${k}=${ev.states_used[k]}：${ev.state_basis[k] ?? ''}`);
    }
    return { status: within ? 'within' : 'outside', label, headline, actual: result.amount, enginePredicted: ev.engine_value, ratio: ev.ratio ?? null, detail };
  }
  const code = (result.error && result.error.code) || 'unknown_error';
  const label = VERDICT_LABELS[code] || `不可计算：${code}`;
  const headline = (result.error && result.error.message) || code;
  const d = (result.error && result.error.details) || {};
  const detail = [];
  detail.push(`${code}: ${headline}`);
  if (d.dependency !== undefined) detail.push(`依赖项：${d.dependency}（${d.kind || 'unknown'}）`);
  if (Array.isArray(d.unknown_states) && d.unknown_states.length) detail.push(`不可观测状态：${d.unknown_states.join(', ')}`);
  if (Array.isArray(d.unknown_options) && d.unknown_options.length) detail.push(`不可观测/无来源动态量：${d.unknown_options.join(', ')}`);
  if (Array.isArray(d.missing_paths) && d.missing_paths.length) detail.push(`completeness.missing 声明：${d.missing_paths.join(', ')}`);
  if (d.reference_value !== undefined) detail.push(`条件参考值：${d.reference_value}（仅某个未知输入取值下成立，不作为预测展示）`);
  if (d.path && d.missing_in_completeness === true) detail.push(`缺失字段 ${d.path} 已在 completeness.missing 中声明`);
  const ev = result.evidence || {};
  if (ev.completeness && Array.isArray(ev.completeness.missing) && ev.completeness.missing.length && !(Array.isArray(d.missing_paths) && d.missing_paths.length)) detail.push(`completeness.missing：${ev.completeness.missing.join(', ')}`);
  return { status: 'indeterminate', label, headline, actual: Number.isInteger(result.amount) ? result.amount : null, enginePredicted: null, ratio: null, detail };
}

function statusRuntimeName(status) {
  if (!isObj(status)) return null;
  const def = status.definition;
  if (isObj(def)) {
    if (typeof def.runtime_name === 'string' && def.runtime_name) return def.runtime_name;
    if (isObj(def.definition) && typeof def.definition.runtime_name === 'string' && def.definition.runtime_name) return def.definition.runtime_name;
  }
  if (typeof status.runtime_name === 'string' && status.runtime_name) return status.runtime_name;
  if (typeof status.name === 'string' && status.name) return status.name;
  return null;
}

// 状态实例的原始内存字段。生产者观测形状是 raw_fields.instance_raw；
// 旧归档/夹具可能把 instance_raw 直接挂在状态上，两者都只读取、不推断。
function statusInstanceRaw(status) {
  if (!isObj(status)) return null;
  if (isObj(status.raw_fields)) {
    if (isObj(status.raw_fields.instance_raw)) return status.raw_fields.instance_raw;
    if (own(status.raw_fields, 'nbl')) return status.raw_fields;
  }
  if (isObj(status.instance_raw)) return status.instance_raw;
  return null;
}

function validateManifest(manifest) {
  if (!isObj(manifest)) return { rejection: makeReject('invalid_manifest', 'manifest 必须为对象') };
  const archiveId = typeof manifest.archive_id === 'string' && manifest.archive_id ? manifest.archive_id : null;
  const fail = (code, message, details, extra) => ({ rejection: makeReject(code, message, details, Object.assign({ evidence: { archive_id: archiveId } }, extra || {})) });
  if (!archiveId) return fail('invalid_manifest', 'manifest.archive_id 必须为非空字符串');
  const decl = manifest.observations;
  if (!isObj(decl)) return fail('observations_not_declared', 'manifest.observations 缺失：旧归档或未声明观测契约的归档不支持观测消费');
  if (decl.contract !== CONTRACT) {
    return fail('unsupported_contract_version', `manifest.observations.contract=${JSON.stringify(decl.contract)}，仅支持 ${CONTRACT}`, { received: decl.contract, supported: CONTRACT }, { contract: typeof decl.contract === 'string' ? decl.contract : CONTRACT });
  }
  if (decl.file !== OBSERVATIONS_FILE) return fail('invalid_observations_declaration', `manifest.observations.file 必须为 ${OBSERVATIONS_FILE}，收到 ${JSON.stringify(decl.file)}`, { field: 'file', received: decl.file });
  if (decl.capture !== 'native_read_only_hooks') return fail('invalid_observations_declaration', `manifest.observations.capture=${JSON.stringify(decl.capture)}，仅接受 native_read_only_hooks`, { field: 'capture', received: decl.capture });
  if (decl.build_linked_to !== 'active_player') return fail('invalid_observations_declaration', `manifest.observations.build_linked_to=${JSON.stringify(decl.build_linked_to)}，仅接受 active_player`, { field: 'build_linked_to', received: decl.build_linked_to });
  if (!isObj(manifest.build)) return fail('invalid_manifest', 'manifest.build 缺失：无法用 cfgFromMemory 还原引擎构筑');
  if (!isObj(manifest.dictionaries) || !isObj(manifest.dictionaries.actors)) return fail('invalid_manifest', 'manifest.dictionaries.actors 缺失：无法确认 active player');
  const players = Object.entries(manifest.dictionaries.actors).filter(([, a]) => isObj(a) && a.affiliation === 'player_self' && a.kind === 'player');
  if (players.length !== 1) {
    return fail('active_player_unresolved', `manifest.dictionaries.actors 中 affiliation="player_self" 且 kind="player" 的条目应恰为 1 个，实际 ${players.length} 个`, { candidates: players.map(([id]) => id) });
  }
  return { ok: true, archiveId, activePlayerId: players[0][0] };
}

function missingListOf(obs) {
  const c = obs && obs.completeness;
  if (!isObj(c) || typeof c.status !== 'string' || !Array.isArray(c.missing)) return { error: 'completeness 必须是含 status 与 missing[] 的对象' };
  if (c.status !== 'complete' && c.status !== 'partial') return { error: `completeness.status=${JSON.stringify(c.status)}，应为 complete 或 partial` };
  const paths = [];
  for (const item of c.missing) {
    if (!isObj(item) || typeof item.path !== 'string' || !item.path) return { error: 'completeness.missing 每项必须含非空字符串 path' };
    paths.push(item.path);
  }
  return { status: c.status, paths };
}

/**
 * 静态校验一条 obs 并整理“观测能确定什么 / 不能确定什么”。
 * 返回 { ctx } 或 { rejection }。
 */
function prepareObservation(manifest, mv, obs) {
  if (!isObj(obs)) return { rejection: makeReject('invalid_observation', 'observation 必须为对象', undefined, { evidence: { archive_id: manifest.archive_id } }) };
  const hitId = typeof obs.hit_id === 'string' && obs.hit_id ? obs.hit_id : null;
  const baseAmount = isObj(obs.result) && Number.isInteger(obs.result.amount) ? obs.result.amount : null;
  const evidenceBase = { archive_id: manifest.archive_id };
  const fail = (code, message, details, extra) => {
    const ex = extra || {};
    return makeReject(code, message, details, {
      contract: ex.contract !== undefined ? ex.contract : CONTRACT,
      hit_id: ex.hit_id !== undefined ? ex.hit_id : hitId,
      amount: ex.amount !== undefined ? ex.amount : baseAmount,
      evidence: Object.assign({}, evidenceBase, ex.evidence || {}),
    });
  };
  if (!hitId) return { rejection: fail('invalid_hit_id', 'observation.hit_id 必须为非空字符串') };
  evidenceBase.hit_id = hitId;

  // 契约版本：未知版本一律拒绝。
  if (obs.contract !== CONTRACT) {
    return { rejection: fail('unsupported_contract_version', `observation.contract=${JSON.stringify(obs.contract)}，仅支持 ${CONTRACT}`, { received: obs.contract, supported: CONTRACT }, { contract: typeof obs.contract === 'string' ? obs.contract : CONTRACT }) };
  }
  if (obs.archive_id !== manifest.archive_id) {
    return { rejection: fail('archive_id_mismatch', `observation.archive_id=${JSON.stringify(obs.archive_id)} 与 manifest.archive_id=${JSON.stringify(manifest.archive_id)} 不一致`, { observation: obs.archive_id, manifest: manifest.archive_id }) };
  }

  // completeness 完整性声明（用于校验 missing 中任何被消费的必需字段）。
  const ml = missingListOf(obs);
  if (ml.error) return { rejection: fail('invalid_completeness', ml.error, { completeness: obs.completeness }) };
  const missingPaths = ml.paths;
  evidenceBase.completeness = { status: ml.status, missing: missingPaths.slice() };
  const isMissing = (p) => missingPaths.some((m) => p === m || p.startsWith(m + '.') || p.startsWith(m + '['));
  const missingField = (p) => fail('missing_required_field', `缺少当前观测路径必需的观测字段: ${p}`, { path: p, missing_in_completeness: isMissing(p) });

  // binding.kind：直伤 direct_effect，或由独立 wl 绑定但 IsDirect=false 的非直伤效果。
  if (!isObj(obs.binding)) return { rejection: missingField('binding') };
  if (isMissing('binding.kind') || obs.binding.kind == null) return { rejection: missingField('binding.kind') };
  if (typeof obs.binding.kind !== 'string') return { rejection: fail('invalid_field', 'binding.kind 必须为字符串', { path: 'binding.kind', received: obs.binding.kind }) };
  if (!SUPPORTED_BINDING_KINDS.includes(obs.binding.kind)) {
    return { rejection: fail('unsupported_binding_kind', `binding.kind=${JSON.stringify(obs.binding.kind)} 当前不支持；本实现仅支持 ${SUPPORTED_BINDING_KINDS.join(' / ')}`, { kind: obs.binding.kind, supported: SUPPORTED_BINDING_KINDS.slice() }) };
  }
  const bindingKind = obs.binding.kind;
  const isDotObs = isObj(obs.result) && obs.result.is_dot === true;

  // 未生效发（returned=false，如首领对话免疫期）不计入对拍：归“不适用”，不是判定失败。
  if (isObj(obs.result) && obs.result.returned === false) {
    return { rejection: fail('not_applicable', `result.returned=false：这一发未生效（游戏返回 false，事件表 hp_delta=0），不计入对拍`, { reason: 'returned_false', returned: false }) };
  }
  // 非玩家来源（attacker 缺失且 caster 不是 active player，如首领技能打自己）：不适用。
  if (isObj(obs.actors) && obs.actors.attacker_id == null && obs.actors.caster_id != null && obs.actors.caster_id !== mv.activePlayerId) {
    return { rejection: fail('not_applicable', `这一发不是 active player 造成（attacker 缺失、caster=${JSON.stringify(obs.actors.caster_id)} 不是 active player），不计入玩家输出对拍`, { reason: 'not_player_source', attacker_id: null, caster_id: obs.actors.caster_id }) };
  }
  if (isDotObs && bindingKind !== 'dot_tick') {
    return { rejection: fail('unsupported_result_kind', `binding.kind=${JSON.stringify(bindingKind)} 但 result.is_dot=true；DoT 跳数必须绑定为 dot_tick 并附 source_status_instance_id`, { kind: bindingKind, is_dot: true, supported: SUPPORTED_BINDING_KINDS.slice() }) };
  }
  if (!isDotObs && bindingKind === 'dot_tick') {
    return { rejection: fail('unsupported_result_kind', 'binding.kind=dot_tick 但 result.is_dot 不为 true；DoT 绑定必须对应 is_dot=true 的结果', { kind: bindingKind, is_dot: isObj(obs.result) ? obs.result.is_dot : null }) };
  }

  // 只接受当次 effect_call 的状态；dot_tick 允许 before_call（DoT 没有 wl effect_call，取命中的 before 快照）。
  if (!isObj(obs.state)) return { rejection: missingField('state') };
  if (isMissing('state.capture_point') || obs.state.capture_point == null) return { rejection: missingField('state.capture_point') };
  const dotCaptureAllowed = bindingKind === 'dot_tick' && (obs.state.capture_point === 'before_call' || obs.state.capture_point === 'effect_call');
  // 次目标（AoE 实际受击者不是 wl 主目标）：probe 只能给出受击前快照，必须在 completeness 显式声明 state.capture_point；
  // 未声明的 before_call 仍然拒绝，避免把“事后补的最近快照”伪装成当次状态。
  const declaredBeforeCall = obs.state.capture_point === 'before_call' && isMissing('state.capture_point');
  if (obs.state.capture_point !== 'effect_call' && !dotCaptureAllowed && !declaredBeforeCall) {
    return { rejection: fail('state_not_effect_call', `state.capture_point=${JSON.stringify(obs.state.capture_point)}；只有 effect_call 当次原始读数可用于观测，before_call/after_call/unknown 一律拒绝（次目标须在 completeness 声明 state.capture_point）`, { capture_point: obs.state.capture_point }) };
  }
  evidenceBase.capture_point = obs.state.capture_point;

  let effect = null;
  let observedScaling = null;
  let abilityName = null;
  let sourceName = null;
  let skillId = null;
  let damageType = null;
  let canCrit = null;
  let effectRef = null;
  if (bindingKind === 'dot_tick') {
    // DoT：不要求 effect / ability 映射；来源是状态定义，实例与数值从当次 target.statuses 取。
    if (!isObj(obs.source)) return { rejection: missingField('source') };
    if (isMissing('source.runtime_kind') || obs.source.runtime_kind == null) return { rejection: missingField('source.runtime_kind') };
    if (typeof obs.source.runtime_kind !== 'string' || !obs.source.runtime_kind) return { rejection: fail('invalid_field', 'source.runtime_kind 必须为非空字符串', { path: 'source.runtime_kind', received: obs.source.runtime_kind }) };
    if (isMissing('source.runtime_name') || obs.source.runtime_name == null) return { rejection: missingField('source.runtime_name') };
    if (typeof obs.source.runtime_name !== 'string' || !obs.source.runtime_name) return { rejection: fail('invalid_field', 'source.runtime_name 必须为非空字符串', { path: 'source.runtime_name', received: obs.source.runtime_name }) };
    sourceName = obs.source.runtime_name;
  } else {
  // effect（生产者字段名固定为顶层 effect；保留 direct_effect 作为读取别名）。
  effect = isObj(obs.effect) ? obs.effect : (isObj(obs.direct_effect) ? obs.direct_effect : null);
  if (!effect) return { rejection: missingField('effect') };
  evidenceBase.effect_field = isObj(obs.effect) ? 'effect' : 'direct_effect';

  // --- effect 静态字段 ---
  if (isMissing('effect.is_direct') || effect.is_direct == null) return { rejection: missingField('effect.is_direct') };
  if (typeof effect.is_direct !== 'boolean') return { rejection: fail('invalid_field', 'effect.is_direct 必须为布尔值', { path: 'effect.is_direct', received: effect.is_direct }) };
  if (bindingKind === 'direct_effect' && effect.is_direct !== true) {
    return { rejection: fail('not_direct_effect', 'effect.is_direct=false：direct_effect 必须绑定 IsDirect 直伤 effect', { is_direct: false }) };
  }
  if (bindingKind === 'non_direct_effect' && effect.is_direct !== false) {
    return { rejection: fail('non_direct_effect_mismatch', 'non_direct_effect 要求 effect.is_direct=false，不能把直伤 effect 当作非直伤规则消费', { is_direct: true, binding_kind: bindingKind }) };
  }
  canCrit = null;
  if (!isMissing('effect.can_crit') && effect.can_crit != null) {
    if (typeof effect.can_crit !== 'boolean') return { rejection: fail('invalid_field', 'effect.can_crit 必须为布尔/null', { path: 'effect.can_crit', received: effect.can_crit }) };
    canCrit = effect.can_crit;
  }
  if (isMissing('effect.effect_ref') || typeof effect.effect_ref !== 'string' || !effect.effect_ref) return { rejection: missingField('effect.effect_ref') };
  if (isMissing('binding.effect_instance_id') || typeof obs.binding.effect_instance_id !== 'string' || !obs.binding.effect_instance_id) return { rejection: missingField('binding.effect_instance_id') };
  if (effect.effect_ref !== obs.binding.effect_instance_id) {
    return { rejection: fail('binding_effect_mismatch', 'effect.effect_ref 与 binding.effect_instance_id 不一致', { effect_ref: effect.effect_ref, effect_instance_id: obs.binding.effect_instance_id }) };
  }
  if (isMissing('effect.ability_runtime_name') || effect.ability_runtime_name == null) return { rejection: missingField('effect.ability_runtime_name') };
  if (typeof effect.ability_runtime_name !== 'string' || !effect.ability_runtime_name) return { rejection: fail('invalid_field', 'effect.ability_runtime_name 必须为非空字符串', { path: 'effect.ability_runtime_name', received: effect.ability_runtime_name }) };
  if (isMissing('effect.observed_scaling') || effect.observed_scaling == null) return { rejection: missingField('effect.observed_scaling') };
  if (typeof effect.observed_scaling !== 'number' || !Number.isFinite(effect.observed_scaling) || effect.observed_scaling <= 0) {
    return { rejection: fail('invalid_field', 'effect.observed_scaling 必须为有限正数', { path: 'effect.observed_scaling', received: effect.observed_scaling }) };
  }
  observedScaling = effect.observed_scaling;
  effectRef = effect.effect_ref;
  damageType = typeof effect.damage_type === 'string' ? effect.damage_type.toLowerCase() : null;

  // --- source：必须真实 ability 名，且与 effect.ability_runtime_name 映射到同一技能 ---
  if (!isObj(obs.source)) return { rejection: missingField('source') };
  if (isMissing('source.runtime_kind') || obs.source.runtime_kind == null) return { rejection: missingField('source.runtime_kind') };
  if (obs.source.runtime_kind !== 'ability') {
    return { rejection: fail('unsupported_source_kind', `source.runtime_kind=${JSON.stringify(obs.source.runtime_kind)}；当前只支持 AbilityData 直伤来源，不按状态/天赋/装备来源猜技能`, { runtime_kind: obs.source.runtime_kind }) };
  }
  if (isMissing('source.runtime_name') || obs.source.runtime_name == null) return { rejection: missingField('source.runtime_name') };
  if (typeof obs.source.runtime_name !== 'string' || !obs.source.runtime_name) return { rejection: fail('invalid_field', 'source.runtime_name 必须为非空字符串', { path: 'source.runtime_name', received: obs.source.runtime_name }) };
  sourceName = obs.source.runtime_name;
  abilityName = effect.ability_runtime_name;
  skillId = ABILITY_MAP[abilityName];
  if (!skillId) {
    return { rejection: fail('unsupported_ability', `effect.ability_runtime_name=${JSON.stringify(abilityName)} 不在已确认的 ABILITY_MAP 映射表中，不做近似/正则匹配`, { ability_runtime_name: abilityName, mapping_table: 'engine/ability-map.mjs' }) };
  }
  const sourceSkill = ABILITY_MAP[sourceName];
  if (!sourceSkill) {
    return { rejection: fail('unsupported_source_ability', `source.runtime_name=${JSON.stringify(sourceName)} 不在已确认的 ABILITY_MAP 映射表中，不做近似/正则匹配`, { source_runtime_name: sourceName }) };
  }
  if (sourceSkill !== skillId) {
    return { rejection: fail('source_ability_mismatch', `source.runtime_name 映射到 ${sourceSkill}，effect.ability_runtime_name 映射到 ${skillId}，两者不一致`, { source_skill: sourceSkill, effect_skill: skillId }) };
  }
  }

  // --- result ---
  if (!isObj(obs.result)) return { rejection: missingField('result') };
  if (isMissing('result.amount') || obs.result.amount == null) return { rejection: missingField('result.amount') };
  const amount = obs.result.amount;
  if (!Number.isInteger(amount) || amount < 0) return { rejection: fail('invalid_field', 'result.amount 必须为非负整数', { path: 'result.amount', received: amount }) };
  evidenceBase.amount = amount;
  if (isMissing('result.returned') || obs.result.returned == null) return { rejection: missingField('result.returned') };
  if (obs.result.returned !== true) return { rejection: fail('result_not_returned', `result.returned=${JSON.stringify(obs.result.returned)}：只接受实际返回命中的观测`, { returned: obs.result.returned }) };
  if (isMissing('result.is_dot') || obs.result.is_dot == null) return { rejection: missingField('result.is_dot') };
  if (typeof obs.result.is_dot !== 'boolean') {
    return { rejection: fail('invalid_field', 'result.is_dot 必须为布尔值', { path: 'result.is_dot', received: obs.result.is_dot }) };
  }
  if (obs.result.is_dot !== isDotObs) {
    return { rejection: fail('unsupported_result_kind', `result.is_dot=${JSON.stringify(obs.result.is_dot)} 与 binding.kind=${JSON.stringify(bindingKind)} 不匹配`, { is_dot: obs.result.is_dot, binding_kind: bindingKind }) };
  }
  let critical = null;
  if (!isMissing('result.critical')) {
    if (!own(obs.result, 'critical')) return { rejection: missingField('result.critical') };
    if (obs.result.critical !== null && typeof obs.result.critical !== 'boolean') {
      return { rejection: fail('invalid_field', 'result.critical 必须为布尔/null', { path: 'result.critical', received: obs.result.critical }) };
    }
    if (obs.result.critical !== null) critical = obs.result.critical;
  }
  if (canCrit === false && critical === true) {
    return { rejection: fail('inconsistent_critical', 'effect.can_crit=false 但 result.critical=true，观测自相矛盾', { can_crit: canCrit, critical }) };
  }

  // --- actors / build / active_player 校验 ---
  if (!isObj(obs.actors)) return { rejection: missingField('actors') };
  if (isMissing('actors.attacker_id') || obs.actors.attacker_id == null) return { rejection: missingField('actors.attacker_id') };
  if (!isDotObs && (isMissing('actors.caster_id') || obs.actors.caster_id == null)) return { rejection: missingField('actors.caster_id') };
  for (const p of ['actors.attacker_id', 'actors.caster_id']) {
    const v = p === 'actors.attacker_id' ? obs.actors.attacker_id : obs.actors.caster_id;
    if (isDotObs && p === 'actors.caster_id' && v == null) continue;
    if (typeof v !== 'string' || !v) {
      return { rejection: fail('invalid_field', `${p} 必须为非空字符串`, { path: p }) };
    }
  }
  if (isMissing('actors.target_ids') || obs.actors.target_ids == null) return { rejection: missingField('actors.target_ids') };
  if (!Array.isArray(obs.actors.target_ids) || obs.actors.target_ids.length === 0) {
    return { rejection: fail('invalid_field', 'actors.target_ids 必须为非空 actor_id 数组', { path: 'actors.target_ids', received: obs.actors.target_ids }) };
  }
  if (obs.actors.target_ids.length !== 1) {
    return { rejection: fail('unsupported_multi_target', `actors.target_ids 有 ${obs.actors.target_ids.length} 个目标；当前观测模型一次只支持单目标直伤`, { target_ids: obs.actors.target_ids }) };
  }
  const targetId = obs.actors.target_ids[0];
  if (typeof targetId !== 'string' || !targetId) return { rejection: fail('invalid_field', 'actors.target_ids[0] 必须为非空字符串', { path: 'actors.target_ids[0]', received: targetId }) };
  const attackerId = obs.actors.attacker_id;
  const casterId = obs.actors.caster_id;

  if (!isObj(obs.build)) return { rejection: missingField('build') };
  if (isMissing('build.attacker_id') || obs.build.attacker_id == null) return { rejection: missingField('build.attacker_id') };
  if (obs.build.attacker_id !== attackerId) {
    return { rejection: fail('build_attacker_mismatch', `build.attacker_id=${obs.build.attacker_id} 与 actors.attacker_id=${attackerId} 不一致`, { build_attacker_id: obs.build.attacker_id, attacker_id: attackerId }) };
  }
  if (attackerId !== mv.activePlayerId) {
    return { rejection: fail('attacker_not_active_player', `actors.attacker_id=${attackerId} 不是 manifest 中唯一的 active player (${mv.activePlayerId})；build 只能属于 active player`, { attacker_id: attackerId, active_player_id: mv.activePlayerId }) };
  }
  if (isDotObs ? (casterId != null && casterId !== attackerId) : (casterId !== attackerId)) {
    return { rejection: fail('unsupported_actor_relationship', `actors.caster_id=${casterId} 与 attacker_id=${attackerId} 不同；当前只支持玩家自身施放（caster=attacker）的效果/DoT`, { caster_id: casterId, attacker_id: attackerId }) };
  }
  if (targetId === attackerId) {
    return { rejection: fail('unsupported_target', 'target 与 attacker 为同一 actor；当前不支持自伤直伤', { target_id: targetId }) };
  }
  if (isMissing('build.linked_at') || obs.build.linked_at == null) {
    return { rejection: fail('build_not_linked', `build.linked_at=${JSON.stringify(obs.build.linked_at)}：该命中未关联到 active player 的原始 build，不能用其它 build 代替`, { build: obs.build.linked_at === undefined ? null : obs.build.linked_at }) };
  }
  if (!BUILD_LINKED_AT.includes(obs.build.linked_at)) {
    return { rejection: fail('build_not_linked', `build.linked_at=${JSON.stringify(obs.build.linked_at)} 不是可接受的原始关联方式（${BUILD_LINKED_AT.join(' / ')}）`, { linked_at: obs.build.linked_at }) };
  }
  if (isMissing('build.snapshot_ref') || obs.build.snapshot_ref == null) {
    return { rejection: fail('build_snapshot_unresolved', 'build.snapshot_ref 为空：无法把 build 解析到 manifest.build', { snapshot_ref: obs.build.snapshot_ref === undefined ? null : obs.build.snapshot_ref }) };
  }
  const allowedSnapshotRefs = ['manifest.build', manifest.archive_id];
  if (!allowedSnapshotRefs.includes(obs.build.snapshot_ref)) {
    return { rejection: fail('build_snapshot_unresolved', `build.snapshot_ref=${JSON.stringify(obs.build.snapshot_ref)} 不能解析到 manifest.build（接受 "manifest.build" 或归档 id ${JSON.stringify(manifest.archive_id)}）`, { snapshot_ref: obs.build.snapshot_ref, allowed: allowedSnapshotRefs }) };
  }

  // --- state.actors：当次 effect_call 的原始读数 ---
  if (isMissing('state.actors') || obs.state.actors == null) return { rejection: missingField('state.actors') };
  if (!Array.isArray(obs.state.actors)) return { rejection: fail('invalid_field', 'state.actors 必须为数组', { path: 'state.actors', received: obs.state.actors }) };
  const actorMap = new Map();
  for (const a of obs.state.actors) {
    if (!isObj(a) || typeof a.actor_id !== 'string' || !a.actor_id) return { rejection: fail('invalid_field', 'state.actors[] 每项必须含非空 actor_id', { received: a && a.actor_id }) };
    if (actorMap.has(a.actor_id)) return { rejection: fail('invalid_field', `state.actors 中 actor_id=${a.actor_id} 重复`, { actor_id: a.actor_id }) };
    actorMap.set(a.actor_id, a);
  }
  const targetBase = `state.actors[${targetId}]`;
  const attackerBase = `state.actors[${attackerId}]`;
  const targetActor = actorMap.get(targetId);
  const attackerActor = actorMap.get(attackerId);
  if (!targetActor || isMissing(targetBase)) return { rejection: missingField(targetBase) };
  if (!attackerActor || isMissing(attackerBase)) return { rejection: missingField(attackerBase) };

  let dotInfo = null;
  if (bindingKind === 'dot_tick') {
    const sid = obs.binding.source_status_instance_id;
    if (typeof sid !== 'string' || !sid) return { rejection: missingField('binding.source_status_instance_id') };
    const statuses = Array.isArray(targetActor.statuses) ? targetActor.statuses : [];
    const inst = statuses.find((st) => st && st.instance_id === sid);
    if (!inst) return { rejection: fail('dot_status_instance_missing', `binding.source_status_instance_id=${JSON.stringify(sid)} 不在当次 target.statuses 中；不能按技能表理论值补`, { status_instance_id: sid, target_statuses: statuses.map((st) => st && st.instance_id) }) };
    const behs = Array.isArray(inst.behaviors) ? inst.behaviors : [];
    const beh = behs.find((b) => b && b.runtime_type === 'DamageOverTimeBehavior');
    if (!beh) return { rejection: fail('dot_behavior_missing', `状态实例 ${sid} 没有 DamageOverTimeBehavior`, { status_instance_id: sid, behaviors: behs.map((b) => b && b.runtime_type) }) };
    const raw = isObj(inst.raw_fields) ? inst.raw_fields : {};
    const timing = isObj(inst.timing) ? inst.timing : {};
    const tickBase = Number(raw.tick_base);
    const tickScale = raw.tick_scale == null ? null : Number(raw.tick_scale);
    const stacksN = Number(inst.stacks);
    const rate = Number(timing.tick_rate) > 0 ? Number(timing.tick_rate) : 0.5;
    if (!Number.isFinite(tickBase) || tickBase <= 0) return { rejection: fail('dot_tick_base_missing', `状态实例 ${sid} 的 raw_fields.tick_base 不可用（${raw.tick_base}）；不能用技能表理论值伪装成本实例观测`, { status_instance_id: sid, tick_base: raw.tick_base ?? null }) };
    const ele = typeof beh.damage_type === 'string' ? beh.damage_type.toLowerCase() : null;
    const def = isObj(inst.definition) ? inst.definition : {};
    const instName = typeof def.runtime_name === 'string' ? def.runtime_name : sourceName;
    if (instName && sourceName && instName !== sourceName) {
      return { rejection: fail('dot_status_mismatch', `当次状态实例 ${sid} 的 runtime_name=${JSON.stringify(instName)} 与 source.runtime_name=${JSON.stringify(sourceName)} 不一致`, { status_instance_id: sid, status_name: instName, source_name: sourceName }) };
    }
    dotInfo = {
      statusInstanceId: sid, runtimeName: instName, ele,
      damageType: typeof beh.damage_type === 'string' ? beh.damage_type.toLowerCase() : null,
      canCrit: beh.can_crit === true, stacks: Number.isFinite(stacksN) && stacksN > 1 ? stacksN : 1,
      rate, tickBase, tickScale,
    };
    damageType = dotInfo.damageType;
    canCrit = dotInfo.canCrit;
    evidenceBase.dot = { status_instance_id: sid, runtime_name: instName, damage_type: dotInfo.damageType, tick_base: tickBase, tick_scale: tickScale, tick_rate: rate, stacks: dotInfo.stacks, can_crit: dotInfo.canCrit, behaviors: behs.map((b) => b && b.runtime_type).filter(Boolean) };
  }

  // ---------- 目标状态 → 引擎 states ----------
  const derived = { vulnerable: null, elite: null, immobilized: null, slowed: null, healthy: null, injured: null, bleeding: null, poisoned: null, burning: null, distant: null, stacks: null, brittleStacks: null };
  const stateBasis = {};
  const targetStatusNames = [];
  let targetUnclassified = [];
  let targetHasImmobilize = false;
  let targetStatuses = targetActor.statuses;
  let targetStatusesReason = null;
  if (isMissing(`${targetBase}.statuses`) || targetStatuses == null) {
    targetStatuses = null;
    targetStatusesReason = isMissing(`${targetBase}.statuses`) ? 'completeness.missing' : 'value=null';
  } else if (!Array.isArray(targetStatuses)) {
    return { rejection: fail('invalid_field', `${targetBase}.statuses 必须为数组或 null`, { path: `${targetBase}.statuses`, received: targetStatuses }) };
  }
  if (targetStatuses === null) {
    for (const k of TARGET_STATE_KEYS) { derived[k] = null; stateBasis[k] = `目标 statuses 不可用（${targetStatusesReason}），不能确认 ${k}`; }
    derived.stacks = null;
    stateBasis.stacks = `目标 statuses 不可用（${targetStatusesReason}），不能确认静电层数`;
    derived.brittleStacks = null;
    stateBasis.brittleStacks = `目标 statuses 不可用（${targetStatusesReason}），不能确认脆裂层数`;
  } else {
    const byName = new Map();
    for (const st of targetStatuses) {
      const nm = statusRuntimeName(st);
      if (!nm) { targetUnclassified.push('<unnamed>'); continue; }
      if (!byName.has(nm)) byName.set(nm, []);
      byName.get(nm).push(st);
    }
    targetStatusNames.push(...byName.keys());
    const present = new Set();
    for (const nm of byName.keys()) {
      const stateKey = TARGET_STATE_BY_STATUS[nm];
      if (stateKey) present.add(stateKey);
    }
    // 未按名字映射的状态，按其 behaviors 判断是否引入引擎状态：纯控制/免疫/对话行为不阻塞缺失推断；
    // ImmobilizedBehavior（如 Frozen）给出 immobilized=1。行为未知或缺失仍按未分类阻塞。
    {
      const unclassified = new Set();
      for (const st of targetStatuses) {
        const nm = statusRuntimeName(st);
        if (!nm) { unclassified.add('<unnamed>'); continue; }
        if (TARGET_STATE_BY_STATUS[nm]) continue;
        if (nm === TARGET_ELECTRO_STATUS || nm === TARGET_BRITTLE_STATUS) continue;
        if (TARGET_SAFE_STATUSES.has(nm)) continue;
        const behs = Array.isArray(st.behaviors) ? st.behaviors : [];
        const types = behs.map((b) => b && b.runtime_type).filter(Boolean);
        if (types.length && types.every((t) => SAFE_BEHAVIOR_TYPES.has(t))) {
          if (types.includes('ImmobilizedBehavior')) targetHasImmobilize = true;
          continue;
        }
        unclassified.add(nm);
      }
      for (const nm of unclassified) targetUnclassified.push(nm);
    }
    for (const k of TARGET_STATE_KEYS) {
      const statusNameForState = Object.keys(TARGET_STATE_BY_STATUS).find((n) => TARGET_STATE_BY_STATUS[n] === k);
      if (present.has(k)) {
        derived[k] = 1;
        stateBasis[k] = `当次 target.statuses 含 ${statusNameForState}（runtime_name 精确匹配）`;
      } else if (targetUnclassified.length) {
        derived[k] = null;
        stateBasis[k] = `target.statuses 含未分类状态 [${targetUnclassified.join(', ')}]，不能确认无 ${statusNameForState}/${k}`;
      } else {
        derived[k] = 0;
        stateBasis[k] = `当次 target.statuses 已捕获且不含 ${statusNameForState}，无未分类状态`;
      }
    }
    const electroStatuses = byName.get(TARGET_ELECTRO_STATUS) || [];
    if (electroStatuses.length) {
      let sum = 0;
      let bad = false;
      for (const st of electroStatuses) {
        if (typeof st.stacks === 'number' && Number.isFinite(st.stacks) && st.stacks >= 0) sum += st.stacks;
        else bad = true;
      }
      if (bad) {
        derived.stacks = null;
        stateBasis.stacks = `${TARGET_ELECTRO_STATUS} 实例存在但缺少数值 stacks，不能确定静电层数`;
      } else {
        derived.stacks = sum;
        stateBasis.stacks = `当次 target.statuses 的 ${TARGET_ELECTRO_STATUS} stacks 合计=${sum}`;
      }
    } else if (targetUnclassified.length) {
      derived.stacks = null;
      stateBasis.stacks = `target.statuses 含未分类状态 [${targetUnclassified.join(', ')}]，不能确认静电层数为 0`;
    } else {
      derived.stacks = 0;
      stateBasis.stacks = `当次 target.statuses 已捕获且无 ${TARGET_ELECTRO_STATUS} ⇒ 静电层数=0`;
    }
    const brittleStatuses = byName.get(TARGET_BRITTLE_STATUS) || [];
    if (brittleStatuses.length) {
      let sum = 0;
      let bad = false;
      for (const st of brittleStatuses) {
        if (typeof st.stacks === 'number' && Number.isFinite(st.stacks) && st.stacks >= 0) sum += st.stacks;
        else bad = true;
      }
      if (bad) {
        derived.brittleStacks = null;
        stateBasis.brittleStacks = `${TARGET_BRITTLE_STATUS} 实例存在但缺少数值 stacks，不能确定脆裂层数`;
      } else {
        derived.brittleStacks = sum;
        stateBasis.brittleStacks = `当次 target.statuses 的 ${TARGET_BRITTLE_STATUS} stacks 合计=${sum}`;
      }
    } else if (targetUnclassified.length) {
      derived.brittleStacks = null;
      stateBasis.brittleStacks = `target.statuses 含未分类状态 [${targetUnclassified.join(', ')}]，不能确认脆裂层数为 0`;
    } else {
      derived.brittleStacks = 0;
      stateBasis.brittleStacks = `当次 target.statuses 已捕获且无 ${TARGET_BRITTLE_STATUS} ⇒ 脆裂层数=0`;
    }
  }

  // target elite：只认生产者从 Enemy 原始字段给出的 flags.is_elite（严格布尔）。
  // 缺失 / null（fallback、Player 或未捕获）即未知；不再用 runtime_type 推断，也不认其它别名字段。
  {
    const flags = isObj(targetActor.flags) ? targetActor.flags : null;
    const rawIsElite = flags ? flags.is_elite : undefined;
    const rawEnc = flags ? flags.encounter_type_raw : undefined;
    const rawBoss = flags ? flags.is_encounter_boss : undefined;
    // 口径：首领计入“精英”（玩家经验 + 实测对拍支持：Hydra 战 1835 条按精英计后 1581/1584 落入 ±10% 带）。
    const bossAsElite = rawBoss === true || rawEnc === 2;
    if (typeof rawIsElite === 'boolean' || bossAsElite) {
      derived.elite = (rawIsElite === true || bossAsElite) ? 1 : 0;
      stateBasis.elite = `flags.is_elite=${rawIsElite}, encounter_type_raw=${rawEnc ?? null}, is_encounter_boss=${rawBoss ?? null} ⇒ elite=${derived.elite}（首领按精英口径计入）`;
    } else {
      derived.elite = null;
      stateBasis.elite = rawIsElite === null
        ? 'state.actors[].flags.is_elite=null（fallback/Player 或未捕获 Enemy 子类）⇒ elite 不可观测'
        : 'state.actors[].flags.is_elite 缺失 ⇒ elite 不可观测';
    }
  }

  // target healthy/injured：只有原始血量能无歧义判定时才给值；中间血量不猜阈值。
  {
    const res = isObj(targetActor.resources) ? targetActor.resources : null;
    const health = res && isObj(res.health) ? res.health : null;
    const cPath = `${targetBase}.resources.health.current`;
    const mPath = `${targetBase}.resources.health.max`;
    const cur = health && typeof health.current === 'number' && Number.isFinite(health.current) ? health.current : null;
    const max = health && typeof health.max === 'number' && Number.isFinite(health.max) ? health.max : null;
    const why = `${isMissing(cPath) ? 'current missing; ' : ''}${isMissing(mPath) ? 'max missing; ' : ''}${cur === null ? 'current=null; ' : ''}${max === null ? 'max=null; ' : ''}`.trim();
    if (cur === null || max === null || max <= 0) {
      derived.healthy = null;
      derived.injured = null;
      stateBasis.healthy = `目标血量不可完整读取（${why || 'health 缺失'}），不能判定 healthy`;
      stateBasis.injured = `目标血量不可完整读取（${why || 'health 缺失'}），不能判定 injured`;
    } else if (cur >= max) {
      derived.healthy = 1;
      derived.injured = 0;
      stateBasis.healthy = `当次 target.resources.health.current=${cur} >= max=${max} ⇒ healthy=1`;
      stateBasis.injured = `当次 target.resources.health.current=${cur} >= max=${max} ⇒ injured=0`;
    } else if (cur === 0) {
      derived.healthy = 0;
      derived.injured = 1;
      stateBasis.healthy = '当次 target.resources.health.current=0 ⇒ healthy=0';
      stateBasis.injured = '当次 target.resources.health.current=0 ⇒ injured=1';
    } else {
      derived.healthy = null;
      derived.injured = null;
      stateBasis.healthy = `当次 health current=${cur}, max=${max} 为受伤中间值；引擎/契约未定义健康/受伤阈值，不猜`;
      stateBasis.injured = `当次 health current=${cur}, max=${max} 为受伤中间值；引擎/契约未定义健康/受伤阈值，不猜`;
    }
  }
  // immobilized：当次目标状态含 ImmobilizedBehavior（如 Frozen）⇒ 1；无未分类状态且无此行为 ⇒ 0；否则未知。
  if (targetStatuses === null || targetUnclassified.length) derived.immobilized = null;
  else derived.immobilized = targetHasImmobilize ? 1 : 0;
  stateBasis.immobilized = derived.immobilized === null
    ? '目标 statuses 不可用或含未分类状态 ⇒ immobilized 不可观测'
    : derived.immobilized === 1
      ? '当次 target.statuses 含 ImmobilizedBehavior 状态（如 Frozen）⇒ immobilized=1'
      : '当次 target.statuses 已捕获且无 ImmobilizedBehavior 状态 ⇒ immobilized=0';
  // 无已确认原始来源的引擎状态：不按名称近似。
  derived.slowed = null;
  derived.distant = null;
  stateBasis.slowed = '没有经确认的原始状态/标志→slowed 映射；不按名称近似';
  stateBasis.distant = '目标距离/站位不在本契约观测字段中；distant 不可观测';

  // ---------- 玩家状态 → 动态 opts ----------
  const optBasis = {};
  let playerStatuses = attackerActor.statuses;
  let playerStatusesReason = null;
  if (isMissing(`${attackerBase}.statuses`) || playerStatuses == null) {
    playerStatuses = null;
    playerStatusesReason = isMissing(`${attackerBase}.statuses`) ? 'completeness.missing' : 'value=null';
  } else if (!Array.isArray(playerStatuses)) {
    return { rejection: fail('invalid_field', `${attackerBase}.statuses 必须为数组或 null`, { path: `${attackerBase}.statuses`, received: playerStatuses }) };
  }
  const det = { stacks: derived.stacks, brittleStacks: derived.brittleStacks, manaFill: null, reckoningStacks: null, aura: null, auraLevel: null, momentum: null, potionBuff: null };
  const playerStatusNames = [];
  if (playerStatuses === null) {
    for (const k of ['aura', 'momentum', 'potionBuff', 'reckoningStacks']) {
      det[k] = null;
      optBasis[k] = `玩家 statuses 不可用（${playerStatusesReason}），不能确认 ${k}`;
    }
  } else {
    let aura = 0, momentum = 0, potion = 0;
    let reck = 0, reckSeen = false, reckBad = false;
    let auraNbl = null, auraNblBad = false;
    for (const st of playerStatuses) {
      const nm = statusRuntimeName(st);
      if (!nm) continue;
      if (!playerStatusNames.includes(nm)) playerStatusNames.push(nm);
      if (nm === 'MageFlameAura') {
        aura = 1;
        // MageFlameAura 实例的 nbl（status+0x38，行为取等级）是该光环状态实例的等级；
        // 引擎光环暴伤按 L 计算，因此 auraLevel 以当次状态的 nbl 为观测来源。
        const raw = statusInstanceRaw(st);
        const nbl = raw ? raw.nbl : undefined;
        if (Number.isInteger(nbl)) {
          if (auraNbl === null) auraNbl = nbl;
          else if (auraNbl !== nbl) auraNblBad = true;
        } else {
          auraNblBad = true;
        }
      }
      else if (nm === 'SorcererTalent40') momentum = 1;
      else if (nm === 'LegendaryBelt3') potion = 1;
      else if (nm === 'AncientReckoning') {
        reckSeen = true;
        if (typeof st.stacks === 'number' && Number.isFinite(st.stacks) && st.stacks >= 0) reck += st.stacks;
        else reckBad = true;
      }
    }
    det.aura = aura;
    det.auraLevel = aura && !auraNblBad ? auraNbl : null;
    det.momentum = momentum;
    det.potionBuff = potion;
    det.reckoningStacks = !reckSeen ? 0 : (reckBad ? null : reck);
    optBasis.aura = aura ? '当次 attacker.statuses 含 MageFlameAura（runtime_name 精确匹配）' : '当次 attacker.statuses 已捕获且不含 MageFlameAura';
    optBasis.auraLevel = aura
      ? (auraNblBad
        ? '当次 MageFlameAura 的 raw_fields.instance_raw.nbl 缺失/非整数或互相冲突 ⇒ auraLevel 不可观测，按 1..10 做敏感性检查'
        : `当次 attacker.statuses 的 MageFlameAura.raw_fields.instance_raw.nbl=${auraNbl}（状态实例等级，行为取等级；engine.js:2244-2248 光环暴伤按 L 计算）`)
      : 'aura=0，光环等级无关';
    optBasis.momentum = momentum ? '当次 attacker.statuses 含 SorcererTalent40' : '当次 attacker.statuses 已捕获且不含 SorcererTalent40';
    optBasis.potionBuff = potion ? '当次 attacker.statuses 含 LegendaryBelt3' : '当次 attacker.statuses 已捕获且不含 LegendaryBelt3';
    optBasis.reckoningStacks = !reckSeen ? '当次 attacker.statuses 已捕获且不含 AncientReckoning ⇒ 0' : (reckBad ? 'AncientReckoning 实例缺少数值 stacks，不能确定清算层数' : `当次 attacker.statuses 的 AncientReckoning stacks=${reck}`);
  }

  // manaFill：只从当次 attacker.resources.mana.current / max 得；max 缺失不拿 build 的 manaMax 代填。
  {
    const res = isObj(attackerActor.resources) ? attackerActor.resources : null;
    const mana = res && isObj(res.mana) ? res.mana : null;
    const cPath = `${attackerBase}.resources.mana.current`;
    const mPath = `${attackerBase}.resources.mana.max`;
    const cur = mana && typeof mana.current === 'number' && Number.isFinite(mana.current) ? mana.current : null;
    const max = mana && typeof mana.max === 'number' && Number.isFinite(mana.max) ? mana.max : null;
    const why = `${isMissing(cPath) ? 'current missing; ' : ''}${isMissing(mPath) ? 'max missing; ' : ''}${cur === null ? 'current=null; ' : ''}${max === null ? 'max=null; ' : ''}`.trim();
    if (cur === null || max === null || max <= 0 || cur < 0) {
      det.manaFill = null;
      optBasis.manaFill = `当次 attacker.resources.mana.current/max 不可完整读取（${why || 'mana 缺失'}），manaFill 不可确定`;
    } else {
      det.manaFill = Math.max(0, Math.min(1, cur / max));
      optBasis.manaFill = `当次 attacker.resources.mana.current=${cur}, max=${max} ⇒ fill=${det.manaFill}`;
    }
  }

  // 其余动态 opts 的观测来源说明（都作为未知并走敏感性检查）。
  optBasis.castIndex = '观测契约不含施放序号/循环相位，castIndex 未知（按 1..castMax 检查是否影响选段值）';
  optBasis.brittleStacks = '目标脆裂层数未在映射白名单中；按 0..上限检查是否影响选段值';
  optBasis.chi = '真气层数不在契约观测字段中；按 0..30 检查是否影响选段值';
  optBasis.near = '近敌数量不在契约观测字段中；按 0..10 检查是否影响选段值';

  evidenceBase.source = { runtime_kind: obs.source.runtime_kind, runtime_type: obs.source.runtime_type ?? null, runtime_name: sourceName, actor_id: obs.source.actor_id ?? null };
  evidenceBase.target_statuses = { names: targetStatusNames, unclassified: targetUnclassified };
  evidenceBase.player_statuses = playerStatusNames;

  return {
    ctx: {
      manifest, mv, obs, hitId, amount, critical, observedScaling, skillId, sourceName, abilityName, bindingKind,
      isDotObs, dotInfo, damageType,
      effectRef, canCrit, targetId, attackerId, casterId,
      targetActor, attackerActor, missingPaths, missStatus: ml.status,
      derived, stateBasis, det, optBasis, evidenceBase, fail,
    },
  };
}

function describeParts(shot) {
  if (!shot || !shot.hz || !Array.isArray(shot.hz.parts)) return null;
  return shot.hz.parts.map((p, i) => ({ index: i, ele: p.ele, pct: p.pct, value: p.value, crit: p.crit ?? null, ball: !!p.ball }));
}

function castIndexLimit(D) {
  let maxEvery = 1;
  const classes = (D && D.CLASSES) || {};
  for (const clsKey of Object.keys(classes)) {
    const cls = classes[clsKey];
    for (const g of ['basics', 'strongs', 'specials']) {
      for (const ab of (Array.isArray(cls && cls[g]) ? cls[g] : [])) {
        const every = ab && ab.cycle && ab.cycle.every;
        if (Number.isFinite(every)) maxEvery = Math.max(maxEvery, every);
      }
    }
  }
  return Math.max(12, maxEvery * 2);
}

/**
 * castIndex 只在两类引擎分支里有作用（engine.js:1143-1157、1171、1199）：
 *   1) 技能自身定义了 cycle（每第 N 次施放换形态）；
 *   2) 构筑点了连环劲（MonkTalent12 / talent key "chain"），聚合后 flags.chain_force 生效。
 * 除此之外 castIndex 不进入任何乘区，不需要作为未知维度探测。
 */
function castIndexRelevance(D, cfg, skillId) {
  const cls = D && D.CLASSES && D.CLASSES[cfg.classKey];
  let ab = null;
  for (const g of ['basics', 'strongs', 'specials']) {
    const list = Array.isArray(cls && cls[g]) ? cls[g] : [];
    const found = list.find((x) => x && x.id === skillId);
    if (found) { ab = found; break; }
  }
  if (ab && ab.cycle && ab.cycle.every) return { relevant: true, why: '技能定义含 cycle，castIndex 可能改变段倍率；按 1..castMax 作为未知维度检查' };
  const t = isObj(cfg.talents) ? cfg.talents : {};
  if (Number(t.chain) > 0 || Number(t.chain_force) > 0) return { relevant: true, why: '构筑含连环劲（chain_force），castIndex 可能改变乘区；按 1..castMax 检查' };
  return { relevant: false, why: '技能无 cycle 且构筑无连环劲（chain_force）⇒ castIndex 不进入任何乘区（engine.js:1143-1157/1171/1199）' };
}

/**
 * cfgFromMemory 返回的 raw 构筑 cfg 与 Engine.singleShot 需要的 engine-ready cfg 的形状差异：
 * raw cfg 的 skills 是数组、没有 legendaries / equippedSets / enemy，talents 还是空对象。
 * 只有形态已完整时才跳过 adapter，避免对已转换过的 cfg 二次扣减符文套装。
 */
function hasEngineCfgShape(cfg) {
  // skills 在 bridge 输出里是数组、在部分 engine-ready 输入里是 {basic, strong, ...} 对象；两种都算已转换形态。
  return isObj(cfg) && (isObj(cfg.skills) || Array.isArray(cfg.skills)) && Array.isArray(cfg.legendaries) && isObj(cfg.talents) && isObj(cfg.enemy) && Array.isArray(cfg.equippedSets);
}

function pickDotCarrier(D, cfg, ele) {
  const classes = (D && D.CLASSES) || {};
  const gather = (cls) => [].concat(
    Array.isArray(cls && cls.basics) ? cls.basics : [],
    Array.isArray(cls && cls.strongs) ? cls.strongs : [],
    Array.isArray(cls && cls.specials) ? cls.specials : [],
  );
  const own = gather(classes[cfg.classKey]);
  const want = String(ele || '').toLowerCase();
  const hitOwn = own.find((ab) => ab && ab.dot && String(ab.dot.ele || '').toLowerCase() === want);
  if (hitOwn) return hitOwn;
  for (const key of Object.keys(classes)) {
    const hit = gather(classes[key]).find((ab) => ab && ab.dot && String(ab.dot.ele || '').toLowerCase() === want);
    if (hit) return hit;
  }
  return own[0] || null;
}

function runEngine(ctx, cfg, Engine, D) {
  const { manifest, obs, hitId, amount, critical, observedScaling, skillId, bindingKind, derived, stateBasis, det, optBasis, fail, evidenceBase } = ctx;
  const isDot = ctx.isDotObs === true;
  const dotInfo = ctx.dotInfo || null;
  const damageType = ctx.damageType || null;
  const failWith = (code, message, details, evidenceExtra) => fail(code, message, details, { evidence: evidenceExtra });

  if (!isObj(cfg) || typeof cfg.classKey !== 'string' || !cfg.classKey) {
    return failWith('cfg_invalid', 'cfgFromMemory 返回的构筑 cfg 不是有效对象（缺少 classKey）', { cfg_type: typeof cfg }, {});
  }
  // 技能等级只取 cfgFromMemory 原始 cfg.skillLevels；缺失时引擎会静默按 10 级处理，
  // 那是猜测而非观测，故直接拒绝，不做任何由 bov_return.scaling 反推等级的事。
  // DoT 跳数不按技能等级选段（使用实例 tick_base），不需要技能等级。
  const cfgSkillLevels = isObj(cfg.skillLevels) ? cfg.skillLevels : {};
  let skillLevelUsed = null;
  if (!isDot) {
    skillLevelUsed = Number(cfgSkillLevels[skillId]);
    if (!Number.isFinite(skillLevelUsed) || skillLevelUsed <= 0) {
      return failWith('skill_level_missing', `cfgFromMemory 未提供技能 ${skillId} 的等级（cfg.skillLevels[${JSON.stringify(skillId)}]=${JSON.stringify(cfgSkillLevels[skillId])}）；引擎默认 10 级属猜测，不计算`, { skill_id: skillId, skill_level: cfgSkillLevels[skillId] ?? null, cfg_skill_levels: cfgSkillLevels }, { skill_id: skillId });
    }
  }
  if (typeof Engine.singleShot !== 'function') return failWith('engine_unavailable', 'sandbox.Engine.singleShot 不可用', {});

  const STATE_KEYS = Array.isArray(Engine.STATE_KEYS) ? Engine.STATE_KEYS.slice() : ['vulnerable', 'elite', 'immobilized', 'slowed', 'healthy', 'injured', 'bleeding', 'poisoned', 'burning', 'distant'];
  for (const k of STATE_KEYS) if (!(k in derived)) derived[k] = null;

  // 光环等级：仅当 aura=1 时用到。优先取当次 MageFlameAura 实例的 raw_fields.instance_raw.nbl
  // （status+0x38，行为取等级；光环暴伤按 L 计算）；若该值缺失，再取 cfgFromMemory 原始
  // cfg.skillLevels.s_aura（引擎既有的 cfg 输入）；两者都没有时不静默用引擎默认 10，而是把
  // auraLevel 当作未知量，按 1..10 做敏感性检查。
  const skillLevels = isObj(cfg.skillLevels) ? cfg.skillLevels : {};
  const buildAuraLevel = Number.isFinite(Number(skillLevels.s_aura)) ? Math.max(1, Math.min(10, Math.round(Number(skillLevels.s_aura)))) : null;
  const observedAuraLevel = det.aura === 1 && Number.isInteger(det.auraLevel) ? det.auraLevel : null;
  let auraLevelDet = null;
  let auraLevelSource = null;
  if (det.aura === 1) {
    if (observedAuraLevel !== null) {
      auraLevelDet = observedAuraLevel;
      auraLevelSource = 'observed: state.actors[attacker].statuses[MageFlameAura].raw_fields.instance_raw.nbl';
    } else if (buildAuraLevel !== null) {
      auraLevelDet = buildAuraLevel;
      auraLevelSource = 'cfg.skillLevels.s_aura（cfgFromMemory 构筑输入）';
    } else {
      auraLevelSource = '观测 MageFlameAura.raw_fields.instance_raw.nbl 缺失且 cfg.skillLevels.s_aura 缺失 ⇒ auraLevel 不可观测';
    }
    optBasis.auraLevel = auraLevelDet !== null
      ? `aura=1，${auraLevelSource} ⇒ auraLevel=${auraLevelDet}`
      : `aura=1，${auraLevelSource} ⇒ 按 1..10 做敏感性检查`;
  } else if (det.aura === 0) {
    optBasis.auraLevel = 'aura=0，光环等级无关';
  } else {
    optBasis.auraLevel = 'aura 不可观测；按 1..10 做敏感性检查';
  }

  // 未知输入基线（0 / 省略）与候选维度。
  const baseStates = {};
  for (const k of STATE_KEYS) baseStates[k] = derived[k] === 1 ? 1 : 0;
  const baseVals = {
    critHit: critical === true ? 1 : 0,
    stacks: det.stacks !== null ? det.stacks : 0,
    manaFill: det.manaFill !== null ? det.manaFill : 0,
    reckoningStacks: det.reckoningStacks !== null ? det.reckoningStacks : 0,
    momentum: det.momentum !== null ? det.momentum : 0,
    potionBuff: det.potionBuff !== null ? det.potionBuff : 0,
    brittleStacks: det.brittleStacks !== null ? det.brittleStacks : 0,
    chi: 0,
    near: 0,
  };
  if (det.aura !== null) baseVals.aura = det.aura;
  if (det.aura === 1 && auraLevelDet !== null) baseVals.auraLevel = auraLevelDet;

  const brittleMax = Math.max(1, Math.round(Number(D && D.MECHANICS && D.MECHANICS.status && D.MECHANICS.status.brittle && D.MECHANICS.status.brittle.max) || 10));
  const electroMax = Math.max(1, Math.round(Number(D && D.MECHANICS && D.MECHANICS.status && D.MECHANICS.status.electrostatic && D.MECHANICS.status.electrostatic.max) || 10));
  const castMax = castIndexLimit(D);
  const legendaries = Array.isArray(cfg.legendaries) ? cfg.legendaries : [];
  const hasVessel = legendaries.includes('vessel');
  const hasSoul = legendaries.includes('souldevour');
  const castRel = castIndexRelevance(D, cfg, skillId);
  const auraTestLevel = buildAuraLevel !== null ? buildAuraLevel : 10;

  optBasis.brittleStacks = det.brittleStacks === null
    ? '目标脆裂层数不可确定（目标 statuses 缺失或含未分类状态）；按 0..上限检查是否影响选段值'
    : det.brittleStacks > 0
      ? `当次 target.statuses 的 ${TARGET_BRITTLE_STATUS} stacks 合计=${det.brittleStacks}`
      : `当次 target.statuses 无 ${TARGET_BRITTLE_STATUS} ⇒ brittleStacks=0`;
  optBasis.brittleZone = det.brittleStacks === null || det.brittleStacks > 0
    ? '脆裂乘区归属（crit/taken）不由观测给出；按引擎两种取值检查是否影响选段值'
    : 'brittleStacks=0，脆裂乘区归属无关';
  optBasis.chi = hasVessel
    ? '构筑 legendaries 含 vessel（无尽流之器），真气层数不在契约观测字段中；按 1..30 检查是否影响选段值'
    : '构筑 legendaries 不含 vessel（无尽流之器）⇒ chi 无作用（engine.js:2237-2238），无需观测';
  optBasis.near = hasSoul
    ? '构筑 legendaries 含 souldevour（噬魂肩甲），近敌数不在契约观测字段中；按 1..10 检查是否影响选段值'
    : '构筑 legendaries 不含 souldevour（噬魂肩甲）⇒ near 无作用（engine.js:2239），无需观测';
  optBasis.castIndex = castRel.why;

  const dims = [];
  const addDim = (kind, option, over, id) => dims.push({ kind, option, state: kind === 'state' ? option : undefined, over, id: id || option });
  for (const k of STATE_KEYS) if (derived[k] === null) addDim('state', k, { states: { [k]: 1 } });
  if (critical === null) addDim('option', 'critHit', { critHit: 1 });
  if (det.stacks === null) {
    addDim('option', 'stacks', { stacks: 1 }, 'stacks=1');
    addDim('option', 'stacks', { stacks: electroMax }, `stacks=${electroMax}`);
  }
  if (det.manaFill === null) {
    addDim('option', 'manaFill', { manaFill: 0.25 }, 'manaFill=0.25');
    addDim('option', 'manaFill', { manaFill: 0.5 }, 'manaFill=0.5');
    addDim('option', 'manaFill', { manaFill: 1 }, 'manaFill=1');
  }
  if (det.reckoningStacks === null) {
    addDim('option', 'reckoningStacks', { reckoningStacks: 1 }, 'reckoningStacks=1');
    addDim('option', 'reckoningStacks', { reckoningStacks: 10 }, 'reckoningStacks=10');
    addDim('option', 'reckoningStacks', { reckoningStacks: 50 }, 'reckoningStacks=50');
  }
  if (det.aura === null) addDim('option', 'aura', { aura: 1, auraLevel: auraTestLevel }, 'aura=1');
  if (det.aura === null || (det.aura === 1 && auraLevelDet === null)) {
    for (let L = 1; L <= 10; L++) addDim('option', 'auraLevel', { aura: 1, auraLevel: L }, `auraLevel=${L}`);
  }
  if (det.momentum === null) addDim('option', 'momentum', { momentum: 1 });
  if (det.potionBuff === null) addDim('option', 'potionBuff', { potionBuff: 1 });
  if (det.brittleStacks === null) {
    for (const zone of ['crit', 'taken']) {
      addDim('option', 'brittleStacks', { brittleStacks: 1, brittleZone: zone }, `brittleStacks=1,${zone}`);
      addDim('option', 'brittleStacks', { brittleStacks: brittleMax, brittleZone: zone }, `brittleStacks=${brittleMax},${zone}`);
    }
  } else if (det.brittleStacks > 0) {
    for (const zone of ['crit', 'taken']) addDim('option', 'brittleZone', { brittleZone: zone }, `brittleZone=${zone}`);
  }
  if (hasVessel) {
    addDim('option', 'chi', { chi: 1 }, 'chi=1');
    addDim('option', 'chi', { chi: 30 }, 'chi=30');
  }
  if (hasSoul) {
    addDim('option', 'near', { near: 1 }, 'near=1');
    addDim('option', 'near', { near: 10 }, 'near=10');
  }
  if (castRel.relevant) for (let i = 1; i <= castMax; i++) addDim('option', 'castIndex', { castIndex: i }, `castIndex=${i}`);

  const makeOpts = (overs) => {
    const vals = Object.assign({}, baseVals);
    const st = Object.assign({}, baseStates);
    for (const ov of overs) {
      if (!ov) continue;
      if (ov.states) Object.assign(st, ov.states);
      for (const k of ['critHit', 'stacks', 'manaFill', 'reckoningStacks', 'aura', 'auraLevel', 'momentum', 'potionBuff', 'brittleStacks', 'brittleZone', 'chi', 'near', 'castIndex']) {
        if (own(ov, k)) vals[k] = ov[k];
      }
    }
    const o = { states: st };
    for (const k of ['critHit', 'stacks', 'manaFill', 'reckoningStacks', 'aura', 'auraLevel', 'momentum', 'potionBuff', 'brittleStacks', 'brittleZone', 'chi', 'near', 'castIndex']) {
      if (vals[k] !== undefined && vals[k] !== null) o[k] = vals[k];
    }
    // 触发通道：爆燃等触发伤害继承触发它的技能上下文（源技能 type/critRef），由 singleShot.triggers 给出。
    if (!isDot) o.triggers = { detonate: 1 };
    return o;
  };

  const scenarios = [{ id: 'base', kind: 'base', over: [] }];
  for (const d of dims) scenarios.push({ id: d.id, kind: d.kind, option: d.option, state: d.state, over: [d.over] });
  // 交互场景：所有不可观测输入取非基线值，并轮换 castIndex。
  const comboStates = {};
  for (const k of STATE_KEYS) if (derived[k] === null) comboStates[k] = 1;
  const comboOver = {
    states: comboStates,
    critHit: critical === null ? 1 : baseVals.critHit,
    stacks: det.stacks === null ? electroMax : baseVals.stacks,
    manaFill: det.manaFill === null ? 1 : baseVals.manaFill,
    reckoningStacks: det.reckoningStacks === null ? 50 : baseVals.reckoningStacks,
    aura: det.aura === null ? 1 : baseVals.aura,
    momentum: det.momentum === null ? 1 : baseVals.momentum,
    potionBuff: det.potionBuff === null ? 1 : baseVals.potionBuff,
    brittleStacks: det.brittleStacks === null ? brittleMax : det.brittleStacks,
    brittleZone: 'taken',
    chi: hasVessel ? 30 : 0,
    near: hasSoul ? 10 : 0,
  };
  if (det.aura === null) comboOver.auraLevel = auraTestLevel;
  else if (det.aura === 1 && auraLevelDet === null) comboOver.auraLevel = 1;
  scenarios.push({ id: 'combined', kind: 'combined', over: [comboOver] });
  if (castRel.relevant) for (let i = 1; i <= castMax; i++) scenarios.push({ id: `combined,castIndex=${i}`, kind: 'combined', over: [comboOver, { castIndex: i }] });

  // DoT：用引擎 dotTick 的观测模式（tick_base 为游戏已烘焙的每跳基数）算这一跳；无 ±10% 浮动带。
  let evalSkillId = skillId;
  let dotEval = null;
  if (isDot) {
    if (typeof Engine.dotTick !== 'function') return failWith('engine_unavailable', 'Engine.dotTick 不可用，不能计算 DoT 单跳', {});
    const carrier = pickDotCarrier(D, cfg, dotInfo && dotInfo.ele);
    if (!carrier) return failWith('engine_unavailable', '找不到可用于建立 DoT 乘区上下文的技能载体', {});
    evalSkillId = carrier.id;
    dotEval = {
      rate: dotInfo.rate,
      dotArg: { tickBase: dotInfo.tickBase, tickRate: dotInfo.rate, ele: dotInfo.ele, canCrit: dotInfo.canCrit, stacks: dotInfo.stacks },
    };
  }

  let ref = null;
  let firstDiff = null;
  let baseShot = null;
  let baseOpts = null;
  let engineCalls = 0;
  let matchingScenarios = 0;
  for (const sc of scenarios) {
    const opts = makeOpts(sc.over);
    let shot;
    try {
      shot = Engine.singleShot(cfg, evalSkillId, opts);
      engineCalls++;
    } catch (e) {
      return failWith('engine_error', `Engine.singleShot(cfg, ${evalSkillId}) 执行失败: ${e && e.message ? e.message : e}`, { skill_id: evalSkillId, scenario: sc.id }, { engine_error: String(e && e.message ? e.message : e), scenario: sc.id });
    }
    if (sc.id === 'base') { baseShot = shot; baseOpts = opts; }
    let matches = [];
    if (isDot) {
      if (!shot || !shot.agg || !shot.ctx) return failWith('engine_error', 'Engine.singleShot 未返回 agg/ctx，不能计算 DoT', { scenario: sc.id }, {});
      let perTick;
      try { perTick = Engine.dotTick(shot.agg, dotEval.dotArg, shot.ctx) * dotEval.rate; } catch (e) { return failWith('engine_error', `Engine.dotTick 执行失败: ${e && e.message ? e.message : e}`, { scenario: sc.id }, { engine_error: String(e && e.message ? e.message : e), scenario: sc.id }); }
      if (!Number.isFinite(perTick)) return failWith('engine_error', 'Engine.dotTick 返回非有限值，不能生成范围', { scenario: sc.id }, {});
      matches = [{ index: 0, part: { ele: dotEval.dotArg.ele, pct: null, value: perTick, dot: true }, value: perTick }];
    } else {
      if (!shot || !shot.hz || !Array.isArray(shot.hz.parts)) return failWith('engine_error', 'Engine.singleShot 未返回 hz.parts，不能提取范围', { scenario: sc.id }, {});
      shot.hz.parts.forEach((p, i) => {
        // binding 与引擎段的角色必须一致：直伤只选普通段，non_direct_effect 只选引擎
        // 明确标记的 ball 段。相同百分比本身不够，不能用它给未知触发路径借一个公式。
        const roleMatches = bindingKind === 'non_direct_effect' ? p && p.ball === true : p && !p.ball;
        if (roleMatches && Number.isFinite(p.pct) && Math.abs(p.pct / 100 - observedScaling) <= SCALING_TOLERANCE) matches.push({ index: i, part: p, value: p.value });
      });
      // 触发伤害（爆燃等）：在技能本身的段都不匹配时，匹配 active 触发通道（继承触发技能上下文）。
      if (!matches.length && Array.isArray(shot.triggers)) {
        shot.triggers.forEach((tr, ti) => {
          if (!tr || tr.active !== true || tr.pct == null) return;
          if (bindingKind !== 'direct_effect' && bindingKind !== 'triggered_effect') return;
          if (Math.abs(Number(tr.pct) / 100 - observedScaling) > SCALING_TOLERANCE) return;
          if (damageType && tr.ele && String(tr.ele).toLowerCase() !== damageType) return;
          if (!Number.isFinite(tr.total)) return;
          matches.push({ index: 100 + ti, part: { ele: tr.ele, pct: tr.pct, value: tr.total, trigger: tr.id, triggerMeta: tr, zones: Array.isArray(tr.zones) ? tr.zones : [] }, value: tr.total });
        });
      }
    }
    if (!matches.length) continue;
    matchingScenarios++;
    const distinct = new Set(matches.map((m) => m.value));
    if (distinct.size > 1) {
      return failWith('scaling_ambiguous', `场景 ${sc.id} 中有多个倍率匹配 observed_scaling=${observedScaling} 的段，且引擎值不同（${[...distinct].join(', ')}）；不能猜是哪一段`, { observed_scaling: observedScaling, scenario: sc.id, matched: matches.map((m) => ({ part_index: m.index, pct: m.part.pct, value: m.value })) }, { engine_parts: describeParts(shot), scenario: sc.id });
    }
    const m = matches[0];
    if (ref === null) {
      ref = { scenario: sc, shot, opts, matches, value: m.value };
    } else if (m.value !== ref.value) {
      if (!firstDiff) firstDiff = { scenario: sc, value: m.value, refValue: ref.value };
      break; // 场景顺序：base → 单维 → combined；首个差异即最直接依赖
    }
  }

  if (firstDiff) {
    const sc = firstDiff.scenario;
    const baseDetails = {
      observed_scaling: observedScaling,
      reference_value: ref.value,
      alternative_value: firstDiff.value,
      alternative_scenario: sc.id,
      reference_scenario: ref.scenario.id,
      unknown_states: STATE_KEYS.filter((k) => derived[k] === null),
      unknown_options: ['critHit', 'stacks', 'manaFill', 'reckoningStacks', 'aura', 'auraLevel', 'momentum', 'potionBuff', 'brittleStacks', 'chi', 'near', 'castIndex'].filter((k) => {
        if (k === 'critHit') return critical === null;
        if (k === 'aura') return det.aura === null;
        if (k === 'auraLevel') return det.aura === null || (det.aura === 1 && auraLevelDet === null);
        if (k === 'stacks') return det.stacks === null;
        if (k === 'manaFill') return det.manaFill === null;
        if (k === 'reckoningStacks') return det.reckoningStacks === null;
        if (k === 'momentum') return det.momentum === null;
        if (k === 'potionBuff') return det.potionBuff === null;
        if (k === 'brittleStacks') return det.brittleStacks === null;
        if (k === 'brittleZone') return det.brittleStacks === null || det.brittleStacks > 0;
        if (k === 'chi') return hasVessel;
        if (k === 'near') return hasSoul;
        if (k === 'castIndex') return castRel.relevant;
        return false;
      }),
      missing_paths: ctx.missingPaths,
    };
    const ev = { state_basis: stateBasis, option_basis: optBasis };
    if (sc.kind === 'state') {
      return failWith('unobservable_state', `状态 ${sc.state} 无法从 effect_call 原始读数确定（${stateBasis[sc.state]}）；该状态会改变 Engine.singleShot 的选段值，故不可计算`, Object.assign({ dependency: sc.state, kind: 'state' }, baseDetails), ev);
    }
    if (sc.kind === 'option') {
      const isCrit = sc.option === 'critHit';
      return failWith(isCrit ? 'unobservable_critical' : 'unobservable_option', `${isCrit ? 'result.critical' : '动态量 ' + sc.option} 无法从观测确定（${optBasis[sc.option] || '无观测来源'}）；会改变 Engine.singleShot 的选段值，故不可计算`, Object.assign({ dependency: sc.option, kind: 'option' }, baseDetails), ev);
    }
    return failWith('unobservable_dependency', '多个不可观测输入的组合会改变 Engine.singleShot 的选段值，故不可计算', Object.assign({ dependency: 'combined' }, baseDetails), ev);
  }

  if (ref === null) {
    if (bindingKind === 'non_direct_effect') {
      return failWith('unsupported_non_direct_effect', `effect.is_direct=false 的观测倍率 ${observedScaling} 没有对应的已建模非直伤段；不能改用直伤段或其它技能公式`, { observed_scaling: observedScaling, skill_id: skillId, tolerance: SCALING_TOLERANCE, base_parts: describeParts(baseShot) }, { base_parts: describeParts(baseShot), base_opts: baseOpts });
    }
    return failWith('scaling_unmapped', `observed_scaling=${observedScaling} 在 Engine.singleShot(${skillId}) 的任何候选段中都没有 pct/100 匹配（容差 ${SCALING_TOLERANCE}）；不按 maxScaling/等级反推，也不猜技能`, { observed_scaling: observedScaling, skill_id: skillId, tolerance: SCALING_TOLERANCE, base_parts: describeParts(baseShot) }, { base_parts: describeParts(baseShot), base_opts: baseOpts });
  }

  // 范围：直接由 Engine.singleShot 返回的选段 value 与 D.MECHANICS.spread 派生。
  const spread = D && D.MECHANICS && D.MECHANICS.spread;
  if (!isObj(spread) || !Number.isFinite(spread.min) || !Number.isFinite(spread.max) || spread.min <= 0 || spread.max < spread.min) {
    return failWith('spread_unavailable', 'D.MECHANICS.spread 不可用；不硬编码 0.9–1.1，拒绝生成范围', { spread: spread ?? null }, {});
  }
  const close = (x, y) => Math.abs(x - y) <= 1e-9;
  const rangeSpread = isDot ? { min: 1, max: 1 } : spread;
  const ranges = ref.matches.map((m) => {
    const value = m.value;
    const lo = value * rangeSpread.min;
    const hi = value * rangeSpread.max;
    const rMin = Math.round(lo);
    const rMax = Math.round(hi);
    return {
      part_index: m.index,
      ele: m.part.ele,
      pct: m.part.pct,
      ...(m.part.ball ? { ball: true } : {}),
      ...(m.part.trigger ? { trigger: m.part.trigger } : {}),
      ...(m.part.dot ? { dot: true } : {}),
      value,
      expectedRange: [lo, hi],
      roundedRange: [rMin, rMax],
    };
  });
  const primary = ranges[0];
  const inRange = amount >= primary.roundedRange[0] && amount <= primary.roundedRange[1];
  const result = inRange ? 'in_range' : 'outside';
  const ratio = primary.value !== 0 ? amount / primary.value : null;

  // 附加不变量自检（仅防自身计算错，不改结果语义）。
  if (!isDot && !ref.matches[0].part.trigger && (ref.shot.hz.parts[ref.matches[0].index].value !== primary.value || !close(primary.expectedRange[0], primary.value * spread.min))) {
    return failWith('internal_range_mismatch', '内部范围提取与 Engine.singleShot 返回不一致', {}, {});
  }

  const evidence = Object.assign({}, evidenceBase, {
    contract: CONTRACT,
    archive_id: manifest.archive_id,
    hit_id: hitId,
    binding_kind: bindingKind,
    capture_point: 'effect_call',
    effect_ref: ctx.effectRef,
    ability_runtime_name: ctx.abilityName,
    source: evidenceBase.source,
    skill_id: skillId,
    skill_level_used: skillLevelUsed,
    skill_level_source: 'cfgFromMemory 的 cfg.skillLevels[skill_id]（未做等级反推；缺失即拒绝）',
    observed_scaling: observedScaling,
    scaling_tolerance: SCALING_TOLERANCE,
    matched_part_indices: ref.matches.map((m) => m.index),
    ...(ref.matches[0].part.trigger ? { matched_trigger: ref.matches[0].part.trigger } : {}),
    ...(isDot ? { dot: Object.assign({}, evidenceBase.dot || {}, { status_instance_id: dotInfo.statusInstanceId, estimate_method: 'Engine.dotTick(观测 tickBase 模式) × tick_rate' }) } : {}),
    engine_value: primary.value,
    amount,
    ratio,
    result_rule: isDot ? 'Math.round(engine_value) == result.amount（DoT 无随机浮动带）' : 'Math.round(engine_value*spread.min) <= result.amount <= Math.round(engine_value*spread.max)',
    spread: { min: rangeSpread.min, max: rangeSpread.max },
    engine_parts: describeParts(ref.shot),
    engine_hits: ref.shot.hz.hits ?? null,
    engine_total: ref.shot.hz.total ?? null,
    engine_per_hit: ref.shot.hz.perHit ?? null,
    states_used: Object.assign({}, ref.opts.states),
    states_determined: Object.assign({}, derived),
    state_basis: Object.assign({}, stateBasis),
    opts_used: Object.assign({}, ref.opts),
    option_basis: Object.assign({}, optBasis),
    aura_level_determined: auraLevelDet,
    aura_level_source: auraLevelSource,
    option_relevance: { vessel: hasVessel, souldevour: hasSoul, cast_index: castRel },
    build: {
      attacker_id: obs.build.attacker_id,
      linked_at: obs.build.linked_at,
      snapshot_ref: obs.build.snapshot_ref,
      cfg_class_key: cfg.classKey,
      cfg_legendaries: legendaries.slice(),
      build_hero: isObj(manifest.build) ? manifest.build.hero ?? null : null,
      cfg_build: ctx.cfgBuild || null,
    },
    completeness: { status: mlStatusOf(ctx), missing: ctx.missingPaths.slice() },
    sensitivity: {
      matching_scenarios: matchingScenarios,
      scenario_count: scenarios.length,
      engine_calls: engineCalls,
      note: '所有不可观测的 states/动态量在候选取值下选段值必须一致；否则拒绝',
    },
    source_ability_map: { source_runtime_name: ctx.sourceName, effect_ability_runtime_name: ctx.abilityName, skill_id: skillId },
  });

  const matchedPart = ref.matches[0].part || {};
  const matchedTrigger = matchedPart.triggerMeta || null;
  const matchedZones = Array.isArray(matchedPart.zones) ? matchedPart.zones : [];
  const trigView = matchedTrigger ? buildTriggerView(matchedTrigger, { sourceSkillId: skillId, sourceSkillName: skillNameOf(D, cfg, skillId) }) : null;
  const out = {
    ok: true,
    contract: CONTRACT,
    hit_id: hitId,
    mode: 'observed',
    amount,
    expectedRange: primary.expectedRange,
    expectedRangeRounded: primary.roundedRange,
    ranges,
    zones: matchedZones,
    result,
    evidence,
    // 展示整理：与本次判定使用同一段 zones 与同一个引擎值（不另行计算）。
    ...(trigView ? { trigger: trigView } : {}),
    breakdown: isDot
      ? { available: false, reason: '持续伤害单跳按状态实例的 tick_base 观测值计算，引擎未提供逐项乘区拆解。', steps: [] }
      : buildZoneBreakdown(matchedZones, primary.value, trigView),
  };
  out.verdict = verdictFor(out);
  return out;
}

function skillNameOf(D, cfg, skillId) {
  const classes = (D && D.CLASSES) || {};
  const order = [];
  if (cfg && cfg.classKey && classes[cfg.classKey]) order.push(classes[cfg.classKey]);
  for (const k of Object.keys(classes)) if (!cfg || k !== cfg.classKey) order.push(classes[k]);
  for (const cls of order) {
    for (const g of ['basics', 'strongs', 'specials']) {
      const list = Array.isArray(cls && cls[g]) ? cls[g] : [];
      for (const ab of list) if (ab && ab.id === skillId) return String(ab.name == null ? '' : ab.name).trim() || skillId;
    }
  }
  return skillId;
}

function mlStatusOf(ctx) {
  const c = ctx.obs && ctx.obs.completeness;
  return isObj(c) && typeof c.status === 'string' ? c.status : null;
}

function validateCollection(manifest, mv, observations) {
  if (!Array.isArray(observations)) return { rejection: makeReject('invalid_arguments', 'observations 必须为数组', undefined, { evidence: { archive_id: manifest.archive_id } }) };
  const seen = new Set();
  const list = [];
  for (let i = 0; i < observations.length; i++) {
    const o = observations[i];
    if (!isObj(o)) return { rejection: makeReject('invalid_observation', `observations[${i}] 必须为对象`, undefined, { evidence: { archive_id: manifest.archive_id } }) };
    if (o.contract !== CONTRACT) {
      return { rejection: makeReject('unsupported_contract_version', `observations[${i}].contract=${JSON.stringify(o.contract)}，仅支持 ${CONTRACT}`, { line: i + 1, received: o.contract }, { contract: typeof o.contract === 'string' ? o.contract : CONTRACT, evidence: { archive_id: manifest.archive_id } }) };
    }
    if (typeof o.hit_id !== 'string' || !o.hit_id) return { rejection: makeReject('invalid_observations_file', `observations[${i}].hit_id 必须为非空字符串`, { line: i + 1 }, { evidence: { archive_id: manifest.archive_id } }) };
    if (seen.has(o.hit_id)) return { rejection: makeReject('duplicate_hit_id', `observations 中 hit_id=${o.hit_id} 重复`, { hit_id: o.hit_id, line: i + 1 }, { evidence: { archive_id: manifest.archive_id } }) };
    seen.add(o.hit_id);
    if (o.archive_id !== manifest.archive_id) {
      return { rejection: makeReject('archive_id_mismatch', `observations[${i}].archive_id=${JSON.stringify(o.archive_id)} 与 manifest.archive_id=${JSON.stringify(manifest.archive_id)} 不一致`, { line: i + 1 }, { hit_id: o.hit_id, evidence: { archive_id: manifest.archive_id } }) };
    }
    list.push(o);
  }
  return { list };
}

function selectFromText(manifest, text, hitId) {
  if (typeof hitId !== 'string' || !hitId) return { rejection: makeReject('invalid_hit_id', 'hit_id 必须为非空字符串', undefined, { evidence: { archive_id: manifest.archive_id } }) };
  const lines = String(text).split(/\r?\n/);
  const observations = [];
  const seen = new Set();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    let o;
    try { o = JSON.parse(line); } catch (e) {
      return { rejection: makeReject('invalid_observations_jsonl', `observations.jsonl 第 ${i + 1} 行 JSON 解析失败: ${e && e.message ? e.message : e}`, { line: i + 1 }, { evidence: { archive_id: manifest.archive_id } }) };
    }
    if (!isObj(o)) return { rejection: makeReject('invalid_observations_jsonl', `observations.jsonl 第 ${i + 1} 行必须为 JSON 对象`, { line: i + 1 }, { evidence: { archive_id: manifest.archive_id } }) };
    if (o.contract !== CONTRACT) {
      return { rejection: makeReject('unsupported_contract_version', `observations.jsonl 第 ${i + 1} 行 contract=${JSON.stringify(o.contract)}，仅支持 ${CONTRACT}`, { line: i + 1, received: o.contract }, { contract: typeof o.contract === 'string' ? o.contract : CONTRACT, hit_id: typeof o.hit_id === 'string' ? o.hit_id : null, evidence: { archive_id: manifest.archive_id } }) };
    }
    if (typeof o.hit_id !== 'string' || !o.hit_id) return { rejection: makeReject('invalid_observations_file', `observations.jsonl 第 ${i + 1} 行 hit_id 必须为非空字符串`, { line: i + 1 }, { evidence: { archive_id: manifest.archive_id } }) };
    if (seen.has(o.hit_id)) return { rejection: makeReject('duplicate_hit_id', `observations.jsonl 中 hit_id=${o.hit_id} 重复`, { hit_id: o.hit_id, line: i + 1 }, { evidence: { archive_id: manifest.archive_id } }) };
    seen.add(o.hit_id);
    if (o.archive_id !== manifest.archive_id) {
      return { rejection: makeReject('archive_id_mismatch', `observations.jsonl 第 ${i + 1} 行 archive_id=${JSON.stringify(o.archive_id)} 与 manifest.archive_id=${JSON.stringify(manifest.archive_id)} 不一致`, { line: i + 1, hit_id: o.hit_id, evidence: { archive_id: manifest.archive_id } }) };
    }
    observations.push(o);
  }
  const found = observations.filter((o) => o.hit_id === hitId);
  if (found.length === 0) {
    return { rejection: makeReject('hit_not_found', `observations.jsonl 中不存在 hit_id=${hitId}`, { hit_id: hitId, observation_count: observations.length }, { hit_id: hitId, evidence: { archive_id: manifest.archive_id } }) };
  }
  return { observation: found[0], observations };
}

/**
 * 创建观测消费者。
 *
 * @param {object} sandbox 与 probe-bridge 相同的 vm context（需含 window.Engine / window.DESKRAWL_DATA）
 * @param {object} D       window.DESKRAWL_DATA
 * @param {object} AF      window.AffixMath（保留签名；消费侧不重新实现构筑换算）
 * @param {(req:{memory:object})=>object|Promise<object>} cfgFromMemory 只把 manifest.build 交给既有引擎构筑读取
 *
 * 返回：
 *   contract
 *   evaluate({manifest, observation})                 // 单条 obs（也可传 {manifest, observations, hit_id}）
 *   evaluateArchive(archiveDir, hit_id)               // 读 <archiveDir>/manifest.json 与声明的 observations.jsonl
 * 同步/异步：若 cfgFromMemory 同步返回 cfg，则返回纯数据；若返回 Promise，则返回 Promise。
 */
export function createObservationConsumer(sandbox, D, AF, cfgFromMemory) {
  const Engine = sandbox && (sandbox.Engine || (sandbox.window && sandbox.window.Engine));
  const DATA = D || (sandbox && sandbox.window && sandbox.window.DESKRAWL_DATA);
  if (!Engine || typeof Engine.singleShot !== 'function') throw new Error('createObservationConsumer: sandbox 中缺少 Engine.singleShot');
  if (typeof cfgFromMemory !== 'function') throw new Error('createObservationConsumer: 需要 cfgFromMemory 函数');
  const cfgCache = new WeakMap();
  // raw build → engine-ready cfg 的转换结果按 manifest.build 缓存：同一归档内多条观测共用同一份
  // enr（buildProbeEnr 只做形态转换，不修改入参），既避免重复转换也避免重复扣减符文套装。
  const convertedCfgCache = new WeakMap();

  function loadCfg(manifest) {
    const build = manifest.build;
    const cached = cfgCache.get(build);
    if (cached !== undefined) return cached;
    const raw = cfgFromMemory({ memory: build });
    if (isThenable(raw)) {
      const p = Promise.resolve(raw).catch((e) => { cfgCache.delete(build); throw e; });
      cfgCache.set(build, p);
      return p;
    }
    cfgCache.set(build, raw);
    return raw;
  }

  function finish(manifest, mv, obs) {
    const prepared = prepareObservation(manifest, mv, obs);
    if (prepared.rejection) return prepared.rejection;
    const ctx = prepared.ctx;
    const handleRaw = (raw) => {
      if (isObj(raw) && raw.ok === false) {
        return ctx.fail('cfg_unavailable', `cfgFromMemory 失败: ${raw.error || '未提供错误信息'}`, { from: 'cfgFromMemory' }, { evidence: {} });
      }
      let cfg = raw;
      if (isObj(cfg) && !cfg.classKey) {
        if (isObj(cfg.cfg)) cfg = cfg.cfg;
        else if (isObj(cfg.result)) cfg = cfg.result;
      }
      // 唯一的 raw build → Engine.singleShot 输入转换：复用旧 probe.mjs 的 buildProbeEnr
      // （pools / 装备 / 符文 / 传奇 / 天赋交回引擎的唯一口径）。它不含任何状态或技能等级反推。
      if (isObj(cfg) && typeof cfg.classKey === 'string' && !hasEngineCfgShape(cfg)) {
        const rawShape = {
          skills: Array.isArray(cfg.skills) ? 'array' : typeof cfg.skills,
          legendaries: Array.isArray(cfg.legendaries) ? 'array' : typeof cfg.legendaries,
          talents: Array.isArray(cfg.talents) ? 'array' : typeof cfg.talents,
          enemy: isObj(cfg.enemy) ? 'object' : typeof cfg.enemy,
          equippedSets: Array.isArray(cfg.equippedSets) ? 'array' : typeof cfg.equippedSets,
        };
        try {
          const shapeKey = isObj(manifest.build) ? manifest.build : null;
          let converted = shapeKey ? convertedCfgCache.get(shapeKey) : null;
          if (!converted) {
            converted = buildProbeEnr(DATA, sandbox, manifest, cfg);
            if (shapeKey) convertedCfgCache.set(shapeKey, converted);
          }
          cfg = converted;
          ctx.cfgBuild = {
            source: 'cfgFromMemory 原始构筑 cfg',
            adapter: 'probe.mjs#buildProbeEnr（同一份唯一映射，未复制）',
            adapters_applied: ['buildProbeEnr'],
            raw_shape: rawShape,
            output_shape: { skills: isObj(cfg.skills) ? 'object' : typeof cfg.skills, legendaries: Array.isArray(cfg.legendaries) ? cfg.legendaries.length : null, talents: isObj(cfg.talents) ? Object.keys(cfg.talents).length : null, equippedSets: Array.isArray(cfg.equippedSets) ? cfg.equippedSets.length : null, enemy: isObj(cfg.enemy) ? 'object' : typeof cfg.enemy },
            note: '只做构筑形态转换；不使用 inferSkillLevels / snapshotInfo / inferTargetStates，不改 skillLevels',
          };
        } catch (e) {
          return ctx.fail('cfg_adapter_failed', `buildProbeEnr 转换 manifest.build 对应 cfg 失败: ${e && e.message ? e.message : e}`, { adapter: 'buildProbeEnr' }, { evidence: { cfg_build: { adapter: 'buildProbeEnr', error: String(e && e.message ? e.message : e), raw_shape: rawShape } } });
        }
      } else if (isObj(cfg)) {
        ctx.cfgBuild = {
          source: 'cfgFromMemory（已为 engine-ready 形态）',
          adapter: null,
          adapters_applied: [],
          note: '未调用 buildProbeEnr，避免二次扣减符文套装',
        };
      }
      return runEngine(ctx, cfg, Engine, DATA);
    };
    let raw;
    try {
      raw = loadCfg(manifest);
    } catch (e) {
      return ctx.fail('cfg_unavailable', `cfgFromMemory 读取 manifest.build 失败: ${e && e.message ? e.message : e}`, { from: 'cfgFromMemory' }, { evidence: {} });
    }
    if (isThenable(raw)) return Promise.resolve(raw).then(handleRaw, (e) => ctx.fail('cfg_unavailable', `cfgFromMemory 读取 manifest.build 失败: ${e && e.message ? e.message : e}`, { from: 'cfgFromMemory' }, { evidence: {} }));
    return handleRaw(raw);
  }

  function evaluate(input) {
    if (!isObj(input)) return makeReject('invalid_arguments', 'evaluate 需要一个对象参数');
    const mv = validateManifest(input.manifest);
    if (mv.rejection) return mv.rejection;
    const manifest = input.manifest;
    if (input.observation !== undefined) return finish(manifest, mv, input.observation);
    if (input.observations !== undefined) {
      const sel = validateCollection(manifest, mv, input.observations);
      if (sel.rejection) return sel.rejection;
      const hitId = input.hit_id;
      if (typeof hitId !== 'string' || !hitId) return makeReject('invalid_hit_id', 'hit_id 必须为非空字符串', undefined, { evidence: { archive_id: manifest.archive_id } });
      const found = sel.list.filter((o) => o.hit_id === hitId);
      if (found.length === 0) return makeReject('hit_not_found', `observations 中不存在 hit_id=${hitId}`, { hit_id: hitId, observation_count: sel.list.length }, { hit_id: hitId, evidence: { archive_id: manifest.archive_id } });
      return finish(manifest, mv, found[0]);
    }
    return makeReject('invalid_arguments', 'evaluate 需要 observation，或 observations + hit_id', undefined, { evidence: { archive_id: manifest.archive_id } });
  }

  function evaluateArchive(archiveDir, hitId) {
    if (typeof archiveDir !== 'string' || !archiveDir) return makeReject('invalid_arguments', 'archiveDir 必须为非空字符串');
    const dir = path.resolve(archiveDir);
    const manifestPath = path.join(dir, 'manifest.json');
    let manifestText;
    try {
      manifestText = fs.readFileSync(manifestPath, 'utf8');
    } catch (e) {
      return makeReject('manifest_unreadable', `无法读取 ${manifestPath}: ${e && e.message ? e.message : e}`);
    }
    let manifest;
    try {
      manifest = JSON.parse(manifestText);
    } catch (e) {
      return makeReject('invalid_manifest_json', `manifest.json JSON 解析失败: ${e && e.message ? e.message : e}`);
    }
    const mv = validateManifest(manifest);
    if (mv.rejection) return mv.rejection;
    if (typeof hitId !== 'string' || !hitId) return makeReject('invalid_hit_id', 'hit_id 必须为非空字符串', undefined, { evidence: { archive_id: manifest.archive_id } });
    const obsPath = path.join(dir, manifest.observations.file);
    let text;
    try {
      text = fs.readFileSync(obsPath, 'utf8');
    } catch (e) {
      return makeReject('observations_file_missing', `无法读取 ${manifest.observations.file}（${obsPath}）: ${e && e.message ? e.message : e}`, { file: manifest.observations.file }, { evidence: { archive_id: manifest.archive_id } });
    }
    const sel = selectFromText(manifest, text, hitId);
    if (sel.rejection) return sel.rejection;
    return finish(manifest, mv, sel.observation);
  }

  return Object.freeze({ contract: CONTRACT, evaluate, evaluateArchive });
}

export default createObservationConsumer;
