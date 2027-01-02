using System;

namespace DeskrawlProbe.Core
{
    public struct PanelPoint
    {
        public float X { get; set; }
        public float Y { get; set; }
    }

    /// <summary>
    /// 面板的基准尺寸、随分辨率放大的比例，以及“归一化位置 ↔ 屏幕像素位置”的纯计算。
    /// 位置保存为可移动范围内的 0..1 比例，窗口尺寸改变后仍会留在屏幕内。
    /// </summary>
    public static class PanelPlacement
    {
        public const float BaseWidth = 780f;
        public const float BaseHeight = 630f;
        public const float EntryWidth = 100f;
        public const float EntryHeight = 32f;
        public const float ScreenMargin = 16f;
        public const float DefaultNormalizedX = 0f;
        public const float DefaultNormalizedY = 1f;
        public const float DefaultEntryNormalizedX = 0f;
        public const float DefaultEntryNormalizedY = 0f;
        public const float MinScale = 1f;
        public const float MaxScale = 2.5f;

        public static bool IsValidNormalized(float value)
        {
            return !float.IsNaN(value) && !float.IsInfinity(value) && value >= 0f && value <= 1f;
        }

        public static float ScaleForHeight(float screenHeight)
        {
            if (float.IsNaN(screenHeight) || float.IsInfinity(screenHeight) || screenHeight <= 0f) return MinScale;
            return Math.Min(MaxScale, Math.Max(MinScale, screenHeight / 1080f));
        }

        public static PanelPoint Resolve(float normalizedX, float normalizedY, float screenWidth, float screenHeight, float scale)
        {
            if (!IsValidNormalized(normalizedX) || !IsValidNormalized(normalizedY))
            {
                normalizedX = DefaultNormalizedX;
                normalizedY = DefaultNormalizedY;
            }
            var margin = ScreenMargin * scale;
            var travelX = Math.Max(0f, screenWidth - BaseWidth * scale - 2f * margin);
            var travelY = Math.Max(0f, screenHeight - BaseHeight * scale - 2f * margin);
            return new PanelPoint
            {
                X = margin + normalizedX * travelX,
                Y = margin + normalizedY * travelY
            };
        }

        /// <summary>把左上角的屏幕像素位置夹到可移动范围内，并换算为 0..1 比例。</summary>
        public static void Normalize(float x, float y, float screenWidth, float screenHeight, float scale,
            out float normalizedX, out float normalizedY)
        {
            var margin = ScreenMargin * scale;
            var travelX = Math.Max(0f, screenWidth - BaseWidth * scale - 2f * margin);
            var travelY = Math.Max(0f, screenHeight - BaseHeight * scale - 2f * margin);
            normalizedX = travelX <= 0f ? 0f : Clamp01((x - margin) / travelX);
            normalizedY = travelY <= 0f ? 0f : Clamp01((y - margin) / travelY);
        }

        /// <summary>入口悬浮按钮独立定位，默认左上；不借用主面板的位置或尺寸。</summary>
        public static PanelPoint ResolveEntry(float normalizedX, float normalizedY, float screenWidth, float screenHeight, float scale)
        {
            if (!IsValidNormalized(normalizedX) || !IsValidNormalized(normalizedY))
            {
                normalizedX = DefaultEntryNormalizedX;
                normalizedY = DefaultEntryNormalizedY;
            }
            var margin = ScreenMargin * scale;
            var travelX = Math.Max(0f, screenWidth - EntryWidth * scale - 2f * margin);
            var travelY = Math.Max(0f, screenHeight - EntryHeight * scale - 2f * margin);
            return new PanelPoint { X = margin + normalizedX * travelX, Y = margin + normalizedY * travelY };
        }

        public static void NormalizeEntry(float x, float y, float screenWidth, float screenHeight, float scale,
            out float normalizedX, out float normalizedY)
        {
            var margin = ScreenMargin * scale;
            var travelX = Math.Max(0f, screenWidth - EntryWidth * scale - 2f * margin);
            var travelY = Math.Max(0f, screenHeight - EntryHeight * scale - 2f * margin);
            normalizedX = travelX <= 0f ? 0f : Clamp01((x - margin) / travelX);
            normalizedY = travelY <= 0f ? 0f : Clamp01((y - margin) / travelY);
        }

        private static float Clamp01(float value)
        {
            if (float.IsNaN(value) || float.IsInfinity(value)) return 0f;
            if (value < 0f) return 0f;
            return value > 1f ? 1f : value;
        }
    }
}
