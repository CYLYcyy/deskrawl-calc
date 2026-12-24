using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using DeskrawlLab.App.Models;
using DeskrawlLab.App.Services;

namespace DeskrawlLab.App.Views;

/// <summary>
/// 「装备对比」页：学习 Deskrawl-Reverse GUI 的取舍台——
/// 当前穿着来自活内存，候选来自背包 + 仓库按槽位过滤；换上一件后重算面板与同一技能的一发。
/// 只搬参数、只展示桥返回，不在界面里做数值推导；对比不改会话配置。
/// </summary>
public partial class CompareView : UserControl
{
    private readonly LabSession _s;
    private readonly Brush _ok;
    private readonly Brush _warn;
    private readonly Brush _muted;

    private List<SkillDto> _skills = new();
    private List<CompareRowVm> _slots = new();
    private List<CompareRowVm> _allCandidates = new();
    private List<CompareRowVm> _candidates = new();

    private bool _loaded;
    private bool _busy;
    private bool _queued;
    private bool _suppress;
    private int _seq;
    private int _detailSeq;

    private string _skillId = "";
    private string _slotUid = "";
    private string _candidateKey = "";

    public CompareView(LabSession session)
    {
        _s = session;
        InitializeComponent();
        _ok = Res.Brush("success");
        _warn = Res.Brush("warn");
        _muted = Res.Brush("text-muted");

        _s.ConfigChanged += OnConfigChanged;
        Loaded += (_, _) =>
        {
            if (_loaded) return;
            _loaded = true;
            _ = ReloadAsync();
        };
        IsVisibleChanged += (_, _) => { if (IsVisible && _loaded) _ = ReloadAsync(); };
    }

    private void OnConfigChanged()
    {
        if (!_loaded) return;
        _ = ReloadAsync();
    }

    // ── 数据装载 ────────────────────────────────────────────────────────────

    public async Task ReloadAsync()
    {
        if (_busy) { _queued = true; return; }
        _busy = true;
        ++_seq;
        ++_detailSeq;
        EmptyNote.Visibility = Visibility.Collapsed;
        ResultTitle.Text = "正在读取活内存…";
        ResultSub.Text = "";
        ResultSub.Foreground = _muted;
        ResultGrid.Opacity = 0.38;
        WarnText.Visibility = Visibility.Collapsed;
        try
        {
            _skills = await _s.SkillsAsync(_s.ClassKey);
            _suppress = true;
            SkillCombo.ItemsSource = _skills;
            var skill = _skills.FirstOrDefault(x => x.Id == _skillId) ?? _skills.FirstOrDefault();
            SkillCombo.SelectedItem = skill;
            _skillId = skill?.Id ?? "";

            ParseExtras();
            SlotList.ItemsSource = _slots;
            var slot = _slots.FirstOrDefault(x => x.Uid == _slotUid) ?? _slots.FirstOrDefault();
            SlotList.SelectedItem = slot;
            _slotUid = slot?.Uid ?? "";

            RebuildCandidates(slot);
            CandidateList.ItemsSource = _candidates;
            var cand = _candidates.FirstOrDefault(x => x.Key == _candidateKey) ?? _candidates.FirstOrDefault();
            CandidateList.SelectedItem = cand;
            _candidateKey = cand?.Key ?? "";
            _suppress = false;

            UpdateConfigSummary();
            if (slot == null)
            {
                EmptyNote.Visibility = Visibility.Visible;
                ResultTitle.Text = "选择一件候选开始对比";
                ResultSub.Text = "";
                ResultSub.Foreground = _muted;
                ResultGrid.Opacity = 1;
                ResultGrid.Children.Clear();
                ResultGrid.RowDefinitions.Clear();
                CurrentHeader.Text = "当前件";
                CandidateHeader.Text = "候选件";
                CurrentDetail.Text = "";
                CandidateDetail.Text = "";
                CandidateHint.Text = "";
                return;
            }
            EmptyNote.Visibility = Visibility.Collapsed;
            if (cand != null)
            {
                await RunCompareAsync();
            }
            else
            {
                ResultTitle.Text = "这个槽位在背包与仓库里没有候选";
                ResultSub.Text = $"{slot.Title}：换一件同槽位的装备再试，或重新从游戏读取活内存。";
                ResultSub.Foreground = _muted;
                ResultGrid.Opacity = 1;
                WarnText.Visibility = Visibility.Collapsed;
                ResultGrid.Children.Clear();
                ResultGrid.RowDefinitions.Clear();
                await FillDetailsAsync(slot, null);
            }
        }
        catch (Exception ex)
        {
            _suppress = false;
            ResultTitle.Text = "对比页没读出来";
            ResultSub.Text = ex.Message;
            ResultSub.Foreground = _warn;
            ResultGrid.Opacity = 1;
            WarnText.Visibility = Visibility.Collapsed;
            ResultGrid.Children.Clear();
            ResultGrid.RowDefinitions.Clear();
            CurrentHeader.Text = "当前件";
            CandidateHeader.Text = "候选件";
            CurrentDetail.Text = "";
            CandidateDetail.Text = "";
            CurrentDetail.Foreground = _muted;
            CandidateDetail.Foreground = _muted;
        }
        finally
        {
            _busy = false;
            if (_queued)
            {
                _queued = false;
                _ = ReloadAsync();
            }
        }
    }

    private void ParseExtras()
    {
        _slots = new List<CompareRowVm>();
        _allCandidates = new List<CompareRowVm>();
        if (!_s.Extras.TryGetValue("importEquipped", out var rawEq) || rawEq is not JsonElement eq || eq.ValueKind != JsonValueKind.Array)
            return;

        foreach (var it in eq.EnumerateArray())
        {
            var type = I(it, "equipSlotType");
            if (type == 12) continue;   // 随从装不参与角色伤害对比
            var slotId = S(it, "slotId");
            if (string.IsNullOrEmpty(slotId)) slotId = S(it, "equipSlotName");
            var uid = S(it, "uid");
            var title = $"{SlotCn(slotId)} · {S(it, "name")}";
            var sub = $"+{I(it, "upgradeLevel")} · {RarityCn(S(it, "rarityName"), I(it, "rarity"))}" +
                      (S(it, "ancient") == "true" || S(it, "isAncient") == "true" ? " · 远古" : "");
            _slots.Add(new CompareRowVm
            {
                Key = "eq:" + uid, Uid = uid, SlotId = slotId, EquipSlotType = type,
                Title = title, Sub = sub, Item = it.Clone(), Where = "equipped"
            });
        }

        foreach (var (extra, where) in new[] { ("importInventory", "inventory"), ("importStorage", "storage") })
        {
            var arr = GetArrayExtra(extra);
            if (arr.ValueKind != JsonValueKind.Array) continue;
            foreach (var it in arr.EnumerateArray())
            {
                var type = I(it, "equipSlotType");
                if (type < 1 || type > 11) continue;
                var uid = S(it, "uid");
                var ilvl = I(it, "ilvl");
                var up = I(it, "upgradeLevel");
                var rarity = RarityCn(S(it, "rarityName"), I(it, "rarity"));
                var ancient = S(it, "ancient") == "true" || S(it, "isAncient") == "true";
                var sub = $"{(ilvl > 0 ? "装等 " + ilvl + " · " : "")}+{up} · {rarity}" + (ancient ? " · 远古" : "");
                var name = S(it, "name");
                _allCandidates.Add(new CompareRowVm
                {
                    Key = where + ":" + uid, Uid = uid, SlotId = "", EquipSlotType = type,
                    Title = $"{(where == "inventory" ? "背包" : "仓库")} · {name}",
                    Sub = sub, Item = it.Clone(), Where = where
                });
            }
        }
    }

    private void RebuildCandidates(CompareRowVm? slot)
    {
        if (slot == null) { _candidates = new List<CompareRowVm>(); return; }
        var filtered = _allCandidates.Where(x => x.EquipSlotType == slot.EquipSlotType)
            .OrderBy(x => x.Where == "inventory" ? 0 : 1).ThenBy(x => x.Title).ToList();
        _candidates = filtered;
        var invN = filtered.Count(x => x.Where == "inventory");
        var stoN = filtered.Count(x => x.Where == "storage");
        CandidateHint.Text = $"{SlotCn(slot.SlotId)}槽：背包 {invN} 件 · 仓库 {stoN} 件";
    }

    private void UpdateConfigSummary()
    {
        if (!_s.Extras.ContainsKey("liveState") || _slots.Count == 0)
        {
            ConfigText.Text = "尚未导入活内存角色：候选与当前件都来自「从游戏读取」。";
            return;
        }
        var equipN = CountExtra("importEquipped");
        var invN = CountExtra("importInventory");
        var stoN = CountExtra("importStorage");
        var runeN = CountExtra("importRunes");
        var talentN = CountExtra("importTalents");
        var para = GetArrayExtra("importParagon");
        var paraN = para.ValueKind == JsonValueKind.Array ? para.GetArrayLength() : 0;
        var paraText = "";
        if (para.ValueKind == JsonValueKind.Array)
        {
            var parts = new List<string>();
            foreach (var p in para.EnumerateArray()) parts.Add($"stat{I(p, "stat")} +{I(p, "points")}");
            if (parts.Count > 0) paraText = "（" + string.Join("、", parts) + "）";
        }
        var skillN = CountExtra("skillLevels");
        ConfigText.Text =
            $"活内存配置已直接应用：装备 {equipN} 件（角色槽 {_slots.Count}）· 背包 {invN} 件 · 仓库 {stoN} 件 · 符文 {runeN} 枚 · 天赋 {talentN} 项 · " +
            $"巅峰 {paraN} 项{paraText} · 技能等级 {skillN} 条。对比按活内存原始面板重算换装，不改当前会话配置。";
    }

    // ── 交互 ────────────────────────────────────────────────────────────────

    private void SkillCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppress) return;
        if (SkillCombo.SelectedItem is SkillDto sk) _skillId = sk.Id;
        if (SlotList.SelectedItem != null && CandidateList.SelectedItem != null)
            _ = RunCompareAsync();
    }

    private void SlotList_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppress) return;
        if (SlotList.SelectedItem is not CompareRowVm slot) return;
        _slotUid = slot.Uid;
        _suppress = true;
        RebuildCandidates(slot);
        CandidateList.ItemsSource = _candidates;
        var cand = _candidates.FirstOrDefault(x => x.Key == _candidateKey) ?? _candidates.FirstOrDefault();
        CandidateList.SelectedItem = cand;
        _candidateKey = cand?.Key ?? "";
        _suppress = false;
        if (cand != null) _ = RunCompareAsync();
        else
        {
            ++_seq;
            ResultTitle.Text = "这个槽位在背包与仓库里没有候选";
            ResultSub.Text = slot.Title;
            ResultSub.Foreground = _muted;
            ResultGrid.Opacity = 1;
            WarnText.Visibility = Visibility.Collapsed;
            ResultGrid.Children.Clear();
            ResultGrid.RowDefinitions.Clear();
            _ = FillDetailsAsync(slot, null);
        }
    }

    private void CandidateList_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppress) return;
        if (CandidateList.SelectedItem is CompareRowVm cand)
        {
            _candidateKey = cand.Key;
            if (SlotList.SelectedItem != null) _ = RunCompareAsync();
        }
    }

    // ── 计算与渲染 ──────────────────────────────────────────────────────────

    private async Task RunCompareAsync()
    {
        if (SlotList.SelectedItem is not CompareRowVm slot) return;
        if (CandidateList.SelectedItem is not CompareRowVm cand) return;
        var seq = ++_seq;
        ++_detailSeq;
        ResultTitle.Text = "正在重算…";
        ResultSub.Text = $"{slot.Title} → {cand.Title}";
        ResultSub.Foreground = _muted;
        ResultGrid.Opacity = 0.38;
        WarnText.Visibility = Visibility.Collapsed;
        try
        {
            var p = _s.ToSkillParams(_skillId);
            p["slotId"] = slot.SlotId;
            p["equippedUid"] = slot.Uid;
            p["candidate"] = cand.Item;
            var dto = Json.To<CompareGearDto>(await _s.Core.CallAsync("compareGear", p));
            if (seq != _seq) return;
            if (dto == null) throw new InvalidOperationException("对比服务没有返回结果。");
            RenderResult(slot, cand, dto);
            await FillDetailsAsync(slot, cand);
        }
        catch (Exception ex)
        {
            if (seq != _seq) return;
            ResultTitle.Text = "对比失败";
            ResultSub.Text = ex.Message;
            ResultSub.Foreground = _warn;
            ResultGrid.Opacity = 1;
            WarnText.Visibility = Visibility.Collapsed;
            ResultGrid.Children.Clear();
            ResultGrid.RowDefinitions.Clear();
        }
    }

    private void RenderResult(CompareRowVm slot, CompareRowVm cand, CompareGearDto dto)
    {
        var skillName = dto.Skill?.Name ?? _skillId;
        ResultTitle.Text = $"{skillName}：当前 vs 候选";
        ResultSub.Text = $"{slot.Title} → {cand.Title}";
        ResultSub.Foreground = _muted;
        ResultGrid.Opacity = 1;
        WarnText.Visibility = dto.Warnings.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
        WarnText.Text = dto.Warnings.Count > 0 ? string.Join("；", dto.Warnings) : "";

        // 伤害三行取四舍五入后的展示值；面板各行取未取整的 shot（Current/Candidate.Shot），
        // Δ 用桥返回的 Delta（已含面板字段）——别从 Rounded 里拿面板，那里只有伤害三项。
        var cur = dto.Rounded?.Current ?? dto.Current?.Shot;
        var cnd = dto.Rounded?.Candidate ?? dto.Candidate?.Shot;
        var del = dto.Rounded?.Delta;
        var curP = dto.Current?.Shot;
        var cndP = dto.Candidate?.Shot;
        var delP = dto.Delta;
        ResultGrid.Children.Clear();
        ResultGrid.RowDefinitions.Clear();
        if (cur == null || cnd == null || del == null || curP == null || cndP == null || delP == null) return;

        AddHeader("", "当前", "候选", "Δ");
        AddSection("伤害（同一技能 · 同一状态设置）");
        AddDamageRow("白字", cur.White, cnd.White, del.White, dto.DeltaPct?.White);
        AddDamageRow("暴击", cur.Crit, cnd.Crit, del.Crit, dto.DeltaPct?.Crit);
        AddDamageRow("期望", cur.Expected, cnd.Expected, del.Expected, dto.DeltaPct?.Expected);

        AddSection("面板");
        AddNumRow("主属性", curP.Primary, cndP.Primary, delP.Primary, "", 2);
        AddNumRow("暴击率", curP.Cc, cndP.Cc, delP.Cc, "%", 2);
        AddNumRow("暴击伤害", curP.Cd, cndP.Cd, delP.Cd, "%", 2);
        AddNumRow("攻击速度", curP.AttackSpeed, cndP.AttackSpeed, delP.AttackSpeed, "%", 2);
        AddNumRow("全伤", curP.AllDmg, cndP.AllDmg, delP.AllDmg, "%", 2);
        AddNumRow("元素伤", curP.EleDmg, cndP.EleDmg, delP.EleDmg, "%", 2);
        AddNumRow("武器伤害", curP.WeaponDamage, cndP.WeaponDamage, delP.WeaponDamage, "", 2);
        AddNumRow("最大生命", curP.MaxHealth, cndP.MaxHealth, delP.MaxHealth, "", 2);
        AddNumRow("护甲", curP.Armor, cndP.Armor, delP.Armor, "", 2);
        AddNumRow("魔抗", curP.Mr, cndP.Mr, delP.Mr, "", 2);
    }

    private void AddHeader(string label, string cur, string cand, string delta)
    {
        AddRow(label, cur, cand, delta, true, _muted, _muted, _muted);
    }

    private void AddSection(string text)
    {
        ResultGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        var row = ResultGrid.RowDefinitions.Count - 1;
        var tb = new TextBlock
        {
            Text = text,
            Style = (Style)FindResource("MutedTextCaption"),
            Margin = new Thickness(0, row == 0 ? 0 : 8, 0, 3)
        };
        Grid.SetRow(tb, row);
        Grid.SetColumn(tb, 0);
        Grid.SetColumnSpan(tb, 4);
        ResultGrid.Children.Add(tb);
    }

    private void AddDamageRow(string label, double cur, double cand, double delta, double? pct)
    {
        var deltaText = delta == 0
            ? "—"
            : $"{Signed(delta, "", 0)}{(pct.HasValue ? $" ({pct.Value:+0.##;-0.##}%)" : "")}";
        var brush = delta > 0 ? _ok : delta < 0 ? _warn : _muted;
        AddRow(label, Fmt(cur), Fmt(cand), deltaText, false, null, null, brush);
    }

    private void AddNumRow(string label, double cur, double cand, double delta, string suffix, int decimals)
    {
        var fmt = (double v) => suffix == "%" ? v.ToString("0." + new string('#', decimals)) + "%" : v.ToString("0." + new string('#', decimals));
        var deltaText = Math.Abs(delta) < 1e-9 ? "—" : Signed(delta, suffix, decimals);
        var brush = delta > 1e-9 ? _ok : delta < -1e-9 ? _warn : _muted;
        AddRow(label, fmt(cur), fmt(cand), deltaText, false, null, null, brush);
    }

    private void AddRow(string label, string cur, string cand, string delta,
        bool header, Brush? labelBrush, Brush? curBrush, Brush? deltaBrush)
    {
        ResultGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        var row = ResultGrid.RowDefinitions.Count - 1;
        var texts = new[] { label, cur, cand, delta };
        for (var c = 0; c < 4; c++)
        {
            var tb = new TextBlock
            {
                Text = texts[c],
                Margin = new Thickness(c == 0 ? 0 : 8, 2, 0, 2),
                TextAlignment = c == 0 ? TextAlignment.Left : TextAlignment.Right,
                HorizontalAlignment = c == 0 ? HorizontalAlignment.Left : HorizontalAlignment.Stretch,
                FontWeight = header ? FontWeights.SemiBold : FontWeights.Normal
            };
            if (c == 0) tb.Style = (Style)FindResource("MutedText");
            var brush = c == 0 ? labelBrush : c == 3 ? deltaBrush : (c == 1 ? curBrush : curBrush);
            if (brush != null) tb.Foreground = brush;
            Grid.SetRow(tb, row);
            Grid.SetColumn(tb, c);
            ResultGrid.Children.Add(tb);
        }
    }

    private static string Signed(double v, string suffix, int decimals)
    {
        var d = decimals == 0 ? 0 : decimals;
        var s = decimals == 0 ? Math.Round(v).ToString("0") : v.ToString("0." + new string('#', Math.Max(0, d)));
        if (!s.StartsWith("-")) s = "+" + s;
        return s + suffix;
    }

    private static string Fmt(double v)
    {
        var a = Math.Abs(v);
        if (a >= 1e8) return (v / 1e8).ToString("0.##") + " 亿";
        if (a >= 1e4) return (v / 1e4).ToString("0.##") + " 万";
        return v.ToString("0.##");
    }

    private async Task FillDetailsAsync(CompareRowVm slot, CompareRowVm? cand)
    {
        var seq = ++_detailSeq;
        var compareSeq = _seq;
        CurrentHeader.Text = "当前件 · " + slot.Title;
        CandidateHeader.Text = cand != null ? "候选件 · " + cand.Title : "候选件";
        CurrentDetail.Text = "正在读取明细…";
        CurrentDetail.Foreground = _muted;
        CandidateDetail.Text = cand != null
            ? "正在读取明细…"
            : "这个槽位没有候选；背包/仓库里没有同槽位的装备。";
        CandidateDetail.Foreground = _muted;
        try
        {
            var curTask = _s.Core.CallAsync("describeItem", new { item = slot.Item });
            var candTask = cand != null ? _s.Core.CallAsync("describeItem", new { item = cand.Item }) : (Task<JsonElement>)Task.FromResult(default(JsonElement));
            await Task.WhenAll(curTask, candTask);
            if (seq != _detailSeq || compareSeq != _seq) return;
            var curDto = Json.To<DescribeItemDto>(await curTask);
            var candDto = cand != null ? Json.To<DescribeItemDto>(await candTask) : null;

            CurrentHeader.Text = "当前件 · " + slot.Title;
            CurrentDetail.Text = curDto != null ? DescribeText(curDto) : "明细服务没有返回当前件。";
            CurrentDetail.Foreground = curDto != null ? _muted : _warn;
            if (cand == null)
            {
                CandidateHeader.Text = "候选件";
                CandidateDetail.Text = "这个槽位没有候选；背包/仓库里没有同槽位的装备。";
                CandidateDetail.Foreground = _muted;
            }
            else if (candDto == null)
            {
                CandidateHeader.Text = "候选件 · " + cand.Title;
                CandidateDetail.Text = "明细服务没有返回候选件。";
                CandidateDetail.Foreground = _warn;
            }
            else
            {
                CandidateHeader.Text = "候选件 · " + cand.Title;
                CandidateDetail.Text = DescribeText(candDto);
                CandidateDetail.Foreground = _muted;
            }
        }
        catch (Exception ex)
        {
            if (seq != _detailSeq || compareSeq != _seq) return;
            CurrentHeader.Text = "当前件 · " + slot.Title;
            CurrentDetail.Text = "明细读取失败：" + ex.Message;
            CurrentDetail.Foreground = _warn;
            CandidateHeader.Text = cand != null ? "候选件 · " + cand.Title : "候选件";
            if (cand != null)
            {
                CandidateDetail.Text = "明细读取失败：" + ex.Message;
                CandidateDetail.Foreground = _warn;
            }
            else
            {
                CandidateDetail.Text = "这个槽位没有候选；背包/仓库里没有同槽位的装备。";
                CandidateDetail.Foreground = _muted;
            }
        }
    }

    private static string DescribeText(DescribeItemDto d)
    {
        var sb = new StringBuilder();
        sb.Append($"{d.Name} · 装等 {d.ItemLevel?.ToString() ?? "—"} · {d.RarityLabel}");
        if (d.UpgradeLevel > 0) sb.Append($" · 强化 +{d.UpgradeLevel}");
        if (d.Sockets > 0) sb.Append($" · 孔 {d.Gems.Count}/{d.Sockets}");
        if (d.Gems.Count > 0) sb.Append(" · 宝石：" + string.Join("、", d.Gems.Select(g => g.Label)));
        sb.AppendLine();
        foreach (var gl in d.GemLines)
            sb.AppendLine($"  · {gl.Gem} → {gl.StatLabel} {gl.Display}");
        if (d.Modifiers.Count > 0)
        {
            sb.AppendLine($"词条（已按 +{d.UpgradeLevel} 强化折算）：");
            foreach (var m in d.Modifiers)
                sb.AppendLine($"  · {m.Label} {m.Display}");
        }
        else sb.AppendLine("无词条。");
        return sb.ToString().TrimEnd();
    }

    // ── JSON 小工具（与 GearView 同口径，只读不改） ─────────────────────────

    private static string S(JsonElement el, string key)
    {
        if (el.ValueKind != JsonValueKind.Object || !el.TryGetProperty(key, out var v)) return "";
        return v.ValueKind switch
        {
            JsonValueKind.String => v.GetString() ?? "",
            JsonValueKind.Number => v.GetRawText(),
            JsonValueKind.True => "true",
            JsonValueKind.False => "false",
            _ => ""
        };
    }

    private static int I(JsonElement el, string key)
    {
        if (el.ValueKind != JsonValueKind.Object || !el.TryGetProperty(key, out var v)) return 0;
        if (v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i)) return i;
        return int.TryParse(S(el, key), out var n) ? n : 0;
    }

    private JsonElement GetArrayExtra(string key)
    {
        if (_s.Extras.TryGetValue(key, out var raw) && raw is JsonElement el && el.ValueKind == JsonValueKind.Array)
            return el;
        return default;
    }

    // Extras 中同一量可能是 JsonElement 或 Dictionary/List；展示计数两种都认。
    private int CountExtra(string key)
    {
        if (!_s.Extras.TryGetValue(key, out var raw) || raw == null) return 0;
        if (raw is JsonElement el)
        {
            if (el.ValueKind == JsonValueKind.Array) return el.GetArrayLength();
            if (el.ValueKind == JsonValueKind.Object) return el.EnumerateObject().Count();
            return 0;
        }
        if (raw is System.Collections.IDictionary d) return d.Count;
        if (raw is System.Collections.ICollection c) return c.Count;
        if (raw is System.Collections.IEnumerable e)
        {
            var n = 0; foreach (var _ in e) n++; return n;
        }
        return 0;
    }

    private static string SlotCn(string slotId) => slotId switch
    {
        "Weapon" => "武器", "Helm" => "头盔", "Chest" => "胸甲", "Pants" => "腿甲",
        "Boots" => "靴子", "Belt" => "腰带", "Ring" or "Ring1" or "Ring2" => "戒指",
        "Necklace" => "项链", "Gloves" => "手套", "Shoulder" => "护肩",
        "Back" or "Cloak" => "披风", "Minion" => "随从", _ => slotId
    };

    private static string RarityCn(string en, int? id)
    {
        var s = (en ?? "").ToLowerInvariant();
        if (s.Contains("divine")) return "神圣";
        if (s.Contains("legendary")) return "传奇";
        if (s.Contains("rare")) return "稀有";
        if (s.Contains("uncommon")) return "优秀";
        if (s.Contains("common")) return "普通";
        return (id ?? 0) switch { 4 => "神圣", 3 => "传奇", 2 => "稀有", 1 => "优秀", _ => "普通" };
    }
}

public sealed class CompareRowVm
{
    public string Key { get; set; } = "";
    public string Uid { get; set; } = "";
    public string SlotId { get; set; } = "";
    public int EquipSlotType { get; set; }
    public string Title { get; set; } = "";
    public string Sub { get; set; } = "";
    public string Where { get; set; } = "";
    public JsonElement Item { get; set; }
}
