import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import {
  DIARY_POLISH_SYSTEM,
  LEAD_ASSIST_SYSTEM,
  QUOTE_WORDING_SYSTEM,
  sanitizeChat,
  siteAssistantSystem,
} from "@/lib/ai-prompts";
import { DEFAULT_SITE_DATA, isRateKey } from "@/lib/site-data";

/**
 * AI features. The model code and LOVABLE_API_KEY live in *.server.ts modules that are
 * imported inside handlers only, so none of it can reach the browser bundle.
 */

const LIMIT_MESSAGE = "You've reached the limit for now. Please try again in a few minutes.";

async function assertAdmin(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const { data } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (!data) throw new Error("Forbidden");
}

async function ai() {
  return import("@/lib/ai-run.server");
}

/** Convert the runner's limit error into a friendly message; pass others through. */
async function guarded<T>(fn: () => Promise<T>): Promise<T> {
  const { AiLimitError } = await ai();
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AiLimitError)
      throw new Error(
        e.message === "unavailable" ? "The assistant is unavailable right now." : LIMIT_MESSAGE,
      );
    throw e;
  }
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// ---------- admin: lead assist ----------

export const aiLeadAssist = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ leadId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { data: lead } = await context.supabase
      .from("enquiry_leads")
      .select("name, project_type, details, created_at")
      .eq("id", data.leadId)
      .maybeSingle();
    if (!lead) throw new Error("That enquiry no longer exists.");
    const { runAiJson } = await ai();
    const out = await guarded(() =>
      runAiJson<{ summary?: unknown; nextStep?: unknown; whatsapp?: unknown }>({
        feature: "lead_assist",
        actor: { userId: context.userId },
        system: LEAD_ASSIST_SYSTEM,
        // phone numbers stay out of the prompt; the model doesn't need them
        prompt: `Enquiry received ${new Date(lead.created_at).toDateString()}:\nName: ${lead.name}\nProject type: ${lead.project_type}\nDetails: ${lead.details ?? "(none given)"}`,
        maxTokens: 400,
      }),
    );
    return {
      summary: str(out.summary, 400),
      nextStep: str(out.nextStep, 200),
      whatsapp: str(out.whatsapp, 600),
    };
  });

// ---------- admin: quote wording ----------

export const aiQuoteWording = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        projectType: z.string().trim().max(80),
        lines: z
          .array(
            z.object({
              description: z.string().trim().max(300),
              unit: z.string().trim().max(20),
              quantity: z.number().min(0).max(1e9),
            }),
          )
          .min(1)
          .max(40),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { runAiJson } = await ai();
    const out = await guarded(() =>
      runAiJson<{ descriptions?: unknown }>({
        feature: "quote_wording",
        actor: { userId: context.userId },
        system: QUOTE_WORDING_SYSTEM,
        prompt: `Project: ${data.projectType}\nLines:\n${data.lines
          .map((l, i) => `${i + 1}. ${l.description} (${l.quantity} ${l.unit})`)
          .join("\n")}`,
        maxTokens: 1200,
      }),
    );
    const list = Array.isArray(out.descriptions) ? out.descriptions : [];
    // anything missing or malformed falls back to the original wording
    return {
      descriptions: data.lines.map((l, i) => str(list[i], 300) || l.description),
    };
  });

// ---------- admin: diary polish ----------

export const aiDiaryPolish = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        note: z.string().trim().min(3, "Write a short note first").max(2000),
        stage: z.string().trim().max(40).nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { runAiJson } = await ai();
    const out = await guarded(() =>
      runAiJson<{ text?: unknown }>({
        feature: "diary_polish",
        actor: { userId: context.userId },
        system: DIARY_POLISH_SYSTEM,
        prompt: `Stage: ${data.stage ?? "not given"}\nNote: ${data.note}`,
        maxTokens: 300,
      }),
    );
    return { text: str(out.text, 2000) || data.note };
  });

// ---------- public: website assistant ----------

export const askSiteAssistant = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => ({
    messages: sanitizeChat((input as { messages?: unknown })?.messages),
  }))
  .handler(async ({ data }) => {
    if (data.messages.length === 0) throw new Error("Please type a question.");

    const { createPublicSupabase } = await import("@/lib/public-supabase");
    const db = createPublicSupabase();
    const [settings, rates] = await Promise.all([
      db
        .from("site_settings")
        .select("phone_label, show_ghmc_badge, show_warranty_badge")
        .eq("id", 1)
        .maybeSingle(),
      db.from("rate_cards").select("project_type, rate_lo, rate_hi"),
    ]);
    const facts = {
      phoneLabel: settings.data?.phone_label ?? DEFAULT_SITE_DATA.phoneLabel,
      showGhmcBadge: settings.data?.show_ghmc_badge ?? false,
      showWarrantyBadge: settings.data?.show_warranty_badge ?? false,
      rates: Object.fromEntries(
        (rates.data?.length
          ? rates.data
              .filter((r) => isRateKey(r.project_type))
              .map((r) => [r.project_type, { lo: r.rate_lo, hi: r.rate_hi }])
          : Object.entries(DEFAULT_SITE_DATA.rates).map(([k, r]) => [
              k,
              { lo: r.lo, hi: r.hi },
            ])) as [string, { lo: number; hi: number }][],
      ),
    };

    const h = getRequest().headers;
    const ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    const { runAi, visitorKey } = await ai();
    const clientKey = await visitorKey(ip);

    const transcript = data.messages
      .map((m) => `${m.role === "user" ? "Visitor" : "Assistant"}: ${m.content}`)
      .join("\n");
    const reply = await guarded(() =>
      runAi({
        feature: "site_assistant",
        actor: { clientKey },
        system: siteAssistantSystem(facts),
        prompt: `Conversation so far:\n${transcript}\n\nWrite the assistant's next reply only.`,
        maxTokens: 350,
      }),
    );
    return { reply: reply.replace(/^Assistant:\s*/i, "").slice(0, 1200) };
  });
