/**
 * WhatsApp message templates. Meta only lets a business start a conversation with
 * pre-approved templates, so every automatic message maps to one of these. The text here
 * is exactly what gets submitted to Meta for approval (docs/automation/whatsapp-templates.md
 * is generated from it) and what the message log shows, with {{n}} filled in.
 */

export type TemplateName =
  | "lead_welcome"
  | "lead_followup"
  | "preliminary_estimate"
  | "quote_ready"
  | "quote_reminder"
  | "quote_expiring"
  | "payment_upcoming"
  | "payment_overdue"
  | "payment_received"
  | "progress_update"
  | "milestone_done"
  | "owner_daily"
  | "owner_alert"
  | "review_request"
  | "referral_offer"
  | "warranty_checkin";

export type Template = {
  /** Meta category: utility messages are cheaper and approved faster than marketing. */
  category: "UTILITY" | "MARKETING";
  /** What each {{n}} is, in order (shown when submitting and checked in tests). */
  params: string[];
  text: string;
};

export const TEMPLATES: Record<TemplateName, Template> = {
  lead_welcome: {
    category: "UTILITY",
    params: ["name", "project type"],
    text: "Hello {{1}}, thank you for contacting Vinod Constructions about your {{2}} project. We will get back to you shortly. To help us prepare, could you share your plot location and size?",
  },
  lead_followup: {
    category: "UTILITY",
    params: ["name", "project type"],
    text: "Hello {{1}}, following up on your {{2}} enquiry with Vinod Constructions. Would you like a free site visit or a call? Just reply here.",
  },
  preliminary_estimate: {
    category: "UTILITY",
    params: ["name", "estimate number", "project type", "amount", "link"],
    text: "Hello {{1}}, here is your preliminary estimate {{2}} for your {{3}} project: {{4}}. It is indicative; the final quotation follows a free site visit. View it here: {{5}}",
  },
  quote_ready: {
    category: "UTILITY",
    params: ["name", "quote number", "total", "link"],
    text: "Hello {{1}}, your quotation {{2}} from Vinod Constructions is ready. Total: {{3}}. You can view, download and accept it here: {{4}}",
  },
  quote_reminder: {
    category: "UTILITY",
    params: ["name", "quote number", "link"],
    text: "Hello {{1}}, a reminder about quotation {{2}} from Vinod Constructions. You can view it here: {{3}}. Reply here with any questions.",
  },
  quote_expiring: {
    category: "UTILITY",
    params: ["name", "quote number", "valid until", "link"],
    text: "Hello {{1}}, quotation {{2}} is valid until {{3}}. View or accept it here: {{4}}",
  },
  payment_upcoming: {
    category: "UTILITY",
    params: ["name", "instalment", "amount", "project", "due date", "link"],
    text: 'Hello {{1}}, the instalment "{{2}}" of {{3}} for {{4}} is due on {{5}}. Details: {{6}}',
  },
  payment_overdue: {
    category: "UTILITY",
    params: ["name", "instalment", "amount", "project", "due date", "link"],
    text: 'Hello {{1}}, a gentle reminder that the instalment "{{2}}" of {{3}} for {{4}} was due on {{5}}. Please share the payment reference once done. Details: {{6}}',
  },
  payment_received: {
    category: "UTILITY",
    params: ["name", "amount", "instalment", "project"],
    text: 'Hello {{1}}, we have received {{2}} for "{{3}}" ({{4}}). Thank you!',
  },
  progress_update: {
    category: "UTILITY",
    params: ["name", "project", "this week's summary", "link"],
    text: "Hello {{1}}, this week at {{2}}: {{3}} See the photos and details: {{4}}",
  },
  milestone_done: {
    category: "UTILITY",
    params: ["name", "milestone", "project", "link"],
    text: "Hello {{1}}, good news: {{2}} is complete at {{3}}. See the photos: {{4}}",
  },
  owner_daily: {
    category: "UTILITY",
    params: [
      "new leads",
      "hot leads",
      "quotes viewed",
      "payments due",
      "sites behind",
      "chats waiting",
      "link",
    ],
    text: "Good morning. Today: {{1}} new leads, {{2}} hot leads, {{3}} quotes viewed, {{4}} payments due or overdue, {{5}} sites behind plan, {{6}} chats need you. Open: {{7}}",
  },
  owner_alert: {
    category: "UTILITY",
    params: ["who", "message", "link"],
    text: '{{1}} needs you on WhatsApp: "{{2}}". Open: {{3}}',
  },
  review_request: {
    category: "MARKETING",
    params: ["name", "review link"],
    text: "Hello {{1}}, congratulations on your new home! If you are happy with our work, a Google review would mean a lot to us: {{2}}",
  },
  referral_offer: {
    category: "MARKETING",
    params: ["name", "project"],
    text: "Hello {{1}}, we hope you are enjoying {{2}}. If a friend or relative is planning to build, we would be grateful for an introduction. Just reply here.",
  },
  warranty_checkin: {
    category: "UTILITY",
    params: ["name", "time since handover", "project"],
    text: "Hello {{1}}, it has been {{2}} since the handover of {{3}}. Is everything in order? Reply here if anything needs attention; it is covered under your warranty.",
  },
};

/** Meta rejects empty params and params with newlines, tabs or 4+ spaces. */
export function cleanParam(v: string, max = 600) {
  const s = v
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {4,}/g, "   ")
    .trim();
  return (s || "-").slice(0, max);
}

/** The message as the recipient will read it (for the log and for simulate mode). */
export function renderTemplate(name: TemplateName, params: string[]) {
  return TEMPLATES[name].text.replace(/\{\{(\d+)\}\}/g, (_, n: string) => {
    const v = params[Number(n) - 1];
    return v === undefined ? `{{${n}}}` : cleanParam(v);
  });
}

/** How many {{n}} a template expects. */
export function paramCount(name: TemplateName) {
  return new Set(TEMPLATES[name].text.match(/\{\{\d+\}\}/g) ?? []).size;
}
