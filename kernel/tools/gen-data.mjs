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
const DEFAULT_SO_DUMP = process.env.DESKRAWL_GROUND ? join(process.env.DESKRAWL_GROUND, 'data', 'so_dump') : resolve(REPO_ROOT, '..', 'ground', 'data', 'so_dump');
const DEFAULT_SCHEMA_DIR = process.env.DESKRAWL_GROUND ? join(process.env.DESKRAWL_GROUND, 'data', 'schema') : resolve(REPO_ROOT, '..', 'ground', 'data', 'schema');
const DEFAULT_DOCS_DIR = process.env.DESKRAWL_GROUND ? join(process.env.DESKRAWL_GROUND, 'docs') : resolve(REPO_ROOT, '..', 'ground', 'docs');
const DEFAULT_OUT_DIR = join(REPO_ROOT, 'data', 'generated');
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
  {
    key: 'enemies',
    file: 'enemies.json',
    table: 'Enemy',
    schema: 'deskrawl-kernel/enemies@1',
    recordsKey: 'enemies',
  },
  {
    key: 'slaves',
    file: 'slaves.json',
    table: 'SlaveData',
    schema: 'deskrawl-kernel/slaves@1',
    recordsKey: 'slaves',
  },
];

const OUTPUT_FILES = {
  abilities: 'abilities.json',
  unresolved: '_unresolved.json',
  ...Object.fromEntries(TABLE_SPECS.map((spec) => [spec.key, spec.file])),
  unresolvedTables: '_unresolved_tables.json',
  enums: 'enums.json',
  references: 'references.json',
  damageEffects: 'damage_effects.json',
  mastery: 'mastery.json',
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
    '  --schema-dir <dir>    Reverse schema 目录（默认 C:/Code/Deskrawl-Reverse/data/schema）',
    '  --docs-dir <dir>      Reverse docs 目录（默认 C:/Code/Deskrawl-Reverse/docs）',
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
    schemaDir: DEFAULT_SCHEMA_DIR,
    docsDir: DEFAULT_DOCS_DIR,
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
    '--schema-dir',
    '--docs-dir',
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
      if (arg === '--schema-dir') opts.schemaDir = value;
      if (arg === '--docs-dir') opts.docsDir = value;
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

function isObscuredInt(v) {
  return isPlainObject(v) && v.__type__ === 'ObscuredInt';
}

function isObscuredLong(v) {
  return isPlainObject(v) && v.__type__ === 'ObscuredLong';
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

// ObscuredInt：16B，hiddenValue/key 为 int32；明文 = ((hidden - key) | 0) ^ key。
// 公式来自 DeskrawlProbe Core/ObscuredValue.cs；测试向量见 .audit/data-scout/obscured-vectors.mjs。
function decodeObscuredInt(obj, ctxPath, state) {
  const h = obj.hiddenValue;
  const k = obj.cryptoKey;
  if (Number.isInteger(h) && Number.isInteger(k)) {
    return (((h | 0) - (k | 0)) | 0) ^ (k | 0);
  }
  if (typeof obj.value === 'number' && Number.isFinite(obj.value)) {
    state.issues.malformed.push({
      ...issueRecordFields(state),
      context: ctxPath,
      field: 'ObscuredInt',
      detail: 'hiddenValue/cryptoKey 缺失，回退 value',
    });
    return obj.value;
  }
  state.issues.malformed.push({
    ...issueRecordFields(state),
    context: ctxPath,
    field: 'ObscuredInt',
    detail: 'hiddenValue/cryptoKey 缺失且无 value',
  });
  return null;
}

// ObscuredLong：32B，hiddenValue/key 为 int64；明文 = unchecked((hidden - key) ^ key)。
// JSON.parse 会四舍五入超过 2^53 的整数，因此读表时先把这两个字段保留为十进制字符串。
function decodeObscuredLong(obj, ctxPath, state) {
  const hs = typeof obj.hiddenValue === 'string' ? obj.hiddenValue : null;
  const ks = typeof obj.cryptoKey === 'string' ? obj.cryptoKey : null;
  if (hs !== null && ks !== null && /^-?\d+$/.test(hs) && /^-?\d+$/.test(ks)) {
    const plain = BigInt.asIntN(64, (BigInt(hs) - BigInt(ks)) ^ BigInt(ks));
    const n = Number(plain);
    if (Number.isSafeInteger(n)) return n;
    state.issues.malformed.push({
      ...issueRecordFields(state),
      context: ctxPath,
      field: 'ObscuredLong',
      detail: `解码值超出 Number 安全整数: ${plain.toString()}`,
    });
    return plain.toString();
  }
  if (typeof obj.value === 'number' && Number.isFinite(obj.value)) {
    state.issues.malformed.push({
      ...issueRecordFields(state),
      context: ctxPath,
      field: 'ObscuredLong',
      detail: 'hiddenValue/cryptoKey 未按字符串保留，回退 value（可能有精度损失）',
    });
    return obj.value;
  }
  state.issues.malformed.push({
    ...issueRecordFields(state),
    context: ctxPath,
    field: 'ObscuredLong',
    detail: 'hiddenValue/cryptoKey 缺失且无 value',
  });
  return null;
}

// 读 so_dump JSON 前，把 ObscuredLong 的 int64 字段保留为十进制字符串（只改这两个值，不动其他字节）。
function parseSoJson(text) {
  if (!text.includes('"ObscuredLong"')) return JSON.parse(text);
  const patched = text.replace(
    /(\{[^{}]*?"__type__"\s*:\s*"ObscuredLong"[^{}]*?"hiddenValue"\s*:\s*)(-?\d+)([^{}]*?"cryptoKey"\s*:\s*)(-?\d+)/g,
    (_, a, h, b, k) => `${a}"${h}"${b}"${k}"`,
  );
  return JSON.parse(patched);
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

  if (isObscuredInt(value)) {
    return decodeObscuredInt(value, ctxPath, state);
  }

  if (isObscuredLong(value)) {
    return decodeObscuredLong(value, ctxPath, state);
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
    doc,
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
      '范围：本轮生成的 11 张表（StatusEffectData / TalentData / TalentEffects / EquipmentEffects / RuneData / RuneSetData / ItemData / GemData / HeroData / Enemy / SlaveData），不含 AbilityData（其未解析报告单独在 _unresolved.json）。',
      'unresolved_asset_refs：源记录里的资产引用 {fileID, pathID} 原样保留在生成物中，本工具不做跨表解析，因此全部列入；目标表/资源（Icon、Ability、VFX 等）是否存在于 so_dump 不在本报告判定范围。',
      'unresolved_managed_refs：Effect 的 __managed_ref_hash__ 在所属记录的 _managedRefs.__items__ 中未命中或成环；命中时展开，不为 0 表示数据缺口。',
      'unknown_effect_types：__type__ 不在 dump.cs 已核对的 33 种类型（15 种 AbilityEffect 子类 + StatScaledDamageEffect + 17 种 StatusEffectBehavior 子类）内；未知类型仍按通用字段映射展开并保留，不丢弃。',
      'malformed_fields：DamageEffect 必填字段缺失/类型不符、Obscured* 缺少可解码字段，或蛇形字段名冲突；Enemy/SlaveData 的 ObscuredInt/Long/Float 已按 Probe 测试向量解码为数值，其中 Enemy 的 `_level`（源私有字段）保留原键名。',
    ],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 枚举（dump.cs + Reverse docs/02）与 schema 字段索引
// ─────────────────────────────────────────────────────────────────────────────

// 伤害相关枚举的选型：
//   A. docs/02-属性系统与枚举.md §4 的 33 个枚举（属性/技能/装备/世界）；
//   B. dump.cs 中伤害/效果链直接承载字段的 14 个枚举（effect 管线与触发条件）；
//   C. docs/02 §3.1 的 StatType（§4 未重复列出，但 StatModifier / LeveledStatModifier 直接使用）。
// 未选入的 game-range 枚举在 _scope.excluded_schema_enums 列出；纯引擎/UI/音频/任务枚举不纳入。
const ENUM_EXPLICIT = ['StatType'];
const ENUM_PIPELINE = [
  'DashEffect.DashDirection',
  'KnockbackEffect.DisplaceMode',
  'SpawnGroundZoneEffect.SpawnLocation',
  'SpawnParticleAoEEffect.SpawnLocation',
  'ParabolaTimingMode',
  'WanderCenterMode',
  'SpawnTransientCharacterEffect.SpawnLocation',
  'VFXAnchor',
  'ConsumedResource',
  'TalentEffect_AbilityModifier.ModifiedStat',
  'TalentEffect_CritTriggerEffect.TriggerSource',
  'TalentEffect_HitsTakenTriggerEffect.HitTarget',
  'TalentEffect_OnKillTriggerEffect.TriggerSource',
  'TalentEffect_TriggerAbilityCooldownReduction.TriggerSource',
];
const ENUM_ABSENT_REQUESTED = ['DamageSourceType', 'EffectClass'];
const SOURCE_ORDER = ['abilities', ...TABLE_SPECS.map((s) => s.key)];
// 仅有归档自校验证据的能力才置 level_basis_verified=true；其余 AbilityData 条目
// 结构上可接 replay-wl，但该能力的有效等级尚未被归档观测验证。
const WL_REPLAY_VERIFIED_ABILITIES = new Map([
  [
    'SorcererStrongAttack3',
    {
      pathid: 67496,
      evidence:
        '当前归档 20261231T032021032Z_Sorcerer-70 自校验（--self-check）：31/31 wl 组 owner=override 命中；EquipmentEffects/5760 两条 DamageEffect 在有效等级 22 下预测 3.075/0.5 与记录一致',
    },
  ],
]);

function hashSourceFile(filePath, file) {
  const buf = readFileSync(filePath);
  return { file, sha256: sha256Hex(buf), bytes: buf.length };
}

function parseSchemaDump(schemaDir) {
  const file = 'dump.cs';
  const filePath = join(schemaDir, file);
  const buf = readFileSync(filePath);
  const lines = buf.toString('utf8').split(/\r?\n/);

  const classes = new Map();
  const classDuplicates = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!cur) {
      const cm = /^public (?:abstract |sealed |readonly )?(?:class|struct) ([A-Za-z_][\w.]*)(?:<[^>]+>)?\s*(?::\s*([A-Za-z_][\w.]*))?.*\/\/ TypeDefIndex: (\d+)/.exec(line);
      if (cm) cur = { name: cm[1], base: cm[2] || null, type_def_index: Number(cm[3]), line: i + 1, fields: [] };
      continue;
    }
    if (line === '}') {
      if (!classes.has(cur.name)) {
        classes.set(cur.name, {
          name: cur.name,
          base: cur.base,
          type_def_index: cur.type_def_index,
          line: cur.line,
          end_line: i + 1,
          fields: cur.fields,
        });
      } else {
        classDuplicates.push({
          name: cur.name,
          first_line: classes.get(cur.name).line,
          duplicate_line: cur.line,
        });
      }
      cur = null;
      continue;
    }
    const fm = /^\tpublic ([^;]+?) ([A-Za-z_]\w*); \/\/ 0x[0-9A-Fa-f]+$/.exec(line);
    if (fm) {
      const decl = fm[1].trim();
      if (!/\bstatic\b/.test(decl)) {
        const type = decl.replace(/^(?:readonly|volatile|new)\s+/, '').trim();
        cur.fields.push({ name: fm[2], type, line: i + 1 });
      }
    }
  }

  const enums = [];
  let ecur = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!ecur) {
      const em = /^public enum ([\w.]+) \/\/ TypeDefIndex: (\d+)/.exec(line);
      if (em) ecur = { name: em[1], type_def_index: Number(em[2]), line: i + 1, values: [] };
      continue;
    }
    if (line === '}') {
      ecur.end_line = i + 1;
      enums.push(ecur);
      ecur = null;
      continue;
    }
    const vm = /^\tpublic const [\w.]+ ([A-Za-z_]\w*) = (0x[0-9A-Fa-f]+|-?\d+);/.exec(line);
    if (vm) ecur.values.push({ name: vm[1], value: Number(vm[2]), line: i + 1 });
  }

  return {
    file,
    source: { file, sha256: sha256Hex(buf), bytes: buf.length },
    lines: lines.length,
    classes,
    classDuplicates,
    enums,
  };
}

function readEnumDocs(docsDir) {
  const file = '02-属性系统与枚举.md';
  const filePath = join(docsDir, file);
  const buf = readFileSync(filePath);
  const lines = buf.toString('utf8').split(/\r?\n/);
  const rows = new Map();
  // docs/02 §3.1 用 `| ID | 名称 | 类别 | ... |` 列 StatType，与 §4 的 `枚举 | 值` 表不同形。
  let statTypeTableLine = null;
  let statTypeProseCount = null;
  let inStatType = false;
  for (let i = 0; i < lines.length; i++) {
    if (statTypeProseCount === null) {
      const pm = /StatType[^\n]*?(\d+)\s*(?:个值|项)/.exec(lines[i]);
      if (pm) statTypeProseCount = Number(pm[1]);
    }
    if (/^## 3\./.test(lines[i])) { inStatType = true; continue; }
    if (inStatType && /^#{2,3} /.test(lines[i])) {
      if (!/^### 3\.1/.test(lines[i])) inStatType = false;
      continue;
    }
    if (inStatType) {
      if (statTypeTableLine === null && /^\|\s*ID\s*\|\s*名称\s*\|/.test(lines[i])) {
        statTypeTableLine = i + 1;
        rows.set('StatType', { name: 'StatType', line: statTypeTableLine, entries: [], partial: false, flags: false, raw: 'docs §3.1', section: '§3.1' });
        continue;
      }
      const sm = /^\|\s*(-?\d+)\s*\|\s*`([A-Za-z_]\w*)`\s*\|/.exec(lines[i].trim());
      if (sm && statTypeTableLine !== null) {
        rows.get('StatType').entries.push({ name: sm[2], value: Number(sm[1]) });
        continue;
      }
    }
    const m = /^\|\s*`([A-Za-z_][\w.]*)`\s*\|\s*(.*?)\s*\|\s*$/.exec(lines[i].trim());
    if (!m) continue;
    const cell = m[2];
    const entries = [];
    const re = /`([A-Za-z_]\w*)=(-?\d+)`/g;
    let em;
    while ((em = re.exec(cell))) entries.push({ name: em[1], value: Number(em[2]) });
    if (entries.length === 0) continue;
    rows.set(m[1], {
      name: m[1],
      line: i + 1,
      entries,
      partial: /…|\.\.\./.test(cell),
      flags: /\*\*位标志\*\*/.test(cell),
      raw: cell,
    });
  }
  return {
    file,
    source: {
      file,
      sha256: sha256Hex(buf),
      bytes: buf.length,
      enum_rows: rows.size,
      section4_enum_rows: [...rows.values()].filter((r) => !r.section).length,
      stattype_table_line: statTypeTableLine,
      stattype_prose_count: statTypeProseCount,
    },
    rows,
  };
}

function buildEnumsDoc(schema, docsDir) {
  const docs = readEnumDocs(docsDir);
  const docsSearched = [
    docs.source,
    { ...hashSourceFile(join(docsDir, '03-核心数据结构.md'), '03-核心数据结构.md'), role: 'searched_no_enum_definitions' },
    { ...hashSourceFile(join(docsDir, '05-配置字段说明.md'), '05-配置字段说明.md'), role: 'searched_no_enum_definitions' },
  ];

  const scopeNames = [];
  for (const name of docs.rows.keys()) if (!scopeNames.includes(name)) scopeNames.push(name);
  for (const name of ENUM_EXPLICIT) if (!scopeNames.includes(name)) scopeNames.push(name);
  for (const name of ENUM_PIPELINE) if (!scopeNames.includes(name)) scopeNames.push(name);

  const schemaEnums = new Map(schema.enums.map((e) => [e.name, e]));
  const gameRange = schema.enums.filter((e) => e.type_def_index >= 5536 && e.type_def_index <= 6100);

  const enums = [];
  const unresolved = [];
  const resolved = [];
  for (const name of ENUM_ABSENT_REQUESTED) {
    if (!schemaEnums.has(name) && !docs.rows.has(name)) {
      unresolved.push({
        kind: 'enum_absent',
        name,
        searched: [
          'data/schema/dump.cs',
          'docs/02-属性系统与枚举.md',
          'docs/03-核心数据结构.md',
          'docs/05-配置字段说明.md',
          'DeskrawlProbe / deskrawl-calc（无命中）',
        ],
        note: 'Reverse docs/02/03/05 与 dump.cs 均无该枚举；Probe/calc 搜索 0 命中；不猜测其成员。所需证据：IL2CPP 元数据/程序集或 Reverse docs 新增出处。',
      });
    }
  }
  if (docs.source.stattype_prose_count !== null && docs.rows.has('StatType')) {
    const st = docs.rows.get('StatType');
    if (docs.source.stattype_prose_count !== st.entries.length || docs.source.stattype_prose_count !== schemaEnums.get('StatType')?.values.length) {
      resolved.push({
        kind: 'docs_prose_count_mismatch',
        enum: 'StatType',
        docs_claim: docs.source.stattype_prose_count,
        docs_table_rows: st.entries.length,
        schema_values: schemaEnums.get('StatType')?.values.length ?? null,
        note: `docs/02 正文数字（${docs.source.stattype_prose_count} 项）与 §3.1 表格（${st.entries.length} 项）及 dump.cs 实际成员数（${schemaEnums.get('StatType')?.values.length ?? '?'} 项）不一致；以 dump.cs 为准，正文数字不纳入值映射。`,
        resolution:
          'docs/02 §3.1 表格与 dump.cs 一致（67 项），正文 70 项判定为文档笔误/过期；值映射已按 dump.cs 完整生成，不需数据变更，闭合。',
      });
    }
  }

  for (const name of scopeNames) {
    const schemaEnum = schemaEnums.get(name);
    const docRow = docs.rows.get(name) || null;
    if (!schemaEnum) {
      unresolved.push({
        kind: 'enum_not_found_in_schema',
        name,
        docs: docRow ? { file: docs.file, line: docRow.line } : null,
        note: '在 docs/02 或管线清单中出现，但 dump.cs 未找到该枚举。',
      });
      continue;
    }
    const schemaByName = new Map(schemaEnum.values.map((v) => [v.name, v.value]));
    const docsByName = new Map((docRow?.entries || []).map((e) => [e.name, e.value]));
    const onlyInSchema = [...schemaByName.keys()].filter((n) => !docsByName.has(n));
    const onlyInDocs = [...docsByName.keys()].filter((n) => !schemaByName.has(n));
    const valueMismatches = [...docsByName.keys()]
      .filter((n) => schemaByName.has(n) && schemaByName.get(n) !== docsByName.get(n))
      .map((n) => ({ member: n, schema_value: schemaByName.get(n), docs_value: docsByName.get(n) }));
    if (docRow && onlyInDocs.length > 0) {
      unresolved.push({
        kind: 'docs_member_not_in_schema',
        enum: name,
        members: onlyInDocs.map((n) => ({ member: n, docs_value: docsByName.get(n) })),
        note: 'docs/02 有而 dump.cs 无；以 dump.cs 为准，成员未纳入值映射。',
      });
    }
    if (docRow && valueMismatches.length > 0) {
      unresolved.push({
        kind: 'docs_value_mismatch',
        enum: name,
        mismatches: valueMismatches,
        note: 'docs/02 与 dump.cs 值不一致；以 dump.cs 为准。',
      });
    }
    if (docRow && onlyInSchema.length > 0) {
      resolved.push({
        kind: 'docs_member_omitted',
        enum: name,
        docs_partial: docRow.partial,
        members: onlyInSchema.map((n) => ({ member: n, schema_value: schemaByName.get(n) })),
        mode: docRow.partial ? 'docs_ellipsis' : 'docs_unlisted',
        note: docRow.partial
          ? 'docs/02 用 … 省略部分成员；dump.cs 值完整。'
          : 'docs/02 未列出的成员；dump.cs 值完整。',
        resolution: docRow.partial
          ? 'schema 完整；docs/02 用 … 明确省略部分成员，缺失成员已由 dump.cs 补齐并纳入值映射，闭合。'
          : 'schema 完整；docs/02 未列出该成员，已由 dump.cs 补齐并纳入值映射，闭合。',
      });
    }
    enums.push({
      name,
      is_flags: Boolean(docRow?.flags),
      source: {
        schema: {
          file: schema.file,
          line: schemaEnum.line,
          end_line: schemaEnum.end_line,
          type_def_index: schemaEnum.type_def_index,
        },
        docs: docRow ? { file: docs.file, line: docRow.line, docs_partial: docRow.partial } : null,
      },
      docs_check: docRow
        ? {
            docs_partial: docRow.partial,
            docs_members: docRow.entries.length,
            only_in_schema: onlyInSchema,
            only_in_docs: onlyInDocs,
            value_mismatches: valueMismatches,
          }
        : null,
      values: schemaEnum.values.map((v) => ({ name: v.name, value: v.value, schema_line: v.line })),
    });
  }

  const selected = new Set(enums.map((e) => e.name));
  const excluded = gameRange
    .filter((e) => !selected.has(e.name))
    .map((e) => ({ name: e.name, type_def_index: e.type_def_index, line: e.line }));

  return {
    _schema: 'deskrawl-kernel/enums@1',
    _generator: { tool: TOOL, version: GENERATOR_VERSION },
    _sources: {
      schema: schema.source,
      docs: docsSearched,
    },
    _scope: {
      selection: [
        'docs/02-属性系统与枚举.md §4 的 33 个枚举',
        'docs/02-属性系统与枚举.md §3.1 的 StatType（schema 中 StatModifier / LeveledStatModifier 直接引用）',
        'dump.cs 中伤害/效果链字段直接使用的 14 个枚举（effect 管线、触发、目标、资源、VFX）',
      ],
      docs_enum_count: docs.rows.size,
      docs_section4_enum_count: docs.source.section4_enum_rows,
      explicit_enum_count: ENUM_EXPLICIT.length,
      pipeline_enum_count: ENUM_PIPELINE.length,
      schema_game_range: 'dump.cs TypeDefIndex 5536..6100',
      schema_game_range_enum_count: gameRange.length,
      excluded_schema_enums: excluded,
      note: '未选入的 game-range 枚举被视为非伤害相关；纯引擎/UI/音频/任务枚举不在范围内。',
      resolution_policy:
        'U-049：docs/02 缺列/省略成员、以及 StatType 正文数字不一致，均可由 dump.cs（并与 docs/02 §3.1 表格一致）直接解释，按证据移入 _resolved；docs 与 schema 均无出处的枚举名保留在 _unresolved。',
    },
    _unresolved: unresolved,
    _resolved: resolved,
    counts: {
      enums: enums.length,
      schema_enums_total: schema.enums.length,
      schema_game_range_enums: gameRange.length,
      docs_enum_rows: docs.rows.size,
      docs_section4_enum_rows: docs.source.section4_enum_rows,
      values_total: enums.reduce((n, e) => n + e.values.length, 0),
      unresolved: unresolved.length,
      resolved: resolved.length,
      docs_mismatch_enums: enums.filter((e) => e.docs_check && (e.docs_check.only_in_docs.length > 0 || e.docs_check.value_mismatches.length > 0)).length,
    },
    enums,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 跨表引用解析与 DamageEffect 索引（由生成物 + dump.cs 公有字段类型驱动）
// ─────────────────────────────────────────────────────────────────────────────

function buildTableSources(abilities, tables) {
  return [
    { table: 'AbilityData', ...abilities.source },
    ...tables.map((t) => ({ table: t.spec.table, ...t.source })),
  ];
}

function collectTableDocs(abilities, tables) {
  const docs = new Map([['abilities', abilities.abilitiesDoc]]);
  const records = new Map([['abilities', abilities.abilitiesDoc.abilities]]);
  for (const t of tables) {
    docs.set(t.spec.key, t.doc);
    records.set(t.spec.key, t.doc[t.spec.recordsKey]);
  }
  return { docs, records };
}

function buildDamageEffectsIndex(abilities, tables, enumsDoc, schema) {
  const { records } = collectTableDocs(abilities, tables);
  const specByKey = new Map(TABLE_SPECS.map((s) => [s.key, s]));
  const abilitiesIndex = new Map((records.get('abilities') || []).map((r) => [r._pathid, r]));
  const dtEnum = enumsDoc.enums.find((e) => e.name === 'DamageType');
  const damageTypeNames = new Map((dtEnum?.values || []).map((v) => [v.value, v.name]));

  const damageEffects = [];
  const otherDamageLike = [];

  const ownerAbilityFor = (key, record) => {
    if (key === 'abilities') return { pathid: record._pathid, name: record._name ?? null };
    const ref = record.ability;
    if (isAssetRef(ref) && Number.isInteger(ref.pathID)) {
      const ab = abilitiesIndex.get(ref.pathID);
      if (ab) return { pathid: ab._pathid, name: ab._name ?? null };
    }
    return null;
  };

  for (const key of SOURCE_ORDER) {
    const spec = specByKey.get(key);
    const list = records.get(key) || [];
    for (const record of list) {
      const rootClass = key === 'abilities' ? 'AbilityData' : record._class || spec.table;
      const found = [];
      const walk = (value, path, chain) => {
        if (Array.isArray(value)) {
          value.forEach((v, i) => walk(v, `${path}[${i}]`, chain));
          return;
        }
        if (!isPlainObject(value)) return;
        const type = typeof value.__type__ === 'string' ? value.__type__ : null;
        let nextChain = chain;
        if (type) {
          nextChain = [...chain, type];
          if (type === 'DamageEffect') {
            found.push({ node: value, path, containers: [rootClass, ...nextChain] });
            return;
          }
          if (type === 'StatScaledDamageEffect') {
            otherDamageLike.push({
              type,
              source_table: key,
              source_pathid: record._pathid,
              source_name: record._name ?? null,
              path,
              via: [rootClass, ...nextChain].join(' > '),
            });
            return;
          }
        }
        for (const k of Object.keys(value)) {
          if (k.startsWith('__')) continue;
          walk(value[k], `${path}.${k}`, nextChain);
        }
      };
      walk(record, '$', []);

      for (const hit of found) {
        const raw = hit.node;
        const as = isPlainObject(raw.attack_scaling) ? raw.attack_scaling : {};
        const container = hit.containers;
        const isAbility = key === 'abilities';
        const ownerAbility = ownerAbilityFor(key, record);
        const verifiedAbility = ownerAbility ? WL_REPLAY_VERIFIED_ABILITIES.get(ownerAbility.name) : null;
        const ownerLevelVerified = Boolean(verifiedAbility && verifiedAbility.pathid === ownerAbility.pathid);
        const overrideLevelVerified =
          ownerLevelVerified && container.includes('EquipmentEffect_AbilityEffectOverride');
        const wl = isAbility
          ? {
              eligible: true,
              level_basis: 'ability_level',
              level_basis_verified: ownerLevelVerified,
              level_basis_evidence: ownerLevelVerified ? verifiedAbility.evidence : null,
              access:
                'wl 组 ability_ptr → manifest.dictionaries.sources 的 source 名 → AbilityData._name；SO 不存运行时指针',
              reason: ownerLevelVerified
                ? null
                : 'ability_level_basis_unverified_for_this_ability；数据可接 replay-wl，但当前归档未观测该能力',
            }
          : {
              eligible: false,
              level_basis: overrideLevelVerified ? 'owner_ability_effective_level' : 'unverified',
              level_basis_verified: overrideLevelVerified,
              level_basis_evidence: overrideLevelVerified ? verifiedAbility.evidence : null,
              access: 'replay-wl 当前只接 abilities，不加载其它表的 DamageEffect；owner 链见 owner_ability 与 references.rune_set_chains',
              reason: overrideLevelVerified
                ? 'source_table_not_abilities；replay-wl 尚未接入非 AbilityData 表（owner 链与等级基准已由归档自校验验证）'
                : 'source_table_not_abilities；owner/触发链与等级基准未验证，replay-wl 未接入',
            };
        damageEffects.push({
          id: `${key}:${record._pathid}:${hit.path}`,
          source_table: key,
          source_pathid: record._pathid,
          source_name: record._name ?? null,
          source_class: rootClass,
          path: hit.path,
          hash: typeof raw.__hash__ === 'string' ? raw.__hash__ : null,
          via: container.join(' > '),
          containers: container,
          owner_ability: ownerAbility,
          base_damage: typeof raw.base_damage === 'number' ? raw.base_damage : null,
          attack_scaling: {
            base: typeof as.base === 'number' ? as.base : null,
            perLevel: typeof as.perLevel === 'number' ? as.perLevel : null,
          },
          damage_type: Number.isInteger(raw.damage_type) ? raw.damage_type : null,
          damage_type_name: damageTypeNames.get(raw.damage_type) ?? null,
          can_crit: typeof raw.can_crit === 'boolean' ? raw.can_crit : null,
          is_direct: typeof raw.is_direct === 'boolean' ? raw.is_direct : null,
          suppress_target_hit_vfx:
            typeof raw.suppress_target_hit_vfx === 'boolean' ? raw.suppress_target_hit_vfx : null,
          move_stutter: typeof raw.move_stutter === 'number' ? raw.move_stutter : null,
          source_hit_fraction:
            typeof raw.source_hit_fraction === 'number' ? raw.source_hit_fraction : null,
          attack_scaling_token_name: isPlainObject(raw.attack_scaling_token)
            ? raw.attack_scaling_token.name ?? null
            : null,
          base_damage_token_name: isPlainObject(raw.base_damage_token)
            ? raw.base_damage_token.name ?? null
            : null,
          source_hit_fraction_token_name: isPlainObject(raw.source_hit_fraction_token)
            ? raw.source_hit_fraction_token.name ?? null
            : null,
          wl_replay: wl,
        });
      }
    }
  }

  const sourceOrder = new Map(SOURCE_ORDER.map((k, i) => [k, i]));
  damageEffects.sort(
    (a, b) =>
      sourceOrder.get(a.source_table) - sourceOrder.get(b.source_table) ||
      a.source_pathid - b.source_pathid ||
      cmp(a.path, b.path),
  );
  otherDamageLike.sort(
    (a, b) =>
      sourceOrder.get(a.source_table) - sourceOrder.get(b.source_table) ||
      a.source_pathid - b.source_pathid ||
      cmp(a.path, b.path),
  );

  const bySource = Object.fromEntries(SOURCE_ORDER.map((k) => [k, 0]));
  const byType = {};
  const byWl = { eligible: 0, not_eligible: 0, level_basis_verified: 0, level_basis_unverified: 0 };
  for (const d of damageEffects) {
    bySource[d.source_table]++;
    const dtKey = d.damage_type === null ? 'null' : String(d.damage_type);
    byType[dtKey] = (byType[dtKey] || 0) + 1;
    if (d.wl_replay.eligible) byWl.eligible++;
    else byWl.not_eligible++;
    if (d.wl_replay.level_basis_verified) byWl.level_basis_verified++;
    else byWl.level_basis_unverified++;
  }
  const byTypeSorted = {};
  for (const k of Object.keys(byType).sort((a, b) => (a === 'null' ? 1 : b === 'null' ? -1 : Number(a) - Number(b)))) {
    byTypeSorted[k] = byType[k];
  }

  return {
    _schema: 'deskrawl-kernel/damage-effects@1',
    _generator: { tool: TOOL, version: GENERATOR_VERSION },
    _sources: {
      schema: { ...schema.source, lines: schema.lines },
      tables: buildTableSources(abilities, tables),
      enums: { schema: enumsDoc._sources.schema, docs: enumsDoc._sources.docs },
    },
    counts: {
      total: damageEffects.length,
      by_source_table: bySource,
      by_damage_type: byTypeSorted,
      wl_replay: byWl,
      other_damage_like: otherDamageLike.length,
    },
    damage_effects: damageEffects,
    other_damage_like: otherDamageLike,
    notes: [
      '索引判定依据生成物展开后的 __type__ === "DamageEffect"（不是按 dump.cs 类派生猜测）；其它类型（如 StatScaledDamageEffect）单列在 other_damage_like，不计入 137。',
      '每个条目保留 source_table/source_pathid/path/via(容器链) 与 owner_ability；owner_ability 来自所在记录的直接 ability 引用（AbilityData 记录即自身）。',
      'wl_replay.eligible 仅表示 replay-wl 的数据接入条件：源表为 AbilityData（能力切片）且可通过归档 sources 名映射到 AbilityData._name。replay-wl 当前仍从归档回推 attackScaling，不直接读取本索引；非 AbilityData 表（EquipmentEffects/TalentEffects/StatusEffectData）的 owner/触发链与等级基准未接入回放。',
      'level_basis_verified=true 仅表示该条目的等级基准有归档自校验证据：当前为 SorcererStrongAttack3（AbilityData/67496）及 EquipmentEffects/5760 的两条 override DamageEffect（有效等级 22，预测 3.075/0.5，--self-check 31/31 组通过）。其它 AbilityData 条目 eligible=true 但 level_basis_verified=false（该能力的有效等级尚未被归档观测验证）；非 AbilityData 条目 eligible 均为 false。',
    ],
  };
}

function buildReferencesDoc(abilities, tables, schema, damageIndex) {
  const { records } = collectTableDocs(abilities, tables);
  const specByKey = new Map(TABLE_SPECS.map((s) => [s.key, s]));
  const sourceOrder = new Map(SOURCE_ORDER.map((k, i) => [k, i]));
  const indexByKey = new Map();
  for (const key of SOURCE_ORDER) {
    const map = new Map();
    for (const rec of records.get(key) || []) map.set(rec._pathid, rec);
    indexByKey.set(key, map);
  }
  const abilitiesIndex = indexByKey.get('abilities');
  const eqIndex = indexByKey.get('equipment_effects');

  const directTargets = {
    AbilityData: ['abilities'],
    StatusEffectData: ['status_effects'],
    StatusEffectBehavior: ['status_effects'],
    TalentData: ['talents'],
    TalentEffectBehavior: ['talent_effects'],
    EquipmentEffectBehavior: ['equipment_effects'],
    RuneData: ['runes'],
    RuneSetData: ['rune_sets'],
    GemData: ['gems'],
    HeroData: ['heroes'],
    Enemy: ['enemies'],
    SlaveData: ['slaves'],
  };

  const isSubclassOf = (name, baseName) => {
    let n = name;
    const seen = new Set();
    while (n && !seen.has(n)) {
      if (n === baseName) return true;
      seen.add(n);
      const cls = schema.classes.get(n);
      if (!cls) break;
      n = cls.base;
    }
    return false;
  };

  const tableTargetForType = (typeName) => {
    const { elementType } = collectionElementType(typeName);
    const t = elementType.replace(/^global::/, '');
    if (directTargets[t]) return { declared: t, tables: directTargets[t] };
    if (t === 'ItemData') return { declared: t, tables: ['items', 'runes', 'gems'] };
    if (schema.classes.has(t)) {
      if (isSubclassOf(t, 'EquipmentEffectBehavior')) return { declared: t, tables: ['equipment_effects'] };
      if (isSubclassOf(t, 'TalentEffectBehavior')) return { declared: t, tables: ['talent_effects'] };
      if (isSubclassOf(t, 'StatusEffectBehavior')) return { declared: t, tables: ['status_effects'] };
    }
    return null;
  };

  const fieldMapCache = new Map();
  const fieldMapForClass = (className) => {
    if (fieldMapCache.has(className)) return fieldMapCache.get(className);
    const map = new Map();
    const chain = [];
    const seen = new Set();
    let n = className;
    while (n && schema.classes.has(n) && !seen.has(n)) {
      seen.add(n);
      const cls = schema.classes.get(n);
      chain.unshift(cls);
      n = cls.base;
    }
    for (const cls of chain) {
      for (const f of cls.fields) map.set(toSnake(f.name), f);
    }
    fieldMapCache.set(className, map);
    return map;
  };

  const refs = [];
  const unresolved = [];
  const unknownFields = new Map();
  let fieldsVisited = 0;
  let recordsScanned = 0;

  const resolveRef = (ref, target, path, fieldName, ctx) => {
    const matches = target.tables.filter((t) => indexByKey.get(t)?.has(ref.pathID));
    const base = {
      source_table: ctx.source_table,
      source_pathid: ctx.source_pathid,
      source_name: ctx.source_name,
      source_class: ctx.source_class,
      field_path: path,
      field: fieldName,
      declared_type: target.declared,
      target_tables: target.tables,
      pathid: ref.pathID,
      file_id: ref.fileID,
    };
    if (matches.length === 1) {
      const targetRecord = indexByKey.get(matches[0]).get(ref.pathID);
      refs.push({
        ...base,
        resolved: true,
        target_table: matches[0],
        target_name: targetRecord._name ?? null,
      });
      return;
    }
    unresolved.push({
      ...base,
      resolved: false,
      reason:
        matches.length === 0
          ? target.tables.length === 0
            ? 'target_table_not_generated'
            : 'not_found_in_target_tables'
          : 'ambiguous_pathid',
      ...(matches.length > 1 ? { candidate_tables: matches } : {}),
    });
  };

  const handleRef = (value, target, path, fieldName, ctx) => {
    if (Array.isArray(value)) {
      value.forEach((v, i) => handleRef(v, target, `${path}[${i}]`, fieldName, ctx));
      return;
    }
    if (!isPlainObject(value)) return;
    if (isAssetRef(value)) {
      resolveRef({ fileID: value.fileID, pathID: value.pathID }, target, path, fieldName, ctx);
      return;
    }
    if (typeof value.__type__ === 'string') {
      walkValue(value, value.__type__, path, ctx);
      return;
    }
    if (isManagedRef(value)) return;
    walkObject(value, target.declared || null, path, ctx);
  };

  const walkValue = (value, declaredType, path, ctx) => {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) {
      const { elementType } = collectionElementType(declaredType || '');
      value.forEach((v, i) => walkValue(v, elementType, `${path}[${i}]`, ctx));
      return;
    }
    if (!isPlainObject(value)) return;
    if (isAssetRef(value) || isManagedRef(value) || isObscuredFloat(value) || isObscuredInt(value) || isObscuredLong(value)) return;
    if (typeof value.__type__ === 'string') {
      walkObject(value, value.__type__, path, ctx);
      return;
    }
    walkObject(value, declaredType || null, path, ctx);
  };

  const walkObject = (obj, className, path, ctx) => {
    if (!isPlainObject(obj)) return;
    const fmap = className ? fieldMapForClass(className) : null;
    for (const key of Object.keys(obj)) {
      if (key.startsWith('_') || key.startsWith('__')) continue;
      const val = obj[key];
      if (val === null || val === undefined) continue;
      const fpath = `${path}.${key}`;
      // abilities.json 顶层保留源字段名（AbilityName / Effects / Tags，PascalCase），
      // 其余表与展开后的 effect 字段为 snake_case；两种键都按 schema 查。
      const fi = fmap ? fmap.get(key) ?? fmap.get(toSnake(key)) : null;
      if (!fi) {
        const ukey = `${className || '(none)'}.${key}`;
        if (!unknownFields.has(ukey)) {
          unknownFields.set(ukey, {
            count: 0,
            sample_path: fpath,
            sample_source: `${ctx.source_table}:${ctx.source_pathid}`,
          });
        }
        unknownFields.get(ukey).count++;
        walkValue(val, null, fpath, ctx);
        continue;
      }
      fieldsVisited++;
      const target = tableTargetForType(fi.type);
      if (target) {
        handleRef(val, target, fpath, key, ctx);
      } else {
        const { elementType } = collectionElementType(fi.type);
        walkValue(val, elementType, fpath, ctx);
      }
    }
  };

  for (const key of SOURCE_ORDER) {
    const spec = specByKey.get(key);
    for (const record of records.get(key) || []) {
      recordsScanned++;
      const rootClass = key === 'abilities' ? 'AbilityData' : record._class || spec.table;
      walkObject(record, rootClass, '$', {
        source_table: key,
        source_pathid: record._pathid,
        source_name: record._name ?? null,
        source_class: rootClass,
      });
    }
  }

  const compareRef = (a, b) =>
    sourceOrder.get(a.source_table) - sourceOrder.get(b.source_table) ||
    a.source_pathid - b.source_pathid ||
    cmp(a.field_path, b.field_path) ||
    a.pathid - b.pathid;
  refs.sort(compareRef);
  unresolved.sort(compareRef);

  const runeSetChains = [];
  for (const set of [...(records.get('rune_sets') || [])].sort((a, b) => a._pathid - b._pathid)) {
    const bonuses = Array.isArray(set.bonuses) ? set.bonuses : [];
    for (let bi = 0; bi < bonuses.length; bi++) {
      const bonus = bonuses[bi];
      const effects = Array.isArray(bonus?.effects) ? bonus.effects : [];
      for (let ei = 0; ei < effects.length; ei++) {
        const ref = effects[ei];
        const pathid = isPlainObject(ref) && Number.isInteger(ref.pathID) ? ref.pathID : null;
        const eff = pathid === null ? null : eqIndex.get(pathid);
        const abilityRef = eff && isAssetRef(eff.ability) ? eff.ability : null;
        const ab = abilityRef ? abilitiesIndex.get(abilityRef.pathID) : null;
        const dmgs = eff
          ? damageIndex.damage_effects.filter(
              (d) => d.source_table === 'equipment_effects' && d.source_pathid === eff._pathid,
            )
          : [];
        runeSetChains.push({
          rune_set_pathid: set._pathid,
          rune_set_name: set._name ?? null,
          required_count: Number.isInteger(bonus?.required_count) ? bonus.required_count : null,
          bonus_index: bi,
          effect_index: ei,
          effect_pathid: pathid,
          effect_file_id: isPlainObject(ref) ? ref.fileID ?? null : null,
          resolved: Boolean(eff),
          effect_name: eff?._name ?? null,
          effect_class: eff?._class ?? null,
          ability_pathid: abilityRef ? abilityRef.pathID : null,
          ability_name: ab?._name ?? null,
          damage_effect_ids: dmgs.map((d) => d.id),
          ...(eff ? {} : { reason: 'effect_not_found_in_equipment_effects' }),
        });
      }
    }
  }

  const bySource = {};
  for (const key of SOURCE_ORDER) {
    bySource[key] = { total: 0, resolved: 0, unresolved: 0 };
  }
  for (const r of refs) {
    bySource[r.source_table].total++;
    bySource[r.source_table].resolved++;
  }
  for (const r of unresolved) {
    bySource[r.source_table].total++;
    bySource[r.source_table].unresolved++;
  }
  const byTargetTable = {};
  for (const key of SOURCE_ORDER) byTargetTable[key] = 0;
  for (const r of refs) byTargetTable[r.target_table] = (byTargetTable[r.target_table] || 0) + 1;
  const byTargetType = {};
  for (const r of refs) byTargetType[r.declared_type] = (byTargetType[r.declared_type] || 0) + 1;
  const unresolvedByReason = {};
  for (const r of unresolved) unresolvedByReason[r.reason] = (unresolvedByReason[r.reason] || 0) + 1;
  const sortObj = (obj) => Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));
  const unknownFieldsSorted = [...unknownFields.entries()]
    .map(([class_field, info]) => ({ class_field, ...info }))
    .sort((a, b) => cmp(a.class_field, b.class_field));

  return {
    _schema: 'deskrawl-kernel/references@1',
    _generator: { tool: TOOL, version: GENERATOR_VERSION },
    _sources: {
      schema: { ...schema.source, lines: schema.lines },
      tables: buildTableSources(abilities, tables),
    },
    _scope: {
      field_resolution:
        'dump.cs 公有字段类型（含基类链）→ 目标表；只解析声明的数据类型字段。资产引用与未类型化内联对象不在本索引；inlined effect 由 __type__ 驱动继续下钻。',
      source_order: SOURCE_ORDER,
      target_types: {
        ...directTargets,
        ItemData: ['items', 'runes', 'gems'],
      },
      effect_subclass_targets: {
        EquipmentEffectBehavior: ['equipment_effects'],
        TalentEffectBehavior: ['talent_effects'],
        StatusEffectBehavior: ['status_effects'],
      },
      target_tables: {
        equipment_effects: 'EquipmentEffects',
        status_effects: 'StatusEffectData',
        talents: 'TalentData',
        talent_effects: 'TalentEffects',
        runes: 'RuneData',
        rune_sets: 'RuneSetData',
        items: 'ItemData',
        gems: 'GemData',
        heroes: 'HeroData',
        enemies: 'Enemy (Enemy.json)',
        slaves: 'SlaveData (SlaveData.json)',
        abilities: 'AbilityData',
      },
    },
    counts: {
      total: refs.length + unresolved.length,
      resolved: refs.length,
      unresolved: unresolved.length,
      by_source_table: bySource,
      by_target_table: sortObj(byTargetTable),
      by_target_type: sortObj(byTargetType),
      unresolved_by_reason: sortObj(unresolvedByReason),
      rune_set_chains: {
        total: runeSetChains.length,
        resolved: runeSetChains.filter((c) => c.resolved).length,
        unresolved: runeSetChains.filter((c) => !c.resolved).length,
        with_damage: runeSetChains.filter((c) => c.damage_effect_ids.length > 0).length,
      },
    },
    references: refs,
    unresolved,
    rune_set_chains: runeSetChains,
    extraction: {
      tables_scanned: SOURCE_ORDER.length,
      records_scanned: recordsScanned,
      fields_visited: fieldsVisited,
      unknown_fields: unknownFieldsSorted,
    },
    notes: [
      '只有声明为数据表/effect 基类类型的字段才进入 references；同名字段若为资产（icon/sfx/prefab）或标量，不按 pathID 猜测目标表。',
      'resolved 依据 target_tables 内的 _pathid 唯一命中；未命中进入 unresolved（不丢弃），并在 counts.unresolved_by_reason 给出原因。',
      'ItemData 字段可指向 items/runes/gems 任一张表（RuneData/GemData 继承 ItemData）；按三表唯一命中判定。',
      'rune_set_chains 为 RuneSetData.Bonuses[].Effects[] 的套装→EquipmentEffects 边；ability/damage_effect_ids 为沿 EquipmentEffects.ability 与 override_effects 树展开的解析结果。',
      'unknown_fields 是 schema 中没有对应公有字段的展开字段（如 Enemy._level 已在 walk 中跳过、不会出现）；仅作 schema 覆盖度审计，不参与引用判定。',
    ],
  };
}

function collectionElementType(type) {
  let t = String(type || '').trim();
  t = t.replace(/^(?:global::)?System\.Collections\.Generic\./, '');
  const lm = /^(?:List|IReadOnlyList|IList)<(.+)>$/.exec(t);
  if (lm) return { elementType: lm[1].trim(), isList: true };
  if (t.endsWith('[]')) return { elementType: t.slice(0, -2).trim(), isList: true };
  return { elementType: t, isList: false };
}

// ─────────────────────────────────────────────────────────────────────────────
// GameConfig.Mastery → mastery.json
// 不生成整张 GameConfig（大量无关字段）；只取 Mastery 整对象做机械展开，保留点数配置、
// 数值与资产引用。U-035 的运行时映射（elz/elk/eme）不在生成物内。
// ─────────────────────────────────────────────────────────────────────────────

function masteryProblems(mastery) {
  if (!isPlainObject(mastery)) return ['mastery 不是对象'];
  const problems = [];
  for (const key of ['points_per_bonus', 'bonuses', 'bonuses_per_major', 'major_bonuses']) {
    if (!Object.prototype.hasOwnProperty.call(mastery, key)) problems.push(`缺少 ${key}`);
  }
  if (
    Object.prototype.hasOwnProperty.call(mastery, 'points_per_bonus') &&
    (!Number.isInteger(mastery.points_per_bonus) || mastery.points_per_bonus <= 0)
  ) {
    problems.push('points_per_bonus 不是正整数');
  }
  if (
    Object.prototype.hasOwnProperty.call(mastery, 'bonuses_per_major') &&
    (!Number.isInteger(mastery.bonuses_per_major) || mastery.bonuses_per_major <= 0)
  ) {
    problems.push('bonuses_per_major 不是正整数');
  }
  for (const key of ['bonuses', 'major_bonuses']) {
    if (!Object.prototype.hasOwnProperty.call(mastery, key)) continue;
    const arr = mastery[key];
    if (!Array.isArray(arr) || arr.length === 0) {
      problems.push(`${key} 不是非空数组`);
      continue;
    }
    arr.forEach((b, i) => {
      if (!isPlainObject(b)) {
        problems.push(`${key}[${i}] 不是对象`);
        return;
      }
      if (!Number.isInteger(b.stat)) problems.push(`${key}[${i}].stat 不是整数`);
      if (typeof b.value !== 'number' || !Number.isFinite(b.value)) {
        problems.push(`${key}[${i}].value 不是有限数值`);
      }
    });
  }
  return problems;
}

function masteryMechanicsProjection(mastery) {
  if (!isPlainObject(mastery)) return null;
  const pick = (arr) =>
    Array.isArray(arr)
      ? arr.map((b) => ({ stat: b?.stat ?? null, value: b?.value ?? null }))
      : null;
  return {
    points_per_bonus: mastery.points_per_bonus ?? null,
    bonuses: pick(mastery.bonuses),
    bonuses_per_major: mastery.bonuses_per_major ?? null,
    major_bonuses: pick(mastery.major_bonuses),
  };
}

function generateMastery(soDumpDir) {
  const file = 'GameConfig.json';
  const srcPath = join(soDumpDir, file);
  if (!existsSync(srcPath)) throw new Error(`找不到数据源: ${srcPath}`);
  const buf = readFileSync(srcPath);
  const raw = parseSoJson(buf.toString('utf8'));
  if (!Array.isArray(raw)) throw new Error(`${file} 不是数组`);
  const source = {
    file,
    sha256: sha256Hex(buf),
    bytes: buf.length,
    records: raw.length,
  };

  const assetRefs = [];
  const unresolved = [];
  const configs = [];
  const mechanicsList = [];
  for (const rec of raw) {
    const pathid = rec?._pathid;
    const name = rec?._name;
    const state = {
      table: 'GameConfig',
      record: { _pathid: pathid, _name: name },
      issueStyle: 'table',
      issues: { assetRefs: [], malformed: [] },
      stats: {},
    };
    const mastery =
      rec && rec.Mastery !== undefined
        ? convertValue(rec.Mastery, '$.mastery', new Set(), state)
        : null;
    for (const issue of state.issues.assetRefs) assetRefs.push(issue);
    for (const issue of state.issues.malformed) {
      unresolved.push({ kind: 'mastery_malformed', config_pathid: pathid, config_name: name, ...issue });
    }
    const problems = masteryProblems(mastery);
    if (problems.length > 0) {
      unresolved.push({
        kind: 'mastery_invalid',
        config_pathid: pathid,
        config_name: name,
        problems,
        note: 'Mastery 字段缺失或类型不符；整对象仍保留在 configs 中，不丢弃。',
      });
    }
    configs.push({
      _pathid: pathid,
      _name: name,
      _file: rec?._file ?? null,
      mastery,
    });
    mechanicsList.push({ pathid, name, projection: masteryMechanicsProjection(mastery) });
  }
  configs.sort((a, b) => a._pathid - b._pathid);

  const canonicalCandidates = configs.filter((c) => c._name === 'GameConfig');
  let canonicalPathid = null;
  if (canonicalCandidates.length === 1) {
    canonicalPathid = canonicalCandidates[0]._pathid;
  } else {
    unresolved.push({
      kind: 'mastery_canonical_config',
      candidates: canonicalCandidates.map((c) => c._pathid),
      note: '期望恰有一条 _name=="GameConfig" 的非 Beta 配置；未唯一命中，canonical_pathid=null，消费方需按 configs 自行选择。',
    });
  }

  const mechanicsAgree =
    mechanicsList.length > 0 &&
    mechanicsList.every(
      (m) =>
        m.projection !== null &&
        JSON.stringify(m.projection) === JSON.stringify(mechanicsList[0].projection),
    );
  if (configs.length > 1 && !mechanicsAgree) {
    unresolved.push({
      kind: 'mastery_config_mismatch',
      configs: mechanicsList.map((m) => ({ pathid: m.pathid, name: m.name, mechanics: m.projection })),
      note: '多份 GameConfig 的 Mastery 数值投影（点数/属性/数值）不一致；未擅自选择，需按构建/配置来源确认。',
    });
  }

  assetRefs.sort(
    (a, b) =>
      cmp(a.record_pathid ?? 0, b.record_pathid ?? 0) ||
      cmp(a.context ?? '', b.context ?? '') ||
      cmp(a.pathID ?? 0, b.pathID ?? 0),
  );
  unresolved.sort(
    (a, b) =>
      cmp(a.kind ?? '', b.kind ?? '') ||
      cmp(a.config_pathid ?? 0, b.config_pathid ?? 0) ||
      cmp(a.config_name ?? '', b.config_name ?? ''),
  );

  const canonicalConfig = configs.find((c) => c._pathid === canonicalPathid) || configs[0] || null;
  const canonicalMastery = canonicalConfig?.mastery;
  const counts = {
    configs: configs.length,
    canonical_pathid: canonicalPathid,
    bonuses: Array.isArray(canonicalMastery?.bonuses) ? canonicalMastery.bonuses.length : null,
    major_bonuses: Array.isArray(canonicalMastery?.major_bonuses)
      ? canonicalMastery.major_bonuses.length
      : null,
    asset_refs: assetRefs.length,
    mechanics_agree: mechanicsAgree,
    unresolved: unresolved.length,
  };
  const doc = {
    _schema: 'deskrawl-kernel/mastery@1',
    _generator: { tool: TOOL, version: GENERATOR_VERSION },
    _source: source,
    _selection: {
      field: 'Mastery',
      canonical_name: 'GameConfig',
      canonical_pathid: canonicalPathid,
      note: 'GameConfig.json 含 BetaGameConfig 与 GameConfig 两条记录；取非 Beta 的 GameConfig 作为 canonical，两者 Mastery 数值投影见 counts.mechanics_agree。',
    },
    counts,
    configs,
    _asset_refs: assetRefs,
    _unresolved: unresolved,
    notes: [
      '本产物只取 GameConfig.Mastery 整对象，不含 GameConfig 其余字段；PascalCase→snake_case、资产引用保留 {fileID,pathID}。',
      'Mastery 整对象中的 points_per_bonus / bonuses / bonuses_per_major / major_bonuses 以及 MinionPoints、MapPoints、FishPoints、MythicPoints、WorldBossPoints、UpgradePoints、EnlightenPoints 等点数配置均原样保留，未做解释或求和。',
      '存档侧 MasteryState/MasteryCount 的 id→点数映射（elz/elk/emh）及 pvy 注入不在 SO 数据内；本产物不声称能由 SO 独立推出最终总点数，见 docs/specs/new-mechanics.md U-035。',
      '图标/背景/边框等 {fileID,pathID} 原样保留并登记在 _asset_refs，不解析目标资源；它们不是伤害数值。',
    ],
  };
  return { doc, counts, source, serialized: JSON.stringify(doc, null, 2) + '\n' };
}

function generateAll(soDumpDir, schemaDir, docsDir) {
  const abilityPath = join(soDumpDir, 'AbilityData.json');
  if (!existsSync(abilityPath)) throw new Error(`找不到数据源: ${abilityPath}`);
  const abilityBuf = readFileSync(abilityPath);
  const abilityRaw = parseSoJson(abilityBuf.toString('utf8'));
  const abilities = generateAbilityData(abilityRaw, abilityBuf);

  const tables = [];
  for (const spec of TABLE_SPECS) {
    const srcPath = join(soDumpDir, `${spec.table}.json`);
    if (!existsSync(srcPath)) throw new Error(`找不到数据源: ${srcPath}`);
    const buf = readFileSync(srcPath);
    const raw = parseSoJson(buf.toString('utf8'));
    tables.push(generateSoTable(spec, raw, buf));
  }
  const unresolvedTablesDoc = buildTablesUnresolvedDoc(tables);

  const schema = parseSchemaDump(schemaDir);
  const enumsDoc = buildEnumsDoc(schema, docsDir);
  const damageEffectsDoc = buildDamageEffectsIndex(abilities, tables, enumsDoc, schema);
  const referencesDoc = buildReferencesDoc(abilities, tables, schema, damageEffectsDoc);
  const masteryDoc = generateMastery(soDumpDir);

  const serialized = {
    abilities: abilities.serialized.abilities,
    unresolved: abilities.serialized.unresolved,
    ...Object.fromEntries(tables.map((t) => [t.spec.key, t.serialized])),
    unresolvedTables: JSON.stringify(unresolvedTablesDoc, null, 2) + '\n',
    enums: JSON.stringify(enumsDoc, null, 2) + '\n',
    references: JSON.stringify(referencesDoc, null, 2) + '\n',
    damageEffects: JSON.stringify(damageEffectsDoc, null, 2) + '\n',
    mastery: masteryDoc.serialized,
  };
  return {
    ...abilities,
    tables,
    unresolvedTablesDoc,
    schema,
    enumsDoc,
    referencesDoc,
    damageEffectsDoc,
    masteryDoc,
    serialized,
  };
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
  const raw = parseSoJson(readFileSync(filePath, 'utf8'));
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
  const schemaDir = resolve(opts.schemaDir);
  const docsDir = resolve(opts.docsDir);
  const generated = generateAll(soDumpDir, schemaDir, docsDir);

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
  const ec = generated.enumsDoc.counts;
  process.stdout.write(
    `  ${join(outDir, OUTPUT_FILES.enums)}: enums=${ec.enums}, values=${ec.values_total}, unresolved=${ec.unresolved}, resolved=${ec.resolved}, docs_mismatch_enums=${ec.docs_mismatch_enums}\n`,
  );
  const dc = generated.damageEffectsDoc.counts;
  process.stdout.write(
    `  ${join(outDir, OUTPUT_FILES.damageEffects)}: total=${dc.total}, by_source=${JSON.stringify(dc.by_source_table)}, wl_eligible=${dc.wl_replay.eligible}, wl_not_eligible=${dc.wl_replay.not_eligible}, other_damage_like=${dc.other_damage_like}\n`,
  );
  const rc = generated.referencesDoc.counts;
  process.stdout.write(
    `  ${join(outDir, OUTPUT_FILES.references)}: total=${rc.total}, resolved=${rc.resolved}, unresolved=${rc.unresolved}, rune_set_chains=${JSON.stringify(rc.rune_set_chains)}\n`,
  );
  const mc = generated.masteryDoc.counts;
  process.stdout.write(
    `  ${join(outDir, OUTPUT_FILES.mastery)}: configs=${mc.configs}, canonical=${mc.canonical_pathid}, bonuses=${mc.bonuses}, major_bonuses=${mc.major_bonuses}, mechanics_agree=${mc.mechanics_agree}, asset_refs=${mc.asset_refs}, unresolved=${mc.unresolved}\n`,
  );
  if (generated.referencesDoc.extraction.unknown_fields.length > 0) {
    process.stdout.write(
      `  references unknown_fields=${generated.referencesDoc.extraction.unknown_fields.length}: ${generated.referencesDoc.extraction.unknown_fields.map((u) => `${u.class_field}×${u.count}`).join(', ')}\n`,
    );
  }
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
