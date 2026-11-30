# Changelog

## Unreleased（前端信息架构与引导整理）

### 重构
- **导航按使用流程重新分区**：配装（角色/装备/天赋/仆从/方案）→ 结果（总览/伤害计算/技能轴）→ 优化（装备取舍/最优解）→ 资料。把「装备取舍」与「最优解」两个决策工具归到同组。
- **去重**：删除顶部状态栏与 header「配置」重复的「存档管理」按钮、与抽屉内重复的「复制分享码」按钮（分享只保留抽屉一个入口）；「示例构筑」按钮改名为名实相符的「上手引导」（其实际行为是重开引导条，不直接载入示例）。
- **口径切换收敛为单一入口**：删除技能轴页的 `zoneMode` 切换（它与伤害计算页 `dmScope` 绑同一状态却不同步顶部徽标，是真 bug）。技能轴页乘区块固定为周期期望、只读展示，单跳验算只在「伤害计算」页；静电输入明确标注「周期静电层数」，与单跳静电区分。
- **引导补全**：onboard 从 3 步扩为 4 步，补上「伤害计算选口径（单跳须逐项确认状态）」；单跳默认全开时，结果区明确提示「全开上限参照——这不是你确认过的状态」并引导逐项核对，不再误标「已确认」；技能轴页加指针引导到伤害计算页。

### 验证
- 纯前端改动：引擎零改动，`calc --check` PASS 183541、`baseline --compare` diffs=0、`test-brittle` 全通过；`node --check app.js` 通过；HTML 12 导航与 12 页面一一对应、div 标签闭合；standalone 重建后内联结果一致。

## Unreleased（技能轴逐跳落轴 · P2）

### 重构
- **引导技能逐跳落时间轴**：`simulate` 不再在施法瞬间一次性结算 N 跳，而是把每跳按 `channel.interval` 排入 `st.channelTicks`、在各自时刻以 `dealMultiHit(oneHit)` 结算，首跳精确落在施法瞬间第 0 秒。事件 `kind:'channelTick'` 逐跳入轴，前端施放节奏图底部浅点绘制；`channelTickCount` 暴露为诊断值。
- **两条引导裁定落实**：易伤取施法瞬间快照、整次施法所有跳共享（不是逐跳）；静电在闪电+静电充能时按跳序号 `min(max,起始层+i)` 独立叠层。当前 4 个引导技能均物理/冰霜，静电叠层对现有 DPS 零影响。
- **逐跳覆盖点**：`doHit` 新增 `opts.overrides`/`opts.oneHit`，可临时覆盖静电层数与暴击判定、结算后还原，不污染后续跳。周期期望模型下「每跳独立判暴击」的期望＝逐跳都乘暴击期望（数学等价、可复现、不引入随机数），与单跳 0/1 口径严格隔离。
- `SKILL.md` 第四节补充引导技能/技能轴（P2）口径与回归证据。

### 验证
- `baseline --compare` diffs=0（DPS/伤害构成/冷预热单跳/多目标全不变）；`calc --check` PASS 183541；`test-brittle` 全通过。
- s_frostbeam 逐跳实测：6 次施法 ×6 跳=36 跳，首轮时刻 0.00/0.50/1.00/1.50/2.00/2.50s；注入闪电引导验证静电 0→5 层单跳伤害 6311→9466 递增。

## Unreleased（状态口径硬隔离 · P1）

### 重构
- **统一状态视图**：`engine.js` 新增 `makeStateView(raw,{mode})` → `ctx._state`；`stateWeight`/`critChance`/`critDamage`/`takenMultiplier`/`vsMultiplier` 全部只读这一个来源，不再散读 `cfg.*Uptime`。`instant`=用户逐项确认的 0/1，`coverage`=对敌模型简化覆盖率，两条通路彻底分开。
- **暴击判定通路**：单跳可确认「这发暴击 / 没暴击 / 不判定用期望」。`critHit=1/0` 按 0/1 结算，`null` 用暴击期望。CLI `--crit yes|no`，前端三选一。
- **前端状态区/覆盖率区分离**：单跳条件区新增 10 项状态勾选（易伤/精英/健康/受伤/减速/定身/远处/流血/中毒/燃烧）+ 暴击三选一；场景页「状态覆盖率」明确标注「仅周期口径」。两者都进存档与分享码（`singleMask`/`singleCrit` 位掩码）。
- **CLI 单跳状态确认**：`--states vuln,elite,...`（支持 `all`/`none` 与别名）；未带时输出显著告警「按全开上限参照，不能当实战单跳」，JSON 带 `statesConfirmed`/`statesOn`/`critHit`。
- **SKILL.md 强制流程**：单跳问题必须先向用户逐项提问确认状态与暴击，再换算成 `--states` 命令；未确认（`statesConfirmed:false`）不得给数。

### 验证
- `calc --check` PASS（DPS 183541 不变）、`test-brittle` 全通过、四职业 DPS 不变、baseline diff 仍为 44 项（均为 P0 预期改动，无新增）。
- 单跳三档实测：同一技能期望 85349 / 未暴击 51415 / 暴击 164529；`--states none` 裸目标 34554。
- 存档/分享码往返：`singleMask` 与 `singleCrit` 各档位均不丢。

## Unreleased（Skill 工具命令路径修复）

### 修复
- `SKILL.md` 上移到根目录后，内部工具命令仍是 `agent/tools/...` 子目录视角；Skill 被加载后 cwd 为仓库根，导致所有算数工具（`calc.mjs` / `cross_validate.py` / `build-kb.mjs` / `build-standalone.mjs`）定位失败。全部改为自带 `deskrawl-damage-lab/` 前缀的 cwd 无关路径，并移除 `cd` 假设。
- CI 新增两步防回归：从仓库根直接跑 Skill 等价命令；断言 `SKILL.md` 不再含裸的 `agent/` 前缀命令。
- 复盘见根目录 `POSTMORTEM-skill-path.md`。

## Unreleased（多段/多目标口径修复 + 回归基线）

### 修复（用户 2026-11-30 实测裁定）
- **分布型多段**：闪电风暴为「3 下随机分布」——对单集中 3 下、对多分散到 3 个目标，总伤害不随目标数放大。新增 `spread:true` 标记；修复前 count=3 时伤害被错误放大 3 倍。飞刀弹幕/奥术箭雨同类但待实测，暂保持默认。
- **段数解析副作用**：`findAb` 曾把引导技能段数写回共享 data 对象并置 `_prep`，导致 `--hit` 冷启动读 1 段、simulate 预热后读 6~8 段（差 6~8 倍）。改为纯函数 `resolveHits` 按需推导，不修改源数据。
- **同目标双元素 vs 周围溅射拆分**：旧 `extra` 字段混用了两种语义。`s_flamelight` 的 80% 火焰改为 `extraElement`（同目标、无条件生效、各元素独立乘区）；`m_judgment` 的 140% 改为 `splash`（只打周围、主目标不吃）。`--hit` 逐段打印各自元素乘区。
- **易伤窗口诊断**：`st.vulnUntil` 原本写 5 次读 0 次。新增 `simulate` 返回值 `vulnUptimeActual`（技能轴实际易伤时间占比）与 `vulnUptimeModel`（模型假设值）供校准；诊断值不参与伤害计算，周期侧仍取模型覆盖率。

### 新增
- `agent/tools/baseline.mjs` + `baseline-before.json`：固定配置的 DPS/乘区回归基线，含冷启动/预热对照与多目标放大关系，改动前后逐项对比。

### 验证
- `calc --check` PASS、`test-brittle` PASS、四职业标准配置 DPS 不变；基准 diff 44 项均为上述预期改动。

## Unreleased（文档清理与技能层归位）

### 文档
- 删除 18 个辅助 AI 判断的文档：分散在 `agent/references/` 的 6 篇调研/实测记录、根目录 8 篇过程裁决/计划文档、旧的 `deskrawl-kb-merge-pr/`、以及两处旧技能定义/约定文件。这些内容大量过期、互相矛盾，不再维护。
- 根目录新增唯一 `SKILL.md`：合并全部仍有效的真源结论、采信度与口径红线、工具用法和改动纪律；技能层从 `agent/` 子目录归位到仓库根目录，可被 WorkBuddy 直接加载。
- README / index.html / 知识库生成源中所有指向已删文件的引用已清零。

## Unreleased（构建链路与存档一致性修复）

### 修复
- `build-kb.mjs` 停止读取已删除的 `selfBasePct/selfPerLevelPct`：知识库（10 篇 md、`kb.json`、`kb-data.js`）与单文件不再出现 `undefined% + undefined%/级`
- 分享码补齐 5 个此前丢失的字段（gearBuild / runeSlots / minionSynergy / reckoningStacks / gems）与装备的 `cdr`、`weaponDamage`
- `store.js` 宝石孔位上限改读真源 `D.GEMS.SLOT_CAP`，不再走硬编码副本
- 天赋点数上限统一为 70（存档层此前为 90，与求解器口径冲突）；UI 清算锤上限对齐存档层为 30
- `snapshot()` 显式带出 `_preset`，修复存档后装配档位总退回"中配"的问题
- `build-standalone.mjs` 改用 `import.meta.url` 定位，去掉写死的 `/workspace/` 路径

### 文档
- README / SKILL.md / index.html / references 中的过时数字统一为当前真源：70 件传奇、241 符文、20 套、10 篇知识库、静电 10%/层、仆从主动技能不计 DPS
- 版本更迭流程补上 `node build-standalone.mjs` 一步，单文件不再是"改完源码忘了重打包"

### 验证
- `calc --check` PASS，自洽误差 0

## v1.0.0-beta (2026-11-25)

首个公开发布的 beta 版本。定位：**研究型伤害工作台 + 知识库智能体**，非"精确计算器正式版"。

### 数据基线
- 游戏数据版本 **1.1.11a**（Steam 展示号 = 内部补丁 1.0.4，buildid 26606215）
- 真源：Deskrawl-Reverse SO dump（1.0.4，字节级）；官方补丁公告；公开 Wiki / 攻略交叉佐证

### 已实现
- 伤害引擎：基础伤害 × 主属性 × 元素/全伤 × 暴击期望 × 条件伤 × 类型伤 × 易伤 × 减伤；真源乘区与顺序
- 技能：4 职业 × 14 = 56 技能，可按等级缩放，支持"不装备"与特殊技能去重
- 天赋：四棵树 + Capstone 门槛，预算条
- 符文：6 槽逐槽自由配置，套装 2/4/6 自动统计
- 宝石：6 家族 × 7 品级 × 武器/护甲/饰品
- 仆从：被动真源成长（83 条）、10 星协同被动可配置；主动伤害倍率未展开，不编造 DPS
- 传奇：70 件，声明式 `fx` 增量；装备特效图标选择
- 词条：目标装分 400/700/850 一键生成 12 部位词条
- 组合最优求解：黑盒坐标式近似（非严格全局最优），支持锁定任意板块求剩余最优
- 构筑方案：分板块保存/套用；存档用"构筑指纹"而非裸 DPS
- 单文件 `deskrawl-lab.html`：10 脚本内联，零外部请求，可直接双击打开
- 知识库智能体：`agent/` 下 10 篇知识 + SKILL + CLI 工具

### 验证
- `calc --check` PASS；双引擎 5 个标量乘区逐位一致；脆裂/静电专项测试通过
- 单文件由 `build-standalone.mjs` 从源码生成（发布流程必须执行，见 README「版本更迭」）
- 公开资料 QA 交叉验证：模型骨架获独立佐证，三处口径差异按"真源 > 二手"裁决并记录

### 已知边界（发布说明必须保留）
- **未做游戏内端到端黄金 DPS 样本校准**；作者 GUI 交叉校验仅为标量乘区一致性检查，非游戏正确性证明
- 覆盖率、场景预设为典型打法估计值，非实测
- 仆从主动伤害、装备启明、符文重铸、Paragon 未纳入伤害公式
- 伤害 RNG（90%–110%）输出期望值，不模拟随机浮动
