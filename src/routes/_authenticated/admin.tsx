import { useQuery, useQueryClient } from "@tanstack/react-query";
import { optimistic } from "@/lib/optimistic";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { listEnquiryLeads, updateLeadStatus } from "@/lib/leads.functions";
import {
  addProjectDocument,
  createClientProject,
  listAdminProjectsAndClients,
  PROJECT_STAGES,
  updateClientProjectStage,
} from "@/lib/portal.functions";
import { AutomationsPanel } from "@/components/admin/AutomationsPanel";
import { InboxPanel, NeedsYouBanner } from "@/components/admin/InboxPanel";
import { PostsPanel } from "@/components/admin/PostsPanel";
import { SiteEntriesReview } from "@/components/admin/SiteEntriesReview";
import { InsightsPanel } from "@/components/admin/InsightsPanel";
import { LeadAssist } from "@/components/admin/LeadAssist";
import { QuotesPanel } from "@/components/admin/QuotesPanel";
import { TodayPanel } from "@/components/admin/TodayPanel";
import { WebsitePanel } from "@/components/admin/WebsitePanel";
import { createQuote } from "@/lib/quotes.functions";
import { waLink } from "@/lib/whatsapp";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Admin Dashboard | Vinod Constructions" },
      { name: "description", content: "Manage enquiry leads and client construction projects." },
      { property: "og:title", content: "Admin Dashboard | Vinod Constructions" },
      {
        property: "og:description",
        content: "Manage enquiry leads and client construction projects.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AdminDashboardPage,
});

function AdminDashboardPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState<
    | "today"
    | "leads"
    | "quotes"
    | "projects"
    | "website"
    | "insights"
    | "inbox"
    | "automations"
    | "posts"
  >("today");
  const newQuote = useServerFn(createQuote);
  const [quotingLead, setQuotingLead] = useState<string | null>(null);

  // Pre-fills client, project type and (for estimator leads) the area-based line.
  async function handleQuoteLead(leadId: string) {
    setQuotingLead(leadId);
    try {
      const { id } = await newQuote({ data: { leadId } });
      await queryClient.invalidateQueries({ queryKey: ["admin-quotes"] });
      navigate({ to: "/admin/quotes/$id", params: { id } });
    } catch {
      setQuotingLead(null);
      window.alert("Couldn't create a quote for this enquiry. Please try again.");
    }
  }

  const fetchLeads = useServerFn(listEnquiryLeads);
  const setLeadStatus = useServerFn(updateLeadStatus);
  const fetchProjects = useServerFn(listAdminProjectsAndClients);
  const createProject = useServerFn(createClientProject);
  const updateStage = useServerFn(updateClientProjectStage);
  const addDoc = useServerFn(addProjectDocument);

  const leadsQuery = useQuery({ queryKey: ["admin-leads"], queryFn: () => fetchLeads() });
  const projectsQuery = useQuery({ queryKey: ["admin-projects"], queryFn: () => fetchProjects() });

  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [clientUserId, setClientUserId] = useState("");
  const [stage, setStage] = useState<(typeof PROJECT_STAGES)[number]>("Site marking");
  const [summary, setSummary] = useState("");
  const [docProjectId, setDocProjectId] = useState<string | null>(null);
  const [docTitle, setDocTitle] = useState("");
  const [docCategory, setDocCategory] = useState("Drawing");
  const [docUrl, setDocUrl] = useState("");

  async function handleSignOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    await createProject({
      data: {
        clientUserId: clientUserId || null,
        title,
        location,
        stage,
        summary,
      },
    });
    setTitle("");
    setLocation("");
    setSummary("");
    await queryClient.invalidateQueries({ queryKey: ["admin-projects"] });
  }

  async function handleAddDoc(e: React.FormEvent, projectId: string) {
    e.preventDefault();
    await addDoc({ data: { projectId, title: docTitle, category: docCategory, fileUrl: docUrl } });
    setDocTitle("");
    setDocUrl("");
    setDocProjectId(null);
    await queryClient.invalidateQueries({ queryKey: ["admin-projects"] });
  }

  const isAdmin = leadsQuery.data?.isAdmin ?? false;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <Link to="/" className="font-display text-lg tracking-wide">
            Vinod <span className="text-primary">Constructions</span>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <Link
              to="/portal"
              className="rounded-md border border-border px-3 py-1.5 hover:border-primary"
            >
              Client Portal
            </Link>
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

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-10">
        {leadsQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">Checking access…</p>
        ) : !isAdmin ? (
          <div className="glass max-w-lg rounded-2xl p-6 shadow-rim">
            <h1 className="font-display text-3xl">Admin access required</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Your account does not have admin permission. Sign in with an admin account or return
              to your client portal.
            </p>
            <Link
              to="/portal"
              className="mt-4 inline-block rounded-md bg-gradient-bronze px-4 py-2 text-sm font-semibold text-primary-foreground"
            >
              Go to Client Portal
            </Link>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-primary">Admin</p>
                <h1 className="mt-1 font-display text-4xl">Leads & Client Projects</h1>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setTab("today")}
                  className={`rounded-md px-4 py-2 text-sm font-semibold ${
                    tab === "today"
                      ? "bg-gradient-bronze text-primary-foreground"
                      : "border border-border text-muted-foreground"
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setTab("leads")}
                  className={`rounded-md px-4 py-2 text-sm font-semibold ${
                    tab === "leads"
                      ? "bg-gradient-bronze text-primary-foreground"
                      : "border border-border text-muted-foreground"
                  }`}
                >
                  Enquiry Leads ({leadsQuery.data?.leads.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setTab("quotes")}
                  className={`rounded-md px-4 py-2 text-sm font-semibold ${
                    tab === "quotes"
                      ? "bg-gradient-bronze text-primary-foreground"
                      : "border border-border text-muted-foreground"
                  }`}
                >
                  Quotes
                </button>
                <button
                  type="button"
                  onClick={() => setTab("projects")}
                  className={`rounded-md px-4 py-2 text-sm font-semibold ${
                    tab === "projects"
                      ? "bg-gradient-bronze text-primary-foreground"
                      : "border border-border text-muted-foreground"
                  }`}
                >
                  Client Projects ({projectsQuery.data?.projects.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setTab("insights")}
                  className={`rounded-md px-4 py-2 text-sm font-semibold ${
                    tab === "insights"
                      ? "bg-gradient-bronze text-primary-foreground"
                      : "border border-border text-muted-foreground"
                  }`}
                >
                  Insights
                </button>
                <button
                  type="button"
                  onClick={() => setTab("website")}
                  className={`rounded-md px-4 py-2 text-sm font-semibold ${
                    tab === "website"
                      ? "bg-gradient-bronze text-primary-foreground"
                      : "border border-border text-muted-foreground"
                  }`}
                >
                  Website
                </button>
                <button
                  type="button"
                  onClick={() => setTab("inbox")}
                  className={`rounded-md px-4 py-2 text-sm font-semibold ${
                    tab === "inbox"
                      ? "bg-gradient-bronze text-primary-foreground"
                      : "border border-border text-muted-foreground"
                  }`}
                >
                  Inbox
                </button>
                <button
                  type="button"
                  onClick={() => setTab("automations")}
                  className={`rounded-md px-4 py-2 text-sm font-semibold ${
                    tab === "automations"
                      ? "bg-gradient-bronze text-primary-foreground"
                      : "border border-border text-muted-foreground"
                  }`}
                >
                  Automations
                </button>
                <button
                  type="button"
                  onClick={() => setTab("posts")}
                  className={`rounded-md px-4 py-2 text-sm font-semibold ${
                    tab === "posts"
                      ? "bg-gradient-bronze text-primary-foreground"
                      : "border border-border text-muted-foreground"
                  }`}
                >
                  Posts
                </button>
              </div>
            </div>

            {tab === "leads" && (
              <div className="grid gap-3">
                {leadsQuery.data?.leads.length === 0 && (
                  <p className="glass rounded-xl p-6 text-sm text-muted-foreground">
                    No enquiries yet.
                  </p>
                )}
                {leadsQuery.data?.leads.map((lead) => (
                  <article
                    key={lead.id}
                    className="glass flex flex-wrap items-start justify-between gap-4 rounded-xl p-5 shadow-rim"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-xl">{lead.name}</h2>
                        <span className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-xs text-primary">
                          {lead.project_type}
                        </span>
                        {lead.source && (
                          <span className="rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground">
                            {lead.source}
                          </span>
                        )}
                        {lead.score != null && (
                          <span
                            title="AI lead score (0-100)"
                            className={`rounded-full px-2.5 py-0.5 text-xs ${lead.score >= 70 ? "bg-primary/20 text-primary" : "border border-border text-muted-foreground"}`}
                          >
                            {lead.score >= 70 ? "Hot " : "Score "}
                            {lead.score}
                          </span>
                        )}
                        {lead.opted_out && (
                          <span className="rounded-full border border-destructive/40 px-2.5 py-0.5 text-xs text-destructive">
                            No messages
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {lead.phone} · {new Date(lead.created_at).toLocaleString()}
                      </p>
                      {lead.details && <p className="pt-1 text-sm">{lead.details}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Status for ${lead.name}`}
                        value={lead.status}
                        onChange={(e) => {
                          const status = e.target.value as
                            "new" | "contacted" | "quoted" | "closed";
                          type Leads = NonNullable<typeof leadsQuery.data>;
                          optimistic<Leads>(
                            queryClient,
                            ["admin-leads"],
                            (d) =>
                              !d.isAdmin
                                ? d
                                : {
                                    ...d,
                                    leads: d.leads.map((l) =>
                                      l.id === lead.id ? { ...l, status } : l,
                                    ),
                                  },
                            () => setLeadStatus({ data: { id: lead.id, status } }),
                          ).catch(() =>
                            window.alert("Couldn't change the status. Please try again."),
                          );
                        }}
                        className="field py-1.5 text-xs"
                      >
                        <option value="new">New</option>
                        <option value="contacted">Contacted</option>
                        <option value="quoted">Quoted</option>
                        <option value="closed">Closed</option>
                      </select>
                      <a
                        href={`tel:${lead.phone}`}
                        className="rounded-md border border-border px-3 py-1.5 text-xs hover:border-primary"
                      >
                        Call
                      </a>
                      <a
                        href={waLink(
                          `Hi ${lead.name}, following up on your ${lead.project_type} enquiry with Vinod Constructions.`,
                          lead.phone,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-md border border-border px-3 py-1.5 text-xs hover:border-primary"
                      >
                        WhatsApp
                      </a>
                      <button
                        type="button"
                        disabled={quotingLead !== null}
                        onClick={() => handleQuoteLead(lead.id)}
                        className="rounded-md bg-gradient-bronze px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
                      >
                        {quotingLead === lead.id ? "Creating…" : "Create quote"}
                      </button>
                    </div>
                    <LeadAssist leadId={lead.id} phone={lead.phone} />
                  </article>
                ))}
              </div>
            )}

            {tab === "today" && (
              <div className="space-y-4">
                <NeedsYouBanner onOpen={() => setTab("inbox")} />
                <SiteEntriesReview />
                <TodayPanel onOpenLeads={() => setTab("leads")} />
              </div>
            )}

            {tab === "quotes" && <QuotesPanel />}

            {tab === "insights" && <InsightsPanel />}

            {tab === "website" && <WebsitePanel />}

            {tab === "inbox" && <InboxPanel />}

            {tab === "automations" && <AutomationsPanel />}

            {tab === "posts" && <PostsPanel />}

            {tab === "projects" && (
              <div className="space-y-6">
                <form
                  onSubmit={handleCreateProject}
                  className="glass grid gap-3 rounded-2xl p-6 shadow-rim md:grid-cols-2"
                >
                  <h2 className="font-display text-2xl md:col-span-2">Assign New Client Project</h2>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Project title (e.g. Jubilee Hills Villa)"
                    className="field"
                  />
                  <input
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Location (e.g. Hyderabad)"
                    className="field"
                  />
                  <select
                    value={clientUserId}
                    onChange={(e) => setClientUserId(e.target.value)}
                    className="field"
                  >
                    <option value="">Unassigned client</option>
                    {projectsQuery.data?.clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.full_name || c.email || c.id}
                      </option>
                    ))}
                  </select>
                  <select
                    value={stage}
                    onChange={(e) => setStage(e.target.value as (typeof PROJECT_STAGES)[number])}
                    className="field"
                  >
                    {PROJECT_STAGES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <textarea
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    rows={2}
                    placeholder="Stage notes for the client…"
                    className="field md:col-span-2"
                  />
                  <div className="md:col-span-2">
                    <button
                      type="submit"
                      className="btn-shine rounded-md bg-gradient-bronze px-5 py-2.5 text-sm font-semibold text-primary-foreground"
                    >
                      Create project
                    </button>
                  </div>
                </form>

                <div className="grid gap-4">
                  {projectsQuery.data?.projects.map((p) => (
                    <article key={p.id} className="glass rounded-xl p-5 shadow-rim">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="font-display text-xl">
                            <Link
                              to="/admin/projects/$id"
                              params={{ id: p.id }}
                              className="hover:text-primary"
                            >
                              {p.title}
                            </Link>
                          </h3>
                          {p.location && (
                            <p className="text-xs text-muted-foreground">{p.location}</p>
                          )}
                        </div>
                        <Link
                          to="/admin/projects/$id"
                          params={{ id: p.id }}
                          className="ml-auto rounded-md bg-gradient-bronze px-3 py-1.5 text-xs font-semibold text-primary-foreground"
                        >
                          Manage project →
                        </Link>
                        <select
                          aria-label={`Stage for ${p.title}`}
                          value={p.stage}
                          onChange={(e) => {
                            const stage = e.target.value as (typeof PROJECT_STAGES)[number];
                            type Projects = NonNullable<typeof projectsQuery.data>;
                            optimistic<Projects>(
                              queryClient,
                              ["admin-projects"],
                              (d) =>
                                !d.isAdmin
                                  ? d
                                  : {
                                      ...d,
                                      projects: d.projects.map((x) =>
                                        x.id === p.id ? { ...x, stage } : x,
                                      ),
                                    },
                              () =>
                                updateStage({
                                  data: { id: p.id, stage, summary: p.summary ?? "" },
                                }),
                            ).catch(() =>
                              window.alert("Couldn't change the stage. Please try again."),
                            );
                          }}
                          className="field py-1.5 text-xs"
                        >
                          {PROJECT_STAGES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-muted-foreground">
                          Documents ({p.project_documents.length}):
                        </span>
                        {p.project_documents.map((d) => (
                          <a
                            key={d.id}
                            href={d.file_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded border border-border px-2 py-1 hover:border-primary"
                          >
                            {d.title} ↗
                          </a>
                        ))}
                        <button
                          type="button"
                          onClick={() => setDocProjectId(docProjectId === p.id ? null : p.id)}
                          className="rounded border border-primary/50 px-2 py-1 text-primary"
                        >
                          + Add document
                        </button>
                      </div>
                      {docProjectId === p.id && (
                        <form
                          onSubmit={(e) => handleAddDoc(e, p.id)}
                          className="mt-3 grid gap-2 sm:grid-cols-3"
                        >
                          <input
                            required
                            value={docTitle}
                            onChange={(e) => setDocTitle(e.target.value)}
                            placeholder="Document title"
                            className="field py-1.5 text-xs"
                          />
                          <input
                            required
                            value={docCategory}
                            onChange={(e) => setDocCategory(e.target.value)}
                            placeholder="Category (Drawing, Approval…)"
                            className="field py-1.5 text-xs"
                          />
                          <input
                            required
                            type="url"
                            value={docUrl}
                            onChange={(e) => setDocUrl(e.target.value)}
                            placeholder="https://..."
                            className="field py-1.5 text-xs"
                          />
                          <button
                            type="submit"
                            className="rounded-md bg-gradient-bronze px-3 py-1.5 text-xs font-semibold text-primary-foreground sm:col-span-3 sm:w-fit"
                          >
                            Save document
                          </button>
                        </form>
                      )}
                    </article>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
