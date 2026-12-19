// Where tafs on the web sends its requests (docs/web.md, "Hosts"): KIFF's API, tafs cloud's and planque's (Your turn, Sign
// in again, the connections Coach's cards name, and the person's own export proof), the hosts every tafs app names. On
// this machine only (localhost, for the preview and the tests), `?fake` points all three at the local fake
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
 * Whether KIFF takes this browser's pairing (`platform: "web"`, `kind: "browser"`): it does since cloud#833, so Add this
 * computer is offered on the real hosts too.
 */
export const PAIRING_LIVE = true;

/** The hosts and the way back for this page: the real ones, or the local fake's, on this machine with `?fake` only. */
export function hostsFor(location) {
  if (LOCAL.has(location.hostname) && new URLSearchParams(location.search).has("fake")) {
    return { kiff: location.origin + "/fake/kiff", cloud: location.origin + "/fake/cloud", planque: location.origin + "/fake/planque", back: location.origin + location.pathname + "?fake", pairing: true,
      // The fake's receipts are signed by the shared test key (tafs-windows' fixture), never KIFF's: only here.
      receiptSigner: "0x2c7536e3605d9c16a7a3d7b1898e529396a65c23" };
  }
  return { ...HOSTS, back: RETURN, ...(PAIRING_LIVE ? { pairing: true } : {}) };
}
