using System.Text.Json.Serialization;

namespace DeskrawlLab.App.Models;

/// <summary>
/// bridge 的 calibrate 返回：拿真实角色、干净条件算一遍，给「这一发的白字 / 暴击 / 期望」和
/// ±10% 浮动后的区间。用途只有一个 —— 拿游戏里的飘字跟它比。
/// </summary>
public sealed class CalibrateCardDto
{
    [JsonPropertyName("classKey")] public string? ClassKey { get; set; }
    [JsonPropertyName("hero")] public string? Hero { get; set; }
    [JsonPropertyName("level")] public int Level { get; set; }

    [JsonPropertyName("skill")] public CalibrateSkillDto? Skill { get; set; }

    [JsonPropertyName("weaponDamage")] public double WeaponDamage { get; set; }

    [JsonPropertyName("panel")] public CalibratePanelDto? Panel { get; set; }

    [JsonPropertyName("white")] public double White { get; set; }
    [JsonPropertyName("whiteRange")] public double[]? WhiteRange { get; set; }

    [JsonPropertyName("crit")] public double Crit { get; set; }
    [JsonPropertyName("critRange")] public double[]? CritRange { get; set; }

    [JsonPropertyName("expected")] public double Expected { get; set; }
    [JsonPropertyName("hits")] public int Hits { get; set; }
    [JsonPropertyName("perHit")] public double PerHit { get; set; }

    [JsonPropertyName("stacks")] public double Stacks { get; set; }
    [JsonPropertyName("warnings")] public List<string>? Warnings { get; set; }
}

public sealed class CalibrateSkillDto
{
    [JsonPropertyName("id")] public string? Id { get; set; }
    [JsonPropertyName("name")] public string? Name { get; set; }
    [JsonPropertyName("group")] public string? Group { get; set; }
    [JsonPropertyName("ele")] public string? Ele { get; set; }
    [JsonPropertyName("hits")] public int Hits { get; set; }
}

public sealed class CalibratePanelDto
{
    [JsonPropertyName("primary")] public double Primary { get; set; }
    [JsonPropertyName("cc")] public double Cc { get; set; }
    [JsonPropertyName("cd")] public double Cd { get; set; }
}
