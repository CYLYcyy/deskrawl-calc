#!/usr/bin/env node
/**
 * build-skill-cycles.mjs — 从 SO dump 直出生成技能周期+几何真源，并投影到 engine/data.js（零依赖）
 *
 * 用法：
 *   node tools/build-skill-cycles.mjs          # 生成 truth/skill-cycles.json，并重灌 data.js 的 SKILL_GEOM 块
 *   node tools/build-skill-cycles.mjs --check  # 校验 truth 与 data.js 生成块一致（无 dump 时只校验 data.js ← truth）
 *   REVERSE_DUMP 环境变量可指定 so_dump 目录；默认探测常见路径。
 *
 * 输出：
 *   1) truth/skill-cycles.json —— 四职业 59 条技能周期 + 几何/施法字段，直接取自
 *      Deskrawl-Reverse/data/so_dump/AbilityData.json（SO 直出，证据等级 L1），
 *      不是从 01 手册抄写（抄写=双写=漂移源）。每条带 _pathid 供追溯。
 *      旧字段（cdBase/standing/manaCost/...）保持向后兼容；2026-12-29 新增：
 *      targeting / range / aoe / cone / lineW / targetCount / standingUponCast /
 *      targetsFarthest / levelRequirement / affinity / tags。
 *   2) engine/data.js 的 GENERATED:skill-geom 块（const SKILL_GEOM = {...}），并把
 *      SKILL_GEOM 加进末尾 return 对象（D.SKILL_GEOM[id]）。**data.js 是产物，勿手改**；
 *      唯一定义 = SO dump（L1）→ truth（结构化镜像）→ data.js（运行时投影）。
 *
 * 为什么要有这个文件：01 的 59 条技能周期表此前只存在于散文里，
 * truth/ 没有结构化副本， calculator/前端的 cd/mana 是人工录入、口径有出入。
 * 几何（Targeting/Range/AoERadius/ConeAngle/LineWidth）此前也只存在于 AbilityData.json，
 * 而它是引擎在 cfg.sim.dist 下判「能不能打中」的唯一输入。
 *
 * 用法约定：本文件可被 check-skill-cycles.mjs import（只取 SO_TO_ID/GEOM_FIELDS，不产生副作用）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ABILITY_MAP } from '../engine/ability-map.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT = path.join(ROOT, 'truth', 'skill-cycles.json');
const DATA_PATH = path.join(ROOT, 'engine', 'data.js');

// ---------------------------------------------------------------------------
// SO 技能名 → data.js 技能 id 的完整对应（56 条职业技能）。
// ABILITY_MAP 是唯一登记处；这里只补它的 12 个非伤害/无真源表条目（无 pct，不在
// ability-pct 对照范围内，待后续收编）；HunterSpecial3 已并入 ABILITY_MAP。
// 映射依据：职业/槽位/LevelRequirement/中文名/冷却。
// 3 条派生技能（WarriorFlameStrikeGroundFire / WarriorFlameStrikeSplash /
// HunterSetRune3_VenomBurst）在 data.js 没有独立技能 id，不映射。
// ---------------------------------------------------------------------------
export const EXTRA_MAP = {
  WarriorRageShout: 'w_shout', WarriorRageShield: 'w_shield', WarriorSpecial5: 'w_thorn', WarriorSpecial6: 'w_molten',
  SorcererSpecial2: 's_elemental', SorcererSpecial3: 's_iceblock', SorcererSpecial5: 's_aura',
  HunterSpecial5: 'h_phantom', HunterSpecial6: 'h_flare',
  MonkSpecial2: 'm_stream', MonkSpecial4: 'm_twin', MonkSpecial5: 'm_wind',
};
export const SO_TO_ID = { ...ABILITY_MAP, ...EXTRA_MAP };

// 几何块每条的字段与顺序（truth 行 → D.SKILL_GEOM[id]）
export const GEOM_FIELDS = ['targeting', 'range', 'aoe', 'cone', 'lineW', 'targetCount', 'standing', 'standingUponCast'];

// 职业展示顺序（按真相源的名字前缀；与 data.js CLASSES 顺序一致：战/法/猎/僧）
const CLASS_ORDER = ['Warrior', 'Sorcerer', 'Hunter', 'Monk'];

// 探测 SO dump 目录（与 cross_validate.py 同一约定）
function findDump() {
  if (process.env.REVERSE_DUMP) return process.env.REVERSE_DUMP;
  const cands = [
    '/workspace/Deskrawl-Reverse/data/so_dump',
    '/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d91-e341e01bc000/Deskrawl-Reverse/data/so_dump',
    path.resolve(ROOT, '../Deskrawl-Reverse/data/so_dump'),
  ];
  for (const c of cands) if (fs.existsSync(path.join(c, 'AbilityData.json'))) return c;
  return null;
}

// ObscuredFloat 取 value；普通数字原样；空/0 归一
const num = (v) => {
  if (v == null) return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'object' && 'value' in v) return Number(v.value) || 0;
  return 0;
};
const round = (v) => Math.round(v * 1000) / 1000;

/** 从 AbilityData 原始行算 truth 条目（纯函数，方便 --check 重算比对）。 */
export function buildRows(skills) {
  return skills.map((s) => {
    const cdBase = num(s.Cooldown?.Base);
    const cdPer = num(s.Cooldown?.PerLevel);
    const chanDur = num(s.ChannelDuration);
    const chanTick = num(s.ChannelTickRate);
    return {
      so: s._name,
      pathid: s._pathid,
      cdBase: round(cdBase),
      cdPerLevel: round(cdPer),
      channelDuration: round(chanDur),
      channelTick: round(chanTick),
      windup: round(num(s.ChannelWindup)),
      recovery: round(num(s.ChannelRecovery)),
      standing: round(num(s.StandingTime)),
      manaCost: round(num(s.ManaCost?.Base)),
      manaCostPerLevel: round(num(s.ManaCost?.PerLevel)),
      // ManaGain 在 SO dump 里是裸数字（非 ObscuredFloat 嵌套），直接取
      manaGain: round(num(s.ManaGain)),
      channelManaCost: round(num(s.ChannelManaCost)),
      // ---- 几何/目标选择（2026-12-29 新增，字段名同 D.SKILL_GEOM）----
      targeting: num(s.Targeting),
      range: round(num(s.Range?.Base)),
      aoe: round(num(s.AoERadius)),
      cone: round(num(s.ConeAngle)),
      lineW: round(num(s.LineWidth)),
      targetCount: num(s.TargetCount),
      // standing 已在上方（StandingTime）；此处只补「施放时是否站定」开关
      standingUponCast: !!s.IsStandingUponCasting,
      // ---- 辅助字段（说明几何在什么等级/什么伤害类型下生效）----
      targetsFarthest: !!s.TargetsFarthest,
      levelRequirement: num(s.LevelRequirement),
      affinity: num(s.Affinity),
      tags: Array.isArray(s.Tags) ? s.Tags.map(Number) : [],
      evidence: 'L1', // SO 直出
      source: `AbilityData.json _pathid=${s._pathid}`,
    };
  }).sort((a, b) => a.so.localeCompare(b.so));
}

export function buildDoc(rows, dumpName) {
  return {
    meta: {
      id: 'deskrawl-skill-cycles',
      title: '四职业技能周期真源（SO 直出）',
      generatedBy: 'tools/build-skill-cycles.mjs',
      source: `${dumpName}/AbilityData.json`,
      evidenceNote: 'L1 = SO 字段直出；周期@CDR0 由消费方按 cd/(1−CDR) 与 1/aps 规则计算，不在此表重复定义。几何字段 targeting/range/aoe/cone/lineW/targetCount/standingUponCast 语义见 .audit/team/REPORT-geom.md 与 truth/mechanics.json 的 RO.TARGET.*（命中半径 1.1×(半径+SizeRadius)）',
      groupCount: 1,
      rowCount: rows.length,
    },
    groups: [{ id: 'skill_cycles', name: '技能周期', entries: rows }],
  };
}

/** truth 行 → D.SKILL_GEOM[id] 的 8 字段投影（纯函数）。 */
export function projectGeom(rows) {
  const byClass = (so) => {
    const i = CLASS_ORDER.findIndex((c) => so.startsWith(c));
    return i < 0 ? 99 : i;
  };
  const mapped = rows.map((r) => ({ row: r, id: SO_TO_ID[r.so] })).filter((x) => x.id);
  mapped.sort((a, b) =>
    byClass(a.row.so) - byClass(b.row.so) ||
    (a.row.levelRequirement - b.row.levelRequirement) ||
    a.row.so.localeCompare(b.row.so));
  const out = {};
  for (const { row, id } of mapped) {
    const g = {};
    for (const k of GEOM_FIELDS) g[k] = row[k];
    out[id] = g;
  }
  return out;
}

// 稳定序列化：固定顺序、两空格缩进——保证重复运行字节一致
const fmt = (v) => {
  if (Array.isArray(v)) return '[' + v.map(fmt).join(', ') + ']';
  if (v && typeof v === 'object') return '{ ' + Object.entries(v).map(([k, x]) => k + ': ' + fmt(x)).join(', ') + ' }';
  return typeof v === 'string' ? "'" + v + "'" : String(v);
};

/** 生成 data.js 的 GENERATED:skill-geom 块文本。 */
export function geomBlock(geom) {
  const ids = Object.keys(geom);
  return [
    '  /* === GENERATED:skill-geom-start — 由 tools/build-skill-cycles.mjs 从 truth/skill-cycles.json 生成，勿手改 === */',
    '  const SKILL_GEOM = {',
    ...ids.map((id, i) => '    ' + id + ': ' + fmt(geom[id]) + (i < ids.length - 1 ? ',' : '')),
    '  };',
    '  /* === GENERATED:skill-geom-end === */',
  ].join('\n');
}

const START = '  /* === GENERATED:skill-geom-start';
const END = '  /* === GENERATED:skill-geom-end === */';
const RET_OLD = '  return { VERSION, ELEMENTS, CLASSES, MINIONS, LEGENDARIES, AFFIXES, ENEMIES, ENCOUNTERS, CLASS_RANGE, PATCHES, MECHANICS, TALENT_STRUCT, CONSUMABLES,';
const RET_NEW = '  return { VERSION, ELEMENTS, CLASSES, MINIONS, LEGENDARIES, AFFIXES, ENEMIES, ENCOUNTERS, CLASS_RANGE, PATCHES, MECHANICS, TALENT_STRUCT, SKILL_GEOM, CONSUMABLES,';

function fail(msg) {
  console.error('ERROR: ' + msg);
  process.exit(1);
}

function main() {
  const check = process.argv.includes('--check');
  const dump = findDump();
  const HERO = /^(Warrior|Sorcerer|Hunter|Monk)/;
  let dataJs = fs.readFileSync(DATA_PATH, 'utf8');

  // ---- 1) truth/skill-cycles.json ----
  let truthText = null;
  let truthDoc = null;
  if (dump) {
    const raw = JSON.parse(fs.readFileSync(path.join(dump, 'AbilityData.json'), 'utf8'));
    const skills = raw.filter((x) => HERO.test(x._name));
    if (skills.length !== 59) fail(`AbilityData 里四职业技能应为 59 条，实为 ${skills.length} 条（SO dump 版本变了？）`);
    const rows = buildRows(skills);
    // 映射完整性：59 = 56 个职业技能 + 3 条派生；56 个 id 必须与 data.js 技能表一一对应
    const derivedRe = /SetRune|GroundFire|Splash/;
    const mappedSO = rows.filter((r) => SO_TO_ID[r.so]);
    const derivedSO = rows.filter((r) => derivedRe.test(r.so));
    if (mappedSO.length !== 56) fail(`SO→data.js 技能映射应为 56 条，实为 ${mappedSO.length}（未映射：${rows.filter((r) => !SO_TO_ID[r.so] && !derivedRe.test(r.so)).map((r) => r.so).join(', ') || '无'}）`);
    if (derivedSO.length !== 3) fail(`派生技能应为 3 条，实为 ${derivedSO.length}`);
    const ids = mappedSO.map((r) => SO_TO_ID[r.so]);
    if (new Set(ids).size !== 56) fail('SO→data.js 映射有重复 id');
    for (const [so, id] of Object.entries(SO_TO_ID)) if (!rows.some((r) => r.so === so)) fail(`SO_TO_ID 里的 ${so} 不在 AbilityData 四职业技能里（映射过期）`);
    truthDoc = buildDoc(rows, path.basename(dump));
    truthText = JSON.stringify(truthDoc, null, 1) + '\n';
  } else {
    if (!check) fail('找不到 SO dump/AbilityData.json。设置 REVERSE_DUMP 指向 so_dump 目录。');
    if (!fs.existsSync(OUT)) fail('找不到 truth/skill-cycles.json，且无 SO dump 可重建');
    truthDoc = JSON.parse(fs.readFileSync(OUT, 'utf8'));
    const rows = truthDoc.groups[0].entries;
    for (const f of GEOM_FIELDS) {
      if (rows.some((r) => r[f] === undefined)) fail(`truth/skill-cycles.json 是旧格式（缺几何字段 ${f}），请在有 SO dump 的环境重跑生成器`);
    }
    console.log('NOTE: 未找到 SO dump，跳过 truth 重算，只校验 data.js 生成块 ← truth/skill-cycles.json');
  }
  const rows = truthDoc.groups[0].entries;
  const geom = projectGeom(rows);
  const block = geomBlock(geom);
  const geomIds = Object.keys(geom);

  if (check) {
    let bad = false;
    if (truthText != null) {
      const cur = fs.readFileSync(OUT, 'utf8');
      if (cur !== truthText) {
        bad = true;
        console.error('ERROR: truth/skill-cycles.json 与 SO dump 重算结果不一致（手改或未重跑生成器？）');
        console.error('  修复：node tools/build-skill-cycles.mjs');
      }
    }
    const s = dataJs.indexOf(START);
    const e = dataJs.indexOf(END, s < 0 ? 0 : s);
    if (s < 0 || e < 0) fail('engine/data.js 找不到 GENERATED:skill-geom 标记块（先跑 node tools/build-skill-cycles.mjs）');
    const existing = dataJs.slice(s, e + END.length);
    if (existing !== block) {
      bad = true;
      console.error('ERROR: data.js 的 SKILL_GEOM 生成块与 truth/skill-cycles.json 投影不一致（手改了生成物？）');
      console.error('  修复：node tools/build-skill-cycles.mjs');
      const a = existing.split('\n'), b = block.split('\n');
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if (a[i] !== b[i]) { console.error(`  行${i + 1}: 当前=${a[i]}`); console.error(`  行${i + 1}: 应为=${b[i]}`); break; }
      }
    }
    if (!dataJs.includes(RET_NEW)) {
      bad = true;
      console.error('ERROR: data.js 末尾 return 对象未导出 SKILL_GEOM（D.SKILL_GEOM 不可达）');
    }
    if (bad) process.exit(1);
    console.log(`OK: data.js SKILL_GEOM 块与 truth 一致（${geomIds.length} 个技能 id × ${GEOM_FIELDS.length} 字段）；truth ${rows.length} 条与 SO 重算一致`);
    process.exit(0);
  }

  // ---- 2) 写 truth ----
  const curTruth = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  let truthChanged = false;
  if (curTruth !== truthText) { fs.writeFileSync(OUT, truthText, 'utf8'); truthChanged = true; }
  console.log(`${truthChanged ? '写入' : '未变'} ${OUT}`);
  console.log(`  四职业技能 ${rows.length} 条（SO 直出 L1，来源 ${path.basename(dump || '')}/AbilityData.json）；几何字段 ${GEOM_FIELDS.length} 个`);

  // ---- 3) 写 data.js 生成块 + return 导出 ----
  const s = dataJs.indexOf(START);
  const e = dataJs.indexOf(END, s < 0 ? 0 : s);
  let out;
  if (s >= 0 && e >= 0) {
    out = dataJs.slice(0, s) + block + dataJs.slice(e + END.length);
  } else if (s < 0 && e < 0) {
    const retIdx = dataJs.indexOf('  return { VERSION,');
    if (retIdx < 0) fail('engine/data.js 找不到末尾 return 语句，无法插入 GENERATED:skill-geom 块');
    out = dataJs.slice(0, retIdx) + block + '\n\n' + dataJs.slice(retIdx);
  } else {
    fail('engine/data.js 的 GENERATED:skill-geom start/end 标记不成对');
  }
  if (!out.includes(RET_NEW)) {
    if (!out.includes(RET_OLD)) fail('engine/data.js 的 return 对象与预期不符，无法加入 SKILL_GEOM 导出');
    out = out.replace(RET_OLD, RET_NEW);
  }
  if (out === dataJs) {
    console.log('OK: data.js SKILL_GEOM 块已是最新，无改动');
  } else {
    fs.writeFileSync(DATA_PATH, out);
    console.log(`OK: 已从 truth/skill-cycles.json 重灌 data.js SKILL_GEOM 块（${geomIds.length} 个技能 id）并在 return 导出 SKILL_GEOM`);
  }
  console.log(`  派生/触发技能 ${rows.length - 56} 条，职业技能 56 条（与 01《技能、天赋与时序》「59 条技能周期」口径一致）`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
