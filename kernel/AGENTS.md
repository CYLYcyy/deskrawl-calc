# Deskrawl-Kernel · 精确内核 · 结构一页

> 本目录（`kernel/`）的结构性文档，约束 `kernel/` 内的工作。
> 整仓的目标与边界见仓库根 `AGENTS.md`；本文件只写内核自己的定位、参考与纪律。
> 不含数值；分析过程在 `docs/`。

## 0. 定位

**一句话**：把《Deskrawl》的**整个伤害计算层**按游戏原代码（`GameAssembly.dll` 反汇编）逐函数重实现为一个确定性内核——
从属性账本到出手（`DamageEffect.wl`）、受击（`Character.bqa`）、状态行为、DOT/引爆/处决/荆棘/仆从；
全职业、全技能、全天赋、全符文套装/装备效果各有**明确落点**，并与游戏内读数**逐操作数**对齐。

**阶段目标（2026-12-31 用户定调）**：
1. **第一目标（当前全部投入）：每个伤害数字都要算对**——逐函数从游戏原代码逆向重实现伤害链，逐操作数对拍；没算对的、没证据的进 `unresolved`，不算“通过”。
2. 第二目标：用战斗模拟还原周期伤害（以当前游戏本地为准；长期与游戏永远一致几乎不可能，只作方向、不作验收承诺）。
3. 第三目标：成为全新的重制版游戏。

**整仓位置（2027-01-02 并入）**：本目录已作为 `deskrawl-calc/kernel/` 并入整仓，与 `engine/` **平级、并行演进**；不再有「以后迁入」这一步，替换方式是**按路径的依赖闭包认证后切换评分**（也可长期并存，由差分与分歧率决定）。`engine/` 是现行拟合引擎（推测成果，只作语义对照，不是本目录的真源、不作验收基准）；冲突时以反汇编、`ground/` 的 SO 与探针归档为准。

**边界（只做 L1 计算层）**

| 做 | 不做 |
|---|---|
| 反汇编伤害相关函数 → 内核函数（1:1 镜像） | 界面 / 桌面 / 需求文档 / 配装求解（`engine/solver`、`mod/`、`web/` 的事） |
| SO 表 → 内核数据（生成物） | 采集器与钩子（`probe/` 的事） |
| readout 归档 → 验收回归 | 数据抽取工具与静态表管理（`ground/` 的事） |
| 函数清单 / 落区登记表 / unresolved 台账 | 拟合式“乘区”——没有读点的效果不进公式 |

## 1. 参考（全部为仓内相对路径）

| 位置 | 可参考什么 |
|---|---|
| `../ground/` | `data/so_dump/*.json`（AbilityData / StatusEffectData / TalentEffects / EquipmentEffects / RuneData / RuneSetData / ItemData / GemData …）、`data/schema/{aliases.json,rva_audit.json,rva_audit_docs.json}`、`docs/02/03/05`（StatType、DamageType、字段结构）；`dump.cs`/`script.json` 体量大、不入 git，按 manifest 在本地生成 |
| `../probe/` | `docs/research/FORWARD-DAMAGE.md`（伤害链规格蓝本）、`docs/SCHEMA.md`（归档格式）、`Core/NativeOperandTrace.cs`（算子钩子）、`Core/ObscuredValue.cs`（混淆值解码 + 测试向量）、`tools/forward/il2cpp_audit.py`；readout 归档在游戏目录 `BepInEx\config\DeskrawlProbe\readout\` |
| `../engine/` · `../truth/` · `../mod/` | 产品侧**只读对照**：engine 的语义、truth 的玩家向机制账本、mod 的观测判定与展示 |

- 只读以上目录，**不改它们**；需要新证据（新反汇编、新探针字段、新归档）：写成请求放到 `docs/requests/` 并在 `docs/03-unresolved.md` 立项，交给对应 owner（`probe/` / `mod/` / `ground/`）。
- **不搬 `engine/` 的乘区实现**（`hitZones` / `vsMultiplier` / `critDamage` 那套手工拼接）——那是被内核替换的对象。

## 2. 纪律

- 提交：`type(scope): 描述`（中文，写清改了什么 / 为什么 / 怎么验）；做完一小块就提交；**默认不 push**。
- `kernel/` 只读 `../ground/` 与实机归档；**不得 import `../engine/`** 或读产品私有数据；规格与结论只引反汇编 / RVA / 归档，不引 `engine/` 代码行。
- 不在 `kernel/` 里做界面、求解或读内存钩子（那是 `mod/`、`engine/solver`、`probe/` 的事）。
- 生成物不得手改，只由 `tools/gen-data.mjs` 产出（默认读 `../ground/`，`DESKRAWL_GROUND` 可覆盖）。
- 同一信息不得有两个可写入口。
- 不确定不写成结论：给 RVA / 字段路径 / 归档证据，或标红进 `docs/03-unresolved.md`。
- 文档只写两类数字：① 带真源出处的机制结论；② 指向真源的指针。不写会过期的过程元数字。
- **能不写门禁就不写门禁**：门禁只留真正会反复出错的硬约束；写作纪律能守住的，不加校验脚本。
- 临时探针 / 日志 / 截图放 `.audit/`（gitignore）。
- 交接：一页 `HANDOFF.md`（做了什么 / 验证基线 / 未决项 / 下一步）；旧交接删、历史在 git log。
- 验证入口：`node --test tests/`（本目录内）；`node tools/replay-wl.mjs`、`node tools/replay-bqa.mjs` 对真实归档回放；`node tools/gen-data.mjs --check` 校验生成物。

## 3. 推进方式

第一目标（每个伤害数字都要算对）的周期 C0…C5、角色写范围、任务包契约与 session 推进协议见 `docs/workflow.md`；当前周期进度与任务见 `HANDOFF.md`。本文件只保留结构定位与纪律。
