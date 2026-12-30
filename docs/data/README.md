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
- **线索**：`ability_ptr=1C9D4C63C40` ↔ `source-4` ↔ `AbilityData._name="SorcererStrongAttack3"`（显示名 `Lightning Storm`，`_pathid=65698`，`DamageType=3`）。
- 限制：归档本身没有 pointer → 资产的直接映射表；该对应是交叉计数推断，且同一 `ability_ptr` 下有 3 个不同 `effect_ptr`（2 个 `DamageType=3`、1 个 `DamageType=1`，`base_damage=0`、`can_crit=1`）。需要后续用 `nameCache`/运行时指针表或新探针证据确认，不能当已证结论。

## 6. 旧引擎 `calc/engine/data.js` 的数据组织（只读对照）

- 单文件 IIFE：`window.DESKRAWL_DATA = (function(){ ... })();`，约 1211 行 / 90 KB；人工维护的静态表与由 `tools/build-mechanics.mjs` 生成的 mechanisms/skill-geom 区块混在同一个文件里，用 `generated:* start/end` 注释配对 gate。
- 顶层数据：`VERSION`、`ELEMENTS`、`CLASSES`、`MINIONS`、`LEGENDARIES`、`AFFIXES`、`ENCOUNTERS`、`ENEMIES`、`CONSUMABLES`、`PATCHES`、`MECHANICS`、`TALENT_STRUCT`、`SKILL_GEOM`、`GEMS`（`GRADES/FAMILIES/SLOT_TYPE/SLOT_CAP/CONFIG/KEY_TO_SLOT`）等；看导出的分配对象即可。
- 可借鉴：技能显示名 ↔ 内部 id 的别名字典思路、枚举分组、modifier 表示；**不借鉴**：手工巨型表、与旧引擎语义绑定的字段、以及在 `bridge.mjs` 里那种手工拼接乘区的做法。新内核的数据必须是生成物或明确指向 SO 的只读派生层。

## 7. 数据层方案建议

**推荐：生成器 + 提交生成物；内核运行期只读 `data/generated/`。**

- `tools/gen-data.mjs`（唯一写入口）只读 `C:\Code\Deskrawl-Reverse\data\so_dump`（默认该绝对路径，支持 `--so-dump <dir>` 覆盖；**只读，不写参考仓**），产出 `kernel/data/generated/*.json`。当前首个生成器产出 `abilities.json` 与 `_unresolved.json`；其余表后续沿用同一目录/同一工具扩展。每个产物顶层自带 `_source`/`_generator` 溯源块，本切片不另设 `_manifest.json`。
- 内核 `src/**` 只按相对路径加载 `kernel/data/generated/*.json`，**不出现 Reverse 绝对路径**；生成物是提交到本仓、可审查、可复现的派生产物。
- 生成物不得手改；每个产物顶层 `_source` 记录输入 SO 文件名/SHA-256/字节数/记录数，`_generator` 记录工具与版本；输出按 `_pathid` 排序、不含时间戳。工具支持 `--check` 重算并与磁盘逐字节比较（`--out` 可写到 `.audit/` 做试跑，不覆盖正式生成物）。这是少数值得保留的硬约束（可复现与防手改），不要扩散成多余门禁。
- 生成器做规范化：把 `_managedRefs` 展开为有序 `effects[]`/`behaviors[]` 并保留 `__type__`；把资产引用解析为 `pathId` 并附带未解析清单；厘清 `LeveledFloat` 的结构（保留 `base`/`perLevel`，由内核决定等级取值公式）；保留源 `_name`、`_pathid`、显示名；枚举数值保留真源整数（DamageType/StatType/AbilityTag 的名称表应有单一来源，由生成器从 `dump.cs` 生成或统一维护在 `data/generated/enums.json`，避免内核硬编码与文档多处漂移）。
- 首个切片若时间紧，可以**首个切片也坚持「内核只读生成物」**，仅把生成器做薄（先覆盖 AbilityData/StatusEffectData/TalentData/TalentEffects/EquipmentEffects/RuneData/RuneSetData/ItemData/GemData 及所需枚举/敌人基础值）；不建议把 direct-read 写进内核运行时——那会让内核依赖参考仓绝对路径与参考仓此刻状态，也无法冻结回归基线。允许在 `.audit/` 的临时探针里直接读 `so_dump`，但不得被内核 import。
- 运行时读数（readout）**不进**生成物：归档是带时间戳的验收证据，由验收脚本从配置的游戏目录读取；需要时生成物只记录机制常数/枚举，不复制观测值。

**不推荐的替代**

- 内核运行时直接读 `so_dump`：省一步但引入硬编码绝对路径、以及对 Reverse 当前内容的隐式耦合；且 `_managedRefs`/Obscured/资产引用的规范化要在每次加载时重复做，回归不可冻结。
- 继续用 `calc/engine/data.js` 式手工单文件：违反「生成物不得手改 / 同一信息单一可写入口」，且会把旧引擎语义和手工表带进来。

## 8. 未决与待验证

1. **pointer → 资产映射**：自校验已把规则跑通为 `ability_ptr → wl_seq 的 damage.source_id → manifest.dictionaries.sources[].name → AbilityData._name → _pathid`（`1C9D4C63C40 ↔ SorcererStrongAttack3@65698`、`1C9D4C5FA80 ↔ SorcererBasicAttack4@65689`），并有计数、伤害类型与数值链路支持；但归档/SO 仍没有 pointer → 资产的直接映射表，`_pathid` 是资产路径 ID 不是运行时指针，故这是**名称桥接的推断**，不是指针身份证明。不写死进内核数据（详见 §9.9）。
2. **同一 ability_ptr 的多 effect_ptr 归属**：同一技能入口下出现 3 个 effect_ptr（含两种 DamageType）；需要将每个 `effect_ptr` 对应到具体 `DamageEffect`（SO pathID/hash）及触发链（StaggeredStrikes 等 Proc），否则逐操作数对拍时无法判定用哪条 AttackScaling。
3. **AttackScaling 运行时编码**：生成器自校验已按内存布局读出 `Base`/`PerLevel` 的 `(hash,hiddenValue,cryptoKey)` 三元组，并在 2505 个 wl 组上与 SO 的 `DamageEffect.AttackScaling` 对应；`base_damage=0` 与 SO `BaseDamage` 的关系仍未核实（两者是独立项，不可默认一个覆盖另一个）。运行时字节布局的通用解码仍以 Probe `ObscuredValue.cs` 为准。
4. **`SuppressVFX` 语义落点**：readout `suppress_vfx` 对应 `AbilityData.SuppressTargetHitVFX` 还是 `DamageEffect.SuppressTargetHitVFX`，或两者取或，需 IL/探针核对。
5. **`pools`/`conversions` 字段语义**：池名缩写与 `conversions` 细字段目前只知消费方式（`bridge.mjs`），未逐项对照 `dump.cs`；内核数据层不应臆造映射。
6. **so_dump 的版本来源**：导出物本身未见 buildId 元数据；生成器 manifest 应记录 Reverse 仓 commit/导出来源，避免内核生成物与游戏版本错配。
7. **未解析资产引用**：`RuneSetData`/`TalentData` 等存在少量 `pathID` 未命中，生成器应先输出未解析报告，再决定是数据缺口还是反向导出缺口。AbilityData 首个生成物另有 314 个资产引用未解析，属本切片只加载 AbilityData 的预期口径（见 §9.4）。
8. **枚举单一来源**：`DamageType` 已由 `dump.cs` L376472 起确认（0..5）；`StatType`/`AbilityTag`/modifier 枚举须决定由生成器从 `dump.cs` 还是从 `02` 文档生成 `enums.json`，禁止内核手抄一份后与文档漂移。
9. **天赋等级口径**：自校验中 `TalentEffects/66505`（`Burning Enemy Kill Explode`）的 9 用 `live.talents[].points=1` 代入 `bah` 数值吻合；这只是 points 基准的数值一致，天赋 `LeveledFloat` 的等级口径（点数/等级/其他）未在 IL/探针上独立确认。
10. **覆盖效果的实际执行归属**：`StrongAttack3` 的 3.075 同时匹配自身 `AbilityData` 与激活 6pc 覆盖效果的 `0200…`（同签名、同有效等级数值）；自校验按「激活覆盖优先」归给 `EquipmentEffects/5727`，但每个 `effect_ptr` 实际落入 OverrideEffects 树的哪一项仍需运行时证据；阴影候选不能仅靠数值区分。
11. **有效等级模型**：本归档按 `LearnedAbilities.Level + RuneData.AbilityLevels 授予` 得 StrongAttack3 L22 / BasicAttack4 L10，与记录一致；`RuneSetData.Bonuses[].AbilityLevels` 在本归档激活奖励中均为空未建模。其他职业/归档是否还有套装授予能力等级、EveryNRuneLevels 的边界口径需扩样验证。

## 9. 首个生成器：`tools/gen-data.mjs`（AbilityData → 内核生成物）

> 状态：v1 已落地（`_generator.version = 1`；schema `deskrawl-kernel/abilities@1`）。本切片只覆盖 `AbilityData`；其余表按 §7 逐步追加，生成物不得手改。

### 9.1 用法

```powershell
node tools/gen-data.mjs                 # 读 so_dump，写 kernel/data/generated/abilities.json 与 _unresolved.json
node tools/gen-data.mjs --check         # 重算并与磁盘产物逐字节比较（不写盘）
node tools/gen-data.mjs --self-check --archive 20261230T005441804Z_Sorcerer-70
node tools/gen-data.mjs --self-check --archive 20261230T005441804Z_Sorcerer-70 --json
node tools/gen-data.mjs --out .audit/data-scout/gen-try   # 试跑到 .audit，不覆盖正式生成物
```

CLI 选项（`--help`）：`--so-dump <dir>`（默认 `C:/Code/Deskrawl-Reverse/data/so_dump`，只读）、`--out <dir>`（默认本仓 `kernel/data/generated`）、`--check`、`--self-check`、`--archive <name|dir>`（默认取 readout 根下最新含 manifest/events/native-operands 的归档）、`--readout-root <dir>`、`--json`（自校验只输出 JSON）、`--help`。

### 9.2 输入、输出与溯源

- 输入（只读）：`AbilityData.json`（源文件 SHA-256 记入产物 `_source.sha256`）。`--self-check` 额外只读 `RuneData/RuneSetData/EquipmentEffects/TalentData/TalentEffects/StatusEffectData` 等 side table 及 readout 归档；这些不进入生成物。
- 输出：`kernel/data/generated/abilities.json`、`kernel/data/generated/_unresolved.json`。工具是唯一写入口；`--check` 通过即磁盘生成物与当前生成器/输入 SO 一致。
- 顶层溯源字段：`_schema`、`_generator {tool, version}`、`_source {file, sha256, bytes, records}`；**不含生成时间戳**，输出按 `_pathid` 升序，Effects 数组保持源记录 `Effects[]` 的顺序、内层数组保持源顺序。

### 9.3 `abilities.json` schema

顶层：`{ _schema:"deskrawl-kernel/abilities@1", _generator, _source, counts, abilities[] }`。

```jsonc
// 节选：SorcererStrongAttack3@65698；完整产物见 kernel/data/generated/abilities.json
{
  "_pathid": 65698,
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
| `unresolved_asset_refs` | 生成物中原样保留的资产引用 `{ability_pathid, ability_name, context, fileID, pathID}`；本切片只加载 AbilityData，VFX/SFX/Prefab/StatusEffect 等目标未解析 | **否**：不是伤害数值，也不是导出丢数据；引用已保留，留给后续表解析（314） |

`unresolved_asset_refs` 的 `context` 如 `Effects[0].impact_vfx_prefab`、`Effects[0].on_hit_effects[0].impact_vfx_prefab`，可按能力 `_name` 与路径回查。`total = 上述四项之和`。

### 9.5 确定性、溯源与复现留痕

- 两次独立 `--out .audit/data-scout/det-run-a` / `det-run-b` 与正式 `kernel/data/generated` 的 `abilities.json`、`_unresolved.json` 逐字节 SHA-256 一致；`node tools/gen-data.mjs --check` 输出两行 `[check] OK`、退出码 0。
- 留痕（`.audit/` 已 gitignore）：`.audit/data-scout/determinism-and-selfcheck.txt`（时间、两次运行/正式产物哈希、check 与自校验全文）、`selfcheck-20261230T005441804Z_Sorcerer-70.txt` 与同名 `.json`（机器可读，由 `--json` 产出）。
- 复现只需 `node tools/gen-data.mjs`；产物哈希随生成器/输入变化，以留痕和 `--check` 为准，不写进文档正文。

### 9.6 本次产物统计

- `abilities.json`：`abilities=140`、`top_level_effects=164`、`effect_nodes=267`、`damage_effects=105`、`managed_items=267`。
- `by_type`：`ApplyStatusEffectEffect 74`、`DamageEffect 105`、`DashEffect 3`、`EveryNthCastEffect 3`、`GainManaEffect 2`、`HealEffect 7`、`KnockbackEffect 3`、`PullEffect 1`、`ReviveAllEffect 1`、`SpawnBeamEffect 3`、`SpawnGroundZoneEffect 6`、`SpawnParticleAoEEffect 10`、`SpawnProjectileEffect 40`、`SpawnTransientCharacterEffect 2`、`StaggeredStrikesEffect 7`。
- `_unresolved.json`：`total=314` = `unresolved_managed_refs 0` + `unknown_effect_types 0` + `malformed_fields 0` + `unresolved_asset_refs 314`。
- 源 `AbilityData.json`：`sha256=f6c69dd704f73aa0513766b680b56a571720ccc7e45a1f948ef74d98d75b5271`、140 条记录。

### 9.7 自校验方法：AttackScaling、等级与四表签名

自校验只读归档 `20261230T005441804Z_Sorcerer-70`（`manifest.build.hero=Sorcerer`、`build.level=70`）与上述 side table；不写回生成物。

1. **配对 wl 组与伤害事件**：`native-operands.jsonl` 中每个 `wl_seq` 的 `wl_enter` 为一个 wl 组（2505 个），取同组最小 `seq` 的 `bov_return.scaling` 为记录值；`events.jsonl` 取 `is_dot=false` 的 damage 事件（2505 条；DOT 161 条不计），两组各按自身顺序配对。配对 `raw_damage_type` 2505/2505 一致，每组都有首条 `bov_return`。
2. **`attack_scaling_hex` → 三元组**：按 §3.2 的内存布局（小端 i32）读出 `Base`/`PerLevel` 的 `(hash, hiddenValue, cryptoKey)`，与 SO 四表（`AbilityData`、`EquipmentEffects`、`TalentEffects`、`StatusEffectData`）全部 `DamageEffect.AttackScaling` 的同名三元组比对（共扫 132 个：105/18/7/2，`so_scan_invalid=0`）。`attack_scaling_hex` 的 `hash` 等字段即 SO 的 `hash` 等字段，**不是** `value`；数值由 `(level, base, perLevel)` 计算。
3. **等级模型**：
   - `LeveledFloat.bah(level) = f32(f32(perLevel * f32(max(0, level-1))) + base)`；预测值 `base_value = f32(f32(mst) + bah(level))`，与记录 `bov.scaling` 比较（本归档所有组 `mst=0`）。
   - `manifest.build.level=70` 是**角色等级**，不能直接代入能力 `LeveledFloat`。
   - 能力有效等级 = `save.LearnedAbilities[AbilityName].Level` + `live.runes × RuneData.AbilityLevels` 的授予；授予按 `Levels + floor(runeLevel / EveryNRuneLevels)`（`EveryNRuneLevels<=0` 时只取 `Levels`）累加；`RuneSetData.Bonuses[].AbilityLevels` 本归档激活奖励均为空（未建模计数 0）。
   - 本归档 `live.runes` 为 6 件 `SorcererSetRune3_1.._6`（6 级）；其中 `_1`、`_2` 的 `RuneData.AbilityLevels` 指向 `AbilityData` 65698（StrongAttack3），`Levels=4, EveryNRuneLevels=3` → 每件 `4 + floor(6/3) = 6`，合计 +12。故 `StrongAttack3 = 10 + 12 = 22`、`BasicAttack4 = 10 + 0 = 10`。
4. **归属判定**（优先级）：激活套装覆盖效果（`EquipmentEffect_AbilityEffectOverride`，`OverrideEffects` 树内的 `EquipmentEffects` DamageEffect）> 目标能力自身 `AbilityData` DamageEffect > `TalentEffects`（经 `TalentData.Effects` 反查 owner、用 `live.talents[].points` 预测）> 其他外部表 > `unmatched`。同一签名可能同时命中自身与覆盖（见 §9.8 阴影候选）。

### 9.8 自校验结果

**总量**：wl 组 2505、非 DOT damage 2505、配对 2505（`raw_damage_type` 一致 2505/2505）。SO 侧归属：`ability=2 组`、`override=1884 组`、`talent=619 组`；`owner 数值一致=2505`、`不一致=0`。`AbilityData` 候选在 manifest 等级（70）下命中 **0 组**；在能力有效等级下命中（忽略覆盖）**479 组** = 477（StrongAttack3 被覆盖的阴影候选）+ 2（BasicAttack4 自身）。

| `ability_ptr` | 映射能力（`_pathid`） | 记录 `bov.scaling`（组数，dt） | 归属（表 / 记录 / `__hash__`） | 等级口径与结果 |
|---|---|---|---|---|
| `1C9D4C63C40` | `SorcererStrongAttack3`（65698） | `9`（618，dt=1/fire） | `TalentEffects / 66505 / Burning Enemy Kill Explode / 9a00d484205d4954`（TalentData `SorcererTalent15@66621`） | `live.talents[].points=1` → `9` ✓（L70 会得 15.9，不符）；口径见 §8.9 |
| `1C9D4C63C40` | 同上 | `3.075`（477，dt=3/lightning） | `EquipmentEffects / 5727 / SorcererSetRune3_Effect3 / 0200be5306862f73`（覆盖） | 有效 L22 → `3.075000047683716` ✓；同签名阴影候选 `AbilityData/65698/9900e0509e106a26`（L22 也 = 3.075） |
| `1C9D4C63C40` | 同上 | `0.5`（1407，dt=3/lightning） | `EquipmentEffects / 5727 / SorcererSetRune3_Effect3 / 0400be5306862f73`（覆盖） | 有效 L22 → `0.5` ✓；该值 `perLevel=0`，L70 与 L22 都得 0.5，等级不能区分归属，归属依据是激活覆盖与签名 |
| `1C9D4C5FA80` | `SorcererBasicAttack4`（65689） | `9`（1，dt=1/fire） | `TalentEffects / 66505`（同上，天赋） | `points=1` → `9` ✓ |
| `1C9D4C5FA80` | 同上 | `0.875`（1，dt=3/lightning） | `AbilityData / 65689 / SorcererBasicAttack4 / c000b0372f317310` | 有效 L10 → `0.875` ✓（L70 会得 2.375，不符） |
| `1C9D4C5FA80` | 同上 | `0.78000003`（1，dt=1/fire） | `AbilityData / 65689 / SorcererBasicAttack4 / c100b0372f317310` | 有效 L10 → `0.7800000309944153` ✓（L70 会得 1.98，不符） |

**关键结论**：

- `StrongAttack3` 的 `3.075` 与 `0.5` 两个记录签名在当前激活配置下归属 6pc 套装覆盖效果 `SorcererSetRune3_Effect3@5727`（`OverrideEffects` 的 `0200…`/`0400…` 两个 DamageEffect），不是能力自身直接执行；其自身 `9900…` 的 3.075 只是被覆盖的阴影候选（同签名同值，单靠数值无法区分）。
- `StrongAttack3` 与 `BasicAttack4` 的 fire `9` 都来自天赋 `Burning Enemy Kill Explode@66505`（`SorcererTalent15`，live points=1），该效果 `suppress_target_hit_vfx=true`；自校验按 points=1 吻合，**天赋等级口径未独立确认**。
- `BasicAttack4` 未被套装覆盖；它的两个 `DamageEffect`（`c000…`：0.65/0.025，dt=3；`c100…`：0.6/0.02，dt=1）分别在有效等级 10 给出 0.875 与 0.78；一条能力可带多个 DamageEffect，各按伤害类型/签名区分。
- `EquipmentEffects` 的 4pc 奖励 `SorcererSetRune3_Effect2@5726`（`EquipmentEffect_AbilityStrikeSplash`，目标 65698）与 2pc 属性奖励不产生单独 DamageEffect，不进入本次归属。

### 9.9 `ability_ptr → AbilityData` 的映射规则与缺口

- **归档中的可观察规则**：`wl_enter.ability_ptr` → 同 `wl_seq` 组配对的 damage 事件 `source_id` → `manifest.dictionaries.sources[source_id]`（`kind="ability"`、`runtime_type="AbilityData"`）的 `.name` → `AbilityData._name` → `AbilityData._pathid`。`_pathid` 是资产路径 ID，**不是**运行时指针；归档与 SO 都没有指针 → 资产的直接字段。
- **本归档的实例**：`1C9D4C5FA80` 有 3 个 wl 组，source 全为 `source-9`（`SorcererBasicAttack4`，显示名 `Flame Lightning`）→ `AbilityData@65689`，damage_type 分布 {1:2, 3:1}；`1C9D4C63C40` 有 2502 个 wl 组，source 全为 `source-4`（`SorcererStrongAttack3`，显示名 `Lightning Storm`）→ `AbilityData@65698`，damage_type 分布 {1:618, 3:1884}。两组数量恰好等于事件侧 `source-9`（3 条）/`source-4`（2502 条），且数值链路（§9.8）全部复现。
- **支持强度**：名称桥接 + 计数/伤害类型吻合 + SO 字段与签名/等级数值链路一致；足以做本归档验收。**不是**指针身份证明（无 pointer map / nameCache 运行时证据）。
- **缺口**：a) `ability_ptr=0` 的 161 个 DOT 组（source-5 `Burn`）未进入非 DOT 归属；b) 同一 `ability_ptr` 下有多个 `effect_ptr`（如 StrongAttack3 3 个），`effect_ptr` → `DamageEffect`（hash/触发树节点）尚未关联；c) 覆盖效果的 `effect_ptr` 实际执行哪条树节点、`Overrides` 的 CastsRequired 计数语义仍需运行时/IL 证据。故内核不得把 `ability_ptr → _pathid` 写死为数据常量；生成物只保留资产身份（`_pathid`/`_name`/`__hash__`），指针映射留给验收/探针层。

### 9.10 留痕与复现

```powershell
node tools/gen-data.mjs --check
node tools/gen-data.mjs --self-check --archive 20261230T005441804Z_Sorcerer-70 --json > .audit/data-scout/selfcheck.json
```

`.audit/data-scout/determinism-and-selfcheck.txt` 记录确定性哈希与 `--check`/自校验输出；`.audit/data-scout/selfcheck-20261230T005441804Z_Sorcerer-70.json` 含每个 pattern 的候选预测（`manifest_level_prediction`、`effective_level_prediction`、`talent_points_prediction`）、`level_model` 与 `ability_ptr_mapping.gap`。`.audit/` 为临时证据，不入库。
