# Deskrawl Probe 归档格式

本文描述当前归档协议 **`deskrawl-probe/0.3`**。协议版本与插件版本相互独立：程序集版本变化不一定改变归档格式，读归档时应先检查 `schema_version`。

## 先看结论

一次命中会产生一条 `damage` 事件，以及命中调用前、返回后的各一条资源快照。三类文件各管一件事：

| 文件 | 只回答的问题 |
| --- | --- |
| `manifest.json` | 这次归档是谁、什么构筑、具备哪些采集能力、最终计数；角色和伤害来源的固定身份也放在这里。 |
| `events.jsonl` | 这一次伤害调用的原始参数、返回值和扣血结果；角色和来源只写 ID。 |
| `snapshots.jsonl` | 某个调用边界实际读到的生命/法力，以及目标、当前玩家和独立施伤者（若有）的状态列表；每条读数有独立 ID，由事件引用。 |

因此，`damage` 里没有内嵌的 `attacker`、`target`、`source`、`hp_before`、`hp_after` 或结束时间。想知道“Actor-1 是谁”，查 `manifest.dictionaries.actors`；想知道“Actor-1 在命中前是多少血”，用 `snapshot_before_id` 找回对应快照。身份只在字典里登记一次；每个伤害调用有自己的 before/after 边界读数，不借用别的调用的数值。

生命、法力和状态不会重复塞进 `damage`：先按 `snapshot_*_id` 找边界，再从 `readings` 按 `role="target"`、`role="active_player"` 或可选的 `role="attacker"` 找对应条目，最后看该条目的 `statuses`。例如“命中前目标有哪些状态、各剩几秒”，应查 `before` 快照的目标条目；快照 ID 为空表示该边界没有成功保存，而不是没有状态。

每个归档目录包含 `manifest.json`、`events.jsonl`、`snapshots.jsonl`。所有文件都是无 BOM 的 UTF-8、LF 换行；JSONL 一行一个 JSON 对象。原始整数不转成浮点数。

## 一次伤害的读取顺序

下面的数值来自离线自测的合成数据，仅用于演示字段之间的关系。

1. `manifest.dictionaries` 登记 `actor-1`（敌方目标）、`actor-2`（当前玩家）、`source-1`（技能）、可选的合成直击来源，以及由状态定义登记的可选 `source-3`（`kind="status"`）。
2. `snapshots.jsonl` 的 `snapshot-000001` 是 `call_id=1` 的 `before`：目标生命 `1000`，玩家生命 `7332`、法力 `220`，各自带 `statuses`；自测里目标有一个合成状态，玩家为空数组。
3. `snapshot-000002` 是同一调用的 `after`：目标生命 `997`，玩家法力为 `null` 并带一条快照级警告；自测还模拟了两人的 `statuses` 均不可用（`null`）及对应警告。
4. `events.jsonl` 的该条 `damage` 指向这两个快照：`hp_delta = 1000 - 997 = 3`。
5. 它还有 `nested_hp_delta: 2`、`nested_hp_complete: true`，所以 `own_hp_delta = 3 - 2 = 1`：三次掉血里有一次是本调用自身，两次由嵌套子调用声明。

最小关系示例（字段已省略，实际记录是单行紧凑 JSON）：

```json
{"kind":"damage","call_id":1,"attacker_id":"actor-2","target_id":"actor-1","source_id":"source-1","snapshot_before_id":"snapshot-000001","snapshot_after_id":"snapshot-000002","hp_delta":3,"nested_hp_delta":2,"own_hp_delta":1,"nested_hp_complete":true}
```

读取器可按以下顺序解析：

1. 检查 `manifest.schema_version`、`capabilities`、`limitations`、`writer_errors` 和 `counts`，判断该归档的覆盖范围与是否完整封存。
2. 从 `events.jsonl` 按 `seq` 读事件；忽略无法识别的 `kind`，不要把未知字段当作错误。
3. 对 `damage` 的 `attacker_id`、`target_id`、`source_id` 查 `manifest.dictionaries.actors/sources`。
4. 对 `snapshot_before_id`、`snapshot_after_id` 查 `snapshots.jsonl` 的 `snapshot_id`；`null` 表示该边界没有成功入队，不表示数值为零。

`events.jsonl` 与 `snapshots.jsonl` 是两条独立的写入流，不保证跨文件到达顺序；应通过显式 ID 和 `call_id` 关联，不能假设“快照文件第 N 行”一定对应事件第 N 行。

## 通用约定

- **缺失与零不同**：明确的零写 `0`；没读到可信值写 `null`，并在该事件或快照的 `warnings` 中说明局部缺口。不要用 `0`、上一帧数值或推算值填补。
- **时间**：`t` 是游戏时钟 `UnityEngine.Time.time` 的秒数，单调但不等同于墙钟；`t_wall` 是相应边界的 UTC ISO-8601 时间；`frame` 是 Unity 帧号。它们各自独立，不能混为一个字段。
- **序号**：`seq` 只属于 `events.jsonl`，从 `0` 递增。`call_id` 只在本次归档内标识一次实际进入的伤害调用，`parent_call_id` / `root_call_id` 表达嵌套。快照有自己的 `snapshot_id`，不占用事件 `seq`。
- **作用域**：`actor_id`、`source_id`、`call_id`、`snapshot_id` 都只在单个归档内有效，不跨归档比较。
- **警告分层**：没有发生的事情不写成带值的结果。该次事件读不到的字段放在该行 `warnings`；整套方法的固定边界只写一次在 `manifest.limitations`；内存读取器的实际告警单独在 `manifest.reader_warnings`。正常命中可以没有 `warnings`。

## `manifest.json`

开始记录时立即写入，之后登记新身份、封存时原地原子更新（临时文件后替换）。它不是只追加文件；运行中写盘的操作不会改变已写入事件的语义。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `schema_version` | string | 固定为 `deskrawl-probe/0.3`。 |
| `archive_id` | string | 归档目录名；也出现在 `archive_start`。 |
| `plugin_version` | string | 写入该归档的插件版本，当前为 `0.1.0`；以归档实际记录为准。 |
| `started_at`, `ended_at` | string / null | UTC 墙钟时间；运行中 `ended_at=null`。 |
| `started_game_t`, `ended_game_t` | number / null | 开始、封存时的游戏时间。 |
| `started_frame`, `ended_frame` | integer / null | 开始、封存时的帧号。 |
| `seal_reason` | string / null | 封存原因，如 `manual_stop`、`exit`；未封存为 `null`。 |
| `mapId`, `mapName` | null | 当前未取得，明确为 `null`。 |
| `mode` | string | 当前手动流程为 `manual`。 |
| `game` | object | `unity_version`、SHA-256 校验过的 `assembly_sha256`；`version` 与 `patch` 尚未从可信来源取得，为 `null`。 |
| `capabilities` | object | 见下表；`true` 只表示该类数据已接入，不代表覆盖了所有游戏情况。 |
| `limitations` | array | 全局采集边界的 `{code, detail}` 列表，每条只写一次。 |
| `reader_warnings` | array | 本次构筑读取的实际告警，前缀区分 `memory_reader:` 与 `memory_reader.live:`；与命中事件无关。 |
| `fields` | object | 给人读的字段语义说明，不是机器枚举。 |
| `build` | object/null | 开场时只读读取的构筑 payload；成功记录时通常为带 `meta`、`live` 等键的对象。 |
| `dictionaries` | object | `actors` 与 `sources` 两个 ID 映射；`sources` 除了伤害来源，也登记快照中引用到的状态定义；见“身份字典”。 |
| `counts`, `writer_errors`, 可选 `writer_last_error` | object / integer / string | 封存时的计数与写入健康状态；运行中也会刷新。 |

`capabilities` 的当前值：

| 键 | 当前值 | 含义 |
| --- | --- | --- |
| `damage` | `true` | 记录 `Enemy` 的伤害入口调用与可观测扣血。 |
| `build` | `true` | 开场采样一次；字段完整度由 `build` 内的读取警告决定。 |
| `resources` | `true` | 仅指命中前/后边界的目标生命与当前玩家生命/法力读数。 |
| `cast` | `false` | 不采集实际施放、技能身份或逐槽尝试。 |
| `statuses` | `true` | 只读记录命中边界上目标与当前玩家的活动状态列表，包含类型标签、计时/层数等观测字段和部分已解码行为；不是周期伤害归因或完整时间线。 |
| `geometry` | `false` | 不采集位置、距离、朝向、碰撞或地图几何。 |
| `lightweight_sampling` | `false` | 没有周期性轻量资源时间线。 |
| `periodic_sampling` | `false` | 没有 250ms 周期快照。 |

当前十一条 `limitations.code`：`game_version_patch_unknown`、`map_identity_unknown`、`source_asset_identity_unknown`、`hit_outcome_not_observed`、`cast_not_collected`、`statuses_on_hit_boundaries_only`、`status_semantics_partially_inferred`、`geometry_not_collected`、`snapshots_on_hit_boundaries_only`、`actor_id_session_scoped`、`snapshot_resource_scope`。其中 `statuses_on_hit_boundaries_only` 说明只读边界活动列表及 `null`/`[]` 区别，`status_semantics_partially_inferred` 说明语义尚未实机验收、未解码部分行为且不重算最终伤害。读取方应容忍未来新增的 code；完整说明见各归档里的 `detail`。

`counts` 字段：

| 字段 | 说明 |
| --- | --- |
| `event_lines`, `snapshot_lines` | 写入线程实际写出的物理行数。 |
| `damage_lines` | 已被事件队列接受的 `damage` 条数；无丢行且无写入错误时等于实际事件文件中的 `damage` 行数。 |
| `control_lines` | `event_lines - damage_lines`；正常封存的归档通常为 `2`，即开始与封存各一行。 |
| `snapshot_accepted` | 已被快照队列接受的快照条数。 |
| `actor_entries`, `source_entries` | 字典中已登记的角色、来源条目数量；`source_entries` 也计入快照中首次登记的状态定义。 |
| `dropped` | `dropped_events + dropped_snapshots`；队列满导致未接受的条数。 |
| `dropped_events`, `dropped_snapshots` | 分别统计两条流，不能混为一个总数。 |

正常样本应满足 `dropped=0`、`writer_errors=0`、`snapshot_lines=snapshot_accepted`、`event_lines=damage_lines+control_lines`，且有末尾 `archive_seal`。若队列拒收过条目，事件的 `snapshot_*_id` 可能为 `null` 并带 `before_snapshot_not_persisted` / `after_snapshot_not_persisted`；已接受一条流却未接受另一条时，可能留下只有事件或只有快照的孤儿记录。`writer_errors>0` 时，`damage_lines` 是接受数而不是成功落盘数；审计时应以物理行和错误字段为准，不把该归档当成无缺样本。

## `events.jsonl`

### 控制行

- `kind="archive_start"`：正常为首行，`seq=0`，包含 `schema_version`、`archive_id`、`plugin_version`、`t`、`t_wall`、`frame`。
- `kind="archive_seal"`：正常为末行，包含 `schema_version`、`t`、`t_wall`、`frame`、`reason` 和保持递增的 `seq`。每次开始/封存各成一个归档；封存是幂等的。
- 异常退出可能缺少 `archive_seal`；读取方应把未封存样本降级处理，不补写封存行。

### `kind="damage"`

原始入口为 `Enemy` 的 8 参覆写 `bqp`（`TakeDamage`）。只有原方法正常返回后才记录该次命中；原方法抛出时异常继续交给游戏，不产生完整 `damage` 行。探针不改变传入参数与返回值。

| 字段 | 类型 | 来源与语义 |
| --- | --- | --- |
| `seq` | integer | 事件流序号。 |
| `call_id`, `parent_call_id`, `root_call_id` | integer / null | 本次调用、直接父调用（顶层为 `null`）、最外层调用。由实际进入钩子的调用栈分配。 |
| `t`, `t_wall`, `frame` | number, string, integer | 进入钩子、调用原方法前的时间与帧；如需返回时间看 `after` 快照。 |
| `attacker_id`, `target_id` | string / null | `manifest.dictionaries.actors` 的 ID。 |
| `source_id` | string / null | `manifest.dictionaries.sources` 的 ID；无来源时按规则可能为合成直击来源或 `null`。 |
| `raw_damage_type` | integer | 入口传入的原始枚举整数，不替换成猜测。 |
| `damage_type` | string / null | 仅对原始值映射：`0 physical`、`1 fire`、`2 cold`、`3 lightning`、`4 poison`、`5 arcane`；其他值 `null` 并带 `unknown_raw_damage_type`。 |
| `crit` | boolean | 入口 `crit` 布尔原值；不是探针独立复算的结果。 |
| `is_dot` | boolean | 当且仅当非空 `source` 的 IL2CPP 运行时类名是 `StatusEffectData` 时为 `true`。这是伤害入口来源对象种类的代理判断，**不等于**已经观测到周期跳数、层数或实际 DoT 状态，也不表示 `statuses` 已读全；没有来源时为 `false`。实际边界状态看快照。 |
| `amount` | integer | 入口传入的原始伤害数，保持 64 位；不等于实际扣血。 |
| `snapshot_before_id`, `snapshot_after_id` | string / null | 指向 `snapshots.jsonl`；`null` 说明该边界快照未入队，见行内警告。 |
| `hp_delta` | integer / null | 同一目标在调用前/后的 `Character` 生命字段差 `before.health - after.health`。可观测字段差；在两次边界之间可能有其他同时发生的变化。 |
| `nested_hp_delta` | integer | 此调用存续期间，直接嵌套且目标相同的子调用已观测到的正向 `hp_delta` 之和；没有时为 `0`。 |
| `nested_hp_complete` | boolean | 是否成功读全本调用所有同目标嵌套子调用的生命差。`false` 时不应把 `own_hp_delta` 当成完整自身伤害。 |
| `own_hp_delta` | integer / null | `nested_hp_complete=true` 且 `hp_delta` 可读时为 `hp_delta - nested_hp_delta`；否则为 `null`。它是归属到本次调用的可观测扣血，不是对 `amount` 的反推。 |
| `can_dodge` | boolean | 入口的闪避资格形参；不等于实际发生了闪避。 |
| `overkill`, `dodged`, `blocked` | null | 当前入口不能直接判定，始终显式为 `null`，不解释成 `false`。 |
| `raw_d`, `flag_h` | integer / boolean | 原始 `int` 参数 `d` 和不作语义推测的 `byte` 参数 `h` 的布尔化结果（非零即真）。 |
| `returned` | boolean | 原方法返回的 `bool` 原始结果（非零即真）；不把它单独当作击杀、暴击、格挡或闪避结论。 |
| `warnings` | array of string | 本次事件或它的 before/after 快照读取中出现的局部缺口，已去重。正常命中可为 `[]`。 |

`hp_delta` / `own_hp_delta` 可以为负或零（例如边界间数值发生变化、被治疗或没有实际掉血），不要假设恒为正。`nested_hp_delta` 只累加已观测到的正向子调用差值；其完整性由 `nested_hp_complete` 表达。

一条正常事件的结构示例（离线自测合成数据，截断到一行）：

```json
{"schema_version":"deskrawl-probe/0.3","kind":"damage","call_id":1,"parent_call_id":null,"root_call_id":1,"t":13.5,"t_wall":"2026-12-29T08:00:01.0000000Z","frame":102,"attacker_id":"actor-2","target_id":"actor-1","source_id":"source-1","raw_damage_type":0,"damage_type":"physical","crit":false,"is_dot":false,"amount":3,"snapshot_before_id":"snapshot-000001","snapshot_after_id":"snapshot-000002","hp_delta":3,"own_hp_delta":1,"nested_hp_delta":2,"nested_hp_complete":true,"overkill":null,"dodged":null,"blocked":null,"can_dodge":true,"flag_h":false,"raw_d":0,"returned":true,"warnings":[],"seq":1}
```

当前会出现在 `damage.warnings` 中的局部 code：

| code | 含义 |
| --- | --- |
| `target_absent`, `attacker_absent` | 对应角色指针为空；该角色没有读数/引用。 |
| `target_health_unavailable` | 目标生命字段没读到或不在可信值域。 |
| `active_player_unavailable` | 这次没有通过当前玩家指针链取得并通过类型检查的 `Player`。 |
| `active_player_health_unavailable`, `active_player_mana_unavailable` | 玩家指针有效，但相应资源字段缺失或越界。 |
| `attacker_health_unavailable`, `attacker_mana_unavailable` | 独立的施伤者条目存在，但相应资源字段缺失或越界；该字段为 `null`。 |
| `attacker_statuses_unavailable` | 独立的施伤者对象存在，但这次没有读到可信的状态列表；其 `statuses` 为 `null`。 |
| `hp_delta_unavailable` | 目标 before 或 after 生命缺失，无法计算 `hp_delta`。 |
| `own_hp_delta_unavailable_nested_hp_unread` | 至少一个嵌套子调用生命差未读全，`own_hp_delta` 置 `null`。 |
| `before_snapshot_not_persisted`, `after_snapshot_not_persisted` | 对应快照未成功入队，引用 ID 为 `null`。 |
| `source_name_unavailable` | 来源对象存在，但可读名称为空或清洗后为空。 |
| `source_object_absent` | `source` 指针为空，且攻击者不是当前玩家，不能建立来源引用。 |
| `unknown_raw_damage_type` | `raw_damage_type` 不在已知映射内，解释字段为 `null`。 |

生命周期警告 `target_absent`、`active_player_unavailable` 等会出现在对应 `before`/`after` 快照的 `warnings`，也可能并入事件警告；不要假定同一 warning 必须出现在所有相关行。

## `snapshots.jsonl`

当前只在一次已进入并正常返回的伤害调用边界读取资源，不是周期采样器，也不是全量背包/属性快照。每行 `kind="resource_snapshot"`：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `snapshot_id` | string | 形如 `snapshot-000001`，归档内单调分配。 |
| `call_id`, `stage` | integer, string | `stage` 为 `before`（进入钩子、调用原方法前）或 `after`（原方法返回后）。 |
| `t`, `t_wall`, `frame` | number, string, integer | 该边界采样时的游戏时间、UTC 时间、帧号；`before` 与事件顶层的 `t/t_wall/frame` 相同。 |
| `readings` | array | 该边界实际读到的角色条目，正常顺序为目标、当前玩家、可选的独立施伤者；角色为空时可能没有条目。 |
| `warnings` | array of string | 仅该边界的局部缺口，包括资源和状态列表读取警告。 |

每个 `readings` 条目：`actor_id`（字典引用）、`role`（`target`、`active_player` 或 `attacker`）、`health`（整数或 `null`）、`mana`（整数或 `null`）、`statuses`（状态对象数组、`[]` 或 `null`）。当前目标只读生命，因此目标条目的 `mana` 恒为 `null` 且不产生“目标法力读不到”的警告；当前玩家的生命与法力分别读取，各自缺失时写 `null` 并带 `active_player_*_unavailable`。状态列表的读取失败是条目级缺口，不抹掉同一条目的角色、生命或法力。

`role="attacker"` 只在伤害入口的 `attacker` 实参非空，且不是本次 `target` 或当前 `active_player` 的同一对象指针时生成；它复用当前玩家或非玩家攻击者的登记规则，并读取自己的生命、法力与状态列表。若施伤者就是当前玩家或目标，不重复生成条目，应读已有那个角色的 `active_player` 或 `target` 条目。该读数只覆盖入口实参，不把 `source` 伤害效果对象、状态上的 `applied_by_actor_id` 或未知施法者自动并入 `attacker` 条目；它们仍是独立的字典引用或 `null`。示例中的两条读数是最小情况，实际可有三条。

一次命中的实际离线样例（两行，显示为多行便于阅读）：

```json
{
  "schema_version": "deskrawl-probe/0.3",
  "kind": "resource_snapshot",
  "snapshot_id": "snapshot-000001",
  "call_id": 1,
  "stage": "before",
  "t": 12.5,
  "t_wall": "2026-12-29T08:00:00.0000000Z",
  "frame": 100,
  "readings": [
    {"actor_id": "actor-1", "role": "target", "health": 1000, "mana": null, "statuses": [{"instance_id": "status-000001", "definition_id": "source-3", "name": "灼烧", "remaining_seconds": 1.75, "stacks": 2}]},
    {"actor_id": "actor-2", "role": "active_player", "health": 7332, "mana": 220, "statuses": []}
  ],
  "warnings": []
}
```

`after` 对应 `snapshot-000002`。该样例中玩家在 `before` 的法力为 `220`，在 `after` 读不到，因此 after 的玩家条目 `mana` 为 `null`，该边界带有 `active_player_mana_unavailable` 等警告。这表示**这次没有读到**，不能推出实际法力变成零或技能消耗了全部法力。示例为缩写，真实状态对象包含下节的全部字段。

资源字段来自目标与独立施伤者的 `Character` 生命/法力字段、当前玩家的生命/法力字段，只接受 `[0, 1_000_000_000_000]` 的 64 位整数；其他值按未读到处理。探针不会把 `manifest.build` 中的最大生命/法力当成当前值。

### `statuses` 与状态对象

`statuses` 只在伤害调用边界读取。探针从目标、当前玩家以及可选的独立施伤者对象找到活动状态列表，再逐项读取运行时实例与定义对象；不调用游戏方法来推进、施加、消耗状态，也不读取这三条以外的其他角色状态。**三态必须分开**：

- 非空数组：成功读到列表，元素是观察到的状态实例；
- `[]`：成功读到列表，当时没有状态；
- `null`：整个列表未读到可信数据。角色存在但读取失败时，对应快照及合并事件会带 `target_statuses_unavailable`（目标）、`active_player_statuses_unavailable`（当前玩家）或 `attacker_statuses_unavailable`（独立施伤者）；若角色对象本身为空，目标条目可能不生成，玩家或施伤者条目可能缺失，此时根据已有生命周期警告（如 `target_absent`、`active_player_unavailable`）处理。无论哪种情况都不要把 `null` 当成空列表。

每个状态对象的字段：

| 字段 | 类型 | 来源与语义 |
| --- | --- | --- |
| `instance_id` | string | 形如 `status-000001`，本次归档内按首次见到的实例指针分配。它表示状态实例，不是伤害事件或来源 ID，不跨归档比较。 |
| `definition_id` | string / null | 指向 `manifest.dictionaries.sources` 的 `kind="status"` 项；同一个定义可能在多个实例上复用。 |
| `definition_runtime_type` | string | 定义对象的 IL2CPP 运行时类名，例如 `StatusEffectData` 或其它状态子类；这是观察到的类名，不保证资产唯一身份。 |
| `name` | string / null | 定义对象可读显示名，清理 `(Clone)` 并 Trim；缺失、空串或清理后为空时为 `null`。 |
| `category` | string | 状态实例上的类别枚举映射：`0 none`、`1 combat_potion`、`2 utility_potion`、`3 food`；其他原值保留为 `unknown_<原始整数>`。映射来自目标构建取证。 |
| `remaining_seconds` | number / null | 观测到的剩余时间双精度值，有限值才写入；`NaN`/无穷写 `null`。不由探针倒计时推算。 |
| `total_duration_seconds` | number / null | 观测到的总持续时间（单精度读取后转 JSON 数字），非有限值为 `null`。 |
| `expires_at_wall_seconds` | number / null | 仅当该效果写入了正的绝对 UTC 到期时间（double 秒）时非空；否则为 `null`，不以 `t + remaining` 代算。 |
| `tick_timer_seconds` | number / null | 当前 tick 计时器观测值（单精度转 JSON 数字），非有限值为 `null`；不是已经发生的 tick 数。 |
| `tick_base`, `tick_scale` | number / null | 观测到的双精度计时基础值与缩放值，非有限值为 `null`；保留原值，不等同最终 tick 伤害。 |
| `stacks` | integer / null | 实例层数原始整数，`1..1_000_000` 才写入；其他值为 `null`（不代表只有一层）。 |
| `stackable` | boolean | 定义对象的可叠层标志原始字节非零。 |
| `max_stacks` | integer / null | 定义对象最大层数，`0..1_000_000` 才写入；否则 `null`。 |
| `tick_rate` | number / null | 定义对象的 tick 频率观测值（单精度转 JSON 数字），非有限值为 `null`。 |
| `applied_by_actor_id` | string / null | 施加者角色指针的字典 ID，指向 `actors`，可能登记的 `affiliation="unknown"`；指针缺失或为 `null` 时为 `null`，不推断施加者。 |
| `instance_raw` | object | 状态实例上其余可读的原始值。当前构建字段名与旧键别名同值双写：`nhx`/`nbl`（int，行为取等级）、`nhy`/`nbm`（float）、`nib`/`nbp`（bool）、`nig`/`nbu`（double）、`nih`/`nbv`、`nii`/`nbw`（int64）、`nil`/`nbz`（float）、`nin`/`ncb`（int）、`nio`/`ncc`、`nip`/`ncd`（float）。旧别名保留给既有归档/引擎消费方；浮点非有限值在新旧键中都写 `null`；对象的值没有可靠的业务命名，归档不据此推断叠层倍率或最终伤害。 |
| `behaviors` | array | 定义对象的行为列表，最多 64 项；列表不存在时写空数组。每项至少有 `runtime_type`，目前只有 `DamageOverTimeBehavior` 额外解码字段。 |

`behaviors` 中 `DamageOverTimeBehavior` 的附加字段（都仍是观测/配置，不是本探针计算出的伤害）：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `runtime_type` | string | 行为对象的 IL2CPP 运行时类名。其他行为目前只保留这一项，不把混淆数值（如 `LeveledFloat`）猜成百分比。 |
| `damage_per_tick` | number / null | DOT 配置的 `float` 每 tick 基础伤害，有限值写数字，否则 `null`。 |
| `damage_type` | string | DOT 原始整数枚举：`0 physical`、`1 fire`、`2 cold`、`3 lightning`、`4 poison`、`5 arcane`，其他为 `unknown_<原始整数>`。 |
| `can_crit` | boolean | DOT 行为对象的暴击资格配置位，不是本次伤害实际暴击结果。 |
| `reapply_mode` | integer | 重复施加模式的原始整数，未映射为文字猜测。 |

合成状态例（省略其它字段；真实记录是紧凑单行）：

```json
{"instance_id":"status-000001","definition_id":"source-3","definition_runtime_type":"StatusEffectData","name":"灼烧","category":"none","remaining_seconds":1.75,"total_duration_seconds":6.0,"expires_at_wall_seconds":null,"tick_timer_seconds":0.25,"tick_base":12.0,"tick_scale":1.0,"stacks":2,"stackable":true,"max_stacks":5,"tick_rate":0.5,"applied_by_actor_id":"actor-2","behaviors":[{"runtime_type":"DamageOverTimeBehavior","damage_per_tick":6.0,"damage_type":"fire","can_crit":false,"reapply_mode":0},{"runtime_type":"VulnerableBehavior"}]}
```

这些字段的布局、枚举与语义来自目标构建的静态反汇编/类型信息；离线自测只验证内存对象到归档 JSON 的映射，不证明在游戏中实际读到的数值正确。`remaining_seconds` 是观测字段而非最终伤害公式的一部分；`DamageOverTimeBehavior` 的配置也不表示该状态在本调用中实际跳了一次伤害。完整行为效果、最终 tick 结算与公式未解码，探针不重算游戏伤害。

## 身份字典

`manifest.dictionaries.actors[id]`：`{affiliation, kind, runtime_type, name}`。

- `affiliation`：目标为 `enemy`；已确认的当前玩家为 `player_self`；非当前玩家的攻击者归入 `player_minion`（这是基于伤害入口的类别，不是完整召唤物归属系统）。
- `kind`：目标/非玩家攻击者为 `unknown`；玩家为 `player`。
- `runtime_type` 是读取时的 IL2CPP 运行时类名；`name` 是清理 `(Clone)` 后 Trim 的显示名，可能为 `null`。
- 一个对象的 ID 在指针首次出现时分配（`actor-1`、`actor-2`…）。同一 ID 只登记第一次的值；不因后来换了名字或角色类型而覆盖。仅本次归档内一致。

`manifest.dictionaries.sources[id]`：`{kind, name, runtime_type, synthetic}`。

- `sources` 是角色/技能/状态共享的归档内字典。非空伤害 `source` 指针首次出现时分配 `source-N`。`runtime_type` 为 `AbilityData` 时 `kind="ability"`，`StatusEffectData` 时 `"status"`，`TalentEffect*` 时 `"talent"`，`EquipmentEffect*` 时 `"equipment"`，其余保留运行时类名或 `"unknown"`。`name` 来自对象可读名并清理 `(Clone)`，可能为 `null`。`synthetic=false`。
- 快照中的状态定义也会登记进同一字典：按其指针分配 `source-N`，固定 `kind="status"`、`runtime_type` 为定义运行时类名、`synthetic=false`。因此 `source_entries` 增加不一定意味着出现新的伤害来源；`kind="status"` 条目是状态定义引用，不表示该定义已造成伤害或正在 tick，实际存在与否看快照的 `statuses`。
- 当攻击者经类型检查是当前玩家、且 `source` 指针为空时，每个归档内首次合成一个 `source-N`：`kind="player_direct"`、`name="basic_attack_direct"`、`runtime_type=null`、`synthetic=true`。它表示“以玩家为攻击者但没拿到来源对象”的直击引用，不代表已经证明该攻击来自普通攻击；不会为同一个无来源调用伪造具体技能。
- 来源对象具体是哪件装备/技能、其资产名、ID、等级或层数没有完整解析，`runtime_type` 与可读名不是资产身份。

## 当前不包含的内容

- 完整 buff/debuff 时间线：只在命中前后记录目标和当前玩家当时的活动状态列表，不记录两次命中之间的每个应用、叠层、到期、消耗或 tick。没有周期性 tick 事件或状态伤害归因；`is_dot` 仍只是伤害入口来源运行时类别的代理位，不能代替 `statuses`。
- 未解码的状态行为数值、`LeveledFloat` 等混淆参数、免疫/抗性/最终伤害修正、玩家生命/法力之外的其它治疗或护盾计算。状态字段为观测与局部解码，不构成完整伤害公式。
- 位置、距离、朝向、速度、命中几何、击杀归因。
- 目标法力（恒 `null`）、其他角色资源、目标以外单位的每个调用边界状态。
- 两次命中之间的资源消耗、蓝耗归因、治疗来源；250ms 或其他周期采样。
- 溢出伤害、闪避、格挡的结果（字段为 `null`，输入资格/参数另存）；独立复算的暴击判定。
- 对 `manifest.build` 之外的完整装备/天赋/符文/仆从等身份体系的逐项重读；构筑只取开场快照，告警见 `reader_warnings` 与 `build`。

后续接入新数据时应提升 `schema_version`，或至少只增加字段而不改变已有字段的语义；读取器不应把缺失能力当空数组，而应先看 `capabilities` 与 `limitations`。
