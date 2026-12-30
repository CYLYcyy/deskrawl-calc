# Character.bqa 受击入口规格（Character / Player / Enemy）

> 状态：第一版（2026-12-30）。范围：受击入口 `bqa` 及其直接虚调用/子函数、与 `DamageEffect.wl` 的交接边界；不含 `blg/blf/bll` 内部逐状态行为明细（另属状态层）、不含 DOT/状态施加内部。
> 真源：`C:\Code\DeskrawlProbe\docs\research\FORWARD-DAMAGE.md` §4/§14/§15；`C:\Code\Deskrawl-Reverse\data\schema\dump.cs`；`C:\Code\Deskrawl-Reverse\data\GameAssembly.dll`（SHA-256 `a70ffe4a9888a720df9f9ff3f0d3efefaf07a734a5600b2c561686253ffa926f`，与 `docs/specs/damage-effect-wl.md` 同一二进制；本规格 RVA 以该二进制为准）。
> 反汇编清单（只读，可复现）：`.audit/spec-bqa/*.asm`（`_dis.py` 生成；主入口见 `Character__bqa.asm`、`Player__bqa.asm`、`Enemy__bqa.asm`、`bqe/bqd/bqr/bqb/bqc/bqm/bqs/bqt/bqu.asm`、`Character` 各槽）。
> 记号：【实】=静态指令闭合；【推】=由指令/字段/调用形态推断，未单列函数体；【未】=未闭合。数值类型按指令区分 f32（`ss` 指令）与 f64（`sd` 指令）。

---

## 1. 入口、签名与调用契约

### 1.1 转发器与实现

| 符号 | RVA | 角色 |
|---|---|---|
| 共享转发器 | `0xea80` | `wl`/DOT/引爆等经它调 `vtable[+0x258]`（bqa 槽 = `0x138 + 18*0x10`，MethodInfo `+0x8`）；参数重排为 `(this, damage, crit, dt, level, isDirect, caster, ability, suppress)`。DOT tick `bbr` @`0x4bb400`、引爆 `bbs` @`0x4bb7f0` 均经此转发器（U-022；本规格不展开 DOT） |
| `Character.bqa` | `0x698760` | 基类完整主流程（`dump.cs:379343`） |
| `Player.bqa` | `0x56c0a0` | 覆写：非虚调用 `Character.bqa` 全透传，随后玩家侧血量变化派发与敌人直击事件 |
| `Enemy.bqa` | `0x7de8d0` | 覆写：非虚调用 `Character.bqa` 全透传，随后非死亡时上报 HP 比例回调 |

vtable 槽（基类 0x138 起，`+slot*0x10`）：`bqa`=slot18→`+0x258`（`bqb`=19→`+0x268`、`bqc`=20→`+0x278`、`bqm`=23→`+0x2a8`、`bqp`=25→`+0x2c8`、`bqr`=27→`+0x2e8`、`bqs`=28→`+0x2f8`、`bqt`=29→`+0x308`、`bqu`=30→`+0x318`、`boh`=10→`+0x1d8`（属性读取，MethodInfo `+0x1e0`）。【实】

### 1.2 参数（`dump.cs:379343` 声明转写）

```csharp
public virtual bool bqa(
    long damage,                       // a: 已由 wl 舍入的伤害整数；bqa 内可被 blg/blf/bqe/bll 改写
    bool crit,                         // b: 是否暴击；只透传给 bqr 飘字与 bqc（不改伤害）
    DamageType damageType,             // c: int32 枚举（0=Physical,…,见 §2.6）
    int level,                         // d: 等级；只在 bqe→bqd 使用
    bool isDirect,                     // e: 直击（来自 wl 的 E.IsDirect）；控制闪避、受击动画、VFX、Player 侧事件
    Character caster,                  // f: 施法者（可为 null；决定 blg 与 Player 事件）
    ScriptableObject ability,          // g: 能力对象（可为 null；只用于 VFX 门 bqm 与死亡日志 bqc）
    bool suppressTargetHitVfx)         // h: 来自 E.SuppressTargetHitVFX；只用于 VFX 门
```

- 寄存器/栈位（`Character.bqa`）：`rcx=this`、`rdx=damage`、`r8b=crit`、`r9d=dt`；栈 `d=level@[rsp+0xb0]`、`e=isDirect@[rsp+0xb8]`、`f=caster@[rsp+0xc0]`、`g=ability@[rsp+0xc8]`、`h=suppress@[rsp+0xd0]`（序言 `mov [rsp+0x18],r8b` 在压栈前写入 home 槽，后续以 `[rsp+0xa0]` 读 `crit`）。【实】
- `Player.bqa`/`Enemy.bqa` 均先按 Win64/IL2CPP 约定把 9 个入参原样重排后 `call 0x698760`（Player `0x56c164`、Enemy `0x7de965`）；`h` 在两者中均由栈上 `[rsp+0xa0]` 透传（Player 强制 `[rsp+0x48]=0` 的是多余尾部槽，非 `h`）。【实】

### 1.3 返回值 `success` 语义

| 结果 | 返回 | 证据 |
|---|---|---|
| 目标已死（`[+0x128]!=0`） | `false` | `0x6987f6 → 0x698e49` |
| `bpm()` 判免伤/免疫 | `false` | `0x698810 → 0x698dff` |
| 闪避成功（仅 `isDirect`） | `false` | `0x698840..0x69889x → 0x698be8` |
| 命中流程走完（含被 `bll` 全吸收、`bqb` 免死、目标死亡） | `true` | `0x698be6 mov al,1`：全吸收 `0x698be1→0x698be6`、HP>0 `0x698da3 → 0x698be6`、bqb/bqc/bqp 后 `0x698dc1/0x698dfa → 0x698be6` |

- 返回 `true` **不等于**产生伤害/掉血：`bll` 全吸收返回 `true`（`0x698be1` 调 `dca(false)` 后 `0x698be6 mov al,1`）；`bqb` 免死返回 `true`；致死也返回 `true`。调用方（`wl`）用 `success` 做后续门控（`msj`、`eo.nvt`/`c.va`、荆棘第二发、`ged→ve`），所以 **`bll` 全吸收时首发 `success` 仍为真**；`isDirect && success` 的荆棘第二发不因全吸收而取消（第二发其余条件见 wl 规格 §2.7/§15.4）。【实（bqa 侧）；wl 侧见 `damage-effect-wl.md` §2.6/§2.7】
- 返回值与**实际掉血量**无关：实际掉血 = 入口前 HP − 返回后 HP（`Player.bqa` 即用此差值派发，`0x56c16d` 比较 `[rdi+0x118]`）。【实】
- `Enemy.bqa` 返回值 = `Character.bqa` 返回值（`0x7de96a` 保存 `al`，`0x7de9e7` 恢复）；`Player.bqa` 返回值 = `Character.bqa` 返回值（`r15b`，`0x56c2de` 返回）。【实】

### 1.4 与 wl 的调用契约（摘要，详见 `docs/specs/damage-effect-wl.md` §2.5/§2.6）

- `wl` 在 §2.5 末尾调 `target.bqa((long)rounded, crit, dt, lvlArg, E.IsDirect, caster, ctx.msa, E.SuppressTargetHitVfx)`，调用点 `0x4a5f71` 经 `0xea80`；第二发（玩家荆棘）在 §2.7 经 `0xea80` 再调一次（`0x4a64e5`）。
- `bqa` 返回后 `wl` 的后续动作（严格顺序）：`msj.AddIfNotPresent(target)`（`success && IsDirect`）→ `[target+0x128]!=0` 的移除回调 → `crit && success && caster valid` 的 `ctx.va(target, IsDirect, (long)roundedD)` → 荆棘第二发（`success && IsDirect`）→ 收尾副作用 `ged→ve` 等。这些都在 `bqa` 之外，`bqa` 不调用 `va/ve`。【实，wl 规格 §2.6】

---

## 2. `Character.bqa` 主流程（按指令顺序）

伪代码（方括号为 RVA；`HP=this[+0x118]`、`Ctrl=this[+0x130]`、`Dead=byte[+0x128]`）：

```csharp
bool Character.bqa(long dmg, bool crit, DamageType dt, int level,
                   bool isDirect, Character caster, ScriptableObject ability, bool suppressVfx)
{
    if (Dead != 0) return false;                                   // [0x6987f6 → 0x698e49]
    if (this.bpm()) {                                              // [0x698810] 0x697850
        if (AudioManager.alive) AudioManager.dfk(0x27, false, false); // [0x698815..] 0x7f7b50
        this.bqu();                                                // [+0x318] 0x69ab50 "Immune"
        return false;                                              // [0x698df7..]
    }
    if (isDirect) {                                                // [0x69882f]
        float dodge = max(0f, (float)bj.baf(0x16, this.boh(0x16))); // f32；boh 返回 double→cvtsd2ss→maxss 0
        if (dodge > 0f) {                                          // [0x698878] comiss >0
            float roll = Random.value;                             // [0x69887f] 0x2a1a250，f32 [0,1)
            if (this.bos() > roll) {                               // [0x698891] f32 严格 >
                this.bqs();                                        // [+0x2f8] 0x69a6d0 "Dodge"
                eo.nvv(this);                                      // eo static_fields+0x158，Action<Character>；null→NRE
                return false;                                      // [0x69889x → 0x698be8]
            }
        }
    }
    if (caster != null && caster[+0x10] != 0)                      // 0x6988fa..；[+0x10]=UnityEngine.Object.m_CachedPtr
        dmg = caster[+0x130].blg(dmg, dt);                         // 0x69892x call 0x4e8ea0；Ctrl 为 null→NRE (0x365eb0)
    Ctrl = this[+0x130];                                           // 0x6989b0；Ctrl 为空→NRE（0x6989ba）
    if (Ctrl[+0x68] != 0) {                                        // 易伤标记 ncv（不检查 +0x10）
        dmg = (long)Math.Round((double)dmg * 1.3);                 // 0x6989de cvtsi2sd；0x6989e3 mulsd [0x373c908](double 1.3)；0x6989eb call 0xebe0；0x6989f0 cvttsd2si
    }
    if (Ctrl != null && Ctrl[+0x10] != 0)                          // 0x698a68..0x698a87
        dmg = Ctrl.blf(dmg, dt);                                   // 0x698aa2 call 0x4e8b60
    dmg = this.bqe(dmg, dt, level);                                // 0x698ac2 call 0x698ee0；无条件
    dmg = max(dmg, 1);                                             // 0x698ae5 mov eax,1; 0x698af1 cmp; 0x698af4 cmovle
    if (Ctrl != null && Ctrl[+0x10] != 0) {                        // 0x698b61..0x698b82
        bool absorbed = Ctrl.bll(ref dmg);                         // 0x698ba3 call 0x4e9bc0；ref 槽为栈上 [rsp+0x90]
        if (absorbed) {
            this.bqt();                                            // 0x698bc0 [+0x308] 0x69a910 "Absorbed"
            dmg = [rsp+0x90];                                      // 0x698bc2
            if (dmg <= 0) {                                        // 0x698bca test rdi,rdi; 0x698bcd jg 继续
                this.hitFlash.dca(false);                          // 0x698be1 this[+0x150].dca(false) 0x7ec5d0
                return true;                                       // 0x698be6 mov al,1 → 0x698be8 收尾；吸收仍算 success
            }
        }
    }
    HP = this[+0x118];                                             // 0x698c1c
    this[+0x118] = max(0, HP - dmg);                               // 0x698c0d 重载 rdi；rbp-=rdi；<=0 取 0；写回
    if (isDirect) {                                                // 0x698c52.. 受击动画
        if (this.boa()                                       // 0x698c55 [+0x188]
            && !(Time.time < this[+0x158] + this.bnz())) {     // 0x698c74 Time.time；0x698c8a [+0x178] 间隔；[+0x158] 上次时间
            if (this[+0x138] != null) this[+0x138].SetTrigger(AnimHash); // 0x698ce7 Animator 0x29b2a80；hash 取全局 [global+0xb8]+4
            this[+0x158] = Time.time;                          // 0x698cf3 写回上次触发时间
        }
    }
    this.hitFlash.dca(false);                                      // 0x698cfb..0x698d0d 无条件
    if (isDirect && !suppressVfx) {                                // 0x698d12..0x698d74
        if (ability == null || !(ability is <AbilityDataType> && ability[+0x160] != 0))
            this.bqm();                                            // 0x698d74 虚调 [+0x2a8] 0x699540（Player 覆写 0x557300：0.5s 节流）
    }
    this.bqr(dmg, crit);                                           // 0x698d8b..0x698d99 [+0x2e8] 0x69a4a0；飘字记录
    if (this[+0x118] > 0) return true;                             // 0x698d9b cmp; 0x698da3 jg 0x698be6
    if (this.bqb()) return true;                                   // 0x698daf..0x698dbd 虚调 [+0x268]；0x698dc1 jne 0x698be6
    this.bqc(dmg, dt, crit, caster, ability);                      // 0x698ddf call 0x14f50 转发 → vtable+0x278；基类 ret 0，Player 0x56c540 日志
    this.bqp();                                                    // 0x698de4..0x698df8 虚调 [+0x2c8] 0x699ea0（Enemy 0x7dec90）：置 Dead=1 等
    return true;                                                   // 0x698dfa jmp 0x698be6
}
```

### 2.1 逐条结论与证据

| # | 条件/动作 | 类型与数值语义 | RVA/证据 |
|---|---|---|---|
| 1 | 入口已死早退 | `Dead=byte[this+0x128]`；非 0 直接 `false`，不触发任何回调/飘字 | `0x6987f6`；`0x698e49 xor al,al` |
| 2 | 免伤/免疫 `bpm` | `this.bpm()` 虚调 `0x697850`（`0x698810`）：`Ctrl!=null && Ctrl[+0x10]!=0` 返回 `byte[Ctrl+0x6b]`(ncy)，否则 false【实】；为真时先 `AudioManager.dfk(0x27,false,false)`（若单例非空，`0x7f7b50`；`0x698dff..0x698e27`），再虚调 `bqu()`（`0x698e40`，+0x318，飘 "Immune"），`0x698e42` 置 al=0 返回 false | `0x698810`、`0x698dff..0x698e44` |
| 3 | 闪避只在直击 | `if (!isDirect) goto`；`dodge=(float)bj.baf(0x16,this.boh(0x16))`（double 读值后 `cvtsd2ss` 转 f32），`maxss(0,·)`，`>0` 才抽样；`Random.value`（f32）；`bos()`（`0x696d30`，f32）`>` `Random.value` 严格成立→闪避；NaN 不闪（`comiss/jbe`） | `0x69882f`–`0x698894`、`0x69887f`（`0x2a1a250`）、`0x69888c`（`0x696d30`）、`0x698891` |
| 3a | 闪避成功副作用 | 虚调 `bqs()`（`0x6988aa`，+0x2f8，飘 "Dodge"）；`h=eo.nvv`（`eo` 静态字段区 +0x158，`Action<Character>`），`0x6988f1` `h(this)`，空引用 NRE（`0x365eb0`）；`0x6988f3` 置 al=0，返回 false | `0x69889c..0x6988f5`；`0x365eb0` |
| 4 | 施法者 `blg` | 条件（`0x698966..0x69898d`）：`caster!=null && caster[+0x10]!=0`（m_CachedPtr）；取 `caster[+0x130]`（ctrl，空→NRE `0x365eb0` at `0x698999`）；调 `blg(ctrl, dmg, dt)` @`0x4e8ea0`（`0x6989a8`）；long 结果写回 `dmg`（`0x6989ad`） | `0x698966..0x6989ad`；`0x4e8ea0` |
| 5 | 易伤 ×1.3 | `Ctrl=this[+0x130]`，**Ctrl 为空→NRE**（`0x6989ba`，不检查 +0x10）；条件 `byte[Ctrl+0x68]!=0`；`dmg = cvttsd2si(Math.Round((double)dmg * 1.3d))`（`0x6989de cvtsi2sd`、`0x6989e3 mulsd [0x373c908]`、`0x6989eb call 0xebe0`、`0x6989f0 cvttsd2si`）；1.3 为 f64；`Math.Round` 为 .NET 默认 ToEven 返回 double；截断回 long | `0x6989b0..0x6989f0`；常量 `0x373c908`；`0xebe0` |
| 6 | `blf` | 条件（`0x698a68..0x698a87`）：`Ctrl!=null && Ctrl[+0x10]!=0`；调 `blf(ctrl,dmg,dt)` @`0x4e8b60`（`0x698aa2`）；long 写回（`0x698aa7`） | `0x698a68..0x698aa7`；`0x4e8b60` |
| 7 | `bqe` | **无条件**调 `this.bqe(dmg, dt, level)`（`0x698ee0`）；返回 long 写回。公式见 §2.6 | `0x698ac2` |
| 8 | 下限 1 | `dmg=max(dmg,1)`（signed long；`cmovle`） | `0x698aea`–`0x698af1` |
| 9 | 护盾 `bll` | 条件（`0x698b61..0x698b82`）：`Ctrl!=null && Ctrl[+0x10]!=0`；`bll(ctrl, &dmg)` @`0x4e9bc0`（`0x698ba3`）；返回 true 表发生吸收（**不等于** dmg 归零）；`bqt()`（`0x698bc0`，+0x308 "Absorbed"）；重载 `dmg=[rsp+0x90]`（`0x698bc2`）；若 `dmg<=0`（`0x698bca..0x698bcd`）：`this[+0x150].dca(false)`（`0x698be1`）并返回 true（`0x698be6`）；否则继续扣血（部分吸收） | `0x698b61..0x698c0d`；`0x4e9bc0`；`0x7ec5d0` |
| 10 | 扣血 | `HP'=max(0, HP-dmg)`，写入 `[this+0x118]`（long）；`rdi` 从 `[rsp+0x90]` 重载（`0x698c0d`）；`rbp=[+0x118]`（`0x698c1c`） | `0x698c0d..` |
| 11 | 受击动画 | 仅 `isDirect`；`boa()`（`0x698c55`，+0x188）为真且 `Time.time >= this[+0x158]+this.bnz()`（`0x698c8a`，+0x178，float 间隔）时：若 Animator（`[+0x138]`）非空 `SetTrigger(id)`（`0x698ce7`；id=`[global+0xb8]+4` 的 int，`0x698ce4`；全局对象未名），并写 `this[+0x158]=Time.time`（`0x698cf3`）。`[+0x158]` 在本函数只写不读（除本次比较） | `0x698c52..0x698cfb`；`0x2a352c0`（Time.time）、`0x29b2a80`（SetTrigger） |
| 12 | 受击闪白关 | 无条件 `this[+0x150].dca(false)`（`0x698cfb..0x698d0d`，`HitFlash`；空→NRE）；闪避成功分支不经过此处；全吸收早退路径在 `0x698be1` 单独调用一次 | `0x698cfb`、`0x7ec5d0` |
| 13 | 受击 VFX 门 `bqm` | 仅 `isDirect && !suppressVfx`（`0x698d12` 起）；`ability==null` → 调 `this.bqm()`；否则若 `ability` 为某特定 `AbilityData` 子类（类令牌 `[rip+0x34941f6]`，**类型名未解析**）且 `byte[ability+0x160]!=0` → 跳过；其余 → 调 `bqm()`（`0x698d74`） | `0x698d12..0x698d74`；`+0x2a8` |
| 14 | 飘字记录 `bqr` | 无条件 `this.bqr(dmg, crit)`（`0x698d8b..0x698d99`；+0x2e8，`0x69a4a0`；Player 覆写 `0x56c310`）；只读 `dmg`、`crit`，不写伤害 | `0x698d76..0x698d99` |
| 15 | 存活返回 | `HP>0` → `true`（`0x698d9b` cmp；`0x698da3 jg 0x698be6`，`0x698be6 mov al,1`） | `0x698d9b..0x698da3` |
| 16 | 免死 `bqb` | `0x698daf..0x698dbd` 虚调 `bqb()`（+0x268）：基类恒 false；Player 遍历回调列表；Enemy 条件性把 HP 拉回 1。`0x698dc1 jne 0x698be6` → true 时直接返回 true（跳过 bqc/bqp） | `0x698da9..0x698dc1`；`0x7dea10`、`0x555cd0`、`0x42d020` |
| 17 | 致死回调 `bqc` | `0x698ddf call 0x14f50(this,dmg,dt,crit,caster,ability)` 是转发器 → `vtable[+0x278]`；`Character.bqc`=`0x436c50`（`xor al,al; ret`）；`Enemy` 未覆写→空；`Player.bqc`=`0x56c540`（本地化日志，无伤害写回） | `0x698dc7..0x698ddf`、`0x14f50`、`0x436c50`、`0x56c540` |
| 18 | 死亡处理 `bqp` | `0x698de4..0x698df8` 虚调 `bqp()`（+0x2c8，MethodInfo `+0x2d0`）：Character `0x699ea0` 置 `Dead=1` + 动画/闪白/状态清理；Enemy `0x7dec90` 先清 `[+0x23c]` 再调基类 + 冻结尸体；Player 用基类。bqp 之后 `0x698dfa jmp 0x698be6` 返回 true | `0x698de4..0x698dfa`、`0x699ea0`、`0x7dec90` |

> 注：第 5 步对 `Ctrl` 只做非空断言（`0x6989b0..0x6989ba`，空则 NRE），不检查 `[+0x10]`；第 4/6/9 步还会检查 `caster[+0x10]`/`Ctrl[+0x10]`（Unity 对象存活）。这是原指令的实际差异。【实】
> 注：闪避率读取了两次——`0x698840` 的 `baf(0x16,boh(0x16))` 仅用于 `>0` 早退（`maxss(0,·)`），`0x69888c` 的 `bos()` 再读同一槽得到比较值（`max(0,(float)baf(0x16,·))`）。若两次读取间状态不变，二者相等；实现按两次读取的语义保留。【实】

### 2.2 返回值路径汇总（实现者按此对齐）

- `false`：①入口已死；②`bpm()` 真；③闪避成功。
- `true`：其余全部（含 `bll` 吸收后 `dmg<=0`、`bqb` 返回真、正常死亡、存活）。
- 副作用/状态：`+0x128` 仅在 `bqp()` 中置 1（死亡且未被 `bqb` 拦截）；`+0x118` 为 `max(0, HP-dmg)`；`+0x158` 更新仅在满足 `isDirect && boa() && 间隔已到`。

### 2.3 无伤害改写的分支

- `crit` 不参与任何伤害计算/门控；只在 `bqr` 飘字样式与 `bqc` 日志中使用。【实】
- `isDirect` 影响：闪避、受击动画、VFX 门、`Player.bqa` 的敌人直击事件；不影响 `blg/1.3/blf/bqe/max1/bll/扣血/bqb/bqc/bqp`。【实】
- `suppressVfx` 只影响 VFX 门 `bqm`；不影响其他。【实】
- `level` 只进 `bqe`（进而 `bqd`）【实】；`caster` 只用于 `blg` 条件与 `Player.bqa` 事件/`bqc` 日志【实】；`ability` 只用于 VFX 门类型判断与 `bqc` 日志【实】。

---

## 3. 直接依赖子函数与闭合度

### 3.1 本文件新闭合（Character 本类）

| 符号 | RVA | 语义 | 状态 |
|---|---|---|---|
| `Character.bqa` | `0x698760` | §2 全流程、返回语义、各分支 | 【实】主流程；表现层细节见 §8 |
| `Character.bqd` | `0x698e60` | `level=max(1,level)`；`dt==0(Physical)` 取槽 `8`（Armor），否则槽 `9`（MagicResist）；`x=(float)bj.baf(slot, boh(slot))`（double→f32→double）；返回 `x/(x+50.0*(double)level)`（`50.0` @`0x373c9d0`；`mulsd`） | 【实】 |
| `Character.bqe` | `0x698ee0` | 四项减伤；公式见 §2.6；类型槽：`Phys→0x33`、`Fire→0x34`、`Cold→0x35`、`Lightning→0x36`、`Poison→0x31`、`Arcane→0x37`、其他→`0x33`（跳转表 `0x699114`，`dt>5` 落默认）；`r/s` 为 f32 读数且各夹 [0,1] 后提升 double；`f` 为 f64 读数；最终 `max(0, trunc)`、NaN→0 | 【实】公式与类型；`baf/bad` 表值见 `wl-children §1`（U-014 已闭合）；属性合成 U-030 |
| `Character.bos` | `0x696d30` | `max(0f, (float)bj.baf(0x16, boh(0x16)))`（f32）；闪避率 | 【实】槽位/公式；`baf(0x16)` 表值【未】 |
| `Character.bpm` | `0x697850` | `Ctrl!=null && Ctrl[+0x10]!=0` → `byte[Ctrl+0x6b]`(ncy)，否则 false；bqa 免伤/免疫门 | 【实】 |
| `Character.boq` | `0x696cf0` | `(float)bj.baf(5, boh(5))`（暴伤属性读取）；**bqa 不调用**，归 wl 侧 | 【实】（仅登记） |
| `Character.bpr` | `0x697dc0` | 暴击率链（`baf(4,boh(4))` + `ctrl.bli` + 槽 0x218 `bcg`）；**bqa 不调用** | 【实】调用链（wl 规格）；表值/子函数 U-007/U-008 |
| `Character.bqb` | `0x42d020` | 基类恒 false | 【实】 |
| `Character.bqc` | `0x436c50` | 基类 `ret 0`（空） | 【实】 |
| `Character.bqm` | `0x699540` | 基类受击 VFX：OnHitVFXPrefab `[+0x100]`、Transform `[+0x110]`、`GroundTileSpawner.dbi` @`0x7ea810`、`CombatVFX.cdv` @`0x77ada0` 等；内部资源细节不展开 | 调用已证【实】；表现细节【未】 |
| `Character.bqr` | `0x69a4a0` | 受击飘字：读 `this[+0x108]`(Transform neg) 的 GameObject；主题/配色全局；构造屏幕坐标/缩放；`ku.fop(dmg)` @`0x53aae0` 转字符串；`PopupTextManager.emk` @`0x4f5f80`（crit 选颜色/参数）；不写伤害 | 【实】无伤害写回；UI 细节【未】 |
| `Character.bqp` | `0x699ea0` | 死亡标记与清理：`byte[this+0x128]=1`（`0x699f62`）；Animator.SetBool(全局哈希,true)（`0x29b29a0`）；HitFlash 停协程 `dcf/dcg`（`0x7ec890/0x7ecda0`）；`Array.Clear(this[+0x168] StatusesAtDeath)`；遍历 controller 调 `StatusEffectController.bkx(bool)` @`0x4e76f0`；其余未拆 | 置 `Dead` 与调用点【实】；清理细节【未】 |
| `Character.bqs/bqt/bqu` | `0x69a6d0` / `0x69a910` / `0x69ab50` | 受击文字："Dodge"/"Absorbed"/"Immune"（`UI.Dodge/UI.Absorbed/UI.Immune` 经 `rx.kcp` @`0x48c490` 本地化）；PopupTextManager 飘字；纯表现 | 【实】无伤害写回；样式细节【未】 |
| `Character.boa` | — | 受击动画开关虚谓词（bqa `0x698c6x` 调用） | 【未】函数体 |
| `Character.bnz` | — | 受击动画间隔 float（+0x178 槽） | 【未】函数体/常量 |
| `Character.boi/boh` | — | 属性合成/原始值读取（`boh` 返回 double）；bqa 经 `bqe/bqd/bos` 间接使用 | 包装【实】；`boi` 基础/装备/buff 累加【未】(U-030) |

### 3.2 状态层（bqa 只调用入口）

| 符号 | RVA | bqa 中的调用条件 | 闭合度 |
|---|---|---|---|
| `StatusEffectController.blg` | `0x4e8ea0` | `caster!=null && caster[+0x10]!=0`；`blg(ctrl,dmg,dt)->long`（攻方增伤/改伤） | 循环骨架【实】（U-012）；逐状态行为明细【未】(U-012/U-021) |
| `StatusEffectController.blf` | `0x4e8b60` | `Ctrl!=null && Ctrl[+0x10]!=0`；`blf(ctrl,dmg,dt)->long`（守方减伤） | 同上【未明细】 |
| `StatusEffectController.bll` | `0x4e9bc0` | `Ctrl!=null && Ctrl[+0x10]!=0`；`bll(ctrl, ref long dmg)->bool`；逆序遍历、`ShieldBehavior` 取 `bn+0x78`、`absorb=min(shield,*refDamage)`、归零 `bkz` 移除；返回 true 仅表发生吸收 | 签名/返回/吸收调用点【实】；逐行为明细【未】(U-012) |
| `Character.bpm` | `0x697850` | 入口；见 §3.1 | 【实】 |
| `bj.baf` | `0x4b8290` | `bqe/bqd/bos` 以及 `Enemy.bqa`/`Player.geq`；签名 `double bj.baf(int32 slot, double value, MethodInfo)`；包装含上限/NaN 处理 | 包装签名【实】；`bj.bad` 上限表见 `wl-children §1`（U-014 已闭合） |
| `bj.bad` | — | `baf` 内上限映射 | 【实·体】`wl-children §1`（U-014 已闭合） |
| `Math.Round` | `0xebe0` | ×1.3 后取整（double→double，默认 ToEven） | 【实】（调用点） |
| `UnityEngine.Random.value` | `0x2a1a250` | 闪避抽样；f32；每次命中消费一次随机数（仅当 `dodge>0` 时） | 【实】（调用点） |
| `AudioManager.dfk` | `0x7f7b50` | `bpm()` 真时（`0x27,false,false`），单例非空才调 | 【实】（调用点） |
| `PopupTextManager.emk` | `0x4f5f80` | `bqs/bqt/bqu/bqr` 飘字 | 【实】（调用点）；内部【未】 |

### 3.3 事件中心 `eo`（静态类，`dump.cs:390008`，TypeDefIndex 6006）

访问模式：`rax=[rip+X]` 取 `Il2CppClass*`；`[rax+0xb8]` 为静态字段区；`[class+0xe4]` 为类初始化标志，未初始化调 `0x371990`；空委托调用走 `0x365eb0`（NRE）。

| 字段 | 偏移 | 类型 | bqa 流程中的触发 |
|---|---|---|---|
| `nvv` | `+0x158` | `Action<Character>` | `Character.bqa` 闪避成功：`nvv(this)`（**仅 isDirect 且闪避**，非 crit 门控） |
| `nvw` | `+0x160` | `Action<Enemy, AbilityData>`（第二参为对象；实参按类型令牌判为某 AbilityData 子类，否则 null） | `Player.bqa`：`isDirect && success && Player 未死 && caster is Enemy`；`nvw(caster, abilityOrNull)`；**非 crit 门控** |
| `nwa` | `+0x180` | `Action`（无参） | `Player.bqa`：HP 发生变化（旧≠新）后，`geq` 之后 |
| `nwd` | `+0x198` | `Action<long>` | `Player.bqa`：同上，参数 `oldHP-newHP`（实际掉血 long） |
| `nvz` | `+0x178` | `private static bool` | `eo.daq()` @`0x7e53a0` 置 true（Player HP 变化路径） |
| `nvt` | `+0x148` | `Action<Character,Character,AbilityData,bool,long>` | **bqa 不触发**；`wl` 在 `crit && success && caster valid` 时调 `ctx.va(target, IsDirect, roundedD)`，其内部转调本事件（wl 规格 §2.6/§15.2） |

> `eo.nvv` 的委托形参仅 `Character`（`nvv(this)` 传当前受击者）；`eo.nvw` 的调用寄存器为 `rdx=caster`、`r8=abilityOrNull`（`0x56c2c5..0x56c2d7`）。【实】

---

## 4. `Player.bqa` 覆写（`0x56c0a0`）

顺序（`Player__bqa.asm`）：

1. 序言保存 `rbx=this`；非虚 `call 0x698760 Character.bqa`，9 参原样（`h` 取 `[rsp+0xa0]`；`[rsp+0x48]` 写 0 属多余槽）。【实】
2. `result = al`（`r15b`）；`oldHP = [rdi+0x118]`（在 base 调用前取，`0x56c129`）；base 返回后比较 `[rdi+0x118]` 与 `oldHP`（`0x56c16d`）。
3. **若 HP 变化**（`0x56c17a` 起）：
   - `lost = oldHP - nowHP`（`rbp`，long；实际扣血，`0x56c17a`）——**注意不是入参 `dmg`**；
   - `Player.geq(this, false)`（`0x56e870`）：刷新面板/UI 聚合并 invoke 面板委托（无伤害算术语义，具体对象【未】）；
   - `eo.daq()`（`0x7e53a0`，置 `nvz=true`）；
   - `eo.nwa`（+0x180）：若非空 `Invoke()`；空→NRE（`0x56c1be`）；
   - `eo.nwd`（+0x198）：若非空 `Invoke(lost)`；空→NRE（`0x56c1ea`）。
   - 若 HP 未变（闪避/免疫/已死/全吸收/伤害 0）：整段跳过（`0x56c174 je 0x56c201`）。
4. **敌人直击事件**（`0x56c201`）：条件 `isDirect && result`；且 `byte[this+0x128]==0`（玩家未死）；`caster!=null`；`caster` 类型 == 类令牌 `[rip+0x35c0e8d]`（推断 `Enemy`）；`this[+0x160]`（`eo.nvw`）非空。第二参：若 `ability!=null` 且类型 == 令牌 `[rip+0x35c0c94]`（推断某 `AbilityData` 子类）则传 `ability`，否则传 null；调 `nvw(caster, abilityOrNull)`。空委托→NRE（`0x56c2fb`）。【实（分支/令牌）；类型名推断】
5. 返回 `r15b`（base 的 `success`）。【实】

- **改写差异**：`Player.bqa` 不改伤害/HP，只观察 base 结果并派发事件；HP 变化时**无论 base 返回 true/false** 都会派发（base 只有闪避/免疫/已死返回 false，这些均不改 HP，故实际等价于「有掉血才派发」）。【实】
- `Player.bqb`（`0x555cd0`）：`List<Func<bool>> ppe`（`dump.cs:402801`）逐项无参 `Invoke`；任一 true → true。免死回调列表（不屈/复活类天赋等，具体条目【未】）。【实】
- `Player.bqc`（`0x56c540`）：本地化死亡/暴击日志（`UI.Log.Death`/`UI.Log.Crit`、`"(Lv. "`/`")"`；caster 为 Enemy 时取 `Enemy.cue`、`fj.dkh`、`rx.kcp`；`String.Concat`），末尾 `ic.ejo(string, Color, int)` @`0x4ee850` 写战斗日志；无伤害/HP 写回。【实】文本细节【未】。
- `Player.bqm`（`0x557300`）：0.5s 节流包装（读静态缓存时间；`comiss` 0.5f；满足 `now > last + 0.5` 才尾调 `Character.bqm` 并更新时间；否则直接返回）。【实】；缓存变量/初值【未】。
- `Player.bqr`（`0x56c310`）：覆写受击飘字（未读，标【未】）。
- `Player.bqb` 与 `Enemy.bqb` 均为虚槽 +0x268 覆写；Player 不覆写 `bqp`、`bqs/bqt/bqu`（用基类）。

## 4.1 `Enemy.bqa` 覆写（`0x7de8d0`）

1. 序言保存 `rbx=this`；非虚 `call 0x698760`（`0x7de965`），9 参透传：`level=[rsp+0x80]`、`isDirect=[rsp+0x88]`、`caster=[rsp+0x90]`、`ability=[rsp+0x98]`、`h=[rsp+0xa0]`；`[rsp+0x48]=0` 属多余槽。返回 `al` 存 `edi`（`0x7de96a`）。【实】
2. `0x7de96a`：`cmp byte [rbx+0x128],0; jne 返回`（已死则跳过回调，直接返回 base 的 success）。【实】
3. 未死：取 `boh(7)`（MaxHealth，虚槽 +0x1d8/+0x1e0）为 double；`bj.baf(7, value)`（double）；`cvttsd2si rax, xmm0` → MaxHealth 整数（截断）。若 `rax>0`：`ratio = (float)((double)[rbx+0x118] / (double)rax)`（`cvtsi2sd`、`divsd`、`cvtpd2ps`，f32）；否则 `ratio=0f`（`0x7de9ca xorps xmm3,xmm3`）。【实】
4. `r8=[rbx+0x1f0]`（`mj nrc` 委托）；非空时：`rdx=[rip+0x332da40]`（MethodInfo）、`ecx=0`、`call 0x16ae0`（IL2CPP 委托调用 helper），浮点参数 `xmm3=ratio` 为 f32 → 即带一个 float 参数的回调（形参名/用途推断为 HP 比例更新/血条，【未】）；空→NRE（`0x365eb0`）。【实（调用形态）；用途/签名名推断】
5. 返回 `edi`（base success）。不改伤害/HP。【实】
6. `Enemy.bqb`（`0x7dea10`）：`r=[this+0x1f8]`（Character 关联角色；空→NRE `0x365eb0`）；若 `byte[r+0x128]!=0`（关联角色已死）→ `this[+0x118]=1`（HP=1，qword）且返回 true；否则 false。【实】→ **bqa 中**：致死（HP 归 0）后 `bqb()` 为真 → `bqa` 直接返回 true（跳过 `bqc`【Enemy 本为空】与 `bqp`【不置 `[+0x128]`】）；敌人保留 1 HP，且**其自身 `[+0x128]` 仍为 0**；`success` 仍 true。**注意**：此时实际掉血 = oldHP − 1，并非完整 `dmg`。
7. `Enemy.bqc` 未覆写 → 基类 `ret 0`（无死亡日志）。
8. `Enemy.bqp`（`0x7dec90`）：先 `dword[this+0x23c]=0`，`call Character.bqp`（置 `Dead=1`+清理），再取 Transform/`"FreezeCorpse"` 做冻结尸体表现（后半未拆，表现层）。【实（前两段）】

## 4.2 三实现对照

| 项 | Character | Player | Enemy |
|---|---|---|---|
| `bqa` 自身逻辑 | 完整主流程 | base 后：HP 差值→`geq`/`eo.daq`/`nwa`/`nwd`；`isDirect&&success&&未死&&caster is Enemy`→`nvw` | base 后：未死→HP/MaxHP 比例 f32 回调 `+0x1F0` |
| `bqb` (+0x268) | `ret 0`（false） | 遍历 `+0x3D0` 免死回调列表 | `+0x1F8` 关联角色已死→HP=1,true |
| `bqc` (+0x278) | `ret 0` | 本地化日志→战斗日志（无伤害） | 继承 `ret 0` |
| `bqp` (+0x2c8) | 置 Dead=1+清理 | 继承基类 | 清 `+0x23C` + 基类 + 冻结表现 |
| `bqm` (+0x2a8) | 受击 VFX | 0.5s 节流→基类 | 继承基类 |
| `bqr` (+0x2e8) | 飘字 | 覆盖（未读） | 继承基类 |
| 读 HP | `[+0x118]` long | 同 + 差值 | 同 + 比例 |

---

## 5. 与 `wl` 的边界：额外 `bov(0.3)+bpz/bpy` 对是否来自 bqa？

**结论：不是 `Character.bqa` / `Player.bqa` / `Enemy.bqa` 产生的。【实（否定）；来源归属未决】**

证据：
1. 三个实现的静态调用表已枚举（`Character__bqa.asm`、`Player__bqa.asm`、`Enemy__bqa.asm`）：bqa 体内**没有任何** `bov`（`0x696e00`/`Player.bov`）、`bpv`（+0x228）、`bpy`（+0x238）、`bpz`（+0x248）调用。
2. `crit` 在 bqa 内没有分支：仅 `bqr(dmg,crit)`（飘字）与 `bqc(...crit...)`（日志）；所有副作用均为非 crit 门控（`eo.nvv` 闪避、`eo.nvw` 敌人直击玩家、`eo.nwa/nwd` 玩家掉血、`bqr`）。
3. `wl` 中 `crit && success` 唯一后续动作是 `ctx.va(...)`（`c.va` @`0x49f160`，内部转调 `eo.nvt`，wl 规格 §2.6）；`eo.nvt` 的订阅者（在 `eo+0x148` 上注册的处理器）不在 bqa 内，**最可能**是额外 `bov(0)+bov(0.3)+bpz/bpy` 对的发生处（例如暴击后追加一次 `vn→bqa` 之外的派生记录/伤害预览）。但订阅函数未定位，**标【未】**。
4. `StatusEffectController.bkn`（`0x4e5b53`）只调 `caster` 的 `bpy`（+0x238）不调 `bpz`（+0x248），不足以构成「bpz+bpy 对」；`bpz` 的 6 个引用者中 `Character.bpy` 会同时读 `bpz`/`bpy`——是否由 `eo.nvt` 某订阅者经 `Character.bpy` 触发，待打点。**未决**。
5. 因此对拍中的额外记录：实现时**不要**在 bqa 里补发；作为 wl 之后的事件后置层，交给 `eo.nvt` 订阅侧建模；当前应以「bqa 不改写、不额外产生 bqa 入口」为准。

> 已定的受击层边界：`bqa` 是**唯一**通过 `0xea80` 进入的伤害入口（直击两发、DOT tick `bbr`、引爆 `bbs` 均经它）；`Enemy.cwf`（处决）绕过 `bqa` 直接写 HP（`0x7dea50`，U-019）；`bqb` 免死会截断实际掉血；`bll` 可部分/全额吸收。见 §6/§7。

---

## 6. `bqe` 四项减伤精确公式（f32/f64 口径）

```text
输入: long dmg, DamageType dt, int level
1) d = bqd(dt, level):
     lvl = max(1, level)                         // int
     slot = (dt == 0) ? 8 : 9                    // 0=Physical→Armor(8)，其余→MagicResist(9)
     x = (float) bj.baf(slot, boh(slot))         // baf 返回 double；cvtsd2ss 转 f32；cvtps2pd 再转 double
     d = x / (x + 50.0 * (double)lvl)            // f64；50.0 @0x373c9d0
2) v = (1.0 - d) * (double)dmg                   // f64；xmm8
3) typeSlot = table[dt]（dt<=5）else 0x33       // 0x33 Phys / 0x34 Fire / 0x35 Cold / 0x36 Lightning / 0x31 Poison / 0x37 Arcane
   r = clamp01_f32( (float) bj.baf(typeSlot, boh(typeSlot)) )   // double→f32 后在 f32 夹 [0,1]；NaN 透传
   v = (1.0 - (double)r) * v                    // f32 结果 cvtps2pd 后再参与 f64
4) s = clamp01_f32( (float) bj.baf(0x40, boh(0x40)) )
   v = (1.0 - (double)s) * v
5) f = bj.baf(0x42, boh(0x42))                   // f64，不转 f32；仅保留“>0 且有限”的值，否则取 0
   v = v - f
6) if (v <= 0 || !finite(v)) return 0            // 0 即 long 0；NaN/溢出保护见 0x6990c7..0x6990e4
   return (long)v                                // cvttsd2si 向零截断
```

- 乘法结合顺序为 `(((1-d)*dmg)*(1-r))*(1-s) - f`（f64 逐步舍入），实现必须按此顺序，不可合并成 `(1-...)*(1-...)` 一次乘。【实】
- `r` 与 `s` 在 `bqe` 内以 **f32** 夹取，但参与运算前已提升为 f64；`d` 与 `f` 直接 f64。`bos` 的闪避率同为 f32（`maxss`）。【实】
- 若 `damage<=0` 进入：`(1-d)*damage` 为负/零，经 `-f` 后返回 0 → 然后 `bqa` 下限 `max(dmg,1)` 把它抬到 1。即 `bqe` 返回 0 时最终仍至少扣 1（若未被 bll 吸收）。【推，由指令顺序】
- `dt` 的取值范围：`dt==0` 走 Armor，`dt∈{1..5}` 走类型槽，其他值走默认 0x33（且 `bqd` 取 MagicResist）。【实】

---

## 7. 运行时切面建议（`rt`，供实现/Probe 消费）

建议在受击层暴露以下回调/记录点（字段名可随内核契约调整，语义以此为准）：

### 7.1 每次 `bqa` 调用（含未生效）

| 切面 | 参数 | 用途 |
|---|---|---|
| `bqa_enter` | `targetId, targetClass(Character/Player/Enemy), damage(long), crit, dt, level, isDirect, casterId, abilityId, suppressVfx, hpBefore, deadBefore, ctrlVulnerable, ctrlImmune, hpMax` | 对齐入参（wl 舍入后的 long）、入口状态；判定 3 个 false 分支 |
| `bqa_branch` | `step: dead|immune|dodge|blg|vuln13|blf|bqe|max1|bll|hp|anim|hitflash|vfx|bqr|bqb|bqc|bqp`, `in/out(long or float)` | 复算每一步转写；`blg/blf/bll` 可记录入/出 |
| `bqa_dodge` | `chance(f32 粗值), roll(f32), bos(f32), evaded` | 复算闪避；注意 `dodge<=0` 不抽随机 |
| `bqa_vuln` | `dmgBefore(int64), dmgAfter(int64)` | 复算 `Round(dmg*1.3)`（double） |
| `bqa_bqe` | `dmgIn, dmgOut, level, dt` | 复算 §6；如需同时记录 `b`, `r`, `s`, `f` 则由 rt 子调用 `baf` 捕获 |
| `bqa_bll` | `damageIn, damageOut, absorbed(bool)` | 区分全吸收/部分吸收/未吸收 |
| `bqa_hp` | `oldHp, newHp, actualLoss=old-new` | 真实掉血（`Player.bqa` 的 `nwd` 同值） |
| `bqa_exit` | `result(bool), hpAfter, deadAfter, deathHandledBy: none|bqb|bqc+bqp` | 对齐 wl 的 `success` 与后续门控 |
| `bqa_extra`（仅 `Player.bqa`） | `hpChanged, lost, nwaCalled, nwdCalled(amount), nvwCalled(casterId, abilityOrNull)`、`dead` 检查 | 复算玩家侧事件 |
| `bqa_extra`（仅 `Enemy.bqa`） | `ratio(f32), callbackPresent, callbackResultArg` | 复算敌人 HP 比例回调 |

### 7.2 状态与表现（与数值解耦，仅断言调用/参数）

- `status_blg/blf`（controller, dmgIn, dt, dmgOut, 逐行为实例/返回）——U-012 需要。
- `status_bll`（controller, dmgIn, dmgOut, absorbed, 逐护盾项 shield/absorb/removed）。
- `status_bpm`（controller, flag0x6B, immune）。
- `popup`（type: dodge/absorb/immune/hit, target, amount, crit）。
- `vfx_hit`（target, ability, skippedByGate, throttledBy0.5s）；`anim_hit`（target, triggered, interval, lastTime）。
- `death`（target, class, bqcCalled, bqpCalled, deadFlagBefore/After, bqbResult, hpAfter）。
- `eo_event`（name: nvv/nvw/nwa/nwd/nvt, args, subscriberCount）——验证 §5；对额外 `bov(0.3)+bpz/bpy`：在 `wl` 的 `bqa` 返回后打点 `ctx.va` 入口与 `eo.nvt` 各订阅者的 `bov/bpz/bpy` 调用，并记录调用栈返回地址。

### 7.3 复算输入的最小集

`target` 的 HP/Dead/Controller 标志(+0x68,+0x6B)/controller 列表；`caster` 的存活与 controller；`level`、`dt`、`isDirect`、`crit`、`suppressVfx`；`Random.value` 抽样值；`baf` 对槽 `5/8/9/0x16/0x31/0x33..0x37/0x40/0x42` 的返回值（或原始属性）；`bll` 逐护盾吸收序列；`bqb` 结果。**仅记录最终 HP 无法反推**：`blg/blf/bqe/bll` 的中间 long 各自 `cvttsd2si` 截断，且 `Round(dmg*1.3)` 有舍入。

---

## 8. 未决缺口清单

| # | 缺口 | 归属 | 影响 | 需要的证据 |
|---|---|---|---|---|
| G-01 | 额外 `bov(0)+bov(0.3)+bpz/bpy` 对的调用者（`eo.nvt` 订阅函数/其他后置层） | wl 之后 | 对拍多出记录无法归因 | 打点 `eo.nvt` 订阅者调用栈、`bov/bpz/bpy` 入口；见 §5 |
| G-02 | `blg/blf/bll` 逐状态贡献、`ShieldBehavior` 字段、`bla` 其余标志字节 | 状态层（U-012/U-021） | 无法重算攻守增减伤与吸收 | 状态行为子类反汇编+rt 逐项记录 |
| G-03 | `boi` 属性合成（Player/Enemy）；`bj.baf/bj.bad` 上限表已闭合（`wl-children §1`，U-014 closed） | 属性层（U-030） | `bqe/bqd/bos/Enemy.bqa` 数值不到最终值 | 反汇编 `boi/boh`、`fvh` 等 |
| G-04 | `eo.nvv/nvw/nwa/nwd/nvt` 各订阅者身份及语义（尤其 `nvv` 的闪避后效果、`nvw` 的敌人命中玩家效果） | 事件层 | 受击后续效果无法建模 | 运行时记录订阅注册与调用栈 |
| G-05 | `bqr`（及 `Player.bqr 0x56c310`）飘字格式/颜色/暴击切换细节 | 表现层 | 不影响数值 | 需要时再拆 |
| G-06 | `bqm` 的 VFX 资源细节（OnHitVFXPrefab、GroundTileSpawner.dbi、CombatVFX.cdv）；`Player.bqm` 静态缓存变量与初值 | 表现层 | 不影响数值 | 需要时再拆 |
| G-07 | `bqp` 清理细节（HitFlash 协程、bkx 遍历、Enemy 冻结表现） | 表现层/状态层 | 不影响伤害；可能影响死亡后状态 | 需要时再拆 |
| G-08 | `bqc` 日志文本与 `Player.bqc` 文本模板 | 表现层 | 不影响数值 | 需要时再拆 |
| G-09 | 受击动画 `boa/bnz` 函数体、间隔数值、`[+0x158]` 初值、Animator 触发 hash 全局来源 `[global+0xb8]+4` | 表现层 | 不影响数值 | 反汇编 |
| G-10 | VFX 门里的 AbilityData 子类类型令牌（`0x698d2a`）与 `ability[+0x160]` 语义 | 表现层 | 不影响数值 | 反汇编/类型名解析 |
| G-11 | `Enemy.bqa` `+0x1F0` 委托目标函数与形参名（推断 `Action<float>` 比例回调） | 表现层/UI | 不影响数值 | 反汇编委托赋值点 |
| G-12 | `Player.geq` 刷新对象身份及面板字段（`+0x50..0x88`） | UI/聚合层 | 不影响 bqa 数值 | 反汇编/运行时 |
| G-13 | `Player.bqb` 的 `+0x3D0` 免死回调列表注册者（哪些天赋/装备） | 数据/状态层 | 免死触发条件无法静态枚举 | 反汇编注册点与 SO 数据 |
| G-14 | `bpm` 的 `controller+0x6B`(ncy) 与易伤 `+0x68`(ncv) 的写入来源（`bla` 标志） | 状态层（U-021） | 免疫/易伤何时生效 | 状态层规格 |
| G-15 | `Character.boh/boi` 虚实现（Player/Enemy）未逐项拆 | 属性层（U-030） | 见 G-03 | 反汇编 |
| G-16 | `[+0x128]` 是否也被其他路径（非 `bqp`）置 1 / 清除；`Enemy.bqa` 的已死跳过与 `Enemy.cwf` 处决后的交互 | 生命周期（U-019/U-023） | `success` 与死亡分支判定 | 对 `+0x128` 写入点全量审计；运行时 |
| G-17 | DOT tick（`bbr`）与引爆（`bbs`）传入 bqa 的 `isDirect`/`suppressVfx`/`crit`/`caster`/`ability`（wl 规格记 tick 置 0 表现位） | DOT 入口（U-022） | 受击层对 DOT 的行为（不闪避、不播动画/VFX、无 crit）需以实参为准 | DOT 反汇编+rt |

---

## 9. 证据索引

- 反汇编（本仓 `.audit/spec-bqa/`）：
  - `forward_ea80.asm`（转发器）、`Character__bqa.asm`（0x698760）、`Player__bqa.asm`（0x56c0a0）、`Enemy__bqa.asm`（0x7de8d0）
  - `Character__bqe.asm`、`Character__bqd.asm`、`Character__bqm.asm`、`Character__bqr.asm`、`Character__bqp.asm`、`Character__bqb.asm`、`Character__bqc.asm`、`Character__bqs.asm`、`Character__bqt.asm`、`Character__bqu.asm`、`Character__bos.asm`、`Character__bpm.asm`、`Character__bqa` 调用列表
  - `Player__bqb.asm`（0x555cd0）、`Player__bqc.asm`（0x56c540）、`Player__bqm.asm`（0x557300）、`Enemy__bqb.asm`（0x7dea10）、`Enemy__bqp.asm`（0x7dec90）
  - 辅助：`scan_slots*.py`（vtable 槽→RVA）、`_dis.py`、`_refs.py`/`_refs_bov.py`（disp32 引用扫描）、`_fields*.py`（dump 字段）
- `dump.cs`：`Character.bqa` 声明 379343；`eo` 静态类 390008；`Player` 覆写/字段 402801 附近；`Character` 字段 0x100..0x168、`StatusEffectController` 0x68/0x6B、`Enemy` 0x1F0..0x240（详情见 §2/§3.3/§4 标注）。
- wl 契约：`docs/specs/damage-effect-wl.md` §2.5/§2.6/§2.7/§15.2；本规格与之一致：`bqa` 签名/参数序、`ea80` 转发、`success` 仅作门控、额外暴击事件不在 bqa 内。
- 对照：`docs/recon/trace-findings.md` 额外 `bov(0.3)+bpz/bpy` 记录、「暴击链额外记录」悬案；该悬案在本规格中定位到 bqa 之外（§5）。

## 10. 对 `docs/03-unresolved.md` 的修订

- **U-015 → closed**：`Character.bqa` 扣血后分支/返回值已闭合（本规格 §2/§4）；残余仅表现层细节（G-05..G-10）。
- **U-020 → closed**：`Enemy.bqb` 在关联角色 `[+0x1F8]` 已死（`[+0x128]!=0`）时置 HP=1、返回 true，`bqa` 随之直接返回 true（跳过 bqc/bqp）；实际掉血为 oldHP−1；不改变 `success=true`。
- **U-016 部分更新**：`bll` 全吸收时 `bqa` 返回 true（`0x698be6`），故首发 `success` 为真；荆棘第二发不因全吸收而取消（其余 wl 侧条件仍 open，见 U-016）。
- **U-022 备注**：DOT tick 与引爆经同一 `0xea80`/`bqa` 进入，受击层对其与直击的差异仅取决于实参（`isDirect/crit/suppress`），详见 G-17；DOT 数值仍 open。
- U-012/U-021/U-030 仍 open（G-02/G-03/G-14）；U-014 已在 `wl-children §1` 闭合（`baf/bad` 上限表）。
