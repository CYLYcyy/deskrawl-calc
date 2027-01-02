#!/usr/bin/env node
/**
 * Deskrawl Probe 独立视图桥。
 *
 * 与桌面共享的 engine/bridge.mjs 解耦：不修改桌面桥，不实现第二套伤害公式。
 * 构筑读取直接调用桌面桥已公开的 cfgFromMemory；其余只整理数据。
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createProbe } from './probe.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext('var window = globalThis;', sandbox);
for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js', 'engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(here, f), 'utf8'), sandbox, { filename: f });
}
const D = sandbox.window.DESKRAWL_DATA;
const AF = sandbox.window.AffixMath;

/** 复用桌面桥的唯一内存解析实现。只把它的返回交给引擎，不在本文件改构筑数值。 */
function cfgFromMemory(params) {
  const req = JSON.stringify({ id: 1, method: 'cfgFromMemory', params: params || {} }) + '\n';
  const out = spawnSync(process.execPath, [path.join(here, 'bridge.mjs')], {
    input: req, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, timeout: 30000,
  });
  if (out.error) throw new Error('读取活内存构筑失败：' + out.error.message);
  const lines = String(out.stdout || '').split(/\r?\n/).filter(Boolean);
  let reply = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const row = JSON.parse(lines[i]);
      if (row && row.id === 1) { reply = row; break; }
    } catch (_) { /* 兼容桌面桥的启动日志 */ }
  }
  if (!reply) throw new Error('读取活内存构筑没有得到引擎响应' + (out.stderr ? '：' + String(out.stderr).trim().slice(0, 300) : ''));
  if (!reply.ok) throw new Error(reply.error || '读取活内存构筑失败');
  return reply.result;
}

const probe = createProbe(sandbox, D, AF, cfgFromMemory);

function dispatch(method, params) {
  if (method === 'overview' || method === 'probeOverview') return probe.overview(params);
  if (method === 'review' || method === 'probeReview') return probe.review(params);
  if (method === 'archives' || method === 'probeArchives') return probe.archives(params);
  if (method === 'hit' || method === 'probeHit') return probe.hit(params);
  if (method === 'observation' || method === 'probeObservation') return probe.observation(params);
  if (method === 'ping') return { pong: true, version: 'deskrawl-probe/0.1' };
  throw new Error('未知方法: ' + method);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', line => {
  const s = line.trim();
  if (!s) return;
  let req;
  try { req = JSON.parse(s); } catch (e) {
    process.stdout.write(JSON.stringify({ id: null, ok: false, error: 'JSON 解析失败: ' + e.message }) + '\n');
    return;
  }
  const id = req.id == null ? null : req.id;
  const reply = value => process.stdout.write(JSON.stringify(Object.assign({ id }, value)) + '\n');
  try {
    const result = dispatch(req.method, req.params || {});
    if (result && typeof result.then === 'function') result.then(value => reply({ ok: true, result: value }), error => reply({ ok: false, error: String((error && error.message) || error) }));
    else reply({ ok: true, result });
  } catch (e) {
    reply({ ok: false, error: String((e && e.message) || e) });
  }
});
rl.on('close', () => process.exit(0));
process.stdout.write(JSON.stringify({ id: 0, ok: true, event: 'ready', result: { version: 'deskrawl-probe/0.1' } }) + '\n');
