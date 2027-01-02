# 最新实机归档覆盖审计（task-21）

> 日期：2026-12-31。只读审计，不改参考仓、不改内核。
> 归档：`C:\Program Files\Steam\steamapps\common\Deskrawl\BepInEx\config\DeskrawlProbe\20261231T032021032Z_Sorcerer-70`
> 探针基线：`schema 0.3` / `plugin 0.1.0`；manifest `meta.time = 2026-12-31T03:20:21.0235309Z`；Unity `6000.3.6f1`；assembly `AC597E3569650FB4C7F5A00DCDD78C92FEEFE3C66BACEC8981326FC60C24CD2B`。
> 当前 readout 根目录下仅有这一份归档；`manifest.limitations` 带 `game_version_patch_unknown`、`map_identity_unknown`、`source_asset_identity_unknown`。
> 口径：**本轮覆盖审计针对现有归档与现有内核工具；不把未来探针能力算进覆盖。**
>
> **2026-12-31 更新注（task-24 后）**：本报告写于 task-24 落盘前；其后 `tools/replay-wl.mjs` 新增可选 `bqa` hook、新建 `tools/replay-bqa.mjs`，已把 wl 输出串入 `bqa.js` 实跑并配对快照 HP/observations：通过 33（全为致死命中）/未决 8（缺目标 `stat(22)` 与 `Random.value`）/失败 0，见 `docs/recon/replay-bqa.md`。因此 §0「bqa 层无串联回放」口径以该文件为准；`children.js` 22 导出仍只有单测、无子函数级实机回放（回放中 `bov/vm/vn/bpv/bpy/gcr` 仍由记录值喂入）。

## 0. 结论先行

- **回放基线**：`node tools/replay-wl.mjs` 实测 `wl 组 31（回放 31，共 41 轮命中），非 DOT 伤害事件 41；通过 31 组，失败 0 组`；`node --test tests/` 实测 `108` 通过、`0` 失败（`bqa.test.js` 50、`children.test.js` 46、`wl.test.js` 8、`math.test.js` 4）。
- **覆盖分层必须分开说**：
  - `wl` **编排/门控/操作数输入构造**：31/31 组、41/41 轮通过实机回放；`amount`、`crit`、`damageType` 及 `bqa` 收到值均 41/41 一致。
  - **children 子函数层**：本归档的 `replay-wl.mjs` 没有调用子函数实现；`bov/vm/vn/bpv/bpy/gcr` 的返回值是由 runtime 回调**按记录值返回**的。22 个导出目前只有单测，**没有子函数级实机回放**。
  - **bqa 层**：`replay-wl.mjs` 里的 `bqa` 是桩（返回 `ev.returned !== false`），没有调用 `bqa.js`；50 个 bqa 单测是单元级，**没有 `wl → bqa` 串联实机校验**。
  - **observations**：41/41 行落盘、`hit_id` 与 damage 顺序 1:1；但 7 行 `binding.kind=unknown`、10 行缺目标状态，均为旧构建（678e278）产物，当前 HEAD（b739770）只修了前者，后者仍需 Probe 新采集/修复验证。
- **样本缺口（最关键）**：所有成功命中都是**致死/过量**（33/33 轮，目标 before HP 最小 71975，after 全为 0）；无 DOT、无 `source_hit_fraction>0`、无 Player 目标/荆棘第二发、无 Enemy caster、无 Lightning 以外的伤害类型、无非默认 `msp/msz/mta/msw/msv` 上下文、无 `parent`/`source_status_instance_id` 绑定、无随机抽样记录、无属性/上限快照。详见 §6。

## 1. 实测总数与环境

`node .audit/recon/coverage-audit.mjs`：

| 项 | 实测 |
|---|---:|
| `events.jsonl` | 43 行 = `archive_start` 1 + `damage` 41 + `archive_seal` 1 |
| `native-operands.jsonl` | **350 行**（`docs/recon/newbuild-readout-validation.md` §2 的 325 为旧口径/漏计，本报告以 350 为准） |
| `snapshots.jsonl` | 82 行 = 每轮 `before` + `after`；共 41 轮命中 |
| `observations.jsonl` | 41 行；`manifest.counts.observation_lines=41`、`observation_accepted=41`、`dropped_observations=0` |
| actors / sources | `actor_entries=34`、`source_entries=10` |
| native 线程 | 全部 `thread_id=1`（350/350） |
| `manifest.writer_errors` / `reader_warnings` | 0 / 0（空） |
| damage 事件 | 41：`crit true 28 / false 13`；`returned true 33 / false 8` |
| damage 类型 | `lightning` 41/41，`raw_damage_type=70` 41/41；`is_dot=false` 41/41 |
| 攻击者 / 来源 | 攻击者仅 `actor-2` 41/41；来源仅 `source-5` 41/41；目标 33 个 actor |
| `can_dodge` | `true` 34 / `false` 7 |
| 命中结果字段 | `overkill` 全 41 为 null；`dodged` 全 41 为 null；`blocked` 全 41 为 null；`nested_complete` 41/41 true（按文件字段实测，非因果证明） |
| warnings | 0 条 |

### 1.1 `wl` 组与轮次

| 项 | 实测 |
|---|---:|
| `wl_enter` / `wl` 组 | 31（`nativeNumbers.wl_enter=31`） |
| `vn_return` / 命中轮次 | 41 |
| 单目标组 / 多目标组 | 23 / 8 |
| 多目标组轮数 | 2 轮 6 组、3 轮 2 组（共 18 轮）；单目标 23 轮 |
| `is_direct=true` 组/轮 | 24 组 / 34 轮 |
| `is_direct=false` 组/轮 | 7 组 / 7 轮 |
| `gcr_return` | 34（全部 direct 轮次）；non-direct 7 轮无 `gcr_return` |
| `bov_return` / `vm_return` | 31 / 31（每组各 1 次） |
| `character_bpv_return` / `player_bpv_return` | 41 / 41 |
| `player_bpz_return` / `bpy_return` | 50 / 50；其中 `wl_seq=0` 各 9 条（合计 18 条，不在任何 wl 组内） |
| 组间轮次分配 | 23 个单目标组各 1 轮；8 个多目标组共 18 轮 |

`wl_enter` 的 31 组上下文：

- `is_direct`: 24 true / 7 false；`can_crit=1` 全部；`damage_type=3` 全部；`ability` 全部 `SorcererStrongAttack3`；`base_damage=0` 全部；`source_hit_fraction=0` 全部；`suppress_vfx=0` 全部；`move_stutter=0` 全部。
- `msp=0, msq=1, msr=0, mst=0, msu=0, msv=1, msw=1, msz=0, mta=1, mtb=0` **全部 31 组相同**。
- `caster_ptr` 均对应 Player `actor-2`；`target` 覆盖 33 个 actor，其中 `actor-34` 是 Boss（before HP 719759），其余成功命中目标 before HP 71975。

`wl_seq=0` 的 18 条仅为 `player_bpz_return 9 + bpy_return 9`，无 `wl_enter`、无 `bov/vm/vn`；本报告不将其混入 31 组 wl 覆盖，其归属（额外暴击副链）仍待专门分析/新回放定义。

## 2. 覆盖判定口径

| 记号 | 含义 |
|---|---|
| **R** | `tools/replay-wl.mjs` 在实机上真实执行了相应 `wl` 控制流/算术；归档数据参与断言 |
| **U** | 归档没有调用该内核实现（或不在回放范围内），但 `tests/` 有对应单测；归档最多有返回值/结果可供离线侧证 |
| **-** | 没有对应实机样本，且本轮未见到完整对应单测（或该层尚未实现） |

注意：**R 等级只到 `wl` 编排层**。`bov/vm/vn/bpv/bpy/gcr` 在 `replay-wl.mjs` 中是按 `native-operands.jsonl` 记录返回值的回调，`wl` 只校验参数与顺序；这不等于 children 的公式被实机验证。

## 3. `wl` 主链覆盖矩阵

| 编号 | `wl` 子链/分支 | 归档证据 | 内核实现/单测 | `replay-wl` | 判定 |
|---|---|---|---|---|---:|---|
| W1 | `wl_enter` 读取上下文与 flag（`msp/msq/msr/mst/msu/msv/msw/msz/mta/mtb`） | 31/31；但仅一种取值（`msq=msv=msw=mta=1`，其余见 §1.1） | `wl.js`；`wl.test.js` | 参数传递一致 | **R** |
| W2 | caster/ability 指针有效性、attacker 必须为 Player | 31 组，caster=`actor-2`、ability=`StrongAttack3` | `wl.js`；`wl.test.js` 覆盖无 caster 的失败路径 | 31/31 | **R** |
| W3 | `base = mst + AttackScaling.bah(level)` → `bov` 入参 | 31/31 `bov_return`；`base=3.075`（见 `bov_scaling_inputs`） | `wl.js`；`bpl.gak/bah` 仅单测 | `bov` 的 `base`/`base_damage` 与记录一致 31/31；`bah` 由 `bov.scaling` 反推，未独立验证 | **R**（参数级） |
| W4 | `vm` 调用及 damageType 选择 | 31/31 `vm_return`；`mtb=0`；type=lightning | `wb` 单测 | 31/31 | **R**（记录值返回） |
| W5 | 首发 `vn.input = trunc(bov.result × vm.result)` | 31 组、41 轮均有 `vn_return` | `wl.js` 算术；`vn` 本体单测 | `vn.input 41/41` | **R** |
| W6 | `vn` 的 crit/forced 门控、`vn.result` 编排 | 41 轮；crit 28/13；`vn_return` 41 | `wc` 单测；`wl` 仅检查 `crit` | `crit 41/41`；`result` 由记录回填，非重算 | **R**（编排）；`wc` 公式**U** |
| W7 | `player_bpv` / `bpy` / `gcr` 调用与参数 | `player_bpv 41/41`、`bpy 41/41`、`gcr 34/34`（仅 direct） | `children` 单测；`bqa` 单测 | 调用/参数/门控通过 | **R**（记录值返回） |
| W8 | `msq`、`msv`、`vf`、`Random.Range(0.9f,1.1f)` 组合 | 31/31；`r` 由 amount 反推，`min 0.908616 / med 1.012637 / max 1.095042`，全部落在 `[0.9,1.1]` | `wl.js` 组装；随机源未记录 | 41/41 `r` 在范围内；实际随机抽样值不可见 | **R**（仅范围/公式一致性） |
| W9 | 最终 `Math.Round` 与 `amount/crit/damageType` | 41/41 | `wl.js`；`wl.test.js` | `amount 41/41`、`crit 41/41`、`damageType 41/41`、`bqa` 收到同值 41/41 | **R** |
| W10 | 多目标扇出（一 wl 多轮、多目标） | 8 组、18 轮（2 轮×6 组 + 3 轮×2 组） | `wl.js`；`wl.test.js` 未覆盖多目标扇出（本轮未见专门 test） | 31/31 组、41/41 轮通过 | **R**（样本已覆盖，但单测不完整） |
| W11 | `is_direct=false` 路径 | 7 组/7 轮；无 `gcr_return` | `wl.js`；`wl.test.js` 有 isDirect=false | 通过 | **R** |
| W12 | `bqa` 调用次数、返回值传给后续、`damage/hit` 参数 | 41 轮；`returned=false` 8 轮（hits 5/7/12/13/15/36/38/39）；`bqa` 收到同值 41/41 | `wl.js` 调用；**`bqa.js` 未接入回放** | 41/41；`bqa` 是桩 `ev.returned !== false` | **R（桩）**；bqa 本体**U** |
| W13 | `bqa` 后同步副作用顺序（`msj` → 死亡回调 → `va` → `bqf/wp/gdu` → `ged/ve`） | 归档无这些回调的观测值；只可从 `returned` 间接看 | `wl.test.js` 1 条顺序单测 | `replay-wl` 多数回调为 no-op/桩 | **U** |
| W14 | `can_crit=0`、`forced` 暴击分支 | 归档 `can_crit` 全 1，forced 相关全部默认 | `children.test.js` 的 `wc` 用例覆盖；`wl` 未给出 canCrit=0 的专门 test | 不回放 | **U** |
| W15 | `source_hit_fraction>0`（双精度连乘、必不暴击） | 归档全 0；`shfNonzeroRows=0` | `wl.test.js` 2 条（含 f32/f64 区别） | 不回放（且当前归档不会触发） | **U** |
| W16 | 非默认上下文/父 cast（`msp/msz/mta/msv/msw` 变化、`parent`、`vh/vf`） | 全归档单一默认值；`parent_hit_id` 全 null，无 parent 原始字段 | `children.test.js` 有 `vu/vq/vw` 等分片；无 `wl` 级实机 | 不回放 | **U** |
| W17 | Player 目标/荆棘第二发（`vj/fxd/bpu/baf/bpr/randomValue`） | 归档无 Player 目标（目标全为敌方）；无第二发；`returned` 无荆棘相关 | `wl.test.js` 仅“非 Player 目标不触发荆棘”1 条；正路径无实机/无完整单测 | `replay-wl` 遇到荆棘回调直接抛 `CheckFailure` | **-**（正路径无样本；负路径 U） |
| W18 | Enemy caster / 非 Player 攻击者 | 归档 attacker 仅 `actor-2`（Player）；无 Enemy 攻击 | `bqa.test.js` 有 Player.bqp 的敌人直击门控单测；`wl` 无 | `replay-wl` 断言 attacker 必须 Player，非 Player 归档会直接失败 | **U**（归档无样本） |
| W19 | 无 caster 时前置 `vh/bah`、不计算 `bov/vm`、`bpy` 前 NRE | 归档无 caster 失效样本 | `wl.test.js` 1 条 | 不回放 | **U** |
| W20 | `base_damage≠0`、`suppress_vfx≠0`、`move_stutter≠0` | 归档三者全 0/默认 | `base_damage` 仅 `children.bpl` 算术单测；`suppress/move_stutter` 本轮未见对应 wl 单测 | 不回放 | **-**（非默认分支无样本） |

**`wl` 层小结**：31/31 组、41/41 轮通过，覆盖了单/多目标、direct/non-direct、普通/暴击命中、`returned=false` 的编排。未覆盖（或只由单测覆盖）的分支是：SHF>0、canCrit=0/forced、无 caster、Player 目标/荆棘、Enemy caster、非默认上下文/父 cast、非零 base_damage/suppress/move_stutter。

## 4. children 22 导出覆盖矩阵

当前 `kernel/src/damage/children.js` 导出 22 个函数；`replay-wl.mjs` **没有调用其中任何一个**。`children.test.js` 有 46 条单测，全部为 **U**；归档返回值可供离线侧证但不能算 replay。

| 导出（新名；旧名） | 作用/所在链 | 归档实跑 | 归档可侧证的值 | 判定 |
|---|---|---|---:|---|---|
| `bas`（旧 `bad`） | 属性上限表 | — | 无直接上限读数；build 有基础属性但非 stat 上限表快照 | **U** |
| `bau`（旧 `baf`） | 属性钳制 | — | 无 stat 值采样 | **U** |
| `bpuIndex` | DamageType→StatType 映射 | — | 归档 damage type 仅 lightning/raw 70，无多类型 | **U** |
| `bqj`（旧 `bpu`） | 首发生命/伤害基值相关 | — | 无 stat 采样 | **U** |
| `bpg`（旧 `boq`） | stat5→f32 取整 | — | `bov.scaling=3.075`/vm 值，但无 stat5 原值 | **U** |
| `gbd`（旧 `fxd`） | 荆棘/反伤截断 | — | 无荆棘事件 | **U** |
| `gak`（旧 `fwk`） | 属性比例模式 | — | `bov` 结果但非独立重算 | **U** |
| `bpl`（旧 `bov`） | 攻击缩放 `gak*(BaseDamage + f32(base)*(bau3+trunc(bau20)))` | — | 31 条 `bov_return.scaling=3.075` 与 31 条 `bov.result`；`replay` 未调用 `bpl`，`bah` 由 `bov.scaling` 反推 | **U** |
| `vq`（旧 `vb`） | 暴击前置门/父 cast 门 | — | 无 `crit chance` 与 `Random.value`；仅见 crit 结果 28/13 | **U** |
| `vx`（旧 `vi`） | Player 类型转换 | — | 无 | **U** |
| `vy`（旧 `vj`） | Enemy 类型转换 | — | 无 | **U** |
| `vu`（旧 `vf`） | `msp/msz/mta` 相关门控 | — | `mta=1` 等默认上下文 31/31 | **U** |
| `vw`（旧 `vh`） | `mtc` 单例/ability book 门 | — | 无 `mtc` 观测 | **U** |
| `wf`（旧 `vq`） | 暴击倍率/基础值构造 | — | `vn_return` 41 条；`child-findings.md` 已有离线倍率分组（8.39/6.99/6.89 等），但未由内核重算 | **U** |
| `wb`（旧 `vm`） | 伤害类型乘区（`vm` 四值） | — | `vm_return 31` 条；值记录，非独立计算 | **U** |
| `ggy`（旧 `gcu`） | Player 标签×ability 叠乘基础 | — | 无 `pza/pyp` 状态快照 | **U** |
| `playerBpz`（旧 `bpz`） | Player 独占 bpz | — | `player_bpz_return 50` 条；其中 41 在 wl 内、9 在 `wl_seq=0`；无输入表快照 | **U** |
| `bqo`（旧 `bpz`） | Character/Player 分派 bpz | — | 同上；无实机重算 | **U** |
| `bqn`（旧 `bpy`） | 最终 bpy 因子 | — | `bpy_return 50` 条；无重算 | **U** |
| `bqg`（旧 `bpr`） | 暴击概率链 | — | 仅 crit 结果 28/13；无随机抽样 | **U** |
| `bpu`（旧 `bpf`） | Enemy 遭遇类型/ Boss 判断 | — | 目标有普通怪与 Boss（actor-34）；无 encounterType/attributes 字段，且未被 replay 调用 | **U** |
| `wc`（旧 `vn`） | 命中最终乘区（暴击/非暴击、forced） | — | `vn_return` 41 条（`result/input`）；`wl` 只检查 crit 结果 | **U** |

**结论**：children 层目前是 **0 个归档实跑、22 个仅单测**。`child-findings.md` 中已经做过离线反推的 `vm` 四值、`player_bpz`、`bpy`、`vn` 倍率、`bpv` 等，仍需接入 replay/校验工具才算实机覆盖；现有 `replay-wl` 不能用“31/31 通过”证明子函数。

## 5. bqa 入口/分支覆盖矩阵

`tests/bqa.test.js` 有 50 条单测，覆盖下文绝大多数分支；但 `replay-wl` 未调用 `bqa.js`，`tools/` 无 `replay-bqa`。因此本表除特别注明外均为 **U**（只有单测），且归档没有一次真实 `bqa` 执行。

| 编号 | bqa 分支 | 归档样本 | 内核/单测 | 实机回放 | 判定 |
|---|---|---|---|---|---:|---|
| B1 | `bqp` 按目标类型分派 Character / Player / Enemy | 目标为敌方 actor；无 Player/Character 受击；attacker=Player | `bqa.js`；`bqa.test.js` 分派用例 | 无（桩） | **U** |
| B2 | 入口 `dead` 直接 false、不触发回调 | 41 个 before HP 均 >0（最小 71975）；无已死目标样本 | 单测 1 条 | 无 | **U**（归档无该情形） |
| B3 | `bqb` 免伤（controller immune byte） | 8 个 `returned=false` 可能包含，但无原因字段；无法归因 | 单测 2 条 | 无 | **U**；原因不可判定 |
| B4 | 闪避：仅 isDirect、`bpi > Random.value`、`dodge<=0` 不抽随机、上限 0.85 | `can_dodge true 34 / false 7`；`returned=false` 的 8 条全部 `can_dodge=true`；无 `dodged`/随机值 | 单测 4 条 | 无 | **U**；无法确认 8 条是否闪避 |
| B5 | `blv` 易伤 ×1.3（`Round ToEven`） | 目标 `Vulnerable` 在 snapshots 出现 4 次（observations 3 次）；无 per-hit 基值前后对照 | 单测 2 条 | 无 | **U**（有状态现象，无因果） |
| B6 | `blu` 减伤写回 | 无 attributes/减伤读数 | 单测 1 条 | 无 | **U** |
| B7 | `bqt` 四项减伤（damage、rating、slice、flat；f64 顺序） | 无减伤属性/stat 快照；damage type 仅 lightning | 单测 8 条 | 无 | **U** |
| B8 | 伤害下限 `max(...,1)` / HP 下限 `max(0, HP-dmg)` | 33 次成功命中全部 after HP=0、`hp_delta=before HP`（全致死）；无普通扣血 | 单测 2 条 | 无 | **U**（只验证了归档结果端点） |
| B9 | `bma` 吸收（全吸收/部分/未吸收） | 无护盾/吸收状态样本 | 单测 4 条 | 无 | **U** |
| B10 | 致死流程、Player 免死、Enemy 关联角色已死（`bqq/bre`） | 33 次击杀；无 Player 受击、无关联角色/免死样本；无 `bre`/死亡回调观测 | 单测 7 条 | 无 | **U** |
| B11 | `Player.bqp` HP 变化事件（git/ocq/oct）、Enemy 直击 ocm | 无事件副作用字段；无 Enemy caster | 单测 4 条 | 无 | **U** |
| B12 | `Enemy.bqp` HP 比例回调、已死跳过 | 无比例回调观测 | 单测 3 条 | 无 | **U** |
| B13 | 受击动画、VFX、飘字、`hitFlash` 等表现层 | `suppress_vfx=0`；无表现层观测；observations flags 不含 hit outcome | 单测 6 条 | 无 | **U** |
| B14 | `is_direct=false` 路径（不读 dodge/动画门、仍关 flash/飘字） | 7 轮 non-direct 命中（returned 情况见 events） | 单测 1 条 | 无 | **U**（归档有输入，未回放 bqa） |
| B15 | `returned` 只有 false 三来源（dead/immune/dodge） | 8 条 false 结果存在；原因不可区分 | 单测覆盖各来源 | 无 | **U**（原因未知） |
| B16 | `wl → bqa` 串联（把真实 wl 输出喂给 bqa，并对 HP/returned/事件） | 41 条实机事件；但 `bqa` 在 replay 中为桩，未调用 `bqa.js` | **无集成单测/replay** | 无 | **-**（集成缺口，task-24） |
| B17 | 状态行为层（`blv/blu/bma` 的实际状态系统） | target/player 状态有列表但无行为解释；`attributes` 空 | 状态行为层尚未闭合（见 unresolved 台账 `U-012`/`U-021`） | 无 | **-** |
| B18 | Player 目标/荆棘第二发（`bqa`/`bpu`/`Player.bqv` 等） | 归档无 Player 目标 | `wl` 仅非 Player 目标负路径单测；无完整正路径 | 无 | **-**（归档与回放均缺） |
| B19 | Enemy caster / 非 Player 攻击者 | attacker 仅 actor-2 | Player.bqp 敌人直击门控有单测；无 Enemy 攻击样例 | 无 | **U** |

**bqa 层小结**：50 条单测把公式与大部分分支写得比较细，但**没有一条被实机归档回放**。特别不能从 41 条事件中推出：8 条 `returned=false` 的成因、普通（非致死）扣血、闪避/免疫/吸收分支、HP 比例回调、Player 受击与荆棘。`wl → bqa` 串联是 task-24 的直接工作。

## 6. 归档状态可用性与 observations 层

### 6.1 可用状态

- `manifest.build`：31 组同一构建；`hero=Sorcerer`、`level=70`；字段族 `bases(11) / pools(7) / flatPools(4) / percentPools(3) / pohEleBonus(0.25) / pohDisabled(false) / conversions(talents 5 + equipment 6) / save(15 keys) / meta / live`。`live` 有 `equipment(12) / inventory / storage / runes(6) / paragon(3) / talents(8) / abilities(14) / heroData / warnings`；`save` 含 `SelectedHero/Level/EquipmentSlots/InventorySlots/AllocatedTalents/ParagonStats/RuneSlots/LearnedAbilities/...`。`pools` 含 `pvh/pvl/pvv/pvx/pvi/pvm/pvw`（`pvi`、`pvw` 为空）。
- `build.live` 的装备/天赋/符文：装备 12 件、`SorcererSetRune3_1..6` 全 Lv6、天赋 8 项（`SorcererTalent10:8,18:6,27:1,38:1,39:8,4:4,40:1,42:8`）；无 `Mastery`、`DivineRing4`、`Hydra`、`HunterSetRune`、`SorcererSetRune1_Effect2`、`DamagePerActiveSummon`、`Multiplicative` 字样；`Slowed` 为 true。
- `snapshots`：82 行仅 `resource_snapshot`；每行 `readings` 两个角色（`target`、`active_player`），只有 `health`、`mana`、`statuses`（无 attributes、无 max）。statuses 完整字段为 `instance_id/definition_id/definition_runtime_type/name/category/remaining_seconds/total_duration_seconds/expires_at_wall_seconds/tick_timer_seconds/tick_base/tick_scale/stacks/stackable/max_stacks/tick_rate/applied_by_actor_id/instance_raw/behaviors`。
- 当前 `snapshots` 状态：target `StaticElectricity 11 / Vulnerable 4 / BossTenacity 1`；player `SorcererTalent40 50 / MageFlameAura 50 / SlaveAirWarlordBuff 50 / LegendaryPants3 77 / AncientReckoning 72 / LegendaryBelt3 14`（均为出现次数，不是独立命中数）。无 DOT/Burn/Poison 状态。
- 所有团队/来源/技能冻结在单一构建：**不能跨构建验证等级/装备/天赋对 children 取值的影响**；需要新样本或新构建归档。

### 6.2 `observations.jsonl` 实际字段与覆盖

字段（首行实测）：`contract, hit_id, archive_id, captured{game_time,wall_time,frame,qpc}, binding{kind,effect_instance_id,source_status_instance_id,parent_hit_id,parent_evidence}, result{amount,critical,is_dot,raw_damage_type,damage_type,returned}, source{archive_ref,runtime_kind,runtime_type,runtime_name,actor_id}, actors{attacker_id,caster_id,target_ids}, state{capture_point,linked_at,actors[]}, build{attacker_id,linked_at,snapshot_ref}, effect{...scaling_raw...}, evidence{native_operand_trace{...}}, completeness{status,missing[]}, seq`。

| 观测项 | 实测覆盖 | 判定 |
|---|---|---:|
| 41 条 hit 行、`hit_id` 顺序、`result` amount/target 与 41 条 damage 1:1 | 41/41；`result.amount` 与同 index event 一致 41/41 | 已覆盖 |
| `binding.kind` | `direct_effect 34 / unknown 7` | 部分；7 条旧二进制问题 |
| `binding.effect_instance_id` | 34 条有；7 条 null | 同上 |
| `binding.parent_hit_id` / `source_status_instance_id` | 全 41 null | 未覆盖（无 parent/DOT 绑定） |
| `state.capture_point` | `effect_call 41/41` | 已覆盖 |
| 目标状态行 | 31/41 行有 target state；10/41 只有 attacker | 部分；10 条缺失 |
| 目标/玩家 health、mana | observations 与 before snapshot：health 31/31、mana 31/31 一致 | 已覆盖（现有 31 行） |
| `attributes` | 0/41 非空；missing `attributes_not_collected_in_observation` 72 | 未覆盖 |
| health/mana max | max 非空 41（仅玩家），目标/部分角色 max 缺失；missing `max_resource_not_collected` 62 | 部分 |
| `is_elite` / encounter type | missing `encounter_type_not_collected` 41；`is_encounter_boss` 有字段 | 部分 |
| `observed_scaling` | 3.075×34 / 0.5×7；`effect.bov_scaling_inputs`、`scaling_raw`（含 attack_scaling_hex）存在 | 已覆盖，但只是 wl 入参缩放，不是完整 `bpl` 重算 |
| `can_crit` / `is_direct` / `damage_type` / `source` / `ability` | 41/41（can_crit 全 true、is_direct 34/7、source 全 `SorcererStrongAttack3`、damage_type lightning） | 已覆盖但样本单一 |
| `coverage.missing` 原因分布 | `max_resource_not_collected 62`、`attributes_not_collected_in_observation 72`、`encounter_type_not_collected 41`、`non_direct_wl_path_not_classified 7` | partial 41/41 |
| `evidence.native_operand_trace` | 每行带 wl_seq/qpc/thread/ctx_raw_numbers 等，能回指 41 条命中的 wl | 已覆盖 |
| 随机抽样 | 无 `Random.Range` / `Random.value` 字段 | 未覆盖（只能反推 r） |
| `result.returned` 原因 | 有 bool；无 dead/immune/dodge 原因 | 未覆盖 |

## 7. 逐项解释：两处旧版 observations 异常

### 7.1 7 条 `binding.kind=unknown`（非直伤，旧二进制）

`hit-8/wl65、hit-16/wl135、hit-17/wl143、hit-28/wl233、hit-29/wl241、hit-40/wl335、hit-41/wl343`：全部 `is_direct=false`、`observed_scaling=0.5`、`source=SorcererStrongAttack3`、`binding.kind=unknown`、`effect_instance_id=null`，missing 有 `non_direct_wl_path_not_classified`。

- 归档 mtime `2026-12-31T11:20:50+08:00`；Probe 提交 `678e278`（11:11:36）在其前，`b739770`（11:43:20）在其后。`git show b739770` 只改 `ObservationRecorder`/`ObservationBinding` 的绑定判定：旧逻辑 `hasDirectDraft = draft != null && !isDot && draft.IsDirect != 0`，非直伤 → unknown；当前 `HasBoundEffect = draft != null && !isDot`，`Kind` 对非直伤 draft 输出 `non_direct_effect`，并移除了 `non_direct_wl_path_not_classified`。
- **结论**：7 条是旧二进制产物，**代码层面已修，但尚无新采集实机验证**；不能把这 7 条归为当前 HEAD 的限制，也不能用当前归档作“新绑定已实机验证”的证据。

### 7.2 10 条目标状态缺失（不是 7 条 unknown 的同一问题）

`hit-2/wl5、hit-12/wl91、hit-21/wl173、hit-22/wl173、hit-24/wl194、hit-26/wl209、hit-31/wl253、hit-33/wl268、hit-35/wl283、hit-36/wl283`：均为多目标 wl 的非首目标轮次；`aggregate.actors` 只有 attacker，`actors.target_ids` 仍有目标，`capture_point=effect_call`，`missing` 未列 target actor，`rowsWithoutTargetStateButNotInMissing=10`。

- 读当前 HEAD `ObservationRecorder.cs:369-387`：`rolesByPointer` 恒先加入 `frame.Target`；随后只遍历 `draft.Actors`，并且 `if (!rolesByPointer.ContainsKey(frame.Target))` 的条件在 `rolesByPointer` 已含 target 时不会触发 → **若 `draft.Actors` 未含非首目标，当前 HEAD 仍可能漏掉该 target 且不记 missing**。`b739770` 未改这段采样逻辑。
- **结论**：这是需要 Probe 进一步核实/修复的观测缺口，不能靠 `b739770` 当作已修；新归档需验证多目标轮次是否每轮都有 target state。

## 8. 样本缺口清单（按优先级；含所需探针字段/采集条件）

> 这些缺口不是“归档没写对”，而是下一版实机采集与探针字段的设计输入。当前 `observations` 的 `completeness=partial` 已如实标注 attributes/max/encounter 缺失；但仅靠现有 partial 行不能闭合子函数/状态分支。

| 编号 | 缺口 | 影响 | 所需字段或采集条件 |
|---|---|---|---|
| G1 | **全部成功命中均为致死/过量**：33/33 `returned=true` 命中 after HP=0；target before HP 最小 71975；`hp_delta` 全等于 before HP | bqa 普通扣血、非致死返回、递减 HP 与死亡分离、Player 非免死路径均无法验证 | 采集低伤害/高 HP 目标：至少一组 `damage < HP`、一组 `damage ≈ HP`、一组 `damage > HP`；保留 `events.hp_delta`、before/after snapshot；建议补 `bqa` 返回值与 `overkill` 字段（当前 `overkill` 全 null） |
| G2 | **8/41 `returned=false` 原因不可判定**：全部 `can_dodge=true`、`hp_delta=0`、amount 仍计算；`overkill/dodged/blocked` 全 null；无随机/骰值 | 不能区分闪避、免伤、已死，也无法验证 bqa 返回 false 的三个来源 | bqa 入参+返回值+早退原因（dead/immune/dodge）；`Random.value`、`bpi`、dodge chance、`bqb` immune byte、实际 `can_dodge`；在 events/observations 增加 `returned_reason`，填实 `dodged/blocked/overkill`；采集同一目标“失败后成功”的对照（当前已有多组，但无原因） |
| G3 | **无 DOT**：41/41 `is_dot=false`；snapshots 无 Burn/Poison；`wl_seq=0` 18 条未绑定事件 | DOT tick、source status instance 绑定、DOT 的 bqa/伤害路径均无样本 | 采集周期性伤害/DoT（Burn/Poison）；需要 source 状态实例→wl 的 `parent_hit_id`/`source_status_instance_id`、snapshot 的 `tick_base/tick_scale/tick_rate/applied_by_actor_id`；当前两字段全 null |
| G4 | **无 `source_hit_fraction>0`**：31/31 `shf=0` | 反射/荆棘/转移类 SHF 双精度连乘与“必不暴击”分支无实机 | 采集带 SHF 的效果（反射/荆棘/分摊）；`wl_enter.source_hit_fraction` 已记录，需样本+`ctx_raw_numbers` 的 `msw/msz` 等；当前 wl 只有单测 |
| G5 | **无 Player 目标/荆棘第二发**：目标全为敌方 actor；wl `replay` 遇荆棘回调直接抛错 | bqa 第二发、Player 受击、荆棘/反伤链无实机 | 采集 Player 受击/荆棘场景；探针需要 `Player.bqp/Player.bpv2`、`bqa` 第二发标记、第二次命中 event/observation 与 `overkill`；回放工具需对应第二发记录（本任务不改工具，列为后续） |
| G6 | **无 Enemy caster/非 Player 攻击者**：attacker 仅 `actor-2` | 非 Player 出手分支、`Character.bpl`/非 Player 暴击链、Enemy 攻击受击门无实机 | 采集敌方攻击角色；需要 `attacker role/actor kind`、caster 运行类型、`bqa` 的 Player.bqp 敌人直击门控；现有 observations source 只记录 attacker actor |
| G7 | **伤害/技能单一**：damage_type 仅 lightning，ability 仅 `SorcererStrongAttack3`；无 Fire/Cold/Poison/Arcane/Physical | `bpuIndex` 映射、`bqt` 类型槽、`vm` 各类型、技能 tags/override 无法验证 | 采集至少每类伤害各一组、普通攻击+多个 Strong/Special；保留 `ability_runtime_name`、`binding.effect_instance_id`、`wm`/`effect` 的 `damage_type`、`AbilityData` tags |
| G8 | **wl 上下文全默认**：`msp=0/msz=0/mta=1/msv=1/msw=1/msq=1/mst=0/msu=0`、`base_damage=0`、`suppress_vfx=0`、`move_stutter=0`；`parent_hit_id` 全 null | `vu/vw/vq`、parent cast 门、forced crit、基础伤害非零、SHF 外的上下文分支无实机 | 采集不同施法上下文（msp/msz/mta/msv/msw 非默认、parent cast 非空、base_damage≠0、suppress/move_stutter）；需 `parent` 的 `msp/msv/msw/msz/mta/msg/msa` 快照与 `vh`（探针补记，见 `docs/requests/probe-readout-v2.md`） |
| G9 | **状态/原始属性不足**：`observations.attributes` 空 41/41、`health.max`/`mana.max` 缺失、无 `Character.stat()` 读数、目标 `is_elite`/encounterType 缺失；`snapshots` 只有 health/mana/statuses | 子函数（`bas/bau/bpg/bqj/gak/bpl/vq/wf/wb/ggy/playerBpz/bqn/wc/bqg/bpu`）无法从原始状态离线复算；bqa 的 `bqt` 减伤也无输入 | 每条 observation 补 `Character.stat(statId)` 采样（至少 stat2/3/4/5/14/20/22/23/39/60/64/65 等）、`maxHealth/maxMana`、`encounterType`、`is_elite`、目标/玩家全部状态；保留 `build` 引用；或另存 snapshot `attributes` |
| G10 | **新机制样本为 0**：build 无 Mastery/DivineRing4/Hydra/HunterSetRune/SorcererSetRune1_Effect2/DamagePerActiveSummon/Multiplicative；`Controll=false` | 新机制对子函数/命中链的影响无实机；不能宣称已对拍 | 采集带这些装备/符文/天赋的构建，并保留对应 `live.*` 名称/状态；observation 记录 `effect_ref`、ability override、source status instance；先由数据层确认所需构建项。**后续**：2027-01-02 归档 `20270102T065819215Z_Sorcerer-70` 已观测到 Mastery `pvy` 注入火 +0.05（`03-unresolved` U-035） |
| G11 | **随机抽样不可观测**：无 `Random.Range(0.9,1.1)`、`Random.value`、crit chance、dodge roll；`r` 只能从 amount 反推 | 不能验证 `wc`/`bqg`/bqa 闪避的随机门与概率，也无法判断 crit 随机 vs forced | 增记每轮 `Random.Range` 实抽值与 `Random.value` 实抽值（以及 `vq` 的 chance/forced 标志）；可让 replay 精确复算而非反推 r |
| G12 | **绑定/父子链不完整**：`parent_hit_id`、`source_status_instance_id` 全 null；`wl_seq=0` 18 条额外 `bpz/bpy` 记录未纳入任何 wl 组；observation 7 条 unknown（旧二进制） | 第二发/额外暴击副链、DOT/状态来源无法与主命中关联；旧归档多目标漏 target | 采集新版归档并在每条命中补 `parent_hit_id`、`source_status_instance_id`、wl 嵌套栈/effect instance id；核实多目标每轮 target state；保留 `wl_seq=0` 及额外 bpz/bpy 的来源说明 |
| G13 | **单一构建/角色/等级**：只有 Sorcerer-70、一套装备/天赋/符文；无旧档对比 | children 取值是否随等级/装备/天赋变化无法验证；`bas/bqj/...` 的缩放场景缺失 | 至少补 2 个构建（不同等级/装备/天赋/符文/职业）且保持同类技能；探针按现有 manifest live/字段采集即可；重点看 `player_bpv/player_bpz/bpy/vm/crit 倍率` |
| G14 | **状态因果关系不足**：Vulnerable 出现 4 次、StaticElectricity 11 次、BossTenacity 1 次，但无 `blv/blu/bma` 的逐次判定；状态语义部分推断 | 不能证明状态对伤害的影响，只能看到状态存在 | 观测中为每个状态记录 `behavior/stat modifier` 生效值或 bqa 的 `blv/blu/bma` 分支结果；补 before/after 对同一 hit 的状态前后差；见 `docs/requests/probe-readout-v2.md` 的状态/属性请求 |

## 9. 离线可做/必须依赖新探针的范围

### 9.1 现有归档可独立验证（仅离线侧证，不是 replay）

- `wl` 参数级：31 组 `wl_enter`、31 组 `bov/vm`、41 组 `vn/bpv/bpy`、34 组 `gcr` 的**输入输出存在性、顺序、参数一致性**；`replay-wl` 已验证到 R。
- 首发出手链的**记录一致性**：`bov.result`、`vm.result`、`vn.result`、`player_bpv`、`bpy`、`gcr`、`amount` 之间可做算术闭合/误差检查（`child-findings.md` 对旧档已有离线反推；本归档仍需按新值重算，不能直接引用旧档数字）。
- observations 的 `hit_id`/`result`/binding 可离线对齐 events；本轮实测：`result.amount` 与同 index event 41/41、health/mana 与 before snapshot 31/31、shf 全 0 等。

### 9.2 必须依赖新探针/新样本

- 22 个 children 的公式级实机回放（当前无一实机调用）：需要 G9（属性/上限）、G11（随机值）、G8（上下文）、G13（多构建），以及 `replay-children` 类工具把记录值替换为内核计算。
- bqa 普通扣血/非致死/闪避/免疫/吸收/Player 受击/荆棘/Enemy caster：需要 G1、G2、G5、G6、G7，加上 `wl → bqa` 串联。
- DOT/状态来源/第二发/额外 bpz-bpy：需要 G3、G12、G2。
- 新机制（G10）与跨构建（G13）：需要新构建归档，现有单一 Sorcerer-70 不能覆盖。

## 10. 给 task-24 的直接输入

1. 现有归档足够做 **`wl → bqa` 的有限串联**：41 条事件可回放 amount/crit/raw_damage_type/returned，并验证 `bqa` 收到的参数；33 条成功命中可验证 **HP 下限到 0** 与 `hp_delta=before HP`（全部过量，非普通扣血）。
2. 不能在本归档上验证：非致死扣血、8 条 false 的原因、闪避/免疫/吸收、Player 目标/荆棘、Player/Enemy HP 回调、普通击杀与免死分离；这些必须标为 `skipped/unsupported` 或 `unresolved`，不能计入通过。
3. 当前 `replay-wl` 的基线（31/31、41/41）必须保留；task-24 新增 `replay-bqa` 时不要改动 `bqa` 以外逻辑，且 `bqa` 对 `returned=false` 的结果不能伪造原因。

## 11. 复现

```text
node .audit/recon/coverage-audit.mjs
node tools/replay-wl.mjs
node --test tests/
```

- 原始审计脚本（不入库）：`.audit/recon/coverage-audit.mjs`、`.audit/recon/coverage-death-peek.mjs`。
- 中间输出：`.audit/recon/coverage-audit-output.json`（本次观测/事件/构建的逐项统计）。
- 归档路径与版本：见文首。原始 `observations.jsonl`/`snapshots.jsonl` 未复制进仓；报告中的数值均可由上述脚本从归档复算。
