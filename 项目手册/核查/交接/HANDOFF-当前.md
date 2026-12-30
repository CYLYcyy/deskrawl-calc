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

### 0.7 故事 2–7 清单补齐 + 逐故事验收（r5 三线并行）

- 诊断/验算（`.audit/team/REPORT-web-diag.md`）：场景条 `distGate` 旧口径开关、`enemySize`/`playerSize` 假设标签（默认 0.5；引擎 `sim` 已有，真源未读出）、周期脚注与旧口径提示、`manaTimeline` 法力曲线、四类瓶颈卡（射程/法力/强击节奏/增益覆盖）+ 提升票对照复跑 + 锁快照跨场景 Δ—、`buffUptime>1` 写「平均同时生效 ×N」、重跑忙态与旧结果降透明、零施放空态、验算台直接提问（预设/自定义/未匹配 + 证据等级 + trace）/ 单跳↔周期切换 / 怎么在游戏里确认 / 轴归因、390px 与非法输入错误态。探针 `probe-web-diag.mjs` 34/0。
- 取舍/配点/最优（`.audit/team/REPORT-web-decide.md`）：新 `web/src/decide.js`（共享约束清单 + 持久化、可行性检查、场景快照/差异/对齐、周期边际、贪心预算）与 `views` compare/allocate/optimize 三段、`combo.js` 六块结果/逐件贡献前 10/复现/对比/场景快照/应用回写场景、`app.js` 钩子、`styles.css`；9 类候选、铆定→约束清单、四段结论、同场景徽标、门控归因、周期边际全量 `simulate`、本场景被门控、结构节点、贪心预算、约束拦截与拖拽。探针 `probe-web-decide.mjs` 38/0。
- 桌面端故事 7 验收（`.audit/team/REPORT-desk-acceptance.md`）：真内存 cfg 夹具 β/α 导入、真存档导入、真宿主 no-process / wrong-arch（新增 32 位检测）/ fingerprint / not-loaded、非法存档、mock access-denied/校验失败/重算失败/节流/取消/二次成功、旧撤销点作废、自动保存/回滚。`native-bridge.js`：非槽 `skills` 保留当前技能栏与 `s_storm:36`、装备 13→「12 件主装备 + 1 仆从」、符文数量行、失败「哪一步」、`invalidateOldSolutions`；`MemoryReader.cs` 新增 `Is32BitGameProcess`。探针 `probe-desk-acceptance.mjs`：14 场景 / 103 断言全过（真 DeskrawlLab.exe + WebView2 159.0.4402.78）。
- 字号门禁收口：三线新增 CSS 的 10/11.5/12/12.5/19px 与默认 `h3` 1.17em（16.38px）全部归到五档 11/13/14/26/27；`check-web` 91/0。
- 根因兜底：`web/src/model.js` `stateFromCfg` 对数组 `cfg.skills`（`skillsSeen`）不再当槽对象写入。
- 全量验证见 §0.5 同类命令。复跑探针前先 `node tools/build-standalone.mjs` 再 `desktop\build.cmd`，保证 dist 与 `bin\...\web` 同哈希（本轮已重建并重跑 `probe-desk-acceptance`）。

### 0.8 游戏内读出数据对拍（DeskrawlProbe 归档，2026-12-29 晚）

- 数据：`C:\Program Files\Steam\steamapps\common\Deskrawl\BepInEx\config\DeskrawlProbe\` 下两份归档（小怪海 1450 事件 / 14.8s / 28 目标；木桩 2907 事件 / 87.1s / 1 个 TrainingDummy）。详细对拍见 `.audit/team/REPORT-readout.md`。
- 读出面板与视频 2 的配置 A **不是同一套**：main 797.15、电 259.125 / 火 160、强力 152、对健康 434.72 / 对受伤 359.72、CDR 44.89、costRed 36.545、manaMax 120、regen 14.4、攻速 28.75。70 天赋 = live pna 8 条 37 点 + 池子反推 5 条 33 点（int10 / manaflow5 / flameward2 / stormexec10 / manaregen6）。6 符文全 `SorcererSetRune3`（唤雷者）Lv6 → 4/6 件溅射 + 闪电球全开，`s_storm` Lv22。
- **勘误**：当前 70 天赋是**点燃**（ignite）不是静电充能（static）——读出里没有静电来源。上一版按「静电 10 层」得 4.667M 基线并称「前 10s 吻合」是假吻合（4.667 = 2.334×2.0）。按正确天赋，引擎单发大雷白 2.334M、暴击 16.31M（无光环）/19.58M（带光环暴伤），观测 p50 6.18M / 45.55M → 差 2.3–2.8×，无法用单一「清算」因子闭合。
- **根因 = 读数欠己方/目标状态**：探针 capabilities 里 `statuses:false`（cast/resources/geometry/lightweight_sampling 也 false），manifest 警告第 5 条明说 buff/status/判定未实现、snapshots.jsonl 为空。己方缺：清算层数、烈焰光环 buff、充能指环法力充盈、药水/奥术动能；目标缺：灼烧层数/覆盖、易伤、条件伤（conflag 8 → 对燃烧 +96%，但读出 gear.vsBonus.burning=0）。对拍前应先把探针扩到 v0.2：伤害事件两侧状态 + 资源 + 施放；否则只能拿假设补状态，无法验收。
- 施放节奏逐拍吻合：164 个施放窗（158×3 击、5×6、1×2）间隔恒 0.500s、3 击隔 0.1s；整场只有 StrongAttack3 + Burn（0 普攻/0 特殊），风暴 2 发/s 占满 GCD → 与「蓝量没耗尽」相符。
- 三个引擎缺口（读出实证）：① **唤雷者 4/6 件未实现**（`engine.js` 无 `storm_splash` / `storm_ball` 结算）→ 小雷 1485 次/87s = 每雷击 3 个（≈50% 武器伤害的闪电球脉冲）漏算；② **爆燃未结算**（单发 0.00M）→ 火伤 745 次 ≈ 1991 次命中的 37.4%≈35%，合计 48,895M（占 69.9%）；③ **蓝耗/回蓝矛盾**：costRed 36.5% → 31.7/发，164 发 = 5,207 蓝，供给仅 120+14.4×87.1=1,374 → 引擎只能撑 ~40 发，实际全程不断，需重核（可能影响 01/02 的「蓝耗竭→普攻首放」叙述）。
- 未展开：归档 1（28 目标小怪海）用于溅射/多目标与击杀回蓝复核；暴击比 r 中位 7.48 需逐施放窗判「烈焰光环」在场。

### 0.9 新结构（schema 0.2 / 资源快照）实测对拍（`20261229T083521335Z_Sorcerer-70`）

- 读数：1027 条 damage、32.04s、总伤 22.345B（697.4M/s）、单目标 TrainingDummy；`snapshots.jsonl` 2054 条资源快照（玩家 health 7332 恒定、mana 203→218、范围 98–220=120+paragon 14:50×2）。详细见 `.audit/team/REPORT-readout-newstruct.md`。
- 施放：大雷 188 发 = 63 组（62×3 击 + 首组 2 击），**严格 0.50s 一组**；两处 0.95s 空档 = 烈焰光环占槽；无普攻、无新星。每发 −31 蓝（costRed 36.545 ✓）；回蓝 = +37 proc×15 + ~29/s tick×28 + 截断→220，总账支出 1935 / 回蓝 1950（≈61/s）→ **2 发/s 可持续**；木桩无击杀，回蓝来自「命中 proc + HoT + regen」。
- **确认**：唤雷者 6 件闪电球 = 531 发（3 球×3 脉冲×1.96 组/s）、小雷/大雷白字比 0.163≈0.5/3.07；爆燃 = 245 发 ≈ 35%×(188 主击+531 球击) → 主击与球击都触发；暴击率 55.9–57.3% ≈ 51.485+5。
- **引擎仍差**：simulate DPS 49.7M/s vs 697.4M/s（14×）、casts 44 vs 63、avgMana 0.189 vs ~0.86（无闪电球/爆燃/burn → 命中少 → proc 少 → 早断蓝）。单发满清算：大雷白 4.57M vs 5.58M（1.22×）、暴 31.96M vs 41.73M（1.31×）；爆燃白 2.06M vs 12.97M（6.3×，相对大雷 2.32× 需多吃 类型/技能倍率）。候选：精英判定（×1.219 恰好补上白字）、清算上限/每层、易伤、暴伤 +50；**需探针读出 statuses 才能闭合**。
- proc 口径存疑：实测 ~20–30 次/32s vs 964 直接命中×10%=96 → 触发可能只认主击/有隐含冷却（引擎现 154 hits×0.1=14）。

### 0.10 交叉比对：唤雷者 6 件 vs 6 件强击符文（含静电 / 暴露，`20261229T085423985Z` / `20261229T085607168Z`）

- 详细见 `.audit/team/REPORT-xcheck-static.md`；脚本 `.audit/team/xcheck-*.mjs`。两组 live 天赋均为 37 点（conflag8 / conduit6 / static1 / exposure1 / reservoir8 / searing4 / momentum1 / stormmastery8），但 save 侧仍是旧 70 点表与旧符文存档，pools 也按旧表算出 → **面板来源（live vs save）待裁决**。
- 实测：A（唤雷者 6 件）489 条/25.58s/5.274B，大雷 71 暴（p50 46.70M）+55 白（5.80M），小球 203 暴（7.32M）+144 白（0.9495M）＝8.26 球/施放；B（6 件强击符文，s_storm 22→36 级 / 307%→412%）207 条/36.08s/5.105B，大雷 101 暴（44.41M）+90 白（6.057M），无小球。**唤雷者 6 件闪电球实测成立**：9 球/施放（3 击×3 脉冲），小/大白字比 0.1637 ≈ 50%/307%=0.1629。
- 引擎：cfgFromMemory 只给面板（runes/equippedSets/legendaries/talents 全空）→ simulate 4M/s；手工补齐天赋+11 传奇+套装后单发期望/主击 A 14.51M（静电6层）/18.14M（10层），B 12.00M/14.99M；A/B=1.21，实测每击均值 28.85M/26.3M（1.10）。绝对量两组同差 ~2.0–2.2×，候选：静电 6→10（×1.25）、vs 未含精英/灼烧（×1.35）、实测暴击率 58% 与暴伤 8.05（引擎 51.5%/6.99）、清算层数（默认 0，实测随时间爬升 ×1.4–1.5）。**未闭合**。引擎缺口：未实现 storm_ball/storm_splash flag；未消费 cfg.runes/equippedSets；静电/清算未动态叠层；manaMax 120 vs 实测 220；A 出现 0.35/0.40/0.55/0.65 等非 0.5 施放间隔待解释。

### 0.11 把读数蓝量代入引擎单发（2026-12-30 凌晨，`REPORT-readout-fit.md`）

- 四份含资源快照归档，逐事件用 `before.mana/220` 作 `cfg.manaFill`：单发白字基准 fill 0.923→2.30M、fill 0.012→2.12M；律动必须加（`paragon {'13':37,'4':50,'14':50}`）→ 模型暴击率 56.485% ≈ 实测 56.80%（不加 51.485% 差 5.3σ）。
- 实测/基准 R：A 白 1.81→2.66→3.05→3.39（k0→k8→k30→k43），暴 2.07→3.16–4.18；**不是 1 也不是常数**，超出 ±10% 浮动。
- 单发乘数：vulnerable ×2.214（vs +150 与 taken 1.3 合计）、elite ×1.307、burning ×1.107、静电线性 (1+0.1×层)、清算 1.0125^n（须 cfg.reckoningStacks）。
- 判断：蓝量已能代入（fill 修掉）；剩余 ×1.6→×3.6 是层数（静电/清算/易伤）——单发静态算不出，需要逐事件反推层数轨迹后回灌 simulate。

### 0.12 单发动态输入（引擎 + web 单发页，2026-12-30）

- 引擎 `_singlePrepare` 接动态量 opts：`manaFill` 0–1（充能指环 → all += 50×fill）、`reckoningStacks` 0–50（魔翼之锤暴击叠层 ×1.0125^n）、`brittleStacks` + `brittleZone`（crit 暴击区 / taken 受伤区）、`aura` + `auraLevel`（烈焰光环）、`momentum`（T40 → 基础攻击 basic 池 +40%）、`potionBuff`（穿战饮腰带时 all +35%）；`singleShotStateCosts` 同步透传；`tools/invariants.mjs` 新增 16.11 段（175/175）。
- web：单发验算页左侧「验算条件」新增「动态量」区（蓝量充盈 %、清算层数、脆裂层数 + 作用区、烈焰光环开关 + 等级、奥术动能、战饮，共 8 控件 + 恢复默认；默认蓝量 100% / 其余 0 关）；`App.single.dyn` 进入 `ensureSingle` 签名与 `opts`/costs；验算台单发口径复用同一 `singleDynHtml` + `singleDynOpts`。口径文案写明：这一发命中瞬间的具体值，引擎不推算层数、不乘覆盖率。
- 验收：`node .audit/team/probe-single-dyn.mjs` 14/14（默认总伤 1678.0 万；蓝量 100→50 ×0.9487；清算 10 层 = ×1.0125^10；脆裂 10 层暴击区 ×1.0715、切受伤区 ×1.5；光环 L10 / L5；奥术动能普攻 ×1.400；战饮；混合动态量界面值 === `Engine.singleShot` 直算 163,851,609；静电 0→10 层 ×2、清空回缺省；只装备 `vessel`/`souldevour` 后真气 5 层平伤 +11、近敌 5 全伤 +15）；`flow build` 8/8、`flow verify` 25/25、`flow visual` 254/0。
- 补全（同日）：动态量区 11 个控件 —— `stacks` 静电层数 0–10（空 = 缺省：有 `static` 天赋按 6 层上限参照、否则 0）、`chi` 真气层数 0–30（仅 `vessel` 无尽流之器：平伤 +2.2/层）、`near` 近敌数 0–10（仅 `souldevour` 噬魂肩甲：all +3%/敌）。`App.defaultSingleDyn` 默认 `stacks:null, chi:0, near:0`；`ensureSingle` 归一化（`stacks` 空串/NaN → null）；`onSingleDyn` 空串 → null；`singleDynOpts` 透传 `stacks/chi/near`。
- 02 同步：AI 执行版故事 6 + 维护台账 r6/r7；人读版补「单发动态量」段并补三计数。

### 0.13 全装读数追平：修棱彩之心二次乘 + 爆燃暴击/类型伤同源（2026-12-30，会话 main）

- 读数复核（新全装归档 `000547012Z`）：单发基准与实测差 ~1.37×（大雷/小球/爆燃同形）→ 两处引擎与真源不一致：
  1. **棱彩之心 ×1.25 已写进面板/读数池**（`gear.eleBonus.lightning` 259.125 = (167.3+40)×1.25；用户裁定「加成直接塞面板，计算时无需再乘」），引擎旧实现又在 `eleMultOf` 里乘一次（元素区 6.105 应为 5.458）→ 移除 `fx.eleMult → eleMultPct` 施加（`S17` 改为「乘子已在面板，不再另乘」；`S19` site 同步）。
  2. **爆燃（`t_detonate`）吃源技能 type 伤**（强击 `typeBonus.strong` 2.52）**且暴击与主命中同源**（cdLightning 等）→ `hitZones` 增 `critRef` 参数、`_singleTriggers` 传 `ab` 给 `TRIGGERS.detonate`。读数核对：爆燃白与主命中 Q 相同（1.61 vs 1.627→修后 1.80 vs 1.82），爆燃暴击旧 Q 1.82 独立于主命中 1.63 的偏差消失，修后同 Q。
- 影响：全装读数 Q 从 1.63–1.67 → 1.82–1.87（仍差 ~1.8×，见 §1）；CONFIG_A 默认周期 DPS / 单发期望等既有引擎输出随之下移（元素区 −11.9%）。
- 修改文件：`engine/engine.js`（`applyLegendary` 不再施加 `fx.eleMult`；`eleMultOf` 只做加算；`zoneSet` 加 `critRef`；`detonate` 加 `type`；`_singleTriggers` 传 `ab`）、`tools/invariants.mjs` 第 26 组重写、`truth/claims.json` S17/S19、01 人读版 §2.3.4 + AI 执行版 C65 + 两版台账 r52。
- 验证：`flow build` 8/8、`flow verify` 25/25（invariants 176/176）。
- 待办：「只有武器」归档用户已删（回收站无：`$I0ZF8NU`/`$IKA841S` 是两份 12 件全装），等重录只留 `AncientDivineMace2` + 爆燃树；§0.9/§1 中旧双算下的数字（如 39,867,142 DPS、smoke-build 的 474,896 等）需在下次 build/gate 后重取。

### 0.14 读数闭合：铁面暴君之盔独立 ×1.6/×1.3、清算线性只乘白字、唤雷者 6 件闪电球（2026-12-30，会话 main）

- 数据：`DeskrawlProbe 0.5.0` 两台归档（`20261230T005322881Z` 全装 0 天赋 1130 直击；`20261230T005441804Z` 全装+爆燃树 2505 直击 + 161 灼烧跳）+ `native-operands.jsonl` 9 类钩子。
- 闭合链（逐跳 100% 落在 [0.9,1.1] 浮动带）：`amount=round(vn.result×player_bpv×bpy×gcr×rand)`；`vn.result=bov×vm×critM`；`bov=round(base×scaling)`；`player_bpv=(1+对健康+对受伤+对精英 [+0.96 灼烧]) ×1.6`（×1.6 = 铁面暴君之盔精英档；`character_bpv` 是不含专属的那部分）；`bpy=1+强击1.52+0.0125×清算层数`；`critM(强击闪电)=1+3.53+0.96+1.5`（光环 +1.4；光环同时 +10pp 暴击率）；元素区 `vm`：闪电 = `1+all+电伤×1.25`（棱彩在池里）。
- 三项引擎改写（已落，S27/S34/S35 + invariants 16.11/32/33 组）：
  1. 铁面暴君之盔专属词条 = 独立乘区（精英 ×1.6 / 普通 ×1.3，乘在条件伤区末尾）；面板 80.5% 是该盔普通词条、不含专属 → 不再 add 进 all 池。旧 12-25 头盔专项（33,360→66,818）在新模型下按普通档 ×1.3 得 67,610（r=0.988）、按精英档 ×1.6 得 83,208（r=0.803）→ 该次档位需按新模型重判，旧「all+=60」结论作废（旧锚点降为参考）。
  2. 清算（AncientReckoning）= 每层武器白字线性 +1.25%、平伤不乘：`wd×(1+0.0125×层)+flat`；旧 (1.0125)^n 乘算作废（50 层高估 +11.4%，且旧实现还乘了平伤）。
  3. 唤雷者 6 件：闪电风暴每次施放额外 3 个「闪电球」= 50% 武器白字（闪电）、与主击同乘区、独立跳字暴击；球/主 = 50/307 = 0.1629。4 件套溅射未建模（U18）。
- 验证：`flow build` 8/8、`flow verify` 25/25、`flow visual` 见 §3、`flow ship` 33/33。
- 未决：U18（唤雷者 4 件套溅射）；4/5 件配置未实测；在场读数全是 6 件。
- **对账（m15658「回头对账」）**：充能指环从全伤池改 `Player.bpz` 法力项（`bpz += 0.5×clamp(法力/最大法力)`，进 `bpy = 1 + 类型伤 + bpz` 括号，与强击 152% 同池加算；旧「`all += 50×fill`」作废）——`engine/data.js` charged `fx {bpzMana:50, manaFill:true}`；`engine.js` `applyLegendary` 记 `s.bpzMana`、`zoneSet` 的 type 区 `(1+((类型伤||0)+(bpzMana||0))/100)×aoe`、`aggregate` 的 `cfg.manaFill` 缺省（单跳 1 / 周期 0.7）；`invariants` 动态量测试改断 type 区（fill 0/0.5/1 → +0/+0.25/+0.50）、第 32 组改 type 2.82/2.32/2.57 + element 2.573；`truth/claims.json` S29 重写（探针 `2.82/2.32/2.57/2.573`）、S31/S33/S34 同步、`truth/unresolved.json` U17 改写；01 §14.5（U17 段 + 两版 r53 行）、02 两版动态量文案（story 6）、实测总登记（顶部 12-30 横幅 + §四/§六/§9 共 9 处）、`tools/coverage.mjs` FX_KEYS、`web/src/calc.js`/`views.js` 文案。`node tools/reconcile.mjs` → 98/98、探针 90 通过/0 不符。

### 0.15 08:54 读数收口：bridge 两处修（法力上限基值、0 天赋回退）+ 引擎 vs 读数 Q≈1.00（2026-12-30，会话 main）

- 用户「引擎改对」→ `.audit/team/nat-engine.mjs`：`bridge.cfgFromMemory(manifest.build)` → `Engine.singleShot` 逐事件对比 08:54 两档（A `20261230T005322881Z` 全装 0 天赋；B `20261230T005441804Z` 全装+爆燃树 70 点）；状态取伤害事件前快照（aura/belt/momentum/burn）。
- 修 `engine/bridge.mjs` 两处：
  1. `gearFromRawModel` 补 `base[14] = bases.maxMana`（100）——池里只有加项，缺基值 → 修前 A/B `gear.manaMax` 只有 120/100、`gear.main` 少 40（reservoir 的 0.4×maxMana 只按 120 算 48）；修后 200/220、699.15/837.15（与读数闭合的 int 一致）。
  2. `cfgFromMemory` 的 talentPts/equippedSet 回退：`if (liveTalents.length)` → `if (liveTalents.length || live)`——「0 天赋」是合法读数，旧逻辑回退到 `save.AllocatedTalents`（旧爆燃树 70 点）→ A 档多算 reservoir 转换（gear.main 739.15 错）。
- 修后对拍（`node .audit/team/nat-engine.mjs`）：A 档 Q 中位 大雷暴 1.012 / 大雷白 0.996 / 小球暴 1.002 / 小球白 0.989；B 档 1.001 / 1.005 / 1.002 / 0.993 / 1.000 / 1.002（含爆燃暴/白）——p10/p90 ≈ 0.92/1.08，与 U(0.9,1.1) 理论分位一致。暴击率：光环开 193/311=62.1%（=51.485+10）、关 202/416=48.6%（=51.485，z≈−1.2）。
- 注：A 档（0 天赋）31 条火直击 = 烈焰光环（`source-6`，0.23–1.89M），不是爆燃；B 档火直击 618 条走爆燃（中位 80M）。
- 验证：`flow build` 8/8（重建 dist/skill，否则 parity 报 bridge 旧）、`flow verify` 25/25、`flow visual` 见 §3。

## 1. 关键未决（P0）

- **技能轴：次数全等、时序未逐位吻合**（实测 119 强击 / 25 普攻@30.9s / 7 光环 / 0 新星；引擎 119/25/7/0 全等）。机制层解释对（GCD 0.75、castLock 0.5、普攻 0.883、强击 0.5s 连发饿死普攻）；剩余差异：首普攻 19.95 vs 30.86、前段蓝量早吃紧、70–77 s 长空档 → 回蓝参数（护肩触发链的 10%/0.2 s ICD 期望预算、击杀计数时机）待校准；不得引用为「逐位复现」。详见台账 §9.2(h) ⑤ 与 `.audit/team/REPORT-axis2.md`。
- **真游戏运行中内存成功路径未实测**：`--fixture=save` / `--fixture-file` 覆盖成功链，`--fixture=memory` 在无游戏时正确返回 `no-process`；真运行中进程读取仍需实机跑一次。本轮从主会话直启 Release exe `--fixture=memory` 仍 `no-process`（子进程 Toolhelp 只枚举 34–38 个、OpenProcess 对游戏拒绝访问；`.audit/team/probe-lead-real.json` 留证），CUA 启动未获授权（`APP_ACCESS_TIMED_OUT`，不再重试）→ 成功链由真内存 cfg 夹具（`.audit/wv/fixture-wrap.json`）+ mock + 静态只读审计覆盖。
- **内存导入写回范围有限**：面板 `gear` / `skills` / `skillLevels` 写回，场景保留；`talents` / `legendaries` / `gems` / `gearBuild` / `runeSlots` / `minionId` 仍被清空/归零，12 件装备、仓库、属性池未进 state。完整修复需 `engine/bridge.mjs`（cfgFromMemory 返回 `skillsSeen` 数组而非槽对象；补读天赋/宝石/仓库）或 `web/src/model.js` 扩展。本轮对非槽 `skills` 做「保留当前技能栏」兜底。
- **乘区归属**：取舍台未做逐乘区拆分表（需引擎暴露中间量），现以差异 chips + 逐技能构成差 + 门控归因 + 四段结论呈现。
- **场景字段**：`distGate` 为新增场景字段，旧导出无该字段默认 true；`enemySize`/`playerSize` 为假设（真源未读出）默认 0.5。
- **桌面端环境**：未装 WebView2 Runtime 的机器未实测（本机 159.0.4402.78）；首次 `dotnet restore` 需 NuGet；`OpenFileDialog` 未自动点选（其后链路由 `--fixture=save` 覆盖）。
- 旧 `Views/*` 保留编译（被 `build-skill` 等工具与旧自检引用），不再被主窗口展示。
- 机制未决：SizeRadius（Re/Rp）未测；视频2 距离 d（新星 0 次 vs 烈焰雷电 25 次 → 窗口 d∈(1.1(4.5+Re), 1.1(8+Re)] m）；视频2 静电来源；视频2 82–130M 段合计来源；灼烧跳字残差 r 0.83–1.21。
- 故事 7 原生药丸界面配图待补（当前靠 `tools/visual/gate.mjs` 的 WPF 9 路由截图与对比卡）。
- **读数对拍（已闭合，留档）**：2026-12-30 原生算子读数（`native-operands.jsonl`）把直击链逐跳闭死（全装两档 1130/1130、2505/2505）；已落引擎 S27（头盔独立 ×1.6/×1.3）、S34（清算线性只乘白字）、S35（唤雷者 6 件闪电球）、S17/S19（棱彩不二次乘）、r52（爆燃同源）。未决只剩 `U18`（唤雷者 4 件套溅射未建模）与 4/5 件配置行为；详见 `.audit/team/` 的 nat-* 脚本与 `REPORT-readout*` 系列。

## 2. 下一步

1. （下一阶段）按用户计划全面开始各技能组/各天赋实测：等用户送新一轮读数归档后再跑 `nat-*` 同款闭合；当前先用 `nat-*` 校验器做回归
2. 实机跑一次桌面端「读取游戏构筑」真实内存成功链（运行中游戏 → 成功导入 → DPS 新基线），并把结果写进台账（本轮受环境限制未测）。
2. 补 `engine/bridge.mjs` / `model.js`：`cfgFromMemory` 的技能栏/天赋/宝石/符文/仓库字段与 state 对齐，让内存导入完整写回（当前只写回面板 gear/skills/skillLevels）。
3. 用实测法力曲线继续校准击杀回蓝链（护肩触发频率 / 击杀计数时机 / 护腿 HoT 覆盖；`.audit/team/REPORT-axis2.md` §6）。
4. 补测清单见台账 §7（SizeRadius、距离 d、静电来源、82–130M 段合计、灼烧残差等）。
5. 补故事 7 原生药丸界面配图；补 `图/` 目录旧 `桌面-*` 图的归档说明（或移入 `图/历史/`）；可选：取舍台逐乘区拆分表（需引擎暴露中间量）。

## 3. 验证基线

```bash
node tools/flow.mjs build    # 产物（web 单文件 / knowledge / skill）
node tools/flow.mjs verify   # 全量门禁
node tools/flow.mjs visual   # 视觉回归（web 9 路由 + WPF 9 路由；需 Chrome + WebView2 Runtime）
node tools/flow.mjs ship     # 提交前：build + verify + fresh
build.cmd                    # 两前端一起建（桌面端可 --shot）
desktop\publish.cmd <dir>    # 单文件发布（随包 web\ 目录）
```
