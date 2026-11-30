import { describe, expect, it } from "vitest";
import {
  amountInWords,
  formatINR,
  indianNumberWords,
  lineAmount,
  quoteTotals,
  starterLines,
} from "./quote-math";

describe("quote totals", () => {
  const items = [
    { quantity: 3000, rate: 2950 }, // 88,50,000
    { quantity: 1, rate: 125000 }, // 1,25,000
  ];

  it("adds lines, applies discount, then GST on the discounted amount", () => {
    const t = quoteTotals(items, { gstPercent: 18, discount: 75000 });
    expect(t.subtotal).toBe(8975000);
    expect(t.discount).toBe(75000);
    expect(t.taxable).toBe(8900000);
    expect(t.gst).toBe(1602000);
    expect(t.total).toBe(10502000);
  });

  it("never lets the discount exceed the subtotal or go negative", () => {
    expect(quoteTotals(items, { gstPercent: 18, discount: 1e9 }).total).toBe(0);
    expect(quoteTotals(items, { gstPercent: 0, discount: -500 }).total).toBe(8975000);
  });

  it("rounds every step to paise", () => {
    expect(lineAmount({ quantity: 2.5, rate: 333.33 })).toBe(833.33);
    const t = quoteTotals([{ quantity: 1, rate: 100.01 }], { gstPercent: 18, discount: 0 });
    expect(t.gst).toBe(18);
    expect(t.total).toBe(118.01);
  });

  it("handles an empty quote", () => {
    expect(quoteTotals([], { gstPercent: 18, discount: 0 })).toEqual({
      subtotal: 0,
      discount: 0,
      taxable: 0,
      gst: 0,
      total: 0,
    });
  });
});

describe("indian formatting", () => {
  it("groups digits the Indian way", () => {
    expect(formatINR(1234567.5)).toBe("₹12,34,567.50");
  });

  it("spells whole numbers in crore / lakh / thousand", () => {
    expect(indianNumberWords(0)).toBe("Zero");
    expect(indianNumberWords(45)).toBe("Forty-Five");
    expect(indianNumberWords(2500000)).toBe("Twenty-Five Lakh");
    expect(indianNumberWords(10000000)).toBe("One Crore");
    expect(indianNumberWords(1050000000)).toBe("One Hundred Five Crore");
    expect(indianNumberWords(1234567)).toBe(
      "Twelve Lakh Thirty-Four Thousand Five Hundred Sixty-Seven",
    );
  });

  it("writes the rupee line printed under the total", () => {
    expect(amountInWords(1234567.5)).toBe(
      "Rupees Twelve Lakh Thirty-Four Thousand Five Hundred Sixty-Seven and Fifty Paise Only",
    );
    expect(amountInWords(10502000)).toBe("Rupees One Crore Five Lakh Two Thousand Only");
    expect(amountInWords(0)).toBe("Rupees Zero Only");
  });
});

describe("starter lines", () => {
  it("prices the built-up area at the rate card midpoint, rounded to ₹10", () => {
    const [line] = starterLines("Villa", 3000, { lo: 2600, hi: 3400, base: 8, perK: 1.3 });
    expect(line).toMatchObject({ unit: "sq ft", quantity: 3000, rate: 3000 });
    expect(line?.description).toMatch(/^Construction of villa/);
  });
});
