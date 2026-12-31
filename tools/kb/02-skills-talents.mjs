import { header, table, bullets, num, fixed, eleName } from './lib.mjs';

export const file = '02-skills-talents.md';

const KIND = { basics: '基础', strongs: '强力', specials: '特殊' };

function sortedTalentRows(klass) {
  return Object.values(klass.talents ?? {}).sort((a, b) => a.at - b.at);
}

function abilityCell(a) {
  if (a.pct == null) return '—';
  let text = `${a.pct}%`;
  if (a.perLevel != null) text += `（+${a.perLevel}%/级）`;
  if (a.hits > 1) text += ` ×${a.hits} 段`;
  if (a.dot) text += ` + DoT ${a.dot.pct}%/${a.dot.dur}s`;
  return text;
}

function timingCell(a) {
  const parts = [];
  if (a.cd != null) parts.push(`冷却 ${a.cd}s`);
  if (a.channel) parts.push(`引导 ${a.channel.dur}s（每 ${a.channel.interval}s 一跳）`);
  if (a.cycle) parts.push(`每 ${a.cycle.every} 次施放替换为强化段`);
  return parts.length ? parts.join('；') : '—';
}

function abilityRows(klass, D) {
  const rows = [];
  for (const group of ['basics', 'strongs', 'specials']) {
    for (const a of klass[group] ?? []) {
      rows.push([
        `${KIND[group]}·${a.name}`,
        a.ele != null ? eleName(D, a.ele) : '—',
        abilityCell(a),
        a.mana != null ? a.mana : '—',
        timingCell(a),
        a.text ?? '—',
      ]);
    }
  }
  return rows;
}

export function render({ D }) {
  const M = D.MECHANICS;
  const classes = Object.values(D.CLASSES ?? {});
  const first = classes[0];
  const rows = first ? sortedTalentRows(first) : [];
  const exclusiveAt = [...new Set(
    classes.flatMap((c) => sortedTalentRows(c))
      .filter((r) => r.items.every((i) => i.max === 1))
      .map((r) => r.at),
  )].sort((a, b) => a - b);
  const gates = [...new Set(
    classes.flatMap((c) => sortedTalentRows(c)).map((r) => r.at),
  )].sort((a, b) => a - b);

  let out = header(D, '技能与天赋：四职业、技能表与天赋树');

  out += `
## 1. 四职业总览

${table(['职业', '主属性', '武器', '定位'], classes.map((c) => [
  `${c.name}（${c.en}）`,
  c.statName ?? c.stat ?? '—',
  `${c.weapon?.name ?? '—'}（DPS ${c.weapon?.dps ?? '—'}，攻速 ${c.weapon?.speed ?? '—'}）`,
  c.tagline ?? '—',
]))}
所有职业满级 ${M.playerLevel} 级；每职业有 ${(first?.basics ?? []).length} 个基础、${(first?.strongs ?? []).length} 个强力、${(first?.specials ?? []).length} 个特殊技能，另有一棵天赋树。

## 2. 技能表

技能倍率以 10 级为基准（\`pct\`），每级线性加 \`perLevel\`；符文授予的技能等级可以超过 10 级（等级随配置与符文变化）。实际伤害还吃主属性、元素/全伤、暴击、条件伤与目标通道，见 \`01-combat.md\` 的伤害模型。以下为 \`D.CLASSES\` 的当前数据。
`;
  for (const c of classes) {
    out += `
### ${c.name} · ${c.weapon?.name ?? ''}

${table(['技能', '元素', '倍率（10 级基准）', '法力', '冷却 / 节奏', '说明'], abilityRows(c, D))}`;
  }

  out += `
## 3. 天赋树

- 每职业天赋树由门槛行组成，门槛依次为 ${gates.join(' / ')} 点；节点数从 \`D.CLASSES[].talents\` 读取。
- 每行可选 1 项（同排互斥），每项上限见名称后的括号；专精行为以下门槛，行内每项上限均为 1：${exclusiveAt.join(' / ') || '—'} 点。
- 点数预算上限（\`TALENT_CAP\`）未收录进 \`truth/\`，请以当前引擎/前端实现为准；本文不写死该数字。
- 天赋效果以 \`text\` 与 \`mods\` 为准（\`truth/talents.json\` 为唯一可编辑真源，\`D.CLASSES\` 为投影）；未决或未建模项见 \`05-evidence-gaps.md\` 与 \`truth/unresolved.json\`。
`;
  for (const c of classes) {
    const talentRows = sortedTalentRows(c).map((row) => {
      const exclusive = row.items.every((i) => i.max === 1);
      return [
        `${row.at} 点${exclusive ? '（专精行）' : ''}`,
        row.items.map((i) => `${i.name}（${i.max ?? '—'} 点）`).join('、'),
        row.items.map((i) => i.text ?? '—').join('；'),
      ];
    });
    out += `
### ${c.name}

${table(['门槛', '节点', '效果（点满）'], talentRows)}`;
  }

  const structs = Object.entries(D.TALENT_STRUCT ?? {});
  out += `
## 4. 跨技能结构（\`D.TALENT_STRUCT\`）

这些天赋改变施放/命中/受击流程，不是单次伤害加成；结构参数如下（真源 \`truth/talent-structure.json\`）：

${bullets(structs.map(([key, s]) => `**${s.name}**（\`${key}\`，${s.so ?? '—'}，${s.kind}）：${JSON.stringify(Object.fromEntries(Object.entries(s).filter(([k]) => !['name', 'so', 'kind'].includes(k))))}`))}

## 5. 数据来源

- 技能与天赋表：\`engine/data.js\` 的 \`D.CLASSES\` / \`D.TALENT_STRUCT\`；天赋真源为 \`truth/talents.json\`，结构真源为 \`truth/talent-structure.json\`。
- 技能倍率与描述的逐条证据见 \`truth/ability-pct.json\`、\`truth/claims.json\`。
`;
  return out;
}
