using System;
using System.Globalization;
using System.Text;

namespace DeskrawlProbe.Core
{
    /// <summary>
    /// Pure formatter for the experimental raw-operand sidecar. It deliberately has no
    /// game or runtime references so its escaping, numeric formatting, and field names
    /// can be tested by an ordinary .NET process.
    /// </summary>
    internal static class NativeOperandRecord
    {
        internal const string Format = "deskrawl-probe/native-operands/0.1";
        private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

        internal static string WlEnter(long seq, long qpc, int thread, long effect, long ctx,
            long baseDamage, string attackScalingHex, byte canCrit, byte isDirect, byte suppressVfx,
            int damageType, float moveStutter, float sourceHitFraction, long ability, long caster,
            long primaryTarget, long targets, long chain0, long chain1, byte msp, float msq, long msr,
            float mst, float msu, float msv, float msw, float msz, float mta, long mtb)
        {
            var b = new StringBuilder(768);
            Begin(b, "wl_enter", seq, qpc, thread, wlSeq: seq);
            AddPtr(b, "effect_ptr", effect); AddPtr(b, "ctx_ptr", ctx);
            Add(b, "base_damage", baseDamage); AddRaw(b, "attack_scaling_hex", attackScalingHex);
            Add(b, "can_crit", canCrit); Add(b, "is_direct", isDirect); Add(b, "suppress_vfx", suppressVfx);
            Add(b, "damage_type", damageType); Add(b, "move_stutter", moveStutter);
            Add(b, "source_hit_fraction", sourceHitFraction);
            AddPtr(b, "ability_ptr", ability); AddPtr(b, "caster_ptr", caster); AddPtr(b, "primary_target_ptr", primaryTarget);
            AddPtr(b, "targets_ptr", targets); AddPtr(b, "chain0_ptr", chain0); AddPtr(b, "chain1_ptr", chain1);
            Add(b, "msp", msp); Add(b, "msq", msq); Add(b, "msr", msr);
            Add(b, "mst", mst); Add(b, "msu", msu); Add(b, "msv", msv); Add(b, "msw", msw);
            Add(b, "msz", msz); Add(b, "mta", mta); Add(b, "mtb", mtb);
            return b.Append('}').ToString();
        }

        internal static string VnReturn(long seq, long qpc, int thread, long wlSeq, long effect, long target,
            double input, byte canCrit, byte isDirect, byte crit, double result)
        {
            var b = new StringBuilder(256);
            Begin(b, "vn_return", seq, qpc, thread, wlSeq);
            AddPtr(b, "effect_ptr", effect); AddPtr(b, "target_ptr", target); Add(b, "input", input);
            Add(b, "can_crit", canCrit); Add(b, "is_direct", isDirect); Add(b, "crit", crit);
            Add(b, "result", result);
            return b.Append('}').ToString();
        }

        internal static string VmReturn(long seq, long qpc, int thread, long wlSeq, long ctx, int damageType, double result)
        {
            var b = new StringBuilder(192);
            Begin(b, "vm_return", seq, qpc, thread, wlSeq);
            AddPtr(b, "ctx_ptr", ctx); Add(b, "damage_type", damageType); Add(b, "result", result);
            return b.Append('}').ToString();
        }

        internal static string BovReturn(long seq, long qpc, int thread, long wlSeq, long caster, long baseDamage,
            float scaling, long result)
        {
            var b = new StringBuilder(224);
            Begin(b, "bov_return", seq, qpc, thread, wlSeq);
            AddPtr(b, "caster_ptr", caster); Add(b, "base_damage", baseDamage); Add(b, "scaling", scaling); Add(b, "result", result);
            return b.Append('}').ToString();
        }

        internal static string GcrReturn(long seq, long qpc, int thread, long wlSeq, long caster, long ctx,
            long target, double result)
        {
            var b = new StringBuilder(224);
            Begin(b, "gcr_return", seq, qpc, thread, wlSeq);
            AddPtr(b, "caster_ptr", caster); AddPtr(b, "ctx_ptr", ctx); AddPtr(b, "target_ptr", target); Add(b, "result", result);
            return b.Append('}').ToString();
        }

        internal static string BpvReturn(string kind, long seq, long qpc, int thread, long wlSeq, long caster,
            long target, long ability, int damageType, double result)
        {
            var b = new StringBuilder(256);
            Begin(b, kind, seq, qpc, thread, wlSeq);
            AddPtr(b, "caster_ptr", caster); AddPtr(b, "target_ptr", target); AddPtr(b, "ability_ptr", ability);
            Add(b, "damage_type", damageType); Add(b, "result", result);
            return b.Append('}').ToString();
        }

        internal static string BpyReturn(long seq, long qpc, int thread, long wlSeq, long caster, long ability, double result)
        {
            var b = new StringBuilder(224);
            Begin(b, "bpy_return", seq, qpc, thread, wlSeq);
            AddPtr(b, "caster_ptr", caster); AddPtr(b, "ability_ptr", ability); Add(b, "result", result);
            return b.Append('}').ToString();
        }

        private static void Begin(StringBuilder b, string kind, long seq, long qpc, int thread, long wlSeq)
        {
            b.Append("{\"format\":\"").Append(Format).Append("\",\"kind\":\"").Append(kind)
                .Append("\",\"seq\":").Append(seq.ToString(Inv))
                .Append(",\"qpc\":").Append(qpc.ToString(Inv))
                .Append(",\"thread\":").Append(thread.ToString(Inv))
                .Append(",\"wl_seq\":").Append(wlSeq.ToString(Inv));
        }

        private static void Add(StringBuilder b, string key, long value)
        {
            b.Append(",\"").Append(key).Append("\":");
            b.Append(value.ToString(Inv));
        }

        private static void AddPtr(StringBuilder b, string key, long value) => b.Append(",\"").Append(key).Append("\":\"").Append(value.ToString("X", Inv)).Append('"');
        private static void Add(StringBuilder b, string key, byte value) => b.Append(",\"").Append(key).Append("\":").Append(value.ToString(Inv));
        private static void Add(StringBuilder b, string key, float value) => b.Append(",\"").Append(key).Append("\":").Append(Real(value));
        private static void Add(StringBuilder b, string key, double value) => b.Append(",\"").Append(key).Append("\":").Append(Real(value));
        private static void AddRaw(StringBuilder b, string key, string safeToken) => b.Append(",\"").Append(key).Append("\":\"").Append(safeToken).Append('"');

        private static string Real(float value) => float.IsFinite(value) ? value.ToString("R", Inv) : "null";
        private static string Real(double value) => double.IsFinite(value) ? value.ToString("R", Inv) : "null";
    }
}
