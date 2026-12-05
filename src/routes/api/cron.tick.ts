import { createFileRoute } from "@tanstack/react-router";

/**
 * Called every 10 minutes by the database scheduler (pg_cron + pg_net) with
 * `Authorization: Bearer <LOVABLE_CRON_SECRET>`. Plans the due automations, queues them
 * and sends what is due. Safe to call more often: every message has a fixed dedupe key.
 */
export const Route = createFileRoute("/api/cron/tick")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authenticateCronRequest } = await import("@/integrations/supabase/cron-auth");
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;
        try {
          const { runTick } = await import("@/lib/automation.server");
          return Response.json(await runTick());
        } catch (e) {
          console.error("[cron] tick failed:", e instanceof Error ? e.message : e);
          return Response.json({ ok: false }, { status: 500 });
        }
      },
    },
  },
});
