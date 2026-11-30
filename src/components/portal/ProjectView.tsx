import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  paymentState,
  paymentSummary,
  STAGES,
  stageProgress,
  storyProgressFor,
  type PaymentState,
} from "@/lib/payments";
import type { PortalProject } from "@/lib/portal.functions";
import { vars } from "@/lib/motion";
import { formatINR } from "@/lib/quote-math";
import { PhotoViewer, type ViewerPhoto } from "./PhotoViewer";

const Scene3D = lazy(() => import("@/components/Scene3D"));

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;

const PAY_STATE: Record<PaymentState, { text: string; cls: string }> = {
  paid: { text: "Paid", cls: "border-emerald-500/50 bg-emerald-500/10 text-emerald-300" },
  overdue: { text: "Overdue", cls: "border-destructive/50 bg-destructive/10 text-red-300" },
  "due-soon": { text: "Due soon", cls: "border-primary/50 bg-primary/10 text-primary" },
  upcoming: { text: "Upcoming", cls: "border-border text-muted-foreground" },
  unscheduled: { text: "At stage", cls: "border-border text-muted-foreground" },
};

/** Everything a client sees about one of their projects. */
export function ProjectView({ project: p, reduced }: { project: PortalProject; reduced: boolean }) {
  const current = storyProgressFor(p.stage);
  const [replay, setReplay] = useState(current);
  const [mounted, setMounted] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);
  useEffect(() => setMounted(true), []);
  useEffect(() => setReplay(current), [current]);

  const stageIdx = STAGES.indexOf(p.stage as (typeof STAGES)[number]);
  const pct = stageProgress(p.stage);
  const milestones = new Map(p.milestones.map((m) => [m.stage, m]));
  const pay = paymentSummary(p.payments);
  const photos: ViewerPhoto[] = useMemo(
    () =>
      p.updates.flatMap((u) =>
        u.photos.flatMap((ph) => (ph.url ? [{ url: ph.url, caption: ph.caption }] : [])),
      ),
    [p.updates],
  );
  // map each diary photo to its position in the flat viewer list
  let photoCursor = 0;

  return (
    <article className="space-y-6">
      {/* ---------- hero: the villa at this project's stage ---------- */}
      <section className="glass overflow-hidden rounded-2xl shadow-rim">
        <div className="relative h-[300px] rounded-t-2xl bg-[oklch(0.19_0.01_240)] sm:h-[380px] lg:h-[460px]">
          {mounted && (
            <Suspense fallback={null}>
              <Scene3D reduced={reduced} progress={replay} />
            </Suspense>
          )}
          <div className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-background/90 via-background/40 to-transparent p-5 pb-16 pr-28 sm:pr-40 md:p-7 md:pb-20">
            <p className="text-xs uppercase tracking-[0.25em] text-primary">Your project</p>
            <h2 className="mt-1 font-display text-3xl md:text-4xl">{p.title}</h2>
            {p.location && <p className="text-sm text-muted-foreground">{p.location}</p>}
          </div>
          <span className="absolute right-4 top-4 rounded-full border border-primary/50 bg-background/70 px-3 py-1 text-xs font-semibold text-primary backdrop-blur">
            {p.stage} · {pct}%
          </span>
        </div>
        <div className="grid gap-4 p-5 md:grid-cols-[1fr_auto] md:items-center md:p-7">
          <div>
            <label htmlFor={`replay-${p.id}`} className="text-xs text-muted-foreground">
              Replay the build up to today
            </label>
            <input
              id={`replay-${p.id}`}
              type="range"
              min={0}
              max={current}
              step={0.001}
              value={replay}
              onChange={(e) => setReplay(Number(e.target.value))}
              aria-valuetext={`${Math.round((replay / Math.max(current, 0.001)) * 100)}% of the way to today`}
              className="range mt-2 w-full"
              style={vars({ "--fill": `${(replay / Math.max(current, 0.001)) * 100}%` })}
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              An illustration of your build stage, not a model of your exact design.
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
            {p.start_date && (
              <>
                <dt className="text-muted-foreground">Started</dt>
                <dd>{fmtDate(p.start_date)}</dd>
              </>
            )}
            {p.target_handover && (
              <>
                <dt className="text-muted-foreground">Target handover</dt>
                <dd>{fmtDate(p.target_handover)}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Last updated</dt>
            <dd>{fmtDate(p.updated_at)}</dd>
          </dl>
        </div>
        {p.summary && (
          <p className="border-t border-border px-5 py-4 text-sm md:px-7">
            <span className="text-primary">Latest: </span>
            {p.summary}
          </p>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        {/* ---------- stage timeline ---------- */}
        <section className="glass rounded-2xl p-5 shadow-rim md:p-6">
          <h3 className="font-display text-2xl">Build timeline</h3>
          <ol className="relative mt-5 space-y-4 border-l border-primary/30 pl-6">
            {STAGES.map((s, i) => {
              const m = milestones.get(s);
              const done = Boolean(m?.completed_on) || i < stageIdx;
              const now = i === stageIdx && !m?.completed_on;
              return (
                <li key={s} className="relative" aria-current={now ? "step" : undefined}>
                  <span
                    aria-hidden
                    className={`absolute -left-[31px] top-1 h-3.5 w-3.5 rounded-full border-2 ${done ? "border-primary bg-primary" : now ? "border-primary bg-background ring-4 ring-primary/20" : "border-border bg-background"}`}
                  />
                  <p
                    className={`font-semibold ${done || now ? "text-foreground" : "text-muted-foreground"}`}
                  >
                    {m?.title || s}
                    {now && (
                      <span className="ml-2 text-xs font-normal text-primary">In progress</span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {m?.completed_on
                      ? `Completed ${fmtDate(m.completed_on)}`
                      : m?.planned_date
                        ? `Planned ${fmtDate(m.planned_date)}`
                        : done
                          ? "Completed"
                          : "Upcoming"}
                  </p>
                </li>
              );
            })}
          </ol>
        </section>

        {/* ---------- payments ---------- */}
        <section className="glass rounded-2xl p-5 shadow-rim md:p-6">
          <h3 className="font-display text-2xl">Payments</h3>
          {p.payments.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              Your payment schedule will appear here once it's agreed.
            </p>
          ) : (
            <>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-primary/15" aria-hidden>
                <div
                  className="h-full bg-gradient-bronze"
                  style={{ width: `${pay.paidPercent}%` }}
                />
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-sm tabular-nums">
                <div>
                  <dt className="text-[11px] text-muted-foreground">Paid ({pay.paidPercent}%)</dt>
                  <dd className="font-semibold">{formatINR(pay.paid)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted-foreground">Remaining</dt>
                  <dd className="font-semibold">{formatINR(pay.outstanding)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted-foreground">Total</dt>
                  <dd className="font-semibold">{formatINR(pay.total)}</dd>
                </div>
              </dl>
              <ul className="mt-4 divide-y divide-border">
                {p.payments.map((x) => {
                  const st = PAY_STATE[paymentState(x)];
                  return (
                    <li
                      key={x.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate">{x.label}</p>
                        <p className="text-xs text-muted-foreground">
                          {x.paid_on
                            ? `Paid ${fmtDate(x.paid_on)}`
                            : x.due_date
                              ? `Due ${fmtDate(x.due_date)}`
                              : x.stage
                                ? `Due at ${x.stage.toLowerCase()}`
                                : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums">{formatINR(x.amount)}</span>
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] ${st.cls}`}>
                          {st.text}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
      </div>

      {/* ---------- site diary ---------- */}
      <section className="glass rounded-2xl p-5 shadow-rim md:p-6">
        <h3 className="font-display text-2xl">Site updates</h3>
        {p.updates.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Updates and photos from your site will appear here as work progresses.
          </p>
        ) : (
          <ol className="mt-4 space-y-5">
            {p.updates.map((u) => (
              <li key={u.id} className="border-b border-border pb-5 last:border-0 last:pb-0">
                <p className="text-xs text-muted-foreground">
                  {new Date(u.created_at).toLocaleDateString("en-IN", {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  })}
                  {u.stage && <> · {u.stage}</>}
                </p>
                <p className="mt-1 whitespace-pre-line text-sm">{u.body}</p>
                {u.photos.length > 0 && (
                  <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                    {u.photos.map((ph) => {
                      if (!ph.url) return null;
                      const at = photoCursor++;
                      return (
                        <li key={ph.id}>
                          <button
                            type="button"
                            onClick={() => setViewer(at)}
                            aria-label={`Open photo${ph.caption ? `: ${ph.caption}` : ""}`}
                            className="block aspect-square w-full overflow-hidden rounded-lg border border-border transition hover:border-primary"
                          >
                            <img
                              src={ph.url}
                              alt={ph.caption || "Site photo"}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* ---------- documents ---------- */}
      <section className="glass rounded-2xl p-5 shadow-rim md:p-6">
        <h3 className="font-display text-2xl">Documents</h3>
        {p.project_documents.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">No documents shared yet.</p>
        ) : (
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {p.project_documents.map((doc) => (
              <li key={doc.id}>
                <a
                  href={doc.file_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5 text-sm transition hover:border-primary"
                >
                  <span>{doc.title}</span>
                  <span className="text-xs text-primary">{doc.category} ↗</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      {viewer !== null && (
        <PhotoViewer
          photos={photos}
          index={viewer}
          onIndex={setViewer}
          onClose={() => setViewer(null)}
        />
      )}
    </article>
  );
}
