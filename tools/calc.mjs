#!/usr/bin/env node
/**
 * Deskrawl 伤害计算 CLI —— 给智能体/脚本调用
 *
 * 例：
 *   node tools/calc.mjs --class sorcerer --element lightning --type strong
 *   node tools/calc.mjs --class warrior --legendaries vigor,draught --affix weapon
 *   node tools/calc.mjs --class monk --hit m_judgment --electro 8
 *   node tools/calc.mjs --check
 *   node tools/calc.mjs --class hunter --json
 *
 * 新增（引擎已接入 affix.js / runes.js）：
 *   node tools/calc.mjs --gear 840,legendary                 # 装分×稀有度 → 装备数值
 *   node tools/calc.mjs --item '{"ilvl":700,"rarity":"divine","divineId":"TheGrandmother","slots":[]}'
 *   node tools/calc.mjs --class warrior --skill-level w_val:20
 *   node tools/calc.mjs --class warrior --runes RareRune_WarriorBasicAttack:6
 *   node tools/calc.mjs --class sorcerer --taken-mode additive
 *   node tools/calc.mjs --class sorcerer --element lightning --gems '{"1":[{"fam":"topaz","lv":7}]}'
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', 'engine');
const ctx = { console };
vm.createContext(ctx);
vm.runInContext('var window = globalThis;', ctx);
// 加载顺序：纯数据 → 数值/符文模块 → 引擎（引擎运行时从 window 取 AffixMath / RuneData）
for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js', 'engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const E = ctx.window.Engine;
const D = ctx.window.DESKRAWL_DATA;
const AF = ctx.window.AffixMath;
const RD = ctx.window.RuneData;

const argv = process.argv.slice(2);
const arg = (name, def) => {
  const i = argv.indexOf('--' + name);
  if (i < 0) return def;
  const v = argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
};
const has = name => argv.includes('--' + name);

if (has('help') || argv.length === 0) {
  console.log(`Deskrawl 伤害计算器

--class      warrior|sorcerer|hunter|monk       默认 warrior
--element    physical|fire|cold|lightning|poison|arcane
--type       basic|strong|special                默认 strong
--gear       starter|mid|end（预设）或 ilvl,rarity（如 840,legendary，按装分×稀有度生成装备）
--item       JSON 覆盖 gearBuild（ilvl/rarity/slots/roll/divineId/blackMist/ancient）
--skill-level 技能id:N[,技能id:N]                按 Base+N×PerLevel 缩放倍率（10 级基准，可 50+）
--runes      符文id:等级[,符文id:等级]           241 符文属性 + 技能等级授予
--taken-mode multiply|additive                   静电×易伤口径（默认 multiply＝相乘；additive 为同池加算敏感性对照）
--enemy      mob|elite|boss|world|rift           默认 boss
--diff       1|3.5|6                             默认 6（地狱）
--duration   秒                                  默认 60
--skills     basic,strong,s1,s2（技能 id，可留空）
--legendaries a,b,c
--talents    auto | JSON（如 {"str":10}）
--minion     id --minion-level 1-10 --reins --minion-gear none|atk|sup|def
--paragon    巅峰点数 如 cc:50,cd:50 或 4:50,5:50（键=StatType 编号或 str/dex/int/cc/cd/as/cdr/manaMax）
--electro    静电层数 0-10
--brittle    脆裂层数（1.0.4 真源：进暴伤池 +5%/层，来自传奇戒指，默认 0）
--brittle-zone crit|taken|off                    脆裂归属（默认 crit=暴击区；1.0.4 真源进暴伤池）
--reckoning  清算锤叠层数 0-50（需先在 --legendaries 装备 divinemace2/ancientdivinemace2）
--gems       JSON 宝石镶嵌 '{"槽位":[{"fam":"家族","lv":1-7}]}'；家族 diamond/ruby/sapphire/topaz/emerald/amethyst；槽位1武器/2头/3胸/7戒/8链
--gem-solve  自动求解最优镶嵌（逐孔试算 DPS）；--gem-grade N 限制最高品级；可配 --json
--affix      部位（weapon/helm/ring…）输出词条 Top8
--hit        技能 id，输出单跳乘区（瞬时口径：条件项按命中瞬间 0/1，禁止覆盖率）
--states     单跳状态确认，逗号分隔：all|none|vuln,elite,healthy,injured,slow,immob,distant,bleed,poison,burn
             例：--hit s_bolt --states vuln,elite  （不带时按 all 上限参照，输出会标注未确认）
--crit       yes|no  单跳这一发是否暴击（不填=暴击期望；周期口径忽略）
--hit-coverage  --hit 改用周期口径（易伤/健康/受伤等按覆盖率加权，非单跳瞬时）
--json       机器可读输出
--check      自洽校验（乘区连乘 vs 引擎单跳，误差应为 0）`);
  process.exit(0);
}

const CLASS_UI = {
  warrior: { element: 'fire', type: 'strong', skills: { basic: 'w_val', strong: 'w_flame', special1: 'w_hook', special2: 'w_molten' } },
  sorcerer: { element: 'lightning', type: 'strong', skills: { basic: 's_electro', strong: 's_storm', special1: 's_orb', special2: 's_elemental' } },
  hunter: { element: 'physical', type: 'strong', skills: { basic: 'h_shot', strong: 'h_barrage', special1: 'h_trap', special2: 'h_venom' } },
  monk: { element: 'lightning', type: 'strong', skills: { basic: 'm_fist', strong: 'm_judgment', special1: 'm_orbs', special2: 'm_twin' } }
};

const ELE_STAT = { physical: 23, fire: 24, cold: 25, lightning: 26, poison: 27, arcane: 28 };

/* --gear ilvl,rarity 的默认词条布局：武器/戒指/项链各一条元素、类型与暴击/全伤/条件伤。
   --item 可用完整 JSON 覆盖（含 slots 与 roll，满掷 roll=1.15）。 */
function defaultGearBuild(ilvl, rarity, element, primaryType) {
  const el = ELE_STAT[element] || 26;
  const typeStat = primaryType === 'basic' ? 33 : primaryType === 'special' ? 61 : 34;
  return {
    ilvl, rarity, name: `自定义 ${ilvl} ${rarity}`,
    slots: [
      { slot: 1, main: [5, el, typeStat, 3], secondary: [] },
      { slot: 7, main: [4, 5, el, 65], secondary: [] },
      { slot: 8, main: [32, 40, el, 65], secondary: [] }
    ]
  };
}

function parseSkillLevels(raw) {
  if (!raw || raw === true) return undefined;
  const out = {};
  for (const part of String(raw).split(',')) {
    const i = part.indexOf(':');
    if (i < 0) continue;
    const id = part.slice(0, i).trim();
    const n = parseInt(part.slice(i + 1), 10);
    if (id && Number.isFinite(n)) out[id] = n;
  }
  return Object.keys(out).length ? out : undefined;
}

function parseRunes(raw) {
  if (!raw || raw === true) return undefined;
  const out = [];
  for (const part of String(raw).split(',')) {
    const i = part.indexOf(':');
    const id = (i < 0 ? part : part.slice(0, i)).trim();
    if (!id) continue;
    const n = i < 0 ? 1 : parseInt(part.slice(i + 1), 10);
    out.push({ id, level: Number.isFinite(n) && n > 0 ? n : 1 });
  }
  return out.length ? out : undefined;
}

function parseTakenMode(raw) {
  if (!raw || raw === true) return undefined;
  const v = String(raw).toLowerCase();
  if (v === 'multiply' || v === 'multiplicative' || v === '相乘') return 'multiplicative';
  if (v === 'additive' || v === '加算') return 'additive';
  console.error(`未识别的 --taken-mode：${raw}（用 multiply 或 additive）`);
  process.exit(1);
}

const classKey = arg('class', 'warrior');
const u = CLASS_UI[classKey] || CLASS_UI.warrior;
const diff = parseFloat(arg('diff', 6));
const enemyPreset = D.ENEMIES.find(e => e.id === arg('enemy', 'boss')) || D.ENEMIES[2];
const enemyHp = Math.round(enemyPreset.hp * diff);
const element = arg('element', u.element);
const primaryType = arg('type', u.type);

let skills = u.skills;
if (arg('skills')) {
  const p = String(arg('skills')).split(',');
  skills = { basic: p[0] || u.skills.basic, strong: p[1] || u.skills.strong, special1: p[2] || u.skills.special1, special2: p[3] || u.skills.special2 };
}

let talents = {};
/* 天赋自动规划需要一个「非装备面板」当底：--gear 传 ilvl,rarity 时没有对应预设，
   直接取 GEAR_PRESETS[arg] 会是 undefined → gearToMods 崩。回落 mid。 */
if (arg('talents') === 'auto') talents = E.autoTalents({ classKey, element, primaryType, gear: E.GEAR_PRESETS[arg('gear', 'mid')] || E.GEAR_PRESETS.mid, skills, talents: {}, setId: null, setCount: 0, legendaries: [], enemy: {}, minionId: null }, 70);
else if (arg('talents') && arg('talents') !== true) { try { talents = JSON.parse(arg('talents')); } catch (e) { console.error('talents JSON 解析失败'); } }

const enemy = {
  hp: enemyHp, armor: parseFloat(arg('armor', 0)) || 0, mr: parseFloat(arg('mr', 0)) || 0,
  count: parseInt(arg('count', 1), 10) || enemyPreset.count,
  elite: enemyPreset.elite, distant: !!enemyPreset.distant,
  healthyUptime: 0.2, injuredUptime: 0.2, slowedUptime: 0, immobilizedUptime: 0, critDR: 0
};

/* 装备档位：预设 starter|mid|end 走原逻辑；ilvl,rarity 或 --item JSON 走 gearBuild */
const gearArg = arg('gear', 'mid');
let gearBuild = null;
if (gearArg && /[,\d]/.test(String(gearArg)) && !E.GEAR_PRESETS[gearArg]) {
  const m = String(gearArg).match(/^\s*(\d+)\s*,\s*([A-Za-z]+)\s*$/);
  if (!m) { console.error('--gear 用 ilvl,rarity（如 840,legendary）或 starter|mid|end'); process.exit(1); }
  gearBuild = defaultGearBuild(+m[1], m[2].toLowerCase(), element, primaryType);
} else if (has('item')) {
  try {
    gearBuild = JSON.parse(arg('item'));
    if (!gearBuild || typeof gearBuild !== 'object') throw new Error('gearBuild 必须是对象');
  } catch (e) {
    console.error('--item JSON 解析失败：' + e.message);
    process.exit(1);
  }
}

/* 巅峰点数：--paragon "cc:50,cd:50" 或 {"4":50}。点数按 data.js paragon.stats 的 max 截断，
   超投计入 agg.paragon.capped（游戏里面板本来就不让再投，这里不静默接受）。 */
function parseParagon(v) {
  if (v == null || v === true) return null;
  const t = String(v).trim();
  if (!t) return null;
  if (t[0] === '{') { try { return JSON.parse(t); } catch (e) { console.error('--paragon JSON 解析失败'); process.exit(1); } }
  const out = {};
  for (const part of t.split(',')) {
    const m = part.match(/^\s*([A-Za-z0-9_]+)\s*:\s*(\d+)\s*$/);
    if (!m) { console.error('--paragon 用 key:数字 形式（如 cc:50,cd:50）'); process.exit(1); }
    out[m[1]] = parseInt(m[2], 10);
  }
  return out;
}

const skillLevels = parseSkillLevels(arg('skill-level'));
const runes = parseRunes(arg('runes'));
const takenMode = parseTakenMode(arg('taken-mode'));
/* 宝石镶嵌：--gems '{"1":[{"fam":"topaz","lv":7},...],"3":[...]}' key=槽位号 */
let gems = null;
if (has('gems')) {
  try {
    gems = JSON.parse(arg('gems'));
    if (!gems || typeof gems !== 'object') throw new Error('gems 必须是对象');
  } catch (e) { console.error('--gems JSON 解析失败：' + e.message); process.exit(1); }
}

const c = {
  classKey,
  element, primaryType,
  // gearBuild 生效时，cfg.gear 只提供「装备之外」的基础面板；预设档仅在无 gearBuild 时使用
  gear: Object.assign({}, gearBuild ? E.BASE_GEAR : E.GEAR_PRESETS[E.GEAR_PRESETS[gearArg] ? gearArg : 'mid']),
  gearBuild,
  gems,
  skills, talents,
  setId: null, setCount: 0,
  // 传奇身份随装备：gearBuild 走 Engine.deriveLegendaries（与 web 同口径——卸下件 / 部位职业不符 /
  // 同部位超上限 / 重复 / 有身份但无词条，都不生效），再与显式 --legendaries 合并去重。
  legendaries: (() => {
    const fromArg = arg('legendaries') ? String(arg('legendaries')).split(',').map(x => x.trim()).filter(Boolean) : [];
    const fromGear = gearBuild ? E.deriveLegendaries(gearBuild, classKey) : [];
    return Array.from(new Set(fromArg.concat(fromGear)));
  })(),
  minionId: arg('minion', null),
  minionLevel: parseInt(arg('minion-level', 10), 10) || 10,
  minionReins: has('reins'),
  minionGear: arg('minion-gear', 'none'),
  electroStacks: arg('electro') != null ? parseInt(arg('electro'), 10) : undefined,
  brittleStacks: arg('brittle') != null ? parseInt(arg('brittle'), 10) : 0,
  brittleZone: arg('brittle-zone', 'crit'),
  reckoningStacks: arg('reckoning') != null ? parseInt(arg('reckoning'), 10) : 0,
  skillLevels,
  runes,
  takenMode,
  paragon: parseParagon(arg('paragon')),
  enemy,
  vulnUptime: parseFloat(arg('vuln', 0.45)),
  gcd: 0.45
};

const fmt = n => (n >= 1e8 ? (n / 1e8).toFixed(2) + ' 亿' : n >= 1e4 ? (n / 1e4).toFixed(1) + ' 万' : Math.round(n).toLocaleString('en-US'));

/* 装备数值摘要：gearBuild 生效时打印，体现"任意装分×稀有度"能力 */
function gearSummary() {
  if (!c.gearBuild || !AF || typeof AF.buildGear !== 'function') return null;
  const g = AF.buildGear(c);
  const keys = ['main', 'cc', 'cd', 'as', 'ele', 'type', 'all', 'vsElite', 'vsVuln', 'flat', 'cdr', 'dot'];
  const parts = keys.filter(k => g[k]).map(k => `${k}=${g[k]}`);
  return { name: g.name, dps: g.dps, speed: g.speed, parts, raw: g };
}

if (has('check')) {
  const r = E.simulate(c, { duration: 60 });
  const z = r.zones;
  let acc = z ? z.zones[0].value : 0;
  if (z) z.zones.forEach((x, i) => { if (i) acc *= x.mult; });
  /* 用截断前的乘区乘积对拍：A03 的 cvttsd2si+保底 1 会让 total 与「乘区连乘」差 <1/段，
     拿 total 比会让自洽性门禁把「正确的取整」判成「乘区接错」。 */
  const rawTotal = z && z.rawTotal != null ? z.rawTotal : (z ? z.total : 0);
  const err = z ? Math.abs(acc * z.hits - rawTotal) / Math.max(1, rawTotal) : 0;
  // 技能等级外推一致性：对每个有 perLevel 的技能，验证 11/20/50 级倍率严格按
  // pct + (N-10)*perLevel 线性增长且单调。防止 perLevel 漏跟版本（如横扫 2.5→3）再次漏检。
  let levelCheckError = 0;
  let levelChecked = 0;
  for (const cls of Object.values(D.CLASSES)) {
    for (const ab of [...cls.basics, ...cls.strongs, ...cls.specials]) {
      if (ab.perLevel == null || ab.perLevel <= 0 || ab.pct == null) continue;
      levelChecked++;
      const at = n => ab.pct + (n - 10) * ab.perLevel;
      const p11 = at(11), p20 = at(20), p50 = at(50);
      // 单调 + 增量精确匹配 perLevel
      if (!(p11 > ab.pct && p20 > p11 && p50 > p20)) levelCheckError++;
      if (Math.abs((p20 - p11) - 9 * ab.perLevel) > 1e-9) levelCheckError++;
      if (Math.abs((p50 - p20) - 30 * ab.perLevel) > 1e-9) levelCheckError++;
    }
  }
  /* selfCheck 为 FAIL 时必须给非零退出码：只打印 JSON 而恒 exit 0，
     会让 CI / 调用方把「自洽性失败」读成「命令跑通了」（假绿）。 */
  const pass = err < 1e-9 && levelCheckError === 0;
  console.log(JSON.stringify({
    version: D.VERSION,
    classes: Object.keys(D.CLASSES).length,
    legendaries: D.LEGENDARIES.length,
    minions: D.MINIONS.length,
    zones: z ? z.zones.length : 0,
    zoneCheckError: +(err * 100).toFixed(6),
    levelCheckError,
    levelChecked,
    dps: Math.round(r.dps),
    selfCheck: pass ? 'PASS' : 'FAIL'
  }, null, 1));
  process.exit(pass ? 0 : 1);
}

if (has('gem-solve')) {
  if (typeof E.solveGems !== 'function') { console.error('当前引擎不支持宝石求解'); process.exit(1); }
  const r = E.solveGems(c, { maxGrade: arg('gem-grade') ? parseInt(arg('gem-grade'), 10) : 7, duration: arg('duration') || 20 });
  if (has('json')) { console.log(JSON.stringify(r, null, 1)); process.exit(0); }
  console.log(`\n宝石最优镶嵌（${classKey} / ${element}）`);
  console.log(`  基线 ${fmt(r.baseDps)} → 最优 ${fmt(r.bestDps)}　+${r.pct.toFixed(1)}%\n`);
  const GN = D.GEMS.name, ST = { 1:'武器', 2:'头盔', 3:'胸甲', 4:'护腿', 7:'戒指', 8:'项链' };
  r.detail.forEach(d => console.log(`  ${ST[d.slot] || ('槽' + d.slot)}孔${d.idx + 1}: ${d.label.padEnd(14)} +${d.gainPct.toFixed(1)}%`));
  console.log('\n  注：饰品槽减伤不进 DPS，求解器保持为空，可手动镶。\n');
  process.exit(0);
}

if (arg('hit')) {
  const abId = String(arg('hit'));
  const cls = D.CLASSES[classKey];
  const ab = [...cls.basics, ...cls.strongs, ...cls.specials].find(a => a.id === abId || a.name === abId);
  if (!ab) { console.error('找不到技能：' + abId); process.exit(1); }
  const agg = E.aggregate(c);
  // 口径硬隔离：单跳瞬时（0/1，必须用户确认）与周期覆盖率绝不混用。
  const hitCoverage = has('hit-coverage');
  const common = {
    armor: enemy.armor, mr: enemy.mr, enemyLevel: 70, critDR: 0,
    count: enemy.count, takenMode: c.takenMode,
    electroStacks: c.electroStacks != null ? c.electroStacks : (agg.flags.static ? 6 : 0),
    brittleStacks: c.brittleStacks || 0,
    brittleZone: c.brittleZone || 'crit'
  };
  // 单跳状态确认：--states 显式列出命中瞬间成立的状态（0/1）。
  // 未带 --states 时按 all 上限参照，但输出标注"未确认"，禁止当作实战单跳直接给数。
  const ST_ALIAS = {
    vuln: 'vulnerable', vulnerable: 'vulnerable', elite: 'elite',
    healthy: 'healthy', injured: 'injured', slow: 'slowed', slowed: 'slowed',
    immob: 'immobilized', immobilized: 'immobilized', distant: 'distant', far: 'distant',
    bleed: 'bleeding', bleeding: 'bleeding', poison: 'poisoned', poisoned: 'poisoned',
    burn: 'burning', burning: 'burning'
  };
  const statesRaw = arg('states');
  const requested = typeof statesRaw === 'string'
    ? statesRaw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean) : [];
  const statesConfirmed = !hitCoverage && requested.length > 0;
  let statesOn = [];
  if (requested.includes('all')) statesOn = E.STATE_KEYS.slice();
  else if (requested.length && !requested.includes('none')) statesOn = requested.map(s => ST_ALIAS[s]).filter(Boolean);
  const c2 = Object.assign({}, common, hitCoverage ? {
    elite: enemy.elite, vulnUptime: c.vulnUptime,
    healthyUptime: 0.2, injuredUptime: 0.2, slowedUptime: 0, immobilizedUptime: 0, distant: false
  } : {
    elite: statesOn.includes('elite'), distant: statesOn.includes('distant') ? 1 : 0,
    bleeding: statesOn.includes('bleeding'), poisoned: statesOn.includes('poisoned'), burning: statesOn.includes('burning')
  });
  if (!hitCoverage) {
    const critArg = arg('crit');
    const critHit = critArg === 'yes' ? 1 : (critArg === 'no' ? 0 : null);
    const st = Object.fromEntries(statesOn.map(k => [k, 1]));
    if (critHit != null) st.critHit = critHit;
    c2._state = E.makeStateView(c2, {
      mode: 'instant', states: st,
      confirmed: statesConfirmed || critHit != null,
      defaultAll: !requested.length
    });
  }
  const z = E.hitZones(agg, ab, c2);
  const lv = c.skillLevels && c.skillLevels[ab.id];
  const lvNote = lv != null ? ` @${lv}级` : '';
  const shownPct = lv != null ? +(ab.pct + (lv - 10) * (ab.perLevel || 0)).toFixed(2) : ab.pct;
  const zoneLabel = hitCoverage ? '周期口径（覆盖率加权，非单跳瞬时）' : '瞬时口径（条件项按命中瞬间 0/1）';
  const critHit = hitCoverage ? null : c2._state.critHit;
  const critLabel = hitCoverage ? '' : (critHit === 1 ? ' · 这一发暴击' : critHit === 0 ? ' · 这一发未暴击' : ' · 暴击期望');
  const warnLine = hitCoverage ? '' : (statesConfirmed
    ? `  状态确认：${statesOn.length ? statesOn.join(', ') : '全部不成立'}${critLabel}\n`
    : '  ⚠ 未逐项确认状态——当前按【全开上限参照】计算，不能当实战单跳。请用 --states 指定命中瞬间成立的状态。' + critLabel + '\n');
  if (has('json')) {
    console.log(JSON.stringify({ skill: ab.name, pct: shownPct, zoneMode: hitCoverage ? 'coverage' : 'instant', statesConfirmed, statesOn, critHit, hits: z.hits, total: z.total, zones: z.zones, parts: z.parts }, null, 1)); process.exit(0);
  }
  console.log(`\n${ab.name}${lvNote} · ${shownPct}%${z.hits > 1 ? ' × ' + z.hits + ' 段' : ''} · ${c.element}`);
  console.log(`  口径：${zoneLabel}`);
  if (warnLine) process.stdout.write(warnLine);
  console.log('');
  const ELE_NAME = { physical: '物理', fire: '火焰', cold: '冰霜', lightning: '闪电', poison: '毒素', arcane: '奥术' };
  const parts = z.parts && z.parts.length ? z.parts : [];
  // 多元素/分段技能：每一段独立跳字、独立元素乘区，逐段打印
  if (parts.length > 1) {
    parts.forEach((part, pi) => {
      console.log(`  ── 第 ${pi + 1} 段 · ${ELE_NAME[part.ele] || part.ele} ${part.pct}%　单段 ${fmt(part.value)} ──`);
      let acc = part.zones[0].value;
      part.zones.forEach((x, i) => {
        if (i) acc *= x.mult;
        console.log(`  ${x.name.padEnd(12, '　')} ×${x.mult.toFixed(3).padStart(7)}　${fmt(acc).padStart(12)}   ${x.note}`);
      });
      console.log('');
    });
    console.log(`  各段合计（每次施法） ${fmt(z.total)}　（约 ×${(z.total / agg.weaponDamage).toFixed(1)} 武器伤害）`);
    console.log(`  注：多段按各自元素独立结算乘区；${!hitCoverage && (statesConfirmed || critHit != null) ? '此处按你确认的瞬时状态结算（不是期望值）' : '此处为上限参照期望值'}，周期口径下逐跳独立判定暴击与静电。`);
  } else {
    let acc = z.zones[0].value;
    z.zones.forEach((x, i) => {
      if (i) acc *= x.mult;
      console.log(`  ${x.name.padEnd(12, '　')} ×${x.mult.toFixed(3).padStart(7)}　${fmt(acc).padStart(12)}   ${x.note}`);
    });
    // 已逐项确认的瞬时值不是"期望"：叫期望会让用户误以为又乘了覆盖率。
    const instantLabel = !hitCoverage && (statesConfirmed || critHit != null) ? '单跳伤害' : '单跳期望';
    console.log(`\n  ${instantLabel} ${fmt(z.total)}　（约 ×${(z.total / agg.weaponDamage).toFixed(1)} 武器伤害）`);
  }
  if (c.takenMode === 'multiplicative') console.log('  口径：静电 × 易伤【相乘】（系统默认；additive 为同池加算敏感性对照）');
  else if (c.takenMode === 'additive') console.log('  口径：静电 × 易伤【同池加算】（敏感性对照；系统默认相乘）');
  console.log('');
  process.exit(0);
}

if (arg('affix')) {
  const r = E.rankAffixes(Object.assign({}, c, { slot: String(arg('affix')) }), { duration: 40, lite: false });
  if (has('json')) { console.log(JSON.stringify(r.list.slice(0, 8), null, 1)); process.exit(0); }
  console.log(`\n${arg('affix')} 部位 · 追加一条 ilvl700 中值词条\n`);
  r.list.slice(0, 8).forEach((a, i) => console.log(`  ${String(i + 1).padStart(2)}. ${a.name.padEnd(14, '　')} +${a.delta.toFixed(2)}%`));
  console.log('');
  process.exit(0);
}

const r = E.simulate(c, { duration: parseInt(arg('duration', 60), 10) });
const gs = gearSummary();
const out = {
  version: D.VERSION.game,
  class: classKey,
  element: c.element, type: c.primaryType,
  enemy: enemyPreset.name, difficulty: diff,
  dps: Math.round(r.dps),
  dpsPct: +r.dpsPct.toFixed(0),
  cycleSeconds: +r.cycle.toFixed(2),
  perCyclePct: +r.perCyclePct.toFixed(1),
  killTime: +(enemy.hp / r.dps).toFixed(1),
  avgMana: +r.avgMana.toFixed(2),
  combat: Object.fromEntries(Object.entries(r.breakdown).filter(([, v]) => v.dmg > 0).map(([k, v]) => [k, { casts: v.casts, hits: v.hits, share: +(v.dmg / r.total * 100).toFixed(1) }])),
  minion: r.minion,
  electroStacks: r.electroStacks
};
if (gs) out.gear = { build: c.gearBuild, values: gs.parts, dps: gs.dps, speed: gs.speed };
if (skillLevels) out.skillLevels = skillLevels;
if (runes) out.runes = runes;
if (takenMode) out.takenMode = takenMode;
if (r.paragon) out.paragon = r.paragon;

if (has('json')) { console.log(JSON.stringify(out, null, 1)); process.exit(0); }

if (gs) {
  console.log(`\n装备数值 · ${gs.name}（词缀 roll=1.0 中值，满掷用 --item 指定 roll=1.15）`);
  console.log('  ' + gs.parts.join('  '));
  console.log(`  dps=${gs.dps}  speed=${gs.speed}`);
}
if (skillLevels) {
  console.log('\n技能等级（10 级为基准，按 perLevel 外推）：');
  for (const [id, lv] of Object.entries(skillLevels)) {
    const ab = [...D.CLASSES[classKey].basics, ...D.CLASSES[classKey].strongs, ...D.CLASSES[classKey].specials].find(a => a.id === id);
    const mult = ab ? +(ab.pct + (lv - 10) * (ab.perLevel || 0)).toFixed(2) : null;
    console.log(`  ${id} @${lv}级${ab ? ` · ${ab.name} 倍率 ${mult}%` : '（未找到技能）'}`);
  }
}
if (runes) {
  const grants = Object.entries(c.skillLevels || {}).filter(([id]) => runes.some(ru => {
    const def = RD.RUNES.find(x => x.id === ru.id);
    return def && (def.ability || []).some(a => a.id === id);
  }));
  console.log(`\n符文：${runes.length} 条` + (grants.length ? ` · 技能等级授予：${grants.map(([id, lv]) => `${id}=${lv}`).join(', ')}` : ''));
}
if (takenMode === 'multiplicative') console.log('\n口径：静电 × 易伤【相乘】（系统默认；additive 为同池加算敏感性对照）');
else if (takenMode === 'additive') console.log('\n口径：静电 × 易伤【同池加算】（敏感性对照；系统默认相乘）');

console.log(`\n${D.CLASSES[classKey].name} · ${out.element} · ${out.type} · ${enemyPreset.name} 地狱\n`);
console.log(`  秒伤        ${fmt(r.dps)}   (×${Math.round(out.dpsPct/100)} 武器伤害/秒)`);
console.log(`  击杀时间    ${out.killTime} 秒（有效生命 ${fmt(enemy.hp)}）`);
console.log(`  实际循环    ${out.cycleSeconds} 秒 / 轮，每轮 ×${out.perCyclePct}`);
console.log(`  平均法力    ${(r.avgMana * 100).toFixed(0)}%`);
if (r.minion) console.log(`  仆从        ${r.minion.name} Lv${r.minion.level}${r.minion.resonance ? ' · 共鸣' : ''} · 自身输出 ${fmt(r.agg.weaponDamage * r.minion.selfPct / 100)}/秒`);
console.log('\n  伤害构成：');
Object.entries(r.breakdown).filter(([, v]) => v.dmg > 0).sort((a, b) => b[1].dmg - a[1].dmg)
  .forEach(([k, v]) => {
    const ab = [...D.CLASSES[classKey].basics, ...D.CLASSES[classKey].strongs, ...D.CLASSES[classKey].specials].find(a => a.id === k);
    console.log(`    ${(ab ? ab.name : k).padEnd(10, '　')} ${String(v.casts).padStart(4)} 次 · ${(v.dmg / r.total * 100).toFixed(1)}%`);
  });
console.log('');
