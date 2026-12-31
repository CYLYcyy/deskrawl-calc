import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function runCluster(name, checks) {
  let failed = 0;
  const t0 = Date.now();
  for (const c of checks) {
    const s0 = Date.now();
    const r = spawnSync(c.cmd[0], c.cmd.slice(1), { cwd: ROOT, encoding: 'utf8', timeout: 600000, env: { ...process.env, FORCE_COLOR: '0' } });
    const ms = Date.now() - s0;
    const out = ((r.stdout || '') + (r.stderr || '')).trim();
    const lines = out.split(/\r?\n/).filter(Boolean);
    const ok = r.status === 0;
    if (ok) {
      console.log('  ✔ ' + c.id.padEnd(22) + String(ms).padStart(5) + 'ms  ' + (lines.slice(-1)[0] || ''));
    } else {
      failed++;
      console.log('  ✘ ' + c.id.padEnd(22) + String(ms).padStart(5) + 'ms  exit=' + r.status);
      for (const l of lines.slice(-16)) console.log('    | ' + l);
    }
  }
  const dt = ((Date.now() - t0) / 1000).toFixed(1);
  if (failed) {
    console.error('FAIL: verify:' + name + ' — ' + failed + '/' + checks.length + ' 子检查失败');
    process.exit(1);
  }
  console.log('OK: verify:' + name + ' — ' + checks.length + '/' + checks.length + ' 子检查通过 · ' + dt + 's');
}
