// 机制事实账本生成器 —— 直接读 Deskrawl SO dump，重出核查报告里的全部计数与清单
// 用法：node 项目手册/核查/audit-so.mjs [--json]
import fs from "node:fs";
import path from "node:path";

const SO = "C:/Code/Deskrawl-Reverse/data/so_dump";
const read = (n) => JSON.parse(fs.readFileSync(path.join(SO, n + ".json"), "utf8"));
const asArr = (j) => (Array.isArray(j) ? j : Object.values(j));
const out = {};

// 1. 各表规模
const tables = {};
for (const f of fs.readdirSync(SO).filter((f) => f.endsWith(".json"))) {
  tables[f.replace(".json", "")] = asArr(JSON.parse(fs.readFileSync(path.join(SO, f), "utf8"))).length;
}
out.tables = tables;

// 2. 正式 GameConfig（IsDemo=false 才是基线）
const cfgs = asArr(read("GameConfig"));
const cfg = cfgs.find((c) => !c.IsDemo);
out.config = {
  MaxPlayerLevel: cfg.MaxPlayerLevel,
  MaxAbilityLevel: cfg.MaxAbilityLevel,
  MaxRuneLevel: cfg.MaxRuneLevel,
  MaxEquipmentUpgradeLevel: cfg.MaxEquipmentUpgradeLevel,
  UpgradeSuccessChances: cfg.UpgradeSuccessChances,
  UpgradeRecipes: cfg.UpgradeRecipes?.length,
  ExtraUpgradeMaterials: cfg.ExtraUpgradeMaterials?.length,
  CubeRecipes: cfg.CubeRecipes?.length,
  RuneSlotUnlockLevels: cfg.RuneSlotUnlockLevels,
  SocketMaterialAmount: cfg.SocketMaterialAmount,
  SocketGoldPerItemLevel: cfg.SocketGoldPerItemLevel,
  SalvageYields: cfg.SalvageYields?.length,
  TalentRefundCostPerPointSpent: cfg.TalentRefundCostPerPointSpent,
  MinMythicDifficulty: cfg.MinMythicDifficulty,
  ParagonPointsPerLevel: cfg.ParagonPointsPerLevel,
  ParagonMobsToLevelKnots: cfg.ParagonMobsToLevelKnots,
  OfflineMobsPerHourKnots: cfg.OfflineMobsPerHourKnots,
  OfflineTimeCapHours: cfg.OfflineTimeCapHours,
  growth: {
    hp_0_30: cfg.EnemyHealthGrowthPerLevel0To30, dmg_0_30: cfg.EnemyDamageGrowthPerLevel0To30,
    hp_31_50: cfg.EnemyHealthGrowthPerLevel31To50, dmg_31_50: cfg.EnemyDamageGrowthPerLevel31To50,
    hp_51_70: cfg.EnemyHealthGrowthPerLevel51To70, dmg_51_70: cfg.EnemyDamageGrowthPerLevel51To70,
  },
  difficultyTiers: cfg.DifficultyTiers,
  paragonStats: cfg.ParagonStats,
};

// 3. 专精行候选数（真源，不写死 3）
const talents = asArr(read("TalentData"));
const rows = {};
for (const t of talents) {
  const g = t.ExclusiveGroup;
  if (!g) continue;
  const m = /^Capstone(\d+)$/.exec(g);
  if (!m) continue;
  const cls = (t._name.match(/^(Warrior|Sorcerer|Hunter|Monk)/) || [])[1] || "?";
  rows[cls] ??= {};
  rows[cls]["L" + m[1]] = (rows[cls]["L" + m[1]] || 0) + 1;
}
out.capstoneRows = rows;
out.talentCount = talents.length;
out.talentLocked = talents.filter((t) => t.IsLockedInDemo).length;

// 4. effect 词典（107 个类）
const classes = {};
const walk = (o) => {
  if (Array.isArray(o)) return o.forEach(walk);
  if (o && typeof o === "object") {
    if (typeof o._class === "string") classes[o._class] = (classes[o._class] || 0) + 1;
    for (const v of Object.values(o)) walk(v);
  }
};
for (const f of fs.readdirSync(SO).filter((f) => f.endsWith(".json"))) walk(JSON.parse(fs.readFileSync(path.join(SO, f), "utf8")));
out.classCount = Object.keys(classes).length;
out.classes = Object.fromEntries(Object.entries(classes).sort());

// 5. 仆从
const slaves = asArr(read("SlaveData"));
out.slaves = { total: slaves.length, lockedInDemo: slaves.filter((s) => s.IsLockedInDemo).length };

if (process.argv.includes("--json")) console.log(JSON.stringify(out, null, 1));
else {
  console.log("== 表规模 =="); for (const [k, v] of Object.entries(tables).sort((a, b) => b[1] - a[1])) console.log(k.padEnd(22), v);
  console.log("\n== GameConfig（正式档） ==");
  console.log("MaxPlayerLevel", cfg.MaxPlayerLevel, "| 强化上限", cfg.MaxEquipmentUpgradeLevel, "| 成功率", JSON.stringify(cfg.UpgradeSuccessChances));
  console.log("符文槽解锁", JSON.stringify(cfg.RuneSlotUnlockLevels), "| 符文上限", cfg.MaxRuneLevel);
  console.log("难度档", cfg.DifficultyTiers.length, "档：", cfg.DifficultyTiers.map((t) => `D${t.Difficulty} ${t.EnemyHealthMultiplier}x/${t.EnemyDamageMultiplier}x exp${t.ExpMultiplier}`).join(" · "));
  console.log("敌人成长 hp/dmg:", JSON.stringify(out.config.growth));
  console.log("巅峰", cfg.ParagonStats.length, "条 |", "knots", JSON.stringify(cfg.ParagonMobsToLevelKnots));
  console.log("\n== 专精行候选数（真源） =="); console.log(JSON.stringify(rows));
  console.log("天赋", talents.length, "条，LockedInDemo", out.talentLocked);
  console.log("\n== effect 类 ==", out.classCount, "个");
  console.log("\n== 仆从 ==", JSON.stringify(out.slaves));
}
