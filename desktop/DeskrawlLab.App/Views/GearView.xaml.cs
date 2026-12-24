using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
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

    // 与 web app.js 的 GEAR_ISSUE_WHY / GEAR_ISSUE_FIX 一字不差；判定唯一落点是 engine.js。
    private const string GearIssueWhy = "这件挂着传奇身份，但随机词条是空的 —— 它的传奇被动暂时不生效。";
    private const string GearIssueFix = "补一条词条，或换成不带传奇的这件，二选一即可（改完立刻重算）。";

    private readonly LabSession _s;
    private readonly Brush _muted;
    private readonly Brush _fg;
    private readonly Brush _accent;
    private readonly Brush _accentWash;
    private readonly Brush _ok;
    private readonly Brush _lineStrong;

    private GearPlanDto? _plan;
    private GearBuildDto? _build;
    private List<GearRowVm> _rows = new();

    /// <summary> meta.legendaries 的全量清单（桥只做字段投影，筛选在这里做）。 </summary>
    private List<LegendaryDto> _legends = new();
    private bool _legendsFailed;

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
    private bool _liveMode;
    private int _loadSeq;
    private bool _reloadQueued;
    private int _liveSeq;
    private List<LiveRowVm> _liveRows = new();
    private string _liveUid = "";
    private int _liveLevel;
    private int _liveMax = 13;
    private bool _liveUpgradeable;
    private bool _upgrading;
    private bool _applying;       // 本次 ConfigChanged 是自己触发的，别自己刷新自己
    private bool _suppressDetail; // 程序在填下拉/列表，别把事件当成用户操作
    private bool _syncing;
    private int _seq;             // 面板重算的序号，晚到的结果直接丢掉
    private int _issueSeq;        // gearIssues 的序号，晚到的结果直接丢掉
    private Dictionary<string, GearIssueDto> _issues = new();  // 部位 key → 引擎判定的问题
    private bool _issuesFailed;   // 这次没读到：详情区用黄字说明，页面其余照常
    private string _issueError = "";

    public GearView(LabSession session)
    {
        _s = session;
        InitializeComponent();

        _muted = Res.Brush("text-muted");
        _fg = Res.Brush("text");
        _accent = Res.Brush("accent");
        _accentWash = Res.Brush("accent-wash");
        _ok = Res.Brush("success");
        _lineStrong = Res.Brush("line-strong");

        RegenBtn.Click += (_, _) => _ = RegenAsync(null);
        AllLegendaryBtn.Click += (_, _) => _ = RegenAsync("legendary");
        RarityBox.SelectionChanged += (_, _) => OnRarityChanged();
        DivineBox.SelectionChanged += (_, _) => OnDivineChanged();
        NoneBox.Checked += (_, _) => OnNoneToggled();
        NoneBox.Unchecked += (_, _) => OnNoneToggled();
        LegBox.SelectionChanged += (_, _) => OnLegChanged();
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
        IsVisibleChanged += (_, _) =>
        {
            if (!IsVisible || !_ready) return;
            if (_liveMode) _ = RecalcLiveAsync();
            else Recalc();
        };
    }

    // ── 启动 ────────────────────────────────────────────────────────────────

    private bool IsLiveMode() =>
        _s.Extras.ContainsKey("liveState") || _s.Extras.ContainsKey("gearPanel");

    /// <summary>两种数据来源共用同一张装备页，只切换右卡的编辑区与顶部动作。</summary>
    private void ApplyModeVisuals(bool live)
    {
        NormalHeader.Visibility = live ? Visibility.Collapsed : Visibility.Visible;
        NormalDetailBody.Visibility = live ? Visibility.Collapsed : Visibility.Visible;
        LiveEditorPanel.Visibility = live ? Visibility.Visible : Visibility.Collapsed;
        FormulaActions.Visibility = live ? Visibility.Collapsed : Visibility.Visible;
        ExitLiveBtn.Visibility = live ? Visibility.Visible : Visibility.Collapsed;
    }

    private async Task LoadAsync()
    {
        var my = ++_loadSeq;
        var live = IsLiveMode();
        _ready = false;
        _liveMode = live;
        _build = null;
        ++_seq;       // 作废在途的面板/贡献计算
        ++_issueSeq;  // 作废在途的传奇缺词条结果
        ++_liveSeq;   // 作废在途的装备明细
        if (live)
        {
            await LoadLiveAsync(my);
            return;
        }
        try
        {
            ApplyModeVisuals(false);
            var planEl = await _s.Core.CallAsync("gearPlan");
            if (my != _loadSeq) return;
            _plan = Json.To<GearPlanDto>(planEl);
            if (_plan == null || _plan.Slots.Count == 0)
                throw new InvalidOperationException("gearPlan 没返回部位表");

            await LoadLegendsAsync(my);
            if (my != _loadSeq) return;

            var build = ReadBuild();
            if (!LooksUsable(build))
            {
                build = await FetchDefaultAsync(null);
                if (my != _loadSeq) return;
            }
            _build = build;

            _build!.ClassKey ??= _s.ClassKey;
            _build.Element ??= _s.Element;
            if (string.IsNullOrEmpty(_selectedKey))
                _selectedKey = _build.Slots.FirstOrDefault()?.Key ?? "";

            await EnsureSkillAsync(my);
            if (my != _loadSeq) return;
            PushToSession();
            RefreshHeader();
            await RefreshIssuesAsync();
            if (my != _loadSeq) return;
            RefreshRows();
            ShowDetail(_selectedKey);
            _ready = true;
            Recalc();
        }
        catch (Exception ex)
        {
            if (my != _loadSeq) return;
            _ready = false;
            HeadLine.Text = "这套装备没读出来";
            HeadSub.Text = ex.Message;
            HeadSub.Foreground = Res.Brush("warn");
        }
    }

    // ── 活内存实读配装（只读展示；配置已由导入直接应用，这里不再写 gearBuild） ──

    // Extras 里同一个量可能是 JsonElement（桥返回原样）或 Dictionary/List（会话解析后）；
    // 展示计数必须两种都认，否则活内存导入后符文/技能等级会显示成 0。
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

    private static string S(JsonElement el, string key)
    {
        if (el.ValueKind != JsonValueKind.Object) return "";
        if (!el.TryGetProperty(key, out var v)) return "";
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
        if (raw is string s && !string.IsNullOrEmpty(s))
        {
            try { using var d = JsonDocument.Parse(s); return d.RootElement.Clone(); } catch { }
        }
        return default;
    }

    private async Task LoadLiveAsync(int my)
    {
        try
        {
            if (my != _loadSeq) return;
            ApplyModeVisuals(true);
            LiveDetailTitle.Text = "正在读装备…";
            LiveDetailSub.Text = "";
            LiveDetailBody.Text = "";

            var items = GetArrayExtra("importEquipped");
            var rows = new List<LiveRowVm>();
            if (items.ValueKind == JsonValueKind.Array)
            {
                foreach (var it in items.EnumerateArray())
                {
                    var slotId = S(it, "slotId");
                    if (string.IsNullOrEmpty(slotId)) slotId = S(it, "equipSlotName");
                    var name = S(it, "name");
                    var legendName = S(it, "legendName");
                    var up = I(it, "upgradeLevel");
                    var baseUp = it.TryGetProperty("baseUpgradeLevel", out var bu) && bu.ValueKind == JsonValueKind.Number ? I(it, "baseUpgradeLevel") : up;
                    var ancient = S(it, "ancient") == "true" || S(it, "isAncient") == "true";
                    var sub = $"+{up} · {RarityCn(S(it, "rarityName"), I(it, "rarity"))}{(ancient ? " · 远古" : "")}";
                    rows.Add(new LiveRowVm
                    {
                        Title = $"{SlotCn(slotId)} · {(string.IsNullOrEmpty(legendName) ? name : legendName)}",
                        Sub = sub,
                        SlotId = slotId,
                        Uid = S(it, "uid"),
                        UpgradeLevel = it.TryGetProperty("upgradeLevel", out var uv) && uv.ValueKind == JsonValueKind.Number ? up : (int?)null,
                        BaseUpgradeLevel = it.TryGetProperty("baseUpgradeLevel", out _) ? baseUp : (it.TryGetProperty("upgradeLevel", out var uv2) && uv2.ValueKind == JsonValueKind.Number ? baseUp : (int?)null),
                        Item = it.Clone()
                    });
                }
            }
            if (my != _loadSeq) return;
            _liveRows = rows;

            _suppressDetail = true;
            var viewRows = new List<GearRowVm>();
            for (int i = 0; i < _liveRows.Count; i++)
            {
                var lr = _liveRows[i];
                var legName = S(lr.Item, "legendName");
                var upgradeText = lr.UpgradeLevel is int u ? $"+{u} 强化" : "强化未读到";
                viewRows.Add(new GearRowVm(
                    lr.Uid,
                    (i + 1).ToString("00", CultureInfo.InvariantCulture),
                    string.IsNullOrEmpty(legName) ? lr.Title : $"{SlotCn(lr.SlotId)} · {legName}",
                    $"{upgradeText} · {lr.Sub}",
                    "",
                    "",
                    _muted,
                    "",
                    ""));
            }
            _rows = viewRows;
            GearList.ItemsSource = null;
            GearList.ItemsSource = _rows;

            HeadLine.Text = "装备 · 活内存实读";
            WarnText.Visibility = Visibility.Collapsed;
            var eqN = _liveRows.Count;
            var invN = GetArrayExtra("importInventory").ValueKind == JsonValueKind.Array ? GetArrayExtra("importInventory").GetArrayLength() : 0;
            var stoN = GetArrayExtra("importStorage").ValueKind == JsonValueKind.Array ? GetArrayExtra("importStorage").GetArrayLength() : 0;
            HeadSub.Text = $"当前身上 {eqN} 件 · 背包 {invN} 件 · 仓库 {stoN} 件。点一件看词条；改动只在本工具内计算，不写回游戏。";

            if (_rows.Count > 0)
            {
                var keep = _rows.FindIndex(r => r.Key == _liveUid);
                GearList.SelectedIndex = keep >= 0 ? keep : 0;
                _selectedKey = _rows[GearList.SelectedIndex].Key;
                _suppressDetail = false;
                await EnsureSkillAsync(my);
                if (my != _loadSeq) return;
                await ShowLiveDetailAsync(_liveRows[GearList.SelectedIndex]);
                if (my != _loadSeq) return;
            }
            else
            {
                _suppressDetail = false;
                LiveDetailTitle.Text = "没有读到装备";
                LiveDetailSub.Text = "活内存里没有穿着的装备；请重新从游戏读取。";
                LiveUpgradeBox.Visibility = Visibility.Collapsed;
            }
            if (my != _loadSeq) return;
            _ready = true;
            if (_rows.Count > 0) await RecalcLiveAsync();
        }
        catch (Exception ex)
        {
            if (my != _loadSeq) return;
            _suppressDetail = false;
            LiveDetailTitle.Text = "这套实读配装没读出来";
            LiveDetailSub.Text = ex.Message;
            _ready = false;
        }
    }

    private async Task ShowLiveDetailAsync(LiveRowVm row)
    {
        var seq = ++_liveSeq;
        try
        {
            var dto = Json.To<DescribeItemDto>(await _s.Core.CallAsync("describeItem", new { item = row.Item }));
            if (seq != _liveSeq || dto == null) return;
            var sb = new StringBuilder();
            var legendName = S(row.Item, "legendName");
            var legendText = S(row.Item, "legendText");
            if (!string.IsNullOrEmpty(legendName))
                sb.AppendLine($"传奇被动 · {legendName}：{(string.IsNullOrEmpty(legendText) ? "（目录里暂无文案）" : legendText)}");
            if (dto.Gems.Count > 0)
                sb.AppendLine("宝石：" + string.Join("、", dto.Gems.Select(g => g.Label)));
            else if (dto.Sockets > 0)
                sb.AppendLine($"宝石：空（{dto.Sockets} 孔）");
            foreach (var gl in dto.GemLines)
                sb.AppendLine($"  · {gl.Gem} → {gl.StatLabel} {gl.Display}");
            if (dto.Modifiers.Count > 0)
            {
                sb.AppendLine($"词条（已按 +{dto.UpgradeLevel} 强化折算）：");
                foreach (var m in dto.Modifiers)
                    sb.AppendLine($"  · {m.Label} {m.Display}");
            }
            if (sb.Length == 0) sb.AppendLine("这件没有词条与宝石。");
            LiveDetailTitle.Text = string.IsNullOrEmpty(legendName) ? dto.Name : legendName;
            _liveUid = string.IsNullOrEmpty(row.Uid) ? (dto.Uid ?? "") : row.Uid;
            _selectedKey = _liveUid;
            LiveDetailSub.Text =
                $"{(string.IsNullOrEmpty(dto.Where) ? "" : dto.Where + " · ")}{SlotCn(row.SlotId)} · 装等 {dto.ItemLevel?.ToString() ?? "—"} · {dto.RarityLabel}" +
                (dto.UpgradeLevel > 0 ? $" · 强化 +{dto.UpgradeLevel}" : "") +
                (dto.Sockets > 0 ? $" · 孔 {dto.Gems.Count}/{dto.Sockets}" : "");
            LiveDetailBody.Text = sb.ToString().TrimEnd();
            _liveLevel = dto.UpgradeLevel;
            _liveMax = Math.Max(0, _s.UpgradeMax);
            _liveUpgradeable = row.UpgradeLevel != null && !string.IsNullOrEmpty(_liveUid);
            UpdateUpgradeControls();
        }
        catch (Exception ex)
        {
            if (seq == _liveSeq)
            {
                LiveDetailTitle.Text = row.Title;
                LiveDetailSub.Text = "";
                LiveDetailBody.Text = "读取明细失败：" + ex.Message;
            }
        }
        finally
        {
            // 晚到的结果由 seq 丢弃（这里无需额外状态）
        }
    }

    private void UpdateUpgradeControls()
    {
        LiveUpgradeBox.Visibility = _liveUpgradeable ? Visibility.Visible : Visibility.Collapsed;
        if (!_liveUpgradeable) return;
        LiveUpValue.Text = "+" + _liveLevel;
        LiveUpLimit.Text = $"范围 +0 … +{_liveMax}";
        LiveUpDown.IsEnabled = !_upgrading && _liveLevel > 0;
        LiveUpUp.IsEnabled = !_upgrading && _liveLevel < _liveMax;
        var original = _liveRows.FirstOrDefault(r => r.Uid == _liveUid)?.BaseUpgradeLevel;
        LiveUpHint.Text = original != null && original != _liveLevel
            ? $"已从读取时的 +{original} 调整为 +{_liveLevel}；继续调整会按原始装备重新折算，不会累加漂移。"
            : "强化会按同一套公式折算这件装备与已镶宝石的数值；不会修改游戏内存或存档。";
    }

    private void LiveUpDown_Click(object sender, RoutedEventArgs e) => _ = ChangeLiveUpgradeAsync(_liveLevel - 1);

    private void LiveUpUp_Click(object sender, RoutedEventArgs e) => _ = ChangeLiveUpgradeAsync(_liveLevel + 1);

    private async Task ChangeLiveUpgradeAsync(int target)
    {
        if (!_liveUpgradeable || _upgrading || string.IsNullOrEmpty(_liveUid)) return;
        target = Math.Max(0, Math.Min(_liveMax, target));
        if (target == _liveLevel) return;
        _upgrading = true;
        UpdateUpgradeControls();
        LiveUpHint.Text = "正在重算…";
        try
        {
            bool ok;
            _applying = true;
            try { ok = await _s.SetImportedUpgradeAsync(_liveUid, target); }
            finally { _applying = false; }
            if (!ok)
            {
                LiveUpHint.Text = "这次强化没有生效：原始读取快照不可用，请重新从游戏读取。";
                return;
            }
            await LoadAsync();
        }
        catch (Exception ex)
        {
            LiveUpHint.Text = "强化失败：" + ex.Message;
        }
        finally
        {
            _upgrading = false;
            UpdateUpgradeControls();
        }
    }

    private async void ExitLiveBtn_Click(object sender, RoutedEventArgs e)
    {
        // 离开活内存实读：清掉导入的整份活配置，回公式配装（gearBuild 由 LoadAsync 重建）。
        _applying = true;
        try
        {
            foreach (var k in new[]
            {
                "liveState", "gearPanel", "importEquipped", "importInventory", "importStorage",
                "importRunes", "importTalents", "importParagon", "importInfo", "skillLevels", "equipped"
            })
                _s.Extras.Remove(k);
            _s.Notify();
        }
        finally { _applying = false; }
        _liveMode = false;
        await LoadAsync();
    }

    /// <summary>
    /// <summary>
    /// 传奇清单来自 bridge meta 的 legendaries 投影。MetaDto 是跨页公共契约、没有这一列，
    /// 所以这里单独再问一次 meta，只解析本页要的 {id,name,slot,cls}（见 GearDto.cs 的 GearLegendaryMetaDto）。
    /// 这里不做任何过滤：哪些能穿在这件上属于展示逻辑，某件传奇生不生效只由引擎判定。
    /// </summary>
    private async Task LoadLegendsAsync(int my)
    {
        try
        {
            var dto = Json.To<GearLegendaryMetaDto>(await _s.Core.CallAsync("meta"));
            if (my != _loadSeq) return;
            _legends = dto?.Legendaries ?? new List<LegendaryDto>();
            _legendsFailed = false;
        }
        catch (Exception)
        {
            if (my != _loadSeq) return;
            // 传奇清单读不到不该把整页打死：先按「没有传奇可选」用，提示由 ShowDetail 给
            _legends = new List<LegendaryDto>();
            _legendsFailed = true;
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
    private async Task EnsureSkillAsync(int my)
    {
        if (_skillClass == _s.ClassKey && _skillId.Length > 0) return;
        var cls = _s.ClassKey;
        var skills = await _s.SkillsAsync(cls);
        if (my != _loadSeq || cls != _s.ClassKey) return;
        var first = skills.FirstOrDefault();
        _skillId = first?.Id ?? "";
        _skillName = first?.Name ?? "—";
        _skillClass = cls;
    }

    private void PushToSession()
    {
        if (_build == null) return;
        _applying = true;
        try { _s.SetExtra("gearBuild", _build); }
        finally { _applying = false; }
    }

    // ── 改完之后统一走这里：写回 session → 重画 → 重算 ──────────────────────

    private async Task CommitAsync()
    {
        if (_build == null) return;
        PushToSession();
        RefreshHeader();
        await RefreshIssuesAsync();
        RefreshRows();
        ShowDetail(_selectedKey);
        Recalc();
    }

    // 传奇缺词条的判定只在 engine.js（bridge.gearIssues 原样转发），这里只取结果。
    // 失败不弹窗：详情区用黄字说明，页面其余照常。
    private async Task RefreshIssuesAsync()
    {
        if (_build == null) return;
        var my = ++_issueSeq;
        try
        {
            var p = new Dictionary<string, object?>
            {
                ["gearBuild"] = _build,
                ["classKey"] = _s.ClassKey,
            };
            var dto = Json.To<GearIssuesDto>(await _s.Core.CallAsync("gearIssues", p));
            if (my != _issueSeq) return;
            var map = new Dictionary<string, GearIssueDto>();
            foreach (var it in dto?.Issues ?? new List<GearIssueDto>())
                if (!string.IsNullOrEmpty(it.Key)) map[it.Key] = it;
            _issues = map;
            _issuesFailed = false;
            _issueError = "";
        }
        catch (Exception ex)
        {
            if (my != _issueSeq) return;
            _issues.Clear();
            _issuesFailed = true;
            _issueError = ex.Message;
        }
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
            await CommitAsync();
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
        if (!_loaded || _applying) return;
        if (IsLiveMode() || _liveMode || !_ready || _build == null)
        {
            if (_reloadQueued) return;
            _reloadQueued = true;
            Dispatcher.BeginInvoke(new Action(() =>
            {
                _reloadQueued = false;
                _ = LoadAsync();
            }));
            return;
        }
        Dispatcher.BeginInvoke(new Action(() => _ = SyncFromSessionAsync()));
    }

    /// 别的页改了职业/元素/装分：这里只跟着刷新显示，不动这套装备本身。
    private async Task SyncFromSessionAsync()
    {
        if (_syncing || !_ready || _build == null || _liveMode) return;
        var my = _loadSeq;
        _syncing = true;
        try
        {
            await EnsureSkillAsync(my);
            if (my != _loadSeq || _liveMode || _build == null) return;
            RefreshHeader();
            await RefreshIssuesAsync();
            if (my != _loadSeq || _liveMode || _build == null) return;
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
            _issues.TryGetValue(plan.Key, out var issue);
            rows.Add(new GearRowVm(
                plan.Key,
                (i + 1).ToString("00", CultureInfo.InvariantCulture),
                plan.Name,
                RowDetail(plan, sl),
                RarityName(sl.Rarity),
                RowAffix(plan, sl),
                RarityBrush(sl.Rarity),
                issue == null ? "" : "传奇被动未生效",
                issue == null ? "" : GearIssueWhy + "\n" + GearIssueFix));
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
        if (sl.None) return "已卸下 · 不参与计算";
        var leg = LegName(sl.Leg);
        var body = MainAffixText(plan, sl);
        return leg.Length == 0 ? body : "【" + leg + "】" + body;
    }

    private string MainAffixText(GearSlotPlanDto plan, GearSlotBuildDto sl)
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
        if (sl.None) return "已卸下";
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
        if (_liveMode)
        {
            var live = _liveRows.FirstOrDefault(r => r.Uid == row.Key);
            if (live == null) return;
            _selectedKey = row.Key;
            _ = ShowLiveDetailAsync(live);
            return;
        }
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
        var off = sl.None;   // 卸下 = 整槽冻结，下面所有编辑入口一律禁用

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
            RarityBox.IsEnabled = !off;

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

            // 穿/脱 + 传奇 + 宝石：卸下时整片禁用，并给一句统一文案
            NoneBox.IsChecked = off;
            OffText.Visibility = off ? Visibility.Visible : Visibility.Collapsed;
            RefreshLegendPicker(plan, sl);
            LegBox.IsEnabled = !off;
            FixedPanel.IsEnabled = !off;
            MainPanel.IsEnabled = !off;
            SecPanel.IsEnabled = !off;
            // 禁用要看得出来：自绘模板不认 IsEnabled 的灰化，这里统一压暗（纯样式，不参与判定）
            var dim = off ? 0.42 : 1.0;
            LegBox.Opacity = dim;
            FixedPanel.Opacity = dim;
            MainPanel.Opacity = dim;
            SecPanel.Opacity = dim;
            GemText.Text = GemSummary(sl);
            LegNote.Text = LegNotice(plan, sl);
            LegNote.Visibility = !off && LegNote.Text.Length > 0 ? Visibility.Visible : Visibility.Collapsed;

            // A5d：缺词条传奇的完整说明。判定来自 engine.js，这里只显示（含读取失败的分支）。
            _issues.TryGetValue(plan.Key, out var issue);
            if (issue != null)
            {
                var legName = LegName(issue.Leg);
                IssueHead.Text = (legName.Length > 0 ? legName : "这件传奇") + "的被动暂时不生效";
                IssueBody.Text = GearIssueWhy + "\n" + GearIssueFix;
                IssueBox.Visibility = Visibility.Visible;
            }
            else if (_issuesFailed)
            {
                IssueHead.Text = "传奇提示没读到";
                IssueBody.Text = "gearIssues 调用失败：" + _issueError + "。页面其余照常，但别把「没有提示」当成没问题。";
                IssueBox.Visibility = Visibility.Visible;
            }
            else
            {
                IssueBox.Visibility = Visibility.Collapsed;
            }

            MainWrap.Children.Clear();
            SecWrap.Children.Clear();
            if (!fixedItem)
            {
                RenderChips(MainWrap, plan, sl.Main, model?.Main ?? 0, false, !off);
                RenderChips(SecWrap, plan, sl.Secondary, model?.Secondary ?? 0, true, !off);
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

    /// <summary>
    /// 传奇下拉：候选 = 本部位 + 本职业能穿的传奇，口径与 web 的 legOfSlot 一致
    /// （部位名去圈号后相等；cls 为空 = 不限职业）。首项是「不穿传奇」。
    /// 台账里存着一个当前候选里没有的 id 时，原样补一项并写清原因——
    /// 不能因为它不在候选里就把用户存的值悄悄冲成 null。
    /// </summary>
    private void RefreshLegendPicker(GearSlotPlanDto plan, GearSlotBuildDto sl)
    {
        var list = new List<LegendaryChoice> { new LegendaryChoice("", "不穿传奇") };
        var mySlot = SlotNameOf(plan.Name);
        foreach (var L in _legends
                     .Where(x => SlotNameOf(x.Slot) == mySlot)
                     .Where(x => x.Cls == null || x.Cls.Count == 0 || x.Cls.Contains(_s.ClassKey))
                     .OrderBy(x => x.Name, StringComparer.CurrentCulture))
            list.Add(new LegendaryChoice(L.Id, L.Name));

        var cur = sl.Leg ?? "";
        if (cur.Length > 0 && list.All(x => x.Id != cur))
        {
            var def = _legends.FirstOrDefault(x => x.Id == cur);
            var why = def == null ? "未知传奇 id，引擎会跳过"
                : SlotNameOf(def.Slot) != mySlot ? "部位不符，引擎会跳过"
                : "职业不符，引擎会跳过";
            list.Add(new LegendaryChoice(cur, (def?.Name ?? cur) + " — " + why));
        }

        LegBox.ItemsSource = list;
        LegBox.SelectedItem = list.FirstOrDefault(x => x.Id == cur) ?? list[0];
    }

    /// <summary>
    /// 只给提示，不做判定：这件传奇到底生不生效由 engine.js 的 gearIssues 说了算（经 bridge 取回）。
    /// 这里只保留两条不依赖判定的结构性说明：清单没读到、以及纯外观位没有词条池。
    /// </summary>
    private string LegNotice(GearSlotPlanDto plan, GearSlotBuildDto sl)
    {
        if (_legendsFailed && _legends.Count == 0)
            return "传奇清单没读到（meta 调用失败），下拉里只有「不穿传奇」。";
        if (string.IsNullOrEmpty(sl.Leg)) return "";
        if (IsFixedRarity(sl.Rarity)) return "";
        // 纯外观位（披风）连词条池都没有，让人「先挑一条」是废话：换一句话，别自相矛盾。
        if (plan.Main.Count == 0 && plan.Secondary.Count == 0)
            return "这个部位没有词条池（引擎里是纯外观位），传奇只算外观，不会有任何加成。";
        // 「缺词条」的判定只在 engine.js：结果由 bridge.gearIssues 取回，显示在 IssueBox 与槽卡徽标上。
        return "";
    }

    /// <summary> 宝石本页不编辑（不在本卡范围），只把台账里读到的原样显示、原样回传。 </summary>
    private static string GemSummary(GearSlotBuildDto sl)
    {
        if (sl.Gems == null || sl.Gems.Count == 0)
            return "宝石：无（本页不做宝石编辑，读到的原样回传）";
        var parts = sl.Gems.Select(g => g.Fam + g.Lv.ToString(CultureInfo.InvariantCulture));
        return "宝石（只读，本页不编辑）：" + string.Join(" · ", parts);
    }

    /// <summary> 部位名去圈号：gearPlan 的 name 可能写成「戒指①」，传奇表里只写「戒指」（同 web app.js 的 legSlotName）。 </summary>
    private static string SlotNameOf(string? name) =>
        Regex.Replace(name ?? "", "[①②③④⑤⑥⑦⑧⑨⑩]", "").Trim();

    private string LegName(string? id)
    {
        if (string.IsNullOrEmpty(id)) return "";
        return _legends.FirstOrDefault(x => x.Id == id)?.Name ?? id;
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

    private void RenderChips(WrapPanel wrap, GearSlotPlanDto plan, List<int> ids, int count, bool secondary, bool enabled)
    {
        for (int i = 0; i < count; i++)
        {
            int index = i;
            int? id = i < ids.Count ? ids[i] : (int?)null;
            var btn = new Button { Style = Res.Style(this, "AffixChip") };
            var stack = new StackPanel();
            stack.Children.Add(new TextBlock
            {
                Text = (secondary ? "副" : "主") + Circled(i),
                Style = Res.Style("FsCaption"),
                Foreground = _muted
            });
            stack.Children.Add(new TextBlock
            {
                Text = id.HasValue ? StatName(plan, id.Value) : "空着 · 点开挑",
                Style = Res.Style("FsSmall"),
                Margin = new Thickness(0, 2, 0, 0),
                Foreground = id.HasValue ? _accent : _muted
            });
            btn.Content = stack;
            if (id.HasValue)
            {
                btn.Background = _accentWash;
                btn.BorderBrush = _accent;
                btn.ToolTip = "再点一次已选中的这条 = 清空这一格";
            }
            else
            {
                btn.ToolTip = "从该部位的词条池里挑一条";
            }
            btn.Click += (_, _) => OpenPicker(plan, secondary, index, btn);
            btn.IsEnabled = enabled;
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
        _ = CommitAsync();
    }

    private void OnDivineChanged()
    {
        if (!_ready || _suppressDetail || _build == null) return;
        if (DivineBox.SelectedItem is not GearDivineDto dv) return;
        var sl = _build.Slots.FirstOrDefault(x => x.Key == _selectedKey);
        if (sl == null || sl.DivineId == dv.Id) return;
        sl.DivineId = dv.Id;
        _ = CommitAsync();
    }

    /// <summary>
    /// 卸下 / 穿上。只改台账里的 none 位：本地保留 leg 与 gems（重新穿上就原样回来），
    /// 出站时 bridge 在 none 为真时整槽冻结（词条、传奇、宝石都不进计算），
    /// 所以「卸下」不会凭空改变别的部位任何一个数字。
    /// </summary>
    private void OnNoneToggled()
    {
        if (!_ready || _suppressDetail || _build == null) return;
        var sl = _build.Slots.FirstOrDefault(x => x.Key == _selectedKey);
        if (sl == null) return;
        var off = NoneBox.IsChecked == true;
        if (sl.None == off) return;
        sl.None = off;
        _ = CommitAsync();
    }

    /// <summary>
    /// 选传奇：只往台账的 leg 里写 id。职业/部位/去重/「缺词条不生效」全由 engine.js 判，
    /// 这里连一个 if 都不许算（界面只负责把引擎的口径显示出来，见 LegNotice）。
    /// </summary>
    private void OnLegChanged()
    {
        if (!_ready || _suppressDetail || _build == null) return;
        if (LegBox.SelectedItem is not LegendaryChoice ch) return;
        var sl = _build.Slots.FirstOrDefault(x => x.Key == _selectedKey);
        if (sl == null) return;
        var id = ch.Id.Length == 0 ? null : ch.Id;
        if (sl.Leg == id) return;
        sl.Leg = id;
        _ = CommitAsync();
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
            var b = new Button { Style = Res.Style(this, "PickerChip") };
            b.Content = new TextBlock
            {
                Text = (selected ? "✓ " : "") + a.Name,
                Style = Res.Style("FsSmall"),
                Foreground = selected ? _accent : _fg
            };
            if (selected)
            {
                b.Background = _accentWash;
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
        _ = CommitAsync();
    }

    private void ClearPick()
    {
        Picker.IsOpen = false;
        if (_build == null) return;
        var sl = _build.Slots.FirstOrDefault(x => x.Key == _pickKey);
        if (sl == null) return;
        var list = _pickSecondary ? sl.Secondary : sl.Main;
        if (_pickIndex >= 0 && _pickIndex < list.Count) list.RemoveAt(_pickIndex);
        _ = CommitAsync();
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

    /// <summary>活内存模式只重算当前导入配置的面板；不生成空白对照件，也不改导入的装备。</summary>
    private async Task RecalcLiveAsync()
    {
        if (!_ready || !_liveMode) return;
        if (_skillId.Length == 0)
        {
            PanelWrap.Children.Clear();
            PanelNote.Text = "这个职业没拿到可用技能，面板先空着（不是 0）。";
            return;
        }
        var my = ++_seq;
        try
        {
            var with = await _s.CalcAsync(_skillId);
            if (my != _seq || !_liveMode) return;
            RenderPanel(with);
        }
        catch (Exception ex)
        {
            if (my != _seq) return;
            PanelWrap.Children.Clear();
            PanelNote.Text = "计算失败：" + ex.Message;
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
        es.Leg = null;   // 对照物是「连传奇都没有」的空白件，否则传奇那部分会被算进「这件装备的贡献」里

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
        stack.Children.Add(new TextBlock { Text = label, Style = Res.Style("FsCaption"), Foreground = _muted });
        stack.Children.Add(new TextBlock
        {
            Text = value,
            Style = Res.Style(hot ? "FsTitle" : "FsSubtitle"),
            FontWeight = FontWeights.SemiBold,
            Foreground = hot ? _accent : _fg,
            Margin = new Thickness(0, 2, 0, 0)
        });
        PanelWrap.Children.Add(new Border
        {
            Background = Res.Brush("surface-2"),
            BorderBrush = _lineStrong,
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
                     string rarityText, string affixText, Brush rarityBrush,
                     string issueText, string issueTip)
    {
        Key = key;
        IndexText = indexText;
        Name = name;
        DetailText = detail;
        RarityText = rarityText;
        AffixText = affixText;
        RarityBrush = rarityBrush;
        IssueText = issueText;
        IssueTip = issueTip;
    }

    public string Key { get; }
    public string IndexText { get; }
    public string Name { get; }
    public string DetailText { get; }
    public string RarityText { get; }
    public string AffixText { get; }
    public Brush RarityBrush { get; }
    /// <summary> 空串 = 引擎没报这件的问题；非空时槽卡显示徽标。 </summary>
    public string IssueText { get; }
    public string IssueTip { get; }
    public bool HasIssue => IssueText.Length > 0;
}

/// <summary> 传奇下拉的一项。Id 为空串 = 「不穿传奇」，只作占位，不参与任何判定。 </summary>
public sealed class LegendaryChoice
{
    public LegendaryChoice(string id, string name)
    {
        Id = id;
        Name = name;
    }

    public string Id { get; }
    public string Name { get; }

    public override string ToString() => Name;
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

/// <summary> bridge.gearIssues 的一条问题，字段与 engine.js 的 gearIssues 输出一一对应。 </summary>
internal sealed class GearIssueDto
{
    public string Key { get; set; } = "";
    public string Code { get; set; } = "";
    public string? Leg { get; set; }
}

/// <summary> bridge.gearIssues 的返回：{ issues: [...] }。 </summary>
internal sealed class GearIssuesDto
{
    public List<GearIssueDto> Issues { get; set; } = new();
}

/// <summary>活内存实读配装的一行（装备页左列）。</summary>
public sealed class LiveRowVm
{
    public string Title { get; set; } = "";
    public string Sub { get; set; } = "";
    public string SlotId { get; set; } = "";
    public string Uid { get; set; } = "";
    public int? UpgradeLevel { get; set; }
    public int? BaseUpgradeLevel { get; set; }
    public JsonElement Item { get; set; }
}
