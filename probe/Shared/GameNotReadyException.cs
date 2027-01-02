using System;

namespace DeskrawlProbe.Core
{
    /// <summary>游戏已启动，但首次读取所需的类元数据尚未初始化完成。</summary>
    public sealed class GameNotReadyException : InvalidOperationException
    {
        public GameNotReadyException(string message) : base(message) { }
    }
}
