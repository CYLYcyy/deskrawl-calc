using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using DeskrawlLab.App.Models;
using DeskrawlLab.App.Services;

namespace DeskrawlLab.App.Views;

public partial class AllSkillsView : UserControl
{
    private readonly LabSession _s;
    private bool _loaded;

    public AllSkillsView(LabSession session)
    {
        _s = session;
        InitializeComponent();
        RefreshBtn.Click += (_, _) => _ = RefreshAsync();
        Loaded += (_, _) => { if (!_loaded) { _loaded = true; _ = RefreshAsync(); } };
        IsVisibleChanged += (_, _) => { if (IsVisible) _ = RefreshAsync(); };
    }

    private async System.Threading.Tasks.Task RefreshAsync()
    {
        try
        {
            var r = await _s.AllSkillsAsync();
            var max = r.Rows.Count == 0 ? 0 : r.Rows.Max(x => x.Total);
            var eleNames = _s.Meta.Elements.ToDictionary(e => e.Key, e => e.Name);
            Grid.ItemsSource = r.Rows
                .Select(x => new SkillRowVm(x, max, eleNames.TryGetValue(x.Ele ?? "", out var n) ? n : (x.Ele ?? "")))
                .ToList();
            var cls = _s.Meta.Classes.FirstOrDefault(c => c.Key == _s.ClassKey);
            var useful = r.Rows.Count(x => x.Total > 0);
            var buffs = r.Rows.Count - useful;
            SubText.Text = $"{(cls?.Name ?? _s.ClassKey)} · {r.Rows.Count} 个技能（{useful} 个有直接伤害，{buffs} 个是辅助/召唤）· "
                + $"静电 {r.Stacks:0} 层 · " + (r.Untouched ? "状态全开（上限参照）" : "按已确认状态")
                + " —— 与「单跳计算」同一套口径：0/1，不摊覆盖率。";
        }
        catch (Exception ex)
        {
            SubText.Text = "计算失败：" + ex.Message;
        }
    }
}

public sealed class SkillRowVm
{
    private readonly SkillRowDto _d;
    private readonly string _ele;
    public SkillRowVm(SkillRowDto d, double max, string ele)
    {
        _d = d;
        _ele = ele;
        Max = max;
    }

    public double Max { get; }
    public string Name => _d.Name;
    public string GroupLabel => _d.GroupLabel;
    public string Ele => _ele;
    public double Pct => _d.Pct;
    public int Hits => _d.Hits;

    public string TotalText => _d.Total > 0 ? Fmt(_d.Total) : "—";
    public string PerHitText => _d.PerHit > 0 ? Fmt(_d.PerHit) : "—";
    public string ShareText => (Max <= 0 || _d.Total <= 0) ? "" : (_d.Total / Max * 100).ToString("0") + "%";

    private static string Fmt(double n)
    {
        if (n >= 1e8) return (n / 1e8).ToString("0.00") + "亿";
        if (n >= 1e4) return (n / 1e4).ToString("0.0") + "万";
        return Math.Round(n).ToString("N0", CultureInfo.InvariantCulture);
    }
}
