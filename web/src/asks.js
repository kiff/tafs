// Asking the phone (docs/web.md, "Asking the phone"; tafs-macos docs/approvals.md, "Asking the phone"). A browser added with
// a phone asks that phone to sign one act: it sends KIFF the act's exact request, and the phone shows it, signs it, or
// declines. The phone's signature grants; the ask grants nothing, so the device key signs it with nothing asked of the
// person. A held call's Approve once is asked with no body (the phone reads the hold itself, by its id); Coach's start is
// asked with its first start's batch (coachstart.js).

import { escaped } from "./cloud.js";
import { signatureHeader } from "./signing.js";

export const ASKS = "/v1/me/asks";
/** How long past its end an ask is still read, so a late answer from the phone shows. */
export const READ_PAST_END_MS = 30_000;

/** The ask for a held call's Approve once: `{method, url, body}` in that order, the body empty, on KIFF's own host. */
export function approveOnceAsk(kiff, holdID) {
  return JSON.stringify({ method: "POST", url: `${kiff}/v1/me/card-exceptions/${escaped(holdID)}/approve-once`, body: "" });
}

const name = (v) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 64) || undefined : undefined);

/** An ask as KIFF answers it, or undefined: it must name an id and an end, or it isn't one. */
export function readAsk(data) {
  if (!data || typeof data.id !== "string" || !data.id || typeof data.expires_at !== "string" || !Number.isFinite(Date.parse(data.expires_at))) return undefined;
  return { id: data.id, status: typeof data.status === "string" ? data.status : "", expiresAt: data.expires_at, phone: name(data.phone_name) };
}

async function signed(fetch, base, session, keyPair, method, path, body = "") {
  const signature = await signatureHeader(keyPair.privateKey, { tenant: session.tenant, method, path, body });
  return fetch(base + path, { method, headers: { authorization: "Bearer " + session.token, "content-type": "application/json", accept: "application/json", "kiff-device-signature": signature }, body: method === "GET" ? undefined : body });
}

/** Sends the ask: `{ask}`, or `{refused, phone, status}` by KIFF's word (`ask_open`, `asks_paused`, `not_askable`, …). */
export async function sendAsk({ fetch, base, session, keyPair, body }) {
  const res = await signed(fetch, base, session, keyPair, "POST", ASKS, body);
  const data = await res.json().catch(() => null);
  if (res.ok) {
    const ask = readAsk(data);
    return ask ? { ask } : { refused: "unexpected", status: res.status };
  }
  return { refused: data?.error || String(res.status), phone: name(data?.phone_name), status: res.status };
}

/** Reads the ask again at its own path; an answer about another ask is none. */
export async function checkAsk({ fetch, base, session, ask }) {
  const res = await fetch(`${base}${ASKS}/${escaped(ask.id)}`, { headers: { authorization: "Bearer " + session.token, accept: "application/json" } });
  if (!res.ok) return { status: res.status };
  const now = readAsk(await res.json().catch(() => null));
  return now && now.id === ask.id ? { ask: now } : { status: 0 };
}

/** Withdraws the ask this browser made (signed, no body). */
export async function cancelAsk({ fetch, base, session, keyPair, ask }) {
  const res = await signed(fetch, base, session, keyPair, "POST", `${ASKS}/${escaped(ask.id)}/cancel`, "");
  return res.ok;
}

/**
 * What the card says of an ask, by its state, in the shared words: waiting ("Sent to {phone}" and the time left), approved
 * (the list is read again), declined or no answer (Ask again), ended or no phone (this device can't approve: no Ask again),
 * paused (naming the phone, how the pause ends, and Ask again), cancelled. A status this page doesn't know waits on, never done.
 */
export function askLine(state, w, what = w("needs_you.approve_once")) {
  const dev = (key, phone) => (phone ? w(key, { device: phone }) : w(`${key}_unnamed`));
  switch (state.kind) {
    case "waiting": return { text: dev("approval.sent_to_device", state.phone), cancel: true };
    case "sending": return { text: w("common.loading") };
    case "done": return { text: dev("approval.ask_approved_on", state.phone) };
    case "declined": return { text: dev("approval.ask_declined_on", state.phone), again: true };
    case "no_answer": return { text: dev("approval.ask_no_answer", state.phone), again: true };
    // Paused: where on the phone the pause ends, and Ask again for once it has (KIFF says paused again if it hasn't).
    case "paused": return { text: `${dev("approval.ask_paused", state.phone)} ${w("approval.ask_paused_how")}`, again: true };
    case "cancelled": return { text: w("approval.cancelled") };
    case "cant": return { text: w("approval.device_can_not_approve_approve") };
    case "not_taken": return { text: w("common.didnt_go_through", { what, why: "" }).trim(), again: true };
    default: return { text: w("approval.ask_cant_approve_here") };
  }
}

/** The card's state for KIFF's view of an ask, or for its refusal of one. */
export function askState({ ask, refused, phone }, now = Date.now()) {
  if (refused) {
    if (refused === "asks_paused") return { kind: "paused", phone };
    if (["no_phone_to_ask", "not_askable", "view_only", "ended"].includes(refused) || refused === "403") return { kind: "cant" };
    // Not taken for another reason (one ask already open for this computer, KIFF unavailable): it didn't go through, and
    // Ask again, as the Mac's `notTaken`.
    return { kind: "not_taken", refused };
  }
  switch (ask.status) {
    case "done": return { kind: "done", phone: ask.phone };
    case "declined": return { kind: "declined", phone: ask.phone };
    case "expired": return { kind: "no_answer", phone: ask.phone };
    case "ended": return { kind: "cant" };
    case "cancelled": return { kind: "cancelled" };
    default:
      // Still read as open past its end (and the 30 s after): no answer, never done.
      return Date.parse(ask.expiresAt) + READ_PAST_END_MS < now ? { kind: "no_answer", phone: ask.phone } : { kind: "waiting", phone: ask.phone, ask };
  }
}
