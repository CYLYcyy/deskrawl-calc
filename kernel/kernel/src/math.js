// 内核数值语义工具。
// 游戏侧混用 C# float(Single)、double 与整数转换；业务模块只从这里取舍入、
// 截断与单精度语义，不要随手用 Math.round / toFixed 近似。

/** 单精度舍入：C# float 运算在 JS 里的等价物。 */
export const f32 = Math.fround;

/** cvttsd2si 语义的向零截断（值域为安全整数时）。 */
export function truncTowardZero(x) {
  return Math.trunc(x);
}

/**
 * System.Math.Round(double) 默认语义：四舍六入五成双（round half to even）。
 * 与 JS Math.round 的差异：Math.round(2.5)=3，而 C# Math.Round(2.5)=2。
 */
export function roundHalfEven(x) {
  if (!Number.isFinite(x)) return x;
  const floor = Math.floor(x);
  const frac = x - floor;
  if (frac < 0.5) return floor;
  if (frac > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}
