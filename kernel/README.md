# Deskrawl-Kernel · 精确内核

《Deskrawl》伤害计算层的确定性内核：按游戏原代码（`GameAssembly.dll` 反汇编）逐函数 1:1 重实现，用实机归档（readout 的算子记录与伤害事件）逐操作数对齐。结构定位与纪律见 [`AGENTS.md`](AGENTS.md)；整仓规则见仓库根 `AGENTS.md`。文中路径相对本目录（`kernel/`），外部输入位于 `../ground/` 与 `../probe/`。

## 定位与验收

- **第一目标**：每个伤害数字都算对——逐函数逆向重实现，逐操作数对拍；未算对、无证据的进入未决，不标为通过。
- **第二目标**：以战斗模拟还原周期伤害；与游戏长期一致只作方向，不作验收承诺。
- **第三目标**：成为重制版游戏。
- 与 `../engine/` 平级：`engine/` 是现行评分门面，`kernel/` 是精确内核；评分切换按路径的依赖闭包认证，与目录归属无关。
- 只读 `../ground/` 与实机归档；不 import `../engine/`；不实现界面、求解或内存钩子。

## 目录

| 路径 | 内容 |
|---|---|
| `src/` | 内核模块：`math.js`（f32 / 截断 / 五成双舍入）、`damage/wl.js`（出手链）、`damage/children.js`（`wl` 首发子函数）、`damage/bqa.js`（受击链）、`damage/new-mechanics.js`（新机制闭式） |
| `data/generated/` | `tools/gen-data.mjs` 由 SO 表生成的内核数据（勿手改） |
| `tests/` | `node:test` 单测 |
| `tools/` | `gen-data.mjs`（生成与校验）、`replay-wl.mjs`、`replay-bqa.mjs`（实机归档回放） |
| `docs/specs/` | 函数级规格：`damage-effect-wl.md`、`wl-children.md`、`character-bqa.md`、`new-mechanics.md`、`attribute-ledger.md`、`status-behavior.md` |
| `docs/recon/` | 逆向与对拍记录：构建重锚、归档覆盖、回放报告、能力评估 |
| `docs/requests/` | 样本与字段请求（新机制、属性账本、状态行为、Probe 归档） |
| `docs/01-函数清单.md` · `docs/02-落区登记表.md` · `docs/03-unresolved.md` | 函数落区与未决台账；未决以 `03-unresolved.md` 为准 |
| `docs/data/README.md` | 数据层口径：SO 表、生成物、归档与未决 |
| `docs/workflow.md` · `HANDOFF.md` | 周期推进协议与交接一页 |

## 运行与校验

在 `kernel/` 目录执行：

```powershell
node --test tests/                      # 单测
node tools/gen-data.mjs --check         # 生成物与 SO 表一致
node tools/gen-data.mjs --self-check    # 用实机归档自校验生成物
node tools/replay-wl.mjs                # wl 对拍（默认扫描游戏 readout 根）
node tools/replay-bqa.mjs               # wl → bqa 串联回放
```

`gen-data.mjs` 默认读取 `../ground/data/so_dump`、`../ground/data/schema`、`../ground/docs`，可用 `DESKRAWL_GROUND` 覆盖；`dump.cs` 与 `script.json` 不入 git，需在本地生成。对拍需要本机存在游戏 readout 归档，默认路径见 `tools/replay-wl.mjs` 顶部。

## 对拍口径

- 记录提供跨函数操作数（`bov/vm/vn/player_bpv/bpy/gcr` 等的返回值与入参由 `native-operands.jsonl` 喂入）；控制流、算术顺序、float / double 落点与取整由内核决定。
- 校验点：
  1. `base = mst + AttackScaling` 与记录中的 `bov.scaling` 一致；
  2. `vn.input == Math.Trunc(bov.result * vm.result)`；
  3. `vm.damageType`、`vn` 的 `canCrit / isDirect` 与 `wl_enter` 一致；`bpv / bpy / gcr` 的 caster / target / ability / damageType 与记录一致；
  4. `gcr` 调用次数与 `gcr_return` 记录一一对应；
  5. 最终 `Math.Round` 结果与 `events.jsonl` 中对应非 DOT 伤害事件的 `damage.amount` 精确相等，`crit` 与 `raw_damage_type` 一致。
- 随机系数：`Random.Range(0.9f, 1.1f)` 的抽样值由事件 `amount` 反推，校验 `r ∈ [0.9f, 1.1f]` 后回代并用 `Math.Round` 精确命中 `amount`。
- 归档配对：`wl_seq` 相同的算子记录为一组；一次 wl 调用可循环命中多个目标，组内每个 `vn_return` 轮次对应一条非 DOT 伤害事件；`wl_seq=0` 的记录（DOT 等 wl 之外调用）不在 `wl` 对拍范围。
- 受击链 `bqa.js` 由 `tools/replay-bqa.mjs` 串联回放，状态层 / 属性 / 事件 / 表现经 `rt` 注入；未归档目标属性按中性假设，通过以流程与致死结果为准，非精确受击数值对拍。

## 数据入口

只读参考：`../ground/`（SO 表、schema 锚点、docs 02/03/05）、`../probe/`（探测能力库、归档格式与实机归档）、`../engine/` 与 `../truth/`（旧引擎语义对照）。需要新证据（反汇编、探针字段、归档）时在 `docs/03-unresolved.md` 立项并在 `docs/requests/` 写请求，交给对应 owner（`probe/` / `mod/` / `ground/`）。
