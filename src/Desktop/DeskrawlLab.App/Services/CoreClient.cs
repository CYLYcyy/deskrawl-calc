using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace DeskrawlLab.App.Services;

/// <summary>
/// 引擎桥客户端：起一个 node 子进程跑 deskrawl-damage-lab/bridge.mjs，
/// 一行一条 JSON 收发。桌面端不实现任何算法，所有数值都来自引擎唯一实现。
/// </summary>
public sealed class CoreClient : IDisposable
{
    /// <summary>
    /// 出站序列化必须驼峰：引擎是 JS，读的是 `r.id`/`r.level`，
    /// 默认的 PascalCase 会被静默当成 undefined（症状是「选了符文但数字不变」）。
    /// 属性上写了 JsonPropertyName 的以属性为准，这里只是兜底。
    /// </summary>
    private static readonly JsonSerializerOptions Wire = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull,
    };

    private readonly SemaphoreSlim _gate = new(1, 1);
    private Process? _proc;
    private StreamWriter? _stdin;
    private StreamReader? _stdout;
    private int _seq;

    public string CoreDir { get; }
    public string NodePath { get; }
    public string EngineVersion { get; private set; } = "?";

    public event Action<string>? Log;

    private CoreClient(string coreDir, string nodePath)
    {
        CoreDir = coreDir;
        NodePath = nodePath;
    }

    public static CoreClient Create()
    {
        var coreDir = FindCoreDir() ?? throw new FileNotFoundException(
            "找不到引擎目录（deskrawl-damage-lab/bridge.mjs）。开发和运行时请保持仓库结构，或把 core\\ 放到程序旁边。");
        var node = FindNode(coreDir);
        return new CoreClient(coreDir, node);
    }

    private static string? FindCoreDir()
    {
        // 打包形态：<app>\core\bridge.mjs
        var local = Path.Combine(AppContext.BaseDirectory, "core");
        if (File.Exists(Path.Combine(local, "bridge.mjs"))) return local;

        // 开发形态：从 exe 往上找 deskrawl-damage-lab
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        for (int i = 0; i < 10 && dir != null; i++, dir = dir.Parent)
        {
            var cand = Path.Combine(dir.FullName, "deskrawl-damage-lab");
            if (File.Exists(Path.Combine(cand, "bridge.mjs"))) return cand;
        }
        return null;
    }

    private static string FindNode(string coreDir)
    {
        var bundled = Path.Combine(coreDir, "node.exe");
        if (File.Exists(bundled)) return bundled;
        var appBundled = Path.Combine(AppContext.BaseDirectory, "core", "node.exe");
        if (File.Exists(appBundled)) return appBundled;
        return "node"; // 交给 PATH
    }

    public Task StartAsync() => Task.Run(async () =>
    {
        var psi = new ProcessStartInfo
        {
            FileName = NodePath,
            Arguments = "bridge.mjs",
            WorkingDirectory = CoreDir,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardOutputEncoding = new UTF8Encoding(false),
            StandardErrorEncoding = new UTF8Encoding(false)
        };
        _proc = Process.Start(psi) ?? throw new InvalidOperationException("node 子进程启动失败");
        _stdin = _proc.StandardInput;
        _stdin.AutoFlush = true;
        _stdout = _proc.StandardOutput;
        _proc.ErrorDataReceived += (_, e) => { if (!string.IsNullOrWhiteSpace(e.Data)) Log?.Invoke("stderr: " + e.Data); };
        _proc.BeginErrorReadLine();

        // 首行是 ready 事件
        var first = await _stdout.ReadLineAsync().ConfigureAwait(false);
        if (first != null)
        {
            try
            {
                using var d = JsonDocument.Parse(first);
                if (d.RootElement.TryGetProperty("result", out var r) && r.TryGetProperty("version", out var v))
                    EngineVersion = v.GetString() ?? "?";
            }
            catch { /* 首行不是 JSON 就忽略，后面的调用会自己报错 */ }
        }
        Log?.Invoke($"引擎 {EngineVersion} 就绪（{NodePath} @ {CoreDir}）");
    });

    public async Task<JsonElement> CallAsync(string method, object? args = null)
    {
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            if (_proc == null || _proc.HasExited) throw new InvalidOperationException("引擎进程未运行");
            var id = ++_seq;
            var req = JsonSerializer.Serialize(new { id, method, @params = args ?? new { } }, Wire);
            await _stdin!.WriteLineAsync(req).ConfigureAwait(false);

            while (true)
            {
                var line = await _stdout!.ReadLineAsync().ConfigureAwait(false);
                if (line == null) throw new InvalidOperationException("引擎进程意外退出");
                if (line.Length == 0) continue;
                using var doc = JsonDocument.Parse(line);
                var root = doc.RootElement;
                if (root.TryGetProperty("event", out _)) continue;              // ready 之类
                if (!root.TryGetProperty("id", out var idEl) || idEl.GetInt32() != id) continue;
                if (root.TryGetProperty("ok", out var ok) && ok.GetBoolean())
                    return root.GetProperty("result").Clone();
                var err = root.TryGetProperty("error", out var e) ? e.GetString() : "未知错误";
                throw new InvalidOperationException(err);
            }
        }
        finally { _gate.Release(); }
    }

    public void Dispose()
    {
        try { if (_proc is { HasExited: false }) _proc.Kill(entireProcessTree: true); } catch { }
        _proc?.Dispose();
        _stdin?.Dispose();
        _stdout?.Dispose();
    }
}
