/**
 * All AI calls go to Google Gemini on its free tier, with the key in the `GEMINI_API_KEY`
 * secret (server only; never sent to the browser). Without the key, or once the free daily
 * limit is used up, calls throw and every feature falls back to its non-AI behaviour.
 * Google retires models often, so calls go to the "latest Flash" alias and fall back to the
 * next model when one is gone or has no free quota. `GEMINI_MODEL` can put a model first.
 */
const FALLBACK_MODELS = ["gemini-flash-latest", "gemini-flash-lite-latest", "gemini-2.5-flash"];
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

/** Tries each model in turn: a retired model (404) or one without free quota (429) moves on. */
async function callGemini(body: GeminiBody, timeoutMs: number): Promise<string> {
  const problems: string[] = [];
  for (const model of geminiModels()) {
    let r = await post(model, body, timeoutMs);
    // Some newer models refuse a zero thinking budget: let them think, with room to answer.
    if (r.status === 400 && /thinking/i.test(r.json.error?.message ?? "")) {
      const { thinkingConfig: _drop, ...rest } = body.generationConfig;
      r = await post(
        model,
        {
          ...body,
          generationConfig: {
            ...rest,
            maxOutputTokens: rest.maxOutputTokens + 2048,
          } as GenerationConfig,
        },
        timeoutMs,
      );
    }
    const why = r.json.error?.message ?? `HTTP ${r.status}`;
    if (r.ok) {
      const text = (r.json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
      if (text.trim()) return text;
      problems.push(`${model}: no text`);
      continue;
    }
    problems.push(`${model}: ${why}`);
    if (r.status === 404 || r.status === 429) continue;
    if (r.status === 400 && /not (found|supported)|unsupported|is not available/i.test(why))
      continue;
    break; // a bad key or a bad request won't get better with another model
  }
  const all = problems.join(" | ");
  throw new Error(
    /HTTP 429|quota|rate/i.test(all) ? `Free AI limit reached: ${all}` : `Gemini: ${all}`,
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
    25_000,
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
