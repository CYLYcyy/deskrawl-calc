# 探针重锚请求：新版游戏（2026-12-31 补丁）下 DeskrawlProbe NOT READY

> 提交方：Deskrawl-Kernel · lead
> 日期：2026-12-31
> 对象：DeskrawlProbe 仓（只读引用，本仓不改）
> 关联：`docs/recon/rebuild-wl.md`、`docs/recon/rebuild-bqa.md`（新旧 RVA/名映射，kernel 侧并行产出）、`docs/requests/probe-readout-v2.md`、`docs/recon/observation-capability.md`
>
> **状态（2026-12-31 11:45）**：请求已落地——新版 Probe 重锚部署并产出新构建归档 `20261231T032021032Z_Sorcerer-70`（`probe.log` 03:19:09Z `hooks=9` / `plugin loaded`；assembly SHA `AC597E35…` 与当前一致），验收记录见 `docs/recon/newbuild-readout-validation.md`；U-038 已闭合。本文保留为重锚请求与字段清单记录。

## 1. 结论（先说结果）

新版游戏（GameAssembly.dll SHA-256 `AC597E3569650FB4C7F5A00DCDD78C92FEEFE3C66BACEC8981326FC60C24CD2B`，2026-12-31 07:02）下，
目前本机安装/构建的 DeskrawlProbe（0.1.0，源码 HEAD `50ee43f`，`artifacts\DeskrawlProbe.dll` 08:21 构建）**启动即 NOT READY，采不到任何新版本归档**：

- 伤害钩子安装失败：`Character HP offset mismatch: got -1, expected 280`；
- 原生观测 9 个钩子全部 `generated method not found`（wl / vn / vm / bov / gcr / Character.bpv / Player.bpv / bpy / bpz）；
- 内嵌 `truth/memory-map.json` 仍绑定旧构建（SHA `A70FFE4A…`），`MemoryReader` 会按版本不匹配中止。

因此 kernel 侧「用新版本实机归档对拍/验证」这一步**被探针阻塞**。kernel 自身的代码/数据/规格重锚不依赖探针，正在并行完成；探针修好后需要补一份新版实机归档。

## 2. 现场证据

`C:\Program Files\Steam\steamapps\common\Deskrawl\BepInEx\config\DeskrawlProbe\probe.log`（2026-12-31T00:54:11Z，即本地 08:54）：
```
DeskrawlProbe 0.1.0 loading; output=...\DeskrawlProbe; toggle=F8
[WARN] native observation partially or wholly unavailable: wl: generated method not found; vn: generated method not found; vm: generated method not found; bov: generated method not found; gcr: generated method not found; Character.bpv: generated method not found; Player.bpv: generated method not found; bpy: generated method not found; bpz: generated method not found
[INFO] native observation requested; hooks=0; error=wl: generated method not found; ...
[ERROR] damage hook install failed: System.InvalidOperationException: Character HP offset mismatch: got -1, expected 280
   at DeskrawlProbe.Core.DamageRecorder.Install(String& error)
[ERROR] plugin loaded NOT READY: damage: InvalidOperationException: Character HP offset mismatch: got -1, expected 280
```
`BepInEx\LogOutput.log` 同样记录 `1 plugin to load / Loading [Deskrawl Probe 0.1.0] / NOT READY`。
另：`BepInEx\plugins\DeskrawlProbe\` 目前为空目录（探针 DLL 已被移除或未装入）；`BepInEx\interop\` 已于 07:09 更新（新程序集 interop），`config\DeskrawlProbe\` 下最新归档仍是旧构建 `20261230T102811751Z_Monk-70`（`manifest.game.assembly_sha256 = A70FFE4A…`），**没有任何新构建归档**。

## 3. 根因分类（按可直接修改的位置）

| # | 位置（Probe 源码，只读核对） | 旧假设 | 新版实际 | 说明 |
|---|---|---|---|---|
| 1 | `src/DeskrawlProbe/Core/DamageRecorder.cs:95-104` | `Character."<nei>k__BackingField"`=HP@0x118、`<nej>`=mana@0x120、`<nel>`=statusController@0x130 | 新 `dump.cs` Character：`<nku>`@0x118、`<nkv>`@0x120、`<nkx>`@0x130 | **偏移未变，混淆字段名变了**；`Il2CppHooks.FieldOffset<Character>(旧名)` 返回 -1 → `ExpectedHpOffset` 校验抛错 |
| 2 | `Core/NativeOperandTrace.cs:112-146`（反射取方法） | `DamageEffect.wl`、`c.vn`、`c.vm`、`Player.bov`、`Player.gcr`、`Character.bpv`、`Player.bpv`、`Character.bpy`、`Player.bpz`（按旧名+旧参数签名） | 多数方法已改名/重排；例：`DamageEffect.wl → xa`（0x4a6c90，旧 `wn → xc` 0x4a6b00）；`c.vn → wc`、`c.vm → wb`（新版 `c.vn`/`c.vm` 两个名字已指向其他方法 0x4a0570/0x4a0120）；`Player.bov`、`Player.bpv`、`Player.bpz` 在旧名下消失；`Character.bpv/bpy` 旧名仍在新 script.json（0x6a0ed0/0x6a1180）但反射仍报 not found，需核对签名/参数类型或 interop 生成结果 | 反射按名字+签名精确匹配，任一不符即 null；`native observation` 整体降级为不可用 |
| 3 | `src/DeskrawlProbe/truth/memory-map.json`（内嵌资源） | `game.assembly.sha256 = A70FFE4A…`、size 67036672；6 个 anchors（`GameManager$$dsr`、`SaveSystem$$eqv`、`Inventory$$ftu`、`Storage$$gjt`、`EquipmentManager$$dlo`、`RuneManager$$emw`）均不在新 script.json；staticAnchors `GeneratedItems.gw$$dyn`、`Paragon.ij$$ekz/eky/ekw` 也不在；26 个类的字段表按旧混淆名 | 需按新 script.json/dump.cs 重生成 | `MemoryReader`/`MemoryReader.Hud` 会先按 SHA 校验并中止（“游戏版本不匹配”）；快照、manifest、observations 的读取都依赖该表 |
| 4 | 源码内零散旧名常量 | `DamageRecorder` 的 `<nei>/<nej>/<nel>`；`ClickThrough.cs:45` 的 `MouseRaycaster."<osm>k__BackingField"`；`MemoryReader.Hud.cs:65-67` 的 `Character."nei"/"nej"` 与 `GameManager."ojx"`；另有 `pjx`/`pjy` 等短名常量（共 38 处 `FieldOff(...)`/`GetMethod(...)` 名称常量，需逐一对照新 dump.cs） | 新版混淆名整体轮换，属同一类问题 | 注意：`memory-map.json` 重生成后，这些源码内硬编码名仍要单独改 |
| 5 | BepInEx interop | 07:09 已按新程序集重生成 `BepInEx\interop\*.dll` | Probe 08:21 的构建未通过新版加载自检 | 重锚后请以新 interop 重新编译并实机验证 |

## 4. Kernel 已确认的映射（新构建 RVA 清单，2026-12-31 重锚后）

出手侧与受击侧的完整「旧名@旧 RVA → 新名@新 RVA + 语义是否变化」已落盘：

- `docs/recon/rebuild-wl.md` §1（出手链：`DamageEffect.wl` 及 `c.*`、`Player.*`、`Character.*` 子函数；`baf/bad`、`bpv/bpy/bpz` 等）
- `docs/recon/rebuild-bqa.md` §4/§11（受击链：`Character.bqa`/`Player.bqa`/`Enemy.bqa` 及 `bqp/brg/brh/...`）
- 重建后的规格：`docs/specs/damage-effect-wl.md`、`docs/specs/wl-children.md`、`docs/specs/character-bqa.md`（新名/新 RVA 为主；语义变化 0）

Probe 定位 hooks 可直接采用的新构建 RVA（旧名 → 新名@新 RVA；完整表见 `rebuild-wl §1` / `rebuild-bqa §11`）：

| 旧名 | 新名 / 新 RVA | 说明 |
|---|---|---|
| `DamageEffect.wl` | `DamageEffect.xa` @ `0x4a6c90` | 直击主链（`wn→xc@0x4a6b00`） |
| `c.vn` / `c.vm` / `c.vq` / `c.va` / `c.ve` / `c.vf` / `c.vh` / `c.vi` / `c.vj` / `c.vl` | `c.wc@0x4a1600` / `c.wb@0x4a1430` / `c.wf@0x4a19f0` / `c.vp@0x4a0640` / `c.vt@0x4a0b00` / `c.vu@0x4a0c50` / `c.vw@0x4a0d30` / `c.vx@0x4a0fb0` / `c.vy@0x4a1030` / `c.wa@0x4a12f0` | 按调用点确认；**不能**用新 script.json 里同名方法对号入座 |
| `Player.bov` | `Player.bpl` @ `0x5778a0` | 基础整数（Player） |
| `Player.bpv` | `Player.bqk` @ `0x572840` | 目标状态增伤（Player 覆写；旧 `Character.bpv` 谓词函数的新名 `Character.bqk@0x6a1e00`，勿混） |
| `Character.bpy` / `Player.bpz` | `Character.bqn@0x6a2390` / `Player.bqo@0x573b10` | 技能标签/法力（旧 `Character.bpy` 的新名是 `bqn`；`Player.bpy` 未在 rebuild-wl §1 单列，以该表为准） |
| `Player.bps` / `Player.gdq` / `Player.gcr` / `Player.gby` / `Player.gcw` | `Player.bqh@0x570ff0` / `Player.ghu@0x5773a0` / `Player.ggv@0x5722a0` / `Player.ggb@0x56fdd0` / `Player.gha@0x574390` | 未导出，仍走 rt/探针（U-004/U-008/U-010/U-009） |
| `Character.bqa` / `Player.bqa` / `Enemy.bqa` | `Character.bqp@0x6a24e0`（或基类 `bre`/`bqp` 口径见 rebuild-bqa §11）/ `Player.bqp@0x577970` / `Enemy.bqp@0x7f62d0` | 受击入口；旧 `Character.bpv@0x698080`→`Character.bqk@0x6a1e00`（目标状态函数，非入口） |
| `Character.baf` / `Character.bad` / `Character.boh` / `Character.boi` | `Character.bau@0x4b9770` / `Character.bas@0x4b96a0` / `Character.bow@0x6a0660`（邻接签名推断【推】）/ `Character.boy@0x6a0790` | 属性读取/上限 |
| `Character.bpg/bpi/bpk/bpq`（旧谓词） | `Character.bpv@0x6a0ed0` / `Character.bpx@0x6a1090` / `Character.bpz@0x6a1330` / `Character.bqf@0x6a1990` | 名称轮换，新 `Character.bpv` 是 Slowed 谓词（不是伤害函数） |
| `DamageEffect` 转发器 `0xea80` | `0xeb50` | `bqa` 唯一伤害入口转发器 |
| `DamageOverTimeBehavior.bbr` / `.bbs` | `bcg@0x4bc8e0` / `bch@0x4bccd0` | tick / 引爆（旧 `bqa` 类名已换） |
| `Enemy.cwf`（处决） | `Enemy.cxa@0x7f6450` | 直接写 HP=0，绕过 `bqp`（spec-wl 按调用点复核；spec-bqa 未独立复核，U-019） |
| `Character` HP/mana/statusController 字段 | `<nku>`@`0x118` / `<nkv>`@`0x120` / `<nkx>`@`0x130` | 偏移未变、字段名变（旧 `<nei>/<nej>/<nel>`） |

补充口径：

- **events 协议字段偏移需 Probe 按新对象布局复核**：玩家布局 `Player.pzv@0x590`、`int pzw@0x598` 插入后其后字段整体 +0x10（旧 `prl@0x5a8→qaa@0x5b8`、`prr@0x5b0→qag@0x5c0`、`prp@0x5ac→qae@0x5bc`）；`GameConfig` 新增 `MaxAbilityLevel@0x140` 其后 +8；`DamageEffect` 事件对象 handler 字段 +0x168→+0x170（`eo→ep` 事件类整体改名/偏移见 `rebuild-bqa §3.2`）。
- **trace 事件名 `character_bpv_return`、`player_bpv_return`、`bpy_return`、`player_bpz_return`、`gcr_return`、`bov_return` 等是探针线上协议名，不随函数改名**（`rebuild-wl §4` 第 5 项）；kernel 侧 rt 键名 与 探针 events/observations 字段名 分别由各自接口约定。
- probes 观测钩子（旧 `NativeOperandTrace` 9 个：`wl/vn/vm/bov/gcr/Character.bpv/Player.bpv/bpy/bpz`）在新构建的对应 RVA 见 `rebuild-wl §1` 与上表；反射按「新名 + 新签名」或直接按新 RVA/方法索引定位，建议启动自检逐个打印 armed 结果。
- `DamageEffect` 主链（`xa`）与旧 `wl` 归一化 asm 差异仅 7 处：3 类低 RVA thunk 调用位移 + 全局事件对象 handler 字段 +0x168→+0x170 + Player bool 字段 +0x5AC→+0x5BC（均属布局/改名，主链语义不变）；`Character.bqa` 基类新址口径两 spec 尚未统一（`rebuild-wl §1` 称新 script 无同名符号，`rebuild-bqa §11` 给 `Character.bqp@0x6a24e0`，U-043）。

对 Probe 重锚的建议顺序：先 `memory-map` 重生成（anchors/staticAnchors/classes 用新 script.json + dump.cs 按旧表结构对应）→ 再改 `DamageRecorder`/`ClickThrough`/`MemoryReader.Hud` 的硬编码字段名 → 再改 `NativeOperandTrace` 的方法定位（建议用「新名 + 新签名」或直接按新 RVA/方法索引定位，并在启动自检里给出逐个 hook 的 armed 日志）→ 用新 interop 重编 → 实机跑一轮。

## 5. 需要 Probe 侧交付

1. **P0 — 新版可加载的 Probe 构建**：启动日志中 `plugin loaded` 不再 NOT READY；`damage` 钩子安装成功（`hp_offset=0x118, mana_offset=0x120`）；9 个 native observation 钩子全部 armed（或明确列出仍不可用的项与原因）；memory snapshot 能读出角色属性。
2. **P1 — 新版实机归档**：在运行新版的游戏里用探针采一份完整归档（F8 开始/手动停止），存放在 `BepInEx\config\DeskrawlProbe\<archive>`；要求 `manifest.game.assembly_sha256 == AC597E3569650FB4C7F5A00DCDD78C92FEEFE3C66BACEC8981326FC60C24CD2B`，并且至少包含：
   - `events.jsonl` / `damage.jsonl` / `snapshots.jsonl` 非空（≥ 一次完整战斗或训练场多轮出手）；
   - `native-operands.jsonl` 有 `wl` 组（vn/vm/bov/gcr/bpy/bpz 等若已 armed 一并保留）；
   - 若 0.3 的 observations 路径可用，保留 `observations.jsonl`（含引擎对拍/命中观测），这是 kernel 校验子函数层的第一手数据；
   - 覆盖建议：Sorcerer / Monk（与旧归档同职业便于版本对照）各一份；尽量包含普通命中 + 暴击 + 不同伤害类型；
   - `probe.log` 保留（记录 armed 的 hooks 列表、archive sealed 行）。
3. **P2 — 可选**：在 archive 的 manifest 中补 `game.version/patch`（目前为 null）或至少保证 assembly sha 可供 kernel replay 做版本门禁。

## 6. 验收口径（kernel 侧）

- 新归档 `manifest.game.assembly_sha256` 匹配新构建；`archive` 目录能被 kernel `tools/` 现有 replay/校验读取；
- `node tools/replay-wl.mjs <archive>` 对 wl 记录的重放通过率可统计（旧构建归档基线 4949/4949 全过）；若新版出现残差，按 rebuild-*.md 的差异条目归因；
- observations/命中观测字段与内核 `children.js`（vn/vm/bov/vh/gcr/bpy/bpz 等）可对拍的部分产出通过率与新 U 项；
- 生成器自校验 `node tools/gen-data.mjs --self-check` 的版本口径说明更新（当前旧归档属旧构建，会被明确标注，不静默通过）。

## 7. Kernel 侧不等待探针的部分（同期进行）

- RVA/方法名重锚 + 新旧 asm 语义对比（spec-wl / spec-bqa）；
- 用新 SO dump 重生成 `kernel/data/generated/*` 并核对新旧数据差异（data-scout）；
- 评估新版 Probe 观测能力（ObservationRecorder/observations）对 `probe-readout-v2` 请求的覆盖（trace-analyst）；
- 新版机制影响（Mastery、DivineRing4、Hydra 等）与登记表 U 项刷新（register-builder）；
- 内核注释/文档中旧 RVA 回填、README/HANDOFF 更新、回归与提交。
