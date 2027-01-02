using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using DeskrawlLab.App.Services;

namespace DeskrawlProbe.Core
{
    internal sealed class ArchiveSession
    {
        internal const string SchemaVersion = "deskrawl-probe/0.3";
        internal const string ObservationContract = "deskrawl-observation/1.0";

        private static readonly JsonSerializerOptions Compact = new JsonSerializerOptions
        {
            WriteIndented = false,
            Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
        };
        private static readonly JsonSerializerOptions Pretty = new JsonSerializerOptions
        {
            WriteIndented = true,
            Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
        };

        private readonly ArchiveWriter _writer;
        private readonly Dictionary<string, object> _manifest;
        private readonly object _dictionaryGate = new object();
        private readonly SortedDictionary<string, object> _actors =
            new SortedDictionary<string, object>(StringComparer.Ordinal);
        private readonly SortedDictionary<string, object> _sources =
            new SortedDictionary<string, object>(StringComparer.Ordinal);
        private int _stopping;
        private long _damageAccepted;
        private int _snapshotAccepted;
        private long _observationAccepted;
        private int _nextSnapshotId;

        public string Id { get; }
        public string DirectoryPath { get; }
        public string ManifestPath { get; }
        public ArchiveWriter Writer => _writer;
        public long DamageAccepted => Interlocked.Read(ref _damageAccepted);
        public long SnapshotAccepted => Volatile.Read(ref _snapshotAccepted);
        public long ObservationAccepted => Interlocked.Read(ref _observationAccepted);

        private ArchiveSession(string id, string directory, Dictionary<string, object> manifest)
        {
            Id = id;
            DirectoryPath = directory;
            ManifestPath = Path.Combine(directory, "manifest.json");
            _manifest = manifest;
            _manifest["dictionaries"] = new Dictionary<string, object>
            {
                ["actors"] = _actors,
                ["sources"] = _sources
            };
            _writer = new ArchiveWriter(directory);
        }

        public static string Iso(DateTimeOffset time)
            => time.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss.fffffff'Z'", CultureInfo.InvariantCulture);

        public static ArchiveSession Start(MemoryReader.Snapshot snapshot, string outputRoot,
            float startedGameTime, int startedFrame)
        {
            if (snapshot == null) throw new ArgumentNullException(nameof(snapshot));
            var output = Path.GetFullPath(outputRoot);
            System.IO.Directory.CreateDirectory(output);

            var stamp = DateTime.UtcNow.ToString("yyyyMMdd'T'HHmmssfff'Z'", CultureInfo.InvariantCulture);
            var hero = Regex.Replace((snapshot.Hero ?? "unknown").Trim(), @"[^A-Za-z0-9._-]+", "-").Trim('-');
            if (string.IsNullOrEmpty(hero)) hero = "unknown";
            var id = stamp + "_" + hero + "-" + snapshot.Level.ToString(CultureInfo.InvariantCulture);
            var directory = Path.Combine(output, id);
            for (var suffix = 2; System.IO.Directory.Exists(directory); suffix++)
                directory = Path.Combine(output, id + "_" + suffix);

            var now = DateTimeOffset.UtcNow;
            var readerWarnings = new List<string>();
            try
            {
                if (snapshot.Payload != null && snapshot.Payload.TryGetValue("meta", out var meta)
                    && meta is Dictionary<string, object> metaMap && metaMap.TryGetValue("warnings", out var mw)
                    && mw is System.Collections.IEnumerable list && !(mw is string))
                    foreach (var item in list)
                        if (item != null) readerWarnings.Add("memory_reader: " + item);
                if (snapshot.Payload != null && snapshot.Payload.TryGetValue("live", out var live)
                    && live is Dictionary<string, object> liveMap && liveMap.TryGetValue("warnings", out var lw)
                    && lw is System.Collections.IEnumerable list2 && !(lw is string))
                    foreach (var item in list2)
                        if (item != null) readerWarnings.Add("memory_reader.live: " + item);
            }
            catch { /* 诊断提取失败不影响快照原样保存。 */ }

            var limitations = new List<Dictionary<string, object>>
            {
                Limitation("game_version_patch_unknown",
                    "只记录 Unity 版本与经 SHA256+大小校验的 assembly_sha256；game.version 与 game.patch 为 null，不能据此判断补丁差异。"),
                Limitation("map_identity_unknown", "mapId、mapName 未取得，记为 null。"),
                Limitation("source_asset_identity_unknown",
                    "来源的 runtime_type 是 IL2CPP 运行时类名；对象名可能为空或被复用，asset/path_id/id/level 未解析。"),
                Limitation("hit_outcome_not_observed",
                    "overkill、dodged、blocked 在该入口不能直接判定，均为 null；can_dodge 只是形参资格。"),
                Limitation("cast_not_collected",
                    "不采集技能实际施放、冷却或技能身份；cast 仅为 false。"),
                Limitation("statuses_on_hit_boundaries_only",
                    "statuses 只在命中前/后读取目标和当前活跃玩家的活动 StatusEffect；没有周期采样，两次命中之间的到期、叠层或消耗可能不可见。statuses=null 表示未读到可信列表，[] 表示读到且当前为空；其他角色不在快照内。"),
                Limitation("status_semantics_partially_inferred",
                    "状态名称、活动列表、剩余时间、叠层和基础计时字段来自当前构建的只读取证；tick_base/tick_scale 保留观测值，全部语义尚未实机校验。LeveledFloat 等混淆数值与部分行为效果未解码，不等于最终伤害计算，也不会由探针重算游戏伤害。"),
                Limitation("geometry_not_collected",
                    "只记录事件时间、帧与角色资源；不采集位置、距离、朝向或地图几何。"),
                Limitation("snapshots_on_hit_boundaries_only",
                    "resources 仅在命中前/后的两个边界读一次；没有 250ms 周期采样，两次命中之间的变化可能不可见，也不是该时间窗内的全部资源消耗。"),
                Limitation("actor_id_session_scoped",
                    "actor_id、source_id、status instance_id 仅在本次归档内一致，由原生对象指针首次出现顺序分配；跨会话不保证一致，未处理对象销毁后的指针复用。"),
                Limitation("snapshot_resource_scope",
                    "每次快照只包含目标的生命值与当前活跃玩家的生命/法力；目标法力为 null，其他角色不包含在快照内。"),
                Limitation("observations_require_native_effect_binding",
                    "observations.jsonl 的 effect_ref 与当次状态只在实验性只读原生观测启用且 xa 进入时采集；未采集到绑定的命中仍会写出 partial 观测，不会用命中边界快照冒充效果调用时快照。"),
                Limitation("observation_attributes_not_in_state",
                    "observations.jsonl 的 state.attributes 为空对象，构筑属性由 manifest.build 的原始内存载荷交给引擎解释；state.actors 仅含这次命中的目标、施法者与可确定的活跃玩家原始资源及状态。"),
                Limitation("observation_current_scaling_scope",
                    "observed_scaling 来自实际 Player.bpl 入参；同一 xa 调用出现多个不同入参时记为 null 并标 partial，不选定某一段作为真实值。")
            };

            var manifest = new Dictionary<string, object>
            {
                ["schema_version"] = SchemaVersion,
                ["archive_id"] = id,
                ["plugin_version"] = ProbeHost.Version,
                ["started_at"] = Iso(now),
                ["ended_at"] = null,
                ["started_game_t"] = startedGameTime,
                ["ended_game_t"] = null,
                ["started_frame"] = startedFrame,
                ["ended_frame"] = null,
                ["seal_reason"] = null,
                ["mapId"] = null,
                ["mapName"] = null,
                ["mode"] = "manual",
                ["game"] = new Dictionary<string, object>
                {
                    ["version"] = null,
                    ["patch"] = null,
                    ["unity_version"] = snapshot.UnityVersion,
                    ["assembly_sha256"] = snapshot.GameAssemblySha256
                },
                ["capabilities"] = new Dictionary<string, object>
                {
                    ["damage"] = true,
                    ["build"] = true,
                    ["cast"] = false,
                    ["resources"] = true,
                    ["statuses"] = true,
                    ["geometry"] = false,
                    ["lightweight_sampling"] = false,
                    ["periodic_sampling"] = false,
                    ["observations"] = ObservationContract
                },
                ["limitations"] = limitations,
                ["reader_warnings"] = readerWarnings,
                ["fields"] = new Dictionary<string, object>
                {
                    ["damage"] = "events 中 kind=damage 记录一次 Enemy.bqp 命中：引用 attacker_id/target_id/source_id 与 before/after 快照；hp_delta 是目标字段前后差，own_hp_delta 扣除嵌套声明的子伤害。",
                    ["resources"] = "snapshots.jsonl 中 kind=resource_snapshot；before 为进入钩子后、调用原方法前，after 为原方法返回后。health/mana 是原始整数值，null 表示未读到可信值。",
                    ["statuses"] = "每条 readings 元素带 statuses：非负 remaining_seconds 是距离结束的秒数；expires_at_wall_seconds 仅对写入绝对 UTC 到期时间的效果非 null。definition_id 引用 manifest.dictionaries.sources，applied_by_actor_id 引用 actors，behaviors 只记录解码到的字段。",
                    ["observations"] = "observations.jsonl 是独立的新证据包，契约为 manifest.observations.contract；events.jsonl 与 snapshots.jsonl 仍保持旧格式，新观测不改写旧事件或令旧归档升级。",
                    ["build"] = "manifest.build 是完整 calc memory payload（见 docs/SCHEMA.md），可直接交给 cfgFromMemory 的 memory 参数。",
                    ["dictionaries"] = "manifest.dictionaries 保存本次归档见到的角色与来源身份；事件和快照只引用 ID。",
                    ["overkill"] = "null：当前入口不能区分溢出伤害与 HP 下限钳制。",
                    ["dodge_block"] = "dodged/blocked 均为 null；can_dodge 是 bool 形参，不等于闪避结果。",
                    ["warnings"] = "每条事件或快照的 warnings 只记录本次的异常或缺口；全局能力边界在 manifest.limitations，读取器返回的实际告警在 manifest.reader_warnings。",
                    ["time"] = "t 来自游戏 Time.time，不是 wall clock；t_wall 是探针对应调用边界采样的 UTC 时间。"
                },
                ["build"] = snapshot.Payload,
                ["observations"] = new Dictionary<string, object>
                {
                    ["contract"] = ObservationContract,
                    ["file"] = "observations.jsonl",
                    ["capture"] = "native_read_only_hooks",
                    ["build_linked_to"] = "active_player"
                },
                ["counts"] = new Dictionary<string, object>(),
                ["writer_errors"] = 0
            };

            var session = new ArchiveSession(id, directory, manifest);
            session._manifest["counts"] = session.Counts();
            session.WriteManifest();
            var start = new Dictionary<string, object>
            {
                ["schema_version"] = SchemaVersion,
                ["kind"] = "archive_start",
                ["archive_id"] = id,
                ["plugin_version"] = ProbeHost.Version,
                ["t"] = startedGameTime,
                ["t_wall"] = Iso(now),
                ["frame"] = startedFrame
            };
            session.EnqueueControl(start, allowStopping: false);
            return session;
        }

        private static Dictionary<string, object> Limitation(string code, string detail)
            => new Dictionary<string, object> { ["code"] = code, ["detail"] = detail };

        /// <summary>登记本次归档中首次见到的角色；同一 ID 只保留第一次登记。</summary>
        public bool AddActor(string id, string affiliation, string kind, string runtimeType, string name)
        {
            if (string.IsNullOrEmpty(id)) return false;
            var added = false;
            lock (_dictionaryGate)
            {
                if (_actors.ContainsKey(id)) return false;
                _actors[id] = new Dictionary<string, object>
                {
                    ["affiliation"] = affiliation,
                    ["kind"] = kind,
                    ["runtime_type"] = runtimeType,
                    ["name"] = name
                };
                added = true;
            }
            // 新身份先持久化，随后事件才可能引用它；这样即使进程中断，已写事件也不会失去字典项。
            if (added) PersistDictionaries();
            return added;
        }

        /// <summary>登记本次归档中首次见到的伤害来源；同一 ID 只保留第一次登记。</summary>
        public bool AddSource(string id, string kind, string name, string runtimeType, bool synthetic)
        {
            if (string.IsNullOrEmpty(id)) return false;
            var added = false;
            lock (_dictionaryGate)
            {
                if (_sources.ContainsKey(id)) return false;
                _sources[id] = new Dictionary<string, object>
                {
                    ["kind"] = kind,
                    ["name"] = name,
                    ["runtime_type"] = runtimeType,
                    ["synthetic"] = synthetic
                };
                added = true;
            }
            if (added) PersistDictionaries();
            return added;
        }

        private void PersistDictionaries()
        {
            try { WriteManifest(); }
            catch (Exception ex) { ProbeLog.Error("dictionary manifest update failed: " + ex.Message); }
        }

        /// <summary>分配持久化 snapshot_id 并写入 snapshots.jsonl；队列拒收时返回 null。</summary>
        public string EnqueueSnapshot(SnapshotDraft draft)
        {
            if (draft == null) throw new ArgumentNullException(nameof(draft));
            if (Volatile.Read(ref _stopping) != 0) return null;

            var id = "snapshot-" + Interlocked.Increment(ref _nextSnapshotId).ToString("D6", CultureInfo.InvariantCulture);
            var readings = new List<Dictionary<string, object>>();
            if (draft.Readings != null)
            {
                foreach (var reading in draft.Readings)
                {
                    if (reading == null) continue;
                    readings.Add(new Dictionary<string, object>
                    {
                        ["actor_id"] = reading.ActorId,
                        ["role"] = reading.Role,
                        ["health"] = reading.Health,
                        ["mana"] = reading.Mana,
                        ["statuses"] = StatusesToJson(reading.Statuses)
                    });
                }
            }
            var warnings = draft.Warnings != null ? new List<string>(draft.Warnings) : new List<string>();
            var item = new Dictionary<string, object>
            {
                ["schema_version"] = SchemaVersion,
                ["kind"] = "resource_snapshot",
                ["snapshot_id"] = id,
                ["call_id"] = draft.CallId,
                ["stage"] = draft.Stage,
                ["t"] = draft.T,
                ["t_wall"] = draft.TWall,
                ["frame"] = draft.Frame,
                ["readings"] = readings,
                ["warnings"] = warnings
            };
            var json = JsonSerializer.Serialize(item, Compact).Replace("\r\n", "\n");
            if (!_writer.TryAddSnapshot(json)) return null;
            Interlocked.Increment(ref _snapshotAccepted);
            return id;
        }

        private static List<Dictionary<string, object>> StatusesToJson(List<StatusReading> statuses)
        {
            if (statuses == null) return null;
            var result = new List<Dictionary<string, object>>(statuses.Count);
            foreach (var status in statuses)
            {
                if (status == null) continue;
                result.Add(new Dictionary<string, object>
                {
                    ["instance_id"] = status.InstanceId,
                    ["definition_id"] = status.DefinitionId,
                    ["definition_runtime_type"] = status.DefinitionRuntimeType,
                    ["name"] = status.Name,
                    ["category"] = status.Category,
                    ["remaining_seconds"] = status.RemainingSeconds,
                    ["total_duration_seconds"] = status.TotalDurationSeconds,
                    ["expires_at_wall_seconds"] = status.ExpiresAtWallSeconds,
                    ["tick_timer_seconds"] = status.TickTimerSeconds,
                    ["tick_base"] = status.TickBase,
                    ["tick_scale"] = status.TickScale,
                    ["stacks"] = status.Stacks,
                    ["stackable"] = status.Stackable,
                    ["max_stacks"] = status.MaxStacks,
                    ["tick_rate"] = status.TickRate,
                    ["applied_by_actor_id"] = status.AppliedByActorId,
                    ["instance_raw"] = status.InstanceRaw ?? new Dictionary<string, object>(),
                    ["behaviors"] = status.Behaviors ?? new List<Dictionary<string, object>>()
                });
            }
            return result;
        }

        private void EnqueueControl(Dictionary<string, object> item, bool allowStopping)
        {
            if (!allowStopping && Volatile.Read(ref _stopping) != 0) return;
            item["seq"] = _writer.NextSeq();
            _writer.TryAddEvent(JsonSerializer.Serialize(item, Compact));
        }

        /// <summary>仅由主游戏线程在伤害调用返回时调用。seq 按事件写入顺序分配。</summary>
        public bool EnqueueDamage(Dictionary<string, object> damage)
        {
            if (Volatile.Read(ref _stopping) != 0) return false;
            damage["seq"] = _writer.NextSeq();
            var json = JsonSerializer.Serialize(damage, Compact);
            if (!_writer.TryAddEvent(json)) return false;
            Interlocked.Increment(ref _damageAccepted);
            return true;
        }

        /// <summary>写入独立的契约观测；与旧 events/snapshots 共用有序队列但不改变旧 schema。</summary>
        public bool EnqueueObservation(Dictionary<string, object> observation)
        {
            if (Volatile.Read(ref _stopping) != 0) return false;
            observation["seq"] = _writer.NextSeq();
            var json = JsonSerializer.Serialize(observation, Compact);
            if (!_writer.TryAddObservation(json)) return false;
            Interlocked.Increment(ref _observationAccepted);
            return true;
        }

        private Dictionary<string, object> Counts()
        {
            lock (_dictionaryGate)
            {
                return new Dictionary<string, object>
                {
                    ["event_lines"] = _writer.EventLines,
                    ["damage_lines"] = DamageAccepted,
                    ["control_lines"] = _writer.EventLines - DamageAccepted,
                    ["snapshot_lines"] = _writer.SnapshotLines,
                    ["snapshot_accepted"] = Volatile.Read(ref _snapshotAccepted),
                    ["observation_lines"] = _writer.ObservationLines,
                    ["observation_accepted"] = ObservationAccepted,
                    ["actor_entries"] = _actors.Count,
                    ["source_entries"] = _sources.Count,
                    ["dropped"] = _writer.Dropped,
                    ["dropped_events"] = _writer.EventDropped,
                    ["dropped_snapshots"] = _writer.SnapshotDropped
                    ,["dropped_observations"] = _writer.ObservationDropped
                };
            }
        }

        /// <summary>幂等封存：停止接受事件、排空队列、写终态 manifest。</summary>
        public void Stop(string reason, float gameTime, int frame)
        {
            if (Interlocked.Exchange(ref _stopping, 1) != 0) return;
            var now = DateTimeOffset.UtcNow;
            var seal = new Dictionary<string, object>
            {
                ["schema_version"] = SchemaVersion,
                ["kind"] = "archive_seal",
                ["t"] = gameTime,
                ["t_wall"] = Iso(now),
                ["frame"] = frame,
                ["reason"] = reason
            };
            seal["seq"] = _writer.NextSeq();
            _writer.Seal(JsonSerializer.Serialize(seal, Compact));
            _manifest["ended_at"] = Iso(now);
            _manifest["ended_game_t"] = gameTime;
            _manifest["ended_frame"] = frame;
            _manifest["seal_reason"] = reason;
            _manifest["counts"] = Counts();
            _manifest["writer_errors"] = _writer.Errors;
            if (!string.IsNullOrEmpty(_writer.LastError))
                _manifest["writer_last_error"] = _writer.LastError;
            try { WriteManifest(); }
            catch (Exception ex) { ProbeLog.Error("final manifest write failed: " + ex.Message); }
        }

        private void WriteManifest()
        {
            var temp = ManifestPath + ".tmp";
            string json;
            lock (_dictionaryGate)
                json = JsonSerializer.Serialize(_manifest, Pretty).Replace("\r\n", "\n");
            File.WriteAllText(temp, json, new UTF8Encoding(false));
            File.Move(temp, ManifestPath, true);
        }
    }
}
