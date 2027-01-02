using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;
using UnityEngine;

namespace DeskrawlProbe.Core
{
    /// <summary>
    /// Enemy.TakeDamage（当前版本 bqp 的 8 参覆写）虚拟槽钩子。
    /// 只观察：所有参数原样传给原作；采集代码异常不会改变返回值，原作异常继续向游戏传播。
    /// </summary>
    internal static class DamageRecorder
    {
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate byte TakeDamageFn(IntPtr self, long a, byte b, int c, int d, byte e,
            IntPtr attacker, IntPtr source, byte h, IntPtr mi);

        /// <summary>一次调用边界上的资源观测；null 表示该字段这次没有可信读数，不是 0。</summary>
        internal sealed class HitState
        {
            public string TargetActorId;
            public long? TargetHealth;
            public string PlayerActorId;
            public long? PlayerHealth;
            public long? PlayerMana;
            public long? PlayerMaxHealth;
            public long? PlayerMaxMana;
            public List<StatusReading> TargetStatuses;
            public List<StatusReading> PlayerStatuses;
            public string AttackerActorId;
            public long? AttackerHealth;
            public long? AttackerMana;
            public List<StatusReading> AttackerStatuses;
            public readonly List<string> Warnings = new List<string>();
        }

        internal sealed class Frame
        {
            public ArchiveSession Session;
            public long CallId;
            public Frame Parent;
            public long? ParentCallId;
            public long RootCallId;
            public IntPtr Target;
            public HitState Before;
            public long Nested;
            public bool NestedUnavailable;
            public float T;
            public string TWall;
            public int FrameNo;
            public long WlSeq;
            public IntPtr Attacker;
        }

        private const int ExpectedHpOffset = 0x118;
        private const int ExpectedManaOffset = 0x120;
        private const int ExpectedStatusControllerOffset = 0x130;
        // TrainingDummy 的原始生命上限/当前值是 1e17；旧上限 1e12 会把合法的假人血条当成不可读。
        private const long MaxResourceValue = 999_999_999_999_999_999L;
        private static TakeDamageFn _orig;
        internal static int _hpOffset = -1;
        internal static int _manaOffset = -1;
        internal static int _statusControllerOffset = -1;
        internal static int _enemyEncounterOffset = -1;
        internal static int _enemyBossOffset = -1;
        internal static IntPtr _playerClass;
        internal static IntPtr _enemyClass;
        private static readonly Stack<Frame> Frames = new Stack<Frame>();
        private static readonly Dictionary<IntPtr, string> ActorIds = new Dictionary<IntPtr, string>();
        private static readonly Dictionary<IntPtr, string> SourceIds = new Dictionary<IntPtr, string>();
        private static readonly Dictionary<IntPtr, string> StatusIds = new Dictionary<IntPtr, string>();
        private static long _nextCallId;
        private static int _nextActorId;
        private static int _nextSourceId;
        private static int _nextStatusId;
        private static string _directSourceId;
        private static long _seenCalls;
        private static string _installError;

        public static bool Installed { get; private set; }
        public static string Error => _installError ?? (Installed ? null : "not installed");
        public static bool Armed => Installed && Volatile.Read(ref Il2CppHooks.PatchedCount) > 0;
        public static string HookState => "patched=" + Volatile.Read(ref Il2CppHooks.PatchedCount) +
                                          ", hp_offset=0x" + Volatile.Read(ref _hpOffset).ToString("X") +
                                          ", mana_offset=0x" + Volatile.Read(ref _manaOffset).ToString("X");
        public static long SeenCalls => Interlocked.Read(ref _seenCalls);

        public static bool Install(out string error)
        {
            error = null;
            try
            {
                _hpOffset = Il2CppHooks.FieldOffset<Character>("<nku>k__BackingField", -1);
                if (_hpOffset != ExpectedHpOffset)
                    throw new InvalidOperationException("Character HP offset mismatch: got " + _hpOffset +
                                                         ", expected " + ExpectedHpOffset);
                _manaOffset = Il2CppHooks.FieldOffset<Character>("<nkv>k__BackingField", -1);
                if (_manaOffset != ExpectedManaOffset)
                    throw new InvalidOperationException("Character mana offset mismatch: got " + _manaOffset +
                                                         ", expected " + ExpectedManaOffset);
                _statusControllerOffset = Il2CppHooks.FieldOffset<Character>("<nkx>k__BackingField", -1);
                if (_statusControllerOffset != ExpectedStatusControllerOffset)
                    throw new InvalidOperationException("Character status controller offset mismatch: got " +
                                                        _statusControllerOffset + ", expected " + ExpectedStatusControllerOffset);
                _playerClass = Il2CppHooks.ClassOf<Player>();
                if (_playerClass == IntPtr.Zero) throw new InvalidOperationException("Player interop class is null");
                _enemyClass = Il2CppHooks.ClassOf<Enemy>();
                if (_enemyClass == IntPtr.Zero) throw new InvalidOperationException("Enemy interop class is null");
                _enemyEncounterOffset = Il2CppHooks.FieldOffset<Enemy>("EncounterType", -1);
                _enemyBossOffset = Il2CppHooks.FieldOffset<Enemy>("IsEncounterBoss", -1);

                var method = Il2CppHooks.FindBySignature(typeof(Enemy), typeof(bool),
                    typeof(long), typeof(bool), typeof(DamageType), typeof(int), typeof(bool),
                    typeof(Character), typeof(ScriptableObject), typeof(bool));
                if (method == null) throw new MissingMethodException("Enemy", "TakeDamage(8-arg override)");
                var nativeParams = string.Join(",", Array.ConvertAll(method.GetParameters(), p => p.ParameterType.Name));
                ProbeLog.Info("resolved " + method.DeclaringType?.Name + "." + method.Name + "(" + nativeParams + ")");
                _orig = Il2CppHooks.HookVirtual<TakeDamageFn>(method, Hook);
                if (_orig == null) throw new InvalidOperationException("virtual hook returned a null original delegate");
                Installed = true;
                ProbeLog.Info("damage hook queued for vtable patch; HP <nku> at 0x118, mana <nkv> at 0x120, status <nkx> at 0x130");
                return true;
            }
            catch (Exception ex)
            {
                _installError = ex.GetType().Name + ": " + ex.Message;
                error = _installError;
                ProbeLog.Error("damage hook install failed: " + ex);
                Installed = false;
                return false;
            }
        }

        public static void OnSessionStarted()
        {
            // 会话只能在两次原调用之间开始/结束，此时栈应为空；防御性清掉旧会话的残留。
            if (Frames.Count > 0) Frames.Clear();
            ActorIds.Clear();
            SourceIds.Clear();
            StatusIds.Clear();
            Interlocked.Exchange(ref _nextCallId, 0);
            Interlocked.Exchange(ref _nextActorId, 0);
            Interlocked.Exchange(ref _nextSourceId, 0);
            Interlocked.Exchange(ref _nextStatusId, 0);
            _directSourceId = null;
        }

        private static byte Hook(IntPtr self, long amount, byte crit, int damageType, int d, byte canDodge,
            IntPtr attacker, IntPtr source, byte flagH, IntPtr mi)
        {
            var session = ProbeHost.ActiveSession;
            Frame frame = null;
            if (session != null)
            {
                    try { frame = Begin(session, self, attacker); }
                catch (Exception ex) { ProbeHost.NoteError("damage begin: " + ex.Message); }
            }

            byte result = 0;
            var returned = false;
            try
            {
                result = _orig(self, amount, crit, damageType, d, canDodge, attacker, source, flagH, mi);
                returned = true;
                return result;
            }
            finally
            {
                if (frame != null)
                {
                    try
                    {
                        if (Frames.Count > 0 && ReferenceEquals(Frames.Peek(), frame)) Frames.Pop();
                        else
                        {
                            Frames.Clear();
                            ProbeHost.NoteError("damage frame stack lost sync");
                        }
                        if (returned) Complete(frame, amount, crit, damageType, d, canDodge, attacker, source, flagH, result);
                    }
                    catch (Exception ex) { ProbeHost.NoteError("damage complete: " + ex.Message); }
                }
            }
        }

        private static Frame Begin(ArchiveSession session, IntPtr target, IntPtr attacker)
        {
            var parent = Frames.Count > 0 ? Frames.Peek() : null;
            var id = Interlocked.Increment(ref _nextCallId);
            var state = ReadHitState(session, target, attacker);
            var frame = new Frame
            {
                Session = session,
                CallId = id,
                Parent = parent,
                ParentCallId = parent?.CallId,
                RootCallId = parent?.RootCallId ?? id,
                Target = target,
                Before = state,
                T = Time.time,
                TWall = ArchiveSession.Iso(DateTimeOffset.UtcNow),
                FrameNo = Time.frameCount,
                WlSeq = NativeOperandTrace.CurrentWlSeq,
                Attacker = attacker
            };
            Frames.Push(frame);
            return frame;
        }

        internal static long? ReadResource(IntPtr character, int offset)
        {
            if (character == IntPtr.Zero) return null;
            try
            {
                var value = Marshal.ReadInt64(character, offset);
                return value >= 0 && value <= MaxResourceValue ? value : (long?)null;
            }
            catch { return null; }
        }

        /// <summary>
        /// 当前玩家的运行时资源上限。PlayerData 是游戏的只读 HUD 数据单例，字段是普通
        /// long（0x70 MaxHP / 0x80 MaxMana），不是构筑推算值。只在本插件自己的观测点读取；
        /// 单例不可用或值域异常时为 null，由观测契约报告缺失。
        /// </summary>
        internal static void ReadActivePlayerResourceMax(out long? maxHealth, out long? maxMana)
        {
            maxHealth = null;
            maxMana = null;
            try
            {
                var data = PlayerData.qbe;
                if (data == null || data.WasCollected) return;
                var pointer = data.Pointer;
                if (pointer == IntPtr.Zero) return;
                var health = Marshal.ReadInt64(pointer, 0x70);
                var mana = Marshal.ReadInt64(pointer, 0x80);
                if (health > 0 && health <= MaxResourceValue) maxHealth = health;
                if (mana > 0 && mana <= MaxResourceValue) maxMana = mana;
            }
            catch { }
        }

        /// <summary>
        /// 经 GameManager 单例读取当前玩家。只在插件自己的伤害钩子里尝试；任何一项不可用都表示
        /// “这次没有可信玩家读数”，不改变原始伤害调用。是否为空由资源值域和 original 调用结果共同验证。
        /// </summary>
        internal static IntPtr ReadActivePlayerPointer()
        {
            try
            {
                var gameManager = GameManager.oqm;
                if (gameManager == null || gameManager.WasCollected) return IntPtr.Zero;
                var combat = gameManager.PlayerCombatController;
                if (combat == null || combat.WasCollected) return IntPtr.Zero;
                var player = combat.Player;
                if (player == null || player.WasCollected) return IntPtr.Zero;
                var pointer = player.Pointer;
                return pointer != IntPtr.Zero && Il2CppHooks.IsA(pointer, _playerClass) ? pointer : IntPtr.Zero;
            }
            catch { return IntPtr.Zero; }
        }

        private static HitState ReadHitState(ArchiveSession session, IntPtr target, IntPtr attacker)
        {
            var state = new HitState { TargetActorId = ActorId(target) };
            if (string.IsNullOrEmpty(state.TargetActorId))
            {
                state.Warnings.Add("target_absent");
                return state;
            }
            RegisterActor(session, target, "enemy", "unknown");

            state.TargetHealth = ReadResource(target, _hpOffset);
            if (!state.TargetHealth.HasValue) state.Warnings.Add("target_health_unavailable");

            var player = ReadActivePlayerPointer();
            if (player == IntPtr.Zero)
            {
                state.Warnings.Add("active_player_unavailable");
            }
            else
            {
                // 先把实际玩家登记到字典，再读状态里的 AppliedBy；否则同一指针可能先被登记成 unknown。
                state.PlayerActorId = RegisterActor(session, player, "player_self", "player");
                state.PlayerHealth = ReadResource(player, _hpOffset);
                if (!state.PlayerHealth.HasValue) state.Warnings.Add("active_player_health_unavailable");
                state.PlayerMana = ReadResource(player, _manaOffset);
                if (!state.PlayerMana.HasValue) state.Warnings.Add("active_player_mana_unavailable");
                ReadActivePlayerResourceMax(out var maxHealth, out var maxMana);
                state.PlayerMaxHealth = maxHealth;
                state.PlayerMaxMana = maxMana;
            }

            // attacker 是 TakeDamage 入口的实参。只有它不是目标也不是当前玩家时才单独成条，
            // 避免同一角色在快照里出现两份可能不同步的读数。先登记它，再读任何状态的 AppliedBy。
            if (attacker != IntPtr.Zero && attacker != target && attacker != player)
            {
                var attackerIsPlayer = Il2CppHooks.IsA(attacker, _playerClass);
                state.AttackerActorId = RegisterActor(session, attacker,
                    attackerIsPlayer ? "player_self" : "player_minion", attackerIsPlayer ? "player" : "unknown");
                if (string.IsNullOrEmpty(state.AttackerActorId)) state.Warnings.Add("attacker_absent");
                else
                {
                    state.AttackerHealth = ReadResource(attacker, _hpOffset);
                    if (!state.AttackerHealth.HasValue) state.Warnings.Add("attacker_health_unavailable");
                    state.AttackerMana = ReadResource(attacker, _manaOffset);
                    if (!state.AttackerMana.HasValue) state.Warnings.Add("attacker_mana_unavailable");
                }
            }

            state.TargetStatuses = ReadStatuses(session, target, "target", state);
            if (player != IntPtr.Zero)
                state.PlayerStatuses = ReadStatuses(session, player, "active_player", state);
            if (!string.IsNullOrEmpty(state.AttackerActorId))
                state.AttackerStatuses = ReadStatuses(session, attacker, "attacker", state);
            return state;
        }

        /// <summary>返回 null 表示这次没有可信的状态列表；空列表表示读到了且当前为空。</summary>
        internal static List<StatusReading> ReadStatuses(ArchiveSession session, IntPtr actor, string role, HitState state)
        {
            try
            {
                if (_statusControllerOffset < 0) throw new InvalidOperationException("status controller offset unavailable");
                return StatusProbeReader.Read(actor,
                    StatusInstanceId,
                    pointer => RegisterActor(session, pointer, "unknown", "unknown"),
                    (definition, runtimeType, name) =>
                    {
                        var id = SourceId(definition);
                        session.AddSource(id, "status", name, runtimeType, false);
                        return id;
                    });
            }
            catch
            {
                // 一次不完整或不可信的读取整体记为 null，不把半份列表写入快照，也不影响原伤害调用。
                state.Warnings.Add(role + "_statuses_unavailable");
                return null;
            }
        }

        internal static string ActorId(IntPtr pointer)
        {
            if (pointer == IntPtr.Zero) return null;
            if (ActorIds.TryGetValue(pointer, out var existing)) return existing;
            var id = "actor-" + Interlocked.Increment(ref _nextActorId).ToString(CultureInfo.InvariantCulture);
            ActorIds[pointer] = id;
            return id;
        }

        internal static string RegisterActor(ArchiveSession session, IntPtr pointer, string affiliation, string kind)
        {
            var id = ActorId(pointer);
            if (id == null) return null;
            session.AddActor(id, affiliation, kind, Il2CppHooks.ClassName(pointer), CleanName(Il2CppHooks.ObjName(pointer)));
            return id;
        }

        internal static string SourceId(IntPtr pointer)
        {
            if (SourceIds.TryGetValue(pointer, out var existing)) return existing;
            var id = "source-" + Interlocked.Increment(ref _nextSourceId).ToString(CultureInfo.InvariantCulture);
            SourceIds[pointer] = id;
            return id;
        }

        internal static string StatusInstanceId(IntPtr pointer)
        {
            if (StatusIds.TryGetValue(pointer, out var existing)) return existing;
            var id = "status-" + Interlocked.Increment(ref _nextStatusId).ToString("D6", CultureInfo.InvariantCulture);
            StatusIds[pointer] = id;
            return id;
        }

        private static string EnqueueSnapshot(ArchiveSession session, long callId, string stage, HitState state,
            float t, string tWall, int frameNo)
        {
            var draft = new SnapshotDraft
            {
                CallId = callId,
                Stage = stage,
                T = t,
                TWall = tWall,
                Frame = frameNo
            };
            if (!string.IsNullOrEmpty(state.TargetActorId))
            {
                draft.Readings.Add(new ResourceReading
                {
                    ActorId = state.TargetActorId,
                    Role = "target",
                    Health = state.TargetHealth,
                    Mana = null,
                    Statuses = state.TargetStatuses
                });
            }
            if (!string.IsNullOrEmpty(state.PlayerActorId))
            {
                draft.Readings.Add(new ResourceReading
                {
                    ActorId = state.PlayerActorId,
                    Role = "active_player",
                    Health = state.PlayerHealth,
                    Mana = state.PlayerMana,
                    Statuses = state.PlayerStatuses
                });
            }
            if (!string.IsNullOrEmpty(state.AttackerActorId))
            {
                draft.Readings.Add(new ResourceReading
                {
                    ActorId = state.AttackerActorId,
                    Role = "attacker",
                    Health = state.AttackerHealth,
                    Mana = state.AttackerMana,
                    Statuses = state.AttackerStatuses
                });
            }
            draft.Warnings.AddRange(state.Warnings);
            return session.EnqueueSnapshot(draft);
        }

        private static void AddWarnings(List<string> target, IEnumerable<string> source)
        {
            foreach (var warning in source)
                if (!target.Contains(warning)) target.Add(warning);
        }

        private static void Complete(Frame frame, long amount, byte crit, int damageType, int d, byte canDodge,
            IntPtr attacker, IntPtr source, byte flagH, byte result)
        {
            Interlocked.Increment(ref _seenCalls);
            var after = ReadHitState(frame.Session, frame.Target, attacker);
            var afterT = Time.time;
            var afterTWall = ArchiveSession.Iso(DateTimeOffset.UtcNow);
            var afterFrame = Time.frameCount;

            long? delta = frame.Before.TargetHealth.HasValue && after.TargetHealth.HasValue
                ? frame.Before.TargetHealth.Value - after.TargetHealth.Value
                : (long?)null;
            long? own = delta;
            var warnings = new List<string>();
            AddWarnings(warnings, frame.Before.Warnings);
            AddWarnings(warnings, after.Warnings);
            if (!delta.HasValue) warnings.Add("hp_delta_unavailable");
            if (frame.NestedUnavailable)
            {
                own = null;
                warnings.Add("own_hp_delta_unavailable_nested_hp_unread");
            }
            else if (delta.HasValue)
            {
                own = delta.Value - frame.Nested;
            }

            var parent = frame.Parent;
            if (parent != null && parent.Target == frame.Target)
            {
                if (delta.HasValue)
                {
                    if (delta.Value > 0) parent.Nested += delta.Value;
                }
                else parent.NestedUnavailable = true;
            }

            var beforeSnapshotId = EnqueueSnapshot(frame.Session, frame.CallId, "before", frame.Before,
                frame.T, frame.TWall, frame.FrameNo);
            if (beforeSnapshotId == null) warnings.Add("before_snapshot_not_persisted");
            var afterSnapshotId = EnqueueSnapshot(frame.Session, frame.CallId, "after", after,
                afterT, afterTWall, afterFrame);
            if (afterSnapshotId == null) warnings.Add("after_snapshot_not_persisted");

            string attackerId = null;
            var attackerIsPlayer = false;
            if (attacker != IntPtr.Zero)
            {
                attackerIsPlayer = Il2CppHooks.IsA(attacker, _playerClass);
                attackerId = RegisterActor(frame.Session, attacker,
                    attackerIsPlayer ? "player_self" : "player_minion", attackerIsPlayer ? "player" : "unknown");
                if (attackerId == null) warnings.Add("attacker_absent");
            }
            else warnings.Add("attacker_absent");

            string sourceId = null;
            var sourceRuntimeType = (string)null;
            var sourceRuntimeName = (string)null;
            var isDot = false;
            if (source != IntPtr.Zero)
            {
                sourceRuntimeType = Il2CppHooks.ClassName(source);
                sourceRuntimeName = CleanName(Il2CppHooks.ObjName(source));
                var sourceKind = SourceKind(sourceRuntimeType);
                isDot = sourceRuntimeType == "StatusEffectData";
                sourceId = SourceId(source);
                frame.Session.AddSource(sourceId, sourceKind, sourceRuntimeName, sourceRuntimeType, false);
                if (string.IsNullOrEmpty(sourceRuntimeName)) warnings.Add("source_name_unavailable");
            }
            else if (attackerIsPlayer)
            {
                if (_directSourceId == null)
                {
                    _directSourceId = "source-" + Interlocked.Increment(ref _nextSourceId).ToString(CultureInfo.InvariantCulture);
                    frame.Session.AddSource(_directSourceId, "player_direct", "basic_attack_direct", null, true);
                }
                sourceId = _directSourceId;
            }
            else warnings.Add("source_object_absent");

            var typeName = DamageTypeName(damageType);
            if (typeName == null) warnings.Add("unknown_raw_damage_type");

            var evt = new Dictionary<string, object>
            {
                ["schema_version"] = ArchiveSession.SchemaVersion,
                ["kind"] = "damage",
                ["call_id"] = frame.CallId,
                ["parent_call_id"] = frame.ParentCallId,
                ["root_call_id"] = frame.RootCallId,
                ["t"] = frame.T,
                ["t_wall"] = frame.TWall,
                ["frame"] = frame.FrameNo,
                ["attacker_id"] = attackerId,
                ["target_id"] = frame.Before.TargetActorId,
                ["source_id"] = sourceId,
                ["raw_damage_type"] = damageType,
                ["damage_type"] = typeName,
                ["crit"] = crit != 0,
                ["is_dot"] = isDot,
                ["amount"] = amount,
                ["snapshot_before_id"] = beforeSnapshotId,
                ["snapshot_after_id"] = afterSnapshotId,
                ["hp_delta"] = delta,
                ["own_hp_delta"] = own,
                ["nested_hp_delta"] = frame.Nested,
                ["nested_hp_complete"] = !frame.NestedUnavailable,
                ["overkill"] = null,
                ["dodged"] = null,
                ["blocked"] = null,
                ["can_dodge"] = canDodge != 0,
                ["flag_h"] = flagH != 0,
                ["raw_d"] = d,
                ["returned"] = result != 0,
                ["warnings"] = warnings
            };
            frame.Session.EnqueueDamage(evt);
            try
            {
                ObservationRecorder.Complete(frame, amount, crit, damageType, d, canDodge, attacker, source,
                    attackerId, attackerIsPlayer, sourceId, sourceRuntimeType, sourceRuntimeName, isDot, typeName, result);
            }
            catch (Exception ex) { ProbeHost.NoteError("observation complete: " + ex.Message); }
        }

        internal static string CleanName(string name)
        {
            if (string.IsNullOrEmpty(name)) return null;
            return name.Replace("(Clone)", "").Trim();
        }

        internal static string SourceKind(string runtimeType)
        {
            if (string.IsNullOrEmpty(runtimeType)) return "unknown";
            if (runtimeType == "AbilityData") return "ability";
            if (runtimeType == "StatusEffectData") return "status";
            if (runtimeType.StartsWith("TalentEffect", StringComparison.Ordinal)) return "talent";
            if (runtimeType.StartsWith("EquipmentEffect", StringComparison.Ordinal)) return "equipment";
            return runtimeType;
        }

        internal static string DamageTypeName(int raw)
        {
            switch (raw)
            {
                case 0: return "physical";
                case 1: return "fire";
                case 2: return "cold";
                case 3: return "lightning";
                case 4: return "poison";
                case 5: return "arcane";
                default: return null;
            }
        }
    }
}
