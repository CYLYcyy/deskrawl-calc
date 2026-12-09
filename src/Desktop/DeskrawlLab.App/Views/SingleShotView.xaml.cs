using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using DeskrawlLab.App.Models;
using DeskrawlLab.App.Services;

namespace DeskrawlLab.App.Views;

public partial class SingleShotView : UserControl
{
    private static readonly Dictionary<string, string> StateLabels = new()
    {
        ["vulnerable"] = "易伤",
        ["elite"] = "精英",
        ["immobilized"] = "定身",
        ["slowed"] = "减速",
        ["healthy"] = "健康",
        ["injured"] = "受伤",
        ["bleeding"] = "流血",
        ["poisoned"] = "中毒",
        ["burning"] = "灼烧",
        ["distant"] = "远距"
    };

    /* 稀有度候选来自桥的 meta.rarities（bridge 从 affix.js 的 RARITY_MODEL 逐键派生），
       这里不再写死数组：真源加一档，下拉自动多一项。
       曾经写死过 { common, magic, rare, ... }，magic 在真源里不存在，选它就是静默按传奇 4+1 算。 */
    private readonly List<RarityMetaDto> _rarities = new();

    private readonly LabSession _s;
    private readonly BuildStore _store = new();
    private List<BuildStore.Snapshot> _builds = new();
    private List<SkillDto> _skills = new();
    private string _skillId = "";
    private bool _ready;
    private int _seq;

    public SingleShotView(LabSession session)
    {
        _s = session;
        InitializeComponent();
        FillCombos();
        WireEvents();
        RefreshBuildBox();
        _ = LoadSkillsAsync();
    }

    /// <summary>存档列表刷新。只显示名字，选中项保持。</summary>
    private void RefreshBuildBox(string? select = null)
    {
        _builds = _store.LoadAll();
        var names = _builds.Select(b => b.Name).ToList();
        BuildBox.ItemsSource = names;
        if (select != null && names.Contains(select)) BuildBox.SelectedItem = select;
        else if (names.Count > 0 && BuildBox.SelectedIndex < 0) BuildBox.SelectedIndex = 0;
        BuildNote.Text = names.Count == 0 ? "还没有存档" : $"{names.Count} 份";
    }

    private void SaveBuild_Click(object sender, RoutedEventArgs e)
    {
        var cls = _s.Meta.Classes.FirstOrDefault(c => c.Key == _s.ClassKey)?.Name ?? _s.ClassKey;
        var initial = BuildBox.SelectedItem as string ?? $"{cls} · {DateTime.Now:MM-dd HH:mm}";
        var name = Views.NameDialog.Ask(Window.GetWindow(this), "保存构筑", initial,
            "存的是当前这一份构筑：职业、装备、符文、天赋、状态勾选、药水。同名会覆盖。");
        if (name == null) return;
        var ok = _store.Save(BuildStore.Capture(_s, name));
        RefreshBuildBox(name);
        BuildNote.Text = ok ? "已保存到 " + _store.Dir : "保存失败：" + _store.LastError;
    }

    private async void LoadBuild_Click(object sender, RoutedEventArgs e)
    {
        if (BuildBox.SelectedItem is not string name) return;
        var snap = _builds.FirstOrDefault(b => b.Name == name);
        if (snap == null) { BuildNote.Text = "存档不见了"; RefreshBuildBox(); return; }
        BuildStore.Apply(snap, _s);
        await SyncFromSessionAsync();
        var miss = snap.Missing.Count > 0 ? $" · 缺 {string.Join("、", snap.Missing)}" : "";
        BuildNote.Text = $"已载入 · {snap.SavedAt}{miss}";
    }

    private void DelBuild_Click(object sender, RoutedEventArgs e)
    {
        if (BuildBox.SelectedItem is not string name) return;
        if (MessageBox.Show(Window.GetWindow(this)!, $"删除构筑「{name}」？", "删除",
                MessageBoxButton.OKCancel, MessageBoxImage.Question) != MessageBoxResult.OK) return;
        _store.Delete(name);
        RefreshBuildBox();
        BuildNote.Text = "已删除";
    }

    /// <summary>会话被外部改过（载入构筑、导入存档）之后，把控件刷成会话的样子再重算。</summary>
    private async Task SyncFromSessionAsync()
    {
        _ready = false;
        ClassBox.SelectedItem = _s.Meta.Classes.FirstOrDefault(c => c.Key == _s.ClassKey);
        EleBox.SelectedItem = _s.Meta.Elements.FirstOrDefault(x => x.Key == _s.Element);
        EnemyBox.SelectedItem = _s.Meta.Enemies.FirstOrDefault(x => x.Id == _s.EnemyId);
        SelectRarity(_s.Rarity);
        IlvlBox.Text = _s.Ilvl.ToString();
        if (BuffCombatBox.ItemsSource is List<ConsumableDto> combat)
            BuffCombatBox.SelectedItem = combat.FirstOrDefault(c => c.Id == _s.BuffCombat) ?? combat[0];
        if (BuffUtilBox.ItemsSource is List<ConsumableDto> util)
            BuffUtilBox.SelectedItem = util.FirstOrDefault(c => c.Id == _s.BuffUtil) ?? util[0];
        BuildStateChips();
        if (_s.CritHit == null) CritExpect.IsChecked = true;
        else if (_s.CritHit == 1) CritYes.IsChecked = true;
        else CritNo.IsChecked = true;
        _ready = true;
        await LoadSkillsAsync();
        Recalc();
    }


    private void FillCombos()
    {
        ClassBox.ItemsSource = _s.Meta.Classes;
        ClassBox.SelectedItem = _s.Meta.Classes.FirstOrDefault(c => c.Key == _s.ClassKey);
        EleBox.ItemsSource = _s.Meta.Elements;
        EleBox.SelectedItem = _s.Meta.Elements.FirstOrDefault(e => e.Key == _s.Element);
        EnemyBox.ItemsSource = _s.Meta.Enemies;
        EnemyBox.SelectedItem = _s.Meta.Enemies.FirstOrDefault(e => e.Id == _s.EnemyId);
        BuildRarityBox();

        var combat = new[] { new ConsumableDto { Id = "", Name = "不喝" } }
            .Concat(_s.Meta.Consumables.Where(c => c.Slot == "combat")).ToList();
        var util = new[] { new ConsumableDto { Id = "", Name = "不喝" } }
            .Concat(_s.Meta.Consumables.Where(c => c.Slot == "util")).ToList();
        BuffCombatBox.ItemsSource = combat;
        BuffCombatBox.SelectedIndex = 0;
        BuffUtilBox.ItemsSource = util;
        BuffUtilBox.SelectedIndex = 0;

        BuildStateChips();
        _ready = true;
    }

    /// <summary>
    /// 稀有度下拉：显示 meta.rarities 的 name，值是 key。
    /// supported=false 的档位禁用并加后缀「（词条数无真源）」——白/蓝/金装的词条数没有真源，不许猜（禁区 8）。
    /// ComboBox 的容器是按需生成的，所以禁用要等 ItemContainerGenerator 生成完再贴。
    /// </summary>
    private void BuildRarityBox()
    {
        _rarities.Clear();
        _rarities.AddRange(_s.Meta.Rarities);
        RarityBox.ItemsSource = _rarities.Select(RarityText).ToList();
        RarityBox.ItemContainerGenerator.StatusChanged += (_, _) =>
        {
            if (RarityBox.ItemContainerGenerator.Status != GeneratorStatus.ContainersGenerated) return;
            for (var i = 0; i < _rarities.Count; i++)
                if (RarityBox.ItemContainerGenerator.ContainerFromIndex(i) is ComboBoxItem c)
                    c.IsEnabled = _rarities[i].Supported;
        };
        SelectRarity(_s.Rarity);
    }

    private static string RarityText(RarityMetaDto r) =>
        r.Supported ? r.Name : r.Name + "（词条数无真源）";

    /// <summary>
    /// 按 key 选中稀有度。key 不在真源里（旧存档 / 旧版构筑文件里存过 magic）就退回传奇，
    /// 并把会话里的值改正——否则这个假键会一路带进 calc 参数。
    /// 禁用的档位一律不选，保证「界面显示的那档 == 实际参与计算的那档」。
    /// </summary>
    private void SelectRarity(string? key)
    {
        var idx = _rarities.FindIndex(r => r.Key == key && r.Supported);
        if (idx < 0) idx = _rarities.FindIndex(r => r.Key == "legendary");
        if (idx < 0) idx = _rarities.FindIndex(r => r.Supported);
        if (idx < 0) return;
        RarityBox.SelectedIndex = idx;
        _s.Rarity = _rarities[idx].Key;
    }

    private void BuildStateChips()
    {
        StateWrap.Children.Clear();
        foreach (var key in _s.Meta.StateKeys)
        {
            var cb = new CheckBox
            {
                Content = StateLabels.TryGetValue(key, out var label) ? label : key,
                Style = (Style)FindResource("StateChip"),
                IsChecked = _s.States.TryGetValue(key, out var on) ? on : true,
                Tag = key
            };
            var k = key;
            cb.Checked += (_, _) => { _s.States[k] = true; Recalc(); };
            cb.Unchecked += (_, _) => { _s.States[k] = false; Recalc(); };
            StateWrap.Children.Add(cb);
        }
    }

    private void WireEvents()
    {
        ClassBox.SelectionChanged += async (_, _) =>
        {
            if (!_ready) return;
            if (ClassBox.SelectedItem is ClassDto c)
            {
                _s.ClassKey = c.Key;
                _s.Element = c.Element;
                _s.PrimaryType = c.PrimaryType;
                EleBox.SelectedItem = _s.Meta.Elements.FirstOrDefault(x => x.Key == c.Element);
                await LoadSkillsAsync();
            }
        };
        EleBox.SelectionChanged += (_, _) =>
        {
            if (!_ready || EleBox.SelectedItem is not ElementDto em) return;
            _s.Element = em.Key;
            Recalc();
        };
        EnemyBox.SelectionChanged += (_, _) =>
        {
            if (!_ready || EnemyBox.SelectedItem is not EnemyDto en) return;
            _s.EnemyId = en.Id;
            Recalc();
        };
        RarityBox.SelectionChanged += (_, _) =>
        {
            if (!_ready || RarityBox.SelectedIndex < 0 || RarityBox.SelectedIndex >= _rarities.Count) return;
            var pick = _rarities[RarityBox.SelectedIndex];
            if (!pick.Supported) return;          // 词条数无真源的档位不给选（容器也已经禁用）
            _s.Rarity = pick.Key;
            Recalc();
        };
        IlvlBox.TextChanged += (_, _) =>
        {
            if (!_ready) return;
            if (int.TryParse(IlvlBox.Text, out var v) && v > 0 && v <= 1000)
            {
                _s.Ilvl = v;
                Recalc();
            }
        };
        BuffCombatBox.SelectionChanged += (_, _) =>
        {
            if (!_ready) return;
            _s.BuffCombat = (BuffCombatBox.SelectedItem as ConsumableDto)?.Id ?? "";
            Recalc();
        };
        BuffUtilBox.SelectionChanged += (_, _) =>
        {
            if (!_ready) return;
            _s.BuffUtil = (BuffUtilBox.SelectedItem as ConsumableDto)?.Id ?? "";
            Recalc();
        };
        SkillList.SelectionChanged += (_, _) =>
        {
            if (!_ready || SkillList.SelectedItem is not SkillDto sk) return;
            _skillId = sk.Id;
            Recalc();
        };
        CritExpect.Checked += (_, _) => { _s.CritHit = null; Recalc(); };
        CritYes.Checked += (_, _) => { _s.CritHit = 1; Recalc(); };
        CritNo.Checked += (_, _) => { _s.CritHit = 0; Recalc(); };
        StackBox.TextChanged += (_, _) =>
        {
            if (!_ready) return;
            var t = StackBox.Text.Trim();
            if (t.Length == 0) _s.Stacks = null;
            else if (double.TryParse(t, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) && v >= 0 && v <= 10) _s.Stacks = v;
            else return;
            Recalc();
        };
        BrittleBox.TextChanged += (_, _) =>
        {
            if (!_ready) return;
            if (double.TryParse(BrittleBox.Text.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var v) && v >= 0 && v <= 100)
            {
                _s.BrittleStacks = (int)v;
                Recalc();
            }
        };
    }

    /// <summary>供外部（全技能单发页双击某行）调用：把那个技能选中并重算。</summary>
    public void SelectSkill(string id)
    {
        var hit = _skills.FirstOrDefault(x => x.Id == id);
        if (hit == null) return;
        SkillList.SelectedItem = hit;
        SkillList.ScrollIntoView(hit);
        _skillId = hit.Id;
        Recalc();
    }

    private async Task LoadSkillsAsync()
    {
        _skills = await _s.SkillsAsync(_s.ClassKey);
        SkillList.ItemsSource = _skills;
        var keep = _skills.FirstOrDefault(x => x.Id == _skillId);
        SkillList.SelectedItem = keep ?? _skills.FirstOrDefault();
        if (SkillList.SelectedItem is SkillDto sk) _skillId = sk.Id;
        Recalc();
    }

    private async void Recalc()
    {
        if (_skillId.Length == 0) return;
        var my = ++_seq;
        try
        {
            var r = await _s.CalcAsync(_skillId);
            if (my != _seq) return;            // 有更新的请求在飞，丢掉旧结果
            Render(r);
        }
        catch (Exception ex)
        {
            BigNumber.Text = "—";
            ConfText.Text = "计算失败：" + ex.Message;
        }
    }

    private static string Fmt(double n)
    {
        if (n >= 1e8) return (n / 1e8).ToString("0.00") + "亿";
        if (n >= 1e4) return (n / 1e4).ToString("0.0") + "万";
        return Math.Round(n).ToString("N0", CultureInfo.InvariantCulture);
    }

    private void Render(CalcResultDto r)
    {
        BigNumber.Text = Fmt(r.Total);
        BigUnit.Text = r.Hits > 1 ? $"这一发 · {r.Hits} 段" : "这一发";
        SkillName.Text = r.Skill?.Name ?? "";
        Badge.Text = r.Untouched ? "上限参照" : "已确认";
        Badge.Foreground = (System.Windows.Media.Brush)FindResource(r.Untouched ? "warn" : "success");
        ConfText.Text = r.Untouched
            ? $"当前 {r.StatesOn.Count} 项状态全开，暴击按期望 —— 这是理论上限，不是实战值。取消不成立的勾选，数字立刻按你确认的状态重算。"
            : $"按你勾选的 {r.StatesOn.Count} 项成立生效，其余一律按 0 计；暴击：{CritText(r.CritHit)}，不摊覆盖率。";
        MetaHits.Text = $"命中 {r.Hits} 段";
        MetaPct.Text = r.WeaponDamage > 0 ? $"等效 {r.Total / Math.Max(1, r.WeaponDamage) * 100:0}% 武器伤害" : "";
        MetaStacks.Text = $"静电 {r.Stacks:0} 层";
        MetaDot.Text = r.Dot != null && r.Dot.Total > 0
            ? $"另有持续 {Fmt(r.Dot.Total)}（{r.Dot.Dur:0} 秒内 {r.Dot.Ticks} 跳，不并入这一发）"
            : "";
        RenderTriggers(r);

        ZoneList.ItemsSource = r.Zones;
        RenderPanel(r.Panel);
    }

    /* 「这一次触发了什么」：候选由引擎给（只含真穿了、技能也对得上的），
       这里只负责画勾选框并把用户的选择写回会话。绝不在这里算任何数。 */
    private void RenderTriggers(CalcResultDto r)
    {
        var list = r.Triggers ?? new List<TriggerDto>();
        TriggerBox.Children.Clear();
        TriggerCard.Visibility = list.Count == 0 ? Visibility.Collapsed : Visibility.Visible;
        if (list.Count == 0) return;

        foreach (var t in list)
        {
            var cb = new CheckBox
            {
                Content = t.Name + (t.Active ? $"　+{Fmt(t.Total)}（{t.Dur:0} 秒内 {t.Ticks} 跳）" : ""),
                IsChecked = _s.Triggers.TryGetValue(t.Id, out var v) ? v == 1 : false,
                Margin = new Thickness(0, 2, 0, 0),
                ToolTip = t.Why
            };
            var id = t.Id;
            cb.Checked += (_, _) => { _s.Triggers[id] = 1; Recalc(); };
            cb.Unchecked += (_, _) => { _s.Triggers[id] = 0; Recalc(); };
            TriggerBox.Children.Add(cb);

            if (!t.Active && !string.IsNullOrEmpty(t.Reason))
            {
                TriggerBox.Children.Add(new TextBlock
                {
                    Text = t.Reason,
                    Style = (Style)FindResource("MutedText"),
                    Margin = new Thickness(20, 0, 0, 2),
                    TextWrapping = TextWrapping.Wrap
                });
            }
        }
    }

    private static string CritText(int? crit) => crit switch    {
        1 => "这一发暴击",
        0 => "这一发未暴击",
        _ => "期望"
    };

    private void RenderPanel(PanelDto? p)
    {
        PanelWrap.Children.Clear();
        if (p == null) return;
        var items = new (string, string)[]
        {
            ("主属性", p.Primary.ToString("0")),
            ("暴击率", p.CritChance.ToString("0.0") + "%"),
            ("暴击伤害", p.CritDamage.ToString("0") + "%"),
            ("攻速", p.AttackSpeed.ToString("0.0") + "%"),
            ("全伤", p.AllDmg.ToString("0") + "%"),
            ("元素伤", p.Ele.ToString("0") + "%"),
            ("强力伤", p.Strong.ToString("0") + "%"),
            ("特殊伤", p.Special.ToString("0") + "%"),
            ("DoT 伤", p.Dot.ToString("0") + "%")
        };
        foreach (var (k, v) in items)
        {
            var b = new Border
            {
                Background = (System.Windows.Media.Brush)FindResource("surface-2"),
                CornerRadius = new CornerRadius(5),
                Padding = new Thickness(9, 6, 9, 6),
                Margin = new Thickness(0, 0, 8, 8),
                Width = 88,
                Child = new StackPanel
                {
                    Children =
                    {
                        new TextBlock { Text = k, FontSize = 10, TextWrapping = TextWrapping.NoWrap,
                                        Foreground = (System.Windows.Media.Brush)FindResource("text-muted") },
                        new TextBlock { Text = v, FontSize = 13, Margin = new Thickness(0, 2, 0, 0),
                                        TextWrapping = TextWrapping.NoWrap }
                    }
                }
            };
            PanelWrap.Children.Add(b);
        }
    }

    /// <summary>
    /// 从存档导入：只负责「选文件 → 选角色 → 把 Data 递过去 → 刷新界面」。
    /// 解密在 SaveReader（C#），数值映射在 bridge 的 cfgFromSave（JS），这里一行数值都不算。
    /// </summary>
    private async void Import_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            var path = SaveReader.FindSaveFile();
            if (path == null)
            {
                var ofd = new Microsoft.Win32.OpenFileDialog
                {
                    Title = "找到 Deskrawl 的 save.json",
                    Filter = "存档 (save.json)|save.json|JSON (*.json)|*.json|所有文件|*.*"
                };
                if (ofd.ShowDialog(Window.GetWindow(this)) != true) return;
                path = ofd.FileName;
            }

            using var doc = SaveReader.LoadDecrypted(path);
            var slots = SaveReader.ListSlots(doc);
            if (slots.Count == 0) { ImportNote.Text = "存档里没有槽位"; return; }

            var dlg = new ImportDialog(path, slots) { Owner = Window.GetWindow(this) };
            if (dlg.ShowDialog() != true) return;

            var data = SaveReader.DataOf(doc, dlg.SelectedIndex);
            ImportBtn.IsEnabled = false;
            ImportNote.Text = "导入中…";
            var sum = await _s.ImportFromSaveAsync(data);
            ImportBtn.IsEnabled = true;
            if (sum == null) { ImportNote.Text = "导入失败"; return; }

            // 存档可能换了职业/元素：下拉框要跟着走，再重算
            ClassBox.SelectedItem = _s.Meta.Classes.FirstOrDefault(c => c.Key == _s.ClassKey);
            EleBox.SelectedItem = _s.Meta.Elements.FirstOrDefault(x => x.Key == _s.Element);
            _skillId = "";
            await LoadSkillsAsync();
            Recalc();

            var warn = sum.Warnings.Count > 0 ? $" · {sum.Warnings.Count} 条提醒" : "";
            ImportNote.Text = $"已导入 {sum.Hero} Lv{sum.Level} · {sum.RuneCount} 符文 · {sum.EquipCount} 件装备{warn}";
            if (sum.Warnings.Count > 0)
                MessageBox.Show(Window.GetWindow(this)!, string.Join("\n", sum.Warnings),
                    "导入完成，但有几处没进计算", MessageBoxButton.OK, MessageBoxImage.Information);
        }
        catch (Exception ex)
        {
            ImportBtn.IsEnabled = true;
            ImportNote.Text = "导入失败";
            MessageBox.Show(Window.GetWindow(this)!, ex.Message, "读存档失败", MessageBoxButton.OK, MessageBoxImage.Warning);
        }
    }

    /// <summary>
    /// 对拍卡：读存档里的真实角色 → 让引擎在「状态全关」条件下算这一发 → 弹区间。
    /// 这是「计算器 == 游戏飘字」唯一不靠人眼的闭环；界面只显示，不计算。
    /// </summary>
    private async void Calibrate_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            if (string.IsNullOrEmpty(_skillId)) { ImportNote.Text = "先左边选一个技能"; return; }

            var path = SaveReader.FindSaveFile();
            if (path == null)
            {
                var ofd = new Microsoft.Win32.OpenFileDialog
                {
                    Title = "找到 Deskrawl 的 save.json",
                    Filter = "存档 (save.json)|save.json|JSON (*.json)|*.json|所有文件|*.*"
                };
                if (ofd.ShowDialog(Window.GetWindow(this)) != true) return;
                path = ofd.FileName;
            }

            CalibrateBtn.IsEnabled = false;
            ImportNote.Text = "对拍中…";

            using var doc = SaveReader.LoadDecrypted(path);
            var slots = SaveReader.ListSlots(doc);
            if (slots.Count == 0) { ImportNote.Text = "存档里没有槽位"; return; }
            var index = 0;
            if (slots.Count > 1)
            {
                var pick = new ImportDialog(path, slots) { Owner = Window.GetWindow(this) };
                if (pick.ShowDialog() != true) { ImportNote.Text = "已取消"; return; }
                index = pick.SelectedIndex;
            }

            var card = await _s.CalibrateAsync(SaveReader.DataOf(doc, index), _skillId);
            ImportNote.Text = $"对拍卡 · {card.Skill?.Name}";
            new CalibrateDialog(card) { Owner = Window.GetWindow(this) }.ShowDialog();
        }
        catch (Exception ex)
        {
            ImportNote.Text = "对拍失败";
            MessageBox.Show(Window.GetWindow(this)!, ex.Message, "生成对拍卡失败", MessageBoxButton.OK, MessageBoxImage.Warning);
        }
        finally
        {
            CalibrateBtn.IsEnabled = true;
        }
    }
}
