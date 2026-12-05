import { describe, expect, it } from "vitest";
import { HEARTBEAT_EVERY_MS, heartbeatDue } from "@/lib/heartbeat";

describe("heartbeatDue", () => {
  const now = 1_800_000_000_000;
  it("is due with no earlier heartbeat or a broken value", () => {
    expect(heartbeatDue(null, now)).toBe(true);
    expect(heartbeatDue(undefined, now)).toBe(true);
    expect(heartbeatDue("garbage", now)).toBe(true);
    expect(heartbeatDue(now + 60_000, now)).toBe(true); // clock moved back
  });
  it("waits 10 minutes between heartbeats", () => {
    expect(heartbeatDue(now - 60_000, now)).toBe(false);
    expect(heartbeatDue(String(now - HEARTBEAT_EVERY_MS + 1), now)).toBe(false);
    expect(heartbeatDue(now - HEARTBEAT_EVERY_MS, now)).toBe(true);
  });
});
