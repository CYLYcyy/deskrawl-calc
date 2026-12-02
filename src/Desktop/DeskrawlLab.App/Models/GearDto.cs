using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace DeskrawlLab.App.Models;

// ── 装备页专用的桥返回值投影 ───────────────────────────────────────────────
// 只放这一页真正读的字段。公共契约在 Dto.cs，这里不往那边加东西。
// 字段名与 bridge.mjs 的 JSON 一一对应，改名就必须同步改引擎，别乱动。

/// <summary> gearPlan 的结果：12 个部位的词条池 + 全局词条名 + 稀有度规则。 </summary>
public sealed class GearPlanDto
{
    public List<GearSlotPlanDto> Slots { get; set; } = new();
    public Dictionary<string, string> StatNames { get; set; } = new();
    public List<RarityModelDto> RarityModel { get; set; } = new();
}

/// <summary> 一个部位的词条池。divine 为空表示这个部位没有神圣固定表（披风连随机池都没有）。 </summary>
public sealed class GearSlotPlanDto
{
    public string Key { get; set; } = "";
    public int Slot { get; set; }
    public string Name { get; set; } = "";
    public List<GearBaseDto> Base { get; set; } = new();
    public List<GearAffixDto> Main { get; set; } = new();
    public List<GearAffixDto> Secondary { get; set; } = new();
    public List<GearDivineDto> Divine { get; set; } = new();
}

public sealed class GearBaseDto
{
    public string Key { get; set; } = "";
    public string Label { get; set; } = "";
}

public sealed class GearAffixDto
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
}

/// <summary> 神圣固定表的一件装备：stats 里的 value 为 null = 引擎还没实测出数值。 </summary>
public sealed class GearDivineDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public List<GearDivineStatDto> Stats { get; set; } = new();
}

public sealed class GearDivineStatDto
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public double? Value { get; set; }
}

/// <summary> 稀有度规则：main/secondary 是词条条数上限，fixed=true 表示走神圣固定表、不抽随机词条。 </summary>
public sealed class RarityModelDto
{
    public string Key { get; set; } = "";
    public string Name { get; set; } = "";
    public int Main { get; set; }
    public int Secondary { get; set; }
    public bool Fixed { get; set; }
}

/// <summary> defaultGear 的包装（parts 本页用不到，忽略）。 </summary>
public sealed class DefaultGearDto
{
    [JsonPropertyName("gearBuild")] public GearBuildDto? GearBuild { get; set; }
}

/// <summary>
/// 一套 12 件装备，原样喂回 calc 的 gearBuild。这里只搬运，不解释任何数值。
/// 序列化名必须是引擎认的驼峰形，所以每个字段都写了 JsonPropertyName。
/// </summary>
public sealed class GearBuildDto
{
    [JsonPropertyName("name")] public string Name { get; set; } = "自定义 12 件";
    [JsonPropertyName("ilvl")] public int Ilvl { get; set; } = 700;
    [JsonPropertyName("rarity")] public string Rarity { get; set; } = "legendary";
    [JsonPropertyName("roll")] public double Roll { get; set; } = 1;
    [JsonPropertyName("classKey")] public string? ClassKey { get; set; }
    [JsonPropertyName("element")] public string? Element { get; set; }
    [JsonPropertyName("slots")] public List<GearSlotBuildDto> Slots { get; set; } = new();
}

/// <summary> 单件装备：random 稀有度看 main/secondary，神圣看 divineId（引擎会忽略前者）。 </summary>
public sealed class GearSlotBuildDto
{
    [JsonPropertyName("key")] public string Key { get; set; } = "";
    [JsonPropertyName("slot")] public int Slot { get; set; }
    [JsonPropertyName("rarity")] public string Rarity { get; set; } = "legendary";
    [JsonPropertyName("roll")] public double Roll { get; set; } = 1;
    [JsonPropertyName("main")] public List<int> Main { get; set; } = new();
    [JsonPropertyName("secondary")] public List<int> Secondary { get; set; } = new();
    [JsonPropertyName("divineId")] public string? DivineId { get; set; }
}
