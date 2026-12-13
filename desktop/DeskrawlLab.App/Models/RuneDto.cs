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

/// <summary>
/// 「这一枚符文在当前等级到底给了什么」——由 bridge 的 runeDelta 交给引擎算两遍相减得到。
/// 界面**不再自己套 base+(lv-1)*per 的公式**，那条公式的真源在 engine/runes 里。
/// </summary>
public sealed class RuneDeltaResultDto
{
    public int Level { get; set; }
    public List<RuneDeltaDto> Rows { get; set; } = new();
}

public sealed class RuneDeltaDto
{
    public string Id { get; set; } = "";
    public int Level { get; set; }
    public Dictionary<string, double> Stats { get; set; } = new();
    public List<RuneAbilityGainDto> Ability { get; set; } = new();
    /// <summary>这枚符文**声明**的全部效果（唯一来源 engine/runes.js 的 runeEffects）。
    /// Stats/Ability 只包含引擎聚合里真的变了的那部分，会漏掉生命/护甲/魔抗这类不进伤害的键；
    /// 界面按 Effects 逐条排版，Applied=false 时标注「未进属性池」。</summary>
    public List<RuneEffectDto> Effects { get; set; } = new();
}

public sealed class RuneEffectDto
{
    public string Kind { get; set; } = "";   // stat | ability
    public string Key { get; set; } = "";
    public double Value { get; set; }
    public bool Applied { get; set; } = true;
}

public sealed class RuneAbilityGainDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public int Levels { get; set; }
}
