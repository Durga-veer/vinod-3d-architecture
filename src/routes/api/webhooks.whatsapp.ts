import { createFileRoute } from "@tanstack/react-router";

/**
 * Meta WhatsApp Cloud API webhook.
 * - GET: Meta's one-time verification (hub.verify_token must match WHATSAPP_VERIFY_TOKEN).
 * - POST: incoming messages and delivery receipts, signed with the app secret
 *   (X-Hub-Signature-256). Unsigned or wrongly signed requests are refused.
 */
export const Route = createFileRoute("/api/webhooks/whatsapp")({
  server: {
    handlers: {
      GET: ({ request }) => {
        const url = new URL(request.url);
        const expected = process.env["WHATSAPP_VERIFY_TOKEN"]?.trim();
        if (
          expected &&
          url.searchParams.get("hub.mode") === "subscribe" &&
          url.searchParams.get("hub.verify_token") === expected
        ) {
          return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
        }
        return new Response("Forbidden", { status: 403 });
      },
      POST: async ({ request }) => {
        const secret = process.env["WHATSAPP_APP_SECRET"]?.trim();
        if (!secret) return new Response("Not configured", { status: 503 });
        const raw = await request.text();
        const { verifySignature, parseWebhook } = await import("@/lib/messaging/meta");
        if (!(await verifySignature(raw, request.headers.get("x-hub-signature-256"), secret)))
          return new Response("Bad signature", { status: 401 });
        let body: unknown;
        try {
          body = JSON.parse(raw);
        } catch {
          return new Response("Bad JSON", { status: 400 });
        }
        const { messages, statuses } = parseWebhook(body);
        try {
          const { applyStatuses, handleInbound } = await import("@/lib/automation.server");
          if (statuses.length) await applyStatuses(statuses);
          if (messages.length) await handleInbound(messages);
        } catch (e) {
          // acknowledge anyway: a 500 makes Meta re-send, and inbound rows dedupe by id
          console.error("[whatsapp] webhook failed:", e instanceof Error ? e.message : e);
        }
        return new Response("OK", { status: 200 });
      },
    },
  },
});
