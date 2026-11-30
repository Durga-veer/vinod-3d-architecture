import { streamMessage } from "@lovable.dev/ai-gateway";

const MODEL = "anthropic/claude-haiku-5-5";
const DEFAULT_MAX_TOKENS = 1024;

type GenerateTextInput = {
  system: string;
  prompt: string;
  maxTokens?: number;
};

export async function generateText({
  system,
  prompt,
  maxTokens = DEFAULT_MAX_TOKENS,
}: GenerateTextInput): Promise<string> {
  const stream = await streamMessage({
    model: MODEL,
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content: prompt }],
  });

  let text = "";
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
      text += event.delta.text;
    }
  }

  return text;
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
