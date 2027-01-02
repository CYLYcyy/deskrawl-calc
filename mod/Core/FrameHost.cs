using System;
using System.Runtime.InteropServices;
using UnityEngine;

namespace DeskrawlProbe.Core
{
    /// <summary>
    /// 借用一个游戏自带的 GUIControls 实例取得每帧 Update/OnGUI，不自行注入 MonoBehaviour。
    /// 宿主挂载方式来自 DeskrawlQoL（MIT）；本类只驱动 DeskrawlProbe。
    /// </summary>
    internal static class FrameHost
    {
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate void VoidFn(IntPtr self, IntPtr mi);

        private static VoidFn _origCursorUpdate, _origGameUpdate, _origHostAwake, _origHostUpdate, _origHostOnGUI;
        private static IntPtr _host;
        private static bool _creating, _hostAttempted;

        public static bool Installed { get; private set; }
        public static string Error { get; private set; }

        public static bool Install()
        {
            try
            {
                _origHostAwake = Il2CppHooks.HookMethodInfo<VoidFn>(Method(typeof(GUIControls), "Awake"), HostAwake);
                _origHostUpdate = Il2CppHooks.HookMethodInfo<VoidFn>(Method(typeof(GUIControls), "Update"), HostUpdate);
                _origHostOnGUI = Il2CppHooks.HookMethodInfo<VoidFn>(Method(typeof(GUIControls), "OnGUI"), HostOnGUI);
                _origCursorUpdate = Il2CppHooks.HookMethodInfo<VoidFn>(Method(typeof(CursorManager), "Update"), CursorUpdate);
                _origGameUpdate = Il2CppHooks.HookMethodInfo<VoidFn>(Method(typeof(GameManager), "Update"), GameUpdate);
                // 面板点击需要先让透明窗口接收鼠标事件；它在独立 try/catch 中失败不会阻断伤害采集与帧宿主。
                ClickThrough.Install();
                Installed = true;
                return true;
            }
            catch (Exception ex)
            {
                Error = ex.GetType().Name + ": " + ex.Message;
                ProbeLog.Error("FrameHost install failed: " + ex);
                Installed = false;
                return false;
            }
        }

        private static System.Reflection.MethodInfo Method(Type type, string name)
        {
            var method = type.GetMethod(name, System.Reflection.BindingFlags.Instance |
                                             System.Reflection.BindingFlags.Public |
                                             System.Reflection.BindingFlags.NonPublic);
            return method ?? throw new MissingMethodException(type.FullName, name);
        }

        private static void EnsureHost()
        {
            if (_hostAttempted) return;
            _hostAttempted = true;
            try
            {
                var go = new GameObject("DeskrawlProbe");
                UnityEngine.Object.DontDestroyOnLoad(go);
                go.hideFlags = HideFlags.HideAndDontSave;
                _creating = true;
                try { _host = go.AddComponent<GUIControls>().Pointer; }
                finally { _creating = false; }
                ProbeLog.Info("frame host created");
            }
            catch (Exception ex)
            {
                Error = "host creation: " + ex.Message;
                ProbeLog.Error("FrameHost creation failed: " + ex);
            }
        }

        private static void CursorUpdate(IntPtr self, IntPtr mi)
        {
            _origCursorUpdate(self, mi);
            EnsureHost();
        }

        private static void GameUpdate(IntPtr self, IntPtr mi)
        {
            _origGameUpdate(self, mi);
            EnsureHost();
        }

        private static void HostAwake(IntPtr self, IntPtr mi)
        {
            if (_creating || self == _host) return;
            _origHostAwake(self, mi);
        }

        private static void HostUpdate(IntPtr self, IntPtr mi)
        {
            if (self != _host) { _origHostUpdate(self, mi); return; }
            try { Plugin.OnFrameUpdate(); }
            catch (Exception ex) { Plugin.NoteError("frame update: " + ex); }
        }

        private static void HostOnGUI(IntPtr self, IntPtr mi)
        {
            if (self != _host) { _origHostOnGUI(self, mi); return; }
            try { Plugin.OnFrameGUI(); }
            catch (Exception ex) { Plugin.NoteError("frame GUI: " + ex); }
            try
            {
                if (Event.current != null && Event.current.type == EventType.Repaint) ClickThrough.EndRepaint();
            }
            catch (Exception ex) { ProbeLog.Error("click-through repaint end failed: " + ex.Message); }
        }
    }
}
