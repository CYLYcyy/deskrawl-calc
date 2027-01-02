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
}
