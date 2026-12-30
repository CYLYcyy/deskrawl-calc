import test from 'node:test';
import assert from 'node:assert/strict';

import { f32, roundHalfEven, truncTowardZero } from '../kernel/src/math.js';

test('roundHalfEven：C# Math.Round 默认的四舍六入五成双', () => {
  assert.equal(roundHalfEven(2.5), 2);
  assert.equal(roundHalfEven(3.5), 4);
  assert.equal(roundHalfEven(0.5), 0);
  assert.equal(roundHalfEven(1.5), 2);
  assert.equal(roundHalfEven(-2.5), -2);
  assert.equal(roundHalfEven(-3.5), -4);
  assert.equal(roundHalfEven(-0.5), 0);
  assert.equal(roundHalfEven(1.4), 1);
  assert.equal(roundHalfEven(1.6), 2);
  assert.equal(roundHalfEven(-1.4), -1);
  assert.equal(roundHalfEven(-1.6), -2);
  assert.equal(roundHalfEven(0), 0);
  assert.equal(roundHalfEven(12345678.5), 12345678);
  assert.equal(roundHalfEven(12345679.5), 12345680);
});

test('roundHalfEven：与 JS Math.round 在 .5 正数上不同', () => {
  assert.equal(Math.round(2.5), 3);
  assert.equal(roundHalfEven(2.5), 2);
});

test('truncTowardZero：向零截断', () => {
  assert.equal(truncTowardZero(1.9), 1);
  assert.equal(truncTowardZero(-1.9), -1);
  assert.equal(truncTowardZero(0.999), 0);
  assert.equal(truncTowardZero(-0.999), -0);
  assert.equal(truncTowardZero(73593.0000001), 73593);
});

test('f32：单精度舍入', () => {
  assert.equal(f32(0.1), Math.fround(0.1));
  assert.notEqual(f32(0.1), 0.1);
  // Random.Range(0.9f, 1.1f) 的边界本身就是 float
  assert.equal(f32(0.9), 0.8999999761581421);
  assert.equal(f32(1.1), 1.100000023841858);
});
