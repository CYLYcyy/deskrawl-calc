/**
 * 观测契约消费侧回归（Node 22，无第三方依赖）。
 *
 *   node engine/observation.test.mjs
 *
 * 真实夹具：新版归档 20261231T032021032Z_Sorcerer-70。
 * 原 20261230 夹具已不在本机；这里直接使用新归档的 observations.jsonl，不再拼旧生产者形状。
 * 对新版生产者预期的 non_direct_effect，仅把实机 hit-17 的 binding/effect_ref 改为新版生产者
 * 将输出的事实（wl-143 / IsDirect=false），保留其余原始观测；不修改归档文件。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createObservationConsumer, verdictFor, CONTRACT, SUPPORTED_BINDING_KINDS } from './observation.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ARCHIVE_ROOT = process.env.DESKRAWL_ROBE_ARCHIVE_ROOT || 'C:\\Program Files\\Steam\\steamapps\\common\\Deskrawl\\BepInEx\\config\\DeskrawlProbe';
const ARCHIVE_ID = '20261231T032021032Z_Sorcerer-70';
const ARCHIVE_DIR = path.join(ARCHIVE_ROOT, ARCHIVE_ID);
if (!fs.existsSync(path.join(ARCHIVE_DIR, 'observations.jsonl'))) {
  console.error(`缺少新版真实归档：${path.join(ARCHIVE_DIR, 'observations.jsonl')}`);
  process.exit(2);
}
const results = [];
function check(name, fn) {
  try { fn(); results.push({ name, ok: true }); console.log(`  ok   ${name}`); }
  catch (e) { results.push({ name, ok: false }); console.log(`  FAIL ${name}\n       ${e && e.stack ? e.stack : e}`); }
}
function readJsonl(file) {
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
}

// cfgFromMemory 沿用 probe-bridge 的同一引擎数据加载入口。
const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext('var window = globalThis;', sandbox);
for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js', 'engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(HERE, f), 'utf8'), sandbox, { filename: f });
}
const D = sandbox.window.DESKRAWL_DATA;
const AF = sandbox.window.AffixMath;
let bridgeCalls = 0;
function syncCfg(req) {
  bridgeCalls++;
  assert.ok(req && req.memory && typeof req.memory === 'object', 'cfgFromMemory 必须接收 manifest.build');
  // 同步版本供主套件用；直接调用 bridge 子进程，避免把测试变成异步。
  const input = JSON.stringify({ id: 1, method: 'cfgFromMemory', params: { memory: req.memory } }) + '\n';
  const out = spawnSync(process.execPath, [path.join(HERE, 'bridge.mjs')], { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 60000 });
  if (out.error) throw out.error;
  const line = String(out.stdout || '').split(/\r?\n/).map((s) => { try { return JSON.parse(s); } catch { return null; } }).find((x) => x && x.id === 1);
  if (!line) throw new Error(`bridge 无回复: ${String(out.stderr || '').slice(-400)}`);
  if (!line.ok) throw new Error(line.error);
  return line.result;
}
const consumer = createObservationConsumer(sandbox, D, AF, syncCfg);
const rawManifest = JSON.parse(fs.readFileSync(path.join(ARCHIVE_DIR, 'manifest.json'), 'utf8'));
const all = readJsonl(path.join(ARCHIVE_DIR, 'observations.jsonl'));
const byId = (id) => structuredClone(all.find((o) => o.hit_id === id));
assert.ok(all.length >= 40 && rawManifest.observations, '新归档应含完整 observations 与声明');
const mf = rawManifest;

// 模拟新版生产者已编译后的输出；effect_ref/effect_instance_id 来自真实 wl-143 原生轨迹。
function upgraded(id) {
  const o = byId(id);
  assert.equal(o.effect.is_direct, false);
  assert.equal(o.evidence.native_operand_trace.wl_seq, 143);
  o.binding.kind = 'non_direct_effect';
  o.binding.effect_instance_id = 'wl-143';
  o.effect.effect_ref = 'wl-143';
  o.completeness.missing = o.completeness.missing.filter((m) => m.path !== 'binding.kind');
  return o;
}
const good = () => byId('hit-1');          // 暴击直伤，原始实测 27,920,797
const ball = () => upgraded('hit-17');      // 三发闪电球之一，原始实测 563,018

// 1. 现有直伤链路不得回归。
check('新归档 direct_effect 成功路径：逐段匹配、取整区间、判定在带内', () => {
  const r = consumer.evaluate({ manifest: mf, observation: good() });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.mode, 'observed');
  assert.equal(r.hit_id, 'hit-1');
  assert.equal(r.amount, 27920797);
  assert.equal(r.evidence.engine_value, 26747935);
  assert.equal(r.evidence.binding_kind, 'direct_effect');
  assert.equal(r.evidence.effect_ref, 'wl-5');
  assert.equal(r.evidence.skill_id, 's_storm');
  assert.deepEqual(r.expectedRangeRounded, [24073142, 29422729]);
  assert.equal(r.result, 'in_range');
  assert.equal(r.verdict.status, 'within');
  assert.equal(r.verdict.label, '0.9–1.1 内');
  assert.equal(r.verdict.actual, 27920797);
  assert.equal(r.verdict.enginePredicted, 26747935);
  assert.ok(Math.abs(r.evidence.ratio - 27920797 / 26747935) < 1e-12);
  assert.ok(Array.isArray(r.verdict.detail) && r.verdict.detail.length >= 4);
  assert.ok(Array.isArray(r.ranges) && r.ranges.length === 1 && r.ranges[0].ball !== true);
});
check('实测在带外：保留引擎预测与范围，只改变判定', () => {
  const r = consumer.evaluate({ manifest: mf, observation: byId('hit-14') });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.result, 'outside');
  assert.equal(r.verdict.status, 'outside');
  assert.equal(r.amount, 4095796);
  assert.equal(r.evidence.engine_value, 7122520);
  assert.deepEqual(r.expectedRangeRounded, [6410268, 7834772]);
});
check('verdictFor 为纯函数形式，不修改 ok/result', () => {
  const r = consumer.evaluate({ manifest: mf, observation: good() });
  const v = verdictFor(r);
  assert.equal(r.ok, true); assert.equal(r.result, 'in_range'); assert.equal(v.status, 'within');
});

// 2. 本次修复：独立非直伤 wl 只能消费引擎明确标成 ball 的已建模段。
check('non_direct_effect + IsDirect=false + 50% → 只匹配三发闪电球并完成三档判定', () => {
  assert.deepEqual(SUPPORTED_BINDING_KINDS, ['direct_effect', 'non_direct_effect', 'dot_tick', 'triggered_effect']);
  const o = ball();
  const r = consumer.evaluate({ manifest: mf, observation: o });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.hit_id, 'hit-17');
  assert.equal(r.amount, 563018);
  assert.equal(r.evidence.binding_kind, 'non_direct_effect');
  assert.equal(r.evidence.effect_ref, 'wl-143');
  assert.equal(r.evidence.engine_value, 628940);
  assert.equal(r.ranges.length, 3);
  for (const part of r.ranges) {
    assert.equal(part.pct, 50); assert.equal(part.ele, 'lightning'); assert.equal(part.value, 628940); assert.equal(part.ball, true);
  }
  assert.deepEqual(r.expectedRangeRounded, [566046, 691834]);
  assert.equal(r.result, 'outside');
  assert.equal(r.verdict.status, 'outside');
  assert.equal(r.verdict.actual, 563018);
  assert.equal(r.verdict.enginePredicted, 628940);
  assert.ok(Math.abs(r.verdict.ratio - 563018 / 628940) < 1e-12);
  assert.match(r.verdict.detail[0], /binding=non_direct_effect/);
  assert.match(r.verdict.detail[1], /段 #1:lightning 50% \/ #2:lightning 50% \/ #3:lightning 50%/);
});
check('旧实机观测缺 binding.kind 仍明确不可计算，不默认成功或 0', () => {
  const r = consumer.evaluate({ manifest: mf, observation: byId('hit-17') });
  assert.equal(r.ok, false);
  assert.equal(r.result, 'indeterminate');
  assert.equal(r.error.code, 'missing_required_field');
  assert.equal(r.error.details.path, 'binding.kind');
  assert.equal(r.expectedRange, null);
  assert.equal(r.verdict.enginePredicted, null);
});
check('direct_effect 却 IsDirect=false → not_direct_effect', () => {
  const o = ball(); o.binding.kind = 'direct_effect';
  const r = consumer.evaluate({ manifest: mf, observation: o });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'not_direct_effect');
});
check('non_direct_effect 却 IsDirect=true → 拒绝，不能借非直伤身份', () => {
  const o = good(); o.binding.kind = 'non_direct_effect';
  const r = consumer.evaluate({ manifest: mf, observation: o });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'non_direct_effect_mismatch'); assert.equal(r.result, 'indeterminate');
});
check('non_direct_effect 的倍率不匹配任何 ball 段 → 不匹配普通同倍率/直伤段', () => {
  const o = ball(); o.effect.observed_scaling = 3.075;
  const r = consumer.evaluate({ manifest: mf, observation: o });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'unsupported_non_direct_effect'); assert.equal(r.result, 'indeterminate');
});
check('direct_effect 不得匹配 ball-only 倍率 50%', () => {
  const o = ball(); o.binding.kind = 'direct_effect'; o.effect.is_direct = true;
  const r = consumer.evaluate({ manifest: mf, observation: o });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'scaling_unmapped');
});
check('non_direct_effect 缺 effect_ref → missing_required_field，不能凭 binding 猜引用', () => {
  const o = ball(); o.effect.effect_ref = null; o.completeness.missing.push({ path: 'effect.effect_ref', reason: 'test' });
  const r = consumer.evaluate({ manifest: mf, observation: o });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'missing_required_field'); assert.equal(r.error.details.path, 'effect.effect_ref');
});
check('未支持 kind（unknown / bleed）继续明确拒绝', () => {
  for (const kind of ['unknown', 'bleed']) {
    const o = ball(); o.binding.kind = kind;
    const r = consumer.evaluate({ manifest: mf, observation: o });
    assert.equal(r.ok, false, kind); assert.equal(r.error.code, 'unsupported_binding_kind', kind); assert.equal(r.result, 'indeterminate', kind);
  }
});
check('dot_tick 绑定非 DoT 结果 / DoT 结果仍绑 non_direct_effect → unsupported_result_kind', () => {
  const a = ball(); a.binding.kind = 'dot_tick';
  assert.equal(consumer.evaluate({ manifest: mf, observation: a }).error.code, 'unsupported_result_kind');
  const o = ball(); o.result.is_dot = true;
  const r = consumer.evaluate({ manifest: mf, observation: o });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'unsupported_result_kind');
});

// 3. 契约 / 引用 / 状态 / build 边界。
check('未知契约版本（观测与 manifest）→ unsupported_contract_version', () => {
  const o = good(); o.contract = 'deskrawl-observation/9.9';
  assert.equal(consumer.evaluate({ manifest: mf, observation: o }).error.code, 'unsupported_contract_version');
  const bad = structuredClone(mf); bad.observations.contract = 'deskrawl-observation/0.1';
  assert.equal(consumer.evaluate({ manifest: bad, observation: good() }).error.code, 'unsupported_contract_version');
});
check('manifest 未声明 observations → observations_not_declared', () => {
  const raw = structuredClone(mf); delete raw.observations;
  assert.equal(consumer.evaluate({ manifest: raw, observation: good() }).error.code, 'observations_not_declared');
});
check('capture_point 非 effect_call → state_not_effect_call', () => {
  for (const cp of ['before_call', 'after_call', 'unknown']) {
    const o = good(); o.state.capture_point = cp;
    const r = consumer.evaluate({ manifest: mf, observation: o });
    assert.equal(r.ok, false, cp); assert.equal(r.error.code, 'state_not_effect_call', cp); assert.equal(r.expectedRange, null, cp);
  }
});
check('hit_id 未命中 → hit_not_found；effect_ref 与 binding 不一致 → binding_effect_mismatch', () => {
  assert.equal(consumer.evaluate({ manifest: mf, observations: [good()], hit_id: 'hit-does-not-exist' }).error.code, 'hit_not_found');
  const o = good(); o.binding.effect_instance_id = 'wl-999';
  assert.equal(consumer.evaluate({ manifest: mf, observation: o }).error.code, 'binding_effect_mismatch');
});
check('缺少 effect.observed_scaling 且已声明缺失 → missing_required_field', () => {
  const o = good(); delete o.effect.observed_scaling; o.completeness.missing.push({ path: 'effect.observed_scaling', reason: 'scaling_not_captured' });
  const r = consumer.evaluate({ manifest: mf, observation: o });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'missing_required_field'); assert.equal(r.error.details.path, 'effect.observed_scaling'); assert.equal(r.error.details.missing_in_completeness, true);
});
check('目标 statuses=null 且声明缺失 → indeterminate，不假装无状态', () => {
  const o = good(); const target = o.state.actors.find((a) => (a.roles || []).includes('target'));
  assert.ok(target, 'hit-1 应有 target'); target.statuses = null; o.completeness.missing.push({ path: `state.actors[${target.actor_id}].statuses`, reason: 'statuses_unavailable' });
  const r = consumer.evaluate({ manifest: mf, observation: o });
  assert.equal(r.ok, false); assert.equal(r.result, 'indeterminate'); assert.equal(r.expectedRange, null);
});
check('目标出现未分类状态 → unobservable_state，不猜其不贡献', () => {
  const o = good(); const target = o.state.actors.find((a) => (a.roles || []).includes('target'));
  target.statuses.push({ instance_id: 'status-x', definition: { runtime_type: 'StatusEffectData', runtime_name: 'MysteryDebuff' }, stacks: 1, behaviors: [] });
  const r = consumer.evaluate({ manifest: mf, observation: o });
  assert.equal(r.ok, false); assert.equal(r.result, 'indeterminate'); assert.equal(r.error.code, 'unobservable_state');
});
check('build 归属 attacker / linked_at / snapshot_ref 约束', () => {
  let o = good(); o.build.attacker_id = 'actor-1';
  assert.equal(consumer.evaluate({ manifest: mf, observation: o }).error.code, 'build_attacker_mismatch');
  o = good(); o.build.linked_at = null; o.completeness.missing.push({ path: 'build.linked_at', reason: 'no_build_linked' });
  assert.equal(consumer.evaluate({ manifest: mf, observation: o }).error.code, 'build_not_linked');
  o = good(); o.build.snapshot_ref = 'some/other/build';
  assert.equal(consumer.evaluate({ manifest: mf, observation: o }).error.code, 'build_snapshot_unresolved');
});
check('attacker 非 active player → attacker_not_active_player', () => {
  const o = good(); const enemy = o.state.actors.find((a) => (a.roles || []).includes('target'));
  o.actors.attacker_id = enemy.actor_id; o.actors.caster_id = enemy.actor_id; o.actors.target_ids = ['actor-2']; o.build.attacker_id = enemy.actor_id;
  assert.equal(consumer.evaluate({ manifest: mf, observation: o }).error.code, 'attacker_not_active_player');
});

// 4. 文件/桥集成与异步缓存。
check('evaluateArchive：改绑后的新版归档可逐 hit 消费', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deskrawl-obs-'));
  try {
    fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(mf));
    fs.writeFileSync(path.join(tmp, 'observations.jsonl'), JSON.stringify(good()) + '\n' + JSON.stringify(ball()) + '\n');
    const r = consumer.evaluateArchive(tmp, 'hit-1'); assert.equal(r.ok, true, JSON.stringify(r.error)); assert.equal(r.hit_id, 'hit-1');
    const r2 = consumer.evaluateArchive(tmp, 'hit-17'); assert.equal(r2.ok, true, JSON.stringify(r2.error)); assert.equal(r2.evidence.engine_value, 628940);
    assert.equal(consumer.evaluateArchive(tmp, 'missing-hit').error.code, 'hit_not_found');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
const asyncCalls = { n: 0 };
const pendingCfg = async (req) => { asyncCalls.n++; return Promise.resolve().then(() => {
  const input = JSON.stringify({ id: 1, method: 'cfgFromMemory', params: { memory: req.memory } }) + '\n';
  const out = spawnSync(process.execPath, [path.join(HERE, 'bridge.mjs')], { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 60000 });
  const line = String(out.stdout || '').split(/\r?\n/).map((s) => { try { return JSON.parse(s); } catch { return null; } }).find((x) => x && x.id === 1);
  if (!line || !line.ok) throw new Error(line ? line.error : String(out.stderr)); return line.result;
}); };
const asyncConsumer = createObservationConsumer(sandbox, D, AF, pendingCfg);
const p1 = asyncConsumer.evaluate({ manifest: mf, observation: good() });
assert.equal(typeof p1.then, 'function', '异步 cfgFromMemory 时 evaluate 应返回 Promise');
const a1 = await p1;
const a2 = await asyncConsumer.evaluate({ manifest: mf, observation: ball() });
check('异步 cfgFromMemory 与缓存：两条结果正确，只解析构建一次', () => {
  assert.equal(a1.ok, true, JSON.stringify(a1.error)); assert.equal(a1.evidence.engine_value, 26747935); assert.equal(a1.result, 'in_range');
  assert.equal(a2.ok, true, JSON.stringify(a2.error)); assert.equal(a2.evidence.binding_kind, 'non_direct_effect'); assert.equal(a2.evidence.engine_value, 628940);
  assert.equal(asyncCalls.n, 1);
});

function probeBridgeObservation(dir, hitId) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(HERE, 'probe-bridge.mjs')], { cwd: HERE, stdio: ['pipe', 'pipe', 'pipe'] });
    let settled = false, buf = '', err = '';
    const timer = setTimeout(() => finish(new Error(`probe-bridge observation 超时; ${err.slice(-400)}`)), 60000);
    function finish(error, reply) { if (settled) return; settled = true; clearTimeout(timer); try { child.kill(); } catch {} if (error) reject(error); else resolve(reply); }
    child.stderr.setEncoding('utf8'); child.stderr.on('data', (d) => { err += d; });
    child.stdout.setEncoding('utf8'); child.stdout.on('data', (d) => {
      buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop();
      for (const line of lines) { if (!line.trim()) continue; try { const msg = JSON.parse(line); if (msg && msg.id === 1) finish(null, msg); } catch {} }
    });
    child.on('error', (e) => finish(e)); child.on('exit', (code) => { if (!settled) finish(new Error(`probe-bridge 提前退出 ${code}; ${err.slice(-400)}`)); });
    child.stdin.write(JSON.stringify({ id: 1, method: 'observation', params: { archiveDir: dir, hitId } }) + '\n');
  });
}
const bridgeTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deskrawl-obs-bridge-'));
let bridgeDirect = null, bridgeBall = null, bridgeErr = null;
try {
  fs.writeFileSync(path.join(bridgeTmp, 'manifest.json'), JSON.stringify(mf));
  fs.writeFileSync(path.join(bridgeTmp, 'observations.jsonl'), [good(), ball()].map((o) => JSON.stringify(o)).join('\n') + '\n');
  bridgeDirect = await probeBridgeObservation(bridgeTmp, 'hit-1');
  bridgeBall = await probeBridgeObservation(bridgeTmp, 'hit-17');
  bridgeErr = null;
} catch (e) { bridgeErr = e; } finally { fs.rmSync(bridgeTmp, { recursive: true, force: true }); }
check('probe-bridge 集成：新版直伤与闪电球均返回插件可消费的判定', () => {
  assert.equal(bridgeErr, null, bridgeErr && bridgeErr.message);
  assert.ok(bridgeDirect && bridgeBall, 'probe-bridge 无回复');
  assert.equal(bridgeDirect.ok, true, JSON.stringify(bridgeDirect).slice(0, 600)); const r = bridgeDirect.result;
  assert.equal(r.ok, true, JSON.stringify(r.error)); assert.equal(r.hit_id, 'hit-1'); assert.equal(r.verdict.status, 'within'); assert.equal(r.verdict.enginePredicted, 26747935);
  assert.equal(bridgeBall.ok, true, JSON.stringify(bridgeBall).slice(0, 600)); const b = bridgeBall.result;
  assert.equal(b.ok, true, JSON.stringify(b.error)); assert.equal(b.mode, 'observed'); assert.equal(b.verdict.status, 'outside');
  assert.equal(b.verdict.enginePredicted, 628940); assert.equal(b.verdict.actual, 563018); assert.equal(b.evidence.binding_kind, 'non_direct_effect');
  assert.equal(b.ranges.filter((x) => x.ball === true).length, 3); assert.ok(Array.isArray(b.verdict.detail) && b.verdict.detail.length >= 4);
});

const failed = results.filter((x) => !x.ok);
console.log(`\n结果：${results.length - failed.length}/${results.length} 通过；bridge cfgFromMemory 调用 ${bridgeCalls} 次`);
if (failed.length) { console.error(`失败 ${failed.length} 项：${failed.map((x) => x.name).join(' | ')}`); process.exit(1); }
