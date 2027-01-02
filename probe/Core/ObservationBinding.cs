namespace DeskrawlProbe.Core
{
    /// <summary>
    /// 观测绑定的原始事实分类；不判断引擎公式，也不把非直伤当作触发关系证据。
    /// </summary>
    internal static class ObservationBinding
    {
        internal static bool HasBoundEffect(bool hasDraft, bool isDot)
        {
            return hasDraft && !isDot;
        }

        internal static string Kind(bool hasDraft, bool isDot, bool isDirect)
        {
            if (!HasBoundEffect(hasDraft, isDot)) return "unknown";
            return isDirect ? "direct_effect" : "non_direct_effect";
        }
    }
}
