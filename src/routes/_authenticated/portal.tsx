import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getMyPortalData, PROJECT_STAGES, updateMyProfile } from "@/lib/portal.functions";

export const Route = createFileRoute("/_authenticated/portal")({
  head: () => ({
    meta: [
      { title: "Client Portal | Vinod Constructions" },
      { name: "description", content: "Track your construction project stage and documents." },
      { property: "og:title", content: "Client Portal | Vinod Constructions" },
      {
        property: "og:description",
        content: "Track your construction project stage and documents.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ClientPortalPage,
});

function ClientPortalPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const fetchPortal = useServerFn(getMyPortalData);
  const saveProfile = useServerFn(updateMyProfile);

  const { data, isLoading, error } = useQuery({
    queryKey: ["my-portal"],
    queryFn: () => fetchPortal(),
  });

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (data?.profile) {
      setFullName(data.profile.full_name ?? "");
      setPhone(data.profile.phone ?? "");
    }
  }, [data?.profile]);

  async function handleSignOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  async function handleProfileSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    try {
      await saveProfile({ data: { fullName, phone } });
      await queryClient.invalidateQueries({ queryKey: ["my-portal"] });
      setSavedMsg("Profile updated.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <Link to="/" className="font-display text-lg tracking-wide">
            Vinod <span className="text-primary">Constructions</span>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            {data?.isAdmin && (
              <Link
                to="/admin"
                className="rounded-md border border-primary/50 px-3 py-1.5 text-primary hover:bg-primary/10"
              >
                Admin Dashboard
              </Link>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-md border border-border px-3 py-1.5 text-muted-foreground hover:border-primary hover:text-foreground"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-10">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-primary">Client Portal</p>
          <h1 className="mt-1 font-display text-4xl">Your Construction Projects</h1>
        </div>

        {isLoading && <p className="text-sm text-muted-foreground">Loading your projects…</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error.message}
          </p>
        )}

        {data && data.projects.length === 0 && (
          <div className="glass rounded-2xl p-6 shadow-rim">
            <h2 className="font-display text-2xl">No projects assigned yet</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Once Vinod Constructions links your project to your account, your build stage and
              documents will appear here.
            </p>
          </div>
        )}

        {data?.projects.map((project) => {
          const activeIdx = PROJECT_STAGES.indexOf(
            project.stage as (typeof PROJECT_STAGES)[number],
          );
          return (
            <section key={project.id} className="glass rounded-2xl p-6 shadow-rim">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="font-display text-2xl">{project.title}</h2>
                  {project.location && (
                    <p className="text-sm text-muted-foreground">{project.location}</p>
                  )}
                </div>
                <span className="rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
                  {project.stage}
                </span>
              </div>

              <ol className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                {PROJECT_STAGES.map((stage, i) => {
                  const done = activeIdx >= i;
                  return (
                    <li
                      key={stage}
                      className={`rounded-lg border px-3 py-2 text-xs ${
                        done
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-border text-muted-foreground"
                      }`}
                    >
                      <span className="block font-semibold">
                        {i + 1}. {stage}
                      </span>
                    </li>
                  );
                })}
              </ol>

              {project.summary && (
                <p className="mt-5 text-sm text-muted-foreground">{project.summary}</p>
              )}

              <div className="mt-6 border-t border-border pt-4">
                <h3 className="text-sm font-semibold">Project Documents</h3>
                {project.project_documents.length === 0 ? (
                  <p className="mt-2 text-xs text-muted-foreground">No documents uploaded yet.</p>
                ) : (
                  <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                    {project.project_documents.map((doc) => (
                      <li key={doc.id}>
                        <a
                          href={doc.file_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm transition hover:border-primary"
                        >
                          <span>{doc.title}</span>
                          <span className="text-xs text-primary">{doc.category} ↗</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          );
        })}

        <section className="glass rounded-2xl p-6 shadow-rim">
          <h2 className="font-display text-2xl">Your Profile</h2>
          <form onSubmit={handleProfileSave} className="mt-4 grid gap-3 sm:grid-cols-2">
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full name"
              className="field"
            />
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone number"
              type="tel"
              className="field"
            />
            <div className="flex items-center gap-3 sm:col-span-2">
              <button
                type="submit"
                disabled={saving}
                className="btn-shine rounded-md bg-gradient-bronze px-5 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60"
              >
                {saving ? "Saving…" : "Save profile"}
              </button>
              {savedMsg && <span className="text-xs text-primary">{savedMsg}</span>}
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}
