# 稀有度截图证据（实机 tooltip）

来源：用户 2026-12-31 在会话中提供的游戏内 tooltip 原图，图文件在 DSH 附件库中（未复制进仓库）。

| 实机画面 | 档位行 | 内部对应 | DSH 附件 sha256 |
|---|---|---|---|
| 脆弱（UncommonRune） | 优秀 符文 | Rarity=1 Uncommon | 443351a4693100386bfe8b55260d1c95288a2815965c813b8f93fc5cd34c5569 |
| 雷云符文（RareRune） | 稀有 符文 | Rarity=2 Rare | 35f1035787872176e22088cefbb2623cd9e1f58a4006cadd4f5b4955265bdd3d |
| 烈焰雷电符文 (宏伟) | 传奇 符文 | Rarity=3 Legendary | f9ba641333b13f101f06e94c4ba01e92be4f481e9f06949dcbc125004537666d |
| 冰封弹幕符文 (VI) | 符文套装 符文 | Rarity=5 RuneSet | b17a848cb19af5ad44946a95252ceaf8c2244c56bc2ea6a4447811331227bb04 |

结论：符文档位显示名就是内部枚举对应文案——优秀 / 稀有 / 传奇 / 符文套装；「宏伟」只出现在传奇符文物名后缀「(宏伟)」里，不是稀有度标签；不存在「普通」符文档。
## 黑雾界面（实机）

来源：用户 2026-12-31 提供的游戏内「揭开黑雾」面板截图，DSH 附件 sha256 = ec893c2f4c736ff5d55026e4008022a8bfd7d42098f0bb0b26743ced823fa038。

- 物品：势不可挡护手（传奇黑雾护手）。
- 实际槽位：5 个，4 × `??? (主要)` + 1 × `??? (次要)`，与 `dym`/存档已揭示 5 槽一致。
- 同屏顶部说明仍写「它蕴含7条隐藏属性」，确认是说明文案与实现不一致，实际按 5 槽（非仆从）/3 槽（仆从，代码）建模。
- 结论：「7条」不再列为黑雾槽位数的不确定项，仅记为 UI 文案缺陷。
## 仆从（companion）与仆从装备（minion gear）实机

用户 2026-12-31 补充并明确：仆从与仆从装备是两个不同对象。

### 仆从名单（实机）
- DSH 附件 sha256 = 69b929d5132f35796b2057266e7a6d8d27ebfa8ba820dd75821ecd5399adb4a9。
- 界面标题「仆从」；左侧筛选「所有稀有度」下拉可见：普通、优秀、稀有、传奇（下方是否还有档位被裁切，待查数据表）。
- 例：不死斧师，标签「稀有 [不死族]」，职业/来源「污秽要塞」，携带「掘墓巨斧」被动。
- 结论：仆从自身有独立稀有度，不能与「仆从装备」混用一套档位/选项。

### 仆从装备（实机）
- DSH 附件 sha256 = 295409504ce5f949b5b27793f0dd02e2b13522e3196f77f7431bf75dd3e3a76e。
- 左：黄金可汗之鞍，标签「传奇 仆从装备」，3 条词条，需求等级 70，物品等级 841，售价 399（未生效：需要仆从达到★5）。
- 右：黄金可汗之鞍，标签「远古 传奇 仆从装备」，3 条词条（+94.8% 暴击伤害 / +31.6% 获得经验值 / +126.4% 特殊技能加成伤害），需求等级 70，物品等级 859，售价 816。
- 结论：仆从装备标签格式为「[远古] <基础稀有度> 仆从装备」；远古仆从装备词条数仍为 3（与传奇相同），与代码/存档一致。

## 黑雾/远古/远古神圣生成与魔方产出（逆向 + 存档实证，2026-12-31）

- 反汇编位置（GameAssembly.dll，RVA；脚本 `项目手册/核查/证据/raw/rarity-ann.py`）：`gv$$dyj` 0x83C140、`gv$$dym` 0x83C670、`gv$$dyn` 0x83C850、`gv$$dyp` 0x83CC90、`gv$$dyq` 0x83CCE0、`gv$$dyt` 0x83D200、`gv$$dyi` 0x83BCE0、`LootManager$$ejh` 0x85E7B0、`LootManager$$eji` 0x85E860、`LootManager$$ehv` 0x857250、`LootManager$$ehu` 0x8571F0、`CubePanelUI$$gzf` 0x5C0680、`CubePanelUI$$gze` 0x5C0340、`CubePanelUI$$gzg` 0x5C0DA0、`CubePanelUI$$gzz` 0x5C6570。
- 配置：`GameConfig`（pathid 67454，Retail）`MaxPlayerLevel=70`；`BetaGameConfig`（pathid 5191）`MaxPlayerLevel=35`。`GameConfig.Loot` 偏移 0x50。
- **黑雾触发**（`eji`）：物品 `Type=3 Equipment`、基础 `Rarity=3 Legendary`、`EquipSlot != 0xB Back`、生成等级 `b >= GameConfig.MaxPlayerLevel`、当前难度 `>= LootConfig.MinBlackMistDifficulty`(Retail 1)；概率 = `LootConfig.BlackMistChance`(Retail 0.0042 / Beta 0.03) × (`CharacterMode==Online(1)` ? 1.0 : `LootConfig.OfflineTradableDropMultiplier`(4.0))。Retail：在线 0.42%，Local 1.68%；Beta：在线 3%，Local 12%。
- **远古触发**（`ejh`）：同样要求传奇装备、非 Back、等级 `>= MaxPlayerLevel`；无难度门槛、无本地倍率；概率 = `LootConfig.AncientChance`=0.1。`ejj` 先掷黑雾，命中则 `Ancient=false`；未命中才掷远古，二者互斥。
- **黑雾物品等级**（`dyj`）：`i(BlackMist)=true` 分支直接令 `ItemLevel = 10*(MaxPlayerLevel+15)` → Retail 850 / Beta 500；存档 26 件黑雾全部 ilvl=850。
- **远古传奇物品等级**：普通/远古走同一 `dyj` 普通分支，ilvl 由掉落入参 `l`（>0 时直接用）或 `dye()` 决定，远古不改变 ilvl。存档中远古传奇见 700/709/797/805/841/845。
- **黑雾固有词条**：`dyj` 黑雾分支调 `dyi(slot, 850, 3, true, list)`；实测未揭示黑雾存档只有固有词条：仆从 0、护甲槽 1、武器 2；揭示后 +5 条已选词条。
- **黑雾揭示槽**（`dym`→`dyq`→`dyn`）：稀有度固定传 3(Legendary)。非仆从：主池 4 槽 + 次池 1 槽 = 5 槽；仆从装备(slot 0xC)：主/次池合并后 Rare→2 槽、Legendary→3 槽，故黑雾仆从 3 槽。每槽 `dyw` 抽 2 个不同属性作 ChoiceA/ChoiceB，并从本次剩余池移除已用属性；选项值用 `dyt(stat, itemLevel=850, rarity=3, fullRoll=true)`。
- **词条值公式**（`dyt`）：`value = max(floor, dxy(stat, itemLevel, class=0) * (1 + rarityBonus) * rollFactor)`；`rarityBonus`：Common 0.2、Uncommon 0.4、Rare 0.5、Legendary 0.6、其他 0；`rollFactor`：普通 `Random.Range(0.85, 1.15)`，远古/黑雾/fullRoll=1.15。dot 类等掩码内属性（StatType-4 位掩码 0x2fffb7f27ffcba07 或 stat 0x40）`round(value*1000)/1000`、下限 0.001；其余下限 1.0。即黑雾/远古词条=最高掷值(1.15)，黑雾词条以 ilvl 850 计算。
- **随机词条数**（`dyq` 非仆从）：Common 1 主；Uncommon 2 主；Rare 3 主+1 次；Legendary 4 主+1 次；另加固有词条（武器 2/护甲槽 1）。仆从：Rare 2 槽、Legendary 3 槽。
- **远古神圣**：非独立枚举，基底 `Rarity=Divine(4)` 共 13 件（Helm1-4/Ring1-4/Bow1-2/Mace1-2/Sword1），`AncientOf` 指向对应神圣基底，`SteamItemDefId` 1011–1025，`ExcludeFromRandomDrops=true`；随机基底选择 `eiv/eix` 会跳过。`dyj` 对 `Rarity==4`：`ItemLevel=990`、词条=`dyo(item)`（FixedStats）；存档 4 件神圣均 ilvl=990。
- **魔方 5→6**：`3 件相同的神圣装备` → 50% 获得该物品的远古神圣版本（`gzz` flag=`OutputKind==AncientDivine` → `UI.Cube.AncientOutcome`），否则随机神圣装备（EquipmentOutcomes），金 3,500,000。`gze` 仅当 `InputKind==Divine && InputCount>1` 用 `IdenticalInput`（“3件相同的神圣装备”）。
- **魔方 7→4**：9 件远古传奇（每件 ilvl≥800，金 1,500,000）→ 50% 随机黑雾装备（实际黑雾 ilvl 850），否则 50% 随机远古传奇装备（ilvl **845**）；`gzf` 的 `RewardItemLevel` 行 {0}=`hab("AncientLegendary")`=“远古传奇”，文案“获得的远古传奇物品等级为845。”，845 不是黑雾等级。因此魔方 7→4 失败分支确实可获得远古传奇；当前配方无 Output=7。现存档 7 件远古传奇 ilvl=845 与一致。
- **魔方装备链小结**：黑雾×3→随机黑雾（4→4 重摇）；黑雾×9→40% 随机神圣 / 60% 随机黑雾（4→5）；神圣×3相同→50% 该物品远古神圣 / 50% 随机神圣（5→6）；远古神圣×3→随机远古神圣（6→6 重摇）；远古传奇×9(≥800)→50% 随机黑雾(850) / 50% 随机远古传奇(845)（7→4）。
- 存档探针：`项目手册/核查/证据/raw/rarity-ilvl-all.mjs`（输出所有黑雾/远古/神圣的 ilvl 分布）。

## “7条隐藏属性”文案出处与范围澄清（2026-12-31）

- 文案只在本地化表中：`UI.RevealHint` 英文原文为 “Black Mist equipment is a powerful, customizable Legendary with the highest attribute values. It carries 7 hidden attributes — clear the mist on each one to uncover two options, choose one to apply to the equipment.”；中文同义。两者都写 7，不是翻译错误。
- 本地化表位于游戏资源 `C:\Program Files\Steam\steamapps\common\Deskrawl\Deskrawl_Data\resources.assets`（偏移约 0x626b36 的 `UI.RevealHint` CSV 行，同一表亦见 `UI.RevealBindsTradableConfirm`、`UI.PlaceItemToReveal`、`UI.RevealComplete`、`UI.Dialogue.MistReveal`、`UI.BlackMistUnrevealed` 等）；`UI.RevealHint` 在 `resources.assets` 中仅出现 1 次，无第二处动态拼接。
- 生成代码不产生 7：`dyq`/`dym` 固定 4 主 + 1 次 = 5（非仆从）或合并池 3（仆从）；`dyn` 每槽二选一。因此 “7条” 是本地化文案与当前实现不一致，不是待实现的第 6/7 槽，也没有证据表明存在 7 槽版本。
- 用户 m01395 澄清：仆从稀有度不影响玩家决策（仆从机制决定只会带确定的那一只或两只），玩家只选带哪只仆从，不做稀有度取舍；仆从装备仍作为独立装备族（稀有/传奇到黑雾）。
- 用户 m01395 澄清：开光是强化 10 级之后的系统，消耗开光石；与稀有度分档无直接关系，记为装备成长后续系统，不在稀有度真源内展开。
