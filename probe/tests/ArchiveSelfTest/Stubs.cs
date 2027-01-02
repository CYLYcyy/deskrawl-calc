using System;
using System.Collections.Generic;

// 仅用于脱离游戏验证归档层；不链接真实读取器、BepInEx 或插件入口。
namespace DeskrawlLab.App.Services
{
    public static class MemoryReader
    {
        public sealed class Snapshot
        {
            public int Pid { get; set; }
            public string Hero { get; set; } = "";
            public int Level { get; set; }
            public string UnityVersion { get; set; } = "";
            public string GameAssemblySha256 { get; set; } = "";
            public Dictionary<string, object> Payload { get; set; } = new Dictionary<string, object>();
        }
    }
}

namespace DeskrawlProbe.Core
{
    internal static class ProbeHost
    {
        public const string Version = "0.1.0";
    }
}

namespace DeskrawlProbe.Core
{
    internal static class ProbeLog
    {
        public static void Info(string message) { }
        public static void Warn(string message) { }
        public static void Error(string message) { Console.Error.WriteLine(message); }
    }

    // 只供 StatusProbeReader 结合编译使用；实例原始值测试不读取游戏进程。
    internal static class Il2CppHooks
    {
        public static string ClassName(IntPtr obj) => null;
        public static string ObjName(IntPtr obj) => null;
    }
}
