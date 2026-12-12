#!/usr/bin/env node
/**
 * build-mechanics.mjs — 把机制标量从 truth/mechanics.json 投影到 engine/data.js
 *
 * 为什么存在：data.js 是运行时核心（浏览器 <script src> / node vm 直接加载），
 * 不可能 fetch JSON，所以内存里必须有一份数值。过去这份数值是「手抄副本」，
 * 靠 check-docs 双向对拍防漂移——但这是双写：两处都能改，门禁只是补丁，
 * 且曾漏挂 caps 5 项（改 cc:85→84 全链不报）。
 *
 * 现在改为：truth/mechanics.json 是唯一可编辑定义，data.js 里的机制标量是**生成物**。
 * 本脚本在 data.js 的标记块内重灌 MV 常量；MECHANICS 里的标量字段全部引用 MV.*。
 * 语义字段（note/source/zh/aliases/field/factor/zones/dotStack）仍手写——它们不是数值，
 * 也不在 truth 里有对应条目，不属于双写。
 *
 * 用法：
 *   node tools/build-mechanics.mjs          # 生成（写入 engine/data.js 标记块）
 *   node tools/build-mechanics.mjs --check  # 校验标记块与 truth 投影一致（不一致 exit 1）
 *
 * 幂等：重复运行输出字节一致；--check 让"产物不得手改"在 verify 阶段可判定。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPEC_PATH = path.join(ROOT, 'truth', 'mechanics.json');
const DATA_PATH = path.join(ROOT, 'engine', 'data.js');

const spec = JSON.parse(fs.readFileSync(SPEC_PATH, 'utf8'));
const entries = new Map();
for (const g of spec.groups) for (const e of g.entries) entries.set(e.id, e);
const val = (id) => {
  const e = entries.get(id);
  if (!e) throw new Error('truth/mechanics.json 缺 id=' + id);
  return e.值;
};

// truth 用比例/倍率口径，data.js 运行时用百分点口径——换算集中在这里（与 check-docs 同规则）
const pct = (v) => Math.round(Number(val(v)) * 100 * 1e9) / 1e9;      // 比例 → 百分点
const pctToMult = (v) => Math.round((Number(val(v)) - 1) * 100 * 1e9) / 1e9; // 倍率 → 加成百分点

// === 投影： truth/mechanics.json → data.js 标量（唯一定义→产物）===
// caps：五个上限在 truth 各有一条 CAP.STAT*.，data.js 用百分点
const caps = {
  cc: pct('CAP.STAT4.CC'),
  cdr: pct('CAP.STAT13.CDR'),
  dr: pct('CAP.STAT64.DR'),
  costRed: pct('CAP.STAT37.COSTRED'),
  dodge: pct('CAP.STAT22.DODGE'),
};
// 状态效果：易伤倍率/静电每层/脆裂每层（truth 比例→百分点），时长/层数直接取
const status = {
  vulnerable: { taken: pctToMult('DC.VULN.MULT'), dur: val('DC.VULN.DUR') },
  electrostatic: { perStack: pct('DC.ELEC.PER'), max: val('DC.ELEC.MAX'), dur: val('DC.ELEC.DUR') },
  brittle: { perStackCD: pct('DC.BRITTLE.PER'), max: 100 }, // brittle.max=100 来自 SO MaxStacks，truth 未登记为独立条目；保留手写语义旁注
};
const playerLevel = val('LC.MAXLV');
const rotation = { gcdBase: val('RO.GCD.BASE'), basicInterval: val('RO.BASIC.INTERVAL') };
const spread = { min: val('DC.SPREAD.MIN'), max: val('DC.SPREAD.MAX') };

// 巅峰 15 条：per = PA.STAT.<stat> 值；max = 上限（"不封顶" → 0）
const paragonStats = [...entries.values()]
  .filter((e) => /^PA\.STAT\.\d+$/.test(e.id))
  .map((e) => {
    const stat = Number(e.id.split('.').pop());
    const m = String(e.上限 ?? '');
    const max = /不封顶/.test(m) ? 0 : Number(m);
    return { stat, per: e.值, max };
  })
  .sort((a, b) => a.stat - b.stat);
if (paragonStats.length !== val('PA.COUNT')) {
  throw new Error(`paragon 条数 ${paragonStats.length} ≠ truth PA.COUNT=${val('PA.COUNT')}`);
}

const MV = { caps, status, playerLevel, rotation, spread, paragonStats };

// 稳定序列化：固定顺序、两空格缩进、数组/对象逐行——保证重复运行字节一致
const fmt = (v) => {
  if (Array.isArray(v)) return '[' + v.map(fmt).join(', ') + ']';
  if (v && typeof v === 'object') return '{ ' + Object.entries(v).map(([k, x]) => k + ': ' + fmt(x)).join(', ') + ' }';
  return typeof v === 'string' ? "'" + v + "'" : String(v);
};
// 多行排版，便于人读与 diff
const block = [
  '  /* === GENERATED:mechanics-start — 由 tools/build-mechanics.mjs 从 truth/mechanics.json 生成，勿手改 === */',
  '  const MV = {',
  `    caps: ${fmt(caps)},`,
  '    status: {',
  `      vulnerable: ${fmt(status.vulnerable)},`,
  `      electrostatic: ${fmt(status.electrostatic)},`,
  `      brittle: ${fmt(status.brittle)}`,
  '    },',
  `    playerLevel: ${fmt(playerLevel)},`,
  `    rotation: ${fmt(rotation)},`,
  `    spread: ${fmt(spread)},`,
  '    paragonStats: [',
  ...paragonStats.map((p, i) => '      ' + fmt(p) + (i < paragonStats.length - 1 ? ',' : '')),
  '    ]',
  '  };',
  '  /* === GENERATED:mechanics-end === */',
].join('\n');

const data = fs.readFileSync(DATA_PATH, 'utf8');
const START = '  /* === GENERATED:mechanics-start';
const END = '  /* === GENERATED:mechanics-end === */';
const s = data.indexOf(START);
const e = data.indexOf(END, s < 0 ? 0 : s);

if (s < 0 || e < 0) {
  console.error('ERROR: engine/data.js 找不到 GENERATED:mechanics 标记块（start/end 必须成对存在）');
  process.exit(1);
}
const endLine = e + END.length;
const existing = data.slice(s, endLine);
const check = process.argv.includes('--check');

if (check) {
  if (existing !== block) {
    console.error('ERROR: data.js 机制投影块与 truth/mechanics.json 不一致（手改了生成物？）');
    console.error('  修复：node tools/build-mechanics.mjs 重新生成');
    // 打印首个差异行
    const a = existing.split('\n'), b = block.split('\n');
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] !== b[i]) { console.error(`  行${i + 1}: 当前=${a[i]}`); console.error(`  行${i + 1}: 应为=${b[i]}`); break; }
    }
    process.exit(1);
  }
  console.log(`OK: data.js 机制投影块与 truth 一致（caps 5 + 状态 7 + 等级 1 + 周期 2 + 浮动 2 + 巅峰 ${paragonStats.length}×2 = ${5 + 7 + 1 + 2 + 2 + paragonStats.length * 2} 项）`);
  process.exit(0);
}

const out = data.slice(0, s) + block + data.slice(endLine);
if (out === data) {
  console.log('OK: 已是最新，无改动');
} else {
  fs.writeFileSync(DATA_PATH, out);
  console.log('OK: 已从 truth/mechanics.json 重灌 data.js 机制投影块');
}
