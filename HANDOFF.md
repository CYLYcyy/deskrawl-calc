# 交接 · 2026-12-31（新构建重锚 / 登记表回填 / 数据与探针口径）

## 做了什么（三轮）

1. **1.0.5 内核 / 规格 / 对拍 / 数据（12-30）**：`kernel/src/damage/wl.js#wl`；`kernel/src/damage/children.js` 22 导出；`kernel/src/math.js`；规格 `docs/specs/damage-effect-wl.md`、`wl-children.md`、`character-bqa.md`；对拍 `tools/replay-wl.mjs`；归档分析 `docs/recon/trace-findings.md`、`child-findings.md`；数据生成器 `tools/gen-data.mjs` → `kernel/data/generated/*`（`docs/data/README.md` §9）；三表 `docs/01`/`02`/`03`（U-001…U-042）；探针请求 `docs/requests/probe-readout-v2.md`。
2. **新构建影响评估（12-31，task-15）**：游戏更新（GameAssembly `a70ffe4a…`→`ac597e35…`）；Reverse 重导 SO 与 `dump.cs`。新增 `Mastery`（16 小 + 7 大加成、`ii.eme()` 候选聚合）、`EquipmentEffect_DivineRing4`（ControlledBonus/SlowedBonus）、Hydra 状态组（`SlaveHydraMireMiasma`/`WorldBossHydraDialogue`/`WorldBossHydraVenom`）、符文/技能数值改动、新常量簇；新构建下 Probe 0.1.0 启动即 `NOT READY`（`docs/recon/observation-capability.md`）。产出 `docs/recon/new-mechanics-impact.md`；02 增 D-29…D-32；03 增 U-035…U-042。
3. **新构建重锚与回填（12-31，task-11/12/14/18）**：三份规格全量重锚到新名/新 RVA（语义变化 0，映射见 `docs/recon/rebuild-wl.md` §1、`rebuild-bqa.md` §4/§11）；`gen-data` 按新 SO 重生成（`AbilityData` 146 条，`_unresolved` 325；见 `docs/data/README.md` §9）；探针新构建重锚请求 `docs/requests/probe-newbuild-reanchor.md`；三表回填：01 函数名/新 RVA/新闭合谓词，02 版本重锚注记与 D-29…D-32，03 U-003/U-016/U-042 闭合、新增 U-043（未映射项）/U-044（Monk 自校验失配）；根 `README.md` 更新。

## 验证基线（12-31，本机）

- `node --test tests/` → **55 pass / 0 fail**（`math` + `wl` + `children`；旧构建闭式，尚未按新构建重跑实机）。
- `node tools/replay-wl.mjs`（旧构建归档，1.0.5）：`wl` 闭式通过（含 `20261230T005441804Z_Sorcerer-70` 2505/2505、`20261230T102811751Z_Monk-70` 38/38；B2/额外 `Z/Y` 非 wl 闭式，残留计数）。
- `node tools/gen-data.mjs --check` → 两行 `[check] OK`（新 SO）；`--self-check` 旧档 Sorcerer 2505/2505、Monk 38/38 失配（旧 SO 同样失配 → U-044）；`build_gate = stale_archive`（归档全为旧构建）。
- 新构建自校验：新 SO 下对旧归档 2505/2505 组吻合（兼容性回归）；**新构建无实机归档**，新版本数值未验收。

## 未决项（详见 `docs/03-unresolved.md`，优先序见其 §F；open 35 / closed 9）

- **新构建阻塞**：U-038 探针 `NOT READY`（按 `probe-newbuild-reanchor.md` 重锚；events 协议偏移按新对象布局复核）；U-039 kernel/src 注释仍用旧符号/旧字段偏移（已在 `wl.js`/`children.js` 头部加版本锚点并更新常量/函数址注释；公式与语义不随构建改写，`rebuild-wl §4` 其余为文档向清理）；U-043 新构建未映射/仅调用点映射项。
- **新版本机制**：U-035 Mastery 注入点；U-036 DivineRing4 触发/公式；U-040 `ConditionalDamage.Multiplicative` 语义；U-037 Hydra 状态组（含 DOT `WorldBossHydraVenom`）；U-041 新效果类；U-044 Monk 失配。
- **旧线数值**：`Player.bqk` 覆写（U-004）、表项与属性（U-009/U-030）、暴击链（U-006/U-007/U-008/U-028/U-033）、状态层（U-012/U-021/U-022）、`gcr`（U-010）、额外 `bpl(0.3)+bqn` 对归属（U-034）、`children` 对拍（U-032）、运行时补记（U-024/U-027）、SHF 样本（U-017）、数据层残余（U-025/U-026/U-031）。

## 下一步

1. Probe 按 `docs/requests/probe-newbuild-reanchor.md` 换新名/新 RVA/新 HP 字段偏移重锚，产出新构建归档（Sorcerer / Monk）→ 新构建 `replay-wl` 与 observations；解 U-038。
2. `kernel/src` 保留旧名/rt 键（已注明版本锚点）；随后 `children` 接真实归档（U-032），并按已闭合的 `character-bqa.md` 落 `bqp` 受击模块（`bqa.js`，规格已闭，不依赖探针）。
3. 反汇编 `ii.eme()/emd()` 调用方（U-035）、`EquipmentEffect_DivineRing4.cer` 与 `Player.bqk`/`vq` 条件链（U-036/U-040）、Hydra 行为（U-037）、新效果类（U-041）、未映射函数（U-043）。
4. 02 的 E-01…E-05 效果类别逐条核登；数据层继续 `StatusEffectData`/`TalentEffects`/`EquipmentEffects` 覆盖。
5. 纪律：提交 `type(scope): 中文`，默认不 push；生成物只由 `tools/gen-data.mjs` 产出；参考仓只读；旧混淆名/旧 RVA 不作跨版本接口。
