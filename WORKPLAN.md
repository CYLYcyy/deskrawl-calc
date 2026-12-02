# WORKPLAN — Deskrawl 伤害计算器（游戏 1.2.0 / 数据 1.0.5）

> 2026-12-02 重排。主产出是**计算 skill + 游戏数据计算知识库**（根 `SKILL.md` + `deskrawl-damage-lab/agent/` 的 11 篇知识文档、`kb.json`、6 个工具）；WPF 桌面端（`src/Desktop/`）降级为**衍生产物**，只承担验证与演示。上一版以「桌面端可发布」为主线的计划作废。

## 0. 优先级总览

| 级别 | 主题 | 为什么现在做 | 完成判据 |
| --- | --- | --- | --- |
| **P0** | 算法对账 + 未决项清单 + 知识库补全 | 主产出是「算得对」这件事本身；已知 34 件传奇靠折算假设、7 件无法建模、2 个技能基准待面板 | 未决项看板 ≥15 条且每条有用户动作与判定数字；证据清单可一键重跑 |
| **P1** | 知识库与 skill 可用性 | 主产出要能被别人（含没读过仓库的 agent）直接使用 | 冷启动 3 问全过、文档可追溯、工具链一条命令一个入口 |
| **P2** | 桌面端收口 | 衍生产物，只证明「引擎能被界面正确消费」 | 天赋/宝石页可截图、构筑可存读、单文件 exe 无 Node 可跑 |
| **P3** | 周期 DPS | 单跳口径尚未对账完，周期口径现在做等于在沙上盖楼 | 8 种覆盖率各有敏感性区间，且与单跳在界面/文档上分开 |

## 1. 目标锚定：什么叫「第一版可发布」

主判据（P0+P1 完成即达标，**不依赖桌面端**）：

1. 任取一个技能，按 `SKILL.md` 走完「问清对敌状态 → 一条 `calc.mjs` 命令 → 带证据等级的数字」，同一命令两次执行逐位相同（diff = 0）。
2. 每个对外数字都能追到 `data.js` 的字段/行号 + 证据等级；追不到的显式标「推断 / 查不到」，不编造。
3. `OPEN-QUESTIONS.md` ≥15 条，每条写清「现象 → 假设 → 用户在游戏里做什么 → 看哪个数字定论」；0 条只有形容词。
4. `calc --check` PASS、`invariants` ≥90/90、`build-kb` 两遍生成 SHA256 逐字节相同。
5. 冷启动：没读过仓库的 agent 只给 `SKILL.md` + `kb.json`，能答对 3 个问题（含 1 个易伤/静电陷阱题），答案四段结构齐全。

演示判据（P2，不阻塞 skill 发布）：双击 `DeskrawlLab.exe` → 导入存档 → 12 件装备与 6 槽符文自动填好 → 任一技能单跳与 `calc.mjs` 同参数结果差 <1% → 目标机不装 Node 也能启动。

**以下三种情况不算发布**（防止用「能跑」冒充「算得对」）：

- 只有 exe 能双击、数字却标不出证据等级 —— 那是演示，不是主产出。
- 未决项只存在于聊天记录或 `SKILL.md` 的一段话里，没有看板、没有用户动作 —— 下一个人接手会重新猜一遍。
- 拿 `calc --check` PASS 当「与游戏一致」—— 它只证明**模型自洽**（乘区乘积等于 total、预设基准没漂），不证明游戏里真是这个数；武器 DPS 假设就是它验不出的典型。

## 2. 现状（2026-12-02 自己核实的数字）

| 项 | 实测值 | 证据 |
| --- | --- | --- |
| 技能 | 56（4 职业 basics/strongs/specials） | `data.js` 遍历；`calc --check` classes=4 |
| 传奇 | 75：official 29 / modeled 34 / mechanism 7 / none 5 | `data.js` `conf` 字段统计 |
| 符文 | 241 枚 / 20 套（`levelBase`+`levelGrow`，2–5 级为外推） | `runes.js` |
| 宝石 | 6 家族 × 7 级；可镶部位按 `GEMS.SLOT_CAP`（武器 3 孔、头 1、胸 2、戒 1、链 1） | `data.js GEMS` |
| 仆从 | 39 只被动；主动技能 16 只有 Abilities 无 Effects，不计 DPS | `minion-data.js`、`SKILL.md` |
| 知识库 | `kb.json = {version, docs[10], facts}`，facts 是 7 组数组（zones/caps/status/minion/legendaries/minions/gems），**没有 evidence/source 字段** | 读 `agent/kb.json` |
| 未决项 | 散落在 `SKILL.md §六` 与 `data.js` 的 `note` 里，没有统一看板、没有用户动作 | 读两份文件 |
| 验证链 | `calc --check` PASS、dps 183541、`invariants` 78/78、`test-brittle` PASS | 本轮实跑 |
| 桌面端 | 5 页（单跳/全技能/装备/符文/关于）；`TalentView` 22KB、`BuildStore`、`publish.cmd` 已写未接线 | `MainWindow.xaml.cs:102-130`、`git status` |

## 3. 里程碑

| 里程碑 | 包含卡 | 交付物 | 验收命令 | 依赖 | 风险 |
| --- | --- | --- | --- | --- | --- |
| **M1 算法对账与未决项**（P0，≈3.5 人天） | T01–T10 | `audit-evidence.mjs`、`reconcile.mjs`、`audit-enemy.mjs`、`VERIFICATION.md`、`OPEN-QUESTIONS.md`、KB evidence 字段、不变量 ≥90 | `node deskrawl-damage-lab/agent/tools/calc.mjs --check`（PASS）；`node …/invariants.mjs`（≥90/90）；`node …/audit-evidence.mjs --json`（75/56/241） | 无（全部只读 data.js） | 对账会暴露大量差异 → 纪律：**只记录不改数值**，差异一律进看板，改值必须用户确认 + `baseline.mjs --compare` |
| **M2 知识库与 skill 可用性**（P1，≈2 人天） | T11–T14 | `agent/README.md`、KB 来源校验、CLI 参数校验、冷启动演练报告 | `node …/build-kb.mjs` 两遍 SHA256 相同；`node …/audit-kb.mjs`（orphan=0）；`calc.mjs --class warror` exit 2 不抛栈 | M1 的 evidence 字段 | 「好用」不可判定 → 用「四段结构 + 命令可复现」代替主观评价 |
| **M3 桌面端收口**（P2，≈4 人天，可整体延后） | T15–T21 | 天赋页、宝石页、仆从参数与仆从页、构筑存读、`dist\DeskrawlLab.exe`、`--save-test` 修复 | `DeskrawlLab.exe --page=4/5/6 --shot=…` 出图；`publish.cmd` 产物在无 PATH node 下启动 | P0/P1 的数值口径 | 单文件自包含 ≈150MB、无签名 SmartScreen 告警；`--save-test` 当前挂起，根因未知 |
| **M4 周期 DPS**（P3，后续） | T22–T23 | 覆盖率敏感性表、双口径分离检查 | `calc.mjs --dps --hit-coverage …` 8 状态 × 3 档输出 | M1 单跳对账完成 | 覆盖率假设与单跳口径混用是最高频返工点 |

## 4. P0 任务卡（算法对账 + 未决项 + 知识库）

**对账三条纪律**（否则对账会变成第二场失控）：

1. 本轮**只读** `data.js`/`engine.js`：发现差异先记录，不顺手改数；改值另开卡，且必须用户确认 + `baseline.mjs --compare` 人工逐项过。
2. 每条差异必须落进 `OPEN-QUESTIONS.md` 或 `VERIFICATION.md`，不能只留在对话里；没落盘的差异视为没发现。
3. 用户回填一个数字后：标 `official` → 更新 `SKILL.md §六` 同一条 → 加一条 `evidence:` 不变量 → 才允许改 `data.js`。

| ID | 目标 | 角色 | 验收（命令 + 期望） | 依赖 | 状态 |
| --- | --- | --- | --- | --- | --- |
| **T01** | 新建 `agent/tools/audit-evidence.mjs`：扫 `data.js` 的 `conf`/`note`/`text`，输出传奇 75（29/34/7/5）、技能 56（2 待实测）、符文 241、宝石 6×7、仆从 39 的结构化清单；只读，不改数值 | eng-core | `node …/audit-evidence.mjs --json > .workbuddy/evidence.json` → `node -e "const e=require('./.workbuddy/evidence.json');console.log(e.legendaries.length,e.skills.length)"` 输出 `75 56`；`git diff --stat deskrawl-damage-lab/data.js` 为空 | 无 | 待派 |
| **T02** | 建 `VERIFICATION.md` 乘区对账矩阵：base/ability/attr/element/crit/vs/type/abilityMod/taken/mitigation 十行，每行写 真源出处（pathid/SO 字段）、引擎落点（`engine.js:行`）、反例命令；配套 `reconcile.mjs` 验算 zones 乘积 = total | eng-core | `node …/reconcile.mjs --hit w_val --json` → `maxRelErr<1e-9`、`zones=10/10`；`VERIFICATION.md` 十行齐全（脚本检查每行含 pathid 或 SO 或「推断」） | T01 | 待派 |
| **T03** | 天赋全量对账：用 rev 已产出的 SO dump（`.workbuddy/reports/talent-*.json`）逐条比对四职业 `talents` 的 `max`/`mods`，差异逐条裁决 | rev | `node …/audit-talents.mjs --diff .workbuddy/reports/talent-dump.json` → `mismatch=0`（或每行有 `verdict`）；`calc --check` 仍 PASS | rev 的 dump（已产出） | **进行中** |
| **T04** | 传奇 75 件对账：34 件 modeled 逐件写「假设系数 → 用户动作 → 判定数字」；7 件 mechanism 写「不建模」理由 + 观测动作；29 件 official 只核文本与 `fx` 一致 | rev | `node …/audit-evidence.mjs --conf modeled --strict` → 34 行且每行 `assumption/userAction/decision` 非空、退出码 0；`--conf mechanism` → 7 行同 | T01 | 待派 |
| **T05** | 技能 56 条基准对账：核 `pct`/`perLevel` 与 10 级面板；先把 `w_cleave`（97 vs 100/75）、`s_storm`（217%）挂起入看板 | rev | `node …/audit-evidence.mjs --skills` → 56 行，`pending=2` 且两行带 `Q12` 引用；用户回填后差异 <5% 行标 `ok` | 用户面板截图 | 待派 |
| **T06** | 符文 241 枚 `levelBase/levelGrow` 与宝石 6×7 逐条标 `so/derived/unknown`；外推项全部进看板 | rev | `node …/audit-evidence.mjs --runes --gems` → 241+42 行，`unknown=0`，`derived` 行都有 `userAction`；`calc --check` PASS | T01 | 待派 |
| **T07** | 敌人/减伤对账：10 个 zone × 护甲/抗性/难度系数，验 `R/(R+50×L)` 在 0/1k/max 三档的输出与单调性 | eng-core | `node …/audit-enemy.mjs --zones 10` → 每 zone 三档 total 且严格递减，`nan=0`；`calc --check` PASS | 无 | 待派 |
| **T08** | 落盘 `OPEN-QUESTIONS.md`：≥15 条，字段「现象/假设/用户动作/判定数字/影响×不确定/owner/证据等级」，按分数降序 | docs（rev 供内容） | `node …/audit-questions.mjs` → `rows=16 missing=0 unsorted=0`；`git status --porcelain` 只含该文件与新工具 | T01/T04/T05/T06 的差异输入 | 待派 |
| **T09** | 证据等级进知识库：`build-kb.mjs` 给每条 fact 生成 `evidence`（official/so/modeled/inferred/none）与 `source`（字段或 pathid） | eng-core | `node …/build-kb.mjs` 后 `node -e "const k=require('./deskrawl-damage-lab/agent/kb.json');process.exit(k.facts.every(f=>f.evidence&&f.source)?0:1)"` 退出 0；两遍生成 SHA256 相同 | T01 | 待派 |
| **T10** | 不变量护栏：把已实证事实锁成断言（静电 10% 仅闪电、易伤 1.3、闪电风暴 217%、横扫 97%、脆裂 5%/层进暴伤、宝石公式、上限 85/80/90、仆从 `Base+PerLevel×(L−1)`），78 → ≥90 | eng-core（qa 提供断言清单） | `node …/invariants.mjs` → `90/90 通过`，新增条目名以 `evidence:` 开头 | T03/T04/T09 | 待派 |

## 5. P1 任务卡（知识库与 skill 可用性）

| ID | 目标 | 角色 | 验收（命令 + 期望） | 依赖 | 状态 |
| --- | --- | --- | --- | --- | --- |
| **T11** | 冷启动演练：qa 扮演没读过仓库的 agent，只给 `SKILL.md` + `kb.json`，回答 3 问（横扫单跳 / 易伤+静电陷阱 / 为什么伤害低） | qa | `.workbuddy/reports/skill-smoke.md` 三问各四段（结论/依据/代价/验证方法）；每个结论附命令且重跑 diff=0；0 处把覆盖率塞进单跳 | T09（可先用现版 kb.json 起） | 待派（qa 可立刻起） |
| **T12** | KB 完整性与可追溯：11 篇文档、facts 无 `undefined`/`NaN`、每条 fact 的 `source` 指向 `data.js` 真实字段（脚本校验） | docs | `node …/audit-kb.mjs` → `docs=10 undefined=0 nan=0 orphan=0`；`build-kb.mjs` 幂等 | T09 | 待派 |
| **T13** | 工具链入口文档 `agent/README.md`：6 个工具的命令、输入、期望输出、常见失败；给外部 agent 直接抄 | docs | 照 README 在干净目录顺序跑 6 条，退出码全 0（日志附报告）；`npx`/`pip install` 出现 0 次 | T01 | 待派 |
| **T14** | CLI 参数校验：未知职业/技能/符文 id 给一行可读错误 + 退出码 2，不抛栈（实测 `--class warror` 直接 `TypeError: Cannot read properties of undefined (reading 'stat')`，落点 `engine.js:148`） | eng-core | `node …/calc.mjs --class warror` → stderr `未知职业 warror（可选 warrior/sorcerer/hunter/monk）`、exit 2、输出无 `TypeError`；4 个合法职业仍 exit 0 | T02 | 待派 |

## 6. P2 任务卡（桌面端收口，衍生产物）

| ID | 目标 | 角色 | 验收（命令 + 期望） | 依赖 | 状态 |
| --- | --- | --- | --- | --- | --- |
| **T15** | 天赋页接线：现成 `TalentView`（22KB）+ `--page=4`；点数上限 70、同排互斥、切职业清空、`Extras["talents"]` 透传 | eng-desktop | `DeskrawlLab.exe --page=4 --shot=.workbuddy/shots/talent.png` 出图；同 cfg 下 `--talents '{"str":10}'` 使 total 上升 5–10%（本轮探针 6.98%） | lead 改 `MainWindow.xaml(.cs)` 页序 | **进行中**（talent-page） |
| **T16** | 宝石页：6 家族 × 7 级 × 可镶部位，`gems` 透传；界面禁用无真源的白/蓝/金字词条数 | eng-desktop | `--page=5 --shot` 出图；同 cfg 下 1 颗 7 级钻石使 total 上升（本轮探针 +15.3%） | T15 的页序改动 | 待派 |
| **T17** | 桥接仆从参数：`buildCfg` 现在把 `minionId` 写死为 `null`（`bridge.mjs:153`），补 `minionId/minionLevel/minionReins/minionGear` 透传 + `minionPlan` 方法（39 只，带星级/装备门槛） | eng-core | `{"method":"minionPlan"}` 返回 39 条；`node …/calc.mjs --minion raptor --minion-level 5 --json` 与不带 total 差 ≠0；`calc --check` PASS | 无 | 待派 |
| **T18** | 仆从页：`--page=6`，选仆从/等级/缰绳/装备档，读 `minionPlan`；被动成长（`Base+PerLevel×(L−1)`）与 5/10 星解锁门槛在界面标清 | eng-desktop | `--page=6 --shot=.workbuddy/shots/minion.png` 出图；带仆从与不带 total 差 >0 且与 T17 的命令同值 | T17 + lead 页序 | 待派 |
| **T19** | 构筑存读 UI：`BuildStore` 补 `gems`/`minion` 字段，保存→重启→加载往返 | eng-desktop | 保存后 `%APPDATA%\DeskrawlLab\builds.json` 含 12 装备+6 符文+天赋+宝石；重启加载后 `calc` 数字与保存前 diff=0 | T15/T16/T18 | 待派 |
| **T20** | 单文件打包：跑通 `publish.cmd`，产物自带 `core\node.exe` | eng-desktop | `cmd /c "src\Desktop\publish.cmd"` → `dist\DeskrawlLab.exe` 存在；把 PATH 里的 node 改名后 `dist\DeskrawlLab.exe --page=0 --shot` 仍出图 | T15 页序 | 待派（`publish.cmd` 已写未跑） |
| **T21** | 修 `--save-test`：当前 3 次手动跑均无报告落盘，`%TEMP%\deskrawl-desktop.log` 只有 `Start` 行（分支未进或启动期死锁） | eng-desktop | `DeskrawlLab.exe --save-test="C:\Program Files\Steam\steamapps\common\Deskrawl\Data\save.json" --report=.workbuddy\reports\save.txt` 60 秒内写出 `import classKey=… equips=12 runes=6` 与 `DONE` | 无 | 阻塞（根因未知） |

## 7. P3 任务卡（周期 DPS，第一版不含结论）

| ID | 目标 | 角色 | 验收（命令 + 期望） | 依赖 | 状态 |
| --- | --- | --- | --- | --- | --- |
| **T22** | 周期覆盖率对账：易伤/健康/受伤/减速/定身/远距/静电/脆裂 8 种一视同仁，各 0/0.5/1 三档出敏感性表 | eng-core | `node …/calc.mjs --dps --hit-coverage …` 输出 8×3 表，每格有区间；`--check` PASS | T02 | 待派 |
| **T23** | 双口径分离核验：单跳页与单跳回答 0 处「覆盖率」，周期页 uptime 可输入 | docs + qa | `grep -c '覆盖率' src/Desktop/Views/SingleShotView.xaml` = 0；周期页截图含 8 个 uptime 输入；`SKILL.md` 回答模板通过脚本校验 | T22 | 待派 |

## 8. 未决项看板（影响面 × 不确定性降序）

> 每条都能直接复制成一条用户消息：用户回一个数字即可推进。分数 = 影响面(1–5) × 不确定性(1–5)。

**证据等级（冲突时取高者，回答必须报等级）**

| 等级 | 含义 | 本项目里的例子 | 能不能直接给用户 |
| --- | --- | --- | --- |
| 官方 | 官方公告原文 | 1.2.0 补丁说明 | 能，注明公告日期 |
| 真源 | SO dump 直出字段/ pathid | 静电 10%/层（pathid 64917）、易伤 ×1.3（64929） | 能，注明 pathid |
| 社区 | 社区数据库/工具 | `R/(R+50×L)` 减伤公式 | 能，但标「未在 1.0.5 复核」 |
| 推断 | 我们的假设或外推 | 武器 DPS 关系、11–20 级倍率、稀有 2 词条 | 只在明确标注后给 |
| 查不到 | 真源与社区都没有 | 充能之戒 K | 只能给观测方案，不给数 |


| # | 未决项 | 现象 → 我们的假设 | 用户在游戏里做什么 | 看哪个数字定论 | 分数 | 谁来查 | 卡在哪级证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Q01 | 34 件 modeled 传奇的覆盖率 | `uptime:0.4/0.6`、「按满 5 层折算」「10%×450%」是我们填的 → 假设系数成立 | 逐件装备打 30 秒木桩，记触发次数与 buff 覆盖秒数 | 实际覆盖率与 `data.js` 的差 ≤10%？ | 25 | 用户（rev 出打桩清单） | 推断（官方文本 + 自填折算） |
| Q02 | 武器面板 DPS/速度/白字关系 | 真源无 DPS/Speed 字段；`weaponDamage=DPS÷速度`、`DPS=伤害×速度` 是本模型假设，speed=1.0 的预设让 `--check` 恒等验不出 | 换两把速度不同的武器（如 1.0 与 1.4），各记面板「伤害」「速度」「DPS」 | `伤害×速度` 是否等于面板 DPS（±1%） | 20 | 用户 | 推断（模型假设，无真源） |
| Q03 | 静电 × 易伤是加算还是乘算 | 真源是两种独立 Behavior（+10%/层 仅闪电 vs Vulnerable ×1.3），无合并证据 → 默认同括号加算 | 对易伤目标叠 0/5/10 层静电，各打 10 发记非暴击跳字 | 10 层增量是 `+1.0×基础`（加算）还是 `+1.3×基础`（乘算） | 20 | 用户 | 真源（各自实证）但合并结构无证据 |
| Q04 | 敌人护甲/抗性/难度系数 | `R/(R+50×L)` 与 10 个 zone 档位只有公式，没有逐档实测 | 同一技能打同一只怪，切 3 个难度，记跳字与面板 | 跳字比值与公式预测差 <2%？ | 15 | qa 跑脚本 + 用户截图 | 推断（公式真源，系数未验） |
| Q05 | 天赋数值与 70 点上限 | rev 已 dump SO 全量天赋，但 `data.js` 的 `max/mods` 未机器比对 | 点满一系看总点数，任选 3 个节点读单点数值 | 与 dump 的 `base/perLevel` 完全一致？ | 12 | rev（比对）+ 用户抽查 | SO dump（待逐条比对） |
| Q06 | 11–20 级技能倍率 | `pct+perLevel×(N−1)` 是线性外推，真源只到 10 级 | 把 1 个技能升到 11/15/20 级读面板 | 面板值 = 公式值（±1%）？ | 12 | 用户 | 推断（线性外推） |
| Q07 | 符文 2–5 级数值 | 241 枚按 `levelBase+levelGrow` 外推，游戏内 2–5 级没逐条看过 | 把 1 枚符文升到 2/3/5 级读面板 | 面板 = `base+grow×(L−1)`？ | 12 | 用户 | 推断 |
| Q08 | 部位自带主词条基准 | 唯一锚点是神圣头盔 840 护甲 @850 装分，其余按装分线性推算 | 看 3 件不同装分（600/700/850）同部位护甲 | 斜率是否恒定（±5%） | 12 | 用户 | 推断（单锚点） |
| Q09 | 仆从主动技能倍率（16 只） | SO 有 Abilities 但 Effects 未展开，当前不计 DPS → 假设可忽略 | 任选 2 只仆从打桩，看技能跳字是否进总伤 | `calc` 总伤与实测差 >5%？ | 12 | rev | 真源部分（Abilities 有、Effects 无） |
| Q10 | 充能之戒 K | 官方文本与真源都未展开 K 的定义 → 未建模 | 装备后看 buff 图标与跳字，记 K 显示值 | K 的数值与作用对象 | 10 | 用户 | 查不到 |
| Q11 | 脆裂叠加方式 | pathid 5184 给 +5%/层，但「进暴伤池」是推断 → 假设直接加在暴伤乘区 | 0 层与 10 层各打 20 发，记暴击跳字 | 10 层/0 层 = `(1+暴伤+0.5)/(1+暴伤)`？ | 9 | 用户 | 真源（数值）+ 推断（叠加） |
| Q12 | 技能 10 级基准 | `data.js` 自己写「待游戏面板实测 97/100/75 定稿」，闪电风暴 217% 同类 | 读这两个技能 10 级面板百分比 | 97% 与 217% 是否成立 | 8 | 用户 | 官方文本（1.1.11 70+3×9=97） |
| Q13 | DoT/荆棘暴击链 | 真源未展开 DoT 暴击与荆棘暴击 → 假设不暴击、不吃类型伤 | 流血/荆棘跳字连打 20 次看有无暴击放大 | 跳字是否只有 ±10% 浮动 | 6 | 用户 | 真源未展开 |
| Q14 | 多目标 spread 语义 | 飞刀弹幕/奥术箭雨是否分布型只有官方文本暗示 → 假设 spread | 1/2/3 只怪各放一次记总伤 | 总伤是否近似不变 | 6 | 用户 | 官方文本（待实测） |
| Q15 | 稀有/仆从装备词条数 | 稀有 2 条、仆从稀有 2 条是推算（传奇 3 条为用户实测） | 看 2 件稀有装备与 1 件仆从稀有装备的词条数 | 条数 = 2？ | 4 | 用户 | 推断 |
| Q16 | 引导 tick 与攻速 | 旋风斩 `channel{dur:3,interval:0.4}` 是模型值 → 假设固定 7.5 跳 | 开旋风斩数跳数/伤害数字出现次数 | 3 秒内跳数 | 4 | 用户 | 推断 |

## 9. 进行中 / 阻塞

| 卡 | 角色 | 现状 | 交付判据 | 会不会卡别人 |
| --- | --- | --- | --- | --- |
| T03 天赋对账 | rev | **进行中**：`talent-dump.json`(318KB)、四职业 txt 已产出（16:08–16:09） | `mismatch=0` 或逐条 `verdict` | 卡 T10 的 `evidence:` 断言 |
| T15 天赋页接线 | eng-desktop（talent-page） | **进行中**：`TalentView` 已写 22KB、未接线；导航改动属 lead 接缝 | `--page=4` 截图 | 不卡 P0 |
| P2 架构文档 | arch | **进行中**：`ARCHITECTURE-DECISIONS.md` | 决策表 ≥6 条（页序/打包/证据等级/桥边界） | 不卡 P0 |
| T11 冷启动演练 | qa | 刚开始，验证链已跑完（78/78、PASS） | 3 问四段结构齐全 | 等 T09 |

**阻塞与解除**

- **T21 / `--save-test`**：3 次手动跑均无报告，日志只有 `Start: 启动 8.0.34` → 分支未进或启动期死锁；根因未知，先加日志再修。不阻塞 P0。
- **T04/Q01**：34 件 modeled 必须用户打桩，外部依赖 → 先做 T01/T08 的工具与清单，不空等。
- **T05/Q12**：需要游戏内技能面板截图 → 用户在任意一次上线时顺手截。
- **T15/T16 接线**：`MainWindow.xaml(.cs)` 是 lead 接缝，eng-desktop 只改 `Views/*`，导航改动由 lead 一次做完（P2 批次 C）。

**待派（按批次，谁先空谁领）**

- 批 A（P0，可并行 3 人）：T01、T02、T04、T05、T06、T07、T08、T10。
- 批 B（P1，等 T09）：T11（qa 可先起）、T12、T13、T14；T09 在 T03 出结论后由 eng-core 接。
- 批 C（P2，P0 收口后再开）：T16、T17、T18、T19、T20、T21；T15 已在做。
- 批 D（P3）：T22、T23，第一版不排期。

## 10. 批次与文件归属（同批不给两个角色派同一文件）

| 批次 | 角色 → 独占文件 | 禁止 |
| --- | --- | --- |
| A（P0 工具与清单） | eng-core → `agent/tools/audit-evidence.mjs`、`reconcile.mjs`、`audit-enemy.mjs`、`audit-talents.mjs`；rev → `.workbuddy/reports/*`；docs → `OPEN-QUESTIONS.md` | 任何人改 `data.js`/`engine.js` 数值（对账只读） |
| B（KB 与演练） | eng-core → `agent/tools/build-kb.mjs`；docs → `agent/README.md`；qa → `.workbuddy/reports/skill-smoke.md` | docs 手改 `agent/knowledge/*.md`（生成物） |
| C（桌面） | eng-desktop → `src/Desktop/Views/*`、`publish.cmd`；lead → `MainWindow.xaml(.cs)`、`LabSession.cs` | eng-core 在批 C 期间改 Views；eng-desktop 改 `bridge.mjs` |

## 11. 不做清单

| # | 不做 | 理由 |
| --- | --- | --- |
| 1 | 不在桌面端重写算法 | 双实现必然漂移；桌面端只能通过 `bridge.mjs` 调引擎（AGENTS 红线） |
| 2 | 不为网页版再加新功能 | 界面已被判定放弃，只保留为验证工具与对照实现 |
| 3 | 不追 100% 传奇覆盖 | 7 件 mechanism 依赖真气层数/未展开 Effects，硬建模等于编造；显式标「不建模」更有用 |
| 4 | 不做账号/云同步 | 构筑存 `%APPDATA%\DeskrawlLab\builds.json` 已够用，同步没有真源需求 |
| 5 | 不做安装包签名/自动更新 | 自用工具，SmartScreen 点一次即可；证书成本 > 收益 |
| 6 | 不猜白/蓝/金装词条数 | 无真源，界面已禁用；猜了会污染所有配装结论 |
| 7 | 不在 P0 改任何数值口径 | 对账阶段只记录差异；改值必须用户确认 + `baseline.mjs --compare` 人工逐项过 |
| 8 | 不做移动端/跨平台 | WPF 已定；移植成本与「算得对」无关 |

## 12. 命令速查（验收基线）

| 命令 | 期望 |
| --- | --- |
| `node deskrawl-damage-lab/agent/tools/calc.mjs --check` | `selfCheck: PASS`、`dps: 183541`、`classes: 4` |
| `node deskrawl-damage-lab/agent/tools/invariants.mjs` | 78/78（M1 后 ≥90/90） |
| `node deskrawl-damage-lab/agent/tools/test-brittle.mjs` | 全部通过 |
| `node deskrawl-damage-lab/agent/tools/build-kb.mjs` | 生成 4 产物，两遍 SHA256 相同 |
| `node deskrawl-damage-lab/build-standalone.mjs` | 根 `deskrawl-lab.html` 更新 |
| `cmd /c "src\Desktop\build.cmd"` | 0 警告 0 错误 |
| `cmd /c "src\Desktop\publish.cmd"` | `dist\DeskrawlLab.exe` + `dist\core\bridge.mjs` |
| `git status --porcelain` | 提交前必须干净 |

单跳对账常用（`--json` 才可断言，人读用默认输出）：

```bash
node deskrawl-damage-lab/agent/tools/calc.mjs --hit w_val --json          # total / parts / zones 三件套
node deskrawl-damage-lab/agent/tools/calc.mjs --hit w_val --crit yes --json   # 暴击是 yes|no，且必须用户确认后才给数
node deskrawl-damage-lab/agent/tools/calc.mjs --hit w_val --states none --json # 不带 --states 会按 all 上限并标注「未确认」
node deskrawl-damage-lab/agent/tools/calc.mjs --class warror --json       # 现状：直接抛栈（engine.js:148），由 T14 修
```

`zones` 各项乘积必须等于 `total`（T02 的 `reconcile.mjs` 会验），不等就是某条乘区没接上或重复计入。

## 13. 变更记录

- 2026-12-02：按用户新定位重排（「真正主产出是计算 skill 和它背后的游戏数据计算知识库，窗口计算器是衍生产物」）。P0 从「桌面端接线」改为「算法对账 + 未决项清单 + 知识库补全」；天赋/宝石/仆从页与打包降到 P2；周期 DPS 列 P3 且第一版不给结论。
