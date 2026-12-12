# 续做交接 · 2026-12-12（承接收工交接后的"继续做"）

> **本轮做了什么**：拉取后发现远端领先 39 个提交（另一工作线完成 L0 收口主体），本轮在其基础上补了两处结构审计明确点名的缺口，并做了桌面端编译实证。共 2 个提交（`bb9b237`、`4799f84`），可 push。
>
> **验证链**：`flow verify` 24/24、`flow ship` 28/28（fresh 通过）、WPF 编译 0 warning/0 error。工作区干净。
>
> 本文只记**本轮完成**与**仍未完成（含原因/前置条件）**；结构、工作流、纪律以 `AGENTS.md` 为准。

## 0. 本轮完成

| # | 事项 | 证据 | 提交 |
|---|---|---|---|
| 1 | 补 `enemies`/`bosses` 真源门禁 | 新增 `tools/check-enemy-bosses.mjs`：enemies 76 条逐字段对齐 SO Enemy.json（hp=BaseMaxHealth.value / dmg / level / xp=PlannedXP）+ 107 处 abilities 反查；bosses 61 行 enemyPid/hpBase 对齐 SO。实测 76/76+61/61 全一致，正负双向（注入 hp 错误/伪技能/boss hp 错误）均精确报错。接入 `flow verify` 第 20 步 | `bb9b237` |
| 2 | 修桌面端编译产物 gitignore 残留 | `.gitignore` 旧路径 `src/Desktop/**` 是结构重组残留 → 补 `desktop/**/bin|obj`。本机装 .NET 8 SDK（8.0.428，用户目录 `/root/.dotnet8`，不入库）+ `-p:EnableWindowsTargeting=true`，WPF 编译成功 | `4799f84` |
| 3 | 纠正两处过时的结构审计结论 | §8② "无 SDK 验不了" → 已验编译；§5.4 "30+ 探针未纳管" → 已跟踪 184 个；§1/§3 门禁覆盖矩阵更新为 24 项 | `bb9b237`、`4799f84` |

> 说明：`dist/skill/` 是 gitignore 产物，远端改了源 `SKILL.md`/`build-skill.mjs` 后本地产物陈旧，首次 `flow verify` 在 `verify:skill-package` 红——非代码缺陷，`flow build` 重建后即绿。新门禁脚本接入 `flow` 是必须的：`check-repo-structure.mjs` 强制每个 tools 脚本有 flow 入口，CI 只调 `flow verify` 一条命令。

## 1. 仍未完成（本环境确实做不了，非遗漏）

### 未决台账 5 条（`truth/unresolved.json`，open 4 + undecidable 1）
| id | status | 关闭前置条件 |
|---|---|---|
| G-11 | undecidable | 地图↔怪 ID 空间零交集，已证明当前手段不可解，记录为不可解 |
| U13 | partial | 角色页攻击力 C=470.7 的**构成**未定 → 换白字不同的武器再记（方案 A3），游戏内实测 |
| U14 | partial | 评分资源项（最大法力+100→攻击力+4.08%）→ 换一件带最大法力词条的装备再记（A6） |
| U15 | partial | 面板闪电 196.6% 的 ×1.25 乘子写入点未定位 → 换无 Elemental 项链看是否回 157.3%（A7） |
| G-15 | open | 终斩印戒能力 id 64251 在 1.0.5 不存在 → 需更高版本 SO dump 或游戏内实测该戒指触发飘字 |

→ 全部需要**游戏客户端实测**或**更高版本 SO dump**，本沙箱无法构造，属诚实缺口，非欠账。

### 桌面端"能编译 + 能截图 + 与 calc 对得上"三环
- ✅ 能编译：本轮实证通过（WPF 0/0）。
- ❌ 能截图：需 Windows GUI，Linux 无 WPF 运行时。
- ❌ bridge 与 calc 对拍：CI 静态校验随包路径，真值需在 Windows 上跑 `--shot`。
- ⇒ 勿在文档写"桌面端三环全验"。

### 视觉门禁（`flow visual`）
- `visual:gate` 不在 `verify`（需 Chrome），且 02 视觉语言实现在另一副本 `deskrawl-damage-calc-beta`（分支 `feat/02-frontend-overhaul`），本仓 `web/` 无设计 token。
- ⇒ 二选一未定：把 beta 视觉层并回本仓（推荐），或明确"本仓只验功能、视觉在 beta"写进 `AGENTS.md`。需用户拍板。

### panel.aggregation 结构化（角色实读文档 §7.4 点名的欠账）
- **本轮判定不做**，理由：§2.3.3 的 16 项换算表是 Lv70 法师**当期实读快照**（如 `(1204+2608.5)×1.7153=6539`），随角色变化，不是机制常量，写进 `truth/` 反而错；11 条属性转换在附录 D 只有 1 处 SO 描述，其余是脚本效果，证据强度不足。§2.3 散文已完整记录且受 `verify:ai-doc` 出处校验保护。
- 若要补：只应结构化**机制常量**（7 池偏移/条目数、SourceStat→TargetStat×Fraction 定义、智力 1:1 计入魔抗），且需从反汇编/SO 取证据，不从快照抄。U15 仍 open 说明这块本身未定。

### tag `milestone-mechanics-truth`
- 仍指向 `dafdebb`（落后 HEAD 多提交），是否移动/新建由用户定。

## 2. 验证基线（接手 30 秒体检）

```bash
cd /workspace/deskrawl-calc
node tools/flow.mjs verify        # 24/24 只读门禁
node tools/flow.mjs ship          # 28/28 含 fresh 内容哈希
node tools/check-enemy-bosses.mjs # 敌人/首领 SO 一致性（SO 不可用时自动跳过）
# 桌面端编译（需 .NET 8 SDK + EnableWindowsTargeting）：
/root/.dotnet8/dotnet build desktop/DeskrawlLab.App/DeskrawlLab.App.csproj --nologo -v q -p:EnableWindowsTargeting=true
```

## 3. 关键约定（别踩坑）

1. **单一来源**：一个事实只有一个可改源；双写是漂移根源。门禁不是分散的前提。
2. **扩集/门禁成对**：新数值来自 SO/反汇编/实测，禁止从手册抄进 `truth/`。门禁是"只读 + 快 + 失败指明改哪处"。
3. **SO dump 契约**：有 dump 强校验、无 dump 跳过（CI 可过）——`check-status-effects` / `check-enemy-bosses` 等均按此。
4. **散文不承担断言**：数值只在 json；01 只给口径/指针。docs 类门禁只验"散文没复制真源 + 指针一致"。
5. **tool 必须有 flow 入口**：`check-repo-structure.mjs` 强制，新脚本不接 flow 会红。
6. **提交**：默认只提交不 push；本轮 push 是用户明确授权。
