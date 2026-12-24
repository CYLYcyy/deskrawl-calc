using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace DeskrawlLab.App.Models;

public sealed class VersionDto
{
    public string? Game { get; set; }
    public string? GameDate { get; set; }
    public string? DataDate { get; set; }
    public string? Patch { get; set; }
    public string? BuildId { get; set; }
    public string? TrueSource { get; set; }
    public string? Note { get; set; }
}

public sealed class ClassDto
{
    public string Key { get; set; } = "";
    public string Name { get; set; } = "";
    public string Element { get; set; } = "";
    public string PrimaryType { get; set; } = "";
    public override string ToString() => Name;
}

public sealed class ElementDto
{
    public string Key { get; set; } = "";
    public string Name { get; set; } = "";
    public string Color { get; set; } = "#888";
    public override string ToString() => Name;
}

public sealed class EnemyDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public double Hp { get; set; }
    public bool Elite { get; set; }
    public int Count { get; set; }
    public override string ToString() => Name;
}

public sealed class ConsumableDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Slot { get; set; } = "";
    public string Kind { get; set; } = "";
    public int Dur { get; set; }
    public string Text { get; set; } = "";
    public override string ToString() => Name;
}

public sealed class MetaDto
{
    public VersionDto? Version { get; set; }
    public List<string> StateKeys { get; set; } = new();
    public List<ClassDto> Classes { get; set; } = new();
    public List<ElementDto> Elements { get; set; } = new();
    public List<EnemyDto> Enemies { get; set; } = new();
    /// <summary>稀有度规则：由 bridge 从 affix.js 的 RARITY_MODEL 逐键派生，桌面端不再自己维护这份表。</summary>
    public List<RarityMetaDto> Rarities { get; set; } = new();
    public List<ConsumableDto> Consumables { get; set; } = new();
}

/// <summary>
/// 一档稀有度。main/secondary = 词条条数上限，null 表示「没有真源」；fixed = 走神圣固定表。
/// supported=false 的档位界面必须禁用：词条数无真源，猜一个数就会把结果算错（AGENTS.md 禁区 8）。
/// </summary>
public sealed class RarityMetaDto
{
    public string Key { get; set; } = "";
    public string Name { get; set; } = "";
    public int? Main { get; set; }
    public int? Secondary { get; set; }
    public bool Supported { get; set; }
    public bool Fixed { get; set; }
}

public sealed class SkillDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string? Group { get; set; }
    public string? GroupLabel { get; set; }
    public string? Ele { get; set; }
    public string? Type { get; set; }
    public double Mana { get; set; }
    public double Cd { get; set; }
    /* 施放次序型技能：每第 N 次施放替换成强化形态（真源 EveryNthCastEffect）；null = 不是这类技能 */
    public int? CycleEvery { get; set; }
    public override string ToString() => Name;
}

public sealed class ZoneDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public double Mult { get; set; }
    public string? Note { get; set; }
    public string MultText => Mult == 0 ? "—" : (Mult >= 1.0001 ? "×" + Mult.ToString("0.###") : (Mult * 100).ToString("0.#") + "%");
}

public sealed class PartDto
{
    public string Ele { get; set; } = "";
    public double Pct { get; set; }
    public double Value { get; set; }
    /* 这一段的暴击判定：null = 期望，1 = 这一发暴击，0 = 未暴击。
       多段/多元素技能里每一段是独立伤害实例，可以各判各的。 */
    public int? Crit { get; set; }
}

public sealed class PanelDto
{
    public double Primary { get; set; }
    [JsonPropertyName("critChance")] public double CritChance { get; set; }
    [JsonPropertyName("critDamage")] public double CritDamage { get; set; }
    [JsonPropertyName("attackSpeed")] public double AttackSpeed { get; set; }
    [JsonPropertyName("allDmg")] public double AllDmg { get; set; }
    public double Ele { get; set; }
    public double Strong { get; set; }
    public double Special { get; set; }
    public double Basic { get; set; }
    public double Dot { get; set; }
}

public sealed class CalcResultDto
{
    public double Total { get; set; }
    public int Hits { get; set; }
    public double PerHit { get; set; }
    /* 施放次序：cycle = 每第几次施放换形态（null = 不是这类技能），empowered = 这一发是强化形态 */
    public int? Cycle { get; set; }
    public bool Empowered { get; set; }
    public double Cc { get; set; }
    public double Cd { get; set; }
    public double WeaponDamage { get; set; }
    public bool Untouched { get; set; }
    public double Stacks { get; set; }
    public int? CritHit { get; set; }
    public Dictionary<string, int> States { get; set; } = new();
    public List<string> StatesOn { get; set; } = new();
    public SkillDto? Skill { get; set; }
    public List<ZoneDto> Zones { get; set; } = new();
    public List<PartDto> Parts { get; set; } = new();
    public PanelDto? Panel { get; set; }
    public DotDto? Dot { get; set; }
    public List<TriggerDto> Triggers { get; set; } = new();
    public TriggerChainDto? TriggerChains { get; set; }
}

/* 三件联动装备（战饮腰带 / 炼血者之履 / 收割者护肩）的联立推导。
   单跳口径不摊覆盖率，但装备了却没给触发速率时 warnings 必须原样露出，
   不能让「战饮腰带 +35% 没进计算」静默发生。 */
public sealed class TriggerChainDto
{
    public EquippedChainDto Equipped { get; set; } = new();
    public List<string> Warnings { get; set; } = new();
    public ChainBuffDto? Buff { get; set; }
}

public sealed class EquippedChainDto
{
    public bool Belt { get; set; }
    public bool Boots { get; set; }
    public bool Shoulder { get; set; }
}

public sealed class ChainBuffDto
{
    public double AllPct { get; set; }
    public double DurationSec { get; set; }
    public double Uptime { get; set; }
    public double AverageAllPct { get; set; }
}

/* 「这一次触发了什么」：概率型额外伤害。active=false 表示候选存在但这次没触发
   （或用户还没确认），界面必须把 reason 原样显示出来，不能默默按 0 算。 */
public sealed class TriggerDto
{
    public string Id { get; set; } = "";
    /* legendary = 装备触发；talent = 天赋节点触发（如爆燃） */
    public string Kind { get; set; } = "legendary";
    public string Name { get; set; } = "";
    public string Why { get; set; } = "";
    public bool Active { get; set; }
    public string Reason { get; set; } = "";
    public double Total { get; set; }
    public double Dur { get; set; }
    public int Ticks { get; set; }
    public string? Ele { get; set; }
}

public sealed class DotDto
{
    public double Total { get; set; }
    public double Dur { get; set; }
    public int Ticks { get; set; }
    public string? Ele { get; set; }
    public bool CanCrit { get; set; }
    public double Stacks { get; set; }
}

public sealed class SkillRowDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Group { get; set; } = "";
    public string? Type { get; set; }
    public string? Ele { get; set; }
    public double Mana { get; set; }
    public double Cd { get; set; }
    public double Total { get; set; }
    public int Hits { get; set; }
    public double PerHit { get; set; }
    public double Pct { get; set; }
    public string GroupLabel => Group switch
    {
        "basics" => "普通攻击",
        "strongs" => "强力攻击",
        "specials" => "特殊技能",
        _ => Group
    };
}

public sealed class AllSkillsResultDto
{
    public List<SkillRowDto> Rows { get; set; } = new();
    public double WeaponDamage { get; set; }
    public bool Untouched { get; set; }
    public double Stacks { get; set; }
}
