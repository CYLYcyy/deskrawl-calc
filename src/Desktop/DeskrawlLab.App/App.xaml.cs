using System;
using System.IO;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Threading;

namespace DeskrawlLab.App;

public partial class App : Application
{
    private static readonly string LogPath =
        Path.Combine(Path.GetTempPath(), "deskrawl-desktop.log");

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
}
