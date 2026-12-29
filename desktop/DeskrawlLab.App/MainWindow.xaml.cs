using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows;
using DeskrawlLab.App.Services;
using Microsoft.Web.WebView2.Core;

namespace DeskrawlLab.App;

/// <summary>
/// 桌面端外壳：WPF 窗口 + WebView2 承载与 web 完全相同的单文件页面（web\deskrawl-lab.html）。
///
/// 分工（见 desktop/ARCHITECTURE.md）：
///   · 页面本身负责全部界面与计算（经 core\bridge.mjs → engine/），与网页端是同一份 dist；
///   · 原生只做网页做不到的事：只读读取游戏内存（MemoryReader）、读取存档文件（SaveReader + 文件对话框）；
///     这些能力只经 WebView2 的 WebMessage host bridge 暴露给 web/src/native-bridge.js，
///     即 window.DeskrawlNative；引擎调用仍只走 bridge.mjs，本文件不实现任何算法。
///
/// 自动化参数（tools/visual/gate.mjs 使用；全部落文件，WinExe 无控制台）：
///   --route=&lt;路径&gt;        打开指定前端路由（默认 plan；如 diagnose/overview）
///   --shot=&lt;png&gt;         页面就绪后用 CoreWebView2.CapturePreviewAsync 截图
///   --probe=&lt;json&gt;       写入探针报告（ok / dps / route / view / 页面错误 / fixture 结果 …）
///   --fixture=memory|save 让宿主真的走一遍原生导入（内存只读 / 存档文件；save 需 --fixture-save=）
///   --fixture-file=&lt;json&gt; 直接把夹具 cfg（或失败对象）经 host bridge 发给页面（不依赖游戏进程）
///   --fixture-save=&lt;path&gt; 配合 --fixture=save，指定存档文件
///   --eval=&lt;js&gt;           页面就绪且夹具（如有）完成后，在页面里执行验收脚本（结果并入 probe JSON）
///   --eval-pre=&lt;js&gt;       夹具之前执行验收脚本（用于安装钩子、测回滚/失败分支）
///   --eval-timeout=&lt;ms&gt;   验收脚本超时（默认 30000）
///   --width= --height= --timeout= --settle=
/// 交互模式下这些参数都不给：窗口常驻，页面就绪后隐藏 Shell。
/// </summary>
public partial class MainWindow : Window
{
    private const string VirtualHost = "deskrawl.app";
    private const string VirtualPageUrl = "https://deskrawl.app/deskrawl-lab.html";
    private const string ProductName = "Deskrawl 伤害实验室";

    private readonly string? _shotPath;
    private readonly string? _probePath;
    private readonly string _route;
    private readonly string? _fixtureKind;
    private readonly string? _fixtureFile;
    private readonly string? _fixtureSave;
    private readonly string? _evalPath;
    private readonly string? _evalPrePath;
    private readonly int _evalTimeoutMs;
    private readonly int _width;
    private readonly int _height;
    private readonly int _timeoutMs;
    private readonly int _settleMs;
    private readonly string? _udfOverride;

    private readonly DateTime _startedAt = DateTime.UtcNow;
    private readonly List<string> _log = new();
    private string? _tempLog = Path.Combine(Path.GetTempPath(), "deskrawl-webview.log");

    private CoreWebView2? _core;
    private string _webDir = "";
    private string _distPath = "";
    private string _webviewVersion = "";
    private string _udf = "";
    private string _state = "starting";
    private string? _fatalError;
    private string? _lastNavError;
    private bool _started;
    private bool _finished;
    private DateTime _lastMemoryAt = DateTime.MinValue;

    private bool IsAutomation => _shotPath != null || _probePath != null || HasFixture || _evalPath != null || _evalPrePath != null;
    private bool HasFixture => _fixtureKind != null || _fixtureFile != null;

    public MainWindow()
    {
        InitializeComponent();
        var args = Environment.GetCommandLineArgs().Skip(1).ToArray();
        _shotPath = Arg(args, "shot");
        _probePath = Arg(args, "probe");
        _fixtureKind = Arg(args, "fixture")?.Trim().ToLowerInvariant();
        _fixtureFile = Arg(args, "fixture-file");
        _fixtureSave = Arg(args, "fixture-save");
        _evalPath = Arg(args, "eval");
        _evalPrePath = Arg(args, "eval-pre");
        _evalTimeoutMs = Math.Max(1000, ParseInt(Arg(args, "eval-timeout"), 30000));
        _udfOverride = Arg(args, "udf");
        _route = NormalizeRoute(Arg(args, "route"));
        _width = ParseInt(Arg(args, "width"), 0);
        _height = ParseInt(Arg(args, "height"), 0);
        _timeoutMs = Math.Max(2000, ParseInt(Arg(args, "timeout"), 45000));
        _settleMs = ParseInt(Arg(args, "settle"), _shotPath != null ? 1200 : 350);

        if (IsAutomation)
        {
            Width = _width > 0 ? _width : 1440;
            Height = _height > 0 ? _height : 900;
            WindowStartupLocation = WindowStartupLocation.Manual;
            Left = 30;
            Top = 30;
        }

        Loaded += OnLoaded;
        Closed += (_, _) =>
        {
            try { Web.Dispose(); } catch { /* noop */ }
        };
    }

    /* ================= 生命周期 ================= */

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        Loaded -= OnLoaded;
        try { await RunAsync(); }
        catch (Exception ex)
        {
            Log("loaded", ex);
            ShowShell("桌面端启动失败", "启动过程中出现未处理的异常：" + ex.Message, ex.ToString(), true, true);
            await FinishAsync(false, "启动异常：" + ex.Message, 1);
        }
    }

    private async void OnRetryClick(object sender, RoutedEventArgs e)
    {
        if (_started) return;
        ShowShell("正在重试…", "重新初始化桌面端页面。");
        try { await RunAsync(); }
        catch (Exception ex)
        {
            Log("retry", ex);
            ShowShell("重试失败", "重新启动页面时出错：" + ex.Message, ex.ToString(), true, true);
        }
    }

    private void OnOpenWebClick(object sender, RoutedEventArgs e)
    {
        try
        {
            if (File.Exists(_distPath))
                Process.Start(new ProcessStartInfo(_distPath) { UseShellExecute = true });
        }
        catch (Exception ex) { Log("open-web", ex); }
    }

    private async Task RunAsync()
    {
        if (_started) return;
        _started = true;
        try
        {
            _webDir = Path.Combine(AppContext.BaseDirectory, "web");
            _distPath = Path.Combine(_webDir, "deskrawl-lab.html");

            if (!File.Exists(_distPath))
            {
                ShowShell("缺少网页资源",
                    "找不到 \"web\\deskrawl-lab.html\"。桌面端与网页端共用同一份前端，构建前必须先产出它。",
                    "请在仓库根目录运行 node tools/flow.mjs build（或直接运行根目录 build.cmd）后，再重新运行 desktop\\build.cmd。缺的文件：" + _distPath,
                    true, false);
                _state = "missing-web";
                await FinishAsync(false, "缺少 web\\deskrawl-lab.html：" + _distPath, 1);
                return;
            }

            if (_core == null)
            {
                ShowShell("正在启动桌面端…", "正在初始化 WebView2 运行时与页面引擎。");
                try
                {
                    var udf = PickUserDataFolder(_udfOverride, IsAutomation);
                    _udf = udf;
                    _state = "creating-webview";
                    var env = await CoreWebView2Environment.CreateAsync(null, udf);
                    _webviewVersion = env.BrowserVersionString ?? "";
                    await Web.EnsureCoreWebView2Async(env);
                    _core = Web.CoreWebView2 ?? throw new InvalidOperationException("EnsureCoreWebView2Async 完成后 CoreWebView2 仍为空");
                    ConfigureCore(_core);
                    _core.SetVirtualHostNameToFolderMapping(VirtualHost, _webDir, CoreWebView2HostResourceAccessKind.Allow);
                }
                catch (WebView2RuntimeNotFoundException ex)
                {
                    Log("runtime", ex);
                    ShowShell("缺少 WebView2 运行时",
                        "桌面端用 Microsoft Edge WebView2 承载与网页端同一份界面，但本机没有安装 EdgeWebView2 Runtime。安装后点「重试」即可，无需重装桌面端。",
                        "安装：https://developer.microsoft.com/microsoft-edge/webview2/ （或命令行 winget install Microsoft.EdgeWebView2Runtime）。详情：" + ex.Message,
                        true, true);
                    _state = "no-runtime";
                    await FinishAsync(false, "WebView2 Runtime 未安装：" + ex.Message, 3);
                    return;
                }
                catch (Exception ex)
                {
                    Log("webview-init", ex);
                    ShowShell("WebView2 初始化失败",
                        "无法创建桌面端的页面容器（WebView2）。可以重试；若仍失败，用默认浏览器打开网页版同样可用。",
                        ex.GetType().Name + "：" + ex.Message,
                        true, true);
                    _state = "webview-failed";
                    await FinishAsync(false, "WebView2 初始化失败：" + ex.Message, 3);
                    return;
                }
            }

            _state = "navigating";
            _fatalError = null;
            _lastNavError = null;
            _core!.Navigate(VirtualPageUrl + "#/" + _route);

            /* 等页面启动（App.boot → 首算完成 → __DL_NATIVE_PROBE__.ready）。 */
            JsonElement? probe = null;
            var deadline = DateTime.UtcNow.AddMilliseconds(_timeoutMs);
            while (DateTime.UtcNow < deadline)
            {
                if (_fatalError != null) break;
                await Task.Delay(140);
                var p = await ReadProbeAsync();
                if (p.HasValue)
                {
                    probe = p;
                    if (IsPageReady(p.Value)) break;
                }
            }

            if (!probe.HasValue || !IsPageReady(probe.Value))
            {
                string detail;
                var pe = probe.HasValue && probe.Value.TryGetProperty("probeError", out var perr) ? perr.ToString() : null;
                if (!string.IsNullOrEmpty(_fatalError)) detail = _fatalError!;
                else if (!string.IsNullOrEmpty(_lastNavError)) detail = _lastNavError!;
                else if (!string.IsNullOrEmpty(pe)) detail = "页面探针异常：" + pe;
                else if (probe.HasValue && probe.Value.TryGetProperty("errors", out var errArr) && errArr.ValueKind == JsonValueKind.Array && errArr.GetArrayLength() > 0)
                    detail = "页面错误：" + string.Join(" | ", errArr.EnumerateArray().Select(x => x.ToString()));
                else detail = "页面在 " + (_timeoutMs / 1000) + " 秒内没有完成启动（可能被脚本错误或引擎初始化阻塞）。";
                if (probe.HasValue && probe.Value.TryGetProperty("err", out var appErr) && appErr.ValueKind == JsonValueKind.String && !string.IsNullOrEmpty(appErr.GetString()))
                    detail += " App.err=" + appErr.GetString();
                _state = "page-failed";
                ShowShell("页面没有就绪", "WebView2 已承载页面，但页面没有在限定时间内完成启动。可以点「重试」重新加载；也可用默认浏览器打开网页版。", detail, true, true);
                await FinishAsync(false, "page not ready: " + detail, 2, probe);
                return;
            }

            /* 页面就绪：露出 WebView2。 */
            ShowWeb();
            await Task.Delay(Math.Max(120, _settleMs));

            /* 验收脚本（夹具前）：只用于探针，安装钩子 / 准备失败分支。 */
            string? preEvalError = null;
            if (!string.IsNullOrEmpty(_evalPrePath))
            {
                _state = "eval-pre";
                preEvalError = await RunEvalAsync(_evalPrePath!, "__DL_EVAL_PRE__");
            }

            /* 自动化夹具：宿主经同一条 host bridge 把 cfg（或失败对象）交给页面 native-bridge。 */
            if (HasFixture)
            {
                _state = "fixture";
                try { await SendFixtureAsync(); }
                catch (Exception ex)
                {
                    Log("fixture-send", ex);
                    var f = ClassifyFailure(ex);
                    await PostToPageAsync(new Dictionary<string, object?>
                    {
                        ["__hostEvent"] = "fixture",
                        ["kind"] = _fixtureKind ?? "memory",
                        ["ok"] = false,
                        ["code"] = f.code,
                        ["message"] = f.message,
                        ["hint"] = f.hint,
                    });
                }
                var fdeadline = DateTime.UtcNow.AddMilliseconds(Math.Max(20000, _timeoutMs));
                while (DateTime.UtcNow < fdeadline)
                {
                    await Task.Delay(140);
                    var p = await ReadProbeAsync();
                    if (p.HasValue && p.Value.TryGetProperty("fixture", out var fx) && fx.ValueKind == JsonValueKind.Object)
                    {
                        probe = p;
                        break;
                    }
                }
                await Task.Delay(Math.Max(200, _settleMs));
            }

            /* 验收脚本（夹具后）：驱动真实页面 / 断言状态与对话框。 */
            string? evalError = null;
            if (!string.IsNullOrEmpty(_evalPath))
            {
                _state = "eval";
                evalError = await RunEvalAsync(_evalPath!, "__DL_EVAL__");
            }

            if (!IsAutomation)
            {
                /* 交互模式：常驻。 */
                _state = "ready";
                return;
            }

            /* 截图（CoreWebView2.CapturePreviewAsync）。 */
            string? shotError = null;
            if (!string.IsNullOrEmpty(_shotPath))
            {
                _state = "capturing";
                try { await CaptureAsync(_shotPath!); }
                catch (Exception ex)
                {
                    shotError = ex.Message;
                    Log("capture", ex);
                }
            }

            /* 最后一次探针（截图后页面状态仍然有效）。 */
            var finalProbe = await ReadProbeAsync() ?? probe;
            var evalResult = await ReadEvalAsync("__DL_EVAL__");
            var preEvalResult = await ReadEvalAsync("__DL_EVAL_PRE__");
            bool pageOk = finalProbe.HasValue && IsPageReady(finalProbe.Value);
            bool shotOk = string.IsNullOrEmpty(_shotPath) || ShotValid(_shotPath!);
            bool fixtureOk = true;
            string? fixtureError = null;
            if (HasFixture)
            {
                fixtureOk = false;
                if (finalProbe.HasValue && finalProbe.Value.TryGetProperty("fixture", out var fx) && fx.ValueKind == JsonValueKind.Object)
                {
                    fixtureOk = fx.TryGetProperty("ok", out var fo) && fo.ValueKind == JsonValueKind.True;
                    if (!fixtureOk)
                    {
                        if (fx.TryGetProperty("error", out var ferr)) fixtureError = ferr.ToString();
                        else if (fx.TryGetProperty("message", out var fmsg)) fixtureError = fmsg.ToString();
                    }
                }
                else fixtureError = "页面没有回报夹具结果";
            }
            bool evalOk = preEvalError == null && evalError == null;
            if (!string.IsNullOrEmpty(_evalPrePath))
                evalOk = evalOk && preEvalResult.HasValue && preEvalResult.Value.TryGetProperty("ok", out var peo) && peo.ValueKind == JsonValueKind.True;
            if (!string.IsNullOrEmpty(_evalPath))
                evalOk = evalOk && evalResult.HasValue && evalResult.Value.TryGetProperty("ok", out var eo) && eo.ValueKind == JsonValueKind.True;
            bool allOk = pageOk && shotOk && fixtureOk && evalOk;
            string? error = null;
            if (!pageOk) error = "页面未就绪";
            else if (!shotOk) error = "截图失败：" + (shotError ?? "文件无效");
            else if (!fixtureOk) error = "夹具导入失败：" + (fixtureError ?? "未知");
            else if (!evalOk) error = "页面脚本探针失败：" + (preEvalError ?? evalError ?? "脚本未回报 ok");
            _state = allOk ? "done" : "failed";
            await FinishAsync(allOk, error, allOk ? 0 : 2, finalProbe, evalResult, preEvalResult);
        }
        catch (Exception ex)
        {
            Log("run", ex);
            ShowShell("桌面端启动失败", "启动过程中出现异常：" + ex.Message, ex.ToString(), true, true);
            await FinishAsync(false, "启动异常：" + ex.Message, 1);
        }
        finally
        {
            _started = false;
        }
    }

    private void ConfigureCore(CoreWebView2 core)
    {
        var s = core.Settings;
        s.IsStatusBarEnabled = false;
        s.AreDefaultContextMenusEnabled = false;
        s.AreDevToolsEnabled = true;
        s.IsZoomControlEnabled = false;
        s.IsBuiltInErrorPageEnabled = false;
        s.IsWebMessageEnabled = true;
        s.IsSwipeNavigationEnabled = false;
        s.AreBrowserAcceleratorKeysEnabled = false;
        core.WebMessageReceived += OnWebMessageReceived;
        core.NavigationCompleted += OnNavigationCompleted;
        core.ProcessFailed += OnProcessFailed;
        core.NewWindowRequested += OnNewWindowRequested;
    }

    private void OnNavigationCompleted(object? sender, CoreWebView2NavigationCompletedEventArgs e)
    {
        if (!e.IsSuccess)
        {
            _lastNavError = "导航失败：" + e.WebErrorStatus + "（HTTP " + e.HttpStatusCode + "）";
            Log("nav", new Exception(_lastNavError));
        }
    }

    private void OnProcessFailed(object? sender, CoreWebView2ProcessFailedEventArgs e)
    {
        _fatalError = "WebView2 渲染进程异常退出（" + e.ProcessFailedKind + "）";
        Log("process-failed", new Exception(_fatalError));
    }

    private void OnNewWindowRequested(object? sender, CoreWebView2NewWindowRequestedEventArgs e)
    {
        e.Handled = true;
        try
        {
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri) && (uri.Scheme == "http" || uri.Scheme == "https"))
                Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
        }
        catch (Exception ex) { Log("new-window", ex); }
    }

    /* ================= 页面探针 / 截图 / 报告 ================= */

    private async Task<JsonElement?> ReadProbeAsync()
    {
        try
        {
            if (_core == null) return null;
            var raw = await Web.ExecuteScriptAsync(
                "(function(){try{return window.__DL_NATIVE_PROBE__?window.__DL_NATIVE_PROBE__():null;}catch(e){return {probeError:String((e&&e.message)||e)};}})()");
            if (string.IsNullOrWhiteSpace(raw) || raw == "null") return null;
            var el = JsonSerializer.Deserialize<JsonElement>(raw);
            return el.ValueKind == JsonValueKind.Object ? el : null;
        }
        catch (Exception ex)
        {
            Log("probe-read", ex);
            return null;
        }
    }

    private async Task<JsonElement?> ReadEvalAsync(string slot)
    {
        try
        {
            if (_core == null) return null;
            var raw = await Web.ExecuteScriptAsync(
                "(function(){try{return window." + slot + "||null;}catch(e){return {done:true,ok:false,error:String((e&&e.message)||e)};}})()");
            if (string.IsNullOrWhiteSpace(raw) || raw == "null") return null;
            var el = JsonSerializer.Deserialize<JsonElement>(raw);
            return el.ValueKind == JsonValueKind.Object ? el : null;
        }
        catch (Exception ex)
        {
            Log("eval-read", ex);
            return null;
        }
    }

    /// <summary>
    /// 验收脚本入口（仅 --eval / --eval-pre）：把文件内容当 async 函数体执行，结果写入 window[slot]。
    /// 先返回 'scheduled' 再异步跑，避免脚本等待夹具事件时阻塞宿主轮询。返回 null 表示成功，否则是错误文本。
    /// </summary>
    private async Task<string?> RunEvalAsync(string path, string slot)
    {
        string full = Path.GetFullPath(path);
        if (!File.Exists(full)) return "找不到验收脚本：" + full;
        string code = await File.ReadAllTextAsync(full);
        string wrapped = "(function(){try{(async function(){try{var r=await (async function(){\n" + code + "\n})();window." + slot + "={done:true,ok:true,result:(r===undefined?null:r)};}catch(e){window." + slot + "={done:true,ok:false,error:String((e&&e.stack)||e)};}})();}catch(e){window." + slot + "={done:true,ok:false,error:String((e&&e.stack)||e)};}return 'scheduled';})()";
        try { await Web.ExecuteScriptAsync(wrapped); }
        catch (Exception ex) { Log("eval-exec", ex); return "验收脚本注入失败：" + ex.Message; }
        var deadline = DateTime.UtcNow.AddMilliseconds(_evalTimeoutMs);
        while (DateTime.UtcNow < deadline)
        {
            await Task.Delay(160);
            var ev = await ReadEvalAsync(slot);
            if (ev.HasValue && ev.Value.TryGetProperty("done", out var d) && d.ValueKind == JsonValueKind.True)
            {
                if (ev.Value.TryGetProperty("ok", out var o) && o.ValueKind == JsonValueKind.True) return null;
                var msg = ev.Value.TryGetProperty("error", out var er) ? er.ToString() : "未知脚本错误";
                Log("eval", new Exception(msg));
                return "页面脚本抛错：" + msg;
            }
        }
        return "验收脚本在 " + _evalTimeoutMs + "ms 内未完成";
    }

    private static bool IsPageReady(JsonElement probe)
    {
        return probe.TryGetProperty("ready", out var r) && r.ValueKind == JsonValueKind.True
            && probe.TryGetProperty("dps", out var d) && d.ValueKind == JsonValueKind.Number && d.GetDouble() > 0;
    }

    private static bool ShotValid(string path)
    {
        try
        {
            var fi = new FileInfo(path);
            if (!fi.Exists || fi.Length < 1000) return false;
            using var fs = fi.OpenRead();
            var sig = new byte[8];
            if (fs.Read(sig, 0, 8) != 8) return false;
            return sig[0] == 0x89 && sig[1] == 0x50 && sig[2] == 0x4E && sig[3] == 0x47; /* PNG */
        }
        catch { return false; }
    }

    /// <summary>CoreWebView2.CapturePreviewAsync：只截 WebView2 的合成结果（不含系统标题栏），PNG 落盘。</summary>
    private async Task CaptureAsync(string path)
    {
        if (_core == null) throw new InvalidOperationException("WebView2 未初始化");
        var full = Path.GetFullPath(path);
        var dir = Path.GetDirectoryName(full);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        if (File.Exists(full)) File.Delete(full);

        Exception? last = null;
        for (int attempt = 1; attempt <= 3; attempt++)
        {
            try
            {
                await Task.Delay(120 * attempt);
                await using (var fs = File.Create(full))
                {
                    await _core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, fs);
                    await fs.FlushAsync();
                }
                if (ShotValid(full)) return;
                last = new InvalidOperationException("CapturePreviewAsync 输出的 PNG 无效（" + (File.Exists(full) ? new FileInfo(full).Length + "B" : "文件不存在") + "）");
            }
            catch (Exception ex) { last = ex; Log("capture-try" + attempt, ex); }
            await Task.Delay(250);
        }
        throw new InvalidOperationException("CapturePreviewAsync 失败：" + (last?.Message ?? "未知"), last);
    }

    private async Task FinishAsync(bool ok, string? error, int exitCode, JsonElement? pageProbe = null, JsonElement? evalResult = null, JsonElement? preEvalResult = null)
    {
        if (_finished) return;
        _finished = true;
        long shotBytes = 0;
        bool shotExists = false;
        if (!string.IsNullOrEmpty(_shotPath))
        {
            try { var fi = new FileInfo(_shotPath!); shotExists = fi.Exists; shotBytes = fi.Exists ? fi.Length : 0; } catch { /* noop */ }
        }
        string[] logTail;
        lock (_log) logTail = _log.Count > 80 ? _log.GetRange(_log.Count - 80, 80).ToArray() : _log.ToArray();
        var report = new Dictionary<string, object?>
        {
            ["ok"] = ok,
            ["host"] = "deskrawl-wpf",
            ["mode"] = "webview2",
            ["automation"] = IsAutomation,
            ["state"] = _state,
            ["error"] = error,
            ["route"] = _route,
            ["dist"] = _distPath,
            ["webview"] = _webviewVersion,
            ["udf"] = _udf,
            ["shot"] = _shotPath,
            ["shotExists"] = shotExists,
            ["shotBytes"] = shotBytes,
            ["elapsedMs"] = (int)(DateTime.UtcNow - _startedAt).TotalMilliseconds,
            ["log"] = logTail,
            ["page"] = pageProbe.HasValue ? (object)pageProbe.Value : null,
            ["evalPre"] = preEvalResult.HasValue ? (object)preEvalResult.Value : null,
            ["eval"] = evalResult.HasValue ? (object)evalResult.Value : null,
        };
        if (!string.IsNullOrEmpty(_probePath))
        {
            try
            {
                var full = Path.GetFullPath(_probePath!);
                var dir = Path.GetDirectoryName(full);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                var json = JsonSerializer.Serialize(report, new JsonSerializerOptions
                {
                    WriteIndented = true,
                    Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
                });
                await File.WriteAllTextAsync(full, json);
            }
            catch (Exception ex) { Log("probe-write", ex); }
        }
        if (IsAutomation)
        {
            await Task.Delay(80);
            Application.Current.Shutdown(exitCode);
        }
    }

    /* ================= 页面 → 宿主 的 host bridge（WebMessage） ================= */

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        JsonElement root;
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            root = doc.RootElement.Clone();
        }
        catch (Exception ex) { Log("msg-parse", ex); return; }

        var cmd = root.TryGetProperty("cmd", out var c) && c.ValueKind == JsonValueKind.String ? c.GetString() ?? "" : "";
        var id = root.TryGetProperty("id", out var i) ? (i.ValueKind == JsonValueKind.String ? i.GetString() ?? "" : i.GetRawText()) : "";
        if (cmd.Length == 0) return;
        _ = Task.Run(async () =>
        {
            try { await HandleCommandAsync(id, cmd, root); }
            catch (Exception ex)
            {
                Log("cmd " + cmd, ex);
                var f = ClassifyFailure(ex);
                await ReplyAsync(new { id, ok = false, code = f.code, message = f.message, hint = f.hint });
            }
        });
    }

    private async Task HandleCommandAsync(string id, string cmd, JsonElement root)
    {
        switch (cmd)
        {
            case "status":
                await ReplyAsync(new
                {
                    id, ok = true, host = "deskrawl-wpf", hostVersion = "1.2.0", webview = _webviewVersion,
                    memoryImport = true, saveImport = true, route = _route,
                    dist = _distPath, runtime = "net8.0-windows",
                });
                return;

            case "memoryStatus":
            {
                var probe = await Task.Run(MemoryReader.Probe);
                await ReplyAsync(new
                {
                    id, ok = probe.Ok, code = probe.Code, pid = probe.Pid,
                    message = probe.Message, hint = probe.Hint, note = probe.Note,
                });
                return;
            }

            case "importMemory":
                await ImportMemoryAsync(id);
                return;

            case "importSave":
                await ImportSaveAsync(id);
                return;

            default:
                await ReplyAsync(new { id, ok = false, code = "unknown-command", message = "桌面端不认识这个请求：" + cmd });
                return;
        }
    }

    private Task ReplyAsync(object payload)
    {
        var json = JsonSerializer.Serialize(payload, new JsonSerializerOptions
        {
            Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        });
        return PostJsonToPageAsync(json);
    }

    private Task PostToPageAsync(object payload)
    {
        var json = JsonSerializer.Serialize(payload, new JsonSerializerOptions
        {
            Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        });
        return PostJsonToPageAsync(json);
    }

    private Task PostJsonToPageAsync(string json)
    {
        return Dispatcher.InvokeAsync(() =>
        {
            try { _core?.PostWebMessageAsJson(json); }
            catch (Exception ex) { Log("post-page", ex); }
        }).Task;
    }

    /* ================= 原生导入 ================= */

    private async Task<(JsonElement cfg, object meta)> LoadMemoryCfgAsync()
    {
        return await Task.Run(() =>
        {
            var snap = MemoryReader.Read();                       // 只读：TryFindProcess → 指纹 → 双读一致
            using var client = CoreClient.Create();
            client.StartAsync().GetAwaiter().GetResult();
            var cfg = client.CallAsync("cfgFromMemory", new { memory = snap.Payload }).GetAwaiter().GetResult();
            object meta = new { source = "memory" };
            return (cfg, meta);
        });
    }

    private async Task ImportMemoryAsync(string id)
    {
        /* 节流：连点不重复读；桌面端不做任何后台轮询。前置检查（memoryStatus）不消耗节流窗口。 */
        var now = DateTime.UtcNow;
        if ((now - _lastMemoryAt).TotalMilliseconds < 1000)
        {
            await ReplyAsync(new
            {
                id, ok = false, code = "throttled",
                message = "操作太快了：请 1 秒后再试（桌面端不会在后台轮询游戏）。",
                hint = HintFor("throttled"),
            });
            return;
        }
        _lastMemoryAt = now;
        try
        {
            var (cfg, meta) = await LoadMemoryCfgAsync();
            await ReplyAsync(new { id, ok = true, cfg, meta });
        }
        catch (Exception ex)
        {
            Log("importMemory", ex);
            var f = ClassifyFailure(ex);
            await ReplyAsync(new { id, ok = false, code = f.code, message = f.message, hint = f.hint });
        }
    }

    private async Task ImportSaveAsync(string id)
    {
        string path;
        try
        {
            var dlg = new Microsoft.Win32.OpenFileDialog
            {
                Title = "选择 Deskrawl 存档文件",
                Filter = "Deskrawl 存档 (*.json)|*.json|所有文件 (*.*)|*.*",
                CheckFileExists = true,
                Multiselect = false,
            };
            try
            {
                var found = SaveReader.FindSaveFile();
                if (!string.IsNullOrEmpty(found)) dlg.InitialDirectory = Path.GetDirectoryName(found);
            }
            catch { /* 找不到默认目录就让对话框自己决定 */ }
            if (dlg.ShowDialog(this) != true)
            {
                await ReplyAsync(new { id, ok = false, code = "cancelled", message = "已取消选择存档文件" });
                return;
            }
            path = dlg.FileName;
        }
        catch (Exception ex)
        {
            Log("save-dialog", ex);
            await ReplyAsync(new { id, ok = false, code = "dialog-failed", message = "打不开文件选择对话框：" + ex.Message, hint = "也可以关闭本面板，在页面里手动输入构筑。" });
            return;
        }

        try
        {
            var (cfg, meta) = await LoadSaveCfgAsync(path);
            await ReplyAsync(new { id, ok = true, cfg, meta });
        }
        catch (Exception ex)
        {
            Log("importSave", ex);
            var f = ClassifyFailure(ex);
            await ReplyAsync(new { id, ok = false, code = f.code, message = f.message, hint = f.hint });
        }
    }

    private static async Task<(JsonElement cfg, object meta)> LoadSaveCfgAsync(string path)
    {
        return await Task.Run(() =>
        {
            using var doc = SaveReader.LoadDecrypted(path);
            var slots = SaveReader.ListSlots(doc);
            int idx = slots.Count > 0 ? slots[0].Index : 0;
            var data = SaveReader.DataOf(doc, idx);
            using var client = CoreClient.Create();
            client.StartAsync().GetAwaiter().GetResult();
            var cfg = client.CallAsync("cfgFromSave", new { save = data }).GetAwaiter().GetResult();
            object meta = new
            {
                source = "save",
                slotIndex = idx,
                slotCount = slots.Count,
                file = Path.GetFileName(path),
            };
            return (cfg, meta);
        });
    }

    /* ================= 自动化夹具 ================= */

    private async Task SendFixtureAsync()
    {
        if (!string.IsNullOrEmpty(_fixtureFile)) { await SendFixtureFileAsync(_fixtureFile!); return; }
        if (string.Equals(_fixtureKind, "save", StringComparison.OrdinalIgnoreCase)) { await SendSaveFixtureAsync(); return; }
        await SendMemoryFixtureAsync();
    }

    private async Task SendFixtureFileAsync(string file)
    {
        var text = await File.ReadAllTextAsync(file);
        using var doc = JsonDocument.Parse(text);
        var root = doc.RootElement.Clone();
        var msg = new Dictionary<string, object?>();
        foreach (var p in root.EnumerateObject()) msg[p.Name] = p.Value;
        msg["__hostEvent"] = "fixture";
        if (!msg.ContainsKey("kind") || msg["kind"] == null) msg["kind"] = "memory";
        if (!msg.ContainsKey("ok") || msg["ok"] == null) msg["ok"] = true;
        await PostToPageAsync(msg);
    }

    private async Task SendMemoryFixtureAsync()
    {
        try
        {
            var (cfg, meta) = await LoadMemoryCfgAsync();
            await PostToPageAsync(new Dictionary<string, object?>
            {
                ["__hostEvent"] = "fixture", ["kind"] = "memory", ["ok"] = true, ["cfg"] = cfg, ["meta"] = meta,
            });
        }
        catch (Exception ex)
        {
            Log("fixture-memory", ex);
            var f = ClassifyFailure(ex);
            await PostToPageAsync(new Dictionary<string, object?>
            {
                ["__hostEvent"] = "fixture", ["kind"] = "memory", ["ok"] = false,
                ["code"] = f.code, ["message"] = f.message, ["hint"] = f.hint,
            });
        }
    }

    private async Task SendSaveFixtureAsync()
    {
        try
        {
            if (string.IsNullOrEmpty(_fixtureSave))
                throw new InvalidOperationException("--fixture=save 需要同时给 --fixture-save=<存档文件路径>");
            var (cfg, meta) = await LoadSaveCfgAsync(_fixtureSave!);
            await PostToPageAsync(new Dictionary<string, object?>
            {
                ["__hostEvent"] = "fixture", ["kind"] = "save", ["ok"] = true, ["cfg"] = cfg, ["meta"] = meta,
            });
        }
        catch (Exception ex)
        {
            Log("fixture-save", ex);
            var f = ClassifyFailure(ex);
            await PostToPageAsync(new Dictionary<string, object?>
            {
                ["__hostEvent"] = "fixture", ["kind"] = "save", ["ok"] = false,
                ["code"] = f.code, ["message"] = f.message, ["hint"] = f.hint,
            });
        }
    }

    /* ================= 失败分类 / Shell / 辅助 ================= */

    private static (string code, string message, string hint) ClassifyFailure(Exception ex)
    {
        var e = ex;
        while ((e is AggregateException || e is TargetInvocationException) && e.InnerException != null) e = e.InnerException;
        var msg = string.IsNullOrWhiteSpace(e.Message) ? e.GetType().Name : e.Message;
        string code;
        if (msg.Contains("没找到正在运行")) code = "no-process";
        else if (msg.Contains("打不开 Deskrawl 进程")) code = "access-denied";
        else if (msg.Contains("游戏版本不匹配")) code = "fingerprint";
        else if (msg.Contains("值域校验失败") || msg.Contains("重试后仍不一致") || msg.Contains("没有可读的存档槽")) code = "verify-failed";
        else if (msg.Contains("为空") || msg.Contains("还没加载") || msg.Contains("尚未") || msg.Contains("还没")) code = "not-loaded";
        else if (msg.Contains("32 位")) code = "wrong-arch";
        else if (msg.Contains("桥") || msg.Contains("bridge") || msg.Contains("node") || msg.Contains("引擎") || msg.Contains("core")) code = "engine-failed";
        else if (msg.Contains("存档")) code = "save-failed";
        else code = "read-failed";
        return (code, msg, HintFor(code));
    }

    private static string HintFor(string code) => code switch
    {
        "no-process" => "请先启动 Deskrawl 游戏并进入角色界面，再回来重试；也可以点「读取存档文件…」，或关闭本面板后在页面里手动输入构筑。",
        "access-denied" => "游戏和桌面端请在同一用户会话下运行；如果游戏以管理员身份启动，桌面端也要以管理员身份启动。",
        "fingerprint" => "游戏可能已更新，内存偏移与当前桌面端不匹配。请更新桌面端，或改用「读取存档文件…」/ 手动输入。",
        "verify-failed" => "请回到角色界面、等游戏稳定（不要在加载/切图/结算中）后再点一次；也可以读取存档文件。",
        "not-loaded" => "请让游戏停留在角色界面（不要停在登录/加载/结算），然后再试一次。",
        "wrong-arch" => "请使用 64 位桌面端读取 64 位游戏进程。",
        "engine-failed" => "引擎计算没有完成；可以重试，或关闭面板后在页面里手动核对。",
        "throttled" => "桌面端不会在后台轮询：请等 1 秒后再点一次。",
        _ => "可以重试；若仍失败，请改用手动输入或读取存档文件。",
    };

    private void ShowShell(string title, string body, string? detail = null, bool showRetry = false, bool showBrowser = false)
    {
        try
        {
            ShellTitle.Text = title;
            ShellBody.Text = body;
            var hasDetail = !string.IsNullOrWhiteSpace(detail);
            ShellDetailBox.Visibility = hasDetail ? Visibility.Visible : Visibility.Collapsed;
            ShellDetail.Text = hasDetail ? detail : "";
            RetryButton.Visibility = (!IsAutomation && showRetry) ? Visibility.Visible : Visibility.Collapsed;
            OpenWebButton.Visibility = (!IsAutomation && showBrowser) ? Visibility.Visible : Visibility.Collapsed;
            Shell.Visibility = Visibility.Visible;
        }
        catch (Exception ex) { Log("shell", ex); }
    }

    private void ShowWeb()
    {
        Shell.Visibility = Visibility.Collapsed;
        Web.Visibility = Visibility.Visible;
        try { Web.Focus(); } catch { /* noop */ }
    }

    private void Log(string tag, Exception? ex = null)
    {
        var line = DateTime.Now.ToString("HH:mm:ss.fff") + " [" + tag + "] " + (ex == null ? "" : ex.GetType().Name + ": " + ex.Message + (ex.StackTrace == null ? "" : " | " + ex.StackTrace.Replace("\r", " ").Replace("\n", " ")));
        lock (_log)
        {
            _log.Add(line);
            if (_log.Count > 400) _log.RemoveAt(0);
        }
        try
        {
            if (_tempLog != null) File.AppendAllText(_tempLog, line + Environment.NewLine);
        }
        catch
        {
            /* 临时目录不可写时退到程序目录（再不行就只保留 probe.log） */
            try
            {
                var fallback = Path.Combine(AppContext.BaseDirectory, "deskrawl-webview.log");
                if (_tempLog != fallback) { _tempLog = fallback; File.AppendAllText(fallback, line + Environment.NewLine); }
            }
            catch { _tempLog = null; }
        }
    }

    /// <summary>
    /// WebView2 用户数据目录：优先 %LOCALAPPDATA%\DeskrawlLab，其次 %TEMP%，最后程序目录（只读安装/受限环境兜底）。
    /// 自动化用独立子目录，避免与正在运行的交互式窗口争用同一 UserDataFolder。
    /// </summary>
    private static string PickUserDataFolder(string? overridePath, bool auto)
    {
        var suffix = auto ? "WebView2-auto" : "WebView2";
        var candidates = new List<string>();
        if (!string.IsNullOrWhiteSpace(overridePath)) candidates.Add(Path.GetFullPath(overridePath!));
        else
        {
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (!string.IsNullOrEmpty(local)) candidates.Add(Path.Combine(local, "DeskrawlLab", suffix));
            candidates.Add(Path.Combine(Path.GetTempPath(), "DeskrawlLab", suffix));
            candidates.Add(Path.Combine(AppContext.BaseDirectory, "webview-data", suffix));
        }
        Exception? last = null;
        foreach (var c in candidates)
        {
            try
            {
                Directory.CreateDirectory(c);
                var probe = Path.Combine(c, ".write-probe");
                File.WriteAllText(probe, "ok");
                File.Delete(probe);
                return c;
            }
            catch (Exception ex) { last = ex; }
        }
        throw new InvalidOperationException(
            "无法创建 WebView2 用户数据目录（已尝试：" + string.Join("；", candidates) + "）：" + (last?.Message ?? "未知错误"), last);
    }

    private static string? Arg(string[] args, string name)
    {
        var prefix = "--" + name + "=";
        foreach (var a in args)
            if (a.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) return a.Substring(prefix.Length);
        return null;
    }

    private static int ParseInt(string? s, int fallback)
        => int.TryParse(s, out var v) && v >= 0 ? v : fallback;

    private static string NormalizeRoute(string? route)
    {
        var r = (route ?? "").Trim().TrimStart('#').TrimStart('/');
        if (r.Length == 0) return "plan";
        return r;
    }
}
