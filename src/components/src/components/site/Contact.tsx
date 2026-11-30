import { PHONE, PHONE_LABEL, QUOTE_FORM_TYPES } from "@/config/site";
import { magnetProps } from "@/lib/motion";
import { waLink } from "@/lib/whatsapp";
import { SceneSection, SectionHeading } from "./section";

export function Contact({ reduced }: { reduced: boolean }) {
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
                href={waLink()}
                target="_blank"
                rel="noreferrer"
                {...magnetProps(reduced)}
                className="btn-shine rounded-md bg-gradient-bronze px-5 py-3 font-semibold text-primary-foreground transition-transform duration-300 ease-out"
              >
                WhatsApp us
              </a>
              <a
                href={`tel:${PHONE}`}
                {...magnetProps(reduced)}
                className="rounded-md border border-border px-5 py-3 transition-transform duration-300 ease-out hover:border-primary"
              >
                Call {PHONE_LABEL}
              </a>
            </div>
          </div>
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const msg = `Quote request\nName: ${f.get("name")}\nPhone: ${f.get("phone")}\nType: ${f.get("type")}\nDetails: ${f.get("details")}`;
              window.open(waLink(msg), "_blank", "noopener,noreferrer");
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
              placeholder="Phone number"
              className="field"
            />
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
              className="btn-shine rounded-md bg-gradient-bronze px-5 py-3 font-semibold text-primary-foreground transition hover:shadow-rim"
            >
              Request a quote
            </button>
          </form>
        </div>
      </div>
    </SceneSection>
  );
}
