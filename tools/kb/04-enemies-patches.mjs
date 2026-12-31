import { header, table, bullets, num, pct } from './lib.mjs';

export const file = '04-enemies-patches.md';

export function render({ D, truth }) {
  const enemiesRaw = truth('enemies.json');
  const enemies = Array.isArray(enemiesRaw) ? enemiesRaw : Object.values(enemiesRaw);
  const bosses = truth('bosses.json');
  const maps = truth('maps.json');
  const typeName = Object.fromEntries((maps.byType ?? []).map((t) => [t.type, t.name]));
  const hp = enemies.map((e) => Number(e.hpBase)).filter(Number.isFinite);
  const dmg = enemies.map((e) => Number(e.damageBase)).filter(Number.isFinite);
  const xps = enemies.map((e) => Number(e.xp)).filter(Number.isFinite);
  const levels = [...new Set(enemies.map((e) => e.level))].sort((a, b) => a - b);

  let out = header(D, '敌人、地图与补丁记录');

  out += `
## 1. 读法：三份 truth 与引擎里的两套预设

- **敌人基数**（\`truth/enemies.json\`）：${enemies.length} 条 SO \`Enemy.json\` 记录，字段 \`pathid\` / \`hpBase\` / \`damageBase\` / \`level\` / \`xp\` / \`abilities\`；\`hpBase\`、\`damageBase\` 是 1 级基数。
- **首领槽位**（\`truth/bosses.json\`）：${bosses.rows?.length ?? 0} 行，记录地图—首领槽位—prefab—敌人 pathid—1 级基数—世界首领难度倍率；同一张地图可以出现多行（按 SO 槽位如实保留）。
- **地图结构**（\`truth/maps.json\`）：${maps.meta?.count ?? '—'} 张地图的类型分布、波次、试玩边界、章节骨架、世界首领倍率与时间窗。
- **引擎预设**（\`D.ENEMIES\`）：**不是敌人全表**，而是伤害计算与对照使用的 ${D.ENEMIES?.length ?? 0} 条预设敌人模板；\`D.ENCOUNTERS\` 另提供 ${D.ENCOUNTERS?.length ?? 0} 条遭遇场景预设（${(D.ENCOUNTERS ?? []).map((e) => e.name).join('、')}），用于生命/状态覆盖率模拟。

### 引擎预设 \`D.ENEMIES\`（${D.ENEMIES?.length ?? 0} 条）

${table(['id', '名称', '生命', '精英', '数量', '口径说明'], (D.ENEMIES ?? []).map((e) => [
  e.id,
  e.name,
  e.hp,
  e.elite ? '是' : '否',
  e.count,
  e.note ?? '—',
]))}
## 2. 敌人基数表（\`truth/enemies.json\`，${enemies.length} 条）

- 等级字段当前取值：${levels.join(' / ') || '—'}（均为 1 级基数）；\`hpBase\` 范围 ${Math.min(...hp).toLocaleString('en-US')}–${Math.max(...hp).toLocaleString('en-US')}；\`damageBase\` 范围 ${Math.min(...dmg)}–${Math.max(...dmg)}；\`xp\` 范围 ${Math.min(...xps)}–${Math.max(...xps)}。
- 敌人姓名不在 \`truth/enemies.json\` 中；身份通过 \`truth/bosses.json\` 的 \`enemyPid\` / prefab 与 \`D.ENEMIES\` 文案对应。

${table(['pathid', 'hpBase', 'damageBase', 'level', 'xp', 'abilities'], enemies.map((e) => [
  e.pathid,
  e.hpBase,
  e.damageBase,
  e.level,
  e.xp,
  Array.isArray(e.abilities) && e.abilities.length ? e.abilities.join('、') : '—',
]))}
## 3. 首领槽位（\`truth/bosses.json\`，${bosses.rows?.length ?? 0} 行）

${bosses.note ?? ''}

${table(['地图', 'mapPid', '地图类型', '槽位', 'prefab', 'enemyPid', 'hpBase', '世界难度倍率（普通/噩梦/地狱）'], (bosses.rows ?? []).map((r) => {
  const allOne = (r.worldNormal ?? 1) === 1 && (r.worldNightmare ?? 1) === 1 && (r.worldInferno ?? 1) === 1;
  return [
    r.map,
    r.mapPid,
    typeName[r.mapType] ?? r.mapType,
    r.slot,
    r.prefab,
    r.enemyPid,
    r.hpBase,
    allOne ? '—' : `${num(r.worldNormal, 2)} / ${num(r.worldNightmare, 2)} / ${num(r.worldInferno, 2)}`,
  ];
}))}
来源：\`${bosses.generatedFrom ?? 'truth/map-enemies.json'}\`。

## 4. 地图结构（\`truth/maps.json\`）

- 来源：\`${maps.meta?.source ?? '—'}\`（${maps.meta?.count ?? '—'} 张）；更新日期 ${maps.meta?.updated ?? '—'}。
- 试玩边界（\`demo\`）：${Object.entries(maps.demo ?? {}).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${({ lockedInDemo: '试玩锁定', unavailable: '不可用', lockedAndUnavailable: '锁定且不可用', playable: '可玩' })[k] ?? k} ${v}`).join('；')}。
- 波次分布（地图数）：${Object.entries(maps.wavesHistogram ?? {}).sort((a, b) => Number(a[0]) - Number(b[0])).map(([k, v]) => `${k} 波 ×${v}`).join('，')}。
- 精英概率分布（地图数）：${Object.entries(maps.eliteChanceHistogram ?? {}).sort((a, b) => Number(a[0]) - Number(b[0])).map(([k, v]) => `${pct(Number(k))} ×${v}`).join('，')}。

### 地图类型（\`byType\`）

${table(['类型', '地图数', '波次', '精英概率', '有首领', '有第二首领'], (maps.byType ?? []).map((t) => [
  `${t.type} · ${t.name}`,
  t.maps,
  (t.waves ?? []).join(' / '),
  (t.eliteChances ?? []).map((x) => pct(Number(x))).join(' / '),
  t.withBoss ?? '—',
  t.withSecondBoss ?? '—',
]))}
### 世界首领（\`worldBoss\`）

${table(['地图', 'pathid', '等级', '波次', '普通（hp / dmg）', '噩梦（hp / dmg）', '地狱（hp / dmg）', '活动窗口'], (maps.worldBoss ?? []).map((w) => [
  w.name,
  w.pathid,
  w.level,
  w.waves,
  `${num(w.multipliers?.normal?.hp, 2)} / ${num(w.multipliers?.normal?.dmg, 3)}`,
  `${num(w.multipliers?.nightmare?.hp, 2)} / ${num(w.multipliers?.nightmare?.dmg, 3)}`,
  `${num(w.multipliers?.inferno?.hp, 2)} / ${num(w.multipliers?.inferno?.dmg, 3)}`,
  `${w.window?.start ?? '—'} → ${w.window?.end ?? '—'}`,
]))}
### 章节（\`chapters\`）

${table(['章', '地图组', '等级区间', '小首领', '最终首领'], (maps.chapters ?? []).map((c) => [
  c.n,
  c.group ?? (c.maps ?? []).join('、'),
  `${c.levelMin}–${c.levelMax}`,
  c.miniBoss ? `${c.miniBoss.name}（Lv${c.miniBoss.level}，${c.miniBoss.waves} 波）` : '—',
  c.final ? `${c.final.name}（Lv${c.final.level}，pathid ${c.final.pathid}）` : '—',
]))}
### 生命口径

- 实战生命 = \`hpBase × 等级系数（Lv70 = 399.87，见 truth/progression.json）× 地图/世界首领难度系数\`；世界首领三档倍率逐条见上表，不要把世界首领倍率套到普通战役。
- 普通战役的噩梦/地狱全局倍率目前未收入 \`truth/\`，本页不生成全局难度表；精英生命 ×3 见 \`truth/claims.json\` 的 E02。
- \`D.ENEMIES\` 预设里 Lv70 口径（含普通难度世界首领）的生命值可直接当场景模板输入；秘境首领预设是兜底值，真实秘境出生时会被 \`MythicBossBaseHP\` 覆盖（见预设说明）。

## 5. 版本记录（\`D.PATCHES\`）

当前补丁与数据版本以版头及 \`D.VERSION\` 为准；以下为引擎内置的版本历史，仅作变更查看，不是维护操作说明（数据由 \`truth/\` 与生成器产出）。
`;
  for (const p of D.PATCHES ?? []) {
    out += `
### ${p.v}（${p.d ?? '—'}）

${bullets(p.items ?? [])}`;
  }

  out += `
## 6. 数据来源与边界

- 敌人、首领槽位、地图结构分别来自 \`truth/enemies.json\`、\`truth/bosses.json\`、\`truth/maps.json\`（由 \`tools/build-maps.mjs\` / 逆向流水线生成）；引擎预设见 \`engine/data.js\` 的 \`D.ENEMIES\` / \`D.ENCOUNTERS\`。
- 身份/数值证据见 \`truth/claims.json\`（E02、E03、E06 等）；未决项见 \`05-evidence-gaps.md\` 与 \`truth/unresolved.json\`。
`;
  return out;
}
