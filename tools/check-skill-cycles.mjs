#!/usr/bin/env node
/**
 * check-skill-cycles.mjs — 技能周期：真源自洽 + 手册断言一致（零依赖）
 *
 * 契约（2026-12-11 起）：手册 §3.5.2 不再复制 59 行明细表，只保留
 *   a) 指向 truth/skill-cycles.json 的指针；
 *   b) 四条聚合断言（总数 / 带非零冷却 / 真引导 / CD=0）+ 56 职业技能 + 3 条派生的分解；
 *   c) 三条派生技能的名字（它们是唯一不能从汇总推出来的项）。
 * 于是本门禁校验三件事：
 *   1) truth/skill-cycles.json 自洽（so 唯一、数值字段齐全、派生恰好 3 条）；
 *   2) §3.5.2 存在且写了指针；
 *   3) 散文里的聚合断言与 truth 计算值逐位相等（散文不得与真源漂移）。
 * 兼容：若 §3.5.2 里仍出现 | `Name` | CD | 引导 | 蓝耗 | 蓝回 | 站定 | 明细表，逐字段照旧校验。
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
const DOC = path.join(ROOT, '项目手册', '01-游戏机制', '01-游戏机制.md');
const TRUTH = path.join(ROOT, 'truth', 'skill-cycles.json');
const DATA = path.join(ROOT, 'engine', 'data.js');

const doc = fs.readFileSync(DOC, 'utf8');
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

// ---- 2) 章节与指针 ----
const s = doc.indexOf('### 3.5.2');
const e = doc.indexOf('### 3.5.3');
if (s < 0 || e < 0) { console.error("ERROR: 01 手册找不到 §3.5.2 / §3.5.3 章节边界"); process.exit(1); }
const sec = doc.slice(s, e);
if (!sec.includes("truth/skill-cycles.json")) diffs.push("§3.5.2 缺指向 truth/skill-cycles.json 的指针（明细表可以压缩，指针不能少）");

// ---- 3) 聚合断言 ----
function claim(re, label, expected) {
  const m = sec.match(re);
  if (!m) { diffs.push("§3.5.2 找不到断言「" + label + "」（期望 " + expected + "）"); return; }
  const got = Number(m[1]);
  if (got !== expected) diffs.push("§3.5.2 断言「" + label + "」= " + got + "，truth 计算值 = " + expected);
}
claim(/([0-9]+)\s*条里\s*\*\*带非零冷却/, "技能总数", rows.length);
claim(/带非零冷却\s*([0-9]+)\s*条/, "非零冷却条数", nzCd);
claim(/真引导\s*([0-9]+)\s*条/, "真引导条数", nChan);
claim(/CD=0\s*的\s*([0-9]+)\s*条/, "CD=0 条数", nZero);
claim(/([0-9]+)\s*个职业技能/, "职业技能数", rows.length - derived.length);
claim(/([0-9]+)\s*条派生/, "派生条数", derived.length);
for (const d of derived) if (!sec.includes(d)) diffs.push("§3.5.2 未点名派生技能 " + d);

// ---- 兼容：若仍有明细表，逐字段校验 ----
let checked = 0;
const bySo = new Map(rows.map((r) => [r.so, r]));
for (const line of sec.split("\n")) {
  const m = line.match(/^\|\s*`([A-Z][A-Za-z0-9]+)`\s*\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|/);
  if (!m) continue;
  const [, so, cdRaw, chanRaw, manaRaw, regenRaw, standRaw] = m;
  const t = bySo.get(so);
  if (!t) { diffs.push(so + ": 手册明细表有、truth 无"); continue; }
  const cd = parseFloat(cdRaw.trim());
  if (!Number.isNaN(cd) && !near(cd, t.cdBase)) diffs.push(so + " CD: 手册 " + cd + " ≠ truth " + t.cdBase);
  const ch = chanRaw.match(/([\d.]+)\s*×\s*([\d.]+)/);
  if (ch) {
    if (!near(parseFloat(ch[1]), t.channelDuration) || !near(parseFloat(ch[2]), t.channelTick)) diffs.push(so + " 引导时长×tick 与 truth 不一致");
  } else if (t.channelDuration > 0) diffs.push(so + ": 手册标 — 但 truth 有引导");
  const mana = parseFloat(manaRaw.trim());
  if (!Number.isNaN(mana) && !near(mana, t.manaCost)) diffs.push(so + " 蓝耗: 手册 " + mana + " ≠ truth " + t.manaCost);
  const regen = parseFloat(regenRaw.trim());
  if (!Number.isNaN(regen) && !near(regen, t.manaGain)) diffs.push(so + " 回蓝: 手册 " + regen + " ≠ truth " + t.manaGain);
  const stand = parseFloat(standRaw.trim());
  if (!Number.isNaN(stand) && !near(stand, t.standing)) diffs.push(so + " 站定: 手册 " + stand + " ≠ truth " + t.standing);
  checked += 5;
}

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
console.log("truth " + rows.length + " 条（非零冷却 " + nzCd + " / 真引导 " + nChan + " / CD=0 " + nZero + " / 派生 " + derived.length + "）；手册明细表逐字段比对 " + checked + " 项");
console.log("几何投影：D.SKILL_GEOM " + mappedRows.length + " 个技能 id × " + GEOM_FIELDS.length + " 字段，与 truth 逐字段比对 " + geomChecked + " 项（data.js 经 GENERATED:skill-geom 块生成）");
if (diffs.length) {
  console.error("");
  console.error("发现 " + diffs.length + " 处不一致：");
  for (const d of diffs) console.error("  - " + d);
  process.exit(1);
}
console.log("OK: §3.5.2 的指针与聚合断言与 SO 真源一致");
process.exit(0);
