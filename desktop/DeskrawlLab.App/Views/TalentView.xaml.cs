using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using DeskrawlLab.App.Models;
using DeskrawlLab.App.Services;

namespace DeskrawlLab.App.Views;

/// <summary>
/// 天赋页：只做「投了几点」的记账和排版。
///
/// 本页没有一行伤害公式：每个节点的边际收益，是把改过一点的配点再扔回
/// <c>Core.CallAsync("calc", …)</c> 算一次单跳，与当前配点的结果相减得到的差值。
/// 变量形状就是桥要的 <c>cfg.talents = {id: 点数}</c>（见 engine.js:320-325）。
/// </summary>
public partial class TalentView : UserControl
{
    /// <summary>
    /// 总点上限。引擎的 autoTalents 固定按 70 点规划（engine.js:1658 `points = points || 70`），
    /// 桌面端还没有「角色等级」这个字段，所以这里同样按 70 级记账。
    /// </summary>
    private const int PointCap = 70;

    /// <summary>专精层：同排只能留一个（与 engine.js:1664 的 `isCap` 同一个口径）。</summary>
    private static readonly HashSet<int> CapstoneLevels = new() { 10, 30, 60 };

    private readonly LabSession _s;
    private readonly Dictionary<string, int> _ranks = new();
    private readonly List<NodeUi> _nodeUis = new();
    private readonly List<TierUi> _tierUis = new();

    private TalentPlanDto _plan = new();
    private string _loadedClass = "";
    private string _skillId = "";
    private string _skillName = "";
    private int _seq;
    private bool _loadedOnce;
    private int _columns = 3;
    private bool _liveMode;
    private bool _pushing;
    /// <summary>活内存导入的天赋明细：{so, label, points}，只读展示。</summary>
    private List<TalentImportDto> _imported = new();

    public TalentView(LabSession session)
    {
        _s = session;
        InitializeComponent();
        Loaded += OnFirstLoad;
    }

    // ── 装载 ───────────────────────────────────────────────────────
    private async void OnFirstLoad(object sender, RoutedEventArgs e)
    {
        if (_loadedOnce) return;
        _loadedOnce = true;
        Loaded -= OnFirstLoad;
        _s.ConfigChanged += OnConfigChanged;
        await LoadAsync();
    }

    /// <summary>
    /// 换职业要重读天赋表；同一职业下如果有别处写了配点（以后接装备方案/存档导入），
    /// 也要跟着同步——否则本页会拿自己的旧状态把别人刚写的盖掉。
    /// 自己 Push 触发的通知在这里会因为「内容相同」直接返回，不会打转。
    /// </summary>
    private void OnConfigChanged()
    {
        if (_pushing) return;
        var liveNow = _s.Extras.ContainsKey("liveState");
        if (_s.ClassKey != _loadedClass || liveNow != _liveMode)
        {
            _ = LoadAsync();
            return;
        }
        if (liveNow)
        {
            _ = LoadAsync();
            return;
        }

        var fromSession = ReadSessionRanks();
        if (SameRanks(fromSession))
        {
            RenderState();
            return;
        }

        _ranks.Clear();
        ApplyRanks(fromSession);
        RenderState();
        SetHint($"配点从会话同步过来：已投 {TotalPoints()} / {PointCap} 点。", false);
        _ = RunRefreshAsync();
    }

    private bool SameRanks(Dictionary<string, int> other)
    {
        if (other.Count != _ranks.Count) return false;
        foreach (var kv in other)
            if (!_ranks.TryGetValue(kv.Key, out var mine) || mine != kv.Value) return false;
        return true;
    }

    /// <summary>把会话里存的配点原样读出来（字典或外来 JsonElement 都认），不做夹取。</summary>
    private Dictionary<string, int> ReadSessionRanks()
    {
        var map = new Dictionary<string, int>();
        if (_liveMode)
        {
            // 活内存：只把导入天赋按中文名对到当前天赋表节点上做展示，不作为计算输入。
            var byLabel = new Dictionary<string, int>();
            foreach (var t in _imported)
            {
                var key = string.IsNullOrEmpty(t.Label) ? t.Name : t.Label;
                if (!string.IsNullOrEmpty(key) && t.Points > 0) byLabel[key!] = t.Points;
            }
            foreach (var tier in _plan.Tiers)
                foreach (var node in tier.Nodes)
                    if (byLabel.TryGetValue(node.Name, out var pts) && pts > 0)
                        map[node.Id] = Math.Min(pts, Math.Max(1, node.Max));
            return map;
        }
        if (!_s.Extras.TryGetValue("talents", out var raw) || raw == null) return map;
        try
        {
            var json = raw is JsonElement je ? je.GetRawText() : JsonSerializer.Serialize(raw);
            var parsed = JsonSerializer.Deserialize<Dictionary<string, int>>(json, Json.Options);
            if (parsed != null)
            {
                // 内存导入写进来的 key 是 SO 天赋名（HunterTalent18）；本页与引擎用节点短 id。
                // 用当前天赋表节点的 So 字段把 SO 名翻成节点 id（本来就是节点 id 的原样收，用户在本页投的点）。
                var soToId = new Dictionary<string, string>();
                foreach (var tier in _plan.Tiers)
                    foreach (var node in tier.Nodes)
                        if (!string.IsNullOrEmpty(node.So)) soToId[node.So] = node.Id;
                foreach (var kv in parsed)
                {
                    if (kv.Value <= 0) continue;
                    var key = soToId.TryGetValue(kv.Key, out var nid) ? nid : kv.Key;
                    map[key] = kv.Value;
                }
            }
        }
        catch
        {
            // 读不懂就当没投点
        }
        return map;
    }

    /// <summary>
    /// 把一份配点套到当前天赋表上：按表里节点顺序夹每节点上限、夹总数 70、专精层同排互斥
    /// （外来数据可能超上限，界面上不能显示投过头的状态）。
    /// </summary>
    private void ApplyRanks(Dictionary<string, int> map)
    {
        var total = 0;
        foreach (var tier in _plan.Tiers)
        {
            foreach (var node in tier.Nodes)
            {
                if (!map.TryGetValue(node.Id, out var r) || r <= 0) continue;
                if (CapstoneLevels.Contains(tier.Level) && _ranks.Keys.Any(k => tier.Nodes.Any(n => n.Id == k))) continue;
                var take = Math.Min(r, Math.Max(1, node.Max));
                take = Math.Min(take, PointCap - total);
                if (take <= 0) continue;
                _ranks[node.Id] = take;
                total += take;
            }
        }
    }

    private async Task LoadAsync()
    {
        var my = ++_seq;
        _liveMode = _s.Extras.ContainsKey("liveState");
        _imported = new List<TalentImportDto>();
        if (_liveMode && _s.Extras.TryGetValue("importTalents", out var imp) && imp is JsonElement impEl && impEl.ValueKind == JsonValueKind.Array)
        {
            try { _imported = JsonSerializer.Deserialize<List<TalentImportDto>>(impEl.GetRawText(), Json.Options) ?? new List<TalentImportDto>(); }
            catch { _imported = new List<TalentImportDto>(); }
        }
        ClearBtn.IsEnabled = !_liveMode;
        var classKey = _s.ClassKey;
        var error = "";
        try
        {
            var el = await _s.Core.CallAsync("talentPlan", new { classKey });
            if (my != _seq) return;
            _plan = Json.To<TalentPlanDto>(el) ?? new TalentPlanDto();
        }
        catch (Exception ex)
        {
            if (my != _seq) return;
            _plan = new TalentPlanDto();
            error = "读不到天赋表：" + ex.Message;
        }

        _loadedClass = classKey;
        _ranks.Clear();
        ApplyRanks(ReadSessionRanks());
        BuildTierUi();
        await ResolveSkillAsync(classKey);
        if (my != _seq) return;
        RenderState();
        SetAllDeltas("…");

        var tierCount = _plan.Tiers.Count;
        var nodeCount = _plan.Tiers.Sum(t => t.Nodes.Count);
        if (error.Length > 0) SetHint(error, true);
        else if (nodeCount == 0) SetHint("这个职业还没有天赋数据。", true);
        else SetHint($"读到 {tierCount} 层、{nodeCount} 个节点。点 − / + 投点，改动会立刻写回会话，单跳页下一步就用上。", false);

        if (_liveMode)
        {
            SetAllDeltas("—");
            SumDelta.Text = "活内存导入：天赋效果已计入面板";
            SumDelta.Foreground = Res.Brush("accent");
            SetHint($"活内存导入：天赋已投 {LivePoints()} 点（读自游戏），数值已在 7 个属性池里；本页只读展示，不会再次叠加计算。", false);
            return;
        }
        await RunRefreshAsync();
    }

    /// <summary>边际收益需要一个单跳口径：取本职业第一个技能（和装备页同一个做法）。</summary>
    private async Task ResolveSkillAsync(string classKey)
    {
        _skillId = "";
        _skillName = "";
        try
        {
            var skills = await _s.SkillsAsync(classKey);
            var first = skills.FirstOrDefault();
            if (first == null) return;
            _skillId = first.Id;
            _skillName = first.Name;
        }
        catch
        {
            // 取不到技能就只显示 —，不猜
        }
    }

    // ── 界面搭建（按 tiers 铺节点卡）────────────────────────────────
    private void BuildTierUi()
    {
        TierWrap.Children.Clear();
        _nodeUis.Clear();
        _tierUis.Clear();

        if (_plan.Tiers.Count == 0)
        {
            TierWrap.Children.Add(new TextBlock
            {
                Text = "这个职业还没有天赋数据。",
                Foreground = Res.Brush("text-muted"),
                Margin = new Thickness(0, 6, 0, 0)
            });
            return;
        }

        foreach (var tier in _plan.Tiers)
        {
            var block = new StackPanel { Margin = new Thickness(0, 0, 0, 4) };

            var head = new Grid { Margin = new Thickness(0, 0, 0, 8) };
            head.Children.Add(new TextBlock
            {
                Text = "Lv." + tier.Level.ToString(CultureInfo.InvariantCulture) + " 解锁",
                Style = Res.Style("FsBody"),
                FontWeight = FontWeights.SemiBold
            });
            var tag = new TextBlock
            {
                Style = Res.Style("FsCaption"),
                HorizontalAlignment = HorizontalAlignment.Right,
                VerticalAlignment = VerticalAlignment.Center,
                Foreground = Res.Brush("text-muted")
            };
            head.Children.Add(tag);
            block.Children.Add(head);

            // UniformGrid 按列数均分，比 WrapPanel 稳：不会因为差一个像素就把第三张挤到下一行
            var grid = new UniformGrid { Columns = _columns, Margin = new Thickness(0, 0, 0, 0) };
            foreach (var node in tier.Nodes) grid.Children.Add(BuildNodeCard(tier, node));
            block.Children.Add(grid);

            TierWrap.Children.Add(block);
            _tierUis.Add(new TierUi { Tier = tier, Tag = tag, Grid = grid });
        }

        LayoutCards();
    }

    /// <summary>
    /// 每行放几张卡：卡窄了效果文本挤成一团，宽了旁边留白。
    /// 这里只算像素，不看任何数值。
    /// </summary>
    private void LayoutCards()
    {
        var avail = TierScroll.ViewportWidth > 0 ? TierScroll.ViewportWidth : TierScroll.ActualWidth;
        if (double.IsNaN(avail) || avail <= 0) return;

        var cols = (int)Math.Floor(avail / 230);
        cols = Math.Max(2, Math.Min(5, cols));
        if (cols == _columns) return;

        _columns = cols;
        foreach (var t in _tierUis) t.Grid.Columns = cols;
    }

    private void TierScroll_SizeChanged(object sender, SizeChangedEventArgs e) => LayoutCards();

    private FrameworkElement BuildNodeCard(TalentTierDto tier, TalentNodeDto node)
    {
        var box = new Border
        {
            HorizontalAlignment = HorizontalAlignment.Stretch,
            Background = Res.Brush("surface-2"),
            BorderBrush = Res.Brush("line-strong"),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(6),
            Padding = new Thickness(11, 9, 11, 9),
            Margin = new Thickness(0, 0, 10, 10)
        };

        var body = new StackPanel();

        // 第一行：名称 + 已投/上限
        var head = new Grid();
        head.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        head.Children.Add(new TextBlock
        {
            Text = node.Name,
            Style = Res.Style("FsSmall"),
            FontWeight = FontWeights.SemiBold,
            TextTrimming = TextTrimming.CharacterEllipsis
        });
        var rank = new TextBlock
        {
            Style = Res.Style("FsCaption"),
            Margin = new Thickness(8, 0, 0, 0),
            VerticalAlignment = VerticalAlignment.Center
        };
        Grid.SetColumn(rank, 1);
        head.Children.Add(rank);
        body.Children.Add(head);

        // 效果文本（数据真源里写好的那一句）。固定高度让同一层的卡片底部对齐，
        // 超过三行的部分省略显示，完整句子挂在 ToolTip 上。
        body.Children.Add(new TextBlock
        {
            Text = node.Text,
            Style = Res.Style("FsCaption"),
            Foreground = Res.Brush("text-muted"),
            TextWrapping = TextWrapping.Wrap,
            TextTrimming = TextTrimming.CharacterEllipsis,
            Height = 44,
            ToolTip = node.Text,
            Margin = new Thickness(0, 4, 0, 8)
        });

        // 底部：− / + 与该节点的边际收益
        var foot = new Grid();
        foot.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        foot.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

        var minus = new Button
        {
            Content = "−",
            Style = Res.Style("Ghost"),
            Width = 26,
            Height = 24,
            Padding = new Thickness(0),
            FontSize = Res.Num("fs-body"),
            IsTabStop = false
        };
        minus.Click += (_, _) => ApplyNode(tier, node, -1);

        var plus = new Button
        {
            Content = "+",
            Style = Res.Style("Ghost"),
            Width = 26,
            Height = 24,
            Padding = new Thickness(0),
            FontSize = Res.Num("fs-body"),
            IsTabStop = false,
            Margin = new Thickness(6, 0, 0, 0)
        };
        plus.Click += (_, _) => ApplyNode(tier, node, 1);

        var buttons = new StackPanel { Orientation = Orientation.Horizontal };
        buttons.Children.Add(minus);
        buttons.Children.Add(plus);
        foot.Children.Add(buttons);

        var delta = new TextBlock
        {
            Style = Res.Style("FsCaption"),
            MaxWidth = 140,
            Margin = new Thickness(8, 0, 0, 0),
            HorizontalAlignment = HorizontalAlignment.Right,
            VerticalAlignment = VerticalAlignment.Center,
            Foreground = Res.Brush("text-muted"),
            Text = "…"
        };
        Grid.SetColumn(delta, 1);
        foot.Children.Add(delta);
        body.Children.Add(foot);

        box.Child = body;
        _nodeUis.Add(new NodeUi { Tier = tier, Node = node, Box = box, Rank = rank, Delta = delta, Minus = minus, Plus = plus });
        return box;
    }

    // ── 投点 ───────────────────────────────────────────────────────
    private void ApplyNode(TalentTierDto tier, TalentNodeDto node, int delta)
    {
        if (_liveMode) return;
        // 内存导入：配点是游戏里投的，属性池已含天赋收益 —— 本页只读（改点不能改变单跳计算）。
        if (_s.Extras.TryGetValue("poolsFinal", out var pff) && pff is true)
        {
            SetHint("内存导入的配点来自游戏，本页只读：属性池已含天赋收益，改点不会改变单跳计算。", true);
            return;
        }
        var map = new Dictionary<string, int>(_ranks);
        if (!ApplyMove(map, tier, node, delta, out var reason))
        {
            SetHint(reason, true);
            return;
        }
        _ranks.Clear();
        foreach (var kv in map) _ranks[kv.Key] = kv.Value;
        Push();
        SetHint($"已投 {TotalPoints()} 点，写回会话；单跳页会按新配点重算。", false);
        _ = RunRefreshAsync();
    }

    /// <summary>
    /// 把一次投点/洗点落到给定配点表上；改不动就返回 false 并给出原因（未解锁、总点数到顶、这个节点满了）。
    /// 专精层同排互斥：投新的时候顺手把同排已投的那个洗掉，和引擎 autoTalents 的处理一致。
    /// </summary>
    private static bool ApplyMove(Dictionary<string, int> map, TalentTierDto tier, TalentNodeDto node, int delta, out string reason)
    {
        reason = "";
        map.TryGetValue(node.Id, out var rank);
        var max = Math.Max(1, node.Max);

        if (delta > 0)
        {
            var total = map.Values.Sum();
            if (total < tier.Level)
            {
                reason = $"这一层要 Lv.{tier.Level} 解锁，还差 {tier.Level - total} 点。";
                return false;
            }
            if (total >= PointCap)
            {
                reason = $"已到 {PointCap} 点上限（按 {PointCap} 级记账），先洗掉别的点再投。";
                return false;
            }
            if (rank >= max)
            {
                reason = $"「{node.Name}」已经点满 {max} 点。";
                return false;
            }
            if (CapstoneLevels.Contains(tier.Level) && rank == 0)
                foreach (var other in tier.Nodes)
                    if (other.Id != node.Id && map.ContainsKey(other.Id)) map.Remove(other.Id);
            map[node.Id] = rank + 1;
            return true;
        }

        if (delta < 0)
        {
            if (rank <= 0)
            {
                reason = $"「{node.Name}」还没投点，洗不掉。";
                return false;
            }
            if (rank == 1) map.Remove(node.Id);
            else map[node.Id] = rank - 1;
            return true;
        }

        return false;
    }

    private void Clear_Click(object sender, RoutedEventArgs e)
    {
        if (_liveMode || _ranks.Count == 0) return;
        if (_s.Extras.TryGetValue("poolsFinal", out var pff) && pff is true)
        {
            SetHint("内存导入的配点来自游戏，本页只读。", true);
            return;
        }
        _ranks.Clear();
        Push();
        SetHint("配点已清空，单跳页按无点重算。", false);
        _ = RunRefreshAsync();
    }

    /// <summary>写回会话的唯一入口：形状就是 {id: 点数}，键换成引擎要的那一份。</summary>
    private void Push()
    {
        if (_liveMode) return;
        _pushing = true;
        try { _s.SetExtra("talents", new Dictionary<string, int>(_ranks)); } finally { _pushing = false; }
    }

    private int Rank(TalentNodeDto node) => _ranks.TryGetValue(node.Id, out var r) ? r : 0;

    private int TotalPoints() => _ranks.Values.Sum();
    private int LivePoints() => _imported.Where(t => t.Points > 0).Sum(t => t.Points);

    private bool CanAdd(TalentTierDto tier, TalentNodeDto node)
    {
        var total = TotalPoints();
        if (total < tier.Level || total >= PointCap) return false;
        return Rank(node) < Math.Max(1, node.Max);
    }

    // ── 重绘（不含数值）────────────────────────────────────────────
    private async Task RunRefreshAsync()
    {
        try
        {
            await RefreshAsync();
        }
        catch (Exception ex)
        {
            SetHint("刷新失败：" + ex.Message, true);
            SetAllDeltas("—");
        }
    }

    private async Task RefreshAsync()
    {
        var my = ++_seq;
        RenderState();
        if (_liveMode)
        {
            SetAllDeltas("—");
            return;
        }

        // 内存导入：7 池是游戏最终值（已含天赋收益）。这里若再把 _ranks 塞进 calc 就是双计；
        // 本页只显示从游戏读到的配点，"边际收益"算不出来（池里没法扣掉某一个天赋）。
        if (_s.Extras.TryGetValue("poolsFinal", out var pff) && pff is true)
        {
            SetAllDeltas("—");
            SumDelta.Text = "内存导入：属性池已含天赋收益，本页不重复计入";
            return;
        }

        if (_skillId.Length == 0)
        {
            SetAllDeltas("—");
            SumDelta.Text = "取不到技能，算不了收益";
            return;
        }

        var baseParams = _s.ToParams();
        baseParams["skillId"] = _skillId;

        double baseTotal;
        try
        {
            baseParams["talents"] = new Dictionary<string, int>(_ranks);
            baseTotal = await CalcTotalAsync(baseParams);
        }
        catch (Exception ex)
        {
            if (my != _seq) return;
            SetHint("算不了单跳：" + ex.Message, true);
            SetAllDeltas("—");
            return;
        }
        if (my != _seq) return;

        // 基准：同一套构筑、一点天赋都不投。差值就是这一页唯一会显示「收益」的地方。
        var zeroParams = new Dictionary<string, object?>(baseParams) { ["talents"] = new Dictionary<string, int>() };
        try
        {
            var zeroTotal = await CalcTotalAsync(zeroParams);
            if (my != _seq) return;
            var pct = zeroTotal > 0 ? (baseTotal / zeroTotal - 1) * 100 : 0;
            SumDelta.Text = TotalPoints() == 0
                ? "还没投点，这就是基准"
                : "相对无点 " + PctText(pct) + " 单跳";
            SumDelta.Foreground = Res.Brush(pct >= -0.004 ? "accent" : "warn");
        }
        catch (Exception ex)
        {
            if (my != _seq) return;
            SumDelta.Text = "算不了无点基准：" + ex.Message;
        }

        // 每个节点的边际收益：加一点（满了就改算洗一点）再走一次 calc
        foreach (var ui in _nodeUis)
        {
            var step = CanAdd(ui.Tier, ui.Node) ? 1 : (Rank(ui.Node) > 0 ? -1 : 0);
            if (step == 0)
            {
                ui.Delta.Text = "—";
                ui.Delta.Foreground = Res.Brush("text-muted");
                continue;
            }

            var map = new Dictionary<string, int>(_ranks);
            if (!ApplyMove(map, ui.Tier, ui.Node, step, out _))
            {
                ui.Delta.Text = "—";
                ui.Delta.Foreground = Res.Brush("text-muted");
                continue;
            }

            double alt;
            try
            {
                var p = new Dictionary<string, object?>(baseParams) { ["talents"] = map };
                alt = await CalcTotalAsync(p);
            }
            catch
            {
                if (my != _seq) return;
                ui.Delta.Text = "—";
                continue;
            }
            if (my != _seq) return;

            var pct = baseTotal > 0 ? (alt / baseTotal - 1) * 100 : 0;
            ui.Delta.Text = (step > 0 ? "加 1 点 " : "洗 1 点 ") + PctText(pct);
            ui.Delta.Foreground = Res.Brush(
                step > 0 ? (pct > 0.004 ? "accent" : "text-muted") : (pct < -0.004 ? "warn" : "text-muted"));
        }
    }

    private async Task<double> CalcTotalAsync(Dictionary<string, object?> p)
    {
        var el = await _s.Core.CallAsync("calc", p);
        var r = Json.To<CalcResultDto>(el);
        if (r == null) throw new InvalidOperationException("calc 没有返回结果");
        return r.Total;
    }

    // ── 静态部分 ───────────────────────────────────────────────────
    private void RenderState()
    {
        var total = _liveMode ? LivePoints() : TotalPoints();
        var cls = _s.Meta.Classes.FirstOrDefault(c => c.Key == _loadedClass);
        ClassText.Text = cls?.Name ?? (_loadedClass.Length > 0 ? _loadedClass : _s.ClassKey);

        var pointText = total.ToString(CultureInfo.InvariantCulture) + " / " + PointCap.ToString(CultureInfo.InvariantCulture) + " 点";
        CountText.Text = "已投 " + pointText;
        SumPoints.Text = pointText;
        SkillText.Text = _skillName.Length == 0
            ? "口径技能：—（取不到技能）"
            : "口径技能：" + _skillName + "（本职业第一个技能，与装备页同口径）";

        RenderBar();

        foreach (var ui in _nodeUis)
        {
            var rank = Rank(ui.Node);
            var max = Math.Max(1, ui.Node.Max);
            var locked = total < ui.Tier.Level;

            ui.Rank.Text = rank.ToString(CultureInfo.InvariantCulture) + "/" + max.ToString(CultureInfo.InvariantCulture);
            ui.Rank.Foreground = Res.Brush(rank > 0 ? "accent" : "text-muted");
            ui.Box.Opacity = locked ? 0.85 : 1.0;
            ui.Box.BorderBrush = Res.Brush(rank > 0 ? "accent" : "line");
            if (_liveMode)
            {
                ui.Plus.IsEnabled = false;
                ui.Minus.IsEnabled = false;
            }
            else
            {
                ui.Plus.IsEnabled = !locked && rank < max && total < PointCap;
                ui.Minus.IsEnabled = rank > 0;
            }
        }

        foreach (var t in _tierUis)
        {
            var spent = t.Tier.Nodes.Sum(Rank);
            var locked = total < t.Tier.Level;
            if (locked)
                t.Tag.Text = "还差 " + (t.Tier.Level - total).ToString(CultureInfo.InvariantCulture) + " 点解锁";
            else if (CapstoneLevels.Contains(t.Tier.Level))
                t.Tag.Text = spent > 0 ? "专精 · 同排已选一个" : "专精 · 同排只能点一个";
            else
                t.Tag.Text = "本层 " + spent.ToString(CultureInfo.InvariantCulture) + " 点";
            t.Tag.Foreground = Res.Brush(locked ? "warn" : "text-muted");
        }

        RenderBreakdown();
    }

    private void RenderBar()
    {
        var w = PtTrack.ActualWidth;
        if (w <= 0 || double.IsNaN(w)) return;
        var ratio = Math.Max(0, Math.Min(1, TotalPoints() / (double)PointCap));
        PtFill.Width = Math.Max(0, w * ratio);
    }

    private void PtTrack_SizeChanged(object sender, SizeChangedEventArgs e) => RenderBar();

    private void RenderBreakdown()
    {
        Breakdown.Children.Clear();
        if (_liveMode)
        {
            var imported = _imported.Where(t => t.Points > 0).OrderByDescending(t => t.Points).ToList();
            if (imported.Count == 0)
            {
                Breakdown.Children.Add(new TextBlock
                {
                    Text = "活内存里没有读到已投天赋。",
                    Style = Res.Style("FsCaption"),
                    Foreground = Res.Brush("text-muted"),
                    TextWrapping = TextWrapping.Wrap
                });
                return;
            }
            foreach (var t in imported)
            {
                Breakdown.Children.Add(new TextBlock
                {
                    Text = (string.IsNullOrEmpty(t.Label) ? t.Name : t.Label) + " " + t.Points.ToString(CultureInfo.InvariantCulture),
                    Style = Res.Style("FsCaption"),
                    Foreground = Res.Brush("text"),
                    TextWrapping = TextWrapping.Wrap,
                    Margin = new Thickness(0, 0, 0, 4)
                });
            }
            return;
        }
        var any = false;
        foreach (var tier in _plan.Tiers)
        {
            var parts = new List<string>();
            foreach (var node in tier.Nodes)
            {
                var r = Rank(node);
                if (r <= 0) continue;
                parts.Add(node.Name + " " + r.ToString(CultureInfo.InvariantCulture));
                any = true;
            }
            if (parts.Count == 0) continue;
            Breakdown.Children.Add(new TextBlock
            {
                Text = "Lv." + tier.Level.ToString(CultureInfo.InvariantCulture) + " · " + string.Join("、", parts),
                Style = Res.Style("FsCaption"),
                Foreground = Res.Brush("text"),
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 0, 0, 4)
            });
        }
        if (any) return;
        Breakdown.Children.Add(new TextBlock
        {
            Text = "还没投任何一点。",
            Style = Res.Style("FsCaption"),
            Foreground = Res.Brush("text-muted"),
            TextWrapping = TextWrapping.Wrap
        });
    }

    private void SetAllDeltas(string text)
    {
        foreach (var ui in _nodeUis)
        {
            ui.Delta.Text = text;
            ui.Delta.Foreground = Res.Brush("text-muted");
        }
    }

    private void SetHint(string text, bool warn)
    {
        HintText.Text = text;
        HintText.Foreground = Res.Brush(warn ? "warn" : "text");
    }

    /// <summary>百分比只做显示，不参与任何后续计算。</summary>
    private static string PctText(double pct) =>
        pct.ToString("+0.00;-0.00;0.00", CultureInfo.InvariantCulture) + "%";

    // ── 卡片引用 ───────────────────────────────────────────────────
    private sealed class NodeUi
    {
        public TalentTierDto Tier = new();
        public TalentNodeDto Node = new();
        public Border Box = null!;
        public TextBlock Rank = null!;
        public TextBlock Delta = null!;
        public Button Minus = null!;
        public Button Plus = null!;
    }

    private sealed class TierUi
    {
        public TalentTierDto Tier = new();
        public TextBlock Tag = null!;
        public UniformGrid Grid = null!;
    }
}
