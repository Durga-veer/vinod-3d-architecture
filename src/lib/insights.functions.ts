import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { channelFor, leadSource } from "@/lib/analytics";
import { quoteTotals } from "@/lib/quote-math";

/**
 * Admin Insights: site traffic (from the admin-only summary RPCs) joined with the real
 * pipeline (leads, quotes, payments) and AI usage, for the last 7 / 30 / 90 days.
 */

const istDay = (iso: string) =>
  new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);

export const getInsights = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(90)]) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const { data: isAdmin } = await db.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!isAdmin) throw new Error("Forbidden");

    const since = new Date(Date.now() - data.days * 86_400_000).toISOString();
    const today = new Date().toISOString().slice(0, 10);
    const [daily, breakdown, leads, quotes, payments, ai] = await Promise.all([
      db.rpc("site_event_daily", { _days: data.days }),
      db.rpc("site_event_breakdown", { _days: data.days }),
      db.from("enquiry_leads").select("created_at, details").gte("created_at", since).limit(5000),
      db
        .from("quotes")
        .select(
          "status, created_at, sent_at, accepted_at, gst_percent, discount, quote_items(quantity, rate)",
        )
        .or(`created_at.gte."${since}",status.eq.sent,accepted_at.gte."${since}"`)
        .limit(2000),
      db.from("project_payments").select("amount, due_date, paid_on").limit(5000),
      db.from("ai_requests").select("feature, ok").gte("created_at", since).limit(20000),
    ]);
    for (const r of [daily, breakdown, leads, quotes, payments, ai])
      if (r.error) {
        console.error("[insights] read failed:", r.error.message);
        throw new Error("Couldn't load insights.");
      }

    // ---- traffic ----
    const days: string[] = [];
    for (let i = data.days - 1; i >= 0; i--)
      days.push(istDay(new Date(Date.now() - i * 86_400_000).toISOString()));
    const visitsByDay = new Map<string, number>();
    const sessionsByEvent = new Map<string, number>();
    for (const r of daily.data ?? []) {
      if (r.name === "page_view")
        visitsByDay.set(r.day, (visitsByDay.get(r.day) ?? 0) + r.sessions);
      sessionsByEvent.set(r.name, (sessionsByEvent.get(r.name) ?? 0) + r.sessions);
    }
    const leadsByDay = new Map<string, number>();
    const leadSources = new Map<string, number>();
    for (const l of leads.data ?? []) {
      const d = istDay(l.created_at);
      leadsByDay.set(d, (leadsByDay.get(d) ?? 0) + 1);
      const s = leadSource(l.details);
      leadSources.set(s, (leadSources.get(s) ?? 0) + 1);
    }

    const dims = (name: string) =>
      (breakdown.data ?? [])
        .filter((b) => b.dimension === name)
        .map((b) => ({ value: b.value, sessions: b.sessions }));
    const channels = new Map<string, number>();
    for (const r of dims("referrer")) {
      const c = channelFor({
        utm_source: null,
        referrer_host: r.value === "direct" ? null : r.value,
      });
      channels.set(c, (channels.get(c) ?? 0) + r.sessions);
    }

    // ---- pipeline ----
    const total = (q: {
      gst_percent: number;
      discount: number;
      quote_items: { quantity: number; rate: number }[];
    }) => quoteTotals(q.quote_items, { gstPercent: q.gst_percent, discount: q.discount }).total;
    const qs = quotes.data ?? [];
    const inPeriod = (iso: string | null) => Boolean(iso && iso >= since);
    const quotesSent = qs.filter((q) => inPeriod(q.sent_at)).length;
    const won = qs.filter((q) => q.status === "accepted" && inPeriod(q.accepted_at));
    const openPipeline = qs.filter((q) => q.status === "sent").reduce((s, q) => s + total(q), 0);

    let collected = 0,
      overdue = 0;
    for (const p of payments.data ?? []) {
      const amt = Number(p.amount);
      if (p.paid_on && p.paid_on >= since.slice(0, 10)) collected += amt;
      if (!p.paid_on && p.due_date && p.due_date < today) overdue += amt;
    }

    // ---- AI ----
    const aiByFeature = new Map<string, { calls: number; failed: number }>();
    for (const r of ai.data ?? []) {
      const v = aiByFeature.get(r.feature) ?? { calls: 0, failed: 0 };
      v.calls++;
      if (!r.ok) v.failed++;
      aiByFeature.set(r.feature, v);
    }

    const enquiries = leads.data?.length ?? 0;
    return {
      days: data.days,
      series: days.map((d) => ({
        day: d,
        visits: visitsByDay.get(d) ?? 0,
        enquiries: leadsByDay.get(d) ?? 0,
      })),
      funnel: {
        visits: sessionsByEvent.get("page_view") ?? 0,
        estimator: sessionsByEvent.get("estimator_used") ?? 0,
        enquiries,
        quotesSent,
        won: won.length,
      },
      actions: {
        whatsapp: sessionsByEvent.get("whatsapp_click") ?? 0,
        calls: sessionsByEvent.get("call_click") ?? 0,
        assistant: sessionsByEvent.get("assistant_opened") ?? 0,
      },
      money: {
        wonValue: won.reduce((s, q) => s + total(q), 0),
        openPipeline,
        collected,
        overdue,
      },
      leadSources: [...leadSources]
        .map(([source, count]) => ({ source, count }))
        .sort((a, b) => b.count - a.count),
      channels: [...channels]
        .map(([channel, sessions]) => ({ channel, sessions }))
        .sort((a, b) => b.sessions - a.sessions),
      topPages: dims("path").slice(0, 8),
      devices: dims("device"),
      campaigns: dims("utm_source").slice(0, 8),
      ai: [...aiByFeature]
        .map(([feature, v]) => ({ feature, ...v }))
        .sort((a, b) => b.calls - a.calls),
    };
  });

export type Insights = Awaited<ReturnType<typeof getInsights>>;
