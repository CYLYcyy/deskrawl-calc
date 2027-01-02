/**
 * 乘区拆解的展示整理：把 Engine.singleShot / Engine.dotTick / 触发通道已经返回的
 * zones 与 triggers 行整理成详情页可直接排版的数据（基础值 → 各乘区倍率/累计/来源 → 终值）。
 *
 * 这里不建立新的伤害公式、不重新计算数值：每一步的倍率与说明都来自引擎返回的 zones；
 * 累计值只是按引擎乘区顺序把同一个数字乘出来，并核对是否等于引擎返回的该发数值。
 */
const ELEMENT_LABEL = { physical: '物理', fire: '火焰', cold: '冰霜', lightning: '雷电', poison: '毒素', arcane: '奥术' };
const INHERIT_LABEL = { type: '类型伤', crit: '暴击乘区', element: '元素伤' };

function cleanText(v) { return String(v == null ? '' : v).trim(); }

function formatNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return n.toLocaleString('en-US', { maximumFractionDigits: Number.isInteger(n) ? 0 : 4 });
}

export function shortTriggerName(name) {
  const s = cleanText(name);
  const i = s.indexOf(' · ');
  return i > 0 ? s.slice(0, i) : s;
}

/** 触发伤害的展示信息：来自引擎触发通道行（name/why/pct/chance/radius/status/canCrit/independent/inherits）。 */
export function buildTriggerView(tr, source) {
  const src = source || {};
  const short = shortTriggerName(tr && tr.name);
  const ele = cleanText(tr && tr.ele).toLowerCase();
  const eleLabel = ELEMENT_LABEL[ele] || cleanText(tr && tr.ele);
  const pctText = tr && tr.pct != null ? formatNumber(tr.pct) + '%' : '';
  const chanceText = tr && tr.chance != null ? Math.round(Number(tr.chance) * 100) + '%' : '';
  const statusLabel = tr && tr.status === 'burning' ? '灼烧' : cleanText(tr && tr.status);
  const radiusText = tr && tr.radius != null ? formatNumber(tr.radius) : '';
  const inherits = tr && Array.isArray(tr.inherits) ? tr.inherits.slice() : [];
  const inheritLabel = inherits.map(k => INHERIT_LABEL[k] || k);
  const srcName = cleanText(src.sourceSkillName);
  const facts = [];
  if (srcName) facts.push({ label: '触发者', value: srcName + '（本次命中触发）' });
  if (statusLabel || chanceText) {
    const cond = [];
    if (statusLabel) cond.push('目标处于「' + statusLabel + '」');
    if (chanceText) cond.push(chanceText + ' 概率');
    facts.push({ label: '触发条件', value: cond.join(' · ') + '（单发只按实际发生的这一次显示）' });
  }
  const dmg = [];
  if (pctText) dmg.push(pctText + ' 武器伤害');
  if (eleLabel) dmg.push(eleLabel);
  if (radiusText) dmg.push('半径 ' + radiusText);
  if (tr && tr.canCrit === true) dmg.push('可暴击');
  if (tr && tr.independent === true) dmg.push('独立实例');
  if (dmg.length) facts.push({ label: '本次伤害', value: dmg.join(' · ') });
  if (inheritLabel.length) facts.push({ label: '继承自触发技能', value: inheritLabel.join('、') + (srcName ? '（按「' + srcName + '」上下文结算）' : '') });
  return {
    id: cleanText(tr && tr.id),
    name: short,
    fullName: cleanText(tr && tr.name) || short,
    why: cleanText(tr && tr.why),
    pct: tr && tr.pct != null ? Number(tr.pct) : null,
    ele: ele || null,
    chance: tr && tr.chance != null ? Number(tr.chance) : null,
    radius: tr && tr.radius != null ? Number(tr.radius) : null,
    status: tr && tr.status != null ? cleanText(tr.status) : null,
    canCrit: !!(tr && tr.canCrit === true),
    independent: !!(tr && tr.independent === true),
    inherits,
    ...(src.sourceSkillId ? { sourceSkillId: src.sourceSkillId } : {}),
    ...(srcName ? { sourceSkillName: srcName } : {}),
    facts,
  };
}

/** 单发乘区拆解：base 为起点，其余按引擎 zones 顺序乘入；终值应与 engineValue 一致。 */
export function buildZoneBreakdown(zones, engineValue, triggerView) {
  const list = Array.isArray(zones) ? zones : [];
  const baseItem = list.find(z => z && z.id === 'base');
  if (!baseItem || !Number.isFinite(Number(baseItem.value))) {
    return { available: false, reason: '引擎没有返回可拆解的乘区列表。', steps: [] };
  }
  const baseValue = Number(baseItem.value);
  let acc = baseValue;
  const steps = [];
  const inherits = triggerView && Array.isArray(triggerView.inherits) ? triggerView.inherits : [];
  for (const z of list) {
    if (!z || z.id === 'base') continue;
    const mult = Number(z.mult);
    if (!Number.isFinite(mult)) continue;
    acc *= mult;
    const id = cleanText(z.id);
    steps.push({
      id,
      name: cleanText(z.name) || id,
      mult,
      multText: '×' + formatNumber(mult),
      after: acc,
      afterText: formatNumber(acc),
      source: cleanText(z.note),
      ...(inherits.indexOf(id) >= 0 ? { inherited: true } : {}),
    });
  }
  const finalValue = Math.max(1, Math.trunc(acc));
  const engineNum = Number(engineValue);
  return {
    available: true,
    base: { label: '基础武器伤害', value: baseValue, valueText: formatNumber(baseValue), source: cleanText(baseItem.note) },
    steps,
    raw: acc,
    rawText: formatNumber(acc),
    final: finalValue,
    finalText: formatNumber(finalValue),
    engineValue: Number.isFinite(engineNum) ? engineNum : null,
    matchesEngine: Number.isFinite(engineNum) ? finalValue === engineNum : null,
    rule: '基础武器伤害 × 各乘区；逐发截断取整并保底 1',
  };
}
