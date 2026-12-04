import { useServerFn } from "@tanstack/react-start";
import { Fragment, useRef, useState } from "react";
import {
  AREA_MAX,
  AREA_MIN,
  FINISHES,
  MIN_BUDGET,
  PHONE_PATTERN,
  RATES,
  type FinishKey,
  type RateKey,
} from "@/config/site";
import { budgetScaleMax, estimate, finishRate, formatRange, inr } from "@/lib/estimate";
import { submitEnquiryLead } from "@/lib/leads.functions";
import { magnetProps, useTween, vars } from "@/lib/motion";
import { track, trackOnce } from "@/lib/track";
import { HoneypotField } from "./HoneypotField";
import { WhatsAppIcon } from "./icons";
import { SceneSection, SectionHeading } from "./section";
import { useSiteData } from "./SiteDataContext";

export function EstimateSection({ reduced }: { reduced: boolean }) {
  return (
    <SceneSection id="estimate">
      <SectionHeading kicker="Plan your budget" title="What will your project cost?" />
      <div data-reveal className="reveal mt-10">
        <Estimator reduced={reduced} />
      </div>
    </SceneSection>
  );
}

const TYPES = Object.keys(RATES) as RateKey[];
const FINISH_KEYS = Object.keys(FINISHES) as FinishKey[];

/** A row of pill buttons acting as one radio group: one tab stop, arrow keys move between. */
function Choice<K extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: readonly K[];
  value: K;
  onChange: (k: K) => void;
  className: string;
}) {
  const pick = (k: K) => {
    onChange(k);
    trackOnce("estimator_used");
  };
  return (
    <div role="radiogroup" aria-label={label} className={`grid gap-2 ${className}`}>
      {options.map((k, i) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          tabIndex={value === k ? 0 : -1}
          onClick={() => pick(k)}
          onKeyDown={(e) => {
            const step =
              e.key === "ArrowRight" || e.key === "ArrowDown"
                ? 1
                : e.key === "ArrowLeft" || e.key === "ArrowUp"
                  ? -1
                  : 0;
            if (!step) return;
            e.preventDefault();
            const n = (i + step + options.length) % options.length;
            pick(options[n]!);
            (e.currentTarget.parentElement?.children[n] as HTMLElement | undefined)?.focus();
          }}
          className={`rounded-lg border px-3 py-2.5 text-sm transition ${value === k ? "border-primary bg-primary/15 text-foreground shadow-rim" : "border-border bg-background/40 text-muted-foreground hover:border-primary/60 hover:text-foreground"}`}
        >
          {k}
        </button>
      ))}
    </div>
  );
}

export function Estimator({ reduced }: { reduced: boolean }) {
  const site = useSiteData();
  const [type, setType] = useState<RateKey>("Villa");
  const [finish, setFinish] = useState<FinishKey>("Standard");
  const [area, setArea] = useState(3000);
  const r = finishRate(site.rates[type], finish);
  const est = estimate(type, area, site.rates, finish);
  const tLo = useTween(est.lo, reduced),
    tHi = useTween(est.hi, reduced);
  const range = formatRange(est.lo, est.hi);
  const fill = ((area - AREA_MIN) / (AREA_MAX - AREA_MIN)) * 100;
  const scaleMax = budgetScaleMax(site.rates);
  const span = scaleMax - MIN_BUDGET;
  const left = ((tLo - MIN_BUDGET) / span) * 100;
  const width = Math.max(2, ((tHi - tLo) / span) * 100);
  const submitLead = useServerFn(submitEnquiryLead);
  const formRef = useRef<HTMLFormElement>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [saved, setSaved] = useState(false);
  const msg = `Hi Vinod Constructions, I used the cost estimator on your website.\nProject: ${type}\nFinish level: ${finish}\nBuilt-up area: ${area.toLocaleString("en-IN")} sq ft\nEstimate: ${range}\nTimeline: about ${est.months}–${est.months + 2} months\nPlease share a detailed quote.`;
  const fullMsg = name.trim() ? `${msg}\nName: ${name.trim()}` : msg;

  return (
    <div className="glass estimator relative overflow-hidden rounded-2xl p-6 shadow-rim md:p-10">
      <span className="arch-grid" aria-hidden />
      <div className="relative grid gap-8 md:grid-cols-[1.1fr_1fr]">
        <div>
          <h3 className="font-display text-3xl md:text-4xl">Hyderabad cost estimator</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            Pick a project type, finish level and built-up area for an indicative budget and
            timeline.
          </p>
          <Choice
            label="Project type"
            options={TYPES}
            value={type}
            onChange={setType}
            className="mt-6 grid-cols-2 sm:grid-cols-4"
          />
          <div className="mt-6">
            <p aria-hidden className="text-sm text-muted-foreground">
              Finish level
            </p>
            <Choice
              label="Finish level"
              options={FINISH_KEYS}
              value={finish}
              onChange={setFinish}
              className="mt-2 grid-cols-3"
            />
            <p className="mt-2 text-xs text-muted-foreground">{FINISHES[finish].blurb}</p>
          </div>
          <div className="mt-8">
            <div className="flex items-baseline justify-between">
              <label htmlFor="area" className="text-sm text-muted-foreground">
                Built-up area
              </label>
              <span className="font-display text-2xl">
                {area.toLocaleString("en-IN")}{" "}
                <span className="text-sm text-muted-foreground">sq ft</span>
              </span>
            </div>
            <input
              id="area"
              type="range"
              min={AREA_MIN}
              max={AREA_MAX}
              step={100}
              value={area}
              onChange={(e) => {
                setArea(Number(e.target.value));
                trackOnce("estimator_used");
              }}
              aria-valuetext={`${area.toLocaleString("en-IN")} square feet`}
              className="range mt-3 w-full"
              style={vars({ "--fill": `${fill}%` })}
            />
            <div className="mt-1 flex justify-between text-xs text-muted-foreground">
              <span>{AREA_MIN.toLocaleString("en-IN")}</span>
              <span>{AREA_MAX.toLocaleString("en-IN")}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-primary/25 bg-background/50 p-6">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-primary">Estimated budget</p>
            {/* the visible figure counts up; screen readers get only the settled range */}
            <p className="mt-2 font-display text-4xl text-gradient-bronze md:text-5xl" aria-hidden>
              {/* each amount stays whole; a narrow phone breaks the line after the dash */}
              {formatRange(tLo, tHi)
                .split(" – ")
                .map((part, i) => (
                  <Fragment key={i}>
                    {i > 0 && " – "}
                    <span className="whitespace-nowrap">{part}</span>
                  </Fragment>
                ))}
            </p>
            <p className="sr-only" aria-live="polite">
              {`Estimated budget ${range}, about ${est.months} to ${est.months + 2} months`}
            </p>
            <div className="relative mt-5 h-2 rounded-full bg-primary/15" aria-hidden>
              <div
                className="absolute inset-y-0 rounded-full bg-gradient-bronze shadow-rim"
                style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%` }}
              />
            </div>
            <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
              <span>{inr(MIN_BUDGET)}</span>
              <span>{inr(scaleMax)}</span>
            </div>
            <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Timeline</dt>
                <dd className="font-display text-xl">
                  {est.months}–{est.months + 2} months
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Rate range</dt>
                <dd className="font-display text-xl">
                  ₹{r.lo.toLocaleString("en-IN")}–{r.hi.toLocaleString("en-IN")}
                  <span className="text-xs text-muted-foreground"> /sq ft</span>
                </dd>
              </div>
            </dl>
            {est.underMin && (
              <p className="mt-4 text-xs text-primary">Our projects start from ₹25 Lakhs.</p>
            )}
          </div>
          <form
            ref={formRef}
            className="relative mt-6 grid gap-2"
            onSubmit={(e) => e.preventDefault()}
          >
            <div className="grid gap-2 sm:grid-cols-2">
              <label htmlFor="e-name" className="sr-only">
                Your name
              </label>
              <input
                id="e-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                placeholder="Your name"
                className="field py-2.5 text-sm"
              />
              <label htmlFor="e-phone" className="sr-only">
                Phone number
              </label>
              <input
                id="e-phone"
                required
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                pattern={PHONE_PATTERN}
                title="Digits, spaces, + ( ) and - only"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Phone number"
                className="field py-2.5 text-sm"
              />
            </div>
            <HoneypotField />
            {/* A real link (not window.open after an await) so popup blockers never stop WhatsApp;
                the lead is saved in the background on the same click. */}
            <a
              href={site.wa(fullMsg)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                const form = formRef.current;
                if (form && !form.reportValidity()) {
                  e.preventDefault();
                  return;
                }
                const website = form ? String(new FormData(form).get("website") ?? "") : "";
                submitLead({
                  data: {
                    name: name.trim(),
                    phone: phone.trim(),
                    projectType: type,
                    details: `${finish} finish · ${area.toLocaleString("en-IN")} sq ft ·${range} · ${est.months}–${est.months + 2} months`,
                    source: "estimator",
                    website,
                  },
                })
                  .then(() => {
                    setSaved(true);
                    track("enquiry_submitted");
                  })
                  .catch(() => setSaved(false));
              }}
              {...magnetProps(reduced)}
              className="btn-shine inline-flex items-center justify-center gap-2 rounded-md bg-gradient-bronze px-5 py-3 text-center font-semibold text-primary-foreground transition-transform duration-300 ease-out"
            >
              <WhatsAppIcon /> Enquire on WhatsApp with this estimate
            </a>
            {saved && (
              <p role="status" className="text-xs text-primary">
                Saved. Our team will follow up on this estimate.
              </p>
            )}
          </form>
        </div>
      </div>
      <p className="relative mt-6 text-xs text-muted-foreground">
        Indicative only, based on typical Hyderabad construction rates. Final pricing depends on
        site, specifications and approvals.
      </p>
    </div>
  );
}
