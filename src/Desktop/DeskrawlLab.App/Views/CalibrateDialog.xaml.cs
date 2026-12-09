using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using DeskrawlLab.App.Models;

namespace DeskrawlLab.App.Views;

/// <summary>
/// 对拍卡。这里只排版：所有数字都来自 bridge 的 calibrate（引擎算的），
/// 本文件不做任何乘除，连区间都是引擎那边按 MECHANICS.spread 给的。
/// </summary>
public partial class CalibrateDialog : Window
{
    private readonly CalibrateCardDto _c;
    private readonly string _text;

    public CalibrateDialog(CalibrateCardDto card)
    {
        InitializeComponent();
        _c = card;
        _text = Build(card);
    }

    private string Build(CalibrateCardDto c)
    {
        SubText.Text = $"{c.Hero} · {c.Level} 级 · {c.Skill?.Group}「{c.Skill?.Name}」· " +
                       $"{c.Skill?.Hits ?? 0} 段 · 十个状态全关、静电 {(int)c.Stacks} 层 —— 这就是「干净条件」，你打木桩前别挂任何 debuff。";

        var rows = new List<(string k, string v, string hint)>
        {
            ("武器伤害基项", N(c.WeaponDamage), "面板白字，不是 dps"),
            ("主属性 / 暴击率 / 暴伤", $"{N(c.Panel?.Primary ?? 0)} / {P(c.Panel?.Cc ?? 0)} / {P(c.Panel?.Cd ?? 0)}", "引擎聚合后的面板"),
            ("白字（不暴击）", $"{N(c.White)}", Range(c.WhiteRange)),
            ("暴击那一发", $"{N(c.Crit)}", Range(c.CritRange)),
            ("期望值（按暴击率加权）", $"{N(c.Expected)}", "只有它才乘暴击率"),
            ("每段", $"{N(c.PerHit)}", c.Hits > 1 ? $"{c.Hits} 段合计 {N(c.White)}" : "单段技能")
        };

        var sb = new System.Text.StringBuilder();
        sb.AppendLine($"对拍卡 · {c.Hero} Lv{c.Level} · {c.Skill?.Name}");
        sb.AppendLine($"条件：十个状态全关 · 静电 {(int)c.Stacks} 层 · 无药水附魔");
        foreach (var r in rows) sb.AppendLine($"{r.k}：{r.v}");
        sb.AppendLine($"白字区间：{Range(c.WhiteRange)}");
        sb.AppendLine($"暴击区间：{Range(c.CritRange)}");
        if (c.Warnings is { Count: > 0 }) sb.AppendLine("没进计算的属性：" + string.Join("、", c.Warnings));

        Rows.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(190) });
        Rows.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        Rows.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        for (var i = 0; i < rows.Count; i++)
        {
            Rows.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            var (k, v, hint) = rows[i];
            var kt = new TextBlock { Text = k, Style = (Style)FindResource("MutedText"), Margin = new Thickness(0, 4, 12, 4) };
            var vt = new TextBlock { Text = v, Style = (Style)FindResource("FsSubtitle"), Foreground = (Brush)FindResource("text"), Margin = new Thickness(0, 4, 12, 4) };
            var ht = new TextBlock { Text = hint, Style = (Style)FindResource("MutedText"), Margin = new Thickness(0, 4, 0, 4), TextWrapping = TextWrapping.Wrap };
            Grid.SetRow(kt, i); Grid.SetColumn(kt, 0);
            Grid.SetRow(vt, i); Grid.SetColumn(vt, 1);
            Grid.SetRow(ht, i); Grid.SetColumn(ht, 2);
            Rows.Children.Add(kt); Rows.Children.Add(vt); Rows.Children.Add(ht);
        }

        if (c.Warnings is { Count: > 0 })
        {
            WarnText.Visibility = Visibility.Visible;
            WarnText.Text = "存档里有属性没能进计算（会显示但不算伤害）：" + string.Join("、", c.Warnings);
        }
        return sb.ToString();
    }

    private void Copy_Click(object sender, RoutedEventArgs e)
    {
        try { Clipboard.SetText(_text); } catch { /* 剪贴板被占用就算了 */ }
    }

    private static string Range(double[]? r) =>
        r is { Length: 2 } ? $"{N(r[0])} ~ {N(r[1])}（±10% 浮动）" : "";

    private static string N(double v)
    {
        var a = Math.Abs(v);
        if (a >= 1e8) return (v / 1e8).ToString("0.##") + "亿";
        if (a >= 1e4) return (v / 1e4).ToString("0.##") + "万";
        return Math.Round(v).ToString("0");
    }

    private static string P(double v) => v.ToString("0.#") + "%";
}
