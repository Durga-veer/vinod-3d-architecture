import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { getSiteStaff, saveSiteStaff } from "@/lib/site-staff.functions";
import type { StaffEntry } from "@/lib/site-staff";

const blank = (): StaffEntry => ({ name: "", phone: "", projectIds: [], autoPublish: false });

/** Supervisors whose WhatsApp messages go into the site diary, and the sites they run. */
export function SiteStaffPanel() {
  const queryClient = useQueryClient();
  const fetchStaff = useServerFn(getSiteStaff);
  const save = useServerFn(saveSiteStaff);
  const q = useQuery({ queryKey: ["admin-site-staff"], queryFn: () => fetchStaff() });
  const [rows, setRows] = useState<StaffEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (q.data && rows === null) setRows(q.data.staff);
  }, [q.data, rows]);

  if (q.isLoading || rows === null) return null;
  const projects = q.data?.projects ?? [];

  const patch = (i: number, p: Partial<StaffEntry>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));

  async function handleSave() {
    if (!rows) return;
    setBusy(true);
    setNote(null);
    try {
      const r = await save({
        data: { staff: rows.filter((s) => s.name.trim() || s.phone.trim()) },
      });
      setRows(null);
      await queryClient.invalidateQueries({ queryKey: ["admin-site-staff"] });
      setNote(`Saved ${r.count} ${r.count === 1 ? "person" : "people"}.`);
    } catch (e) {
      setNote(e instanceof Error ? e.message.replace(/^\[.*?\]\s*/, "") : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="glass rounded-xl p-5 shadow-rim">
      <h3 className="font-display text-xl">Site supervisors</h3>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
        When someone listed here sends the business WhatsApp a message, a voice note (Telugu is
        fine) or photos, it goes into that site&apos;s diary. Their entries wait for you on the
        Today tab, unless you tick &quot;Show to client straight away&quot;.
      </p>

      {rows.length === 0 && (
        <p className="mt-4 text-sm text-muted-foreground">No supervisors added yet.</p>
      )}
      <ul className="mt-4 space-y-3">
        {rows.map((s, i) => (
          <li key={i} className="rounded-lg border border-border p-3">
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input
                value={s.name}
                onChange={(e) => patch(i, { name: e.target.value })}
                placeholder="Name"
                aria-label="Supervisor name"
                className="field py-1.5"
                maxLength={80}
              />
              <input
                type="tel"
                value={s.phone}
                onChange={(e) => patch(i, { phone: e.target.value })}
                placeholder="WhatsApp number"
                aria-label="Supervisor WhatsApp number"
                className="field py-1.5"
              />
              <button
                type="button"
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
                className="rounded-md border border-border px-3 py-1.5 text-xs text-muted-foreground hover:border-destructive hover:text-destructive"
              >
                Remove
              </button>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Sites</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {projects.length === 0 && (
                <span className="text-xs text-muted-foreground">No running projects yet.</span>
              )}
              {projects.map((p) => {
                const on = s.projectIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      patch(i, {
                        projectIds: on
                          ? s.projectIds.filter((x) => x !== p.id)
                          : [...s.projectIds, p.id],
                      })
                    }
                    className={`rounded-full px-3 py-1 text-xs ${on ? "bg-primary/20 text-primary" : "border border-border text-muted-foreground"}`}
                  >
                    {p.title}
                  </button>
                );
              })}
            </div>
            <label className="mt-3 flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={s.autoPublish}
                onChange={(e) => patch(i, { autoPublish: e.target.checked })}
              />
              Show to client straight away (only their friendly summary; labour, materials and
              problems still come only to you)
            </label>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setRows([...rows, blank()])}
          className="rounded-md border border-border px-4 py-2 text-sm hover:border-primary"
        >
          Add supervisor
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={busy}
          className="rounded-md bg-gradient-bronze px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {busy ? "Saving…" : "Save supervisors"}
        </button>
        {note && (
          <p role="status" className="text-sm text-muted-foreground">
            {note}
          </p>
        )}
      </div>
    </section>
  );
}
