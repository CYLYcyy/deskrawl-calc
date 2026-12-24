using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace DeskrawlLab.App.Models;

// ── 活内存导入 / 装备对比页的桥返回值投影 ──────────────────────────────────
// 字段名与 bridge.mjs 的 describeItem / compareGear 一一对应。只搬运，不解释。

public sealed class DescribeItemDto
{
    public string Name { get; set; } = "";
    public string Uid { get; set; } = "";
    public string Where { get; set; } = "";
    public string SlotName { get; set; } = "";
    public int? ItemLevel { get; set; }
    public string RarityLabel { get; set; } = "";
    public int UpgradeLevel { get; set; }
    public bool Ancient { get; set; }
    public bool BlackMist { get; set; }
    public int Sockets { get; set; }
    public List<LiveGemDto> Gems { get; set; } = new();
    public List<LiveModDto> Modifiers { get; set; } = new();
    public List<LiveGemLineDto> GemLines { get; set; } = new();
}

public sealed class LiveGemDto
{
    public string Key { get; set; } = "";
    public string Label { get; set; } = "";
}

public sealed class LiveModDto
{
    public int Stat { get; set; }
    public int Type { get; set; }
    public double Value { get; set; }
    public double BaseValue { get; set; }
    public string Label { get; set; } = "";
    public string Display { get; set; } = "";
}

public sealed class LiveGemLineDto
{
    public string Gem { get; set; } = "";
    public string Label { get; set; } = "";
    public int Stat { get; set; }
    public string StatLabel { get; set; } = "";
    public double Value { get; set; }
    public string Display { get; set; } = "";
}

public sealed class CompareGearDto
{
    public string SlotId { get; set; } = "";
    public CompareSkillDto? Skill { get; set; }
    public CompareSideDto? Current { get; set; }
    public CompareSideDto? Candidate { get; set; }
    public CompareShotDto? Delta { get; set; }
    public CompareShotDto? DeltaPct { get; set; }
    public CompareRoundedDto? Rounded { get; set; }
    public List<string> Warnings { get; set; } = new();
}

public sealed class CompareSkillDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Group { get; set; } = "";
    public string Ele { get; set; } = "";
}

public sealed class CompareSideDto
{
    public string Name { get; set; } = "";
    public string Uid { get; set; } = "";
    public CompareShotDto? Shot { get; set; }
}

public sealed class CompareShotDto
{
    public double White { get; set; }
    public double Crit { get; set; }
    public double Expected { get; set; }
    public double WeaponDamage { get; set; }
    public double Cc { get; set; }
    public double Cd { get; set; }
    public double Primary { get; set; }
    public double AttackSpeed { get; set; }
    public double AllDmg { get; set; }
    public double EleDmg { get; set; }
    public double MaxHealth { get; set; }
    public double Armor { get; set; }
    public double Mr { get; set; }
}

public sealed class CompareRoundedDto
{
    public CompareShotDto? Current { get; set; }
    public CompareShotDto? Candidate { get; set; }
    public CompareShotDto? Delta { get; set; }
}
