/**
 * Pure quotation maths shared by the admin editor, the printable quote and tests.
 * All money is in rupees with paise as two decimals; every step rounds to paise so the
 * printed lines always add up to the printed totals.
 */
import type { RateCard } from "@/lib/site-data";

export type QuoteLine = {
  description: string;
  unit: string;
  quantity: number;
  rate: number;
};

export type QuoteTotals = {
  subtotal: number;
  discount: number;
  taxable: number;
  gst: number;
  total: number;
};

/** Units offered in the line-item editor. */
export const QUOTE_UNITS = ["sq ft", "sq m", "cu m", "rft", "nos", "lump sum"] as const;

/** Lifecycle of a quote; mirrors the CHECK constraint on `quotes.status`. */
export const QUOTE_STATUSES = ["draft", "sent", "accepted", "rejected", "expired"] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const lineAmount = (l: Pick<QuoteLine, "quantity" | "rate">) => round2(l.quantity * l.rate);

export function quoteTotals(
  items: Pick<QuoteLine, "quantity" | "rate">[],
  { gstPercent, discount }: { gstPercent: number; discount: number },
): QuoteTotals {
  const subtotal = round2(items.reduce((s, l) => s + lineAmount(l), 0));
  // a discount can never push the quote below zero
  const disc = round2(Math.min(Math.max(discount, 0), subtotal));
  const taxable = round2(subtotal - disc);
  const gst = round2((taxable * Math.max(gstPercent, 0)) / 100);
  return { subtotal, discount: disc, taxable, gst, total: round2(taxable + gst) };
}

/** ₹12,34,567.50 (Indian digit grouping). */
export const formatINR = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);

const ONES = [
  "Zero",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function below100(n: number): string {
  if (n < 20) return ONES[n]!;
  const t = TENS[Math.floor(n / 10)]!;
  return n % 10 ? `${t}-${ONES[n % 10]}` : t;
}

function below1000(n: number): string {
  const h = Math.floor(n / 100),
    r = n % 100;
  if (!h) return below100(r);
  return r ? `${ONES[h]} Hundred ${below100(r)}` : `${ONES[h]} Hundred`;
}

/** Whole number in the Indian system: crore, lakh, thousand, hundred. */
export function indianNumberWords(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7);
  if (crore) parts.push(`${indianNumberWords(crore)} Crore`);
  const lakh = Math.floor((n % 1e7) / 1e5);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  const thousand = Math.floor((n % 1e5) / 1e3);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  const rest = n % 1e3;
  if (rest) parts.push(below1000(rest));
  return parts.join(" ");
}

/** "Rupees Twelve Lakh … and Fifty Paise Only", the line printed under a quote total. */
export function amountInWords(amount: number): string {
  const paiseTotal = Math.round(round2(Math.abs(amount)) * 100);
  const rupees = Math.floor(paiseTotal / 100),
    paise = paiseTotal % 100;
  const words = `Rupees ${indianNumberWords(rupees)}`;
  return paise ? `${words} and ${below100(paise)} Paise Only` : `${words} Only`;
}

/**
 * Opening line for a quote created from an estimate: the built-up area at the midpoint
 * of the owner's rate card, rounded to the nearest ₹10. The admin edits from there.
 */
export function starterLines(projectType: string, area: number, card: RateCard): QuoteLine[] {
  return [
    {
      description: `Construction of ${projectType.toLowerCase()}: civil, structural and finishing works as per approved drawings`,
      unit: "sq ft",
      quantity: area,
      rate: Math.round((card.lo + card.hi) / 2 / 10) * 10,
    },
  ];
}
