import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { QuoteDocument, type QuoteDocumentProps } from "./QuoteDocument";

const base: QuoteDocumentProps = {
  quoteNumber: "VC-2026-0007",
  issuedOn: "2026-12-01T10:00:00Z",
  validUntil: "2026-12-31",
  clientName: "Ravi Kumar",
  clientPhone: "+91 98765 43210",
  clientEmail: "",
  siteLocation: "Kokapet, Hyderabad",
  projectType: "Villa",
  builtUpArea: 3000,
  items: [
    { description: "Civil and structural works", unit: "sq ft", quantity: 3000, rate: 2950 },
    { description: "Compound wall and gate", unit: "lump sum", quantity: 1, rate: 125000 },
  ],
  gstPercent: 18,
  discount: 75000,
  terms: "1. Valid for 30 days.",
  businessPhone: "+91 98490 12345",
  status: "sent",
};

describe("QuoteDocument", () => {
  it("prints the header, client, lines and totals", () => {
    render(<QuoteDocument {...base} />);
    expect(screen.getByText("VC-2026-0007")).toBeInTheDocument();
    expect(screen.getByText("Ravi Kumar")).toBeInTheDocument();
    expect(screen.getByText("Site: Kokapet, Hyderabad")).toBeInTheDocument();
    expect(screen.getByText("Civil and structural works")).toBeInTheDocument();
    // 88,50,000 line, then subtotal 89,75,000 − 75,000 discount + 18% GST = 1,05,02,000
    expect(screen.getByText("₹88,50,000.00")).toBeInTheDocument();
    expect(screen.getByText("₹89,75,000.00")).toBeInTheDocument();
    expect(screen.getByText("GST @ 18%")).toBeInTheDocument();
    expect(screen.getByText("₹1,05,02,000.00")).toBeInTheDocument();
    expect(screen.getByText("Rupees One Crore Five Lakh Two Thousand Only")).toBeInTheDocument();
    expect(screen.queryByText("Draft")).not.toBeInTheDocument();
  });

  it("stamps drafts and hides the discount rows when there is none", () => {
    render(<QuoteDocument {...base} status="draft" discount={0} />);
    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.queryByText("Discount")).not.toBeInTheDocument();
  });

  it("shows a placeholder row for an empty quote", () => {
    render(<QuoteDocument {...base} items={[]} />);
    expect(screen.getByText("No line items yet.")).toBeInTheDocument();
    expect(screen.getByText("Rupees Zero Only")).toBeInTheDocument();
  });
});
