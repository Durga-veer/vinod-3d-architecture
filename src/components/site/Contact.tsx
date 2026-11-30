import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { PHONE_PATTERN, QUOTE_FORM_TYPES } from "@/config/site";
import { submitEnquiryLead } from "@/lib/leads.functions";
import { magnetProps } from "@/lib/motion";
import { track } from "@/lib/track";
import { HoneypotField } from "./HoneypotField";
import { SceneSection, SectionHeading } from "./section";
import { useSiteData } from "./SiteDataContext";

export function Contact({ reduced }: { reduced: boolean }) {
  const site = useSiteData();
  const submitLead = useServerFn(submitEnquiryLead);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);

  return (
    <SceneSection id="quote">
      <SectionHeading kicker="07 · Handover" title="Your keys, on time." size="lg" />
      <div data-reveal className="reveal mt-10">
        <div className="glass grid gap-6 rounded-2xl p-6 shadow-rim md:grid-cols-2 md:p-10">
          <div>
            <h2 className="font-display text-4xl">Start your project</h2>
            <p className="mt-2 text-muted-foreground">
              Quality materials, engineered structures and on-time handover. Tell us what you're
              planning and we'll reply with an estimate.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a
                href={site.wa()}
                target="_blank"
                rel="noreferrer"
                {...magnetProps(reduced)}
                className="btn-shine rounded-md bg-gradient-bronze px-5 py-3 font-semibold text-primary-foreground transition-transform duration-300 ease-out"
              >
                WhatsApp us
              </a>
              <a
                href={`tel:${site.phone}`}
                {...magnetProps(reduced)}
                className="rounded-md border border-border px-5 py-3 transition-transform duration-300 ease-out hover:border-primary"
              >
                Call {site.phoneLabel}
              </a>
            </div>
          </div>
          <form
            className="grid gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              setSubmitting(true);
              const form = e.currentTarget;
              const f = new FormData(form);
              const name = String(f.get("name") ?? "").trim();
              const phone = String(f.get("phone") ?? "").trim();
              const projectType = String(f.get("type") ?? "").trim();
              const details = String(f.get("details") ?? "").trim();
              const website = String(f.get("website") ?? "");
              try {
                await submitLead({ data: { name, phone, projectType, details, website } });
                const msg = `Quote request\nName: ${name}\nPhone: ${phone}\nType: ${projectType}\nDetails: ${details}`;
                setSubmittedMsg(msg);
                track("enquiry_submitted");
                form.reset();
              } catch {
                // never show raw server/validation text to visitors
                setError(
                  "We couldn't send your request just now. Please try again, or message us on WhatsApp.",
                );
              } finally {
                setSubmitting(false);
              }
            }}
          >
            <label htmlFor="q-name" className="sr-only">
              Your name
            </label>
            <input
              id="q-name"
              required
              name="name"
              autoComplete="name"
              placeholder="Your name"
              className="field"
            />
            <label htmlFor="q-phone" className="sr-only">
              Phone number
            </label>
            <input
              id="q-phone"
              required
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              pattern={PHONE_PATTERN}
              title="Digits, spaces, + ( ) and - only"
              placeholder="Phone number"
              className="field"
            />
            <HoneypotField />
            <label htmlFor="q-type" className="sr-only">
              Project type
            </label>
            <select id="q-type" name="type" className="field">
              {QUOTE_FORM_TYPES.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <label htmlFor="q-details" className="sr-only">
              Project details
            </label>
            <textarea
              id="q-details"
              name="details"
              rows={3}
              placeholder="Location, plot size, budget…"
              className="field"
            />
            <button
              type="submit"
              disabled={submitting}
              className="btn-shine rounded-md bg-gradient-bronze px-5 py-3 font-semibold text-primary-foreground transition hover:shadow-rim disabled:opacity-60"
            >
              {submitting ? "Saving request…" : "Request a quote"}
            </button>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}{" "}
                <a href={site.wa()} target="_blank" rel="noopener noreferrer" className="underline">
                  Open WhatsApp ↗
                </a>
              </p>
            )}
            {submittedMsg && (
              <div
                role="status"
                className="rounded-md border border-primary/40 bg-primary/10 p-3 text-sm"
              >
                <p className="font-medium text-foreground">
                  Quote request saved. Our team will contact you soon.
                </p>
                <a
                  href={site.wa(submittedMsg)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-block text-xs text-primary underline"
                >
                  Also send this on WhatsApp ↗
                </a>
              </div>
            )}
          </form>
        </div>
      </div>
    </SceneSection>
  );
}
