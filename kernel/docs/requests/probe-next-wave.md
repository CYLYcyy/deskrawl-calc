# 下一波探针/归档请求（C1 合并版）

> 状态：2026-12-31 提出，供 Probe 侧与采集执行者使用。
> 范围：只列**仍缺的字段/钩子、样本与验收口径**；已由现有归档或既有请求覆盖的内容不重复。
> 基线：新构建 `AC597E35…` / Probe HEAD `d072bff`（`deskrawl-probe/0.3`、`deskrawl-observation/1.0`）。
> 本请求面向新构建与当前 Schema；旧构建归档 `20261231T032021032Z_Sorcerer-70` 只作历史基线，不用于新探针验收。

## 0. 写本文时的新归档事实（重要）

截至 2026-12-31 15:06（+08:00），readout 根下已有三份归档：

| 归档 | 构建/探针 | 内容摘要 |
|---|---|---|
| `20261231T032021032Z_Sorcerer-70` | 旧构建，旧探针 | 41 damage/31 wl；旧基线（`readout-coverage.md`、`replay-bqa.md` 的对象） |
| `20261231T065054169Z_Sorcerer-70` | 新构建，Probe `d072bff` | 197 damage/197 observations/394 snapshots/2138 native；183 个 wl 组（141 lightning、42 fire 直击）+ 14 条 Burn DOT；112 crit true/85 false；84 direct_effect、99 non_direct_effect、14 unknown（DOT）；目标 TrainingDummy，单目标；HP 1e17，目标 `health.max=null`、`attributes={}`；事件 `parent_call_id` 全 null；`returned=true` 全量；`overkill/dodged/blocked=null`；`hp_delta==amount` 197/197 |
| `20261231T070452310Z_Sorcerer-70` | 新构建，Probe `d072bff` | 11 damage/11 observations/22 snapshots；8 个 wl 组、11 轮命中（多目标：9 个 `Enemy/SnowHillRockElemental`，actor-4/8 各两次）；9 致死、2 非致死；9 crit true/2 false；全 lightning；observations 中 **3/11 缺目标 actor**（hit-2/actor-3、hit-6/actor-6、hit-10/actor-10），且 `completeness.missing` 未报告该缺失；目标 `health.max=null`、`attributes={}`（8/8 在场目标） |

因此，旧 `readout-coverage.md` 的以下样本缺口已被新归档部分关闭：**非致死、致死、暴击/非暴击、DOT（Burn）、火/雷、多目标、真实敌人目标、训练假人目标、真实敌人致死目标**。本请求的 P0/P1 重点随之下移到：**目标属性/上限/身份缺失、命中结果与闪避掷骰、状态行为有效值、DOT 来源绑定、owner/有效等级、int64 精确编码、观察绑定完整性**。

## 1. 请求总表

| 优先级 | 数 | 主题 |
|---|---:|---|
| P0 | 8 | 阻断受击数值/结果对拍 |
| P1 | 7 | 扩展目标/机制/采样边界 |
| P2 | 3 | 非阻断诊断与元数据 |
| **合计** | **18** | |

**最重要 5 项（按阻断程度）**：P0-1（目标运行时属性/上限/身份）、P0-2（受击结果与 early-exit 原因）、P0-3（闪避判定值与 `Random.value` 抽样）、P0-6（owner/override 与有效等级台账）、P0-7（int64 精确编码与安全 HP）。紧随其后是 P0-4（状态行为有效贡献）与 P0-5（DOT 来源绑定）。

---

## 2. P0：阻断受击数值/结果对拍

### P0-1 目标/施法者运行时属性、资源上限与目标身份（含 DOT/非直接命中）

- **现状**：`065054` 的 197 条 observations 全为 `attributes={}`、目标 `resources.health.max=null`；`070452` 的 8 个在场目标同样为空，且 3/11 条目标 actor 完全缺失。`Character.bqs@0x6a2be0`、`Character.bqt@0x6a2c60`、`Character.bqk@0x6a1e00`（旧 `Character.bpv`）依赖目标 `bow(stat)` 的 8/9 及 0x33/0x34/0x35/0x36/0x31/0x37 等抗性/减伤属性；当前 `replay-bqa` 只能使用中性属性假设。
- **钩子/落点**：`Character.bqp@0x6a24e0`（基类新址 U-043，以 Probe 实际钩子为准）入口、`Enemy.bqp@0x7f62d0`、`Player.bqp@0x577970`；属性读取经 `Character.bow@0x6a0660`、`Character.boy@0x6a0790`、`Enemy.boy@0x7de510`、`Player.boy@0x554910`。记录**本次 bqa 实际会读到的值**（而非事后重算值）。
- **字段/记录**：
  - `observations[].state.actors[]`：对 target、attacker、caster（以及独立的 attacker 条目）记录 `attributes`（至少 0,2,3,4,5,7,8,9,14,20,22,23,28,29,30,31,33,34,35,36,37,39,40,41,42,43,45,46,48,49,51,52,53,54,55,58,60,61,63,64,65；若一次全量读取更简单则直接全表）；`resources.health.max`、`health.current`、`mana.max/current`；`flags.is_elite`、`flags.encounter_type_raw`、`flags.is_encounter_boss`、`runtime_type`、`runtime_name`。
  - 目标 actor 身份即使取不到名称，也必须保留 `state.actors` 条目（`runtime_type`/`runtime_name` 可为 null）；`completeness.missing` 必须显式包含缺失的 `state.actors[actor-X]` 整条，而不是静默省略。
  - 对 DOT：`before_call` 也要填目标 actor 的 `runtime_type`、`flags`、`max/current`；`065054` 的 14 条 Burn observation 目前 `runtime_type=null`、flags 全 null。
- **闭合**：`replay-bqa` 缺口 1/6；G1/G9/G14；`bqs/bqt/bqk` 的数值输入；`070452` 3/11 目标缺失；DOT 目标身份。
- **时机/格式**：每次 `bqp` 入口一次（或 `before_call` 捕获一次）；attributes 用 `{ "statId": number }`，statId 用十进制字符串；未读到写 `null`，不要用 0 冒充。
- **现有字段/增量**：字段名已存在（`state.actors[].attributes`、`resources.health.max`、`flags`）；本项是**填值 + 补齐缺失 actor + DOT 目标**，不是新增 Schema。`manifest.build.bases/pools` 只能作交叉核对，不能替代命中的运行时值。

### P0-2 受击结果、early-exit 原因与首发/第二发/荆棘分支

- **现状**：`events` 已有 `returned`、`can_dodge`、`flag_h`，但 `overkill/dodged/blocked` 恒为 `null`，`dodged/blocked` 无法区分；`065054` 197 条与 `070452` 11 条全部 `returned=true`，没有失败样本。旧档 8 条 `returned=false` 无原因，只知 `can_dodge=true`。`returned=false` 可能来自 `Dead`、`bqb` 免伤/Immune、闪避、全吸收、`bqq` 免死、`bqt` 后伤害≤0 等，单靠 `returned` 不可分辨。
- **钩子/落点**：`Character.bqp@0x6a24e0`、`Enemy.bqp@0x7f62d0`、`Player.bqp@0x577970` 的入口/各 early return；`Character.bqb@0x6a15d0`（免伤门）、`Character.bpi@0x6a0aa0`（闪避）、`Character.bqq@0x42e020`/`Player.bqq@0x561430`/`Enemy.bqq@0x7f6410`（免死）、`Character.bqt@0x6a2c60`（四项减伤后≤0）、`StatusEffectController.bma@0x4eb0c0`（护盾吸收）；`DamageEffect.xa@0x4a6c90` 的首发→第二发路径及 `Player.gbd@0x5629c0`（旧 `fxd` 荆棘）。
- **字段/记录**（建议新增 `hit_outcome` 对象，或平铺进 `events` + `observations.result`）：
  - `returned`（已有）；`outcome`: `hit | dodged | immune | dead_before | fully_absorbed | death_saved | lethal | nonlethal | skipped` 中按分支选定；若担心枚举争议，至少给 `early_exit` + `reason_code`（如 `dead_precheck`、`bqb_immune`、`dodge`、`bma_full_absorb`、`bqt_zero`、`bqq_death_save`）。
  - `dodged`（bool）、`blocked`（bool）、`overkill`（整数，`max(0, damage - hp_before)`，在致死时非 null）、`lethal`（bool）、`hp_before`/`hp_after`（精确整数，见 P0-7）。
  - 首发/第二发/荆棘：`hit_phase`: `first | second | thorns | shf | dot | trigger`；第二发/荆棘/触发必须另有一条 `damage` 事件并带 `parent_call_id`。
  - `observations.result` 同步 `returned`、`outcome/reason`、`dodged/lethal`；当前 observations.result 只有 `amount/critical/is_dot/raw_damage_type/damage_type/returned`。
- **闭合**：`replay-bqa` 缺口 2/7；G2/G5/G11；`returned=false` 与 `returned=true` 的 dead/absorb/overkill 语义。
- **时机/格式**：每个 `bqp` 调用（含嵌套/第二发/荆棘）退出时写；`returned=true` 的致死/非致死样本也要填 `lethal/overkill`。
- **现有字段/增量**：`events.returned/can_dodge/flag_h`、`overkill/dodged/blocked`（占位恒 null）、`parent_call_id/root_call_id/nested_*`（已有）；本项是**填结果语义**，并新增 `outcome/early_exit/lethal/hit_phase`。不重复请求已有的 `returned` 原值。

### P0-3 闪避判定输入与 `Random.value` 抽样

- **现状**：`Character.bpi@0x6a0aa0`（旧 `bos`）计算 `max(0f,(float)bau(0x16,bow(0x16)))`；`Character.bqp` 仅在 `isDirect && bpi>0` 时抽 `Random.value@0x2a3cc90`，严格 `bpi > r` 才闪避。事件里的 `can_dodge` 只是入口形参资格（`065054` 84 true/113 false；`070452` 全 true），`flag_h` 也无法替代实际掷骰。当前归档没有任何 `bpi` 值或 `Random.value` 抽样；没有 `dodged` 真样本。
- **钩子/落点**：`Character.bpi@0x6a0aa0` 返回处（或 `Character.bqp` 的 `bpi>0` 分叉前）记录 `bpi`；`Random.value@0x2a3cc90` 的 bqa 调用点记录原始 f32 位/数值；与 `events.call_id`/`observations.hit_id` 关联。
- **字段/记录**：`bqa_roll`: `{did_roll: bool, is_direct: bool, dodge_chance: <bpi f32>, stat22: <原值>, random_value: <f32>, comparison: "bpi > random", result: "dodged|not_dodged", sample_time/qpc}`；若同一调用还抽了暴击 RNG，另记 `crit_roll`（不改变 vn 已有结果，但便于核对 RNG 序列）。
- **闭合**：`replay-bqa` 缺口 2（闪避部分）；G2/G11；`bpi` 公式与 `Random.value` 的实机验证。
- **时机/格式**：只在 `isDirect` 且 `bpi>0`（实际会抽）时写；即使 `returned=true` 也记录；`random_value` 以 f32 原始字节（hex）或精确数值给出，避免十进制舍入。
- **现有字段/增量**：v2 已请求 `Random.value`/`Random.Range` 的原始写入钩子与 bqa 双发；本项**不重复**原始 RNG 钩子，增量是：`bpi`、`stat22`、`did_roll`、比较结果与命中/调用关联。
- **样本**：见 S4。

### P0-4 状态行为对本次受击的有效数值贡献

- **现状**：`snapshots`/`observations` 只有状态列表与静态行为信息（如 `DamageOverTimeBehavior` 的 `damage_per_tick`/`damage_type`/`can_crit`，`StatModifierBehavior` 只有 runtime_type），没有 `blv/blu/bma/bla/blb/blc` 实际算出的有效贡献或分支结果。`065054` 目标有 `BossTenacity`、`Burn`，玩家有多种状态（`SorcererTalent40`、`MageFlameAura` 等），但它们的数值贡献不可见；`070452` 玩家有 `SlaveAirWarlordBuff` 等。replay-bqa 因而只能以中性属性/无状态假设跑。
- **钩子/落点**：`StatusEffectController.blv@0x4ea3a0`（攻方改输出）、`StatusEffectController.blu@0x4ea060`（守方基础减伤前改伤）、`StatusEffectController.bma@0x4eb0c0`（护盾/吸收）、`StatusEffectController.bla@0x4e7da0`/`blb@0x4e8730`/`blc@0x4e89d0`（属性/标志缓存与账本）；`StatusEffectController.blw@0x4ea690`（攻方标签乘区）。可按“状态实例 × 行为”记录实际执行结果，而不必对每个 Behavior 类都加独立钩子。
- **字段/记录**：每次 `bqp`（以及状态施加/移除/叠层/到期）写 `status_effects` 数组；每项：
  - `instance_id`、`definition`（runtime_type/runtime_name/archive_ref）、`owner_actor_id`、`applied_by_actor_id`、`stacks`、`remaining_seconds`；
  - `phase`: `blv | blu | bma | bla | blb | blc | other`；`behavior_runtime_type`；`source_status_ref`；`applied: bool`；`skipped_reason`（零层/筛选类型不符/条件不满足/非目标等）；
  - `input_damage`、`output_damage/contribution`（若该行为改伤或吸收）；`absorbed`（Shield `bma` 的实际吸收量、剩余护盾）；`flag`（Vulnerable/Immune/Stunned/Slowed/Immobilized 等缓存字节）；
  - `VulnerableBehavior` 的 ×1.3 是否生效；`DamageAmplificationBehavior`/`DamageReductionBehavior` 的 type 过滤与数值；`StatModifierBehavior` 的 stat/type/value 与最终是否影响本次读数。
  - DOT 行为：`damage_per_tick`、`tick_base`、`tick_scale`、`tick_rate`、`tick_timer_seconds`、当前 stacks、是否暴击、本次 tick 的 `tick_index` 与时间（`065054` 的 Burn 已带部分字段，保留）。
- **闭合**：`replay-bqa` 缺口 3；G14；G9 的属性/状态缺口；U-012/U-021；DOT 数值（与 P0-5 配套）。
- **时机/格式**：至少所有 `bqp` 入口/出口与状态变化时刻；作为 observations 顶层新字段或独立 `status-effects.jsonl` 均可，但须带 `call_id`/`hit_id` 与 `instance_id` 可回连。
- **现有字段/增量**：`snapshots/observations.statuses` 的静态字段已存在（不重复请求）；本项是**执行结果与有效数值**，属于新增记录。
- **样本**：见 S5。

### P0-5 DOT/周期伤害的来源绑定

- **现状**：`065054` 有 14 条 Burn tick（`is_dot=true`、`damage_type=fire`、event source-6 `Burn`），但 observations 全部 `binding.kind=unknown`、`effect_instance_id=null`、`source_status_instance_id=null`、`parent_hit_id=null`；`before_call` 的目标 actor `runtime_type=null`、flags 全 null。`before` snapshot 中能读到 `Burn` 状态实例（`status-000005`，`DamageOverTimeBehavior{damage_per_tick:0.3,damage_type:fire,can_crit:false,reapply_mode:0}`，`raw_fields.tick_base=19823.5099214003`、`tick_scale=3.4295454770326614`、`nhx=22`），但 event/observation 未把 tick 绑回该实例。
- **钩子/落点**：DOT tick 路径（`DamageOverTimeBehavior.bcg` 旧名；新名以 Probe 映射为准）或共享伤害转发器 `0xeb50`；在 tick 进入 `bqp` 时携带源状态实例/所有者/来源技能。
- **字段/记录**：
  - `observations.binding.kind`: DOT 用 `"dot"`（或 `"status_effect"`），不要再用 `unknown`；
  - `binding.source_status_instance_id` = tick 对应的状态实例 ID；`source_status` 引用（可解析到 `manifest.dictionaries.sources`）；
  - `binding.effect_instance_id`（若该 tick 仍由某 `DamageEffect` 实例发起）；`binding.parent_hit_id`（若能追溯到施加/触发命中的 hit_id，否则显式 null + `parent_evidence=null` 或 `"not_available_for_dot"`）；
  - `source`：保留 `Burn`/`StatusEffectData`，并记录 `owner_actor_id`、`applied_by_actor_id`；
  - `observations.state.actors` 目标 actor 的 `runtime_type`、`flags`、`max/current`；`tick_index`/`tick_time`/`tick_seconds_since_apply`；`is_dot=true` 与 `damage_type` 已在 event/obs 中。
- **闭合**：G3/G12；`binding.unknown` 14/14；`replay-bqa` 目前只覆盖非 DOT（DOT 需要独立链）；U-022；Hydra Venom 等后续 DOT 样本（U-037）。
- **时机/格式**：每次 DOT/引爆 tick 各写一条 damage event，同时写 `binding`；若一次 DoT tick 被 `bqt` 后≤0 或目标已死，仍需保留来源绑定与 `returned/outcome`。
- **现有字段/增量**：`is_dot`、`source`、`binding.*` 字段名已存在；本项是**填来源状态实例 + DOT kind + 目标身份**。Burn 的 `DamageOverTimeBehavior` 参数已在状态中出现，保留即可。
- **样本**：见 S5。

### P0-6 owner/override 与有效等级台账（数据 §11 缺口）

- **现状**：`docs/data/README.md §11`：无 active owner 字面记录（31/31 仅推导，0 直接读点）；候选 137、eligible 110、非 eligible 27（装备 13/天赋 7/符文 6/状态 1）、verified 3、unverified 134；有效等级基准未定（旧归档 31/31 的 wl 等级 22 vs save 等级 10，差 12 无法闭环）。`065054` 的 `manifest.build.live.abilities` 只有技能名数组（14 项），`equipment`/`talents`/`runes` 有基础对象，但无 active owner/override/effective level 字面记录；`wl_enter` 有 `ability_ptr`/`caster_ptr`，无 `level`；`bqa` 有 `level` 入参但 events 没有该字段。
- **钩子/落点**：`DamageEffect.xa@0x4a6c90` / `wl_enter` 入口；`c.vw@0x4a0d30`（旧 `c.vh`，施法等级）与 `Player.gfk@0x56e340`（旧 `gbh`，等级来源）；`Player.bpl@0x5778a0` 的 scaling 输入；`AbilityData`/override 链的对象身份可在钩子入口读指针+运行时类型。
- **字段/记录**（建议 `manifest` 的 `owners`/`effective_levels` 级 + 每 `wl_enter`/cast 记录）：
  - `ability_identity`: `{runtime_type, runtime_name, asset/path_id}`（例如 `AbilityData` / `SorcererStrongAttack3`）；
  - `owner`: `{kind: "ability|equipment|talent|rune|rune_set|status|summon|other", runtime_type, runtime_name, archive_ref?, asset/path_id?}`；非 `AbilityData` 来源必须给出；`container_path`（如 `live.runes[].effects[]`、`live.equipment[].generated.modifiers[]`、`manifest.live` 对应数组索引）；
  - `override_chain`: 从基 Ability 到本次实际 `DamageEffect` 的逐层对象/资产名与 hash（至少列出覆盖者；无覆盖则空数组）；
  - `effective_level`（本次 `c.vw()` 的整数结果）、`level_basis`: `{base, skill_level, rune_level_sum, equipment_bonus, talent_bonus, status_bonus, other, formula_version}`；必须能解释 22 与 10 的差 12（若来自符文等级/装备/天赋/状态，逐项）
  - `attack_scaling_input`（`Player.bpl` 收到的值）、`bqa_level`（传给 `Character.bqp` 的 level 形参），以便区分“技能等级”和“bqa 命中等级”；
  - 对每个 active 来源至少一次 `owner_verified: "literal|derived"` 标记，禁止把推导值当字面记录。
- **闭合**：`docs/data/README.md §11.3/§11.4/§11.7`；U-035/U-036/U-037/U-040/U-041/U-042；G10/G13；有效等级与 owner 归属。
- **时机/格式**：每次 `wl_enter`/cast 写一条；或构建设置完成时写 `manifest.build.effective` 并在每次施法引用 id。建议新字段放 `events` 的 `wl_enter` 邻接对象或 `manifest.build`；不要破坏现有字段语义，必要时提升 schema 版本。
- **现有字段/增量**：`manifest.build.live.{abilities,equipment,talents,runes,paragon}`、`dictionaries.sources`、`wl_enter.ability_ptr/caster_ptr` 是原始载荷；本项是**字面 owner/覆盖链/等级分解**。§11.5 的 stat7 raw HP、§11.6 的 StatType 文档/RuneData.Effects 等属 Reverse/data 侧，不在本 Probe 请求内。
- **样本**：需要至少两个有效等级/构筑不同的档（S2/S11）。

### P0-7 int64 精确编码与安全 HP 样本

- **现状**：`065054` 目标 HP 1e17（TrainingDummy），snapshot `readings[].health`、observations `resources.health.current` 以 JSON number 输出；超过 2^53 后不可精确表示。结果：`replay-bqa` 对 183 轮出现 49 个 `fail:mismatch`（仅 ±10–30 的 HP 差），`hp_delta 一致` 仅 11/183；而 `events.hp_delta == amount` 197/197。`070452` 的 ~3.95M HP 目标上 `replay-bqa` 11/11 通过，说明这是编码/样本精度问题而非 bqa 分支问题。目标 `health.max` 也仍为 null。
- **钩子/落点**：snapshot 资源读取（`snapshots.jsonl` `readings[].health`/`mana`）、event `hp_delta/own_hp_delta/nested_hp_delta`、observations `resources.health.current/max`。资源值在游戏内为整数（long），序列化时不要先转 f64/JS number。
- **字段/记录**：在保留现有数字字段的前提下，新增精确字符串字段（或改为字符串并提升 schema）：`health.current_exact`、`health.max_exact`、`mana.current_exact`、`mana.max_exact`（十进制字符串），以及 `amount_exact`/`hp_delta_exact`（可选）；或至少明确记录 `safe_integer: bool`，超过 2^53 时置 false 并给字符串版本。
- **闭合**：`replay-bqa` 49 个 HP 精度 mismatch；G1/G6；`health.max=null` 的上限缺口（与 P0-1 配合）。
- **时机/格式**：before/after snapshot 与事件写盘时；样本层面另要求：非致死/边界对拍使用 `HP < 2^53` 的目标（例如真实敌人 3.95M 或训练假人调到 1e8–1e9），或在精确字符串字段到位后使用大 HP 靶。
- **现有字段/增量**：字段名已有但类型为 JSON number；本项是**编码类型/精确性修复 + 采样约束**。属于新发现，不在 v2 原请求中。

### P0-8 观察/事件绑定完整性、目标 actor 与谱系

- **现状**：`070452` 11 条 observations 中 3 条缺目标 actor（actor-3/6/10），且 `completeness.missing` 只列了 `actor-2` 的 attributes/flags，没有报告目标 actor 缺失；`065054` 14 条 Burn observation 的 `binding.kind=unknown`、`source_status_instance_id=null`、`parent_hit_id=null`、目标 runtime 为 null；两档 `events.parent_call_id` 全 null；`070452` 多目标 11 命中/8 wl 都是平铺事件，没有显式 `cast_id`/`target_index`/`hit_index`；observations 的 `actors.target_ids` 与 event 的 target 可对应，但缺少 cast 内序号与第一/第二发/荆棘阶段。
- **钩子/落点**：`ObservationRecorder` 的 actor 汇编路径 + `Character.bqp` 入口/出口；`events` 的嵌套调用栈已提供 `call_id/parent_call_id/root_call_id`（见当前 `SCHEMA.md`），但需在每条实际嵌套/第二发/荆棘/DOT 路径填充；`wl_enter` 的 `wl_seq` 与 `targets_ptr`/`primary_target_ptr` 可在 `DamageEffect.xa` 内记录目标标识。
- **字段/记录**：
  - `observations.state.actors` 必须包含 target/attacker/caster（以及独立 attacker）全部角色；取不到 runtime 名称时仍保留条目（null 名称），并在 `completeness.missing` 逐条列路径+原因；
  - `binding.kind` 对 direct/non-direct/DOT 分别为 `direct_effect`/`non_direct_effect`/`dot`（或至少不再 `unknown`）；`binding.effect_instance_id`、`source_status_instance_id`、`parent_hit_id` 实际填充；
  - 事件与观察共享/可映射的 `hit_id`（obs）↔`call_id`/`seq`（events）；增加 `cast_id`（同一 `wl`/`xa` 调用组）、`wl_seq`（可关联 native）、`hit_phase`（P0-2）、`target_index`/`hit_index`（多目标/多段时）；
  - `parent_call_id`/`root_call_id` 在同一次调用内嵌套的第二发、荆棘、触发、DOT 链接中非空；纯顶层 hit 仍为 null；
  - `events` 的 `warnings`/`completeness` 报告未绑定的原因（如 `no_bound_wl_effect_for_this_hit` 目前仅在 obs missing 里出现）。
- **闭合**：G9/G12；`070452` 3/11 目标缺失；`065054` 14 个 unknown；`replay-bqa` 缺口 7；`05` 的锚点/重复导致的错配。
- **时机/格式**：每个 `bqp` 调用；多目标按 `xa` 内的目标循环顺序写入 `hit_index`/`target_index`。不要把“无 runtime 名称”当成“无 actor”。
- **现有字段/增量**：`parent_call_id/root_call_id/nested_*`、`binding.*`、`completeness.missing`、`wl_seq` 已存在；本项是**补齐缺失、修正完整性报告、增加 cast/phase/index**。与 P0-2 的 `hit_phase` 共用字段，不重复请求。

---

## 3. P1：扩展目标、机制与样本边界

### P1-1 Player 目标、Enemy 施法者、荆棘/反射与 SHF

- **现状**：`065054` 为 TrainingDummy 目标、`070452` 为 Enemy 目标，均只有玩家 `actor-2` 施法；没有 Player 目标、Enemy caster、荆棘第二发或 `source_hit_fraction>0` 的样本。两档 `wl_enter.source_hit_fraction=0`、`msz=0`、`mta=1`、`msp=0`。`G4/G5/G6` 的覆盖仍缺。
- **钩子/字段**：`Player.bqp@0x577970` 的 `oldHP`/HP 变化回调、`ep.ocm` 触发；`Enemy.bqp@0x7f62d0`；荆棘第二发（`Player.gbd@0x5629c0` 旧 `fxd` 与 `xa` 内第二 `bqp`）；SHF 路径按 `source_hit_fraction>0`。
  - 事件：第二发/荆棘/反射均为独立 `damage` 事件，带 `hit_phase`、`parent_call_id`、`source_hit_fraction`、`caster_id`/`attacker_id`；`thorns_amount`（若可读）。
  - 对 Player 目标：`target` actor 带 `runtime_type=Player`、`health.max/current`、`attributes`、flags、statuses；对 Enemy caster：`attacker`/`caster` actor 带 enemy identity/level/attributes，并在 `snapshots.readings` 有 `role="attacker"`（`065054` 的 snapshots 已有 `actor-2` active_player，但非 active 的 attacker 是否独立入列需覆盖）。
  - `source_hit_fraction` 与 `mst/msz/msv/msw/mta` 原始值已在 `wl_enter`；要求样本覆盖，不在 events 重复。
- **闭合**：G4/G5/G6；W8/W9/W12/W13；`replay-bqa` 的 Player/Enemy 分支。
- **时机/格式**：样本层面必须各至少 1 个成功命中；字段随事件/快照。
- **现有字段/增量**：`events.attacker_id/target_id/source_id`、`snapshots.readings[].role`（`target|active_player|attacker`）已存在；新增的是**非 active attacker 的完整资源/状态、第二发/荆棘事件与 `hit_phase`**。

### P1-2 多目标/多段/非默认上下文与父调用样本

- **现状**：`070452` 已提供多目标（8 wl/11 hits/9 个 Enemy，actor-4/8 各两次），但无 `cast_id`/`target_index`，observations 3 条目标缺失；`065054`/`070452` 的 `wl_enter` 全为 `mst=0, msz=0, msv=1, msw=1, mta=1, msp=0, base_damage=0, source_hit_fraction=0, suppress_vfx=0, move_stutter=0`，且 `events.parent_call_id` 全 null，无父调用/第二轮/触发链样本。
- **请求**：P0-8 的 `cast_id/wl_seq/hit_phase/parent_call_id` 之外，样本补：
  - 一个 `wl` 内 ≥2 个目标的完整 observation（每目标 actor + `hit_index/target_index`）；
  - 至少 3 个非默认 `wl` 上下文：`mst≠0`、`msz≠0`（强制暴击）、`msv≠1`（随机乘区非 1）、`msw≠1`、`mta≠1`（`vf` 非 1）、`base_damage≠0`、`suppress_vfx`/`move_stutter` 为真至少各 1；若能构造，至少 1 条 `parent_call_id` 非空（DoT 施加/触发/爆炸/链式/第二段）；
  - 对 `msz`（暴击强制）与 `mta`（`vu` 乘区）在事件/观察中保留原始 `wl_enter` 值或 `context` 快照（目前只在 native-operands，事件侧无法直接看到上下文；可加 `wl_context` 到 event 或 observation）。
- **闭合**：G7/G8/G12；`replay-wl` 非默认上下文路径；`replay-bqa` nested/多发。
- **现有字段/增量**：`wl_enter` 已含全部原始字段；events 已有 parent/root/nested；增量是**样本覆盖 + cast/phase/index/context 映射**，不重复请求原始 wl 字段。

### P1-3 伤害类型与技能类别覆盖

- **现状**：`065054` 为 lightning 141 + fire 56（其中 14 Burn DOT），`070452` 全 lightning；无 Cold/Poison/Arcane/Physical，无按 damage_type 的完整 6 类。仅有 `SorcererStrongAttack3` 一个技能来源（两档同）；无 Basic/Strong/Special/塔/召唤/其他英雄技能。`G7/G10` 的“多类型/多技能”样本仍为空。
- **请求**：
  - 每档至少包含 6 个 `raw_damage_type` 0..5（Physical/Fire/Cold/Lightning/Poison/Arcane）各 ≥1 次命中；优先在同一次战斗或相邻归档中覆盖；每类至少含一次暴击与一次非暴击更好。
  - 至少包含 Basic、Strong、Special 各 1 个不同技能源（`source.runtime_name` 不只 `SorcererStrongAttack3`）；若某类技能不可用，在归档说明中列出。
  - 字段：`source` 可增加 `ability_category`/`ability_tags`（若可从 AbilityData 读取）或至少在 manifest 记录；`raw_damage_type`/`damage_type` 已有，不重复。`ability_runtime_name` 已有。
- **闭合**：G7/G10；伤害类型分支 `bqt`/`bqs`/`bqj`；AbilityData 覆盖。
- **现有字段/增量**：`damage_type`、`raw_damage_type`、`source.runtime_name/runtime_type` 已有；本项主要是**样本矩阵**，字段仅加可选类别/tag。

### P1-4 新机制观测与样本（Mastery/DivineRing4/Hydra/新技能/新天赋）

- **现状**：`065054`/`070452` 只有 14 个旧技能列表（`Fire Ball`…`Lightning Cloud`）中的一个 `SorcererStrongAttack3`；`manifest.capabilities.cast=false`、`lightweight_sampling=false`、`periodic_sampling=false`；`mapId/mapName=null`；`source_asset_identity_unknown`。没有 Mastery、DivineRing4/AncientDivineRing4、Hydra/Venom、新技能变化、`ConditionalDamage.Multiplicative`、`DamagePerActiveSummon` 等机制的命中证据。
- **请求字段**：
  - 状态/构筑侧：`mastery` 当前激活项/等级/来源；`divine_ring4` 的目标 controlled/slowed/immune 标记与触发源；Hydra 相关状态（Venom 等）的 instance id、stacks、tick 参数、owner；`new_mechanics` 生效项列表（name/source owner/value）。
  - 事件/观测：对由新机制产生的伤害，至少 `owner` 指向对应装备/天赋/符文/状态（P0-6）并能看到生效的 modifier；`ConditionalDamage.Multiplicative` 的乘区结果/条件真假；`DamagePerActiveSummon` 的激活召唤数/加成（若可从 owner/状态读到）。
  - 样本：至少 1 个含 Mastery 的档（若当前账号可用）、1 个 DivineRing4/AncientDivineRing4 档、1 个 Hydra（或含 Hydra 状态的 Boss 战）、1 个新技能/新天赋改动后的命中；记录实际装备/符文/天赋快照（P1-5）。
- **闭合**：G10/G14；`new-mechanics`/`docs/data` 新机制 U 项；防止“旧技能全通过但新机制空白”。
- **现有字段/增量**：`manifest.build.equipment/talents/runes/paragon` 基础列表；`statuses` 静态字段；本项是**新机制状态/owner/条件结果**与样本，不是重复旧字段请求。

### P1-5 构筑快照完整性（live vs save、生效项、有效等级）

- **现状**：`manifest.build` 有 `save` 与 `live` 两个来源；`live.abilities` 只有技能名字符串数组，`live.equipment`/`talents`/`runes` 有对象，但未标记哪些是当前实际生效、哪些是历史/保存值；`live.warnings` 已有一条（仆从未读到：期望 `SlavePassive[]`，实际 `Int32[]`）。有效等级仍缺（P0-6）。`065054` 与 `070452` 只有 Sorcerer-70 一个构筑/等级。
- **请求**：归档开始时写 `build_id`/`loadout_hash`；`live` 中逐项标 `active: true/false`；将当前英雄/等级/装备/天赋/符文从 `save` 到 `live` 的差异和 `live.warnings` 保留；至少采集第二个英雄（Monk-70）与一个不同等级/装备档（有效等级不同），并在每次 `wl_enter` 引用 `build_id`。`live.abilities` 从纯名称改为/扩展为 `{runtime_name, effective_level, owner, active}`（可与 P0-6 共用）。
- **闭合**：G13；README §11.7 的等级基准；`newbuild-reanchor` 的 Monk-70 覆盖；避免“构造成员存在但未生效”。
- **现有字段/增量**：`build.save/live/meta/hero/level` 已存在；增量是 active 标记、build id、技能等级/owner 与第二英雄。`meta.warnings` 现有 1 条；不要删。

### P1-6 命中边界之间的状态/资源变化采样

- **现状**：`manifest.capabilities.periodic_sampling=false`、`lightweight_sampling=false`；`limitations.statuses_on_hit_boundaries_only` / `snapshots_on_hit_boundaries_only` 仍成立。DOT tick 之间的状态到期/叠层/消耗、护盾吸收与再施加、DoT 的 tick 间隔只能凭相邻命中边界猜；`065054` 的 Burn 有 14 ticks，但边界间变化不完全可见。
- **请求**：增加轻量事件流（推荐）或周期采样（250ms/状态变化触发），至少对目标/当前玩家记录 `status_added/removed/stack_changed/tick/expired`，字段：`t`/`frame`/`qpc`、`actor_id`、`instance_id`、`definition`、`stacks`、`remaining_seconds`、`tick_timer_seconds`、`source`；资源变化 `health/mana` 的 before/after 与变化原因（damage/heal/other）。若性能不足，至少提供 `lightweight_sampling=true` 的采样档并标明覆盖区间。
- **闭合**：G3/G14；状态/护盾/DoT 的边界外行为；U-012/U-021/U-022。
- **现有字段/增量**：`snapshots.readings[].statuses` 只有命中边界；本项是**边界外事件/采样**，与 P0-4 的“每次 bqa 有效贡献”互补但不重复。

### P1-7 独立 attacker 快照与敌人模板身份

- **现状**：`snapshots` 说明只含 target + active_player（+可选独立 attacker）；`065054` 的 actor-2 是 active_player 兼 attacker；`070452` 同样是玩家攻击敌人。没有 Enemy caster，因此无法验证 `role="attacker"` 的独立敌人条目是否实际包含 HP/mana/statuses；`dictionaries.actors` 只有 `affiliation/kind/runtime_type/name`，`source_asset_identity_unknown`，敌人模板 asset/path/level 未解析。
- **请求**：当 attacker/caster 不是 active_player 时，写独立 `readings` 条目（`role="attacker"`，含 `health/mana/statuses`，若可读）；`manifest.dictionaries.actors` 增加 `level`、`template_asset/path_id`（或 `unknown` 并记 warning）；事件与 observation 的 attacker/caster 可通过 `actor_id` 关联到该条目。
- **闭合**：G6；Enemy caster 的 bqa 输入与状态；敌人等级/模板差异；`snapshots` 独立 attacker 分支。
- **现有字段/增量**：`snapshots` 已有角色枚举/`attacker` 位置与 actors 字典；本项是**非 active attacker 的实际覆盖与模板身份**。

---

## 4. P2：非阻断诊断与元数据

### P2-1 完整属性表/池值（仅在 P0/P1 之后按需）

- v2 已请求 `ppi/pqa/pql/pqm/pog/por/pox/poz/pow` 等表与玩家属性快照。当前 `manifest.build`（bases/pools/flatPools/percentPools/pohEleBonus/conversions/meta/live）与旧归档已能反推部分；在 P0-1 的运行时属性与 P0-6 owner 到位前，逐命中导出全表性价比低。**降级为 P2**：只有当 `replay-wl` 的 `base/vm/vn.input/player_bpv/bpy` 出现无法由现有字段解释的差异时，再对单次命中抓完整表/池快照（带 `call_id`）。

### P2-2 地图/遭遇/敌人模板/版本元数据

- `mapId`/`mapName` 为 null；`game.version`/`patch` 为 null（仅有 `unity_version`、`assembly_sha256`）；`source_asset_identity_unknown`（source 的 `runtime_type` 是 IL2CPP 类名，asset/path/id/level 未解析）。请求在可用时补 `mapId/mapName`、游戏版本/patch 字符串、敌人/来源资产 path_id/name/level；取不到保持 null 并在 `limitations` 明示，不要猜测。该元数据用于解释 `is_elite`/`encounter_type_raw`/Boss 差异，非当前数值阻断项。

### P2-3 采集性能、顺序与重放诊断

- 归档继续保证：`manifest.counts` 的 `dropped_*`/`writer_errors` 为 0、`seal_reason` 与封存完整；每事件保留 `qpc/thread`，多线程/嵌套有序（同一 `call_id` 边界内 before/after 不交叉）；`native-operands.jsonl` 的 `wl_seq/seq` 可追溯。提供可选的慢采集降级开关说明（如关闭 `lightweight_sampling` / 原生 operands）与吞吐统计；若发生丢事件/交错，应在 archive 级 `warnings` 明示，供 Kernel 判定该档是否参与验收。非阻塞。

---

## 5. 样本采集清单（下一波）

> 下表按“需要补的场景”排列；`065054`/`070452` 已覆盖的项标为“已有”，新一轮归档仍建议按 P0 字段修复后重采基准档。

| ID | 场景与最小量 | 覆盖/目的 | 截至 15:06 状态 |
|---|---|---|---|
| S1 | 同构筑 Sorcerer-70，同技能 `SorcererStrongAttack3`，连续命中 ≥30 次，含 crit/noncrit、direct/non-direct；目标 HP 在安全整数范围（见 P0-7） | 新 Schema 基准回归；P0-1/2/3/8 | 已有 `065054`（197）与 `070452`（11）；仍缺目标 attrs/max、outcome、dodge、owner/level |
| S2 | 同一目标/同一技能下，低伤害（<HP）、接近 HP（±少量）、致死/过量（≥HP）各至少 2 次；记录 before/after 精确 HP、`lethal/overkill` | 致死/非致死/overkill 边界；`bqa` 返回值与 HP 关系 | 部分：`070452` 9 致死/2 非致死、`065054` 全非致死；缺过量精确值与 max |
| S3 | 闪避/免伤/免死触发：至少 5 条 `returned=false`，其中 `dodged` ≥2、`immune`/`dead_before`/`fully_absorbed`/`death_saved` 尽量各 1；同一目标再有成功命中作对照 | P0-2/P0-3；G2/G11；`bpi` 与 `Random.value` | 空：两档 all returned=true；无 `dodged` |
| S4 | 状态/DOT：Burn 之外至少 Poison/Hydra Venom 一类；完整 apply→tick→expire 链 ≥1 条（≥3 tick）；目标带 Vulnerable/StaticElectricity 等改伤状态；记录 effective 值 | P0-4/P0-5/P1-6；G3/G14；DOT 绑定与状态行为 | 部分：`065054` 仅 Burn 14 tick（binding unknown）；缺其他 DOT、状态有效值、边界外采样 |
| S5 | 玩家为目标的受击：敌人直接攻击玩家 ≥3 次（含 crit/noncrit）；荆棘/反射/护盾吸收各 ≥1；`source_hit_fraction>0` 至少 1 次；`click`/第二发/触发链至少 1 次 | P1-1/P1-7；G4/G5/G6；Player/Enemy 双向、第二发、SHF | 空：两档均玩家打敌人；无 Player 目标/Enemy caster/荆棘/SHF/父调用 |
| S6 | 多目标/多段：一次施法/技能命中 ≥2 个目标（最好 3 个），每个目标都有 event + observation + actor（含 runtime/flags/max）；若可，再采一次 2 段技能 | P0-8/P1-2；G7/G9/G12 | 部分：`070452` 8 wl/11 hits/9 敌人；3/11 目标 actor 缺失，且无 cast_id/target_index |
| S7 | 非默认 `wl` 上下文：至少 `mst≠0`、`msz≠0`、`msv≠1`、`msw≠1`、`mta≠1`、`base_damage≠0`、`suppress_vfx`/`move_stutter` 各 1（可合并若干）；`parent_call_id` 非空 ≥2 | P1-2/P0-8；G8/G12；强制暴击/父调用/第二发 | 空：两档 `mst=0, msz=0, msv=1, msw=1, mta=1, msp=0, base_damage=0`；parent 全 null |
| S8 | 6 类 damage_type 各 ≥1（Physical/Fire/Cold/Lightning/Poison/Arcane）；Basic/Strong/Special 至少各 1 个技能源；记录实际 `damage_type` 与 `source.runtime_name` | P1-3；G7/G10；`bqs/bqt` 分支 | 部分：`065054` lightning+fire（含 14 Burn）、`070452` lightning；缺 Cold/Poison/Arcane/Physical 与技能多样性 |
| S9 | 新机制：Mastery（若当前可用）、DivineRing4 或 AncientDivineRing4 对 controlled/slowed 目标、Hydra/Venom 战、至少 1 个新技能（如 Hydra/Fire Elemental/新天赋改动）；如账号/进度不可达，按实际可用采集并在归档说明 | P1-4；G10/G14；README §11 新机制 | 空：仅旧技能列表中的 `SorcererStrongAttack3`；无新机制证据 |
| S10 | 第二构筑/英雄：Monk-70（`probe-newbuild-reanchor.md` 要求）+ 至少一个不同等级/装备/有效等级的 Sorcerer 档；各 ≥20 次命中 | P0-6/P1-5；G13；有效等级基准 22 vs 10 | 空：仅 Sorcerer-70；`live.abilities` 无有效等级 |
| S11 | 真实精英/Boss/不同遭遇类型：同一技能同时打普通敌人、精英/Boss（或不同 `encounter_type_raw`）；记录 `is_elite/encounter_type_raw/is_encounter_boss` 与敌人等级 | P0-1/encounter flags；解释 `bpu` 分支 | 部分：`070452` 普通 Enemy（encounter 0、elite false、boss false）；`065054` TrainingDummy（boss true/encounter 2）不是真实 Boss |

**明确不作为本轮阻断项的样本**：`032021` 旧构建归档的补采；旧构建与旧探针 RVA/等价的回放。旧档保留作历史对照，新探针验收只使用新构建归档。

---

## 6. 验收口径（新档到齐后 Kernel 侧）

### 6.1 归档准入门槛

对新归档先检查：
- `manifest.schema_version`（当前 `deskrawl-probe/0.3`；若字段变更则按新版本读取）、`manifest.game.assembly_sha256`、`manifest.capabilities`、`manifest.counts`、`manifest.writer_errors=0`、`dropped_*=0`、`seal_reason` 非空；
- `observations.jsonl` 非空、每条 `contract=deskrawl-observation/1.0`，且 `hit_id` 可唯一回连 `events.call_id`；
- 若归档发生丢事件/观察到 `writer_errors`，该档不进入“通过率”统计，只在报告中列出。

### 6.2 命令与当前基线

```text
# 1) 原生命令对拍（新旧档均可用；--json 供统计）
node tools/replay-wl.mjs --archive <归档目录> --json
node tools/replay-bqa.mjs --archive <归档目录> --json

# 2) 归档结构/字段快速审计（.audit/recon 下脚本，不修改仓库）
node .audit/recon/next-wave-audit.mjs <归档目录>
node .audit/recon/next-wave-deep.mjs <归档目录>
node .audit/recon/next-wave-wl.mjs <归档目录>

# 3) 内核单测与数据自检（不因探针归档变化而放宽）
node --test tests/
node tools/gen-data.mjs --self-check --json
```

当前实测（供判断“改善了多少”，不要当新档的固定期望）：

- `20261231T070452310Z_Sorcerer-70`：`replay-wl` **8/8 组、11/11 轮命中**全通过；分量 `base/vm.type/vn.input/vn.flags/player_bpv/bpy/gcr 调用` 全 100%，`gcr 参数 11/11`，终值 `amount/crit/type/bqa` 11/11；`r∈[0.9,1.1]` 11/11；`replay-bqa` **11/11 通过**（直接 11/非直接 0，致死 HP=0 9），0 未决 0 失败。仅 3/11 observations 缺目标 actor、目标 attrs/max 为空；说明“小 HP 真实敌人 + 多目标 + 致死/非致死”可作为新档回归的干净基线。
- `20261231T065054169Z_Sorcerer-70`：`replay-wl` **71/183**（失败 112，全部是 crit 额外 `bov/bpy` 记录在旧 replay-wl 中尚未归属）；分量和终值全部 183/183 通过；`r∈[0.9,1.1]` 183/183；`replay-bqa` **134/183**（49 个 `fail:mismatch` 全部由 1e17 HP 的 JSON number 精度造成，0 未决）。它证明需要：① Kernel 侧更新 crit 额外对的消费/归属；② P0-7 的 int64 精确化或改用安全 HP 靶。

### 6.3 新档目标统计（P0 成功后）

以新归档（至少覆盖 S1–S8 中与 P0 相关的部分）跑上述命令，期望：

1. **`replay-wl`**：所有 wl 组通过；分量 `base / vm.type / vn.input / vn.flags / player_bpv / bpy / gcr` 通过率 100%；`amount = Math.Round(...)`、crit、damage_type、bqa 收值一致 100%；`r` 落在 `[0.9,1.1]` 100%。若出现 crit 额外 `bov/bpy`，Kernel 的 replay-wl 必须先更新归属，不允许把未消费的额外记录计为通过。
2. **`replay-bqa`**：`returned ↔ HP` 一致 100%；`fail:mismatch` = 0（尤其不得再有 HP 精度差）；通过率 = 总可判定数，未决项只允许是尚未实现的明确 U 项，且必须在报告中逐条列出原因；使用 P0-1 的运行时属性后，不再以“中性目标属性假设”充当通过（对属性相关目标需用实际 attributes 或明确标注 neutral-assumption 子集）。
3. **字段审计**（`next-wave-audit`/`next-wave-deep` 或等价的只读统计）：
   - `observations`：目标 actor 缺失 = 0；`state.actors[].attributes` 非空 = 100%（对 target、attacker、caster；若某 actor 确实无属性，显式写空对象并带 `attributes_source` 说明）；目标 `resources.health.max` 非空 = 100%；`completeness.missing` 不再出现 `attributes_not_collected_in_observation`、`max_resource_not_collected`（除非该 actor 类型确实无该字段）；`binding.kind=unknown` 对已支持路径 = 0；DOT 的 `source_status_instance_id` 非空 = 100%；`binding.parent_hit_id` 在嵌套/第二发/荆棘样本中非空；`parent_call_id` 在对应事件中非空。
   - `events`：`returned=false` 全部带 `outcome/reason`；样本含 ≥5 条 false（其中 ≥2 dodged）；`lethal/overkill` 在致死样本中非 null；有 `mst/msz/msv/msw/mta/base_damage/source_hit_fraction` 非默认样本；`parent_call_id` 非空 ≥2；`hp_delta==amount` 对非嵌套事件 100%，嵌套事件 `own_hp_delta` 与 `nested_hp_complete=true` 可核。
   - `owner/等级`：每个 wl/cast 有 `owner`（或显式 `owner="unknown"` + 原因）与 `effective_level/level_basis`；22 vs 10 的差 12 在至少一个样本中可逐项解释；`owner_verified="literal"` 的比例按 §11 目标统计（不再 0/31）。
   - 样本矩阵：S3 闪避/失败结果、S5 Player 目标/Enemy caster/荆棘/SHF、S7 非默认上下文+parent、S8 六类伤害、S9 新机制、S10 第二构筑/有效等级、S11 真实精英/Boss 各至少 1 个成功归档；缺项若因账号/进度不可达，须在归档说明/请求回执中列“不可达原因”，不得用其他样本填空。
4. **`node --test tests/`**：全通过；`gen-data --self-check --json` 维持现有基线（7/7 unresolved 或更少），不因新档临时放宽门禁。

### 6.4 分层验收（避免一票否决）

- **A 档（P0 全绿）**：attrs/max/identity、outcome+reason、doge roll、status effective、DOT binding、int64 exact、owner/level 齐；`replay-wl` 与新 `replay-bqa` 无 mismatch。此档才允许标“受击数值可对拍”。
- **B 档（P0 部分 + 样本齐）**：字段部分缺失但样本覆盖了目标类型/DOT/多目标/致死边界；只用于暴露新缺口，不宣称数值闭合。
- **C 档（旧构建/旧探针）**：只作历史回归，不参与新档验收。

---

## 7. 与既有请求的关系（增量/替代）

### 7.1 对 `docs/requests/probe-readout-v2.md`

- **不重复**：v2 的 P0-3/P0-4（Random 原始钩子）、P0-9（statuses 基础字段）、P0-20/P0-21（bqa 入参与返回值）、P0-1（parent/context 快照）、P1-3（ability 树）、P1-4（表/池）、P1-5（目标列表）仍然有效；本请求只是在**新构建/新观测已落地的部分**上做增量。
- **已由新实现覆盖、不重提**：`events` 的 `parent_call_id/root_call_id/nested_hp_delta/own_hp_delta/nested_hp_complete/flag_h/raw_d/reason` 已出现在 `d072bff` 归档；`observations` 的 `binding.*`、`state.actors`、`statuses`、`completeness.missing` 已在；9 个 native hook 已在新档出现（`wl_enter/bov/vm/vn/character_bpv/player_bpv/gcr/player_bpz/bpy`）。因此 v2 中“请新增这些字段”的条目应标“已实现，若值缺失按本请求补值”。
- **增量化条目**：
  - v2 P0-3/P0-4 RNG → 本 P0-3：只加 `bpi/stat22/did_roll/comparison/关联`，不重写 RNG 钩子；
  - v2 P0-9 statuses → 本 P0-4：加 **effective 数值/分支结果/owner**，不重述基础字段；
  - v2 P0-20/P0-21 bqa args/return → 本 P0-2：加 `outcome/reason/lethal/overkill/phase`，并把 bqa 调用覆盖到首次/第二次/荆棘/Player；
  - v2 P0-1 parent/context 快照 → 本 P0-8/P1-2：事件字段已有，补非空样本 + `cast_id/hit_phase/index`；
  - v2 P1-4 表/池 → 降为本 **P2-1**（仅按需），不要求每档全量导出；
  - v2 P1-5 目标列表 → `070452` 已有多个目标但缺显式列表/索引；并入本 P0-8/P1-2。
- **已被新档替代的旧事实**：v2 基线（旧构建旧 RVA）以 `probe-newbuild-reanchor.md` 为准；v2 中“当前无新版本归档/无观测”等状态性描述已被 `065054`/`070452` 覆盖，后续维护以本请求为准，不回改历史文档。

### 7.2 对 `docs/requests/probe-newbuild-reanchor.md`

- **已验证/不再请求**：9 个 native hook 在新构建归档中全部出现（见 §0 两档的 native kinds），Sorcerer 新档已具备；`observations` 已实际写入。
- **仍开放**：Monk-70（或第二个职业）的新构建档；旧档在新构建下的重采；“新构建前旧档指标不跨构建比较”原则继续有效。
- 本请求是在 reanchor 完成后的**下一层字段/样本增量**；不替代 reanchor 的新构建门禁，也不要求再把旧构建归档重跑为新档。

### 7.3 对 `docs/recon/readout-coverage.md` 与 `docs/recon/replay-bqa.md`

- 两份报告是 `032021` 旧构建基线的审计，保留不改；其中 G1/G2/G3/G5/G7/G9/G12 等样本状态已有新档部分覆盖，**本请求 §0 与新档审计**为最新口径。G1–G14 在本请求中的落点：

| 旧缺口 | 本请求落点 | 新档现状（15:06） |
|---|---|---|
| G1 全致死/无非致死 | S2/P0-2/P0-7 | `070452` 9 致死/2 非致死；`065054` 全非致死；仍缺 overkill 精确值/安全 HP |
| G2 无闪避/免疫失败 | P0-2/P0-3/S3 | 仍空（all returned=true） |
| G3 无 DOT | P0-5/P1-6/S4 | `065054` Burn 14 tick；无其他 DOT/边界外采样 |
| G4 无荆棘第二发 | P1-1/S5 | 空 |
| G5 无 Player 目标 | P1-1/S5 | 空 |
| G6 无 Enemy caster | P1-1/P1-7/S5 | 空 |
| G7 仅 Lightning/技能单一 | P1-3/S8 | 部分：fire+Burn、lightning；缺 Cold/Poison/Arcane/Physical 与技能多样性 |
| G8 无非默认上下文/无 parent | P0-8/P1-2/S7 | 空（两档全默认、parent null） |
| G9 目标 actor/flags/属性缺失 | P0-1/P0-8/S11 | 部分：`070452` 3/11 目标缺失；两档 attrs 空/max null；已有真实 Enemy/SnowHillRockElemental 与 TrainingDummy |
| G10 新机制 | P1-4/S9 | 空 |
| G11 无闪避掷骰可观测 | P0-3/S3 | 空（`can_dodge` 只是资格；无 bpi/Random） |
| G12 无 parent/多段绑定 | P0-8/P1-2/S6 | 多目标已有 `070452`；无 parent/phase、3/11 目标缺失 |
| G13 单一构筑/等级 | P1-5/S10 | 空（仅 Sorcerer-70） |
| G14 状态行为层未接入 | P0-4/P1-6/S4 | 缺 effective 值；`065054` 有 Burn 参数但无行为输出 |

### 7.4 非 Probe 请求（留在 Kernel/Reverse）

- `docs/data/README.md §11.5`（stat7 为 raw HP、maxHP 读点未定位）和 §11.6（StatType 文档与导出结构、RuneData.Effects dump 为空）是 Reverse/data 生成链问题；Probe 仅能提供运行时属性/状态（P0-1/P0-4/P0-6），不在本请求中重复。
- `docs/data/README.md §11.4` 的 27 个非 eligible 来源清单与 owner 归属，需要 Reverse/data 侧导出补齐；Probe 的 P0-6 只负责在命中时记录实际 owner/override 证据。
- README §11.3 的 31/31 owner 推导与 §11.7 等级 22/10 差，若 Probe 按 P0-6 给出 literal 记录即可由 Kernel 侧闭环；其他未列项不纳入本请求。

---

## 8. 交付与优先级建议

1. **第一批（P0，预计一次新档即可验证）**：P0-1（目标属性/上限/身份）、P0-7（int64/安全 HP）、P0-2/P0-3（结果/闪避）、P0-8（完整 actor/binding）。这四项直接消除 `070452` 的 3 条目标缺失和 `065054` 的 49 条 HP 精度 mismatch，使 `replay-bqa` 有可判定的基线。
2. **第二批**：P0-4/P0-5（状态/DOT）、P0-6（owner/有效等级）；对应新机制与台账 U 项。
3. **并行采集**：S3（闪避/失败）、S5（Player/Enemy/荆棘/SHF）、S7（非默认上下文+parent）、S8（六类伤害）、S9（新机制）、S10（第二构筑/Monk）；这些是当前两档完全空白的场景。
4. **P2 仅在需要时**：P2-1 表/池、P2-2 元数据、P2-3 性能诊断。

完成后（task-31）不修改参考仓，也不在本任务里改 Kernel 工具；上述验收命令供新档到齐后单独任务执行。
