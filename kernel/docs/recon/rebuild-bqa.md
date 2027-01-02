# 重建对账：Character.bqp 受击入口（旧 bqa）新旧构建对照

> 日期：2026-12-31。范围：`DamageEffect`/受击入口链（转发器 + `Character.bqa`/`Player.bqa`/`Enemy.bqa` 及其覆写与直接子函数）在**新构建** `GameAssembly.dll` 中的符号、RVA 与指令级差异；同步更新 `docs/specs/character-bqa.md`。
> 不做：其他 spec 的 RVA 重建（`damage-effect-wl.md`、`wl-children` 等仍用旧名/旧 RVA）；不实现代码；不改 kernel/测试。

## 1. 构建基线与口径

| 项 | 旧构建 | 新构建 |
|---|---|---|
| `GameAssembly.dll` SHA-256 | `a70ffe4a9888a720df9f9ff3f0d3efefaf07a734a5600b2c561686253ffa926f` | `ac597e3569650fb4c7f5a00dcdd78c92feefe3c66bacec8981326fc60c24cd2b` |
| 本仓真源路径 | 已不在参考仓（旧 `data/GameAssembly.dll` 被新构建覆盖） | `C:\Code\Deskrawl-Reverse\data\GameAssembly.dll` |
| `dump.cs` / `script.json` | 旧 `schema`（本轮从临时副本 `schema_105` 读取）；旧 spec 的 `dump.cs:行号` 以旧文件为准 | `C:\Code\Deskrawl-Reverse\data\schema`（新） |
| 旧反汇编基线 | `.audit/spec-bqa/*.asm`（旧 RVA 命名，保留） | `.audit/rebuild-bqa/newasm/*.asm`（新 RVA 命名） |

**重要限制**：旧 `GameAssembly.dll` 已不在参考仓，无法对旧构建重新反汇编。本轮“旧→新逐指令对比”的做法是：读取 `.audit/spec-bqa/`、`.audit/spec-wl/` 中已归档的旧反汇编文本（来自旧构建）与新构建反汇编逐函数做**规范化 diff**（`diff_all.py`；仅把跳转目标/大地址令牌/`call` 目标归一化，保留字段偏移与小立即数；`call` 目标按 `addr_map` 映射后比较）。未归档旧 asm 的函数（如 `StatusEffectController.bkn`、`Character.boa/bnz`、`Enemy.cwf`、`DamageOverTimeBehavior.bbr/bbs` 等）只做符号/调用点比对，不能称“逐指令同构”。

**方法/脚本**（均在 `.audit/rebuild-bqa/`，可复现）：
- `diff_fn.py`：解析旧 asm + 用 capstone 反汇编新 DLL；规范化 diff。`diff_all.py` → `diff_all.out`（全函数 diff + 同构率）。
- `alias_export.py`/`alias_map.tsv`：按 C# 签名在旧/新 `dump.cs` 中匹配同名语义的方法（得到 `Character.bov→bpl`、`bpy→bqn`、`bpv→bqk`、`boi→boy`、`bj.baf→bk.bau` 等 44 条）。
- `map_calls.py` → `callmap.tsv`：旧 asm 的 `call` 目标 → 新 asm 对应位置目标（逐函数对齐），用于全部调用目标改名（含非别名符号，如 `emk→epu`、`fop→fsm`）。
- `find_callers2.py`：扫描 `.text`+`il2cpp` 两个可执行节中 `E8 rel32`，找新转发器 `0xeb50` 的全部直接调用点（`.text` 单节扫描会漏掉全部 IL2CPP 方法——它们位于 `il2cpp` 节）。
- `addr_map.json`：旧/新指令地址映射（用于批量替换规格中的 RVA）。

## 2. 总览结论

- **受影响函数 26 个**（转发器 2 + Character 15 + Player 5 + Enemy 3 + DOT 2；其中部分仅调用目标变化）。
- **转发器与 bqa 家族**：`0xea80`→`0xeb50`、`Character.bqa 0x698760`→`Character.bqp 0x6a24e0`、`Player.bqa 0x56c0a0`→`Player.bqp 0x577970`、`Enemy.bqa 0x7de8d0`→`Enemy.bqp 0x7f62d0`。**入口签名、参数序、返回值 `success` 语义、主流程分支全部不变。**
- **全部语义差异只有 5 处字段偏移**（见 §3.1），均为事件/列表字段扩容后偏移 +8：
  1. `Character.bqp`：`ep.ocl` 读偏移 `+0x158 → +0x160`；
  2. `Player.bqp`：`ep.ocq` `+0x180 → +0x188`；
  3. `Player.bqp`：`ep.oct` `+0x198 → +0x1A0`；
  4. `Player.bqp`：`ep.ocm` `+0x160 → +0x168`；
  5. `Player.bqq`：免死回调列表字段 `+0x3D0 → +0x3E0`（`dump.cs` 旧 `ppe`→新 `pxt`）。
- **事件中心类整体换名**：`eo`（TypeDefIndex 6006）→ `ep`（TypeDefIndex 6011），全部字段名与偏移见 §3.2；`eo.daq`→`ep.dbn`。
- **新构建补齐一处旧证据**：旧 `Enemy.bqp`（死亡清理，现 `Enemy.bre`）旧 asm 在 30 条处截断，新命中 105 条完整函数；前 30 条与旧一致，后 75 条为此前未观测到的表现清理（`Transform.Rotate`、`InvokeDelayed("FreezeCorpse")` 等，非数值）。
- **bqp 主流程未发现分支/返回变化**：入口已死、`bqb` 免疫、直击闪避返回 `false`；其余（全吸收、`bqq` 免死、致死、存活）返回 `true` 的分组与旧版逐指令对应。
- 额外 `bpl(0.3)+bpz/bqn`（旧 `bov/bpz/bpy`）约定的否定结论在新构建仍成立（bqp 家族不调用 `bpl/bqk/bqn/bpz`，crit 不参与分支），来源仍未决；新调用点/新名见 §6。

## 3. 差异细节

### 3.1 逐函数差异（指令级规范化 diff）

> “同构”= 函数条数相同、除已列差异外规范化指令逐条一致；“调用目标”= 仅 `call`/`jmp`/`rip` 数据引用重定位；所有 RVA 均为新构建。

| 旧 | 新 | 新 RVA | 规模（旧/新条数） | 同构率 | 差异 |
|---|---|---|---|---|---|
| 转发器 | 转发器 | `0xeb50` | 28/28 | 1.00 | 无（仅地址平移） |
| `Character.bqa` | `Character.bqp` | `0x6a24e0` | 389/389 | 0.9974 | **1 处字段**：old `0x6988d2 mov rcx,[rax+0x158]` → new `0x6a2652 mov rcx,[rax+0x160]`；其余=调用目标重定位 |
| `Player.bqa` | `Player.bqp` | `0x577970` | 134/134 | 0.9776 | **3 处字段**：`0x56c1b4 [rcx+0x180]→0x577a84 [rcx+0x188]`；`0x56c1e0 [rcx+0x198]→0x577ab0 [rcx+0x1a0]`；`0x56c27c [rax+0x160]→0x577b4c [rax+0x168]`。另有：类令牌/静态字段 RIP 目标、`geq→git`、`eo.daq→ep.dbn` |
| `Enemy.bqa` | `Enemy.bqp` | `0x7f62d0` | 69/69 | 1.00 | 无（仅调用目标 `bqa→bqp`、`baf→bk.bau`、委托调用 helper `0x16ae0→0x16cb0`） |
| `Character.bqb`（stub） | `Character.bqq` | `0x42e020` | 2/2 | 1.00 | 无（`xor al,al; ret`） |
| `Player.bqb` | `Player.bqq` | `0x561430` | 89/89 | 0.9888 | **1 处字段**：`0x555d3c [rbx+0x3d0]`→`0x56149c [rbx+0x3e0]`（免死回调列表） |
| `Enemy.bqb` | `Enemy.bqq` | `0x7f6410` | 14/14 | 1.00 | 无（仅 NRE helper 重定位） |
| `Character.bqc`（stub） | `Character.bqr` | `0x437c50` | 1/1 | 1.00 | 无（`xor al,al; ret`） |
| `Player.bqc` | `Player.bqr` | `0x577e10` | 286/286 | 1.00 | 结构全同；调用目标：`fj.dkh→fk.dle`、`Enemy.cue→Enemy.cuz`、`rx.kcp→sm.kja`、`ic.ejo→ik.emy`、`ObscuredInt.ljx→lqj`、`String.Concat` 等 |
| `Character.bqm` | `Character.brb` | `0x6a32c0` | 146/146 | 1.00 | 调用目标：`GroundTileSpawner.dbi→dce`、`CombatVFX.cdv→cen`；helper 重定位 |
| `Player.bqm` | `Player.brb` | `0x562a60` | 27/27 | 0.963 | 仅尾跳目标 `0x699540→0x6a32c0` 与 helper 重定位 |
| `Character.bqp` | `Character.bre` | `0x6a3c20` | 264/264 | 1.00 | 调用目标：`HitFlash.dcf/dcg→ddb/ddc`、`bkx→blm`、SetBool/StopCoroutine/Array.Clear 重定位；`Dead` 写入点 `0x699f62→0x6a3ce2` |
| `Enemy.bqp` | `Enemy.bre` | `0x7f6690` | 30（截断）/105 | — | 旧 asm 截断：前 30 条同构；新观察到后 75 条（见 §3.3） |
| `Character.bqr` | `Character.brg` | `0x6a4220` | 104/104 | 1.00 | 调用目标：`ku.fop→lc.fsm`、`emk→epu` |
| `Player.bqr` | `Player.brg` | `0x577be0` | 106/106 | 1.00 | 调用目标重定位 |
| `Character.bqs/bqt/bqu` | `Character.brh/bri/brj` | `0x6a4450/0x6a4690/0x6a48d0` | 104 each | 1.00 | 调用目标：`rx.kcp→sm.kja`、`emk→epu` |
| `Character.bqd` | `Character.bqs` | `0x6a2be0` | 32/32 | 1.00 | 调用目标：`baf→bk.bau` |
| `Character.bqe` | `Character.bqt` | `0x6a2c60` | 143 实指令/149 行 | 1.00（真实代码） | 真实 143 条同构；旧 dump 从旧 `0x699114` 起、新 dump 从新 `0x6a2e94` 起的多出行是**跳转表数据被误反汇编**（非指令差异）。常量：`1.3` old `0x373c908`→new `0x3763c20`，`50.0` old `0x373c9d0`→new `0x3763ce8`；调用目标 `bqd→bqs`、`bad→bk.bas`、`baf→bk.bau` |
| `Character.boq` | `Character.bpg` | `0x6a0a60` | 13/13 | 1.00 | 调用目标 `baf→bk.bau` |
| `Character.bos` | `Character.bpi` | `0x6a0aa0` | 16/16 | 1.00 | 同上 |
| `Character.bpm` | `Character.bqb` | `0x6a15d0` | 53/53 | 1.00 | 仅类初始化 helper 重定位 |
| `Character.bpr` | `Character.bqg` | `0x6a1b40` | 87/87 | 1.00 | 调用目标 `bli→blx`（`0x4ea990`） |
| `Character.bov`/`Player.bov` | `Character.bpl`/`Player.bpl` | `0x6a0b70`/`0x5778a0` | — | — | 未做逐指令对比（旧 asm 未归档；仅别名/签名匹配，见 §4） |
| `DOT bbr`/`bbs` | `DamageOverTimeBehavior.bcg`/`bch` | `0x4bc8e0`/`0x4bccd0` | — | — | 经新转发器调用点 `0x4bcc3b`/`0x4bd0d4` 定位；未逐指令对比（旧 asm 未归档） |

### 3.2 事件中心 `eo`→`ep`（字段名/偏移/类型）

`eo` 旧 `dump.cs:390008`（TypeDefIndex 6006）→ `ep` 新 `dump.cs:390442`（TypeDefIndex 6011）。静态类；访问模式 `Il2CppClass*`→`+0xb8` 静态字段区。

| 旧字段 | 旧偏移 | 新字段 | 新偏移 | 类型 | 备注 |
|---|---|---|---|---|---|
| `nvv` | `+0x158` | `ocl` | `+0x160` | `Action<Character>` | `Character.bqp` 闪避成功调用（`0x6a2671`）；**唯一影响 bqp 代码的偏移变化** |
| `nvw` | `+0x160` | `ocm` | `+0x168` | `Action<Enemy, AbilityData>` | `Player.bqp` 敌人直击事件（`0x577b4c`） |
| `nwa` | `+0x180` | `ocq` | `+0x188` | `Action` | `Player.bqp` HP 变化后无参回调（`0x577a84`） |
| `nwd` | `+0x198` | `oct` | `+0x1A0` | `Action<long>` | `Player.bqp` HP 变化后 `lost` 回调（`0x577ab0`） |
| `nvz` | `+0x178` | `ocp` | `+0x180` | `static bool` | `ep.dbn` 置 true |
| `nvt` | `+0x148` | `ocj` | `+0x150` | `Action<Character,Character,AbilityData,bool,long>` | 仍不在 bqp 内触发；`xa` 的 `ctx.vp` 转调 |
| （旧名） | — | 其余字段 | `+0x150..` | — | `ocj` 前还有新增字段（`dump.cs:390487-390497` 可查），bqp 不直接引用 |

`eo.daq 0x7e53a0`→`ep.dbn 0x7fce40`（签名 `void`，置 `ocp=true`）。

### 3.3 新观测到的 `Enemy.bre` 尾部（旧证据截断）

旧 `Enemy.bqp` 0x7dec90 的 asm 在 30 条处截断（仅覆盖到 `dword[this+0x23c]=0; call Character.bqp`）。新构建（`Enemy.bre 0x7f6690`，105 条）完整尾巴：调用 `Character.bre`（`0x6a3c20`）后依次为 `Transform.Rotate`（`0x2a5e260`）、`GameManager.dxe`（`0x830f20`）、`Character.bok`（`0x69f880`，碰撞体 `set_enabled(false)`，`0x2b086d0`）、`HUD.hku`（`0x5fc7c0`）、`Enemy.cxb`（`0x7f6c30`）、`MonoBehaviour.InvokeDelayed("FreezeCorpse", …)`（`0x2a4c1d0`）及静态初始化 helper。均为尸体/冻结/碰撞表现，不涉及伤害数值；`[+0x128]` 置 1 仍由基类 `bre`（新 `0x6a3ce2`）完成。bqp 的 `Enemy.bqq` 免死（HP=1、`[+0x1F8]` 角色已死）与旧结论一致。

## 4. 旧名→新名总表（输入=本轮涉及符号；完整见规格 §11）

- **入口/槽**：旧 `bqa`→新 `bqp`（槽 +0x258，vtable 偏移未变）；`Player.bqa`→`Player.bqp`；`Enemy.bqa`→`Enemy.bqp`；转发器 `0xea80`→`0xeb50`。
- **免死/死亡回调**：`bqb→bqq`（Player `+0x3D0`→`+0x3E0`；Enemy `+0x1F8` 判定不变）；`bqc→bqr`；`bqp`（旧死亡清理）→`bre`；`Player.bqc→Player.bqr`；`Player.bqb→Player.bqq`；`Enemy.bqb→Enemy.bqq`；`Enemy.bqp→Enemy.bre`。
- **受击表现/减伤**：`bqm→brb`（`Player.bqm→Player.brb`）；`bqr→brg`（`Player.bqr→Player.brg`）；`bqs/bqt/bqu→brh/bri/brj`；`bqe→bqt`（四项减伤）；`bqd→bqs`（护甲曲线）；`boq→bpg`；`bos→bpi`；`bpm→bqb`；`bpr→bqg`。
- **属性/伤害辅助**：`bov→bpl`（Character & Player）；`bpv→bqk`（+0x228）；`bpy→bqn`（+0x238）；`boi→boy`；`boh→bow`【推】（Character 槽 +0x1d8；Player `bow` 有别名确证）；`bj.baf→bk.bau`；`bj.bad→bk.bas`。
- **状态层**：`blg/blf/bll→blv/blu/bma`；`bkx→blm`；`bli→blx`。
- **事件**：`eo→ep`（字段表见 §3.2）；`eo.daq→ep.dbn`。
- **调用目标重定位（节选）**：`ku.fop→lc.fsm`、`PopupTextManager.emk→epu`、`rx.kcp→sm.kja`、`fj.dkh→fk.dle`、`Enemy.cue→Enemy.cuz`、`ic.ejo→ik.emy`、`ObscuredInt.ljx→lqj`、`GroundTileSpawner.dbi→dce`、`CombatVFX.cdv→cen`、`HitFlash.dca/dcf/dcg→dcw/ddb/ddc`、`AudioManager.dfk→dgg`、`Character.bqm` 尾部 `Player.geq→git`、`Animator.SetBool 0x29b29a0→0x29d53e0`、`SetTrigger 0x29b2a80→0x29d54c0`、`Random.value 0x2a1a250→0x2a3cc90`、`Time.time 0x2a352c0→0x2a57d00`、`StopCoroutine 0x2a291c0→0x2a4bc00`、`Array.Clear 0x1bbacc0→0x1bdd790`。
- **常量/数据**：`1.3` `0x373c908→0x3763c20`；`50.0` `0x373c9d0→0x3763ce8`；Animator 触发 hash 全局 `[global+0xb8]+4`→`0x3b5f8e8`；`Character.bqp` VFX 门类令牌 绝对地址 `0x3b59248`（旧 `[rip+0x34941f6]`）；`Player.bqp` Enemy 令牌 `0x3b59330`（旧 `[rip+0x35c0e8d]`）、Ability 子类令牌 `0x3b59248`（旧 `[rip+0x35c0c94]`）；`Enemy.bqp` 委托 MethodInfo 目标 `0x3b37510`（旧 `[rip+0x332da40]`）；`ep` 静态类指针 `0x3b59340`。

## 5. 未映射 / 未验证（明确清单）

| 项 | 现状 | 建议 |
|---|---|---|
| 旧 `bpz`（Character 槽 +0x248，旧 RVA 未记） | 新名/新 RVA **未核**；规格 §5 保留旧名 `bpz` 并标注 | 用新 `Character` 槽表/调用引用者（旧 6 个引用者）对照 `callmap.tsv` 再闭 |
| 旧 `Character.boa`（槽 +0x188）、旧 `Character.bnz`（槽 +0x178） | 新名**未核**；bqp 仍虚调 +0x188、读 +0x178，槽偏移未变 | 查新 `Character` vtable 槽 5/6（slot = (off-0x138)/0x10）的方法名 |
| 旧 `Enemy.cwf`（旧 `0x7dea50`，处决写 HP） | 新名/新 RVA **未核** | 按签名 `void/…(Enemy*,Player*,AbilityData*)` 在新 `Enemy` 方法里匹配或旧 asm `call` 点映射 |
| 旧 `StatusEffectController.bkn`（旧 `0x4e5530`） | 新名/新 RVA **未核**（§5 证据 4 只保留旧引用） | 旧文件函数体未归档，无法做指令 diff；按签名在新类中匹配 |
| `Math.Round 0xebe0` → `0xecb0` | 旧 asm 存于 `.audit/spec-wl/round.asm`（旧 `0xebe0`，SHA `a70f…`），有旧函数体；新 `0xecb0` 由调用点映射得到（`0xecb0` 与旧 `0xebe0` 同序邻接），**未做同法逐条 diff** | 用旧 `round.asm` 与新 `0xecb0` 做一次 diff（若需强证据） |
| `Character.bow` | 新名由邻接签名序列（旧 `bof/bog/boh`→新 `bou/bov/bow`）与 `Player.bow` 别名推得，**未对旧 `Character.boh` 指令对比** | 旧 `Character.boh` asm 未归档；可用新 `bow@0x6a0660` 与 Player 逻辑交叉验证 |
| `Character.bov→bpl`、`DOT bbr/bbs→bcg/bch` 等非 bqp 链函数 | 仅别名/调用点映射，**未逐指令对比**（旧 asm 未归档） | 归属 wl/DOT 重建任务时逐条核对 |
| 旧 `GameAssembly.dll` | 参考仓已无旧二进制；本轮“旧”侧来自已归档旧 asm（`.audit/spec-bqa`、`.audit/spec-wl`）+ 旧 schema 临时副本 | 若需完整旧函数对新，先找旧二进制；否则保持“归档 asm 覆盖范围”内对比 |
| 规格中的 wl 侧节号（§2.6/§2.7/§15.x） | 引用旧 `damage-effect-wl.md` 节号，未随新 `xa` 重建 | wl 规格重建后校对本文件已更新的 RVA 引用 |

## 6. 给 lead 的后续事项

1. **`docs/03-unresolved.md` 更新**：本任务未改（写权仅 spec + 本目录）。需按新名/新 RVA 更新的至少：U-015（`Character.bqp` 已闭）、U-016（`bma` 全吸收返回 true）、U-020（`Enemy.bqq` = 旧 `Enemy.bqb`）、U-022（DOT tick 新 `bcg@0x4bc8e0` / `bch@0x4bccd0`，转发器 `0xeb50`，调用点 `0x4a7486/0x4a79c5/0x4b8a38/0x4bcc3b/0x4bd0d4`）、U-019（`Enemy.cwf` 旧引用；新名未核）。
2. **其他 spec 未迁移**：`docs/specs/damage-effect-wl.md`（`wl`→`DamageEffect.xa@0x4a6c90`，`c.va`→`c.vp@0x4a0640` 等）与 `docs/specs/*wl-children*` 仍是旧 RVA；本文件 `character-bqa.md` 已全量换到新 RVA，但引用 wl 节号仍按旧规格。
3. **U-024/G-01 悬案**：在新构建下仍确认 bqp 家族不含 `bpl/bqk/bqn/bpz` 调用；`ep.ocj`（+0x150）订阅者与额外 `bpl(0.3)+bpz/bqn` 对的来源仍需打点（建议在 `ctx.vp` 入口与 `ep.ocj` 各订阅者记录调用栈）。
4. **待核项**（§5）不阻塞本规格实现：实现 bqp 只需当前已闭的槽偏移/子函数名与 §3.1 的 5 处偏移；`boa/bnz/bow/bpz/bkn/cwf` 均属表现层/旁路，标【未】即可。

## 7. 交付物

- `docs/specs/character-bqa.md`：按新构建重建（全部 RVA/符号/字段偏移更新；§11 旧→新对照表；§5 边界复核；§8/§9/§10 更新）。
- `docs/recon/rebuild-bqa.md`：本文件。
- `.audit/rebuild-bqa/`：脚本、`diff_all.out`、`addr_map.json`、`callmap.tsv`、`alias_map.tsv`、`newasm/`、`character-bqa.old.md`（旧规格备份）。
