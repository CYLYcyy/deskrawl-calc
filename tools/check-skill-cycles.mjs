#!/usr/bin/env node
/**
 * check-skill-cycles.mjs — 技能周期：真源自洽 + data.js 几何投影一致（零依赖）
 *
 * 校验：
 *   1) truth/skill-cycles.json 自洽（so 唯一、数值字段齐全、派生恰好 3 条）；
 *   2) SO→data.js 技能 id 映射自洽；
 *   3) data.js 的 GENERATED:skill-geom 投影块与 truth 逐字段一致。
 * 手册层已不再复制周期明细或聚合表，故不做散文对拍。
 *
 * 2026-12-29 起另校验几何投影：truth/skill-cycles.json 的 8 个几何/施法字段
 * （targeting/range/aoe/cone/lineW/targetCount/standing/standingUponCast）必须与
 * engine/data.js 里 GENERATED:skill-geom 生成块导出的 D.SKILL_GEOM 逐字段一致，
 * 且 56 个职业技能 id 一个不少、不多。data.js 是产物（build-skill-cycles.mjs 生成），
 * 本门禁只读不写。
 * 任一项不一致 → exit 1。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { SO_TO_ID, GEOM_FIELDS } from './build-skill-cycles.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const TRUTH = path.join(ROOT, 'truth', 'skill-cycles.json');
const DATA = path.join(ROOT, 'engine', 'data.js');

const truth = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));
const rows = truth.groups[0].entries;
const diffs = [];
const near = (a, b, tol = 0.011) => Math.abs(a - b) <= tol;

// ---- 1) 真源自洽 ----
const seen = new Set();
const NUM = ["cdBase", "standing", "manaCost", "manaGain", "channelDuration", "channelTick"];
const derivedRe = /SetRune|GroundFire|Splash/;
const TARGETINGS = new Set([0, 1, 2, 3, 4, 5, 6, 8, 9, 10]);
for (const r of rows) {
  if (!r.so) diffs.push("truth 有缺 so 的行");
  else if (seen.has(r.so)) diffs.push("truth 重复 so: " + r.so);
  else seen.add(r.so);
  for (const k of NUM) if (typeof r[k] !== "number" || Number.isNaN(r[k])) diffs.push(r.so + ": truth 字段 " + k + " 不是有效数字");
  if (!r.pathid) diffs.push(r.so + ": truth 缺 pathid（无 SO 证据）");
  // 几何/施法字段（2026-12-29 新增）
  for (const k of ["targeting", ...GEOM_FIELDS.filter((k) => k !== "standing" && k !== "standingUponCast"), "levelRequirement", "affinity"]) {
    if (typeof r[k] !== "number" || Number.isNaN(r[k])) diffs.push(r.so + ": truth 几何字段 " + k + " 不是有效数字");
  }
  if (!Number.isInteger(r.targeting) || !TARGETINGS.has(r.targeting)) diffs.push(r.so + ": targeting=" + r.targeting + " 不在枚举 {0,1,2,3,4,5,6,8,9,10} 内");
  if (typeof r.standingUponCast !== "boolean") diffs.push(r.so + ": standingUponCast 非布尔");
  if (typeof r.targetsFarthest !== "boolean") diffs.push(r.so + ": targetsFarthest 非布尔");
  if (!Array.isArray(r.tags) || r.tags.some((x) => typeof x !== "number")) diffs.push(r.so + ": tags 非数字数组");
  if (r.range < 0 || r.aoe < 0 || r.cone < 0 || r.lineW < 0 || !Number.isInteger(r.targetCount) || r.targetCount < 0) diffs.push(r.so + ": 几何字段为负/非整数");
}

const nzCd = rows.filter((r) => r.cdBase > 0).length;
const nChan = rows.filter((r) => r.channelDuration > 0).length;
const nZero = rows.filter((r) => r.cdBase === 0).length;
const derived = rows.filter((r) => derivedRe.test(r.so)).map((r) => r.so);
if (derived.length !== 3) diffs.push("truth 派生条目应为 3 条，实为 " + derived.length + "：" + derived.join(","));

// ---- 1b) SO→data.js 技能 id 映射自洽（56 职业技能 + 3 派生 = 59）----
const mappedRows = rows.filter((r) => SO_TO_ID[r.so]);
const unmapped = rows.filter((r) => !SO_TO_ID[r.so] && !derivedRe.test(r.so)).map((r) => r.so);
if (unmapped.length) diffs.push("truth 有未映射到 data.js 技能 id 的非派生行: " + unmapped.join(","));
for (const so of Object.keys(SO_TO_ID)) if (!rows.some((r) => r.so === so)) diffs.push("SO_TO_ID 含 AbilityData 里不存在的技能: " + so);
const mappedIds = mappedRows.map((r) => SO_TO_ID[r.so]);
if (new Set(mappedIds).size !== mappedIds.length) diffs.push("SO→data.js 技能 id 映射有重复");
if (mappedIds.length !== 56) diffs.push("职业技能映射应为 56 条，实为 " + mappedIds.length);

// ---- 4) data.js 几何投影（生成块 → D.SKILL_GEOM）----
let geomChecked = 0;
let dataJs = "";
try {
  dataJs = fs.readFileSync(DATA, "utf8");
  if (!dataJs.includes("GENERATED:skill-geom-start") || !dataJs.includes("GENERATED:skill-geom-end")) {
    diffs.push("engine/data.js 缺 GENERATED:skill-geom 生成块标记（应由 tools/build-skill-cycles.mjs 生成）");
  }
  const sandbox = { window: {} };
  vm.runInNewContext(dataJs, sandbox, { timeout: 3000 });
  const D = sandbox.window.DESKRAWL_DATA;
  const G = D && D.SKILL_GEOM;
  if (!D) diffs.push("engine/data.js 加载后 window.DESKRAWL_DATA 为空");
  else if (!G || typeof G !== "object") diffs.push("engine/data.js 未导出 D.SKILL_GEOM（return 对象缺 SKILL_GEOM）");
  else {
    const dataIds = [];
    for (const c of Object.values(D.CLASSES || {})) for (const slot of ["basics", "strongs", "specials"]) for (const sk of c[slot] || []) if (sk && sk.id) dataIds.push(sk.id);
    if (dataIds.length !== 56) diffs.push("data.js 职业技能表应为 56 条，实为 " + dataIds.length);
    const gids = Object.keys(G);
    for (const id of dataIds) if (!(id in G)) diffs.push("data.js 技能 " + id + " 在 SKILL_GEOM 缺失");
    for (const id of gids) if (!dataIds.includes(id)) diffs.push("SKILL_GEOM 多出 data.js 技能表没有的 id: " + id);
    for (const r of mappedRows) {
      const id = SO_TO_ID[r.so];
      const got = G[id];
      if (!got) { diffs.push("SKILL_GEOM 缺 " + id + "（" + r.so + "）"); continue; }
      for (const k of GEOM_FIELDS) {
        if (got[k] !== r[k]) diffs.push("SKILL_GEOM[" + id + "]." + k + " = " + JSON.stringify(got[k]) + " ≠ truth " + JSON.stringify(r[k]) + "（" + r.so + "）");
        geomChecked++;
      }
      const extra = Object.keys(got).filter((k) => !GEOM_FIELDS.includes(k));
      if (extra.length) diffs.push("SKILL_GEOM[" + id + "] 多出字段 " + extra.join(",") + "（约定只有 " + GEOM_FIELDS.join("/") + "）");
    }
    if (gids.length !== mappedRows.length) diffs.push("SKILL_GEOM 条数 " + gids.length + " ≠ 职业技能 " + mappedRows.length);
  }
} catch (err) {
  diffs.push("加载 engine/data.js 失败：" + err.message);
}

console.log("技能周期一致性（真源: truth/skill-cycles.json）");
console.log("truth " + rows.length + " 条（非零冷却 " + nzCd + " / 真引导 " + nChan + " / CD=0 " + nZero + " / 派生 " + derived.length + "）");
console.log("几何投影：D.SKILL_GEOM " + mappedRows.length + " 个技能 id × " + GEOM_FIELDS.length + " 字段，与 truth 逐字段比对 " + geomChecked + " 项（data.js 经 GENERATED:skill-geom 块生成）");
if (diffs.length) {
  console.error("");
  console.error("发现 " + diffs.length + " 处不一致：");
  for (const d of diffs) console.error("  - " + d);
  process.exit(1);
}
console.log("OK: 技能周期真源自洽且与 data.js 几何投影一致");
process.exit(0);
