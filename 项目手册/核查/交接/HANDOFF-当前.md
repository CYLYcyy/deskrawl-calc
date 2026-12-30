# 续做交接 · 当前状态（2026-12-30）

> 本页只回答：现在做到哪、下一步动什么。结构 / 工作流 / 纪律见 `AGENTS.md`；机制结论见 01 与 `truth/`；历史过程看 `git log`。

## 1. 当前状态

- 两个前端已收敛为同一份网页产物：`dist/deskrawl-lab.html` 与桌面 WPF 壳 + WebView2（`desktop/` 加载随包 `web\deskrawl-lab.html`，原生只读采集经 `engine/bridge.mjs` 出 cfg）。需求按 `项目手册/02-两个前端需求/` 的故事 1–7 落地：方案中心 / 配装编辑 / 全系统组合最优 / 选优台与验算台 / 单发动态量 / 桌面原生导入药丸。
- 引擎读数主链已闭合：2026-12-30 原生算子读数逐跳对上 `singleShot`（全装两档 1130/1130、2505/2505 直击，p10/p90 ≈ 0.92/1.08 与浮动带一致）。落引擎的修正：铁面暴君之盔专属词条独立乘区（精英 ×1.6 / 普通 ×1.3）、清算线性只乘白字、唤雷者 6 件闪电球、棱彩之心不二次乘、爆燃与主命中同源（暴击与类型伤）、充能指环进类型区、bridge 法力上限基值与 0 天赋回退。对应 `truth/claims.json` 的 S17/S19/S27/S29/S31/S33/S34/S35 等条目。
- 当前游戏版本：Steam 1.2.0 = 内部补丁 1.0.5（SO dump buildid 27046220）。机制事实以 `truth/` 为真源，01 两版为阅读面，未决项以 `truth/unresolved.json` 为准。
- 本轮（2026-12-30）完成结构瘦身：删除 01 两版与 02 两版的逐轮维护台账、决策历史快照、旧口径黑名单；`truth/` 合并重复 claim、移除旧版本记录；引擎删除死套装数据与失效覆盖键；旧录屏素材已彻底删除（改用实测插件采集，不再留备份）。

## 2. 未决（P0）

- **技能轴：次数全等、时序未逐位吻合**（实测 119 强击 / 25 普攻@30.9s / 7 光环 / 0 新星；引擎 119/25/7/0 全等）。机制层解释对（GCD 0.75、castLock 0.5、普攻 0.883、强击 0.5s 连发饿死普攻）；剩余差异：首普攻 19.95 vs 30.86、前段蓝量早吃紧、70–77s 长空档 → 回蓝参数（护肩触发链的 10%/0.2s ICD 期望预算、击杀计数时机）待校准；**不得引用为「逐位复现」**。
- **真游戏运行中内存读取成功路径未实测**：`--fixture=save` / `--fixture-file` 覆盖了解密与导入成功链，`--fixture=memory` 在无游戏时正确返回 `no-process`；真运行中进程读取仍需实机跑一次（运行中游戏 → 成功导入 → DPS 新基线）。
- **内存导入写回范围有限**：面板 `gear` / `skills` / `skillLevels` 写回，场景保留；`talents` / `legendaries` / `gems` / `gearBuild` / `runeSlots` / `minionId` 仍被清空/归零。完整修复需 `engine/bridge.mjs` 的 `cfgFromMemory` 返回完整字段或 `web/src/model.js` 扩展；本轮对非槽 `skills` 做「保留当前技能栏」兜底。
- **乘区归属**：取舍台未做逐乘区拆分表（需引擎暴露中间量），现以差异 chips + 逐技能构成差 + 门控归因呈现。
- **场景字段**：`distGate` 为新增场景字段，旧导出无该字段默认 true；`enemySize` / `playerSize` 是假设（真源未读出）默认 0.5。
- **桌面端环境**：未装 WebView2 Runtime 的机器未实测；首次 `dotnet restore` 需 NuGet；`OpenFileDialog` 未自动点选（其后链路由 `--fixture=save` 覆盖）。
- **旧 WPF 已清完**：`Views/*`（22 文件）与 `Res.cs` 已删除，`check-runes` / `check-trigger-chains` / `build-skill` 对旧视图的引用已撤销，M01/S26 口径改为同源壳；`App.xaml` 裁到壳与过渡层资源；`LabSession.cs` / `BuildStore.cs` / `Models/*` 保留供 `App.xaml.cs` 自检链使用。本机 SDK 在用户级 `%LOCALAPPDATA%\dotnet\`（8.0.428），桌面端编译与 `--shot` 已跑通。
- **机制未决/边界**：`U18` 唤雷者 4 件套溅射未建模（影响 4/5 件配置；现有读数归档都是 6 件）；SizeRadius（Re/Rp）未测；视频 2 距离 d 窗口 `d∈(1.1(4.5+Re), 1.1(8+Re)]` m；视频 2 静电来源；视频 2 82–130M 段合计来源；灼烧跳字残差 r 0.83–1.21。
- **故事 7 原生药丸界面配图待补**（当前靠 `tools/visual/gate.mjs` 的 WPF 路由截图与对比卡）。

## 3. 下一步

1. 下一阶段按计划做各技能组 / 天赋实测：收到新读数归档后按原生算子闭合链（`native-operands.jsonl` 同款）逐跳对拍；回归先用 2026-12-30 两档读数做基准。
2. 实机跑一次桌面端「读取游戏构筑」真实内存成功链并记录（本轮受环境限制未测）。
3. 补 `engine/bridge.mjs` / `model.js`：让 `cfgFromMemory` 覆盖技能栏 / 天赋 / 宝石 / 符文 / 仓库，内存导入完整写回。
4. 用实测法力曲线继续校准击杀回蓝链（护肩触发频率 / 击杀计数时机 / 护腿 HoT 覆盖）。
5. 补测清单（SizeRadius、距离 d、静电来源、82–130M 段合计、灼烧残差）；补故事 7 配图；可选：取舍台逐乘区拆分表。

## 4. 验证基线

```bash
node tools/flow.mjs build    # 产物（web 单文件 / knowledge / skill）
node tools/flow.mjs verify   # 全量门禁
node tools/flow.mjs visual   # 视觉回归（web + WPF 路由；需 Chrome + WebView2 Runtime）
node tools/flow.mjs ship     # 提交前：build + verify + 生成物与 HEAD 逐字节比对
build.cmd                    # 两前端一起建（桌面端可 --shot）
desktop\publish.cmd <dir>    # 单文件发布（随包 web\ 目录）
```

旧录屏原片（含迁出后的外部归档）已全部删除、不留备份；`项目手册/核查/证据/` 下的各核对页只保留当时读出的读数与裁决，现行实测改用实测插件采集。
