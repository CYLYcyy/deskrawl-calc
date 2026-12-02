using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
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

    private static readonly string[] Rarities = { "common", "magic", "rare", "legendary", "divine", "ancient" };
    private static readonly Dictionary<string, string> RarityNames = new()
    {
        ["common"] = "白装", ["magic"] = "蓝装", ["rare"] = "金装",
        ["legendary"] = "传奇", ["divine"] = "神圣", ["ancient"] = "远古"
    };

    private readonly LabSession _s;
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
        _ = LoadSkillsAsync();
    }

    private void FillCombos()
    {
        ClassBox.ItemsSource = _s.Meta.Classes;
        ClassBox.SelectedItem = _s.Meta.Classes.FirstOrDefault(c => c.Key == _s.ClassKey);
        EleBox.ItemsSource = _s.Meta.Elements;
        EleBox.SelectedItem = _s.Meta.Elements.FirstOrDefault(e => e.Key == _s.Element);
        EnemyBox.ItemsSource = _s.Meta.Enemies;
        EnemyBox.SelectedItem = _s.Meta.Enemies.FirstOrDefault(e => e.Id == _s.EnemyId);
        RarityBox.ItemsSource = Rarities.Select(r => RarityNames[r]).ToList();
        RarityBox.SelectedIndex = Math.Max(0, Array.IndexOf(Rarities, _s.Rarity));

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
            if (!_ready || RarityBox.SelectedIndex < 0) return;
            _s.Rarity = Rarities[RarityBox.SelectedIndex];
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
        Badge.Foreground = (System.Windows.Media.Brush)FindResource(r.Untouched ? "Warn" : "Ok");
        ConfText.Text = r.Untouched
            ? $"当前 {r.StatesOn.Count} 项状态全开，暴击按期望 —— 这是理论上限，不是实战值。取消不成立的勾选，数字立刻按你确认的状态重算。"
            : $"按你勾选的 {r.StatesOn.Count} 项成立生效，其余一律按 0 计；暴击：{CritText(r.CritHit)}，不摊覆盖率。";
        MetaHits.Text = $"命中 {r.Hits} 段";
        MetaPct.Text = r.WeaponDamage > 0 ? $"等效 {r.Total / Math.Max(1, r.WeaponDamage) * 100:0}% 武器伤害" : "";
        MetaStacks.Text = $"静电 {r.Stacks:0} 层";

        ZoneList.ItemsSource = r.Zones;
        RenderPanel(r.Panel);
    }

    private static string CritText(int? crit) => crit switch
    {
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
                Background = (System.Windows.Media.Brush)FindResource("Panel2"),
                CornerRadius = new CornerRadius(5),
                Padding = new Thickness(10, 6, 10, 6),
                Margin = new Thickness(0, 0, 8, 8),
                Child = new StackPanel
                {
                    Children =
                    {
                        new TextBlock { Text = k, FontSize = 10, Foreground = (System.Windows.Media.Brush)FindResource("Muted") },
                        new TextBlock { Text = v, FontSize = 13, Margin = new Thickness(0, 2, 0, 0) }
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
}
