# 证据、缺口与未决项

> 数据版本：游戏 1.2.0（2026-12-31）；2026-12-31 补丁；构建 27797180。本文件由 `node tools/build-kb.mjs` 从 `truth/` 与 `engine/data.js` 生成，请勿手改。

## 1. 证据等级

本仓的事实只有两种合法状态：**有值 + 证据等级**（`truth/mechanics.json` 与各表 json、`truth/claims.json`），或在 `truth/unresolved.json` 里；不存在第三种状态。

证据等级只表示这条事实**被哪类证据确认**，没有高低次序、不是可信度打分。只有两类来源算证据：

| 证据等级 | 含义 | 台账条目数 |
|---|---|---|
| 反汇编 | 指令 / 函数体 / RVA / 字段布局 / dump.cs、script.json 元数据 | 29 |
| SO | 静态数据表字段直出（带 pathid 或表名） | 40 |
| 实测 | 游戏内面板 / 木桩 / 读档读内存 / 实机归档 | 6 |
| 反汇编+实测 | 反汇编与实测都确认 | 4 |
| SO+实测 | SO 字段与实测都确认 | 7 |

官方文案 / 公告、社区资料、推断**不是证据**，只能作线索；没有逆向或实测支撑的假设只能登记进 `truth/unresolved.json`。口径定义与工程约束（`kind: rule`，10 条）不产生游戏事实断言，不挂证据等级。

`truth/claims.json` 是「算法 vs 游戏事实」的唯一对账表：每条 claim 记录 `ours`（我们怎么算）、`truth`（游戏事实或依据）、`grade`（证据等级；rule 行无此字段）、`status`（当前状态）；带 `probe` 的条目由对账脚本实际跑引擎核对。最近复核：2026-12-31；台账更新：2026-12-31。


### 台账状态与证据分布

- 对账：一致 96 · 冲突 0 · 缺口 0 · 未验证 0（`meta.statuses`：aligned / conflict / gap / unverified）。
- 证据等级（事实条目）：反汇编 29 · SO 40 · 实测 6 · 反汇编+实测 4 · SO+实测 7。
- 口径 / 工程约束（`kind: rule`，无证据等级）：10 条。
- 带可执行 `probe` 的条目：88 / 96。

### L1 对齐状态（`meta.l1`）

| l1 | 含义 | 条目数 |
| --- | --- | --- |
| computed | 参与计算（必须有 probe 或 verifiedBy） | 84 |
| ledger | 数量 / 参与度台账 | 8 |
| structural | 架构断言 | 3 |
| inert | 机制存在但当前数据下恒为 1 | 1 |


> L1 对齐状态：每条 claim 必须说明引擎怎么对待它。computed=参与计算（必须有 probe 或 verifiedBy）；ledger=数量/参与度台账；structural=架构断言；inert=机制存在但当前数据下恒为 1。由 tools/check-ledger.mjs 守。（更新 2026-12-12）

## 2. 未决项（`truth/unresolved.json`）

未决台账是 L0 的唯一未知清单；本页只列条目摘要，完整字段（`section` / `closeBy` / `plan` 等）以 `truth/unresolved.json` 为准。台账更新：2026-12-31；按领域：符文与套装 1，仆从 1，装备成长 1。

| 编号 | 领域 | 状态 | 未知的是什么 | 答错会影响 | 怎么关 | 计划 |
| --- | --- | --- | --- | --- | --- | --- |
| U18 | 符文与套装 | 机制已知，剩数值或来源 | 唤雷者 4 件套（set_lightning_splash）的溅射机制未建模：是否溅射、溅射比例/范围、是否吃主击乘区均未知；本次读数里 6 件套的 3 个闪电球（50%×3，已由 S35 建模）已与它区分不开 | 只影响带唤雷者 4/5 件（未满 6 件）的配置；当前读数归档都是 6 件，不受影响 | 实测 | — |
| U19 | 仆从 | 完全未知 | 仆从自身稀有度（普通/优秀/稀有/传奇）的档位划分、各档数值/掉落/成长差异，以及它是否影响玩家构筑（目前只知道只按出战哪只处理，不影响装备稀有度模型）均未查清；旧 01 曾把仆从与仆从装备混为一谈 | 不影响 dps 公式；影响仆从选择界面是否要展示稀有度、是否要按稀有度区分仆从池与获取路径；不影响 truth/rarity.json 的装备/符文档位表 | 反汇编 | — |
| U20 | 装备成长 | 完全未知 | 开光系统的真源未查清：用户口述为“强化 10 级后消耗开光石”的成长系统，但 GameConfig/dump.cs 未见 Enlighten 字段（本地化有 UI.Enlightened=“开光 {0}”与 Mastery.EnlightenTiers [1,2,3]）；开光石来源、每次消耗、对词条/基础的加成公式均未知 | 不影响当前 dps 模型；若开光对最终词条有加成，未计入会低估高强化装备，需实测/反汇编后决定是否进 truth/rarity 或 progression | 反汇编 | — |

最近关闭：当前 `recentlyClosed` 为空。

## 3. 去 truth 查完整台账

- **对账台账**：`truth/claims.json`——每条含 `id` / `area` / `claim` / `ours` / `truth` / `grade` / `status` / `l1`，部分带 `probe` / `site` / `note` / `impact`。本页不复制全表；要引用具体结论或 probe 时直接查该文件（或由 `tools/reconcile.mjs` 重跑 `probe`，生成物见仓库根 `VERIFICATION.md`）。
- **未决台账**：`truth/unresolved.json`——`items` 为开放条目，`recentlyClosed` 为最近关闭记录；字段含义见其 `meta.schema`。
- **机制数值**：`truth/mechanics.json`、`truth/status-effects.json`、`truth/reduction-sources.json`、`truth/progression.json` 等逐项带证据等级；表数据证据见 `truth/claims.json` 与 `truth/ability-pct.json`。
- **维护边界**：改结论只改 `truth/*.json`；本页与其余知识文件由 `node tools/build-kb.mjs` 重生成，不手改。

## 4. 证据等级使用约定

- 写数值结论时同时给真源路径与证据等级（反汇编 / SO / 实测，组合表示两类证据都有）；等级不分高低，只说明被什么确认。
- 官方文案、社区资料、推断只作线索，不能当证据，也不能落成公式；缺证据的结论写进 `truth/unresolved.json`。
- 实测或反汇编发现新事实时，走唯一窄通道：写入 `truth/claims.json` 的 evidence 或新增 `truth/unresolved.json` 条目，再回到 truth/生成链。
