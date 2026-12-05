import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { QUOTE_STATUSES, starterLines, type QuoteLine } from "@/lib/quote-math";
import { DEFAULT_SITE_DATA, isRateKey } from "@/lib/site-data";

/**
 * Quotations (admin only). Every handler checks the admin role itself; the quotes and
 * quote_items RLS policies enforce the same rule again in the database.
 */

type Ctx = { supabase: SupabaseClient<Database>; userId: string };

async function assertAdmin(context: Ctx) {
  const { data } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (!data) throw new Error("Forbidden");
}

/** Log the database error server-side; give the browser a plain message. */
function fail(where: string, error: { message: string }): never {
  console.error(`[quotes] ${where}:`, error.message);
  throw new Error("Couldn't save the quote. Please try again.");
}

export const DEFAULT_TERMS = [
  "1. Prices are based on the drawings and specifications discussed, and hold until the validity date above.",
  "2. Payment is due in stages linked to construction milestones, as set out in the contract.",
  "3. Government approval and statutory fees are excluded unless listed as a line item.",
  "4. Any change in scope, specification or materials will be quoted separately before work proceeds.",
  "5. GST is charged at the rate shown; any change in the statutory rate applies on the date of invoice.",
].join("\n");

const VALID_DAYS = 30;
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/** Map the enquiry's project type onto a rate card (the contact form uses broader labels). */
function rateKeyFor(projectType: string) {
  if (isRateKey(projectType)) return projectType;
  if (/^residential/i.test(projectType)) return "Villa";
  if (/apartment/i.test(projectType)) return "Apartment";
  if (/commercial/i.test(projectType)) return "Commercial";
  if (/renovation/i.test(projectType)) return "Renovation";
  return null;
}

/** Estimator leads carry "3,000 sq ft · …" in their details. */
const areaFrom = (details: string | null) => {
  const m = details?.match(/([\d,]+)\s*sq\s*ft/i);
  const n = m ? Number(m[1]!.replace(/,/g, "")) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

// ---------- list ----------

export const listQuotes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await context.supabase
      .from("quotes")
      .select(
        "id, quote_number, client_name, project_type, status, gst_percent, discount, updated_at, valid_until, lead_id, quote_items(quantity, rate)",
      )
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) fail("list", error);
    return data ?? [];
  });

// ---------- get ----------

export const getQuote = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const [quote, settings] = await Promise.all([
      context.supabase
        .from("quotes")
        .select("*, quote_items(id, sort_order, description, unit, quantity, rate)")
        .eq("id", data.id)
        .maybeSingle(),
      context.supabase.from("site_settings").select("phone_label").eq("id", 1).maybeSingle(),
    ]);
    if (quote.error) fail("get", quote.error);
    if (!quote.data) return null;
    const items = [...quote.data.quote_items].sort((a, b) => a.sort_order - b.sort_order);
    return {
      ...quote.data,
      quote_items: items,
      businessPhone: settings.data?.phone_label ?? DEFAULT_SITE_DATA.phoneLabel,
    };
  });

export type QuoteDetail = NonNullable<Awaited<ReturnType<typeof getQuote>>>;

// ---------- create ----------

const createSchema = z.union([
  z.object({ leadId: z.string().uuid() }),
  z.object({
    clientName: z.string().trim().min(1).max(100),
    clientPhone: z.string().trim().min(7).max(25),
    projectType: z.string().trim().min(1).max(80),
  }),
]);

/** Creates a draft (from a lead, pre-filled with its estimate) and returns its id. */
export const createQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => createSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = context.supabase;

    let header: DraftHeader;
    if ("leadId" in data) {
      const { data: lead, error } = await db
        .from("enquiry_leads")
        .select("id, name, phone, project_type, details")
        .eq("id", data.leadId)
        .maybeSingle();
      if (error) fail("read lead", error);
      if (!lead) throw new Error("That enquiry no longer exists.");
      header = {
        client_name: lead.name,
        client_phone: lead.phone,
        project_type: lead.project_type,
        lead_id: lead.id,
        built_up_area: areaFrom(lead.details),
      };
    } else {
      header = {
        client_name: data.clientName,
        client_phone: data.clientPhone,
        project_type: data.projectType,
        lead_id: null,
        built_up_area: null,
      };
    }

    return createDraftQuote(db, header, context.userId);
  });

export type DraftHeader = {
  client_name: string;
  client_phone: string;
  project_type: string;
  lead_id: string | null;
  built_up_area: number | null;
};

/**
 * Inserts a draft quote, pre-filled with one line from the owner's rate card when the
 * type and area are known. Shared by the admin "Create quote" button and the automatic
 * preliminary estimate (which passes the service-role client and no creator).
 */
export async function createDraftQuote(
  db: SupabaseClient<Database>,
  header: DraftHeader,
  createdBy: string | null,
) {
  const valid = new Date();
  valid.setDate(valid.getDate() + VALID_DAYS);
  const { data: quote, error } = await db
    .from("quotes")
    // quote_number is overwritten by the database trigger (VC-YYYY-NNNN)
    .insert({
      ...header,
      quote_number: "pending",
      terms: DEFAULT_TERMS,
      valid_until: isoDate(valid),
      created_by: createdBy,
    })
    .select("id")
    .single();
  if (error) fail("create", error);

  // Pre-fill one line from the owner's rate card when we know the area and type.
  const key = rateKeyFor(header.project_type);
  if (key && header.built_up_area) {
    const { data: card } = await db
      .from("rate_cards")
      .select("rate_lo, rate_hi, base_months, months_per_1000")
      .eq("project_type", key)
      .maybeSingle();
    const rc = card
      ? {
          lo: card.rate_lo,
          hi: card.rate_hi,
          base: Number(card.base_months),
          perK: Number(card.months_per_1000),
        }
      : DEFAULT_SITE_DATA.rates[key];
    const lines = starterLines(key, header.built_up_area, rc);
    const { error: itemsErr } = await db
      .from("quote_items")
      .insert(lines.map((l, i) => ({ ...l, quote_id: quote.id, sort_order: i })));
    if (itemsErr) fail("starter items", itemsErr);
  }
  return { id: quote.id };
}

/** Area from an estimator lead's details ("3,000 sq ft · …"). */
export const leadArea = (details: string | null) => areaFrom(details);

// ---------- save ----------

const lineSchema = z.object({
  description: z.string().trim().min(1, "Every line needs a description").max(300),
  unit: z.string().trim().min(1).max(20),
  quantity: z.number().positive("Quantity must be more than 0").max(1e9),
  rate: z.number().min(0).max(1e9),
});

const saveSchema = z.object({
  id: z.string().uuid(),
  clientName: z.string().trim().min(1).max(100),
  clientPhone: z.string().trim().min(7).max(25),
  clientEmail: z.string().trim().email().max(120).or(z.literal("")),
  siteLocation: z.string().trim().max(200),
  projectType: z.string().trim().min(1).max(80),
  builtUpArea: z.number().int().min(1).max(1_000_000).nullable(),
  gstPercent: z.number().min(0).max(28),
  discount: z.number().min(0).max(1e10),
  terms: z.string().max(4000),
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .or(z.literal("")),
  items: z.array(lineSchema).max(100),
});

export type SaveQuoteInput = z.input<typeof saveSchema>;

export const saveQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => saveSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = context.supabase;

    const { data: current, error: readErr } = await db
      .from("quotes")
      .select("status, quote_items(id)")
      .eq("id", data.id)
      .maybeSingle();
    if (readErr) fail("read", readErr);
    if (!current) throw new Error("That quote no longer exists.");
    if (current.status === "accepted") {
      throw new Error("Accepted quotes are locked. Duplicate it to make changes.");
    }

    const { error: upErr } = await db
      .from("quotes")
      .update({
        client_name: data.clientName,
        client_phone: data.clientPhone,
        client_email: data.clientEmail || null,
        site_location: data.siteLocation || null,
        project_type: data.projectType,
        built_up_area: data.builtUpArea,
        gst_percent: data.gstPercent,
        discount: data.discount,
        terms: data.terms || null,
        valid_until: data.validUntil || null,
      })
      .eq("id", data.id);
    if (upErr) fail("update", upErr);

    // Insert the new lines first, then remove the old ones, so a failed insert
    // never leaves the quote with no lines at all.
    const oldIds = current.quote_items.map((i) => i.id);
    if (data.items.length) {
      const { error: insErr } = await db
        .from("quote_items")
        .insert(data.items.map((l: QuoteLine, i) => ({ ...l, quote_id: data.id, sort_order: i })));
      if (insErr) fail("insert items", insErr);
    }
    if (oldIds.length) {
      const { error: delErr } = await db.from("quote_items").delete().in("id", oldIds);
      if (delErr) fail("delete old items", delErr);
    }
    return { ok: true };
  });

// ---------- status ----------

export const setQuoteStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string().uuid(), status: z.enum(QUOTE_STATUSES) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const now = new Date().toISOString();
    const { data: q, error } = await context.supabase
      .from("quotes")
      .update({
        status: data.status,
        ...(data.status === "sent" ? { sent_at: now } : {}),
        ...(data.status === "accepted" ? { accepted_at: now } : {}),
      })
      .eq("id", data.id)
      .select("lead_id")
      .maybeSingle();
    if (error) fail("status", error);
    // Sending a quote moves its enquiry along the pipeline.
    // (never moves a lead backwards, e.g. one already marked closed)
    if (data.status === "sent" && q?.lead_id) {
      await context.supabase
        .from("enquiry_leads")
        .update({ status: "quoted" })
        .eq("id", q.lead_id)
        .in("status", ["new", "contacted"]);
    }
    return { ok: true };
  });

// ---------- duplicate / delete ----------

/** Copy any quote (including accepted ones) into a fresh draft with a new number. */
export const duplicateQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    const { data: src, error } = await db
      .from("quotes")
      .select("*, quote_items(sort_order, description, unit, quantity, rate)")
      .eq("id", data.id)
      .maybeSingle();
    if (error) fail("read", error);
    if (!src) throw new Error("That quote no longer exists.");
    const valid = new Date();
    valid.setDate(valid.getDate() + VALID_DAYS);
    const { data: copy, error: insErr } = await db
      .from("quotes")
      .insert({
        quote_number: "pending",
        lead_id: src.lead_id,
        client_name: src.client_name,
        client_phone: src.client_phone,
        client_email: src.client_email,
        site_location: src.site_location,
        project_type: src.project_type,
        built_up_area: src.built_up_area,
        gst_percent: src.gst_percent,
        discount: src.discount,
        terms: src.terms,
        valid_until: isoDate(valid),
        created_by: context.userId,
      })
      .select("id")
      .single();
    if (insErr) fail("duplicate", insErr);
    if (src.quote_items.length) {
      const { error: itemsErr } = await db
        .from("quote_items")
        .insert(src.quote_items.map((l) => ({ ...l, quote_id: copy.id })));
      if (itemsErr) fail("duplicate items", itemsErr);
    }
    return { id: copy.id };
  });

/** Only drafts can be deleted; anything a client has seen stays on record. */
export const deleteQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error, count } = await context.supabase
      .from("quotes")
      .delete({ count: "exact" })
      .eq("id", data.id)
      .eq("status", "draft");
    if (error) fail("delete", error);
    if (!count) throw new Error("Only draft quotes can be deleted.");
    return { ok: true };
  });

// ---------- send to client ----------

/**
 * Send the quote: mark it sent, create a public link the client can open, download and
 * accept, and WhatsApp it to them automatically (when automations are on).
 */
export const sendQuoteToClient = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { sendQuote } = await import("@/lib/automation.server");
    return sendQuote(data.id);
  });
