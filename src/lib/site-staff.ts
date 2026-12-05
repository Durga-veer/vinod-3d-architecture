/**
 * Phase 2 rules, kept pure so they are unit-tested: turning a supervisor's WhatsApp
 * message into a diary entry, choosing which site it belongs to, grouping photos sent one
 * by one into a single entry, and cleaning up the AI's social-post draft.
 */

export type DiaryDraft = {
  site: string | null;
  stage: string | null;
  workDone: string;
  clientUpdate: string;
  labourCount: number | null;
  materialsNeeded: string | null;
  issues: string | null;
};

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  if (!t || /^(null|none|n\/a|-)$/i.test(t)) return null;
  return t.slice(0, max);
};

/** Validate the AI's JSON; anything odd falls back to the raw note so nothing is lost. */
export function normalizeDiary(
  raw: unknown,
  fallback: string,
  stages: readonly string[],
  sites: string[],
): DiaryDraft {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const stage = text(r["stage"], 40);
  const site = text(r["site"], 200);
  const n = typeof r["labour_count"] === "number" ? r["labour_count"] : Number(r["labour_count"]);
  const workDone = text(r["work_done"], 1500) ?? text(fallback, 1500) ?? "Site update";
  return {
    site: site && sites.includes(site) ? site : null,
    stage: stage && stages.includes(stage) ? stage : null,
    workDone,
    clientUpdate: text(r["client_update"], 600) ?? workDone,
    labourCount: Number.isInteger(n) && n >= 0 && n < 1000 ? n : null,
    materialsNeeded: text(r["materials_needed"], 1000),
    issues: text(r["issues"], 1000),
  };
}

export type StaffSite = {
  id: string;
  title: string;
  location: string | null;
  lastUpdateAt: string | null;
};

const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((w) => w.length >= 3);

/**
 * Which site a message is about: the only one they work on; else the one the AI named;
 * else one whose name or area appears in the note; else the site they updated last.
 */
export function pickSite(
  sites: StaffSite[],
  aiSite: string | null,
  note: string,
): StaffSite | null {
  if (sites.length === 0) return null;
  if (sites.length === 1) return sites[0] ?? null;
  const named = aiSite ? sites.find((s) => s.title === aiSite) : undefined;
  if (named) return named;
  const noteWords = new Set(words(note));
  const scored = sites
    .map((s) => ({
      s,
      hits: words(`${s.title} ${s.location ?? ""}`).filter((w) => noteWords.has(w)).length,
    }))
    .sort((a, b) => b.hits - a.hits);
  const best = scored[0];
  const second = scored[1];
  if (best && best.hits > 0 && (!second || best.hits > second.hits)) return best.s;
  return (
    [...sites].sort((a, b) => (b.lastUpdateAt ?? "").localeCompare(a.lastUpdateAt ?? ""))[0] ?? null
  );
}

/** WhatsApp sends each photo as its own message; photos within this window join one entry. */
export const PHOTO_GROUP_MINUTES = 30;

export function joinsRecentEntry(lastEntryAt: string | null, now: Date): boolean {
  if (!lastEntryAt) return false;
  const age = now.getTime() - new Date(lastEntryAt).getTime();
  return age >= 0 && age <= PHOTO_GROUP_MINUTES * 60_000;
}

/**
 * Office notes are kept below this line in a hidden entry. "Show to client" cuts them off,
 * so labour counts, material requests and problems never reach the homeowner.
 */
export const OFFICE_NOTES = "\n\n---\nFor office only:";

/** The diary text for a WhatsApp entry: the client-friendly line, plus office notes if hidden. */
export function entryBody(d: DiaryDraft, staffName: string, visibleToClient: boolean): string {
  if (visibleToClient) return d.clientUpdate.slice(0, 2000);
  const notes = [d.workDone];
  if (d.labourCount !== null) notes.push(`Labour on site: ${d.labourCount}`);
  if (d.materialsNeeded) notes.push(`Materials needed: ${d.materialsNeeded}`);
  if (d.issues) notes.push(`Issue: ${d.issues}`);
  notes.push(`(via WhatsApp from ${staffName})`);
  return `${d.clientUpdate}${OFFICE_NOTES}\n${notes.join("\n")}`.slice(0, 2000);
}

/** What the client may see of an entry. */
export const stripOfficeNotes = (body: string) => {
  const i = body.indexOf(OFFICE_NOTES);
  return (i < 0 ? body : body.slice(0, i)).trim();
};

/** One line for the owner's alert when a supervisor asks for materials or reports a problem. */
export function officeAlert(d: DiaryDraft): string | null {
  const parts = [];
  if (d.materialsNeeded) parts.push(`Needs: ${d.materialsNeeded}`);
  if (d.issues) parts.push(`Issue: ${d.issues}`);
  return parts.length ? parts.join(". ") : null;
}

// ---------- the supervisor list (kept in automation settings, under "site_diary") ----------

export type StaffEntry = {
  name: string;
  phone: string;
  projectIds: string[];
  /** Show their entries to the client straight away instead of waiting for review. */
  autoPublish: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Read the staff list from the settings JSON, dropping anything malformed. */
export function parseStaff(automations: unknown): StaffEntry[] {
  const a = (automations && typeof automations === "object" ? automations : {}) as Record<
    string,
    unknown
  >;
  const diary = (
    a["site_diary"] && typeof a["site_diary"] === "object" ? a["site_diary"] : {}
  ) as Record<string, unknown>;
  const list = Array.isArray(diary["staff"]) ? diary["staff"] : [];
  const out: StaffEntry[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const name = typeof r["name"] === "string" ? r["name"].trim().slice(0, 80) : "";
    const phone = typeof r["phone"] === "string" ? r["phone"].replace(/\D/g, "") : "";
    if (!name || phone.length < 10 || phone.length > 15) continue;
    const ids = Array.isArray(r["projectIds"]) ? r["projectIds"] : [];
    out.push({
      name,
      phone,
      projectIds: Array.from(
        new Set(ids.filter((x): x is string => typeof x === "string" && UUID.test(x))),
      ).slice(0, 50),
      autoPublish: r["autoPublish"] === true,
    });
  }
  return out.slice(0, 100);
}

/** Match a WhatsApp sender to a staff member by the last 10 digits (country code may differ). */
export function findStaff(staff: StaffEntry[], phoneDigits: string): StaffEntry | null {
  const tail = phoneDigits.replace(/\D/g, "").slice(-10);
  if (tail.length < 10) return null;
  return staff.find((s) => s.phone.slice(-10) === tail) ?? null;
}

/** Short WhatsApp reply to the supervisor so they know it was saved. */
export function staffAck(d: DiaryDraft | null, siteTitle: string | null, photos: number): string {
  if (!siteTitle)
    return "Got it, but you are not assigned to any site yet. Please ask the office to add you.";
  const parts = [`Saved to ${siteTitle} diary.`];
  if (photos > 0) parts.push(`${photos} photo${photos === 1 ? "" : "s"} added.`);
  if (d?.materialsNeeded) parts.push(`Material request sent to the office: ${d.materialsNeeded}.`);
  if (d?.issues) parts.push("The office has been told about the issue.");
  return parts.join(" ");
}

export type SocialDraft = {
  captionEn: string;
  captionTe: string | null;
  hashtags: string | null;
  googlePost: string | null;
};

/** Clean the AI's post. Strips anything that looks like a phone number or a price, to be safe. */
export function normalizePost(raw: unknown): SocialDraft | null {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const scrub = (v: unknown, max: number) => {
    if (typeof v !== "string") return null;
    const t = v
      .replace(/(\+?\d[\d\s-]{8,}\d)/g, "")
      .replace(/(₹|rs\.?|inr)\s?[\d,]+(\.\d+)?\s*(lakhs?|crores?|k)?/gi, "")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return t ? t.slice(0, max) : null;
  };
  const captionEn = scrub(r["caption_en"], 2200);
  if (!captionEn) return null;
  const tags = scrub(r["hashtags"], 500);
  return {
    captionEn,
    captionTe: scrub(r["caption_te"], 2200),
    hashtags: tags
      ? Array.from(new Set(tags.split(/\s+/).filter((t) => /^#[\p{L}\p{M}\p{N}_]{2,}$/u.test(t))))
          .slice(0, 15)
          .join(" ") || null
      : null,
    googlePost: scrub(r["google_post"], 1500),
  };
}

/** The text to copy or share: caption, blank line, hashtags. */
export function shareText(
  p: { caption_en: string; hashtags: string | null },
  telugu?: string | null,
) {
  return [telugu || p.caption_en, p.hashtags].filter(Boolean).join("\n\n");
}
