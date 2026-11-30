import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { EVENT_NAMES } from "@/lib/analytics";

/**
 * Records one anonymous site event. Never throws to the browser: analytics must not
 * break the site. Writes go through the server-only service-role client.
 */

const eventSchema = z.object({
  sessionId: z.string().regex(/^[a-z0-9]{16,40}$/),
  name: z.enum(EVENT_NAMES),
  path: z.string().min(1).max(200),
  referrerHost: z.string().max(120).nullable(),
  utmSource: z.string().max(80).nullable(),
  utmMedium: z.string().max(80).nullable(),
  utmCampaign: z.string().max(80).nullable(),
  device: z.enum(["mobile", "tablet", "desktop"]),
});

const SESSION_CAP = 120; // events per session per 10 minutes

export const trackEvent = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const r = eventSchema.safeParse(input);
    return r.success ? r.data : null;
  })
  .handler(async ({ data }) => {
    if (!data || !process.env["SUPABASE_SERVICE_ROLE_KEY"]) return { ok: false };
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { count } = await supabaseAdmin
        .from("site_events")
        .select("id", { count: "exact", head: true })
        .eq("session_id", data.sessionId)
        .gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString());
      if ((count ?? 0) >= SESSION_CAP) return { ok: false };
      const { error } = await supabaseAdmin.from("site_events").insert({
        session_id: data.sessionId,
        name: data.name,
        path: data.path,
        referrer_host: data.referrerHost,
        utm_source: data.utmSource,
        utm_medium: data.utmMedium,
        utm_campaign: data.utmCampaign,
        device: data.device,
      });
      if (error) console.error("[track] insert failed:", error.message);
      return { ok: !error };
    } catch (e) {
      console.error("[track] failed:", e instanceof Error ? e.message : e);
      return { ok: false };
    }
  });
