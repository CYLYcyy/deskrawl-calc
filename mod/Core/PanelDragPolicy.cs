namespace DeskrawlProbe.Core
{
    /// <summary>面板拖动的纯策略，不依赖 Unity；供渲染器和离线回归测试共用。</summary>
    public static class PanelDragPolicy
    {
        public static bool CanStart(bool leftButton, bool pointerInsidePanel)
        {
            return leftButton && pointerInsidePanel;
        }

        /// <summary>
        /// 正常拖动只在 IMGUI 报告 MouseUp 时结束；若该事件丢失（例如在游戏窗口外松开），
        /// 物理左键已抬起也必须结束，否则面板会残留 _dragging 并表现为拖不动。
        /// </summary>
        public static bool ShouldFinish(bool dragging, bool mouseUpSignal, bool physicalLeftButtonDown)
        {
            return dragging && (mouseUpSignal || !physicalLeftButtonDown);
        }

        /// <summary>GetAsyncKeyState 只在最高位报告当前按下；返回值低位的“上次查询后按过”不算仍在按住。</summary>
        public static bool IsLeftButtonDown(short asyncKeyState)
        {
            return (asyncKeyState & 0x8000) != 0;
        }
    }
}
