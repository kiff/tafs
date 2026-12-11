// Words tafs cloud serves (GET /v1/app/words?lang=: {lang, version, lines}), laid over the extension's own lines one at a
// time (docs/chrome.md, "Served words"). A served line is taken only where vectors/served-words.json says it may: the key
// is one of the extension's lines and isn't held (held.json), the served line has its shape (a plain line, or a count with
// exactly its forms), its placeholders token for token, and nothing it doesn't have (a control, format or direction
// character, markup, a link, an address or a phone number). Anything else keeps the extension's own line for that line
// alone. The catalogs are the floor: whatever a kept pack holds, the panel opens with its own words.
//
// Served words are data, never code: a line is drawn as text, as the catalog's are (`script-src 'self'` stays).

import { KEYS, COUNT_FORMS, FOLDERS, HELD } from "./wordkeys.js";
import { CLOUD } from "./coach.js";

// The patterns are app/strings/served.py's, the reference every app's reader runs vectors/served-words.json against.
// Python's `\w`, `\d` and `\s` read Unicode, so here they're written with Unicode properties under the `u` flag.
const PLACEHOLDER = /\{[^{}]*\}/gu;
const MARKUP = /\[[^\]]*\]\([^)]*\)|<\s*\/?\s*[A-Za-z!][^>]*>?|&(?:[A-Za-z][A-Za-z0-9]*|#[0-9]+|#[xX][0-9A-Fa-f]+);/gu;
const EMAIL = /[^\s@<>()[\]]+@[^\s@<>()[\]]+\.[^\s@<>()[\]]+/gu;
const URL_ADDRESS = /(?:[A-Za-z][A-Za-z0-9+.-]*:\/\/|www\.)[^\s<>()[\]]+/giu;
const DOMAIN = /(?<![\p{L}\p{N}_@.-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,24}(?![\p{L}\p{N}_@-])/gu;
const PHONE = /\+?\p{Nd}(?:[\s().-]*\p{Nd}){6,}/gu;
// What doesn't show as text: controls, format and direction characters, and the line and paragraph separators.
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const HIDDEN_ALL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
const BLANK = /[\s\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/** Whether a key is held: in a held feature, under a held prefix, or held by name (held.json). */
export function isHeld(key, rules = HELD) {
  return rules.files.includes(key.split(".", 1)[0]) || rules.prefixes.some((p) => key.startsWith(p)) || rules.keys.includes(key);
}

const all = (re, text) => text.match(re) || [];

function hidden(text) {
  return new Set(all(HIDDEN_ALL, text));
}

/** What in a line could take a person somewhere: its markup, web and e-mail addresses, domains and phone numbers. */
function links(text) {
  const found = new Set([...all(MARKUP, text), ...all(URL_ADDRESS, text), ...all(EMAIL, text)]);
  const bare = text.replace(URL_ADDRESS, " ").replace(EMAIL, " ");
  for (const d of all(DOMAIN, bare)) found.add(d.toLowerCase());
  for (const p of all(PHONE, bare)) found.add("tel:" + p.replace(/\P{Nd}/gu, ""));
  return found;
}

function shows(text) {
  for (const c of text) if (!BLANK.test(c)) return true;
  return false;
}

const subset = (a, b) => [...a].every((x) => b.has(x));

/** Whether one served form may stand for the extension's same form. */
export function formUsable(built, served) {
  if (typeof served !== "string" || !shows(served)) return false;
  const want = all(PLACEHOLDER, built).sort();
  const got = all(PLACEHOLDER, served).sort();
  if (want.length !== got.length || want.some((p, i) => p !== got[i])) return false;
  if (HIDDEN.test(served) && !subset(hidden(served), hidden(built))) return false;
  return subset(links(served), links(built));
}

const isForms = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** Whether the extension shows `served` for a key whose own line is `built` (null: the key isn't one of its lines). */
export function usable(built, served, held = false) {
  if (built === null || built === undefined || held) return false;
  if (isForms(built)) {
    if (!isForms(served)) return false;
    const want = Object.keys(built).sort();
    const got = Object.keys(served).sort();
    return want.length === got.length && want.every((f, i) => f === got[i]) && want.every((f) => formUsable(built[f], served[f]));
  }
  return typeof served === "string" && formUsable(built, served);
}

/** A catalog entry's own line, as app/strings writes it: Chrome's `$NAME$` read back as `{name}`, and `$$` as `$`. */
export function ownLine(entry) {
  if (!entry || typeof entry.message !== "string") return null;
  const names = new Map(Object.keys(entry.placeholders || {}).map((n) => [n.toUpperCase(), n]));
  return entry.message.replace(/\$\$|\$([A-Za-z0-9_]+)\$/g, (m, n) => (m === "$$" ? "$" : names.has(n.toUpperCase()) ? "{" + names.get(n.toUpperCase()) + "}" : m));
}

/** Each placeholder's place among the values a caller passes (`$1`, `$2`…), from a catalog entry. */
function places(entry) {
  const out = {};
  for (const [n, p] of Object.entries((entry && entry.placeholders) || {})) {
    const at = /^\$(\d+)$/.exec(p && p.content);
    if (at) out[n] = Number(at[1]) - 1;
  }
  return out;
}

const PLURAL = ["zero", "one", "two", "few", "many", "other"];

/**
 * The served lines the extension takes, by its own name for each (a count as its six `_zero` … `_other` names): `pack` laid
 * over `catalog` (the language's messages.json) for `lang`. A pack for another language, or not a pack, gives none.
 */
export function servedOver(pack, catalog, lang, map = { KEYS, COUNT_FORMS, HELD }) {
  const out = new Map();
  if (!pack || pack.lang !== lang || !isForms(pack.lines) || !isForms(catalog)) return out;
  for (const [name, key] of Object.entries(map.KEYS)) {
    if (!Object.hasOwn(pack.lines, key)) continue;
    const served = pack.lines[key];
    const forms = (map.COUNT_FORMS[lang] || {})[name];
    let built = null;
    if (forms) {
      built = {};
      for (const f of forms) built[f] = ownLine(catalog[name + "_" + f]);
      if (Object.values(built).some((l) => l === null)) built = null;
    } else {
      built = ownLine(catalog[name]);
    }
    if (!usable(built, served, isHeld(key, map.HELD))) continue;
    if (forms) {
      const at = places(catalog[name + "_other"]);
      // As the catalog writes a count: a form the language lacks reads as its "other".
      for (const f of PLURAL) out.set(name + "_" + f, { text: Object.hasOwn(served, f) ? served[f] : served.other, at });
    } else {
      out.set(name, { text: served, at: places(catalog[name]) });
    }
  }
  return out;
}

/** A taken line with the caller's values in its placeholders, as chrome.i18n.getMessage fills them; null when not taken. */
export function sayServed(lines, name, subs = []) {
  const line = lines.get(name);
  if (!line) return null;
  const values = Array.isArray(subs) ? subs : [subs];
  return line.text.replace(/\{([a-z][a-z0-9_]*)\}/g, (m, n) => (Object.hasOwn(line.at, n) ? String(values[line.at[n]] ?? "") : m));
}

// --- The pack kept between opens, and asking tafs cloud for a new one ---

/** The most of a pack read or kept: an answer past it is refused, unread. */
export const MOST_BYTES = 4 * 1024 * 1024;
/** How often the panel asks: at most once an hour, whatever opens it. */
export const ASK_EVERY_MS = 60 * 60 * 1000;
/** How long one ask may take. */
export const ASK_WITHIN_MS = 20 * 1000;
/** Where a language's pack is kept, in chrome.storage.local: tafs cloud's words, the same for everyone, never the person's. */
export const keptKey = (lang) => "served_words:" + lang;
const localStorageArea = () => globalThis.chrome.storage.local;

export const askPath = (lang) => "/v1/app/words?lang=" + encodeURIComponent(lang);

/** Whether to ask now: never asked, an hour gone since, or a clock set back (so a wrong clock never stops the asking). */
export function due(kept, now) {
  const last = kept && Number.isFinite(kept.askedAt) ? kept.askedAt : null;
  return last === null || now - last >= ASK_EVERY_MS || now < last;
}

/** A pack as tafs cloud answers it, for `lang`: `{lang, version, lines}`, else null. */
export function readPack(value, lang) {
  if (!isForms(value) || value.lang !== lang || typeof value.version !== "string" || !value.version || !isForms(value.lines)) return null;
  return { lang: value.lang, version: value.version, lines: value.lines };
}

/**
 * What to keep after tafs cloud's answer: a 200 that is a pack for `lang` replaces the kept one whole; a 304, or anything
 * else, keeps it. Either way the time of the ask is kept, so the next ask waits its hour.
 */
export function answered(kept, lang, status, body, now) {
  const before = kept && readPack(kept, lang);
  if (status === 200 && typeof body === "string" && body.length <= MOST_BYTES) {
    let value = null;
    try {
      value = JSON.parse(body);
    } catch {
      value = null;
    }
    const pack = readPack(value, lang);
    if (pack) return { ...pack, askedAt: now };
  }
  return before ? { ...before, askedAt: now } : { askedAt: now };
}

/**
 * Asks tafs cloud for `lang`'s pack when it's due and keeps the answer for the next open: nothing on screen changes under
 * the person. No session goes with it, no redirect is followed, and an answer past MOST_BYTES isn't read. Never throws.
 */
export async function askServed(lang, storage = localStorageArea(), fetchWith = fetch, now = Date.now()) {
  try {
    const key = keptKey(lang);
    const kept = (await storage.get(key))[key];
    if (!due(kept, now)) return "not_due";
    const pack = kept && readPack(kept, lang);
    const headers = { accept: "application/json" };
    if (pack) headers["if-none-match"] = '"' + pack.version + '"';
    let status = 0;
    let body = null;
    try {
      const res = await fetchWith(CLOUD + askPath(lang), { headers, credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(ASK_WITHIN_MS) });
      status = res.status;
      const size = Number(res.headers.get("content-length"));
      if (status === 200 && !(size > MOST_BYTES)) {
        const bytes = await res.arrayBuffer();
        if (bytes.byteLength <= MOST_BYTES) body = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      }
    } catch {
      status = 0;
    }
    await storage.set({ [key]: answered(kept, lang, status, body, now) });
    return status;
  } catch {
    return "failed";
  }
}

/**
 * The served lines the panel opens with: the pack kept for its language, laid over its own catalog. None when nothing is
 * kept or anything can't be read: the catalog's words, as before. Never throws.
 */
export async function openServed(lang, ownCatalog, storage = localStorageArea()) {
  try {
    const key = keptKey(lang);
    const pack = readPack((await storage.get(key))[key], lang);
    if (!pack) return new Map();
    return servedOver(pack, await ownCatalog(FOLDERS[lang] || "en"), lang);
  } catch {
    return new Map();
  }
}
