# 实测观测契约 v1（草案）

> 契约标识：`deskrawl-observation/1.0`
>
> 状态：草案，供引擎与探针实现前评审；尚未有任何生产者宣称已完整实现。
>
> 定义方：Deskrawl-calc（引擎）
>
> 生产者：DeskrawlProbe（只读采集插件）

## 1. 目的与位置

这份契约规定：**一次实际伤害发生时，探针至少要交哪些游戏观测值，引擎才能直接解释和计算这一发。**

它放在 calc 仓而不是探针仓，因为“哪些事实足够、字段什么含义、缺什么就不能算”是引擎的输入定义；探针只负责采集和序列化。探针仓可以链接本文件、记录实现进度，不再维护第二份字段表。

边界固定为：

```text
探针：读取游戏当时的对象与数值 → 按本契约输出观测
引擎：校验、识别状态/技能语义、组装条件与乘区、计算、对拍
```

**探针不输出引擎内部字段**，例如 `skillId`、`states.elite`、`stateKey`、默认 `0/1`、猜测的 `stacks`、某 buff 应归到哪个乘区。探针可以解码内存里的编码值并保留原始字段，但不得判断它对引擎意味着什么。那些解释只在引擎里做。

这份契约取代“探针先尽量还原 cfg，再交给现有 `Engine.singleShot`”的做法。旧归档保持原样，只能走标为旧口径的适配路径；不能因为旧适配器能猜出数值，就宣称旧输出符合本契约。

## 2. 交付单位

交付单位是**一发实际伤害的观测包**，不是一次施放、一份技能汇总或一个 DPS。

- 包内只描述这一发发生时的观测事实。连续伤害、触发伤害、DoT 每跳各自成包。
- 一个包可以引用同归档内不可变的上下文记录（例如角色构筑、状态定义字典），但引用必须能在该归档内唯一解析；引擎接收时不必回读探针私有内存或最新快照。
- JSON 字段名用 snake_case。数值保留游戏返回的精度，不在序列化时提前四舍五入成展示值；`amount` 本身就是游戏结算后的整数伤害。
- 传输可以是 JSONL 或一次 RPC，但落到引擎手里的逻辑结构必须相同。算术结果只能来自引擎，不能把探针计算出的期望值当作观测输入。

## 3. 观测包

以下是逻辑字段。标注“必填”的字段缺失时不能当作完整观测；可由引擎使用的条件字段在第 5 节按伤害路径规定。

```text
HitObservation {
  contract: "deskrawl-observation/1.0"   // 必填
  hit_id: string                         // 必填，归档内唯一且稳定
  archive_id: string                     // 必填
  captured: CaptureTime                  // 必填
  binding: Binding                       // 必填，见 §4
  result: HitResult                      // 必填
  source: Source                         // 必填
  actors: ActorLinks                     // 必填
  state: HitState                        // 必填，见 §5
  build: BuildEvidence                   // 必填，出手角色当时的构筑观测
  evidence?: object                      // 可选，原生返回等旁证；不参与输入补全
  completeness: Completeness             // 必填
}
```

### 3.1 时间与结果

```text
CaptureTime {
  game_time: number | null      // 游戏运行时间
  wall_time: string | null      // 采集端 UTC 时间，仅定位用
  frame: number | null
  qpc: number | null            // 原生调用处可读时的单调计数
}

HitResult {
  amount: integer               // 游戏这一发最终显示/结算的伤害数字
  critical: boolean | null      // 游戏判定；未知写 null，不按 amount 猜
  is_dot: boolean | null        // 游戏这一发走持续伤害路径的观测标记
  raw_damage_type: integer | null
  damage_type: string | null    // 游戏枚举对应的元素名；不是引擎分类
  returned: boolean             // 游戏这次调用是否实际返回命中
}
```

`HitResult.amount` 是不可替代的事实。引擎给出的中值、范围、暴击或非暴击版本都不能回写成观测值。

### 3.2 来源与精确绑定

```text
Source {
  archive_ref: string           // 本归档 sources 字典中的 ID，例如 source-6
  runtime_kind: "ability" | "status" | string
  runtime_type: string          // 如 AbilityData / StatusEffectData
  runtime_name: string          // 如 SorcererStrongAttack3 / Burn
  actor_id: string | null       // 这次效果的施放者/归属者，只记游戏对象身份，不绑定 active_player
}
```

`runtime_name` 是游戏的运行类型名，不等于引擎技能 ID。探针不得把它翻译成 `skillId`、技能组或“第几段”；这是引擎的映射职责。未知但真实的 runtime 类型也要原样保留，不能因为引擎尚未识别就丢掉整个状态。

```text
Binding {
  kind: "direct_effect" | "non_direct_effect" | "dot_tick" | "triggered_effect" | "unknown"
  effect_instance_id: string | null   // 归档内关联键；可用 wl_seq 等稳定序号
  source_status_instance_id: string | null
  parent_hit_id: string | null        // 只在游戏调用关系/对象已直接绑定时填写
  parent_evidence: string | null      // 例如 parent hit / source status；不靠时间邻近猜
}
```

- `direct_effect` 必须绑定到实际结算的那一次效果调用（当前原生链可用归档内 `wl_seq`）。
- `non_direct_effect` 是原生事实分类：同一个实际结算的 wl 有绑定身份、不是 DoT，但 `IsDirect=false`。它仍须绑定该 wl 的 `effect_ref`；不要把它写成 `direct_effect`，也不要仅因它不是直伤就推断它由哪一发触发。是否可以计算由消费端按已建模的非直伤段判断。
- `dot_tick` 必须绑定到施加它的状态实例 `source_status_instance_id`，并附该实例的当前观测。
- `triggered_effect` 要能绑定到触发它的上一发或触发状态；调用关系未读到时写 `unknown`，不能按时间最接近或技能名相同来补。
- `effect_instance_id` 只在归档内有意义；十六进制对象地址可放 `evidence` 供复核，不能冒充跨会话身份。

### 3.3 参与者

```text
ActorLinks {
  attacker_id: string | null    // 实际造成这次伤害的角色，可能是仆从而非玩家
  caster_id: string | null      // 发起这次效果的角色
  target_ids: string[]          // 这次结算涉及的目标，至少一个
}
```

参与者按本次效果的真实对象身份填写，不从“当前玩家角色/唯一敌人”推。攻击者是仆从、图腾或敌人时，它的构筑、状态与目标关系仍要按同样规则观测。

### 3.4 伤害路径所需的动作事实

不同路径要求不同。引擎只能在相应路径的必填观测全部存在时计算该路径；不能拿一条路径的猜测补另一条。

**直伤 `direct_effect`：**

```text
DirectEffect {
  effect_ref: string                         // 本发效果实例键
  ability_runtime_name: string
  damage_type: string | null
  can_crit: boolean | null
  is_direct: boolean | null
  observed_scaling: number | null            // 本次效果实际使用的伤害倍率/缩放原值，保留单位
  scaling_raw: object | null                 // 倍率对象上实际读到的原始字段，例如 min/max/step；不先解释成技能段
  base_damage: number | null                 // 原生入口实际读到的固定基础值；零是有效观测
  targets_ref: string | null                 // 本发效果的多目标/枚举引用，若有
}
```

`observed_scaling` 必须取这一发效果实际用的值，不能用技能等级乘理论表补。不要要求探针先乘 100 或贴“段编号”；保留原生单位并标明来源字段，由引擎换算。`base_damage` 与 `observed_scaling` 各自可为空，但若该技能公式需要而观测不到，记为缺失，不走默认零。

**独立非直伤效果 `non_direct_effect`：** 使用与直伤相同的一套 `Effect` 观测字段（`effect_ref`、`ability_runtime_name`、`damage_type`、`is_direct`、`observed_scaling`、`base_damage` 等），但 `is_direct` 必须为 `false`，且 `binding.effect_ref`/`binding.effect_instance_id` 绑定到实际结算该次伤害的 wl。它是原始事实分类，不声称已经读到触发父子关系；没有调用关系证据时 `parent_hit_id` 仍为 `null`。消费端只能将它匹配到引擎明确标记的非直伤段（当前为唤雷者六件套的三发闪电球），不得仅凭倍率相同借用普通直伤段或别的技能公式；没有已建模段时明确不可计算。

**持续伤害 `dot_tick`：**

```text
DotTick {
  status_instance_id: string
  runtime_name: string
  behavior_runtime_type: string              // 通常是 DamageOverTimeBehavior
  damage_type: string | null
  can_crit: boolean | null
  stacks: number | null
  tick_base: number | null                   // 施加时已烘焙进实例的每跳基数，必须取本实例
  tick_scale: number | null
  tick_rate: number | null
  damage_per_tick: number | null             // behavior 上的原始值
  applied_by_actor_id: string | null
  timing: object                             // 见 §5 状态 timing；保留原始字段
}
```

即使 `tick_base` 暂时读不到，也不能拿技能表理论值伪装成这个实际实例的观测。理论值可以在引擎里另作明确标记的假设计算，但不能产出“与本次实测一致”的结论。DoT 当前也没有直伤的随机区间，这个游戏规则由引擎决定，不写在探针里。

**触发伤害 `triggered_effect`：** 自带一条独立 `direct_effect` 观测，并附 `Binding.parent_hit_id` 或绑定的触发状态/装备效果；同时保留触发它的状态原始值。没有独立效果观测时只能标缺失，不能按总伤害减去其他伤害来反推。

### 3.5 构筑观测

`build` 是出手角色在这次采集中的只读构筑事实，至少能回答：职业/等级、实际技能及等级、实际装备与词条、符文与套装、仆从、天赋。首版可以沿用探针已经读到的内存构筑快照结构，但必须：

- 归属于 `attacker_id` 对应的角色，不以“当前面板角色”代替；
- 记录采集时点/来源；若只拿到最近一次构筑快照，标 `linked_at: "nearest_build"`，由引擎决定是否接纳；
- 保留原始字段和未知字段，不输出引擎 cfg、聚合属性或理论伤害；
- 某件装备/天赋实际未读到就显式缺失，不补空装备或零等级来让 cfg 看起来完整。
- 仆从、召唤物或其他非英雄攻击者没有可穿戴的“装备/天赋”时，不伪造这些栏位：记录它自己的运行时身份、实际读到的属性和归属者 `owner_actor_id`；若游戏沿用了主人的构筑，附上该主人的 `build.snapshot_ref`，若归属关系没读到就标缺失，不能按名字猜主人。

## 4. 当次状态：命中绑定而非快照猜测

`state` 必须描述**对这一发实际生效的时点**所观察到的游戏状态。它不是最近一次周期采样，不是战斗开场面板，也不是从上一发复制。

```text
HitState {
  capture_point: "effect_call" | "before_call" | "after_call" | "unknown"
  linked_at: string | null       // 若引用独立快照记录，给其唯一 ID；该记录不可变
  actors: ActorStateObservation[]
}

ActorStateObservation {
  actor_id: string
  role_in_hit: "attacker" | "caster" | "target" | "support"
  resources: object              // 实际生命/法力等；见下
  attributes: object             // 出手时实际读数；不能用理论面板回填
  statuses: StatusInstanceObservation[]
}
```

`capture_point` 只有确实是效果调用当时读到的才能写 `effect_call`。事后补一张最近快照只能写 `nearest` 类值并进缺失清单；捕获时点不明的数据不得伪装为该发实际状态。

### 4.1 资源与条件

至少包含该发路径确实依赖的观测：

- 攻击者当前生命/最大生命、法力/最大法力（需要法力的技能，实际当前值必须可读）；目标当前生命/最大生命及读取失败原因。
- 目标是否为训练假人、精英/普通、无敌/免疫等可由游戏对象字段直接读到的原始标识；**“健康/受伤”不要求探针判断**，给出血量等观测，由引擎推导；若平台只提供现成 bool，也标出来源字段，不取默认。
- 命中目标数、距离/范围等，仅在该技能公式需要时必填；未读不补。
- 其他真正影响这一发的动态值（仆从/召唤物的观测属性、临时资源、特殊增益的实际数值）必须按对象与字段给出，不能从技能等级或说明文字推算。

### 4.2 状态实例

`statuses` 是该角色在这一时点**实际活跃的全部实例**，不是按引擎已知名称过滤后的白名单。每个元素：

```text
StatusInstanceObservation {
  instance_id: string
  definition: {
    runtime_type: string
    runtime_name: string
    archive_ref: string | null
  }
  owner_actor_id: string
  applied_by_actor_id: string | null
  stacks: number | null
  charges: number | null
  timing: {
    remaining_seconds: number | null
    total_duration_seconds: number | null
    tick_timer_seconds: number | null
    tick_rate: number | null
    expires_at_wall_seconds: number | null
  }
  behaviors: RawBehavior[]
  raw_fields: object             // 当前实例读到的全部原始值，保留未识别字段
}
```

- 定义只给游戏运行类型/名称和原始行为；**探针不计算** `effective_multiplier`、不把 Burn 归成某个引擎状态键、不把某 behavior 归成攻击/防御乘区。
- `owner_actor_id` 是状态实际所在角色，`applied_by_actor_id` 是施加者；敌人身上的 debuff、攻击者身上的 buff、仆从身上的状态分别保留，不能都记到玩家名下。
- 状态何时开始、何时结束、下一次跳伤计时等只记录游戏实际字段。未知的哨兵值/不可读值保持原样或标缺失，不当作真实剩余秒数参与计算。
- `raw_fields` 包括日志里已经读到的 instance 原始字段、behavior 字段和尚未命名的数值；引擎可识别子集，但不能要求探针先筛选出“有用字段”。原始字段名稳定；类型保持 bool/number/string，不把数字编码成展示文本。
- 多实例分别记录，不按名称合并；层数是否代表叠加已由游戏字段 `stacks`/`stackable` 等给出，探针不乘层数。

**活跃不等于实际参与这一发。** 探针必须保留全部观测到的活跃状态，由引擎根据自己的规则判断哪个作用于直伤、DoT 或触发路径以及贡献多少。不能因为某状态名称看起来相关，就在采集端把它列入“本次作用的 buff”；反过来，一个状态确实活跃但当期不参与，也不能当作它贡献了乘区。原始状态值加上实际结算结果是两份观测事实，逐 buff 归因属于引擎解释。

## 5. 缺失、未知与完整性

### 5.1 不得补默认值

观测不到就是 `null` 或省略可选字段，并在 `completeness.missing` 写明路径和原因。以下都不能作为补全依据：

- 状态名/技能名的正则近似；
- before/after 快照里“差不多同时”的角色状态；
- 理论技能表、构筑估算、前一次命中的值；
- 精英/健康/受伤三连 `false`、法力为 0、层数为 1、未识别状态忽略。

若引擎确实要用某个假设才能算，它只能输出显式标为“假设场景”的值，不能称为对本次观测的还原或对拍。

### 5.2 完整度

```text
Completeness {
  status: "complete" | "partial"
  missing: MissingField[]
}
MissingField { path: string, reason: string, required_for: string }
```

`complete` 只表示该路径要求的全部输入都有有效观测，不表示数值必对。`partial` 仍可被引擎展示为“采集不完整”；引擎必须按自己公式的实际依赖判定还能否计算，不能静默把缺失当零。

## 6. 示例片段（只说明形状，不是当前已实现的文件格式）

下面取自真实观测字段的删节。它是 **partial**，因为训练假人生命读不到；因此即使状态和 DoT 参数齐全，也不能宣称一切输入都完整。

```json
{
  "contract": "deskrawl-observation/1.0",
  "hit_id": "hit-demo-0008",
  "archive_id": "20261230T102634531Z_Sorcerer-70",
  "captured": { "game_time": 44.12756, "wall_time": "2026-12-30T10:26:34.7837955Z", "frame": 2573 },
  "binding": {
    "kind": "dot_tick",
    "effect_instance_id": null,
    "source_status_instance_id": "status-000002",
    "parent_hit_id": null,
    "parent_evidence": "effect call source status instance"
  },
  "result": { "amount": 377909, "critical": false, "is_dot": true, "raw_damage_type": 1, "damage_type": "fire", "returned": true },
  "source": { "archive_ref": "source-2", "runtime_kind": "status", "runtime_type": "StatusEffectData", "runtime_name": "Burn", "actor_id": "actor-2" },
  "actors": { "attacker_id": "actor-2", "caster_id": "actor-2", "target_ids": ["actor-1"] },
  "state": {
    "capture_point": "effect_call",
    "actors": [{
      "actor_id": "actor-1",
      "role_in_hit": "target",
      "resources": { "health": { "current": null, "max": null }, "mana": { "current": null, "max": null } },
      "attributes": {},
      "statuses": [{
        "instance_id": "status-000002",
        "definition": { "runtime_type": "StatusEffectData", "runtime_name": "Burn", "archive_ref": "source-2" },
        "owner_actor_id": "actor-1",
        "applied_by_actor_id": "actor-2",
        "stacks": 1,
        "charges": null,
        "timing": { "remaining_seconds": 2.7254458963871, "total_duration_seconds": 4, "tick_timer_seconds": 47.606136322021484, "tick_rate": 0.5, "expires_at_wall_seconds": null },
        "behaviors": [{ "runtime_type": "DamageOverTimeBehavior", "damage_per_tick": 0.30000001192092896, "damage_type": "fire", "can_crit": false, "reapply_mode": 0 }],
        "raw_fields": { "tick_base": 19289.881954276865, "tick_scale": 3.161363646388054, "instance_raw": { "nbl": 22, "nbm": 1 } }
      }]
    }]
  },
  "build": { "attacker_id": "actor-2", "linked_at": "captured_build", "snapshot_ref": "build-demo" },
  "completeness": {
    "status": "partial",
    "missing": [
      { "path": "state.actors[actor-1].resources.health.current", "reason": "目标生命不可读", "required_for": "目标条件伤乘区" },
      { "path": "state.actors[actor-1].resources.health.max", "reason": "目标生命不可读", "required_for": "目标条件伤乘区" }
    ]
  }
}
```

## 7. 验收与版本

### 7.1 实现验收

1. calc 提供唯一入口读取本契约并产出引擎可计算的内部表示；解释 runtime 名称、状态行为、目标条件、稀有度/阶段、技能等级与分段的代码都在 calc。
2. 探针输出端不需要 import 任何引擎映射表或伤害公式。删掉探针侧“按名字猜状态/条件/段”的代码后，引擎仍能从符合契约的新观测得到一致结果。
3. 任取一份标 `complete` 的新观测，把任一被引擎公式消费的必填字段移除，结果必须是拒绝/不完整，而不是换一个默认值继续算。
4. 同一状态实例的 raw 字段原样改变但语义相同时由引擎得出相应变化；探针没有预先把值乘进别的数字。测试必须覆盖：独立仆从攻击者、真实敌人作为攻击者、目标生命可读、开关 buff 前后、DoT 多实例与层数、无法绑定的触发。
5. 现有归档不能改标成新契约；新旧结果可以并排调试，但新契约的“完整对拍”不能调用旧 `probe.mjs` 的 `snapshotInfo`、`inferTargetStates`、按 `maxScaling` 选段、`skillLevels` 推断或默认 `targetHint`。

### 7.2 演进

- 本文是 v1 草案；实现从 `deskrawl-observation/1.0` 开始。字段名/必填性在定稿前可改，定稿后改语义必须升主版本。
- 允许只增不改的可选证据字段；生产者和消费者都不得给未知字段臆造语义。
- 判定结果可选携带展示整理字段 `trigger`（触发伤害说明）与 `breakdown`（乘区拆解：基础值、各乘区倍率/累计值/来源、终值，取自本次判定同一段 zones 与同一引擎值）；它们不改判定语义，仅供界面排版，缺失时界面照实显示不可提供。
- 任何游戏新机制先作为原始观测保留，再由引擎决定如何消费；若引擎还不能消费，就明确标未支持/不完整，不退回猜测。

## 8. 当前状态与本轮只做的事

本轮只定契约。现状尚不满足：插件仍主要用周期 before/after 快照与原生操作数旁证，输出描述的是旧归档，不是本契约的命中绑定观测包；`engine/probe.mjs` 仍在做名称映射、条件反推与参数默认。下一步应先由引擎实现本契约的校验与输入适配，再改探针在命中调用点采集并绑定状态；在此之前不能把当前输出称为“直传引擎”。
