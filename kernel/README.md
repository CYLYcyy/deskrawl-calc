# Deskrawl-Kernel · 精确内核

> 本目录位于整仓 `deskrawl-calc/kernel/`（2027-01-02 并入），与 `../engine/` 平级、并行演进；整仓目标与边界见仓库根 `AGENTS.md`，本目录约束见 [`AGENTS.md`](AGENTS.md)。文中 `tools/...`、`tests/...`、`docs/...`、`src/...` 相对本目录；外部输入在 `../ground/` 与 `../probe/`。

《Deskrawl》伤害计算层的确定性内核：按游戏原代码（`GameAssembly.dll` 反汇编）逐函数 1:1 重实现，
用真实游戏归档（readout 的算子记录与伤害事件）做逐操作数对齐。定位与边界见 [`AGENTS.md`](AGENTS.md)。

> **阶段目标（2026-12-31 用户定调）**：① 当前全部投入**第一目标——每个伤害数字都要算对**（逐函数逆向 + 逐操作数对拍；没算对、没证据的进 `unresolved`，不算“通过”）；② 第二目标——用战斗模拟还原周期伤害（长期与游戏永远一致几乎不可能，只作方向）；③ 第三目标——成为全新的重制版游戏。
>
> **整仓位置（2027-01-02）**：已并入 `deskrawl-calc/kernel/`，与 `engine/` 平级、并行演进；不再有「迁入」步骤——按路径的依赖闭包认证后切换评分，也可长期并存（由差分与分歧率决定）。`engine/` 是现行拟合引擎（推测成果，只作语义对照，不是本目录的真源、不作验收基准）；冲突时以反汇编、`ground/` 的 SO 与探针归档为准。

> **版本口径（2026-12-31）**：游戏已从 1.0.5（`a70ffe4a…`）更新到 `ac597e35…`。三份规格与 `01/02/03` 已按新构建重锚（函数名/新 RVA 见 [`docs/recon/rebuild-wl.md`](docs/recon/rebuild-wl.md)、[`rebuild-bqa.md`](docs/recon/rebuild-bqa.md)；语义变化 0）；`kernel/src` 的 `children.js` 已按新构建符号/偏移/RVA 全量重锚（task-22，22 导出均为新构建名，旧名仅注释历史对照），`bqa.js` 于 2026-12-31 新建落地且已改用 `children.js` 的 `bau`（无过渡别名 `baf`）；`wl.js` 已按新构建符号/RVA 对齐（task-28 / f7a936c），导出名 `wl` 与 `rt` 键名沿用旧名（`rebuild-wl §4.5`：协议名不随函数改名），`math.js` 无符号变化。新版 Probe 已重锚落地：新构建归档 `20261231T032021032Z_Sorcerer-70` 已落盘，`wl` 对拍 31 组 / 41 轮全部通过（`observations` 41 行，见 [`docs/recon/newbuild-readout-validation.md`](docs/recon/newbuild-readout-validation.md)；U-038 已闭合）；新版本机制已由 task-23 规格 [`docs/specs/new-mechanics.md`](docs/specs/new-mechanics.md)（`new-mechanics-spec §x`）闭合到函数级：Mastery 注入链、DivineRing4 因子、Hydra DOT 主链、`ConditionalDamage.Multiplicative`、五项新效果类；U-040 公式闭合、U-041 部分闭合、U-035/U-036/U-037 半闭合，均尚无实机样本，保持 open；样本请求见 [`docs/requests/new-mechanics-samples.md`](docs/requests/new-mechanics-samples.md)。受击链 `bqa.js` 已由 `tools/replay-bqa.mjs` 串联回放（**33 通过/8 未决/0 失败**，目标属性中性假设、非精确数值）；归档覆盖矩阵与样本缺口见 [`docs/recon/readout-coverage.md`](docs/recon/readout-coverage.md)；数据层三期已落盘（18 产物，新增 `mastery.json`；[`docs/data/README.md`](docs/data/README.md) §11/§12）；U-048 根因已定位（Reverse 导出器漏导 `TriggerEffectOnStatus`，待重导）、U-049 部分闭合 7/9。属性账本规格 [`docs/specs/attribute-ledger.md`](docs/specs/attribute-ledger.md)（task-29）与状态行为规格 [`docs/specs/status-behavior.md`](docs/specs/status-behavior.md)（task-30）已落盘：U-030 公式闭合（残余 U-051…U-058）、U-012/U-021/U-022 行为层公式闭合（残余 U-059…U-068）。

## 当前状态

**已实现（有单测）**

- `kernel/src/math.js`：`f32` / `truncTowardZero` / `roundHalfEven`（C# `Math.Round` 五成双）。
- `kernel/src/damage/wl.js#wl`：出手入口 `DamageEffect.wl`（新名 `xa@0x4a6c90`）—— 从 `AttackScaling` 到 `bqa` 的首发算术链，以及 `bqa` 之后的同步调用点（`msj` 去重 → 死亡回调 → `c.va` → 荆棘第二发 → `bqf/wp/gdu` → `ged/ve`），后者以 `rt` 可选钩子接入，对拍不提供即 no-op。
- `kernel/src/damage/children.js`：wl 首发闭式子函数 22 个导出（新构建名：`bas/bau/bpuIndex/bqj/bpg/gbd/gak/bpl/vq/vx/vy/vu/vw/wf/wb/ggy/playerBpz/bqo/bqn/bqg/bpu/wc`；旧名仅在注释/括注作历史对照，task-22 重锚），含暴击乘区、目标侧 `bqn/bqo/ggy`、属性/护盾/标签表式；`rt` 键名同步新名（`rt.bpu/bqh/blw/blx/fzh/gak/gfk/ggb/ggg/ghu/wc/ws/...`）。未闭合/未导出项（`ggb/ggv/blw/blx` 等）仍经 `rt` 回调，缺必需回调抛 `TypeError`，不伪造。
- `kernel/src/damage/bqa.js`：受击链内核（`Character.bqa` 新名 `bqp`，13 导出、50 单测）：总分派 `bqp`（旧 `bqa`，供 `wl.js` 的 `rt.bqa` 挂接）、`characterBqp`/`playerBqp`/`enemyBqp`（旧 `Character/Player/Enemy.bqa` 主流程），以及新构建名直接导出的 `bqb`（旧 `bpm` 免伤门）、`bpi`（旧 `bos` 闪避判定）、`bqs`（旧 `bqd` 护甲/魔抗）、`bqt`（旧 `bqe` 四项减伤）、`bqq` 三实现（`characterBqq`/`playerBqq`/`enemyBqq`，旧 `bqb`）、`bqr`（旧 `bqc`）、`bre`（旧 `bqp` 死亡处理）。状态层（`rt.blv/blu/bma`）、属性（`rt.stat` 等）、事件（`rt.ocl/ocm/ocq/oct/git`）与表现（可选，缺省 no-op）经 `rt` 回调注入，缺必需回调抛 `TypeError`（契约见 `bqa.js` 文件头与 01 §3）。
- 单测：`tests/math.test.js`、`tests/wl.test.js`、`tests/children.test.js`、`tests/bqa.test.js`（**108 pass / 0 fail**；bqa 50 条；children 已按新导出/新 `rt` 键断言 22 个新导出）。

**规格与实现边界**

- 受击链规格见 [`docs/specs/character-bqa.md`](docs/specs/character-bqa.md)（已重锚新构建；入口否决 / 闪避 / `blv` / 易伤 ×1.3 / `blu` / `bqt` / 下限 1 / `bma` / 扣血 / 表现门 / `bqq` 免死 / `bqr` / `bre` / 返回语义，以及 `Player.bqp`、`Enemy.bqp` 包装），已按规格落 `bqa.js`；未闭合依赖（状态层、属性、事件、表现）经 `rt` 回调。新构建另闭合 `Character.bqk` 基类的四个谓词（Slowed/Stunned/Immobilized/Distant，旧 `bpg/bpi/bpk/bpq` → 新 `bpv/bpx/bpz/bqf`），残余未映射项见 U-043。
- wl 子函数闭式见 [`docs/specs/wl-children.md`](docs/specs/wl-children.md)；wl 本体见 [`docs/specs/damage-effect-wl.md`](docs/specs/damage-effect-wl.md)。三份规格均已按新构建重锚（旧名→新名/RVA 见 `rebuild-wl §1`、`rebuild-bqa §4/§11`）。
- 属性账本规格见 [`docs/specs/attribute-ledger.md`](docs/specs/attribute-ledger.md)（task-29，f86f560）：`Character.boy`/`bow` 8 字段、`Player.boy` 覆写 0/1/2/11/12/13、`Player.bow→fzq` 聚合式（`pvy`/Mastery 在 flat `acc`）、`Enemy.boy` 3/6/7+`GameConfig.cji`、`fzr/fzt/fzu/gaf/gah/ggl`；未来内核落点 `kernel/src/character/stats.js`（待实现）。公式闭合、数据注入残余 U-051…U-058；样本请求 [`docs/requests/attr-samples.md`](docs/requests/attr-samples.md)。
- 状态行为规格见 [`docs/specs/status-behavior.md`](docs/specs/status-behavior.md)（task-30，245c0f0）：`bo`/`StatusEffectController` 字段与 `StatusEffectBehavior` 虚表、`blv/blu` 链式分发、`bma` 逆序吸收、`blp` 重算（标志 `+0x68..+0x6E` + `blq` 属性）、`blb/blc` 施加、`blo/blm` 移除、`DamageAmplification/DamageReduction/DamageDealtReduction/AbilityTagDamageMultiplier/SourceCritChanceBonus/Shield/StatModifier` 覆写公式；未来内核落点 `kernel/src/status/controller.js` + `behaviors/*.js`（待实现）。行为层公式闭合、残余 U-059…U-068（U-S1…U-S10）；样本请求 [`docs/requests/status-samples.md`](docs/requests/status-samples.md)。

**数据层**

- `tools/gen-data.mjs`：SO 表（`so_dump`）→ 内核数据生成器，产出 `kernel/data/generated/` 共 **18 个产物**：能力切片 `abilities.json`（`AbilityData` × `DamageEffect`）+ `_unresolved.json`；扩表 9 表 `status_effects/talents/talent_effects/equipment_effects/runes/rune_sets/items/gems/heroes.json` + `_unresolved_tables.json`；二期 5 表 `enums/references/damage_effects/enemies/slaves.json` + 三期 `mastery.json`（`GameConfig.Mastery` 切片；表清单、schema、统计、未解口径见 [`docs/data/README.md`](docs/data/README.md) §9/§10/§11/§12）；支持 `--check` / `--self-check` / `--archive`。已按 2026-12-31 新 SO 重生成：`AbilityData` 146 条、新增 6 技能、4 处数值改动、pathID 全量重编号；`--check` 18/18、自校验 31/31、owner override 31/31、137 条 `DamageEffect` 索引、48 枚举/300 值（`_resolved` 7/`_unresolved` 2）、1,557/1,559 引用解析、Enemy 80/Slave 70、`mastery.json`（2 configs/16 bonuses/7 majors；[`docs/data/README.md`](docs/data/README.md) §11/§12）。
- 数据层未决：`AttackScaling`/`base_damage` 关系与通用解码（U-025）、效果指针→节点映射（U-026）、`SuppressVFX`/`pools`/枚举/等级模型及扩表残余（U-031）；数据二期：归档缺 active override/owner 字面记录（U-045）、134/137 条等级基准未验（U-046：3 已验 = 67496 自身 + 5760 两条；109 Ability + 25 非 Ability 未验）、27 条非 Ability 来源 `DamageEffect` 未接入 `wl_replay`（U-047）、`references` 2 条未解析（U-048：根因已定位为 Reverse 导出器漏导 `TriggerEffectOnStatus`，待重导后预期 references 2→0、damage_effects 137→138）、枚举缺口 9→2（U-049 部分闭合 7/9：`StatType` 70 vs 67 判文档笔误，余 `DamageSourceType`/`EffectClass`）、`mastery.json` 仅 SO 侧（U-035）、`Enemy` 80/`SlaveData` 70 仅结构解码未接入伤害路径（U-050）；旧归档 Monk 38/38 自校验失配的等级/符文口径（U-044）。

**新版本影响评估（2026-12-31 重导）**

- [`docs/recon/new-mechanics-impact.md`](docs/recon/new-mechanics-impact.md)：新版本对伤害/受击/属性账本的影响——`Mastery` 精通（`GameConfig.Mastery` 16 小 + 7 大；task-23 规格闭合注入链 `Player.gbo→ii.eme→Player.gbp→pvy(+0x290)`、`Player.fzq/bow` 读取，不进 Character 七字典；U-035 半闭合）、`EquipmentEffect_DivineRing4`（ControlledBonus/SlowedBonus 写 `pxa(+0x34C)/pxb(+0x350)`；`Player.bqk` 尾段 `factor*(xmm7*(1+pxa+pxb))`；U-036 半闭合）、Hydra 状态组（`SlaveHydraMireMiasma`/`WorldBossHydraDialogue`/`WorldBossHydraVenom`；DOT 主链 `bcf/bcg/bck/bcj`，U-037 半闭合/U-022 部分闭合）、`ConditionalDamage.Multiplicative`（`Player.bqk` 的 `pxl` 循环：乘算项进 `xmm9`、加算项进 `xmm7`，末尾一次乘；U-040 公式闭合）、新效果类（`AbilityModifier` Tag=14、`DamagePerActiveSummon`、`AbilityCenterDamage`、`AbilityEffectOverride`、`AlwaysHealthConditionalDamage`；U-041 部分闭合）、新常量簇/旧 RVA 清理（U-039，已闭合）。`docs/02` 已登记 D-29…D-32 并按规格拆出 D-33…D-37（task-33 回填）；attribute-ledger/status-behavior 回填见 `docs/02` D-38/D-39（task-38），`mastery.json` 已落（task-36）。

**对拍与探针**

- `tools/replay-wl.mjs`：真实归档对拍，接 `math.js`+`wl.js`（`children.js` 尚未单独接入，子函数返回值仍由记录喂入；`bqa.js` 经 `tools/replay-bqa.mjs` 串联），支持「一次 wl 调用多目标命中」逐轮配对。新构建归档 `20261231T032021032Z_Sorcerer-70`：**31/31 组、41/41 轮通过**（见 [`docs/recon/newbuild-readout-validation.md`](docs/recon/newbuild-readout-validation.md)）；旧构建 4 档 4949/4949 为历史基线（归档已从磁盘清理）。
- `tools/replay-bqa.mjs`：`wl → bqa` 串联回放（bqa.js 实跑 + 目标 HP 快照/observations 配对）：**通过 33 / 未决 8 / 失败 0**（33 条全为致死命中：直接 26/非直接 7，调度 `bqp→bqb/bqt/…→bqq→bre` 与 HP 归零/returned 语义；8 条 `returned=false` 缺目标 `stat(22)` 与 `Random.value` 显式未决；目标属性未归档按中性假设，除 `stat(7)=before HP` 外 `stat(*)=0`；**33 条为流程/致死结果通过、非精确受击数值**）；见 [`docs/recon/replay-bqa.md`](docs/recon/replay-bqa.md)。覆盖矩阵与样本缺口（非致死扣血、属性、闪避掷骰、状态层、第二发、Enemy caster、DOT）见 [`docs/recon/readout-coverage.md`](docs/recon/readout-coverage.md) §5/§8。
- [`docs/recon/child-findings.md`](docs/recon/child-findings.md)：旧档对 `wl` 子函数层的复核（链顺序、`vn` 暴击倍率分组、`vm`、`bpz/bpy/cbpv/pbpv` 公式候选、`gcr` 恒 1.0、额外 `bov(0.3)`/`Z/Y` 对与 B2 识别）以及「归档可确认 vs 必须新探针」清单；新构建归档已补多目标样本（[`newbuild-readout-validation`](docs/recon/newbuild-readout-validation.md)）。**`children.js` 22 导出仍仅单测、未接入 replay**（`readout-coverage §3/§4`；U-032）。
- [`docs/recon/readout-coverage.md`](docs/recon/readout-coverage.md)：最新实机归档覆盖审计（总数与口径、`wl`/`children`/`bqa` 覆盖矩阵、observations 可用性、G1–G14 样本缺口与探针输入）：`wl` 编排 R（31/31 组 41/41 轮）、`children` 22 导出均 U（仅单测）、`bqa` 在 replay-wl 中为桩（由 `replay-bqa` 串联，33 通过/8 未决/0 失败）；**`native-operands` 实测 350 行**为准（`newbuild-readout-validation §2` 的 325 为旧计数/漏计）。
- `docs/requests/probe-readout-v2.md`：Probe readout v2 补记请求（P0/P1 与归档侧最后一跳），已提，未部署。
- [`docs/recon/observation-capability.md`](docs/recon/observation-capability.md)：新版本 Probe 的 `ObservationRecorder/observations` 观测能力评估（与旧 `NativeOperandTrace` 的关系、可覆盖字段、缺口）。
- [`docs/requests/probe-newbuild-reanchor.md`](docs/requests/probe-newbuild-reanchor.md)：新构建下 Probe 0.1.0 `NOT READY` 的根因（HP 字段名 `<nei>/<nej>/<nel>`→`<nku>/<nkv>/<nkx>` 偏移不变、9 个 native observation 钩子 not found、memory-map 绑旧 SHA）与重锚请求（新 RVA/字段名清单见 §4）——**已落地**（2026-12-31 新档，见上）。
- [`docs/requests/new-mechanics-samples.md`](docs/requests/new-mechanics-samples.md)：新机制实机样本请求（Mastery / DivineRing4 / Hydra·DOT / 新效果类；字段与路径见 §2–§7；对应 U-035…U-037/U-040/U-041 的运行时残余）。

**未闭合面（详见 [`docs/03-unresolved.md`](docs/03-unresolved.md)；open 57 / closed 11，编号 U-001…U-068）**

- 新构建收尾：**U-043** 新构建未映射/仅调用点映射项（旧 `bpz` 槽、`boa/bnz`、`bkn`、`bow【推】`、`Math.Round`、`Character.bpu` 基类、`Enemy.cxa` 口径等）；U-039（`children.js`/`wl.js`/`bqa.js` 符号与 RVA 重锚）已闭合，`rt` 键/导出名沿用旧名为协议约定；U-038（新构建实机归档/observations）已闭合，残余见 `newbuild-readout-validation §5`。
- 新版本机制（规格已落、样本待采）：**U-035** Mastery 注入链（`Player.gbo→ii.eme→Player.gbp` 写 `pvy`；`Player.fzq/bow` 读取；残余 `elz/elk`、逐 Stat 顺序、样本）、**U-036** DivineRing4（`cer` 写 `pxa/pxb`，`Player.bqk` 尾段因子；残余 `pwy/pwz` 调用者、时序、样本）、**U-037** Hydra 状态组（Miasma `bcw` + DOT `bcf/bcg/bck/bcj`；残余 helper、样本）、**U-040** `ConditionalDamage.Multiplicative` 公式闭合（乘算项进 `xmm9`、加算项进 `xmm7`，末尾一次乘；残余 `+0x588`/`pxg`、样本）、**U-041** 新效果类部分闭合（AbilityModifier `cer/gga/ggb`+`ggb(23)` 进 `c.wc`、DamagePerActiveSummon `pxd`、AbilityCenterDamage `pxh/ggv`、AlwaysHealthConditionalDamage `+0x15C`；残余 6/8/13/1、AbilityEffectOverride 消费端、helper `0x4ecfe0`）；**U-044** Monk 归档 38/38 自校验失配。均见 `docs/03` §D2；数据三期 `mastery.json`/U-048 根因/U-049 见 §D 与 §D4。
- 属性账本（task-29，`attribute-ledger`）：**U-030** 公式闭合（`Character.boy/bow`、`Player.boy/bow/fzq`、`Enemy.boy`、`fzr/fzt/fzu/gaf/gah`）；残余 **U-051**（A-01 Enemy 配置对象/倍率语义）、**U-052**（A-02 `pwv/pww` 特殊路径）、**U-053**（A-03/A-04 聚合列表填充/逐项）、**U-054**（A-05 LifeSkill）、**U-055**（A-07 效果类→账本边界）、**U-056**（A-08 Enemy 数据缺失）、**U-057**（A-10 `blr`/刷新链）、**U-058**（A-11 重建时序）；A-06→U-035、A-09 已闭合（记于 U-030 行内）；样本请求 [`docs/requests/attr-samples.md`](docs/requests/attr-samples.md)。
- 状态行为（task-30，`status-behavior`）：**U-012/U-021** 行为层公式闭合、**U-022** 部分闭合；残余 **U-059…U-068**（U-S1…U-S10：`+0x6C..+0x6E` 三旗同义、`bo[+0x3C]` 写入者、状态 SO 数值、DOT `bcg` 完整公式、Update 时长/到期、`ble/bld/bcu`、`bow(14)`、`blb/blc` 叠层、`blq` 合并、`bcv` 语义命名）；样本请求 [`docs/requests/status-samples.md`](docs/requests/status-samples.md)。
- 数值来源：`Player.bqk` 覆写残余与 `pbpv` 固定 `f32(1.6)` 乘数（U-004，task-23 已闭合 `pxl` 乘/加语义与 `pwy/pwz/pxa/pxb`）、`ggb/bqo/gha` 表项（U-009，写入者 `gga` 已闭合）、属性合成/虚属性（U-030）、暴击链 `ghu/bqh/bcv/ggg` 与 aura 组 1 ULP（U-006/U-007/U-008/U-028/U-033）、`ggv/pxh`（U-010 半闭合）。
- 状态层：`blv/blu/bma/bla` 逐行为覆写与标志字节（U-012/U-021）；受击链 `bqa.js` 已实现并接 `rt.blv/blu/bma` 回调，状态层本体待实现；Hydra 状态组（U-037 半闭合：DOT 主链已读、行为/层数/难度残余）。
- 受击链：`bqa.js` 已实现（13 导出、50 单测；规格闭合项 U-003/U-015/U-016/U-020 在 closed 段）；未闭合依赖经 `rt` 回调：状态层（U-012/U-021）、属性（U-030）、事件/表现（`ep.ocl/ocm/ocq/oct`、`git` 等）；第二发残余 `Player.bqk` 表语义（U-004）；`Player.bqq` 回调注册者与 `+0x128` 其他写入点（U-021/U-023）；`c.vp/c.vt` 函数体与 `Enemy.cxa` 门禁（U-018/U-019）。
- 暴击后额外 `bpl(0.3)`（B2）与 `Z/Y` 对：不在 `wl` 闭式，候选 `c.vp`→`ep.ocj`（旧 `c.va`→`eo.nvt`），订阅者未定位（U-034/D-28）。
- 运行时截获：`parent.msv/vf`、`Random.value/Range`、`bpr/bli`、`gby` 等（U-024/U-027）；受击链 `bqa.js` 已串入 `replay-bqa.mjs`（33 通过 / 8 未决 / 0 失败，33 条均为致死命中，目标属性与闪避掷骰未归档，非精确数值，U-032 残余）；`observations` 41 行仅命中级（binding direct 34/unknown 7、attributes 0/41，`readout-coverage §6`）；SHF>0 无样本（U-017，新档 SHF 全 0）；DOT tick/引爆（U-022，新档 DOT=0）；数据层残余（U-025/U-026/U-031/U-044）。
- 数据层二期/三期（U-045…U-050）：归档缺 active override/owner 字面记录（U-045，owner 由套装+来源+scaling 重建）；134/137 条等级基准未验（U-046；3 已验）；27 条非 Ability 来源 `DamageEffect` 未接入 `wl_replay`（U-047）；`references` 2 条未解析（U-048：根因已定位为 Reverse 漏导 `TriggerEffectOnStatus`，5233 `LegendaryChestArmor1` 为伤害效果、5775 `WarriorSetRune3_Effect3` 为非伤害；待 Reverse 重导后 references 2→0、damage_effects 137→138）；枚举缺口 9→2（U-049 部分闭合 7/9：`StatType` 70 vs 67 判文档笔误，余 `DamageSourceType`/`EffectClass`）；`Enemy` 80/`SlaveData` 70 未接入伤害路径（U-050）；`mastery.json` 已落（18 产物）、`pvy` 注入链复核闭合，运行时残余 U-035。

> 遗留文档口径：`docs/03-unresolved.md` §F 末尾列有当前 17 条遗留矛盾（新增 ⑬–⑰：attribute-ledger §5 的 `bqg`/`bqr`/`bpi` 误记、A-10 `U-035` 笔误、18 产物口径、状态层旧名更正；含 `character-bqa §10` 的 U-014 引用、`wl-children §9` 旧 U 编号、`Character.bqp` 基类新址两 spec 口径不一（`rebuild-wl` vs `rebuild-bqa §11`）、`Enemy.cwf→cxa` 两 spec 口径不一、`native-operands` 325 vs 350 以覆盖审计实测 350 为准等；新增 ⑫ `new-mechanics`（影响评估）与 `new-mechanics-spec`（task-23 规格）别名区分）；以 03 为准。

## 目录指引

| 路径 | 内容 |
|---|---|
| `AGENTS.md` | 定位、边界、纪律（唯一结构性文档） |
| `HANDOFF.md` | 交接一页（做了什么 / 验证基线 / 未决 / 下一步） |
| `kernel/src/math.js` | f32 / 截断 / 五成双舍入 |
| `kernel/src/damage/wl.js` | `wl(req, rt)`：首发 + 荆棘第二发 + `bqa` 后同步调用点（已按新构建符号/RVA 对齐，task-28 / f7a936c；`rt` 键名沿用旧名属协议约定） |
| `kernel/src/damage/children.js` | wl 首发闭式子函数（22 导出，新构建名；旧名仅历史对照；task-22 重锚） |
| `kernel/src/damage/bqa.js` | 受击链内核（13 导出：`bqp/characterBqp/playerBqp/enemyBqp` + 新构建名 `bqb/bpi/bqs/bqt/bqq/playerBqq/enemyBqq/bqr/bre`；状态/属性/事件/表现经 `rt` 回调） |
| `kernel/data/generated/` | `tools/gen-data.mjs` 生成物（18 个：能力切片 `abilities.json`/`_unresolved.json` + 扩表 9 表 `status_effects/talents/talent_effects/equipment_effects/runes/rune_sets/items/gems/heroes.json` + `_unresolved_tables.json` + 二期 5 表 `enums/references/damage_effects/enemies/slaves.json` + 三期 `mastery.json`；勿手改；已按新 SO 重生成；口径见 `docs/data/README.md` §9/§10/§11/§12） |
| `tests/` | `node:test` 单测（math / wl / children / bqa） |
| `tools/replay-wl.mjs` | 真实归档对拍（算子记录 → 内核 → 事件 `amount`；接 math+wl；`bqa` hook 可选） |
| `tools/replay-bqa.mjs` | `wl → bqa` 串联回放（bqa.js 实跑 + HP 快照/observations 配对；通过/未决/失败统计） |
| `tools/gen-data.mjs` | SO 表 → 内核数据生成器（`--check` / `--self-check` / `--archive`） |
| `docs/specs/damage-effect-wl.md` | `wl` 规格（已重锚新构建；反汇编依据、操作数、边界） |
| `docs/specs/wl-children.md` | wl 首发子函数规格（已重锚新构建；含 §9 校正与未决） |
| `docs/specs/character-bqa.md` | `Character/Player/Enemy.bqa` 受击链规格与关闭度（已重锚新构建） |
| `docs/specs/new-mechanics.md` | 新构建机制规格（Mastery 注入、DivineRing4、Hydra DOT、`ConditionalDamage.Multiplicative`、五项新效果类；落区 `docs/02` D-29…D-37，task-23） |
| `docs/specs/attribute-ledger.md` | 属性账本规格（task-29：`Character/Player/Enemy.boy/bow`、`Player.fzq` 聚合、`fzr/fzt/fzu/gaf/gah`、`pvy`/Mastery 注入；A-01…A-11 未闭项；落区 `docs/02` D-25/D-38，U-030/U-051…U-058） |
| `docs/specs/status-behavior.md` | 状态行为层规格（task-30：`bo`/controller 字段、`StatusEffectBehavior` 虚表、`blv/blu/bma/blp/blb/blc/blm/blo`、行为子类覆写、U-S1…U-S10；落区 `docs/02` D-14…D-27/D-39，U-012/U-021/U-022/U-059…U-068） |
| `docs/requests/new-mechanics-samples.md` | 新机制实机样本请求（Mastery / DivineRing4 / Hydra·DOT / 新效果类；U-035…U-037/U-040/U-041 运行时残余） |
| `docs/requests/attr-samples.md` | 属性账本样本请求（P0/P1/P2：`boy/bow` 返回值、Player 账本快照、Enemy 成长输入、效果类字段；U-030/U-035） |
| `docs/requests/status-samples.md` | 状态行为样本/Probe 字段请求（事件与字段、P0/P1 样本、对拍断言、关闭映射；U-012/U-021/U-022/U-059…U-068） |
| `docs/recon/trace-findings.md` | 归档对拍分析（`wl` 全量不变量与边界证据） |
| `docs/recon/child-findings.md` | 归档对子函数层的复核与探针缺口 |
| `docs/recon/new-mechanics-impact.md` | 2026-12-31 新版影响评估（Mastery/DivineRing4/Hydra/新常量/新 SO） |
| `docs/recon/rebuild-wl.md` | 新构建重锚：出手链旧名/RVA→新名/RVA、语义差异、kernel 跟改清单 |
| `docs/recon/rebuild-bqa.md` | 新构建重锚：受击链映射、事件类 `eo→ep`、口径与未核项 |
| `docs/recon/observation-capability.md` | 新版本 Probe `ObservationRecorder/observations` 能力评估 |
| `docs/recon/newbuild-readout-validation.md` | 新构建实机归档 `20261231T032021032Z_Sorcerer-70` 验收（`wl` 31 组/41 轮、数据结构、observations 现状与覆盖边界） |
| `docs/recon/replay-bqa.md` | `wl → bqa` 串联回放报告（配对规则、33 通过/8 未决、缺口与可信度边界） |
| `docs/recon/readout-coverage.md` | 最新实机归档覆盖审计（内核函数×样本覆盖矩阵、样本缺口、observations 口径、回放扩展建议） |
| `docs/requests/probe-readout-v2.md` | Probe readout v2 补记请求 |
| `docs/requests/probe-newbuild-reanchor.md` | 新构建 Probe 重锚请求（新 RVA/字段名已补） |
| `docs/data/README.md` | SO 表 / readout 归档 / manifest 数据层指针与未决（已同步新 SO 统计；§9 能力切片、§10 扩表 9 表、§11 数据二期 + §12 数据三期：18 产物、137 条 `DamageEffect` 索引、套装链、references/enums/enemies/slaves） |
| `docs/01-函数清单.md` | 反汇编函数 → 内核落点（新名/新 RVA、状态、证据；旧名括注；含 §2.3 属性账本、§4 状态行为层/§4.1） |
| `docs/02-落区登记表.md` | 机制/效果 → 落点 → 数据来源 → 状态（D-nn / E-nn；含新版本 D-29…D-37、属性账本/状态行为 D-38/D-39 与未来落点 `stats.js`/`status/*`/`new-mechanics.js`） |
| `docs/03-unresolved.md` | 未决台账（U-nnn，编号稳定；含已闭合 E 段；U-001…U-068；open 57 / closed 11；新机制 U-035…U-037/U-040/U-041 与属性账本/状态行为承接 U-051…U-068（A-01…A-11/U-S1…U-S10 映射见 §D4）） |

## 快速开始

```powershell
node --test tests/math.test.js tests/wl.test.js tests/children.test.js tests/bqa.test.js   # 单测 108 pass（不跑在途 new-mechanics 测试）
node tools/gen-data.mjs --check   # 校验 18 个生成物与 so_dump 一致（新 SO）
node tools/gen-data.mjs --self-check  # 用归档自校验生成物（当前新构建归档 → build_gate=current；SO 归属 31/31）
node tools/replay-wl.mjs          # 对拍：扫描游戏 BepInEx/config/DeskrawlProbe 下含算子记录的归档
node tools/replay-wl.mjs --archive 20261231T032021032Z_Sorcerer-70 --verbose
node tools/replay-wl.mjs --root <readout 根目录> --limit 50 --json
node tools/replay-bqa.mjs --archive 20261231T032021032Z_Sorcerer-70   # wl→bqa 串联（33 通过/8 未决/0 失败；可加 --verbose）
```

对拍退出码 0 表示全部通过。需要本机存在游戏 readout 归档（默认路径见 `tools/replay-wl.mjs` 顶部）。本机当前仅有新构建归档 `20261231T032021032Z_Sorcerer-70`（`ac597e35…`）；旧构建 4 档 4949/4949 为历史记录，已随旧归档移除。

## 对拍口径

- **记录只提供跨函数操作数**：`bov/vm/vn/player_bpv/bpy/gcr` 的返回值与入参由 `native-operands.jsonl` 喂给内核；控制流、算术顺序、float/double 落点与取整全在 `kernel/src/damage/wl.js`（新名对照见 `rebuild-wl §1`；trace 事件名 `character_bpv_return` 等为探针协议名，不随函数改名）。受击链在 `kernel/src/damage/bqa.js`，由 `tools/replay-bqa.mjs` 串联实跑（见下）。
- **校验点**：
  1. `base = mst + AttackScaling.baw(level)`（旧 `bah`）与记录中的 `bov.scaling` 一致；
  2. `vn.input == Math.Trunc(bov.result * vm.result)`（double 截断，`vn.input` 为记录值）；
  3. `vm.damageType`、`vn` 的 `canCrit/isDirect` 与 `wl_enter` 一致；`bpv/bpy/gcr` 的 caster/target/ability/damageType 与记录一致；
  4. `gcr` 调用次数与 `gcr_return` 记录一一对应（`IsDirect && caster 非空且 isPlayer` 时调用）；
  5. 最终 `Math.Round` 结果与 `events.jsonl` 中对应非 DOT 伤害事件的 `damage.amount` 精确相等，`crit` 与 `raw_damage_type` 一致。
- **受击链（`bqa.js`）**：`tests/bqa.test.js` 50 条分支单测覆盖（入口否决/免疫/闪避/易伤 ×1.3/`bqt`/下限 1/`bma` 吸收/扣血/表现门/`bqq` 免死/`bqr`/`bre`/返回值，及 Player/Enemy 包装）；状态层/属性/事件/表现走 `rt` 注入。`tools/replay-bqa.mjs` 已将 wl 输出串入 bqa 并对齐快照 HP/observations：**通过 33（全为致死命中）/未决 8（`returned=false` 缺目标 `stat(22)` 与 `Random.value`）/失败 0**；目标属性未归档，33 条通过是流程/致死结果通过，不是精确受击数值对拍（详见 `docs/recon/replay-bqa.md`）。
- **随机系数**：Unity `Random.Range(0.9f, 1.1f)` 的抽样值未被探针记录，由事件 `amount` 反推 `r = amount / (vn.result × player_bpv × bpy × gcr × msq × (parent.msv×vf))`，独立校验 `r ∈ [0.9f, 1.1f]`，再回代内核算术并用 `Math.Round` 精确命中 `amount`。
- **归档配对**：`wl_seq` 相同的算子记录为一组；一次 wl 调用可循环命中多个目标，组内每个 `vn_return` 轮次对应一条非 DOT 伤害事件（逐轮配对；旧档 1 轮/组兼容）；`wl_seq=0` 的记录（DOT 等 wl 之外调用）不在 `wl` 对拍范围（DOT 见 U-022）。
- **口径备注**：`native-operands.jsonl` 实测 **350 行**（`readout-coverage §1`；`newbuild-readout-validation §2` 的 325 为旧计数/漏计，以覆盖审计为准）；`readout-coverage` 的覆盖矩阵显示 `wl` 编排 R、`children.js` 22 导出仅单测、`bqa` 在 `replay-wl` 中为桩（由 `replay-bqa` 串联，33 通过/8 未决/0 失败；目标属性中性假设、非精确数值）。
- 详细证据与边界见 `docs/recon/trace-findings.md`、`docs/recon/readout-coverage.md`、`docs/recon/replay-bqa.md`、`docs/specs/damage-effect-wl.md` §7/§8。

## 数据与参考

只读参考（仓内相对路径）：`../ground/`（SO 表、schema 锚点、docs 02/03/05）、`../probe/`（探测能力库、归档格式与实机归档）、`../engine/` 与 `../truth/`（旧引擎语义对照，只读）。`kernel/` 不改这些目录，也不 import `../engine/`；需要新证据（反汇编、探针字段、归档）时在 `docs/03-unresolved.md` 立项并在 `docs/requests/` 写请求，交给对应 owner（`probe/` / `mod/` / `ground/`）。数据层现状与生成器方案见 [`docs/data/README.md`](docs/data/README.md)。
