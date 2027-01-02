# Deskrawl-Kernel · 伤害计算层重实现 · 结构一页

> 本仓唯一的结构性文档（系统自动注入 AI 上下文）。
> 它回答：这是什么、可以查哪里、哪些纪律不能破。
> 不含数值；不含分析过程（进 docs）。

## 0. 定位

**一句话**：把《Deskrawl》的**整个伤害计算层**按游戏原代码（`GameAssembly.dll` 反汇编）逐函数重实现为一个确定性内核——
从属性账本到出手（`DamageEffect.wl`）、受击（`Character.bqa`）、状态行为、DOT/引爆/处决/荆棘/仆从；
全职业、全技能、全天赋、全符文套装/装备效果各有**明确落点**，并与游戏内读数**逐操作数**对齐。

**阶段目标（2026-12-31 用户定调）**：
1. **第一目标（当前全部投入）：每个伤害数字都要算对**——逐函数从游戏原代码逆向重实现伤害链，逐操作数对拍；没算对的、没证据的进 `unresolved`，不算“通过”。
2. 第二目标：用战斗模拟还原周期伤害（以当前游戏本地为准；长期与游戏永远一致几乎不可能，只作方向、不作验收承诺）。
3. 第三目标：成为全新的重制版游戏。

**迁移形态**：内核与数据层成熟后**迁入 `deskrawl-calc` 仓，替代其计算引擎**（calc 的界面 / 配装求解 / 知识库 / 交付形态保留）。calc 现有引擎是**推测成果**（文档、社区数据与实测拟合的手工乘区），只作语义对照，**不是真源、不可作为验收基准**；冲突时以反汇编、SO 与归档为准。

**边界（只做 L1 计算层）**

| 做 | 不做 |
|---|---|
| 反汇编伤害相关函数 → 内核函数（1:1 镜像） | 界面 / 桌面 / 需求文档 / 配装求解 |
| SO 表 → 内核数据（生成物） | 采集器与钩子（DeskrawlProbe 的事） |
| readout 归档 → 验收回归 | 数据抽取工具（Deskrawl-Reverse 的事） |
| 函数清单 / 落区登记表 / unresolved 台账 | 拟合式“乘区”——没有读点的效果不进公式 |

## 1. 参考

| 仓 | 位置 | 可参考什么 |
|---|---|---|
| **Deskrawl-Reverse** | `C:\Code\Deskrawl-Reverse` | `data/so_dump/*.json`（AbilityData / StatusEffectData / TalentEffects / EquipmentEffects / RuneData / RuneSetData / ItemData / GemData …）、`data/schema/{dump.cs,script.json,aliases.json,stringliteral.json}`、`docs/02/03/05`（StatType、DamageType、字段结构） |
| **DeskrawlProbe** | `C:\Code\DeskrawlProbe` | `docs/research/FORWARD-DAMAGE.md`（伤害链规格蓝本，§15 为最新校正）、`docs/SCHEMA.md`（归档格式）、`Core/NativeOperandTrace.cs`（算子钩子）、`Core/ObscuredValue.cs`（混淆值解码 + 测试向量）、`tools/forward/il2cpp_audit.py`；readout 归档在游戏目录 `BepInEx\config\DeskrawlProbe\readout\` |
| **deskrawl-calc** | `C:\Code\deskrawl-calc` | 旧引擎 `engine/engine.js`（**推测成果**，语义对照，非真源）、`engine/bridge.mjs`（读数→cfg 的坑）、`engine/data.js`、`truth/*.json`、`.audit/team/readout-all.mjs`（对拍脚本原型）；**后期迁移目标仓** |

- 要新证据（新反汇编、新探针字段、新归档）：写成请求交给对应仓的 agent；**本仓不直接改这三个仓**。
- **不搬 calc 的乘区实现**（`hitZones`/`vsMultiplier`/`critDamage` 那套手工拼接）——那是被本仓替换的对象。

## 2. 纪律

- 提交：`type(scope): 描述`（中文，写清改了什么 / 为什么 / 怎么验）；做完一小块就提交；**默认不 push**。
- 生成物不得手改，只由生成器产出。
- 同一信息不得有两个可写入口。
- 不确定不写成结论：给 RVA / 字段路径 / 归档证据，或标红进 unresolved。
- 文档只写两类数字：① 带真源出处的机制结论；② 指向真源的指针。不写会过期的过程元数字。
- **能不写门禁就不写门禁**：门禁只留真正会反复出错的硬约束；写作纪律能守住的，不加校验脚本。
- 临时探针 / 日志 / 截图放 `.audit/`（gitignore）。
- 交接：一页（做了什么 / 验证基线 / 未决项 / 下一步）；旧交接删、历史在 git log。
- 不改参考仓（Reverse / Probe / calc）；需要新证据写请求交给对应仓的 agent。

## 3. 推进方式

第一目标（每个伤害数字都要算对）的周期 C0…C5、角色写范围、任务包契约与 session 推进协议见 `docs/workflow.md`；当前周期进度与任务见 `HANDOFF.md`。本文件只保留结构定位与纪律。
