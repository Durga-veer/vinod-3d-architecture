/**
 * Pure helpers for Meta's WhatsApp Cloud API: request bodies, webhook parsing and the
 * webhook signature check. No secrets or network here (see whatsapp.server.ts), so all of
 * it is unit-tested.
 */
import { waNumber } from "@/lib/whatsapp";
import { cleanParam } from "@/lib/message-templates";

export const GRAPH_VERSION = "v21.0";

export function templateBody(to: string, name: string, lang: string, params: string[]) {
  return {
    messaging_product: "whatsapp",
    to: waNumber(to),
    type: "template",
    template: {
      name,
      language: { code: lang === "te" ? "te" : lang === "hi" ? "hi" : "en" },
      components: params.length
        ? [
            {
              type: "body",
              parameters: params.map((p) => ({ type: "text", text: cleanParam(p) })),
            },
          ]
        : [],
    },
  };
}

export function textBody(to: string, body: string) {
  return {
    messaging_product: "whatsapp",
    to: waNumber(to),
    type: "text",
    text: { preview_url: true, body: body.slice(0, 4096) },
  };
}

export type InboundMessage = {
  id: string;
  from: string;
  name: string | null;
  kind: "text" | "image" | "audio" | "document" | "button" | "other";
  text: string | null;
  mediaId: string | null;
  timestamp: Date;
};
export type StatusUpdate = {
  id: string;
  status: "sent" | "delivered" | "read" | "failed";
  error: string | null;
};

/** The webhook fields we read (declared so they can be read with dot access). */
type Key =
  | "entry"
  | "changes"
  | "value"
  | "contacts"
  | "wa_id"
  | "profile"
  | "name"
  | "messages"
  | "id"
  | "from"
  | "type"
  | "text"
  | "body"
  | "caption"
  | "button"
  | "interactive"
  | "button_reply"
  | "list_reply"
  | "title"
  | "timestamp"
  | "statuses"
  | "status"
  | "errors"
  | "message";
type Obj = { [K in Key]?: unknown } & Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (typeof v === "string" ? v : null);

/** Pull messages and delivery statuses out of a webhook POST body; ignores anything else. */
export function parseWebhook(body: unknown): {
  messages: InboundMessage[];
  statuses: StatusUpdate[];
} {
  const messages: InboundMessage[] = [];
  const statuses: StatusUpdate[] = [];
  for (const entry of arr(obj(body).entry)) {
    for (const change of arr(obj(entry).changes)) {
      const value = obj(obj(change).value);
      const names = new Map<string, string>();
      for (const c of arr(value.contacts)) {
        const wa = str(obj(c).wa_id);
        const n = str(obj(obj(c).profile).name);
        if (wa && n) names.set(wa, n);
      }
      for (const m of arr(value.messages)) {
        const mo = obj(m);
        const id = str(mo.id),
          from = str(mo.from);
        if (!id || !from) continue;
        const type = str(mo.type) ?? "other";
        const media = obj(mo[type]);
        let kind: InboundMessage["kind"] = "other";
        let text: string | null = null;
        if (type === "text") {
          kind = "text";
          text = str(obj(mo.text).body);
        } else if (type === "image" || type === "audio" || type === "document") {
          kind = type;
          text = str(media.caption);
        } else if (type === "button") {
          kind = "button";
          text = str(obj(mo.button).text);
        } else if (type === "interactive") {
          kind = "button";
          const i = obj(mo.interactive);
          text = str(obj(i.button_reply).title) ?? str(obj(i.list_reply).title);
        }
        const ts = Number(str(mo.timestamp) ?? 0);
        messages.push({
          id,
          from,
          name: names.get(from) ?? null,
          kind,
          text,
          mediaId: str(media.id),
          timestamp: new Date(ts > 0 ? ts * 1000 : Date.now()),
        });
      }
      for (const st of arr(value.statuses)) {
        const so = obj(st);
        const id = str(so.id),
          status = str(so.status);
        if (!id || !status || !["sent", "delivered", "read", "failed"].includes(status)) continue;
        const err = obj(arr(so.errors)[0]);
        statuses.push({
          id,
          status: status as StatusUpdate["status"],
          error: str(err.title) ?? str(err.message),
        });
      }
    }
  }
  return { messages, statuses };
}

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Meta signs every webhook POST: `X-Hub-Signature-256: sha256=<hmac of the raw body>`. */
export async function verifySignature(rawBody: string, header: string | null, appSecret: string) {
  if (!header?.startsWith("sha256=") || !appSecret) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const given = header.slice(7).toLowerCase();
  // constant-time compare
  if (given.length !== mac.length) return false;
  let diff = 0;
  for (let i = 0; i < mac.length; i++) diff |= mac.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

/** Unguessable token for public quote links (32 random bytes, URL-safe). */
export function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** A quote link stays usable until its expiry; accepted links stay viewable. */
export function linkUsable(link: { expires_at: string | null }, now = new Date()) {
  return !link.expires_at || Date.parse(link.expires_at) > now.getTime();
}

/** Meta allows free-form replies only within 24 hours of the customer's last message. */
export function inServiceWindow(lastInboundAt: string | null, now = new Date()) {
  return !!lastInboundAt && now.getTime() - Date.parse(lastInboundAt) < 24 * 3_600_000;
}
