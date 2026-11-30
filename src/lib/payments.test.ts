import { describe, expect, it } from "vitest";
import { fitWithin } from "./image-resize";
import {
  buildSchedule,
  DEFAULT_PLAN,
  paymentState,
  paymentSummary,
  stageProgress,
  storyProgressFor,
} from "./payments";

describe("buildSchedule", () => {
  it("splits the contract by the default stage plan and adds up exactly", () => {
    const s = buildSchedule(10502000);
    expect(s).toHaveLength(DEFAULT_PLAN.length);
    expect(s[0]).toMatchObject({ stage: "Site marking", amount: 1050200 });
    expect(s.reduce((t, l) => t + l.amount, 0)).toBe(10502000);
  });

  it("puts the rounding remainder on the last instalment", () => {
    const s = buildSchedule(100, [
      { stage: "Foundation", label: "a", percent: 1 },
      { stage: "Structure", label: "b", percent: 1 },
      { stage: "Handover", label: "c", percent: 1 },
    ]);
    expect(s.map((l) => l.amount)).toEqual([33, 33, 34]);
  });

  it("normalises plans that don't total 100%", () => {
    const s = buildSchedule(1000, [
      { stage: "Foundation", label: "a", percent: 30 },
      { stage: "Handover", label: "b", percent: 30 },
    ]);
    expect(s.map((l) => l.amount)).toEqual([500, 500]);
  });

  it("returns nothing for a zero or negative contract", () => {
    expect(buildSchedule(0)).toEqual([]);
    expect(buildSchedule(-5)).toEqual([]);
  });
});

describe("paymentState", () => {
  const today = new Date("2026-12-10T15:30:00Z");
  it("classifies by paid / due date", () => {
    expect(paymentState({ amount: 1, due_date: "2026-12-01", paid_on: "2026-12-02" }, today)).toBe(
      "paid",
    );
    expect(paymentState({ amount: 1, due_date: "2026-12-09", paid_on: null }, today)).toBe(
      "overdue",
    );
    expect(paymentState({ amount: 1, due_date: "2026-12-10", paid_on: null }, today)).toBe(
      "due-soon",
    );
    expect(paymentState({ amount: 1, due_date: "2026-12-17", paid_on: null }, today)).toBe(
      "due-soon",
    );
    expect(paymentState({ amount: 1, due_date: "2026-12-18", paid_on: null }, today)).toBe(
      "upcoming",
    );
    expect(paymentState({ amount: 1, due_date: null, paid_on: null }, today)).toBe("unscheduled");
  });
});

describe("paymentSummary", () => {
  it("totals paid, outstanding and overdue", () => {
    const today = new Date("2026-12-10T00:00:00Z");
    const s = paymentSummary(
      [
        { amount: 100000, due_date: "2026-11-01", paid_on: "2026-11-01" },
        { amount: 300000, due_date: "2026-12-01", paid_on: null },
        { amount: 600000, due_date: "2027-01-15", paid_on: null },
      ],
      today,
    );
    expect(s).toEqual({
      total: 1000000,
      paid: 100000,
      outstanding: 900000,
      overdue: 300000,
      paidPercent: 10,
    });
  });

  it("handles no payments", () => {
    expect(paymentSummary([]).paidPercent).toBe(0);
  });
});

describe("stageProgress", () => {
  it("maps the seven stages to percentages", () => {
    expect(stageProgress("Site marking")).toBe(14);
    expect(stageProgress("Structure")).toBe(57);
    expect(stageProgress("Handover")).toBe(100);
    expect(stageProgress("Unknown")).toBe(0);
  });
});

describe("storyProgressFor", () => {
  it("places each stage inside its slice of the 3D story", () => {
    expect(storyProgressFor("Site marking")).toBeCloseTo(0.064);
    expect(storyProgressFor("Brickwork")).toBeCloseTo(0.36);
    expect(storyProgressFor("Handover")).toBe(1);
    expect(storyProgressFor("Unknown")).toBe(0);
  });

  it("never goes backwards as the build advances", () => {
    const seq = [
      "Site marking",
      "Foundation",
      "Brickwork",
      "Structure",
      "Finishing",
      "Landscaping",
      "Handover",
    ].map(storyProgressFor);
    expect([...seq].sort((a, b) => a - b)).toEqual(seq);
  });
});

describe("fitWithin", () => {
  it("scales the long edge down to the limit, keeping the aspect ratio", () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 1920, height: 1440 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 1440, height: 1920 });
  });

  it("never upscales small photos", () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("guards against empty dimensions", () => {
    expect(fitWithin(0, 100)).toEqual({ width: 0, height: 0 });
  });
});
