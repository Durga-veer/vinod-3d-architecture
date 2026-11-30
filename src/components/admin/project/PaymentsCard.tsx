import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import {
  paymentState,
  paymentSummary,
  STAGES,
  type PaymentState,
  type Stage,
} from "@/lib/payments";
import {
  deletePayment,
  generatePayments,
  savePayment,
  type ProjectDetail,
} from "@/lib/projects.functions";
import { formatINR } from "@/lib/quote-math";
import { Card, Notice } from "./shared";
import { errText, toNum } from "./util";

type Payment = ProjectDetail["payments"][number];

const STATE_LABEL: Record<PaymentState, { text: string; cls: string }> = {
  paid: { text: "Paid", cls: "border-emerald-500/50 bg-emerald-500/10 text-emerald-300" },
  overdue: { text: "Overdue", cls: "border-destructive/50 bg-destructive/10 text-red-300" },
  "due-soon": { text: "Due soon", cls: "border-primary/50 bg-primary/10 text-primary" },
  upcoming: { text: "Upcoming", cls: "border-border text-muted-foreground" },
  unscheduled: { text: "No date", cls: "border-border text-muted-foreground" },
};

export function PaymentsCard({
  data,
  onSaved,
}: {
  data: ProjectDetail;
  onSaved: () => Promise<void>;
}) {
  const generate = useServerFn(generatePayments);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const rows = data.payments.map((p) => ({ ...p, amount: Number(p.amount) }));
  const s = paymentSummary(rows);
  const contract = data.project.contract_value != null ? Number(data.project.contract_value) : null;
  const mismatch =
    contract != null && rows.length > 0 && Math.round(s.total) !== Math.round(contract);

  return (
    <Card
      title="Payment schedule"
      action={
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="rounded-md border border-primary/50 px-3 py-1.5 text-xs text-primary hover:bg-primary/10"
        >
          + Add instalment
        </button>
      }
    >
      {rows.length > 0 && (
        <div className="mb-4 space-y-2">
          <div className="h-2 overflow-hidden rounded-full bg-primary/15" aria-hidden>
            <div className="h-full bg-gradient-bronze" style={{ width: `${s.paidPercent}%` }} />
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm tabular-nums sm:grid-cols-4">
            <Stat label="Scheduled" value={formatINR(s.total)} />
            <Stat label={`Received (${s.paidPercent}%)`} value={formatINR(s.paid)} />
            <Stat label="Outstanding" value={formatINR(s.outstanding)} />
            <Stat label="Overdue" value={formatINR(s.overdue)} alert={s.overdue > 0} />
          </dl>
          {mismatch && (
            <p className="text-xs text-primary">
              The schedule totals {formatINR(s.total)} but the contract value is{" "}
              {formatINR(contract)}.
            </p>
          )}
        </div>
      )}

      {rows.length === 0 && !adding && (
        <div className="text-sm text-muted-foreground">
          <p>
            No schedule yet. Generate one from the contract value using the standard stage plan (10
            / 15 / 20 / 20 / 20 / 10 / 5 %), then adjust any line.
          </p>
          <button
            type="button"
            disabled={busy || !contract}
            onClick={async () => {
              setBusy(true);
              setMsg(null);
              try {
                await generate({ data: { projectId: data.project.id } });
                await onSaved();
              } catch (e) {
                setMsg({ kind: "error", text: errText(e) });
              } finally {
                setBusy(false);
              }
            }}
            className="mt-3 rounded-md bg-gradient-bronze px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {busy ? "Generating…" : "Generate schedule"}
          </button>
          {!contract && (
            <p className="mt-2 text-xs">Set the contract value in Project details first.</p>
          )}
        </div>
      )}
      {msg && <Notice {...msg} />}

      <ol className="space-y-2">
        {data.payments.map((p, i) => (
          <PaymentRow key={p.id} p={p} index={i} projectId={data.project.id} onSaved={onSaved} />
        ))}
        {adding && (
          <PaymentRow
            p={null}
            index={data.payments.length}
            projectId={data.project.id}
            onSaved={async () => {
              setAdding(false);
              await onSaved();
            }}
            onCancel={() => setAdding(false)}
          />
        )}
      </ol>
    </Card>
  );
}

function Stat({ label, value, alert = false }: { label: string; value: string; alert?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-background/40 px-3 py-2">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className={`font-semibold ${alert ? "text-red-300" : ""}`}>{value}</dd>
    </div>
  );
}

function PaymentRow({
  p,
  index,
  projectId,
  onSaved,
  onCancel,
}: {
  p: Payment | null;
  index: number;
  projectId: string;
  onSaved: () => Promise<void>;
  onCancel?: () => void;
}) {
  const save = useServerFn(savePayment);
  const remove = useServerFn(deletePayment);
  const [d, setD] = useState({
    label: p?.label ?? "",
    stage: (p?.stage ?? "") as Stage | "",
    amount: p ? String(p.amount) : "",
    dueDate: p?.due_date ?? "",
    paidOn: p?.paid_on ?? "",
    paymentRef: p?.payment_ref ?? "",
  });
  const [dirty, setDirty] = useState(!p);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<typeof d>) => {
    setD((x) => ({ ...x, ...patch }));
    setDirty(true);
    setError(null);
  };
  const state = paymentState({
    amount: toNum(d.amount),
    due_date: d.dueDate || null,
    paid_on: d.paidOn || null,
  });

  async function persist(next = d) {
    setBusy(true);
    try {
      await save({
        data: {
          id: p?.id ?? null,
          projectId,
          stage: next.stage || null,
          label: next.label,
          amount: toNum(next.amount),
          dueDate: next.dueDate,
          paidOn: next.paidOn,
          paymentRef: next.paymentRef,
          sortOrder: p?.sort_order ?? index,
        },
      });
      setDirty(false);
      await onSaved();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl border border-border bg-background/40 p-3">
      <div className="grid gap-2 md:grid-cols-[2fr_1fr_1fr_auto]">
        <input
          aria-label="Instalment name"
          className="field py-1.5 text-sm"
          placeholder="e.g. On casting of the roof slab"
          maxLength={120}
          value={d.label}
          onChange={(e) => set({ label: e.target.value })}
        />
        <select
          aria-label="Linked stage"
          className="field py-1.5 text-sm"
          value={d.stage}
          onChange={(e) => set({ stage: e.target.value as Stage | "" })}
        >
          <option value="">No stage</option>
          {STAGES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <input
          aria-label="Amount in rupees"
          inputMode="decimal"
          className="field py-1.5 text-sm tabular-nums"
          placeholder="Amount ₹"
          value={d.amount}
          onChange={(e) => set({ amount: e.target.value })}
        />
        <span
          className={`self-center justify-self-start rounded-full border px-2.5 py-0.5 text-xs ${STATE_LABEL[state].cls}`}
        >
          {STATE_LABEL[state].text}
        </span>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
        <label className="grid gap-1 text-[11px] text-muted-foreground">
          Due
          <input
            type="date"
            className="field py-1.5 text-sm"
            value={d.dueDate}
            onChange={(e) => set({ dueDate: e.target.value })}
          />
        </label>
        <label className="grid gap-1 text-[11px] text-muted-foreground">
          Paid on
          <input
            type="date"
            className="field py-1.5 text-sm"
            value={d.paidOn}
            onChange={(e) => set({ paidOn: e.target.value })}
          />
        </label>
        <label className="grid gap-1 text-[11px] text-muted-foreground">
          Receipt / UTR no.
          <input
            className="field py-1.5 text-sm"
            maxLength={80}
            value={d.paymentRef}
            onChange={(e) => set({ paymentRef: e.target.value })}
          />
        </label>
        <div className="flex items-end gap-2">
          {p && !d.paidOn && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const next = { ...d, paidOn: new Date().toISOString().slice(0, 10) };
                setD(next);
                void persist(next);
              }}
              className="rounded-md border border-primary/50 px-3 py-2 text-xs text-primary hover:bg-primary/10"
            >
              Received today
            </button>
          )}
          {dirty && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void persist()}
              className="rounded-md bg-gradient-bronze px-3 py-2 text-xs font-semibold text-primary-foreground"
            >
              {busy ? "Saving…" : "Save"}
            </button>
          )}
          {!p && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md border border-border px-3 py-2 text-xs"
            >
              Cancel
            </button>
          )}
          {p && (
            <button
              type="button"
              aria-label="Delete instalment"
              disabled={busy}
              onClick={async () => {
                if (!window.confirm(`Delete "${p.label}"?`)) return;
                setBusy(true);
                try {
                  await remove({ data: { id: p.id } });
                  await onSaved();
                } catch (e) {
                  setError(errText(e));
                  setBusy(false);
                }
              }}
              className="rounded-md border border-destructive/40 px-3 py-2 text-xs text-red-300 hover:bg-destructive/10"
            >
              ✕
            </button>
          )}
        </div>
      </div>
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
    </li>
  );
}
