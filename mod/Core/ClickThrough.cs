using System;
using System.Collections.Generic;
using System.Reflection;
using System.Runtime.InteropServices;
using UnityEngine;

namespace DeskrawlProbe.Core
{
    /// <summary>
    /// 游戏窗口是透明桌面窗口，鼠标不在游戏 UI 上时由 TransparentWindow 设置为响应穿透点击。
    /// 本插件的 IMGUI 面板不在游戏的 UI 检测内，所以由插件登记面板区域：
    /// 鼠标在面板上或正在拖动时，让窗口接收鼠标事件，避免穿透后收不到 MouseDrag/MouseUp。
    /// 窗口与射线器的适配思路来自 DeskrawlQoL（MIT）；这里使用当前目标构建的字段。
    /// </summary>
    internal static unsafe class ClickThrough
    {
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate void VoidFn(IntPtr self, IntPtr mi);

        private const int GwlExStyle = -20;
        private const uint WsExTransparent = 0x20u;
        private const int ExpectedOverUiOffset = 0x78;
        private const int ExpectedHwndOffset = 0x20;
        private const int ExpectedClickThroughOffset = 0x28;

        private static List<Rect> _building = new List<Rect>();
        private static List<Rect> _active = new List<Rect>();
        private static VoidFn _origRaycasterUpdate;
        private static VoidFn _origWindowUpdate;
        private static int _overUiOffset;
        private static int _hwndOffset;
        private static int _clickThroughOffset;
        private static bool _overPanel;
        private static bool _faulted;

        public static bool Installed { get; private set; }
        public static string Error { get; private set; }

        public static bool Install()
        {
            try
            {
                // 当前构建字段见 truth/memory-map.json 对应 dump：MouseRaycaster.<paj>k__BackingField、
                // TransparentWindow.psb（HWND）、psc（游戏自己的 click-through 状态）。
                _overUiOffset = Il2CppHooks.FieldOffset<MouseRaycaster>("<paj>k__BackingField", ExpectedOverUiOffset);
                _hwndOffset = Il2CppHooks.FieldOffset<TransparentWindow>("psb", ExpectedHwndOffset);
                _clickThroughOffset = Il2CppHooks.FieldOffset<TransparentWindow>("psc", ExpectedClickThroughOffset);
                if (_overUiOffset != ExpectedOverUiOffset || _hwndOffset != ExpectedHwndOffset ||
                    _clickThroughOffset != ExpectedClickThroughOffset)
                    throw new InvalidOperationException("透明窗口字段偏移不匹配: overUi=0x" + _overUiOffset.ToString("X") +
                                                        ", hwnd=0x" + _hwndOffset.ToString("X") +
                                                        ", clickThrough=0x" + _clickThroughOffset.ToString("X"));

                _origRaycasterUpdate = Il2CppHooks.HookMethodInfo<VoidFn>(Method(typeof(MouseRaycaster), "Update"),
                    RaycasterUpdate);
                _origWindowUpdate = Il2CppHooks.HookMethodInfo<VoidFn>(Method(typeof(TransparentWindow), "Update"),
                    WindowUpdate);
                Installed = true;
                ProbeLog.Info("click-through hooks installed; overUi=0x" + _overUiOffset.ToString("X") +
                              ", hwnd=0x" + _hwndOffset.ToString("X") + ", clickThrough=0x" +
                              _clickThroughOffset.ToString("X"));
                return true;
            }
            catch (Exception ex)
            {
                Error = ex.GetType().Name + ": " + ex.Message;
                ProbeLog.Error("click-through install failed: " + ex);
                Installed = false;
                return false;
            }
        }

        private static MethodInfo Method(Type type, string name)
        {
            var method = type.GetMethod(name, BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic);
            return method ?? throw new MissingMethodException(type.FullName, name);
        }

        /// <summary>在 Repaint 时登记一个 GUI 坐标矩形，下一帧起在鼠标位于其中时保持窗口可点击。</summary>
        public static void Block(Rect rect)
        {
            if (!Installed) return;
            try
            {
                var current = Event.current;
                if (current != null && current.type == EventType.Repaint) _building.Add(rect);
            }
            catch (Exception ex) { ReportFault("block", ex); }
        }

        /// <summary>一次 Repaint 的全部功能绘制完成后切换为本帧的生效区域。</summary>
        public static void EndRepaint()
        {
            // 两个列表都只在游戏主线程使用；交换引用避免每帧复制矩形列表。
            var builtThisFrame = _building;
            _building = _active;
            _building.Clear();
            _active = builtThisFrame;
        }

        private static void RaycasterUpdate(IntPtr self, IntPtr mi)
        {
            _origRaycasterUpdate(self, mi);
            try
            {
                if (_overPanel) *((byte*)self + _overUiOffset) = 1;
            }
            catch (Exception ex) { ReportFault("raycaster", ex); }
        }

        private static void WindowUpdate(IntPtr self, IntPtr mi)
        {
            _origWindowUpdate(self, mi);
            try
            {
                var hwnd = *(IntPtr*)((byte*)self + _hwndOffset);
                _overPanel = hwnd != IntPtr.Zero && _active.Count > 0 && CursorOverPanel(hwnd, out _);
                if (!_overPanel) return;

                var style = GetWindowLong(hwnd, GwlExStyle);
                if ((style & WsExTransparent) != 0)
                {
                    SetWindowLong(hwnd, GwlExStyle, style & ~WsExTransparent);
                    // 同步游戏自己的状态，这样鼠标离开面板后它才能恢复穿透。
                    *((byte*)self + _clickThroughOffset) = 0;
                }
            }
            catch (Exception ex) { ReportFault("window", ex); }
        }

        private static bool CursorOverPanel(IntPtr hwnd, out Vector2 cursor)
        {
            cursor = default;
            if (!GetCursorPos(out var point) || !ScreenToClient(hwnd, ref point)) return false;
            cursor = new Vector2(point.X, point.Y);
            foreach (var rect in _active)
                if (rect.Contains(cursor)) return true;
            return false;
        }

        private static void ReportFault(string stage, Exception ex)
        {
            if (_faulted) return;
            _faulted = true;
            _active.Clear();
            _building.Clear();
            _overPanel = false;
            ProbeLog.Error("click-through " + stage + " failed: " + ex.GetType().Name + ": " + ex.Message);
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct Point
        {
            public int X;
            public int Y;
        }

        [DllImport("user32.dll")]
        private static extern bool GetCursorPos(out Point point);

        [DllImport("user32.dll")]
        private static extern bool ScreenToClient(IntPtr hwnd, ref Point point);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
        private static extern uint GetWindowLong(IntPtr hwnd, int index);

        [DllImport("user32.dll", EntryPoint = "SetWindowLongW")]
        private static extern int SetWindowLong(IntPtr hwnd, int index, uint value);
    }
}
