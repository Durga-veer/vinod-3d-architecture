import { describe, expect, it } from "vitest";
import { MAX_BUDGET, MIN_BUDGET } from "@/config/site";
import { estimate, formatRange, inr } from "./estimate";

describe("estimate", () => {
  it("multiplies area by the type's rate range", () => {
    const e = estimate("Commercial", 2000);
    expect(e.rawLo).toBe(2000 * 2200);
    expect(e.rawHi).toBe(2000 * 3000);
    expect(e.lo).toBe(44e5);
    expect(e.hi).toBe(60e5);
    expect(e.overCap).toBe(false);
    expect(e.underMin).toBe(false);
  });

  it("caps the upper bound at ₹1 Cr and flags it", () => {
    const e = estimate("Villa", 6000); // 1.56–2.04 Cr raw
    expect(e.lo).toBe(MAX_BUDGET);
    expect(e.hi).toBe(MAX_BUDGET);
    expect(e.overCap).toBe(true);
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

  it("always stays inside ₹25 L – ₹1 Cr", () => {
    for (const t of ["Villa", "Commercial", "Apartment", "Renovation"] as const)
      for (let a = 1000; a <= 6000; a += 100) {
        const e = estimate(t, a);
        expect(e.lo).toBeGreaterThanOrEqual(MIN_BUDGET);
        expect(e.hi).toBeLessThanOrEqual(MAX_BUDGET);
        expect(e.lo).toBeLessThanOrEqual(e.hi);
      }
  });
});

describe("formatting", () => {
  it("formats lakhs and the crore cap", () => {
    expect(inr(78e5)).toBe("₹78 L");
    expect(inr(1e7)).toBe("₹1 Cr");
  });

  it("collapses equal bounds to one value", () => {
    expect(formatRange(25e5, 25e5)).toBe("₹25 L");
    expect(formatRange(78e5, 1e7)).toBe("₹78 L – ₹1 Cr");
  });
});
