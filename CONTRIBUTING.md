# 开发说明

> 这份文件是**给改代码的人（含 AI）看的**，不随 skill 分发到用户机器。
> 玩家需要的操作说明在页面里，运行 skill 需要的规则在 `SKILL.md`。
> 判断一条信息该放哪：**装了 skill 的用户用得上吗？** 用不上就是开发知识，写这里。

## 数据扩展

### 新增仆从（`deskrawl-damage-lab/data.js` → `MINIONS`）

| 字段 | 含义 |
|---|---|
| `bonus` | 被动文本与数值（基础值） |
| `bonusPerLevel` | 每级成长；引擎按 `Base + PerLevel × (L−1)` 计入 |
| `cap` | 车厢容量 |

被动与协同的权威来源是 `minion-data.js` 的 `PASSIVES`（对应真源 `SlaveData.Passives`）。
16 只仆从有主动技能，记在 `ABILITIES`，但真源未展开伤害倍率，**不计入 DPS**，只能作机制标注。

### 新增传奇（`data.js` → `LEGENDARIES`）

- `slot` 必须是 12 部位名之一（戒指写「戒指」，两枚戒指共用）。
- `conf` 三档：`official`（数值可直接用）/ `modeled`（需覆盖率折算）/ `none`（该基底无被动）。
- 传奇身份存在 `gearBuild.slots[].leg` 上，**不要**再引入独立的传奇开关。

### 新增符文（`runes.js`）

每枚符文都有 `stat` 成长与可选 `ability`。套装效果只能由六槽统计触发（2/4/6 件），
**禁止**引入「选套装 + 件数」的简化模式——那会丢掉每枚符文的自身属性。

## 前端约定（这些是给改界面的人看的，不进用户包）

### 1. 一件事只有一个落点

同一信息可以有两处展示，但**不允许有两个可写入口**。
出现「这里改了那里没变」，先怀疑数据模型把同一实体拆成了两份，改模型而不是加同步代码。

历史教训：「传奇特效」曾是独立面板，与 12 件装备并行，于是「切到头盔、列表还列武器传奇」这种错位在结构上必然发生。
现在传奇 id 写在装备记录上，同步这个动作本身就不存在了。

### 2. 选项要带代价

任何让用户在多个选项间选择的控件，**能算收益就必须把收益写在选项旁边**
（这一件 +X% 秒伤、这个词条 ↑y%、这个天赋再投 1 点 ↑z%）。
算不出就明说「待实测」，不摆无量纲的选项堆。

### 3. 主路径不跑重计算

进页面只渲染已有结果；昂贵试算（词条边际 `rankAffixes`、天赋每点收益、组合求解）
必须由用户显式进入某个视图才触发，并按内容指纹缓存。卡顿会被读成「这页不好用」。

### 4. 选择器只有一种交互

选项超过约 10 个时**不要用原生 `<select>`**。统一用 `openPickAll()` / 词条库浮层：
搜索框 + 按乘区/类型分组 + 当前值高亮 + 已占用置灰 + 收益标注。Esc 与点遮罩关闭。

历史教训：装备页曾有 40+ 项原生下拉，用户一屏只能看 8 条、无法搜索、主副词条长得一样。
仆从装备也曾是 5 个下拉，与装备页已经改好的交互并存——**同一类选择出现两种做法本身就是 bug**。

### 5. 单跳与周期两套口径在界面上必须分得开

- 单跳：状态逐项 0/1，**勾选即确认**；结果区顶部必须有横幅说明「当前是全开上限参照，还是已按你勾选的状态」。
- 周期：按覆盖率加权，不出现任何单跳瞬时数字。

两套口径的切换控件必须显式（`#dmScope` 的段按钮），禁止在同一屏混排两种数字。

### 6. 装备页信息架构

三个视图：`装备栏` / `词条收益` / `批量与换算`，不要堆成一条长页面。
装备栏 = 12 部位纸娃娃（武器居中、左右各 5 件、中央角色位）+ 右侧选中件详情
（页签：词条 / 换传奇 / 宝石）。全局「装分 / 掷骰」只在批量视图里显式点按钮才应用到 12 件。

## 数值口径红线（改引擎/求解器前先读）

1. **`simulate(cfg)` 必须只读入参。** 符文会往 `cfg.skillLevels` 里累加技能等级，所以
   `aggregate()` 入口统一复制一层 `cfg` + `skillLevels`。任何"顺手把中间结果写回 cfg"的写法
   （曾有过 `cfg._vulnBonus += …`）都会让**反复 simulate 的分数一路往上飘**：组合求解、
   词条边际、自动天赋都是同一个 cfg 反复打分，飘一次就全错。
   自检方式：同一个 cfg 连跑 200 次，dps 必须逐位不变，且跑完后 `cfg.skillLevels` 仍是原值。
2. **传奇身份只有一处真源：`gearBuild.slots[].leg`。** `cfg.legendaries` 是派生只读视图。
   任何 patch 了 `leg` 的代码路径都必须同步重算 `legendaries`（参考 `ComboSolver.withBuild`），
   否则会出现"报告值有传奇、应用值没有"这类两个构筑的错位。
3. **卸下 = `slot.none`。** 词条聚合、宝石、传奇派生三处都要短路；漏一处就是"没穿装备还吃它的属性"。
4. **仆从装备没有"面板"这一层。** 用 `AF.buildGear({ gearBuild: 仆从装备, gear: {} })` 拼；
   带着玩家 `gear` 拼会把面板算两遍。另外 `addMods` 不能相加乘法恒等字段
   （`emptyMods().weaponDamageMult` 默认 1，1+1=2 会让武器伤害翻倍）。

## 改动后必跑

```bash
node deskrawl-damage-lab/agent/tools/build-kb.mjs       # 重建知识库
node deskrawl-damage-lab/build-standalone.mjs           # 重建单文件
node deskrawl-damage-lab/agent/tools/calc.mjs --check   # 自洽校验（必须 PASS）
node deskrawl-damage-lab/agent/tools/invariants.mjs      # 不变量体检（必须 28/28）
node deskrawl-damage-lab/agent/tools/test-brittle.mjs    # 已裁决的乘法结构
git diff --exit-code                                    # 产物没同步会有输出
```

`invariants.mjs` 是与 `calc --check` 互补的一层：`--check` 验"同一条公式两次算得一样"，
它验"这条公式有没有人消费、方向对不对"。加新词条/传奇/天赋时，字段写进 `s` 但没人读
（旧版 `flags.thornsPct` / `thornsFromArmor` 就是这样）只有这一层能抓到。

高风险改动（`engine.js` 的 `simulate`/`aggregate`、`rankAffixes`、`findAb` 副作用、求解器评分）
前后必须跑 `baseline.mjs --compare baseline-before.json`，逐项确认 diff 在预期内。
