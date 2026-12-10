import { afterEach, describe, expect, it, vi } from "vitest";
import { cached, forget, forgetSiteData } from "@/lib/cache";

afterEach(() => {
  forget();
  vi.useRealTimers();
});

describe("cached", () => {
  it("reads once and reuses the value until it expires", async () => {
    vi.useFakeTimers();
    const load = vi.fn(async () => "v");
    expect(await cached("k", 1000, load)).toBe("v");
    expect(await cached("k", 1000, load)).toBe("v");
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1001);
    await cached("k", 1000, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("shares one read between callers that arrive together", async () => {
    const load = vi.fn(async () => 1);
    await Promise.all([cached("k", 1000, load), cached("k", 1000, load)]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("does not keep a failed read", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce("ok");
    await expect(cached("k", 1000, load)).rejects.toThrow("down");
    expect(await cached("k", 1000, load)).toBe("ok");
  });

  it("an admin save clears site data but nothing else", async () => {
    const site = vi.fn(async () => "s");
    const other = vi.fn(async () => "o");
    await cached("site:public", 60_000, site);
    await cached("other", 60_000, other);
    forgetSiteData();
    await cached("site:public", 60_000, site);
    await cached("other", 60_000, other);
    expect(site).toHaveBeenCalledTimes(2);
    expect(other).toHaveBeenCalledTimes(1);
  });
});
