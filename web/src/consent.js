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
  if (r.status === 409) return { screen: consentScreen(r.data?.consent) };
  return { status: r.status };
}
