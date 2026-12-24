using System;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using DeskrawlLab.App.Services;
using DeskrawlLab.App.Views;

namespace DeskrawlLab.App;

public partial class MainWindow : Window
{
    private CoreClient? _core;
    private LabSession? _session;
    private SingleShotView? _single;
    private AllSkillsView? _all;
    private CompareView? _compare;
    private GearView? _gear;
    private RunesView? _runes;
    private TalentView? _talent;
    private AboutView? _about;
    private bool _allWired;

    public MainWindow()
    {
        InitializeComponent();
        Loaded += OnLoaded;
        Closed += (_, _) => _core?.Dispose();
        SourceInitialized += (_, _) => DarkTitleBar.Apply(this);
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        try
        {
            _core = CoreClient.Create();
            _core.Log += msg => Dispatcher.Invoke(() => StatusText.Text = msg);
            await _core.StartAsync();
            _session = new LabSession(_core);
            await _session.LoadMetaAsync();

            var v = _session.Meta.Version;
            VerText.Text = $"游戏 {v?.Game} · 数据 {v?.DataDate}";
            Title = $"Deskrawl 伤害实验室 — 游戏 {v?.Game}";
            StatusText.Text = $"引擎 {_core.EngineVersion} 就绪";

            /* --class= / --skill= / --view= 只给截图与自动化用：让首屏直接停在某个技能或某一页上，
               免得每次验收都要手点四层。正常启动不传这些参数，行为完全不变。 */
            string? startSkill = null;
            int? startView = null;
            int? startCast = null;
            string? payloadFile = null;
            foreach (var a in Environment.GetCommandLineArgs())
            {
                if (a.StartsWith("--class=", StringComparison.OrdinalIgnoreCase))
                {
                    var k = a.Substring(8).Trim().ToLowerInvariant();
                    if (k.Length > 0) _session.ClassKey = k;
                }
                else if (a.StartsWith("--skill=", StringComparison.OrdinalIgnoreCase))
                {
                    var s = a.Substring(8).Trim();
                    if (s.Length > 0) startSkill = s;
                }
                else if (a.StartsWith("--cast=", StringComparison.OrdinalIgnoreCase))
                {
                    if (int.TryParse(a.Substring(7).Trim(), out var ci) && ci >= 1) startCast = ci;
                }
                else if (a.StartsWith("--view=", StringComparison.OrdinalIgnoreCase))
                {
                    startView = a.Substring(7).Trim().ToLowerInvariant() switch
                    {
                        "all" => 1, "compare" => 2, "gear" => 3, "runes" => 4, "talent" => 5, "about" => 6,
                        _ => 0
                    };
                }
                else if (a.StartsWith("--payload-file=", StringComparison.OrdinalIgnoreCase))
                {
                    var f = a.Substring(15).Trim().Trim('"');
                    if (f.Length > 0) payloadFile = f;
                }
            }

            _single = new SingleShotView(_session);
            _all = new AllSkillsView(_session);
            _compare = new CompareView(_session);
            _gear = new GearView(_session);
            _runes = new RunesView(_session);
            _talent = new TalentView(_session);
            _about = new AboutView(_session);

            // --payload-file=<json>（截图与自动化用）：启动时直接把一份活内存快照灌进会话，
            // 走与「从游戏读取」完全相同的 ImportFromMemoryAsync 路径。文件顶层若是 {memory:{...}} 取内层。
            if (!string.IsNullOrEmpty(payloadFile) && System.IO.File.Exists(payloadFile))
            {
                using var doc = JsonDocument.Parse(System.IO.File.ReadAllText(payloadFile));
                var root = doc.RootElement.Clone();
                var mem = root.ValueKind == JsonValueKind.Object && root.TryGetProperty("memory", out var mm)
                    ? mm.Clone() : root;
                await _session.ImportFromMemoryAsync(mem);
            }

            Splash.Visibility = Visibility.Collapsed;
            ShowPage(startView ?? StartPage());
            if (startSkill != null) _single.SelectSkill(startSkill);
            if (startCast != null) _single.SetCastIndex(startCast.Value);
        }
        catch (Exception ex)
        {
            SplashMsg.Text = ex.Message;
            StatusText.Text = "引擎启动失败";
        }

        NavSingle.Checked += (_, _) => ShowPage(0);
        NavAll.Checked += (_, _) => ShowPage(1);
        NavCompare.Checked += (_, _) => ShowPage(2);
        NavGear.Checked += (_, _) => ShowPage(3);
        NavRunes.Checked += (_, _) => ShowPage(4);
        NavTalent.Checked += (_, _) => ShowPage(5);
        NavAbout.Checked += (_, _) => ShowPage(6);

        // --shot=<png> ：把窗口自己渲染成图片再退出。
        // 为什么不用屏幕截图：这台机器上常有别的窗口盖在前面，CopyFromScreen 抓到的是别人的界面；
        // RenderTargetBitmap 走的是 WPF 自己的渲染管线，窗口在后台也能拿到正确像素。
        var shot = ArgValue("--shot=");
        if (shot != null)
        {
            await Task.Delay(700);
            try { CaptureTo(shot); }
            catch (Exception ex) { Console.Error.WriteLine(ex); }
            finally { Close(); }
        }
    }

    private void CaptureTo(string path)
    {
        // 先强制走一遍布局：窗口刚 Loaded 时 ActualWidth 可能还是 0，直接量会截出一张 1x1 的图。
        UpdateLayout();
        Dispatcher.Invoke(() => { }, System.Windows.Threading.DispatcherPriority.Loaded);
        var root = Content as Visual ?? this;
        var fw = (FrameworkElement)root;
        var w = (int)Math.Ceiling(fw.ActualWidth <= 0 ? ActualWidth : fw.ActualWidth);
        var h = (int)Math.Ceiling(fw.ActualHeight <= 0 ? ActualHeight : fw.ActualHeight);
        try
        {
            System.IO.File.AppendAllText(path + ".size.txt",
                $"content={fw.ActualWidth}x{fw.ActualHeight} window={ActualWidth}x{ActualHeight} state={WindowState}\n");
        }
        catch { /* 诊断写不进去不影响截图 */ }
        var rtb = new RenderTargetBitmap(Math.Max(1, w), Math.Max(1, h), 96, 96, PixelFormats.Pbgra32);
        rtb.Render(root);
        var enc = new PngBitmapEncoder();
        enc.Frames.Add(BitmapFrame.Create(rtb));
        var dir = System.IO.Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(dir)) System.IO.Directory.CreateDirectory(dir);
        using var fs = System.IO.File.Create(path);
        enc.Save(fs);
    }

    private static string? ArgValue(string prefix)
    {
        foreach (var a in Environment.GetCommandLineArgs())
            if (a.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                return a.Substring(prefix.Length);
        return null;
    }

    private void ShowPage(int i)
    {
        Host.Content = i switch
        {
            1 => _all,
            2 => _compare,
            3 => _gear,
            4 => _runes,
            5 => _talent,
            6 => _about,
            _ => _single
        };
        // 双击「全技能单发」某一行 → 跳到单跳页并把那个技能选上
        if (_all != null && _single != null && !_allWired)
        {
            _allWired = true;
            _all.SkillActivated += id =>
            {
                ShowPage(0);
                _single!.SelectSkill(id);
            };
        }
        if (i == 1) NavAll.IsChecked = true;
        else if (i == 2) NavCompare.IsChecked = true;
        else if (i == 3) NavGear.IsChecked = true;
        else if (i == 4) NavRunes.IsChecked = true;
        else if (i == 5) NavTalent.IsChecked = true;
        else if (i == 6) NavAbout.IsChecked = true;
        else NavSingle.IsChecked = true;
        if (i == 4) _ = _runes?.LoadAsync();

        // 顶栏能力域跟着内容走：诊断台 = 伤害计算/全技能单发/关于与证据，
        // 取舍台 = 装备对比，配点台 = 装备/符文/天赋
        if (i >= 3 && i <= 5) TopAlloc.IsChecked = true;
        else if (i == 2) TopTrade.IsChecked = true;
        else TopDiag.IsChecked = true;
    }

    /// <summary>顶栏能力域：点一下落到该域的第一个页面（域之间平级，没有先后）。</summary>
    private void TopDomain_Click(object sender, RoutedEventArgs e)
    {
        if (sender is System.Windows.Controls.RadioButton rb)
        {
            if ((rb.Tag as string) == "配点台") { ShowPage(3); return; }
            if ((rb.Tag as string) == "取舍台") { ShowPage(2); return; }
        }
        ShowPage(0);
    }

    /// <summary>支持 --page=N 指定首屏（截图与自动化验证用）</summary>
    private static int StartPage()
    {
        foreach (var a in Environment.GetCommandLineArgs())
        {
            if (a.StartsWith("--page=", StringComparison.OrdinalIgnoreCase)
                && int.TryParse(a.Substring(7), out var n) && n >= 0 && n <= 6)
                return n;
        }
        return 0;
    }
}
