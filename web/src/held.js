// Needs you: the calls KIFF held for the person (docs/web.md, "Needs you"; tafs-macos docs/approvals.md), read as the macOS
// 12 app reads them (`GET /v1/me/card-exceptions?status=held`). A hold's words are KIFF's and the taf's own, drawn as sent;
// the page never words a hold itself. The page refuses with its device key; it never approves.

import { bytes } from "../../chrome/src/crypto.js";
import { rawToDERBase64 } from "../../chrome/src/kiff.js";
import { signatureHeader, deviceSign } from "./signing.js";
import { escaped } from "./cloud.js";

const str = (v) => (typeof v === "string" && v ? v : undefined);

// KIFF's words as drawn (tafs vectors/held-shown.json, table B, as every app reads it): the direction marks and embeddings
// drawn words never carry, the line separators, and the characters that draw nothing (the iPhone's `Handling.hidden`).
const DIRECTION = /[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/gu;
const HIDDEN = /[\u00AD\u034F\u0600-\u0605\u06DD\u070F\u0890\u0891\u08E2\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200D\u2060-\u2064\u206A-\u206F\u2800\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF9-\uFFFB\u{110BD}\u{110CD}\u{13430}-\u{1343F}\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E007F}]/u;

/** KIFF's words on one line, for lists: direction marks dropped, every control and line separator a space, spaces as sent. */
export const oneLine = (text) => text.replace(DIRECTION, "").replace(/[\p{Cc}\u2028\u2029]/gu, " ");

/**
 * KIFF's words as the card draws them: direction marks dropped, a line feed, a CR LF, a lone CR, U+2028 or U+2029 one line
 * break, any other control a space, spaces as sent.
 */
export const asDrawn = (text) =>
  text.replace(/\r\n?/g, "\n").replace(DIRECTION, "").replace(/[\u2028\u2029]/g, "\n").replace(/[^\P{Cc}\n]/gu, " ");

/**
 * KIFF's words, or undefined when nothing would show once drawn: blank, or only direction marks, controls, line separators
 * and characters that draw nothing. Then the hold has no reason of KIFF's: its outcome is drawn, and it's Refuse only. A
 * character that draws nothing inside real words is drawn as sent.
 */
export function shown(text) {
  if (typeof text !== "string") return undefined;
  return [...oneLine(text)].some((c) => !/\p{White_Space}/u.test(c) && !HIDDEN.test(c)) ? text : undefined;
}

const given = (c, k) => k in c && c[k] !== null && c[k] !== undefined;
const isInt = (v) => Number.isInteger(v);

/**
 * Whether a hold can be read whole and approved by the phone it asks: the Mac's `HeldAsk.offers` and Android's `HoldAllow`
 * (tafs-macos `Sources/Core/approvals/HeldAsk.swift`, `HeldCalls.swift`). Never when KIFF says no (`can_approve_once:
 * false`), with no accounting version, for a fill in Chrome (a browser block naming a fill, or one that doesn't read), any
 * purchase (read or not), an install, or a card sent but not read in part. Each fails closed.
 */
export function asksOnce(c) {
  if (c.can_approve_once !== undefined && c.can_approve_once !== null && c.can_approve_once !== true) return false;
  if (!isInt(c.accounting_version)) return false;
  if (given(c, "browser")) {
    const b = c.browser;
    if (typeof b !== "object" || Array.isArray(b) || given(b, "fill") || given(b, "sealed_fill")) return false;
  }
  if (given(c, "purchase")) return false;
  if (c.action === "version_install") return false;
  const unread = (k, ok) => given(c, k) && !ok(c[k]);
  const text = (v) => typeof v === "string";
  const obj = (v) => typeof v === "object" && !Array.isArray(v);
  const partly = unread("summary", text) || unread("reason_text", text) || unread("amount_text", text)
    || unread("details", (v) => Array.isArray(v) && v.every(text)) || unread("mail", obj)
    || unread("breaches", Array.isArray)
    || (given(c, "arguments") && !given(c, "details"))
    || unread("parameters", (v) => obj(v) && Object.values(v).every(isInt))
    || unread("parameter_units", (v) => obj(v) && Object.values(v).every((u) => obj(u) && text(u?.unit) && isInt(u?.scale)))
    || (given(c, "arguments_unavailable") && c.arguments_unavailable !== false);
  return !partly;
}

/**
 * The breach the reason is about, as the Mac's `HeldCall.reasonOutcome`: a hold that can't be approved once
 * (`can_approve_once` false) is over a total, so its first breach that isn't one action's; else its first.
 */
function reasonOutcome(c) {
  const all = Array.isArray(c.breaches) ? c.breaches.map((b) => b?.outcome).filter((o) => typeof o === "string") : [];
  if (c.can_approve_once === false) {
    const total = all.find((o) => o !== "per_action_exceeded");
    if (total) return total;
  }
  return all[0];
}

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
  const why = shown(c.reason_text);
  return {
    id: c.id,
    agent: str(c.subject),
    title: str(c.summary) ?? str(c.title) ?? str(c.action) ?? "",
    // On one line for lists, with its breaks on the card; none when nothing would show.
    reason: why === undefined ? undefined : oneLine(why),
    reasonLines: why === undefined ? undefined : asDrawn(why),
    tafAbout: str(c.taf_about),
    tafReason: str(c.taf_reason),
    outcome: reasonOutcome(c),
    expiresAt: str(c.expires_at),
    version: Number.isInteger(c.accounting_version) ? c.accounting_version : undefined,
    purchase: c.purchase !== undefined && c.purchase !== null,
    // KIFF's own rule first (`askable`, served on every held call: held, in time, approvable once, no install, not one only
    // the phone answers), then that the card read whole here. A hold without KIFF's yes offers no ask.
    // A hold whose reason draws nothing is Refuse only (table B's B2 rows): it's approved only as it's shown.
    approveOnce: c.askable === true && asksOnce(c) && why !== undefined,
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
  const path = `/v1/me/card-exceptions/${escaped(hold.id)}/reject`;
  const raw = await deviceSign(keyPair.privateKey, bytes(message), { method: "POST", path, answer: "reject" });
  const body = JSON.stringify({ next_step: null, signature: { signed_at: signedAt, value: rawToDERBase64(raw) } });
  const signature = await signatureHeader(keyPair.privateKey, { tenant: session.tenant, method: "POST", path, body });
  const res = await fetch(base + path, { method: "POST", headers: { authorization: "Bearer " + session.token, "content-type": "application/json", accept: "application/json", "kiff-device-signature": signature }, body });
  const data = await res.json().catch(() => null);
  return res.ok ? { ok: true } : { status: res.status, error: data?.error, words: str(data?.words) };
}
