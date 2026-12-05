import { describe, expect, it } from "vitest";
import {
  entryBody,
  findStaff,
  officeAlert,
  parseStaff,
  stripOfficeNotes,
  joinsRecentEntry,
  normalizeDiary,
  normalizePost,
  pickSite,
  shareText,
  staffAck,
  type StaffSite,
} from "@/lib/site-staff";

const STAGES = ["Site marking", "Foundation", "Brickwork", "Structure", "Finishing"] as const;
const SITES = ["Reddy Villa, Kompally", "Rao Duplex, Gachibowli"];

describe("normalizeDiary", () => {
  it("keeps valid fields", () => {
    const d = normalizeDiary(
      {
        site: "Rao Duplex, Gachibowli",
        stage: "Brickwork",
        work_done: "First floor walls done.",
        client_update: "Your first-floor walls are up.",
        labour_count: 12,
        materials_needed: "40 bags cement",
        issues: null,
      },
      "raw",
      STAGES,
      SITES,
    );
    expect(d).toEqual({
      site: "Rao Duplex, Gachibowli",
      stage: "Brickwork",
      workDone: "First floor walls done.",
      clientUpdate: "Your first-floor walls are up.",
      labourCount: 12,
      materialsNeeded: "40 bags cement",
      issues: null,
    });
  });

  it("drops unknown sites and stages, bad numbers and 'none' strings", () => {
    const d = normalizeDiary(
      {
        site: "Somewhere",
        stage: "Roofing",
        work_done: "x",
        labour_count: -3,
        materials_needed: "none",
      },
      "raw",
      STAGES,
      SITES,
    );
    expect(d.site).toBeNull();
    expect(d.stage).toBeNull();
    expect(d.labourCount).toBeNull();
    expect(d.materialsNeeded).toBeNull();
  });

  it("falls back to the raw note when the AI returns junk", () => {
    const d = normalizeDiary("oops", "slab shuttering started", STAGES, SITES);
    expect(d.workDone).toBe("slab shuttering started");
    expect(d.clientUpdate).toBe("slab shuttering started");
  });

  it("accepts a numeric string for labour", () => {
    expect(
      normalizeDiary({ work_done: "x", labour_count: "8" }, "", STAGES, SITES).labourCount,
    ).toBe(8);
  });
});

describe("pickSite", () => {
  const a: StaffSite = {
    id: "a",
    title: "Reddy Villa",
    location: "Kompally",
    lastUpdateAt: "2026-12-01T10:00:00Z",
  };
  const b: StaffSite = {
    id: "b",
    title: "Rao Duplex",
    location: "Gachibowli",
    lastUpdateAt: "2026-12-04T10:00:00Z",
  };

  it("returns null with no sites and the only site with one", () => {
    expect(pickSite([], null, "")).toBeNull();
    expect(pickSite([a], null, "anything")?.id).toBe("a");
  });
  it("prefers the site the AI named", () => {
    expect(pickSite([a, b], "Reddy Villa", "")?.id).toBe("a");
  });
  it("matches words from the note", () => {
    expect(pickSite([a, b], null, "kompally site lo slab ayindi")?.id).toBe("a");
  });
  it("falls back to the most recently updated site", () => {
    expect(pickSite([a, b], null, "work done today")?.id).toBe("b");
  });
});

describe("joinsRecentEntry", () => {
  const now = new Date("2026-12-05T10:30:00Z");
  it("groups photos within 30 minutes", () => {
    expect(joinsRecentEntry("2026-12-05T10:05:00Z", now)).toBe(true);
    expect(joinsRecentEntry("2026-12-05T09:55:00Z", now)).toBe(false);
    expect(joinsRecentEntry(null, now)).toBe(false);
  });
});

describe("entry text and staffAck", () => {
  const d = normalizeDiary(
    {
      work_done: "Columns cast.",
      client_update: "Your columns are cast.",
      labour_count: 9,
      materials_needed: "2 tons steel",
      issues: "Water tanker late",
    },
    "",
    STAGES,
    SITES,
  );
  it("keeps office notes in a hidden entry and cuts them when shown", () => {
    const body = entryBody(d, "Ramesh", false);
    expect(body).toContain("Labour on site: 9");
    expect(body).toContain("Materials needed: 2 tons steel");
    expect(body).toContain("Ramesh");
    expect(stripOfficeNotes(body)).toBe("Your columns are cast.");
  });
  it("publishes only the client line when auto-publishing", () => {
    expect(entryBody(d, "Ramesh", true)).toBe("Your columns are cast.");
  });
  it("alerts the office about materials and problems", () => {
    expect(officeAlert(d)).toBe("Needs: 2 tons steel. Issue: Water tanker late");
    expect(officeAlert(normalizeDiary({ work_done: "ok" }, "", STAGES, SITES))).toBeNull();
  });
  it("confirms back to the supervisor", () => {
    const ack = staffAck(d, "Reddy Villa", 3);
    expect(ack).toContain("Reddy Villa");
    expect(ack).toContain("3 photos");
    expect(ack).toContain("2 tons steel");
    expect(staffAck(null, null, 0)).toMatch(/not assigned/);
  });
});

describe("staff list", () => {
  const P = "11111111-1111-4111-8111-111111111111";
  it("parses valid entries and drops bad ones", () => {
    const staff = parseStaff({
      lead_welcome: { enabled: true },
      site_diary: {
        enabled: true,
        staff: [
          {
            name: " Ramesh ",
            phone: "+91 98765 43210",
            projectIds: [P, P, "nope"],
            autoPublish: true,
          },
          { name: "", phone: "9876543210" },
          { name: "Short", phone: "123" },
          "junk",
        ],
      },
    });
    expect(staff).toEqual([
      { name: "Ramesh", phone: "919876543210", projectIds: [P], autoPublish: true },
    ]);
    expect(parseStaff(null)).toEqual([]);
  });
  it("matches a sender by the last 10 digits", () => {
    const staff = parseStaff({ site_diary: { staff: [{ name: "R", phone: "9876543210" }] } });
    expect(findStaff(staff, "919876543210")?.name).toBe("R");
    expect(findStaff(staff, "919999999999")).toBeNull();
  });
});

describe("normalizePost", () => {
  it("removes phone numbers and prices and cleans hashtags", () => {
    const p = normalizePost({
      caption_en: "Slab done at our Kompally site! Call +91 98765 43210. Only ₹2,000 per sqft",
      caption_te: "స్లాబ్ పూర్తయింది",
      hashtags: "#Hyderabad #Hyderabad #Construction nottag #స్లాబ్",
      google_post: "Slab completed.",
    });
    expect(p?.captionEn).not.toMatch(/98765|₹|2,000/);
    expect(p?.hashtags).toBe("#Hyderabad #Construction #స్లాబ్");
    expect(p?.captionTe).toBe("స్లాబ్ పూర్తయింది");
  });
  it("returns null without an English caption", () => {
    expect(normalizePost({ caption_te: "x" })).toBeNull();
  });
  it("builds share text", () => {
    expect(shareText({ caption_en: "Hello", hashtags: "#a #b" })).toBe("Hello\n\n#a #b");
    expect(shareText({ caption_en: "Hello", hashtags: null }, "నమస్తే")).toBe("నమస్తే");
  });
});
