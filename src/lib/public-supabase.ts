import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

/**
 * Server-side Supabase client using the publishable key, for public reads that RLS allows
 * (and the local-dev fallback in leads.functions). Call only inside server function handlers.
 */
export function createPublicSupabase() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Backend configuration is missing.");
  return createClient<Database>(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        // new-style publishable keys are opaque, not bearer JWTs
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) {
          h.delete("Authorization");
        }
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}

/** How long a portfolio photo link stays valid (the bucket is private). */
export const PORTFOLIO_URL_TTL_SECONDS = 60 * 60 * 24;

/**
 * Signed links for photos in the private `portfolio` bucket, keyed by path.
 * Storage rules decide which paths the given client may sign; unsigned paths are omitted.
 */
export async function signPortfolioUrls(
  db: Pick<ReturnType<typeof createPublicSupabase>, "storage">,
  paths: string[],
): Promise<Record<string, string>> {
  const unique = [...new Set(paths.filter(Boolean))];
  if (unique.length === 0) return {};
  const { data, error } = await db.storage
    .from("portfolio")
    .createSignedUrls(unique, PORTFOLIO_URL_TTL_SECONDS);
  if (error) {
    console.error("[portfolio] signing failed:", error.message);
    return {};
  }
  const out: Record<string, string> = {};
  for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
  return out;
}
