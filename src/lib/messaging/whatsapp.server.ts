/**
 * Sends WhatsApp messages through Meta's Cloud API. Server-only: it reads the secrets
 * WHATSAPP_TOKEN and WHATSAPP_PHONE_ID (set as Cloudflare secrets).
 *
 * Until those secrets exist the sender runs in simulate mode: nothing leaves the server,
 * and the outbox records the message as "simulated" so the whole flow can be tested.
 */
import { GRAPH_VERSION, templateBody, textBody } from "@/lib/messaging/meta";

export type SendResult =
  | { ok: true; simulated: boolean; providerId: string | null }
  | { ok: false; error: string; retryable: boolean };

const env = (k: string) => process.env[k]?.trim() || "";

export function whatsappConfigured() {
  return !!(env("WHATSAPP_TOKEN") && env("WHATSAPP_PHONE_ID"));
}

async function post(body: unknown): Promise<SendResult> {
  if (!whatsappConfigured()) return { ok: true, simulated: true, providerId: null };
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${env("WHATSAPP_PHONE_ID")}/messages`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env("WHATSAPP_TOKEN")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      messages?: { id?: string }[];
      error?: { message?: string; code?: number };
    };
    if (!res.ok) {
      return {
        ok: false,
        error: (json.error?.message ?? `HTTP ${res.status}`).slice(0, 900),
        // rate limits and server errors are worth another try; bad numbers/templates aren't
        retryable: res.status === 429 || res.status >= 500,
      };
    }
    return { ok: true, simulated: false, providerId: json.messages?.[0]?.id ?? null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Network error", retryable: true };
  }
}

export const sendTemplate = (to: string, name: string, lang: string, params: string[]) =>
  post(templateBody(to, name, lang, params));

export const sendText = (to: string, body: string) => post(textBody(to, body));

/** Downloads an inbound photo or voice note (two steps: look up its URL, then fetch it). */
export async function downloadMedia(
  mediaId: string,
): Promise<{ bytes: ArrayBuffer; mime: string } | null> {
  if (!whatsappConfigured()) return null;
  const auth = { Authorization: `Bearer ${env("WHATSAPP_TOKEN")}` };
  try {
    const meta = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${mediaId}`, {
      headers: auth,
      signal: AbortSignal.timeout(10_000),
    });
    if (!meta.ok) return null;
    const info = (await meta.json()) as { url?: string; mime_type?: string };
    if (!info.url) return null;
    const file = await fetch(info.url, { headers: auth, signal: AbortSignal.timeout(20_000) });
    if (!file.ok) return null;
    return { bytes: await file.arrayBuffer(), mime: info.mime_type ?? "application/octet-stream" };
  } catch (e) {
    console.error("[whatsapp] media download failed:", e instanceof Error ? e.message : e);
    return null;
  }
}
