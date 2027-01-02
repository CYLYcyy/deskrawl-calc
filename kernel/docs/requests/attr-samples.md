# 样本/数据请求：属性账本（U-030 / G-03 / G-15 / U-035）

> 对应规格：`docs/specs/attribute-ledger.md`（A-01…A-11）。本文件只列「内核无法从现有 18 件生成物 + 反汇编闭合」的外部证据；拿到任一项即可把对应条目从【未】升级为【实】。归档字段口径以 `C:\Code\DeskrawlProbe\docs\SCHEMA.md` 为准。

## P0（最高优先：直接卡住 bqa / wl 的逐操作数对拍）

### P0-1 `boy` / `bow` 返回值钩子（Player、Enemy、Character）

- 位置：虚槽 `+0x1e8`（`boy`）与 `+0x1d8`（`bow`）的**入口/出口**；或在 `Player.fzq@0x55f8d0`、`Character.bow@0x6a0660`、`Enemy.boy@0x7f5f10` 的 ret 点打点。
- 每次调用记录：`kind`（boy/bow）、`this` 身份（职业/敌人模板名/EncounterType/等级）、`stat`、返回值（double）、调用栈顶层两帧（用于分辨递归 `bow(0/1/2)` 与 `bow(42/44/57/59)`）。
- 目的：确认 §3.1/§3.5 的 switch 分支、递归调用顺序、f32 位置；核对 `Player.bow` 特殊路径（`pwv/pww`）是否出现。
- 期望覆盖：4 职业各 1 人；Enemy：Normal/Elite/Boss 各 1 只、等级 1/30/50/70；每个样本 `stat ∈ {0,1,2,3,4,5,6,7,8,9,10,11,12,13,22,42,44,49,57,59,60,64,66}`。

### P0-2 Player 账本快照（`pvh…pvy` 等八字典 + 六列表）

- 位置：`Player +0x208…+0x290` 的 8 个 `Dictionary<StatType, ObscuredDouble>`，解码后 dump 全部键值；`pwt@0x330`、`pxi@0x388`、`pxj@0x390`、`pxs@0x3d8`、`pxp@0x3c0`、`pxq@0x3c8` 逐条 dump（元组各字段）。
- 时机：每次 `gbi/gbh/gbj/gcj/gbp` 之后（或每 1s 轮询）+ 关键战斗事件前后（施加/移除状态、装备/符文/天赋变化、获得/移除仆从）。
- 目的：闭合 A-04 的列表内容与 A-07 的 `_class → 字典` 映射；给出 `pvi/pvm/pvw` 是「小数比例」还是「百分点」（验证 §3.5 的 `factor=1+…` 口径）。

### P0-3 Enemy 成长/难度输入快照（A-01 / A-08）

- 位置：`Enemy.boy@0x7f5f10` 读取的对象：`cfg`（`[[global]+0xb8][0]`）与 `cfg2=cfg[+0x20]` 的浮点字段 `+0xd4/+0xdc/+0xe4`（HP）与 `+0xd8/+0xe0/+0xe8`（Damage）、`+0xac`/`+0xb0`（Elite 倍率）；`Enemy +0x1cc EncounterType`；`Enemy +0x20` 等级；`fk.dlf()`（`0x81a460`）、`fk.dld()`（`0x81a280`）返回值；`MapData` 的 `+0x20/+0x84/+0x8c/+0x94` 与 `MapData.cos` 结果；`global+0x70` 状态的 `+0x60` 与 `[[+0x58]+0x58]`。
- 目的：确认每个倍率的语义与数值，让 `Enemy.boy(3/7)` 可算；确认 `EncounterType==Elite` 的乘入次序（与 `Character.boy` 基础值、`cji`、`dlf` 的先后）。
- 另请：`Enemy.boy` 单次调用日志（输入 stat、中间 `b`、乘数序列、输出）。

### P0-4 关键 StatModifier / 效果类字段语义（A-07）

- SO 侧：`EquipmentEffect_StatModifier`/`StatConversion` 等类的字段与 `ModifierType` 取值；`TalentEffect_ActiveSlaveBonus`；`LifeSkillEffect_StatModifier`；`RuneSet` 累计规则。
- 归档侧：一次「装备前→装备后→移除后」的 `pvh/pvi/pvl/pvm/pvv/pvw/pvx/pvy` 差异（哪条效果落入哪个字典、Flat/Percent 的数值格式）。

## P1（闭合 §3.7 与未决写入者）

### P1-1 `gah/gaf/fzt/fzu` 的输入与输出

- 在 `Player.gah@0x561dd0`、`gaf@0x561b70`、`fzt@0x5602f0`、`fzu@0x560aa0` 入口/出口记录：`stat`、`b`（fzt/fzu 第二参）、对应列表快照、返回的 double；`StatusEffectController.bmz/bmw/blr` 的入参与返回。
- 目的：逐一核对 `pwt/pxi/pxj/pxs/pxp/pxq` 的条目字段顺序与累加语义、`ggl` 条件判定；闭合 A-04。

### P1-2 `pvx` 写入者与 `pwv/pww` 特殊路径（A-02/A-04）

- 在 `Player.bow` 特殊路径入口（`pwv>0 && pww==0`）加一次性记录（带调用栈）；同时记录 `pwv`（`+0x33c`）与 `pww`（`+0x340`）的变更点。
- 在写 `Player +0x288`（`pvx`）的位置（若有）记录调用栈与写入 `(stat, value)`。
- 目的：找到触发条件与语义；未触发前该路径可按默认（`pwv=0`）处理。

### P1-3 状态/重建时序

- 记录 `gbi/gbh/gbj/gc j/gbp` 的调用时刻与参数（`gbi` 结束后的字典快照）；记录一次状态施加/到期/层数变化序列。
- 目的：闭合 A-04/A-11（是否会出现「读到半重建字典」的窗口）。

## P2（数据补齐，data-scout 侧）

- `GameConfig`/`HeroData` 的成长系数（`d4/dc/e4` 与 `d8/e0/e8`、`ac/b0`）；难度配置（`fk.dld`、`fk.dlf` 的源表）；`MapData` 系数；`global+0x70` 波次状态类字段。
- `LifeSkill*` 静态表（`LifeSkillNodeData`/`LifeSkillEffect`，`gbm` 来源）。
- Mastery：`SkillMasteryConfig`/`elz`/`elk` 表、`exclude_from_mastery` 的规则表；四个仆从/四项属性快照。
- `ModifierType`/`PlayerCondition`/`TargetStateCondition` 枚举全量与语义（`docs/02` 可补）。

## 验收用法

- 每项样本注明：`build`（DLL SHA）、职业/敌人模板、等级、EncounterType（若 Enemy）、触发的装备/天赋/状态集合、时点标签（事件前/后）。
- 优先提供**差值对**（同一角色仅改变一个变量），比大而全的快照更容易把系数/字典落点定位到单一效果。
- 收到 P0-1/P0-2/P0-3 任一即可先把 `attribute-ledger.md` 的 A-01/A-04 部分升级；其余按优先级滚动。
