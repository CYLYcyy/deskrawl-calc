using System;
using System.Buffers.Binary;

namespace DeskrawlProbe.Core
{
    /// <summary>
    /// Read-only, bit-exact decoding of the game's obscured stat structs and the
    /// stat-modifier arithmetic that consumes them. Derived from GameAssembly.dll;
    /// this type has no dependency on the running game and never writes game memory.
    /// </summary>
    internal static class ObscuredValue
    {
        private static uint SwapHiddenBytes(uint hidden)
            => (hidden & 0xFF0000FFu)
             | ((hidden & 0x0000FF00u) << 8)
             | ((hidden & 0x00FF0000u) >> 8);

        /// <summary>ObscuredFloat (20-byte struct: hash@+0x00, hiddenValue@+0x04, currentCryptoKey@+0x08, fakeValue@+0x0C, hiddenValueOldByte4@+0x10): plain result is its decoded float bits.</summary>
        public static float DecodeFloat(ReadOnlySpan<byte> raw)
        {
            int hash = BinaryPrimitives.ReadInt32LittleEndian(raw);
            uint hidden = BinaryPrimitives.ReadUInt32LittleEndian(raw.Slice(4));
            uint key = BinaryPrimitives.ReadUInt32LittleEndian(raw.Slice(8));
            if (hash == 0 && hidden == 0 && key == 0)
                return 0f;

            // The binary only tests hash, hiddenValue and currentCryptoKey for
            // normalization. fakeValue and hiddenValueOldByte4 do not take part.
            uint plainBits = SwapHiddenBytes(hidden) ^ key;
            return BitConverter.Int32BitsToSingle(unchecked((int)plainBits));
        }

        /// <summary>ObscuredLong (32-byte struct: hash@+0x00, hiddenValue@+0x08, currentCryptoKey@+0x10, fakeValue@+0x18): 64-bit decoding with wraparound.</summary>
        public static long DecodeLong(ReadOnlySpan<byte> raw)
        {
            int hash = BinaryPrimitives.ReadInt32LittleEndian(raw);
            long hidden = BinaryPrimitives.ReadInt64LittleEndian(raw.Slice(8));
            long key = BinaryPrimitives.ReadInt64LittleEndian(raw.Slice(16));
            if (hash == 0 && hidden == 0 && key == 0)
                return 0L;

            return unchecked((hidden - key) ^ key);
        }

        /// <summary>
        /// LeveledFloat.baw(int) on a 40-byte struct: Base@+0x00, PerLevel@+0x14.
        /// The binary converts n to single precision and rounds after both f32
        /// operations; keep them as separate statements so no FMA is introduced.
        /// </summary>
        public static float LeveledFloatBah(ReadOnlySpan<byte> leveled, int level)
        {
            float baseValue = DecodeFloat(leveled);
            float perLevel = DecodeFloat(leveled.Slice(0x14));
            int n = unchecked(level - 1);
            if (n < 0)
                n = 0;

            float product = (float)n * perLevel;
            return product + baseValue;
        }

        /// <summary>
        /// StatModifierBehavior.bcw result for one 0x38-byte LeveledStatModifier.
        /// Level is bo.nhx at +0x38, stacks is bo.nhw at +0x34, stackable is
        /// (bo.nhq at +0x10)->+0x21, and nhy is the float at bo+0x3c.
        /// </summary>
        public static float StatModifierBehaviorValue(
            ReadOnlySpan<byte> leveledStatModifier,
            int level,
            int stacks,
            bool stackable,
            float nhy)
        {
            float baseValue = DecodeFloat(leveledStatModifier.Slice(0x08));
            float perLevel = DecodeFloat(leveledStatModifier.Slice(0x1C));
            int n = unchecked(level - 1);
            if (n < 0)
                n = 0;

            float product = (float)n * perLevel;
            float value = product + baseValue;
            if (stacks > 1 && stackable)
                value = value * (float)stacks;
            value = value * nhy;
            return value;
        }
    }
}
