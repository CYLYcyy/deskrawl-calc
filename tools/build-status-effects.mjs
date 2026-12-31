#!/usr/bin/env node
/**
 * build-status-effects.mjs — 从 SO dump 直出生成「护盾 / 免疫 / 控制递减」真源（零依赖，确定性输出）
 *
 * 用法：node tools/build-status-effects.mjs [--check]
 *   REVERSE_DUMP 环境变量可指定 so_dump 目录；默认探测常见路径。
 *   --check：只比对 truth/status-effects.json 是否与本次生成一致（门禁用，不写文件）；
 *            SO dump 不可用时打印跳过并 exit 0（truth 由 ingest 维护、已入库）。
 *
 * 输出：truth/status-effects.json —— 125 条 StatusEffectData 里
 *   按行为类筛选的三组：shields(ShieldBehavior) / immune(ImmuneBehavior) / cc(Stunned|ImmobilizedBehavior)
 *   外加递减参数（CCDiminishBehavior）与两类减伤（DamageReductionBehavior 4 条 / DamageDealtReductionBehavior 2 条）。
 *   全部取自 SO，不从手册抄写。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const OUT = path.join(ROOT, "truth", "status-effects.json");
const CHECK = process.argv.includes("--check");

function findDump() {
  if (process.env.REVERSE_DUMP) return process.env.REVERSE_DUMP;
  const cands = [
    "/workspace/Deskrawl-Reverse/data/so_dump",
    "/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d91-e341e01bc000/Deskrawl-Reverse/data/so_dump",
    path.resolve(ROOT, "../Deskrawl-Reverse/data/so_dump"),
    "C:/Code/Deskrawl-Reverse/data/so_dump",
  ];
  for (const c of cands) if (fs.existsSync(path.join(c, "StatusEffectData.json"))) return c;
  return null;
}
const dump = findDump();
if (!dump) {
  if (CHECK) { console.log("OK: SO dump 不可用，跳过 status-effects 比对（truth/status-effects.json 由 ingest 维护）"); process.exit(0); }
  console.error("找不到 SO dump。设置 REVERSE_DUMP。");
  process.exit(1);
}

const all = JSON.parse(fs.readFileSync(path.join(dump, "StatusEffectData.json"), "utf8"));
if (!Array.isArray(all) || all.length === 0) { console.error("StatusEffectData.json 解析失败"); process.exit(1); }

const r4 = (v) => Math.round(Number(v) * 10000) / 10000;
const num = (o) => (o && typeof o === "object" && "value" in o ? r4(o.value) : null);
const span = (o) => (o && typeof o === "object" && o.Base ? { base: num(o.Base), perLevel: num(o.PerLevel) } : null);
const beh = (s) => (s._managedRefs && s._managedRefs.__items__ || []);
const types = (s) => beh(s).map((b) => b.__type__);
const behavior = (s, t) => beh(s).find((b) => b.__type__ === t) || null;
const dur = (s) => span(s.Duration);

const byId = (a, b) => Number(a.pathid) - Number(b.pathid);

const shields = all
  .filter((s) => types(s).includes("ShieldBehavior"))
  .map((s) => {
    const b = behavior(s, "ShieldBehavior");
    return {
      name: s._name,
      pathid: s._pathid,
      maxHpPercent: span(b.MaxHPPercent),
      maxManaPercent: span(b.MaxManaPercent),
      addOnReapply: b.AddOnReapply === true,
      duration: dur(s),
      behaviors: types(s),
    };
  })
  .sort(byId);

const immune = all
  .filter((s) => types(s).includes("ImmuneBehavior"))
  .map((s) => ({ name: s._name, pathid: s._pathid, duration: dur(s), behaviors: types(s) }))
  .sort(byId);

const cc = all
  .filter((s) => types(s).includes("StunnedBehavior") || types(s).includes("ImmobilizedBehavior"))
  .map((s) => {
    const t = types(s);
    const kind = t.includes("StunnedBehavior") && t.includes("ImmobilizedBehavior")
      ? "stun+immobilize"
      : t.includes("StunnedBehavior") ? "stun" : "immobilize";
    return { name: s._name, pathid: s._pathid, kind, duration: dur(s), behaviors: t };
  })
  .sort(byId);

const damageReduction = all
  .filter((s) => types(s).includes("DamageReductionBehavior"))
  .map((s) => {
    const b = behavior(s, "DamageReductionBehavior");
    return {
      name: s._name,
      pathid: s._pathid,
      reductionPercent: span(b.ReductionPercent),
      filterByDamageType: b.FilterByDamageType === true,
      affectedDamageType: b.AffectedDamageType,
      duration: dur(s),
      behaviors: types(s),
    };
  })
  .sort(byId);

const dealtReduction = all
  .filter((s) => types(s).includes("DamageDealtReductionBehavior"))
  .map((s) => {
    const b = behavior(s, "DamageDealtReductionBehavior");
    return {
      name: s._name,
      pathid: s._pathid,
      reductionPercent: span(b.ReductionPercent),
      duration: dur(s),
      behaviors: types(s),
    };
  })
  .sort(byId);

const diminish = all
  .filter((s) => types(s).includes("CCDiminishBehavior"))
  .map((s) => {
    const b = behavior(s, "CCDiminishBehavior");
    return {
      name: s._name,
      pathid: s._pathid,
      durationMultiplier: r4(b.DurationMultiplier),
      resetTime: r4(b.ResetTime),
      duration: dur(s),
      stackable: s.Stackable === true,
      maxStacks: s.MaxStacks,
    };
  })
  .sort(byId);

const out = {
  meta: {
    layer: "L0",
    role: "护盾 / 免疫 / 控制递减的机器定义。01《伤害、承伤与状态》「护盾」「免疫」「控制与递减」只给公式、口径与例外，不再逐条抄表。",
    source: "so_dump/StatusEffectData.json（" + all.length + " 条）",
    generatedBy: "node tools/build-status-effects.mjs",
    updated: "2026-12-31",
    counts: { total: all.length, shields: shields.length, immune: immune.length, cc: cc.length, diminish: diminish.length, damageReduction: damageReduction.length, dealtReduction: dealtReduction.length },
    consumedBy: [
      "项目手册/01-游戏机制/伤害、承伤与状态.md「护盾」「免疫」「控制与递减」",
      "tools/check-status-effects.mjs",
      "项目手册/01-游戏机制/伤害、承伤与状态.md「减伤四段」（状态减伤/攻方减伤两小表）",
    ],
    notes: [
      "百分比字段是倍数不是百分数：MaxManaPercent 5.0 = 500% 法力（ShieldBehavior.bcf 0x4BF410 全程无除以 100）。",
      "护盾量在施加瞬间快照；多盾吸收是后加的先扣（LIFO）。",
      "免疫/眩晕/定身的语义不在行为类里（ImmuneBehavior 与 Stunned/ImmobilizedBehavior 都是零字段空类），行为类只是分类标记；实际判定在 Character 状态位。",
    ],
  },
  diminish,
  damageReduction,
  dealtReduction,
  shields,
  immune,
  cc,
};

const text = JSON.stringify(out, null, 2) + "\n";
if (CHECK) {
  const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
  if (cur !== text) { console.error("FAIL: truth/status-effects.json 与 SO dump 不一致，跑 node tools/build-status-effects.mjs 重建"); process.exit(1); }
  console.log("OK: truth/status-effects.json 与 SO dump 一致（护盾 " + shields.length + " / 免疫 " + immune.length + " / 控制 " + cc.length + " / 状态减伤 " + damageReduction.length + " / 攻方减伤 " + dealtReduction.length + "）");
  process.exit(0);
}
fs.writeFileSync(OUT, text);
console.log("写入 truth/status-effects.json（护盾 " + shields.length + " / 免疫 " + immune.length + " / 控制 " + cc.length + " / 递减 " + diminish.length + " / 状态减伤 " + damageReduction.length + " / 攻方减伤 " + dealtReduction.length + "）");
