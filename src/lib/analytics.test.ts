import { describe, expect, it } from "vitest";
import {
  channelFor,
  cleanPath,
  deviceFor,
  leadSource,
  parseUtm,
  pct,
  referrerHost,
} from "./analytics";

describe("analytics helpers", () => {
  it("classifies devices by viewport width", () => {
    expect(deviceFor(375)).toBe("mobile");
    expect(deviceFor(820)).toBe("tablet");
    expect(deviceFor(1440)).toBe("desktop");
  });

  it("keeps only the referring host and ignores our own site", () => {
    expect(referrerHost("https://www.google.com/search?q=builders+hyderabad", "vinod.in")).toBe(
      "google.com",
    );
    expect(referrerHost("https://www.vinod.in/projects", "vinod.in")).toBeNull();
    expect(referrerHost("", "vinod.in")).toBeNull();
    expect(referrerHost("not a url", "vinod.in")).toBeNull();
  });

  it("parses and cleans utm tags", () => {
    expect(
      parseUtm("?utm_source=Instagram&utm_medium=paid social&utm_campaign=Diwali<script>"),
    ).toEqual({ source: "instagram", medium: "paidsocial", campaign: "diwaliscript" });
    expect(parseUtm("")).toEqual({ source: null, medium: null, campaign: null });
  });

  it("groups traffic into channels", () => {
    expect(channelFor({ utm_source: null, referrer_host: null })).toBe("Direct");
    expect(channelFor({ utm_source: null, referrer_host: "google.co.in" })).toBe("Search");
    expect(channelFor({ utm_source: "instagram", referrer_host: "google.com" })).toBe("Social");
    expect(channelFor({ utm_source: null, referrer_host: "wa.me" })).toBe("WhatsApp");
    expect(channelFor({ utm_source: null, referrer_host: "justdial.com" })).toBe("Other sites");
  });

  it("reads the lead source tag", () => {
    expect(leadSource("[Estimator] 3,000 sq ft")).toBe("Estimator");
    expect(leadSource("[Assistant] How much?")).toBe("Assistant");
    expect(leadSource("Plot in Kokapet")).toBe("Contact form");
    expect(leadSource(null)).toBe("Contact form");
  });

  it("strips ids and queries from paths", () => {
    expect(cleanPath("/admin/quotes/0b8c7f3e-1a2b-4c3d-9e8f-001122334455")).toBe(
      "/admin/quotes/:id",
    );
    expect(cleanPath("/?utm_source=x")).toBe("/");
    expect(cleanPath("")).toBe("/");
  });

  it("computes safe percentages", () => {
    expect(pct(1, 4)).toBe(25);
    expect(pct(3, 0)).toBe(0);
  });
});
