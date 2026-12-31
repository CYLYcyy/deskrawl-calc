# 新构建机制规格：Mastery / DivineRing4 / Hydra DOT / ConditionalDamage / 新效果类（U-035…U-041）

- **适用构建**：新 `GameAssembly.dll`（SHA-256 `ac597e35…c24cd2b`，`dump.cs`/`script.json` 为 2026-12-31 重导版）。旧构建 RVA 与映射见 `docs/recon/rebuild-wl.md`。
- **范围**：只覆盖 `docs/recon/new-mechanics-impact.md` 的 U-035（Mastery）、U-036（DivineRing4）、U-037（Hydra 毒）、U-040（`ConditionalDamage.Multiplicative`）与 U-041（新效果类）的实现所需机制。不重写旧 wl 链，只写这些机制接入 wl/bpv/vn 的增量。
- **状态标记**：【实】= 入口到数值公式已由反汇编闭合；【半】= 机制主线闭合，但运行时输入或一个外部消费者未闭合；【未】= 只定位入口/字段，公式或消费端点未闭合。
- **来源约定**：`RVA` 均为新构建 RVA；"asm" 指本次 `.audit/rebuild-wl/new/<rva>_*.asm` 反汇编（产物不入库）；SO 数值来自 `C:\Code\Deskrawl-Reverse\data\so_dump\*.json`；汇总见 `docs/recon/new-mechanics-impact.md` §3。结论以反汇编为准，与 impact 文档冲突处在文末 §8 列出。

---

## 0. 一页结论

| 编号 | 机制 | 接入点 | 闭合 | 当前缺口（详见 §7） |
|---|---|---|---|---|
| U-035 | 天赋点 Mastery → 属性账本 | `Player.OnEnable` / `Player.gbo`：`ii.eme()` → `Player.gbp(player, pvy(+0x290), dict)`；`fzq(+0x55f8d0)` 在 `bow` 中读 `pvy` | 【半】 | `elz` 的存档点数字段来源（`emh`/`elk`/存档）；`fzq`/`bow` 逐 Stat 展开未做；缺运行时 pvy 样本 |
| U-036 | `DivineRing4` 控制/减速增伤 | `cer` 把两值加到 `Player.pxa(+0x34C)` / `pxb(+0x350)`；`Player.bqk` 尾部按目标状态取用 | 【半】 | `pwy(+0x344)`/`pwz(+0x348)` 的业务命名与调用者（`ggn` 无调用者）；`bpv/bpx/bpz` 谓词所需的控制器字段时间点；缺样本 |
| U-037 | `WorldBossHydraVenom` 毒 DOT + Miasma | DOT 施加 `bcf`、每跳 `bcg`、伤害基数 `bck`、暴击 `bcj`；Miasma 走 `bcw` 产 `StatModifier` 列表 | 【半】 | 施加者/`bo` 初始化（层数、时间）；`StatModifier` 列表应用端；`bld/ble/blf/bla` 只用签名；`Character.bqj` 类型修正未逐分支；毒 DOT 暴击 `bpr`（ability=null）路径未在归档验证 |
| U-040 | `ConditionalDamage.Multiplicative` | `cer` 写 `Player.pxl(+0x3A0)`；`Player.bqk` 的 pxl 循环（`S0`→加算→乘算） | 【实】 | 运行时状态/ability 上下文（控制器标志、`curAbility`）仍需样本；`Player+0x588` 的旧条件列表未展开 |
| U-041 | 新效果类：`AbilityModifier` / `DamagePerActiveSummon` / `AbilityCenterDamage` / `AbilityEffectOverride` / `AlwaysHealthConditionalDamage` | `cer` 写 Player 容器；`vn`/`bqk`/`xa` 消费或由 `gga/ggb/ggv` 计算 | 分别【实】/【半】 | `AbilityModifier` 非 Stat23 分支、`AbilityCenterDamage` 的角度 helper `0x4ecfe0`、`AbilityEffectOverride` 的消费端、`DamagePerActiveSummon` 的 `pxc` 维护、`AlwaysHealthConditionalDamage` 的 Player 装配链 |

**当前无任何运行时样本命中这五组机制**（基线 20261231T032021032Z 的归档不覆盖），因此所有"闭式"都只到反汇编；带 `[F]` 的字段必须由新归档补齐后才能验收。

---

## 1. 公共依赖与新名字

### 1.1 名称对照（新 → 旧语义）

| 新名/RVA | 旧名/说明 |
|---|---|
| `Player.bqk 0x572840` | 旧 `Player.bpv`（`double(Player, Character*, AbilityData*, int DamageType)`）；**不是**旧 `Character.bpv` |
| `Character.bqk 0x6a1e00` | 旧 `Character.bpv`（基类护甲/状态乘区） |
| `Character.bqg 0x6a1b40` | 旧 `Character.bpr`（暴击概率） |
| `Character.bqj 0x6a1d20` | 旧 `Character.bpu`（370 insn；**未逐分支展开**） |
| `Character.bqk` 的虚拟槽 `+0x228` | 被 `bcf`/`bcg` 调用的 `target.bpv(ability)` 入口（带 `AbilityData*` 参数版） |
| `Player.bqk` 的第 4 参 `k` | `Player.bqk` 第 4 个参数 `int32`（`DamageType`） |
| `c.wc 0x4a1600` | 旧 `c.vn`（暴击/伤害判定）；内部用到 `Player.ggb` |
| `c.wu 0x4a0c50` | 旧 `c.vf` |
| `c.vw 0x4a0d30` | 旧 `c.vh` |
| `c.wb 0x4a1430` | 旧 `c.vm` |
| `c.wa 0x4a12f0` | 旧 `c.vl`（**不是**新 `c.vl`） |
| `Player.ghu 0x5773a0` | 旧 `Player.gdq` |
| `Player.gha 0x574390` | 首次在 `Player.bqk` 里看到的 `float(Player*, AbilityData*)` 因子（旧文档无对应；本轮未展开） |
| `Player.ggo 0x571d00` | `void(Player*, float a, float b)`：`pxa += a; pxb += b`（`addss`） |
| `Player.ggn 0x571cd0` | `void(Player*, float a, float b)`：`pwy *= a; pwz *= b`（`mulss`） |

### 1.2 通用判定函数（新构建）

- `AbilityData.ws@0x4a2500(ability, tag)`【实】= `ability.Tags`（`+0x28`）包含 `tag`。
- `AbilityData.InheritsBuffsFrom@?`（字段 `+0x30`）：返回继承来源 `AbilityData*`；本文件只在 `Player.ggz` 与 `Player.bpz/gcu` 引用，函数体未复核。
- `bf.bam@0x4b90f0(a, b, tag)`【实】：
  - 若 `b` 有效（`b != null && [b+0x10] != 0`）：仅当 `a == b` 返回 true；
  - 否则 `b` 无效：`tag == 9999` → true；否则 `a` 有效且 `ws(a, tag)` 才为 true。
  - `9999` 在 `AbilityTag` 中为 `None`（`AbilityTag` 枚举值：`Trap = 14`）。
- `Player.ggz@0x574130(a, b, 9999)`【实】= `bam(a, b, 9999)` 为 true，**或** `b` 有效且 `a.InheritsBuffsFrom == b`。即：`b` 为空/无效 ⇒ 恒匹配；否则要求 `a == b` 或 `a.InheritsBuffsFrom == b`。
- `Player.ggj@0x570e40(status, target)`【实】= `status` 与 `target` 有效、`ctrl = target+0x130 != null` 时 `StatusEffectController.bmw@0x4ec2a0(ctrl, status, false)`；否则 false（`target` 空会抛）。
- `bk.bau@0x4b9770(stat, value)`【实】= `min(value, statCap[stat])`（double）；本文件用到 stat 5 / 7 / 14 / 62。
- `Character.bqj`（旧 `bpu`）未解；只在 DOT `bck` 作为 `typeBonus` 出现。

### 1.3 `TargetStateCondition` 谓词表（新构建）

枚举：`Vulnerable=0, Stunned=1, Slowed=2, Elite=3, Immobilized=4, SpecificStatus=5, Distant=6`（`dump.cs`）。

| 值 | 谓词 | 实现（RVA） | 语义 |
|---|---|---|---|
| 0 | Vulnerable | inline | `ctrl = target+0x130` 非空且 `byte[ctrl+0x68] != 0` |
| 1 | Stunned | `Character.bpx@0x6a1090` | ctrl 有效且 `byte[ctrl+0x69] != 0` |
| 2 | Slowed | `Character.bpv@0x6a0ed0` | ctrl 有效且 `njc[+0x40][MoveSpeed=10] < 0 || njd[+0x48][10] < 0 || nje[+0x50][10] < 1.0`（`njd/nje` 为 `Dictionary<StatType,double>`，GetValueOrDefault 默认 0 / 1.0） |
| 3 | Elite | `Character.bpu`（虚槽 `+0x208`） | `Enemy.bpu@0x7ed8f0`：`EncounterType(+0x1CC) == 1 || == 2`；基类为 ICF 空桩（false） |
| 4 | Immobilized | `Character.bpz@0x6a1330` | ctrl 有效且 `byte[ctrl+0x6A] != 0` |
| 5 | SpecificStatus | `Player.ggj` | 见 §1.2 |
| 6 | Distant | `Character.bqf@0x6a1990` | `|pos(target) - pos(player)| > 6.0f`（`Vector3.magnitude` helper `0x49fcc0`，comiss 常量 `0x3763d68 = 6.0f`） |

> 三个状态谓词要求的控制器字节 `+0x68..+0x6E` 与上下文字典的刷新时机属运行时；归档中尚无可核样本。

---

## 2. U-035：Mastery → 属性（`pvy`）

### 2.1 数据形状

- `GameConfig.Mastery`（两份同值，`impact` §3.3）：`MasteryConfig{ PointsPerBonus +0x10, Bonuses +0x18, BonusesPerMajor +0x28, MajorBonuses +0x30 }`；`MasteryBonus{ Stat:StatType +0x10, Value:float +0x14 }`（`MasteryBonus[]`）。
- 存档侧：`MasteryState{ Counts:List<MasteryCount> +0x10, collected +0x18, claimed +0x20 }`，`MasteryCount{ id +0x10, n +0x18 }`（`dump.cs`）。`MasteryState`/`MasteryCount` 以 **id** 关联；`elz/elk` 负责把 id 映射到点数（见 §2.4）。

### 2.2 入口链

1. `MasteryManager.eme()@0x4f3c30` → 产出 `Dictionary<StatType,double>`（天赋点换算为属性加成）。
2. 两个注入点：
   - `Player.OnEnable@0x55b910`：在 `0x55c83a..0x55c864` 调 `ii.eme()`，然后 `Player.gbp(this, player+0x290 (=pvy), dict)`，`r9=0`；
   - `Player.gbo@0x566280`：同样 `Player.gbp(player, player+0x290, eme())`。
3. `Player.gbp@0x5662f0(player, a=Dictionary<StatType,ObscuredDouble>, b=IEnumerable<KeyValuePair<StatType,double>>)`【实】：
   - 遍历 `b`：`a[stat] = ObscuredDouble(value)`（字典 indexer 写，覆盖旧值）；
   - 夹持：`hpCap = bk.bau(7, stat7)`；若 `HP(+0x118) > trunc_i64(hpCap)` → `HP = trunc_i64(hpCap)`；`manaCap = bk.bau(14, stat14)`；若 `Mana(+0x120) > trunc_i64(manaCap)` → 写回（`trunc_i64` 为 `cvttsd2si` 语义）；
   - `byte[global+0x180] = 1`（`global = [globalConfig+0xB8]` 的某标志；未展开用途）。
4. 消费：`Player.fzq@0x55f8d0`（442 insn）在 `0x55fc0f` 附近读 `[player+0x290]`（`pvy`）的条目 → `ObscuredDouble` 取值 → `addsd` 累加进属性读取；`Player.bow@0x55f5a0`（override）里两次 `call fzq`（`0x55f755`、`0x55f83f`），再做 cap/softcap 运算后返回属性值。即 **Mastery 不直接改 Character 字段，而是合并进 Player 的属性读取路径**。

### 2.3 点数换算（`em*`）

设 `config = GameConfig.Mastery`：

```text
ema()  @0x4f3770 = BonusesPerMajor * MajorBonuses.Length
elz()  @0x4f3460 = Σ_{(id,n) ∈ MasteryState.Counts}  n * pointsOf(id)      // 见 2.4
emb()  @0x4f3870 = min( floor( elz() / PointsPerBonus ), ema() )
emc(i) @0x4f3930 = ((i + 1) % BonusesPerMajor == 0)                        // 第 i 个已购天赋点是否落在 major 位
emd(i) @0x4f39e0:
    q = (i + 1) / BonusesPerMajor                                          // 整数除法
    if ((i + 1) % BonusesPerMajor == 0) return MajorBonuses[q - 1]
    else return Bonuses[(i - q) % Bonuses.Length]                          // 注意是 i-q，不是 (i+1)-q
eme()  @0x4f3c30:
    D : Dictionary<StatType,double> = {}
    for i in 0 .. emb()-1:
        b = emd(i)
        D[b.Stat] = D.GetValueOrDefault(b.Stat, 0.0) + double(b.Value)      // Value 是 f32，先 f32→f64 再加
    return D
```

> `emb` 的 `floor(elz/PointsPerBonus)` 使用 `cvttsd2si` 向零截断；若 `elz<0` 视为 0 更安全，但代码未验证负值。`eme` 的累加是 **double**；`b.Value` 来自 SO 的 float。

### 2.4 `elz` 与 id→点数（【未】部分）

- `elz@0x4f3460` 读 `emh()`（取得 `MasteryState`？入口未逐行确认），遍历 `Counts`，每项先用 `elk@0x4ef4f0` 的查找表把 `id` 映射为某个对象，再用 `n * int[对象+0x50]` 累加得到总点数。
- `emh()`、`elk()` 表来源（是否为 `Mastery` 定义数组 / `GameConfig` 静态表 / 存档）尚未闭合；counts 的 n 是已收集还是已领取也需按 `MasteryState` 的 `collected/claimed` 语义核对。
- 因此 **Mastery 的总点数不能只由 SO 推出**：必须从存档/运行时取得 `Counts` 与 id→points 表。`[F]`

### 2.5 落点与缺口

- 落点：`kernel/src/damage/children.js` 需新增 `playerMastery` 模块（读 `pvy` 条目 + `fzq` 语义），或在现有属性读取层前注入 `pvy` 字典。**不在本文件改动范围**。
- 缺口：① `elz/elk/emh` 数据源与点数语义；② `fzq/bow` 对每个 Stat 的 cap/softcap 顺序（Mastery 是加在 cap 前还是后）；③ `pvy` 的刷新时机（`OnEnable`/`gbo` 何时触发）；④ `pvg` 类重置（`gbh` 是否清 `pvy`）未查。`[F]`

---

## 3. U-036：`DivineRing4`（控制 / 减速增伤）

### 3.1 注入（`cer`）

`EquipmentEffect_DivineRing4.cer@0x79e080(this, Player* a)`【实】：

```text
if (a == null) throw;
f32[a + 0x34C] += this.ControlledBonus      // PXA = 控制增伤
f32[a + 0x350] += this.SlowedBonus          // PXB = 减速增伤
```

- 字段：`ControlledBonus +0x18`、`SlowedBonus +0x1C`（均 f32，`[Min(0)]`）。
- 两条 `addss` 是**加法累加**（多个装备效果/来源叠加），不是赋值。`pxa/pxb` 初值 0（见 `Player.gbh`），由 `Player.ggo(a,b)` 也可累加（用例/调用者未查）。
- SO 原始值（`impact` §3.2）：`DivineRing4_ControlDamage = {0.70, 0.35}`；`AncientDivineRing4_ControlDamage = {1.0, 0.5}`。
- 效果描述（`ceu@0x79dc20`）把 "Controlled" 对应到眩晕/定身、"Slowed" 对应到减速；这与消费端 `bpx/bpz` / `bpv` 的判定一致（见 §1.3）。

### 3.2 消费（`Player.bqk` 尾部）

`Player.bqk@0x572840(Player* this, Character* target, AbilityData* ability, int32 damageType)` 的尾部（`0x57399d`–`0x573a70`）【实】：

```text
bool isControlled = target.bpx() || target.bpz()            // 先 bpx 再 bpz（|| 短路）
bool isSlowed     = target.bpv()
float addControlled = isControlled ? f32[this + 0x34C] : 0
float addSlowed     = isSlowed     ? f32[this + 0x350] : 0

isElite = target->vtable[+0x208](target)                    // Character.bpu / Enemy.bpu
factor  = isElite ? f32[this + 0x348] : f32[this + 0x344]   // pwz / pwy

X = (1.0 + double(addControlled) + double(addSlowed))       // 先各自 f32→f64，再依次 add
return double(factor) * (xmm7 * X)                          // xmm7 = 到这里为止的其它全部因子累积
```

- `xmm7` 是 `Player.bqk` 前半段及中间各循环累计后的结果（含 §5.2 的 pxl 条件块、`Player+0x588` 条件块，以及 §6.2 的 pxd/pxe 等因子）；本机制只在**末尾**追加 `1 + 控制 + 减速` 因子与 `pwy|pwz` 因子，**不改变**其它机制的内部顺序。
- `pwy = +0x344`、`pwz = +0x348` 的用途命名未出现在源码/SO；默认均为 `1.0f`（`gbh` 初始化）。`Player.ggn@0x571cd0(a,b)` 会把 `pwy *= a; pwz *= b`（调用者未找到）；本机制自身不写 `pwy/pwz`。在无其它调用者的构建下二者恒为 1.0，即 `factor=1.0`。
- `pxa/pxb` 生命周期：`Player.gbh@0x562ad0`（`Player.Start` 调）在 `0x563137` 写 `dword [player+0x344] = 1.0f`（`pwy=1`），`0x563141` 写 `qword [player+0x348] = 0x3f800000`（`pwz=1.0f` 且 `pxa(+0x34C)=0.0f`），`0x56314c` 把 `+0x350`（`pxb`）清 0，即 **重置 pxa=0, pxb=0, pwy=1, pwz=1**；随后装备的 `cer` 再累加。若装备在 `gbh` 之后装配，顺序自洽；若 `cer` 早于 `gbh` 则会被清零（运行时顺序未抓）。

### 3.3 闭合状态与缺口

- 【半】：注入（两字段加法）与消费（两谓词 + 最终因子）已闭合；缺失：
  1. `pwy/pwz` 是否由其它装备/技能改写的调用者（`ggn` 的 xref 未找到；可能由动态装备脚本/遗漏符号调用）；
  2. `pxa/pxb` 在装备卸下/重建时是否归零（`gbh` 只在 Start 重置；可能有其它重置路径未抓）；
  3. 目标状态谓词依赖控制器字节与 `nje` 字典；需样本确认"控制/减速"在扣血前的读取时点。
- 验收样本应覆盖可暴击/不可暴击（DivineRing4 因子走 `Player.bqk`，对所有命中生效，不依赖暴击）、控制/减速/普通/精英四象限。

---

## 4. U-037：`WorldBossHydraVenom` 毒 DOT（+ Miasma）

### 4.1 SO 与角色

三条状态（`impact` §3.1）：

| SO | 字段 | 值 |
|---|---|---|
| `SlaveHydraMireMiasma` (68191) | `StatModifierBehavior.Modifiers[]` | `{ Stat: DamagePoison(27), Type: Flat(0), Value: {Base 0.96, PerLevel 0.096} }`（`LeveledFloat`） |
| | `Duration`, `TickRate`, `Stackable`, `MaxStacks` | `6`, `0`, false, 1 |
| `WorldBossHydraDialogue` (68222) | `Behaviors` | `ImmuneBehavior` + `DialogueBehavior`；`Duration 9.5`、`StartDelay 3.5` |
| `WorldBossHydraVenom` (68223) | `DamageOverTimeBehavior` | `DamagePerTick 0.06`、`DamageType 4 (Poison)`、`CanCrit false`、`ReapplyMode 2 (Stackable)`；`Stackable true`、`MaxStacks 9`、`Duration 6`、`TickRate 1` |

- Miasma 是"每层使目标受到的中毒伤害 +96%（基础上限随等级）"；这由 `StatModifierBehavior.bcw` 在状态激活时产生 `StatModifier` 列表，而非 `StatModifierBehavior` 自身带入伤害公式。
- Hydra 毒是 9 层可叠的 Poison DOT，每跳以 `DamagePerTick=0.06` 为基数、可被 caster 的 `bov`、目标类型修正、`bpv`、层数、`nhy`、暴击（若开关）、`Min` 等缩放。

### 4.2 `StatModifierBehavior.bcw@0x4c12a0(this, bo* a, List<StatModifier>* b)`【实/半】

```text
level = int[a + 0x38]                                    // 状态等级
for m in this.Modifiers[0..Count-1] (LeveledStatModifier, stride 0x50):
    baseT  = ObscuredFloat.lot(m.Value.Base)
    perT   = ObscuredFloat.lot(m.Value.PerLevel)
    t = baseT + f32(max(0, level - 1)) * perT            // 全 f32 (cvtdq2ps/mulss/addss)
    if int[a + 0x34] > 1 && a+0x10 != null && byte[StatusEffectData(a+0x10) + 0x21] != 0:
        t *= f32(int[a + 0x34])                          // 可叠层：乘层数
    t *= f32[a + 0x3C]                                   // nhy（未命名修正）
    b.Add(StatModifier{ Stat = m.Stat, Type = m.Type, Value = ObscuredFloat(t) })   // 0xe630
```

- `bo` 为状态实例；`bo+0x38` 为等级，`bo+0x34` 为层数，`bo+0x3C` 为 `nhy` 字段（旧规格同样未命名），`bo+0x10` 为 `StatusEffectData`。`StatusEffectData+0x21` = `Stackable`（`bd` 字段布局，`dump.cs` `StatusEffectData`；`bcw` 用 `test byte [rax+0x21]`）。
- **缺口**：`bcw` 只把 `StatModifier` 追加到输出列表 `b`；谁消费该列表（属性账本聚合 / `Player` 状态结算）本次未找到调用者；列表何时生成、是否每帧/每次伤害重算未定。`StatModifier` 结构：`{ Stat:StatType +0, Type:ModifierType +4, Value:ObscuredFloat +8 }`；`ModifierType{Flat=0, PercentAdd=1, PercentMult=2}`。`[F]`

### 4.3 DOT 施加 `bcf@0x4bc500(this, bo* a, c* ctx, Character* target)`【实/半】

参数：`this` = 当前 `DamageOverTimeBehavior` 实例（`a` = 状态实例 `bo`，`ctx` = 触发施放的上下文 `c`，`target` 未使用）。`if (ctx == null) throw`。

```text
level = ctx.vh()                                          // 旧 c.vh，新 c.vw@0x4a0d30
msq   = f32[ctx + 0x8C]
ability = ctx.msa (+0x10)
bpy = (ability valid && ctx.msg valid) ? double(f32[ctx.msg].bpy(ability)) : 1.0
                                                          // 虚槽 +0x238；返回 f32
newDmg = bck(this, ctx.msg, double(msq) * bpy)            // 见 4.4
dur    = bld(controller = a+0x10, level, caster = ctx.msg, false)   // f32
mode   = int[this + 0x1C]                                 // DotReapplyMode
negInf = -inf (0x3763c00); posInf = +inf (0x3764070)
```

- **`mode == 0`（HighestDamageOverwrite，`0x4bc8a5`）**：
  ```text
  if (newDmg < old = f64[a+0x60]) return                 // comisd / jb；相等时覆盖
  f64[a+0x60] = newDmg; int[a+0x38] = level              // a+0x38 记等级
  a.bkm(ctx)                                             // bo.bkm@0x4e5ab0
  a.bkn(dur)                                             // bo.bkn@0x4e5ba0（重设持续时间）
  ```
- **`mode == 1`（Pooling，`0x4bc7a5`）**：
  ```text
  oldDmg = f64[a+0x60]
  oldRem = blf(ctrl=a+0x10, oldCaster=a+0x40)            // 剩余时间 f32/f64
  newRem = blf(ctrl=a+0x10, newCaster=ctx.msg)
  wOld   = oldRem > 0 ? f64(a+0x18) / oldRem : oldDmg    // 注意：else 分支用 oldDmg 本身（asm 字面）
  wNew   = newRem > 0 ? f64(f32(dur) / newRem) : 0.0     // divss 后 f64
  num    = wOld * oldDmg + wNew * newDmg
  if (wNew > 0) num /= wNew
  f64[a+0x60] = num
  // 然后进 common tail（下方）
  ```
- **`mode == 2`（Stackable，`0x4bc736`；Hydra 毒）**：
  ```text
  oldDmg = f64[a+0x60]
  if (oldDmg < newDmg) f64[a+0x60] = newDmg              // 等值/NaN/Inf 时保持旧值（比较顺序为 comisd old,new）
  maxStacks = ble(ctrl=a+0x10, caster=ctx.msg)           // int32
  oldCount  = int[a+0x34]
  int[a+0x34] = min(oldCount + 1, maxStacks)             // 注意：达到上限后仍保持原值，不刷新？（用 min）
  // common tail：
  int[a+0x38] = level
  a.bkm(ctx)
  f32[a+0x28] = dur                                      // TickRate? 看字段布局：a+0x28 是 Duration 相关，勿臆测
  f64[a+0x18] = f64(dur)
  if (int[a+0x54] == 1 || int[a+0x54] == 2):
      f64[a+0x20] = double(bla()) + f64(dur)             // bla@0x4e5cc0 无参，返回某时间（float 当前时间）
  ```
  `a+0x28` 在 `bcf` 中写的是 `dur`（float），`a+0x18` 写 `f64(dur)`；`a+0x60` 是每跳伤害基数；`a+0x54` 是 `BuffCategory`（取 1/2 时写 `a+0x20`，其中 `bla()` 为当前时间，推断为延迟计时）。其它 mode 直接返回（不加层不写持续）。
- 注意：`mode==2` 的 `min(old+1, maxStacks)` 意味着 Hydra 毒在 9 层后层数不再增长，但重施会刷新 `dur/时间` 与 `a+0x38` 等级（`bkm/bkn` 等由 common tail 调用）；**是否在满层时刷新时长/伤害基数取决于 `bkm` 的语义（未闭合）**。

### 4.4 每跳 `bcg@0x4bc8e0(this, bo* a, Character* target)`【实/半】

```text
if (target == null || byte[target+0x10] == 0 || byte[target+0x128] != 0) return
if (a == null) throw
caster = a+0x40
dmg = f64[a+0x60]                                        // 每跳基数（4.3 维护）
if (caster != null && byte[caster+0x10] != 0):
    dmg *= caster.bpv(target, null, this.DamageType)      // 虚槽 +0x228；ability 传 null
cnt = int[a+0x34]
if (cnt != 1): dmg *= f64(cnt)                            // 只有 !=1 才乘；cnt=1 不乘
dmg *= f64(f32[a+0x3C])                                   // nhy
critOut = false
critFactor = bcj(this, a, target, &critOut, false)        // 见 4.5；含 1.0
dmg *= critFactor
rounded = Math.Round(dmg)                                 // 0xecb0，银行家舍入 double
dmgInt = cvttsd2si(rounded)                               // int64
level = caster有效 ? int(caster+0x20 ObscuredInt.lqj()) : 1
target.bqa(dmgInt, critOut, this.DamageType, level, isDirect=false,
           caster=caster, source=a+0x10(StatusEffectData), suppress=false)   // 0xeb50 forwarder
// 之后：从全局 [global+0xb8]+0x20 取对象，若存在则通知观察者（传 target、StatusEffectData、caster、dmgInt、level、type）
```

- `bqa` 中 `source` 槽传的是 `a+0x10`（`StatusEffectData`，不是 `AbilityData`）；trace/归档中需按来源类型区分（见 §7 `[F]`）。**是否在 bqa 中因 `source` 类型不同而触发不同的 proc/回调，需由 bqa 侧确认**。
- 目标门控与旧 `wl` 一致：无效目标、`byte[target+0x128]!=0`（无敌/不可选中?）跳过。`caster` 门控只要求有效；`caster == null` 时跳过 `bpv`，但仍会 `bcj`（其内部也会检查 caster 有效）。
- `cnt != 1` 才乘层数：对 `cnt==1` 等价于乘 1；`cnt==0` 时乘 0（虽然正常不会 0）。

### 4.5 `bck@0x4bd4d0(this, Character* caster, double msqBpy)`【实】

```text
if (caster == null || byte[caster+0x10] == 0) return 0.0
bovRaw = caster.vtable[+0x1f8](caster, 0, f32[this+0x10])   // caster.bov(BaseDamage=0, scaling=DamagePerTick)；返回 long
typeBonus = Character.bqj@0x6a1d20(caster, this.DamageType)  // double；【未】逐分支
s62 = bk.bau(62, caster.stat62)                              // double；Min(stat62, cap62)
return (typeBonus + s62) * (double(trunc_i64(bovRaw)) * msqBpy)
```

- 即 DOT 的"基础伤害"是 **`DamagePerTick` 经 `caster.bov(0, DamagePerTick)` 变成整型 `bovRaw`**，再乘 `(类型修正 + Min(stat62))` 与 `msq * bpy`；不是 `DamagePerTick` 直接乘攻击。
- `bov` 在 Player 是虚覆写（旧 `Player.bov`，新 `Player.bpl`？见 rebuild-wl；对 Enemy 走 `Character.bpl`），故 `bovRaw` 含 caster 的职业/属性缩放；`DamagePerTick=0.06` 是 `bov` 的 scaling 入参。
- `msqBpy` 由 `bcf` 传入：`double(ctx.msq) * double(f32(ctx.msg.bpy(ability)))`；`bpy` 的 `f32` 已先取整为 f32 再转 double（两次 f32 化在 `bcf`：`bpy` 返回 f32 -> `cvtsd2ss`? 见 asm：`cvtss2sd`；本规格按 `double(f32)` 写）。

### 4.6 `bcj@0x4bd240`（DOT 暴击/增伤）【实/半】

```text
canCrit = byte[this+0x18](CanCrit) || d(第5参=false)
if (canCrit && a != null && caster=a+0x40 有效([caster+0x10]!=0)):
    r = Random.value (0x3d0f890 委托调用)
    p = Character.bqg@0x6a1b40(caster, target, null)     // 旧 bpr；ability=null
    crit = p > r
else: crit = false
*c = crit
if (!crit) return 1.0
critMult = f32(bk.bau(5, caster.stat5))                 // CritDamage 上限化
if (caster 是 Player): critMult += Player.ggg@0x5705b0(caster, target)   // 【未】读；非旧 gdq
dr = f32(bk.bau(60, target.stat60))                     // CritDamageReduction
mult = (1.0f - max(0.0f, dr)) * critMult                // 全 f32
return 1.0 + double(mult)
```

- Hydra 的 `CanCrit=false` 且调用方 `d=false` ⇒ 恒不暴击，`bcj` 返回 1.0（仅 `critOut=false`）。但 Miasma `StatModifier` 是否让毒可暴击取决于状态施加/属性层（不属于本函数）。
- `Player.ggg` 是**新函数**（旧 `Player.gdq` 现在是 `ghu`）；`bcj` 用的是 `ggg(caster,target)`（目标相关），不是 `ghu`。本轮未展开 `ggg` 公式 → 在 DOT 可暴击或 `CanCrit` 后续被开启时阻塞。
- `bcj` 调用 `bqg(caster,target,null)`：按 `bpr` 语义应返回暴击概率；`ability=null` 时 `Player/Character.bpr` 内部对 ability 的空处理可能依赖旧实现（其新名字是 `Character.bqg`），**未复核 `bqg` 对 null 的分支** → 若 Hydra 后续开启暴击需补。

### 4.7 其它 DOT/状态 helper（签名与已确认行为）

| 函数 | RVA | 结论 |
|---|---|---|
| `bld(StatusEffectData*, int level, Character* caster, bool)` | `0x4e7700` | 返回 f32 持续时间；内部用 `LeveledFloat.baw`（Duration Base/PerLevel）+ 两个字典 `GetValueOrDefault<object,float>` 修正 + 常量 `1.0f(0x3763ae8)`；逐项未展开 → 【未】 |
| `ble(StatusEffectController*, Character* caster)` | `0x4e7850` | 返回 int32 max stacks；调用 `blf(ctrl,caster)`（剩余时间?）与 `GetValueOrDefault<StatusEffectData,int>`；逐项未展开 → 【未】 |
| `blf(StatusEffectController*, Character* caster)` | `0x4e7950` | 返回 f32，疑为剩余时间；调用 `GameConfig` 相关字典；【未】 |
| `bla()` | `0x4e5cc0` | 返回某时间（float），推断当前时间；确认无参、float→double；【半】 |
| `bkm(c)` / `bkn(float)` | `0x4e5ab0` / `0x4e5ba0` | `bo` 方法与 ctx/时长绑定；语义未读 → 【未】 |
| `bci(bo*)` | `0x4bd120` | `rem=blf(bo+0x10,bo+0x40)`；`ratio = rem>0 ? bo+0x18 / f64(rem) : 1.0`；`val=bo+0x60*ratio`；`return f64(int[bo+0x34]) * val * f64(f32[bo+0x3C])`；用途（剩余总伤预估）未接线 |
| `DamageOverTimeBehavior.bch` | `0x4bccd0` | `int64(bo*, Character*, bool)`；本轮未读；可能是预览/批量跳伤 → 不纳入公式 |
| `DamageOverTimeBehavior.bcd` | `0x4bc4d0` | 工具提示用 `bck(bo, bo+0x40, bo+0x68)` 写 `bo+0x60`，无伤害副作用 |
| `DamageOverTimeBehavior.bbu` | `0x4bc400` | 空 |

### 4.8 Hydra 附带状态

- `ImmuneBehavior` 只有 `.ctor`（空标记）；`StatusEffectController.bpm@0x4e81f0` 读 `byte[ctrl+0x6B]`。写该字节的状态施加路径（U-021）本轮未闭合 → "Hydra 对毒以外的免疫如何被设置"是【未】的；不在 DOT 数值内。
- `DialogueBehavior.bcd@0x4bdb30` / `bcl@0x4bdcf0` 仅弹对话，无数值。

### 4.9 闭合状态与缺口

- 【半】：`bcf`/`bcg`/`bck`/`bcj` 主干与 `bck` 大部分公式已闭合；缺口：
  1. `bo` 创建与初值（`Counts`、`Duration/Remaining`、`TickTimer`、`nhy`、`+0x54`）由状态施加/贴加路径维护，未抓；
  2. `bld/ble/blf/bla/bkm/bkn` 内部；`Character.bqj` 类型修正；`Player.ggg` 暴击加值；
  3. `bcj` 对 `bpr(ability=null)` 的可靠性；`bqa` 的 `source=StatusEffectData` 语义与后续观察者回调；
  4. Miasma `StatModifier` 列表应用端与结算时机；
  5. 毒 DOT 是否有目标最大生命/层数之外的难度缩放（`RunState`）未查。

---

## 5. U-040：`ConditionalDamage.Multiplicative`

### 5.1 `EquipmentEffect_ConditionalDamage.cer@0x79c1d0(this, Player* a)`【实】

```text
if (a == null) throw
// 字段（dump.cs 382..，类 5806）：
// Condition +0x18, Status +0x20, DamageType +0x28, BonusDamage +0x2C,
// Ability +0x30, BaseBonusDamage +0x38, Multiplicative +0x3C,
// DamagePerNegativeStatus +0x40
a.pxl(+0x3A0).Add( (Condition, Status, DamageType, BonusDamage, Ability, BaseBonusDamage, Multiplicative) )
if (DamagePerNegativeStatus +0x40 > 0):
    a.pxg(+0x378).Add( (Ability, DamageType, DamagePerNegativeStatus) )
```

- `Player.pxl +0x3A0`：`List<(TargetStateCondition Condition, StatusEffectData Status, DamageType DamageType, float Bonus, AbilityData Ability, float BaseBonus, bool Multiplicative)>`（`dump.cs` `[TupleElementNames]`）。
- `Player.pxg +0x378`：`List<(AbilityData Ability, DamageType Type, float DamagePerNegativeStatus)>`（`[TupleElementNames]`）。
- 本条机制只看 pxl；`pxg` 的消费循环在 `0x5736??` 附近（`Player.bqk` 中段），本轮未细读 → `DamagePerNegativeStatus>0` 的实例 `[F]`。

### 5.2 `ConditionalDamage.Multiplicative` 的消费（`Player.bqk` 的 pxl 循环）【实】

位置：`Player.bqk@0x572840`，pxl 循环 `0x572cf8`–`0x572ea7`，乘算并入点 `0x57310f`。`xmm7` 不是独立的"条件段初值 0"：它在进入 pxl 之前已经是基数累加器。

```text
// 0x572b2b–0x572c0f：进入 pxl 前的基数
S0 = Character.bqk(player, target, ability, damageType)         // 旧 Character.bpv（attacker=this）；double
if (target.bpu() && ability 有效): S0 += double(Player.gha(player, ability))   // 仅目标为 Elite
// xmm7 = S0（存 [rsp+0x30]）；xmm9 = 1.0（存 [rsp+0x70]）；xmm10 = 1.0 (double)
curAbility = [rsp+0x270]      // 当前上下文 ability
curType    = [rsp+0x278]      // 本次伤害 DamageType（参数）

foreach e in pxl:
    if (e.DamageType != curType) continue
    if (!Player.ggz(curAbility, e.Ability, 9999)) continue     // e.Ability 空/无效=匹配；否则 cur==e 或 cur.Inherits==e
    hit = condPredicate(e.Condition, target, e.Status)         // 见 §1.3；SpecificStatus 走 ggj(e.Status,target)
    value = hit ? e.Bonus : e.BaseBonus
    if (e.Multiplicative):
        xmm9 *= (1.0 + double(value))                          // 0x572e96–0x572ea0
    else:
        xmm7 += double(value)                                  // 0x572e87–0x572e8b
// pxl 结束；随后 Player+0x588 的列表循环（0x572ee4–0x5730df，本轮未逐项展开）
// 该循环至少含把值加到 xmm7 的加算分支（0x5730b8、0x5730d0），同样发生在 ×xmm9 之前
S = xmm7 * xmm9                                               // 0x57310f: mulsd xmm7,xmm9（只乘一次）

foreach e in pxd:            // Player+0x360 (Ability, PerSummon)
    if pxc[+0x358].FindEntry(e.Ability) 命中:
        S *= 1.0 + double(f32( f32(count) * f32(e.PerSummon) ))   // count 为 int→f32；f32 乘积再 f32→f64
foreach e in pxe:            // Player+0x368 (Status, PerStack, Tag)
    if (bam(curAbility, null, e.Tag) && (n = ctrl.bmz(e.Status, false)) != 0):
        S *= 1.0 + double(f32( f32(n) * f32(e.PerStack) ))
// 之后 Player.bqk 的其余循环/乘区后，最终 result = factor_pw * (S * (1+pxa_if+pxb_if))（§3.2）
```

- 正确的合成式：`S = (S0 + Σ pxl 加算项 + Σ(+0x588 列表的加算项)) × Π_pxl(1 + 乘算值)`，之后依次乘 pxd/pxe/其余因子。`S0` 已含 `Character.bqk` 与 Elite 的 `gha`，**不是 0**；因此 `HunterSetRune3` 未命中时只是 `×1.0`（`xmm9` 保持 1），不会把伤害清零。
- 加算项与乘算项的处理次序：**所有 pxl 加算先加到 `S0` 上**，所有 pxl 乘算先收在 `xmm9` 里，最后 `(S0+Σadd) × Π(1+mul)` 一次完成；不是 `S0×Π + Σadd`。
- `Player.ggz` 使 `e.Ability=null`（或无效）的条目**对任意伤害类型为 Poison 的技能都匹配**；有 `e.Ability` 时只在当前 ability 等于它或其继承来源时匹配（`InheritsBuffsFrom`）。
- `e.DamageType` 过滤先于谓词判定；非目标类型直接跳过（不取 `BaseBonus`）。
- `ggz` 的 `a` 是当前 ability（`[rsp+0x270]`），不是 caster；若当前 ability 为空则无 e.Ability 的条目仍可命中（`bam(null,null,9999)=true`），有 e.Ability 的条目不命中（`b` 有效时要求 `a==b`，a 空不成立）。
- `Player.gha` 仅在 `target.bpu()`（Elite）为真且 `ability` 有效（`[+0x10]!=0`）时调用；`gha` 公式本轮未读（`[F]` 见 §7）。

### 5.3 `HunterSetRune3_Effect4_Damage` 实例

SO（`impact` §3.2）：
```text
Condition = 5 (SpecificStatus), Status = 68178 (HunterPoison),
DamageType = 4 (Poison), BonusDamage = 2.4, BaseBonusDamage = 0,
Ability = null, Multiplicative = true, DamagePerNegativeStatus = 0
```
- 当前伤害 `curType == Poison(4)`；`e.Ability == null` → `ggz` 恒匹配；`hit = ggj(HunterPoison, target)`；`hit` → `value = 2.4`，否则 `value = 0`；`Multiplicative=true` → `xmm9 *= (1 + 2.4) = 3.4`（hit）或 `*= 1.0`（miss）；pxl 没有加算项（`xmm7` 保持 `S0`）。
- 即命中时对 `S0`（或加了其它加算项后的基数）乘 `×3.4`；未命中时 `×1.0` 不改变伤害。再与同一 `xmm9` 中其它乘算项相乘。
- 仅对 `DamageType==Poison` 的伤害生效；Xtreme 等毒伤来源都经过 `Player.bqk`（只要 caster 是 Player）。

### 5.4 闭合状态与缺口

- 【实】公式：类型/ability 过滤、状态谓词、`Bonus/BaseBonus` 选择、`Multiplicative` 的 `(1+v)` 乘积、加算先入 `S0` 再统一乘乘积、只在 `e.DamageType==curType` 时参与。
- 缺口：① `Player+0x588` 的列表循环（旧 `prf` 对应，0x572ee4–0x5730df）未逐项展开；② `ggj/bmw` 对 HunterPoison 的读取依赖控制器状态集合时点；③ `pxf(+0x370)`/`pxg(+0x378)` 等其它条件段未展开；④ `DamagePerNegativeStatus` 的消费公式未读；⑤ `Player.gha` 公式（影响 `S0`，Elite 目标时）。`[F]`

---

## 6. U-041：新效果类

### 6.1 `EquipmentEffect_AbilityModifier`（HunterSetRune1_Effect6_CritDamage 等）

**`cer@0x792910(this, Player* a)`** 的分派（按 `TalentEffect_AbilityModifier.ModifiedStat`）：

| Stat | 去向 |
|---|---|
| `2 Damage`, `4`, `5 CritChance`, `18`–`23`（含 `23 CriticalHitMultiplier`） | `Player.gga@0x56f910(player, stat, this.Ability, this.Tag, this.Modifier, false)` |
| `6`（CritDamage） | `Player.ght/ghq`（旧 `ght` 子函数；【未】展开） |
| `8` | `Player.gek`（【未】展开） |
| `13` | `Player.gel`（【未】展开） |
| `1`（ManaCost） | 仅 `MultiplyManaCost` 分支（【未】展开） |
| 其它 | `Debug.LogError` |

字段：`Tag +0x18`、`Ability +0x20`、`Stat +0x28`、`Modifier +0x2C (f32)`、`MultiplyManaCost +0x30`。

**`Player.gga`【实】**：
```text
if (ability != null && [ability+0x10] != 0):                 // 按技能
    pql[(stat, ability)] = pql.GetValueOrDefault((stat,ability),0) + modifier   // pql = Player+0x4E8
else:                                                        // 按 tag
    pqm[(stat, tag)]    = pqm.GetValueOrDefault((stat,tag),0) + modifier        // pqm = Player+0x4F0
```
（`pql`: `Dictionary<(ModifiedStat, AbilityData), float>`；`pqm`: `Dictionary<(ModifiedStat, AbilityTag), float>`；全 f32 累加。）

**`Player.ggb@0x56fdd0(Player* this, int stat, AbilityData* ability)`【实】**：
```text
if (ability == null || [ability+0x10] == 0) return 0.0f
sum = pql.GetValueOrDefault((stat, ability))                 // 缺键 0
foreach ((st, tag), v) in pqm:
    if (st == stat && AbilityData.ws(ability, tag)) sum += v // Tags 含 tag 才加
return sum
```

**消费 `vn`（新 `c.wc@0x4a1600`）**【实】：
- 暴击判定/加成的其余部分同旧 `c.vn`；在暴击乘区之后、回到公共尾段之前（`0x4a18c0` 附近），若 `c.vi()` 为有效 Player（`[+0x10]!=0`）：
  ```text
  base *= 1.0 + double( Player.ggb(vi, 0x17 = 23, c.msa) )   // 全 f64
  ```
- 即 **`CriticalHitMultiplier` 修正只乘暴击路径**，且只加在 `1 + bonus` 的形式；`AbilityModifier{Tag:14, Ability:null, Stat:23, Modifier:2.8}` 会写入 `pqm[(23,14)]`，于是任意 `Tags` 含 14 (`Trap`) 的技能暴击时 `×3.8`。
- 非暴击不读 `ggb`；若 `vi` 为空/无效不乘。
- `HunterSetRune1_Effect6_CritDamage` SO：`{AbilityModifier, Tag:14 (Trap), Ability:null, Stat:23, Modifier:2.8}`。
- 缺口：`ggb` 在 `c.vn` 的精确位置（在 `c.vq`/`gcd` 之后还是在 `1+red` 之前）需要新 asm 的完整行号；本文件按 `0x4a18c0` 附近。`AbilityModifier` 的其它 stat（6/8/13/1）公式未展开。`Player.ggb` 对 `ability` 无效的返回 0 已确认。

### 6.2 `EquipmentEffect_DamagePerActiveSummon`（SorcererSetRune1_Effect2_Damage）

- `cer@0x79c930`：`Player.pxd(+0x360).Add((SummoningAbility, DamagePerSummon))`（`pxd`: `List<(AbilityData, float)>`，TupleElementNames 见 `dump.cs`）。
- 消费（`Player.bqk` 的 pxd 循环，`0x573122`–`0x57329d`）：
  ```text
  foreach (summon, per) in pxd:
      if pxc(+0x358 Dictionary<AbilityData,int>).FindEntry(summon) 成功:
          xmm7 *= 1.0 + f64(f32(f32(count) * per))    // count 来自字典值(?)；f32*f32→f32→f64
  ```
  即"每个激活中的该召唤物 +100%×per"；`count` 为 0 时 FindEntry 失败不乘；per=1 时 N 个激活 → `×(1+N)`。
- SO：`SorcererSetRune1_Effect2_Damage = {SummoningAbility: 67489 (SorcererSpecial2), DamagePerSummon: 1}`。
- 缺口：`pxc` 字典由召唤系统维护（`Player+0x358`），其写入/清理与 `count` 的"激活"定义（在场/存活/施放过）未闭合；`FindEntry` 的 key/值提取（asm 中 `movd xmm0,[rcx+rax*8]`）需再核。`[F]`

### 6.3 `EquipmentEffect_AbilityCenterDamage`（LegendaryShoulder8_CenterDamage）

- `cer@0x791af0`：`Player.pxh(+0x380).Add((Ability, HalfAngle, DamageBonus))`（`pxh`: `List<(AbilityData Ability, float HalfAngle, float Bonus)>`）；字段 `Ability+0x18, HalfAngle+0x20, DamageBonus+0x24`。
- 消费 `Player.ggv@0x5722a0(Player* this, c* ctx, Character* target)`【半】：
  ```text
  res = 1.0 (double)
  if ctx.msa 有效 ([+0x10]!=0):
      foreach (ab, halfAngle, bonus) in pxh:
          if ab == ctx.msa && ab 有效:
              angle = helper 0x4ecfe0( ctx+0x40, ctx+0x48, target+0x110? )   // 签名/单位未读
              if (halfAngle >= angle): res *= 1.0 + double(bonus)
  return res
  ```
  调用点：`DamageEffect.xa@0x4a6c90` 内 `0x4a72e2`（位于 `gcr` 之后、`msq` 之前；仅 caster 是 Player 时）与 `StatScaledDamageEffect.xa@0x4b8420` 内 `0x4b8972`；`dmg *= double(ggv(player, ctx, target))`。两处均为乘入（f32→f64 转换按 asm：`ggv` 返回 f64 直接 `mulsd`）。
- SO：`LegendaryShoulder8_CenterDamage = {Ability: 67461 (HunterHeavyAttack2), HalfAngle: 5, DamageBonus: 0.6→1.7(改版 diff 1.7)}`。**HalfAngle=5 的单位（度/弧度/半角）与 helper 输出单位未定**，需样本（近身命中 vs 侧后命中）。
- 缺口：helper `0x4ecfe0` 的输入字段（`c+0x40/+0x48` 名；`target+0x110` 位置）、角度计算（点积/atan2）、HalfAngle 单位；`ctx.msa` 匹配用指针相等。`[F]`

### 6.4 `EquipmentEffect_AbilityEffectOverride`（SorcererSetRune2_Pierce 等）

- 字段：`Ability +0x18`、`CastsRequired +0x20`、`OverrideEffects +0x28 (List<AbilityEffect>)`、`_player +0x30`、`_count +0x38`。
- `cer@0x791f10`：`_player = a; _count = 0`，并向 `[global+0xB8]+0x80` 的委托注册回调（推断为施放/效果广播事件；订阅函数/事件类型未在 asm 中直接给出，见 `cew` 调用约定）。
- `cew@0x7924c0(int a, c* b)`【实】：仅当 `b.caster([+0x58]) == _player && b.msa([+0x10]) == this.Ability && OverrideEffects != null && OverrideEffects.Count > 0` 时：
  ```text
  _count++
  if (_count >= max(1, CastsRequired)):
      _count = 0
      Player(+0x310).  [Ability] = OverrideEffects        // pwp: Dictionary<AbilityData, List<AbilityEffect>>
  ```
  即每 `CastsRequired` 次该技能的施放后，下一次/本次把覆盖列表写入 `Player+0x310[Ability]`。
- **缺口【未】**：读取 `Player+0x310` 的施放/效果执行管线（谁把 `List<AbilityEffect>` 替换/追加到实际 `AbilityData.Effects` 或施放列表）未找到；回调 `cew` 的注册事件、`a` 参数含义未定；覆盖列表何时清除未查。需要运行时 OCR 样本验证"Pierce 第 N 次施放改变弹道"的生效时序。`SorcererSetRune2_Pierce` SO：`OverrideEffects = [SpawnProjectile]`，`HitAllInRadius false→true`，`AttackScaling 1.15+0.035/lvl → 8+0.25/lvl`。
- 这条对 U-042 重要（新技能/新弹道 `SpawnProjectile.HitAllInRadius` 是固定伤害字段之一），但覆盖生效链是本机制唯一缺口。

### 6.5 `EquipmentEffect_AlwaysHealthConditionalDamage`

- `cer@0x798fe0(this, Player* a)`【实】：`if (a != null) byte[a + 0x15C] = 1`。
- 字段 `+0x15C` 的读取：
  - `Character.bqk@0x6a1e00`（旧 Character.bpv）中 0x6a1e75 与 0x6a1ebf 两处：`if (byte[attacker + 0x15C] != 0)` 使该次 `baf(29 DamageVsHealthy)` 与 `baf(30 DamageVsInjured)` 的判定都被激活（具体条件分支：0x6a1e75 附近为满血分支，0x6a1ebf 为受伤分支）。
  - 净效果：装配后对"满血"与"受伤"两类增伤属性**同时**取用（等价于永远同时把 `DamageVsHealthy` 与 `DamageVsInjured` 的加成计入，而无需目标在对应血线）。
- 注意：`Player.gbh@0x562ad0`（`Player.Start` 调）在 `0x563130` 执行 `mov byte [rdi+0x15C], r14b`（`r14=0`），会把 `+0x15C` 清零；`gbh` 同时重置 `pwy/pwz/pxa/pxb`（§3.2）。因此该效果的 `cer` 必须在 `gbh` 之后执行，或由装备重建流程在 Start 后再次调用 `cer`；运行时先后顺序需样本确认（`[F]`）。
- 缺口：`cer` 的调用链（装备系统何时调用）未查；`Character.bqk` 两个条件需在样本中确认"满血/受伤"两分支的准确布尔组合。`[F]`（只差样本对齐）

### 6.6 其它 U-041/相邻项

- `SorcererSetRune2_Pierce`：`SpawnProjectile` 覆盖，见 §6.4 与 `impact` §3.2；`HitAllInRadius` 是目标选择布尔，进入 `SpawnProjectile` 的弹道伤害结算，不在本次纯数值公式内。
- `LegendaryShoulder8_CenterDamage` 见 §6.3。
- `AncientDivineRing4_ControlDamage` 与 `DivineRing4_ControlDamage` 同属 §3；`HunterSetRune1_Effect6_CritDamage` 见 §6.1；`HunterSetRune3_Effect4_Damage` 见 §5；`SorcererSetRune1_Effect2_Damage` 见 §6.2。
- 新 `Character.bqp/Enemy.bqp`（旧 `bqa`）与 `Player.bqk` 的其它新增循环（`pxf` 半径/每敌、`pxg` 每负面状态、`gha`）不在 U-035…U-041 明列机制内；已记入 U-043 与后续任务，避免与本次闭式混淆。

---

## 7. 可直接消费的输入 vs 未决缺口

标记：`[S]` = 只凭 SO + 现有 wl_enter/子函数 trace 即可复算；`[F]` = 需要新增运行时字段/新样本（见 `docs/requests/new-mechanics-samples.md`）；`[U]` = 反汇编未闭合（需继续逆向）。

### 7.1 按机制

| 机制 | 可仅凭现有归档/SO 的步骤 | 必须的新输入/闭式 |
|---|---|---|
| U-035 | SO 的 `Bonuses/BonusesPerMajor/MajorBonuses/PointsPerBonus` → 若已知 `elz` 与 `Counts`，可算 `eme` 的 key 值（`emb/emd` 公式已闭合） | `[F][U]` `MasteryState.Counts`（id,n）与 `elk` 表；`elz`；`pvy` 字典实际条目；`fzq` 后各 Stat 的最终值；装备/等级变化时点；样本需带 Mastery 面板值 |
| U-036 | `er(cer)` 两值 → `pxa/pxb`；已知 `pxa/pxb` 与目标谓词/精英位即可算 `B=(1+pxa+pxb)` 与 `pwy/pwz` 因子；公式闭合 | `[F]` `pxa/pxb/pwy/pwz` 运行时值；`bpx/bpz/bpv` 与 `ctrl` 字节/字典；`Enemy.bpu` 的 `EncounterType`；`cer`/`gbh` 的先后；样本需控制/减速/普通/精英排列 |
| U-037 | 若已知 `bo+0x60/0x34/0x38/0x3C/0x18/0x28` 与 `ctx`：`bcf` 的模式公式；`bcg` 的乘链（`bpv` 返回、cnt、nhy、critFactor、Math.Round）闭合 | `[F]` 状态实例字段（`bo`）快照与新层数/时间；`ctx` 的 `msq/msa/msg`、`bpy`；`bck` 的 `bovRaw/typeBonus/s62`；`bcj` 输入输出；bqa 传参（source=StatusEffectData）；`bld/ble/blf`；`Character.bqj`；`Player.ggg`；Miasma 的 StatModifier 列表应用；Hydra 样本需 0→1→…→9 层及刷新/超时 |
| U-040 | 若已知 `pxl` 条目、`curAbility/curType`、目标状态与控制器的 `ggj`、`S0`（`Character.bqk` + 可能的 `gha`）：过滤/取值/`(S0+Σadd)×Π(1+mul)` 公式闭合；`bam/ggz/ggj` 闭合；SO 的 HunterSetRune3 值闭合 | `[F]` `pxl/+0x588/pxg` 实际条目；目标 `ctrl` 的 HunterPoison 存在；`curAbility` 身份；样本需 Poison 与 Physical 对照、HunterPoison 有无、其它负面状态 |
| U-041 AbilityModifier | `cer` 字段/`gga` 累加/`ggb` 求和/`vn` 的 `× (1+ggb(23))` 闭合；SO `{Tag:14,Stat:23,Modifier:2.8}` 可纯算 | `[F]` 运行时 `pql/pqm` 条目与 `vi` 的 `AbilityData` 身份（是否同一技能）；暴击/非暴击分组；样本需 Trap 与非 Trap 技能各一组；`ggb` 被调用时点 |
| U-041 DamagePerActiveSummon | `cer` 的 pxd 条目；公式 `×(1+count*per)` 闭合 | `[F]` `pxc` 中 `count` 的取值（0/1/2/3 召唤）；激活定义；pxd 循环的实际 count 来源；样本需召唤数量梯度 |
| U-041 AbilityCenterDamage | `cer` 的 pxh 条目；`ggv` 遍历/相乘闭合 | `[F]` 角度 helper 的输出（含单位）与 `HalfAngle` 单位；`ctx+0x40/+0x48` 字段名；`target+0x110` 位置；样本需正前/正侧/背后命中 |
| U-041 AbilityEffectOverride | `cer/cew` 的计数和写入 `Player+0x310` 闭合 | `[F][U]` `+0x310` 的消费端与生效时点；`cew` 事件源参数 `a`；样本需第 1/2/3 次施放对比 |
| U-041 AlwaysHealthConditionalDamage | `cer` 置位与 `Character.bqk` 的两处条件读取闭合 | `[F]` 样本：带/不带该效果、目标满血/受伤/中间血线；目标 HP 与 `DamageVsHealthy/DamageVsInjured` 实际属性值 |

### 7.2 当前归档覆盖

- 基线 `20261231T032021032Z_Sorcerer-70` 与现有 readout：**不含**带 Mastery 的升级角色、DivineRing4 控制/减速、Hydra 毒状态、HunterSetRune3 带 HunterPoison 的对照、HunterSetRune1 带 Trap 技能的暴击、Sorcerer 召唤梯度与 CenterDamage 命中角度；所有 `[F]` 项需新采集。
- 现有 `wl_enter` 缺失的新字段/事件：`pxa/pxb/pwy/pwz`、`pxl/pxd/pxe/pxg/pxh/pxc` 条目、`pql/pqm/pvy`、`bo` 字段、`bqa` 入口参数（尤其 `source` 类型与 `caster`）、`ggb/ggg/ggv` 返回；`Player.bqk` 尾部因子分解；DOT `bcf/bcg/bcj/bck` 入口/返回。
- 归档/实现侧的其他缺口（不属本任务，见 `docs/requests/new-mechanics-samples.md` 的"跨机制"节）：`c.wc` 的暴击 `ggb` 因子尚未在旧 wl 规格/kernel 中实现；`Player.ghg`（旧 `ghg`?）等新 `bps` 逻辑。

---

## 8. 验收检查点（建议）

以下按"每机制一组最小样本 + 一个断言"列；trace 字段命名以 `docs/requests/new-mechanics-samples.md` 为准。

### 8.1 U-035 Mastery
- 断言 A：同一角色、同一装备，Mastery 点数从 `k` 变 `k+1`（跨一个 `BonusesPerMajor` 边界）时，`Player.gbp` 写入 `pvy` 的条目与 `eme()` 返回值逐 key 相等（double 容差 0）；`fzq` 后该 Stat 的读数 = 原值 + `pvy[stat]`（若 fzq 为纯加法；否则按 fzq 实际语义）。
- 断言 B：`hpCap/manaCap` 夹持：构造 `baf(7)` 或 `baf(14)` 低于当前 HP/蓝的装备组合，检查 `gbp` 后 `HP/Mana` 被钳到 `trunc_i64(cap)`；否则不变。
- 关键 trace：`eme_return`（dict 键值）、`gbp_enter`（pvy、stat7/stat14、HP/Mana 前后）、`fzq_return`。

### 8.2 U-036 DivineRing4
- 断言 A：无其它增伤来源时，`Player.bqk` 返回 = 基准 × `(1 + pxa_if_controlled + pxb_if_slowed)` × `factor_pw`；`isElite` 时用 `pwz`，否则 `pwy`。
- 断言 B：`bpx||bpz` 与 `bpv` 同时为真时两个都加（`1+pxa+pxb`）；只有其一为真时只加对应项。
- 断言 C：目标既不受控也不减速时因子为 1.0（`pxa/pxb` 不参与）。
- 关键 trace：`divine_ring4_cer`（两字段值）、`player_bqk_tail`（isControlled/isSlowed/isElite/pxa/pxb/pwy/pwz/xmm7），对照 `gcr_return` 后的 `bqa` 伤害。

### 8.3 U-037 Hydra DOT
- 断言 A（bcf 层数）：第 1 次施加后 `bo+0x34=1`、`bo+0x60=bck(...)`、`bo+0x38=level`、`bo+0x18=dur`；第 n 次（n≤9）后 `bo+0x34=n`；第 10 次仍为 9；`bo+0x60` 按 mode2 的 max 规则（新伤害更大则更新）。
- 断言 B（bcg 每跳）：`dmg_pre = bo+0x60 × bpv(target,null,Poison) × (cnt!=1?cnt:1) × nhy`；`dmg_post = Math.Round(dmg_pre × bcj(...))`；`bqa` 收到的 int64 = `cvttsd2si(dmg_post)`，`crit` 为 bcj 输出，`isDirect=false`，`damageType=4`，`source=StatusEffectData`。
- 断言 C（bck）：`bck = (bqj(caster,Poison) + min(stat62,cap62)) × (trunc(bov(0, 0.06)) × (msq×bpy))`；用两套不同 `DamagePerTick`（SO 改 0.06→0.08 的存档）验证仅 `bov` 的 scaling 变化而 `typeBonus/s62` 不变。
- 断言 D（Miasma）：`bcw` 对 level L 产出 `StatModifier{Stat=27, Type=Flat(0), Value=baseT + (L-1)*perT}`；如果可叠层（>1）再乘层数；`nhy` 再乘；列表长度 = `Modifiers.Length`。仅有 SO 表（Base 0.96/每级 0.096）时可用 L=1,2,6 验证数值。
- 关键 trace：`dot_apply_enter/return`（bcf 的 `msq/ability/bpy/newDmg/dur/mode`）、`dot_tick_enter`（bo 字段）、`dot_bck_return`（bovRaw/typeBonus/s62/msqBpy）、`dot_crit_return`、`bqa_enter`（完整参数与 target HP 前后）、`statmod_bcw`（level/stacks/nhy/output list）。

### 8.4 U-040 ConditionalDamage
- 断言 A：HunterSetRune3 + HunterPoison 存在 + Poison 伤害：`Player.bqk` 的结果（相对无该效果/无 HunterPoison）为 `×3.4`；无 HunterPoison 时 `×1.0`；Physical 伤害时无论有无 HunterPoison 均 `×1.0`。
- 断言 B：`Multiplicative=true` 与 `false` 同 `Bonus` 的差异：`true` 乘 `(1+value)`（`xmm9`），`false` 先加到基数（`xmm7`），最后 `(S0+Σadd)×Π(1+mul)`；两条同类型不同 `DamageType` 的条目只匹配各自类型。
- 断言 C：`e.Ability` 非空时，只有当 `curAbility == e.Ability` 或 `curAbility.InheritsBuffsFrom == e.Ability` 才命中；`curAbility=null` 时 `e.Ability` 空的条目命中、非空不命中。
- 关键 trace：`player_bqk_cond_entry`（e 的字段、curType/curAbility、typeMatch/abilityMatch/predicateHit/value/mult）、`pxl` 循环前后 `xmm7/xmm9`、最终 `player_bqk_return`；以及同技能的 `ggj` 输出。

### 8.5 U-041
- AbilityModifier：断言 `gga` 后 `pql/pqm` 条目累加；`ggb(player,23,ability)` = `pql[(23,ability)] + Σ pqm[(23,tag)] (tag∈allowTags)`；`vn_return` 暴击结果与不含该效果的基准之比 = `(1 + ggb)`（其余因子相同）。样本对比 Trap 技能的暴击伤害。
- DamagePerActiveSummon：断言 0/1/2/3 个 SorcererSpecial2 激活时 `Player.bqk` 召唤段因子分别为 `1, 2, 3, 4`（per=1）；SO per 改 0.5 时为 `1,1.5,2,2.5`。
- AbilityCenterDamage：断言 `HalfAngle` 边界内 `× (1+DamageBonus)`、边界外 `×1.0`；用日志里的 `ggv_return` 角度与单位反推 helper 0x4ecfe0 的输出（需先由样本定标）。
- AbilityEffectOverride：断言第 1 次 cast 后 `+0x310[Ability]` 等于 `OverrideEffects`；第 2 次（CastsRequired=2）前为空/旧值；覆盖生效后下一次技能的 `SpawnProjectile.HitAllInRadius` 为 true（由运行时对象字段观察）。若无法观察 `+0x310`，至少断言 `cew` 调用次数与 `_count` 序列。
- AlwaysHealthConditionalDamage：断言带该效果时同一目标在满血（HP=Max）与受伤（HP<30% Max）下，伤害均同时含 `DamageVsHealthy` 与 `DamageVsInjured` 属性项；不带时只含对应血线项；追踪 `Character.bqk` 两个分支的 `baf(29)`/`baf(30)` 取值。

### 8.6 对 wl 级 trace 的通用断言
- 任何新机制样本中，`wl_enter` 的 `base_damage` 仍是 `Eff.BaseDamage` 原始 long（`[self+0x30]`），**不含**这些机制；机制因子出现在 `Player.bqk`/`vn`/`ggv` 返回之后的伤害输出中。不要用 `wl_enter.base_damage` 去对齐最终伤害。
- `Math.Round` 在所有新路径仍为银行家舍入（`0xecb0` 的 `roundsd` 默认模式）；DOT 的 `bcg` 和 `bcf` 里 `cvttsd2si` 仍是向零截断（用于 `bck` 的 `bovRaw`、`bcg` 的 `dmgInt`）。断言样例应包含 `.5` 边界（2.5→2、3.5→4）与负值（仅 `cvttsd2si` 可能出现）。
- `Player.bqk` 通过 `Character.bqk` 基类后新增的因子顺序：先 `gha`（未解），再 pxl/pxd/pxe 条件段，再 pxf/pxg（未解），最后 pxa/pxb 与 pwy/pwz；任何新机制的"乘区"断言最好以 `Player.bqk` 返回值为准，再除以 `Character.bqk` 返回值分解。

---

## 9. 与既有文档/impact 的差异与存疑（需 lead 确认）

1. **U-036 落点**：impact 文档把 DivineRing4 描述为 `ControlledBonus/SlowedBonus` 两个值；本规格确认它们经 `cer` 加到 `Player.pxa/pxb`，在 `Player.bqk` 末尾合成**一个 `(1+pxa_if+pxb_if)` 因子**（不是两个独立乘区、不是 `bpv` 的加和项）。实现者勿按 impact 概述直接写 `Player.bpv`。
2. **U-041 的 `AbilityModifier` Stat23**：impact 只说 "AbilityModifier: `Stat=23 (CritDamage)`"；实际消费在 `c.vn`（新 `c.wc`）的 `× (1+ggb(vi,23,ability))`，不是 `Player.bqk`；且仅暴击路径。`ggb` 只查 `pql(按技能)` + `pqm(按 tag)`；`Ability` 非空的条目只在当前 ability 精确等于它时命中（没有继承匹配；继承只在 `AbilityCenterDamage` 的 `ggz`? 不，`ggz` 在 pxl 用来匹配条目 Ability；`ggb` 本身不查继承）。impact 若写成 `Player` 任意暴击都加会过宽。
3. **U-040 的 `xmm7` 合成（校正说明）**：只读 pxl 循环体（`0x572cf8` 起）容易误以为 `xmm7` 从 0 开始；补读 `Player.bqk` 入口至 `0x572c0f` 可见 `xmm7 = S0 = Character.bqk(...) + (Elite&&ability有效 ? Player.gha : 0)`，pxl 结束后 `0x57310f: xmm7 = xmm7 * xmm9`，之后才做 pxd/pxe。因此正确式为 `S = (S0 + Σadd_pxl + Σadd_+0x588) × Π(1+mul_pxl)`，无"无状态清零"问题；实现者请按 §5.2 写，不要把 pxl 当成独立初值 0 的乘区。`Player.bqk` 的前半 base 计算（`Character.bqk`、`gha`）仍有细节未在本文件展开（以 `wl-children`/后续 U-043 为准）。
4. **DivineRing4 的 `pwz/pwy`**：impact 未提；本规格发现 `Player.bqk` 最终乘 `target` 的 Elite 位选择 `pwy/pwz`，默认 1.0；`Player.ggn` 可改二者但无调用者。若再发现装备/技能改写二者，需补 `[F]`。当前实现可先按 1.0 + 配置钩子占位。
5. **U-037 `DamagePerActiveSummon` 的 `pxc`**：impact 未说明活动召唤数来源；`pxc: Player+0x358 Dictionary<AbilityData,int>` 的维护属运行时。若内核无召唤系统，需把 `pxc` 作为外部输入（每 ability 的 active count）挂到 `Player` 上下文，不应硬编码。
6. **`bqa` 的 `source` 槽**：DOT 的 `bcg` 在 `bqa` 第 7 参传 `StatusEffectData`（旧 `bqa` 的 `AbilityData* ability` 槽）。这会影响 `bqa` 里的 proc/callback 判定；本文件只记调用约定，是否需要在 `bqa` 区分 `sourceKind` 标为 [F]。
7. **新 naming 的 `bqk` 冲突**：新 `Player.bqk` 是旧 `Player.bpv`；新 `Character.bqk` 是旧 `Character.bpv`。实现者不要按旧名/旧偏移混用；`Player.bqk` 的 damageType 是第 4 个参数（`int`），不是从 `AbilityData` 取。
8. **`ggv` 调用点**：`LegendaryShoulder8` 的 `HalfAngle=5` 与 helper 0x4ecfe0 的单位未定，impact 未给；先以样本标定。
9. **无样本结论**：本规格所有闭式均未用 readout 验证；`impact` 提到的 U-035 "未接入 Player"在本反汇编中**已找到接入**（`OnEnable`/`gbo`→`gbp`→`pvy`→`fzq`），故将 U-035 状态从"未接入"上调为【半】。`U-036/037/040/041` 均找到 wl/bpv/vn 或 Player 容器的明确落点，但运行时生效序末项仍需样本。

---

## 10. 真源与产物索引（实现者用）

- 新二进制与符号：`C:\Code\Deskrawl-Reverse\data\schema\{dump.cs,script.json}`；新构建汇编产物 `.audit/rebuild-wl/new/`（不入库，生成脚本 `.audit/rebuild-wl/newasm.py`）。
- 重锚对照：`docs/recon/rebuild-wl.md`（旧→新映射、字段位移、语义变化）。
- SO 实测：`C:\Code\Deskrawl-Reverse\data\so_dump\StatusEffects.json`（68191/68222/68223 等）、`EquipmentEffects.json`（DivineRing4/ConditionalDamage/AbilityModifier/DamagePerActiveSummon/AbilityCenterDamage/AbilityEffectOverride/AlwaysHealthConditionalDamage）；`GameConfig.json`（Mastery）。
- 字段布局：`dump.cs` 行 402710 起 `Player`、`Player+0x2xx..0x5BC` 新字段；`402694` 附近 `Player` `pwy/pwz/pxa/pxb/pxc..pxl`；`383948` `EquipmentEffect_DivineRing4`、`382953/383008/383038/383526/383781/383828` 其它效果类；`377240` `DamageOverTimeBehavior`。
- 规格：旧 wl 主链 `docs/specs/damage-effect-wl.md`、子函数 `docs/specs/wl-children.md`；本文件只写增量，旧链公式以其为准。
- 新样本需求：`docs/requests/new-mechanics-samples.md`。

---

*版本：新构建 `ac597e35…` 静态分析规格；所有"未"项需由 Probe 新归档/新算子补齐后再关闭。*
