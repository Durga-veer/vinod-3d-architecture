import { AREA_MAX, FINISHES, MIN_BUDGET, RATES, type FinishKey, type RateKey } from "@/config/site";

type RateTable = Record<RateKey, { lo: number; hi: number; base: number; perK: number }>;

export type Estimate = {
  /** Area × rate, before the minimum. */
  rawLo: number;
  rawHi: number;
  /** Raised to the ₹25 L minimum the business starts from; no upper limit. */
  lo: number;
  hi: number;
  months: number;
  /** The raw lower bound fell under ₹25 L. */
  underMin: boolean;
};

const atLeastMin = (v: number) => Math.max(MIN_BUDGET, v);

/** ₹/sq ft range for a type at a finish level, rounded to ₹50. */
export function finishRate(
  r: { lo: number; hi: number },
  finish: FinishKey,
): { lo: number; hi: number } {
  const m = FINISHES[finish].mult;
  const round = (v: number) => Math.round((v * m) / 50) * 50;
  return { lo: round(r.lo), hi: round(r.hi) };
}

/**
 * `rates` defaults to the built-in table; the homepage passes the owner's rates from the DB.
 * `finish` scales them (Standard leaves them as they are) and adds finishing time.
 */
export function estimate(
  type: RateKey,
  area: number,
  rates: RateTable = RATES,
  finish: FinishKey = "Standard",
): Estimate {
  const r = rates[type];
  const fr = finish === "Standard" ? r : finishRate(r, finish);
  const rawLo = area * fr.lo,
    rawHi = area * fr.hi;
  return {
    rawLo,
    rawHi,
    lo: atLeastMin(rawLo),
    hi: atLeastMin(rawHi),
    months: Math.round(r.base + (area / 1000) * r.perK) + FINISHES[finish].extraMonths,
    underMin: rawLo < MIN_BUDGET,
  };
}

/**
 * The top of the budget bar: the largest estimate these rates can give (biggest area at the
 * highest finish), rounded up to the next ₹50 L. Fixed per rate table, so the bar doesn't
 * rescale while the visitor plays with the controls.
 */
export function budgetScaleMax(rates: RateTable = RATES): number {
  const top = Math.max(...Object.values(rates).map((r) => AREA_MAX * finishRate(r, "Luxury").hi));
  return Math.ceil(top / 5e6) * 5e6;
}

/** ₹ amount in lakhs below ₹1 Cr, in crores (up to two decimals) from there. */
export const inr = (v: number) => {
  const lakhs = Math.round(v / 1e5);
  if (lakhs < 100) return `₹${lakhs} L`;
  return `₹${Number((lakhs / 100).toFixed(2))} Cr`;
};

export const formatRange = (lo: number, hi: number) =>
  lo === hi ? inr(lo) : `${inr(lo)} – ${inr(hi)}`;
