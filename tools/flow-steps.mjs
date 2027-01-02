#!/usr/bin/env node
/**
 * flow-steps.mjs —— flow.mjs 的步骤表（唯一清单）
 *
 * 设计原则：
 *  - ingest：从 SO dump 重抽 truth，并在有 dump 时做 SO 对拍（无 dump 显式跳过，不混进 verify 假绿）
 *  - build：生成物 + 生成期自检（语法 / kb 无未解析值 / 报告写出）
 *  - verify：只读断言，5 个高层门禁（truth / engine / ledger / delivery / hygiene）
 *  - visual：重且依赖 Chrome，独立阶段
 */

export const STEPS = [
  // ---- L0：从外部证据仓重抽真源 ----
  { id: 'ingest:skill-cycles', stage: 'ingest', cmd: ['node', 'tools/build-skill-cycles.mjs'], writes: true,
    why: 'SO dump → truth/skill-cycles.json + data.js SKILL_GEOM' },
  { id: 'ingest:ability-parts', stage: 'ingest', cmd: ['python', 'tools/ingest-ability-parts.py', '--out', 'truth/ability-parts.json'], writes: true,
    needsDump: true, needsPy: true,
    why: 'AbilityData 的每个 DamageEffect / EveryNthCastEffect / 粒子段 → truth/ability-parts.json' },
  { id: 'ingest:maps', stage: 'ingest', cmd: ['node', 'tools/build-maps.mjs'] },
  { id: 'ingest:map-enemies', stage: 'ingest', cmd: ['python', 'tools/ingest-map-enemies.py'], writes: true,
    needsDump: true, needsGame: true,
    why: 'MapData 怪位 prefab + sharedassets0 → truth/map-enemies.json' },
  { id: 'ingest:enemy-bosses', stage: 'ingest', cmd: ['node', 'tools/ingest-enemy-bosses.mjs'], writes: true,
    needsDump: true,
    why: 'Enemy/AbilityData + 地图怪位 → truth/enemies.json + truth/bosses.json' },
  { id: 'ingest:progression', stage: 'ingest', cmd: ['node', 'tools/build-progression.mjs'], writes: true,
    why: 'SO dump → truth/progression.json' },
  { id: 'ingest:status-effects', stage: 'ingest', cmd: ['node', 'tools/build-status-effects.mjs'], writes: true,
    why: 'SO dump → truth/status-effects.json' },
  { id: 'ingest:reduction-sources', stage: 'ingest', cmd: ['node', 'tools/build-reduction-sources.mjs'], writes: true,
    why: 'SO dump → truth/reduction-sources.json' },
  { id: 'ingest:rune-sets', stage: 'ingest', cmd: ['python', 'tools/ingest-rune-sets.py', '--out', 'truth/rune-sets.json'], writes: true,
    needsDump: true, needsPy: true,
    why: 'RuneSetData + EquipmentEffects → truth/rune-sets.json' },
  { id: 'ingest:talent-structure', stage: 'ingest', cmd: ['python', 'tools/ingest-talent-structure.py', '--out', 'truth/talent-structure.json'], writes: true,
    needsDump: true, needsPy: true,
    why: 'TalentData + TalentEffects 的嵌套结构 → truth/talent-structure.json' },
  { id: 'ingest:loot', stage: 'ingest', cmd: ['node', 'tools/build-loot.mjs'], writes: true,
    why: 'LootConfig.json → truth/loot.json', needsDump: true },
  { id: 'ingest:equipment-names', stage: 'ingest', cmd: ['node', 'tools/build-equipment-names.mjs'], writes: true,
    why: 'ground 本地化 equipments_zh + truth/itemization 神圣表 → truth/equipment-names.json（装备中文显示名）' },
  { id: 'ingest:status-texts', stage: 'ingest', cmd: ['node', 'tools/build-status-texts.mjs'], writes: true,
    why: 'ground 本地化 + SO 效果 token → truth/status-texts.json（状态/技能中文名与效果文案）' },
  // SO 对拍只在有 dump 时跑（CI 无 dump 会显式“跳过”，不再打印成功）
  { id: 'ingest:verify-enemy-bosses', stage: 'ingest', cmd: ['node', 'tools/check-enemy-bosses.mjs'], needsDump: true,
    why: 'SO 对拍：truth/enemies+bosses 逐字段对齐 SO Enemy/AbilityData（仅本地有 dump 时）' },
  { id: 'ingest:verify-talents-so', stage: 'ingest', cmd: ['node', 'tools/check-talents.mjs', '--so'], needsDump: true,
    why: 'SO 对拍：truth/talents 对齐 SO TalentData（仅本地有 dump 时）' },
  { id: 'ingest:verify-flame-aura-so', stage: 'ingest', cmd: ['node', 'tools/check-flame-aura.mjs', '--so'], needsDump: true,
    why: 'SO 对拍：truth/flame-aura 对齐 SO 状态/技能/符文/天赋（仅本地有 dump 时）' },

  // ---- L1 → L2：生成物与生成期自检 ----
  { id: 'build:syntax', stage: 'build', cmd: ['node', 'tools/check-syntax.mjs'],
    why: '构建前置语法解析（并发；语法错误在 build 失败，不再占 verify 步）' },
  { id: 'build:mechanics', stage: 'build', cmd: ['node', 'tools/build-mechanics.mjs'], writes: true,
    why: 'truth/mechanics.json → engine/data.js GENERATED:mechanics' },
  { id: 'build:rarity', stage: 'build', cmd: ['node', 'tools/build-rarity.mjs'], writes: true,
    why: 'truth/rarity.json → engine/data.js GENERATED:rarity' },
  { id: 'build:itemization', stage: 'build', cmd: ['node', 'tools/build-itemization.mjs'], writes: true,
    why: 'truth/itemization.json → engine/data.js GENERATED:itemization' },
  { id: 'build:talent-structure', stage: 'build', cmd: ['node', 'tools/build-talent-structure.mjs'], writes: true,
    why: 'truth/talent-structure.json + tools/talent-map.mjs → data.js 生成块' },
  { id: 'build:talents', stage: 'build', cmd: ['node', 'tools/build-talents.mjs'], writes: true,
    why: 'truth/talents.json → data.js 生成块' },
  { id: 'build:kb', stage: 'build', cmd: ['node', 'tools/build-kb.mjs'], writes: true,
    why: 'truth/ + engine/data.js → knowledge/*.md（生成期自检 undefined/NaN）' },
  { id: 'build:standalone', stage: 'build', cmd: ['node', 'tools/build-standalone.mjs'], writes: true,
    why: 'web/ + engine/ → dist/deskrawl-lab.html 单文件' },
  { id: 'build:coverage', stage: 'build', cmd: ['node', 'tools/coverage.mjs', '--md', '--write'], writes: true,
    why: 'engine/data.js + truth/ → COVERAGE.md' },
  { id: 'build:verification', stage: 'build', cmd: ['node', 'tools/reconcile.mjs', '--write'], writes: true,
    why: 'claims/探针 → VERIFICATION.md（verify 只读检查，不再写工作区）' },
  { id: 'build:skill', stage: 'build', cmd: ['node', 'tools/build-skill.mjs'], writes: true,
    why: 'SKILL.md + tools + engine + truth + knowledge → dist/skill/' },

  // ---- 跨层断言（只读，5 个高层门禁）----
  { id: 'verify:truth', stage: 'verify', cmd: ['node', 'tools/check-truth.mjs'],
    why: '真源自洽 + 投影逐字节一致 + 引擎消费（18 项子检查）' },
  { id: 'verify:engine', stage: 'verify', cmd: ['node', 'tools/check-engine.mjs'],
    why: '引擎行为回归：calc / invariants / brittle / probe-compare / anchor / trigger-chains' },
  { id: 'verify:ledger', stage: 'verify', cmd: ['node', 'tools/check-ledger.mjs'],
    why: '认知账本：claims 落点 + 证据引用可达 + 未决项 + VERIFICATION.md 一致（只读）' },
  { id: 'verify:delivery', stage: 'verify', cmd: ['node', 'tools/check-delivery.mjs'],
    why: '交付物一致：网页/桌面/skill 逐字节 parity、桌面接线、skill 自洽、视觉基线资产' },
  { id: 'verify:hygiene', stage: 'verify', cmd: ['node', 'tools/check-repo-structure.mjs'],
    why: '仓库卫生：truth 无孤儿、流程引用文件存在、无构建残留、CI 只调 flow' },

  // ---- 视觉回归（重，默认不进 verify）----
  { id: 'visual:gate', stage: 'visual', cmd: ['node', 'tools/visual/gate.mjs'],
    why: '设计图 ↔ 网页截图逐块对比（需 Chrome）' },
];
