# Deskrawl-Kernel · 伤害计算层重实现 · 结构一页

> 本仓唯一的结构性文档（系统自动注入 AI 上下文，即 `agent.md`）。
> 它回答：这是什么、怎么分层、怎么证明算对、哪些纪律不能破。
> 不含数值（数值在 `data/` 与 `docs/evidence/`）；不含分析过程（在 `docs/`）。

## 0. 定位

**一句话**：把《Deskrawl》的**整个伤害计算层**按游戏原代码（`GameAssembly.dll` 反汇编）逐函数重实现为一个确定性内核——
从属性账本到出手（`DamageEffect.wl`）、受击（`Character.bqa`）、状态行为、DOT/引爆/处决/荆棘/仆从；
全职业、全技能、全天赋、全符文套装/装备效果各有**明确落点**，并与游戏内读数**逐操作数**对齐。

**边界（只做 L1 计算层）**

| 做 | 不做 |
|---|---|
| 反汇编伤害相关函数 → 内核函数（1:1 镜像） | 界面 / 桌面 / 需求文档 / 配装求解（在 deskrawl-calc） |
| SO 表 → 内核数据（生成物） | 采集器与钩子（在 DeskrawlProbe） |
| readout 归档 → 验收回归 | 数据抽取工具（在 Deskrawl-Reverse） |
| 函数清单 / 落区登记表 / unresolved 台账 | 拟合式“乘区”——没有读点的效果不进公式 |

## 1. 上游（只读，不改）

| 仓 | 路径 | 给什么 |
|---|---|---|
| **Deskrawl-Reverse** | `C:\Code\Deskrawl-Reverse` | `data/so_dump/*.json`（AbilityData / StatusEffectData / TalentEffects / EquipmentEffects / RuneData / RuneSetData / ItemData / GemData …）、`data/schema/{dump.cs,script.json,aliases.json,stringliteral.json}`、`docs/02/03/05`（StatType、DamageType、字段结构） |
| **DeskrawlProbe** | `C:\Code\DeskrawlProbe` | `docs/research/FORWARD-DAMAGE.md`（伤害链规格蓝本，§15 为最新校正）、`docs/SCHEMA.md`（归档格式）、`Core/NativeOperandTrace.cs`（算子钩子）、`Core/ObscuredValue.cs`（混淆值解码 + 测试向量）、`tools/forward/il2cpp_audit.py`；readout 归档在游戏目录 `BepInEx\config\DeskrawlProbe\readout\` |
| **deskrawl-calc** | `C:\Code\deskrawl-calc` | 仅作参照：旧引擎 `engine/engine.js`（回归 oracle / 语义对照）、`engine/bridge.mjs`（读数→cfg 的坑）、`engine/data.js`、`truth/*.json`、`.audit/team/readout-all.mjs`（对拍脚本原型） |

**要新证据**（新反汇编、新探针字段、新归档）：写成请求写进 `docs/requests/`，交给对应仓的 agent；**不直接改上游**。
**不搬 calc 的乘区实现**（`hitZones`/`vsMultiplier`/`critDamage` 那套手工拼接）——那是被本仓替换的对象。

## 2. 目录

```
Deskrawl-Kernel/
  data/               从 so_dump 生成的数据（生成物，禁手改）
    raw/              输入快照：so_dump 拷贝 + 来源/版本/hash
    abilities.json statuses.json talents.json effects.json runes.json sets.json items.json ...
  src/                内核（1 函数 = 1 游戏方法，带 RVA）
    stats/            属性账本：boi / boh / blc / blb / baf / cap
    actions/          出手：wl(DamageEffect)：bov / vm / vn / bpr / bpv / bpy / bpz / gby / gcu / blh / gcr
    defense/          受击：bqa / bqe / bqd / blg / blf / bll / bqb / cwf
    behaviors/        状态行为子类：伤害增减、属性、DOT、暴击率、暴伤、易伤、免疫、护盾、标签乘区…
    sources/          旁路入口：DOT tick、引爆、处决、荆棘、仆从/独立施伤者、玩家受击
    sim/              施放/时间轴（若要；可参照 calc 的 simulate 移植）
    index.js          对外 API
  tools/              ingest（so_dump→data）、verify、readout 对拍、台账对账
  tests/              单元向量（混淆解码 30 向量、bch/LeveledFloat 向量…）、golden 归档回归
  docs/
    damage-kernel-spec.md   伤害链规格（A–D 流水线 + 函数清单）
    function-register.md    函数清单：名 / RVA / 闭合状态 / 缺什么
    zone-registry.md        落区登记表：每个 talent / equipment / rune / status / ability → 写到哪
    evidence/               结论 + RVA / 常量 RVA + 版本哈希
    unresolved.md           未闭合、未验证的项（只增不删，解决后标已闭合）
    requests/               给上游仓的采集/反汇编请求
```

## 3. 计算模型（一句话版）

**不是一串乘区，是「属性账本 + 三段整数流水线 + 旁路」**。详见 `docs/damage-kernel-spec.md`。

- **A 属性账本**：`boh(stat) = ncs[stat] × (raw + ncq[stat]) × (1 + ncr[stat])`；`baf = cap(stat, boh)`；
  状态行为 `StatModifierBehavior` 经 `blb` 写入 Flat / PercentAdd / PercentMult。绝大多数天赋/装备/符文词条落在这里。
- **B 出手 `wl`**：`baseLong = trunc(bov(base) × vm(type))` → `vn`（暴击 `×(1+m)`，暴击后再 `×(1+gby23)`）→ `×Random(0.9,1.1)` → `×bpv(target,ability,type)` → `×bpy(ability)`（`(1+wd0·baf33+wd1·baf34+wd2·baf61+bpz)×blh`）→ `×gcr(player,c,target)` → `×msq·parent.msv·vf` → `Math.Round` → `target.bqa(...)`。`bpz` 内含 ppi/pqa/pql/pqm 四张表 + 继承 + `r×pog`（法力比）。
- **C 受击 `bqa`**：`d1=attacker.blg(d0)` → `+0x68 ? trunc(Round(d1×1.3))` → `d3=target.blf(d2)` → `d4=bqe`（`(1−s)(1−r)(1−p)·d − f`，截断 max 0）→ `max(d4,1)` → 护盾 `bll` → HP。
- **D 旁路**：DOT tick（`bbr→0xea80→bqa`）、引爆（`bbs`）、处决（`cwf` 直接写 HP）、荆棘（`wl` 内第二笔 `bqa`）、免死（`bqb`）、玩家受击（`Player.bqa`）、仆从/独立施伤者。

**每个效果只会落进 6 类去处**：① 属性账本（flat/add/mult 到某 stat）② `bpz` 四表 + `pog` ③ `blh` 标签乘区 ④ 条件伤表（`bpv` 的 pow/prf、`gcr` 的 por）⑤ 状态行为（增/减伤、易伤、免疫、护盾、DOT、暴击率、属性…）⑥ 触发/旁路事件。

## 4. 真源与三本账

1. **真源**：反汇编（同哈希 `GameAssembly.dll`，函数给 RVA、常量给 RVA）、SO 表（给字段路径）、运行时归档（给操作数）。
   结论标 `[实]`（指令/常量/实测确认）/ `[未]`（未闭合）/ `[推]`（按形状推断，需实测）。
2. **函数清单** `docs/function-register.md`：每个游戏函数一行（名 / RVA / 闭合状态 / 依赖 / 证据位置）。**闭合 = 有指令级公式并通过回归**。
3. **落区登记表** `docs/zone-registry.md`：每个 talent / equipment / rune / set / status / ability 一行 → 写到哪（stat+type / 表 / behavior / trigger）。**“全职业全技能全天赋全符文”的验收清单**，缺一项标红。
4. **unresolved**：`docs/unresolved.md`——不确定就标红，不写成结论；“没跑到”≠“不存在”。

## 5. 验收：怎么算“对”

- **逐操作数相等**：中间算子（`bpv`/`bpy`/`bpz`/`stat` 读数、每层返回）直接对；最终值用残差区间兜底。**残差落在 ±10% 带内不证明公式对**（可能是巧合），带外也先查输入（面板/是否同一技能）。
- **残差带**：`Random.Range(0.9,1.1)` 是机制不是容差——单跳残差必须 ∈ `[0.9, 1.1]`。
- **`Q = obs / model`**：按「伤害种类 × 技能 × 状态」分组出 Q 表；`Q≈1.00` 为闭合。
- **全档回归**：`readout-all` 对全部归档重算；旧档 Q≠1 要能解释（缺状态 ≠ 内核错）。
- **单元向量**：混淆值解码（30 向量）、`LeveledFloat.bah`、`StatModifierBehavior.bch` 等纯函数必须有断言。
- **版本绑定**：每条结论挂 `GameAssembly` 哈希 / 探针版本 / schema 版本；RVA 换 build 即失效。

## 6. 方法（必须遵守的流程）

1. **函数闭式提取**：`il2cpp_audit.py rva …` 对同一哈希反汇编 → `dump.cs` 对字段偏移、指令对算术、常量给 RVA → 写成「原操作数 → 新操作数」伪代码。不靠名字猜行为（名字只作线索，见 `aliases.json`）。
2. **读点 / 写点法**：乘区先找“谁读这个值”（调用点 / vtable 槽 / 哪个 stat / 哪个表）；效果先找“谁写这个值”（`gcy/fzm/fzu/gbx` 写入表、`blb` 加账、`blh` 乘区）。找不到读点/写点的推测不进结论。
3. **整数流逐跳**：`wl → vn → 随机 → bpv → bpy → gcr → msq·msv·vf → Round → bqa → blg → ×1.3 → blf → bqe → max(1) → bll → HP`，每步的输入/输出是明确操作数；**顺序与截断位置是公式的一部分**。
4. **原生算子观测**：一次计算一个 `call_id`，逐层记输入/输出与**实际分支结果**（crit / 随机 / dodge）；同一函数多处调用用返回地址/调用上下文区分（如 `0xea80` 在 `wl` 里被调两次：首发 + 荆棘）；角色边界记 `attacker/target/active_player`。只读、可回退。
5. **静态 ↔ 动态互证**：先闭式，再用运行时操作数验收；静态缺口（如 `Player.bpz` 的法力项、`bpv` 条件表）靠运行时读数闭合。
6. **数据生成**：`so_dump` + `aliases.json` → 生成 `data/`；不手抄、不双写。
7. **对照实验（RE 版）**：同场景只换一件装备/一个天赋/一个符文，看哪个操作数或表项动了、其余是否不变——确认“哪个写点被触发”。
8. **版本锁定**：结论 → 哈希；换 build 重查受影响的 RVA 与常量。

## 7. 教训（不做就会重犯）

**落点**
- **等效 ≠ 机制**：`×1.6` 曾写成 `all += 60`；实为 `Character.bpv` 读点的加和区产物。同一乘积可由 all 池 / 独立乘 / 条件加和拼出——只能靠读点定身份。
- **面板 / 池是终值**：已含转换、`poh`（×1.25）、天赋数值；要读就按游戏的读法（`boh/blc/baf`），别在面板值上再叠。
- **live 与 save 不同**：save 是旧档；`live.talents` 只是行为天赋字典，数值天赋在池里。
- **字段语义逐项确认**：`pmy/pni/pnk` 是转换后的池、`pmu` 是基础池；`flag_h` 是 fire 不是 crit，crit 看 `crit` 字段，`is_dot` 单独判，`source` 是 DamageEffect、`attacker` 是角色。

**算术**
- **单位**：`80.5` = 80.5%、池里 `0.1` = 10%、`stat5=2.03` → ×(1+2.03)、暴伤 150% → ×2.5；schema 写清。
- **舍入 / 截断次序**：`trunc(Round(d×1.3))`（银行家舍入）；状态增/减伤**每项各自 `trunc`**（不是合计后截）；`max(d,1)`；`bch` 的 binary32 先乘后加——顺序换一位结果就变。
- **随机**：`Random.Range(0.9,1.1)` 每目标必抽；强制暴击时跳过暴击随机；快照不含随机结果，纯静态重放不出来。
- **快照只在命中边界**：跨命中的层数叠/清、到期、施放瞬间的资源扣减都不在里面，不能插值当连续。
- **不是所有伤害都走 `wl`**：DOT tick、引爆、处决（`cwf` 绕过 `bqa`）、荆棘（`wl` 内第二笔 `bqa`）、免死（`bqb`）、玩家受击、仆从/独立施伤者。

**观测**
- 虚方法可挂 vtable 槽；直接调用（`wl` 等）需原生拦截；先做最小只读拦截并留回退。
- `capabilities` / `warnings` 如实写（轻量 250ms 快照、`instance_raw` 只有 DOT 行为解码…）；“没跑到” ≠ “不存在”。
- 子进程 Toolhelp 看不到游戏进程（权限），host 侧可以；自动键鼠别当验收手段；探针只读、不改游戏内存。

**流程**
- 双写必漂移：表从 `so_dump` 生成；改数据模型不加同步代码。
- 结论可废止：发现旧结论错时标废止而非删，避免旧值回流；换 build / 换读法即作废。

## 8. 工作流命令（唯一入口，落地时先做这三个）

```bash
node tools/ingest.mjs            # so_dump → data/（生成物；不手改）
node tools/verify.mjs            # 全量：解码向量 + 函数级单元 + readout 回归 + 台账对账
node tools/readout.mjs <archive> # 单档：逐事件 Q 表 / 残差分布 / 未解释项
```

- 改 `src/` 或 `data/` 后必跑 `verify`；改数据生成器后重跑 `ingest`。
- 产物新鲜度看 hash，不看 `git status`。
- 单跑：`node tools/verify.mjs --only=<id>`。

## 9. 作业纪律

- 提交：`type(scope): 描述`（中文，写清改了什么 / 为什么 / 怎么验）；做完一小块就提交；**默认不 push**。
- 生成物（`data/` 除 `raw/`）不得手改，只由 `ingest` 产出。
- 同一信息不得有两个可写入口。
- 不确定不写成结论：给 RVA/字段路径/归档证据，或进 `docs/unresolved.md`。
- 文档只写两类数字：① 带真源出处的机制结论；② 指向真源的指针。不写会过期的过程元数字。
- 临时探针 / 日志 / 截图放 `.audit/`（gitignore）。
- 交接：`docs/handoff/` 一页（做了什么 / 验证基线 / 未决项 / 下一步）；旧交接删、历史在 git log。
- 不改上游仓（Reverse / Probe / calc）；需要新证据写 `docs/requests/`。

## 10. 文件表

| 文件 | 身份 |
|---|---|
| `AGENTS.md`（本页） | 结构、纪律、方法、验收。系统自动注入 |
| `docs/damage-kernel-spec.md` | 伤害链规格：A–D 流水线 + 函数调用图 |
| `docs/function-register.md` | 函数清单（名 / RVA / 闭合状态 / 证据） |
| `docs/zone-registry.md` | 落区登记表（效果 → 写点） |
| `docs/evidence/` | 第一手证据：反汇编摘录、RVA、常量、实测操作数 |
| `docs/unresolved.md` | 未闭合 / 未验证项（只增不删） |
| `docs/requests/` | 给上游仓的采集 / 反汇编请求 |
| `docs/handoff/` | 交接一页 |
| `data/` | 生成数据（`data/raw/` 为输入快照） |
| `src/` | 内核源码 |
| `tools/` `tests/` | 生成器、验收脚本、测试向量与 golden 回归 |
