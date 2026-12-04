import { createHash, timingSafeEqual } from "node:crypto";

/**
 * planque's read of an account's picture yes (consent v3's "Not now", docs/accounts.md): whether a browser connection
 * in the owner's Chrome may take screenshots, read by planque before it words the grant and again before each step that
 * would picture. It's planque's own key, held in tafs cloud's secret (part `planque_pictures`), and it opens this one
 * route: any other route reads it as an unknown bearer, and this route takes no other caller. The answer is
 * `{pictures}` and nothing else.
 */

/** A key shorter than this is never taken: a part set by mistake (`""`, `"x"`) opens nothing. */
export const MIN_KEY_LENGTH = 32;
/** A key's characters: a token's (base64, base64url or hex, and `_`), so a JSON value pasted whole is never one. */
const KEY_CHARS = /^[A-Za-z0-9_\-.~+/=]+$/;
/** At most this many keys are taken at once: the one in use and the next, while planque moves to it. */
export const MAX_KEYS = 2;

/**
 * The keys a part holds: one key as text, or a list of up to MAX_KEYS (the one in use and the next). Anything else, a
 * key too short or with a character a token doesn't have, or more than MAX_KEYS, holds none, so the route answers 503 and planque reads no.
 */
export function picturesKeys(raw: string | undefined): string[] {
  if (raw === undefined) return [];
  const text = raw.trim();
  let keys: unknown = text;
  if (text.startsWith("[")) {
    try { keys = JSON.parse(text); } catch { return []; }
  }
  const list = Array.isArray(keys) ? keys : [keys];
  if (list.length === 0 || list.length > MAX_KEYS) return [];
  if (!list.every((k): k is string => typeof k === "string" && k.length >= MIN_KEY_LENGTH && KEY_CHARS.test(k))) return [];
  return list;
}

/** Whether `given` is one of `keys`, compared in constant time over their hashes, so a length says nothing. */
export function isPicturesKey(given: string | undefined, keys: readonly string[]): boolean {
  if (!given) return false;
  const got = createHash("sha256").update(given).digest();
  let found = false;
  // Every key is compared, so the time doesn't say which one matched.
  for (const k of keys) if (timingSafeEqual(got, createHash("sha256").update(k).digest())) found = true;
  return found;
}

/** A tenant as planque names one in the path: letters, digits, `_` and `-`, at most 64. */
export function picturesTenant(part: string | undefined): string | undefined {
  if (part === undefined) return undefined;
  let t: string;
  try { t = decodeURIComponent(part); } catch { return undefined; }
  return /^[A-Za-z0-9_-]{1,64}$/.test(t) ? t : undefined;
}
