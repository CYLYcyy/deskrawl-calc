using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using DeskrawlLab.App.Services;

namespace DeskrawlProbe.Core
{
    internal sealed class ProbeCard
    {
        public string Id = "";
        public string Label = "";
        public string Value = "";
        public string Detail = "";
        public List<ProbeCardLine> Lines = new List<ProbeCardLine>();
    }

    internal sealed class ProbeCardLine
    {
        public string Text = "";
        public string Tone = "";
    }

    internal sealed class ProbeValue
    {
        public string Ref = "";
        public string ObservationHitId = "";
        public string Text = "";
        public string CritText = "";
        public string KindText = "";
    }

    internal sealed class ProbeGroup
    {
        public string Key = "";
        public string Label = "";
        public string Summary = "";
        public List<ProbeValue> Values = new List<ProbeValue>();
    }

    internal sealed class ProbePair
    {
        public string Label = "";
        public string Value = "";
    }

    internal sealed class ProbeReference
    {
        public bool Available;
        public string Reason = "";
        public string Value = "";
        public List<ProbePair> Zones = new List<ProbePair>();
    }

    internal sealed class ProbeComparison
    {
        public bool Available;
        public string Status = "";
        public string Label = "";
        public string Summary = "";
        public string Detail = "";
    }

    /// <summary>deskrawl-observation/1.0 的引擎判定；原样保留引擎给出的标签、数值和解释。</summary>
    internal sealed class ProbeObservation
    {
        public string Status = "";
        public string Label = "";
        public string Headline = "";
        public string Summary = "";
        public List<string> Detail = new List<string>();
    }

    /// <summary>乘区拆解的一行：名称、倍率、累计值、计算来源；继承项由引擎标记。</summary>
    internal sealed class ProbeBreakdownStep
    {
        public string Name = "";
        public string Mult = "";
        public string After = "";
        public string Source = "";
        public bool Inherited;
    }

    internal sealed class ProbeBreakdown
    {
        public bool Available;
        public string Reason = "";
        public string BaseLabel = "";
        public string BaseValue = "";
        public string BaseSource = "";
        public List<ProbeBreakdownStep> Steps = new List<ProbeBreakdownStep>();
        public string FinalValue = "";
        public string Rule = "";
    }

    /// <summary>触发伤害的说明（爆燃等）：全部来自引擎 trigger 对象。</summary>
    internal sealed class ProbeTrigger
    {
        public bool Present;
        public string Name = "";
        public string FullName = "";
        public List<ProbePair> Facts = new List<ProbePair>();
    }

    /// <summary>磁盘上的一份采数（复盘页用来切换查看）。</summary>
    internal sealed class ProbeArchiveEntry
    {
        public string Id = "";
        public string Dir = "";
        public string StartedAt = "";
        public string Damage = "";
    }

    /// <summary>一条当次快照里的状态 buff：中文名、层数/剩余与效果说明都来自引擎。</summary>
    internal sealed class ProbeBuff
    {
        public string Owner = "";
        public string Name = "";
        public string StacksText = "";
        public string RemainingText = "";
        public string Effect = "";
    }

    internal sealed class ProbeHit
    {
        public string Title = "";
        public string TimeText = "";
        public string KindText = "";
        public string CritText = "";
        public string TypeText = "";
        public List<ProbePair> Facts = new List<ProbePair>();
        public ProbeTrigger Trigger = new ProbeTrigger();
        public ProbeBreakdown Breakdown = new ProbeBreakdown();
        public ProbeReference Reference = new ProbeReference();
        public ProbeComparison Comparison = new ProbeComparison();
        public ProbeObservation Observation = new ProbeObservation();
        public List<ProbeBuff> Buffs = new List<ProbeBuff>();
        public List<string> Notices = new List<string>();
    }

    internal enum ProbeTab { Overview, Review, Hit }

    internal sealed class ProbeState
    {
        public ProbeTab Tab;
        public bool Loading;
        public string Error = "";
        public string Status = "";
        public List<ProbeCard> Cards = new List<ProbeCard>();
        public string OverviewMissing = "";
        public string ArchiveId = "";
        public int ArchiveIndex = -1;
        public List<ProbeArchiveEntry> Archives = new List<ProbeArchiveEntry>();
        public List<ProbeGroup> Groups = new List<ProbeGroup>();
        public ProbeHit Hit;
        public List<string> Notices = new List<string>();
    }

    /// <summary>引擎视图的传声筒：只发请求、保留引擎返回的文本，不在插件里计算或归类。</summary>
    internal sealed class EngineProbeClient
    {
        private readonly string _node;
        private readonly string _script;
        private int _nextId;

        internal EngineProbeClient(string node, string script)
        {
            _node = node;
            _script = script;
        }

        internal string Request(string method, object parameters)
        {
            var psi = new ProcessStartInfo(_node)
            {
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true,
                RedirectStandardOutput = true, RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
                StandardInputEncoding = new UTF8Encoding(false)
            };
            if (_node == null) psi = new ProcessStartInfo("node");
            psi.ArgumentList.Add(_script);
            using (var p = Process.Start(psi) ?? throw new InvalidOperationException("无法启动 Node 引擎桥"))
            {
                var err = p.StandardError.ReadToEndAsync();
                var id = Interlocked.Increment(ref _nextId);
                p.StandardInput.WriteLine(JsonSerializer.Serialize(new { id, method, @params = parameters }));
                p.StandardInput.Close();
                var output = p.StandardOutput.ReadToEnd();
                if (!p.WaitForExit(30000))
                {
                    try { p.Kill(); } catch { }
                    throw new TimeoutException("引擎超过 30 秒未响应");
                }
                string last = null;
                foreach (var raw in output.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
                {
                    try
                    {
                        using var doc = JsonDocument.Parse(raw);
                        if (doc.RootElement.TryGetProperty("id", out var rid) && rid.ValueKind == JsonValueKind.Number && rid.GetInt32() == id) last = raw;
                    }
                    catch (JsonException) { }
                }
                if (last == null) throw new InvalidOperationException("引擎无响应：" + Cut(err.IsCompleted ? err.Result : "", 180));
                using var reply = JsonDocument.Parse(last);
                if (!reply.RootElement.TryGetProperty("ok", out var ok) || !ok.GetBoolean())
                {
                    var msg = reply.RootElement.TryGetProperty("error", out var e) ? e.GetString() : "引擎请求失败";
                    throw new InvalidOperationException(msg ?? "引擎请求失败");
                }
                return reply.RootElement.GetProperty("result").GetRawText();
            }
        }

        private static string Cut(string s, int n) => string.IsNullOrEmpty(s) ? "" : (s.Length <= n ? s : s.Substring(0, n));
    }

    /// <summary>后台请求引擎；状态以不可变快照发布给渲染线程。</summary>
    internal sealed class EnginePanelController
    {
        private readonly string _root;
        private readonly string _node;
        private readonly string _script;
        private readonly Action _toggle;
        private readonly object _gate = new object();
        private ProbeState _state = new ProbeState();
        private ProbeState _lastReview;
        private string _archiveDir = "";
        private int _generation;
        private bool _busy;
        private bool _polling;
        private string _lastSignature = "";
        private long _nextAutoRefreshTicks;
        internal const int AutoRefreshMilliseconds = 1000;

        internal volatile ProbeState Current;

        internal EnginePanelController(string outputDirectory, string node, string script, Action toggle)
        {
            _root = outputDirectory;
            _node = node;
            _script = script;
            _toggle = toggle;
            Current = _state;
        }

        internal void ToggleCapture() { _toggle?.Invoke(); }

        private int Begin(ProbeTab tab, string status, bool quiet = false)
        {
            lock (_gate)
            {
                _generation++;
                _busy = true;
                if (!quiet)
                {
                    var next = new ProbeState { Tab = tab, Loading = true, Status = status };
                    Current = next;
                }
                return _generation;
            }
        }

        private void Finish(int generation, Func<ProbeState> done)
        {
            lock (_gate)
            {
                if (generation != _generation) return;
                Current = done();
                _busy = false;
                _nextAutoRefreshTicks = Environment.TickCount64 + AutoRefreshMilliseconds;
            }
        }

        private void Loading(int generation, ProbeTab tab, string status, bool quiet = false)
        {
            lock (_gate)
            {
                if (generation != _generation || quiet) return;
                Current = new ProbeState { Tab = tab, Loading = true, Status = status };
            }
        }

        private bool IsCurrent(int generation)
        {
            lock (_gate) return generation == _generation;
        }

        private void Fail(int generation, ProbeTab tab, Exception ex)
        {
            Finish(generation, () => new ProbeState { Tab = tab, Error = ex.Message });
        }

        private void ClearBusy(int generation)
        {
            lock (_gate)
            {
                if (generation != _generation) return;
                _busy = false;
                _nextAutoRefreshTicks = Environment.TickCount64 + AutoRefreshMilliseconds;
            }
        }

        /// <summary>每 1 秒读一次游戏配置并比较指纹；只有构筑（装备/符文/天赋/仆从/等级等）真的变了才静默刷新概览。</summary>
        internal void MaybeAutoRefresh(long nowTicks)
        {
            lock (_gate)
            {
                if (_busy || _polling || nowTicks < _nextAutoRefreshTicks) return;
                if (Current == null || Current.Tab != ProbeTab.Overview || Current.Loading) return;
                _nextAutoRefreshTicks = nowTicks + AutoRefreshMilliseconds;
                _polling = true;
            }
            Task.Run(() =>
            {
                var signature = "";
                try { signature = ConfigSignature(MemoryReader.Read()); }
                catch (Exception) { /* 角色未加载/读取暂失败：保持当前面板，下一秒再试 */ }
                var changed = false;
                lock (_gate)
                {
                    _polling = false;
                    changed = signature.Length > 0 && !string.Equals(signature, _lastSignature, StringComparison.Ordinal);
                }
                if (changed) RefreshOverview(true);
            });
        }

        /// <summary>用户配置指纹：只看构筑相关字段，不含时间戳、背包/仓库与调试计数。</summary>
        private static string ConfigSignature(MemoryReader.Snapshot snapshot)
        {
            if (snapshot == null || snapshot.Payload == null) return "";
            var p = snapshot.Payload;
            object Pick(string k) => p.TryGetValue(k, out var v) ? v : null;
            var live = Pick("live") as Dictionary<string, object>;
            object Live(string k) => live != null && live.TryGetValue(k, out var v) ? v : null;
            var save = Pick("save") as Dictionary<string, object>;
            object Save(string k) => save != null && save.TryGetValue(k, out var v) ? v : null;
            var obj = new Dictionary<string, object>
            {
                ["hero"] = Pick("hero"),
                ["level"] = Pick("level"),
                ["bases"] = snapshot.Bases,
                ["poh"] = snapshot.Poh,
                ["pohDisabled"] = snapshot.PohDisabled,
                ["equipment"] = Live("equipment"),
                ["runes"] = Live("runes"),
                ["talents"] = Live("talents"),
                ["paragon"] = Live("paragon"),
                ["minions"] = Live("minions"),
                ["abilities"] = Live("abilities"),
                ["heroData"] = Live("heroData"),
                ["activeSlave"] = Save("ActiveSlave"),
                ["slaveEquip"] = Save("SlaveEquip"),
                ["allocatedTalents"] = Save("AllocatedTalents"),
                ["paragonStats"] = Save("ParagonStats"),
                ["learnedAbilities"] = Save("LearnedAbilities"),
            };
            var json = JsonSerializer.Serialize(obj);
            using (var sha = System.Security.Cryptography.SHA256.Create())
            {
                var hash = sha.ComputeHash(Encoding.UTF8.GetBytes(json));
                return BitConverter.ToString(hash);
            }
        }

        internal void RefreshOverview(bool quiet = false)
        {
            var g = Begin(ProbeTab.Overview, "正在等待游戏加载角色…", quiet);
            Task.Run(() =>
            {
                try
                {
                    MemoryReader.Snapshot snapshot;
                    var watch = Stopwatch.StartNew();
                    while (true)
                    {
                        if (!IsCurrent(g)) return;
                        try
                        {
                            snapshot = MemoryReader.Read();
                            break;
                        }
                        catch (Exception ex) when (EngineReadRetry.ShouldRetry(ex, watch.ElapsedMilliseconds))
                        {
                            Loading(g, ProbeTab.Overview, "正在等待游戏加载角色…", quiet);
                            Thread.Sleep(EngineReadRetry.PollMilliseconds);
                        }
                    }
                    Loading(g, ProbeTab.Overview, "引擎读取当前构筑…", quiet);
                    if (!IsCurrent(g)) return;
                    var signature = ConfigSignature(snapshot);
                    var raw = new EngineProbeClient(_node, _script).Request("overview", new { memory = snapshot.Payload });
                    using var d = JsonDocument.Parse(raw);
                    var r = d.RootElement;
                    Finish(g, () =>
                    {
                        _lastSignature = signature;
                        var s = new ProbeState { Tab = ProbeTab.Overview };
                        if (r.TryGetProperty("title", out var title)) s.Status = title.GetString() ?? "";
                        if (r.TryGetProperty("cards", out var cards))
                            foreach (var c in cards.EnumerateArray())
                            {
                                var card = new ProbeCard { Id = Text(c, "id"), Label = Text(c, "label"), Value = Text(c, "value"), Detail = Text(c, "detail") };
                                if (c.TryGetProperty("lines", out var lines) && lines.ValueKind == JsonValueKind.Array)
                                    foreach (var line in lines.EnumerateArray())
                                    {
                                        if (line.ValueKind == JsonValueKind.String)
                                            card.Lines.Add(new ProbeCardLine { Text = line.GetString() ?? "" });
                                        else if (line.ValueKind == JsonValueKind.Object)
                                            card.Lines.Add(new ProbeCardLine { Text = Text(line, "text"), Tone = Text(line, "tone") });
                                    }
                                s.Cards.Add(card);
                            }
                        if (r.TryGetProperty("missing", out var miss))
                            foreach (var m in miss.EnumerateArray()) s.OverviewMissing += (s.OverviewMissing.Length > 0 ? "；" : "") + m.GetString();
                        if (r.TryGetProperty("notices", out var ns))
                            foreach (var n in ns.EnumerateArray()) s.Notices.Add(n.GetString());
                        return s;
                    });
                }
                catch (Exception ex)
                {
                    if (quiet) ClearBusy(g);
                    else Fail(g, ProbeTab.Overview, ex);
                }
            });
        }

        internal void LoadReview(string archiveDir = null)
        {
            var g = Begin(ProbeTab.Review, "引擎归类本次实际伤害…");
            Task.Run(() =>
            {
                try
                {
                    object req = string.IsNullOrEmpty(archiveDir)
                        ? (object)new { rootDir = _root }
                        : new { rootDir = _root, archiveDir };
                    var raw = new EngineProbeClient(_node, _script).Request("review", req);
                    using var d = JsonDocument.Parse(raw);
                    var r = d.RootElement;
                    _archiveDir = r.TryGetProperty("archive", out var ar) ? Text(ar, "dir") : "";
                    var archiveIndex = -1;
                    if (r.TryGetProperty("archiveIndex", out var ai) && ai.ValueKind == JsonValueKind.Number) archiveIndex = ai.GetInt32();
                    Finish(g, () =>
                    {
                        var s = new ProbeState { Tab = ProbeTab.Review };
                        s.ArchiveId = r.TryGetProperty("archive", out var a) ? Text(a, "id") : "";
                        s.ArchiveIndex = archiveIndex;
                        if (r.TryGetProperty("archives", out var ars) && ars.ValueKind == JsonValueKind.Array)
                            foreach (var ae in ars.EnumerateArray())
                                s.Archives.Add(new ProbeArchiveEntry { Id = Text(ae, "id"), Dir = Text(ae, "dir"), StartedAt = Text(ae, "startedAt"), Damage = Text(ae, "damage") });
                        if (r.TryGetProperty("groups", out var gs))
                            foreach (var gr in gs.EnumerateArray())
                            {
                                // 组摘要优先使用引擎按事件类别给出的 summary（直伤/持续伤害/触发），缺省再退回旧格式。
                                var kindSummary = Text(gr, "summary");
                                var g = new ProbeGroup { Key = Text(gr, "key"), Label = Text(gr, "label"), Summary = kindSummary };
                                if (string.IsNullOrEmpty(kindSummary))
                                {
                                    g.Summary = Text(gr, "groupLabel");
                                    if (gr.TryGetProperty("count", out var cnt)) g.Summary += " · " + cnt.GetRawText() + " 次";
                                }
                                if (gr.TryGetProperty("events", out var es))
                                    foreach (var e in es.EnumerateArray())
                                        g.Values.Add(new ProbeValue { Ref = Text(e, "eventRef"), ObservationHitId = Text(e, "observationHitId"), Text = Text(e, "amountText"), CritText = Text(e, "critText"), KindText = Text(e, "kindText") });
                                s.Groups.Add(g);
                            }
                        if (r.TryGetProperty("notices", out var ns))
                            foreach (var n in ns.EnumerateArray()) s.Notices.Add(n.GetString());
                        _lastReview = s;
                        return s;
                    });
                }
                catch (Exception ex) { Fail(g, ProbeTab.Review, ex); }
            });
        }

        internal void LoadReviewAt(int index)
        {
            ProbeState st;
            lock (_gate) st = _lastReview ?? Current;
            if (st == null || st.Archives == null || index < 0 || index >= st.Archives.Count) return;
            LoadReview(st.Archives[index].Dir);
        }

        internal void ReturnToReview()
        {
            lock (_gate)
            {
                if (_lastReview != null)
                {
                    _generation++;
                    Current = _lastReview;
                }
            }
        }

        internal void OpenHit(string eventRef, string observationHitId)
        {
            var dir = _archiveDir;
            var g = Begin(ProbeTab.Hit, "引擎读取这一发的明细…");
            Task.Run(() =>
            {
                try
                {
                    var client = new EngineProbeClient(_node, _script);
                    var raw = client.Request("hit", new { archiveDir = dir, eventRef });
                    using var d = JsonDocument.Parse(raw);
                    var r = d.RootElement;
                    Finish(g, () =>
                    {
                        var s = new ProbeState { Tab = ProbeTab.Hit };
                        var h = new ProbeHit();
                        if (r.TryGetProperty("actual", out var a))
                        {
                            h.TimeText = Text(a, "timeText");
                            h.KindText = Text(a, "kindText");
                            h.CritText = Text(a, "critText");
                            h.TypeText = Text(a, "typeText");
                            var titleName = Text(a, "titleName");
                            if (string.IsNullOrEmpty(titleName)) titleName = Text(a, "skillName");
                            if (string.IsNullOrEmpty(titleName)) titleName = Text(a, "sourceName");
                            h.Title = titleName + "  ·  " + h.TimeText;
                            h.Facts.Add(new ProbePair { Label = "实际值", Value = Text(a, "amountText") });
                            h.Facts.Add(new ProbePair { Label = "命中说明", Value = h.KindText + " · " + h.CritText + " · " + h.TypeText });
                        }
                        if (r.TryGetProperty("evidence", out var ev))
                            foreach (var x in ev.EnumerateArray()) h.Facts.Add(new ProbePair { Label = Text(x, "label"), Value = Text(x, "value") });
                        if (r.TryGetProperty("reference", out var rf))
                        {
                            var p = h.Reference;
                            p.Available = rf.TryGetProperty("available", out var av) && av.ValueKind == JsonValueKind.True;
                            p.Reason = Text(rf, "reason");
                            p.Value = Text(rf, "value");
                            if (rf.TryGetProperty("zones", out var zs))
                                foreach (var z in zs.EnumerateArray()) p.Zones.Add(new ProbePair { Label = Text(z, "name") + "  " + Text(z, "value"), Value = Text(z, "note") });
                            if (rf.TryGetProperty("trigger", out var rtg) && rtg.ValueKind == JsonValueKind.Object)
                                ParseTrigger(rtg, h.Trigger);
                            if (rf.TryGetProperty("breakdown", out var rbd) && rbd.ValueKind == JsonValueKind.Object)
                                ParseBreakdown(rbd, h.Breakdown);
                        }
                        if (r.TryGetProperty("observedStatuses", out var bs))
                            foreach (var b in bs.EnumerateArray())
                            {
                                var zh = Text(b, "zh");
                                if (string.IsNullOrEmpty(zh)) zh = Text(b, "name");
                                h.Buffs.Add(new ProbeBuff
                                {
                                    Owner = Text(b, "owner"),
                                    Name = zh,
                                    StacksText = Text(b, "stacksText"),
                                    RemainingText = Text(b, "remainingText"),
                                    Effect = Text(b, "effect"),
                                });
                            }
                        if (r.TryGetProperty("comparison", out var cp))
                        {
                            h.Comparison.Available = cp.TryGetProperty("available", out var cav) && cav.ValueKind == JsonValueKind.True;
                            h.Comparison.Status = Text(cp, "status");
                            h.Comparison.Label = Text(cp, "label");
                            h.Comparison.Summary = Text(cp, "summary");
                            h.Comparison.Detail = Text(cp, "detail");
                        }
                        if (!string.IsNullOrEmpty(observationHitId))
                        {
                            try
                            {
                                var oraw = client.Request("observation", new { archiveDir = dir, hitId = observationHitId });
                                using var od = JsonDocument.Parse(oraw);
                                var v = od.RootElement.TryGetProperty("verdict", out var vv) && vv.ValueKind == JsonValueKind.Object ? vv : default;
                                if (v.ValueKind == JsonValueKind.Object)
                                {
                                    h.Observation.Status = Text(v, "status");
                                    h.Observation.Label = Text(v, "label");
                                    h.Observation.Headline = Text(v, "headline");
                                    var actual = Text(v, "actual");
                                    var predicted = Text(v, "enginePredicted");
                                    var ratio = Text(v, "ratio");
                                    var parts = new List<string>();
                                    if (!string.IsNullOrEmpty(actual)) parts.Add("实测 " + actual);
                                    if (!string.IsNullOrEmpty(predicted)) parts.Add("引擎 " + predicted);
                                    if (!string.IsNullOrEmpty(ratio)) parts.Add("比值 " + ratio);
                                    h.Observation.Summary = string.Join(" · ", parts);
                                    if (v.TryGetProperty("detail", out var detail) && detail.ValueKind == JsonValueKind.Array)
                                        foreach (var line in detail.EnumerateArray())
                                            if (line.ValueKind == JsonValueKind.String && !string.IsNullOrEmpty(line.GetString())) h.Observation.Detail.Add(line.GetString());
                                }
                                else
                                {
                                    h.Observation.Status = "unavailable";
                                    h.Observation.Label = "不可计算";
                                    h.Observation.Headline = "引擎没有返回新契约的判定对象";
                                }
                                if (od.RootElement.TryGetProperty("trigger", out var otg) && otg.ValueKind == JsonValueKind.Object)
                                {
                                    var tr = new ProbeTrigger();
                                    ParseTrigger(otg, tr);
                                    if (tr.Present)
                                    {
                                        h.Trigger = tr;
                                        if (!string.IsNullOrEmpty(tr.FullName)) h.Title = tr.FullName + "  ·  " + h.TimeText;
                                        h.KindText = "触发 · " + tr.Name;
                                        foreach (var f in h.Facts)
                                            if (f.Label == "命中说明") f.Value = h.KindText + " · " + h.CritText + " · " + h.TypeText;
                                    }
                                }
                                if (od.RootElement.TryGetProperty("breakdown", out var obd) && obd.ValueKind == JsonValueKind.Object)
                                {
                                    var bd = new ProbeBreakdown();
                                    ParseBreakdown(obd, bd);
                                    h.Breakdown = bd;
                                }
                            }
                            catch (Exception ex)
                            {
                                h.Observation.Status = "unavailable";
                                h.Observation.Label = "不可计算";
                                h.Observation.Headline = ex.Message;
                            }
                        }
                        s.Hit = h;
                        return s;
                    });
                }
                catch (Exception ex) { Fail(g, ProbeTab.Hit, ex); }
            });
        }

        private static string Text(JsonElement o, string name)
        {
            return o.ValueKind == JsonValueKind.Object && o.TryGetProperty(name, out var v) && v.ValueKind != JsonValueKind.Null && v.ValueKind != JsonValueKind.Undefined
                ? (v.ValueKind == JsonValueKind.String ? v.GetString() : v.GetRawText()) ?? "" : "";
        }

        private static void ParseBreakdown(JsonElement el, ProbeBreakdown b)
        {
            b.Available = el.TryGetProperty("available", out var av) && av.ValueKind == JsonValueKind.True;
            b.Reason = Text(el, "reason");
            b.FinalValue = Text(el, "finalText");
            b.Rule = Text(el, "rule");
            if (el.TryGetProperty("base", out var bb) && bb.ValueKind == JsonValueKind.Object)
            {
                b.BaseLabel = Text(bb, "label");
                b.BaseValue = Text(bb, "valueText");
                b.BaseSource = Text(bb, "source");
            }
            if (el.TryGetProperty("steps", out var st) && st.ValueKind == JsonValueKind.Array)
                foreach (var x in st.EnumerateArray())
                {
                    b.Steps.Add(new ProbeBreakdownStep
                    {
                        Name = Text(x, "name"),
                        Mult = Text(x, "multText"),
                        After = Text(x, "afterText"),
                        Source = Text(x, "source"),
                        Inherited = x.TryGetProperty("inherited", out var inh) && inh.ValueKind == JsonValueKind.True,
                    });
                }
        }

        private static void ParseTrigger(JsonElement el, ProbeTrigger t)
        {
            t.Name = Text(el, "name");
            t.FullName = Text(el, "fullName");
            t.Present = !string.IsNullOrEmpty(t.Name) || !string.IsNullOrEmpty(t.FullName);
            if (el.TryGetProperty("facts", out var fs) && fs.ValueKind == JsonValueKind.Array)
                foreach (var x in fs.EnumerateArray())
                    t.Facts.Add(new ProbePair { Label = Text(x, "label"), Value = Text(x, "value") });
        }
    }
}
