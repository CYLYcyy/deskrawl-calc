# 状态行为层样本与 Probe 字段请求（G-02 / G-14 剩余）

对象：新构建 `GameAssembly.dll`（SHA-256 `ac597e3569650fb4c7f5a00dcdd78c92feefe3c66bacec8981326fc60c24cd2b`）。规格见 `docs/specs/status-behavior.md`（下称“规格”）；受击链契约见 `docs/specs/character-bqa.md`。
目的：状态层入口 `blv/blu/bma/blw/blx` 的**公式**已按反汇编闭合（规格 §2–§3），但现有 readout 归档（`docs/recon/replay-bqa.md`、`docs/recon/readout-coverage.md` 已观测到 `Vulnerable`、`StaticElectricity` 等状态）只有“发生了伤害”，没有**逐状态字段快照**与**入口入出参**，无法把 `blv/blu/bma/blw/blx` 与各行为子类做成逐操作数对拍。以下样本/字段全部需新采或新导出。

---

## 1. 需要的 Probe 新字段 / 新 trace 事件

### 1.1 高优先：一次样本即可关闭多条

| 建议事件 | RVA（新） | 抓取内容 | 关闭项 |
|---|---|---|---|
| `status_snapshot`（在 `bqp` 入口与每次 `blp` 末尾各打一次；可挂在 `bqp_enter` 已有事件上） | `0x6a24e0` 入口 / `0x4e9280` 返回前 | 对 `ctrl[+0x20]` 每个状态：`data.Name`、`data[+0x21]`(Stackable)、`data[+0x24]`(MaxStacks)、`bo+0x18` 剩余时长、`bo+0x20`、`bo+0x28`、`bo+0x2C` 截止时间、`bo+0x30` tick 累计、`bo+0x34` stacks、`bo+0x38` level、`bo+0x3C` 倍率、`bo+0x40` 来源、`bo+0x54` category、`bo+0x78`/`bo+0x80` 护盾；`data[+0x60]` 各 behavior 的 `__type__` 与数值字段（`AmplificationPercent`/`ReductionPercent`/`DamageBonus`/`MaxHPPercent`/`MaxManaPercent`/`DamagePerTick`/`DamageType`/`CanCrit`/`ReapplyMode`/`FilterByDamageType`/`AffectedDamageType`/`AddOnReapply`/`MaxStacks`） | U-S2、U-S3、U-S6、U-S8 |
| `ctrl_flags`（`bqp` 入口、`blv` 后、`blu` 后、`bma` 后、`blp` 返回前） | `0x6a24e0` / `0x4e9280` | `ctrl+0x68..0x6E` 7 字节 + 参与判定的状态名 | 规格 §4 全表；U-S1 |
| `blv_io` | `0x4ea3a0` 入口+返回 | `(this, dmg_in, damageType, dmg_out)`；逐 behavior：`__type__`、`dmg` 进/出（槽 14 `bcc`） | 规格 §3.3；`DamageDealtReduction` 对拍 |
| `blu_io` | `0x4ea060` 入口+返回 | `(this, dmg_in, damageType, dmg_out)`；逐 behavior：`__type__`、`dmg` 进/出（槽 13 `bcb`） | 规格 §3.1/§3.2；`DamageAmplification`/`DamageReduction` 对拍 |
| `bma_io` | `0x4eb0c0` 入口+返回 | `(this, dmg_in, absorbed, dmg_out)`；逐护盾状态：`data.Name`、`+0x78` 前/后、`+0x80`、是否被移除；`blp` 前后 `ctrl+0x68..0x6E` | 规格 §2.3；护盾归零/部分吸收/多护盾逆序 |
| `blw_io` | `0x4ea690` 入口+返回 | `(this, ability, product)`；逐 behavior：`data.Name`、`Tag`、`bbv` 返回 double；`ability.ws(Tag)` 结果 | 规格 §3.4；U-S2（`bo+0x3C`） |
| `blx_io` | `0x4ea990` 入口+返回 | `(this, target, sum)`；逐 behavior：`data.Name`、`bo+0x40` 来源、`bcv` 返回 f32 | 规格 §3.5；U-S10 |
| `blp_out` | `0x4e9280` 返回前 | `ctrl+0x68..0x6E`；`ctrl[+0x58]` 中每个 `StatModifier` 的 `Stat/Type/Value`（`ObscuredFloat` 解码后） | 规格 §2.4；`StatModifierBehavior` 对拍（U-S9 入口） |

> 若一次采样不能同时挂多个事件：`status_snapshot` + `ctrl_flags` 为必需；`blv_io`/`blu_io`/`bma_io` 按 §2 的场景分别采。

### 1.2 可选（补反汇编即可，不一定要样本）

| 建议 | 内容 | 关闭项 |
|---|---|---|
| 反汇编 `blq`（`0x4e…`，见 `ctrl_flags.asm` 内 `blq` 块） | `StatModifier` 合并/夹取规则、`+0x40/+0x48/+0x50` 字典键 | U-S9 |
| 反汇编 `DamageOverTimeBehavior.bcg` 全函数 + `bch/bci/bcj/bck` | 每跳累计 `+0x60/+0x68/+0x70`、`DamageType`/`CanCrit`、`ReapplyMode`、经 `0xf400` 调 `bqp` 的完整链路 | U-S4 |
| 反汇编 `blf/blb/blc` 完整流程 | tick 间隔公式、到期递减（`st[+0x18]`）、`ReapplyMode`/`bcs`/`bbz` 参数 | U-S5、U-S8 |
| 查 `StatType` 常量表 | 14 的名称（规格 §3.6 推为 MaxMana）；7=MaxHealth 已核 | U-S7 |
| 查 `StatusEffectController.<>c.bko/bkr`、`bp`/`bq` 等 | `bko` 判据、`bkr` 用途 | 规格 §4.3 剩余 |

---

## 2. 需要的样本（按优先级）

所有样本请带：命中前后 `hp`、`bqp` 入参 `(damage, crit, dt, level, isDirect)`、`caster`/`target` 名称、`ctrl_flags`、`status_snapshot`；能附 `blv_io/blu_io/bma_io` 更好。当前归档 `20261231T032021032Z_Sorcerer-70` 等不含以下场景。

### P0（闭合伤害数字）

| # | 场景 | 操作 | 期望验证 | 关闭项 |
|---|---|---|---|---|
| P0-1 | `StaticElectricity`（`DamageAmplificationBehavior`） | 给敌人挂 `StaticElectricity`，用**不同 DamageType** 的技能各打一次 | `blu`：`trunc((1+pct)*dmg)`，且 `FilterByDamageType`/`AffectedDamageType` 不匹配时原样返回；`AmplificationPercent` 实际值 | U-S3；§3.1 |
| P0-2 | `Vulnerable`（`VulnerableBehavior`） | 挂 `Vulnerable` 后命中 | `ctrl+0x68=1`、`bqp` 走 `Round(dmg*1.3d)`、状态本身无行为覆写（`blv/blu` 不改 dmg） | §3.9/§4.2 |
| P0-3 | `DamageReductionBehavior`（`MonkIronConstitution`/`LegendaryPants2`/`HunterSetRune2_RapidFireGuard`） | 单层一次；能叠到 `stacks>1` 再各一次 | 单层 `trunc((1-p)*dmg)`；多层 `1-(1-p)^stacks` | §3.2；U-S3 |
| P0-4 | `DamageDealtReductionBehavior`（`NumbingCold`/`WarriorDemoralized`） | 施法者带该状态时命中 | `blv` 侧 `trunc((1-p)*dmg)`，在目标侧 `blu` 之前 | §3.3 |
| P0-5 | `ShieldBehavior`（`ChiWardShield`/`RageShieldStatus`） | 挂盾后：a) 伤害 < 盾；b) 伤害 = 盾；c) 伤害 > 盾（归零移除）；d) 带 `AddOnReapply` 的状态重复施加 | `bma`：`min(盾,*dmg)`、`+0x78` 写回、归零 `blo`+移除、`+0x80` 不参与；护盾初值 `bcu` 的 `Round(MaxHP*bau(7,MaxHP)*hpPct + MaxMana*bau(14,MaxMana)*manaPct)`（记录 MaxHP/MaxMana/百分比与半值舍入样本） | §2.3/§3.6；U-S6、U-S7 |
| P0-6 | `AbilityTagDamageMultiplierBehavior`（`WarriorInnerFurnace`/`WarriorMoltenMight`） | 带/不带该状态各放一次对应 `AbilityTag` 技能 | `bbv` 返回 `1 + bo+0x3C*stacks*bonus`（tag 不匹配=1.0）；`bqn = blw * sum` 整段乘 | §3.4；U-S2 |
| P0-7 | `SourceCritChanceBonusBehavior`（`DeathMark`） | 施加者命中带 `DeathMark` 的目标一次；另一角色命中一次 | `bcv` 仅当 `bo+0x40` 来源==被查询 Character 时给 `BonusCritChance`；`blx` 累加值 | §3.5；U-S10 |

### P1（DOT / 控制 / 时长）

| # | 场景 | 操作 | 期望验证 | 关闭项 |
|---|---|---|---|---|
| P1-1 | `DamageOverTimeBehavior`（`Burn`/`Bleeding`/`CrowAttack`） | 挂 DOT 后记录 3 跳 `bcg`：每跳 `bqp` 入参 `(damage,crit,dt,level,isDirect)`、`bo+0x60` 累计、`+0x34` stacks、`+0x3C`、`+0x38` level、`ReapplyMode` 刷新行为 | `bcg` 完整公式、`DamageType`/`CanCrit`、DOT 走 `0xf400` 转发 | U-S4 |
| P1-2 | `Stunned`/`Immobilized`（`Stunned`/`Frozen` 等） | 施加后读 `ctrl+0x69/0x6A`、`bmj()/bmm()`、`bo+0x2C` 与 `Time.time` | `0x69/0x6A` 置位；`bkp/bkq` 截止判据；`bmj/bmm` 返回 | §4.3 |
| P1-3 | `CCDiminishBehavior`（`BossTenacity`） | 连续施加同类 CC 两次 | `DurationMultiplier`/`ResetTime` 对时长的作用 | §3.9 |
| P1-4 | `HealOverTimeBehavior`/`OnEndEffectBehavior`/`PeriodicAreaEffectBehavior` | 各自挂一次 | 非伤害/触发链路，归后续任务 | 规格 §3.9 |

---

## 3. 对拍断言（kernel 侧，样本到位后直接套）

对每个 P0 样本，按规格 §6 的纯函数实现后断言：
1. `status.blv(...) === sample.blv_out`；`status.blu(...) === sample.blu_out`；`status.bma(...) === {absorbed, dmg_out}` 且 `+0x78` 写回值与 `removed` 集合一致。
2. `bqp` 总伤害逐操作数：`dmg = blv(dmg,dt)` → `(0x68 ? trunc(Round(dmg*1.3)) : dmg)` → `blu(dmg,dt)` → `bqt` → `max(1)` → `bma`。
3. `children.bqn`：`blw * sum` 与样本 `blw_io.product` × 和一致；`bqg` 的 `blx` 与 `blx_io.sum` 一致（f32）。
4. 浮点落点：`blv/blu` 每行为返回 long（逐行为截断），不是整链最后截断一次；`bcu` 是 `Round`（银行家）后截断。

---

## 4. 关闭映射

| 样本/字段 | 关闭 |
|---|---|
| `status_snapshot` + `ctrl_flags` | U-S2（`bo+0x3C` 实测）、U-S3（SO 数值）、U-S1（`0x6C..0x6E` 消费观察） |
| P0-1…P0-4 + `blv_io/blu_io` | `DamageAmplification`/`DamageReduction`/`DamageDealtReduction` 逐操作数 |
| P0-5 + `bma_io` | `ShieldBehavior` 与 `bma` 逐操作数；U-S6/U-S7 |
| P0-6 + `blw_io` | `AbilityTagDamageMultiplier`、`bqn` 乘区 |
| P0-7 + `blx_io` | `SourceCritChanceBonus`；U-S10 |
| P1-1 + `bcg` 反汇编 | U-S4 |
| 反汇编 `blf/blb/blc`/`blq` | U-S5、U-S8、U-S9 |

> 交付方式：样本归档按现有 `readout` 约定落盘并在 `docs/recon/` 更新覆盖表；Probe 新字段在 `DeskrawlProbe` 侧实现（本仓不改 Probe/Reverse 代码）。
