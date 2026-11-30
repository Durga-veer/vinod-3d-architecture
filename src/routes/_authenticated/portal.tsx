import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { ProjectView } from "@/components/portal/ProjectView";
import { supabase } from "@/integrations/supabase/client";
import { useReducedMotion } from "@/lib/motion";
import { getMyPortalData, updateMyProfile } from "@/lib/portal.functions";
import { waLink } from "@/lib/whatsapp";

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

  const reduced = useReducedMotion();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = data?.projects.find((p) => p.id === selectedId) ?? data?.projects[0] ?? null;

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
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4">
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

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-10">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-primary">Client Portal</p>
          <h1 className="mt-1 font-display text-4xl">Your Construction Projects</h1>
        </div>

        {isLoading && <p className="text-sm text-muted-foreground">Loading your projects…</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            Couldn't load your projects. Please refresh the page.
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

        {data && data.projects.length > 1 && (
          <div role="group" aria-label="Choose a project" className="flex flex-wrap gap-2">
            {data.projects.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={selected?.id === p.id}
                onClick={() => setSelectedId(p.id)}
                className={`rounded-full border px-4 py-1.5 text-sm transition ${selected?.id === p.id ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:border-primary hover:text-foreground"}`}
              >
                {p.title}
              </button>
            ))}
          </div>
        )}

        {/* one project at a time, so there is only ever one 3D canvas on the page */}
        {selected && <ProjectView key={selected.id} project={selected} reduced={reduced} />}

        {data && data.projects.length > 0 && (
          <a
            href={waLink(
              `Hi Vinod Constructions, I have a question about my project${selected ? ` "${selected.title}"` : ""}.`,
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="glass flex items-center justify-between gap-4 rounded-2xl p-5 shadow-rim transition hover:border-primary/60"
          >
            <span>
              <span className="block font-display text-xl">Questions about your build?</span>
              <span className="text-sm text-muted-foreground">
                Message the site team on WhatsApp.
              </span>
            </span>
            <span className="rounded-md bg-gradient-bronze px-4 py-2 text-sm font-semibold text-primary-foreground">
              WhatsApp us
            </span>
          </a>
        )}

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
