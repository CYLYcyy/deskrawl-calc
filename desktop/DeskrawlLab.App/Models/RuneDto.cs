namespace DeskrawlLab.App.Models;

// ── 符文选择 DTO（方案存取 / 自检链用）──────────────────────────────────────

/// <summary>交给引擎的六槽符文：{ id, level }[]。</summary>
public sealed class RunePickDto
{
    [System.Text.Json.Serialization.JsonPropertyName("id")] public string Id { get; set; } = "";
    [System.Text.Json.Serialization.JsonPropertyName("level")] public int Level { get; set; } = 1;
}
