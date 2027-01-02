# 状态行为层规格（StatusEffectController / StatusEffectBehavior 子类）

> 状态：新建（2026-12-31）；对应新构建 `GameAssembly.dll`，SHA-256 `ac597e3569650fb4c7f5a00dcdd78c92feefe3c66bacec8981326fc60c24cd2b`（全值同 `docs/specs/character-bqa.md`）。
> 范围：受击链 `bqp` 之外的状态层——`StatusEffectController.blv`（易伤/承伤改写，旧 `blg`）、`blu`（减伤/增伤，旧 `blf`）、`bma`（护盾吸收，旧 `bll`）、`blp`（标志字节与属性重算）、`blm/blo/blb/blc`（移除/施加）、`blw/blx`（技能标签乘子/暴击率加成），以及 `StatusEffectData.json` 实际用到的 `StatusEffectBehavior` 子类覆写。
> 与 `docs/specs/character-bqa.md` 的分工：bqa 规格只写 `bqp` 内对 `blv/blu/bma` 与 `Ctrl[+0x68]/[+0x6B]` 的**调用契约**；逐状态、逐行为的公式、字段偏移、取整落点与标志字节来源在本文件。
> 反汇编清单（只读，可复现）：`.audit/spec-status/asm/`——`4ea3a0.asm`(blv)、`4ea690.asm`(blw)、`4ea990.asm`(blx)、`4eb0c0.asm`(bma)、`ctrl_apply.asm`(blb/blc/Update/blf/blg/blh/bli)、`ctrl_flags.asm`(blp/blm/blo/bmb/bme/bm*)、`key_behav.asm`(伤害类与护盾类覆写)、`behav_dot.asm`/`behav_misc.asm`/`behav_shield.asm`、`helpers.asm`(bla/bld/ble/bau/bas/baw/Math.Round)、`lambdas.asm`(bko..bkr、bkz)、`se_preds.asm`(baz..bbg)、`bo.asm`(bo.ctor)。脚本：`.audit/spec-status/{dis1.py,dis_batch.py,show.py,consts*.py}`。
> 数据：`C:\Code\Deskrawl-Reverse\data\schema\dump.cs`（新构建）；`C:\Code\Deskrawl-Reverse\data\so_dump\StatusEffectData.json`（128 条；`_managedRefs.__items__[].__type__` 给出行为类）。
> 记号：`【实】` 静态指令闭合；`【推】` 由指令/字段/调用形态推断，未单列函数体；`【未】` 未闭合。数值类型按指令区分 f32（`ss` 指令）与 f64（`sd` 指令）；`(long)` 表示 `cvttsd2si`（向零截断）。

---

## 1. 数据模型（字段偏移）

### 1.1 `bo`（状态实例，dump.cs:378662，TypeDefIndex 5633）

| 偏移 | 字段 | 类型 | 语义（证据） |
|---|---|---|---|
| `+0x10` | `nhq` | `StatusEffectData` | 状态数据 SO |
| `+0x18` | `nhr` | double | 剩余时长（f64）；`bkn` 写入 `(double)duration`；Update 到期判据（§2.6）【实】 |
| `+0x20` | `nhs` | double | 带存档时间基准的到期时刻：`bla() + duration`（仅 `BuffCategory∈{1,2}`，否则 0）【实】 |
| `+0x28` | `nht` | float | 时长（f32），`bkn` 写入【实】 |
| `+0x2C` | `nhu` | float | `Time.time + duration`（施加时刻 + 时长，f32）；`bkp/bkq` 用它判“仍生效”（§4）【实】 |
| `+0x30` | `nhv` | float | tick 累计器（f32）：`+= Time.deltaTime`，满 `blf(...)` 减一次并触发 `bcg`（§2.6）【实】 |
| `+0x34` | `nhw` | int | 层数 stacks；`blb` 取 `max(arg, …)`；伤害类行为按 `data[+0x21]` 决定是否乘它【实】 |
| `+0x38` | `nhx` | int | 等级 level（`baw` 的等级入参）【实】 |
| `+0x3C` | `nhy` | float | 倍率乘区（ctor 置 `1.0f`）；`bbv`/`bcw`/DOT 用它缩放结果；谁改它【未】 |
| `+0x40` | `nhz` | `Character` | 施加者 source；`bcu` 读它取 MaxHP/MaxMana；`bcv` 比较它；DOT 取它算倍率【实】 |
| `+0x48` | `nia` | `AbilityData` | 来源技能【实】 |
| `+0x50` | `nib` | bool | 未核 |
| `+0x54` | `nic` | `BuffCategory` | 1/2 为“增益/可保留”（`blm` 跳过、`bla` 基准）【实】 |
| `+0x58` | `nid` | `GameObject` | 表现对象 |
| `+0x60` | `nie` | double | DOT 每跳累计值（`bcg` 读）【实】 |
| `+0x68`/`+0x70` | `nif`/`nig` | double | 未核（DOT 内部） |
| `+0x78` | `nih` | long | **当前护盾值**（`bma` 吸收时减写、`bcf/bcu` 写入）【实】 |
| `+0x80` | `nii` | long | 初始护盾值（`bcf` 写 `= +0x78`；`bma` **不读**）【实】 |
| `+0x88`/`+0x94` | `nij`/`nik` | `CCDiminishState` | CC 递减状态【推】 |
| `+0xA0` | `nil` | float | 未核 |
| `+0xA8` | `nim` | `c` | 未核 |
| `+0xB0` | `nin` | int | 未核 |
| `+0xB4`/`+0xB8` | `nio`/`nip` | float | 未核 |
| `+0xC0` | `niq` | `StatusDialogueUI` | 对话 UI |

### 1.2 `StatusEffectData` 相关字段（dump.cs:378830 起）

| 偏移 | 字段 | 说明 |
|---|---|---|
| `+0x20` | `Name` | 状态名（`bme` 收集） |
| `+0x21` | `Stackable`（名未核，bool） | 伤害类行为：为真且 `stacks>1` 时按层数缩放/幂化；`ble` 与 `bcw` 也读它【实】 |
| `+0x24` | `MaxStacks`（名未核，int） | `ble` 返回 `max(MaxStacks+bonus, 1)`【推】 |
| `+0x28` | 时长/护盾基础值（`LeveledFloat`） | `bld(data, level, caster)` 对 `data+0x28` 求 `baw`【实】 |
| `+0x38` | `Level`（int） | 未核（`baw` 的等级入参来自 `bo[+0x38]`，非此） |
| `+0x60` | `Behaviors` | `List<StatusEffectBehavior>`；`blp`/`blv`/`blu`/`blw`/`blx`/`blo`/Update 均遍历它【实】 |
| `+0x78` | `AnimatorBool`（string） | `blo` 移除时 `Animator.SetBool(name, false)`【实】 |
| `+0x58`/`+0x5C` 附近 | `IsDebuff`/`IsBuff` 等谓词 | `bme` 按两个类型判断收集名【未】 |

`BuffCategory` 枚举：`blm` 跳过 `1`/`2`；`bla` 仅对 `1`/`2` 计入存档时间（§3）。具体枚举名见 Reverse `docs/03`。

### 1.3 `StatusEffectController` 字段（`[Character+0x130]`）

| 偏移 | 字段 | 说明 |
|---|---|---|
| `+0x10` | valid（`m_CachedPtr` 语义） | 非 0 才有效；`bqa` 的 `controllerAlive` 对应【实】 |
| `+0x20` | `List<bo>` 活动状态 | 遍历顺序=列表顺序（`blv/blu/blw/blx/blp` 正向；`bma/blm` 逆向）【实】 |
| `+0x28` | `HashSet<string>` | `bme` 返回值（按名去重计数）【实】 |
| `+0x38` | `List<StatModifier>` 基础/常驻 | `blp` 先对它们 `blq`【实】 |
| `+0x40`/`+0x48`/`+0x50` | 属性累加字典 | `blq` 写入目标【推】 |
| `+0x58` | `List<StatModifier>` 本轮计算 | `blp` 清空后由 `bcw(status, [+0x58])` 填充，再 `blq`【实】 |
| `+0x60` | `Character` 宿主 | 传给 `bcg/bcn/bcl` 等【实】 |
| `+0x68` | bool | **易伤（vulnerable）标志**：`blp` 中某状态 `Behaviors.FindIndex(pred)!=-1` 置 1；`bqp` 读它做 `dmg = (long)Round(dmg*1.3)`【实】 |
| `+0x69` | bool | 任一状态 `bbm()`=含 `StunnedBehavior`【实】 |
| `+0x6A` | bool | 任一状态 `bbn()`=含 `ImmobilizedBehavior`【实】 |
| `+0x6B` | bool | 任一状态 `bbo()`=含 `ImmuneBehavior`（`bqb` 读）【实】 |
| `+0x6C` | bool | 任一状态 `bbp()`=含 DoT 谓词（§4）【推】 |
| `+0x6D` | bool | 任一状态 `bbq()`=含 DoT 谓词（§4）【推】 |
| `+0x6E` | bool | 任一状态 `bbr()`=含 DoT 谓词（§4）【推】 |

### 1.4 `StatusEffectBehavior` 虚表（dump.cs:377170 起）

`StatusEffectBehavior` 为基类，vtable 槽 4..19（槽 N 位于 `vtable + 0x178 + (N-4)*0x10`，低 8 字节方法指针、高 8 字节 MethodInfo；`0x178` 在 `blv/blu/blw/blx/blp/blo/Update` 的调用点实测一致）：

| 槽 | vtable 偏移 | 方法 | 签名 | 默认体 | 说明 |
|---|---|---|---|---|---|
| 4 | `+0x178` | `bcd` | `(bo, Character)` | 空 | 施加后（`blb`/`blc`）【实】 |
| 5 | `+0x188` | `bcg` | `(bo, Character)` | 空 | 周期 tick（Update 调）【实】 |
| 6 | `+0x198` | `bcs` | `(bo, Character)` | 空 | 叠加/刷新时（`blc`/`bcf`）【实】 |
| 7 | `+0x1A8` | `bce` | `()` → bool | `0x42E020`（返回 0/默认） | 未核 |
| 8 | `+0x1B8` | `bcf` | `(bo, c, Character)` | 空 | 施加时带上下文（`blc` 调；Shield 覆写）【实】 |
| 9 | `+0x1C8` | `bcl` | `(bo, Character)` | 空 | 状态刷新/移除钩子（`blo` 调；Dialogue 覆写）【实】 |
| 10 | `+0x1D8` | `bcn` | `(bo, Character)` | 空 | 到期移除时（Update 调；OnEndEffect 覆写）【实】 |
| 11 | `+0x1E8` | `bcw` | `(bo, List<StatModifier>)` | 空 | 收集属性修改（`blp` 调；StatModifier 覆写）【实】 |
| 12 | `+0x1F8` | `bbu` | `(k)` | 空 | 注册 Token（表现）；`k` 类型未核【实】 |
| 13 | `+0x208` | `bcb` | `(bo, long, DamageType)` → long | `0x4c14d0` 返回入参 | **承伤增/减伤**（`blu` 调；DamageAmplification/DamageReduction 覆写）【实】 |
| 14 | `+0x218` | `bcc` | `(bo, long, DamageType)` → long | `0x4c14d0` 返回入参 | **出手方减伤**（`blv` 调；DamageDealtReduction 覆写）【实】 |
| 15 | `+0x228` | `bbv` | `(bo, AbilityData)` → double | `0x4c14e0` 返回 `1.0` | 技能标签乘子（`blw` 调；AbilityTagDamageMultiplier 覆写）【实】 |
| 16 | `+0x238` | `bbz` | `(bo, StatusEffectData, float)` | 空 | `blg` 调【实】 |
| 17 | `+0x248` | `bbw` | `(bo, c, float)` | 空 | `blh` 调【实】 |
| 18 | `+0x258` | `bbx` | `(bo, float)` | 空 | `bli` 调【实】 |
| 19 | `+0x268` | `bcv` | `(bo, Character)` → float | `0x4c1510` 返回 0 | 暴击率加成（`blx` 调；SourceCritChanceBonus 覆写）【实】 |

> 默认体 `0x4c14d0`：`mov rax, rdx; ret`（返回入参 long）；`0x4c14e0`：`movsd xmm0,[const 1.0]; ret`（【推】常量 1.0，地址 `0x3763c08` 槽）；`0x4c1510`：`xorps xmm0,xmm0; ret`（返回 0f）【实】。

---

## 2. 入口与分发

### 2.1 受击链调用的三个入口（bqa 契约）

| 符号 | RVA | 旧名 | 调用点（bqp 内） | 分发 | 返回 |
|---|---|---|---|---|---|
| `StatusEffectController.blv` | `0x4ea3a0` | `blg` | 施法者有效时 `caster[+0x130].blv(dmg, dt)` | 正向遍历 `[+0x20]` 每个状态的每个 behavior，调槽 14 `bcc(status, dmg, dt)`，**链式**把返回值写回 `dmg` | long |
| `StatusEffectController.blu` | `0x4ea060` | `blf` | 目标 `Ctrl` 有效时 `Ctrl.blu(dmg, dt)` | 同上，调槽 13 `bcb(status, dmg, dt)`，链式写回 | long |
| `StatusEffectController.bma` | `0x4eb0c0` | `bll` | 目标 `Ctrl` 有效时 `Ctrl.bma(&dmg)` | 逆向遍历 `[+0x20]`；见 §2.3 | bool（是否发生吸收） |

- `blv`/`blu`：入参 `(this, long damage, int damageType)`；循环为 `List<bo>.Enumerator` 正向；对每个 behavior 用 `thunk 0xf400` 以 `ecx=0xe/0xd` 调虚槽（`r8=status, r9=dmg, [rsp+0x20]=dt`），结果作为下一 behavior 的 `dmg`【实】。
- 两者**不修改**状态/控制器，无写回副作用；空 `Behaviors` 或空列表时返回入参原值【实】。
- `bqp` 侧顺序（bqa 规格 §2）：`blv` → `Ctrl[+0x68]` 易伤 ×1.3 → `blu` → `bqt` → `max(dmg,1)` → `bma`；即同一份 `dmg` 依次经过三方。

### 2.2 其他入口

| 符号 | RVA | 角色 | 关键指令 |
|---|---|---|---|
| `StatusEffectController.blw` | `0x4ea690` | 技能标签乘子 `(this, AbilityData)` → double | `xmm6=1.0`；正向遍历状态/behavior，调槽 15 `bbv(status, ability)`，`xmm6 *= xmm0`（double）；返回 `xmm6`。`ability` 为空→NRE `0x366ad0`【实】 |
| `StatusEffectController.blx` | `0x4ea990` | 暴击率加成 `(this, Character target)` → float | `xmm6=0`；遍历调槽 19 `bcv(status, target)`，f32 累加；返回 `xmm6`【实】。调用方：`Character.bqg`（children.js） |
| `StatusEffectController.blp` | `0x4e9280` | 重算：清标志、填 `[+0x58]`、应用属性 | 见 §4.1【实】 |
| `StatusEffectController.blm` | `0x4e8bd0` | 移除状态（参数 `keepBuffs`：真时跳过 `BuffCategory∈{1,2}`） | 逆向遍历，`blo(this,status)` 后 `RemoveAt(i)`；结束后 `blp`、`bmb`、静态事件【实】 |
| `StatusEffectController.blo` | `0x4e8f90` | 单状态移除钩子 | 对 `data[+0x60]` 每个 behavior 调槽 9 `bcl(status, ctrl[+0x60])`；另有 Animator/对象清理【实】 |
| `StatusEffectController.blb` | `0x4e6430` | 施加（新建 `bo`） | `bo.ctor`；写 `+0x18/+0x20/+0x28/+0x2C/+0x34/+0x54/+0x40`；`blc`/`bcd`（槽 4）；入列；`blp`；静态事件【实，部分】 |
| `StatusEffectController.blc` | `0x4e6a10` | 施加/刷新（查找已有状态） | 调槽 16 `bbz`、槽 6 `bcs`、槽 8 `bcf`、槽 4 `bcd`；`blp`【实，部分】 |
| `StatusEffectController.blf` | `0x4e7950` | tick 间隔 `(data, caster)` → float 秒 | Update 用；0/负值表示不 tick【实，公式未全核】 |
| `blg` `0x4e7ab0` / `blh` `0x4e7e30` / `bli` `0x4e8190` | — | 调槽 16 `bbz` / 17 `bbw` / 18 `bbx` | 被 `blc`/`blb` 等调用【实】 |
| `StatusEffectController.bla` | `0x4e5cc0` | 存档时间基准（double 秒） | `SaveSystem.euo()` → `DateTimeOffset.ToUnixTimeMilliseconds()` → `(double)ms / 1000.0`（`divsd`；常量槽 `0x3763c08`，【推】1000.0）【实】 |
| `StatusEffectController.bld` | `0x4e7700` | 护盾基础值 `(data, level, caster)` → float | 见 §3.6【实】 |
| `StatusEffectController.ble` | `0x4e7850` | 最大层数 `(data, caster)` → int | 见 §3.6【推】 |
| `bk.bas` `0x4b96a0` / `bk.bau` `0x4b9770` | — | 属性上限表 / `min(bas(id), value)` | `bau` 带 NaN 保护：`bas > value` 或 value 为 NaN/inf 时返回 value，否则返回 `bas`【实】 |
| `LeveledFloat.baw` | `0x4b98d0` | 等级化数值求值 | `ObscuredFloat.lot(Base) + (float)max(level-1,0) * ObscuredFloat.lot(PerLevel)`（f32，`mulss/addss`）【实】 |
| `Math.Round(double)` | `0xecb0` | 银行家舍入 | `bcu` 用它取整后再 `(long)`；bqp 易伤 ×1.3 亦经 `Round`【实】 |

### 2.3 `bma`（护盾吸收）逐指令【实】

```
if (*dmg <= 0) return false;
absorbed = false;
for (i = ctrl[+0x20].Count - 1; i >= 0; i--) {
    st = list[i];  data = st[+0x10];              // data==null → NRE 0x366ad0
    if (!data.bbs()) continue;                    // HasShield（§4.2）
    if (st[+0x78] <= 0) continue;                 // nih 当前护盾
    absorb = min(st[+0x78], *dmg);
    st[+0x78] -= absorb;                          // 写回护盾
    *dmg      -= absorb;                          // 写回 ref 伤害
    absorbed = true;
    if (st[+0x78] <= 0) { blo(ctrl, st); list.RemoveAt(i); }
}
if (absorbed) { blp(ctrl); bmb(ctrl); /*静态事件*/ }
return absorbed;
```
- 遍历方向：**从末尾向前**；同一帧内多个护盾状态按列表逆序依次吃伤害【实】。
- 护盾归零即移除（`blo` 触发槽 9 回调）并重算 `blp`（标志/属性）与 `bmb`（表现）【实】。
- `+0x80` 不参与；`+0x78` 可被部分吸收（小于 `*dmg`）【实】。
- 返回 `true` 仅表示“发生过吸收”，不等于 `dmg<=0`（bqp 侧据此弹 “Absorbed” 并继续判断早退）【实】。

### 2.4 `blp` 重算（标志 + 属性）【实】

```
ctrl[+0x58] = new List<StatModifier>();
foreach (m in ctrl[+0x38]) blq(ctrl, m);          // 常驻修改器
ctrl[+0x68..+0x6E] = 0;
foreach (st in ctrl[+0x20]) {
    data = st[+0x10];
    if (data[+0x60].FindIndex(pred) != -1) ctrl[+0x68] = 1;   // pred 见 §4.3
    if (data.bbm()) ctrl[+0x69] = 1;   // StunnedBehavior
    if (data.bbn()) ctrl[+0x6A] = 1;   // ImmobilizedBehavior
    if (data.bbo()) ctrl[+0x6B] = 1;   // ImmuneBehavior
    if (data.bbp()) ctrl[+0x6C] = 1;
    if (data.bbq()) ctrl[+0x6D] = 1;
    if (data.bbr()) ctrl[+0x6E] = 1;
    foreach (b in data[+0x60]) b.bcw(st, ctrl[+0x58]);   // 槽 11，收集 StatModifier
}
foreach (m in ctrl[+0x58]) blq(ctrl, m);
```
- `blp` 末尾写 `bmb`/静态事件（`bmb` 在 `blm`/`bma` 末尾另调）【实】。
- `blq` 把 `StatModifier` 应用到 `[+0x40]/[+0x48]/[+0x50]` 字典（具体键/合并规则【未】；属属性账本层，本规格不展开）。

### 2.5 `blb`/`blc` 施加时写入的 `bo` 字段【实，0x4e67ab–0x4e6800】

```
bo[+0x18] = (double)duration;         // nhr
bo[+0x28] = duration;                 // nht
bo[+0x20] = (category==1||category==2) ? bla() + duration : 0;   // nhs
bo[+0x2C] = Time.time + duration;     // nhu：CC/生效截止时间戳
bo[+0x34] = max(stacksArg, …);        // nhw
bo[+0x54] = category;                 // nic
bo[+0x40] = source Character;         // nhz（后续赋值）
```
> `bo[+0x2C]` 是 `Time.time + duration`，所以 `bkp/bkq` 的 `bo[+0x2C] > Time.time` 等价于“该状态尚未到结束时刻”【实】。

### 2.6 Update 循环（`0x4e5db0` 起）【实，摘要】

每帧遍历 `ctrl[+0x20]`：
1. `interval = blf(data, st[+0x40])`（f32 秒）；若 `interval > 0`：`st[+0x30] += Time.deltaTime`；若 `st[+0x30] >= interval`：`st[+0x30] -= interval`，对每个 behavior 调槽 5 `bcg(st, ctrl[+0x60])`（DOT tick）；若 `bcg` 把状态移除则停止对该状态继续【实】。
2. 到期：`st[+0x18] <= 0` 等条件成立 → `list.Remove(st)`、`blo(ctrl, st)`、对每个 behavior 调槽 10 `bcn(st, ctrl[+0x60])`、静态事件、必要时 `blp`+`bmb`【实】。
3. `st[+0x18]` 由何处递减（`Time.deltaTime` 扣减 vs 与 `bla()` 比较）未逐指令重核 →【未】U-S5。

### 2.7 标志 getter

| 符号 | RVA | 返回 |
|---|---|---|
| `bmf`/`bmg` | 0x4eb1c0 / … | `[ctrl+0x68]` get/set（易伤） |
| `bmh`/`bmi` | 0x4eb1e0 / … | `[ctrl+0x69]` |
| `bmj` | `0x4ebd70` | `[ctrl+0x69] != 0 && [ctrl+0x20].Exists(bkp)` → “当前存在生效中的眩晕”【实】 |
| `bmk`/`bml` | 0x4ebf00 / … | `[ctrl+0x6A]` |
| `bmm` | `0x4ebf20` | `[ctrl+0x6A] != 0 && [ctrl+0x20].Exists(bkq)` → “当前存在生效中的定身”【实】 |
| `bmn`/`bmo` | 0x4ec0b0 / … | `[ctrl+0x6B]` get/set（免疫） |
| `bmp`/`bmq` | 0x4ec0d0 / … | `[ctrl+0x6C]` |
| `bmr`/`bms` | 0x4ec0f0 / … | `[ctrl+0x6D]` |
| `bmt`/`bmu` | 0x4ec110 / … | `[ctrl+0x6E]` |

---

## 3. 逐行为子类（按 `StatusEffectData.json` 实际用到的 Behavior 类）

盘点（`StatusEffectData.json` 128 条，`_managedRefs.__items__[].__type__` 计数；一状态可含多个 behavior）：

| Behavior 类 | 出现次数 | 状态样例 |
|---|---|---|
| `StatModifierBehavior` | 71 | BasicAttackPotion1, EliteDamagePotion1, StrongAttackPotion1, GoldPotion2 … |
| `DamageOverTimeBehavior` | 9 | CrowAttack, Bleeding, Burn, EnemyBleeding, EnemyPoison, HunterPoison … |
| `ShieldBehavior` | 9 | LegendaryChest3, MonkSetRune5_Effect4Status, ChiWardShield, RageShieldStatus, SlaveIceHoundCapacitorShell, SlaveLeviathanAbyssalShield … |
| `ImmuneBehavior` | 6 | EnemyImmune, LegendaryChestArmor5, IceBlock, WorldBossHydraDialogue … |
| `HealOverTimeBehavior` | 4 | EnemyDefiledWyrmRegen, EnemyDefiledWyrmRegenMythic, LegendaryBoots3, MonkSpecial2Status |
| `DamageReductionBehavior` | 4 | HunterSetRune2_RapidFireGuard, LegendaryPants2, MonkIronConstitution, MonkSpiritStreamDamageReduction |
| `StunnedBehavior` | 4 | IceBlock, QuickStun, Stunned, WorldBossPumpkinStunDOT |
| `ImmobilizedBehavior` | 3 | FrozenLong, ArcaneGrip, Frozen |
| `DialogueBehavior` | 3 | WorldBossHydraDialogue, WorldBossLeviathanDialogue, WorldBossPumpkinDialogue |
| `DamageDealtReductionBehavior` | 2 | NumbingCold, WarriorDemoralized |
| `OnEndEffectBehavior` | 2 | IceBlock, SlaveIceHoundCapacitorShell |
| `DamageAmplificationBehavior` | 2 | Shatterfrost, StaticElectricity |
| `AbilityTagDamageMultiplierBehavior` | 2 | WarriorInnerFurnace, WarriorMoltenMight |
| `PeriodicAreaEffectBehavior` | 2 | WarriorIronThorn, WorldBossLeviathanShield2 |
| `SourceCritChanceBonusBehavior` | 1 | DeathMark |
| `CCDiminishBehavior` | 1 | BossTenacity |
| `VulnerableBehavior` | 1 | Vulnerable |

> 无覆写（只有类型标记、靠谓词/标志生效）：`VulnerableBehavior`、`ImmuneBehavior`、`StunnedBehavior`、`ImmobilizedBehavior`（dump 中只有 `.ctor` 0x437C50）【实】。

### 3.1 `DamageAmplificationBehavior`（Vulnerable 类增伤；`StaticElectricity`、`Shatterfrost`）

字段：`+0x10 AmplificationPercent: LeveledFloat`（0x38 字节：Base `+0x0`、PerLevel `+0x14`、`+0x24` 后为等级表）；`+0x38 bool FilterByDamageType`；`+0x3C int AffectedDamageType`；`+0x40 TokenSpec AmplificationToken`。
覆写：槽 13 `bcb` @`0x4bbdb0`（唯一覆写；`bbu` 为 `0x4bbd60` 注册 Token）【实】。

```
long DamageAmplificationBehavior.bcb(this, bo status, long amount, int damageType):
    if (this[+0x38] && damageType != this[+0x3C]) return amount;      // 类型过滤：原样返回
    pct = (double) LeveledFloat.baw(this+0x10, status[+0x38], 0);     // f32 → f64 扩宽
    if (status[+0x34] > 1 && status[+0x10][+0x21] != 0)               // 可叠层且层数>1
        pct *= (double) status[+0x34];                                // 线性乘层数
    return (long) ( (1.0 + pct) * (double) amount );                  // cvttsd2si，向零截断
```
- 取整落点：f32 百分比 → f64；最终 `(1+pct)*amount` 在 f64 中乘后 `cvttsd2si` 截断【实】。
- 无下限/上限夹取【实】。
- 与 `bqp` 的 `Ctrl[+0x68]` ×1.3 易伤是**两条独立路径**：`VulnerableBehavior` 是标记行为（无覆写），`bqp` 按标志 0x68 直接 `Round(dmg*1.3)`；`DamageAmplificationBehavior` 走 `blu`/`blv` 的槽 13，百分比来自 SO 的 `AmplificationPercent`【实】。
- 该行为挂在**承伤方** controller 上经 `blu` 生效（`blu` 调槽 13），或挂在施法者上经 `blv`？——`blv` 调槽 14 `bcc`，`DamageAmplificationBehavior` 只覆写槽 13，故只在 `blu`（目标侧）生效【实】。
- 示例值（SO dump，`Shatterfrost`/`StaticElectricity` 的 `AmplificationPercent`）需在样本中逐状态核对【未】U-S3。

### 3.2 `DamageReductionBehavior`（受击减伤；`HunterSetRune2_RapidFireGuard`、`LegendaryPants2`、`MonkIronConstitution`、`MonkSpiritStreamDamageReduction`）

字段：`+0x10 ReductionPercent: LeveledFloat`；`+0x38 bool FilterByDamageType`；`+0x3C int AffectedDamageType`；`+0x40 TokenSpec`。
覆写：槽 13 `bcb` @`0x4bd7f0`；`bbu` @`0x4bd7c0`【实】。

```
long DamageReductionBehavior.bcb(this, status, amount, damageType):
    if (this[+0x38] && damageType != this[+0x3C]) return amount;
    pct = (double) baw(this+0x10, status[+0x38], 0);          // f32 → f64
    eff = pct;
    if (status[+0x34] > 1 && status[+0x10][+0x21] != 0)
        eff = 1.0 - Math.Pow(1.0 - pct, (double)status[+0x34]);  // 乘区幂：1-(1-p)^stacks
    return (long) ( (1.0 - eff) * (double) amount );          // f64 乘后 cvttsd2si
```
- 叠层公式：`1-(1-p)^stacks`（`Math.Pow` @`0x1bb1d80`）【实】；未叠层时 `(1-pct)*amount` 截断。
- 结果可能为 0（pct=1 或 amount 很小）——不夹取；由 `bqp` 后续 `max(dmg,1)` 兜底【实】。

### 3.3 `DamageDealtReductionBehavior`（出手方减伤；`NumbingCold`、`WarriorDemoralized`）

字段：`+0x10 ReductionPercent: LeveledFloat`；`+0x38 TokenSpec`。
覆写：槽 14 `bcc` @`0x4bc0d0`；`bbu` @`0x4bc0a0`【实】。

```
long DamageDealtReductionBehavior.bcc(this, status, amount):   // 注意：无 damageType 过滤
    pct = (double) baw(this+0x10, status[+0x38], 0);
    eff = pct;
    if (status[+0x34] > 1 && status[+0x10][+0x21] != 0)
        eff = 1.0 - Math.Pow(1.0 - pct, (double)status[+0x34]);
    return (long) ( (1.0 - eff) * (double) amount );
```
- 经 `blv` 由**施法者** controller 调用，作用于出手伤害（在 `bqp` 的最前面，先于目标侧 `blu`/易伤）【实】。

### 3.4 `AbilityTagDamageMultiplierBehavior`（`WarriorInnerFurnace`、`WarriorMoltenMight`）

字段：`+0x10 int Tag`（`AbilityTag`）；`+0x14 DamageBonus: LeveledFloat`；`+0x40 TokenSpec`。
覆写：槽 15 `bbv` @`0x4bb680`；`bbu` @`0x4bb630`【实】。

```
double AbilityTagDamageMultiplierBehavior.bbv(this, status, AbilityData ability):
    if (ability == null) NRE;
    if (!ability.ws(this[+0x10])) return 1.0;                 // AbilityData.ws(tag) @0x4a2500
    data = status[+0x10];
    stacks = (data[+0x21] != 0) ? status[+0x34] : 1;          // 可叠层才乘层数
    bonus  = (double) baw(this+0x14, status[+0x38], 0);       // f32 → f64
    return 1.0 + (double)status[+0x3C] * (double)stacks * bonus;
```
- 返回 **double**（非 long）；`blw` 对每个 behavior 的结果连乘，最终乘到 `Character.bqn(ability)` 的整段和上（children.js:558 注释 `return blw(controller,a) * sum`）【实】。
- `status[+0x3C]`（ctor=1.0）在此乘入；若它非 1，需样本核对【未】U-S3。
- 注意：`blw` 对 `ability==null` 的 NRE 在 `bqp` 的 `bqn` 路径里由调用方保证非空（children.js 注释 `controller=[+0x130] 为空则 NRE 0x6a24d5`）【推】。

### 3.5 `SourceCritChanceBonusBehavior`（`DeathMark`）

字段：`+0x10 float BonusCritChance`；`+0x18 TokenSpec`。
覆写：槽 19 `bcv` @`0x4c0e00`；`bbu` @`0x4c0f50`【实】。

```
float SourceCritChanceBonusBehavior.bcv(this, status, Character target):
    source = status[+0x40];
    // 0x4c0e39..0x4c0f26：判定 source 与 target 的“同一对象”关系
    if (source == null && target == null) return this[+0x10];
    if (source != null && target != null) return (source == target) ? this[+0x10] : 0f;
    if (source == null) return (target[+0x10] == 0) ? this[+0x10] : 0f;   // target 已销毁
    return (source[+0x10] == 0) ? this[+0x10] : 0f;                       // source 已销毁
```
- 语义：仅当状态来源与“被查询的 Character”为同一对象（或二者均失效）时，加 `BonusCritChance`（f32）；`blx` 对所有状态累加【实（指令）/推（命名）】。
- 由 `Character.bqg`（暴击率链）以 `blx(controller, caster)` 调用；`bqp` 本身不调 `blx`（bqa 规格 §3）【实】。

### 3.6 `ShieldBehavior`（9 个状态：`ChiWardShield`、`RageShieldStatus` 等）

字段：`+0x10 MaxHPPercent: LeveledFloat`；`+0x38 MaxManaPercent: LeveledFloat`；`+0x60 bool AddOnReapply`；`+0x68/+0x70 TokenSpec`。
覆写：`bcf` @`0x4c0590`（槽 8）；`bbu` @`0x4c0830`（槽 12）；`bcu` @`0x4c08f0`（非虚，内部）；`bcs/bcd/bct` = `0x4c08c0`（空/共享）；`bce` 0x438EE0（基类默认）【实】。

`bcf(this, bo status, c ctx, Character caster)`：
```
level = ctx.vw();                          // c$$vw @0x4a0d30 → int 等级
status[+0x38] = level;
base = bld(data, level, ctx[+0x58]);       // f32
if (this[+0x60] AddOnReapply || base > status[+0x18]) {
    status[+0x18] = (double)base;          // 时长/基准
    status[+0x28] = base;                  // f32
    if (category == 1 || category == 2) status[+0x20] = (double)base + bla();
}
shield = bcu(this, status, caster);        // long
if (!this[+0x60]) { status[+0x78] = shield; status[+0x80] = shield; }
else { status[+0x78] += shield; status[+0x80] = status[+0x78]; }
if (data[+0x21] Stackable && status[+0x34] < ble(data, caster)) {
    status[+0x34]++;
    foreach (b in data[+0x60]) b.bcs(status, caster);   // 槽 6
}
```
`bcu(this, bo status, Character caster)` → long（护盾值）：
```
hpRaw   = caster.bow(7);                    // Character vtable+0x1d8 slot10 → bow(StatType.MaxHealth=7)
hpLong  = (long) bk.bau(7, hpRaw);          // min(bas(7), hpRaw)
manaRaw = caster.bow(14);                   // statId 14；StatType 常量表未核，推 MaxMana【推】
manaL   = (long) bk.bau(14, manaRaw);
hpPct   = (double) baw(this+0x10 MaxHPPercent, level);
manaPct = (double) baw(this+0x38 MaxManaPercent, level);
total   = (double)manaL * manaPct + (double)hpLong * hpPct;   // f64
return (long) Math.Round(total);            // 0xecb0 银行家舍入；再 cvttsd2si
```
- `bld(data, level, caster)` @`0x4e7700`【实】：`xmm7 = baw(data+0x28, level)`（f32）；若 `caster` 是 `Character`：`xmm6 = caster[+0x578].GetValueOrDefault(data, 0f) + 1.0f`（`addss`），`xmm0 = caster[+0x580].GetValueOrDefault(data, 0f)`，返回 `xmm6 * xmm7 + xmm0`（f32）；非 Character 返回 `1.0f * baw + 0`【推】。
- `ble(data, caster)` @`0x4e7850`【推】：`bonus = caster[+0x570].GetValueOrDefault(data, 0)`；可叠层时 `max(data[+0x24] + bonus, 1)`，否则 `1`。
- `bbu` @`0x4c0830`：对 `MaxHPPercentToken(+0x68)`、`MaxManaPercentToken(+0x70)` 调 `k.xi` 注册 Token（表现/UI，不参与数值）【实】。
- 吸收见 §2.3：`bma` 只认 `data.bbs()`（`Behaviors.Exists(a => a is ShieldBehavior)`，§4.2）且 `status[+0x78] > 0`。

### 3.7 `StatModifierBehavior`（71 个状态；属性账本）

字段：`+0x10 LeveledStatModifier[] Modifiers`（元素步长 0x38：`Stat(int)`、`Type(int)`、`Value(LeveledFloat 0x28)`）【实】。
覆写：槽 12 `bbu` @`0x4c11c0`（注册 Token）；槽 11 `bcw` @`0x4c12a0`【实】。

```
void StatModifierBehavior.bcw(this, bo status, List<StatModifier> out):
    foreach (m in this[+0x10]) {                 // 步长 0x38
        v = (float) ObscuredFloat.lot(m.Value.Base) + (float)max(status[+0x38]-1, 0) * ObscuredFloat.lot(m.Value.PerLevel);  // f32
        if (status[+0x34] > 1 && status[+0x10][+0x21] != 0) v *= (float)status[+0x34];   // 可叠层
        v *= status[+0x3C];                      // f32
        out.Add(new StatModifier(m.Stat, m.Type, (ObscuredFloat)v));   // 0xe630 构造
    }
```
- 全部 f32 乘加；`status[+0x3C]` 乘入；随后由 `blp` 的 `blq` 应用进属性账本（合并/夹取规则【未】，属属性层）【实】。
- `blp` 里 `bcw` 的调用是槽 11 `[vtable+0x1e8]`，参数 `(status, ctrl[+0x58])`【实】。

### 3.8 `DamageOverTimeBehavior`（`CrowAttack`、`Bleeding`、`Burn`、`EnemyBleeding`、`EnemyPoison`、`HunterPoison` 等 9 个）

字段（dump）：`DamagePerTick: LeveledFloat`（+0x10 起）、`DamageType`、`CanCrit`、`ReapplyMode`、`DamagePerTickToken` 等（具体偏移见 dump.cs:3770xx；本次未逐字段核）。
覆写：槽 5 `bcg` @`0x4bc8e0`（tick）；另 `bcd` @`0x4bc4d0`、`bcf` @`0x4bc500`、`bch` @`0x4bccd0`、`bci` @`0x4bd120`、`bcj` @`0x4bd240`、`bck` @`0x4bd4d0`、ctor @`0x4bd650`【实】。
`bcg` 已核部分【实】：
```
if (target[+0x10] == 0 || target[+0x128] != 0) return;      // 目标已销毁/已死
acc = status[+0x60] (double);                                // 每跳累计
caster = status[+0x40];
if (caster 有效) acc *= caster.vtable[0x228](target, 0, this[+0x14]);   // Character 虚方法：伤害倍率（推）
if (stacks > 1) acc *= (double)stacks;
// 后续按 status[+0x3C] 缩放并走受击/暴击链（经 0xf400 转发器调 bqp），【未】U-S4
```
- DOT 经共享转发器 `0xf400` 调 `Character.bqp`（bqa 规格 §1.1）；完整公式、`DamageType`/`CanCrit` 落点、`ReapplyMode` 归并规则未闭合 → 归入样本请求（`docs/requests/status-samples.md` P1）。

### 3.9 其他行为（非伤害或表现类）

| 类 | 覆写 | 说明 |
|---|---|---|
| `ImmuneBehavior`（6 状态） | 无 | 仅类型标记；`blp` 置 `ctrl[+0x6B]`，`bqb()` 读【实】 |
| `VulnerableBehavior`（`Vulnerable`） | 无 | 仅类型标记；`blp` 置 `ctrl[+0x68]`，`bqp` ×1.3【实】 |
| `StunnedBehavior`（4） | 无 | 置 `ctrl[+0x69]`；`bmj` 用 `bkp` 判 `+0x2C > Time.time`【实】 |
| `ImmobilizedBehavior`（3） | 无 | 置 `ctrl[+0x6A]`；`bmm` 用 `bkq` 判 `+0x2C > Time.time`【实】 |
| `CCDiminishBehavior`（`BossTenacity`） | `bbw` @`0x4bb960`、`bbx` @`0x4bbb00`、`bby`/`bbz`/`bca` | 读 `DurationMultiplier`、`ResetTime`；由 `blh`/`bli` 调槽 17/18；公式【未】 |
| `HealOverTimeBehavior`（4） | `bcg` @`0x4be030` 等 | 治疗 tick；走治疗链，非伤害【未，非本任务】 |
| `OnEndEffectBehavior`（2） | `bcn` @`0x4bebd0` 等 | 到期触发效果（`Effects`、`Radius`）；走 `wl` 转发【未】 |
| `PeriodicAreaEffectBehavior`（2） | `bcg` @`0x4bf9d0` 等 | 周期范围效果（`Effects`、`Radius`、`InheritSourceAbilityDamage`）【未】 |
| `DialogueBehavior`（3） | `bcl` @`0x4bdb30` | 刷新/移除时弹对话（`StartDelay`、`DialogueKey`）；表现类【实】 |

---

## 4. 标志字节、谓词与判据

### 4.1 写入点

- `blp` 清 `0x68..0x6E` 后按活动状态重算（§2.4）【实】。
- `blb`/`blc` 施加后调 `blp`；`blm`/`bma`（护盾归零）后调 `blp`+`bmb`【实】。
- 没有别处直接写这 7 个字节（`ctrl_flags.asm` 全量 grep）【实】。

### 4.2 `StatusEffectData` 的 8 个 `Has*` 谓词（`bbl..bbs`）

`bbl..bbs` 形如 `Behaviors != null && Behaviors.Exists(pred_i)`，`pred_i` 为 `StatusEffectData.<>c` 的 `baz..bbg`（`0x4bb260..0x4bb5b0`），每项 `a => a != null && a.klass == <TypeInfo>`。按元数据使用槽解析出的类型【实】：

| 谓词 | 方法 | 类型 | 谓词 | 方法 | 类型 |
|---|---|---|---|---|---|
| `baz` | 0x4bb260 | `VulnerableBehavior` | `bbe` | 0x4bb460 | `DamageOverTimeBehavior` |
| `bba` | 0x4bb2e0 | `StunnedBehavior` | `bbf` | 0x4bb4e0 | `DamageOverTimeBehavior` |
| `bbb` | 0x4bb360 | `ImmobilizedBehavior` | `bbg` | 0x4bb560 | `ShieldBehavior` |
| `bbc` | 0x4bb3e0 | `ImmuneBehavior` | `bbd` | 0x4bb400 | `DamageOverTimeBehavior` |

- 即：`bbl`=HasVulnerable、`bbm`=HasStunned、`bbn`=HasImmobilized、`bbo`=HasImmune、`bbp/bbq/bbr`=HasDoT（三个谓词同指 `DamageOverTimeBehavior`，为何三个未明【未】U-S7）、`bbs`=HasShield。
- 交叉验证：`bma` 用 `bbs()` 判护盾 ✓；`blp` 用 `bbm()/bbn()/bbo()` 置 `0x69/0x6A/0x6B` ✓；`bqb` 读 `0x6B` 为免疫 ✓。
- `bbl`（HasVulnerable）在 `blp` 中对应 `0x68`：`blp` 的 `FindIndex(pred)` 用 `StatusEffectData.<>c` 的某个谓词（构造 `r14=<>c`，方法槽 `0x3b58df0`）；按 `0x68` 的消费语义（`bqp` ×1.3 易伤）与 `baz` 唯一指向 `VulnerableBehavior`，判 `0x68 ⇔ Behaviors.Exists(VulnerableBehavior)`【推】（方法槽未反查符号）。

### 4.3 计算谓词 `bkp`/`bkq`（`StatusEffectController.<>c`，0x699080/0x699100）

```
bkp(bo a) = a != null && a.data.bbm() && a[+0x2C] > Time.time;    // 有 StunnedBehavior 且未到截止时间
bkq(bo a) = a != null && a.data.bbn() && a[+0x2C] > Time.time;    // 有 ImmobilizedBehavior 且未到截止时间
```
- 因此 `bmj()`（thi）= `[+0x69] && Exists(bkp)` = “存在生效中的眩晕”；`bmm()`（thj）= `[+0x6A] && Exists(bkq)` = “存在生效中的定身”【实】。
- `bko`（0x699050）：`a => a[+0x18] <= 0`（剩余时长非正）【推】；`bkr`（0x699180）：比较 `a[+0x10]` 的类与 `Character` 且取 `[+0x5c]`，用途未核【未】。

---

## 5. 与 `bqa`/`wl` 的调用契约（rt 边界）

| 调用方 | 入口 | 入参 → 返回 | 写回/副作用 |
|---|---|---|---|
| `Character.bqp` 步骤 4（bqa.js:386） | `blv(casterCtrl, dmg, dt)` | `(ctrl, long, int)` → long | 无；结果写回 `dmg` |
| `Character.bqp` 步骤 5（bqa.js:392 附近） | 读 `Ctrl[+0x68]` | bool | `dmg = (long)Round(dmg*1.3d)`（bqa.js 内置） |
| `Character.bqp` 步骤 6（bqa.js:400） | `blu(ctrl, dmg, dt)` | `(ctrl, long, int)` → long | 无；结果写回 `dmg` |
| `Character.bqp` 步骤 9（bqa.js:411 附近） | `bma(ctrl, dmg)` | `(ctrl, long)` → `{absorbed, damage}` | 写回 `st[+0x78]`、移除归零护盾状态、触发 `blp`/`bmb`；`damage` 是 ref 写回值 |
| `Character.bqg`（children.js:579/602） | `blw(ctrl, ability)`、`blx(ctrl, caster)` | 见 §2.2 | 无 |
| `Character.bqn`（children.js:558） | `blw(ctrl, ability)` 乘整段和 | double | 无 |
| `Character.bqb`（bqa.js `bqb`） | 读 `Ctrl[+0x6B]` | bool | 无 |
| `Character.bqp` 早退/表现 | `Ctrl[+0x6B]` → 免疫、`Ctrl[+0x68]` → 易伤 | — | 无 |

> `bqp` 对 `blv/blu/bma` 的调用条件（`caster!=null && caster[+0x10]!=0`、`Ctrl!=null && Ctrl[+0x10]!=0`）见 `docs/specs/character-bqa.md` §2；本文件不改其契约。

---

## 6. 对 `kernel/src/damage/bqa.js`（及 `children.js`）的 rt 建议

现状：`bqa.js` 把 `blv`/`blu`/`bma` 交给 `rt` 必需回调（`bqa.js:45-49`、`386/400/411`）；`children.js` 把 `blw`/`blx` 交给 `rt`（`children.js:58-62`、`579/602`）。本规格闭合后建议：

1. **把三入口的纯计算内置为内核函数**（`kernel/src/damage/status.js` 或 `bqa.js` 内），`rt` 只保留“状态快照/写回”数据面，避免每个 rt 实现重复公式：
   - `status.blv(statuses, dmg, dt)`：正向遍历，对 `DamageDealtReductionBehavior` 逐个 `dmg = trunc((1 - eff)*dmg)`；其他行为原样。纯函数。
   - `status.blu(statuses, dmg, dt)`：同上，对 `DamageAmplificationBehavior`/`DamageReductionBehavior` 的槽 13。
   - `status.bma(statuses, dmg)`：纯函数返回 `{absorbed, dmg, removed: [statusIds], shields: Map}`；**不直接改** `rt` 对象——由 `bqa.js` 把 `shields` 写回快照、把 `removed` 交给 rt。
   - `status.blw(statuses, ability)`、`status.blx(statuses, target)`：纯函数，供 `children.js` 的 `bqn`/`bqg` 直接调用；`rt.blw`/`rt.blx` 保留为可选覆盖（兼容现有 rt 测试）。
2. **状态快照结构**（rt 提供；bqa.js 不反查 Unity 对象）：
   `{ id, name, level, stacks, stackable, multiplier /* +0x3C */, remaining /* +0x18 */, endTime /* +0x2C */, category, source, data /* behaviors + 数值 */ }`。
   其中 `behaviors` 用判别联合：`{kind:'damageAmp', percent, filterType, affectedType}`、`{kind:'damageRed', ...}`、`{kind:'dealtRed', percent}`、`{kind:'abilityTag', tag, bonus}`、`{kind:'shield', hpPct, manaPct, addOnReapply, maxStacks}`、`{kind:'statMod', mods}`、`{kind:'vulnerable'|'immune'|'stunned'|'immobilized'|'dot'|...}`。
3. **rt 回调增补建议**（保持必需/可选分级）：
   - 必需（bma 写回）：`rt.shieldWrite(statusId, newShield)`、`rt.statusRemove(statusId)`（护盾归零时）、`rt.statuses(target)`（取快照；替代当前把 controller 当黑盒）。若 `rt` 仍只提供 `blv/blu/bma` 覆盖，则保留原签名并标为 `@deprecated`。
   - 可选/表现：`rt.statusFlags(ctrl, {vulnerable, immune, stunned, immobilized, dotFlags})`（`blp` 结果的观察钩子；数值不依赖，仅用于 `bqb`/`bqp` 读标志的测试替身）。
   - 时基：`bla` 用 `SaveSystem.euo()` 的毫秒/1000（非 `Time.time`）；`bkp/bkq` 用 `Time.time`（`rt.time()`）。两者不要混用。
4. **取整落点务必按本规格**：`blv/blu` 每个行为返回 long 并逐行为截断；`blu` 的叠层减伤是 `1-(1-p)^stacks`（不是 `p*stacks`）；`bma` 的护盾值 `bcu` 用 `Math.Round`（银行家舍入）后截断；`bbv` 返回 double 且最终乘到 `bqn` 的整段和（`children.js:558` 的 `blw*sum` 正确，勿改成加项）。
5. **bqa.js 的 `Ctrl[+0x68]` ×1.3** 保留现状（`Round(dmg*1.3d)` 后 `cvttsd2si`），不要挪进 `blu`；`VulnerableBehavior` 本身无覆写。

---

## 7. 闭合状态与缺口

### 7.1 已闭合（【实】，可照本文件实现）

| 项 | 证据 |
|---|---|
| `blv`/`blu` 分发与链式写回、返回 long | `4ea3a0.asm` / `4ea060.asm`；thunk `0xf400` ecx=0xe/0xd |
| `blw` 连乘 double、`blx` f32 累加 | `4ea690.asm` / `4ea990.asm` |
| `bma` 逆序吸收、`+0x78` 写回、归零 `blo`+`RemoveAt`、`blp`+`bmb` | `4eb0c0.asm` |
| `blp` 标志 0x68..0x6E 写入与 `bcw` 收集 | `ctrl_flags.asm` 0x4e95xx–0x4e9axx |
| `DamageAmplificationBehavior.bcb`、`DamageReductionBehavior.bcb`、`DamageDealtReductionBehavior.bcc` | `key_behav.asm` 0x4bbdb0/0x4bd7f0/0x4bc0d0 |
| `AbilityTagDamageMultiplierBehavior.bbv`、`SourceCritChanceBonusBehavior.bcv` | `key_behav.asm` 0x4bb680/0x4c0e00 |
| `ShieldBehavior.bcf/bbu/bcu`、`bld/ble/bau/bas/baw` | `key_behav.asm`、`helpers.asm`、`bas.asm` |
| `StatModifierBehavior.bcw/bbu` | `key_behav.asm` 0x4c12a0/0x4c11c0 |
| `blb` 写 `bo` 时间/层数/类别字段；`blo`/`blm` 流程 | `ctrl_apply.asm` 0x4e67ab–0x4e6800、`ctrl_flags.asm` |
| 8 个 `Has*` 谓词的类型映射 | `se_preds.asm` + 元数据槽解析（b5 记录） |
| `bkp/bkq`、`bmj/bmm`、`bm*` getter | `lambdas.asm`、`ctrl_flags.asm` |
| `bla`（存档毫秒/1000）、`Math.Round`（0xecb0） | `helpers.asm`、`helpers.asm` 0xecb0 |

### 7.2 未闭合（【未】/【推】，需样本或补反汇编）

| 编号 | 内容 | 影响 | 需要 |
|---|---|---|---|
| U-S1 | `ctrl[+0x6C..+0x6E]` 三个 DoT 谓词为何同指 `DamageOverTimeBehavior`（`bbd/bbf/bbg` 元数据槽相同）及消费方 | 非 bqa 路径；可能供 UI/DOT 逻辑 | 补反汇编消费点或接受“三旗同义” |
| U-S2 | `bo[+0x3C]`（nhy）的写入者（ctor=1.0） | 若运行时≠1，`bbv`/`bcw`/DOT 全偏 | 样本记录 `+0x3C` |
| U-S3 | 各状态 SO 数值（`AmplificationPercent`/`ReductionPercent`/`DamageBonus`/`MaxHPPercent`/`MaxManaPercent`/`MaxStacks`/`DamagePerTick`）与 `LeveledFloat` 等级表展开 | 数值对拍 | 读 SO dump 逐状态核 + 样本 |
| U-S4 | `DamageOverTimeBehavior.bcg` 完整公式（`bch` 引爆、`DamageType`/`CanCrit`、`ReapplyMode`、`+0x60/+0x68/+0x70`） | DOT tick 数值 | 补反汇编 + DOT 样本（P1） |
| U-S5 | Update 中 `st[+0x18]` 的递减方式与到期判据细节；`blf` tick 间隔公式 | 时长/周期 | 补反汇编或时间样本 |
| U-S6 | `ble` 的 `caster[+0x570]` 语义、`bld` 的 `[+0x578]/[+0x580]` 语义、`bcu` 的 statId 14 名称 | 护盾值 | 字段使用点 + 样本 |
| U-S7 | `bcu` 的 `bow(14)` 是否 `MaxMana`（StatType 常量表未核） | 护盾值 | 查 StatType 枚举 |
| U-S8 | `blb`/`blc` 完整施加/刷新/叠层逻辑（`ReapplyMode`、`bcs`、`bcd`、`bbz` 参数） | 状态施加时序 | 补反汇编（本任务外围） |
| U-S9 | `blq` 属性合并规则（`+0x40/+0x48/+0x50` 字典） | 属性账本 | 属性层规格另立 |
| U-S10 | `blx` 中 `bcv` 的“source==target”语义命名（是否仅自增益暴击率） | 暴击率 | 样本：DeathMark 暴击率读数 |

---

## 8. 证据指针

- 反汇编：`.audit/spec-status/asm/*.asm`（本文件引用的 RVA 即文件名/函数头）；`.audit/spec-status/asm/behav_*.asm` 含未展开子类的全量转储。
- 脚本：`.audit/spec-status/dis1.py`（按 RVA 单函数反汇编，带符号名）、`dis_batch.py`（批量）、`show.py`（按函数名过滤 asm 块）。
- 结构：`C:\Code\Deskrawl-Reverse\data\schema\dump.cs:378662`（`bo`）、`dump.cs:378830` 起（`StatusEffectData`）、`dump.cs:377170` 起（`StatusEffectBehavior` 及子类）。
- 数据：`C:\Code\Deskrawl-Reverse\data\so_dump\StatusEffectData.json`（128 条；行为类计数见 §3 表）。
- 受击链契约：`docs/specs/character-bqa.md`（G-02/G-14、U-012/U-021）、`docs/recon/rebuild-bqa.md`。
- 新构建：`C:\Program Files\Steam\steamapps\common\Deskrawl\GameAssembly.dll`，SHA-256 `ac597e3569650fb4c7f5a00dcdd78c92feefe3c66bacec8981326fc60c24cd2b`。
- 样本需求：`docs/requests/status-samples.md`。
