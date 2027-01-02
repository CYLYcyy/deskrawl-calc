using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using DeskrawlLab.App.Services;
using DeskrawlProbe.Core;

namespace DeskrawlProbe.SelfTest
{
    internal static class Program
    {
        private static int _failures;

        private static void Check(bool condition, string name)
        {
            if (condition) { Console.WriteLine("PASS " + name); return; }
            _failures++;
            Console.Error.WriteLine("FAIL " + name);
        }

        private static JsonElement ReadJson(string path)
        {
            using (var doc = JsonDocument.Parse(File.ReadAllText(path)))
                return doc.RootElement.Clone();
        }

        private static List<string> Strings(JsonElement array)
            => array.EnumerateArray().Select(x => x.GetString()).ToList();

        private static Dictionary<string, object> Damage(int i, string beforeId, string afterId)
        {
            var even = i % 2 == 0;
            return new Dictionary<string, object>
            {
                ["schema_version"] = ArchiveSession.SchemaVersion,
                ["kind"] = "damage",
                ["call_id"] = (long)i,
                ["parent_call_id"] = null,
                ["root_call_id"] = (long)i,
                ["t"] = 12.5f + i,
                ["t_wall"] = "2026-12-29T08:00:01.0000000Z",
                ["frame"] = 101 + i,
                ["attacker_id"] = "actor-2",
                ["target_id"] = "actor-1",
                ["source_id"] = "source-1",
                ["raw_damage_type"] = even ? 1 : 0,
                ["damage_type"] = even ? "fire" : "physical",
                ["crit"] = even,
                ["is_dot"] = false,
                ["amount"] = (long)i * 3,
                ["snapshot_before_id"] = i == 1 ? beforeId : null,
                ["snapshot_after_id"] = i == 1 ? afterId : null,
                ["hp_delta"] = 3L,
                ["own_hp_delta"] = i == 1 ? 1L : (i == 2 ? (long?)null : 3L),
                ["nested_hp_delta"] = i == 1 ? 2L : 0L,
                ["nested_hp_complete"] = true,
                ["overkill"] = null,
                ["dodged"] = null,
                ["blocked"] = null,
                ["can_dodge"] = true,
                ["flag_h"] = false,
                ["raw_d"] = 0,
                ["returned"] = true,
                ["warnings"] = i == 2 ? new List<string> { "示例中文警告" } : new List<string>()
            };
        }

        private static byte[] InstanceRawBytes()
        {
            // 0xC8-byte StatusEffect bo instance with distinct values at the ten raw-field offsets.
            var bytes = new byte[0xC8];
            BitConverter.GetBytes(5).CopyTo(bytes, 0x38);
            BitConverter.GetBytes(1.5f).CopyTo(bytes, 0x3C);
            bytes[0x50] = 1;
            BitConverter.GetBytes(2.25).CopyTo(bytes, 0x70);
            BitConverter.GetBytes(1234567890123L).CopyTo(bytes, 0x78);
            BitConverter.GetBytes(-42L).CopyTo(bytes, 0x80);
            BitConverter.GetBytes(float.NaN).CopyTo(bytes, 0xA0);
            BitConverter.GetBytes(-3).CopyTo(bytes, 0xB0);
            BitConverter.GetBytes(0.5f).CopyTo(bytes, 0xB4);
            BitConverter.GetBytes(-0.25f).CopyTo(bytes, 0xB8);
            return bytes;
        }

        private static int Main(string[] args)
        {
            var parent = args.Length > 0 ? args[0] : Path.Combine(Path.GetTempPath(), "DeskrawlProbeSelfTest");
            var outputRoot = Path.Combine(parent, "schema-0.3-" + Guid.NewGuid().ToString("N"));
            var snapshot = new MemoryReader.Snapshot
            {
                Pid = 1234,
                Hero = "测试英雄 / A",
                Level = 7,
                UnityVersion = "6000.3.6f1",
                GameAssemblySha256 = new string('a', 64),
                Payload = new Dictionary<string, object>
                {
                    ["meta"] = new Dictionary<string, object>
                    {
                        ["warnings"] = new List<object> { "示例元数据警告" }
                    },
                    ["live"] = new Dictionary<string, object>
                    {
                        ["warnings"] = new List<object> { "示例实时警告" },
                        ["heroName"] = "测试英雄"
                    },
                    ["abilities"] = new List<object> { "Fireball" }
                }
            };
            var session = ArchiveSession.Start(snapshot, outputRoot, 12.5f, 100);
            Check(Directory.Exists(session.DirectoryPath), "archive directory created");
            Check(session.Id.EndsWith("-7"), "archive id carries hero sanitization fallback and level");

            var initial = ReadJson(session.ManifestPath);
            Check(initial.GetProperty("schema_version").GetString() == "deskrawl-probe/0.3", "schema 0.3 declared");
            Check(initial.GetProperty("plugin_version").GetString() == "0.1.0", "plugin version recorded");
            Check(initial.GetProperty("ended_at").ValueKind == JsonValueKind.Null, "manifest open while recording");
            Check(initial.GetProperty("build").GetProperty("abilities")[0].GetString() == "Fireball", "build payload preserved verbatim");
            Check(!initial.TryGetProperty("warnings", out _), "global limitations are not stored as per-event warnings");
            var initialReaderWarnings = Strings(initial.GetProperty("reader_warnings"));
            Check(initialReaderWarnings.Count == 2 &&
                  initialReaderWarnings.Any(x => x.Contains("示例元数据警告")) &&
                  initialReaderWarnings.Any(x => x.Contains("示例实时警告")), "reader warnings kept in their own manifest array");
            var caps = initial.GetProperty("capabilities");
            Check(caps.GetProperty("damage").GetBoolean() && caps.GetProperty("build").GetBoolean(), "damage and build capabilities declared");
            Check(caps.GetProperty("resources").GetBoolean(), "resource snapshots capability declared");
            Check(!caps.GetProperty("cast").GetBoolean() && caps.GetProperty("statuses").GetBoolean() &&
                  !caps.GetProperty("geometry").GetBoolean() && !caps.GetProperty("periodic_sampling").GetBoolean(),
                "statuses capability enabled while other unimplemented capabilities remain false");
            var limitationCodes = initial.GetProperty("limitations").EnumerateArray()
                .Select(x => x.GetProperty("code").GetString()).ToList();
            Check(limitationCodes.Contains("hit_outcome_not_observed") &&
                  limitationCodes.Contains("cast_not_collected") &&
                  limitationCodes.Contains("statuses_on_hit_boundaries_only") &&
                  limitationCodes.Contains("status_semantics_partially_inferred") &&
                  limitationCodes.Contains("snapshots_on_hit_boundaries_only") &&
                  limitationCodes.Contains("actor_id_session_scoped"), "global sampling and semantic limits listed once in manifest");
            Check(initial.GetProperty("dictionaries").GetProperty("actors").EnumerateObject().Count() == 0 &&
                  initial.GetProperty("dictionaries").GetProperty("sources").EnumerateObject().Count() == 0,
                "dictionaries start empty");

            Check(session.AddActor("actor-1", "enemy", "unknown", "Slime", "测试史莱姆"), "register target actor");
            Check(!session.AddActor("actor-1", "changed", "changed", "Changed", "changed"), "duplicate actor id rejected");
            Check(session.AddActor("actor-2", "player_self", "player", "Sorcerer", "测试英雄"), "register player actor");
            Check(session.AddSource("source-1", "ability", "火球术", "AbilityData", false), "register ability source");
            Check(!session.AddSource("source-1", "changed", "changed", "Changed", true), "duplicate source id rejected");
            Check(session.AddSource("source-2", "player_direct", "basic_attack_direct", null, true), "register synthetic direct source");
            Check(session.AddSource("source-3", "status", "灼烧", "StatusEffectData", false), "register status definition source");
            var withDictionaries = ReadJson(session.ManifestPath).GetProperty("dictionaries");
            Check(withDictionaries.GetProperty("actors").GetProperty("actor-1").GetProperty("affiliation").GetString() == "enemy" &&
                  withDictionaries.GetProperty("actors").GetProperty("actor-1").GetProperty("name").GetString() == "测试史莱姆" &&
                  withDictionaries.GetProperty("actors").GetProperty("actor-2").GetProperty("kind").GetString() == "player",
                "actor dictionaries durably updated without overwriting first registration");
            Check(withDictionaries.GetProperty("sources").GetProperty("source-1").GetProperty("kind").GetString() == "ability" &&
                  withDictionaries.GetProperty("sources").GetProperty("source-2").GetProperty("synthetic").GetBoolean(),
                "source dictionaries durably updated");
            Check(withDictionaries.GetProperty("sources").GetProperty("source-3").GetProperty("kind").GetString() == "status",
                "status definition dictionary entry retained");

            var beforeDraft = new SnapshotDraft
            {
                CallId = 1,
                Stage = "before",
                T = 12.5f,
                TWall = "2026-12-29T08:00:00.0000000Z",
                Frame = 100
            };
            beforeDraft.Readings.Add(new ResourceReading { ActorId = "actor-1", Role = "target", Health = 1000L, Mana = null });
            beforeDraft.Readings.Add(new ResourceReading { ActorId = "actor-2", Role = "active_player", Health = 7332L, Mana = 220L });
            beforeDraft.Readings[0].Statuses = new List<StatusReading>
            {
                new StatusReading
                {
                    InstanceId = "status-000001",
                    DefinitionId = "source-3",
                    DefinitionRuntimeType = "StatusEffectData",
                    Name = "灼烧",
                    Category = "none",
                    RemainingSeconds = 1.75,
                    TotalDurationSeconds = 6.0,
                    ExpiresAtWallSeconds = null,
                    TickTimerSeconds = 0.25,
                    TickBase = 12.0,
                    TickScale = 1.0,
                    Stacks = 2,
                    Stackable = true,
                    MaxStacks = 5,
                    TickRate = 0.5,
                    AppliedByActorId = "actor-2",
                    InstanceRaw = new Dictionary<string, object>
                    {
                        ["nhx"] = 5,
                        ["nbl"] = 5,
                        ["nhy"] = 1.5,
                        ["nbm"] = 1.5,
                        ["nib"] = true,
                        ["nbp"] = true,
                        ["nig"] = null,
                        ["nbu"] = null,
                        ["nih"] = 1234567890123L,
                        ["nbv"] = 1234567890123L,
                        ["nii"] = -42L,
                        ["nbw"] = -42L,
                        ["nil"] = 2.25,
                        ["nbz"] = 2.25,
                        ["nin"] = 7,
                        ["ncb"] = 7,
                        ["nio"] = 0.5,
                        ["ncc"] = 0.5,
                        ["nip"] = null,
                        ["ncd"] = null
                    },
                    Behaviors = new List<Dictionary<string, object>>
                    {
                        new Dictionary<string, object>
                        {
                            ["runtime_type"] = "DamageOverTimeBehavior",
                            ["damage_per_tick"] = 6.0,
                            ["damage_type"] = "fire",
                            ["can_crit"] = false,
                            ["reapply_mode"] = 0
                        },
                        new Dictionary<string, object> { ["runtime_type"] = "VulnerableBehavior" }
                    }
                }
            };
            beforeDraft.Readings[1].Statuses = new List<StatusReading>();
            var beforeId = session.EnqueueSnapshot(beforeDraft);
            var afterDraft = new SnapshotDraft
            {
                CallId = 1,
                Stage = "after",
                T = 12.6f,
                TWall = "2026-12-29T08:00:00.1000000Z",
                Frame = 100
            };
            afterDraft.Readings.Add(new ResourceReading { ActorId = "actor-1", Role = "target", Health = 997L, Mana = null });
            afterDraft.Readings.Add(new ResourceReading { ActorId = "actor-2", Role = "active_player", Health = 7332L, Mana = null, Statuses = null });
            afterDraft.Readings[0].Statuses = null;
            afterDraft.Warnings.Add("active_player_mana_unavailable");
            afterDraft.Warnings.Add("target_statuses_unavailable");
            afterDraft.Warnings.Add("active_player_statuses_unavailable");
            var afterId = session.EnqueueSnapshot(afterDraft);
            Check(beforeId == "snapshot-000001" && afterId == "snapshot-000002", "snapshot ids allocated in order");
            Check(session.SnapshotAccepted == 2, "accepted snapshot counter");

            for (var i = 1; i <= 2500; i++)
            {
                CheckAccepted(session.EnqueueDamage(Damage(i, beforeId, afterId)), i <= 3);
            }
            Check(session.DamageAccepted == 2500, "accepted damage counter");

            session.Stop("manual_stop", 20.25f, 222);
            session.Stop("second_stop", 99f, 999);
            Check(!session.EnqueueDamage(new Dictionary<string, object>()), "damage enqueue rejected after seal");
            Check(session.EnqueueSnapshot(new SnapshotDraft { Stage = "late" }) == null, "snapshot enqueue rejected after seal");

            var manifest = ReadJson(session.ManifestPath);
            Check(manifest.GetProperty("seal_reason").GetString() == "manual_stop", "first seal reason retained");
            Check(manifest.GetProperty("ended_at").GetString().EndsWith("Z", StringComparison.Ordinal), "ended_at UTC written");
            Check(!manifest.TryGetProperty("warnings", out _) && !manifest.TryGetProperty("dropped_lines", out _), "obsolete manifest keys removed");
            var counts = manifest.GetProperty("counts");
            Check(counts.GetProperty("event_lines").GetInt64() == 2502, "event count includes start, damages, seal");
            Check(counts.GetProperty("damage_lines").GetInt64() == 2500, "damage count excludes control lines");
            Check(counts.GetProperty("control_lines").GetInt64() == 2, "control line count");
            Check(counts.GetProperty("snapshot_lines").GetInt64() == 2, "snapshot line count matches manifest");
            Check(counts.GetProperty("snapshot_accepted").GetInt64() == 2, "snapshot accepted count");
            Check(counts.GetProperty("actor_entries").GetInt64() == 2 && counts.GetProperty("source_entries").GetInt64() == 3, "dictionary entry counts");
            Check(counts.GetProperty("dropped").GetInt64() == 0 && counts.GetProperty("dropped_events").GetInt64() == 0 &&
                  counts.GetProperty("dropped_snapshots").GetInt64() == 0, "no dropped lines by stream");
            Check(manifest.GetProperty("writer_errors").GetInt64() == 0, "no writer errors");
            Check(manifest.GetProperty("limitations").GetArrayLength() == limitationCodes.Count &&
                  manifest.GetProperty("reader_warnings").GetArrayLength() == 2, "manifest limitations and reader warnings remain separate");
            var finalDictionaries = manifest.GetProperty("dictionaries");
            Check(finalDictionaries.GetProperty("actors").GetProperty("actor-1").GetProperty("affiliation").GetString() == "enemy" &&
                  finalDictionaries.GetProperty("sources").GetProperty("source-1").GetProperty("name").GetString() == "火球术",
                "manifest retains actor and source dictionaries");
            Check(!manifest.TryGetProperty("build", out var build) || build.GetProperty("abilities")[0].GetString() == "Fireball", "build still embedded in manifest");

            var eventBytes = File.ReadAllBytes(Path.Combine(session.DirectoryPath, "events.jsonl"));
            Check(eventBytes.Length > 3 && eventBytes[0] != 0xEF, "events are BOM-less UTF-8");
            Check(!eventBytes.Contains((byte)'\r'), "events use LF line endings");
            var manifestBytes = File.ReadAllBytes(session.ManifestPath);
            Check(!manifestBytes.Contains((byte)'\r'), "manifest uses LF line endings");
            var snapshotBytes = File.ReadAllBytes(Path.Combine(session.DirectoryPath, "snapshots.jsonl"));
            Check(snapshotBytes.Length > 3 && snapshotBytes[0] != 0xEF && !snapshotBytes.Contains((byte)'\r'), "snapshots are BOM-less UTF-8 with LF endings");
            Check(snapshotBytes.Count(b => b == (byte)'\n') == 2, "two physical snapshot lines");

            var lines = Encoding.UTF8.GetString(eventBytes).Split(new[] { "\r\n", "\n" }, StringSplitOptions.RemoveEmptyEntries);
            Check(lines.Length == 2502, "physical event line count matches manifest");
            long expectedSeq = 0;
            long damageKinds = 0;
            var seqOk = true;
            var startOk = false;
            var sealOk = false;
            for (var i = 0; i < lines.Length; i++)
            {
                using (var doc = JsonDocument.Parse(lines[i]))
                {
                    var root = doc.RootElement;
                    if (root.GetProperty("seq").GetInt64() != expectedSeq++) seqOk = false;
                    if (root.GetProperty("schema_version").GetString() != ArchiveSession.SchemaVersion) seqOk = false;
                    if (i == 0) startOk = root.GetProperty("kind").GetString() == "archive_start";
                    if (i == lines.Length - 1) sealOk = root.GetProperty("kind").GetString() == "archive_seal" && root.GetProperty("reason").GetString() == "manual_stop";
                    if (root.GetProperty("kind").GetString() == "damage") damageKinds++;
                    if (i == 1)
                    {
                        Check(root.GetProperty("attacker_id").GetString() == "actor-2" &&
                              root.GetProperty("target_id").GetString() == "actor-1" &&
                              root.GetProperty("source_id").GetString() == "source-1", "damage references manifest ids");
                        Check(root.GetProperty("snapshot_before_id").GetString() == beforeId &&
                              root.GetProperty("snapshot_after_id").GetString() == afterId, "damage references before and after snapshots");
                        Check(root.GetProperty("hp_delta").GetInt64() == 3 && root.GetProperty("own_hp_delta").GetInt64() == 1 &&
                              root.GetProperty("nested_hp_delta").GetInt64() == 2, "damage keeps delta decomposition");
                        Check(root.GetProperty("amount").GetInt64() == 3, "damage amount serialized");
                        Check(root.GetProperty("overkill").ValueKind == JsonValueKind.Null &&
                              root.GetProperty("dodged").ValueKind == JsonValueKind.Null &&
                              root.GetProperty("blocked").ValueKind == JsonValueKind.Null, "unobserved hit outcomes stay explicit null");
                        Check(root.GetProperty("warnings").GetArrayLength() == 0, "normal hit has no warning noise");
                        Check(!root.TryGetProperty("attacker", out _) && !root.TryGetProperty("target", out _) &&
                              !root.TryGetProperty("source", out _) && !root.TryGetProperty("source_kind", out _),
                            "damage no longer embeds actor or source objects");
                        Check(!root.TryGetProperty("hp_before", out _) && !root.TryGetProperty("hp_after", out _) &&
                              !root.TryGetProperty("t_end", out _) && !root.TryGetProperty("frame_end", out _),
                            "damage no longer duplicates snapshot values or return time");
                    }
                    if (i == 2)
                    {
                        Check(root.GetProperty("own_hp_delta").ValueKind == JsonValueKind.Null, "null damage field remains JSON null");
                        Check(root.GetProperty("warnings")[0].GetString() == "示例中文警告", "per-hit Unicode warning kept readable");
                    }
                }
            }
            Check(seqOk, "sequence numbers contiguous and schema version consistent");
            Check(damageKinds == 2500, "all damage records carry kind=damage");
            Check(startOk && sealOk, "control lines delimit archive");
            Check(!File.Exists(session.ManifestPath + ".tmp"), "manifest temp file atomically moved");

            var snapshotLines = Encoding.UTF8.GetString(snapshotBytes).Split(new[] { "\r\n", "\n" }, StringSplitOptions.RemoveEmptyEntries);
            using (var d0 = JsonDocument.Parse(snapshotLines[0]))
            using (var d1 = JsonDocument.Parse(snapshotLines[1]))
            {
                var s0 = d0.RootElement;
                var s1 = d1.RootElement;
                Check(s0.GetProperty("kind").GetString() == "resource_snapshot" &&
                      s0.GetProperty("schema_version").GetString() == ArchiveSession.SchemaVersion, "snapshot schema and kind");
                Check(s0.GetProperty("snapshot_id").GetString() == beforeId && s1.GetProperty("snapshot_id").GetString() == afterId, "snapshot ids written in file");
                Check(s0.GetProperty("call_id").GetInt64() == 1 && s0.GetProperty("stage").GetString() == "before" &&
                      s1.GetProperty("stage").GetString() == "after", "snapshot call and stage associations");
                Check(s0.GetProperty("frame").GetInt32() == 100 && Math.Abs(s0.GetProperty("t").GetSingle() - 12.5f) < 0.0001f, "snapshot time and frame");
                var r0 = s0.GetProperty("readings");
                var r1 = s1.GetProperty("readings");
                Check(r0.GetArrayLength() == 2 && r1.GetArrayLength() == 2, "each snapshot has target and active player");
                Check(r0[0].GetProperty("role").GetString() == "target" && r0[0].GetProperty("actor_id").GetString() == "actor-1" &&
                      r0[0].GetProperty("health").GetInt64() == 1000 && r0[0].GetProperty("mana").ValueKind == JsonValueKind.Null,
                    "target reading has health and null mana");
                Check(r0[1].GetProperty("role").GetString() == "active_player" && r0[1].GetProperty("actor_id").GetString() == "actor-2" &&
                      r0[1].GetProperty("health").GetInt64() == 7332 && r0[1].GetProperty("mana").GetInt64() == 220,
                    "active player reading has health and mana");
                var statuses = r0[0].GetProperty("statuses");
                Check(statuses.ValueKind == JsonValueKind.Array && statuses.GetArrayLength() == 1, "target statuses serialized as one-element array");
                var status = statuses[0];
                Check(status.GetProperty("instance_id").GetString() == "status-000001" &&
                      status.GetProperty("definition_id").GetString() == "source-3" &&
                      status.GetProperty("definition_runtime_type").GetString() == "StatusEffectData" &&
                      status.GetProperty("name").GetString() == "灼烧" &&
                      status.GetProperty("category").GetString() == "none" &&
                      status.GetProperty("applied_by_actor_id").GetString() == "actor-2",
                      "status identity, definition and applier references serialized");
                Check(Math.Abs(status.GetProperty("remaining_seconds").GetDouble() - 1.75) < 0.0001 &&
                      Math.Abs(status.GetProperty("total_duration_seconds").GetDouble() - 6.0) < 0.0001 &&
                      Math.Abs(status.GetProperty("tick_timer_seconds").GetDouble() - 0.25) < 0.0001 &&
                      Math.Abs(status.GetProperty("tick_base").GetDouble() - 12.0) < 0.0001 &&
                      Math.Abs(status.GetProperty("tick_scale").GetDouble() - 1.0) < 0.0001 &&
                      Math.Abs(status.GetProperty("tick_rate").GetDouble() - 0.5) < 0.0001,
                      "status timing and tick fields serialized");
                Check(status.GetProperty("expires_at_wall_seconds").ValueKind == JsonValueKind.Null &&
                      status.GetProperty("stacks").GetInt32() == 2 && status.GetProperty("stackable").GetBoolean() &&
                      status.GetProperty("max_stacks").GetInt32() == 5,
                      "status expiry null and stack fields serialized");
                var raw = status.GetProperty("instance_raw");
                Check(raw.EnumerateObject().Count() == 20 &&
                      raw.GetProperty("nhx").GetInt32() == 5 &&
                      raw.GetProperty("nbl").GetInt32() == 5 &&
                      Math.Abs(raw.GetProperty("nhy").GetDouble() - 1.5) < 0.0001 &&
                      Math.Abs(raw.GetProperty("nbm").GetDouble() - 1.5) < 0.0001 &&
                      raw.GetProperty("nib").GetBoolean() &&
                      raw.GetProperty("nbp").GetBoolean() &&
                      raw.GetProperty("nig").ValueKind == JsonValueKind.Null &&
                      raw.GetProperty("nbu").ValueKind == JsonValueKind.Null &&
                      raw.GetProperty("nih").GetInt64() == 1234567890123L &&
                      raw.GetProperty("nbv").GetInt64() == 1234567890123L &&
                      raw.GetProperty("nii").GetInt64() == -42L &&
                      raw.GetProperty("nbw").GetInt64() == -42L &&
                      Math.Abs(raw.GetProperty("nil").GetDouble() - 2.25) < 0.0001 &&
                      Math.Abs(raw.GetProperty("nbz").GetDouble() - 2.25) < 0.0001 &&
                      raw.GetProperty("nin").GetInt32() == 7 &&
                      raw.GetProperty("ncb").GetInt32() == 7 &&
                      Math.Abs(raw.GetProperty("nio").GetDouble() - 0.5) < 0.0001 &&
                      Math.Abs(raw.GetProperty("ncc").GetDouble() - 0.5) < 0.0001 &&
                      raw.GetProperty("nip").ValueKind == JsonValueKind.Null &&
                      raw.GetProperty("ncd").ValueKind == JsonValueKind.Null,
                      "raw instance values write current keys and legacy aliases with identical values and null for non-finite");
                bool rawPairsEqual = true;
                foreach (var pair in new[]
                         {
                             ("nhx", "nbl"), ("nhy", "nbm"), ("nib", "nbp"), ("nig", "nbu"), ("nih", "nbv"),
                             ("nii", "nbw"), ("nil", "nbz"), ("nin", "ncb"), ("nio", "ncc"), ("nip", "ncd")
                         })
                {
                    if (!raw.TryGetProperty(pair.Item1, out var current) || !raw.TryGetProperty(pair.Item2, out var legacy) ||
                        current.ValueKind != legacy.ValueKind || current.GetRawText() != legacy.GetRawText())
                        rawPairsEqual = false;
                }
                Check(rawPairsEqual, "raw instance current keys and legacy aliases are serialized as equal values");
                var producerRaw = StatusProbeReader.ReadInstanceRaw(InstanceRawBytes());
                bool producerPairsEqual = producerRaw.Count == 20;
                foreach (var pair in new[]
                         {
                             ("nhx", "nbl"), ("nhy", "nbm"), ("nib", "nbp"), ("nig", "nbu"), ("nih", "nbv"),
                             ("nii", "nbw"), ("nil", "nbz"), ("nin", "ncb"), ("nio", "ncc"), ("nip", "ncd")
                         })
                {
                    if (!producerRaw.TryGetValue(pair.Item1, out var current) || !producerRaw.TryGetValue(pair.Item2, out var legacy) ||
                        !Equals(current, legacy))
                        producerPairsEqual = false;
                }
                Check(producerPairsEqual, "StatusProbeReader dual-writes current keys and legacy aliases with identical values");
                Check(producerRaw["nhx"] is int level && level == 5 && producerRaw["nbl"] is int levelAlias && levelAlias == 5 &&
                      producerRaw["nhy"] is double scale && Math.Abs(scale - 1.5) < 0.0001 &&
                      producerRaw["nib"] is bool flag && flag && producerRaw["nbp"] is bool flagAlias && flagAlias &&
                      producerRaw["nig"] is double d70 && Math.Abs(d70 - 2.25) < 0.0001 &&
                      producerRaw["nih"] is long l78 && l78 == 1234567890123L &&
                      producerRaw["nii"] is long l80 && l80 == -42L &&
                      producerRaw["nil"] == null && producerRaw["nbz"] == null &&
                      producerRaw["nin"] is int iB0 && iB0 == -3 &&
                      producerRaw["nio"] is double fB4 && Math.Abs(fB4 - 0.5) < 0.0001 &&
                      producerRaw["nip"] is double fB8 && Math.Abs(fB8 + 0.25) < 0.0001,
                      "StatusProbeReader reads the current bo offsets and maps non-finite floats to null");
                var behaviorList = status.GetProperty("behaviors");
                Check(behaviorList.GetArrayLength() == 2 &&
                      behaviorList[0].GetProperty("runtime_type").GetString() == "DamageOverTimeBehavior" &&
                      Math.Abs(behaviorList[0].GetProperty("damage_per_tick").GetDouble() - 6.0) < 0.0001 &&
                      behaviorList[0].GetProperty("damage_type").GetString() == "fire" &&
                      !behaviorList[0].GetProperty("can_crit").GetBoolean() &&
                      behaviorList[0].GetProperty("reapply_mode").GetInt32() == 0,
                      "DOT behavior decodes damage configuration");
                Check(behaviorList[1].GetProperty("runtime_type").GetString() == "VulnerableBehavior" &&
                      !behaviorList[1].TryGetProperty("damage_per_tick", out _),
                      "other behaviors are labeled without invented numeric semantics");
                Check(r0[1].GetProperty("statuses").ValueKind == JsonValueKind.Array &&
                      r0[1].GetProperty("statuses").GetArrayLength() == 0,
                      "empty status list is preserved as [] distinct from null");
                Check(r1[0].GetProperty("statuses").ValueKind == JsonValueKind.Null &&
                      r1[1].GetProperty("statuses").ValueKind == JsonValueKind.Null,
                      "unavailable status reads are explicit null");
                Check(r1[0].GetProperty("health").GetInt64() == 997 &&
                      r1[1].GetProperty("mana").ValueKind == JsonValueKind.Null &&
                      Strings(s1.GetProperty("warnings")).Contains("active_player_mana_unavailable") &&
                      Strings(s1.GetProperty("warnings")).Contains("target_statuses_unavailable") &&
                      Strings(s1.GetProperty("warnings")).Contains("active_player_statuses_unavailable"),
                    "after reading preserves unavailable resources/statuses as null plus per-snapshot warnings");
                Check(r0[0].GetProperty("health").GetInt64() - r1[0].GetProperty("health").GetInt64() == 3,
                    "hp_delta matches values resolved through snapshot ids");
                var event0 = JsonDocument.Parse(lines[1]).RootElement;
                Check(finalDictionaries.GetProperty("actors").TryGetProperty(event0.GetProperty("target_id").GetString(), out _) &&
                      finalDictionaries.GetProperty("actors").TryGetProperty(event0.GetProperty("attacker_id").GetString(), out _) &&
                      finalDictionaries.GetProperty("sources").TryGetProperty(event0.GetProperty("source_id").GetString(), out _),
                    "event actor and source references resolve in manifest");
            }

            // 独立于主样本：施伤者不是目标或当前玩家时，快照多一个 role="attacker" 的读数。
            var attackerSession = ArchiveSession.Start(snapshot, Path.Combine(outputRoot, "attacker-role"), 12.5f, 100);
            attackerSession.AddActor("actor-1", "enemy", "unknown", "Slime", "测试史莱姆");
            attackerSession.AddActor("actor-2", "player_self", "player", "Sorcerer", "测试英雄");
            attackerSession.AddActor("actor-3", "player_minion", "unknown", "Wolf", "测试召唤物");
            var withAttacker = new SnapshotDraft
            {
                CallId = 1,
                Stage = "before",
                T = 12.5f,
                TWall = "2026-12-29T08:00:00.0000000Z",
                Frame = 100
            };
            withAttacker.Readings.Add(new ResourceReading { ActorId = "actor-1", Role = "target", Health = 1000L, Mana = null, Statuses = new List<StatusReading>() });
            withAttacker.Readings.Add(new ResourceReading { ActorId = "actor-2", Role = "active_player", Health = 7332L, Mana = 220L, Statuses = new List<StatusReading>() });
            withAttacker.Readings.Add(new ResourceReading { ActorId = "actor-3", Role = "attacker", Health = 500L, Mana = null, Statuses = new List<StatusReading>() });
            withAttacker.Warnings.Add("attacker_mana_unavailable");
            var attackerSnapshotId = attackerSession.EnqueueSnapshot(withAttacker);
            attackerSession.Stop("manual_stop", 12.6f, 101);
            var attackerLines = File.ReadAllLines(Path.Combine(attackerSession.DirectoryPath, "snapshots.jsonl"));
            using (var attackerDoc = JsonDocument.Parse(attackerLines[0]))
            {
                var root = attackerDoc.RootElement;
                var readings = root.GetProperty("readings");
                Check(attackerSnapshotId == "snapshot-000001" && readings.GetArrayLength() == 3 &&
                      readings[0].GetProperty("role").GetString() == "target" &&
                      readings[1].GetProperty("role").GetString() == "active_player" &&
                      readings[2].GetProperty("role").GetString() == "attacker" &&
                      readings[2].GetProperty("actor_id").GetString() == "actor-3" &&
                      readings[2].GetProperty("health").GetInt64() == 500 &&
                      readings[2].GetProperty("mana").ValueKind == JsonValueKind.Null &&
                      readings[2].GetProperty("statuses").ValueKind == JsonValueKind.Array &&
                      readings[2].GetProperty("statuses").GetArrayLength() == 0 &&
                      Strings(root.GetProperty("warnings")).Contains("attacker_mana_unavailable"),
                      "distinct attacker reading serializes with its own resources, statuses and warnings");
            }

            Console.WriteLine(_failures == 0 ? "ALL PASS" : "FAILURES=" + _failures);
            return _failures == 0 ? 0 : 1;
        }

        private static void CheckAccepted(bool accepted, bool mustBeAccepted)
        {
            if (mustBeAccepted && !accepted) { _failures++; Console.Error.WriteLine("FAIL damage rejected unexpectedly"); }
        }
    }
}
