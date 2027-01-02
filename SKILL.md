---
name: deskrawl-damage-analyst
description: Deskrawl（桌面破坏神 / Deskrawl Idle ARPG）伤害与配装分析。当用户问某个技能打多少、为什么伤害低、装备/词条怎么选、天赋怎么点、仆从怎么带、符文与技能等级怎么算、宝石怎么镶、某件传奇值不值、来源冲突信谁、某未明项怎么实测，或需要跨构筑比较时使用。基于本仓库的计算器：四职业技能、天赋树、传奇装备、仆从、符文与套装、宝石、装备数值函数（任意装分×稀有度）。数据版本：2026-12-31 补丁（Steam buildid 27797180，SO 真源与程序集指纹见 VERSION）。
agent_created: true
---

# 破晓之眼 · Deskrawl Oracle · 协作技能

这个技能是**算数字 + 裁来源 + 给实测步骤**，不是查资料。每个结论都要能落到"哪个乘区、当前多少、所以收益多少"，并说明证据等级。

> **源 / 产物分工**：本文件是**仓库内的认知协议（源）**，只在仓库内维护。对外分发由 `node tools/build-skill.mjs` 生成 self-contained skill 包（`dist/skill/deskrawl-damage-analyst/`），内含 `SKILL.md` + `tools/` + `engine/` + `truth/` + `knowledge/`（按相对路径原样）；不打包 01/02、网页前端与生成器。SKILL 的仓库维护段与命令在生成时改写为包内路径，安装即用。**改口径只改源，再重跑生成脚本，不要手改产物副本**。

## 一、数据分层（唯一真源）

| 层 | 目录 / 文件 | 规则 |
| --- | --- | --- |
| 机制真源 | `truth/mechanics.json`（机制标量入口）、`truth/claims.json`（对账台账 + 证据等级）、`truth/unresolved.json`（未决项）、`truth/WIRING-GAPS.md`；地图/掉落/成长/敌人/技能周期/状态等真源见 `truth/` 目录 | 唯一可改的事实层；回答「这条可信到什么程度」先读 `truth/claims.json`，问「还有什么不知道」读 `truth/unresolved.json` |
| 数值数据 | `engine/data.js`（VERSION/MECHANICS/技能/天赋/传奇/仆从/敌人）、`engine/affix.js`（装备数值）、`engine/runes.js`（符文/套装）、`engine/minion-data.js`（仆从技能库） | 表数据（技能/传奇/仆从等）改这里并对拍 SO 真源；**机制标量**（caps/状态/等级/周期/浮动/巅峰）的唯一定义是 `truth/mechanics.json`，data.js 的 `GENERATED:mechanics` 块是其投影产物、勿手改（仓库内由 `flow build` 重灌） |
| 算法 | `engine/engine.js`、`engine/solver.js`、`engine/combo-solver.js`、`engine/store.js` | 机制变化才改，改动前后跑回归；`engine/bridge.mjs` 是 Node 侧桥：calc 等 JSON-RPC 入口 + 桌面端只读采集（存档/内存 → cfg），不实现算法 |
| 生成物 | `knowledge/*.md`、`dist/deskrawl-lab.html` | 由真源生成，**禁止手改** |
| 产品文档 | `README.md` | 面向使用者，不是给 AI 的规则 |

知识库生成链：`engine/data.js` + `truth/*.json` → `tools/build-kb.mjs` → `knowledge/` 五篇 md → `tools/build-skill.mjs` → `dist/skill/`。网页单文件由 `tools/build-standalone.mjs` 从 `web/` + `engine/` 独立生成，skill 包不含网页。`knowledge/05-evidence-gaps.md` 是从 `truth/claims.json` 生成的对账台账，回答「这条数值可信到什么程度」时先读它。

## 二、采信度与回答纪律

1. **证据等级**：只表示这条事实被哪类证据确认，不分高低——`反汇编`（指令 / 函数体 / RVA / 字段布局 / dump.cs、script.json 元数据）、`SO`（静态数据表字段直出）、`实测`（面板 / 木桩 / 读档读内存 / 实机归档），组合表示两类都有；口径与工程约束标「口径」。官方文案、社区资料、推断只作线索，不是证据；没有证据的写「未验证」并给出实测步骤。冲突时说明"取了谁、弃了谁、依据是什么"，用更精确的实测或补读指令裁决。
2. **只给当前口径**：已证伪或被推翻的写法不再作为答案，一律以 01/`truth/` 当前值为准（历史在 git log，不维护旧值清单）。
3. **未明项给选项卡**：先说当前口径与证据等级，再给"系统默认 / 另一口径 / 我实测过"三选一与可行实测步骤；用户一手实测覆盖系统默认。不静默采用默认值。
4. **过时即删除**：不留兼容分支、不写"旧值仍可选"。

## 三、当前有效真源结论（2026-12-31 补丁，Steam buildid 27797180）

### 已实证，直接用

| 项 | 值 | 证据 |
| --- | --- | --- |
| 版本口径 | 2026-12-31 补丁；游戏展示号沿用 1.2.0，内部补丁号未获官方证实 | Steam buildid 27797180；`VERSION.assemblySha256` 为程序集指纹，不把旧内部号当作新版 |
| 静电 | 每层 **10%**、最多 10 层、**只加闪电** | `StaticElectricity` pathid 64917：`AmplificationPercent.Base=0.10`、`FilterByDamageType=true`、`AffectedDamageType=3` |
| 易伤 | 固定 **×1.3** + VulnerableDamage 进条件池 | `VulnerableBehavior` pathid 64929；步骤8 `dmg=round(dmg×1.3)` |
| 脆裂 | 状态本身不增伤；**+5%/层来自传奇戒指** `LegendaryRing8CritDamage`，进**暴伤池** `crit=1+cc×(cd+0.05×层数)×(1−critDR)` | pathid 5184 `BonusCritDamage=0.05, ScaleByStatusStacks=true` |
| 闪电风暴 | 10 级 **217%**（Base 1.5 + 0.075/级） | `SorcererStrongAttack3` AttackScaling.value |
| 横扫 | 10 级 **97%**（Base 0.7 + 0.03/级） | `WarriorBasicAttack2` |
| 技能成长 | 10 级值 = `(Base+9×PerLevel)×100`；其他等级 = `pct+(等级−10)×perLevel`（线性）；可经符文推到 50+ | `技能、天赋与时序.md`「四职业与技能」；`truth/claims.json` `S09` |
| 武器白字 | stat20 进伤害基项；BaseDamage 全 0 | `Player.bjr` |
| 上限 | 暴击/闪避/蓝耗 85%、CDR 80%、减伤 90%；最终减伤66 无上限但敌人侧 0 处 | `StatCap.GetCap` |
| 装备 Roll | `(1+rarityMul)×ilvl×perLevel×rollFactor`，stat20 +5 | `ItemizationConfig`，与 affix.js 一致 |
| 宝石 | 6 家族×7 级；武器槽元素伤 10/15/20/25/35/50/70%（按家族元素）、护甲槽主属性/CDR/生命%/荆棘、饰品槽元素减伤；孔位武器3/胸甲2/护腿2/头戒链各1，L30 开放 | `GemData.json` 42 条 |
| 仆从被动成长 | `Value(L)=Base+PerLevel×(L−1)`；83 个被动 PerLevel≠0，多数 ratio 0.10 | `SlaveData.json` Passives.Modifier.Value |
| 仆从主动技能 | 16 只有 Abilities，Effects 未展开倍率，**不计 DPS**，只作机制标注 | `minion-data.js` |
| 仆从装备 | **独立单槽**，不分部位、没有主/副词条之分；**4 档：稀有 / 传奇 / 远古传奇 / 黑雾**（无普通/优秀/神圣）。稀有 **2 条**、传奇 **3 条**（已用户实测）；远古传奇 / 黑雾各 3 条、满掷 1.15（黑雾未揭示只有固有词条） | `truth/rarity.json` `minionGear`；`仆从.md`「仆从装备」 |
| 仆从解锁 | 仆从装备 **5 星**、协同被动槽 **10 星**，只看训练星级；**传奇缰绳 +5 级只加技能/被动数值，不解锁任何槽位** | 用户游戏内实测（2026-11-30 纠正） |

### 结构已核实（不改引擎）

- 全伤与元素伤**加算**同一乘区，无独立分支。
- `ab.type` 单分类：134/134 技能全单标签，与 33/34/61 独立加算等价。
- DoT 引擎已有 `dotTick`（62 同池 + 条件池 + 暴击）。
- 三层聚合 `Type:2` 真实 12 个全在攻速/移速/武器伤害，伤害关键属性 0 → 仅清算锤单独接入，其余不接。
- 最终减伤66 对输出 DPS 零影响，默认 0。

### 已定论（不再作为未决项讨论）

**静电 × 易伤 = 相乘**：两者分属 `DamageAmplificationBehavior` 与 `VulnerableBehavior` 两种不同 Behavior，各自独立成区。引擎默认即此，`--taken-mode additive` 仅作敏感性对照。

**静电每层 10%、层内线性加算**：`AmplificationPercent=0.10`、`MaxStacks=10`、只加闪电。层内是 `1 + 0.10×层数`（不是 `1.1^层数`）；跨通道与易伤相乘。

**面板「暴击伤害 150%」是裸加成，不是总倍率**：裸角色面板 150% 就是状态值 5 的 1.5，语义是「额外 +150%」，暴击倍率 = `1 + cd/100` = **×2.5**，期望 = `1 + 暴率 × cd/100 × (1 − 目标暴伤减免)`。`agg.cd` 存面板裸值（`BASE_GEAR.cd = 150`）。

证据两路独立且结论一致：33 级怒拳 7 级实测（非暴击 77–93、暴击 191–232，比值 **2.49**，落在 ×U(0.9,1.1) 内）；反汇编链（stat5 取 `boh` 聚合终值、构造器播种 f32 1.5、`c$vn` 在 `addsd 1.0` 后才乘）。详见 `truth/claims.json` 与 `伤害、承伤与状态.md`「单跳公式与十个乘区」。实现点：`engine.js` 的 `critTotal` / `critExpected`。

### 武器面板 DPS / 速度与白字（2026-12-11 定论）

**面板 DPS = 白字 × 速度**：三把武器实卡复核（64×0.97=62.1、94×1.15=108.1、150×0.83=124.5）全部吻合；`affix.js` 的派生公式与此一致。
- **速度是每秒出手次数**：`PlayerAbilityController$$bhd` RVA `0x4D7A00` 对普攻直接 `1.0 / Player$$fwo(0x556D40)`，`fwo` = 武器速度 ×(1+攻速加成%)，无 `max(CD, 1/aps)`、不吃 CDR（claims S14）。引擎 `interval = 1/((1+AS/100)×speed)` 与此一致。
- **面板速度只保留一位小数**（0.97→1.0、1.15→1.1、0.83→0.8），反推白字时不要用面板速度。
- 白字（stat20）进单跳基项；面板「攻击力」是另一套展示评分（claims S18 / `属性与面板.md`「面板“攻击力”是展示评分」），不是 DPS。

## 四、两条口径绝不混用（用户 2026-11-30 重申为最高优先级红线）

| 口径 | 用在哪 | 状态处理 | 用户确认 |
| --- | --- | --- | --- |
| 单跳伤害 | "这一发/这一段打多少" | **禁止乘任何覆盖率**。所有对敌状态（易伤/健康/受伤/减速/定身/远距/精英）、所有状态层数（静电/脆裂）、暴击与否，一律取命中瞬间 0/1，且**必须由用户逐个确认** | 必须主动提问确认；不得静默用默认全开 |
| 周期期望 / 秒伤 | "这套构筑打这个场景平均每秒多少" | 基于对敌模型与场景，周期覆盖率由 `simulate`/`stateTimeline` 自动逐帧判定（易伤/健康/受伤/减速/定身/远距/静电层数/脆裂层数…全部同样处理），不是只处理易伤 | 自动判定，界面只读展示口径与场景摘要；不再手填覆盖率 |

- 单跳口径：`--hit` 走 `makeStateView(..., {mode:'instant'})`；不带 `--states` 时按全开上限参照并显式告警。**回答前必须向用户逐项确认状态与暴击判定**，未确认不得直接给数（完整流程见本节末）。
- 周期口径：`simulate` 按场景与对敌假设逐帧推进，覆盖率由 `simulate`/`stateTimeline` 自动判定；前端只读展示口径与场景摘要，不再手填覆盖率（旧导出里的 `*Uptime` 字段只作兼容输入）。`simulate` 返回 `vulnUptimeActual`（技能轴实际打出的易伤时间占比）与 `vulnUptimeModel`（模型假设值）供校准；`vulnUptimeActual` **仅供诊断，不参与伤害计算**，周期侧易伤恒取模型值。
- 不说"45% 易伤覆盖 = 这发吃 45% 易伤"，也不说"这发暴击所以秒伤翻倍"。
- **措辞随口径走**：已逐项确认的瞬时值叫「这一发 / 单跳伤害」、暴击乘区叫「这一发暴击 / 这一发未暴击」；未确认（全开上限参照）或周期口径才叫「暴击期望 / 单跳期望」。禁止用一个"期望"标签描述已经按 0/1 结算的乘区——那会让用户误以为又乘了覆盖率。
- **分段伤害**：多段技能各段独立跳字，元素乘区按各段自身元素分开算；`hitZones.parts[].zones` 逐段完整乘区链，`--hit` 文本面板逐段打印。**禁止把同目标双元素与周围溅射混为一个字段**：`extraElement`=同目标副元素（无条件生效、各元素独立乘区），`splash`=周围溅射（主目标不吃）。
- **引导技能 / 技能轴（P2）**：`resolveHits(ab)` 纯函数从 `channel.dur/interval` 推导段数，不写回 data 对象（旧 `findAb._prep` 副作用已移除）。`simulate` 不再在施法瞬间一次性结算 N 跳，而是把每跳按 `channel.interval` 排入时间轴、在各自时刻以 `dealMultiHit(oneHit)` 结算，**首跳落在施法瞬间第 0 秒**；事件 `kind:'channelTick'` 逐跳入轴，前端施放节奏图底部浅点绘制，`channelTickCount` 暴露为诊断值。
  - **易伤**：施法瞬间快照一次、整次施法所有跳共享该值（用户拍板「整次施法判定一次」，不是逐跳）。
  - **静电**：闪电且点出静电充能时，层数按跳序号 `min(max, 起始层+i)` 独立递增（用户拍板「叠静电独立」）；当前 4 个引导技能均物理/冰霜，此机制对现有 DPS 基线零影响。
  - **暴击**：周期期望模型下「每跳独立判暴击」的期望＝逐跳都乘暴击期望，数学等价且可复现，不引入随机数；单跳口径的 0/1 由 `--crit` 用户确认，两口径绝不混用。逐跳独立判定的实现点为 `doHit` 的 `opts.overrides`（可临时覆盖静电层数/暴击判定），结算后还原，不污染后续跳。
  - **回归证据**：改动前后 `baseline.mjs --compare` diffs=0（DPS/伤害构成/单跳/多目标全不变），`--check` 输出 PASS（数值看输出）。这是纯技能轴精度提升，不改变任何总量口径。
- **多目标与多段**：`spread:true`=分布型（闪电风暴 3 下随机分布，对单集中 3 下、对多分散到不同目标，总伤害不随目标数放大）；默认=每目标型（AOE 每目标各吃满 hits）。禁止把"多目标"存成 `hits` 造成双计数。飞刀连击/奥术箭雨是否属分布型**待实测**，暂保持默认。
- **状态唯一来源**：`engine.js` 的 `makeStateView(raw, {mode})` 生成 `ctx._state`，`stateWeight` / `critChance` / `critDamage` / `takenMultiplier` / `vsMultiplier` 全部只读它，不再散读 `cfg.*Uptime`。`instant`=用户逐项确认的 0/1（含 `critHit` 暴击判定），`coverage`=对敌模型简化覆盖率。外部调用旧格式 ctx 会懒构造 coverage 视图兜底。
- **回归纪律**：改引擎前后跑 `node tools/baseline.mjs --compare truth/baseline-before.json`，逐项确认 diff 均在预期内。
- **符文套装无简化模式**（用户 2026-11-30 拍板："每个符文都有属性的"）：符文套装效果**只能**由逐槽符文统计得出——每枚符文的自身属性（str/dex/cd/元素伤/技能等级授予）由 `applyRunes` 注入，同套装件数触发 2/4/6 件效果。**禁止**用"选套装 + 件数"直接套效果的旧简化模式（`data.js` 的 `c.sets` / `cfg.setId`+`cfg.setCount`），它丢弃每件符文属性、系统性低估套装构筑。引擎已删除该分支，`cfg()` 的 `setId/setCount` 恒不进入计算；它们只作为旧存档字段由 `store.js` 的 `legacySetToRuneSlots()` 自动迁移为真源符文槽。前端只有「符文六槽」一个入口。新增/调整示例构筑或最优解模板时，套装一律写 `Store.legacySetToRuneSlots(旧套装名, 件数)` 得到的真源符文 id，不得再填 setId/setCount。
- **装备按 12 件逐件台账，面板是加算不是覆盖**（用户 2026-11-30 拍板）：`cfg.gear` 只表示**装备之外**的面板（基础暴伤 150%、暴击率 5% + 天赋/符文/增益），`cfg.gearBuild` 才是 12 件装备；`affix.buildGear` 先注入面板再叠加逐件词条，**禁止**把游戏内面板总值直接填进 `cfg.gear` 再叠装备（会重复计算）。元素伤/类型伤/条件伤必须走 `eleBonus/typeBonus/vsBonus` 三张映射，禁止退回单一下拉框或互斥语义。
  - 装备稀有度与词条数全部以 `truth/rarity.json` 为准：玩家装备 8 档（普通 1+0、优秀 2+0、稀有 3+1、传奇 4+1、远古传奇/黑雾满掷 1.15、神圣/远古神圣走固定词条表）；仆从装备 4 档（稀有 2 条，传奇/远古传奇/黑雾各 3 条）。详见 `装备与成长.md` 与 `仆从.md`。
  - 部位顺序与词条池以 `affix.js` 的 `SLOT_ORDER_FULL` / `SLOT_POOLS` 为准；神器级固定表单件可覆盖公式（`DIVINE_FIXED`），但只有该部位存在固定表时才能选神圣。
  - 戒指两枚共用 affix slot 7 但必须是两个独立 `key`（`ring1`/`ring2`），披风 slot 11 无词条纯外观；仆从装备只在仆从页配置。
  - 装备对比必须"在当前 12 件上只替换一件"，禁止用它整build替换后与当前构筑比较（会把差异放大成整套换装）。
- **部位自带主词条与随机词缀是两套东西**（用户 2026-11-30 提出）：武器自带 伤害/速度/DPS（**速度和 DPS 不参与单跳伤害计算**），防具自带 护甲（护甲转荆棘类传奇会读它）；项链/戒指/披风没有。真源没有给基准值（唯一锚点：神圣头盔 840 护甲 @ 850 装分），所以模型里 `gearBuild.slots[].base` 未填就不参与、界面标「待实测」允许手填/按装分推算。神圣固定表已自带护甲，**不读 base**。「主词条」一词只许指这套部位自带属性；那 4+1 条一律叫「随机词缀」。**注意**：面板 DPS = 伤害×速度已由三把武器实卡复核（见上文），但它是展示值、不是单跳伤害。
- **传奇是装备的身份，不是一个开关**（用户 2026-11-30 拍板："装备的数值跟特效是不可分割的，穿了就有数值有特效，没穿就没数值没特效，别分离"）：传奇 id 必须存在 `gearBuild.slots[].leg` 上，穿上这件装备才同时获得它的词条数值与特效；`legendaries` 数组只是 `legsFromGearBuild()` 派生出来的只读视图（引擎/CLI/分享码仍按数组读）。**禁止**再出现独立的"传奇特效"多选面板或任何能绕过装备直接写 `legendaries` 的入口——那会让"有特效但没穿"和"穿了但没特效"两种非法状态成为可能。`eqSyncLegs()` 是唯一同步点（`recomputeAll` 开头必调），`store.normalize()` 负责旧档迁移（旧 `lg` 数组按部位落到对应件）与清洗（部位/职业不符、同部位超上限、同 id 重复一律清空）。神圣与披风没有传奇身份。
- **前端交互与信息架构的硬规矩**（一件事一个落点 / 选项带代价 / 主路径零重算 / 统一选择器 / 装备页三视图）是**改代码的人的规范**，写在项目手册 02，不进 skill 包（装了 skill 的用户用不上）。本节只保留与数值口径有关的部分。

### 单跳状态确认流程（强制：先问后算）

凡用户问「这一发 / 单跳 / 每段 / 打多少 / 倍率」，**先提问、后计算**，不得静默给数：

1. **提问**（把这段发给用户，请逐项答是/否）：
   > 这一发命中瞬间，目标是否处于：易伤(×1.3)、精英/Boss、健康段、受伤段、减速、定身、远处、流血、中毒、燃烧？
   > 静电层数 __ / 脆裂层数 __ / 这一发是否暴击（暴击 / 未暴击 / 不判定用期望）？
   > 若懒得逐项，可说「按上限全开」，我会明确标注那是上限参照、不是实战值。
2. **换算成命令**：用户答「是」的项拼进 `--states`（别名见 `--help`）；静电 `--electro N`、脆裂 `--brittle N`、暴击 `--crit yes|no`。例（仅易伤+精英、静电 8 层、这一发暴击）：
   `node tools/calc.mjs --class sorcerer --hit s_storm --states vuln,elite --electro 8 --crit yes`
3. **校验**：JSON 的 `statesConfirmed` 必须为 `true`，`statesOn` / `critHit` 与用户答复一致。若为 `false`（未带 `--states`），工具输出会写「⚠ 未逐项确认状态——按全开上限参照」——**此时不得把数值当成实战单跳回答**。
4. **回答**：先复述确认结果（如「按你确认：易伤✓、精英✓、其余✗、这发暴击」），再给数值与逐段乘区。

周期 DPS 不走此流程：覆盖率由 `simulate`/`stateTimeline` 自动逐帧判定，但必须在回答里写明所用的对敌模型与场景假设。`--hit-coverage` 是敏感性对照，**不是单跳口径**；禁止拿场景覆盖率代入 `--hit`。

## 五、算数优先用工具

在**仓库根**（安装后的 skill 包内为包根）执行（工具在 `tools/`、数据在 `engine/`、真源在 `truth/`，命令已按相对路径写好）：

```bash
node tools/calc.mjs --class sorcerer --element lightning --enemy boss --diff 6   # 秒伤+伤害构成
node tools/calc.mjs --class warrior --hit w_flame --states vuln,elite --crit no   # 单跳逐乘区（先问用户确认状态！）
node tools/calc.mjs --gear 840,legendary                                          # 装分×稀有度数值
node tools/calc.mjs --class warrior --skill-level w_val:20                       # 技能等级倍率
node tools/calc.mjs --class warrior --runes RareRune_WarriorBasicAttack:6        # 符文加成
node tools/calc.mjs --class warrior --affix weapon                               # 词条边际 Top8
node tools/calc.mjs --class monk --json                                           # 机器可读
node tools/calc.mjs --check                                                       # 自洽校验（必须 PASS）
node tools/baseline.mjs --compare truth/baseline-before.json       # 改动前后 DPS/乘区回归（diff 需逐项确认）
python3 tools/cross_validate.py                                                   # 双引擎乘区交叉校验（缺 deskrawl_calc 依赖时跳过）
```

`--help` 看全部参数。`--check` PASS 是回答数值问题的前置条件。

## 六、能力边界

**能算**：周期秒伤与单跳逐乘区；任意装分×稀有度（职业掩码、部位池、Divine/黑雾/远古）；12 件逐件词条台账（每件独立稀有度/装分/掷骰）；宝石镶嵌与 `solveGems` 最优求解；技能留空与 50+ 等级外推；符文六槽独立配置与 2/4/6 套装统计；仆从三层养成与协同被动槽；静电双口径；词条边际；天赋自动规划（**基线而非全局最优**）；`ComboSolver` 组合最优（锁定任意系统、交替坐标上升的**近似**）。

**不能当事实**：充能之戒 K、11–20 级技能实测倍率、符文 2–5 级游戏内数值、DoT/荆棘暴击完整链路、闪避/格挡/护盾完整链、**严格全局最优解**。这些要给选项卡和实测步骤，不得脑补。

## 七、改动纪律（每次必做）

改任何真源或前端代码后，按顺序：

```bash
# 从仓库根目录（安装后的 skill 包内为包根）执行：命令已按相对路径写好（tools/）
node tools/flow.mjs build       # 重建 knowledge/ 与 dist/ 单文件（漏掉 → 网页与玩家拿到旧数据）
node tools/calc.mjs --check     # 自洽校验
node tools/flow.mjs ship        # 生成物与 HEAD 逐字节比对（替代 git diff --exit-code）
```

高风险改动（`engine.js` 的 `simulate`/`aggregate`、`rankAffixes` 与 `gearBuild` 的交互、引导技能 `resolveHits` 的逐跳时序、求解器评分口径）前后必须做 DPS 与循环回归比对。变更历史由 git commit 承载，不维护 CHANGELOG。
