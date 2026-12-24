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
            "· 已定论（不必再怀疑）：面板 DPS = 白字 × 速度，面板速度只保留一位小数；" +
            "世界首领的基数与难度系数是 SO 直出；PvE 的护甲/魔抗与暴伤减免恒为 0；" +
            "DoT 分三态（毒叠层、流血池、燃烧覆盖），首跳延迟一个间隔。\n" +
            "· 技能倍率：AbilityData 的效果对象是 SerializeReference（只有 hash），倍率按 AttackScaling + 文案反解，" +
            "逐条登记在 truth/ability-pct.json；拿不准的条目在台账里标推断，不冒充直出。\n" +
            "· 桌面端覆盖：单跳、装备、天赋、符文；宝石在装备页只读回传（不做编辑）；仆从尚未接入。\n" +
            "· 已知边界：解出的是配置，线上实际刷什么由服务端 run plan 决定；" +
            "「攻击力」是展示评分，不是单跳伤害；附魔与药剂只建模固定增益，护甲%/生命%/魔抗% 只展示、不进伤害链。";

        LoadLedger(session.Core.CoreDir);
    }

    /// <summary>
    /// 把 truth/claims.json 读进来展示。这一页是「结果可追溯」的落点：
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
                LedgerHead.Text = "没找到对账表（找过 core 目录及其上层）。打包版只带引擎，不带 truth。";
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

            var warn = Res.Brush("warn");
            var ok = Res.Brush("success");
            var muted = Res.Brush("text-muted");
            foreach (var (id, mark, text) in open.Take(10))
            {
                var tb = new TextBlock
                {
                    TextWrapping = System.Windows.TextWrapping.Wrap,
                    Margin = new System.Windows.Thickness(0, 3, 0, 3),
                    Style = Res.Style("FsSmall"),
                    Foreground = mark == "⚠" ? warn : mark == "❌" ? muted : muted
                };
                tb.Inlines.Add(new System.Windows.Documents.Run(mark + " " + id + "  ") { Foreground = mark == "⚠" ? warn : muted });
                tb.Inlines.Add(new System.Windows.Documents.Run(text));
                LedgerList.Children.Add(tb);
            }
            if (open.Count > 10)
                LedgerList.Children.Add(new TextBlock
                {
                    Text = $"… 还有 {open.Count - 10} 条；完整台账在仓库的 truth/claims.json 与 VERIFICATION.md（安装版只带引擎，不含真源）",
                    Style = Res.Style("FsSmall"), Foreground = muted, Margin = new System.Windows.Thickness(0, 4, 0, 0), TextWrapping = System.Windows.TextWrapping.Wrap
                });
        }
        catch (Exception ex)
        {
            LedgerHead.Text = "对账表读不出来：" + ex.Message;
        }
    }

    /// <summary>
    /// 从引擎目录往上找 claims.json。开发时引擎是从 engine/ 拷到 core\ 的，
    /// 所以从引擎目录往上找仓库根的 truth/ 目录。
    /// </summary>
    private static string? ResolveLedgerPath(string coreDir)
    {
        var dir = new System.IO.DirectoryInfo(coreDir);
        for (var i = 0; i < 8 && dir != null; i++, dir = dir.Parent)
        {
            foreach (var rel in new[]
                     {
                         System.IO.Path.Combine("truth", "claims.json")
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
        var a = new TextBlock { Text = k, Style = Res.Style("FsSmall"), Foreground = Res.Brush("text-muted") };
        var b = new TextBlock { Text = v, Style = Res.Style("FsSmall"), TextWrapping = System.Windows.TextWrapping.Wrap };
        Grid.SetColumn(b, 1);
        g.Children.Add(a);
        g.Children.Add(b);
        VerPanel.Children.Add(g);
    }
}
