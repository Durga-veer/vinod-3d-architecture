import { useQuery, useQueryClient } from "@tanstack/react-query";
import { optimistic } from "@/lib/optimistic";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import {
  getConversation,
  listConversations,
  replyInConversation,
  updateConversation,
} from "@/lib/automations.functions";

/** WhatsApp threads: what clients wrote, what the AI answered, and the ones waiting for you. */
export function InboxPanel() {
  const fetchList = useServerFn(listConversations);
  const [filter, setFilter] = useState<"needs" | "all">("needs");
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["admin-inbox"], queryFn: () => fetchList() });

  const rows = list.data ?? [];
  const needs = rows.filter((c) => c.needs_owner);
  const shown = filter === "needs" ? needs : rows;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,340px)_1fr]">
      <section className="glass rounded-xl p-4 shadow-rim">
        <div className="flex gap-2 text-xs">
          <button
            type="button"
            onClick={() => setFilter("needs")}
            className={`rounded-md px-3 py-1 ${filter === "needs" ? "bg-primary/15 text-primary" : "border border-border text-muted-foreground"}`}
          >
            Needs you ({needs.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`rounded-md px-3 py-1 ${filter === "all" ? "bg-primary/15 text-primary" : "border border-border text-muted-foreground"}`}
          >
            All ({rows.length})
          </button>
        </div>
        {list.isLoading ? (
          <p className="mt-4 text-sm text-muted-foreground">Loading…</p>
        ) : shown.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">
            {filter === "needs"
              ? "Nothing waiting for you. The AI is handling every chat."
              : "No WhatsApp chats yet."}
          </p>
        ) : (
          <ul className="mt-3 space-y-1">
            {shown.map((c) => {
              const lead = Array.isArray(c.enquiry_leads) ? c.enquiry_leads[0] : c.enquiry_leads;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setOpenId(c.id)}
                    className={`w-full rounded-lg px-3 py-2 text-left text-sm ${openId === c.id ? "bg-primary/10" : "hover:bg-muted/40"}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold">
                        {lead?.name || c.contact_name || c.contact}
                      </span>
                      {c.needs_owner && (
                        <span className="shrink-0 rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] text-amber-300">
                          needs you
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {c.contact}
                      {lead?.score != null && ` · score ${lead.score}`}
                      {c.ai_paused && " · AI off"}
                      {c.last_inbound_at &&
                        ` · ${new Date(c.last_inbound_at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="glass min-h-[320px] rounded-xl p-4 shadow-rim">
        {openId ? (
          <Thread key={openId} id={openId} convo={rows.find((c) => c.id === openId)} />
        ) : (
          <p className="text-sm text-muted-foreground">Pick a chat to read it.</p>
        )}
      </section>
    </div>
  );
}

type Convo = Awaited<ReturnType<typeof listConversations>>[number];
type Message = Awaited<ReturnType<typeof getConversation>>[number];

function Thread({ id, convo }: { id: string; convo: Convo | undefined }) {
  const queryClient = useQueryClient();
  const fetchThread = useServerFn(getConversation);
  const update = useServerFn(updateConversation);
  const reply = useServerFn(replyInConversation);
  const thread = useQuery({
    queryKey: ["admin-thread", id],
    queryFn: () => fetchThread({ data: { id } }),
  });
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["admin-inbox"] });
    await queryClient.invalidateQueries({ queryKey: ["admin-thread", id] });
  };

  // flip a switch on this chat in the inbox list at once, then save it
  const setFlag = (patch: { ai_paused?: boolean; needs_owner?: boolean }) =>
    optimistic<Convo[]>(
      queryClient,
      ["admin-inbox"],
      (list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      () => update({ data: { id, ...patch } }),
    ).catch((err) => setError(err instanceof Error ? err.message : "Couldn't save."));

  const windowOpen =
    !!convo?.last_inbound_at &&
    Date.now() - new Date(convo.last_inbound_at).getTime() < 24 * 3_600_000;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    const sent = text;
    setText("");
    try {
      // the reply shows in the thread straight away, marked as sending, until WhatsApp confirms
      await optimistic<Message[]>(
        queryClient,
        ["admin-thread", id],
        (msgs) => [
          ...msgs,
          {
            id: `pending-${Date.now()}`,
            from: "us",
            text: sent,
            at: new Date().toISOString(),
            meta: "sending…",
          },
        ],
        () => reply({ data: { id, text: sent } }),
      );
      await queryClient.invalidateQueries({ queryKey: ["admin-inbox"] });
    } catch (err) {
      setText(sent);
      setError(err instanceof Error ? err.message : "Couldn't send.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <p className="font-semibold">{convo?.contact_name || convo?.contact}</p>
        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => void setFlag({ ai_paused: !convo?.ai_paused })}
            className="rounded-md border border-border px-3 py-1 hover:border-primary"
          >
            {convo?.ai_paused ? "Let AI reply again" : "I'll take over (stop AI)"}
          </button>
          {convo?.needs_owner && (
            <button
              type="button"
              onClick={() => void setFlag({ needs_owner: false })}
              className="rounded-md border border-border px-3 py-1 hover:border-primary"
            >
              Mark handled
            </button>
          )}
        </div>
      </div>

      <ul className="my-3 flex-1 space-y-2 overflow-y-auto">
        {thread.isLoading && <li className="text-sm text-muted-foreground">Loading…</li>}
        {(thread.data ?? []).map((m) => (
          <li key={m.id} className={`flex ${m.from === "us" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[80%] rounded-lg px-3 py-2 text-sm ${m.from === "us" ? "bg-primary/15" : "bg-muted/50"}`}
            >
              <p className="whitespace-pre-line">{m.text}</p>
              <p className="mt-1 text-[10px] text-muted-foreground">
                {m.from === "us" ? m.meta : "Client"} ·{" "}
                {new Date(m.at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}
              </p>
            </div>
          </li>
        ))}
      </ul>

      {windowOpen ? (
        <form onSubmit={send} className="flex gap-2 border-t border-border pt-3">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Type your reply…"
            aria-label="Reply"
            className="field flex-1 py-2"
            maxLength={2000}
          />
          <button
            type="submit"
            disabled={busy || !text.trim()}
            className="rounded-md bg-gradient-bronze px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
          >
            {busy ? "Sending…" : "Send"}
          </button>
        </form>
      ) : (
        <p className="border-t border-border pt-3 text-xs text-muted-foreground">
          WhatsApp only allows free replies within 24 hours of the client&apos;s last message. Call
          them, or wait for them to write again.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** Shown on the Today tab when the AI has handed chats over to you. */
export function NeedsYouBanner({ onOpen }: { onOpen: () => void }) {
  const fetchList = useServerFn(listConversations);
  const list = useQuery({ queryKey: ["admin-inbox"], queryFn: () => fetchList() });
  const waiting = (list.data ?? []).filter((c) => c.needs_owner);
  if (waiting.length === 0) return null;
  return (
    <div className="glass flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/40 p-4 shadow-rim">
      <p className="text-sm">
        <span className="font-semibold text-amber-300">
          {waiting.length} WhatsApp chat{waiting.length === 1 ? "" : "s"} need you.
        </span>{" "}
        <span className="text-muted-foreground">
          The AI handed {waiting.length === 1 ? "it" : "them"} over (price talk, a complaint, or a
          request for the owner).
        </span>
      </p>
      <button
        type="button"
        onClick={onOpen}
        className="rounded-md bg-gradient-bronze px-3 py-1.5 text-xs font-semibold text-primary-foreground"
      >
        Open inbox
      </button>
    </div>
  );
}
