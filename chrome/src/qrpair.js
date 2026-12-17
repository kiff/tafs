// Pairing by QR (docs/chrome.md, "Pairing by QR"). The side panel starts the pairing: it makes a lookup and a secret `S`,
// tells planque the lookup with its key and a proof under `S`, and shows both as a QR the owner's phone scans from inside
// tafs. planque never sees `S`. Once a phone claims the lookup, both ends work out the same short match code from `S` and
// both keys; the phone asks the owner whether this Chrome shows it before the fingerprint. A QR shown by someone else's
// Chrome (a phishing page) pairs nothing, because the owner's own side panel shows no code.

import { concat, hmac, sha256, sameBytes, fromB64u, b64u, publicSPKI } from "./crypto.js";
import { ALPHABET, checkConfirmation, oneTouchProof } from "./pairing.js";

export const QR_LABEL = Object.freeze({
  extProof: "tafs-chrome/qr-ext-proof/v1", // HMAC: this extension's key, the lookup and its KIFF offer, under S
  phoneProof: "tafs-chrome/qr-phone-proof/v1", // HMAC: the phone's key, the extension's and the lookup, under S
  match: "tafs-chrome/match/v1", // HMAC: both keys and the lookup, under S: the code both screens show
});

/** A QR's lookup: 13 characters of planque's alphabet, about 64 bits, never typed. The typed fallback's: 8. */
export const QR_LOOKUP_LENGTH = 13;
export const TYPED_LOOKUP_LENGTH = 8;

/**
 * `S` in planque's alphabet too (no look-alike characters, all in QR's alphanumeric set): 27 characters (about 132 bits) in
 * a QR, 17 (about 83 bits, today's code's secret) when typed. Never under 80 bits, so a proof planque stores can't be tried
 * offline.
 */
export const QR_SECRET_LENGTH = 27;
export const TYPED_SECRET_LENGTH = 17;

/** What the QR says: QR's alphanumeric characters only, so the code stays small (version 3). */
export const QR_PREFIX = "TAFS-PAIR:1:";

/** The match code's characters: planque's alphabet without S (it reads like 5), 29 in all. */
export const MATCH_ALPHABET = ALPHABET.replace("S", "");
export const MATCH_LENGTH = 4;

/** How long a QR is shown before a new one replaces it, and how long the side panel keeps making new ones. */
export const QR_REFRESH_MS = 60_000;
export const QR_SHOW_FOR_MS = 600_000;

function randomFrom(alphabet, n, random = crypto.getRandomValues.bind(crypto)) {
  // Rejection sampling, so each character is equally likely whatever the alphabet's length.
  const limit = 256 - (256 % alphabet.length);
  let out = "";
  while (out.length < n) {
    for (const b of random(new Uint8Array(n * 2))) {
      if (b < limit && out.length < n) out += alphabet[b % alphabet.length];
    }
  }
  return out;
}

/** A new pairing's lookup and secret: `{lookup, secret}`, QR-sized or, with `typed`, the fallback's. */
export function newPairingCode({ typed = false, random } = {}) {
  return {
    lookup: randomFrom(ALPHABET, typed ? TYPED_LOOKUP_LENGTH : QR_LOOKUP_LENGTH, random),
    secret: randomFrom(ALPHABET, typed ? TYPED_SECRET_LENGTH : QR_SECRET_LENGTH, random),
  };
}

/** The QR's text for a QR-sized code. */
export function qrText({ lookup, secret }) {
  return QR_PREFIX + lookup + "." + secret;
}

/** The QR's text read back, as the phone reads it: `{lookup, secret}`, or null when it isn't one of ours. */
export function readQRText(text) {
  const m = /^TAFS-PAIR:1:([2-9A-HJKMNP-TV-Z]{13})\.([2-9A-HJKMNP-TV-Z]{27})$/.exec(String(text || ""));
  return m ? { lookup: m[1], secret: m[2] } : null;
}

/** The typed fallback as the side panel shows it: the lookup and the secret run together (25 characters), in groups of four. */
export function typedText({ lookup, secret }) {
  return ((lookup + secret).match(/.{1,4}/g) || []).join("-");
}

/** What a phone without a camera reads from the typed fallback: `{lookup, secret}`, or null. Spaces and dashes anywhere. */
export function readTypedText(text) {
  const s = String(text || "").toUpperCase().replace(/[\s-]/g, "");
  if (s.length !== TYPED_LOOKUP_LENGTH + TYPED_SECRET_LENGTH) return null;
  const lookup = s.slice(0, TYPED_LOOKUP_LENGTH), secret = s.slice(TYPED_LOOKUP_LENGTH);
  if (![...lookup, ...secret].every((c) => ALPHABET.includes(c))) return null;
  return { lookup, secret };
}

const text = (s) => new TextEncoder().encode(s);

/** The extension's proof for a QR pairing: HMAC(S, label ‖ 0 ‖ its key's SPKI ‖ lookup ‖ its KIFF offer's text). */
export async function qrExtensionProof(secret, spki, lookup, kiffOffer = "") {
  return b64u(await hmac(secret, QR_LABEL.extProof, concat(spki, text(lookup), text(kiffOffer))));
}

/** Whether `phoneProof` is HMAC(S, label ‖ 0 ‖ the phone's key ‖ SHA-256 of ours ‖ lookup): the phone that claimed holds S. */
export async function checkQRPhoneProof(secret, spki, lookup, phoneKey, phoneProof) {
  if (typeof phoneKey !== "string" || typeof phoneProof !== "string" || !phoneKey || !phoneProof) return false;
  try {
    const want = await hmac(secret, QR_LABEL.phoneProof, concat(fromB64u(phoneKey), await sha256(spki), text(lookup)));
    return sameBytes(want, fromB64u(phoneProof));
  } catch {
    return false;
  }
}

/**
 * The code both screens show: HMAC(S, label ‖ 0 ‖ our SPKI ‖ the phone's key ‖ lookup), its first 8 bytes read as four
 * big-endian 16-bit numbers, each mod 29, in `MATCH_ALPHABET`. planque doesn't hold S, so it can't make both screens agree
 * on keys it swapped.
 */
export async function matchCode(secret, spki, phoneKey, lookup) {
  const mac = await hmac(secret, QR_LABEL.match, concat(spki, fromB64u(phoneKey), text(lookup)));
  let out = "";
  for (let i = 0; i < MATCH_LENGTH; i++) out += MATCH_ALPHABET[((mac[2 * i] << 8) | mac[2 * i + 1]) % MATCH_ALPHABET.length];
  return out;
}

/** The start's body for planque (`POST /v1/extension/pairings`): the lookup, this Chrome's key and proof, and the offer's rest. */
export async function qrStart(code, keyPair, { version, manifestHash, browser, os, kiffOffer = "", profileId = "" }) {
  const spki = await publicSPKI(keyPair.publicKey);
  return {
    lookup: code.lookup,
    key: b64u(spki),
    proof: await qrExtensionProof(code.secret, spki, code.lookup, kiffOffer),
    version,
    manifest_hash: manifestHash,
    browser,
    os,
    ...(profileId ? { profile_id: profileId } : {}),
    // One fingerprint for the pairing and KIFF's request, as a typed code's offer says it (pairing.js oneTouchProof).
    one_touch: true,
    one_touch_proof: await oneTouchProof(code.secret, spki, kiffOffer),
    ...(kiffOffer ? { kiff_offer: kiffOffer } : {}),
  };
}

/** How many fresh lookups a start tries when planque says one is taken (409) before it gives up. */
const START_TRIES = 3;

/**
 * Starts a pairing on planque: a fresh code, its start body, `POST /v1/extension/pairings`. A taken lookup (409) is
 * replaced by a new one, up to three times. A planque without QR pairing (404, 405) answers `{error: "qr_unsupported"}`,
 * and the side panel offers only the typed code from the phone, as before. On success `{code, key}`, where `key` is
 * the start's key text that the pairing is then read with.
 */
export async function startQRPairing({ fetchFn, api, keyPair, typed = false, offerFields, random }) {
  for (let i = 0; i < START_TRIES; i++) {
    const code = newPairingCode({ typed, random });
    const body = await qrStart(code, keyPair, offerFields);
    let res;
    try {
      res = await fetchFn(api + "/v1/extension/pairings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    } catch {
      return { error: "planque" };
    }
    if (res.status === 201 || res.status === 200) return { code, key: body.key };
    if (res.status === 409) continue;
    if (res.status === 404 || res.status === 405) return { error: "qr_unsupported" };
    if (res.status === 403) return { error: "not_released" };
    if (res.status === 429) return { error: "busy" };
    return { error: "planque" };
  }
  return { error: "planque" };
}

/**
 * Reads a started pairing (`GET /v1/extension/pairings/{lookup}?key=…`). `pending` is `{lookup, secret, key, phoneKey?}`:
 * `phoneKey` is the phone the match code was shown for. Answers:
 * - `{waiting: true}`: no phone has claimed it yet;
 * - `{claimed: true, phoneKey, match}`: a phone holding S claimed it; show `match`. A claim by another phone than the one
 *   whose code is shown is a failed pairing, never a new code;
 * - `{confirmed}`: the phone confirmed, for the same phone key the code was shown for, under its signature
 *   (`checkConfirmation`); `confirmed` is what that returns;
 * - `{error}`: "expired" (410, 404: a No on the phone, or the time ran out), "proof", or "planque".
 */
export async function readQRPairing({ fetchFn, api, pending, keyPair }) {
  let res;
  try {
    res = await fetchFn(api + "/v1/extension/pairings/" + pending.lookup + "?key=" + encodeURIComponent(pending.key));
  } catch {
    return { error: "planque" };
  }
  if (res.status === 202) return { waiting: true };
  if (res.status === 404 || res.status === 410) return { error: "expired" };
  if (!res.ok) return { error: "planque" };
  let answer;
  try {
    answer = await res.json();
  } catch {
    return { error: "planque" };
  }
  const spki = fromB64u(pending.key);
  const proofOK = (phoneKey, phoneProof) => checkQRPhoneProof(pending.secret, spki, pending.lookup, phoneKey, phoneProof);
  // A phone proof that fails is told to planque before anything else: it logs the lookup and the account (never a
  // proof) and ends the pairing (410), so a claimer without S can't keep the lookup until it expires.
  const refused = async () => {
    await fetchFn(api + "/v1/extension/pairings/" + pending.lookup + "/refused?key=" + encodeURIComponent(pending.key), { method: "POST" }).catch(() => {});
    return { error: "proof" };
  };
  if (answer && answer.claimed === true && answer.phone_sig === undefined) {
    if (pending.phoneKey && answer.phone_key !== pending.phoneKey) return refused();
    if (!(await proofOK(answer.phone_key, answer.phone_proof))) return refused();
    return {
      claimed: true,
      phoneKey: answer.phone_key,
      match: await matchCode(pending.secret, spki, answer.phone_key, pending.lookup),
      account: accountShown(answer.account),
    };
  }
  // A confirmation is taken only for the phone whose code this Chrome showed: the owner compared that code.
  if (!pending.phoneKey || !answer || answer.phone_key !== pending.phoneKey) return refused();
  // ...and only once the person at this Chrome pressed Pair. Whoever saw the QR (a shared screen, a photo) holds S and
  // could claim and confirm from their own account; they can't press Pair here. Until then the claim still shows.
  if (!pending.accepted) {
    if (!(await proofOK(answer.phone_key, answer.phone_proof))) return refused();
    return { claimed: true, phoneKey: answer.phone_key, match: await matchCode(pending.secret, spki, answer.phone_key, pending.lookup), account: accountShown(answer.account) };
  }
  const confirmed = await checkConfirmation(pending.secret, keyPair, answer, { phoneProofOK: proofOK });
  return confirmed ? { confirmed } : refused();
}

/**
 * The account a claim would pair this Chrome with, as planque names it from the claiming session (a masked address):
 * shown as text only, one line, at most 80 characters; anything else is not shown.
 */
export function accountShown(account) {
  if (typeof account !== "string") return null;
  const line = account.replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\u{e0000}-\u{e007f}]/gu, "").trim();
  return line && line.length <= 80 ? line : null;
}

/**
 * What the side panel does with a QR read (`qr_poll`'s answer), given whether a code is shown and when the QR was made:
 * - "paired": done;
 * - "match": show the match code, and stop changing the QR;
 * - "renew": an unclaimed QR is a minute old: a fresh start (new lookup, new S);
 * - "ended": the pairing is over: say why (`words`), and offer "Show a new code". Expired, turned down, a failed proof
 *   or ten minutes of QRs all end here, so a pairing is never tried again with the same S;
 * - "poll": read again in a moment.
 */
export function qrNext(read, { claimed, shownAt, firstAt, now }) {
  if (read.paired) return { step: "paired" };
  if (read.cancelled) return { step: "ended", words: "pair_qr_cancelled" };
  if (read.match) return { step: "match", match: read.match, account: read.account || null, accepted: !!read.accepted };
  if (read.error) {
    const words = read.error === "expired" || read.error === "none" ? "pair_error_qr_expired" : read.error === "proof" ? "pair_error_qr_proof" : "pair_error_" + read.error;
    return { step: "ended", words };
  }
  if (!claimed && now - shownAt >= QR_REFRESH_MS) return now - firstAt >= QR_SHOW_FOR_MS ? { step: "ended", words: null } : { step: "renew" };
  return { step: "poll" };
}

