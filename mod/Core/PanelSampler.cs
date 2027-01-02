using System;
using System.Threading;
using DeskrawlLab.App.Services;

namespace DeskrawlProbe.Core
{
    /// <summary>单后台线程轮询轻量角色读数，并把结果交给线程安全的 PanelMonitor；不操作游戏。</summary>
    internal static class PanelSampler
    {
        private const int IntervalMilliseconds = 1000;
        private static int _started;

        public static bool Start()
        {
            if (Interlocked.Exchange(ref _started, 1) != 0) return false;
            try
            {
                var thread = new Thread(Loop)
                {
                    IsBackground = true,
                    Name = "DeskrawlProbe panel sampler"
                };
                thread.Start();
                return true;
            }
            catch (Exception ex)
            {
                Volatile.Write(ref _started, 0);
                ProbeLog.Error("panel sampler start failed: " + ex);
                return false;
            }
        }

        private static void Loop()
        {
            var everTried = false;
            var lastAttemptSucceeded = false;
            var lastSuccessShape = "";
            var lastFailure = "";
            while (true)
            {
                try
                {
                    var character = MemoryReader.ReadPanel();
                    var now = Environment.TickCount64;
                    PanelMonitor.PublishSuccess(character, now);
                    var shape = (character.Hero ?? "") + "|" + character.Level + "|" +
                                (character.IsComplete ? "ok" : "partial");
                    if (!everTried || !lastAttemptSucceeded)
                    {
                        ProbeLog.Info("panel read " + (character.IsComplete ? "ok" : "partial") +
                                      ": hero=" + character.Hero + "; level=" + character.Level +
                                      "; health=" + (character.Health?.ToString() ?? "null") +
                                      "; mana=" + (character.Mana?.ToString() ?? "null"));
                    }
                    else if (shape != lastSuccessShape)
                    {
                        ProbeLog.Info("panel read shape changed: " + shape);
                    }
                    everTried = true;
                    lastAttemptSucceeded = true;
                    lastSuccessShape = shape;
                    lastFailure = "";
                }
                catch (Exception ex)
                {
                    var now = Environment.TickCount64;
                    PanelMonitor.PublishFailure(now);
                    var reason = ex.GetType().Name + ": " + ex.Message;
                    // 同一原因每秒一次只记第一行；恢复后再次失败或原因变化才记新行。
                    if (!everTried || reason != lastFailure)
                    {
                        var line = "panel read unavailable: " + reason;
                        if (lastAttemptSucceeded) ProbeLog.Warn(line);
                        else ProbeLog.Info(line);
                    }
                    everTried = true;
                    lastAttemptSucceeded = false;
                    lastFailure = reason;
                }

                Thread.Sleep(IntervalMilliseconds);
            }
        }
    }
}
