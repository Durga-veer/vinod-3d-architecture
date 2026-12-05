import { describe, expect, it } from "vitest";
import {
  AUTOMATIONS,
  inQuietHours,
  isEnabled,
  isOptOut,
  needsOwner,
  nextSendTime,
  planAutomations,
  type AutomationSettings,
  type PlannerInput,
} from "@/lib/automations";
import { TEMPLATES, paramCount, renderTemplate, type TemplateName } from "@/lib/message-templates";

/** 2026-12-05 11:00 India time is 05:30 UTC (a Saturday). */
const NOW = new Date("2026-12-05T05:30:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const dayIso = (offset: number) =>
  new Date(Date.parse("2026-12-05T00:00:00Z") + offset * 86_400_000).toISOString().slice(0, 10);

const SETTINGS: AutomationSettings = {
  master_enabled: true,
  automations: {},
  quiet_start: "21:00",
  quiet_end: "08:00",
  owner_phone: null,
};

function input(over: Partial<PlannerInput> = {}): PlannerInput {
  return {
    now: NOW,
    settings: SETTINGS,
    siteUrl: "https://example.test/",
    googleReviewUrl: "https://g.page/r/review",
    leads: [],
    quotes: [],
    payments: [],
    projects: [],
    summary: {
      newLeads: 2,
      hotLeads: 1,
      quotesViewed: 0,
      paymentsDue: 1,
      sitesBehind: 0,
      chatsWaiting: 3,
    },
    ...over,
  };
}
const lead = (o: Partial<PlannerInput["leads"][number]> = {}) => ({
  id: "L1",
  name: "Ravi Kumar",
  phone: "9000000001",
  project_type: "Villa",
  status: "new",
  created_at: daysAgo(0),
  opted_out: false,
  replied: false,
  ...o,
});
const keys = (i: PlannerInput) => planAutomations(i).messages.map((m) => m.dedupeKey);

describe("switches", () => {
  it("sends nothing while the master switch is off", () => {
    const plan = planAutomations(
      input({ settings: { ...SETTINGS, master_enabled: false }, leads: [lead()] }),
    );
    expect(plan.messages).toEqual([]);
  });
  it("respects a single automation switched off", () => {
    const s = { ...SETTINGS, automations: { lead_welcome: { enabled: false } } };
    expect(isEnabled(s, "lead_welcome")).toBe(false);
    expect(isEnabled(s, "lead_followup")).toBe(true);
    expect(keys(input({ settings: s, leads: [lead()] }))).not.toContain("lead_welcome:L1");
  });
  it("lists every automation once", () => {
    const ks = AUTOMATIONS.map((a) => a.key);
    expect(new Set(ks).size).toBe(ks.length);
  });
});

describe("quiet hours (India time)", () => {
  it("knows 22:00 and 07:00 are quiet, 11:00 is not", () => {
    expect(inQuietHours(new Date("2026-12-05T16:30:00Z"), "21:00", "08:00")).toBe(true); // 22:00
    expect(inQuietHours(new Date("2026-12-05T01:30:00Z"), "21:00", "08:00")).toBe(true); // 07:00
    expect(inQuietHours(NOW, "21:00", "08:00")).toBe(false);
  });
  it("holds a 22:00 message until 08:00 the next morning", () => {
    const t = nextSendTime(new Date("2026-12-05T16:30:00Z"), "21:00", "08:00");
    expect(t.toISOString()).toBe("2026-12-06T02:30:00.000Z");
  });
  it("holds a 06:00 message until 08:00 the same morning", () => {
    const t = nextSendTime(new Date("2026-12-05T00:30:00Z"), "21:00", "08:00");
    expect(t.toISOString()).toBe("2026-12-05T02:30:00.000Z");
  });
  it("sends at once in the day", () => {
    expect(nextSendTime(NOW, "21:00", "08:00")).toBe(NOW);
  });
});

describe("leads", () => {
  it("welcomes a new lead with first name and project type", () => {
    const m = planAutomations(input({ leads: [lead()] })).messages[0]!;
    expect(m.template).toBe("lead_welcome");
    expect(m.params).toEqual(["Ravi", "villa"]);
    expect(m.dedupeKey).toBe("lead_welcome:L1");
  });
  it("sends no welcome to WhatsApp chats or to leads that already got an estimate", () => {
    expect(keys(input({ leads: [lead({ source: "whatsapp" })] }))).not.toContain("lead_welcome:L1");
    expect(keys(input({ leads: [lead({ status: "quoted" })] }))).not.toContain("lead_welcome:L1");
  });
  it("never messages a lead who opted out", () => {
    expect(keys(input({ leads: [lead({ opted_out: true, created_at: daysAgo(3) })] }))).toEqual([]);
  });
  it("follows up on day 1, 3 and 7, sending only the latest step due", () => {
    expect(keys(input({ leads: [lead({ created_at: daysAgo(1) })] }))).toContain(
      "lead_followup:L1:1",
    );
    const day4 = keys(input({ leads: [lead({ created_at: daysAgo(4) })] }));
    expect(day4).toContain("lead_followup:L1:3");
    expect(day4).not.toContain("lead_followup:L1:1");
    expect(keys(input({ leads: [lead({ created_at: daysAgo(8) })] }))).toContain(
      "lead_followup:L1:7",
    );
  });
  it("stops following up once they reply, or after day 10", () => {
    expect(keys(input({ leads: [lead({ created_at: daysAgo(3), replied: true })] }))).toEqual([]);
    expect(keys(input({ leads: [lead({ created_at: daysAgo(12) })] }))).toEqual([]);
  });
});

describe("quotes", () => {
  const quote = (o: Partial<PlannerInput["quotes"][number]> = {}) => ({
    id: "Q1",
    quote_number: "VC-2026-0007",
    client_name: "Sita Devi",
    client_phone: "9000000002",
    status: "sent",
    sent_at: daysAgo(4),
    valid_until: dayIso(20),
    lead_id: null,
    link: { token: "tok", viewed_at: null, preliminary: false },
    ...o,
  });
  it("never asks a client to accept a preliminary estimate", () => {
    const q = quote({ link: { token: "t", viewed_at: null, preliminary: true } });
    expect(keys(input({ quotes: [q] }))).toEqual([]);
  });
  it("reminds about an unopened quote after 3 days with its link", () => {
    const m = planAutomations(input({ quotes: [quote()] })).messages[0]!;
    expect(m.dedupeKey).toBe("quote_unopened:Q1");
    expect(m.params[2]).toBe("https://example.test/q/tok");
  });
  it("chases an opened but undecided quote after 7 days", () => {
    const q = quote({
      sent_at: daysAgo(8),
      link: { token: "t", viewed_at: daysAgo(6), preliminary: false },
    });
    expect(keys(input({ quotes: [q] }))).toEqual(["quote_undecided:Q1"]);
  });
  it("warns 2 days before expiry, and expires after", () => {
    expect(keys(input({ quotes: [quote({ valid_until: dayIso(2) })] }))).toEqual([
      "quote_expiring:Q1",
    ]);
    const plan = planAutomations(input({ quotes: [quote({ valid_until: dayIso(-1) })] }));
    expect(plan.messages).toEqual([]);
    expect(plan.expireQuoteIds).toEqual(["Q1"]);
  });
  it("ignores drafts and accepted quotes", () => {
    expect(
      keys(
        input({ quotes: [quote({ status: "accepted" }), quote({ id: "Q2", status: "draft" })] }),
      ),
    ).toEqual([]);
  });
});

describe("payments", () => {
  const pay = (o: Partial<PlannerInput["payments"][number]> = {}) => ({
    id: "P1",
    project_id: "PR1",
    project_title: "Kompally villa",
    client_name: "Anil Rao",
    client_phone: "9000000003",
    label: "On casting of the roof slab",
    amount: 840000,
    due_date: dayIso(3),
    paid_on: null,
    ...o,
  });
  it("reminds 3 days before, on the day, and when late", () => {
    expect(keys(input({ payments: [pay()] }))).toEqual(["payment_soon:P1"]);
    expect(keys(input({ payments: [pay({ due_date: dayIso(0) })] }))).toEqual(["payment_today:P1"]);
    expect(keys(input({ payments: [pay({ due_date: dayIso(-4) })] }))).toEqual([
      "payment_late:P1:3",
    ]);
    expect(keys(input({ payments: [pay({ due_date: dayIso(-30) })] }))).toEqual([
      "payment_late:P1:7",
    ]);
  });
  it("stops overdue reminders after 30 days so old dues never cause a burst", () => {
    expect(keys(input({ payments: [pay({ due_date: dayIso(-31) })] }))).toEqual([]);
  });
  it("formats the amount in rupees", () => {
    const m = planAutomations(input({ payments: [pay()] })).messages[0]!;
    expect(m.params[2]).toBe("₹8,40,000");
  });
  it("thanks the client once paid, and skips clients with no phone", () => {
    expect(keys(input({ payments: [pay({ paid_on: dayIso(0) })] }))).toEqual(["payment_paid:P1"]);
    expect(keys(input({ payments: [pay({ client_phone: null })] }))).toEqual([]);
  });
});

describe("projects", () => {
  const project = (o: Partial<PlannerInput["projects"][number]> = {}) => ({
    id: "PR1",
    title: "Kompally villa",
    stage: "Structure",
    client_name: "Anil Rao",
    client_phone: "9000000003",
    visible_updates_7d: 2,
    handed_over_on: null,
    completed_milestones: [],
    ...o,
  });
  it("sends the weekly progress on Saturday with an AI summary slot", () => {
    const m = planAutomations(input({ projects: [project()] })).messages.find(
      (x) => x.automation === "progress_updates",
    )!;
    expect(m.aiParam).toEqual({ index: 2, kind: "progress_summary", projectId: "PR1" });
    // a Friday sends nothing
    const fri = new Date("2026-12-04T05:30:00Z");
    expect(
      planAutomations(input({ now: fri, projects: [project()] })).messages.some(
        (x) => x.automation === "progress_updates",
      ),
    ).toBe(false);
  });
  it("announces a recently completed stage", () => {
    const p = project({
      completed_milestones: [
        { stage: "Structure", title: "Roof slab cast", completed_on: dayIso(-1) },
      ],
    });
    expect(keys(input({ projects: [p] }))).toContain("milestone:PR1:Structure");
  });
  it("asks for a review after handover, then a referral, then warranty check-ins", () => {
    const at = (d: number) =>
      keys(input({ projects: [project({ visible_updates_7d: 0, handed_over_on: dayIso(-d) })] }));
    expect(at(2)).toEqual(["review:PR1"]);
    expect(at(31)).toEqual(["referral:PR1"]);
    expect(at(183)).toEqual(["warranty:PR1:6m"]);
    expect(at(366)).toEqual(["warranty:PR1:12m"]);
  });
});

const OWNER = { ...SETTINGS, owner_phone: "9876543210" };
describe("owner summary", () => {
  it("goes to the owner once a day after 08:00", () => {
    const m = planAutomations(input({ settings: OWNER })).messages.find(
      (x) => x.automation === "owner_daily",
    )!;
    expect(m.dedupeKey).toBe("owner_daily:2026-12-05");
    expect(m.params.slice(0, 6)).toEqual(["2", "1", "0", "1", "0", "3"]);
    const early = new Date("2026-12-05T01:00:00Z"); // 06:30 India
    expect(planAutomations(input({ now: early, settings: OWNER })).messages).toEqual([]);
  });
});

describe("message templates", () => {
  it("every template's param list matches its placeholders", () => {
    for (const name of Object.keys(TEMPLATES) as TemplateName[]) {
      expect(paramCount(name), name).toBe(TEMPLATES[name].params.length);
    }
  });
  it("every planned message fills its template completely", () => {
    const plan = planAutomations(
      input({
        leads: [lead({ created_at: daysAgo(1) })],
        payments: [
          {
            id: "P1",
            project_id: "PR1",
            project_title: "Villa",
            client_name: "A",
            client_phone: "9000000003",
            label: "Slab",
            amount: 1,
            due_date: dayIso(-2),
            paid_on: null,
          },
        ],
      }),
    );
    for (const m of plan.messages) {
      expect(m.params.length, m.dedupeKey).toBe(paramCount(m.template));
      expect(renderTemplate(m.template, m.params)).not.toMatch(/\{\{\d+\}\}/);
    }
  });
  it("flattens newlines Meta would reject", () => {
    expect(renderTemplate("lead_welcome", ["A\nB", "villa"])).toContain("Hello A B,");
  });
});

describe("inbound text", () => {
  it("recognises opt-outs in English, Telugu and Hindi", () => {
    for (const t of ["STOP", "stop.", "Unsubscribe", "ఆపు", "बंद"])
      expect(isOptOut(t), t).toBe(true);
    expect(isOptOut("please don't stop the work")).toBe(false);
  });
  it("hands price talks and complaints to the owner", () => {
    expect(needsOwner("what is your best price?")).toBe(true);
    expect(needsOwner("I want to complain about the plaster")).toBe(true);
    expect(needsOwner("my plot is 200 sq yards in Kompally")).toBe(false);
  });
});
