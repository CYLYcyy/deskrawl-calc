using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace DeskrawlLab.App.Services;

/// <summary>
/// 读 Deskrawl 本地存档。
///
/// 存档格式（1.0.5 实测，155 KB 左右）：
///   [0..4)    魔数 "DDS2"
///   [4..36)   HMAC-SHA256(MacKey, 魔数 ‖ IV ‖ 密文)  —— 32 字节
///   [36..52)  IV                                     —— 16 字节
///   [52..)    AES-256-CBC / PKCS7 密文
/// 两把钥匙都是 SHA256(固定口令) 和 SHA256(固定口令 + "|mac")。
///
/// 这里只做「解开 + 指出哪个槽是本地角色」，**不解释任何数值**：
/// 数值怎么进计算由 bridge.mjs 的 cfgFromSave 决定，界面只负责把 Data 原样递过去。
/// </summary>
public static class SaveReader
{
    private const string Secret = "desktop-diablo-save-v1-CHANGE-ME";
    private static readonly byte[] Magic = Encoding.ASCII.GetBytes("DDS2");

    public sealed record SlotInfo(int Index, int Mode, string PlayerName, int Level, string Hero);

    /// <summary>Steam 默认安装位置。找不到时由调用方弹出文件选择器。</summary>
    public static IEnumerable<string> CandidatePaths()
    {
        var roots = new[]
        {
            @"C:\Program Files (x86)\Steam\steamapps\common\Deskrawl\Data\save.json",
            @"C:\Program Files\Steam\steamapps\common\Deskrawl\Data\save.json",
            @"D:\Steam\steamapps\common\Deskrawl\Data\save.json",
            @"D:\SteamLibrary\steamapps\common\Deskrawl\Data\save.json",
            @"E:\SteamLibrary\steamapps\common\Deskrawl\Data\save.json",
        };
        foreach (var r in roots) yield return r;
    }

    public static string? FindSaveFile()
    {
        foreach (var p in CandidatePaths())
        {
            try { if (File.Exists(p)) return p; } catch { /* 无权限就当不存在 */ }
        }
        return null;
    }

    /// <summary>解密后返回整份存档的 JSON 根元素（调用方负责 Dispose 掉文档）。</summary>
    public static JsonDocument LoadDecrypted(string path)
    {
        var raw = File.ReadAllBytes(path);
        if (raw.Length < 52) throw new InvalidDataException("存档太短，不是 Deskrawl 的存档。");
        for (var i = 0; i < 4; i++)
            if (raw[i] != Magic[i]) throw new InvalidDataException("存档没有 DDS2 头，可能不是这份存档。");

        var mac = new byte[32];
        Buffer.BlockCopy(raw, 4, mac, 0, 32);
        var iv = new byte[16];
        Buffer.BlockCopy(raw, 36, iv, 0, 16);
        var ct = new byte[raw.Length - 52];
        Buffer.BlockCopy(raw, 52, ct, 0, ct.Length);

        var macKey = SHA256.HashData(Encoding.UTF8.GetBytes(Secret + "|mac"));
        using (var hmac = new HMACSHA256(macKey))
        {
            hmac.TransformBlock(raw, 0, 4, null, 0);
            hmac.TransformBlock(iv, 0, iv.Length, null, 0);
            var calc = hmac.ComputeHash(ct);
            if (!CryptographicOperations.FixedTimeEquals(calc, mac))
                throw new InvalidDataException("存档校验失败（HMAC 不匹配），文件可能损坏或来自别的版本。");
        }

        var key = SHA256.HashData(Encoding.UTF8.GetBytes(Secret));
        using var aes = Aes.Create();
        aes.Key = key;
        aes.IV = iv;
        aes.Mode = CipherMode.CBC;
        aes.Padding = PaddingMode.PKCS7;
        var plain = aes.CreateDecryptor().TransformFinalBlock(ct, 0, ct.Length);
        return JsonDocument.Parse(plain);
    }

    /// <summary>列出所有槽位（只有 Mode==0 的本地槽有内容，联机槽是空壳）。</summary>
    public static List<SlotInfo> ListSlots(JsonDocument doc)
    {
        var list = new List<SlotInfo>();
        if (!doc.RootElement.TryGetProperty("LocalSlots", out var slots)) return list;
        var i = 0;
        foreach (var s in slots.EnumerateArray())
        {
            var mode = s.TryGetProperty("Mode", out var m) ? m.GetInt32() : -1;
            var name = s.TryGetProperty("PlayerName", out var n) ? (n.GetString() ?? "") : "";
            var lvl = 0;
            var hero = "";
            if (s.TryGetProperty("Data", out var d) && d.ValueKind == JsonValueKind.Object)
            {
                if (d.TryGetProperty("Level", out var l)) lvl = l.GetInt32();
                if (d.TryGetProperty("SelectedHero", out var h)) hero = h.GetString() ?? "";
            }
            list.Add(new SlotInfo(i, mode, name, lvl, hero));
            i++;
        }
        return list;
    }

    /// <summary>取某个槽的 Data 原始 JSON（克隆出来，脱离 JsonDocument 生命周期）。</summary>
    public static JsonElement DataOf(JsonDocument doc, int index)
    {
        if (!doc.RootElement.TryGetProperty("LocalSlots", out var slots))
            throw new InvalidDataException("存档里没有 LocalSlots。");
        var i = 0;
        foreach (var s in slots.EnumerateArray())
        {
            if (i == index)
            {
                if (!s.TryGetProperty("Data", out var d) || d.ValueKind != JsonValueKind.Object)
                    throw new InvalidDataException($"第 {index + 1} 个槽位是空的。");
                return d.Clone();
            }
            i++;
        }
        throw new InvalidDataException($"存档里没有第 {index + 1} 个槽位。");
    }
}
