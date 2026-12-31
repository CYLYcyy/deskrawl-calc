# 数据层：来源、字段落点与方案建议

> 状态：侦察记录（指针 + 建议）。内容以真源为准；本文不复制 SO 数值，样例值仅用于辨认结构。
> 真源：`C:\Code\Deskrawl-Reverse`（只读参考仓）、`C:\Code\DeskrawlProbe`、`C:\Code\deskrawl-calc`、游戏目录 readout 归档。
> 版本口径：本文 §9–§10 的生成物与统计基于 2026-12-31 重导的 SO dump（能力表 `AbilityData.json` sha256 `41c091a9…`；扩表 10 个源表指纹见 §10.1）；同日游戏目录 `GameAssembly.dll` sha256 为 `ac597e35…`。新构建 readout 归档 `20261231T032021032Z_Sorcerer-70` 记录同一指纹（`--self-check` 判 `current`）；旧构建 `A70FFE4A…` 的归档仅作历史对拍。指纹、差异与版本口径详见 §9.11、§9.12、§10.5。

## 1. 来源地图与关键指针

| 来源 | 位置 | 用途 | 读取方式 / 备注 |
|---|---|---|---|
| SO 导出 | `C:\Code\Deskrawl-Reverse\data\so_dump\*.json` | 内核数据层的主数据 | 每文件一个顶层数组；`JSON.parse(fs.readFileSync(...))` 可直接读，无需 exec/反序列化 |
| 反编译类型表 | `C:\Code\Deskrawl-Reverse\data\schema\dump.cs`（约 29.8 MB，2026-12-31 重导版） | 校验类/字段/枚举与偏移 | `// TypeDefIndex:` 标注；grep 字段名会跨多个类命中，须先定位 `public class ...` 区间再核对；行号与混淆方法名随版本变化，字段偏移在本轮保持稳定（见 §9.11） |
| 其他 schema | `aliases.json`（约 60 KB）、`stringliteral.json`（约 1.7 MB）、`script.json`（约 93 MB）、`rva_audit*.json`（本轮新增） | 符号别名 / 字符串字面量 / 脚本元数据 / RVA 审计 | 仅按需查，不是常规数据入口 |
| 反编译文档 | `C:\Code\Deskrawl-Reverse\docs\00-索引.md`、`01-总体架构与SO清单.md`、`02`（StatType）、`03`（DamageType）、`05` | 枚举语义与 SO 表说明 | 01 的条数可能滞后于 `so_dump` 实际数组；以真源数组为准；数值与行为定义看 02/03/05 |
| readout 归档 | `...\Deskrawl\BepInEx\config\DeskrawlProbe\<archive>\`（如 `20261230T005441804Z_Sorcerer-70`、最新 `20261230T102811751Z_Monk-70`） | 验收回归的运行时读数 | 归档直接放在 `DeskrawlProbe` 根下（该归档没有 `readout\` 子目录，AGENTS/SCHEMA 的路径表述以实际布局为准）。文件：`manifest.json`、`events.jsonl`、`native-operands.jsonl`、`snapshots.jsonl`。当前 11 个归档均来自旧构建 `A70FFE4A…` |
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
- 混淆值：`ObscuredFloat` 等导出为对象，除 `hiddenValue`/`cryptoKey` 外已带解码后的 `value`（可直接用）；不要自行反混淆。`LeveledFloat` = `{ Base: ObscuredFloat, PerLevel: ObscuredFloat }`；按等级取值的具体公式以 `dump.cs` 的 `LeveledFloat` 方法（2026-12-31 版 L376951 起）与旧引擎为准，生成器只负责原样保留 `base`/`perLevel`。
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
| `Tags` | `AbilityData` L375368 | `List<AbilityTag>` / 0x28 | `AbilityData.Tags[]`（整数枚举） | 不是伤害字段，用于标签乘区 |
| `InheritsBuffsFrom` | `AbilityData` L375369 | `AbilityData` / 0x30 | `AbilityData.InheritsBuffsFrom` | 对象引用（资产） |
| `SuppressTargetHitVFX` | `AbilityData` L375401、`DamageEffect` L375681 | `bool`，AbilityData 0x160；DamageEffect 0x62 | 两个层级都有该字段 | **不存在名为 `SuppressVFX` 的字段**；readout 的 `wl_enter.suppress_vfx` 究竟取哪一层需以 IL 核实（见未决） |
| `BaseDamage` | `DamageEffect` L375677 | `long` / 0x30 | `DamageEffect.BaseDamage` | 与 `AttackScaling` 是两个独立项；样例 `Enemy Basic Attack` 为 0 |
| `AttackScaling` | `DamageEffect` L375678 | `LeveledFloat` / 0x38 | `DamageEffect.AttackScaling.{Base,PerLevel}` | 类型 `LeveledFloat`（`dump.cs` L376951：`ObscuredFloat Base; ObscuredFloat PerLevel`）；反序列化 JSON 键是 `Base`/`PerLevel` |
| `CanCrit` | `DamageEffect` L375679 | `bool` / 0x60 | `DamageEffect.CanCrit` | |
| `IsDirect` | `DamageEffect` L375680 | `bool` / 0x61 | `DamageEffect.IsDirect` | 仅 `DamageEffect` 有，`AbilityData` 无 |
| `DamageType` | `DamageEffect` L375682 | `DamageType` 枚举 / 0x64 | `DamageEffect.DamageType`（整数 `0..5`） | `DamageType`: Physical=0, Fire=1, Cold=2, Lightning=3, Poison=4, Arcane=5（`dump.cs` L376756 起） |
| `MoveStutter` | `DamageEffect` L375683 | `float` / 0x68 | `DamageEffect.MoveStutter` | |
| `SourceHitFraction` | `DamageEffect` L375685 | `float` / 0x6C | `DamageEffect.SourceHitFraction` | `[Min(0)]` |
| `AttackScalingToken` / `BaseDamageToken` / `SourceHitFractionToken` | `DamageEffect` L375686–L375688 | `TokenSpec` / 0x70–0x80 | 三个 `*Token` 字段（文本模板） | 展示用 token；不参与数值 |
| `Supress*` / `SuppressVFX` | — | — | — | grep `SuppressVFX` 在 `dump.cs` 无命中；勿臆造字段名 |

`AbilityData` 关键样例（2026-12-31 版 pathID）：`SorcererStrongAttack3` @ `_pathid=67496`：`AbilityName="Lightning Storm"`、`Tags=[1,10]`、`Effects` 含 `StaggeredStrikesEffect` 与一个 `DamageEffect`（`BaseDamage=0`，`AttackScaling.Base=1.5`、`PerLevel=0.075`，`CanCrit=true`，`IsDirect=true`，`DamageType=3`）。`SorcererBasicAttack4` @ `_pathid=67487`：`AbilityName="Flame Lightning"`，含两个 `DamageEffect`（一套 lightning：Base=0.65/PerLevel=0.025；一套 fire：Base=0.6/PerLevel=0.02）——**一条 Ability 可携带多个伤害效果**，不要假定「一个技能 = 一个 DamageEffect」或「一个 DamageType 唯一对应一个 effect」。旧路径 ID 已在 2026-12-31 重导中整体重编号（StrongAttack3 `65698→67496`、BasicAttack4 `65689→67487`）。

**数据层类的版本变化（2026-12-31 重导）**：`AbilityData` / `DamageEffect` / `LeveledFloat` 等本切片用到的字段偏移与上一版一致；`ItemData` 新增 `public bool NoLevelRequirement`（`dump.cs` L385896，偏移 `0xAD`），`dump.cs` 另新增 `Mastery*` 类（本切片不使用，未展开）。`AbilityData` 的 15 种 effect 类型全覆盖，没有新 `__type__`，所以 `DAMAGE_KEY_ORDER` 不变；方法名/行号变化见 §3.1，产物差异见 §9.11。

### 3.1 Character 侧落点（与 `wl`/受击链相关，供后续核对）

`public class Character` 位于 `dump.cs` L379298 起。相关基础字段（均为混淆类型，导出/探针侧应已解码）：

| 字段 | 行 | 类型 / 偏移 |
|---|---|---|
| `BaseMaxHealth` | L379304 | `ObscuredLong` / 0x30 |
| `BaseDamage` | L379305 | `ObscuredLong` / 0x50 |
| `BaseMoveSpeed` | L379306 | `ObscuredFloat` / 0x70 |
| `BaseCritChance` | L379307 | `ObscuredFloat` / 0x84 |
| `BaseCritDamage` | L379308 | `ObscuredFloat` / 0x98 |
| `BaseAttackSpeed` | L379309 | `ObscuredFloat` / 0xAC |
| `BaseDodgeChance` | L379310 | `ObscuredFloat` / 0xC0 |
| `BaseMaxMana` | L379311 | `ObscuredLong` / 0xD8 |

相关方法签名（`dump.cs`，混淆名保持原样，仅作定位指针）：`Character.bqk(Character a, AbilityData b, DamageType c)`（L379610，虚方法）、`Character.bqp(long a, bool b, DamageType c, int d, bool e, Character f, ScriptableObject g, bool h)`（L379627，受击/伤害入口候选）、`bqr(long a, DamageType b, bool c, Character d, ScriptableObject e)`（L379633）、`bqs(DamageType a, int b)`（L379636）、`bqt(long a, DamageType b, int c)`（L379639）。子类覆盖：`Player.bqk` L404540、`Player.bqp` L404618、`Player.bqr` L404624；`Enemy.bqp` L389800。`Character.BaseDamage`（`ObscuredLong`）与 `DamageEffect.BaseDamage`（`long`）同名不同物，不能混为一谈。

**版本警示**：2026-12-31 重导后混淆方法名整体重排。旧版 `bpv/bqa/bqc/bqd/bqe`（旧行号 L379326/L379343/L379349/L379352/L379355）在新版 `dump.cs` 已不再作为这些签名出现；同签名、同邻接结构的新名字是上列的 `bqk/bqp/bqr/bqs/bqt`（这是按签名与邻接关系的定位，不是 IL 身份证明）。内核引用必须按签名/偏移重新定位，不能沿用旧混淆名或旧行号。

### 3.2 AttackScaling 在运行时读数中的形态

- 数据层：内联于 `DamageEffect.AttackScaling`，无独立表/SO 文件。
- readout：`native-operands.jsonl` 的 `wl_enter` 行含 `attack_scaling_hex`（80 个十六进制字符 = 40 字节，随 effect 变化），以及 `base_damage`、`can_crit`、`is_direct`、`suppress_vfx`、`damage_type`、`move_stutter`、`source_hit_fraction`、`ability_ptr`、`effect_ptr` 等。`attack_scaling_hex` 的文件顺序即内存字节顺序：`Base` 20 字节（`hash`/`hiddenValue`/`cryptoKey` 各为小端 i32，位于 +0/+4/+8；+12..+19 为 0 填充）后接 `PerLevel` 20 字节（同布局）。生成器自校验按此布局取两个三元组与 SO 的 `AttackScaling.{Base,PerLevel}` 对应字段比对（不反混淆、不还原数值）；通用 ObscuredValue 解码仍以 Probe 的 `Core/ObscuredValue.cs` 为准，内核计算层不依赖该字节串。生成器自校验的实测见 §9。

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
- **线索**：`ability_ptr=1C9D4C63C40` ↔ `source-4` ↔ `AbilityData._name="SorcererStrongAttack3"`（显示名 `Lightning Storm`，当前 `_pathid=67496`，`DamageType=3`）。
- 限制：归档本身没有 pointer → 资产的直接映射表；该对应是交叉计数推断，且同一 `ability_ptr` 下有 3 个不同 `effect_ptr`（2 个 `DamageType=3`、1 个 `DamageType=1`，`base_damage=0`、`can_crit=1`）。需要后续用 `nameCache`/运行时指针表或新探针证据确认，不能当已证结论。

## 6. 旧引擎 `calc/engine/data.js` 的数据组织（只读对照）

- 单文件 IIFE：`window.DESKRAWL_DATA = (function(){ ... })();`，约 1211 行 / 90 KB；人工维护的静态表与由 `tools/build-mechanics.mjs` 生成的 mechanisms/skill-geom 区块混在同一个文件里，用 `generated:* start/end` 注释配对 gate。
- 顶层数据：`VERSION`、`ELEMENTS`、`CLASSES`、`MINIONS`、`LEGENDARIES`、`AFFIXES`、`ENCOUNTERS`、`ENEMIES`、`CONSUMABLES`、`PATCHES`、`MECHANICS`、`TALENT_STRUCT`、`SKILL_GEOM`、`GEMS`（`GRADES/FAMILIES/SLOT_TYPE/SLOT_CAP/CONFIG/KEY_TO_SLOT`）等；看导出的分配对象即可。
- 可借鉴：技能显示名 ↔ 内部 id 的别名字典思路、枚举分组、modifier 表示；**不借鉴**：手工巨型表、与旧引擎语义绑定的字段、以及在 `bridge.mjs` 里那种手工拼接乘区的做法。新内核的数据必须是生成物或明确指向 SO 的只读派生层。

## 7. 数据层方案建议

**推荐：生成器 + 提交生成物；内核运行期只读 `data/generated/`。**

- `tools/gen-data.mjs`（唯一写入口）只读 `C:\Code\Deskrawl-Reverse\data\so_dump`（默认该绝对路径，支持 `--so-dump <dir>` 覆盖；**只读，不写参考仓**），产出 `kernel/data/generated/*.json`。当前生成器覆盖 10 张源表，产出 12 个产物：`abilities.json`、`_unresolved.json`、9 张表产物与 `_unresolved_tables.json`（清单见 §10.1）；其余表（`Enemy`/`SlaveData` 等）后续沿用同一工具扩展。每个产物顶层自带 `_source`/`_generator` 溯源块（`_unresolved_tables.json` 用 `_sources`），不另设 `_manifest.json`。
- 内核 `src/**` 只按相对路径加载 `kernel/data/generated/*.json`，**不出现 Reverse 绝对路径**；生成物是提交到本仓、可审查、可复现的派生产物。
- 生成物不得手改；每个产物顶层 `_source` 记录输入 SO 文件名/SHA-256/字节数/记录数，`_generator` 记录工具与版本；输出按 `_pathid` 排序、不含时间戳。工具支持 `--check` 重算并与磁盘逐字节比较（`--out` 可写到 `.audit/` 做试跑，不覆盖正式生成物）。这是少数值得保留的硬约束（可复现与防手改），不要扩散成多余门禁。
- 生成器做规范化：把 `_managedRefs` 展开为有序 `effects[]`/`behaviors[]` 并保留 `__type__`；资产引用保留 `{fileID, pathID}` 并在未解析报告中登记（本轮不做跨表解析）；`LeveledFloat` 保留 `{base, perLevel}`，由内核决定等级取值公式；保留源字段（`_name`/`_pathid` 及各表自有字段）；枚举数值保留真源整数（`DamageType`/`StatType`/`AbilityTag` 的名称表应有单一来源，由生成器从 `dump.cs` 生成或统一维护在 `data/generated/enums.json`，避免内核硬编码与文档多处漂移）。
- 本轮已按此落地 10 表（§10）：内核运行期仍只读生成物，不直接读 `so_dump`；`Enemy`/`SlaveData` 等未纳入表（需要 `ObscuredInt`/`Long` 解码）继续列入未决。允许在 `.audit/` 的临时探针里直接读 `so_dump`，但不得被内核 import。
- 运行时读数（readout）**不进**生成物：归档是带时间戳的验收证据，由验收脚本从配置的游戏目录读取；需要时生成物只记录机制常数/枚举，不复制观测值。

**不推荐的替代**

- 内核运行时直接读 `so_dump`：省一步但引入硬编码绝对路径、以及对 Reverse 当前内容的隐式耦合；且 `_managedRefs`/Obscured/资产引用的规范化要在每次加载时重复做，回归不可冻结。
- 继续用 `calc/engine/data.js` 式手工单文件：违反「生成物不得手改 / 同一信息单一可写入口」，且会把旧引擎语义和手工表带进来。

## 8. 未决与待验证

1. **pointer → 资产映射**：自校验已把规则跑通为 `ability_ptr → wl_seq 的 damage.source_id → manifest.dictionaries.sources[].name → AbilityData._name → _pathid`（`1C9D4C63C40 ↔ SorcererStrongAttack3@67496`、`1C9D4C5FA80 ↔ SorcererBasicAttack4@67487`），并有计数、伤害类型与数值链路支持；但归档/SO 仍没有 pointer → 资产的直接映射表，`_pathid` 是资产路径 ID 不是运行时指针，故这是**名称桥接的推断**，不是指针身份证明。不写死进内核数据（详见 §9.9）。
2. **同一 ability_ptr 的多 effect_ptr 归属**：同一技能入口下出现 3 个 effect_ptr（含两种 DamageType）；需要将每个 `effect_ptr` 对应到具体 `DamageEffect`（SO pathID/hash）及触发链（StaggeredStrikes 等 Proc），否则逐操作数对拍时无法判定用哪条 AttackScaling。
3. **AttackScaling 运行时编码**：生成器自校验已按内存布局读出 `Base`/`PerLevel` 的 `(hash,hiddenValue,cryptoKey)` 三元组，并在 2505 个 wl 组上与 SO 的 `DamageEffect.AttackScaling` 对应；`base_damage=0` 与 SO `BaseDamage` 的关系仍未核实（两者是独立项，不可默认一个覆盖另一个）。运行时字节布局的通用解码仍以 Probe `ObscuredValue.cs` 为准。
4. **`SuppressVFX` 语义落点**：readout `suppress_vfx` 对应 `AbilityData.SuppressTargetHitVFX` 还是 `DamageEffect.SuppressTargetHitVFX`，或两者取或，需 IL/探针核对。
5. **`pools`/`conversions` 字段语义**：池名缩写与 `conversions` 细字段目前只知消费方式（`bridge.mjs`），未逐项对照 `dump.cs`；内核数据层不应臆造映射。
6. **so_dump 的版本来源**：导出物本身未见 buildId 元数据。当前缓解：产物 `_source.sha256` 固定输入 SO 指纹；`--self-check` 的 `build_gate` 用归档 `manifest.game.assembly_sha256` 对比当前 `GameAssembly.dll`，旧构建归档会明确标 `stale_archive`。仍未把 Reverse 仓 commit 写入产物；游戏版本以 `GameAssembly.dll` SHA-256 为准（本轮 `manifest.game.version/patch` 均为 `null`）。
7. **资产引用未跨表解析**：扩表后 9 张表的资产引用 `{fileID, pathID}` 全部原样保留在产物中并登记到 `_unresolved_tables.json`（2308 条，按输出口径含 managed 节点内嵌套引用；分表见 §10.4）。未判定目标是否存在于 so_dump，不是导出丢失，也不是已解析。`AbilityData` 切片另有 325 条在 `_unresolved.json`（§9.4），口径较窄；后续若要 `pathID → 目标表记录` 的关联，需在生成器内增加跨表解析，并把“目标表缺失”与“尚未解析”分开计数。
8. **枚举单一来源**：`DamageType` 已由 `dump.cs` L376472 起确认（0..5）；`StatType`/`AbilityTag`/modifier 枚举须决定由生成器从 `dump.cs` 还是从 `02` 文档生成 `enums.json`，禁止内核手抄一份后与文档漂移。
9. **天赋等级口径**：自校验中 `TalentEffects/68319`（`Burning Enemy Kill Explode`，`TalentData SorcererTalent15@68435`）的 9 用 `live.talents[].points=1` 代入 `bah` 数值吻合；这只是 points 基准的数值一致，天赋 `LeveledFloat` 的等级口径（点数/等级/其他）未在 IL/探针上独立确认。
10. **覆盖效果的实际执行归属**：`StrongAttack3` 的 3.075 同时匹配自身 `AbilityData/67496` 与激活 6pc 覆盖效果的 `0200…`（同签名、同有效等级数值）；自校验按「激活覆盖优先」归给 `EquipmentEffects/5760`，但每个 `effect_ptr` 实际落入 OverrideEffects 树的哪一项仍需运行时证据；阴影候选不能仅靠数值区分。
11. **有效等级模型**：本归档按 `LearnedAbilities.Level + RuneData.AbilityLevels 授予` 得 StrongAttack3 L22 / BasicAttack4 L10，与记录一致；`RuneSetData.Bonuses[].AbilityLevels` 在本归档激活奖励中均为空未建模。其他职业/归档是否还有套装授予能力等级、EveryNRuneLevels 的边界口径需扩样验证。
12. **当前构建的 readout**：新构建 `ac597e35…` 的首份实机归档 `20261231T032021032Z_Sorcerer-70` 已落盘（2026-12-31 11:20 +08）；旧构建 11 个归档已随磁盘清理。`--self-check` 在该档上判 `[current]`、SO 归属 31/31（全部 override `SorcererSetRune3_Effect3`），`wl` 组 31 / 命中轮 41 ↔ 非 DOT 事件 41（逐轮配对；见 [`../recon/newbuild-readout-validation.md`](../recon/newbuild-readout-validation.md) 与 §9.12）。新机制（Mastery/DivineRing4/Hydra）样本仍缺。
13. **Monk 归档失配**：最新归档 `20261230T102811751Z_Monk-70` 在新 SO 下 38/38 组 `ability_value_mismatch`；用上一版 SO 同样是 38/38 失配，故不是本轮重生成引入。归档 `live.runes` 为空、`save.RuneSlots` 有符文，等级模型口径与旧构建数值均待查，不能把它当作新 SO 的回归失败，也不能声称已解释。

## 9. 生成器：`tools/gen-data.mjs`（SO dump → 内核生成物）

> 状态：v1 已落地（`_generator.version = 1`）。能力切片 schema `deskrawl-kernel/abilities@1`，2026-12-31 用重导后的 SO dump 重新生成，schema 未变；同日扩表新增 9 张表与 `_unresolved_tables.json`（§10），生成物不得手改。§9.1–§9.12 记录能力切片；扩表的表清单、schema、统计、验证与未决见 §10。本轮差异、指纹与版本口径见 §9.11。

### 9.1 用法

```powershell
node tools/gen-data.mjs                 # 读 so_dump，写 kernel/data/generated/ 下全部 12 个产物（能力切片 + §10 扩表）
node tools/gen-data.mjs --check         # 重算并与磁盘产物逐字节比较（不写盘）
node tools/gen-data.mjs --self-check --archive 20261230T005441804Z_Sorcerer-70
node tools/gen-data.mjs --self-check --archive 20261230T005441804Z_Sorcerer-70 --json
node tools/gen-data.mjs --self-check --archive 20261230T102811751Z_Monk-70   # 最新归档；旧构建会标 stale_archive
node tools/gen-data.mjs --out .audit/data-scout/gen-try   # 试跑到 .audit，不覆盖正式生成物
```

CLI 选项（`--help`）：`--so-dump <dir>`（默认 `C:/Code/Deskrawl-Reverse/data/so_dump`，只读）、`--out <dir>`（默认本仓 `kernel/data/generated`）、`--check`、`--self-check`、`--archive <name|dir>`（默认取 readout 根下最新含 manifest/events/native-operands 的归档）、`--readout-root <dir>`、`--game-assembly <dll>`（默认 `C:/Program Files/Steam/steamapps/common/Deskrawl/GameAssembly.dll`；仅自校验用，与归档 `manifest.game.assembly_sha256` 比对构建指纹）、`--json`（自校验只输出 JSON）、`--help`。

### 9.2 输入、输出与溯源

- 输入（只读）：`AbilityData.json`（本轮 SHA-256 `41c091a9bc01f746bb06af671e4066e264c278e89e3ae366caddccf2a0861740`，146 条；源指纹记入产物 `_source`）；扩表另读 9 张源表（§10.1）。`--self-check` 额外只读 `RuneData/RuneSetData/EquipmentEffects/TalentData/TalentEffects/StatusEffectData` 等 side table、当前 `GameAssembly.dll`（仅取 SHA-256）及 readout 归档；这些不进入生成物。
- 输出：`kernel/data/generated/abilities.json`、`kernel/data/generated/_unresolved.json`（能力切片），以及 §10 的 9 张表产物与 `_unresolved_tables.json`；共 12 个文件。工具是唯一写入口；`--check` 覆盖全部 12 个产物，通过即磁盘生成物与当前生成器/输入 SO 一致。
- 顶层溯源字段：`_schema`、`_generator {tool, version}`、`_source {file, sha256, bytes, records}`；**不含生成时间戳**，输出按 `_pathid` 升序，Effects 数组保持源记录 `Effects[]` 的顺序、内层数组保持源顺序。

### 9.3 `abilities.json` schema

顶层：`{ _schema:"deskrawl-kernel/abilities@1", _generator, _source, counts, abilities[] }`。

```jsonc
// 节选：SorcererStrongAttack3@67496（2026-12-31 版）；完整产物见 kernel/data/generated/abilities.json
{
  "_pathid": 67496,
  "_name": "SorcererStrongAttack3",
  "AbilityName": "Lightning Storm",          // 显示名；与 readout 证据关联仍用 _name
  "Tags": [1, 10],
  "InheritsBuffsFrom": null,
  "SuppressTargetHitVFX": false,
  "Effects": [
    {
      "__type__": "StaggeredStrikesEffect",
      "__hash__": "9800e0509e106a26",
      "target_count": 3,
      "on_hit_effects": [
        {
          "__type__": "DamageEffect",
          "__hash__": "9900e0509e106a26",
          "base_damage": 0,
          "attack_scaling": { "base": 1.5, "perLevel": 0.07500000298023224 },
          "damage_type": 3,
          "can_crit": true,
          "is_direct": true,
          "suppress_target_hit_vfx": false,
          "move_stutter": 0,
          "source_hit_fraction": 0
        }
      ]
    }
  ]
}
```

- `Effects` 的每个元素是由 managed hash 展开出的对象：保留 `__type__`、`__hash__`；字段名由源 PascalCase 转为 snake_case；省略 `__asm__`/`__end__` 等导出元数据。资产引用保留 `{fileID, pathID}` 并另报入 `_unresolved.json`。未知 `__type__` 不丢弃，仍按通用规则展开并记入报告。
- `DamageEffect` 字段对照（以 `dump.cs` 为准，见 §3）：`BaseDamage→base_damage`、`AttackScaling→attack_scaling{base, perLevel}`（`ObscuredFloat.value` 已解码，生成器不按等级取值）、`DamageType→damage_type`、`CanCrit→can_crit`、`IsDirect→is_direct`、`SourceHitFraction→source_hit_fraction`、`MoveStutter→move_stutter`、`SuppressTargetHitVFX→suppress_target_hit_vfx`、`AttackScalingToken/BaseDamageToken/SourceHitFractionToken→attack_scaling_token/base_damage_token/source_hit_fraction_token`（模板，不参与数值）；其余字段同理递归转 snake_case。
- 其他 `LeveledFloat` 形态的对象（`Base`/`PerLevel` 均为 `ObscuredFloat`，如 `HealEffect.PercentHeal`）也统一解为 `{base, perLevel}`；`ObscuredFloat` 其他位置解为数值。
- **易混点**：`HealEffect` 也有 `AttackScaling` 字段，但它是普通数值（不是 `LeveledFloat`）；只有 `DamageEffect.AttackScaling` 归一化为 `{base, perLevel}`。`HealEffect.attack_scaling` 保持数值。
- `counts`：`abilities`、`top_level_effects`、`effect_nodes`（展开后全部 effect 节点，含嵌套）、`damage_effects`、`managed_items`（源 `_managedRefs.__items__` 总数）、`by_type` 各 `__type__` 计数。

### 9.4 `_unresolved.json` 口径

顶层：`{ _schema:"deskrawl-kernel/abilities-unresolved@1", _generator, _source, counts, unresolved_managed_refs[], unknown_effect_types[], malformed_fields[], unresolved_asset_refs[], notes[] }`。

| `counts` 键 | 含义 | 是否数据缺口 |
|---|---|---|
| `unresolved_managed_refs` | Effect 的 `__managed_ref_hash__` 在本记录 `_managedRefs.__items__` 未命中或成环；保留 `{__managed_ref_hash__}` 占位 | 是（本切片 0） |
| `unknown_effect_types` | `__type__` 不在已核对的 15 种 AbilityEffect 子类内；仍展开但报出 | 是（0） |
| `malformed_fields` | `DamageEffect` 必填结构/类型不符或 `ObscuredFloat` 缺 `value` | 是（0） |
| `unresolved_asset_refs` | 生成物中原样保留的资产引用 `{ability_pathid, ability_name, context, fileID, pathID}`；本切片只加载 AbilityData，VFX/SFX/Prefab/StatusEffect 等目标未解析 | **否**：不是伤害数值，也不是导出丢数据；引用已保留，留给后续表解析（325） |

`unresolved_asset_refs` 的 `context` 如 `Effects[0].impact_vfx_prefab`、`Effects[0].on_hit_effects[0].impact_vfx_prefab`，可按能力 `_name` 与路径回查。`total = 上述四项之和`。

### 9.5 确定性、溯源与复现留痕

- 2026-12-31 重生成后，两次独立 `--out .audit/data-scout/det-v2-a` / `det-v2-b` 与正式 `kernel/data/generated` 的两份产物逐字节一致：`abilities.json` SHA-256 `F1EDD8073A1670BCDB1D2B21FAED773F0BEFFAA3B6997B925F920521CA039CD1`，`_unresolved.json` SHA-256 `DCD5043623C555B64136BA18B91FF817B9081B06CFBA3E2A70BDA099C264A8FF`；`node tools/gen-data.mjs --check` 输出两行 `[check] OK`、退出码 0。
- 留痕（`.audit/` 已 gitignore）：`.audit/data-scout/determinism-and-selfcheck-20261231.txt`（两次运行/正式产物哈希、check 与自校验摘要）、`selfcheck-v2-sorcerer.{txt,json}`、`selfcheck-v2-latest.{txt,json}`（机器可读 JSON 由 `--json` 产出，本轮已转为 UTF-8）、`version-diff-20261231.json`、`source-fingerprints-20261231.json`；上一轮留痕 `determinism-and-selfcheck.txt`、`selfcheck-20261230T005441804Z_Sorcerer-70.*` 仍在；旧产物副本在 `.audit/data-scout/old-66d162b/`（来自 `git show 66d162b:...`），旧 SO 在 `.audit/data-scout/old-105/`。
- 复现只需 `node tools/gen-data.mjs`；`--check` 通过即磁盘生成物与当前生成器/输入 SO 一致。产物哈希随生成器/输入变化，本节与留痕记录的是 2026-12-31 这轮输入下的快照。
- 扩表后的确定性验证（12 个产物、两次独立生成与正式产物逐字节一致）见 §10.5。

### 9.6 本次产物统计

> 本节只记能力切片；扩表后 9 张表与全量未解析统计见 §10.3。

- `abilities.json`（2026-12-31 重生成）：`abilities=146`、`top_level_effects=172`、`effect_nodes=280`、`damage_effects=110`、`managed_items=280`。
- `by_type`（2026-12-31）：`ApplyStatusEffectEffect 77`、`DamageEffect 110`、`DashEffect 3`、`EveryNthCastEffect 3`、`GainManaEffect 2`、`HealEffect 8`、`KnockbackEffect 3`、`PullEffect 1`、`ReviveAllEffect 1`、`SpawnBeamEffect 3`、`SpawnGroundZoneEffect 6`、`SpawnParticleAoEEffect 10`、`SpawnProjectileEffect 41`、`SpawnTransientCharacterEffect 2`、`StaggeredStrikesEffect 10`。
- `_unresolved.json`：`total=325` = `unresolved_managed_refs 0` + `unknown_effect_types 0` + `malformed_fields 0` + `unresolved_asset_refs 325`。
- 源 `AbilityData.json`：`sha256=41c091a9bc01f746bb06af671e4066e264c278e89e3ae366caddccf2a0861740`、879,932 字节、146 条记录。
- 上一版（旧 SO / 旧 pathID）统计：`abilities=140`、`top_level_effects=164`、`effect_nodes=267`、`damage_effects=105`、`managed_items=267`、未解析 314；逐项差异见 §9.11。旧 version 产物仍可由 `git show 66d162b:kernel/data/generated/abilities.json` 取回。

### 9.7 自校验方法：AttackScaling、等级与四表签名

自校验只读归档 `20261230T005441804Z_Sorcerer-70`（`manifest.build.hero=Sorcerer`、`build.level=70`）与上述 side table，并用当前 `GameAssembly.dll` 的 SHA-256 与归档 `manifest.game.assembly_sha256` 比对构建指纹；不写回生成物。

1. **配对 wl 组与伤害事件**：`native-operands.jsonl` 中每个 `wl_seq` 的 `wl_enter` 为一个 wl 组（2505 个），取同组最小 `seq` 的 `bov_return.scaling` 为记录值；`events.jsonl` 取 `is_dot=false` 的 damage 事件（2505 条；DOT 161 条不计），两组各按自身顺序配对。配对 `raw_damage_type` 2505/2505 一致，每组都有首条 `bov_return`。
2. **`attack_scaling_hex` → 三元组**：按 §3.2 的内存布局（小端 i32）读出 `Base`/`PerLevel` 的 `(hash, hiddenValue, cryptoKey)`，与 SO 四表（`AbilityData`、`EquipmentEffects`、`TalentEffects`、`StatusEffectData`）全部 `DamageEffect.AttackScaling` 的同名三元组比对（本轮共扫 137 个：110/18/7/2，`so_scan_invalid=0`；上一版 132 个：105/18/7/2）。`attack_scaling_hex` 的 `hash` 等字段即 SO 的 `hash` 等字段，**不是** `value`；数值由 `(level, base, perLevel)` 计算。
3. **等级模型**：
   - `LeveledFloat.bah(level) = f32(f32(perLevel * f32(max(0, level-1))) + base)`；预测值 `base_value = f32(f32(mst) + bah(level))`，与记录 `bov.scaling` 比较（本归档所有组 `mst=0`）。
   - `manifest.build.level=70` 是**角色等级**，不能直接代入能力 `LeveledFloat`。
   - 能力有效等级 = `save.LearnedAbilities[AbilityName].Level` + `live.runes × RuneData.AbilityLevels` 的授予；授予按 `Levels + floor(runeLevel / EveryNRuneLevels)`（`EveryNRuneLevels<=0` 时只取 `Levels`）累加；`RuneSetData.Bonuses[].AbilityLevels` 本归档激活奖励均为空（未建模计数 0）。
   - 本归档 `live.runes` 为 6 件 `SorcererSetRune3_1.._6`（6 级）；其中 `_1`、`_2` 的 `RuneData.AbilityLevels` 指向 `AbilityData` 67496（StrongAttack3），`Levels=4, EveryNRuneLevels=3` → 每件 `4 + floor(6/3) = 6`，合计 +12。故 `StrongAttack3 = 10 + 12 = 22`、`BasicAttack4 = 10 + 0 = 10`。
4. **归属判定**（优先级）：激活套装覆盖效果（`EquipmentEffect_AbilityEffectOverride`，`OverrideEffects` 树内的 `EquipmentEffects` DamageEffect）> 目标能力自身 `AbilityData` DamageEffect > `TalentEffects`（经 `TalentData.Effects` 反查 owner、用 `live.talents[].points` 预测）> 其他外部表 > `unmatched`。同一签名可能同时命中自身与覆盖（见 §9.8 阴影候选）。

### 9.8 自校验结果

**总量**：wl 组 2505、非 DOT damage 2505、配对 2505（`raw_damage_type` 一致 2505/2505）。SO 侧归属：`ability=2 组`、`override=1884 组`、`talent=619 组`；`owner 数值一致=2505`、`不一致=0`。`AbilityData` 候选在 manifest 等级（70）下命中 **0 组**；在能力有效等级下命中（忽略覆盖）**479 组** = 477（StrongAttack3 被覆盖的阴影候选）+ 2（BasicAttack4 自身）。

| `ability_ptr` | 映射能力（`_pathid`） | 记录 `bov.scaling`（组数，dt） | 归属（表 / 记录 / `__hash__`） | 等级口径与结果 |
|---|---|---|---|---|
| `1C9D4C63C40` | `SorcererStrongAttack3`（67496） | `9`（618，dt=1/fire） | `TalentEffects / 68319 / Burning Enemy Kill Explode / 9a00d484205d4954`（TalentData `SorcererTalent15@68435`） | `live.talents[].points=1` → `9` ✓（L70 会得 15.9，不符）；口径见 §8.9 |
| `1C9D4C63C40` | 同上 | `3.075`（477，dt=3/lightning） | `EquipmentEffects / 5760 / SorcererSetRune3_Effect3 / 0200be5306862f73`（覆盖） | 有效 L22 → `3.075000047683716` ✓；同签名阴影候选 `AbilityData/67496/9900e0509e106a26`（L22 也 = 3.075） |
| `1C9D4C63C40` | 同上 | `0.5`（1407，dt=3/lightning） | `EquipmentEffects / 5760 / SorcererSetRune3_Effect3 / 0400be5306862f73`（覆盖） | 有效 L22 → `0.5` ✓；该值 `perLevel=0`，L70 与 L22 都得 0.5，等级不能区分归属，归属依据是激活覆盖与签名 |
| `1C9D4C5FA80` | `SorcererBasicAttack4`（67487） | `9`（1，dt=1/fire） | `TalentEffects / 68319`（同上，天赋） | `points=1` → `9` ✓ |
| `1C9D4C5FA80` | 同上 | `0.875`（1，dt=3/lightning） | `AbilityData / 67487 / SorcererBasicAttack4 / c000b0372f317310` | 有效 L10 → `0.875` ✓（L70 会得 2.375，不符） |
| `1C9D4C5FA80` | 同上 | `0.78000003`（1，dt=1/fire） | `AbilityData / 67487 / SorcererBasicAttack4 / c100b0372f317310` | 有效 L10 → `0.7800000309944153` ✓（L70 会得 1.98，不符） |

**关键结论**：

- `StrongAttack3` 的 `3.075` 与 `0.5` 两个记录签名在当前激活配置下归属 6pc 套装覆盖效果 `SorcererSetRune3_Effect3@5760`（`OverrideEffects` 的 `0200…`/`0400…` 两个 DamageEffect），不是能力自身直接执行；其自身 `9900…` 的 3.075 只是被覆盖的阴影候选（同签名同值，单靠数值无法区分）。
- `StrongAttack3` 与 `BasicAttack4` 的 fire `9` 都来自天赋 `Burning Enemy Kill Explode@68319`（`SorcererTalent15@68435`，live points=1），该效果 `suppress_target_hit_vfx=true`；自校验按 points=1 吻合，**天赋等级口径未独立确认**。
- `BasicAttack4` 未被套装覆盖；它的两个 `DamageEffect`（`c000…`：0.65/0.025，dt=3；`c100…`：0.6/0.02，dt=1）分别在有效等级 10 给出 0.875 与 0.78；一条能力可带多个 DamageEffect，各按伤害类型/签名区分。
- `EquipmentEffects` 的 4pc 奖励 `SorcererSetRune3_Effect2@5759`（`EquipmentEffect_AbilityStrikeSplash`，目标 67496）与 2pc 属性奖励不产生单独 DamageEffect，不进入本次归属。

### 9.9 `ability_ptr → AbilityData` 的映射规则与缺口

- **归档中的可观察规则**：`wl_enter.ability_ptr` → 同 `wl_seq` 组配对的 damage 事件 `source_id` → `manifest.dictionaries.sources[source_id]`（`kind="ability"`、`runtime_type="AbilityData"`）的 `.name` → `AbilityData._name` → `AbilityData._pathid`。`_pathid` 是资产路径 ID，**不是**运行时指针；归档与 SO 都没有指针 → 资产的直接字段。
- **本归档的实例**（2026-12-31 SO）：`1C9D4C5FA80` 有 3 个 wl 组，source 全为 `source-9`（`SorcererBasicAttack4`，显示名 `Flame Lightning`）→ `AbilityData@67487`，damage_type 分布 {1:2, 3:1}；`1C9D4C63C40` 有 2502 个 wl 组，source 全为 `source-4`（`SorcererStrongAttack3`，显示名 `Lightning Storm`）→ `AbilityData@67496`，damage_type 分布 {1:618, 3:1884}。两组数量恰好等于事件侧 `source-9`（3 条）/`source-4`（2502 条），且数值链路（§9.8）全部复现。归档/SO 的这些 pathID 会随重导变化（上一版为 `65689`/`65698`）；映射规则按 `_name` 桥接，不依赖 pathID 数值。
- **支持强度**：名称桥接 + 计数/伤害类型吻合 + SO 字段与签名/等级数值链路一致；足以做本归档验收。**不是**指针身份证明（无 pointer map / nameCache 运行时证据）。
- **缺口**：a) `ability_ptr=0` 的 161 个 DOT 组（source-5 `Burn`）未进入非 DOT 归属；b) 同一 `ability_ptr` 下有多个 `effect_ptr`（如 StrongAttack3 3 个），`effect_ptr` → `DamageEffect`（hash/触发树节点）尚未关联；c) 覆盖效果的 `effect_ptr` 实际执行哪条树节点、`Overrides` 的 CastsRequired 计数语义仍需运行时/IL 证据。故内核不得把 `ability_ptr → _pathid` 写死为数据常量；生成物只保留资产身份（`_pathid`/`_name`/`__hash__`），指针映射留给验收/探针层。

### 9.10 留痕与复现

```powershell
node tools/gen-data.mjs --check
node tools/gen-data.mjs --self-check --archive 20261230T102811751Z_Monk-70      # 最新归档；旧构建会标 stale_archive
node tools/gen-data.mjs --self-check --archive 20261230T005441804Z_Sorcerer-70 --json > .audit/data-scout/selfcheck.json
```

`--self-check` 的 JSON 顶层含 `build_gate`（归档 `manifest.game.assembly_sha256` 与当前 `GameAssembly.dll` 的 SHA-256 比对）、`level_model`、`ability_ptr_mapping`、`scan`、`groups`；每个组含候选预测（`manifest_level_prediction`、`effective_level_prediction`、`talent_points_prediction`）与缺口说明。`build_gate.status` 为 `current`（当前构建）、`stale_archive`（归档来自旧构建，打印 `[warn]`）、`unknown`（游戏 DLL 不存在或未取到指纹）。`--self-check` 是报告、不改退出码（数值失配/旧构建仍 exit 0）；**产物一致性门禁是 `--check`**，它只比较重算结果与磁盘产物，exit 0 才通过。

> Windows PowerShell 5.1 的 `>` 会把 Node 输出写成 UTF-16LE（带 BOM），导致后续 `JSON.parse`/`require` 失败；要么在 PowerShell 7（`pwsh`）执行，要么重定向后转成 UTF-8。本轮 `.audit/data-scout/selfcheck-v2-*.json` 是经 Node 捕获 stdout 后按 UTF-8 写出的。

本轮留痕（`.audit/` 已 gitignore）：

- `determinism-and-selfcheck-20261231.txt`：两次生成与正式产物哈希、`--check` 输出、新 SO 下 Sorcerer 与最新 Monk 自校验摘要、`build_gate`、退出码说明。
- `selfcheck-v2-sorcerer.{txt,json}`、`selfcheck-v2-latest.{txt,json}`、`selfcheck-v2-missing-dll.json`：旧档 Sorcerer、最新旧构建 Monk、缺 DLL 分支的自校验结果。
- `version-diff-20261231.json`：新旧产物、未解析与字段差异的机器可读记录；`source-fingerprints-20261231.json`：SO dump 全表、schema `dump.cs` 与 `GameAssembly.dll` 的 SHA-256/大小/条数。
- `old-66d162b/`：`git show 66d162b:kernel/data/generated/...` 的旧产物副本；`old-105/`：上一版 SO dump 副本（供旧档对拍对照）。

### 9.11 2026-12-31 版本更新：重导 SO、重生成与差异

**数据源指纹**

| 来源 | 本轮指纹 | 备注 |
|---|---|---|
| 当前 `GameAssembly.dll` | SHA-256 `ac597e3569650fb4c7f5a00dcdd78c92feefe3c66bacec8981326fc60c24cd2b`；67,225,088 B；mtime 2026-12-31 07:02:54 (+08:00) | 游戏更新后的构建指纹；`FileVersion`/`ProductVersion` 为空。`manifest.game.version/patch` 均为 `null`；任务口径称旧构建为 1.0.5，但归档无版本字段可证，构建口径一律以 SHA-256 为准 |
| 归档 `20261230T102811751Z_Monk-70`（最新） | `manifest.game.assembly_sha256 = A70FFE4A9888A720DF9F9FF3F0D3EFEFAF07A734A5600B2C561686253FFA926F` → `stale_archive` | 归档来自旧构建 `A70F…`；版本/patch 为 `null` |
| 归档 `20261230T005441804Z_Sorcerer-70` | 同上 `A70F…` → `stale_archive` | 上一轮同一套旧构建自校验；可作历史对拍 |
| Reverse `data/so_dump` 导出 | 导出 mtime 2026-12-31 07:53 (+08:00)；`git log -1 -- data/so_dump/AbilityData.json` = `18b71f1`（2026-12-31 08:31:36 +0800）；Reverse HEAD = `3c5d4c2` | 只读输入；so_dump 自身无 buildId 元数据 |
| `AbilityData.json` | SHA-256 `41c091a9bc01f746bb06af671e4066e264c278e89e3ae366caddccf2a0861740`；879,932 B；146 条 | 产物 `_source` 记录；上一版为 `f6c69dd7…`、140 条 |
| schema `dump.cs` | SHA-256 `d6bf4b559f62c818ff69baed475cc7ee564708df51cabfe7256da79995f6c9ff`；29,798,525 B | 上一版 29,730,686 B、`3bb46f4b…`；README §3 的行号已按新版更新 |

相关 SO 表本轮指纹（全部 26 个表的 SHA-256/大小/记录数见 `.audit/data-scout/source-fingerprints-20261231.json`）：

| 表 | SHA-256 | 记录数（旧→新） |
|---|---|---|
| `AbilityData.json` | `41c091a9bc01f746bb06af671e4066e264c278e89e3ae366caddccf2a0861740` | 140 → 146 |
| `EquipmentEffects.json` | `fedacecf006a6658c7a6af06c48e5ab18521592e4e4d6f08eec9ed5b55e8ea56` | 157 → 164 |
| `TalentEffects.json` | `3dac598cf09041b5685c12ffecf3a4e68c648eb7331ef9591402ccdcc2288bb3` | 166 → 166 |
| `TalentData.json` | `c7389a9715d89e6ebd3dc938f38ad35e34f1cefb43653e02944f6aedb42e7dae` | 187 → 187 |
| `StatusEffectData.json` | `2faa432993064f09df29d53ef0ae81b6a4af34b25071f8dd02c901fa8d723f57` | 125 → 128 |
| `RuneData.json` | `27bf316416c4e2f111416f3f4dd4167c1ba6d27d2c783e786b71f0414976fd07` | 241 → 241 |
| `RuneSetData.json` | `b92eaca92653b752fb07e79a3152c420343bd34fe3b2d2aa26b2d925275ee53a` | 20 → 20 |
| `ItemData.json` | `a496400be234dd360b0c8c66e27fb437a96d35859429cffee7277382d8051ca5` | 406 → 417 |
| `SlaveData.json` | `97919412ade4278718a273edf78e228ca7e64f58e7c8602af3cfbbf0a559f057` | 69 → 70 |
| `Enemy.json` | `3494eea32c35a387568cb3f0759a31c3bdd533e5c952c10e3a674744115a9a3f` | 76 → 80 |
| `MapData.json` | `e38aae643558ee527908bc9bd53685e9780326a46bdfe0ee6e932ff343d122e1` | 81 → 83 |

**产物对照**

| 指标 | 上一版（旧 SO） | 本轮（新 SO） | 变化 |
|---|---|---|---|
| `abilities` | 140 | 146 | +6 |
| `top_level_effects` | 164 | 172 | +8 |
| `effect_nodes` / `managed_items` | 267 / 267 | 280 / 280 | +13 / +13 |
| `damage_effects` | 105 | 110 | +5 |
| `_unresolved.total` | 314 | 325 | +11 |
| `abilities.json` SHA-256 | `9cf9d8f4d758a34b8f048b0e13b11c247255f338f6db9dcc3124f4a4dfbee307`（355,033 B） | `f1edd8073a1670bcdb1d2b21faed773f0beffaa3b6997b925f920521ca039cd1`（371,320 B） | 旧产物可由 `git show 66d162b:kernel/data/generated/abilities.json` 取回 |
| `_unresolved.json` SHA-256 | `e82f4ae1da976d78abf69b9fc932e49dfacdfee94b1e949f60b90db67a5dfc59` | `dcd5043623c555b64136ba18b91ff817b9081b06cfba3e2a70bda099c264a8ff` | — |

**差异结论**

1. **新增 6 个能力、删除 0 个**：`DefiledKeepReaperBasicAttackMythic`、`WorldBossHydraBite`、`WorldBossHydraFrenzyBite`、`WorldBossHydraToxicBreath`、`WorldBossHydraVenomSpit`、`SlaveHydraMireMiasma`。
2. **pathID 全量重编号**：140 个既有能力的 `_pathid` 均变化（如 `StrongAttack3 65698→67496`、`BasicAttack4 65689→67487`），导致所有资产引用 pathID 同步变化；跨版本比较/关联必须按 `_name`（或名称+上下文），不能按 `_pathid`。这也是产物哈希与 `_unresolved` 的 pathID 集合全变的主因；`__hash__` 是 managed 序列化哈希（见 §9.7），不是 pathID，不随重编号整体变化。
3. **真实数值变化仅 7 处**（另加 8 条原始 SO 层仅 `ChannelManaCost` 混淆字段重写、解码值不变，不在生成物标量差异内）：`FireElementalMeteor` attack_scaling base 4→16、perLevel 0.15→0.5；`FireElementalPyroblast` base 3→9、perLevel 0.1→0.3；`HunterSetRune3_VenomBurst` splash_radius 1.7→2.7、on_hit attack_scaling.base 4.2→8.8；`SorcererSpecial2` lifetime.base 12→15。逐条 path/旧新值见 `version-diff-20261231.json`。
4. **未解析（`_unresolved.json`）314 → 325**：`unresolved_managed_refs=0`、`unknown_effect_types=0`、`malformed_fields=0` 不变；按 `(ability_name, context, fileID)` 忽略重编号 pathID 后，新增 11 条、删除 0 条，全部来自新增能力（`WorldBossHydraBite` 2、`WorldBossHydraFrenzyBite` 2、`WorldBossHydraToxicBreath` 2、`WorldBossHydraVenomSpit` 4、`SlaveHydraMireMiasma` 1）。旧能力资产引用仅随 pathID 重编号，集合不变。性质仍是本切片只加载 `AbilityData` 的 pending 引用，不是导出丢失。
5. **字段 / effect 类型**：`AbilityData`/`DamageEffect`/`LeveledFloat` 等数据字段偏移保持稳定（见 §3）；15 种 effect `__type__` 覆盖全部 280 个节点，**无新增 `__type__`，`DAMAGE_KEY_ORDER` 无需调整**；新 `ItemData` 增加字段（`NoLevelRequirement`，见 §3.1），其余数据层字段变化已记入 §3.1。
6. **混淆方法名重排（重要）**：新 `dump.cs` 中 `Character` 上旧的 `bpv/bqa/bqc/bqd/bqe` 不再以原签名出现；同签名/同邻接结构的新名是 `bqk/bqp/bqr/bqs/bqt`（见 §3.1），`Player`/`Enemy` 的 `bqk/bqp/bqr` 也同步变化。这是代码生成层混淆名不稳定的直接证据：内核不得把旧混淆名或旧行号当作跨版本接口；引用时必须重新按签名/邻接核对，或改用稳定符号/版本化映射。该结论只基于 `dump.cs` 结构比对，不是 IL 身份证明。
7. **自校验新结果**：新 SO 下旧档 `Sorcerer` 仍 2505/2505 组吻合（2 ability、1884 override、619 talent）；`latest`（`Monk-70`，同样旧构建）38/38 组失配（`MonkBasicAttack2` 26 组 0.98、`MonkHeavyAttack3` 6 组 0.7、`MonkSpecial1` 6 组 0.97），但上一版 SO 下同一归档也 38/38 失配，故不是本轮重生成引入；Monk 的等级/符文口径仍未解释，列入未决，不能宣称已修复或归因。
8. **版本口径**：本轮 SO 重生成时（重导瞬间）现有 readout 归档全部来自旧构建 `A70F…`，当时数值自校验只能视为旧档历史对拍/新 SO 兼容性回归；随后（2026-12-31 11:20）新构建归档 `20261231T032021032Z_Sorcerer-70` 落盘，`--self-check` 已判 `[current]`、SO 归属 31/31（见 §9.12）。`--self-check` 在报告中给出 `build_gate`（构建指纹比对忽略大小写：Probe 写大写十六进制、`sha256Hex` 返回小写），旧构建时打印 `[warn]`；退出码保持 0（失配/旧构建是报告内容），产物更新门禁仍是 `--check`。

**本轮验证**：`node tools/gen-data.mjs` 重生成；两次独立输出（`.audit/data-scout/det-v2-a`、`det-v2-b`）与正式产物逐字节一致；`node tools/gen-data.mjs --check` 两行 `[check] OK`、exit 0；`--self-check` 对旧档 Sorcerer 与最新 Monk 均 exit 0 且 `build_gate.status = stale_archive`；缺 DLL 分支 `--game-assembly C:/nonexistent/GameAssembly.dll` 输出 `status = unknown`、`current_game_assembly_exists = false`、`matches_current_game = null`、exit 0。

### 9.12 新构建归档验收（2026-12-31，`gen-data --self-check` 与 `replay-wl`）

- 归档：`20261231T032021032Z_Sorcerer-70`（`manifest.game.assembly_sha256 = AC597E35…`）；`manifest.counts`：`event_lines=43`、`damage_lines=41`、`observation_lines=41`、`dropped*=0`；`native-operands.jsonl`：`wl_enter` 31、`bov_return` 31、`vm_return` 31、`vn_return` 41、`character_bpv_return` 41、`player_bpv_return` 41、`gcr_return` 34、`player_bpz_return` 50、`bpy_return` 50。
- 生成器口径更新（2026-12-31）：① 构建指纹比对统一小写（此前 `AC…` vs `ac…` 误判 `stale_archive`）；② 归档配对改为「一次 wl 调用可循环多目标」——组内每个 `vn_return` 轮次对应一条非 DOT 事件（旧档 1 轮/组自动兼容）；③ `--self-check` 报告增列 `命中轮`/`配对轮`。
- `--self-check` 结果：构建匹配=是 `[current]`；`wl 组=31（命中轮=41）, 非 DOT damage 事件=41, DOT=0, 配对组=31, 配对轮=41`；`raw_damage_type` 一致 41/41；`owner 数值一致=31, 不一致=0`（override 24 组 recorded 3.075 + 7 组 recorded 0.5，均归 `SorcererSetRune3_Effect3@5760` 覆盖 `SorcererStrongAttack3@67496`；有效等级 22 = base 10 + 符文授予 12；`AbilityData` 候选在 manifest 等级 70 下命中 0 组、有效等级下 24 组但为被覆盖阴影）。
- 同步：`node tools/gen-data.mjs --check` 两行 `[check] OK`（生成物未变：`_source sha 41c091a9…`）；`node tools/replay-wl.mjs` 31/31 组、41/41 轮通过（`docs/recon/newbuild-readout-validation.md`）。自校验数值仍只覆盖 `AbilityData` 切片；本轮已生成其余 9 表数据（§10），但其参与伤害计算的数值自校验与新机制样本仍待补。

## 10. 扩表生成器：其余核心表（2026-12-31）

> 状态：已落地。`tools/gen-data.mjs` 在能力切片之外读取 9 张源表，产出 9 个表产物与 `_unresolved_tables.json`；连同 §9 的 `abilities.json`、`_unresolved.json`，`kernel/data/generated/` 下共 12 个产物，`--check` 覆盖全部 12 个。`_generator.version` 仍为 1；各表 schema 见 §10.1。生成物不得手改，本章统计与指纹绑定本节所列源文件。

### 10.1 输入表、产物与源指纹

源目录仍为 `C:\Code\Deskrawl-Reverse\data\so_dump`（只读）；连同 §9 的 `AbilityData.json` 共 10 张源表。`_source` 写入每个表产物，`_unresolved_tables.json` 的 `_sources` 记录其中 9 张新表。

| 源表 | 产物（`kernel/data/generated/`） | schema | 源记录数 | 源 SHA-256（字节） | 产物 SHA-256（字节） |
|---|---|---|---:|---|---|
| `AbilityData.json` | `abilities.json` | `deskrawl-kernel/abilities@1` | 146 | `41c091a9bc01f746bb06af671e4066e264c278e89e3ae366caddccf2a0861740`（879,932） | `f1edd8073a1670bcdb1d2b21faed773f0beffaa3b6997b925f920521ca039cd1`（371,320） |
| `StatusEffectData.json` | `status_effects.json` | `deskrawl-kernel/status-effects@1` | 128 | `2faa432993064f09df29d53ef0ae81b6a4af34b25071f8dd02c901fa8d723f57`（294,511） | `777799c6c28fbee3bc0b10c0fc994b611da3ce079b0de2fde2ac5a31c60aad97`（191,806） |
| `TalentData.json` | `talents.json` | `deskrawl-kernel/talents@1` | 187 | `c7389a9715d89e6ebd3dc938f38ad35e34f1cefb43653e02944f6aedb42e7dae`（103,153） | `2250ee2201e79d82896ff6d1c6c5ce98ff833735b9b329396609d387eb6489f6`（92,688） |
| `TalentEffects.json` | `talent_effects.json` | `deskrawl-kernel/talent-effects@1` | 166 | `3dac598cf09041b5685c12ffecf3a4e68c648eb7331ef9591402ccdcc2288bb3`（224,515） | `95905d39b7caa0da03782d175f364f513682b3d39266845d911c8f03c4982f6e`（134,450） |
| `EquipmentEffects.json` | `equipment_effects.json` | `deskrawl-kernel/equipment-effects@1` | 164 | `fedacecf006a6658c7a6af06c48e5ab18521592e4e4d6f08eec9ed5b55e8ea56`（118,985） | `fddd6c8ab1435a108e5093e808f37bca711996187d2be88899187d880a14a2a9`（112,176） |
| `RuneData.json` | `runes.json` | `deskrawl-kernel/runes@1` | 241 | `27bf316416c4e2f111416f3f4dd4167c1ba6d27d2c783e786b71f0414976fd07`（477,131） | `aa8866c979550a868dc6bdb2cefc9ba537d45bb1d19a3e073d3c5cc580d33565`（454,615） |
| `RuneSetData.json` | `rune_sets.json` | `deskrawl-kernel/rune-sets@1` | 20 | `b92eaca92653b752fb07e79a3152c420343bd34fe3b2d2aa26b2d925275ee53a`（19,655） | `6081816eab6bda1c00f5104e51788473cb21d886aebd8fcbf6ececf4d1b5a5e2`（18,527） |
| `ItemData.json` | `items.json` | `deskrawl-kernel/items@1` | 417 | `a496400be234dd360b0c8c66e27fb437a96d35859429cffee7277382d8051ca5`（580,564） | `4152a9720a86cc8bb1092253149b613a2b48e08981304d0577592165565c2679`（648,374） |
| `GemData.json` | `gems.json` | `deskrawl-kernel/gems@1` | 42 | `f7148c0e21bb1f81359be67f115d447ed3fe472d8f71fb766d15fd9927e23cd9`（67,226） | `bd284c2f4d1adbb365c1871e334e469e26c0bb53c52e84bd2e32deb32331859d`（79,019） |
| `HeroData.json` | `heroes.json` | `deskrawl-kernel/heroes@1` | 4 | `a1df06e80630b7eff84722085d501daa4f6fb80d245f65de6fb38e822b33edd8`（4,918） | `88b541b7a535a3478144267baec1c2889acd5cc64e4e3d0ac2c0f6a866ee83c4`（6,619） |

- 未解析表：`_unresolved_tables.json`，schema `deskrawl-kernel/tables-unresolved@1`，435,658 B，SHA-256 `a3a6a9831d6627c2feba71b61e60a2426f069858554ecee0fc2a13df3a90c37c`；`_sources` 为上述 9 张新表。
- 能力切片的 `_unresolved.json`：60,690 B，SHA-256 `dcd5043623c555b64136ba18b91ff817b9081b06cfba3e2a70bda099c264a8ff`；与扩表报告分开，不合并计数。

### 10.2 各表 schema 与转换口径

统一外形：`{ _schema, _generator, _source, counts, <recordsKey>[] }`；记录数组键分别为 `status_effects`、`talents`、`talent_effects`、`equipment_effects`、`runes`、`rune_sets`、`items`、`gems`、`heroes`，与产物文件名一致。`counts` 固定字段为 `records, managed_items, effect_nodes, damage_effects, by_type`。`_unresolved_tables.json` 外形为 `{ _schema, _generator, _sources[], counts{tables, unresolved_managed_refs, unknown_effect_types, malformed_fields, unresolved_asset_refs, total, by_table}, unresolved_managed_refs[], unknown_effect_types[], malformed_fields[], unresolved_asset_refs[], notes[] }`。

记录规范化（与能力切片同一套逻辑，不新增解释性字段）：

- 每条记录为 `{ _pathid, _name, ... }`，字段名转 `snake_case`，按源字段顺序输出；数组顺序保持源顺序；记录按 `_pathid` 升序排序。跳过 `_file` 与 `_managedRefs`。
- `ObscuredFloat {value, hash, hiddenValue, cryptoKey}` → 解码后的有限数值 `value`；`LeveledFloat {Base, PerLevel}` → `{ base, perLevel }`，由内核决定等级公式。
- 托管引用按 `_managedRefs.__items__` 展开为内联对象并**保留 `__type__`** 与 `__hash__`，不输出 `__managed_ref_hash__` 占位。资产引用保持 `{ fileID, pathID }` 原样。
- `DamageEffect` 继续按 §9.3 校验输出：`__type__`、`attack_scaling{base, perLevel}`、`base_damage`、`damage_type`、`can_crit`、`is_direct`、`source_hit_fraction`、`move_stutter`、`suppress_target_hit_vfx` 等；枚举保持真源整数，不翻译成名称。
- 已知托管类型共 33 种：能力切片的 15 种 AbilityEffect 子类、`StatScaledDamageEffect`、17 种 StatusEffectBehavior 子类；本轮扩表未出现未知 `__type__`。`TalentEffects`/`EquipmentEffects` 的 `_class` 多态类名原样保留。

各表用途与关键结构（字段全集见产物）：

- `status_effects`（`StatusEffectData`）：`duration`、`tick_rate`、`behaviors[]` 等；`behaviors[]` 是多态托管节点（20 种 `__type__`），`DamageEffect` 2 条、`StatScaledDamageEffect` 1 条。
- `talents`（`TalentData`）：`max_points`、`level_requirement`、`prerequisite`、`exclusive_group`、`is_locked_in_demo`、`stat_modifiers`、`effects` 等，无托管节点。
- `talent_effects`（`TalentEffects`）：按 `_class` 区分的托管效果树，3 种 `__type__`（`ApplyStatusEffectEffect`、`DamageEffect`、`GainManaEffect`）。
- `equipment_effects`（`EquipmentEffects`）：按 `_class` 区分的托管效果树（含 `EquipmentEffect_AbilityEffectOverride`、`StaggeredStrikesEffect` 等 9 种 `__type__`）；套装/装备效果通过 `effects` 引用指向这里。
- `runes`（`RuneData`）：物品字段 + `attributes[]`、`effects[]`（当前 dump 全为空）、`set`、`allow_duplicate_equip`；`ability_levels[].ability.pathID` 等引用保留。
- `rune_sets`（`RuneSetData`）：`bonuses[] { required_count, modifiers[], effects[], ability_levels[] }`；`modifiers[].stat/type` 为真源整数。
- `items`（`ItemData`）/ `gems`（`GemData`）：物品基础字段；`gems` 带三类 `bonuses`；`heroes`（`HeroData`）：`hero_name`、`abilities[]`、`starting_weapon`、`icon` 等。

### 10.3 本次扩表统计

| 源表 | records | managed_items | effect_nodes | damage_effects | 未解析资产引用 |
|---|---:|---:|---:|---:|---:|
| `StatusEffectData` | 128 | 130 | 130 | 2 | 186 |
| `TalentData` | 187 | 0 | 0 | 0 | 346 |
| `TalentEffects` | 166 | 26 | 26 | 7 | 145 |
| `EquipmentEffects` | 164 | 42 | 42 | 18 | 187 |
| `RuneData` | 241 | 0 | 0 | 0 | 513 |
| `RuneSetData` | 20 | 0 | 0 | 0 | 53 |
| `ItemData` | 417 | 0 | 0 | 0 | 765 |
| `GemData` | 42 | 0 | 0 | 0 | 42 |
| `HeroData` | 4 | 0 | 0 | 0 | 71 |
| **9 表合计** | **1369** | **198** | **198** | **27** | **2308** |

- 扩表新增 `DamageEffect` 共 27 条：`StatusEffectData` 2、`TalentEffects` 7、`EquipmentEffects` 18；另有 `StatusEffectData` 的 `StatScaledDamageEffect` 1 条。9 表所有记录的托管节点均可达（130/130、26/26、42/42），`missing=0`、`orphan=0`。
- 能力切片保持 §9.6：146 条能力、280 个节点、110 条 `DamageEffect`、未解析 325 条（仅资产引用，managed/unknown/malformed 均为 0）。能力切片与扩表的资产引用分别记录在两个未解析文件中。

### 10.4 未解析口径

- `_unresolved_tables.json`：`total=2308` = `unresolved_managed_refs 0` + `unknown_effect_types 0` + `malformed_fields 0` + `unresolved_asset_refs 2308`。分表资产引用数见 §10.3；`counts.by_table` 同时给出每表 `records/managed_items/effect_nodes/damage_effects` 与四类未解析数。
- 资产引用按“保留引用、不跨表解析”处理，因此**全部**资产引用都列入 `unresolved_asset_refs`；报告中的数量是生成物实际保留的引用数（含托管节点内的嵌套引用），不是“目标表缺失数”。`ability_pathid`/`record_pathid` 等定位字段与 `context`/`fileID`/`pathID` 用于回查。
- `unresolved_managed_refs` 只记 `__managed_ref_hash__` 在所属记录 `_managedRefs.__items__` 中未命中或成环；`unknown_effect_types` 只记 `__type__` 不在已核对 33 种类型内；`malformed_fields` 只记 `DamageEffect` 必填字段问题、`ObscuredFloat` 缺有限数值或字段名冲突。三者当前均为 0。
- 当前 SO 的所有新表字段均只含 `ObscuredFloat`，未发现其他混淆数值类型；`Enemy`/`SlaveData` 尚未纳入本轮（`ObscuredInt`/`Long` 解码不在当前生成器内）。

### 10.5 确定性、验证与版本口径

- **确定性**：2026-12-31 重生成后，两次独立 `--out .audit/data-scout/det-task20-a` / `det-task20-b` 与正式 `kernel/data/generated` 的 12 个产物逐个 SHA-256 一致；`node tools/gen-data.mjs --check` 12 行 `[check] OK`、退出码 0。产物均无时间戳；`abilities.json`、`_unresolved.json` 与扩表前的哈希逐字节相同（`f1edd807…`、`dcd50436…`）。
- **回归**：`npm test` 全部通过（0 失败）；能力切片自校验结果与 §9.12 一致。
- **版本口径**：`--self-check` 绑定的归档为 `20261231T032021032Z_Sorcerer-70`（`manifest.game.assembly_sha256 = AC597E35…`），当前 `GameAssembly.dll` 的 SHA-256 为 `ac597e3569650fb4c7f5a00dcdd78c92feefe3c66bacec8981326fc60c24cd2b`，`build_gate.status = current`。若之后游戏再次更新，必须以 `build_gate` 为准；归档若标 `stale_archive`，其数值对拍只是旧构建历史参考，不能当作当前 SO 的验收。`--self-check` 的退出码 0 只表示报告生成成功（失败/失配写在报告里），产物更新门禁是 `--check`。
- **自校验实测**：`--self-check --json` exit 0；`wl` 组 31（命中轮 41）、非 DOT damage 事件 41、配对组 31 / 配对轮 41、`raw_damage_type` 一致 41/41、`owner` 数值一致 31/31（override 24 组 recorded 3.075 + 7 组 recorded 0.5，全部归 `EquipmentEffects/5760/SorcererSetRune3_Effect3` 覆盖 `SorcererStrongAttack3@67496`；有效等级 22）。SO 侧扫描 `DamageEffect` 共 137 条（AbilityData 110 / EquipmentEffects 18 / TalentEffects 7 / StatusEffectData 2），`so_scan_invalid=[]`。
- **自校验边界**：数值自校验仍只做能力切片；扩表的 `DamageEffect` 已机械展开和校验字段，但尚未接入 `wl` 回放或数值对拍（见 §10.7）。

### 10.6 用法与复现

```powershell
node tools/gen-data.mjs                 # 读 so_dump，写全部 12 个产物
node tools/gen-data.mjs --check         # 重算并逐字节比较 12 个产物（不写盘）
node tools/gen-data.mjs --self-check    # 生成/检查之外，只读归档与 side table 做能力切片自校验
node tools/gen-data.mjs --out .audit/data-scout/trial-generated   # 全部产物写到 .audit
```

`--so-dump <dir>` 可覆盖输入目录（默认只读 `C:/Code/Deskrawl-Reverse/data/so_dump`）；`--check` 对 `--out` 指定的目录同样生效。内核运行时只读 `kernel/data/generated/`，生成器不写参考仓；复现只需 `node tools/gen-data.mjs`。

### 10.7 未决

1. **`Enemy`/`SlaveData` 等表未纳入**：当前生成器只解析 `ObscuredFloat`；要纳入敌人基础值/敌人技能需先按 Probe `Core/ObscuredValue.cs` 实现 `ObscuredInt`/`ObscuredLong` 解码，并确认这些表字段是否在伤害链上被读取。`AffixRollTable` 为对象非数组、`GameConfig` 等配置表不在本轮。
2. **资产引用未做跨表解析**：9 表 2308 条资产引用全部保留并登记，未判断 `fileID/pathID` 是否命中 so_dump 中的目标记录；`RuneData.Effects` 当前 dump 全为空，不能据此断言没有效果。后续若内核要按引用 join，需要单独的跨表解析层，不能把“保留引用”当成“已解析”。
3. **未解析报告分片**：能力切片 `_unresolved.json`（325）与扩表 `_unresolved_tables.json`（2308）各自独立；全量合计 2633 条，但当前没有合并报告，内核消费前需决定按表读取还是统一索引。
4. **非 `AbilityData` 的 `DamageEffect` 尚未对拍**：`StatusEffectData` 2 条、`TalentEffects` 7 条、`EquipmentEffects` 18 条已生成并保留字段，但未接入 `wl` / `bqa` 数值自校验；其等级基准（天赋点数、套装/装备等级、状态层数等）也未验证。
5. **枚举名与字段语义**：枚举仍为真源整数（`modifiers[].stat/type`、`damage_type` 等），尚无 `enums.json` 或统一名称源；`RuneData.attributes[].value` 等 `LeveledFloat` 的等级基准（符文等级/角色等级/其他）未验证，生成器只保留 `{base, perLevel}`。
