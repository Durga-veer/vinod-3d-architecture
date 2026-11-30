/** Turns any thrown value into a short, safe message for the admin. */
export const errText = (e: unknown) =>
  e instanceof Error && e.message.length < 160 ? e.message : "Something went wrong.";

/** Lenient number parse for form fields ("85,00,000" → 8500000; junk → 0). */
export const toNum = (s: string) => {
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
