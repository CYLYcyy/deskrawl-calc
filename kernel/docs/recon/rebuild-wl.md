# 新二进制重锚：wl 及其子函数（2026-12-31）

> 新 `GameAssembly.dll`（67,225,088 B，mtime 2026-12-31 07:02:54，SHA-256 `ac597e3569650fb4c7f5a00dcdd78c92feefe3c66bacec8981326fc60c24cd2b`）与旧（SHA-256 `a70ffe4a…`，1.0.5）逐函数对比。新反汇编在 `.audit/rebuild-wl/new/`，可直接按新 RVA 复核（`0x<RVA>_<Class>_<method>.asm`）；两份规格引用的副本在 `.audit/spec-wl/reanchor/`；旧反汇编与旧规格备份在 `.audit/spec-wl/`（含 `backup-1.0.5/`）。工具与中间结果在 `.audit/rebuild-wl/`（`newasm.py`、`cmpasm.py`、`match.py`、`resolve.py`、`apply_reanchor.py` 等）。
> 复盘口径：函数匹配按旧 asm 的调用图（call 目标链）、签名、指令形状三维交叉；无法按名字直接匹配的（类名/方法名均已改）用旧 asm 中的直接 call 目标反推新名，再以逐指令归一化 diff 确认。

## 0. 结论摘要

- **wl 本体**：旧 `DamageEffect.wl @0x4a57b0` → 新 `DamageEffect.xa @0x4a6c90`，856→856 条指令；归一化 diff 只有 2 处数据地址差异：全局静态字段 `[rax+0x168]`→`[rax+0x170]`、`Player.prp` `[r14+0x5ac]`→`[r14+0x5bc]`。**算术、分支、调用顺序、调用目标全部一致**；`docs/specs/damage-effect-wl.md` 的首发闭式与荆棘第二发结论继续成立。
- **子函数**：全部旧 RVA 可映射到新 RVA（2 个特殊：旧 `0x4c0030` 的 ICF 零返回 stub 新址未唯一映射、旧 `0x698760` 的 `Character.bqa` 基类未定位；均不影响闭式算术）。已比对函数中**未发现确认的语义变化**；可见差异均为：字段偏移/静态地址位移、跳转表重定位、旧 dump 截断而现在可见的尾段、以及少数函数因新调用/新表而扩体。需特别关注：`Player.bqh`（旧 `Player.bps`，318→393 insns，新增 `pxk/pxn` 表与 `bf.bam` 判定）、`Player.bqk`（旧 `Player.bpv`，932→961，尾段调用 `bpx/bpz` 并读 `player+0x34c`）——两者仍属【未】闭合，规格继续要求 `rt` 或 trace oracle，不把它们当闭式。
- **新闭合的缺口**：`Character.bpv`（旧 bpg，Slowed）、`bpx`（旧 bpi，Stunned）、`bpz`（旧 bpk，Immobilized）、`bqf`（旧 bpq，Distant）四个谓词的新反汇编完整，已在 `wl-children.md` §5.7 给出公式；`Player.ggn`（旧 `gck`）体为 `[+0x344]*=a; [+0x348]*=b`。
- **bad 表**：新跳转表（`0x4b9710`）常量复核与旧规格一致：4/22/37→0.85，13→0.8，40/49/51–55/64→0.9，60→1.0，50/56–59→+inf，其余→+inf。`dev-children` 的勘误不成立，未改规格表。
- **规格更新**：`docs/specs/damage-effect-wl.md`（旧 RVA token 117 个唯一值，含非 RVA `0x8000/0xd480` 与特殊项）、`docs/specs/wl-children.md`（72 个唯一值）全部按新二进制重锚；旧 1.0.5 值保留在 `.audit/spec-wl/backup-1.0.5/` 与本文映射表。映射表覆盖 wl 调用链及两份规格引用的全部函数入口。
- **注意同值不同义**：新 `0xebe0` 是 bpv 转发器（旧 `0xeb10`）；旧 `0xebe0`（Math.Round）已移至 `0xecb0`。规格中第二发/转发器语境写 `0xebe0` 处均指新 bpv 转发器。

## 1. 映射总表（旧 1.0.5 → 新）

| 旧名 @旧 RVA | 新名 @新 RVA | 对比结论 |
|---|---|---|
| DamageEffect.wl @0x4a57b0 | **DamageEffect.xa @0x4a6c90** | 856→856；2 处数据位移（全局字段 +0x168→+0x170、Player.prp +0x5ac→+0x5bc）；语义一致【实】 |
| DamageEffect.wn（旧 RVA 未在两份规格引用） | DamageEffect.xc @0x4a6b00 | 前导检查/`wn` 体一致（101 insns） |
| c.vm @0x49ff50 | c.wb @0x4a1430 | 99→100 insns：仅末尾多 `call 0x366ad0`（越界抛），语义一致 |
| c.vn @0x4a0120 | c.wc @0x4a1600 | 归一化 diff 仅目标地址重算，语义一致 |
| c.vq @0x4a0510 | c.wf @0x4a19f0 | 一致 |
| c.va @0x49f160 | c.vp @0x4a0640 | 一致；旧体 2 处 c 字段 +8（新 c 结构 `msz/…` 字段整体 +8） |
| c.vb @0x49f270 | c.vq @0x4a0750 | 一致 |
| c.ve @0x49f620 | c.vt @0x4a0b00 | 一致（含 0x49f762→0x4a0c42 的 `call Enemy.cxa`） |
| c.vf @0x49f770 | c.vu @0x4a0c50 | 一致 |
| c.vh @0x49f850 | c.vw @0x4a0d30 | 一致 |
| c.vi @0x49fad0 | c.vx @0x4a0fb0 | 一致 |
| c.vj @0x49fb50 | c.vy @0x4a1030 | 一致 |
| c.vl @0x49fe10 | c.wa @0x4a12f0 | 一致 |
| AbilityData.wd @0x4a1020 | AbilityData.ws @0x4a2500 | 34 insns；Tags.Contains 语义一致 |
| AbilityEffect.wp @0x4a2940 | AbilityEffect.xe @0x4a3e20 | 一致 |
| bj.bad @0x4b81c0 | bj.bas @0x4b96a0 | 指令仅跳表/常量地址重定位；12 项数值表复核一致（见 §2.1） |
| bj.baf @0x4b8290 | bj.bau @0x4b9770 | 一致 |
| AttackScaling.bah @0x4b83f0 | AttackScaling.baw @0x4b98d0 | 一致 |
| AbilityTagDamageMultiplierBehavior.bbg @0x4ba1a0 | 同名类 .bbv @0x4bb680 | 一致（归一化 diff 0）【实】 |
| StatusEffectBehavior.bbg（默认）@0x4c0000 | .bbv @0x4c14e0 | 一致 |
| SourceCritChanceBonusBehavior.bcg | .bcv @0x4c0e00 | 类/方法改名；体未见 `xmm0` 写入，暂按恒 0，【未】 |
| 默认 bcg/bps 的 ICF stub @0x4c0030 | 未唯一映射（script 指向共享 stub `0x437c50`，与 PackContext ctor 同一地址；另有 5 处 `xorps xmm0,xmm0; ret` ICF 零返回 stub：`0x2ea606/0x2ed05e/0x2f9011/0x345796/0x34b20c`） | 旧 `xorps xmm0,xmm0; ret` 的等价体应是上述 5 处之一；未确认哪个被 `bcg/bps` 槽引用 → 规格标【未唯一映射】 |
| 单例 getter @0x4c00a0 | 未命名 @0x4c1580 | 2 insns：取 `global+0xb8` 并解引用；作用同旧（单例门控） |
| PlayerAbilityBook.bfj @0x4d4400 | PlayerAbilityBook.bfy @0x4d58e0 | 一致（`gfk` 的单例调目标） |
| StatusEffectController.blh @0x4e9190 | .blw @0x4ea690 | 一致（189 insns）【实·体】表内容未 |
| StatusEffectController.bli @0x4e9490 | .blx @0x4ea990 | 一致（65 insns）【实·体】 |
| StatusEffectController.bmk @0x4eb110 | .bmz @0x4ec620 | 一致（归一化 diff 0）【未】语义仍属 bqa/状态 |
| Player.fvh @0x54ff30 | Player.fzh @0x55b380 | 一致（归一化 diff 0）【未】 |
| Player.gck @0x5664a0 | Player.ggn @0x571cd0 | 一致：`this[+0x33c]*=a; [+0x340]*=b` → `this[+0x344]*=a; [+0x348]*=b`（字段 +8）【实】 |
| Player.fwk @0x556bc0 | Player.gak @0x562320 | 一致（1 处 diff 为字段偏移）【实】 |
| Player.fxd @0x557260 | Player.gbd @0x5629c0 | 一致【实】 |
| Player.gbg @0x5629f0 | Player.gfj @0x56e220 | 一致【未】 |
| Player.gbh @0x562b10 | Player.gfk @0x56e340 | 一致；内部 `gbg`→`gfj`【未】 |
| Player.gby @0x5645a0 | Player.ggb @0x56fdd0 | 2 处字段偏移（`pql` +0x4d8→+0x4e8、`pqm` +0x4e0→+0x4f0）；语义一致【实·体】 |
| Player.gcd @0x564d80 | Player.ggg @0x5705b0 | 4 处字段偏移（Player 表字段 +0x10），无算术变化；谓词未闭合【结构实·谓词未】 |
| Player.gcg @0x565610（旧 0x565393 错桩→新 0x570bc3） | Player.ggj @0x570e40 | 一致；被 `ggg`/`bqh` 调用，未展开【未】 |
| Player.gck @0x5664a0 | Player.ggn @0x571cd0 | 见上 |
| Player.gcr @0x566a40 | Player.ggv @0x5722a0 | 1 处字段偏移（por +0x370→+0x380）；其余一致【未】 |
| Player.bpv @0x566fe0 | Player.bqk @0x572840 | 932→961：寄存器角色互换、Player 字段 +0x10、**尾段新增/补全** 调用 `Character.bpx/bpz` 并读 `player+0x34c`；表语义仍未闭合【未】 |
| Player.bpz @0x568240 | Player.bqo @0x573b10 | 4 处字段偏移（+0x10）；语义一致【实·体】 |
| Player.gcu @0x5685f0 | Player.ggy @0x573ec0 | 1 处字段偏移（pql +0x4d8→+0x4e8）；语义一致【实·体】 |
| Player.gcw @0x568ac0 | Player.gha @0x574390 | 3 处字段偏移（`+0x3f8→+0x408`、`+0x488→+0x498` 等）；语义一致【实·体】 |
| Player.gcv @0x568860（未列旧单） | Player.ggz @0x574130 | 一致 |
| Player.gdq @0x56bad0 | Player.ghu @0x5773a0 | 2 处字段偏移；语义一致【未】 |
| Player.bov @0x56bfd0 | Player.bpl @0x5778a0 | 一致（1 处字段偏移）【实·体】 |
| Player.bqa @0x56c0a0 | Player.bqp @0x577970 | 一致（入 bqa 规格范围） |
| Player.gdu @0x56cf60 | Player.ghy @0x578830 | 一致；门控在 wl |
| Player.ged @0x56d060 | Player.gih @0x578930 | 一致 |
| Player.bps @0x5657c0 | Player.bqh @0x570ff0 | 318→393：旧 dump 截断，新体含 `ghg`、`pxk`、`pxn`、`bf.bam`；结构闭合、表语义未【未】 |
| Character.boq @0x696cf0 | Character.bpg @0x6a0a60 | 一致【实】 |
| Character.bov @0x696e00 | Character.bpl @0x6a0b70 | 仅跳表/地址位移（111→98 是旧 dump 把表算入 insns）【未】 |
| Character.bpg @0x697160 | Character.bpv @0x6a0ed0 | **旧 dump 截断；新体完整**：Slowed = controller 有效且 `njc[MoveSpeed=10]<0 || njd[10]<0 || nje[10]<1.0`【实】 |
| Character.bpi @0x697310 | Character.bpx @0x6a1090 | 新体：`controller != null && [+0x10]!=0 && byte[controller+0x69]!=0`【实】 |
| Character.bpk @0x6975b0 | Character.bpz @0x6a1330 | 新体：controller 有效且 `byte[controller+0x6a]!=0`【实】 |
| Character.bpq @0x697c10 | Character.bqf @0x6a1990 | 新体：两 transform 3D 距离（0x49fcc0 sqrt）`> 6.0f`【实】 |
| Character.bpr @0x697dc0 | Character.bqg @0x6a1b40 | 一致（归一化 diff 0；调用 bau(4) 等）【实·体】 |
| Character.bpu @0x697fa0 | Character.bqj @0x6a1d20 | 51→370：旧 dump 把后续数据/函数算入；体一致（前 51 指令）【实】 |
| Character.bpv @0x698080 | Character.bqk @0x6a1e00 | 310→同构（新 dump 含函数体）【实·结构/谓词未】 |
| Character.bpy @0x698610 | Character.bqn @0x6a2390 | 一致【实】 |
| Character.bqa @0x698760 | Character 基类未定位；覆写 Player.bqp/Enemy.bqp | 旧基类在新 script 无同名符号；新 `Character.bqa@0x6a1420` 是无关 bool 方法；不影响两个覆写与 wl 调用契约 |
| Character.bpf（Elite 谓词）旧基类 0x42d020 ICF stub / Enemy.bpf 0x7d5ef0 | 新 Character.bpu（基类新址未定位）/ Enemy.bpu @0x7ed8f0 | Enemy 覆写体一致（归一化 diff 0）；Character 基类仍按返回 false/未定位处理【未】 |
| Enemy.bqa @0x7de8d0 | Enemy.bqp @0x7f62d0 | 一致（入 bqa 规格） |
| Enemy.cwf @0x7dea50 | Enemy.cxa @0x7f6450 | 一致 |
| bqa 转发器 @0xea80 | @0xeb50 | 一致（28 insns） |
| bpv 转发器 @0xeb10 | @0xebe0 | 一致（15 insns） |
| Math.Round @0xebe0 | @0xecb0 | 一致（43 insns；banker's rounding） |
| Random.Range @0x2a1a180 | @0x2a3cbc0 | 一致（f32 参数） |
| Random.value @0x2a1a250 | @0x2a3cc90 | 一致 |
| ObscuredFloat getter @0x45fae0 | @0x460ae0 | 一致 |
| ObscuredInt getter @0x4608e0 | @0x4618e0 | 一致 |
| c 越界抛 0x365eb0 | 0x366ad0 | 仅地址位移 |
| 旧 baf 静态单例探针 `0x499c70` 的 `c.vu` 版本 | 0x4a0c50（c.vu） | c.vu 内部 baf 静态读取 +0xe0 偏移（新 c 字段整体 +8） |
| 新函数 bf.bam（旧 baf 同名冲突，非旧函数） | 0x4b90f0 `static bool bam(AbilityData a, AbilityData b, AbilityTag c)` | 新 `Player.bqh` 使用；未反汇编【未】 |
| 新函数 Player.ghg（旧 gdc） | 0x574f90 | 新 `Player.bqh` 使用；未展开【未】 |

注：`0x4e9190/0x4e9490` 的旧→新 delta 是 `+0x1500`；其余 wl 邻域为 `+0x14e0`，Player 为 `+0xb830/+0xb860/+0xb8d0`，Character 为 `+0x9d70/+0x9d80`，Enemy 为 `+0x17a00`。`0x4c0030`、`0x698760` 特殊（见上）。

## 2. 逐函数对比证据

### 2.1 wl（`DamageEffect.xa @0x4a6c90`）

- 新旧均 856 insns；归一化（寄存器/地址归一）后指令逐条相同，仅 2 处有效差异：`[rax+0x168]`→`[rax+0x170]`（全局静态字段偏移，位于 `c.vl` 的 Player 判别块）、`[r14+0x5ac]`→`[r14+0x5bc]`（Player.prp 字段 +0x10）。
- 起点、`call` 目标与新名映射吻合：`0x4a0d30`（vw）、`0x4a0c50`（vu）、`0x5778a0`（Player.bpl）、`0x4a1430`（c.wb）、`0x4a1600`（c.wc）、`0x2a3cbc0`（Random.Range）、`0x572840`（Player.bqk）、`0x6a2390`（Character.bqn）、`0x5722a0`（Player.ggv）、`0x4a0b00`（c.vt）、`0xecb0`（Math.Round）、`0xeb50`（bqp 转发器）、`0x1728bc0`（HashSet.AddIfNotPresent）、`0x7ed8f0`（Enemy.bpu）等。
- 结论：**wl 首发与第二发（荆棘）的全部计算步骤与门控不变**；规格中的 6 组校正（CanCrit 优先、Enemy 类型判定、c.wc 中 Player.ggg、addss、mulss、double 连乘、source 分支）全部仍适用。

### 2.2 子函数差异分类

- **纯地址位移（归一化 diff 0，或仅跳转表/常量地址）**：c.vq/vt/vu/vw/vx/vy/wa/wc/wb/wf、bj.bas/bau、AttackScaling.baw、AbilityTag…bbv、StatusEffect…bbv/blw/blx、Player.gak/gbd/ggb/ggv/bqo/ggy/gha/ghu/bpl/ggn、Character.bpg/bpl/bqg/bqj/bqk/bqn、Enemy.bqp/bpu/cxa、bqa 转发器/ebp 转发器/Math.Round/Random、Obscured getter。**无算术/分支变化**。
- **旧 dump 截断、新体完整（补全，不是变化）**：
  - `Character.bpv/bpx/bpz/bqf`：旧 dump 只到 25/30/25/58 条即接数据；新体分别 79/63/63/81 条；语义见 §1 表与 `wl-children.md` §5.7。`Character.bqj`（旧 bpu）同样多出 51 条之后数据页。
  - `Player.bqh`（旧 bps）：旧 318 条后是下一函数/数据；新 393 条主体是新增 `ghg` + 两表循环；这是新补丁扩展逻辑，不能从旧 dump 判断“新增”，但新表现为 `Player.bqh` 语义的一部分。
  - `Player.bqk`（旧 bpv）：旧 932 条截断于字段循环中段；新 961 条含尾段 `bpx/bpz` 检查与 `[player+0x34c]`。属旧分析未覆盖部分；不改“Player.bpv 未闭合”的结论。
  - `Character.bpl`（旧 bov）：旧 111 条包含跳表；新 98 条为真实指令；体一致。
- **结构变化（字段 +0x10 / +8）**：所有 Player 字段 +0x10（`por/ppg/...` 表）；`c` 结构部分字段 +8（`msz`→等，见 c.vp 的 `+0x148→+0x150/+0x158`）；`Player.prp +0x5ac→+0x5bc`。这只是布局位移，不是语义变化。
- **无法判定 / 新函数**：默认 `bcg` 与 `Character.bpu` 基类的新址（ICF 合并/抽象，`script.json` 无可靠唯一符号）；`SourceCritChanceBonusBehavior.bcv`（新名，`0x4c0e00`）与默认 `StatusEffectBehavior.bcg` 的真实返回；`bf.bam @0x4b90f0`、`Player.ghg @0x574f90`、`Player.ggj @0x570e40`、`Player.ggz @0x574130` 等新体仅结构未展开；`bf.bam` 是新函数（旧 baf 已被占用），为 `Player.bqh` 新增逻辑。
- **dev-children 勘误核对**：其称 bad 表 60→0.8、40/49→inf 等；实测新表与旧表一致（见 §0）。其称 `fwk` 为 double 正确（规格早已如此）；`vi/vj` 只查类型正确（规格早已按新写？`wl-children` §4.3 已记）；`vn` 的 `msw` 仅暴击路径（规格 §5.6 已按此）；`bpz` 的 `gcu` 内层是 `d` 的二层查询（旧规格已修正）。无需按该勘误改 bad 表。

### 2.3 复核脚本

- `newasm.py`：从新 DLL 按 RVA 反汇编（含符号标注）。
- `match.py`：对旧函数在 `new/` 中按首条指令序列检索候选，并输出归一化相似度；`cmpasm.py` 支持 `<old_rva>:<new_rva>` 并输出差异指令对。
- `resolve.py`：按 RVA 查询新 `script.json` 的方法名。
- `map_preview.py` / `apply_reanchor.py`：对两份规格做旧→新 RVA 与标识符重锚（含旧值备份）。

## 3. 新字段布局（与规格有关）

- Player 目标条件/状态表整体 +0x10（均经新 `dump.cs` 与 `Player.bqo/bqk/ggg/bqh` 反汇编交叉核对）：
  `pog +0x330→pwu +0x338`；`por +0x370→pxh +0x380`；`pow +0x390→pxl +0x3a0`；`pox +0x398→pxm +0x3a8`；`poz +0x3a8→pxo +0x3b8`；`prf +0x578→pzu +0x588`；`prp +0x5ac→qae +0x5bc`；`ppi +0x3f0→pxx +0x400`；`pqa +0x480→pyp +0x490`；`pql +0x4d8→pza +0x4e8`；`pqm +0x4e0→pzb +0x4f0`。另新见 `pxk +0x398`、`pxn +0x3b0`（`Player.bqh` 使用）；`pxa +0x34c`（`Player.bqk` 尾段使用）；旧 `gck` 写字段 `+0x33c/+0x340→+0x344/+0x348`。
- c 结构相关字段：Player 判别块使用的 `c` 字段 +8（`c.vp` diff：`[rbx+0x148]→[rbx+0x150]`、`[rbx+0x150]→[rbx+0x158]`）；DamageEffect 的 `wn/xc` 内访问的全局静态偏移 +0x170。
- StatusEffectController 表：`+0x40/+0x48/+0x50` 为 `Dictionary<StatType,double>`（Slowed 谓词读 MoveSpeed=10）；`+0x68..+0x6b` bool 标志，`+0x68` Vulnerable、`+0x69` Stunned、`+0x6a` Immobilized、`+0x6c/+0x6d/+0x6e` 对应 Bleeding/Poisoned/Burned（`Character.bqk` 证实）。
- `Character` 的 `+0x128` 等偏移未变；Enemy `+0x1D0` 等未变。

## 4. 对 kernel/src 的跟改清单（供 lead，不在本次修改范围）

1. **符号别名**：`kernel/src/damage/{wl.js,children.js}` 中仍用旧名（`wl`、`va/vb/...`、`bov/bpv/bpy/bpr/bps/...`、`gby/gcd/...`、`blh/bli/...`）→ 按 §1 映射表更新导出名/注释；行为不需要改（算术一致）。
2. **字段偏移**：children.js 中 Player 表偏移如 `+0x330/+0x370/+0x390/+0x398/+0x3a8/+0x3f0/+0x480/+0x4d8/+0x4e0/+0x578/+0x5ac/+0x3f8/+0x488/+0x33c/+0x340` 全部更新为 §3 新值；rt 层的字段读取模板同步。
3. **可实装的新闭合项**：`Character.bpv/bpx/bpz/bqf` 谓词可按 `wl-children.md` §5.7 写实；`Player.ggn` 已闭合；bad 表无需改。
4. **保持 rt/未决**：`Player.bqk`、`Player.bqh`、`Player.ggv`、`blx/bcg`、`bqg` 外层、`ghg/ggj/bam`、各条件表内容仍不能闭式；不要因“新反汇编多出尾段”就把它们实现成硬编码。
5. **接口建议**：`rt` 回调键名若跟函数名走，需同步改 `bpv→bqk`、`bps→bqh`、`bpz→bqo`、`gcr→ggv` 等（或保留旧 key 并注明新名）；trace 事件名 `character_bpv_return`、`player_bpv_return`、`bpy_return`、`player_bpz_return`、`gcr_return`、`bov_return` **是探针线上协议名，未改**，不要跟随函数改名。
6. **文档**：两份 specs 已重锚；本文件与 `docs/requests/probe-readout-v2.md` 为新增。`docs/specs/character-bqa.md` 等其它落区文档也使用了旧 RVA/新名（如 `bqa`→`bqp` 等），需要各自 owner 按本表重锚；本次未改其它文档。

## 5. 未映射/未验证清单

- 默认 `StatusEffectBehavior.bcg` 与 `Character.bpu` 基类的 ICF-stub 新址未唯一确定（不影响闭式；`blx`/Elite 仍走 rt）。
- `Character.bqa` 基类（旧 `0x698760`）在新二进制中无同名脚本符号；两个覆写 `Player.bqp @0x577970`、`Enemy.bqp @0x7f62d0` 已确认。
- `SourceCritChanceBonusBehavior.bcv @0x4c0e00` 体未展开；默认 `bcg` 指向共享 stub `0x437c50`，是否为 0 返回值未逐指令确认（`blx` 仍 rt）。
- `Player.ghg @0x574f90`、`Player.ggj @0x570e40`、`Player.ggz @0x574130`、`bf.bam @0x4b90f0` 未展开；`Player.bqk` 表语义与 `Player.bqh` 两表内容未闭合。
- 旧文档中个别旧 RVA 未出现在本次脚本映射（如 `0x4c0030`、`0x698760` 特殊项已标）；新函数（`bam`、`ghg`、`ggz`）没有旧对应，属新补丁扩展或旧分析未列。
- 与探针协议相关的 `wl_enter` 字段不变（RVA 变了，但事件字段偏移表按旧对象布局由探针自身随游戏版本更新；新版本 probe 字段口径需探针 owner 复核，本文件不假定新偏移）。

## 6. 对 `docs/requests/probe-readout-v2.md`

该文件已存在（spec-wl 起草、trace-analyst 追加）：列出闭式复算缺的钩子/字段（`c.vw` 的 level 输入、`bov` 对 Character 覆写、`bqh/bqk/ggv` 内部的随机点与表值、`Random.value` 抽样顺序、`bqp` 参数/返回值、荆棘第二发独立 hook、`Character.bpu`/`bcv` 等），每条含对应新 RVA。
