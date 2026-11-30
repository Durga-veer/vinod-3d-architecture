import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import type { FollowUp } from "@/lib/followups";
import { getFollowUps } from "@/lib/followups.functions";
import { waLink } from "@/lib/whatsapp";

const PRIORITY: Record<FollowUp["priority"], { label: string; cls: string }> = {
  3: { label: "Today", cls: "border-destructive/50 bg-destructive/10 text-red-300" },
  2: { label: "This week", cls: "border-primary/50 bg-primary/10 text-primary" },
  1: { label: "Keep an eye", cls: "border-border text-muted-foreground" },
};

/** What needs a nudge right now: unanswered leads, quotes to chase, payments, late stages. */
export function TodayPanel({ onOpenLeads }: { onOpenLeads: () => void }) {
  const fetchFollowUps = useServerFn(getFollowUps);
  const q = useQuery({
    queryKey: ["admin-followups"],
    queryFn: () => fetchFollowUps(),
    refetchOnWindowFocus: true,
  });

  if (q.isLoading) return <p className="text-sm text-muted-foreground">Checking what's due…</p>;
  if (q.isError)
    return <p className="text-sm text-muted-foreground">Couldn't load today's follow-ups.</p>;

  const items = q.data ?? [];
  if (items.length === 0)
    return (
      <div className="glass rounded-2xl p-6 shadow-rim">
        <h2 className="font-display text-2xl">All caught up</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          No unanswered enquiries, quotes to chase, overdue payments or late stages.
        </p>
      </div>
    );

  const urgent = items.filter((i) => i.priority === 3).length;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {items.length} thing{items.length === 1 ? "" : "s"} to follow up
        {urgent > 0 && (
          <>
            , <span className="font-semibold text-red-300">{urgent} today</span>
          </>
        )}
        .
      </p>
      <ul className="grid gap-3">
        {items.map((f, i) => (
          <li
            key={`${f.kind}-${i}`}
            className="glass flex flex-wrap items-center justify-between gap-3 rounded-xl p-4 shadow-rim"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${PRIORITY[f.priority].cls}`}
                >
                  {PRIORITY[f.priority].label}
                </span>
                <span className="font-semibold">{f.title}</span>
              </div>
              <p className="mt-0.5 text-sm text-muted-foreground">{f.detail}</p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {f.whatsapp && (
                <a
                  href={waLink(f.whatsapp.text, f.whatsapp.phone)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-md bg-gradient-bronze px-3 py-1.5 font-semibold text-primary-foreground"
                >
                  WhatsApp
                </a>
              )}
              {f.link ? (
                <Link
                  to={f.link.to}
                  params={{ id: f.link.id }}
                  className="rounded-md border border-border px-3 py-1.5 hover:border-primary"
                >
                  Open →
                </Link>
              ) : (
                (f.kind === "lead-unanswered" || f.kind === "lead-stalled") && (
                  <button
                    type="button"
                    onClick={onOpenLeads}
                    className="rounded-md border border-border px-3 py-1.5 hover:border-primary"
                  >
                    View lead →
                  </button>
                )
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
