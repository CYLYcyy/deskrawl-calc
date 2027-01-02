import { header, table, bullets } from './lib.mjs';

export const file = '05-evidence-gaps.md';

const GRADE_INFO = {
  反汇编: '指令 / 函数体 / RVA / 字段布局 / dump.cs、script.json 元数据',
  SO: '静态数据表字段直出（带 pathid 或表名）',
  实测: '游戏内面板 / 木桩 / 读档读内存 / 实机归档',
  '反汇编+实测': '反汇编与实测都确认',
  'SO+实测': 'SO 字段与实测都确认',
};

const STATUS_INFO = { aligned: '一致', conflict: '冲突', gap: '缺口', unverified: '未验证' };
const U_STATUS = { open: '完全未知', partial: '机制已知，剩数值或来源', undecidable: '当前手段不可解' };

function tally(list, key) {
  const counts = {};
  for (const item of list) counts[item[key] ?? '—'] = (counts[item[key] ?? '—'] ?? 0) + 1;
  return counts;
}

function orderedKeys(preferred, actual) {
  return [...new Set([...(preferred ?? []), ...Object.keys(actual)])];
}

export function render({ D, truth }) {
  const claimsDoc = truth('claims.json');
  const claims = claimsDoc.claims ?? [];
  const unresolvedDoc = truth('unresolved.json');
  const unresolved = unresolvedDoc.items ?? [];
  const meta = claimsDoc.meta ?? {};
  const factClaims = claims.filter((c) => c.kind !== 'rule');
  const ruleClaims = claims.filter((c) => c.kind === 'rule');
  const grades = tally(factClaims, 'grade');
  const statuses = tally(claims, 'status');
  const l1 = tally(claims, 'l1');
  const probeCount = claims.filter((c) => c.probe).length;
  const gradeKeys = orderedKeys(meta.grades, grades);
  const statusKeys = orderedKeys(meta.statuses, statuses);
  const l1Keys = orderedKeys(meta.l1?.values, l1);
  const metaGradeMissing = Object.keys(grades).filter((g) => !(meta.grades ?? []).includes(g));
  const byArea = tally(unresolved, 'area');
  const uMeta = unresolvedDoc.meta ?? {};

  let out = header(D, '证据、缺口与未决项');

  out += `
## 1. 证据等级

本仓的事实只有两种合法状态：**有值 + 证据等级**（\`truth/mechanics.json\` 与各表 json、\`truth/claims.json\`），或在 \`truth/unresolved.json\` 里；不存在第三种状态。

证据等级只表示这条事实**被哪类证据确认**，没有高低次序、不是可信度打分。只有两类来源算证据：

| 证据等级 | 含义 | 台账条目数 |
|---|---|---|
${gradeKeys.map((g) => `| ${g} | ${GRADE_INFO[g] ?? '—'} | ${grades[g] ?? 0} |`).join('\n')}

官方文案 / 公告、社区资料、推断**不是证据**，只能作线索；没有逆向或实测支撑的假设只能登记进 \`truth/unresolved.json\`。口径定义与工程约束（\`kind: rule\`，${ruleClaims.length} 条）不产生游戏事实断言，不挂证据等级。

\`truth/claims.json\` 是「算法 vs 游戏事实」的唯一对账表：每条 claim 记录 \`ours\`（我们怎么算）、\`truth\`（游戏事实或依据）、\`grade\`（证据等级；rule 行无此字段）、\`status\`（当前状态）；带 \`probe\` 的条目由对账脚本实际跑引擎核对。最近复核：${meta.lastReview ?? '—'}；台账更新：${meta.updated ?? '—'}。

${metaGradeMissing.length ? `> 口径提示：\`truth/claims.json\` 的 \`meta.grades\` 未列 ${metaGradeMissing.map((g) => `「${g}」`).join('、')}，但实际台账已使用；上表与计数按实际条目生成。\n` : ''}
### 台账状态与证据分布

- 对账：${statusKeys.map((s) => `${STATUS_INFO[s] ?? s} ${statuses[s] ?? 0}`).join(' · ')}（\`meta.statuses\`：${(meta.statuses ?? []).join(' / ') || '—'}）。
- 证据等级（事实条目）：${gradeKeys.map((g) => `${g} ${grades[g] ?? 0}`).join(' · ')}。
- 口径 / 工程约束（\`kind: rule\`，无证据等级）：${ruleClaims.length} 条。
- 带可执行 \`probe\` 的条目：${probeCount} / ${claims.length}。

### L1 对齐状态（\`meta.l1\`）

${table(['l1', '含义', '条目数'], l1Keys.map((k) => [k, (() => {
  const note = meta.l1?.note ?? '';
  const labels = {
    computed: '参与计算（必须有 probe 或 verifiedBy）',
    ledger: '数量 / 参与度台账',
    structural: '架构断言',
    inert: '机制存在但当前数据下恒为 1',
  };
  return labels[k] ?? (note || '—');
})(), l1[k] ?? 0]))}
${meta.l1?.note ? `\n> ${meta.l1.note}（更新 ${meta.l1.updated ?? '—'}）\n` : ''}
## 2. 未决项（\`truth/unresolved.json\`）

未决台账是 L0 的唯一未知清单；本页只列条目摘要，完整字段（\`section\` / \`closeBy\` / \`plan\` 等）以 \`truth/unresolved.json\` 为准。台账更新：${uMeta.updated ?? '—'}；按领域：${Object.entries(byArea).map(([area, n]) => `${area} ${n}`).join('，') || '—'}。

${table(['编号', '领域', '状态', '未知的是什么', '答错会影响', '怎么关', '计划'], unresolved.map((u) => [
  u.id,
  u.area,
  U_STATUS[u.status] ?? u.status ?? '—',
  u.question,
  u.impact ?? '—',
  u.closeBy ?? '—',
  u.plan ?? '—',
]))}
${(unresolvedDoc.recentlyClosed ?? []).length ? `### 最近关闭\n\n${table(['编号', '问题', '说明'], unresolvedDoc.recentlyClosed.map((c) => [c.id, c.question ?? '—', c.note ?? c.summary ?? '—']))}` : `最近关闭：当前 \`recentlyClosed\` 为空。\n`}
## 3. 去 truth 查完整台账

- **对账台账**：\`truth/claims.json\`——每条含 \`id\` / \`area\` / \`claim\` / \`ours\` / \`truth\` / \`grade\` / \`status\` / \`l1\`，部分带 \`probe\` / \`site\` / \`note\` / \`impact\`。本页不复制全表；要引用具体结论或 probe 时直接查该文件（或由 \`tools/reconcile.mjs\` 重跑 \`probe\`，生成物见仓库根 \`VERIFICATION.md\`）。
- **未决台账**：\`truth/unresolved.json\`——\`items\` 为开放条目，\`recentlyClosed\` 为最近关闭记录；字段含义见其 \`meta.schema\`。
- **机制数值**：\`truth/mechanics.json\`、\`truth/status-effects.json\`、\`truth/reduction-sources.json\`、\`truth/progression.json\` 等逐项带证据等级；表数据证据见 \`truth/claims.json\` 与 \`truth/ability-pct.json\`。
- **维护边界**：改结论只改 \`truth/*.json\`；本页与其余知识文件由 \`node tools/build-kb.mjs\` 重生成，不手改。

## 4. 证据等级使用约定

${bullets([
  '写数值结论时同时给真源路径与证据等级（反汇编 / SO / 实测，组合表示两类证据都有）；等级不分高低，只说明被什么确认。',
  '官方文案、社区资料、推断只作线索，不能当证据，也不能落成公式；缺证据的结论写进 `truth/unresolved.json`。',
  '实测或反汇编发现新事实时，走唯一窄通道：写入 `truth/claims.json` 的 evidence 或新增 `truth/unresolved.json` 条目，再回到 truth/生成链。',
])}`;

  return out;
}
