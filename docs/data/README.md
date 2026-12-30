# 数据层：来源、字段落点与方案建议

> 状态：侦察记录（指针 + 建议）。内容以真源为准；本文不复制 SO 数值，样例值仅用于辨认结构。
> 真源：`C:\Code\Deskrawl-Reverse`（只读参考仓）、`C:\Code\DeskrawlProbe`、`C:\Code\deskrawl-calc`、游戏目录 readout 归档。

## 1. 来源地图与关键指针

| 来源 | 位置 | 用途 | 读取方式 / 备注 |
|---|---|---|---|
| SO 导出 | `C:\Code\Deskrawl-Reverse\data\so_dump\*.json` | 内核数据层的主数据 | 每文件一个顶层数组；`JSON.parse(fs.readFileSync(...))` 可直接读，无需 exec/反序列化 |
| 反编译类型表 | `C:\Code\Deskrawl-Reverse\data\schema\dump.cs`（约 12.4 MB） | 校验类/字段/枚举与偏移 | `// TypeDefIndex:` 标注；grep 字段名会跨多个类命中，须先定位 `public class ...` 区间再核对 |
| 其他 schema | `aliases.json`（约 1.4 MB）、`stringliteral.json`（约 3.1 MB）、`script.json`（约 412 KB） | 符号别名 / 字符串字面量 / 脚本元数据 | 仅按需查，不是常规数据入口 |
| 反编译文档 | `C:\Code\Deskrawl-Reverse\docs\00-索引.md`、`01-总体架构与SO清单.md`、`02`（StatType）、`03`（DamageType）、`05` | 枚举语义与 SO 表说明 | 01 的条数可能滞后于 `so_dump` 实际数组；以真源数组为准；数值与行为定义看 02/03/05 |
| readout 归档 | `...\Deskrawl\BepInEx\config\DeskrawlProbe\<archive>\`（如 `20261230T005441804Z_Sorcerer-70`） | 验收回归的运行时读数 | 归档直接放在 `DeskrawlProbe` 根下（该归档没有 `readout\` 子目录，AGENTS/SCHEMA 的路径表述以实际布局为准）。文件：`manifest.json`、`events.jsonl`、`native-operands.jsonl`、`snapshots.jsonl` |
| 旧引擎 | `C:\Code\deskrawl-calc\engine\bridge.mjs`、`engine/data.js`、`truth/*.json` | 语义对照 / 字段消费方式 | **只读参考**，不搬其乘区实现，也不搬手工数据表 |

### so_dump 文件清单

- 伤害链直接相关：`AbilityData.json`、`StatusEffectData.json`、`TalentData.json`、`TalentEffects.json`、`EquipmentEffects.json`、`RuneData.json`、`RuneSetData.json`、`ItemData.json`、`GemData.json`。
- 角色/敌人/全局参数：`HeroData.json`、`Enemy.json`、`SlaveData.json`、`GameConfig.json`、`ItemizationConfig.json`、`LootConfig.json`、`AffixRollTable.json`、`RecipeData.json`。
- 其余系统表（首切片通常不碰）：`MapData.json`、`TownData.json`、`QuestData.json`、`FishingMapData.json`、`LifeSkillNodeData.json`、`LifeSkillEffects.json`、`HealthPotionConfig.json`、`HealingPotionUpgradeData.json`。
- **没有** `AttackScaling*.json` 表，也没有对应 SO 文件：`AttackScaling` 只是 `DamageEffect` 的内联字段（见 §3）。在 Reverse `data` 目录按 `Attack|Scaling|ability` 搜文件名，只命中 `AbilityData.json`。

## 2. SO 表结构、引用关系与关键字段

### 2.1 序列化外形

- 记录公共键：`_name`（资产/脚本名，PascalCase，如 `SorcererStrongAttack3`）、`_pathid`（资产 pathID）、`_file`（导出批注），有引用类型的记录还带 `_managedRefs`。
- 引用两套：
  - **资产引用**：`{ "fileID": 0, "pathID": 1234 }` → 到目标表按 `_pathid` join。
  - **SerializeReference / managed 引用**：数组元素为 `{"__managed_ref_hash__": "<hex>"}` → 到**同一记录**的 `_managedRefs.__items__` 中找 `__hash__` 相同的对象。对象带 `__type__`、`__asm__`、`__hash__`、`__end__`。
- 混淆值：`ObscuredFloat` 等导出为对象，除 `hiddenValue`/`cryptoKey` 外已带解码后的 `value`（可直接用）；不要自行反混淆。`LeveledFloat` = `{ Base: ObscuredFloat, PerLevel: ObscuredFloat }`；按等级取值的具体公式以 `dump.cs` 的 `LeveledFloat` 方法（L376667 起）与旧引擎为准，生成器只负责原样保留 `base`/`perLevel`。
- **join 必须用 `_pathid`，不要用 `_name`**；同一资产在不同批次/路径下 `_name` 也可能重复（`CombatTestDummy2` 出现过两次，数组下标不能当 id）。

### 2.2 各表角色与关键字段

| 表 | 角色 | 关键字段 / 引用 |
|---|---|---|
| `AbilityData` | 技能定义 | `AbilityName`（显示名）、`Tags`、`InheritsBuffsFrom`、`Effects`（managed 引用数组）、`SuppressTargetHitVFX`、冷却/蓝耗/引导等；`_name` 是资产名 |
| `StatusEffectData` | 状态（Buff/DOT/CC 等） | `Behaviors` → managed 引用（`DamageOverTimeBehavior`、`StatModifierBehavior`、`VulnerableBehavior`、`DamageAmplificationBehavior` 等 20 种行为）；`Stackable`、`MaxStacks`、`Duration`、`TickRate` 等 |
| `TalentData` | 天赋定义 | `Effects` 为资产引用 `{fileID,pathID}` → `TalentEffects._pathid`；另有 `StatModifiers` 等 |
| `TalentEffects` | 天赋效果载荷 | `_class`（多态类型，如 `TalentEffect_ActiveSlaveBonus`）、`Bonuses[]`、以及若干 `Effects`（managed 引用，可含 `DamageEffect`/`ApplyStatusEffectEffect`/`GainManaEffect`） |
| `EquipmentEffects` | 装备/符文/套装共用的效果载荷 | `_name`、`_pathid` 是上面各表 `EquipmentEffects[].pathID` 的目标；`_class` 如 `EquipmentEffect_TriggerEffectsOnHit`；`TriggeredEffects`（managed 引用 → 本记录 `_managedRefs`，可含 `DamageEffect`、`StaggeredStrikesEffect`、`Spawn*Effect` 等）；`Chance` 等触发参数 |
| `RuneData` | 符文 | `Set` → `RuneSetData._pathid`；`EquipmentEffects` → `EquipmentEffects._pathid`；`Type`、`Rarity` 等 |
| `RuneSetData` | 符文套装 | `Bonuses[]`，每项有 `RequiredCount`、`Modifiers`、`Effects`（资产引用 → `EquipmentEffects._pathid`）、`AbilityLevels` |
| `ItemData` | 物品 / 装备 / 消耗品 | `EquipmentEffects` → `EquipmentEffects._pathid`；另有 `FixedStats`、`Attributes`、`Effects`、`AncientOf`、`AllowDuplicateEquip` 等 |
| `GemData` | 宝石 | `WeaponBonuses` / `ArmorBonuses` / `AccessoryBonuses`（`{Stat,Modifier,Value}`），`Modifier` 表示 flat/percent 类别，具体编码以 `dump.cs` 枚举为准 |
| `HeroData` / `Enemy` / `GameConfig` / `ItemizationConfig` / `LootConfig` | 角色、敌人、全局参数、物品/掉落配置 | 敌人含 `BaseMaxHealth`、`BaseDamage`、`BaseCritChance`、`BaseCritDamage` 等基础值；全局配置是常量而不是伤害链公式 |

### 2.3 伤害链相关引用链

1. `AbilityData.Effects[]` →（managed hash）→ `_managedRefs.__items__` 中的 `DamageEffect` / `StaggeredStrikesEffect`（其 `OnHitEffects[]` 再引用 hash）等。
2. `StatusEffectData.Behaviors[]` →（managed hash）→ `DamageOverTimeBehavior`（`DamageType`、`CanCrit` 等）等。
3. `ItemData` / `RuneData` / `RuneSetData` → `EquipmentEffects._pathid` → `TriggeredEffects[]` →（managed hash）→ 内层 `DamageEffect` 等；`HeroData`/`Enemy` 携带的是显示名或字符串列表。
4. `TalentData` → `TalentEffects._pathid` → 内层效果。

生成器应把上述引用**展开为稳定的 `effects[]` 结构**（保留 `__type__` 与数组顺序），并显式报告未解析的 `pathID`/hash。实测 `RuneSetData.Bonuses[].Effects` 基本都能落到 `EquipmentEffects._pathid`，但存在个别未解析项；`TalentData` 同样需要做未解析统计。不要静默丢弃。

### 2.4 命名口径（重要）

- `events.jsonl` 的 `source_id` → `manifest.dictionaries.sources[].name`：**资产 `_name`**（如 `SorcererStrongAttack3`，`runtime_type: "AbilityData"`）。
- `save.LearnedAbilities[].AbilityName`、`live.abilities[]`、`HeroData.Abilities`：**显示名**（如 `Fire Ball`、`Lightning Storm`）。
- 内核应按 `AbilityData._name` 做与 readout 的证据关联，另用 `AbilityName` 做展示；不要混用两套名字。旧引擎 `SKILL_ALIAS`/技能 id 映射可作对照，不直接继承。

## 3. AbilityData / DamageEffect 字段落点（dump.cs 实测）

| 字段 | 所在类与行 | 类型 / 偏移 | SO JSON 落点 | 备注 |
|---|---|---|---|---|
| `Tags` | `AbilityData` L375084 | `List<AbilityTag>` / 0x28 | `AbilityData.Tags[]`（整数枚举） | 不是伤害字段，用于标签乘区 |
| `InheritsBuffsFrom` | `AbilityData` L375085 | `AbilityData` / 0x30 | `AbilityData.InheritsBuffsFrom` | 对象引用（资产） |
| `SuppressTargetHitVFX` | `AbilityData` L375117、`DamageEffect` L375397 | `bool`，AbilityData 0x160；DamageEffect 0x62 | 两个层级都有该字段 | **不存在名为 `SuppressVFX` 的字段**；readout 的 `wl_enter.suppress_vfx` 究竟取哪一层需以 IL 核实（见未决） |
| `BaseDamage` | `DamageEffect` L375393 | `long` / 0x30 | `DamageEffect.BaseDamage` | 与 `AttackScaling` 是两个独立项；样例 `Enemy Basic Attack` 为 0 |
| `AttackScaling` | `DamageEffect` L375394 | `LeveledFloat` / 0x38 | `DamageEffect.AttackScaling.{Base,PerLevel}` | 类型 `LeveledFloat`（`dump.cs` L376667：`ObscuredFloat Base; ObscuredFloat PerLevel`）；反序列化 JSON 键是 `Base`/`PerLevel` |
| `CanCrit` | `DamageEffect` L375395 | `bool` / 0x60 | `DamageEffect.CanCrit` | |
| `IsDirect` | `DamageEffect` L375396 | `bool` / 0x61 | `DamageEffect.IsDirect` | 仅 `DamageEffect` 有，`AbilityData` 无 |
| `DamageType` | `DamageEffect` L375398 | `DamageType` 枚举 / 0x64 | `DamageEffect.DamageType`（整数 `0..5`） | `DamageType`: Physical=0, Fire=1, Cold=2, Lightning=3, Poison=4, Arcane=5（`dump.cs` L376472 起） |
| `MoveStutter` | `DamageEffect` L375399 | `float` / 0x68 | `DamageEffect.MoveStutter` | |
| `SourceHitFraction` | `DamageEffect` L375401 | `float` / 0x6C | `DamageEffect.SourceHitFraction` | `[Min(0)]` |
| `AttackScalingToken` / `BaseDamageToken` / `SourceHitFractionToken` | `DamageEffect` L375402–L375404 | `TokenSpec` / 0x70–0x80 | 三个 `*Token` 字段（文本模板） | 展示用 token；不参与数值 |
| `Supress*` / `SuppressVFX` | — | — | — | grep `SuppressVFX` 在 `dump.cs` 无命中；勿臆造字段名 |

`AbilityData` 关键样例：`SorcererStrongAttack3` @ `_pathid=65698`：`AbilityName="Lightning Storm"`、`Tags=[1,10]`、`Effects` 含 `StaggeredStrikesEffect` 与一个 `DamageEffect`（`BaseDamage=0`，`AttackScaling.Base=1.5`、`PerLevel=0.075`，`CanCrit=true`，`IsDirect=true`，`DamageType=3`）。`SorcererBasicAttack4` @ `_pathid=65689`：`AbilityName="Flame Lightning"`，含两个 `DamageEffect`（一套 lightning：Base=0.65/PerLevel=0.025；一套 fire：Base=0.6/PerLevel=0.02）——**一条 Ability 可携带多个伤害效果**，不要假定「一个技能 = 一个 DamageEffect」或「一个 DamageType 唯一对应一个 effect」。

### 3.1 Character 侧落点（与 `wl`/受击链相关，供后续核对）

`public class Character` 位于 `dump.cs` L379014–L379413。相关基础字段（均为混淆类型，导出/探针侧应已解码）：

| 字段 | 行 | 类型 / 偏移 |
|---|---|---|
| `BaseMaxHealth` | L379020 | `ObscuredLong` / 0x30 |
| `BaseDamage` | L379021 | `ObscuredLong` / 0x50 |
| `BaseCritChance` | L379023 | `ObscuredFloat` / 0x84 |
| `BaseCritDamage` | L379024 | `ObscuredFloat` / 0x98 |
| `BaseAttackSpeed` | L379025 | `ObscuredFloat` / 0xAC |
| `BaseDodgeChance` | L379026 | `ObscuredFloat` / 0xC0 |
| `BaseMaxMana` | L379027 | `ObscuredLong` / 0xD8 |

相关方法签名（`dump.cs`，混淆名保持原样，仅作定位指针）：`Character.bpv(Character a, AbilityData b, DamageType c)`（L379326，虚方法）、`Character.bqa(long a, bool b, DamageType c, int d, bool e, Character f, ScriptableObject g, bool h)`（L379343，受击/伤害入口候选）、`bqc(long a, DamageType b, bool c, Character d, ScriptableObject e)`（L379349）、`bqd(DamageType a, int b)`（L379352）、`bqe(long a, DamageType b, int c)`（L379355）。子类覆盖：`Player.bpv` L403548、`Player.bqa` L403626、`Player.bqc` L403632；`Enemy.bqa` L389369。`Character.BaseDamage`（`ObscuredLong`）与 `DamageEffect.BaseDamage`（`long`）同名不同物，不能混为一谈。

### 3.2 AttackScaling 在运行时读数中的形态

- 数据层：内联于 `DamageEffect.AttackScaling`，无独立表/SO 文件。
- readout：`native-operands.jsonl` 的 `wl_enter` 行含 `attack_scaling_hex`（混淆/编码后的字节串，随 effect 变化），以及 `base_damage`、`can_crit`、`is_direct`、`suppress_vfx`、`damage_type`、`move_stutter`、`source_hit_fraction`、`ability_ptr`、`effect_ptr` 等。`attack_scaling_hex` 的解码应复用/核对 `DeskrawlProbe/Core/ObscuredValue.cs` 的行为与测试向量，内核数据层不自行实现解码；也未在 Reverse 找到对应明文。

## 4. readout `manifest.build` 结构

`manifest.fields.build` 原文说明：`manifest.build` 是完整 calc memory payload，可直接交给 `cfgFromMemory` 的 `memory` 参数。它是**运行时/存档内存读数快照，不是 SO 表**；SO 表用于内核计算，`build` 用于构造 cfg 与逐操作数回归。

| 键 | 含义（按结构与 `calc/engine/bridge.mjs` 使用方式） |
|---|---|
| `bases` | 角色基础属性读数：`level`、`maxHealth`、`damage`、`moveSpeed`、`critChance`、`critDamage`、`attackSpeed`、`dodgeChance`、`maxMana`、`primaryStat`、`lifeOnHit` 等；作为 cfg 的 raw 起点 |
| `pools` | 属性池快照：`pmu/pmy/pni/pmv/pmz/pnj` 等池，每池是 `{StatType 数值 id: 聚合值}`；池名是采集侧标识 |
| `flatPools` | 标明哪些池按 flat（加项）聚合；样例 `["pmu","pmy","pni","pnk"]` |
| `percentPools` | 标明哪些池按 percent（百分比）聚合；样例 `["pmv","pmz","pnj"]` |
| `pohEleBonus` | 「棱彩之心」`Player.poh` 倍率：只作用于 fire/cold/lightning/poison/arcane 五元素中最高的一项（物理不参与），该倍率不在池内，于 Final 出口乘 `(1+poh)`（见 `bridge.mjs` 301–306、809–811） |
| `pohDisabled` | 禁用上述 `poh` 倍率的标志；为真时不乘 |
| `conversions` | 属性转换规则 `{talents:[...], equipment:[...]}`；每条含 `source`/`target`（StatType 数值 id）与转换系数/来源信息（`base`/`perLevel`/`fraction`、`talent`/`effect` 等） |
| `save` | 存档字段快照（解密后的对象）：`SelectedHero`、`Level`、`Base*`、`EquipmentSlots[].ItemName/ItemUid`、`ItemRegistryEntries[]`、`AllocatedTalents[].TalentName/Points`、`LearnedAbilities[].AbilityName/Level` 等 |
| `live` | 活内存对象图快照：`equipment[]`（含 `generated` 计算后字段）、`inventory`、`storage`、`runes[]`、`talents[]`、`abilities[]`、`heroData`、`warnings`；与 `save` 可不同，cfg 构造时优先用它 |
| `meta` | 采集元信息：`time`、`pid`、`mode`、`slotIndex`、`hero`、`warnings`、`debug`（`nameCache`/`talentNameCache`/`generated`/`live`） |
| 顶层其他 | `schema_version`、`archive_id`、`plugin_version`、`game`、`capabilities`、`limitations`、`fields`、`counts`、`dictionaries`（`actors`/`sources`） |

- 与 SO 的关系：`pools`/`bases`/`live.generated` 是已聚合、已计算过的运行时结果，反映当前 Buff/装备/天赋后的状态；SO 数据是静态定义。两者通过 `_name`/显示名及数值机制对齐，不能用 `build` 反推 SO 表，也不应把 `build` 的某个实例值写进内核常量。
- `pools` 的池名缩写与 `conversions` 的细字段当前只能以 `calc/engine/bridge.mjs` 的消费代码为参照，尚未在内核语义中逐项定案（见未决）。

## 5. 首个 wl 样例的能力名线索

归档 `20261230T005441804Z_Sorcerer-70`：

- `manifest.dictionaries.sources` 中 `source-4 = {kind:"ability", name:"SorcererStrongAttack3", runtime_type:"AbilityData"}`，`source-9 = {kind:"ability", name:"SorcererBasicAttack4"}`；其余 source 为 status（`Burn`、`BossTenacity`、`MageFlameAura` 等）。
- 事件侧：`events.jsonl` 中 `source-4` 的伤害只出现 `lightning` 与 `fire` 两种 `damage_type`；`source-9` 为 3 条；`source-5`（`Burn`，`is_dot`）为 161 条。
- 原生操作数侧：`native-operands.jsonl` 的 `wl_enter` 按 `ability_ptr` 计数——`1C9D4C63C40` 为绝对主导，`1C9D4C5FA80` 为 3 条，`ability_ptr="0"` 为 161 条；三组数量恰好分别等于事件侧 `source-4`、`source-9`、`source-5` 的条数。且 `1C9D4C63C40` 的 `wl_enter` 按 `damage_type` 也是 lightning/fire 两种；`1C9D4C5FA80` 对应 `source-9`（`SorcererBasicAttack4`）。
- **线索**：`ability_ptr=1C9D4C63C40` ↔ `source-4` ↔ `AbilityData._name="SorcererStrongAttack3"`（显示名 `Lightning Storm`，`_pathid=65698`，`DamageType=3`）。
- 限制：归档本身没有 pointer → 资产的直接映射表；该对应是交叉计数推断，且同一 `ability_ptr` 下有 3 个不同 `effect_ptr`（2 个 `DamageType=3`、1 个 `DamageType=1`，`base_damage=0`、`can_crit=1`）。需要后续用 `nameCache`/运行时指针表或新探针证据确认，不能当已证结论。

## 6. 旧引擎 `calc/engine/data.js` 的数据组织（只读对照）

- 单文件 IIFE：`window.DESKRAWL_DATA = (function(){ ... })();`，约 1211 行 / 90 KB；人工维护的静态表与由 `tools/build-mechanics.mjs` 生成的 mechanisms/skill-geom 区块混在同一个文件里，用 `generated:* start/end` 注释配对 gate。
- 顶层数据：`VERSION`、`ELEMENTS`、`CLASSES`、`MINIONS`、`LEGENDARIES`、`AFFIXES`、`ENCOUNTERS`、`ENEMIES`、`CONSUMABLES`、`PATCHES`、`MECHANICS`、`TALENT_STRUCT`、`SKILL_GEOM`、`GEMS`（`GRADES/FAMILIES/SLOT_TYPE/SLOT_CAP/CONFIG/KEY_TO_SLOT`）等；看导出的分配对象即可。
- 可借鉴：技能显示名 ↔ 内部 id 的别名字典思路、枚举分组、modifier 表示；**不借鉴**：手工巨型表、与旧引擎语义绑定的字段、以及在 `bridge.mjs` 里那种手工拼接乘区的做法。新内核的数据必须是生成物或明确指向 SO 的只读派生层。

## 7. 数据层方案建议

**推荐：生成器 + 提交生成物；内核运行期只读 `data/generated/`。**

- `tools/gen-data.mjs`（唯一写入口）只读 `C:\Code\Deskrawl-Reverse\data\so_dump`（默认该绝对路径，支持 `--so-dump <dir>` 覆盖；**只读，不写参考仓**），产出 `data/generated/*.json` 与 `data/generated/_manifest.json`。
- 内核 `src/**` 只按相对路径加载 `data/generated/*.json`，**不出现 Reverse 绝对路径**；生成物是提交到本仓、可审查、可复现的派生产物。
- 生成物不得手改；`_manifest.json` 记录：schemaVersion、生成器版本、每个输入 SO 文件的文件名/SHA-256、输出记录数/文件哈希（不写生成时间戳或写为可忽略字段），支持 `--check` 比对输入/输出是否与当前生成物一致。这是少数值得保留的硬约束（可复现与防手改），不要扩散成多余门禁。
- 生成器做规范化：把 `_managedRefs` 展开为有序 `effects[]`/`behaviors[]` 并保留 `__type__`；把资产引用解析为 `pathId` 并附带未解析清单；厘清 `LeveledFloat` 的结构（保留 `base`/`perLevel`，由内核决定等级取值公式）；保留源 `_name`、`_pathid`、显示名；枚举数值保留真源整数（DamageType/StatType/AbilityTag 的名称表应有单一来源，由生成器从 `dump.cs` 生成或统一维护在 `data/generated/enums.json`，避免内核硬编码与文档多处漂移）。
- 首个切片若时间紧，可以**首个切片也坚持「内核只读生成物」**，仅把生成器做薄（先覆盖 AbilityData/StatusEffectData/TalentData/TalentEffects/EquipmentEffects/RuneData/RuneSetData/ItemData/GemData 及所需枚举/敌人基础值）；不建议把 direct-read 写进内核运行时——那会让内核依赖参考仓绝对路径与参考仓此刻状态，也无法冻结回归基线。允许在 `.audit/` 的临时探针里直接读 `so_dump`，但不得被内核 import。
- 运行时读数（readout）**不进**生成物：归档是带时间戳的验收证据，由验收脚本从配置的游戏目录读取；需要时生成物只记录机制常数/枚举，不复制观测值。

**不推荐的替代**

- 内核运行时直接读 `so_dump`：省一步但引入硬编码绝对路径、以及对 Reverse 当前内容的隐式耦合；且 `_managedRefs`/Obscured/资产引用的规范化要在每次加载时重复做，回归不可冻结。
- 继续用 `calc/engine/data.js` 式手工单文件：违反「生成物不得手改 / 同一信息单一可写入口」，且会把旧引擎语义和手工表带进来。

## 8. 未决与待验证

1. **pointer → 资产映射**：`1C9D4C63C40 ↔ SorcererStrongAttack3` 仅为计数交叉推断；缺直接指针表/nameCache 证据。不写死进内核数据。
2. **同一 ability_ptr 的多 effect_ptr 归属**：同一技能入口下出现 3 个 effect_ptr（含两种 DamageType）；需要将每个 `effect_ptr` 对应到具体 `DamageEffect`（SO pathID/hash）及触发链（StaggeredStrikes 等 Proc），否则逐操作数对拍时无法判定用哪条 AttackScaling。
3. **AttackScaling 运行时编码**：`wl_enter.attack_scaling_hex` 的字节编码/解码公式未在数据层定案；SO 侧已知是 `LeveledFloat`，运行时侧需 ObscuredValue 证据，且 `base_damage=0` 与 SO 的 `BaseDamage` 关系需核实（两者是独立项，不可默认一个覆盖另一个）。
4. **`SuppressVFX` 语义落点**：readout `suppress_vfx` 对应 `AbilityData.SuppressTargetHitVFX` 还是 `DamageEffect.SuppressTargetHitVFX`，或两者取或，需 IL/探针核对。
5. **`pools`/`conversions` 字段语义**：池名缩写与 `conversions` 细字段目前只知消费方式（`bridge.mjs`），未逐项对照 `dump.cs`；内核数据层不应臆造映射。
6. **so_dump 的版本来源**：导出物本身未见 buildId 元数据；生成器 manifest 应记录 Reverse 仓 commit/导出来源，避免内核生成物与游戏版本错配。
7. **未解析资产引用**：`RuneSetData`/`TalentData` 等存在少量 `pathID` 未命中，生成器应先输出未解析报告，再决定是数据缺口还是反向导出缺口。
8. **枚举单一来源**：`DamageType` 已由 `dump.cs` L376472 起确认（0..5）；`StatType`/`AbilityTag`/modifier 枚举须决定由生成器从 `dump.cs` 还是从 `02` 文档生成 `enums.json`，禁止内核手抄一份后与文档漂移。
