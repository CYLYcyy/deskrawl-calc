using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace DeskrawlLab.App.Services;

/// <summary>
/// 轻量配置指纹（强标记）：用于决定「是否值得做一次完整快照刷新」。
/// 只读角色等级、属性池原始条目、装备槽 uid / 强化 / 宝石、符文槽、巅峰、天赋点表、仆从等级与技能等级；
/// 不校验 DLL 哈希、不读背包/仓库/名称缓存/存档槽/生成物品全表，避免全量读取的开销。
/// 读到的标记只用于与上次比较，任何数值都不用于计算或展示。
/// </summary>
public sealed partial class MemoryReader
{
    private static readonly Lazy<MemoryMap> MarkMap = new Lazy<MemoryMap>(() => MemoryMap.Load());
    private static readonly object MarkGidGate = new object();
    private static Dictionary<string, ulong> _markGidCache = new Dictionary<string, ulong>();

    public static string ReadConfigMark()
    {
        using var r = new MemoryReader(MarkMap.Value);
        return r.ReadConfigMarkInternal();
    }

    /// <summary>uid → GeneratedItemData 指针；命中静态缓存不读表，遇到新 uid 才刷新一次生成物品表。</summary>
    private ulong MarkGid(string uid)
    {
        if (string.IsNullOrEmpty(uid)) return 0;
        lock (MarkGidGate)
        {
            if (_markGidCache.Count > 0 && _markGidCache.TryGetValue(uid, out var cached) && ValidPtr(cached)) return cached;
        }
        try { ReadGeneratedItems(); } catch { return 0; }
        lock (MarkGidGate)
        {
            _markGidCache = new Dictionary<string, ulong>(_uidToGid);
            return _markGidCache.TryGetValue(uid, out var gid) ? gid : 0;
        }
    }

    private static string ShaText(string s)
    {
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(s)));
    }

    private string ReadConfigMarkInternal()
    {
        if (!TryFindProcess(out _pid, out var msg)) throw new InvalidOperationException(msg);
        if (_h != IntPtr.Zero) { CloseHandle(_h); _h = IntPtr.Zero; }
        _h = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, false, _pid);
        if (_h == IntPtr.Zero)
            throw new Win32Exception(Marshal.GetLastWin32Error(), "打不开 Deskrawl 进程");
        if (Is32BitGameProcess(_pid))
            throw new InvalidOperationException("游戏进程架构不匹配（仅支持 64 位游戏进程）");
        var module = FindModule("GameAssembly.dll");
        _base = module.Base;

        var gm = FindSingleton("GameManager");
        var pcc = U64(gm + (ulong)FieldOff("GameManager", "PlayerCombatController"));
        CheckKlass(pcc, "PlayerCombatController");
        var player = U64(pcc + (ulong)FieldOff("PlayerCombatController", "Player"));
        CheckKlass(player, "Player");

        var sb = new StringBuilder(1024);
        sb.Append("lv=").Append(ObscInt(player + (ulong)FieldOff("Character", "_level")));
        sb.Append("|hero=0x").Append(U64(gm + (ulong)FieldOff("GameManager", "oqn")).ToString("X"));
        ulong pohAddr = player + (ulong)FieldOff(_map.HighestClass, _map.HighestField);
        sb.Append("|poh=").Append(F32(pohAddr).ToString("R")).Append(':').Append(Read(pohAddr + 4, 1)[0]);

        // 属性池：一次性读整个 entries 数组的原始字节做哈希（任何来源的属性变化都会改变它：
        // 装备词条/强化/宝石、天赋（含纯属性天赋）、巅峰、符文、精通 pvy 等）。
        foreach (var name in _map.PoolNames)
        {
            ulong dict = U64(player + (ulong)FieldOff("Player", name));
            sb.Append('|').Append(name).Append('=');
            if (!ValidPtr(dict)) { sb.Append("null"); continue; }
            int count = I32(dict + 0x20);
            sb.Append(count).Append(':');
            if (count > 0 && count <= 4096)
            {
                var entries = U64(dict + 0x18);
                if (ValidPtr(entries))
                    sb.Append(Convert.ToHexString(SHA256.HashData(Read(entries + 0x20, count * 0x38))));
            }
        }

        sb.Append("|eq=");
        AppendEquipMark(sb);
        sb.Append("|ru=");
        try
        {
            ulong rm = FindSingleton("RuneManager");
            var rps = ReadObjArray(U64(rm + (ulong)FieldOff("RuneManager", "pcc")), "RuneData", 16);
            var uids = ReadStrArray(U64(rm + (ulong)FieldOff("RuneManager", "pcd")), 16);
            int n = Math.Min(rps.Count, uids.Count);
            for (int i = 0; i < n; i++)
            {
                int level = 0;
                var gid = MarkGid(uids[i]);
                if (ValidPtr(gid)) level = I32(gid + (ulong)FieldOff("GeneratedItemData", "RuneLevel"));
                sb.Append(rps[i].ToString("X")).Append(':').Append(uids[i]).Append(':').Append(level).Append(';');
            }
        }
        catch { sb.Append("err"); }

        sb.Append("|pa=");
        try
        {
            var ps = ReadParagon().OrderBy(x => Convert.ToInt32(x["stat"]));
            foreach (var p in ps) sb.Append(p["stat"]).Append(':').Append(p["points"]).Append(';');
        }
        catch { sb.Append("err"); }

        sb.Append("|ta=");
        try
        {
            ulong dict = U64(player + (ulong)FieldOff("Player", "pvn"));
            if (ValidPtr(dict))
            {
                var (entries, count) = DictLayout(dict, "天赋点表", 256);
                var pairs = new List<string>();
                for (int i = 0; i < count; i++)
                {
                    ulong e = entries + (ulong)_map.ArrayData + (ulong)_map.DictEntryStride * (ulong)i;
                    if (I32(e) < -1) continue;
                    pairs.Add(U64(e + (ulong)_map.EntryKey).ToString("X") + ":" + I32(e + (ulong)_map.EntryValue));
                }
                pairs.Sort(StringComparer.Ordinal);
                sb.Append(string.Join(",", pairs));
            }
        }
        catch { sb.Append("err"); }

        // 仆从：活跃仆从 + 每只的等级/稀有度/技能等级（不含经验值：经验随战斗增长，不算配置变化）。
        sb.Append("|mi=");
        try
        {
            var mm = ReadMinions();
            var act = mm["active"] as Dictionary<string, object>;
            if (act != null) sb.Append(Convert.ToString(act["name"])).Append(':').Append(Convert.ToString(act["level"]));
            if (mm["records"] is List<Dictionary<string, object>> recs)
            {
                foreach (var rec in recs)
                {
                    sb.Append(';').Append(Convert.ToString(rec["name"])).Append(':').Append(Convert.ToString(rec["level"]))
                      .Append(':').Append(Convert.ToString(rec["rarity"]));
                    if (rec["passives"] is List<Dictionary<string, object>> ps)
                        foreach (var p in ps) sb.Append(',').Append(Convert.ToString(p["index"])).Append('=').Append(Convert.ToString(p["level"]));
                    if (rec["abilities"] is List<Dictionary<string, object>> ab)
                        foreach (var a in ab) sb.Append(',').Append(Convert.ToString(a["index"])).Append('=').Append(Convert.ToString(a["level"]));
                }
            }
        }
        catch { sb.Append("err"); }

        return ShaText(sb.ToString());
    }

    private void AppendEquipMark(StringBuilder sb)
    {
        try
        {
            ulong em = FindSingleton("EquipmentManager");
            ulong itemDict = U64(em + (ulong)FieldOff("EquipmentManager", "okl"));
            ulong uidDict = U64(em + (ulong)FieldOff("EquipmentManager", "okm"));
            var itemBySlot = new Dictionary<int, ulong>();
            if (ValidPtr(itemDict))
            {
                var (e, c) = DictLayout(itemDict, "装备槽位表", 32);
                for (int i = 0; i < c; i++)
                {
                    ulong p = e + (ulong)_map.ArrayData + (ulong)_map.DictEntryStride * (ulong)i;
                    if (I32(p) < -1) continue;
                    itemBySlot[I32(p + (ulong)_map.EntryKey)] = U64(p + (ulong)_map.EntryValue);
                }
            }
            var uidBySlot = new Dictionary<int, string>();
            if (ValidPtr(uidDict))
            {
                var (e, c) = DictLayout(uidDict, "装备 uid 表", 32);
                for (int i = 0; i < c; i++)
                {
                    ulong p = e + (ulong)_map.ArrayData + (ulong)_map.DictEntryStride * (ulong)i;
                    if (I32(p) < -1) continue;
                    uidBySlot[I32(p + (ulong)_map.EntryKey)] = WStr(U64(p + (ulong)_map.EntryValue));
                }
            }
            foreach (int slot in itemBySlot.Keys.Union(uidBySlot.Keys).OrderBy(x => x))
            {
                itemBySlot.TryGetValue(slot, out var item);
                uidBySlot.TryGetValue(slot, out var uid);
                uid ??= "";
                sb.Append(slot).Append('=').Append(item.ToString("X")).Append(':').Append(uid);
                var gid = MarkGid(uid);
                if (ValidPtr(gid))
                {
                    sb.Append(':').Append(I32(gid + (ulong)FieldOff("GeneratedItemData", "UpgradeLevel")))
                      .Append(':').Append(I32(gid + (ulong)FieldOff("GeneratedItemData", "RuneLevel")))
                      .Append(':').Append(I32(gid + (ulong)FieldOff("GeneratedItemData", "SocketCount")));
                    try
                    {
                        foreach (var g in ReadStrArray(U64(gid + (ulong)FieldOff("GeneratedItemData", "SocketedGemBaseIds")), 16))
                            sb.Append(',').Append(g);
                    }
                    catch { /* 宝石列表读不到时只用 uid/强化标记 */ }
                }
                sb.Append(';');
            }
        }
        catch { sb.Append("err"); }
    }
}
