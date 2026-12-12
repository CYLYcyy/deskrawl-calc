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
/// <remarks>
/// 四个「穿/脱/传奇/宝石」字段只搬运，不解释：none 为真时引擎整槽冻结（词条、传奇、宝石都不进计算），
/// leg 是传奇身份（只存在于这里，不许另开开关面板），gems 原样回传（本页只保留、不编辑）。
/// </remarks>
public sealed class GearSlotBuildDto
{
    [JsonPropertyName("key")] public string Key { get; set; } = "";
    [JsonPropertyName("slot")] public int Slot { get; set; }
    [JsonPropertyName("rarity")] public string Rarity { get; set; } = "legendary";
    [JsonPropertyName("roll")] public double Roll { get; set; } = 1;
    [JsonPropertyName("main")] public List<int> Main { get; set; } = new();
    [JsonPropertyName("secondary")] public List<int> Secondary { get; set; } = new();
    [JsonPropertyName("divineId")] public string? DivineId { get; set; }

    /// <summary> 这件卸下了。引擎口径：卸下 = 整槽冻结，遗迹词条/传奇/宝石一律退出计算。 </summary>
    [JsonPropertyName("none")] public bool None { get; set; }

    /// <summary> 传奇 id（data.js LEGENDARIES.id）。null/空 = 不是传奇件。 </summary>
    [JsonPropertyName("leg")] public string? Leg { get; set; }

    /// <summary> 宝石逐孔 {fam,lv}。本页不做宝石编辑，只保证读到的台账原样回传不丢。 </summary>
    [JsonPropertyName("gems")] public List<GemDto>? Gems { get; set; }
}

/// <summary> 一颗宝石：fam 家族键（ruby/diamond…），lv 等级。与 bridge.mjs 的 sanitizeSockets 同形。 </summary>
public sealed class GemDto
{
    [JsonPropertyName("fam")] public string Fam { get; set; } = "";
    [JsonPropertyName("lv")] public int Lv { get; set; }
}

/// <summary>
/// meta.legendaries 的本页投影：只取下拉需要的四个字段。
/// 为什么放在这里而不是 Dto.cs 的 MetaDto：MetaDto 是跨页公共契约，
/// 装备页要的传奇清单不该污染它（见本文件头注释）。这里不做任何过滤，全量收下。
/// </summary>
public sealed class GearLegendaryMetaDto
{
    [JsonPropertyName("legendaries")] public List<LegendaryDto> Legendaries { get; set; } = new();
}

/// <summary> 一件传奇的定义：slot 是中文部位名（与 gearPlan 的 name 对齐，去圈号后比）；cls 为 null = 不限职业。 </summary>
public sealed class LegendaryDto
{
    [JsonPropertyName("id")] public string Id { get; set; } = "";
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("slot")] public string Slot { get; set; } = "";
    [JsonPropertyName("cls")] public List<string>? Cls { get; set; }
}
