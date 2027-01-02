# Deskrawl-Kernel 归档对拍分析 · 最新会话

**数据根目录**：`C:\Program Files\Steam\steamapps\common\Deskrawl\BepInEx\config\DeskrawlProbe\`（9 个会话目录；最新为 `20261230T005441804Z_Sorcerer-70`，下称「最新档」）。

> 本报告是对拍口径的归档依据（只读归档、不改参考仓）。产出它的一次性分析脚本不入库，运行时在工作区 `.audit\recon\` 下（gitignore），条目如下：

**可复现脚本**（只读归档）：
- `.audit\recon\analyze.mjs`：全量 kind/顺序/不变量 a–e/归因/孤儿/BOV2，输出 `analysis-output.txt`、`analysis.json`
- `.audit\recon\samples.mjs`：候选 wl 链的原始数值与逐项校验
- `.audit\recon\chainpeek.mjs`：chain0/chain1 指针分类、parent 候选、BOV2 交叉表
- `.audit\recon\parentpeek.mjs`：events 的 parent_call_id/root_call_id 检查
- `.audit\recon\inspect_manifest.mjs`：manifest.build/readings/status 字段枚举

**一句话结论**：最新档 2505 个 wl 全部有恰好 1 条非 DOT damage 事件；`首发伤害 = (vn.result × player_bpv × bpy) × U`，`U∈[0.9,1.1]`，2505/2505 成立，**无需 bqa 修正因子**。第二发（末位 `bov_return(scaling=0.3)`）只随 `vn.crit=1` 出现，是同一 wl_seq 内 bqa 再入产生的额外计算，**不产生第二条伤害事件、不进入 amount**。

---

## 1. 全量解析

### 1.1 计数与时间线

| 项 | 数量/值 |
|---|---|
| `native-operands.jsonl` | 28457 条；`seq` 9388..37844 连续（gap=0）；`thread=1` 全程；`qpc` 单调 |
| native kinds | `wl_enter` 2505、`bov_return` 3904、`vm_return` 2505、`vn_return` 2505、`character_bpv_return` 2666、`player_bpv_return` 2666、`player_bpz_return` 5304、`bpy_return` 5304、`gcr_return` 1098 |
| 其中 `wl_seq=0` 孤儿 | 338 条 = C/P 161 对 + bpz/bpy 8 对（见 §1.3） |
| `events.jsonl` | 2668 行 = archive_start 1 + damage 2666 + archive_seal 1；call_id 1..2666 连续 |
| damage | 2666 = 非 DOT 2505（`is_dot=false`）+ DOT 161（`is_dot=true`） |
| `snapshots.jsonl` | 5332 快照 = 每个 damage 的 before/after；`stage` ∈ {before, after} |
| 目标/攻击者 | target 仅 `actor-1`（TrainingDummy），attacker 仅 `actor-2`（Player）；无多目标样本 |

### 1.2 每 wl 的事件顺序模式（6 种，合计 2505）

记号：`E`=wl_enter，`B`=首发 bov_return（首次），`V`=vm，`N`=vn，`C`=character_bpv，`P`=player_bpv，`Z`=player_bpz，`Y`=bpy，`G`=gcr，`B2`=末位 `bov_return(scaling=0.3)`。

| 模式 | wl 数 | crit | is_direct | bpv 对数 | 条件 |
|---|---:|---:|---:|---:|---|
| `E B V N C P Z Y Z Y Z Y B2` | 791 | 1 | 0 | 3 | 非 direct 暴击 |
| `E B V N C P Z Y` | 612 | 0 | 0 | 1 | 非 direct 非暴击 |
| `E B V N C P Z Y G Z Y Z Y B2` | 601 | 1 | 1 | 3 | direct 暴击 |
| `E B V N C P Z Y G` | 494 | 0 | 1 | 1 | direct 非暴击 |
| `E B V N C P Z Y Z Y B2` | 4 | 1 | 0 | 2 | 非 direct 暴击（少 1 对） |
| `E B V N C P Z Y G Z Y B2` | 3 | 1 | 1 | 2 | direct 暴击（少 1 对） |

- 每个 wl 恰有：1 个 `wl_enter`（`wl_seq` 无重复）、1 个首发 bov、1 个 vm、1 个 vn、1 个 C、1 个 P；`gcr` 0/1 个；`bpy/bpz` 1 对（非暴击）或 2–3 对（暴击）。
- **暴击 1399 条全部有且仅有 1 条 B2；非暴击 1106 条没有 B2**。`B2` 恒为该 wl 的最后一条 native 记录。
- 多组 bpy/bpz：每链各次的 `player_bpz_return` 值完全相同、各次 `bpy_return` 值完全相同（`bpyDiffVals=0`、`bpzDiffVals=0`）；额外对不是多次命中，只是同值重算。`gcr` 最多 1 个，不重复。
- `gcr` 只出现在 `is_direct=1` 链（1098/1098），且恰在最后一对主 Z/Y 之后；direct 暴击的额外 Z/Y 对在 G 之后，non-direct 的额外对直接续在主对之后。`gcr.result` 恒 1。
- 多目标：不存在。全部 event `target_id=actor-1`；`primary_target_ptr` 全程同一值 `1CA15EA6A80`；`targets_ptr` 有 1570 个不同值（每次分配不同，不能当目标列表）；无「一 wl 多 damage」样本。

### 1.3 wl 与 damage 事件的关联

- **一一对应**：2505 个 `wl_seq` ↔ 2505 条 `is_dot=false` damage 事件，按非 DOT 事件顺序第 k 个 wl ↔ 第 k 条非 DOT 事件；同序 `call_id` 递增。逐 wl 校验：`event.crit == vn.crit` 2505/2505；`gcr 出现 ↔ event.can_dodge=true` 1098/1098、`无 gcr ↔ can_dodge=false` 1407/1407；`event.source_id` 与 `wl_enter.ability_ptr` 对应关系 2505/2505；`damage_type` 3→lightning 1885、1→fire 620，全一致。
- **排序键**：以 `wl_seq`/`seq`/`qpc` 为准。`event.t` 只有 5 位小数（约 0.01ms 分辨率），比 qpc 粗；同帧多次 wl 的 `t` 可相同。qpc 时间顺序与 seq 一致，无倒序。
- **DOT 不在 wl 链内**：161 条 DOT（全 `source-5`=Burn、fire、crit=false）各对应一段 `wl_seq=0` 的 C/P 记录：`character_bpv_return(11.114399939775467)` → `player_bpv_return(19.3190401571846)`，`ability_ptr="0"`，没有 enter/bov/vm/vn/gcr/bpy。每条 DOT 的下一非 DOT `wl_enter` 之前都紧邻这样一对 C/P（161/161 命中，且全部 161 个此类 wl 被覆盖）。→ **DOT tick 只触发 bqa 的 C/P 钩子，不走 `DamageEffect.wl`**；不要把它算进出手链。
- **8 对 `wl_seq=0` 的 bpz/bpy 孤儿**：`ability_ptr=1C9D4C5F380`（既非 3C40 也非 5FA80），多数 `Z=0.5, Y=1.5`；另 2 对为 `Z=0.1409090906, Y=1.1409090906`（seq 12937）和 `Z≈0.43863636, Y≈1.43863636`（seq 25251）、`Z≈0.42045453, Y≈1.42045453`（seq 37796）；总计 seq 9389、12937、16733、21035、25251、29473、33596、37796，约每 2–120s 一次，无对应 damage 事件。→ 非主动出手来源（未解外部/预览计算），对拍主链时按 `wl_seq=0` 过滤。
- `events.jsonl` 所有 damage 的 `parent_call_id=null`、`root_call_id==call_id`、`returned=true`、`dodged=blocked=overkill=null`、`hp_delta=null`；`can_dodge=true` 仅出现在有 gcr 的 direct 链。无未命中/闪避/格挡/0 命中样本。

### 1.4 指针 → 角色 / 来源 / 技能

`manifest.dictionaries` 只有 `actors`（actor-1 target/TrainingDummy，actor-2 player/PlayerController）与 `sources`（source-1..9；没有 ability_ptr 字典）。映射通过事件 `source_id` 与 `wl_enter.ability_ptr` 的一致性建立：

| 来源 id | manifest 名称（kind） | 技能显示名（Reverse SO） | wl 数 | 首发特征 |
|---|---|---|---:|---|
| source-4 | `SorcererStrongAttack3`（ability） | Lightning Storm | 2502 | `3.075` lightning ×477；`9` fire ×618；`0.5` lightning ×1407 |
| source-9 | `SorcererBasicAttack4`（ability） | Flame Lightning | 3 | `0.875` lightning crit（wl13504）；`0.78` fire noncrit（wl13518）；`9` fire crit（wl13527） |
| source-5 | `Burn`（status） | — | DOT 161 | 仅 DOT |

- **ability_ptr → 来源/名称**：`1C9D4C63C40` → source-4 → SorcererStrongAttack3；`1C9D4C5FA80` → source-9 → SorcererBasicAttack4。二者与 event.source_id 的对应在 2505 条上一致；`source-4` 是主技能，`source-9` 只在 142.3s 同帧出现 3 次。技能显示名来自 `C:\Code\Deskrawl-Reverse` 的 AbilityData（`SorcererStrongAttack3`="Lightning Storm"，`SorcererBasicAttack4`="Flame Lightning"），manifest 本身只给机器名；`build.live.heroData.abilities` 也列出上述名字。DOT source-5 由 manifest 直接命名 Burn。
- **`9` fire 追加效果**：使用 hex `330afe2be9025f32e95f1273…`，以独立 `wl_enter` 出现 619 次（source-4 618 + source-9 1）；其技能名/触发源不能仅由 manifest 判定（见 §3 缺口），暂称「9 fire 追加 wl」。
- **`caster_ptr`**：2505/2505 全为 `1CA0AE78800`，与 `event.attacker_id=actor-2` 对应，是唯一施法者 Player；归档没有多施法者，不能从其他样本反推 caster_ptr→actor 的通用映射。`caster_ptr` 从不出现在 chain0/chain1 或事件字段里。
- **hex → 行为**（`attack_scaling_hex` 前 24 位）：`8f138709…`=3.075 lightning，477 wl，crit 268，gcr 477；`330afe2b…`=9 fire，619 wl，crit 335，gcr 619；`8fe4240a…`=0.5 lightning，1407 wl，crit 795，gcr 0；`479e584d…`=0.875 lightning 1 条（crit）；`03554ada…`=0.78000003 fire 1 条（noncrit）。BOV2 一律用 `scaling=0.3`，且无 hex 字段。
- `bpy - bpz` 按来源恒定：source-4 为 `2.520000055`（2502 条），source-9 为 `1.400000006`（3 条）；bpy 的波动来自 bpz。`character_bpv` 恒 11.114399939775467（有 C 时）；`player_bpv` 仅两档：`17.78304016862869`（14 wl：9390、12938、12946、15871、15880、23196、25254、26861、26870、26878、31729、31738、31747、31755）或 `19.3190401571846`（其余 2491 条）；C/P≈1.6，但最终乘区使用的是 **P（player_bpv）**，不是 C。
- `vm` 取值 4 个：lightning `4.396249890327454` / `3.4049999490380287`；fire `4.746249884366989` / `3.7549999430775642`。vm 与 crit、gcr、ability 无固定关系，状态来源未解。
- `BOV1.result = floor(scaling × W)` 的隐藏连续量 W 随链变化；BOV2 与同一 W 一致：`floor(W×scaling1)=B1` 且 `floor(0.3×W)=B2`，1399/1399 成立（见 §2e）。

---

## 2. 全量不变量

### a) 首发 `trunc(bov1.result × vm.result) == vn.input`

**2505/2505 通过，误差为 0 的 2505 条（即全部）；最大误差 0。**

- 2505 个乘积全部是非整数（0 个整数积），所以「截断」不是空验证。
- 2505 个输入全部等于向下取整；`Math.round` 只有 1294/2505 相符（1211 条乘积小数部分 ≥0.5）。→ 行为是 **截断/向下取整**（正数下 trunc=floor）；不是四舍五入。
- 样例 wl9390：`16740 × 4.396249890327454 = 73593.22316408157 → 73593 = vn.input`。
- 双精度直接相乘即得；无需补偿阶或修正因子。

### b) 首发位置、后续序列

- 每 wl 的**第一个** `bov_return` 总在 `vm_return` 之前，2505/2505；第一个直接进入 `vm→vn`。除首个外其余 `bov_return` 全是末位 `scaling=0.3` 的 B2（共 1399 个，1399/1399 都在所有额外 bpv/bpy 对之后、下一 wl_enter 之前）。
- 顺序分组：主 Z/Y 对（=首发阶段的 bpy/bpz）→ `gcr`（仅 direct）→ 额外 Z/Y 对（仅暴击触发；direct 在 G 后，non-direct 紧接主对）→ B2（仅暴击，最后）。非暴击没有额外对、没有 B2。
- 额外 bpv/bpy 对：1399 个暴击链中 1392 个多 2 对（合计 3 对），7 个多 1 对（合计 2 对）：wl9390(dir,gcr)、12946(nodir,no gcr)、15880(dir,gcr)、23196(dir,gcr)、25254(nodir,no gcr)、26878(nodir,no gcr)、31755(nodir,no gcr)。
- 时序（qpc，相对 gcr 或 non-direct 主 bpy 的锚点）：锚点→首个额外 bpy `min 1.73 / p50 4.60 / p95 12.95 / max 294.87 ms`；额外对 1→对 2 `0.05–1.16 ms`；末额外→B2 `0.04–5.50 ms`（p50 0.08）；整链（wl_enter→B2）`2.25–305.6 ms`，p50 5.73。**B2 之后才到下一 wl**：B2→下一 wl_enter 最小 0.68ms，0/1398 个 B2 落在下一 wl 之后。wl9390 的 294.6ms 是一次最大延迟异常（同 wl_seq 仍成立）。
- B2 与首发的量级关系：B2 `scaling=0.3`，`B2 ∈ 1633..2462`（末段 929 条为 2462）；B2 不是把首发结果再乘某个系数。它等于 `floor(0.3W)`，与首发共享 W；详见 §2e。

### c) `vn.result / vn.input`

- **crit=0：1106/1106 精确为 1**（`result === input`，ratio=1.000000000）。
- **crit=1：1399 条**，ratio 只有 3 个精确值：
  - `8.390000343322754`：607 条（全 source-4）
  - `6.989999771118164`：790 条（全 source-4）
  - `6.890000343322754`：2 条（全 source-9；wl13504、13527）
- crit=1 ratio 的 min 6.890000343 / max 8.390000343 / mean 7.597290942；`(ratio−1)` mean 6.597290942。不同 direct/gcr、ability、damage_type 均可出现同一 ratio；ratio 不依赖 bpy、vm、bpv。
- 判定：**暴击乘法发生在 `vn` 内部**（`crit` 输出直接决定倍率；非暴击恒 1，可视为无暴击乘区）。倍率远高于 `bases.critDamage=1.5`，且同档内已出现 6.99/8.39 两档、跨会话（前一档 `20261230T005322881Z`）出现 4.53/5.93/6.03/7.43 等值，故它包含会随状态/时间变化的暴击伤害加成，**不能当作固定常数**；归档没有 per-hit 派生属性，无法仅凭本档判定 6.99 与 8.39 的切换来源。

### d) 最终伤害与 wl 侧可解释范围

对每个非 DOT damage 事件，定义

`P = vn.result × player_bpv.result × bpy.result`（`gcr/msq/msv/vf` 在本档恒为 1，乘不乘数值相同：`gcr` 有则 1、`mta=1`、`msq=msv=1`、`msw=1`）

`implied = amount / P`

**结果：2505/2505 的 implied 都落在 [0.9, 1.1]；无一例外。**

- 全体分布：min `0.9001687865004383`（wl35591，noncrit）、max `1.099878448196865`（wl36810，crit）、mean `1.0006160935`、p05 `0.9103493`、p50 `1.0012117`、p95 `1.0880094`。
- 分箱：`[0.9,0.95)=618`、`[0.95,1)=622`、`[1,1.05)=615`、`[1.05,1.1)=650`；`[0,0.9)` 和 `[1.1,∞)` 均 0。近似均匀覆盖，符合 `Random.Range(0.9,1.1)`（每击独立）。
- 分组：crit=1 n=1399（min 0.900172 / max 1.099878 / mean 1.000859 / 1399 in range）；crit=0 n=1106（min 0.900169 / max 1.099184 / mean 1.000308 / 1106 in range）。gcr=1 n=1098 mean 1.000377；gcr=0 n=1407 mean 1.000802。source-4 n=2502 全通过；source-9 n=3 全通过（mean 1.038682）。
- 对照排除项：去掉 bpy 0/2505；把角色 C 当 P 0/2505；额外乘 bpz 会发散 0/2505；去掉 player_bpv 0/2505。→ **P 必须包含且只应包含 player_bpv 与 bpy（C 不进末乘区）**。
- 备注：`gcr`、`msq`、`msv`、`mta` 在本档全为 1，因此本档只能证明「不乘任何 ≠1 的修正仍成立」，不能证明它们作为独立乘区的语义；`vf` 取 1 或 `mta=1` 等价。`source_hit_fraction=0`、`base_damage=0` 全档，相应分支本档未覆盖。
- **结论**：wl 出手侧从 `bov1 → vm → vn → player_bpv/bpy → amount` 已完整解释到最后一击（误差只剩未记录的 `Random.Range` 连续随机数）；**不需要假设 bqa 里有额外统一乘区或减伤**。整数 amount 是 `P×U` 后取整的结果；归档无法区分 round/trunc，因为可由选择 U 吸收。

### e) 第二发（`bov(scaling=0.3)`，如 1633）

- **触发条件：仅随 `vn.crit=1`**。暴击链 1399/1399 各 1 条；非暴击 0 条；无链有 2 条。与 `is_direct` 无关（direct 604 条、non-direct 795 条均出现），与 ability 无关（source-4 1397 条、source-9 2 条均出现），与 damage_type 无关（lightning/fire 均出现）。交叉表：crit=1/direct=1/dt3=269；crit=1/direct=1/fire=335；crit=1/direct=0/dt3=795；crit=0 组全为 0。是否「只因 crit」还是「与 crit 同时由 bqa 触发」在本档不可区分（两者完全共线）。
- **与 bpv/bpy 的关系**：B2 本身不带 `ability_ptr/damage_type`；除公共字段外，记录只有 `caster_ptr, base_damage=0, scaling=0.3, result`；它不是额外 bpv 对的直接乘积结果。额外 bpv/bpy 对发生在同一 wl_seq 内，值与原对相同；B2 在额外对全部结束后才出现，随后该 wl 结束。B2 与首发共用同一个隐藏连续量 W：验证 `floor(W×scaling1)=B1 且 floor(W×0.3)=B2`，1399/1399 可行（找到交集区间，无坏样本）。朴素用整数重建 `trunc((B1/scaling1)×0.3)` 只有 1346/1399，因为整数 `B1` 丢失了 W 的小数部分（例如 `0.5` 的 W≈5546.7 给出 B1=2773，而 `0.3W=1664.0`→B2=1664；`17056/3.075≈5546.7`；`0.3×8206.67=2462`）。→ `B2 = floor(0.3×W)`，不是从 B1 整数再乘可得；需保留 W 的连续区间或原始 W。
- **是否有第二条 damage 事件：没有。** 2505 wl ↔ 2505 非 DOT 事件完全配平，没有任何事件可用 B2 解释；amount 均由首发 P×U 解释（§2d）。没有第二条非 DOT damage、也没有 1399 数量的额外事件（DOT 161 条是 source-5 Burn，且与 B2 无关）。若把 B2 作为伤害加进 amount，implied 立即失衡（不成立）。
- **如何识别**：按 `wl_seq` 分组后，`bov_return` 中首条为首发；若还有一条 `scaling=0.3` 的 `bov_return` 且在最终额外 `bpy_return` 之后、无后续 `vm/vn/bpv/gcr`、无后续 `wl_enter` 同 seq，就是 B2。时间上 B2 在末额外对后 0.04–5.5ms，在下一 wl 前 ≥0.68ms；其 `seq` 紧邻链尾，`result` 为 1633..2462 量级。
- **调用链位置（结合既有反汇编认知与归档）**：`wl_enter → B1 → VM → VN → C → P → 主 Z/Y → [G] → 额外 Z/Y×1–2 → B2 → 下一 wl`。额外 Z/Y 与 B2 都发生在 G 之后、同一 wl_seq 有效期内；它们没有新的 `wl_enter`、没有第二套 B1/VM/VN/C/P/G。这符合「wl 本体的首发路径只走一次，进入 bqa 后（或其回调中）再入 bpy/bpz 并在 crit 路径补算 B2」，**不是 wl 本体重入**；但归档不含调用栈/qpc 以外信息，不能单凭归档把调用点钉死在 bqa 某行——需 bqa 内打点/反汇编确认。数值上 B2 的 `0.3` 与 `SorcererSpecial1 Ice Nova` 的 DamageEffect base 0.3、`Burn.damage_per_tick=0.3` 都巧合，不能据此断定技能归属（B2 无 damage_type、无 ability_ptr，且 Ice Nova 无对应 wl；Burn tick 量级为 319559–539375，与 B2 1633–2462 不同量级）。

### 关键样例校验

| wl / call | 类型 | B1 (scaling) | VM | VN input / crit / result | C / P | Z / Y | G | B2 | amount / implied |
|---|---|---|---|---|---|---|---|---|---:|---:|
| 9390 / 1 | crit, direct, 3C40, lightning | 16740 (3.075) | 4.396249890327454 | 73593 / 1 / 617445.2952661514 | 11.114399939775467 / 17.78304016862869 | 0.42954546213150024 / 2.94954551756382 | 1 | 1633 | 34450481 / 1.0637404939 |
| 9455 / 7 | crit, direct, 3C40, fire | 49922 (9) | 3.4049999490380287 | 169984 / 1 / 1426165.818359375 | 11.114399939775467 / 19.3190401571846 | 0.4749999940395355 / 2.995000049471855 | 1 | 1664 | 80074428 / 0.9703791190 |
| 9469 / 8 | noncrit, direct, 3C40, lightning | 17056 (3.075) | 4.396249890327454 | 74982 / 0 / 74982 | 11.114399939775467 / 19.3190401571846 | 0.40454545617103577 / 2.9245455116033554 | 1 | — | 4577353 / 1.0804718496 |
| 9478 / 9 | crit, non-direct, 3C40, lightning | 2773 (0.5) | 4.396249890327454 | 12190 / 1 / 102274.10418510437 | 11.114399939775467 / 19.3190401571846 | 0.40454545617103577 / 2.9245455116033554 | — | 1664 | 6052711 / 1.0474669392 |
| 13527 / 391 | crit, direct, 5FA80, fire | 60381 (9) | 3.7549999430775642 | 226730 / 1 / 1562169.777841568 | 11.114399939775467 / 19.3190401571846 | 0.25 / 1.6500000059604645 | 1 | 2012 | 54541664 / 1.0952938799 |

补充（source-9 边界）：wl13504/call389，crit direct lightning，B1=5829(0.875)，VM=4.746249884366989，VN 27665/1/190611.859498024（ratio 6.890000343），C/P=11.1144/19.31904，Z/Y=0.21590909361839294/1.6159090995788574，G=1，B2=1998，amount=6234228，implied=1.0476839517。wl13518/call390，noncrit direct fire，B1=5233(0.78000003)，VM=3.7549999430775642，VN 19649/0/19649，同 Z/Y，G=1，无 B2，amount=596879，implied=0.9730684127。三者在同一帧（t=142.30586, frame 8369）内连续出现。

---

## 3. 原始状态可用性

### 3.1 `manifest.build` 可读字段（最新档）

- `hero="Sorcerer"`、`level=70`。
- `bases`：`{"level":70,"maxHealth":1204,"damage":0,"moveSpeed":3,"critChance":0.05000000074505806,"critDamage":1.5,"attackSpeed":0,"dodgeChance":0.05000000074505806,"maxMana":100,"primaryStat":10,"lifeOnHit":0}`。
- `pools`：7 个池 `pmu,pmy,pni,pnk,pmv,pmz,pnj`，池内按 StatType id 字符串索引数值（如 `pmu["2"]=689.1499862670898`、`["7"]=2722.0999755859375`、`["8"]=5467.8499755859375`、`["20"]=473`、`["21"]=0.8800000548362732`、`["24"]=1.5`、`["32"]=1.8700001239776611`、`["35"]=37.10000038146973`）。
- `flatPools=["pmu","pmy","pni","pnk"]`；`percentPools=["pmv","pmz","pnj"]`；`pohEleBonus=0.25`；`pohDisabled=false`。
- `conversions`：`{talents:[5 项], equipment:[6 项]}`；项字段样例：`{talent,maxPoints,effect,effectPathId,source,target,sourceName,targetName,base,perLevel,requiredStatus}`，如 `HunterTalent37, Attack Speed To Physical Damage, source=6, target=23, base=0.125, perLevel=0.125`；`MonkTalent36 Dodge To Critical Damage`；`SorcererTalent33 Ice Block Recovery`。
- `save`（原始存档镜像，14 键）：`SelectedHero="MageHero", Level=70, BasePrimaryStat=10, BaseMaxHealth=1204, BaseMaxMana=100, BaseDamage=0, PlayerName, EquipmentSlots(13 槽), InventorySlots, CarriageSlots, ItemRegistryEntries, AllocatedTalents(12 项), ParagonStats, RuneSlots, LearnedAbilities(14 项含 Level/XP)`。样例：`LearnedAbilities` 中 Lightning Storm/Ice Nova/Flame Lightning 均 Level 10；`AllocatedTalents` 含 SorcererTalent10=8、Talent39=8、Talent42=8、Talent20=10 等。
- `meta`：`{time,pid,mode:"beta",slotIndex:0,hero:"Sorcerer",warnings:[],debug:{nameCache:701,talentNameCache:187,generated:79,live:{Inventory,Storage}}}`。
- `live`（运行时实时状态，9 键）：`equipment`（12 件，含 `slot/slotName/uid/name/itemType/equipSlotType/generated{...}`）、`inventory`（11）、`storage`（92）、`runes`（6：`SorcererSetRune3_1..6`，各 level 6）、`paragon`（3：stat 13×37、4×50、14×50）、`talents`（8：SorcererTalent10=8、15=1、18=6、39=8、4=4、40=1、42=8、5=1）、`abilities`（14 个名字）、`heroData`（heroName/primaryStat/heroClass/abilities 列表）、`warnings=[]`。样例装备：Weapon `AncientDivineMace2`、Helm `AncientDivineHelm3`、Chest `LegendaryChestArmor3`、Pants `LegendaryPants3`、Belt `LegendaryBelt3`、Ring2 `AncientDivineRing2`，以及 3 颗 `GemRuby6`（`generated.modifiers` 有 stat/type/value，itemLevel=990、rarity=Divine、upgradeLevel=8 等）。
- **重要异常：`build.save` 与 `build.live` 不一致**：save.EquipmentSlots 是 `LegendaryStaff2/LegendaryHelm4/…`，live.equipment 是 `AncientDivineMace2/AncientDivineHelm3/…`；talents/abilities 等级也有差异。`live` 才是命中时刻的运行时状态；`save` 是磁盘存档镜像，不能用于当次伤害重算，二者差异原因（运行时未落盘/修改器/换装）归档无法判定。

### 3.2 `snapshots.readings` 与 statuses

- 快照行：`schema_version,kind,snapshot_id,call_id,stage,t,t_wall,frame,readings,warnings`。
- `readings` 是键为 `"0"`、`"1"` 的对象：`{actor_id,role,health,mana,statuses}`。`readings["0"]`=target/actor-1，`health=null,mana=null`（全部 5332 条 target reading 的 health 为 null；warnings 为 `["target_health_unavailable"]`）；`readings["1"]`=active_player/actor-2，`health=7332,mana=189`（snap 0 样例，全程为数值）。**没有**目标血量、护甲、属性面板、资源之外的额外读数；**没有**每击派生的 stat/乘区快照。
- `statuses` 是数组，条目字段 20 个：`instance_id, definition_id, definition_runtime_type, name, category, remaining_seconds, total_duration_seconds, expires_at_wall_seconds, tick_timer_seconds, tick_base, tick_scale, stacks, stackable, max_stacks, tick_rate, applied_by_actor_id, instance_raw{nbl,nbm,nbp,nbu,nbv,nbw,nbz,ncb,ncc,ncd}, behaviors[...]`。
- 行为只有 3 类：`StatModifierBehavior` 仅 `runtime_type`（**无数值、无 stat 字段**）；`CCDiminishBehavior` 仅 `runtime_type`；`DamageOverTimeBehavior` 额外有 `damage_per_tick=0.3, damage_type="fire", can_crit=false, reapply_mode=0`（Burn 样例）。
- 最新档 statuses 名/出现次数：BossTenacity 5332、Burn 5304、SorcererTalent40 2064、MageFlameAura 2058、AncientReckoning 5330、LegendaryPants3 5302、LegendaryBelt3 3152。均为「命中边界」采样，无连续 tick 状态。Burn 样例：`tick_base=16400.54941630492`、`tick_scale=2.94954551756382`（恰等于 wl9390 的 bpy；全档 tick_scale 有 6 个取值，与 bpy 同值域）、`tick_rate=0.5`、`damage_per_tick=0.30000001192092896`；`tick_base` 会变化（样例 16400.55→16541.15），说明 Burn 参数带运行时状态，其完整 tick 公式未在本任务验证。

### 3.3 仅凭归档能否算出 wl 输入？缺什么

**结论：不能完全算出。** 能从归档直接读出的只是 `wl_enter` 与钩子返回值（witness），不是从原始状态推导的结果：

| 量 | 归档现状 | 缺失 |
|---|---|---|
| `mst/msq/msr/msp/msu/msv/msw/msz/mta/mtb` | 全档常量（mst=0,msq=1,msv=1,mta=1 等），可直接核对 | 均为 1/0，没有变化样本；无法由原始状态推导，也无法验证语义 |
| `scaling`（3.075 / 9 / 0.5 / 0.875 / 0.78） | 来自 BOV 记录 | manifest 无 AbilityData 的 damage effect 表/等级系数；`save.LearnedAbilities` 只有 Lightning Storm L10，而 3.075 对应 L22（base 1.5 + 0.075×(L−1)）；9 fire 追加效果来源未定；live.runes（SorcererSetRune3_*）与装备/天赋如何给出 override 未在归档内解析。需 SO dump + 技能等级/override 规则 |
| `bov` 的 W（隐藏连续量） | 仅见 `result=floor(scaling×W)`，可由多处 scaling 约束 W 区间 | W 本身未记录（推测来自角色面板 Damage/攻击力聚合）；只有区间，无法从 state 得到精确 W |
| `vm`（4.396/3.405/4.746/3.755） | 只见返回值 | 4 个值按 damage_type/状态切换，但依赖哪些 buff/状态数值未知；快照无派生 stat，无法重算 |
| `vn`：crit 判定、crit 倍率 | 只见 `crit` 与 result；倍率 6.89/6.99/8.39 | `bases.critChance=0.05`、`critDamage=1.5` 只是基础值；实际倍率含状态加成（跨会话不同），且无随机 roll；需暴击伤害聚合 + 每击状态数值 |
| `player_bpv`/`character_bpv`/`bpz`/`bpy` | 只见返回值；C 恒 11.1144，P 两档 17.783/19.319，bpy−bpz 按来源恒定 | 生成逻辑（stat 聚合、条件加成、buffer 明细）不在归档；状态只有名字无数值 |
| `gcr` / `msq` / `msv` / `vf` | 全为 1 / 无变化 | 无法证明其乘区语义 |
| `Random.Range` 的 U | 由 amount/P 反推在 [0.9,1.1]；每击一个 | 精确随机值未记录；整数取整方式（trunc/round）无法判定 |

即：**归档足以对拍「给定钩子返回值→事件 amount」的闭环（已全量验证），但不足以从 `build+snapshot` 独立预测钩子输入。** 要由原始状态算出 wl 输入，还缺：AbilityData/StatusEffectData 等 SO 表与聚合规则、每击时刻的派生 stat（尤其 crit 伤害/伤害加成/VM 相关状态）、rune-set/装备 override 的解析、BOV 的 W 组成；以及逐次 `Random.Range` 的随机源。

---

## 4. 推荐首批对拍样例

均来自最新档，覆盖暴击/非暴击、direct/non-direct、两档暴击倍率、四个 source/技能及 9 fire 追加、B2 与额外 bpv 对；**没有**多目标、`source_hit_fraction>0`、`can_crit=0` 或强制暴击样本（这些需补采/其他会话）。

| 优先级 | wl_seq / call | 特征 | 期望（以归档数值为基线） |
|---|---|---|---|
| 1 | 9390 / 1 | 普通暴击、direct、StrongAttack3 `3.075` lightning、首个 B2=1633、链最长延迟 294.6ms、`player_bpv=17.783` 档 | `trunc(16740×4.396249890327454)=73593`；`vn.result=617445.2952661514`（ratio 8.39）；`P=32386170.496650945`；`amount/P=1.0637404939∈[0.9,1.1]`；额外 bpv 对与 B2 各 1 组；无第二条 damage |
| 2 | 9455 / 7 | 暴击、direct、StrongAttack3 的 `9` fire 追加 wl、crit ratio 8.39、B2=1664 | `trunc(49922×3.4049999490380287)=169984`；`vn.result=1426165.818359375`；`P=82518704.73654418`；`amount/P=0.9703791190` |
| 3 | 9469 / 8 | 非暴击、direct、StrongAttack3 `3.075`、有 gcr=1、无 B2/额外对 | `trunc(17056×4.396249890327454)=74982`；`vn.result=74982`（ratio=1）；`P=4236438.924094196`；`amount/P=1.0804718496` |
| 4 | 9478 / 9 | 暴击、non-direct、StrongAttack3 `0.5`、无 gcr、有额外 bpv 对、B2=1664 | `trunc(2773×4.396249890327454)=12190`；`vn.result=102274.10418510437`（ratio 8.39）；`P=5778426.767712803`；`amount/P=1.0474669392` |
| 5 | 13527 / 391 | 暴击、direct、BasicAttack4 的 `9` fire、source-9（全档仅 2 条 crit ratio 6.89 之一）、B2=2012 | `trunc(60381×3.7549999430775642)=226730`；`vn.result=1562169.777841568`（ratio 6.890000343）；`P=49796374.28614586`；`amount/P=1.0952938799` |
| 补 | 13504 / 389；13518 / 390 | source-9 的 `0.875` lightning crit（B2=1998，ratio 6.890000343）与 `0.78` fire noncrit（无 B2）；用于校验 BasicAttack4 两元素与 crit ratio 关联 | 见 §2 末尾补充值；两 wl 与 13527 同帧 |

对拍脚本可直接复用 `samples.mjs` 输出的 `checks` 与 `analysis-output.txt` 的 `MODE A`/`MODE B` 表；运行前确认解析器跳过 `wl_seq=0` 并把 B2 归到同 wl 的末尾（不要当第二发伤害）。

---

## 5. 异常与限制

1. **额外 `bpy/bpz` 对 + B2 仅暴击**：暴击链 bpv 对数 2–3（不是 1），全部同值；B2 是链末第 2 条 bov。解析时若「取最后一个 bov」会误把 B2 当首发；若「每条 bpy 计一次命中」会多算命中。正确：首 BOV 作首发，B2 排除在伤害公式外，bpy 去重。
2. **B2 与首发的 W 关系**：`B2=floor(0.3W)`，W 只在区间内可恢复；不能用整数 B1 反推得精确 B2（1346/1399）。需在核心实现里保留 BOV 的连续中间量或明确取整顺序。
3. **wl_seq=0 孤儿**：DOT 的 161 对 C/P、非 wl 的 8 对 bpz/bpy（ability `1C9D4C5F380`，无 damage 事件）必须过滤，否则会污染 wl 链/pending 状态；`wl_seq=0` 的 bpy/bpz 不能按 `wl_seq` 分组。
4. **指针不可作身份**：`ctx_ptr` 只有 1570 个不同值（2505 wl），`targets_ptr` 也每次变化；`chain0_ptr` 619=自身 ctx、696=更早某 wl 的 ctx、432=只在更晚 wl 出现的 ctx（疑似内存复用/共享子对象）、758 未匹配任何 wl ctx；`chain1_ptr` 全 0。chain0 从不等于 caster/primary_target/ability/effect 指针（0/2505），不是角色/目标对象；不能靠 `ctx_ptr` 或 `chain0_ptr` 合并 wl 或确定归属。`wl_seq` 是唯一稳定分组键。
5. **parent 与 msv**：`wl_enter` 没有 parent 字段；`msv=msq=msw=mta=1` 全常量（`mst=0`）。`parent.msv` 与子 `.msv` 无任何可观察差异；用/不用 parent 条件公式结果完全相同。events 的 `parent_call_id` 恒 null，`root_call_id==call_id`，DOT 也无 wl 父链。若需要真实父链，需在探针侧补字段，当前归档只能给指针候选且不可靠。另：`analyze.mjs` 早期按 `ctx_ptr` 建 wl→last 映射求 parent 时，因指针复用会把同/后一个 wl 误报为 parent（如把 9455 报成 18010），该 trailparent 输出不可用于结论。
6. **crit 倍率可变**：同档 3 个值（6.890000343 / 6.989999771 / 8.390000343），跨档更多；`critChance/critDamage` 基础值无法解释。不要把 8.39/6.99 写死；需由状态账本推导并补采不同 buff 下的样本。
7. **`bases.critDamage=1.5` 与观测矛盾**：说明 `vn` 的 crit 倍率还包含额外暴击伤害/乘区，归档缺逐击 stat；这是当前最大缺口之一。
8. **DOT 未闭环**：161 条 DOT 的 amount（319559–539375，source-5/Burn）与 tick_base/tick_scale/bpy 的关系未在本任务验证；B2（1633–2462）与 Burn 的 0.3 只是数值巧合，不能互推。DOT 与主链分开对拍。
9. **只覆盖一个测试场景**：全程单个 TrainingDummy/Player、单线程（thread=1）、qpc 单调、无多目标、无 source_hit_fraction>0、无 can_crit=0、无闪避/格挡/0 命中/overkill 样本；`target.health` 始终不可用、`hp_delta` 始终 null；不能从本档验证这些分支。`events.jsonl` 只有 damage 与 archive_start/seal，**没有 cast 记录**（manifest.limitations 亦声明 cast_not_collected / hit_outcome_not_observed / statuses_on_hit_boundaries_only）。
10. **版本/跨会话差异**：9 个会话中仅 `20261230T005441804Z` 与 `20261230T005322881Z` 有 `native-operands`；后一档没有 B2/额外 bpv 对，crit ratio 为 7.43/6.03/4.53/5.93，source-3=StrongAttack3、source-6=BasicAttack4，与最新档 source 编号/名字不同。`source_id` 只在单档内有效；跨档对拍必须按 manifest 重新映射，不可硬编码 source-4。旧 7 个会话无 native 记录。
11. **锚点精度**：事件 `t` 5 位小数（约 0.01ms）不足以细分同帧子操作；子毫秒顺序与延迟分析以 `qpc` 为准（线程 1、单调，未见乱序）。`bov2` 在下一 wl 前最小间隔仅 0.68ms，若以 `t` 排序会并帧；实现中不能把同帧全部归并后再区分 B2/下一发。
12. **qpc 单位/时钟**：序号与 qpc 递增一致；本次只验证了顺序与相对 ms，不假定其绝对零点或跨进程可比性。
13. **保存状态与实时状态不一致**（见 §3.1）：`build.save` 不能作为当次战斗输入；需以 `live` 为准，并把该差异作为采集侧/存档侧问题记录。
14. **B2 技能归属未知**：B2 无 ability_ptr/damage_type；0.3 与 Ice Nova、Burn 均契合。在核心实现中应把「crit 后 bqa 补算 0.3W」留为待定机制，而非直接映射到某个技能，否则会把推测写成结论。

---

*本报告所有数字均由上述脚本在本任务中重新全量计算/复核；`analysis-output.txt` 为最新运行输出。*
