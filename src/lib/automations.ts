/**
 * The automation rules: given a snapshot of the business (leads, quotes, payments,
 * projects) and the time, decide which WhatsApp messages are due. Pure, so it is fully
 * unit-tested; the cron route fetches the rows, calls `planAutomations` and puts the result
 * in the outbox.
 *
 * Every message carries a fixed `dedupeKey` (unique in the outbox), so running the planner
 * every 10 minutes never sends the same message twice. Where a run finds several steps of a
 * sequence due at once (e.g. a payment entered weeks late), only the latest step is sent.
 */
/** Whole rupees reads better in a message than "₹8,40,000.00". */
export const rupees = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Math.round(n));
import type { TemplateName } from "@/lib/message-templates";

export type AutomationKey =
  | "lead_welcome"
  | "lead_followup"
  | "ai_receptionist"
  | "preliminary_quote"
  | "quote_delivery"
  | "quote_chase"
  | "payment_reminders"
  | "payment_receipts"
  | "progress_updates"
  | "milestone_updates"
  | "owner_daily"
  | "after_handover"
  | "site_diary";

export const AUTOMATIONS: { key: AutomationKey; label: string; description: string }[] = [
  {
    key: "lead_welcome",
    label: "Instant lead welcome",
    description: "Thanks every new enquiry on WhatsApp within minutes and asks for plot details.",
  },
  {
    key: "ai_receptionist",
    label: "AI WhatsApp receptionist",
    description:
      "Answers replies 24/7, asks budget, plot and timeline, and hands over to you for prices, complaints or anything unsure.",
  },
  {
    key: "preliminary_quote",
    label: "Instant preliminary estimate",
    description:
      "Estimator enquiries get an indicative estimate link at once, marked final after a site visit.",
  },
  {
    key: "quote_delivery",
    label: "Send quotes to clients",
    description:
      "When you press Send on a quote, the client gets a link to view, download and accept it.",
  },
  {
    key: "quote_chase",
    label: "Quote follow-ups",
    description:
      "Reminds clients who haven't opened or accepted a quote, and before it expires. Expired quotes are marked.",
  },
  {
    key: "lead_followup",
    label: "Lead follow-ups",
    description: "Follows up on day 1, 3 and 7 with enquiries that haven't replied.",
  },
  {
    key: "payment_reminders",
    label: "Payment reminders",
    description: "Before an instalment is due, on the day, and when it is late (+3 and +7 days).",
  },
  {
    key: "payment_receipts",
    label: "Payment thank-you",
    description: "Confirms to the client when an instalment is marked paid.",
  },
  {
    key: "progress_updates",
    label: "Weekly progress to clients",
    description:
      "Every Saturday, an AI summary of the week's site updates (shown to the client) with the portal link.",
  },
  {
    key: "milestone_updates",
    label: "Stage completed messages",
    description: "Tells the client when a stage such as the roof slab is completed.",
  },
  {
    key: "owner_daily",
    label: "Your 8 AM summary",
    description: "New and hot leads, quotes viewed, payments due, late sites and chats waiting.",
  },
  {
    key: "after_handover",
    label: "After handover",
    description:
      "Google review request, a referral request after a month, and warranty check-ins at 6 and 12 months.",
  },
  {
    key: "site_diary",
    label: "Supervisor updates on WhatsApp",
    description:
      "Your supervisors send a voice note, message or photos; it becomes a site-diary entry, and material requests or problems alert you.",
  },
];

export type AutomationSettings = {
  master_enabled: boolean;
  automations: Partial<Record<AutomationKey, { enabled?: boolean }>>;
  /** "HH:MM" in India time. */
  quiet_start: string;
  quiet_end: string;
  owner_phone: string | null;
};

/** Every automation is on unless switched off; nothing is sent while the master is off. */
export function isEnabled(s: AutomationSettings, key: AutomationKey) {
  return s.master_enabled && s.automations[key]?.enabled !== false;
}

// ---------- time (India has no daylight saving: a fixed +05:30) ----------
const IST_MS = 330 * 60_000;
const DAY = 86_400_000;
/** Overdue reminders stop after this, so switching automations on never sends a burst for old dues. */
export const MAX_OVERDUE_DAYS = 30;
const istParts = (d: Date) => {
  const t = new Date(d.getTime() + IST_MS);
  return {
    day: t.toISOString().slice(0, 10),
    minutes: t.getUTCHours() * 60 + t.getUTCMinutes(),
    weekday: t.getUTCDay(), // 0 = Sunday
  };
};
const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
/** The India calendar day of a moment, "YYYY-MM-DD". */
export const istDay = (d: Date) => istParts(d).day;
/** Whole India calendar days from `fromIso` (a timestamp or a "YYYY-MM-DD") to `now`. */
export function istDaysSince(fromIso: string, now: Date) {
  const from = fromIso.length === 10 ? fromIso : istDay(new Date(fromIso));
  return Math.round(
    (Date.parse(`${istDay(now)}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY,
  );
}

export function inQuietHours(now: Date, quietStart: string, quietEnd: string) {
  const m = istParts(now).minutes,
    a = toMinutes(quietStart),
    b = toMinutes(quietEnd);
  if (a === b) return false;
  return a < b ? m >= a && m < b : m >= a || m < b;
}

/** `now` if messaging is allowed now, otherwise the moment quiet hours end. */
export function nextSendTime(now: Date, quietStart: string, quietEnd: string): Date {
  if (!inQuietHours(now, quietStart, quietEnd)) return now;
  const p = istParts(now);
  const end = toMinutes(quietEnd);
  const addDays = p.minutes >= end ? 1 : 0;
  const ms = Date.parse(`${p.day}T00:00:00Z`) + addDays * DAY + end * 60_000 - IST_MS;
  return new Date(ms);
}

const fmtDay = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

// ---------- input and output ----------
export type PlannerInput = {
  now: Date;
  settings: AutomationSettings;
  /** Public site address, for links in messages, e.g. "https://vinodconstructions.in". */
  siteUrl: string;
  googleReviewUrl: string | null;
  leads: {
    id: string;
    name: string;
    phone: string;
    project_type: string;
    status: string;
    created_at: string;
    opted_out: boolean;
    /** Where the enquiry came from (form, estimator, whatsapp, …). */
    source?: string;
    /** They have written back to us on WhatsApp. */
    replied: boolean;
  }[];
  quotes: {
    id: string;
    quote_number: string;
    client_name: string;
    client_phone: string;
    status: string;
    sent_at: string | null;
    valid_until: string | null;
    lead_id: string | null;
    link: { token: string; viewed_at: string | null; preliminary: boolean } | null;
  }[];
  payments: {
    id: string;
    project_id: string;
    project_title: string;
    client_name: string;
    client_phone: string | null;
    label: string;
    amount: number;
    due_date: string | null;
    paid_on: string | null;
  }[];
  projects: {
    id: string;
    title: string;
    stage: string;
    client_name: string;
    client_phone: string | null;
    /** Diary entries shown to the client in the last 7 days. */
    visible_updates_7d: number;
    /** When the Handover milestone was completed, "YYYY-MM-DD". */
    handed_over_on: string | null;
    completed_milestones: { stage: string; title: string; completed_on: string }[];
  }[];
  /** Counts for the owner's morning summary (worked out by the caller). */
  summary: {
    newLeads: number;
    hotLeads: number;
    quotesViewed: number;
    paymentsDue: number;
    sitesBehind: number;
    chatsWaiting: number;
  };
};

export type PlannedMessage = {
  automation: AutomationKey;
  dedupeKey: string;
  toPhone: string;
  toName: string;
  template: TemplateName;
  params: string[];
  scheduledFor: Date;
  leadId?: string;
  quoteId?: string;
  projectId?: string;
  paymentId?: string;
  /** Param index (0-based) the caller fills with an AI-written text before sending. */
  aiParam?: { index: number; kind: "progress_summary"; projectId: string };
};

export type Plan = { messages: PlannedMessage[]; expireQuoteIds: string[] };

const quoteUrl = (site: string, token: string) => `${site.replace(/\/$/, "")}/q/${token}`;
const portalUrl = (site: string) => `${site.replace(/\/$/, "")}/portal`;
const adminUrl = (site: string) => `${site.replace(/\/$/, "")}/admin`;
const firstName = (n: string) => n.trim().split(/\s+/)[0] || n;

/** Most advanced step of a sequence that is due: steps sorted by `after` ascending. */
function latestStep<T extends { after: number }>(steps: T[], age: number) {
  let hit: T | null = null;
  for (const s of steps) if (age >= s.after) hit = s;
  return hit;
}

export function planAutomations(input: PlannerInput): Plan {
  const { now, settings: s, siteUrl } = input;
  const at = nextSendTime(now, s.quiet_start, s.quiet_end);
  const out: PlannedMessage[] = [];
  const expireQuoteIds: string[] = [];
  const on = (k: AutomationKey) => isEnabled(s, k);
  const today = istDay(now);

  // Leads: welcome (a backstop in case the instant one failed) and follow-ups.
  for (const l of input.leads) {
    if (l.opted_out || !l.phone) continue;
    const age = istDaysSince(l.created_at, now);
    const name = firstName(l.name);
    const type = l.project_type.toLowerCase();
    // a WhatsApp chat is already a conversation, and an estimator lead got its estimate instead
    if (on("lead_welcome") && age <= 2 && l.status === "new" && l.source !== "whatsapp") {
      out.push({
        automation: "lead_welcome",
        dedupeKey: `lead_welcome:${l.id}`,
        toPhone: l.phone,
        toName: l.name,
        template: "lead_welcome",
        params: [name, type],
        scheduledFor: at,
        leadId: l.id,
      });
    }
    if (on("lead_followup") && !l.replied && (l.status === "new" || l.status === "contacted")) {
      const step = latestStep(
        [
          { after: 1, n: 1 },
          { after: 3, n: 3 },
          { after: 7, n: 7 },
        ],
        age,
      );
      if (step && age <= 10) {
        out.push({
          automation: "lead_followup",
          dedupeKey: `lead_followup:${l.id}:${step.n}`,
          toPhone: l.phone,
          toName: l.name,
          template: "lead_followup",
          params: [name, type],
          scheduledFor: at,
          leadId: l.id,
        });
      }
    }
  }

  // Quotes: chase unopened / undecided ones, warn before expiry, expire after.
  const optedOutLeads = new Set(input.leads.filter((l) => l.opted_out).map((l) => l.id));
  for (const q of input.quotes) {
    if (q.status !== "sent") continue;
    const left = q.valid_until ? -istDaysSince(q.valid_until, now) : null;
    if (left !== null && left < 0) {
      if (on("quote_chase")) expireQuoteIds.push(q.id);
      continue;
    }
    // a preliminary estimate can't be accepted online, so it gets no "please accept" reminders
    if (!on("quote_chase") || !q.link || q.link.preliminary || !q.client_phone) continue;
    if (q.lead_id && optedOutLeads.has(q.lead_id)) continue;
    const url = quoteUrl(siteUrl, q.link.token);
    const name = firstName(q.client_name);
    const base = {
      automation: "quote_chase" as const,
      toPhone: q.client_phone,
      toName: q.client_name,
      scheduledFor: at,
      quoteId: q.id,
      ...(q.lead_id ? { leadId: q.lead_id } : {}),
    };
    if (left !== null && left <= 2) {
      out.push({
        ...base,
        dedupeKey: `quote_expiring:${q.id}`,
        template: "quote_expiring",
        params: [name, q.quote_number, fmtDay(q.valid_until!), url],
      });
      continue;
    }
    const waited = q.sent_at ? istDaysSince(q.sent_at, now) : 0;
    if (!q.link.viewed_at && waited >= 3) {
      out.push({
        ...base,
        dedupeKey: `quote_unopened:${q.id}`,
        template: "quote_reminder",
        params: [name, q.quote_number, url],
      });
    } else if (q.link.viewed_at && waited >= 7) {
      out.push({
        ...base,
        dedupeKey: `quote_undecided:${q.id}`,
        template: "quote_reminder",
        params: [name, q.quote_number, url],
      });
    }
  }

  // Payments: before, on the day, late; thank-you when paid.
  for (const p of input.payments) {
    if (!p.client_phone) continue;
    const name = firstName(p.client_name);
    const base = {
      toPhone: p.client_phone,
      toName: p.client_name,
      scheduledFor: at,
      projectId: p.project_id,
      paymentId: p.id,
    };
    if (p.paid_on) {
      if (on("payment_receipts") && istDaysSince(p.paid_on, now) <= 3) {
        out.push({
          ...base,
          automation: "payment_receipts",
          dedupeKey: `payment_paid:${p.id}`,
          template: "payment_received",
          params: [name, rupees(p.amount), p.label, p.project_title],
        });
      }
      continue;
    }
    if (!on("payment_reminders") || !p.due_date) continue;
    const daysLeft = -istDaysSince(p.due_date, now);
    const params = [
      name,
      p.label,
      rupees(p.amount),
      p.project_title,
      fmtDay(p.due_date),
      portalUrl(siteUrl),
    ];
    if (daysLeft < -MAX_OVERDUE_DAYS) continue; // old arrears: the owner handles these by phone
    if (daysLeft < 0) {
      const step = latestStep(
        [
          { after: 1, n: 1 },
          { after: 3, n: 3 },
          { after: 7, n: 7 },
        ],
        -daysLeft,
      );
      if (step) {
        out.push({
          ...base,
          automation: "payment_reminders",
          dedupeKey: `payment_late:${p.id}:${step.n}`,
          template: "payment_overdue",
          params,
        });
      }
    } else if (daysLeft === 0) {
      out.push({
        ...base,
        automation: "payment_reminders",
        dedupeKey: `payment_today:${p.id}`,
        template: "payment_upcoming",
        params,
      });
    } else if (daysLeft <= 3) {
      out.push({
        ...base,
        automation: "payment_reminders",
        dedupeKey: `payment_soon:${p.id}`,
        template: "payment_upcoming",
        params,
      });
    }
  }

  // Projects: weekly progress, stage completed, after handover.
  const saturdayMorning = istParts(now).weekday === 6 && istParts(now).minutes >= 10 * 60;
  for (const pr of input.projects) {
    if (!pr.client_phone) continue;
    const name = firstName(pr.client_name);
    const base = {
      toPhone: pr.client_phone,
      toName: pr.client_name,
      scheduledFor: at,
      projectId: pr.id,
    };
    if (
      on("progress_updates") &&
      saturdayMorning &&
      pr.visible_updates_7d > 0 &&
      !pr.handed_over_on
    ) {
      out.push({
        ...base,
        automation: "progress_updates",
        dedupeKey: `progress:${pr.id}:${today}`,
        template: "progress_update",
        params: [name, pr.title, "", portalUrl(siteUrl)],
        aiParam: { index: 2, kind: "progress_summary", projectId: pr.id },
      });
    }
    if (on("milestone_updates")) {
      for (const m of pr.completed_milestones) {
        if (m.stage === "Handover" || istDaysSince(m.completed_on, now) > 3) continue;
        out.push({
          ...base,
          automation: "milestone_updates",
          dedupeKey: `milestone:${pr.id}:${m.stage}`,
          template: "milestone_done",
          params: [name, m.title, pr.title, portalUrl(siteUrl)],
        });
      }
    }
    if (on("after_handover") && pr.handed_over_on) {
      const since = istDaysSince(pr.handed_over_on, now);
      if (since >= 1 && since <= 14 && input.googleReviewUrl) {
        out.push({
          ...base,
          automation: "after_handover",
          dedupeKey: `review:${pr.id}`,
          template: "review_request",
          params: [name, input.googleReviewUrl],
        });
      }
      if (since >= 30 && since <= 45) {
        out.push({
          ...base,
          automation: "after_handover",
          dedupeKey: `referral:${pr.id}`,
          template: "referral_offer",
          params: [name, pr.title],
        });
      }
      for (const w of [
        { from: 182, to: 200, label: "6 months", key: "6m" },
        { from: 365, to: 383, label: "a year", key: "12m" },
      ]) {
        if (since >= w.from && since <= w.to) {
          out.push({
            ...base,
            automation: "after_handover",
            dedupeKey: `warranty:${pr.id}:${w.key}`,
            template: "warranty_checkin",
            params: [name, w.label, pr.title],
          });
        }
      }
    }
  }

  // The owner's morning summary, once a day from 08:00.
  if (on("owner_daily") && s.owner_phone && istParts(now).minutes >= 8 * 60) {
    const c = input.summary;
    out.push({
      automation: "owner_daily",
      dedupeKey: `owner_daily:${today}`,
      toPhone: s.owner_phone,
      toName: "Owner",
      template: "owner_daily",
      params: [
        String(c.newLeads),
        String(c.hotLeads),
        String(c.quotesViewed),
        String(c.paymentsDue),
        String(c.sitesBehind),
        String(c.chatsWaiting),
        adminUrl(siteUrl),
      ],
      scheduledFor: now,
    });
  }

  return { messages: out, expireQuoteIds };
}

/** STOP / UNSUBSCRIBE (and the Telugu "ఆపు", Hindi "बंद") opt a contact out of messages. */
export function isOptOut(text: string) {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[.!]+$/, "");
  return ["stop", "unsubscribe", "stop messages", "ఆపు", "బంద్", "बंद", "रुको"].includes(t);
}

/** Messages that must go to a person rather than the AI. */
export function needsOwner(text: string) {
  return /\b(owner|manager|complain|complaint|refund|legal|lawyer|police|cheat|fraud|angry|worst|discount|negotiat|lowest|final price|best price|call me)\b/i.test(
    text,
  );
}
