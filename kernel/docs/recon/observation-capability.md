# 新版本探针观测能力评估（DeskrawlProbe `50ee43f`，2026-12-31）

> 任务：评估 Probe `33c8b86`/`34e8d07`/`50ee43f` 新增的 `observations.jsonl`、引擎对拍、命中观测实际记录了什么，对照 `docs/requests/probe-readout-v2.md` 逐条判定覆盖，并给出下一步对拍建议。
> 证据：只读 `C:\Code\DeskrawlProbe`（HEAD `50ee43f`，`2026-12-31 08:33:21 +0800`）、`C:\Code\deskrawl-calc\engine\observation.mjs`/`observation.test.mjs`、游戏 `BepInEx\config\DeskrawlProbe\`。复跑脚本 `.audit/recon/obs-capability-audit.mjs`，输出 `.audit/recon/obs-capability-audit.out.txt`。
> 重要前提：以下“能力”是**源码已实现 + 合成自测通过**，不是实机验收。2026-12-31 新版游戏下 Probe `50ee43f` **启动即 NOT READY，observations 能力当前不可用**，也没有任何新构建实机归档；详见 §1。
>
> **状态更新（2026-12-31 11:45）**：新版 Probe 已重锚落地，新构建归档 `20261231T032021032Z_Sorcerer-70` 已产出（`probe.log` 03:19:09Z `hooks=9` / `plugin loaded`）；`observations.jsonl` 实机 41 行（`direct_effect` 34、`unknown` 7，`completeness=partial`：缺 `attributes`/`health.max`/`mana.max`/`is_elite`）。下文 §1 的“实机不可用”是 08:54 时点记录，现已解除；实机观测现状与边界以 `docs/recon/newbuild-readout-validation.md` §4 为准，子函数级缺口仍归 U-024。

## 0. 结论摘要

1. **新增的是“命中级直伤观测 + 端到端引擎判定”，不是“子函数级操作数对拍”**。每条 observation 绑定一次 `Enemy.TakeDamage` 返回，带 `wl` 入口操作数、三 actor 资源/状态快照、`result`、`bov` 入参列表、`ctx` 原始数值与完整性状态；不含任何子函数入参/中间值/随机抽样。
2. **覆盖判定：P0 0 已覆盖 / 2 部分 / 21 未覆盖；P1 0 / 4 部分 / 5 未覆盖；合计 0 / 6 部分 / 26 未覆盖（32 项）**。原文没有 P2 编号条目；§3/§4/§5 的落地状态见 §3.2。
3. **最关键的实现缺陷**：暴击 `wl` 内主发 `bov` 与额外 `bov(0,0.3)` 被 `NoteBov` 记入同一 draft，`observed_scaling` 见不同值即置 `null` 并报 `multiple_distinct_player_bov_scalings_for_one_wl`；消费端把它当必填 → **新档 604 条暴击直伤全部不可判定**。修复前最多 **494 条非暴击直伤**可能被判定（新档 2505 条 wl 中）。
4. **实机不可用（前置阻塞）**：新版游戏下 `Character HP offset mismatch: got -1, expected 280`，9 个 native observation 钩子全部 `generated method not found`；内嵌 `truth/memory-map.json` 仍绑定旧 SHA `A70FFE4A…`，`BepInEx/plugins/DeskrawlProbe` 为空。**observations 要生效必须先完成 Probe 新版重锚**，见 §1 与 `docs/requests/probe-newbuild-reanchor.md`。
5. **最值得做的下一步**：先重锚并修 `NoteBov` 主发/side 区分，再采一份 Sorcerer-70 新版本实机归档（暴击+非暴击、单目标直伤），用消费端做**端到端 `singleShot` 判定**；子函数级验证仍需按 v2 请求补钩子，本轮观测不能替代。

## 1. 当前可用性与前置条件

### 1.1 实机状态（2026-12-31 08:54，`probe.log`）

- `probe.log` 2026-12-31T00:54:11Z：
  - `[WARN] native observation partially or wholly unavailable: wl: generated method not found; vn: generated method not found; vm: generated method not found; bov: generated method not found; gcr: ...; Character.bpv: ...; Player.bpv: ...; bpy: ...; bpz: ...`
  - `[INFO] native observation requested; hooks=0; error=...`
  - `[ERROR] damage hook install failed: System.InvalidOperationException: Character HP offset mismatch: got -1, expected 280`
  - `[ERROR] plugin loaded NOT READY: damage: InvalidOperationException: Character HP offset mismatch: got -1, expected 280`
- 原因：新版游戏 `GameAssembly.dll` SHA-256 `AC597E35…`（2026-12-31 07:02）下，Probe `truth/memory-map.json` 仍按旧构建 `A70FFE4A…` 的 `Character` 字段名与 anchor 方法名生成；BepInEx interop 已于 07:09 更新，但 Probe 构建未重锚，`BepInEx/plugins/DeskrawlProbe` 为空目录。
- 归档实况：`config\DeskrawlProbe` 下共 11 个归档目录，最新仍为 `20261230T102811751Z_Monk-70`；**全部 `observations=null`、无 `observations.jsonl`、`observation_lines=null`**（脚本实测 11/11）。旧档 `20261230T102634531Z_Sorcerer-70` 也只有旧 `native-operands.jsonl`。
- Probe `.tmp` 的 `DeskrawlProbeSelfTest\schema-0.3-*` 下 6 个 `observations.jsonl` 全部 0 字节；消费端夹具是真实读数**手工拼装**的合成 observation，不是探针输出。

### 1.2 生效前置（必须先做）

`observations` 能力要产生任何实机数据，必须按 `docs/requests/probe-newbuild-reanchor.md` 完成 Probe 新版重锚：

1. `Character` 字段名 `<nei>/<nej>/<nel>` → `<nku>/<nkv>/<nkx>`（对应 HP 等 offset 重定位）；
2. 重生成 `truth/memory-map.json`（绑定新 `GameAssembly.dll` SHA，更新 anchors/staticAnchors）；
3. 重定位 9 个 native hook 的方法名/签名（wl / vn / vm / bov / gcr / Character.bpv / Player.bpv / bpy / bpz），确认 `native observation requested; hooks=9`；
4. 用新 interop 重编 Probe 并部署到 `BepInEx/plugins/DeskrawlProbe`，确认 `plugin loaded` 非 NOT READY；
5. 再以 `[Experimental] NativeOperandTrace=true` 采一份新版本实机归档，才谈得上观测字段与引擎判定验收。

> 在完成 1-4 前，`observations.jsonl` 只有 `before_call`/`partial`（`wl_seq=0`、无 `effect`），消费端全部拒绝；不能用于任何对拍。

## 2. 新观测能力清单

### 2.1 文件、开关与数据流

| 项 | 事实 | 证据 |
|---|---|---|
| 协议 | `manifest.observations.contract = "deskrawl-observation/1.0"`，`file="observations.jsonl"`，`capture="native_read_only_hooks"`，`build_linked_to="active_player"` | `Core/ArchiveSession.cs:180-186` |
| 文件 | 独立 sidecar，与 `events.jsonl`/`native-operands.jsonl` 并列；`ArchiveWriter` 构造时创建 `observations.jsonl` | `Core/ArchiveWriter.cs:48,69` |
| 开关 | `[Experimental] NativeOperandTrace` 默认 `false`；开启后才挂 9 个 native 钩子并产生 `wl_seq` | README:115；`Core/NativeOperandTrace.cs:73-74,333-364` |
| 实际启动 | `ObservationRecorder.Start(session)` 在 `Plugin.cs:182` **无条件**调用；`observations.jsonl` 无条件创建 | `Plugin.cs:182`；`ArchiveWriter.cs:48` |
| 写入时机 | 每次 `Enemy.TakeDamage`（bqa 8 参覆写）**返回**时 `Complete(frame, amount, crit, damageType, d, canDodge, attacker, source, ...)`；没有 draft 时写 `before_call`/`partial` | `Core/DamageRecorder.cs:114-120,552`；`ObservationRecorder.cs:354-610` |
| 与 native-operands 关系 | 不新增 native 钩子；复用同一 `wl_seq` 与 `Player.bov` 返回值。`CaptureWl` 在 `wl` 入口抓 draft，`NoteBov` 在 `bov_return` append 入参，`Complete` 在伤害返回时组装 observation | `NativeOperandTrace.cs:341,353,406`；`ObservationRecorder.cs:109,229,354` |
| 绑定关系 | `hit_id="hit-"+CallId`；`binding.kind="direct_effect"|"unknown"`；`binding.effect_instance_id="wl-<wl_seq>"`；`binding.parent_hit_id="hit-<parentCallId>"`（来自 DamageRecorder 帧栈，不是 wl 嵌套栈） | `ObservationRecorder.cs` 的 `Complete`；`DamageRecorder.cs:198,205` |
| 覆盖范围 | 只钩 `Enemy.TakeDamage`；`Player.bqa`、荆棘第二发 `bqa2`、`Enemy.cwf` 处决、DoT 直接跳字（不经 TakeDamage 时）均无观测或只有 fallback | `DamageRecorder.cs:114-120` |
| 判定入口 | 面板点开某条伤害数字时 `EngineProbe.OpenHit` 先取 `hit`，再请求 `observation{archiveDir,hitId}`，展示消费端返回的 `verdict`；**不是自动全量对拍** | `Core/EngineProbe.cs:315,358-362` |

### 2.2 `observations.jsonl` 字段（按生产者实现）

| 组 | 字段 | 说明 |
|---|---|---|
| 顶层 | `contract`、`hit_id`、`binding{kind,effect_instance_id,parent_hit_id}` | 协议/命中绑定 |
| `result` | `amount`、`critical`、`is_dot`、`raw_damage_type`、`damage_type`、`returned`（`result != 0`） | 受击返回值，来自 `Enemy.TakeDamage` |
| `effect` | `effect_ref`、`ability_runtime_type`、`ability_runtime_name`、`damage_type`、`can_crit`、`is_direct`、`observed_scaling`、`scaling_raw{scaling_hex,scaling_decimal,...}`、`base_damage`、`targets_ref` | 仅当 `wl` draft 存在且绑定成功；`observed_scaling` 仅在 wl 内所有 finite `BovScalings` 相同才填，否则 `null` |
| `source` | `archive_ref`、`runtime_kind`、`runtime_type`、`runtime_name`、`actor_id` | 来源 AbilityData 运行时名/类型 |
| `actors` | `attacker_id`、`caster_id`、`target_ids[]` | 角色关系（单目标 `direct_effect` 才可判定） |
| `state` | `capture_point`（`effect_call`/`before_call`）、`linked_at`、`actors[]` | 每个 actor：`actor_id,role_in_hit,roles,runtime_type,runtime_name,resources{health{current,max},mana{current,max}},attributes{},flags{is_training_dummy,is_elite,encounter_type_raw,is_encounter_boss},statuses[]`；`attributes` 恒空并记 `attributes_not_collected_in_observation`（`ObservationRecorder.cs:320`） |
| `statuses[]` | `instance_id`、`definition{runtime_type,runtime_name,archive_ref}`、`owner_actor_id`、`applied_by_actor_id`、`stacks`、`charges=null`、`timing{remaining_seconds,total_duration_seconds,tick_timer_seconds,tick_rate,expires_at_wall_seconds}`、`behaviors`、`raw_fields{category,stackable,max_stacks,tick_base,tick_scale,instance_raw}` | 仅在 wl 入口/before_call 快照；`Burn.tick_scale` 实测=bpy 值（归档对拍侧结论） |
| `evidence.native_operand_trace` | `wl_seq`、`wl_qpc`、`thread_id`、`effect_ptr`、`ctx_ptr`、`ability_ptr`、`caster_ptr`、`primary_target_ptr`、`targets_ptr`、`bov_scaling_inputs[]`、`bov_base_inputs[]`、`ctx_raw_numbers{msp,msq,msr,mst,msu,msv,msw,msz,mta,mtb}` | 指针十六进制字符串；`ctx_raw_numbers` 是 ctx 入口数值；`bov_*_inputs` 含该 wl 内所有 bov 调用（主发+额外 0.3） |
| `build` | `attacker_id`、`linked_at`（`nearest_build`/`captured_build`）、`snapshot_ref`（`manifest.build`） | 指向归档 build，不是逐 hit 属性快照 |
| `completeness` | `status`（`complete`/`partial`）、`missing[{path,reason,required_for}]` | 缺字段/回退时给出原因 |
| 未输出 | `parent_ctx/parent_ability`（draft 内 `ParentCtx/ParentAbility` 不序列化）；`level(d)`、`can_dodge(e)`、`flag_h`；`va/ve/ged/gdu` 调用；子函数结果 | 见 §3 对照表 |

### 2.3 限制 code

- Probe 新增（`Core/ArchiveSession.cs:122-127`）：`observations_require_native_effect_binding`、`observation_attributes_not_in_state`、`observation_current_scaling_scope`。
- observation 内 `missing[].reason`：`multiple_distinct_player_bov_scalings_for_one_wl`（`ObservationRecorder.cs:451-467`）、`attributes_not_collected_in_observation`（:320）、`before_call` fallback 相关路径。
- 消费端拒绝码（`deskrawl-calc/engine/observation.mjs`）：`unsupported_contract_version`、`unsupported_binding_kind`、`state_not_effect_call`、`not_direct_effect`、`unsupported_source_kind`、`unsupported_ability`、`unsupported_source_ability`、`unsupported_result_kind`、`missing_required_field`、`unsupported_multi_target`、`spread_unavailable` 等。只有 `binding.kind=direct_effect` + `effect.is_direct=true` + 单目标直伤可能 `within/outside`。

### 2.4 消费端判定口径

- 读 `manifest.observations.contract` 与 `observations.jsonl`，按 `hit_id` 取 observation；用 `effect.ability_runtime_name`/`source.runtime_name` 经 `engine/ability-map.mjs` 映射到 `data.js` 技能（已登记 Sorcerer 的 BasicAttack1-4、StrongAttack1-4、Special1/4/6 等 30+ 项；未登记即 `unsupported_ability`，不做近似）。
- 用 `wl` 入口的 `scaling/base/can_crit/is_direct` + `manifest.build`（`buildProbeEnr`）跑 `Engine.singleShot`；`±10%` 来自 `D.MECHANICS.spread`；只对单目标、直伤、非 DoT、目标/施法者/活跃玩家关系符合、且状态均在白名单的 observation 给判定。
- 目标状态白名单：`Burn→burning`、`Vulnerable→vulnerable`、`Bleeding→bleeding`、`HunterPoison→poisoned`；`StaticElectricity`/`Brittle` 单独处理；`BossTenacity` 视为无贡献。玩家状态白名单：`AncientReckoning`、`MageFlameAura`、`SorcererTalent40`、`LegendaryBelt3`。
- `observation.test.mjs` 27/27 通过，但测试明说“用真实归档读数手工拼成生产者形状的 observation”；没有真实 `observations.jsonl` 输入、也没有实机钩子验证。

## 3. 与 `probe-readout-v2.md` 的逐条对照

### 3.1 P0（23 项）

| ID | 请求要点 | 状态（2026-12-31） | 证据 / 仍缺 |
|---|---|---|---|
| P0-1 | wl parent 快照（msp/msv/msw/msz/mta/msg/msa/msi/msq/msr、parent_ptr） | 未覆盖 | parent 快照未输出：`ParentCtx/ParentAbility` 只存 draft 不序列化，无 `parent_ptr`/`parent.*`/`vf`；相邻新能力是自身 `ctx_raw_numbers`（OR:123-149），不能替代 parent |
| P0-2 | `c.vh`/`mtc/gbh` 返回 | 未覆盖 | 无钩子；`effect.base/scaling` 不是 level 来源 |
| P0-3 | `Random.Range(0.9,1.1)` 抽样 | 未覆盖 | 无事件；消费端仅用 ±10% 区间 |
| P0-4 | `Random.value` 抽样 | 未覆盖 | 无事件；只有 `result.critical` |
| P0-5 | `Character.bpr` 入参与内部 | 未覆盖 | 无 `bpr/bli/bps` 事件 |
| P0-6 | `StatusEffectController.bli` | 未覆盖 | 状态列表只在 wl 入口/before_call，不在 `bpr` 调用时点 |
| P0-7 | `Player.bps` | 未覆盖 | 无事件 |
| P0-8 | `c.vq` 内部 | 未覆盖 | 无 `baf5/msu/gdq/gcd` |
| P0-9 | `Player.gdq` | 未覆盖 | 无事件 |
| P0-10 | `Player.gby` | 未覆盖 | 无事件；observation 也不含 `bpy/bpz/vm` 结果 |
| P0-11 | `Player.gcd` | 未覆盖 | 无事件/表项 |
| P0-12 | `Character.bpy` 中间值 | 未覆盖 | 无事件/中间值 |
| P0-13 | `StatusEffectController.blh` | 未覆盖 | 无事件；状态列表非调用时点 |
| P0-14 | `Player.bpz` 分段 | 未覆盖 | 无事件/分段 |
| P0-15 | `Player.bpv`/`gcw`/表命中 | 未覆盖 | 无事件；observation 不含 `player_bpv` |
| P0-16 | `Character.bpv` 谓词/HP 分段 | 未覆盖 | 只有 actor health/mana/flags |
| P0-17 | `Player.gcr`/`por` | 未覆盖 | 无事件/逐项 |
| P0-18 | `Player.bov` 内部（fwk/fvh/stat20/stat3/baf20/fvh/result） | **部分** | `observed_scaling`、`base_damage`、`bov_scaling_inputs/bov_base_inputs` 有；内部与 `phase` 无，且暴击时 `observed_scaling=null` |
| P0-19 | `c.vm` 内部（bpu/gby22/baf28） | 未覆盖 | 无事件；只有 `raw_damage_type` |
| P0-20 | 荆棘第二发全套 | 未覆盖 | 无 `fxd/bpu/bpv2/bqa2/crit2`；`Player.bqa` 不在 DamageRecorder 钩子内 |
| P0-21 | `bqa` 转发器/三实现入口与返回 | **部分** | 仅 `Enemy.TakeDamage` 8 参覆写：`amount/critical/damage_type/returned/target/caster/ability/is_direct/suppress`；缺 `level(d)`、`can_dodge(e)`、`flag_h`、调用来源 `phase`、`Player.bqa`/`Enemy.bqa` 两实现与 `bqa2` |
| P0-22 | wl 后回调/副作用调用门（msj/va/ged/gdu/bqf/cwf） | 未覆盖 | 无调用门/参数；只有结果字段 |
| P0-23 | `wl_seq` 嵌套栈/路径 | 未覆盖 | `_currentWlSeq` 仍线程静态单槽（NOT:73-74,341,364）；`binding.parent_hit_id` 只是 DamageRecorder 帧父子命中 |

### 3.2 P1（9 项）

| ID | 请求要点 | 状态（2026-12-31） | 证据 / 仍缺 |
|---|---|---|---|
| P1-1 | `Character.bof..bou`/stat 值 | 未覆盖 | `attributes` 恒 `{}`，并记 `attributes_not_collected_in_observation` |
| P1-2 | `StatusEffectController` 状态列表（含 behavior 类型/tag/LeveledFloat） | **部分** | `state.actors[].statuses` 有 `instance_id/definition/owner/applied_by/stacks/timing/behaviors/raw_fields`；仅 wl 入口/before_call，缺 `blh/bli/gcd/ve/ged` 时点、controller 原始字节、`data+0x21`、behavior 类型/tag/LeveledFloat |
| P1-3 | `AbilityData` 当前 aspect（Tags/InheritsBuffs/wd） | **部分** | `effect.ability_runtime_type/name`、`source.runtime_kind/type/name` 已满足“至少名称映射”；缺 Tags/InheritsBuffs/wd、asset/path_id |
| P1-4 | Player 表（ppi/pqa/pql/pqm/pog/gcw/pow/por/pox/poz） | 未覆盖 | 无表项快照 |
| P1-5 | Character 目标侧（+0x10/+0x128/controller 字节/谓词/全目标） | **部分** | 三 actor 的 health/mana/flags/statuses 有；缺 +0x10/+0x128、controller `+0x68/+0x6C/+0x6D/+0x6E`、`bpf/bpg/bpi/bpk/bpq`、完整目标列表 |
| P1-6 | `AttackScaling.bah`/LeveledFloat | **部分** | `scaling_raw.scaling_hex`、`observed_scaling`、`base_damage` 有；缺 Base/PerLevel 解码、`level`、`bah_result`，暴击时 `observed_scaling=null` |
| P1-7 | `c.vb/vi/vj` | 未覆盖 | 无结果/无 parent 同对象 bool |
| P1-8 | `Enemy.cwf`/`c.ve` | 未覆盖 | 无调用/阈值/随机值/返回 |
| P1-9 | `c.va`/`Player.ged`/`Player.gdu`/`Character.bqf` | 未覆盖 | 无调用门/参数 |

### 3.3 汇总与 P2/工程约束

| 范围 | 已覆盖 | 部分 | 未覆盖 | 合计 |
|---|---:|---:|---:|---:|
| P0 | 0 | 2 | 21 | 23 |
| P1 | 0 | 4 | 5 | 9 |
| **合计** | **0** | **6** | **26** | **32** |

- 原文无 P2 编号条目。§3 工程约束：位级保存仅 `scaling_raw.scaling_hex` 保留原始位，其余新增数值为十进制；`phase`/`wl_seq_path`/`call_id`/嵌套栈未实现（只有 `binding.parent_hit_id` 与单值 `wl_seq`）；`observations` 为独立 sidecar，旧 kind 未改，“不破坏 v0.3”满足；§5 非目标不判覆盖。
- 逐条状态与证据也已写入 `docs/requests/probe-readout-v2.md` 文首与 §1/§2 后的状态表。

## 4. 关键发现与阻塞

### 4.1 暴击直伤被 `observed_scaling=null` 全部拒绝（最高优先修复）

- 归档事实：新档 `20261230T005441804Z_Sorcerer-70` 的 2505 个 wl 中 crit=1399、noncrit=1106；直伤（有 gcr）1098 = crit_direct 604 + noncrit_direct 494；非直伤 1407 = crit 795 + noncrit 612。**全部 1399 条暴击 wl 在同一 wl 内先有主发 `bov`（scaling 3.075/9 等），再有额外 `bov(0,0.3)`（B2）**；非暴击无 B2。
- 实现：`NoteBov`（OR:229-240）把所有 `bov` 的 `scaling` 都 append 到同一 draft；`Complete`（OR:451-467）要求所有 finite `BovScalings` 相同才填 `observed_scaling`，否则 `null` + missing `multiple_distinct_player_bov_scalings_for_one_wl`。
- 消费端：`effect.observed_scaling` 为必填（`observation.mjs` 的 `missing_required_field`）→ **604 条暴击直伤全部不可判定**；795 条暴击非直伤本就被 `not_direct_effect` 拒绝。
- 修复前，新档 2505 条 wl 中只有 494 条非暴击直伤可能被判定（若钩子能装、实机可采）。修复建议：`NoteBov` 记录 `phase=main|side`/`order`，`observed_scaling` 取主发（第一个或标记 main 的 `bov`），`bov_scaling_inputs` 保留全量；或在 `Complete` 里按主发 `wl` 调用点过滤。
- 这也说明：消费端 ±10% 判定只使用 `wl` 入口的 `observed_scaling`；一旦主发/side 混记，连“端到端直伤”都无法工作。

### 4.2 只覆盖 `Enemy.TakeDamage`，受击层其他路径缺失

- `DamageRecorder` 钩的是 `Enemy.TakeDamage` 8 参覆写（`DamageRecorder.cs:114-120`），参数 `d=level`、`e=canDodge`、`h=flagH`；observation 只输出 `amount/critical/damage_type/returned`，未输出 `d/e/h`。
- 因此 `Player.bqa`（荆棘第二发目标为 Player）、`bqa2`、`Enemy.cwf` 处决、无 TakeDamage 的 DoT/触发均无观测；`Player.bqa` 的 `eo.nwa/nwd/nvw` 也不在 observation 中。荆棘/处决/DoT 仍必须走 v2 的 P0-20/P0-21/P0-22。

### 4.3 流开关与文档不一致

- README 行 128 称 `observations.jsonl` 是“启用只读原生观测后的独立证据流”，但 `Plugin.cs:182` 无条件 `ObservationRecorder.Start`，`ArchiveWriter.cs:48` 无条件创建文件，`DamageRecorder.cs:552` 每次返回都 `Complete`；`NativeOperandTrace=false` 时 `wl_seq=0`、无 draft，会写 `before_call`/partial 行。消费端会以 `state_not_effect_call`/`missing_required_field` 拒绝，但归档会多出无意义 partial 行。建议：要么仅 `NativeOperandTrace=true` 时创建/写入，要么 README 明确“默认也写 partial 观测”。
- Probe `docs/SCHEMA.md`（12-30 08:05）与 `docs/research/OBSERVATION-HOOKS.md`（12-30 10:15）**均未出现 observations 字样**，与 `50ee43f` 实现不同步；README 已更新（12-31 08:32）。字段以 `ObservationRecorder.cs`/`ArchiveSession.cs`/`DamageRecorder.cs` 与消费端 `observation.mjs` 为准。

### 4.4 与旧 `native-operands` 的关系

- observations 不新增原生钩子，是 `wl` draft + `bov` 入参 + `Enemy.TakeDamage` 返回的**派生 sidecar**；`wl_seq`、`qpc`、`thread` 与 `native-operands` 同源，因此可用于把命中与 wl 关联。
- 但 `wl_seq` 仍是线程静态单槽（NOT:73-74），嵌套 wl 会覆盖/清零；`binding.parent_hit_id` 是 DamageRecorder 帧的 `ParentCallId`，不是 wl 嵌套路径。旧档 6 条 `wl_seq=0` 的链外 bpz/bpy 预计算仍无法归属。

## 5. 下一步最值得做的内核对拍

### 5.1 先决条件（按顺序）

1. **Probe 重锚**（`docs/requests/probe-newbuild-reanchor.md`）：字段名、memory-map、9 hook、interop 重编；验收 `plugin loaded` 非 NOT READY、`native observation requested; hooks=9; error=none`。
2. **修 `NoteBov` 主发/side 区分**（§4.1）；否则暴击直伤无法进入消费端。建议同时输出 `bov_calls[{order,phase,base,scaling}]` 与 `observed_scaling`（主发），保留全量列表。
3. **采实机归档**：新版本游戏 + `NativeOperandTrace=true` + 同一 Sorcerer-70 构建（或 `20261230T102634531Z` 同 build 配置），打训练假人，覆盖：普通非暴击直伤、暴击直伤（主发+B2）、非直伤（0.5 地面持续）、火焰/闪电多类型、至少一次 Basic/Strong/Special1。确认归档有 `observations.jsonl`、`manifest.observations`、`counts.observation_lines` 与 `hit_id` 绑定。

### 5.2 拿到实机归档后的对拍顺序

1. **端到端直伤判定（最高收益）**：用消费端 `observation.mjs` 对每条 `binding.kind=direct_effect`、`is_direct=true`、单目标、非 DoT 的命中跑判定；先看 494 条非暴击直伤，再看修 `NoteBov` 后的 604 条暴击直伤。输出 `within/outside/indeterminate` 分布与 `ratio=amount/enginePredicted` 分布；这直接检验 `Engine.singleShot` 与游戏实际 `amount` 的误差，而不是子函数逐操作数。
2. **入口操作数对拍**：用 `effect.scaling_raw`/`observed_scaling`/`base_damage`/`ability_runtime_name`/`raw_damage_type`/`source` 与 `manifest.build` 核对：`AttackScaling` 六档（0.5/3.075/9/0.875/0.78/0.3）在入口是否稳定；特别是主发 `3.075` 与额外 `0.3` 的区分（修 NoteBov 后 `observed_scaling` 应回到 3.075/9 等）。
3. **状态/资源快照对拍**：`state.actors[].statuses` 与 `resources` 是 `wl` 入口/before_call 的原始快照；用归档对照 `Burn`/`SorcererTalent40`/`MageFlameAura`/`AncientReckoning`/`LegendaryBelt3` 的 before 状态，验证 `pbpv/bpy/vm` 的 0.96/1.6/0.35 等条件项在“当次命中”是否成立；但注意 `attributes` 恒空，stat 贡献仍需 `manifest.build` 外部推导。
4. **B2/额外 pair 归属**：`evidence.native_operand_trace.bov_scaling_inputs` 能确认每次 wl 有两次 bov（主发+0.3），`binding.effect_instance_id` 可把 observation 绑到 wl；但 `phase` 缺失时仍无法判定哪次是主发。修 `phase` 后可用“主发 scaling=3.075/9 + 额外 0.3”直接验证 B2 是 wl 内副作用，而非首发闭式；其触发状态（Burn/T5/T10）仍需 P0-22/状态钩子。
5. **仅归档可闭合、无需新钩子的部分**：`manifest.build` 与 `state.actors` 资源上限（`maxMana`、health）对 `bpz` 的 `mana/maxMana` 项可验证；`ability_runtime_name` 可验证 `source-4`→StrongAttack3 等映射；但 `vm` 的 `gby(22)`、`bpy` 的 `blh/wd`、`bov` 的 `fwk` 等仍不可见。

### 5.3 不要期待观测能做的事

- 不能验证 `vn` 暴击倍率分组（8.39/6.99/6.89 等）：observation 只有 `result.critical`，无 `vn.result/input`。
- 不能验证 `bpr` 概率/`Random.value`、`bov` 的 `fwk/fvh`、`vm` 的 `gby22/baf28`、`gcr` 的 `por`、`bpz` 的 `gby(2)/pql/pqm/pog`、`bpy` 的 `blh/wd`。
- 不能验证 `Player.bqa`/荆棘第二发/`cwf` 处决：`Enemy.TakeDamage` 钩子不覆盖。
- 不能做嵌套 wl 归属：`wl_seq` 仍单槽。

## 6. 需要用户/探针/消费端配合的事项

### 6.1 Probe 侧（按优先级）

1. **重锚**（P0，阻塞全部实机验证）：`Character` 字段名 `<nei>/<nej>/<nel>`→`<nku>/<nkv>/<nkx>`；重生成 `truth/memory-map.json` 绑定新 SHA；重定位 9 个 hook 名/签名；新 interop 重编；验收 `hooks=9`、NOT READY 消失。详见 `docs/requests/probe-newbuild-reanchor.md`。
2. **修 `NoteBov`/`observed_scaling`**：记录 `phase=main|side`（或 `order`），`observed_scaling` 取主发；保留 `bov_scaling_inputs` 全量；否则 604 条暴击直伤永远 `missing_required_field`。
3. **补 `bqa` 入参缺失字段**：`level(d)`、`can_dodge(e)`、`flag_h` 与调用来源（main/thorns/side）——至少让 P0-21 从“部分”变可用；最好扩展 `Player.bqa`/`bqa2` 观测。
4. **输出 `phase`/`wl_seq_path`/嵌套栈**：与 v2 P0-23 一起做；否则 B2/额外 pair 归属和嵌套 wl 仍不可判。
5. **默认开关语义**：要么 `NativeOperandTrace=false` 不创建 `observations.jsonl`，要么在 README/SCHEMA 明确会写 `before_call`/partial 行；建议前者，避免旧流程归档出现无意义 partial。
6. **文档同步**：更新 `docs/SCHEMA.md` 与 `docs/research/OBSERVATION-HOOKS.md` 记录 `observations`/`limitations.code`/`ObservationRecorder`；否则以源码为准，外部读者会误判。

### 6.2 消费端（`deskrawl-calc`）

1. 支持 `phase`/主发 `observed_scaling` 选择（配合 Probe 修复）；对 `bov_scaling_inputs` 多值时不要直接判 `missing_required_field`，可给“主发可判定、side 不可判定”的分层 verdict。
2. 扩展 `ABILITY_MAP`/状态白名单以覆盖更多职业与状态（当前只覆盖 Sorcerer/Warrior/Hunter/Monk 的部分技能；目标状态仅 Burn/Vulnerable/Bleeding/HunterPoison 等）。
3. 明确 `within/outside/indeterminate` 的验收口径（误差来自 ±10% 区间与 `singleShot` 选段；`outside` 要区分“引擎错”与“状态/装备未建模”）。

### 6.3 用户侧

1. 在新版游戏重锚完成、插件部署后，开启 `[Experimental] NativeOperandTrace=true` 重启；打训练假人采集一份新归档（含暴击/非暴击/多类型/单目标直伤，最好同一 Sorcerer-70 配装），保留 `observations.jsonl` 与 `manifest.json`。
2. 采集后先看 `manifest.observations`/`counts.observation_lines` 是否非零、`probe.log` 是否 `hooks=9`；若仍 NOT READY，把 `probe.log` 交 Probe 侧。
3. 暂不要用 2026-12-31 新版游戏归档做内核数值对拍：目前没有有效新归档，旧档 `20261230T102634531Z`/`005441804Z` 仍是旧构建 `A70FFE4A…` 数据。

## 7. 证据索引

- 复跑脚本：`.audit/recon/obs-capability-audit.mjs`；输出：`.audit/recon/obs-capability-audit.out.txt`（HEAD、docs 漂移、ObservationRecorder 行号、readout 11 档、probe.log、状态计数、消费端自测）。
- Probe 源码：`Core/ObservationRecorder.cs`（CaptureWl 109、NoteBov 229、Complete 354、observed_scaling 451-475、attributes 320、status 266-302、actors 304-352）；`Core/ArchiveSession.cs`（limitations 122-127、observations 180-186）；`Core/ArchiveWriter.cs:48,69`；`Core/DamageRecorder.cs:10-17,114-120,198,205,552`；`Core/NativeOperandTrace.cs:73-74,341-364,406`；`Core/EngineProbe.cs:315,358-362`；`Plugin.cs:182`；`README.md:15,99-101,115,128,142,162`。
- 消费端：`C:\Code\deskrawl-calc\engine\observation.mjs`、`engine/observation.test.mjs`、`engine/ability-map.mjs`。
- 归档：`C:\Program Files\Steam\steamapps\common\Deskrawl\BepInEx\config\DeskrawlProbe\` 11 个目录均无 observations；`probe.log` 2026-12-31T00:54:11Z 记录 NOT READY。
- 请求与重锚：`docs/requests/probe-readout-v2.md`（本次已加“2026-12-31 新版本进展”+ P0/P1 状态表）、`docs/requests/probe-newbuild-reanchor.md`。
