import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { QuoteDocument } from "@/components/admin/QuoteDocument";
import { acceptQuoteOnline, getPublicQuote, markQuoteOpened } from "@/lib/public-quote.functions";
import { waLink } from "@/lib/whatsapp";

/** The quotation a client opens from WhatsApp: view, save as PDF, and accept. */
export const Route = createFileRoute("/q/$token")({
  head: () => ({
    meta: [
      { title: "Your quotation | Vinod Constructions" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  loader: async ({ params }) => {
    try {
      return await getPublicQuote({ data: { token: params.token } });
    } catch {
      return null;
    }
  },
  component: PublicQuotePage,
});

function PublicQuotePage() {
  const q = Route.useLoaderData();
  const { token } = Route.useParams();
  const accept = useServerFn(acceptQuoteOnline);
  const [state, setState] = useState<"idle" | "confirm" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const markOpened = useServerFn(markQuoteOpened);
  const found = !!q;

  // counts as "viewed" only when a person opens it (not a link preview)
  useEffect(() => {
    if (found) markOpened({ data: { token } }).catch(() => undefined);
  }, [found, token, markOpened]);

  if (!q) {
    return (
      <Shell>
        <div className="mx-auto max-w-md py-24 text-center">
          <h1 className="font-display text-3xl">Quotation not found</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            This link isn&apos;t valid any more. Please ask us for a fresh copy on WhatsApp.
          </p>
        </div>
      </Shell>
    );
  }

  const accepted = q.accepted || state === "done";
  const talk = (text: string) => waLink(text, q.businessPhone);
  const kind = q.preliminary ? "estimate" : "quotation";

  const onAccept = async () => {
    setState("busy");
    setError(null);
    try {
      await accept({ data: { token } });
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't accept the quotation.");
      setState("idle");
    }
  };

  return (
    <Shell>
      <div className="no-print mx-auto mb-6 max-w-[210mm] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-display text-xl">
            Vinod <span className="text-gradient-bronze">Constructions</span>
          </p>
          <div className="flex flex-wrap gap-2 text-sm">
            <button
              type="button"
              onClick={() => window.print()}
              className="rounded-md border border-border px-4 py-2 hover:border-primary"
            >
              Download PDF
            </button>
            <a
              href={talk(`Hello, I have a question about ${kind} ${q.quoteNumber}.`)}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-md border border-border px-4 py-2 hover:border-primary"
            >
              Ask a question
            </a>
          </div>
        </div>

        {q.preliminary && (
          <Notice>
            <strong>Preliminary estimate.</strong> These figures are indicative, based on the size
            and type you gave us. Your final quotation follows a free site visit and your drawings.
            <a
              href={talk(
                `Hello, I'd like to book a free site visit for estimate ${q.quoteNumber}.`,
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-shine mt-3 block w-fit rounded-md bg-gradient-bronze px-4 py-2 font-semibold text-primary-foreground"
            >
              Book a free site visit
            </a>
          </Notice>
        )}
        {q.expired && !accepted && (
          <Notice>This {kind} has passed its validity date. Message us for an updated one.</Notice>
        )}
        {accepted && (
          <Notice tone="ok">
            <strong>Quotation accepted. Thank you!</strong> Our team will call you to sign the
            agreement and plan the start of work.
          </Notice>
        )}
        {q.canAccept && !accepted && (
          <div className="rounded-lg border border-primary/40 bg-primary/5 p-4 text-sm">
            {state === "confirm" || state === "busy" ? (
              <>
                <p>
                  Accept quotation <strong>{q.quoteNumber}</strong> as shown below? Our team will
                  contact you to sign the agreement before any work or payment.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={onAccept}
                    disabled={state === "busy"}
                    className="btn-shine rounded-md bg-gradient-bronze px-4 py-2 font-semibold text-primary-foreground disabled:opacity-60"
                  >
                    {state === "busy" ? "Accepting…" : "Yes, accept"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setState("idle")}
                    className="rounded-md border border-border px-4 py-2"
                  >
                    Not yet
                  </button>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p>Happy with this quotation? Accept it here and we&apos;ll take it from there.</p>
                <button
                  type="button"
                  onClick={() => setState("confirm")}
                  className="btn-shine rounded-md bg-gradient-bronze px-5 py-2 font-semibold text-primary-foreground"
                >
                  Accept quotation
                </button>
              </div>
            )}
            {error && (
              <p role="alert" className="mt-2 text-destructive">
                {error}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <QuoteDocument
          quoteNumber={q.quoteNumber}
          issuedOn={q.issuedOn}
          validUntil={q.validUntil}
          clientName={q.clientName}
          clientPhone={q.clientPhone}
          clientEmail={q.clientEmail}
          siteLocation={q.siteLocation}
          projectType={q.projectType}
          builtUpArea={q.builtUpArea}
          items={q.items}
          gstPercent={q.gstPercent}
          discount={q.discount}
          terms={q.terms}
          businessPhone={q.businessPhoneLabel}
          status={q.status}
        />
      </div>
    </Shell>
  );
}

function Notice({ children, tone }: { children: React.ReactNode; tone?: "ok" }) {
  return (
    <div
      className={`rounded-lg border p-4 text-sm ${tone === "ok" ? "border-primary/50 bg-primary/10" : "border-border bg-card/60"}`}
    >
      {children}
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="quote-page min-h-screen bg-background text-foreground">
      <main className="mx-auto max-w-[1100px] px-4 py-8">{children}</main>
    </div>
  );
}
