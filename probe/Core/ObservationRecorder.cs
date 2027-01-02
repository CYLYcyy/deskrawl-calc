using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using UnityEngine;

namespace DeskrawlProbe.Core
{
    /// <summary>
    /// Producer side of deskrawl-observation/1.0. It serializes observations and never
    /// interprets them: no skill ids, state names, layers, multipliers or damage formulas.
    /// All reads are additive evidence. Exceptions are swallowed by the hook caller.
    /// </summary>
    internal static class ObservationRecorder
    {
        private static readonly object Gate = new object();
        private static readonly Dictionary<long, WlDraft> Drafts = new Dictionary<long, WlDraft>();
        private static ArchiveSession _session;
        private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

        private sealed class ActorCapture
        {
            public IntPtr Pointer;
            public string ActorId;
            public string RuntimeType;
            public string RuntimeName;
            public long? Health;
            public long? Mana;
            public long? MaxHealth;
            public long? MaxMana;
            public int? EncounterType;
            public bool? IsEncounterBoss;
            public List<StatusReading> Statuses;
            public List<string> Warnings = new List<string>();
        }

        private sealed class WlDraft
        {
            public long Seq;
            public long Qpc;
            public float T;
            public string WallTime;
            public int FrameNo;
            public int ThreadId;
            public IntPtr Effect;
            public IntPtr Ctx;
            public IntPtr Ability;
            public IntPtr Caster;
            public IntPtr PrimaryTarget;
            public IntPtr TargetsList;
            public IntPtr ParentCtx;
            public IntPtr ParentAbility;
            public string AbilityType;
            public string AbilityName;
            public string CasterId;
            public string PrimaryTargetId;
            public readonly List<ActorCapture> Actors = new List<ActorCapture>();
            public long EffectBase;
            public byte CanCrit;
            public byte IsDirect;
            public byte SuppressVfx;
            public int RawDamageType;
            public float MoveStutter;
            public float SourceHitFraction;
            public byte Msp;
            public float Msq;
            public long Msr;
            public float Mst;
            public float Msu;
            public float Msv;
            public float Msw;
            public float Msz;
            public float Mta;
            public long Mtb;
            public string ScalingHex;
            public readonly List<float> BovScalings = new List<float>();
            public readonly List<long> BovBases = new List<long>();
        }

        internal static void Start(ArchiveSession session)
        {
            lock (Gate)
            {
                Drafts.Clear();
                _session = session;
            }
        }

        internal static void Stop()
        {
            lock (Gate)
            {
                _session = null;
                Drafts.Clear();
            }
        }

        private static float F32(IntPtr p, int offset)
            => BitConverter.Int32BitsToSingle(Marshal.ReadInt32(p, offset));

        private static string Ptr(IntPtr p)
            => p == IntPtr.Zero ? null : "0x" + p.ToInt64().ToString("x", Inv);

        private static object Finite(float value) => float.IsFinite(value) ? (object)value : null;
        private static object Finite(double? value)
            => value.HasValue && double.IsFinite(value.Value) ? (object)value.Value : null;

        internal static void CaptureWl(long seq, IntPtr self, IntPtr ctx)
        {
            var session = ProbeHost.ActiveSession;
            if (session == null || seq == 0 || self == IntPtr.Zero || ctx == IntPtr.Zero) return;
            var d = new WlDraft
            {
                Seq = seq,
                Qpc = Stopwatch.GetTimestamp(),
                T = Time.time,
                WallTime = ArchiveSession.Iso(DateTimeOffset.UtcNow),
                FrameNo = Time.frameCount,
                ThreadId = Environment.CurrentManagedThreadId,
                Effect = self,
                Ctx = ctx,
                EffectBase = Marshal.ReadInt64(self, 0x30),
                CanCrit = Marshal.ReadByte(self, 0x60),
                IsDirect = Marshal.ReadByte(self, 0x61),
                SuppressVfx = Marshal.ReadByte(self, 0x62),
                RawDamageType = Marshal.ReadInt32(self, 0x64),
                MoveStutter = F32(self, 0x68),
                SourceHitFraction = F32(self, 0x6C)
            };
            var scale = new byte[40];
            Marshal.Copy(IntPtr.Add(self, 0x38), scale, 0, scale.Length);
            d.ScalingHex = BitConverter.ToString(scale).Replace("-", "").ToLowerInvariant();
            d.Ability = ReadPtr(ctx, 0x10);
            d.Caster = ReadPtr(ctx, 0x58);
            d.PrimaryTarget = ReadPtr(ctx, 0x60);
            d.TargetsList = ReadPtr(ctx, 0x68);
            d.ParentCtx = ReadPtr(ctx, 0x18);
            d.ParentAbility = ReadPtr(ctx, 0x20);
            d.Msp = Marshal.ReadByte(ctx, 0x89);
            d.Msq = F32(ctx, 0x8C);
            d.Msr = Marshal.ReadInt64(ctx, 0x90);
            d.Mst = F32(ctx, 0xA0);
            d.Msu = F32(ctx, 0xA4);
            d.Msv = F32(ctx, 0xA8);
            d.Msw = F32(ctx, 0xAC);
            d.Msz = F32(ctx, 0xC0);
            d.Mta = F32(ctx, 0xC4);
            d.Mtb = Marshal.ReadInt64(ctx, 0xC8);
            if (d.Ability != IntPtr.Zero)
            {
                d.AbilityType = Il2CppHooks.ClassName(d.Ability);
                d.AbilityName = DamageRecorder.CleanName(Il2CppHooks.ObjName(d.Ability));
            }

            var player = DamageRecorder.ReadActivePlayerPointer();
            // Register the actual effect call participants before reading AppliedBy references.
            if (d.PrimaryTarget != IntPtr.Zero)
            {
                d.PrimaryTargetId = DamageRecorder.ActorId(d.PrimaryTarget);
                DamageRecorder.RegisterActor(session, d.PrimaryTarget, IsPlayer(d.PrimaryTarget) ? "player_self" : "enemy",
                    IsPlayer(d.PrimaryTarget) ? "player" : "unknown");
            }
            if (d.Caster != IntPtr.Zero)
            {
                d.CasterId = DamageRecorder.ActorId(d.Caster);
                DamageRecorder.RegisterActor(session, d.Caster, IsPlayer(d.Caster) ? "player_self" : "unknown",
                    IsPlayer(d.Caster) ? "player" : "unknown");
            }
            if (player != IntPtr.Zero)
                DamageRecorder.RegisterActor(session, player, "player_self", "player");
            AddCapturedActor(session, d, d.PrimaryTarget);
            AddCapturedActor(session, d, d.Caster);
            AddCapturedActor(session, d, player);
            lock (Gate)
            {
                if (ReferenceEquals(_session, session)) Drafts[seq] = d;
            }
        }

        private static bool IsPlayer(IntPtr p)
            => p != IntPtr.Zero && DamageRecorder._playerClass != IntPtr.Zero && Il2CppHooks.IsA(p, DamageRecorder._playerClass);

        private static int? EnemyEncounterType(IntPtr p)
        {
            if (p == IntPtr.Zero || DamageRecorder._enemyClass == IntPtr.Zero || DamageRecorder._enemyEncounterOffset < 0 ||
                !Il2CppHooks.IsA(p, DamageRecorder._enemyClass)) return null;
            try { return Marshal.ReadInt32(p, DamageRecorder._enemyEncounterOffset); }
            catch { return null; }
        }

        private static bool? EnemyEncounterBoss(IntPtr p)
        {
            if (p == IntPtr.Zero || DamageRecorder._enemyClass == IntPtr.Zero || DamageRecorder._enemyBossOffset < 0 ||
                !Il2CppHooks.IsA(p, DamageRecorder._enemyClass)) return null;
            try { return Marshal.ReadByte(p, DamageRecorder._enemyBossOffset) != 0; }
            catch { return null; }
        }

        private static void AddCapturedActor(ArchiveSession session, WlDraft draft, IntPtr pointer)
        {
            if (pointer == IntPtr.Zero) return;
            foreach (var existing in draft.Actors)
                if (existing.Pointer == pointer) return;
            var state = new DamageRecorder.HitState();
            long? maxHealth = null;
            long? maxMana = null;
            if (IsPlayer(pointer)) DamageRecorder.ReadActivePlayerResourceMax(out maxHealth, out maxMana);
            var actor = new ActorCapture
            {
                Pointer = pointer,
                ActorId = DamageRecorder.ActorId(pointer),
                RuntimeType = Il2CppHooks.ClassName(pointer),
                RuntimeName = DamageRecorder.CleanName(Il2CppHooks.ObjName(pointer)),
                Health = DamageRecorder.ReadResource(pointer, DamageRecorder._hpOffset),
                Mana = DamageRecorder.ReadResource(pointer, DamageRecorder._manaOffset),
                MaxHealth = maxHealth,
                MaxMana = maxMana,
                EncounterType = EnemyEncounterType(pointer),
                IsEncounterBoss = EnemyEncounterBoss(pointer),
                Statuses = DamageRecorder.ReadStatuses(session, pointer, "observation", state)
            };
            actor.Warnings.AddRange(state.Warnings);
            draft.Actors.Add(actor);
        }

        private static IntPtr ReadPtr(IntPtr p, int offset) => Marshal.ReadIntPtr(p, offset);

        internal static void NoteBov(long seq, long baseDamage, float scaling)
        {
            if (seq == 0) return;
            lock (Gate)
            {
                if (Drafts.TryGetValue(seq, out var d))
                {
                    d.BovBases.Add(baseDamage);
                    d.BovScalings.Add(scaling);
                }
            }
        }

        internal static void EndWl(long seq)
        {
            lock (Gate) { Drafts.Remove(seq); }
        }

        private static void Miss(List<Dictionary<string, object>> missing, string path, string reason, string requiredFor)
        {
            missing.Add(new Dictionary<string, object>
            {
                ["path"] = path,
                ["reason"] = reason,
                ["required_for"] = requiredFor
            });
        }

        private static Dictionary<string, object> Resource(long? current, long? max)
        {
            return new Dictionary<string, object>
            {
                ["current"] = current.HasValue ? (object)current.Value : null,
                ["max"] = max.HasValue ? (object)max.Value : null
            };
        }

        private static Dictionary<string, object> Status(StatusReading r, string owner)
        {
            var timing = new Dictionary<string, object>
            {
                ["remaining_seconds"] = Finite(r.RemainingSeconds),
                ["total_duration_seconds"] = Finite(r.TotalDurationSeconds),
                ["tick_timer_seconds"] = Finite(r.TickTimerSeconds),
                ["tick_rate"] = Finite(r.TickRate),
                ["expires_at_wall_seconds"] = Finite(r.ExpiresAtWallSeconds)
            };
            var raw = new Dictionary<string, object>
            {
                ["category"] = r.Category,
                ["stackable"] = r.Stackable.HasValue ? (object)r.Stackable.Value : null,
                ["max_stacks"] = r.MaxStacks.HasValue ? (object)r.MaxStacks.Value : null,
                ["tick_base"] = Finite(r.TickBase),
                ["tick_scale"] = Finite(r.TickScale),
                ["instance_raw"] = r.InstanceRaw
            };
            return new Dictionary<string, object>
            {
                ["instance_id"] = r.InstanceId,
                ["definition"] = new Dictionary<string, object>
                {
                    ["runtime_type"] = r.DefinitionRuntimeType,
                    ["runtime_name"] = r.Name,
                    ["archive_ref"] = r.DefinitionId
                },
                ["owner_actor_id"] = owner,
                ["applied_by_actor_id"] = r.AppliedByActorId,
                ["stacks"] = r.Stacks.HasValue ? (object)r.Stacks.Value : null,
                ["charges"] = null,
                ["timing"] = timing,
                ["behaviors"] = r.Behaviors,
                ["raw_fields"] = raw
            };
        }

        private static Dictionary<string, object> MakeActor(string id, List<string> roles, long? health, long? mana,
            long? maxHealth, long? maxMana,
            List<StatusReading> statuses, string runtimeType, string runtimeName, int? encounterType,
            bool? isEncounterBoss, List<string> warnings,
            List<Dictionary<string, object>> missing)
        {
            var prefix = "state.actors[" + id + "]";
            var list = new List<object>();
            if (statuses != null)
                foreach (var s in statuses) list.Add(Status(s, id));
            if (health == null) Miss(missing, prefix + ".resources.health.current", "resource_unavailable", "resource-dependent formulas");
            if (mana == null) Miss(missing, prefix + ".resources.mana.current", "resource_unavailable", "resource-dependent formulas");
            if (maxHealth == null) Miss(missing, prefix + ".resources.health.max", "max_resource_not_collected", "max-resource-dependent formulas");
            if (maxMana == null) Miss(missing, prefix + ".resources.mana.max", "max_resource_not_collected", "max-resource-dependent formulas");
            if (statuses == null)
                Miss(missing, prefix + ".statuses", "status_list_unavailable", "active state observation");
            Miss(missing, prefix + ".attributes", "attributes_not_collected_in_observation", "attribute-dependent formulas; build is referenced separately");
            // Raw Enemy.EncounterType is authoritative for an Enemy subclass. Never infer
            // elite status from damage math or from the runtime type's name.
            var isDummy = string.Equals(runtimeType, "TrainingDummy", StringComparison.Ordinal);
            var flags = new Dictionary<string, object>
            {
                ["is_training_dummy"] = runtimeType != null ? (object)isDummy : null,
                ["is_elite"] = encounterType.HasValue ? (object)(encounterType.Value == 1) : null,
                ["encounter_type_raw"] = encounterType.HasValue ? (object)encounterType.Value : null,
                ["is_encounter_boss"] = isEncounterBoss.HasValue ? (object)isEncounterBoss.Value : null
            };
            if (flags["is_elite"] == null)
                Miss(missing, prefix + ".flags.is_elite", "encounter_type_not_collected", "elite-dependent formulas");
            if (flags["is_training_dummy"] == null)
                Miss(missing, prefix + ".flags.is_training_dummy", "runtime_type_unavailable", "target-kind-dependent formulas");
            var role = roles.Count > 0 ? roles[0] : "support";
            return new Dictionary<string, object>
            {
                ["actor_id"] = id,
                ["role_in_hit"] = role,
                ["roles"] = new List<string>(roles),
                ["runtime_type"] = runtimeType,
                ["runtime_name"] = runtimeName,
                ["resources"] = new Dictionary<string, object>
                {
                    ["health"] = Resource(health, maxHealth),
                    ["mana"] = Resource(mana, maxMana)
                },
                ["attributes"] = new Dictionary<string, object>(),
                ["flags"] = flags,
                ["statuses"] = list
            };
        }

        internal static void Complete(DamageRecorder.Frame frame, long amount, byte crit, int damageType, int d,
            byte canDodge, IntPtr attacker, IntPtr source, string attackerId, bool attackerIsPlayer, string sourceId,
            string sourceRuntimeType, string sourceRuntimeName, bool isDot, string typeName, byte result)
        {
            var session = frame.Session;
            if (session == null || !ReferenceEquals(ProbeHost.ActiveSession, session)) return;
            WlDraft draft;
            lock (Gate)
            {
                if (!ReferenceEquals(_session, session) || frame.WlSeq == 0 || !Drafts.TryGetValue(frame.WlSeq, out draft))
                    draft = null;
            }
            var missing = new List<Dictionary<string, object>>();
            var capturedPoint = draft != null ? "effect_call" : "before_call";
            var actors = new List<Dictionary<string, object>>();
            var rolesByPointer = new Dictionary<IntPtr, List<string>>();
            if (draft != null)
            {
                AddRole(rolesByPointer, attacker, "attacker");
                AddRole(rolesByPointer, draft.Caster, "caster");
                AddRole(rolesByPointer, frame.Target, "target");
                foreach (var a in draft.Actors)
                {
                    if (!rolesByPointer.TryGetValue(a.Pointer, out var roles)) continue;
                    actors.Add(MakeActor(a.ActorId, roles, a.Health, a.Mana, a.MaxHealth, a.MaxMana, a.Statuses, a.RuntimeType, a.RuntimeName,
                        a.EncounterType, a.IsEncounterBoss, a.Warnings, missing));
                }
                // 判断依据必须是 draft.Actors 里实际有没有捕获到本次受击者（frame.Target），
                // 不能查 rolesByPointer —— frame.Target 刚被 AddRole 加进去，ContainsKey 恒真。
                var targetCaptured = false;
                foreach (var a in draft.Actors)
                    if (a.Pointer == frame.Target) { targetCaptured = true; break; }
                if (!targetCaptured)
                {
                    // The actual TakeDamage target was not the primary target captured at xa entry.
                    // Keep the real target boundary observations, but never label them effect-call state.
                    capturedPoint = "before_call";
                    Miss(missing, "state.capture_point", "take_damage_target_not_in_wl_state", "effect_call state for the actual target");
                }
            }

            var appended = new HashSet<string>();
            foreach (var a in actors)
            {
                if (a.TryGetValue("actor_id", out var existingId) && existingId is string sid && !string.IsNullOrEmpty(sid)) appended.Add(sid);
            }
            if (draft == null || capturedPoint != "effect_call")
            {
                // Fallback uses only DamageRecorder's own before-call hook snapshot. It is explicitly
                // marked before_call and never promoted to effect_call.
                if (!string.IsNullOrEmpty(frame.Before.TargetActorId) && appended.Add(frame.Before.TargetActorId))
                {
                    var roles = new List<string> { "target" };
                    // 目标运行时类型与敌人标志仍从 frame.Target 指针只读取得（Fallback 之前把它们传成 null，
                    // 会让首领/精英口径不可观测；DoT 与次目标回退都依赖这些原始字段）。
                    string tgtType = null, tgtName = null;
                    int? tgtEnc = null;
                    bool? tgtBoss = null;
                    if (frame.Target != IntPtr.Zero)
                    {
                        tgtType = Il2CppHooks.ClassName(frame.Target);
                        tgtName = DamageRecorder.CleanName(Il2CppHooks.ObjName(frame.Target));
                        tgtEnc = EnemyEncounterType(frame.Target);
                        tgtBoss = EnemyEncounterBoss(frame.Target);
                    }
                    actors.Add(MakeActor(frame.Before.TargetActorId, roles, frame.Before.TargetHealth, null, null, null,
                        frame.Before.TargetStatuses, tgtType, tgtName, tgtEnc, tgtBoss, frame.Before.Warnings, missing));
                }
                if (!string.IsNullOrEmpty(frame.Before.AttackerActorId) && appended.Add(frame.Before.AttackerActorId))
                {
                    var roles = new List<string> { "attacker" };
                    actors.Add(MakeActor(frame.Before.AttackerActorId, roles, frame.Before.AttackerHealth,
                        frame.Before.AttackerMana, null, null, frame.Before.AttackerStatuses, null, null, null, null,
                        frame.Before.Warnings, missing));
                }
                if (!string.IsNullOrEmpty(frame.Before.PlayerActorId) && appended.Add(frame.Before.PlayerActorId))
                {
                    var roles = new List<string> { frame.Before.PlayerActorId == attackerId ? "attacker" : "support" };
                    actors.Add(MakeActor(frame.Before.PlayerActorId, roles, frame.Before.PlayerHealth,
                        frame.Before.PlayerMana, frame.Before.PlayerMaxHealth, frame.Before.PlayerMaxMana,
                        frame.Before.PlayerStatuses, null, null, null, null,
                        frame.Before.Warnings, missing));
                }
            }

            var activePlayerId = frame.Before.PlayerActorId;
            if (draft != null)
            {
                foreach (var a in draft.Actors)
                    if (a.Pointer != IntPtr.Zero && (a.Pointer == attacker || IsPlayer(a.Pointer))) { activePlayerId = a.ActorId; break; }
            }
            var targetId = frame.Before.TargetActorId;
            string casterId = draft?.CasterId;
            // 绑定身份只记录原生事实：同一个 wl 是否有 draft、是否为 DoT、原始 IsDirect 字节。
            // 非直伤 wl（IsDirect=0）仍是这一个 wl 实际结算的效果，保留 wl 引用与原始参数；
            // 它是否对应引擎已建模的某一段（例如唤雷者六件套闪电球）由消费端判断。
            bool hasBoundEffect = ObservationBinding.HasBoundEffect(draft != null, isDot);
            string dotStatusInstanceId = null;
            if (isDot && !string.IsNullOrEmpty(sourceRuntimeName) && frame.Before.TargetStatuses != null)
            {
                // DoT 跳数绑定到施加它的状态实例：当次目标状态列表里同名实例（如 Burn）的 instance_id。
                foreach (var st in frame.Before.TargetStatuses)
                {
                    if (st != null && st.Name == sourceRuntimeName && !string.IsNullOrEmpty(st.InstanceId))
                    { dotStatusInstanceId = st.InstanceId; break; }
                }
            }
            var kind = isDot
                ? (dotStatusInstanceId != null ? "dot_tick" : "unknown")
                : ObservationBinding.Kind(draft != null, false, draft != null && draft.IsDirect != 0);
            string effectRef = hasBoundEffect ? "wl-" + draft.Seq.ToString(Inv) : null;
            if (isDot)
            {
                if (dotStatusInstanceId == null)
                    Miss(missing, "binding.kind", "dot_tick_without_source_status_instance_binding", "path-specific binding");
            }
            else if (draft == null)
                Miss(missing, "binding.effect_instance_id", "no_bound_wl_effect_for_this_hit", "direct_effect binding");

            if (string.IsNullOrEmpty(targetId) || actors.Count == 0)
                Miss(missing, "actors.target_ids", "target_identity_unavailable", "target selection and conditions");
            if (string.IsNullOrEmpty(attackerId))
                Miss(missing, "actors.attacker_id", "attacker_object_absent", "attacker build and state");

            var effectRaw = draft == null ? null : new Dictionary<string, object>
            {
                ["attack_scaling_hex"] = draft.ScalingHex,
                ["effect_plus_0x30_base"] = draft.EffectBase,
                ["damage_type_raw"] = draft.RawDamageType,
                ["can_crit_byte"] = draft.CanCrit,
                ["is_direct_byte"] = draft.IsDirect,
                ["suppress_vfx_byte"] = draft.SuppressVfx,
                ["move_stutter"] = Finite(draft.MoveStutter),
                ["source_hit_fraction"] = Finite(draft.SourceHitFraction)
            };
            object observedScaling = null;
            object baseDamage = null;
            if (draft != null)
            {
                var finiteScales = new List<float>();
                foreach (var v in draft.BovScalings) if (float.IsFinite(v)) finiteScales.Add(v);
                if (finiteScales.Count == 0)
                    Miss(missing, "effect.observed_scaling", "no_finite_player_bov_scaling_observed_for_wl", "direct_effect scaling");
                else
                {
                    var same = true;
                    for (var i = 1; i < finiteScales.Count; i++) if (finiteScales[i] != finiteScales[0]) { same = false; break; }
                    if (same) observedScaling = finiteScales[0];
                    else Miss(missing, "effect.observed_scaling", "multiple_distinct_player_bov_scalings_for_one_wl", "direct_effect scaling");
                    if (finiteScales.Count != draft.BovScalings.Count)
                        Miss(missing, "effect.observed_scaling", "non_finite_player_bov_scaling_observed", "direct_effect scaling");
                }
                if (draft.BovBases.Count == 0) baseDamage = draft.EffectBase;
                else
                {
                    var sameBase = true;
                    for (var i = 1; i < draft.BovBases.Count; i++) if (draft.BovBases[i] != draft.BovBases[0]) { sameBase = false; break; }
                    if (sameBase) baseDamage = draft.BovBases[0];
                    else Miss(missing, "effect.base_damage", "multiple_distinct_player_bov_base_inputs_for_one_wl", "direct_effect base damage");
                }
                if (string.IsNullOrEmpty(draft.AbilityName))
                    Miss(missing, "effect.ability_runtime_name", "ability_object_or_name_unavailable_at_wl", "skill identification and formula selection");
                if (string.IsNullOrEmpty(sourceRuntimeType))
                    Miss(missing, "source.runtime_type", "source_runtime_type_unavailable", "source identity");
            }
            if (draft == null)
            {
                Miss(missing, "effect.ability_runtime_name", "no_effect_call_bound", "direct_effect identification");
                Miss(missing, "effect.observed_scaling", "no_effect_call_bound", "direct_effect scaling");
                Miss(missing, "effect.scaling_raw", "no_effect_call_bound", "direct_effect scaling raw input");
                Miss(missing, "effect.base_damage", "no_effect_call_bound", "direct_effect base damage");
                if (string.IsNullOrEmpty(sourceRuntimeType))
                    Miss(missing, "source.runtime_type", "source_runtime_type_unavailable", "source identity");
            }

            var buildRef = attackerId != null && attackerId == activePlayerId ? "manifest.build" : null;
            var buildLinked = buildRef != null ? "nearest_build" : null;
            if (buildRef == null)
                Miss(missing, "build.snapshot_ref", attackerId == null ? "attacker_identity_unavailable" :
                    attackerId != activePlayerId ? "attacker_build_not_linked_to_active_player_snapshot" : "active_player_build_unavailable",
                    "attacker build evidence");

            var evidence = new Dictionary<string, object> { ["native_operand_trace"] = null };
            if (draft != null)
            {
                evidence["native_operand_trace"] = new Dictionary<string, object>
                {
                    ["wl_seq"] = draft.Seq,
                    ["wl_qpc"] = draft.Qpc,
                    ["thread_id"] = draft.ThreadId,
                    ["effect_ptr"] = Ptr(draft.Effect),
                    ["ctx_ptr"] = Ptr(draft.Ctx),
                    ["ability_ptr"] = Ptr(draft.Ability),
                    ["caster_ptr"] = Ptr(draft.Caster),
                    ["primary_target_ptr"] = Ptr(draft.PrimaryTarget),
                    ["targets_ptr"] = Ptr(draft.TargetsList),
                    ["bov_scaling_inputs"] = draft.BovScalings.ConvertAll(v => (object)Finite(v)),
                    ["bov_base_inputs"] = draft.BovBases.ConvertAll(v => (object)v),
                    ["ctx_raw_numbers"] = new Dictionary<string, object>
                    {
                        ["msp_byte"] = draft.Msp,
                        ["msq"] = Finite(draft.Msq),
                        ["msr"] = draft.Msr,
                        ["mst"] = Finite(draft.Mst),
                        ["msu"] = Finite(draft.Msu),
                        ["msv"] = Finite(draft.Msv),
                        ["msw"] = Finite(draft.Msw),
                        ["msz"] = Finite(draft.Msz),
                        ["mta"] = Finite(draft.Mta),
                        ["mtb"] = draft.Mtb
                    }
                };
            }

            var parentHit = frame.ParentCallId.HasValue ? "hit-" + frame.ParentCallId.Value.ToString(Inv) : null;
            var obs = new Dictionary<string, object>
            {
                ["contract"] = ArchiveSession.ObservationContract,
                ["hit_id"] = "hit-" + frame.CallId.ToString(Inv),
                ["archive_id"] = session.Id,
                ["captured"] = new Dictionary<string, object>
                {
                    ["game_time"] = draft != null ? (object)draft.T : frame.T,
                    ["wall_time"] = draft != null ? draft.WallTime : frame.TWall,
                    ["frame"] = draft != null ? (object)draft.FrameNo : frame.FrameNo,
                    ["qpc"] = draft != null ? (object)draft.Qpc : null
                },
                ["binding"] = new Dictionary<string, object>
                {
                    ["kind"] = kind,
                    ["effect_instance_id"] = effectRef,
                    ["source_status_instance_id"] = isDot && kind == "dot_tick" ? dotStatusInstanceId : null,
                    ["parent_hit_id"] = parentHit,
                    ["parent_evidence"] = parentHit != null ? "nested Enemy.bqp call observed on DamageRecorder hook stack" : null
                },
                ["result"] = new Dictionary<string, object>
                {
                    ["amount"] = amount,
                    ["critical"] = crit != 0,
                    ["is_dot"] = isDot,
                    ["raw_damage_type"] = damageType,
                    ["damage_type"] = typeName,
                    ["returned"] = result != 0
                },
                ["source"] = new Dictionary<string, object>
                {
                    ["archive_ref"] = sourceId,
                    ["runtime_kind"] = sourceRuntimeType != null ? DamageRecorder.SourceKind(sourceRuntimeType) : (sourceId != null ? "player_direct" : "unknown"),
                    ["runtime_type"] = sourceRuntimeType,
                    ["runtime_name"] = sourceRuntimeName ?? (sourceId != null && sourceRuntimeType == null ? "basic_attack_direct" : null),
                    ["actor_id"] = attackerId
                },
                ["actors"] = new Dictionary<string, object>
                {
                    ["attacker_id"] = attackerId,
                    ["caster_id"] = casterId,
                    ["target_ids"] = string.IsNullOrEmpty(targetId) ? new List<string>() : new List<string> { targetId }
                },
                ["state"] = new Dictionary<string, object>
                {
                    ["capture_point"] = capturedPoint,
                    ["linked_at"] = null,
                    ["actors"] = actors
                },
                ["build"] = new Dictionary<string, object>
                {
                    ["attacker_id"] = attackerId,
                    ["linked_at"] = buildLinked,
                    ["snapshot_ref"] = buildRef
                },
                ["effect"] = new Dictionary<string, object>
                {
                    ["effect_ref"] = effectRef,
                    ["ability_runtime_type"] = draft?.AbilityType,
                    ["ability_runtime_name"] = draft?.AbilityName,
                    ["damage_type"] = draft != null ? DamageRecorder.DamageTypeName(draft.RawDamageType) : null,
                    ["can_crit"] = draft != null ? (object)(draft.CanCrit != 0) : null,
                    ["is_direct"] = draft != null ? (object)(draft.IsDirect != 0) : null,
                    ["observed_scaling"] = observedScaling,
                    ["scaling_raw"] = effectRaw,
                    ["base_damage"] = baseDamage,
                    ["targets_ref"] = draft != null && draft.TargetsList != IntPtr.Zero ? "wl-" + draft.Seq.ToString(Inv) + ":targets-list" : null
                },
                ["evidence"] = evidence,
                ["completeness"] = new Dictionary<string, object>
                {
                    ["status"] = missing.Count == 0 ? "complete" : "partial",
                    ["missing"] = missing
                }
            };
            // "effect" is the direct-effect action block; keep it only when an xa action was observed.
            // For fallback observations the explicitly partial marker and missing paths explain its absence.
            if (draft == null) obs.Remove("effect");
            session.EnqueueObservation(obs);
        }

        private static void AddRole(Dictionary<IntPtr, List<string>> map, IntPtr pointer, string role)
        {
            if (pointer == IntPtr.Zero) return;
            if (!map.TryGetValue(pointer, out var roles)) map[pointer] = roles = new List<string>();
            if (!roles.Contains(role)) roles.Add(role);
        }
    }
}
