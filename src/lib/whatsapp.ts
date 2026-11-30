import { PHONE } from "@/config/site";

export const WA_BASE = `https://wa.me/${PHONE.replace("+", "")}`;

/** Click-to-chat link to the business number, optionally with a prefilled message. */
export function waLink(text?: string) {
  return text ? `${WA_BASE}?text=${encodeURIComponent(text)}` : WA_BASE;
}
