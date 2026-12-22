export interface SpendRange {
  lower: number;
  upper: number;
  midpoint: number;
}

export function computeSpendRange(lower: number, upper: number): SpendRange {
  const safeLower = Math.max(0, Number.isFinite(lower) ? lower : 0);
  const safeUpper = Math.max(safeLower, Number.isFinite(upper) ? upper : safeLower);
  const midpoint = Math.round(((safeLower + safeUpper) / 2) * 100) / 100;
  return {
    lower: safeLower,
    upper: safeUpper,
    midpoint,
  };
}

export function sumSpendRanges(ranges: SpendRange[]): SpendRange {
  let totalLower = 0;
  let totalUpper = 0;
  for (const r of ranges) {
    totalLower += r.lower;
    totalUpper += r.upper;
  }
  return computeSpendRange(totalLower, totalUpper);
}
