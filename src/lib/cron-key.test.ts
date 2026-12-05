import { describe, expect, it } from "vitest";
import { matchesCronKey } from "@/lib/cron-key";

const KEY = "k".repeat(20) + "A1b2C3d4E5f6G7h8";

describe("matchesCronKey", () => {
  it("accepts the right key", () => {
    expect(matchesCronKey(`Bearer ${KEY}`, KEY)).toBe(true);
    expect(matchesCronKey(`Bearer ${KEY}`, ` ${KEY}\n`)).toBe(true);
  });
  it("refuses wrong, missing or malformed keys", () => {
    expect(matchesCronKey(`Bearer ${KEY}x`, KEY)).toBe(false);
    expect(matchesCronKey(`Bearer ${KEY.slice(1)}`, KEY)).toBe(false);
    expect(matchesCronKey(KEY, KEY)).toBe(false);
    expect(matchesCronKey(null, KEY)).toBe(false);
    expect(matchesCronKey("Bearer ", KEY)).toBe(false);
  });
  it("is off when the key is unset or too short", () => {
    expect(matchesCronKey("Bearer short", "short")).toBe(false);
    expect(matchesCronKey("Bearer ", undefined)).toBe(false);
    expect(matchesCronKey("Bearer ", "")).toBe(false);
  });
});
