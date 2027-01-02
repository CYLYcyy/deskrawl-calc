using System;
using System.Text.Json;
using DeskrawlProbe.Core;

namespace DeskrawlProbe.NativeOperandSelfTest
{
    internal static class Program
    {
        private static int _passed;
        private static void Check(bool ok, string what)
        {
            if (!ok) throw new Exception("FAIL " + what);
            _passed++;
        }

        private static int Main()
        {
            try
            {
                var scale = new string('a', 80);
                var wl = NativeOperandRecord.WlEnter(7, 9876543210, 4, unchecked((long)0x1804A57B0), unchecked((long)0x2B0000000001),
                    -3, scale, 1, 1, 0, 5, float.NaN, 0.25f, unchecked((long)0x1000), unchecked((long)0x2000), unchecked((long)0x3000),
                    unchecked((long)0x4000), 0, 0, 0, 1.5f, 42, 1.25f, -2.5f, 0.75f, -0.125f, 3f, 4f, 9223372036854770000);
                using (var doc = JsonDocument.Parse(wl))
                {
                    var r = doc.RootElement;
                    Check(r.GetProperty("format").GetString() == NativeOperandRecord.Format, "wl format");
                    Check(r.GetProperty("kind").GetString() == "wl_enter", "wl kind");
                    Check(r.GetProperty("seq").GetInt64() == 7 && r.GetProperty("wl_seq").GetInt64() == 7, "wl sequence");
                    Check(r.GetProperty("base_damage").GetInt64() == -3, "signed 64-bit input");
                    Check(r.GetProperty("attack_scaling_hex").GetString() == scale, "raw 40-byte window");
                    Check(r.GetProperty("effect_ptr").GetString() == "1804A57B0", "pointer is an exact hex string");
                    Check(r.GetProperty("can_crit").GetInt32() == 1 && r.GetProperty("damage_type").GetInt32() == 5, "byte and enum inputs");
                    Check(r.GetProperty("move_stutter").ValueKind == JsonValueKind.Null, "non-finite float does not make invalid JSON");
                    Check(r.GetProperty("msu").GetDouble() == -2.5 && r.GetProperty("mtb").GetInt64() == 9223372036854770000, "round-trip numeric precision");
                    Check(r.GetProperty("chain0_ptr").GetString() == "0" && r.GetProperty("targets_ptr").GetString() == "4000", "tuple and pointer fields");
                }
                var vn = NativeOperandRecord.VnReturn(8, 9876543211, 4, 7, unchecked((long)0x1804A57B0), unchecked((long)0x3000), 123.5, 1, 0, 1, 456.25);
                using (var doc = JsonDocument.Parse(vn))
                {
                    var r = doc.RootElement;
                    Check(r.GetProperty("kind").GetString() == "vn_return" && r.GetProperty("wl_seq").GetInt64() == 7, "vn correlation");
                    Check(r.GetProperty("input").GetDouble() == 123.5 && r.GetProperty("result").GetDouble() == 456.25, "double inputs/return");
                    Check(r.GetProperty("can_crit").GetInt32() == 1 && r.GetProperty("is_direct").GetInt32() == 0 && r.GetProperty("crit").GetInt32() == 1, "vn booleans");
                }
                using (var doc = JsonDocument.Parse(NativeOperandRecord.VmReturn(9, 3, 4, 7, unchecked((long)0x2000), 5, 1.375)))
                    Check(doc.RootElement.GetProperty("kind").GetString() == "vm_return" && doc.RootElement.GetProperty("result").GetDouble() == 1.375, "vm return");
                using (var doc = JsonDocument.Parse(NativeOperandRecord.BovReturn(10, 4, 4, 7, unchecked((long)0x2000), 120, 2.5f, 900)))
                    Check(doc.RootElement.GetProperty("kind").GetString() == "bov_return" && doc.RootElement.GetProperty("result").GetInt64() == 900, "bov return");
                using (var doc = JsonDocument.Parse(NativeOperandRecord.GcrReturn(11, 5, 4, 7, unchecked((long)0x2000), unchecked((long)0x10), unchecked((long)0x3000), 0.875)))
                    Check(doc.RootElement.GetProperty("kind").GetString() == "gcr_return" && doc.RootElement.GetProperty("result").GetDouble() == 0.875, "gcr return");
                using (var doc = JsonDocument.Parse(NativeOperandRecord.BpvReturn("player_bpv_return", 12, 6, 4, 7, unchecked((long)0x2000), unchecked((long)0x3000), unchecked((long)0x4000), 0, 0.625)))
                    Check(doc.RootElement.GetProperty("kind").GetString() == "player_bpv_return" && doc.RootElement.GetProperty("target_ptr").GetString() == "3000" && doc.RootElement.GetProperty("result").GetDouble() == 0.625, "bpv return");
                using (var doc = JsonDocument.Parse(NativeOperandRecord.BpyReturn(13, 7, 4, 7, unchecked((long)0x2000), unchecked((long)0x4000), 1.25)))
                    Check(doc.RootElement.GetProperty("kind").GetString() == "bpy_return" && doc.RootElement.GetProperty("result").GetDouble() == 1.25, "bpy return");
                Check(ObservationBinding.Kind(true, false, true) == "direct_effect" && ObservationBinding.HasBoundEffect(true, false), "bound direct effect");
                Check(ObservationBinding.Kind(true, false, false) == "non_direct_effect" && ObservationBinding.HasBoundEffect(true, false), "bound non-direct effect keeps its wl identity");
                Check(ObservationBinding.Kind(false, false, false) == "unknown" && !ObservationBinding.HasBoundEffect(false, false), "absent draft stays unbound");
                Check(ObservationBinding.Kind(true, true, true) == "unknown" && !ObservationBinding.HasBoundEffect(true, true), "dot is not a bound direct/non-direct effect");
                Console.WriteLine("NativeOperandSelfTest ALL PASS: " + _passed + " assertions");
                return 0;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine(ex.Message);
                return 1;
            }
        }
    }
}
