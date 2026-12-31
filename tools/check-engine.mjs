#!/usr/bin/env node
/** verify:engine —— 引擎行为正确性回归（聚合入口） */
import { runCluster } from './lib/cluster.mjs';
const N = (f, ...a) => ['node', 'tools/' + f, ...a];
runCluster('engine', [
  { id: 'calc', cmd: N('calc.mjs', '--check') },
  { id: 'invariants', cmd: N('invariants.mjs') },
  { id: 'brittle', cmd: N('test-brittle.mjs') },
  { id: 'probe-compare', cmd: N('check-hit-compare.mjs') },
  { id: 'anchor', cmd: N('anchor-e2e.mjs') },
  { id: 'trigger-chains', cmd: N('check-trigger-chains.mjs') },
]);
