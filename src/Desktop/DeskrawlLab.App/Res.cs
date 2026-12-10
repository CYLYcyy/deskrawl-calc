using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Media;

namespace DeskrawlLab.App;

/// <summary>
/// 资源取值兜底。
///
/// 背景：全项目原先有 87 处 (Brush)FindResource("x") 之类的硬转。资源字典一旦缺 key、
/// 或者字典还在半加载状态（编辑中途改了 App.xaml 又起旧进程），FindResource 会返回
/// UnsetValue(NamedObject)，强转立刻抛 InvalidCastException；更糟的是 Style 里的
/// Background 拿到 UnsetValue，WPF 会在窗口首次布局时不声不响抛
/// 「"{DependencyProperty.UnsetValue}"不是属性"Background"的有效值」，
/// 整个窗口起不来（2026-12-11 02:18 那次弹窗就是这个）。
///
/// 这里统一降级：缺 key 返回中性值 + 记一条日志，界面少个颜色，但不崩、也留线索。
/// 注意：降级不是修复。日志里出现 [ResFallback] 就说明真有个 key 该补。
/// </summary>
public static class Res
{
    private static readonly HashSet<string> Reported = new();

    private static void Report(string kind, string key)
    {
        if (!Reported.Add(kind + ":" + key)) return;
        App.LogNote($"[ResFallback] {kind} \"{key}\" 取不到，已降级");
    }

    /// <summary>
    /// 查找顺序与 WPF 的 Element.FindResource 一致：先自己这棵树的资源，再 Application。
    /// 视图自己 xaml 里定义的 key（CostBadge / AffixChip / PickerChip）必须传 scope，
    /// 否则只在 App 字典里找会漏。
    /// </summary>
    private static object? Find(FrameworkElement? scope, string key) =>
        scope?.TryFindResource(key) ?? Application.Current?.TryFindResource(key);

    /// <summary>取画刷。缺失时给洋红：一眼能看出漏了 key，又不会让文字/边框变隐形。</summary>
    public static Brush Brush(string key) => Brush(null, key);

    /// <summary>取画刷，先查 scope 自己这棵树上的资源字典。</summary>
    public static Brush Brush(FrameworkElement? scope, string key)
    {
        if (Find(scope, key) is Brush b) return b;
        Report("brush", key);
        return System.Windows.Media.Brushes.Magenta;
    }

    /// <summary>取样式。缺失时给空样式：控件还在，只是没主题。</summary>
    public static Style Style(string key) => Style(null, key);

    /// <summary>取样式，先查 scope 自己这棵树上的资源字典。</summary>
    public static Style Style(FrameworkElement? scope, string key)
    {
        if (Find(scope, key) is Style s) return s;
        Report("style", key);
        return new Style();
    }

    /// <summary>取数值（字号一类）。缺失时用 fallback，绝不返回 0 去把字缩没。</summary>
    public static double Num(string key, double fallback = 13) => Num(null, key, fallback);

    /// <summary>取数值，先查 scope 自己这棵树上的资源字典。</summary>
    public static double Num(FrameworkElement? scope, string key, double fallback = 13)
    {
        if (Find(scope, key) is double d) return d;
        Report("num", key);
        return fallback;
    }
}
