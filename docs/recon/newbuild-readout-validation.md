# 新构建实机归档验收记录（2026-12-31）

> 范围：新版探针在新构建 `ac597e35…` 下落盘的第一份实机归档（`20261231T032021032Z_Sorcerer-70`）的 `wl` 对拍验收与观测能力现状。
> 指针：归档目录 `C:\Program Files\Steam\steamapps\common\Deskrawl\BepInEx\config\DeskrawlProbe\20261231T032021032Z_Sorcerer-70`；复跑命令 `node tools/replay-wl.mjs`、`node tools/gen-data.mjs --self-check`；相关台账 U-038（已闭合）、U-024/U-034/U-035/U-037/U-039/U-043。

## 1. 结论

1. 新构建 `ac597e35…` 下实机归档已落盘：`events` 43 行（`damage` 41、`archive_start`/`archive_seal` 各 1）、`native-operands` 31 个 `wl_enter` 组、`observations` 41 行、`snapshots` 82 行，`manifest.counts` 的 `dropped*` 均为 0。
2. `tools/replay-wl.mjs` 按「一次 wl 调用 = 一组；每个 `vn_return` 轮次 = 一次命中 = 一条非 DOT 伤害事件」的新口径对拍：**31/31 组、41/41 轮全部通过**（`amount`/`crit`/`raw_damage_type`/`bqa` 返回值逐轮一致；隐含随机系数 `r` 全在 `[0.9f, 1.1f]`）。
3. 新档出现**单次 wl 多目标**（2 轮组 6 个、3 轮组 2 个，其余 23 组单轮）与 7 个 `is_direct=0` 组；旧工具「组与事件一一配对」的假设失效，已改为逐轮配对（旧档单轮/组自动兼容）。
4. `tools/gen-data.mjs --self-check` 在修复构建指纹大小写比对（Probe 写大写十六进制、`sha256Hex` 返回小写）后判为 `[current]`：wl 组 31（命中轮 41）↔ 非 DOT 事件 41，`raw_damage_type` 41/41 一致；SO 数值归属 31 组全部 `override`（`SorcererSetRune3_Effect3` 覆盖 `SorcererStrongAttack3`，有效等级 22），`owner 数值一致=31`。
5. `observations.jsonl` 已随新档产生（`deskrawl-observation/1.0`，41 行）：34 行 `binding.kind=direct_effect`（带 `effect_instance_id` 与 `native_operand_trace` 证据）、7 行 `binding.kind=unknown`；`completeness.status=partial`（缺 `health.max`/`mana.max`、`attributes`、`is_elite` 等，见 §4）。它是命中级观测，不替代子函数级算子记录，仍是 U-024 的补记请求范围。

## 2. 新档结构（真源：归档 `manifest.json` / `events.jsonl` / `native-operands.jsonl`）

- 构建：`manifest.game.assembly_sha256 = AC597E3569650FB4C7F5A00DCDD78C92FEEFE3C66BACEC8981326FC60C24CD2B`，与当前 `GameAssembly.dll` 一致；`version`/`patch` 为 `null`（以 SHA 为准）。Probe 日志（`probe.log` 2026-12-31T03:19:09Z）显示 `native observation requested; hooks=9; error=none` / `plugin loaded`（非 `NOT READY`），HP 字段按新名 `<nku>/<nkv>/<nkx>`（偏移 `0x118/0x120/0x130`）。
- 场景：Sorcerer-70，`SorcererSetRune3` 6 件套（6 个部件均 Lv6），`SorcererStrongAttack3`（`AbilityData` 67496，lightning）；目标为 `TreasureVolcanoShellback`（33 个目标 actor），源 `source-5` 共 31 组。
- 算子记录（`native-operands.jsonl` 总 325 行）：`wl_enter` 31、`bov_return` 31、`vm_return` 31、`vn_return` 41、`character_bpv_return` 41、`player_bpv_return` 41、`gcr_return` 34、`player_bpz_return` 50、`bpy_return` 50。
- 命中结构：`wl_seq` 5/91/194/209/253/268 各 2 轮；173/283 各 3 轮；其余 23 组 1 轮。7 个 `is_direct=0` 组（`wl_seq` 65/135/143/233/241/335/343）无 `gcr_return`，每组 8 条记录（`wl_enter`→`bov`→`vm`→`vn`→`character_bpv`→`player_bpv`→`player_bpz`→`bpy`）。`wl_seq=0` 的 `player_bpz_return`/`bpy_return` 各 9 条是 wl 之外调用，不入 `wl` 对拍。
- 事件：41 条 `damage` 均 `is_dot=false`，`crit=true` 28 / `false` 13；41 轮 `vn_return` 按全局顺序与 41 条事件按出现顺序一致（多轮组内按 `target_ptr` 顺序）。

## 3. 对拍结果（复跑命令与口径）

- 命令：`node tools/replay-wl.mjs`（默认扫 `BepInEx/config/DeskrawlProbe`，当前仅此一份归档）；`--archive 20261231T032021032Z_Sorcerer-70 --verbose` 可看逐组明细。
- 结果：`wl 组 31（回放 31，共 41 轮命中），非 DOT 伤害事件 41；通过 31 组，失败 0 组`；分量：`base 31/31`、`vm.type 31/31`、`vn.input 41/41`、`vn.flags 41/41`、`player_bpv 41/41`、`bpy 41/41`、`gcr 调用 31/31`、`gcr 参数 34/34`、`r∈[0.9f,1.1f] 41/41`、`Math.Round amount 41/41`、`crit 41/41`、`damageType 41/41`、`bqa 41/41`；记录消耗：`player_bpv`/`bpy`/`vn`/`character_bpv` 各 41、`gcr` 34、`bov`/`vm` 各 31，剩余 0。
- 随机系数 `r`：min 0.908616、q1 0.961251、中位 1.012637、q3 1.052049、max 1.095042（41 个样本）。
- 口径实现：`wl_seq` 相同的记录为一组；组内每个 `vn_return` 轮次对应一条事件（全局顺序对齐）；`bov`/`vm` 组级各一条，`vn`/`character_bpv`/`player_bpv`/`player_bpz`/`bpy`/`gcr` 逐轮取用；组级 `gcr` 应有轮数 = `is_direct` 命中轮数（本档 34 = 41 − 7），`player_bpz` 不计入 wl 数值乘区。
- 数据层：`node tools/gen-data.mjs --self-check` → 构建匹配=是 `[current]`；`wl 组=31（命中轮=41）, 非 DOT damage 事件=41, DOT=0, 配对组=31, 配对轮=41`；`raw_damage_type` 一致 41/41；`owner 数值一致=31, 不一致=0`；`AbilityData` 直接命中 0 组（角色等级 70 不是能力等级）→ 有效等级 22（`SorcererStrongAttack3` base 10 + 符文授予 12）命中 24 组 AbilityData 候选，但实际执行者为 6pc 套装覆盖 `SorcererSetRune3_Effect3@5760`（31 组 override，recorded 3.075 共 24 组、0.5 共 7 组）。

## 4. `observations.jsonl` 现状（41 行，`contract=deskrawl-observation/1.0`）

- 每行：`hit_id`、`archive_id`、`captured`（`game_time`/`wall_time`/`frame`/`qpc`）、`binding`、`result`（`amount`/`critical`/`is_dot`/`raw_damage_type`/`damage_type`/`returned`）、`source`（`runtime_kind/runtime_type/runtime_name/actor_id`）、`actors`（attacker/caster/target）、`state`（`capture_point=effect_call`、`linked_at`、actors 的 `resources/flags/statuses`）、`build`、`effect`、`evidence`（含 `native_operand_trace`）、`completeness`、`seq`。
- 绑定：`direct_effect` 34 行（与 `gcr_return` 34 次一致），`unknown` 7 行（对应 7 个 `is_direct=0` 组）；`events.jsonl` 不含 observation 绑定字段，事件侧关联以 `observations.jsonl` 的 `effect_instance_id`/`evidence.native_operand_trace` 为准。
- 完整度：`partial`，缺失项按 `completeness.missing` 列出——`health.max`/`mana.max`（`max_resource_not_collected`）、`actors[*].attributes`（`attributes_not_collected_in_observation`，需另读 `build`）、`is_elite`（`encounter_type_not_collected`）。
- 缺口不变：子函数级入参/中间值/随机抽样仍不在 `observations` 中（见 `docs/recon/observation-capability.md`、`docs/requests/probe-readout-v2.md`）；`docs/03` 的 U-024 保持 open，U-034（暴击后额外 `bpl(0.3)`/`Z/Y` 对）在本档是否出现未纳入本轮 `wl` 对拍（新档 `native-operands` 无 `bpl`/`bqo`/`bqn` 钩子记录）。

## 5. 本次验收覆盖与未覆盖

- 已覆盖：新构建下 `wl` 首发算术链（`bov/vm/vn/player_bpv/bpy/gcr` + `Math.Round` + `bqa` 返回值）逐轮实机一致；多目标 fan-out（旧档缺失的样本类型）已出现并通过对拍；新 SO 下数据生成物与实机 `bov.scaling` 归属一致（`--self-check` 判 `current`）。
- 未覆盖（新机制样本仍缺）：`Mastery`（U-035）、`DivineRing4`（U-036）、Hydra 状态组（U-037）、`ConditionalDamage.Multiplicative`（U-040）与新效果类（U-041）在本档均未出现；DOT（本档 `DOT=0`，U-022）；SHF>0（U-017）；新构建下的 `children.js` 子函数逐操作数对拍与受击链 `bqa.js`（规格已闭，实现待落；`kernel/src` 符号/字段偏移跟改仍归 U-039/U-043）。
- 下一步：以本档为回归基线；补采包含新机制与 DOT 的新构建归档；继续按 `docs/specs/character-bqa.md` 落 `kernel/src/damage/bqa.js`，并在 U-024 补记到位后把 `children` 接进真实归档。
