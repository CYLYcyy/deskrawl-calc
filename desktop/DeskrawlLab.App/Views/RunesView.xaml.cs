using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using DeskrawlLab.App.Models;
using DeskrawlLab.App.Services;

namespace DeskrawlLab.App.Views;

/// <summary>
/// 六槽符文页。
/// 符文只做登记（装哪一个、几级），**套装效果一律由引擎按六槽逐件统计触发**——
/// 这里显示的 2/4/6 只是把引擎算出来的件数画出来，绝不反过来写 setId + setCount 去套数值。
/// </summary>
public partial class RunesView : UserControl
{
    private static readonly string[] SlotNames = { "符文 I", "符文 II", "符文 III", "符文 IV", "符文 V", "符文 VI" };

    /// <summary>引擎字段名 → 界面名。只列符文里真实出现过的键，没列到的原样显示，避免瞎猜。</summary>
    private static readonly Dictionary<string, string> StatNames = new()
    {
        ["str"] = "力量", ["dex"] = "敏捷", ["int"] = "智力",
        ["cc"] = "暴击率", ["cd"] = "暴击伤害", ["as"] = "攻击速度",
        ["maxHealth"] = "最大生命", ["hpPct"] = "生命", ["armor"] = "护甲", ["armorPct"] = "护甲",
        ["magicResist"] = "魔法抗性", ["magicResistPct"] = "魔法抗性", ["dodge"] = "闪避",
        ["cdr"] = "冷却缩减", ["manaMax"] = "法力上限", ["manaRegen"] = "法力回复",
        ["moveSpeed"] = "移动速度", ["potionFind"] = "药水发现", ["lifeOnHit"] = "击中回复",
        ["healingReceived"] = "受疗效果", ["dot"] = "持续伤害",
        ["basic"] = "普通攻击伤害", ["strong"] = "强力攻击伤害", ["special"] = "特殊技能伤害",
        ["physical"] = "物理伤害", ["fire"] = "火焰伤害", ["cold"] = "冰霜伤害",
        ["lightning"] = "闪电伤害", ["poison"] = "剧毒伤害", ["arcane"] = "奥术伤害",
        ["vs.elite"] = "对精英", ["vs.vulnerable"] = "对易伤目标", ["vs.healthy"] = "对健康目标",
        ["vs.injured"] = "对受伤目标", ["vs.slowed"] = "对减速目标", ["vs.immobilized"] = "对定身目标",
        ["vs.bleeding"] = "对流血目标", ["vs.poisoned"] = "对中毒目标", ["vs.distant"] = "对远距目标"
    };

    /// <summary>这些键的数值是百分比，显示时补 %</summary>
    private static readonly HashSet<string> PercentKeys = new()
    {
        "cc", "cd", "as", "hpPct", "armorPct", "magicResistPct", "dodge", "cdr", "dot", "moveSpeed",
        "basic", "strong", "special", "physical", "fire", "cold", "lightning", "poison", "arcane",
        "healingReceived",
        "vs.elite", "vs.vulnerable", "vs.healthy", "vs.injured", "vs.slowed",
        "vs.immobilized", "vs.bleeding", "vs.poisoned", "vs.burning", "vs.distant",
        "critDR", "goldFind", "magicFind"
    };

    private readonly LabSession _s;
    private RunePlanDto _plan = new();
    /// <summary>「这枚符文在 X 级给什么」——由引擎算两遍相减得到，界面不套任何公式。键 = id@level</summary>
    private Dictionary<string, RuneDeltaDto> _delta = new();
    private RunePickDto?[] _slots = new RunePickDto?[6];
    private int _slotIndex = -1;
    private int _level = 1;
    private bool _ready;
    private bool _liveMode;
    private bool _pushing;
    private int _loadSeq;
    private int _deltaSeq;

    public RunesView(LabSession session)
    {
        _s = session;
        InitializeComponent();
        _s.ConfigChanged += OnConfigChanged;
        _ = LoadAsync();
    }

    private void OnConfigChanged()
    {
        if (_pushing) return;
        _ = LoadAsync();
    }

    public async Task LoadAsync()
    {
        var my = ++_loadSeq;
        var live = _s.Extras.ContainsKey("liveState");
        _ready = false;
        _liveMode = live;
        ++_deltaSeq;
        try
        {
            var el = await _s.Core.CallAsync("runePlan", _s.ToParams());
            if (my != _loadSeq) return;
            _plan = Json.To<RunePlanDto>(el) ?? new RunePlanDto();
        }
        catch (Exception ex)
        {
            if (my != _loadSeq) return;
            PickHint.Text = "读不到符文表：" + ex.Message;
            _plan = new RunePlanDto();
        }
        if (my != _loadSeq) return;
        RestoreFromSession();
        // 重载时选中框与等级都以第一槽为准；空槽的默认等级是 1。
        _slotIndex = _slots.Length > 0 ? 0 : -1;
        _level = _slotIndex >= 0 ? _slots[_slotIndex]?.Level ?? 1 : 1;
        var delta = await FetchDeltaAsync();
        if (my != _loadSeq) return;
        _delta = delta;
        BuildSlotList();
        RenderSets();
        _ready = true;
        // 不禁用 ListBox：禁用态会被系统样式刷成白底；保留启用只挡输入，点击处理器另有 _liveMode guard。
        RuneList.IsHitTestVisible = !_liveMode;
        RuneList.Opacity = _liveMode ? 0.55 : 1.0;
        ClearBtn.IsEnabled = !_liveMode;
        LvUp.IsEnabled = !_liveMode;
        LvDown.IsEnabled = !_liveMode;
        if (_slotIndex >= 0 && SlotList.Items.Count > 0) SlotList.SelectedIndex = _slotIndex;
        RefreshRuneList();
        UpdateSummary();
    }

    /// <summary>
    /// 向引擎要「每枚符文在某等级给什么」。数值全部来自 bridge 的 runeDelta（引擎 aggregate 相减），
    /// 本页只负责译名与排版 —— 原来这里的 base+(lv-1)*per 是第二份实现，已删除。
    /// </summary>
    private async Task<Dictionary<string, RuneDeltaDto>> FetchDeltaAsync()
    {
        var delta = new Dictionary<string, RuneDeltaDto>();
        var level = _level;
        var slots = _slots.Select(x => x == null ? null : new RunePickDto { Id = x.Id, Level = x.Level }).ToArray();
        try
        {
            // 当前等级给全量行；有空槽时再补 1 级（选空槽会回落到 1 级）。
            // 其余已装槽位的等级用 picks 补齐，这样切换槽位/等级时缓存里始终有对应行。
            var levels = new HashSet<int> { level };
            if (slots.Any(x => x == null)) levels.Add(1);
            foreach (var lv in levels)
            {
                var el = await _s.Core.CallAsync("runeDelta", new { classKey = _s.ClassKey, level = lv });
                foreach (var r in Json.To<RuneDeltaResultDto>(el)?.Rows ?? new List<RuneDeltaDto>())
                    delta[r.Id + "@" + r.Level] = r;
            }

            // 已装槽位的等级可能和 _level 不同，按它们各自的等级再问一次，避免张冠李戴
            var picks = slots.Where(x => x != null && !levels.Contains(x.Level))
                              .Select(x => new { id = x!.Id, level = x.Level })
                              .ToList();
            if (picks.Count > 0)
            {
                var el2 = await _s.Core.CallAsync("runeDelta", new { classKey = _s.ClassKey, level, picks });
                foreach (var r in Json.To<RuneDeltaResultDto>(el2)?.Rows ?? new List<RuneDeltaDto>())
                    delta[r.Id + "@" + r.Level] = r;
            }
        }
        catch
        {
            delta.Clear();
        }
        return delta;
    }

    /// <summary>从共享构筑里恢复六槽（别的页面或上次会话可能已经装过）</summary>
    private void RestoreFromSession()
    {
        _slots = new RunePickDto?[6];
        var key = _s.Extras.ContainsKey("importRunes") ? "importRunes" : "runes";
        if (_s.Extras.TryGetValue(key, out var o) && o is IEnumerable<RunePickDto> list)
        {
            var arr = list.ToList();
            for (var i = 0; i < Math.Min(6, arr.Count); i++)
                if (!string.IsNullOrEmpty(arr[i].Id))
                    _slots[i] = new RunePickDto { Id = arr[i].Id, Level = Math.Max(1, Math.Min(6, arr[i].Level)) };
        }
    }

    private void Push()
    {
        if (_liveMode) return;   // 活内存模式：符文已在面板池里，改动不得写回计算态
        var list = _slots.Where(x => x != null).Select(x => new RunePickDto { Id = x!.Id, Level = x.Level }).ToList();
        _pushing = true;
        try { _s.SetExtra("runes", list); } finally { _pushing = false; }
    }

    // ── 左栏：六个槽位 ─────────────────────────────────────────────
    private void BuildSlotList()
    {
        SlotList.Items.Clear();
        for (var i = 0; i < 6; i++)
        {
            var pick = _slots[i];
            var rune = pick == null ? null : _plan.Runes.FirstOrDefault(r => r.Id == pick.Id);
            var panel = new StackPanel();
            panel.Children.Add(new TextBlock
            {
                Text = SlotNames[i],
                Style = Res.Style("FsCaption"),
                Foreground = Res.Brush("text-muted")
            });
            panel.Children.Add(new TextBlock
            {
                Text = rune == null ? "空" : rune.Name,
                Style = Res.Style("FsBody"),
                Margin = new Thickness(0, 2, 0, 0),
                Foreground = rune == null ? Res.Brush("text-muted") : Res.Brush("text"),
                TextTrimming = TextTrimming.CharacterEllipsis
            });
            if (rune != null && pick != null)
                panel.Children.Add(new TextBlock
                {
                    Text = $"Lv{pick.Level} · {StatLine(rune, pick.Level)}",
                    Style = Res.Style("FsCaption"),
                    Foreground = Res.Brush("text-muted"),
                    Margin = new Thickness(0, 2, 0, 0),
                    TextWrapping = TextWrapping.Wrap
                });
            var item = new ListBoxItem { Content = panel, Tag = i };
            SlotList.Items.Add(item);
        }
        if (_slotIndex >= 0 && _slotIndex < SlotList.Items.Count)
            SlotList.SelectedIndex = _slotIndex;
    }

    // ── 中栏：可选符文 ─────────────────────────────────────────────
    private void RefreshRuneList()
    {
        var occupied = _slots.Where((x, i) => x != null && i != _slotIndex).Select(x => x!.Id).ToHashSet();
        RuneList.Items.Clear();
        foreach (var r in _plan.Runes)
        {
            var used = occupied.Contains(r.Id);
            var panel = new StackPanel { Opacity = used ? 0.42 : 1.0 };
            var head = new StackPanel { Orientation = Orientation.Horizontal };
            head.Children.Add(new TextBlock { Text = r.Name, Style = Res.Style("FsSmall") });
            if (used)
            {
                head.Children.Add(new TextBlock
                {
                    Text = "已装", Style = Res.Style("FsCaption"), Margin = new Thickness(6, 1, 0, 0),
                    Foreground = Res.Brush("warn")
                });
            }
            panel.Children.Add(head);
            var line = StatLine(r, _level);
            if (line.Length > 0)
                panel.Children.Add(new TextBlock
                {
                    Text = line, Style = Res.Style("FsCaption"), Margin = new Thickness(0, 2, 0, 0),
                    Foreground = Res.Brush("text-muted"), TextWrapping = TextWrapping.Wrap
                });
            var item = new ListBoxItem { Content = panel, Tag = r, IsEnabled = !used };
            RuneList.Items.Add(item);
        }
        LvText.Text = _level.ToString(CultureInfo.InvariantCulture);
        PickHint.Text = _liveMode
            ? (_slotIndex < 0
                ? "活内存导入：六槽符文读自游戏，属性与技能等级已计入面板（本页只读）。"
                : $"活内存导入 · {SlotNames[_slotIndex]} 已计入面板（本页只读，不再叠加）")
            : (_slotIndex < 0
                ? "先在左边选一个槽位，再点这里的符文装上去。"
                : $"正在给 {SlotNames[_slotIndex]} 挑符文 · 等级 {_level}");
    }

    /// <summary>
    /// 把引擎给的差值排版成一行字。这里没有任何数值公式：数值来自 runeDelta，
    /// 本方法只做「引擎字段名→中文」「整数不显示小数」「百分比补 %」这三件显示层的事。
    /// </summary>
    private string StatLine(RuneDto r, int level)
    {
        if (!_delta.TryGetValue(r.Id + "@" + level, out var d)) return "";
        var parts = new List<string>();
        // 优先按引擎给的「声明项」排版：一枚符文可能同时有属性 + 技能等级，
        // 甚至两条属性（套装 II 的生命+护甲）。旧实现只遍历 Stats（数值标量），
        // 于是 vs.*（对象）和零构筑里不存在的键全被丢掉——241 枚里 112 枚少报、37 枚空白。
        if (d.Effects.Count > 0)
        {
            foreach (var e in d.Effects)
            {
                if (e.Kind == "ability")
                {
                    var nm = _plan.Runes.FirstOrDefault(x => x.Id == r.Id)?.Ability.FirstOrDefault(a => a.Id == e.Key)?.Name ?? e.Key;
                    parts.Add($"{nm} +{e.Value:0} 级");
                    continue;
                }
                var label = StatNames.TryGetValue(e.Key, out var n) ? n : e.Key;
                var num = e.Value.ToString(e.Value % 1 == 0 ? "0" : "0.#", CultureInfo.InvariantCulture);
                parts.Add(label + " +" + num + (PercentKeys.Contains(e.Key) ? "%" : "")
                    + (e.Applied ? "" : "（未进属性池）"));
            }
            return string.Join(" · ", parts);
        }
        foreach (var kv in d.Stats)
        {
            var name = StatNames.TryGetValue(kv.Key, out var n2) ? n2 : kv.Key;
            var num = kv.Value.ToString(kv.Value % 1 == 0 ? "0" : "0.#", CultureInfo.InvariantCulture);
            parts.Add(name + " +" + num + (PercentKeys.Contains(kv.Key) ? "%" : ""));
        }
        foreach (var a in d.Ability)
            parts.Add($"{a.Name} +{a.Levels} 级");
        return string.Join(" · ", parts);
    }
    // ── 右栏：套装进度 ─────────────────────────────────────────────
    private void RenderSets()
    {
        SetWrap.Children.Clear();
        var counts = new Dictionary<string, int>();
        foreach (var pick in _slots)
        {
            if (pick == null) continue;
            var rune = _plan.Runes.FirstOrDefault(x => x.Id == pick.Id);
            if (rune?.SetId == null) continue;
            counts[rune.SetId] = counts.TryGetValue(rune.SetId, out var n) ? n + 1 : 1;
        }

        if (counts.Count == 0)
        {
            SetWrap.Children.Add(new TextBlock
            {
                Text = "还没装带套装的符文。",
                Foreground = Res.Brush("text-muted"),
                Style = Res.Style("FsSmall"),
                TextWrapping = TextWrapping.Wrap
            });
            return;
        }

        foreach (var kv in counts.OrderByDescending(x => x.Value))
        {
            var set = _plan.Sets.FirstOrDefault(s => s.Id == kv.Key);
            var box = new StackPanel { Margin = new Thickness(0, 0, 0, 12) };
            box.Children.Add(new TextBlock { Text = set?.Name ?? kv.Key, Style = Res.Style("FsSmall"), FontWeight = FontWeights.SemiBold });
            box.Children.Add(new TextBlock
            {
                Text = $"已装 {kv.Value} 件",
                Style = Res.Style("FsCaption"),
                Foreground = kv.Value >= 2 ? Res.Brush("accent") : Res.Brush("text-muted"),
                Margin = new Thickness(0, 2, 0, 4)
            });
            if (set != null)
            {
                foreach (var t in set.Tiers)
                {
                    var on = kv.Value >= t.Count;
                    box.Children.Add(new TextBlock
                    {
                        Text = $"{(on ? "●" : "○")} {t.Count} 件 · {t.Text}",
                        Style = Res.Style("FsCaption"),
                        TextWrapping = TextWrapping.Wrap,
                        Margin = new Thickness(0, 0, 0, 3),
                        Foreground = on ? Res.Brush("text") : Res.Brush("text-muted")
                    });
                }
            }
            SetWrap.Children.Add(box);
        }
    }

    private void UpdateSummary()
    {
        var n = _slots.Count(x => x != null);
        SumText.Text = n == 0 ? "六槽都空着" : $"已装 {n} / 6 枚";
        var ability = new List<string>();
        var stats = 0;
        foreach (var pick in _slots)
        {
            if (pick == null) continue;
            var rune = _plan.Runes.FirstOrDefault(x => x.Id == pick.Id);
            if (rune == null) continue;
            stats += rune.Stat.Count;
            foreach (var a in rune.Ability) ability.Add($"{a.Name} +{a.Levels + pick.Level / 3} 级");
        }
        var bits = new List<string>();
        if (stats > 0) bits.Add($"{stats} 条属性");
        if (ability.Count > 0) bits.Add("授予技能等级：" + string.Join("、", ability.Distinct()));
        SumDetail.Text = _liveMode
            ? (bits.Count == 0 ? "活内存导入：六槽为空。" : string.Join(" · ", bits) + "。活内存模式这些已计入面板，不重复叠加。")
            : (bits.Count == 0
                ? "装上去之后，右侧会按六槽逐件统计套装触发；数值改动会立刻进单跳计算。"
                : string.Join(" · ", bits) + "。这些都会进面板，单跳页下一步就能看到变化。");
    }

    // ── 事件 ───────────────────────────────────────────────────────
    protected override void OnInitialized(EventArgs e)
    {
        base.OnInitialized(e);
        SlotList.SelectionChanged += (_, _) =>
        {
            // 重建槽位列表也会把选中项挂回同一个槽位；那不是用户换槽，
            // 不能把空槽刚调好的等级重置回 1（空槽的 pick 默认是 1 级）。
            if (!_ready || SlotList.SelectedItem is not ListBoxItem it || it.Tag is not int idx
                || idx == _slotIndex) return;
            _slotIndex = idx;
            var pick = _slots[idx];
            var level = pick?.Level ?? 1;
            var levelChanged = level != _level;
            _level = level;
            RefreshRuneList();
            // 「可装符文」整列都按当前槽位的等级显示；换到不同等级的槽位时要把该等级的表补回来。
            if (levelChanged) _ = RefreshDeltaAsync();
        };
        RuneList.SelectionChanged += (_, _) =>
        {
            if (!_ready || _slotIndex < 0 || _liveMode) return;
            if (RuneList.SelectedItem is not ListBoxItem it || it.Tag is not RuneDto rune) return;
            _slots[_slotIndex] = new RunePickDto { Id = rune.Id, Level = _level };
            RuneList.SelectedItem = null;
            Push();
            BuildSlotList();
            RenderSets();
            UpdateSummary();
            RefreshRuneList();
        };
    }

    private void ClearSlot_Click(object sender, RoutedEventArgs e)
    {
        if (!_ready || _slotIndex < 0 || _liveMode) return;
        _slots[_slotIndex] = null;
        Push();
        BuildSlotList();
        RenderSets();
        UpdateSummary();
        RefreshRuneList();
    }

    private void LvUp_Click(object sender, RoutedEventArgs e) => StepLevel(1);

    private void LvDown_Click(object sender, RoutedEventArgs e) => StepLevel(-1);

    private async Task RefreshDeltaAsync()
    {
        var myLoad = _loadSeq;
        var myDelta = ++_deltaSeq;
        var map = await FetchDeltaAsync();
        if (myLoad != _loadSeq || myDelta != _deltaSeq || !_ready) return;
        _delta = map;
        RefreshRuneList();
    }

    private async void StepLevel(int delta)
    {
        if (!_ready || _liveMode) return;
        var myLoad = _loadSeq;
        var myDelta = ++_deltaSeq;
        _level = Math.Max(1, Math.Min(6, _level + delta));
        if (_slotIndex >= 0 && _slots[_slotIndex] != null)
        {
            _slots[_slotIndex]!.Level = _level;
            Push();
        }
        var map = await FetchDeltaAsync();      // 等级变了，让引擎重算这一级的数字
        if (myLoad != _loadSeq || myDelta != _deltaSeq || !_ready || _liveMode) return;
        _delta = map;
        BuildSlotList();
        RenderSets();
        UpdateSummary();
        RefreshRuneList();
    }
}
