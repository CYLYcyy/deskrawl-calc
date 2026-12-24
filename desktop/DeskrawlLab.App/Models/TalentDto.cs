using System.Collections.Generic;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace DeskrawlLab.App.Models;

/// <summary>bridge 的 talentPlan 结果：按解锁等级分好层的天赋表。</summary>
public sealed class TalentPlanDto
{
    public List<TalentTierDto> Tiers { get; set; } = new();
}

/// <summary>一层天赋。<c>Level</c> 是这一层解锁需要的累计点数（0 / 5 / 10 / …）。</summary>
public sealed class TalentTierDto
{
    public int Level { get; set; }
    public List<TalentNodeDto> Nodes { get; set; } = new();
}

/// <summary>活内存导入的一条天赋（只读展示）：SO 名 / 中文名 / 已投点数。</summary>
public sealed class TalentImportDto
{
    public string Name { get; set; } = "";
    public string Label { get; set; } = "";
    public int Points { get; set; }
}

/// <summary>一个天赋节点。</summary>
public sealed class TalentNodeDto
{
    public string Id { get; set; } = "";
    /// <summary>
    /// SO 天赋名（TalentData._name，如 HunterTalent18）。内存导入写进会话的配点以它为 key；
    /// 本页/引擎用短 Id，TalentView 靠这个字段把 SO 名翻成节点 Id。
    /// </summary>
    public string So { get; set; } = "";
    public string Name { get; set; } = "";

    /// <summary>这一个节点最多能投几点。引擎不夹这个上限（超投也照算），所以夹点必须由界面做。</summary>
    public int Max { get; set; }

    /// <summary>效果文本，数据真源里已经写好；界面只显示，不解析。</summary>
    public string Text { get; set; } = "";

    /// <summary>
    /// 效果参数原样留着备查。本页**不解读** mods——哪些乘区怎么叠是引擎的事，
    /// 桌面端只把「投了几点」这个 {id: 点数} 交给 calc。
    /// </summary>
    [JsonPropertyName("mods")]
    public JsonElement Mods { get; set; }
}
