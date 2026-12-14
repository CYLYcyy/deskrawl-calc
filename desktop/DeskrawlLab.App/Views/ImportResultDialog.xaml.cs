using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Windows;
using DeskrawlLab.App.Models;
using DeskrawlLab.App.Services;

namespace DeskrawlLab.App.Views;

/// <summary>
/// 内存导入结果：把这次从活进程读到的全部配置摊开给人核对——
/// 身份/面板/装备/背包/仓库/符文/天赋/巅峰/技能/元信息。只展示，不计算。
/// </summary>
public partial class ImportResultDialog : Window
{
    public ImportResultDialog(LabSession.ImportSummary sum, LabSession sess)
    {
        InitializeComponent();
        TitleText.Text = "已从游戏内存读取";
        SummaryText.Text = $"{sum.Hero} · Lv{sum.Level} · {sum.Mode} · 装备 {sum.EquipCount} 件 · 背包 {sum.InventoryCount} 件 · 仓库 {sum.StorageCount} 件 · 符文 {sum.RuneCount} 个 · 技能 {sum.SkillCount} 个"
            + (string.IsNullOrEmpty(sum.SnapshotTime) ? "" : $" · 快照 {sum.SnapshotTime}");
        var sb = new StringBuilder();

        string S(JsonElement o, string k) => o.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
        int I(JsonElement o, string k) => o.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetInt32() : 0;
        bool B(JsonElement o, string k) => o.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.True;

        void ItemLine(JsonElement it)
        {
            var mods = new List<string>();
            if (it.TryGetProperty("modifiers", out var mEl) && mEl.ValueKind == JsonValueKind.Array)
                foreach (var m in mEl.EnumerateArray())
                {
                    var mvText = m.TryGetProperty("value", out var mv) && mv.ValueKind == JsonValueKind.Number
                        ? mv.GetDouble().ToString("0.##") : "?";
                    mods.Add("s" + I(m, "stat") + ":" + I(m, "type") + ":" + mvText);
                }
            var g = "";
            if (it.TryGetProperty("ilvl", out var il) && il.ValueKind == JsonValueKind.Number) g += $" ilvl={il.GetInt32()}";
            if (it.TryGetProperty("rarityName", out var rn) && rn.ValueKind == JsonValueKind.String) g += $" {rn.GetString()}";
            if (it.TryGetProperty("upgradeLevel", out var ul) && ul.ValueKind == JsonValueKind.Number) g += $" +{ul.GetInt32()}";
            if (it.TryGetProperty("runeLevel", out var rl) && rl.ValueKind == JsonValueKind.Number) g += $" rune{rl.GetInt32()}";
            if (B(it, "ancient")) g += " 远古";
            if (B(it, "blackMist")) g += " 黑雾";
            if (it.TryGetProperty("socketCount", out var sc) && sc.ValueKind == JsonValueKind.Number) g += $" 孔{sc.GetInt32()}";
            if (it.TryGetProperty("socketedGemBaseIds", out var gems) && gems.ValueKind == JsonValueKind.Array && gems.GetArrayLength() > 0)
                g += " 宝石[" + string.Join(",", gems.EnumerateArray().Select(gv => gv.GetString())) + "]";
            sb.AppendLine($"  {S(it, "name")}{(I(it, "count") > 0 ? " ×" + I(it, "count") : "")} {S(it, "equipSlotName")}{g} 词条{mods.Count}"
                + (mods.Count > 0 ? "：" + string.Join(" ", mods) : ""));
        }

        sb.AppendLine("【身份 / 元信息】");
        if (sess.Extras.TryGetValue("importInfo", out var infoObj) && infoObj is JsonElement info && info.ValueKind == JsonValueKind.Object)
        {
            sb.AppendLine($"  hero={S(info, "hero")} mode={S(info, "mode")} time={S(info, "time")} pid={(info.TryGetProperty("pid", out var pv) && pv.ValueKind == JsonValueKind.Number ? pv.GetInt64() : 0)}");
            if (info.TryGetProperty("heroData", out var hd) && hd.ValueKind == JsonValueKind.Object)
                sb.AppendLine($"  gameHero={S(hd, "heroName")} primaryStat={I(hd, "primaryStat")} heroClass={I(hd, "heroClass")}");
        }
        if (sum.Warnings.Count > 0)
        {
            sb.AppendLine("【提醒】");
            foreach (var w in sum.Warnings) sb.AppendLine("  " + w);
        }

        sb.AppendLine();
        sb.AppendLine($"【已装备 {sum.EquipCount} 件】（活 EquipmentManager）");
        if (sess.Extras.TryGetValue("importEquipped", out var eqObj) && eqObj is JsonElement eqEl && eqEl.ValueKind == JsonValueKind.Array)
            foreach (var it in eqEl.EnumerateArray()) ItemLine(it);

        sb.AppendLine();
        sb.AppendLine($"【背包 {sum.InventoryCount} 件】（活 Inventory）");
        if (sess.Extras.TryGetValue("importInventory", out var invObj) && invObj is JsonElement invEl && invEl.ValueKind == JsonValueKind.Array)
            foreach (var it in invEl.EnumerateArray()) ItemLine(it);

        sb.AppendLine();
        sb.AppendLine($"【仓库 {sum.StorageCount} 件】（活 Storage，可按装备槽筛）");
        if (sess.Extras.TryGetValue("importStorage", out var stoObj) && stoObj is JsonElement stoEl && stoEl.ValueKind == JsonValueKind.Array)
        {
            var all = stoEl.EnumerateArray().ToList();
            var gear = all.Where(x => I(x, "equipSlotType") > 0).ToList();
            var other = all.Where(x => I(x, "equipSlotType") <= 0).ToList();
            sb.AppendLine($"  装备 {gear.Count} 件 / 其他 {other.Count} 件");
            foreach (var it in gear) ItemLine(it);
            if (other.Count > 0)
            {
                sb.AppendLine("  其他：");
                foreach (var it in other) ItemLine(it);
            }
        }

        sb.AppendLine();
        sb.AppendLine("【符文】");
        if (sess.Extras.TryGetValue("runes", out var rnObj) && rnObj is IEnumerable<RunePickDto> rs)
            foreach (var r in rs) sb.AppendLine($"  {r.Id} Lv{r.Level}");

        sb.AppendLine();
        sb.AppendLine("【天赋】");
        if (sess.Extras.TryGetValue("talents", out var tlObj) && tlObj is Dictionary<string, int> tm)
            foreach (var kv in tm) sb.AppendLine($"  {kv.Key} = {kv.Value}");

        sb.AppendLine();
        sb.AppendLine("【巅峰】");
        if (sess.Extras.TryGetValue("importParagon", out var pgObj) && pgObj is JsonElement pgEl && pgEl.ValueKind == JsonValueKind.Array)
            foreach (var it in pgEl.EnumerateArray()) sb.AppendLine($"  stat {I(it, "stat")} = {I(it, "points")} 点");

        ReportBox.Text = sb.ToString();
    }

    private void Close_Click(object sender, RoutedEventArgs e) => Close();
}