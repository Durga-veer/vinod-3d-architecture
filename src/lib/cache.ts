/**
 * A small in-memory cache for data that rarely changes (site settings, rates, portfolio).
 * It lives in one server instance only, so every entry has a short lifetime; an admin save
 * clears it right away on the instance that handled the save, and others catch up within
 * the lifetime. Concurrent callers for the same key share one read.
 */
type Entry = { at: number; value: Promise<unknown> };

const store = new Map<string, Entry>();

export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as Promise<T>;
  const value = load();
  store.set(key, { at: Date.now(), value });
  // a failed read is not kept, so the next caller tries again
  value.catch(() => {
    if (store.get(key)?.value === value) store.delete(key);
  });
  return value;
}

/** Drop every entry whose key starts with the prefix (all entries without one). */
export function forget(prefix = "") {
  for (const key of [...store.keys()]) if (key.startsWith(prefix)) store.delete(key);
}

/** Cache keys, so readers and the saves that clear them stay in step. */
export const CACHE = {
  /** Homepage data: settings, rates and portfolio (signed photo links last 5 minutes). */
  publicSite: "site:public",
  /** Phone label, badges and rates the AI assistants quote. */
  siteFacts: "site:facts",
} as const;

/** Everything built from site settings, rates or the portfolio. */
export const forgetSiteData = () => forget("site:");
