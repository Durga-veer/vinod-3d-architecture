import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { PHONE_PATTERN } from "@/config/site";
import { supabase } from "@/integrations/supabase/client";
import { askSiteAssistant } from "@/lib/ai.functions";
import type { ChatMessage } from "@/lib/ai-prompts";
import { submitEnquiryLead } from "@/lib/leads.functions";
import { track, trackOnce } from "@/lib/track";
import { waLink } from "@/lib/whatsapp";
import { HoneypotField } from "./HoneypotField";

const GREETING =
  "Hi! I can answer questions about building with Vinod Constructions: services, the build process and typical costs. What are you planning?";
const STARTERS = [
  "What would a 3,000 sq ft villa cost?",
  "How long does a house take to build?",
  "Which areas do you work in?",
];

/** Floating website assistant: short AI answers + a way to leave a number for a call back. */
export function SiteAssistant() {
  const ask = useServerFn(askSiteAssistant);
  const saveLead = useServerFn(submitEnquiryLead);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leadForm, setLeadForm] = useState(false);
  const [leadSent, setLeadSent] = useState(false);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setSignedIn(Boolean(data.session));
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setSignedIn(Boolean(session));
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, busy, leadForm]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    const next: ChatMessage[] = [...messages, { role: "user", content: q.slice(0, 500) }];
    setMessages(next);
    setInput("");
    setError(null);
    setBusy(true);
    track("assistant_message");
    try {
      const { reply } = await ask({ data: { messages: next } });
      setMessages([...next, { role: "assistant", content: reply }]);
    } catch (e) {
      setError(
        e instanceof Error && e.message.length < 160
          ? e.message
          : "The assistant is unavailable right now.",
      );
    } finally {
      setBusy(false);
    }
  }

  const lastQuestion = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";

  return (
    <>
      <button
        type="button"
        onClick={() =>
          setOpen((o) => {
            if (!o) trackOnce("assistant_opened");
            return !o;
          })
        }
        aria-expanded={open}
        aria-controls="site-assistant"
        className="assistant-fab fixed right-4 z-40 flex items-center gap-2 rounded-full bg-gradient-bronze px-4 py-3 text-sm font-semibold text-primary-foreground shadow-rim md:bottom-6 md:right-6"
      >
        <span aria-hidden>✨</span> {open ? "Close" : "Ask us"}
      </button>

      {open && (
        <section
          id="site-assistant"
          role="dialog"
          aria-label="Ask Vinod Constructions"
          className="assistant-panel glass fixed inset-x-3 z-40 flex max-h-[70vh] flex-col overflow-hidden rounded-2xl shadow-rim md:inset-x-auto md:bottom-24 md:right-6 md:w-[380px]"
        >
          <header className="flex items-center justify-between border-b border-border px-4 py-3">
            <div>
              <p className="font-display text-lg">Ask Vinod Constructions</p>
              <p className="text-[11px] text-muted-foreground">
                AI assistant · answers are general; our team confirms details
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close assistant"
              className="rounded-full border border-border px-2.5 py-1 text-xs hover:border-primary"
            >
              ✕
            </button>
          </header>

          <div
            data-lenis-prevent
            className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm"
            aria-live="polite"
          >
            <Bubble role="assistant">{GREETING}</Bubble>
            {signedIn === false && (
              <div className="rounded-xl border border-primary/40 bg-primary/10 px-3 py-2.5 text-xs">
                <p className="mb-2">
                  Sign in to chat with our AI assistant, or request a call back below.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Link
                    to="/auth"
                    className="rounded-md bg-gradient-bronze px-3 py-1.5 font-semibold text-primary-foreground"
                  >
                    Sign in
                  </Link>
                  <button
                    type="button"
                    onClick={() => setLeadForm(true)}
                    className="rounded-md border border-primary/40 px-3 py-1.5 text-primary hover:bg-primary/10"
                  >
                    Request a call back
                  </button>
                </div>
              </div>
            )}
            {messages.length === 0 && signedIn !== false && (
              <div className="flex flex-wrap gap-2">
                {STARTERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void send(s)}
                    className="rounded-full border border-primary/40 px-3 py-1 text-xs text-primary hover:bg-primary/10"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            {messages.map((m, i) => (
              <Bubble key={i} role={m.role}>
                {m.content}
              </Bubble>
            ))}
            {busy && <Bubble role="assistant">…</Bubble>}
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}{" "}
                <a href={waLink()} target="_blank" rel="noopener noreferrer" className="underline">
                  WhatsApp us instead ↗
                </a>
              </p>
            )}

            {messages.length > 0 && !leadForm && !leadSent && (
              <button
                type="button"
                onClick={() => setLeadForm(true)}
                className="w-full rounded-lg border border-primary/40 px-3 py-2 text-xs text-primary hover:bg-primary/10"
              >
                Get a call back from our team
              </button>
            )}
            {leadForm && !leadSent && (
              <form
                className="relative grid gap-2 rounded-xl border border-border bg-background/40 p-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  try {
                    await saveLead({
                      data: {
                        name: String(f.get("name") ?? "").trim(),
                        phone: String(f.get("phone") ?? "").trim(),
                        projectType: "General enquiry",
                        details: lastQuestion.slice(0, 900),
                        source: "assistant",
                        website: String(f.get("website") ?? ""),
                      },
                    });
                    setLeadSent(true);
                    track("enquiry_submitted");
                  } catch {
                    setError("Couldn't save your details. Please WhatsApp us instead.");
                  }
                }}
              >
                <label className="sr-only" htmlFor="a-name">
                  Your name
                </label>
                <input
                  id="a-name"
                  name="name"
                  required
                  maxLength={100}
                  autoComplete="name"
                  placeholder="Your name"
                  className="field py-2 text-sm"
                />
                <label className="sr-only" htmlFor="a-phone">
                  Phone number
                </label>
                <input
                  id="a-phone"
                  name="phone"
                  required
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  pattern={PHONE_PATTERN}
                  placeholder="Phone number"
                  className="field py-2 text-sm"
                />
                <HoneypotField />
                <button
                  type="submit"
                  className="rounded-md bg-gradient-bronze px-3 py-2 text-sm font-semibold text-primary-foreground"
                >
                  Request a call back
                </button>
              </form>
            )}
            {leadSent && (
              <p
                role="status"
                className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs"
              >
                Thanks! Our team will call you shortly.
              </p>
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
            className="flex gap-2 border-t border-border p-3"
          >
            <label htmlFor="a-input" className="sr-only">
              Your question
            </label>
            <input
              id="a-input"
              ref={inputRef}
              value={input}
              maxLength={500}
              onChange={(e) => setInput(e.target.value)}
              disabled={signedIn === false}
              placeholder={
                signedIn === false ? "Sign in to ask a question…" : "Type your question…"
              }
              className="field flex-1 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={busy || !input.trim() || signedIn === false}
              className="rounded-md bg-gradient-bronze px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              Send
            </button>
          </form>
        </section>
      )}
    </>
  );
}

function Bubble({ role, children }: { role: ChatMessage["role"]; children: React.ReactNode }) {
  return (
    <p
      className={`max-w-[85%] whitespace-pre-line rounded-2xl px-3 py-2 ${
        role === "user"
          ? "ml-auto rounded-br-sm bg-gradient-bronze text-primary-foreground"
          : "rounded-bl-sm border border-border bg-background/60"
      }`}
    >
      {children}
    </p>
  );
}
