import { describe, expect, it } from "vitest";
import { buildFollowUps, type FollowUpInput } from "./followups";

const today = new Date("2026-12-10T08:00:00Z");
const empty: FollowUpInput = { leads: [], quotes: [], payments: [], milestones: [] };

describe("buildFollowUps", () => {
  it("flags new enquiries left unanswered for two days or more", () => {
    const out = buildFollowUps(
      {
        ...empty,
        leads: [
          {
            id: "a",
            name: "Ravi",
            phone: "9876543210",
            project_type: "Villa",
            status: "new",
            created_at: "2026-12-09T10:00:00Z",
          },
          {
            id: "b",
            name: "Sita",
            phone: "9876500000",
            project_type: "Villa",
            status: "new",
            created_at: "2026-12-08T10:00:00Z",
          },
          {
            id: "c",
            name: "Old",
            phone: "9876511111",
            project_type: "Renovation",
            status: "new",
            created_at: "2026-12-01T10:00:00Z",
          },
        ],
      },
      today,
    );
    expect(out.map((f) => f.title)).toEqual(["Reply to Old", "Reply to Sita"]);
    expect(out[0]).toMatchObject({ kind: "lead-unanswered", priority: 3 });
    expect(out[1]?.whatsapp?.text).toMatch(/villa enquiry/);
  });

  it("asks for a quote when a contacted lead stalls for a week", () => {
    const out = buildFollowUps(
      {
        ...empty,
        leads: [
          {
            id: "a",
            name: "Anil",
            phone: "9",
            project_type: "Commercial",
            status: "contacted",
            created_at: "2026-12-01T00:00:00Z",
          },
          {
            id: "b",
            name: "Done",
            phone: "9",
            project_type: "Villa",
            status: "quoted",
            created_at: "2026-11-01T00:00:00Z",
          },
        ],
      },
      today,
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: "lead-stalled", title: "Send Anil a quote" });
  });

  it("chases sent quotes after a week and flags lapsed ones instead", () => {
    const out = buildFollowUps(
      {
        ...empty,
        quotes: [
          {
            id: "q1",
            quote_number: "VC-2026-0001",
            client_name: "Ravi",
            client_phone: "9",
            status: "sent",
            sent_at: "2026-11-20T00:00:00Z",
            valid_until: "2026-12-20",
          },
          {
            id: "q2",
            quote_number: "VC-2026-0002",
            client_name: "Sita",
            client_phone: "9",
            status: "sent",
            sent_at: "2026-11-01T00:00:00Z",
            valid_until: "2026-12-01",
          },
          {
            id: "q3",
            quote_number: "VC-2026-0003",
            client_name: "New",
            client_phone: "9",
            status: "sent",
            sent_at: "2026-12-08T00:00:00Z",
            valid_until: "2027-01-08",
          },
          {
            id: "q4",
            quote_number: "VC-2026-0004",
            client_name: "Won",
            client_phone: "9",
            status: "accepted",
            sent_at: "2026-10-01T00:00:00Z",
            valid_until: null,
          },
        ],
      },
      today,
    );
    expect(out.map((f) => f.kind).sort()).toEqual(["quote-chase", "quote-lapsed"]);
    const chase = out.find((f) => f.kind === "quote-chase")!;
    expect(chase).toMatchObject({ priority: 3, link: { to: "/admin/quotes/$id", id: "q1" } });
    expect(chase.detail).toBe("Sent 20 days ago, no decision yet");
  });

  it("puts overdue payments at the top and mentions upcoming ones", () => {
    const out = buildFollowUps(
      {
        ...empty,
        payments: [
          {
            id: "p1",
            project_id: "pr",
            project_title: "Kokapet Villa",
            client_phone: null,
            label: "Slab",
            amount: 2100000,
            due_date: "2026-12-05",
            paid_on: null,
          },
          {
            id: "p2",
            project_id: "pr",
            project_title: "Kokapet Villa",
            client_phone: "9",
            label: "Plaster",
            amount: 500000,
            due_date: "2026-12-12",
            paid_on: null,
          },
          {
            id: "p3",
            project_id: "pr",
            project_title: "Kokapet Villa",
            client_phone: "9",
            label: "Advance",
            amount: 1000000,
            due_date: "2026-06-01",
            paid_on: "2026-06-01",
          },
        ],
      },
      today,
    );
    expect(out.map((f) => f.kind)).toEqual(["payment-overdue", "payment-due"]);
    expect(out[0]?.title).toBe("₹21,00,000.00 overdue: Kokapet Villa");
    expect(out[0]?.detail).toBe("Slab, 5 days late");
    expect(out[0]?.whatsapp).toBeNull();
    expect(out[1]?.detail).toBe("Plaster, due in 2 days");
  });

  it("flags stages past their planned date, except on handed-over projects", () => {
    const out = buildFollowUps(
      {
        ...empty,
        milestones: [
          {
            project_id: "a",
            project_title: "Villa A",
            project_stage: "Structure",
            title: "Brickwork",
            planned_date: "2026-11-01",
            completed_on: null,
          },
          {
            project_id: "a",
            project_title: "Villa A",
            project_stage: "Structure",
            title: "Foundation",
            planned_date: "2026-10-01",
            completed_on: "2026-10-03",
          },
          {
            project_id: "b",
            project_title: "Villa B",
            project_stage: "Handover",
            title: "Landscaping",
            planned_date: "2026-11-01",
            completed_on: null,
          },
          {
            project_id: "a",
            project_title: "Villa A",
            project_stage: "Structure",
            title: "Finishing",
            planned_date: "2027-01-01",
            completed_on: null,
          },
        ],
      },
      today,
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      kind: "stage-behind",
      priority: 2,
      title: "Villa A: Brickwork is behind plan",
    });
  });

  it("returns nothing when everything is on track", () => {
    expect(buildFollowUps(empty, today)).toEqual([]);
  });
});
