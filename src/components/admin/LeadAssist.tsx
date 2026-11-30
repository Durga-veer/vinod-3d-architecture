import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { aiLeadAssist } from "@/lib/ai.functions";
import { waLink } from "@/lib/whatsapp";

const errText = (e: unknown) =>
  e instanceof Error && e.message.length < 160 ? e.message : "Something went wrong.";

/** On-demand AI summary + editable WhatsApp draft for one enquiry. Nothing is sent automatically. */
export function LeadAssist({ leadId, phone }: { leadId: string; phone: string }) {
  const assist = useServerFn(aiLeadAssist);
  const [state, setState] = useState<
    | { s: "idle" }
    | { s: "busy" }
    | { s: "error"; msg: string }
    | { s: "ready"; summary: string; nextStep: string; draft: string }
  >({ s: "idle" });

  async function run() {
    setState({ s: "busy" });
    try {
      const r = await assist({ data: { leadId } });
      setState({ s: "ready", summary: r.summary, nextStep: r.nextStep, draft: r.whatsapp });
    } catch (e) {
      setState({ s: "error", msg: errText(e) });
    }
  }

  if (state.s === "idle" || state.s === "busy" || state.s === "error")
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={run}
          disabled={state.s === "busy"}
          className="rounded-md border border-primary/50 px-3 py-1.5 text-xs text-primary hover:bg-primary/10 disabled:opacity-60"
        >
          {state.s === "busy" ? "Thinking…" : "✨ AI follow-up"}
        </button>
        {state.s === "error" && <span className="text-xs text-destructive">{state.msg}</span>}
      </span>
    );

  return (
    <div className="mt-3 w-full basis-full space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm">
      {state.summary && <p>{state.summary}</p>}
      {state.nextStep && (
        <p className="text-xs text-primary">
          <span className="font-semibold">Next step:</span> {state.nextStep}
        </p>
      )}
      <label className="grid gap-1 text-xs text-muted-foreground">
        WhatsApp draft (edit before sending)
        <textarea
          rows={3}
          maxLength={600}
          className="field text-sm"
          value={state.draft}
          onChange={(e) => setState({ ...state, draft: e.target.value })}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <a
          href={waLink(state.draft, phone)}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-md bg-gradient-bronze px-3 py-1.5 font-semibold text-primary-foreground"
        >
          Open in WhatsApp
        </a>
        <button
          type="button"
          onClick={run}
          className="rounded-md border border-border px-3 py-1.5 hover:border-primary"
        >
          Try again
        </button>
        <button
          type="button"
          onClick={() => setState({ s: "idle" })}
          className="text-muted-foreground hover:text-foreground"
        >
          Close
        </button>
        <span className="ml-auto text-[11px] text-muted-foreground">
          AI draft: check before sending.
        </span>
      </div>
    </div>
  );
}
