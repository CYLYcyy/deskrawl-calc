using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using BepInEx.Unity.IL2CPP.Hook;
using Il2CppInterop.Common;
using Il2CppInterop.Runtime.Runtime;

namespace DeskrawlProbe.Core
{
    /// <summary>
    /// Experimental, opt-in read-only observation of two native entries on the first-hit
    /// path. It never supplies substitute behavior: every hook calls the original exactly
    /// once and only copies numeric inputs/outputs into an asynchronous sidecar queue.
    /// </summary>
    internal static unsafe class NativeOperandTrace
    {
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate void WlFn(IntPtr self, IntPtr ctx, IntPtr methodInfo);

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate double VnFn(IntPtr self, double input, IntPtr target, byte canCrit,
            byte isDirect, byte* critOut, IntPtr methodInfo);

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate double VmFn(IntPtr self, int damageType, IntPtr methodInfo);

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate long BovFn(IntPtr self, long baseDamage, float scaling, IntPtr methodInfo);

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate double GcrFn(IntPtr self, IntPtr ctx, IntPtr target, IntPtr methodInfo);

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate double BpvFn(IntPtr self, IntPtr target, IntPtr ability, int damageType, IntPtr methodInfo);

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate double BpyFn(IntPtr self, IntPtr ability, IntPtr methodInfo);

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate float BpzFn(IntPtr self, IntPtr ability, IntPtr methodInfo);

        private const int QueueLimit = 131072;
        private static readonly object InstallGate = new object();
        private static readonly List<object> Roots = new List<object>();
        private static readonly ConcurrentQueue<string> Queue = new ConcurrentQueue<string>();
        private static readonly AutoResetEvent Wake = new AutoResetEvent(false);
        private static WlFn _origWl;
        private static VnFn _origVn;
        private static VmFn _origVm;
        private static BovFn _origBov;
        private static GcrFn _origGcr;
        private static BpvFn _origCharacterBpv;
        private static BpvFn _origPlayerBpv;
        private static BpyFn _origBpy;
        private static BpzFn _origPlayerBpz;
        private static Thread _writer;
        private static string _path;
        private static int _running;
        private static int _stopping;
        private static long _nextSeq;
        private static long _written;
        private static long _dropped;
        private static int _errors;
        private static string _lastError;
        [ThreadStatic] private static long _currentWlSeq;
        internal static long CurrentWlSeq => _currentWlSeq;

        internal static bool Enabled { get; private set; }
        internal static bool Installed => EngineHooks > 0;
        internal static int EngineHooks => (_origWl != null ? 1 : 0) + (_origVn != null ? 1 : 0) +
            (_origVm != null ? 1 : 0) + (_origBov != null ? 1 : 0) + (_origGcr != null ? 1 : 0) +
            (_origCharacterBpv != null ? 1 : 0) + (_origPlayerBpv != null ? 1 : 0) +
            (_origBpy != null ? 1 : 0) + (_origPlayerBpz != null ? 1 : 0);
        internal static long Written => Interlocked.Read(ref _written);
        internal static long Dropped => Interlocked.Read(ref _dropped);
        internal static int Errors => Volatile.Read(ref _errors);
        internal static string LastError => Volatile.Read(ref _lastError);
        internal static string CurrentPath => Volatile.Read(ref _path);

        internal static bool Install(bool enabled, out string error)
        {
            lock (InstallGate)
            {
                error = null;
                Enabled = enabled;
                if (!enabled) return true;
                if (Roots.Count != 0)
                {
                    error = "native observation was already installed; restart the game to re-arm it";
                    return false;
                }
                if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows) || !Environment.Is64BitProcess)
                {
                    error = "native observation requires Windows x64";
                    return false;
                }
                try
                {
                    const BindingFlags all = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
                    var wl = typeof(DamageEffect).GetMethod("xa", all, null, new[] { typeof(c) }, null);
                    var vn = typeof(c).GetMethod("wc", all, null,
                        new[] { typeof(double), typeof(Character), typeof(bool), typeof(bool), typeof(bool).MakeByRefType() }, null);
                    var notes = new List<string>();
                    if (wl != null)
                    {
                        var hook = new WlFn(HookWl);
                        if (TryDirect(wl, hook, out WlFn tramp, out string why))
                        {
                            _origWl = tramp;
                            ProbeLog.Info("native observation armed: xa entry (read-only)");
                        }
                        else notes.Add("xa: " + why);
                    }
                    else notes.Add("xa: generated method not found");
                    if (vn != null)
                    {
                        var hook = new VnFn(HookVn);
                        if (TryDirect(vn, hook, out VnFn tramp, out string why))
                        {
                            _origVn = tramp;
                            ProbeLog.Info("native observation armed: c.wc return (read-only)");
                        }
                        else notes.Add("wc: " + why);
                    }
                    else notes.Add("wc: generated method not found");
                    ArmVm(vn == null ? null : typeof(c).GetMethod("wb", all, null, new[] { typeof(DamageType) }, null), notes);
                    ArmBov(typeof(Player).GetMethod("bpl", all, null, new[] { typeof(long), typeof(float) }, null), notes);
                    ArmGcr(typeof(Player).GetMethod("ggv", all, null, new[] { typeof(c), typeof(Character) }, null), notes);
                    ArmBpv(typeof(Character).GetMethod("bqk", all, null, new[] { typeof(Character), typeof(AbilityData), typeof(DamageType) }, null),
                        new BpvFn(HookCharacterBpv), out _origCharacterBpv, "Character.bqk", notes);
                    ArmBpv(typeof(Player).GetMethod("bqk", all, null, new[] { typeof(Character), typeof(AbilityData), typeof(DamageType) }, null),
                        new BpvFn(HookPlayerBpv), out _origPlayerBpv, "Player.bqk", notes);
                    ArmBpy(typeof(Character).GetMethod("bqn", all, null, new[] { typeof(AbilityData) }, null), notes);
                    ArmBpz(typeof(Player).GetMethod("bqo", all, null, new[] { typeof(AbilityData) }, null), notes);
                    if (notes.Count != 0)
                    {
                        error = string.Join("; ", notes);
                        ProbeLog.Warn("native observation partially or wholly unavailable: " + error);
                    }
                    return Installed;
                }
                catch (Exception ex)
                {
                    error = ex.GetType().Name + ": " + ex.Message;
                    ProbeLog.Warn("native observation install failed: " + error);
                    return false;
                }
            }
        }

        private static void ArmVm(MethodInfo method, List<string> notes)
        {
            if (method == null) { notes.Add("wb: generated method not found"); return; }
            if (TryDirect(method, new VmFn(HookVm), out VmFn tramp, out string why)) { _origVm = tramp; ProbeLog.Info("native observation armed: c.wb return (read-only)"); }
            else notes.Add("wb: " + why);
        }

        private static void ArmBov(MethodInfo method, List<string> notes)
        {
            if (method == null) { notes.Add("bpl: generated method not found"); return; }
            if (TryDirect(method, new BovFn(HookBov), out BovFn tramp, out string why)) { _origBov = tramp; ProbeLog.Info("native observation armed: Player.bpl return (read-only)"); }
            else notes.Add("bpl: " + why);
        }

        private static void ArmGcr(MethodInfo method, List<string> notes)
        {
            if (method == null) { notes.Add("ggv: generated method not found"); return; }
            if (TryDirect(method, new GcrFn(HookGcr), out GcrFn tramp, out string why)) { _origGcr = tramp; ProbeLog.Info("native observation armed: Player.ggv return (read-only)"); }
            else notes.Add("ggv: " + why);
        }

        private static void ArmBpv(MethodInfo method, BpvFn hook, out BpvFn original, string label, List<string> notes)
        {
            original = null;
            if (method == null) { notes.Add(label + ": generated method not found"); return; }
            if (TryDirect(method, hook, out BpvFn tramp, out string why)) { original = tramp; ProbeLog.Info("native observation armed: " + label + " return (read-only)"); }
            else notes.Add(label + ": " + why);
        }

        private static void ArmBpy(MethodInfo method, List<string> notes)
        {
            if (method == null) { notes.Add("bqn: generated method not found"); return; }
            if (TryDirect(method, new BpyFn(HookBpy), out BpyFn tramp, out string why)) { _origBpy = tramp; ProbeLog.Info("native observation armed: Character.bqn return (read-only)"); }
            else notes.Add("bqn: " + why);
        }

        private static void ArmBpz(MethodInfo method, List<string> notes)
        {
            if (method == null) { notes.Add("bqo: generated method not found"); return; }
            if (TryDirect(method, new BpzFn(HookBpz), out BpzFn tramp, out string why)) { _origPlayerBpz = tramp; ProbeLog.Info("native observation armed: Player.bqo return (read-only)"); }
            else notes.Add("bqo: " + why);
        }

        private static bool TryDirect<T>(MethodInfo method, T hook, out T original, out string error) where T : Delegate
        {
            original = null;
            error = null;
            INativeDetour detour = null;
            try
            {
                var field = Il2CppInteropUtils.GetIl2CppMethodInfoPointerFieldForGeneratedMethod(method);
                if (field == null) { error = "no generated MethodInfo pointer field"; return false; }
                var mi = (IntPtr)field.GetValue(null);
                if (mi == IntPtr.Zero) { error = "null MethodInfo pointer"; return false; }
                var target = UnityVersionHandler.Wrap((Il2CppMethodInfo*)mi).MethodPointer;
                if (target == IntPtr.Zero) { error = "null native method pointer"; return false; }
                detour = INativeDetour.Create(target, hook);
                if (detour == null) { error = "detour creation returned null"; return false; }
                T tramp;
                try { tramp = detour.GenerateTrampoline<T>(); }
                catch (Exception ex)
                {
                    SafeDispose(detour);
                    error = "trampoline failed: " + ex.GetType().Name + ": " + ex.Message;
                    return false;
                }
                if (detour.TrampolinePtr == IntPtr.Zero || tramp == null)
                {
                    SafeDispose(detour);
                    error = "detour prepare failed; trampoline is null";
                    return false;
                }
                // Pin before applying: a patched entry must never observe a null original.
                Roots.Add(hook); Roots.Add(tramp); Roots.Add(detour);
                detour.Apply();
                original = tramp;
                return true;
            }
            catch (Exception ex)
            {
                SafeDispose(detour);
                error = ex.GetType().Name + ": " + ex.Message;
                return false;
            }
        }

        private static void SafeDispose(INativeDetour detour)
        {
            if (detour == null) return;
            try { detour.Dispose(); } catch { }
        }

        internal static void Start(string archiveDirectory)
        {
            if (!Installed) return;
            Stop();
            if (string.IsNullOrEmpty(archiveDirectory))
            {
                NoteWriterError("archive directory is empty");
                return;
            }
            try
            {
                Volatile.Write(ref _path, Path.Combine(archiveDirectory, "native-operands.jsonl"));
                Interlocked.Exchange(ref _written, 0);
                Interlocked.Exchange(ref _dropped, 0);
                Volatile.Write(ref _lastError, null);
                while (Queue.TryDequeue(out _)) { }
                Interlocked.Exchange(ref _stopping, 0);
                Volatile.Write(ref _running, 1);
                Wake.Reset();
                _writer = new Thread(WriterLoop) { IsBackground = true, Name = "DeskrawlProbe native operand writer" };
                _writer.Start();
                ProbeLog.Info("native operand sidecar: " + CurrentPath + "; format=" + NativeOperandRecord.Format);
            }
            catch (Exception ex)
            {
                Volatile.Write(ref _running, 0);
                NoteWriterError("start: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        internal static void Stop()
        {
            Volatile.Write(ref _running, 0);
            Interlocked.Exchange(ref _stopping, 1);
            Wake.Set();
            var writer = _writer;
            if (writer != null && writer.IsAlive) writer.Join(2500);
            _writer = null;
        }

        private static void WriterLoop()
        {
            StreamWriter sw = null;
            try
            {
                var fs = new FileStream(CurrentPath, FileMode.Create, FileAccess.Write, FileShare.Read);
                sw = new StreamWriter(fs, new UTF8Encoding(false), 16384);
                while (true)
                {
                    while (Queue.TryDequeue(out var line))
                    {
                        sw.WriteLine(line);
                        Interlocked.Increment(ref _written);
                    }
                    if (Volatile.Read(ref _stopping) == 1 && Queue.IsEmpty) break;
                    Wake.WaitOne(25);
                }
            }
            catch (Exception ex) { NoteWriterError("writer: " + ex.GetType().Name + ": " + ex.Message); }
            finally
            {
                try { if (sw != null) { sw.Flush(); sw.Dispose(); } } catch { }
            }
        }

        private static void NoteWriterError(string message)
        {
            Interlocked.Increment(ref _errors);
            Volatile.Write(ref _lastError, message ?? "unknown");
        }

        private static void Enqueue(string line)
        {
            if (Queue.Count >= QueueLimit)
            {
                Interlocked.Increment(ref _dropped);
                return;
            }
            Queue.Enqueue(line);
            Wake.Set();
        }

        private static void HookWl(IntPtr self, IntPtr ctx, IntPtr methodInfo)
        {
            long seq = 0;
            if (Volatile.Read(ref _running) == 1 && self != IntPtr.Zero && ctx != IntPtr.Zero)
            {
                try
                {
                    seq = Interlocked.Increment(ref _nextSeq);
                    _currentWlSeq = seq;
                    var scale = new byte[40];
                    Marshal.Copy(IntPtr.Add(self, 0x38), scale, 0, scale.Length);
                    var line = NativeOperandRecord.WlEnter(seq, Stopwatch.GetTimestamp(), Environment.CurrentManagedThreadId,
                        self.ToInt64(), ctx.ToInt64(), Marshal.ReadInt64(self, 0x30), BitConverter.ToString(scale).Replace("-", "").ToLowerInvariant(),
                        Marshal.ReadByte(self, 0x60), Marshal.ReadByte(self, 0x61), Marshal.ReadByte(self, 0x62),
                        Marshal.ReadInt32(self, 0x64), ReadF32(self, 0x68), ReadF32(self, 0x6C),
                        ReadPtr(ctx, 0x10), ReadPtr(ctx, 0x58), ReadPtr(ctx, 0x60), ReadPtr(ctx, 0x68),
                        ReadPtr(ctx, 0x18), ReadPtr(ctx, 0x20), Marshal.ReadByte(ctx, 0x89), ReadF32(ctx, 0x8C),
                        Marshal.ReadInt64(ctx, 0x90), ReadF32(ctx, 0xA0), ReadF32(ctx, 0xA4), ReadF32(ctx, 0xA8),
                        ReadF32(ctx, 0xAC), ReadF32(ctx, 0xC0), ReadF32(ctx, 0xC4), Marshal.ReadInt64(ctx, 0xC8));
                    Enqueue(line);
                    try { ObservationRecorder.CaptureWl(seq, self, ctx); }
                    catch { /* contract observations are additive evidence; native trace must keep working */ }
                }
                catch { /* observation must never alter or abort the original call */ }
            }
            try { _origWl(self, ctx, methodInfo); }
            finally
            {
                if (seq != 0)
                {
                    try { ObservationRecorder.EndWl(seq); } catch { }
                    _currentWlSeq = 0;
                }
            }
        }

        private static double HookVn(IntPtr self, double input, IntPtr target, byte canCrit,
            byte isDirect, byte* critOut, IntPtr methodInfo)
        {
            var result = _origVn(self, input, target, canCrit, isDirect, critOut, methodInfo);
            if (Volatile.Read(ref _running) == 1 && critOut != null)
            {
                try
                {
                    var line = NativeOperandRecord.VnReturn(Interlocked.Increment(ref _nextSeq), Stopwatch.GetTimestamp(),
                        Environment.CurrentManagedThreadId, _currentWlSeq, self.ToInt64(), target.ToInt64(), input,
                        canCrit, isDirect, *critOut, result);
                    Enqueue(line);
                }
                catch { /* observation only */ }
            }
            return result;
        }

        private static double HookVm(IntPtr self, int damageType, IntPtr methodInfo)
        {
            var result = _origVm(self, damageType, methodInfo);
            if (Volatile.Read(ref _running) == 1)
            {
                try
                {
                    Enqueue(NativeOperandRecord.VmReturn(Interlocked.Increment(ref _nextSeq), Stopwatch.GetTimestamp(),
                        Environment.CurrentManagedThreadId, _currentWlSeq, self.ToInt64(), damageType, result));
                }
                catch { }
            }
            return result;
        }

        private static long HookBov(IntPtr self, long baseDamage, float scaling, IntPtr methodInfo)
        {
            if (Volatile.Read(ref _running) == 1)
            {
                try { ObservationRecorder.NoteBov(_currentWlSeq, baseDamage, scaling); } catch { }
            }
            var result = _origBov(self, baseDamage, scaling, methodInfo);
            if (Volatile.Read(ref _running) == 1)
            {
                try
                {
                    Enqueue(NativeOperandRecord.BovReturn(Interlocked.Increment(ref _nextSeq), Stopwatch.GetTimestamp(),
                        Environment.CurrentManagedThreadId, _currentWlSeq, self.ToInt64(), baseDamage, scaling, result));
                }
                catch { }
            }
            return result;
        }

        private static double HookGcr(IntPtr self, IntPtr ctx, IntPtr target, IntPtr methodInfo)
        {
            var result = _origGcr(self, ctx, target, methodInfo);
            if (Volatile.Read(ref _running) == 1)
            {
                try
                {
                    Enqueue(NativeOperandRecord.GcrReturn(Interlocked.Increment(ref _nextSeq), Stopwatch.GetTimestamp(),
                        Environment.CurrentManagedThreadId, _currentWlSeq, self.ToInt64(), ctx.ToInt64(), target.ToInt64(), result));
                }
                catch { }
            }
            return result;
        }

        private static double HookCharacterBpv(IntPtr self, IntPtr target, IntPtr ability, int damageType, IntPtr methodInfo)
        {
            var result = _origCharacterBpv(self, target, ability, damageType, methodInfo);
            ObserveBpv("character_bpv_return", self, target, ability, damageType, result);
            return result;
        }

        private static double HookPlayerBpv(IntPtr self, IntPtr target, IntPtr ability, int damageType, IntPtr methodInfo)
        {
            var result = _origPlayerBpv(self, target, ability, damageType, methodInfo);
            ObserveBpv("player_bpv_return", self, target, ability, damageType, result);
            return result;
        }

        private static void ObserveBpv(string kind, IntPtr self, IntPtr target, IntPtr ability, int damageType, double result)
        {
            if (Volatile.Read(ref _running) != 1) return;
            try
            {
                Enqueue(NativeOperandRecord.BpvReturn(kind, Interlocked.Increment(ref _nextSeq), Stopwatch.GetTimestamp(),
                    Environment.CurrentManagedThreadId, _currentWlSeq, self.ToInt64(), target.ToInt64(), ability.ToInt64(), damageType, result));
            }
            catch { }
        }

        private static double HookBpy(IntPtr self, IntPtr ability, IntPtr methodInfo)
        {
            var result = _origBpy(self, ability, methodInfo);
            if (Volatile.Read(ref _running) == 1)
            {
                try
                {
                    Enqueue(NativeOperandRecord.BpyReturn(Interlocked.Increment(ref _nextSeq), Stopwatch.GetTimestamp(),
                        Environment.CurrentManagedThreadId, _currentWlSeq, self.ToInt64(), ability.ToInt64(), result));
                }
                catch { }
            }
            return result;
        }

        private static float HookBpz(IntPtr self, IntPtr ability, IntPtr methodInfo)
        {
            var result = _origPlayerBpz(self, ability, methodInfo);
            if (Volatile.Read(ref _running) == 1)
            {
                try
                {
                    var line = NativeOperandRecord.BpyReturn(Interlocked.Increment(ref _nextSeq), Stopwatch.GetTimestamp(),
                        Environment.CurrentManagedThreadId, _currentWlSeq, self.ToInt64(), ability.ToInt64(), result);
                    Enqueue(line.Replace("\"kind\":\"bpy_return\"", "\"kind\":\"player_bpz_return\""));
                }
                catch { }
            }
            return result;
        }

        private static long ReadPtr(IntPtr value, int offset) => Marshal.ReadInt64(value, offset);
        private static float ReadF32(IntPtr value, int offset) => BitConverter.Int32BitsToSingle(Marshal.ReadInt32(value, offset));
    }
}
