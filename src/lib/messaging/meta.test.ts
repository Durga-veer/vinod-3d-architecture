import { describe, expect, it } from "vitest";
import {
  inServiceWindow,
  linkUsable,
  newToken,
  parseWebhook,
  templateBody,
  verifySignature,
} from "@/lib/messaging/meta";

describe("templateBody", () => {
  it("normalises the number and cleans params", () => {
    const b = templateBody("98765 43210", "lead_welcome", "en", ["Ravi\nKumar", ""]);
    expect(b.to).toBe("919876543210");
    expect(b.template.components[0]!.parameters.map((p) => p.text)).toEqual(["Ravi Kumar", "-"]);
  });
});

describe("parseWebhook", () => {
  const body = {
    entry: [
      {
        changes: [
          {
            value: {
              contacts: [{ wa_id: "919000000001", profile: { name: "Ravi" } }],
              messages: [
                {
                  id: "m1",
                  from: "919000000001",
                  timestamp: "1764900000",
                  type: "text",
                  text: { body: "Hi" },
                },
                {
                  id: "m2",
                  from: "919000000001",
                  timestamp: "1764900001",
                  type: "audio",
                  audio: { id: "media9" },
                },
                {
                  id: "m3",
                  from: "919000000001",
                  timestamp: "1764900002",
                  type: "interactive",
                  interactive: { button_reply: { title: "Yes" } },
                },
              ],
              statuses: [
                { id: "s1", status: "read" },
                { id: "s2", status: "failed", errors: [{ title: "Number not on WhatsApp" }] },
                { id: "s3", status: "weird" },
              ],
            },
          },
        ],
      },
    ],
  };
  it("reads messages with names, kinds, text and media", () => {
    const { messages } = parseWebhook(body);
    expect(messages.map((m) => [m.id, m.kind, m.text, m.mediaId, m.name])).toEqual([
      ["m1", "text", "Hi", null, "Ravi"],
      ["m2", "audio", null, "media9", "Ravi"],
      ["m3", "button", "Yes", null, "Ravi"],
    ]);
    expect(messages[0]!.timestamp.toISOString()).toBe("2025-12-05T02:00:00.000Z");
  });
  it("reads delivery statuses and ignores unknown ones", () => {
    expect(parseWebhook(body).statuses).toEqual([
      { id: "s1", status: "read", error: null },
      { id: "s2", status: "failed", error: "Number not on WhatsApp" },
    ]);
  });
  it("survives junk", () => {
    expect(parseWebhook(null)).toEqual({ messages: [], statuses: [] });
    expect(parseWebhook({ entry: "x" })).toEqual({ messages: [], statuses: [] });
  });
});

describe("verifySignature", () => {
  // HMAC-SHA256("secret", '{"a":1}')
  const sig = "sha256=b2ad1e6ee7c06b9bd25e6f2a27bdb8a3ac1fd5a29dcca2fcf2b2ff40d71ec1bf";
  it("accepts the right signature and rejects others", async () => {
    const real = await (async () => {
      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode("secret"),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );
      const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode('{"a":1}'));
      return (
        "sha256=" + [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("")
      );
    })();
    expect(await verifySignature('{"a":1}', real, "secret")).toBe(true);
    expect(await verifySignature('{"a":2}', real, "secret")).toBe(false);
    expect(await verifySignature('{"a":1}', sig.replace(/.$/, "0"), "other")).toBe(false);
    expect(await verifySignature('{"a":1}', null, "secret")).toBe(false);
    expect(await verifySignature('{"a":1}', real, "")).toBe(false);
  });
});

describe("tokens and windows", () => {
  it("makes long, URL-safe, unique tokens", () => {
    const a = newToken(),
      b = newToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(a).not.toBe(b);
  });
  it("expires links only after their expiry", () => {
    const now = new Date("2026-12-05T00:00:00Z");
    expect(linkUsable({ expires_at: null }, now)).toBe(true);
    expect(linkUsable({ expires_at: "2026-12-06T00:00:00Z" }, now)).toBe(true);
    expect(linkUsable({ expires_at: "2026-12-04T00:00:00Z" }, now)).toBe(false);
  });
  it("allows free replies only within 24 hours", () => {
    const now = new Date("2026-12-05T12:00:00Z");
    expect(inServiceWindow("2026-12-05T00:00:00Z", now)).toBe(true);
    expect(inServiceWindow("2026-12-04T11:00:00Z", now)).toBe(false);
    expect(inServiceWindow(null, now)).toBe(false);
  });
});
