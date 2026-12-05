import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { keepEntryPrivate, listSiteEntries, publishSiteEntry } from "@/lib/site-staff.functions";

/** Today tab: diary entries your supervisors sent on WhatsApp, waiting for a one-tap review. */
export function SiteEntriesReview() {
  const fetchEntries = useServerFn(listSiteEntries);
  const q = useQuery({ queryKey: ["admin-site-entries"], queryFn: () => fetchEntries() });
  const entries = q.data ?? [];
  if (entries.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="font-display text-2xl">New from site ({entries.length})</h2>
      <ul className="grid gap-3">
        {entries.map((e) => (
          <Entry key={e.id} entry={e} />
        ))}
      </ul>
    </section>
  );
}

type SiteEntry = Awaited<ReturnType<typeof listSiteEntries>>[number];

function Entry({ entry }: { entry: SiteEntry }) {
  const queryClient = useQueryClient();
  const publish = useServerFn(publishSiteEntry);
  const keep = useServerFn(keepEntryPrivate);
  const [text, setText] = useState(entry.clientText);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await queryClient.invalidateQueries({ queryKey: ["admin-site-entries"] });
      await queryClient.invalidateQueries({ queryKey: ["admin-post-candidates"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
      setBusy(false);
    }
  }

  return (
    <li className="glass rounded-xl p-4 shadow-rim">
      <p className="text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">{entry.project ?? "Site"}</span>
        {entry.stage && ` · ${entry.stage}`} ·{" "}
        {new Date(entry.createdAt).toLocaleString("en-IN", {
          dateStyle: "medium",
          timeStyle: "short",
        })}
        {entry.photoCount > 0 && ` · ${entry.photoCount} photo${entry.photoCount === 1 ? "" : "s"}`}
      </p>
      {entry.officeNotes && (
        <p className="mt-2 whitespace-pre-line rounded-md bg-muted/40 p-2 text-xs">
          {entry.officeNotes}
        </p>
      )}
      {entry.photos.length > 0 && (
        <div className="mt-2 flex gap-2 overflow-x-auto">
          {entry.photos.map((u) => (
            <img
              key={u}
              src={u}
              alt=""
              loading="lazy"
              className="h-20 w-28 shrink-0 rounded-md object-cover"
            />
          ))}
        </div>
      )}
      <label className="mt-3 block text-xs text-muted-foreground">
        What the client will see
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          maxLength={2000}
          className="field mt-1 w-full py-1.5 text-sm text-foreground"
        />
      </label>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        <button
          type="button"
          disabled={busy || !text.trim()}
          onClick={() => run(() => publish({ data: { id: entry.id, text } }))}
          className="rounded-md bg-gradient-bronze px-3 py-1.5 font-semibold text-primary-foreground disabled:opacity-60"
        >
          Show to client
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run(() => keep({ data: { id: entry.id } }))}
          className="rounded-md border border-border px-3 py-1.5 hover:border-primary disabled:opacity-60"
        >
          Keep for office only
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}
