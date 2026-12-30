# Deskrawl-Kernel

《Deskrawl》伤害计算层的确定性内核：按游戏原代码（`GameAssembly.dll` 反汇编）逐函数 1:1 重实现，
用真实游戏归档（readout 的算子记录与伤害事件）做逐操作数对齐。定位与边界见 `AGENTS.md`。

## 当前里程碑：`DamageEffect.wl`

已实现 `kernel/src/damage/wl.js#wl`：出手入口，从 `AttackScaling` 到 `bqa` 调用的首发算术链，
以及 `bqa` 之后的同步调用点（`msj` 去重 → 死亡回调 → `c.va` → 荆棘第二发 → `bqf/wp/gdu` →
`ged/ve`），后者以 `rt` 可选钩子接入，对拍不提供即 no-op。真实归档对拍已全量通过。
函数规格以 `docs/specs/damage-effect-wl.md` 为准（按 `wl.asm` 指令顺序；与 FORWARD-DAMAGE §15 冲突处
按规格 §7 校正）。

```
kernel/src/math.js             f32 / truncTowardZero / roundHalfEven（C# Math.Round 五成双）
kernel/src/damage/wl.js        wl(req, rt)：首发 + 荆棘第二发 + bqa 后同步调用点
tests/                         node:test 单测（数学函数 + wl 控制流/边界）
tools/replay-wl.mjs            真实归档对拍（算子记录 → 内核 → 事件 amount）
docs/specs/damage-effect-wl.md 函数规格（反汇编依据、操作数、已确认边界）
docs/data/README.md            SO 表 / readout 归档 / manifest 数据层指针
docs/01-函数清单.md            反汇编函数 → 内核落点
docs/02-落区登记表.md           读文档 → 公式落点 → 归档证据
docs/03-unresolved.md          未决台账
docs/recon/trace-findings.md   归档对拍分析（真实归档全量不变量与边界证据）
```

## 快速开始

```powershell
node --test tests/          # 单测
node tools/replay-wl.mjs    # 对拍：默认扫描游戏 BepInEx/config/DeskrawlProbe 下全部含算子记录的归档
node tools/replay-wl.mjs --archive 20261230T005441804Z_Sorcerer-70 --verbose
node tools/replay-wl.mjs --root <readout 根目录> --limit 50 --json
```

对拍退出码 0 表示全部通过。需要本机存在游戏 readout 归档（默认路径见 `tools/replay-wl.mjs` 顶部）。

## 对拍口径

- **记录只提供跨函数操作数**：`bov/vm/vn/player_bpv/bpy/gcr` 的返回值与入参由 `native-operands.jsonl`
  喂给内核；控制流、算术顺序、float/double 落点与取整全在 `kernel/src/damage/wl.js`。
- **校验点**：
  1. `base = mst + AttackScaling.bah(level)` 与记录中的 `bov.scaling` 一致；
  2. `vn.input == Math.Trunc(bov.result * vm.result)`（double 截断，`vn.input` 为记录值）；
  3. `vm.damageType`、`vn` 的 `canCrit/isDirect` 与 `wl_enter` 一致；`bpv/bpy/gcr` 的 caster/target/ability/damageType 与记录一致；
  4. `gcr` 调用次数与 `gcr_return` 记录一一对应（`IsDirect && caster 非空且 isPlayer` 时调用，只做类型检查）；
  5. 最终 `Math.Round` 结果与 `events.jsonl` 中对应非 DOT 伤害事件的 `damage.amount` 精确相等，
     `crit` 与 `raw_damage_type` 一致。
- **随机系数**：Unity `Random.Range(0.9f, 1.1f)` 的本轮抽样值未被探针记录，由事件 `amount` 反推
  `r = amount / (vn.result × player_bpv × bpy × gcr × msq × (parent.msv×vf))`，独立校验 `r ∈ [0.9f, 1.1f]`，
  再回代内核算术并用 `Math.Round` 精确命中 `amount`。`randomRange` 在核心里仍按 `f32(0.9), f32(1.1)` 传入。
- **归档配对**：`wl_seq` 相同的算子记录为一组（探针在 `wl` 入口置 `wl_seq`、返回后清 0，组内包含 wl 同步调用期间
  的嵌套记录）；组与非 DOT 伤害事件按顺序一一配对。`wl_seq=0` 的记录（DOT 等 wl 之外调用）不在本里程碑范围。

## 已知边界（详见 `docs/specs/damage-effect-wl.md` 与 `docs/03-unresolved.md`）

- **`parent.msv` 与 `c.vf` 未被探针记录**：`wl_enter.msv` 是 `ctx+0xA8`，而公式用的是 `parent(+0x18)+0xA8`；
  `vf` 返回值也无记录。归档内 `wl_enter.msv` 全为 1；对拍以 `ctx.msv` 代理 `parent.msv`、`vf=1`。
  乘积 `parent.msv × vf` 的落点已由隐含 `r` 全量落在 `[0.9f, 1.1f]` 约束（任何非 1 因子都会把 `r` 推出区间），
  但两个单项无法分离——待探针补记。
- **暴击触发的额外效果不在 `wl` 闭式**：大归档中 `vn.crit=1` 的 wl 在首发之后还会出现额外的 `player_bpz/bpy` 对与
  第二发 `bov(base_damage=0, scaling=0.3)`（`vn.crit=0` 的全部没有），而事件 `amount` 仍只等于首发。
  `wl` 本体只调 1 次首发 `bov/vm/bpv/bpy` 与 1 次荆棘 `target.bpv`；规格 §8 已确认这组额外记录属于
  `bqa`/状态层或被 `bqa` 触发的嵌套 `wl`（`c.va`/`ged`→`ve`），不在 `wl` 闭式内；对拍只消耗首发记录，
  剩余记录在报告中计数（大归档剩 1399 组 `bov`/`bpy` 对，与 1399 条暴击 wl 一一对应）。
- **荆棘第二发**：当前归档的 wl 目标均为敌人（`actor-1`），未触发 Player 目标分支；该分支由单测覆盖控制流，
  待有 Player 目标归档再对拍。
- **`SourceHitFraction > 0` 分支**：当前归档全部为 0，仅单测覆盖。按反汇编是 `(double)msr * (double)fraction * (double)msq`
  三次 double 连乘后交 `Math.Round`（见 `tests/wl.test.js` 判别向量）。
- **`vn` 内部**（暴击、forced crit、`Player.gcd` 等）与 `gcr` 内部行为不在本里程碑，仅以记录返回值接入。
- 探针 `event.raw_damage_type` 与 `vm.damage_type` 当前同源枚举；`bqa` 在此阶段以事件 `returned` 透传返回值，
  未实现其内部（状态、暴击、击杀等）；`bqa` 之后的同步调用点（`va/bqf/wp/gdu/ged/ve`）归档未记录，
  核心里按规格 §2.6 顺序调用可选钩子，对拍时为 no-op。

## 数据与参考仓

只读参考仓：`C:\Code\Deskrawl-Reverse`（SO 表与 schema）、`C:\Code\DeskrawlProbe`（探针与归档格式）、
`C:\Code\deskrawl-calc`（旧引擎语义对照）。本仓不改参考仓；数据层现状与生成器方案见 `docs/data/README.md`。
