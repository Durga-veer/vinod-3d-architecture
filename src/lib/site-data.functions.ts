import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import type { Database } from "@/integrations/supabase/types";
import { z } from "zod";
import type { ProjectCategory } from "@/config/site";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { createPublicSupabase, signPortfolioUrls } from "@/lib/public-supabase";
import { DEFAULT_SITE_DATA, isRateKey, type SiteData } from "@/lib/site-data";
import { cached, CACHE, forgetSiteData } from "@/lib/cache";

const CATEGORIES = ["Residential", "Commercial", "Industrial", "Government"] as const;

/**
 * Everything the public homepage needs from the database. Each part falls back to the
 * built-in defaults on its own, so a hiccup in one table never blanks the site.
 */
export const getPublicSiteData = createServerFn({ method: "GET" }).handler(
  // Every visit used to read three tables and sign every photo. The result changes only when
  // the owner edits the site, so it is kept for a minute (photo links stay valid for five).
  (): Promise<SiteData> => cached(CACHE.publicSite, 60_000, readPublicSiteData),
);

async function readPublicSiteData(): Promise<SiteData> {
  let db: ReturnType<typeof createPublicSupabase>;
  try {
    db = createPublicSupabase();
  } catch {
    return DEFAULT_SITE_DATA;
  }
  const [settings, rates, portfolio] = await Promise.all([
    db.from("site_settings").select("*").eq("id", 1).maybeSingle(),
    db.from("rate_cards").select("*"),
    db
      .from("portfolio_projects")
      .select("*")
      .eq("is_published", true)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(24),
  ]);

  const out: SiteData = { ...DEFAULT_SITE_DATA, rates: { ...DEFAULT_SITE_DATA.rates } };
  if (settings.data) {
    out.phone = settings.data.phone;
    out.phoneLabel = settings.data.phone_label;
    out.showGhmcBadge = settings.data.show_ghmc_badge;
    out.showWarrantyBadge = settings.data.show_warranty_badge;
  }
  for (const r of rates.data ?? []) {
    if (!isRateKey(r.project_type)) continue;
    // A typo like 27,000 for 2,700 would show visitors a crore-sized estimate; keep the
    // built-in rate for that type instead (the admin form now rejects these on save).
    if (r.rate_hi < r.rate_lo || r.rate_hi > r.rate_lo * 3) {
      console.error(`[site-data] ignoring implausible ${r.project_type} rate`);
      continue;
    }
    out.rates[r.project_type] = {
      lo: r.rate_lo,
      hi: r.rate_hi,
      base: Number(r.base_months),
      perK: Number(r.months_per_1000),
    };
  }
  // An empty portfolio keeps the built-in showcase until the owner adds real projects.
  if (portfolio.data && portfolio.data.length > 0) {
    // Photos are private and signed with the server key. Without that key (a checkout
    // missing the server secrets) show the projects without photos, like a signing error,
    // rather than failing the whole homepage.
    let urls: Record<string, string> = {};
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      urls = await signPortfolioUrls(
        supabaseAdmin,
        portfolio.data.map((p) => p.image_path ?? ""),
      );
    } catch (e) {
      console.error("[portfolio] signing unavailable:", (e as Error).message);
    }
    out.projects = portfolio.data.map((p) => ({
      title: p.title,
      cat: p.category as ProjectCategory,
      img: p.image_path ? (urls[p.image_path] ?? "") : "",
      loc: p.location,
      scale: p.scale,
      value: p.value_label,
      desc: p.description,
    }));
  }
  for (const e of [settings.error, rates.error, portfolio.error])
    if (e) console.error("[site-data] read failed:", e.message);
  return out;
}

// ---------- admin ----------

async function assertAdmin(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const { data } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (!data) throw new Error("Forbidden");
}

export const getAdminSiteData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const [settings, rates, portfolio] = await Promise.all([
      context.supabase.from("site_settings").select("*").eq("id", 1).maybeSingle(),
      context.supabase.from("rate_cards").select("*").order("project_type"),
      context.supabase
        .from("portfolio_projects")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false }),
    ]);
    for (const e of [settings.error, rates.error, portfolio.error])
      if (e) throw new Error(e.message);
    const urls = await signPortfolioUrls(
      context.supabase,
      (portfolio.data ?? []).map((p) => p.image_path ?? ""),
    );
    return {
      settings: settings.data,
      rates: rates.data ?? [],
      portfolio: (portfolio.data ?? []).map((p) => ({
        ...p,
        image_url: p.image_path ? (urls[p.image_path] ?? null) : null,
      })),
    };
  });

const settingsSchema = z.object({
  phone: z
    .string()
    .trim()
    .regex(/^\+\d{7,19}$/, "Use international format with no spaces, e.g. +919849012345"),
  phoneLabel: z.string().trim().min(7).max(25),
  showGhmcBadge: z.boolean(),
  showWarrantyBadge: z.boolean(),
});

export const updateSiteSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => settingsSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await context.supabase
      .from("site_settings")
      .update({
        phone: data.phone,
        phone_label: data.phoneLabel,
        show_ghmc_badge: data.showGhmcBadge,
        show_warranty_badge: data.showWarrantyBadge,
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1);
    if (error) throw new Error(error.message);
    forgetSiteData();
    return { ok: true };
  });

const rateSchema = z
  .object({
    projectType: z.enum(["Villa", "Commercial", "Apartment", "Renovation"]),
    rateLo: z.number().int().min(100).max(100000),
    rateHi: z.number().int().min(100).max(100000),
    baseMonths: z.number().min(0).max(60),
    monthsPer1000: z.number().min(0).max(20),
  })
  .refine((r) => r.rateHi >= r.rateLo, { message: "High rate must be at least the low rate" })
  // catches an extra zero (2,700 typed as 27,000), which the estimator would show as is
  .refine((r) => r.rateHi <= r.rateLo * 3, {
    message: "High rate can be at most 3× the low rate. Check for an extra zero.",
  });

export const updateRateCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => rateSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await context.supabase.from("rate_cards").upsert({
      project_type: data.projectType,
      rate_lo: data.rateLo,
      rate_hi: data.rateHi,
      base_months: data.baseMonths,
      months_per_1000: data.monthsPer1000,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    forgetSiteData();
    return { ok: true };
  });

const portfolioSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(120),
  category: z.enum(CATEGORIES),
  location: z.string().trim().max(120),
  scale: z.string().trim().max(80),
  valueLabel: z.string().trim().max(40),
  description: z.string().trim().max(600),
  // only paths inside the portfolio bucket that this admin UI generates
  imagePath: z
    .string()
    .regex(/^projects\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/)
    .nullable(),
  sortOrder: z.number().int().min(-1000).max(1000),
  isPublished: z.boolean(),
});

export const savePortfolioProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => portfolioSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const row = {
      title: data.title,
      category: data.category,
      location: data.location,
      scale: data.scale,
      value_label: data.valueLabel,
      description: data.description,
      image_path: data.imagePath,
      sort_order: data.sortOrder,
      is_published: data.isPublished,
      updated_at: new Date().toISOString(),
    };
    const { error } = data.id
      ? await context.supabase.from("portfolio_projects").update(row).eq("id", data.id)
      : await context.supabase.from("portfolio_projects").insert(row);
    if (error) throw new Error(error.message);
    forgetSiteData();
    return { ok: true };
  });

export const deletePortfolioProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { data: row } = await context.supabase
      .from("portfolio_projects")
      .select("image_path")
      .eq("id", data.id)
      .maybeSingle();
    const { error } = await context.supabase.from("portfolio_projects").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    // tidy up the photo; a leftover file is harmless if this fails
    if (row?.image_path) await context.supabase.storage.from("portfolio").remove([row.image_path]);
    forgetSiteData();
    return { ok: true };
  });
