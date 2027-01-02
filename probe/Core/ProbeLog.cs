using System;
using System.IO;
using System.Text;
using BepInEx.Logging;

namespace DeskrawlProbe.Core
{
    /// <summary>本插件自己的追加式日志；写入失败时退回 BepInEx 日志。</summary>
    internal static class ProbeLog
    {
        private static readonly object Gate = new object();
        private static string _path;
        private static ManualLogSource _fallback;

        public static void Init(string outputDirectory, ManualLogSource fallback)
        {
            lock (Gate)
            {
                _fallback = fallback;
                _path = Path.Combine(outputDirectory, "probe.log");
                try
                {
                    Directory.CreateDirectory(outputDirectory);
                    File.AppendAllText(_path,
                        "\n--- DeskrawlProbe " + DateTimeOffset.UtcNow.ToString("O") + " ---\n",
                        new UTF8Encoding(false));
                }
                catch (Exception ex)
                {
                    Halt("cannot open probe.log: " + ex.Message, fallback);
                    _path = null;
                }
            }
        }

        public static void Info(string message) => Write("INFO", message);
        public static void Warn(string message) => Write("WARN", message);
        public static void Error(string message) => Write("ERROR", message);

        private static void Write(string level, string message)
        {
            var line = DateTimeOffset.UtcNow.ToString("O") + " [" + level + "] " + message;
            lock (Gate)
            {
                if (_path != null)
                {
                    try
                    {
                        File.AppendAllText(_path, line + "\n", new UTF8Encoding(false));
                        return;
                    }
                    catch
                    {
                        _path = null;
                    }
                }
                Halt(line, _fallback);
            }
        }

        private static void Halt(string message, ManualLogSource source)
        {
            try { source?.LogInfo("[DeskrawlProbe] " + message); } catch { }
        }
    }
}
