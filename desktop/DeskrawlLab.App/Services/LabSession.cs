using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using DeskrawlLab.App.Models;

namespace DeskrawlLab.App.Services;

/// <summary>一份「当前构筑」的共享状态：多个页面共用同一套选择，改一次到处生效。</summary>
public sealed class LabSession
{
    public CoreClient Core { get; }
    public MetaDto Meta { get; private set; } = new();

    public string ClassKey { get; set; } = "warrior";
    public string Element { get; set; } = "physical";
    public string PrimaryType { get; set; } = "strength";
    public int Ilvl { get; set; } = 700;
    public string Rarity { get; set; } = "legendary";
    public string EnemyId { get; set; } = "boss";
    public Dictionary<string, bool> States { get; } = new();
    public int? CritHit { get; set; }
    /// <summary>多实例技能的逐段暴击：技能 id → 每段 -1 跟随全局 / 1 暴击 / 0 未暴击。
    /// 与 web 的 state.partCrit 同形；空数组等于「整发同判」。</summary>
    public Dictionary<string, int[]> PartCrit { get; } = new();
    /// <summary>施放次序型技能的「第几次施放」（1 基，缺省 1 = 普通形态）。引擎按 cycle.every 判定是否换成强化形态。</summary>
    public int CastIndex { get; set; } = 1;
    public double? Stacks { get; set; }
    public int BrittleStacks { get; set; }
    /// <summary>「这一次触发了什么」：传奇 id → 0/1。概率型增益必须由用户确认，绝不乘覆盖率。</summary>
    public Dictionary<string, int> Triggers { get; } = new();
    public string BuffCombat { get; set; } = "";
    public string BuffUtil { get; set; } = "";

    /// <summary>
    /// 各页面自己拥有的构筑片段（装备 12 件 / 六个符文 / 天赋点）。
    /// 放在这里而不是每个页面各存一份，是因为「当前构筑」只有一个：
    /// 装备页改了武器、单跳页必须立刻用新武器算。页面只写自己那一格，互不覆盖。
    /// </summary>
    public Dictionary<string, object?> Extras { get; } = new();

    /// <summary>当前这份构筑从哪来（常驻条显示用）：合成怪默认 / 游戏内存 / 存档导入 / 某份构筑。</summary>
    public string BuildSource { get; private set; } = "合成怪（默认）";
    public event System.Action? SourceChanged;

    public void SetBuildSource(string text)
    {
        if (string.IsNullOrWhiteSpace(text) || text == BuildSource) return;
        BuildSource = text;
        SourceChanged?.Invoke();
    }

    public void SetExtra(string key, object? value)
    {
        if (value == null) Extras.Remove(key); else Extras[key] = value;
        // 面板通道（存档导入的实测面板）与装备页（公式生成的 gearBuild）互斥：
        // 桥里 gearPanel 优先，所以用户一动装备页就必须把导入面板清掉，
        // 否则他会「改了装备但数字不变」，看起来像 bug。
        if (key == "gearBuild" && value != null) Extras.Remove("gearPanel");
        Notify();
    }

    public event System.Action? ConfigChanged;

    public LabSession(CoreClient core) { Core = core; }

    public async Task LoadMetaAsync()
    {
        var el = await Core.CallAsync("meta");
        Meta = Json.To<MetaDto>(el) ?? new MetaDto();
        var cls = Meta.Classes.FirstOrDefault(c => c.Key == ClassKey) ?? Meta.Classes.FirstOrDefault();
        if (cls != null)
        {
            ClassKey = cls.Key;
            Element = cls.Element;
            PrimaryType = cls.PrimaryType;
        }
        States.Clear();
        foreach (var k in Meta.StateKeys) States[k] = true;   // 缺省全开 = 上限参照
        Notify();
    }

    public void Notify() => ConfigChanged?.Invoke();

    /// <summary>Extras 里属于「计算输入」的白名单（展示数据不在其列，永远不进 calc 参数）。</summary>
    private static readonly string[] CalcExtraKeys = { "gearBuild", "gearPanel", "runes", "skillLevels", "talents", "importedRunesBase", "triggerRates" };

    /// <summary>
    /// 当前构筑 → bridge 参数（null 表示「不指定」，由引擎按默认推）。
    /// **白名单**：会话字段 + <see cref="CalcExtraKeys"/>；展示用的 Extras（importInfo / importEquipped /
    /// importInventory / importStorage / importParagon …）一律不传——不再 foreach Extras 全量透传。
    /// 内存导入（poolsFinal）：7 池是游戏最终值，已含符文/天赋/巅峰 → runes/talents 只用于界面展示，不进计算。
    /// </summary>
    public Dictionary<string, object?> ToParams()
    {
        var p = new Dictionary<string, object?>
        {
            ["classKey"] = ClassKey,
            ["element"] = Element,
            ["primaryType"] = PrimaryType,
            ["ilvl"] = Ilvl,
            ["rarity"] = Rarity,
            ["enemyId"] = EnemyId,
            ["states"] = States.ToDictionary(k => k.Key, v => v.Value ? 1 : 0),
            ["critHit"] = CritHit,
            ["stacks"] = Stacks,
            ["brittleStacks"] = BrittleStacks,
            ["triggers"] = Triggers.Count == 0 ? null : Triggers.ToDictionary(k => k.Key, v => (object)v.Value),
            ["buffs"] = new { combat = BuffCombat, util = BuffUtil }
        };
        var poolsFinal = Extras.TryGetValue("poolsFinal", out var pf) && pf is true;
        foreach (var key in CalcExtraKeys)
        {
            if (poolsFinal && key == "talents") continue;
            if (Extras.TryGetValue(key, out var v) && v != null) p[key] = v;
        }
        return p;
    }

    /// <summary>技能相关的调用统一入口：单跳、全技能、装备对拍都必须带同一套技能上下文。</summary>
    public Dictionary<string, object?> ToSkillParams(string skillId)
    {
        var p = ToParams();
        p["skillId"] = skillId;
        if (CastIndex > 1) p["castIndex"] = CastIndex;
        if (PartCrit.TryGetValue(skillId, out var pc) && pc != null && pc.Length > 0)
            p["critParts"] = pc.Select(v => (object)v).ToArray();
        return p;
    }

    public async Task<CalcResultDto> CalcAsync(string skillId)
    {
        var p = ToSkillParams(skillId);
        var el = await Core.CallAsync("calc", p);
        return Json.To<CalcResultDto>(el) ?? new CalcResultDto();
    }

    public async Task<AllSkillsResultDto> AllSkillsAsync()
    {
        var el = await Core.CallAsync("allSkills", ToParams());
        return Json.To<AllSkillsResultDto>(el) ?? new AllSkillsResultDto();
    }

    public async Task<List<SkillDto>> SkillsAsync(string classKey)
    {
        var el = await Core.CallAsync("skills", new { classKey });
        return Json.To<List<SkillDto>>(el) ?? new List<SkillDto>();
    }

    /// <summary>
    /// 对拍卡：把存档里的真实角色交给引擎，在「十个状态全关、静电 0 层」的干净条件下
    /// 算这一发的白字 / 暴击 / 期望。界面只显示区间，不参与计算。
    /// 传的是解密后的槽位 Data（不是路径）——路径在 SaveReader 里就该被解开。
    /// </summary>
    public async Task<CalibrateCardDto> CalibrateAsync(System.Text.Json.JsonElement data, string skillId)
    {
        var el = await Core.CallAsync("calibrate", new { save = data, skillId });
        return Json.To<CalibrateCardDto>(el) ?? new CalibrateCardDto();
    }

    public sealed record ImportSummary(
        string ClassKey, string Hero, int Level, string Element,
        int RuneCount, int SkillCount, int EquipCount, IReadOnlyList<string> Warnings,
        int InventoryCount = 0, int StorageCount = 0, string Mode = "", string SnapshotTime = "");

    /// <summary>
    /// 把存档里的一个角色灌进当前构筑（cfgFromSave）。
    /// </summary>
    public Task<ImportSummary?> ImportFromSaveAsync(System.Text.Json.JsonElement data) =>
        ImportCoreAsync("cfgFromSave", new Dictionary<string, object?> { ["save"] = data });

    /// <summary>
    /// 把游戏活进程里的当前角色灌进当前构筑（cfgFromMemory）。
    /// payload 是 MemoryReader 组好的快照（bases / 7 池 / 转换表 / 活内存 SaveData 同形对象）。
    /// 数值一个都不在 C# 算：面板重建在 bridge，这里只负责「调用 + 套回会话」。
    /// </summary>
    public async Task<ImportSummary?> ImportFromMemoryAsync(object memoryPayload)
    {
        var result = await ImportCoreAsync("cfgFromMemory", new Dictionary<string, object?> { ["memory"] = memoryPayload });
        if (result != null)
        {
            // 只留原始只读快照与用户调过的强化等级；每次重算都由 bridge 从原始池重放，不在 C# 算数值。
            Extras["importPayload"] = memoryPayload;
            Extras["gearUpgradeEdits"] = new Dictionary<string, int>();
        }
        return result;
    }

    /// <summary>活内存导入后的装备强化等级：写回原始快照的派生配置，引擎重算 gear，不碰游戏内存。</summary>
    public async Task<bool> SetImportedUpgradeAsync(string uid, int level)
    {
        if (string.IsNullOrEmpty(uid) || !Extras.TryGetValue("importPayload", out var payload) || payload == null) return false;
        var edits = Extras.TryGetValue("gearUpgradeEdits", out var e) && e is Dictionary<string, int> old
            ? new Dictionary<string, int>(old) : new Dictionary<string, int>();
        edits[uid] = level;
        var el = await Core.CallAsync("cfgFromMemory", new Dictionary<string, object?>
        {
            ["memory"] = payload,
            ["gearUpgradeEdits"] = edits
        });
        if (el.ValueKind != System.Text.Json.JsonValueKind.Object) return false;
        if (el.TryGetProperty("gear", out var gear) && gear.ValueKind == System.Text.Json.JsonValueKind.Object)
            Extras["gearPanel"] = gear.Clone();
        if (el.TryGetProperty("equipped", out var eq) && eq.ValueKind == System.Text.Json.JsonValueKind.Array)
            Extras["importEquipped"] = eq.Clone();
        if (el.TryGetProperty("liveState", out var ls) && ls.ValueKind == System.Text.Json.JsonValueKind.Object)
            Extras["liveState"] = ls.Clone();
        if (el.TryGetProperty("warnings", out var ws) && ws.ValueKind == System.Text.Json.JsonValueKind.Array)
            ImportWarnings = ws.EnumerateArray().Where(x => x.ValueKind == System.Text.Json.JsonValueKind.String)
                .Select(x => x.GetString() ?? "").ToList();
        Extras["gearUpgradeEdits"] = edits;
        Notify();
        return true;
    }

    public IReadOnlyList<string> ImportWarnings { get; private set; } = Array.Empty<string>();
    public int UpgradeMax { get; private set; } = 13;

    private async Task<ImportSummary?> ImportCoreAsync(string method, Dictionary<string, object?> args)
    {
        var el = await Core.CallAsync(method, args);
        if (el.ValueKind != System.Text.Json.JsonValueKind.Object) return null;

        string Str(string name) =>
            el.TryGetProperty(name, out var v) && v.ValueKind == System.Text.Json.JsonValueKind.String
                ? (v.GetString() ?? "") : "";
        int Int(string name) =>
            el.TryGetProperty(name, out var v) && v.ValueKind == System.Text.Json.JsonValueKind.Number
                ? v.GetInt32() : 0;
        if (Int("upgradeMax") > 0) UpgradeMax = Int("upgradeMax");
        ImportWarnings = Array.Empty<string>();

        var classKey = Str("classKey");
        if (!string.IsNullOrEmpty(classKey) && Meta.Classes.Any(c => c.Key == classKey)) ClassKey = classKey;
        var element = Str("element");
        if (!string.IsNullOrEmpty(element)) Element = element;
        var primary = Str("primaryType");
        if (!string.IsNullOrEmpty(primary)) PrimaryType = primary;

        var warnings = new List<string>();
        if (el.TryGetProperty("warnings", out var w) && w.ValueKind == System.Text.Json.JsonValueKind.Array)
            foreach (var x in w.EnumerateArray()) if (x.ValueKind == System.Text.Json.JsonValueKind.String) warnings.Add(x.GetString()!);

        var runes = new List<RunePickDto>();
        if (el.TryGetProperty("runes", out var rs) && rs.ValueKind == System.Text.Json.JsonValueKind.Array)
        {
            foreach (var r in rs.EnumerateArray())
            {
                var id = r.TryGetProperty("id", out var i) ? i.GetString() : null;
                if (string.IsNullOrEmpty(id)) continue;
                var lv = r.TryGetProperty("level", out var l) && l.ValueKind == System.Text.Json.JsonValueKind.Number ? l.GetInt32() : 1;
                runes.Add(new RunePickDto { Id = id, Level = Math.Clamp(lv, 1, 6) });
            }
        }

        var skillLevels = new Dictionary<string, int>();
        if (el.TryGetProperty("skillLevels", out var sl) && sl.ValueKind == System.Text.Json.JsonValueKind.Object)
            foreach (var p in sl.EnumerateObject())
                if (p.Value.ValueKind == System.Text.Json.JsonValueKind.Number) skillLevels[p.Name] = p.Value.GetInt32();

        var equips = 0;
        if (el.TryGetProperty("equipped", out var eq) && eq.ValueKind == System.Text.Json.JsonValueKind.Array)
            equips = eq.GetArrayLength();

        // 活内存导入：符文属性已经聚合进 7 个池，再传 runes 会被引擎重复叠加 →
        // 计算态 Extras["runes"] 必须为空，展示态单独放 importRunes（RunesView 优先读它）。
        var isLiveMode = el.TryGetProperty("liveState", out var liveStateEl) && liveStateEl.ValueKind == System.Text.Json.JsonValueKind.Object;
        if (isLiveMode && el.TryGetProperty("skillLevelsBase", out var baseSl) && baseSl.ValueKind == System.Text.Json.JsonValueKind.Object)
        {
            skillLevels.Clear();
            foreach (var p in baseSl.EnumerateObject())
                if (p.Value.ValueKind == System.Text.Json.JsonValueKind.Number) skillLevels[p.Name] = p.Value.GetInt32();
        }
        var displayRunes = new List<RunePickDto>();
        var runeCount = runes.Count;
        if (el.TryGetProperty("runeDisplay", out var rd) && rd.ValueKind == System.Text.Json.JsonValueKind.Array)
        {
            foreach (var r in rd.EnumerateArray())
            {
                var id = r.TryGetProperty("id", out var i) ? i.GetString() : null;
                if (string.IsNullOrEmpty(id)) continue;
                var lv = r.TryGetProperty("level", out var l) && l.ValueKind == System.Text.Json.JsonValueKind.Number ? l.GetInt32() : 1;
                displayRunes.Add(new RunePickDto { Id = id, Level = Math.Clamp(lv, 1, 6) });
            }
            runeCount = rd.GetArrayLength();
        }

        // 活内存全量：背包/仓库候选 + 天赋/巅峰 + 导入元信息，原样留在 Extras 供界面展示。
        if (el.TryGetProperty("equipped", out var eqEl) && eqEl.ValueKind == System.Text.Json.JsonValueKind.Array)
            Extras["importEquipped"] = eqEl.Clone(); else Extras.Remove("importEquipped");
        var invCount = 0; var stoCount = 0;
        if (el.TryGetProperty("inventory", out var invEl) && invEl.ValueKind == System.Text.Json.JsonValueKind.Array)
        { invCount = invEl.GetArrayLength(); Extras["importInventory"] = invEl.Clone(); } else Extras.Remove("importInventory");
        if (el.TryGetProperty("storage", out var stoEl) && stoEl.ValueKind == System.Text.Json.JsonValueKind.Array)
        { stoCount = stoEl.GetArrayLength(); Extras["importStorage"] = stoEl.Clone(); } else Extras.Remove("importStorage");
        if (el.TryGetProperty("importInfo", out var infoEl) && infoEl.ValueKind == System.Text.Json.JsonValueKind.Object)
            Extras["importInfo"] = infoEl.Clone(); else Extras.Remove("importInfo");
        var talentMap = new Dictionary<string, int>();
        var liveTalentList = System.Text.Json.JsonDocument.Parse("[]").RootElement.Clone();
        if (el.TryGetProperty("talentList", out var tlEl) && tlEl.ValueKind == System.Text.Json.JsonValueKind.Array && tlEl.GetArrayLength() > 0)
        {
            liveTalentList = tlEl.Clone();
            foreach (var t in tlEl.EnumerateArray())
            {
                var name = t.TryGetProperty("name", out var n) ? n.GetString() : null;
                var pts = t.TryGetProperty("points", out var p) && p.ValueKind == System.Text.Json.JsonValueKind.Number ? p.GetInt32() : 0;
                if (!string.IsNullOrEmpty(name) && pts > 0) talentMap[name!] = pts;
            }
        }
        if (isLiveMode)
        {
            // 活内存天赋只作展示（SO 名 + 中文名 + 点数）：数值已在池里，绝不写进计算态 Extras["talents"]。
            Extras["importTalents"] = liveTalentList;
            Extras.Remove("talents");
            Extras["liveState"] = liveStateEl.Clone();
        }
        else
        {
            Extras.Remove("importTalents");
            Extras.Remove("liveState");
            if (talentMap.Count > 0) Extras["talents"] = talentMap; else if (!Extras.ContainsKey("talents")) Extras.Remove("talents");
        }
        if (el.TryGetProperty("paragon", out var pgEl) && pgEl.ValueKind == System.Text.Json.JsonValueKind.Array)
            Extras["importParagon"] = pgEl.Clone(); else Extras.Remove("importParagon");

        // 面板通道 + 符文 + 技能等级。gearBuild 必须清掉：它和 gearPanel 是加算关系。
        Extras.Remove("gearBuild");
        if (el.TryGetProperty("gear", out var gear) && gear.ValueKind == System.Text.Json.JsonValueKind.Object)
            Extras["gearPanel"] = gear.Clone(); else Extras.Remove("gearPanel");
        if (isLiveMode)
        {
            // 池里已含「读取时那组符文」的属性；保留它作基线，计算时由 bridge 求新符文与基线的差。
            if (displayRunes.Count > 0)
            {
                Extras["runes"] = displayRunes;
                Extras["importRunes"] = displayRunes.Select(r => new RunePickDto { Id = r.Id, Level = r.Level }).ToList();
                Extras["importedRunesBase"] = displayRunes.Select(r => new RunePickDto { Id = r.Id, Level = r.Level }).ToList();
            }
            else
            {
                Extras.Remove("runes"); Extras.Remove("importRunes"); Extras.Remove("importedRunesBase");
            }
        }
        else
        {
            Extras.Remove("importRunes");
            Extras.Remove("importedRunesBase");
            if (runes.Count > 0) Extras["runes"] = runes; else Extras.Remove("runes");
        }
        if (skillLevels.Count > 0) Extras["skillLevels"] = skillLevels; else Extras.Remove("skillLevels");

        // 内存导入：7 个属性池是游戏最终值（装备/符文/天赋/巅峰都已在池里）。
        // 后续每次 calc 都会把 Extras 透传给 bridge——打上 poolsFinal 让 buildCfg 不再叠 runes/talents，
        // 否则符文属性、天赋会被算第二遍（存档导入没有这个标记：它的面板不含符文，必须叠）。
        if (method == "cfgFromMemory") Extras["poolsFinal"] = true; else Extras.Remove("poolsFinal");

        var mode = ""; var snapTime = "";
        if (el.TryGetProperty("importInfo", out var info2) && info2.ValueKind == System.Text.Json.JsonValueKind.Object)
        {
            if (info2.TryGetProperty("mode", out var mv) && mv.ValueKind == System.Text.Json.JsonValueKind.String) mode = mv.GetString() ?? "";
            if (info2.TryGetProperty("time", out var tv) && tv.ValueKind == System.Text.Json.JsonValueKind.String) snapTime = tv.GetString() ?? "";
        }

        var hero = Str("hero");
        var level = Int("level");
        SetBuildSource((hero.Length > 0 ? hero : "角色") + (level > 0 ? " Lv" + level : "") +
                       (method == "cfgFromMemory" ? " · 游戏内存" : " · 存档导入"));
        Notify();
        return new ImportSummary(ClassKey, hero, level, Element,
            runeCount, skillLevels.Count, equips, warnings, invCount, stoCount, mode, snapTime);
    }
}
