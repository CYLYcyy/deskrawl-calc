# 新机制样本与 Probe 字段请求（U-035…U-041）

对象：新构建 `GameAssembly.dll`（SHA-256 `ac597e35…c24cd2b`）。规格见 `docs/specs/new-mechanics.md`。
目的：让 Mastery（U-035）、DivineRing4（U-036）、Hydra 毒/腐沼（U-037）、`ConditionalDamage.Multiplicative`（U-040）与新效果类（U-041）能从"反汇编闭式"升级为"readout 逐操作数验收"。

当前归档（含 `20261231T032021032Z_Sorcerer-70` 基线）均不覆盖这些机制，以下样本全部需新采。已确认的"可直接消费"部分见规格 §7；本请求只列 `[F]`/`[U]` 项。

---

## 1. 需要的 Probe 新字段 / 新 trace 事件

现有 hook（旧构建名）：`wl_enter`、`vn_return`、`vm_return`、`bov_return`、`gcr_return`、`character_bpv_return`/`player_bpv_return`、`bpy_return`、`player_bpz_return`。新构建需要：

### 1.1 高优先：一次样本即可关闭多条

| 建议事件 | RVA（新） | 抓取内容 | 关闭项 |
|---|---|---|---|
| `player_bqk_factors`（`Player.bqk` 返回前，或分两段） | `0x572840` | 入参 `(player, target, ability, damageType)`；`S0`（= `Character.bqk` 返回值 + Elite `gha`）；进入 pxl 前的 `xmm7` 与 `xmm9`；pxl 段结束后 `xmm7`/`xmm9` 及 `0x57310f` 乘后值；pxd/pxe 后 `xmm7`；`pxa/pxb/pwy/pwz`；`isControlled=bpx||bpz`、`isSlowed=bpv`、`isElite=bpu`；最终返回值 | U-040 `(S0+Σadd)×Π(1+mul)` 验证；U-036 尾部因子；pxd/U-041 因子；整体 `Player.bqk` 校验 |
| `player_bqk_cond`（pxl 循环内每条命中/未命中） | `0x572cf8`–`0x572ea7` | 条目 index；`Condition/Status/DamageType/Bonus/BaseBonus/Multiplicative`；`e.Ability`；`curAbility/curType`；`typeMatch`、`abilityMatch`（`ggz` 结果）、`predicateHit`、`value`；累加器 `xmm7/xmm9` 更新前后 | U-040 完整闭式；`ggz`/`ggj`/谓词对照 |
| `player_bqk_mid`（pxd/pxe 循环） | `0x573122`–`0x57340b` | 每项 `(Ability,PerSummon)` / `(Status,PerStack,Tag)`；`pxc` 查表结果与 `count`；`bam`/`bmz` 结果；因子乘前/乘后 | U-041 DamagePerActiveSummon；pxe 公式 |
| `player_bpv_auto`（或复用 `player_bqk_factors` 的返回） | `0x572840` | 同 wl 调用点 `0x4a72e2` 的 `ggv` 返回；`Player.bqk` 返回 double | U-036/U-040/U-041 端到端 |
| `ggv_return` | `0x5722a0` | `(player, ctx, target)`；`ctx.msa` 指针；pxh 命中项 `(halfAngle, bonus)`；helper `0x4ecfe0` 输出角度（度）；返回 double | U-041 AbilityCenterDamage |
| `vn_ggb`（`c.wc` 暴击段） | `0x4a18c0` 附近 | `c.vi()` 指针、`c.msa`；`Player.ggb(vi, 23, c.msa)` 返回 f32；进入/离开的 `base`（double） | U-041 AbilityModifier（CritDamage 类） |
| `gga_return` | `0x56f910` | `(player, stat, ability, tag, modifier, isPercent)`；`pza/pzb`（旧名 pql/pqm）写前/写后键与值；写入字典（pza 或 pzb） | U-041 AbilityModifier 注入 |
| `ggb_return` | `0x56fdd0` | `(player, stat, ability)`；`pza` 命中值；`pzb` 各命中 tag/值；求和返回 | U-041 AbilityModifier 查询 |

### 1.2 DivineRing4（U-036）

| 事件 | RVA | 字段 |
|---|---|---|
| `divine_ring4_cer` | `0x79e080` | `player`、`ControlledBonus`、`SlowedBonus`、写前/写后 `pxa(+0x34C)`、`pxb(+0x350)` |
| `player_bqk_tail`（可并入 1.1 的 `player_bqk_factors`） | `0x57399d`–`0x573a70` | `bpx()`、`bpz()`、`bpv()` 布尔；`bpu()` Elite 布尔；`pxa/pxb/pwy/pwz`；`B=1+pxa+pxb`；`factor`；`xmm7`；最终 double |
| `ctrl_state`（可选，轻量） | — | 取样时输出 `ctrl+0x68..0x6E` 字节、`njc/njd/nje[MoveSpeed=10]`，便于核验谓词 |

### 1.3 Hydra DOT（U-037）

| 事件 | RVA | 字段 |
|---|---|---|
| `dot_apply`（`DamageOverTimeBehavior.bcf` 入口+分支后） | `0x4bc500` | `this`（DamagePerTick/DamageType/CanCrit/ReapplyMode）、`bo` 指针；`ctx.msa/ctx.msg/ctx.msq`；`ctx.msg.bpy(ability)`（double）；`newDmg`（bck 返回 double）；`dur`（bld 返回 f32）；`mode`；进入前 `bo+0x60/0x34/0x38/0x18/0x28/0x54`；分支后全部同字段；`bo+0x40` caster、`bo+0x10` StatusEffectData |
| `dot_bck` | `0x4bd4d0` | `caster`、`this.DamagePerTick`；`bovRaw(int64)`（`caster.bov(0, DamagePerTick)`）、`typeBonus`（`Character.bqj` double）、`s62`（`min(stat62,cap62)` double）、`msqBpy`；返回 double |
| `dot_tick`（`bcg` 入口+返回） | `0x4bc8e0` | `bo+0x60/0x34/0x3C`；`target`；`bpv(target,null,Poison)` 返回 double；`cnt`；`critOut/critFactor`；`Math.Round` 前后；`dmgInt`；`bqa` 实际参数；bqa 返回；`caster` 等级（`ObscuredInt.lqj`）；`target` HP 前后 |
| `dot_crit` | `0x4bd240` | `CanCrit`、`d`、`Random.value`、`bqg(caster,target,null)` 返回、`crit`；`stat5`、`Player.ggg`（若 caster 为 Player）返回、`stat60`、`mult`、返回值 |
| `statmod_bcw` | `0x4c12a0` | `bo`（level、stacks、nhy、StatusEffectData+0x21）、每个 modifier 的 `Base/PerLevel` 解混淆值、`max(0,level-1)`、乘层数前后、`nhy` 乘后、输出 `StatModifier` 列表 |
| `dot_bld`/`dot_ble`/`dot_blf`/`dot_bla`/`dot_bkm`/`dot_bkn`（可选） | `0x4e7700/0x4e7850/0x4e7950/0x4e5cc0/0x4e5ab0/0x4e5ba0` | 入参/返回值；这些目前只有签名，用于关闭 §4.7 的未项 |
| `ctrl_bpm` / 状态施加 | `0x4e81f0` | `ctrl+0x6B` 写入者/读值（Hydra 的 Immune 语义归 U-021，可后续） |

### 1.4 状态谓词/公共（可并入上面事件，或独立）

| 事件 | RVA | 字段 |
|---|---|---|
| `char_bpu`（Elite） | `Character.bpu` 虚槽 / `Enemy.bpu 0x7ed8f0` | `Enemy+0x1CC EncounterType`（`Elite=1, Boss=2` 均为 true）；返回 bool |
| `char_bpv`/`char_bpx`/`char_bpz`/`char_bqf` | `0x6a0ed0/0x6a1090/0x6a1330/0x6a1990` | 各谓词返回 bool；所需 ctrl 字段（`+0x68..+0x6A`、`njc/njd/nje[MoveSpeed]`） |
| `char_bqj`（DOT 类型修正） | `0x6a1d20` | 入参 `(caster, damageType)`；返回值。公式已闭合：`stat(23+type)+1+stat(65)`（type=0..5 对应 Stat 23..28；越界取 23）；样本用于核对 `bqj` 与 `bck` 的组成 |
| `player_gha`（Elite 附加） | `0x574390` | `(player, ability)`；`pxy` 命中的 tag/值、`pyq[ability]`、`ggy(18)`、`ggb(18)` 各段与返回 f32；用于核对 `Player.bqk` 的 `S0 += gha`（仅 `target.bpu()` 为真时） |
| `player_ggj`/`ggz`/`gga`/`ggb` | `0x570e40`/`0x574130`/`0x56f910`/`0x56fdd0` | 入参/返回；`ggj` 的 `ctrl.bmw(status,false)` 结果；`ggz` 的 `bam`/`InheritsBuffsFrom` 结果；`gga` 写的字典键；`ggb` 的 `pza/pzb` 命中 |

### 1.5 `bqa` 入口（DOT 路径尤其需要）

- 现有 `bqa` hook 只覆盖 wl 路径。DOT 在 `bcg` 内通过 forwarder `0xeb50` 调用 `target.bqa`，参数与 wl 不同（`caster=bo+0x40`，`source` 槽是 `StatusEffectData`，`isDirect=false`，`suppress=false`，`level` 来自 `caster+0x20` 的 `ObscuredInt`（若 `caster` 无效则 1））。
- 需要 `bqa_enter`：`target`、`damage(int64)`、`crit`、`damageType`、`level`、`isDirect`、`caster`、`source`（含对象类型：AbilityData/StatusEffectData）、`suppress`；以及 `bqa_return`（bool）。用于核对 §4.4 的参数顺序与 `source` 语义（规格 §9-6 标为 [F]）。

### 1.6 Mastery（U-035）

| 事件 | 位置 | 字段 |
|---|---|---|
| `mastery_state` | `MasteryState` (`SavedStash` +0x60？或 `CloudClient+0xA0`) | `Counts[]` 的 `(id, n)`、`collected/claimed`；需同时记 `MasteryConfig{PointsPerBonus, BonusesPerMajor, Bonuses.Length, MajorBonuses.Length}` |
| `eme`/`emd`/`emb`/`elz` | `0x4f3c30`/`0x4f39e0`/`0x4f3870`/`0x4f3460` | 入参/返回：`emb()` int、`emd(i)` 的 Stat/Value、`elz()` 总点数、`eme()` 输出字典键值；`elk(id)` 的 id→points 映射（关闭 §2.4） |
| `gbp_enter`/`gbp_return` | `0x5662f0` | `pvy` 写入前/后条目；`stat7`/`stat14` 与 `baf` 结果；`HP(+0x118)`、`Mana(+0x120)` 前后；`byte[global+0x180]` |
| `fzq` 采样（可选） | `0x55f8d0` | `pvy[stat]` 读取、返回值增量；按 Stat 逐项（`bow` 调用两次）；用于确认 Mastery 加在 cap 前还是后 |

### 1.7 AbilityEffectOverride / AlwaysHealthConditionalDamage

| 事件 | RVA | 字段 |
|---|---|---|
| `aeo_cew` / `aeo_state` | `0x7924c0` / `Player+0x310` | `cew(int a, c* b)` 的 `a`；`b.caster`、`b.msa`、`_player`、`_count`、`CastsRequired`、`_count` 更新；`Player+0x310` 在写入前后条目 |
| `override_consume` | 消费 `Player+0x310` 的 cast 管线（**需逆向定位**） | 哪次施放读取、是否替换 `AbilityData.Effects`；样本中记录 `SpawnProjectile.HitAllInRadius` 前后 |
| `always_health_flag` | `0x798fe0` + `Player+0x15C` | `cer` 调用时 `player` 指针；`+0x15C` 写前/后（注意 `Player.gbh` 会将其清 0，需记录两者顺序） |
| `char_bqk_health_branch` | `Character.bqk` `0x6a1e75`/`0x6a1ebf` | 攻方 `+0x15C`、目标 HP/MaxHP、`baf(29)`/`baf(30)` 返回值与分支命中 |

---

## 2. 最小样本清单（按采集成本排序）

每个样本都需要：完整 `readout` 归档（至少伤害事件 + 对应 `bqa`/`wl` 组）、`wl_enter`/`vn_return`、`bqa_enter`，以及上面的新事件。

### S1. U-035 Mastery（1–2 个归档）

- 角色：带 Mastery 天赋点（**不要**用全 0 的新档；最好分别取 `elz` 落在 `BonusesPerMajor` 边界两侧的两个存档）。建议直接用现有 Sorcerer-70 装等的角色，先在 US 里加/减一点 Mastery 存两档。
- 动作：对训练假人各放一个固定技能 ≥3 次，触发至少一次暴击/非暴击（看 vn）；记录面板属性；同一件装备重复穿戴/卸下。
- 验收：`eme` 字典 ← `elz`/`emd`；`pvy` ← `gbp`；`fzq` 属性增量 = `pvy` 对应值（或按 fzq 的 cap 规则）；`hpCap/manaCap` 钳制。
- 需要的 trace：`mastery_state`、`eme`/`elz`/`emd`、`gbp_*`、`fzq`（至少命中 Stat 列表）。

### S2. U-036 DivineRing4（2–4 个归档，或 1 个归档中 4 组动作）

- 装备：`DivineRing4` 或 `AncientDivineRing4`（控制 0.70/0.35 或 1.0/0.5），并带一个能稳定施加**眩晕或定身**的技能和一个**减速**技能；测试目标用普通怪与精英/Boss 各一。
- 四个目标状态组合：`{普通, 受控, 减速, 受控+减速}` × `{普通怪, 精英}`；每格至少 3 发同技能（幼体或召唤物也可，只要命中同一目标）。注意控制/减速应在其**控制效果存续期间**命中。
- 验收：`divine_ring4_cer` 两值；`pxa/pxb` 与 `bpx/bpz/bpv/bpu`；`player_bqk_factors` 的最终因子；伤害比 = `(1+pxa·isControlled+pxb·isSlowed)`（乘 `pwz/pwy`，无 ngn 时应为 1.0）；`isElite` 时用 `pwz`。

### S3. U-040 ConditionalDamage.Multiplicative（2–3 个归档）

- 装备：`HunterSetRune3`（4 件套 `HunterSetRune3_Effect4_Damage`，2.4 倍对 HunterPoison 目标毒的增伤）。技能：带 Poison 伤害的技能（猎人毒系）和一个 Physical 技能作对照。
- 动作：目标**有** HunterPoison（先叠毒）与**无** HunterPoison（刚刷新/等毒消）各打 ≥3 发毒技能；再用 Physical 技能打同一目标（有/无 HunterPoison）各 2 发。
- 验收：`player_bqk_cond` 每条的 `typeMatch/abilityMatch/predicateHit/value`；HunterPoison 命中时 Poison 伤害乘区 `×3.4`，无状态时 `×1.0`；Physical 恒 `×1.0`。
- 关键：**这是验证 `(S0+Σadd)×Π(1+mul)` 与"无状态=×1.0"的核心样本**——同技能同目标同装备，只切换 HunterPoison 有无；用 `player_bqk_factors` 中的 `S0`、pxl 后 `xmm7/xmm9` 与最终返回值核对，并确认没有额外的 `S0` 归零/清零。

### S4. U-041 AbilityModifier（HunterSetRune1_Effect6_CritDamage）（1–2 个归档）

- 装备：`HunterSetRune1`（2/4/6 件套激活 `HunterSetRune1_Effect6_CritDamage`，Tag=14 Trap，Stat=23，Modifier=2.8）；技能：一个带 `Trap(14)` tag 的攻击技能（如陷阱/爆炸类）与一个不带 Trap 的技能；保证有暴击（高暴击率或多次出手）。
- 验收：`gga_return` 的 `pzb[(23,14)] = +2.8`（旧名 pqm）；`vn_ggb` 的 `ggb(vi, 23, ability)`：Trap 技能返回 2.8、非 Trap 返回 0（或按其 tag 的其它条目）；`vn_return` 暴击结果比 = `3.8`（1+2.8）对 `1.0`；非暴击不受影响。
- 注意：需要同时记录 `ability_ptr` 是否为 `vi` 中所持的同一 AbilityData（规格 §9-2 的继承问题）。

### S5. U-041 DamagePerActiveSummon（1 个归档，含 0/1/2/3 召唤梯度）

- 装备：`SorcererSetRune1`（`SorcererSetRune1_Effect2_Damage`，SummoningAbility=67489 SorcererSpecial2，DamagePerSummon=1）；技能：Sorcerer 的召唤技能 `SorcererSpecial2` 与一个受该增伤影响的主伤害技能。
- 动作：分别在场 0、1、2、3 个该召唤物时释放主伤害技能 ≥2 次（记录 `pxc` 的 count）。
- 验收：`player_bqk_mid` 的 pxd 项 `(67489, 1.0)` 命中、`count`；因子 `×(1+count)`；`ggv/pxd` 日志。

### S6. U-041 AbilityCenterDamage（1 个归档，多个命中位置）

- 装备：`LegendaryShoulder8`（Ability=67461 HunterHeavyAttack2，HalfAngle=5，DamageBonus=1.7）。
- 动作：用 HunterHeavyAttack2 命中假人**正前方、侧向、背后**（或至少两个角度），重复 3 次；记录目标/施法者位置和朝向。
- 验收：`ggv_return` 的 angle（helper 0x4ecfe0 输出，单位度）与 `HalfAngle=5` 比较；`angle<=5°` 时 `×(1+1.7)=2.7`，`angle>5°` 时 `×1.0`；同时核对 `A=ctx+0x40` 向量与 `delta=(target.x-ctx[0x28],0,target.z-ctx[0x30])` 的数值。

### S7. U-041 AbilityEffectOverride（1 个归档；成本最高，若技能可及）

- 装备：`SorcererSetRune2`（`SorcererSetRune2_Pierce`，OverrideEffects=SpawnProjectile 改 hitAllInRadius 与 AttackScaling）；技能：对应施放技能。
- 动作：连续施放该技能 1/2/3 次，记录每次是否读取 `+0x310`、覆盖是否替换 `SpawnProjectile`、`HitAllInRadius` 取值与命中数（AoE 数）。
- 验收：`aeo_cew` 的 `_count` 到 `CastsRequired` 时写 `+0x310[Ability]`；下一次施放读取该覆盖；弹道命中数与 HitAll 一致。若无法采集（特征未解锁/技能不常用），至少给出 `aeo_cew` 的触发序列。

### S8. U-041 AlwaysHealthConditionalDamage（1 个归档）

- 装备：`AlwaysHealthConditionalDamage` 所属套装/物品（按物品 id 对应；spec 中未列具体 SO 名，采集前从 EquipmentEffects 反查）。
- 动作：对同一目标在**满血（>80% MaxHP）**、**受伤（<30% MaxHP）**、**中血（30–80%）** 三档各打同一技能 ≥2 发；再卸下该效果重复。
- 验收：`always_health_flag` 显示 `+0x15C=1`；`char_bqk_health_branch` 中 `baf(29)`/`baf(30)` 在装配后同时参与（或按实际分支）；带/不带效果的分血线伤害差符合 `Character.bqk` 公式（`DamageVsHealthy`/`DamageVsInjured`）。

### S9. U-037 Hydra DOT（1 个归档；优先级高）

- 场景：World Boss 场景的 Hydra（蛇）或其副本/木桩等效；采集 `WorldBossHydraVenom`（68223，9 层上限）与 `WorldBossHydraDialogue`（68222，免疫/对话）在玩家身上的施加与跳伤；`SlaveHydraMireMiasma`（68191）在场时目标/召唤物属性变化。
- 动作：
  1. 叠 1 层毒 → 等完整跳伤，记录 1 次；
  2. 叠到 2 层 → 等跳伤，记录；
  3. 连续叠到 9 层 → 等 ≥2 次跳伤；
  4. 第 9 层后再补一次毒（看层数/刷新/伤害变化）；
  5. 毒跳期间让目标受击/上其他易伤（可选）。
  至少捕获 3 跳不同层数的完整 `bqa` 伤害 + `bcg`/`bcj`/`bck` 中间值。
- 验收：
  - `bcf`：mode2 下 `newDmg`（`bck`）与 `bo+0x60` 取大（`newDmg=NaN` 保留旧值）；`bo+0x34` 递增至 9；`bo+0x38=level`；`bo+0x18=f64(dur)`；`bo+0x28=f32(dur)`。
  - `bcg`：`dmg = bo+0x60 × bpv(target,null,Poison) × (cnt>1?cnt:1) × nhy`；`× bcj`；`round`；`bqa` 参数与 target HP 差一致。
  - `bck`：`(bqj(caster,Poison)+min(stat62,cap62)) × (bov(0,0.06) × (msq×bpy))`；`bov` 为 int64 不截断，`bpy` 为 double。
  - `bcj`：`CanCrit=false` 时 `critOut=false`、返回 1.0；若观测到暴击，记录 `bqg(...,null)` 与 `ggg`。
  - `statmod_bcw`：若拿到 Miasma 状态，核对 `StatModifier{27, Flat, 0.96+(L-1)*0.096}` 与层数/`nhy` 乘子。
- 注意：DOT 不经过 `wl_enter`；其伤害以 `bqa` 事件单独出现（来源 `StatusEffectData`）。若一次样本中毒跳与玩家攻击同帧，需要按 `bqa` 的 `caster/source/isDirect` 区分。

---

## 3. 对照/回归与旧机制的关系

- 以上字段全部是**增量**；`Player.bqk` 的既有因子（`Character.bqk`、`gha`、`pxf`、`pxg` 等）仍按旧规格 `docs/specs/damage-effect-wl.md`/`wl-children.md` 验证。采集新样本时请同时保留旧链完整事件，避免新机制因子干扰对既有 wl 的回归。
- 新构建 `vn` 在暴击段多了 `× (1 + Player.ggb(vi, 23, c.msa))`；**实现者在任何暴击样本**（不限于 HunterSetRune1）都可能看到这一因子（`pza/pzb` 空时 ggb=0→×1）。请对 `vn_return` 保留 `crit` 与 `result`，并采 `vn_ggb` 以确认该因子在总结果中的位置。
- DOT 的 `bqa` 调用参数 `isDirect=false`，不会进 `msj`（命中集合），也不会触发 `c.va`/`Player.ged`（这些要求首发 `crit&&success`/`IsDirect`）——但会走 `bqa` 的减伤、状态 proc、死亡判定，故必须记录 `bqa_enter/return` 与目标 HP 变化。

---

## 4. 需要逆向补齐（拿到样本后仍需读 asm 的项）

按关闭收益排序：

1. `Player.bqk` 的 `Player+0x588`（`pzu`，旧 `prf` 对应，`0x572ee4`–`0x5730df`）条件列表循环与 `pxf/pxg` 循环（含 `DamagePerNegativeStatus` 的 `0x5735e1`–`0x5737c8`）未完整读；用于补齐 U-040 之外的条件增伤/减伤条目与 `S0` 之后的全部因子。
2. `Player.gga/ggb` 的**运行时表写入者**与 `ggb` 在 `c.wc` 暴击段之外的调用者（`Player+0x4E8/+0x4F0` 现命名为 `pza/pzb`）——`AbilityModifier` 的其余 stat 6/8/13/1 分支（`ght/ghq/gek/gel`，`0x574?`/`0x56?`/`0x57?`）未展开。`ggz`/`bam`/`ggj` 已闭合。
3. `bla@0x4e5cc0` / `bkm@0x4e5ab0` / `bkn@0x4e5ba0`（DOT 当前时间/时长字段）与 `bo` 的创建/初始化（状态施加路径，U-021）；`bld/ble/blf` 与 `Character.bqj` 公式已闭合。
4. `bqg(caster,target,ability=null)` 的空 ability 行为（`bcj` 暴击路径；当前 Hydra `CanCrit=false` 时不可达，若后续可暴击需补）。
5. `Player.gha` 依赖的 `pxy`（tag 和字典）、`pyq`（ability 字典）写入者，以及 `ggv` 所读 `ctx+0x40` / `ctx+0x28` 两向量的字段语义（公式及 helper 0x4ecfe0 已闭合，输出为度数）。
6. `Player.pwy/pwz`（`+0x344/+0x348`）与 `pxa/pxb` 的 `Player.ggn/ggo` 无直接 xref；其调用者/动态装备脚本未定位；当前按常量 1.0 / `cer` 累加处理。
7. `Player+0x310` 的消费端（U-041 AbilityEffectOverride）——`Player.gdf/gdi` 是写/读函数；需在 cast 入口附近找调用者与替换/追加语义。
8. `StatModifier` 列表的应用端（Miasma）：`bcw` 的输出列表由谁消费、何时重算（StatusEffect 结算/属性聚合）。
9. `MasteryState` ↔ `GameConfig.Mastery` 的 id 映射（`elk` 字典、`emh`、`elz` 数据源）与 `SavedStash+0x60`/`CloudClient+0xA0` 的读写；`fzq` 的逐 Stat 顺序。
10. **新 `c.vm`（`c.wb`）的 Arcane 分支**：`stat22` 为 `AbilityModifier.ModifiedStat.ArcaneBonusScaling`，用 `baf(28)`（`DamageArcane`）权重；需要样本验证 `c.wb` 返回值与 `Character.bov` 的交互。`c.vn` 的新 `Player.ggb(vi,23,ability)` 也需采样。

---

## 5. 交付物与验收口径

- 每个 S 样本一组 readout 归档 + 上述 trace 的 record（jsonl），建议文件名带机制与日期（如 `20270101T..._DivineRing4`、`..._HydraVenom`）。
- 验收先跑 `docs/specs/new-mechanics.md` §8 的断言；每条 `[F]` 被样本覆盖后在 `docs/recon/` 或本文件记一条"closed by <archive>"；仍缺样本的机制保留在 unresolved（U-035…U-041）台账，不以"通过"计。
- Probe 侧改动不归本仓；本请求只给字段/事件/样本清单，具体 hook 实现与 ABI 由 Probe 维护者确定。

---

*生成：2026-12-31，基于新构建静态分析；只列需要新增的输入与样本，已闭合公式见规格。*
