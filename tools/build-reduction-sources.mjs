#!/usr/bin/env node
/**
 * build-reduction-sources.mjs — 从 SO dump 直出「Stat 64 / 66 的全部来源」（零依赖，确定性输出）
 *
 * 用法：node tools/build-reduction-sources.mjs [--check]
 *   REVERSE_DUMP 可指定 so_dump；--check 只比对 truth/reduction-sources.json（门禁用）。
 *
 * 为什么单独一份：64(通用减伤,乘法) 与 66(最终减伤,绝对值减法) 的「谁给这个值」散落在
 * EquipmentEffects / ItemData / StatusEffectData / TalentData / TalentEffects 五个文件里，
 * 手册曾手抄成表并抄错一处（SorcererTalent6 写成「0.10 + 每级」，其实是定值 0.10、每级 +0）。
 * 现值全部由本脚本从 SO 抽取，手册只留口径与指针。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const OUT = path.join(ROOT, "truth", "reduction-sources.json");
const CHECK = process.argv.includes("--check");
const FILES = ["EquipmentEffects.json", "ItemData.json", "StatusEffectData.json", "TalentData.json", "TalentEffects.json"];

function findDump() {
  if (process.env.REVERSE_DUMP) return process.env.REVERSE_DUMP;
  const cands = [
    path.resolve(ROOT, 'ground/data/so_dump'),
    path.resolve(ROOT, path.resolve(ROOT, 'ground/data/so_dump')),
    path.resolve(ROOT, 'ground/data/so_dump'),
  ];
  for (const c of cands) if (fs.existsSync(path.join(c, "ItemData.json"))) return c;
  return null;
}
const dump = findDump();
if (!dump) {
  if (CHECK) { console.log("OK: SO dump 不可用，跳过 reduction-sources 比对（truth/reduction-sources.json 由 ingest 维护）"); process.exit(0); }
  console.error("找不到 SO dump。设置 REVERSE_DUMP。");
  process.exit(1);
}

const r4 = (v) => Math.round(Number(v) * 10000) / 10000;
const num = (o) => (o && typeof o === "object" && "value" in o ? r4(o.value) : r4(o));
const span = (o) => (o && typeof o === "object" && o.Base !== undefined
  ? { base: num(o.Base), perLevel: o.PerLevel === undefined ? 0 : num(o.PerLevel) }
  : { base: num(o), perLevel: 0 });

const KIND = {
  "EquipmentEffects.json": "equipmentEffect",
  "ItemData.json": "item",
  "StatusEffectData.json": "statusEffect",
  "TalentData.json": "talent",
  "TalentEffects.json": "talentEffect",
};

const hits = [];
for (const f of FILES) {
  const p = path.join(dump, f);
  if (!fs.existsSync(p)) { console.error("缺 " + f); process.exit(1); }
  const arr = JSON.parse(fs.readFileSync(p, "utf8"));
  if (!Array.isArray(arr)) { console.error(f + " 不是数组"); process.exit(1); }
  for (const owner of arr) {
    const walk = (o, at) => {
      if (Array.isArray(o)) { o.forEach((x, i) => walk(x, at + "[" + i + "]")); return; }
      if (!o || typeof o !== "object") return;
      if ((o.Stat === 64 || o.Stat === 66) && o.Value !== undefined) {
        const s = span(o.Value);
        const name = owner._name || "";
        hits.push({
          stat: o.Stat,
          statName: o.Stat === 64 ? "DamageReduction" : "FinalDamageReduction",
          type: o.Type === 0 ? "Flat" : o.Type === 1 ? "PercentAdd" : "PercentMult",
          owner: name,
          ownerKind: KIND[f],
          pathid: owner._pathid,
          fieldPath: at.replace(/^\./, ""),
          base: s.base,
          perLevel: s.perLevel,
          scope: /WorldBoss|Boss/.test(name) ? "worldBoss" : "player",
        });
      }
      for (const k in o) if (k !== "__tail__") walk(o[k], at + "." + k);
    };
    walk(owner, "");
  }
}

hits.sort((a, b) => a.stat - b.stat || Number(a.pathid) - Number(b.pathid) || a.fieldPath.localeCompare(b.fieldPath));
const player = hits.filter((h) => h.scope === "player");
const out = {
  meta: {
    layer: "L0",
    role: "Stat 64(通用减伤,乘法) 与 66(最终减伤,绝对值减法) 的全部来源的机器定义。01《伤害、承伤与状态》「减伤四段」 只给口径、指针与例外，不再逐条抄表。",
    source: "so_dump/" + FILES.join(" + "),
    generatedBy: "node tools/build-reduction-sources.mjs",
    updated: "2026-12-31",
    counts: { total: hits.length, player: player.length, worldBoss: hits.length - player.length, stat64: hits.filter((h) => h.stat === 64).length, stat66: hits.filter((h) => h.stat === 66).length },
    consumedBy: ["项目手册/01-游戏机制/伤害、承伤与状态.md「减伤四段」", "tools/check-truth-schema.mjs"],
    notes: [
      "66 不是百分比：全表唯一来源 LegendaryPants4=300.0，语义是每跳固定减掉 300 点（消费处 Character.ApplyDamage=bqe RVA 0x698EE0，只守负值/NaN、无上限）。",
      "64 是乘法减伤，单个 Stat 由 StatCap 夹到 0.90（bj.baf RVA 0x4B8290），连乘后总减伤可以超过 90%。",
      "SorcererTalent6 是定值 0.10、每级 +0；旧手册写「0.10 + 每级」是错的，本文件与门禁钉住 perLevel=0。",
      "WorldBossPumpkinSelfBuff 是世界首领给自己的增益，不是玩家侧来源，故 scope=worldBoss 单独列出。",
    ],
  },
  sources: hits,
};

const text = JSON.stringify(out, null, 2) + "\n";
if (CHECK) {
  const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
  if (cur !== text) { console.error("FAIL: truth/reduction-sources.json 与 SO dump 不一致，跑 node tools/build-reduction-sources.mjs 重建"); process.exit(1); }
  console.log("OK: truth/reduction-sources.json 与 SO dump 一致（64 " + out.meta.counts.stat64 + " 处 / 66 " + out.meta.counts.stat66 + " 处；玩家侧 " + player.length + "）");
  process.exit(0);
}
fs.writeFileSync(OUT, text);
console.log("写入 truth/reduction-sources.json（64 " + out.meta.counts.stat64 + " 处 / 66 " + out.meta.counts.stat66 + " 处；玩家侧 " + player.length + "）");
