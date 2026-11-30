import { createClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";

const leadInputSchema = z.object({
  name: z.string().trim().min(1, "Please enter your name").max(100),
  phone: z
    .string()
    .trim()
    .min(7, "Please enter a valid phone number")
    .max(25)
    .regex(/^[+\d][\d\s()-]*$/, "Please enter a valid phone number"),
  projectType: z.string().trim().min(1).max(80),
  details: z.string().trim().max(1000).optional().default(""),
  /** Where the enquiry came from; stored as a prefix on `details` until a `source` column exists. */
  source: z.enum(["contact", "estimator"]).optional().default("contact"),
  /** Honeypot: a hidden field real visitors never fill in. */
  website: z.string().max(200).optional().default(""),
});

export type LeadInput = z.input<typeof leadInputSchema>;

/**
 * Insert with the server-only service-role client when it's configured (Lovable Cloud
 * provides it in production), so the public key needs no INSERT grant on the table.
 * Falls back to the publishable key for local dev, where only that key is in .env.
 */
async function leadsWriter() {
  if (process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return supabaseAdmin;
  }
  return createPublicSupabase();
}

const statusInputSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["new", "contacted", "quoted", "closed"]),
});

function createPublicSupabase() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Backend configuration is missing.");
  return createClient<Database>(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) {
          h.delete("Authorization");
        }
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}

export const submitEnquiryLead = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => leadInputSchema.parse(input))
  .handler(async ({ data }) => {
    // Bots fill every field; pretend success so they don't retry.
    if (data.website) return { ok: true };
    const details =
      data.source === "estimator" ? `[Estimator] ${data.details}`.trim() : data.details;
    const supabase = await leadsWriter();
    const { error } = await supabase.from("enquiry_leads").insert({
      name: data.name,
      phone: data.phone,
      project_type: data.projectType,
      details: details || null,
    });
    if (error) {
      // Keep database details in the server log, never in the visitor's browser.
      console.error("[leads] insert failed:", error.message);
      throw new Error("We couldn't save your request right now.");
    }
    return { ok: true };
  });

export const listEnquiryLeads = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!isAdmin) return { isAdmin: false as const, leads: [] };
    const { data, error } = await context.supabase
      .from("enquiry_leads")
      .select("id, name, phone, project_type, details, status, created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return { isAdmin: true as const, leads: data ?? [] };
  });

export const updateLeadStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => statusInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!isAdmin) throw new Error("Forbidden");
    const { error } = await context.supabase
      .from("enquiry_leads")
      .update({ status: data.status })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
