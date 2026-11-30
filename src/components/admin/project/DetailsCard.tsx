import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { STAGES, type Stage } from "@/lib/payments";
import { updateProjectDetails, type ProjectDetail } from "@/lib/projects.functions";
import { formatINR } from "@/lib/quote-math";
import { Card, Field, Notice } from "./shared";
import { errText, toNum } from "./util";

export function DetailsCard({
  data,
  onSaved,
}: {
  data: ProjectDetail;
  onSaved: () => Promise<void>;
}) {
  const p = data.project;
  const save = useServerFn(updateProjectDetails);
  const [d, setD] = useState({
    title: p.title,
    location: p.location ?? "",
    clientUserId: p.client_user_id ?? "",
    summary: p.summary ?? "",
    stage: p.stage as Stage,
    contractValue: p.contract_value != null ? String(p.contract_value) : "",
    startDate: p.start_date ?? "",
    targetHandover: p.target_handover ?? "",
  });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => {
    setD((x) => ({ ...x, [k]: v }));
    setDirty(true);
    setMsg(null);
  };

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await save({
        data: {
          id: p.id,
          title: d.title,
          location: d.location,
          clientUserId: d.clientUserId || null,
          summary: d.summary,
          stage: d.stage,
          contractValue: d.contractValue.trim() ? toNum(d.contractValue) : null,
          startDate: d.startDate,
          targetHandover: d.targetHandover,
        },
      });
      setDirty(false);
      await onSaved();
      setMsg({ kind: "ok", text: "Project saved." });
    } catch (err) {
      setMsg({ kind: "error", text: errText(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Project details"
      action={
        data.quote && (
          <Link
            to="/admin/quotes/$id"
            params={{ id: data.quote.id }}
            className="rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-xs text-primary hover:bg-primary/20"
          >
            Quote {data.quote.quote_number} · {formatINR(data.quote.total)} ↗
          </Link>
        )
      }
    >
      <form onSubmit={handleSave} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Project title" className="sm:col-span-2">
          <input
            required
            minLength={2}
            maxLength={120}
            className="field"
            value={d.title}
            onChange={(e) => set("title", e.target.value)}
          />
        </Field>
        <Field label="Site location" className="sm:col-span-2">
          <input
            maxLength={120}
            className="field"
            value={d.location}
            onChange={(e) => set("location", e.target.value)}
          />
        </Field>
        <Field label="Client account">
          <select
            className="field"
            value={d.clientUserId}
            onChange={(e) => set("clientUserId", e.target.value)}
          >
            <option value="">Not linked yet</option>
            {data.clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.full_name || c.email || c.id}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Current stage">
          <select
            className="field"
            value={d.stage}
            onChange={(e) => set("stage", e.target.value as Stage)}
          >
            {STAGES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        <Field label="Contract value (₹)">
          <input
            className="field"
            inputMode="decimal"
            value={d.contractValue}
            onChange={(e) => set("contractValue", e.target.value)}
            placeholder="e.g. 8500000"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start">
            <input
              type="date"
              className="field"
              value={d.startDate}
              onChange={(e) => set("startDate", e.target.value)}
            />
          </Field>
          <Field label="Target handover">
            <input
              type="date"
              className="field"
              value={d.targetHandover}
              onChange={(e) => set("targetHandover", e.target.value)}
            />
          </Field>
        </div>
        <Field
          label="Current status note (shown to the client)"
          className="sm:col-span-2 lg:col-span-4"
        >
          <textarea
            rows={2}
            maxLength={600}
            className="field"
            value={d.summary}
            onChange={(e) => set("summary", e.target.value)}
            placeholder="e.g. Ground-floor slab cast on 12 Dec; curing in progress."
          />
        </Field>
        <div className="sm:col-span-2 lg:col-span-4">
          <button
            type="submit"
            disabled={!dirty || busy}
            className="btn-shine rounded-md bg-gradient-bronze px-5 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {busy ? "Saving…" : dirty ? "Save details" : "Saved"}
          </button>
        </div>
      </form>
      {msg && <Notice {...msg} />}
    </Card>
  );
}
