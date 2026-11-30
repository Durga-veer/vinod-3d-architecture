import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { createQuote, listQuotes } from "@/lib/quotes.functions";
import { formatINR, quoteTotals } from "@/lib/quote-math";

const STATUS_STYLE: Record<string, string> = {
  draft: "border-border text-muted-foreground",
  sent: "border-primary/50 bg-primary/10 text-primary",
  accepted: "border-emerald-500/50 bg-emerald-500/10 text-emerald-300",
  rejected: "border-destructive/50 bg-destructive/10 text-red-300",
  expired: "border-border text-muted-foreground",
};

export function QuotesPanel() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fetchQuotes = useServerFn(listQuotes);
  const create = useServerFn(createQuote);
  const quotes = useQuery({ queryKey: ["admin-quotes"], queryFn: () => fetchQuotes() });

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [type, setType] = useState("Villa");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleNew(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { id } = await create({
        data: { clientName: name, clientPhone: phone, projectType: type },
      });
      await queryClient.invalidateQueries({ queryKey: ["admin-quotes"] });
      navigate({ to: "/admin/quotes/$id", params: { id } });
    } catch {
      setError("Couldn't create the quote. Check the name and phone and try again.");
      setBusy(false);
    }
  }

  const rows = quotes.data ?? [];
  const pipeline = rows
    .filter((q) => q.status === "sent")
    .reduce(
      (s, q) =>
        s + quoteTotals(q.quote_items, { gstPercent: q.gst_percent, discount: q.discount }).total,
      0,
    );

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleNew}
        className="glass grid gap-3 rounded-2xl p-6 shadow-rim md:grid-cols-4"
      >
        <h2 className="font-display text-2xl md:col-span-4">New quote</h2>
        <p className="-mt-2 text-xs text-muted-foreground md:col-span-4">
          Quoting an enquiry? Use <strong>Create quote</strong> on the lead instead: it fills in the
          client and the estimate for you.
        </p>
        <input
          required
          minLength={1}
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Client name"
          aria-label="Client name"
          className="field"
        />
        <input
          required
          type="tel"
          minLength={7}
          maxLength={25}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="Client phone"
          aria-label="Client phone"
          className="field"
        />
        <select
          value={type}
          onChange={(e) => setType(e.target.value)}
          aria-label="Project type"
          className="field"
        >
          {[
            "Villa",
            "Commercial",
            "Apartment",
            "Renovation",
            "Industrial",
            "Government / Civil",
          ].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <button
          type="submit"
          disabled={busy}
          className="btn-shine rounded-md bg-gradient-bronze px-5 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {busy ? "Creating…" : "Create draft"}
        </button>
        {error && (
          <p role="alert" className="text-sm text-destructive md:col-span-4">
            {error}
          </p>
        )}
      </form>

      {rows.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {rows.length} quote{rows.length === 1 ? "" : "s"} · awaiting reply:{" "}
          <span className="font-semibold text-foreground">{formatINR(pipeline)}</span>
        </p>
      )}

      <div className="grid gap-3">
        {quotes.isLoading && <p className="text-sm text-muted-foreground">Loading quotes…</p>}
        {!quotes.isLoading && rows.length === 0 && (
          <p className="glass rounded-xl p-6 text-sm text-muted-foreground">No quotes yet.</p>
        )}
        {rows.map((q) => {
          const total = quoteTotals(q.quote_items, {
            gstPercent: q.gst_percent,
            discount: q.discount,
          }).total;
          return (
            <Link
              key={q.id}
              to="/admin/quotes/$id"
              params={{ id: q.id }}
              className="glass flex flex-wrap items-center justify-between gap-4 rounded-xl p-5 shadow-rim transition hover:border-primary/60"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-xl">{q.quote_number}</span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${STATUS_STYLE[q.status] ?? ""}`}
                  >
                    {q.status}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {q.client_name} · {q.project_type} · updated{" "}
                  {new Date(q.updated_at).toLocaleDateString("en-IN")}
                </p>
              </div>
              <span className="font-display text-xl tabular-nums">{formatINR(total)}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
