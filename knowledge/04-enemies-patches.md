# 敌人、地图与补丁记录

> 数据版本：游戏 1.2.0（2026-12-31）；2026-12-31 补丁；构建 27797180。本文件由 `node tools/build-kb.mjs` 从 `truth/` 与 `engine/data.js` 生成，请勿手改。

## 1. 读法：三份 truth 与引擎里的两套预设

- **敌人基数**（`truth/enemies.json`）：80 条 SO `Enemy.json` 记录，字段 `pathid` / `hpBase` / `damageBase` / `level` / `xp` / `abilities`；`hpBase`、`damageBase` 是 1 级基数。
- **首领槽位**（`truth/bosses.json`）：65 行，记录地图—首领槽位—prefab—敌人 pathid—1 级基数—世界首领难度倍率；同一张地图可以出现多行（按 SO 槽位如实保留）。
- **地图结构**（`truth/maps.json`）：83 张地图的类型分布、波次、试玩边界、章节骨架、世界首领倍率与时间窗。
- **引擎预设**（`D.ENEMIES`）：**不是敌人全表**，而是伤害计算与对照使用的 7 条预设敌人模板；`D.ENCOUNTERS` 另提供 5 条遭遇场景预设（单个小怪、精英怪、区域首领、群怪 6 只、木桩），用于生命/状态覆盖率模拟。

### 引擎预设 `D.ENEMIES`（7 条）

| id | 名称 | 生命 | 精英 | 数量 | 口径说明 |
| --- | --- | --- | --- | --- | --- |
| mob | 普通怪群 (L70) | 55000 | 否 | 6 | 成堆小怪，AOE 收益最高 |
| elite | 精英怪 (L70) | 165000 | 是 | 1 | 真源 EliteHealthMultiplier=3.0，与 55000×3 吻合（证据：逆向 SO 直出） |
| boss | 区域首领 (L70) | 2399220 | 是 | 1 | 远古橡木树精 BigTreant：新版 Enemy.json pathid 69356 BaseMaxHealth=6000（SO 直出），× Lv70 系数 399.87 = 2,399,220。身份与血量来自 truth/map-enemies.json 的 CorruptForest7 首领槽位，数值与 truth/bosses.json、truth/enemies.json 对拍。证据等级：逆向 SO 直出 |
| world_hydra | 世界首领 · 许德拉 | 35988300 | 是 | 1 | 2026-12-31 补丁世界首领（普通难度）。= 150,000 × 399.87（Lv70 系数）× 0.6（MapData 生命倍率 0.6/3.6/24）。新版 Enemy.json pathid 69337，Abilities 反查确认 WorldBossHydra；证据等级：基数、等级系数、难度系数均来自真源（claims E03） |
| world | 世界首领 · 南瓜王 | 59980500 | 是 | 1 | 过往世界首领回放（普通难度）。新版真源 = 150,000 × 399.87（Lv70 系数）× 1.0（2026-12-31 MapData 生命倍率 1/6/40）。基数 150,000 是 SO 直出（新版 Enemy.json pid69353，Abilities 反查 WorldBossPumpkin）。证据等级：基数与难度系数均逆向 SO 直出（claims E06） |
| world_leviathan | 世界首领 · 深渊利维坦 | 65978550 | 是 | 1 | 过往世界首领回放（普通难度）。新版真源 = 150,000 × 399.87 × 1.1（2026-12-31 MapData 生命倍率 1.1/6.6/44）。基数 150,000 是 SO 直出（新版 Enemy.json pid69304，技能反查确认 WorldBossLeviathan）。证据等级：基数与难度系数均逆向 SO 直出（claims E06） |
| rift | 秘境首领 (高层) | 15994800 | 是 | 1 | = 40,000 × 399.87（Lv70 系数 = 1.12²⁹×1.08²⁰×1.06²⁰）≈ 16.0M；秘境出生时该值会被 MythicBossBaseHP 5000 覆盖，此处仅为无 run plan 兜底（G-08） |

## 2. 敌人基数表（`truth/enemies.json`，80 条）

- 等级字段当前取值：1（均为 1 级基数）；`hpBase` 范围 15–12,000,000；`damageBase` 范围 1–63；`xp` 范围 0–0。
- 敌人姓名不在 `truth/enemies.json` 中；身份通过 `truth/bosses.json` 的 `enemyPid` / prefab 与 `D.ENEMIES` 文案对应。

| pathid | hpBase | damageBase | level | xp | abilities |
| --- | --- | --- | --- | --- | --- |
| 68627 | 250 | 10 | 1 | 0 | DefiledKeepSuccubusSpear、DefiledKeepSuccubusHealMythic |
| 68628 | 250 | 10 | 1 | 0 | DefiledKeepSuccubusSpear、DefiledKeepSuccubusHeal |
| 68630 | 300 | 16 | 1 | 0 | EnemyBasicAttack |
| 68647 | 350 | 14 | 1 | 0 | EnemyBasicAttack |
| 68658 | 6400 | 26 | 1 | 0 | DefiledKeepReaperBasicAttack、DefiledKeepReaperStorm |
| 68659 | 6400 | 26 | 1 | 0 | DefiledKeepReaperBasicAttackMythic、DefiledKeepReaperStorm |
| 68689 | 6000 | 36 | 1 | 0 | EnemyBasicAttack、DefiledKeepDragonSpew |
| 68690 | 6000 | 36 | 1 | 0 | EnemyBasicAttack、DefiledKeepDragonSpew |
| 68696 | 700 | 18 | 1 | 0 | EnemyBasicAttack |
| 68708 | 250 | 14 | 1 | 0 | EnemyBasicAttack、DefiledKeepScarabBurst |
| 69185 | 6000 | 30 | 1 | 0 | VolcanoDragonFireball、VolcanoDragonMeteor |
| 69302 | 130 | 12 | 1 | 0 | EnemyBasicAttack |
| 69303 | 6000 | 30 | 1 | 0 | EnemyBasicAttack、EnemyBigHealMythic |
| 69304 | 150000 | 21 | 1 | 0 | EnemyBasicAttack、WorldBossLeviathanShield、WorldBossLeviathanTeethSpikes |
| 69305 | 30 | 1 | 1 | 0 | EnemyBasicAttack |
| 69306 | 7000 | 26 | 1 | 0 | SnowhillFrostDragonMelee、SnowhillFrostDragonIcebolt |
| 69307 | 30 | 4 | 1 | 0 | EnemyBasicAttack |
| 69308 | 12000000 | 50 | 1 | 0 | EnemyDragonBreathe、EnemyBasicAttack |
| 69309 | 140 | 10 | 1 | 0 | ImpFireball |
| 69310 | 300 | 1 | 1 | 0 | EnemyBasicAttack |
| 69311 | 300 | 1 | 1 | 0 | EnemyBasicAttack |
| 69312 | 30 | 1 | 1 | 0 | EnemyBasicAttack |
| 69313 | 6000 | 36 | 1 | 0 | EnemyBasicAttack、BeachCrabBossRevive |
| 69314 | 300 | 18 | 1 | 0 | EnemyBasicAttack |
| 69315 | 350 | 18 | 1 | 0 | BeachSerpentSpit |
| 69316 | 7000 | 40 | 1 | 0 | EnemyBasicAttack、HobgoblinBloodFrenzy |
| 69317 | 300 | 15 | 1 | 0 | EnemyBasicAttackFrost |
| 69318 | 50 | 6 | 1 | 0 | EnemyBasicAttack |
| 69319 | 300 | 1 | 1 | 0 | EnemyBasicAttack |
| 69320 | 500 | 20 | 1 | 0 | EnemyBasicAttack、SnowhillRockElementalLightingAttk |
| 69321 | 40000 | 32 | 1 | 0 | EnemyBasicAttack、SnowhillIceHoundLightningAttk、SnowhillIceHoundCharge |
| 69322 | 50000 | 63 | 1 | 0 | ManticoraPoisonSting、EnemyBasicAttack |
| 69323 | 90 | 7 | 1 | 0 | EnemyShootArrow |
| 69324 | 50000 | 60 | 1 | 0 | WerewolfBasicAttackH、WerewolfHowlH |
| 69325 | 280 | 24 | 1 | 0 | EnemyBasicAttack |
| 69326 | 200 | 8 | 1 | 0 | EnemyBasicAttack |
| 69327 | 3200 | 18 | 1 | 0 | HarpyWindSpell |
| 69328 | 260 | 16 | 1 | 0 | RedForestGiantBoulderThrow、EnemyBigHeal |
| 69329 | 4000 | 25 | 1 | 0 | EnemyBasicAttack |
| 69330 | 120 | 13 | 1 | 0 | EnemyBasicAttack |
| 69331 | 160 | 15 | 1 | 0 | EnemyBasicAttack |
| 69332 | 160 | 12 | 1 | 0 | EnemyBasicAttack |
| 69333 | 50000 | 60 | 1 | 0 | SnowhillFrostDragonMelee、SnowhillFrostDragonIcebolt |
| 69334 | 900 | 20 | 1 | 0 | ElfMageFireBall |
| 69335 | 120 | 14 | 1 | 0 | WaspPoisonSpit |
| 69336 | 4000 | 24 | 1 | 0 | SpiderPoisonSpit |
| 69337 | 150000 | 21 | 1 | 0 | WorldBossHydraBite、WorldBossHydraVenomSpit |
| 69338 | 160 | 10 | 1 | 0 | EnemyBasicAttack |
| 69339 | 350 | 14 | 1 | 0 | SnowhillWhelpSpit |
| 69340 | 220 | 16 | 1 | 0 | EnemyBasicAttack |
| 69341 | 280 | 14 | 1 | 0 | EnemyBasicAttack |
| 69342 | 50 | 5 | 1 | 0 | EnemyBasicAttack |
| 69343 | 7500 | 32 | 1 | 0 | EnemyBasicAttack、BeachTurtleBossSpit |
| 69344 | 600 | 18 | 1 | 0 | EnemyBasicAttack、RaptorBleedAttack |
| 69345 | 6000 | 36 | 1 | 0 | EnemyBasicAttack、AirWarlordDamageUp |
| 69346 | 6500 | 36 | 1 | 0 | RedForestDragonBasicAttack、RedForestDragonEarthAbility、RedForestDragonDashAbility |
| 69347 | 40000 | 58 | 1 | 0 | HarpyWindSpell |
| 69348 | 15 | 3 | 1 | 0 | EnemyBasicAttack |
| 69349 | 6000 | 14 | 1 | 0 | ManticoraPoisonSting、EnemyBasicAttack |
| 69350 | 280 | 16 | 1 | 0 | EnemyBasicAttack |
| 69351 | 300 | 1 | 1 | 0 | EnemyBasicAttack |
| 69352 | 200 | 15 | 1 | 0 | EnemyBasicAttack、BeachSquidExplode |
| 69353 | 150000 | 21 | 1 | 0 | WorldBossPumpkinThrow |
| 69355 | 70 | 6 | 1 | 0 | EnemyBasicAttack |
| 69356 | 6000 | 30 | 1 | 0 | EnemyBasicAttack、EnemyBigHeal |
| 69357 | 900 | 21 | 1 | 0 | EnemyBasicAttack、EnemyHowl |
| 69358 | 300 | 10 | 1 | 0 | EnemyBasicAttack |
| 69359 | 100 | 11 | 1 | 0 | SpiderPoisonSpit |
| 69360 | 25 | 1 | 1 | 0 | EnemyBasicAttack |
| 69361 | 200 | 18 | 1 | 0 | EnemyBasicAttack |
| 69362 | 5700 | 20 | 1 | 0 | EnemyBasicAttack、SnowhillIceHoundLightningAttk、SnowhillIceHoundCharge |
| 69363 | 130 | 10 | 1 | 0 | FaeDragonArcaneBall |
| 69364 | 40000 | 55 | 1 | 0 | EnemyBasicAttack、RaptorBleedAttack |
| 69365 | 160 | 12 | 1 | 0 | EnemyBasicAttack |
| 69366 | 150 | 14 | 1 | 0 | EnemyBasicAttack |
| 69367 | 3000 | 30 | 1 | 0 | SeparmatBleedAttack |
| 69602 | 350 | 20 | 1 | 0 | EnemyBasicAttack |
| 69802 | 10000 | 35 | 1 | 0 | EnemyBasicAttack、VolcanoDemonLordWingSlam |
| 70185 | 200 | 15 | 1 | 0 | EnemyBasicAttack |
| 70240 | 200 | 18 | 1 | 0 | EnemyBasicAttackLongerRangeFIre |

## 3. 首领槽位（`truth/bosses.json`，65 行）

hpBase 是 1 级基数；实战血量 = hpBase × 等级系数（Lv70 = 399.87，见 truth/progression.json）× 地图/世界首领难度系数。同一地图可出现多行，按 SO 槽位如实保留。

| 地图 | mapPid | 地图类型 | 槽位 | prefab | enemyPid | hpBase | 世界难度倍率（普通/噩梦/地狱） |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Beach4 | 67884 | 普通战役 | BossEncounter | BeachTurtleBoss | 69343 | 7500 | — |
| Beach7 | 67887 | 普通战役 | BossEncounter | BeachCrabBoss | 69313 | 6000 | — |
| Beach7 | 67887 | 普通战役 | BossEncounter | BeachHermitCrab_BossMinion | 69326 | 200 | — |
| CorruptForest4 | 67891 | 普通战役 | BossEncounter | ForestSpiderKing | 69336 | 4000 | — |
| CorruptForest4 | 67891 | 普通战役 | BossEncounter | PoisonSpider | 69359 | 100 | — |
| CorruptForest4 | 67891 | 普通战役 | BossEncounter | PoisonSpider | 69359 | 100 | — |
| CorruptForest7 | 67894 | 普通战役 | BossEncounter | Stumplin | 69330 | 120 | — |
| CorruptForest7 | 67894 | 普通战役 | BossEncounter | BigTreant | 69356 | 6000 | — |
| DefiledKeep4 | 67898 | 普通战役 | BossEncounter | DefiledKeepReaper | 68658 | 6400 | — |
| DefiledKeep4 | 67898 | 普通战役 | BossEncounter | DefiledKeepAxemaster | 68630 | 300 | — |
| DefiledKeep7 | 67901 | 普通战役 | BossEncounter | DefiledKeepDragon | 68689 | 6000 | — |
| Desert4 | 67905 | 普通战役 | BossEncounter | DesertEagle | 69314 | 300 | — |
| Desert4 | 67905 | 普通战役 | BossEncounter | DesertHarpy | 69327 | 3200 | — |
| Desert7 | 67908 | 普通战役 | BossEncounter | DesertManticoraBoss | 69349 | 6000 | — |
| Desert7 | 67908 | 普通战役 | BossEncounter | DesertKoboldWarrior | 69358 | 300 | — |
| DesertHeroic | 67909 | 英雄试炼 | BossEncounter | DesertHarpyH | 69347 | 40000 | — |
| DesertHeroic | 67909 | 英雄试炼 | SecondBossEncounter | DesertManticoraBossH | 69322 | 50000 | — |
| DesertHeroic | 67909 | 英雄试炼 | SecondBossEncounter | DesertKoboldWarrior | 69358 | 300 | — |
| Dungeon4 | 67914 | 普通战役 | BossEncounter | DarkElfMage | 69334 | 900 | — |
| Dungeon4 | 67914 | 普通战役 | BossEncounter | GoblinWarrior | 69355 | 70 | — |
| DungeonL3 | 67917 | 普通战役 | BossEncounter | OrcWarrior | 69302 | 130 | — |
| DungeonL3 | 67917 | 普通战役 | BossEncounter | Ogre | 69329 | 4000 | — |
| Forest4 | 67924 | 普通战役 | BossEncounter | Raptor | 69344 | 600 | — |
| Forest7 | 67927 | 普通战役 | BossEncounter | Wolf | 69307 | 30 | — |
| Forest7 | 67927 | 普通战役 | BossEncounter | Werewolf | 69357 | 900 | — |
| ForestHeroic | 67928 | 英雄试炼 | BossEncounter | RaptorH | 69364 | 40000 | — |
| ForestHeroic | 67928 | 英雄试炼 | SecondBossEncounter | Wolf | 69307 | 30 | — |
| ForestHeroic | 67928 | 英雄试炼 | SecondBossEncounter | WerewolfH | 69324 | 50000 | — |
| MythicDungeon | 67930 | 大秘境 | BossEncounter | Dragon | 69308 | 12000000 | — |
| RedDesert4 | 67934 | 普通战役 | BossEncounter | RedDesertCrocodile | 69361 | 200 | — |
| RedDesert4 | 67934 | 普通战役 | BossEncounter | RedDesertCrocodile | 69361 | 200 | — |
| RedDesert4 | 67934 | 普通战役 | BossEncounter | RedDesertSerparmat | 69367 | 3000 | — |
| RedDesert7 | 67937 | 普通战役 | BossEncounter | RedDesertRockGolem | 69325 | 280 | — |
| RedDesert7 | 67937 | 普通战役 | BossEncounter | RedDesertRockGolem | 69325 | 280 | — |
| RedDesert7 | 67937 | 普通战役 | BossEncounter | RedDesertAirWarlord | 69345 | 6000 | — |
| RedForest4 | 67941 | 普通战役 | BossEncounter | RedForestHobgoblin | 69316 | 7000 | — |
| RedForest4 | 67941 | 普通战役 | BossEncounter | RedForestTiger | 69340 | 220 | — |
| RedForest7 | 67944 | 普通战役 | BossEncounter | RedForestDragon | 69346 | 6500 | — |
| SnowHill4 | 67948 | 普通战役 | BossEncounter | SnowHillIceHound | 69362 | 5700 | — |
| SnowHill4 | 67948 | 普通战役 | BossEncounter | SnowHillSlime | 69365 | 160 | — |
| SnowHill4 | 67948 | 普通战役 | BossEncounter | SnowHillSlime | 69365 | 160 | — |
| SnowHill7 | 67951 | 普通战役 | BossEncounter | SnowHillFrostDragon | 69306 | 7000 | — |
| SnowHill7 | 67951 | 普通战役 | BossEncounter | SnowHillWhelp | 69339 | 350 | — |
| SnowHill7 | 67951 | 普通战役 | BossEncounter | SnowHillWhelp | 69339 | 350 | — |
| SnowHillHeroic | 67952 | 英雄试炼 | BossEncounter | SnowHillIceHoundH | 69321 | 40000 | — |
| SnowHillHeroic | 67952 | 英雄试炼 | SecondBossEncounter | SnowHillFrostDragonH | 69333 | 50000 | — |
| SnowHillHeroic | 67952 | 英雄试炼 | SecondBossEncounter | SnowHillWhelp | 69339 | 350 | — |
| TreasureBarrens | 67955 | 藏宝图 | BossEncounter | TreasureForestDragon | 69305 | 30 | — |
| TreasureBarrens | 67955 | 藏宝图 | BossEncounter | TreasureBarrensDragonBoss | 69310 | 300 | — |
| TreasureBarrens | 67955 | 藏宝图 | BossEncounter | TreasureForestDragon2 | 69360 | 25 | — |
| TreasureForest | 67956 | 藏宝图 | BossEncounter | TreasureForestDragon | 69305 | 30 | — |
| TreasureForest | 67956 | 藏宝图 | BossEncounter | TreasureForestDragonBoss | 69351 | 300 | — |
| TreasureForest | 67956 | 藏宝图 | BossEncounter | TreasureForestDragon2 | 69360 | 25 | — |
| TreasureKeep | 67957 | 藏宝图 | BossEncounter | TreasureForestDragon | 69305 | 30 | — |
| TreasureKeep | 67957 | 藏宝图 | BossEncounter | TreasureKeepDragonBoss | 69319 | 300 | — |
| TreasureKeep | 67957 | 藏宝图 | BossEncounter | TreasureForestDragon2 | 69360 | 25 | — |
| TreasureVolcano | 67958 | 藏宝图 | BossEncounter | TreasureVolcanoShellbackBoss | 69311 | 300 | — |
| TreasureVolcano | 67958 | 藏宝图 | BossEncounter | TreasureVolcanoShellback | 69312 | 30 | — |
| Volcano4 | 67962 | 普通战役 | BossEncounter | VolcanoEmberBat | 70185 | 200 | — |
| Volcano4 | 67962 | 普通战役 | BossEncounter | VolcanoDragon | 69185 | 6000 | — |
| Volcano7 | 67965 | 普通战役 | BossEncounter | VolcanoCinderlash | 70240 | 200 | — |
| Volcano7 | 67965 | 普通战役 | BossEncounter | VolcanoDemonLord | 69802 | 10000 | — |
| WorldBossHydra | 67966 | 世界首领 | BossEncounter | WorldBossHydra | 69337 | 150000 | 0.6 / 3.6 / 24 |
| WorldBossLeviathan | 67967 | 世界首领 | BossEncounter | WorldBossLeviathan | 69304 | 150000 | 1.1 / 6.6 / 44 |
| WorldBossPumpkin | 67968 | 世界首领 | BossEncounter | WorldBossPumpkin | 69353 | 150000 | 1 / 6 / 40 |

来源：`truth/map-enemies.json（MapData 首领槽位 prefab → sharedassets0 → Enemy.json）+ truth/maps.json 世界首领生命倍率`。

## 4. 地图结构（`truth/maps.json`）

- 来源：`so_dump/MapData.json（83 条）`（83 张）；更新日期 2026-12-31。
- 试玩边界（`demo`）：试玩锁定 50；不可用 3；锁定且不可用 1；可玩 31。
- 波次分布（地图数）：1 波 ×1，4 波 ×1，5 波 ×4，6 波 ×4，7 波 ×1，8 波 ×4，10 波 ×56，12 波 ×9，22 波 ×3。
- 精英概率分布（地图数）：0% ×69，5% ×11，20% ×3。

### 地图类型（`byType`）

| 类型 | 地图数 | 波次 | 精英概率 | 有首领 | 有第二首领 |
| --- | --- | --- | --- | --- | --- |
| 0 · 普通战役 | 71 | 4 / 6 / 7 / 8 / 10 / 12 | 0% / 5% | 20 | 0 |
| 1 · 大秘境 | 1 | 10 | 0% | 1 | 0 |
| 2 · 训练场 | 1 | 1 | 0% | 1 | 0 |
| 3 · 藏宝图 | 4 | 5 | 0% | 4 | 0 |
| 4 · 世界首领 | 3 | 6 | 0% | 3 | 0 |
| 5 · 英雄试炼 | 3 | 22 | 20% | 3 | 3 |

### 世界首领（`worldBoss`）

| 地图 | pathid | 等级 | 波次 | 普通（hp / dmg） | 噩梦（hp / dmg） | 地狱（hp / dmg） | 活动窗口 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WorldBossHydra | 67966 | 70 | 6 | 0.6 / 0.14 | 3.6 / 0.175 | 24 / 0.31 | 2026-12-28 00:00 → 2027-01-15 09:00 |
| WorldBossLeviathan | 67967 | 70 | 6 | 1.1 / 0.396 | 6.6 / 0.495 | 44 / 0.885 | 2026-11-25 00:00 → 2026-12-15 09:00 |
| WorldBossPumpkin | 67968 | 70 | 6 | 1 / 0.36 | 6 / 0.45 | 40 / 0.6 | 2026-10-21 13:00 → 2026-11-15 09:00 |

### 章节（`chapters`）

| 章 | 地图组 | 等级区间 | 小首领 | 最终首领 |
| --- | --- | --- | --- | --- |
| 1 | Forest1–7 | 1–10 | Forest4（Lv7，10 波） | Forest7（Lv10，pathid 67927） |
| 2 | Dungeon1–7 | 11–19 | Dungeon4（Lv16，12 波） | DungeonL3（Lv19，pathid 67917） |
| 3 | CorruptForest1–7 | 20–28 | CorruptForest4（Lv25，12 波） | CorruptForest7（Lv28，pathid 67894） |
| 4 | Desert1–7 | 28–34 | Desert4（Lv32，12 波） | Desert7（Lv34，pathid 67908） |
| 5 | Beach1–7 | 34–40 | Beach4（Lv38，12 波） | Beach7（Lv40，pathid 67887） |
| 6 | RedDesert1–7 | 40–46 | RedDesert4（Lv44，12 波） | RedDesert7（Lv46，pathid 67937） |
| 7 | RedForest1–7 | 46–52 | RedForest4（Lv50，12 波） | RedForest7（Lv52，pathid 67944） |
| 8 | SnowHill1–7 | 52–58 | SnowHill4（Lv56，12 波） | SnowHill7（Lv58，pathid 67951） |
| 9 | DefiledKeep1–7 | 58–64 | DefiledKeep4（Lv62，12 波） | DefiledKeep7（Lv64，pathid 67901） |
| 10 | Volcano1–7 | 65–70 | Volcano4（Lv68，12 波） | Volcano7（Lv70，pathid 67965） |

### 生命口径

- 实战生命 = `hpBase × 等级系数（Lv70 = 399.87，见 truth/progression.json）× 地图/世界首领难度系数`；世界首领三档倍率逐条见上表，不要把世界首领倍率套到普通战役。
- 普通战役的噩梦/地狱全局倍率目前未收入 `truth/`，本页不生成全局难度表；精英生命 ×3 见 `truth/claims.json` 的 E02。
- `D.ENEMIES` 预设里 Lv70 口径（含普通难度世界首领）的生命值可直接当场景模板输入；秘境首领预设是兜底值，真实秘境出生时会被 `MythicBossBaseHP` 覆盖（见预设说明）。

## 5. 版本记录（`D.PATCHES`）

当前补丁与数据版本以版头及 `D.VERSION` 为准；以下为引擎内置的版本历史，仅作变更查看，不是维护操作说明（数据由 `truth/` 与生成器产出）。

### 2026-12-31 补丁（2026-12-31）

- SO 真源随 Steam buildid 27797180 重抽：新增精通账号系统、14 条 ItemData 和 7 张地图；角色面板伤害计算暂不纳入尚未证实注入点的账号级加成
- 世界首领许德拉上线：普通难度血量 150,000×399.87×0.6=35,988,300；南瓜王、利维坦倍率同步为新版 MapData（1/6/40、1.1/6.6/44），作为过往世界首领回放
- 新传奇典狱长之戒/远古·典狱长之戒按控制（眩晕/定身）与减速条件接入：控制 +70%/+100%、减速 +35%/+50%，与既有条件增伤同池加权；猎人毒牙/星界箭袋、术士炼狱盟约新增真实效果，已确定的数值与描述进入真源，未证实的触发行为不编造公式
- 修正多项手写旧接线：火元素寿命 12→15 秒（15 跳）；神射肩甲 +60%→新版 SO +170%，与狼之饥渴均改挂实际多重射击 h_multi。套装新版减伤只记录为承伤属性 takenDR，本伤害引擎不消费，不能当作已计入输出
- 掉落池、英雄图（含 SnowHillHeroic）、烈焰光环与敌人/首领身份随新版 SO 重生成；旧指纹、旧 pathID 和旧 RNG 偏移只保留作历史证据

### 1.2.0（2026-12-01）

- 赛季 3：深渊利维坦世界首领（普通/噩梦/地狱难度，至 12-15）+ 4 件新传奇（每职业 1 件）+ 新仆从
- 新英雄图「塔赞荒漠」（精英 L70 波次 + 沙暴鹰后与恐惧沙曼提科拉 2 BOSS），取代王者之林
- 魔方新增附魔（48 小时长时增益，占战斗/辅助药水位）：狩猎 +70% 精英与 BOSS 伤害、威能 +80% 强力攻击伤害、猛击 +35% 攻速、洞察 +40% 经验、财富 +50% 金币、发现 +50% 物品掉落
- 魔方新配方：3 件远古神圣合成 1 件远古神圣；符文套装转化 9→6 件；转化金币 10 万→8 万 / 20 万→15 万 / 50 万→45 万
- 神器：火山口印戒（烈焰斩暴击 +200% 伤害）、烬心束带（触发率 60%、地面燃烧 3 秒、每秒 75% 该次暴击伤害）、碎霜护手（冰霜新星叠碎霜，目标受冰霜伤 +25%/3s）、雷印手套（神圣法球暴击必挂易伤）、神射肩甲（多重射击中轴线 +60%）
- 战士：火山之怒 2 件强力攻击 +100%→+50%；4 件灼烧目标 +100%→+250% 更多伤害；6 件怒气护盾暴伤 +50%→+250%；山岳之重 4 件裂地击 CD -0.8s→-1s；6 件碎骨暴伤 +250%→+350%；熔岩之力强力加成改独立乘区（+25%，每级 +4.67%）
- 猎人：星界箭袋 6 件每第 3 次多重射击发射星界箭矢（暴击伤害 3 倍→4 倍）；毒伤重复施加改取最强一次
- 法师：冰陨浩劫 6 件冰陨石 2 倍→2.5 倍伤害；秘法冰霜新星施加碎霜
- 武僧：九天轮 6 件神圣法球爆发 300%→450% 武器伤害并施加[恍惚]；天穹汇聚 4 件引导减伤 25%→35%、6 件每脉冲耗蓝 65→30、每 1% 剩余法力伤害 +2%→+4%；玉脉 6 件气功弹 +400%→+550% 伤害
- 狂暴：闪电暴击 50% 几率叠 1 层静电，或 50% 几率消耗 1 层引落落雷（造成该次暴击伤害 300% 的闪电伤害）
- 旋风：引导类技能每跳可获得 1 层清算

### 1.1.11a（2026-11-12）

- 修复材料/统计页签与祖母之弓描述

### 1.1.11（2026-11-12）

- 蓄势待发 +30%→+80%
- 横扫基础 50%→70%，每级 2.5%→3%
- 出血重做：每点 +10% 流血伤害
- 毒伤每跳 75%→100%
- 新增 7 套符文、8 件传奇、3 件神圣
- 仆从强化：+5 技能等级（48 小时）

### 1.1.0（2026-10-29）

- 世界首领系统
- 仆从养成
- 护体真气重做：每 3 秒 500% 法力护盾
- 破绽连击：5 层破绽→易伤

### 1.0.3（2026-10-15）

- 12 件传奇与黑雾版本
- 符文套装掉率提升
- 优秀→稀有符文转化率 100%

### 1.0.2b（2026-10-13）

- 减伤与元素抗性上限 90%
- 冷却缩减上限 85%→80%

## 6. 数据来源与边界

- 敌人、首领槽位、地图结构分别来自 `truth/enemies.json`、`truth/bosses.json`、`truth/maps.json`（由 `tools/build-maps.mjs` / 逆向流水线生成）；引擎预设见 `engine/data.js` 的 `D.ENEMIES` / `D.ENCOUNTERS`。
- 身份/数值证据见 `truth/claims.json`（E02、E03、E06 等）；未决项见 `05-evidence-gaps.md` 与 `truth/unresolved.json`。
