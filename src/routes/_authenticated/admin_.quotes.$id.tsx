import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { QuoteDocument } from "@/components/admin/QuoteDocument";
import {
  deleteQuote,
  duplicateQuote,
  getQuote,
  saveQuote,
  sendQuoteToClient,
  setQuoteStatus,
  type QuoteDetail,
} from "@/lib/quotes.functions";
import {
  formatINR,
  lineAmount,
  QUOTE_UNITS,
  quoteTotals,
  type QuoteLine,
  type QuoteStatus,
} from "@/lib/quote-math";
import { aiQuoteWording } from "@/lib/ai.functions";
import { createProjectFromQuote } from "@/lib/projects.functions";
import { waLink } from "@/lib/whatsapp";

export const Route = createFileRoute("/_authenticated/admin_/quotes/$id")({
  head: () => ({
    meta: [{ title: "Quotation | Vinod Constructions" }, { name: "robots", content: "noindex" }],
  }),
  component: QuoteEditorPage,
});

/** Editable copy of a quote; numbers stay strings while typing. */
type Draft = {
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  siteLocation: string;
  projectType: string;
  builtUpArea: string;
  gstPercent: string;
  discount: string;
  terms: string;
  validUntil: string;
  items: { description: string; unit: string; quantity: string; rate: string }[];
};

const toDraft = (q: QuoteDetail): Draft => ({
  clientName: q.client_name,
  clientPhone: q.client_phone,
  clientEmail: q.client_email ?? "",
  siteLocation: q.site_location ?? "",
  projectType: q.project_type,
  builtUpArea: q.built_up_area ? String(q.built_up_area) : "",
  gstPercent: String(q.gst_percent),
  discount: String(q.discount),
  terms: q.terms ?? "",
  validUntil: q.valid_until ?? "",
  items: q.quote_items.map((i) => ({
    description: i.description,
    unit: i.unit,
    quantity: String(i.quantity),
    rate: String(i.rate),
  })),
});

const num = (s: string) => {
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};

const lines = (d: Draft): QuoteLine[] =>
  d.items.map((i) => ({
    description: i.description,
    unit: i.unit,
    quantity: num(i.quantity),
    rate: num(i.rate),
  }));

const STATUS_STYLE: Record<string, string> = {
  draft: "border-border text-muted-foreground",
  sent: "border-primary/50 bg-primary/10 text-primary",
  accepted: "border-emerald-500/50 bg-emerald-500/10 text-emerald-300",
  rejected: "border-destructive/50 bg-destructive/10 text-red-300",
  expired: "border-border text-muted-foreground",
};

function QuoteEditorPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fetchQuote = useServerFn(getQuote);
  const save = useServerFn(saveQuote);
  const setStatus = useServerFn(setQuoteStatus);
  const sendToClient = useServerFn(sendQuoteToClient);
  const [sentLink, setSentLink] = useState<string | null>(null);
  const duplicate = useServerFn(duplicateQuote);
  const startProject = useServerFn(createProjectFromQuote);
  const remove = useServerFn(deleteQuote);

  const quoteQuery = useQuery({
    queryKey: ["admin-quote", id],
    queryFn: () => fetchQuote({ data: { id } }),
  });
  const quote = quoteQuery.data;

  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const improve = useServerFn(aiQuoteWording);
  // AI suggestions, tied to the exact wording they were made for (so reordering hides stale ones)
  const [wording, setWording] = useState<{ from: string[]; to: string[] } | null>(null);
  const [wordingBusy, setWordingBusy] = useState(false);

  // (re)load the form whenever a fresh copy arrives, unless the admin has unsaved edits
  useEffect(() => {
    if (quote && !dirty) setDraft(toDraft(quote));
  }, [quote, dirty]);

  // warn before leaving with unsaved changes
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const locked = quote?.status === "accepted";
  const totals = useMemo(
    () =>
      draft
        ? quoteTotals(lines(draft), {
            gstPercent: num(draft.gstPercent),
            discount: num(draft.discount),
          })
        : null,
    [draft],
  );

  if (quoteQuery.isLoading || (quote && !draft)) {
    return (
      <Shell>
        <p className="text-sm text-muted-foreground">Loading quote…</p>
      </Shell>
    );
  }
  if (quoteQuery.isError) {
    return (
      <Shell>
        <p className="text-sm text-muted-foreground">
          This quote can only be opened with an admin account.
        </p>
      </Shell>
    );
  }
  if (!quote || !draft || !totals) {
    return (
      <Shell>
        <p className="text-sm text-muted-foreground">That quote doesn't exist any more.</p>
      </Shell>
    );
  }

  const edit = (patch: Partial<Draft>) => {
    setDraft({ ...draft, ...patch });
    setDirty(true);
    setMessage(null);
  };
  const editItem = (i: number, patch: Partial<Draft["items"][number]>) =>
    edit({ items: draft.items.map((it, k) => (k === i ? { ...it, ...patch } : it)) });
  const moveItem = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= draft.items.length) return;
    const items = [...draft.items];
    [items[i], items[j]] = [items[j]!, items[i]!];
    edit({ items });
  };

  async function run(task: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMessage(null);
    try {
      await task();
      setMessage({ kind: "ok", text: ok });
    } catch (err) {
      setMessage({
        kind: "error",
        text:
          err instanceof Error && err.message.length < 160 ? err.message : "Something went wrong.",
      });
    } finally {
      setBusy(false);
    }
  }

  const handleSave = () =>
    run(async () => {
      const d = draft;
      await save({
        data: {
          id,
          clientName: d.clientName,
          clientPhone: d.clientPhone,
          clientEmail: d.clientEmail,
          siteLocation: d.siteLocation,
          projectType: d.projectType,
          builtUpArea: d.builtUpArea ? Math.round(num(d.builtUpArea)) : null,
          gstPercent: num(d.gstPercent),
          discount: num(d.discount),
          terms: d.terms,
          validUntil: d.validUntil,
          items: lines(d),
        },
      });
      setDirty(false);
      await queryClient.invalidateQueries({ queryKey: ["admin-quote", id] });
      await queryClient.invalidateQueries({ queryKey: ["admin-quotes"] });
    }, "Saved.");

  const handleStatus = (status: QuoteStatus) =>
    run(async () => {
      if (dirty) throw new Error("Save your changes first.");
      await setStatus({ data: { id, status } });
      await queryClient.invalidateQueries({ queryKey: ["admin-quote", id] });
      await queryClient.invalidateQueries({ queryKey: ["admin-quotes"] });
      await queryClient.invalidateQueries({ queryKey: ["admin-leads"] });
    }, `Marked as ${status}.`);

  const handleSend = async () => {
    if (dirty) return setMessage({ kind: "error", text: "Save your changes first." });
    if (!draft.items.length)
      return setMessage({ kind: "error", text: "Add at least one line before sending." });
    setBusy(true);
    setMessage(null);
    try {
      const res = await sendToClient({ data: { id } });
      setSentLink(res.url);
      setMessage({
        kind: "ok",
        text: !res.queued
          ? "Marked as sent. Automations are off, so share the link below yourself."
          : res.simulated
            ? "Sent in test mode (WhatsApp isn't connected yet): see it in Admin → Automations."
            : "Sent. The client got a WhatsApp link to view, download and accept the quote.",
      });
      await queryClient.invalidateQueries({ queryKey: ["admin-quote", id] });
      await queryClient.invalidateQueries({ queryKey: ["admin-quotes"] });
      await queryClient.invalidateQueries({ queryKey: ["admin-leads"] });
    } catch (err) {
      setMessage({
        kind: "error",
        text:
          err instanceof Error && err.message.length < 160
            ? err.message
            : "Couldn't send the quote.",
      });
    } finally {
      setBusy(false);
    }
  };

  const shareText = `Hi ${draft.clientName}, here is your quotation ${quote.quote_number} from Vinod Constructions for your ${draft.projectType.toLowerCase()} project. Total: ${formatINR(totals.total)} including GST${draft.validUntil ? `, valid until ${new Date(draft.validUntil).toLocaleDateString("en-IN")}` : ""}. I'm attaching the PDF here.`;

  return (
    <Shell>
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link to="/admin" className="text-xs text-muted-foreground hover:text-foreground">
            ← Back to admin
          </Link>
          <h1 className="mt-1 flex flex-wrap items-center gap-3 font-display text-3xl">
            {quote.quote_number}
            <span
              className={`rounded-full border px-3 py-0.5 font-sans text-xs font-semibold capitalize ${STATUS_STYLE[quote.status] ?? ""}`}
            >
              {quote.status}
            </span>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <button
            type="button"
            onClick={handleSave}
            disabled={busy || !dirty || locked}
            className="btn-shine rounded-md bg-gradient-bronze px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50"
          >
            {dirty ? "Save changes" : "Saved"}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-md border border-border px-4 py-2 hover:border-primary"
          >
            Print / Save PDF
          </button>
          {!locked && (
            <button
              type="button"
              onClick={handleSend}
              disabled={busy || dirty}
              title={dirty ? "Save your changes first" : undefined}
              className="rounded-md border border-primary px-4 py-2 font-semibold text-primary hover:bg-primary/10 disabled:opacity-50"
            >
              {quote.status === "sent" ? "Send again" : "Send to client"}
            </button>
          )}
          <a
            href={waLink(
              sentLink
                ? `${shareText.replace(" I'm attaching the PDF here.", "")} View and accept it here: ${sentLink}`
                : shareText,
              draft.clientPhone,
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md border border-border px-4 py-2 hover:border-primary"
          >
            WhatsApp yourself
          </a>
        </div>
      </div>
      <p className="no-print mt-2 text-xs text-muted-foreground">
        <strong>Send to client</strong> WhatsApps them a link to view, download and accept the
        quote, and follows up automatically.{" "}
        {sentLink && (
          <>
            Link:{" "}
            <a href={sentLink} target="_blank" rel="noopener noreferrer" className="underline">
              {sentLink}
            </a>
          </>
        )}
      </p>

      {message && (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className={`no-print mt-4 rounded-md border px-3 py-2 text-sm ${message.kind === "error" ? "border-destructive/50 bg-destructive/10" : "border-primary/40 bg-primary/10"}`}
        >
          {message.text}
        </p>
      )}
      {locked && (
        <p className="no-print mt-4 rounded-md border border-border px-3 py-2 text-sm text-muted-foreground">
          This quote was accepted, so it's locked. Use <strong>Duplicate</strong> to revise it.
        </p>
      )}

      <div className="mt-6 grid gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        {/* ---------- editor ---------- */}
        <fieldset disabled={locked || busy} className="no-print space-y-6">
          <section className="glass grid gap-3 rounded-2xl p-5 shadow-rim sm:grid-cols-2">
            <h2 className="font-display text-xl sm:col-span-2">Client & project</h2>
            <Field label="Client name">
              <input
                className="field"
                value={draft.clientName}
                onChange={(e) => edit({ clientName: e.target.value })}
              />
            </Field>
            <Field label="Phone">
              <input
                className="field"
                type="tel"
                value={draft.clientPhone}
                onChange={(e) => edit({ clientPhone: e.target.value })}
              />
            </Field>
            <Field label="Email (optional)">
              <input
                className="field"
                type="email"
                value={draft.clientEmail}
                onChange={(e) => edit({ clientEmail: e.target.value })}
              />
            </Field>
            <Field label="Site location">
              <input
                className="field"
                value={draft.siteLocation}
                onChange={(e) => edit({ siteLocation: e.target.value })}
              />
            </Field>
            <Field label="Project type">
              <input
                className="field"
                value={draft.projectType}
                onChange={(e) => edit({ projectType: e.target.value })}
              />
            </Field>
            <Field label="Built-up area (sq ft)">
              <input
                className="field"
                inputMode="numeric"
                value={draft.builtUpArea}
                onChange={(e) => edit({ builtUpArea: e.target.value })}
              />
            </Field>
          </section>

          <section className="glass rounded-2xl p-5 shadow-rim">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-xl">Line items</h2>
              <button
                type="button"
                onClick={() =>
                  edit({
                    items: [
                      ...draft.items,
                      { description: "", unit: "lump sum", quantity: "1", rate: "0" },
                    ],
                  })
                }
                className="rounded-md border border-primary/50 px-3 py-1.5 text-xs text-primary hover:bg-primary/10"
              >
                + Add line
              </button>
            </div>
            {draft.items.some((it) => it.description.trim()) && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  disabled={wordingBusy}
                  onClick={async () => {
                    setWordingBusy(true);
                    setMessage(null);
                    try {
                      const r = await improve({
                        data: {
                          projectType: draft.projectType,
                          lines: draft.items.map((it) => ({
                            description: it.description,
                            unit: it.unit,
                            quantity: num(it.quantity),
                          })),
                        },
                      });
                      setWording({
                        from: draft.items.map((it) => it.description),
                        to: r.descriptions,
                      });
                    } catch (err) {
                      setMessage({
                        kind: "error",
                        text:
                          err instanceof Error && err.message.length < 160
                            ? err.message
                            : "Couldn't get suggestions.",
                      });
                    } finally {
                      setWordingBusy(false);
                    }
                  }}
                  className="rounded-md border border-primary/50 px-3 py-1.5 text-primary hover:bg-primary/10 disabled:opacity-60"
                >
                  {wordingBusy ? "Improving…" : "✨ Improve wording"}
                </button>
                {wording && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        edit({
                          items: draft.items.map((it, k) =>
                            wording.from[k] === it.description && wording.to[k]
                              ? { ...it, description: wording.to[k]! }
                              : it,
                          ),
                        });
                        setWording(null);
                      }}
                      className="rounded-md bg-gradient-bronze px-3 py-1.5 font-semibold text-primary-foreground"
                    >
                      Use all suggestions
                    </button>
                    <button
                      type="button"
                      onClick={() => setWording(null)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      Dismiss
                    </button>
                  </>
                )}
                <span className="text-[11px] text-muted-foreground">
                  AI rewrites wording only; check every line before sending.
                </span>
              </div>
            )}
            {draft.items.length === 0 && (
              <p className="mt-3 text-sm text-muted-foreground">No lines yet. Add the first one.</p>
            )}
            <ol className="mt-4 space-y-3">
              {draft.items.map((it, i) => (
                <li key={i} className="rounded-xl border border-border bg-background/40 p-3">
                  <div className="flex items-start gap-2">
                    <span className="mt-2 w-5 shrink-0 text-xs text-muted-foreground">{i + 1}</span>
                    <textarea
                      aria-label={`Line ${i + 1} description`}
                      rows={2}
                      className="field flex-1 py-2 text-sm"
                      placeholder="e.g. RCC framed structure as per structural drawings"
                      value={it.description}
                      onChange={(e) => editItem(i, { description: e.target.value })}
                    />
                  </div>
                  {wording &&
                    wording.from[i] === it.description &&
                    wording.to[i] &&
                    wording.to[i] !== it.description && (
                      <div className="ml-7 mt-2 flex flex-wrap items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 p-2 text-xs">
                        <p className="flex-1">
                          <span className="text-primary">Suggested: </span>
                          {wording.to[i]}
                        </p>
                        <button
                          type="button"
                          onClick={() => editItem(i, { description: wording.to[i]! })}
                          className="rounded border border-primary/50 px-2 py-1 text-primary hover:bg-primary/10"
                        >
                          Use
                        </button>
                      </div>
                    )}
                  <div className="mt-2 grid grid-cols-2 gap-2 pl-7 sm:grid-cols-[1fr_1fr_1.3fr_auto]">
                    <input
                      aria-label={`Line ${i + 1} quantity`}
                      inputMode="decimal"
                      className="field py-1.5 text-sm"
                      value={it.quantity}
                      onChange={(e) => editItem(i, { quantity: e.target.value })}
                    />
                    <select
                      aria-label={`Line ${i + 1} unit`}
                      className="field py-1.5 text-sm"
                      value={it.unit}
                      onChange={(e) => editItem(i, { unit: e.target.value })}
                    >
                      {[...new Set([...QUOTE_UNITS, it.unit])].map((u) => (
                        <option key={u}>{u}</option>
                      ))}
                    </select>
                    <input
                      aria-label={`Line ${i + 1} rate in rupees`}
                      inputMode="decimal"
                      className="field py-1.5 text-sm"
                      value={it.rate}
                      onChange={(e) => editItem(i, { rate: e.target.value })}
                    />
                    <div className="col-span-2 flex items-center justify-end gap-1 sm:col-span-1">
                      <span className="mr-2 text-sm tabular-nums text-foreground">
                        {formatINR(lineAmount({ quantity: num(it.quantity), rate: num(it.rate) }))}
                      </span>
                      <IconButton label={`Move line ${i + 1} up`} onClick={() => moveItem(i, -1)}>
                        ↑
                      </IconButton>
                      <IconButton label={`Move line ${i + 1} down`} onClick={() => moveItem(i, 1)}>
                        ↓
                      </IconButton>
                      <IconButton
                        label={`Remove line ${i + 1}`}
                        onClick={() => edit({ items: draft.items.filter((_, k) => k !== i) })}
                      >
                        ✕
                      </IconButton>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className="glass grid gap-3 rounded-2xl p-5 shadow-rim sm:grid-cols-3">
            <h2 className="font-display text-xl sm:col-span-3">Pricing & validity</h2>
            <Field label="Discount (₹)">
              <input
                className="field"
                inputMode="decimal"
                value={draft.discount}
                onChange={(e) => edit({ discount: e.target.value })}
              />
            </Field>
            <Field label="GST %">
              <input
                className="field"
                inputMode="decimal"
                value={draft.gstPercent}
                onChange={(e) => edit({ gstPercent: e.target.value })}
              />
            </Field>
            <Field label="Valid until">
              <input
                className="field"
                type="date"
                value={draft.validUntil}
                onChange={(e) => edit({ validUntil: e.target.value })}
              />
            </Field>
            <dl className="grid grid-cols-2 gap-y-1 rounded-lg border border-primary/25 bg-background/40 p-3 text-sm tabular-nums sm:col-span-3 sm:grid-cols-4">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd>{formatINR(totals.subtotal)}</dd>
              <dt className="text-muted-foreground">GST</dt>
              <dd>{formatINR(totals.gst)}</dd>
              <dt className="font-semibold">Total</dt>
              <dd className="font-semibold text-primary">{formatINR(totals.total)}</dd>
            </dl>
            <p className="text-xs text-muted-foreground sm:col-span-3">
              GST for construction depends on the project type. Confirm the rate with the accountant
              before sending.
            </p>
            <Field label="Terms & conditions" wide>
              <textarea
                className="field text-sm"
                rows={6}
                value={draft.terms}
                onChange={(e) => edit({ terms: e.target.value })}
              />
            </Field>
          </section>
        </fieldset>

        {/* ---------- live document ---------- */}
        <div className="space-y-4">
          <div className="no-print flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground">Status:</span>
            {(["sent", "accepted", "rejected", "expired"] as const).map((s) => (
              <button
                key={s}
                type="button"
                disabled={busy || quote.status === s}
                onClick={() => handleStatus(s)}
                className="rounded-md border border-border px-3 py-1.5 capitalize hover:border-primary disabled:opacity-40"
              >
                {s === "sent" ? "Mark as sent" : `Mark ${s}`}
              </button>
            ))}
            <span className="mx-1 h-4 w-px bg-border" />
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const { id: newId } = await duplicate({ data: { id } });
                  await queryClient.invalidateQueries({ queryKey: ["admin-quotes"] });
                  navigate({ to: "/admin/quotes/$id", params: { id: newId } });
                }, "Duplicated.")
              }
              className="rounded-md border border-border px-3 py-1.5 hover:border-primary"
            >
              Duplicate
            </button>
            {quote.status === "accepted" && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    // returns the existing project if this quote already started one
                    const { id: projectId } = await startProject({ data: { quoteId: id } });
                    await queryClient.invalidateQueries({ queryKey: ["admin-projects"] });
                    navigate({ to: "/admin/projects/$id", params: { id: projectId } });
                  }, "Project ready.")
                }
                className="rounded-md bg-gradient-bronze px-3 py-1.5 font-semibold text-primary-foreground"
              >
                Start project →
              </button>
            )}
            {quote.status === "draft" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (!window.confirm(`Delete draft ${quote.quote_number}? This can't be undone.`))
                    return;
                  void run(async () => {
                    await remove({ data: { id } });
                    await queryClient.invalidateQueries({ queryKey: ["admin-quotes"] });
                    setDirty(false);
                    navigate({ to: "/admin" });
                  }, "Deleted.");
                }}
                className="rounded-md border border-destructive/50 px-3 py-1.5 text-red-300 hover:bg-destructive/10"
              >
                Delete draft
              </button>
            )}
          </div>
          <QuoteDocument
            quoteNumber={quote.quote_number}
            issuedOn={quote.sent_at ?? quote.created_at}
            validUntil={draft.validUntil}
            clientName={draft.clientName}
            clientPhone={draft.clientPhone}
            clientEmail={draft.clientEmail}
            siteLocation={draft.siteLocation}
            projectType={draft.projectType}
            builtUpArea={draft.builtUpArea ? Math.round(num(draft.builtUpArea)) : null}
            items={lines(draft)
              .filter((l) => l.description.trim() || lineAmount(l) > 0)
              .map((l) => ({ ...l, description: l.description.trim() || "Line item" }))}
            gstPercent={num(draft.gstPercent)}
            discount={num(draft.discount)}
            terms={draft.terms}
            businessPhone={quote.businessPhone}
            status={quote.status}
          />
        </div>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="quote-page min-h-screen bg-background text-foreground">
      <main className="mx-auto max-w-[1400px] px-4 py-8">{children}</main>
    </div>
  );
}

function Field({
  label,
  children,
  wide = false,
}: {
  label: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <label className={`grid gap-1 text-xs text-muted-foreground ${wide ? "sm:col-span-3" : ""}`}>
      {label}
      {children}
    </label>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="h-8 w-8 rounded-md border border-border text-sm text-muted-foreground hover:border-primary hover:text-foreground"
    >
      {children}
    </button>
  );
}
