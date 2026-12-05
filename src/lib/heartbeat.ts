/**
 * The automations run without any scheduler to set up: whenever someone opens the website
 * (a visitor, or the owner opening admin), the browser sends a small "heartbeat" and the
 * server runs whatever is due. Both sides throttle it, and every message has a dedupe key,
 * so extra heartbeats never send anything twice.
 */
export const HEARTBEAT_EVERY_MS = 10 * 60_000;
export const HEARTBEAT_STORAGE_KEY = "vc-automation-heartbeat";

/** True when the last heartbeat (a ms timestamp, or nothing) is old enough to send another. */
export function heartbeatDue(last: number | string | null | undefined, now: number): boolean {
  const t = typeof last === "string" ? Number(last) : (last ?? 0);
  if (!Number.isFinite(t) || t <= 0 || t > now) return true;
  return now - t >= HEARTBEAT_EVERY_MS;
}
