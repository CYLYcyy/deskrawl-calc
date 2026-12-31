import { header, table, bullets, num, pct, eleName } from './lib.mjs';

export const file = '03-gear-gems-minions.md';

const SLOT_NAME = {
  weapon: '武器', helm: '头盔', chest: '胸甲', pants: '护腿', boots: '靴子', belt: '腰带',
  ring: '戒指', neck: '项链', gloves: '手套', shoulder: '肩甲', back: '披风',
};

const CONF = {
  official: '官方数值建模',
  modeled: '按覆盖率折算',
  mechanism: '机制项，需按配置换算',
  none: '无传奇被动',
};

const DMG_ZH = {
  dot: '持续伤害', lightning: '闪电伤害', cold: '冰霜伤害', strong: '强力技能伤害',
  poison: '毒素伤害', fire: '火焰伤害', arcane: '奥术伤害', physical: '物理伤害',
  all: '全伤害', basic: '基础攻击伤害', special: '特殊技能伤害',
};
const STAT_ZH = {
  cc: ['暴击率', '%'], cd: ['暴击伤害', '%'], cdr: ['冷却缩减', '%'],
  manaMax: ['最大法力', ''], as: ['攻击速度', '%'],
};
const VS_ZH = {
  elite: '精英', vulnerable: '易伤', distant: '远距', slowed: '减速', bleeding: '流血',
  healthy: '健康', poisoned: '中毒', immobilized: '定身', injured: '负伤',
};

function classNames(D, keys) {
  if (!Array.isArray(keys) || keys.length === 0) return '通用';
  return keys.map((k) => D.CLASSES?.[k]?.name ?? k).join('/');
}

function slotNames(slots) {
  if (slots === 'all') return '全部';
  if (!Array.isArray(slots)) return '—';
  return slots.map((s) => SLOT_NAME[s] ?? s).join('/');
}

function rollText(tier, rarity, rollMin) {
  if (tier.fixed || tier.roll === 'none') return '固定表（不掷骰）';
  const max = rarity?.equipment?.maxRoll;
  if (tier.roll === 'max') return `满掷 ×${num(max, 2)}`;
  if (rollMin != null && max != null) return `×${num(rollMin, 2)}–×${num(max, 2)}`;
  if (max != null) return `上限 ×${num(max, 2)}，下限见 truth/itemization.json`;
  return tier.roll ?? '—';
}

function rangeText(values, isPct) {
  if (!Array.isArray(values) || values.length === 0) return '—';
  const lo = values[0];
  const hi = values[values.length - 1];
  if (isPct) return `${pct(lo)} → ${pct(hi)}`;
  return `${num(lo)} → ${num(hi)}`;
}

function bonusText(minion, D) {
  const b = minion.bonus ?? {};
  const parts = [];
  for (const [k, v] of Object.entries(b.dmg ?? {})) {
    if (v) parts.push(`${DMG_ZH[k] ?? k} +${v}%`);
  }
  for (const [k, v] of Object.entries(b.stat ?? {})) {
    if (!v) continue;
    const [label, unit] = STAT_ZH[k] ?? [k, ''];
    parts.push(`${label} +${v}${unit}`);
  }
  for (const [k, v] of Object.entries(b.vs ?? {})) {
    if (v) parts.push(`对${VS_ZH[k] ?? k}目标 +${v}%`);
  }
  if (b.def) parts.push('防御向（不进 DPS）');
  for (const [k, v] of Object.entries(b.statPct ?? {})) {
    const label = Object.values(D.CLASSES ?? {}).find((c) => c.stat === k)?.statName ?? k;
    if (v) parts.push(`${label} +${v}%`);
  }
  if (b.mana?.costRed) parts.push(`法力消耗 -${b.mana.costRed}%`);
  return parts.length ? parts.join('，') : '—';
}

export function render({ D, truth }) {
  const M = D.MECHANICS;
  const R = truth('rarity.json');
  const itemization = truth('itemization.json', { optional: true });
  const rollMin = itemization?.roll?.min;
  const G = D.GEMS;
  const grades = G?.GRADES ?? [];
  const families = Object.entries(G?.FAMILIES ?? {});
  const maxWeapon = grades.length ? grades[grades.length - 1].weapon : null;
  const weaponCap = G?.SLOT_CAP?.[G?.KEY_TO_SLOT?.weapon] ?? 0;
  let out = header(D, '装备、宝石与仆从：传奇、词条、宝石与仆从');

  out += `
## 1. 稀有度与词条规则

- 12 个玩家装备槽 + 第 13 槽（仆从装备，独立单槽）；每件装备有独立稀有度。词条掷骰：\`词条值 = (1 + 稀有度系数) × 物品等级 × 每级基础值 × 掷骰\`（逐词条独立；满掷 ×${num(R.equipment?.maxRoll, 2)}）。
- 本页词条表是 **ilvl 700 传奇中值（roll = 1.0）**；传奇 4 主 + 1 副、稀有度系数 +${pct(R.equipment?.tiers?.legendary?.bonus)}。不同稀有度的主/副条数、掷骰与实例旗标见下表；完整规则、逐属性每级基础值见 \`truth/rarity.json\` 与 \`truth/itemization.json\`。

${table(['装备稀有度', '主 / 副', '稀有度系数', '掷骰', '说明'], (R.equipment?.order ?? []).map((key) => {
  const t = R.equipment.tiers[key];
  return [
    t.name ?? key,
    `${t.main ?? '—'} 主 + ${t.secondary ?? '—'} 副`,
    `+${pct(t.bonus)}`,
    rollText(t, R, rollMin),
    t.note ?? '—',
  ];
}))}
### 稀有度与实例规则（\`truth/rarity.json\` → \`rules\`）

${bullets((R.rules ?? []).map((r) => `**${r.id}** ${r.text}`))}
## 2. 传奇装备（${D.LEGENDARIES?.length ?? 0} 件）

按槽位列出全部传奇基底。\`conf\` 表示引擎对该被动的处理方式；等级列中超过满级 ${M.playerLevel} 的基底标为特殊（DLC/成就）。

${table(['引擎处理', '含义'], Object.entries(CONF).map(([k, v]) => [`\`${k}\``, v]))}
`;
  const slotOrder = [...new Set((D.LEGENDARIES ?? []).map((l) => l.slot ?? '其他'))];
  for (const slot of slotOrder) {
    const list = D.LEGENDARIES.filter((l) => (l.slot ?? '其他') === slot);
    out += `
### ${slot}（${list.length} 件）

${table(['名称', '等级', '适用职业', '效果', '引擎处理'], list.map((l) => [
  l.name,
  Number(l.lvl) > Number(M.playerLevel) ? `特殊（DLC/成就，lvl ${l.lvl}）` : `Lv${l.lvl}`,
  classNames(D, l.cls),
  l.text ?? '—',
  CONF[l.conf] ? `${CONF[l.conf]}（\`${l.conf}\`）` : l.conf ?? '—',
]))}`;
  }

  out += `
## 3. 词缀表（\`D.AFFIXES\`）

按 \`stat\` / \`dmg\` / \`util\` 分组；数值为 ilvl 700 传奇中值，满掷需 ×${num(R.equipment?.maxRoll, 2)}。\`pct\` 词条按百分比显示；\`damage\` 是武器固定伤害（平值），与百分比伤害词条不同。
`;
  for (const [groupKey, groupName] of [['stat', '属性'], ['dmg', '伤害'], ['util', '功能']]) {
    const entries = Object.values(D.AFFIXES?.[groupKey] ?? {});
    out += `
### ${groupName}

${table(['词条', 'ilvl 700 中值', '可出部位', '限定职业', '备注'], entries.map((a) => {
  const notes = [];
  if (a.flat) notes.push('平值');
  if (a.ele) notes.push(`${eleName(D, a.ele)}伤害`);
  return [
    a.name,
    `${a.v}${a.pct ? '%' : ''}`,
    slotNames(a.slots),
    classNames(D, a.class),
    notes.length ? notes.join('，') : '—',
  ];
}))}`;
  }

  out += `
### 怎么用词条

- 不要背固定顺序：在当前面板下用工具逐条试算“追加一条中值词条”的秒伤增量，取最高。
- 类型伤只作用于对应技能标签，元素伤/全伤/类型伤/持续伤害在同一加算池内，堆高后同数值的边际收益会下降；暴击乘区较低时暴率/暴伤收益高，堆高后同样边际递减。

## 4. 仆从（${D.MINIONS?.length ?? 0} 只）

只有召唤中的那一只生效；被动随技能等级成长，缰绳强化对每个被动/主动技能生效。

- 等级：${M.minion?.levelMin ?? '—'}–${M.minion?.levelMax ?? '—'} 级；${M.minion?.gearStar ?? '—'} 级开仆从装备槽，${M.minion?.synergyStar ?? '—'} 级开协同被动槽（协同被动等级固定 ${M.minion?.levelMax ?? '—'}）。
- 传奇缰绳：自身技能 +${M.minion?.reinsBonus ?? '—'} 级，可超过技能等级上限；${M.minion?.reinsNoUnlock ? '不解锁装备/协同槽（`reinsNoUnlock`）。' : ''}
- 成长：被动值 = 1 级基准 × (1 + \`bonusPerLevel\` × (等级 − 1))；当前 ${D.MINIONS?.filter((m) => m.bonusPerLevel != null).length ?? 0} / ${D.MINIONS?.length ?? 0} 只有 \`bonusPerLevel\`，其余保持 1 级基准。
- 仆从装备：单槽、无主词条（\`D.MECHANICS.minion.gear\`）；稀有 ${M.minion?.gear?.rarities?.rare ?? '—'} 条、传奇 ${M.minion?.gear?.rarities?.legendary ?? '—'} 条；完整档位见下方表。
- 主动技能见 \`engine/minion-data.js\` 的 \`MinionData.ABILITIES\`；其 Effects 为托管引用、未展开伤害倍率，**不计入 DPS**，只作机制标注。仆从自身稀有度划分见 \`truth/unresolved.json\` 的 U19。

${table(['仆从', '稀有度', '被动（1 级基准）', '车厢容量'], (D.MINIONS ?? []).map((m) => [
  m.name,
  m.rarity,
  bonusText(m, D),
  m.cap ?? '—',
]))}
### 仆从装备稀有度（\`truth/rarity.json\` → \`minionGear\`）

${table(['档位', '词条数', '稀有度系数', '掷骰', '说明'], (R.minionGear?.order ?? []).map((key) => {
  const t = R.minionGear.tiers[key];
  return [
    t.name ?? key,
    `${t.affixes ?? '—'} 条（合并池）`,
    `+${pct(t.bonus)}`,
    rollText(t, R, rollMin),
    t.note ?? '—',
  ];
}))}
## 5. 宝石（${families.length} 家族 × ${grades.length} 品级 = ${families.length * grades.length} 颗）

同一颗宝石镶在不同部位给完全不同的加成，加成由部位类型决定；数值固定按品级，不随物品等级成长。

### 品级

${table(['级', '前缀', '形状', '武器槽元素伤'], grades.map((g) => [g.lv, g.prefix, g.shape, pct(g.weapon)]))}
### 家族与三部位加成（1 级 → ${grades.length} 级）

${table(['家族', '武器槽（元素伤，进 DPS）', '护甲槽', '饰品槽'], families.map(([, f]) => [
  f.name,
  `${eleName(D, f.element)} ${pct(grades[0]?.weapon)} → ${pct(grades[grades.length - 1]?.weapon)}`,
  `${f.armor.name} ${rangeText(f.armor.values, f.armor.isPct)}`,
  `${f.accessory.name} ${rangeText(f.accessory.values, f.accessory.isPct)}`,
]))}
### 孔位与镶嵌

- 开放等级 ${G?.CONFIG?.minLevel ?? '—'} 级（\`D.GEMS.CONFIG.minLevel\`）；开孔消耗 ${G?.CONFIG?.socketMaterialAmount ?? '—'} 材料 + ${G?.CONFIG?.socketGoldPerItemLevel ?? '—'} × 物品等级 金币。
- 各槽孔数上限（\`D.GEMS.SLOT_CAP\`）：${(() => {
    const groups = { weapon: [], armor: [], accessory: [] };
    for (const [key, slotNo] of Object.entries(G?.KEY_TO_SLOT ?? {})) {
      const cap = G.SLOT_CAP?.[slotNo] ?? 0;
      if (cap > 0) groups[G.SLOT_TYPE?.[slotNo] ?? 'armor'].push(`${SLOT_NAME[key] ?? key} ${cap}`);
    }
    return `武器 ${groups.weapon.join('、') || '0'}；护甲 ${groups.armor.join('、') || '0'}；饰品 ${groups.accessory.join('、') || '0'}；其余槽 0`;
  })()}。
${(G?.CONFIG?.note ?? '') ? `- 收益口径（\`D.GEMS.CONFIG.note\`）：${G.CONFIG.note}\n` : ''}${weaponCap > 0 && maxWeapon != null ? `- 由上限可推：武器槽镶满 ${weaponCap} 颗 ${grades.length} 级同元素宝石 = +${pct(weaponCap * maxWeapon)} 该元素伤，只被同元素伤害吃到（护甲/饰品槽的防御属性不进 DPS）。\n` : ''}
## 6. 数据来源

- 传奇/词条/仆从/宝石的引擎数据在 \`engine/data.js\`（\`D.LEGENDARIES\` / \`D.AFFIXES\` / \`D.MINIONS\` / \`D.GEMS\`），其中词条与稀有度真源为 \`truth/rarity.json\`、\`truth/itemization.json\`；仆从装备、协同解锁与被动成长见 \`D.MECHANICS.minion\`。
- 数值证据与缺口见 \`truth/claims.json\`、\`truth/unresolved.json\` 与 \`05-evidence-gaps.md\`。
`;
  return out;
}
