import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PortalProject } from "@/lib/portal.functions";
import { ProjectView } from "./ProjectView";

const project: PortalProject = {
  id: "p1",
  title: "Kokapet Villa",
  location: "Kokapet, Hyderabad",
  stage: "Structure",
  summary: "First-floor slab cast; curing in progress.",
  updated_at: "2026-12-01T10:00:00Z",
  contract_value: 1000000,
  start_date: "2026-06-01",
  target_handover: "2027-08-31",
  project_documents: [
    {
      id: "d1",
      title: "Approved plan",
      category: "Drawing",
      file_url: "https://example.com/plan.pdf",
      created_at: "2026-06-02T00:00:00Z",
    },
  ],
  milestones: [
    {
      id: "m1",
      stage: "Foundation",
      title: "Foundation & plinth",
      planned_date: "2026-07-01",
      completed_on: "2026-07-05",
      sort_order: 1,
    },
    {
      id: "m2",
      stage: "Finishing",
      title: "Finishing",
      planned_date: "2027-04-01",
      completed_on: null,
      sort_order: 4,
    },
  ],
  payments: [
    {
      id: "x1",
      stage: "Site marking",
      label: "Advance",
      amount: 100000,
      due_date: "2026-06-01",
      paid_on: "2026-06-01",
      sort_order: 0,
    },
    {
      id: "x2",
      stage: "Finishing",
      label: "Plastering",
      amount: 900000,
      due_date: null,
      paid_on: null,
      sort_order: 1,
    },
  ],
  updates: [
    {
      id: "u1",
      stage: "Structure",
      body: "Columns cast for the first floor.",
      created_at: "2026-11-30T09:00:00Z",
      photos: [
        { id: "ph1", caption: "Columns", url: "https://example.com/1.jpg" },
        { id: "ph2", caption: null, url: "https://example.com/2.jpg" },
      ],
    },
  ],
};

describe("client portal ProjectView", () => {
  it("shows the project header, stage and latest note", () => {
    render(<ProjectView project={project} reduced />);
    expect(screen.getByRole("heading", { name: "Kokapet Villa" })).toBeInTheDocument();
    expect(screen.getByText("Structure · 57%")).toBeInTheDocument();
    expect(screen.getByText("First-floor slab cast; curing in progress.")).toBeInTheDocument();
  });

  it("marks past stages done and the current stage in progress", () => {
    render(<ProjectView project={project} reduced />);
    const current = screen.getByText("In progress").closest("li")!;
    expect(current).toHaveAttribute("aria-current", "step");
    expect(within(current).getByText(/Structure/)).toBeInTheDocument();
    expect(screen.getByText("Foundation & plinth")).toBeInTheDocument();
    expect(screen.getByText(/Completed 5 Jul 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Planned 1 Apr 2027/)).toBeInTheDocument();
  });

  it("summarises payments with each instalment's state", () => {
    render(<ProjectView project={project} reduced />);
    expect(screen.getByText("Paid (10%)")).toBeInTheDocument();
    expect(screen.getByText("₹9,00,000.00", { selector: "dd" })).toBeInTheDocument();
    expect(screen.getByText("Paid")).toBeInTheDocument();
    expect(screen.getByText("Due at finishing")).toBeInTheDocument();
  });

  it("lists site updates and opens photos in the viewer", () => {
    render(<ProjectView project={project} reduced />);
    expect(screen.getByText("Columns cast for the first floor.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open photo: Columns" }));
    const dialog = screen.getByRole("dialog", { name: "Site photo 1 of 2" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Next photo" }));
    expect(screen.getByRole("dialog", { name: "Site photo 2 of 2" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("links documents and the replay slider stops at today's stage", () => {
    render(<ProjectView project={project} reduced />);
    expect(screen.getByRole("link", { name: /Approved plan/ })).toHaveAttribute(
      "href",
      "https://example.com/plan.pdf",
    );
    const slider = screen.getByLabelText("Replay the build up to today");
    expect(Number(slider.getAttribute("max"))).toBeCloseTo(0.592);
  });
});
