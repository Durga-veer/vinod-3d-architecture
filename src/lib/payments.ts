/**
 * Stage-linked payment schedules (pure; shared by the admin screens, the client portal
 * and tests). Amounts are whole rupees: any rounding remainder lands on the last
 * instalment so the schedule always adds up to the contract value exactly.
 */

/** Same seven stages as the 3D story, the portal and the `stage` CHECK constraints. */
export const STAGES = [
  "Site marking",
  "Foundation",
  "Brickwork",
  "Structure",
  "Finishing",
  "Landscaping",
  "Handover",
] as const;
export type Stage = (typeof STAGES)[number];

/** A common stage-linked plan for residential work; the admin edits it per project. */
export const DEFAULT_PLAN: { stage: Stage; label: string; percent: number }[] = [
  { stage: "Site marking", label: "Advance on signing the agreement", percent: 10 },
  { stage: "Foundation", label: "On completion of foundation and plinth", percent: 15 },
  { stage: "Brickwork", label: "On completion of brickwork", percent: 20 },
  { stage: "Structure", label: "On casting of the roof slab", percent: 20 },
  { stage: "Finishing", label: "On completion of plastering and flooring", percent: 20 },
  { stage: "Landscaping", label: "On completion of external works", percent: 10 },
  { stage: "Handover", label: "On handover of keys", percent: 5 },
];

export type ScheduleLine = { stage: Stage; label: string; amount: number };

export function buildSchedule(
  contractValue: number,
  plan: { stage: Stage; label: string; percent: number }[] = DEFAULT_PLAN,
): ScheduleLine[] {
  const total = Math.max(0, Math.round(contractValue));
  const pctSum = plan.reduce((s, p) => s + p.percent, 0);
  if (!plan.length || total === 0 || pctSum <= 0) return [];
  let allocated = 0;
  return plan.map((p, i) => {
    const amount =
      i === plan.length - 1 ? total - allocated : Math.round((total * p.percent) / pctSum);
    allocated += amount;
    return { stage: p.stage, label: p.label, amount };
  });
}

export type PaymentRow = {
  amount: number;
  due_date: string | null;
  paid_on: string | null;
};
export type PaymentState = "paid" | "overdue" | "due-soon" | "upcoming" | "unscheduled";

const DUE_SOON_DAYS = 7;
const dayStart = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
const isoDay = (s: string) => Date.parse(`${s}T00:00:00Z`);

/** `today` is injectable so tests (and the server) get stable answers. */
export function paymentState(row: PaymentRow, today: Date = new Date()): PaymentState {
  if (row.paid_on) return "paid";
  if (!row.due_date) return "unscheduled";
  const days = (isoDay(row.due_date) - dayStart(today)) / 86_400_000;
  if (days < 0) return "overdue";
  if (days <= DUE_SOON_DAYS) return "due-soon";
  return "upcoming";
}

export type PaymentSummary = {
  total: number;
  paid: number;
  outstanding: number;
  overdue: number;
  /** 0–100, for progress bars. */
  paidPercent: number;
};

export function paymentSummary(rows: PaymentRow[], today: Date = new Date()): PaymentSummary {
  let total = 0,
    paid = 0,
    overdue = 0;
  for (const r of rows) {
    total += r.amount;
    const s = paymentState(r, today);
    if (s === "paid") paid += r.amount;
    else if (s === "overdue") overdue += r.amount;
  }
  return {
    total,
    paid,
    outstanding: total - paid,
    overdue,
    paidPercent: total > 0 ? Math.round((paid / total) * 100) : 0,
  };
}

/**
 * Where each stage begins in the homepage 3D story (keep in sync with STAGES in
 * components/Scene3D.tsx). Used to show a client's villa at its real build stage.
 */
const STORY_STAGE_START = [0, 0.08, 0.2, 0.4, 0.64, 0.8, 0.91] as const;

/** 3D story progress for a project in `stage`: most of that stage's work shown built. */
export function storyProgressFor(stage: string) {
  const i = STAGES.indexOf(stage as Stage);
  if (i < 0) return 0;
  if (i === STAGES.length - 1) return 1; // handover: finished villa, lights on
  const a = STORY_STAGE_START[i]!,
    b = STORY_STAGE_START[i + 1]!;
  return a + (b - a) * 0.8;
}

/** How far along the build is, by stage, for the portal progress bar and the 3D view. */
export function stageProgress(stage: string) {
  const i = STAGES.indexOf(stage as Stage);
  return i < 0 ? 0 : Math.round(((i + 1) / STAGES.length) * 100);
}
