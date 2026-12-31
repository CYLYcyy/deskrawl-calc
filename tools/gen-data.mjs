#!/usr/bin/env node
// tools/gen-data.mjs
// Deskrawl-Kernel 数据生成器：SO dump → kernel/data/generated/ 下的数据产物
//   - AbilityData → abilities.json + _unresolved.json
//   - 其余核心表 → <table>.json + _unresolved_tables.json（StatusEffectData / TalentData /
//     TalentEffects / EquipmentEffects / RuneData / RuneSetData / ItemData / GemData / HeroData）
//
// 数据源（只读）：C:\Code\Deskrawl-Reverse\data\so_dump\*.json
// 生成物不得手改；只允许由本工具产出。
//
// 用法：
//   node tools/gen-data.mjs                   生成并写出全部产物
//   node tools/gen-data.mjs --check           确定性自检：重算并与磁盘上的产物逐字节比较（不写）
//   node tools/gen-data.mjs --self-check      生成 + 对最新 readout 归档做 wl/AbilityData 自校验
//   node tools/gen-data.mjs --self-check --archive 20261230T005441804Z_Sorcerer-70
//   node tools/gen-data.mjs --self-check --json   只输出自校验 JSON
//
// 选项：
//   --so-dump <dir>      覆盖 so_dump 目录（默认 C:/Code/Deskrawl-Reverse/data/so_dump）
//   --out <dir>          覆盖产物目录（默认 <repo>/kernel/data/generated）
//   --readout-root <dir> 覆盖 DeskrawlProbe 根目录
//   --archive <name|dir> 指定归档（默认 readout-root 下按名称最新的归档）
//   --game-assembly <dll> 覆盖当前 GameAssembly.dll 路径（用于归档构建指纹比对）
//   --check              只校验，不写盘
//   --self-check         运行归档自校验（隐含读取 side tables，仅自校验阶段使用）
//   --json               自校验只输出 JSON
//   --help

import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOL = 'tools/gen-data.mjs';
const GENERATOR_VERSION = 1;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_SO_DUMP = 'C:/Code/Deskrawl-Reverse/data/so_dump';
const DEFAULT_OUT_DIR = join(REPO_ROOT, 'kernel', 'data', 'generated');
const DEFAULT_READOUT_ROOT =
  'C:/Program Files/Steam/steamapps/common/Deskrawl/BepInEx/config/DeskrawlProbe';
const DEFAULT_GAME_ASSEMBLY =
  'C:/Program Files/Steam/steamapps/common/Deskrawl/GameAssembly.dll';
// 本轮扩表：9 张可直接由 so_dump 生成的表。字段只做机械展开（PascalCase→snake_case、
// ObscuredFloat→value、managed ref→展开、资产引用原样保留 {fileID,pathID}），不加入解释性字段。
const TABLE_SPECS = [
  {
    key: 'status_effects',
    file: 'status_effects.json',
    table: 'StatusEffectData',
    schema: 'deskrawl-kernel/status-effects@1',
    recordsKey: 'status_effects',
  },
  {
    key: 'talents',
    file: 'talents.json',
    table: 'TalentData',
    schema: 'deskrawl-kernel/talents@1',
    recordsKey: 'talents',
  },
  {
    key: 'talent_effects',
    file: 'talent_effects.json',
    table: 'TalentEffects',
    schema: 'deskrawl-kernel/talent-effects@1',
    recordsKey: 'talent_effects',
  },
  {
    key: 'equipment_effects',
    file: 'equipment_effects.json',
    table: 'EquipmentEffects',
    schema: 'deskrawl-kernel/equipment-effects@1',
    recordsKey: 'equipment_effects',
  },
  {
    key: 'runes',
    file: 'runes.json',
    table: 'RuneData',
    schema: 'deskrawl-kernel/runes@1',
    recordsKey: 'runes',
  },
  {
    key: 'rune_sets',
    file: 'rune_sets.json',
    table: 'RuneSetData',
    schema: 'deskrawl-kernel/rune-sets@1',
    recordsKey: 'rune_sets',
  },
  {
    key: 'items',
    file: 'items.json',
    table: 'ItemData',
    schema: 'deskrawl-kernel/items@1',
    recordsKey: 'items',
  },
  {
    key: 'gems',
    file: 'gems.json',
    table: 'GemData',
    schema: 'deskrawl-kernel/gems@1',
    recordsKey: 'gems',
  },
  {
    key: 'heroes',
    file: 'heroes.json',
    table: 'HeroData',
    schema: 'deskrawl-kernel/heroes@1',
    recordsKey: 'heroes',
  },
];

const OUTPUT_FILES = {
  abilities: 'abilities.json',
  unresolved: '_unresolved.json',
  ...Object.fromEntries(TABLE_SPECS.map((spec) => [spec.key, spec.file])),
  unresolvedTables: '_unresolved_tables.json',
};

const f32 = Math.fround;

// dump.cs 中 AbilityEffect 的子类（AbilityData.json 的 267 个 managed item 中出现过的 15 种）。
const KNOWN_EFFECT_TYPES = new Set([
  'DamageEffect',
  'SpawnParticleAoEEffect',
  'ApplyStatusEffectEffect',
  'SpawnProjectileEffect',
  'SpawnGroundZoneEffect',
  'ReviveAllEffect',
  'HealEffect',
  'DashEffect',
  'SpawnBeamEffect',
  'StaggeredStrikesEffect',
  'KnockbackEffect',
  'EveryNthCastEffect',
  'SpawnTransientCharacterEffect',
  'PullEffect',
  'GainManaEffect',
]);

// 其余表里出现的 managed 类型：原 15 种 AbilityEffect 子类之外，dump.cs 已核对的
// StatScaledDamageEffect 与 StatusEffectBehavior 子类。新表用这个并集判定 unknown_effect_types。
const KNOWN_TABLE_MANAGED_TYPES = new Set([
  ...KNOWN_EFFECT_TYPES,
  'StatScaledDamageEffect',
  'AbilityTagDamageMultiplierBehavior',
  'CCDiminishBehavior',
  'DamageAmplificationBehavior',
  'DamageDealtReductionBehavior',
  'DamageOverTimeBehavior',
  'DamageReductionBehavior',
  'DialogueBehavior',
  'HealOverTimeBehavior',
  'ImmobilizedBehavior',
  'ImmuneBehavior',
  'OnEndEffectBehavior',
  'PeriodicAreaEffectBehavior',
  'ShieldBehavior',
  'SourceCritChanceBonusBehavior',
  'StatModifierBehavior',
  'StunnedBehavior',
  'VulnerableBehavior',
]);

// DamageEffect 输出字段优先顺序（其余字段按源顺序追加，例如 ImpactVFXPrefab/ImpactSFX 等）。
const DAMAGE_KEY_ORDER = [
  'BaseDamage',
  'AttackScaling',
  'DamageType',
  'CanCrit',
  'IsDirect',
  'SuppressTargetHitVFX',
  'MoveStutter',
  'SourceHitFraction',
  'AttackScalingToken',
  'BaseDamageToken',
  'SourceHitFractionToken',
];

const SOURCE_META_KEYS = new Set(['__type__', '__hash__', '__asm__', '__end__', '__tail__']);

// ─────────────────────────────────────────────────────────────────────────────
// CLI
// ─────────────────────────────────────────────────────────────────────────────

function usage() {
  return [
    '用法: node tools/gen-data.mjs [选项]',
    '',
    '  --so-dump <dir>       so_dump 目录（默认 C:/Code/Deskrawl-Reverse/data/so_dump）',
    '  --out <dir>           产物目录（默认 kernel/data/generated）',
    '  --check               重算产物并与磁盘逐字节比较（不写盘）',
    '  --self-check          生成后对 readout 归档做 wl/AbilityData 自校验',
    '  --archive <name|dir>  指定归档（默认取最新的 20261230T... 归档）',
    '  --readout-root <dir>  DeskrawlProbe 根目录',
    '  --game-assembly <dll> 当前 GameAssembly.dll（默认 Steam 安装目录）',
    '  --json                自校验只输出 JSON',
    '  --help',
  ].join('\n');
}

function parseArgs(argv) {
  const opts = {
    soDump: DEFAULT_SO_DUMP,
    outDir: DEFAULT_OUT_DIR,
    readoutRoot: DEFAULT_READOUT_ROOT,
    gameAssembly: DEFAULT_GAME_ASSEMBLY,
    archive: null,
    check: false,
    selfCheck: false,
    json: false,
    help: false,
  };
  const takesValue = new Set([
    '--so-dump',
    '--out',
    '--readout-root',
    '--archive',
    '--game-assembly',
  ]);
  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i];
    let value = null;
    if (arg.includes('=')) {
      const eq = arg.indexOf('=');
      value = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--check') {
      opts.check = true;
    } else if (arg === '--self-check') {
      opts.selfCheck = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (takesValue.has(arg)) {
      if (value === null) {
        i++;
        value = argv[i];
      }
      if (value === undefined || value === null || value === '') {
        throw new Error(`选项 ${arg} 需要一个值`);
      }
      if (arg === '--so-dump') opts.soDump = value;
      if (arg === '--out') opts.outDir = value;
      if (arg === '--readout-root') opts.readoutRoot = value;
      if (arg === '--game-assembly') opts.gameAssembly = value;
      if (arg === '--archive') {
        opts.archive = value;
        opts.selfCheck = true;
      }
    } else {
      throw new Error(`未知选项: ${arg}\n\n${usage()}`);
    }
  }
  if (opts.json && !opts.selfCheck) {
    throw new Error('--json 只能与 --self-check/--archive 一起使用');
  }
  return opts;
}

// ─────────────────────────────────────────────────────────────────────────────
// 通用助手
// ─────────────────────────────────────────────────────────────────────────────

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function readJsonl(filePath) {
  const text = readFileSync(filePath, 'utf8');
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    out.push(JSON.parse(line));
  }
  return out;
}

function cmp(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function sortNumericObject(obj) {
  const out = {};
  for (const key of Object.keys(obj).sort((a, b) => Number(a) - Number(b))) out[key] = obj[key];
  return out;
}

// PascalCase / acronym 字段 → snake_case。AoE 特判成 aoe（否则会得到 ao_e）。
function toSnake(key) {
  return key
    .replace(/AoE/g, 'Aoe')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// 未解析条目的归属字段：AbilityData 保留既有 ability_pathid/ability_name（输出逐字节不变）；
// 其余表统一用 table/record_pathid/record_name。
function issueRecordFields(state) {
  if (state.issueStyle === 'ability') {
    return { ability_pathid: state.record._pathid, ability_name: state.record._name };
  }
  return {
    table: state.table,
    record_pathid: state.record._pathid,
    record_name: state.record._name,
  };
}

function isAssetRef(v) {
  if (!isPlainObject(v)) return false;
  const keys = Object.keys(v);
  return (
    keys.length === 2 &&
    Object.prototype.hasOwnProperty.call(v, 'fileID') &&
    Object.prototype.hasOwnProperty.call(v, 'pathID')
  );
}

function isObscuredFloat(v) {
  return isPlainObject(v) && v.__type__ === 'ObscuredFloat';
}

function isManagedRef(v) {
  if (!isPlainObject(v)) return false;
  const keys = Object.keys(v);
  return keys.length === 1 && typeof v.__managed_ref_hash__ === 'string';
}

// LeveledFloat.bah(int)：f32(f32(PerLevel * f32(max(0, level-1))) + Base)
// base（伤害基值）= f32(f32(mst) + bah(level))，与 DamageEffect.wl 的 bov 结果对照。
function leveledFloatBah(base, perLevel, level) {
  const n = f32(Math.max(0, level - 1));
  const scaled = f32(f32(perLevel) * n);
  return f32(scaled + f32(base));
}

function predictedBaseValue(base, perLevel, level, mst = 0) {
  return f32(f32(mst) + leveledFloatBah(base, perLevel, level));
}

// ─────────────────────────────────────────────────────────────────────────────
// AbilityData → abilities.json（字段展开）
// ─────────────────────────────────────────────────────────────────────────────

function decodeObscuredFloat(obj, ctxPath, state) {
  if (
    isPlainObject(obj) &&
    obj.__type__ === 'ObscuredFloat' &&
    typeof obj.value === 'number' &&
    Number.isFinite(obj.value)
  ) {
    return obj.value;
  }
  state.issues.malformed.push({
    ...issueRecordFields(state),
    context: ctxPath,
    field: 'ObscuredFloat',
    detail: '缺少有限数值 value',
  });
  return null;
}

function convertAttackScaling(value, ctxPath, state) {
  const base = decodeObscuredFloat(value?.Base, `${ctxPath}.base`, state);
  const perLevel = decodeObscuredFloat(value?.PerLevel, `${ctxPath}.perLevel`, state);
  return { base, perLevel };
}

function expandManagedItem(item, ctxPath, stack, state) {
  const type = typeof item.__type__ === 'string' ? item.__type__ : null;
  const hash = typeof item.__hash__ === 'string' ? item.__hash__ : null;
  const typeKey = type ?? '(missing)';

  state.stats.effectNodes++;
  state.stats.byType[typeKey] = (state.stats.byType[typeKey] || 0) + 1;
  if (type === 'DamageEffect') state.stats.damageEffects++;
  if (type === null || !state.knownTypes.has(type)) {
    state.issues.unknownTypes.push({
      ...issueRecordFields(state),
      context: ctxPath,
      hash,
      type,
    });
  }

  const nextStack = new Set(stack);
  if (hash) nextStack.add(hash);

  const sourceKeys = Object.keys(item).filter((k) => !SOURCE_META_KEYS.has(k));
  const keys =
    type === 'DamageEffect'
      ? [
          ...DAMAGE_KEY_ORDER.filter((k) => sourceKeys.includes(k)),
          ...sourceKeys.filter((k) => !DAMAGE_KEY_ORDER.includes(k)),
        ]
      : sourceKeys;

  const out = { __type__: type, __hash__: hash };
  for (const key of keys) {
    // 只有 DamageEffect.AttackScaling 是 LeveledFloat；HealEffect.AttackScaling 是普通数值倍率（如 0）。
    if (key === 'AttackScaling' && type === 'DamageEffect') {
      out.attack_scaling = convertAttackScaling(item[key], `${ctxPath}.attack_scaling`, state);
      continue;
    }
    const outKey = toSnake(key);
    if (Object.prototype.hasOwnProperty.call(out, outKey)) {
      state.issues.malformed.push({
        ...issueRecordFields(state),
        context: ctxPath,
        field: key,
        detail: `输出字段名冲突 ${outKey}`,
      });
    }
    out[outKey] = convertValue(item[key], `${ctxPath}.${outKey}`, nextStack, state);
  }

  if (type === 'DamageEffect') validateDamageEffect(out, ctxPath, state);
  return out;
}

function resolveManagedRef(ref, ctxPath, stack, state) {
  const hash = ref.__managed_ref_hash__;
  const item = state.itemsByHash.get(hash);
  if (!item) {
    state.issues.managedRefs.push({
      ...issueRecordFields(state),
      context: ctxPath,
      hash,
      reason: 'missing_in_managed_items',
    });
    return { __managed_ref_hash__: hash };
  }
  if (stack.has(hash)) {
    state.issues.managedRefs.push({
      ...issueRecordFields(state),
      context: ctxPath,
      hash,
      reason: 'cycle',
    });
    return { __managed_ref_hash__: hash };
  }
  return expandManagedItem(item, ctxPath, stack, state);
}

function convertValue(value, ctxPath, stack, state) {
  if (value === null || typeof value !== 'object') return value;

  if (Array.isArray(value)) {
    return value.map((v, i) => convertValue(v, `${ctxPath}[${i}]`, stack, state));
  }

  if (isManagedRef(value)) return resolveManagedRef(value, ctxPath, stack, state);

  if (isAssetRef(value)) {
    state.issues.assetRefs.push({
      ...issueRecordFields(state),
      context: ctxPath,
      fileID: value.fileID,
      pathID: value.pathID,
    });
    return { fileID: value.fileID, pathID: value.pathID };
  }

  if (isObscuredFloat(value)) {
    return decodeObscuredFloat(value, ctxPath, state);
  }

  // 其余 LeveledFloat 形态字段（如 HealEffect.PercentHeal）：Base/PerLevel 均为 ObscuredFloat。
  // 输出统一为 { base, perLevel } 取解码后 value。
  if (
    Object.prototype.hasOwnProperty.call(value, 'Base') &&
    Object.prototype.hasOwnProperty.call(value, 'PerLevel') &&
    isObscuredFloat(value.Base) &&
    isObscuredFloat(value.PerLevel)
  ) {
    return {
      base: decodeObscuredFloat(value.Base, `${ctxPath}.base`, state),
      perLevel: decodeObscuredFloat(value.PerLevel, `${ctxPath}.perLevel`, state),
    };
  }

  if (typeof value.__type__ === 'string') {
    const out = { __type__: value.__type__ };
    for (const key of Object.keys(value)) {
      if (SOURCE_META_KEYS.has(key)) continue;
      const outKey = toSnake(key);
      out[outKey] = convertValue(value[key], `${ctxPath}.${outKey}`, stack, state);
    }
    return out;
  }

  const out = {};
  for (const key of Object.keys(value)) {
    if (key.startsWith('__') && key.endsWith('__')) continue;
    const outKey = toSnake(key);
    if (Object.prototype.hasOwnProperty.call(out, outKey)) {
      state.issues.malformed.push({
        ...issueRecordFields(state),
        context: ctxPath,
        field: key,
        detail: `输出字段名冲突 ${outKey}`,
      });
    }
    out[outKey] = convertValue(value[key], `${ctxPath}.${outKey}`, stack, state);
  }
  return out;
}

function validateDamageEffect(out, ctxPath, state) {
  const bad = [];
  if (typeof out.base_damage !== 'number' || !Number.isFinite(out.base_damage)) {
    bad.push('base_damage');
  }
  const as = out.attack_scaling;
  if (
    !isPlainObject(as) ||
    typeof as.base !== 'number' ||
    !Number.isFinite(as.base) ||
    typeof as.perLevel !== 'number' ||
    !Number.isFinite(as.perLevel)
  ) {
    bad.push('attack_scaling.base/perLevel');
  }
  if (!Number.isInteger(out.damage_type)) bad.push('damage_type');
  for (const key of ['can_crit', 'is_direct', 'suppress_target_hit_vfx']) {
    if (typeof out[key] !== 'boolean') bad.push(key);
  }
  for (const key of ['source_hit_fraction', 'move_stutter']) {
    if (typeof out[key] !== 'number' || !Number.isFinite(out[key])) bad.push(key);
  }
  if (bad.length > 0) {
    state.issues.malformed.push({
      ...issueRecordFields(state),
      context: ctxPath,
      field: 'DamageEffect',
      detail: `缺少或类型不符: ${bad.join(', ')}`,
    });
  }
}

function normalizeAbility(raw, abilityPathIds, stats, issues) {
  const items = Array.isArray(raw?._managedRefs?.__items__) ? raw._managedRefs.__items__ : [];
  const itemsByHash = new Map();
  for (const item of items) {
    if (item && typeof item.__hash__ === 'string') itemsByHash.set(item.__hash__, item);
  }
  stats.managedItems += items.length;

  const state = {
    table: 'AbilityData',
    record: { _pathid: raw._pathid, _name: raw._name },
    issueStyle: 'ability',
    knownTypes: KNOWN_EFFECT_TYPES,
    itemsByHash,
    stats,
    issues,
  };

  let inheritsBuffsFrom = null;
  if (raw.InheritsBuffsFrom) {
    const ref = raw.InheritsBuffsFrom;
    inheritsBuffsFrom = { fileID: ref.fileID, pathID: ref.pathID };
    // InheritsBuffsFrom 指向 AbilityData 自身，表内可判定；当前 AbilityData.json 全为 null。
    if (typeof ref.pathID !== 'number' || !abilityPathIds.has(ref.pathID)) {
      state.issues.assetRefs.push({
        ...issueRecordFields(state),
        context: 'InheritsBuffsFrom',
        fileID: ref.fileID,
        pathID: ref.pathID,
      });
    }
  }

  const effects = [];
  const rawEffects = Array.isArray(raw.Effects) ? raw.Effects : [];
  for (let i = 0; i < rawEffects.length; i++) {
    const entry = rawEffects[i];
    const ctx = `Effects[${i}]`;
    stats.topLevelEffects++;
    if (isManagedRef(entry)) {
      effects.push(resolveManagedRef(entry, ctx, new Set(), state));
    } else {
      effects.push(convertValue(entry, ctx, new Set(), state));
    }
  }

  return {
    _pathid: raw._pathid,
    _name: raw._name,
    AbilityName: raw.AbilityName ?? null,
    Tags: Array.isArray(raw.Tags) ? raw.Tags.slice() : [],
    InheritsBuffsFrom: inheritsBuffsFrom,
    SuppressTargetHitVFX: Boolean(raw.SuppressTargetHitVFX),
    Effects: effects,
  };
}

function generateAbilityData(raw, rawBuf) {
  if (!Array.isArray(raw)) throw new Error('AbilityData.json 不是数组');
  const sha256 = sha256Hex(rawBuf);
  const source = {
    file: 'AbilityData.json',
    sha256,
    bytes: rawBuf.length,
    records: raw.length,
  };

  const pathIds = raw.map((r) => r?._pathid);
  const badPathId = pathIds.filter((p) => !Number.isInteger(p));
  if (badPathId.length > 0) {
    throw new Error(`AbilityData 记录 _pathid 缺失或不是整数（${badPathId.length} 条）`);
  }
  const dupPathIds = pathIds.filter((p, i) => pathIds.indexOf(p) !== i);
  if (dupPathIds.length > 0) {
    throw new Error(`AbilityData 记录 _pathid 重复: ${[...new Set(dupPathIds)].join(', ')}`);
  }
  const abilityPathIds = new Set(pathIds);

  const stats = {
    topLevelEffects: 0,
    effectNodes: 0,
    damageEffects: 0,
    managedItems: 0,
    byType: Object.create(null),
  };
  const issues = { malformed: [], managedRefs: [], unknownTypes: [], assetRefs: [] };

  const abilities = raw.map((record) => normalizeAbility(record, abilityPathIds, stats, issues));
  abilities.sort((a, b) => a._pathid - b._pathid);

  const byType = {};
  for (const key of Object.keys(stats.byType).sort()) byType[key] = stats.byType[key];

  const counts = {
    abilities: abilities.length,
    top_level_effects: stats.topLevelEffects,
    effect_nodes: stats.effectNodes,
    damage_effects: stats.damageEffects,
    managed_items: stats.managedItems,
    by_type: byType,
  };

  const abilitiesDoc = {
    _schema: 'deskrawl-kernel/abilities@1',
    _generator: { tool: TOOL, version: GENERATOR_VERSION },
    _source: source,
    counts,
    abilities,
  };

  // 未解析报告：排序保证确定性；不丢弃任何引用，abilities.json 中保留原始 ref / 占位符。
  for (const arr of Object.values(issues)) {
    arr.sort(
      (a, b) =>
        cmp(a.ability_pathid, b.ability_pathid) ||
        cmp(a.ability_name, b.ability_name) ||
        cmp(a.context ?? '', b.context ?? '') ||
        cmp(a.hash ?? '', b.hash ?? '') ||
        cmp(a.pathID ?? 0, b.pathID ?? 0) ||
        cmp(a.type ?? '', b.type ?? '') ||
        cmp(a.field ?? '', b.field ?? ''),
    );
  }

  const malformed = issues.malformed;
  const managedRefs = issues.managedRefs;
  const unknownTypes = issues.unknownTypes;
  const assetRefs = issues.assetRefs;

  const unresolvedDoc = {
    _schema: 'deskrawl-kernel/abilities-unresolved@1',
    _generator: { tool: TOOL, version: GENERATOR_VERSION },
    _source: source,
    counts: {
      unresolved_managed_refs: managedRefs.length,
      unknown_effect_types: unknownTypes.length,
      malformed_fields: malformed.length,
      unresolved_asset_refs: assetRefs.length,
      total:
        managedRefs.length + unknownTypes.length + malformed.length + assetRefs.length,
    },
    unresolved_managed_refs: managedRefs,
    unknown_effect_types: unknownTypes,
    malformed_fields: malformed,
    unresolved_asset_refs: assetRefs.map((r) => ({
      ability_pathid: r.ability_pathid,
      ability_name: r.ability_name,
      context: r.context,
      fileID: r.fileID,
      pathID: r.pathID,
    })),
    notes: [
      'unresolved_asset_refs：abilities.json 里保留的资产引用 {fileID, pathID}，本切片只加载 AbilityData，未解析其目标表/资源（VFX/SFX/Prefab/StatusEffect 等）；不属于伤害数值。',
      'unresolved_managed_refs：Effect 的 __managed_ref_hash__ 在所属 AbilityData._managedRefs.__items__ 中未命中或成环；命中时为展开，不为 0 表示数据缺口。',
      'unknown_effect_types：__type__ 不在 dump.cs 已核对的 15 种 AbilityEffect 子类内；未知类型仍按通用字段映射展开并保留在 abilities.json，不丢弃。',
      'malformed_fields：DamageEffect 必填字段缺失/类型不符或 ObscuredFloat 缺少 value；当前 AbilityData.json 应为 0。',
    ],
  };

  const serialized = {
    abilities: JSON.stringify(abilitiesDoc, null, 2) + '\n',
    unresolved: JSON.stringify(unresolvedDoc, null, 2) + '\n',
  };

  return { abilitiesDoc, unresolvedDoc, source, counts, serialized };
}

// ─────────────────────────────────────────────────────────────────────────────
// 其余核心表 → <table>.json（机械展开，不加入解释性字段）
// ─────────────────────────────────────────────────────────────────────────────

function normalizeSoRecord(raw, spec, stats, issues) {
  const items = Array.isArray(raw?._managedRefs?.__items__) ? raw._managedRefs.__items__ : [];
  const itemsByHash = new Map();
  for (const item of items) {
    if (item && typeof item.__hash__ === 'string') itemsByHash.set(item.__hash__, item);
  }
  stats.managedItems += items.length;

  const state = {
    table: spec.table,
    record: { _pathid: raw._pathid, _name: raw._name },
    issueStyle: 'table',
    knownTypes: KNOWN_TABLE_MANAGED_TYPES,
    itemsByHash,
    stats,
    issues,
  };

  const out = { _pathid: raw._pathid, _name: raw._name };
  for (const key of Object.keys(raw)) {
    if (key === '_pathid' || key === '_name' || key === '_file' || key === '_managedRefs') continue;
    const outKey = toSnake(key);
    if (Object.prototype.hasOwnProperty.call(out, outKey)) {
      state.issues.malformed.push({
        ...issueRecordFields(state),
        context: '$',
        field: key,
        detail: `输出字段名冲突 ${outKey}`,
      });
    }
    out[outKey] = convertValue(raw[key], outKey, new Set(), state);
  }
  return out;
}

function generateSoTable(spec, raw, rawBuf) {
  const fileName = `${spec.table}.json`;
  if (!Array.isArray(raw)) throw new Error(`${fileName} 不是数组`);
  const source = {
    file: fileName,
    sha256: sha256Hex(rawBuf),
    bytes: rawBuf.length,
    records: raw.length,
  };

  const pathIds = raw.map((r) => r?._pathid);
  const badPathId = pathIds.filter((p) => !Number.isInteger(p));
  if (badPathId.length > 0) {
    throw new Error(`${spec.table} 记录 _pathid 缺失或不是整数（${badPathId.length} 条）`);
  }
  const dupPathIds = pathIds.filter((p, i) => pathIds.indexOf(p) !== i);
  if (dupPathIds.length > 0) {
    throw new Error(`${spec.table} 记录 _pathid 重复: ${[...new Set(dupPathIds)].join(', ')}`);
  }

  const stats = {
    effectNodes: 0,
    damageEffects: 0,
    managedItems: 0,
    byType: Object.create(null),
  };
  const issues = { malformed: [], managedRefs: [], unknownTypes: [], assetRefs: [] };

  const records = raw.map((record) => normalizeSoRecord(record, spec, stats, issues));
  records.sort((a, b) => a._pathid - b._pathid);

  for (const arr of Object.values(issues)) {
    arr.sort(
      (a, b) =>
        cmp(a.table ?? '', b.table ?? '') ||
        cmp(a.record_pathid ?? 0, b.record_pathid ?? 0) ||
        cmp(a.record_name ?? '', b.record_name ?? '') ||
        cmp(a.context ?? '', b.context ?? '') ||
        cmp(a.hash ?? '', b.hash ?? '') ||
        cmp(a.pathID ?? 0, b.pathID ?? 0) ||
        cmp(a.type ?? '', b.type ?? '') ||
        cmp(a.field ?? '', b.field ?? ''),
    );
  }

  const byType = {};
  for (const key of Object.keys(stats.byType).sort()) byType[key] = stats.byType[key];
  const counts = {
    records: records.length,
    managed_items: stats.managedItems,
    effect_nodes: stats.effectNodes,
    damage_effects: stats.damageEffects,
    by_type: byType,
  };
  const doc = {
    _schema: spec.schema,
    _generator: { tool: TOOL, version: GENERATOR_VERSION },
    _source: source,
    counts,
    [spec.recordsKey]: records,
  };
  return {
    spec,
    source,
    counts,
    issues,
    serialized: JSON.stringify(doc, null, 2) + '\n',
  };
}

function buildTablesUnresolvedDoc(tables) {
  const all = { malformed: [], managedRefs: [], unknownTypes: [], assetRefs: [] };
  for (const t of tables) {
    for (const key of Object.keys(all)) all[key].push(...t.issues[key]);
  }
  for (const arr of Object.values(all)) {
    arr.sort(
      (a, b) =>
        cmp(a.table ?? '', b.table ?? '') ||
        cmp(a.record_pathid ?? 0, b.record_pathid ?? 0) ||
        cmp(a.record_name ?? '', b.record_name ?? '') ||
        cmp(a.context ?? '', b.context ?? '') ||
        cmp(a.hash ?? '', b.hash ?? '') ||
        cmp(a.pathID ?? 0, b.pathID ?? 0) ||
        cmp(a.type ?? '', b.type ?? '') ||
        cmp(a.field ?? '', b.field ?? ''),
    );
  }
  const byTable = {};
  for (const t of tables) {
    byTable[t.spec.table] = {
      records: t.counts.records,
      managed_items: t.counts.managed_items,
      effect_nodes: t.counts.effect_nodes,
      damage_effects: t.counts.damage_effects,
      unresolved_managed_refs: t.issues.managedRefs.length,
      unknown_effect_types: t.issues.unknownTypes.length,
      malformed_fields: t.issues.malformed.length,
      unresolved_asset_refs: t.issues.assetRefs.length,
    };
  }
  const counts = {
    tables: tables.length,
    unresolved_managed_refs: all.managedRefs.length,
    unknown_effect_types: all.unknownTypes.length,
    malformed_fields: all.malformed.length,
    unresolved_asset_refs: all.assetRefs.length,
    total:
      all.managedRefs.length + all.unknownTypes.length + all.malformed.length + all.assetRefs.length,
    by_table: byTable,
  };
  return {
    _schema: 'deskrawl-kernel/tables-unresolved@1',
    _generator: { tool: TOOL, version: GENERATOR_VERSION },
    _sources: tables.map((t) => t.source),
    counts,
    unresolved_managed_refs: all.managedRefs,
    unknown_effect_types: all.unknownTypes,
    malformed_fields: all.malformed,
    unresolved_asset_refs: all.assetRefs,
    notes: [
      '范围：本轮生成的 9 张表（StatusEffectData / TalentData / TalentEffects / EquipmentEffects / RuneData / RuneSetData / ItemData / GemData / HeroData），不含 AbilityData（其未解析报告单独在 _unresolved.json）与未纳入的 Enemy/SlaveData 等表。',
      'unresolved_asset_refs：源记录里的资产引用 {fileID, pathID} 原样保留在生成物中，本工具不做跨表解析，因此全部列入；目标表/资源（Icon、Ability、VFX 等）是否存在于 so_dump 不在本报告判定范围。',
      'unresolved_managed_refs：Effect 的 __managed_ref_hash__ 在所属记录的 _managedRefs.__items__ 中未命中或成环；命中时展开，不为 0 表示数据缺口。',
      'unknown_effect_types：__type__ 不在 dump.cs 已核对的 33 种类型（15 种 AbilityEffect 子类 + StatScaledDamageEffect + 17 种 StatusEffectBehavior 子类）内；未知类型仍按通用字段映射展开并保留，不丢弃。',
      'malformed_fields：DamageEffect 必填字段缺失/类型不符、ObscuredFloat 缺少有限数值 value，或蛇形字段名冲突；当前应为 0。',
    ],
  };
}

function generateAll(soDumpDir) {
  const abilityPath = join(soDumpDir, 'AbilityData.json');
  if (!existsSync(abilityPath)) throw new Error(`找不到数据源: ${abilityPath}`);
  const abilityBuf = readFileSync(abilityPath);
  const abilityRaw = JSON.parse(abilityBuf.toString('utf8'));
  const abilities = generateAbilityData(abilityRaw, abilityBuf);

  const tables = [];
  for (const spec of TABLE_SPECS) {
    const srcPath = join(soDumpDir, `${spec.table}.json`);
    if (!existsSync(srcPath)) throw new Error(`找不到数据源: ${srcPath}`);
    const buf = readFileSync(srcPath);
    const raw = JSON.parse(buf.toString('utf8'));
    tables.push(generateSoTable(spec, raw, buf));
  }
  const unresolvedTablesDoc = buildTablesUnresolvedDoc(tables);
  const serialized = {
    abilities: abilities.serialized.abilities,
    unresolved: abilities.serialized.unresolved,
    ...Object.fromEntries(tables.map((t) => [t.spec.key, t.serialized])),
    unresolvedTables: JSON.stringify(unresolvedTablesDoc, null, 2) + '\n',
  };
  return { ...abilities, tables, unresolvedTablesDoc, serialized };
}

// ─────────────────────────────────────────────────────────────────────────────
// 归档定位与自校验（生成物之外：只读 archive + side tables，用于验证与归属判断）
// ─────────────────────────────────────────────────────────────────────────────

function resolveArchiveDir(opts) {
  if (opts.archive) {
    const direct = resolve(opts.archive);
    if (existsSync(direct) && statSync(direct).isDirectory()) return direct;
    const underRoot = resolve(opts.readoutRoot, opts.archive);
    if (existsSync(underRoot) && statSync(underRoot).isDirectory()) return underRoot;
    throw new Error(`找不到归档: ${opts.archive}（也查了 ${underRoot}）`);
  }
  if (!existsSync(opts.readoutRoot)) {
    throw new Error(`找不到 readout 根目录: ${opts.readoutRoot}`);
  }
  const required = ['manifest.json', 'events.jsonl', 'native-operands.jsonl'];
  const dirs = readdirSync(opts.readoutRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((name) =>
      required.every((f) => existsSync(join(opts.readoutRoot, name, f))),
    )
    .sort();
  if (dirs.length === 0) {
    throw new Error(`readout 根目录下没有含 ${required.join('/')} 的归档: ${opts.readoutRoot}`);
  }
  return join(opts.readoutRoot, dirs[dirs.length - 1]);
}

function readSoTable(soDumpDir, tableName) {
  const filePath = join(soDumpDir, `${tableName}.json`);
  if (!existsSync(filePath)) throw new Error(`自校验需要 side table: ${filePath}`);
  const raw = JSON.parse(readFileSync(filePath, 'utf8'));
  if (!Array.isArray(raw)) throw new Error(`${filePath} 不是数组`);
  return raw;
}

function signatureOfSoDamageItem(item) {
  const asc = item?.AttackScaling;
  if (!isPlainObject(asc) || !isPlainObject(asc.Base) || !isPlainObject(asc.PerLevel)) {
    return null;
  }
  const pick = (o) => ({
    hash: (o.hash ?? 0) | 0,
    hiddenValue: (o.hiddenValue ?? 0) | 0,
    cryptoKey: (o.cryptoKey ?? 0) | 0,
    value: o.value,
  });
  const base = pick(asc.Base);
  const perLevel = pick(asc.PerLevel);
  if (
    typeof base.value !== 'number' ||
    !Number.isFinite(base.value) ||
    typeof perLevel.value !== 'number' ||
    !Number.isFinite(perLevel.value)
  ) {
    return null;
  }
  return { base, perLevel };
}

function signatureKeyFromTriples(base, perLevel) {
  return [
    (base.hash ?? 0) | 0,
    (base.hiddenValue ?? 0) | 0,
    (base.cryptoKey ?? 0) | 0,
    (perLevel.hash ?? 0) | 0,
    (perLevel.hiddenValue ?? 0) | 0,
    (perLevel.cryptoKey ?? 0) | 0,
  ].join('|');
}

function parseHexSignature(hex) {
  if (typeof hex !== 'string' || !/^[0-9a-fA-F]{80}$/.test(hex)) {
    return { valid: false, hex: typeof hex === 'string' ? hex : null, base: null, perLevel: null };
  }
  // attack_scaling_hex 是内存字节流（hex 顺序即内存顺序），字段按 x86 小端 i32 读。
  const i32 = (byteOffset) => Buffer.from(hex.slice(byteOffset * 2, byteOffset * 2 + 8), 'hex').readInt32LE(0);
  const base = { hash: i32(0), hiddenValue: i32(4), cryptoKey: i32(8) };
  const perLevel = { hash: i32(20), hiddenValue: i32(24), cryptoKey: i32(28) };
  const paddingZero =
    /^0{16}$/.test(hex.slice(24, 40)) && /^0{16}$/.test(hex.slice(64, 80));
  return { valid: true, hex, base, perLevel, padding_zero: paddingZero };
}

// 扫描四张 so_dump 表里的全部 DamageEffect（只读；仅自校验用）。
function collectSoDamageEffectCandidates(soDumpDir, manifest) {
  const tableNames = ['AbilityData', 'EquipmentEffects', 'TalentEffects', 'StatusEffectData'];
  const talentData = readSoTable(soDumpDir, 'TalentData');
  const liveTalents = Array.isArray(manifest.build?.live?.talents) ? manifest.build.live.talents : [];
  const livePointsByName = new Map(
    liveTalents
      .filter((t) => t && typeof t.name === 'string')
      .map((t) => [t.name, typeof t.points === 'number' ? t.points : null]),
  );
  // 天赋记录 → 其 Effect 资产 pathID 的归属（TalentEffects 里没有反向引用）。
  const talentOwnersByEffectPath = new Map();
  for (const talent of talentData) {
    const refs = Array.isArray(talent.Effects) ? talent.Effects : [];
    for (const ref of refs) {
      if (!isAssetRef(ref)) continue;
      if (!talentOwnersByEffectPath.has(ref.pathID)) talentOwnersByEffectPath.set(ref.pathID, []);
      talentOwnersByEffectPath.get(ref.pathID).push({
        talent_pathid: talent._pathid,
        talent_name: talent._name,
        display_name: talent.TalentName ?? null,
        live_points: livePointsByName.has(talent._name) ? livePointsByName.get(talent._name) : null,
      });
    }
  }

  const bySig = new Map();
  const byTable = {};
  const invalid = [];
  let total = 0;

  for (const table of tableNames) {
    let records;
    try {
      records = readSoTable(soDumpDir, table);
    } catch (e) {
      invalid.push({ table, reason: String(e.message ?? e) });
      continue;
    }
    byTable[table] = 0;
    for (const record of records) {
      const items = Array.isArray(record?._managedRefs?.__items__)
        ? record._managedRefs.__items__
        : [];
      for (const item of items) {
        if (!item || item.__type__ !== 'DamageEffect') continue;
        const sig = signatureOfSoDamageItem(item);
        if (!sig) {
          invalid.push({ table, record_pathid: record._pathid, hash: item.__hash__ ?? null, reason: 'AttackScaling 三元组/数值缺失' });
          continue;
        }
        total++;
        byTable[table]++;
        const key = signatureKeyFromTriples(sig.base, sig.perLevel);
        const candidate = {
          table,
          record_pathid: record._pathid,
          record_name: record._name,
          record_class: record._class ?? null,
          ability_pathid: table === 'AbilityData' ? record._pathid : null,
          ability_name: table === 'AbilityData' ? record._name : null,
          damage_effect_hash: item.__hash__ ?? null,
          source_values: { base: sig.base.value, perLevel: sig.perLevel.value },
          source_fields: {
            base_damage: item.BaseDamage,
            damage_type: item.DamageType,
            can_crit: item.CanCrit,
            is_direct: item.IsDirect,
            suppress_target_hit_vfx: item.SuppressTargetHitVFX,
            move_stutter: item.MoveStutter,
            source_hit_fraction: item.SourceHitFraction,
          },
          equipment_target_ability_pathid:
            table === 'EquipmentEffects' ? (record.Ability?.pathID ?? null) : null,
          talent_owners: table === 'TalentEffects' ? (talentOwnersByEffectPath.get(record._pathid) ?? []) : [],
        };
        if (!bySig.has(key)) bySig.set(key, []);
        bySig.get(key).push(candidate);
      }
    }
  }

  for (const list of bySig.values()) {
    list.sort(
      (a, b) =>
        cmp(a.table, b.table) ||
        cmp(a.record_pathid, b.record_pathid) ||
        cmp(a.damage_effect_hash ?? '', b.damage_effect_hash ?? ''),
    );
  }

  return { bySig, total, byTable, invalid };
}

// 能力等级模型（仅用于自校验）：base 来自 save.LearnedAbilities；符文等级来自 live.runes × RuneData.AbilityLevels。
function deriveLevelModel(manifest, soDumpDir, generatedAbilities) {
  const runeData = readSoTable(soDumpDir, 'RuneData');
  const runeSetData = readSoTable(soDumpDir, 'RuneSetData');
  const equipmentEffects = readSoTable(soDumpDir, 'EquipmentEffects');
  const runeByName = new Map(runeData.map((r) => [r._name, r]));
  const setByPath = new Map(runeSetData.map((r) => [r._pathid, r]));
  const eqByPath = new Map(equipmentEffects.map((r) => [r._pathid, r]));

  const learned = new Map(
    (manifest.build?.save?.LearnedAbilities ?? [])
      .filter((x) => x && typeof x.AbilityName === 'string')
      .map((x) => [x.AbilityName, x.Level]),
  );
  const equippedRunes = Array.isArray(manifest.build?.live?.runes)
    ? manifest.build.live.runes
    : [];

  // 已装备符文的套装件数（按 RuneData.Set.pathID 计数）。
  const equippedCountBySet = new Map();
  const runeLookups = [];
  for (const r of equippedRunes) {
    const rec = runeByName.get(r.name);
    if (!rec) {
      runeLookups.push({ rune: r.name, rune_level: r.level, reason: 'not found in RuneData' });
      continue;
    }
    const setPathId = rec.Set?.pathID;
    if (typeof setPathId === 'number') {
      equippedCountBySet.set(setPathId, (equippedCountBySet.get(setPathId) || 0) + 1);
    }
  }

  const activeSetBonuses = [];
  let unmodeledSetAbilityLevelBonuses = 0;
  for (const [setPathId, ownedCount] of [...equippedCountBySet.entries()].sort((a, b) => a[0] - b[0])) {
    const setRec = setByPath.get(setPathId);
    if (!setRec) continue;
    for (const bonus of setRec.Bonuses || []) {
      if ((bonus.RequiredCount | 0) > ownedCount) continue;
      const effects = [];
      for (const ref of bonus.Effects || []) {
        if (!isAssetRef(ref)) continue;
        const eq = eqByPath.get(ref.pathID);
        effects.push({
          pathID: ref.pathID,
          name: eq?._name ?? null,
          class: eq?._class ?? null,
          target_ability_pathid: eq?.Ability?.pathID ?? null,
        });
      }
      const abilityLevelsCount = (bonus.AbilityLevels || []).length;
      if (abilityLevelsCount > 0) unmodeledSetAbilityLevelBonuses++;
      activeSetBonuses.push({
        set_pathid: setPathId,
        set_name: setRec._name,
        owned_count: ownedCount,
        required_count: bonus.RequiredCount,
        modifiers_count: (bonus.Modifiers || []).length,
        ability_levels_count: abilityLevelsCount,
        effects,
      });
    }
  }

  const abilityEffectOverrides = [];
  for (const bonus of activeSetBonuses) {
    for (const ef of bonus.effects) {
      const eq = eqByPath.get(ef.pathID);
      if (!eq || eq._class !== 'EquipmentEffect_AbilityEffectOverride') continue;
      const refs = Array.isArray(eq.OverrideEffects) ? eq.OverrideEffects : [];
      abilityEffectOverrides.push({
        set_name: bonus.set_name,
        set_pathid: bonus.set_pathid,
        required_count: bonus.required_count,
        owned_count: bonus.owned_count,
        equipment_effect_name: eq._name,
        equipment_effect_class: eq._class,
        equipment_effect_pathid: eq._pathid,
        target_ability_pathid: eq.Ability?.pathID ?? null,
        casts_required: eq.CastsRequired ?? null,
        override_effect_hashes: refs
          .filter((r) => isManagedRef(r))
          .map((r) => r.__managed_ref_hash__),
      });
    }
  }

  const effectiveByPathId = new Map();
  for (const ability of generatedAbilities) {
    const base = learned.get(ability.AbilityName);
    const grants = [];
    for (const r of equippedRunes) {
      const rec = runeByName.get(r.name);
      if (!rec) continue;
      for (const g of rec.AbilityLevels || []) {
        const applies =
          g.AllAbilities === true || g.Ability?.pathID === ability._pathid;
        if (!applies) continue;
        const every = g.EveryNRuneLevels | 0;
        const runeLevel = r.level | 0;
        const grant = (g.Levels | 0) + (every > 0 ? Math.floor(runeLevel / every) : 0);
        grants.push({
          rune: r.name,
          rune_level: r.level,
          levels: g.Levels,
          every_n_rune_levels: g.EveryNRuneLevels,
          grant,
        });
      }
    }
    if (typeof base !== 'number' && grants.length === 0) continue;
    const totalGrant = grants.reduce((s, g) => s + g.grant, 0);
    const effectiveLevel = typeof base === 'number' ? base + totalGrant : null;
    effectiveByPathId.set(ability._pathid, {
      ability_pathid: ability._pathid,
      ability_name: ability._name,
      display_name: ability.AbilityName ?? null,
      base_level_from_learned_abilities: typeof base === 'number' ? base : null,
      rune_grants: grants,
      effective_level: effectiveLevel,
      set_bonus_grants_unmodeled: unmodeledSetAbilityLevelBonuses > 0,
    });
  }

  const report = {
    manifest_character_level: manifest.build?.level ?? null,
    formula: {
      bah: 'f32(f32(perLevel * f32(max(0, level - 1))) + base)',
      base_value: 'f32(f32(mst) + bah(level))',
    },
    level_bases: {
      ability: 'base = manifest.build.save.LearnedAbilities[AbilityName].Level；rune grants = manifest.build.live.runes × RuneData.AbilityLevels（Levels + floor(runeLevel / EveryNRuneLevels)；EveryNRuneLevels≤0 只取 Levels）',
      rune_set_bonuses: 'set bonus AbilityLevels 未建模；本归档激活套装奖励中该字段均为空',
      manifest_character_level: 'build.level 是角色等级（70），不是 AbilityData 的等级基准；直接用 70 代入与记录不符',
    },
    equipped_runes: equippedRunes.map((r) => ({ name: r.name, level: r.level })),
    rune_lookup_issues: runeLookups,
    active_set_bonuses: activeSetBonuses,
    unmodeled_set_bonus_ability_level_bonuses: unmodeledSetAbilityLevelBonuses,
    ability_effect_overrides: abilityEffectOverrides,
    ability_effective_levels: [...effectiveByPathId.values()],
  };

  return { report, effectiveByPathId, overrides: abilityEffectOverrides };
}

function evaluateCandidateAtLevel(candidate, pattern, level) {
  const predicted = new Set();
  let allMatch = true;
  let allHaveRecorded = true;
  for (const p of pattern.groups) {
    const mst = typeof p.wl.mst === 'number' ? p.wl.mst : 0;
    const pred = predictedBaseValue(
      candidate.source_values.base,
      candidate.source_values.perLevel,
      level,
      mst,
    );
    predicted.add(pred);
    if (!p.bov || typeof p.bov.scaling !== 'number') {
      allHaveRecorded = false;
      allMatch = false;
      continue;
    }
    if (f32(p.bov.scaling) !== pred) allMatch = false;
  }
  return {
    level,
    predicted_scalings: [...predicted],
    matches_recorded: allHaveRecorded && allMatch,
  };
}

function runSelfCheck(opts, soDumpDir, generated) {
  const archiveDir = resolveArchiveDir(opts);
  const manifest = JSON.parse(readFileSync(join(archiveDir, 'manifest.json'), 'utf8'));
  const gameAssemblyPath = resolve(opts.gameAssembly);
  const gameAssemblyExists = existsSync(gameAssemblyPath);
  const archiveAssemblySha = manifest.game?.assembly_sha256 ?? null;
  const currentAssemblySha = gameAssemblyExists
    ? sha256Hex(readFileSync(gameAssemblyPath))
    : null;
  // manifest.game.assembly_sha256 由 Probe 以大写十六进制写出，sha256Hex 为小写；
  // 指纹比对统一小写（显示仍用原值）。
  const normSha = (v) => (typeof v === 'string' ? v.toLowerCase() : v);
  const buildMatches =
    archiveAssemblySha && currentAssemblySha
      ? normSha(archiveAssemblySha) === normSha(currentAssemblySha)
      : null;
  const buildGate = {
    archive_game_version: manifest.game?.version ?? null,
    archive_game_patch: manifest.game?.patch ?? null,
    archive_assembly_sha256: archiveAssemblySha,
    current_game_assembly_path: gameAssemblyPath,
    current_game_assembly_exists: gameAssemblyExists,
    current_game_assembly_sha256: currentAssemblySha,
    matches_current_game: buildMatches,
    status:
      buildMatches === true
        ? 'current'
        : buildMatches === false
          ? 'stale_archive'
          : 'unknown',
    note:
      'manifest.game.assembly_sha256 是生成该 readout 时运行的游戏程序集指纹；与当前 GameAssembly.dll 不一致（stale_archive）说明归档来自旧构建，SO 数值对拍只是历史参考，不能当作当前 SO 的验收。manifest.game.version/patch 可为 null（Probe 未取得可信版本号），所以以程序集 SHA-256 为准。',
  };
  const events = readJsonl(join(archiveDir, 'events.jsonl'));
  const operands = readJsonl(join(archiveDir, 'native-operands.jsonl'));

  const damageEvents = events.filter((e) => e.kind === 'damage');
  const nonDotEvents = damageEvents
    .filter((e) => e.is_dot === false)
    .sort((a, b) => a.seq - b.seq);
  const dotEvents = damageEvents.filter((e) => e.is_dot !== false);

  const wlEnters = operands.filter((o) => o.kind === 'wl_enter');
  const bovReturns = operands.filter((o) => o.kind === 'bov_return');

  const wlBySeq = new Map();
  for (const w of wlEnters) {
    if (!wlBySeq.has(w.wl_seq)) wlBySeq.set(w.wl_seq, []);
    wlBySeq.get(w.wl_seq).push(w);
  }
  const wlGroups = [...wlBySeq.entries()]
    .map(([wlSeq, enters]) => ({
      wl_seq: wlSeq,
      wl: enters[0],
      enterCount: enters.length,
    }))
    .sort((a, b) => a.wl_seq - b.wl_seq);

  const firstBovByWlSeq = new Map();
  for (const b of bovReturns) {
    const cur = firstBovByWlSeq.get(b.wl_seq);
    if (!cur || b.seq < cur.seq) firstBovByWlSeq.set(b.wl_seq, b);
  }

  const sources = manifest.dictionaries?.sources ?? {};
  const generatedAbilities = generated.abilitiesDoc.abilities;
  const abilityByName = new Map(generatedAbilities.map((a) => [a._name, a]));

  // 1) wl 组 ↔ 非 DOT damage 事件配对：一次 wl 调用可循环命中多个目标（每个目标一轮
  //    vn_return），每轮对应一条非 DOT 伤害事件；组级事件取首轮事件（旧档 1 轮/组）。
  const vnRoundsByWlSeq = new Map();
  for (const o of operands) {
    if (o.kind !== 'vn_return') continue;
    if (!vnRoundsByWlSeq.has(o.wl_seq)) vnRoundsByWlSeq.set(o.wl_seq, []);
    vnRoundsByWlSeq.get(o.wl_seq).push(o);
  }
  for (const arr of vnRoundsByWlSeq.values()) arr.sort((a, b) => a.seq - b.seq);
  let eventCursor = 0;
  const hitPairs = [];
  const pairs = wlGroups.map((g) => {
    const rounds = vnRoundsByWlSeq.get(g.wl_seq) ?? [];
    const groupRounds = rounds.length ? rounds : [null];
    const hits = groupRounds.map((vn, idx) => {
      const ev = nonDotEvents[eventCursor++] ?? null;
      const hit = {
        round: idx + 1,
        vn,
        event: ev,
        raw_type_match: ev ? g.wl.damage_type === ev.raw_damage_type : null,
      };
      hitPairs.push(hit);
      return hit;
    });
    const ev = hits[0]?.event ?? null;
    const bov = firstBovByWlSeq.get(g.wl_seq) ?? null;
    const sourceId = ev?.source_id ?? null;
    const sourceInfo = sourceId && sources[sourceId] ? sources[sourceId] : null;
    let mappedAbility = null;
    if (sourceInfo && sourceInfo.kind === 'ability' && sourceInfo.runtime_type === 'AbilityData') {
      mappedAbility = abilityByName.get(sourceInfo.name) ?? null;
    }
    return {
      wl_seq: g.wl_seq,
      wl: g.wl,
      enter_count: g.enterCount,
      hit_count: hits.length,
      hits,
      event: ev,
      bov,
      ability_ptr: g.wl.ability_ptr ?? '0',
      source_id: sourceId,
      source_info: sourceInfo,
      mapped_ability: mappedAbility,
      raw_type_match: hits.some((h) => h.raw_type_match === false)
        ? false
        : hits.every((h) => h.raw_type_match === true)
          ? true
          : null,
    };
  });

  const paired = pairs.filter((p) => p.event);
  const pairedHits = hitPairs.filter((h) => h.event);
  const counts = {
    wl_groups: wlGroups.length,
    wl_enter_records: wlEnters.length,
    wl_groups_with_multiple_enters: wlGroups.filter((g) => g.enterCount > 1).length,
    wl_hits: hitPairs.length,
    damage_events_total: damageEvents.length,
    non_dot_damage_events: nonDotEvents.length,
    dot_damage_events: dotEvents.length,
    paired_groups: paired.length,
    paired_hits: pairedHits.length,
    unpaired_wl_groups: wlGroups.length - paired.length,
    unpaired_non_dot_events: Math.max(0, nonDotEvents.length - pairedHits.length),
    pair_raw_damage_type_match: hitPairs.filter((h) => h.raw_type_match === true).length,
    pair_raw_damage_type_mismatch: hitPairs.filter((h) => h.raw_type_match === false).length,
    groups_with_first_bov_return: pairs.filter((p) => p.bov).length,
    first_bov_return_scaling_present: pairs.filter(
      (p) => p.bov && typeof p.bov.scaling === 'number',
    ).length,
  };

  // 2) 非 DOT 事件来源统计 + trace ability_ptr → source → AbilityData 映射。
  const eventSourceCounts = {};
  for (const e of nonDotEvents) {
    const sid = e.source_id ?? '(none)';
    if (!(sid in eventSourceCounts)) eventSourceCounts[sid] = 0;
    eventSourceCounts[sid]++;
  }
  const nonDotEventSources = {};
  for (const sid of Object.keys(eventSourceCounts).sort()) {
    const info = sources[sid] ?? null;
    nonDotEventSources[sid] = {
      count: eventSourceCounts[sid],
      kind: info?.kind ?? null,
      name: info?.name ?? null,
      runtime_type: info?.runtime_type ?? null,
    };
  }

  const ptrAgg = new Map();
  for (const p of pairs) {
    if (!ptrAgg.has(p.ability_ptr)) {
      ptrAgg.set(p.ability_ptr, {
        ability_ptr: p.ability_ptr,
        wl_groups: 0,
        wl_damage_types: {},
        event_source_ids: {},
        effect_ptrs: new Set(),
        source_entries: new Map(),
      });
    }
    const agg = ptrAgg.get(p.ability_ptr);
    agg.wl_groups++;
    const dt = String(p.wl.damage_type);
    agg.wl_damage_types[dt] = (agg.wl_damage_types[dt] || 0) + 1;
    if (p.source_id) {
      agg.event_source_ids[p.source_id] = (agg.event_source_ids[p.source_id] || 0) + 1;
      if (!agg.source_entries.has(p.source_id)) agg.source_entries.set(p.source_id, p.source_info);
    }
    if (p.wl.effect_ptr) agg.effect_ptrs.add(p.wl.effect_ptr);
  }

  const pointers = [...ptrAgg.values()]
    .sort((a, b) => cmp(a.ability_ptr, b.ability_ptr))
    .map((agg) => {
      const resolvedAbilities = [];
      const unresolvedSources = [];
      for (const [sid, info] of [...agg.source_entries.entries()].sort((a, b) => cmp(a[0], b[0]))) {
        if (info && info.kind === 'ability' && info.runtime_type === 'AbilityData') {
          const ab = abilityByName.get(info.name) ?? null;
          if (ab) {
            resolvedAbilities.push({
              source_id: sid,
              source_name: info.name,
              ability_pathid: ab._pathid,
              ability_name: ab._name,
              display_name: ab.AbilityName ?? null,
            });
          } else {
            unresolvedSources.push({
              source_id: sid,
              source_name: info.name,
              reason: 'AbilityData._name 中无匹配记录',
            });
          }
        } else {
          unresolvedSources.push({
            source_id: sid,
            source_name: info?.name ?? null,
            kind: info?.kind ?? null,
            runtime_type: info?.runtime_type ?? null,
            reason: 'source 不是 kind=ability/runtime_type=AbilityData 的条目',
          });
        }
      }
      return {
        ability_ptr: agg.ability_ptr,
        wl_groups: agg.wl_groups,
        wl_damage_types: sortNumericObject(agg.wl_damage_types),
        event_source_ids: sortNumericObject(agg.event_source_ids),
        distinct_effect_ptrs: agg.effect_ptrs.size,
        resolved_abilities: resolvedAbilities,
        unresolved_sources: unresolvedSources,
      };
    });

  // 3) 等级模型与 side-table 扫描。
  const levelModel = deriveLevelModel(manifest, soDumpDir, generatedAbilities);
  const scan = collectSoDamageEffectCandidates(soDumpDir, manifest);

  // 4) 按 (签名, ability_ptr, 映射能力) 聚合 wl 组，逐一对照候选 DamageEffect。
  const patterns = new Map();
  for (const p of pairs) {
    if (!p.event) continue;
    const parsed = parseHexSignature(p.wl.attack_scaling_hex);
    const sigKey = parsed.valid
      ? signatureKeyFromTriples(parsed.base, parsed.perLevel)
      : `invalid:${p.wl.attack_scaling_hex ?? ''}`;
    const mappedPath = p.mapped_ability ? p.mapped_ability._pathid : 'unmapped';
    const key = `${p.ability_ptr}|${mappedPath}|${sigKey}`;
    if (!patterns.has(key)) {
      patterns.set(key, {
        key,
        sigKey,
        parsed,
        ability_ptr: p.ability_ptr,
        mappedAbility: p.mapped_ability,
        groups: [],
        wl_damage_types: {},
        event_source_ids: {},
        recorded_scalings: new Set(),
        mst_values: new Set(),
        effect_ptrs: new Set(),
      });
    }
    const pat = patterns.get(key);
    pat.groups.push(p);
    const dt = String(p.wl.damage_type);
    pat.wl_damage_types[dt] = (pat.wl_damage_types[dt] || 0) + 1;
    if (p.source_id) pat.event_source_ids[p.source_id] = (pat.event_source_ids[p.source_id] || 0) + 1;
    if (p.bov && typeof p.bov.scaling === 'number') pat.recorded_scalings.add(p.bov.scaling);
    pat.mst_values.add(typeof p.wl.mst === 'number' ? p.wl.mst : 0);
    if (p.wl.effect_ptr) pat.effect_ptrs.add(p.wl.effect_ptr);
  }

  function candidateRef(c) {
    return `${c.table}/${c.record_pathid}/${c.record_name}/${c.damage_effect_hash}`;
  }

  const manifestLevel = manifest.build?.level;
  const reportPatterns = [];

  const sortedPatterns = [...patterns.values()].sort(
    (a, b) =>
      cmp(a.ability_ptr, b.ability_ptr) ||
      cmp(a.mappedAbility?._pathid ?? 0, b.mappedAbility?._pathid ?? 0) ||
      cmp(a.parsed.hex ?? '', b.parsed.hex ?? ''),
  );

  for (const pat of sortedPatterns) {
    const rawCandidates = scan.bySig.get(pat.sigKey) ?? [];
    const evaluated = rawCandidates.map((c) => {
      const manifestCheck =
        typeof manifestLevel === 'number' ? evaluateCandidateAtLevel(c, pat, manifestLevel) : null;

      let effectiveLevel = null;
      let effectiveBasis = null;
      const abilityForLevel =
        c.table === 'AbilityData'
          ? c.ability_pathid
          : c.table === 'EquipmentEffects'
            ? c.equipment_target_ability_pathid
            : null;
      if (typeof abilityForLevel === 'number') {
        const lm = levelModel.effectiveByPathId.get(abilityForLevel);
        if (lm && typeof lm.effective_level === 'number') {
          effectiveLevel = evaluateCandidateAtLevel(c, pat, lm.effective_level);
          effectiveBasis = `${c.table === 'EquipmentEffects' ? 'target ability' : 'ability'} _pathid ${abilityForLevel}（${lm.ability_name}）effective level ${lm.effective_level}`;
        }
      }

      let talentPoints = null;
      if (c.table === 'TalentEffects') {
        for (const owner of c.talent_owners || []) {
          if (typeof owner.live_points === 'number') {
            const check = evaluateCandidateAtLevel(c, pat, owner.live_points);
            talentPoints = {
              ...check,
              points: owner.live_points,
              talent_pathid: owner.talent_pathid,
              talent_name: owner.talent_name,
            };
            break;
          }
        }
      }

      return {
        candidate: c,
        manifestCheck,
        effectiveLevel,
        effectiveBasis,
        talentPoints,
      };
    });

    const c = evaluated;

    // 归属判定：套装覆盖效果 > 能力自身 > 天赋效果 > 其他外部表 > 未匹配。
    const mappedPath = pat.mappedAbility ? pat.mappedAbility._pathid : null;
    const override =
      mappedPath !== null
        ? levelModel.overrides.find((o) => o.target_ability_pathid === mappedPath) ?? null
        : null;
    const overrideCandidates = override
      ? c.filter(
          (x) =>
            x.candidate.table === 'EquipmentEffects' &&
            x.candidate.record_pathid === override.equipment_effect_pathid,
        )
      : [];
    const directCandidates = c.filter(
      (x) => x.candidate.table === 'AbilityData' && x.candidate.ability_pathid === mappedPath,
    );
    const talentCandidates = c.filter((x) => x.candidate.table === 'TalentEffects');

    function effectiveMatch(list) {
      return list.find((x) => x.effectiveLevel && x.effectiveLevel.matches_recorded === true) ?? null;
    }
    function talentMatch(list) {
      return list.find((x) => x.talentPoints && x.talentPoints.matches_recorded === true) ?? null;
    }

    let owner;
    let ownerKind;
    let shadowedDirect = [];

    if (override && overrideCandidates.length > 0) {
      const hit = effectiveMatch(overrideCandidates);
      if (hit) {
        ownerKind = 'override';
        owner = {
          kind: 'override',
          value_matches_recorded: true,
          candidate: candidateRef(hit.candidate),
          basis: `激活套装 ${override.set_name}（${override.owned_count} 件，${override.required_count}pc）→ ${override.equipment_effect_name}（EquipmentEffects/${override.equipment_effect_pathid}，${override.equipment_effect_class ?? 'EquipmentEffect_AbilityEffectOverride'}）覆盖目标能力 _pathid ${override.target_ability_pathid}；bah(effective level ${hit.effectiveLevel.level}) 与记录 bov.scaling 相符`,
        };
        shadowedDirect = directCandidates
          .filter((x) => x.effectiveLevel && x.effectiveLevel.matches_recorded === true)
          .map((x) => ({
            candidate: candidateRef(x.candidate),
            note: '同签名、同有效等级下数值也相符，但目标能力被激活的套装覆盖效果替换；实际执行的 Effect 是否为此项需结合 OverrideEffects 树与 effect_ptr 判定',
          }));
      } else {
        ownerKind = 'override_value_mismatch';
        owner = {
          kind: ownerKind,
          value_matches_recorded: false,
          candidate: overrideCandidates[0] ? candidateRef(overrideCandidates[0].candidate) : null,
          basis: '套装覆盖效果候选的签名命中，但有效等级代入的预测与记录不符',
        };
      }
    } else if (directCandidates.length > 0) {
      const hit = effectiveMatch(directCandidates);
      if (hit) {
        ownerKind = 'ability';
        owner = {
          kind: 'ability',
          value_matches_recorded: true,
          candidate: candidateRef(hit.candidate),
          basis: `目标能力未被套装覆盖；AbilityData/${hit.candidate.ability_pathid} 自身 DamageEffect 在 effective level ${hit.effectiveLevel.level} 下与记录相符`,
        };
      } else {
        ownerKind = 'ability_value_mismatch';
        owner = {
          kind: ownerKind,
          value_matches_recorded: false,
          candidate: directCandidates[0] ? candidateRef(directCandidates[0].candidate) : null,
          basis: '目标能力自身 DamageEffect 签名命中，但 manifest 等级 / 有效等级代入均与记录不符',
        };
      }
    } else if (talentCandidates.length > 0) {
      const hit = talentMatch(talentCandidates);
      if (hit) {
        ownerKind = 'talent';
        const tp = hit.talentPoints;
        owner = {
          kind: 'talent',
          value_matches_recorded: true,
          candidate: candidateRef(hit.candidate),
          basis: `TalentEffects 候选签名命中；TalentData ${tp.talent_name}（_pathid ${tp.talent_pathid}）live points=${tp.points}，用 bah(points) 得 ${tp.predicted_scalings.join(',')} 与记录相符（注意：这是 points 基准的数值一致，天赋 LeveledFloat 的等级口径未在本切片确认）`,
        };
      } else {
        ownerKind = 'talent_value_mismatch';
        owner = {
          kind: ownerKind,
          value_matches_recorded: false,
          candidate: talentCandidates[0] ? candidateRef(talentCandidates[0].candidate) : null,
          basis: 'TalentEffects 候选签名命中，但按 live points 与 manifest 等级代入均与记录不符',
        };
      }
    } else if (c.length > 0) {
      ownerKind = 'external';
      owner = {
        kind: ownerKind,
        value_matches_recorded: null,
        candidate: candidateRef(c[0].candidate),
        basis: '仅命中外部表候选，不在目标能力自身/激活覆盖/天赋归属内',
      };
    } else {
      ownerKind = 'unmatched';
      owner = {
        kind: ownerKind,
        value_matches_recorded: false,
        candidate: null,
        basis: '四张 so_dump 表的 DamageEffect 签名均未命中',
      };
    }

    const candidatesReport = c.map((x) => {
      const cand = x.candidate;
      return {
        table: cand.table,
        record_pathid: cand.record_pathid,
        record_name: cand.record_name,
        record_class: cand.record_class,
        ability_pathid: cand.ability_pathid,
        ability_name: cand.ability_name,
        equipment_target_ability_pathid: cand.equipment_target_ability_pathid,
        damage_effect_hash: cand.damage_effect_hash,
        source_values: cand.source_values,
        source_fields: cand.source_fields,
        manifest_level_prediction: x.manifestCheck,
        effective_level_prediction:
          x.effectiveLevel === null
            ? null
            : {
                ...x.effectiveLevel,
                basis: x.effectiveBasis,
              },
        talent_points_prediction: x.talentPoints,
      };
    });

    reportPatterns.push({
      ability_ptr: pat.ability_ptr,
      mapped_ability: pat.mappedAbility
        ? {
            ability_pathid: pat.mappedAbility._pathid,
            ability_name: pat.mappedAbility._name,
            display_name: pat.mappedAbility.AbilityName ?? null,
          }
        : null,
      signature_hex: pat.parsed.hex,
      signature_valid: pat.parsed.valid,
      signature_padding_zero: pat.parsed.padding_zero,
      signature_base: pat.parsed.base,
      signature_per_level: pat.parsed.perLevel,
      wl_groups: pat.groups.length,
      wl_damage_types: sortNumericObject(pat.wl_damage_types),
      event_source_ids: sortNumericObject(pat.event_source_ids),
      recorded_first_bov_scalings: [...pat.recorded_scalings].sort((a, b) => a - b),
      mst_values: [...pat.mst_values].sort((a, b) => a - b),
      distinct_effect_ptrs: pat.effect_ptrs.size,
      candidates: candidatesReport,
      owner,
      shadowed_direct_ability_candidates: shadowedDirect,
    });
  }

  // 5) 汇总。
  const groupsByOwner = {};
  let ownerMatchGroups = 0;
  let ownerMismatchGroups = 0;
  let abilityDataMatchAtManifestLevel = 0;
  let abilityDataMatchAtEffectiveLevel = 0;
  for (const pat of reportPatterns) {
    groupsByOwner[pat.owner.kind] = (groupsByOwner[pat.owner.kind] || 0) + pat.wl_groups;
    if (pat.owner.value_matches_recorded === true) ownerMatchGroups += pat.wl_groups;
    else if (pat.owner.value_matches_recorded === false) ownerMismatchGroups += pat.wl_groups;
    if (
      pat.candidates.some(
        (cand) => cand.table === 'AbilityData' && cand.manifest_level_prediction?.matches_recorded,
      )
    ) {
      abilityDataMatchAtManifestLevel += pat.wl_groups;
    }
    if (
      pat.candidates.some(
        (cand) => cand.table === 'AbilityData' && cand.effective_level_prediction?.matches_recorded,
      )
    ) {
      abilityDataMatchAtEffectiveLevel += pat.wl_groups;
    }
  }

  const sortedGroupsByOwner = {};
  for (const k of Object.keys(groupsByOwner).sort()) sortedGroupsByOwner[k] = groupsByOwner[k];

  const report = {
    archive: {
      name: basename(archiveDir),
      path: archiveDir,
      hero: manifest.build?.hero ?? null,
      character_level: manifestLevel ?? null,
    },
    build_gate: buildGate,
    counts,
    non_dot_event_sources: nonDotEventSources,
    ability_ptr_mapping: {
      rule:
        'wl_enter.ability_ptr → 同 wl_seq 的 damage 事件 source_id → manifest.dictionaries.sources[source_id]（kind=ability 且 runtime_type=AbilityData）→ .name → AbilityData._name → ._pathid',
      gap:
        '归档与 SO 表都没有 runtime pointer → SO _pathid 的直接字段；_pathid 是资产路径 ID，不是指针。此映射由 source 名称、wl 组数/伤害类型与对象字段一致性支持，属推断，不是指针身份证明。effect 实际归属还须按 DamageEffect 的三元组签名、有效等级和套装覆盖/天赋树判定（见 effect_checks）。',
      pointers,
    },
    level_model: levelModel.report,
    effect_checks: {
      formula:
        'LeveledFloat.bah(level)=f32(f32(perLevel * f32(max(0, level-1))) + base)；base_value=f32(f32(mst) + bah(level))；mst 取各 wl_enter.mst',
      so_damage_effects_scanned: scan.total,
      so_damage_effects_by_table: scan.byTable,
      so_scan_invalid: scan.invalid,
      patterns: reportPatterns,
      summary: {
        groups_total: wlGroups.length,
        groups_by_owner: sortedGroupsByOwner,
        owner_value_match_groups: ownerMatchGroups,
        owner_value_mismatch_groups: ownerMismatchGroups,
        abilitydata_candidate_matches_at_manifest_level: abilityDataMatchAtManifestLevel,
        abilitydata_candidate_matches_at_effective_level: abilityDataMatchAtEffectiveLevel,
        notes: buildCalibrationNotes(reportPatterns, manifestLevel, abilityDataMatchAtManifestLevel),
      },
    },
  };

  return report;
}

// 自校验结论由实际匹配结果生成（不写死某一份归档的数值），便于换归档/换等级后复用。
function buildCalibrationNotes(reportPatterns, manifestLevel, abilityDataMatchAtManifestLevel) {
  const notes = [];
  const hasAbilityCandidate = reportPatterns.some((p) =>
    p.candidates.some((c) => c.table === 'AbilityData'),
  );
  if (
    typeof manifestLevel === 'number' &&
    reportPatterns.length > 0 &&
    hasAbilityCandidate &&
    abilityDataMatchAtManifestLevel === 0
  ) {
    notes.push(
      `manifest 角色等级（${manifestLevel}）直接代入 LeveledFloat.bah 与 AbilityData 候选记录不符；AbilityData 的等级基准应按能力有效等级（基础习得等级 + 符文授予）建模。`,
    );
  }
  const buckets = new Map();
  for (const pat of reportPatterns) {
    const owner = pat.owner;
    if (!owner || !owner.candidate) continue;
    const key = `${owner.kind}|${owner.candidate}`;
    let b = buckets.get(key);
    if (!b) {
      b = {
        kind: owner.kind,
        candidate: owner.candidate,
        groups: 0,
        scalings: new Set(),
        mapped: new Set(),
        shadowed: new Map(),
        basis: owner.basis,
      };
      buckets.set(key, b);
    }
    b.groups += pat.wl_groups;
    for (const v of pat.recorded_first_bov_scalings || []) b.scalings.add(v);
    if (pat.mapped_ability) {
      b.mapped.add(`${pat.mapped_ability.ability_name}@${pat.mapped_ability.ability_pathid}`);
    }
    for (const s of pat.shadowed_direct_ability_candidates || []) {
      b.shadowed.set(s.candidate, s.note);
    }
  }
  for (const b of [...buckets.values()].sort((x, y) => cmp(x.candidate, y.candidate))) {
    const scalings = [...b.scalings].sort((x, y) => x - y).join(', ') || '—';
    const mapped = b.mapped.size ? `；映射能力 ${[...b.mapped].sort().join('、')}` : '';
    const shadow = b.shadowed.size
      ? `；同签名阴影候选 ${[...b.shadowed.keys()].join('、')}（数值在有效等级下也相符，但被激活覆盖替换；实际执行的 Effect 需结合 OverrideEffects 树与 effect_ptr 判定）`
      : '';
    notes.push(`${b.kind} ${b.groups} 组，recorded ${scalings}${mapped} → ${b.candidate}：${b.basis}${shadow}`);
  }
  const unmatched = reportPatterns
    .filter((p) => p.owner?.kind === 'unmatched')
    .reduce((sum, p) => sum + p.wl_groups, 0);
  if (unmatched > 0) notes.push(`unmatched ${unmatched} 组：四张 SO 表签名均未命中，需要新证据（或补表）`);
  return notes;
}

function printSelfCheckHuman(report) {
  const lines = [];
  lines.push('== 自校验 ==');
  lines.push(
    `归档: ${report.archive.name} (hero=${report.archive.hero}, character_level=${report.archive.character_level})`,
  );
  const bg = report.build_gate;
  lines.push(
    `归档程序集 SHA-256: ${bg.archive_assembly_sha256 ?? '(缺失)'}; 当前 GameAssembly.dll SHA-256: ${bg.current_game_assembly_sha256 ?? '(不可读)'}; 构建匹配=${bg.matches_current_game === null ? '未知' : bg.matches_current_game ? '是' : '否'} [${bg.status}]`,
  );
  if (bg.status === 'stale_archive') {
    lines.push(
      '  [warn] 归档来自旧构建：本次自校验只是旧档对拍，不能当作当前 SO 的验收；请先取得当前构建的 readout 归档。',
    );
  } else if (bg.status === 'unknown') {
    lines.push(
      `  [warn] 无法比对构建指纹（${bg.current_game_assembly_exists ? '归档缺少 assembly_sha256' : '当前 GameAssembly.dll 不存在: ' + bg.current_game_assembly_path}）。`,
    );
  }
  lines.push(
    `wl 组=${report.counts.wl_groups}（命中轮=${report.counts.wl_hits}）, 非 DOT damage 事件=${report.counts.non_dot_damage_events}, DOT=${report.counts.dot_damage_events}, 配对组=${report.counts.paired_groups}, 配对轮=${report.counts.paired_hits}`,
  );
  lines.push(
    `配对 raw_damage_type: 一致=${report.counts.pair_raw_damage_type_match}, 不一致=${report.counts.pair_raw_damage_type_mismatch}; 有首条 bov_return=${report.counts.groups_with_first_bov_return}`,
  );
  lines.push('');
  lines.push('--- ability_ptr 映射（名称 + source，非指针身份） ---');
  for (const p of report.ability_ptr_mapping.pointers) {
    const resolved = p.resolved_abilities
      .map((x) => `${x.source_id}:${x.source_name}→${x.ability_name}@${x.ability_pathid}(${x.display_name})`)
      .join('; ');
    lines.push(
      `  ${p.ability_ptr}: wl=${p.wl_groups}, source=${JSON.stringify(p.event_source_ids)}, dmg_types=${JSON.stringify(p.wl_damage_types)} → ${resolved || '(未解析)'}`,
    );
    if (p.unresolved_sources.length) lines.push(`    未解析: ${JSON.stringify(p.unresolved_sources)}`);
  }
  lines.push('');
  lines.push('--- 等级模型 ---');
  lines.push(`  manifest 角色等级=${report.level_model.manifest_character_level}（非能力等级）`);
  lines.push(
    `  激活套装奖励=${report.level_model.active_set_bonuses.length}, 未建模的套装 AbilityLevels=${report.level_model.unmodeled_set_bonus_ability_level_bonuses}`,
  );
  for (const o of report.level_model.ability_effect_overrides) {
    lines.push(
      `  覆盖效果: ${o.set_name} ${o.required_count}pc → ${o.equipment_effect_name}@${o.equipment_effect_pathid} 覆盖能力 ${o.target_ability_pathid} (CastsRequired=${o.casts_required})`,
    );
  }
  for (const lv of report.level_model.ability_effective_levels) {
    if (!['SorcererStrongAttack3', 'SorcererBasicAttack4'].includes(lv.ability_name)) continue;
    lines.push(
      `  ${lv.ability_name} (${lv.ability_pathid}): base=${lv.base_level_from_learned_abilities} + rune_grants=${lv.rune_grants.reduce((s, g) => s + g.grant, 0)} = ${lv.effective_level}`,
    );
  }
  lines.push('');
  lines.push('--- 记录 wl 组 vs SO DamageEffect ---');
  for (const pat of report.effect_checks.patterns) {
    const mapped = pat.mapped_ability
      ? `${pat.mapped_ability.ability_name}@${pat.mapped_ability.ability_pathid}`
      : 'unmapped';
    lines.push(
      `  ptr=${pat.ability_ptr} (${mapped}) wl_groups=${pat.wl_groups} dt=${JSON.stringify(pat.wl_damage_types)} recorded=${JSON.stringify(pat.recorded_first_bov_scalings)} mst=${JSON.stringify(pat.mst_values)}`,
    );
    for (const cand of pat.candidates) {
      const m = cand.manifest_level_prediction;
      const e = cand.effective_level_prediction;
      const t = cand.talent_points_prediction;
      const seg = [];
      if (m) seg.push(`L${m.level}:${m.predicted_scalings.join('/')} ${m.matches_recorded ? '✓' : '✗'}`);
      if (e) seg.push(`有效L${e.level}:${e.predicted_scalings.join('/')} ${e.matches_recorded ? '✓' : '✗'}`);
      if (t) seg.push(`points=${t.points}:${t.predicted_scalings.join('/')} ${t.matches_recorded ? '✓' : '✗'}`);
      lines.push(
        `    [${cand.table}] ${cand.record_name}@${cand.record_pathid} hash=${cand.damage_effect_hash} :: ${seg.join(' | ') || '无等级预测'}`,
      );
    }
    lines.push(`    → owner=${pat.owner.kind} (${pat.owner.candidate ?? '-'})`);
    if (pat.shadowed_direct_ability_candidates.length) {
      lines.push(`      shadowed: ${pat.shadowed_direct_ability_candidates.map((x) => x.candidate).join(', ')}`);
    }
  }
  lines.push('');
  lines.push('--- 汇总 ---');
  lines.push(`  归属组数: ${JSON.stringify(report.effect_checks.summary.groups_by_owner)}`);
  lines.push(
    `  owner 数值一致=${report.effect_checks.summary.owner_value_match_groups}, 不一致=${report.effect_checks.summary.owner_value_mismatch_groups}`,
  );
  lines.push(
    `  AbilityData 候选在 manifest 等级下命中组数=${report.effect_checks.summary.abilitydata_candidate_matches_at_manifest_level}; 在有效等级下命中组数（忽略覆盖）=${report.effect_checks.summary.abilitydata_candidate_matches_at_effective_level}`,
  );
  for (const n of report.effect_checks.summary.notes) lines.push(`  - ${n}`);
  return lines.join('\n') + '\n';
}

// ─────────────────────────────────────────────────────────────────────────────
// 主流程
// ─────────────────────────────────────────────────────────────────────────────

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(usage() + '\n');
    return 0;
  }

  const soDumpDir = resolve(opts.soDump);
  const outDir = resolve(opts.outDir);
  const generated = generateAll(soDumpDir);

  if (opts.check) {
    let ok = true;
    for (const [key, fileName] of Object.entries(OUTPUT_FILES)) {
      const filePath = join(outDir, fileName);
      if (!existsSync(filePath)) {
        ok = false;
        process.stdout.write(`[check] MISSING ${filePath}\n`);
        continue;
      }
      const onDisk = readFileSync(filePath, 'utf8');
      const same = onDisk === generated.serialized[key];
      ok = ok && same;
      process.stdout.write(`[check] ${same ? 'OK' : 'MISMATCH'} ${fileName}\n`);
    }
    if (opts.selfCheck) {
      const report = runSelfCheck(opts, soDumpDir, generated);
      if (opts.json) process.stdout.write(JSON.stringify(report, null, 2) + '\n');
      else process.stdout.write(printSelfCheckHuman(report));
    }
    if (!ok) {
      process.stderr.write('生成物与当前源/生成器不一致；请运行 node tools/gen-data.mjs 重新生成。\n');
      return 1;
    }
    return 0;
  }

  mkdirSync(outDir, { recursive: true });
  for (const [key, fileName] of Object.entries(OUTPUT_FILES)) {
    writeFileSync(join(outDir, fileName), generated.serialized[key], 'utf8');
  }

  let report = null;
  if (opts.selfCheck) report = runSelfCheck(opts, soDumpDir, generated);

  if (opts.json) {
    if (report) process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    return 0;
  }

  process.stdout.write(`生成完成: AbilityData.json sha256=${generated.source.sha256}\n`);
  process.stdout.write(
    `  ${join(outDir, OUTPUT_FILES.abilities)}: abilities=${generated.counts.abilities}, effects=${generated.counts.effect_nodes}, damage_effects=${generated.counts.damage_effects}\n`,
  );
  process.stdout.write(
    `  ${join(outDir, OUTPUT_FILES.unresolved)}: total=${generated.unresolvedDoc.counts.total} (managed_refs=${generated.unresolvedDoc.counts.unresolved_managed_refs}, unknown_types=${generated.unresolvedDoc.counts.unknown_effect_types}, malformed=${generated.unresolvedDoc.counts.malformed_fields}, asset_refs=${generated.unresolvedDoc.counts.unresolved_asset_refs})\n`,
  );
  for (const t of generated.tables) {
    process.stdout.write(
      `  ${join(outDir, t.spec.file)}: records=${t.counts.records}, managed_items=${t.counts.managed_items}, effect_nodes=${t.counts.effect_nodes}, damage_effects=${t.counts.damage_effects}\n`,
    );
  }
  const ut = generated.unresolvedTablesDoc.counts;
  process.stdout.write(
    `  ${join(outDir, OUTPUT_FILES.unresolvedTables)}: tables=${ut.tables}, total=${ut.total} (managed_refs=${ut.unresolved_managed_refs}, unknown_types=${ut.unknown_effect_types}, malformed=${ut.malformed_fields}, asset_refs=${ut.unresolved_asset_refs})\n`,
  );
  if (report) {
    process.stdout.write('\n' + printSelfCheckHuman(report));
  }
  return 0;
}

try {
  const code = main();
  process.exitCode = code;
} catch (err) {
  process.stderr.write(`gen-data 失败: ${err && err.message ? err.message : err}\n`);
  process.exitCode = 2;
}
