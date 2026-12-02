# AGENTS.md — 给 AI 协作者的项目须知

Deskrawl 伤害计算器。纯 ES 模块 + 单文件产物，**没有构建系统**（不存在 `package.json` 的 build 脚本，一切靠 node 直接跑）。

产品目标：**任何技能的单跳伤害能精准算出来**；周期 DPS 是下一步。

这里只写「会让工作跑偏」的事。数值口径的完整规则在 `SKILL.md`，前端与工程规范的完整规则在 `CONTRIBUTING.md`。

## 一、动手前先读对应的那份

| 你要改什么 | 先读 |
| --- | --- |
| 数值、词条、传奇、符文、仆从、敌人 | `CONTRIBUTING.md` → §数据扩展 |
| 引擎、求解器、乘区、DoT | `CONTRIBUTING.md` → §数值口径红线，再读 `SKILL.md` → §四 |
| 前端交互、页面布局 | `CONTRIBUTING.md` → §前端约定 |
| 桌面端（WPF）任何改动 | `src/Desktop/ARCHITECTURE.md`，再读 `CONTRIBUTING.md` → §8 桌面端开发 |
| 回答用户「这一发打多少」 | `SKILL.md` → §四 §五（**必须先问后算**） |

## 二、数据分层（唯一真源）

| 层 | 文件 | 规则 |
| --- | --- | --- |
| 数值真源 | `deskrawl-damage-lab/data.js`、`affix.js`、`runes.js`、`minion-data.js` | 改数值只改这里 |
| 算法 | `deskrawl-damage-lab/engine.js`、`solver.js`、`combo-solver.js` | 机制变了才改，改动前后跑回归。**单跳口径的唯一落点是 `engine.js` 的 `singleShot`/`singleShotAll`** |
| 桌面桥 | `deskrawl-damage-lab/bridge.mjs` | 只是 stdio JSON-RPC 的薄封装，**不许在这里写任何计算**；桌面端（`src/Desktop/`）同样不许实现算法 |
| 生成物 | `deskrawl-damage-lab/agent/knowledge/*.md`、`agent/kb.json`、`agent/kb-data.js`、根目录 `deskrawl-lab.html` | **禁止手改**，只能由脚本生成 |
| 产品文档 | `README.md`、`CHANGELOG.md` | 面向玩家，不是给 AI 的规则 |

## 三、改完必跑（顺序固定）

```bash
node deskrawl-damage-lab/agent/tools/build-kb.mjs            # 重建知识库
node deskrawl-damage-lab/build-standalone.mjs                # 重建根目录单文件
node deskrawl-damage-lab/agent/tools/calc.mjs --check        # 必须 PASS
node deskrawl-damage-lab/agent/tools/invariants.mjs          # 必须全通过
node deskrawl-damage-lab/agent/tools/test-brittle.mjs        # 必须全通过
node deskrawl-damage-lab/agent/tools/reconcile.mjs --write    # 对账表：探针/落点/台账三项全部不能红
node deskrawl-damage-lab/agent/tools/ability-pct.mjs --check    # 技能倍率 × 真源表
git status --porcelain                                       # 必须干净
```

**不要拿 `git diff --exit-code` 判断产物是否同步。** 在「产物已改、还没提交」时它必然非零，会把真问题淹掉。可靠判据是幂等性：对四个产物取 SHA256 → 重跑生成 → 再取 SHA256，必须逐字节相同。

`CONTRIBUTING.md` 里写的条数（曾经是 38/38、67）会过期，以实际输出为准，只要求全通过（当前 78 条）。改完引擎或数据还要顺手跑一次 C# 构建：`cmd /c "src\Desktop\build.cmd"`。

## 四、高风险改动

改 `engine.js` 的 `simulate` / `aggregate` / `rankAffixes` / `findAb` 副作用、或求解器评分口径时：

```bash
node deskrawl-damage-lab/agent/tools/baseline.mjs --save .workbuddy/baseline-before.json   # 改之前
node deskrawl-damage-lab/agent/tools/baseline.mjs --compare .workbuddy/baseline-before.json # 改之后
```

`--compare` 只打印 diff、不做通过判定，也**不进 CI**，所以必须人工逐项确认每一个差异都在预期内。

## 五、数值红线（最高优先级，用户 2026-11-30 重申）

- **单跳口径**（「这一发 / 这一段打多少」）：**禁止乘任何覆盖率**。所有对敌状态、所有状态层数、暴击与否，一律取命中瞬间的 0/1，并且**必须由用户逐项确认**之后才能给数。
- **周期口径**（秒伤）：按对敌模型取简化覆盖率，易伤 / 健康 / 受伤 / 减速 / 定身 / 远距 / 静电层数 / 脆裂层数**一视同仁**处理。
- 两条口径**绝不混用**，界面上也必须分得开。不许说「45% 易伤覆盖 = 这发吃 45% 易伤」。

## 六、禁区清单（都是踩过的坑）

1. 手改生成物。
2. 同一信息开两个可写入口 ——「这里改了那里没变」的结构性病因，改数据模型，不要加同步代码。
3. 用 `cfg.setId` + `cfg.setCount` 套符文套装效果 —— 套装只能由六槽符文逐件统计 2/4/6 触发。
4. 把传奇做成独立开关面板 —— 传奇身份只存在于 `gearBuild.slots[].leg`，`legendaries` 是派生只读视图。
5. 把游戏内面板总值填进 `cfg.gear` 再叠 12 件装备 —— `cfg.gear` 只是「装备之外的面板」，与 `gearBuild` 是**加算**。
6. 让 `simulate(cfg)` 写回入参 —— 反复打分时数值会一路往上飘，组合求解/词条边际/自动天赋全都基于反复打分。
7. `weaponDamage = 0` —— 它是三态字段，`0` 必须当「未填」清成 `null`，否则整站 DPS 归零。
8. 猜稀有度词条数 —— 白/蓝/金装的词条数没有真源，界面禁用，不许参与计算。
9. 把「多目标」存成 `hits` —— 会对 AOE 双计数。

## 七、协作方式

- **做完一小块就提交，不要攒**。判据是「能编译 / 能跑 / 能截图 / 验证链绿」，不是「全部做完」。一个页面、一处口径修正、一批数据对齐都值得一个 commit；提交信息写清「改了什么 + 为什么 + 怎么验的」。攒到几十个文件再一次提交，出问题时没法 bisect，也没法回退单个改动。
- 回复用**中文**。数值结论必须带**证据等级**：官方 > 游戏本体逆向（SO 直出）> 社区数据库 > 推断 > 查不到（不编造）。冲突时说清取了谁、弃了谁、依据是什么。
- 给数值之前先跑 `calc.mjs --check`，PASS 是前置条件。
- 临时探针脚本、日志、截图、基线快照一律放 `.workbuddy/`（已 gitignore），不要污染仓库；产品代码只在 `deskrawl-damage-lab/` 里。
- 已证伪的旧值不得写回：静电 5%/层、闪电风暴 225%、仆从被动不成长、旧 199 符文 / 13 套 / 64 传奇。
- 浏览器验证用零依赖 CDP：`.workbuddy/lab/cdp.mjs`（`launchChrome` / `CDP.connect(wsUrl)` / `newPage` / `killTree`）。批量点按钮时要跳过求解器的「开始计算」，否则会卡死。

## 八、四条自检（写在这里，是因为这四条都是用户先发现的）

1. **改字段前先列消费者**。一个 `agg` 字段可能有 5 处读者（`zoneSet`、`dotTick`、`perHitTable`、乘区面板、bridge），改完只测一处等于没测。动作：`rg "<字段名>" deskrawl-damage-lab/ src/Desktop/`，逐个确认，再跑链。
2. **口径类改动必须端到端对拍，不能只看单元测试**。至少要有一次「真实存档 / 真实面板 → 引擎 → 数字」，两边对不上就是错，测试全绿也没用。判据是数字，不是断言。
3. **界面上的数必须能从面板复核**。用户能一眼看出「暴伤 150%」「腰带没护甲」「巅峰加了 17 敏捷」这类错，而我常常只看自己的模型自洽。动作：每次动数据模型，拿一张真实面板截图逐格对。
4. **不确定的东西不许写成结论**。宁可写「查不到」，也不许把反推值当已知（我曾把 340% 的共享模板当成英勇打击的倍率报给用户）。数据只有两种状态：有真源路径，或明确标红待查。

**每轮结束前问自己三句**：这一轮有没有「我以为对、其实没验证」的地方？有没有让用户替我发现本该我自己发现的事？断点写清楚了吗（`.workbuddy/HANDOFF.md`）？
