import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database, Json } from "@/integrations/supabase/types";
import {
  normalizePost,
  OFFICE_NOTES,
  parseStaff,
  stripOfficeNotes,
  type StaffEntry,
} from "@/lib/site-staff";

/** Admin screens for Phase 2: the supervisor list, new site entries to review, and posts. */

type Ctx = { supabase: SupabaseClient<Database>; userId: string };
const BUCKET = "project-media";
const URL_TTL = 60 * 30;

async function assertAdmin(context: Ctx) {
  const { data } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (!data) throw new Error("Forbidden");
}

function fail(where: string, error: { message: string }): never {
  console.error(`[site-staff] ${where}:`, error.message);
  throw new Error("Something went wrong. Please try again.");
}

async function sign(db: SupabaseClient<Database>, paths: string[]) {
  if (paths.length === 0) return {} as Record<string, string>;
  const { data } = await db.storage.from(BUCKET).createSignedUrls(paths, URL_TTL);
  return Object.fromEntries(
    (data ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : [])),
  );
}

// ---------- supervisors ----------

export const getSiteStaff = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    const [settings, projects] = await Promise.all([
      db.from("automation_settings").select("automations").eq("id", 1).maybeSingle(),
      db
        .from("client_projects")
        .select("id, title, stage")
        .order("created_at", { ascending: false })
        .limit(200),
    ]);
    if (projects.error) fail("projects", projects.error);
    return {
      staff: parseStaff(settings.data?.automations),
      projects: (projects.data ?? []).filter((p) => p.stage !== "Handover"),
    };
  });

const staffSchema = z.object({
  staff: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Enter a name").max(80),
        phone: z
          .string()
          .transform((s) => s.replace(/\D/g, ""))
          .refine((s) => s.length >= 10 && s.length <= 15, "Enter a 10-digit mobile number"),
        projectIds: z.array(z.string().uuid()).max(50),
        autoPublish: z.boolean(),
      }),
    )
    .max(100),
});

export const saveSiteStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => staffSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    // Indian numbers without a country code get +91
    const staff: StaffEntry[] = data.staff.map((s) => ({
      ...s,
      phone: s.phone.length === 10 ? `91${s.phone}` : s.phone,
    }));
    const tails = staff.map((s) => s.phone.slice(-10));
    if (new Set(tails).size !== tails.length)
      throw new Error("Two people have the same phone number.");
    const { data: row } = await db
      .from("automation_settings")
      .select("automations")
      .eq("id", 1)
      .maybeSingle();
    const all = (row?.automations ?? {}) as Record<string, Record<string, unknown>>;
    const next = { ...all, site_diary: { ...(all["site_diary"] ?? {}), staff } } as {
      [key: string]: Json;
    };
    const { error } = await db
      .from("automation_settings")
      .update({ automations: next, updated_at: new Date().toISOString() })
      .eq("id", 1);
    if (error) fail("save staff", error);
    return { ok: true, count: staff.length };
  });

// ---------- new entries from site, waiting for review ----------

export const listSiteEntries = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
    const { data, error } = await db
      .from("project_updates")
      .select(
        "id, body, stage, created_at, project_id, client_projects(title), project_photos(storage_path)",
      )
      .is("author_id", null)
      .eq("visible_to_client", false)
      .like("body", `%${OFFICE_NOTES.trim().split("\n").pop() ?? ""}%`)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(30);
    if (error) fail("site entries", error);
    const rows = data ?? [];
    const urls = await sign(
      db,
      rows.flatMap((r) => r.project_photos.slice(0, 4).map((p) => p.storage_path)),
    );
    return rows.map((r) => {
      const i = r.body.indexOf(OFFICE_NOTES);
      return {
        id: r.id,
        projectId: r.project_id,
        project: (Array.isArray(r.client_projects) ? r.client_projects[0] : r.client_projects)
          ?.title,
        stage: r.stage,
        createdAt: r.created_at,
        clientText: stripOfficeNotes(r.body),
        officeNotes: i < 0 ? "" : r.body.slice(i + OFFICE_NOTES.length).trim(),
        photoCount: r.project_photos.length,
        photos: r.project_photos
          .slice(0, 4)
          .map((p) => urls[p.storage_path])
          .filter((u): u is string => !!u),
      };
    });
  });

/** Show a supervisor's entry to the client: office notes are cut, the client line can be edited. */
export const publishSiteEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string().uuid(), text: z.string().trim().min(1).max(2000) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    const { error } = await db
      .from("project_updates")
      .update({ body: data.text, visible_to_client: true })
      .eq("id", data.id);
    if (error) fail("publish", error);
    const { error: pErr } = await db
      .from("project_photos")
      .update({ visible_to_client: true })
      .eq("update_id", data.id);
    if (pErr) fail("publish photos", pErr);
    return { ok: true };
  });

/** Keep an entry for the office only: it stays hidden and leaves the review list. */
export const keepEntryPrivate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    const { data: row } = await db
      .from("project_updates")
      .select("body")
      .eq("id", data.id)
      .maybeSingle();
    if (!row) return { ok: true };
    // the office notes become the entry; the marker goes, so it is no longer "waiting"
    const i = row.body.indexOf(OFFICE_NOTES);
    const body = i < 0 ? row.body : row.body.slice(i + OFFICE_NOTES.length).trim();
    const { error } = await db
      .from("project_updates")
      .update({ body: `Office note: ${body}`.slice(0, 2000), author_id: context.userId })
      .eq("id", data.id);
    if (error) fail("keep private", error);
    return { ok: true };
  });

// ---------- posts from site photos ----------

export const listPostCandidates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const db = context.supabase;
    const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
    const { data, error } = await db
      .from("project_updates")
      .select(
        "id, body, stage, created_at, visible_to_client, client_projects(title), project_photos!inner(storage_path)",
      )
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(30);
    if (error) fail("post candidates", error);
    const rows = data ?? [];
    const urls = await sign(
      db,
      rows.flatMap((r) => r.project_photos.slice(0, 10).map((p) => p.storage_path)),
    );
    return rows.map((r) => ({
      id: r.id,
      project: (Array.isArray(r.client_projects) ? r.client_projects[0] : r.client_projects)?.title,
      stage: r.stage,
      createdAt: r.created_at,
      shownToClient: r.visible_to_client,
      text: stripOfficeNotes(r.body),
      photos: r.project_photos
        .slice(0, 10)
        .map((p) => urls[p.storage_path])
        .filter((u): u is string => !!u),
    }));
  });

export const draftSocialPost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { data: u } = await context.supabase
      .from("project_updates")
      .select("body, stage, project_photos(id)")
      .eq("id", data.id)
      .maybeSingle();
    if (!u) throw new Error("Entry not found.");
    const { runAiJson } = await import("@/lib/ai-run.server");
    const { SOCIAL_POST_SYSTEM } = await import("@/lib/ai-prompts");
    const raw = await runAiJson<unknown>({
      feature: "social_post",
      actor: { userId: context.userId },
      system: SOCIAL_POST_SYSTEM,
      prompt: `Site-diary entry (Hyderabad home under construction):\nStage: ${u.stage ?? "not given"}\nNote: ${stripOfficeNotes(u.body).slice(0, 1500)}\nPhotos: ${u.project_photos.length}`,
      maxTokens: 900,
    });
    const post = normalizePost(raw);
    if (!post) throw new Error("The AI didn't write a usable post. Please try again.");
    return post;
  });
