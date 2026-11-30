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

/** Public URL of an object in the public `portfolio` bucket. */
export function portfolioImageUrl(path: string) {
  const base = process.env["SUPABASE_URL"] ?? "";
  return `${base}/storage/v1/object/public/portfolio/${path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
}
