# 新版本机制影响评估（2026-12-31 重导）

> 任务：游戏 2026-12-31 更新（`GameAssembly.dll` SHA-256 `ac597e35…`，metadata `32e91fd7…`；1.0.5 旧构建 `a70ffe4a…`）后，识别影响伤害/受击/属性账本的新事实，映射到本内核的伤害链阶段与落区，刷新 `docs/02`、`docs/03`。真源：Reverse `docs/07 §8C`、`docs/08 §17.1–17.7`、`docs/02` StatType 表、`docs/04 §6.2.4/§6.2.7`、新 `data/so_dump`（与 `%TEMP%\data_105\so_dump` 旧导出的语义 diff）、`dump.cs` 签名；Probe 侧 `docs/requests/probe-newbuild-reanchor.md`、`docs/recon/observation-capability.md`。参考仓只读；本评估不改 kernel / docs/01（RVA 回填归 task-16），临时脚本与输出在 `.audit/register/`（`newver-probe*.mjs`、`semdiff.mjs`、`dump-scan.mjs`）。
>
> **状态更新（2026-12-31 11:45）**：文中“新构建无任何实机归档 / Probe NOT READY”的评估时点已过——新构建归档 `20261231T032021032Z_Sorcerer-70` 已落盘，`wl` 对拍 31 组/41 轮通过（`docs/recon/newbuild-readout-validation.md`）；但该档未出现 Mastery/DivineRing4/Hydra/DOT 样本，U-035/U-036/U-037/U-040/U-041 的实机数值证据仍缺，评估结论（机制未闭合）不变。

## 1. 口径与边界

| 项 | 说明 |
|---|---|
| 对比基准 | 旧 = 1.0.5 导出（`%TEMP%\data_105\so_dump`，140 条 `AbilityData`）；新 = 2026-12-31 重导（`C:\Code\Deskrawl-Reverse\data\so_dump`，146 条） |
| 方法 | 静态：Reverse 文档 + 新旧 SO 按 `_name` 对齐的语义 diff（剥离 Obscured 元数据、`_pathid/_file`/引用 pathID、`Icon` 等噪声；脚本 `.audit/register/semdiff.mjs`）+ `dump.cs` 签名扫描 + kernel 现有源码/规格核对；**未**做新构建实机（见 §2）。数据生成物以落盘时状态为准：`tools/gen-data.mjs` 与 `kernel/data/generated/*` 已于 09:11:46 按新 `AbilityData` 重生成（§2 第 3 条） |
| 噪声澄清 | 本次重导重排了全部 pathID 并重生成 Obscured hash/`hiddenValue`/`cryptoKey`；`RuneData`/`ItemData`/`GemData` 等大量「changed」实为新字段或缺省字段变化，不是数值改动；`Enemy` 按索引对齐会错位，必须按 `_name`/条目身份比 |
| 未验证 | 新构建**无任何实机归档**：Probe 0.1.0（`50ee43f`）在新版启动即 `NOT READY`——`Character` HP 字段名已由 `<nei>/<nej>/<nel>` 改为 `<nku>/<nkv>/<nkx>`（偏移 `0x118/0x120/0x130` 不变），9 个 native observation 钩子全部 not found，内嵌 `truth/memory-map.json` 仍绑旧 SHA `A70FFE4A…`；BepInEx interop 已更新但 Probe 未重锚；`config\DeskrawlProbe` 下最新归档 `20261230T102811751Z_Monk-70` 仍是 1.0.5 构建。重锚请求见 `docs/requests/probe-newbuild-reanchor.md`；Probe 观测能力（`ObservationRecorder`/`observations`）源码已实现但实机不可用，见 `docs/recon/observation-capability.md` → **U-038** |

## 2. 结论摘要

1. **已闭合的伤害链公式（`wl.js`、`children.js`）没有发现数值口径变化**：新版本改动集中在「账号级属性加成（Mastery）」「新条件伤害效果（DivineRing4）」「新状态/新 Boss（Hydra）」「符文/技能数值与范围」「新效果类字段」；旧 `AbilityData` 中除 4 条数值外未见公式字段变化，旧 125 条 `StatusEffectData` 零语义变化，`TalentEffects`/`TalentData` 零变化。
2. **新系统通过三条"入口"影响现有链**：① 若 Mastery 加成进入 `baf(boh)`/Player 七字典 → 现有一切 `stat` 读取点漂移（`bpy` 33/34/61、`bos` 22、`vm` 23–28/65、`bpv` 32 等、`bqe` 的 `s`=64）；② 符文 4 件套新增 `Stat64` 减伤 → 数据输入直接进 `bqe` 的 `s` 步（公式不变，U-010 同源的属性注入路径）；③ `EquipmentEffect_DivineRing4.cer(Player)` 注册的条件增伤 → 属于条件伤害/独立乘区（新落区，U-036）。①的注入点**未闭合**，不能当成"已进链"。
3. **数据生成物已按新 SO 重生成（评估期间更新）**：落盘时 `kernel/data/generated/abilities.json._source` 指新 `AbilityData`（sha256 `41c091a9…`、146 条、879932 B），`counts`：`abilities 146 / top_level_effects 172 / effect_nodes 280 / damage_effects 110 / managed_items 280`；新技能 6 条与 4 条改值已入（抽查 `FireElementalMeteor` `attack_scaling{16,0.5}`、`WorldBossHydraVenomSpit` 存在）；`_unresolved.json` 资产引用未解析 325 条。残余：`docs/data/README.md`（12-30 18:11 版）仍是旧统计口径（314 条、未含新条目），新生成物尚未对拍（依赖 U-038）→ **U-042**。
4. **对拍被版本口径阻塞**：现有归档与新构建不可比（U-038）；`replay-wl.mjs` 只能覆盖 1.0.5 旧档；新增的 Mastery / DivineRing4 / Hydra / 新数值在重锚前无法实机校验。
5. **常量地址整簇平移**，值未变；数值实现不受影响，kernel 注释中的旧 RVA/旧文件偏移需随 task-16 清理 → **U-039**。

## 3. SO 语义 diff 结果（旧 1.0.5 → 新 2026-12-31）

| 数据集 | 条数 旧→新 | 语义新增 | 语义变更（数值/字段） | 对伤害层影响 |
|---|---|---|---|---|
| `AbilityData` | 140→146 | 6：`DefiledKeepReaperBasicAttackMythic`、`WorldBossHydraBite`、`WorldBossHydraFrenzyBite`、`WorldBossHydraToxicBreath`、`WorldBossHydraVenomSpit`、`SlaveHydraMireMiasma` | 4：`FireElementalMeteor` AttackScaling Base 4→**16**、PerLevel 0.15→**0.5**；`FireElementalPyroblast` Base 3→**9**、PerLevel 0.1→**0.3**；`HunterSetRune3_VenomBurst` Base 4.2→**8.8**、SplashRadius 1.7→**2.7**；`SorcererSpecial2` Lifetime 12→**15** | D-01/D-07 数据；生成物已重生成并含新条目/新值（U-042 残余：README 口径/未对拍） |
| `EquipmentEffects` | 157→164 | 7：`DivineRing4_ControlDamage`、`AncientDivineRing4_ControlDamage`、`DivineHelm4_XPGain`、`AncientDivineHelm4_XPGain`、`HunterSetRune1_Effect6_CritDamage`、`HunterSetRune3_Effect4_Damage`、`SorcererSetRune1_Effect2_Damage` | 5：`HunterSetRune3_Effect6` ProcChance 0.5→0.9；`HunterSetRune5_Effect4` Modifier 1→2.6；`HunterSetRune5_Effect6` GuaranteedCritBonusMultiplier 4→7.2；`SorcererSetRune2_Pierce` 覆盖的 `SpawnProjectile` HitAllInRadius false→true、AttackScaling 1.15+0.035/级→**8+0.25/级**；`LegendaryShoulder8_CenterDamage` DamageBonus 0.6→**1.7** | 新效果类/新条件 → U-036、U-040、U-041；数值 → U-042（待重生成/对拍） |
| `RuneSetData` | 20→20 | — | 5 套：`HunterSetRune1` 4 件 +`Stat64:+0.24`、6 件 Effects +`HunterSetRune1_Effect6_CritDamage`；`HunterSetRune3` 4 件 +`Stat64:+0.24`、Effects 2→3（+`Effect4_Damage`）；`HunterSetRune5` 4 件 +`Stat64:+0.24`；`SorcererSetRune1` 4 件 +`Stat64:+0.25`、Effects 1→2（+`Effect2_Damage`）；`SorcererSetRune2` 4 件 +`Stat64:+0.30` | 减伤进 bqe `s`（D-17）；新效果见 U-040/U-041 |
| `StatusEffectData` | 125→128 | 3：`SlaveHydraMireMiasma`(68191)、`WorldBossHydraDialogue`(68222)、`WorldBossHydraVenom`(68223) | 旧 125 条零变化 | D-13/D-14/D-16/D-27 → U-037（详见下表） |
| `Enemy` | 76→80 | 4 条 `_name=""`：pathID 69602 / 69802 / 70185 / 70240；Lv1、`EncounterType=0`、`IsEncounterBoss=false`；HP/Dmg = 350/20、10000/35、200/15、200/18；技能 `EnemyBasicAttack`、`+VolcanoDemonLordWingSlam`、`EnemyBasicAttack`、`EnemyBasicAttackLongerRangeFIre` | 旧条目按索引对齐的「changed」是插入错位噪声 | 不改变公式；新增的 4 个普通敌人可作为 `Enemy` 施法者/受击样本（U-002/U-032 的运行时来源）；多头蛇 Boss 本体在 `SlaveData.WorldBossHydra`，不在 `Enemy` 列表 |
| `RuneData` | 241→241 | — | 仅新增字段 `NoLevelRequirement:false`（值不变） | 无 |
| `ItemData` | 406→417 | 11：`DivineRing4`、`AncientDivineRing4`、`DivineHelm4`、`AncientDivineHelm4`、`DivineBack4`、`WorldBossToken`、`Rein_WorldBossHydra`、`WorldBossHydraChest1Normal/Nightmare/Inferno`、`LeaderboardReward4` | 旧 406 条仅新增 `NoLevelRequirement:false` | 新装备入口（U-036） |
| `TalentEffects` / `TalentData` | 166 / 187 | — | 零语义变化 | 无 |
| `MapData` / `SlaveData` | 81→83 / 69→70 | `SnowHillHeroic`、`WorldBossHydra`（Map）；`WorldBossHydra`（Slave，Species 1/Rarity 3，`ExcludeFromMastery=false`；地图 `MapType 4`、`EnemyMin/MaxLevel 70`、`WorldBossNormalHealthMultiplier 0.60`、`WorldBossNormalDamageMultiplier 0.14` 等） | 旧条目仅新增 `Icon` 字段 | Boss 数值输入（难度乘数）→ 归 U-037 备注；不改变公式 |
| `GameConfig` | — | `Mastery`（`[0]` 与 `[1]` 同值，见下表）；`CubeRecipes` 11→14、各配方 `OutputCount=1` | `LootConfig` 神话 Boss 权重微调（非伤害） | Mastery → U-035 |
| `GemData`、`AffixRollTable`、`ItemizationConfig`、`HealthPotionConfig`、`RecipeData`、`QuestData` 等 | — | — | 仅新增字段或零变化 | 无 |

### 3.1 新状态（`StatusEffectData`）字段实测

| 状态（pathID） | 行为 | 关键字段 | 备注 |
|---|---|---|---|
| `SlaveHydraMireMiasma`（68191） | `StatModifierBehavior` | `Modifiers=[{Stat:27(DamagePoison), Type:0, Value:{Base:0.96, PerLevel:0.096}}]`；Duration 6/0，TickRate 0，Stackable false，MaxStacks 1；描述「毒素伤害 +{value}，持续 {duration}」 | 挂到玩家还是 Boss 自增、是增伤还是承伤，需实机/反汇编确认（U-037） |
| `WorldBossHydraDialogue`（68222） | `ImmuneBehavior` + `DialogueBehavior`（StartDelay 3.5、DialogueKey `Dialogue.WorldBossHydra`） | Duration 9.5；Stackable false；MaxStacks 1；TickRate 0 | 免疫读 `bpm` 的 `byte[Ctrl+0x6B]`（写入者 U-021）；Dialogue 无伤害语义 |
| `WorldBossHydraVenom`（68223） | `DamageOverTimeBehavior` | `DamagePerTick:0.06`、`DamageType:4(Poison)`、`CanCrit:false`、`ReapplyMode:2`；Stackable true，MaxStacks 9；Duration 6，TickRate 1 | 新 DOT 样本：9 层/6 秒/每秒 1 跳/6%；ReapplyMode 2 语义未闭合 → U-022/U-037 |

### 3.2 新技能 / 新效果字段实测

| 条目 | 类型与关键值 | 落区候选 |
|---|---|---|
| `WorldBossHydraBite` | DamageEffect：AttackScaling Base 0.36 / PerLevel 0；DamageType 0(Physical)；CanCrit true；IsDirect true | D-01 数据（U-042） |
| `WorldBossHydraFrenzyBite` | Base 0.21 / 0；type 0；crit true；direct true | 同上 |
| `WorldBossHydraToxicBreath` | Base 0.32 / 0；DamageType 4(Poison)；crit true；direct true | 同上 |
| `WorldBossHydraVenomSpit` | Base 0.40 / 0；DamageType 4；crit true；direct true；4 个 managedRefs | 同上 |
| `DefiledKeepReaperBasicAttackMythic` | Base 1.0 / 0；type 0；crit true；direct true | 同上 |
| `SlaveHydraMireMiasma`（技能） | `ApplyStatusEffectEffect` → `StatusEffect` 68191，Chance 1，Stacks 1，AbilityName "Mire Miasma" | 效果类 E-02（施加状态；U-041 家族） |
| `DivineRing4_ControlDamage` / `AncientDivineRing4_ControlDamage` | `EquipmentEffect_DivineRing4`：ControlledBonus **0.70** / **1.0**；SlowedBonus **0.35** / **0.5**（UI 模板 `{damage}` / `{slowedDamage}`；按 docs/07 §8C：眩晕/定身 → ControlledBonus，减速 → SlowedBonus） | 条件伤害/独立乘区（D-30；U-036） |
| `DivineHelm4_XPGain` / `AncientDivineHelm4_XPGain` | `EquipmentEffect_StatModifier`：Stat 41(XPGain) +2 / +3 | 经验，非 L1 伤害（不立项） |
| `HunterSetRune1_Effect6_CritDamage` | `AbilityModifier{Tag:14, Ability:null, Stat:23(CritDamage), Modifier:2.8, MultiplyManaCost:false}` | 暴击乘区/标签条件词条（U-041） |
| `HunterSetRune3_Effect4_Damage` | `ConditionalDamage{Condition:5(SpecificStatus), Status:68178 HunterPoison, DamageType:4, BonusDamage:2.4, BaseBonusDamage:0, Multiplicative:true, DamagePerNegativeStatus:0}` | 条件池 + 新 `Multiplicative` 标志（D-32；U-040） |
| `SorcererSetRune1_Effect2_Damage` | `DamagePerActiveSummon{SummoningAbility:67489 SorcererSpecial2, DamagePerSummon:1}` | 新效果类（U-041） |
| `SorcererSetRune2_Pierce` | 覆盖 `SpawnProjectile`：HitAllInRadius true、AttackScaling Base 8、PerLevel 0.25 | 多目标/范围 + 数值（U-041/U-042） |
| `LegendaryShoulder8_CenterDamage` | `AbilityCenterDamage{Ability:67461 HunterHeavyAttack2, HalfAngle:5}`，DamageBonus 0.6→1.7 | `por/gcr` 角度锥候选（旧有字段、旧数据未落，U-010） |
| `HunterSetRune3_Effect6` | `AbilityTriggerAbility`：ProcChance 0.5→0.9（Tracked 67456 HunterBasicAttack1、Triggered 5725 VenomBurst） | 触发概率数值（U-042） |

### 3.3 `GameConfig.Mastery` 实测（SO 原值）

- `PointsPerBonus=10`，`BonusesPerMajor=10`。**小加成 16 条**：`{42:0.02}`、`{23:0.05}`、`{51:0.01}`、`{24:0.05}`、`{52:0.01}`、`{25:0.05}`、`{53:0.01}`、`{33:0.05}`、`{26:0.05}`、`{54:0.01}`、`{27:0.05}`、`{49:0.01}`、`{18:1}`、`{28:0.05}`、`{55:0.01}`、`{48:0.05}`。
- **大加成 7 条**：`{57:0.05}`、`{56:0.05}`、`{22:0.03}`、`{34:0.15}`、`{61:0.15}`、`{64:0.04}`、`{32:0.15}`。
- 按 Reverse `docs/02` StatType 表逐项对应见 §4 表首行；里程碑与来源计数（`MinionStars`/`MapClears`/`FishCatches`/`MythicTiers`/`WorldBossClears`/`ItemGoals`/`UpgradeSlots`/`EnlightenTiers`）只影响点数获取，不进伤害链。
- `MasteryState`（`counts`/`collected`/`claimed`）挂 `SavedStash@+0x60`、`CloudClient.mastery@+0xA0`；`dump.cs` 中 `Mastery*` 类型只被 `CloudClient`/`AuthoritativeState`/`GameConfig`/`SavedStash`/`SlaveData.ExcludeFromMastery`/`ii`（MasteryManager）/UI 类引用，**未见 `Player`/`Character` 字段引用**；`ii.eme()→Dictionary<StatType,double>@0x4F3C30`、`ii.emd(int)→MasteryBonus@0x4F39E0` 是候选聚合/查表入口（dump 无方法体，不能据此判定无调用）。

## 4. 新机制 → 阶段 → 落区 → 是否阻塞

| 机制 / 变更 | 阶段（02 编号） | 内核落点（现状 / 候选） | 是否阻塞新构建验收 | 证据 / U |
|---|---|---|---|---|
| **Mastery 精通**：16 小加成 → `42 MaxHealthPercent +2%`、`23–28 六系元素伤 +5%`、`33 BasicAttackDamage +5%`、`48 ThornsDamagePercent +5%`、`49/51–55 六系减伤 +1%`（不含 50 GemSlots）、`18 Capacity +1`；7 大加成 → `57 移速% +5%`、`56 治疗 +5%`、`22 闪避 +3%`、`34 强攻 +15%`、`61 特殊技能 +15%`、`64 全减伤 +4%`、`32 对精英 +15%` | 属性账本（D-25）；若独立乘区则新阶段 | 现有模块无 Mastery 注入；候选 `ii.eme()` → 入 Player 七字典/聚合，或入战前一次性加进 `Character`，或独立乘区；未定 | **是**（账号含精通时全部 `baf(boh)` 读数漂移） | U-035；Reverse docs/08 §17.4/§17.7；SO `GameConfig.Mastery`；dump.cs `MasteryConfig`/`ii`/`MasteryState` |
| **DivineRing4 / AncientDivineRing4 条件增伤**：`EquipmentEffect_DivineRing4 : EquipmentEffectBehavior`（`ControlledBonus@+0x18`、`SlowedBonus@+0x1C`；`cer(Player)@0x79E080 Slot 4` 施加、`ces(Player)@0x437C50 Slot 5` 基类空、`ceu()@0x79DC20` 描述） | 条件伤害 / 独立乘区（D-30；D-06 家族） | 无实现；候选：`cer` 把条目注册进 `Player+0x368` 条件池（现有 `ConditionalDamage` 加算路径）或 `+0x358` 列表/`pow(+0x390)` 独立乘区；公式（加算/乘算、是否仅直击、是否受暴击、与易伤 1.3 关系）未知 | **是**（装备该戒指） | U-036；SO EquipmentEffects；dump.cs:383948 起 `EquipmentEffect_DivineRing4`；docs/08 §17.4；docs/07 §8C |
| **Hydra 新状态组**：`SlaveHydraMireMiasma`（StatModifier Stat27 +96%/+9.6%/级）、`WorldBossHydraDialogue`（Immune + Dialogue）、`WorldBossHydraVenom`（DOT 0.06/type4/9 层/6s/1tick） | 状态乘区（D-14/D-16）、免疫门（D-13 `bpm`）、DOT（D-27） | 骨架已有（`blg/blf/bll` 循环、`bpm` 读 `+0x6B`、DOT 入口经 `0xea80`）；缺：Stat27 挂在谁/进哪段、Immune 写 `+0x6B` 点、DOT 公式/层数/ReapplyMode（U-012/U-021/U-022 同源） | **是**（多头蛇 Boss 回放） | U-037（+U-012/U-021/U-022）；SO StatusEffectData 68191/68222/68223；docs/07 §8C.2 |
| **符文 4 件套 `Stat64` 减伤**：Hunter1/3/5 各 +0.24、Sorcerer1 +0.25、Sorcerer2 +0.30 | 属性账本 → 防御四项（D-25 → D-17 `bqe` 的 `s=clamp01(f32(baf(0x40)))`） | 无需新逻辑：`bqe` 已消费 stat64；前提是符文套装 StatModifier 正确注入 Player 聚合（与 U-010 同源） | 否（公式不变；数据输入） | new-mechanics §3；02 D-17 |
| **HunterSetRune1_Effect6_CritDamage**：`AbilityModifier{Tag:14, Stat:23, Modifier:2.8}` | 暴击乘区/条件暴伤（D-04/D-06 家族） | 无实现；候选 `AbilityModifier` 按 Tag 匹配（Tag14 语义待核）加到暴伤段 | **是** | U-041 |
| **HunterSetRune3_Effect4_Damage**：`ConditionalDamage{Condition:5, Status:68178 HunterPoison, DamageType:4, BonusDamage:2.4, Multiplicative:true}` | 条件池（D-06 `bpv` 的 `pow` 段 / `+0x368`） | 无实现；`Multiplicative=true` 是新字段/新语义：是条件池内乘算还是独立乘区、与易伤/暴击次序未知 | **是** | U-040 |
| **SorcererSetRune1_Effect2_Damage**：`DamagePerActiveSummon{SorcererSpecial2 67489, 1/个}` | 新效果类 | 无实现 | **是** | U-041 |
| **SorcererSetRune2_Pierce**：HitAllInRadius true、800%+25%/级；**LegendaryShoulder8_CenterDamage** 0.6→1.7 | 目标选择/范围；角度锥（`gcr`/`por` 候选） | 无实现；`por(+0x370)` 表结构已见（U-010） | **是**（新数值） | U-041、U-010、U-042 |
| **技能数值改动**：`FireElementalMeteor` 1600%+50%/级、`FireElementalPyroblast` 900%+30%/级、`HunterSetRune3_VenomBurst` 880%+半径 2.7、`SorcererSpecial2` 持续 15s | D-01 数据（AttackScaling）| 公式不变；新 `abilities.json` 已含新值（抽查 `FireElementalMeteor` `{16,0.5}`） | 否（待新构建归档对拍） | U-042；SO AbilityData |
| **新技能 6 条**（Hydra 4 条直击 + `DefiledKeepReaperBasicAttackMythic` + `SlaveHydraMireMiasma` 施加状态） | D-01/D-07 数据；E-02 效果类 | 均为既有 `DamageEffect` / `ApplyStatusEffectEffect` 结构（无新字段）；已进新 `abilities.json`（146 条） | 否（待新构建归档对拍） | U-042 |
| **Enemy +4**（无名字普通怪） | D-13/D-20 施法者/受击 | 公式不变；可作新样本 | 否 | §3 |
| **常量簇地址平移 + 类/方法改名**（`bj→bk`、`gw→gx`、`ij→iq`、`fvh→fzh` 等） | 常量/RVA 注释 | 8 个值不变；kernel 注释仍旧址（§5） | 否（RVA 文档需回填） | U-039；docs/08 §17.1–17.3 |
| **新构建无实机归档 / Probe NOT READY** | 采集/对拍 | `replay-wl.mjs` 仅能覆盖 1.0.5 旧档；新机制无法校验 | **是**（全局阻塞） | U-038；`docs/requests/probe-newbuild-reanchor.md` |
| **数据生成物/文档口径** | 数据层 | `abilities.json` 已按新 SO 重生成（09:11:46，新 `_source`）；残余：`docs/data/README.md` 仍为旧统计、新生成物未对拍 | 否（数据已覆盖；文档/对拍待收口） | U-042 |
| `DivineHelm4/AncientDivineHelm4_XPGain`（stat41 +2/+3）、`CubeRecipes.OutputCount`、`LootConfig` 权重 | 非伤害 | L1 之外 | 否 | §3 |

## 5. 常量与地址映照（不改数值，只影响注释/RVA）

> Reverse `docs/08 §17.2`：按 IEEE-754 位模式在 `.rdata` 搜索，8 个值唯一命中且整簇平移；初/新 VA 与文件偏移如下（**1.1、0.3、0.8、0.85、0.9、1.3、50.0、100.0**）。kernel `math.js` 无地址引用；`children.js:104-105` 注释用的是**旧文件偏移**（`0x373c8c8=0.8`、`0x373c8d0=0.85`、`0x373c8d8=0.9`、`0x373c8f0=1.0`、`0x373cd50=+inf`），其中 `1.0` 与 `+inf` 不在 §17.2 的 8 值表内（新地址未列，U-039 不推测）；`children.js:178` 注释 `Character.boq @0x696cf0`；`wl.js` 注释内 1.0.5 RVA（`0x4a57b0`、`0x4a58dd` 等）同样需随 task-16 回填。**本轮不改 01/kernel。**

| 常量 | 值 | 1.0.5 VA | 新 VA（当期） | 新文件偏移 | 内核/规格引用处 |
|---|---|---|---|---|---|
| 命中浮动上界 | 1.1 | `0x18373C80C` | `0x183763B20` | `0x3762F20` | `children.js`/规格注释（浮动范围）；D-09 |
| 受伤阈值 | 0.3 | `0x18373C870` | `0x183763B88` | `0x3762F88` | `bpv` 阈值；D-06 |
| 健康阈值 | 0.8 | `0x18373C8C8` | `0x183763BE0` | `0x3762FE0` | `children.js:104`（旧偏移）；`bpv` 29/30 阈值 |
| 属性封顶 | 0.85 | `0x18373C8D0` | `0x183763BE8` | `0x3762FE8` | `children.js:104`（旧偏移）；`bad` 表（4/22/37） |
| 命中浮动下界 | 0.9 | `0x18373C8D8` | `0x183763BF0` | `0x3762FF0` | `children.js:104`（旧偏移）；D-09 |
| 易伤乘区 | 1.3 | `0x18373C908` | `0x183763C20` | `0x3763020` | `character-bqa` 受击步骤 5；D-15 |
| 护甲分母 | 50.0 | `0x18373C9D0` | `0x183763CE8` | `0x37630E8` | `bqd`；D-17 |
| 主属性分母 | 100.0 | `0x18373C9E8` | `0x183763D00` | `0x3763100` | `boi`/属性合成；D-25（U-030） |

## 6. 未决 U 项（新增 U-035…U-042）与建议优先级

| 编号 | 标题 | 状态 | 优先级（建议） |
|---|---|---|---|
| U-035 | Mastery 精通加成是否进入战斗属性聚合 / 注入点 | open | **P0**（新版本头号未决；若进 `baf(boh)` 影响全部 stat 读取点） |
| U-036 | DivineRing4 / AncientDivineRing4 条件增伤（Controlled/Slowed）的触发、落区与公式 | open | P1 |
| U-037 | Hydra 新状态组（Miasma/Dialogue/Venom）的层与乘区归属 | open | P1 |
| U-038 | 新版构建无实机归档：Probe 在新版 NOT READY，wl 对拍/子函数校验/observations 均被阻塞 | open | **P0**（阻塞所有新构建验收；`docs/recon/observation-capability.md` 已评估观测能力，实机不可用，须先重锚） |
| U-039 | 新构建常量/地址簇映照与 kernel/docs 旧 RVA 清理 | open | P2（不阻塞数值；task-16 回填） |
| U-040 | `ConditionalDamage.Multiplicative=true` 的结算语义（乘区归属） | open | P1（新符文核心增伤，与 U-036 同族） |
| U-041 | 新效果类/字段：`AbilityModifier` Tag=14（CritDamage）、`DamagePerActiveSummon`、`AbilityCenterDamage`、`AbilityEffectOverride` 的落区 | open | P2（E 待核区） |
| U-042 | 新 SO 生成物的回归校验与 `docs/data/README.md` 口径同步 | open | P2（生成物已重生成；残余为 README 统计/新条目说明与归档对拍） |

**建议执行顺序**：① 先做 U-038 的 Probe 重锚（lead 已写 `docs/requests/probe-newbuild-reanchor.md`；重锚后旧 1.0.5 对拍结论可延续，新构建才能采新归档；Probe 观测能力评估见 `docs/recon/observation-capability.md`）；② 并行做 U-035 的静态反汇编（`ii.eme/emd` 调用方、`baf/boh` 是否读 `ii` 表）；③ 再做 U-036/U-040（条件增伤/独立乘区，可共用一次 `Player.bpv`/`vq` 条件链反汇编与带戒指实机）；④ U-037（Hydra 回放前）；⑤ U-041、U-039（文档/RVA 回填，放 task-16）；U-042（README 口径同步与回归，随数据线）。

## 7. 遗留矛盾与口径澄清（报 lead / Reverse）

1. **Reverse `docs/08 §17.4` Mastery 文案与 SO/StatType 表不一致**：① 把 stat 48 同时写成「对易伤」和「荆棘%」——按 `docs/02` StatType，48=`ThornsDamagePercent`，对易伤是 40(`VulnerableDamage`)，不在 Mastery 池；② 写「减伤 `49..55:+1%`」——49–55 中 50=`GemSlots`（宝石槽数），不是减伤，SO 实际六系减伤为 `{49,51,52,53,54,55}`（毒/物/火/冰/雷/奥各 +1%）。本评估按 SO 原值与 StatType 表登记（U-035）。
2. **dump.cs 行数**：docs/08 §17 写 783,389 行；本机 `Get-Content` 计数为 652,431 行（差异可能是计数口径或文档笔误；不影响签名证据）。
3. **docs/08 §17.7 第 3 条** 称「新世界 Boss 多头蛇的具体难度系数未在 MapData 导出字段体现」；新导 `MapData.WorldBossHydra` 实际含 `WorldBossNormalHealthMultiplier 0.60`、`WorldBossNormalDamageMultiplier 0.14` 等字段（其余难度档/代币兑换仍需实机）。
4. **`docs/07 §8C.3` 的符文效果命名与 SO 条目**：正文写「HunterSetRune1_Effect3」「HunterSetRune3_Effect2」等旧名；SO 实际新条目为 `HunterSetRune1_Effect6_CritDamage`、`HunterSetRune3_Effect4_Damage`、`SorcererSetRune1_Effect2_Damage`，且 `HunterSetRune1_Effect6_Rearm`、`HunterSetRune3_Effect4_TickSpeed` 等旧件名与 `docs/07` 表述不完全对应，以 SO 为准。
5. **旧约束未变**：`docs/03` 现有遗留矛盾（character-bqa §10 的 U-014 标注、wl-children §9 旧 U 编号）仍成立，不在本轮处理。
