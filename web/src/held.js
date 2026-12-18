// Needs you: the calls KIFF held for the person (docs/web.md, "Needs you"; tafs-macos docs/approvals.md), read as the macOS
// 12 app reads them (`GET /v1/me/card-exceptions?status=held`). A hold's words are KIFF's and the taf's own, drawn as sent;
// the page never words a hold itself. The page refuses with its device key; it never approves.

import { bytes } from "../../chrome/src/crypto.js";
import { rawToDERBase64 } from "../../chrome/src/kiff.js";
import { signatureHeader } from "./signing.js";
import { escaped } from "./cloud.js";

const str = (v) => (typeof v === "string" && v ? v : undefined);

/** One held call as drawn, or undefined when it doesn't read (no id or time): counted, never dropped silently. */
function holdOf(c) {
  if (!c || typeof c !== "object" || !str(c.id) || !str(c.created_at)) return undefined;
  const moves = c.moves;
  let amount;
  if (moves !== undefined && moves !== null) {
    const read = moves.read === true && Number.isInteger(moves.minor) && moves.minor >= 0 && Number.isInteger(moves.scale) && moves.scale >= 0
      && typeof moves.currency === "string" && /^[A-Z]{3}$/.test(moves.currency) && str(moves.text?.trim?.());
    amount = read ? { text: moves.text.trim() } : { unread: true };
  }
  return {
    id: c.id,
    agent: str(c.subject),
    title: str(c.summary) ?? str(c.title) ?? str(c.action) ?? "",
    reason: str(c.reason_text),
    tafAbout: str(c.taf_about),
    tafReason: str(c.taf_reason),
    expiresAt: str(c.expires_at),
    version: Number.isInteger(c.accounting_version) ? c.accounting_version : undefined,
    purchase: c.purchase !== undefined && c.purchase !== null,
    // A held sealed fill: KIFF's answer signs over its browser block's hash (`browser_sha256`), which the web doesn't draw,
    // so it isn't refused here (the phone, which draws it, answers it).
    sealed: typeof c.browser_sha256 === "string" || (c.browser !== undefined && c.browser !== null),
    amount,
  };
}

/**
 * The held list as drawn, as the macOS 12 app's `heldRead` reads `{exceptions}`: `{holds, unread}`, where `unread` counts
 * the holds that don't read (said, never dropped); or `{unreadable: true}` when the list itself doesn't read, which is never
 * "Nothing needs you".
 */
export function readHolds(answer) {
  if (!Array.isArray(answer?.exceptions)) return { unreadable: true };
  const read = answer.exceptions.map(holdOf);
  return { holds: read.filter(Boolean), unread: read.filter((h) => !h).length };
}

/** The time left as a clock ("8:06", "1:02:05"), or undefined once it's over. */
export function timeLeft(expiresAt, now = Date.now()) {
  const ms = Date.parse(expiresAt) - now;
  if (!(ms > 0)) return undefined;
  const s = Math.floor(ms / 1000), hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  const two = (n) => String(n).padStart(2, "0");
  return hh ? `${hh}:${two(mm)}:${two(ss)}` : `${mm}:${two(ss)}`;
}

/** What a refusal signs: `kiff.answer.v1`, one field per line, as every app signs it. */
export function answerMessage({ tenant, callID, answer, nextStep = "", noteHash = "", version, signedAt }) {
  return ["kiff.answer.v1", tenant, callID, answer, nextStep, noteHash, String(version), signedAt].join("\n");
}

/** Whether a hold is refused from here: never a purchase, a sealed fill, or a hold with no accounting version. */
export const refusable = (hold) => !hold.purchase && !hold.sealed && hold.version !== undefined;

/**
 * Refuses a held call with the device key (it takes authority away, so any signed-in device may): the answer's signature
 * in a body KIFF reads, sent signed. A purchase, a sealed fill, or a hold with no accounting version is never refused from here.
 */
export async function refuse({ fetch, base, session, keyPair, hold, now = new Date() }) {
  if (!refusable(hold)) return { status: 0, error: "not_here" };
  const signedAt = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  const message = answerMessage({ tenant: session.tenant, callID: hold.id, answer: "reject", version: hold.version, signedAt });
  const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keyPair.privateKey, bytes(message)));
  const body = JSON.stringify({ next_step: null, signature: { signed_at: signedAt, value: rawToDERBase64(raw) } });
  const path = `/v1/me/card-exceptions/${escaped(hold.id)}/reject`;
  const signature = await signatureHeader(keyPair.privateKey, { tenant: session.tenant, method: "POST", path, body });
  const res = await fetch(base + path, { method: "POST", headers: { authorization: "Bearer " + session.token, "content-type": "application/json", accept: "application/json", "kiff-device-signature": signature }, body });
  const data = await res.json().catch(() => null);
  return res.ok ? { ok: true } : { status: res.status, error: data?.error, words: str(data?.words) };
}
