import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { buildSchedule, STAGES, type Stage } from "@/lib/payments";
import { quoteTotals } from "@/lib/quote-math";
import { OFFICE_NOTES, stripOfficeNotes } from "@/lib/site-staff";

/**
 * Construction project management (admin only): project details, the stage timeline,
 * the site diary with photos, and the payment schedule. Every handler checks the admin
 * role; the tables' RLS repeats the check, and clients get read-only access in the portal.
 */

type Ctx = { supabase: SupabaseClient<Database>; userId: string };

export const MEDIA_BUCKET = "project-media";
const PHOTO_URL_TTL = 60 * 5; // 5-minute signed links

async function assertAdmin(context: Ctx) {
  const { data } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (!data) throw new Error("Forbidden");
}

function fail(where: string, error: { message: string }): never {
  console.error(`[projects] ${where}:`, error.message);
  throw new Error("Couldn't save that change. Please try again.");
}

const uuid = z.string().uuid();
const stage = z.enum(STAGES);
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .or(z.literal(""));
const orNull = (s: string) => (s === "" ? null : s);
const today = () => new Date().toISOString().slice(0, 10);

/** `<project uuid>/<uuid>.<ext>`: uploads can only ever land in their own project's folder. */
const photoPath = (projectId: string) =>
  z
    .string()
    .max(300)
    .refine(
      (p) =>
        new RegExp(
          `^${projectId}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(jpg|png|webp)$`,
        ).test(p),
      "Invalid photo path",
    );

// ---------- read ----------

export const getProject = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    const [project, milestones, updates, payments, clients] = await Promise.all([
      db.from("client_projects").select("*").eq("id", data.id).maybeSingle(),
      db
        .from("project_milestones")
        .select("*")
        .eq("project_id", data.id)
        .order("sort_order", { ascending: true }),
      db
        .from("project_updates")
        .select("*, project_photos(id, storage_path, caption, visible_to_client, created_at)")
        .eq("project_id", data.id)
        .order("created_at", { ascending: false })
        .limit(100),
      db
        .from("project_payments")
        .select("*")
        .eq("project_id", data.id)
        .order("sort_order", { ascending: true }),
      db
        .from("profiles")
        .select("id, email, full_name")
        .order("created_at", { ascending: false })
        .limit(200),
    ]);
    for (const [where, r] of [
      ["project", project],
      ["milestones", milestones],
      ["updates", updates],
      ["payments", payments],
    ] as const)
      if (r.error) fail(`read ${where}`, r.error);
    if (!project.data) return null;

    // linked quote: number, status and total for the header
    let quote: { id: string; quote_number: string; status: string; total: number } | null = null;
    if (project.data.quote_id) {
      const { data: q } = await db
        .from("quotes")
        .select("id, quote_number, status, gst_percent, discount, quote_items(quantity, rate)")
        .eq("id", project.data.quote_id)
        .maybeSingle();
      if (q)
        quote = {
          id: q.id,
          quote_number: q.quote_number,
          status: q.status,
          total: quoteTotals(q.quote_items, { gstPercent: q.gst_percent, discount: q.discount })
            .total,
        };
    }

    // one batch of short-lived signed links for every photo on the page
    const paths = (updates.data ?? []).flatMap((u) => u.project_photos.map((p) => p.storage_path));
    const urls: Record<string, string> = {};
    if (paths.length) {
      const { data: signed } = await db.storage
        .from(MEDIA_BUCKET)
        .createSignedUrls(paths, PHOTO_URL_TTL);
      for (const s of signed ?? []) if (s.path && s.signedUrl) urls[s.path] = s.signedUrl;
    }

    return {
      project: project.data,
      quote,
      milestones: milestones.data ?? [],
      updates: (updates.data ?? []).map((u) => ({
        ...u,
        project_photos: u.project_photos.map((p) => ({ ...p, url: urls[p.storage_path] ?? null })),
      })),
      payments: payments.data ?? [],
      clients: clients.data ?? [],
    };
  });

export type ProjectDetail = NonNullable<Awaited<ReturnType<typeof getProject>>>;

// ---------- project details ----------

export const updateProjectDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: uuid,
        title: z.string().trim().min(2).max(120),
        location: z.string().trim().max(120),
        clientUserId: uuid.nullable(),
        summary: z.string().trim().max(600),
        stage,
        contractValue: z.number().min(0).max(1e11).nullable(),
        startDate: isoDate,
        targetHandover: isoDate,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await context.supabase
      .from("client_projects")
      .update({
        title: data.title,
        location: data.location || null,
        client_user_id: data.clientUserId,
        summary: data.summary || null,
        stage: data.stage,
        contract_value: data.contractValue,
        start_date: orNull(data.startDate),
        target_handover: orNull(data.targetHandover),
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);
    if (error) fail("update project", error);
    return { ok: true };
  });

/** Start a project from an accepted quote, carrying over the client, site and total. */
export const createProjectFromQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ quoteId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    return startProjectFromQuote(context.supabase, data.quoteId);
  });

/**
 * Creates the project for an accepted quote (once; later calls return the same project),
 * with its seven stage milestones. Used by the admin button and when a client accepts
 * the quote online (then with the service-role client).
 */
export async function startProjectFromQuote(db: SupabaseClient<Database>, quoteId: string) {
  const { data: existing } = await db
    .from("client_projects")
    .select("id")
    .eq("quote_id", quoteId)
    .maybeSingle();
  if (existing) return { id: existing.id };

  const { data: q, error } = await db
    .from("quotes")
    .select(
      "id, status, client_name, project_type, site_location, gst_percent, discount, quote_items(quantity, rate)",
    )
    .eq("id", quoteId)
    .maybeSingle();
  if (error) fail("read quote", error);
  if (!q) throw new Error("That quote no longer exists.");
  if (q.status !== "accepted") throw new Error("Only accepted quotes can start a project.");

  const total = quoteTotals(q.quote_items, {
    gstPercent: q.gst_percent,
    discount: q.discount,
  }).total;
  const { data: p, error: insErr } = await db
    .from("client_projects")
    .insert({
      title: `${q.project_type} for ${q.client_name}`.slice(0, 120),
      location: q.site_location,
      quote_id: q.id,
      contract_value: total,
      start_date: today(),
      stage: "Site marking",
    })
    .select("id")
    .single();
  if (insErr) fail("create project", insErr);
  await seedMilestones(db, p.id, today(), null);
  return { id: p.id };
}

// ---------- milestones ----------

/** Seven stage milestones, with planned dates spread evenly between start and handover. */
async function seedMilestones(
  db: SupabaseClient<Database>,
  projectId: string,
  start: string | null,
  end: string | null,
) {
  const a = start ? Date.parse(start) : NaN,
    b = end ? Date.parse(end) : NaN;
  const span = Number.isFinite(a) && Number.isFinite(b) && b > a ? b - a : null;
  const rows = STAGES.map((s, i) => ({
    project_id: projectId,
    stage: s,
    title: s,
    sort_order: i,
    planned_date: span
      ? new Date(a + (span * (i + 1)) / STAGES.length).toISOString().slice(0, 10)
      : null,
  }));
  const { error } = await db
    .from("project_milestones")
    .upsert(rows, { onConflict: "project_id,stage", ignoreDuplicates: true });
  if (error) fail("seed milestones", error);
}

export const initMilestones = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ projectId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { data: p } = await context.supabase
      .from("client_projects")
      .select("start_date, target_handover")
      .eq("id", data.projectId)
      .maybeSingle();
    if (!p) throw new Error("That project no longer exists.");
    await seedMilestones(context.supabase, data.projectId, p.start_date, p.target_handover);
    return { ok: true };
  });

export const saveMilestone = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: uuid,
        title: z.string().trim().min(1).max(120),
        plannedDate: isoDate,
        completedOn: isoDate,
        notes: z.string().trim().max(500),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await context.supabase
      .from("project_milestones")
      .update({
        title: data.title,
        planned_date: orNull(data.plannedDate),
        completed_on: orNull(data.completedOn),
        notes: data.notes || null,
      })
      .eq("id", data.id);
    if (error) fail("save milestone", error);
    return { ok: true };
  });

// ---------- site diary ----------

export const addProjectUpdate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        projectId: uuid,
        body: z.string().trim().min(1, "Write a short note").max(2000),
        stage: stage.nullable(),
        visibleToClient: z.boolean(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { data: u, error } = await context.supabase
      .from("project_updates")
      .insert({
        project_id: data.projectId,
        author_id: context.userId,
        body: data.body,
        stage: data.stage,
        visible_to_client: data.visibleToClient,
      })
      .select("id")
      .single();
    if (error) fail("add update", error);
    return { id: u.id };
  });

/** Record photos that the browser already uploaded to `<projectId>/…` in the bucket. */
export const addProjectPhotos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => {
    const base = z
      .object({
        projectId: uuid,
        updateId: uuid,
        visibleToClient: z.boolean(),
        photos: z
          .array(z.object({ path: z.string(), caption: z.string().trim().max(200) }))
          .min(1)
          .max(20),
      })
      .parse(input);
    const path = photoPath(base.projectId);
    return { ...base, photos: base.photos.map((p) => ({ ...p, path: path.parse(p.path) })) };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await context.supabase.from("project_photos").insert(
      data.photos.map((p) => ({
        project_id: data.projectId,
        update_id: data.updateId,
        storage_path: p.path,
        caption: p.caption || null,
        visible_to_client: data.visibleToClient,
      })),
    );
    if (error) fail("add photos", error);
    return { ok: true };
  });

/** Hiding an entry hides its photos too, so a client never sees a photo out of context. */
export const setUpdateVisibility = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: uuid, visible: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    // a supervisor's WhatsApp entry carries office notes (labour, materials, problems):
    // they are cut off before the client can see the entry
    let body: string | undefined;
    if (data.visible) {
      const { data: row } = await db
        .from("project_updates")
        .select("body")
        .eq("id", data.id)
        .maybeSingle();
      if (row && row.body.includes(OFFICE_NOTES)) body = stripOfficeNotes(row.body);
    }
    const { error } = await db
      .from("project_updates")
      .update({ visible_to_client: data.visible, ...(body ? { body } : {}) })
      .eq("id", data.id);
    if (error) fail("update visibility", error);
    const { error: pErr } = await db
      .from("project_photos")
      .update({ visible_to_client: data.visible })
      .eq("update_id", data.id);
    if (pErr) fail("photo visibility", pErr);
    return { ok: true };
  });

export const deleteProjectUpdate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    const { data: photos } = await db
      .from("project_photos")
      .select("storage_path")
      .eq("update_id", data.id);
    const { error } = await db.from("project_updates").delete().eq("id", data.id);
    if (error) fail("delete update", error);
    // rows are gone (cascade); now remove the files so storage doesn't fill with orphans
    const paths = (photos ?? []).map((p) => p.storage_path);
    if (paths.length) await db.storage.from(MEDIA_BUCKET).remove(paths);
    return { ok: true };
  });

export const deleteProjectPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    const { data: row } = await db
      .from("project_photos")
      .select("storage_path")
      .eq("id", data.id)
      .maybeSingle();
    const { error } = await db.from("project_photos").delete().eq("id", data.id);
    if (error) fail("delete photo", error);
    if (row) await db.storage.from(MEDIA_BUCKET).remove([row.storage_path]);
    return { ok: true };
  });

// ---------- payments ----------

/** Fill an empty schedule from the contract value, due on each stage's planned date. */
export const generatePayments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ projectId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    const [{ data: p }, { count }, { data: ms }] = await Promise.all([
      db.from("client_projects").select("contract_value").eq("id", data.projectId).maybeSingle(),
      db
        .from("project_payments")
        .select("id", { count: "exact", head: true })
        .eq("project_id", data.projectId),
      db.from("project_milestones").select("stage, planned_date").eq("project_id", data.projectId),
    ]);
    if (!p?.contract_value) throw new Error("Set the contract value first.");
    if (count) throw new Error("This project already has a payment schedule.");
    const due = new Map((ms ?? []).map((m) => [m.stage, m.planned_date]));
    const lines = buildSchedule(Number(p.contract_value));
    const { error } = await db.from("project_payments").insert(
      lines.map((l, i) => ({
        project_id: data.projectId,
        stage: l.stage,
        label: l.label,
        amount: l.amount,
        due_date: due.get(l.stage) ?? null,
        sort_order: i,
      })),
    );
    if (error) fail("generate payments", error);
    return { ok: true };
  });

const paymentSchema = z.object({
  id: uuid.nullable(),
  projectId: uuid,
  stage: stage.nullable(),
  label: z.string().trim().min(1, "Give the instalment a name").max(120),
  amount: z.number().positive("Amount must be more than 0").max(1e11),
  dueDate: isoDate,
  paidOn: isoDate,
  paymentRef: z.string().trim().max(80),
  sortOrder: z.number().int().min(0).max(1000),
});

export const savePayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => paymentSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const row = {
      project_id: data.projectId,
      stage: data.stage as Stage | null,
      label: data.label,
      amount: data.amount,
      due_date: orNull(data.dueDate),
      paid_on: orNull(data.paidOn),
      payment_ref: data.paymentRef || null,
      sort_order: data.sortOrder,
    };
    const { error } = data.id
      ? await context.supabase
          .from("project_payments")
          .update(row)
          .eq("id", data.id)
          .eq("project_id", data.projectId)
      : await context.supabase.from("project_payments").insert(row);
    if (error) fail("save payment", error);
    return { ok: true };
  });

export const deletePayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await context.supabase.from("project_payments").delete().eq("id", data.id);
    if (error) fail("delete payment", error);
    return { ok: true };
  });
