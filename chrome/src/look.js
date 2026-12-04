// When a taf may see a picture of its page (a look), the same rule in the owner's Chrome as in planque's hosted browser
// (vectors/page-look.json): the agent stops before a picture could hold anything critical, and works from the page read
// instead. This file decides from the page as the extension read it; the picture itself is taken by shot.js.

import "./mask.js";
import { sensitive } from "./sites.js";

const flags = "i";
export const KINDS = Object.freeze({
  passwordAutocomplete: new RegExp("current-password|new-password", flags),
  cardAutocomplete: new RegExp("cc-number|cc-csc|cc-exp", flags),
  cardNames: new RegExp("card.?number|cardnumber|cardnum|cc.?num|cc-?number|cc[-_]?num|\\bcvc\\b|\\bcvv\\b|\\bcsc\\b|cvc|cvv|csc|card.?code|security.?code|expir|exp.?date|cc-?exp|pan\\b", flags),
  codeAutocomplete: new RegExp("one-time-code", flags),
  codeNames: new RegExp("\\botp\\b|otp|one.?time|verification.?code|\\btotp\\b|totp|\\b2fa\\b|2fa|\\bmfa\\b|mfa|sms.?code|auth.?code|passcode|pin\\b", flags),
});
export const PAYMENT_FRAMES = new RegExp("stripe|paypal|adyen|braintree|checkout\\.com|klarna|mollie|squareup|worldpay|payment|card|pay\\.google\\.com|apple\\.com/apple-pay", flags);

const str = (v) => (typeof v === "string" ? v : "");

/** A field's kind for sight: "password", "card", "code" or "" (both browsers' page-read rules joined). */
export function fieldKind(attrs = {}) {
  const auto = str(attrs.autocomplete);
  if (str(attrs.type).toLowerCase() === "password" || KINDS.passwordAutocomplete.test(auto)) return "password";
  const names = [attrs.name, attrs.id, attrs["aria-label"], attrs["data-elements"]].map(str).join(" ");
  if (KINDS.cardAutocomplete.test(auto) || KINDS.cardNames.test(names)) return "card";
  if (KINDS.codeAutocomplete.test(auto) || KINDS.codeNames.test(names)) return "code";
  return "";
}

/** Whether a frame takes a payment: its src, name and title, joined by spaces. */
export function paymentFrame(frame = {}) {
  return PAYMENT_FRAMES.test([frame.src, frame.name, frame.title].map(str).join(" "));
}

/** An IBAN that passes its mod-97 check, written with or without spaces or dashes, in either case. */
function iban(text) {
  for (const m of text.toUpperCase().matchAll(/\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{4}){2,7}(?:[ -]?[A-Z0-9]{1,4})?\b/g)) {
    const raw = m[0].replace(/[ -]/g, "");
    if (raw.length < 15 || raw.length > 34) continue;
    const moved = (raw.slice(4) + raw.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
    let rest = 0;
    for (const d of moved) rest = (rest * 10 + Number(d)) % 97;
    if (rest === 1) return true;
  }
  return false;
}

/** A secret key by its known prefix (Stripe, GitHub, Slack, AWS). */
const KEY_PREFIX = /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{8,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bxox[abprs]-[A-Za-z0-9-]{10,}|\bAKIA[0-9A-Z]{16}\b/;
/** A credential in an address: user info with a password. */
const URL_CREDENTIAL = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]+@/i;

/**
 * Text as a secret check reads it: NFKC (fullwidth digits and letters become plain ones), every character that draws
 * nothing taken out (zero-width spaces and joiners, the word joiner, a soft hyphen, the byte-order mark), and every run of
 * spaces, no-break and narrow ones included, one space. So a secret written to slip past a check is read as written plain.
 */
export function plainText(text) {
  return str(text).normalize("NFKC").replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "").replace(/[\s\u00A0\u2007\u202F]+/g, " ");
}

/** Whether shown text holds a secret: a full card number, an IBAN, a key, or a credential in an address, read as written
 *  and read plain (plainText), either one. */
export function secretInText(text) {
  const raw = str(text);
  return !!raw && (secretIn(raw) || secretIn(plainText(raw)));
}

function secretIn(t) {
  if (!t) return false;
  const mask = globalThis.TafsMask;
  if (mask.maskText(t) !== t) return true; // a card number (13 to 19 digits passing Luhn), as the read masks it
  if (mask.secretSpans(t).length > 0) return true; // a labelled secret, a bearer token, a long key
  return iban(t) || KEY_PREFIX.test(t) || URL_CREDENTIAL.test(t);
}

/**
 * The look for a page as the extension read it: `{look, covers}`. `look` is "" for a picture, else the first refusal that
 * holds (look_hidden, look_sensitive, look_uncovered, look_payment, look_code, look_secret_text, look_uncovered); `covers`
 * are the refs of every drawn password field and every other origin's frame, in the page's order. A sensitive site is
 * refused even when the owner allowed it.
 */
export function lookOf(page) {
  const fields = Array.isArray(page.fields) ? page.fields : [];
  const frames = Array.isArray(page.frames) ? page.frames : [];
  const kinds = fields.map((f) => fieldKind(f.attrs));
  const refuse = (look) => ({ look, covers: [] });
  if (page.hidden !== false) return refuse("look_hidden");
  if (sensitive(str(page.host))) return refuse("look_sensitive");
  if (page.loaded !== true) return refuse("look_uncovered");
  if (page.checkout || page.places_order || frames.some(paymentFrame) || kinds.includes("card")) return refuse("look_payment");
  if (kinds.includes("code")) return refuse("look_code");
  if (page.text_secret) return refuse("look_secret_text");
  if (page.measured !== true) return refuse("look_uncovered");
  const covers = [...fields.filter((f, i) => kinds[i] === "password").map((f) => f.ref), ...frames.filter((f) => f.same_origin === false).map((f) => f.ref)];
  return { look: "", covers };
}
