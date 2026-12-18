// The AI-data consent (docs/web.md, "The AI-data consent"; tafs-macos docs/coach.md): before anything a person writes reaches
// the model, they allow it once, on tafs cloud's own screen. A message refused for want of it (`ai_consent_required`) opens
// that screen; Allow sends the version of the words that were read, then the message; Not now sends nothing.

import { cloudGet, cloudSend } from "./cloud.js";

/** tafs cloud's consent as the screen draws it, or undefined when it has no words (then it's no screen, only a failure). */
export function consentScreen(consent) {
  const words = consent?.words;
  if (!consent || typeof consent.version !== "string" || !words || typeof words.title !== "string" || !Array.isArray(words.lines)) return undefined;
  const lines = words.lines.filter((l) => typeof l === "string" && l);
  if (!lines.length || typeof words.allow !== "string" || typeof words.not_now !== "string") return undefined;
  return { version: consent.version, title: words.title, lines, allow: words.allow, notNow: words.not_now };
}

/**
 * What's new, for a yes given to an earlier version (`upgrade`): the same screen, with what's new above the current
 * version's lines. Allow answers the current version; Not now keeps the yes as it is. Undefined when there's nothing new
 * to show, or its words don't read.
 */
export function upgradeScreen(consent) {
  const screen = consentScreen(consent);
  const u = consent?.upgrade;
  if (!screen || consent.given !== true || !u || typeof u.whats_new !== "string" || !u.whats_new || !Array.isArray(u.lines)) return undefined;
  const lines = u.lines.filter((l) => typeof l === "string" && l);
  return lines.length ? { ...screen, whatsNew: u.whats_new, lines } : undefined;
}

/** What's new for this person now (`GET /v1/me/ai-consent`), or undefined. */
export async function readUpgrade(ctx) {
  const r = await cloudGet({ ...ctx, path: "/v1/me/ai-consent" });
  return r.status === 200 ? upgradeScreen(r.data?.consent) : undefined;
}

/**
 * Not now on what's new (`POST /v1/me/ai-consent/upgrade-seen {version}`), kept by tafs cloud for the person, so no
 * device asks again: `{seen: true}`, or `{screen}` when the words changed since (409; undefined when nothing is new any
 * more), or `{status}` for anything else.
 */
export async function upgradeSeen(ctx, version) {
  const r = await cloudSend({ ...ctx, method: "POST", path: "/v1/me/ai-consent/upgrade-seen", body: { version } });
  if (r.status === 200) return { seen: true };
  if (r.status === 409) return { status: 409, screen: upgradeScreen(r.data?.consent) };
  return { status: r.status };
}

/** The consent screen for this person now (`GET /v1/me/ai-consent`), or undefined. */
export async function readConsent(ctx) {
  const r = await cloudGet({ ...ctx, path: "/v1/me/ai-consent" });
  return r.status === 200 ? consentScreen(r.data?.consent) : undefined;
}

/**
 * They allow it, to the version they read: `{given: true}`, or `{screen}` with the words again when they changed since
 * (409), or `{status}` for anything else.
 */
export async function allow(ctx, version) {
  const r = await cloudSend({ ...ctx, method: "POST", path: "/v1/me/ai-consent", body: { version } });
  if (r.status === 200 && r.data?.consent?.given === true) return { given: true };
  if (r.status === 409) return { status: 409, screen: consentScreen(r.data?.consent), upgrade: upgradeScreen(r.data?.consent) };
  return { status: r.status };
}

/**
 * Account's AI use row (tafs-macos AccountRows.swift, `AIConsentRow`): given, with tafs cloud's "given" line and Withdraw;
 * not given, its title opening the screen. Undefined when its words don't read (then there's no row).
 */
export function consentRow(consent) {
  const screen = consentScreen(consent);
  const words = consent?.words;
  if (!screen || typeof words.given !== "string") return undefined;
  return { given: consent.given === true, screen, words: { title: screen.title, given: words.given, withdraw: typeof words.withdraw === "string" ? words.withdraw : "" } };
}

/** Account's AI use row for this person now (`GET /v1/me/ai-consent`): `{row}`, or `{status}`. */
export async function readConsentRow(ctx) {
  const r = await cloudGet({ ...ctx, path: "/v1/me/ai-consent" });
  return r.status === 200 ? { row: consentRow(r.data?.consent) } : { status: r.status };
}

/**
 * Withdraw (`DELETE /v1/me/ai-consent`): from now on nothing they write reaches the model until they allow it again.
 * `{withdrawn: true, row}` with the row as tafs cloud reads it after (none when that read fails: the withdrawal stands
 * all the same), or `{status}` when tafs cloud didn't take it.
 */
export async function withdraw(ctx) {
  const r = await cloudSend({ ...ctx, method: "DELETE", path: "/v1/me/ai-consent" });
  if (r.status !== 200 && r.status !== 204) return { status: r.status };
  const after = await readConsentRow(ctx).catch(() => ({}));
  return { withdrawn: true, row: after.row };
}
