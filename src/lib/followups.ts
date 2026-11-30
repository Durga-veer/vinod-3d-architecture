/**
 * The admin's "Today" list: everything that needs a human nudge, most urgent first.
 * Pure: the server function fetches the rows, this decides what's worth showing.
 */
import { paymentState } from "@/lib/payments";
import { formatINR } from "@/lib/quote-math";

export type FollowUpKind =
  | "lead-unanswered"
  | "lead-stalled"
  | "quote-chase"
  | "quote-lapsed"
  | "payment-overdue"
  | "payment-due"
  | "stage-behind";

export type FollowUp = {
  kind: FollowUpKind;
  /** 3 = act today, 2 = this week, 1 = keep an eye on it */
  priority: 1 | 2 | 3;
  title: string;
  detail: string;
  /** In-app record to open. */
  link: { to: "/admin/quotes/$id" | "/admin/projects/$id"; id: string } | null;
  /** Prefilled WhatsApp nudge, when there's someone to message. */
  whatsapp: { phone: string; text: string } | null;
};

export type FollowUpInput = {
  leads: {
    id: string;
    name: string;
    phone: string;
    project_type: string;
    status: string;
    created_at: string;
  }[];
  quotes: {
    id: string;
    quote_number: string;
    client_name: string;
    client_phone: string;
    status: string;
    sent_at: string | null;
    valid_until: string | null;
  }[];
  payments: {
    id: string;
    project_id: string;
    project_title: string;
    client_phone: string | null;
    label: string;
    amount: number;
    due_date: string | null;
    paid_on: string | null;
  }[];
  milestones: {
    project_id: string;
    project_title: string;
    project_stage: string;
    title: string;
    planned_date: string | null;
    completed_on: string | null;
  }[];
};

const DAY = 86_400_000;
const dayStart = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
const daysSince = (iso: string, today: Date) =>
  Math.floor((dayStart(today) - dayStart(new Date(iso))) / DAY);
const daysUntil = (isoDay: string, today: Date) =>
  Math.round((Date.parse(`${isoDay}T00:00:00Z`) - dayStart(today)) / DAY);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** New enquiries should get a reply within two days; contacted ones a quote within a week. */
export const LEAD_REPLY_DAYS = 2;
export const LEAD_STALL_DAYS = 7;
/** Chase a sent quote after a week of silence. */
export const QUOTE_CHASE_DAYS = 7;

export function buildFollowUps(input: FollowUpInput, today: Date = new Date()): FollowUp[] {
  const out: FollowUp[] = [];

  for (const l of input.leads) {
    const age = daysSince(l.created_at, today);
    if (l.status === "new" && age >= LEAD_REPLY_DAYS) {
      out.push({
        kind: "lead-unanswered",
        priority: age >= 5 ? 3 : 2,
        title: `Reply to ${l.name}`,
        detail: `${l.project_type} enquiry, waiting ${plural(age, "day")} with no reply`,
        link: null,
        whatsapp: {
          phone: l.phone,
          text: `Hi ${l.name}, thank you for your ${l.project_type.toLowerCase()} enquiry with Vinod Constructions. When would be a good time to talk about your plans?`,
        },
      });
    } else if (l.status === "contacted" && age >= LEAD_STALL_DAYS) {
      out.push({
        kind: "lead-stalled",
        priority: 1,
        title: `Send ${l.name} a quote`,
        detail: `Contacted, but no quote after ${plural(age, "day")}`,
        link: null,
        whatsapp: {
          phone: l.phone,
          text: `Hi ${l.name}, following up on your ${l.project_type.toLowerCase()} project. Could you share the plot size and location so we can prepare your quotation?`,
        },
      });
    }
  }

  for (const q of input.quotes) {
    if (q.status !== "sent") continue;
    const lapsed = q.valid_until ? daysUntil(q.valid_until, today) < 0 : false;
    if (lapsed) {
      out.push({
        kind: "quote-lapsed",
        priority: 2,
        title: `${q.quote_number} has passed its validity date`,
        detail: `${q.client_name}: renew it or mark it expired`,
        link: { to: "/admin/quotes/$id", id: q.id },
        whatsapp: null,
      });
      continue;
    }
    const waited = q.sent_at ? daysSince(q.sent_at, today) : 0;
    if (waited >= QUOTE_CHASE_DAYS) {
      out.push({
        kind: "quote-chase",
        priority: waited >= 14 ? 3 : 2,
        title: `Chase ${q.client_name} on ${q.quote_number}`,
        detail: `Sent ${plural(waited, "day")} ago, no decision yet`,
        link: { to: "/admin/quotes/$id", id: q.id },
        whatsapp: {
          phone: q.client_phone,
          text: `Hi ${q.client_name}, just checking whether you had a chance to review quotation ${q.quote_number}. Happy to answer any questions or adjust the scope.`,
        },
      });
    }
  }

  for (const p of input.payments) {
    const state = paymentState(p, today);
    if (state !== "overdue" && state !== "due-soon") continue;
    const d = p.due_date ? daysUntil(p.due_date, today) : 0;
    const overdue = state === "overdue";
    out.push({
      kind: overdue ? "payment-overdue" : "payment-due",
      priority: overdue ? 3 : 1,
      title: `${formatINR(p.amount)} ${overdue ? "overdue" : "due soon"}: ${p.project_title}`,
      detail: overdue
        ? `${p.label}, ${plural(-d, "day")} late`
        : `${p.label}, due ${d === 0 ? "today" : `in ${plural(d, "day")}`}`,
      link: { to: "/admin/projects/$id", id: p.project_id },
      whatsapp: p.client_phone
        ? {
            phone: p.client_phone,
            text: overdue
              ? `Hello, a gentle reminder that the instalment "${p.label}" of ${formatINR(p.amount)} for ${p.project_title} is now due. Please share the payment reference once done. Thank you.`
              : `Hello, the next instalment "${p.label}" of ${formatINR(p.amount)} for ${p.project_title} falls due ${d === 0 ? "today" : `in ${plural(d, "day")}`}.`,
          }
        : null,
    });
  }

  for (const m of input.milestones) {
    if (m.completed_on || !m.planned_date || m.project_stage === "Handover") continue;
    const late = -daysUntil(m.planned_date, today);
    if (late <= 0) continue;
    out.push({
      kind: "stage-behind",
      priority: late >= 14 ? 2 : 1,
      title: `${m.project_title}: ${m.title} is behind plan`,
      detail: `Planned ${plural(late, "day")} ago and not marked complete`,
      link: { to: "/admin/projects/$id", id: m.project_id },
      whatsapp: null,
    });
  }

  return out.sort((a, b) => b.priority - a.priority);
}
