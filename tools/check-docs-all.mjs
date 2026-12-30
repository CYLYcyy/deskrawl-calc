#!/usr/bin/env node
/**
 * check-docs-all.mjs —— 文档/台账层门禁聚合入口（C 类）
 *
 * 为什么存在：C 类 8 条都是轻量文本断言（各 28–38ms），让 flow verify 逐条
 * 列出 8 行、CI 与本地各调度一次，收益很低。这里收成一条 flow step：内部
 * 按顺序真跑同一批脚本、失败即停，语义与逐条跑完全一致，只是把调度从
 * flow 挪到本脚本。单跑某一条仍可直接 `node tools/<name>` 或用
 * `node tools/flow.mjs verify --only=verify:<id>`（step 定义未删，只是打了
 * group 标记，默认 verify 跳过）。
 *
 * 收录不手抄：直接取 tools/flow-steps.mjs 中 group:'docs' 的 verify 步骤，
 * 所以 flow 新增/删除文档层门禁时，这个聚合入口自动跟着变，不会静默漏跑。
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STEPS } from './flow-steps.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const CHECKS = STEPS.filter((s) => s.stage === 'verify' && s.group === 'docs')
  .map((s) => ({ id: s.id.replace(/^verify:/, ''), cmd: s.cmd }));
if (!CHECKS.length) {
  console.error('FAIL: flow-steps.mjs 里没有 group:docs 的 verify 步骤');
  process.exit(1);
}

let passed = 0;
for (const c of CHECKS) {
  const t0 = Date.now();
  const r = spawnSync(c.cmd[0], c.cmd.slice(1), {
    cwd: ROOT, encoding: 'utf8', timeout: 600000,
    env: { ...process.env, FORCE_COLOR: '0' },
  });
  const ms = Date.now() - t0;
  const out = ((r.stdout || '') + (r.stderr || '')).trim();
  const lines = out.split(/\r?\n/).filter(Boolean);
  const ok = r.status === 0;
  const tail = lines.slice(-1)[0] || '';
  console.log((ok ? '  ✔ ' : '  ✗ ') + c.id.padEnd(14) +
    String(ms).padStart(5) + 'ms  ' + (ok ? tail : 'exit=' + r.status));
  if (!ok) {
    for (const l of lines.slice(-12)) console.log('  | ' + l);
    console.error('FAIL: verify:' + c.id + ' 失败（后续文档层门禁已停）');
    process.exit(1);
  }
  passed++;
}

console.log('OK: 文档层 ' + passed + '/' + CHECKS.length + ' 门禁通过（聚合入口，逐条语义不变）');
