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

## 3. 推进方式（第一目标：每个伤害数字都要算对）

**总包工头（lead）**：拆周期 → 拆共享任务 → 派活 → 验收（审查 diff + 单测/对拍/生成门禁）→ 提交 → 刷新交接与台账 → 下一批任务。周期进度写 `HANDOFF.md`，稳定规则写本节；过程数字只进 `.audit/` 与任务回报，不写进结构文档。

### 3.1 角色与写范围

| 角色 | 职责 | 典型写范围 |
|---|---|---|
| lead（总包工头） | 周期与任务拆解、派活、整合审查、跑验收门禁、提交、维护交接与台账 | `HANDOFF.md`、`AGENTS.md`、`README.md`、`docs/03`、跨范围整合 |
| 规格/逆向（spec-wl / spec-bqa） | 反汇编→规格；新构建 RVA/符号重锚；未闭合依赖与新机制缺口 | `docs/specs/*`、`docs/recon/*`、`docs/requests/*` |
| 内核实现（dev-*） | 按规格 1:1 实现；单测覆盖分支；保持既有对拍不回归 | `kernel/src/**`、`tests/**`（模块级互斥） |
| 对拍/归档（trace-analyst） | 归档字段与配对规则；replay 扩展；归档覆盖矩阵；样本缺口请求 | `tools/replay*.mjs`、`docs/recon/*`、`docs/requests/*` |
| 数据层（data-scout） | SO→生成物；schema、溯源、确定性、自检与口径 | `tools/gen-data.mjs`、`kernel/data/**`、`docs/data/*` |
| 登记/文档（register-builder） | 函数清单、落区登记、unresolved 台账、请求与根 README | `docs/01…03`、`docs/requests/*`、`README.md` |

同一文件同一时刻只有一个写者；任务写范围互斥，跨范围修改由 lead 协调或先后排序。

### 3.2 周期（按序推进；未达出口不进入下一周期）

| 周期 | 目标 | 主要工作包 | 出口判据 |
|---|---|---|---|
| **C0 规格与基线**（已完成，历史见 git log） | wl / 子函数 / 受击三份规格闭合；wl 内核与回放；数据生成器首切片；新构建首份归档验收 | — | 规格闭合、首链实机通过 |
| **C1 伤害落地闭环** | 从出手到扣血可逐操作数复现 | bqa 实现（Player/Enemy 入口、扣血、免死、返回）；wl→bqa 串联回放；子函数层接入回放；新构建符号/偏移跟改；归档覆盖矩阵 | 归档中每条可复现伤害事件从 wl 到扣血/死亡逐操作数一致；未闭合调用与缺样本逐条进台账 |
| **C2 数据层成型** | 全职业技能/天赋/装备/符文数字有落点 | 扩生成器：StatusEffectData / TalentEffects / EquipmentEffects / RuneData / RuneSetData / ItemData / GemData 等；溯源、确定性、`--check`/`--self-check`；口径成文 | 核心表全量生成且可复现、门禁通过；无手填数值；每条数据的真源与未决可追 |
| **C3 规则层全覆盖** | 属性账本→命中/暴击/减伤→状态/DOT/引爆/处决/荆棘/仆从→新机制 | 按 `docs/02` 类别逐个包：规格闭合→实现→单测→对拍；新机制（Mastery / DivineRing4 / Hydra / ConditionalDamage / 新效果类）先补样本再落公式 | `docs/02` 各类别无空落点；无拟合式乘区；每模块有单测与归档对拍；残余全在台账/请求 |
| **C4 全构建对齐与样本扩展** | 新构建符号/偏移全部落到内核；归档样本覆盖各类别 | 按新构建重锚清单逐项更名/更址；跨职业、多配装、DOT、状态、新机制、SHF>0 样本补齐并回归 | 内核不再引旧符号；覆盖矩阵各格有实机样本；对拍全过 |
| **C5 第一目标验收** | 回归与未决收敛 | 全量回归（单测 + replay + 生成门禁 + 新构建基线）；`docs/03` 逐条判定；写明覆盖范围与残余 | 覆盖范围内可复现伤害事件逐操作数一致、无已知数值错误；未覆盖项均有台账/请求 |

### 3.3 任务包契约

每个共享任务必须写清：① 所属周期与目标；② 输入真源（RVA / 规格章节 / 归档字段）；③ 写范围（互斥文件）；④ 验收命令与预期；⑤ 回报内容（导出/签名、覆盖的归档与分支、未覆盖/存疑、建议提交信息）。任务描述里不写「大概」「应该」；没证据的写成未决。

### 3.4 Session 推进协议

- **开工**：读 `AGENTS.md` → `HANDOFF.md` → `docs/03-unresolved.md` → 共享任务板（ready/unowned）→ 领任务（claim）。
- **过程**：先规格后实现；改动落盘即按任务验收命令验证；临时探针只进 `.audit/`；同一信息只有一个可写入口；遇到跨范围文件先回报 lead。
- **收工**：回报结果与未决 → complete 任务；lead 审查 diff、跑门禁、提交、刷新 `HANDOFF.md`（当前周期 / 已派任务 / 验证基线 / 未决 / 下一批任务）。任务板无 ready 任务时，由 lead 先拆任务再派活。
