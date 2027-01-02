using System;
using System.Globalization;
using DeskrawlProbe.Core;

namespace DeskrawlProbe.SelfTest
{
    internal static class Program
    {
        private static int _failures;

        private static byte[] Hex(string value)
        {
            string compact = value.Replace(" ", "").Replace("\r", "").Replace("\n", "");
            byte[] bytes = new byte[compact.Length / 2];
            for (int i = 0; i < bytes.Length; i++)
                bytes[i] = byte.Parse(compact.Substring(i * 2, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
            return bytes;
        }

        private static uint FloatBits(float value)
            => unchecked((uint)BitConverter.SingleToInt32Bits(value));

        private static void ExpectFloat(string name, float actual, uint expectedBits)
        {
            uint actualBits = FloatBits(actual);
            if (actualBits == expectedBits)
            {
                Console.WriteLine("PASS " + name);
                return;
            }
            _failures++;
            Console.Error.WriteLine("FAIL " + name + ": expected 0x" + expectedBits.ToString("X8") + ", actual 0x" + actualBits.ToString("X8"));
        }

        private static void ExpectLong(string name, long actual, long expected)
        {
            if (actual == expected)
            {
                Console.WriteLine("PASS " + name);
                return;
            }
            _failures++;
            Console.Error.WriteLine("FAIL " + name + ": expected " + expected + ", actual " + actual);
        }

        private static byte[] EncodedFloat(uint plainBits, uint key)
        {
            uint hidden = ObscuredValueTestAccess.Swap(plainBits ^ key);
            byte[] raw = new byte[20];
            BitConverter.GetBytes(0x2468ACE1).CopyTo(raw, 0); // hash is checked only by the game
            BitConverter.GetBytes(hidden).CopyTo(raw, 4);
            BitConverter.GetBytes(key).CopyTo(raw, 8);
            return raw;
        }

        private static int Main()
        {
            Console.WriteLine("ValueSelfTest: ObscuredValue / GameAssembly.dll verified vectors");

            ExpectFloat("float/1.0/random key", ObscuredValue.DecodeFloat(Hex("8F 42 E9 08 78 B4 56 2D 78 56 34 12 00 00 00 00 00 00 00 00")), 0x3F800000);
            ExpectFloat("float/-2.5/zero key requires byte swap", ObscuredValue.DecodeFloat(Hex("61 D3 72 EB 00 20 00 C0 00 00 00 00 00 00 00 00 00 00 00 00")), 0xC0200000);
            ExpectFloat("float/qNaN bits preserved", ObscuredValue.DecodeFloat(Hex("0F 78 87 49 EF 6D BE A1 EF BE AD DE 00 00 00 00 00 00 00 00")), 0x7FC00000);
            ExpectFloat("float/-0 bits preserved", ObscuredValue.DecodeFloat(Hex("61 4F 24 AB 01 00 00 80 01 00 00 00 00 00 00 00 00 00 00 00")), 0x80000000);
            ExpectFloat("float/min subnormal bits preserved", ObscuredValue.DecodeFloat(Hex("71 62 C5 5F FF FF FF 7F FE FF FF 7F 00 00 00 00 00 00 00 00")), 0x00000001);
            ExpectFloat("float/normalized all-zero struct", ObscuredValue.DecodeFloat(new byte[20]), 0x00000000);
            ExpectFloat("float/key zero is still decoded", ObscuredValue.DecodeFloat(Hex("8F 42 E9 08 00 80 00 3F 00 00 00 00 00 00 00 00 00 00 00 00")), 0x3F800000);
            ExpectFloat("float/hash mismatch does not gate return", ObscuredValue.DecodeFloat(Hex("70 42 E9 08 78 B4 56 2D 78 56 34 12 00 00 00 00 00 00 00 00")), 0x3F800000);
            ExpectFloat("float/0.1f", ObscuredValue.DecodeFloat(Hex("EB 28 CA 5D 12 9B 57 2E DF 9B 57 13 00 00 00 00 00 00 00 00")), 0x3DCCCCCD);
            ExpectFloat("float/fakeValue and old bytes ignored", ObscuredValue.DecodeFloat(Hex("EB 28 CA 5D 12 9B 57 2E DF 9B 57 13 EF BE AD DE 11 22 33 44")), 0x3DCCCCCD);

            ExpectLong("long/0x0123456789ABCDEF", ObscuredValue.DecodeLong(Hex("44 70 11 1B 00 00 00 00 0F EE CB A9 87 65 43 21 11 11 11 11 11 11 11 11 00 00 00 00 00 00 00 00")), 0x0123456789ABCDEFL);
            ExpectLong("long/-1", ObscuredValue.DecodeLong(Hex("8E 34 16 54 00 00 00 00 FF FF FF FF FF FF FF FF 0F 0F 0F 0F 0F 0F 0F 0F 00 00 00 00 00 00 00 00")), -1L);
            ExpectLong("long/int64 sign bit", ObscuredValue.DecodeLong(Hex("D1 5E 34 A3 00 00 00 00 02 00 00 00 00 00 00 80 01 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00")), unchecked((long)0x8000000000000000UL));
            ExpectLong("long/normalized all-zero struct", ObscuredValue.DecodeLong(new byte[32]), 0L);
            ExpectLong("long/hash and fakeValue ignored", ObscuredValue.DecodeLong(Hex("00 00 00 00 00 00 00 00 0F EE CB A9 87 65 43 21 11 11 11 11 11 11 11 11 FF FF FF FF FF FF FF FF")), 0x0123456789ABCDEFL);

            byte[] leveled = Hex(
                "EB 28 CA 5D B5 F8 9A 2F 78 56 34 12 00 00 00 00 00 00 00 00 " +
                "7D CC 05 60 2C 24 60 1A E1 AC 68 24 00 00 00 00 00 00 00 00");
            ExpectFloat("leveled/level 0 is Base", ObscuredValue.LeveledFloatBah(leveled, 0), 0x3DCCCCCD);
            ExpectFloat("leveled/level 1 is Base", ObscuredValue.LeveledFloatBah(leveled, 1), 0x3DCCCCCD);
            ExpectFloat("leveled/level 2 is Base+PerLevel", ObscuredValue.LeveledFloatBah(leveled, 2), 0x3E99999A);
            ExpectFloat("leveled/level 3", ObscuredValue.LeveledFloatBah(leveled, 3), 0x3F000000);
            ExpectFloat("leveled/level 4 rounds in binary32", ObscuredValue.LeveledFloatBah(leveled, 4), 0x3F333334);
            ExpectFloat("leveled/level 6", ObscuredValue.LeveledFloatBah(leveled, 6), 0x3F8CCCCD);
            ExpectFloat("leveled/negative level clamps to Base", ObscuredValue.LeveledFloatBah(leveled, -5), 0x3DCCCCCD);

            byte[] tenths = new byte[40];
            EncodedFloat(0x3DCCCCCD, 0x12345678).CopyTo(tenths, 0);
            EncodedFloat(0x3DCCCCCD, 0x2468ACE1).CopyTo(tenths, 20);
            ExpectFloat("leveled/level 100 distinguishes binary32 from double", ObscuredValue.LeveledFloatBah(tenths, 100), 0x41200001);

            byte[] modifier = Hex(
                "07 00 00 00 01 00 00 00  61 9C 73 6B 11 31 11 51 11 11 11 11 00 00 00 00 00 00 00 00 " +
                "FD 40 E9 07 22 A2 22 1C  22 22 22 22 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00");
            ExpectFloat("bcw/lvl5 stacks1 stackable nhy1.5", ObscuredValue.StatModifierBehaviorValue(modifier, 5, 1, true, 1.5f), 0x40A80000);
            ExpectFloat("bcw/lvl5 stacks3 stackable nhy1.5", ObscuredValue.StatModifierBehaviorValue(modifier, 5, 3, true, 1.5f), 0x417C0000);
            ExpectFloat("bcw/stacks ignored when not stackable", ObscuredValue.StatModifierBehaviorValue(modifier, 5, 3, false, 1.5f), 0x40A80000);
            ExpectFloat("bcw/lvl5 stacks3 stackable nhy1.0", ObscuredValue.StatModifierBehaviorValue(modifier, 5, 3, true, 1.0f), 0x41280000);
            ExpectFloat("bcw/lvl1 stacks4 stackable nhy1.25", ObscuredValue.StatModifierBehaviorValue(modifier, 1, 4, true, 1.25f), 0x41480000);
            ExpectFloat("bcw/lvl2 stacks1 nhy1.0", ObscuredValue.StatModifierBehaviorValue(modifier, 2, 1, false, 1.0f), 0x40300000);
            ExpectFloat("bcw/lvl0 stacks2 stackable nhy0.5", ObscuredValue.StatModifierBehaviorValue(modifier, 0, 2, true, 0.5f), 0x40200000);

            if (_failures == 0)
            {
                Console.WriteLine("ALL PASS");
                return 0;
            }
            Console.Error.WriteLine(_failures + " FAILURE(S)");
            return 1;
        }
    }

    internal static class ObscuredValueTestAccess
    {
        // Test encoder only: invert ObscuredFloat's byte-1/2 swap to make independent inputs.
        public static uint Swap(uint value)
            => (value & 0xFF0000FFu) | ((value & 0x0000FF00u) << 8) | ((value & 0x00FF0000u) >> 8);
    }
}
