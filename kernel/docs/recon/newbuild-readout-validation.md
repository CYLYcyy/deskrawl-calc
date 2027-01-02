# 新构建实机归档验收记录（2026-12-31）

> 范围：新版探针在新构建 `ac597e35…` 下落盘的第一份实机归档（`20261231T032021032Z_Sorcerer-70`）的 `wl` 对拍验收与观测能力现状。
> 指针：归档目录 `C:\Program Files\Steam\steamapps\common\Deskrawl\BepInEx\config\DeskrawlProbe\20261231T032021032Z_Sorcerer-70`；复跑命令 `node tools/replay-wl.mjs`、`node tools/gen-data.mjs --self-check`；相关台账 U-038（已闭合）、U-024/U-034/U-035/U-037/U-039/U-043。
>
> 2026-12-31 追加（§6–§10）：同日另两档 `20261231T065054169Z_Sorcerer-70`、`20261231T070452310Z_Sorcerer-70` 的配对审计与 HP 精度处理。§1–§5 仍专指第一档 032021。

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

## 6. 三档配对审计（2026-12-31 追加）

三档的 `manifest.game.assembly_sha256` 均为 `AC597E3569650FB4C7F5A00DCDD78C92FEEFE3C66BACEC8981326FC60C24CD2B`，插件版本均为 `0.1.0`。差别在场景：032021 无 `SorcererTalent5/15`、33 个目标、41 条伤害；065054 有 `SorcererTalent5/15`、单目标 `actor-1`、183 条 wl 伤害 + 14 条 `Burn` DOT；070452 同样有 `Talent5/15`、9 个目标、11 条伤害（全部 `is_direct=1`，9 crit 全致死、2 noncrit 均未致死）。

命令（三档一次跑完）：

```text
node tools/replay-wl.mjs --archive 20261231T032021032Z_Sorcerer-70 --archive 20261231T065054169Z_Sorcerer-70 --archive 20261231T070452310Z_Sorcerer-70
node tools/replay-bqa.mjs --archive 20261231T032021032Z_Sorcerer-70 --archive 20261231T065054169Z_Sorcerer-70 --archive 20261231T070452310Z_Sorcerer-70
```

| 归档 | 非 DOT 事件（crit/noncrit） | wl 组/轮 | 多目标组 | 主 pair 的 extra `(bpz,bpy)` 对 | B2 `bov(0.3)` | `replay-wl` | `replay-bqa`（exact + 1-ULP） | 未决/失败 |
|---|---:|---:|---:|---:|---:|---|---|---|
| 032021 | 41（28/13） | 31/41 | 8（2 轮 6 组、3 轮 2 组） | 0 | 0 | 31/31 组，41/41 轮 | 33（33+0；direct 26 / non-direct 7） | 8 / 0 |
| 065054 | 183（112/71；另 14 DOT） | 183/183 | 0 | 223（112 组） | 112 | 183/183 组，183/183 轮 | 183（134+49；direct 84 / non-direct 99） | 0 / 0 |
| 070452 | 11（9/2） | 8/11 | 3（均 2 轮） | 0 | 0 | 8/8 组，11/11 轮 | 11（11+0；direct 11） | 0 / 0 |

三档的 `vn.input`、`vn.flags`、`player_bpv`、`bpy`、`Math.Round(amount)`、`crit`、`damageType` 以及传给 `bqa` 的值全部逐轮一致；`r∈[0.9f,1.1f]` 也全过。032021 的 8 条未决仍是 `returned=false` 且缺目标 `stat(22)`/`Random.value`（`can_dodge` 只是形参，不能当随机结果），本档没有新增未决。

### 6.1 配对规则：什么是「主闭式」、什么是「旁路」

- **每个目标轮次的主闭式**固定为 `vn → character_bpv → player_bpv → player_bpz → bpy → [gcr]`；`gcr` 只在 `is_direct` 的玩家出手轮次出现。`bov`（B1）与 `vm` 是组级记录，位于首个 `vn` 之前。主闭式只取每组每轮的第一组 `(player_bpz,bpy)`。
- `character_bpv_return` 没有进入 wl 数值回调，工具只核对「每轮恰好 1 条 + 顺序」；目标指针与目标读数由 `vn_return`、`player_bpv_return`、`gcr_return` 的回调逐轮核对（三档均全过）。`player_bpz` 同样只做记录与同值校验，不作为 wl 数值输入。
- **extra pair** 是主 pair 之后、同轮结束前的额外 `(player_bpz,bpy)`。065054 的 crit 组全部出现：62 个 non-direct 组为 `...Z Y Z Y Z Y B`，49 个 direct 组为 `...Z Y G Z Y Z Y B`，1 个 direct 组为 `...Z Y G Z Y B`。223/223 个 extra 的 `player_bpz` 与 `bpy` 都与该轮主 pair **逐位相同**；它们不增加 `vn`/事件数，也不改变 `amount`。
- **B2** 是组尾第二个 `bov_return`，`scaling=0.3`（f32=0.30000001192092896），不是 B1，不喂给 `wl`；065054 共 112 条，只出现在 crit 组。032021 与 070452 均无 extra、无 B2。
- 「记录余量」因此要分三类记：**主闭式**、**已证明同值重复的嵌套旁路**、**组外 `wl_seq=0` 记录**。把 223 个 extra bpy 直接算进 `bpy.length===rounds` 会误报 112 个 crit 组失败；把它们当缺失记录丢弃又会丢掉 U-034 的证据。现在的工具对三类分别计数，旁路逐位校验失败会 fail，不再混入主序列。

记录账：065054 的 `player_bpz/bpy` 各 408 = 183 主 pair + 223 extra + 2 条组外；`bov` 295 = 183 B1 + 112 B2；`character_bpv/player_bpv` 各 197 = 183 wl 轮 + 14 DOT。032021 的 50 = 41 主 pair + 9 组外；070452 的 13 = 11 主 pair + 2 组外。三档 `wl` 组内未出现无主的剩余 bpy/bpv/gcr/vn。

### 6.2 B1/B2 的隐藏 W

对 065054 的 112 个 B2 逐组做区间检验：`B1 = floor(W × s1)`、`B2 = floor(W × f32(0.3))`，由每条记录反推 `W ∈ [result/s, (result+1)/s)`，两区间必须相交。112/112 相交；`B2.scaling` 112/112 等于 f32(0.3)。例如 `wl_seq=5`：B1=`16969 @ 3.075`，B2=`1655 @ 0.3`，两个 W 区间重叠在约 5518.4–5518.7。该结果与先前新构建归档的 1399/1399 结论方向一致，但本批只在 065054 有条件观测到 B2，不能外推为「所有 crit 必有 B2」。

070452 的 6 个 crit 组（9 条 crit 事件）全部致死且均无 B2/extra；032021 的 24 个 crit 组也没有（该档无 T5/T15）。因此 B2/extra 至少不只是「crit」或「T5/T15」单独决定：065054 的 112 个 crit 全部未致死且全部有，070452 的 crit 全部致死且全部无；此外目标数、Burn 状态、血量量级与场景也不同。**是否由死亡/受击后置触发截断，或由 Burn/装备状态组合触发，现有三档不能唯一归因**；U-034 保持 open，本报告只把「已出现的嵌套记录」从其主对分离并验证同值。

### 6.3 bpz/bpy 数值核对

三档所有主 pair 的 `player_bpy - player_bpz` 均恰为 `3.000000014901161`（032021 41/41、065054 183/183、070452 11/11 个主 pair）；extra pair 的 `bpz`/`bpy` 与主对逐位相同。该常数是否随装备/属性变化，归档本身不能单独确定；`replay-wl` 只把它作为诊断量，不把 `bpy-bpz` 写死为通用公式。`bpz` 不进入 `wl` 主数值乘区，`bpy` 是主闭式的末级乘数之一。

## 7. HP 精度：1e17 目标上的 `JSON.parse → Number` 量化

065054 的目标 `actor-1` HP 为 `1e17` 量级，超过 binary64 的精确整数范围 `2^53`。**原始 JSON 文本里的 HP 是精确整数，归档并没有丢位**：用原始行正则取整数（不经过 `JSON.parse`）转 BigInt 后，183/183 满足 `before - amount == after`，183/183 满足 `before - after == hp_delta`，没有一条整数算术失配。丢精度发生在读取端把 18 位整数交给 JS `Number`：183/183 个原始 HP 都不能被 binary64 精确表示，`JSON.parse` 后即邻域舍入。

典型例（seq=11）：原始文本 `before=99999999759179576`、`amount=48665525`、`after=99999999710514051`；整数减法 `99999999759179576 - 48665525 = 99999999710514051` 精确成立，`before-after = hp_delta = 48665525`。`JSON.parse` 之后三个数分别显示为 `before=99999999759179580`、`after=99999999710514050`（`before-amount` 显示为 `99999999710514060`）；这些是 `Number` 邻域值，不是归档原文。`kernel/src/damage/bqa.js` 的减血仍是普通 double 减法；**根因是读取侧的 int64→Number 表示损失，不是 bqa 算术错，也不是 JSON 文件写坏了**。

本档量化证据（`.audit/recon/task37-rawhp.mjs`，输出 `task37-rawhp-065054.json`）：

- 原始整数：`before-amount=after` 183/183；`before-after=hp_delta` 183/183；`hp_delta=amount` 183/183。归档侧算术全闭合。
- `JSON.parse` 后旧 `replay-bqa` 的严格 `replayHpAfter === hpAfter` 口径：183 条中 134 通过、49 失败；49 条在 double 值上差 ±1 ULP（25 条 +16、24 条 -16），无其它差异。
- 同一批 `hp_delta` 与 `before-after` 用 `Number` 算时：11 条精确、172 条在 1 ULP 内（差 -15..+15）；这是把两条已舍入的 Number 再相减的次生误差；原始整数下是 183/183 精确。
- 快照前后配对：183/183 找到 before/after，`before.stage=before`、`after.stage=after` 且文件顺序 before 在 after 前；41/41（032021）、11/11（070452）同样全过。`events.snapshot_before_id/snapshot_after_id` 的关联不依赖 HP 数值大小。
- 032021 命中前 HP 为 71,975 或 719,759，070452 为 3,958,678（初值）/ 926,492 / 800,111，均远低于 2^53；这两档原始整数与 `JSON.parse` 后的 Number 相同，032021 的 33 条 pass 与 070452 的 11 条 pass 全部 exact，没有 ULP 依赖。

处理口径（`tools/replay-bqa.mjs`）：

1. **exact**：`replayHpAfter === hpAfter`。总是通过的首选口径，报告中单列。
2. **1-ULP**：仅当 HP 量级 > 2^53 时，允许 `|replayHpAfter - hpAfter| <= ULP(maxHP)`；当前等于 16。这是 **replay 侧 Number 口径的容差**，只有在这条窄条件下才记为 `passWithinDoubleUlp`，不混入 exact；量级 ≤2^53 时仍严格相等。默认把它计为 pass，但 JSON/文本分别给出 `passExact` 与 `passWithinDoubleUlp`。
3. **严格复现**：`--strict-hp` 禁用容差。对 065054 得 134 pass / 49 fail / 0 unresolved（退出码 1），与旧工具失败数一致；对 032021、070452 不改变通过数。因此「默认 183/183」应读作 **183 = 134 exact + 49 与快照 1 ULP 差**，不能读成 183 条逐位相等。
4. **精确整数方案**：若要把 065054 做到 183/183 逐位精确，应在 replay/test 读取层对 `health`、`hp_delta`、`amount` 等整数字段用原始文本 + BigInt 解析，再以整数比较 HP；不需要改归档写入协议。把内核 HP 全面改成 BigInt 会牵动 `bqa`/`bcg` 的 double 入参与 HP 比例回调，本任务不改内核也不建议为这一档直接改类型。本次 `node --test tests/` 166/166 通过；不改变内核与既有测试。

## 8. 异常、边界与缺口

- **组外记录**：032021 有 9 对 `player_bpz/bpy` 的 `wl_seq=0`（18 条），其中 3 对 ability_ptr 与 wl 同为 `2074EC98380`；065054 有 2 对组外 bpz/bpy（ability 为 `1FFCF389A80`/`1FFF98F8540`，同时有 14 对 DOT 的 `character_bpv/player_bpv`）；070452 有 2 对（同 065054 的两个 ability）。它们按工具口径不计入 wl 组；若按「所有 bpy 都算 wl」会虚假多出记录。工具在 summary 的 `wl_seq=0` 与 `outside` 中单独列出。
- **070452 无 B2/extra 的 crit 样本**：说明 B2/extra 的出现条件不能仅由 `crit`、`T5/T15` 或「单/多目标」判定；死亡、Burn、目标属性等混淆未分离，留待受击后置/状态层证据（U-034）。
- **extra pair 的归属**：当前只按组内 `seq` 相对位置归属到最近一轮，再要求值与主对逐位相同；extra 记录没有 target_ptr，若未来出现「多目标 + extra」组合，单凭现有字段无法证明 extra 属于哪个目标，工具只能给出值匹配与序关系，不能证明调用挂载点。
- **目标属性仍缺**：`state.actors[target].attributes` 未采集；032021 的 8 条未决正是受击闪避需要 `stat(22)` 与随机抽样。065054 的 183 条能过，是在「目标未记录属性=0、maxHP=命中前 HP」的中性假设下；不是目标属性已齐。
- **B2 的独立语义未闭合**：已验证 B2 与 B1 共享隐藏 W 区间且不改变 `amount`，但 B2 是否对应后续独立伤害/受击触发、为何只在部分 crit 出现，现有归档没有调用点/结果字段可判定；不把它写进 wl 主闭式。
- **精度工具的适用范围**：1-ULP 条款只针对 binary64 量级 >2^53；不应放宽到低血量。`hp_delta` vs 快照差值的 1-ULP 判定按快照 HP 量级（>2^53）启用，不是按 `hp_delta` 的小数值启用。当前归档的 `hp_delta` 与 amount 仍为逐位相等 183/183，`hp_delta` vs 快照差值的 1-ULP 是 Number 读取后的次生误差层。
- **三档仍是同一构建、同一角色的场景切片**：没有覆盖其它角色/技能、SHF>0、DOT 主链、状态行为、多职业或真正多线程交错；本次只覆盖 Sorcerer StrongAttack3 的 wl / bqa 层。

## 9. 可复跑脚本与原始输出

- `tools/replay-wl.mjs`：新增 `partitionGroup`/`sameHiddenWindow`，主 pair / extra / B2 分层；summary 增 `nested`；`--verbose` 可查看逐组。
- `tools/replay-bqa.mjs`：新增 `--strict-hp`、`passExact`/`passWithinDoubleUlp`、`snapshotPairOrder`、`hpDeltaWithinDoubleUlp`；`--json` 给机器可读摘要。
- `.audit/recon/task37-diagnose.mjs`：直接输出三档 patterns / extra / B2 / bpy-bpz / outside / kind 计数；结果存 `.audit/recon/task37-diagnose.out.txt`。
- `.audit/recon/task37-rawhp.mjs`：用原始 JSON 文本 + BigInt 对比 `JSON.parse → Number`，证明归档原文精确、表示损失在读取侧；结果存 `.audit/recon/task37-rawhp-065054.json`。
- `.audit/recon/task37-bqa.json`（三档默认）、`.audit/recon/task37-bqa-strict.json`（065054 严格 HP）为对应 JSON 输出；`.audit/recon/task37-hp.mjs` 为早期的 1e17 Number 口径核对脚本。

## 10. 结论落点

主闭式在三档都逐轮闭合（31/31 组 41 轮、183/183 组 183 轮、8/8 组 11 轮）；223 个 extra pair 已用「同主对逐位相同」归入嵌套旁路而不是主乘区或记录丢失；B2 与 B1 的隐藏 W 区间 112/112 相交。HP 的 49 条旧失败是归档精确整数经 `JSON.parse → Number` 在 1e17 量级舍入后的 1-ULP 差，已用可审计的 `134 exact + 49 within-1-ULP` 口径表达，并保留 `--strict-hp` 的 49 fails 复现；原始文本 + BigInt 验证归档侧 183/183 精确。070452 的 crit 全部致死且无 B2/extra，是反对「crit 必然触发 B2」的反例；U-034 仍 open，尚不能把 B2/extra 归因写死。
