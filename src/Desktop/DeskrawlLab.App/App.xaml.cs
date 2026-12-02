using System;
using System.IO;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Threading;
using System.Linq;

namespace DeskrawlLab.App;

public partial class App : Application
{
    /// <summary>
    /// 日志位置。优先 %TEMP%，但某些沙箱/杀软会拒绝向 TEMP 写文件，
    /// 于是退回程序所在目录——宁可日志落在安装目录，也不能一条都不留。
    /// </summary>
    private static readonly string LogPath = PickLogPath();

    private static string PickLogPath()
    {
        var candidates = new[]
        {
            Path.Combine(Path.GetTempPath(), "deskrawl-desktop.log"),
            Path.Combine(AppContext.BaseDirectory, "deskrawl-desktop.log")
        };
        foreach (var p in candidates)
        {
            try
            {
                using (var fs = new FileStream(p, FileMode.Append, FileAccess.Write, FileShare.ReadWrite)) { }
                return p;
            }
            catch { /* 这个位置不可写，试下一个 */ }
        }
        return candidates[candidates.Length - 1];
    }

    protected override void OnStartup(StartupEventArgs e)
    {
        AppDomain.CurrentDomain.UnhandledException += (_, ev) => Log("AppDomain", ev.ExceptionObject as Exception);
        DispatcherUnhandledException += (_, ev) =>
        {
            Log("Dispatcher", ev.Exception);
            MessageBox.Show("出错了：" + ev.Exception.Message + "\n\n日志：" + LogPath,
                "Deskrawl 伤害实验室", MessageBoxButton.OK, MessageBoxImage.Warning);
            ev.Handled = true;
        };
        TaskScheduler.UnobservedTaskException += (_, ev) => Log("Task", ev.Exception);
        // --save-test=<save.json>：命令行自检，解开存档并把槽位信息写到 %TEMP%\deskrawl-save-test.txt 后退出。
        // 桌面端是 WinExe，没有控制台，所以只能落文件；这条路径不启动任何界面，便于脚本化验证。
        foreach (var a in e.Args)
        {
            if (!a.StartsWith("--save-test=", StringComparison.OrdinalIgnoreCase)) continue;
            var report = ReportPath(e.Args);
            try
            {
                var savePath = a.Substring("--save-test=".Length);
                using var doc = Services.SaveReader.LoadDecrypted(savePath);
                var lines = new System.Collections.Generic.List<string> { "OK " + savePath };
                foreach (var s in Services.SaveReader.ListSlots(doc))
                    lines.Add($"slot {s.Index} mode={s.Mode} hero={s.Hero} level={s.Level} name={s.PlayerName}");
                var d = Services.SaveReader.DataOf(doc, 0);
                lines.Add("data keys=" + d.EnumerateObject().Count());

                // 顺带把整条链跑通：存档 → cfgFromSave → calc，验证 JsonElement 能穿过 JSON-RPC。
                // 这一段在自检模式下才跑，正常启动完全不走。
                var core = Services.CoreClient.Create();
                core.StartAsync().GetAwaiter().GetResult();
                var imp = core.CallAsync("cfgFromSave", new System.Collections.Generic.Dictionary<string, object?> { ["save"] = d })
                    .GetAwaiter().GetResult();
                lines.Add("import classKey=" + (imp.TryGetProperty("classKey", out var ck) ? ck.GetString() : "?")
                    + " element=" + (imp.TryGetProperty("element", out var el2) ? el2.GetString() : "?")
                    + " runes=" + (imp.TryGetProperty("runes", out var rr) && rr.ValueKind == System.Text.Json.JsonValueKind.Array ? rr.GetArrayLength() : -1));
                var cp = new System.Collections.Generic.Dictionary<string, object?>
                {
                    ["classKey"] = ck.GetString(),
                    ["element"] = el2.GetString(),
                    ["gearPanel"] = imp.GetProperty("gear").Clone(),
                    ["runes"] = imp.GetProperty("runes").Clone(),
                    ["skillLevels"] = imp.GetProperty("skillLevels").Clone()
                };
                var calc = core.CallAsync("calc", cp).GetAwaiter().GetResult();
                lines.Add("calc skill=" + calc.GetProperty("skill").GetProperty("name").GetString()
                    + " total=" + calc.GetProperty("total").GetDouble().ToString("0.##")
                    + " wd=" + calc.GetProperty("weaponDamage").GetDouble().ToString("0.##")
                    + " cc=" + calc.GetProperty("cc").GetDouble().ToString("0.##"));
                core.Dispose();
                File.WriteAllText(report, string.Join("\n", lines));
            }
            catch (Exception ex) { File.WriteAllText(report, "FAIL " + ex); }
            Shutdown(0);
            return;
        }
        Log("Start", null, "启动 " + Environment.Version);
        base.OnStartup(e);
    }

    private static void Log(string where, Exception? ex, string? note = null)
    {
        try
        {
            File.AppendAllText(LogPath,
                $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {where}: {note ?? ""} {ex}\n");
        }
        catch { /* 日志失败不能影响启动 */ }
    }
    /// <summary>
    /// 自检报告落盘位置。默认放程序目录（沙箱下 TEMP 可能不可写），
    /// 也可以用 --report=&lt;路径&gt; 显式指定。
    /// </summary>
    private static string ReportPath(string[] args)
    {
        foreach (var a in args)
            if (a.StartsWith("--report=", StringComparison.OrdinalIgnoreCase))
                return a.Substring("--report=".Length);
        return Path.Combine(AppContext.BaseDirectory, "deskrawl-save-test.txt");
    }}
