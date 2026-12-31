# DeskrawlProbe readout v2 补记请求（wl 子函数层视角）

> 面向：DeskrawlProbe 下一版（`native-operands` 新引擎/扩展）。目的：让 wl 首发闭式及其共享乘区能从「一条 `wl_enter` + 已记录子函数返回值」逐操作数复算，并闭合 `docs/specs/wl-children.md` 的【未】项。
> 本文件由 spec-wl 起草；归档侧视角（暴击倍率分组、0.3 额外 `bov` 归属等）由 trace-analyst 在末尾追加，不覆盖本节。
> 版本基线：manifest `schema_version=deskrawl-probe/0.3`、`plugin_version=0.1.0`；最新归档 `20261230T005441804Z_Sorcerer-70` 对应 `game.assembly_sha256=A70FFE4A9888A720DF9F9FF3F0D3EFEFAF07A734A5600B2C561686253FFA926F`、Unity `6000.3.6f1`；`game.version/patch=null`（无法据此判补丁）。所有 RVA 均按该哈希。

## 2026-12-31 新版本进展（Probe 50ee43f 后）

> 结论：新增观测能直接做 **单目标、直伤、非暴击** 的端到端引擎判定（±10% 区间），但**尚不能做子函数逐操作数对拍**；且当前实现把暴击 wl 内的额外 `bov(0,0.3)` 与主发混记，导致 `effect.observed_scaling=null`，暴击直伤观测会被消费端拒绝。游戏 readout 尚无新版本实机归档（最新仍 `20261230T102811751Z_Monk-70`，11 个归档全部无 `observations` 字段、无 `observations.jsonl`），以下均为**源码/契约/合成夹具**结论，不是实机验收。证据详表见 `docs/recon/observation-capability.md`；复跑脚本 `.audit/recon/obs-capability-audit.mjs`。

- **新增能力**（Probe `33c8b86`/`34e8d07`/`50ee43f`，核心 `src/DeskrawlProbe/Core/ObservationRecorder.cs` 619 行）：独立 `observations.jsonl`（`manifest.observations.contract = deskrawl-observation/1.0`），按 `hit_id` 绑定 `Enemy.TakeDamage`（bqa 8 参覆写）的每次返回。记录：`effect`（ability 类型/名、damage_type、can_crit、is_direct、observed_scaling、scaling_raw{hex,decimal}、base_damage、targets_ref）、`state.actors[]`（attacker/caster/target 的 health/mana/max、EncounterType/IsEncounterBoss、statuses 含 timing/tick_base/tick_scale/raw_fields）、`binding`（effect_instance_id=`wl-<seq>`、parent_hit_id=`hit-<parentCallId>`）、`result{amount,critical,is_dot,damage_type,returned}`、`evidence.native_operand_trace`（wl_seq/qpc/thread/effect/ctx/ability/caster/targets 指针、`bov_scaling_inputs[]`、`bov_base_inputs[]`、`ctx_raw_numbers` 含 msp/msq/msr/mst/msu/msv/msw/msz/mta/mtb）、`completeness`（`complete`/`partial`+missing 路径）。
- **仍未记录**：子函数入参与内部（`bpr/bli/bps/vq/gdq/gby/gcd/blh/bpz` 分段、`bov` 的 `fwk/fvh/stat20/stat3/baf20`、`vm` 的 `bpu/gby22/baf28`、`gcr` 的 `por`、荆棘 `fxd/bpu/bpv2/bqa2`）、`Random.Range`/`Random.value` 抽样值、`vh/c.mtc/gbh`、parent ctx 快照、`bqa` 的 `level(d)/can_dodge(e)/flag_h` 与调用来源、`msj/va/ve/ged/gdu/bqf/cwf` 调用门、`wl_seq` 嵌套栈、actor 属性（`attributes` 恒 `{}`）。
- **消费端**（`deskrawl-calc/engine/observation.mjs`）：仅支持 `direct_effect` 单目标直伤；用 `wl` 入口操作数 + `manifest.build` 跑 `singleShot`，按 `MECHANICS.spread=±10%` 给 `within/outside/indeterminate`；拒绝非直伤/多目标/DoT/缺 `observed_scaling`/ability 不在映射表/actor 关系不符等。`engine/observation.test.mjs` 27/27 通过，但夹具是真实读数**手工拼装**，非实机产物。
- **当前实机可用性（2026-12-31）**：新版游戏下当前安装的 Probe 0.1.0（`50ee43f`）启动即 **NOT READY**——`Character HP offset mismatch: got -1, expected 280`，9 个 native observation 钩子全部 `generated method not found`（wl/vn/vm/bov/gcr/Character.bpv/Player.bpv/bpy/bpz，`probe.log` 2026-12-31T00:54:11Z），内嵌 `truth/memory-map.json` 仍绑定旧构建 SHA `A70FFE4A…`（anchors/staticAnchors 方法名均不在新 `script.json`）；BepInEx interop 已于 07:09 更新但 Probe 构建未重锚；`BepInEx/plugins/DeskrawlProbe` 为空目录。结论：**`observations`/命中观测目前在新版实机上不可用，新构建没有任何归档**；能力要生效必须先完成 Probe 新版重锚（`Character` 字段名 `<nei>/<nej>/<nel>`→`<nku>/<nkv>/<nkx>`、`memory-map` 重生成、native hook 方法名/签名重定位、新 interop 重编），重锚请求见 `docs/requests/probe-newbuild-reanchor.md`。
- **覆盖统计**：**P0 0 已覆盖 / 2 部分 / 21 未覆盖；P1 0 / 4 部分 / 5 未覆盖；合计 0 已覆盖 / 6 部分 / 26 未覆盖（32 项；原文无 P2 编号条目）**。逐条见 §1/§2 后的状态表。
- **关键阻塞（先修）**：新档全量暴击 wl 都在同一 wl 内先有主发 `bov`（scaling 3.075/9 等），再有额外 `bov(0,0.3)`（B2）；`ObservationRecorder.NoteBov` 把两者都 append 到同一 draft，`observed_scaling` 见不同值即置 `null` 并报 `multiple_distinct_player_bov_scalings_for_one_wl`；消费端把 `effect.observed_scaling` 当必填 → **新档 604 条暴击直伤全部不可判定**（其余 795 条暴击非直伤本就不支持）。修复（只取主发或输出 `phase/order`，同时保留全量 `bov_scaling_inputs`）前，2505 条 wl 中最多 **494 条非暴击直伤**可能被判定。
- **流开关实况**：`Plugin.cs:182` / `ArchiveWriter.cs:48` 无条件启动观测流并创建 `observations.jsonl`；`NativeOperandTrace=false` 时每次 `Enemy.TakeDamage` 仍会写 `before_call`/`partial` 行（README 称“开启只读原生观测后”才写出，二者不一致）。`DamageRecorder` 只钩 `Enemy.TakeDamage`，`Player.bqa`、荆棘第二发、`Enemy.cwf` 处决不产生观测。
- **文档漂移**：Probe `docs/SCHEMA.md`（12-30 08:05）与 `docs/research/OBSERVATION-HOOKS.md`（12-30 10:15）均未出现 observations 字样；字段以 `ObservationRecorder.cs`、`ArchiveSession.cs`、`DamageRecorder.cs` 与消费端 `observation.mjs` 为准。

## 0. 现状与原则

- 现有 `native-operands` 只记录 `wl_enter` 与 return 钩子（`vn_return/vm_return/bov_return/gcr_return/character_bpv_return/player_bpv_return/bpy_return/player_bpz_return` 等；见 `docs/specs/damage-effect-wl.md` §1.5）。**不记录**：wl 的 parent 快照、`Random.Range`/`Random.value` 抽样值、`c.mtc`/`vh`/`bpr`/`bli`/`bps`/`vq`/`gcd`/`gdq`/`gby`、`bpu`/`bpz` 内表、`blh`、`bov` 内部（`fwk/fvh`、`baf20/3`）、`vm` 内部（Arcane `gby22`/`baf28`）、`gcr` 内部、荆棘第二发全套（`fxd/bpu/boq/bpr/bpv2/bqa2`）、`bqa` 入参与返回值、`msj/va/ve/ged/gdu` 结果、`wl_seq` 嵌套栈。
- `wl_seq` 现为线程静态单槽：嵌套 `wl` 会覆盖外层序号，且内层返回后清 0，外层后续事件 `wl_seq=0`（`NativeOperandTrace.cs`）。不是可用的嵌套链。
- 现有格式：指针十六进制字符串；float/double 非有限数写 null；事件带 `format/kind/seq/qpc/thread/wl_seq`；hook 先调原函数再记录返回。v2 建议保留此风格并增加**位级十六进制**（见 §3）。
- 只补「闭式复算所需」的字段，不做全量快照/全字段 dump；可按开关/采样率分级，避免热路径开销；未启用时行为与 v0.3 兼容。

## 1. P0（阻塞首发/第二发数值复算）

| ID | 钩子/位置 | 建议新增字段 | 为什么需要 / 闭合项 | 时机 |
|---|---|---|---|---|
| P0-1 | `wl` 入口（`0x4a57b0`）的 **parent 快照** | `parent_ptr`（`ctx+0x18`）；`parent.msp(+0x89)`、`parent.msv(+0xA8)`、`parent.msw(+0xAC)`、`parent.msz(+0xC0)`、`parent.mta(+0xC4)`、`parent.msg(+0x58)`、`parent.msa(+0x10)`、`parent.msi(+0x68)`、`parent.msq(+0x8C)`、`parent.msr(+0x90)` | `wl_enter` 缺 parent；`forced`（`msz`）、`vf`（`mta/msp`）、`msw`（parent 的 `+0xAC`）、`msv`（parent 的 `+0xA8`）、`vb`（`msg/msa` 同对象）都无法从 ctx 单独判断；这是 `vn/forced/msw` 校正后的核心输入 | wl 入口，一次性 |
| P0-2 | `c.vh`（`0x49f850`）return | `ctx_ptr`、`mtc_has(bool)`、`mtc_value(int)`、`result(int)`；入口前/后均可 | `vh` 受 `c.mtc` 覆盖或 `gbh`；仅 `wl_enter` 的 `mst` 无法知 level；`AttackScaling.bah(level)` 的 level 是 `bov.scaling` 复算前提。闭合 `vl`/`bah`；可反推 `gbh` | return（成功返回后） |
| P0-3 | `Random.Range(float,float)`（`0x2a1a180`） | `min(f32)`、`max(f32)`、`result_f32_bits`、`result(double)`；仅调用方为 `wl` 首发时记录（可由调用返回地址/当前 wl_seq 判定） | 现有 `vn_return`→`amount` 之间缺这一个随机乘区；归档可反推平均但无法逐击复算。闭合首发闭式 | return |
| P0-4 | `Random.value`（`0x2a1a250`） | `result_f32_bits`、`result(double)` | `vn` 普通暴击判定、荆棘 `crit2`、`c.ve` 都抽 `Random.value`；需与各自的 return/kind 关联。建议每事件带 `caller`/返回地址或 `wl_seq` | return |
| P0-5 | `Character.bpr`（`0x697dc0`） | 入参 `this_ptr(caster)`、`target_ptr`、`ability_ptr`；`stat4_stat(stat(4))`、`baf4_in=stat4`、`baf4_out(double)`、`bli_result(f32)`、`bps_result(f32)`、`baf4b_in(f32)`、`baf4b_out(double)`、`result(f32)` | 暴击与否的完整计算；现有只知 `crit` 结果，不知概率/随机。闭合普通暴击判定与荆棘 `crit2` | return（另建议入口记录 `ability_ptr` 与 `target.controller` 指针） |
| P0-6 | `StatusEffectController.bli`（`0x4e9490`） | `controller_ptr`、`attacker_ptr`、`status_count`、每项 `{status_ptr, data_ptr, remaining(+0x18), behavior_ptr, behavior_type, bcg_result}`、`sum(f32)` | `bpr` 的加项来自 target.controller 的逐状态 `bcg`；`bcg` 覆写未闭合，需逐状态定位 `SourceCritChanceBonusBehavior` 等 | return |
| P0-7 | `Player.bps`（`0x5657c0`） | `player_ptr`、`target_ptr`、`ability_ptr`、`result(f32)`（若可，含判定分支摘要） | `bpr` 加项；Player 覆写未闭合 | return |
| P0-8 | `c.vq`（`0x4a0510`） | `ctx_ptr`、`ability_ptr`、`caster_valid(bool)`、`baf5_value(double)`、`msu(f32)`、`gdq_result(f32)`、`same_ability(bool)`、`result(f32)` | 暴击乘区首项；需分离 `baf5/msu/gdq`，否则只能反推和 | return |
| P0-9 | `Player.gdq`（`0x56bad0`） | `player_ptr`、`ability_ptr`、`result(f32)` | `vq` 的 Player 加项未闭合 | return |
| P0-10 | `Player.gby`（`0x5645a0`） | 入参 `player_ptr`、`stat(int)`、`ability_ptr`；输出 `result(f32)`；可选 `pql_hit(bool/value)`、`pqm_sum(f32)` | `vm` 的 `gby(22)`、`vn` 的 `gby(23)`、`bpz` 的 `gby(2)`、`gcw` 的 `gby(18)`；现有只知 `bpy/bpz` 结果。用于闭合表项/继承贡献 | return |
| P0-11 | `Player.gcd`（`0x564d80`） | `player_ptr`、`target_ptr`、`result(f32)`；可选每张表命中项 `{table_id, cond, status_ptr, n, bonus}` | `vn` 暴击自增项；现有 `gcd` 结构已知但谓词/表项未闭合，需逐项对拍 | return |
| P0-12 | `Character.bpy`（`0x698610`） | 入参 `caster_ptr`、`ability_ptr`；中间 `wd0/1/2(bool)`、`baf33/34/61(double)`、`bpz_result(f32)`、`blh_result(double)`、`result(double)`；以及 `this.controller_ptr` | 现有 `bpy_return` 只给最终 double；拆开后可直接验 `bpy = blh*(sum+bpz)`；同时定位 `blh` 多出来的因子 | return |
| P0-13 | `StatusEffectController.blh`（`0x4e9190`） | `controller_ptr`、`ability_ptr`、每状态 `{status_ptr, data_ptr, remaining(+0x18), behavior_ptr, behavior_type(+0x10?), bbg_result(double)}`、`product(double)` | `bpy` 的乘区来自状态 ∩ `AbilityTagDamageMultiplierBehavior.bbg`；需逐状态 `bbg` 结果以闭合并定位状态归属（当前 `player_bpv`/`bpy` 的差异多来自这里） | return |
| P0-14 | `Player.bpz`（`0x568240`） | `player_ptr`、`ability_ptr`、`ppi_sum`、`pqa_get`、`d_ptr`、`inherit_sum`（`pqa[d]+pql[(2,d)]`）、`stat14(baf14 double)`、`cap64`、`mana(+0x120 long)`、`raw(f32)`、`clamped(f32)`、`pog(f32)`、`pql_get`、`pqm_sum`、`result(f32)`；或至少各阶段累加值 + 真实表条数 | 现有 `player_bpz_return` 只给最终 f32；`bpz` 表项/法力项/继承项未闭合。逐项可验 `bpz` 公式并定位 `pog`/`stat14` 来源 | return |
| P0-15 | `Player.bpv`（`0x566fe0`） | 入参 `caster_ptr`、`target_ptr`、`ability_ptr`、`damage_type`；`base_character_bpv(double)`；`gcw_result(f32)`；每段表命中摘要（`pow` 等：`table_id, cond, status_ptr, bonus, bool_mult, gcv/gce/gcg/bmk 返回值`）；`result(double)` | 首发（Player caster）与荆棘（target=Player）共用核心缺口；只记录最终 `player_bpv_return` 无法闭合加法/乘法段与状态条件 | return（若事件量可控，可加按段采样开关） |
| P0-16 | `Character.bpv`（`0x698080`） | 入参 `caster_ptr`、`target_ptr`、`ability_ptr`、`damage_type`；`hp(long)`、`max_hp(double?)`、`hp_frac`、`attacker_15c(bool)`、各谓词 `bpg/bpi/bpk/bpq/bpf(bool)`、controller 字节 `+0x68/+0x6C/+0x6D/+0x6E`；每项 `baf_result(double)`；`result(double)` | 基类 8 项加和；谓词 `bpg/bpi/bpk/bpq` 与 HP 来源未闭合；是 `Player.bpv` 首段输入 | return |
| P0-17 | `Player.gcr`（`0x566a40`） | `player_ptr`、`ctx_ptr`、`target_ptr`、`result(double)`；逐 `por` 项 `{ability_ptr, half_angle, bonus, angle?, cond?, applied(bool)}`；可选 `por_count`/每项乘或加 | `Player.gcr` 完全未闭合；目前只能凭 `gcr_return` 对总乘法，不能验 `por` 条目/角度判定 | return（逐项可采样） |
| P0-18 | `Player.bov`（`0x56bfd0`）内部 | 入参 `player_ptr`、`base_damage(long)`、`scaling(f32 bits)`；`stat20`、`baf20_in(double)`、`baf20_out(double)`、`t20(int64)`、`stat3`、`baf3(double)`、`fwk(double)`、`fvh(int)`、`fwk_stat_index`、`sum(double)`、`result(long)` | `bov_return` 现有只给 `result` 与 `scaling`；`fwk` 依赖 `fvh` 0/1/2，`baf20` 先截后加；闭式复算需 `fwk` 与 stat 输入 | return；`fwk` 可另挂 `0x556bc0`/`fvh 0x54ff30` |
| P0-19 | `c.vm`（`0x49ff50`）内部 | `ctx_ptr`、`damage_type`、`bpu_result(double)`；`is_arcane(bool)`、`caster_is_player(bool)`、`msa_valid(bool)`、`gby22(f32)`、`baf28(double)`、`arc_term(double)`、`result(double)` | `vm_return` 只给最终 double；Arcane 项的 `gby(22)` 与 `baf(28)` 无法拆开 | return |
| P0-20 | 荆棘第二发全套 | ① `Player.fxd`（`0x557260`）return：`target_ptr`、`stat39`、`baf39(double)`、`result(long)`；② 第二发 `Character.bpu(target,0)` 结果（或 `bpu` 钩子带 `target/type/result`）与 `baf(48,stat48)`；③ `Character.boq`（`0x696cf0`）return `f32`（或 `crit2` 时由 `bpr` 事件带出）；④ 第二发 `Player.bpv`（target=Player, enemy, ability=null, Physical）— 现有 `player_bpv_return` 只有事件但无法与首发区分，建议加 `phase`/`is_thorns` 或 `ability=null && target is Player` 标记；⑤ 第二发 `bqa` 转发器入参与返回值；⑥ `crit2` 对应的 `Random.value` 事件 | 第二发当前只能靠额外 `bov(0,0.3)`/`bpv` 对间接观察，无法逐操作数对拍；需把 `fxd→bpu/baf48→bpv2→crit2/boq→Round→bqa2` 全部标出 | 各自 return；`bqa2` 在 `0xea80` 调用点 |
| P0-21 | `bqa` 转发器（`0xea80`）与三个实现入口（`0x698760/0x56c0a0/0x7de8d0`） | 入参：`target_ptr`、`target_kind(Character/Player/Enemy)`、`damage(int64)`、`crit(bool)`、`damage_type(int)`、`level(int)`、`is_direct(bool)`、`caster_ptr`、`ability_ptr`、`suppress_vfx(bool)`、`source`（哪个 wl 调用点/`wl_seq`/`phase`）；返回 `success(bool)`；可选内部扣血/护盾/免疫结果摘要 | 现有无 bqa 入参/返回事件；首发 `success` 只作用于 `msj` 与荆棘门，第二发 `bqa2` 的 success 被忽略；对拍需要两次 `bqa` 的实际入参（尤其是 `level`、`crit`、`damage`）与返回，以验证 `Math.Round→cvttsd2si` 与 `level` 回退 | 入口（调用前记录入参）与 return（记录 success） |
| P0-22 | `wl` 命中后回调/副作用调用门 | 在 wl 内记录：`msj` 是否加入（`success&&isDirect`）、death callback 是否触发（`target+0x128!=0 && target is Enemy && msa 有效 && vi 有效`）、`c.va` 调用（`crit&&success&&caster有效`）及参数、荆棘各门结果、`bqf/gdu/ged/c.ve` 是否调用及参数/`Enemy.cwf` 是否命中 | 区分「首发数值」与「命中后状态/处决/回调」；避免再把额外 `bov(0,0.3)`/`bpv` 对误算进 wl；验证 `va` 仅 `crit&&success`、`ve` 只在指定门等 | 各自调用点（轻量 bool/参数记录） |
| P0-23 | `wl_seq` 嵌套 | 改成线程局部**栈**：`wl_seq` 按嵌套深度保存；每个事件带完整路径（如 `[s1,s2]`）或 `parent_wl_seq`；内层返回恢复外层，不再清 0 | 现有单槽在嵌套 `wl`（如状态/反伤触发新 wl）会覆盖，导致子函数事件无法归属，`va/ve/ged` 回调可能再入 wl | hook 入口 push / 返回 pop |

### P0 逐条状态（2026-12-31，Probe `50ee43f`）

> 口径：**已覆盖**=请求字段/钩子在本版有可关联输出；**部分**=有相关字段但缺关键输入/时点；**未覆盖**=无输出。证据缩写：`OR`=`Core/ObservationRecorder.cs`、`AS`=`Core/ArchiveSession.cs`、`DR`=`Core/DamageRecorder.cs`、`NOT`=`Core/NativeOperandTrace.cs`、`OM`=`deskrawl-calc/engine/observation.mjs`；行号见 `docs/recon/observation-capability.md`。

| ID | 状态 | 证据 / 仍缺 |
|---|---|---|
| P0-1 | 未覆盖 | parent 快照未输出：`ParentCtx/ParentAbility` 只存内部 draft（`OR:138-139`）不序列化，无 `parent_ptr`/`parent.*`/`vf`。相邻新能力是自身 `ctx_raw_numbers`（`OR:123-149`，msp/msq/msr/mst/msu/msv/msw/msz/mta/mtb），不能替代 parent。 |
| P0-2 | 未覆盖 | 无 `c.vh` 钩子；无 `mtc_has/mtc_value/gbh`。`effect.base_damage/scaling_raw` 只是 wl 入口读值，不能替代 level 来源。 |
| P0-3 | 未覆盖 | 无 `Random.Range(float,float)` 抽样事件；消费端只能对最终值给 ±10% 区间。 |
| P0-4 | 未覆盖 | 无 `Random.value` 抽样事件；仅 `result.critical`。 |
| P0-5 | 未覆盖 | 无 `bpr/bli/bps` 事件或入参；仅暴击结果 `result.critical`。 |
| P0-6 | 未覆盖 | 无 `bli` 钩子；状态列表只在 wl 入口/before_call 快照（`OR:266-302`），非 `bpr` 调用时点。 |
| P0-7 | 未覆盖 | 无 `Player.bps` 事件。 |
| P0-8 | 未覆盖 | 无 `c.vq` 事件；`vn` 的 `baf5/msu/gdq` 不可见。 |
| P0-9 | 未覆盖 | 无 `Player.gdq` 事件。 |
| P0-10 | 未覆盖 | 无 `Player.gby` 事件；`bpy/bpz/vm` 结果也未在 observation 中逐项输出。 |
| P0-11 | 未覆盖 | 无 `Player.gcd` 事件/表项。 |
| P0-12 | 未覆盖 | 无 `Character.bpy` 事件/中间值；observation 不含 `bpy` 结果。 |
| P0-13 | 未覆盖 | 无 `StatusEffectController.blh` 事件；状态列表非调用时点。 |
| P0-14 | 未覆盖 | 无 `Player.bpz` 分段；observation 不含 `bpz` 结果。 |
| P0-15 | 未覆盖 | 无 `Player.bpv`/`gcw`/表命中事件；observation 不含 `player_bpv` 结果。 |
| P0-16 | 未覆盖 | 无 `Character.bpv` 谓词/HP 分段；actor 只有 health/mana 与 flags。 |
| P0-17 | 未覆盖 | 无 `Player.gcr` 事件/`por` 项。 |
| P0-18 | 部分 | `OR:451-475` 输出 `observed_scaling`、`base_damage` 与 `evidence.native_operand_trace.bov_scaling_inputs/bov_base_inputs`（仅入参 base/scaling）；缺 `fwk/fvh/stat20/stat3/baf20/result`，且主发/side 未分 phase 导致暴击时 `observed_scaling=null`。 |
| P0-19 | 未覆盖 | 无 `c.vm` 事件；`bpu/gby(22)/baf28` 不可见，observation 只给 `raw_damage_type`。 |
| P0-20 | 未覆盖 | 无 `fxd/bpu/bpv2/bqa2/crit2` 事件；`DR:114-120` 只钩 `Enemy.TakeDamage`，`Player.bqa` 无观测。 |
| P0-21 | 部分 | `DR:10-17,114-120,552` + `OR:531-605` 经 `Enemy.TakeDamage` 钩子得到 `amount/critical/damage_type/returned/target/caster/ability/is_direct/suppress`；缺 `level(d)`、`can_dodge(e)`、`flag_h`、调用来源 `phase`、`Player.bqa`/`Enemy.bqa` 两实现与 `bqa2`；`returned` 仅 `result != 0`。 |
| P0-22 | 未覆盖 | 无 `msj/va/ve/ged/gdu/bqf/cwf` 调用门/参数；仅有 `is_direct`/`critical`/`returned` 结果，不能判副作用。 |
| P0-23 | 未覆盖 | `NOT:73-74,341,364` 仍线程静态单槽；`evidence.native_operand_trace.wl_seq` 是单值；`binding.parent_hit_id` 是 DamageRecorder 帧的父子命中关系（`DR:198`），不是嵌套 wl 栈。 |

## 2. P1（闭合数值来源与谓词；可采样/按需）

| ID | 钩子/位置 | 字段 | 为什么 / 闭合项 |
|---|---|---|---|
| P1-1 | `Character.bof..bou` 虚属性 getter 族 / `Player` 覆写 | 对每个事件用到的 `stat(n)`：记录 `stat_index` 与 `value(double)`（或 `stat(n)` 的最终 double）；尤其 3,4,5,7,14,20,22,23,28,33,34,39,48,60,61,65 | 当前所有 `baf(n, stat(n))` 的 `stat` 值都未记录；没有它无法从原始状态复算 `bpu/bov/vm/vq/bpr/bpv/bpy/bpz`，只能事后反推。建议按 `stat_index` 过滤/采样 |
| P1-2 | `StatusEffectController` 状态列表（`+0x20`） | 每状态 `status_ptr`、`data_ptr`、`remaining(+0x18)`、`stacks(+0x34)`、`level(+0x38)`、`bonus(+0x3C)`、`data+0x21(bool)`、`data+0x60 behaviors`、每个 behavior 的类型/`+0x10 tag`/`+0x14 LeveledFloat`；在 `blh/bli/gcd/ve/ged` 调用点前记录 | `blh/bli` 的逐状态贡献、`gcd` 的 perStack、`ve` 的概率条件都需要；现有 snapshots 只有目标/玩家摘要，且仅在命中边界 |
| P1-3 | `AbilityData` | 当前 `aspect`：`ptr`、`Tags(@+0x28)`、`InheritsBuffsFrom(@+0x30)`、`wd(0/1/2)`；或至少 `ability_ptr` 对应 SO 名/id 映射（现有只有 source 字典） | `bpy` 的 wd 项、`bpz/gcu` 的继承、`bbg` 的 tag 匹配需要；当前 `wl_enter.ability_ptr` 只给指针，归档无全量映射 |
| P1-4 | `Player` 相关表 | `ppi(+0x3F0)`、`pqa(+0x480)`、`pql(+0x4D8)`、`pqm(+0x4E0)`、`pog(+0x330)`、`gcw` 的 `+0x3F8/+0x488`、`pow(+0x390)`、`por(+0x370)`、`pox(+0x398)`、`poz(+0x3A8)` 的**条目快照**（键/值/状态/tag/ability）及 `player+0x120`、`+0x330`、`+0x598` 等 | `bpz/gcw/bpv/gcr/gcd` 的表内容；当前只有 `Player.bpv` 哈希层缺口，无表项无法把总乘区归因 |
| P1-5 | `Character` 目标侧 | 每次目标循环：`target_ptr`、`[+0x10]` 有效位、`[+0x128]`（跳过/死亡标记）、`target.controller(+0x130)` 及其 `+0x68/+0x6C/+0x6D/+0x6E`、`target.bpf()`/`bpg/bpi/bpk/bpq` 结果、target 类型（Enemy/Player/Boss `+0x1D0`） | 目标 skip 分支、`Character.bpv` 8 项、`vn` 的 Enemy `+0x1D0` 分支、荆棘 target is Player 门；`wl_enter` 只有 list 指针，无元素快照 |
| P1-6 | `AttackScaling.bah` / `LeveledFloat` | `ability_ptr` 的 `AttackScaling` 原始 Base/PerLevel（或 `wl_enter.attack_scaling_hex` 的稳定解码结果）、`level`、`bah_result(f32 bits)` | 当前 `wl_enter.attack_scaling_hex` 是 40B 原始混淆值，需解码；若直接记录解码后的 base/perLevel 可减少对 ObscuredFloat 实现的依赖；`bah` 单测另需 f32 中间值 |
| P1-7 | `c.vb` / `vi` / `vj` | 在 `vn/vf/wl` 调用点记录结果或 `vb_ok`、`vi_is_player_valid`、`vj_is_enemy_valid`、`parent.msp`、`c.msp`、`parent.msa`/`msg` 与 `c` 的同对象 bool | 验证 forced/vf/msw 门；归档中无法从 ctx 判断 `vb`（parent 未记录） |
| P1-8 | `Enemy.cwf`（`0x7dea50`）/ `c.ve`（`0x49f620`） | 是否调用、概率阈值/随机值、目标/施法者/技能参数、返回值 | `ve` 概率细节与处决旁路；确认它不改 wl 两发数值，只产生后续状态/击杀 |
| P1-9 | `c.va`（`0x49f160`）/ `Player.ged`（`0x56cf60`）/ `Player.gdu`（`0x56d060`） / `Character.bqf`（`0x699130`） | 调用门条件与参数（不要求内部全量）；返回 void/忽略 | 验证 §2.6 调用门（`va: crit&&success`；`ged/ve: IsDirect && target Enemy ...`；`bqf: MoveStutter>0`；`gdu: vi有效 Player`）与 `bqa` 后事件归属 |

### P1 逐条状态（2026-12-31，Probe `50ee43f`）

| ID | 状态 | 证据 / 仍缺 |
|---|---|---|
| P1-1 | 未覆盖 | `OR:348` 的 `attributes` 恒 `{}`；无任何 stat getter/`stat(n)` 值输出。 |
| P1-2 | 部分 | `OR:266-302` 状态条目含 `instance_id/definition{type,name,archive_ref}/owner/applied_by/stacks/timing{remaining,total,tick_timer,tick_rate,expires_at}/behaviors/raw_fields{category,stackable,max_stacks,tick_base,tick_scale,instance_raw}`，在 wl 入口/before_call 采集；缺 `blh/bli/gcd/ve/ged` 调用时点、controller 字节、`data+0x21`、behavior 类型/tag/LeveledFloat。 |
| P1-3 | 部分 | `OR` 输出 `effect.ability_runtime_type/name` 与 `source.runtime_kind/type/name`（`531-605`），已满足“至少 ability_ptr 对应名/类型映射”的最低要求；缺 `Tags/InheritsBuffs/wd`、asset/path_id。 |
| P1-4 | 未覆盖 | 无 `ppi/pqa/pql/pqm/pog/gcw/pow/por/pox/poz` 表项快照。 |
| P1-5 | 部分 | `OR:304-352` 的 `actors[]` 有 target/caster/active player 的 health/mana/max、`EncounterType/IsEncounterBoss`、statuses；缺 `[+0x10]`、`[+0x128]`、controller `+0x68/+0x6C/+0x6D/+0x6E`、`bpf/bpg/bpi/bpk/bpq`、完整目标列表（只有主目标+caster+active player）。 |
| P1-6 | 部分 | `effect.scaling_raw.scaling_hex`、`observed_scaling`、`base_damage` 已输出；缺 Base/PerLevel 解码、`level`、`bah_result`，且暴击时 `observed_scaling=null`。 |
| P1-7 | 未覆盖 | 无 `c.vb/vi/vj` 结果或 parent `msp/msa/msg` 同对象 bool。 |
| P1-8 | 未覆盖 | 无 `Enemy.cwf`/`c.ve` 调用、阈值/随机值/参数/返回。 |
| P1-9 | 未覆盖 | 无 `c.va/Player.ged/Player.gdu/Character.bqf` 调用门或参数。 |

> **P2 说明**：原文没有 P2 编号条目。§3/§4/§5 的落地状态：位级保存仅 `scaling_raw.scaling_hex` 保留原始位，其余新增数值为十进制/数值字段；`phase`、`wl_seq_path`、`call_id`、嵌套栈未实现（只有 `binding.parent_hit_id` 与单值 `wl_seq`）；“不破坏 v0.3”已满足（observations 是独立 sidecar，旧 kind 未改）；§5 非目标不判覆盖。

## 3. 记录格式与工程约束建议

1. **位级保存浮点**：随机抽样、`bh`/`baf`/`stat`/`fwk` 等关键中间值，除十进制外给 IEEE-754 位模式（`f32 "0x3f99999a"`、`f64 "0x3ff..."`）。仅十进制会掩盖 f32 vs f64 的判别（例如 `0.3f` 与 `0.3`，`5/3f` 与 `5/3`）。现有 `result(double)` 可保留十进制，但新增 `bits` 字段。
2. **成对记录入口/返回**：对会抛异常或提前返回的函数（如 `bpu`、`bpy`、`bpz`、`gby`），在 return 钩子记录 `result=null/absent` + `threw=true`（如可行）或 `status=returned/threw`。至少记录入口 `this/target/ability`，否则异常路径无法关联。
3. **事件关联**：统一给每个事件 `wl_seq_path`（嵌套栈）与 `call_id`（同一 wl 内调用序，自增）或返回地址 `ret_addr`；随机事件若在 `wl` 内部，记录最近的 `wl_seq`。`Random.Range` 的调用方不只 wl，需按返回地址/上下文过滤，避免爆炸。
4. **thread 安全**：`wl_seq` 栈、调用序 `call_id`、采样计数均为线程局部；不要再用单槽 static。若同线程嵌套 wl，栈深度写入事件。
5. **不破坏 v0.3 读取器**：新 kind 加版本标记（如 `format=2`/`v=2` 或 `schema=deskrawl-probe/0.4`）；旧 kind 字段保持原语义/类型；新增 kind 不与现有 `player_bpv_return` 语义混淆（建议第二发 `bov`/`bpv` 加 `phase` 字段，或新 kind `thorns_*`）。
6. **性能**：P0 全开可能每条 wl 产生 ~20-40 条事件；给出 `record_children=off/summary/full` 三级：`summary` 只记最终值+关键分段，`full` 记逐状态/逐表项；采样开关可按 `wl_seq` 或调用点过滤。保留现有 `manifest.limitations` 的诚实声明（`cast_not_collected` 等仍成立）。
7. **快照一致性**：状态对象在 `return` 前可能已因 `bqa` 扣血/移除而改变；对 `bpv/bpy/blh` 的输入（target HP、controller 状态、`+0x128`）在**函数入口**做轻量快照，避免 return 时已变。`wl_enter` 现有字段也在函数入口读；新增 parent 快照同样在入口读并固定。

## 4. 建议的落地顺序与验收收益

1. **第一批（P0-1/2/3/4/5/6/7 + P0-23）**：`parent` 快照、`vh`、两个 Random、`bpr/bli/bps`、`wl_seq` 栈。收益：首发暴击概率与 `forced`、`msw`、`vf`、随机乘区、`vn` 全部可复算；能把 `vn_return.crit` 与 `bpr>Random.value` 对拍。
2. **第二批（P0-8..14、P0-17..19）**：`vq/gdq/gby/gcd`、`bpy/blh`、`bpz` 分段、`gcw`、`bov` 内部、`vm` 内部、`gcr`。收益：`player_bpv`/`bpy`/`bpz` 的乘区可逐段解释，`gcr_return` 与 `por` 可归因。
3. **第三批（P0-20..22 + P1）**：荆棘第二发全套 + `bqa` 入口/返回 + 回调门 + 谓词/状态/表快照。收益：第二发 `fxd→bpu/baf48→bpv2→crit2/boq→bqa2` 可逐操作数对拍；能验证「额外 `bov(0,0.3)+bpv` 对」来自 bqa/状态层而不是 wl 闭式。

**验收标准（v2 事件到内核）**：
- 给定一条 `wl_enter` 与其后同一 `wl_seq_path` 的 P0 事件，内核能按 `docs/specs/damage-effect-wl.md` §2 + `wl-children.md` 复算出：`bov_result`、`vm_result`、`vn.result/crit`、每个 `bpv/bpy/bpz/blh/gcr`、两次 `bqa` 的 `damage/crit/level` 参数、`msj`/`va`/`ve`/`ged`/`gdu` 调用门。
- 任一 P0 字段缺失时，验收报告必须明确标出受阻步骤（不可用“近似/猜测”填充）。
- 第二发事件用 `phase=thorns` 或 `thorns_*` kind 单列；核对额外 `bov(0,0.3)`/`bpv` 对不会被归入 `wl` 首发。
- `wl_seq_path` 在嵌套 wl 下非空且父路径正确；无嵌套时退化为原 `wl_seq`。

## 5. 反例/非目标（避免过度采集）

- 不要求记录全部 `stat(n)`；只需事件实际访问到的 `n`（可按 `stat_index` 过滤）；全量 dump 会带来成本与 `manifest` 漂移。
- 不要求恢复 SO 资产身份（`asset/path_id`）；可用 `ability_ptr` + 外部 so_dump 映射解决。
- 不要求采集位置/几何/冷却/施放（现有 `geometry=false/cast=false` 可保持）；这些不是 wl 数值闭式的输入。
- 不要求把回调内部（`va` handler、`cwf` 结算、`bqa` 内部减伤/护盾）等价于 wl；只记录调用门/参数/返回值以划清边界。
- 不修改 v0.3 字段语义；新字段/新 kind 以附加方式提供，使旧归档工具仍可读取。

---

## 6. 归档侧补充（由 trace-analyst 追加）

> 证据与逐项数字见 `docs/recon/child-findings.md`；全量脚本 `.audit/recon/child-analyze.mjs`（旧 `20261230T005322881Z` + 新 `20261230T005441804Z`，两份同 sha `A70FFE4A…`）。任务提到的 `20261229T232542399Z` 未落盘，若后续出现需重跑。以下按 **能直接回答哪个 P0 编号** 补字段/数据要求：

### 6.1 归档已能确认、探针需补的“最后一跳”

- **P0-3（Random.Range）优先级最高**：全量 `amount / (vn.result × pbpv.result × bpy.result × gcr) ∈ [0.9,1.1]`：旧 1130/1130（0.900325..1.099834，中位 0.997786），新 2505/2505（0.900169..1.099878，中位 1.001212）。这只能证明随机乘区范围，不能给逐击精确值；需按 `wl_seq/call_id` 返回 `min/max/result_f32_bits/result(double)`（f32 位模式必须记录，0.9f/1.1f 的 f32 边界本身会改变截断）。
- **P0-1（wl parent 快照）**：`mst` 在 3635 个 wl 中恒 0；`bov.scaling` 仍有 0.5/3.075/9/0.875/0.78/0.3 六档，且 `attack_scaling_hex` 同 hex 可对 0.5/0.3、9/0.3、3.075/0.3，说明 scaling 不在 `wl_enter` 单值里，需要 parent 的 `msp/msv/msw/msz/mta/msg/msa` 与 `bov` 内部 `fwk/fvh/stat20/stat3` 才能闭合。`msp=0/mta=1/msw=1/msv=1/msz=0` 全量常量，`vf` 未记录（需在 P0-1 同时输出 `vf` 及其判定输入）。
- **P0-8/9/10/11（vn 拆分）**：暴击 `m=vn.result/vn.input−1` 已精确归为 7 组，直接由 `archive × ability × MageFlameAura(before) × T42` 决定（2036/2036=100%）；`result=input×(1+m_obs)` 100% 逐位精确。候选分解 `m = stat5 + gdq(Strong +1.5) + gcd(T42 +0.96)`，`stat5 = f32(1.5+pmu5) + aura×1.4`。**无 aura 组全精确；4 个 aura 组观测 m 比 naive f32 和高 1 ULP**（例：旧 Basic aura m=4.930000305175781，候选 4.929999828338623），必须靠 `c.vq` 返回的 `baf5/msu/gdq` 与 `stat5` 原值、`gcd` 各表项来定序；在此之前回放用每组观测 m 常量可 100% 对拍。
- **P0-12/13（bpy）**：旧 1130/1130、新 2505/2505 满足 `bpy = 1 + tagStat + bpz`（double 精确）。Strong `tagStat=stat34=1.5200000554323196`（旧/新同）；Basic 旧 0、新 `f32(0.4)=0.4000000059604645`（新 3 条 Basic 均在 `SorcererTalent40`+`MageFlameAura` before 活跃；`stat33` 不在 manifest pools，属动态状态贡献）。本归档 `blh` 等价 1，`wd0/1/2`、`blh` 逐状态 `bbg` 仍需 P0-12/13 拆。
- **P0-14（bpz）**：旧 1130/1130、新 2505/2505 满足 `bpz = f32(clamp(mana/maxMana,0,1) × 0.5)`（误差 0），`maxMana=base100+pnk14(100)+pmy14(旧0/新20)`（200/220）。`player_bpz_return` 已可完全对拍；要拆 `gby(2)/pql/pqm/pog/stat14` 仍按 P0-14。
- **P0-15（pbpv/cbpv）**：`cbpv` 旧 10.81439995765686、新 11.114399939775467，与 `1+stat29+stat30+stat32` 一致且不随 Burn/目标变化；`pbpv` 旧 1130/1130、新 2505/2505 满足 **`pbpv = (cbpv + [target before 含 Burn ? f32(0.96) : 0]) × f32(1.6)`**（误差 0）：旧全 `17.303040190086364`；新 Burn=false `17.78304016862869`（14 条）、Burn=true `19.3190401571846`（2491 条）。**0.96 与 `SorcererTalent10:8`（0.12/pt×8）吻合，1.6 来源未知**，需 P0-15 逐段表命中（`gcw`/`pow`/`gcv/gce/gcg/bmk`）与 1.6 常量调用点（`Player.bpv` / `Character.bpv`）确认；`target Burn` 的谓词在归档只以状态名观测，需 P0-15/状态钩子给出 `bpg/bpi/bpk/bpq/bpf` 结果。
- **P0-17（gcr）**：本样本 `gcr_return` 恒 1.0，出现 ⇔ `wl_enter.is_direct=1`（旧 335、新 1098；0 例外）；`por` 逐项/角度/半角仍需 P0-17。
- **P0-18（bov）**：B1 与 B2 同隐藏 W 的区间检验 1399/1399 重叠；`floor(B1×0.3/s1)==B2` 1347、`ceil` 101、其他 0。需 `fwk/fvh/stat20/3/baf20` 与 `phase=main|side` 才能给出 W 与 scaling 选择；`bov_return` 现有字段只有 `result/scaling`。
- **P0-19（vm）**：旧 1130/1130、新 2505/2505 满足 `vm = 1 + elem×(1+[dt==3?pohEleBonus:.25:0]) + stat65 + [Belt3 before?f32(.35):0]`，`elem=dt==3?stat26:stat24`，`stat24/26/65=pmu+pmy`。`dt=2`（arcane）在本归档没有 nonDot 样本；`bpu/gby(22)/baf28` 内部仍需 P0-19。
- **P0-20/21/22（额外 `bov(0,0.3)+bpz/bpy` 与 B2 归属）**：新档 1399 暴击全部有 B2（`scaling=0.3`）且至少 1 对额外 ZY；非暴击 0；旧档（无 T5/T10/Burn）0。新 crit 中 `before 无 Burn` 7 条 → 额外 1 对，`before 有 Burn` 1392 条 → 额外 2 对。额外 2791 对的 `bpz/bpy` 值与 own pair **逐位相同 2791/2791**；B2 无第二条 damage（2505 nonDot = 2505 wl；161 条 DOT 全为 `source-5/Burn`、非暴击、dt1 fire、amount 319559..539375）。仅凭归档**不能**把每个 extra pair/B2 唯一归到 T5/T10 或某状态；需：
  - `bqa`（P0-21）入口/返回，带 `phase=main|thorns|side`、`wl_seq` 与 `caller`（区分 wl 内首发 vs 命中后回调）；
  - P0-22 的 `va`/`ged`/`gdu`/`bqf`/`c.ve` 调用门与状态施加顺序；`bov_return`/`player_bpv_return` 增加 `phase`（或 `side_seq`）字段，避免把 B2 当成首发 `B1`；
  - 额外 `player_bpz/bpy` 的入口参数（ability_ptr/caster/target）与调用栈/返回地址，确认它们是 `Character.bpy(ability)` 的重复调用（当前值相同但无入口参数）；
  - 状态列表钩子（P1-2）记录 `Burn` 施加/叠层、`SorcererTalent40`、`MageFlameAura` 的 before/after 时点；现有快照只在命中边界，7 条首暴击的 Burn 在 after 快照之后才出现。
- **P0-2/P0-4/P0-5/6/7**：`bpr/bli/bps`、`Random.value`、`vh`、`c.mtc/gbh` 均无事件，暴击概率/判定不可从归档验证；`can_crit=1` 全量，`suppress_vfx` 新档 619 条为 1（与 crit/direct 的关系需 P0-5/6/7 或返回值确认）。
- **P0-23（wl_seq）**：旧档有 6 条 `wl_seq=0` 的 `player_bpz/bpy` 预计算（ability `1C9D4C5F380`，bpz .5/bpy 1.5 等），不属于任何 wl；新档无此类链外 bpz/bpy（5304=2505+2791）。嵌套 `wl` 风险仍在，需线程局部栈与 `parent_wl_seq`。
- **P1-1/2/3/4/5/6**：`stat` 原值、状态列表、AbilityData tags、Player 表项、目标谓词、AttackScaling 解码是上述 1.6/0.96/aura 1 ULP、Basic stat33 动态 0.4、scaling 六档、B2 触发归属的最终闭合输入。

### 6.2 归档侧优先级与格式要求（补充 §3，不重复）

1. **优先级**：P0-3（随机乘区逐击值）> P0-1（parent+vf）> P0-8/9/10/11（vn 精确）> P0-12/13（bpy blh）> P0-15（1.6 与 0.96 来源）> P0-18/19（bov/vm 内部）> P0-20/21/22（额外 pair/B2 触发）> P0-23（嵌套）。其中 P0-3、P0-1、P0-8/9/10/11、P0-15 决定 `amount` 能否逐击复算，建议第一批务必开启。
2. **数值**：`vn` 的 `baf5/msu/gdq/gcd/stat5`、`bov` 的 `fwk/fvh/stat20/stat3`、`bpy` 的 `blh/wd/baf33/34/61`、`bpz` 的 `raw/clamped/pog/stat14`、`pbpv` 的 1.6 与 0.96 加项、`Random.Range` 的 f32 抽样值全部按 IEEE-754 **位级 f32/f64** 记录（`0x…`）；十进制保留可读值。
3. **关联**：所有新增事件带 `wl_seq_path`（栈）+`call_id`+`phase(main|side|thorns)`+`caller`；`player_bpv_return`/`bpy_return`/`player_bpz_return`/`bov_return` 的 side 事件必须有 phase，不能与首发混用；`bqa` 入口记录入参（target/damage/crit/dt/level/is_direct/caster/ability/suppress_vfx/source）、return 记录 success；`va/ged/gdu/cwf` 至少记 bool+参数。
4. **状态时点**：P1-2 的状态列表在 `bqa` 入口/返回与 `va/ged` 调用前后各采一次，至少含 `Burn` 的 instance_id/stack/remaining/applied_by；这能直接回答“7 条首暴击的 Burn 在 after 快照之后才出现”与额外 pair 数 1→2 的门。
5. **验收**：用本报告 §8 的 6 条归档回归作为 v2 验收下限（旧/新 100%）；新增字段后应让 `vn` aura 4 组、`pbpv` 的 1.6/0.96、`bov` 的 W 与 scaling 选择、额外 pair/B2 归属从“候选/分层”升级为“逐操作数复算”。不要把本报告 §5 的 B2 归因写成已证明的 T5/T10 结论，需探针闭环后再定。

> **受击层补充（spec-bqa，依据 `docs/specs/character-bqa.md`；bqa 本体已静态闭合，下列为打点验证/归属用）**：
> 1. **额外 `bov(0.3)+bpz/bpy` 归属**：bqa 三实现（`0x698760`/`0x56c0a0`/`0x7de8d0`）均不调用 `bov/bpv/bpy/bpz`，且 `crit` 在 bqa 内无分支；该对发生在 `wl` 的 `bqa` 返回之后。请在 `eo.nvt`（`eo` 静态字段区 `+0x148`）各订阅者、以及 `c.va`（`0x49f160`）→`eo.nvt` 链路上打点调用栈/返回地址与 `bov` 入参，确认是否在某订阅者内再次调用 `bpz/bpy`；`bkn`（`0x4e5b53`）只调 `bpy` 不足以构成对。
> 2. **受击层切面**（规格 §7）：`bqa_enter`（target、damage、crit、dt、level、isDirect、caster、ability、suppress、hpBefore、deadBefore、ctrl 0x68/0x6B）；分支 `immune`（`bpm`）、`dodge`（`baf(0x16)`→f32、`Random.value`、`bos()`、是否闪避）、`blg`、`vuln`（×1.3 后 long）、`blf`、`bqe`、`max1`、`bll`（`refDamage` 入/出、absorbed）、`hp`（old/new）；退出 `success`、`hpAfter`、`deadAfter`、`deathHandler`（none/bqb/bqc+bqp）。`bqa` 的 `success` 仅表示未被入口豁免（全吸收/免死/致死均为 true），实际掉血以 `hpBefore-hpAfter` 为准；`Player.bqa` 的 `eo.nwa`/`eo.nwd`（lost=`oldHP-newHP`）与 `eo.nvw`（caster 为 Enemy、`isDirect && success`、玩家未死；`ability` 为某 AbilityData 子类时透传否则 null）须一并记录。
> 3. **闪避随机**：仅 `isDirect && dodge>0` 时消费一次 `Random.value`（f32），并以 `bos > roll` 严格判定；不闪避时不抽样。`bll` 全吸收会置 `success=true`，故荆棘第二发不因全吸收而取消（首发仍触发）。
> 4. **表现层**（可低优先）：`bqr` 飘字（伤害字符串/暴击色）、`bqm` VFX（Player 0.5s 节流）、`bqp` 死亡清理、`bqc` 日志文本；不影响数值与 `success`。
> 5. **免死/处决**：`Enemy.bqb` 免死时 HP=1 且 `success=true`、`hpAfter=1`（实际掉血 oldHP-1），可用于对拍识别；`Enemy.cwf` 处决仍绕过 bqa 直接写 HP，需单独覆盖（U-019）。
