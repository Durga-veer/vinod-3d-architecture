import { MAX_BUDGET, MIN_BUDGET, RATES, type RateKey } from "@/config/site";

export type Estimate = {
  /** Unclamped area × rate. */
  rawLo: number;
  rawHi: number;
  /** Clamped to the ₹25 L – ₹1 Cr range the business works in. */
  lo: number;
  hi: number;
  months: number;
  /** The unclamped upper bound went past ₹1 Cr. */
  overCap: boolean;
  /** The unclamped lower bound fell under ₹25 L. */
  underMin: boolean;
};

const clamp = (v: number) => Math.min(MAX_BUDGET, Math.max(MIN_BUDGET, v));

/** `rates` defaults to the built-in table; the homepage passes the owner's rates from the DB. */
export function estimate(
  type: RateKey,
  area: number,
  rates: Record<RateKey, { lo: number; hi: number; base: number; perK: number }> = RATES,
): Estimate {
  const r = rates[type];
  const rawLo = area * r.lo,
    rawHi = area * r.hi;
  return {
    rawLo,
    rawHi,
    lo: clamp(rawLo),
    hi: clamp(rawHi),
    months: Math.round(r.base + (area / 1000) * r.perK),
    overCap: rawHi > MAX_BUDGET,
    underMin: rawLo < MIN_BUDGET,
  };
}

/** ₹ amount in lakhs, or "₹1 Cr" at the cap. */
export const inr = (v: number) => (v >= 1e7 ? "₹1 Cr" : `₹${Math.round(v / 1e5)} L`);

export const formatRange = (lo: number, hi: number) =>
  lo === hi ? inr(lo) : `${inr(lo)} – ${inr(hi)}`;
