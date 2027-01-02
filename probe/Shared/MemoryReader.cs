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
using DeskrawlProbe.Core;

namespace DeskrawlLab.App.Services;

/// <summary>
/// 只读读取正在运行的 Deskrawl 进程：Character 基值 + Player 的 7 个属性池 +
/// 活单例（EquipmentManager / Inventory / Storage / RuneManager / 生成物品表 / 天赋 / 巅峰 / 技能）
/// + 当前槽位的 SaveData（存档仅作回退与对拍）。
/// 不做任何数值换算（面板重建在 bridge 的 cfgFromMemory 里）；这里只负责「找到进程 → 校验指纹 →
/// 按 truth/memory-map.json 的偏移读出原始字节 → 解码 Obscured* → 组成快照」。
/// 全程 OpenProcess(PROCESS_QUERY_INFORMATION|PROCESS_VM_READ) + ReadProcessMemory，不写进程内存。
/// </summary>
public sealed partial class MemoryReader : IDisposable
{
    private const uint PROCESS_QUERY_INFORMATION = 0x0400;
    private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    private const uint PROCESS_VM_READ = 0x0010;
    private const string EmbeddedMapName = "DeskrawlLab.App.Truth.memory-map.json";

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool ReadProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, [Out] byte[] lpBuffer, int dwSize, out IntPtr lpNumberOfBytesRead);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool IsWow64Process(IntPtr hProcess, out bool wow64Process);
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
    private readonly Dictionary<ulong, string> _itemNames = new();
    private readonly Dictionary<ulong, string> _talentNames = new();
    private readonly Dictionary<string, ulong> _uidToGid = new();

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
        public Dictionary<string, object> Bases { get; set; } = new();
        public Dictionary<string, double> PoolCounts { get; set; } = new();
        public double Poh { get; set; }
        public bool PohDisabled { get; set; }
        public List<SlotInfo> Slots { get; set; } = new();
        /// <summary>直接交给 bridge.cfgFromMemory 的 memory 参数（键名已是 JS 约定的 lowerCamel）。</summary>
        public Dictionary<string, object> Payload { get; set; } = new();
        /// <summary>供 --mem-test 与存档逐字段比对用的当前槽位原始 SaveData（PascalCase 键，与存档同形）。</summary>
        public Dictionary<string, object> Save { get; set; } = new();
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
        // 自动化/受限子进程里 Toolhelp 可能只看到自身；允许显式指定已由用户确认的游戏 PID（只影响查找，读取仍走同一只读校验）。
        var forcedPid = Environment.GetEnvironmentVariable("DESKRAWL_GAME_PID");
        if (int.TryParse(forcedPid, out var fp) && fp > 0) { pid = fp; return true; }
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
            reader._pools.Clear(); reader._itemNames.Clear(); reader._talentNames.Clear(); reader._uidToGid.Clear();
            var a = reader.ReadInternal();
            reader._pools.Clear(); reader._itemNames.Clear(); reader._talentNames.Clear(); reader._uidToGid.Clear();
            var b = reader.ReadInternal();
            var sa = JsonSerializer.Serialize(new { a.Bases, a.Save, a.Poh, a.PohDisabled, Pools = a.Payload["pools"], Live = a.Payload["live"] });
            var sb = JsonSerializer.Serialize(new { b.Bases, b.Save, b.Poh, b.PohDisabled, Pools = b.Payload["pools"], Live = b.Payload["live"] });
            if (sa == sb) return b;
        }
        throw new InvalidOperationException("读取结果在 3 次重试后仍不一致（游戏正在切换角色/加载界面/结算？请回到角色界面后再点「从游戏读取」）");
    }

    public static MemoryMap LoadMap() => MemoryMap.Load();

    /// <summary>
    /// 64 位桌面端读 32 位游戏时，.NET 的模块枚举/内存偏移都不适用（ReadProcessMemory 也不会报
    /// 一个能让人看懂的原因）。这里用 IsWow64Process 明确识别 32 位游戏进程，归入 wrong-arch。
    /// 只查询进程位数，不读游戏内存；拿不到查询句柄时返回 false，交给后续步骤按原有方式报错。
    /// </summary>
    private static bool Is32BitGameProcess(int pid)
    {
        if (!Environment.Is64BitProcess) return false;
        var h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (h == IntPtr.Zero) return false;
        try { return IsWow64Process(h, out var wow64) && wow64; }
        catch { return false; }
        finally { CloseHandle(h); }
    }

    /// <summary>
    /// 导入前置检查：只做「找到进程 → 打开进程 → 找到 GameAssembly.dll → 比对 SHA-256/大小」，
    /// 不读角色内存、不写游戏、不在后台轮询。失败分类给宿主与页面用于展示出路。
    /// </summary>
    public static MemoryProbe Probe()
    {
        MemoryMap map;
        try { map = MemoryMap.Load(); }
        catch (Exception ex) { return new MemoryProbe(false, "map-missing", 0, "读不到内存映射表（truth/memory-map.json）：" + ex.Message); }
        if (!TryFindProcess(out var pid, out var msg))
            return new MemoryProbe(false, "no-process", 0, msg);
        Process proc;
        try { proc = Process.GetProcessById(pid); }
        catch (ArgumentException) { return new MemoryProbe(false, "no-process", 0, "没找到正在运行的 Deskrawl 游戏进程（进程已退出）"); }
        using (proc)
        {
            if (Is32BitGameProcess(pid))
                return new MemoryProbe(false, "wrong-arch", pid,
                    "游戏进程架构不匹配：Deskrawl 游戏是 32 位进程，而本桌面端是 64 位（只支持读取 64 位游戏进程；32 位游戏的内存偏移不适用），已中止读取。",
                    "请确认游戏为 64 位版本；暂时无法更换时，请改用「读取存档文件…」或手动输入。");
            string asmPath = "";
            try
            {
                foreach (ProcessModule mod in proc.Modules)
                {
                    if (string.Equals(mod.ModuleName, "GameAssembly.dll", StringComparison.OrdinalIgnoreCase))
                    { asmPath = mod.FileName ?? ""; break; }
                }
            }
            catch (Win32Exception ex)
            {
                var code = ex.NativeErrorCode == 5 ? "access-denied" : (ex.NativeErrorCode == 87 || ex.NativeErrorCode == 299 ? "not-loaded" : "access-denied");
                return new MemoryProbe(false, code, pid,
                    "打不开 Deskrawl 进程（权限不足）。请把游戏和桌面端都放在同一用户会话下运行，或游戏以管理员身份启动时同样以管理员启动桌面端");
            }
            catch (InvalidOperationException)
            {
                return new MemoryProbe(false, "no-process", pid, "没找到正在运行的 Deskrawl 游戏进程（进程已退出）");
            }
            if (string.IsNullOrEmpty(asmPath))
            {
                string exeDir = null;
                try { exeDir = Path.GetDirectoryName(proc.MainModule?.FileName ?? ""); } catch { /* noop */ }
                if (!string.IsNullOrEmpty(exeDir))
                {
                    var guess = Path.Combine(exeDir, "GameAssembly.dll");
                    if (File.Exists(guess)) asmPath = guess;
                }
            }
            if (string.IsNullOrEmpty(asmPath) || !File.Exists(asmPath))
                return new MemoryProbe(false, "not-loaded", pid,
                    "游戏进程已找到，但还没加载 GameAssembly.dll（游戏还在启动 / 加载？）。请进入角色界面后再试。",
                    "请让游戏停留在角色界面，等它加载完成后再点「重试检查」。");
            string sha;
            long size;
            try { sha = Sha256OfFile(asmPath); size = new FileInfo(asmPath).Length; }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                return new MemoryProbe(false, "access-denied", pid, "打不开 Deskrawl 进程（权限不足 / 文件被占用）：" + ex.Message);
            }
            if (!map.AssemblySha256.Equals(sha, StringComparison.OrdinalIgnoreCase) || size != map.AssemblySize)
                return new MemoryProbe(false, "fingerprint", pid,
                    "游戏版本不匹配：GameAssembly.dll 的 SHA-256/大小与 truth/memory-map.json 记录的构建不一致（游戏更新过？）。内存偏移可能已变，已中止读取。期望 " +
                    map.AssemblySha256[..16] + "…/" + map.AssemblySize + "B，实际 " + sha[..16] + "…/" + size + "B",
                    "游戏更新后内存偏移可能已变化。请更新桌面端的内存映射，或改用「读取存档文件…」/ 手动输入。");
            return new MemoryProbe(true, "", pid, "", null, "GameAssembly.dll " + sha[..16] + "…/" + size + "B");
        }
    }

    private Snapshot ReadInternal()
    {
        if (!TryFindProcess(out _pid, out var msg)) throw new InvalidOperationException(msg);
        if (_h != IntPtr.Zero) { CloseHandle(_h); _h = IntPtr.Zero; }
        _h = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, false, _pid);
        if (_h == IntPtr.Zero)
            throw new Win32Exception(Marshal.GetLastWin32Error(),
                "打不开 Deskrawl 进程（权限不足）。请把游戏和桌面端都放在同一用户会话下运行，或游戏以管理员身份启动时同样以管理员启动桌面端");
        if (Is32BitGameProcess(_pid))
            throw new InvalidOperationException(
                "游戏进程架构不匹配：Deskrawl 游戏是 32 位进程，而本桌面端是 64 位（只支持读取 64 位游戏进程；32 位游戏的内存偏移不适用），已中止读取。");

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

        // --- 名称缓存 + 生成物品表（Reverse 的 name_map / uid2gid） ---
        var ss = FindSingleton("SaveSystem");
        var liveWarnings = new List<string>();
        try { ReadItemNameCache(ss); } catch (Exception ex) { liveWarnings.Add("物品名称表未读到：" + ex.Message); }
        try { ReadTalentNameCache(ss); } catch (Exception ex) { liveWarnings.Add("天赋名称表未读到：" + ex.Message); }
        try { ReadGeneratedItems(); } catch (Exception ex) { liveWarnings.Add("生成物品表未读到：" + ex.Message); }

        // --- 活单例：装备 / 背包 / 仓库 / 符文 / 巅峰 / 天赋 / 技能（游戏当前状态，不依赖存档落盘） ---
        var equipment = new List<Dictionary<string, object>>();
        var inventory = new List<Dictionary<string, object>>();
        var storage = new List<Dictionary<string, object>>();
        var liveRunes = new List<Dictionary<string, object>>();
        var paragon = new List<Dictionary<string, object>>();
        try { equipment = ReadEquipment(); } catch (Exception ex) { liveWarnings.Add("装备未读到：" + ex.Message); }
        try { inventory = ReadInventory("Inventory", "pvf"); } catch (Exception ex) { liveWarnings.Add("背包未读到：" + ex.Message); }
        try { storage = ReadInventory("Storage", "qcj"); } catch (Exception ex) { liveWarnings.Add("仓库未读到：" + ex.Message); }
        try { liveRunes = ReadRunes(); } catch (Exception ex) { liveWarnings.Add("符文未读到：" + ex.Message); }
        try { paragon = ReadParagon(); } catch (Exception ex) { liveWarnings.Add("巅峰未读到：" + ex.Message); }
        var talents = new List<Dictionary<string, object>>();
        try { talents = ReadTalents(player); } catch (Exception ex) { liveWarnings.Add("天赋未读到：" + ex.Message); }
        var minions = new Dictionary<string, object>();
        try { minions = ReadMinions(); } catch (Exception ex) { liveWarnings.Add("仆从未读到：" + ex.Message); }
        var heroData = new Dictionary<string, object>();
        try { heroData = ReadHeroData(gm); } catch (Exception ex) { liveWarnings.Add("英雄数据未读到：" + ex.Message); }

        // --- 存档槽：SaveSystem 单例 → SaveContainer → LocalSlots → SaveSlotRecord ---
        var container = U64(ss + (ulong)FieldOff("SaveSystem", "pgb"));
        CheckKlass(container, "SaveContainer");
        var slotList = U64(container + (ulong)FieldOff("SaveContainer", "LocalSlots"));
        var slotPtrs = ReadList(slotList);
        var slots = new List<SlotInfo>();
        var saveByIndex = new Dictionary<int, Dictionary<string, object>>();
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

        var poolCounts = _pools.ToDictionary(k => k.Key, v => (double)v.Value.Count);
        var live = new Dictionary<string, object>
        {
            ["equipment"] = equipment,
            ["inventory"] = inventory,
            ["storage"] = storage,
            ["runes"] = liveRunes,
            ["paragon"] = paragon,
            ["talents"] = talents,
            ["minions"] = minions,
            ["abilities"] = heroData.GetValueOrDefault("abilities") ?? new List<string>(),
            ["heroData"] = heroData,
            ["warnings"] = liveWarnings,
        };
        string heroName = (heroData.GetValueOrDefault("heroName") as string) ?? "";
        if (heroName == "") heroName = (string)(chosen["SelectedHero"] ?? chosenInfo?.Hero ?? "");
        bool beta = _uidToGid.Count > 0 && equipment.Count > 0;
        var payload = new Dictionary<string, object>
        {
            ["hero"] = heroName,
            ["level"] = (int)(chosen["Level"] ?? chosenInfo?.Level ?? 0),
            ["bases"] = bases,
            ["pools"] = _pools,
            ["flatPools"] = _map.FlatPools,
            ["percentPools"] = _map.PercentPools,
            ["pohEleBonus"] = poh,
            ["pohDisabled"] = pohDisabled,
            ["conversions"] = _map.Conversions,
            ["save"] = chosen,
            ["meta"] = new Dictionary<string, object>
            {
                ["time"] = DateTime.UtcNow.ToString("o"),
                ["pid"] = _pid,
                ["mode"] = beta ? "beta" : "alpha",
                ["slotIndex"] = bestIdx,
                ["hero"] = heroName,
                ["warnings"] = liveWarnings,
                ["debug"] = new Dictionary<string, object>
                {
                    ["nameCache"] = _diagNameCount, ["talentNameCache"] = _diagTalentNameCount, ["generated"] = _diagGidCount,
                    ["live"] = _lastLiveDebug,
                },
            },
            ["live"] = live,
        };
        return new Snapshot
        {
            Pid = _pid,
            GameObjectAssemblyPath = module.FileName,
            GameAssemblySha256 = sha,
            Hero = heroName,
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

    private Dictionary<string, object> ReadBases(ulong player)
    {
        // Character 字段（基类，偏移同 Player 实例）
        int Off(string f) => FieldOff("Character", f);
        var bases = new Dictionary<string, object>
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

    private Dictionary<string, object> ReadSaveData(ulong data)
    {
        int Off(string f) => FieldOff("SaveData", f);
        var save = new Dictionary<string, object>
        {
            ["SelectedHero"] = WStr(U64(data + (ulong)Off("SelectedHero"))),
            ["Level"] = I32(data + (ulong)Off("Level")),
            ["BasePrimaryStat"] = F32(data + (ulong)Off("BasePrimaryStat")),
            ["BaseMaxHealth"] = I64(data + (ulong)Off("BaseMaxHealth")),
            ["BaseMaxMana"] = I64(data + (ulong)Off("BaseMaxMana")),
            ["BaseDamage"] = I64(data + (ulong)Off("BaseDamage")),
            ["PlayerName"] = WStr(U64(data + (ulong)Off("PlayerName"))),
            ["ActiveSlave"] = WStr(U64(data + (ulong)Off("ActiveSlave"))),
        };
        var borrowed = new Dictionary<string, object>();
        ulong slaveEquip = U64(data + (ulong)Off("SlaveEquip"));
        if (ValidPtr(slaveEquip))
        {
            borrowed["BorrowedSlave"] = WStr(U64(slaveEquip + (ulong)FieldOff("SavedSlaveEquip", "BorrowedSlave")));
            borrowed["BorrowedKind"] = I32(slaveEquip + (ulong)FieldOff("SavedSlaveEquip", "BorrowedKind"));
            borrowed["BorrowedIndex"] = I32(slaveEquip + (ulong)FieldOff("SavedSlaveEquip", "BorrowedIndex"));
        }
        save["SlaveEquip"] = borrowed;

        var equip = new List<Dictionary<string, object>>();
        foreach (var p in ReadList(U64(data + (ulong)Off("EquipmentSlots"))))
        {
            if (!ValidPtr(p)) continue;
            equip.Add(new Dictionary<string, object>
            {
                ["SlotId"] = WStr(U64(p + (ulong)FieldOff("SavedEquipSlot", "SlotId"))),
                ["ItemName"] = WStr(U64(p + (ulong)FieldOff("SavedEquipSlot", "ItemName"))),
                ["ItemUid"] = WStr(U64(p + (ulong)FieldOff("SavedEquipSlot", "ItemUid"))),
            });
        }
        save["EquipmentSlots"] = equip;

        List<Dictionary<string, object>> ReadSlots(string field)
        {
            var list = new List<Dictionary<string, object>>();
            foreach (var p in ReadList(U64(data + (ulong)Off(field))))
            {
                if (!ValidPtr(p)) continue;
                list.Add(new Dictionary<string, object>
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

        var registry = new List<Dictionary<string, object>>();
        foreach (var p in ReadList(U64(data + (ulong)Off("ItemRegistryEntries"))))
        {
            if (!ValidPtr(p)) continue;
            var mods = new List<Dictionary<string, object>>();
            foreach (var mp in ReadList(U64(p + (ulong)FieldOff("SavedRegistryEntry", "Modifiers"))))
            {
                if (!ValidPtr(mp)) continue;
                mods.Add(new Dictionary<string, object>
                {
                    ["Stat"] = WStr(U64(mp + (ulong)FieldOff("SavedStatModifier", "Stat"))),
                    ["Type"] = WStr(U64(mp + (ulong)FieldOff("SavedStatModifier", "Type"))),
                    ["Value"] = F32(mp + (ulong)FieldOff("SavedStatModifier", "Value")),
                });
            }
            registry.Add(new Dictionary<string, object>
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

        var talents = new List<Dictionary<string, object>>();
        foreach (var p in ReadList(U64(data + (ulong)Off("AllocatedTalents"))))
        {
            if (!ValidPtr(p)) continue;
            talents.Add(new Dictionary<string, object>
            {
                ["TalentName"] = WStr(U64(p + (ulong)FieldOff("SavedTalent", "TalentName"))),
                ["Points"] = I32(p + (ulong)FieldOff("SavedTalent", "Points")),
            });
        }
        save["AllocatedTalents"] = talents;

        var paragon = new List<Dictionary<string, object>>();
        foreach (var p in ReadList(U64(data + (ulong)Off("ParagonStats"))))
        {
            if (!ValidPtr(p)) continue;
            paragon.Add(new Dictionary<string, object>
            {
                ["Stat"] = WStr(U64(p + (ulong)FieldOff("SavedParagonStat", "Stat"))),
                ["Points"] = I32(p + (ulong)FieldOff("SavedParagonStat", "Points")),
            });
        }
        save["ParagonStats"] = paragon;

        var runes = new List<Dictionary<string, object>>();
        foreach (var p in ReadList(U64(data + (ulong)Off("RuneSlots"))))
        {
            if (!ValidPtr(p)) continue;
            runes.Add(new Dictionary<string, object>
            {
                ["Idx"] = I32(p + (ulong)FieldOff("SavedSlot", "Idx")),
                ["ItemName"] = WStr(U64(p + (ulong)FieldOff("SavedSlot", "ItemName"))),
                ["ItemUid"] = WStr(U64(p + (ulong)FieldOff("SavedSlot", "ItemUid"))),
            });
        }
        save["RuneSlots"] = runes;

        var abilities = new List<Dictionary<string, object>>();
        foreach (var p in ReadList(U64(data + (ulong)Off("LearnedAbilities"))))
        {
            if (!ValidPtr(p)) continue;
            abilities.Add(new Dictionary<string, object>
            {
                ["AbilityName"] = WStr(U64(p + (ulong)FieldOff("SavedAbility", "AbilityName"))),
                ["Level"] = I32(p + (ulong)FieldOff("SavedAbility", "Level")),
                ["XP"] = I64(p + (ulong)FieldOff("SavedAbility", "XP")),
            });
        }
        save["LearnedAbilities"] = abilities;

        return save;
    }

    // ---------------- 活单例：装备 / 背包 / 仓库 / 符文 / 巅峰 / 天赋 / 技能 ----------------
    private (ulong Entries, int Count) DictLayout(ulong dictPtr, string what, int maxCount = 100000)
    {
        if (!ValidPtr(dictPtr)) throw new InvalidOperationException(what + " 字典指针为空");
        var nm = KlassName(dictPtr) ?? "";
        if (!nm.StartsWith("Dictionary", StringComparison.Ordinal))
            throw new InvalidOperationException(what + " 指针的类名是「" + nm + "」，不是 Dictionary");
        int count = I32(dictPtr + (ulong)_map.DictCount);
        if (count < 0 || count > maxCount) throw new InvalidOperationException(what + " 条目数异常：" + count);
        ulong entries = count > 0 ? U64(dictPtr + (ulong)_map.DictEntries) : 0;
        if (count > 0 && !ValidPtr(entries)) throw new InvalidOperationException(what + " entries 指针为空");
        return (entries, count);
    }

    private int _diagNameCount, _diagGidCount, _diagTalentNameCount;
    private readonly Dictionary<string, string> _lastLiveDebug = new();

    private void ReadItemNameCache(ulong ss)
    {
        var dict = U64(ss + (ulong)FieldOff("SaveSystem", _map.ItemNameCacheField));
        var (entries, count) = DictLayout(dict, "物品名称表");
        _diagNameCount = count;
        for (int i = 0; i < count; i++)
        {
            ulong e = entries + (ulong)_map.ArrayData + (ulong)_map.DictEntryStride * (ulong)i;
            if (I32(e) < -1) continue;
            var name = WStr(U64(e + (ulong)_map.EntryKey));
            var item = U64(e + (ulong)_map.EntryValue);
            if (name != "" && ValidPtr(item)) _itemNames[item] = name;
        }
    }

    private void ReadTalentNameCache(ulong ss)
    {
        var dict = U64(ss + (ulong)FieldOff("SaveSystem", _map.TalentNameCacheField));
        var (entries, count) = DictLayout(dict, "天赋名称表");
        _diagTalentNameCount = count;
        for (int i = 0; i < count; i++)
        {
            ulong e = entries + (ulong)_map.ArrayData + (ulong)_map.DictEntryStride * (ulong)i;
            if (I32(e) < -1) continue;
            var name = WStr(U64(e + (ulong)_map.EntryKey));
            var td = U64(e + (ulong)_map.EntryValue);
            if (name != "" && ValidPtr(td)) _talentNames[td] = name;
        }
    }

    private void ReadGeneratedItems()
    {
        ulong klass = FindStaticKlass("GeneratedItems");
        ulong sf = U64(klass + (ulong)_map.StaticFieldsOffset);
        if (!ValidPtr(sf)) throw new InvalidOperationException("GeneratedItems 的 static_fields 为空");
        ulong dict = U64(sf + (ulong)_map.GeneratedItemsStaticOffset);
        var (entries, count) = DictLayout(dict, "生成物品表");
        _diagGidCount = count;
        for (int i = 0; i < count; i++)
        {
            ulong e = entries + (ulong)_map.ArrayData + (ulong)_map.DictEntryStride * (ulong)i;
            if (I32(e) < -1) continue;
            var uid = WStr(U64(e + (ulong)_map.EntryKey));
            var gid = U64(e + (ulong)_map.EntryValue);
            if (uid != "" && ValidPtr(gid)) _uidToGid[uid] = gid;
        }
    }

    private List<ulong> ReadObjArray(ulong arr, string what, int max)
    {
        var res = new List<ulong>();
        if (!ValidPtr(arr)) return res;
        var nm = KlassName(arr) ?? "";
        if (!nm.Contains(what, StringComparison.Ordinal))
            throw new InvalidOperationException("期望 " + what + "[]，实际类名「" + nm + "」");
        int len = I32(arr + (ulong)_map.ArrayLength);
        if (len < 0 || len > max) throw new InvalidOperationException(what + " 数组长度异常：" + len);
        if (len == 0) return res;
        // IL2CPP 数组元素内联在对象头之后（+0x20），不是独立数据指针（曾被误读成 U64(arr+0x20)）。
        for (int i = 0; i < len; i++) res.Add(U64(arr + (ulong)_map.ArrayData + 8UL * (ulong)i));
        return res;
    }

    private List<string> ReadStrArray(ulong arr, int max)
    {
        var res = new List<string>();
        if (!ValidPtr(arr)) return res;
        int len = I32(arr + (ulong)_map.ArrayLength);
        if (len < 0 || len > max) throw new InvalidOperationException("字符串数组长度异常：" + len);
        if (len == 0) return res;
        for (int i = 0; i < len; i++) res.Add(WStr(U64(arr + (ulong)_map.ArrayData + 8UL * (ulong)i)));
        return res;
    }

    private static string ItemTypeName(int t) => t switch
    {
        1 => "Material", 2 => "Consumable", 3 => "Equipment", 4 => "RandomEquipment",
        5 => "Rune", 6 => "Gem", 7 => "Commodity", _ => "None"
    };

    private static string RarityName(int r) => r switch
    {
        0 => "Common", 1 => "Uncommon", 2 => "Rare", 3 => "Legendary", 4 => "Divine", 5 => "RuneSet", _ => "Unknown"
    };

    private Dictionary<string, object> ReadGeneratedItem(ulong gid)
    {
        if (!ValidPtr(gid)) return null;
        CheckKlass(gid, "GeneratedItemData");
        int Off(string f) => FieldOff("GeneratedItemData", f);
        var mods = new List<Dictionary<string, object>>();
        ulong modArr = U64(gid + (ulong)Off("Modifiers"));
        if (ValidPtr(modArr))
        {
            int len = I32(modArr + (ulong)_map.ArrayLength);
            if (len < 0 || len > 64) throw new InvalidOperationException("装备词条数异常：" + len);
            for (int i = 0; i < len; i++)
            {
                ulong e = modArr + (ulong)_map.ArrayData + (ulong)_map.StatModifierSize * (ulong)i;
                mods.Add(new Dictionary<string, object>
                {
                    ["stat"] = I32(e + (ulong)_map.StatModifierStat),
                    ["type"] = I32(e + (ulong)_map.StatModifierType),
                    ["value"] = (double)ObscFloat(e + (ulong)_map.StatModifierValue),
                });
            }
        }
        int rarityId = I32(gid + (ulong)Off("Rarity"));
        return new Dictionary<string, object>
        {
            ["itemLevel"] = I32(gid + (ulong)Off("ItemLevel")),
            ["rarityId"] = rarityId,
            ["rarity"] = RarityName(rarityId),
            ["modifiers"] = mods,
            ["upgradeLevel"] = I32(gid + (ulong)Off("UpgradeLevel")),
            ["upgradeAttempts"] = I32(gid + (ulong)Off("UpgradeAttempts")),
            ["runeLevel"] = I32(gid + (ulong)Off("RuneLevel")),
            ["runeXp"] = I64(gid + (ulong)Off("RuneXP")),
            ["socketCount"] = I32(gid + (ulong)Off("SocketCount")),
            ["socketedGemBaseIds"] = ReadStrArray(U64(gid + (ulong)Off("SocketedGemBaseIds")), 16),
            ["isAncient"] = Read(gid + (ulong)Off("IsAncient"), 1)[0] != 0,
            ["locked"] = Read(gid + (ulong)Off("Locked"), 1)[0] != 0,
            ["instanceId"] = WStr(U64(gid + (ulong)Off("InstanceId"))),
            ["isBlackMist"] = Read(gid + (ulong)Off("IsBlackMist"), 1)[0] != 0,
            ["bound"] = Read(gid + (ulong)Off("Bound"), 1)[0] != 0,
        };
    }

    private Dictionary<string, object> ReadSlotRecord(ulong p)
    {
        if (!ValidPtr(p) || KlassName(p) != "InventorySlot") return null;
        int Off(string f) => FieldOff("InventorySlot", f);
        ulong item = U64(p + (ulong)Off("Item"));
        int count = I32(p + (ulong)Off("Count"));
        var uid = WStr(U64(p + (ulong)Off("ItemUid")));
        bool locked = Read(p + (ulong)Off("Locked"), 1)[0] != 0;
        if (!ValidPtr(item) && uid == "" && count == 0) return null;
        int itemType = 0, equipSlotType = 0;
        string name = "";
        if (ValidPtr(item))
        {
            name = _itemNames.TryGetValue(item, out var n) ? n : "";
            itemType = I32(item + (ulong)FieldOff("ItemData", "Type"));
            equipSlotType = I32(item + (ulong)FieldOff("ItemData", "EquipSlot"));
        }
        var rec = new Dictionary<string, object>
        {
            ["uid"] = uid,
            ["count"] = count,
            ["name"] = name,
            ["itemType"] = itemType,
            ["itemTypeName"] = ItemTypeName(itemType),
            ["equipSlotType"] = equipSlotType,
            ["locked"] = locked,
        };
        if (uid != "" && _uidToGid.TryGetValue(uid, out var gid))
            rec["generated"] = ReadGeneratedItem(gid);
        return rec;
    }

    private List<Dictionary<string, object>> ReadEquipment()
    {
        var em = FindSingleton("EquipmentManager");
        ulong itemDict = U64(em + (ulong)FieldOff("EquipmentManager", "okl"));
        ulong uidDict = U64(em + (ulong)FieldOff("EquipmentManager", "okm"));
        var (ie, ic) = DictLayout(itemDict, "装备槽位表", 32);
        var itemBySlot = new Dictionary<int, ulong>();
        for (int i = 0; i < ic; i++)
        {
            ulong e = ie + (ulong)_map.ArrayData + (ulong)_map.DictEntryStride * (ulong)i;
            if (I32(e) < -1) continue;
            itemBySlot[I32(e + (ulong)_map.EntryKey)] = U64(e + (ulong)_map.EntryValue);
        }
        var uidBySlot = new Dictionary<int, string>();
        if (ValidPtr(uidDict))
        {
            var (ue, uc) = DictLayout(uidDict, "装备 uid 表", 32);
            for (int i = 0; i < uc; i++)
            {
                ulong e = ue + (ulong)_map.ArrayData + (ulong)_map.DictEntryStride * (ulong)i;
                if (I32(e) < -1) continue;
                uidBySlot[I32(e + (ulong)_map.EntryKey)] = WStr(U64(e + (ulong)_map.EntryValue));
            }
        }
        var result = new List<Dictionary<string, object>>();
        foreach (int slot in itemBySlot.Keys.Union(uidBySlot.Keys).OrderBy(x => x))
        {
            itemBySlot.TryGetValue(slot, out var item);
            uidBySlot.TryGetValue(slot, out var uid);
            uid ??= "";
            if (!ValidPtr(item) && uid == "") continue;
            if (!ValidPtr(item)) throw new InvalidOperationException("装备槽 " + slot + " 有 uid 但没有 ItemData 指针");
            CheckKlass(item, "ItemData");
            int itemType = I32(item + (ulong)FieldOff("ItemData", "Type"));
            int equipSlotType = I32(item + (ulong)FieldOff("ItemData", "EquipSlot"));
            if (_map.EquipSlotTypeById.TryGetValue(slot, out var expected) && expected != equipSlotType)
                throw new InvalidOperationException("装备槽位校验失败：槽 " + slot + " 期望 EquipSlotType=" + expected + " 实际 " + equipSlotType);
            var rec = new Dictionary<string, object>
            {
                ["slot"] = slot,
                ["slotName"] = _map.EquipSlotNames.TryGetValue(slot, out var sn) ? sn : slot.ToString(),
                ["uid"] = uid,
                ["name"] = _itemNames.TryGetValue(item, out var n) ? n : "",
                ["itemType"] = itemType,
                ["itemTypeName"] = ItemTypeName(itemType),
                ["equipSlotType"] = equipSlotType,
            };
            if (uid != "" && _uidToGid.TryGetValue(uid, out var gid))
                rec["generated"] = ReadGeneratedItem(gid);
            result.Add(rec);
        }
        return result;
    }

    private List<Dictionary<string, object>> ReadInventory(string cls, string slotsField)
    {
        var inst = FindSingleton(cls);
        int slotOff = FieldOff(cls, slotsField);
        ulong arr = U64(inst + (ulong)slotOff);
        _lastLiveDebug[cls] = "inst=0x" + inst.ToString("X") + " off=0x" + slotOff.ToString("X") + " arr=0x" + arr.ToString("X");
        var result = new List<Dictionary<string, object>>();
        foreach (var p in ReadObjArray(arr, "InventorySlot", 512))
        {
            var rec = ReadSlotRecord(p);
            if (rec != null) result.Add(rec);
        }
        return result;
    }

    private List<Dictionary<string, object>> ReadRunes()
    {
        var rm = FindSingleton("RuneManager");
        var runePtrs = ReadObjArray(U64(rm + (ulong)FieldOff("RuneManager", "pcc")), "RuneData", 16);
        var uids = ReadStrArray(U64(rm + (ulong)FieldOff("RuneManager", "pcd")), 16);
        int n = Math.Min(runePtrs.Count, uids.Count);
        var result = new List<Dictionary<string, object>>();
        for (int i = 0; i < n; i++)
        {
            var rp = runePtrs[i];
            var uid = uids[i];
            int level = 0;
            if (uid != "" && _uidToGid.TryGetValue(uid, out var gid))
                level = I32(gid + (ulong)FieldOff("GeneratedItemData", "RuneLevel"));
            result.Add(new Dictionary<string, object>
            {
                ["uid"] = uid,
                // RuneData 的托管对象名恒空；SaveSystem.pgw 的 SO 指针→名称倒排才是运行时官方名称来源。
                ["name"] = ValidPtr(rp) && _itemNames.TryGetValue(rp, out var nm) ? nm : "",
                ["level"] = level,
            });
        }
        return result;
    }

    private ulong FindStaticKlass(string key)
    {
        if (!_map.StaticAnchorClass.TryGetValue(key, out var className))
            throw new InvalidOperationException("memory-map 缺少静态锚点 " + key);
        if (!_map.StaticAnchorRvas.TryGetValue(key, out var rvas) || rvas.Count == 0)
            throw new InvalidOperationException("memory-map 缺少静态锚点 RVA " + key);
        foreach (var rva in rvas)
        {
            var code = Read(_base + rva, 256);
            for (int i = 0; i < code.Length - 7; i++)
            {
                bool pre = false;
                foreach (var p in RipPrefixes)
                    if (code[i] == p[0] && code[i + 1] == p[1]) { pre = true; break; }
                if (!pre || !RipModRms.Contains(code[i + 2])) continue;
                int disp = BitConverter.ToInt32(code, i + 3);
                ulong slot = unchecked(_base + rva + (ulong)(i + 7) + (ulong)(long)disp);
                if (!ValidPtr(slot)) continue;
                ulong klass;
                try { klass = U64(slot); } catch { continue; }
                if (!ValidPtr(klass)) continue;
                string kn = null;
                try { kn = KlassNameOfClass(klass); } catch { }
                if (kn == className) return klass;
            }
        }
        throw new InvalidOperationException("在静态锚点 " + key + " 的方法体里找不到类 " + className);
    }

    private List<Dictionary<string, object>> ReadParagon()
    {
        var result = new List<Dictionary<string, object>>();
        if (!_map.StaticAnchorRvas.TryGetValue("Paragon", out var rvas)) return result;
        if (!_map.StaticAnchorClass.TryGetValue("Paragon", out var paragonClass)) return result;
        foreach (var rva in rvas)
        {
            try
            {
                ulong klass = FindStaticKlassAt(paragonClass, rva);
                if (!ValidPtr(klass)) continue;
                ulong sf = U64(klass + (ulong)_map.StaticFieldsOffset);
                if (!ValidPtr(sf)) continue;
                ulong dict = U64(sf + (ulong)_map.ParagonLayout["staticDict"]);
                var (entries, count) = DictLayout(dict, "巅峰表", _map.ParagonMaxCount);
                var list = new List<Dictionary<string, object>>();
                int stride = _map.ParagonLayout["stride"];
                int keyOff = _map.ParagonLayout["key"];
                int valOff = _map.ParagonLayout["value"];
                int kMin = _map.ParagonStatRange[0], kMax = _map.ParagonStatRange[1];
                bool ok = true;
                for (int i = 0; i < count && ok; i++)
                {
                    ulong e = entries + (ulong)_map.ArrayData + (ulong)stride * (ulong)i;
                    if (I32(e) < -1) continue;
                    int stat = I32(e + (ulong)keyOff);
                    int pts = I32(e + (ulong)valOff);
                    if (stat < kMin || stat > kMax || pts <= 0 || pts > _map.ParagonMaxPoints) { ok = false; break; }
                    list.Add(new Dictionary<string, object> { ["stat"] = stat, ["points"] = pts });
                }
                if (ok) return list;
            }
            catch { }
        }
        return result;
    }

    private ulong FindStaticKlassAt(string className, ulong rva)
    {
        var code = Read(_base + rva, 256);
        for (int i = 0; i < code.Length - 7; i++)
        {
            bool pre = false;
            foreach (var p in RipPrefixes)
                if (code[i] == p[0] && code[i + 1] == p[1]) { pre = true; break; }
            if (!pre || !RipModRms.Contains(code[i + 2])) continue;
            int disp = BitConverter.ToInt32(code, i + 3);
            ulong slot = unchecked(_base + rva + (ulong)(i + 7) + (ulong)(long)disp);
            if (!ValidPtr(slot)) continue;
            ulong klass;
            try { klass = U64(slot); } catch { continue; }
            if (!ValidPtr(klass)) continue;
            string kn = null;
            try { kn = KlassNameOfClass(klass); } catch { }
            if (kn == className) return klass;
        }
        return 0;
    }

    private List<Dictionary<string, object>> ReadTalents(ulong player)
    {
        var result = new List<Dictionary<string, object>>();
        ulong dict = U64(player + (ulong)FieldOff("Player", "pvn"));
        if (!ValidPtr(dict)) return result;
        var (entries, count) = DictLayout(dict, "天赋点表", 256);
        for (int i = 0; i < count; i++)
        {
            ulong e = entries + (ulong)_map.ArrayData + (ulong)_map.DictEntryStride * (ulong)i;
            if (I32(e) < -1) continue;
            ulong key = U64(e + (ulong)_map.EntryKey);
            int points = I32(e + (ulong)_map.EntryValue);
            if (points <= 0) continue;
            var name = _talentNames.TryGetValue(key, out var nm) ? nm : "Talent_0x" + key.ToString("X");
            result.Add(new Dictionary<string, object> { ["name"] = name, ["points"] = points });
        }
        result.Sort((a, b) => string.CompareOrdinal((string)a["name"]!, (string)b["name"]!));
        return result;
    }

    /// <summary>
    /// 只读仆从管理器：名表 pkt、出战指针 pli、培养字典 pkw 和每只仆从的 jz 记录。
    /// 名称与技能标题保留游戏原始英文口径；等级与技能等级直接读记录，不按存档估算。
    /// </summary>
    private Dictionary<string, object> ReadMinions()
    {
        var result = new Dictionary<string, object>
        {
            ["active"] = new Dictionary<string, object>(),
            ["records"] = new List<Dictionary<string, object>>(),
        };
        ulong sm = FindSingleton("SlaveManager");
        var names = new Dictionary<ulong, string>();
        ulong nameDict = U64(sm + (ulong)FieldOff("SlaveManager", "pkt"));
        var (nameEntries, nameCount) = DictLayout(nameDict, "仆从名表", 512);
        for (int i = 0; i < nameCount; i++)
        {
            ulong e = nameEntries + (ulong)_map.ArrayData + (ulong)_map.DictEntryStride * (ulong)i;
            if (I32(e) < -1) continue;
            ulong key = U64(e + (ulong)_map.EntryKey), value = U64(e + (ulong)_map.EntryValue);
            if (!ValidPtr(key) || !ValidPtr(value)) continue;
            names[value] = WStr(key);
        }

        List<int> ReadLevels(ulong arr, string what, int max)
        {
            var levels = new List<int>();
            if (!ValidPtr(arr)) return levels;
            int len = I32(arr + (ulong)_map.ArrayLength);
            if (len < 0 || len > max) throw new InvalidOperationException(what + " 长度异常：" + len);
            for (int i = 0; i < len; i++)
                levels.Add(I32(arr + (ulong)_map.ArrayData + 4UL * (ulong)i));
            return levels;
        }

        string SlaveName(ulong data)
        {
            if (names.TryGetValue(data, out var nm)) return nm;
            return _itemNames.TryGetValue(data, out var other) ? other : (data == 0 ? "" : "未知仆从 " + data.ToString("X"));
        }

        Dictionary<string, object> ReadRecord(ulong data, ulong slaveData)
        {
            if (!ValidPtr(data)) return null;
            int level = I32(data + (ulong)FieldOff("SlaveManager.jz", "pke"));
            long xp = I64(data + (ulong)FieldOff("SlaveManager.jz", "pkf"));
            var passiveLevels = ReadLevels(U64(data + (ulong)FieldOff("SlaveManager.jz", "pkg")), "仆从被动等级", 64);
            var abilityLevels = ReadLevels(U64(data + (ulong)FieldOff("SlaveManager.jz", "pkh")), "仆从主动等级", 64);
            var passiveNames = new List<string>();
            var abilityNames = new List<string>();
            int rarity = -1;
            if (ValidPtr(slaveData))
            {
                rarity = I32(slaveData + (ulong)FieldOff("SlaveData", "Rarity"));
                foreach (var p in ReadObjArray(U64(slaveData + (ulong)FieldOff("SlaveData", "Passives")), "SlavePassive", 64))
                    passiveNames.Add(ValidPtr(p) ? WStr(U64(p + 24)) : "");
                foreach (var p in ReadObjArray(U64(slaveData + (ulong)FieldOff("SlaveData", "Abilities")), "AbilityData", 64))
                    abilityNames.Add(ValidPtr(p) ? WStr(U64(p + (ulong)FieldOff("AbilityData", "AbilityName"))) : "");
            }
            var passives = new List<Dictionary<string, object>>();
            for (int i = 0; i < passiveLevels.Count; i++)
                passives.Add(new Dictionary<string, object>
                {
                    ["index"] = i, ["level"] = passiveLevels[i],
                    ["title"] = i < passiveNames.Count ? passiveNames[i] : ""
                });
            var abilities = new List<Dictionary<string, object>>();
            for (int i = 0; i < abilityLevels.Count; i++)
                abilities.Add(new Dictionary<string, object>
                {
                    ["index"] = i, ["level"] = abilityLevels[i],
                    ["name"] = i < abilityNames.Count ? abilityNames[i] : ""
                });
            return new Dictionary<string, object>
            {
                ["name"] = SlaveName(slaveData), ["level"] = level, ["xp"] = xp, ["rarity"] = rarity,
                ["passives"] = passives, ["abilities"] = abilities,
            };
        }

        ulong active = U64(sm + (ulong)FieldOff("SlaveManager", "pli"));
        var records = new List<Dictionary<string, object>>();
        ulong progressDict = U64(sm + (ulong)FieldOff("SlaveManager", "pkw"));
        if (ValidPtr(progressDict))
        {
            var (entries, count) = DictLayout(progressDict, "仆从培养表", 512);
            for (int i = 0; i < count; i++)
            {
                ulong e = entries + (ulong)_map.ArrayData + (ulong)_map.DictEntryStride * (ulong)i;
                if (I32(e) < -1) continue;
                ulong data = U64(e + (ulong)_map.EntryKey), rec = U64(e + (ulong)_map.EntryValue);
                if (!ValidPtr(data) || !ValidPtr(rec)) continue;
                // 培养记录 jz 与静态 SlaveData 是两个对象；等级/经验来自前者，稀有度/技能名来自后者。
                var item = ReadRecord(rec, data);
                if (item == null) continue;
                // pkw 的键是 SlaveData 身份，值是 jz 培养记录；名称用键查，等级从值读。
                item["name"] = SlaveName(data);
                records.Add(item);
            }
        }
        records.Sort((a, b) => string.CompareOrdinal((string)a["name"], (string)b["name"]));
        result["records"] = records;
        if (ValidPtr(active))
        {
            // pkw 以 SlaveData 身份为键，名表把同一身份映射到英文名；记录已按该键填入名称。
            var activeRecord = records.FirstOrDefault(r => (string)r["name"] == SlaveName(active));
            if (activeRecord != null) result["active"] = activeRecord;
        }
        return result;
    }

    private Dictionary<string, object> ReadHeroData(ulong gm)
    {
        var result = new Dictionary<string, object>();
        ulong hero = U64(gm + (ulong)FieldOff("GameManager", "oqn"));
        if (!ValidPtr(hero)) return result;
        CheckKlass(hero, "HeroData");
        var abilities = new List<string>();
        foreach (var ap in ReadList(U64(hero + (ulong)FieldOff("HeroData", "Abilities"))))
        {
            if (!ValidPtr(ap)) continue;
            if (KlassName(ap) != "AbilityData") continue;
            var n = WStr(U64(ap + (ulong)FieldOff("AbilityData", "AbilityName")));
            if (n != "") abilities.Add(n);
        }
        result["heroName"] = WStr(U64(hero + (ulong)FieldOff("HeroData", "HeroName")));
        result["primaryStat"] = I32(hero + (ulong)FieldOff("HeroData", "PrimaryStat"));
        result["heroClass"] = I32(hero + (ulong)FieldOff("HeroData", "Class"));
        result["abilities"] = abilities;
        return result;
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
            string kn = null;
            try { kn = KlassNameOfClass(klass); } catch { }
            if (kn != className) continue;
            ulong sf = U64(klass + 0xB8);
            if (!ValidPtr(sf)) continue;
            ulong inst = U64(sf + (ulong)anchor.StaticOffset);
            if (!ValidPtr(inst)) continue;
            string nm = null;
            try { nm = KlassName(inst); } catch { }
            if (nm == className) return inst;
        }
        // 启动早期 il2cpp 尚在懒初始化：方法体本身和锚点正确，但类元数据暂未挂上。
        // 单独标记，供面板首次读取在有限时间内轮询；锚点/字段表缺失仍按真实版本错误处理。
        throw new GameNotReadyException($"在 {anchor.Method} 的方法体里找不到 {className} 的元数据用法槽（游戏版本不同？）");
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

    private string KlassNameOfClass(ulong klass)
    {
        if (!ValidPtr(klass)) return null;
        var np = U64(klass + 0x10);
        return ValidPtr(np) ? CStr(np, 64) : null;
    }

    private string KlassName(ulong obj)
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

    /// <summary>导入前置检查结果：Code ∈ no-process / access-denied / not-loaded / fingerprint / map-missing。</summary>
    public sealed class MemoryProbe
    {
        public bool Ok { get; }
        public string Code { get; }
        public int Pid { get; }
        public string Message { get; }
        public string Hint { get; }
        public string Note { get; }

        public MemoryProbe(bool ok, string code, int pid, string message, string hint = null, string note = null)
        {
            Ok = ok;
            Code = code;
            Pid = pid;
            Message = message;
            Hint = hint;
            Note = note;
        }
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
        // 活单例读取所需的结构常量（全部来自 memory-map.json 的 layout / staticAnchors）
        public int StaticFieldsOffset { get; set; } = 0xB8;
        public int ArrayLength { get; set; } = 0x18;
        public int ArrayData { get; set; } = 0x20;
        public int DictEntries { get; set; } = 0x18;
        public int DictCount { get; set; } = 0x20;
        public int DictEntryStride { get; set; } = 0x18;
        public int EntryKey { get; set; } = 0x8;
        public int EntryValue { get; set; } = 0x10;
        public string ItemNameCacheField { get; set; } = "pgw";
        public string TalentNameCacheField { get; set; } = "pgy";
        public int GeneratedItemsStaticOffset { get; set; }
        public int StatModifierSize { get; set; } = 0x1C;
        public int StatModifierStat { get; set; }
        public int StatModifierType { get; set; } = 4;
        public int StatModifierValue { get; set; } = 8;
        public Dictionary<string, string> StaticAnchorClass { get; set; } = new();
        public Dictionary<string, List<ulong>> StaticAnchorRvas { get; set; } = new();
        public Dictionary<string, int> ParagonLayout { get; set; } = new();
        public List<int> ParagonStatRange { get; set; } = new();
        public int ParagonMaxCount { get; set; } = 80;
        public int ParagonMaxPoints { get; set; } = 999;
        public Dictionary<int, string> EquipSlotNames { get; set; } = new();
        public Dictionary<int, int> EquipSlotTypeById { get; set; } = new();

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
            if (root.TryGetProperty("staticAnchors", out var sanchors))
                foreach (var p in sanchors.EnumerateObject())
                {
                    var el = p.Value;
                    if (el.TryGetProperty("klass", out var kl) && kl.ValueKind == JsonValueKind.String)
                        map.StaticAnchorClass[p.Name] = kl.GetString() ?? "";
                    var rvas = new List<ulong>();
                    if (el.TryGetProperty("rva", out var one)) rvas.Add(one.GetUInt64());
                    if (el.TryGetProperty("methods", out var ms) && ms.ValueKind == JsonValueKind.Array)
                        foreach (var m in ms.EnumerateArray())
                            if (m.TryGetProperty("rva", out var r2)) rvas.Add(r2.GetUInt64());
                    map.StaticAnchorRvas[p.Name] = rvas;
                    if (p.Name == "Paragon")
                    {
                        if (el.TryGetProperty("layout", out var pl) && pl.ValueKind == JsonValueKind.Object)
                            foreach (var q in pl.EnumerateObject()) map.ParagonLayout[q.Name] = q.Value.GetInt32();
                        if (el.TryGetProperty("statRange", out var sr) && sr.ValueKind == JsonValueKind.Array)
                            map.ParagonStatRange = sr.EnumerateArray().Select(x => x.GetInt32()).ToList();
                        if (el.TryGetProperty("maxCount", out var mc)) map.ParagonMaxCount = mc.GetInt32();
                        if (el.TryGetProperty("maxPoints", out var mp)) map.ParagonMaxPoints = mp.GetInt32();
                    }
                }
            if (root.TryGetProperty("layout", out var layout))
            {
                if (layout.TryGetProperty("il2cpp", out var il) && il.ValueKind == JsonValueKind.Object)
                {
                    int Get(string k, int d) => il.TryGetProperty(k, out var v) ? v.GetInt32() : d;
                    map.StaticFieldsOffset = Get("staticFields", map.StaticFieldsOffset);
                    map.ArrayLength = Get("arrayLength", map.ArrayLength);
                    map.ArrayData = Get("arrayData", map.ArrayData);
                    map.DictEntries = Get("dictEntries", map.DictEntries);
                    map.DictCount = Get("dictCount", map.DictCount);
                    map.DictEntryStride = Get("entryStridePtr", map.DictEntryStride);
                    map.EntryKey = Get("entryKey", map.EntryKey);
                    map.EntryValue = Get("entryValue", map.EntryValue);
                }
                if (layout.TryGetProperty("statModifier", out var sm) && sm.ValueKind == JsonValueKind.Object)
                {
                    if (sm.TryGetProperty("size", out var v)) map.StatModifierSize = v.GetInt32();
                    if (sm.TryGetProperty("stat", out v)) map.StatModifierStat = v.GetInt32();
                    if (sm.TryGetProperty("type", out v)) map.StatModifierType = v.GetInt32();
                    if (sm.TryGetProperty("value", out v)) map.StatModifierValue = v.GetInt32();
                }
                if (layout.TryGetProperty("generatedItems", out var gi) && gi.TryGetProperty("staticOffset", out var so))
                    map.GeneratedItemsStaticOffset = so.GetInt32();
                if (layout.TryGetProperty("saveSystem", out var sv) && sv.ValueKind == JsonValueKind.Object)
                {
                    if (sv.TryGetProperty("itemNameCacheField", out var v)) map.ItemNameCacheField = v.GetString() ?? map.ItemNameCacheField;
                    if (sv.TryGetProperty("talentNameCacheField", out v)) map.TalentNameCacheField = v.GetString() ?? map.TalentNameCacheField;
                }
                if (layout.TryGetProperty("equipSlots", out var eq) && eq.ValueKind == JsonValueKind.Object)
                {
                    if (eq.TryGetProperty("typeById", out var tb) && tb.ValueKind == JsonValueKind.Object)
                        foreach (var q in tb.EnumerateObject())
                            if (int.TryParse(q.Name, out var sid)) map.EquipSlotTypeById[sid] = q.Value.GetInt32();
                    if (eq.TryGetProperty("names", out var nm) && nm.ValueKind == JsonValueKind.Object)
                        foreach (var q in nm.EnumerateObject())
                            if (int.TryParse(q.Name, out var sid)) map.EquipSlotNames[sid] = q.Value.GetString() ?? "";
                }
            }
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
