# Deskrawl-Kernel · 精确内核 · 结构一页

> 本目录（`kernel/`）的结构性文档，约束 `kernel/` 内的工作。
> 整仓目标与边界见仓库根 `AGENTS.md`；本文件只写内核的定位、参考与纪律。
> 不含数值；分析过程在 `docs/`。

## 0. 定位

**一句话**：把《Deskrawl》的**整个伤害计算层**按游戏原代码（`GameAssembly.dll` 反汇编）逐函数重实现为确定性内核——从属性账本到出手（`DamageEffect.wl`）、受击（`Character.bqa`）、状态行为、DOT / 引爆 / 处决 / 荆棘 / 仆从；全职业、全技能、全天赋、全符文套装 / 装备效果各有明确落点，并与游戏内读数逐操作数对齐。

**目标（按优先级）**：
1. **每个伤害数字都算对**：逐函数从游戏原代码逆向重实现伤害链，逐操作数对拍；未算对、无证据的进入未决，不标为通过。
2. 用战斗模拟还原周期伤害（以当前游戏本地为准；长期与游戏一致只作方向，不作验收承诺）。
3. 成为全新的重制版游戏。

**在整仓中的位置**：与 `../engine/` 平级。`engine/` 是现行评分门面（以拟合模型给出产品结果），`kernel/` 是精确内核；评分切换按路径依赖闭包认证，与目录归属无关。真源为反汇编、`../ground/` 的 SO 与实机归档；冲突时以它们为准。`engine/` 只作语义对照，不作验收基准。

**边界（只做 L1 计算层）**

| 做 | 不做 |
|---|---|
| 反汇编伤害相关函数 → 内核函数（1:1 镜像） | 界面、桌面、需求文档、配装求解（`engine/solver`、`mod/`、`web/` 的职责） |
| SO 表 → 内核数据（生成物） | 采集器与钩子（`probe/` 的职责） |
| readout 归档 → 验收回归 | 数据抽取工具与静态表管理（`ground/` 的职责） |
| 函数清单 / 落区登记表 / 未决台账 | 拟合式乘区——没有读点的效果不进公式 |

## 1. 参考（相对本目录）

| 位置 | 可参考什么 |
|---|---|
| `../ground/` | `data/so_dump/*.json`（AbilityData / StatusEffectData / TalentEffects / EquipmentEffects / RuneData / RuneSetData / ItemData / GemData 等）、`data/schema/{aliases.json,rva_audit.json,rva_audit_docs.json}`、`docs/02/03/05`（StatType、DamageType、字段结构）；`dump.cs` 与 `script.json` 体积大、不入 git，按 manifest 在本地生成 |
| `../probe/` | `docs/research/FORWARD-DAMAGE.md`（伤害链规格蓝本）、`docs/SCHEMA.md`（归档格式）、`Core/NativeOperandTrace.cs`（算子钩子）、`Core/ObscuredValue.cs`（混淆值解码与测试向量）、`tools/forward/il2cpp_audit.py`；readout 归档在游戏目录 `BepInEx\config\DeskrawlProbe\readout\` |
| `../engine/` · `../truth/` · `../mod/` | 产品侧只读对照：engine 的语义、truth 的玩家向机制账本、mod 的观测判定与展示 |

- 以上目录只读，不得修改；需要新证据（反汇编、探针字段、归档）时，在 `docs/03-unresolved.md` 立项并在 `docs/requests/` 写请求，交给对应 owner（`probe/` / `mod/` / `ground/`）。
- 不搬 `engine/` 的乘区实现（`hitZones` / `vsMultiplier` / `critDamage` 等手工拼接）——那是内核替换的对象。

## 2. 纪律

- 提交：`type(scope): 描述`（中文，写清改了什么、为什么、怎么验）；做完一小块即提交；**默认不 push**。
- `kernel/` 只读 `../ground/` 与实机归档；**不得 import `../engine/`**，不得读取产品私有数据；规格与结论只引反汇编、RVA 与归档，不引 `engine/` 代码行。
- 不在 `kernel/` 内做界面、求解或读内存钩子（分别归 `mod/`、`engine/solver`、`probe/`）。
- 生成物不得手改，只由 `tools/gen-data.mjs` 产出（默认读 `../ground/`，`DESKRAWL_GROUND` 可覆盖）。
- 同一信息不得有两个可写入口。
- 不确定不写成结论：给出 RVA、字段路径或归档证据，否则标红进入 `docs/03-unresolved.md`。
- 文档只写两类数字：带真源出处的机制结论；指向真源的指针。不写过程元数字。
- 能不写门禁就不写门禁：门禁只留会反复出错的硬约束，写作纪律能守住的不加校验脚本。
- 临时探针、日志、截图放 `.audit/`（gitignore）。
- 事件动作链与新结论传播按仓库根 `WORKFLOW.md` §2–§3：内核事实先落 `docs/specs` 与 `src`，再同步单测、三表、`truth/claims` 的证据指针与未决状态；不直接改 `../probe/`、`../mod/`、`../ground/`、`../engine/`。
- 交接：一页 `HANDOFF.md`（做了什么 / 验证基线 / 未决项 / 下一步）；旧交接删除，历史在 git log。
- 验证入口（在本目录内）：`node --test tests/`；`node tools/replay-wl.mjs`、`node tools/replay-bqa.mjs` 对真实归档回放；`node tools/gen-data.mjs --check` 校验生成物。

## 3. 推进方式

第一目标的周期 C0…C5、角色写范围、任务包契约与 session 推进协议见 `docs/workflow.md`；周期进度与任务见 `HANDOFF.md`。本文件只保留结构定位与纪律。

## 4. 改动范围与规则

| 开发范式 | 范围 | 规则 |
|---|---|---|
| 内核函数实现 / 重锚 | `src/**` | 只按规格与反汇编实现；符号、偏移、RVA 对齐所据构建；无依据的依赖走 `rt` 回调并登记未决；不移植 `engine/` 的乘区实现 |
| 规格落盘 | `docs/specs/**` | 每条公式给反汇编依据、操作数顺序与边界；未闭合项给未决编号；不把推测写成已闭合 |
| 数据层 | `tools/gen-data.mjs`、`data/generated/**` | 生成物只由生成器改写；字段机械展开，不加入解释字段；改采集或映射后跑 `--check` 与 `--self-check` 并同步 `docs/data/README.md` |
| 实机对拍 | `tools/replay-*.mjs`、`tests/**` | 回放只读归档；分层输出 exact / 1-ULP / 未决；缺证据不伪造；改动须令目标用例 fail→pass 且不改坏已通过项 |
| 样本与字段请求 | `docs/requests/**`、`docs/03-unresolved.md` | 缺证据写成请求并登记未决编号；不直接改 `probe/`、`mod/`、`ground/`、`engine/` |
| 登记与交接 | `docs/01-函数清单.md`、`docs/02-落区登记表.md`、`docs/03-unresolved.md`、`HANDOFF.md` | 每次实现、闭合、新增未决同步三表；编号稳定；交接保持一页；历史看 git log |
| 测试 | `tests/**` | `node:test`；断言操作数口径与边界，不测无关内部形状 |
