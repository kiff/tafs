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
 * Why a site refused a page, or "": the challenge of the first load from a challenge host; else that of the first load on a
 * challenge path; else `denied` for a 401, 403 or 429 to the page itself; else `empty` for a 2xx with nothing on it. [status] is
 * 0 when it isn't known, and an unknown status is never denied or empty.
 */
export function refusedOf(status, loads, empty) {
  const seen = (loads || []).map(loadOf).filter(Boolean);
  for (const l of seen) {
    if (CAPTCHA_HOSTS.some((b) => onOrUnder(l.host, b))) return "captcha";
    if (BOT_CHECK_HOSTS.some((b) => onOrUnder(l.host, b))) return "bot_check";
  }
  for (const l of seen) {
    const p = CHALLENGE_PATHS.find((c) => (c.host === "" || l.host === c.host) && l.path.startsWith(c.path));
    if (p) return p.why;
  }
  if (status === 401 || status === 403 || status === 429) return "denied";
  if (status >= 200 && status < 300 && empty) return "empty";
  return "";
}

/** Whether a page read (page.js's, from its start) has nothing to read or act on: no text, field, control, link, payment frame or checkout. */
export function emptyRead(page) {
  const none = (a) => !Array.isArray(a) || a.length === 0;
  return !String(page.text || "").trim() && none(page.fields) && none(page.controls) && none(page.links) && !page.payment_frame && !page.checkout;
}

/**
 * What the page loaded and how its document answered, as its own timeline has them: run in the page (executeScript), so it's
 * self-contained. The document first, then its frames, scripts and fetches in the order they started. The status is 0 when
 * Chrome doesn't give it. Addresses only, never contents.
 */
export function pageLoads() {
  const nav = performance.getEntriesByType("navigation")[0];
  const status = nav && Number.isInteger(nav.responseStatus) ? nav.responseStatus : 0;
  const loads = [nav && nav.name ? nav.name : location.href];
  for (const e of performance.getEntriesByType("resource")) loads.push(e.name);
  return { status, loads: loads.slice(0, 2000) };
}
