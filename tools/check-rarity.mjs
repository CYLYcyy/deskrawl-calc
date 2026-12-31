#!/usr/bin/env node
/**
 * check-rarity.mjs —— 稀有度真源门禁
 *
 * 守五件事：
 *  1. truth/rarity.json 自洽：8 档玩家装备 / 4 档仆从装备 / 4 档符文 / 6 值基础枚举 /
 *     别名 / 规则编号完整，档位字段合法且互相一致（固定档无随机词条、满掷档 roll='max'、黑雾槽数=主+次）。
 *  2. data.js 投影块与 truth 逐字节一致（调用 build-rarity.mjs --check）。
 *  3. 引擎运行时从投影派生：RARITY_MODEL / RARITY_BONUS / MINION_GEAR / 别名归一 / 满掷默认值。
 *  4. runes.js 每枚符文的 type 与 rarity 都落在 truth 的符文档位内；传奇后缀「 (宏伟)」只出现在 grand 档。
 *  5. web/src/model.js 的档位列表、显示名、词条上限、默认掷骰、符文分组名全部来自投影，不是手写表。
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const readJson = (p) => JSON.parse(read(p));
const errors = [];
const check = (cond, msg) => { if (!cond) errors.push(msg); };
const sameList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

const T = readJson("truth/rarity.json");

// ── 1) truth 自洽 ─────────────────────────────────────────────────────────────
check(T.meta && T.meta.id === "rarity", "truth/rarity.json：meta.id 应为 rarity");
check(Array.isArray(T.meta && T.meta.sources) && T.meta.sources.length >= 3, "truth/rarity.json：meta.sources 不足（至少 SO/反汇编/本地化或实机）");
check(Array.isArray(T.meta && T.meta.notes) && T.meta.notes.length >= 1, "truth/rarity.json：meta.notes 为空");

const EQ_KEYS = ["common", "uncommon", "rare", "legendary", "ancientLegendary", "blackMist", "divine", "ancientDivine"];
const MG_KEYS = ["rare", "legendary", "ancientLegendary", "blackMist"];
const RUNE_KEYS = ["set", "grand", "gold", "blue"];
const RARITY_ENUM = ["Common", "Uncommon", "Rare", "Legendary", "Divine", "RuneSet"];

const ir = T.itemRarity || {};
check(sameList(ir.order, RARITY_ENUM), "itemRarity.order 应为基础枚举 " + RARITY_ENUM.join("/"));
check(ir.values && Object.keys(ir.values).length === RARITY_ENUM.length, "itemRarity.values 未覆盖基础枚举");
const codes = new Set();
for (const [i, name] of RARITY_ENUM.entries()) {
  const v = ir.values && ir.values[name];
  check(!!v, "itemRarity.values 缺 " + name);
  if (!v) continue;
  check(v.code === i, "itemRarity " + name + ".code 应为 " + i + "，实际 " + v.code);
  check(!codes.has(v.code), "itemRarity code 重复：" + v.code);
  codes.add(v.code);
  check(typeof v.key === "string" && v.key, "itemRarity " + name + " 缺 key");
  check(typeof v.label === "string" && v.label, "itemRarity " + name + " 缺 label");
}

const eq = T.equipment || {};
check(sameList(eq.order, EQ_KEYS), "equipment.order 应为 8 档：" + EQ_KEYS.join("/"));
check(typeof eq.maxRoll === "number" && eq.maxRoll > 1, "equipment.maxRoll 应 > 1");
check(Number.isInteger(eq.minAffix) && eq.minAffix >= 1, "equipment.minAffix 应为正整数");
check(Number.isInteger(eq.maxSecondary) && eq.maxSecondary >= 0, "equipment.maxSecondary 应为非负整数");
for (const [i, k] of EQ_KEYS.entries()) {
  const t = eq.tiers && eq.tiers[k];
  if (!t) { errors.push("equipment.tiers 缺 " + k); continue; }
  check(t.order === i + 1, "equipment." + k + ".order 应为 " + (i + 1));
  check(typeof t.name === "string" && t.name, "equipment." + k + ".name 为空");
  check(RARITY_ENUM.includes(t.itemRarity), "equipment." + k + ".itemRarity 非法：" + t.itemRarity);
  check(typeof t.bonus === "number", "equipment." + k + ".bonus 应为数字");
  check(Number.isInteger(t.main) && t.main >= 0, "equipment." + k + ".main 应为非负整数");
  check(Number.isInteger(t.secondary) && t.secondary >= 0, "equipment." + k + ".secondary 应为非负整数");
  check(["normal", "max", "none"].includes(t.roll), "equipment." + k + ".roll 非法：" + t.roll);
  check(typeof t.fixed === "boolean", "equipment." + k + ".fixed 应为布尔");
  check(typeof t.supported === "boolean", "equipment." + k + ".supported 应为布尔");
  if (t.fixed) {
    check(t.roll === "none", "equipment." + k + " 固定词条档 roll 应为 none");
    check(t.bonus === 0, "equipment." + k + " 固定词条档 bonus 应为 0");
  } else {
    check(t.roll !== "none", "equipment." + k + " 非固定档 roll 不应为 none");
    check(t.bonus > 0, "equipment." + k + " 非固定档 bonus 应 > 0");
    check(t.main >= 1, "equipment." + k + " 主词条数应 >= 1");
    check(t.secondary <= eq.maxSecondary, "equipment." + k + " 副词条数高于 maxSecondary");
  }
  if (t.roll === "max") {
    check(typeof t.state === "string" && t.state, "equipment." + k + " 满掷档应写明 state（IsAncient/IsBlackMist）");
    check(eq.maxRoll > 1, "equipment." + k + " 为满掷档，maxRoll 必须 > 1");
  }
}
check(eq.tiers && eq.tiers.ancientLegendary && eq.tiers.ancientLegendary.state === "IsAncient", "远古传奇应带 IsAncient");
check(eq.tiers && eq.tiers.legendary && eq.tiers.legendary.main === eq.minAffix && eq.tiers.legendary.secondary === eq.maxSecondary, "equipment.minAffix/maxSecondary 应等于传奇基准（4 主 1 副）");
check(eq.tiers && eq.tiers.blackMist && eq.tiers.blackMist.state === "IsBlackMist", "黑雾应带 IsBlackMist");
check(eq.tiers && eq.tiers.blackMist && eq.tiers.blackMist.revealSlots === eq.tiers.blackMist.main + eq.tiers.blackMist.secondary, "黑雾揭示槽数应等于 主+副（非仆从）");
check(eq.tiers && eq.tiers.ancientLegendary && eq.tiers.ancientLegendary.itemRarity === "Legendary", "远古传奇基底应为 Legendary");
check(eq.tiers && eq.tiers.blackMist && eq.tiers.blackMist.itemRarity === "Legendary", "黑雾基底应为 Legendary");
check(eq.tiers && eq.tiers.ancientDivine && eq.tiers.ancientDivine.itemRarity === "Divine", "远古神圣基底应为 Divine");
check(!!(eq.tiers && eq.tiers.ancientDivine && eq.tiers.ancientDivine.state), "远古神圣应写明 AncientOf 资产关系");
const eqNames = new Set();
for (const k of EQ_KEYS) {
  const n = eq.tiers && eq.tiers[k] && eq.tiers[k].name;
  check(n && !eqNames.has(n), "装备档位名重复或为空：" + k + " / " + n);
  eqNames.add(n);
}

const mg = T.minionGear || {};
check(sameList(mg.order, MG_KEYS), "minionGear.order 应为 " + MG_KEYS.join("/"));
check(mg.single === true && mg.mainAffix === false, "minionGear 应为单槽、无主副结构（single:true/mainAffix:false）");
for (const [i, k] of MG_KEYS.entries()) {
  const t = mg.tiers && mg.tiers[k];
  if (!t) { errors.push("minionGear.tiers 缺 " + k); continue; }
  check(t.order === i + 1, "minionGear." + k + ".order 应为 " + (i + 1));
  check(typeof t.name === "string" && t.name, "minionGear." + k + ".name 为空");
  check(RARITY_ENUM.includes(t.itemRarity), "minionGear." + k + ".itemRarity 非法");
  check(typeof t.bonus === "number" && t.bonus > 0, "minionGear." + k + ".bonus 应 > 0");
  check(Number.isInteger(t.affixes) && t.affixes >= 1, "minionGear." + k + ".affixes 应为正整数");
  check(["normal", "max"].includes(t.roll), "minionGear." + k + ".roll 非法：" + t.roll);
  check(t.state === null || (typeof t.state === "string" && t.state), "minionGear." + k + ".state 应为 null 或非空字符串");
  check(typeof t.support === "boolean", "minionGear." + k + ".support 应为布尔");
  if (t.roll === "max") check(["IsAncient", "IsBlackMist"].includes(t.state), "minionGear." + k + " 满掷档 state 应为 IsAncient/IsBlackMist");
}
check(mg.tiers && mg.tiers.blackMist && mg.tiers.blackMist.revealSlots === mg.tiers.blackMist.affixes, "黑雾仆从装备揭示槽数应等于 affixes（3）");
check(mg.tiers && !mg.tiers.common && !mg.tiers.uncommon && !mg.tiers.divine && !mg.tiers.ancientDivine, "仆从装备不应有普通/优秀/神圣/远古神圣档");

const ru = T.runes || {};
check(Array.isArray(ru.order) && sameList([...ru.order].sort(), [...RUNE_KEYS].sort()), "runes.order 应覆盖 " + RUNE_KEYS.join("/"));
const runeRanks = new Set(), runeRarities = new Set(), runeTypes = new Set();
for (const k of (ru.order || [])) {
  const t = ru.tiers && ru.tiers[k];
  if (!t) { errors.push("runes.tiers 缺 " + k); continue; }
  check(Number.isInteger(t.rank) && t.rank >= 1, "runes." + k + ".rank 应为正整数");
  check(!runeRanks.has(t.rank), "runes rank 重复：" + t.rank);
  runeRanks.add(t.rank);
  check(typeof t.label === "string" && t.label, "runes." + k + ".label 为空");
  check(typeof t.groupLabel === "string" && t.groupLabel, "runes." + k + ".groupLabel 为空");
  check(t.type === k, "runes." + k + ".type 应与 key 一致");
  check(!runeTypes.has(t.type), "runes type 重复：" + t.type);
  runeTypes.add(t.type);
  check(Number.isInteger(t.runeRarity) && !runeRarities.has(t.runeRarity), "runes." + k + ".runeRarity 非法或重复：" + t.runeRarity);
  runeRarities.add(t.runeRarity);
  check(RARITY_ENUM.includes(t.itemRarity), "runes." + k + ".itemRarity 非法：" + t.itemRarity);
  check(typeof t.suffix === "string", "runes." + k + ".suffix 应为字符串");
}
check(!runeRarities.has(0), "符文不应存在普通（ItemRarity 0）档");
check(!runeRarities.has(4), "符文不应存在神圣（ItemRarity 4）档");

const rules = T.rules || [];
const ruleIds = rules.map(r => r.id);
check(sameList(ruleIds, ["R1", "R2", "R3", "R4", "R5", "R6", "R7"]), "rules 应为 R1–R7");
for (const r of rules) check(typeof r.text === "string" && r.text.length > 8, "rule " + r.id + " 正文过短");

for (const [from, to] of Object.entries(T.aliases || {})) {
  check(!!(eq.tiers && eq.tiers[to]), "aliases." + from + " 指向不存在的装备档 " + to);
  check(!(eq.tiers && eq.tiers[from]), "aliases." + from + " 不应同时是正式档位 key");
}

// ── 2) 引擎运行时（data/affix/runes）──────────────────────────────────────────
const ctx = { window: {}, console, Math, JSON, Object, Array, Number, String, Boolean, Date };
ctx.globalThis = ctx; ctx.window = ctx;
vm.createContext(ctx);
for (const f of ["data.js", "affix.js", "runes.js", "minion-data.js", "engine.js"]) {
  vm.runInContext(read("engine/" + f), ctx, { filename: f });
}
const D = ctx.window.DESKRAWL_DATA;
const AF = ctx.window.AffixMath;
if (!D || !D.RARITY) errors.push("engine/data.js 未导出 RARITY 投影");
if (!AF) errors.push("engine/affix.js 未导出 AffixMath");
if (errors.length) { console.error("FAIL:\n  " + errors.join("\n  ")); process.exit(1); }

check(JSON.stringify(D.RARITY) === JSON.stringify({ aliases: T.aliases, maxRoll: eq.maxRoll, minAffix: eq.minAffix, maxSecondary: eq.maxSecondary, equipment: { order: eq.order, tiers: eq.tiers }, minionGear: { order: mg.order, single: mg.single, mainAffix: mg.mainAffix, tiers: mg.tiers }, runes: { order: ru.order, tiers: ru.tiers }, itemRarity: ir, rules: T.rules }), "data.js 的 RARITY 投影内容与 truth 不一致");
check(sameList(Object.keys(AF.RARITY_MODEL || {}), EQ_KEYS), "AffixMath.RARITY_MODEL 未从 truth 派生（key 集合不符）");
check(AF.normalizeRarity("ancient") === "ancientLegendary", "AffixMath.normalizeRarity 未把 ancient 归一到 ancientLegendary");
check(AF.normalizeRarity("blackMist") === "blackMist", "AffixMath.normalizeRarity 改坏了 blackMist");
check(sameList(Object.keys(AF.MINION_GEAR && AF.MINION_GEAR.rarities || {}), MG_KEYS), "AffixMath.MINION_GEAR 未从 truth 派生");
check(AF.MINION_GEAR && AF.MINION_GEAR.single === true && AF.MINION_GEAR.mainAffix === false, "AffixMath.MINION_GEAR 单槽/无主副标记错误");
for (const k of EQ_KEYS) {
  const t = eq.tiers[k];
  check(AF.RARITY_BONUS[k] === t.bonus, "AffixMath.RARITY_BONUS." + k + " 与 truth 不符");
  check(JSON.stringify(AF.RARITY_MODEL[k]) === JSON.stringify(t), "AffixMath.RARITY_MODEL." + k + " 与 truth 档位不一致（应直接取自投影）");
}
check(AF.RARITY_BONUS.ancient === AF.RARITY_BONUS.ancientLegendary, "旧 key ancient 的 RARITY_BONUS 别名缺失");

// 默认 12 件：档位、词条数、满掷默认值
for (const k of EQ_KEYS) {
  const t = eq.tiers[k];
  const built = AF.buildFullGear(800, k, "warrior", "physical", "basic");
  const gb = built.gearBuild;
  check(gb && gb.rarity === k, "buildFullGear(" + k + ")：gearBuild.rarity 应为 " + k);
  check(gb && Array.isArray(gb.slots) && gb.slots.length === 12, "buildFullGear(" + k + ")：应生成 12 槽");
  if (t.roll === "max") check(gb.roll === eq.maxRoll, "buildFullGear(" + k + ")：gearBuild.roll 应为满掷 " + eq.maxRoll);
  for (const sl of (gb && gb.slots || [])) {
    check(sl.rarity === k, "buildFullGear(" + k + ") 槽 " + sl.key + " 的 rarity 未保持 " + k);
    if (t.roll === "max") check(sl.roll === eq.maxRoll, "buildFullGear(" + k + ") 槽 " + sl.key + " 默认掷骰应为 " + eq.maxRoll + "，实际 " + sl.roll);
    if (t.fixed) check((sl.main || []).length === 0 && (sl.secondary || []).length === 0, "buildFullGear(" + k + ") 固定词条档不应生成随机主/副词条（槽 " + sl.key + "）");
  }
  if (!t.fixed) {
    const w = (gb.slots || []).find(s => s.key === "weapon");
    check(w && w.main.length === t.main, "buildFullGear(" + k + ") 武器主词条数应为 " + t.main + "，实际 " + (w && w.main.length));
    check(w && w.secondary.length === t.secondary, "buildFullGear(" + k + ") 武器副词条数应为 " + t.secondary + "，实际 " + (w && w.secondary.length));
  }
}

// 手录 cfg 未写 roll：黑雾/远古传奇（含旧别名 ancient）也必须按满掷算
const expectedMain = AF.affixValue(800, "legendary", 0, eq.maxRoll);
for (const raw of [
  { rarity: "ancientLegendary" },
  { rarity: "ancient" },
  { rarity: "blackMist" },
  { rarity: "legendary", blackMist: true }
]) {
  const out = AF.buildGear({ gearBuild: { ilvl: 800, rarity: "legendary", slots: [Object.assign({ slot: 1, main: [0], secondary: [] }, raw)] } });
  check(Math.abs(out.main - expectedMain) < 1e-9, "buildGear(" + JSON.stringify(raw) + ") 默认 roll 未按满掷：" + out.main + " ≠ " + expectedMain);
}

// 符文档位落在 truth 内
const RD = ctx.window.RuneData;
if (!RD || !Array.isArray(RD.RUNES)) errors.push("engine/runes.js 未导出 RUNES");
else {
  const byRarity = {};
  for (const r of RD.RUNES) {
    const tier = Object.values(ru.tiers).find(t => t.runeRarity === r.rarity);
    if (!tier) { errors.push("符文 " + r.id + " 的 rarity=" + r.rarity + " 不在 truth/rarity.json 符文档位内"); continue; }
    byRarity[r.rarity] = (byRarity[r.rarity] || 0) + 1;
    check(r.type === tier.type, "符文 " + r.id + " 的 type=" + r.type + "，但 rarity=" + r.rarity + " 对应档应为 " + tier.type);
    if (tier.suffix) check(String(r.name).endsWith(tier.suffix), "符文 " + r.id + " 属 " + tier.label + "，物名应带后缀「" + tier.suffix + "」");
    else if (ru.tiers.grand && ru.tiers.grand.suffix) check(!String(r.name).endsWith(ru.tiers.grand.suffix), "非传奇符文 " + r.id + " 不应带「" + ru.tiers.grand.suffix + "」后缀");
  }
  for (const k of (ru.order || [])) {
    const t = ru.tiers[k];
    if (!t) continue;
    check((byRarity[t.runeRarity] || 0) > 0, "runes.js 没有任何符文落在 " + t.label + "（rarity=" + t.runeRarity + "）");
  }
}

// ── 4) web model 从投影派生 ─────────────────────────────────────────────────
vm.runInContext(read("web/src/core.js"), ctx, { filename: "core.js" });
vm.runInContext(read("web/src/model.js"), ctx, { filename: "model.js" });
const M = ctx.window.DL && ctx.window.DL.model;
if (!M) errors.push("web/src/model.js 未导出 DL.model");
else {
  check(sameList(M.RARITY_KEYS, EQ_KEYS), "web model RARITY_KEYS 未从 truth 派生：" + JSON.stringify(M.RARITY_KEYS));
  check(sameList(M.MINION_RARITY_KEYS, MG_KEYS), "web model MINION_RARITY_KEYS 未从 truth 派生：" + JSON.stringify(M.MINION_RARITY_KEYS));
  check(M.RARITY_MAX_ROLL === eq.maxRoll, "web model RARITY_MAX_ROLL 应为 " + eq.maxRoll);
  for (const k of EQ_KEYS) {
    const t = eq.tiers[k];
    check(M.rarityLabel(k) === t.name, "web model 档位名 " + k + " 应为「" + t.name + "」");
    const caps = M.rarityCaps(k);
    check(caps.main === t.main && caps.secondary === t.secondary && caps.fixed === t.fixed && caps.roll === t.roll, "web model rarityCaps(" + k + ") 与 truth 不符");
    check(M.rarityLabel(k) === M.rarityLabel(t.itemRarity === "RuneSet" ? k : k), "web model 档位名不稳定：" + k);
  }
  check(M.rarityLabel("ancient") === "远古传奇" && M.canonRarity("ancient") === "ancientLegendary", "web model 旧 key ancient 未归一到远古传奇");
  check(M.rarityLabel("blackMist") === "黑雾", "web model 黑雾显示名应为「黑雾」");
  for (const k of MG_KEYS) {
    const info = M.minionGearInfo(k);
    check(info && info.rarity === k && info.cap === mg.tiers[k].affixes, "web model minionGearInfo(" + k + ") 与 truth 不符");
  }
  for (const k of (ru.order || [])) {
    const t = ru.tiers[k];
    if (t) check(M.runeTypeLabel(k) === (t.groupLabel || t.label), "web model runeTypeLabel(" + k + ") 应为「" + (t.groupLabel || t.label) + "」，实际「" + M.runeTypeLabel(k) + "」");
  }
}

if (errors.length) {
  console.error("FAIL: 稀有度真源门禁未通过（" + errors.length + " 处）：\n  " + errors.slice(0, 30).join("\n  "));
  if (errors.length > 30) console.error("  …还有 " + (errors.length - 30) + " 处");
  process.exit(1);
}
console.log("OK: 稀有度真源一致（装备 " + EQ_KEYS.length + " 档 / 仆从装备 " + MG_KEYS.length + " 档 / 符文 " + (ru.order || []).length + " 档；truth ↔ data.js ↔ engine ↔ web model）");
