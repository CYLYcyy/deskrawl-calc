#!/usr/bin/env node
/**
 * verify:truth —— 真源自洽 + 投影新鲜度 + 引擎数据消费（聚合入口）
 * 字面量/数量只活在 truth/；这里守结构、投影逐字节一致与数据是否被引擎消费。
 */
import { runCluster } from './lib/cluster.mjs';
const N = (f, ...a) => ['node', 'tools/' + f, ...a];
runCluster('truth', [
  { id: 'proj:mechanics', cmd: N('build-mechanics.mjs', '--check') },
  { id: 'proj:rarity', cmd: N('build-rarity.mjs', '--check') },
  { id: 'proj:itemization', cmd: N('build-itemization.mjs', '--check') },
  { id: 'proj:talent-structure', cmd: N('build-talent-structure.mjs', '--check') },
  { id: 'proj:talents', cmd: N('build-talents.mjs', '--check') },
  { id: 'proj:skill-cycles', cmd: N('build-skill-cycles.mjs', '--check') },
  { id: 'proj:equipment-names', cmd: N('build-equipment-names.mjs', '--check') },
  { id: 'proj:status-texts', cmd: N('build-status-texts.mjs', '--check') },
  { id: 'schema', cmd: N('check-truth-schema.mjs') },
  { id: 'ability-pct', cmd: N('ability-pct.mjs', '--check') },
  { id: 'ability-parts', cmd: N('check-ability-parts.mjs', '--check') },
  { id: 'runes', cmd: N('check-runes.mjs') },
  { id: 'skill-cycles', cmd: N('check-skill-cycles.mjs') },
  { id: 'talent-structure', cmd: N('check-talent-structure.mjs') },
  { id: 'talents', cmd: N('check-talents.mjs') },
  { id: 'rarity', cmd: N('check-rarity.mjs') },
  { id: 'itemization', cmd: N('check-itemization.mjs') },
  { id: 'flame-aura', cmd: N('check-flame-aura.mjs') },
  { id: 'coverage', cmd: N('coverage.mjs', '--check') },
]);
