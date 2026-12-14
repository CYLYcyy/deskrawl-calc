using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Threading;
using System.Linq;

namespace DeskrawlLab.App;

public partial class App : Application
{
    /// <summary>
    /// 日志位置。优先 %TEMP%，但某些沙箱/杀软会拒绝向 TEMP 写文件，
    /// 于是退回程序所在目录——宁可日志落在安装目录，也不能一条都不留。
    /// </summary>
    private static readonly string LogPath = PickLogPath();

    private static string PickLogPath()
    {
        var candidates = new[]
        {
            Path.Combine(Path.GetTempPath(), "deskrawl-desktop.log"),
            Path.Combine(AppContext.BaseDirectory, "deskrawl-desktop.log")
        };
        foreach (var p in candidates)
        {
            try
            {
                using (var fs = new FileStream(p, FileMode.Append, FileAccess.Write, FileShare.ReadWrite)) { }
                return p;
            }
            catch { /* 这个位置不可写，试下一个 */ }
        }
        return candidates[candidates.Length - 1];
    }

    protected override void OnStartup(StartupEventArgs e)
    {
        AppDomain.CurrentDomain.UnhandledException += (_, ev) => Log("AppDomain", ev.ExceptionObject as Exception);
        DispatcherUnhandledException += (_, ev) =>
        {
            Log("Dispatcher", ev.Exception);
            MessageBox.Show("出错了：" + ev.Exception.Message + "\n\n日志：" + LogPath,
                "Deskrawl 伤害实验室", MessageBoxButton.OK, MessageBoxImage.Warning);
            ev.Handled = true;
        };
        TaskScheduler.UnobservedTaskException += (_, ev) => Log("Task", ev.Exception);
        // --save-test=<save.json>：命令行自检，解开存档并把槽位信息写到 %TEMP%\deskrawl-save-test.txt 后退出。
        // 桌面端是 WinExe，没有控制台，所以只能落文件；这条路径不启动任何界面，便于脚本化验证。
        foreach (var a in e.Args)
        {
            if (!a.StartsWith("--save-test=", StringComparison.OrdinalIgnoreCase)) continue;
            var report = ReportPath(e.Args);
            var savePath = a.Substring("--save-test=".Length);
            var lines = new System.Collections.Generic.List<string>();
            // 必须离开 UI 线程：桥调用里是 await ReadLineAsync，
            // 在 WPF 的 DispatcherSynchronizationContext 上 GetResult() 会自锁（实测卡死且一条日志都不写）。
            try
            {
                System.Threading.Tasks.Task.Run(() =>
                {
                    using var doc = Services.SaveReader.LoadDecrypted(savePath);
                    lines.Add("OK " + savePath);
                    foreach (var s in Services.SaveReader.ListSlots(doc))
                        lines.Add($"slot {s.Index} mode={s.Mode} hero={s.Hero} level={s.Level} name={s.PlayerName}");
                    var d = Services.SaveReader.DataOf(doc, 0);
                    lines.Add("data keys=" + d.EnumerateObject().Count());

                    using var core = Services.CoreClient.Create();
                    core.StartAsync().GetAwaiter().GetResult();

                    // 走和生产完全同一条路：LabSession.ImportFromSaveAsync → CalcAsync
                    var sess = new Services.LabSession(core);
                    sess.LoadMetaAsync().GetAwaiter().GetResult();
                    var sum = sess.ImportFromSaveAsync(d).GetAwaiter().GetResult();
                    if (sum == null) { lines.Add("import FAILED: null"); return; }
                    lines.Add("import classKey=" + sum.ClassKey + " element=" + sum.Element
                        + " hero=" + sum.Hero + " lv=" + sum.Level + " runes=" + sum.RuneCount
                        + " equips=" + sum.EquipCount + " warns=" + sum.Warnings.Count);
                    var res = sess.CalcAsync("").GetAwaiter().GetResult();
                    lines.Add("calc skill=" + (res.Skill == null ? "?" : res.Skill.Name)
                        + " total=" + res.Total.ToString("0.##")
                        + " wd=" + res.WeaponDamage.ToString("0.##")
                        + " cc=" + res.Cc.ToString("0.##"));
                    if (res.Panel != null)
                        lines.Add("panel primary=" + res.Panel.Primary.ToString("0.##")
                            + " cc=" + res.Panel.CritChance.ToString("0.##")
                            + " cd=" + res.Panel.CritDamage.ToString("0.##")
                            + " as=" + res.Panel.AttackSpeed.ToString("0.##")
                            + " all=" + res.Panel.AllDmg.ToString("0.##")
                            + " ele=" + res.Panel.Ele.ToString("0.##")
                            + " basic=" + res.Panel.Basic.ToString("0.##")
                            + " strong=" + res.Panel.Strong.ToString("0.##")
                            + " special=" + res.Panel.Special.ToString("0.##")
                            + " dot=" + res.Panel.Dot.ToString("0.##"));
                    foreach (var w in sum.Warnings) lines.Add("warn " + w);

                    // 构筑存档往返：写完读回来再套回会话，逐项比对。
                    // 这一段最容易出「JsonElement 已经释放 / 深拷贝没做」的隐形 bug，所以自检里必须跑。
                    var store = new Services.BuildStore();
                    store.Save(Services.BuildStore.Capture(sess, "__selftest__"));
                    var back = store.LoadAll().FirstOrDefault(x => x.Name == "__selftest__");
                    if (back == null) { lines.Add("build FAILED: 读不回来"); return; }
                    var sess2 = new Services.LabSession(core);
                    sess2.LoadMetaAsync().GetAwaiter().GetResult();
                    Services.BuildStore.Apply(back, sess2);
                    var res2 = sess2.CalcAsync("").GetAwaiter().GetResult();
                    var same = Math.Abs(res2.Total - res.Total) < 1e-6;
                    lines.Add("build roundtrip total=" + res2.Total.ToString("0.##")
                        + (same ? " SAME" : " DIFF(was " + res.Total.ToString("0.##") + ")")
                        + " extras=" + string.Join(",", sess2.Extras.Keys.OrderBy(k => k)));
                    store.Delete("__selftest__");

                    // 对拍卡：读同一份存档的 Data 再算一遍。它走 calibrate 而不是 calc，
                    // 是最容易「参数传错但结果看着正常」的一条路（曾把路径当 Data 传进去，
                    // 静默退化成默认战士），所以自检必须覆盖。
                    try
                    {
                        var card = sess.CalibrateAsync(d, "").GetAwaiter().GetResult();
                        lines.Add("calibrate skill=" + (card.Skill?.Name ?? "?")
                            + " white=" + card.White.ToString("0")
                            + " range=" + (card.WhiteRange is { Length: 2 } r0 ? r0[0].ToString("0") + "~" + r0[1].ToString("0") : "?")
                            + " crit=" + card.Crit.ToString("0")
                            + " exp=" + card.Expected.ToString("0"));
                    }
                    catch (Exception ex) { lines.Add("calibrate FAIL " + ex.Message); }
                }).GetAwaiter().GetResult();
                lines.Add("DONE");
            }
            catch (Exception ex) { lines.Add("FAIL " + ex); }
            finally
            {
                // 无论成败都落盘：之前卡死时一条都没写，排查全靠猜。
                try { File.WriteAllText(report, string.Join("\n", lines)); } catch { }
            }
            Shutdown(0);
            return;
        }
        // --mem-test：命令行自检内存读取。读活进程 → cfgFromMemory → 算一发 → 与磁盘存档逐字段比对，
        // 报告写到 --report=<路径>（缺省 程序目录\deskrawl-save-test.txt）后退出。
        foreach (var a in e.Args)
        {
            if (!a.StartsWith("--mem-test", StringComparison.OrdinalIgnoreCase)) continue;
            var report = ReportPath(e.Args);
            var lines = new List<string>();
            try
            {
                Task.Run(() =>
                {
                    var snap = Services.MemoryReader.Read();
                    foreach (var a2 in e.Args)
                        if (a2.StartsWith("--payload=", StringComparison.OrdinalIgnoreCase))
                            try { File.WriteAllText(a2.Substring("--payload=".Length), System.Text.Json.JsonSerializer.Serialize(snap.Payload)); }
                            catch (Exception ex2) { lines.Add("payload dump FAIL " + ex2.Message); }
                    lines.Add("OK mem pid=" + snap.Pid + " sha=" + snap.GameAssemblySha256[..16] + "… unity=" + snap.UnityVersion + " slot=" + snap.SlotIndex);
                    lines.Add("bases " + string.Join(" ", snap.Bases.Select(kv => kv.Key + "=" + kv.Value)));
                    lines.Add("pools " + string.Join(" ", snap.PoolCounts.Select(kv => kv.Key + ":" + kv.Value)));
                    lines.Add("poh=" + snap.Poh + " disabled=" + snap.PohDisabled);
                    foreach (var sl in snap.Slots)
                        lines.Add($"slot {sl.Index} hero={sl.Hero} lv={sl.Level} name={sl.PlayerName}" + (sl.Selected ? " SELECTED" : ""));
                    if (snap.Payload.TryGetValue("meta", out var metaObj) && metaObj is Dictionary<string, object?> meta0)
                    {
                        lines.Add("meta mode=" + meta0.GetValueOrDefault("mode") + " time=" + meta0.GetValueOrDefault("time"));
                        if (meta0.GetValueOrDefault("debug") is Dictionary<string, object?> dbg)
                            lines.Add("meta debug " + string.Join(" ", dbg.Select(kv => kv.Key + "=" + (kv.Value is System.Collections.IDictionary dd
                                ? "{" + string.Join(",", dd.Keys.Cast<object>().Select(k => k + ":" + dd[k])) + "}" : Convert.ToString(kv.Value)))));
                    }
                    if (snap.Payload.TryGetValue("live", out var liveObj) && liveObj is Dictionary<string, object?> live)
                    {
                        List<Dictionary<string, object?>> L(string k) => live.GetValueOrDefault(k) as List<Dictionary<string, object?>> ?? new();
                        var eq = L("equipment"); var inv = L("inventory"); var sto = L("storage");
                        lines.Add("live equipment=" + eq.Count + " inventory=" + inv.Count + " storage=" + sto.Count
                            + " runes=" + L("runes").Count + " paragon=" + L("paragon").Count + " talents=" + L("talents").Count);
                        if (live.GetValueOrDefault("heroData") is Dictionary<string, object?> hd)
                            lines.Add("live heroData " + string.Join(" ", hd.Select(kv => kv.Key + "=" + kv.Value)));
                        foreach (var it in eq.Take(20))
                            lines.Add("  eq slot=" + it.GetValueOrDefault("slot") + " slotName=" + it.GetValueOrDefault("slotName")
                                + " name=" + it.GetValueOrDefault("name") + " uid=" + it.GetValueOrDefault("uid")
                                + " type=" + it.GetValueOrDefault("itemType") + "/" + it.GetValueOrDefault("equipSlotType"));
                        foreach (var it in inv.Take(6))
                            lines.Add("  inv name=" + it.GetValueOrDefault("name") + " count=" + it.GetValueOrDefault("count") + " uid=" + it.GetValueOrDefault("uid") + " type=" + it.GetValueOrDefault("itemType"));
                        foreach (var it in sto.Take(6))
                            lines.Add("  sto name=" + it.GetValueOrDefault("name") + " count=" + it.GetValueOrDefault("count") + " uid=" + it.GetValueOrDefault("uid") + " type=" + it.GetValueOrDefault("itemType"));
                        foreach (var it in L("runes").Take(8))
                            lines.Add("  rune name=" + it.GetValueOrDefault("name") + " uid=" + it.GetValueOrDefault("uid") + " lv=" + it.GetValueOrDefault("level"));
                        foreach (var it in L("talents").Take(8))
                            lines.Add("  talent name=" + it.GetValueOrDefault("name") + " pts=" + it.GetValueOrDefault("points"));
                        if (live.GetValueOrDefault("warnings") is List<string> lw)
                            foreach (var w in lw) lines.Add("  liveWarn " + w);
                    }

                    using var core = Services.CoreClient.Create();
                    core.StartAsync().GetAwaiter().GetResult();
                    var sess = new Services.LabSession(core);
                    sess.LoadMetaAsync().GetAwaiter().GetResult();
                    var sum = sess.ImportFromMemoryAsync(snap.Payload).GetAwaiter().GetResult();
                    if (sum == null) { lines.Add("import FAILED: null"); return; }
                    lines.Add("import classKey=" + sum.ClassKey + " element=" + sum.Element + " primary=" + sess.PrimaryType
                        + " hero=" + sum.Hero + " lv=" + sum.Level + " runes=" + sum.RuneCount
                        + " skills=" + sum.SkillCount + " equips=" + sum.EquipCount
                        + " inventory=" + sum.InventoryCount + " storage=" + sum.StorageCount
                        + " mode=" + sum.Mode + " time=" + sum.SnapshotTime
                        + " warns=" + sum.Warnings.Count);
                    if (sess.Extras.TryGetValue("importStorage", out var sto0) && sto0 is System.Text.Json.JsonElement stoEl)
                    {
                        var gcount = 0; var g0 = 0; var names = new List<string>();
                        foreach (var s0 in stoEl.EnumerateArray())
                        {
                            if (s0.TryGetProperty("equipSlotType", out var st) && st.GetInt32() > 0)
                            {
                                gcount++;
                                if (names.Count < 8) names.Add(s0.GetProperty("name").GetString() + "(" + s0.GetProperty("equipSlotName").GetString() + ")");
                            }
                            else g0++;
                        }
                        lines.Add("bridge storage: equip=" + gcount + " other=" + g0 + " sample=" + string.Join(", ", names));
                    }
                    if (sess.Extras.TryGetValue("importInfo", out var ii0) && ii0 is System.Text.Json.JsonElement ii)
                        lines.Add("bridge importInfo " + ii.GetRawText());
                    if (sess.Extras.TryGetValue("talents", out var tt0))
                        lines.Add("bridge talents " + string.Join(",", ((Dictionary<string, int>)tt0!).Select(kv => kv.Key + "=" + kv.Value)));
                    var res = sess.CalcAsync("").GetAwaiter().GetResult();
                    lines.Add("calc skill=" + (res.Skill == null ? "?" : res.Skill.Name)
                        + " total=" + res.Total.ToString("0.##")
                        + " wd=" + res.WeaponDamage.ToString("0.##")
                        + " cc=" + res.Cc.ToString("0.##"));
                    
                    if (res.Panel != null)
                        lines.Add("panel primary=" + res.Panel.Primary.ToString("0.##")
                            + " cc=" + res.Panel.CritChance.ToString("0.##")
                            + " cd=" + res.Panel.CritDamage.ToString("0.##")
                            + " as=" + res.Panel.AttackSpeed.ToString("0.##")
                            + " all=" + res.Panel.AllDmg.ToString("0.##")
                            + " ele=" + res.Panel.Ele.ToString("0.##")
                            + " basic=" + res.Panel.Basic.ToString("0.##")
                            + " strong=" + res.Panel.Strong.ToString("0.##")
                            + " special=" + res.Panel.Special.ToString("0.##")
                            + " dot=" + res.Panel.Dot.ToString("0.##"));
                    foreach (var w in sum.Warnings) lines.Add("warn " + w);

                    // 内存快照 vs 磁盘存档（同一槽位）逐字段比对：证明读活内存读的就是落盘那份数据
                    try
                    {
                        var path = Services.SaveReader.FindSaveFile();
                        if (path == null) { lines.Add("compare: 没找到 save.json，跳过"); return; }
                        using var doc = Services.SaveReader.LoadDecrypted(path);
                        var d = Services.SaveReader.DataOf(doc, snap.SlotIndex);
                        var diffs = new List<string>();
                        void Eq(string name, object? a0, object? b0)
                        {
                            var sa = Convert.ToString(a0) ?? "";
                            var sb = Convert.ToString(b0) ?? "";
                            if (sa != sb) diffs.Add(name + " mem=" + sa + " save=" + sb);
                        }
                        Eq("SelectedHero", snap.Save.GetValueOrDefault("SelectedHero"), d.TryGetProperty("SelectedHero", out var p1) ? p1.GetString() : null);
                        Eq("Level", snap.Save.GetValueOrDefault("Level"), d.TryGetProperty("Level", out var p2) ? p2.GetInt32() : -1);
                        Eq("BasePrimaryStat", snap.Save.GetValueOrDefault("BasePrimaryStat"), d.TryGetProperty("BasePrimaryStat", out var p3) ? p3.GetDouble() : -1);
                        List<Dictionary<string, object?>> Objs(string key) => (List<Dictionary<string, object?>>)snap.Save[key]!;
                        Eq("EquipmentSlots", Objs("EquipmentSlots").Count, d.TryGetProperty("EquipmentSlots", out var p4) ? p4.GetArrayLength() : -1);
                        Eq("InventorySlots", Objs("InventorySlots").Count, d.TryGetProperty("InventorySlots", out var p8) ? p8.GetArrayLength() : -1);
                        Eq("CarriageSlots", Objs("CarriageSlots").Count, d.TryGetProperty("CarriageSlots", out var p9) ? p9.GetArrayLength() : -1);
                        Eq("AllocatedTalents", Objs("AllocatedTalents").Count, d.TryGetProperty("AllocatedTalents", out var p5) ? p5.GetArrayLength() : -1);
                        Eq("RuneSlots", Objs("RuneSlots").Count, d.TryGetProperty("RuneSlots", out var p6) ? p6.GetArrayLength() : -1);
                        Eq("LearnedAbilities", Objs("LearnedAbilities").Count, d.TryGetProperty("LearnedAbilities", out var p7) ? p7.GetArrayLength() : -1);

                        var saveReg = new Dictionary<string, (int runeLevel, int upgrade, int mods)>();
                        if (d.TryGetProperty("ItemRegistryEntries", out var regs))
                            foreach (var e2 in regs.EnumerateArray())
                            {
                                var uid = e2.TryGetProperty("Uid", out var u) ? u.GetString() ?? "" : "";
                                saveReg[uid] = (e2.TryGetProperty("RuneLevel", out var rl) ? rl.GetInt32() : 0,
                                    e2.TryGetProperty("UpgradeLevel", out var ul) ? ul.GetInt32() : 0,
                                    e2.TryGetProperty("Modifiers", out var md) ? md.GetArrayLength() : 0);
                            }
                        int memReg = 0;
                        foreach (var it in Objs("ItemRegistryEntries"))
                        {
                            memReg++;
                            var uid = (string)(it["Uid"] ?? "");
                            if (!saveReg.TryGetValue(uid, out var sv)) { diffs.Add("registry 内存多出 " + uid); continue; }
                            if (sv.runeLevel != (int)(it["RuneLevel"] ?? 0)) diffs.Add("RuneLevel " + uid + " mem=" + it["RuneLevel"] + " save=" + sv.runeLevel);
                            if (sv.upgrade != (int)(it["UpgradeLevel"] ?? 0)) diffs.Add("UpgradeLevel " + uid + " mem=" + it["UpgradeLevel"] + " save=" + sv.upgrade);
                            var memMods = ((List<Dictionary<string, object?>>)it["Modifiers"]!).Count;
                            if (sv.mods != memMods) diffs.Add("Modifiers " + uid + " mem=" + memMods + " save=" + sv.mods);
                        }
                        Eq("registry.count", memReg, saveReg.Count);
                        lines.Add("compare " + (diffs.Count == 0 ? "SAME" : "DIFF " + diffs.Count) + " (registry entries=" + memReg + ")");
                        foreach (var x in diffs.Take(20)) lines.Add("  diff " + x);
                    }
                    catch (Exception ex) { lines.Add("compare FAIL " + ex.Message); }
                }).GetAwaiter().GetResult();
                lines.Add("DONE");
            }
            catch (Exception ex) { lines.Add("FAIL " + ex); }
            finally
            {
                try { File.WriteAllText(report, string.Join("\n", lines)); } catch { }
            }
            Shutdown(0);
            return;
        }
        Log("Start", null, "启动 " + Environment.Version);
        // 海报资源自检：编进程序集的图路径写错时，界面只会「没有背景」，不抛异常也不进兜底日志。
        // 启动时主动按 pack 路径解一次，缺图就在日志里留一行，下次不用靠猜。
        ProbePoster();
        base.OnStartup(e);
    }

    /// <summary>海报资源能否按 pack 路径解出来；解不出只记日志，不拦启动。</summary>
    private static void ProbePoster()
    {
        try
        {
            // 背景用预烘焙的模糊版（手册02 §0.5.2 的 blur(20px) saturate(.8)），清晰版给启动遮罩/关于页；
            // 两个路径都要能解出来，缺任一个界面都会静默退回实色底。
            foreach (var uri in new[]
            {
                "pack://application:,,,/assets/poster-rooftop-blur.jpg",
                "pack://application:,,,/assets/poster-rooftop.jpg",
            })
            {
                var bmp = new System.Windows.Media.Imaging.BitmapImage();
                bmp.BeginInit();
                bmp.UriSource = new Uri(uri, UriKind.Absolute);
                bmp.CacheOption = System.Windows.Media.Imaging.BitmapCacheOption.OnLoad;
                bmp.EndInit();
                bmp.Freeze();
                LogNote("[Poster] " + bmp.PixelWidth + "x" + bmp.PixelHeight + " 已载入 " + uri);
            }
        }
        catch (Exception ex)
        {
            LogNote("[Poster] 海报资源取不到（界面会退回实色底）：" + ex.Message);
        }
    }

    /// <summary>给 Res 之类的兜底路径记一行，不抛异常、不影响启动。</summary>
    internal static void LogNote(string note) => Log("Note", null, note);

    private static void Log(string where, Exception? ex, string? note = null)
    {
        try
        {
            File.AppendAllText(LogPath,
                $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {where}: {note ?? ""} {ex}\n");
        }
        catch { /* 日志失败不能影响启动 */ }
    }
    /// <summary>
    /// 自检报告落盘位置。默认放程序目录（沙箱下 TEMP 可能不可写），
    /// 也可以用 --report=&lt;路径&gt; 显式指定。
    /// </summary>
    private static string ReportPath(string[] args)
    {
        foreach (var a in args)
            if (a.StartsWith("--report=", StringComparison.OrdinalIgnoreCase))
                return a.Substring("--report=".Length);
        return Path.Combine(AppContext.BaseDirectory, "deskrawl-save-test.txt");
    }}