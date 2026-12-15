// Why a site refused a run's page (docs/chrome.md, "A site's refusal"), as vectors/page-refused.json says and planque's hosted
// browser reads it (browser.RefusedOf): a captcha or a bot check the page loaded, a 401, 403 or 429 to the page itself, or a 2xx
// page with nothing on it. A refusal is the site's answer: the step answers `site_refused` with the reason, the taf stops there,
// and nothing moves it to another browser to get past it. Only the reason leaves the browser, never what the page loaded.

/** Hosts that serve nothing but a captcha or a bot check: a load from one, or from a subdomain of one, is that challenge. */
export const CAPTCHA_HOSTS = ["hcaptcha.com", "recaptcha.net", "arkoselabs.com", "funcaptcha.com", "friendlycaptcha.com", "mtcaptcha.com", "geetest.com"];
export const BOT_CHECK_HOSTS = ["challenges.cloudflare.com", "captcha-delivery.com", "perimeterx.net", "px-cdn.net", "px-cloud.net", "datadome.co", "kasada.io", "awswaf.com"];
/** A challenge served from a host that serves other things too: on `host` (any host where it's empty), under `path`. */
export const CHALLENGE_PATHS = [
  { host: "www.google.com", path: "/recaptcha/", why: "captcha" },
  { host: "www.gstatic.com", path: "/recaptcha/", why: "captcha" },
  { host: "", path: "/cdn-cgi/challenge-platform/", why: "bot_check" },
];

/**
 * Paths under a challenge path that are no challenge: a script the site's protection puts on its ordinary pages, with nothing
 * shown (Cloudflare's JavaScript detection). A page that loads one is the site's answer, as any other.
 */
export const PASSIVE_PATHS = [{ host: "", path: "/cdn-cgi/challenge-platform/scripts/jsd/" }];

const onOrUnder = (host, base) => host === base || host.endsWith("." + base);

/** A load's host (lower case, no trailing dot) and path as the URL wrote it, or null for one that isn't an absolute URL with a host. */
function loadOf(raw) {
  try {
    const u = new URL(raw);
    if (!u.hostname) return null;
    return { host: u.hostname.toLowerCase().replace(/\.$/, ""), path: u.pathname };
  } catch {
    return null;
  }
}

/**
 * A load's challenge, or null: { by: "host", why } for a load from a challenge host or a subdomain of one, else { by: "path", why }
 * for one on a challenge path. refusedOf and a tab's record (noteLoad) both read a load with it.
 */
export function challengeOf(raw) {
  const l = loadOf(raw);
  if (!l) return null;
  if (CAPTCHA_HOSTS.some((b) => onOrUnder(l.host, b))) return { by: "host", why: "captcha" };
  if (BOT_CHECK_HOSTS.some((b) => onOrUnder(l.host, b))) return { by: "host", why: "bot_check" };
  const on = (c) => (c.host === "" || l.host === c.host) && l.path.startsWith(c.path);
  if (PASSIVE_PATHS.some(on)) return null;
  const p = CHALLENGE_PATHS.find(on);
  return p ? { by: "path", why: p.why } : null;
}

/**
 * Why a site refused a page, or "": the challenge of the first load from a challenge host; else that of the first load on a
 * challenge path; else `denied` for a 401, 403 or 429 to the page itself; else `empty` for a 2xx with nothing on it. [status] is
 * 0 when it isn't known, and an unknown status is never denied or empty.
 */
export function refusedOf(status, loads, empty) {
  const rec = newLoads();
  for (const raw of loads || []) noteLoad(rec, raw);
  rec.status = status;
  return refusedOfLoads(rec, empty);
}

/**
 * A run's tab's record of what its document loaded, as Chrome's network layer saw it (the runner's webRequest listeners): every
 * frame's loads, however many, whatever the page does to its own timeline. Only what the rule needs is kept, never an address:
 * the first challenge by host, the first by path, and the document's status (0 until its headers come).
 */
export function newLoads() {
  return { status: 0, host: "", path: "" };
}

/** Notes one load in a tab's record: its challenge, if it's the first of its kind. */
export function noteLoad(rec, raw) {
  const c = challengeOf(raw);
  if (!c) return;
  if (c.by === "host" && !rec.host) rec.host = c.why;
  if (c.by === "path" && !rec.path) rec.path = c.why;
}

/** Why the site refused the page a tab's record is of, or "", as refusedOf says it for the same loads and status. */
export function refusedOfLoads(rec, empty) {
  if (rec.host) return rec.host;
  if (rec.path) return rec.path;
  const status = rec.status;
  if (status === 401 || status === 403 || status === 429) return "denied";
  if (status >= 200 && status < 300 && empty) return "empty";
  return "";
}

/**
 * What the page's own timeline says it loaded and how its document answered: run in the page (executeScript, the extension's
 * isolated world), so it's self-contained. The second source beside a tab's record: it holds what a site's service worker
 * fetched for the page, which Chrome's network events give to no tab. The status is 0 when Chrome doesn't give it. Addresses
 * only, never contents, and none of them kept: the runner notes only their challenges (noteLoad).
 */
export function pageLoads() {
  const nav = performance.getEntriesByType("navigation")[0];
  const status = nav && Number.isInteger(nav.responseStatus) ? nav.responseStatus : 0;
  const loads = [nav && nav.name ? nav.name : location.href];
  for (const e of performance.getEntriesByType("resource")) loads.push(e.name);
  return { status, loads };
}

/** Whether a page read (page.js's, from its start) has nothing to read or act on: no text, field, control, link, payment frame or checkout. */
export function emptyRead(page) {
  const none = (a) => !Array.isArray(a) || a.length === 0;
  return !String(page.text || "").trim() && none(page.fields) && none(page.controls) && none(page.links) && !page.payment_frame && !page.checkout;
}
