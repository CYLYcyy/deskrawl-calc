/* 脆裂机制回归测试
 * 用法：node tools/test-brittle.mjs
 * 验证：层数0逐位不变、3种归属的差异、单跳乘区表显示、--check 基准
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));   // tools/
const calc = path.join(toolsDir, 'calc.mjs');

function dps(args) {
  const out = execFileSync('node', [calc, '--class', 'warrior', '--json', ...args], { encoding: 'utf8' });
  return JSON.parse(out).dps;
}
function zones(args) {
  const out = execFileSync('node', [calc, '--class', 'warrior', '--hit', 'w_val', '--json', ...args], { encoding: 'utf8' });
  return JSON.parse(out).zones;
}

const base = dps([]);
const off = dps(['--brittle', '10', '--brittle-zone', 'off']);
const crit = dps(['--brittle', '10', '--brittle-zone', 'crit']);
const taken = dps(['--brittle', '10', '--brittle-zone', 'taken']);

let ok = true;
const eq = (a, b) => Math.abs(a - b) < 1e-6;
console.log('基准 DPS:', base);
console.log('10层 off :', off, eq(off, base) ? '✓ 逐位不变' : '✗ 应等于基准');
console.log('10层 crit:', crit, crit > base ? '✓ 提升' : '✗ 应提升');
console.log('10层 taken:', taken, taken > crit ? '✓ 大于crit(全伤害放大)' : '✗ 应大于crit');
if (!eq(off, base) || crit <= base || taken <= crit) ok = false;

const z = zones(['--brittle', '10', '--brittle-zone', 'crit']);
const critZone = (z || []).find(x => x.id === 'crit');
const hasBrittle = !!(critZone && /脆裂/.test(critZone.note));
console.log('单跳乘区表显示脆裂:', hasBrittle ? '✓ ' + critZone.note : '✗ 缺失');
if (!hasBrittle) ok = false;

/* --check 现在在 selfCheck=FAIL 时非零退出；这里转成可读的失败项而不是让
   execFileSync 抛栈（CI 里两种都是红，但这条能直接看到「自检 FAIL」）。 */
let chk;
try {
  chk = JSON.parse(execFileSync('node', [calc, '--check'], { encoding: 'utf8' }));
} catch (e) {
  chk = { selfCheck: 'FAIL', dps: '(未输出)' };
}
console.log('自检:', chk.selfCheck, chk.dps, chk.selfCheck === 'PASS' ? '✓' : '✗');
if (chk.selfCheck !== 'PASS') ok = false;

/* 2026-12-31 补丁：已核实的传奇接线不能退回死技能键或缺条件加权。 */
function hit(cls, skill, legendaries, states) {
  const out = execFileSync('node', [calc, '--class', cls, '--hit', skill, '--states', states,
    '--legendaries', legendaries, '--json'], { encoding: 'utf8' });
  return JSON.parse(out);
}
const vs = (r) => (r.zones.find((z) => z.id === 'vs') || {}).mult;
const ringBase = hit('warrior', 'w_val', '', 'none');
for (const [id, controlled, slowed, both] of [
  ['divinering', 1.7, 1.35, 2.05],
  ['ancientdivinering', 2, 1.5, 2.5]
]) {
  const rNone = hit('warrior', 'w_val', id, 'none');
  const rImmob = hit('warrior', 'w_val', id, 'immob');
  const rSlow = hit('warrior', 'w_val', id, 'slow');
  const rBoth = hit('warrior', 'w_val', id, 'immob,slow');
  const good = eq(rNone.total, ringBase.total) && eq(vs(rImmob), controlled)
    && eq(vs(rSlow), slowed) && eq(vs(rBoth), both);
  console.log('典狱长之戒 ' + id + ':', good ? '✓ 无状态中性；定身/眩晕、减速、双条件入同池加算' : '✗ 条件倍率不符');
  if (!good) ok = false;
}
const multiBase = hit('hunter', 'h_multi', '', 'none');
const multiWolf = hit('hunter', 'h_multi', 'wolfhunger', 'none');
const multiTrue = hit('hunter', 'h_multi', 'trueflight', 'none');
// 单跳总伤按整数展示，因此用 1e-4 的相对容差；不对未取整值做逐位比较。
const keysGood = Math.abs(multiWolf.total / multiBase.total - 2) < 1e-4
  && Math.abs(multiTrue.total / multiBase.total - 2.7) < 1e-4;
console.log('狼之饥渴/神射肩甲:', keysGood ? '✓ 命中 h_multi，倍率 ×2.0 / ×2.7' : '✗ 死技能键或倍率退化');
if (!keysGood) ok = false;
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(toolsDir, '..', 'engine', 'data.js'), 'utf8'), sandbox, { filename: 'data.js' });
const elemental = sandbox.window.DESKRAWL_DATA.CLASSES.sorcerer.specials.find((s) => s.id === 's_elemental');
const fireGood = !!(elemental && elemental.summon && elemental.summon.dur === 15 && elemental.summon.interval === 1);
console.log('火焰元素:', fireGood ? '✓ 新版 Lifetime 15 秒（15 跳）' : '✗ 持续时间退回旧值');
if (!fireGood) ok = false;

console.log(ok ? '\n全部通过 ✓' : '\n存在失败 ✗');
process.exit(ok ? 0 : 1);
