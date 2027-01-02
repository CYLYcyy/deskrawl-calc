# bqa 受击层对拍（2026-12-31 实机归档）

归档：`20261231T032021032Z_Sorcerer-70`。本报告记录 `events.jsonl` 非 DOT 命中在 `Character.bqa`（内核旧名 bqa）上的可复现实跑结果；配对以归档快照和 observations 为准，不使用内核生成的目标状态。脚本：`tools/replay-wl.mjs`（仅新增 `bqa` hook，默认行为不变）、`tools/replay-bqa.mjs`。

## 实跑命令与结论

```powershell
node tools/replay-wl.mjs --archive 20261231T032021032Z_Sorcerer-70
node tools/replay-bqa.mjs --archive 20261231T032021032Z_Sorcerer-70 --verbose
```

- wl 基线：31/31 组、41 轮命中通过；分量 base 31/31、vm.type 31/31、vn.input 41/41、vn.flags 41/41、player_bpv 41/41、bpy 41/41、gcr 调用 31/31、gcr 参数 34/34；终值 amount/crit/damageType 41/41。
- bqa 实跑：**41 条 = 通过 33、未决 8、失败 0**。
  - 通过 33 条：直接命中 26、非直接命中 7；33 条全部为致死命中（回放 HP=0、`dead=true`、replay 返回 true），与 `events.returned=true` 及 after 快照 HP=0 一致。
  - 未决 8 条：seq 9、13、23、25、29、71、75、77（call 5、7、12、13、15、36、38、39；wl_seq 38、56、91、108、126、283、313、324）；全部 `returned=false`、`is_direct=true`、`can_dodge=true`。归档只有 `can_dodge` 形参，没有目标 `stat(22)` 闪避率与 `Random.value`，中性回放会返回 true，故显式记未决，不伪装成通过或失败。
  - 失败 0 条。

## 配对规则

1. 事件取 `events.jsonl` 中 `kind=damage` 且非 DOT 的 41 条，按 `seq` 升序；与 native-operands `wl_enter` 展开的 41 轮按顺序一一对应。
2. `snapshot_before_id` / `snapshot_after_id` 取快照；目标读数按 `readings[actor_id].health`。before/after 快照、目标读数均 41/41。
3. observation 以 `result.amount + result.critical + result.raw_damage_type + actors.target_ids` 唯一匹配，41/41 唯一；不拿 observation 的 HP 覆盖快照读数。
4. `hp_delta` 与 before-after 的 HP 差一致 41/41；`returned` 与 HP 变化一致（false 则 HP 不变、true 则 HP 下降）41/41。
5. `native_operand_trace.wl_seq` 41/41 可得；目标状态名 41/41 可得；目标 `flags` 31/41 可得（10 条 observation 的 `state.actors` 只有 attacker，没有 target 条目，见缺口）。

## bqa 调用口径

- 输入命中值来自 `replay-wl.mjs` 已核对的 wl 输出：`damage`、`crit`、`raw_damage_type`、`isDirect`、`level`。
- 目标 HP 取 before 快照；`controller.vulnerable` 由快照目标状态名 `Vulnerable` 映射（3 条）；`controller.immune=false`。
- 目标属性未归档，中性假设：除 `stat(7)=before HP`（仅用于非致死 `hpRatioCallback` 的 maxHp 代理）外，`stat(*)` 一律 0；`linkedCharacter={dead:false}`；`blv/blu` identity、`bma` 无吸收、`boa=false`。这些是明示假设，不是归档值；确切分支见 `tools/replay-bqa.mjs` 的 `makeTargetAndRt`。
- 33 条通过是**流程/结果（致死与 HP 归 0）通过**，不是伤害数值对拍通过：目标减伤、暴击减免、最大生命等均未归档。当前 33 条全为致死，无法区分非致死扣血分支。

## 缺口（需要新探针或新字段）

1. `state.actors[target].attributes` 当前全为空对象（41/41）：目标防御 `stat8/9/49/51/52/53/54/55/60`、闪避 `stat22`、maxHp 未记录，bqa 的 `bqt`/`bpi`/闪避率只能中性假设。
2. `events.can_dodge` 只是形参，无闪避掷骰：8 条 `returned=false` 需要目标 `stat22` 与 `Random.value`。
3. 状态行为层未闭合：`StaticElectricity`（目标状态 8 条，`DamageAmplificationBehavior` +10% 闪电伤害）与 `Vulnerable`（3 条）之外的状态效果尚未接入 `blu/bma`；`blv`（易伤）只按状态名映射了 `Vulnerable`。
4. `Enemy.bqq` 的 `linkedCharacter` 未记录；由 33 条观测 lethal 后 HP=0 推断 `dead=false`，若未来出现非致死/免死分支需实记。
5. 命中等级未入归档，沿用 `manifest.build.level=70`；当前目标 stat=0 时不影响输出，补齐防御后需按读点核对。
6. `state.actors[target].resources.health.max` 为 null（41/41）；非致死分支的 `hpRatioCallback` 无法验证。
7. 10/41 observation 缺目标 actor/flags（见上）；这 10 条仍可通过快照 BP 与 observations 结果匹配，目标 `flags` 仅作 bqa 外部参考，未用于分支。

## 可信度边界与下一步

- 可确认：bqa 调度与致死路径（`bqp → bqb/bqt/... → bqq → bre`）、`Vulnerable` 入口映射、HP 归零与 returned 语义，在当前归档的 33 条观测上不反例。
- 不可确认：精确受击伤害、闪避触发、非致死比例、任何依赖目标属性或状态行为层（`blv/blu/bma/bnz`）的数值分支。
- 最小补探针优先级：目标属性（至少 stat22/8/9/49/51-55/60 与 maxHp）及 `Random.value` > 状态行为层实际出口（`blu/bma` 参数与返回）> `linkedCharacter` > 命中等级。

原始 JSON 汇总在 `.audit/recon/replay-bqa.json`（不入库）；复跑以脚本输出为准。相关单测 `node --test tests/bqa.test.js tests/wl.test.js tests/children.test.js tests/math.test.js` 108/108 通过。
