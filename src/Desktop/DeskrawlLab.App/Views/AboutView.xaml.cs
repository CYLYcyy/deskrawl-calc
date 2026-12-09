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

        LoadLedger(session.Core.CoreDir);
    }

    /// <summary>
    /// 把 agent/truth/claims.json 读进来展示。这一页是「结果可追溯」的落点：
    /// 用户不用翻仓库也能看到哪些对上了、哪些还开着，以及每条的证据等级。
    /// 文件不在（打包版没带数据层）就明确说找不到，不假装全绿。
    /// </summary>
    private void LoadLedger(string coreDir)
    {
        try
        {
            var path = ResolveLedgerPath(coreDir);
            if (path == null)
            {
                LedgerHead.Text = "没找到对账表（找过 core 目录及其上层）。打包版只带引擎，不带 agent/truth。";
                return;
            }
            using var doc = System.Text.Json.JsonDocument.Parse(System.IO.File.ReadAllText(path));
            var claims = doc.RootElement.GetProperty("claims");
            int aligned = 0, conflict = 0, gap = 0, unverified = 0, probes = 0;
            var open = new List<(string id, string status, string claim)>();
            foreach (var c in claims.EnumerateArray())
            {
                var st = c.TryGetProperty("status", out var s) ? s.GetString() ?? "" : "";
                var hasProbe = c.TryGetProperty("probe", out var p) && p.ValueKind == System.Text.Json.JsonValueKind.Object;
                if (hasProbe) probes++;
                switch (st)
                {
                    case "aligned": aligned++; break;
                    case "conflict": conflict++; open.Add((Id(c), "⚠", Claim(c))); break;
                    case "gap": gap++; open.Add((Id(c), "❌", Claim(c))); break;
                    default: unverified++; open.Add((Id(c), "❔", Claim(c))); break;
                }
            }
            var total = aligned + conflict + gap + unverified;
            LedgerHead.Text = $"共 {total} 条 · 一致 {aligned} · 冲突 {conflict} · 缺口 {gap} · 未验证 {unverified} · 其中 {probes} 条带可执行探针";

            var warn = (System.Windows.Media.Brush)FindResource("warn");
            var ok = (System.Windows.Media.Brush)FindResource("success");
            var muted = (System.Windows.Media.Brush)FindResource("text-muted");
            foreach (var (id, mark, text) in open.Take(10))
            {
                var tb = new TextBlock
                {
                    TextWrapping = System.Windows.TextWrapping.Wrap,
                    Margin = new System.Windows.Thickness(0, 3, 0, 3),
                    Style = (System.Windows.Style)FindResource("FsSmall"),
                    Foreground = mark == "⚠" ? warn : mark == "❌" ? muted : muted
                };
                tb.Inlines.Add(new System.Windows.Documents.Run(mark + " " + id + "  ") { Foreground = mark == "⚠" ? warn : muted });
                tb.Inlines.Add(new System.Windows.Documents.Run(text));
                LedgerList.Children.Add(tb);
            }
            if (open.Count > 10)
                LedgerList.Children.Add(new TextBlock
                {
                    Text = $"… 还有 {open.Count - 10} 条，见仓库根 VERIFICATION.md",
                    Style = (System.Windows.Style)FindResource("FsSmall"), Foreground = muted, Margin = new System.Windows.Thickness(0, 4, 0, 0)
                });
        }
        catch (Exception ex)
        {
            LedgerHead.Text = "对账表读不出来：" + ex.Message;
        }
    }

    /// <summary>
    /// 从引擎目录往上找 claims.json。开发时引擎是从 deskrawl-damage-lab 拷到 core\ 的，
    /// 所以要同时试「当前目录」「deskrawl-damage-lab 子目录」「仓库根」三种落点。
    /// </summary>
    private static string? ResolveLedgerPath(string coreDir)
    {
        var dir = new System.IO.DirectoryInfo(coreDir);
        for (var i = 0; i < 8 && dir != null; i++, dir = dir.Parent)
        {
            foreach (var rel in new[]
                     {
                         System.IO.Path.Combine("agent", "truth", "claims.json"),
                         System.IO.Path.Combine("deskrawl-damage-lab", "agent", "truth", "claims.json")
                     })
            {
                var p = System.IO.Path.Combine(dir.FullName, rel);
                if (System.IO.File.Exists(p)) return p;
            }
        }
        return null;
    }

    private static string Id(System.Text.Json.JsonElement c) =>
        c.TryGetProperty("id", out var x) ? x.GetString() ?? "" : "";

    private static string Claim(System.Text.Json.JsonElement c) =>
        c.TryGetProperty("claim", out var x) ? x.GetString() ?? "" : "";

    private void Add(string k, string v)
    {
        var g = new Grid { Margin = new System.Windows.Thickness(0, 3, 0, 3) };
        g.ColumnDefinitions.Add(new ColumnDefinition { Width = new System.Windows.GridLength(110) });
        g.ColumnDefinitions.Add(new ColumnDefinition { Width = new System.Windows.GridLength(1, System.Windows.GridUnitType.Star) });
        var a = new TextBlock { Text = k, Style = (System.Windows.Style)FindResource("FsSmall"), Foreground = (System.Windows.Media.Brush)FindResource("text-muted") };
        var b = new TextBlock { Text = v, Style = (System.Windows.Style)FindResource("FsSmall"), TextWrapping = System.Windows.TextWrapping.Wrap };
        Grid.SetColumn(b, 1);
        g.Children.Add(a);
        g.Children.Add(b);
        VerPanel.Children.Add(g);
    }
}
