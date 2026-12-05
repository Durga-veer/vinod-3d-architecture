import { createServerFn } from "@tanstack/react-start";
import { HEARTBEAT_EVERY_MS, heartbeatDue } from "@/lib/heartbeat";

/**
 * Public, no input, returns nothing private. Runs the due automations at most once every
 * 10 minutes per server instance, and only while the main Automations switch is on. Safe
 * to call often: the run is idempotent (dedupe keys) and respects quiet hours.
 */
let lastRun = 0;
let running = false;

export const automationHeartbeat = createServerFn({ method: "POST" }).handler(async () => {
  const now = Date.now();
  if (!process.env["SUPABASE_SERVICE_ROLE_KEY"] || running || !heartbeatDue(lastRun, now))
    return { ok: true };
  running = true;
  lastRun = now;
  try {
    const { loadSettings, runTick } = await import("@/lib/automation.server");
    const settings = await loadSettings();
    if (settings.master_enabled) await runTick();
  } catch (e) {
    console.error("[heartbeat] run failed:", e instanceof Error ? e.message : e);
    lastRun = now - HEARTBEAT_EVERY_MS + 60_000; // try again in a minute, not ten
  } finally {
    running = false;
  }
  return { ok: true };
});
