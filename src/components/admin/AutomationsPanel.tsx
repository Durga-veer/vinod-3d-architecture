import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { SiteStaffPanel } from "@/components/admin/SiteStaffPanel";
import {
  type AutomationOverview,
  getAutomationOverview,
  retryMessage,
  runAutomationsNow,
  saveAutomationSettings,
  testFreeAi,
} from "@/lib/automations.functions";

type Settings = AutomationOverview["settings"];

const STATUS_STYLE: Record<string, string> = {
  sent: "border-primary/40 text-primary",
  delivered: "border-primary/40 text-primary",
  read: "border-primary/60 bg-primary/10 text-primary",
  simulated: "border-sky-400/40 text-sky-300",
  queued: "border-border text-muted-foreground",
  sending: "border-border text-muted-foreground",
  skipped: "border-border text-muted-foreground",
  failed: "border-destructive/50 text-destructive",
};

/** Switches for every automatic message, quiet hours, connection status and the message log. */
export function AutomationsPanel() {
  const queryClient = useQueryClient();
  const fetchOverview = useServerFn(getAutomationOverview);
  const save = useServerFn(saveAutomationSettings);
  const runNow = useServerFn(runAutomationsNow);
  const retry = useServerFn(retryMessage);
  const q = useQuery({ queryKey: ["admin-automations"], queryFn: () => fetchOverview() });

  const [draft, setDraft] = useState<Settings | null>(null);
  const [busy, setBusy] = useState<"save" | "run" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "problems">("all");

  useEffect(() => {
    if (q.data && !draft) setDraft(q.data.settings);
  }, [q.data, draft]);

  if (q.isLoading || !draft) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error || !q.data)
    return <p className="text-sm text-destructive">Couldn&apos;t load automations.</p>;
  const data = q.data;

  const isOn = (key: string) =>
    draft.automations[key as keyof Settings["automations"]]?.enabled !== false;
  const toggle = (key: string) =>
    setDraft({
      ...draft,
      automations: { ...draft.automations, [key]: { enabled: !isOn(key) } },
    });

  async function handleSave() {
    if (!draft) return;
    setBusy("save");
    setNote(null);
    try {
      const automations = Object.fromEntries(
        data.automations.map((a) => [a.key, { enabled: isOn(a.key) }]),
      );
      await save({ data: { ...draft, automations } });
      await queryClient.invalidateQueries({ queryKey: ["admin-automations"] });
      setNote("Saved.");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(null);
    }
  }

  async function handleRun() {
    setBusy("run");
    setNote(null);
    try {
      const r = await runNow();
      await queryClient.invalidateQueries({ queryKey: ["admin-automations"] });
      setNote(
        `Checked everything: ${r.queued} new message${r.queued === 1 ? "" : "s"} queued, ${r.sent} sent, ${r.simulated} in test mode, ${r.expired} quote${r.expired === 1 ? "" : "s"} expired.`,
      );
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Couldn't run the automations.");
    } finally {
      setBusy(null);
    }
  }

  const log =
    filter === "problems"
      ? data.log.filter((m) => m.status === "failed" || m.status === "skipped")
      : data.log;
  const week = data.week;

  return (
    <div className="space-y-6">
      {/* connection */}
      <section className="glass rounded-xl p-5 shadow-rim">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl">Automatic messages</h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              The system sends these on WhatsApp by itself. Turn the main switch on when you are
              ready; each message can be switched off on its own.
            </p>
          </div>
          <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-border px-4 py-2">
            <span className="text-sm font-semibold">
              {draft.master_enabled ? "Automations ON" : "Automations OFF"}
            </span>
            <Switch
              checked={draft.master_enabled}
              onChange={() => setDraft({ ...draft, master_enabled: !draft.master_enabled })}
              label="Main switch"
            />
          </label>
        </div>
        <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Status ok={data.connection.whatsapp} label="WhatsApp sending">
            {data.connection.whatsapp
              ? "Connected"
              : "Test mode: messages are logged, not sent. Add the WhatsApp keys to go live."}
          </Status>
          <Status ok={data.connection.webhook} label="Incoming messages">
            {data.connection.webhook ? "Receiving replies" : "Not connected yet"}
          </Status>
          <Status ok={!!data.connection.siteUrl} label="Quote links">
            {data.connection.siteUrl ?? "Website address not set"}
          </Status>
          <Status ok={data.connection.ai} label="Free AI (Google)">
            {data.connection.ai
              ? "Connected. Chat replies, voice notes and post captions use Google's free AI."
              : "Not connected: add the free Google key (see the guide). Until then chats go to you and notes are saved as typed."}
            <TestAiButton />
          </Status>
          <Status ok label="Timed messages">
            {data.connection.scheduler
              ? "Run every 10 minutes by the outside scheduler, and whenever the website is opened."
              : "Run by themselves whenever anyone opens the website (at most every 10 minutes). Nothing to set up."}
          </Status>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Last 7 days: {week["sent"] ?? 0} sent · {week["delivered"] ?? 0} delivered ·{" "}
          {week["read"] ?? 0} read · {week["simulated"] ?? 0} test · {week["failed"] ?? 0} failed
        </p>
      </section>

      {/* switches */}
      <section className="glass rounded-xl p-5 shadow-rim">
        <h3 className="font-display text-xl">What gets sent</h3>
        <ul className="mt-3 divide-y divide-border">
          {data.automations.map((a) => (
            <li key={a.key} className="flex items-start justify-between gap-4 py-3">
              <div>
                <p className="text-sm font-semibold">{a.label}</p>
                <p className="text-xs text-muted-foreground">{a.description}</p>
              </div>
              <Switch checked={isOn(a.key)} onChange={() => toggle(a.key)} label={a.label} />
            </li>
          ))}
        </ul>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-sm">
            <span className="text-muted-foreground">Quiet hours (no messages)</span>
            <div className="mt-1 flex items-center gap-2">
              <input
                type="time"
                value={draft.quiet_start}
                onChange={(e) => setDraft({ ...draft, quiet_start: e.target.value })}
                className="field py-1.5"
              />
              <span>to</span>
              <input
                type="time"
                value={draft.quiet_end}
                onChange={(e) => setDraft({ ...draft, quiet_end: e.target.value })}
                className="field py-1.5"
              />
            </div>
          </label>
          <label className="text-sm">
            <span className="text-muted-foreground">Your WhatsApp (8 AM summary and alerts)</span>
            <input
              type="tel"
              value={draft.owner_phone}
              placeholder="+91 98xxxxxxx"
              onChange={(e) => setDraft({ ...draft, owner_phone: e.target.value })}
              className="field mt-1 w-full py-1.5"
            />
          </label>
          <label className="text-sm sm:col-span-2">
            <span className="text-muted-foreground">Google review link (sent after handover)</span>
            <input
              type="url"
              value={draft.google_review_url}
              placeholder="https://g.page/r/…/review"
              onChange={(e) => setDraft({ ...draft, google_review_url: e.target.value })}
              className="field mt-1 w-full py-1.5"
            />
          </label>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleSave}
            disabled={busy !== null}
            className="rounded-md bg-gradient-bronze px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
          >
            {busy === "save" ? "Saving…" : "Save settings"}
          </button>
          <button
            type="button"
            onClick={handleRun}
            disabled={busy !== null}
            className="rounded-md border border-border px-4 py-2 text-sm hover:border-primary disabled:opacity-60"
          >
            {busy === "run" ? "Checking…" : "Run now"}
          </button>
          {note && (
            <p role="status" className="text-sm text-muted-foreground">
              {note}
            </p>
          )}
        </div>
      </section>

      <SiteStaffPanel />

      {/* log */}
      <section className="glass rounded-xl p-5 shadow-rim">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-xl">Message log</h3>
          <div className="flex gap-2 text-xs">
            {(["all", "problems"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded-md px-3 py-1 ${filter === f ? "bg-primary/15 text-primary" : "border border-border text-muted-foreground"}`}
              >
                {f === "all" ? "All" : "Failed / skipped"}
              </button>
            ))}
          </div>
        </div>
        {log.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">No messages yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {log.map((m) => (
              <li key={m.id} className="rounded-lg border border-border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p>
                    <span className="font-semibold">{m.to_name || m.to_phone}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      · {m.template ?? m.automation} ·{" "}
                      {new Date(m.sent_at ?? m.scheduled_for ?? m.created_at).toLocaleString(
                        "en-IN",
                        { dateStyle: "medium", timeStyle: "short" },
                      )}
                    </span>
                  </p>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_STYLE[m.status] ?? "border-border"}`}
                    >
                      {m.status === "simulated" ? "test" : m.status}
                    </span>
                    {(m.status === "failed" || m.status === "skipped") && (
                      <button
                        type="button"
                        onClick={async () => {
                          await retry({ data: { id: m.id } });
                          await queryClient.invalidateQueries({ queryKey: ["admin-automations"] });
                        }}
                        className="rounded-md border border-border px-2 py-0.5 text-xs hover:border-primary"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                </div>
                {m.body && (
                  <p className="mt-1 line-clamp-3 whitespace-pre-line text-xs text-muted-foreground">
                    {m.body}
                  </p>
                )}
                {m.error && <p className="mt-1 text-xs text-destructive">{m.error}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? "bg-primary" : "bg-muted"}`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-background shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`}
      />
    </button>
  );
}

/** Sends one tiny question to Google and shows exactly what came back. */
function TestAiButton() {
  const test = useServerFn(testFreeAi);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function run() {
    setBusy(true);
    setResult(null);
    try {
      setResult(await test());
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : "Test failed." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="mt-2 block">
      <button
        type="button"
        onClick={run}
        disabled={busy}
        className="rounded-md border border-border px-2 py-1 text-xs font-semibold text-foreground hover:border-primary disabled:opacity-60"
      >
        {busy ? "Testing…" : "Test AI"}
      </button>
      {result && (
        <span
          role="status"
          className={`mt-1 block whitespace-pre-line ${result.ok ? "text-primary" : "text-destructive"}`}
        >
          {result.ok ? `Working. ${result.message}` : `Not working. ${result.message}`}
        </span>
      )}
    </span>
  );
}

function Status({
  ok,
  label,
  children,
}: {
  ok: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="flex items-center gap-2 font-semibold">
        <span className={`h-2 w-2 rounded-full ${ok ? "bg-primary" : "bg-amber-400"}`} />
        {label}
      </p>
      <p className="mt-1 break-words text-xs text-muted-foreground">{children}</p>
    </div>
  );
}
