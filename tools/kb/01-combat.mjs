import { header, table, bullets, num, fixed, eleName } from './lib.mjs';

export const file = '01-combat.md';

const STATUS_NAME = {
  vulnerable: '易伤',
  electrostatic: '静电',
  brittle: '脆裂',
  exposed: '破绽',
  chill: '冰缓',
  numbingCold: '麻木之寒',
  bleeding: '流血',
  poisoned: '中毒',
};

const DOT_NAME = { poison: '中毒', bleed: '流血', burn: '燃烧' };
const DOT_MODE = { stack: '叠层', pool: '池化', overwrite: '最高伤害覆盖' };

function describeStatus(D, S, key, value) {
  const M = D.MECHANICS;
  switch (key) {
    case 'vulnerable': {
      const taken = Number(value.taken) / 100;
      return `目标受到伤害 ×${fixed(1 + taken, 2)}（+${value.taken}%），持续 ${value.dur}s。独立目标通道，不与静电/脆裂同池；“对易伤目标 +X%”另在条件伤乘区。`;
    }
    case 'electrostatic': {
      const per = Number(value.perStack) / 100;
      return `每层 +${value.perStack}%（仅${eleName(D, value.ele)}）；最多 ${value.max} 层、持续 ${value.dur}s；层内线性 1 + ${fixed(per, 2)}×层数（不是 1.1^层数），独立通道与易伤相乘。`;
    }
    case 'brittle':
      return `每层暴伤 +${value.perStackCD}%、最多 ${value.max} 层；由 ${value.source ?? '暴伤池来源'} 进入暴伤池（critDamage += ${fixed(Number(value.perStackCD) / 100, 2)}×层数），默认不是独立目标通道。`;
    case 'exposed':
      return `${value.stacks} 层破绽 → 易伤（满层后转为易伤）。`;
    case 'chill':
      return `攻速 ${value.as}%、移速 ${value.ms}%。`;
    case 'numbingCold':
      return `目标造成伤害 ${value.dealt}%。`;
    case 'bleeding':
      return `每 ${value.tick}s 一跳，${eleName(D, value.ele)}系；多次命中伤害池化（Pooling）。`;
    case 'poisoned': {
      const max = S.dotStack?.poison?.max;
      return `每 ${value.tick}s 一跳，${eleName(D, value.ele)}系；每命中 +1 层${max != null ? `、最多 ${max} 层` : ''}，每跳 × 层数。`;
    }
    default: {
      const scalars = Object.entries(value)
        .filter(([k, x]) => !['source', 'note', 'ele'].includes(k) && ['string', 'number', 'boolean'].includes(typeof x))
        .map(([k, x]) => `${k}=${x}`);
      return scalars.length ? scalars.join('；') : '—';
    }
  }
}

function vulnSources(D) {
  const sources = [];
  const consumers = [];
  for (const c of Object.values(D.CLASSES ?? {})) {
    for (const a of [...(c.basics ?? []), ...(c.strongs ?? []), ...(c.specials ?? [])]) {
      if (a.vuln) {
        sources.push(`${c.name}·${a.name}（${a.vuln.chance}% 概率，${a.vuln.dur}s）`);
      }
    }
    for (const row of Object.values(c.talents ?? {})) {
      for (const t of row.items ?? []) {
        if (/施加?[^。；，]*易伤|施加破绽|变易伤|易伤概率|易伤延长/.test(t.text ?? '')) {
          sources.push(`${c.name}天赋·${t.name}`);
        }
      }
    }
  }
  for (const m of D.MINIONS ?? []) {
    if (m.bonus?.vs?.vulnerable) consumers.push(`${m.name}（+${m.bonus.vs.vulnerable}%）`);
  }
  return { sources, consumers };
}

export function render({ D }) {
  const M = D.MECHANICS;
  const S = M.status;
  const taken = Number(S.vulnerable.taken) / 100;
  const elecPer = Number(S.electrostatic.perStack) / 100;
  const elecMax = Number(S.electrostatic.max);
  const { sources, consumers } = vulnSources(D);

  const capName = { cc: '暴击率', cdr: '冷却缩减', dr: '减伤', costRed: '法力消耗降低', dodge: '闪避' };
  const capsLine = Object.entries(M.caps ?? {})
    .map(([k, v]) => `${capName[k] ?? k} ${v}%`)
    .join('、');

  let out = header(D, '战斗数值：伤害模型与状态效果');

  out += `
## 1. 伤害模型

引擎（\`engine/engine.js\` 的 \`simulate\`）把一次输出拆成乘区链；机制标量来自 \`truth/mechanics.json\`（经 \`tools/build-mechanics.mjs\` 投影到 \`D.MECHANICS\`）。乘区顺序：

\`${(M.zones?.order ?? []).join(' → ')}\`

- **基础伤害**：\`基础 = 武器伤害 × (1 + 技能百分比 + 技能等级加成)\`；武器伤害 = 武器 DPS × 攻速 + 固定伤害。
- **主属性**：\`attr = 1 + 主属性 / 100\`；主属性 = 基础 + 装备（含平/百分比词条）+ 天赋 + 宝石护甲槽 + 仆从被动。
- **元素 / 全伤**：\`element = 1 + (元素伤% + 全伤% + 对应类型伤% + 持续伤害% 等加算) / 100\`；类型伤只加成对应技能标签（基础/强力/特殊/持续/对应元素）。
- **暴击**：\`crit = 1 + 暴击率 × (暴击伤害 − 1)\`；暴击率上限 ${M.caps?.cc ?? '—'}%，暴击伤害为总暴伤（基础值 + 装备/天赋/脆裂池），技能与天赋词条直接加算暴击率/暴伤。
- **条件伤**：乘区前先求 \`vs = 1 + (对精英/易伤/流血/中毒/被控/减速/远距/健康/负伤等条件伤% 之和) / 100\`，再按“同池加算”处理。
- **目标通道（taken）**：\`takenMultiplier\` 把易伤与静电拆成两个独立通道相乘，不进入 \`vs\`、也不彼此相加：
  - 易伤：固定 ×${fixed(1 + taken, 2)}（\`1 + ${S.vulnerable.taken}%\`），覆盖目标期间生效。
  - 静电：仅闪电伤害，\`× (1 + ${fixed(elecPer, 2)} × 层数)\`，上限 ${elecMax} 层、持续 ${S.electrostatic.dur}s；${elecMax} 层时为 ×${fixed(1 + elecPer * elecMax, 2)}。
  - 两者同时存在（静电 ${elecMax} 层）：×${fixed((1 + taken) * (1 + elecPer * elecMax), 2)}。
  - 脆裂默认进暴伤池而非目标通道；引擎保留 \`brittleZone\` 选项用于对照，不改变默认口径。
- **减伤（mitigation）**：\`1 − 护甲减伤 − 抗性减伤\`；护甲仅对物理，抗性按元素；具体减伤曲线与下限由引擎（\`engine/engine.js\`）计算。
- **随机浮动**：${M.spread?.note ?? '—'}（\`D.MECHANICS.spread\`；引擎按期望/周期值计算，不逐次采样）。

## 2. 持续伤害（DoT）

DoT 不吃类型伤、不吃随机浮动；元素伤 + 全伤 + 持续伤害同池加算，条件伤与目标通道与直伤一致。每跳伤害：

\`\`\`text
每跳 = trunc( (武器伤害 × 总百分比 ÷ 持续时间) × (1 + 主属性/100) )
      × (1 + (元素伤% + 全伤% + 持续伤害%)/100)
      × (1 + 条件伤%合计)
      × taken（易伤 / 静电）
      × (1 − 减伤)
\`\`\`

- \`持续时间\` 取引擎下限（\`engine/engine.js\`）；总百分比是技能 DoT 在整个持续期内的倍率之和，\`weaponPct\` 为武器伤害占比。
- 是否暴击由技能数据 \`dot.canCrit\` 决定（默认 \`false\`）；DoT 的 \`taken\` 与减伤走与直伤相同的接口。

### DoT 叠层行为（\`D.MECHANICS.dotStack\`）

${table(['类型', '模式', '层数 / 触发', '引擎行为'], Object.entries(M.dotStack ?? {}).map(([key, v]) => {
  const layer = v.mode === 'stack'
    ? `每命中 +${v.perHit ?? 1} 层；上限 ${v.max ?? '—'} 层`
    : v.max != null ? `max ${v.max}（SO MaxStacks；此模式不生效）` : '不叠层';
  return [DOT_NAME[key] ?? key, DOT_MODE[v.mode] ?? v.mode ?? '—', layer, v.note ?? '—'];
}))}
## 3. 状态效果

${table(['状态', '关键数值 / 引擎口径'], Object.entries(S).filter(([key]) => ['vulnerable', 'electrostatic', 'brittle', 'exposed', 'chill', 'numbingCold', 'bleeding', 'poisoned'].includes(key)).map(([key, v]) => [STATUS_NAME[key] ?? key, describeStatus(D, S, key, v)]))}
## 4. 易伤来源

直接施加 / 延长（从技能与天赋文案扫描）：

${bullets(sources.length ? sources : ['当前数据中未扫描到直接施加来源。'])}
条件伤消费者（对易伤目标加伤，不等于施加易伤）：

${bullets(consumers.length ? consumers : ['当前数据中无。'])}
## 5. 上限与浮动

- 上限：${capsLine || '—'}（\`D.MECHANICS.caps\`）。
- 随机浮动：\`×${M.spread?.min ?? '—'} ~ ×${M.spread?.max ?? '—'}\`（${M.spread?.note ?? '—'}）。
- 机制标量逐项来源与证据见 \`truth/mechanics.json\`；最近一次版本说明见 \`D.PATCHES\`。
`;
  return out;
}
