/**
 * The automation engine (server only, service-role database access). It:
 * - queues messages in `outbound_messages` (the outbox, which is also the message log),
 * - sends due messages through WhatsApp (or records them as simulated without the secrets),
 * - runs the scheduled rules (`runTick`, called by the cron route every 10 minutes),
 * - handles WhatsApp webhooks: replies, opt-outs, delivery receipts and the AI receptionist,
 * - sends quotes as public links and starts projects when a client accepts online.
 *
 * Load with `await import("@/lib/automation.server")` from route and server-fn handlers.
 */
import type { Database } from "@/integrations/supabase/types";
import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import {
  isEnabled,
  isOptOut,
  istDay,
  needsOwner,
  nextSendTime,
  planAutomations,
  rupees,
  type AutomationKey,
  type AutomationSettings,
  type PlannedMessage,
  type PlannerInput,
} from "@/lib/automations";
import { renderTemplate, type TemplateName } from "@/lib/message-templates";
import {
  inServiceWindow,
  newToken,
  type InboundMessage,
  type StatusUpdate,
} from "@/lib/messaging/meta";
import { sendTemplate, sendText, whatsappConfigured } from "@/lib/messaging/whatsapp.server";
import { waNumber } from "@/lib/whatsapp";
import { cached, CACHE } from "@/lib/cache";
import { quoteTotals } from "@/lib/quote-math";
import { createDraftQuote, leadArea } from "@/lib/quotes.functions";
import { startProjectFromQuote } from "@/lib/projects.functions";
import { DEFAULT_SITE_DATA, isRateKey } from "@/lib/site-data";
import { findStaff, parseStaff } from "@/lib/site-staff";
import {
  extractJson,
  inboundReplySystem,
  PROGRESS_SUMMARY_SYSTEM,
  type SiteFacts,
} from "@/lib/ai-prompts";

type OutboxUpdate = Database["public"]["Tables"]["outbound_messages"]["Update"];

const AI_SLOT = "{{ai:progress_summary}}";
const MAX_ATTEMPTS = 3;
const DAY = 86_400_000;

export const siteUrl = () =>
  (
    process.env["PUBLIC_SITE_URL"]?.trim() || "https://vinod-constructions.durgaveer23.workers.dev"
  ).replace(/\/$/, "");

// ---------- settings ----------

export async function loadSettings(): Promise<AutomationSettings> {
  const { data } = await db.from("automation_settings").select("*").eq("id", 1).maybeSingle();
  return {
    master_enabled: data?.master_enabled ?? false,
    automations: (data?.automations ?? {}) as AutomationSettings["automations"],
    quiet_start: (data?.quiet_start ?? "21:00").slice(0, 5),
    quiet_end: (data?.quiet_end ?? "08:00").slice(0, 5),
    owner_phone: data?.owner_phone ?? null,
  };
}

// ---------- outbox ----------

type Extra = { conversationId?: string; lang?: string };

function rowFor(m: PlannedMessage, extra: Extra = {}) {
  const params = m.aiParam
    ? m.params.map((p, i) => (i === m.aiParam!.index ? AI_SLOT : p))
    : m.params;
  return {
    channel: "whatsapp",
    automation: m.automation,
    dedupe_key: m.dedupeKey,
    to_phone: m.toPhone,
    to_name: m.toName,
    template: m.template,
    lang: extra.lang ?? "en",
    params: params as string[],
    body: renderTemplate(m.template, params).slice(0, 4000),
    scheduled_for: m.scheduledFor.toISOString(),
    lead_id: m.leadId ?? null,
    quote_id: m.quoteId ?? null,
    project_id: m.projectId ?? null,
    payment_id: m.paymentId ?? null,
    conversation_id: extra.conversationId ?? null,
  };
}

/** Queue messages; ones whose dedupe key already exists are silently ignored. */
export async function enqueue(messages: PlannedMessage[], extra: Extra = {}) {
  if (!messages.length) return 0;
  const { data, error } = await db
    .from("outbound_messages")
    .upsert(
      messages.map((m) => rowFor(m, extra)),
      { onConflict: "dedupe_key", ignoreDuplicates: true },
    )
    .select("id");
  if (error) console.error("[automation] enqueue failed:", error.message);
  return data?.length ?? 0;
}

/** A free-text reply inside the 24-hour window (AI receptionist, owner's manual reply). */
export async function enqueueText(o: {
  automation: string;
  dedupeKey: string;
  to: string;
  toName: string | null;
  body: string;
  conversationId: string;
  leadId: string | null;
}) {
  const { error } = await db.from("outbound_messages").upsert(
    {
      channel: "whatsapp",
      automation: o.automation,
      dedupe_key: o.dedupeKey,
      to_phone: o.to,
      to_name: o.toName,
      template: null,
      body: o.body.slice(0, 4000),
      conversation_id: o.conversationId,
      lead_id: o.leadId,
    },
    { onConflict: "dedupe_key", ignoreDuplicates: true },
  );
  if (error) console.error("[automation] enqueue text failed:", error.message);
}

async function progressSummary(projectId: string) {
  const since = new Date(Date.now() - 7 * DAY).toISOString();
  const { data } = await db
    .from("project_updates")
    .select("body, stage")
    .eq("project_id", projectId)
    .eq("visible_to_client", true)
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .limit(10);
  const notes = (data ?? []).map((u) => `- [${u.stage}] ${u.body}`).join("\n");
  if (!notes) return "Work continued on site this week.";
  try {
    const { runAiJson } = await import("@/lib/ai-run.server");
    const out = await runAiJson<{ text?: string }>({
      feature: "progress_summary",
      actor: { clientKey: "system:progress" },
      system: PROGRESS_SUMMARY_SYSTEM,
      prompt: `Site notes this week:\n${notes}`,
      maxTokens: 200,
    });
    return (out.text ?? "").trim().slice(0, 400) || "Work continued on site this week.";
  } catch {
    // no AI: the latest note itself, trimmed
    return (data?.at(-1)?.body ?? "Work continued on site this week.").slice(0, 300);
  }
}

/**
 * Send what is due. Each row is claimed first (queued → sending) so two overlapping runs
 * never send the same message.
 */
export async function flush(limit = 30) {
  const settings = await loadSettings();
  await recoverStuck();
  const { data: due } = await db
    .from("outbound_messages")
    .select("*")
    .eq("status", "queued")
    .lte("scheduled_for", new Date().toISOString())
    .order("scheduled_for", { ascending: true })
    .limit(limit);
  const rows = due ?? [];
  const facts = await flushFacts(rows);
  // last-contact stamps are written once for the whole batch after the loop
  const contactedConvs = new Set<string>();
  const contactedLeads = new Set<string>();
  let sent = 0;
  for (const row of rows) {
    const { data: claimed } = await db
      .from("outbound_messages")
      // scheduled_for records the claim time, so a send cut off midway can be found and retried
      .update({
        status: "sending",
        attempts: row.attempts + 1,
        scheduled_for: new Date().toISOString(),
      })
      .eq("id", row.id)
      .eq("status", "queued")
      .select("id")
      .maybeSingle();
    if (!claimed) continue;

    const finish = async (patch: OutboxUpdate) => {
      const { error } = await db.from("outbound_messages").update(patch).eq("id", row.id);
      if (error) console.error("[automation] outbox update failed:", error.message);
    };

    if (!settings.master_enabled && row.automation !== "manual_reply") {
      await finish({ status: "skipped", error: "Automations are switched off" });
      continue;
    }
    if (row.lead_id) {
      if (facts.leads.get(row.lead_id)?.opted_out) {
        await finish({ status: "skipped", error: "Contact opted out" });
        continue;
      }
    }
    if (!row.to_phone) {
      await finish({ status: "failed", error: "No phone number" });
      continue;
    }
    // STOP covers every message to that number (payments, progress, quotes), not just leads.
    // The owner's own replies and site-diary acknowledgements still go through.
    if (!["manual_reply", "site_diary", "opt_out"].includes(row.automation)) {
      if (facts.optedOut.get(phoneKey(row.to_phone))) {
        await finish({ status: "skipped", error: "Contact sent STOP" });
        continue;
      }
    }
    const stale = noLongerApplies(row, facts);
    if (stale) {
      await finish({ status: "skipped", error: stale });
      continue;
    }

    let params = Array.isArray(row.params) ? (row.params as string[]) : [];
    if (params.includes(AI_SLOT) && row.project_id) {
      const text = await progressSummary(row.project_id);
      params = params.map((p) => (p === AI_SLOT ? text : p));
    }
    const body = row.template ? renderTemplate(row.template as TemplateName, params) : row.body;
    const res = row.template
      ? await sendTemplate(row.to_phone, row.template, row.lang ?? "en", params)
      : await sendText(row.to_phone, row.body ?? "");

    if (res.ok) {
      sent++;
      await finish({
        status: res.simulated ? "simulated" : "sent",
        provider_id: res.providerId,
        sent_at: new Date().toISOString(),
        params: params as string[],
        body: (body ?? "").slice(0, 4000),
        error: null,
      });
      if (row.conversation_id) contactedConvs.add(row.conversation_id);
      if (row.lead_id) contactedLeads.add(row.lead_id);
    } else if (res.retryable && row.attempts + 1 < MAX_ATTEMPTS) {
      await finish({
        status: "queued",
        error: res.error,
        scheduled_for: new Date(Date.now() + 15 * 60_000).toISOString(),
      });
    } else {
      await finish({ status: "failed", error: res.error });
    }
  }
  const now = new Date().toISOString();
  await Promise.all([
    contactedConvs.size
      ? db
          .from("conversations")
          .update({ last_outbound_at: now })
          .in("id", [...contactedConvs])
      : null,
    contactedLeads.size
      ? db
          .from("enquiry_leads")
          .update({ last_contact_at: now })
          .in("id", [...contactedLeads])
      : null,
  ]);
  return sent;
}

type FlushRow = {
  automation: string;
  to_phone: string | null;
  lead_id: string | null;
  quote_id: string | null;
  payment_id: string | null;
};

type FlushFacts = {
  leads: Map<string, { opted_out: boolean; status: string }>;
  quotes: Map<string, string>;
  payments: Map<string, string | null>;
  optedOut: Map<string, boolean>;
};

const phoneKey = (phone: string) => phone.replace(/\D/g, "").slice(-10);
const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))];

/**
 * Everything flush() checks before sending, read for the whole batch at once: one query each
 * for leads, quotes and payments, and the STOP checks for every number in parallel.
 */
async function flushFacts(rows: FlushRow[]): Promise<FlushFacts> {
  const leadIds = uniq(rows.map((r) => r.lead_id));
  const quoteIds = uniq(rows.map((r) => (r.automation === "quote_chase" ? r.quote_id : null)));
  const paymentIds = uniq(
    rows.map((r) => (r.automation === "payment_reminders" ? r.payment_id : null)),
  );
  const phones = uniq(
    rows.map((r) =>
      r.to_phone && !["manual_reply", "site_diary", "opt_out"].includes(r.automation)
        ? r.to_phone
        : null,
    ),
  );
  const [leads, quotes, payments, optOuts] = await Promise.all([
    leadIds.length
      ? db.from("enquiry_leads").select("id, opted_out, status").in("id", leadIds)
      : { data: [] },
    quoteIds.length ? db.from("quotes").select("id, status").in("id", quoteIds) : { data: [] },
    paymentIds.length
      ? db.from("project_payments").select("id, paid_on").in("id", paymentIds)
      : { data: [] },
    Promise.all(uniq(phones.map(phoneKey)).map(async (k) => [k, await phoneOptedOut(k)] as const)),
  ]);
  return {
    leads: new Map((leads.data ?? []).map((l) => [l.id, l])),
    quotes: new Map((quotes.data ?? []).map((q) => [q.id, q.status])),
    payments: new Map((payments.data ?? []).map((p) => [p.id, p.paid_on])),
    optedOut: new Map(optOuts),
  };
}

/** Messages left in "sending" (a run cut off midway) go back in the queue after 10 minutes. */
async function recoverStuck() {
  const cutoff = new Date(Date.now() - 10 * 60_000).toISOString();
  const { data: stuck } = await db
    .from("outbound_messages")
    .select("id, attempts")
    .eq("status", "sending")
    .lt("scheduled_for", cutoff)
    .limit(50);
  const rows = stuck ?? [];
  const retry = rows.filter((r) => r.attempts < MAX_ATTEMPTS).map((r) => r.id);
  const giveUp = rows.filter((r) => r.attempts >= MAX_ATTEMPTS).map((r) => r.id);
  await Promise.all([
    retry.length
      ? db
          .from("outbound_messages")
          .update({ status: "queued", scheduled_for: new Date().toISOString() })
          .in("id", retry)
          .eq("status", "sending")
      : null,
    giveUp.length
      ? db
          .from("outbound_messages")
          .update({ status: "failed", error: "Sending was interrupted" })
          .in("id", giveUp)
          .eq("status", "sending")
      : null,
  ]);
}

/** Has this number replied STOP (and not START since)? Read from their WhatsApp history. */
async function phoneOptedOut(tail: string): Promise<boolean> {
  if (tail.length < 10) return false;
  const { data: convs } = await db
    .from("conversations")
    .select("id")
    .eq("channel", "whatsapp")
    .like("contact", `%${tail}`)
    .limit(3);
  const ids = (convs ?? []).map((c) => c.id);
  if (ids.length === 0) return false;
  const { data: msgs } = await db
    .from("inbound_messages")
    .select("body")
    .in("conversation_id", ids)
    .eq("kind", "text")
    .order("received_at", { ascending: false })
    .limit(40);
  for (const m of msgs ?? []) {
    const t = (m.body ?? "").trim();
    if (t.toUpperCase() === "START") return false;
    if (isOptOut(t)) return true;
  }
  return false;
}

/** A reminder queued for the morning may be out of date by then: paid, accepted, closed. */
function noLongerApplies(row: FlushRow, facts: FlushFacts): string | null {
  if (row.automation === "payment_reminders" && row.payment_id) {
    const paid = facts.payments.get(row.payment_id);
    if (paid === undefined || paid) return "Already paid";
  }
  if (row.automation === "quote_chase" && row.quote_id) {
    if (facts.quotes.get(row.quote_id) !== "sent") return "Quote already decided";
  }
  if (row.automation === "lead_followup" && row.lead_id) {
    const status = facts.leads.get(row.lead_id)?.status;
    if (status !== "new" && status !== "contacted") return "Lead already moved on";
  }
  return null;
}

// ---------- the scheduled run ----------

async function plannerInput(now: Date, settings: AutomationSettings): Promise<PlannerInput> {
  const day0 = istDay(now);
  const back = (d: number) => new Date(now.getTime() - d * DAY).toISOString();
  const dayIso = (d: number) =>
    new Date(Date.parse(`${day0}T00:00:00Z`) + d * DAY).toISOString().slice(0, 10);

  const [leads, quotes, projects, site, needsYou, viewed] = await Promise.all([
    db
      .from("enquiry_leads")
      .select("id, name, phone, project_type, status, created_at, opted_out, score, source")
      .gte("created_at", back(12))
      .limit(500),
    db
      .from("quotes")
      .select(
        "id, quote_number, client_name, client_phone, status, sent_at, valid_until, lead_id, quote_links(token, viewed_at, preliminary, created_at)",
      )
      .eq("status", "sent")
      .limit(300),
    db
      .from("client_projects")
      .select(
        "id, title, stage, client_user_id, quote_id, project_payments(id, label, amount, due_date, paid_on), project_milestones(stage, title, planned_date, completed_on), project_updates(created_at, visible_to_client)",
      )
      .limit(200),
    db.from("site_settings").select("google_review_url").eq("id", 1).maybeSingle(),
    db.from("conversations").select("id", { count: "exact", head: true }).eq("needs_owner", true),
    db.from("quote_links").select("id", { count: "exact", head: true }).gte("viewed_at", back(1)),
  ]);

  const leadIds = (leads.data ?? []).map((l) => l.id);
  const { data: convs } = leadIds.length
    ? await db
        .from("conversations")
        .select("lead_id, last_inbound_at")
        .in("lead_id", leadIds)
        .not("last_inbound_at", "is", null)
    : { data: [] as { lead_id: string | null; last_inbound_at: string | null }[] };
  const replied = new Set((convs ?? []).map((c) => c.lead_id));

  // who to message about a project: the linked client account, else the quote's client
  const rows = projects.data ?? [];
  const userIds = [...new Set(rows.flatMap((p) => (p.client_user_id ? [p.client_user_id] : [])))];
  const quoteIds = [...new Set(rows.flatMap((p) => (p.quote_id ? [p.quote_id] : [])))];
  const [profiles, pq] = await Promise.all([
    userIds.length
      ? db.from("profiles").select("id, phone, full_name").in("id", userIds)
      : Promise.resolve({
          data: [] as { id: string; phone: string | null; full_name: string | null }[],
        }),
    quoteIds.length
      ? db.from("quotes").select("id, client_phone, client_name").in("id", quoteIds)
      : Promise.resolve({
          data: [] as { id: string; client_phone: string; client_name: string }[],
        }),
  ]);
  const prof = new Map((profiles.data ?? []).map((p) => [p.id, p]));
  const qq = new Map((pq.data ?? []).map((q) => [q.id, q]));
  const contact = (p: (typeof rows)[number]) => {
    const a = p.client_user_id ? prof.get(p.client_user_id) : undefined;
    const b = p.quote_id ? qq.get(p.quote_id) : undefined;
    return {
      phone: a?.phone || b?.client_phone || null,
      name: a?.full_name || b?.client_name || "there",
    };
  };

  let paymentsDue = 0,
    sitesBehind = 0;
  const today = dayIso(0);
  for (const p of rows) {
    paymentsDue += p.project_payments.filter(
      (x) => !x.paid_on && x.due_date && x.due_date <= dayIso(3),
    ).length;
    if (
      p.stage !== "Handover" &&
      p.project_milestones.some((m) => !m.completed_on && m.planned_date && m.planned_date < today)
    )
      sitesBehind++;
  }

  return {
    now,
    settings,
    siteUrl: siteUrl(),
    googleReviewUrl: site.data?.google_review_url ?? null,
    leads: (leads.data ?? []).map((l) => ({ ...l, replied: replied.has(l.id) })),
    quotes: (quotes.data ?? []).map((q) => {
      const link = [...q.quote_links].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      return {
        ...q,
        link: link
          ? { token: link.token, viewed_at: link.viewed_at, preliminary: link.preliminary }
          : null,
      };
    }),
    payments: rows.flatMap((p) => {
      const c = contact(p);
      return p.project_payments.map((x) => ({
        ...x,
        amount: Number(x.amount),
        project_id: p.id,
        project_title: p.title,
        client_name: c.name,
        client_phone: c.phone,
      }));
    }),
    projects: rows.map((p) => {
      const c = contact(p);
      const handover = p.project_milestones.find((m) => m.stage === "Handover" && m.completed_on);
      return {
        id: p.id,
        title: p.title,
        stage: p.stage,
        client_name: c.name,
        client_phone: c.phone,
        visible_updates_7d: p.project_updates.filter(
          (u) => u.visible_to_client && u.created_at >= back(7),
        ).length,
        handed_over_on: handover?.completed_on ?? null,
        completed_milestones: p.project_milestones.flatMap((m) =>
          m.completed_on ? [{ stage: m.stage, title: m.title, completed_on: m.completed_on }] : [],
        ),
      };
    }),
    summary: {
      newLeads: (leads.data ?? []).filter((l) => l.created_at >= back(1)).length,
      hotLeads: (leads.data ?? []).filter(
        (l) => (l.score ?? 0) >= 70 && (l.status === "new" || l.status === "contacted"),
      ).length,
      quotesViewed: viewed.count ?? 0,
      paymentsDue,
      sitesBehind,
      chatsWaiting: needsYou.count ?? 0,
    },
  };
}

export async function runTick(now = new Date()) {
  const settings = await loadSettings();
  let queued = 0,
    expired = 0;
  if (settings.master_enabled) {
    const plan = planAutomations(await plannerInput(now, settings));
    queued = await enqueue(plan.messages);
    if (plan.expireQuoteIds.length) {
      const { count } = await db
        .from("quotes")
        .update({ status: "expired" }, { count: "exact" })
        .in("id", plan.expireQuoteIds)
        .eq("status", "sent");
      expired = count ?? 0;
    }
  }
  const sent = await flush();
  return { queued, expired, sent, simulated: !whatsappConfigured() };
}

// ---------- quotes ----------

async function quoteSummary(quoteId: string) {
  const { data: q } = await db
    .from("quotes")
    .select(
      "id, quote_number, client_name, client_phone, project_type, status, valid_until, lead_id, gst_percent, discount, quote_items(quantity, rate)",
    )
    .eq("id", quoteId)
    .maybeSingle();
  if (!q) return null;
  const total = quoteTotals(
    q.quote_items.map((i) => ({ quantity: Number(i.quantity), rate: Number(i.rate) })),
    { gstPercent: Number(q.gst_percent), discount: Number(q.discount) },
  ).total;
  return { ...q, total };
}

/** A fresh public link for a quote; valid until the quote's validity date (or 45 days). */
export async function createQuoteLink(
  quoteId: string,
  validUntil: string | null,
  preliminary: boolean,
) {
  const token = newToken();
  const expires = validUntil
    ? new Date(`${validUntil}T23:59:59+05:30`).toISOString()
    : new Date(Date.now() + 45 * DAY).toISOString();
  const { error } = await db
    .from("quote_links")
    .insert({ quote_id: quoteId, token, preliminary, expires_at: expires });
  if (error) throw new Error("Couldn't create the quote link.");
  return { token, url: `${siteUrl()}/q/${token}` };
}

/**
 * Send a quote to the client: mark it sent, make the public link, queue the WhatsApp
 * message and send it at once (quiet hours permitting).
 */
export async function sendQuote(quoteId: string, opts: { preliminary?: boolean } = {}) {
  const q = await quoteSummary(quoteId);
  if (!q) throw new Error("That quote no longer exists.");
  if (q.status === "accepted") throw new Error("This quote is already accepted.");
  const settings = await loadSettings();
  const link = await createQuoteLink(q.id, q.valid_until, !!opts.preliminary);
  const now = new Date().toISOString();
  await db.from("quotes").update({ status: "sent", sent_at: now }).eq("id", q.id);
  if (q.lead_id)
    await db
      .from("enquiry_leads")
      .update({ status: "quoted" })
      .eq("id", q.lead_id)
      .in("status", ["new", "contacted"]);

  const key: AutomationKey = opts.preliminary ? "preliminary_quote" : "quote_delivery";
  let queued = false;
  if (isEnabled(settings, key)) {
    const first = q.client_name.trim().split(/\s+/)[0] || q.client_name;
    const msg: PlannedMessage = opts.preliminary
      ? {
          automation: key,
          dedupeKey: `quote_sent:${q.id}:${link.token.slice(0, 12)}`,
          toPhone: q.client_phone,
          toName: q.client_name,
          template: "preliminary_estimate",
          params: [first, q.quote_number, q.project_type.toLowerCase(), rupees(q.total), link.url],
          scheduledFor: nextSendTime(new Date(), settings.quiet_start, settings.quiet_end),
          quoteId: q.id,
          ...(q.lead_id ? { leadId: q.lead_id } : {}),
        }
      : {
          automation: key,
          dedupeKey: `quote_sent:${q.id}:${link.token.slice(0, 12)}`,
          toPhone: q.client_phone,
          toName: q.client_name,
          template: "quote_ready",
          params: [first, q.quote_number, rupees(q.total), link.url],
          scheduledFor: nextSendTime(new Date(), settings.quiet_start, settings.quiet_end),
          quoteId: q.id,
          ...(q.lead_id ? { leadId: q.lead_id } : {}),
        };
    queued = (await enqueue([msg])) > 0;
    await flush(5);
  }
  return { url: link.url, queued, simulated: !whatsappConfigured() };
}

export async function alertOwner(who: string, text: string, key: string) {
  const s = await loadSettings();
  if (!s.owner_phone || !s.master_enabled) return;
  await enqueue([
    {
      automation: "owner_daily",
      dedupeKey: `alert:${key}`,
      toPhone: s.owner_phone,
      toName: "Owner",
      template: "owner_alert",
      params: [who, text.slice(0, 200), `${siteUrl()}/admin`],
      scheduledFor: new Date(),
    },
  ]);
}

/** The public quote page: read by token (and note the first view). */
export async function readPublicQuote(token: string) {
  const { data: link } = await db
    .from("quote_links")
    .select("id, quote_id, preliminary, expires_at, viewed_at, accepted_at")
    .eq("token", token)
    .maybeSingle();
  if (!link) return null;
  const expired = !!link.expires_at && Date.parse(link.expires_at) < Date.now();
  const [{ data: q }, { data: s }] = await Promise.all([
    db
      .from("quotes")
      .select(
        "id, quote_number, client_name, client_phone, client_email, site_location, project_type, built_up_area, status, gst_percent, discount, terms, valid_until, created_at, sent_at, accepted_at, quote_items(id, sort_order, description, unit, quantity, rate)",
      )
      .eq("id", link.quote_id)
      .maybeSingle(),
    db.from("site_settings").select("phone, phone_label").eq("id", 1).maybeSingle(),
  ]);
  if (!q) return null;
  return {
    quote: { ...q, quote_items: [...q.quote_items].sort((a, b) => a.sort_order - b.sort_order) },
    preliminary: link.preliminary,
    expired,
    accepted: q.status === "accepted",
    canAccept: !link.preliminary && !expired && q.status === "sent",
    businessPhone: s?.phone ?? DEFAULT_SITE_DATA.phone,
    businessPhoneLabel: s?.phone_label ?? DEFAULT_SITE_DATA.phoneLabel,
  };
}

/**
 * Called by the quote page's script once it is open in a browser. Link previews (WhatsApp
 * fetching the page to show a card) don't run scripts, so they don't count as a view.
 */
export async function markQuoteViewed(token: string) {
  await db
    .from("quote_links")
    .update({ viewed_at: new Date().toISOString() })
    .eq("token", token)
    .is("viewed_at", null);
}

/** The client pressed Accept on the public page. */
export async function acceptPublicQuote(token: string) {
  const { data: link } = await db
    .from("quote_links")
    .select("id, quote_id, preliminary, expires_at")
    .eq("token", token)
    .maybeSingle();
  if (!link || link.preliminary) throw new Error("This link can't be used to accept a quote.");
  if (link.expires_at && Date.parse(link.expires_at) < Date.now())
    throw new Error("This quotation has expired. Please contact us for an updated one.");
  const now = new Date().toISOString();
  const { data: q } = await db
    .from("quotes")
    .update({ status: "accepted", accepted_at: now })
    .eq("id", link.quote_id)
    .eq("status", "sent")
    .select("id, quote_number, client_name, lead_id")
    .maybeSingle();
  if (!q) {
    const { data: cur } = await db
      .from("quotes")
      .select("status")
      .eq("id", link.quote_id)
      .maybeSingle();
    if (cur?.status === "accepted") return { ok: true, already: true };
    throw new Error("This quotation can no longer be accepted. Please contact us.");
  }
  await db.from("quote_links").update({ accepted_at: now }).eq("id", link.id);
  if (q.lead_id) await db.from("enquiry_leads").update({ status: "closed" }).eq("id", q.lead_id);
  try {
    await startProjectFromQuote(db, q.id);
  } catch (e) {
    console.error("[automation] start project failed:", e instanceof Error ? e.message : e);
  }
  await alertOwner(q.client_name, `accepted quotation ${q.quote_number} online`, `accept:${q.id}`);
  await flush(5);
  return { ok: true, already: false };
}

// ---------- new leads ----------

/** Called right after a lead is saved: welcome it, and send estimator leads an estimate. */
export async function onNewLead(leadId: string) {
  const settings = await loadSettings();
  if (!settings.master_enabled) return;
  const { data: l } = await db
    .from("enquiry_leads")
    .select("id, name, phone, project_type, details, source")
    .eq("id", leadId)
    .maybeSingle();
  if (!l) return;
  const at = nextSendTime(new Date(), settings.quiet_start, settings.quiet_end);
  const first = l.name.trim().split(/\s+/)[0] || l.name;
  const area = leadArea(l.details);
  const typeKey =
    isRateKey(l.project_type) ||
    /residential|apartment|commercial|renovation/i.test(l.project_type);

  if (l.source === "estimator" && area && typeKey && isEnabled(settings, "preliminary_quote")) {
    // the estimate message doubles as the welcome
    const { id } = await createDraftQuote(
      db,
      {
        client_name: l.name,
        client_phone: l.phone,
        project_type: l.project_type,
        lead_id: l.id,
        built_up_area: area,
      },
      null,
    );
    await sendQuote(id, { preliminary: true });
    return;
  }
  if (isEnabled(settings, "lead_welcome")) {
    await enqueue([
      {
        automation: "lead_welcome",
        dedupeKey: `lead_welcome:${l.id}`,
        toPhone: l.phone,
        toName: l.name,
        template: "lead_welcome",
        params: [first, l.project_type.toLowerCase()],
        scheduledFor: at,
        leadId: l.id,
      },
    ]);
    await flush(5);
  }
}

// ---------- WhatsApp webhook ----------

const RANK: Record<string, number> = { simulated: 0, sending: 0, sent: 1, delivered: 2, read: 3 };

export async function applyStatuses(statuses: StatusUpdate[]) {
  const ids = uniq(statuses.map((s) => s.id));
  if (ids.length === 0) return;
  const { data } = await db
    .from("outbound_messages")
    .select("id, status, provider_id")
    .in("provider_id", ids);
  const current = new Map((data ?? []).map((r) => [r.provider_id, { ...r }]));
  const patches = new Map<string, OutboxUpdate>();
  // receipts arrive in order (sent, delivered, read); keep the furthest one per message
  for (const s of statuses) {
    const row = current.get(s.id);
    if (!row) continue;
    if (s.status === "failed") {
      patches.set(row.id, { status: "failed", error: s.error });
      row.status = "failed";
    } else if ((RANK[s.status] ?? 0) > (RANK[row.status] ?? 0)) {
      patches.set(row.id, { status: s.status });
      row.status = s.status;
    }
  }
  await Promise.all(
    [...patches].map(([id, patch]) => db.from("outbound_messages").update(patch).eq("id", id)),
  );
}

function loadFacts(): Promise<SiteFacts> {
  return cached(CACHE.siteFacts, 5 * 60_000, readFacts);
}

async function readFacts(): Promise<SiteFacts> {
  const [settings, rates] = await Promise.all([
    db
      .from("site_settings")
      .select("phone_label, show_ghmc_badge, show_warranty_badge")
      .eq("id", 1)
      .maybeSingle(),
    db.from("rate_cards").select("project_type, rate_lo, rate_hi"),
  ]);
  return {
    phoneLabel: settings.data?.phone_label ?? DEFAULT_SITE_DATA.phoneLabel,
    showGhmcBadge: settings.data?.show_ghmc_badge ?? false,
    showWarrantyBadge: settings.data?.show_warranty_badge ?? false,
    rates: Object.fromEntries(
      (rates.data?.length
        ? rates.data
            .filter((r) => isRateKey(r.project_type))
            .map((r) => [r.project_type, { lo: r.rate_lo, hi: r.rate_hi }])
        : Object.entries(DEFAULT_SITE_DATA.rates).map(([k, r]) => [k, { lo: r.lo, hi: r.hi }])) as [
        string,
        { lo: number; hi: number },
      ][],
    ),
  };
}

/** Find the enquiry for a WhatsApp number (last 10 digits), or create one. */
/** The project of a client with this number (their account phone or their quote phone). */
async function projectFor(phoneDigits: string): Promise<string | null> {
  const last10 = phoneDigits.slice(-10);
  if (last10.length < 10) return null;
  const { data: projects } = await db
    .from("client_projects")
    .select("id, client_user_id, quote_id, stage, created_at")
    .order("created_at", { ascending: false })
    .limit(300);
  const rows = projects ?? [];
  if (rows.length === 0) return null;
  const userIds = [...new Set(rows.flatMap((p) => (p.client_user_id ? [p.client_user_id] : [])))];
  const quoteIds = [...new Set(rows.flatMap((p) => (p.quote_id ? [p.quote_id] : [])))];
  const [profiles, quotes] = await Promise.all([
    userIds.length
      ? db.from("profiles").select("id, phone").in("id", userIds)
      : Promise.resolve({ data: [] as { id: string; phone: string | null }[] }),
    quoteIds.length
      ? db.from("quotes").select("id, client_phone").in("id", quoteIds)
      : Promise.resolve({ data: [] as { id: string; client_phone: string }[] }),
  ]);
  const same = (phone: string | null | undefined) => !!phone && waNumber(phone).endsWith(last10);
  const users = new Set((profiles.data ?? []).filter((x) => same(x.phone)).map((x) => x.id));
  const qs = new Set((quotes.data ?? []).filter((x) => same(x.client_phone)).map((x) => x.id));
  const hit = rows.find(
    (p) => (p.client_user_id && users.has(p.client_user_id)) || (p.quote_id && qs.has(p.quote_id)),
  );
  return hit?.id ?? null;
}

async function leadFor(phoneDigits: string, name: string | null, text: string | null) {
  const last10 = phoneDigits.slice(-10);
  const { data: recent } = await db
    .from("enquiry_leads")
    .select("id, phone, opted_out")
    .ilike("phone", `%${last10.slice(-4)}%`)
    .order("created_at", { ascending: false })
    .limit(50);
  const hit = (recent ?? []).find((l) => waNumber(l.phone).endsWith(last10));
  if (hit) return hit;
  const { data: created, error } = await db
    .from("enquiry_leads")
    .insert({
      name: (name || "WhatsApp contact").slice(0, 100),
      phone: `+${phoneDigits}`.slice(0, 25),
      project_type: "General enquiry",
      details: (text ?? "").slice(0, 1000) || null,
      source: "whatsapp",
    })
    .select("id, phone, opted_out")
    .single();
  if (error) {
    console.error("[automation] lead from WhatsApp failed:", error.message);
    return null;
  }
  return created;
}

type ReplyJson = {
  reply?: string;
  handoff?: boolean;
  reason?: string;
  details?: string;
  score?: number;
};

export async function handleInbound(messages: InboundMessage[]) {
  const settings = await loadSettings();
  const staffOn = settings.automations.site_diary?.enabled !== false;
  const staff = staffOn ? parseStaff(settings.automations) : [];
  for (const m of messages) {
    const contact = m.from.replace(/\D/g, "");
    const { data: conv } = await db
      .from("conversations")
      .upsert(
        { channel: "whatsapp", contact, ...(m.name ? { contact_name: m.name } : {}) },
        { onConflict: "channel,contact" },
      )
      .select("*")
      .single();
    if (!conv) continue;

    const body =
      m.text ??
      (m.kind === "audio"
        ? "[voice note]"
        : m.kind === "image"
          ? "[photo]"
          : m.kind === "document"
            ? "[document]"
            : null);
    const { data: saved } = await db
      .from("inbound_messages")
      .upsert(
        {
          conversation_id: conv.id,
          provider_id: m.id,
          kind: m.kind,
          body: body?.slice(0, 4000) ?? null,
          received_at: m.timestamp.toISOString(),
        },
        { onConflict: "provider_id", ignoreDuplicates: true },
      )
      .select("id");
    if (!saved?.length) continue; // Meta re-delivered a message we already handled

    // a site supervisor: their message goes to the site diary, never to the AI receptionist
    const member = findStaff(staff, contact);
    const savedRow = saved[0];
    if (member && savedRow) {
      await db
        .from("conversations")
        .update({ last_inbound_at: m.timestamp.toISOString(), ai_paused: true })
        .eq("id", conv.id);
      try {
        const { handleStaffMessage } = await import("@/lib/site-diary.server");
        await handleStaffMessage(m, member, conv.id, savedRow.id);
      } catch (e) {
        console.error("[site-diary] failed:", e instanceof Error ? e.message : e);
        await alertOwner(
          member.name,
          `Couldn't save a site update: ${body ?? "(message)"}`,
          `site-fail:${m.id}`,
        );
      }
      continue;
    }

    // an existing client writing in is not a new enquiry: link the chat to their project
    const projectId = conv.project_id ?? (conv.lead_id ? null : await projectFor(contact));
    const lead = conv.lead_id
      ? { id: conv.lead_id, opted_out: false }
      : projectId
        ? null
        : await leadFor(contact, m.name, m.text);
    await db
      .from("conversations")
      .update({
        last_inbound_at: m.timestamp.toISOString(),
        ...(lead && !conv.lead_id ? { lead_id: lead.id } : {}),
        ...(projectId && !conv.project_id ? { project_id: projectId } : {}),
      })
      .eq("id", conv.id);
    if (lead)
      await db
        .from("enquiry_leads")
        .update({ last_contact_at: new Date().toISOString() })
        .eq("id", lead.id);

    const who = m.name || `+${contact}`;
    const handToOwner = async () => {
      await db.from("conversations").update({ needs_owner: true }).eq("id", conv.id);
      await alertOwner(who, body ?? "(message)", `${conv.id}:${m.id}`);
    };

    // STOP / START. Opt-out is read from this history when sending, so it covers every
    // automatic message to the number; the owner's own "AI off" switch is left alone.
    if (m.text && isOptOut(m.text)) {
      if (lead) await db.from("enquiry_leads").update({ opted_out: true }).eq("id", lead.id);
      await enqueueText({
        automation: "opt_out",
        dedupeKey: `optout:${m.id}`,
        to: contact,
        toName: m.name,
        body: "You will not receive any more automatic messages from Vinod Constructions. Reply START if you change your mind.",
        conversationId: conv.id,
        leadId: null,
      });
      continue;
    }
    const isStart = m.text?.trim().toUpperCase() === "START";
    if (isStart && lead)
      await db.from("enquiry_leads").update({ opted_out: false }).eq("id", lead.id);
    if (!isStart && (await phoneOptedOut(contact))) {
      await handToOwner(); // they said STOP earlier but wrote again: a person should answer
      continue;
    }

    // clients of a running project, a paused AI, or the AI switched off: a person answers
    const aiOn = isEnabled(settings, "ai_receptionist") && !conv.ai_paused && !conv.needs_owner;
    if (!aiOn || projectId) {
      await handToOwner();
      continue;
    }
    if (!m.text || m.kind !== "text" || needsOwner(m.text)) {
      await enqueueText({
        automation: "ai_receptionist",
        dedupeKey: `reply:${m.id}`,
        to: contact,
        toName: m.name,
        body: "Thank you. Our team will get back to you shortly.",
        conversationId: conv.id,
        leadId: lead?.id ?? null,
      });
      await handToOwner();
      continue;
    }

    // the AI receptionist, with the recent conversation as context
    const [{ data: ins }, { data: outs }] = await Promise.all([
      db
        .from("inbound_messages")
        .select("body, received_at")
        .eq("conversation_id", conv.id)
        .order("received_at", { ascending: false })
        .limit(8),
      db
        .from("outbound_messages")
        .select("body, created_at")
        .eq("conversation_id", conv.id)
        .order("created_at", { ascending: false })
        .limit(8),
    ]);
    const transcript = [
      ...(ins ?? []).map((x) => ({ t: x.received_at, line: `Customer: ${x.body ?? ""}` })),
      ...(outs ?? []).map((x) => ({
        t: x.created_at,
        line: `Vinod Constructions: ${x.body ?? ""}`,
      })),
    ]
      .sort((a, b) => a.t.localeCompare(b.t))
      .map((x) => x.line)
      .join("\n");
    let out: ReplyJson;
    try {
      const { runAi } = await import("@/lib/ai-run.server");
      const text = await runAi({
        feature: "inbound_reply",
        actor: { clientKey: "system:whatsapp" },
        system: `${inboundReplySystem(await loadFacts())}\n\nReturn only valid JSON. No Markdown fences, no commentary.`,
        prompt: `WhatsApp conversation so far (oldest first):\n${transcript}\n\nWrite the JSON for the next reply.`,
        maxTokens: 450,
      });
      out = extractJson<ReplyJson>(text);
    } catch {
      out = {
        handoff: true,
        reply: "Thank you. Our team will get back to you shortly.",
        reason: "AI unavailable",
      };
    }
    const reply = (out.reply ?? "").trim() || "Thank you. Our team will get back to you shortly.";
    if (inServiceWindow(m.timestamp.toISOString())) {
      await enqueueText({
        automation: "ai_receptionist",
        dedupeKey: `reply:${m.id}`,
        to: contact,
        toName: m.name,
        body: reply,
        conversationId: conv.id,
        leadId: lead?.id ?? null,
      });
    }
    if (lead) {
      const patch: { score?: number; details?: string } = {};
      if (typeof out.score === "number")
        patch.score = Math.max(0, Math.min(100, Math.round(out.score)));
      if (out.details?.trim()) patch.details = `[WhatsApp] ${out.details.trim()}`.slice(0, 1000);
      if (Object.keys(patch).length) await db.from("enquiry_leads").update(patch).eq("id", lead.id);
    }
    if (out.handoff) {
      await db.from("conversations").update({ needs_owner: true }).eq("id", conv.id);
      await alertOwner(
        who,
        `${out.reason ? `(${out.reason}) ` : ""}${m.text}`,
        `${conv.id}:${m.id}`,
      );
    }
  }
  await flush(10);
}

// ---------- owner replies from the inbox ----------

export async function sendManualReply(conversationId: string, text: string) {
  const { data: conv } = await db
    .from("conversations")
    .select("*")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conv) throw new Error("That conversation no longer exists.");
  if (!inServiceWindow(conv.last_inbound_at))
    throw new Error(
      "WhatsApp only allows free replies within 24 hours of their last message. Call them, or wait for them to write.",
    );
  await enqueueText({
    automation: "manual_reply",
    dedupeKey: `manual:${conversationId}:${Date.now()}`,
    to: conv.contact,
    toName: conv.contact_name,
    body: text,
    conversationId,
    leadId: conv.lead_id,
  });
  await flush(5);
}
