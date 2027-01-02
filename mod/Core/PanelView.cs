using System;
using System.Globalization;
using System.Text;
using System.Threading;

namespace DeskrawlProbe.Core
{
    /// <summary>轻量面板读到的一行角色信息。只保存读数，不保存或推导战斗数值。</summary>
    public sealed class CharacterReadout
    {
        public string Hero { get; set; } = "";
        public int Level { get; set; }
        public long? Health { get; set; }
        public long? Mana { get; set; }

        public bool IsComplete =>
            !string.IsNullOrWhiteSpace(Hero) &&
            Level >= 1 && Level <= 200 &&
            Health.HasValue && Mana.HasValue;
    }

    public enum PanelReadState
    {
        Waiting,
        Ok,
        Partial,
        Failed
    }

    public enum CapturePhase
    {
        Unavailable,
        Warming,
        Off,
        Recording
    }

    public enum PanelTone
    {
        Normal,
        Recording,
        Warning,
        Error
    }

    /// <summary>最近一次面板读数的不可变视图；失败时保留上次成功读到的角色。</summary>
    public sealed class PanelReadout
    {
        public const long StaleAfterMilliseconds = 3000;

        public static readonly PanelReadout Waiting =
            new PanelReadout(PanelReadState.Waiting, null, 0, 0);

        private PanelReadout(PanelReadState state, CharacterReadout character, long observedAtMs, long lastSuccessAtMs)
        {
            State = state;
            Character = character;
            ObservedAtMilliseconds = observedAtMs;
            LastSuccessAtMilliseconds = lastSuccessAtMs;
        }

        /// <summary>最近一次尝试的结果；Ok 表示读全，Partial 表示有字段缺失，Failed 表示这次没读到。</summary>
        public PanelReadState State { get; }
        /// <summary>最近一次成功（含部分成功）读到的角色；从未成功时为 null。</summary>
        public CharacterReadout Character { get; }
        /// <summary>最近一次尝试完成时的单调毫秒时间。</summary>
        public long ObservedAtMilliseconds { get; }
        /// <summary>最近一次成功读取完成时的单调毫秒时间；从未成功为 0。</summary>
        public long LastSuccessAtMilliseconds { get; }

        public bool HasSuccessfulRead => Character != null;

        public PanelReadout AfterSuccess(CharacterReadout character, long observedAtMs)
        {
            if (character == null) throw new ArgumentNullException(nameof(character));
            return new PanelReadout(character.IsComplete ? PanelReadState.Ok : PanelReadState.Partial,
                character, observedAtMs, observedAtMs);
        }

        public PanelReadout AfterFailure(long observedAtMs)
        {
            // 失败不刷新 LastSuccessAtMilliseconds，也不伪装成刚读到的角色。
            return new PanelReadout(PanelReadState.Failed, HasSuccessfulRead ? Character : null,
                observedAtMs, LastSuccessAtMilliseconds);
        }

        public bool IsStale(long nowMs)
        {
            if (State != PanelReadState.Ok && State != PanelReadState.Partial) return false;
            return Elapsed(nowMs, LastSuccessAtMilliseconds) > StaleAfterMilliseconds;
        }

        private static long Elapsed(long nowMs, long thenMs)
        {
            var delta = nowMs - thenMs;
            return delta > 0 ? delta : 0;
        }
    }

    /// <summary>采样线程发布、渲染线程读取的唯一交接点。</summary>
    public static class PanelMonitor
    {
        private static PanelReadout _current = PanelReadout.Waiting;

        public static PanelReadout Current => Volatile.Read(ref _current);

        public static PanelReadout PublishSuccess(CharacterReadout character, long observedAtMs)
        {
            if (character == null) throw new ArgumentNullException(nameof(character));
            while (true)
            {
                var previous = Volatile.Read(ref _current);
                var next = previous.AfterSuccess(character, observedAtMs);
                if (ReferenceEquals(Interlocked.CompareExchange(ref _current, next, previous), previous)) return next;
            }
        }

        public static PanelReadout PublishFailure(long observedAtMs)
        {
            while (true)
            {
                var previous = Volatile.Read(ref _current);
                var next = previous.AfterFailure(observedAtMs);
                if (ReferenceEquals(Interlocked.CompareExchange(ref _current, next, previous), previous)) return next;
            }
        }
    }

    /// <summary>把面板读数排成稳定的三行信息；不调用 Unity，便于离线测试。</summary>
    public static class PanelView
    {
        public static string Format(CapturePhase phase, string keyLabel, PanelReadout readout, long nowMs)
        {
            readout ??= PanelReadout.Waiting;
            return FormatToggle(phase, keyLabel) + "   |   " + FormatCharacter(readout.Character) +
                   "   |   " + FormatReading(readout, nowMs);
        }

        public static string FormatToggle(CapturePhase phase, string keyLabel)
        {
            return "[" + NormalizeKey(keyLabel) + "] " + FormatPhase(phase);
        }

        public static string NormalizeKey(string keyLabel)
        {
            return string.IsNullOrWhiteSpace(keyLabel) ? "F8" : keyLabel.Trim();
        }

        public static string FormatPhase(CapturePhase phase)
        {
            switch (phase)
            {
                case CapturePhase.Recording: return "采集：开启";
                case CapturePhase.Off: return "采集：关闭";
                case CapturePhase.Warming: return "采集：预热中";
                default: return "采集：不可用";
            }
        }

        public static string FormatCharacter(CharacterReadout character)
        {
            if (character == null) return "角色：尚未读到";
            return "角色：" + FormatHeroName(character) + " Lv." + FormatLevel(character) +
                   " · 生命 " + FormatHealth(character) +
                   " · 法力 " + FormatMana(character);
        }

        public static string FormatHeroName(CharacterReadout character)
        {
            if (character == null) return "尚未读到角色";
            return DisplayToken(character.Hero, 24);
        }

        public static string FormatLevel(CharacterReadout character)
        {
            if (character == null || character.Level < 1 || character.Level > 200) return "—";
            return character.Level.ToString(CultureInfo.InvariantCulture);
        }

        public static string FormatHealth(CharacterReadout character)
        {
            return character == null ? "—" : FormatCount(character.Health);
        }

        public static string FormatMana(CharacterReadout character)
        {
            return character == null ? "—" : FormatCount(character.Mana);
        }

        /// <summary>卡片底部读数状态自己的颜色；与采集开关状态无关。</summary>
        public static PanelTone ReadingTone(PanelReadout readout, long nowMs)
        {
            readout ??= PanelReadout.Waiting;
            if (readout.State == PanelReadState.Failed) return PanelTone.Error;
            if (readout.State == PanelReadState.Partial || readout.IsStale(nowMs)) return PanelTone.Warning;
            return PanelTone.Normal;
        }

        public static string FormatReading(PanelReadout readout, long nowMs)
        {
            readout ??= PanelReadout.Waiting;
            switch (readout.State)
            {
                case PanelReadState.Waiting:
                    return "上次读数：尚未读取";
                case PanelReadState.Failed:
                    return "上次读数：未读到 · " + FormatAge(nowMs, readout.ObservedAtMilliseconds);
                case PanelReadState.Partial:
                    return readout.IsStale(nowMs)
                        ? "上次读数：已过期 · " + FormatAge(nowMs, readout.LastSuccessAtMilliseconds)
                        : "上次读数：部分缺失 · " + FormatAge(nowMs, readout.LastSuccessAtMilliseconds);
                default:
                    return readout.IsStale(nowMs)
                        ? "上次读数：已过期 · " + FormatAge(nowMs, readout.LastSuccessAtMilliseconds)
                        : "上次读数：正常 · " + FormatAge(nowMs, readout.LastSuccessAtMilliseconds);
            }
        }

        public static PanelTone Tone(CapturePhase phase, PanelReadout readout, long nowMs)
        {
            if (phase == CapturePhase.Unavailable) return PanelTone.Error;
            if (phase == CapturePhase.Recording) return PanelTone.Recording;
            if (phase == CapturePhase.Warming) return PanelTone.Warning;
            readout ??= PanelReadout.Waiting;
            if (readout.State == PanelReadState.Failed || readout.IsStale(nowMs)) return PanelTone.Warning;
            return PanelTone.Normal;
        }

        private static string FormatCount(long? value)
        {
            return value.HasValue && value.Value >= 0
                ? value.Value.ToString("N0", CultureInfo.InvariantCulture)
                : "—";
        }

        private static string FormatAge(long nowMs, long thenMs)
        {
            var delta = nowMs - thenMs;
            var ms = delta > 0 ? delta : 0;
            if (ms < 10000)
                return (ms / 1000.0).ToString("0.0", CultureInfo.InvariantCulture) + " 秒前";
            if (ms < 60000)
                return (ms / 1000).ToString("0", CultureInfo.InvariantCulture) + " 秒前";
            return (ms / 60000).ToString("0", CultureInfo.InvariantCulture) + " 分钟前";
        }

        /// <summary>把来自游戏内存的显示名压成单行并限长，避免换行或超长文本撑坏信息栏。</summary>
        private static string DisplayToken(string raw, int maxLength)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "—";
            var sb = new StringBuilder();
            var pendingSpace = false;
            foreach (var ch in raw.Trim())
            {
                if (char.IsControl(ch) || char.IsWhiteSpace(ch))
                {
                    pendingSpace = sb.Length > 0;
                    continue;
                }
                if (pendingSpace) sb.Append(' ');
                pendingSpace = false;
                sb.Append(ch);
            }
            if (sb.Length == 0) return "—";
            if (sb.Length <= maxLength) return sb.ToString();
            return sb.ToString(0, maxLength - 1) + "…";
        }
    }
}
