/**
 * Browser side of first-party analytics. Fire-and-forget; never blocks or throws.
 * - No cookies: the session id lives in sessionStorage and dies with the tab.
 * - Respects "Do Not Track" and Global Privacy Control: nothing is sent.
 * - The visit's source (referrer host + utm tags) is captured once, at the first page view.
 */
import { cleanPath, deviceFor, parseUtm, referrerHost, type EventName } from "@/lib/analytics";
import { trackEvent } from "@/lib/track.functions";

const SID_KEY = "vc_sid";
const SRC_KEY = "vc_src";
const ONCE_PREFIX = "vc_once_";

type Source = {
  referrerHost: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
};

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function optedOut() {
  const n = navigator as Navigator & { globalPrivacyControl?: boolean };
  return n.doNotTrack === "1" || n.globalPrivacyControl === true;
}

function sessionId() {
  const s = storage();
  let id = s?.getItem(SID_KEY) ?? null;
  if (!id || !/^[a-z0-9]{16,40}$/.test(id)) {
    id = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
    s?.setItem(SID_KEY, id);
  }
  return id;
}

/**
 * The visit's source. A link that carries its own source (utm tags or an outside
 * referrer) always wins, so arriving from a new campaign is credited to it; otherwise
 * the source captured earlier in this tab is kept for later events.
 */
function visitSource(): Source {
  const s = storage();
  const utm = parseUtm(window.location.search);
  const fresh: Source = {
    referrerHost: referrerHost(document.referrer, window.location.hostname),
    utmSource: utm.source,
    utmMedium: utm.medium,
    utmCampaign: utm.campaign,
  };
  const hasOwnSource = Object.values(fresh).some((v) => v !== null);
  if (!hasOwnSource) {
    const saved = s?.getItem(SRC_KEY);
    if (saved) {
      try {
        return JSON.parse(saved) as Source;
      } catch {
        /* fall through and store the fresh (direct) source */
      }
    }
  }
  s?.setItem(SRC_KEY, JSON.stringify(fresh));
  return fresh;
}

export function track(name: EventName) {
  if (typeof window === "undefined" || optedOut()) return;
  try {
    void trackEvent({
      data: {
        sessionId: sessionId(),
        name,
        path: cleanPath(window.location.pathname),
        device: deviceFor(window.innerWidth),
        ...visitSource(),
      },
    }).catch(() => {});
  } catch {
    /* analytics must never break the page */
  }
}

/** Track an event at most once per browser session (e.g. "used the estimator"). */
export function trackOnce(name: EventName) {
  const s = storage();
  const key = `${ONCE_PREFIX}${name}`;
  if (s?.getItem(key)) return;
  s?.setItem(key, "1");
  track(name);
}
