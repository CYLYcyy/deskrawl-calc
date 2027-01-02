using System;
using System.Threading;

namespace DeskrawlProbe.Core
{
    /// <summary>
    /// 探测核心与宿主（mod 插件）之间的最小桥：probe 不反向引用 Plugin 类型。
    /// 插件在 Load 时注入错误汇，并在开始/停止采集时更新 ActiveSession。
    /// </summary>
    internal static class ProbeHost
    {
        public const string Version = "0.1.0";

        private static ArchiveSession _active;

        internal static ArchiveSession ActiveSession
        {
            get => Volatile.Read(ref _active);
            set => Volatile.Write(ref _active, value);
        }

        internal static Action<string> ErrorSink { get; set; }

        internal static void NoteError(string message)
        {
            try { ErrorSink?.Invoke(message); } catch { }
        }
    }
}
