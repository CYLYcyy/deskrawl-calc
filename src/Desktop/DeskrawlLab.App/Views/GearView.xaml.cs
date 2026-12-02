using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using DeskrawlLab.App.Models;
using DeskrawlLab.App.Services;

namespace DeskrawlLab.App.Views;

/// <summary>
/// 「装备」页：左边 12 件，右边改这一件的稀有度与词条，底部是这套装备的面板。
/// 这里只搬 JSON、不做任何数值推导——所有数字都来自引擎的 calc。
/// </summary>
public partial class GearView : UserControl
{
    private static readonly string[] CircledDigits = { "①", "②", "③", "④", "⑤", "⑥" };

    private readonly LabSession _s;
    private readonly Brush _muted;
    private readonly Brush _fg;
    private readonly Brush _accent;
    private readonly Brush _accentDim;
    private readonly Brush _ok;
    private readonly Brush _line;

    private GearPlanDto? _plan;
    private GearBuildDto? _build;
    private List<GearRowVm> _rows = new();

    private string _selectedKey = "";
    private string _skillId = "";
    private string _skillName = "—";
    private string _skillClass = "";

    // 浮层当前正在改哪一格
    private string _pickKey = "";
    private bool _pickSecondary;
    private int _pickIndex = -1;

    private bool _loaded;
    private bool _ready;
    private bool _applying;       // 本次 ConfigChanged 是自己触发的，别自己刷新自己
    private bool _suppressDetail; // 程序在填下拉/列表，别把事件当成用户操作
    private bool _syncing;
    private int _seq;             // 面板重算的序号，晚到的结果直接丢掉

    public GearView(LabSession session)
    {
        _s = session;
        InitializeComponent();

        _muted = (Brush)FindResource("Muted");
        _fg = (Brush)FindResource("Fg");
        _accent = (Brush)FindResource("Accent");
        _accentDim = (Brush)FindResource("AccentDim");
        _ok = (Brush)FindResource("Ok");
        _line = (Brush)FindResource("Line");

        RegenBtn.Click += (_, _) => _ = RegenAsync(null);
        AllLegendaryBtn.Click += (_, _) => _ = RegenAsync("legendary");
        RarityBox.SelectionChanged += (_, _) => OnRarityChanged();
        DivineBox.SelectionChanged += (_, _) => OnDivineChanged();
        GearList.SelectionChanged += (_, _) => OnRowSelected();
        PickerClear.Click += (_, _) => ClearPick();
        PreviewKeyDown += (_, e) =>
        {
            if (e.Key == Key.Escape && Picker.IsOpen) { Picker.IsOpen = false; e.Handled = true; }
        };

        _s.ConfigChanged += OnConfigChanged;
        Loaded += (_, _) =>
        {
            if (_loaded) return;
            _loaded = true;
            _ = LoadAsync();
        };
        IsVisibleChanged += (_, _) => { if (IsVisible && _ready) Recalc(); };
    }

    // ── 启动 ────────────────────────────────────────────────────────────────

    private async Task LoadAsync()
    {
        try
        {
            _plan = Json.To<GearPlanDto>(await _s.Core.CallAsync("gearPlan"));
            if (_plan == null || _plan.Slots.Count == 0)
                throw new InvalidOperationException("gearPlan 没返回部位表");

            _build = ReadBuild();
            if (!LooksUsable(_build))
                _build = await FetchDefaultAsync(null);

            _build!.ClassKey ??= _s.ClassKey;
            _build.Element ??= _s.Element;
            if (string.IsNullOrEmpty(_selectedKey))
                _selectedKey = _build.Slots.FirstOrDefault()?.Key ?? "";

            await EnsureSkillAsync();
            _ready = true;
            PushToSession();
            RefreshHeader();
            RefreshRows();
            ShowDetail(_selectedKey);
            Recalc();
        }
        catch (Exception ex)
        {
            HeadLine.Text = "这套装备没读出来";
            HeadSub.Text = ex.Message;
            HeadSub.Foreground = (Brush)FindResource("Warn");
        }
    }

    private GearBuildDto? ReadBuild()
    {
        if (!_s.Extras.TryGetValue("gearBuild", out var raw) || raw == null) return null;
        if (raw is GearBuildDto dto) return dto;
        if (raw is JsonElement el) return Json.To<GearBuildDto>(el);
        return null;
    }

    private bool LooksUsable(GearBuildDto? b)
    {
        if (b == null || _plan == null || b.Slots.Count != _plan.Slots.Count) return false;
        return _plan.Slots.All(p => b.Slots.Any(x => x.Key == p.Key));
    }

    private async Task<GearBuildDto> FetchDefaultAsync(string? rarity)
    {
        var p = _s.ToParams();
        if (!string.IsNullOrEmpty(rarity)) p["rarity"] = rarity;
        var dto = Json.To<DefaultGearDto>(await _s.Core.CallAsync("defaultGear", p));
        if (dto?.GearBuild == null || dto.GearBuild.Slots.Count == 0)
            throw new InvalidOperationException("defaultGear 没返回装备");
        return dto.GearBuild;
    }

    /// 面板固定按这个职业的第一个技能算——只为了让「这一件差多少」有一个稳定口径。
    private async Task EnsureSkillAsync()
    {
        if (_skillClass == _s.ClassKey && _skillId.Length > 0) return;
        var skills = await _s.SkillsAsync(_s.ClassKey);
        var first = skills.FirstOrDefault();
        _skillId = first?.Id ?? "";
        _skillName = first?.Name ?? "—";
        _skillClass = _s.ClassKey;
    }

    private void PushToSession()
    {
        if (_build == null) return;
        _applying = true;
        try { _s.SetExtra("gearBuild", _build); }
        finally { _applying = false; }
    }

    // ── 改完之后统一走这里：写回 session → 重画 → 重算 ──────────────────────

    private void Commit()
    {
        if (_build == null) return;
        PushToSession();
        RefreshHeader();
        RefreshRows();
        ShowDetail(_selectedKey);
        Recalc();
    }

    private async Task RegenAsync(string? rarity)
    {
        if (!_ready || _build == null) return;
        RegenBtn.IsEnabled = false;
        AllLegendaryBtn.IsEnabled = false;
        try
        {
            _build = await FetchDefaultAsync(rarity);
            if (_build.Slots.All(x => x.Key != _selectedKey))
                _selectedKey = _build.Slots.FirstOrDefault()?.Key ?? "";
            Commit();
        }
        catch (Exception ex)
        {
            WarnText.Visibility = Visibility.Visible;
            WarnText.Text = "重生成失败：" + ex.Message;
        }
        finally
        {
            RegenBtn.IsEnabled = true;
            AllLegendaryBtn.IsEnabled = true;
        }
    }

    private void OnConfigChanged()
    {
        if (!_ready || _build == null || _applying) return;
        Dispatcher.BeginInvoke(new Action(() => _ = SyncFromSessionAsync()));
    }

    /// 别的页改了职业/元素/装分：这里只跟着刷新显示，不动这套装备本身。
    private async Task SyncFromSessionAsync()
    {
        if (_syncing || !_ready || _build == null) return;
        _syncing = true;
        try
        {
            await EnsureSkillAsync();
            RefreshHeader();
            RefreshRows();
            ShowDetail(_selectedKey);
            Recalc();
        }
        catch (Exception ex)
        {
            PanelNote.Text = "刷新失败：" + ex.Message;
        }
        finally
        {
            _syncing = false;
        }
    }

    // ── 左栏 ────────────────────────────────────────────────────────────────

    private void RefreshRows()
    {
        if (_build == null || _plan == null) return;

        var rows = new List<GearRowVm>();
        for (int i = 0; i < _plan.Slots.Count; i++)
        {
            var plan = _plan.Slots[i];
            var sl = _build.Slots.FirstOrDefault(x => x.Key == plan.Key);
            if (sl == null) continue;
            rows.Add(new GearRowVm(
                plan.Key,
                (i + 1).ToString("00", CultureInfo.InvariantCulture),
                plan.Name,
                RowDetail(plan, sl),
                RarityName(sl.Rarity),
                RowAffix(plan, sl),
                RarityBrush(sl.Rarity)));
        }

        _rows = rows;
        _suppressDetail = true;
        try
        {
            GearList.ItemsSource = null;
            GearList.ItemsSource = _rows;
            var keep = _rows.FirstOrDefault(r => r.Key == _selectedKey) ?? _rows.FirstOrDefault();
            if (keep != null)
            {
                GearList.SelectedItem = keep;
                _selectedKey = keep.Key;
            }
        }
        finally
        {
            _suppressDetail = false;
        }
    }

    private string RowDetail(GearSlotPlanDto plan, GearSlotBuildDto sl)
    {
        if (IsFixedRarity(sl.Rarity))
        {
            var dv = plan.Divine.FirstOrDefault(d => d.Id == sl.DivineId);
            return dv == null ? "固定表里没有这一件" : dv.Name;
        }
        if (plan.Main.Count == 0) return "这个部位没有词条";
        if (sl.Main.Count == 0) return "还没挑词条";
        return string.Join(" · ", sl.Main.Select(id => StatName(plan, id)));
    }

    private string RowAffix(GearSlotPlanDto plan, GearSlotBuildDto sl)
    {
        if (IsFixedRarity(sl.Rarity))
        {
            var dv = plan.Divine.FirstOrDefault(d => d.Id == sl.DivineId);
            return dv == null ? "固定" : "固定 " + dv.Stats.Count + " 条";
        }
        if (plan.Main.Count == 0 && plan.Secondary.Count == 0) return "无词条";
        var text = "主 " + sl.Main.Count;
        if (plan.Secondary.Count > 0) text += " · 副 " + sl.Secondary.Count;
        return text;
    }

    private void OnRowSelected()
    {
        if (_suppressDetail || !_ready) return;
        if (GearList.SelectedItem is not GearRowVm row) return;
        ShowDetail(row.Key);
        Recalc();
    }

    // ── 右栏 ────────────────────────────────────────────────────────────────

    private void ShowDetail(string key)
    {
        if (_plan == null || _build == null) return;
        var plan = _plan.Slots.FirstOrDefault(p => p.Key == key);
        var sl = _build.Slots.FirstOrDefault(x => x.Key == key);
        if (plan == null || sl == null) return;

        _selectedKey = key;
        var model = RarityOf(sl.Rarity);
        var fixedItem = model?.Fixed == true;

        _suppressDetail = true;
        try
        {
            DetailName.Text = plan.Name;
            DetailSub.Text = fixedItem
                ? "这个词条段走固定表，不是随机主/副词条"
                : $"随机词条：主 {model?.Main ?? 0} 条、副 {model?.Secondary ?? 0} 条上限"
                  + (Math.Abs(sl.Roll - 1) < 0.001 ? " · 掷骰 1（中值）" : " · 掷骰 " + sl.Roll.ToString("0.##", CultureInfo.InvariantCulture));

            var opts = OptionsFor(plan);
            var pick = opts.FirstOrDefault(o => o.Key == sl.Rarity);
            if (pick == null)
            {
                pick = new RarityOption(new RarityModelDto { Key = sl.Rarity, Name = RarityName(sl.Rarity) }, false, "引擎表里没有这档");
                opts.Insert(0, pick);
            }
            RarityBox.ItemsSource = opts;
            RarityBox.SelectedItem = pick;
            RarityBox.IsEnabled = true;

            FixedPanel.Visibility = fixedItem ? Visibility.Visible : Visibility.Collapsed;
            if (fixedItem)
            {
                DivineBox.ItemsSource = plan.Divine;
                DivineBox.SelectedItem = plan.Divine.FirstOrDefault(d => d.Id == sl.DivineId) ?? plan.Divine.FirstOrDefault();
                DivineBox.IsEnabled = plan.Divine.Count > 0;
                DivineStatsText.Text = DivineText(plan, sl);
            }

            var hasRandomPool = plan.Main.Count > 0 || plan.Secondary.Count > 0;
            MainPanel.Visibility = !fixedItem && plan.Main.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
            SecPanel.Visibility = !fixedItem && plan.Secondary.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
            NoPoolText.Visibility = !fixedItem && !hasRandomPool ? Visibility.Visible : Visibility.Collapsed;
            NoPoolText.Text = "这个部位没有随机词条池（披风在引擎里就是纯外观位，不给词条）。";

            MainWrap.Children.Clear();
            SecWrap.Children.Clear();
            if (!fixedItem)
            {
                RenderChips(MainWrap, plan, sl.Main, model?.Main ?? 0, false);
                RenderChips(SecWrap, plan, sl.Secondary, model?.Secondary ?? 0, true);
                MainHint.Text = plan.Main.Count > 0 ? $"从 {plan.Main.Count} 条里挑" : "";
                SecHint.Text = plan.Secondary.Count > 0 ? $"从 {plan.Secondary.Count} 条里挑" : "";
            }
        }
        finally
        {
            _suppressDetail = false;
        }
    }

    private string DivineText(GearSlotPlanDto plan, GearSlotBuildDto sl)
    {
        if (plan.Divine.Count == 0)
            return "这个部位没有神圣固定表，引擎不会给它任何词条——先换回随机稀有度。";
        var dv = plan.Divine.FirstOrDefault(d => d.Id == sl.DivineId) ?? plan.Divine.FirstOrDefault();
        if (dv == null) return "这件固定装备没匹配上。";
        if (dv.Stats.Count == 0) return "固定表里这件还没有词条数据（待实测）。";
        var parts = dv.Stats.Select(s => s.Name + " " + (s.Value.HasValue
            ? s.Value.Value.ToString("0.##", CultureInfo.InvariantCulture)
            : "待实测"));
        return string.Join(" · ", parts);
    }

    private List<RarityOption> OptionsFor(GearSlotPlanDto plan)
    {
        var list = new List<RarityOption>();
        if (_plan == null) return list;
        foreach (var r in _plan.RarityModel)
        {
            var enabled = r.Fixed ? plan.Divine.Count > 0 : (r.Main > 0 || r.Secondary > 0);
            var why = r.Fixed ? "这个部位没有固定表" : "词条数待真源";
            list.Add(new RarityOption(r, enabled, why));
        }
        return list;
    }

    private void RenderChips(WrapPanel wrap, GearSlotPlanDto plan, List<int> ids, int count, bool secondary)
    {
        for (int i = 0; i < count; i++)
        {
            int index = i;
            int? id = i < ids.Count ? ids[i] : (int?)null;
            var btn = new Button { Style = (Style)FindResource("AffixChip") };
            var stack = new StackPanel();
            stack.Children.Add(new TextBlock
            {
                Text = (secondary ? "副" : "主") + Circled(i),
                FontSize = 10,
                Foreground = _muted
            });
            stack.Children.Add(new TextBlock
            {
                Text = id.HasValue ? StatName(plan, id.Value) : "空着 · 点开挑",
                FontSize = 12,
                Margin = new Thickness(0, 2, 0, 0),
                Foreground = id.HasValue ? _accent : _muted
            });
            btn.Content = stack;
            if (id.HasValue)
            {
                btn.Background = _accentDim;
                btn.BorderBrush = _accent;
                btn.ToolTip = "再点一次已选中的这条 = 清空这一格";
            }
            else
            {
                btn.ToolTip = "从该部位的词条池里挑一条";
            }
            btn.Click += (_, _) => OpenPicker(plan, secondary, index, btn);
            wrap.Children.Add(btn);
        }
    }

    private void OnRarityChanged()
    {
        if (!_ready || _suppressDetail || _build == null) return;
        if (RarityBox.SelectedItem is not RarityOption opt || !opt.Enabled) return;
        var plan = _plan?.Slots.FirstOrDefault(p => p.Key == _selectedKey);
        var sl = _build.Slots.FirstOrDefault(x => x.Key == _selectedKey);
        if (plan == null || sl == null || opt.Key == sl.Rarity) return;

        if (IsFixedRarity(opt.Key))
        {
            // 切进固定表：挑一件（优先沿用已经选过的），随机词条原样留着，切回来还能用
            var dv = plan.Divine.FirstOrDefault(d => d.Id == sl.DivineId) ?? plan.Divine.FirstOrDefault();
            if (dv == null) return;
            sl.DivineId = dv.Id;
        }
        sl.Rarity = opt.Key;
        Commit();
    }

    private void OnDivineChanged()
    {
        if (!_ready || _suppressDetail || _build == null) return;
        if (DivineBox.SelectedItem is not GearDivineDto dv) return;
        var sl = _build.Slots.FirstOrDefault(x => x.Key == _selectedKey);
        if (sl == null || sl.DivineId == dv.Id) return;
        sl.DivineId = dv.Id;
        Commit();
    }

    // ── 词条浮层 ────────────────────────────────────────────────────────────

    private void OpenPicker(GearSlotPlanDto plan, bool secondary, int index, Button anchor)
    {
        if (_build == null) return;
        _pickKey = plan.Key;
        _pickSecondary = secondary;
        _pickIndex = index;

        var sl = _build.Slots.FirstOrDefault(x => x.Key == plan.Key);
        var ids = secondary ? sl?.Secondary : sl?.Main;
        int? current = ids != null && index < ids.Count ? ids[index] : (int?)null;
        var pool = secondary ? plan.Secondary : plan.Main;

        PickerTitle.Text = plan.Name + " · " + (secondary ? "副词条 " : "主词条 ") + Circled(index);
        PickerHint.Text = pool.Count + " 条可选";
        PickerWrap.Children.Clear();

        foreach (var a in pool)
        {
            bool selected = current == a.Id;
            var b = new Button { Style = (Style)FindResource("PickerChip") };
            b.Content = new TextBlock
            {
                Text = (selected ? "✓ " : "") + a.Name,
                FontSize = 12,
                Foreground = selected ? _accent : _fg
            };
            if (selected)
            {
                b.Background = _accentDim;
                b.BorderBrush = _accent;
            }
            b.Click += (_, _) => ApplyPick(a.Id, selected);
            PickerWrap.Children.Add(b);
        }

        PickerClear.IsEnabled = current.HasValue;
        Picker.PlacementTarget = anchor;
        Picker.Placement = PlacementMode.Bottom;
        Picker.IsOpen = false;
        Picker.IsOpen = true;
    }

    private void ApplyPick(int id, bool clickedCurrent)
    {
        Picker.IsOpen = false;
        if (_build == null) return;
        var sl = _build.Slots.FirstOrDefault(x => x.Key == _pickKey);
        if (sl == null) return;
        var list = _pickSecondary ? sl.Secondary : sl.Main;

        if (clickedCurrent)
        {
            // 再点一次已选中的那条 = 清空这一格（只动这一格，不挤掉别的）
            if (_pickIndex >= 0 && _pickIndex < list.Count) list.RemoveAt(_pickIndex);
        }
        else if (_pickIndex >= 0 && _pickIndex < list.Count)
        {
            // 替换这一格；如果这条已经在别的格子里，两格对调，既不重复堆同名，也不丢条数
            var dup = list.IndexOf(id);
            if (dup >= 0 && dup != _pickIndex)
            {
                (list[_pickIndex], list[dup]) = (list[dup], list[_pickIndex]);
            }
            else
            {
                list[_pickIndex] = id;
            }
        }
        else if (!list.Contains(id))
        {
            // 空格子：补在末尾
            list.Add(id);
        }
        Commit();
    }

    private void ClearPick()
    {
        Picker.IsOpen = false;
        if (_build == null) return;
        var sl = _build.Slots.FirstOrDefault(x => x.Key == _pickKey);
        if (sl == null) return;
        var list = _pickSecondary ? sl.Secondary : sl.Main;
        if (_pickIndex >= 0 && _pickIndex < list.Count) list.RemoveAt(_pickIndex);
        Commit();
    }

    // ── 顶部摘要 ────────────────────────────────────────────────────────────

    private void RefreshHeader()
    {
        if (_build == null || _plan == null) return;
        var cls = _s.Meta.Classes.FirstOrDefault(c => c.Key == _s.ClassKey)?.Name ?? _s.ClassKey;
        var ele = _s.Meta.Elements.FirstOrDefault(e => e.Key == _s.Element)?.Name ?? _s.Element;

        var rarities = _build.Slots.Select(x => x.Rarity).Distinct().ToList();
        var rarText = rarities.Count == 1 ? "整套" + RarityName(rarities[0]) : "稀有度混合";
        HeadLine.Text = cls + " · " + ele + " · " + rarText + " · 装分 " + _build.Ilvl.ToString(CultureInfo.InvariantCulture);

        var warns = new List<string>();
        if (_build.ClassKey != _s.ClassKey || _build.Element != _s.Element)
        {
            var bcls = _s.Meta.Classes.FirstOrDefault(c => c.Key == _build.ClassKey)?.Name ?? (_build.ClassKey ?? "?");
            var bele = _s.Meta.Elements.FirstOrDefault(e => e.Key == _build.Element)?.Name ?? (_build.Element ?? "?");
            warns.Add("这套是按 " + bcls + " / " + bele + " 生成的，当前构筑已经换成 " + cls + " / " + ele
                      + "；词条不会自动改派，点「按装分重生成」重新对齐。");
        }
        if (_build.Ilvl != _s.Ilvl)
        {
            warns.Add("这套是装分 " + _build.Ilvl.ToString(CultureInfo.InvariantCulture) + " 生成的，当前装分 "
                      + _s.Ilvl.ToString(CultureInfo.InvariantCulture) + "。");
        }
        WarnText.Text = string.Join("  ", warns);
        WarnText.Visibility = warns.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
    }

    // ── 底部面板 + 这一件的贡献 ────────────────────────────────────────────

    private async void Recalc()
    {
        if (!_ready || _build == null) return;
        if (_skillId.Length == 0)
        {
            PanelWrap.Children.Clear();
            PanelNote.Text = "这个职业没拿到可用技能，面板先空着（不是 0）。";
            DeltaText.Text = "无从比较：没有可用技能。";
            return;
        }

        var my = ++_seq;
        try
        {
            var with = await _s.CalcAsync(_skillId);
            if (my != _seq) return;
            RenderPanel(with);
            await UpdateDeltaAsync(my, with.Total);
        }
        catch (Exception ex)
        {
            if (my != _seq) return;
            PanelWrap.Children.Clear();
            PanelNote.Text = "计算失败：" + ex.Message;
            DeltaText.Text = "计算失败，暂时没有差值。";
        }
    }

    private void RenderPanel(CalcResultDto r)
    {
        PanelWrap.Children.Clear();
        var p = r.Panel;
        AddTile("主属性", p == null ? "—" : Fmt(p.Primary));
        AddTile("暴击率", p == null ? "—" : Pct(p.CritChance));
        AddTile("暴击伤害", p == null ? "—" : Pct(p.CritDamage));
        AddTile("攻击速度", p == null ? "—" : Pct(p.AttackSpeed));
        AddTile("全伤", p == null ? "—" : Pct(p.AllDmg));
        AddTile("元素伤", p == null ? "—" : Pct(p.Ele));
        AddTile("武器伤害", Fmt(r.WeaponDamage));
        AddTile("这一发", Fmt(r.Total), true);

        var st = r.Untouched ? "状态全开（上限参照）" : "按已确认状态";
        PanelNote.Text = "口径：《" + _skillName + "》这一发 · " + st + " · 状态与敌人跟「单跳计算」共用一份设置";
    }

    private async Task UpdateDeltaAsync(int my, double withTotal)
    {
        if (_build == null || _selectedKey.Length == 0) return;
        var key = _selectedKey;
        var sl = _build.Slots.FirstOrDefault(x => x.Key == key);
        if (sl == null) return;

        var empty = Clone(_build);
        var es = empty.Slots.FirstOrDefault(x => x.Key == key);
        if (es == null) return;
        es.Main.Clear();
        es.Secondary.Clear();
        es.DivineId = null;

        // 故意不写 session：用一份临时 params 问引擎，别把「空白件」广播给其它页
        var p = _s.ToParams();
        p["gearBuild"] = empty;
        p["skillId"] = _skillId;
        var r = Json.To<CalcResultDto>(await _s.Core.CallAsync("calc", p));
        if (my != _seq || key != _selectedKey) return;
        if (r == null) { DeltaText.Text = "这件算不出来（引擎没返回结果）。"; return; }

        var delta = withTotal - r.Total;
        if (Math.Abs(delta) < 0.5)
        {
            DeltaText.Text = "这件装备：≈ 0（当前这套里它没有参与这一发伤害的词条）";
        }
        else
        {
            var pct = withTotal > 0 ? Math.Abs(delta) / withTotal * 100 : 0;
            DeltaText.Text = "这件装备：" + (delta > 0 ? "+" : "−") + Fmt(Math.Abs(delta))
                             + "（这一发的 " + pct.ToString("0.0", CultureInfo.InvariantCulture) + "%）";
        }
    }

    private void AddTile(string label, string value, bool hot = false)
    {
        var stack = new StackPanel();
        stack.Children.Add(new TextBlock { Text = label, FontSize = 10, Foreground = _muted });
        stack.Children.Add(new TextBlock
        {
            Text = value,
            FontSize = hot ? 17 : 14,
            FontWeight = FontWeights.SemiBold,
            Foreground = hot ? _accent : _fg,
            Margin = new Thickness(0, 2, 0, 0)
        });
        PanelWrap.Children.Add(new Border
        {
            Background = (Brush)FindResource("Panel2"),
            BorderBrush = _line,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(6),
            Padding = new Thickness(11, 6, 11, 7),
            Margin = new Thickness(0, 0, 8, 0),
            MinWidth = 100,
            Child = stack
        });
    }

    // ── 小工具 ──────────────────────────────────────────────────────────────

    private RarityModelDto? RarityOf(string key) =>
        _plan?.RarityModel.FirstOrDefault(r => r.Key == key);

    private bool IsFixedRarity(string key) => RarityOf(key)?.Fixed == true;

    private string RarityName(string key) => RarityOf(key)?.Name ?? key;

    private Brush RarityBrush(string key)
    {
        var r = RarityOf(key);
        if (r == null) return _muted;
        if (r.Fixed) return _ok;
        return r.Key is "legendary" or "ancient" or "blackMist" ? _accent : _muted;
    }

    private string StatName(GearSlotPlanDto plan, int id)
    {
        var key = id.ToString(CultureInfo.InvariantCulture);
        if (_plan != null && _plan.StatNames.TryGetValue(key, out var name) && !string.IsNullOrWhiteSpace(name))
            return name;
        return "词条 " + key;
    }

    private static string Circled(int i) =>
        i >= 0 && i < CircledDigits.Length ? CircledDigits[i] : (i + 1).ToString(CultureInfo.InvariantCulture);

    private static GearBuildDto Clone(GearBuildDto src)
    {
        var json = JsonSerializer.Serialize(src, Json.Options);
        return JsonSerializer.Deserialize<GearBuildDto>(json, Json.Options) ?? new GearBuildDto();
    }

    private static string Fmt(double n)
    {
        if (n >= 1e8) return (n / 1e8).ToString("0.00", CultureInfo.InvariantCulture) + "亿";
        if (n >= 1e4) return (n / 1e4).ToString("0.0", CultureInfo.InvariantCulture) + "万";
        return n.ToString("0.0", CultureInfo.InvariantCulture);
    }

    private static string Pct(double n) => n.ToString("0.0", CultureInfo.InvariantCulture) + "%";
}

/// <summary> 左栏一行的显示数据（纯展示，不改数据）。 </summary>
public sealed class GearRowVm
{
    public GearRowVm(string key, string indexText, string name, string detail,
                     string rarityText, string affixText, Brush rarityBrush)
    {
        Key = key;
        IndexText = indexText;
        Name = name;
        DetailText = detail;
        RarityText = rarityText;
        AffixText = affixText;
        RarityBrush = rarityBrush;
    }

    public string Key { get; }
    public string IndexText { get; }
    public string Name { get; }
    public string DetailText { get; }
    public string RarityText { get; }
    public string AffixText { get; }
    public Brush RarityBrush { get; }
}

/// <summary> 稀有度下拉的一项。词条数没真源的档位 Enabled=false，界面上灰掉。 </summary>
public sealed class RarityOption
{
    private readonly string _why;

    public RarityOption(RarityModelDto dto, bool enabled, string why)
    {
        Key = dto.Key;
        Name = dto.Name;
        Enabled = enabled;
        _why = why;
    }

    public string Key { get; }
    public string Name { get; }
    public bool Enabled { get; }

    public override string ToString() => Enabled ? Name : Name + "（" + _why + "）";
}
