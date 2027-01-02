using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;

namespace DeskrawlProbe.Core
{
    /// <summary>
    /// 只读当前游戏进程里的 IL2CPP StatusEffectController.niy 活动列表。
    /// 特征来自当前构建（GameAssembly sha256 ac597e35… / 提交 3c5d4c2）的 dump/反汇编；
    /// 任一读取失败都抛异常，由调用方把整次状态读数标为
    /// unavailable（null），不把半份列表当成完整列表。这里不调用任何游戏方法。
    /// </summary>
    internal static class StatusProbeReader
    {
        public delegate string DefinitionRegistrar(IntPtr definition, string runtimeType, string name);

        private const int CharacterControllerOffset = 0x130;
        private const int ControllerListOffset = 0x20;
        private const int ListItemsOffset = 0x10;
        private const int ListSizeOffset = 0x18;
        private const int ArrayDataOffset = 0x20;
        private const int MaxStatuses = 256;
        private const int MaxBehaviorsPerStatus = 64;

        private const int StatusObjectSize = 0xC8;
        private const int StatusDataSize = 0xA8;
        private const int BehaviorObjectSize = 0x40;

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GetCurrentProcess();

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool ReadProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress,
            [Out] byte[] lpBuffer, UIntPtr nSize, out UIntPtr lpNumberOfBytesRead);

        private static readonly IntPtr CurrentProcess = GetCurrentProcess();

        public static List<StatusReading> Read(IntPtr character,
            Func<IntPtr, string> instanceId,
            Func<IntPtr, string> appliedByActorId,
            DefinitionRegistrar registerDefinition)
        {
            if (character == IntPtr.Zero) throw new InvalidOperationException("status character is null");
            var controller = ReadPointerAt(character, CharacterControllerOffset);
            if (controller == IntPtr.Zero) throw new InvalidOperationException("status controller is null");

            var result = new List<StatusReading>();
            foreach (var status in ReadObjectList(ReadPointerAt(controller, ControllerListOffset), MaxStatuses, "active statuses"))
                result.Add(ReadStatus(status, instanceId, appliedByActorId, registerDefinition));
            return result;
        }

        private static StatusReading ReadStatus(IntPtr instance,
            Func<IntPtr, string> instanceId,
            Func<IntPtr, string> appliedByActorId,
            DefinitionRegistrar registerDefinition)
        {
            var bytes = ReadBlock(instance, StatusObjectSize);
            var definition = PointerAt(bytes, 0x10);
            if (definition == IntPtr.Zero) throw new InvalidOperationException("status definition is null");
            var data = ReadBlock(definition, StatusDataSize);
            var runtimeType = Il2CppHooks.ClassName(definition) ?? "";
            var name = CleanName(Il2CppHooks.ObjName(definition));

            var reading = new StatusReading
            {
                InstanceId = instanceId != null ? instanceId(instance) : null,
                DefinitionId = registerDefinition != null ? registerDefinition(definition, runtimeType, name) : null,
                DefinitionRuntimeType = runtimeType,
                Name = name,
                Category = CategoryName(ReadInt32(bytes, 0x54)),
                RemainingSeconds = Finite(ReadDouble(bytes, 0x18)),
                TotalDurationSeconds = Finite(ReadSingle(bytes, 0x28)),
                TickTimerSeconds = Finite(ReadSingle(bytes, 0x2C)),
                TickBase = Finite(ReadDouble(bytes, 0x60)),
                TickScale = Finite(ReadDouble(bytes, 0x68)),
                InstanceRaw = ReadInstanceRaw(bytes),
                Stackable = data[0x21] != 0,
                TickRate = Finite((double)ReadSingle(data, 0x58))
            };
            var wallExpiry = Finite(ReadDouble(bytes, 0x20));
            if (wallExpiry.HasValue && wallExpiry.Value > 0) reading.ExpiresAtWallSeconds = wallExpiry;

            var stacks = ReadInt32(bytes, 0x34);
            if (stacks > 0 && stacks <= 1_000_000) reading.Stacks = stacks;
            var maxStacks = ReadInt32(data, 0x24);
            if (maxStacks >= 0 && maxStacks <= 1_000_000) reading.MaxStacks = maxStacks;

            var applier = PointerAt(bytes, 0x40);
            if (applier != IntPtr.Zero && appliedByActorId != null) reading.AppliedByActorId = appliedByActorId(applier);

            var behaviors = ReadPointerAt(definition, 0x60);
            if (behaviors != IntPtr.Zero)
            {
                foreach (var behavior in ReadObjectList(behaviors, MaxBehaviorsPerStatus, "status behaviors"))
                    reading.Behaviors.Add(ReadBehavior(behavior));
            }
            return reading;
        }

        internal static Dictionary<string, object> ReadInstanceRaw(byte[] bytes)
        {
            // 偏移来自目标构建的 bo 声明：nhx@0x38、nhy@0x3C、nib@0x50、nig@0x70、nih@0x78、
            // nii@0x80、nil@0xA0、nin@0xB0、nio@0xB4、nip@0xB8。这些字段尚无可靠业务命名，
            // 原样保留以便逐次命中复算；旧键（nbl/nbm/nbp/nbu/nbv/nbw/nbz/ncb/ncc/ncd）同值保留，
            // 供既有归档/引擎消费方继续读取。
            int level = ReadInt32(bytes, 0x38);
            object scale = RawSingle(bytes, 0x3C);
            bool flag = bytes[0x50] != 0;
            object value70 = RawDouble(bytes, 0x70);
            long value78 = BitConverter.ToInt64(bytes, 0x78);
            long value80 = BitConverter.ToInt64(bytes, 0x80);
            object valueA0 = RawSingle(bytes, 0xA0);
            int valueB0 = ReadInt32(bytes, 0xB0);
            object valueB4 = RawSingle(bytes, 0xB4);
            object valueB8 = RawSingle(bytes, 0xB8);
            return new Dictionary<string, object>
            {
                ["nhx"] = level,
                ["nbl"] = level,
                ["nhy"] = scale,
                ["nbm"] = scale,
                ["nib"] = flag,
                ["nbp"] = flag,
                ["nig"] = value70,
                ["nbu"] = value70,
                ["nih"] = value78,
                ["nbv"] = value78,
                ["nii"] = value80,
                ["nbw"] = value80,
                ["nil"] = valueA0,
                ["nbz"] = valueA0,
                ["nin"] = valueB0,
                ["ncb"] = valueB0,
                ["nio"] = valueB4,
                ["ncc"] = valueB4,
                ["nip"] = valueB8,
                ["ncd"] = valueB8
            };
        }

        private static object RawSingle(byte[] bytes, int offset)
        {
            var v = ReadSingle(bytes, offset);
            return float.IsNaN(v) || float.IsInfinity(v) ? null : (object)(double)v;
        }

        private static object RawDouble(byte[] bytes, int offset)
        {
            var v = ReadDouble(bytes, offset);
            return double.IsNaN(v) || double.IsInfinity(v) ? null : (object)v;
        }

        private static Dictionary<string, object> ReadBehavior(IntPtr behavior)
        {
            var bytes = ReadBlock(behavior, BehaviorObjectSize);
            var runtimeType = Il2CppHooks.ClassName(behavior) ?? "";
            var result = new Dictionary<string, object> { ["runtime_type"] = runtimeType };

            // DamageOverTimeBehavior 的公开配置字段直接可读；其余行为目前只记录类型，不能把
            // LeveledFloat（混淆数值）误当成可见百分比。Tick 的实际施算由游戏维护。
            if (runtimeType == "DamageOverTimeBehavior")
            {
                var damage = ReadSingle(bytes, 0x10);
                if (float.IsNaN(damage) || float.IsInfinity(damage)) result["damage_per_tick"] = null;
                else result["damage_per_tick"] = (double)damage;
                result["damage_type"] = DamageTypeName(ReadInt32(bytes, 0x14));
                result["can_crit"] = bytes[0x18] != 0;
                result["reapply_mode"] = ReadInt32(bytes, 0x1C);
            }
            return result;
        }

        private static List<IntPtr> ReadObjectList(IntPtr list, int maxCount, string what)
        {
            var result = new List<IntPtr>();
            if (list == IntPtr.Zero) throw new InvalidOperationException(what + " list is null");
            var header = ReadBlock(list, 0x20);
            var items = PointerAt(header, ListItemsOffset);
            var count = ReadInt32(header, ListSizeOffset);
            if (count < 0 || count > maxCount) throw new InvalidOperationException(what + " list count out of range: " + count);
            if (count == 0) return result;
            if (items == IntPtr.Zero) throw new InvalidOperationException(what + " items are null");
            var raw = ReadBlock(IntPtr.Add(items, ArrayDataOffset), checked(count * 8));
            for (var i = 0; i < count; i++)
            {
                var pointer = PointerAt(raw, i * 8);
                if (pointer == IntPtr.Zero) throw new InvalidOperationException(what + " contains null entry at " + i);
                result.Add(pointer);
            }
            return result;
        }

        private static IntPtr ReadPointerAt(IntPtr address, int offset)
        {
            if (address == IntPtr.Zero) throw new InvalidOperationException("cannot read a pointer from null");
            return PointerAt(ReadBlock(IntPtr.Add(address, offset), IntPtr.Size), 0);
        }

        private static byte[] ReadBlock(IntPtr address, int size)
        {
            if (IntPtr.Size != 8) throw new PlatformNotSupportedException("IL2CPP 64-bit game process required");
            if (address == IntPtr.Zero) throw new InvalidOperationException("cannot read from null");
            if (size <= 0) throw new ArgumentOutOfRangeException(nameof(size));
            var buffer = new byte[size];
            if (!ReadProcessMemory(CurrentProcess, address, buffer, (UIntPtr)size, out var read) ||
                read.ToUInt64() != (ulong)size)
                throw new InvalidOperationException("ReadProcessMemory failed at 0x" + address.ToInt64().ToString("X", CultureInfo.InvariantCulture));
            return buffer;
        }

        private static IntPtr PointerAt(byte[] bytes, int offset)
        {
            return new IntPtr(unchecked((long)BitConverter.ToUInt64(bytes, offset)));
        }

        private static int ReadInt32(byte[] bytes, int offset) => BitConverter.ToInt32(bytes, offset);
        private static float ReadSingle(byte[] bytes, int offset) => BitConverter.ToSingle(bytes, offset);
        private static double ReadDouble(byte[] bytes, int offset) => BitConverter.ToDouble(bytes, offset);

        private static double? Finite(double value)
        {
            return double.IsNaN(value) || double.IsInfinity(value) ? (double?)null : value;
        }

        private static string CleanName(string name)
        {
            if (string.IsNullOrWhiteSpace(name)) return null;
            var cleaned = name.Replace("(Clone)", "").Trim();
            return cleaned.Length == 0 ? null : cleaned;
        }

        private static string CategoryName(int raw)
        {
            switch (raw)
            {
                case 0: return "none";
                case 1: return "combat_potion";
                case 2: return "utility_potion";
                case 3: return "food";
                default: return "unknown_" + raw.ToString(CultureInfo.InvariantCulture);
            }
        }

        private static string DamageTypeName(int raw)
        {
            switch (raw)
            {
                case 0: return "physical";
                case 1: return "fire";
                case 2: return "cold";
                case 3: return "lightning";
                case 4: return "poison";
                case 5: return "arcane";
                default: return "unknown_" + raw.ToString(CultureInfo.InvariantCulture);
            }
        }
    }
}
