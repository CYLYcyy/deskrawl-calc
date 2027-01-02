using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using Il2CppInterop.Common;
using Il2CppInterop.Runtime;
using Il2CppInterop.Runtime.Injection;
using UnityEngine;

namespace DeskrawlProbe.Core
{
    /// <summary>基于 Il2CppInterop 的原生方法钩子。签名发现与虚拟槽替换思路来自 DeskrawlQoL（MIT）。</summary>
    internal static class Il2CppHooks
    {
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        internal delegate void VoidFn(IntPtr self, IntPtr methodInfo);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool VirtualProtect(IntPtr address, UIntPtr size, uint newProtect, out uint oldProtect);

        private static readonly List<Delegate> KeepAlive = new List<Delegate>();
        private static readonly object KeepGate = new object();

        public static int PatchedCount;

        public static IntPtr ClassOf<T>() => Il2CppClassPointerStore<T>.NativeClassPtr;

        public static bool IsA(IntPtr obj, IntPtr klass)
            => obj != IntPtr.Zero && klass != IntPtr.Zero
               && IL2CPP.il2cpp_class_is_subclass_of(IL2CPP.il2cpp_object_get_class(obj), klass, false);

        public static string ClassName(IntPtr obj)
        {
            if (obj == IntPtr.Zero) return null;
            try
            {
                var klass = IL2CPP.il2cpp_object_get_class(obj);
                return klass == IntPtr.Zero ? null : Marshal.PtrToStringAnsi(IL2CPP.il2cpp_class_get_name(klass));
            }
            catch { return null; }
        }

        public static int FieldOffset<T>(string fieldName, int fallback)
        {
            try
            {
                var klass = ClassOf<T>();
                if (klass == IntPtr.Zero) return fallback;
                var field = IL2CPP.il2cpp_class_get_field_from_name(klass, fieldName);
                return field == IntPtr.Zero ? fallback : unchecked((int)IL2CPP.il2cpp_field_get_offset(field));
            }
            catch { return fallback; }
        }

        public static string ObjName(IntPtr obj)
        {
            if (obj == IntPtr.Zero) return null;
            try
            {
                var name = new UnityEngine.Object(obj).name;
                if (string.IsNullOrEmpty(name)) return null;
                return name.Replace("(Clone)", "").Trim();
            }
            catch { return null; }
        }

        public static MethodInfo FindBySignature(Type owner, Type returnType, params Type[] args)
        {
            var candidates = owner.GetMethods(BindingFlags.Instance | BindingFlags.Public |
                                               BindingFlags.NonPublic | BindingFlags.DeclaredOnly)
                .Where(m =>
                {
                    if (m.ReturnType != returnType) return false;
                    var ps = m.GetParameters();
                    if (ps.Length != args.Length) return false;
                    for (var i = 0; i < args.Length; i++)
                        if (ps[i].ParameterType != args[i]) return false;
                    return true;
                }).ToList();
            if (candidates.Count == 0) return null;
            if (candidates.Count > 1)
                ProbeLog.Warn("signature for " + owner.Name + " matched " + candidates.Count + " methods; choosing " +
                              candidates[0].Name);
            return candidates[0];
        }

        private static IntPtr MethodInfoPtr(MethodInfo method)
        {
            var field = Il2CppInteropUtils.GetIl2CppMethodInfoPointerFieldForGeneratedMethod(method);
            if (field == null) throw new MissingFieldException(method.DeclaringType?.FullName, method.Name);
            return (IntPtr)field.GetValue(null);
        }

        private static unsafe IntPtr* Slots(MethodInfo method)
        {
            var mi = MethodInfoPtr(method);
            if (mi == IntPtr.Zero) throw new InvalidOperationException("null MethodInfo pointer: " + method.Name);
            var p = (IntPtr*)mi;
            if (p[0] == IntPtr.Zero) throw new InvalidOperationException("method not resolved: " + method.Name);
            return p;
        }

        private static unsafe void WriteSlot(IntPtr* slot, IntPtr value)
        {
            if (!VirtualProtect((IntPtr)slot, (UIntPtr)IntPtr.Size, 0x04, out var old))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            try { *slot = value; }
            finally { VirtualProtect((IntPtr)slot, (UIntPtr)IntPtr.Size, old, out _); }
        }

        public static unsafe T HookMethodInfo<T>(MethodInfo method, T hook) where T : Delegate
        {
            if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
                throw new PlatformNotSupportedException("native hooks require Windows");
            var slots = Slots(method);
            var orig = slots[0];
            var hookPtr = Marshal.GetFunctionPointerForDelegate(hook);
            lock (KeepGate) KeepAlive.Add(hook);
            WriteSlot(slots, hookPtr);
            if (slots[1] == orig) WriteSlot(slots + 1, hookPtr);
            ProbeLog.Info("hooked method " + method.DeclaringType?.Name + "." + method.Name);
            return Marshal.GetDelegateForFunctionPointer<T>(orig);
        }

        public static unsafe T HookVirtual<T>(MethodInfo method, T hook) where T : Delegate
        {
            if (method == null) throw new ArgumentNullException(nameof(method));
            if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
                throw new PlatformNotSupportedException("native hooks require Windows");
            var baseType = method.DeclaringType;
            var slots = Slots(method);
            var orig = slots[0];
            var mi = MethodInfoPtr(method);
            var hookPtr = Marshal.GetFunctionPointerForDelegate(hook);
            lock (KeepGate) KeepAlive.Add(hook);

            var types = new List<Type>();
            try
            {
                types.AddRange(baseType.Assembly.GetTypes().Where(t => t != baseType && baseType.IsAssignableFrom(t)));
            }
            catch (ReflectionTypeLoadException ex)
            {
                types.AddRange(ex.Types.Where(t => t != null && t != baseType && baseType.IsAssignableFrom(t)));
            }

            var thread = new Thread(() =>
            {
                var loggedFailure = false;
                while (true)
                {
                    try
                    {
                        foreach (var type in types)
                        {
                            var klass = ClassOfDeclaring(type);
                            if (klass == IntPtr.Zero) continue;
                            TryPatchVtable(klass, (IntPtr)orig, mi, hookPtr);
                        }
                        TryPatchVtable(ClassOfDeclaring(baseType), (IntPtr)orig, mi, hookPtr);
                        loggedFailure = false;
                    }
                    catch (Exception ex)
                    {
                        if (!loggedFailure)
                        {
                            loggedFailure = true;
                            ProbeLog.Warn("virtual hook scan: " + ex.GetType().Name + ": " + ex.Message);
                        }
                    }
                    Thread.Sleep(500);
                }
            })
            {
                IsBackground = true,
                Name = "DeskrawlProbe.VirtualHook"
            };
            thread.Start();
            return Marshal.GetDelegateForFunctionPointer<T>(orig);
        }

        private static unsafe IntPtr ClassOfDeclaring(Type type)
        {
            try
            {
                var store = typeof(Il2CppClassPointerStore<>).MakeGenericType(type);
                return (IntPtr)store.GetField("NativeClassPtr").GetValue(null);
            }
            catch { return IntPtr.Zero; }
        }

        private static unsafe void TryPatchVtable(IntPtr klass, IntPtr orig, IntPtr mi, IntPtr hookPtr)
        {
            if (klass == IntPtr.Zero) return;
            var table = (IntPtr*)klass;
            // IL2CPP 对象头后的第一张表是虚方法表；方法通常由 {methodPointer, MethodInfo*} 两个指针组成。
            for (var i = 0; i < 0x1000 / IntPtr.Size - 1; i++)
            {
                if (table[i] != orig || table[i + 1] != mi) continue;
                WriteSlot(table + i, hookPtr);
                Interlocked.Increment(ref PatchedCount);
                ProbeLog.Info("patched virtual slot " + i + " for " + ClassNameFromKlass(klass));
                return;
            }
        }

        private static string ClassNameFromKlass(IntPtr klass)
        {
            try { return Marshal.PtrToStringAnsi(IL2CPP.il2cpp_class_get_name(klass)); }
            catch { return "?"; }
        }
    }
}
