/**
 * 实测单发 ↔ 引擎参照的数值对拍。
 *
 * 这里只比较数值，不重新算伤害，也不从差异猜原因：
 * - 直伤使用游戏机制的 U(0.9, 1.1) 浮动带（来自引擎加载的 truth 投影）；
 * - 持续伤害没有这条浮动带，只按整数伤害取整比较；
 * - 引擎没有给出参照值时不猜。
 *
 * 返回的 label / summary / detail 是给显示层直接展示的引擎文案。
 */

export const HIT_COMPARE_SCHEMA = 'deskrawl-probe/hit-compare/0.1';

const fallbackSpread = { min: 0.9, max: 1.1 };

function formatNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return Math.abs(n - Math.round(n)) < 1e-9 ? String(Math.round(n)) : String(Number(n.toFixed(6)));
}

function unavailable() {
  return {
    schema: HIT_COMPARE_SCHEMA,
    available: false,
    status: 'unavailable',
    label: '暂不可对拍',
    summary: '引擎没有给出可用于比较的参照值。',
    detail: '',
  };
}

/**
 * @param {object} input
 * @param {object} input.D 已加载的引擎数据（只读 MECHANICS.spread）
 * @param {{amount:number,isDot?:boolean}} input.actual 游戏实际记录的单发伤害
 * @param {{available:boolean,engineValue?:number}} input.reference 引擎已计算出的参照值
 */
export function compareHit(input) {
  const { D, actual, reference } = input || {};
  if (!reference || reference.available !== true) return unavailable();
  const rawAmount = actual && actual.amount;
  const rawEngineValue = reference.engineValue;
  if (rawAmount == null || rawAmount === '' || rawEngineValue == null || rawEngineValue === '') return unavailable();
  const amount = Number(rawAmount);
  const engineValue = Number(rawEngineValue);
  if (!Number.isFinite(amount) || !Number.isFinite(engineValue)) return unavailable();

  const isDot = !!(actual && actual.isDot === true);
  const spread = (D && D.MECHANICS && D.MECHANICS.spread) || fallbackSpread;
  const lo = isDot ? engineValue : engineValue * Number(spread.min);
  const hi = isDot ? engineValue : engineValue * Number(spread.max);
  const min = Math.round(lo);
  const max = Math.round(hi);
  const expected = Math.round(engineValue);
  if (![min, max, expected].every(Number.isFinite)) return unavailable();

  let status;
  let label;
  let summary;
  let detail;
  if (isDot) {
    if (amount === expected) {
      status = 'within';
      label = '一致（取整后）';
      summary = '实际 ' + amount + ' = 引擎计算 ' + formatNumber(engineValue) + ' 取整。';
    } else {
      status = amount > expected ? 'above' : 'below';
      label = amount > expected ? '高于引擎取整值' : '低于引擎取整值';
      summary = '实际 ' + amount + '，引擎计算 ' + formatNumber(engineValue) + '，取整为 ' + expected + '。';
    }
    detail = '持续伤害没有直伤的随机浮动带；这里只核对引擎给出的这一跳数值。';
  } else {
    if (amount >= min && amount <= max) {
      status = 'within';
      label = '落在随机区间内';
      summary = '实际 ' + amount + ' 在引擎给出的 ' + min + '–' + max + ' 内（中值 ' + formatNumber(engineValue) + '）。';
    } else if (amount > max) {
      status = 'above';
      label = '高于随机区间';
      summary = '实际 ' + amount + ' 高于上界 ' + max + '，超出 ' + (amount - max) + '（中值 ' + formatNumber(engineValue) + '）。';
    } else {
      status = 'below';
      label = '低于随机区间';
      summary = '实际 ' + amount + ' 低于下界 ' + min + '，少 ' + (min - amount) + '（中值 ' + formatNumber(engineValue) + '）。';
    }
    detail = status === 'within'
      ? '只说明这一发数值与引擎范围相容，不代表所有状态或乘区都已归因正确。'
      : '差值超出引擎给出的随机带，不能只用随机浮动解释；这里只报告数值不一致，不猜原因。';
  }

  return {
    schema: HIT_COMPARE_SCHEMA,
    available: true,
    status,
    label,
    summary,
    detail,
    kind: isDot ? 'dot' : 'direct',
    rounding: 'integer-display',
    expected,
    min,
    max,
    engineValue,
    spread: isDot ? null : { min: Number(spread.min), max: Number(spread.max) },
  };
}
