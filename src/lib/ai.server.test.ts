// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateText, geminiModels, probeGemini } from "@/lib/ai.server";

type Reply = { status: number; body: unknown };
const answer = (text: string): Reply => ({
  status: 200,
  body: { candidates: [{ content: { parts: [{ text }] } }] },
});
const failure = (status: number, message: string): Reply => ({
  status,
  body: { error: { message, code: status } },
});

function mockGoogle(replies: Record<string, Reply[]>) {
  const calls: { model: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const model = url.split("/models/")[1]!.split(":")[0]!;
      calls.push({ model, body: JSON.parse(String(init.body)) });
      const r = replies[model]?.shift() ?? failure(404, `models/${model} is not found`);
      return new Response(JSON.stringify(r.body), { status: r.status });
    }),
  );
  return calls;
}

const ask = () => generateText({ system: "Be brief.", prompt: "How long does a house take?" });

describe("free Google AI calls", () => {
  beforeEach(() => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubEnv("GEMINI_MODEL", "");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("uses the quick 3.5 Flash-Lite model first", async () => {
    const calls = mockGoogle({ "gemini-3.5-flash-lite": [answer("About 10 months.")] });
    expect(await ask()).toBe("About 10 months.");
    expect(calls.map((c) => c.model)).toEqual(["gemini-3.5-flash-lite"]);
  });

  it("moves to the next model when Google has retired one or its free quota is used", async () => {
    const calls = mockGoogle({
      "gemini-3.5-flash-lite": [failure(404, "no longer available")],
      "gemini-flash-lite-latest": [failure(429, "quota exceeded")],
      "gemini-3.5-flash": [failure(503, "The model is overloaded")],
      "gemini-flash-latest": [answer("About 10 months.")],
    });
    expect(await ask()).toBe("About 10 months.");
    expect(calls.map((c) => c.model)).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-flash-lite-latest",
      "gemini-3.5-flash",
      "gemini-flash-latest",
    ]);
  });

  it("tries the newer quick-reply settings when a model refuses one", async () => {
    const calls = mockGoogle({
      "gemini-3.5-flash-lite": [
        failure(400, "Request contains an invalid argument."),
        failure(400, "Request contains an invalid argument."),
        answer("About 10 months."),
      ],
    });
    expect(await ask()).toBe("About 10 months.");
    const tried = calls.map((c) => c.body["generationConfig"] as Record<string, unknown>);
    expect(tried[0]!["thinkingConfig"]).toEqual({ thinkingBudget: 0 });
    expect(tried[1]!["thinkingConfig"]).toEqual({ thinkingLevel: "minimal" });
    expect(tried[2]!["thinkingConfig"]).toBeUndefined();
    expect(tried[2]!["maxOutputTokens"]).toBe(1024 + 2048);
  });

  it("moves past a model closed to new users", async () => {
    const calls = mockGoogle({
      "gemini-3.5-flash-lite": [failure(400, "This model is no longer available to new users.")],
      "gemini-flash-lite-latest": [answer("About 10 months.")],
    });
    expect(await ask()).toBe("About 10 months.");
    expect(calls.map((c) => c.model)).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-flash-lite-latest",
    ]);
  });

  it("stops at once on a wrong key and says why", async () => {
    const calls = mockGoogle({
      "gemini-3.5-flash-lite": [failure(400, "API key not valid. Please pass a valid API key.")],
    });
    await expect(ask()).rejects.toThrow(/API key not valid/);
    expect(calls).toHaveLength(1);
  });

  it("says the free limit is reached when every model is out of quota", async () => {
    mockGoogle({
      "gemini-3.5-flash-lite": [failure(429, "quota exceeded")],
      "gemini-flash-lite-latest": [failure(429, "quota exceeded")],
      "gemini-3.5-flash": [failure(429, "quota exceeded")],
      "gemini-flash-latest": [failure(429, "quota exceeded")],
    });
    await expect(ask()).rejects.toThrow(/Free AI limit reached/);
  });

  it("skips a model that never replies and still answers in time", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init: RequestInit) => {
        if (url.includes("/gemini-3.5-flash-lite:"))
          return new Promise<Response>((_, reject) =>
            init.signal?.addEventListener("abort", () =>
              reject(new DOMException("The operation was aborted due to timeout", "TimeoutError")),
            ),
          );
        return Promise.resolve(new Response(JSON.stringify(answer("About 10 months.").body)));
      }),
    );
    const started = Date.now();
    expect(await ask()).toBe("About 10 months.");
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 15_000);

  it("the admin check reports every model with its time", async () => {
    mockGoogle({
      "gemini-3.5-flash-lite": [answer("hello")],
      "gemini-flash-lite-latest": [failure(404, "no longer available")],
    });
    const rows = await probeGemini();
    expect(rows.map((r) => r.model)).toEqual(geminiModels());
    expect(rows[0]).toMatchObject({ ok: true, detail: "hello" });
    expect(rows[1]).toMatchObject({ ok: false, detail: "no longer available" });
    expect(rows.every((r) => typeof r.ms === "number")).toBe(true);
  });

  it("puts the owner's chosen model first", () => {
    vi.stubEnv("GEMINI_MODEL", "gemini-3.8-flash");
    expect(geminiModels()[0]).toBe("gemini-3.8-flash");
    expect(geminiModels()).toContain("gemini-flash-lite-latest");
  });
});
