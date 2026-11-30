import { PHONE } from "@/config/site";

/**
 * wa.me wants digits only, with the country code. Visitors often type local Indian numbers
 * ("98765 43210" or "098765 43210"), so those get the 91 prefix.
 */
export function waNumber(phone: string) {
  const d = phone.replace(/\D/g, "");
  if (d.length === 10) return `91${d}`;
  if (d.length === 11 && d.startsWith("0")) return `91${d.slice(1)}`;
  return d;
}
const digits = waNumber;

/**
 * Click-to-chat link, optionally with a prefilled message. Defaults to the business
 * number; pass `phone` to message someone else (e.g. a customer from /admin).
 */
export function waLink(text?: string, phone: string = PHONE) {
  const base = `https://wa.me/${digits(phone)}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}
