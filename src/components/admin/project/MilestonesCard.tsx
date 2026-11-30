import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { initMilestones, saveMilestone, type ProjectDetail } from "@/lib/projects.functions";
import { Card } from "./shared";
import { errText } from "./util";

type Milestone = ProjectDetail["milestones"][number];
const todayIso = () => new Date().toISOString().slice(0, 10);

export function MilestonesCard({
  data,
  onSaved,
}: {
  data: ProjectDetail;
  onSaved: () => Promise<void>;
}) {
  const init = useServerFn(initMilestones);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = data.milestones.filter((m) => m.completed_on).length;

  return (
    <Card
      title="Stage timeline"
      action={
        data.milestones.length > 0 && (
          <span className="text-xs text-muted-foreground">
            {done} of {data.milestones.length} stages complete
          </span>
        )
      }
    >
      {data.milestones.length === 0 ? (
        <div className="text-sm text-muted-foreground">
          <p>
            No timeline yet. Creating it adds the seven stages, with planned dates spread between
            the start and target handover dates (set those first for automatic dates).
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await init({ data: { projectId: data.project.id } });
                await onSaved();
              } catch (e) {
                setError(errText(e));
              } finally {
                setBusy(false);
              }
            }}
            className="mt-3 rounded-md bg-gradient-bronze px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
          >
            {busy ? "Creating…" : "Create stage timeline"}
          </button>
          {error && <p className="mt-2 text-destructive">{error}</p>}
        </div>
      ) : (
        <ol className="relative space-y-3 border-l border-primary/30 pl-5">
          {data.milestones.map((m) => (
            <MilestoneRow key={m.id} m={m} onSaved={onSaved} />
          ))}
        </ol>
      )}
    </Card>
  );
}

function MilestoneRow({ m, onSaved }: { m: Milestone; onSaved: () => Promise<void> }) {
  const save = useServerFn(saveMilestone);
  const [d, setD] = useState({
    title: m.title,
    plannedDate: m.planned_date ?? "",
    completedOn: m.completed_on ?? "",
    notes: m.notes ?? "",
  });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<typeof d>) => {
    setD((x) => ({ ...x, ...patch }));
    setDirty(true);
    setError(null);
  };
  const late = !d.completedOn && d.plannedDate && d.plannedDate < todayIso();

  async function persist(next = d) {
    setBusy(true);
    try {
      await save({ data: { id: m.id, ...next } });
      setDirty(false);
      await onSaved();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="relative rounded-xl border border-border bg-background/40 p-3">
      <span
        aria-hidden
        className={`absolute -left-[27px] top-4 h-3 w-3 rounded-full border-2 ${d.completedOn ? "border-primary bg-primary" : late ? "border-destructive bg-background" : "border-primary/60 bg-background"}`}
      />
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label={`${m.stage} title`}
          className="field flex-1 py-1.5 text-sm font-semibold"
          value={d.title}
          maxLength={120}
          onChange={(e) => set({ title: e.target.value })}
        />
        {d.completedOn ? (
          <span className="rounded-full border border-primary/50 bg-primary/10 px-2.5 py-0.5 text-xs text-primary">
            Done
          </span>
        ) : late ? (
          <span className="rounded-full border border-destructive/50 bg-destructive/10 px-2.5 py-0.5 text-xs text-red-300">
            Behind plan
          </span>
        ) : null}
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <label className="grid gap-1 text-[11px] text-muted-foreground">
          Planned
          <input
            type="date"
            className="field py-1.5 text-sm"
            value={d.plannedDate}
            onChange={(e) => set({ plannedDate: e.target.value })}
          />
        </label>
        <label className="grid gap-1 text-[11px] text-muted-foreground">
          Completed
          <input
            type="date"
            className="field py-1.5 text-sm"
            value={d.completedOn}
            onChange={(e) => set({ completedOn: e.target.value })}
          />
        </label>
        <div className="flex items-end gap-2">
          {!d.completedOn && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const next = { ...d, completedOn: todayIso() };
                setD(next);
                void persist(next);
              }}
              className="rounded-md border border-primary/50 px-3 py-2 text-xs text-primary hover:bg-primary/10"
            >
              Done today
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
        </div>
      </div>
      <input
        aria-label={`${m.stage} notes`}
        className="field mt-2 py-1.5 text-xs"
        placeholder="Notes (e.g. waiting on steel delivery)"
        maxLength={500}
        value={d.notes}
        onChange={(e) => set({ notes: e.target.value })}
      />
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
    </li>
  );
}
