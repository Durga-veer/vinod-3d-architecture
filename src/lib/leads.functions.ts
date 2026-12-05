import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { createPublicSupabase } from "@/lib/public-supabase";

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
  /** Where the enquiry came from (the `source` column; `details` keeps its old prefix too). */
  source: z.enum(["contact", "estimator", "assistant"]).optional().default("contact"),
  /** Honeypot: a hidden field real visitors never fill in. */
  website: z.string().max(200).optional().default(""),
});

export type LeadInput = z.input<typeof leadInputSchema>;

const statusInputSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["new", "contacted", "quoted", "closed"]),
});

export const submitEnquiryLead = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => leadInputSchema.parse(input))
  .handler(async ({ data }) => {
    // Bots fill every field; pretend success so they don't retry.
    if (data.website) return { ok: true };
    const details =
      data.source === "estimator"
        ? `[Estimator] ${data.details}`.trim()
        : data.source === "assistant"
          ? `[Assistant] ${data.details}`.trim()
          : data.details;
    const row = {
      name: data.name,
      phone: data.phone,
      project_type: data.projectType,
      details: details || null,
      source: data.source === "contact" ? "form" : data.source,
    };
    // With the service-role key we read back the id and start the automations
    // (WhatsApp welcome, instant estimate). The public fallback can only insert.
    if (process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: lead, error } = await supabaseAdmin
        .from("enquiry_leads")
        .insert(row)
        .select("id")
        .single();
      if (error) {
        // Keep database details in the server log, never in the visitor's browser.
        console.error("[leads] insert failed:", error.message);
        throw new Error("We couldn't save your request right now.");
      }
      try {
        const { onNewLead } = await import("@/lib/automation.server");
        await onNewLead(lead.id);
      } catch (e) {
        // the enquiry is saved; a messaging problem must never fail the visitor's form
        console.error("[leads] automation failed:", e instanceof Error ? e.message : e);
      }
      return { ok: true };
    }
    const { error } = await createPublicSupabase().from("enquiry_leads").insert(row);
    if (error) {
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
      .select(
        "id, name, phone, project_type, details, status, created_at, source, score, opted_out",
      )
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
