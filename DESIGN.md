# DESIGN.md — 两端界面规范（口径 / 代价徽标 / 视觉 token / 最优解页 IA）

> 适用：`deskrawl-damage-lab/index.html` + `app.js`（web）与 `src/Desktop/`（WPF）。本文件是前端唯一的视觉与措辞真源，代码与本文件冲突时以本文件为准。版本 v1.0（卡 B1 建立，未改任何代码/生成物）。用法：先查 §5 找自己修的坑对应哪条；每张前端卡交付说明写一行 `本卡实现 DESIGN.md §x.y`（条款见 §6）。

## 1. 口径分区：单跳 / 周期

数值规则见 `SKILL.md` §四 §五 与 `AGENTS.md` §五，本节只规定**界面上怎么写**。

| | 单跳（这一发） | 周期（秒伤） |
| --- | --- | --- |
| 问题 | 这一发 / 这一段命中打多少 | 每秒平均打多少 |
| 结算 | 对敌状态、层数、暴击全取命中瞬间 **0/1**，禁止乘覆盖率 | 按覆盖率加权，易伤/健康/受伤/减速/定身/远距/静电/脆裂**一视同仁** |
| 唯一落点 | `engine.js:1738 singleShot`、`engine.js:1754 singleShotAll` | `engine.js:1054 simulate(cfg,opts).dps` |
| 前置 | 状态用户逐项确认；未确认只能标「全开上限参照」 | 覆盖率用户可见可改 |
| 段控件 | `#dmScope` 单跳档（`index.html:2025`） | `#dmScope` 周期档（`index.html:2026`） |

**标题 / 单位 / 脚注三件套（缺一不可）**：标题必须自带口径词——单跳用 `这一发` / `单跳伤害` / `这一发暴击`（随结果变，`app.js:3051`），周期用 `秒伤` / `周期 DPS` / `每秒平均`；单位紧跟数字（单跳 `点`，周期 `DPS`），不塞进标签；脚注放结果区顶部横幅，单跳两态二选一（`app.js:3036-3050`，不得删）：未确认 `全开上限参照 · 不是实战值`，已确认 `已按勾选确认 · 其余状态一律按 0 计，不摊覆盖率`；周期页固定 `按场景加权覆盖率 · 不是某一发的实测值`（现 `index.html:2031`）。

**禁止混用的措辞**（违反即返工）：

| 禁止写法 | 出现位置 | 改成 | 依据 |
| --- | --- | --- | --- |
| 「期望」「平均」描述 0/1 结算的乘区 | 单跳页 | 「这一发」「命中瞬间」 | `SKILL.md` §四 |
| 「45% 易伤覆盖 = 这发吃 45% 易伤」 | 任何 | 「这一发吃到易伤（×1.3）」 | `AGENTS.md` §五 |
| 单跳页出现「覆盖率 / 加权 / 摊算」 | 单跳页 | 删；需要就说「其他状态按 0 计」 | `app.js:3040-3046` |
| 周期页出现「这一发 / 瞬时 / 命中瞬间」 | 周期页 | 「秒均」「本场景下」 | `CONTRIBUTING.md` 前端约定 5 |
| 两口径数字同屏混排 | 同一屏 | 用 `#dmScope` 显式切换，一次只渲染一种 | 同上 |
| 「暴击期望」描述未确认的单跳 | 单跳未确认态 | 「全开上限参照」 | `SKILL.md` §四 |

**视觉也要分开**（不许只靠文案）：段控件 `.seg.rich`（`index.html:310-317`）选中档 `accent` 底 + `text-on-accent` 字、未选 `surface-2` 底 + `text-muted` 字；口径徽标 `.scopebadge`（`:489-496`）单跳用 `accent-dim` 底 + `accent-bright` 字、周期用 `accent` 底，徽标文字只能是「单跳」「周期」；单跳大数字 `fs-display`、周期 `fs-title`——尺寸差是第二道防线。

**「元素」不给用户选，它随技能走**（用户 2026-12-10 报「法师 + 火球术 + 元素物理」不合理后定）。元素决定两件事：装备按哪一系生成、取哪些元素词条（`affix.js:459 buildFullGear(targetIlvl, rarity, cls, element, …)`），以及这一发吃哪个元素桶（`engine.js:944` `parts=[{ele:ab.ele,pct}]`）。技能自带元素（`data.js` 每个技能上的 `ele`），所以界面上的元素只能是**所选技能元素的只读回显**：色点 + 名字 + 标签写「元素（随技能）」，不许再给下拉。没有元素的技能（增益 / 位移类：战士 4、法师 3、猎人 2、武僧 3）保持上一个元素，不来回跳；职业默认元素只在「还没选技能」时兜底。给出下拉就能选出「火球术 + 物理」——装备按物理生成、这一发拿不到火系词条，实测同一套默认装 `8467 vs 16282`（约 1.92 倍），面板还同时显示「元素伤 0%」，两个数字互相矛盾。

web 端（A9-web）同一口径，但多一条**不许吃掉用户劳动成果**：选技能只改 `state.element`；12 件装备**仍是那个元素的默认件**时才跟着重生成，用户改过任何一件就原样保留，只在单跳页提示「这套装备是按X生成的，Y技能吃不到它的元素伤，要按Y算去装备页重生成」。职业默认元素也回到技能真源（战士 physical / 法师 fire / 猎人 poison / 武僧 physical，与 `bridge.mjs:60 DEFAULT_ELEMENT` 逐字相同）——之前 web 写的是 fire/lightning/physical/lightning，同一个技能在两端能差一倍。

## 2. 代价徽标：凡改变输入的控件都要给「↑x% / ↓x% / —」

规则本体见 `CONTRIBUTING.md` 前端约定 2（选项要带代价）。现状：web 只在两处给（`app.js:2380` 词条浮层、`app.js:3806` 最优解），桌面 0 处（`SingleShotView.xaml.cs:202-302` 十余处输入改动只调 `Recalc()` 刷大数字）。

### 2.1 x 从哪来（唯一算法）

```
Δ% = (D_after / D_before - 1) * 100
D_before = 当前输入下、本页主结果那次调用的返回值
D_after  = 克隆当前 cfg、只改这一个控件对应字段，再跑同一次调用
```

| 口径 | D 取什么 | 调用 | 说明 |
| --- | --- | --- | --- |
| 单跳 | `singleShot(cfg,skillId,opts).hz.total` | `engine.js:1738` | 只算这一发命中段；`dot` 单列不进 Δ（否则与主数字不同源） |
| 周期 | `simulate(cfg,opts).dps` | `engine.js:1054` | `opts` 必须与主结果完全一致（duration/lite/覆盖率） |

硬约束：**禁止手写系数**（不许「易伤 ×1.3 所以 ↑30%」「宝石 +2% 就显示 +2%」这类静态表推的假徽标，算不出走 §2.4 的 `—`）；**禁止写回入参**（克隆用 `Object.assign({}, cfg, {...})`，`simulate` 不改入参是红线，`AGENTS.md` §六.6）；**同源校验**（把控件改到当前值再算一次必须等于主结果，不等是 bug 不是误差）。

### 2.2 显示格式

| 情况 | 文本 | 颜色 token | 备注 |
| --- | --- | --- | --- |
| Δ ≥ +0.05% | `↑12.3%` | `success` | 1 位小数 |
| Δ ≤ −0.05% | `↓4.5%` | `danger` | ↓ + 绝对值，**禁止** `+-3.20%`（历史 bug；`fmtPct()` 的注释专门声明此事，`app.js:4566`） |
| \|Δ\| < 0.05% | `≈0` | `text-dim` | 不写 `↑0.0%`，那是噪声 |
| 无法计算 | `—` | `text-dim` | 必须带原因，见 §2.4 |

展示 1 位小数；`title`/`aria-label` 给 2 位与绝对值：`基准 12,345.6 → 13,745.2（+11.34%）`，复用 `app.js:4568 fmtPct(n, d)`（已有正确实现：非有限值给 `—`、负号只在这里加，别另写）。值不带符号，方向只由箭头表达。徽标不可点击、不是按钮，`min-width: 48px` 防跳动；位置在控件 label 右侧同一行，勾选类放复选框文字后（`☑ 易伤  ↑3.4%`）。

### 2.3 什么时候必须给

所有会改变 `cfg` 的控件（勾选/数字/下拉/装备槽/天赋点/符文/宝石）必须给；纯展示、纯导航、纯格式（排序、折叠、切页、复制）可以不给。**接近 0 也要给**（`≈0`）——现状 `app.js:2354` 的 `filter(k => gains[k] > 0)` 把负收益和零收益直接不列出，等于替玩家隐藏「这个选项会掉伤害」。

### 2.4 「—」的四种可归因原因（每种都要给文案）

| 原因 | 判定 | 文案（title / aria-label） |
| --- | --- | --- |
| 未知技能 | 未选技能或 `skillId` 不在 `skillList` | `选一个技能后才能算这一发的代价` |
| 引擎抛错 | `singleShot`/`simulate` 抛出 | `这一项算不出：引擎报错（已保留上一次结果）` |
| 不参与本口径 | 周期页改单跳专属状态；装分上限不进 DPS | `这一项不影响本口径的数字` |
| 基准为 0 | `D_before === 0`（如 `weaponDamage` 未填） | `当前结果是 0，无法算比率；先补武器伤害` |

静默失败是历史病：证据报告采集时 web 36 处 catch 有 14 处静默（39%），`app.js:2337` 当时一个 `catch(e){ return {}; }` 就让整屏 ↑x% 消失（`web-ui-evidence.md` §3）。B6 落地后已收敛（当前 36 处 catch 抽查都有可见反馈或状态标记：`app.js:2005` 写 `_eqContribErr` + `console.warn`、`2330-2335` 走 `showError`）。本节规则作为**回归红线**保留：任何新 catch 不得静默。**带 `—` 的失败是可接受的失败。**

### 2.5 落地

web 用一个渲染函数 `costBadge(deltaPct, reason)` 出所有徽标（一个落点，`AGENTS.md` §六.2），标记形如 `<span class="badge cost up" title="基准 12,345.6 → 13,745.2（+11.34%）">↑12.3%</span>`；样式 `.badge.cost{font-size:var(--fs-caption);min-width:48px;text-align:right;font-variant-numeric:tabular-nums}`，`.up{color:var(--success)}`、`.down{color:var(--danger)}`、`.zero/.na{color:var(--text-dim)}`。`.badge` 基类已有（`index.html:498`），只加 `.cost` 修饰，不改基类。

桌面用 `<TextBlock Style="{StaticResource CostBadge}" Text="↑12.3%" Tag="+11.34"/>`：`CostBadge` 基于 `Cap`（11px，`App.xaml:33-38`），前景按 `Tag` 符号在 code-behind 设 `success/danger/text-dim`；数值统一用 `SignPct()`（1 位），算法照抄 `GearView.xaml.cs:654-656` 的 `pct = Math.Abs(delta)/withTotal*100`，**不要重写一套**。

## 3. 视觉 token

### 3.1 字号：8 档，最小 11px，禁止半像素

现状：web `font-size` 278 处 21 种值，其中 8/8.5/9/9.5/10/10.5/11.5/12.5px 属半像素或过小（`web-ui-evidence.md` §1）；桌面 92 处字面量字号（`desktop-inventory.md` 第 2 条）。

| token | px | 用途 | 取代 |
| --- | --- | --- | --- |
| `fs-caption` | 11 | 最小字：徽标、脚注、表头 | 8/8.5/9/9.5/10/10.5（`index.html:393/949/789/314`；桌面 `App.xaml:33-38` Cap 11） |
| `fs-small` | 12 | 次要信息、表格正文 | 11.5/12/12.5（web）；桌面 `App.xaml:27-31`、DataGrid 12 |
| `fs-body` | 13 | 正文基准 | `index.html:32` 基础 13px；桌面 `App.xaml:20-25` |
| `fs-subtitle` | 15 | 小标题、卡片标题 | 14/15/16（web）；桌面 15 |
| `fs-title` | 20 | 区块标题、周期大数字 | 19/20/21/23（`index.html:56/199/596/207/906`） |
| `fs-heading` | 28 | 页面标题（现 28px 使用 0 次，新增档） | 页面 h2 现取 19/23 |
| `fs-display` | 44 | 单跳结果大数字 | web 38（`index.html:504`）+ 桌面 46（`SingleShotView.xaml:206`）统一 |
| `fs-hero` | 64 | 首页总览大数字，全站唯一 | `index.html:192 .dpsvalue` |

字号只能取这 8 个值；禁止 8.5/9.5/11.5/12.5 与任何非整数；正文不小于 11px（`index.html:1033` 自己都写了「9.5px 的灰字是这次实际读不出来的地方」）；XAML 不允许 `FontSize="…"` 字面量，只能用 `Fs*` 样式。

### 3.2 颜色：151 个 hex → 28 个语义 token

现状：`:root` 外 290 处 hex / 151 个不同值，平均只用 1.9 次；30 个 `:root` token 里 12 个 0 引用；同一语义多个值（卡片底 3 种、输入底 4 种、绿 4 种、`--dim` 两个只差 1 的 hex）。

| web 变量 | XAML `x:Key` | 值 | 语义 / 用途 | 吸收的现有值（web / 桌面，示例：文件:行） |
| --- | --- | --- | --- | --- |
| `--bg` | `bg` | `#080706` | 页面底 | `--bg`（`index.html:17`）；桌面 `Bg` `#0E1015` |
| `--surface` | `surface` | `#0f0d0a` | 卡片/面板底 | `#0f0d0a`×15、`#0e0c09`（`:268/592`）、`#0d0b08`（`:522`）、`--panel`；桌面 `Panel` `#161922` |
| `--surface-2` | `surface-2` | `#0a0908` | 输入框、内嵌块底 | `#0a0908`（`:578`）、`#0b0906`（`:250`）、`#0c0a08`（`:284/338/816`）、`#0c0a07`（`:514`）；桌面 `Panel2` `#1C2029` |
| `--surface-3` | `surface-3` | `#141009` | 浮层、弹层、悬停行 | `#141009`×8、`#100e0a`×3、`#191410`×3、`--panel3` |
| `--surface-wash` | `surface-wash` | `rgba(201,162,77,.06)` | 选中/高亮底 | `--sel`（`:895`） |
| `--line` | `line` | `#2b2318` | 面板线、卡片边 | `--line`×57、`index.html:445/448` 硬编码；桌面 `Line` `#2A2F3C` |
| `--line-strong` | `line-strong` | `#3a2f1f` | 强调边（选中框） | `--line2`（`:21`） |
| `--line-inset` | `line-inset` | `#221b13` | 内嵌块边 | `--line3`（`:894`） |
| `--text` | `text` | `#e9e2d4` | 正文 | `--text`；桌面 `Fg` `#E7E9EF` |
| `--text-muted` | `text-muted` | `#9a8f7e` | 次要文字 | `--muted`（`:1034`，覆盖 `:17` 的 `#8f8474`）；桌面 `Muted` `#8A91A4` |
| `--text-dim` | `text-dim` | `#726857` | 最弱文字、`≈0`/`—` | `--dim`（`:1034`）；`:1040` 的 `#726856` 是错字，并入 |
| `--text-on-accent` | `text-on-accent` | `#1a1610` | 金底上的字 | 桌面 `App.xaml:177-203` Primary 前景 |
| `--accent` | `accent` | `#c9a24d` | 主强调（金） | `--gold`、`rgba(201,162,77,…)`×47；桌面 `Accent` `#D8B36A` |
| `--accent-bright` | `accent-bright` | `#e8cd8a` | 强调前景/数字 | `--gold2`、`#f4e3bd`（`:192`）、`#cbb37a`×4 |
| `--accent-dim` | `accent-dim` | `#8a6d33` | 强调边、弱强调 | `--gold3`、`#5c4826`×10、`#6d6353`×4、`#a98f5c`；桌面 `AccentDim` `#3A3222` |
| `--accent-wash` | `accent-wash` | `rgba(201,162,77,.10)` | 强调底色块 | `rgba(201,162,77,…)` 系列 |
| `--danger` | `danger` | `#d24b34` | 负收益、错误 | `--red` |
| `--danger-bright` | `danger-bright` | `#f26a4d` | 错误强调文字 | `--red2` |
| `--danger-line` | `danger-line` | `#7a3226` | 危险按钮/错误条边框 | `#7a3226`×9、`#9a4229`（`:300`） |
| `--success` | `success` | `#8fb28f` | 正收益、通过 | `#8fb28f`×6、`--green`、`#5b8c5b`、`#6f9a72`；桌面 `Ok` `#5FC08A` |
| `--warn` | `warn` | `#d9a05a` | 注意、上限参照 | `#d9a05a`×6、`:499` 字色；桌面 `Warn` `#E0A94F` |
| `--warn-wash` | `warn-wash` | `rgba(217,160,90,.12)` | 注意底色块 | `#5a4324`×4（`:499` 底） |
| `--ele-physical` | `ele-physical` | `#b6a68a` | 元素：物理 | 现有暖灰 |
| `--ele-fire` | `ele-fire` | `#d9694a` | 元素：火焰 | 新增（无现存，由 `danger` 提亮派生，与危险红明度拉开） |
| `--ele-cold` | `ele-cold` | `#5f8fc4` | 元素：冰霜 | `--blue`（0 引用，复用为语义值） |
| `--ele-lightning` | `ele-lightning` | `#e8cd8a` | 元素：闪电 | 承接 `--gold2`（闪电走金） |
| `--ele-poison` | `ele-poison` | `#6d9b6f` | 元素：剧毒 | `--green`（0 引用，复用） |
| `--ele-arcane` | `ele-arcane` | `#a97bd4` | 元素：奥术 | `--purple`（0 引用，复用） |

颜色只用这 28 个 token；`index.html` 的 `:root` 与 `App.xaml` 的 ResourceDictionary 是**唯一**写 hex 的地方；同一 token 两端同值（一张调色板，迁移见 §3.5）；`--blue/--purple/--green` 不删，改名成 `ele-*` 的取值来源，避免再出现 0 引用 token。两个 token 同值不算重复（`ele-lightning` = `accent-bright`、`ele-physical` 承接暖灰）：语义不同、值相同即正确。

### 3.3 间距与圆角

`space-1..6` = 4 / 8 / 12 / 16 / 22 / 32（图标与文字、控件内边距、卡片内边距、面板内边距、区块间距、页面级分隔；桌面 Card 现 14 → 16）；`radius` = 6（按钮/输入框），`radius-lg` = 8（卡片/面板）。web 用 `--space-1…--space-6`（现有 `--s1…--s5` 改名，`:894-899`）；桌面用 `<Thickness x:Key="space-3">12</Thickness>` 这类资源（结构体资源走 TypeConverter，B3 首次落地构建验证一次）。间距必须是 4 的倍数，禁止 5/7/9/13 这类手写值。

### 3.4 按钮：一屏只有一个主行动

现状：求解页 6 个按钮 4 个权重（`index.html:1722-1783`），主按钮 `.primary` 是**红色**（`:300`），`app.js:3816` 又插了第三个 `.primary`；`.btn` 基类定义两遍（`:113`/`:298`）互相推翻。

| 权重 | class / 样式 | 底 | 字 | 用途 | 限制 |
| --- | --- | --- | --- | --- | --- |
| 主行动 | `.btn.gold` / `Primary` | `accent` | `text-on-accent` | 本屏唯一要用户做的事 | 一屏 ≤1 个 |
| 次行动 | `.btn.ghost` / `Ghost` | `surface-2` | `text` | 其余操作 | 一屏 ≤3 个 |
| 破坏性 | `.btn.danger` / `Danger` | 透明 + `danger-line` 边 | `danger` | 删除、清空、覆盖存档 | 必须二次确认，不得与主行动相邻 |

红色**不再是主行动色**：危险红只表达「会丢东西/会出错」，不表达「推荐点这里」；`.btn` 基类只留一份。

### 3.5 桌面笔刷迁移（不保留别名）

`src/Desktop/DeskrawlLab.App/App.xaml:9-18` 的 10 个 PascalCase 笔刷按 §3.2 最后一列迁移（`Bg→bg`、`Panel→surface`、`Panel2→surface-2`、`Line→line`、`Fg→text`、`Muted→text-muted`、`Accent→accent`、`AccentDim→accent-dim`、`Ok→success`、`Warn→warn`）：新 key 即该表 XAML 列，**值同步换成 web 值**（一张调色板），不留旧名（`AGENTS.md` §六.2：同一信息不许两个入口）。

**命名铁律**：token 名全小写、连字符分隔；web 写 `--<token>`，XAML 写 `x:Key="<token>"`——去掉 `--` 后**逐字符相同**，不做 PascalCase 转换，grep 一个名字同时命中两端。改名会波及 `App.xaml` 与全部 `FindResource("…")` 调用点，超出单卡两文件上限，见 `.workbuddy/reports/card-B1.md`「越界与需拍板」。

**已落地（B8，2026-12-09）**：桌面 10 个笔刷改成 15 个 token（上面 §3.2 XAML 列里真正有引用的那些），168 处引用全部改名，19 处写死 hex 归 token（含 `DarkTitleBar.cs` 改成从 `Application.Current.Resources["bg"]` 取色，不再留第二份 hex）；`FindResource` 调用数守恒 52→52，旧名 0 残留。**映射按用途而非按名字**，两处必须记住：

- `Panel2` 原用途是 hover/抬起底（比 `Panel` 亮），不是输入框底 → 6 处迁到 `surface-3`；真正的内嵌块才用 `surface-2`。
- `AccentDim` 原用途是**选中态底色**，9 处迁到 `accent-wash`（`accent` 压 `accent-dim` 只有 2.03:1，金底金字看不见；压 `accent-wash` 是 7.05:1）。悬停/焦点**边框**才用 `accent-dim`。

**对比度实测（WCAG 相对亮度）**：正文 15.6、次要 6.1、金色 8.1、金底字 7.5、警示 8.4、成功 8.3、锁定卡正文 4.77（改前 1.9）全部 ≥4.5；控件/卡片边用 `line-strong` 时对 `surface-2` 1.52、对 `bg` 1.54。**已知限值**：`line-strong` 对 `surface` 物理上限 1.48、`line` 只有 1.25——深色主题里细边是装饰性分隔，不是识别控件的唯一线索（控件另有底色差与文字），因此不为此抬亮整张掉进「灰边糊成一片」；真要 3:1（1.4.11 对「必要」边界的要求）需要全站重做边框策略，不在本轮。

**已落地（A7，2026-12-10）**：补齐 §3.2 表里剩下 13 个 token（`line-inset` `text-dim` `accent-bright` `danger` `danger-bright` `danger-line` `warn-wash` `ele-physical` `ele-fire` `ele-cold` `ele-lightning` `ele-poison` `ele-arcane`），桌面 28 个 token 与 web 一一对应；新增 `Danger` 按钮样式（`Ghost` + `danger-bright` 字色，只给删除这类破坏性动作，不用红底）；状态代价徽标负收益从 `warn` 改 `danger`（`warn` 是「注意/上限参照」，红是错误/损失，两种语义不许混）。

**A7 修掉的一个系统性 bug（后来者必读）**：`App.xaml` 的隐式 `<Style TargetType="TextBlock">` 里曾写过 `Foreground` —— 隐式 Style setter 的优先级**高于属性继承**，于是：

- 所有 `Button`/`CheckBox` 自己设的 `Foreground` 全部失效：主按钮金底上的字从来是米白 `text`（对比 ≈1.8:1，等于看不见），`NavItem`/`StateChip` 的选中金色、`ComboBoxItem` 的选中色同理；改动前 `Danger` 的红字完全无效（把 `Foreground` 临时写成 `#FF0000` 重建，删除按钮依然是米白，才确认元凶）。
- 修法：隐式 `TextBlock` 样式**只留字体/字号/渲染模式，永不写 `Foreground`**；文字色由各 `Window` 的 `Foreground="{StaticResource text}"` 往下继承（`MainWindow` / `ImportDialog` / `NameDialog` / `CalibrateDialog` 都加了）。
- 反过来，**`Control` 派生类（`ListBoxItem`、`TextBox`、`DataGridCell`…）带自己的默认前景色，不会从 Window 继承**，凡是有自己 `ControlTemplate` 的列表项样式必须显式写 `Foreground`（`GearView.xaml` 的 `GearRowItem` 因此补了 `text`，否则未选中行的装备名掉成灰字）。

**待 B5 收口的值差**：web 的 `--green #6d9b6f`、`--muted #8f8474`（被 `:1034` 覆盖成别的值）、`--panel/#12100d`、`--panel2/#171310`、`--panel3/#1d1813` 与 §3.2 的 `success/text-muted/surface*` 不同值——web 侧改名时必须**同时换成 §3.2 的值**，否则「一张调色板」只做到名字。

## 4. 最优解页 IA（web `#page-solver`；桌面暂无此页，按本节做）

目标：可信 / 可解释 / 可约束 / 可复现 / 可中断 / 可对比（`WORKPLAN.md` 判据）。现在结果区只有 3 个指标 + 一行说明（`app.js:3990-3996`），引擎返回的 `history`（`combo-solver.js:459`）拿到了却不渲染；约束区只有系统开关 + 技能/天赋保留（`index.html:1733-1749`）。下面每块都缺或不足。

### 4.1 线框（← 后面是数字来源函数）

```
┌ 最优解 · 装备/天赋毕业 ───────────────── 数据版本 v?  ← §4.5
│ 当前 12,345.6 DPS  ← simulate(cfg).dps（engine.js:1054）
│ 模式：高质量近似，非全局最优  ← combo-solver.js:464 approximate
│ ① 目标：职业/流派 战士·烈焰   装分 3,820 / 上限 4,000   锁定 3 件
│ ② 约束：☑装备 ☑天赋 ☐符文 ☐宝石  时间预算 [30 s]  装分上限 [4000]  禁用系统 [ ]  锁单件：腰带/项链/戒指
│ ③ 运行：[开始计算] [停止]  ▓▓▓▓▓▓░░░░ 62%  已用 12.4 s / 30 s
│          阶段：天赋 第 34 轮（每轮 1 次 simulate）← history.length（combo-solver.js:459）
│ ④ 结果：系统 本轮增益 累计增益 试算次数  ← history[]（combo-solver.js:459）
│          天赋 +3.21% +9.87% 1,204 ｜ 装备 +1.02% +11.00% 380 ｜ 符文 +0.31% +11.34% 96
│          合计 12,345.6 → 13,745.2 DPS（+11.3%）← gainPct（combo-solver.js:464-469）
│          逐件贡献（前 10 / 共 34）← rankAffixes.list（engine.js:1800）
│            头盔 守夜人 +1.84% ｜ 胸甲 熔渣 +0.92% ｜ 宝石·红 +0.44%（槽 3·第 2 颗）← solveGems.detail（engine.js:1955）
│ ⑤ 复现：快照 #4f2a · 种子 20261209 · 求解器 v2 · 数据 v3.2 [复制 JSON] [重跑]
│ ⑥ 对比：与快照 #3c81 比 +0.42%，差异系统：天赋（顺序不同）
└
└
```

### 4.2 约束区（现在只有 4 个系统勾选）

| 约束 | 控件 | 落到哪里 | 不可算时 |
| --- | --- | --- | --- |
| 装分上限 | 数字输入 + 当前装分提示 | 求解器过滤超限候选（`combo-solver.js:424` 加 `maxScore`） | 「装分数据缺失，上限不生效」 |
| 禁用系统 | 4 个勾选（装备/天赋/符文/宝石） | `systems` 白名单 | 该系统无求解器 → 勾选禁用 + `title` 说明 |
| 锁单件 | 逐槽位锁 | 候选生成时固定该槽 | 该槽无替代 → 锁按钮禁用 |
| 时间预算 | 档位 16/30/60 s | `duration` / `rounds` 上限 | — |

### 4.3 运行区（可中断是硬要求）

进度：引擎本身没有进度回调，**不许假造百分比**——用「已完成轮数 / 预算轮数」或「已用时间 / 预算时间」并写清是哪个。组合求解已分片且有真进度（`app.js:3956` 注释「分片执行：每片 ≤12ms，界面不冻结、进度是真的」、`3958` `solveComboGen()`、`3965` 渲染 `frac`），保留它；接 Worker 后 `frac` 仍须来自真实分片。停止：`[停止]` 用 `danger`，点击后 200ms 内回到可操作态，**保留已完成部分并标「已中断 · 结果不完整」**（`cancelSolve()` `app.js:3900`、`#svCancel` `index.html:1764` 已接，缺的是保留部分结果）。忙态：`[开始计算]` 禁用 + 文案「计算中…」，结果大数字位显示 `—` 占位而不是旧值（`withBusy()` `app.js:193`，已用于词条收益 `2495-2504`、装备取舍 `3232`、示例载入 `5283`）。

### 4.4 结果区（现在只给一个总分）

① **系统→增益→累计表**：每行一个系统，列 = 本轮增益 / 累计增益 / 试算次数，数据取 `combo-solver.js:459` 的 `history`（已记 `{step, system, dps, trials}`，只是不渲染）。② **逐件贡献**：装备/词条用 `engine.js:1800 rankAffixes` 的 `list[].delta`，宝石用 `engine.js:1916 solveGems` 的 `detail[].gainPct`（`engine.js:1955`；现在 `app.js` 没有消费者），按 Δ 降序、默认前 10、可展开。③ 整页周期口径，页脚写「周期 DPS · 按场景加权」，**禁止**出现「这一发」。

### 4.5 复现与对比（三样全缺）

| 要素 | 内容 | 现状 |
| --- | --- | --- |
| 版本 | 数据版本 + 求解器版本 | 页面只有 `#svVer`（`index.html:1730`），求解器版本无字段 → 新增；拿不到显示「查不到」，**不许编** |
| 种子 | RNG seed + 用到的随机点 | 求解器没有种子 → `combo-solver.js` 入口加 `seed`（C3） |
| 输入快照 | 深拷贝 `cfg` + `opts` + 约束，可复制/可回填 | 没有 → C3 |

快照回填 = 一键回单跳页（C3），回填后必须按 `singleShot` 重算，禁止直接搬 DPS 数字。**对比**：两个快照相减总 DPS 差、逐系统差、逐件差，差异要能归因到具体条目，只给总分不算对比。

## 5. 不专业清单 → 规范条款

两份证据报告每条都能映射到上面某节，改完一条划掉一条。

| # | 问题（证据） | 条款 |
| --- | --- | --- |
| 1 | 8px 中文「三选一」（`index.html:393`）、8.5px 分档（`:949`）、9.5px 24 处（`:1033` 自承读不出）、半像素 8.5/9.5/11.5/12.5；桌面 92 处字面量字号、`SingleShotView.xaml:206` 写死 46 | §3.1 八档 + 最小 11px + 禁字面量 |
| 2 | `:root` 外 290 处 hex / 151 值；卡片底 3 种、输入底 4 种、绿 4 种、`--dim` 差 1；12 个 0 引用 token；桌面 19 处写死 hex（`desktop-inventory.md` 第 1 条） | §3.2 + §3.5 迁移 |
| 3 | 红色 primary（`:300`）、6 按钮 4 权重、`.btn` 定义两遍（`:113`/`:298`） | §3.4 |
| 4 | 桌面 5 个平级 Ghost + 无确认删除（`SingleShotView.xaml:98-109`） | §3.4 |
| 5 | 改输入不给 ↑x%（web 两处、桌面 0 处）；负收益/零收益被 `filter(>0)` 吞掉（`app.js:2354`）；`+-3.20%` 式手拼符号（历史 bug，现由 `fmtPct()` `app.js:4568` 收口） | §2.1 §2.2 §2.3 |
| 6 | 静默 catch（采集期 36 处中 14 处，`web-ui-evidence.md` §3；B6 后抽查已无） | §2.4 可归因失败 |
| 7 | 忙态仍缺（`aria-busy`/`aria-live` 均 0）；组合求解已分片有进度但未 Worker 化；中断已接却不保留部分结果（`app.js:3900`）；桌面无加载态（`SingleShotView.xaml.cs:305-320` `Recalc()` 直接 `await CalcAsync`，输入不禁用、无占位） | §4.3 |
| 8 | 只看总分，`history` 不渲染、宝石 `detail` 被丢 | §4.4 |
| 9 | 无种子/无版本/无快照；约束只有 4 个系统勾选 | §4.2 §4.5 |
| 10 | 截断无 title（`index.html:143/781/145`）；空态只改 SubText（`AllSkillsView.xaml.cs:46-48`） | §5.1 |
| 11 | `label[for]`=0、`aria-live`=0（`web-ui-evidence.md` §7） | §5.2 |

### 5.1 空态 / 截断 / 忙态三件套

空态 = 一句「现在没有任何结果」+ 一句「为什么」+ 一个下一步按钮，三件缺一不可（`index.html:1772` 是唯一手写的完整空态，可照抄）。截断 = 任何 `text-overflow: ellipsis` / `CharacterEllipsis` 必须同时给 `title`/`ToolTip` 全量文本，chip 的 title 写内容不写「点击切换」（`app.js:4962`）。忙态见 §4.3，桌面按钮 `IsEnabled=false` + 大数字 `—` 占位。

### 5.2 可达性最小集（B7 范围）

`label for` 必须指向控件 id（现在 138 个 label、0 个 for）；结果区容器加 `aria-live="polite"`；图标按钮必须有 `aria-label`（80 个 button 只有 5 个）；正文对比度只用 `text`/`text-muted`，不用 `text-dim` 承载正文。

## 6. 落地指引（后续卡直接引用）

| 卡 | 做什么 | 交付说明里写 | 关键条款 |
| --- | --- | --- | --- |
| B2 | web 单跳页每个状态旁显示 ↑x% | `本卡实现 DESIGN.md §2.1 §2.2 §2.4` | 来自 `singleShot`；负收益也要显示 |
| B3 | 桌面单跳页徽标 + 加载态 + 空态 | `本卡实现 DESIGN.md §2.5 §4.3 §5.1` | `CostBadge`、`IsEnabled`、三件套 |
| B5 | web 视觉 token 收口 | `本卡实现 DESIGN.md §3.1 §3.2 §3.3 §3.4` | 字号 ≤8 档；`:root` 外 hex 先降到 ≤60（分两步） |
| B6 | web 失败/忙态可见 | `本卡实现 DESIGN.md §2.4 §4.3 §5.1` | 静默 catch 归零 |
| B7 | 可达性最小集 | `本卡实现 DESIGN.md §5.2 §5.1` | `label for`、`aria-live`、截断 title |
| C1 | 最优解可解释 | `本卡实现 DESIGN.md §4.4` | 系统→增益→累计表 + 逐件贡献 |
| C2 | 可中断 + Worker | `本卡实现 DESIGN.md §4.3` | 进度不许假造、保留部分结果 |
| C3 | 快照 / 对比 / 回单跳 | `本卡实现 DESIGN.md §4.5` | 版本+种子+快照，回填后重算 |

## 7. 维护

新 token 先在本文件加行（值、用途、吸收了哪些旧值），两端同时加，不许只加一端；改名/删 token 必须先全仓 grep（`deskrawl-damage-lab/` + `src/Desktop/`）确认 0 引用；确实无法归入现有 token 的写进「例外」小节并注明失效条件，临时 hex 不算例外算违规；本文件不定义数值口径，冲突时以 `SKILL.md` 为准。

> 证据基线：`.workbuddy/reports/web-ui-evidence.md`（235 行）、`.workbuddy/reports/desktop-inventory.md`（93 行）、`SKILL.md` §四 §五、`AGENTS.md` §五 §六、`CONTRIBUTING.md` 前端约定。行号按 v1.0 建立时的 HEAD，允许漂移 1-2 行，以内容为准。