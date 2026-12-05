/**
 * All AI calls go to Google Gemini on its free tier, with the key in the `GEMINI_API_KEY`
 * secret (server only; never sent to the browser). Without the key, or once the free daily
 * limit is used up, calls throw and every feature falls back to its non-AI behaviour.
 * `GEMINI_MODEL` can override the model if Google retires the default.
 */
const DEFAULT_MODEL = "gemini-2.5-flash";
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

const model = () => process.env["GEMINI_MODEL"]?.trim() || DEFAULT_MODEL;

type GeminiPart = { text?: string; inline_data?: { mime_type: string; data: string } };
type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  error?: { message?: string; code?: number };
};

async function callGemini(body: Record<string, unknown>, timeoutMs: number): Promise<string> {
  const res = await fetch(`${API}/${model()}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": key(), "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = (await res.json().catch(() => ({}))) as GeminiResponse;
  if (!res.ok) {
    const why = json.error?.message ?? `HTTP ${res.status}`;
    throw new Error(res.status === 429 ? `Free AI limit reached: ${why}` : `Gemini: ${why}`);
  }
  const text = (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
  if (!text.trim()) throw new Error("Gemini returned no text");
  return text;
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
