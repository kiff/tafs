// Your turn, held sends and Sign in again (docs/web.md, "Needs you"; tafs-macos YourTurn.swift, SignInNeed.swift and
// PlanqueClient's `Safe.handView`, `.handDecline`, `.siteSignIn`): a step a taf handed its person in the hosted browser, a
// send it held for them, and a site to sign in to again. Each opens planque's live view, a one-time URL asked for fresh on
// each Open and opened in its own tab on planque's own origin only, never inside this page. Not now, and a held send's OK,
// end it. Every call is signed by this browser's KIFF device key over `planque.request.v1`, with the device id KIFF gave
// it (`d=`); planque checks it at KIFF as any device's. A view grants nothing: the person acts on the site themselves.

import { bytes, sha256 } from "../../chrome/src/crypto.js";
import { hex } from "../../chrome/src/pairing.js";
import { rawToDERBase64 } from "../../chrome/src/kiff.js";
import { signingTime } from "./signing.js";
import { escaped } from "./cloud.js";

const text = (v) => (typeof v === "string" && v.trim() ? v : undefined);

/** The body every one of these routes takes and signs: `{}`, as the Mac and Android send it. */
export const BODY = "{}";

/**
 * Home's Your turn (`your_turns`, then `held_sends`), read whole as the Mac's `YourTurn` reads it: `{kind, grant, hand,
 * site, words}`. A step and a held send need Open and Not now; one planque couldn't show (`send_not_shown`) needs its OK.
 * Any other kind, or one without its buttons, is left out.
 */
export function readTurns(home) {
  const list = [...(Array.isArray(home?.your_turns) ? home.your_turns : []), ...(Array.isArray(home?.held_sends) ? home.held_sends : [])];
  return list.flatMap((t) => {
    const kind = text(t?.kind) ?? "turn", grant = text(t?.grant), hand = text(t?.hand), w = t?.words ?? {};
    if (!grant || !hand || !text(w.title)) return [];
    const words = { title: w.title, ask: text(w.ask), line: text(w.line), until: text(w.until), open: text(w.open), notNow: text(w.not_now), ok: text(w.ok) };
    if ((kind === "turn" || kind === "send") && !(words.open && words.notNow)) return [];
    if (kind === "send_not_shown" && !words.ok) return [];
    if (!["turn", "send", "send_not_shown"].includes(kind)) return [];
    return [{ kind, grant, hand, site: text(t.site) ?? "", words }];
  });
}

/** What planque checks: `planque.request.v1`, planque's base (no trailing slash), then KIFF's request lines. */
export function planqueMessage({ base, tenant, method, uri, bodyHash, signedAt }) {
  return ["planque.request.v1", base.replace(/\/+$/, ""), tenant, method, uri, bodyHash, signedAt].join("\n");
}

/** The account's route at planque for one of these: the grant, and the hand, each escaped as one segment. */
export function routeOf(tenant, route) {
  const g = `/v1/accounts/${escaped(tenant)}/grants/${escaped(route.grant)}`;
  if (route.kind === "sign_in") return g + "/sign-in";
  if (route.kind === "view") return `${g}/hands/${escaped(route.hand)}/view`;
  if (route.kind === "decline") return `${g}/hands/${escaped(route.hand)}/decline`;
  throw new Error("route");
}

/**
 * Whether `url` may be opened: on planque's own origin, the same scheme, host and port, compared exactly (never by
 * suffix), and https (the local fake's http only when planque itself is the local fake).
 */
export function viewOpens(url, base) {
  let u, b;
  try { u = new URL(url); b = new URL(base); } catch { return false; }
  const local = b.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(b.hostname);
  if (b.protocol !== "https:" && !local) return false;
  return u.protocol === b.protocol && u.host === b.host && !u.username && !u.password;
}

/**
 * One signed POST to planque: `{ok: true, data}`, or `{status, error}` (410: it no longer waits; 403 `window_required`:
 * only the phone can, as on a Mac with no window). No device id from KIFF means nothing is sent.
 */
export async function planqueSend({ fetch, base, session, keyPair, deviceId, route, now = Date.now() }) {
  if (!text(deviceId)) return { status: 0, error: "no_device" };
  const uri = routeOf(session.tenant, route);
  const signedAt = signingTime(now);
  const message = planqueMessage({ base, tenant: session.tenant, method: "POST", uri, bodyHash: hex(await sha256(bytes(BODY))), signedAt });
  const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keyPair.privateKey, bytes(message)));
  const res = await fetch(base.replace(/\/+$/, "") + uri, { method: "POST", headers: { "content-type": "application/json", accept: "application/json",
    "planque-device-signature": `t=${signedAt},v1=${rawToDERBase64(raw)},d=${deviceId}` }, body: BODY });
  const data = await res.json().catch(() => null);
  return res.ok ? { ok: true, data } : { status: res.status, error: text(data?.code) ?? text(data?.error) };
}

/**
 * Open: planque's live view for a Your turn (`view`) or a sign-in (`sign_in`), `{view}` only when it opens on planque's
 * origin; `{changed: true}` for any other; `{gone: true}` once it no longer waits (410); else `{status, error}`.
 */
export async function openView(args) {
  const r = await planqueSend(args);
  if (!r.ok) return r.status === 410 ? { gone: true } : r;
  const view = text(r.data?.view);
  return view && viewOpens(view, args.base) ? { view } : { changed: true };
}

/** Not now, or a held send's OK: the view ends and nothing is kept. `{ok}` (410 too: it already ended) or `{status, error}`. */
export async function decline(args) {
  const r = await planqueSend({ ...args, route: { ...args.route, kind: "decline" } });
  return r.ok || r.status === 410 ? { ok: true } : r;
}
