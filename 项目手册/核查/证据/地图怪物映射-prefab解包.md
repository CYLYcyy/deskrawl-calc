# 地图 ↔ 怪物映射：从 sharedassets0 解出（G-11 关闭证据）

> 2026-12-13。结论：G-11 不是「零交集」，而是**连接键在 prefab 的组件列表里**，不在两张 SO 表之间。

## 1. 结论

- `MapData` 的每个怪位 `EncounterData.Enemies[].EnemyPrefab` 是一个 `pathID`，它指向 `Deskrawl_Data/sharedassets0.assets` 里的 **GameObject**（不是 ScriptableObject）。
- `so_dump/Enemy.json` 的 76 条也是 `MonoBehaviour`，`_pathid` 66812–68382，它们是**挂在这些 GameObject 上的 `Enemy` 组件**（`public class Enemy : Character`，`dump.cs` TypeDefIndex 5996）。
- 两张表确实没有互相引用（所以过去判成零交集），但 `GameObject.m_Component` 把它们连起来：`prefab(pathID, m_Name)` → 组件里的 `Enemy(pathID)`。
- 解包结果：81 张图里 80 张有普通遭遇池（`TrainingGrounds` 只有训练木桩）、29 张有保底首领；被引用的 **73 个 prefab 全部解出**，悬空 0 个。名字直接来自 `GameObject.m_Name`（`Spider`、`Wolf`、`DefiledKeepDragon`…）——`Enemy._name` 为空是混淆器的结果，不影响这一步。

## 2. 复现

```
python tools/ingest-map-enemies.py \
  --dump <Deskrawl-Reverse>/data/so_dump \
  --sharedassets "<Steam>/steamapps/common/Deskrawl/Deskrawl_Data/sharedassets0.assets"
```

- 依赖 UnityPy（`Deskrawl-Reverse/.venv` 内有）；只在 ingest 时用游戏本体，CI 不需要。
- `flow ingest` 里是 `ingest:map-enemies`，找不到游戏资源或 UnityPy 时**跳过并说明**，不失败。
- 输出 `truth/map-enemies.json`：`prefabs[]`（prefab → 名字 / enemyPid / 基础生命 / 基础伤害 / 是否首领）+ `maps{}`（每张图的普通池、保底首领、二号首领、大秘境怪种池）。`--check` 比对现有文件。

## 3. 两个已核对的点

- **prefab 的 `pathID` 与 `Enemy` 组件的 `pathID` 分属两个号段**（6472–24200 vs 66812–68382），这正是过去找不到交集的原因；它们同处一个 `.assets` 文件，`fileID = 0`。
- **大秘境怪种池**（`MythicNormalEnemies` / `MythicBossEnemies`）是 PPtr 数组而不是 `EncounterData`，脚本单独处理；`MythicDungeon` 单图挂 2 个普通怪 prefab + 1 个首领 prefab。

## 4. 边界（不要过度解读）

- 解出来的是**配置**：某图某套遭遇里有哪只怪、几只、哪一排、池权重。**线上实际刷什么由服务端 run plan 决定**（与秘境倍率同一类限制）。
- 基础生命/伤害是 Lv1 底值；进战斗要乘等级曲线（§12）与难度倍率。
- 精英不是独立怪物配置，是普通波的掷骰升级（§12.5.1），所以池里不会出现「精英版 prefab」。
