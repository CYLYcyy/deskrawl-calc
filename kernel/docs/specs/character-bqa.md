# Character.bqp 受击入口规格（Character / Player / Enemy）

> 状态：重建版（2026-12-31；对应新构建 `GameAssembly.dll`，SHA-256 `AC597E35...` 全值见下）。本文件由 2026-12-30 第一版（旧构建）按新构建的符号名与 RVA 重建；逐函数旧→新映射与差异见 `docs/recon/rebuild-bqa.md`，旧名对照速查见 §11。
> 范围：受击入口 `bqp`（旧 `bqa`）及其直接虚调用/子函数、与 `DamageEffect.xa`（旧 `wl`）的交接边界；不含 `blv/blu/bma`（旧 `blg/blf/bll`）内部逐状态行为明细（另属状态层）、不含 DOT/状态施加内部。
> 真源：`C:\Code\DeskrawlProbe\docs\research\FORWARD-DAMAGE.md` §4/§14/§15；`C:\Code\Deskrawl-Reverse\data\schema\dump.cs`（新构建）；`C:\Code\Deskrawl-Reverse\data\GameAssembly.dll`（新构建，SHA-256 `ac597e3569650fb4c7f5a00dcdd78c92feefe3c66bacec8981326fc60c24cd2b`；旧构建为 `a70ffe4a9888a720df9f9ff3f0d3efefaf07a734a5600b2c561686253ffa926f`，其 `GameAssembly.dll` 已不在参考仓——旧基线仅存 `.audit/spec-bqa/*.asm` 与 `.audit/rebuild-bqa/character-bqa.old.md`）。本规格 RVA 以新构建为准。
> 反汇编清单（只读，可复现）：新版 `.audit/rebuild-bqa/newasm/`（`577970_Player_bqp.asm`、`6a24e0_Character_bqp.asm`、`7f62d0_Enemy_bqp.asm`、`eb50_forwarder.asm`），全函数规范化 diff 见 `.audit/rebuild-bqa/diff_all.out`（新版 `GameAssembly.dll` 的 SHA-256 与上文一致）；旧基线 `.audit/spec-bqa/*.asm`（旧 RVA 文件名，仅供追溯）。
> 记号：【实】=静态指令闭合；【推】=由指令/字段/调用形态推断，未单列函数体；【未】=未闭合。数值类型按指令区分 f32（`ss` 指令）与 f64（`sd` 指令）。
>
> **重建结论（与旧版的语义差异）**：`bqp`/`Player.bqp`/`Enemy.bqp` 的主流程分支与返回值与旧版逐指令同构；全部差异为 ①符号/RVA 重定位与调用目标改名；②5 处字段偏移变化——`Character.bqp` 事件委托 `+0x158→+0x160`；`Player.bqp` 三处 `+0x180→+0x188`、`+0x198→+0x1A0`、`+0x160→+0x168`；`Player.bqq` 免死回调列表 `+0x3D0→+0x3E0`；③`ep`（旧 `eo`）类整体换名（字段见 §3.3）。**未发现新增/删除分支或返回值变化。** 细节与证据见 `docs/recon/rebuild-bqa.md`。

---

## 1. 入口、签名与调用契约

### 1.1 转发器与实现

| 符号 | RVA | 角色 |
|---|---|---|
| 共享转发器 | `0xeb50` | `xa`/DOT/引爆等经它调 `vtable[+0x258]`（bqp 槽 = `0x138 + 18*0x10`，MethodInfo `+0x8`）；参数重排为 `(this, damage, crit, dt, level, isDirect, caster, ability, suppress)`。DOT tick `bcg` @`0x4bc8e0`、引爆 `bch` @`0x4bccd0` 均经此转发器（U-022；本规格不展开 DOT） |
| `Character.bqp` | `0x6a24e0` | 基类完整主流程（`dump.cs:379627`） |
| `Player.bqp` | `0x577970` | 覆写：非虚调用 `Character.bqp` 全透传，随后玩家侧血量变化派发与敌人直击事件 |
| `Enemy.bqp` | `0x7f62d0` | 覆写：非虚调用 `Character.bqp` 全透传，随后非死亡时上报 HP 比例回调 |

vtable 槽（基类 0x138 起，`+slot*0x10`）：`bqp`=slot18→`+0x258`（`bqq`=19→`+0x268`、`bqr`=20→`+0x278`、`brb`=23→`+0x2a8`、`bre`=25→`+0x2c8`、`brg`=27→`+0x2e8`、`brh`=28→`+0x2f8`、`bri`=29→`+0x308`、`brj`=30→`+0x318`、`bow`=10→`+0x1d8`（属性读取，MethodInfo `+0x1e0`）。【实】

### 1.2 参数（`dump.cs:379627` 声明转写）

```csharp
public virtual bool bqp(
    long damage,                       // a: 已由 xa 舍入的伤害整数；bqp 内可被 blv/blu/bqt/bma 改写
    bool crit,                         // b: 是否暴击；只透传给 brg 飘字与 bqr（不改伤害）
    DamageType damageType,             // c: int32 枚举（0=Physical,…,见 §2.6）
    int level,                         // d: 等级；只在 bqt→bqs 使用
    bool isDirect,                     // e: 直击（来自 xa 的 E.IsDirect）；控制闪避、受击动画、VFX、Player 侧事件
    Character caster,                  // f: 施法者（可为 null；决定 blv 与 Player 事件）
    ScriptableObject ability,          // g: 能力对象（可为 null；只用于 VFX 门 brb 与死亡日志 bqr）
    bool suppressTargetHitVfx)         // h: 来自 E.SuppressTargetHitVFX；只用于 VFX 门
```

- 寄存器/栈位（`Character.bqp`）：`rcx=this`、`rdx=damage`、`r8b=crit`、`r9d=dt`；栈 `d=level@[rsp+0xb0]`、`e=isDirect@[rsp+0xb8]`、`f=caster@[rsp+0xc0]`、`g=ability@[rsp+0xc8]`、`h=suppress@[rsp+0xd0]`（序言 `mov [rsp+0x18],r8b` 在压栈前写入 home 槽，后续以 `[rsp+0xa0]` 读 `crit`）。【实】
- `Player.bqp`/`Enemy.bqp` 均先按 Win64/IL2CPP 约定把 9 个入参原样重排后 `call 0x6a24e0`（Player `0x577a34`、Enemy `0x7f6365`）；`h` 在两者中均由栈上 `[rsp+0xa0]` 透传（Player 强制 `[rsp+0x48]=0` 的是多余尾部槽，非 `h`）。【实】

### 1.3 返回值 `success` 语义

| 结果 | 返回 | 证据 |
|---|---|---|
| 目标已死（`[+0x128]!=0`） | `false` | `0x6a2576 → 0x6a2bc9` |
| `bqb()` 判免伤/免疫 | `false` | `0x6a2590 → 0x6a2b7f` |
| 闪避成功（仅 `isDirect`） | `false` | `0x6a25bc..0x6a2675 → 0x6a2968` |
| 命中流程走完（含被 `bma` 全吸收、`bqq` 免死、目标死亡） | `true` | `0x6a2966 mov al,1`：全吸收 `0x6a2961→0x6a2966`、HP>0 `0x6a2b23 → 0x6a2966`、bqq/bqr/bre 后 `0x6a2b41/0x6a2b7a → 0x6a2966` |

- 返回 `true` **不等于**产生伤害/掉血：`bma` 全吸收返回 `true`（`0x6a2961` 调 `dcw(false)` 后 `0x6a2966 mov al,1`）；`bqq` 免死返回 `true`；致死也返回 `true`。调用方（`xa`）用 `success` 做后续门控（`msj`、`ep.ocj`/`c.vp`、荆棘第二发、`ged→ve`），所以 **`bma` 全吸收时首发 `success` 仍为真**；`isDirect && success` 的荆棘第二发不因全吸收而取消（第二发其余条件见 xa 规格 §2.7/§15.4）。【实（bqp 侧）；xa 侧见 `damage-effect-wl.md` §2.6/§2.7】
- 返回值与**实际掉血量**无关：实际掉血 = 入口前 HP − 返回后 HP（`Player.bqp` 即用此差值派发，`0x577a3d` 比较 `[rdi+0x118]`）。【实】
- `Enemy.bqp` 返回值 = `Character.bqp` 返回值（`0x7f636a` 保存 `al`，`0x7f63e7` 恢复）；`Player.bqp` 返回值 = `Character.bqp` 返回值（`r15b`，`0x577bae` 返回）。【实】

### 1.4 与 xa 的调用契约（摘要，详见 `docs/specs/damage-effect-wl.md` §2.5/§2.6）

- `xa` 在 §2.5 末尾调 `target.bqp((long)rounded, crit, dt, lvlArg, E.IsDirect, caster, ctx.msa, E.SuppressTargetHitVfx)`，调用点 `0x4a7486` 经 `0xeb50`；第二发（玩家荆棘）在 §2.7 经 `0xeb50` 再调一次（`0x4a79c5`）。
- `bqp` 返回后 `xa` 的后续动作（严格顺序）：`msj.AddIfNotPresent(target)`（`success && IsDirect`）→ `[target+0x128]!=0` 的移除回调 → `crit && success && caster valid` 的 `ctx.vp(target, IsDirect, (long)roundedD)` → 荆棘第二发（`success && IsDirect`）→ 收尾副作用 `ged→ve` 等。这些都在 `bqp` 之外，`bqp` 不调用 `va/ve`。【实，xa 规格 §2.6】

---

## 2. `Character.bqp` 主流程（按指令顺序）

伪代码（方括号为 RVA；`HP=this[+0x118]`、`Ctrl=this[+0x130]`、`Dead=byte[+0x128]`）：

```csharp
bool Character.bqp(long dmg, bool crit, DamageType dt, int level,
                   bool isDirect, Character caster, ScriptableObject ability, bool suppressVfx)
{
    if (Dead != 0) return false;                                   // [0x6a2576 → 0x6a2bc9]
    if (this.bqb()) {                                              // [0x6a2590] 0x6a15d0
        if (AudioManager.alive) AudioManager.dgg(0x27, false, false); // [0x6a2595..] 0x80f580
        this.brj();                                                // [+0x318] 0x6a48d0 "Immune"
        return false;                                              // [0x6a2b7f..]
    }
    if (isDirect) {                                                // [0x6a25af]
        float dodge = max(0f, (float)bk.bau(0x16, this.bow(0x16))); // f32；bow 返回 double→cvtsd2ss→maxss 0
        if (dodge > 0f) {                                          // [0x6a25f8] comiss >0
            float roll = Random.value;                             // [0x6a25ff] 0x2a3cc90，f32 [0,1)
            if (this.bpi() > roll) {                               // [0x6a2611] f32 严格 >
                this.brh();                                        // [+0x2f8] 0x6a4450 "Dodge"
                ep.ocl(this);                                      // ep static_fields+0x160，Action<Character>；null→NRE
                return false;                                      // [0x6a2675 → 0x6a2968]
            }
        }
    }
    if (caster != null && caster[+0x10] != 0)                      // 0x6a267a..；[+0x10]=UnityEngine.Object.m_CachedPtr
        dmg = caster[+0x130].blv(dmg, dt);                         // 0x6a2728 call 0x4ea3a0；Ctrl 为 null→NRE (0x366ad0)
    Ctrl = this[+0x130];                                           // 0x6a2730；Ctrl 为空→NRE（0x6a273a）
    if (Ctrl[+0x68] != 0) {                                        // 易伤标记 ncv（不检查 +0x10）
        dmg = (long)Math.Round((double)dmg * 1.3);                 // 0x6a275e cvtsi2sd；0x6a2763 mulsd [0x3763c20](double 1.3)；0x6a276b call 0xecb0；0x6a2770 cvttsd2si
    }
    if (Ctrl != null && Ctrl[+0x10] != 0)                          // 0x6a27e8..0x6a2807
        dmg = Ctrl.blu(dmg, dt);                                   // 0x6a2822 call 0x4ea060
    dmg = this.bqt(dmg, dt, level);                                // 0x6a2842 call 0x6a2c60；无条件
    dmg = max(dmg, 1);                                             // 0x6a2865 mov eax,1; 0x6a2871 cmp; 0x6a2874 cmovle
    if (Ctrl != null && Ctrl[+0x10] != 0) {                        // 0x6a28e1..0x6a2902
        bool absorbed = Ctrl.bma(ref dmg);                         // 0x6a2923 call 0x4eb0c0；ref 槽为栈上 [rsp+0x90]
        if (absorbed) {
            this.bri();                                            // 0x6a2940 [+0x308] 0x6a4690 "Absorbed"
            dmg = [rsp+0x90];                                      // 0x6a2942
            if (dmg <= 0) {                                        // 0x6a294a test rdi,rdi; 0x6a294d jg 继续
                this.hitFlash.dcw(false);                          // 0x6a2961 this[+0x150].dcw(false) 0x8040b0
                return true;                                       // 0x6a2966 mov al,1 → 0x6a2968 收尾；吸收仍算 success
            }
        }
    }
    HP = this[+0x118];                                             // 0x6a299c
    this[+0x118] = max(0, HP - dmg);                               // 0x6a298d 重载 rdi；rbp-=rdi；<=0 取 0；写回
    if (isDirect) {                                                // 0x6a29d2.. 受击动画
        if (this.boa()                                       // 0x6a29d5 [+0x188]
            && !(Time.time < this[+0x158] + this.bnz())) {     // 0x6a29f4 Time.time；0x6a2a0a [+0x178] 间隔；[+0x158] 上次时间
            if (this[+0x138] != null) this[+0x138].SetTrigger(AnimHash); // 0x6a2a67 Animator 0x29d54c0；hash 取全局对象 0x3b5f8e8（旧 `[global+0xb8]+4`）
            this[+0x158] = Time.time;                          // 0x6a2a73 写回上次触发时间
        }
    }
    this.hitFlash.dcw(false);                                      // 0x6a2a7b..0x6a2a8d 无条件
    if (isDirect && !suppressVfx) {                                // 0x6a2a92..0x6a2af4
        if (ability == null || !(ability is <AbilityDataType> && ability[+0x160] != 0))
            this.brb();                                            // 0x6a2af4 虚调 [+0x2a8] 0x6a32c0（Player 覆写 0x562a60：0.5s 节流）
    }
    this.brg(dmg, crit);                                           // 0x6a2b0b..0x6a2b19 [+0x2e8] 0x6a4220；飘字记录
    if (this[+0x118] > 0) return true;                             // 0x6a2b1b cmp; 0x6a2b23 jg 0x6a2966
    if (this.bqq()) return true;                                   // 0x6a2b2f..0x6a2b3d 虚调 [+0x268]；0x6a2b41 jne 0x6a2966
    this.bqr(dmg, dt, crit, caster, ability);                      // 0x6a2b5f call 0x14fb0 转发 → vtable+0x278；基类 ret 0，Player 0x577e10 日志
    this.bre();                                                    // 0x6a2b64..0x6a2b78 虚调 [+0x2c8] 0x6a3c20（Enemy 0x7f6690）：置 Dead=1 等
    return true;                                                   // 0x6a2b7a jmp 0x6a2966
}
```

### 2.1 逐条结论与证据

| # | 条件/动作 | 类型与数值语义 | RVA/证据 |
|---|---|---|---|
| 1 | 入口已死早退 | `Dead=byte[this+0x128]`；非 0 直接 `false`，不触发任何回调/飘字 | `0x6a2576`；`0x6a2bc9 xor al,al` |
| 2 | 免伤/免疫 `bqb` | `this.bqb()` 虚调 `0x6a15d0`（`0x6a2590`）：`Ctrl!=null && Ctrl[+0x10]!=0` 返回 `byte[Ctrl+0x6b]`(ncy)，否则 false【实】；为真时先 `AudioManager.dgg(0x27,false,false)`（若单例非空，`0x80f580`；`0x6a2b7f..0x6a2ba7`），再虚调 `brj()`（`0x6a2bc0`，+0x318，飘 "Immune"），`0x6a2bc2` 置 al=0 返回 false | `0x6a2590`、`0x6a2b7f..0x6a2bc4` |
| 3 | 闪避只在直击 | `if (!isDirect) goto`；`dodge=(float)bk.bau(0x16,this.bow(0x16))`（double 读值后 `cvtsd2ss` 转 f32），`maxss(0,·)`，`>0` 才抽样；`Random.value`（f32）；`bpi()`（`0x6a0aa0`，f32）`>` `Random.value` 严格成立→闪避；NaN 不闪（`comiss/jbe`） | `0x6a25af`–`0x6a2614`、`0x6a25ff`（`0x2a3cc90`）、`0x6a260c`（`0x6a0aa0`）、`0x6a2611` |
| 3a | 闪避成功副作用 | 虚调 `brh()`（`0x6a262a`，+0x2f8，飘 "Dodge"）；`h=ep.ocl`（`ep` 静态字段区 +0x160，`Action<Character>`），`0x6a2671` `h(this)`，空引用 NRE（`0x366ad0`）；`0x6a2673` 置 al=0，返回 false | `0x6a261c..0x6a2675`；`0x366ad0` |
| 4 | 施法者 `blv` | 条件（`0x6a26e6..0x6a270d`）：`caster!=null && caster[+0x10]!=0`（m_CachedPtr）；取 `caster[+0x130]`（ctrl，空→NRE `0x366ad0` at `0x6a2719`）；调 `blv(ctrl, dmg, dt)` @`0x4ea3a0`（`0x6a2728`）；long 结果写回 `dmg`（`0x6a272d`） | `0x6a26e6..0x6a272d`；`0x4ea3a0` |
| 5 | 易伤 ×1.3 | `Ctrl=this[+0x130]`，**Ctrl 为空→NRE**（`0x6a273a`，不检查 +0x10）；条件 `byte[Ctrl+0x68]!=0`；`dmg = cvttsd2si(Math.Round((double)dmg * 1.3d))`（`0x6a275e cvtsi2sd`、`0x6a2763 mulsd [0x3763c20]`、`0x6a276b call 0xecb0`、`0x6a2770 cvttsd2si`）；1.3 为 f64；`Math.Round` 为 .NET 默认 ToEven 返回 double；截断回 long | `0x6a2730..0x6a2770`；常量 `0x3763c20`；`0xecb0` |
| 6 | `blu` | 条件（`0x6a27e8..0x6a2807`）：`Ctrl!=null && Ctrl[+0x10]!=0`；调 `blu(ctrl,dmg,dt)` @`0x4ea060`（`0x6a2822`）；long 写回（`0x6a2827`） | `0x6a27e8..0x6a2827`；`0x4ea060` |
| 7 | `bqt` | **无条件**调 `this.bqt(dmg, dt, level)`（`0x6a2c60`）；返回 long 写回。公式见 §2.6 | `0x6a2842` |
| 8 | 下限 1 | `dmg=max(dmg,1)`（signed long；`cmovle`） | `0x6a286a`–`0x6a2871` |
| 9 | 护盾 `bma` | 条件（`0x6a28e1..0x6a2902`）：`Ctrl!=null && Ctrl[+0x10]!=0`；`bma(ctrl, &dmg)` @`0x4eb0c0`（`0x6a2923`）；返回 true 表发生吸收（**不等于** dmg 归零）；`bri()`（`0x6a2940`，+0x308 "Absorbed"）；重载 `dmg=[rsp+0x90]`（`0x6a2942`）；若 `dmg<=0`（`0x6a294a..0x6a294d`）：`this[+0x150].dcw(false)`（`0x6a2961`）并返回 true（`0x6a2966`）；否则继续扣血（部分吸收） | `0x6a28e1..0x6a298d`；`0x4eb0c0`；`0x8040b0` |
| 10 | 扣血 | `HP'=max(0, HP-dmg)`，写入 `[this+0x118]`（long）；`rdi` 从 `[rsp+0x90]` 重载（`0x6a298d`）；`rbp=[+0x118]`（`0x6a299c`） | `0x6a298d..` |
| 11 | 受击动画 | 仅 `isDirect`；`boa()`（`0x6a29d5`，+0x188）为真且 `Time.time >= this[+0x158]+this.bnz()`（`0x6a2a0a`，+0x178，float 间隔）时：若 Animator（`[+0x138]`）非空 `SetTrigger(id)`（`0x6a2a67`；id=全局 `0x3b5f8e8` 的 int，`0x6a2a64`；全局对象未名），并写 `this[+0x158]=Time.time`（`0x6a2a73`）。`[+0x158]` 在本函数只写不读（除本次比较） | `0x6a29d2..0x6a2a7b`；`0x2a57d00`（Time.time）、`0x29d54c0`（SetTrigger） |
| 12 | 受击闪白关 | 无条件 `this[+0x150].dcw(false)`（`0x6a2a7b..0x6a2a8d`，`HitFlash`；空→NRE）；闪避成功分支不经过此处；全吸收早退路径在 `0x6a2961` 单独调用一次 | `0x6a2a7b`、`0x8040b0` |
| 13 | 受击 VFX 门 `brb` | 仅 `isDirect && !suppressVfx`（`0x6a2a92` 起）；`ability==null` → 调 `this.brb()`；否则若 `ability` 为某特定 `AbilityData` 子类（类令牌（绝对地址 `0x3b59248`，旧 `[rip+0x34941f6]`），**类型名未解析**）且 `byte[ability+0x160]!=0` → 跳过；其余 → 调 `brb()`（`0x6a2af4`） | `0x6a2a92..0x6a2af4`；`+0x2a8` |
| 14 | 飘字记录 `brg` | 无条件 `this.brg(dmg, crit)`（`0x6a2b0b..0x6a2b19`；+0x2e8，`0x6a4220`；Player 覆写 `0x577be0`）；只读 `dmg`、`crit`，不写伤害 | `0x6a2af6..0x6a2b19` |
| 15 | 存活返回 | `HP>0` → `true`（`0x6a2b1b` cmp；`0x6a2b23 jg 0x6a2966`，`0x6a2966 mov al,1`） | `0x6a2b1b..0x6a2b23` |
| 16 | 免死 `bqq` | `0x6a2b2f..0x6a2b3d` 虚调 `bqq()`（+0x268）：基类恒 false；Player 遍历回调列表；Enemy 条件性把 HP 拉回 1。`0x6a2b41 jne 0x6a2966` → true 时直接返回 true（跳过 bqr/bre） | `0x6a2b29..0x6a2b41`；`0x7f6410`、`0x561430`、`0x42e020` |
| 17 | 致死回调 `bqr` | `0x6a2b5f call 0x14fb0(this,dmg,dt,crit,caster,ability)` 是转发器 → `vtable[+0x278]`；`Character.bqr`=`0x437c50`（`xor al,al; ret`）；`Enemy` 未覆写→空；`Player.bqr`=`0x577e10`（本地化日志，无伤害写回） | `0x6a2b47..0x6a2b5f`、`0x14fb0`、`0x437c50`、`0x577e10` |
| 18 | 死亡处理 `bre` | `0x6a2b64..0x6a2b78` 虚调 `bre()`（+0x2c8，MethodInfo `+0x2d0`）：Character `0x6a3c20` 置 `Dead=1` + 动画/闪白/状态清理；Enemy `0x7f6690` 先清 `[+0x23c]` 再调基类 + 冻结尸体；Player 用基类。bre 之后 `0x6a2b7a jmp 0x6a2966` 返回 true | `0x6a2b64..0x6a2b7a`、`0x6a3c20`、`0x7f6690` |

> 注：第 5 步对 `Ctrl` 只做非空断言（`0x6a2730..0x6a273a`，空则 NRE），不检查 `[+0x10]`；第 4/6/9 步还会检查 `caster[+0x10]`/`Ctrl[+0x10]`（Unity 对象存活）。这是原指令的实际差异。【实】
> 注：闪避率读取了两次——`0x6a25bc` 的 `bau(0x16,bow(0x16))` 仅用于 `>0` 早退（`maxss(0,·)`），`0x6a260c` 的 `bpi()` 再读同一槽得到比较值（`max(0,(float)bau(0x16,·))`）。若两次读取间状态不变，二者相等；实现按两次读取的语义保留。【实】

### 2.2 返回值路径汇总（实现者按此对齐）

- `false`：①入口已死；②`bqb()` 真；③闪避成功。
- `true`：其余全部（含 `bma` 吸收后 `dmg<=0`、`bqq` 返回真、正常死亡、存活）。
- 副作用/状态：`+0x128` 仅在 `bre()` 中置 1（死亡且未被 `bqq` 拦截）；`+0x118` 为 `max(0, HP-dmg)`；`+0x158` 更新仅在满足 `isDirect && boa() && 间隔已到`。

### 2.3 无伤害改写的分支

- `crit` 不参与任何伤害计算/门控；只在 `brg` 飘字样式与 `bqr` 日志中使用。【实】
- `isDirect` 影响：闪避、受击动画、VFX 门、`Player.bqp` 的敌人直击事件；不影响 `blv/1.3/blu/bqt/max1/bma/扣血/bqq/bqr/bre`。【实】
- `suppressVfx` 只影响 VFX 门 `brb`；不影响其他。【实】
- `level` 只进 `bqt`（进而 `bqs`）【实】；`caster` 只用于 `blv` 条件与 `Player.bqp` 事件/`bqr` 日志【实】；`ability` 只用于 VFX 门类型判断与 `bqr` 日志【实】。

---

## 3. 直接依赖子函数与闭合度

### 3.1 本文件新闭合（Character 本类）

| 符号 | RVA | 语义 | 状态 |
|---|---|---|---|
| `Character.bqp` | `0x6a24e0` | §2 全流程、返回语义、各分支 | 【实】主流程；表现层细节见 §8 |
| `Character.bqs` | `0x6a2be0` | `level=max(1,level)`；`dt==0(Physical)` 取槽 `8`（Armor），否则槽 `9`（MagicResist）；`x=(float)bk.bau(slot, bow(slot))`（double→f32→double）；返回 `x/(x+50.0*(double)level)`（`50.0` @`0x3763ce8`；`mulsd`） | 【实】 |
| `Character.bqt` | `0x6a2c60` | 四项减伤；公式见 §2.6；类型槽：`Phys→0x33`、`Fire→0x34`、`Cold→0x35`、`Lightning→0x36`、`Poison→0x31`、`Arcane→0x37`、其他→`0x33`（跳转表 `0x6a2e94`，`dt>5` 落默认）；`r/s` 为 f32 读数且各夹 [0,1] 后提升 double；`f` 为 f64 读数；最终 `max(0, trunc)`、NaN→0 | 【实】公式与类型；`bau/bas` 表值见 `wl-children §1`（U-014 已闭合）；属性合成 U-030 |
| `Character.bpi` | `0x6a0aa0` | `max(0f, (float)bk.bau(0x16, bow(0x16)))`（f32）；闪避率 | 【实】槽位/公式；`bau(0x16)` 表值【未】 |
| `Character.bqb` | `0x6a15d0` | `Ctrl!=null && Ctrl[+0x10]!=0` → `byte[Ctrl+0x6b]`(ncy)，否则 false；bqp 免伤/免疫门 | 【实】 |
| `Character.bpg` | `0x6a0a60` | `(float)bk.bau(5, bow(5))`（暴伤属性读取）；**bqp 不调用**，归 xa 侧 | 【实】（仅登记） |
| `Character.bqg` | `0x6a1b40` | 暴击率链（`bau(4,bow(4))` + `ctrl.blx` + 槽 0x218 `bcg`）；**bqp 不调用** | 【实】调用链（xa 规格）；表值/子函数 U-007/U-008 |
| `Character.bqq` | `0x42e020` | 基类恒 false | 【实】 |
| `Character.bqr` | `0x437c50` | 基类 `ret 0`（空） | 【实】 |
| `Character.brb` | `0x6a32c0` | 基类受击 VFX：OnHitVFXPrefab `[+0x100]`、Transform `[+0x110]`、`GroundTileSpawner.dce` @`0x8022f0`、`CombatVFX.cen` @`0x790fd0` 等；内部资源细节不展开 | 调用已证【实】；表现细节【未】 |
| `Character.brg` | `0x6a4220` | 受击飘字：读 `this[+0x108]`(Transform neg) 的 GameObject；主题/配色全局；构造屏幕坐标/缩放；`ku.fsm(dmg)` @`0x543ec0` 转字符串；`PopupTextManager.epu` @`0x4fe4b0`（crit 选颜色/参数）；不写伤害 | 【实】无伤害写回；UI 细节【未】 |
| `Character.bre` | `0x6a3c20` | 死亡标记与清理：`byte[this+0x128]=1`（`0x6a3ce2`）；Animator.SetBool(全局哈希,true)（`0x29d53e0`）；HitFlash 停协程 `ddb/ddc`（`0x804370/0x804880`）；`Array.Clear(this[+0x168] StatusesAtDeath)`；遍历 controller 调 `StatusEffectController.blm(bool)` @`0x4e8bd0`；其余未拆 | 置 `Dead` 与调用点【实】；清理细节【未】 |
| `Character.brh/bri/brj` | `0x6a4450` / `0x6a4690` / `0x6a48d0` | 受击文字："Dodge"/"Absorbed"/"Immune"（`UI.Dodge/UI.Absorbed/UI.Immune` 经 `rx.kja` @`0x48d490` 本地化）；PopupTextManager 飘字；纯表现 | 【实】无伤害写回；样式细节【未】 |
| `Character.boa`（旧名；新名未核） | — | 受击动画开关虚谓词（槽 +0x188，`bqp` 在 `0x6a29d5` 调用） | 【未】函数体/新名 |
| `Character.bnz`（旧名；新名未核） | — | 受击动画间隔 float（槽 +0x178，`0x6a2a0a` 读取） | 【未】函数体/新名/常量 |
| `Character.boy/bow` | — | 属性合成/原始值读取（`bow` 返回 double）；bqp 经 `bqt/bqs/bpi` 间接使用 | 包装【实】；`boy` 基础/装备/buff 累加【未】(U-030) |

### 3.2 状态层（bqp 只调用入口）

| 符号 | RVA | bqp 中的调用条件 | 闭合度 |
|---|---|---|---|
| `StatusEffectController.blv` | `0x4ea3a0` | `caster!=null && caster[+0x10]!=0`；`blv(ctrl,dmg,dt)->long`（攻方增伤/改伤） | 循环骨架【实】（U-012）；逐状态行为明细【未】(U-012/U-021) |
| `StatusEffectController.blu` | `0x4ea060` | `Ctrl!=null && Ctrl[+0x10]!=0`；`blu(ctrl,dmg,dt)->long`（守方减伤） | 同上【未明细】 |
| `StatusEffectController.bma` | `0x4eb0c0` | `Ctrl!=null && Ctrl[+0x10]!=0`；`bma(ctrl, ref long dmg)->bool`；逆序遍历、`ShieldBehavior` 取 `bn+0x78`、`absorb=min(shield,*refDamage)`、归零 `bkz` 移除；返回 true 仅表发生吸收 | 签名/返回/吸收调用点【实】；逐行为明细【未】(U-012) |
| `Character.bqb` | `0x6a15d0` | 入口；见 §3.1 | 【实】 |
| `bk.bau` | `0x4b9770` | `bqt/bqs/bpi` 以及 `Enemy.bqp`/`Player.git`；签名 `double bk.bau(int32 slot, double value, MethodInfo)`；包装含上限/NaN 处理 | 包装签名【实】；`bk.bas` 上限表见 `wl-children §1`（U-014 已闭合） |
| `bk.bas` | — | `bau` 内上限映射 | 【实·体】`wl-children §1`（U-014 已闭合） |
| `Math.Round` | `0xecb0` | ×1.3 后取整（double→double，默认 ToEven） | 【实】（调用点） |
| `UnityEngine.Random.value` | `0x2a3cc90` | 闪避抽样；f32；每次命中消费一次随机数（仅当 `dodge>0` 时） | 【实】（调用点） |
| `AudioManager.dgg` | `0x80f580` | `bqb()` 真时（`0x27,false,false`），单例非空才调 | 【实】（调用点） |
| `PopupTextManager.epu` | `0x4fe4b0` | `brh/bri/brj/brg` 飘字 | 【实】（调用点）；内部【未】 |

### 3.3 事件中心 `ep`（旧 `eo`；静态类，`dump.cs:390442`，TypeDefIndex 6011）

访问模式：`rax=[rip+X]` 取 `Il2CppClass*`；`[rax+0xb8]` 为静态字段区；`[class+0xe4]` 为类初始化标志，未初始化调 `0x3725b0`；空委托调用走 `0x366ad0`（NRE）。

| 字段 | 偏移 | 类型 | bqp 流程中的触发 |
|---|---|---|---|
| `ocl` | `+0x160` | `Action<Character>` | `Character.bqp` 闪避成功：`ocl(this)`（**仅 isDirect 且闪避**，非 crit 门控） |
| `ocm` | `+0x168` | `Action<Enemy, AbilityData>`（第二参为对象；实参按类型令牌判为某 AbilityData 子类，否则 null） | `Player.bqp`：`isDirect && success && Player 未死 && caster is Enemy`；`ocm(caster, abilityOrNull)`；**非 crit 门控** |
| `ocq` | `+0x188` | `Action`（无参） | `Player.bqp`：HP 发生变化（旧≠新）后，`git` 之后 |
| `oct` | `+0x1A0` | `Action<long>` | `Player.bqp`：同上，参数 `oldHP-newHP`（实际掉血 long） |
| `ocp` | `+0x180` | `private static bool` | `ep.dbn()` @`0x7fce40` 置 true（Player HP 变化路径） |
| `ocj` | `+0x150` | `Action<Character,Character,AbilityData,bool,long>` | **bqp 不触发**；`xa` 在 `crit && success && caster valid` 时调 `ctx.vp(target, IsDirect, roundedD)`，其内部转调本事件（xa 规格 §2.6/§15.2） |

> `ep.ocl` 的委托形参仅 `Character`（`ocl(this)` 传当前受击者）；`ep.ocm` 的调用寄存器为 `rdx=caster`、`r8=abilityOrNull`（`0x577b95..0x577ba7`）。【实】

---

## 4. `Player.bqp` 覆写（`0x577970`）

顺序（`Player__bqa.asm`）：

1. 序言保存 `rbx=this`；非虚 `call 0x6a24e0 Character.bqp`，9 参原样（`h` 取 `[rsp+0xa0]`；`[rsp+0x48]` 写 0 属多余槽）。【实】
2. `result = al`（`r15b`）；`oldHP = [rdi+0x118]`（在 base 调用前取，`0x5779f9`）；base 返回后比较 `[rdi+0x118]` 与 `oldHP`（`0x577a3d`）。
3. **若 HP 变化**（`0x577a4a` 起）：
   - `lost = oldHP - nowHP`（`rbp`，long；实际扣血，`0x577a4a`）——**注意不是入参 `dmg`**；
   - `Player.git(this, false)`（`0x57a140`）：刷新面板/UI 聚合并 invoke 面板委托（无伤害算术语义，具体对象【未】）；
   - `ep.dbn()`（`0x7fce40`，置 `ocp=true`）；
   - `ep.ocq`（+0x188）：若非空 `Invoke()`；空→NRE（`0x577a8e`）；
   - `ep.oct`（+0x1A0）：若非空 `Invoke(lost)`；空→NRE（`0x577aba`）。
   - 若 HP 未变（闪避/免疫/已死/全吸收/伤害 0）：整段跳过（`0x577a44 je 0x577ad1`）。
4. **敌人直击事件**（`0x577ad1`）：条件 `isDirect && result`；且 `byte[this+0x128]==0`（玩家未死）；`caster!=null`；`caster` 类型 == 类令牌（绝对地址 `0x3b59330`，旧 `[rip+0x35c0e8d]`；推断 `Enemy`）；`this[+0x168]`（`ep.ocm`）非空。第二参：若 `ability!=null` 且类型 == 令牌（绝对地址 `0x3b59248`，旧 `[rip+0x35c0c94]`；推断某 `AbilityData` 子类）则传 `ability`，否则传 null；调 `ocm(caster, abilityOrNull)`。空委托→NRE（`0x577bcb`）。【实（分支/令牌）；类型名推断】
5. 返回 `r15b`（base 的 `success`）。【实】

- **改写差异**：`Player.bqp` 不改伤害/HP，只观察 base 结果并派发事件；HP 变化时**无论 base 返回 true/false** 都会派发（base 只有闪避/免疫/已死返回 false，这些均不改 HP，故实际等价于「有掉血才派发」）。【实】
- `Player.bqq`（`0x561430`）：`List<Func<bool>> pxt`（`dump.cs:403784`，字段 `+0x3E0`；旧字段 `ppe`/`+0x3D0`）逐项无参 `Invoke`；任一 true → true。免死回调列表（不屈/复活类天赋等，具体条目【未】）。【实】
- `Player.bqr`（`0x577e10`）：本地化死亡/暴击日志（`UI.Log.Death`/`UI.Log.Crit`、`"(Lv. "`/`")"`；caster 为 Enemy 时取 `Enemy.cuz`、`fj.dle`、`rx.kja`；`String.Concat`），末尾 `ic.emy(string, Color, int)` @`0x4f6d80` 写战斗日志；无伤害/HP 写回。【实】文本细节【未】。
- `Player.brb`（`0x562a60`）：0.5s 节流包装（读静态缓存时间；`comiss` 0.5f；满足 `now > last + 0.5` 才尾调 `Character.brb` 并更新时间；否则直接返回）。【实】；缓存变量/初值【未】。
- `Player.brg`（`0x577be0`）：覆写受击飘字（未读，标【未】）。
- `Player.bqq` 与 `Enemy.bqq` 均为虚槽 +0x268 覆写；Player 不覆写 `bre`、`brh/bri/brj`（用基类）。

## 4.1 `Enemy.bqp` 覆写（`0x7f62d0`）

1. 序言保存 `rbx=this`；非虚 `call 0x6a24e0`（`0x7f6365`），9 参透传：`level=[rsp+0x80]`、`isDirect=[rsp+0x88]`、`caster=[rsp+0x90]`、`ability=[rsp+0x98]`、`h=[rsp+0xa0]`；`[rsp+0x48]=0` 属多余槽。返回 `al` 存 `edi`（`0x7f636a`）。【实】
2. `0x7f636a`：`cmp byte [rbx+0x128],0; jne 返回`（已死则跳过回调，直接返回 base 的 success）。【实】
3. 未死：取 `bow(7)`（MaxHealth，虚槽 +0x1d8/+0x1e0）为 double；`bk.bau(7, value)`（double）；`cvttsd2si rax, xmm0` → MaxHealth 整数（截断）。若 `rax>0`：`ratio = (float)((double)[rbx+0x118] / (double)rax)`（`cvtsi2sd`、`divsd`、`cvtpd2ps`，f32）；否则 `ratio=0f`（`0x7f63ca xorps xmm3,xmm3`）。【实】
4. `r8=[rbx+0x1f0]`（`mj nrc` 委托）；非空时：`rdx=[rip+0x3b37510]`（MethodInfo）、`ecx=0`、`call 0x16cb0`（IL2CPP 委托调用 helper），浮点参数 `xmm3=ratio` 为 f32 → 即带一个 float 参数的回调（形参名/用途推断为 HP 比例更新/血条，【未】）；空→NRE（`0x366ad0`）。【实（调用形态）；用途/签名名推断】
5. 返回 `edi`（base success）。不改伤害/HP。【实】
6. `Enemy.bqq`（`0x7f6410`）：`r=[this+0x1f8]`（Character 关联角色；空→NRE `0x366ad0`）；若 `byte[r+0x128]!=0`（关联角色已死）→ `this[+0x118]=1`（HP=1，qword）且返回 true；否则 false。【实】→ **bqp 中**：致死（HP 归 0）后 `bqq()` 为真 → `bqp` 直接返回 true（跳过 `bqr`【Enemy 本为空】与 `bre`【不置 `[+0x128]`】）；敌人保留 1 HP，且**其自身 `[+0x128]` 仍为 0**；`success` 仍 true。**注意**：此时实际掉血 = oldHP − 1，并非完整 `dmg`。
7. `Enemy.bqr` 未覆写 → 基类 `ret 0`（无死亡日志）。
8. `Enemy.bre`（`0x7f6690`）：先 `dword[this+0x23c]=0`，`call Character.bre`（置 `Dead=1`+清理），再取 Transform/`"FreezeCorpse"` 做冻结尸体表现（后半未拆，表现层）。【实（前两段）】

## 4.2 三实现对照

| 项 | Character | Player | Enemy |
|---|---|---|---|
| `bqp` 自身逻辑 | 完整主流程 | base 后：HP 差值→`git`/`ep.dbn`/`ocq`/`oct`；`isDirect&&success&&未死&&caster is Enemy`→`ocm` | base 后：未死→HP/MaxHP 比例 f32 回调 `+0x1F0` |
| `bqq` (+0x268) | `ret 0`（false） | 遍历 `+0x3E0` 免死回调列表 | `+0x1F8` 关联角色已死→HP=1,true |
| `bqr` (+0x278) | `ret 0` | 本地化日志→战斗日志（无伤害） | 继承 `ret 0` |
| `bre` (+0x2c8) | 置 Dead=1+清理 | 继承基类 | 清 `+0x23C` + 基类 + 冻结表现 |
| `brb` (+0x2a8) | 受击 VFX | 0.5s 节流→基类 | 继承基类 |
| `brg` (+0x2e8) | 飘字 | 覆盖（未读） | 继承基类 |
| 读 HP | `[+0x118]` long | 同 + 差值 | 同 + 比例 |

---

## 5. 与 `xa` 的边界：额外 `bpl(0.3)+bpz/bqn` 对是否来自 bqp？

**结论：不是 `Character.bqp` / `Player.bqp` / `Enemy.bqp` 产生的。【实（否定，新构建复核）；来源归属未决】**
（本节表述沿用新名：`bpl`=旧 `bov`，`bqk`=旧 `bpv`，`bqn`=旧 `bpy`；旧 `bpz` 的新名尚未核对，保留旧名。）

证据：
1. 三个实现的静态调用表已重新枚举（新 `.audit/rebuild-bqa/newasm/` 与 `diff_all.out`）：bqp 体内**没有任何** `bpl`（Character `0x6a0b70` / Player `0x5778a0`，旧 `bov`）、`bqk`（Character `0x6a1e00`，旧 `bpv`，槽 +0x228）、`bqn`（Character `0x6a2390`，旧 `bpy`，槽 +0x238）、`bpz`（旧名，槽 +0x248，新名未核）调用。旧版结论在新构建的逐指令 diff 下保持不变。
2. `crit` 在 bqp 内没有分支：仅 `brg(dmg,crit)`（飘字）与 `bqr(...crit...)`（日志）；所有副作用均为非 crit 门控（`ep.ocl` 闪避、`ep.ocm` 敌人直击玩家、`ep.ocq/oct` 玩家掉血、`brg`）。
3. `xa`（旧 `wl`）中 `crit && success` 唯一后续动作是 `ctx.vp(...)`（`c.vp` @`0x4a0640`，旧 `c.va` @`0x49f160`，内部转调 `ep.ocj`，wl/xa 规格 §2.6）；`ep.ocj`（`+0x150`，旧 `eo.nvt` `+0x148`）的订阅者（在 `ep+0x150` 上注册的处理器）不在 bqp 内，**最可能**是额外 `bpl(0)+bpl(0.3)+bpz/bqn` 对的发生处（例如暴击后追加一次 `vn→bqp` 之外的派生记录/伤害预览）。但订阅函数未定位，**标【未】**。
4. `StatusEffectController.bkn`（旧名，旧 RVA `0x4e5530`，新名/新 RVA 未核；旧调用点 `0x4e5b53`）只调 `caster` 的 `bqn`（旧 `bpy`，槽 +0x238）不调 `bpz`（槽 +0x248），不足以构成「bpz+bqn 对」；`bpz` 的 6 个引用者中 `Character.bqn` 会同时读 `bpz`/`bqn`——是否由 `ep.ocj` 某订阅者经 `Character.bqn` 触发，待打点。**未决**。
5. 因此对拍中的额外记录：实现时**不要**在 bqp 里补发；作为 xa 之后的事件后置层，交给 `ep.ocj` 订阅侧建模；当前应以「bqp 不改写、不额外产生 bqp 入口」为准。

> 已定的受击层边界：`bqp` 是**唯一**通过 `0xeb50`（旧 `0xea80`）进入的伤害入口（直击两发、DOT tick `bcg`、引爆 `bch` 均经它；新构建直接调用点：`xa` `0x4a7486`、`0x4a79c5`，`StatScaledDamageEffect.xa` `0x4b8a38`，DOT `bcg` `0x4bcc3b`、`bch` `0x4bd0d4`）；`Enemy.cwf`（处决，旧 RVA `0x7dea50`，新名未核）绕过 `bqp` 直接写 HP（U-019）；`bqq` 免死会截断实际掉血；`bma` 可部分/全额吸收。见 §6/§7。

---

## 6. `bqt` 四项减伤精确公式（f32/f64 口径）

```text
输入: long dmg, DamageType dt, int level
1) d = bqs(dt, level):
     lvl = max(1, level)                         // int
     slot = (dt == 0) ? 8 : 9                    // 0=Physical→Armor(8)，其余→MagicResist(9)
     x = (float) bk.bau(slot, bow(slot))         // bau 返回 double；cvtsd2ss 转 f32；cvtps2pd 再转 double
     d = x / (x + 50.0 * (double)lvl)            // f64；50.0 @0x3763ce8
2) v = (1.0 - d) * (double)dmg                   // f64；xmm8
3) typeSlot = table[dt]（dt<=5）else 0x33       // 0x33 Phys / 0x34 Fire / 0x35 Cold / 0x36 Lightning / 0x31 Poison / 0x37 Arcane
   r = clamp01_f32( (float) bk.bau(typeSlot, bow(typeSlot)) )   // double→f32 后在 f32 夹 [0,1]；NaN 透传
   v = (1.0 - (double)r) * v                    // f32 结果 cvtps2pd 后再参与 f64
4) s = clamp01_f32( (float) bk.bau(0x40, bow(0x40)) )
   v = (1.0 - (double)s) * v
5) f = bk.bau(0x42, bow(0x42))                   // f64，不转 f32；仅保留“>0 且有限”的值，否则取 0
   v = v - f
6) if (v <= 0 || !finite(v)) return 0            // 0 即 long 0；NaN/溢出保护见 0x6a2e47..0x6a2e64
   return (long)v                                // cvttsd2si 向零截断
```

- 乘法结合顺序为 `(((1-d)*dmg)*(1-r))*(1-s) - f`（f64 逐步舍入），实现必须按此顺序，不可合并成 `(1-...)*(1-...)` 一次乘。【实】
- `r` 与 `s` 在 `bqt` 内以 **f32** 夹取，但参与运算前已提升为 f64；`d` 与 `f` 直接 f64。`bpi` 的闪避率同为 f32（`maxss`）。【实】
- 若 `damage<=0` 进入：`(1-d)*damage` 为负/零，经 `-f` 后返回 0 → 然后 `bqp` 下限 `max(dmg,1)` 把它抬到 1。即 `bqt` 返回 0 时最终仍至少扣 1（若未被 bma 吸收）。【推，由指令顺序】
- `dt` 的取值范围：`dt==0` 走 Armor，`dt∈{1..5}` 走类型槽，其他值走默认 0x33（且 `bqs` 取 MagicResist）。【实】

---

## 7. 运行时切面建议（`rt`，供实现/Probe 消费）

建议在受击层暴露以下回调/记录点（字段名可随内核契约调整，语义以此为准）：

### 7.1 每次 `bqp` 调用（含未生效）

| 切面 | 参数 | 用途 |
|---|---|---|
| `bqp_enter` | `targetId, targetClass(Character/Player/Enemy), damage(long), crit, dt, level, isDirect, casterId, abilityId, suppressVfx, hpBefore, deadBefore, ctrlVulnerable, ctrlImmune, hpMax` | 对齐入参（xa 舍入后的 long）、入口状态；判定 3 个 false 分支 |
| `bqp_branch` | `step: dead|immune|dodge|blv|vuln13|blu|bqt|max1|bma|hp|anim|hitflash|vfx|brg|bqq|bqr|bre`, `in/out(long or float)` | 复算每一步转写；`blv/blu/bma` 可记录入/出 |
| `bqp_dodge` | `chance(f32 粗值), roll(f32), bpi(f32), evaded` | 复算闪避；注意 `dodge<=0` 不抽随机 |
| `bqp_vuln` | `dmgBefore(int64), dmgAfter(int64)` | 复算 `Round(dmg*1.3)`（double） |
| `bqp_bqt` | `dmgIn, dmgOut, level, dt` | 复算 §6；如需同时记录 `b`, `r`, `s`, `f` 则由 rt 子调用 `bau` 捕获 |
| `bqp_bma` | `damageIn, damageOut, absorbed(bool)` | 区分全吸收/部分吸收/未吸收 |
| `bqp_hp` | `oldHp, newHp, actualLoss=old-new` | 真实掉血（`Player.bqp` 的 `oct` 同值） |
| `bqp_exit` | `result(bool), hpAfter, deadAfter, deathHandledBy: none|bqq|bqr+bre` | 对齐 xa 的 `success` 与后续门控 |
| `bqp_extra`（仅 `Player.bqp`） | `hpChanged, lost, nwaCalled, nwdCalled(amount), nvwCalled(casterId, abilityOrNull)`、`dead` 检查 | 复算玩家侧事件 |
| `bqp_extra`（仅 `Enemy.bqp`） | `ratio(f32), callbackPresent, callbackResultArg` | 复算敌人 HP 比例回调 |

### 7.2 状态与表现（与数值解耦，仅断言调用/参数）

- `status_blv/blu`（controller, dmgIn, dt, dmgOut, 逐行为实例/返回）——U-012 需要。
- `status_bma`（controller, dmgIn, dmgOut, absorbed, 逐护盾项 shield/absorb/removed）。
- `status_bqb`（controller, flag0x6B, immune）。
- `popup`（type: dodge/absorb/immune/hit, target, amount, crit）。
- `vfx_hit`（target, ability, skippedByGate, throttledBy0.5s）；`anim_hit`（target, triggered, interval, lastTime）。
- `death`（target, class, bqrCalled, breCalled, deadFlagBefore/After, bqqResult, hpAfter）。
- `ep_event`（name: ocl/ocm/ocq/oct/ocj, args, subscriberCount）——验证 §5；对额外 `bpl(0.3)+bpz/bqn`：在 `xa` 的 `bqp` 返回后打点 `ctx.vp` 入口与 `ep.ocj` 各订阅者的 `bpl/bpz/bqn` 调用，并记录调用栈返回地址。

### 7.3 复算输入的最小集

`target` 的 HP/Dead/Controller 标志(+0x68,+0x6B)/controller 列表；`caster` 的存活与 controller；`level`、`dt`、`isDirect`、`crit`、`suppressVfx`；`Random.value` 抽样值；`bau` 对槽 `5/8/9/0x16/0x31/0x33..0x37/0x40/0x42` 的返回值（或原始属性）；`bma` 逐护盾吸收序列；`bqq` 结果。**仅记录最终 HP 无法反推**：`blv/blu/bqt/bma` 的中间 long 各自 `cvttsd2si` 截断，且 `Round(dmg*1.3)` 有舍入。

---

## 8. 未决缺口清单

| # | 缺口 | 归属 | 影响 | 需要的证据 |
|---|---|---|---|---|
| G-01 | 额外 `bpl(0)+bpl(0.3)+bpz/bqn` 对的调用者（`ep.ocj` 订阅函数/其他后置层） | xa 之后 | 对拍多出记录无法归因 | 打点 `ep.ocj` 订阅者调用栈、`bpl/bpz/bqn` 入口；见 §5 |
| G-02 | `blv/blu/bma` 逐状态贡献、`ShieldBehavior` 字段、`bla` 其余标志字节 | 状态层（U-012/U-021） | 无法重算攻守增减伤与吸收 | 状态行为子类反汇编+rt 逐项记录 |
| G-03 | `boy` 属性合成（Player/Enemy）；`bk.bau/bk.bas` 上限表已闭合（`wl-children §1`，U-014 closed） | 属性层（U-030） | `bqt/bqs/bpi/Enemy.bqp` 数值不到最终值 | 反汇编 `boy/bow`、`fvh` 等 |
| G-04 | `ep.ocl/ocm/ocq/oct/ocj` 各订阅者身份及语义（尤其 `ocl` 的闪避后效果、`ocm` 的敌人命中玩家效果） | 事件层 | 受击后续效果无法建模 | 运行时记录订阅注册与调用栈 |
| G-05 | `brg`（及 `Player.brg 0x577be0`）飘字格式/颜色/暴击切换细节 | 表现层 | 不影响数值 | 需要时再拆 |
| G-06 | `brb` 的 VFX 资源细节（OnHitVFXPrefab、GroundTileSpawner.dce、CombatVFX.cen）；`Player.brb` 静态缓存变量与初值 | 表现层 | 不影响数值 | 需要时再拆 |
| G-07 | `bre` 清理细节（HitFlash 协程、blm 遍历、Enemy 冻结表现） | 表现层/状态层 | 不影响伤害；可能影响死亡后状态 | 需要时再拆 |
| G-08 | `bqr` 日志文本与 `Player.bqr` 文本模板 | 表现层 | 不影响数值 | 需要时再拆 |
| G-09 | 受击动画 `boa/bnz`（旧名，新名未核）函数体、间隔数值、`[+0x158]` 初值、Animator 触发 hash 全局来源 `0x3b5f8e8`（旧 `[global+0xb8]+4`） | 表现层 | 不影响数值 | 反汇编 |
| G-10 | VFX 门里的 AbilityData 子类类型令牌（`0x3b59248`；`bqp` 指令 `0x6a2aab`；旧 `0x698d2b`）与 `ability[+0x160]` 语义 | 表现层 | 不影响数值 | 反汇编/类型名解析 |
| G-11 | `Enemy.bqp` `+0x1F0` 委托目标函数与形参名（推断 `Action<float>` 比例回调） | 表现层/UI | 不影响数值 | 反汇编委托赋值点 |
| G-12 | `Player.git` 刷新对象身份及面板字段（`+0x50..0x88`） | UI/聚合层 | 不影响 bqp 数值 | 反汇编/运行时 |
| G-13 | `Player.bqq` 的 `+0x3E0`（旧 `+0x3D0`）免死回调列表注册者（哪些天赋/装备） | 数据/状态层 | 免死触发条件无法静态枚举 | 反汇编注册点与 SO 数据 |
| G-14 | `bqb` 的 `controller+0x6B`(ncy) 与易伤 `+0x68`(ncv) 的写入来源（`bla` 标志） | 状态层（U-021） | 免疫/易伤何时生效 | 状态层规格 |
| G-15 | `Character.bow/boy` 虚实现（Player/Enemy）未逐项拆 | 属性层（U-030） | 见 G-03 | 反汇编 |
| G-16 | `[+0x128]` 是否也被其他路径（非 `bre`）置 1 / 清除；`Enemy.bqp` 的已死跳过与 `Enemy.cwf`（新名未核）处决后的交互 | 生命周期（U-019/U-023） | `success` 与死亡分支判定 | 对 `+0x128` 写入点全量审计；运行时 |
| G-17 | DOT tick（`bcg`）与引爆（`bch`）传入 bqp 的 `isDirect`/`suppressVfx`/`crit`/`caster`/`ability`（xa 规格记 tick 置 0 表现位） | DOT 入口（U-022） | 受击层对 DOT 的行为（不闪避、不播动画/VFX、无 crit）需以实参为准 | DOT 反汇编+rt |

---

## 9. 证据索引

- 新构建反汇编与对照（本仓 `.audit/rebuild-bqa/`）：
  - `newasm/577970_Player_bqp.asm`、`newasm/6a24e0_Character_bqp.asm`、`newasm/7f62d0_Enemy_bqp.asm`、`newasm/ea80_unknown.asm`（新转发器 `0xeb50`）、`newasm/14f50_unknown.asm`（新致死转发器 `0x14fb0`）
  - `diff_all.out`（全函数规范化 diff）、`addr_map.json`（旧→新 RVA 映射）、`callmap.tsv`（调用目标映射）、`alias_map.tsv`（签名匹配的别名）、`character-bqa.old.md`（旧版规格备份）
  - 旧基线反汇编：`.audit/spec-bqa/`（`Character__bqa.asm` 等，文件名保持旧符号）
- 新 `dump.cs`：`Character.bqp` 声明 379627；`Enemy.bqp` 389800；`Player.bqp` 404618；`Player.pxt` 字段 403784（`+0x3E0`）；`ep` 静态类 390442（字段 390487–390497）；`Enemy` 类 389519；`Player` 类 403690。
- wl/xa 契约：`docs/specs/damage-effect-wl.md` §2.5/§2.6/§2.7/§15.2（该文件仍用旧名 `wl/bqa/c.va`；本文以新名 `xa/bqp/c.vp` 表述，语义与旧规格一致：`bqp` 签名/参数序、`0xeb50` 转发、`success` 仅作门控、额外暴击事件不在 bqp 内）。注意新 `DamageEffect.xa` 的 RVA 从旧 `0x4a57b0` 迁到 `0x4a6c90`，`bqp` 调用点从 `0x4a5f71/0x4a64e5` 变为 `0x4a7486/0x4a79c5`；wl 规格文件尚未按新 RVA 重建（lead 另单处理）。
- 对照：`docs/recon/trace-findings.md` 额外 `bov(0.3)+bpz/bpy`（新名 `bpl/bpz/bqn`）记录、「暴击链额外记录」悬案；该悬案在本规格中定位到 bqp 之外（§5）。

## 10. 对 `docs/03-unresolved.md` 的修订

- **U-015 → closed**：`Character.bqp` 扣血后分支/返回值已闭合（本规格 §2/§4）；残余仅表现层细节（G-05..G-10）。
- **U-020 → closed**：`Enemy.bqq` 在关联角色 `[+0x1F8]` 已死（`[+0x128]!=0`）时置 HP=1、返回 true，`bqp` 随之直接返回 true（跳过 bqr/bre）；实际掉血为 oldHP−1；不改变 `success=true`。
- **U-016 → closed（2026-12-31 重锚复核）**：wl 侧第二发门控已在 `rebuild-bqa §11` 复核；`bma` 全吸收时 `bqp` 返回 true（`0x6a2966`），故首发 `success` 为真；荆棘第二发不因全吸收而取消（非「吸收→success 假」）；残余仅 `Player+0x5BC` 字段与第二发 `Player.bqk` 表语义（并入 U-004）。
- **U-022 备注**：DOT tick 与引爆经同一 `0xeb50`/`bqp` 进入，受击层对其与直击的差异仅取决于实参（`isDirect/crit/suppress`），详见 G-17；DOT 数值仍 open。
- U-012/U-021/U-030 仍 open（G-02/G-03/G-14）；U-014 已在 `wl-children §1` 闭合（`bau/bas` 上限表）。

---

## 11. 旧名→新名对照（本规格涉及符号）

| 旧名（旧 RVA） | 新名（新 RVA） | 备注 |
|---|---|---|
| 转发器 `0xea80` | 转发器 `0xeb50` | 28 指令同构 |
| `Character.bqa` `0x698760` | `Character.bqp` `0x6a24e0` | slot +0x258；389 指令，唯一字段差 +0x158→+0x160 |
| `Player.bqa` `0x56c0a0` | `Player.bqp` `0x577970` | 3 处字段偏移变化 |
| `Enemy.bqa` `0x7de8d0` | `Enemy.bqp` `0x7f62d0` | 69 指令同构 |
| `Character.bqb` `0x42d020` | `Character.bqq` `0x42e020` | 基类 stub |
| `Player.bqb` `0x555cd0` | `Player.bqq` `0x561430` | 列表字段 +0x3D0→+0x3E0 |
| `Enemy.bqb` `0x7dea10` | `Enemy.bqq` `0x7f6410` | 同构 |
| `Character.bqc` `0x436c50` | `Character.bqr` `0x437c50` | 基类 `ret 0` |
| `Player.bqc` `0x56c540` | `Player.bqr` `0x577e10` | 286 指令同构 |
| `Character.bqm` `0x699540` | `Character.brb` `0x6a32c0` | 146 指令同构 |
| `Player.bqm` `0x557300` | `Player.brb` `0x562a60` | 27 指令同构 |
| `Character.bqp` `0x699ea0` | `Character.bre` `0x6a3c20` | 264 指令同构 |
| `Enemy.bqp` `0x7dec90` | `Enemy.bre` `0x7f6690` | 旧 asm 截断 30 条；新全 105 条，前 30 同构 |
| `Character.bqr` `0x69a4a0` | `Character.brg` `0x6a4220` | 104 指令同构 |
| `Player.bqr` `0x56c310` | `Player.brg` `0x577be0` | 106 指令同构 |
| `Character.bqs/bqt/bqu` | `brh/bri/brj` `0x6a4450/0x6a4690/0x6a48d0` | 各 104 指令同构 |
| `Character.bqd` `0x698e60` | `Character.bqs` `0x6a2be0` | 32 指令同构 |
| `Character.bqe` `0x698ee0` | `Character.bqt` `0x6a2c60` | 真实 143 指令同构（旧 dump 跳转表起 `0x699114`→新 `0x6a2e94`） |
| `Character.boq` `0x696cf0` | `Character.bpg` `0x6a0a60` | 13 指令同构 |
| `Character.bos` `0x696d30` | `Character.bpi` `0x6a0aa0` | 16 指令同构 |
| `Character.bpm` `0x697850` | `Character.bqb` `0x6a15d0` | 53 指令同构 |
| `Character.bpr` `0x697dc0` | `Character.bqg` `0x6a1b40` | 87 指令同构 |
| `Character.bov` `0x696e00` / `Player.bov` `0x56bfd0` | `Character.bpl` `0x6a0b70` / `Player.bpl` `0x5778a0` | 别名表 `CalcDamage` |
| `Character.bpv` `0x698080` | `Character.bqk` `0x6a1e00` | 槽 +0x228；`ConditionalDamagePool` |
| `Character.bpy` `0x698610` | `Character.bqn` `0x6a2390` | 槽 +0x238；`SkillTypeDamageMultiplier` |
| `Character.boi` `0x696a20` | `Character.boy` `0x6a0790` | 槽 +0x1d8 的下一槽；`BaseFieldToStat` |
| `Character.boh`（槽 +0x1d8） | `Character.bow` `0x6a0660` | 【推】由邻接签名序列（bou/bov/bow）与 `Player.bow@0x55f5a0` 推得；未逐指令验证 |
| `Player.boh` `0x553ed0` | `Player.bow` `0x55f5a0` | 别名表 `PanelStat`（slot 10） |
| `bj.baf` `0x4b8290` / `bj.bad` `0x4b81c0` | `bk.bau` `0x4b9770` / `bk.bas` `0x4b96a0` | 别名表 `StatCap.Clamp/GetCap` |
| `StatusEffectController.blg/blf/bll` | `blv/blu/bma` `0x4ea3a0/0x4ea060/0x4eb0c0` | 按调用点映射 |
| `StatusEffectController.bkx` | `blm` `0x4e8bd0` | 按调用点映射 |
| `StatusEffectController.bli` | `blx` `0x4ea990` | 按调用点映射 |
| `eo`（静态类 6006，`dump.cs:390008`） | `ep`（6011，`dump.cs:390442`） | 字段名/偏移见 §3.3 |
| `eo.nvv/nvw/nwa/nwd/nvz/nvt` | `ep.ocl/ocm/ocq/oct/ocp/ocj` | 偏移见 §3.3 |
| `eo.daq` `0x7e53a0` | `ep.dbn` `0x7fce40` | |
| `Character.brb`（旧 `bqm`）调 `0x7ea810 GroundTileSpawner.dbi` | `GroundTileSpawner.dce` `0x8022f0` | |
| `CombatVFX.cdv` `0x77ada0` | `CombatVFX.cen` `0x790fd0` | |
| `HitFlash.dca/dcf/dcg` | `HitFlash.dcw` `0x8040b0` / `ddb` `0x804370` / `ddc` `0x804880` | |
| `AudioManager.dfk` `0x7f7b50` | `AudioManager.dgg` `0x80f580` | |
| `Player.geq` `0x56e870` | `Player.git` `0x57a140` | 按调用点映射 |
| `Math.Round` `0xebe0`（旧） | `0xecb0` | 新 RVA 为按调用点/符号序推定，未单独反汇编对比（待核） |
| `DOT tick bbr` `0x4bb400` / `引爆 bbs` `0x4bb7f0` | `DamageOverTimeBehavior.bcg` `0x4bc8e0` / `bch` `0x4bccd0` | 新转发器调用点 `0x4bcc3b` / `0x4bd0d4` |
| `GameAssembly.dll` 旧 SHA `a70f…a926f` | 新 SHA `ac597e3569650fb4c7f5a00dcdd78c92feefe3c66bacec8981326fc60c24cd2b` | |

**未映射/未验证**：旧 `bpz`（槽 +0x248）、旧 `Character.boa`（槽 +0x188）、旧 `Character.bnz`（槽 +0x178）的新名；旧 `Enemy.cwf`（旧 `0x7dea50`）的新名；旧 `StatusEffectController.bkn`（旧 `0x4e5530`）的新名/新 RVA；`Math.Round` 新 RVA `0xecb0`（推定）；`Character.bow` 为邻接推断。详见 `docs/recon/rebuild-bqa.md` §5。
