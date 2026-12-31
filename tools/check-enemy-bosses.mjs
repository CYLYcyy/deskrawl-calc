#!/usr/bin/env node
/**
 * check-enemy-bosses.mjs — 敌人与首领真源的 SO 一致性门禁（只读）
 *
 * 为什么存在：补齐门禁缺口——truth/enemies.json 与 truth/bosses.json 此前只被 build 使用，
 * 没有「是否与 SO dump 一致」的校验。
 * 本门禁把它们从「只能靠重跑 build 间接发现漂移」升级为「只读、逐字段、失败即指明改哪条」。
 *
 * 断言（都是实测可判定的）：
 *  1. enemies 76 条：每条 pathid 能在 SO Enemy.json 找到；
 *     hpBase=BaseMaxHealth.value、damageBase=BaseDamage.value、level=_level.value、xp=PlannedXP 逐字段一致；
 *  2. enemies.abilities 每个名字都能在 SO AbilityData.json 反查（敌人 _name 全空，身份靠技能反查）；
 *  3. bosses 61 行：enemyPid 能在 SO Enemy.json 找到，hpBase=该敌人 BaseMaxHealth.value；
 *  4. enemies pathid 唯一。bosses 全字段相同的重复行是 SO 多 encounter slot 的如实直出，
 *     不作为失败（只统计提示），避免门禁误伤"如实反映 SO"的数据。
 *
 * SO dump 契约：与 build-* 一致——SO 不可用时打印跳过并 exit 0（truth 由 ingest 维护、已入库），
 * 可用时强校验。这样 CI（无逆向仓）绿，本地/有 dump 环境严。
 *
 * 用法：node tools/check-enemy-bosses.mjs
 *      REVERSE_DUMP 可指定 so_dump 目录。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENEMIES = JSON.parse(fs.readFileSync(path.join(ROOT, 'truth', 'enemies.json'), 'utf8'));
const BOSSES = JSON.parse(fs.readFileSync(path.join(ROOT, 'truth', 'bosses.json'), 'utf8'));

function findDump() {
  const av = process.argv.slice(2);
  const di = av.indexOf('--dump');
  const argvDump = di >= 0 ? av[di + 1] : null;
  const cands = [
    argvDump,
    process.env.REVERSE_DUMP,
    '/workspace/Deskrawl-Reverse/data/so_dump',
    path.resolve(ROOT, '../Deskrawl-Reverse/data/so_dump'),
    'C:/Code/Deskrawl-Reverse/data/so_dump',
  ].filter(Boolean);
  for (const c of cands) if (fs.existsSync(path.join(c, 'Enemy.json'))) return c;
  return null;
}
const dump = findDump();
if (!dump) {
  console.error('FAIL: 找不到 SO dump（本检查只在 flow ingest 有 dump 时运行；设 REVERSE_DUMP 或克隆 Deskrawl-Reverse 到同级目录）');
  process.exit(1);
}

const SO_ENEMY = JSON.parse(fs.readFileSync(path.join(dump, 'Enemy.json'), 'utf8'));
const SO_ABILITY = JSON.parse(fs.readFileSync(path.join(dump, 'AbilityData.json'), 'utf8'));
const byPid = new Map(SO_ENEMY.map((x) => [x._pathid, x]));
const abilityNames = new Set(SO_ABILITY.map((x) => x._name));

const fails = [];
const val = (o) => (o && typeof o === 'object' && 'value' in o ? o.value : o);

// --- 1+2: enemies ---
const seenPid = new Set();
let abChecked = 0;
for (const e of ENEMIES) {
  const tag = 'enemies.json pathid=' + e.pathid;
  if (seenPid.has(e.pathid)) fails.push(tag + ' pathid 重复');
  seenPid.add(e.pathid);
  const s = byPid.get(e.pathid);
  if (!s) { fails.push(tag + ' 在 SO Enemy.json 找不到'); continue; }
  const pairs = [
    ['hpBase', val(s.BaseMaxHealth), e.hpBase],
    ['damageBase', val(s.BaseDamage), e.damageBase],
    ['level', val(s._level), e.level],
    ['xp', val(s.PlannedXP), e.xp],
  ];
  for (const [field, soVal, our] of pairs) {
    if (soVal !== our) fails.push(tag + ' ' + field + ' SO=' + soVal + ' truth=' + our);
  }
  if (!Array.isArray(e.abilities)) { fails.push(tag + ' abilities 不是数组'); continue; }
  for (const a of e.abilities) {
    abChecked++;
    if (!abilityNames.has(a)) fails.push(tag + ' abilities 含 SO 反查不到的技能: ' + a);
  }
}

// --- 3: bosses ---
const seenBoss = new Set();
let fullDupRows = 0;
for (const r of (BOSSES.rows || [])) {
  const fullKey = JSON.stringify(r);
  if (seenBoss.has(fullKey)) fullDupRows++; // SO 多 slot 如实直出，仅统计不判失败
  seenBoss.add(fullKey);
  const s = byPid.get(r.enemyPid);
  if (!s) { fails.push('bosses.json ' + r.prefab + ' enemyPid=' + r.enemyPid + ' 在 SO 找不到'); continue; }
  const soHp = val(s.BaseMaxHealth);
  if (soHp !== r.hpBase) {
    fails.push('bosses.json ' + r.prefab + ' hpBase SO=' + soHp + ' truth=' + r.hpBase);
  }
}

if (fails.length) {
  console.error('FAIL: enemies/bosses 与 SO 不一致（' + fails.length + ' 条）');
  for (const f of fails.slice(0, 30)) console.error('  - ' + f);
  if (fails.length > 30) console.error('  ... 另 ' + (fails.length - 30) + ' 条');
  process.exit(1);
}
console.log(
  'OK: enemies ' + ENEMIES.length + ' 条逐字段对齐 SO + abilities ' + abChecked +
  ' 处可反查；bosses ' + (BOSSES.rows || []).length + ' 行 enemyPid/hpBase 对齐 SO' +
  (fullDupRows ? '（含 ' + fullDupRows + ' 行 SO 多 slot 重复，如实直出）' : '')
);
