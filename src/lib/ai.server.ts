/**
 * All AI calls go to Google Gemini on its free tier, with the key in the `GEMINI_API_KEY`
 * secret (server only; never sent to the browser). Without the key, or once the free daily
 * limit is used up, calls throw and every feature falls back to its non-AI behaviour.
 * Google retires models often, so calls go to the "latest Flash" alias and fall back to the
 * next model when one is gone or has no free quota. `GEMINI_MODEL` can put a model first.
 */
// Lite first: quickest, and plenty for short replies and captions.
const FALLBACK_MODELS = [
  "gemini-flash-lite-latest",
  "gemini-flash-latest",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
];
const DEFAULT_MAX_TOKENS = 1024;
const API = "https://generativelanguage.googleapis.com/v1beta/models";

type GenerateTextInput = {
  system: string;
  prompt: string;
  maxTokens?: number;
};

export const aiConfigured = () => !!process.env["GEMINI_API_KEY"]?.trim();

function key() {
  const k = process.env["GEMINI_API_KEY"]?.trim();
  if (!k) throw new Error("GEMINI_API_KEY is not set");
  return k;
}

export function geminiModels(): string[] {
  const own = process.env["GEMINI_MODEL"]?.trim();
  return [...new Set([...(own ? [own] : []), ...FALLBACK_MODELS])];
}

type GeminiPart = { text?: string; inline_data?: { mime_type: string; data: string } };
type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  error?: { message?: string; code?: number };
};

type GenerationConfig = ReturnType<typeof config>;
type GeminiBody = Record<string, unknown> & { generationConfig: GenerationConfig };

async function post(model: string, body: GeminiBody, timeoutMs: number) {
  const res = await fetch(`${API}/${model}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": key(), "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = (await res.json().catch(() => ({}))) as GeminiResponse;
  return { status: res.status, ok: res.ok, json };
}

type Attempt = { ok: true; text: string } | { ok: false; status: number; why: string };

async function attempt(model: string, body: GeminiBody, timeoutMs: number): Promise<Attempt> {
  try {
    let r = await post(model, body, timeoutMs);
    // Some newer models refuse a zero thinking budget: let them think, with room to answer.
    if (r.status === 400 && /thinking/i.test(r.json.error?.message ?? "")) {
      const { thinkingConfig: _drop, ...rest } = body.generationConfig;
      const generationConfig = {
        ...rest,
        maxOutputTokens: rest.maxOutputTokens + 2048,
      } as GenerationConfig;
      r = await post(model, { ...body, generationConfig }, timeoutMs);
    }
    if (!r.ok)
      return { ok: false, status: r.status, why: r.json.error?.message ?? `HTTP ${r.status}` };
    const text = (r.json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
    return text.trim() ? { ok: true, text } : { ok: false, status: 200, why: "no text" };
  } catch (e) {
    const timedOut = e instanceof Error && /abort|timeout/i.test(`${e.name} ${e.message}`);
    return {
      ok: false,
      status: 0,
      why: timedOut ? `no reply within ${Math.round(timeoutMs / 1000)}s` : String(e),
    };
  }
}

/** A model worth skipping: retired, out of free quota, unreachable or too slow. */
const tryNext = (a: Exclude<Attempt, { ok: true }>) =>
  a.status === 0 ||
  a.status === 200 ||
  a.status === 404 ||
  a.status === 429 ||
  a.status >= 500 ||
  (a.status === 400 && /not (found|supported)|unsupported|is not available/i.test(a.why));

/** Tries each model in turn within the time allowed, sharing the time between them. */
async function callGemini(body: GeminiBody, timeoutMs: number): Promise<string> {
  const models = geminiModels();
  const deadline = Date.now() + timeoutMs;
  const share = Math.max(5_000, Math.floor(timeoutMs / models.length));
  const problems: string[] = [];
  for (const model of models) {
    const left = deadline - Date.now();
    if (left < 2_000) break;
    const a = await attempt(model, body, Math.min(share, left));
    if (a.ok) return a.text;
    problems.push(`${model}: ${a.why}`);
    if (!tryNext(a)) break; // a bad key or a bad request won't get better with another model
  }
  const all = problems.join(" | ") || "no time left";
  throw new Error(
    /HTTP 429|quota|rate/i.test(all) ? `Free AI limit reached: ${all}` : `Gemini: ${all}`,
  );
}

/** Admin check: one tiny question to every model at once, with how long each took. */
export async function probeGemini() {
  const body: GeminiBody = {
    contents: [{ role: "user", parts: [{ text: "Reply with the single word: hello" }] }],
    generationConfig: config(32),
  };
  return Promise.all(
    geminiModels().map(async (model) => {
      const started = Date.now();
      const a = await attempt(model, body, 15_000);
      const ms = Date.now() - started;
      return a.ok
        ? { model, ok: true, ms, detail: a.text.trim().slice(0, 40) }
        : { model, ok: false, ms, detail: a.why.slice(0, 200) };
    }),
  );
}

function config(maxTokens: number) {
  return {
    maxOutputTokens: maxTokens,
    temperature: 0.4,
    // short, direct answers: no hidden "thinking" eating the output budget
    thinkingConfig: { thinkingBudget: 0 },
  };
}

export async function generateText({
  system,
  prompt,
  maxTokens = DEFAULT_MAX_TOKENS,
}: GenerateTextInput): Promise<string> {
  return callGemini(
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: config(maxTokens),
    },
    22_000, // inside the 25s limit in ai-run.server.ts, so the fallbacks get their turn
  );
}

export async function generateJson<T>({
  system,
  prompt,
  maxTokens,
}: GenerateTextInput): Promise<T> {
  const text = await generateText({
    system: `${system}\n\nReturn only valid JSON. Do not use Markdown fences or add commentary.`,
    prompt,
    ...(maxTokens === undefined ? {} : { maxTokens }),
  });

  return JSON.parse(text) as T;
}

function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < view.length; i += 0x8000)
    bin += String.fromCharCode(...view.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Voice note to English text. Gemini understands Telugu and Hindi speech. */
export async function transcribeAudio(bytes: ArrayBuffer, mime: string): Promise<string> {
  const parts: GeminiPart[] = [
    {
      inline_data: { mime_type: mime.split(";")[0]?.trim() || "audio/ogg", data: toBase64(bytes) },
    },
    {
      text: "Transcribe this voice note from a construction site supervisor. If it is not in English, translate it into plain English. Return only the text, no commentary.",
    },
  ];
  return (
    await callGemini(
      { contents: [{ role: "user", parts }], generationConfig: config(2048) },
      45_000,
    )
  ).trim();
}
