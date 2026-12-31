# 属性账本规格：Character / Player / Enemy 属性合成与 stat 来源

> 任务：task-29（C3 前置；闭合 G-03 / G-15 与 U-030 主体，并对齐 U-035 Mastery）。
> 真源：`C:\Code\Deskrawl-Reverse\data\schema\{dump.cs,script.json,aliases.json}`（新构建，DLL SHA-256 `AC597E35…`）与 `GameAssembly.dll` 反汇编；反汇编落盘在 `.audit/spec-attrs/`（本轮新建，旧 `.audit/rebuild-bqa/` 仅作工具参考）。
> 状态标记：**【实】** = 已在当前构建反汇编逐指令核对；**【推】** = 由已核对的分支/字段布局推断，尚缺一条直接证据；**【未】** = 未闭合，只能引用外部/待补证据。
> 相关规格：`docs/specs/character-bqa.md` §1/§2/§8/§10（bqa 的 stat 调用点与链）、`docs/specs/wl-children.md` §1（`bk.bau`/`bk.bas` 上限表）、`docs/02-new-mechanics.md` §2（Mastery 注入链）、`docs/03-unresolved.md` U-030 / U-035 / U-014。

---

## 0. 摘要（先读）

1. **`Character.bow(stat)` = `blr(ctrl, stat, boy(stat))`**：`Character.bow@0x6a0660` 先虚调 `[vtable+0x1e8]`（`boy`，原始值），取 `[+0x130]` StatusEffectController；controller 非空且 `[ctrl+0x10]` 非空时调 `StatusEffectController.blr@0x4e9eb0`，否则原样返回。**【实】** 因此 `bow` 是「状态层后处理后的最终属性读点」，`boy` 是「基础 + 直接字典 + 静态列表前的原始值」；内核对 `Character`/`Enemy` 的属性读取应分别暴露 `boy` 与 `bow` 两个语义（U-030 的「原始属性/虚属性」）。
2. **Player 的完整聚合是 `Player.bow@0x55f5a0` → `Player.fzq@0x55f8d0`**（不是 `boy`）。`fzq` 的公式按指令顺序闭合（§3.5）：
   `acc = pvh + boy + fzr + gah(pwt) + gah(pxi) + gaf + fzt(stat,0) + fzu(stat,0) + (pvy + ((pvv + pvl) + pvx))`；
   `factor = 1.0 + (fzu(stat,1) + (((pvw + pvm) + pvi) + fzt(stat,1)))`；
   `result = acc * factor`；stat 7/8/9/10 再乘 `(1.0 + bau(百分比属性, bow(百分比属性)))`（42/44/59/57）；
   最后若 controller 有 StatusEffect component 则过 `blr`。
3. **`Player.boy@0x560070`** 只覆写初级属性与 11/12/13：0/1/2 走 `fzh()` 取 `[+0x190] BasePrimaryStat`（按对应 `PrimaryStat`）；11/12/13 取 `Player` 自身字段（`BaseLifeOnHit/BaseLifeOnKill/BaseCooldownReduction`）；其余全部回落 `Character.boy`。**【实】**
4. **`Character.boy@0x6a0790`** 是 `stat-3 ∈ 0..11` 的 switch（跳表 `0x6a0874`，12 项）+ `stat==22`，只读 `Character` 的 8 个 `Base*` 字段：3←BaseDamage、4←BaseCritChance、5←BaseCritDamage、6←BaseAttackSpeed、7←BaseMaxHealth、10←BaseMoveSpeed、14←BaseMaxMana、22←BaseDodgeChance；**其余（含 8 Armor、9 MagicResist、11–13）返回 0.0**。Armor/MagicResist 的基础贡献来自 **`fzr`**：`fzr(8)=bau(0,bow(0))`（Strength）、`fzr(9)=bau(2,bow(2))`（Intelligence）；`fzr(60)=c/(1+c)`，`c=bau(1,bow(1))`。**【实】** 因此 Player 的护甲 = 力量（经完整 `bow` 聚合）+ 各 flat 字典 + 转换等，**不是** `boy(8)`；写内核时不可把 `boy(8)` 当护甲。
5. **`Enemy.boy@0x7f5f10`** 特殊处理 3/6/7：stat 6 = `BaseAttackSpeed` 为正则取值否则 `1.0f`；stat 3/7 = `Character.boy` × `GameConfig.cji(等级, 三项成长)`，Elite(`EncounterType==1`) 再乘 `cfg[+0xb0]`/`cfg[+0xac]`；stat 7 再乘 `fk.dlf()`；stat 3 继续叠加波次/地图/难度倍率（§3.4）。其余 stat 直接回落 `Character.boy`。**【实】**（配置对象的字段语义仍列未闭合 A-01）。
6. **bqa 用到的全部 stat 链**（22/8/9/49/51–55/60/64/66 + maxHp 7）在 §5 逐条列出；所有 `bau`/`bas` 上限来自 `bk.bas@0x4b96a0`/`bk.bau@0x4b9770`（U-014 已闭，§3.8），bqa 自身的 f32/截断次序见 `character-bqa.md` §2.2/§2.4。
7. **注入点**：`pvh/pvi←gac/gad`（装备/符文/某些天赋聚合）、`pvv/pvw←gbs/gbt`（生活技能）、`pvl/pvm←gdk/gdl`（TalentEffect_ActiveSlaveBonus）、`pvy←gbp`（Mastery，U-035 半闭）；`pvx` **写入者未定位**（A-04）。状态运行时列表（`pxj/pxs/pxp/pxq/pwt/pxi`）在 `fzt/fzu/gaf/gah` 被读取，填充点只部分定位（A-04）。
8. **数据供给**：`kernel/data/generated` 的 18 件现有产物能供 `heroes.json`（primary_stat）、`enemies.json`（base_* 与 `_level`）、`equipment_effects.json`/`talents.json`/`talent_effects.json`/`runes.json`/`rune_sets.json`/`slaves.json`/`gems.json`/`items.json`/`status_effects.json` 的**结构化条目**（另 `mastery.json` 已供 `GameConfig.Mastery` 的 16 项 bonuses + 7 项 majors，见 `docs/data/README.md` §12.1）；但 **GameConfig/HeroData 成长与难度配置（Enemy.boy 的 cji 系数、Elite 倍率、fk.dld/dlf、MapData 系数）、生活技能表、Mastery 存档字段（`MasteryState`/计数）不在其中**，列 A-05/A-06/A-08，需要 data-scout 或采样。
9. **建议 rt 切面**：新增 `ledger` 回调组（§7），把 `boy/bow/fzq/fzr/fzt/fzu/gaf/gah` 做成纯函数 + 注入；`rt.stat(target, statId)` 的语义明确为「`bow`/`fzq` 的最终值（f64）」以与 bqa 现有调用一致。缺必需回调抛 `TypeError`；未闭合分支用显式 `rt.unresolved` 而非近似值。

---

## 1. 类型、枚举与字段

### 1.1 `StatType`（新构建 `dump.cs:376769–376840`，共 67 项，ID 即值）【实】

| id | 名称 | id | 名称 | id | 名称 |
|---|---|---|---|---|---|
| 0 | Strength | 1 | Dexterity | 2 | Intelligence |
| 3 | Damage | 4 | CritChance | 5 | CritDamage |
| 6 | AttackSpeed | 7 | MaxHealth | 8 | Armor |
| 9 | MagicResist | 10 | MoveSpeed | 11 | LifeOnHit |
| 12 | LifeOnKill | 13 | CooldownReduction | 14 | MaxMana |
| 15 | GoldFind | 16 | MagicFind | 17 | HpPotionFind |
| 18 | Capacity | 19 | MaterialFind | 20 | WeaponDamage |
| 21 | WeaponSpeed | 22 | Dodge | 23 | DamagePhysical |
| 24 | DamageFire | 25 | DamageCold | 26 | DamageLightning |
| 27 | DamagePoison | 28 | DamageArcane | 29 | DamageVsHealthy |
| 30 | DamageVsInjured | 31 | DamageVsSlowed | 32 | DamageVsElite |
| 33 | BasicAttackDamage | 34 | StrongAttackDamage | 35 | ManaOnKill |
| 36 | LifeRegen | 37 | ManaCostReduction | 38 | PotionCharges |
| 39 | Thorns | 40 | VulnerableDamage | 41 | XPGain |
| 42 | **MaxHealthPercent** | 43 | DamageVsImmobilized | 44 | **ArmorPercent** |
| 45 | DamageVsBleeding | 46 | DamageVsPoisoned | 47 | ManaRegen |
| 48 | ThornsDamagePercent | 49 | PoisonDamageReduction | 50 | GemSlots |
| 51 | PhysicalDamageReduction | 52 | FireDamageReduction | 53 | ColdDamageReduction |
| 54 | LightningDamageReduction | 55 | ArcaneDamageReduction | 56 | HealingReceivedBonus |
| 57 | **MoveSpeedPercent** | 58 | DamageVsDistant | 59 | **MagicResistPercent** |
| 60 | CritDamageReduction | 61 | SpecialAbilityDamage | 62 | DamageOverTime |
| 63 | DamageVsBurned | 64 | DamageReduction | 65 | DamagePercent |
| 66 | FinalDamageReduction | | | | |

相关枚举：`ModifierType`（Flat / PercentAdd / PercentMultiply 一类，`dump.cs` 中定义；`AppliedStatModifier` 使用）、`PrimaryStat`（Strength/Dexterity/Intelligence，0/1/2）、`EncounterType`（Normal=0 / Elite=1 / Boss=2，`Enemy +0x1CC`，`dump.cs:389540`）。`StatType` 的越界/缺省处理：`fzq` 与 `Character.boy` 对并集之外的值按 0 处理（`boy` 跳表 default 分支返回 0.0；`fzq` 的字典缺键按 0）。【实】

### 1.2 `Character` 存储（`dump.cs:379298` 起；只列属性相关）【实】

| 偏移 | 字段（dump.cs 原名） | 语义 |
|---|---|---|
| +0x20 | `_level` ObscuredInt | 等级（`Enemy.boy` 用 `lqj(this+0x20)`）|
| +0x30 | `BaseMaxHealth` ObscuredLong | `boy(7)` 的基值 |
| +0x50 | `BaseDamage` ObscuredLong | `boy(3)` 的基值 |
| +0x70 | `BaseMoveSpeed` ObscuredFloat | `boy(10)` |
| +0x84 | `BaseCritChance` ObscuredFloat | `boy(4)` |
| +0x98 | `BaseCritDamage` ObscuredFloat | `boy(5)` |
| +0xAC | `BaseAttackSpeed` ObscuredFloat | `boy(6)`（Enemy 另在 `boy(6)` 里做 >0 判空，§3.4）|
| +0xC0 | `BaseDodgeChance` ObscuredFloat | `boy(22)` |
| +0xD8 | `BaseMaxMana` ObscuredLong | `boy(14)` |
| +0x100 | `OnHitVFXPrefab` GameObject | 受击表现（bqa 用）|
| +0x118 | `<nku>` long | 当前 HP（bqa 读写）|
| +0x120 | `<nkv>` long | 当前/上限 HP 缓存（bqa 读写）|
| +0x128 | `<nkw>` bool | 死亡标记（bqa 写 +0x128）|
| +0x130 | `<nkx>` StatusEffectController | 状态控制器（属性/表现都从这里取）|
| +0x158/+0x160/+0x164 | `nlb`/`nlk`/`nll` float | 运行时缓存字段（**`boy` 不读**，bqa/表现另用；语义见 character-bqa）|
| +0x168 | `StatusesAtDeath` List<StatusEffectData> | 死亡时状态快照（bqa 用）|

> **`Character.boy` 只读 `Base*` 字段**（`BaseMaxHealth/BaseDamage/BaseMoveSpeed/BaseCritChance/BaseCritDamage/BaseAttackSpeed/BaseDodgeChance/BaseMaxMana`），不读 +0x158 等运行时缓存；Armor/MagicResist/LifeOnHit/LifeOnKill/CooldownReduction 在 `Character.boy` 无分支，由 `Player.boy` 覆写或 `fzr` 补（Player 的 11/12/13 见 §3.3）。

### 1.3 `Player`（`dump.cs:403660–403820`；`p*` 为运行时字典/列表）【实】

| 偏移 | 字段 | 用途/备注 |
|---|---|---|
| +0x190 | `BasePrimaryStat` ObscuredFloat | `fzh()` 的结果；`boy(0/1/2)` 返回 |
| +0x1A4 | `BaseLifeOnHit` ObscuredFloat | `boy(11)` |
| +0x1B8 | `BaseLifeOnKill` ObscuredFloat | `boy(12)` |
| +0x1CC | `BaseCooldownReduction` ObscuredFloat | `boy(13)` |
| +0x1E0/+0x1E8/+0x1F0 | `HealthPerLevel`/`PrimaryStatPerLevel`/`DamagePerLevel` | 升级成长（非 fzq 读取；未展开）|
| +0x208 | `pvh` Dict<StatType, ObscuredDouble> | 聚合读取首个 flat 字典 |
| +0x210 | `pvi` Dict<StatType, ObscuredDouble> | 乘区 `factor` 内 |
| +0x228 | `pvl` Dict<StatType, ObscuredDouble> | flat 加项 |
| +0x230 | `pvm` Dict<StatType, ObscuredDouble> | 乘区 `factor` 内 |
| +0x278 | `pvv` Dict<StatType, ObscuredDouble> | flat 加项（生活技能 flat）|
| +0x280 | `pvw` Dict<StatType, ObscuredDouble> | 乘区 `factor` 内（生活技能百分）|
| +0x288 | `pvx` Dict<StatType, ObscuredDouble> | flat 加项；**写入者未定位**，A-04 |
| +0x290 | `pvy` Dict<StatType, ObscuredDouble> | flat 加项 = **Mastery**（U-035）|
| +0x330 | `pwt` List<(StatType, StatType, double, StatusEffectData)> | 转换列表（装备/符文）→ `gah` |
| +0x388 | `pxi` List<(StatType, StatType, double, StatusEffectData)> | 转换列表（生活技能/其它）→ `gah` |
| +0x390 | `pxj` List<(StatusEffectData, StatType, double)> | 每层状态属性 → `gaf` |
| +0x3D8 | `pxs` List<(StatusEffectData, StatType, ModifierType, double)> | 状态条件属性 → `fzu`/`fzt` |
| +0x3C0 | `pxp` List<(PlayerCondition, float, StatType, ModifierType, double, AbilityData)> | 玩家条件属性 → `fzt` |
| +0x3C8 | `pxq` List<(PlayerCondition, StatusEffectData, StatType, ModifierType, double, AbilityData)> | 玩家+状态条件属性 → `fzt` |
| +0x33C | `pwv` float | `Player.bow` 特殊路径参数（A-02）|
| +0x340 | `pww` bool | 特殊路径重入保护（A-02）|
| +0x3D0 | `pxr` bool | `ggl` 重入保护（【实】`ggl@0x571860` 读写 +0x3D0）|
| +0x3E8 | `pxu` HashSet<StatType> | `gah` 的转换重入/去重保护（AddIfNotPresent→应用→Remove；【实】`gah@0x562038/0x562095`）|
| +0x130 | `StatusEffectController`（继承自 Character）| `fzq`/`bow` 用 |

> 其余 `pwy…`、`pxu…`、`pzv` 与属性账本无直接关系（bqa 与 wl 子函数另有用途，未在本规格展开）。

### 1.4 `Enemy`（`dump.cs:389519–389599` 等）【实】

`+0x1CC EncounterType`（Normal 0 / Elite 1 / Boss 2，`dump.cs:389540`）；`+0x170 MinEnemySpacing`。`+0x20` 等级继承自 `Character`。其余 `base_*` 走 `Character` 字段（`Enemy.boy` 只对 3/6/7 做覆盖）。

---

## 2. 读取入口总览（槽位/函数）【实】

| 槽位 | 旧名（旧构建） | 新函数（RVA） | 说明 |
|---|---|---|---|
| vtable+0x1D8 | `Character.boh`/`Player.boh` | `Character.bow@0x6a0660` / `Player.bow@0x55f5a0` | 虚属性**最终聚合**（含状态层）|
| vtable+0x1E8 | `Character.boi`/`Player.boi` | `Character.boy@0x6a0790` / `Player.boy@0x560070` | 原始/基础值（不经过字典聚合）|
| — | — | `Enemy.boy@0x7f5f10` | Enemy 原始值（6/3/7 特化）|
| — | — | `Character.bou@0x6a0610` | `bau(stat, bow(stat))`（上限后）|
| — | — | `Character.bov@0x6a0640` | 纯转发 `bow(stat)`（旧别名 `CalcDamage`）|
| — | — | `Player.fzq@0x55f8d0` | Player 聚合本体（`Player.bow` 正常路径调用）|
| — | — | `Player.fzr@0x5601a0`、`Player.fzt@0x5602f0`、`Player.fzu@0x560aa0`、`Player.gaf@0x561b70`、`Player.gah@0x561dd0` | 聚合子过程（§3.7）|
| — | — | `StatusEffectController.blr@0x4e9eb0` | 状态层后处理（**不属本规格展开**，仅作为 `bow` 结尾钩子）|
| — | — | `bk.bau@0x4b9770`、`bk.bas@0x4b96a0` | 上限读取 / 应用（U-014 已闭，§3.8）|
| — | — | `GameConfig.cji@0x7b39e0` | 等级成长幂函数（`Enemy.boy` 专用，§3.4）|

**关键语义**：`bqa`、`wl` 子函数读属性时调用的是**虚槽 +0x1D8**，即 `bow`（新构建 `bqa` 的 `Character.bow` 调用点 0x6a2a74/0x6a2a8e、`bpi` 的 0x6a0a8c、`bqg` 的 0x6a1b70…等；对照 `character-bqa.md` §2/§8）。`bow` 对 Player 会展开成 `fzq`，对 Enemy/Character 则直接 `boy→blr`。

---

## 3. 读取链（逐函数）

### 3.1 `Character.boy@0x6a0790`【实】

跳表（数据 `0x6a0874`，12 项，索引 `stat-3`）解码所得目标，加 `stat==22` 特判；其余返回 0.0（`.audit/spec-attrs/character_boy.asm`，62 行全部核对）：

| stat | 分支目标（RVA）| 读取/返回 |
|---|---|---|
| 3 Damage | `0x6a07bf` | `[+0x50] BaseDamage`（ObscuredLong→`lrc`）→ double |
| 4 CritChance | `0x6a07c9` | `[+0x84] BaseCritChance`（ObscuredFloat→`lot`）→ double |
| 5 CritDamage | `0x6a07d8` | `[+0x98] BaseCritDamage` |
| 6 AttackSpeed | `0x6a07e7` | `[+0xAC] BaseAttackSpeed` |
| 7 MaxHealth | `0x6a07f6` | `[+0x30] BaseMaxHealth`（ObscuredLong）|
| 8 Armor | `0x6a0869`（default）| **0.0** |
| 9 MagicResist | `0x6a0869` | **0.0** |
| 10 MoveSpeed | `0x6a081f` | `[+0x70] BaseMoveSpeed` |
| 11 LifeOnHit | `0x6a0869` | **0.0**（Player 覆写）|
| 12 LifeOnKill | `0x6a0869` | **0.0**（Player 覆写）|
| 13 CooldownReduction | `0x6a0869` | **0.0**（Player 覆写）|
| 14 MaxMana | `0x6a0845` | `[+0xD8] BaseMaxMana`（ObscuredLong）|
| 22 Dodge | `0x6a085a` | `[+0xC0] BaseDodgeChance`（ObscuredFloat）|
| 其它 | `0x6a0869` | **0.0** |

> **实现要求**：`Character.boy` 只需这 9 个分支；不要把 `+0x158/+0x160` 等运行时缓存当作 `boy(4)/boy(5)`（它们不在 `boy` 的读取集内）。Obscured* 读值必须过对应解码（`lrc`/`lot`/`lqj`）。

### 3.2 `Character.bow@0x6a0660`【实】

```
v = this.boy(stat)                       // 虚调 [vt+0x1e8]
ctrl = this[+0x130]
if (ctrl != null && ctrl[+0x10] != null) // 判空点见 character_bow.asm
    return StatusEffectController.blr(ctrl, stat, v)   // 0x4e9eb0
return v
```
`Character.bou` = `bk.bau(stat, this.bow(stat))`；`Character.bov` = 直接 `jmp [vt+0x1d8]`。`Player.bow` 覆写此路径（§3.3/§3.5），`Enemy` 不覆写 `bow`（继承 `Character.bow`）。

### 3.3 `Player.bow@0x55f5a0` 与 `Player.boy@0x560070`【实】

- **`Player.bow(stat)` 正常路径**：若 `[+0x33c] pwv <= 0` 或 `[+0x340] pww != 0` → 直接 `fzq(stat)`（`Player.bow` 在 `0x55f5a0` 入口判断后跳 `0x55f839`）。否则进入特殊路径（§3.6，A-02）。**`pww` 是重入保护**，正常首次调用时 `pww==false`、`pwv` 一般 `<=0`。
- **`Player.boy(stat)`**：
  - `stat ∈ {0,1,2}` → `this.fzh()` 后按 `[+0x190] BasePrimaryStat` 返回（`fzh` 决定主属性，`Player.fzh@0x55b380`；后两分支比较 `Player` 的 `PrimaryStat` 枚举）。
  - `stat == 11` → `[+0x1A4] BaseLifeOnHit`；`stat == 12` → `[+0x1B8] BaseLifeOnKill`；`stat == 13` → `[+0x1CC] BaseCooldownReduction`。
  - 其它 → `jmp Character.boy`（虚调基类路径，非直接调用）。

### 3.4 `Enemy.boy@0x7f5f10`【实；配置字段语义 A-01】

`Enemy.boy(stat)`：
```
if stat == 6:
    v = ObscuredFloat.lot(this[+0xac])      // BaseAttackSpeed
    if v > 0: return (double)v
    return 1.0                              // float 常量（未命名）
b = Character.boy(this, stat)               // 父类虚调
if stat not in {3, 7}: return b

cfg  = [[global]+0xb8][0]                   // 全局静态字段首项（对象）
cfg2 = cfg[+0x20]                           // 成长参数宿主（对象）
lvl  = ObscuredInt.lqj(this[+0x20])         // 等级
if stat == 3:
    b *= GameConfig.cji(lvl, cfg2[+0xd8], cfg2[+0xe0], cfg2[+0xe8])
    if this[+0x1cc] == 1: b *= cfg2[+0xb0]  // Elite 伤害倍率
    // 继续到下面的战斗/地图倍率
else: // stat == 7
    b *= GameConfig.cji(lvl, cfg2[+0xd4], cfg2[+0xdc], cfg2[+0xe4])
    if this[+0x1cc] == 1: b *= cfg2[+0xac]  // Elite 生命倍率
    return b * fk.dlf()                     // 世界难度生命倍率（0x81a460）

// 仅 stat == 3 到这里：
w = [[global]+0x70]                         // 波次/战斗状态对象（A-01）
if w != null && w[+0x60] != 0:
    f = [[w+0x58]+0x58]                     // double
    if f > 0: return b * f
m = [[global]+0x78]                         // MapData
if m != null:
    if m[+0x20] == 1:
        return b * MapData.cos(m, [[0x4c15d0]+0x70]+0x134)   // 地图系数
    if m[+0x20] == 4:                       // 世界 Boss 一类
        x = fk.dld() ? [fk.dld()+0x24] : const
        tier = f(0x51dcb0)()
        if tier == 1: return b * m[+0x8c] * x
        if tier == 2: return b * m[+0x94] * x
        return b * m[+0x84] * x
x = fk.dld() ? [fk.dld()+0x24] : const
return b * x
```
`GameConfig.cji(a=level, b, c, d)`【实】：
```
lvl = clamp(level, 1, 70)
e1 = clamp(lvl-1, 0, 29); e2 = clamp(lvl-30, 0, 20); e3 = clamp(lvl-50, 0, 20)
return pow((double)b + 1.0, e1) * pow((double)c + 1.0, e2) * pow((double)d + 1.0, e3)
```
（`b/c/d` 为 f32 入参转 double；常量 1.0 位于 `0x3763c08`；`pow` 走 `System.Math.Pow`。`0x7b3a32–0x7b3a57` 是 clamp。）

> 语义未定（A-01）：`global` 指向的静态字段宿主类名、`cfg`（`[global+0xb8][0]`）与 `cfg2=[cfg+0x20]` 的类/字段名、`global+0x70`/`+0x78` 的类；`fk.dld`/`fk.dlf`/`0x51dcb0`/`MapData.cos` 的公式。**实现时这些倍率必须由 rt 注入**，不可在核心里写死「合理值」。

### 3.5 `Player.fzq@0x55f8d0`（Player 属性聚合，逐指令闭合）【实】

`fzq(this, stat)` 按指令顺序（`0x55f8d0–0x560063`）：

1. `base = this.boy(stat)`（虚调 `[vt+0x1e8]`，`0x55f960`）。
2. 读取各输入（全部以 `ObscuredDouble.lnt` 解码；缺键=0）：
   - `pvh[stat]`、`pvi[stat]`、`pvl[stat]`、`pvv[stat]`、`pvx[stat]`、`pvy[stat]`、`pvm[stat]`、`pvw[stat]`（顺序见 `0x55f970/0x55f9a8…`；键为 `StatType` 原值）。
   - `fzr(stat)`（`0x5601a0`）、`gah(stat, pwt)`（`0x561dd0`）、`gah(stat, pxi)`、`gaf(stat)`（`0x561b70`）、`fzt(stat, 0)`、`fzt(stat, 1)`、`fzu(stat, 0)`、`fzu(stat, 1)`（`0x5602f0`/`0x560aa0`）。
3. 计算（按指令累加次序）：
   ```
   acc = pvh + base                 // 0x55fe84..0x55fe89
   acc += fzr                        // 0x55fe94
   acc += gah(pwt) + gah(pxi)        // 0x55fe9d（先 gah(pwt)+gah(pxi)=xmm14）
   acc += gaf                        // 0x55fea2
   acc += fzt(stat, 0)               // 0x55fea7
   acc += fzu(stat, 0)               // 0x55feac
   acc += pvy + ((pvv + pvl) + pvx)  // 0x55fc99/0x55fcb9/0x55fcc2/0x55feb1
   factor = 1.0 + (fzu(stat,1) + (((pvw + pvm) + pvi) + fzt(stat,1)))  // 0x55fe69..0x55fe99
   result = acc * factor             // 0x55feb6
   ```
4. 百分比属性乘入（仅 stat ∈ {7,8,9,10}）：
   - `pctStat = {7:42, 8:44, 9:59, 10:57}[stat]`（`0x55feba/0x55fee1/0x55ff08/0x55ff2f`）。
   - `p = this.bow(pctStat)`（虚调 `[vt+0x1d8]`，递归完整聚合）；`p = bk.bau(pctStat, p)`；`result *= (1.0 + p)`（`0x55ff54–0x55ff63`）。
5. 状态层钩子：`ctrl = this[+0x130]`；若 `ctrl != null && ctrl[+0x10] != null` → `return blr(ctrl, stat, result)`；否则 `return result`（`0x55ff67–0x560019`）。
6. 注意 `fzu/fzt` 的第二参 `b`：`0` = 非条件/基础部分进入加法 `acc`；`1` = 进入 `factor` 乘区（见 §3.7）。`gaf/gah` 不接收该 flag，始终进入 `acc`。

> 设计含义：`pvi/pvm/pvw` 与 `fzt/fzu` 的加值属于乘区，而 `pvh/pvl/pvv/pvx/pvy` 是加性；`pvy`（Mastery）在 flat 内，与「Mastery 加到 flat」的既有结论一致【实】。`pwt/pxi` 转换结果在加性侧；`gaf`（每层状态）在加性侧。

### 3.6 `Player.bow` 特殊路径（A-02，未闭合）【实（结构）/未（语义）】

条件：`pwv > 0 && pww == 0` 时进入（`0x55f5a0` 头部）。结构：
```
list = [[global]+0xb8][0]          // int 列表（元素为 StatType）
xmm6 = 0; xmm8 = 0
for elem in list:
    v = fzq(elem)
    if elem == stat: xmm8 = v
    // 维护最大值 xmm6（NaN 保守跳过）
if xmm8 > 0:
    gap = |xmm8 - xmm6|
    if gap > xmm6 * const_threshold:
        return (pwv + 1.0) * xmm8     // 具体常数待核
    return xmm8
return xmm8
```
`pww` 在过程中置 1（`0x55f5a0` 附近），退出前清 0。**语义/触发条件/常量未定**（A-02）；在未取得触发此路径的运行时样本前，内核应默认 `pwv=0` 走正常路径，并在检测到该字段非零时抛错或走 `rt.unresolved`。

### 3.7 子函数：`fzr` / `fzt` / `fzu` / `gaf` / `gah` / `ggl`

| 函数 | RVA | 结论 | 状态 |
|---|---|---|---|
| `Player.fzr(stat)` | 0x5601a0 | `stat==8` → `bau(0, bow(0))`；`stat==9` → `bau(2, bow(2))`；`stat==60` → `c=bau(1, bow(1))`，`c>0 ? c/(1+c) : 0`（分母 `1+c`，常量 1.0@`0x3763c08` 邻近）；其它 → 0.0。**注意 `bow(0/1/2)` 是 Player.bow 递归**（Strength/Dex 自身有加性字典）→ Armor/MagicResist 因此包含主属性及状态层后处理结果。 | 【实】 |
| `Player.fzt(stat, b)` | 0x5602f0 | 读 `pxp@0x3c0`、`pxq@0x3c8`；条件判定经 `Player.ggl(stat, threshold)`（0x571860）或 `StatusEffectController.bmw`（0x4ec2a0）；读 `+0x128` 死亡标记与 `+0x130` ctrl；`b==0` 的加值进 `acc`，`b==1` 的进 `factor`。内部逐 Stat 分支与条件对象语义未逐条闭合。 | 【实】框架 /【未】逐项 |
| `Player.fzu(stat, b)` | 0x560aa0 | 读 `pxs@0x3d8`（状态条件属性）：对每条 `(status, stat, modType, value)`，按 `StatusEffectController.bmz(ctrl, status)` 取层数（`0x4ec620`）或 `bmw` 判定后，`b==0` 加进 `acc`、`b==1` 加进 `factor`。 | 【实】框架 /【未】modType 细节 |
| `Player.gaf(stat)` | 0x561b70 | 读 `pxj@0x390`（状态每层属性 `(status, stat, perStack)`）：`bmz` 取层数 × perStack，符合条件的累加进 `acc`；只处理 `stat` 匹配项。 | 【实】框架 /【未】条件/堆叠细节 |
| `Player.gah(stat, conversions)` | 0x561dd0 | 遍历转换列表（`pwt` 或 `pxi`）：条目 `(from, to, ratio, srcStatus)`；当 `stat == to`，若 `srcStatus==null || bmw(ctrl, srcStatus)`，则 `acc += bau(from, bow(from)) * ratio`（`0x4b9770` 在 0x562090；`bmw` 在 0x56202b）。`pxu@0x3e8` 非空时用 `HashSet.AddIfNotPresent` 做去重/防递归：已在集合中则跳过，否则加入→应用→`Remove`（`0x562038/0x562067/0x562095/0x5620b6`）。 | 【实】 |
| `Player.ggl(stat, threshold)` | 0x571860 | 条件判定（供 `fzt`）：读 `pxr` 重入保护、`+0x118` HP 等，调用 `Player.fzx(0x560fb0)` 与 `GameManager.duv(0x827ef0)`；语义（< 阈值 / 生命百分比等条件归一）未闭合。 | 【实】存在 /【未】逐条件 |

> `pxs/pxj` 等列表的**填入点**见 §4；状态层 `blg/blf/bll` 等如何影响这里的读取不在本规格范围（U-035 残余）。

### 3.8 上限与取整（U-014，引用不重抄）

`bk.bas@0x4b96a0` 返回各 StatType 的 cap 值；`bk.bau@0x4b9770(stat, v)` 返回 `v > cap ? cap : v`（NaN/负值按原样，详见 `wl-children.md §1`）。bqa 直接使用到的 cap 结果（如 `22→0.85`、`60→1.0`、其余 +inf）见 `character-bqa.md §2`。**本规格不重复列上限表**，只强调：`fzr`/`fzq` 的百分比与护甲链里所有 `bau` 调用都来自同一 `bk.bas`；`fzr(8/9/60)` 的 `bau(0/1/2, …)` 用的是 `bas(0/1/2)=+inf`（不过滤）。

---

## 4. 写入/注入点（谁把值放进 `p*` 字典与列表）【实/未】

**总原则**：内核只保留「读」公式；「写」由运行时快照（rt 注入）或数据层生成的事件提供。下表给出现有证据的写入者，供 rt 契约与后续对拍定位。

| 字典/字段 | 写入函数（RVA） | 触发/调用来源 | 证据与状态 |
|---|---|---|---|
| `pvh` (+0x208), `pvi` (+0x210) | `Player.gac@0x5616e0`（写 pvh 类）、`Player.gad@0x5618a0`（写 pvi 类） | `EquipmentEffect_StatModifier.cgs`（flat→gac / percent→gad）；`Player.gcj@0x5673c0` 物品变更；`gbh/gbi` 重建期间；状态/天赋聚合（`cqs` 等）间接调用 | 反汇编调用点已见；`cgs` 内的 ModifierType→gac/gad 映射【实】；`gcj` 直调细节【推】 |
| `pvl` (+0x228), `pvm` (+0x230) | `Player.gdk@0x569c80`、`Player.gdl@0x569e40` | `TalentEffect_ActiveSlaveBonus.cqs`（`0x4c…` 类）；`gbi/gbj` 聚合 | 【实】cqs 调 gdk/gdl；语义归 Talent/ActiveSlave |
| `pvv` (+0x278), `pvw` (+0x280) | `Player.gbs@0x566bc0`、`Player.gbt@0x566d80` | `LifeSkillEffect_StatModifier.cmg`（flat→gbs / percent→gbt）；`gbm@0x565c00` 生活技能聚合 | 【实】调用点；数据源不在生成物（A-05）|
| `pvx` (+0x288) | **未定位** | — | A-04；`fzq` 读它进 flat，但扫描未找到写入者；可能由状态层/外部（存档/UI）直接写，待查 |
| `pvy` (+0x290) | `Player.gbp@0x5662f0` | Mastery：`ii.eme` → `gbp`；`gbo/gbn` 重置或跳过（`exclude_from_mastery`） | 见 `new-mechanics.md §2`；U-035 半闭（残余 A-06）|
| `pwt` (+0x330) | 装备/符文效果注入路径（`gbh`/`gbi`；具体函数待定）| 装备/符文 `StatConversion` 类效果 | 【未】精确写入点；`gah(pwt)` 读取路径【实】|
| `pxi` (+0x388) | 生活技能/其它转换路径（待定） | `cmg` 一类？ | A-04 |
| `pxj` (+0x390) | 状态/天赋聚合（待定；`gbi` 重建） | `(status, stat, perStack)` 每层属性 | A-04 |
| `pxs` (+0x3D8) | 状态条件属性（待定） | `(status, stat, modType, value)` | A-04 |
| `pxp/pxq` (+0x3C0/+0x3C8) | 玩家条件属性（待定） | `(condition, …, stat, modType, value, ability)` | A-04 |
| `pxt`（+0x3E0，列表）| `Player.gbi` / `Player.gbn` 一类重建 | 免死列表（bqa 的 `bqb→bqq`）| bqa 侧已核对；非属性 |
| 重建入口 | `gbh@0x562ad0`（装备/符文）、`gbi@0x5645a0`（大重建：清 `pvl/pvm/pxp/pxs` 等并重填）、`gbj@0x565c20`（slave/life-skill 部分）、`gbm@0x565c00`、`gcj@0x5673c0`（物品变更）、`gbp@0x5662f0`（Mastery）| 生命周期/事件驱动 | 调用点扫描见 `.audit/spec-attrs/` 的 `*_gbh/gbi/gbj/gbm.asm`；时序未闭合（A-04）|

**状态层**：`StatusEffectController` 的 `blg/blf/bll/blu/blv/bma/blx/blm` 等函数在状态施加/层数变化时刷新状态相关数据；其内部对上述列表/字典的写入尚未逐条核对（A-04/U-035），本规格只把读取语义固定（`fzt/fzu/gaf/gah`）。

**Mastery（U-035）复核**：`ii.eme` → `Player.gbp` → `pvy` → `fzq`（flat 项）与 `bow` 对 pvy 的包含已由 §3.5 闭合；`Player.gbo` 清空 `pvy`、`gbn` 在 `exclude_from_mastery` 时跳过、`gbp` 按 `SkillMasteryConfig` 注入 —— 走 `docs/recon/new-mechanics.md §2` 与 `docs/03` line 95；残余是 `elz/elk` 源数据、逐 Stat 顺序与实机样本（A-06）。

---

## 5. bqa 用到的 stat 链（对照 `character-bqa.md` 入口，仅列数值链）

以下「读点」指旧函数名 / 新函数 RVA，均调 `bow`（虚槽 +0x1D8）→ 对 Player 即 §3.5 的 `fzq`；括号里注 `bau/bas` 上限与最终落入 bqa 的取整/f32 次序。

| bqa 位置 | 读取 | 数值链 | 上限/取整（bqa 侧）|
|---|---|---|---|
| `bpi@0x6a0a20`（闪避）| stat **22** Dodge | `x=bow(22)`（→ boy 的 `_dodgeChance` + fzq 聚合）→ `bk.bau(22, x)`；`maxss(x, 0.85f)` 保底上限 0.85（`bas(22)=0.85` 的 bau 结果）；随机 `Random.value` 比较 | `x` 先截 f32；`0.85f`；`Random.value` f32 比较（`character-bqa.md §2.2`）|
| `bqs@0x6a2be0`（护甲/魔抗减伤）| `a` 选 stat：**0→8 Armor / 1→9 MagicResist**；`b` 为等级（`max(b,1)`）；`x=bow(id)`；`x=bau(id, x)`（bas=+inf → 原值）；**`x = f32(x)`**（`cvtsd2ss`+`cvtps2pd`，即结果精度回到 float）；`d = x / (x + 50.0*level)`（`mulsd 0x6a2c00`，50.0 常量 @`0x3763ce8`）| `x` 来自 fzq：**boy(8/9)=0**，护甲/魔抗的 flat 主项来自 **fzr(8/9)=bow(0)/bow(2)（Strength/Intelligence 的完整聚合）** + 各 flat 字典 + 转换 + 状态层；`level` 由调用方传入（非 bqs 从 `+0x20` 读）| bqs 内部只有这一次 f32 回舍（`0x6a2c42–0x6a2c46`），无 `max(d,0)`；其余按 double 返回 |
| `bqt@0x6a2c60`（类型减伤；真源以 `character-bqa.md §2.4` + 新反汇编为准）| 入参 `(a,b)`：先 `bqs(a, b)`（`a=0`→8 Armor，`1`→9 MR；`b`=等级），得 `d`；`1.0 - d` 乘某个 int 计数（`rbp`）；再按 `a` 的 0..5 分支取对应类型减伤 stat（`0x31–0x36` 区段：49 Poison / 51 Physical / 52 Fire / 53 Cold / 54 Lightning …），逐项 `bow(id)`→`bau(id,x)`→f32 组合 | 账本侧只提供 `bow`/`bau`；组合式见 `bqt` 反汇编（`0x6a2c60–0x6a2e8f`）。已知 `bas`：49/51/52/53/54/55/64→0.9，60→1.0，其余 +inf（U-014）|
| `bqr@0x6a4220`（受击后最大生命）| stat **7** MaxHealth | `x=bow(7)` → `bau(7, x)`（+inf）→ `llround`（`Math.Round` to even）得 int64 | 取整点见 `character-bqa.md` |
| `bqg@0x6a1b40`（灼烧/持续伤害相关）| stat **8/9** 等 | 走 `bow` 全链 | 同 bqs |
| 通用 | maxHp 存储 | `_maxHp`（+0x120）；bqa 中 `bqt(7, bau(7,bow(7)))` 在扣血/死亡判定中使用（`character-bqa.md §2.4 iter1`）；`bqr` 的 `llround` 与当前 HP 比较 | bqa 侧完成；账本只提供 `bow(7)` f64 |

**绝对值上限**：`bk.bas` 上限（U-014）已闭合：4/22/37→0.85，13→0.8，40/49/51/52/53/54/55/64→0.9，60→1.0，其余 +inf（`wl-children §1`）。`fzt/fzu/gaf/gah` 内的 `bau` 入参均按同一表；`MaxHealthPercent/ArmorPercent/MagicResistPercent/MoveSpeedPercent`（42/44/59/57）不在上限表内 → `bau` 返回原值。

**数值链注意事项（实现者）**：
- 账本全程 `double`；进入 bqa 的 f32 截断由 bqa 侧按 `character-bqa.md` 执行，勿在账本取整。
- `fzq` 的 `bow(0/1/2)`、`bow(42/44/59/57)` 是**递归虚调**（走完整 `Player.bow`/`fzq`），不能换成直接的 `boy` 字段读取；否则 `fzr`/百分比乘区的状态层与字典会丢。
- `pvy` 是 flat（`acc` 加项），不在 `factor`；与 U-035 的「Mastery 进 pvy」一致。
- 缺省语义：缺键=0；`fzh` 返回主属性枚举；`Character.boy` 未命中=0，`fzq` 未命中不报错；`Enemy.boy` 的 stat 6 默认 1.0。

---

## 6. 数据层供给（现有 18 件生成物 vs 需要）

现有 `kernel/data/generated/` 产物可提供：

| 生成物 | 与账本的关系 | 能否直接供给 |
|---|---|---|
| `heroes.json`（4 条）| `primary_stat`（→ `fzh` 初始主属性）、四个职业 | **部分**：主属性枚举；不含成长系数/初始属性值 |
| `enemies.json`（80 条）| `_level`、`base_max_health/damage/move_speed/crit_chance/crit_damage/attack_speed/dodge_chance/max_mana`、`size_radius` 等 | **部分**：基础字段；但 Enemy.boy 的 `cji` 三项系数、Elite 倍率、`fk.dlf/dld`、地图倍率不在其中（A-08）|
| `equipment_effects.json`（164 条）| `StatModifier` 类效果的 `flat/percent`、`StatConversion` 等结构化字段 | **部分**：`gac/gad`、`gah(pwt)` 的输入可由此生成；具体 `_class` 行为需在效果层解码后映射 |
| `talents.json`（187）| `stat_modifiers`、`effects` | **部分**： Talent 静态/条件属性 → `pvl/pvm`、`pxp/pxq` 的输入（字段对齐待核）|
| `talent_effects.json`（166）| `bonuses` | **部分**：`TalentEffect_ActiveSlaveBonus` 等（`gdk/gdl`）|
| `runes.json`（241）/ `rune_sets.json`（20）| `effect`、`bonuses` | **部分**：符文/套装属性与转换、RuneSet 累计 |
| `slaves.json`（70）| `exclude_from_mastery`、`passives` | **部分**：Mastery 排除与被动 |
| `status_effects.json`（128）| `behaviors`、`scale_per_stack`、`max_stacks` | **指针**：状态层读取语义（`pxj/pxs` 的 `StatusEffectData` 引用）；不在本规格展开 |
| `items.json`（417）/ `gems.json`（42）| `effect` | **部分**：物品/宝石 → `gac/gad`、`gah` |
| `enums.json` / `references.json` / `unresolved.json` 等 | 枚举、交叉引用、缺口 | 枚举（StatType/ModifierType/PrimaryStat）可直接用；`unresolved` 是台账 |

**明确缺口（需 data-scout / 采样）**：
- `GameConfig` / `HeroData`（Enemy 成长 `cji` 的 `b,c,d`、Elite 倍率 `+0xac/+0xb0`、`fk.dlf/dld` 的难度系数、`MapData` 系数）——生成物没有；
- 生活技能（LifeSkill）静态表——生成物没有（`gbm/gbs/gbt` 的来源）；
- Mastery：`mastery.json` 已供 `GameConfig.Mastery`（16 bonuses + 7 majors，见 `docs/data/README.md` §12.1）；但存档侧 `MasteryState`/计数与 `elz/elk` 的点数来源仍未闭合（A-06）；
- 基础属性快照（`pvh…pvy` 运行值）与 `fzt/fzu/gaf/gah` 的输入列表内容——SO 表不直接等价，需要运行时样本（见 `docs/requests/attr-samples.md`）。

---

## 7. rt 回调建议与实现切分

### 7.1 建议模块

`kernel/src/character/stats.js`（或 `kernel/src/damage/stats.js`）纯 ESM，无 IO/时钟/随机；导出：

- `characterBoy(rt, character, stat)` / `characterBow(rt, character, stat)`（Character / Enemy 继承 `bow`）
- `playerBoy(rt, player, stat)`、`playerBow(rt, player, stat)`、`playerFzq(rt, player, stat)`
- `enemyBoy(rt, enemy, stat)`
- 子过程 `playerFzr`、`playerFzt`、`playerFzu`、`playerGaf`、`playerGah`（可内部）
- `applyCap(rt, stat, value)`（委托 `bk.bau`；`bk.bas` 表随 `kernel` 数据/常量，U-014）
- `makeStatReader(rt)` 返回 `(target, statId) => f64`：对 Player 走 `playerBow`，对 Enemy/Character 走 `characterBow`；供 bqa/wl 的 `rt.stat` 复用。

### 7.2 `rt` 输入（建议形状；缺必需字段 → `TypeError`）

| 键 | 签名 | 语义 | 必需 |
|---|---|---|---|
| `rt.characterFields(c)` | `→ { level, hp, maxHp, stats:{…} }` | 读 `Character.boy` 的直接字段（按新 dump 偏移语义，明文数值） | 是（Character/Enemy）|
| `rt.playerFields(p)` | `→ { primaryStat, basePrimaryStat, baseLifeOnHit, baseLifeOnKill, baseCooldownReduction, boyOverrides:{11,12,13,…} }` | `Player.boy` 覆写与 `fzh` 输入 | 是（Player）|
| `rt.enemyFields(e)` | `→ { level, encounterType, baseAttackSpeed, config:{…}, world:{…}, map:{…} }` | `Enemy.boy` 的 `cfg2[+0xd4..+0xe8]`、Elite 倍率、`fk.dlf/dld`、`MapData`、波次状态 | 是（Enemy，仅 stat 3/6/7）|
| `rt.statDictionaries(p)` | `→ { pvh, pvi, pvl, pvm, pvv, pvw, pvx, pvy }`（每项为 `Map<number,number>` 或普通对象） | 八字典快照；缺键=0 | 是（Player）|
| `rt.statConversionLists(p)` | `→ { pwt, pxi }` | `gah` 输入列表 | 是（Player；空数组亦可）|
| `rt.statConditional(p)` | `→ { pxj, pxs, pxp, pxq }` | `gaf/fzt/fzu` 输入 | 是（Player；空数组亦可）|
| `rt.statusStack(ctrl, statusData)` | `→ int` | `bmz`；`fzu/gaf` 用 | 是（有状态项时）|
| `rt.statusHas(ctrl, statusData)` | `→ bool` | `bmw`；`fzt/gah` 用 | 是（有状态项时）|
| `rt.condition(cond, args)` | `→ bool` | `ggl`/玩家条件；`fzt` 用 | 是（有 pxp/pxq 时）|
| `rt.capOf(statId)` / `rt.applyCap(statId, v)` | `→ number` | `bk.bas`/`bk.bau`（可默认按 U-014 内置表，rt 可覆盖）| 可选（默认 U-014 表）|
| `rt.gameConfig` | `{ cji, dld, dlf, worldState, mapData }` 或函数组 | `Enemy.boy` 的难度/成长/地图倍率，**不内置数值** | Enemy stat 3/7 必需；缺 → `TypeError` |
| `rt.statusPost(ctrl, stat, value)` | `→ number` | `blr` 状态层后处理 | 可选（无 ctrl 时跳过；有 ctrl 但未提供 → 不调用、原值返回，或按契约抛错？见 §7.4）|
| `rt.onUnresolved(code, detail)` | `→ never | 值` | 进入未闭合分支时的出口（A-02 特殊路径、未知写入等）| 可选；默认抛 `Error` |

> `bqa.js` 现有的 `rt.stat(target, id)` 语义保持不动：它应代表**最终聚合值**（对 Player=bow/fzq；对 Enemy=bow→boy）。实现新 stats 模块后，可在 `rt.stat` 内部委托 `makeStatReader`。

### 7.3 取整与数值纪律

- 账本内：`double` 全程（JS number）；`Enemy.boy` 的 f32 入参在 `cji` 前按 `Math.fround` 处理成 float 语义（读 `base_*`、`cfg2` 系数都是 f32；`cji` 返回 double）。
- `fzq` 的 `ObscuredDouble` 解码结果、`gah` 的 `bow(from)` 都是 double；不要中途 `fround`（对照 `fzq` 指令全是 `movsd/addsd/mulsd`）。
- `Character.boy` 的 `lqj`/`lot` 返回 int32/float，转 double 后参与后续；`Enemy.boy` stat 3/7 用 `lqj` level（int），f32 系数经 `cvtss2sd`。
- 上限：`applyCap` 用 `bk.bau` 语义；注意 `bas(0/1/2)=+inf`。

### 7.4 错误与未闭合策略

- 缺必需回调/字段（`characterFields`、`playerFields`、`statDictionaries`、`enemyFields`/`gameConfig` 当 stat 3/7）→ `TypeError`。
- `Player.bow` 特殊路径（`pwv>0 && !pww`）→ 调 `rt.onUnresolved('PLAYER_BOW_SPECIAL', …)`；未提供则抛 `Error`。
- `pvx` 非空但无来源证据时：仍按 `fzq` 公式加进 flat（这是指令事实）；来源由数据注入，不在内核猜测。
- 状态层 `blr`：当 `ctrl` 存在且 `ctrl[+0x10]` 存在时，若 `rt.statusPost` 缺失，按「不伪造状态结果」原则调 `rt.onUnresolved('STATUS_POST_MISSING')` 或抛 `TypeError`；不得静默跳过。
- 所有枚举/字段以新 dump 名为准，旧名只留注释（对齐 bqa.js 约定）。

---

## 8. 未闭合清单（每条带 RVA/字段/所需证据）

| id | 项 | 位置/证据 | 所需证据 |
|---|---|---|---|
| **A-01** | Enemy.boy 的全局配置对象与倍率语义 | `0x7f5f10–0x7f62c8`；`Enemy +0x1cc=EncounterType`；`GameConfig.cji@0x7b39e0`；`fk.dlf@0x81a460`、`fk.dld@0x81a280`、`0x51dcb0`、`MapData.cos@0x7befa0`、`[[0x4c15d0]+0x70]+0x134`；`cfg=[global+0xb8][0]`、`cfg2=cfg[+0x20]`、`global+0x70`、`global+0x78` | `dump.cs` 中这些类的字段名/行号；指认 `global` 宿主类；运行时 Enemy stat 3/7 的快照（等级、EncounterType、乘数）以验证 cji/Elite/difficulty 次序。无证据前由 rt 注入，不内置数值 |
| **A-02** | Player.bow 特殊路径（`pwv`/`pww` + 全局 StatType 列表的最大值/差距阈值） | `Player.bow@0x55f5a0` 分支 `0x55f6xx–0x55f839`；`Player +0x33C pwv`、`+0x340 pww`；全局列表 `[global+0xb8][0]`；常量（阈值、`pwv+1`） | 找到置 `pwv` 的写入点/调用者（扫描尚未完成）；触发条件与数值样本；文档语义命名。默认路径不受影响 |
| **A-04** | 状态/天赋聚合列表的填充点与逐项语义 | `pxj@0x390`、`pxs@0x3D8`、`pxp@0x3C0`、`pxq@0x3C8`、`pwt@0x330`、`pxi@0x388`、`pvx@0x288`；`gbh/gbi/gbj/gbm/gbp/gcj`；`fzt/fzu/gaf/gah` 读取点 | 每个列表的写入者（反汇编 xref 或 Probe 快照）；`pxv` 写入者；`fzt/fuz` 的 ModifierType/条件语义；`ggl` 各 `PlayerCondition` 的具体判定。需要新反汇编或运行时快照 |
| **A-05** | 生活技能（LifeSkill）静态来源 | `LifeSkillEffect_StatModifier.cmg` → `gbs/gbt`；`gbm@0x565c00`；生成物无 life_skills 表 | SO 表 `LifeSkill*` 的抽取（data-scout）；或明确其发包字段 |
| **A-06** | Mastery（U-035）残余：`elz/elk` 源数据、`gbp` 逐 Stat 顺序、`gbo/gbn` 跳过/清空条件、运行值 | `Player.gbp@0x5662f0`、`gbn@0x5661d0`、`gbo@0x566280`；`new-mechanics §2`；`docs/03` line 95 | `SkillMasteryConfig` 等表的生成数据；`exclude_from_mastery` 的实机样本；四职业 Mastery 快照 |
| **A-07** | 效果类→账本的映射边界 | `EquipmentEffect_StatModifier.cgs`、`StatConversion`、`TalentData`/`TalentEffect` 各类、`RuneSet` 累计、`Gem`/`Item` 效果；生成物里的 `_class` 清单与未解码类 | 逐 `_class` 确认（哪些走 gac/gad、gdk/gdl、gbs/gbt；哪些只进 `px*`）；与 data-scout 的字段对齐清单 |
| **A-08** | Enemy 成长/难度/地图系数数据缺失 | 同 A-01；生成物无 GameConfig/HeroData/Difficulty/MapData 数值 | 从 SO 导出或 Probe 采样；data-scout 补生成物 |
| **A-09**（已闭合）| `Player.boy` 11/12/13 与 `Character.boy` 的字段语义 | `Player.boy@0x560070`、`Character.boy@0x6a0790`；`dump.cs:403660–403820`、`dump.cs:379298` | 已按 `dump.cs` 逐字段核对：`Player +0x1A4 BaseLifeOnHit`、`+0x1B8 BaseLifeOnKill`、`+0x1CC BaseCooldownReduction`；`Character.boy` 只读 8 个 `Base*` 字段（§3.1）；`fzh` 0/1/2 → `PrimaryStat` 分支已实。残余：无 |
| **A-10** | 状态层 `StatusEffectController.blr` 及状态刷新链 | `0x4e9eb0`；`pxj/pxs` 的写入；`blg/blf/bll/bma` 等 | 属 U-035/状态层里程碑；本规格只固定 `bow` 结尾调用与 rt 钩子 |
| **A-11** | 重建时序：`gbi` 清空/重填与运行时读（`fzq`）交错 | `gbi@0x5645a0`、`gbh@0x562ad0`、`gbj@0x565c20`、`gcj@0x5673c0`、`gbp@0x5662f0` | 事件顺序/生命周期；`fzq` 是否可能读到半重建字典（对拍/样本）|

> A-03（gaf/gah/fzt/fzu 的逐项细节）并入 A-04；本规格已给「框架 + 读取点 + 公式位置」。

---

## 9. 对 `docs/03` 的建议

- **U-030**：主体可闭合——`Character.boy` 的 switch 分支（3–7、10、14、22；其余 0）、`Player.boy` 覆写（0/1/2/11/12/13）、`Player.bow→fzq` 完整公式、`Enemy.boy` 的 3/6/7 分支与 `GameConfig.cji` 均已逐指令核对。建议把 U-030 拆为：
  - U-030a（已闭）：读取/聚合公式（本文 §3）；
  - U-030b（未闭）：A-01/A-08 的 Enemy 配置语义与数据；
  - U-030c（未闭）：A-04 状态/条件列表填充与逐项语义；
  - U-030d（未闭）：A-05/A-06 生活技能与 Mastery 数据源。
- **U-035**：复核确认「`pvy` 在 `fzq` flat 侧、`gbp` 注入、`pow` 与 `bow` 递归无关」已由本规格 §3.5/§4 与指令核对；残余保持为 A-06（数据/顺序/样本），不建议再声称规格未闭合。
- **G-03 / G-15**：G-03（属性合成）可标为「公式闭合、数据注入待 A-01/A-04/A-05/A-08」；G-15（StatType→存储→getter）可标为「枚举/字段/读取链闭合，写入者清单见 §4 的未决项」。`docs/01` 中 `Character.boh→bow` 的旧命名建议随本规格统一（`bow` = 聚合、`boy` = 原始），并与 `character-bqa.md` 的别名对照一致。

---

## 10. 证据索引

| 内容 | 位置 |
|---|---|
| 真源 DLL / dump | `C:\Code\Deskrawl-Reverse\data\schema\dump.cs`（新构建，SHA `AC597E35…`）；`script.json` / `aliases.json` |
| 反汇编（本轮落盘） | `.audit/spec-attrs/`：`character_bou_bov_bow_boy.asm`、`character_boy.asm`、`character_bow.asm`、`player_bow.asm`、`player_boy.asm`、`player_fzq.asm`、`player_fzr.asm`、`player_fzt.asm`、`player_fzu.asm`、`player_gaf.asm`、`player_gah.asm`、`player_ggl.asm`、`player_gac.asm`、`player_gad.asm`、`player_gbs.asm`、`player_gbt.asm`、`player_gdk.asm`、`player_gdl.asm`、`player_gbh.asm`、`player_gbi.asm`、`player_gbj.asm`、`player_gbm.asm`、`player_gbp.asm`、`player_gcj.asm`、`player_gck.asm`、`player_fzh.asm`、`player_geq.asm`、`player_git.asm`、`enemy_boy.asm`、`gameconfig_cji.asm`、`fk_dld.asm`、`fk_dlf.asm`、`mapdata_cos.asm`、`ctrl_blr.asm`、`bk_bas.asm`、`bk_bau.asm`、`gm_duv.asm` 等 |
| 既有规格 | `docs/specs/character-bqa.md`（§1/§2/§8/§10）、`docs/specs/wl-children.md` §1、`docs/specs/damage-effect-wl.md` |
| 既有 recon | `docs/recon/new-mechanics.md` §2（Mastery）、`docs/recon/rebuild-bqa.md` §2（旧→新符号表）、`docs/recon/character-bqa.md`（bqa 链）|
| 数据形状 | `kernel/data/generated/*.json`（heroes/enemies/equipment_effects/talents/…；语义字段以生成器 `_schema` 为准）|
| 样本请求 | `docs/requests/attr-samples.md`（本轮新建）|
