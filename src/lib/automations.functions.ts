import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database, Json } from "@/integrations/supabase/types";
import { AUTOMATIONS, type AutomationKey } from "@/lib/automations";

/** Admin screens for the automations: settings, message log and the WhatsApp inbox. */

type Ctx = { supabase: SupabaseClient<Database>; userId: string };

async function assertAdmin(context: Ctx) {
  const { data } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (!data) throw new Error("Forbidden");
}

function fail(where: string, error: { message: string }): never {
  console.error(`[automations] ${where}:`, error.message);
  throw new Error("Something went wrong. Please try again.");
}

const env = (k: string) => !!process.env[k]?.trim();

// ---------- overview ----------

export const getAutomationOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const [settings, site, log, week] = await Promise.all([
      db.from("automation_settings").select("*").eq("id", 1).maybeSingle(),
      db.from("site_settings").select("google_review_url").eq("id", 1).maybeSingle(),
      db
        .from("outbound_messages")
        .select(
          "id, automation, to_name, to_phone, template, body, status, error, scheduled_for, sent_at, created_at, attempts",
        )
        .order("created_at", { ascending: false })
        .limit(150),
      db.from("outbound_messages").select("status").gte("created_at", since).limit(2000),
    ]);
    if (settings.error) fail("settings", settings.error);
    if (log.error) fail("log", log.error);
    const counts: Record<string, number> = {};
    for (const r of week.data ?? []) counts[r.status] = (counts[r.status] ?? 0) + 1;
    return {
      settings: {
        master_enabled: settings.data?.master_enabled ?? false,
        automations: (settings.data?.automations ?? {}) as Partial<
          Record<AutomationKey, { enabled?: boolean }>
        >,
        quiet_start: (settings.data?.quiet_start ?? "21:00").slice(0, 5),
        quiet_end: (settings.data?.quiet_end ?? "08:00").slice(0, 5),
        owner_phone: settings.data?.owner_phone ?? "",
        google_review_url: site.data?.google_review_url ?? "",
      },
      connection: {
        whatsapp: env("WHATSAPP_TOKEN") && env("WHATSAPP_PHONE_ID"),
        webhook: env("WHATSAPP_APP_SECRET") && env("WHATSAPP_VERIFY_TOKEN"),
        siteUrl: process.env["PUBLIC_SITE_URL"]?.trim() || null,
        scheduler: (process.env["AUTOMATION_CRON_KEY"]?.trim().length ?? 0) >= 32,
        ai: env("GEMINI_API_KEY"),
      },
      automations: AUTOMATIONS,
      log: log.data ?? [],
      week: counts,
    };
  });

export type AutomationOverview = Awaited<ReturnType<typeof getAutomationOverview>>;

/** Admin only: one tiny request to Google's free AI, with Google's own answer or error. */
export const testFreeAi = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { aiConfigured, generateText } = await import("@/lib/ai.server");
    if (!aiConfigured())
      return {
        ok: false as const,
        message:
          "No GEMINI_API_KEY on the server. Add it in Cloudflare under Runtime variables and secrets, then press Deploy.",
      };
    try {
      const reply = await generateText({
        system: "Reply in five words or fewer.",
        prompt: "Say hello to a house builder.",
        maxTokens: 64,
      });
      return { ok: true as const, message: reply.trim() };
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      return { ok: false as const, message: why.replace(/AIza[\w-]+/g, "AIza…").slice(0, 600) };
    }
  });

// ---------- settings ----------

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM, e.g. 21:00");
const settingsSchema = z.object({
  master_enabled: z.boolean(),
  automations: z.record(z.string(), z.object({ enabled: z.boolean() })),
  quiet_start: time,
  quiet_end: time,
  owner_phone: z
    .string()
    .trim()
    .max(25)
    .regex(/^$|^[+\d][\d\s()-]{6,}$/, "Enter a valid phone number"),
  google_review_url: z.string().trim().max(300).url("Enter the full link").or(z.literal("")),
});

export const saveAutomationSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => settingsSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const known = new Set(AUTOMATIONS.map((a) => a.key as string));
    // keep what else is stored under a switch (e.g. the supervisor list under site_diary)
    const { data: current } = await context.supabase
      .from("automation_settings")
      .select("automations")
      .eq("id", 1)
      .maybeSingle();
    const prev = (current?.automations ?? {}) as Record<string, Record<string, unknown>>;
    const automations = Object.fromEntries(
      Object.entries(data.automations)
        .filter(([k]) => known.has(k))
        .map(([k, v]) => [k, { ...(prev[k] ?? {}), enabled: v.enabled }]),
    ) as { [key: string]: Json };
    const { error } = await context.supabase
      .from("automation_settings")
      .update({
        master_enabled: data.master_enabled,
        automations,
        quiet_start: data.quiet_start,
        quiet_end: data.quiet_end,
        owner_phone: data.owner_phone || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1);
    if (error) fail("save settings", error);
    const { error: siteErr } = await context.supabase
      .from("site_settings")
      .update({ google_review_url: data.google_review_url || null })
      .eq("id", 1);
    if (siteErr) fail("save review link", siteErr);
    return { ok: true };
  });

/** Run the scheduled automations now (the same work the 10-minute job does). */
export const runAutomationsNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { runTick } = await import("@/lib/automation.server");
    return runTick();
  });

/** Put a failed or skipped message back in the queue. */
export const retryMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("outbound_messages")
      .update({
        status: "queued",
        attempts: 0,
        error: null,
        scheduled_for: new Date().toISOString(),
      })
      .eq("id", data.id)
      .in("status", ["failed", "skipped"]);
    if (error) fail("retry", error);
    const { flush } = await import("@/lib/automation.server");
    await flush(5);
    return { ok: true };
  });

// ---------- inbox ----------

export const listConversations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await context.supabase
      .from("conversations")
      .select(
        "id, channel, contact, contact_name, lead_id, needs_owner, ai_paused, last_inbound_at, last_outbound_at, created_at, enquiry_leads(name, project_type, score, status)",
      )
      .order("last_inbound_at", { ascending: false, nullsFirst: false })
      .limit(100);
    if (error) fail("conversations", error);
    return data ?? [];
  });

export const getConversation = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    const [ins, outs] = await Promise.all([
      db
        .from("inbound_messages")
        .select("id, kind, body, transcript, received_at")
        .eq("conversation_id", data.id)
        .order("received_at", { ascending: false })
        .limit(60),
      db
        .from("outbound_messages")
        .select("id, automation, body, status, created_at")
        .eq("conversation_id", data.id)
        .order("created_at", { ascending: false })
        .limit(60),
    ]);
    if (ins.error) fail("inbound", ins.error);
    if (outs.error) fail("outbound", outs.error);
    return [
      ...(ins.data ?? []).map((m) => ({
        id: m.id,
        from: "them" as const,
        text: m.transcript || m.body || `[${m.kind}]`,
        at: m.received_at,
        meta: m.kind,
      })),
      ...(outs.data ?? []).map((m) => ({
        id: m.id,
        from: "us" as const,
        text: m.body ?? "",
        at: m.created_at,
        meta: `${m.automation === "manual_reply" ? "You" : m.automation === "ai_receptionist" ? "AI" : "Auto"} · ${m.status}`,
      })),
    ].sort((a, b) => a.at.localeCompare(b.at));
  });

export const updateConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        needs_owner: z.boolean().optional(),
        ai_paused: z.boolean().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const patch: { needs_owner?: boolean; ai_paused?: boolean } = {};
    if (data.needs_owner !== undefined) patch.needs_owner = data.needs_owner;
    if (data.ai_paused !== undefined) patch.ai_paused = data.ai_paused;
    const { error } = await context.supabase.from("conversations").update(patch).eq("id", data.id);
    if (error) fail("update conversation", error);
    return { ok: true };
  });

export const replyInConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string().uuid(), text: z.string().trim().min(1).max(2000) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { sendManualReply } = await import("@/lib/automation.server");
    await sendManualReply(data.id, data.text);
    // replying yourself takes the thread off the "needs you" list
    await context.supabase.from("conversations").update({ needs_owner: false }).eq("id", data.id);
    return { ok: true };
  });
