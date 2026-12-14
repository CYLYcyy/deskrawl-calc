using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace DeskrawlLab.App.Services;

/// <summary>
/// 只读读取正在运行的 Deskrawl 进程：Character 基值 + Player 的 7 个属性池 + 当前槽位的 SaveData。
/// 不做任何数值换算（面板重建在 bridge 的 cfgFromMemory 里）；这里只负责「找到进程 → 校验指纹 →
/// 按 truth/memory-map.json 的偏移读出原始字节 → 解码 Obscured* → 组成与存档同形的快照」。
/// 全程 OpenProcess(PROCESS_QUERY_INFORMATION|PROCESS_VM_READ) + ReadProcessMemory，不写进程内存。
/// </summary>
public sealed class MemoryReader : IDisposable
{
    private const uint PROCESS_QUERY_INFORMATION = 0x0400;
    private const uint PROCESS_VM_READ = 0x0010;
    private const string EmbeddedMapName = "DeskrawlLab.App.Truth.memory-map.json";

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool ReadProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, [Out] byte[] lpBuffer, int dwSize, out IntPtr lpNumberOfBytesRead);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);
    [DllImport("psapi.dll", SetLastError = true)]
    private static extern bool EnumProcessModulesEx(IntPtr hProcess, [Out] IntPtr[] lphModule, int cb, out int lpcbNeeded, uint dwFilterFlag);
    [DllImport("psapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern uint GetModuleBaseNameW(IntPtr hProcess, IntPtr hModule, StringBuilder lpBaseName, int nSize);
    [DllImport("psapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern uint GetModuleFileNameExW(IntPtr hProcess, IntPtr hModule, StringBuilder lpFilename, int nSize);

    private static readonly byte[][] RipPrefixes =
    {
        new byte[] { 0x48, 0x8b }, new byte[] { 0x48, 0x8d },
        new byte[] { 0x4c, 0x8b }, new byte[] { 0x4c, 0x8d }
    };
    private static readonly byte[] RipModRms = { 0x05, 0x0D, 0x15, 0x1D, 0x2D, 0x35, 0x3D };

    private IntPtr _h;
    private ulong _base;
    private int _pid;
    private readonly MemoryMap _map;
    private readonly Dictionary<string, Dictionary<string, double>> _pools = new();

    public sealed class SlotInfo
    {
        public int Index { get; set; }
        public string Hero { get; set; } = "";
        public string PlayerName { get; set; } = "";
        public int Level { get; set; }
        public bool Selected { get; set; }
    }

    public sealed class Snapshot
    {
        public int Pid { get; set; }
        public string GameObjectAssemblyPath { get; set; } = "";
        public string GameAssemblySha256 { get; set; } = "";
        public string Hero { get; set; } = "";
        public int Level { get; set; }
        public int SlotIndex { get; set; }
        public string UnityVersion { get; set; } = "";
        public Dictionary<string, object?> Bases { get; set; } = new();
        public Dictionary<string, double> PoolCounts { get; set; } = new();
        public double Poh { get; set; }
        public bool PohDisabled { get; set; }
        public List<SlotInfo> Slots { get; set; } = new();
        /// <summary>直接交给 bridge.cfgFromMemory 的 memory 参数（键名已是 JS 约定的 lowerCamel）。</summary>
        public Dictionary<string, object?> Payload { get; set; } = new();
        /// <summary>供 --mem-test 与存档逐字段比对用的当前槽位原始 SaveData（PascalCase 键，与存档同形）。</summary>
        public Dictionary<string, object?> Save { get; set; } = new();
    }

    private MemoryReader(MemoryMap map) { _map = map; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct PROCESSENTRY32W
    {
        public uint dwSize;
        public uint cntUsage;
        public uint th32ProcessID;
        public IntPtr th32DefaultHeapID;
        public uint th32ModuleID;
        public uint cntThreads;
        public uint th32ParentProcessID;
        public int pcPriClassBase;
        public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
    }
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr CreateToolhelp32Snapshot(uint dwFlags, uint th32ProcessID);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool Process32FirstW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool Process32NextW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);

    public static bool TryFindProcess(out int pid, out string message)
    {
        pid = 0; message = "";
        // 优先 Toolhelp 快照（与 mem_probe 同一条路）；.NET 的 Process.GetProcessesByName 在某些沙箱子进程里会返回空表
        var snap = CreateToolhelp32Snapshot(0x00000002, 0);
        if (snap != IntPtr.Zero && snap != new IntPtr(-1))
        {
            try
            {
                var pe = new PROCESSENTRY32W { dwSize = (uint)Marshal.SizeOf<PROCESSENTRY32W>() };
                int n = 0; string hits = ""; int err = 0;
                bool first = Process32FirstW(snap, ref pe);
                if (!first) err = Marshal.GetLastWin32Error();
                if (first)
                {
                    do
                    {
                        n++;
                        if (pe.szExeFile != null && pe.szExeFile.Contains("esk", StringComparison.OrdinalIgnoreCase))
                            hits += pe.szExeFile + ":" + pe.th32ProcessID + ",";
                        if (string.Equals(pe.szExeFile, "Deskrawl.exe", StringComparison.OrdinalIgnoreCase))
                        { pid = (int)pe.th32ProcessID; return true; }
                    } while (Process32NextW(snap, ref pe));
                }
                message = "没找到正在运行的 Deskrawl 游戏进程（Toolhelp 枚举 " + n + " 个，hits=[" + hits + "]，firstErr=" + err + "）";
            }
            finally { CloseHandle(snap); }
        }
        else message = "没找到正在运行的 Deskrawl 游戏进程（Toolhelp 快照失败 err=" + Marshal.GetLastWin32Error() + "）";
        var procs = Process.GetProcessesByName("Deskrawl");
        if (procs.Length == 0) { if (message == "") message = "没找到正在运行的 Deskrawl 游戏进程"; return false; }
        pid = procs[0].Id;
        return true;
    }

    /// <summary>读一次活进程快照（双读一致 + 最多 3 次重试）。失败抛 InvalidOperationException / Win32Exception，消息可直接展示给用户。</summary>
    public static Snapshot Read()
    {
        var map = MemoryMap.Load();
        using var reader = new MemoryReader(map);
        for (int attempt = 1; attempt <= 3; attempt++)
        {
            reader._pools.Clear();
            var a = reader.ReadInternal();
            reader._pools.Clear();
            var b = reader.ReadInternal();
            var sa = JsonSerializer.Serialize(new { a.Bases, a.Save, a.Poh, a.PohDisabled, Pools = a.Payload["pools"] });
            var sb = JsonSerializer.Serialize(new { b.Bases, b.Save, b.Poh, b.PohDisabled, Pools = b.Payload["pools"] });
            if (sa == sb) return b;
        }
        throw new InvalidOperationException("读取结果在 3 次重试后仍不一致（游戏正在切换角色/加载界面/结算？请回到角色界面后再点「从游戏读取」）");
    }

    public static MemoryMap LoadMap() => MemoryMap.Load();

    private Snapshot ReadInternal()
    {
        if (!TryFindProcess(out _pid, out var msg)) throw new InvalidOperationException(msg);
        if (_h != IntPtr.Zero) { CloseHandle(_h); _h = IntPtr.Zero; }
        _h = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, false, _pid);
        if (_h == IntPtr.Zero)
            throw new Win32Exception(Marshal.GetLastWin32Error(),
                "打不开 Deskrawl 进程（权限不足）。请把游戏和桌面端都放在同一用户会话下运行，或游戏以管理员身份启动时同样以管理员启动桌面端");

        var module = FindModule("GameAssembly.dll");
        _base = module.Base;
        var sha = Sha256OfFile(module.FileName);
        if (!_map.AssemblySha256.Equals(sha, StringComparison.OrdinalIgnoreCase) || new FileInfo(module.FileName).Length != _map.AssemblySize)
            throw new InvalidOperationException(
                "游戏版本不匹配：GameAssembly.dll 的 SHA-256/大小与 truth/memory-map.json 记录的构建不一致（游戏更新过？）。" +
                "内存偏移可能已变，已中止读取。期望 " + _map.AssemblySha256[..16] + "…/" + _map.AssemblySize + "B，实际 " + sha[..16] + "…/" + new FileInfo(module.FileName).Length + "B");

        // --- 玩家：GameManager 单例 → PlayerCombatController → Player ---
        var gm = FindSingleton("GameManager");
        var pcc = U64(gm + (ulong)FieldOff("GameManager", "PlayerCombatController"));
        CheckKlass(pcc, "PlayerCombatController");
        var player = U64(pcc + (ulong)FieldOff("PlayerCombatController", "Player"));
        CheckKlass(player, "Player");

        var bases = ReadBases(player);
        foreach (var name in _map.PoolNames) _pools[name] = ReadStatDict(U64(player + (ulong)FieldOff("Player", name)));
        // 值域自校验（第三重）：等级 1..200、暴击率/闪避 0..1、暴伤 0..10、池值有限
        int bl = Convert.ToInt32(bases["level"]);
        if (bl < 1 || bl > 200) throw new InvalidOperationException("值域校验失败：角色等级=" + bl + "（内存偏移可能已过期）");
        double bcc = Convert.ToDouble(bases["critChance"]), bcd = Convert.ToDouble(bases["critDamage"]), bdg = Convert.ToDouble(bases["dodgeChance"]);
        if (!double.IsFinite(bcc) || bcc < 0 || bcc > 1 || !double.IsFinite(bcd) || bcd < 0 || bcd > 10 || !double.IsFinite(bdg) || bdg < 0 || bdg > 1)
            throw new InvalidOperationException("值域校验失败：暴击/暴伤/闪避基值越界（cc=" + bcc + " cd=" + bcd + " dodge=" + bdg + "）");
        foreach (var pk in _pools)
            foreach (var kv in pk.Value)
                if (double.IsNaN(kv.Value) || double.IsInfinity(kv.Value) || Math.Abs(kv.Value) > 1e12)
                    throw new InvalidOperationException("值域校验失败：池 " + pk.Key + "[" + kv.Key + "]=" + kv.Value);

        ulong pohAddr = player + (ulong)FieldOff(_map.HighestClass, _map.HighestField);
        double poh = F32(pohAddr);
        bool pohDisabled = Read(pohAddr + 4, 1)[0] != 0;

        // --- 存档槽：SaveSystem 单例 → SaveContainer → LocalSlots → SaveSlotRecord ---
        var ss = FindSingleton("SaveSystem");
        var container = U64(ss + (ulong)FieldOff("SaveSystem", "oyc"));
        CheckKlass(container, "SaveContainer");
        var slotList = U64(container + (ulong)FieldOff("SaveContainer", "LocalSlots"));
        var slotPtrs = ReadList(slotList);
        var slots = new List<SlotInfo>();
        var saveByIndex = new Dictionary<int, Dictionary<string, object?>>();
        for (int i = 0; i < slotPtrs.Count; i++)
        {
            var sp = slotPtrs[i];
            if (!ValidPtr(sp)) continue;
            var hero = WStr(U64(sp + (ulong)FieldOff("SaveSlotRecord", "HeroName")));
            var pname = WStr(U64(sp + (ulong)FieldOff("SaveSlotRecord", "PlayerName")));
            int lvl = I32(sp + (ulong)FieldOff("SaveSlotRecord", "Level"));
            var dataPtr = U64(sp + (ulong)FieldOff("SaveSlotRecord", "Data"));
            var info = new SlotInfo { Index = i, Hero = hero, PlayerName = pname, Level = lvl };
            slots.Add(info);
            if (!ValidPtr(dataPtr)) continue;
            var saved = ReadSaveData(dataPtr);
            saveByIndex[i] = saved;
            if (lvl <= 0 && saved.TryGetValue("Level", out var sl) && sl is int lv) info.Level = lv;
        }
        if (saveByIndex.Count == 0) throw new InvalidOperationException("活内存里 SaveSystem 没有可读的存档槽（游戏还没进到能存档的界面？）");

        // 选槽：当前 Player 的 7 池属于正在操作的角色。按「该槽职业的主属性在平坦池里的值」取最大；
        // 全为 0 时退回等级最高的非空槽。两个槽基值完全相同（Lv70 法师/武僧），不能用基值区分。
        int bestIdx = -1; double bestVal = -1;
        foreach (var s in slots)
        {
            if (!saveByIndex.ContainsKey(s.Index)) continue;
            int statId = PrimaryStatId(s.Hero);
            double v = FlatPoolSum(statId);
            if (v > bestVal + 1e-9) { bestVal = v; bestIdx = s.Index; }
            else if (Math.Abs(v - bestVal) <= 1e-9 && bestIdx >= 0 &&
                     (int)(saveByIndex[s.Index]["Level"] ?? 0) > (int)(saveByIndex[bestIdx]["Level"] ?? 0)) bestIdx = s.Index;
        }
        if (bestIdx < 0) bestIdx = saveByIndex.Keys.OrderByDescending(k => (int)(saveByIndex[k]["Level"] ?? 0)).First();
        foreach (var s in slots) s.Selected = s.Index == bestIdx;
        var chosen = saveByIndex[bestIdx];
        var chosenInfo = slots.FirstOrDefault(s => s.Index == bestIdx);

        // 选槽若与「职业主属性最大」方式不一致且池里两条主属性都非零，提示一下
        var poolCounts = _pools.ToDictionary(k => k.Key, v => (double)v.Value.Count);
        var payload = new Dictionary<string, object?>
        {
            ["hero"] = (string)(chosen["SelectedHero"] ?? chosenInfo?.Hero ?? ""),
            ["level"] = (int)(chosen["Level"] ?? chosenInfo?.Level ?? 0),
            ["bases"] = bases,
            ["pools"] = _pools,
            ["flatPools"] = _map.FlatPools,
            ["percentPools"] = _map.PercentPools,
            ["pohEleBonus"] = poh,
            ["pohDisabled"] = pohDisabled,
            ["conversions"] = _map.Conversions,
            ["save"] = chosen,
        };
        return new Snapshot
        {
            Pid = _pid,
            GameObjectAssemblyPath = module.FileName,
            GameAssemblySha256 = sha,
            Hero = (string)(chosen["SelectedHero"] ?? ""),
            Level = (int)(chosen["Level"] ?? 0),
            SlotIndex = bestIdx,
            UnityVersion = _map.UnityVersion,
            Bases = bases,
            PoolCounts = poolCounts,
            Poh = poh,
            PohDisabled = pohDisabled,
            Slots = slots,
            Payload = payload,
            Save = chosen,
        };
    }

    private int PrimaryStatId(string hero)
    {
        var h = (hero ?? "").ToLowerInvariant();
        if (h.Contains("mage") || h.Contains("sorcerer")) return 2;
        if (h.Contains("hunter") || h.Contains("monk")) return 1;
        return 0;
    }

    private double FlatPoolSum(int statId)
    {
        double v = 0;
        var key = statId.ToString();
        foreach (var n in _map.FlatPools)
            if (_pools.TryGetValue(n, out var d) && d.TryGetValue(key, out var x)) v += x;
        return v;
    }

    private Dictionary<string, object?> ReadBases(ulong player)
    {
        // Character 字段（基类，偏移同 Player 实例）
        int Off(string f) => FieldOff("Character", f);
        var bases = new Dictionary<string, object?>
        {
            ["level"] = ObscInt(player + (ulong)Off("_level")),
            ["maxHealth"] = (double)ObscLong(player + (ulong)Off("BaseMaxHealth")),
            ["damage"] = (double)ObscLong(player + (ulong)Off("BaseDamage")),
            ["moveSpeed"] = (double)ObscFloat(player + (ulong)Off("BaseMoveSpeed")),
            ["critChance"] = (double)ObscFloat(player + (ulong)Off("BaseCritChance")),
            ["critDamage"] = (double)ObscFloat(player + (ulong)Off("BaseCritDamage")),
            ["attackSpeed"] = (double)ObscFloat(player + (ulong)Off("BaseAttackSpeed")),
            ["dodgeChance"] = (double)ObscFloat(player + (ulong)Off("BaseDodgeChance")),
            ["maxMana"] = (double)ObscLong(player + (ulong)Off("BaseMaxMana")),
            ["primaryStat"] = (double)ObscFloat(player + (ulong)FieldOff("Player", "BasePrimaryStat")),
            ["lifeOnHit"] = (double)ObscFloat(player + (ulong)FieldOff("Player", "BaseLifeOnHit")),
        };
        return bases;
    }

    private Dictionary<string, double> ReadStatDict(ulong dictPtr)
    {
        var result = new Dictionary<string, double>();
        if (!ValidPtr(dictPtr)) return result;
        var nm = KlassName(dictPtr);
        if (string.IsNullOrEmpty(nm) || !nm.StartsWith("Dictionary", StringComparison.Ordinal))
            throw new InvalidOperationException($"属性池指针 0x{dictPtr:X} 的类名是「{nm}」，不是 Dictionary");
        int count = I32(dictPtr + 0x20);
        if (count < 0 || count > 4096) throw new InvalidOperationException($"属性池条目数异常：{count}");
        if (count == 0) return result;
        var entries = U64(dictPtr + 0x18);
        if (!ValidPtr(entries)) throw new InvalidOperationException("属性池 entries 指针为空");
        for (int i = 0; i < count; i++)
        {
            ulong e = entries + 0x20 + 0x38UL * (ulong)i;
            int nxt = I32(e);
            if (nxt < -1) continue; // 已删除的空闲槽（负链墓碑），旧值不能读
            int key = I32(e + 8);
            double val = ObscDouble(e + 0x10);
            result[key.ToString()] = val;
        }
        return result;
    }

    private Dictionary<string, object?> ReadSaveData(ulong data)
    {
        int Off(string f) => FieldOff("SaveData", f);
        var save = new Dictionary<string, object?>
        {
            ["SelectedHero"] = WStr(U64(data + (ulong)Off("SelectedHero"))),
            ["Level"] = I32(data + (ulong)Off("Level")),
            ["BasePrimaryStat"] = F32(data + (ulong)Off("BasePrimaryStat")),
            ["BaseMaxHealth"] = I64(data + (ulong)Off("BaseMaxHealth")),
            ["BaseMaxMana"] = I64(data + (ulong)Off("BaseMaxMana")),
            ["BaseDamage"] = I64(data + (ulong)Off("BaseDamage")),
            ["PlayerName"] = WStr(U64(data + (ulong)Off("PlayerName"))),
        };

        var equip = new List<Dictionary<string, object?>>();
        foreach (var p in ReadList(U64(data + (ulong)Off("EquipmentSlots"))))
        {
            if (!ValidPtr(p)) continue;
            equip.Add(new Dictionary<string, object?>
            {
                ["SlotId"] = WStr(U64(p + (ulong)FieldOff("SavedEquipSlot", "SlotId"))),
                ["ItemName"] = WStr(U64(p + (ulong)FieldOff("SavedEquipSlot", "ItemName"))),
                ["ItemUid"] = WStr(U64(p + (ulong)FieldOff("SavedEquipSlot", "ItemUid"))),
            });
        }
        save["EquipmentSlots"] = equip;

        List<Dictionary<string, object?>> ReadSlots(string field)
        {
            var list = new List<Dictionary<string, object?>>();
            foreach (var p in ReadList(U64(data + (ulong)Off(field))))
            {
                if (!ValidPtr(p)) continue;
                list.Add(new Dictionary<string, object?>
                {
                    ["Idx"] = I32(p + (ulong)FieldOff("SavedSlot", "Idx")),
                    ["ItemName"] = WStr(U64(p + (ulong)FieldOff("SavedSlot", "ItemName"))),
                    ["Count"] = I32(p + (ulong)FieldOff("SavedSlot", "Count")),
                    ["ItemUid"] = WStr(U64(p + (ulong)FieldOff("SavedSlot", "ItemUid"))),
                    ["Locked"] = Read(p + (ulong)FieldOff("SavedSlot", "Locked"), 1)[0] != 0,
                });
            }
            return list;
        }
        save["InventorySlots"] = ReadSlots("InventorySlots");
        save["CarriageSlots"] = ReadSlots("CarriageSlots");

        var registry = new List<Dictionary<string, object?>>();
        foreach (var p in ReadList(U64(data + (ulong)Off("ItemRegistryEntries"))))
        {
            if (!ValidPtr(p)) continue;
            var mods = new List<Dictionary<string, object?>>();
            foreach (var mp in ReadList(U64(p + (ulong)FieldOff("SavedRegistryEntry", "Modifiers"))))
            {
                if (!ValidPtr(mp)) continue;
                mods.Add(new Dictionary<string, object?>
                {
                    ["Stat"] = WStr(U64(mp + (ulong)FieldOff("SavedStatModifier", "Stat"))),
                    ["Type"] = WStr(U64(mp + (ulong)FieldOff("SavedStatModifier", "Type"))),
                    ["Value"] = F32(mp + (ulong)FieldOff("SavedStatModifier", "Value")),
                });
            }
            registry.Add(new Dictionary<string, object?>
            {
                ["Uid"] = WStr(U64(p + (ulong)FieldOff("SavedRegistryEntry", "Uid"))),
                ["ItemLevel"] = I32(p + (ulong)FieldOff("SavedRegistryEntry", "ItemLevel")),
                ["Rarity"] = WStr(U64(p + (ulong)FieldOff("SavedRegistryEntry", "Rarity"))),
                ["Modifiers"] = mods,
                ["UpgradeLevel"] = I32(p + (ulong)FieldOff("SavedRegistryEntry", "UpgradeLevel")),
                ["RuneLevel"] = I32(p + (ulong)FieldOff("SavedRegistryEntry", "RuneLevel")),
                ["IsAncient"] = Read(p + (ulong)FieldOff("SavedRegistryEntry", "IsAncient"), 1)[0] != 0,
                ["SocketCount"] = I32(p + (ulong)FieldOff("SavedRegistryEntry", "SocketCount")),
                ["SocketedGemBaseIds"] = ReadList(U64(p + (ulong)FieldOff("SavedRegistryEntry", "SocketedGemBaseIds"))).Select(WStr).ToList(),
            });
        }
        save["ItemRegistryEntries"] = registry;

        var talents = new List<Dictionary<string, object?>>();
        foreach (var p in ReadList(U64(data + (ulong)Off("AllocatedTalents"))))
        {
            if (!ValidPtr(p)) continue;
            talents.Add(new Dictionary<string, object?>
            {
                ["TalentName"] = WStr(U64(p + (ulong)FieldOff("SavedTalent", "TalentName"))),
                ["Points"] = I32(p + (ulong)FieldOff("SavedTalent", "Points")),
            });
        }
        save["AllocatedTalents"] = talents;

        var paragon = new List<Dictionary<string, object?>>();
        foreach (var p in ReadList(U64(data + (ulong)Off("ParagonStats"))))
        {
            if (!ValidPtr(p)) continue;
            paragon.Add(new Dictionary<string, object?>
            {
                ["Stat"] = WStr(U64(p + (ulong)FieldOff("SavedParagonStat", "Stat"))),
                ["Points"] = I32(p + (ulong)FieldOff("SavedParagonStat", "Points")),
            });
        }
        save["ParagonStats"] = paragon;

        var runes = new List<Dictionary<string, object?>>();
        foreach (var p in ReadList(U64(data + (ulong)Off("RuneSlots"))))
        {
            if (!ValidPtr(p)) continue;
            runes.Add(new Dictionary<string, object?>
            {
                ["Idx"] = I32(p + (ulong)FieldOff("SavedSlot", "Idx")),
                ["ItemName"] = WStr(U64(p + (ulong)FieldOff("SavedSlot", "ItemName"))),
                ["ItemUid"] = WStr(U64(p + (ulong)FieldOff("SavedSlot", "ItemUid"))),
            });
        }
        save["RuneSlots"] = runes;

        var abilities = new List<Dictionary<string, object?>>();
        foreach (var p in ReadList(U64(data + (ulong)Off("LearnedAbilities"))))
        {
            if (!ValidPtr(p)) continue;
            abilities.Add(new Dictionary<string, object?>
            {
                ["AbilityName"] = WStr(U64(p + (ulong)FieldOff("SavedAbility", "AbilityName"))),
                ["Level"] = I32(p + (ulong)FieldOff("SavedAbility", "Level")),
                ["XP"] = I64(p + (ulong)FieldOff("SavedAbility", "XP")),
            });
        }
        save["LearnedAbilities"] = abilities;

        return save;
    }

    // ---------------- 指针链与锚点 ----------------
    private ulong FindSingleton(string className)
    {
        if (!_map.Anchors.TryGetValue(className, out var anchor))
            throw new InvalidOperationException("memory-map 缺少锚点 " + className);
        var code = Read(_base + anchor.Rva, 192);
        for (int i = 0; i < code.Length - 7; i++)
        {
            bool pre = false;
            foreach (var p in RipPrefixes)
                if (code[i] == p[0] && code[i + 1] == p[1]) { pre = true; break; }
            if (!pre || !RipModRms.Contains(code[i + 2])) continue;
            int disp = BitConverter.ToInt32(code, i + 3);
            ulong slot = unchecked(_base + anchor.Rva + (ulong)(i + 7) + (ulong)(long)disp);
            if (!ValidPtr(slot)) continue;
            ulong klass;
            try { klass = U64(slot); } catch { continue; }
            if (!ValidPtr(klass)) continue;
            string? kn = null;
            try { kn = KlassNameOfClass(klass); } catch { }
            if (kn != className) continue;
            ulong sf = U64(klass + 0xB8);
            if (!ValidPtr(sf)) continue;
            ulong inst = U64(sf + (ulong)anchor.StaticOffset);
            if (!ValidPtr(inst)) continue;
            string? nm = null;
            try { nm = KlassName(inst); } catch { }
            if (nm == className) return inst;
        }
        throw new InvalidOperationException($"在 {anchor.Method} 的方法体里找不到 {className} 的元数据用法槽（游戏版本不同？）");
    }

    private void CheckKlass(ulong obj, string want)
    {
        if (!ValidPtr(obj)) throw new InvalidOperationException($"{want} 指针为空（角色还没加载完？）");
        var nm = KlassName(obj);
        if (nm != want) throw new InvalidOperationException($"指针链校验失败：期望 {want}，实际 {nm}");
    }

    private int FieldOff(string cls, string field)
    {
        if (!_map.Fields.TryGetValue(cls, out var fs) || !fs.TryGetValue(field, out var off))
            throw new InvalidOperationException($"memory-map 缺少字段 {cls}.{field}");
        return off;
    }

    private (ulong Base, string FileName) FindModule(string name)
    {
        var buf = new IntPtr[1024];
        if (!EnumProcessModulesEx(_h, buf, buf.Length * IntPtr.Size, out int needed, 3))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "枚举 Deskrawl 模块失败（EnumProcessModulesEx）");
        int n = Math.Min(needed / IntPtr.Size, buf.Length);
        var sb = new StringBuilder(260);
        for (int i = 0; i < n; i++)
        {
            sb.Clear();
            if (GetModuleBaseNameW(_h, buf[i], sb, sb.Capacity) == 0) continue;
            if (!sb.ToString().Equals(name, StringComparison.OrdinalIgnoreCase)) continue;
            var path = new StringBuilder(1024);
            GetModuleFileNameExW(_h, buf[i], path, path.Capacity);
            return (unchecked((ulong)buf[i].ToInt64()), path.ToString());
        }
        throw new InvalidOperationException($"Deskrawl 进程里找不到模块 {name}");
    }

    private static string Sha256OfFile(string path)
    {
        using var fs = File.OpenRead(path);
        using var sha = SHA256.Create();
        return Convert.ToHexString(sha.ComputeHash(fs));
    }

    // ---------------- 内存原语 ----------------
    private static bool ValidPtr(ulong p) => p >= 0x10000 && p < 0x7FFFFFFEFFFFUL;

    private byte[] Read(ulong addr, int n)
    {
        var buf = new byte[n];
        if (!ReadProcessMemory(_h, new IntPtr(unchecked((long)addr)), buf, n, out var got) || got.ToInt64() != n)
            throw new InvalidOperationException($"读内存失败 @0x{addr:X}（{n} 字节）；游戏可能已关闭或还在加载");
        return buf;
    }
    private ulong U64(ulong addr) => BitConverter.ToUInt64(Read(addr, 8), 0);
    private long I64(ulong addr) => BitConverter.ToInt64(Read(addr, 8), 0);
    private int I32(ulong addr) => BitConverter.ToInt32(Read(addr, 4), 0);
    private float F32(ulong addr) => BitConverter.ToSingle(Read(addr, 4), 0);

    private string CStr(ulong ptr, int cap = 64)
    {
        if (!ValidPtr(ptr)) return "";
        var b = Read(ptr, cap);
        int k = Array.IndexOf(b, (byte)0);
        return Encoding.ASCII.GetString(b, 0, k < 0 ? b.Length : k);
    }

    private string? KlassNameOfClass(ulong klass)
    {
        if (!ValidPtr(klass)) return null;
        var np = U64(klass + 0x10);
        return ValidPtr(np) ? CStr(np, 64) : null;
    }

    private string? KlassName(ulong obj)
    {
        if (!ValidPtr(obj)) return null;
        var k = U64(obj);
        if (!ValidPtr(k)) return null;
        return KlassNameOfClass(k);
    }

    /// <summary>System.String：length int32 @+0x10，UTF-16LE chars @+0x14。</summary>
    private string WStr(ulong ptr, int cap = 4096)
    {
        if (!ValidPtr(ptr)) return "";
        int n = I32(ptr + 0x10);
        if (n <= 0 || n > cap) return "";
        var b = Read(ptr + 0x14, n * 2);
        return Encoding.Unicode.GetString(b);
    }

    /// <summary>IL2CPP List&lt;T&gt;：_items@0x10、_size@0x18；数组元素区 @+0x20，元素为 8 字节指针。</summary>
    private List<ulong> ReadList(ulong listPtr)
    {
        var res = new List<ulong>();
        if (!ValidPtr(listPtr)) return res;
        var items = U64(listPtr + 0x10);
        int size = I32(listPtr + 0x18);
        if (!ValidPtr(items) || size <= 0 || size > 100000) return res;
        for (int i = 0; i < size; i++)
            res.Add(U64(items + 0x20 + 8UL * (ulong)i));
        return res;
    }

    // ---------------- ACTk Obscured 解码（算法见 Deskrawl-Reverse/tools/scripts/mem_probe.py） ----------------
    private int ObscInt(ulong addr)
    {
        var b = Read(addr, 12);
        uint hidden = BitConverter.ToUInt32(b, 4), key = BitConverter.ToUInt32(b, 8);
        return unchecked((int)(((hidden - key) & 0xFFFFFFFF) ^ key));
    }
    private long ObscLong(ulong addr)
    {
        var b = Read(addr, 0x18);
        ulong hidden = BitConverter.ToUInt64(b, 8), key = BitConverter.ToUInt64(b, 0x10);
        return unchecked((long)(((hidden - key) & 0xFFFFFFFFFFFFFFFFUL) ^ key));
    }
    private double ObscDouble(ulong addr)
    {
        var b = Read(addr, 0x18);
        ulong hidden = BitConverter.ToUInt64(b, 8), key = BitConverter.ToUInt64(b, 0x10);
        var hb = BitConverter.GetBytes(hidden);
        var r = new byte[] { hb[1], hb[0], hb[2], hb[3], hb[7], hb[4], hb[6], hb[5] };
        ulong bits = BitConverter.ToUInt64(r, 0) ^ key;
        return BitConverter.ToDouble(BitConverter.GetBytes(bits), 0);
    }
    private float ObscFloat(ulong addr)
    {
        var b = Read(addr, 12);
        uint hidden = BitConverter.ToUInt32(b, 4), key = BitConverter.ToUInt32(b, 8);
        uint b1 = (hidden >> 8) & 0xFF, b2 = (hidden >> 16) & 0xFF;
        uint swapped = (hidden & 0xFF0000FFu) | (b1 << 16) | (b2 << 8);
        return BitConverter.ToSingle(BitConverter.GetBytes(swapped ^ key), 0);
    }

    public void Dispose()
    {
        if (_h != IntPtr.Zero) { CloseHandle(_h); _h = IntPtr.Zero; }
    }

    // ---------------- memory-map.json 解析 ----------------
    public sealed class Anchor
    {
        public string Method { get; set; } = "";
        public ulong Rva { get; set; }
        public int StaticOffset { get; set; }
    }

    public sealed class MemoryMap
    {
        public string UnityVersion { get; set; } = "";
        public string AssemblySha256 { get; set; } = "";
        public long AssemblySize { get; set; }
        public Dictionary<string, Anchor> Anchors { get; set; } = new();
        public List<string> FlatPools { get; set; } = new();
        public List<string> PercentPools { get; set; } = new();
        public IEnumerable<string> PoolNames => FlatPools.Concat(PercentPools);
        public string HighestClass { get; set; } = "";
        public string HighestField { get; set; } = "";
        public JsonElement Conversions { get; set; }
        public Dictionary<string, Dictionary<string, int>> Fields { get; set; } = new();

        public static MemoryMap Load()
        {
            var asm = Assembly.GetExecutingAssembly();
            using var st = asm.GetManifestResourceStream(EmbeddedMapName)
                ?? throw new InvalidOperationException("程序集里缺少嵌入的 truth/memory-map.json");
            using var doc = JsonDocument.Parse(st);
            var root = doc.RootElement;
            var map = new MemoryMap();
            if (root.TryGetProperty("game", out var game))
            {
                if (game.TryGetProperty("unityVersion", out var uv)) map.UnityVersion = uv.GetString() ?? "";
                if (game.TryGetProperty("assembly", out var asmEl))
                {
                    if (asmEl.TryGetProperty("sha256", out var sha)) map.AssemblySha256 = sha.GetString() ?? "";
                    if (asmEl.TryGetProperty("size", out var sz)) map.AssemblySize = sz.GetInt64();
                }
            }
            if (root.TryGetProperty("anchors", out var anchors))
                foreach (var p in anchors.EnumerateObject())
                    map.Anchors[p.Name] = new Anchor
                    {
                        Method = p.Value.TryGetProperty("method", out var m) ? m.GetString() ?? "" : "",
                        Rva = p.Value.TryGetProperty("rva", out var r) ? r.GetUInt64() : 0,
                        StaticOffset = 0
                    };
            // staticInstance 步的 offset（GameManager / SaveSystem 都是 static_fields+0x0，若哪天变了从这里读）
            if (root.TryGetProperty("chains", out var chains) && chains.TryGetProperty("player", out var chain))
                foreach (var step in chain.EnumerateArray())
                    if (step.TryGetProperty("kind", out var kind) && kind.GetString() == "staticInstance"
                        && step.TryGetProperty("anchor", out var an) && an.ValueKind == JsonValueKind.String
                        && step.TryGetProperty("offset", out var off)
                        && map.Anchors.TryGetValue(an.GetString() ?? "", out var a0))
                        a0.StaticOffset = (int)off.GetInt64();
            if (root.TryGetProperty("pools", out var pools))
            {
                if (pools.TryGetProperty("flat", out var f)) map.FlatPools = f.EnumerateArray().Select(x => x.GetString() ?? "").ToList();
                if (pools.TryGetProperty("percentAdd", out var pc)) map.PercentPools = pc.EnumerateArray().Select(x => x.GetString() ?? "").ToList();
            }
            if (root.TryGetProperty("highestElementalBonusField", out var hf))
            {
                map.HighestClass = hf.TryGetProperty("class", out var hc) ? hc.GetString() ?? "" : "";
                map.HighestField = hf.TryGetProperty("field", out var hff) ? hff.GetString() ?? "" : "";
            }
            if (root.TryGetProperty("conversions", out var conv)) map.Conversions = conv.Clone();
            if (root.TryGetProperty("classes", out var classes))
                foreach (var c in classes.EnumerateObject())
                {
                    var dict = new Dictionary<string, int>();
                    if (c.Value.TryGetProperty("fields", out var fs))
                        foreach (var f in fs.EnumerateObject())
                            if (f.Value.TryGetProperty("offset", out var o)) dict[f.Name] = o.GetInt32();
                    map.Fields[c.Name] = dict;
                }
            return map;
        }
    }
}
