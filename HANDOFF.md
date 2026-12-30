# 交接 · 2026-12-30（wl 子函数层 / 受击规格 / 数据生成器）

## 做了什么

1. **`DamageEffect.wl` 首发算术链**：`kernel/src/damage/wl.js#wl`（含 `bqa` 后同步调用点 `msj→死亡回调→c.va→荆棘→bqf/wp/gdu→ged/ve`，`rt` 可选钩子）；`tools/replay-wl.mjs` 真实归档对拍；规格 `docs/specs/damage-effect-wl.md`。
2. **wl 子函数层**：`kernel/src/damage/children.js` 22 个导出（`bad/baf/bpuIndex/bpu/boq/fxd/fwk/bov/vb/vi/vj/vf/vh/vq/vm/gcu/playerBpz/bpz/bpy/bpr/bpf/vn`）；规格 `docs/specs/wl-children.md`；单测 `tests/children.test.js`（43 条）。`gby/gcw/gcr/bli/blh/bpv` 整函数未闭合，留 `rt` 回调。
3. **受击链规格**：`docs/specs/character-bqa.md` 闭合 `Character.bqa` / `Player.bqa` / `Enemy.bqa`、`bqe/bqd/bpm/bos/bll/bqb/bqc/bqp` 与回调顺序；U-015/U-020 移入 closed；对应实现 `kernel/src/damage/bqa.js` 待落。
4. **归档对拍分析**：`docs/recon/trace-findings.md`（wl 真实归档不变量）、`docs/recon/child-findings.md`（vm/bpz/bpy/cbpv/pbpv 公式候选 100% 命中、`vn` 暴击倍率分组、额外 `bov(0.3)`/`Z/Y` 记录归属悬案）。
5. **数据生成器**：`tools/gen-data.mjs`（`--check/--self-check/--archive`）→ `kernel/data/generated/abilities.json`（AbilityData 140 / effects 267 / damage_effects 105）与 `_unresolved.json`（314 条全为 asset_refs）；口径见 `docs/data/README.md` §9。
6. **登记表与台账**：`docs/01-函数清单.md`、`docs/02-落区登记表.md`（D-01…D-28、E-01…E-05）、`docs/03-unresolved.md`（U-001…U-034；open 28 / closed 6；新增 U-024…U-034）；`README.md` 重写。
7. **探针请求**：`docs/requests/probe-readout-v2.md`（spec-wl P0 23 项 + P1 9 项；trace-analyst 归档侧补记 §6；spec-bqa 受击层打点追加）。

## 验证基线（2026-12-30 18:42，本机）

- `node --test tests/` → **55 pass / 0 fail**（`math` + `wl` + `children`）。
- `node tools/replay-wl.mjs`（默认扫描全部含算子记录的归档）→ **4 档共 4949/4949 通过**：`20261230T005322881Z_Sorcerer-70` 1130/1130、`20261230T005441804Z_Sorcerer-70` 2505/2505、`20261230T102634531Z_Sorcerer-70` 276/276、`20261230T102811751Z_Monk-70` 38/38（`wl` 闭式；B2/额外 Z/Y 非 wl 闭式，残留计数，见规格 §6。`trace-findings.md`/`child-findings.md` 仅基于前两档）。
- `node tools/gen-data.mjs --check` → OK；生成确定性（两次哈希一致）。
- 引用一致性：01/02/03/README 中全部 `U-nnn` 引用在 03 有定义。

## 未决项（详见 `docs/03-unresolved.md`，优先序见其 §F）

- **状态层与表项**：`blh` 状态遍历、`bli/bcg`（U-007）、`Player.bpv/gcw`（U-004）、`gby/pql` 表项（U-009）、`gcr/por`（U-010）、`gcd/gdq`（U-006/U-028）；需探针 P0 的运行时记录。
- **属性与数据**：`boi/boh`（U-030）、`Player.fvh` 选择（U-001）、`Character.bov`（U-002）、`AttackScaling` 解码（U-025）、效果指针→节点（U-026）。
- **受击/入口**：`bqa.js` 未实现（规格已闭合）；DOT 实参（U-022）、处决门禁（U-019）、回调（U-018）、SHF 样本（U-017）、荆棘无 Player 目标归档（U-016）。
- **对拍口径**：`children` 未接真实归档（U-032）；`parent.msv`/`vf` 未记录（U-027）；`Random.Range` 抽样未记录（U-024）；B2/额外 `Z/Y` 归属（U-034）；`vn` 暴击倍率 aura 组 1 ULP 与 T42 `+0.96` 归 `gcd`（U-033）。
- 已知文档口径：`docs/specs/character-bqa.md` §10 已改为引用 U-030（U-014 由 `wl-children §1` 闭合）；`docs/02` D-28 登记 B2 悬案。

## 下一步

1. 推动 Probe 落地 `probe-readout-v2`（P0）并重采归档；用新算子记录把 `children` 接入 `replay-wl`（U-032）做逐操作数对拍。
2. 落 `kernel/src/damage/bqa.js`（按 `character-bqa.md`）与 `kernel/src/status/controller.js` 骨架（`blg/blf/bll/bla`），先以单测锁行为。
3. 扩展 `gen-data.mjs` 至 `StatusEffectData` / `TalentEffects` / `EquipmentEffects` / `RuneData` 等表，闭合 U-025/U-026。
4. `docs/02` 的 E-nn 效果类别逐条核登（当前 E-01…E-05 为待核占位）。
5. 纪律：提交 `type(scope): 中文`，默认不 push；生成物只由 `tools/gen-data.mjs` 产出；参考仓只读。
