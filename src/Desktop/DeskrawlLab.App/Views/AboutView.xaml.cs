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
        Add("计算内核", "随包内置（Node 子进程，与 web 前端同一份 engine.js）");
        GapText.Text =
            "· 武器面板 DPS 与白字「武器伤害(stat20)」的关系没有真源，目前按 DPS ÷ 速度兜底；" +
            "三档预设速度都是 1.0，所以这条假设验不出来。\n" +
            "· 已定论（不再当未决项）：静电每层 10%、层内线性、跨通道与易伤相乘；受击乘区整体相乘。\n" +
            "· 仍缺真源：技能倍率（游戏 AbilityData 的 164 条效果全被 hash，0 条可读，现用旧 dump + 文案反解）；" +
            "敌方血量（世界首领按 40000 基数的推断）；直击是否吃目标暴击伤害减免；DoT 叠层是否按稳态累加。\n" +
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
