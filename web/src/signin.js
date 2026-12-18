// Sign in with KIFF (docs/web.md, "Signing in"): KIFF's app sign-in (kiff/cloud `api/internal/appsignin/README.md`), the
// macOS 12 app's `AppSignIn`, with this page as the way back. PKCE S256 and a fresh `state`, kept in this tab only for the
// trip to KIFF's page and back; the code taken off the address at once; the session only if KIFF made it view-only.

import { b64u, bytes, sha256, publicSPKI } from "../../chrome/src/crypto.js";
import { logout } from "../../chrome/src/kiff.js";
import { WEB_DEVICE } from "./config.js";

export const CLIENT_ID = "tafs-app";
const TRIP = "kiff_sign_in";

/** A PKCE verifier (43 characters, 32 random bytes) and its S256 challenge, and a `state` of 128 bits. */
export async function newTrip(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const verifier = b64u(random(32));
  const challenge = b64u(await sha256(bytes(verifier)));
  return { verifier, challenge, state: b64u(random(16)) };
}

/** KIFF's authorize address for this trip, coming back to `redirect`. */
export function authorizeURL(kiff, trip, redirect, lang) {
  const q = new URLSearchParams({ response_type: "code", client_id: CLIENT_ID, redirect_uri: redirect, code_challenge: trip.challenge, code_challenge_method: "S256", state: trip.state });
  if (lang) q.set("ui_locales", lang.split("-")[0]);
  return `${kiff}/oauth/authorize?${q}`;
}

/** Keeps the trip in this tab (`sessionStorage`) while the page is at KIFF, with the Terms version ticked. */
export function keepTrip(tab, trip, termsVersion) {
  tab.setItem(TRIP, JSON.stringify({ verifier: trip.verifier, state: trip.state, termsVersion }));
}

/**
 * The way back from KIFF's page: `{code, verifier, termsVersion}` when the address carries this tab's trip's `state`, once;
 * `{declined}` when KIFF's page said no; else undefined. The trip is forgotten either way, and `clean` takes the code off
 * the address before anything else runs.
 */
export function readReturn(url, tab, clean) {
  const q = new URL(url).searchParams;
  if (!q.has("state") && !q.has("code") && !q.has("error")) return undefined;
  clean();
  const kept = tab.getItem(TRIP);
  tab.removeItem(TRIP);
  let trip;
  try { trip = JSON.parse(kept ?? ""); } catch { return undefined; }
  if (!trip || typeof trip.state !== "string" || q.get("state") !== trip.state) return undefined;
  if (q.get("error")) return { declined: q.get("error") };
  const code = q.get("code");
  return code ? { code, verifier: trip.verifier, termsVersion: trip.termsVersion } : undefined;
}

function std(data) {
  let s = "";
  for (const b of data) s += String.fromCharCode(b);
  return btoa(s);
}

/** What `POST /v1/auth/app/token` is sent: the code's half, and this browser's device as `/v1/auth/device/start` takes it. */
export async function tokenBody({ code, verifier, termsVersion, redirect, keyPair, name }) {
  return {
    client_id: CLIENT_ID, code, code_verifier: verifier, redirect_uri: redirect, terms_version: termsVersion,
    public_key: std(await publicSPKI(keyPair.publicKey)), device_name: name, platform: WEB_DEVICE.platform,
    // No approval key: a browser never approves. KIFF's `web` device takes only this (a software key, approval by passkey
    // line, no approval key) and makes it view-only, even as the account's first device.
    approval: "passkey", key_store: "software",
  };
}

/**
 * Trades the code for the session: `{session}` (view-only), or `{error}` (`terms_outdated`, `unsupported_client`, KIFF's words or
 * its status). A session that isn't view-only is ended at once and never kept: this browser must never approve.
 */
export async function exchange({ fetch, kiff, body }) {
  const res = await fetch(kiff + "/v1/auth/app/token", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (res.ok && typeof data.access_token === "string") {
    if (data.approval_mode !== "view") {
      await logout({ fetch, base: kiff, token: data.access_token }).catch(() => {});
      return { error: "not_view_only" };
    }
    return { session: { token: data.access_token, tenant: data.tenant, subject: data.subject } };
  }
  return { error: data.error || String(res.status), words: typeof data.words === "string" ? data.words : undefined };
}
