#!/usr/bin/env node
/**
 * check-talents.mjs — 天赋树真源校验（truth/talents.json ↔ data.js ↔ SO TalentData）
 *
 * 为什么存在：162 节点天赋树曾经整张手写在 data.js 里——没有真源、没有 SO 身份（节点只有拼音短 id，
 * 没有 TalentData._name）、也没有任何对拍。后果：内存导入读到的 SO 天赋名（HunterTalent18…）无处可 join
 * （天赋页 0 点）；这 162 条与游戏是否一致也无从证明。
 * 现在 truth/talents.json 是唯一可编辑真源（so 作身份），data.js 是它的投影。本脚本守三件事：
 *   1) truth 自洽：so / (class,id) 唯一；so 前缀与 class 对得上；count 与 meta 一致；
 *   2) data.js 的 CLASSES[].talents 与 truth 逐字段一致（投影不得手改/漏跑 build）；
 *   3) SO 对拍（仅 --so，由 flow ingest 在具备 SO dump 时运行）：每条 so 在 TalentData.json 里存在，
 *      LevelRequirement == level、MaxPoints == max。默认 verify 不做环境相关 SO 对拍。
 *
 * 用法：node tools/check-talents.mjs [--check]
 *      REVERSE_DUMP 可指定 so_dump 目录。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const TRUTH = path.join(ROOT, 'truth', 'talents.json');

const CLASSES = ['warrior', 'sorcerer', 'hunter', 'monk'];
const SO_PREFIX = { warrior: 'WarriorTalent', sorcerer: 'SorcererTalent', hunter: 'HunterTalent', monk: 'MonkTalent' };

const truth = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));
const errs = [];

if (!Array.isArray(truth.talents)) errs.push('truth/talents.json 缺 talents 数组');
if (truth.meta && truth.meta.count !== truth.talents.length)
  errs.push('meta.count=' + truth.meta.count + ' 但 talents 实际 ' + truth.talents.length);

// 1) truth 自洽
const seenSo = new Set();
const seenId = new Set();
for (const t of truth.talents) {
  if (!t.so) errs.push('缺 so：' + t.class + '/' + t.id);
  if (t.so && !String(t.so).startsWith(SO_PREFIX[t.class] || '\u0000'))
    errs.push('so 前缀与 class 不符：' + t.so + ' (class=' + t.class + ')');
  if (seenSo.has(t.so)) errs.push('so 重复：' + t.so);
  seenSo.add(t.so);
  const k = t.class + '|' + t.id;
  if (seenId.has(k)) errs.push('class+id 重复：' + k);
  seenId.add(k);
  if (!t.id || !t.class || t.level == null || t.max == null || !String(t.name || '').trim())
    errs.push('字段缺失：' + t.class + '/' + t.id);
}

// 2) data.js 投影 == truth
const ctx = vm.createContext({ window: {} });
vm.runInContext('var window = globalThis;', ctx);
for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine', f), 'utf8'), ctx);
}
const D = ctx.window.DESKRAWL_DATA;

let dataNodes = 0;
for (const cls of CLASSES) {
  const want = truth.talents.filter((t) => t.class === cls);
  const got = (D.CLASSES[cls] && D.CLASSES[cls].talents) || [];
  const flat = got.flatMap((tier) => (tier.items || []).map((n) => ({ ...n, level: tier.at })));
  dataNodes += flat.length;
  if (flat.length !== want.length) {
    errs.push(cls + '：data.js 节点数 ' + flat.length + ' != truth ' + want.length);
    continue;
  }
  for (let i = 0; i < want.length; i++) {
    const w = want[i], g = flat[i];
    if (w.id !== g.id || w.so !== g.so || w.name !== g.name || w.max !== g.max ||
        w.text !== g.text || w.level !== g.level ||
        JSON.stringify(w.mods || {}) !== JSON.stringify(g.mods || {})) {
      errs.push(cls + ' 节点顺序/字段不一致：truth ' + w.id + '(' + w.so + ') vs data.js ' + g.id + '(' + g.so + ')');
      break;
    }
  }
}

// 3) SO 对拍：只在 flow ingest（--so）执行；默认 verify 不碰环境相关 SO，避免假绿
const SO_MODE = process.argv.includes('--so');
function findDump() {
  const av = process.argv.slice(2);
  const di = av.indexOf('--dump');
  const argvDump = di >= 0 ? av[di + 1] : null;
  const cands = [
    argvDump,
    process.env.REVERSE_DUMP,
    '/workspace/Deskrawl-Reverse/data/so_dump',
    path.resolve(ROOT, '../Deskrawl-Reverse/data/so_dump'),
    'C:/Code/Deskrawl-Reverse/data/so_dump'
  ].filter(Boolean);
  for (const c of cands) if (fs.existsSync(path.join(c, 'TalentData.json'))) return c;
  return null;
}

const dump = SO_MODE ? findDump() : null;
if (SO_MODE && !dump) {
  console.error('FAIL: --so 需要 SO dump（设 REVERSE_DUMP 或把 Deskrawl-Reverse 放同级目录）');
  process.exit(1);
}
let soChecked = 0;
if (dump) {
  const td = JSON.parse(fs.readFileSync(path.join(dump, 'TalentData.json'), 'utf8'));
  const bySo = new Map((td || []).filter((t) => t && t._name).map((t) => [t._name, t]));
  for (const t of truth.talents) {
    const so = bySo.get(t.so);
    if (!so) { errs.push('TalentData.json 里找不到 ' + t.so + '（' + t.class + '/' + t.id + '）'); continue; }
    if (so.LevelRequirement !== t.level)
      errs.push(t.so + ' LevelRequirement=' + so.LevelRequirement + ' != truth level=' + t.level);
    if (so.MaxPoints !== t.max)
      errs.push(t.so + ' MaxPoints=' + so.MaxPoints + ' != truth max=' + t.max);
    soChecked++;
  }
}

if (errs.length) {
  console.error('FAIL: 天赋真源校验失败 ' + errs.length + ' 处');
  for (const e of errs.slice(0, 30)) console.error('  - ' + e);
  process.exit(1);
}

console.log(
  'OK: truth/talents.json 自洽（' + truth.talents.length + ' 节点）· data.js 投影一致（' + dataNodes + '）' +
  (SO_MODE ? ' · SO 对拍 ' + soChecked + '/' + truth.talents.length : '')
);
