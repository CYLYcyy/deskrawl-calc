using System.Collections.Generic;

namespace DeskrawlLab.App.Models;

/// <summary>符文页的 DTO。字段名与 bridge.mjs 的 runePlan 输出对齐（大小写不敏感）。</summary>
public sealed class RunePlanDto
{
    public List<RuneDto> Runes { get; set; } = new();
    public List<RuneSetDto> Sets { get; set; } = new();
}

public sealed class RuneDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Type { get; set; } = "";
    public int Rarity { get; set; }
    public string? SetId { get; set; }
    public double LevelBase { get; set; }
    public double LevelGrow { get; set; }

    /// <summary>引擎字段名 → 每级数值（base 是 1 级值，grow 是每级增量）。</summary>
    public Dictionary<string, RuneStatDto> Stat { get; set; } = new();
    public List<RuneAbilityDto> Ability { get; set; } = new();
}

public sealed class RuneStatDto
{
    public double Base { get; set; }
    public double Per { get; set; }
}

public sealed class RuneAbilityDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public int Levels { get; set; }
    public int EveryN { get; set; }
}

public sealed class RuneSetDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public List<RuneTierDto> Tiers { get; set; } = new();
}

public sealed class RuneTierDto
{
    public int Count { get; set; }
    public string Text { get; set; } = "";
}

/// <summary>推进到引擎的六槽符文：{ id, level }[]。</summary>
public sealed class RunePickDto
{
    [System.Text.Json.Serialization.JsonPropertyName("id")] public string Id { get; set; } = "";
    [System.Text.Json.Serialization.JsonPropertyName("level")] public int Level { get; set; } = 1;
}
