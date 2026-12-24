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
    /* 程序化填 CastBox 时不要触发重算 */
    private bool _syncCast;
    /* 启动参数（--skill / --cast）可能在技能表还没加载完就下达：先记下，加载完再套用 */
    private string? _pendingSkill;
    private int? _pendingCast;
    private int _seq;

    /* 状态徽标：状态 key → 勾选框右边那个「已含 +x%」。数字一个都不在这里算，
       全部来自 bridge 的 singleShotStateCosts（引擎唯一实现），这里只按文案规则上色。
       没有它就等于桌面端自己再拼一遍 20 次单跳，那就是第二份口径（AGENTS.md §六.2 禁区）。 */
    private readonly Dictionary<string, TextBlock> _costBadges = new();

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
        _s.SetBuildSource($"构筑「{name}」");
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
        UpdateElementChip();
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
        UpdateElementChip();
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
        _costBadges.Clear();
        foreach (var key in _s.Meta.StateKeys)
        {
            // 勾选框内容 = 状态名 + 代价徽标。徽标跟着勾选框走，位置才不会跳。
            var badge = new TextBlock
            {
                Style = Res.Style(this, "CostBadge"),
                Text = "—",
                ToolTip = "代价：等这一发算出来"
            };
            var row = new StackPanel { Orientation = Orientation.Horizontal };
            row.Children.Add(new TextBlock
            {
                Text = LabelOf(key),
                VerticalAlignment = VerticalAlignment.Center
            });
            row.Children.Add(badge);

            var cb = new CheckBox
            {
                Content = row,
                Style = Res.Style("StateChip"),
                IsChecked = _s.States.TryGetValue(key, out var on) ? on : true,
                Tag = key
            };
            var k = key;
            // Content 换成 StackPanel 后勾选框自己没有可读名字了（读屏读到空），显式补上
            System.Windows.Automation.AutomationProperties.SetName(cb, LabelOf(key));
            cb.Checked += (_, _) => { _s.States[k] = true; Recalc(); };
            cb.Unchecked += (_, _) => { _s.States[k] = false; Recalc(); };
            _costBadges[key] = badge;
            StateWrap.Children.Add(cb);
        }
    }

    private static string LabelOf(string key) => StateLabels.TryGetValue(key, out var label) ? label : key;

    /// <summary>
    /// 元素跟着技能走。技能自带元素（data.js 里每个技能的 ele），装备的元素词条按同一系计入；
    /// 所以「法师 + 火球术 + 元素物理」算出来的不是火球术 —— 装备按物理生成，这一发吃不到火系词条，
    /// 数字接近腰斩，面板还显示「元素伤 0%」。技能没有元素（增益 / 位移类）就保持上一个，不来回跳。
    /// </summary>
    private void SyncElementToSkill(SkillDto? sk)
    {
        if (sk != null && !string.IsNullOrEmpty(sk.Ele) && sk.Ele != _s.Element) _s.Element = sk.Ele!;
        UpdateElementChip();
    }

    /// <summary>元素只读回显：色点 + 名字，值等于会话里的元素（= 所选技能的元素）。</summary>
    private void UpdateElementChip()
    {
        var el = _s.Meta.Elements.FirstOrDefault(x => x.Key == _s.Element);
        var name = el?.Name ?? _s.Element;
        EleText.Text = name;
        EleDot.Background = BrushOf(el?.Color) ?? Res.Brush("text-muted");

        var sk = _skills.FirstOrDefault(x => x.Id == _skillId);
        if (sk == null)
            EleChip.ToolTip = "元素随技能：选一个技能，元素就跟到它那一系（还没选技能时用职业默认）。";
        else if (string.IsNullOrEmpty(sk.Ele))
            EleChip.ToolTip = $"{sk.Name} 没有元素（增益 / 位移类），元素保持上一项：{name}。";
        else
            EleChip.ToolTip = $"元素随技能：{sk.Name} 是{name}。装备的元素词条按这一系计入，换技能会跟着换。";
    }

    private static System.Windows.Media.Brush? BrushOf(string? hex)
    {
        if (string.IsNullOrWhiteSpace(hex)) return null;
        try { return (System.Windows.Media.Brush)new System.Windows.Media.BrushConverter().ConvertFromString(hex)!; }
        catch { return null; }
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
                UpdateElementChip();
                await LoadSkillsAsync();
                ShowNotice($"已切换到「{c.Name}」：技能列表已刷新，元素跟着所选技能走，当前这一发按新职业重新计算。");
            }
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
            SyncElementToSkill(sk);
            SyncCastSelect(sk);
            Recalc();
        };
        CritExpect.Checked += (_, _) => { _s.CritHit = null; Recalc(); };
        CritYes.Checked += (_, _) => { _s.CritHit = 1; Recalc(); };
        CritNo.Checked += (_, _) => { _s.CritHit = 0; Recalc(); };
        CastBox.SelectionChanged += (_, _) =>
        {
            if (!_ready || _syncCast || CastBox.SelectedIndex < 0) return;
            _s.CastIndex = CastBox.SelectedIndex + 1;
            Recalc();
        };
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
        if (_skills.Count == 0) { _pendingSkill = id; return; }
        var hit = _skills.FirstOrDefault(x => x.Id == id);
        if (hit == null) return;
        SkillList.SelectedItem = hit;
        SkillList.ScrollIntoView(hit);
        _skillId = hit.Id;
        SyncCastSelect(hit);
        Recalc();
    }

    private async Task LoadSkillsAsync()
    {
        _skills = await _s.SkillsAsync(_s.ClassKey);
        SkillList.ItemsSource = _skills;
        var keep = _skills.FirstOrDefault(x => x.Id == _skillId);
        SkillList.SelectedItem = keep ?? _skills.FirstOrDefault();
        if (_pendingSkill != null)
        {
            var want = _skills.FirstOrDefault(x => x.Id == _pendingSkill);
            if (want != null) SkillList.SelectedItem = want;
            _pendingSkill = null;
        }
        if (SkillList.SelectedItem is SkillDto sk) { _skillId = sk.Id; SyncElementToSkill(sk); SyncCastSelect(sk); }
        if (_pendingCast != null) { SetCastIndex(_pendingCast.Value); _pendingCast = null; }
        Recalc();
    }

    /* 施放次序型技能（三重击/震地击/气弹）：每第 N 次施放替换成强化形态，不是同一发叠两段。
       只在这一发「是第几次」上切换；不是这类技能就整块隐藏，CastIndex 归 1。 */
    private void SyncCastSelect(SkillDto? sk)
    {
        var every = sk?.CycleEvery ?? 0;
        _syncCast = true;
        try
        {
            if (every <= 1)
            {
                CastCard.Visibility = Visibility.Collapsed;
                CastBox.ItemsSource = null;
                CastNote.Text = "";
                _s.CastIndex = 1;
                return;
            }
            var items = new List<string>();
            for (var i = 1; i <= every; i++) items.Add("第 " + i + " 次" + (i == every ? "（强化）" : ""));
            CastCard.Visibility = Visibility.Visible;
            CastBox.ItemsSource = items;
            CastBox.SelectedIndex = 0;
            _s.CastIndex = 1;
            CastNote.Text = "每第 " + every + " 次施放替换为强化形态，不是同一发叠两段";
        }
        finally { _syncCast = false; }
    }

    /// <summary>供 --cast=N 用：把「第几次施放」拨到第 N 次（超出范围取强化那一次）。</summary>
    public void SetCastIndex(int n)
    {
        if (n < 1) return;
        if (CastBox.Items.Count == 0) { _pendingCast = n; return; }
        var idx = Math.Min(n, CastBox.Items.Count) - 1;
        _syncCast = true;
        try { CastBox.SelectedIndex = idx; }
        finally { _syncCast = false; }
        _s.CastIndex = idx + 1;
        Recalc();
    }

    /// <summary>非阻塞提示：就地显示在工具条下方，可手动关掉；替代打断输入的 MessageBox。</summary>
    private void ShowNotice(string text)
    {
        NoticeText.Text = text;
        NoticeBar.Visibility = Visibility.Visible;
    }

    private void NoticeClose_Click(object sender, RoutedEventArgs e)
    {
        NoticeBar.Visibility = Visibility.Collapsed;
        NoticeText.Text = "";
    }

    private async void Recalc()
    {
        if (_skillId.Length == 0) { RenderEmpty(); return; }
        var my = ++_seq;
        SetBusy(true);
        try
        {
            var r = await _s.CalcAsync(_skillId);
            if (my != _seq) return;            // 有更新的请求在飞，丢掉旧结果
            Render(r);
            UpdatedText.Text = "更新于 " + DateTime.Now.ToString("HH:mm:ss");
            await LoadStateCostsAsync(my);     // 一次 RPC 拿全表，绝不在这里自己相除
        }
        catch (Exception ex)
        {
            if (my != _seq) return;
            BigNumber.Text = "—";
            UpdatedText.Text = "";
            ConfText.Text = "计算失败：" + ex.Message;
            ClearCostBadges("这一项算不出：" + ex.Message);
        }
        finally
        {
            if (my == _seq) SetBusy(false);
        }
    }

    /// <summary>忙态：按钮全禁用 + 大数字位置放占位文案（不是留着上一次的数冒充新结果）。</summary>
    private void SetBusy(bool busy)
    {
        foreach (var b in ActionButtons()) b.IsEnabled = !busy;
        if (busy) BigNumber.Text = "计算中…";
    }

    private IEnumerable<Button> ActionButtons()
    {
        yield return ImportBtn;
        yield return ImportMemBtn;
        yield return CalibrateBtn;
        yield return SaveBuildBtn;
        yield return LoadBuildBtn;
        yield return DelBuildBtn;
    }

    /// <summary>空态：没技能 / 算不出来时给一句人话，不留白屏也不留上一次的旧数。</summary>
    private void RenderEmpty()
    {
        BigNumber.Text = "—";
        BigUnit.Text = "这一发";
        SkillName.Text = "";
        UpdatedText.Text = "";
        Badge.Text = "未选技能";   // 空态不能挂「上限参照」：那是对某个数的声明，这里没有数
        Badge.Foreground = Res.Brush("warn");
        ConfText.Text = _skills.Count == 0
            ? "这个职业没有可计算的技能：换一个职业，或者先从存档导入一份构筑。"
            : "先选一个技能，才能算这一发，也才能算每位状态的代价。";
        MetaHits.Text = "";
        MetaPct.Text = "";
        MetaStacks.Text = "";
        MetaDot.Text = "";
        ZoneList.ItemsSource = null;
        PanelWrap.Children.Clear();
        TriggerBox.Children.Clear();
        TriggerCard.Visibility = Visibility.Collapsed;
        ClearCostBadges("先选一个技能");
        SetBusy(false);
    }

    /// <summary>
    /// 一次 RPC 取全部 10 位的代价（bridge → Engine.singleShotStateCosts）。
    /// 失败只影响徽标：主数字是另一条通道算出来的，不许因为徽标失败就清空它。
    /// </summary>
    private async Task LoadStateCostsAsync(int my)
    {
        StateCostsDto? dto = null;
        string? err = null;
        try
        {
            var p = _s.ToParams();
            p["skillId"] = _skillId;
            var el = await _s.Core.CallAsync("singleShotStateCosts", p);
            dto = Json.To<StateCostsDto>(el);
        }
        catch (Exception ex)
        {
            err = ex.Message;
        }
        if (my != _seq) return;
        RenderStateCosts(dto, err);
    }

    private void RenderStateCosts(StateCostsDto? dto, string? err)
    {
        if (dto == null || !dto.Ok)
        {
            ClearCostBadges(dto?.Message ?? err ?? "引擎没有给出这一发的状态代价");
            return;
        }

        foreach (var kv in _costBadges)
        {
            var key = kv.Key;
            var badge = kv.Value;
            var on = _s.States.TryGetValue(key, out var v) ? v : true;
            var label = LabelOf(key);

            StateCostDto? c = null;
            if (dto.Costs != null && dto.Costs.TryGetValue(key, out var hit)) c = hit;

            if (c == null || c.Pct == null)
            {
                badge.Text = "—";
                badge.Foreground = Res.Brush("text-dim");
                badge.ToolTip = label + "：基准为 0，算不出比率";
                continue;
            }

            var p = c.Pct.Value;
            var pair = "不成立 " + Fmt(c.Before ?? 0) + " → 成立 " + Fmt(c.After ?? 0) + "（" + FmtPct(p, 2) + "）";

            if (p == 0)
            {
                badge.Text = "—";
                badge.Foreground = Res.Brush("text-dim");
                badge.ToolTip = label + "：这个状态对当前技能的这一发没有影响（引擎给的 Δ 正好是 0）";
            }
            else if (Math.Abs(p) < 0.05)
            {
                badge.Text = "≈0";
                badge.Foreground = Res.Brush("text-dim");
                badge.ToolTip = label + "：" + pair + "，四舍五入不到 0.1%；" + (on ? "当前已勾选" : "当前未勾选");
            }
            else
            {
                badge.Text = (on ? "已含 " : "勾上 ") + FmtPct(p, 1);
                // 正收益 success、负收益 danger（不是 warn：warn 是「注意/上限参照」，会跟错误混色）
                badge.Foreground = Res.Brush(p > 0 ? "success" : "danger");
                badge.ToolTip = label + "：" + (on ? "当前已勾选，这一发已含它" : "当前未勾选，勾上才按这个数算")
                    + "；" + pair + "；其余状态按你当前勾选固定";
            }
        }
    }

    private void ClearCostBadges(string reason)
    {
        foreach (var kv in _costBadges)
        {
            kv.Value.Text = "—";
            kv.Value.Foreground = Res.Brush("text-dim");
            kv.Value.ToolTip = LabelOf(kv.Key) + "：" + reason;
        }
    }

    /// <summary>与 web 的 fmtPct 同形：带符号、固定小数位、% 结尾。</summary>
    private static string FmtPct(double v, int digits) =>
        (v >= 0 ? "+" : "") + v.ToString("F" + digits, CultureInfo.InvariantCulture) + "%";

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
        Badge.Foreground = Res.Brush(r.Untouched ? "warn" : "success");
        ConfText.Text = r.Untouched
            ? $"当前 {r.StatesOn.Count} 项状态全开，暴击按期望 —— 这是理论上限，不是实战值。取消不成立的勾选，数字立刻按你确认的状态重算。"
            : $"按你勾选的 {r.StatesOn.Count} 项成立生效，其余一律按 0 计；暴击：{CritText(r.CritHit)}，不摊覆盖率。";
        var inst = (r.Parts ?? new List<PartDto>()).Count;
        MetaHits.Text = inst > 1 ? $"命中 {r.Hits} 段 · {inst} 个伤害实例" : $"命中 {r.Hits} 段";
        if (r.Cycle != null) MetaHits.Text += $" · 第 {_s.CastIndex} 次施放" + (r.Empowered ? "（强化）" : "");
        MetaPct.Text = r.WeaponDamage > 0 ? $"等效 {r.Total / Math.Max(1, r.WeaponDamage) * 100:0}% 武器伤害" : "";
        MetaStacks.Text = $"静电 {r.Stacks:0} 层";
        MetaDot.Text = r.Dot != null && r.Dot.Total > 0
            ? $"另有持续 {Fmt(r.Dot.Total)}（{r.Dot.Dur:0} 秒内 {r.Dot.Ticks} 跳，不并入这一发）"
            : "";
        RenderParts(r);
        RenderTriggers(r);

        ZoneList.ItemsSource = r.Zones;
        RenderPanel(r.Panel);
    }

    /* 「伤害实例」：一次施放里每一段独立结算的伤害。只画引擎给的 parts，这里不算任何数。 */
    private void RenderParts(CalcResultDto r)
    {
        var list = r.Parts ?? new List<PartDto>();
        PartBox.Children.Clear();
        /* 施放次序型技能即使只有 1 段也要出这张卡：它要说清「这一发是第几次、是不是强化形态」 */
        var show = list.Count > 1 || r.Cycle != null;
        PartsCard.Visibility = show ? Visibility.Visible : Visibility.Collapsed;
        if (!show) return;
        if (r.Cycle != null)
        {
            PartBox.Children.Add(new TextBlock
            {
                Text = "施放次序：第 " + _s.CastIndex + " 次施放" + (r.Empowered ? "（强化形态）" : "（普通形态）")
                       + " · 每第 " + r.Cycle + " 次替换为强化形态，不是同一发叠两段",
                Style = Res.Style("FsCaption"),
                Foreground = Res.Brush("text-muted"),
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 0, 0, 6)
            });
        }

        double sum = list.Sum(p => p.Value);
        for (var idx = 0; idx < list.Count; idx++)
        {
            var p = list[idx];
            var g = new Grid { Margin = new Thickness(0, 3, 0, 3) };
            for (int i = 0; i < 4; i++) g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(i switch { 0 => 64, 1 => 76, 2 => 96, _ => 96 }) });
            g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            var ele = new TextBlock { Text = EleLabel(p.Ele), Style = Res.Style("FsSmall") };
            Grid.SetColumn(ele, 0); g.Children.Add(ele);

            var pct = new TextBlock { Text = p.Pct.ToString("0.##", CultureInfo.InvariantCulture) + "%", Style = Res.Style("FsSmall"), Foreground = Res.Brush("text-muted") };
            Grid.SetColumn(pct, 1); g.Children.Add(pct);

            var val = new TextBlock { Text = Fmt(p.Value), Style = Res.Style("FsSmall"), Foreground = Res.Brush("accent"), FontFamily = new System.Windows.Media.FontFamily("Consolas, Microsoft YaHei UI") };
            Grid.SetColumn(val, 2); g.Children.Add(val);

            // 逐段暴击：跟随全局 / 暴击 / 未暴击。选择写回会话，重算由引擎做。
            var crit = new ComboBox { Width = 92, HorizontalAlignment = HorizontalAlignment.Left };
            crit.ItemsSource = new[] { "跟随全局", "暴击", "未暴击" };
            _s.PartCrit.TryGetValue(_skillId, out var cur);
            var curVal = cur != null && idx < cur.Length ? cur[idx] : -1;
            crit.SelectedIndex = curVal == 1 ? 1 : curVal == 0 ? 2 : 0;
            var i2 = idx;
            crit.SelectionChanged += (_, _) =>
            {
                if (!_s.PartCrit.TryGetValue(_skillId, out var arr) || arr.Length < list.Count)
                {
                    arr = new int[list.Count];
                    for (var k = 0; k < arr.Length; k++) arr[k] = -1;
                    _s.PartCrit[_skillId] = arr;
                }
                arr[i2] = crit.SelectedIndex == 1 ? 1 : crit.SelectedIndex == 2 ? 0 : -1;
                Recalc();
            };
            Grid.SetColumn(crit, 3); g.Children.Add(crit);

            var share = new TextBlock
            {
                Text = sum > 0 ? (p.Value / sum * 100).ToString("0.0", CultureInfo.InvariantCulture) + "%" : "—",
                Style = Res.Style("FsSmall"),
                Foreground = Res.Brush("text-muted")
            };
            Grid.SetColumn(share, 4); g.Children.Add(share);

            PartBox.Children.Add(g);
        }
    }

    private static string EleLabel(string? ele) => ele switch
    {
        "physical" => "物理",
        "fire" => "火焰",
        "cold" => "冰霜",
        "lightning" => "闪电",
        "poison" => "剧毒",
        "arcane" => "奥术",
        _ => ele ?? "—"
    };

    private static string CritLabel(int? crit) => crit switch
    {
        1 => "暴击",
        0 => "未暴击",
        _ => "期望"
    };

    /* 「这一次触发了什么」：候选由引擎给（只含真穿了、技能也对得上的），
       这里只负责画勾选框并把用户的选择写回会话。绝不在这里算任何数。 */
    private void RenderTriggers(CalcResultDto r)
    {
        var list = r.Triggers ?? new List<TriggerDto>();
        var chain = r.TriggerChains;
        var chainWarnings = chain?.Warnings ?? new List<string>();
        TriggerBox.Children.Clear();
        var chainEquipped = chain != null && (chain.Equipped.Belt || chain.Equipped.Boots || chain.Equipped.Shoulder);
        TriggerCard.Visibility = (list.Count == 0 && !chainEquipped) ? Visibility.Collapsed : Visibility.Visible;
        if (list.Count == 0 && !chainEquipped) return;

        if (chainEquipped)
        {
            var names = new List<string>();
            if (chain!.Equipped.Belt) names.Add("战饮腰带");
            if (chain.Equipped.Boots) names.Add("炼血者之履");
            if (chain.Equipped.Shoulder) names.Add("收割者护肩");
            TriggerBox.Children.Add(new TextBlock
            {
                Text = "联动装备：" + string.Join(" + ", names),
                Style = Res.Style("FsSmall"),
                Margin = new Thickness(0, 2, 0, 2)
            });
            foreach (var w in chainWarnings)
            {
                TriggerBox.Children.Add(new TextBlock
                {
                    Text = "⚠ " + w,
                    Style = Res.Style("MutedText"),
                    TextWrapping = TextWrapping.Wrap,
                    Margin = new Thickness(10, 0, 0, 2)
                });
            }
        }

        foreach (var t in list)
        {
            var extra = t.Active
                ? (t.Kind == "talent" && t.Dur <= 0
                    ? $"　+{Fmt(t.Total)}（一次性爆炸，按暴击期望）"
                    : $"　+{Fmt(t.Total)}（{t.Dur:0} 秒内 {t.Ticks} 跳）")
                : "";
            var cb = new CheckBox
            {
                Content = t.Name + extra,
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
                    Style = Res.Style("MutedText"),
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
                Background = Res.Brush("surface-2"),
                CornerRadius = new CornerRadius(5),
                Padding = new Thickness(9, 6, 9, 6),
                Margin = new Thickness(0, 0, 8, 8),
                Width = 88,
                Child = new StackPanel
                {
                    Children =
                    {
                        new TextBlock { Text = k, Style = Res.Style("FsCaption"), TextWrapping = TextWrapping.NoWrap,
                                        Foreground = Res.Brush("text-muted") },
                        new TextBlock { Text = v, Style = Res.Style("FsBody"), Margin = new Thickness(0, 2, 0, 0),
                                        TextWrapping = TextWrapping.NoWrap }
                    }
                }
            };
            PanelWrap.Children.Add(b);
        }
    }

    /// <summary>
    /// 从游戏内存导入：读活进程（C# MemoryReader 只读字节）→ 把快照交给 bridge.cfgFromMemory 重建面板 → 刷新界面。
    /// 失败原因直接显示在 ImportNote（截断）并弹一次完整消息，不静默退回合成怪。
    /// </summary>
    private async void ImportMemory_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            ImportMemBtn.IsEnabled = false;
            ImportMemBtn.Content = "正在读取…";
            ImportNote.Text = "正在读取游戏内存（只读）…";
            MemoryReader.Snapshot snap;
            try { snap = MemoryReader.Read(); }
            catch (Exception ex)
            {
                ImportNote.Text = "读取失败";
                ShowNotice("读取游戏内存失败：" + ex.Message);
                return;
            }

            var sum = await _s.ImportFromMemoryAsync(snap.Payload);
            if (sum == null) { ImportNote.Text = "读取失败：引擎没有返回 cfgFromMemory 结果"; return; }

            // 可能换了职业/元素：回显跟着走，再重算
            ClassBox.SelectedItem = _s.Meta.Classes.FirstOrDefault(c => c.Key == _s.ClassKey);
            UpdateElementChip();
            _skillId = "";
            await LoadSkillsAsync();
            Recalc();

            var warn = sum.Warnings.Count > 0 ? $" · {sum.Warnings.Count} 条提醒" : "";
            ImportNote.Text = $"已从游戏读取 {sum.Hero} Lv{sum.Level} · {sum.RuneCount} 符文 · {sum.EquipCount} 件装备 · {sum.InventoryCount} 件背包 · {sum.StorageCount} 件仓库{warn}";
            var result = new ImportResultDialog(sum, _s) { Owner = Window.GetWindow(this) };
            result.ShowDialog();
            var owner = Window.GetWindow(this);
            var answer = MessageBox.Show(owner,
                $"已读取 {sum.Hero} Lv{sum.Level} 的当前配置。\n\n是否将这份读取信息保存为一个配置？保存后可在「存档」下拉里随时载入。",
                "保存读取的配置", MessageBoxButton.YesNo, MessageBoxImage.Question);
            if (answer == MessageBoxResult.Yes)
            {
                var suggested = $"{sum.Hero} Lv{sum.Level} · {DateTime.Now:MM-dd HH:mm}";
                var name = Views.NameDialog.Ask(owner, "保存读取的配置", suggested,
                    "把当前读取到的配装保存成一份配置；同名会覆盖。之后在「存档」里载入。");
                if (name != null)
                {
                    var ok = _store.Save(BuildStore.Capture(_s, name));
                    RefreshBuildBox(name);
                    BuildNote.Text = ok ? "已保存读取的配置：" + name : "保存失败：" + _store.LastError;
                }
            }
        }
        catch (Exception ex)
        {
            ImportNote.Text = "读取失败";
            ShowNotice("读取游戏内存失败：" + ex.Message);
        }
        finally
        {
            ImportMemBtn.Content = "从游戏读取";
            ImportMemBtn.IsEnabled = true;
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

            // 存档可能换了职业/元素：回显要跟着走，再重算
            ClassBox.SelectedItem = _s.Meta.Classes.FirstOrDefault(c => c.Key == _s.ClassKey);
            UpdateElementChip();
            _skillId = "";
            await LoadSkillsAsync();
            Recalc();

            var warn = sum.Warnings.Count > 0 ? $" · {sum.Warnings.Count} 条提醒" : "";
            ImportNote.Text = $"已导入 {sum.Hero} Lv{sum.Level} · {sum.RuneCount} 符文 · {sum.EquipCount} 件装备{warn}";
            if (sum.Warnings.Count > 0)
                ShowNotice("导入完成，但有几处没进计算：\n" + string.Join("\n", sum.Warnings));
        }
        catch (Exception ex)
        {
            ImportBtn.IsEnabled = true;
            ImportNote.Text = "导入失败";
            ShowNotice("读存档失败：" + ex.Message);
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
            ShowNotice("生成对拍卡失败：" + ex.Message);
        }
        finally
        {
            CalibrateBtn.IsEnabled = true;
        }
    }

    /* bridge 的 singleShotStateCosts 返回结构。只读展示：pct 是引擎给的比率，
       before/after 是引擎给的两个绝对值；桌面上没有任何一处用它再算一次。 */
    private sealed class StateCostsDto
    {
        public bool Ok { get; set; }
        public string? Reason { get; set; }
        public string? Message { get; set; }
        public double? Base { get; set; }
        public Dictionary<string, StateCostDto>? Costs { get; set; }
    }

    private sealed class StateCostDto
    {
        public double? Pct { get; set; }
        public double? Before { get; set; }
        public double? After { get; set; }
        public bool On { get; set; }
    }
}
