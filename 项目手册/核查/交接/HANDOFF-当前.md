# 续做交接 · 当前状态（2026-12-31）

> 本页只回答：现在做到哪、下一步动什么。结构 / 工作流 / 纪律见 `AGENTS.md`；机制结论见 01 与 `truth/`；历史过程看 `git log`。

## 1. 当前状态

- 两个前端已收敛为同一份网页产物：`dist/deskrawl-lab.html` 与桌面 WPF 壳 + WebView2（`desktop/` 加载随包 `web\deskrawl-lab.html`，原生只读采集经 `engine/bridge.mjs` 出 cfg）。需求按 `项目手册/02-产品需求/` 的故事 1–7 落地：方案中心 / 配装编辑 / 全系统组合最优 / 选优台与验算台 / 单发动态量 / 桌面原生导入药丸。
- 引擎读数主链已闭合：2026-12-30 原生算子读数逐跳对上 `singleShot`（全装两档 1130/1130、2505/2505 直击，p10/p90 ≈ 0.92/1.08 与浮动带一致）。落引擎的修正：铁面暴君之盔专属词条独立乘区（精英 ×1.6 / 普通 ×1.3）、清算线性只乘白字、唤雷者 6 件闪电球、棱彩之心不二次乘、爆燃与主命中同源（暴击与类型伤）、充能指环进类型区、bridge 法力上限基值与 0 天赋回退。对应 `truth/claims.json` 的 S17/S19/S27/S29/S31/S33/S34/S35 等条目。
- 2026-12-30 晚：实测插件最新法师/武僧归档全部伤害已逐条过引擎并全部落在 ±10% 浮动带（灼烧按快照 `tick_base` 观测模式 0.00% 复现）；`engine/probe.mjs` 单发详情已接入状态传递（10 个状态键显式、精英/健康/受伤由原生 `player_bpv` 反推、清算/法力/光环/动能/战饮/技能等级取自 before 快照与 native 倍率）。同轮引擎修正：`zoneSet` 副段暴击取主元素暴伤（烈焰雷电火焰段吃闪电暴伤）、`dotTick` 支持观测 `tick_base`、`s_storm` 基础倍率 217.5%、`m_staff` 92.5%、SO→技能映射收口到 `engine/ability-map.mjs`。
- 当前游戏版本：2026-12-31 补丁（Steam buildid 27797180；展示号沿用 1.2.0，新内部补丁号未证实，程序集指纹见 `engine/data.js` 的 `VERSION`）。机制事实以 `truth/` 为真源，01 七篇主题为阅读面，未决项以 `truth/unresolved.json` 为准。
- 2026-12-31 门禁瘦身：按实际作用/开发形态/历史教训重审，默认 verify 收敛为 5 个高层门禁（`verify:truth` / `engine` / `ledger` / `delivery` / `hygiene`）；SO 对拍移入 `flow ingest`（无 dump 显式跳过）；`build` 负责语法前置、kb 未解析值自检与 `VERIFICATION.md` 写出，verify 只读；删除硬编码 truth 副本的旧 check 与文档措辞/过程门禁（13 个脚本），新增 `check-truth-schema` 等聚合校验。
- 2026-12-31 装备数值体系落地：`truth/itemization.json` 成为物品等级（装分）、基础数值、逐词条独立掷骰、逐件孔位、职业池与神圣固定表的唯一可编辑真源（经 `tools/build-itemization.mjs` 投影到 `engine/data.js` 的 `GENERATED:itemization` 块）；引擎按逐词条掷骰与逐件孔位结算，前端逐件展示孔位（两枚戒指各自独立）、逐词条按各自掷骰显示数值，宝石按装备 key 存储并迁移旧数字槽位存档。新增 `build:itemization` 与 `verify:itemization` / `verify:itemization-projection` 门禁。
- 2026-12-31 完成文档与门禁重建：01 收敛为七篇主题 + README（原人读版 / AI 执行版 / 索引删除）；02 收敛为六篇 + README + 设计参考（原两份需求与旧 `图/` 删除）；`knowledge/` 重写为五篇由 truth + data 生成（删 `kb.json` / `kb-data.js`）；门禁删 `build-l0-index` / `check-ai-doc` / `check-docs`，新增 `check-mechanics-spec` 并改写其余文档门禁的锚点。此前（2026-12-30）已删逐轮维护台账、决策历史快照、旧口径黑名单与录屏分析路径，`truth/` 合并重复 claim，引擎删除死套装数据与失效覆盖键。

## 2. 未决（P0）

- **技能轴：时序未逐位吻合**。机制层解释：GCD 0.75、castLock 0.5、普攻 0.883、强击 0.5s 连发饿死普攻；剩余差异在回蓝参数（护肩触发链的 10%/0.2s ICD 期望预算、击杀计数时机），待实测插件读数校准；**不得引用为「逐位复现」**。
- **真游戏运行中内存读取成功路径未实测**：`--fixture=save` / `--fixture-file` 覆盖了解密与导入成功链，`--fixture=memory` 在无游戏时正确返回 `no-process`；真运行中进程读取仍需实机跑一次（运行中游戏 → 成功导入 → DPS 新基线）。
- **内存导入写回范围有限**：面板 `gear` / `skills` / `skillLevels` 写回，场景保留；`talents` / `legendaries` / `gems` / `gearBuild` / `runeSlots` / `minionId` 仍被清空/归零。完整修复需 `engine/bridge.mjs` 的 `cfgFromMemory` 返回完整字段或 `web/src/model.js` 扩展；本轮对非槽 `skills` 做「保留当前技能栏」兜底。
- **乘区归属**：取舍台未做逐乘区拆分表（需引擎暴露中间量），现以差异 chips + 逐技能构成差 + 门控归因呈现。
- **场景字段**：`distGate` 为新增场景字段，旧导出无该字段默认 true；`enemySize` / `playerSize` 是假设（真源未读出）默认 0.5。
- **桌面端覆盖**：`OpenFileDialog` 未自动点选（其后链路由 `--fixture=save` 覆盖）；`dotnet restore` 需 NuGet。未接自动化用例的环节以本文与 `desktop/README.md` 为准。
- **旧 WPF 已清完**：`Views/*`（22 文件）与 `Res.cs` 已删除，`check-runes` / `check-trigger-chains` / `build-skill` 对旧视图的引用已撤销，M01/S26 口径改为同源壳；`App.xaml` 裁到壳与过渡层资源；`LabSession.cs` / `BuildStore.cs` / `Models/*` 保留供 `App.xaml.cs` 自检链使用。桌面端编译与 `--shot` 已跑通。
- **机制未决/边界**：`U18` 唤雷者 4 件套溅射未建模（影响 4/5 件配置；现有读数归档都是 6 件）；SizeRadius（Re/Rp）未测。
- **灼烧 tick 与点燃**：`Burn` 的 `tick_scale` 动态来源于游戏、根因未定（引擎观测模式按快照 `tick_base` × 条件伤乘区复现）；`T5 点燃` 的 `crit_burn` 尚未接入引擎触发通道，`singleShot` 不产生灼烧状态。
- **探针状态反推边界**：无原生 `player_bpv` 的归档只能沿用同档直击反推的目标状态；直击归因依赖同档 `native-operands.jsonl` 与 `engine/ability-map.mjs` 的 SO→技能映射。
- **故事 7 原生药丸界面配图待补**（当前靠 `tools/visual/gate.mjs` 的 WPF 路由截图与对比卡）。

## 3. 下一步

1. 下一阶段按计划做各技能组 / 天赋实测：收到新读数归档后按原生算子闭合链（`native-operands.jsonl` 同款）逐跳对拍；回归以读数归档为基准。
2. 实机跑一次桌面端「读取游戏构筑」真实内存成功链并记录。
3. 补 `engine/bridge.mjs` / `model.js`：让 `cfgFromMemory` 覆盖技能栏 / 天赋 / 宝石 / 符文 / 仓库，内存导入完整写回。
4. 用实测法力曲线继续校准击杀回蓝链（护肩触发频率 / 击杀计数时机 / 护腿 HoT 覆盖）。
5. 补测清单（SizeRadius）；补故事 7 配图；可选：取舍台逐乘区拆分表。

## 4. 验证基线

```bash
node tools/flow.mjs build    # 产物（web 单文件 / knowledge / skill）
node tools/flow.mjs verify   # 全量门禁
node tools/flow.mjs visual   # 视觉回归（web + WPF 路由；需 Chrome + WebView2 Runtime）
node tools/flow.mjs ship     # 提交前：build + verify + 生成物与 HEAD 逐字节比对
build.cmd                    # 两前端一起建（桌面端可 --shot）
desktop\publish.cmd <dir>    # 单文件发布（随包 web\ 目录）
```

录屏分析路径（原片、核对页、逐跳表与过程产物）已全部删除、不留备份；现行实测统一走实测插件采集。
