using System.Collections.Generic;

namespace DeskrawlProbe.Core
{
    /// <summary>一次资源读数里的一个角色；字段为 null 表示这次没有读到可信值，不是 0。</summary>
    internal sealed class ResourceReading
    {
        public string ActorId { get; set; }
        public string Role { get; set; }
        public long? Health { get; set; }
        public long? Mana { get; set; }
        /// <summary>null 表示这次没读到可信的状态列表；空列表表示读到了且当前没有状态。</summary>
        public List<StatusReading> Statuses { get; set; }
    }

    /// <summary>命中边界上的一个活动 StatusEffect（IL2CPP StatusEffect bo）读数。</summary>
    internal sealed class StatusReading
    {
        public string InstanceId { get; set; }
        public string DefinitionId { get; set; }
        public string DefinitionRuntimeType { get; set; }
        public string Name { get; set; }
        public string Category { get; set; }
        public double? RemainingSeconds { get; set; }
        public double? TotalDurationSeconds { get; set; }
        public double? ExpiresAtWallSeconds { get; set; }
        public double? TickTimerSeconds { get; set; }
        public double? TickBase { get; set; }
        public double? TickScale { get; set; }
        public int? Stacks { get; set; }
        public bool? Stackable { get; set; }
        public int? MaxStacks { get; set; }
        public double? TickRate { get; set; }
        public string AppliedByActorId { get; set; }
        /// <summary>实例上尚未命名语义的原始数值；同时写入当前构建字段名（nhx/nhy/nib/nig/nih/nii/nil/nin/nio/nip）与旧键别名（nbl/nbm/nbp/nbu/nbv/nbw/nbz/ncb/ncc/ncd），两者同值；非有限浮点为 null。</summary>
        public Dictionary<string, object> InstanceRaw { get; set; }
        public List<Dictionary<string, object>> Behaviors { get; set; } = new List<Dictionary<string, object>>();
    }

    /// <summary>伤害调用前或返回后的一帧资源观测；由 ArchiveSession 分配持久化的 snapshot_id。</summary>
    internal sealed class SnapshotDraft
    {
        public long CallId { get; set; }
        public string Stage { get; set; }
        public float T { get; set; }
        public string TWall { get; set; }
        public int Frame { get; set; }
        public List<ResourceReading> Readings { get; set; } = new List<ResourceReading>();
        public List<string> Warnings { get; set; } = new List<string>();
    }
}
