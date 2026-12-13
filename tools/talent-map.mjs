// SO 天赋名 → 引擎结构性口径的唯一对应表。
// 为什么存在：天赋的「结构」（改变伤害实例、加一次施放、按状态引爆…）在 truth/talent-structure.json 里是
// SO 直出的事实，但引擎里要用 data.js 的 flag 去消费，两者必须有一张确认过的对应表，且每条都要说清
// 「引擎怎么用它 / 为什么还没接」。build-talent-structure.mjs 与 check-talent-structure.mjs 都读这张表。
//
// 分类只有三种，truth 里每一条结构型天赋必须落在其中一种（门禁会逐条核对）：
//   WIRED     → 生成到 data.js 的 GENERATED:talent-structure 块，引擎按 kind 消费
//   MANUAL    → 引擎已有等价实现（手写在别处），这里只登记去向，不再生成第二份
//   UNMODELED → 还没接，写清缺什么，不许静默忽略

export const WIRED = {
  double_tap: {
    so: 'HunterTalent18', name: '双重射击', kind: 'repeatCast',
    how: '基础攻击有 35% 几率立刻再施放一次（TalentEffect_TriggerAbilityTwice，delay 0.1）'
  },
  chain_force: {
    so: 'MonkTalent12', name: '连环劲', kind: 'castSequence',
    how: '每第 3 次基础攻击（CastSequenceDamage castsRequired=3）那一发 +100% 直伤'
  },
  thundering: {
    so: 'MonkTalent42', name: '雷霆降临', kind: 'statusStacks',
    how: '暴击时 50% 把 1 层静电转成一次闪电（SourceHitFraction=3，按该次命中伤害 ×3，本身不可暴击）'
  },
  storm_conduit: {
    so: 'SorcererTalent26', name: '风暴导体', kind: 'abilityCast',
    how: '电弧/烈焰闪电命中时 30% 触发一次闪电风暴（SorcererStrongAttack3）'
  },
  counter: {
    so: 'WarriorTalent49', name: '反攻风暴', kind: 'hitsTaken',
    how: '每受击 5 次反击一次 250% 物理（半径 2，可暴击）'
  }
};

// 引擎已有等价实现，只登记去向
export const MANUAL = {
  SorcererTalent15: { to: 'engine.js TRIGGERS.detonate', why: '爆燃已作为天赋触发通道手写（命中灼烧目标 35% 引发 900% 火爆炸）' },
  MonkTalent28: { to: 'engine.js applyMods gathered_force', why: '贯劲 = 强力攻击 +80，属数值加成不是新实例' },
  WarriorTalent48: { to: 'engine.js applyMods bloodlust', why: '嗜血的自伤叠加按 +50 全伤近似；击杀触发未建（单跳无输入）' },
  SorcererTalent29: { to: 'data.js 天赋 ability 加成', why: '等离子传导 = 烈焰闪电对燃烧/静电目标 +6%/点，已进技能专属加成' },
  SorcererTalent7: { to: 'engine.js applyMods shatter', why: '碎冰按冻结覆盖率折成暴率/暴伤（近似，覆盖率不是单跳口径）' }
};

// 还没接：每条写清缺什么。不要在这里写「以后再说」，写具体缺口。
export const UNMODELED = {
  HunterTalent44: 'data.js 猎人树没有 40 级这个节点（弱点打击：对易伤目标 +240% 物理），缺节点也缺 vs 池权重',
  HunterTalent39: '奥术侵蚀要新增「奥术侵蚀」状态位与层数输入，STATE_KEYS 里没有',
  MonkTalent22: '乘隙而击要「眩晕/破隙(Dazed)」状态位，STATE_KEYS 里没有',
  MonkTalent46: '倾气依赖剩余法力，单跳口径没有这个输入',
  SorcererTalent6: '冰寒惩戒是受击触发，单跳没有「受击次数」输入',
  SorcererTalent19: '电能护盾是受击触发，单跳没有「受击次数」输入',
  SorcererTalent10: '燎原之火 = 对燃烧目标 +12%，data.js 法师树没有这个节点、vs 池也未建该权重',
  SorcererTalent41: '电流传导是击杀触发（20%），单跳无「击杀」输入',
  WarriorTalent25: '蔓延烈焰触发 WarriorFlameStrikeSplash，该能力未进 ability-map（范围生成，不是单体实例）',
  WarriorTalent34: '弦月收割是击杀触发，单跳无「击杀」输入',
  WarriorTalent44: '怒火回流是受击触发，单跳无「受击次数」输入',
  WarriorTalent24: '乘胜追击要「眩晕(Stunned)」状态位，STATE_KEYS 里没有',
  WarriorTalent42: '深化创伤是处决阈值（目标 <30% 生命），单跳口径没有目标血量'
};
