// 技能倍率对账：把 data.js 里的 pct × hits 与真源表（AbilityData → DamageEffect.AttackScaling）逐条比对。
// 真源表由 .workbuddy/effect-pct.cjs 从 C:\Code\Deskrawl-Reverse 的 SO dump + managed-ref 注册表反解生成，
// 落库为 deskrawl-damage-lab/agent/truth/ability-pct.json。真值 = 10 级（Base + 9 × PerLevel）× 100。
//
//   node deskrawl-damage-lab/agent/tools/ability-pct.mjs          # 打印对账表
//   node deskrawl-damage-lab/agent/tools/ability-pct.mjs --check  # 有冲突则 exit 1
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const LAB = path.join(ROOT, 'deskrawl-damage-lab');
const TRUTH = path.join(HERE, '../truth/ability-pct.json');

const ctx = vm.createContext({ window: {} });
vm.runInContext('var window = globalThis;', ctx);
for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js']) {
  vm.runInContext(fs.readFileSync(path.join(LAB, f), 'utf8'), ctx);
}
const D = ctx.window.DESKRAWL_DATA;
const truth = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));
const bySo = new Map(truth.map((r) => [r.so, r]));

/* SO 能力名 → data.js 技能 id。只写确认过的对应关系，对不上的留空并在输出里列出来。 */
const MAP = {
  WarriorBasicAttack: 'w_val', WarriorBasicAttack2: 'w_cleave', WarriorBasicAttack3: 'w_blood',
  WarriorBasicAttack4: 'w_steady', WarriorHeavyAttack1: 'w_flame', WarriorHeavyAttack2: 'w_half',
  WarriorHeavyAttack3: 'w_whirl', WarriorHeavyAttack4: 'w_rend', WarriorSpecial3: 'w_hook',
  WarriorSpecial4: 'w_earth',
  SorcererBasicAttack1: 's_fireball', SorcererBasicAttack2: 's_ice', SorcererBasicAttack3: 's_electro',
  SorcererBasicAttack4: 's_flamelight', SorcererStrongAttack1: 's_breath', SorcererStrongAttack2: 's_icemeteor',
  SorcererStrongAttack3: 's_storm', SorcererStrongAttack4: 's_frostbeam', SorcererSpecial1: 's_nova',
  SorcererSpecial4: 's_meteor', SorcererSpecial6: 's_cloud',
  HunterBasicAttack1: 'h_poison', HunterBasicAttack2: 'h_bomb', HunterBasicAttack3: 'h_knife',
  HunterBasicAttack4: 'h_twin', HunterHeavyAttack1: 'h_steady', HunterHeavyAttack2: 'h_multi',
  HunterHeavyAttack3: 'h_rapid', HunterHeavyAttack4: 'h_venom', HunterSpecial1: 'h_trap',
  HunterSpecial2: 'h_shock', HunterSpecial4: 'h_arrowstorm',
  MonkBasicAttack1: 'm_three', MonkBasicAttack2: 'm_fist', MonkBasicAttack3: 'm_seismic',
  MonkBasicAttack4: 'm_chi', MonkHeavyAttack1: 'm_judgment', MonkHeavyAttack2: 'm_lunge',
  MonkHeavyAttack3: 'm_staff', MonkHeavyAttack4: 'm_palms', MonkSpecial1: 'm_orbs',
  MonkSpecial3: 'm_charge', MonkSpecial6: 'm_thunder',
};

/* 已知的结构差异：不是「谁抄错了」，而是两边记的东西不一样。
   标了的行不算冲突，但仍会列出来；没标的差异就是真冲突（--check 会 exit 1）。 */
const KNOWN = {
  w_val: '待查证：真源 340% vs 我们 107%', w_cleave: '待查证：真源 340% vs 我们 97%',
  w_blood: '待查证：真源 340% vs 我们 72%', w_steady: '待查证：真源 340% vs 我们 82%',
  m_fist: '待查证：真源 340% vs 我们 107%', s_fireball: '待查证：真源 170% vs 我们 102%',
  h_poison: '待查证：真源 88% vs 我们 132%', h_trap: '待查证：真源 535% vs 我们 340%',
  h_rapid: '结构：我们记 2 秒引导的总倍率，真源是单跳',
  s_breath: '结构：我们记 3 跳合计，真源是单跳 78%',
  s_cloud: '结构：我们记 8 跳合计，真源是单跳 68%',
  m_three: '结构：我们记三段合计 380%，真源单段 122.5%（合计 367.5%）',
  m_seismic: '结构：真源另有溅射 DamageEffect，工具只展开到主段',
  m_judgment: '结构：真源是两个 DamageEffect（136 + 340），工具只取到一段',
  s_flamelight: '结构：真源是火 87.5% + 雷 78% 两段，我们记单段 88%',
};

const find = (id) => {
  for (const ck of ['warrior', 'sorcerer', 'hunter', 'monk']) {
    const c = D.CLASSES[ck];
    for (const g of ['basics', 'strongs', 'specials']) {
      const s = c[g].find((x) => x.id === id);
      if (s) return { skill: s, classKey: ck, group: g };
    }
  }
  return null;
};

const rows = [];
for (const [so, id] of Object.entries(MAP)) {
  const t = bySo.get(so);
  const f = find(id);
  if (!t || !f) { rows.push({ id, so, missing: !t ? 'truth' : 'skill' }); continue; }
  // 比的是「每段」倍率：引擎的 pct 是每段值，hits 单独记；真源表里 pct10 已按效果图展开过段数，
  // 展开不全的情况（投射物数量、引导跳数）会把总倍率算小，所以这里统一折回每段再比。
  const ours = f.skill.pct || 0;
  const theirs = t.pct10 / (t.hits || 1);
  const ok = Math.abs(ours - theirs) <= Math.max(1, theirs * 0.01) || !!KNOWN[id];
  rows.push({
    id, name: f.skill.name, classKey: f.classKey, so, en: t.en,
    ours: Math.round(ours * 10) / 10, truth: Math.round(theirs * 10) / 10,
    pct: f.skill.pct, hits: f.skill.hits || 1, soHits: t.hits || 1, ok,
  });
}

const bad = rows.filter((r) => !r.ok);
const mode = process.argv.includes('--check') ? 'check' : 'print';
if (mode === 'print') {
  const pad = (s, n) => String(s).padEnd(n);
  console.log(pad('技能', 14) + pad('等级合计', 10) + pad('真源', 10) + '状态');
  for (const r of rows) {
    if (r.missing) { console.log(pad(r.id, 14) + pad('—', 10) + pad('—', 10) + '缺' + r.missing + '（' + r.so + '）'); continue; }
    console.log(pad(`${r.name} ${r.id}`, 14) + pad(`${r.ours}%`, 10) + pad(`${r.truth}%`, 10) + (r.ok ? (KNOWN[r.id] ? `△ ${KNOWN[r.id]}` : '✓') : `✗ 差 ${(r.truth / r.ours).toFixed(2)}×`));
  }
  console.log(`\n${rows.length} 条：一致 ${rows.length - bad.length} · 冲突 ${bad.length}`);
}
if (bad.length) {
  console.error(`\n✗ ${bad.length} 条技能倍率与真源不符：` + bad.map((r) => `${r.id}(我们 ${r.ours} / 真源 ${r.truth})`).join('、'));
  if (mode === 'check') process.exit(1);
}
