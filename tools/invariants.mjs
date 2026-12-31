/* ==========================================================================
   不变量体检（性质测试）
   --------------------------------------------------------------------------
   目的：抓「代码跑得通、数字算错了」这类 bug——它们不会让任何页面报错，
   也不会让 --check 失败，但会让用户拿着错数字做配装决策。

   与 test-brittle.mjs 的分工：
     - test-brittle：已知的乘法结构不能被改坏（脆裂/静电/易伤的口径）
     - 本文件     ：不需要知道答案也能验的性质（单调性、卸下必降、词条真实生效、
                    字段必须有人消费、存档规范化不许产生 NaN）
   新加词条/传奇/天赋时，先让这里全绿，再看具体数值。

   用法：node tools/invariants.mjs
   ========================================================================== */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', 'engine');
const ctx = { console };
vm.createContext(ctx);
vm.runInContext('var window = globalThis;', ctx);
for (const f of ['data.js', 'affix.js', 'runes.js', 'minion-data.js', 'engine.js', 'store.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const W = ctx.window, E = W.Engine, D = W.DESKRAWL_DATA, AF = W.AffixMath, S = W.Store;

const CLS = 'warrior';
const { gearBuild } = AF.buildFullGear(700, 'legendary', CLS, 'physical', 'strong', 1, () => 0.999); // 固定随机源：满孔、可复现
// 夹具基准：武器速度固定 1.0（用例集合按此基线校准；物品等级/掷骰/孔位仍走真实生成）
gearBuild.slots.find(s => s.key === 'weapon').base.speed = 1;
const c0 = D.CLASSES[CLS];
const base = () => ({
  classKey: CLS, element: 'physical', primaryType: 'strong',
  gear: Object.assign({}, E.BASE_GEAR), gearBuild: JSON.parse(JSON.stringify(gearBuild)),
  legendaries: [],
  skills: { basic: c0.basics[0].id, strong: c0.strongs[0].id, special1: c0.specials[0].id, special2: c0.specials[1].id },
  talents: {}, runes: [], runeSlots: [null, null, null, null, null, null], equippedSets: [], setId: null, setCount: 0,
  gems: {}, minionId: null, minionLevel: 10, minionGearBuild: null, minionSynergy: null,
  enemy: {
    hp: 14400000, armor: 0, mr: 0, count: 1, elite: true, distant: 0,
    healthyUptime: .2, injuredUptime: .2, slowedUptime: 0, immobilizedUptime: 0, critDR: 0
  },
  vulnUptime: .45, gcd: .45
});
const dps = extra => E.simulate(Object.assign(base(), extra || {}), { duration: 20 }).dps;

const P = [];
const ok = (name, cond, detail) => P.push({ name, pass: !!cond, detail: detail || '' });

/* ---------- 1. 单调性：每一类增伤都必须真的提高 DPS ---------- */
for (const [key, from, to] of [['cc', 0, 40], ['cd', 150, 400], ['main', 0, 900], ['all', 0, 120], ['as', 0, 40]]) {
  const a = dps({ gear: Object.assign({}, E.BASE_GEAR, { [key]: from }) });
  const b = dps({ gear: Object.assign({}, E.BASE_GEAR, { [key]: to }) });
  ok(`单调 ${key} ${from}→${to}`, b > a * 1.001, `${Math.round(a)} → ${Math.round(b)}`);
}
{
  // 元素伤只对同元素技能生效，所以用技能自己的元素来测
  const ele = c0.strongs[0].ele || 'physical';
  const mk = v => {
    const e = Object.assign({}, E.BASE_GEAR.eleBonus); e[ele] = v;
    return { element: ele, gear: Object.assign({}, E.BASE_GEAR, { eleBonus: e }) };
  };
  const a = dps(mk(0)), b = dps(mk(100));
  ok(`单调 ${ele} 伤 +100（技能元素）`, b > a * 1.1, `${Math.round(a)} → ${Math.round(b)}`);
}

/* ---------- 2. 卸下语义：卸下任一件都不许让 DPS 上升 ---------- */
{
  const d0 = dps({});
  const rises = [];
  let drops = 0;
  for (const it of gearBuild.slots) {
    if (it.slot === 11) continue;
    const gb2 = JSON.parse(JSON.stringify(gearBuild));
    gb2.slots.find(s => s.key === it.key).none = true;
    const d = dps({ gearBuild: gb2 });
    if (d > d0 + 1e-6) rises.push(`${it.key} ${Math.round(d0)}→${Math.round(d)}`);
    if (d < d0 - 1e-6) drops++;
  }
  ok('卸下任一件都不让 DPS 上升', rises.length === 0, rises.join(' / ') || '全部下降或持平');
  ok('卸下穿着件应当降', drops >= 10, drops + ' 件下降');
}

/* ---------- 2b. 传奇身份只由 Engine.deriveLegendaries 派生（A1 收口） ---------- */
{
  const slotDef = AF.SLOT_ORDER_FULL.find(d => String(d.name).replace(/\s*[①②]/g, '') === '头盔');
  const key = slotDef ? slotDef.key : 'helm';
  const L = (D.LEGENDARIES || []).find(x => x.slot === '头盔' && (!x.cls || x.cls.indexOf(CLS) >= 0));
  if (!L) ok('传奇身份派生：找到一件头盔传奇', false, '分类数据里没有可用的头盔传奇');
  else {
    const mk = (mut) => {
      const gb = JSON.parse(JSON.stringify(gearBuild));
      const sl = gb.slots.find(s => s.key === key);
      sl.leg = L.id;
      mut(sl, gb);
      return gb;
    };
    const withAffix = mk(() => {});
    ok('有词条的传奇身份生效', E.deriveLegendaries(withAffix, CLS).indexOf(L.id) >= 0, L.id);
    // A1 的口径：「有身份但没词条」不生效，并且必须报出原因（不许自动补词条）
    const bare = mk(sl => { sl.main = []; sl.secondary = []; });
    ok('无词条的传奇身份不生效', E.deriveLegendaries(bare, CLS).indexOf(L.id) < 0, '已按 D1-A 口径拦下');
    ok('无词条要能报出原因', E.gearIssues(bare, CLS).some(x => x.code === 'leg-without-affix' && x.leg === L.id), 'leg-without-affix');
    // 固定词条表稀有度（神圣）本来就不掷 4+1，main/secondary 天生为空，不能因此判缺词条
    const divine = mk(sl => { sl.rarity = 'divine'; sl.main = []; sl.secondary = []; });
    ok('神圣件不因空词条被判缺词条', E.gearIssues(divine, CLS).length === 0, '固定词条表豁免');
    ok('神圣件上的传奇身份仍生效', E.deriveLegendaries(divine, CLS).indexOf(L.id) >= 0, L.id);
    // 卸下件整槽冻结：身份/词条/宝石都不参与
    const off = mk(sl => { sl.none = true; });
    ok('卸下件的传奇身份不生效', E.deriveLegendaries(off, CLS).indexOf(L.id) < 0, 'none 短路');
  }
}

/* ---------- 3. 主词条必须真实生效 ---------- */
{
  const gb2 = JSON.parse(JSON.stringify(gearBuild));
  const helm = gb2.slots.find(s => s.key === 'helm');
  const stats = (helm.main || []).slice();
  const full = dps({ gearBuild: gb2 });
  const bad = [];
  for (let i = 0; i < stats.length; i++) {
    const t = JSON.parse(JSON.stringify(gb2));
    const h = t.slots.find(s => s.key === 'helm');
    const before = h.main[i];
    h.main.splice(i, 1);
    if (Array.isArray(h.mainRolls)) h.mainRolls.splice(i, 1);
    if (dps({ gearBuild: t }) > full + 1e-6) bad.push(`stat${before} 摘掉后反而涨了`);
  }
  ok('主词条摘掉不该让 DPS 上升', bad.length === 0, bad.join(' / ') || `${stats.length} 条都正常`);
}

/* ---------- 4. 护甲 / 魔抗 ---------- */
{
  const phys = { skills: { basic: 'w_val', strong: 'w_half', special1: 'w_hook', special2: 'w_earth' } };
  const a = dps(phys);
  const b = dps(Object.assign({}, phys, { enemy: Object.assign({}, base().enemy, { armor: 50 * 70 * 9 }) }));
  const c = dps(Object.assign({}, phys, { enemy: Object.assign({}, base().enemy, { mr: 50 * 70 * 9 }) }));
  ok('护甲 90% 减免（全物理组）', b < a * 0.2, `${Math.round(a)} → ${Math.round(b)}`);
  ok('魔抗对全物理组无效', Math.abs(c - a) < 1e-6, `${Math.round(a)} vs ${Math.round(c)}`);
}

/* ---------- 5. 多目标：单体不该被目标数放大 ---------- */
{
  const one = dps({});
  const three = dps({ enemy: Object.assign({}, base().enemy, { count: 3 }) });
  ok('单体技能 count=3 不放大', three <= one * 1.01, `${Math.round(one)} vs ${Math.round(three)}`);
}

/* ---------- 6. 传奇特效必须落到引擎真正读的字段 ---------- */
{
  // 荆棘增伤：旧版写 s.flags.thornsPct，消费点读 agg.thornsPct → 完全失效
  const LT = D.LEGENDARIES.find(x => x.fx && x.fx.thornsPct);
  if (LT) {
    const a = E.aggregate(Object.assign(base(), { legendaries: [LT.id] }));
    ok(`「${LT.name}」荆棘增伤进了 agg.thornsPct`, (a.thornsPct || 0) > 0, `thornsPct=${a.thornsPct}`);
  }
  // 护甲转荆棘：旧版只写系数，没人读
  const LA = D.LEGENDARIES.find(x => x.fx && x.fx.thornsFromArmor);
  if (LA) {
    const a = E.aggregate(Object.assign(base(), { legendaries: [LA.id] }));
    ok(`「${LA.name}」护甲计入荆棘`, (a.thorns || 0) > 500, `thorns=${a.thorns}`);
  }
  // 装备词条上的荆棘 / 闪避要并进计算字段，而不是只躺在展示桶
  {
    const gb2 = JSON.parse(JSON.stringify(gearBuild));
    const chest = gb2.slots.find(s => s.key === 'chest');
    chest.main = [0, 4, 39];
    chest.mainRolls = [];
    const a = E.aggregate(Object.assign(base(), { gearBuild: gb2 }));
    ok('装备荆棘词条计入 thorns', a.thorns > 500, `thorns=${a.thorns}`);
  }
}

/* ---------- 7. 条件特效：条件不成立必须整条失效 ---------- */
{
  const LV = D.LEGENDARIES.find(x => x.fx && x.fx.cond === 'healthy');
  if (LV) {
    const on = E.aggregate(Object.assign(base(), { legendaries: [LV.id] }));
    const off = E.aggregate(Object.assign(base(), {
      legendaries: [LV.id],
      enemy: Object.assign({}, base().enemy, { healthyUptime: 0 })
    }));
    ok(`「${LV.name}」条件不成立时收益归零`, on.all > 0 && off.all === 0, `on=${on.all} off=${off.all}`);
  }
  const LE = D.LEGENDARIES.find(x => x.fx && x.fx.cond === 'elite');
  if (LE) {
    const off = E.aggregate(Object.assign(base(), {
      legendaries: [LE.id],
      enemy: Object.assign({}, base().enemy, { elite: false })
    }));
    const k = Object.keys(LE.fx.dmg || {})[0];
    ok(`「${LE.name}」非精英时不生效`, !k || !(off[k] > 0), `${k}=${k ? off[k] : '-'}`);
  }
}

/* ---------- 8. 职业限定：别的职业的传奇不能生效 ---------- */
{
  const other = D.LEGENDARIES.find(L => L.cls && L.cls.indexOf('warrior') < 0 && L.fx && L.fx.dmg);
  if (other) {
    const k = Object.keys(other.fx.dmg)[0];
    const no = E.aggregate(base());
    const yes = E.aggregate(Object.assign(base(), { legendaries: [other.id] }));
    ok(`跨职业传奇「${other.name}」被拦住`, Math.abs((yes[k] || 0) - (no[k] || 0)) < 1e-6,
      `不带 ${no[k]} / 带了 ${yes[k]}`);
  }
}

/* ---------- 9. 奥术暴露：覆盖率加成要真的抬上去，且报告值==实际值 ---------- */
{
  const sc = D.CLASSES.sorcerer;
  const sor = {
    classKey: 'sorcerer', element: 'lightning', primaryType: 'strong',
    skills: { basic: sc.basics[0].id, strong: sc.strongs[0].id, special1: sc.specials[0].id, special2: '' }
  };
  const m0 = E.simulate(Object.assign(base(), sor, { talents: {} }), { duration: 20 });
  const m1 = E.simulate(Object.assign(base(), sor, { talents: { exposure: 1 } }), { duration: 20 });
  ok('奥术暴露提高易伤覆盖率', m1.vulnUptimeModel > m0.vulnUptimeModel + 0.3,
    `${m0.vulnUptimeModel.toFixed(2)} → ${m1.vulnUptimeModel.toFixed(2)}`);
  ok('奥术暴露同时提高 DPS', m1.dps > m0.dps, `${Math.round(m0.dps)} → ${Math.round(m1.dps)}`);
}

/* ---------- 10. 单发表 == 单跳乘区（两条展示路径不许各算一套） ---------- */
{
  const cfg = base();
  const t = E.perHitTable(cfg).find(x => x.id === cfg.skills.strong);
  const r = E.simulate(cfg, { duration: 20 });
  const same = t && r.zones
    ? Math.abs(t.pct - (r.zones.parts[0].value / r.agg.weaponDamage) * 100) < 1e-6
    : false;
  ok('perHitTable 单发 == simulate 单跳', same,
    t && r.zones ? `${t.pct.toFixed(2)} vs ${((r.zones.parts[0].value / r.agg.weaponDamage) * 100).toFixed(2)}` : '缺数据');
}

/* ---------- 11. 存档规范化：部分字段不许产生 NaN ---------- */
{
  const n = S.normalize({ gear: { vsBonus: { elite: 20 } } });
  const bad = Object.entries(n.gear.vsBonus).filter(([, v]) => typeof v !== 'number' || !isFinite(v));
  ok('normalize 部分 vsBonus 不产生 NaN', bad.length === 0, JSON.stringify(bad));
  const n2 = S.normalize({});
  const bad2 = Object.entries(n2.gear.vsBonus).filter(([, v]) => typeof v !== 'number' || !isFinite(v));
  ok('normalize 空存档 vsBonus 完整', bad2.length === 0, JSON.stringify(Object.keys(n2.gear.vsBonus)));
}

/* ---------- 12. 纯函数：simulate 不许改调用方 cfg ---------- */
{
  const cfg = base();
  const before = JSON.stringify(cfg);
  E.simulate(cfg, { duration: 20 });
  E.simulate(cfg, { duration: 20 });
  ok('simulate 不改调用方 cfg', JSON.stringify(cfg) === before, '');
}

/* ---------- 13. 符文：等级递增 / 数据键必须是引擎认识的字段 ---------- */
{
  const rd = W.RuneData.RUNES.find(r => r.cls === 1 && r.stat && Object.keys(r.stat).length);
  if (rd) {
    const mk = lv => ({
      runeSlots: [{ id: rd.id, level: lv }, null, null, null, null, null],
      runes: [{ id: rd.id, level: lv }], equippedSets: []
    });
    const a = dps(mk(1)), b = dps(mk(6));
    ok(`符文「${rd.name}」L1→L6 不下降`, b >= a, `${Math.round(a)} → ${Math.round(b)}`);
  }
  // statNN 这类机器键说明生成器漏映射（旧版 stat22 实为闪避，界面上直接写 stat22）
  const machine = [];
  W.RuneData.RUNES.forEach(r => Object.keys(r.stat || {}).forEach(k => {
    if (/^stat\d+$/.test(k)) machine.push(r.id + ':' + k);
  }));
  ok('符文没有 statNN 机器键', machine.length === 0, machine.slice(0, 4).join(' '));
}

/* ---------- 14. 宝石：只对同元素生效 ---------- */
{
  const ele = c0.strongs[0].ele || 'physical';
  const fam = { physical: 'diamond', fire: 'ruby', cold: 'sapphire', lightning: 'topaz', poison: 'emerald', arcane: 'amethyst' }[ele];
  const FAM = { physical: 'diamond', fire: 'ruby', cold: 'sapphire', lightning: 'topaz', poison: 'emerald', arcane: 'amethyst' };
  // 只用"四个技能都不吃"的元素做反面，才能说明宝石是按元素结算的
  const used = new Set([c0.basics[0], c0.strongs[0], c0.specials[0], c0.specials[1]].map(a => a && a.ele).filter(Boolean));
  const foreign = Object.keys(FAM).find(k => k !== ele && !used.has(k)) || (ele === 'fire' ? 'cold' : 'fire');
  const none = dps({});
  const good = dps({ gems: { 1: [{ fam, lv: 7 }] } });
  const bad = dps({ gems: { 1: [{ fam: FAM[foreign], lv: 7 }] } });
  ok(`武器槽 ${ele} 宝石生效`, good > none * 1.02, `${Math.round(none)} → ${Math.round(good)}`);
  ok(`无关元素(${foreign})宝石不加成`, Math.abs(bad - none) < 1, `${Math.round(none)} → ${Math.round(bad)}`);
}

/* ---------- 15. 主词条（部位自带）：速度不参与单跳，DPS 是派生值 ---------- */
{
  const withBase = base => {
    const gb2 = JSON.parse(JSON.stringify(gearBuild));
    gb2.slots.find(s => s.key === 'weapon').base = base;
    return gb2;
  };
  const one = gb => {
    const cfg = Object.assign(base(), { gearBuild: gb });
    const agg = E.aggregate(cfg);
    const ctx2 = { elite: true, armor: 0, mr: 0, enemyLevel: 70, critDR: 0, vulnUptime: .45, count: 1 };
    ctx2._state = E.makeStateView(ctx2, { mode: 'coverage' });
    const ab = { id: 'w_half', name: '半月斩', ele: 'physical', pct: 200, type: 'strong' };
    return { perHit: E.hitZones(agg, ab, ctx2).perHit, dps: E.simulate(cfg, { duration: 20 }).dps, wd: agg.weaponDamage, spd: agg.gear.speed, panelDps: agg.gear.dps };
  };
  const a = one(withBase(null));
  const b = one(withBase({ speed: 2 }));
  const c = one(withBase({ damage: 300 }));
  ok('只改武器速度：单跳不变', Math.abs(b.perHit - a.perHit) < 1e-6, `${Math.round(a.perHit)} vs ${Math.round(b.perHit)}`);
  ok('只改武器速度：DPS 上升', b.dps > a.dps * 1.2, `${Math.round(a.dps)} → ${Math.round(b.dps)}`);
  ok('只改武器速度：伤害不被 DPS 反推', Math.abs(b.wd - a.wd) < 1e-6, `wd ${a.wd} → ${b.wd}`);
  ok('改武器伤害：单跳按比例上升', Math.abs(c.perHit / a.perHit - 300 / a.wd) < 0.02, `${Math.round(a.perHit)} → ${Math.round(c.perHit)}`);
  // 只验模型自洽，不验真源：DPS = 伤害×速度 本身是待实测假设（SKILL.md 未决项）
  ok('模型自洽：面板 DPS = 伤害 × 速度', Math.abs(c.panelDps - c.wd * c.spd) < 1e-6, `${c.panelDps}`);

  // 防具护甲：进展示桶，并被"护甲转荆棘"读到
  const gb2 = JSON.parse(JSON.stringify(gearBuild));
  gb2.slots.find(s => s.key === 'chest').base = { armor: 700 };
  const withArmor = E.aggregate(Object.assign(base(), { gearBuild: gb2, legendaries: ['shellspike'] }));
  const noArmor = E.aggregate(Object.assign(base(), { legendaries: ['shellspike'] }));
  ok('防具主词条护甲进聚合', withArmor.gear.other['护甲'] > noArmor.gear.other['护甲'], `${noArmor.gear.other['护甲']} → ${withArmor.gear.other['护甲']}`);
  ok('护甲主词条喂给荆棘', withArmor.thorns > noArmor.thorns, `${noArmor.thorns} → ${withArmor.thorns}`);

  // 存档往返
  const n = S.normalize({ gearBuild: gb2 });
  const kept = n.gearBuild.slots.find(s => s.key === 'chest').base;
  ok('存档保留主词条', kept && kept.armor === 700, JSON.stringify(kept));

  // 神圣件固定表自带护甲（8:840），buildGear 不读它的 base（填了也不许双计）
  const gb3 = JSON.parse(JSON.stringify(gearBuild));
  const helm = gb3.slots.find(s => s.key === 'helm') || gb3.slots[0];
  helm.rarity = 'divine'; helm.divineId = 'GloriousGladiatorHelmet'; delete helm.blackMist; delete helm.ancient;
  const withDiv = E.aggregate(Object.assign(base(), { gearBuild: (() => { const g = JSON.parse(JSON.stringify(gb3)); g.slots.find(s => s.key === helm.key).base = { armor: 9999 }; return g; })() }));
  const noDiv = E.aggregate(Object.assign(base(), { gearBuild: gb3 }));
  ok('神圣件不读 base 主词条（不双计）', (withDiv.gear.other['护甲'] || 0) === (noDiv.gear.other['护甲'] || 0), `${noDiv.gear.other['护甲'] || 0} vs ${withDiv.gear.other['护甲'] || 0}`);

  // 伤害填 0 是脏数据不是「伤害真的是 0」：必须走面板兜底，绝不让 DPS 归零
  const gb4 = JSON.parse(JSON.stringify(gearBuild));
  gb4.slots.find(s => s.key === 'weapon').base = { damage: 0, speed: 1.0 };
  const zeroed = E.aggregate(Object.assign(base(), { gearBuild: gb4 }));
  ok('武器伤害 0 视为未填（DPS 不归零）', zeroed.gear.dps > 0, `dps ${zeroed.gear.dps}, wd ${zeroed.weaponDamage}`);

  // 求解缓存 key 必须覆盖所有影响 DPS 的输入：符文/套装/宝石漏码会命中过时结果
  const skBase = Object.assign(base(), { runeSlots: [null,null,null,null,null,null], equippedSets: {}, gems: {} });
  const sk0 = S.solveKey(skBase, 'quick');
  ok('solveKey 覆盖符文六槽', sk0 !== S.solveKey(Object.assign({}, skBase, { runeSlots: [{id:'r1',level:6},null,null,null,null,null] }), 'quick'));
  ok('solveKey 覆盖符文套装', sk0 !== S.solveKey(Object.assign({}, skBase, { equippedSets: { whirlwind: 4 } }), 'quick'));
  ok('solveKey 覆盖宝石', sk0 !== S.solveKey(Object.assign({}, skBase, { gems: { 1: [{fam:'fire',lv:6}] } }), 'quick'));

  // 单跳暴击 0/1 必须由用户确认，且乘区名不能叫"暴击期望"（否则用户误以为又乘了覆盖率）
  const hitCtx = ch => {
    const ctx = { armor: 0, mr: 0, enemyLevel: 70, critDR: 0, count: 1, electroStacks: 0 };
    ctx._state = E.makeStateView(ctx, { mode: 'instant', confirmed: true,
      states: { vulnerable: 1, elite: 1, critHit: ch } });
    return ctx;
  };
  const abHit = { id: 'w_half', name: '半月斩', ele: 'fire', pct: 213, type: 'strong' };
  const cfgHit = base();
  const aggHit = E.aggregate(cfgHit);
  const zExp = E.hitZones(aggHit, abHit, hitCtx(null));
  const zYes = E.hitZones(aggHit, abHit, hitCtx(1));
  const zNo = E.hitZones(aggHit, abHit, hitCtx(0));
  const critZone = z => (z.parts && z.parts.length ? z.parts[0].zones : z.zones).find(x => x.id === 'crit');
  ok('未确认暴击=期望，乘区名为暴击期望', critZone(zExp).name === '暴击期望');
  ok('确认暴击=这一发暴击，不叫期望', critZone(zYes).name === '这一发暴击' && critZone(zYes).mult > 1);
  ok('确认未暴击=这一发未暴击，乘区恒 1', critZone(zNo).name === '这一发未暴击' && Math.abs(critZone(zNo).mult - 1) < 1e-9);
  ok('暴击 1/0  strictly 夹住期望', zNo.total < zExp.total && zExp.total < zYes.total,
    `${Math.round(zNo.total)} < ${Math.round(zExp.total)} < ${Math.round(zYes.total)}`);

  // 多目标语义（SKILL.md 红线）：spread 分布型总伤不随目标数放大；普通 AOE 每目标各吃满。
  // 混为一谈会让 s_storm 在 count=3 时双计数（历史 baseline 曾出现 -50%/-66% diff）。
  const singleSkillDps = (cls, skillId, count) => {
    const c = base();
    c.classKey = cls; c.element = 'lightning'; c.primaryType = 'strong';
    // 把被测技能放进它真实的槽位，其余槽留空；否则技能组非法 → DPS=0
    c.skills = { basic: '', strong: '', special1: '', special2: '' };
    for (const t of ['basics', 'strongs', 'specials']) {
      if ((D.CLASSES[cls][t] || []).some(a => a.id === skillId)) { c.skills[t === 'basics' ? 'basic' : t === 'strongs' ? 'strong' : 'special1'] = skillId; break; }
    }
    c.enemy = Object.assign({}, c.enemy, { count, hp: 1e9 });
    return E.simulate(c, { duration: 20, lite: true }).dps;
  };
  const storm1 = singleSkillDps('sorcerer', 's_storm', 1);
  const storm3 = singleSkillDps('sorcerer', 's_storm', 3);
  ok('分布型 s_storm 总伤不随目标数放大', Math.abs(storm3 / storm1 - 1) < 0.02, `${Math.round(storm1)} vs ${Math.round(storm3)}`);
  const aoe1 = singleSkillDps('warrior', 'w_half', 1);
  const aoe3 = singleSkillDps('warrior', 'w_half', 3);
  ok('普通 AOE w_half 随目标数放大', aoe3 > aoe1 * 2, `${Math.round(aoe1)} → ${Math.round(aoe3)}`);

  // 损坏/残缺存档必须被拒绝，不能当成空配置覆盖用户当前构筑
  ok('缺 snapshot 的残片被拒绝', S.parseFile(JSON.stringify({app:'deskrawl-damage-lab'})).ok === false);
  ok('显式空 snapshot 仍可接受（用户清空配置）', S.parseFile(JSON.stringify({app:'deskrawl-damage-lab',snapshot:{}})).ok === true);
  ok('导出→导入往返不丢字段', (() => {
    const snap = S.normalize(base());
    const payload = JSON.stringify({app:'deskrawl-damage-lab',schema:2,snapshot:snap});
    const back = S.parseFile(payload);
    return back.ok && Object.keys(snap).filter(k => !k.startsWith('_'))
      .every(k => JSON.stringify(snap[k]) === JSON.stringify(back.snap[k]));
  })());

  // 符文套装累积触发（符文页 UI 承诺「触发 2/4 件」= 所有 t<=n 档位生效）：
  // 装 4 枚风暴之眼时必须同时拿到 2 件档 +50% 物理伤与 4 件档 flag，
  // 不能因为 4 件档本身没有 dmg 就让 2 件档凭空消失（曾导致 physical 50→30 倒退）。
  const runeAgg = n => {
    const c = base();
    c.classKey = 'warrior'; c.element = 'physical'; c.primaryType = 'strong';
    c.equippedSets = [{ setId: 'WarriorSetRune2', count: n }];
    return E.aggregate(c);
  };
  const r2 = runeAgg(2), r4 = runeAgg(4), r6 = runeAgg(6);
  ok('符文套装 2 件档生效（物理伤 +50）', (r2.physical || 0) >= 50);
  ok('4 件时保留 2 件档（不倒退）', (r4.physical || 0) >= (r2.physical || 0));
  ok('6 件时保留 2/4 档', (r6.physical || 0) >= (r4.physical || 0) && !!(r6.flags && r6.flags.set_set_whirlwind_faster));

  // 上限唯一真源：引擎钳制值必须来自 MECHANICS.caps，UI 才能读同一份数据（避免显示 95/按 85 算）
  const caps = (D.MECHANICS || {}).caps || {};
  ok('caps 含全部 5 个上限键', ['cc','cdr','dr','costRed','dodge'].every(k => typeof caps[k] === 'number'),
    JSON.stringify(caps));
  const capped = E.aggregate(Object.assign(base(), {
    gear: Object.assign({}, E.BASE_GEAR, { cc: 999, costRed: 999, cdr: 999 })
  }));
  ok('引擎按 caps 钳制 cc/costRed/cdr', capped.cc === caps.cc && capped.costRed === caps.costRed && capped.cdr === caps.cdr,
    `cc=${capped.cc} cost=${capped.costRed} cdr=${capped.cdr}`);

  // 求解缓存 sig 必须对「UI 原始 gearBuild」与「normalize 后 gearBuild」稳定，
  // 否则求解结果写完缓存、刷新后 sig 漂移永不命中（用户被迫重跑 5~42 秒）。
  const rawGb = JSON.parse(JSON.stringify(gearBuild));
  const normGb = S.normalize({ gearBuild: rawGb }).gearBuild;
  const cRaw = Object.assign(base(), { gearBuild: rawGb });
  const cNorm = Object.assign(base(), { gearBuild: normGb });
  ok('solveKey 对 normalize 前后 gearBuild 稳定', S.solveKey(cRaw, 'quick') === S.solveKey(cNorm, 'quick'));
  const t1 = Object.assign({}, cRaw, { runeSlots: [{id:'WarriorSetRune2_1',level:1},null,null,null,null,null] });
  ok('solveKey 仍能区分符文变化', S.solveKey(t1, 'quick') !== S.solveKey(cRaw, 'quick'));
}

/* ---------- 6. DoT 口径：不吃暴击、62 与元素同池加算、层数与真源一致 ----------
   1.0.5 真源：Bleeding/Burn/HunterPoison 的 CanCrit 全是 false，tick 公式是
   base × (Final(62) + 元素乘区)，62 与元素/全伤**加算**而不是再乘一层。
   这两条都极易被"顺手加个暴击""顺手改成相乘"破坏，且破坏后界面不报错。 */
{
  const mkDot = over => Object.assign(base(), {
    skills: { basic: 'w_blood', strong: c0.strongs[0].id, special1: '', special2: '' }
  }, over || {});
  const dA = E.simulate(mkDot({ gear: Object.assign({}, E.BASE_GEAR, { cd: 150 }) }), { duration: 20 });
  const dB = E.simulate(mkDot({ gear: Object.assign({}, E.BASE_GEAR, { cd: 500 }) }), { duration: 20 });
  ok('不暴击的 DoT 不吃暴伤', Math.abs(dA.dotDmg - dB.dotDmg) < 1e-6 && dB.dotDmg > 0,
    `cd150=${Math.round(dA.dotDmg)} cd500=${Math.round(dB.dotDmg)}`);

  // 同池加算要用「没有装备词条污染」的面板来测：base() 带 700 装传奇词条，
  // 全伤/持续伤本来就非零，再各加 100 只会得到 1.4 倍，看不出加算还是相乘。
  const mkPlain = over => Object.assign(mkDot(), {
    gearBuild: null, gear: Object.assign({}, E.BASE_GEAR), legendaries: []
  }, over || {});
  const z = E.simulate(mkPlain(), { duration: 20 }).dotDmg;
  const t = E.simulate(mkPlain({ gear: Object.assign({}, E.BASE_GEAR, { all: 100, dot: 100 }) }), { duration: 20 }).dotDmg;
  const ratio = t / z;
  ok('DoT 的 62 与元素/全伤同池加算', ratio > 2.9 && ratio < 3.1,
    `倍数 ${ratio.toFixed(3)}（若相乘会得 4.000）`);

  const dotOf = id => {
    for (const k of ['warrior', 'sorcerer', 'hunter', 'monk']) {
      const cl = D.CLASSES[k];
      for (const grp of ['basics', 'strongs', 'specials']) for (const ab of (cl[grp] || [])) if (ab.id === id) return ab.dot;
    }
    return null;
  };
  const want = {
    w_blood: [250, 5, 1], w_rend: [250, 5, 1],
    h_poison: [300, 6, 1], h_venom: [300, 6, 2], h_trap: [300, 6, 3],
    s_breath: [240, 4, 1], s_meteor: [240, 4, 1]
  };
  const bad = [];
  for (const id in want) {
    const d = dotOf(id), [pct, dur, st] = want[id];
    if (!d || d.pct !== pct || d.dur !== dur || (d.stacks || 1) !== st || d.canCrit !== false) bad.push(id + '=' + JSON.stringify(d));
  }
  ok('DoT 数值与 1.0.5 真源一致（含 Stacks / canCrit）', bad.length === 0, bad.join(' '));
}

/* ---------- 药水 / 附魔（1.2.0 真源 CONSUMABLES） ----------
   四条性质：
   1. 威能只加强力攻击池，普攻技能的自有类型池不能被带动；
   2. 槽位错放（把战斗位 id 塞进辅助位）必须被忽略，不能白拿；
   3. 未知 id / 空串不得影响任何数值；
   4. aggregate 不得写回入参（求解器反复打分的前提）。 */
{
  const aggOf = b => E.aggregate(Object.assign(base(), { buffs: b }));
  const none = aggOf({ combat: '', util: '' });

  const might = aggOf({ combat: 'ench_might' });
  ok('附魔·威能只加强力攻击池', might.strong === none.strong + 80 && might.basic === none.basic && might.special === none.special,
    `strong ${none.strong}→${might.strong} basic ${none.basic}→${might.basic}`);

  const hunt = aggOf({ combat: 'ench_hunt' });
  ok('附魔·狩猎只加对精英', hunt.vs.elite === none.vs.elite + 70 && hunt.strong === none.strong,
    `vsElite ${none.vs.elite}→${hunt.vs.elite}`);

  const crit = aggOf({ combat: 'pot_crit2' });
  ok('药剂·暴击率进 cc 且不溢出其它池', crit.cc === none.cc + 10 && crit.as === none.as,
    `cc ${none.cc}→${crit.cc}`);

  const wrongSlot = aggOf({ util: 'ench_might', combat: '' });
  ok('槽位错放的增益被忽略', wrongSlot.strong === none.strong, `strong ${wrongSlot.strong}（应为 ${none.strong}）`);

  const bogus = aggOf({ combat: 'no_such_id', util: '' });
  ok('未知增益 id 不影响数值', bogus.strong === none.strong && bogus.cc === none.cc && bogus.vs.elite === none.vs.elite);

  const probe = Object.assign(base(), { buffs: { combat: 'ench_hunt', util: 'pot_cdr' } });
  const before = JSON.stringify(probe.buffs);
  E.aggregate(probe);
  ok('aggregate 不写回 cfg.buffs', JSON.stringify(probe.buffs) === before);

  const noBuffs = E.aggregate(base());
  ok('不带 buffs 字段与两头皆空等价', noBuffs.strong === none.strong && noBuffs.vs.elite === none.vs.elite);
}

/* ---------- 16. 单跳口径（singleShot）：覆盖率隔离 / 暴击 0-1 / 状态 0-1 / 两条路径同源 ----------
   用户 2026-11-30 红线：单跳只取命中瞬间的 0/1，禁止摊任何覆盖率；状态由调用方逐项确认，
   缺省全开只是「上限参照」。这一组不验具体数值，只验单跳这条路径没有把周期口径的字段读进来。 */
{
  const sid = c0.strongs[0].id;
  const relErr = (a, b) => Math.abs(a - b) / Math.max(1, Math.abs(a));

  /* 16.1 覆盖率字段改成 0/1，singleShot 必须逐位不变（红线的直接守门人） */
  {
    const ref = E.singleShot(base(), sid);
    const bad = [];
    const variants = [
      ['vulnUptime=0', c => { c.vulnUptime = 0; }],
      ['vulnUptime=1', c => { c.vulnUptime = 1; }],
      ['healthyUptime=0', c => { c.enemy.healthyUptime = 0; }],
      ['healthyUptime=1', c => { c.enemy.healthyUptime = 1; }],
      ['slowedUptime=0', c => { c.enemy.slowedUptime = 0; }],
      ['slowedUptime=1', c => { c.enemy.slowedUptime = 1; }],
      ['injuredUptime=0', c => { c.enemy.injuredUptime = 0; }],
      ['injuredUptime=1', c => { c.enemy.injuredUptime = 1; }],
      ['immobilizedUptime=1', c => { c.enemy.immobilizedUptime = 1; }]
    ];
    for (const [label, mut] of variants) {
      const c = base(); mut(c);
      const s = E.singleShot(c, sid);
      const same = relErr(ref.hz.total, s.hz.total) <= 1e-9
        && relErr(ref.hz.perHit, s.hz.perHit) <= 1e-9
        && ref.hz.hits === s.hz.hits
        && ref.untouched === s.untouched
        && ref.critHit === s.critHit
        && ref.statesOn.join(',') === s.statesOn.join(',');
      if (!same) bad.push(`${label}: ${Math.round(ref.hz.total)} → ${Math.round(s.hz.total)}`);
    }
    ok('单跳不吃覆盖率（覆盖率字段 0/1 改不动 total）', bad.length === 0,
      bad.join(' / ') || `${variants.length} 种改法逐位不变`);
  }

  /* 16.2 条件传奇必须按「这一发」判定，不许从覆盖率通道漏进来。
     曾经的 bug：aggregate() 的 legendCondMiss 用 cfg.enemy.healthyUptime 判定「生命高于 80%」类传奇，
     于是单跳也被平均覆盖率打折，opts.states 里 healthy=1 一票否决救不回来（=两条口径混用）。
     现在 _singlePrepare 在 aggregate 之前把 uptime 全部对齐成 0/1，所以：
       · states.healthy=1 时，cfg 里覆盖率是 0.2 还是 0 都不该影响这一发的数字；
       · states.healthy=0 时，条件收益必须整条消失。 */
  {
    const LV = D.LEGENDARIES.find(x => x.fx && x.fx.cond === 'healthy');
    if (LV) {
      const cA = base(); cA.legendaries = [LV.id];
      const cB = JSON.parse(JSON.stringify(cA)); cB.enemy.healthyUptime = 0;
      const a = E.singleShot(cA, sid, { states: { healthy: 1 } });
      const b = E.singleShot(cB, sid, { states: { healthy: 1 } });
      const relErr = Math.abs(a.hz.total - b.hz.total) / Math.max(1, a.hz.total);
      ok(`「${LV.name}」不吃覆盖率：单跳只看这一发`, relErr <= 1e-9,
        `healthyUptime .2→0：${Math.round(a.hz.total)} → ${Math.round(b.hz.total)}（${(relErr * 100).toFixed(1)}%）`);

      const off = E.singleShot(cA, sid, { states: { healthy: 0 } });
      ok(`「${LV.name}」状态关掉时整条失效`,
        off.hz.total < a.hz.total - 1e-6,
        `healthy 1→0：${Math.round(a.hz.total)} → ${Math.round(off.hz.total)}`);
    }
  }

  /* 16.3 暴击三态：1 > 期望 > 0 > 0 */
  {
    const yes = E.singleShot(base(), sid, { critHit: 1 });
    const no = E.singleShot(base(), sid, { critHit: 0 });
    const exp = E.singleShot(base(), sid);
    ok('暴击三态单调：暴击 > 期望 > 不暴击 > 0',
      no.hz.total > 0 && exp.hz.total > no.hz.total && yes.hz.total > exp.hz.total,
      `${Math.round(no.hz.total)} < ${Math.round(exp.hz.total)} < ${Math.round(yes.hz.total)}`);
  }

  /* 16.4 这个「更疼」的量必须就是乘区面板里 crit 那一格的倍率，不能另算一套 */
  {
    const yes = E.singleShot(base(), sid, { critHit: 1 });
    const no = E.singleShot(base(), sid, { critHit: 0 });
    const critMult = s => {
      const list = (s.hz.parts && s.hz.parts[0] && s.hz.parts[0].zones) || s.hz.zones || [];
      const z = list.find(x => x.id === 'crit');
      return z ? z.mult : NaN;
    };
    const rt = s => (s.hz.rawTotal != null ? s.hz.rawTotal : s.hz.total);
    const ratio = rt(yes) / rt(no);
    const cm = critMult(yes) / critMult(no);
    ok('暴击倍率 == 乘区面板 crit 倍率', cm > 1 && Math.abs(ratio / cm - 1) <= 1e-9,
      `total ×${ratio.toFixed(4)} / 乘区 ×${cm.toFixed(4)}`);
  }

  /* 16.5 状态 1→0 只能不变或变小。base 装备没有条件伤词条，先给状态挂 vs 加成，
     才能证明状态通道真的被消费（否则关不关都是 0 差，测了等于没测）。 */
  {
    const withVs = () => Object.assign(base(), {
      gear: Object.assign({}, E.BASE_GEAR, { vsBonus: { vulnerable: 50, healthy: 40, elite: 30 } })
    });
    const bad = [], detail = [];
    for (const st of ['vulnerable', 'healthy', 'elite']) {
      const on = E.singleShot(withVs(), sid, { states: { [st]: 1 } });
      const off = E.singleShot(withVs(), sid, { states: { [st]: 0 } });
      detail.push(`${st} ${Math.round(on.hz.total)}→${Math.round(off.hz.total)}`);
      if (!(off.hz.total < on.hz.total) || off.untouched !== false) bad.push(st);
    }
    ok('状态 1→0 只能变小（vulnerable/healthy/elite）', bad.length === 0,
      bad.length ? `未下降: ${bad.join(',')}` : detail.join(' / '));
  }

  /* 16.6 / 16.7 只读入参：求解器要反复打分，写回会让数值一路往上飘（禁区 6） */
  {
    const c = base();
    const before = JSON.stringify(c);
    E.singleShot(c, sid, { states: { elite: 0, vulnerable: 0 }, critHit: 0, stacks: 4 });
    E.singleShot(c, sid);
    ok('singleShot 不写回入参', JSON.stringify(c) === before,
      JSON.stringify(c) === before ? '' : 'cfg 被改写');
  }
  {
    const c = base();
    const before = JSON.stringify(c);
    E.singleShotAll(c, { states: { healthy: 0 }, critHit: 1, stacks: 2 });
    ok('singleShotAll 不写回入参', JSON.stringify(c) === before,
      JSON.stringify(c) === before ? '' : 'cfg 被改写');
  }

  /* 16.8 untouched 只在「状态全开 + 未判暴击」时为 true */
  {
    const on = E.singleShot(base(), sid).untouched;
    const empty = E.singleShot(base(), sid, { states: {} }).untouched;
    const allOne = E.singleShot(base(), sid, { states: { elite: 1, vulnerable: 1 } }).untouched;
    const c0flag = E.singleShot(base(), sid, { critHit: 0 }).untouched;
    const c1flag = E.singleShot(base(), sid, { critHit: 1 }).untouched;
    const oneOff = E.singleShot(base(), sid, { states: { elite: 0 } }).untouched;
    ok('untouched 只在状态全开且未判暴击时为 true',
      on === true && empty === true && allOne === true
      && c0flag === false && c1flag === false && oneOff === false,
      `缺省=${on} states:{} =${empty} 关elite=${oneOff} critHit0=${c0flag} critHit1=${c1flag}`);
  }

  /* 16.9 批量表不许另算一套：每行 total/hits/perHit 必须等于同参数单独 singleShot */
  {
    const bad = [];
    const optionSets = [
      ['缺省', undefined],
      ['暴击', { critHit: 1 }],
      ['未暴击', { critHit: 0 }],
      ['部分状态+层数', { states: { elite: 0, vulnerable: 1, healthy: 0 }, stacks: 2 }]
    ];
    let rowCount = 0;
    for (const [label, opts] of optionSets) {
      const all = E.singleShotAll(base(), opts);
      if (!all.rows.length) { bad.push(label + ': 空表'); continue; }
      for (const row of all.rows) {
        rowCount++;
        const one = E.singleShot(base(), row.id, opts);
        if (relErr(row.total, one.hz.total) > 1e-9
          || relErr(row.perHit, one.hz.perHit) > 1e-9
          || row.hits !== one.hz.hits) {
          bad.push(`${label}/${row.id} ${Math.round(row.total)} vs ${Math.round(one.hz.total)}`);
        }
      }
    }
    ok('全技能表的每行 == 单独 singleShot（不许另算一套）', bad.length === 0,
      bad.slice(0, 3).join(' / ') || `${optionSets.length} 组口径 × 每职业技能，共 ${rowCount} 行一致`);
  }

  /* 16.10 技能清单完备：四职业各 14 条、id 唯一、每个 id 都能算出有限结果 */
  {
    const bad = [];
    for (const cls of ['warrior', 'sorcerer', 'hunter', 'monk']) {
      const list = E.skillList(cls);
      const ids = list.map(x => x.id);
      if (list.length !== 14) bad.push(`${cls} 条数 ${list.length}`);
      if (new Set(ids).size !== ids.length) bad.push(`${cls} id 重复`);
      const c = D.CLASSES[cls];
      const cfg = Object.assign(base(), {
        classKey: cls,
        element: (c.strongs[0] && c.strongs[0].ele) || 'physical',
        primaryType: (c.strongs[0] && c.strongs[0].type) || 'strong',
        skills: { basic: c.basics[0].id, strong: c.strongs[0].id, special1: c.specials[0].id, special2: c.specials[1].id }
      });
      for (const it of list) {
        try {
          const s = E.singleShot(cfg, it.id);
          if (!isFinite(s.hz.total) || s.hz.total < 0) bad.push(`${cls}/${it.id} 结果非有限`);
        } catch (e) {
          bad.push(`${cls}/${it.id} 抛错: ${e.message}`);
        }
      }
      if (E.singleShotAll(cfg).rows.length !== list.length) bad.push(`${cls} 批量表行数 != 清单`);
    }
    ok('技能清单完备（四职业各 14 条、id 唯一、全部可算）', bad.length === 0,
      bad.join(' / ') || 'warrior/sorcerer/hunter/monk 各 14');
  }

  /* 16.11 单跳动态量直接代入（用户 2026-12-30 口径）：蓝量充盈 / 清算层数 / 脆裂层数 /
     光环 / 奥术动能 / 战饮。单发只接受调用方给的具体值（不做推算、不乘覆盖率），
     且必须落进与周期口径相同的乘区池 / 走同一套传奇与天赋数据。 */
  {
    const zoneOf = (s, id) => {
      const list = (s.hz.parts && s.hz.parts[0] && s.hz.parts[0].zones) || s.hz.zones || [];
      const z = list.find(x => x.id === id);
      return z ? z.mult : NaN;
    };
    // 蓝量充盈：充能指环 bpz += 50% × fill（0–1），与类型伤同括号（bpy），不是全伤池（S29 修订）
    {
      const c = Object.assign(base(), { legendaries: ['charged'] });
      const f0 = E.singleShot(c, sid, { critHit: 0, manaFill: 0 });
      const f5 = E.singleShot(c, sid, { critHit: 0, manaFill: 0.5 });
      const f1 = E.singleShot(c, sid, { critHit: 0, manaFill: 1 });
      ok('单发动态输入·蓝量：充能指环 fill 0 < 0.5 < 1，type 乘区线性 +50×fill（element 不变）',
        f0.hz.total < f5.hz.total && f5.hz.total < f1.hz.total
        && Math.abs(zoneOf(f5, 'type') - (zoneOf(f0, 'type') + 0.25)) <= 1e-9
        && Math.abs(zoneOf(f1, 'type') - (zoneOf(f0, 'type') + 0.50)) <= 1e-9
        && Math.abs(zoneOf(f1, 'element') - zoneOf(f0, 'element')) <= 1e-9,
        `fill 0→0.5→1：type ${zoneOf(f0, 'type').toFixed(2)} → ${zoneOf(f5, 'type').toFixed(2)} → ${zoneOf(f1, 'type').toFixed(2)}；element ${zoneOf(f0, 'element').toFixed(3)} → ${zoneOf(f1, 'element').toFixed(3)}`);
      const nc = E.singleShot(base(), sid, { critHit: 0, manaFill: 0.3 });
      const nd = E.singleShot(base(), sid, { critHit: 0 });
      ok('单发动态输入·蓝量：没戴充能指环时 manaFill 不改变结果', Math.abs(nc.hz.total - nd.hz.total) <= 1e-9);
    }
    // 清算层数：远古·魔翼之锤（每层 +1.25% 武器白字，线性加算、平伤不乘；上限 50；2026-12-30 读数实测）
    {
      const c = Object.assign(base(), { legendaries: ['ancientdivinemace2'] });
      const r0 = E.singleShot(c, sid, { critHit: 0, reckoningStacks: 0 });
      const r10 = E.singleShot(c, sid, { critHit: 0, reckoningStacks: 10 });
      const r50 = E.singleShot(c, sid, { critHit: 0, reckoningStacks: 50 });
      const r99 = E.singleShot(c, sid, { critHit: 0, reckoningStacks: 99 });
      const w = r0.agg.weaponDamage, f = r0.agg.flatDmg;
      const expN = (n) => (w * (1 + 0.0125 * n) + f) / (w + f);
      ok('单发动态输入·清算：0 < 10 < 50 层，10 层原始值 == (白字×1.125 + 平伤)/(白字 + 平伤)；>50 按 50 钳制',
        r0.hz.total < r10.hz.total && r10.hz.total < r50.hz.total
        && relErr(r10.hz.rawTotal / r0.hz.rawTotal, expN(10)) <= 1e-9
        && relErr(r50.hz.rawTotal / r0.hz.rawTotal, expN(50)) <= 1e-9
        && Math.abs(r99.hz.total - r50.hz.total) <= 1e-9,
        `×${(r10.hz.rawTotal / r0.hz.rawTotal).toFixed(4)} vs 线性 ${expN(10).toFixed(4)}（白字 ${w} 平伤 ${f}）；99 层同 50 层`);
    }
    // 脆裂层数：每层暴伤 +5%
    {
      const w = E.singleShot(base(), sid, { critHit: 1 });
      const b10 = E.singleShot(base(), sid, { critHit: 1, brittleStacks: 10 });
      const m0 = zoneOf(w, 'crit'), m1 = zoneOf(b10, 'crit');
      ok('单发动态输入·脆裂：10 层 → 暴伤 +50（crit 乘区 1+cd/100 涨 0.5），原始值比 == 乘区比',
        b10.hz.total > w.hz.total && Math.abs(m1 - m0 - 0.5) <= 1e-9
        && relErr(b10.hz.rawTotal / w.hz.rawTotal, m1 / m0) <= 1e-9,
        `crit ×${m0.toFixed(3)} → ×${m1.toFixed(3)}`);
    }
    // 烈焰光环：暴伤 +50/+10×(lv−1)
    {
      const w = E.singleShot(base(), sid, { critHit: 1 });
      const a1 = E.singleShot(base(), sid, { critHit: 1, aura: 1 });
      const a5 = E.singleShot(base(), sid, { critHit: 1, aura: 1, auraLevel: 5 });
      ok('单发动态输入·光环：暴伤 +140（10 级）/ +90（5 级）体现在 crit 乘区差',
        Math.abs(zoneOf(a1, 'crit') - zoneOf(w, 'crit') - 1.4) <= 1e-9
        && Math.abs(zoneOf(a5, 'crit') - zoneOf(w, 'crit') - 0.9) <= 1e-9 && a1.hz.total > w.hz.total,
        `crit ×${zoneOf(w, 'crit').toFixed(2)} → L10 ×${zoneOf(a1, 'crit').toFixed(2)} / L5 ×${zoneOf(a5, 'crit').toFixed(2)}`);
    }
    // 奥术动能 T40：放特殊技后 5s 基础攻击 +40%（只加 basic 类型池）
    {
      const bs = c0.basics[0].id;
      const st = { vulnerable: 0, elite: 0, healthy: 0, injured: 0, slowed: 0, immobilized: 0, bleeding: 0, poisoned: 0, burning: 0, distant: 0 };
      const b0 = E.singleShot(base(), bs, { critHit: 0, states: st });
      const b1 = E.singleShot(base(), bs, { critHit: 0, states: st, momentum: 1 });
      const s0 = E.singleShot(base(), sid, { critHit: 0 });
      const s1 = E.singleShot(base(), sid, { critHit: 0, momentum: 1 });
      ok('单发动态输入·奥术动能：基础攻击 type 乘区 +0.40（同池加算），强击不受影响',
        Math.abs(zoneOf(b1, 'type') - zoneOf(b0, 'type') - 0.4) <= 1e-9
        && b1.hz.total > b0.hz.total && Math.abs(s1.hz.total - s0.hz.total) <= 1e-9,
        `基础 type ×${zoneOf(b0, 'type').toFixed(2)} → ×${zoneOf(b1, 'type').toFixed(2)}；强击不变`);
    }
    // 战饮腰带：喝药后 6s 全伤 +35%（只加 all 池，需真穿）
    {
      const c = Object.assign(base(), { legendaries: ['draught'] });
      const p0 = E.singleShot(c, sid, { critHit: 0 });
      const p1 = E.singleShot(c, sid, { critHit: 0, potionBuff: 1 });
      ok('单发动态输入·战饮：喝药窗口内全伤 +35（element 乘区差 0.35）',
        Math.abs(zoneOf(p1, 'element') - zoneOf(p0, 'element') - 0.35) <= 1e-9 && p1.hz.total > p0.hz.total,
        `element ×${zoneOf(p0, 'element').toFixed(2)} → ×${zoneOf(p1, 'element').toFixed(2)}`);
      const n0 = E.singleShot(base(), sid, { critHit: 0 });
      const n1 = E.singleShot(base(), sid, { critHit: 0, potionBuff: 1 });
      ok('单发动态输入·战饮：没穿战饮腰带时 potionBuff 不生效', Math.abs(n1.hz.total - n0.hz.total) <= 1e-9);
    }
    // 状态成本表透传动态输入；静电层数钳制 0–10；不写回入参
    {
      const c = Object.assign(base(), { legendaries: ['charged'] });
      const st = { vulnerable: 0, elite: 0, healthy: 0, injured: 0, slowed: 0, immobilized: 0, bleeding: 0, poisoned: 0, burning: 0, distant: 0 };
      const a = E.singleShotStateCosts(c, sid, { critHit: 0, states: st, manaFill: 0.2 });
      const one = E.singleShot(c, sid, { critHit: 0, states: st, manaFill: 0.2 });
      ok('单发动态输入·singleShotStateCosts 透传（基准 == 同参数 singleShot）',
        Math.abs(a.base - one.hz.total) <= 1e-9, `${Math.round(a.base)} vs ${Math.round(one.hz.total)}`);
      const hi = E.singleShot(base(), sid, { stacks: 99 });
      const ten = E.singleShot(base(), sid, { stacks: 10 });
      ok('单发动态输入·静电层数钳制 0–10（99 层 == 10 层）', Math.abs(hi.hz.total - ten.hz.total) <= 1e-9);
      const raw = base();
      const before = JSON.stringify(raw);
      E.singleShot(raw, sid, { manaFill: 0.3, reckoningStacks: 5, brittleStacks: 3, aura: 1, momentum: 1, potionBuff: 1 });
      ok('单发动态输入不写回入参', JSON.stringify(raw) === before);
    }
  }
}

/* ---------- 17. 单跳不吃任何「覆盖率」：fx.uptime / 冻结 / 闪避 三条通道 ---------- */
{
  // deadeyes（神射之赌）：fx { dmg:{physical:300}, uptime:0.4 }。
  // 单跳必须按 300 算（这一发触发），周期才按 120 算（0.4 覆盖率）。
  const hunt = Object.assign(base(), {
    classKey: 'hunter', element: 'physical', primaryType: 'strong',
    skills: { basic: D.CLASSES.hunter.basics[0].id, strong: D.CLASSES.hunter.strongs[0].id, special1: D.CLASSES.hunter.specials[0].id, special2: '' }
  });
  const withLeg = Object.assign({}, hunt, { legendaries: ['deadeyes'] });
  const inst = E.singleShot(withLeg, hunt.skills.strong).agg.physical - E.singleShot(hunt, hunt.skills.strong).agg.physical;
  const cyc = E.aggregate(withLeg).physical - E.aggregate(hunt).physical;
  ok('单跳不吃 fx.uptime（这一发按触发算）', Math.abs(inst - 300) < 1e-9,
    `单跳增量 ${inst.toFixed(1)}（应 300）`);
  ok('周期仍按覆盖率折算（不许一起改成 300）', Math.abs(cyc - 120) < 1e-9,
    `周期增量 ${cyc.toFixed(1)}（应 120）`);
}

/* ---------- 18. 「碎冰」天赋必须真的接线（data.js 的 flag 名要和引擎读的一致） ---------- */
{
  const sc = D.CLASSES.sorcerer;
  const sor = {
    classKey: 'sorcerer', element: 'fire', primaryType: 'strong',
    skills: { basic: sc.basics[0].id, strong: sc.strongs[0].id, special1: sc.specials[0].id, special2: '' }
  };
  const a0 = E.singleShot(Object.assign(base(), sor, { talents: {} }), sor.skills.strong).agg;
  const a1 = E.singleShot(Object.assign(base(), sor, { talents: { shatter: 1 } }), sor.skills.strong).agg;
  ok('碎冰：暴伤 +250（对冻结目标）', Math.abs(a1.cd - a0.cd - 250) < 1e-9,
    `cd ${a0.cd.toFixed(1)} → ${a1.cd.toFixed(1)}`);
  ok('碎冰：暴率 +50 且被 85% 上限钳住', Math.abs(a1.cc - Math.min(85, a0.cc + 50)) < 1e-9,
    `cc ${a0.cc.toFixed(1)} → ${a1.cc.toFixed(1)}（上限 85）`);
}

/* ---------- 19. takenMode 的字符串必须真的分叉（'multiply' 与 'multiplicative' 不能静默退化） ---------- */
{
  const sc = D.CLASSES.sorcerer;
  const lit = [...sc.basics, ...sc.strongs, ...sc.specials].find(a => a.ele === 'lightning');
  if (!lit) {
    ok('takenMode 相乘/加算真的不同', false, '找不到闪电技能，测试无法进行');
  } else {
    const cfg = Object.assign(base(), {
      classKey: 'sorcerer', element: 'lightning', primaryType: 'strong',
      skills: { basic: lit.id, strong: lit.id, special1: lit.id, special2: '' }
    });
    const o = { states: { vulnerable: 1 }, stacks: 6 };
    const rt = s => (s.hz.rawTotal != null ? s.hz.rawTotal : s.hz.total);
    const add = rt(E.singleShot(Object.assign({}, cfg, { takenMode: 'additive' }), lit.id, o));
    const mul = rt(E.singleShot(Object.assign({}, cfg, { takenMode: 'multiplicative' }), lit.id, o));
    const ratio = mul / add;
    // 加算 1+0.3+0.6=1.9；相乘 1.3×1.6=2.08 → 比值 1.0947
    ok('takenMode 相乘/加算真的不同（不是死参数）', Math.abs(ratio - 2.08 / 1.9) < 1e-6,
      `相乘/加算 = ${ratio.toFixed(6)}（应 ${(2.08 / 1.9).toFixed(6)}）`);
  }
}

/* ---------- 20. 技能自带的 buff 必须真的进到暴率/暴伤（_state 冻结后要回写） ---------- */
{
  const sc = D.CLASSES.sorcerer;
  const mk = spec2 => Object.assign(base(), {
    classKey: 'sorcerer', element: 'fire', primaryType: 'strong',
    legendaries: [],
    skills: { basic: sc.basics[0].id, strong: sc.strongs[0].id, special1: sc.specials[0].id, special2: spec2 },
    talents: {}
  });
  const a = E.simulate(mk(''), { duration: 60 });
  const b = E.simulate(mk('s_aura'), { duration: 60 });
  ok('技能 buff（烈焰光环 cc+10 / 10 级 cd+140 = 50%+10%×9）真的进暴率暴伤', b.dps > a.dps * 1.05,
    `无光环 ${Math.round(a.dps)} → 有光环 ${Math.round(b.dps)}（+${((b.dps / a.dps - 1) * 100).toFixed(1)}%）`);
}

/* ---------- 21. 单跳的持续伤害分量：按叠层线性、且绝不并进「这一发」 ---------- */
{
  const base21 = () => Object.assign(base(), {
    classKey: 'hunter', element: 'poison', primaryType: 'strong',
    legendaries: [], skills: {}, talents: {}
  });
  const a = E.singleShot(base21(), 'h_poison', { states: {} });
  const b = E.singleShot(base21(), 'h_venom', { states: {} });
  const c = E.singleShot(base21(), 'h_trap', { states: {} });
  ok('单跳给出持续伤害分量', !!a.dot && a.dot.total > 0, `毒箭 dot=${Math.round(a.dot.total)} / ${a.dot.dur}s`);
  ok('DoT 按层数线性（1/2/3 层）',
    Math.abs(b.dot.total / a.dot.total - 2) < 0.02 && Math.abs(c.dot.total / a.dot.total - 3) < 0.02,
    `${Math.round(a.dot.total)} / ${Math.round(b.dot.total)} / ${Math.round(c.dot.total)}`);
  const directOnly = E.hitZones(a.agg, a.ab, a.ctx).total;
  ok('DoT 不并进这一发', Math.abs(a.hz.total - directOnly) < 1e-9 && a.hz.total !== a.dot.total,
    `这一发 ${Math.round(a.hz.total)} · 另有持续 ${Math.round(a.dot.total)}`);
  ok('DoT 不暴击的状态在暴击这一发里也不变', (() => {
    const crit = E.singleShot(base21(), 'h_poison', { states: {}, critHit: 1 });
    return Math.abs(crit.dot.total - a.dot.total) < 1e-6;
  })(), 'Bleeding/Burn/HunterPoison 的 CanCrit=false');
}

/* ---------- 22. 「这一次触发了什么」通道：概率取 0/1、只对得上技能才出现、绝不并入这一发 ---------- */
{
  const mkTrigger = (legs) => Object.assign(base(), {
    classKey: 'warrior', element: 'physical', primaryType: 'strength',
    legendaries: legs, skills: {}, talents: {}
  });
  const on = E.singleShot(mkTrigger(['cinderheart']), 'w_flame', { states: {}, critHit: 1, triggers: { cinderheart: 1 } });
  const off = E.singleShot(mkTrigger(['cinderheart']), 'w_flame', { states: {}, critHit: 1, triggers: { cinderheart: 0 } });
  const none = E.singleShot(mkTrigger([]), 'w_flame', { states: {}, critHit: 1, triggers: { cinderheart: 1 } });
  const otherSkill = E.singleShot(mkTrigger(['cinderheart']), 'w_val', { states: {}, critHit: 1, triggers: { cinderheart: 1 } });
  const noCrit = E.singleShot(mkTrigger(['cinderheart']), 'w_flame', { states: {}, critHit: 0, triggers: { cinderheart: 1 } });

  ok('触发通道：勾了就产生额外伤害，且 = 这一发 × 2.25', (() => {
    const t = on.triggers[0];
    return on.triggers.length === 1 && t.active && Math.abs(t.total - on.hz.total * 2.25) < 1e-6;
  })(), `这一发 ${Math.round(on.hz.total)} · 触发 ${Math.round(on.triggers[0].total)}`);
  ok('触发通道：不勾就不产生（不乘 60% 概率）',
    off.triggers.length === 1 && !off.triggers[0].active && off.triggers[0].total === 0,
    `active=${off.triggers.length ? off.triggers[0].active : 'n/a'}`);
  ok('触发通道：没穿那件装备就不出现', none.triggers.length === 0, `候选 ${none.triggers.length}`);
  ok('触发通道：技能对不上就不出现', otherSkill.triggers.length === 0, `候选 ${otherSkill.triggers.length}`);
  ok('触发通道：没暴击时给理由而不是给数',
    noCrit.triggers.length === 1 && !noCrit.triggers[0].active && /暴击/.test(noCrit.triggers[0].reason),
    noCrit.triggers.length ? noCrit.triggers[0].reason : '无候选');
  ok('触发通道：额外伤害不并入这一发', Math.abs(on.hz.total - off.hz.total) < 1e-9,
    `${Math.round(on.hz.total)} vs ${Math.round(off.hz.total)}`);
}

/* ---------- 23. 现场计数：真气（无尽流之器）与近敌（噬魂肩甲）只按这一刻的整数进池 ---------- */
{
  const monk = (legs) => Object.assign(base(), {
    classKey: 'monk', element: 'physical', primaryType: 'dexterity',
    legendaries: legs, skills: {}, talents: {}
  });
  const sid = 'm_three';
  const chiOff = E.singleShot(monk(['vessel']), sid, { states: {}, chi: 0 });
  const chi5 = E.singleShot(monk(['vessel']), sid, { states: {}, chi: 5 });
  const chiNoLeg = E.singleShot(monk([]), sid, { states: {}, chi: 5 });
  const nearOff = E.singleShot(monk(['souldevour']), sid, { states: {}, near: 0 });
  const near3 = E.singleShot(monk(['souldevour']), sid, { states: {}, near: 3 });
  const nearNoLeg = E.singleShot(monk([]), sid, { states: {}, near: 3 });
  const nearBoss = E.singleShot(monk(['souldevour']), sid, { states: {}, near: 5 });

  ok('现场计数：真气 5 层给 +11 平伤（2.2/层）',
    Math.abs((chi5.agg.flatDmg - chiOff.agg.flatDmg) - 11) < 1e-9,
    `flatDmg ${chiOff.agg.flatDmg} → ${chi5.agg.flatDmg}`);
  ok('现场计数：没穿无尽流之器，填真气不生效',
    Math.abs(chiNoLeg.agg.flatDmg - chiOff.agg.flatDmg) < 1e-9,
    `flatDmg ${chiNoLeg.agg.flatDmg}`);
  ok('现场计数：近敌 3 个给 +9% 全伤（3%/个）',
    Math.abs((near3.agg.all - nearOff.agg.all) - 9) < 1e-9,
    `all ${nearOff.agg.all} → ${near3.agg.all}`);
  ok('现场计数：BOSS 按 5 个计 = +15%',
    Math.abs((nearBoss.agg.all - nearOff.agg.all) - 15) < 1e-9,
    `all ${nearBoss.agg.all}`);
  ok('现场计数：没穿噬魂肩甲，填近敌不生效',
    Math.abs(nearNoLeg.agg.all - nearOff.agg.all) < 1e-9,
    `all ${nearNoLeg.agg.all}`);
  ok('现场计数：缺省 0 层/0 敌时与不填完全等价',
    Math.abs(chiOff.hz.total - E.singleShot(monk(['vessel']), sid, { states: {} }).hz.total) < 1e-9,
    `${Math.round(chiOff.hz.total)}`);
}

/* ---------- 23. DoT 叠层语义（D03）：毒叠层、毒有硬上限、流血池化、燃烧取最高 ----------
   真源：HunterPoison 66367 Stackable/MaxStacks=200（每跳 × 层数）、Bleeding 66326 Pooling、
   Burn 66328 HighestDamageOverwrite（见 engine/data.js MECHANICS.dotStack 与 01《伤害、承伤与状态》「DoT 口径」）。 */
{
  const stackRun = (stKey, max) => {
    const saved = D.MECHANICS.dotStack[stKey].max;
    D.MECHANICS.dotStack[stKey].max = max;
    const cfg = Object.assign(base(), {
      classKey: 'hunter', element: 'poison', primaryType: 'strong',
      skills: { basic: 'h_poison', strong: 'h_venom', special1: 'h_trap', special2: '' },
      talents: {}, legendaries: []
    });
    const r = E.simulate(cfg, { duration: 30, lite: true });
    D.MECHANICS.dotStack[stKey].max = saved;
    return r.dps;
  };
  const s200 = stackRun('poison', 200);
  const s1 = stackRun('poison', 1);
  const s4 = stackRun('poison', 4);
  ok('中毒每命中 +1 层：叠层后周期 DPS 明显高于不叠层', s200 > s1 * 1.3,
    `上限 200 ${Math.round(s200)} vs 上限 1 ${Math.round(s1)}`);
  ok('中毒有硬上限：上限 4 必须低于上限 200', s4 < s200 - 1e-6 && s4 > s1,
    `上限 4 ${Math.round(s4)}（介于 ${Math.round(s1)} 与 ${Math.round(s200)} 之间）`);

  const bleedRun = (mode) => {
    const saved = D.MECHANICS.dotStack.bleed.mode;
    D.MECHANICS.dotStack.bleed.mode = mode;
    const cfg = Object.assign(base(), {
      classKey: 'warrior', element: 'physical', primaryType: 'strength',
      skills: { basic: 'w_blood', strong: 'w_blood', special1: 'w_rend', special2: '' },
      talents: {}, legendaries: []
    });
    const r = E.simulate(cfg, { duration: 30, lite: true });
    D.MECHANICS.dotStack.bleed.mode = saved;
    return r.dps;
  };
  const pooled = bleedRun('pool');
  const overwrite = bleedRun('overwrite');
  ok('流血池化：多次命中的伤害要合并，不能只留最后一次', pooled > overwrite * 1.05,
    `池化 ${Math.round(pooled)} vs 覆盖 ${Math.round(overwrite)}`);

  ok('dotStack 三态齐备且毒上限=200',
    D.MECHANICS.dotStack.poison.mode === 'stack' && D.MECHANICS.dotStack.poison.max === 200
    && D.MECHANICS.dotStack.bleed.mode === 'pool' && D.MECHANICS.dotStack.burn.mode === 'overwrite',
    `poison ${D.MECHANICS.dotStack.poison.mode}/${D.MECHANICS.dotStack.poison.max} · bleed ${D.MECHANICS.dotStack.bleed.mode} · burn ${D.MECHANICS.dotStack.burn.mode}`);
}
/* ---------- 24. 真气（S15）：每 2 次 Special +1 层、Strong 消耗 1 层并 +80%，且只对武僧生效 ----------
   真源：cqw 0x7B9EF0（计次与授予）/ cra 0x7BA410（绝对赋值）/ cqz 0x7BA390（每层 +80%）；
   天赋 MonkTalent28 66559，效果 66609，状态 66392。见 engine/data.js MECHANICS.chi。 */
{
  const run = (cls, key, skills) => {
    const saved = D.MECHANICS.chi;
    const cfg = Object.assign(base(), { classKey: cls, element: 'physical', skills, talents: {}, legendaries: [] });
    const on = E.simulate(cfg, { duration: 60, lite: true }).dps;
    delete D.MECHANICS.chi;
    const off = E.simulate(cfg, { duration: 60, lite: true }).dps;
    D.MECHANICS.chi = saved;
    return { on, off, key };
  };
  const monk = run('monk', 'chi', { basic: 'm_fist', strong: 'm_judgment', special1: 'm_orbs', special2: 'm_twin' });
  ok('真气：武僧的 Strong 吃到攒下的层数，周期 DPS 更高', monk.on > monk.off * 1.05,
    `有真气 ${Math.round(monk.on)} vs 无 ${Math.round(monk.off)}`);
  const war = run('warrior', 'chi', { basic: 'w_val', strong: 'w_flame', special1: 'w_hook', special2: 'w_molten' });
  /* S4：aoe 命中数不截 6 个（真源 N_hit 由几何决定、无上限，不读 TargetCount） */
  const aoeDps = (count) => E.simulate(Object.assign(base(), {
    classKey: 'monk', element: 'lightning', primaryType: 'strong', talents: {}, legendaries: [],
    skills: { basic: 'm_fist', strong: 'm_judgment', special1: 'm_orbs', special2: 'm_twin' },
    enemy: { count: count }
  }), { duration: 60, lite: true }).dps;
  const a6 = aoeDps(6), a10 = aoeDps(10);
  ok('多目标：aoe 的命中数不截 6（10 个目标必须明显高于 6 个）', a10 > a6 * 1.1, `6 目标 ${Math.round(a6)} vs 10 目标 ${Math.round(a10)}`);
  ok('真气：不是武僧就不生效（其它职业相同条件 dps 不因 MECHANICS.chi 变化）',
    Math.abs(war.on - war.off) < 1e-9, `warrior ${Math.round(war.on)} vs ${Math.round(war.off)}`);
  /* S16：真气按「施法事件」计次，AOE 多目标不加速。1 目标与 10 目标的授予层数必须相同。 */
  const grantRun = (count) => E.simulate(Object.assign(base(), {
    classKey: 'monk', element: 'lightning', primaryType: 'strong', talents: {}, legendaries: [],
    skills: { basic: 'm_fist', strong: 'm_judgment', special1: 'm_orbs', special2: 'm_twin' },
    enemy: { count: count }
  }), { duration: 60, lite: true });
  const g1 = grantRun(1), g10 = grantRun(10);
  ok('真气：授予层数与命中目标数无关（AOE 不加速攒层）',
    g1.chiGranted > 0 && g1.chiGranted === g10.chiGranted && g1.casts === g10.casts,
    `1 目标 授予 ${g1.chiGranted} 层 / 施法 ${g1.casts} 次 · 10 目标 授予 ${g10.chiGranted} 层 / 施法 ${g10.casts} 次`);
}


/* ---------- 25. 条件伤池（G13）：Stat40 与 29/30/31/32/43/45/46/58/63 同池加算、base 0、无上限 ----------
   真源：Character.bpv 0x698080 初值 1.0，40 是第 10 个加项（0x18069859F edx=0x28 → 0x1806985C7 addsd）；
   base 0.0（Character.boi 0x696A20 只覆盖 3–14/22）；cap +∞（bj.bad 0x4B81C0）。 */
{
  const vs = (bonus, states) => {
    const cfg = Object.assign(base(), { states: states, gear: Object.assign({}, E.BASE_GEAR, { vsBonus: bonus }) });
    const shot = E.singleShot(cfg, c0.basics[0].id);
    const zone = shot.hz.zones.find((z) => z.id === 'vs');
    return zone ? zone.mult : null;
  };
  const zero = vs({}, { vulnerable: 1 });
  const big = vs({ vulnerable: 500 }, { vulnerable: 1 });
  const sum = vs({ elite: 50, vulnerable: 500 }, { vulnerable: 1 });
  ok('条件伤池：只有易伤状态、没有对应词条时 vs 段 = 1（Stat40 base 是 0）', zero === 1 || Math.abs(zero - 1) < 1e-9, 'vs = ' + zero);
  ok('条件伤池：对易伤 500% 不被截断（Stat40 无上限）', Math.abs(big - 6) < 1e-9, 'vs = ' + big);
  ok('条件伤池：40 与精英伤同池加算（+500% 与 +50% → ×6.5，不是 ×9）', Math.abs(sum - 6.5) < 1e-9, 'vs = ' + sum);
}

/* ---------- 26. 最高元素加成（U15；2026-12-30 口径修正）：棱彩之心 ×1.25 已含在面板里，引擎不再二次乘 ----------
   真源：Player.boh 只对组内最大元素施加 poh(Character+0x334)，写入点 cdz 0x788C00 += 0.25；
   全库唯一来源 EquipmentEffects.json index 149 pathid 65648 LegendaryNeck8_Elemental = 0.25
   → ItemData 65758 LegendaryNeck8「棱彩之心」。面板实证 157.3% → 196.6%（×1.25，不是 182.3%）。
   2026-12-30 读数额外核实：bridge.mjs gearFromRawModel 已按 Player.boh 把 ×1.25 乘进 eleBonus
   （读数 259.125 = (167.3+40)×1.25）；故引擎只吃面板值，不再有 eleMultPct 二次乘。
   组内边界（物理不参与）由面板值本身证明：物理 25% 不变成 31.25%。 */
{
  const shot = (bonus, ele, legs) => {
    const cfg = Object.assign(base(), {
      classKey: 'sorcerer', element: ele, legendaries: legs,
      skills: { basic: 's_electro', strong: D.CLASSES.sorcerer.strongs[0].id, special1: D.CLASSES.sorcerer.specials[0].id, special2: D.CLASSES.sorcerer.specials[1].id },
      gear: Object.assign({}, E.BASE_GEAR, { eleBonus: bonus }), gearBuild: null,
      talents: {}, runes: []
    });
    const s = E.singleShot(cfg, 's_electro');
    return s.hz.zones.find((z) => z.id === 'element').mult;
  };
  const panel = shot({ lightning: 196.625 }, 'lightning', ['prismheart']);
  const panelNoLeg = shot({ lightning: 196.625 }, 'lightning', []);
  ok('棱彩之心：×1.25 已在面板值里，引擎直接吃面板（196.625% → 2.96625），带不带都不再乘',
    Math.abs(panel - (1 + 196.625 / 100)) < 1e-9 && Math.abs(panel - panelNoLeg) < 1e-9,
    `带棱彩 ${panel.toFixed(5)} vs 不带 ${panelNoLeg.toFixed(5)}`);
  const raw157 = shot({ lightning: 157.3 }, 'lightning', ['prismheart']);
  ok('棱彩之心：输入未含 ×1.25 的 157.3% 时引擎不会自己再乘（结果 2.573，不是 2.96625）',
    Math.abs(raw157 - 2.573) < 1e-9, `157.3% + 棱彩之心 → ${raw157.toFixed(4)}`);
  const nonMax = shot({ lightning: 157.3, fire: 300 }, 'lightning', ['prismheart']);
  ok('棱彩之心：组内最大不影响引擎（面板值直接用），火 300% 时闪电仍是 2.573',
    Math.abs(nonMax - 2.573) < 1e-9, `火 300% 时闪电 ${nonMax.toFixed(4)}`);

  /* U16（2026-12-13 实机）：物理不进「组内最大」的候选。三张 Lv70 面板里，
     棱彩之心在手 + 物理 25% 唯一伤害类型 → 物理仍 25%（计入则 31.25%，攻击力 3113 而非 3184）；
     换一颗冰霜宝石后才出现 25% → 31.3%。现在组内边界只体现在面板值上：面板给什么就吃什么。 */
  const physShot = (legs) => {
    const cfg = Object.assign(base(), {
      classKey: 'monk', element: 'physical', legendaries: legs,
      skills: { basic: D.CLASSES.monk.basics[0].id, strong: D.CLASSES.monk.strongs[0].id, special1: D.CLASSES.monk.specials[0].id, special2: D.CLASSES.monk.specials[1].id },
      gear: Object.assign({}, E.BASE_GEAR, { eleBonus: { physical: 500 } }), gearBuild: null,
      talents: {}, runes: []
    });
    const s = E.singleShot(cfg, D.CLASSES.monk.basics[0].id);
    return s.hz.zones.find((z) => z.id === 'element').mult;
  };
  const physPlain = physShot([]);
  const physPrism = physShot(['prismheart']);
  ok('棱彩之心：物理不参与（面板物理 500% → ×6，带不带棱彩之心一样）',
    Math.abs(physPrism - physPlain) < 1e-9 && Math.abs(physPlain - 6) < 1e-9,
    `有棱彩 ${physPrism.toFixed(4)} vs 无 ${physPlain.toFixed(4)}`);
  const coldShot = (coldBonus, legs) => {
    const cfg = Object.assign(base(), {
      classKey: 'sorcerer', element: 'cold', legendaries: legs,
      skills: { basic: 's_frostbeam', strong: D.CLASSES.sorcerer.strongs[0].id, special1: D.CLASSES.sorcerer.specials[0].id, special2: D.CLASSES.sorcerer.specials[1].id },
      gear: Object.assign({}, E.BASE_GEAR, { eleBonus: { physical: 25, cold: coldBonus } }), gearBuild: null,
      talents: {}, runes: []
    });
    const s = E.singleShot(cfg, 's_frostbeam');
    return s.hz.zones.find((z) => z.id === 'element').mult;
  };
  ok('棱彩之心：组内最大由面板值体现（面板冰霜 31.25% → 1.3125；面板 25% → 1.25，引擎不再自己乘）',
    Math.abs(coldShot(31.25, ['prismheart']) - 1.3125) < 1e-9 && Math.abs(coldShot(25, ['prismheart']) - 1.25) < 1e-9,
    `面板 31.25% → ${coldShot(31.25, ['prismheart']).toFixed(4)}；面板 25% → ${coldShot(25, ['prismheart']).toFixed(4)}`);
}


/* ---------- 27. 特定技能 × 特定状态的条件乘子（G-15）：终斩印戒 ----------
   真源：ItemData LegendaryRing9 5440 → 效果 5251（EquipmentEffect_AbilityStatusDamage，DamageBonus 2.5，
   Ability 65708 WarriorHeavyAttack4 裂血连击 / Status 66326 Bleeding）→ ApplyStatusEffectEffect.wl 0x4A4740
   在命中上下文 addss 1.0 后 mulss（0x1804A4A90 / 0x1804A4AFD）⇒ 打已流血目标 ×3.5，不是全局加伤。 */
{
  const shot = (legs, states, abId) => {
    const cfg = Object.assign(base(), {
      classKey: 'warrior', element: 'physical', legendaries: legs,
      skills: { basic: 'w_blood', strong: 'w_flame', special1: 'w_rend', special2: 'w_molten' },
      gear: Object.assign({}, E.BASE_GEAR), gearBuild: null, talents: {}, runes: []
    });
    const s = E.singleShot(cfg, abId || 'w_rend', { states: states });
    const z = s.hz.zones.find((x) => x.id === 'abilityCond');
    return { mult: z ? z.mult : 1, total: s.hz.perHit };
  };
  const noRing = shot([], { bleeding: 1 });
  const off = shot(['finalverdict'], { bleeding: 0 });
  const on = shot(['finalverdict'], { bleeding: 1 });
  const other = shot(['finalverdict'], { bleeding: 1 }, 'w_flame');
  ok('终斩印戒：没带该戒指时条件乘子不出现', noRing.mult === 1, 'mult = ' + noRing.mult);
  ok('终斩印戒：目标不流血时不生效（×1）', off.mult === 1, 'mult = ' + off.mult);
  ok('终斩印戒：裂血连击打已流血目标 ×3.5', Math.abs(on.mult - 3.5) < 1e-9, 'mult = ' + on.mult + ' · 单跳 ' + off.total + ' → ' + on.total);
  ok('终斩印戒：只作用于裂血连击，别的技能不吃', other.mult === 1, 'mult = ' + other.mult);
}

/* ---------- 28. 同次施放多个独立伤害实例 + 改变伤害结构的天赋（爆燃） ----------
   真源：SorcererBasicAttack4 65689 的 _managedRefs 挂两个 DamageEffect（闪电 0.65+0.025/级、
   火 0.60+0.02/级），各自 CanCrit/IsDirect；不是「主段 + 附加段」。爆燃 SorcererTalent15 →
   66505 TalentEffect_OnKillTriggerEffect 但 TriggerSource=AbilityHit（dump.cs:388358），
   命中灼烧目标 35% 引发 900%+0.1/级 火伤爆炸，是这一发之外的独立实例。 */
{
  const sorc = (t) => Object.assign(base(), {
    classKey: 'sorcerer', element: 'lightning', primaryType: 'intelligence',
    skills: { basic: 's_flamelight', strong: D.CLASSES.sorcerer.strongs[0].id, special1: D.CLASSES.sorcerer.specials[0].id, special2: D.CLASSES.sorcerer.specials[1].id },
    gear: Object.assign({}, E.BASE_GEAR), gearBuild: null, talents: t || {}, runes: [], legendaries: []
  });
  const plain = E.singleShot(sorc({}), 's_flamelight', { states: {} });
  const parts = plain.hz.parts || [];
  ok('烈焰雷电：一发里是两个伤害实例，不是一段加附加', parts.length === 2, '实例数 ' + parts.length);
  ok('烈焰雷电：两段倍率各自按技能等级成长（10 级 87.5 闪电 + 78 火焰）',
    parts.length === 2 && Math.abs(parts[0].pct - 87.5) < 1e-9 && Math.abs(parts[1].pct - 78) < 1e-9,
    parts.map((x) => x.ele + ' ' + x.pct + '%').join(' / '));
  const ab = E.singleShot(sorc({}), 's_flamelight', { states: {}, critParts: [1, 0] });
  const ba = E.singleShot(sorc({}), 's_flamelight', { states: {}, critParts: [0, 1] });
  ok('烈焰雷电：逐段暴击独立（[1,0] 与 [0,1] 的总伤不同）', ab.hz.total !== ba.hz.total,
    '闪电暴击 ' + ab.hz.total + ' vs 火焰暴击 ' + ba.hz.total);
  const crit = (ab.hz.parts || []).map((x) => x.crit).join(',');
  ok('烈焰雷电：parts 回传每段自己的暴击口径（不是整发一个开关）', crit === '1,0', 'crit = ' + crit);
  const det = (t, st) => E.singleShot(sorc(t), 's_flamelight', { states: st, triggers: { detonate: 1 } });
  const on = det({ detonate: 1 }, { burning: 1 });
  const off = det({ detonate: 1 }, { burning: 0 });
  const none = det({}, { burning: 1 });
  const act = (r) => (r.triggers || []).some((x) => x.id === 'detonate' && x.active);
  ok('爆燃：命中灼烧目标且点了天赋时出现并生效', act(on), 'triggers = ' + JSON.stringify((on.triggers || []).map((x) => x.id + ':' + x.active)));
  ok('爆燃：目标没有灼烧时不生效', !act(off), 'reason = ' + ((off.triggers || [])[0] || {}).reason);
  ok('爆燃：没点天赋时连候选都不出现', (none.triggers || []).length === 0, '候选数 ' + (none.triggers || []).length);
  ok('爆燃：触发伤害单列，绝不并入这一发', act(on) && on.hz.total === E.singleShot(sorc({ detonate: 1 }), 's_flamelight', { states: { burning: 1 } }).hz.total,
    '这一发 ' + on.hz.total + ' · 爆炸 ' + (((on.triggers || [])[0] || {}).total));
}

/* ---------- 29. 施放次序型技能（EveryNthCastEffect）：第 N 次「替换」成强化形态 ----------
   真源：truth/ability-parts.json（tools/ingest-ability-parts.py 从 AbilityData 直出）。
   三重击 MonkBasicAttack1：普通 100+2.5/级（10 级 122.5），每第 3 次替换成 200+20/级（380）；
   震地击 MonkBasicAttack3：普通 85+2.5（107.5），第 3 次 120+6（174）且溅射；
   气弹 MonkBasicAttack4：第 3 次不翻倍（仍 117），只附带治疗。 */
{
  const monk = (sk) => Object.assign(base(), {
    classKey: 'monk', element: 'physical', primaryType: 'dexterity',
    skills: Object.assign({}, base().skills, { basic: sk }), talents: {}, legendaries: []
  });
  const cast = (sk, i) => E.singleShot(monk(sk), sk, { states: {}, castIndex: i });
  const c1 = cast('m_three', 1), c2 = cast('m_three', 2), c3 = cast('m_three', 3);
  ok('施放次序：三重击普通是 122.5%，第 3 次才 380%',
    Math.abs(c1.hz.parts[0].pct - 122.5) < 1e-9 && Math.abs(c3.hz.parts[0].pct - 380) < 1e-9,
    '普通 ' + c1.hz.parts[0].pct + '% → 强化 ' + c3.hz.parts[0].pct + '%');
  ok('施放次序：第 2 次仍是普通形态（不是每次都叠）',
    c2.hz.total === c1.hz.total && c2.hz.empowered === false, '第 2 次 ' + c2.hz.total + ' vs 第 1 次 ' + c1.hz.total);
  ok('施放次序：强化是替换而非叠加（总伤比 ≈ 380/122.5）',
    Math.abs(c3.hz.total / c1.hz.total - 380 / 122.5) < 1e-3, (c3.hz.total / c1.hz.total).toFixed(4));
  ok('施放次序：cycle 恒报「每第几次」，empowered 只在这一发是强化时为真',
    c1.hz.cycle === 3 && c3.hz.cycle === 3 && c1.hz.empowered === false && c3.hz.empowered === true,
    'cycle ' + c1.hz.cycle + '/' + c3.hz.cycle);
  const s1 = cast('m_seismic', 1), s3 = cast('m_seismic', 3);
  ok('施放次序：震地击第 3 次 174%，普通 107.5%',
    Math.abs(s1.hz.parts[0].pct - 107.5) < 1e-9 && Math.abs(s3.hz.parts[0].pct - 174) < 1e-9,
    s1.hz.parts[0].pct + '% → ' + s3.hz.parts[0].pct + '%');
  const q1 = cast('m_chi', 1), q3 = cast('m_chi', 3);
  ok('施放次序：气弹第 3 次不翻倍（伤害与普通一致，只回血）',
    Math.abs(q3.hz.total - q1.hz.total) < 1e-9 && Math.abs(q3.hz.parts[0].pct - 117) < 1e-9,
    q1.hz.total + ' vs ' + q3.hz.total);
  const judge = (D.CLASSES.monk.strongs || []).find((x) => x.id === 'm_judgment') || {};
  ok('圣裁之击：溅射段是 136%（100+4/级），旧写 140% 是错的',
    judge.splash && Math.abs(judge.splash.pct - 136) < 1e-9 && Math.abs(judge.splash.perLevel - 4) < 1e-9,
    judge.splash ? judge.splash.pct + '% +' + judge.splash.perLevel + '/级' : '无 splash');
}
/* ---------- 30. 结构型天赋（TALENT_STRUCT）：改变的是「怎么算」，不是加个数 ----------
   真源：truth/talent-structure.json（tools/ingest-talent-structure.py 从 TalentEffects 直出）
   + tools/talent-map.mjs（SO 名 → engine flag）。生成块在 data.js 的 GENERATED:talent-structure。
   这里只守「已接的 5 条」的语义边界——它们各自只在特定条件下成立，写成无条件加成就是错的。 */
{
  const mk = (o) => Object.assign(base(), o);
  const monk = mk({
    classKey: 'monk', element: 'physical', primaryType: 'dexterity',
    skills: Object.assign({}, base().skills, { basic: 'm_three', strong: 'm_judgment' }),
    talents: { chain: 1 }, legendaries: [], gear: Object.assign({}, E.BASE_GEAR), gearBuild: null
  });
  const cast = (cfg, sk, i, extra) => E.singleShot(cfg, sk, Object.assign({ states: {}, castIndex: i }, extra || {}));
  const seqZone = (r) => (r.hz.zones || []).find((z) => z.id === 'talentSeq');
  const c1 = cast(monk, 'm_three', 1), c3 = cast(monk, 'm_three', 3);
  ok('连环劲：第 3 次基础攻击那一发多一个 talentSeq 乘区 = 2（+100%）',
    !seqZone(c1) && seqZone(c3) && Math.abs(seqZone(c3).mult - 2) < 1e-9,
    '第1次 ' + (seqZone(c1) ? seqZone(c1).mult : '无') + ' / 第3次 ' + (seqZone(c3) ? seqZone(c3).mult : '无'));
  ok('连环劲：与施放次序（三重击 380%）叠乘而不是互相替代',
    Math.abs(c3.hz.total / c1.hz.total - (380 / 122.5) * 2) < 1e-2 /* 整数截断在每一发上，比值容差 1% */,
    '比值 ' + (c3.hz.total / c1.hz.total).toFixed(4) + ' vs 预期 ' + ((380 / 122.5) * 2).toFixed(4));
  const strong = cast(monk, 'm_judgment', 3);
  ok('连环劲：只对基础攻击（directOnly），强力技第 3 次不吃', !seqZone(strong),
    '强力技乘区 = ' + (seqZone(strong) ? seqZone(strong).mult : '无'));

  const hunter = mk({
    classKey: 'hunter', element: 'poison', primaryType: 'dexterity',
    skills: Object.assign({}, base().skills, { basic: 'h_poison', strong: 'h_multi' }),
    talents: { doubletap: 1 }, legendaries: [], gear: Object.assign({}, E.BASE_GEAR), gearBuild: null
  });
  const dt = (sk) => (E.singleShot(hunter, sk, { states: {}, critHit: 0, triggers: { double_tap: 1 } }).triggers || [])
    .find((x) => x.id === 'double_tap') || {};
  const dtb = dt('h_poison'), dts = dt('h_multi');
  ok('双重射击：基础攻击命中后出现候选卡，额外一段 = 这一发的 perHit（同倍率再打一次）',
    dtb.active === true && dtb.kind === 'talent' && Math.abs(dtb.total - E.singleShot(hunter, 'h_poison', { states: {}, critHit: 0 }).hz.perHit) < 1e-9,
    'total ' + dtb.total);
  ok('双重射击：强力技不触发（不是「任何技能都有 35% 连击」）', dts.active === false && /基础攻击/.test(dts.reason || ''),
    'reason = ' + dts.reason);

  const th = (extra) => (E.singleShot(Object.assign({}, monk, { talents: { thundering: 1 } }), 'm_three',
    Object.assign({ states: {}, triggers: { thundering: 1 } }, extra)).triggers || []).find((x) => x.id === 'thundering') || {};
  const thOn = th({ critHit: 1, stacks: 3 });
  ok('雷霆降临：暴击且静电层数够时触发，伤害 = 该次命中 ×3（SourceHitFraction，不可暴击）',
    thOn.active === true && Math.abs(thOn.total - E.singleShot(Object.assign({}, monk, { talents: { thundering: 1 } }), 'm_three', { states: {}, critHit: 1 }).hz.perHit * 3) < 1e-9,
    'total ' + thOn.total);
  const thNoCrit = th({ critHit: 0, stacks: 3 }), thNoStack = th({ critHit: 1, stacks: 0 });
  ok('雷霆降临：没暴击不触发', thNoCrit.active === false && /暴击/.test(thNoCrit.reason || ''), 'reason = ' + thNoCrit.reason);
  ok('雷霆降临：静电层数为 0 不触发（旧文案「5 层触发 250%」是错的）',
    thNoStack.active === false && /层数/.test(thNoStack.reason || ''), 'reason = ' + thNoStack.reason);

  const sorc = mk({
    classKey: 'sorcerer', element: 'lightning', primaryType: 'intelligence',
    skills: Object.assign({}, base().skills, { basic: 's_electro', strong: 's_storm', special1: 's_nova' }),
    talents: { stormconduit: 1 }, legendaries: [], gear: Object.assign({}, E.BASE_GEAR), gearBuild: null
  });
  const sc = (sk) => (E.singleShot(sorc, sk, { states: {}, critHit: 0, triggers: { storm_conduit: 1 } }).triggers || [])
    .find((x) => x.id === 'storm_conduit') || {};
  const scOn = sc('s_electro');
  ok('风暴导体：电击命中后追加一次闪电风暴（伤害取风暴自己的 perHit，不是本技能倍率）',
    scOn.active === true && Math.abs(scOn.total - E.singleShot(sorc, 's_storm', { states: {}, critHit: 0 }).hz.perHit) < 1e-9,
    'total ' + scOn.total);
  ok('风暴导体：只有电击/烈焰雷电能触发，别的技能不吃', sc('s_nova').active === false, 'reason = ' + sc('s_nova').reason);

  const war = mk({
    classKey: 'warrior', element: 'physical', primaryType: 'strength',
    skills: Object.assign({}, base().skills, { basic: 'w_val', strong: 'w_flame' }),
    talents: { counter: 1 }, legendaries: [], gear: Object.assign({}, E.BASE_GEAR), gearBuild: null
  });
  const ct = (E.singleShot(war, 'w_val', { states: {}, critHit: 0, triggers: { counter: 1 } }).triggers || [])
    .find((x) => x.id === 'counter') || {};
  ok('反攻风暴：每 5 次受击反击 250% 物理——是「受击计数」不是「我打出去的技能」，只能手动确认',
    ct.active === true && ct.ele === 'physical' && ct.total > 0 && /受击|反击/.test(ct.why || ''),
    'total ' + ct.total + ' · why = ' + ct.why);
}
/* 第 31 组：符文套装的「技能×状态」条件乘子（WarriorSetRune5 4 件） */
{
  const mk = (count) => ({
    classKey: 'warrior', gear: Object.assign({}, E.BASE_GEAR), element: 'fire', primaryType: 'strong',
    legendaries: [], runes: [], gems: [], skills: {}, talents: {}, enemy: {},
    equippedSets: count ? [{ setId: 'WarriorSetRune5', count }] : [],
  });
  const z = (n) => E.singleShot(mk(n), 'w_flame', { states: { burning: true } }).hz.zones || [];
  const cond = (n) => { const h = z(n).find((x) => x.id === 'abilityCond'); return h ? h.mult : 1; };
  ok('套装 4 件：烈焰斩打灼烧目标 ×3.5（SO ConditionalDamage BonusDamage 2.5）',
    Math.abs(cond(4) - 3.5) < 1e-9, 'abilityCond ' + cond(4));
  ok('套装 2 件不触发这条条件乘子（只有 +50% 强力攻击）', cond(2) === 1, 'abilityCond ' + cond(2));
  ok('同套装的 2 件档仍生效（type 乘区 1.5）',
    Math.abs((z(2).find((x) => x.id === 'type') || {}).mult - 1.5) < 1e-9, 'type ' + (z(2).find((x) => x.id === 'type') || {}).mult);
}

/* 第 32 组：2026-12-25 实测补入的全装备法师建模（S27 头盔 / S28 烈焰光环 / S29 充能指环 / S30 薛定谔 / S31 南瓜王） */
{
  const mk = (extra) => Object.assign({
    classKey: 'sorcerer', element: 'lightning', primaryType: 'intelligence',
    gear: Object.assign({}, E.BASE_GEAR, {
      weaponDamage: 473, flat: 108, main: 802, cc: 51.5, cd: 353, all: 0,
      eleBonus: { fire: 200, lightning: 157.3 },
      vsBonus: { healthy: 409.7, injured: 429.7, elite: 217, vulnerable: 329.1 },
      typeBonus: { strong: 132 }
    }),
    legendaries: [], runes: [], gems: [], skills: {}, talents: {}, enemy: { elite: true },
    skillLevels: { s_storm: 10, s_aura: 10 }, takenMode: 'multiplicative'
  }, extra || {});
  const st = (o) => Object.assign({
    vulnerable: 0, elite: 1, immobilized: 0, slowed: 0,
    healthy: 1, injured: 1, bleeding: 0, poisoned: 0, burning: 1, distant: 0
  }, o || {});
  const zOf = (r, id) => (r.hz.zones || []).find((z) => z.id === id) || {};
  const el = (extra, states) => zOf(E.singleShot(mk(extra), 's_storm', { states: st(states), critHit: 1 }), 'element').mult;

  // S27 铁面暴君之盔（2026-12-30 读数额外实测修订）：独立 ×1.6（精英）/ ×1.3（普通）乘在条件伤区末尾；
  // 面板 80.5 全伤是普通词条，专属词条不在面板 → 不再写进全伤池
  const el0 = el({});
  const vsOf = (extra, states) => zOf(E.singleShot(mk(extra), 's_storm', { states: st(states), critHit: 1 }), 'vs').mult;
  ok('铁面暴君之盔（S27 修订）：精英把条件伤区 ×1.6（11.564 → 18.5024），独立乘区',
    Math.abs(vsOf({}) - 11.564) < 1e-9 && Math.abs(vsOf({ legendaries: ['ancientdivinehelm3'] }) - 18.5024) < 1e-9,
    '无条件伤 ' + vsOf({}).toFixed(4) + ' → 戴盔 ' + vsOf({ legendaries: ['ancientdivinehelm3'] }).toFixed(4));
  ok('铁面暴君之盔（S27 修订）：普通档 ×1.3（9.394 → 12.2122），不是一律 ×1.6',
    Math.abs(vsOf({ legendaries: ['ancientdivinehelm3'] }, { elite: 0 }) - 12.2122) < 1e-9,
    '非精英 vs ' + vsOf({ legendaries: ['ancientdivinehelm3'] }, { elite: 0 }).toFixed(4));
  ok('铁面暴君之盔（S27 修订）：全伤池不再 +60（element 戴盔仍 2.573，与不戴相同）',
    Math.abs(el({ legendaries: ['ancientdivinehelm3'] }) - 2.573) < 1e-9 && Math.abs(el0 - 2.573) < 1e-9,
    '无 ' + el0.toFixed(3) + ' → 有 ' + el({ legendaries: ['ancientdivinehelm3'] }).toFixed(3));

  // S29 充能指环（2026-12-30 读数修订）：bpz += 50 × manaFill（0–1），进 bpy = 1 + 类型伤 + bpz 括号；
  // 不是 all 池（12-30 读数：vm（元素+全伤）不随法力变，bpy−bpz 恒=1+类型伤）
  const ty = (extra, states) => zOf(E.singleShot(mk(extra), 's_storm', { states: st(states), critHit: 1 }), 'type').mult;
  ok('充能指环（S29 修订）：满蓝 bpz +50 落 type 括号（1 + 132% + 50% = 2.82），零蓝不加（2.32）',
    Math.abs(ty({ legendaries: ['charged'], manaFill: 1 }) - 2.82) < 1e-9 &&
    Math.abs(ty({ legendaries: ['charged'], manaFill: 0 }) - 2.32) < 1e-9,
    'fill1 type ' + ty({ legendaries: ['charged'], manaFill: 1 }).toFixed(3) +
    ' / fill0 ' + ty({ legendaries: ['charged'], manaFill: 0 }).toFixed(3));
  ok('充能指环（S29 修订）：法力充盈度线性（fill 0.5 → bpz +25 → type 2.57）',
    Math.abs(ty({ legendaries: ['charged'], manaFill: 0.5 }) - 2.57) < 1e-9,
    'fill0.5 type ' + ty({ legendaries: ['charged'], manaFill: 0.5 }).toFixed(3));
  ok('充能指环（S29 修订）：不进全伤池 —— element 乘区与不戴时相同（2.573）',
    Math.abs(el({ legendaries: ['charged'], manaFill: 1 }) - el({})) < 1e-9,
    '有 ' + el({ legendaries: ['charged'], manaFill: 1 }).toFixed(3) + ' / 无 ' + el({}).toFixed(3));

  // S28 烈焰光环：暴击率 +10、暴伤 +50% + 10%×(等级−1)，进暴击相关 base 层（crit 区）
  const crit = (extra) => zOf(E.singleShot(mk(extra), 's_storm', { states: st(), critHit: 1 }), 'crit').mult;
  const cA = crit({}), cL10 = crit({ aura: true, auraLevel: 10 }), cL1 = crit({ aura: true, auraLevel: 1 }), cL5 = crit({ aura: true, auraLevel: 5 });
  ok('烈焰光环（S28）：10 级暴伤 +140%（4.53 → 5.93）、1 级 +50%（5.03）、5 级 +90%（5.43）',
    Math.abs(cA - 4.53) < 1e-9 && Math.abs(cL10 - 5.93) < 1e-9 && Math.abs(cL1 - 5.03) < 1e-9 && Math.abs(cL5 - 5.43) < 1e-9,
    `无 ${cA.toFixed(2)} / L1 ${cL1.toFixed(2)} / L5 ${cL5.toFixed(2)} / L10 ${cL10.toFixed(2)}`);
  const rA = E.singleShot(mk({ aura: true, auraLevel: 10 }), 's_storm', { states: st(), critHit: 1 });
  ok('烈焰光环（S28）：暴击率 +10 进 critChance 通道（ctx.buffCc = 10）',
    rA.ctx && rA.ctx.buffCc === 10 && rA.ctx.buffCd === 140,
    'buffCc ' + (rA.ctx && rA.ctx.buffCc) + ' / buffCd ' + (rA.ctx && rA.ctx.buffCd));

  // S30 薛定谔之戒：healthy / injured 两条条件伤同时生效（不依赖状态勾选）
  const vs = (extra, states) => zOf(E.singleShot(mk(extra), 's_storm', { states: st(states), critHit: 1 }), 'vs').mult;
  ok('薛定谔之戒（S30）：healthy/injured 同时视为命中（对健康 409.7 + 对受伤 429.7 同时进 vs）',
    Math.abs(vs({ legendaries: ['schrodinger'] }, { healthy: 0, injured: 0 }) - 11.564) < 1e-9 &&
    Math.abs(vs({}, { healthy: 0, injured: 0 }) - 3.17) < 1e-9,
    '双计 ' + vs({ legendaries: ['schrodinger'] }, { healthy: 0, injured: 0 }).toFixed(3) +
    ' / 无戒 ' + vs({}, { healthy: 0, injured: 0 }).toFixed(3));
  ok('薛定谔之戒（S30）：面板已含 +50，引擎不重复加（戴与不戴、状态全 1 时 vs 同为 11.564）',
    Math.abs(vs({ legendaries: ['schrodinger'] }) - 11.564) < 1e-9 && Math.abs(vs({}) - 11.564) < 1e-9,
    '戴 ' + vs({ legendaries: ['schrodinger'] }).toFixed(3) + ' / 不戴 ' + vs({}).toFixed(3));

  // S31 南瓜王·丰收之怒：Stat65 全局伤害 +50% + 2.5%×(等级−1)（L5 = +60%）进全伤池
  ok('南瓜王丰收之怒（S31）：L5 +60% 进全伤池（1 + 157.3% + 60% = 3.173），L1 +50%（3.073）',
    Math.abs(el({ pumpkinFury: 1, pumpkinFuryLevel: 5 }) - 3.173) < 1e-9 &&
    Math.abs(el({ pumpkinFury: 1, pumpkinFuryLevel: 1 }) - 3.073) < 1e-9 &&
    Math.abs(el({ pumpkinFury: 0 }) - 2.573) < 1e-9,
    'L5 ' + el({ pumpkinFury: 1, pumpkinFuryLevel: 5 }).toFixed(3) +
    ' / L1 ' + el({ pumpkinFury: 1, pumpkinFuryLevel: 1 }).toFixed(3) +
    ' / off ' + el({ pumpkinFury: 0 }).toFixed(3));

  // 静电：taken = (1 + 0.3×易伤) × (1 + 0.1×层数)（仅闪电）
  const tk = zOf(E.singleShot(mk({}), 's_storm', { states: st(), critHit: 1, stacks: 4 }), 'taken').mult;
  ok('静电通道：4 层 → taken ×1.4（与易伤相乘；vulnerable=0 时只吃静电）',
    Math.abs(tk - 1.4) < 1e-9, 'taken ' + tk.toFixed(3));
}

/* 第 33 组：2026-12-30 读数实测三项修订 —— ① 铁面暴君之盔独立 ×1.6/×1.3（见第 32 组）② 清算线性加算
   （第 16.11 组）③ 唤雷者 6 件「闪电球」：每次雷击 3 脉冲 × 50% 武器伤害（闪电）。 */
{
  const baseS = () => ({
    classKey: 'sorcerer', element: 'lightning', primaryType: 'intelligence',
    gear: Object.assign({}, E.BASE_GEAR, {
      weaponDamage: 473, flat: 108, main: 802, cc: 51.5, cd: 353, all: 0,
      eleBonus: { fire: 200, lightning: 157.3 },
      vsBonus: { healthy: 0, injured: 0, elite: 0, vulnerable: 0 },
      typeBonus: { strong: 132 }
    }),
    legendaries: [], runes: [], gems: [], skills: {}, talents: {}, enemy: { elite: false },
    skillLevels: { s_storm: 22 }, equippedSets: [], takenMode: 'multiplicative'
  });
  const offSt = { vulnerable: 0, elite: 0, immobilized: 0, slowed: 0, healthy: 0, injured: 0, bleeding: 0, poisoned: 0, burning: 0, distant: 0 };
  const setS = () => Object.assign(baseS(), { equippedSets: [{ setId: 'SorcererSetRune3', count: 6 }] });
  const noSet = E.singleShot(baseS(), 's_storm', { states: offSt, critHit: 0, stacks: 0 });
  const withSet = E.singleShot(setS(), 's_storm', { states: offSt, critHit: 0, stacks: 0 });
  const p0 = noSet.hz.parts[0], p1 = withSet.hz.parts[0];
  ok('唤雷者 6 件（闪电球）：不带＝1 段（307.5%），6 件＝主击 1 段 + 3 个 50% 闪电球段（球独立跳字）',
    noSet.hz.parts.length === 1 && withSet.hz.parts.length === 4
    && Math.abs(p1.pct - 307.5) < 1e-9 && withSet.hz.hits === 3
    && withSet.hz.parts.slice(1).every(p => p.ball === true && p.pct === 50 && p.ele === 'lightning'),
    'parts ' + noSet.hz.parts.length + '→' + withSet.hz.parts.length + '；主 ' + p1.pct + '% + 球 ' + withSet.hz.parts.slice(1).map(p => p.pct + '%').join('+'));
  ok('唤雷者 6 件（闪电球）：球/主单段 ≈ 50/307.5（0.1626），吃同一套乘区（含强击 152% 类型伤）',
    Math.abs(withSet.hz.parts[1].value / p1.value - 50 / 307.5) <= 0.002,
    '球 ' + Math.round(withSet.hz.parts[1].value) + ' / 主 ' + Math.round(p1.value) + ' = ' + (withSet.hz.parts[1].value / p1.value).toFixed(4));
  const withSetC = E.singleShot(setS(), 's_storm', { states: offSt, critHit: 1, stacks: 0 });
  const set2 = E.singleShot(Object.assign(baseS(), { equippedSets: [{ setId: 'SorcererSetRune3', count: 2 }] }), 's_storm', { states: offSt, critHit: 0, stacks: 0 });
  ok('唤雷者 6 件（闪电球）：相对 2 件（同为 +50% 闪电伤）单发总伤 ×(307.5+150)/307.5 = ×1.4878；球与主击同吃暴击倍率',
    Math.abs(withSet.hz.total / set2.hz.total - (307.5 + 150) / 307.5) <= 0.002
    && Math.abs(withSetC.hz.total / withSet.hz.total - withSetC.hz.parts[1].value / withSet.hz.parts[1].value) <= 0.002,
    '总伤比 ' + (withSet.hz.total / set2.hz.total).toFixed(4) + '（期望 ' + ((307.5 + 150) / 307.5).toFixed(4) + '）；暴击比 ' + (withSetC.hz.total / withSet.hz.total).toFixed(3));
  const otherSkill = E.singleShot(setS(), 's_nova', { states: offSt, critHit: 0 });
  ok('唤雷者 6 件（闪电球）：只作用于闪电风暴，其它技能不会多段',
    otherSkill.hz.parts.length === 1,
    's_nova parts ' + otherSkill.hz.parts.length);
  ok('唤雷者 2 件（+50% 闪电伤）不产生闪电球段', set2.hz.parts.length === 1,
    'parts ' + set2.hz.parts.length);
}

/* ---------- 输出 ---------- */
const fail = P.filter(x => !x.pass);
P.forEach(x => console.log((x.pass ? '  ok  ' : '  FAIL') + ' ' + x.name + (x.detail ? '  · ' + x.detail : '')));
console.log('\n' + (P.length - fail.length) + '/' + P.length + ' 通过');
if (fail.length) {
  console.log('\n不变量被破坏：这些不是"数值偏差"，是某个字段没人消费 / 某条路径算错。');
  process.exit(1);
}
