import { describe, expect, it } from "vitest";
import { MIN_BUDGET } from "@/config/site";
import { budgetScaleMax, estimate, finishRate, formatRange, inr } from "./estimate";

describe("estimate", () => {
  it("multiplies area by the type's rate range", () => {
    const e = estimate("Commercial", 2000);
    expect(e.rawLo).toBe(2000 * 2200);
    expect(e.rawHi).toBe(2000 * 3000);
    expect(e.lo).toBe(44e5);
    expect(e.hi).toBe(60e5);
    expect(e.underMin).toBe(false);
  });

  it("has no upper limit", () => {
    const e = estimate("Villa", 6000);
    expect(e.lo).toBe(6000 * 2600); // ₹1.56 Cr
    expect(e.hi).toBe(6000 * 3400); // ₹2.04 Cr
    expect(formatRange(e.lo, e.hi)).toBe("₹1.56 Cr – ₹2.04 Cr");
  });

  it("raises the lower bound to ₹25 L and flags it", () => {
    const e = estimate("Renovation", 1000); // 10–17 L raw
    expect(e.lo).toBe(MIN_BUDGET);
    expect(e.hi).toBe(MIN_BUDGET);
    expect(e.underMin).toBe(true);
  });

  it("derives the timeline from base months plus area", () => {
    expect(estimate("Villa", 3000).months).toBe(Math.round(8 + 3 * 1.3));
    expect(estimate("Renovation", 1000).months).toBe(4);
  });

  it("always starts at ₹25 L and fits the budget bar", () => {
    const top = budgetScaleMax();
    for (const t of ["Villa", "Commercial", "Apartment", "Renovation"] as const)
      for (const f of ["Standard", "Premium", "Luxury"] as const)
        for (let a = 1000; a <= 6000; a += 100) {
          const e = estimate(t, a, undefined, f);
          expect(e.lo).toBeGreaterThanOrEqual(MIN_BUDGET);
          expect(e.hi).toBeLessThanOrEqual(top);
          expect(e.lo).toBeLessThanOrEqual(e.hi);
        }
  });

  it("rounds the bar's top up to the next ₹50 L", () => {
    // largest: 6,000 sq ft villa at Luxury, 3,400 × 1.5 = ₹5,100/sq ft → ₹3.06 Cr
    expect(budgetScaleMax()).toBe(3.5e7);
  });
});

describe("finish levels", () => {
  it("leaves Standard at the plain rate", () => {
    expect(estimate("Commercial", 2000, undefined, "Standard")).toEqual(
      estimate("Commercial", 2000),
    );
  });

  it("scales the rate and adds finishing time for higher finishes", () => {
    const base = estimate("Apartment", 1500);
    const prem = estimate("Apartment", 1500, undefined, "Premium");
    const lux = estimate("Apartment", 1500, undefined, "Luxury");
    expect(prem.rawLo).toBe(1500 * 2400);
    expect(lux.rawHi).toBe(1500 * 4050);
    expect(prem.months).toBe(base.months + 1);
    expect(lux.months).toBe(base.months + 2);
  });

  it("rounds finish rates to ₹50", () => {
    expect(finishRate({ lo: 2630, hi: 3410 }, "Premium")).toEqual({ lo: 3150, hi: 4100 });
  });
});

describe("formatting", () => {
  it("formats lakhs, then crores with up to two decimals", () => {
    expect(inr(78e5)).toBe("₹78 L");
    expect(inr(1e7)).toBe("₹1 Cr");
    expect(inr(1.5e7)).toBe("₹1.5 Cr");
    expect(inr(2.04e7)).toBe("₹2.04 Cr");
    // 99.6 L rounds up into crores rather than showing "₹100 L"
    expect(inr(99.6e5)).toBe("₹1 Cr");
  });

  it("collapses equal bounds to one value", () => {
    expect(formatRange(25e5, 25e5)).toBe("₹25 L");
    expect(formatRange(78e5, 1e7)).toBe("₹78 L – ₹1 Cr");
  });
});
