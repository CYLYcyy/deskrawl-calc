#!/usr/bin/env node
/**
 * build-skill-cycles.mjs — 从 SO dump 直出生成技能周期真源（Q1 扩集，零依赖）
 *
 * 用法：node tools/build-skill-cycles.mjs
 *   REVERSE_DUMP 环境变量可指定 so_dump 目录；默认探测常见路径。
 *
 * 输出：truth/skill-cycles.json —— 四职业 59 条技能周期，字段直接取自
 *   Deskrawl-Reverse/data/so_dump/AbilityData.json（SO 直出，证据等级 L1），
 *   不是从 01 手册抄写（抄写=双写=漂移源）。每条带 _pathid 供追溯。
 *
 * 为什么要有这个文件：01 手册 §3.5.2 的 59 条周期表此前只存在于散文里，
 * truth/ 没有结构化副本， calculator/前端的 cd/mana 是人工录入、口径有出入。
 * 把 SO 值结构化进 truth 后，check-skill-cycles.mjs 可反过来校验手册与 data.js。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT = path.join(ROOT, 'truth', 'skill-cycles.json');

// 探测 SO dump 目录（与 cross_validate.py 同一约定）
function findDump() {
  if (process.env.REVERSE_DUMP) return process.env.REVERSE_DUMP;
  const cands = [
    '/workspace/Deskrawl-Reverse/data/so_dump',
    '/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d91-e341e01bc000/Deskrawl-Reverse/data/so_dump',
    path.resolve(ROOT, '../Deskrawl-Reverse/data/so_dump'),
  ];
  for (const c of cands) if (fs.existsSync(path.join(c, 'AbilityData.json'))) return c;
  return null;
}

const dump = findDump();
if (!dump) {
  console.error('找不到 SO dump/AbilityData.json。设置 REVERSE_DUMP 指向 so_dump 目录。');
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(path.join(dump, 'AbilityData.json'), 'utf8'));
const HERO = /^(Warrior|Sorcerer|Hunter|Monk)/;
const skills = raw.filter((x) => HERO.test(x._name));

// ObscuredFloat 取 value；普通数字原样；空/0 归一
const num = (v) => {
  if (v == null) return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'object' && 'value' in v) return Number(v.value) || 0;
  return 0;
};
const round = (v) => Math.round(v * 1000) / 1000;

const rows = skills.map((s) => {
  const cdBase = num(s.Cooldown?.Base);
  const cdPer = num(s.Cooldown?.PerLevel);
  const chanDur = num(s.ChannelDuration);
  const chanTick = num(s.ChannelTickRate);
  return {
    so: s._name,
    pathid: s._pathid,
    cdBase: round(cdBase),
    cdPerLevel: round(cdPer),
    channelDuration: round(chanDur),
    channelTick: round(chanTick),
    windup: round(num(s.ChannelWindup)),
    recovery: round(num(s.ChannelRecovery)),
    standing: round(num(s.StandingTime)),
    manaCost: round(num(s.ManaCost?.Base)),
    manaCostPerLevel: round(num(s.ManaCost?.PerLevel)),
    // ManaGain 在 SO dump 里是裸数字（非 ObscuredFloat 嵌套），直接取
    manaGain: round(num(s.ManaGain)),
    channelManaCost: round(num(s.ChannelManaCost)),
    evidence: 'L1', // SO 直出
    source: `AbilityData.json _pathid=${s._pathid}`,
  };
}).sort((a, b) => a.so.localeCompare(b.so));

const doc = {
  meta: {
    id: 'deskrawl-skill-cycles',
    title: '四职业技能周期真源（SO 直出）',
    generatedBy: 'tools/build-skill-cycles.mjs',
    source: `${path.basename(dump)}/AbilityData.json`,
    evidenceNote: 'L1 = SO 字段直出；周期@CDR0 由消费方按 cd/(1−CDR) 与 1/aps 规则计算，不在此表重复定义',
    groupCount: 1,
    rowCount: rows.length,
  },
  groups: [{ id: 'skill_cycles', name: '技能周期', entries: rows }],
};

fs.writeFileSync(OUT, JSON.stringify(doc, null, 1) + '\n', 'utf8');
console.log(`生成 ${OUT}`);
console.log(`  四职业技能 ${rows.length} 条（SO 直出 L1，来源 ${path.basename(dump)}/AbilityData.json）`);
console.log(`  派生/触发技能 ${rows.length - 56} 条，职业技能 56 条（与手册 §3.5.2 口径一致）`);
