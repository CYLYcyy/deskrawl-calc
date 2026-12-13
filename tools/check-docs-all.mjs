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
 * 收录（与 flow.mjs 中 group:'docs' 的 8 条一一对应）：
 *   verify:docs        check-docs.mjs
 *   verify:handbook    check-handbook.mjs
 *   verify:ai-doc      check-ai-doc.mjs
 *   verify:l0-index    build-l0-index.mjs --check
 *   verify:unresolved  check-unresolved.mjs
 *   verify:claims-l1   check-claims-l1.mjs
 *   verify:coverage    coverage.mjs --check
 *   verify:reconcile   reconcile.mjs（写 VERIFICATION.md）
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const CHECKS = [
  { id: 'docs', cmd: ['node', 'tools/check-docs.mjs'] },
  { id: 'handbook', cmd: ['node', 'tools/check-handbook.mjs'] },
  { id: 'ai-doc', cmd: ['node', 'tools/check-ai-doc.mjs'] },
  { id: 'l0-index', cmd: ['node', 'tools/build-l0-index.mjs', '--check'] },
  { id: 'unresolved', cmd: ['node', 'tools/check-unresolved.mjs'] },
  { id: 'claims-l1', cmd: ['node', 'tools/check-claims-l1.mjs'] },
  { id: 'coverage', cmd: ['node', 'tools/coverage.mjs', '--check'] },
  { id: 'reconcile', cmd: ['node', 'tools/reconcile.mjs', '--write'] },
];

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
