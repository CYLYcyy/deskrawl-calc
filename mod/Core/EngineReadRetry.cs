using System;

namespace DeskrawlProbe.Core
{
    /// <summary>游戏已启动，但首次读取所需的类元数据尚未初始化完成。</summary>
    internal sealed class GameNotReadyException : InvalidOperationException
    {
        internal GameNotReadyException(string message) : base(message) { }
    }

    /// <summary>
    /// 仅用于插件启动后的第一次构筑概览读取。游戏元数据/角色尚未就绪时轮询等待；
    /// 静态表缺失、指纹不符、Node/引擎失败等错误不在此重试。
    /// </summary>
    internal static class EngineReadRetry
    {
        internal const int WindowMilliseconds = 120000;
        internal const int PollMilliseconds = 500;

        internal static bool IsTransient(Exception error)
        {
            if (error is GameNotReadyException || error is NullReferenceException) return true;
            var invalid = error as InvalidOperationException;
            if (invalid == null) return false;
            var message = invalid.Message ?? "";
            // 元数据已就绪，但角色/存档对象还在加载；或双读碰到加载中的瞬时切换。
            return message.Contains("还没加载完") ||
                   message.Contains("读取结果在 3 次重试后仍不一致");
        }

        internal static bool ShouldRetry(Exception error, long elapsedMilliseconds)
        {
            return elapsedMilliseconds >= 0 &&
                   elapsedMilliseconds < WindowMilliseconds &&
                   IsTransient(error);
        }
    }
}
