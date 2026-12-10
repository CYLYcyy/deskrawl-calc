# 算法对账总表（算法 vs 游戏事实）

> 这份文件由 `node deskrawl-damage-lab/agent/tools/reconcile.mjs --write` 生成，**不要手改**。
> 真相源是 `deskrawl-damage-lab/agent/truth/claims.json`；改判定请改那个 JSON 再重跑。

最后核对：2026-12-10　|　共 73 条：✅ 一致 64　⚠️ 冲突 1　❌ 缺口 5　❔ 未验证 3

**证据等级**：官方 > 逆向 SO 直出 > 社区数据库 > 推断 > 未验证。标「推断」的数字可能对，但不要对外当结论。

「引擎探针」一列是脚本真跑一遍引擎读出来的值；**✗ 表示代码已经和这条记录不一致**（要么代码退化了，要么记录过期了）。

| # | 环节 | 结论 | 落点（规则在哪实现） | 我们怎么算 | 游戏事实 | 证据 | 状态 | 探针 | 实际值 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Z01 | 乘区骨架 | 十个乘区连乘：base × ability × attr × element × crit × vs × type × abilityMod × taken × mitigation | deskrawl-damage-lab/engine.js hitZones() | engine.js hitZones/zoneSet 按此顺序连乘 | 官方文档 04 §3 逐步表同结构 | 逆向SO | ✅ | ✓ | base>ability>attr>element>crit>vs>type>abilityMod>taken>mitigation |
| Z02 | 乘区骨架 | 全伤 INC 与元素 INC 同池加算（不独立成区） | deskrawl-damage-lab/engine.js eleMultOf() | element 区 = 1 + all + ele | 用户 2026-11-21 裁决（旧仓库 game-mechanics.md:52） | 官方 | ✅ | ✓ | additive |
| Z03 | 乘区骨架 | 普攻/强力/特殊三类技能 INC 各自独立成区（不相乘、不合并） | deskrawl-damage-lab/engine.js zoneSet() 的 type 段 | type 区只取当前技能所属类型 | 逆向文档 04 §3 + 社区 | 逆向SO | ✅ | ✓ | separate |
| C01 | 主属性 | 主属性乘区 = 1 + 主属性/100 | deskrawl-damage-lab/engine.js attrOf() | engine.js attrOf 同式 | deskrawl.tools/stats + 逆向 04 | 社区 | ✅ | ✓ | 7.16 |
| C02 | 暴击 | 面板「暴击伤害」是裸加成：150% = 额外 +150%，实际倍率 = 1 + cd/100 = ×2.5（不是 ×1.5） | deskrawl-damage-lab/engine.js BASE_GEAR.cd / deskrawl-damage-lab/engine.js hitZones() 暴击段 | agg.cd 存面板裸值（BASE_GEAR.cd = 150），critTotal = 1 + max(0, cd/100) × (1 − critDR) | 2026-12-11 复测：33 级仅怒拳7级(98%)打训练假人，非暴击 77–93 / 暴击 191–232 → 比值 2.49；反汇编 7 条独立链同结论（stat5 取 boh 聚合终值、ctor 播种 1.5 无归一、c$vn 在 0x4A033E addsd 1.0） | 逆向SO | ✅ | ✓ | [2.5] |
| C03 | 暴击 | 暴击率上限 85% | deskrawl-damage-lab/engine.js critChance() + deskrawl-damage-lab/data.js MECHANICS.caps.cc | critChance 里 Math.min(caps.cc, …) | 逆向文档 08 §13.3 逐项给 0.85 | 逆向SO | ✅ | ✓ | 85 |
| C04 | 暴击 | CDR / 减伤 / 蓝耗 / 闪避上限：80 / 90 / 85 / 85 | deskrawl-damage-lab/data.js MECHANICS.caps | caps.cdr/dr/costRed/dodge | 逆向 08 §13.3（补丁后数值级） | 逆向SO | ✅ | ✓ | 80/90/85/85 |
| C05 | 暴击 | 直击的暴击段是否吃「目标暴伤减免」 | deskrawl-damage-lab/engine.js hitZones() 的 crit 段（只乘 1-critDR） | 吃。暴击段 = 1 + 暴伤×(1−目标暴伤减免)；裸装暴伤 150%、critDR 0.2 时暴击那一发 = 不减免的 0.88（被削掉的是 +150% 加成里的 20%） | 官方文档 04:177-184 直击段无此步，04:287 只对 DoT 写 | 逆向SO | ⚠️ | ✓ | 0.880 |
| V01 | 状态/易伤 | 易伤内置 +30%，对所有组分、按覆盖率计入独立乘区 | deskrawl-damage-lab/engine.js takenMultiplier() + zoneSet() 的 taken 段 | takenMultiplier 里 vuln = 30% × vulnerable | 30%；独立乘区（用户 2026-11-21 裁决） | 官方 | ✅ | ✓ | 30 |
| V02 | 状态/易伤 | 易伤持续 3 秒 | deskrawl-damage-lab/data.js MECHANICS.status.vulnerable.dur | MECHANICS.status.vulnerable.dur = 3 | 逆向 SO：Vulnerable MaxStacks=1 / Duration 3 / Stackable=false | 逆向SO | ✅ | ✓ | 3 |
| V03 | 状态/易伤 | 「易伤 × 静电」是相乘，不是同池加算 | deskrawl-damage-lab/engine.js takenMultiplier() | 默认相乘：(1+vuln)×(1+elec)×(1+brittle)；additive 可一键切换 | 用户 2026-11-21 木桩实测裁决（各归独立乘区）+ 两种不同 Behavior | 官方 | ✅ | ✓ | multiplicative |
| E01 | 状态/静电 | 静电每层 +10%（仅闪电），最多 10 层，持续 4 秒 | deskrawl-damage-lab/data.js MECHANICS.status.electrostatic + deskrawl-damage-lab/engine.js takenMultiplier() | MECHANICS.status.electrostatic.perStack = 10 / max 10 / dur 4 | 逆向 SO：StaticElectricity AmplificationPercent = 0.10000000149011612，MaxStacks 10，Duration 4 | 逆向SO | ✅ | ✓ | 10/10 |
| B01 | 状态/脆裂 | 脆裂本身无伤害行为；+5%/层来自传奇戒指，进暴伤池 | deskrawl-damage-lab/data.js perStackCD | brittle.perStackCD = 5，默认 brittleZone='crit' | 状态表 Brittle（pathid 66329）本身无 DamageOverTimeBehavior；+5%/层来自传奇戒指 LegendaryRing8CritDamage（pathid 5184）；官方文案 abilities_zh.json → "Brittle.Desc": "每层使受到的暴击伤害提高5%" | 官方 | ✅ | ✓ | 5/100 |
| A01 | 减伤 | 护甲/魔抗减免 = R / (R + 50 × max(1, 攻击方等级)) | deskrawl-damage-lab/engine.js mitigation() | mitigation() 用 ctx.attackerLevel 作分母等级 | 逆向文档 04 §6.2.4 | 逆向SO | ✅ | ✓ | 70 |
| A02 | 减伤 | 元素减伤 / 全局减伤 / 最终减伤 66（这三层减伤） | deskrawl-damage-lab/engine.js mitigation()（只做护甲/魔抗，三层减伤未建模） | 【未建模】engine.js 算了 takenDR 但无人读取；对敌模型的护甲与魔抗默认 0，所以单跳实际等于「怪身上没有减免」 | 逆向 08 里三段独立减伤（元素/全局/最终），但 Enemy.json 的 34 个字段里没有任何减伤/抗性/护甲字段，没有承载点 | 逆向SO | ❌ | ✓ | 1.0000 / takenDR=0 |
| A03 | 减伤 | 最终伤害截断（整数）+ 最低伤害保底 1 | deskrawl-damage-lab/engine.js hitZones() 收尾（无 trunc、无保底 1） | 【未建模】不 trunc、无保底 | 逆向 08 §14.3：保底 1（旧文档写 0，补丁后改 1） | 逆向SO | ❌ | ✓ | 未截断 |
| R01 | 随机浮动 | 直伤有 ±10% 随机浮动，DoT 没有 | deskrawl-damage-lab/engine.js hitZones()（无随机项） | MECHANICS.spread = 0.9~1.1，但只是展示用常量，全库无 Math.random | 逆向 SO + 实测飘字范围 | 逆向SO | ❔ | ✓ | 0.9/1.1 |
| D01 | DoT | 流血/灼烧/猎人毒都不暴击；乌鸦攻击（CrowAttack）可暴击 | deskrawl-damage-lab/engine.js dotTick() 的 canCrit 分支 | data.js 每个 dot 带 canCrit；只有 CanCrit=true 的才暴击 | 逆向 SO：Bleeding/Burn/HunterPoison CanCrit=false，CrowAttack=true | 逆向SO | ✅ | ✓ | false |
| D02 | DoT | DoT 每跳 = 基础 × (Final(62) + 元素乘区)，62 与元素同池加算；技能类型乘区不参与 DoT | deskrawl-damage-lab/engine.js dotTick() | dotTick 里 1 + (ele + all + dot)/100 | 逆向文档 04:259-300 | 逆向SO | ✅ | ✓ | 3.000 |
| D03 | DoT | DoT 叠层 = min(MaxStacks, 施放频率 × 持续)，稳态累加 | deskrawl-damage-lab/engine.js dotTick() 的 stacks | 【未建模】固定 stacks 刷新同一层 | 逆向文档 04 的稳态公式 | 逆向SO | ❌ | ✓ | 3.000 |
| D04 | DoT | 猎人三种毒的倍率与层数：毒箭 300%×1、剧毒弹 300%×2、毒陷阱 300%×3，持续 6 秒、每 2 秒一跳 | deskrawl-damage-lab/data.js CLASSES[].specials/strongs 的 dot 字段 | h_poison/h_venom/h_trap 的 dot.pct = 300 / dur 6 / stacks 1-2-3 | 逆向 SO：HunterPoison DamagePerTick 1.0 × 6 跳 = 600%？；ApplyStatusEffect Stacks 1/2/3 | 逆向SO | ✅ | ✓ | 300/300/300 |
| S01 | 技能 | 闪电风暴 10 级 = 217% | deskrawl-damage-lab/data.js CLASSES.sorcerer.strongs s_storm.pct | s_storm.pct = 217 | 用户 2026-11-30 技能面板实测 217%（旧仓库 2026-11-21 记录为 218%，面板四舍五入口径差） | 官方 | ✅ | ✓ | 217 |
| S02 | 技能 | 闪电风暴的元素伤与全伤同池加算，没有「元素×全伤」特例（与其它闪电技能同一口径） | deskrawl-damage-lab/engine.js simulate() 的闪电风暴特例 | hitZones 走统一元素乘区；实测 ele+100%/all+100% → 总伤 ×1.500（加算），与电弧完全一致 | 逆向 docs/04 §6.2.2 元素乘区（Stat 65 全伤与 23-28 元素同池加算） | 推断 | ✅ | ✓ | 1.500 / 1.500 |
| S03 | 技能 | 44 个技能的倍率来自真源 | deskrawl-damage-lab/agent/tools/ability-pct.mjs KNOWN | data.js 每个技能的 pct（主段每段倍率） | AbilityData → 该能力自己的 _managedRefs 里的 DamageEffect.AttackScaling；(Base + 9 × PerLevel) × 100，43 条全部一致（<1%） | 逆向SO | ✅ | ✓ | 132 |
| S04 | 技能 | 法师四模态普攻 10 级倍率（火球 / 冰片 / 电击 / 烈焰闪电） | deskrawl-damage-lab/agent/truth/ability-pct.json SorcererBasicAttack | data.js 法师普攻 102 / 170 / 92 / 88 | AbilityData 自己的 _managedRefs → DamageEffect：SorcererBasicAttack1 102%、Attack2 170%、Attack3 92.5%、Attack4 87.5 火 + 78 雷 | 逆向SO | ✅ | ✓ | fireball:102,ice:170,electro:92,flamelight:88 |
| S05 | 技能 | 多段命中的每一段独立吃乘区，AOE 按目标数放大但总伤害不随目标数放大（风暴） | deskrawl-damage-lab/engine.js resolveHits() + hitZones() | hitZones 按 hits 分摊；风暴 3 下随机分布 | 用户 2026-11-30 实测裁定风暴总伤害不随目标数放大 | 官方 | ✅ | ✓ | 3 |
| G01 | 知识库覆盖 | 传奇 75 件的参与度 | deskrawl-damage-lab/data.js LEGENDARIES[].fx | 54 参与计算 / 21 文案级 / 0 死数据；其中 7 件文案里有伤害机制但未接线 —— 见 agent/truth/WIRING-GAPS.md 的逐件规格：3 件技能身份已实名确认（烬心束带→w_flame、雷印手套→m_orbs、碎霜护手→s_nova），其中 2 件按机制对单跳本无影响（只在命中后挂 debuff），真正给这一发加伤害的只有烬心束带；另 3 件卡在输入通道（终斩印戒的技能 id 64251 在 1.0.5 AbilityData 里不存在、无尽流之器要真气层数、噬魂肩甲要近敌数）。 | coverage.mjs 每次重跑都会重算；技能身份用官方中文 abilities_zh.json 交叉确认 | 逆向SO | ❌ | ✓ | 75 / 54 |
| G02 | 知识库覆盖 | 符文 241 枚 / 套装 20 套 | deskrawl-damage-lab/runes.js RUNES / SETS | runes.js 全量建模，套装由六槽统计 2/4/6 触发 | 逆向 SO 计数一致 | 逆向SO | ✅ | ✓ | 241 / 20 |
| G03 | 知识库覆盖 | 天赋四职业各 9 层 40/41 节点，未接线节点是否都不影响伤害 | deskrawl-damage-lab/data.js CLASSES[].talents | 未接线的都带 {def:1}（生存/资源向） | 逆向 162 条天赋映射已全量落定 | 逆向SO | ✅ | ✓ | 9,9,9,9 / 40,41,40,41 |
| E02 | 敌方 | 精英血量 = 小怪 × 3（165,000 = 55,000 × 3） | deskrawl-damage-lab/data.js ENEMIES.elite | ENEMIES.elite.hp = 165000 | 逆向 SO：EliteHealthMultiplier = 3.0 | 逆向SO | ✅ | ✓ | 3 |
| E03 | 敌方 | 世界首领血量基数 = 150,000；Lv70 系数 447.85；普通难度系数 南瓜王 0.5 / 利维坦 0.55 | deskrawl-damage-lab/data.js world_leviathan | ENEMIES.world.hp = 33,588,750、ENEMIES.world_leviathan.hp = 36,947,625 | Enemy.json pid67472（WorldBossLeviathan* 技能）BaseMaxHealth = 150,000、pid67518（WorldBossPumpkinThrow）BaseMaxHealth = 150,000 —— SO 直出；系数 447.85 由 E04 秘境 18M = 40,000 × 447.85 独立锚定 | 逆向SO | ✅ | ✓ | 33588750 |
| E04 | 敌方 | 秘境 18M 与 Lv70 系数吻合 | deskrawl-damage-lab/data.js ENEMIES.rift | ENEMIES.rift.hp = 18000000 | 40,000 × 447.85 ≈ 17.9M | 逆向SO | ✅ | ✓ | 18000000 |
| P01 | 药水附魔 | 1.2.0 附魔 3 种 + 药剂 11 种，进计算的是 11 条 | deskrawl-damage-lab/data.js CONSUMABLES + deskrawl-damage-lab/engine.js consumablesToMods() | CONSUMABLES 14 条，11 条进计算 | 逆向 SO：ItemData Type=2 & BuffCategory=1 共 14 条 | 逆向SO | ✅ | ✓ | 14 |
| P02 | 药水附魔 | 附魔「狩猎」= 对精英 +70%（不是全伤） | deskrawl-damage-lab/data.js CONSUMABLES（狩猎 → Stat 32） | ench_hunt → vs.elite 70 | 逆向 SO：Stat 32（DamageVsElite）× 0.7 | 逆向SO | ✅ | ✓ | 70 |
| M01 | 桌面端 | 执行层的数字必须来自引擎，UI 不许有公式 | src/Desktop/DeskrawlLab.App/Views/RunesView.xaml.cs StatLine（已改为读引擎） | 单跳/全技能/装备/天赋/符文都走 bridge → engine；符文页原来在 UI 里重算 base+per 与技能等级，已改为读 bridge 的 runeDelta（引擎算两遍相减），公式已从 C# 删除 | 项目手册 02 桌面端工程约束 | 推断 | ✅ |  |  |
| M02 | 仆从 | 仆从被动是否计入面板主属性 | deskrawl-damage-lab/engine.js 面板聚合 | 引擎按「不重复计入」处理：仆从被动不叠进面板主属性 | 未验证：同一套装备带 / 不带仆从各看一次面板主属性，带 +5 缰绳再测一次 | 推断 | ❔ |  |  |
| Z04 | 乘区骨架 | 带直接倍率的技能全部有等级成长（perLevel 是数字），不存在「只有 10 级值、加点不涨」的死技能 | deskrawl-damage-lab/data.js CLASSES[].basics/strongs/specials 的 perLevel | data.js 里每个 pct>0 的技能都写了 perLevel | 逆向 docs/04：技能倍率随等级线性，10 级为面板基准 | 逆向SO | ✅ | ✓ | 44/0 |
| W01 | 武器 | 武器伤害是三态字段：null/0 = 未填（按 面板DPS÷速度 兜底），>0 = 确定白字 | deskrawl-damage-lab/engine.js resolveGear() + wdOf() + deskrawl-damage-lab/engine.js BASE_GEAR.weaponDamage | engine.js 里 weaponDamage>0 才用，否则 dps/max(0.2,speed) | 项目手册 01/03 已定：0 必须当未填清成 null，否则整站 DPS 归零 | 推断 | ✅ | ✓ | 200/200/268 |
| C06 | 主属性 | 主属性按职业取：战士力量 / 法师智力 / 猎人敏捷 / 武僧敏捷 | deskrawl-damage-lab/engine.js attrOf() | D.CLASSES[k].stat 单向决定 attrOf 读哪个池 | 官方职业页 + 存档 AllocatedTalents 交叉验证 | 官方 | ✅ | ✓ | str,int,dex,dex |
| R02 | 符文 | 符文套装效果只能由六槽符文逐件统计触发，cfg.setId/setCount 不得直接套效果 | deskrawl-damage-lab/runes.js applyRuneSets() | runes.js applyRuneSets 按 SETS 统计件数；aggregate 不看 setId/setCount | 禁区清单第 3 条（踩过的坑：两个可写入口） | 推断 | ✅ | ✓ | 1111 |
| T01 | 天赋 | 四职业各 9 层天赋，节点数 40/41/40/41 | deskrawl-damage-lab/data.js CLASSES[].talents | data.js CLASSES[k].talents | 逆向 TalentData 全量导出 | 逆向SO | ✅ | ✓ | 9/40,9/41,9/40,9/41 |
| T02 | 天赋 | 未接线（不参与伤害链）的天赋节点都显式带 {def:1} 标记，不是遗漏 | deskrawl-damage-lab/data.js CLASSES[].talents 的 def 标记 | data.js 未接线节点全部 mods.def = 1；applyTalent 的 TALENT_KEYS 不含 def | 逆向 162 条天赋映射逐条落定；def 是数据层自述 | 逆向SO | ✅ | ✓ | 0/162 |
| G04 | 知识库覆盖 | 四职业共 56 个技能，其中 44 个带直接伤害倍率，12 个是纯 buff/召唤 | deskrawl-damage-lab/data.js CLASSES | data.js 全量；coverage.mjs 每次重算 | 逆向 AbilityData 技能表 | 逆向SO | ✅ | ✓ | 56/44 |
| G05 | 知识库覆盖 | 符文 241 枚、套装 20 套 | deskrawl-damage-lab/runes.js RUNES / SETS | runes.js RUNES / SETS 全量 | 逆向 SO 计数一致（旧文档 199/13 已过期） | 逆向SO | ✅ | ✓ | 241/20 |
| G06 | 知识库覆盖 | 药水/附魔 14 条 = 附魔 3（48h）+ 药剂 11（1h） | deskrawl-damage-lab/data.js CONSUMABLES | data.js CONSUMABLES | 逆向 SO：ItemData Type=2 & BuffCategory=1 共 14 条 | 逆向SO | ✅ | ✓ | 14/3/11/true/true |
| G07 | 知识库覆盖 | 传奇 75 件（旧文档 64 件已过期） | deskrawl-damage-lab/data.js LEGENDARIES | data.js LEGENDARIES | 逆向 SO + 1.2.0 公告新增 5 件 | 逆向SO | ✅ | ✓ | 75 |
| G08 | 知识库覆盖 | 敌方档位 6 档（小怪/精英/首领/世界首领/利维坦/秘境） | deskrawl-damage-lab/data.js ENEMIES | data.js ENEMIES | 逆向 MapData + Enemy 表 | 逆向SO | ✅ | ✓ | 6 |
| A04 | 减伤 | 四条上限：暴击率 85 / CDR 80 / 减伤 90 / 蓝耗 85 / 闪避 85 | deskrawl-damage-lab/data.js MECHANICS.caps | MECHANICS.caps 在 aggregate 末尾统一钳制 | 逆向 08 §13.3 逐项 + StatCap.GetCap 实证 | 逆向SO | ✅ | ✓ | 85/80/90/85/85 |
| Z05 | 乘区骨架 | 多目标不把单次伤害乘目标数：AOE 技能面对 N 个敌人，这一发的 total 与 1 个敌人相同 | deskrawl-damage-lab/engine.js hitZones()（total 与目标数无关） | enemy.count 只进 ctx，乘区链里没有 count 因子（多目标走 flags.multiTarget） | 禁区清单第 9 条：把「多目标」存成 hits 会对 AOE 双计数；官方 04 §6 无 count 乘区 | 逆向SO | ✅ | ✓ | 1 |
| Z06 | 乘区骨架 | 段数口径闭合：total == perHit × hits（8 段技能两数相乘必须回到 total） | deskrawl-damage-lab/engine.js hitZones() 的 hits/perHit/total | hitZones 里 perHit = total/hits | 官方 04 §6：多段技能每段独立结算，合计为段数×单段 | 逆向SO | ✅ | ✓ | 1 |
| S07 | 技能 | 技能等级的唯一入口是 cfg.skillLevels；cfg.skills 是「装配哪几个技能」的槽位，两者不可混用 | deskrawl-damage-lab/engine.js pctAtLevel() | engine.js 470 行读 cfg.skills.basic/strong/special1/special2 选技能；等级读 cfg.skillLevels[id] | 逆向：技能等级来自 AbilityData 的等级表，装配槽位来自玩家选择，是两件事 | 逆向SO | ✅ | ✓ | 11 |
| Z07 | 状态/易伤 | 易伤是独立乘区 ×1.30，不与元素/全伤同池加算 | deskrawl-damage-lab/engine.js takenMultiplier() | takenMultiplier 默认相乘：vulnerable 0→1 时 total 恰好 ×1.3 | 用户 2026-11-21 游戏内裁决 + 逆向 VulnerableBehavior | 逆向SO | ✅ | ✓ | 1.300 |
| G09 | 知识库覆盖 | 仆从 39 种、宝石 7 级（粗糙的 → 无瑕的） | deskrawl-damage-lab/data.js MINIONS / GEMS | data.js MINIONS / GEMS.GRADES | 逆向 SO MinionData 与宝石等级表 | 逆向SO | ✅ | ✓ | 39/7 |
| Z08 | 乘区骨架 | 强力攻击 INC 只进强力区：给 +100% 强力伤，强力技能翻倍，普通攻击一点不动 | deskrawl-damage-lab/engine.js zoneSet() 的 type 段 | gear.strong 进 s.strong，type 区只对 group=strong 的技能生效 | 逆向 docs/04 §6.3 技能类型乘区（Stat 34 只作用于强力攻击） | 逆向SO | ✅ | ✓ | 2.000 / 1.000 |
| Z09 | 乘区骨架 | 条件区内部加算：对精英 +50% 与对受伤 +50% 同时成立时是 ×2.00，不是 ×2.25 | deskrawl-damage-lab/engine.js vsMultiplier() | vsMultiplier 把所有命中的 vs.* 加在一起再 1+ | 逆向 docs/04 §6.4 条件乘区同池加算 | 逆向SO | ✅ | ✓ | 2.000 |
| Z10 | 乘区骨架 | 攻击速度不参与单跳：把攻速从 0% 拉到 200%，这一发的数字必须一模一样 | deskrawl-damage-lab/engine.js hitZones()（不含攻速） | singleShot 走 hitZones，攻速只影响周期口径的出手频率 | 口径定义：单跳是「这一发」，与出手快慢无关 | 官方 | ✅ | ✓ | 1.000000 |
| C07 | 暴击 | 暴击期望 = 1 + 暴率 × (cd/100)，cd 是面板裸值 | deskrawl-damage-lab/engine.js hitZones() 的 crit 段 | critExpected(cc, cd, critDR) = 1 + min(100, cc)/100 × max(0, cd/100) × (1 − critDR) | 面板暴伤是裸加成（C02）；50% 暴率 + 200% 暴伤 → 峰值 3.0、期望 2.0 | 逆向SO | ✅ | ✓ | [3,2] |
| A05 | 减伤 | 护甲减免 = R / (R + 50×攻击方等级)：护甲 3500、等级 70 时恰好减半 | deskrawl-damage-lab/engine.js mitigation() | mitigation() 用 ctx.attackerLevel（70）算 50×70=3500 | 逆向 docs/04 §6.2.4 + 01 属性文档 | 逆向SO | ✅ | ✓ | 0.500 |
| R03 | 符文 | 符文授予的技能等级真的会提高该技能伤害（不是只显示） | deskrawl-damage-lab/engine.js applyRuneSkillLevels() + pctAtLevel() | runes 经 applyRunes 写进 runeAbilityLevels，技能等级 = 基础 + 授予 | 逆向 RuneData 的 ability 字段；游戏内符文说明「+N 级」 | 逆向SO | ✅ | ✓ | up |
| L01 | 传奇 | 条件传奇在条件不成立时整条失效（不给折扣价） | {E} legendCondMiss() + applyLegendary() | _instant 下 up 只有 0 或 1；cond 不满足 → 0 | 单跳口径：状态只有 0/1，没有「打折生效」 | 官方 | ✅ | ✓ | 1.750 / 1.000 |
| T03 | 天赋 | 天赋点是线性可加的：力量每点 +5，收益只通过主属性乘区体现（(1+m/100)），没有额外收益 | deskrawl-damage-lab/engine.js applyTalent() | applyTalent 把 stat 累加进 s.str/dex/int，再进主属性乘区 | 逆向 TalentData 的 StatModifiers + 官方「每点 +1 力量」文案 | 逆向SO | ✅ | ✓ | linear |
| Z11 | 乘区骨架 | 元素伤只加对应元素：+100% 火焰伤让火系技能翻倍，物理技能纹丝不动 | deskrawl-damage-lab/engine.js eleMultOf() | elementMultiplier 只取技能元素对应的 eleBonus，与全伤同池加算 | 逆向 docs/04 §6.2.2 元素乘区（Stat 23-28 各自独立，仅对应元素技能吃） | 逆向SO | ✅ | ✓ | 2.000 / 1.000 |
| S08 | 技能 | 技能倍率的基准是 10 级：data.js 的 pct 就是 10 级值，其他等级 = pct + (等级−10)×perLevel（线性，无隐藏指数） | deskrawl-damage-lab/engine.js pctAtLevel() | pctAtLevel 锚在 10 级：base + (N-10)*perLevel；1 级 = 107−27 = 80，10 级 = 107 | 逆向 AbilityData 的 PerLevel + 游戏内技能面板「每级 +x%」；10 级为满级基准 | 逆向SO | ✅ | ✓ | exact |
| G10 | 知识库覆盖 | 宝石 7 级、仆从 39 种；宝石只进 gemDR（减伤）与主属性，不伪造伤害加成 | deskrawl-damage-lab/data.js GEMS.GRADES / MINIONS | gemsToMods 只读 D.GEMS 的 dr / 主属性 | 逆向 GemData 7 级 + SlaveData 39 条 | 逆向SO | ✅ | ✓ | 7 / 39 / 1.000 |
| S09 | 技能倍率 | 每个技能的倍率 = 该技能自己的 DamageEffect 的 AttackScaling 在 10 级的值（Base + 9 × PerLevel）× 100，且它等于游戏面板显示的百分比 | deskrawl-damage-lab/agent/tools/ability-pct.mjs MAP | data.js 每个技能的 pct 字段 | AbilityData._managedRefs → DamageEffect.AttackScaling（1.0.5 SO dump，buildid 27046220） | 逆向SO | ✅ |  |  |
| D05 | 状态施加 | 技能挂什么状态、几率多少、一次挂几层，都由该技能自己的 ApplyStatusEffectEffect 决定；10 级几率 = Base + 9 × PerLevel | deskrawl-damage-lab/data.js vuln: { chance: 20 | data.js 里 w_val.vuln = {chance:20,dur:3}、h_trap.dot = {stacks:3}、h_poison.dot = {stacks:1}、h_venom.dot = {stacks:2} | AbilityData._managedRefs → ApplyStatusEffectEffect{StatusEffect.pathID, Chance, Stacks}；66400=Vulnerable(3s,max1)、66367=HunterPoison、66326=Bleeding | 逆向SO | ✅ | ✓ | 3 |
| E06 | 敌方血量 | 同一只世界首领在不同难度下的血量系数（普通 0.5/0.55、噩梦 3.0/3.3、地狱 20/22） | deskrawl-damage-lab/data.js MapData 难度系数 0.55/3.3/22 | MapData 难度系数表 | MapData.WorldBossLeviathan：Normal 0.55 / Nightmare 3.3 / Inferno 22；MapData.WorldBossPumpkin：Normal 0.5 / Nightmare 3.0 / Inferno 20（均为 SO 直出字段） | 逆向SO | ✅ | ✓ | [1.1] |
| S11 | 技能 | 单跳的持续伤害分量：按施加层数线性，且不并进「这一发」 | deskrawl-damage-lab/engine.js _singleDot | singleShot 额外返回 dot.total（本次施放挂上的那段 DoT 全部跳完的总量），与 hz.total 分开显示 | HunterPoison 66367 每跳 1.0 倍武器伤害 / 每 2 秒一跳 / 持续 6 秒 = 单层 300%；施放层数 毒液射击 1、毒液弩矢 2、毒陷阱 3（SO ApplyStatusEffectEffect.Stacks） | 逆向SO | ✅ | ✓ | [3] |
| S12 | 技能 | 「这一次触发了什么」通道：概率型额外伤害在单跳里取 0/1，由用户确认，不乘触发概率 | deskrawl-damage-lab/engine.js _singleTriggers | singleShot 返回 triggers[]：只有真穿了那件传奇、且技能对得上才出现候选；active 为真时 total 单独列出，绝不并入 hz.total | 烬心束带（1.2.0）：烈焰斩暴击时 60% 几率点燃 3 秒，每秒造成该次暴击伤害的 75% → 一次触发 = 这一发 × 2.25；60% 是概率，单跳红线禁止折算 | 官方 | ✅ | ✓ | [2.25,0,0] |
| S13 | 技能 | 烈焰斩地火的行为参数（跳数 / 间隔 / 持续 / 每跳基数 / 是否暴击） | deskrawl-damage-lab/engine.js TRIGGERS | TRIGGERS.cinderheart = { dur: 3, ticks: 3, ele: 'fire', total: hz => hz.total * 0.75 * 3 }，地火本身不再暴击 | AbilityData 的 WarriorFlameStrikeGroundFire（pathid 5263）→ SpawnGroundZoneEffect {TriggerCount 3, TriggerInterval 1, Lifetime 3} → DamageEffect {DamageType 1(火), CanCrit false, BaseDamage 0, SourceHitFraction 0.75} | 逆向SO | ✅ | ✓ | [3,3,"fire",2.25,1] |
| A07 | 护甲 | 敌人的护甲与魔抗是否有真值（决定减伤乘区是否为 1） | deskrawl-damage-lab/engine.js mitigation | ctx.armor / ctx.mr 取 cfg.enemy.armor / .mr，缺省 0（= 不减伤）；界面允许手填 | Enemy.json 76 个对象里**没有任何 Armor / MagicResist / DamageReduction 字段**（字段表：BaseMaxHealth、BaseDamage、BaseMoveSpeed、BaseCritChance、BaseCritDamage、BaseAttackSpeed、BaseDodgeChance、BaseMaxMana、SizeRadius、HighDifficultyHpOverride/DmgOverride、MythicSize、StartingStatus、Abilities、Phases、PlannedXP、EncounterType、IsEncounterBoss、Lane、DropsLoot、SpecialDrops） | 逆向SO | ❔ | ✓ | [0.5,1] |
| P03 | 面板 | 非装备来源的面板加成（巅峰 / 难度 / 世界词条）没有建模 | deskrawl-damage-lab/engine.js aggregate | aggregate 只由 BASE_GEAR + 12 件装备 + 符文 + 天赋 + 宝石 + 药水构成，没有「巅峰点」这一层 | 用户 2026-12-02 实拍：32 级武僧、不穿装备、巅峰 59 点，面板仍有 敏捷 17 / 暴击率 5% / 暴击伤害 150% / 攻速加成 24% / 物理伤害 105% / 最大生命 596 / 闪避 5% / 掉落与经验 +100~150% | 官方 | ❌ | ✓ | [0,0] |
| E07 | 敌人 | 每个 BOSS 的基础血量（不再靠反推，也不再需要看血条） | deskrawl-damage-lab/data.js ENEMIES | D.ENEMIES 里 boss=2,687,100（BigTreant 6000 × 447.85）；world=33,588,750；world_leviathan=36,947,625 | MapData.BossEncounter.Enemies[].EnemyPrefab → sharedassets0.assets 的 GameObject.m_Component → Enemy 对象（pathid 与 Enemy.json 对得上）→ BaseMaxHealth；61 行结果落在 agent/truth/bosses.json | 逆向SO | ✅ | ✓ | [2687100,33588750,36947625,6] |

## 逐条说明（只列有话说得清的）

- **C02**（暴击）：2026-12-11 复测定案，**撤销 2026-12-02 的旧裁决**。旧裁决把面板 150% 当成总倍率（×1.5），据此把 `1 + cd/100`（正确，×2.5）改成 `1 + (cd−100)/100`。复测数据（非暴击 77–93 / 暴击 191–232）+ 反汇编 7 条独立链共同否掉了它：面板 150% 是「额外 +150%」。
- **C05**（暴击）：原来这条写的「直击不吃」是错的：engine.js 的 zoneSet 暴击段一直乘 (1-critDR)，只是文档 04:177-184 没写这一步。真正要裁决的是「游戏里精英/BOSS 是否真有暴伤减免」，以及若有、数值是多少（面板看不到）。口径随 C02 改为 `1 + 暴伤×(1−critDR)` 后，critDR=0.2 的探针值从 0.933 变为 **0.880**（削的是 +150% 加成里的 20%）。
- **E01**（状态/静电）：层内线性加算（1+0.10×层数），不是 1.1^层数；跨通道与易伤相乘。用户 2026-12-02 确认采信真源，旧 5%/6.6% 推断已删除。
- **B01**（状态/脆裂）：文案直接写「受到的暴击伤害」，因此进的是暴伤池（我们的 cd += perStackCD × stacks），不是独立乘区。数值 5%/层有 SO 与官方文案双重证据。
- **A02**（减伤）：不确定性已经从「数值多少」下移到「怪到底有没有隐藏减免」。若游戏按地图/难度偷偷加一层，最多高估 2.86 倍；若没有（数据层看不到承接点，概率更高），我们是对的。判定靠 A 组定标：系统性低于计算值且比例稳定 = 有减免。
- **A03**（减伤）：只在极小伤害时差 1 点，量级上可忽略；但「算出来 0.3 而游戏给 1」会让低伤场景对不上。
- **R01**（随机浮动）：计算器给的是中值（期望）——这是对的，但不能指望和单次飘字逐位相等。±10% 能解释绝大多数「差一点」的报数。要不要在界面显示区间，是个产品选择。
- **D02**（DoT）：dotTick 未导出，只能靠 invariants.mjs 的 DoT 断言覆盖
- **D03**（DoT）：猎人毒箭 CD 0.8s / 持续 6s，若 MaxStacks≥7，周期 DoT 会**低估 3 倍以上**。只影响周期口径，不影响单跳。
- **D04**（DoT）：HunterPoison 66367：每跳 1.0 倍武器伤害、持续 6 秒、每 2 秒一跳（共 3 跳 = 300%），Chance 0.20+0.01/级、Stacks 1/2/3。
- **S02**（技能）：audit-truth 曾报告 engine.js 里的闪电风暴特例相乘（该报告锚定 commit 915b329）。当前版本的单跳路径已无此分支，探针 1.500 证明两者同口径；若将来在周期路径里加特例，这条会先红。
- **S03**（技能）：真源表落库 agent/truth/ability-pct.json，逐条比对跑 ability-pct.mjs --check。第一次取数用「全局 hash 注册表 + 深度展开效果图」，读到了别的技能共享的默认效果（英勇打击被读成 340%），已废弃；必须只读能力自己的引用表。
- **S04**（技能）：三方社区数据（afkmeta 105/175/95/80+90、grindnstrat 98/117/92/63+63、deskrawl.tools -/115/70/60+60）全部与之有出入，以 SO 直出为准。烈焰闪电是两个 DamageEffect（火 87.5 + 雷 78），我们记主段 88 并把第二段并入 hits。
- **G01**（知识库覆盖）：记账口径已修正：不是「7 件都缺接线」，而是「1 件缺概率通道、2 件本不该算缺口、3 件缺输入通道、1 件属防御」。下一步不是逐件接线，而是给单跳加一条统一的『这一次触发了什么』通道（proc / 资源层数 / 近敌数共用），否则每件传奇都长一套 UI。
- **E03**（敌方）：关键是基数：旧值 9.9M 把秘境的 40,000 当成了世界首领基数（低估 3.73×）。Enemy._name 全是空串，身份只能靠 Abilities 的 pathID 反查 AbilityData 名字（这是唯一可靠的指认方式）。真源表落 agent/truth/enemies.json（76 条，含 hpBase/damageBase/abilities）。
- **M01**（桌面端）：闭环证据：src/Desktop/DeskrawlLab.App/Views/RunesView.xaml.cs 的 StatLine 只做排版，数值来自 RuneDeltaDto；`TalentView` 的边际收益同样是「改一点再算一次」的差值，不是公式。
- **Z04**（乘区骨架）：这条防的是「新增技能忘写 perLevel → 加点不涨伤害」这类静默退化。每级具体增量未逐条对真源。
- **W01**（武器）：三态是从「刷新归零」那次事故倒推出来的工程约束，游戏里是否真有「未填」状态无真源。
- **T02**（天赋）：这条防的是「加了新天赋忘了写 def，于是静默不生效」——bad 必须恒为 0。
- **S07**（技能）：把等级写进 cfg.skills 会被静默忽略（本探针就是在防这个）。
- **Z08**（乘区骨架）：两个技能各自与自己比，避免技能倍率差异混进来
- **Z10**（乘区骨架）：这条是红线本身的可执行化：任何让攻速影响单跳的改动都会把它打红
- **C07**（暴击）：2026-12-02 随 C02 改口径：峰值倍率 = cd/100，期望增量 = cd/100 − 1。
- **S08**（技能）：这条口径对存档导入很关键：存档里技能不足 10 级时，伤害必须按 10 级往下扣，不能直接套 10 级倍率。
- **S09**（技能倍率）：43 条全部一致。闪电风暴 217.5、火焰陨石 535、半月斩 213、旋风斩 145、圣雷 370、冲锋 252 这些非整数值精确吻合，证明 AttackScaling × 100 就是面板百分比，没有隐藏系数。多段技能（连击 380+122.5、神圣裁决 508+136、震地击 107.5+174、烈焰闪电 87.5+78）我们只记主段，段数由 hits/连击另算。
- **D05**（状态施加）：实测：英勇打击挂 Vulnerable 10%+1%/级 → 10 级 20%；血刃/裂血挂 Bleeding Stacks 1；猎人三技能挂 HunterPoison Stacks 1/2/3、几率 20%+1%/级、82%+2%/级、100%
- **E06**（敌方血量）：难度系数从 MapData 的 WorldBoss*HealthMultiplier 字段直出，不用再看血条。
- **S11**（技能）：Bleeding / Burn / HunterPoison 三个 DoT 的 CanCrit 均为 false，所以「这一发暴击」不放大持续部分。
- **S12**（技能）：通道是为概率型/资源型/近敌型共用而建的；目前只接了烬心束带一件，另两件（真气层数、近敌数）仍需输入通道。
- **S13**（技能）：逆向 SO 直出，不再是「按官方文案建模」。
- **A07**（护甲）：SO 里敌人没有护甲字段，最可能的结论是**怪根本没有护甲/魔抗**（减伤恒 1）。但要先确认高难度覆盖字段（HighDifficultyHpOverride/DmgOverride）不是隐身减伤，故保持 unverified，交用户在游戏里用「物理 vs 元素同一只怪」对比确认。
- **P03**（面板）：装备之外还有一层加成来源（巅峰 59 点最可能），我们完全没建模。影响裸装/低配角色的绝对值；满装时被装备淹没，但仍是系统性缺口。
- **E07**（敌人）：难度系数也一并确认：世界首领普通/噩梦/地狱 = 0.55/3.3/22（利维坦）与 0.5/3.0/20（南瓜王），来自 MapData 的 WorldBoss*HealthMultiplier 字段。

## 这份表怎么用

1. **⚠️ 冲突** = 我们知道两边不一样，但还没裁决。这些条目在项目手册 01「尚未定论」里各有一条「游戏内怎么验证」。
2. **❌ 缺口** = 游戏里有、我们根本没建。看 `note` 里写的量级，决定要不要排期。
3. **❔ 未验证** = 我们填了个数，但没有硬证据。别拿去对外当结论。
4. **探针 ✗** = 代码和记录分家了。先跑 `invariants.mjs`，再决定是改代码还是改这条记录。
