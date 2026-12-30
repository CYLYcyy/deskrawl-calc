# wl 子函数层归档对拍可行性（task-8）

> 归档：`20261230T005441804Z_Sorcerer-70`（下称 **新**，schema `deskrawl-probe/0.3`，sha `A70FFE4A…`，native 28457 行、events 2668 行、snapshots 5332 行）与 `20261230T005322881Z_Sorcerer-70`（下称 **旧**，同 sha/同装备，native 9387 行、events 1132 行、snapshots 2260 行）。
> 说明：任务提到的 `20261229T232542399Z_Sorcerer-70` 在归档根下不存在（实有 9 个会话目录：`20261229T081434273Z`、`083454826Z`、`083521335Z`、`085423985Z`、`085607168Z`、`220505250Z`、`20261230T000547012Z`、`005322881Z`、`005441804Z`）；`000547012Z` 无 `native-operands.jsonl`。故子函数分析只对上述旧/新两份含 native 事件的归档执行。两份 sha 相同，差异是 live 状态/talent 而非补丁。
> 原始脚本：`.audit/recon/child-analyze.mjs`（全量、只读）；输出：`.audit/recon/child-analyze.out`。本文件数字均由该脚本从原始 jsonl 重新计算。

## 1. 样本与链签名

| | 旧 | 新 |
|---|---:|---:|
| `damage` 事件 / 非 DOT / DOT | 1130 / 1130 / 0 | 2666 / 2505 / 161 |
| `wl_enter` / `nonDot` 一一对应 | 1130 / 1130 | 2505 / 2505 |
| 暴击 / 非暴击 | 637 / 493 | 1399 / 1106 |
| direct / non-direct (`wl_enter.is_direct`) | 335 / 795 | 1098 / 1407 |
| `damage_type`：1 / 3 | 31 / 1099 | 620 / 1885 |
| `vn.crit == event.crit` | 0 失配 | 0 失配 |
| `bov_return` / `vm_return` / `vn_return` | 1130 / 1130 / 1130 | 3904 / 2505 / 2505 |
| `character_bpv` / `player_bpv` | 1130 / 1130 | 2666 / 2666 |
| `player_bpz` / `bpy` / `gcr` | 1136 / 1136 / 335 | 5304 / 5304 / 1098 |

- `ability_ptr → 来源`：`1C9D4C63C40` = `SorcererStrongAttack3`（新 2502、旧 1068），`1C9D4C5FA80` = `SorcererBasicAttack4`（新 3、旧 62）。`caster_ptr` 单值（`1CA0AE78800`），`primary_target_ptr` 单值（旧 `1CA0ACBB540`、新 `1CA15EA6A80`，对应 TrainingDummy）。`character_bpv`/`player_bpv` 比 `wl_enter` 多：161 条 DOT 也各有一对 bpv；旧 1136 bpz/bpy 中 6 条是 `wl_seq=0` 的预计算（前一 wl 的残留，不在任何 wl 链内）。
- **链顺序（100% 严格，零违例）**：
  - 非暴击 direct：`B1 → vm → vn → cbpv → pbpv → bpz → bpy → gcr`
  - 非暴击 non-direct：`B1 → vm → vn → cbpv → pbpv → bpz → bpy`
  - 新档暴击 direct：`B1 → vm → vn → cbpv → pbpv → bpz → bpy → gcr → (ZY)^k → B2`
  - 新档暴击 non-direct：`B1 → vm → vn → cbpv → pbpv → bpz → bpy → (ZY)^k → B2`
  - 旧档暴击与同方向非暴击相同（无额外 pair、无 B2）。
  - 计数：新 direct crit `k=1` 3 条、`k=2` 601 条；新 non-direct crit `k=1` 4 条、`k=2` 791 条；旧全部 `k=0`。其中 `B` 为 `bov_return`，`ZY` 为 `player_bpz_return → bpy_return`。
  - 全量顺序检查：首事件即 `wl_enter`；`B1 < vm < vn` 100%；`cbpv < pbpv < Z1 < Y1` 100%；`gcr` 总在 Y1 后 100%；新档额外 ZY 总在 G 后（direct）或 Y1 后（non-direct）；`B2` 总在最后。
- **gcr**：旧 335、新 1098 条，全部 `result=1.0`；`gcr` 出现 ⇔ `is_direct=1`，direct 无 gcr 0 条、non-direct 有 gcr 0 条。与暴击无关。

## 2. `vn`：暴击倍率分组与可解释性（对应任务 1a/2c）

- **非暴击**：`vn.result == vn.input`（double 精确，误差 0）旧 **493/493**、新 **1106/1106**（合计 1599/1599=100%）。非暴击倍率恒 1。
- **暴击** 共 2036 条，按 `ratio = vn.result / vn.input`（脚本另算 `m=ratio-1`）只出现 7 个精确值，且每组内 ratio 唯一、组间无重叠；`vn.result == input × (1 + m_group)`（m 为观测 f32 值）旧 **637/637**、新 **1399/1399**（100%，double 逐位一致）：

| 归档 | ability | before 含 MageFlameAura | m = ratio-1 | ratio | n |
|---|---|---|---:|---:|---:|
| 旧 | BasicAttack4 | 否 | 3.5299999713897705 | 4.529999971389771 | 19 |
| 旧 | BasicAttack4 | 是 | 4.930000305175781 | 5.930000305175781 | 18 |
| 旧 | StrongAttack3 | 否 | 5.029999732971191 | 6.029999732971191 | 333 |
| 旧 | StrongAttack3 | 是 | 6.430000305175781 | 7.430000305175781 | 267 |
| 新 | BasicAttack4 | 是 | 5.890000343322754 | 6.890000343322754 | 2 |
| 新 | StrongAttack3 | 否 | 5.989999771118164 | 6.989999771118164 | 790 |
| 新 | StrongAttack3 | 是 | 7.390000343322754 | 8.390000343322754 | 607 |

- **归属 100% 可由 `archive × ability × MageFlameAura(before) × Talent42` 分层解释**（2036/2036，无需 `crit` 以外的随机/目标状态）。旧/新数据完全符合：
  - `baseStat5 = f32(1.5 + pmu5) = 3.5299999713897705`（`build.bases.critDamage=1.5`，`build.pools.pmu["5"]=2.0299999713897705`）；
  - `MageFlameAura` 在 `before` 活跃时 `stat5 += 1.4`（SO：`Base 0.5 + PerLevel 0.1 × 9`，新/旧快照均见该状态）；
  - `StrongAttack3` 额外 `+1.5`（`gdq`，SO `LegendaryGloves3 / AbilityTagCritDamage / StrongAttack3 path 65698`），Basic 为 0；
  - 新档有 `SorcererTalent42:8` 时，两个能力（tag10）再 `+0.96`（`gcd` 候选，SO `Lightning Crit Damage Increase：AbilityModifier Tag10 Stat6 +0.12/pt × 8`）；旧档无 T42，故少 0.96。
- **精确公式吻合率（naive f32 求和）**：`m_cand = f32( f32(baseStat5 + aura×1.4) + strong×1.5 + T42×0.96 )` → 旧 **352/637**、新 **790/1399**（合计 1142/2036=56.1%），失配全部是 **aura 组**（4 组均观测值比候选高 1 个 f32 ULP，例如旧 Basic aura 观测 m=4.930000305175781 vs 候选 4.929999828338623）。无 aura 三组（3.53 / 5.03 / 5.99）逐位精确。说明：**分组因子归属可确认 100%**；aura 的 `stat5` 求和顺序/内部值或 `gcd` 加项顺序还差一个 ULP 级细节（P0-8/P1-1 可直接闭合）。在闭合前，回放应以每组观测 `m` 常量作为 `vn` 暴击倍率（对 `input` 逐位精确 100%）。
- 与 `damage_type`、direct、目标 Burn、`stat23/60` 等：在这 2036 条内未观察到额外影响；Basic/Strong 的差异已由 tag 项解释。

## 3. `vm`：四值与公式（对应任务 2c/2b）

脚本按 `(archive, damage_type, before 含 LegendaryBelt3)` 分组的观测值，各组内单值：

| 归档 | dt | Belt3 before | vm | n |
|---|---:|---|---:|---:|
| 旧 | 1 | 否 | 3.3049999475479126 | 29 |
| 旧 | 1 | 是 | 3.654999941587448 | 2 |
| 旧 | 3 | 否 | 3.896249920129776 | 969 |
| 旧 | 3 | 是 | 4.2462499141693115 | 130 |
| 新 | 1 | 否 | 3.4049999490380287 | 249 |
| 新 | 1 | 是 | 3.7549999430775642 | 371 |
| 新 | 3 | 否 | 4.396249890327454 | 773 |
| 新 | 3 | 是 | 4.746249884366989 | 1112 |

- **公式候选（double 精确 0 误差）**：旧 **1130/1130**、新 **2505/2505**（100%）：
  - `stat24 = pmu24 + pmy24`（旧 1.5，新 1.6000000014901161）
  - `stat26 = pmu26 + pmy26`（旧 1.6729999780654907，新 2.072999954223633）
  - `stat65 = pmu65 + pmy65`（两档均 0.8049999475479126）
  - `elem = dt==3 ? stat26 : stat24`
  - `vm = 1 + elem × (1 + [dt==3 ? pohEleBonus=0.25 : 0]) + stat65 + [Belt3 before ? f32(0.35)=0.3499999940395355 : 0]`
- 逐一解释：dt3 的 `1.25=1+pohEleBonus`；`LegendaryBelt3` 在 before 快照 100% 预测 `+0.3499999940395355`；无 Belt 与有 Belt 的差值全部为 0.3499999940395355。dt1 恰好是 `1+stat24+stat65`（不加 poh 元素增伤）。
- 因素归属：`vm` 在归档中可**反推 stat24/26/65 的组合**；不可见 `bpu` 内部 `gby(22)`、`baf28`、以及 `dt=2`（arcane）分支——本归档 nonDot 只有 dt=1/3（DOT 全是 dt1 fire）。`vm_return` 仅给最终 double，`vm → stat` 的拆分是候选公式吻合，非内部观测。`is_arcane/gby22` 需 P0-19。

## 4. `bpz / bpy / cbpv / pbpv / gcr`（对应任务 2b/2d）

- **`bpz`**：`maxMana = bases.maxMana(100) + pnk14(100) + pmy14(旧0/新20)` → 旧 200、新 220；`bpz = f32( clamp(mana/maxMana, 0, 1) × 0.5 )` 精确：旧 **1130/1130**、新 **2505/2505**（100%，误差 0）。`mana` 取 before 快照 `active_player.mana`（旧 177 等，新 189/209/…）；旧 4 组隐含分母一律 200.000，新一律 220.000。故 `bpz` 的 `gby(2)` 可完全由快照 mana + build pool 算出；`pmy14=20` 使新档法力上限 +20。
- **`bpy`**：`bpy = 1 + tagStat + bpz`（double）精确：旧 **1130/1130**、新 **2505/2505**（100%，误差 0）：
  - StrongAttack3（tag1）：`tagStat = stat34 = pmu34 = 1.5200000554323196`（旧/新相同）；
  - BasicAttack4（tag0）：旧 `tagStat=0`，新 `tagStat=f32(0.4)=0.4000000059604645`（3 条 Basic 均处于 `SorcererTalent40`+`MageFlameAura` before 活跃时）；`stat33` 不在 manifest 的 pools 里，0.4 是动态状态贡献（SO `SorcererTalent40` `+0.4`），非 `pmy` 表项，故是经验归属；
  - `blh` 在本归档所有样本上等价于 1（未观测到额外乘数）；`wd0/1/2` 条件无法从归档拆分，需 P0-12/P0-13。
- **`character_bpv`**：全量常量。旧 `10.81439995765686`（n=1130），新 `11.114399939775467`（n=2505，含 161 DOT）。与 `1 + stat29 + stat30 + stat32` 精确相等（stat29=4.3471999168396，stat30=3.5971999168395996，stat32=旧1.8700001239776611/新2.170000105? 实为 `pmu32 1.8700001239776611 + pmy32 0.29999998211860657`，新档合计 2.1700001060962677 不直接打印；脚本以 `1+stat29+stat30+stat32` 与观测逐位比较，旧/新均一致）。目标 HP/谓词/Burn 均未改变 cbpv（Burn 组 cbpv 同值）。
- **`player_bpv`**：全量由 `cbpv × 1.6` 与 target Burn 决定：
  - 公式：`pbpv = ( cbpv + [target before 含 Burn ? f32(0.96) : 0] ) × f32(1.6)`，`f32(1.6)=1.600000023841858`，`f32(0.96)=0.9599999785423279`。
  - 旧 **1130/1130**（全 Burn=false，值 `17.303040190086364`）；新 **2505/2505**（100%，误差 0）：Burn=false 14 条 → `17.78304016862869`；Burn=true 2491 条 → `19.3190401571846`。
  - 0.96 与 `SorcererTalent10:8`（“Increase Damage On Burning” 0.12/pt×8）吻合，Burn=true 时 +0.96；1.6 是 `Player.bpv` 首段/末段的固定乘数，来源未在归档出现（SO/探针未见），标为候选/需 P0-15 闭合。`cbpv`/`pbpv` 与 `Burn` 的 100% 分离是归档可确认事实。
- **`gcr`**：如 §1，`1.0` 常量且仅 direct 出现；`por` 内部、half_angle/bonus 不可见（P0-17）。

## 5. 额外 `bov(0.3) + bpz/bpy` 对与 B2（对应任务 2e/4）

新档共 **2791** 个额外 `bpz/bpy` pair（旧 0；新 noncrit 0）；其 `bpz/bpy` 值与同 wl 的 own pair **逐位相同 2791/2791**。新档 `B2`（同 wl 第二个 `bov_return`，`scaling=0.3`）共 **1399** 条 = 新档全部暴击；旧暴击 0 条 B2，非暴击 0 条。B2 没有对应的第二条 `damage` 事件（nonDot 2505 = wl 2505；另 161 条 `source-5/Burn`、`dt=fire`、非暴击 DOT，amount 319559..539375，42 个不同值，见 §7）。

| 归档 | crit | burnBefore | burnAfter | extras = bpz−1 | B2 | n |
|---|---:|---:|---:|---:|---:|---:|
| 旧 | 0 | 0 | 否 | 0 | 0 | 493 |
| 旧 | 1 | 0 | 否 | 0 | 0 | 637 |
| 新 | 0 | 0 | 否 | 0 | 0 | 7 |
| 新 | 0 | 1 | 是 | 0 | 0 | 1099 |
| 新 | 1 | 0 | 否 | 1 | 1 | 7 |
| 新 | 1 | 1 | 是 | 2 | 1 | 1392 |

- 分层结论（全量）：**B2 只随“新档 & crit”出现**（1399/1399，与 Burn 状态无关、与 direct 无关）；**额外 pair 数随“新档 & crit & target before Burn”出现**：Burn 之前 1 对、Burn 之后 2 对。7 条首暴击 before 无 Burn、after 快照仍无 Burn，但已有 1 对 extra + B2；随后命中才有 Burn。与 `SorcererTalent5:1`（SO：暴击施放 Burn）与 `SorcererTalent10:8`（对燃烧目标增伤）只在**新档**出现的证据一致；旧档同 sha/同装备但无 T5/T10、无 Burn、无 extra/B2。
- 归属判断（证据边界）：**不能从本归档唯一证明** 哪一个状态/天赋/装备字节触发每个额外 pair 与 B2；只能确认它们不在 `wl` 首发闭式里（与 `docs/specs/damage-effect-wl.md` §8 一致），是命中后/暴击触发的旁路计算。`bov(0,0.3)` 与 Burn 的 `DamagePerTick=0.3` 数值一致是强线索，但 B2 在 before 无 Burn 时也出现，说明不能简单等同“B2 = 当前 Burn tick”；其触发链需 P0-20/21/22（bqa 入参/返回、状态施加、`va` 回调门）和 P0-3/P0-4（随机抽样）+状态钩子定位。
- B2 与 B1 同隐藏 W 的数值检验：`B1 = floor(W×s1)`、`B2 = floor(Wf32(0.3))`（两发均截断）。由 B1 反推 W 区间与由 B2 反推 W(0.3) 区间，**1399/1399 全重叠**；`floor(B1×0.3/s1)==B2` 1347 条、`ceil` 101 条、其他 0。说明 B2 与 B1 共用同一个未记录的 W（bov 内部 `fwk/stat20/stat3` 等），B2 不是由 B1 独立随机抽取。B2 的 `scaling=0.3` 独立于 `mst`（所有 mst=0）。
- 时间/顺序识别：B2 总是该 `wl_seq` 链最后一个事件，extra pair 紧随 G/Y1 之后、B2 之前；事件 `call_id` 仍归属该 wl 的 damage 事件（无第二个 damage）；用时序/`seq` 可稳定识别。`wl_seq` 单槽在样本中未造成错配（native 中 noncrit 的预计算事件为 `wl_seq=0`，不在组内），但存在 6 条 `wl_seq=0` 的 bpz/bpy 及嵌套风险（P0-23）。

## 6. 原始状态、`wl_enter` 字段与可反推边界（对应任务 3/4）

- **`wl_enter` 字段分布（旧/新全量相同部分）**：`can_crit=1`；`base_damage=0`、`source_hit_fraction=0`、`move_stutter=0`；`msp=0`、`msq=1`、`msr=0`、`mst=0`、`msu=0`、`msv=1`、`msw=1`、`msz=0`、`mta=1`、`mtb=0`（全部 100%）。差异：`is_direct` 旧 335/795，新 1098/1407；`suppress_vfx` 旧 0 全量，新 1886 个 0 / 619 个 1；`damage_type` 旧 31 dt1/1099 dt3，新 620 dt1/1885 dt3。
- **`bov.scaling` 与 `mst`**：`mst` 在 3635 个 wl 中恒 0，**与 scaling 无任何可见关系**。scaling 由能力/上下文/`attack_scaling_hex` 决定（`mst=0` 非唯一输入）：
  - 旧：Strong non-direct 0.5（795）、Strong direct 3.075（273）、Basic direct 0.875（31）、Basic direct 0.78（31）；
  - 新：Strong non-direct 0.5（1407）、Strong direct 3.075（477）、Strong direct 9（618）、Basic direct 0.875（1）、Basic direct 0.78（1）、Basic direct 9（1）；B2 全部 0.3（1399）。
  - `attack_scaling_hex` 旧 4 种、新 9 种，与 `(ability, scaling 列表)` 确定性对应；同一 hex 可同时带 `0.5/0.3`、`9/0.3`、`3.075/0.3`，说明 hex 不是直接单值 scaling，解码或 parent 选择需 P0-1/P0-18/P1-6。`bov.scaling` 的 0.5/3.075/9/0.875/0.78/0.3 六档均被归档观测，但**无法仅凭 `wl_enter.mst` 推出**。
- **`snapshots`/`readings` 可读字段**：`resource_snapshot` 键 `schema_version, kind, snapshot_id, call_id, stage, t, t_wall, frame, readings, warnings`；`readings` 仅含 `actor_id, role, health, mana, statuses`；每次只有 `target` 与 `active_player` 两个角色（不包含其他角色），target 的 `mana=null`、health 可能为 null；`statuses` 条目键共 18 个：`instance_id, definition_id, definition_runtime_type, name, category, remaining_seconds, total_duration_seconds, expires_at_wall_seconds, tick_timer_seconds, tick_base, tick_scale, stacks, stackable, max_stacks, tick_rate, applied_by_actor_id, instance_raw, behaviors`。**没有** maxMana、属性面板、stat5/stat24/26/32/34 等数值；这些只能通过 `manifest.build` 的 bases/pools 与状态名间接得到。
- **状态可见性**：before target 旧 `BossTenacity` 1130；新 `BossTenacity` 2505、`Burn` 2491。before active_player 旧 `MageFlameAura` 462、`AncientReckoning` 1128、`LegendaryPants3` 987、`LegendaryBelt3` 132；新 `SorcererTalent40` 964、`MageFlameAura` 963、`AncientReckoning` 2504、`LegendaryPants3` 2491、`LegendaryBelt3` 1483。状态快照只在命中边界，Burn 首次施加发生在 after 快照之后（7 条首暴击 after 仍无 Burn）。
- **仅凭归档能从原始状态算出到哪一步**：
  - **可独立复算/反推**：`vn` 非暴击（=input）与暴击组 `m`（7 组，需用观测组常量或解决 aura 1 ULP）；`vm` 全量（stat24/26/65 由 pools 可得，Belt3 状态可得）；`bpz`（mana 快照 + maxMana 表项）；`bpy`（`bpz` + stat34/动态 stat33）；`cbpv`（stat29/30/32）；`pbpv`（cbpv + Burn + 0.96 + 1.6）；`gcr`（direct 常量 1）；链结构、额外 pair 与 B2 的识别/数值一致性。
  - **算不出/需新探针**：`bov` 内部 `fwk/fvh/stat20/stat3`（`bov_result` 仅给结果）及 scaling 选择；`mst=0` 之外 parent 的 `msp/msv/msw/msz/mta/msg/msa`；`vf` 未记录（`mta=1`/`msp=0` 但无法从归档分离其贡献）；`Random.Range(0.9,1.1)` 抽样值（`amount/(vn×pbpv×bpy×gcr)` 只给区间 0.900169..1.099878，旧 0.900325..1.099834，中位 ~1.00，无法逐击精确值）；`Random.value`（暴击判定概率）；`bpr/bli/bps`；`vq/gdq/gcd` 的内部拆分（只能由 m 常量和状态间接分解）；`gby22`/`baf28`/arcane；`gby` 各表项；`blh/wd0..2`；`gcr` 的 `por`；`bqa` 入参/返回；触发额外 pair/B2 的回调/状态门；`msj/va/ve/ged/gdu`。

## 7. 旧档 vs 新档差异（对应任务 5）

两档同 `sha256 A70FFE4A…`、12 件装备名称相同；差异集中在 `manifest.build.live.talents` 与 `build.pools`，以及新档出现了 Burn/额外对：

| 观察量 | 旧 | 新 | 解释 |
|---|---|---|---|
| `live.talents` | `[]` | 8 项：T10:8、T15:1、T18:6、T39:8、T4:4、T40:1、T42:8、T5:1 | 旧档没有 T5/T10/T42/T40 等；新档有 |
| `pools.pmy` | `{47:8.4}` | `{2:50,14:20,24:.1,26:.4,32:.3,47:14.4,54:.24}` | stat24/26/32/14 等直接反映在 vm/bpz/cbpv |
| `pools.pmz` | `{}` | `{9:.08}` | 未在本次可见子函数中用到 |
| maxMana（bpz 分母） | 200 | 220 | `base100 + pnk14(100) + pmy14` |
| `vm` dt1/direct 差值 | 基准 | +0.1 | `pmy24=.1`；dt3 差 +0.5 = `.4×1.25`（`pmy26`） |
| `cbpv` | 10.81439995765686 | 11.114399939775467 | `pmy32=.3` |
| `vn` crit 非 aura 档 | Basic 3.53 / Strong 5.03 | Strong 5.99 / (Basic 无) | 新档 +0.96 T42；Strong +1.5 旧/新同 |
| `vn` crit aura 档 | 4.93 / 6.43 | Basic 5.89 / Strong 7.39 | 同 +0.96 T42 |
| Basic `bpy` tag | 0 | 0.4（且 T40/MageFlameAura 活跃） | T40 动态 stat33（SO 0.4），非 pools 表项 |
| `player_bpv` | 17.303040190086364（无 Burn） | 17.78304016862869（无 Burn 14）/ 19.3190401571846（Burn 2491） | T10/Burn `.96` 与 `1.6` 乘数 |
| Burn / DOT | 无 Burn、0 DOT | 2491 before 有 Burn；161 DOT（source-5） | 新档 T5 相关；old 无 |
| crit 额外 pair / B2 | 0 / 0 | 1399 暴击全有 B2，额外 1–2 对 | 新档 crit 触发链 |
- 旧档 `live.talents=[]` 可能是采集时的状态差异而非补丁差异（sha 相同）；只能如实记录，不能把差异归为补丁。
- `pmy47` 旧 8.4 / 新 14.4、`pmy2/54` 新增在本任务可见子函数输出中没有被使用；不纳入结论。

## 8. 归档可确认的验收范围 vs 必须新探针的清单

**现有归档可独立校验（建议直接进回归）**
1. 链顺序与数量：`wl_enter→bov1→vm→vn→cbpv→pbpv→bpz→bpy→[gcr]`；crit 额外 ZY 与 B2 的识别；`gcr iff direct`；`vn.crit==event.crit`；`nonDot` 一一对应；旧/新全量通过率 100%。
2. `vn`：非暴击 `result==input` 100%；暴击 7 组 `m` + `result=input*(1+m)` 100%；分组归属 100%。
3. `vm`：8 组值 + 公式 100%。
4. `bpz`/`bpy`/`cbpv`/`pbpv`：公式 100%；`pbpv` 的 Burn 门与常量 100%。
5. 额外 pair 值恒等 own pair 100%；B2 区间同 W 100%；`B2` scaling=0.3 与 crit 门 100%。
6. `amount/(vn×pbpv×bpy×gcr)` 全量落在 `[0.9,1.1]`：旧 1130/1130、新 2505/2505；这是随机乘区 `Random.Range∈[0.9,1.1]` 的范围验证，但不是逐击精确复算。

**必须依赖新探针（归档无法唯一闭合，按优先级）**
- P0 首位：`Random.Range` 抽样值（逐击 amount）、`wl` parent 快照（`msp/msv/msw/msz/mta/msg/msa`）、`c.vh`/`c.mtc/gbh`（scaling）、`bpr/bli/bps`（暴击判定）、`vq/gdq/gcd`（vn 精确）、`bov` 内部 `fwk/stat20/3/fvh`（B1/B2 同 W 与 scaling）、`vm` 内部 `bpu/gby22/baf28`（arcane）、`bpy` 的 `blh/wd`、`bpz` 内部表项、`bpv` 的逐项（1.6/0.96/表命中）、`gcr` 的 `por`、`bqa` 入参/返回与回调门、`wl_seq` 嵌套栈。
- 额外 `bov(0,0.3)+bpz/bpy` 的触发归属：需要 `bqa`/状态施加/`va`/`ged`/`gdu` 调用门与 `Random.value` 以及 `Character.bpy/bpz` 入口参数（见请求 P0-20/21/22）。
- 荆棘路径（`fxd/bpu/Player.bpv2/bqa2`）在本次归档中无样本（无荆棘伤害事件），整套 P0-20 仍需新探针数据。

## 9. 异常与限制

- 旧档 6 条 `wl_seq=0` 的 `player_bpz/bpy` 预计算事件（`ability 1C9D4C5F380`，bpz .5/bpy1.5 等）不属于任何 wl 链；按时序分组时会落入前一条事件空白，脚本已排除 `wl_seq=0`。说明 `wl_seq` 单槽会漏记 wl 外的子函数事件。
- 旧档 `native` 中 bpz/bpy 各 1136，但 `wl_enter` 1130：多出 6 条即上述预计算；新档 bpz/bpy 5304 = 2505 own + 2791 extra，恰好全部在 `wl_seq` 链内。
- `damage` 事件中 `hp_delta/overkill/dodged/blocked` 均为 null（`target_health_unavailable`），不能从事件核验命中结果；`raw_d` 等与子函数无关。
- 新档 161 条 DOT 的 `bpv` 成对出现但没有 `wl_enter`/`bov/vm/vn`；不能把它们当成 wl 首发，也不能用于校验首发公式。
- 两档 `wl_enter.targets_ptr` 为单一目标指针，未见多目标 wl（`primary_target_ptr` 均单值；`msq=1`）；多目标 fan-out 在本样本集不存在，不能给出多目标结论。
- `thread` 未在本次统计中分线程（旧/新均为单线程 sample? 需源码确认）；`wl_seq` 单槽嵌套风险仅由 6 条 orphan 事件间接体现，不能量化。
- 所有“公式候选精确 100%”是候选与该归档的数值一致，不等于内部逐操作数已观测；内部 `gby/gcd/gdq` 拆分、1.6/0.96 来源、aura 1 ULP 仍需 P0/P1 探针。
- 任务提到的补丁归档 `20261229T232542399Z_Sorcerer-70` 未在归档根出现；若该目录后续落盘，需重跑 `.audit/recon/child-analyze.mjs` 并核对 `game.assembly_sha256`。
