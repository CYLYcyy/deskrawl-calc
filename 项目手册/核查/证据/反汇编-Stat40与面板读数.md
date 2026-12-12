# 反汇编：Stat40（对易伤目标伤害）与面板读数（G-13，2026-12-12）

> 结论页。原始报告 `C:/Code/Deskrawl-Reverse/.audit/rev-stat40.md`（182 行）。
> 落点：01 §2「读这张表的四条纪律」→ 现五条（第 4/5 条）、`truth/claims.json` 的 `G13`、§14.5（删属性行）。

## 1. 结论

- **Stat40 的 base 是 0.0**，不是 1.0。`Character.boi` RVA **0x696A20**：`0x180696A29 lea eax,[rdx-3]; cmp eax,0xb; ja 0x180696AE5` → switch 只覆盖 StatType 3–14；`0x180696AE5 cmp edx,0x16` 只补 stat 22；其余 `0x180696AF9 xorps xmm0,xmm0` 返回 0。stat 40 落在这里；`Player.boi` 0x554910 只特化 0/1/2/11/12/13，40 仍回基类 0。
- **cap 是 +∞**：`bj.bad` RVA **0x4B81C0**，`0x1804B81F5 cmp ecx,0x40; jne` → 0x1804B821B 取 `[0x18373CD50]`。所以既无上限也无下界守卫（全链无 `max(0)`）。
- **进池方式 = 同池相加**：`Character.bpv` RVA **0x698080**，初值 `1.0`（`0x1806980FC`），stat40 是第 10 个加项（`0x18069859F edx=0x28` → `0x1806985C7 addsd`），门控读**目标**状态缓存 `[target+0x130]+0x68`；读的值是**攻击者**的 stat 40。
- **`SorcererTalent38` 的 1.50 = +150%**：Desc 模板「对[易伤]敌人的伤害 +{damage}」+ `Token.Format="0%"`，tooltip 走 `ku.fol` 0x18053A8E0 → `Single.ToString` 0x181B91FC0（.NET 自己 ×100），全链没有 `(v-1)`、没有 `/100`、没有整数截断。它是 `Capstone60`（`LevelRequirement=60`、`MaxPoints=1`、`IsLockedInDemo=true`）。
- **收益写法**：`(1 + 1.5 + Σ其它)/(1 + Σ其它)`；只有 Σ其它 = 0 时才等于 ×2.5。**「1.3×2.5」是错的**——把同池相加误当成独立乘区。

## 2. 「面板 0%」是怎么来的

两条格式化链路互不相干，且都不会把 1.5 变成 0：

| 链路 | 方法 | RVA | 行为 |
|---|---|---|---|
| 属性面板格式化 | `CharacterStatsUI.gqz` | 0x5A17E0 | Percent → ×100.0（`0x18373C9E8`）→ Math.Round → `cvttsd2si` |
| 属性面板取行 | `CharacterStatsUI.gqy` | 0x5A1550 | 取名 → 取值 → `bj.baf`(min,cap) → 取 cap → `comisd; setb`：**未触顶直接返回「只有名字、没有数字」** |
| 天赋 tooltip 取值 | `LeveledFloat.bah` | 0x4B83F0 | `Base + PerLevel×max(0,level−1)`（`0x1804B841A/0x1804B8439` 解模糊值，`0x1804B845B addss`） |
| 天赋 tooltip 格式化 | `p.xa` → `ku.fol` | 0x4A3A60 / 0x18053A8E0 | 可选 Floor + `Single.ToString(format)` |

stat40 的 cap 是 +∞ ⇒ 属性面板**永远只打印名字**；而按当期值渲染的行在天赋未生效时值就是 0 ⇒ 看起来像「0%」。1.5 在 tooltip 里只能出「150%」或未注册时的 `{damage}`。

## 3. 被推翻的旧说法

| 旧说法 | 现状 |
|---|---|
| Stat40 所在池「初值 1.0，返回 1+Σ」 | 1.0 是 `bpv` 的乘区累加器初值，**不是 stat 的值**；stat base 是 0.0 |
| stat40 在 `bpv` 的「Slot 15」 | 0x698080 是方法**起点**，stat40 真正取用点在 `0x18069859F` |
| 面板 `gqy` 会打印「名字 + 值×100」 | 只在触顶时打印 cap×100；stat40 永不触顶 |
| 「1.50 被显示成 0%」= 格式化事故 | 不存在这种格式化；0% 是当期值为 0 |
| 天赋收益 = `1.3 × 2.5` | 同池相加，不是独立乘区 |
| 附录D「面板 stat40 显示 455.6%」 | 与 `gqy` 的「触顶才出数」冲突，标记待复核，不作口径依据 |

## 4. 仍不可解（都不影响数值）

1. 到底哪个控件打印了那个「0%」：需截图 + 控件名对拍（本轮只证明不可能是 stat40 的格式化）。
2. `[target+0x130]+0x68` 是否就是「易伤」标志：语义靠 stat 名与门控反推；相邻 `+0x6C/+0x6D/+0x6E` 分别门控 45/46/63。
3. 天赋 `StatModifiers` → 状态容器的应用点未钉死（`LeveledStatModifier.baj` 0x4B84F0 零 E8 调用者；候选 `Player.fvt/fvu`、`fxi/fxk`、`TransientCharacter.bmv/bmy`）。

## 5. 可复现预测（实机对拍用）

学到 `SorcererTalent38` 后，任何按**当期值**渲染的行应变成 150%；tooltip 描述始终是 +150%。若学满后按当期值渲染的行仍是 0%，说明这条 Flat 修正没进状态容器（属真 BUG，不是显示问题）——这是唯一剩下的分叉。
