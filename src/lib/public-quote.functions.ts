import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * The client-facing quote page (/q/$token). No login: the long random token in the link is
 * the key. Reads and writes go through the server with the service role; the quote tables
 * themselves stay admin-only.
 */
const tokenSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{32,100}$/) });

export const getPublicQuote = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }) => {
    const { readPublicQuote } = await import("@/lib/automation.server");
    const q = await readPublicQuote(data.token);
    if (!q) return null;
    return {
      quoteNumber: q.quote.quote_number,
      issuedOn: q.quote.sent_at ?? q.quote.created_at,
      validUntil: q.quote.valid_until ?? "",
      clientName: q.quote.client_name,
      clientPhone: q.quote.client_phone,
      clientEmail: q.quote.client_email ?? "",
      siteLocation: q.quote.site_location ?? "",
      projectType: q.quote.project_type,
      builtUpArea: q.quote.built_up_area,
      items: q.quote.quote_items.map((i) => ({
        description: i.description,
        unit: i.unit,
        quantity: Number(i.quantity),
        rate: Number(i.rate),
      })),
      gstPercent: Number(q.quote.gst_percent),
      discount: Number(q.quote.discount),
      terms: q.quote.terms ?? "",
      status: q.quote.status,
      preliminary: q.preliminary,
      expired: q.expired,
      accepted: q.accepted,
      canAccept: q.canAccept,
      businessPhone: q.businessPhone,
      businessPhoneLabel: q.businessPhoneLabel,
    };
  });

export type PublicQuote = NonNullable<Awaited<ReturnType<typeof getPublicQuote>>>;

export const markQuoteOpened = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }) => {
    try {
      const { markQuoteViewed } = await import("@/lib/automation.server");
      await markQuoteViewed(data.token);
    } catch {
      // a missed "viewed" mark must never break the page
    }
    return { ok: true };
  });

export const acceptQuoteOnline = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }) => {
    const { acceptPublicQuote } = await import("@/lib/automation.server");
    try {
      return await acceptPublicQuote(data.token);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      throw new Error(
        msg && msg.length < 160 ? msg : "Couldn't accept the quotation. Please contact us.",
      );
    }
  });
