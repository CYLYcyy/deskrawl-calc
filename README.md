# Deskrawl-Kernel

《Deskrawl》伤害计算层的确定性内核：按游戏原代码（`GameAssembly.dll` 反汇编）逐函数 1:1 重实现，
用真实游戏归档（readout 的算子记录与伤害事件）做逐操作数对齐。定位与边界见 [`AGENTS.md`](AGENTS.md)。

## 当前状态

**已实现（有单测）**

- `kernel/src/math.js`：`f32` / `truncTowardZero` / `roundHalfEven`（C# `Math.Round` 五成双）。
- `kernel/src/damage/wl.js#wl`：出手入口 `DamageEffect.wl` —— 从 `AttackScaling` 到 `bqa` 的首发算术链，
  以及 `bqa` 之后的同步调用点（`msj` 去重 → 死亡回调 → `c.va` → 荆棘第二发 → `bqf/wp/gdu` → `ged/ve`），
  后者以 `rt` 可选钩子接入，对拍不提供即 no-op。
- `kernel/src/damage/children.js`：wl 首发闭式子函数 22 个导出
  （`bad/baf/bpuIndex/bpu/boq/fxd/fwk/bov/vb/vi/vj/vf/vh/vq/vm/gcu/playerBpz/bpz/bpy/bpr/bpf/vn`），
  含暴击乘区、目标侧 `bpy/bpz/gcu`、属性/护盾/标签表式；`gby/gcw/gcr/bli/blh/bpv` 与
  `Player.gdq/gcd/gbh/bps/fvh`、`Character.bov` 未闭合，经 `rt` 回调（缺必需回调抛 `TypeError`，不伪造）。
- 单测：`tests/math.test.js`、`tests/wl.test.js`、`tests/children.test.js`。

**规格已闭合、实现待落**

- `Character.bqa` 受击链（入口否决 / 闪避 / `blg` / 易伤 ×1.3 / `blf` / `bqe` / 下限 1 / `bll` / 扣血 /
  表现门 / `bqb` 免死 / `bqc` / `bqp` / 返回语义，以及 `Player.bqa`、`Enemy.bqa` 包装）——
  规格见 [`docs/specs/character-bqa.md`](docs/specs/character-bqa.md)，内核落点 `kernel/src/damage/bqa.js`（待实现）。
- wl 子函数闭式见 [`docs/specs/wl-children.md`](docs/specs/wl-children.md)；wl 本体见
  [`docs/specs/damage-effect-wl.md`](docs/specs/damage-effect-wl.md)。

**数据层**

- `tools/gen-data.mjs`：SO 表（`so_dump`）→ 内核数据生成器，产出 `kernel/data/generated/abilities.json`
  （`AbilityData` × `DamageEffect` 切片）与 `_unresolved.json`；支持 `--check` 校验。
  字段口径、未决与残余见 [`docs/data/README.md`](docs/data/README.md)。
- 数据层未决：`AttackScaling`/`base_damage` 关系与通用解码（U-025）、效果指针→节点映射（U-026）、
  `SuppressVFX`/`pools`/枚举/等级模型等残余口径（U-031）。

**对拍与探针**

- `tools/replay-wl.mjs`：真实归档对拍，当前只接 `math.js`+`wl.js`，记录喂跨函数返回值；`wl` 全量通过。
- `docs/recon/child-findings.md`：两档归档对 `wl` 子函数层的复核（链顺序、`vn` 暴击倍率分组、`vm`、
  `bpz/bpy/cbpv/pbpv` 公式候选、`gcr` 恒 1.0、额外 `bov(0.3)`/`Z/Y` 对与 B2 识别）以及「归档可确认 vs
  必须新探针」清单。`children.js` 尚未接入 replay（U-032）。
- `docs/requests/probe-readout-v2.md`：Probe readout v2 补记请求（P0/P1 与归档侧最后一跳），已提，未部署。

**未闭合面（详见 [`docs/03-unresolved.md`](docs/03-unresolved.md)）**

- 数值来源：`Player.bpv` 覆写与 `pbpv` 固定 `f32(1.6)` 乘数（U-004）、`gby/bpz/gcw` 表项与写入者（U-009）、
  属性合成/虚属性（U-030）、暴击链 `gdq/bps/bcg/gcd` 与 aura 组 1 ULP（U-006/U-007/U-008/U-028/U-033）。
- 状态层：`blg/blf/bll/bla` 逐行为覆写与标志字节（U-012/U-021）。
- 受击链边界：`bqa` 规格已闭合但未实现；`[enemy+0x128]`/`Player+0x5AC` 与第二发 `Player.bpv`（U-016）、
  `Player.bqb` 回调注册者与 `+0x128` 其他写入点（U-021/U-023）。
- 暴击后额外 `bov(0.3)`（B2）与 `Z/Y` 对：不在 `wl` 闭式，候选 `c.va`→`eo.nvt`，订阅者未定位（U-034/D-28）。
- 运行时截获：`parent.msv/vf`、`Random.value/Range`、`bpr/bli`、`gby` 等（U-024/U-027）；SHF>0 无样本（U-017）；
  DOT tick/引爆（U-022，非首切片）；`c.va/c.ve` 函数体与 `cwf` 门禁（U-018/U-019）。

> 遗留文档口径：`character-bqa §10` 仍将 U-014 列为 open（其 G-03 的 `boi` 合成应为 U-030；`bad/baf` 已由
> wl-children §1 闭合）；`wl-children §9`「存疑」列表沿用旧 U 编号，以 `docs/03-unresolved.md` 为准；
> `wl-children §10.1` 的 `ctx` 字段名（`msg/msa/chain0/chain1`）与 `children.js` 实际读取（`caster/ability/parent`）不一致。

## 目录指引

| 路径 | 内容 |
|---|---|
| `AGENTS.md` | 定位、边界、纪律（唯一结构性文档） |
| `kernel/src/math.js` | f32 / 截断 / 五成双舍入 |
| `kernel/src/damage/wl.js` | `wl(req, rt)`：首发 + 荆棘第二发 + `bqa` 后同步调用点 |
| `kernel/src/damage/children.js` | wl 首发闭式子函数（22 导出） |
| `kernel/data/generated/` | `tools/gen-data.mjs` 生成物（`abilities.json`、`_unresolved.json`；勿手改） |
| `tests/` | `node:test` 单测（math / wl / children） |
| `tools/replay-wl.mjs` | 真实归档对拍（算子记录 → 内核 → 事件 `amount`） |
| `tools/gen-data.mjs` | SO 表 → 内核数据生成器（`--check`） |
| `docs/specs/damage-effect-wl.md` | `wl` 规格（反汇编依据、操作数、边界） |
| `docs/specs/wl-children.md` | wl 首发子函数规格（含 §9 校正与未决） |
| `docs/specs/character-bqa.md` | `Character/Player/Enemy.bqa` 受击链规格与关闭度 |
| `docs/recon/trace-findings.md` | 归档对拍分析（`wl` 全量不变量与边界证据） |
| `docs/recon/child-findings.md` | 归档对子函数层的复核与探针缺口 |
| `docs/requests/probe-readout-v2.md` | Probe readout v2 补记请求 |
| `docs/data/README.md` | SO 表 / readout 归档 / manifest 数据层指针与未决 |
| `docs/01-函数清单.md` | 反汇编函数 → 内核落点（RVA、状态、证据） |
| `docs/02-落区登记表.md` | 机制/效果 → 落点 → 数据来源 → 状态（D-nn / E-nn） |
| `docs/03-unresolved.md` | 未决台账（U-nnn，编号稳定；含已闭合 E 段） |

## 快速开始

```powershell
node --test tests/                # 单测（math + wl + children）
node tools/gen-data.mjs --check   # 校验生成物与 so_dump 一致
node tools/replay-wl.mjs          # 对拍：扫描游戏 BepInEx/config/DeskrawlProbe 下含算子记录的归档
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
  4. `gcr` 调用次数与 `gcr_return` 记录一一对应（`IsDirect && caster 非空且 isPlayer` 时调用）；
  5. 最终 `Math.Round` 结果与 `events.jsonl` 中对应非 DOT 伤害事件的 `damage.amount` 精确相等，
     `crit` 与 `raw_damage_type` 一致。
- **随机系数**：Unity `Random.Range(0.9f, 1.1f)` 的抽样值未被探针记录，由事件 `amount` 反推
  `r = amount / (vn.result × player_bpv × bpy × gcr × msq × (parent.msv×vf))`，独立校验 `r ∈ [0.9f, 1.1f]`，
  再回代内核算术并用 `Math.Round` 精确命中 `amount`。
- **归档配对**：`wl_seq` 相同的算子记录为一组；组与非 DOT 伤害事件按顺序一一配对；`wl_seq=0` 的记录
  （DOT 等 wl 之外调用）不在 `wl` 对拍范围（DOT 见 U-022）。
- 详细证据与边界见 `docs/recon/trace-findings.md`、`docs/specs/damage-effect-wl.md` §7/§8。

## 数据与参考仓

只读参考仓：`C:\Code\Deskrawl-Reverse`（SO 表与 schema）、`C:\Code\DeskrawlProbe`（探针与归档格式）、
`C:\Code\deskrawl-calc`（旧引擎语义对照）。本仓不改参考仓；需要新证据（反汇编、探针字段、归档）时在
`docs/03-unresolved.md` 立项并在 `docs/requests/` 写请求，交给对应仓。数据层现状与生成器方案见
[`docs/data/README.md`](docs/data/README.md)。
