# 续做交接 · 2026-12-29（晚）

> 本页只回答：现在做到哪、下一步动什么。结构 / 工作流 / 纪律见 `AGENTS.md`；机制结论见 01 与 `truth/`。
> 验证条数以 `flow` 输出为准，本页不抄数字。

## 0. 本轮做完的（m09685 投诉后：02 文档 + web 两个前端三线重做）

**用户原话**：「重做后的web装备没法编辑属性，最优化只有天赋。桌面端完成度更低。我要的是02文档完全先进，合理，解决玩家痛点。web和桌面端完美达到02里每一个故事。为什么你不照做？先给原因再继续」

**根因**：web-v2 重写把旧 web 的配装编辑（装备/词条/宝石/符文/仆从）和组合求解丢了，新最优台只保留天赋贪心；桌面端停在旧 WPF 六页；02 文档写的是完整目标态，实现只做了约四成，验收没逐故事对。

### 0.1 web 配装编辑（`web/src/model.js` `views.js` `styles.css` `app.js`）

- 方案中心新增二级页签「面板与天赋 | 构筑装备」。构筑装备页：一键按当前职业/等级/稀有度生成 12 件（缺失槽位），单件编辑（稀有度、装等、掷骰、传奇、基础覆写、未穿戴、重掷）；每件 4 主 + 1 副词条增删改（走 `AffixMath` 词条池）；宝石 6 孔（6 家族 × 7 品级 = 42）；符文 6 槽（241 枚 / 20 套，套装高亮）；仆从与仆从装备（含主属性/羁绊/强化等级）。
- `buildCfg` 映射 `gearBuild` / `gems` / `runes` / `equippedSets` / `minion*` → 引擎同一 `calc`；装备、宝石、符文、仆从任一改动实时改 DPS；`normalizeState` / `savePlan` / `loadPlan` / `export` / `import` / `diffStates` / `stateFromCfg` 全链路；编辑有撤销栈。
- 验收：`.audit/team/smoke-build.mjs` 13/13（改词条 DPS 474,896→516,632；宝石+符文+仆从后 788,486）；`smoke-web.mjs` 18/18；`check-web` 91/0。

### 0.2 最优台全系统组合最优（`web/src/combo.js` + `views.optimize`）

- 置顶「全系统组合最优」，原天赋贪心保留为二级。六系统：传奇/宝石/词条/技能与符文/仆从/天赋（默认全开）；轮数 1/2/3；分片 12ms 不冻界面；停止保留部分结果但未完成不可回写；应用/撤销/方案变 stale 确认；近似标注；巅峰不可纳入（`paragonActions=0`）。
- 验收：`.audit/team/probe-web-opt-ui.mjs` 11/11：6 系统 × 2 轮 wall 15.8s、trials 3561、主线程 19.8 tick/s、3986.7 万 → 9.32 亿（+2238.71%）、应用后 DPS=932,378,273、撤销逐字节还原。

### 0.3 桌面端：WPF 壳 + WebView2 承载同一份 web 页面

- `MainWindow.xaml(.cs)` 重写为原生壳：WebView2 加载随包 `web\deskrawl-lab.html`（虚拟主机 `https://deskrawl.app/deskrawl-lab.html`；发布时 `ExcludeFromSingleFile` 避免被压进 exe）；原生只保留只读内存导入、存档读取、文件对话框，经 WebView2 host bridge（`postMessage` 4 命令 `status`/`memoryStatus`/`importMemory`/`importSave`）暴露。
- `web/src/native-bridge.js`：注入右下角「桌面端原生 · 读取游戏构筑」药丸与面板（`window.DeskrawlNative`；普通浏览器为 `undefined`）；导入结果经 `M.stateFromCfg` → 校验 → 与手动编辑同一写回/回滚路径，不进撤销栈，失败回滚。
- 截图改为 `CoreWebView2.CapturePreviewAsync`，`--shot --route=` 9 路由实拍；旧 `--shot --page=N` 退役；`tools/visual/gate.mjs` WPF 段重写为 9 路由实跑 + 探针（`native=true`/`dock=true`/0 console error）+ 与 web DPS 逐位对拍 + 对比卡；`tools/check-desktop-assets.mjs` 新增 §5 守 WebView2 接线与发布物。
- 验收：`desktop\build.cmd` exit 0；`desktop\publish.cmd` 发布目录实跑通过；9 路由 DPS 全为 39867142.416666664；`--fixture=save`、`--fixture-file` 成功（法师 70 级 13 件 6 符文 β：DPS 39867142.42→1346091.50，主属性 802→832）；`--fixture=memory` 无游戏 → exit 2 `no-process`。

### 0.4 02 文档 r3（人读版 + AI 执行版同步改）

- 同源架构：§0.1 / §1 / §2 / §7 / §9 / §10 / 维护台账；桌面端 = 同一份页面 + 原生导入药丸（不再是旧 WPF 六页 / 周 bridge JSON-RPC 的叙述）。
- 故事 1：新增「步骤 3b 配装编辑」（12 部位 / 词条 / 宝石 / 符文 / 仆从 / 撤销栈）与桌面端同源输入路；故事 5：全系统组合最优（六系统、轮数、分片、停止、应用/撤销、近似标注、巅峰禁区）；故事 7：按新原生药丸 + 面板重写（前置检查/读内存/成功结果/导入后新基线/失败表 9 类/限制）。
- 02-AI：§0 硬约束补 4 条（桌面端同源、配装编辑、全系统最优、巅峰不纳入）；§2 桌面原生药丸；§3 全系统最优；§4 故事 1/5/7 验收更新；§9 桌面端红线重写；§10 自检更新；G16 等按实际实现落。
- 旧 `图/桌面-*.webp` 11 处正文引用已删（旧 WPF 六页截图退役）；附录 B 重排为 30 张，故事 7 注明界面由原生药丸 + 视觉门禁 WPF 9 路由覆盖，配图待补。
- `verify:docs-all` 8/8 通过。

### 0.5 验证（提交前实跑）

- `node tools/flow.mjs build` 8/8
- `node tools/flow.mjs verify` 25/25
- `node tools/flow.mjs visual` 254 通过 / 0 失败（web 91 / wpf 154；约 3 分钟，需 Chrome + WebView2 Runtime）
- `.audit/team/smoke-web.mjs` 18/18；`smoke-build.mjs` 13/13；`probe-web-opt-ui.mjs` 11/11
- `desktop\build.cmd`、`desktop\publish.cmd` 成功；`--fixture=save` / `--fixture-file` 通过

### 0.6 配装生成双算防护（后续补丁）

- 根因：预设 A 的面板是「含装备的总面板」（主属性 802 / 暴击 51.5% / 暴伤 353%…，视频 2 实读），生成 12 件词条装备直接叠加在它上面 → 装备属性被算两遍（39,867,142 → 169,723,872）。引擎 `BASE_GEAR` 口径：主属性 0、暴击 5%、暴伤 150%、武器白字走 DPS÷速度兜底、`manaMax` 引擎下限 50。
- `web/src/model.js`：新增 `bareGear()`（裸面板，对齐 `BASE_GEAR`，`weaponDamage: 0` 走兜底、`manaMax: 50` 对齐字段夹取，保证刷新恢复不漂移）、`panelIsBare()`、`samePanel()`。
- `web/src/app.js`：`build-generate` 在「无 gearBuild 且面板非裸」时先弹确认（解释双算 + 预览前后周期 DPS 3986.7万→47.49万），确认后 `gear = bareGear()` 再生成；取消不改状态。`build-clear` 文案说明清空后保留裸面板。已有 gearBuild 时重新生成不确认。
- `web/src/ui.js`：构筑态「面板与天赋」页顶部裸面板提示条；`web/src/views.js`：构筑页总面板警告；`web/styles.css` 两条样式。
- 02 r4：AI 执行版 §3 + 故事 1 新增「一键生成整套装备 / 双算防护」验收；人读版故事 1 同步补一条；维护台账追加。
- 验收：`.audit/team/probe-gearreset-ui.mjs` 11/11 PASS（确认→取消不改状态、确认后 12 件/裸面板/DPS 474,896 = `Engine.simulate`、重生成不重复确认、清空→裸面板、恢复预设 A 回到 39,867,142、空白模板不弹确认）；`smoke-build.mjs` 13/13 PASS；`flow verify` 25/25；`flow visual` 254 通过 / 0 失败。

## 1. 关键未决（P0）

- **技能轴：次数全等、时序未逐位吻合**（实测 119 强击 / 25 普攻@30.9s / 7 光环 / 0 新星；引擎 119/25/7/0 全等）。机制层解释对（GCD 0.75、castLock 0.5、普攻 0.883、强击 0.5s 连发饿死普攻）；剩余差异：首普攻 19.95 vs 30.86、前段蓝量早吃紧、70–77 s 长空档 → 回蓝参数（护肩触发链的 10%/0.2 s ICD 期望预算、击杀计数时机）待校准；不得引用为「逐位复现」。详见台账 §9.2(h) ⑤ 与 `.audit/team/REPORT-axis2.md`。
- **真游戏运行中内存成功路径未实测**：`--fixture=save` / `--fixture-file` 覆盖成功链，`--fixture=memory` 在无游戏时正确返回 `no-process`；真运行中进程读取仍需实机跑一次。
- **桌面端环境**：未装 WebView2 Runtime 的机器未实测（本机 159.0.4402.78）；首次 `dotnet restore` 需 NuGet；`OpenFileDialog` 未自动点选（其后链路由 `--fixture=save` 覆盖）。
- 旧 `Views/*` 保留编译（被 `build-skill` 等工具与旧自检引用），不再被主窗口展示。
- 机制未决：SizeRadius（Re/Rp）未测；视频2 距离 d（新星 0 次 vs 烈焰雷电 25 次 → 窗口 d∈(1.1(4.5+Re), 1.1(8+Re)] m）；视频2 静电来源；视频2 82–130M 段合计来源；灼烧跳字残差 r 0.83–1.21。
- 故事 7 原生药丸界面配图待补（当前靠 `tools/visual/gate.mjs` 的 WPF 9 路由截图与对比卡）。

## 2. 下一步

1. 用实测法力曲线继续校准击杀回蓝链（护肩触发频率 / 击杀计数时机 / 护腿 HoT 覆盖；`.audit/team/REPORT-axis2.md` §6）。
2. 补测清单见台账 §7（SizeRadius、距离 d、静电来源、82–130M 段合计、灼烧残差等）。
3. 实机跑一次桌面端「读取游戏构筑」全链（运行中游戏 → 成功导入 → DPS 新基线），并把结果写进台账。
4. 补故事 7 原生药丸界面配图；补 `图/` 目录旧 `桌面-*` 图的归档说明（或移入 `图/历史/`）。

## 3. 验证基线

```bash
node tools/flow.mjs build    # 产物（web 单文件 / knowledge / skill）
node tools/flow.mjs verify   # 全量门禁
node tools/flow.mjs visual   # 视觉回归（web 9 路由 + WPF 9 路由；需 Chrome + WebView2 Runtime）
node tools/flow.mjs ship     # 提交前：build + verify + fresh
build.cmd                    # 两前端一起建（桌面端可 --shot）
desktop\publish.cmd <dir>    # 单文件发布（随包 web\ 目录）
```
