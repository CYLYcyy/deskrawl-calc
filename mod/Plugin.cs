using System;
using System.IO;
using System.Threading;
using BepInEx;
using BepInEx.Configuration;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using DeskrawlLab.App.Services;
using DeskrawlProbe.Core;
using UnityEngine;

namespace DeskrawlProbe
{
    [BepInPlugin(Guid, Name, Version)]
    public class Plugin : BasePlugin
    {
        public const string Guid = "deskrawl.probe";
        public const string Name = "Deskrawl Probe";
        public const string Version = ProbeHost.Version;

        private static ManualLogSource _log;
        private static bool _ready;
        private static string _outputDirectory;
        private static KeyCode _toggleKey = KeyCode.F8;
        private static volatile string _lastError;
        private static int _errorCount;
        private static int _exitHooked;
        private static ConfigFile _configFile;
        private static ConfigEntry<float> _panelPositionX;
        private static ConfigEntry<float> _panelPositionY;
        private static ConfigEntry<float> _entryPositionX;
        private static ConfigEntry<float> _entryPositionY;
        private static PanelRenderer _panelRenderer;
        private static EnginePanelController _enginePanel;
        private static float _lastGameTime;
        private static int _lastFrame;
        private static int _panelPaintLogged;

        internal static ArchiveSession ActiveSession => ProbeHost.ActiveSession;
        internal static bool Ready => _ready;

        public override void Load()
        {
            _log = Log;
            try
            {
                var outputEntry = Config.Bind("General", "OutputDirectory",
                    Path.Combine(Paths.ConfigPath, "DeskrawlProbe"),
                    "归档与 probe.log 的根目录；每个归档是其中一个子目录。");
                _outputDirectory = string.IsNullOrWhiteSpace(outputEntry.Value)
                    ? Path.Combine(Paths.ConfigPath, "DeskrawlProbe")
                    : outputEntry.Value.Trim();
                _outputDirectory = Path.GetFullPath(_outputDirectory);

                var keyEntry = Config.Bind("General", "ToggleKey", "F8",
                    "开始/封存归档的游戏内热键（UnityEngine.KeyCode 名称，默认 F8）。");
                if (!Enum.TryParse(keyEntry.Value?.Trim(), true, out KeyCode parsed) ||
                    !Enum.IsDefined(typeof(KeyCode), parsed) || parsed == KeyCode.None)
                {
                    _log.LogWarning("[DeskrawlProbe] invalid ToggleKey '" + keyEntry.Value + "', using F8");
                    parsed = KeyCode.F8;
                }
                _toggleKey = parsed;

                _configFile = Config;
                _panelPositionX = Config.Bind("Panel", "PositionX", -1f,
                    "Normalized left position (0..1) of the draggable panel; negative = default bottom-left.");
                _panelPositionY = Config.Bind("Panel", "PositionY", -1f,
                    "Normalized top position (0..1) of the draggable panel; negative = default bottom-left.");
                _entryPositionX = Config.Bind("Panel", "EntryPositionX", -1f,
                    "Normalized left position (0..1) of the independent floating probe button; negative = top-left.");
                _entryPositionY = Config.Bind("Panel", "EntryPositionY", -1f,
                    "Normalized top position (0..1) of the independent floating probe button; negative = top-left.");
                var nodeEntry = Config.Bind("Engine", "NodePath",
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
                    "Node.js 可执行文件路径。");
                var bridgeEntry = Config.Bind("Engine", "BridgeScript",
                    Path.Combine(Environment.GetEnvironmentVariable("DESKRAWL_REPO") ?? @"C:/Code/deskrawl-calc", "engine", "probe-bridge.mjs"),
                    "引擎只读视图桥接脚本（probe-bridge.mjs）的路径；插件不包含伤害公式。");
                _enginePanel = new EnginePanelController(_outputDirectory, nodeEntry.Value, bridgeEntry.Value, Toggle);
                _panelRenderer = new PanelRenderer(OnPanelPositionCommitted, OnEntryPositionCommitted, _enginePanel);
                _panelRenderer.RestorePosition(_panelPositionX.Value, _panelPositionY.Value);
                _panelRenderer.RestoreEntryPosition(_entryPositionX.Value, _entryPositionY.Value);
                _enginePanel.RefreshOverview();

                ProbeLog.Init(_outputDirectory, Log);
                ProbeHost.ErrorSink = NoteError;
                ProbeLog.Info("DeskrawlProbe " + Version + " loading; output=" + _outputDirectory +
                              "; toggle=" + _toggleKey);

                var nativeTrace = Config.Bind("Experimental", "NativeOperandTrace", false,
                    "实验性只读观测：开启后尝试在出手入口与 c.wc 返回处记录原始操作数到归档 sidecar；默认关闭。");
                if (nativeTrace.Value)
                {
                    NativeOperandTrace.Install(true, out var nativeError);
                    ProbeLog.Info("native observation requested; hooks=" + NativeOperandTrace.EngineHooks +
                                  "; error=" + (nativeError ?? "none"));
                }
                var damageOk = DamageRecorder.Install(out var damageError);
                var frameOk = FrameHost.Install();
                _ready = damageOk && frameOk;
                if (frameOk)
                {
                    // 面板只向引擎请求构筑视图，不再周期读取角色生命/法力或状态条。
                }
                if (!_ready)
                {
                    var reason = !damageOk ? "damage: " + damageError : "frame host: " + FrameHost.Error;
                    _lastError = reason;
                    ProbeLog.Error("plugin loaded NOT READY: " + reason);
                    _log.LogError("[DeskrawlProbe] NOT READY: " + reason + " (see probe.log)");
                }
                else
                {
                    ProbeLog.Info("plugin loaded; hook is warming until enemy class vtable is observed");
                    _log.LogInfo("[DeskrawlProbe] loaded. Press " + _toggleKey + " to start/stop recording.");
                }

                AppDomain.CurrentDomain.ProcessExit += (_, __) =>
                {
                    if (Interlocked.Exchange(ref _exitHooked, 1) != 0) return;
                    // ProcessExit 不在游戏主线程：只使用 Update 缓存的游戏时间，不在此处调用 Unity API。
                    StopRecordingAt("exit", Volatile.Read(ref _lastGameTime), Volatile.Read(ref _lastFrame));
                };
            }
            catch (Exception ex)
            {
                _ready = false;
                _lastError = "load: " + ex.Message;
                try { ProbeLog.Error("Plugin.Load failed: " + ex); } catch { }
                try { _log.LogError("[DeskrawlProbe] load failed: " + ex); } catch { }
            }
        }

        internal static void OnFrameUpdate()
        {
            // 缓存给非主线程的 ProcessExit 使用；后续的周期采样也从这里发起。
            Volatile.Write(ref _lastGameTime, Time.time);
            Volatile.Write(ref _lastFrame, Time.frameCount);
            _enginePanel?.MaybeAutoRefresh(Environment.TickCount64);
        }

        internal static void OnFrameGUI()
        {
            var ev = Event.current;
            if (ev == null) return;
            if (ev.type == EventType.KeyDown && ev.keyCode == _toggleKey)
            {
                ev.Use();
                Toggle();
            }
            var renderer = _panelRenderer;
            if (renderer == null) return;
            var phase = ActiveSession != null
                ? CapturePhase.Recording
                : !_ready ? CapturePhase.Unavailable : !DamageRecorder.Armed ? CapturePhase.Warming : CapturePhase.Off;
            renderer.Handle(phase, _toggleKey.ToString(), Environment.TickCount64);
            if (ev.type == EventType.Repaint && Interlocked.Exchange(ref _panelPaintLogged, 1) == 0)
                ProbeLog.Info("panel first Repaint completed; fill=Texture2D/GUIStyle background; font=default GUI skin");
        }

        private static void Toggle()
        {
            if (ActiveSession != null) StopRecording("manual_stop");
            else StartRecording();
        }

        private static void StartRecording()
        {
            if (!_ready)
            {
                NoteError("cannot record: plugin is not ready");
                return;
            }
            if (!DamageRecorder.Armed)
            {
                NoteError("cannot record yet: damage hook is warming");
                return;
            }
            try
            {
                var snapshot = MemoryReader.Read();
                DamageRecorder.OnSessionStarted();
                var session = ArchiveSession.Start(snapshot, _outputDirectory, Time.time, Time.frameCount);
                try { NativeOperandTrace.Start(session.DirectoryPath); }
                catch (Exception traceEx) { ProbeLog.Warn("native operand sidecar failed to start: " + traceEx.Message); }
                Interlocked.Exchange(ref _errorCount, 0);
                _lastError = null;
                ProbeHost.ActiveSession = session;
                ObservationRecorder.Start(session);
                ProbeLog.Info("recording started " + session.Id + "; hero=" + snapshot.Hero + "; level=" +
                              snapshot.Level + "; assembly=" + snapshot.GameAssemblySha256);
            }
            catch (Exception ex)
            {
                NoteError("cannot start archive: " + ex.GetType().Name + ": " + ex.Message);
                ProbeLog.Error("StartRecording failed: " + ex);
            }
        }

        private static void StopRecording(string reason)
        {
            StopRecordingAt(reason, Time.time, Time.frameCount);
        }

        private static void StopRecordingAt(string reason, float gameTime, int frame)
        {
            var session = ProbeHost.ActiveSession;
            ProbeHost.ActiveSession = null;
            if (session == null) return;
            try
            {
                try { ObservationRecorder.Stop(); } catch (Exception observationEx) { ProbeLog.Warn("observation recorder stop: " + observationEx.Message); }
                try { NativeOperandTrace.Stop(); } catch (Exception traceEx) { ProbeLog.Warn("native operand sidecar stop: " + traceEx.Message); }
                session.Stop(reason, gameTime, frame);
                ProbeLog.Info("archive sealed " + session.Id + ": reason=" + reason +
                              "; events=" + session.Writer.EventLines +
                              "; damage=" + session.DamageAccepted +
                              "; snapshots=" + session.Writer.SnapshotLines +
                              "; observations=" + session.Writer.ObservationLines +
                              "; dropped=" + session.Writer.Dropped +
                              "; writer_errors=" + session.Writer.Errors +
                              "; native_lines=" + NativeOperandTrace.Written +
                              "; native_dropped=" + NativeOperandTrace.Dropped +
                              "; native_errors=" + NativeOperandTrace.Errors);
            }
            catch (Exception ex)
            {
                ProbeLog.Error("StopRecording failed: " + ex);
                _lastError = "seal failed: " + ex.Message;
            }
        }

        internal static void NoteError(string message)
        {
            _lastError = message ?? "unknown error";
            var n = Interlocked.Increment(ref _errorCount);
            if (n == 1 || n % 50 == 0)
                ProbeLog.Warn("runtime error #" + n + ": " + message);
        }

        private static void OnPanelPositionCommitted(float normalizedX, float normalizedY)
        {
            if (_panelPositionX == null || _panelPositionY == null || _configFile == null)
                throw new InvalidOperationException("panel position config is not initialized");
            _panelPositionX.Value = normalizedX;
            _panelPositionY.Value = normalizedY;
            _configFile.Save();
            ProbeLog.Info("panel position saved: x=" + normalizedX.ToString("0.####", System.Globalization.CultureInfo.InvariantCulture) +
                          "; y=" + normalizedY.ToString("0.####", System.Globalization.CultureInfo.InvariantCulture));
        }

        private static void OnEntryPositionCommitted(float normalizedX, float normalizedY)
        {
            if (_entryPositionX == null || _entryPositionY == null || _configFile == null)
                throw new InvalidOperationException("entry position config is not initialized");
            _entryPositionX.Value = normalizedX;
            _entryPositionY.Value = normalizedY;
            _configFile.Save();
            ProbeLog.Info("entry position saved: x=" + normalizedX.ToString("0.####", System.Globalization.CultureInfo.InvariantCulture) +
                          "; y=" + normalizedY.ToString("0.####", System.Globalization.CultureInfo.InvariantCulture));
        }
    }
}
