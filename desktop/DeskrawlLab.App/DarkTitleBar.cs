using System;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;

namespace DeskrawlLab.App;

/// <summary>把 Windows 标题栏刷成深色（Win10 1809+ / Win11）。失败就保持系统默认，不影响功能。</summary>
internal static class DarkTitleBar
{
    private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
    private const int DWMWA_USE_IMMERSIVE_DARK_MODE_OLD = 19;
    private const int DWMWA_CAPTION_COLOR = 35;

    [DllImport("dwmapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    public static void Apply(Window w)
    {
        try
        {
            var hwnd = new WindowInteropHelper(w).Handle;
            if (hwnd == IntPtr.Zero) return;
            int on = 1;
            if (DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ref on, sizeof(int)) != 0)
                DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE_OLD, ref on, sizeof(int));

            // Win11：标题栏直接涂成界面底色（DWMWA_CAPTION_COLOR 要 0x00BBGGRR，不是 WPF 的 #RRGGBB）。
            // 颜色取自资源里的 bg，别在这里再写死一份十六进制 —— 换色只改 App.xaml 一处。
            if (Application.Current?.Resources["bg"] is SolidColorBrush bgBrush)
            {
                var c = bgBrush.Color;
                int caption = c.R | (c.G << 8) | (c.B << 16);
                DwmSetWindowAttribute(hwnd, DWMWA_CAPTION_COLOR, ref caption, sizeof(int));
            }
        }
        catch { /* 老系统没有这些属性，忽略 */ }
    }
}
