// Where tafs on the web sends its requests (docs/web.md, "Hosts"): KIFF's API, tafs cloud's and planque's (Your turn and
// Sign in again only), the hosts every tafs app names. On this machine only (localhost, for the preview and the tests), `?fake` points both at the local fake
// (web/fake/server.mjs), which answers from contracts/. No other page can point the app anywhere else.

export const HOSTS = Object.freeze({ kiff: "https://api.kiff.dev", cloud: "https://cloud.tafs.kiff.dev", planque: "https://planque.kiff.dev" });

/** How tafs on the web names itself to KIFF when it signs in: KIFF's `web` device, a software key, view-only. */
export const WEB_DEVICE = Object.freeze({ platform: "web" });

/** The way back from KIFF's sign-in page: this app's own address, the one KIFF accepts for the web. */
export const RETURN = "https://tafs.kiff.dev/";

/** How tafs on the web says itself to tafs cloud (`X-Tafs-App: <platform>/<build>`), as every app does. */
export const APP = "web/0.1.0";

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Whether KIFF takes this browser's pairing yet (`platform: "web"`, `kind: "browser"`): not until its follow-up to cloud#818
 * lands, so Add this computer is offered only against the local fake. Turn it on when KIFF's pairing takes it.
 */
export const PAIRING_LIVE = false;

/** The hosts and the way back for this page: the real ones, or the local fake's, on this machine with `?fake` only. */
export function hostsFor(location) {
  if (LOCAL.has(location.hostname) && new URLSearchParams(location.search).has("fake")) {
    return { kiff: location.origin + "/fake/kiff", cloud: location.origin + "/fake/cloud", planque: location.origin + "/fake/planque", back: location.origin + location.pathname + "?fake", pairing: true };
  }
  return { ...HOSTS, back: RETURN, ...(PAIRING_LIVE ? { pairing: true } : {}) };
}
