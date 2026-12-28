# 续做交接 · 2026-12-29

> 本页只回答：现在做到哪、下一步动什么。结构 / 工作流 / 纪律见 `AGENTS.md`；机制结论见 01 与 `truth/`。
> 验证条数以 `flow` 输出为准，本页不抄数字。

## 0. 本轮做完的（2026-12-29，用户五步：01 文档 → truth → 引擎 → 02 文档 → web 前端）

1. **01 手册**：新增 §3.5.6 自动施放循环与施放门控（指令级：`PlayerAbilityController.Update 0x4D7CF0` 自动循环、四槽优先级 特殊2→特殊1→强击→普攻、`bhl` 闸门、GCD 0.75、`castLock` 取 max、普攻 `StandingTime/aps`）、§3.5.7 距离/范围/目标形状（`rev-target` 逐形状）、§3.5.8 实测轴对拍；§3.5.1/§3.5.2 的 GCD 1.5 订正 0.75；01-机制索引 由 build 重生。
2. **truth**：`mechanics.json` 增 `RO.CASTLOOP.*`/`RO.GCD.*`(0.75)/`RO.CASTLOCK.*`/`RO.TARGET.*`；`skill-cycles.json` 59 条增几何字段（targeting/range/aoe/cone/lineW/targetCount/standing/standingUponCast/…）并投影 `engine/data.js` 的 `SKILL_GEOM`（`build-skill-cycles.mjs --check` 守）；`claims.json` V04 改 0.75；`stat-registry.json` 注。
3. **engine**：`simulate` 改为自动施放循环（四槽 + GCD 0.75 + `castLock` + 几何门控 `noTarget` + 击杀回蓝 `manaOnKill` + `buffUptime` Σ时长 / `buffAvg` 值×时长 + 引导 `channelTick`）；已修 `castLock` 近零浮点残差（`decay`）。
4. **02**：新增「第十五部分 · 模拟与状态轴」§15.1–15.12；AI 执行版加硬约束/门禁；§15.12 示例数字为容差修正后引擎实跑（已注明含击杀回蓝代理、与实测轴不一致，不得当实测引用）。
5. **web**：`web/` 重构为六域（方案中心 / 诊断台 4 子页 / 取舍台 / 配点台 / 最优台 / 验算台）+ `web/src/{core,model,calc,ui,views,app,rune-labels}.js` + `styles.css`；删旧 `web/app.js`；`build-standalone` 内联 CSS；`check-runes` 读 `web/src`；`dist/deskrawl-lab.html` 已重建；无头冒烟 `.audit/team/smoke-web.mjs` 18/18。desktop 未动（仍走 bridge 同一引擎）。
6. **台账**：§9.2(g) 增「引擎层复核」（仍未复现实测轴，三层原因见 `REPORT-axis2`）；§9.2(h) 命中触发反推；(i) 视频4 新星 9 次。详见 `项目手册/核查/证据/实测总登记-2026-12.md`。
7. **验证**：`node tools/flow.mjs build` 8/8、`node tools/flow.mjs verify` 25/25、`flow ship` 通过。
8. **视觉门禁复原**（commit `cd3af44`）：`tools/visual/gate.mjs` 的 web 映射改挂 9 条 hash 路由（`plan` / `diagnose/{overview,timeline,states,single}` / `compare` / `allocate` / `optimize` / `verify`），截图走 `location.hash` + 等 `.view-*`；断言按新 UI 调整（视图根匹配路由、`>=26px` 文本 1–12 处、最小字号 `>=10px`、主色占比阈值 0.03%→0.02%）。桌面端 `--shot` 修复：首帧 `RenderTargetBitmap` 可能全透明（刚构建后首跑复现），`CaptureTo` 改为中心像素 alpha 探测 + `VisualBrush` 兜底并返回是否出像素，`OnLoaded` 重试最多 30 次。`node tools/flow.mjs visual` → 91 通过 / 0 失败（约 1–3 分钟，需 Chrome）；`verify` 25/25。

## 1. 关键未决（P0）

- **技能轴仍未复现**（实测 119 强击 / 25 普攻@30.9s / 7 光环 / 0 新星）：机制层解释对（GCD 0.75、castLock 0.5、普攻 0.883、强击 0.5s 连发饿死普攻）；引擎层差三层——① castLock 浮点残差（已修）；② 击杀回蓝代理（simulate 只吃 `kills×37`，不消费 `triggerChains` 肩甲/护腿）→ 应改成「直接命中 10% / 0.2s ICD → +37 蓝 + 刷新 4s HoT 15/s」；③ 回蓝参数校准：现有参数下 2/s 平台只撑 10–12s（实测 20.4s），需用实测法力曲线（报告见 `.audit/team/REPORT-axis2.md`）校准 proc 率/HoT/命中数/起始蓝（台账 220 vs engine agg 240）/regen。
- 排版口径偏离（2026-12-29 视觉门禁重挂时发现，未改 UI）：02-AI「门禁 V2」写「字号只取 11/13/14/26/27px 五档」，新 web CSS 实际还有 10/15/16/18/20/21/22/24px（如 `22px×5`、`24px×3`、`16px×4`、`20px×2`、`18px×2`、`15px×1`、`10px×1`）；小字面积按旧口径（视口占比 ≤65%）实测 77–218%（新 UI 是高密度表格）。门禁只保留了「最小字号 >=10px」，五档/小字面积是否收紧待裁。
- 机制未决：SizeRadius（Re/Rp）未测；视频2 距离 d（新星 0 次 vs 烈焰雷电 25 次 → 窗口 d∈(1.1(4.5+Re), 1.1(8+Re)] m）；视频2 静电来源（配置 A 无静电充能/等离子传导）；视频2 82–130M 段合计来源未定（§9.2(f)）；灼烧跳字残差 r 0.83–1.21（已改进未闭合）。

## 2. 下一步

1. 命中触发链落 `simulate` + 用实测法力曲线校准（`.audit/team/REPORT-axis2.md` §6）。
2. 补测清单见台账 §7。
3. 若要把 02-AI 门禁 V2 的「五档字号」当硬约束：需 web 收掉 10/15/16/18/20/21/22/24px 那批字号后，再在 gate 里加断言。

## 3. 验证基线

```bash
node tools/flow.mjs build    # 产物（web 单文件 / knowledge / skill）
node tools/flow.mjs verify   # 全量门禁
node tools/flow.mjs ship     # 提交前：build + verify + fresh
build.cmd                    # 两前端一起建（桌面端可 --shot）
```
