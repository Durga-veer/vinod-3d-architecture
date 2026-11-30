import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Same seven stages as the homepage 3D construction story. The earlier five
// (Foundation … Handover) are all included, so existing project rows stay valid.
export const PROJECT_STAGES = [
  "Site marking",
  "Foundation",
  "Brickwork",
  "Structure",
  "Finishing",
  "Landscaping",
  "Handover",
] as const;

const profileSchema = z.object({
  fullName: z.string().trim().min(1, "Name is required").max(100),
  phone: z.string().trim().max(25).optional().default(""),
});

const createProjectSchema = z.object({
  clientUserId: z.string().uuid().nullable(),
  title: z.string().trim().min(2, "Project title is required").max(120),
  location: z.string().trim().max(120).optional().default(""),
  stage: z.enum(PROJECT_STAGES).default("Site marking"),
  summary: z.string().trim().max(600).optional().default(""),
});

const updateStageSchema = z.object({
  id: z.string().uuid(),
  stage: z.enum(PROJECT_STAGES),
  summary: z.string().trim().max(600).optional().default(""),
});

const addDocSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(1, "Document title is required").max(120),
  category: z.string().trim().min(1).max(60).default("Drawing"),
  fileUrl: z
    .string()
    .trim()
    .url("Enter a valid https:// link")
    .refine((u) => u.startsWith("https://"), "Use a secure https:// link"),
});

export const getMyPortalData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [{ data: isAdmin }, { data: profile }, { data: projects, error }] = await Promise.all([
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
      context.supabase
        .from("profiles")
        .select("id, email, full_name, phone")
        .eq("id", context.userId)
        .maybeSingle(),
      context.supabase
        .from("client_projects")
        .select(
          "id, title, location, stage, summary, updated_at, project_documents(id, title, category, file_url, created_at)",
        )
        .eq("client_user_id", context.userId)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);
    if (error) throw new Error(error.message);
    return {
      isAdmin: Boolean(isAdmin),
      profile: profile ?? { id: context.userId, email: null, full_name: null, phone: null },
      projects: projects ?? [],
    };
  });

export const updateMyProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => profileSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("profiles").upsert({
      id: context.userId,
      full_name: data.fullName,
      phone: data.phone || null,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listAdminProjectsAndClients = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!isAdmin) return { isAdmin: false as const, projects: [], clients: [] };
    const [{ data: projects, error: pErr }, { data: clients, error: cErr }] = await Promise.all([
      context.supabase
        .from("client_projects")
        .select(
          "id, client_user_id, title, location, stage, summary, updated_at, project_documents(id, title, category, file_url, created_at)",
        )
        .order("created_at", { ascending: false })
        .limit(100),
      context.supabase
        .from("profiles")
        .select("id, email, full_name, phone")
        .order("created_at", { ascending: false })
        .limit(200),
    ]);
    if (pErr) throw new Error(pErr.message);
    if (cErr) throw new Error(cErr.message);
    return { isAdmin: true as const, projects: projects ?? [], clients: clients ?? [] };
  });

export const createClientProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => createProjectSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!isAdmin) throw new Error("Forbidden");
    const { error } = await context.supabase.from("client_projects").insert({
      client_user_id: data.clientUserId,
      title: data.title,
      location: data.location || null,
      stage: data.stage,
      summary: data.summary || null,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const updateClientProjectStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => updateStageSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!isAdmin) throw new Error("Forbidden");
    const { error } = await context.supabase
      .from("client_projects")
      .update({
        stage: data.stage,
        summary: data.summary || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const addProjectDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => addDocSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!isAdmin) throw new Error("Forbidden");
    const { error } = await context.supabase.from("project_documents").insert({
      project_id: data.projectId,
      title: data.title,
      category: data.category,
      file_url: data.fileUrl,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
