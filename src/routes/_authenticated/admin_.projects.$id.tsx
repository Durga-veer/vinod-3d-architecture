import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { DetailsCard } from "@/components/admin/project/DetailsCard";
import { DiaryCard } from "@/components/admin/project/DiaryCard";
import { MilestonesCard } from "@/components/admin/project/MilestonesCard";
import { PaymentsCard } from "@/components/admin/project/PaymentsCard";
import { stageProgress } from "@/lib/payments";
import { getProject } from "@/lib/projects.functions";

export const Route = createFileRoute("/_authenticated/admin_/projects/$id")({
  head: () => ({
    meta: [{ title: "Project | Vinod Constructions" }, { name: "robots", content: "noindex" }],
  }),
  component: ProjectPage,
});

function ProjectPage() {
  const { id } = Route.useParams();
  const queryClient = useQueryClient();
  const fetchProject = useServerFn(getProject);
  const q = useQuery({
    queryKey: ["admin-project", id],
    queryFn: () => fetchProject({ data: { id } }),
  });
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["admin-project", id] });
    await queryClient.invalidateQueries({ queryKey: ["admin-projects"] });
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <Link to="/admin" className="text-xs text-muted-foreground hover:text-foreground">
          ← Back to admin
        </Link>

        {q.isLoading && <p className="text-sm text-muted-foreground">Loading project…</p>}
        {q.isError && (
          <p className="text-sm text-muted-foreground">
            This project can only be opened with an admin account.
          </p>
        )}
        {q.data === null && (
          <p className="text-sm text-muted-foreground">That project doesn't exist any more.</p>
        )}

        {q.data && (
          <>
            <header className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-[0.2em] text-primary">Client project</p>
                  <h1 className="mt-1 font-display text-4xl">{q.data.project.title}</h1>
                  {q.data.project.location && (
                    <p className="text-sm text-muted-foreground">{q.data.project.location}</p>
                  )}
                </div>
                <span className="rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-sm text-primary">
                  {q.data.project.stage} · {stageProgress(q.data.project.stage)}%
                </span>
              </div>
              <div
                className="h-1.5 overflow-hidden rounded-full bg-primary/15"
                role="progressbar"
                aria-label="Build progress"
                aria-valuenow={stageProgress(q.data.project.stage)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full bg-gradient-bronze"
                  style={{ width: `${stageProgress(q.data.project.stage)}%` }}
                />
              </div>
            </header>

            {/* keyed on updated_at so the form resets to fresh values after each save */}
            <DetailsCard key={q.data.project.updated_at} data={q.data} onSaved={refresh} />
            <div className="grid gap-6 lg:grid-cols-2">
              <MilestonesCard data={q.data} onSaved={refresh} />
              <PaymentsCard data={q.data} onSaved={refresh} />
            </div>
            <DiaryCard data={q.data} onSaved={refresh} />
          </>
        )}
      </main>
    </div>
  );
}
