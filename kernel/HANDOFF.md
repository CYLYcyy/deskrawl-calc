# 交接 · 2026-12-31（第一目标启动：周期化推进）

> 推进规则见 `docs/workflow.md`，结构定位见 `AGENTS.md` §0；本页只写当前周期、任务与会过期基线。

## 当前周期

**C1 伤害落地闭环** 与 **C2 数据层成型** 已启动；C3 新机制规格提前启动（为样本请求备料）。周期定义与出口见 `docs/workflow.md` §2。

> **暂停状态（2026-12-31 16:22，用户通知额度即将耗尽）**：全部 agent 已停止，无在飞任务；工作区已提交干净（HEAD `872c6e0`）。恢复时从本页「lead 下一步」和任务板未完成项继续：先派新机制/属性/状态的样本采集（`docs/requests/new-mechanics-samples.md`、`attr-samples.md`、`status-samples.md`、`probe-next-wave.md`），再启动属性账本 `stats.js`、状态层 `status.js` 与 DOT/新机制接线。

| 周期 | 任务 | 负责 | 状态 | 写范围 |
|---|---|---|---|---|
| C1 | task-19 受击链内核模块 `bqa.js` | spec-bqa | 已完成（`2b206ee`） | `kernel/src/damage/bqa.js`、`tests/bqa.test.js` |
| C1 | task-21 归档覆盖矩阵与样本缺口 | trace-analyst | 已完成（`5c258f2`） | `docs/recon/readout-coverage.md`、`docs/requests/readout-samples-v2.md` |
| C1 | task-22 内核新构建符号/偏移跟改（U-039/U-043） | dev-children | 已完成（`71e9901`） | `kernel/src/damage/wl.js`、`children.js`、`tests/wl.test.js`、`tests/children.test.js` |
| C1 | task-24 wl→bqa 串联回放与子函数层对拍 | trace-analyst | 已完成（`5c258f2`）：33 通过/8 未决/0 失败 | `tools/replay*.mjs`、`docs/recon/replay-bqa.md` |
| C1 | task-25 登记 bqa 内核化到三表与 README | register-builder | 已完成（`883b485`） | `docs/01…03`、`README.md` |
| C1 | task-27 登记 children 新符号与 U-039 状态 | register-builder | 已完成（`7cab434`） | `docs/01…03`、`README.md` |
| C1 | task-28 wl.js 注释/参数名对齐新构建符号（U-039 收尾） | dev-children | 已完成（`f7a936c`） | `kernel/src/damage/wl.js`、`tests/wl.test.js` |
| C2 | task-20 数据层扩表（核心表全量生成） | data-scout | 已完成（`f713864`） | `tools/gen-data.mjs`、`kernel/data/generated/**`、`docs/data/README.md` |
| C2 | task-26 数据层二期：枚举、引用解析与 DamageEffect 交叉自检 | data-scout | 已完成（`32a2a28`）：17 产物 | `tools/gen-data.mjs`、`kernel/data/generated/**`、`docs/data/README.md` |
| C3 | task-23 新构建机制规格闭合 | spec-wl | 已完成（`53eaa67`） | `docs/specs/new-mechanics.md`、`docs/requests/new-mechanics-samples.md` |
| C1/C2 | task-32 登记回填（replay-bqa/覆盖矩阵/数据二期、U-045…U-050） | register-builder | 已完成（`3871470`） | `docs/01…03`、`README.md` |
| C3 | task-29 属性账本规格（boy/bow 合成、stat 来源、Mastery 注入） | spec-bqa | 已完成（`f86f560`） | `docs/specs/attribute-ledger.md`、`docs/requests/attr-samples.md` |
| C3 | task-30 状态行为层规格（blv/blu/bma/blw/blx/blp 与行为子类） | spec-status | 已完成（`245c0f0`） | `docs/specs/status-behavior.md`、`docs/requests/status-samples.md` |
| C1 | task-31 下一波探针/归档请求（受击数值、闪避掷骰、样本扩展） | trace-analyst | 已完成（`396ad8d`） | `docs/requests/probe-next-wave.md` |
| C3 | task-34 新机制规格二次深挖（闭合 U-035…U-041 可闭合缺口） | spec-wl | 已完成（`e97f0ce`） | `docs/specs/new-mechanics.md`、`docs/requests/new-mechanics-samples.md` |
| C3 | task-35 新机制闭式模块 `new-mechanics.js`（U-035/036/037/040/041 可闭式部分） | dev-children | 已完成（`c522273`）：58 测，全套 166 通过 | `kernel/src/damage/new-mechanics.js`、`tests/new-mechanics.test.js` |
| C2 | task-36 数据层三期（新机制 SO 数据索引、U-048/U-049 残余） | data-scout | 已完成（`d1a0578`）：18 产物、mastery.json | `tools/gen-data.mjs`、`kernel/data/generated/**`、`docs/data/README.md` |
| C1/C3 | task-33 登记新机制规格（U-035…U-041、`Player.bqk` 新发现）进三表 | register-builder | 已完成（`1edeecf`） | `docs/01-函数清单.md`、`docs/02-落区登记表.md`、`docs/03-unresolved.md`、`README.md` |
| C1 | task-37 新构建实机归档验收：065054/070452 对拍缺口诊断（crit 额外 bov/bpy、int64 精度）与文档基线更新 | trace-analyst | 已完成（`e27d797`）：065054 183/183 组、183 通过（exact 134 + 1-ULP 49） | `tools/replay*.mjs`、`docs/recon/*`、`docs/requests/probe-next-wave.md` |
| C3 | task-38 登记 task-29/30/36（属性账本、状态层、数据三期）进三表与 README | register-builder | 已完成（`872c6e0`）：U-001…U-068，open 57/closed 11 | `docs/01-函数清单.md`、`docs/02-落区登记表.md`、`docs/03-unresolved.md`、`README.md` |

lead 下一步（暂停恢复后）：task-34/35/37/38 已全部完成并提交（见上表）；先汇总 `docs/requests/new-mechanics-samples.md`、`attr-samples.md`、`status-samples.md`、`probe-next-wave.md` 给用户采数/交 Probe；再派 C1/C2 内核落地（属性账本 `stats.js`、状态层 `status.js`、DOT / 新机制接线、18 产物与新归档继续对拍）。

## 已完成（C0，历史见 git log）

1. **1.0.5 内核 / 规格 / 对拍 / 数据（12-30）**：`kernel/src/damage/wl.js#wl`；`children.js` 22 导出；`math.js`；规格 `docs/specs/damage-effect-wl.md`、`wl-children.md`、`character-bqa.md`；对拍 `tools/replay-wl.mjs`；归档分析 `docs/recon/trace-findings.md`、`child-findings.md`；`tools/gen-data.mjs` → `kernel/data/generated/*`；三表 `docs/01`/`02`/`03`（U-001…U-042）；探针请求 `docs/requests/probe-readout-v2.md`。
2. **新构建影响评估与重锚（12-31，task-11/12/14/15/18）**：游戏更新后 GameAssembly `a70ffe4a…`→`ac597e35…`；新增 Mastery、`EquipmentEffect_DivineRing4`、Hydra 状态组、新常量簇；三份规格全量重锚（语义变化 0，映射见 `docs/recon/rebuild-wl.md` §1、`rebuild-bqa.md` §4/§11）；`gen-data` 按新 SO 重生成；三表回填，新增 U-035…U-044；根 README 更新。
3. **新构建实机归档验收（12-31，task-14/18）**：新版 Probe 重锚落地，归档 `20261231T032021032Z_Sorcerer-70`（SHA `AC597E35…`，`probe.log` `hooks=9` / `plugin loaded`）。`tools/replay-wl.mjs` 改为「一次 wl 调用多目标逐轮配对」：**31/31 组、41/41 轮通过**；`gen-data.mjs` 修复构建指纹大小写比对与逐轮配对：`--self-check` 判 `[current]`、SO 归属 31/31；`observations.jsonl` 41 行（`direct_effect` 34 / `unknown` 7，`completeness=partial`）；产出 `docs/recon/newbuild-readout-validation.md`；03 U-038 闭合；README 更新。
4. **定位与周期化（12-31）**：用户定调三阶段目标（第一目标：每个伤害数字都算对）；`AGENTS.md` §0 写入三目标与迁移形态（迁入 `deskrawl-calc` 替代其计算引擎）；周期 C0…C5 / 角色写范围 / 任务包契约 / session 协议写入 `docs/workflow.md`（`AGENTS.md` 只留指针）；本轮起按周期派活。
5. **规格与数据三期（12-31，task-29/30/33/36）**：`docs/specs/attribute-ledger.md`（属性账本：Character/Player/Enemy boy/bow、fzq 逐操作数、stat 链、A-01…A-11）、`docs/specs/status-behavior.md`（状态层 blv/blu/bma/blw/blx/blp 与行为子类、U-S1…U-S10）、`docs/requests/attr-samples.md`、`docs/requests/status-samples.md`；数据层三期新增 `mastery.json`（18 产物），U-048 根因定位（Reverse 漏导 `TriggerEffectOnStatus`，待重导）、U-049 判定 7/9；新机制登记进三表（`1edeecf`）。

## 验证基线（12-31，本机）

- `node --test tests/` → **108 pass / 0 fail**（`math` + `wl` + `children` + `bqa`；闭式单测不依赖归档；task-35 落盘后新增 `new-mechanics`）。
- `node tools/replay-wl.mjs`（扫描 readout 根全部归档）：旧施工档 `032021` 31/31 组 41/41 轮通过；新构建 `20261231T065054169Z_Sorcerer-70` **71/183 组通过、112 组失败**（失败全为 crit 组：观测 bov/bpy 记录比单次调用多 1–2 条；vn/flags/r/终值 183/183 一致，gcr 84/84）；新构建 `20261231T070452310Z_Sorcerer-70` 8/8 组 11/11 轮通过。crit 失败根因与回放口径待 task-37。
- `node tools/replay-bqa.mjs` → 旧档 33 通过/8 未决/0 失败；新构建 065054 134 通过/49 `fail:mismatch`（HP≈1e17，replay 与观测差 ±10–30，int64/JSON number 精度，待 task-37）/0 未决；070452 11/11 通过。
- `node tools/gen-data.mjs --check` → **18 个产物 `[check] OK`**（新 SO；含 `mastery.json`）；`--self-check` 对最新档 070452 通过（8 组 override `SorcererSetRune3_Effect3`，有效等级 22→3.075 命中，L70 6.675 为影子候选）；旧档 Sorcerer 2505/2505、Monk 38/38 为历史基线（旧归档已随磁盘清理，Monk 失配仍归 U-044）。
- 新构建验收边界：`wl` 首发链已实机通过（非暴击全过、暴击待 crit 记录归属）；新机制（Mastery/DivineRing4/Hydra）、DOT（065054 有 14 条 Burn DOT 观测，回放未纳入）、SHF>0 仍缺样本；`observations` 缺 `attributes`/`max`/`is_elite`、多目标 3/11 缺目标 actor（`completeness=partial`）；`bqa.js` 已实现并串联（旧档 33 通过/8 未决/0 失败；新档含 49 条精度失配）；`children.js` 22 导出仅单测，未接入实机回放。

## 未决项（详见 `docs/03-unresolved.md`，优先序见其 §F）

- **新构建收尾**：U-039 已闭合（children/wl/bqa 符号与 RVA 全重锚，残余仅协议键名）；U-043 未映射/仅调用点映射项仍 open。
- **新版本机制**：U-035 Mastery（半闭合）、U-036 DivineRing4（半闭合）、U-037 Hydra 状态组/DOT（半闭合）、U-040 `ConditionalDamage.Multiplicative`（公式闭合）、U-041 新效果类（部分闭合）——规格见 `docs/specs/new-mechanics.md`，缺口与样本见 `docs/requests/new-mechanics-samples.md`；task-34 二次深挖、task-35 闭式实现、task-33 登记进行中；U-044 Monk 失配。
- **旧线数值**：`Player.bqk` 覆写（U-004）、表项与属性（U-009/U-030；属性账本 A-01…A-11 见 `docs/specs/attribute-ledger.md`）、暴击链（U-006/U-007/U-008/U-028/U-033）、状态层（U-012/U-021/U-022；状态规格 U-S1…U-S10 见 `docs/specs/status-behavior.md`）、`gcr`（U-010）、额外 `bpl(0.3)+bqn` 对归属（U-034）、`children` 对拍（U-032，task-24）、运行时补记（U-024/U-027）、SHF 样本（U-017）、数据层残余（U-025/U-026/U-031；U-048 根因已定位待 Reverse 重导、U-049 7/9 已判）。
- **数据层**：当前生成物仅覆盖 AbilityData 切片（task-20 扩表）。

## 下一步（按周期）

1. 收 task-29/30/33/34/35/36/37 回报，lead 审查并跑门禁后提交；新样本请求汇总进 `docs/requests/`，交由用户/对应仓采数；task-37 定根因后按需派内核/回放修正（crit 记录归属、int64 HP 精度）。
2. C1 出口前：`bqa` 实跑结果纳入回归基线；`children.js` 接入实机回放；补齐覆盖矩阵中标「无样本」项对应的探针请求；按 task-37 结论修 crit 记录归属与 int64 HP 精度。
3. C2 出口前：`gen-data` 保持 18 产物 `--check`/`--self-check` 通过；U-048 交 Reverse 重导、U-049 残余 2 条见 `docs/data/README.md` §12.5。
4. C3：按 `docs/02` 类别逐个包推进（规格闭合→实现→单测→对拍）；task-34/35 消化 task-23 的新机制规格与样本请求；属性账本（stats.js）与状态层（status.js）待实现任务按 A-xx/U-S-x 未闭项排期。
5. 纪律：提交 `type(scope): 中文`，默认不 push；生成物只由 `tools/gen-data.mjs` 产出；参考仓只读；旧混淆名/旧 RVA 不作跨版本接口。
