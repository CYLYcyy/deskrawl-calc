using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Serialization;
using DeskrawlLab.App.Models;

namespace DeskrawlLab.App.Services;

/// <summary>
/// 构筑存档：把「当前构筑」整体存成一个 JSON，随时切回。
///
/// 为什么不复用游戏的存档、也不写数据库：
/// - 计算器的构筑跟游戏存档不是一回事（用户可以试「如果换掉这枚戒指会怎样」，那不该回写游戏）；
/// - 构筑就几十个字段，一个 JSON 数组足够，SQLite 只会多一个要维护的依赖；
/// - 文件落在 %APPDATA%，卸载/清缓存时用户自己能找到。
/// </summary>
public sealed class BuildStore
{
    public sealed class Snapshot
    {
        public string Name { get; set; } = "";
        public string SavedAt { get; set; } = "";

        public string ClassKey { get; set; } = "warrior";
        public string Element { get; set; } = "physical";
        public string PrimaryType { get; set; } = "strength";
        public int Ilvl { get; set; } = 700;
        public string Rarity { get; set; } = "legendary";
        public string EnemyId { get; set; } = "boss";
        public Dictionary<string, bool> States { get; set; } = new();
        public int? CritHit { get; set; }
        public double? Stacks { get; set; }
        public int BrittleStacks { get; set; }
        public string BuffCombat { get; set; } = "";
        public string BuffUtil { get; set; } = "";

        // 各页面自己的片段。用可空 + 具体类型，读回来能直接塞回 LabSession.Extras。
        public GearBuildDto? GearBuild { get; set; }
        public JsonElement? GearPanel { get; set; }
        public List<RunePickDto>? Runes { get; set; }
        public Dictionary<string, int>? SkillLevels { get; set; }
        public JsonElement? Talents { get; set; }
        /// <summary>池是游戏最终值（内存导入）：载回后不得再叠 runes/talents。</summary>
        public bool PoolsFinal { get; set; }
        // 活内存快照与导入展示：保存后仍能重开强化换算、背包/仓库等，不把原始池摊成公式装备。
        public JsonElement? ImportPayload { get; set; }
        public Dictionary<string, int>? GearUpgradeEdits { get; set; }
        public JsonElement? ImportEquipped { get; set; }
        public JsonElement? ImportInventory { get; set; }
        public JsonElement? ImportStorage { get; set; }
        public List<RunePickDto>? ImportRunes { get; set; }
        public JsonElement? ImportTalents { get; set; }
        public JsonElement? ImportParagon { get; set; }
        public JsonElement? ImportInfo { get; set; }
        public JsonElement? LiveState { get; set; }

        /// <summary>存档里没填的字段名，供界面提示「这份存档缺什么」。</summary>
        [JsonIgnore] public List<string> Missing = new();
    }

    private static readonly JsonSerializerOptions Opt = new()
    {
        WriteIndented = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        PropertyNameCaseInsensitive = true,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    /// <summary>
    /// 存档目录。优先 %APPDATA%（把自己当正式软件），写不进去就退到程序目录旁边的 data\。
    /// 必须两个都试：有些环境（受限账户、被沙箱托管的父进程）会把用户目录整个挡掉，
    /// 此时程序不该崩，也不该静默丢数据，而是换个能写的地方并在界面上说清楚。
    /// </summary>
    public string Dir { get; }

    public string FilePath => Path.Combine(Dir, "builds.json");

    /// <summary>最近一次写盘的错误。null = 一切正常。</summary>
    public string? LastError { get; private set; }

    public BuildStore()
    {
        Dir = PrepareDir(
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "DeskrawlLab"),
                () => AppContext.BaseDirectory)
              ?? AppContext.BaseDirectory;
    }

    private static string? PrepareDir(string preferred, Func<string> fallback)
    {
        if (TryProbe(preferred)) return preferred;
        var alt = Path.Combine(fallback(), "data");
        return TryProbe(alt) ? alt : null;
    }

    /// <summary>真写一个小文件才算数：只 CreateDirectory 在受限账户下也会「成功」。</summary>
    private static bool TryProbe(string dir)
    {
        try
        {
            Directory.CreateDirectory(dir);
            var probe = Path.Combine(dir, ".writable");
            File.WriteAllText(probe, "1");
            File.Delete(probe);
            return true;
        }
        catch { return false; }
    }

    public List<Snapshot> LoadAll()
    {
        try
        {
            if (!File.Exists(FilePath)) return new List<Snapshot>();
            var json = File.ReadAllText(FilePath);
            var list = JsonSerializer.Deserialize<List<Snapshot>>(json, Opt);
            return list ?? new List<Snapshot>();
        }
        catch
        {
            // 存档损坏不能让程序起不来：当作没有，并且保留坏文件让用户能找回。
            try { File.Copy(FilePath, FilePath + ".broken", true); } catch { }
            return new List<Snapshot>();
        }
    }

    private bool WriteAll(List<Snapshot> list)
    {
        try
        {
            Directory.CreateDirectory(Dir);
            var tmp = FilePath + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(list, Opt));
            File.Move(tmp, FilePath, true);   // 先写临时再替换，避免写一半断电留下半个文件
            LastError = null;
            return true;
        }
        catch (Exception ex)
        {
            LastError = ex.Message;
            return false;
        }
    }

    /// <summary>同名覆盖：用户再存一次「我的法师」应该是更新，不是变成两条。</summary>
    public bool Save(Snapshot snap)
    {
        var list = LoadAll();
        list.RemoveAll(x => string.Equals(x.Name, snap.Name, StringComparison.Ordinal));
        list.Insert(0, snap);
        return WriteAll(list);
    }

    public bool Delete(string name)
    {
        var list = LoadAll();
        list.RemoveAll(x => string.Equals(x.Name, name, StringComparison.Ordinal));
        return WriteAll(list);
    }

    /// <summary>当前会话 → 快照（深拷贝那些可变片段，避免存完之后用户再改装备把存档改了）。</summary>
    public static Snapshot Capture(LabSession s, string name)
    {
        var snap = new Snapshot
        {
            Name = name,
            SavedAt = DateTime.Now.ToString("yyyy-MM-dd HH:mm"),
            ClassKey = s.ClassKey,
            Element = s.Element,
            PrimaryType = s.PrimaryType,
            Ilvl = s.Ilvl,
            Rarity = s.Rarity,
            EnemyId = s.EnemyId,
            States = s.States.ToDictionary(k => k.Key, v => v.Value),
            CritHit = s.CritHit,
            Stacks = s.Stacks,
            BrittleStacks = s.BrittleStacks,
            BuffCombat = s.BuffCombat,
            BuffUtil = s.BuffUtil,
        };

        if (s.Extras.TryGetValue("gearBuild", out var gb) && gb is GearBuildDto build)
            snap.GearBuild = DeepClone(build);
        if (s.Extras.TryGetValue("poolsFinal", out var pf) && pf is bool pfb) snap.PoolsFinal = pfb;
        if (s.Extras.TryGetValue("gearPanel", out var gp) && gp is JsonElement panel)
            snap.GearPanel = panel.Clone();
        snap.ImportPayload = ExtraJson(s, "importPayload");
        snap.ImportEquipped = ExtraJson(s, "importEquipped");
        snap.ImportInventory = ExtraJson(s, "importInventory");
        snap.ImportStorage = ExtraJson(s, "importStorage");
        if (s.Extras.TryGetValue("importRunes", out var ir))
        {
            if (ir is List<RunePickDto> typedImport)
                snap.ImportRunes = typedImport.Select(r => new RunePickDto { Id = r.Id, Level = r.Level }).ToList();
            else if (ir is JsonElement irEl)
                snap.ImportRunes = JsonSerializer.Deserialize<List<RunePickDto>>(irEl.GetRawText(), Opt);
        }
        snap.ImportTalents = ExtraJson(s, "importTalents");
        snap.ImportParagon = ExtraJson(s, "importParagon");
        snap.ImportInfo = ExtraJson(s, "importInfo");
        snap.LiveState = ExtraJson(s, "liveState");
        if (s.Extras.TryGetValue("gearUpgradeEdits", out var gu) && gu is Dictionary<string, int> up)
            snap.GearUpgradeEdits = new Dictionary<string, int>(up);
        // 符文有两代写法：早期导入存的是 Dictionary 列表，符文页存的是 RunePickDto。两种都收，别丢数据。
        if (s.Extras.TryGetValue("runes", out var rn))
        {
            if (rn is List<RunePickDto> typed)
                snap.Runes = typed.Select(r => new RunePickDto { Id = r.Id, Level = r.Level }).ToList();
            else if (rn is IEnumerable<Dictionary<string, object?>> legacy)
                snap.Runes = legacy
                    .Where(d => d.TryGetValue("id", out var id) && id is string && (string)id != "")
                    .Select(d => new RunePickDto
                    {
                        Id = (string)d["id"]!,
                        Level = d.TryGetValue("level", out var lv) && lv is int n ? n : 1,
                    }).ToList();
        }
        if (s.Extras.TryGetValue("skillLevels", out var sl) && sl is Dictionary<string, int> levels)
            snap.SkillLevels = new Dictionary<string, int>(levels);
        if (s.Extras.TryGetValue("talents", out var tl) && tl is JsonElement tal)
            snap.Talents = tal.Clone();

        return snap;
    }

    /// <summary>快照 → 当前会话。不碰 Core：调用方负责加载职业的技能列表并重算。</summary>
    public static void Apply(Snapshot snap, LabSession s)
    {
        var clsChanged = !string.Equals(s.ClassKey, snap.ClassKey, StringComparison.Ordinal);

        s.ClassKey = snap.ClassKey;
        s.Element = snap.Element;
        s.PrimaryType = snap.PrimaryType;
        s.Ilvl = snap.Ilvl;
        s.Rarity = snap.Rarity;
        s.EnemyId = snap.EnemyId;
        s.States.Clear();
        foreach (var kv in snap.States) s.States[kv.Key] = kv.Value;
        s.CritHit = snap.CritHit;
        s.Stacks = snap.Stacks;
        s.BrittleStacks = snap.BrittleStacks;
        s.BuffCombat = snap.BuffCombat;
        s.BuffUtil = snap.BuffUtil;

        // 先清干净再装，避免「载入的存档没有天赋」时还留着上一份的天赋。
        s.Extras.Remove("gearBuild");
        s.Extras.Remove("gearPanel");
        s.Extras.Remove("runes");
        s.Extras.Remove("skillLevels");
        s.Extras.Remove("talents");
        s.Extras.Remove("poolsFinal");
        if (snap.PoolsFinal) s.Extras["poolsFinal"] = true;

        if (snap.GearBuild != null) s.Extras["gearBuild"] = DeepClone(snap.GearBuild);
        if (snap.GearPanel is JsonElement panel) s.Extras["gearPanel"] = panel.Clone();
        if (snap.Runes is { Count: > 0 }) s.Extras["runes"] = snap.Runes;
        if (snap.SkillLevels is { Count: > 0 }) s.Extras["skillLevels"] = snap.SkillLevels;
        if (snap.Talents is JsonElement talents) s.Extras["talents"] = talents.Clone();
        RestoreExtra(s, "importPayload", snap.ImportPayload);
        RestoreExtra(s, "importEquipped", snap.ImportEquipped);
        RestoreExtra(s, "importInventory", snap.ImportInventory);
        RestoreExtra(s, "importStorage", snap.ImportStorage);
        s.Extras.Remove("importRunes"); s.Extras.Remove("importedRunesBase");
        if (snap.ImportRunes is { Count: > 0 })
        {
            var imported = snap.ImportRunes.Select(r => new RunePickDto { Id = r.Id, Level = r.Level }).ToList();
            s.Extras["importRunes"] = imported.Select(r => new RunePickDto { Id = r.Id, Level = r.Level }).ToList();
            s.Extras["importedRunesBase"] = imported.Select(r => new RunePickDto { Id = r.Id, Level = r.Level }).ToList();
        }
        RestoreExtra(s, "importTalents", snap.ImportTalents);
        RestoreExtra(s, "importParagon", snap.ImportParagon);
        RestoreExtra(s, "importInfo", snap.ImportInfo);
        RestoreExtra(s, "liveState", snap.LiveState);
        s.Extras.Remove("gearUpgradeEdits");
        if (snap.GearUpgradeEdits is { Count: > 0 })
            s.Extras["gearUpgradeEdits"] = new Dictionary<string, int>(snap.GearUpgradeEdits);

        snap.Missing = new List<string>();
        if (snap.GearBuild == null && snap.GearPanel == null) snap.Missing.Add("装备");
        if (snap.Runes == null || snap.Runes.Count == 0) snap.Missing.Add("符文");

        _ = clsChanged;
        s.Notify();
    }

    private static T DeepClone<T>(T value) =>
        JsonSerializer.Deserialize<T>(JsonSerializer.Serialize(value, Opt), Opt)!;

    private static JsonElement? ExtraJson(LabSession s, string key)
    {
        if (!s.Extras.TryGetValue(key, out var raw) || raw == null) return null;
        return raw is JsonElement el ? el.Clone() : JsonSerializer.SerializeToElement(raw, Opt);
    }

    private static void RestoreExtra(LabSession s, string key, JsonElement? value)
    {
        if (value is JsonElement el) s.Extras[key] = el.Clone(); else s.Extras.Remove(key);
    }
}
