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
    public List<ConsumableDto> Consumables { get; set; } = new();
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
}

/* 「这一次触发了什么」：概率型额外伤害。active=false 表示候选存在但这次没触发
   （或用户还没确认），界面必须把 reason 原样显示出来，不能默默按 0 算。 */
public sealed class TriggerDto
{
    public string Id { get; set; } = "";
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
