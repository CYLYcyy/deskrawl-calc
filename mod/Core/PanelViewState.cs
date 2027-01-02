using System.Collections.Generic;

namespace DeskrawlProbe.Core
{
    /// <summary>一个滚动区域的阅读位置：像素滚动量 + 首可见行锚点（重排/刷新后靠它保持阅读位置）。</summary>
    internal sealed class ScrollState
    {
        public float Offset;
        public string AnchorKey = "";
        public float AnchorOffset;
        public float ContentHeight;
        public float ViewHeight;
        public bool RestoreAnchor;

        public void Reset()
        {
            Offset = 0f;
            AnchorKey = "";
            AnchorOffset = 0f;
            ContentHeight = 0f;
            ViewHeight = 0f;
            RestoreAnchor = false;
        }

        public void KeepAnchor() { RestoreAnchor = true; }
    }

    /// <summary>面板视图状态：折叠集合、各滚动区域位置、当前打开的复盘分组。与数据快照分离，刷新数据不清空阅读位置。</summary>
    internal sealed class PanelViewState
    {
        public readonly HashSet<string> ExpandedCards = new HashSet<string>();
        public readonly ScrollState OverviewScroll = new ScrollState();
        public readonly ScrollState ReviewScroll = new ScrollState();
        public readonly ScrollState DetailScroll = new ScrollState();
        public string OpenGroupKey = null;
        public bool ExplainOpen;
    }

    /// <summary>纯滚动/锚点计算（不依赖 Unity 的事件与绘制）。</summary>
    internal static class ScrollLayout
    {
        public static float Clamp(float offset, float contentHeight, float viewHeight)
        {
            float max = contentHeight - viewHeight;
            if (max < 0f) max = 0f;
            if (offset < 0f) return 0f;
            return offset > max ? max : offset;
        }

        /// <summary>按行高（含 gap）累计每行 y。</summary>
        public static void Measure(float[] heights, float[] ys, float gap)
        {
            float y = 0f;
            for (int i = 0; i < heights.Length; i++)
            {
                ys[i] = y;
                y += heights[i] + gap;
            }
        }

        public static int FindKey(string[] keys, string key)
        {
            if (string.IsNullOrEmpty(key)) return -1;
            for (int i = 0; i < keys.Length; i++) if (keys[i] == key) return i;
            return -1;
        }
    }
}
