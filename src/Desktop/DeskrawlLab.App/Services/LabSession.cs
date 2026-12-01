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
    public double? Stacks { get; set; }
    public int BrittleStacks { get; set; }
    public string BuffCombat { get; set; } = "";
    public string BuffUtil { get; set; } = "";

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

    /// <summary>当前构筑 → bridge 参数（null 表示「不指定」，由引擎按默认推）</summary>
    public Dictionary<string, object?> ToParams() => new()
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
        ["buffs"] = new { combat = BuffCombat, util = BuffUtil }
    };

    public async Task<CalcResultDto> CalcAsync(string skillId)
    {
        var p = ToParams();
        p["skillId"] = skillId;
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
}
