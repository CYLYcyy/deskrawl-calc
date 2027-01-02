using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using DeskrawlProbe.Core;

namespace DeskrawlLab.App.Services;

public sealed partial class MemoryReader
{
    private static readonly Lazy<MemoryMap> PanelMap = new(MemoryMap.Load);
    private static readonly object PanelFingerprintGate = new();
    private static string _panelFingerprintPath;
    private static DateTime _panelFingerprintStampUtc;
    private static long _panelFingerprintLength;
    private static string _panelFingerprintSha;

    /// <summary>
    /// 供游戏内面板每秒轮询的轻量只读路径：进程/模块校验、GameManager→Player、HeroData、等级与当前生命/法力。
    /// 不读装备、背包、天赋、存档，也不做任何数值推导或写入。
    /// </summary>
    public static CharacterReadout ReadPanel()
    {
        using var reader = new MemoryReader(PanelMap.Value);
        return reader.ReadPanelCore();
    }

    private CharacterReadout ReadPanelCore()
    {
        if (!TryFindProcess(out _pid, out var msg)) throw new InvalidOperationException(msg);
        _h = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, false, _pid);
        if (_h == IntPtr.Zero)
            throw new Win32Exception(Marshal.GetLastWin32Error(), "打不开 Deskrawl 进程（权限不足）");
        if (Is32BitGameProcess(_pid))
            throw new InvalidOperationException("游戏进程是 32 位，不能用当前 memory-map 读取");

        var module = FindModule("GameAssembly.dll");
        _base = module.Base;
        var actualSha = VerifyPanelAssembly(module.FileName);
        if (!_map.AssemblySha256.Equals(actualSha, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException(
                "游戏版本不匹配：GameAssembly.dll 与内嵌 memory-map 的构建不一致（期望 " +
                _map.AssemblySha256[..16] + "…）");

        // 与完整快照相同的只读指针链；GameManager.PlayerCombatController.Player 是当前角色。
        var gm = FindSingleton("GameManager");
        var pcc = U64(gm + (ulong)FieldOff("GameManager", "PlayerCombatController"));
        CheckKlass(pcc, "PlayerCombatController");
        var player = U64(pcc + (ulong)FieldOff("PlayerCombatController", "Player"));
        CheckKlass(player, "Player");

        int level = ObscInt(player + (ulong)FieldOff("Character", "_level"));
        if (level < 1 || level > 200)
            throw new InvalidOperationException("值域校验失败：角色等级=" + level);

        var hero = U64(gm + (ulong)FieldOff("GameManager", "oqn"));
        CheckKlass(hero, "HeroData");
        var result = new CharacterReadout
        {
            Hero = WStr(U64(hero + (ulong)FieldOff("HeroData", "HeroName"))),
            Level = level
        };

        // Character.nku / nkv 是当前资源值；异常值按缺失处理，面板显示“部分缺失”。
        var health = I64(player + (ulong)FieldOff("Character", "nku"));
        if (ValidResource(health)) result.Health = health;
        var mana = I64(player + (ulong)FieldOff("Character", "nkv"));
        if (ValidResource(mana)) result.Mana = mana;
        return result;
    }

    private static bool ValidResource(long value) => value >= 0 && value <= 1_000_000_000_000L;

    /// <summary>
    /// 首次轮询仍完整校验 SHA-256 与大小；之后仅在路径、大小或修改时间变化时重新哈希，
    /// 避免每秒读取 67 MB 给战斗帧率添负担。完整快照 Read() 仍每次单独验证。
    /// </summary>
    private static string VerifyPanelAssembly(string path)
    {
        var info = new FileInfo(path);
        if (info.Length != PanelMap.Value.AssemblySize)
            throw new InvalidOperationException(
                "游戏版本不匹配：GameAssembly.dll 大小 " + info.Length + "B，期望 " + PanelMap.Value.AssemblySize + "B");
        lock (PanelFingerprintGate)
        {
            if (string.Equals(_panelFingerprintPath, path, StringComparison.OrdinalIgnoreCase) &&
                _panelFingerprintStampUtc == info.LastWriteTimeUtc &&
                _panelFingerprintLength == info.Length &&
                !string.IsNullOrEmpty(_panelFingerprintSha))
                return _panelFingerprintSha;

            var sha = Sha256OfFile(path);
            _panelFingerprintPath = path;
            _panelFingerprintStampUtc = info.LastWriteTimeUtc;
            _panelFingerprintLength = info.Length;
            _panelFingerprintSha = sha;
            return sha;
        }
    }
}
