/**
 * First-party analytics helpers (pure parts). Privacy by design:
 * - no cookies: a random id in sessionStorage, gone when the tab closes;
 * - no IP addresses, no names or phone numbers in events;
 * - only the referring site's host, never the full URL.
 */

/** Keep in sync with the CHECK constraint on `site_events.name`. */
export const EVENT_NAMES = [
  "page_view",
  "estimator_used",
  "enquiry_submitted",
  "assistant_opened",
  "assistant_message",
  "whatsapp_click",
  "call_click",
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

export type Device = "mobile" | "tablet" | "desktop";

export function deviceFor(width: number): Device {
  if (width < 768) return "mobile";
  if (width < 1100) return "tablet";
  return "desktop";
}

/** Host of the referring site, or null for direct visits and our own pages. */
export function referrerHost(referrer: string, ownHost: string): string | null {
  if (!referrer) return null;
  try {
    const h = new URL(referrer).hostname.replace(/^www\./, "").toLowerCase();
    if (!h || h === ownHost.replace(/^www\./, "").toLowerCase()) return null;
    return h.slice(0, 120);
  } catch {
    return null;
  }
}

export type Utm = { source: string | null; medium: string | null; campaign: string | null };

const utmValue = (v: string | null) => {
  const t = v
    ?.trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, "")
    .slice(0, 80);
  return t || null;
};

export function parseUtm(search: string): Utm {
  const q = new URLSearchParams(search);
  return {
    source: utmValue(q.get("utm_source")),
    medium: utmValue(q.get("utm_medium")),
    campaign: utmValue(q.get("utm_campaign")),
  };
}

/** Group a referrer or utm source into a channel the owner recognises. */
export function channelFor(e: { utm_source: string | null; referrer_host: string | null }) {
  const src = (e.utm_source ?? e.referrer_host ?? "").toLowerCase();
  if (!src) return "Direct";
  if (/google|bing|duckduckgo|yahoo/.test(src)) return "Search";
  if (/facebook|instagram|fb\.|t\.co|twitter|x\.com|linkedin|youtube/.test(src)) return "Social";
  if (/whatsapp|wa\.me/.test(src)) return "WhatsApp";
  return "Other sites";
}

/** Where an enquiry came from, from the tag the lead functions put on `details`. */
export function leadSource(details: string | null): "Estimator" | "Assistant" | "Contact form" {
  if (details?.startsWith("[Estimator]")) return "Estimator";
  if (details?.startsWith("[Assistant]")) return "Assistant";
  return "Contact form";
}

/** A tracking path without query strings or ids, so pages group cleanly. */
export function cleanPath(pathname: string) {
  const p = pathname
    .split("?")[0]!
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":id")
    .slice(0, 200);
  return p || "/";
}

/** Share of `part` in `whole` as a whole percentage (0 when whole is 0). */
export const pct = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 100) : 0;
