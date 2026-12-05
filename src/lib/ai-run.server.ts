/**
 * The one place AI calls happen (server only). Adds what every feature needs:
 * rate limits, a timeout, usage logging to `ai_requests`, and tolerant JSON parsing.
 * Load from server-function handlers with `await import("@/lib/ai-run.server")`.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { generateText } from "@/lib/ai.server";
import { extractJson } from "@/lib/ai-prompts";

export type AiFeature =
  | "lead_assist"
  | "quote_wording"
  | "diary_polish"
  | "site_assistant"
  | "inbound_reply"
  | "progress_summary"
  | "voice_diary"
  | "social_post";

const TIMEOUT_MS = 25_000;

/** Per-actor ceilings; the site assistant also has a global hourly cap as a cost guard. */
const LIMITS: Record<AiFeature, { perActor: number; windowMin: number }> = {
  lead_assist: { perActor: 60, windowMin: 60 },
  quote_wording: { perActor: 60, windowMin: 60 },
  diary_polish: { perActor: 60, windowMin: 60 },
  site_assistant: { perActor: 15, windowMin: 10 },
  // automation (actor "system:whatsapp" / "system:progress"): generous, but a runaway loop stops
  inbound_reply: { perActor: 300, windowMin: 60 },
  progress_summary: { perActor: 200, windowMin: 60 },
  voice_diary: { perActor: 300, windowMin: 60 },
  social_post: { perActor: 60, windowMin: 60 },
};
const SITE_ASSISTANT_GLOBAL_PER_HOUR = 400;

export class AiLimitError extends Error {}

type Actor = { userId: string } | { clientKey: string };

async function countSince(feature: AiFeature, minutes: number, actor?: Actor) {
  let q = supabaseAdmin
    .from("ai_requests")
    .select("id", { count: "exact", head: true })
    .eq("feature", feature)
    .gte("created_at", new Date(Date.now() - minutes * 60_000).toISOString());
  if (actor)
    q = "userId" in actor ? q.eq("user_id", actor.userId) : q.eq("client_key", actor.clientKey);
  const { count, error } = await q;
  if (error) throw error;
  return count ?? 0;
}

async function log(
  feature: AiFeature,
  actor: Actor,
  ok: boolean,
  inChars: number,
  outChars: number,
) {
  const { error } = await supabaseAdmin.from("ai_requests").insert({
    feature,
    ok,
    input_chars: inChars,
    output_chars: outChars,
    ...("userId" in actor ? { user_id: actor.userId } : { client_key: actor.clientKey }),
  });
  if (error) console.error("[ai] usage log failed:", error.message);
}

export async function runAi(opts: {
  feature: AiFeature;
  actor: Actor;
  system: string;
  prompt: string;
  maxTokens?: number;
}): Promise<string> {
  const { feature, actor } = opts;
  const limit = LIMITS[feature];

  // rate limits. For the public assistant, fail closed if we can't check them.
  try {
    if ((await countSince(feature, limit.windowMin, actor)) >= limit.perActor)
      throw new AiLimitError("rate");
    if (
      feature === "site_assistant" &&
      (await countSince(feature, 60)) >= SITE_ASSISTANT_GLOBAL_PER_HOUR
    )
      throw new AiLimitError("global");
  } catch (e) {
    if (e instanceof AiLimitError) throw e;
    console.error("[ai] rate-limit check failed:", e instanceof Error ? e.message : e);
    if (feature === "site_assistant") throw new AiLimitError("unavailable");
  }

  const inChars = opts.system.length + opts.prompt.length;
  try {
    const text = await Promise.race([
      generateText({
        system: opts.system,
        prompt: opts.prompt,
        ...(opts.maxTokens === undefined ? {} : { maxTokens: opts.maxTokens }),
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("AI request timed out")), TIMEOUT_MS),
      ),
    ]);
    await log(feature, actor, true, inChars, text.length);
    return text.trim();
  } catch (e) {
    await log(feature, actor, false, inChars, 0);
    console.error(`[ai] ${feature} failed:`, e instanceof Error ? e.message : e);
    throw new Error("The AI assistant is unavailable right now. Please try again shortly.");
  }
}

export async function runAiJson<T>(opts: Parameters<typeof runAi>[0]): Promise<T> {
  const text = await runAi({
    ...opts,
    system: `${opts.system}\n\nReturn only valid JSON. No Markdown fences, no commentary.`,
  });
  return extractJson<T>(text);
}

/** Anonymous visitor id for rate limiting: a salted hash of their IP, never the IP itself. */
export async function visitorKey(ip: string | null) {
  const salt = process.env["SUPABASE_URL"] ?? "vinod-constructions";
  const bytes = new TextEncoder().encode(`${salt}|${ip ?? "unknown"}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest).slice(0, 16), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * Voice note to text (Telugu, Hindi or English) on the Lovable gateway. Logged and
 * rate-limited under `voice_diary`, like the diary write-up that follows it.
 */
export async function transcribe(bytes: ArrayBuffer, mime: string, actor: Actor): Promise<string> {
  const limit = LIMITS.voice_diary;
  if ((await countSince("voice_diary", limit.windowMin, actor)) >= limit.perActor)
    throw new AiLimitError("rate");
  try {
    const { transcribeAudio } = await import("@lovable.dev/ai-gateway");
    const res = await Promise.race([
      transcribeAudio({
        model: "google/gemini-3.5-transcribe",
        file: new Blob([bytes], { type: mime }),
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Transcription timed out")), 60_000),
      ),
    ]);
    const text = (typeof res === "string" ? res : res.text).trim();
    await log("voice_diary", actor, true, bytes.byteLength, text.length);
    return text;
  } catch (e) {
    await log("voice_diary", actor, false, bytes.byteLength, 0);
    console.error("[ai] transcription failed:", e instanceof Error ? e.message : e);
    throw new Error("Couldn't transcribe the voice note.");
  }
}
