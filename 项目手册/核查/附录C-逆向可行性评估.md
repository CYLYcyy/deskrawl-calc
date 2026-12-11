# 是否为「提取全部游戏代码」再做一轮详细逆向 —— 可行性评估

> ⚠️ **历史快照（12-10 评估）**：本文基于旧基线（手册 296 行 / HEAD 3677a38），大部分缺口已被后续工作补齐。
> 当前状态以 `项目手册/01-游戏机制/01-游戏机制.md` 与 `项目手册/核查/2026-12-11-继续工作作业清单.md` 为准；本文保留仅作取证链与历史判断依据，勿据其数字下当前结论。

评估对象：Deskrawl 1.0.5（Unity 6000.3.6f1 / IL2CPP / GUPS 混淆）
GameAssembly.dll：C:\Program Files\Steam\steamapps\common\Deskrawl\GameAssembly.dll，67,036,672 B，sha256 a70ffe4a…
产出时间：2026-12-10（部分项未完成，见 §7）

---

## 1. 现有资产到底到哪一层（核实，不是推断）

| 资产 | 内容 | 覆盖 | 是否含"代码" |
|---|---|---|---|
| data\schema\dump.cs | 14,927 个 class/struct/enum/interface，95 个 image，字段带布局偏移 | 全量类型签名 | **否**。135,987 条 `// RVA/Offset/VA` 注释 + 99,421 行 `{ }` 空体 → 只有签名 |
| data\schema\script.json | ScriptMethod **223,944**、ScriptString 19,554、ScriptMetadata 12,953、ScriptMetadataMethod 28,555、Addresses 117,879 | 全量方法名+签名+RVA 索引、19,554 条字符串地址 | **否**。是地址索引表，无一条字节码 |
| data\schema\aliases.json | 44 条语义别名（类×方法），每条含 current{klass,name,rva,va} + history[] + 锚定依据；**10 条证据等级=「指令级（REA 反编译）」** | 44 个关键方法（伤害链 12 条、存档 14、Actk 4、RollTable 2…） | **部分**。这 10 条有反编译依据，但结论只写成一句话 |
| data\schema\rva_audit.json | 176 findings / 41 files；valid 57、valid_renamed 16、literal 52、historical 13、deprecated 37；73 条带 method 锚定 | *文档与脚本里的地址字面量体检* | **否**。它是"地址还对不对"的体检，不做方法体反汇编 |
| data\so_dump\*.json | 25 张表（AbilityData 823KB、ItemData 535KB、RuneData 458KB、StatusEffectData 282KB、Enemy 233KB…） | 全量静态配置 | 配置，非代码 |

**结论：目前"代码"= 0 行。** 有的是「全量签名 + 全量方法名/RVA 索引 + 44 个已命名锚点 + 25 张 SO」，方法体一行都没落地。

已有的反汇编能力（仓库内，无需新装）：
- `tools/scripts/disasm.py` / `disasm2.py`（capstone，后者能把 `call` 目标解析成方法名、`lea rip` 解析成字符串）
- `tools/scripts/xref.py`（在 .text 里找 rip 引用点并标注所属方法）
- `tools/scripts/ghidra/Scan.java` + `rea_broker.mjs`（Ghidra headless 全量分析管线，注释里写明「62MB IL2CPP 首次分析约 2 小时」、8G 堆、180s/函数）

PE 结构核实：PE32+、6 节、无壳（.text 熵 6.32 / il2cpp 6.50 / .rdata 5.45，均 < 7.2）、CLR 目录 = 0（纯 native IL2CPP）、无 overlay。**方法体在自定义节 `il2cpp`（va 0x42d000，45MB），不在 .text** —— 这一点很容易踩坑（只扫 .text 会漏掉全部游戏逻辑）。

---

## 2. 抽样验证：能不能真的拿到逻辑（能，本轮实测）

工具链：`.venv\Scripts\python.exe` + capstone 5.0.7，读取上面那个 DLL，VA = 0x180000000 + RVA。以下片段是本轮**真跑出来**的（非摘抄旧结论）。

### 2.1 Character.ApplyDamage → 先算护甲减免（A02/A07 关键）
```
0x180698f43: call 0x180698e60            ; => Character::bqd (ArmorCurve)
0x180698f48: movsd xmm6, [0x18373c8f0]  ; f64 = 1.0
0x180698f54: subsd xmm8, xmm0            ; (1 - resist)
0x180698f61: mulsd xmm8, xmm0(rdx=伤害)   ; dmg × (1 - resist)
0x180698f66: cmp  ebx, 5
0x180698f69: ja   ...                    ; <=5 → 元素跳转表（6 种 DamageType）
```
### 2.2 Character.ArmorCurve（bqd@0x180698e60）= 递减公式本体
```
0x180698e69: mov  eax, 1
0x180698e6e: cmp  r8d, eax
0x180698e71: cmovge eax, r8d             ; level = max(1, level)
0x180698e80: mulsd xmm6, [0x18373c9d0]   ; f64 = 50.0   → level×50
0x180698ed5: divsd xmm0, xmm1            ; resist / (resist + level×50)
```
（进入前先 `StatCap.Clamp(8/9, resist)` — 8/9 是两种护甲/魔抗 StatType；`call 0x1804b8290 => bj$$baf` 即 StatCap.Clamp）

### 2.3 取整与保底（A03 直接可判死）
```
Character.CalcDamage (bov@0x696e00):
0x180696e4d: mulsd xmm0, xmm1    ; Final(Damage) × scaling
0x180696e51: addsd xmm0, xmm2    ; + base
0x180696e55: cvttsd2si rax, xmm0 ; trunc（向零截断，不是 floor/Round）

OnHitDamageStage (bqa@0x698760) 受击/暴击段：
0x1806989e3: mulsd xmm0, [0x18373c908] ; f64 = 1.3
0x1806989eb: call 0x18000ebe0          ; = Math.Round（实现是 RoundHalfToEven：判 0.5 后 test al,1 / addsd 0.5）
0x1806989f0: cvttsd2si rdi, xmm0
0x180698af1: cmp rdi, 1 ; cmovle rdi, rax(=1)  ; 伤害下限 1（保底）
```
→ 「取整在哪一步、用不用银行家舍入、有没有保底 1」是**代码级可判定的**，且已有证据。

### 2.4 StatusEffectController 增益层 / StatCap（A02 三层减伤的落点）
```
OnHitDamageStage:
0x18069899f: call 0x1804e8ea0  ; => StatusEffectController$$blg   （层1：buff 作用）
0x1806989e3: mulsd …1.3        （层2：crit）
0x180698aa2: call 0x1804e8b60  ; => StatusEffectController$$blf   （再一层）
0x180698ac2: call 0x180698ee0  ; => Character$$bqe ApplyDamage     （层3：护甲/元素）
StatCap.Clamp (baf@0x1804b8290):
0x1804b82ca: call 0x1804b81c0  ; => bj$$bad = StatCap.GetCap(stat)
0x1804b82e7: comisd xmm7, xmm6 ; ja  → 超上限则用 cap
0x1804b8309: 尾数掩码 0x7fffffffffffffff 对 0x7ff0000000000000 比较  ; NaN/Inf 守卫
```

### 2.5 我还顺手扫了随机数的分布（R01 ±10% 的入口）
扫描 45MB `il2cpp` 节内的 `E8` 直接调用：`UnityEngine.Random.Range` 共 **107 处**（int 重载 94、float 重载 13），`Random.value` 44 处。float 重载的 13 个调用点里没有落在 Character/Player/伤害链上的（集中在 Loot/UI/Effect 类）。
**未完成项**：±10% 浮动是否走 `Random.Range(0.9,1.1)` 还是走别的（如 `(1 + r×0.1)` 内联）尚未定位 —— 见 §7。

---

## 3. "提取全部代码"的真实成本

| 路线 | 工具/前置 | 一次性成本 | 产出形态 | 能否还原可读 C# |
|---|---|---|---|---|
| A. 全量 Ghidra 反编译 | Ghidra 12.1.4 + JDK 21（**本机两者都没装**：`~/tools/ghidra_12.1.4_PUBLIC` 不存在、`java` 不在 PATH、无 .gpr 工程）→ 装好 + headless 分析 | 安装 0.5–1h；分析 **≈2h**（Scan.java 注释实测）、8G 堆 | 223,944 个函数的伪 C，无类型、无字段名、字符串多为乱码 | **不能**。IL2CPP 无 IL，只能伪 C；要人工翻译成 C# 语义 |
| B. 定向方法集（推荐） | 现成 capstone 脚本（已跑通） | **10–30 个方法 ≈ 0.5–1 人日**；复杂方法（OnHitDamageStage 这种 900 字节 + 虚调用）单条 0.5–2h | 带注释的汇编 + 你写的一句话公式，直接写进 aliases.json | 不需要还原 C#，只需要"这条公式" |
| C. 全量"提取"但只落方法名/签名 | 已有 script.json/dump.cs | 0（已完成） | 索引 | — |

混淆影响（GUPS/ACTk）：
- **符号层**：全量短名（`bov`/`bqd`/`bj`/`blg`），实测**未见控制流平坦化**（5 个样本都是干净的直线代码 + 虚调用 + 跳转表），故"读得懂"的成本主要在人工，不在破混淆。
- **字符串层**：字符串加密生效 —— `lea rip` 解出来的多是乱码（`str="[�"`），`disasm2.py` 的字符串解析基本失效；ScriptString 19,554 条多是密文。
- **数值层**：部分字段用 ACTk `ObscuredInt/Float/Double`（aliases.json 里 4 条 `.Decrypt` 已锚定），静态读常量时要注意它们不是明值。
- 结论：**全量反编译的边际收益极低**（95% 的代码与伤害口径无关，且都是伪 C + 短名）。

---

## 4. 替代路线现状

| 路线 | 现状 | 本轮实测 |
|---|---|---|
| a) SO 静态数据 | 25 张表齐全，已用于 calculator | 可用 |
| b) 运行时内存只读 | **已是成熟管线**：`tools/deskrawl_gui/core/memory_reader.py`（OpenProcess 0x0410 + ReadProcessMemory，硬约束只读）、`memory_import.py`（43KB，`import_snapshot()` 一次读 7 个面板字典 + buff 三字典 + 装备 12 槽 + 天赋/条件/换算 + 巅峰 + 符文）、`memory_offsets.json`（含每次补丁的重锚记录，当前 sha 与盘上 DLL 一致）、`dps_meter.py`（读训练假人 `TrainingDpsMeterUI.total` 累计伤害 + start/last 时间） | **本会话内无法验证**：DSH 沙箱下 Toolhelp 只枚举到 28 个进程、Deskrawl 不在其中；`OpenProcess(25160)` 返回 err=5。这是沙箱限制，不是游戏反调试（文档记录过 OpenProcess 全程畅通） |
| c) 游戏内实测 | 打 6–8 发看最小/最大 | 未做（需人肉） |
| d) bridge.mjs（原以为在读内存） | **误判更正**：`engine\bridge.mjs` 是 Desktop GUI ↔ 本地 JS 引擎（data.js/engine.js/affix.js）的 JSON-RPC 桥，**完全不碰游戏进程**，不能当取证手段 | 已读源码确认 |

关键补充：`dps_meter` 暴露了 `total`（long）+ `start_time`，理论上**轮询 total 做差分就能拿到每一发的伤害值**（含暴击/未暴击），这是 R01 ±10%、C05 暴击减免最省的路子，但必须在沙箱外（管理员或非受限进程）跑。

---

## 5. 九项未定论：最优取证路线（逐项判定）

| 编号 | 问题 | 最优路线 | 理由 | 预计成本 |
|---|---|---|---|---|
| C05 | 暴击减免 | **代码逆向（定向）** | 暴击乘区在 OnHitDamageStage，已定位到 `1.3` 系数的位置；减免是否作用在 crit 后再乘需读受击侧几行 | 2–4h |
| A02 | 三层减伤叠加顺序 | **代码逆向（定向）** ✅ 已有雏形 | 已看到 blg→×crit→blf→ApplyDamage(护甲/元素) 的调用顺序，差"每层是乘还是加" | 3–6h |
| A03 | 取整与保底 | **代码逆向** ✅ **已判死** | `cvttsd2si`（截断）+ `Math.Round`(银行家) + `max(1,·)` 保底，已贴证据 | 0（本轮完成） |
| R01 | ±10% 浮动 | **实测 6–8 发** 或 dps_meter 差分 | `Random.Range` 未落在伤害链上，代码侧还要再找 1–2h；实战采样更快且能直接给区间 | 0.5h 实测 / 2h 逆向 |
| D03 | DoT 叠层 | **代码逆向（TickDamage 已锚定）+ SO(StatusEffectData)** | `DamageOverTimeBehavior.TickDamage`@0x4bbff0 已知，再读叠层字段（ReapplyMode 0x1C 等） | 2–3h |
| G01 | 传奇参与度 | **SO（EquipmentEffect_* 表）** | 传奇效果在 SO 里已有 12 类 EquipmentEffect 数据；代码只用于验证触发条件 | 0（SO 直读） |
| A07 | 敌人护甲/魔抗 | **代码逆向（已得公式）** ✅ | `resist/(resist+level×50)`、level=max(1,·)、两种 StatType 8/9 | 0（本轮完成） |
| P03 | 巅峰加成 | **内存读取** | `memory_offsets.paragon` 已有 `static_fields+0x40 = Dictionary<StatType,int>` 锚点与 stride | 0.5h（沙箱外） |
| M02 | 仆从被动计面板 | **内存读取** | 面板 7 字典 + `StatusEffectController` 三字典可直接对比"有/无仆从"两次快照 | 1h（沙箱外） |

一句话：**代码逆向能一枪打掉的是 A03、A07（已完成）+ A02/C05/D03（定向 3 条，1–1.5 人日）；R01 实测最省；G01 用 SO；P03/M02 用内存。**

---

## 6. 建议

**不必要做全量提取。** 建议「定向方法集 + 已成熟的内存/实测路线」组合：

1. **不要**跑 Ghidra 全量（本机连 Ghidra/JDK 都没装；2h 分析 + 伪 C 223,944 函数，产出与口径无关的 95%）。
2. **要**把伤害链 12 个方法（aliases.json 里 Character.CalcDamage/ApplyDamage/ArmorCurve/OnHitDamageStage/ElementDamageMultiplier/SkillTypeDamageMultiplier/ConditionalCritChance/ConditionalDamagePool、DamageOverTimeBehavior.TickDamage、StatCap.Clamp/GetCap、Player.CalcDamage）用现成 capstone 脚本逐条反汇编 → 结论回写 aliases.json 的 `证据/证据等级` 字段（0.5–1 人日）。
3. 内存路线交给沙箱外的 GUI（管理员）跑 `import_snapshot()` 与 `read_dps_meter()`；**沙箱内不要试图读进程内存**（实测 OpenProcess err=5）。
4. 更新后重锚：已有 `rva_audit.py`（类+签名+Slot 重定位）+ `mem_probe.py`，补丁后 0.5 人日可复位。

---

## 7. 未完成 / 待续

- R01 ±10% 的代码位置未定位（float `Random.Range` 13 处均不在伤害链；需继续在 `Character`/`AbilityEffect` 里找 `1±0.1` 内联）。
- C05 的"暴击减免"是否在 `OnHitDamageStage` 的 1.3 之后仍有减免，未读完（函数 900+ 字节）。
- 内存路线在**本会话**无法实机验证（沙箱把 OpenProcess 挡成 err=5），需在沙箱外加管理员的普通 PowerShell 里复核。
- `dps_meter` 轮询差分方案未实跑。
