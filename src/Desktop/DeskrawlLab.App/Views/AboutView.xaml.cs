using System.Windows.Controls;
using DeskrawlLab.App.Services;

namespace DeskrawlLab.App.Views;

public partial class AboutView : UserControl
{
    public AboutView(LabSession session)
    {
        InitializeComponent();
        var v = session.Meta.Version;
        Add("游戏版本", v?.Game ?? "?");
        Add("内部补丁", v?.Patch ?? "?");
        Add("Steam buildid", v?.BuildId ?? "?");
        Add("数据校对日", v?.DataDate ?? "?");
        Add("真源", v?.TrueSource ?? "?");
        Add("基准", v?.Note ?? "?");
        Add("引擎进程", session.Core.NodePath);
        Add("引擎目录", session.Core.CoreDir);
        GapText.Text =
            "· 武器面板 DPS 与白字「武器伤害(stat20)」的关系没有真源，目前按 DPS ÷ 速度兜底；" +
            "三档预设速度都是 1.0，所以这条假设验不出来。\n" +
            "· 7 条口径仍在等裁决：静电×易伤的叠加结构、减 CD 上限、仆从被动、横扫/风暴的百分比归属、脆裂是否进暴击区等。\n" +
            "· 附魔与药剂只建模了本身是固定增益的 14 条；护甲%/生命%/魔抗% 三种只展示、不进伤害链路。\n" +
            "· 仆从、宝石、符文套装尚未接入桌面端（引擎里已经有，等界面）。";
    }

    private void Add(string k, string v)
    {
        var g = new Grid { Margin = new System.Windows.Thickness(0, 3, 0, 3) };
        g.ColumnDefinitions.Add(new ColumnDefinition { Width = new System.Windows.GridLength(110) });
        g.ColumnDefinitions.Add(new ColumnDefinition { Width = new System.Windows.GridLength(1, System.Windows.GridUnitType.Star) });
        var a = new TextBlock { Text = k, FontSize = 12, Foreground = (System.Windows.Media.Brush)FindResource("Muted") };
        var b = new TextBlock { Text = v, FontSize = 12, TextWrapping = System.Windows.TextWrapping.Wrap };
        Grid.SetColumn(b, 1);
        g.Children.Add(a);
        g.Children.Add(b);
        VerPanel.Children.Add(g);
    }
}
