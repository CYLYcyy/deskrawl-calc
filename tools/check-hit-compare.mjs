import assert from 'node:assert/strict';
import { compareHit, HIT_COMPARE_SCHEMA } from '../engine/hit-compare.mjs';

const D = { MECHANICS: { spread: { min: 0.9, max: 1.1 } } };
const direct = (amount, engineValue) => compareHit({ D, actual: { amount, isDot: false }, reference: { available: true, engineValue } });
const dot = (amount, engineValue) => compareHit({ D, actual: { amount, isDot: true }, reference: { available: true, engineValue } });

// 直伤：中值上下 10%，比较的是最终显示的整数伤害。
assert.deepEqual([direct(900, 1000).status, direct(1000, 1000).status, direct(1100, 1000).status], ['within', 'within', 'within']);
assert.deepEqual([direct(1000, 1000).min, direct(1000, 1000).max], [900, 1100]);
assert.equal(direct(1101, 1000).status, 'above');
assert.match(direct(1101, 1000).summary, /超出 1/);
assert.equal(direct(899, 1000).status, 'below');
assert.match(direct(899, 1000).summary, /少 1/);
assert.equal(direct(1000, 1000).schema, HIT_COMPARE_SCHEMA);
assert.match(direct(1000, 1000).detail, /不代表所有状态或乘区都已归因正确/);
assert.match(direct(1101, 1000).detail, /不能只用随机浮动解释/);

// 整数显示的四舍五入：和 calibrate 的 round(range) 口径一致。
const r = direct(900, 1000.04);
assert.deepEqual([r.min, r.max], [Math.round(1000.04 * 0.9), Math.round(1000.04 * 1.1)]);

// 真实 DoT 样本：引擎给出小数，实际是取整后的跳字；DoT 不套直伤随机带。
const burn = dot(319559, 319559.219);
assert.equal(burn.status, 'within');
assert.equal(burn.label, '一致（取整后）');
assert.equal(burn.spread, null);
assert.equal(dot(319560, 319559.219).status, 'above');
assert.equal(dot(319558, 319559.219).status, 'below');
assert.match(dot(319560, 319559.219).detail, /没有直伤的随机浮动带/);

// 没有引擎参照就不判断；非数值也不判断。
assert.equal(compareHit({ D, actual: { amount: 1000 }, reference: { available: false } }).status, 'unavailable');
assert.equal(compareHit({ D, actual: { amount: null }, reference: { available: true, engineValue: 1000 } }).status, 'unavailable');
assert.equal(compareHit({ D, actual: { amount: 1000 }, reference: { available: true, engineValue: null } }).status, 'unavailable');

console.log('hit-compare: 直伤随机带、整数边界、DoT 取整与不可对拍分支通过');
