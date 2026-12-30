using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace DeskrawlLab.App.Models;

// ── 装备构筑 DTO（方案存取 / 自检链用）──────────────────────────────────────
// 字段名与 bridge.mjs 的 JSON 一一对应，改名就必须同步改引擎，别乱动。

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
/// leg 是传奇身份，gems 原样回传（只保留、不编辑）。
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

    /// <summary> 宝石逐孔 {fam,lv}。gems 只原样回传，不做宝石编辑。 </summary>
    [JsonPropertyName("gems")] public List<GemDto>? Gems { get; set; }
}

/// <summary> 一颗宝石：fam 家族键（ruby/diamond…），lv 等级。与 bridge.mjs 的 sanitizeSockets 同形。 </summary>
public sealed class GemDto
{
    [JsonPropertyName("fam")] public string Fam { get; set; } = "";
    [JsonPropertyName("lv")] public int Lv { get; set; }
}
