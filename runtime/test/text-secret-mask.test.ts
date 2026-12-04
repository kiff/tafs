import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// vectors/text-secret-mask.json: a secret in a page's text, masked the same by planque (internal/browser MaskShown) and
// the owner's Chrome. This is the reference walk the two are held to. Every rule reads the text folded one character
// for one (view), and what's masked is the text's own stretch. It reads an http address's credential only as far as the
// vector's cases need (user info, and a query parameter by its exact name); url-mask.json is that rule in full.
interface Case { name: string; text: string; label?: string; masked: string }
interface Vector { note: string; mask: string; credential_words: Record<string, string[]>; joined_languages: string[]; cases: Case[] }

const root = join(__dirname, "..", "..");
const vector = JSON.parse(readFileSync(join(root, "vectors", "text-secret-mask.json"), "utf8")) as Vector;

const fold = (s: string) => s.toLowerCase().replace(/[\p{Cf}\p{M}]/gu, "");

const words = Object.entries(vector.credential_words).flatMap(([lang, ws]) =>
  ws.map((w) => ({ word: fold(w), joined: vector.joined_languages.includes(lang) })),
);

/** A credential word is in s, folded: anywhere for a joined language's word, else after a non-letter. */
function credentialWordIn(s: string): boolean {
  const f = fold(s);
  return words.some(({ word, joined }) => {
    for (let at = f.indexOf(word); at >= 0; at = f.indexOf(word, at + 1)) {
      if (joined || at === 0 || !/\p{L}/u.test([...f.slice(0, at)].pop() ?? "")) return true;
    }
    return false;
  });
}

/** The line [from, to) is in, and the last line before it with anything on it. */
function linesAround(s: string, from: number, to: number): string {
  const start = s.lastIndexOf("\n", from - 1) + 1;
  const nl = s.indexOf("\n", to);
  const line = s.slice(start, nl < 0 ? s.length : nl);
  const prev = s.slice(0, Math.max(start - 1, 0)).split("\n").reverse().find((l) => l.trim() !== "");
  return prev === undefined ? line : prev + "\n" + line;
}

function ibanValid(s: string): boolean {
  if (s.length < 15 || s.length > 34) return false;
  const digits = [...(s.slice(4) + s.slice(0, 4))].map((c) => (/[0-9]/.test(c) ? c : String(c.charCodeAt(0) - 55))).join("");
  let r = 0;
  for (const d of digits) r = (r * 10 + Number(d)) % 97;
  return r === 1;
}

const KEY_PREFIX = new RegExp(
  String.raw`\b(?:(?:sk_live_|sk_test_|rk_live_|rk_test_|whsec_|AKIA|ASIA|ghp_|gho_|ghs_|ghu_|github_pat_|glpat-|xox[abposr]-|AIza|ya29\.|SG\.|eyJ[A-Za-z0-9_-]{8,}\.)[A-Za-z0-9_.-]{8,}` +
    String.raw`|sk-ant-[A-Za-z0-9_-]{20,}|sk-proj-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{40,}|npm_[A-Za-z0-9]{36,}|pypi-[A-Za-z0-9_-]{50,}` +
    String.raw`|hf_[A-Za-z0-9]{30,}|xapp-[0-9]-[A-Za-z0-9-]{20,}|shp(?:at|ss|ca|pa)_[A-Fa-f0-9]{32})`,
  "g",
);
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g;
const PEM = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$(?![\s\S]))/g;
const AUTH = /\b(?:bearer|basic|token)[\p{Zs}\t]+([A-Za-z0-9._~+/-]{8,}=*)/giu;
const SCHEME_USER_INFO = /\b[a-z][a-z0-9+.-]*:\/\/([^\s/?#@"'<>:]*:[^\s"'<>]*)@/gi;
const LABEL_WORDS =
  "password|passwd|pwd|passcode|pin|secret[_ -]?access[_ -]?key|secret|client[_ -]?secret|secret[_ -]?key|private[_ -]?key|api[_ -]?key|access[_ -]?key|access[_ -]?token|refresh[_ -]?token|auth[_ -]?token|token|cookie|session[_ -]?id";
// The name is a word alone, or ends an env-style name (its parts letters and digits, any empty, each followed by _), or
// ends a camelCase name (the word's first letter upper case after letters and digits; before pin and pwd, ones with a
// lower case letter among them, so SPIN= isn't S and PIN). JS has no inline flags, so the word is matched
// case-insensitively letter by letter, and the camelCase start case-sensitively.
const anyCase = (w: string) => w.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`);
const WORDS = LABEL_WORDS.split("|");
const SHORT_WORDS = ["pin", "pwd"];
const camelOf = (ws: string[]) => ws.map((w) => w[0].toUpperCase() + anyCase(w.slice(1))).join("|");
const CAMEL_WORDS = camelOf(WORDS.filter((w) => !SHORT_WORDS.includes(w)));
const CAMEL_SHORT = camelOf(SHORT_WORDS);
const NAME_PART = "[A-Za-z0-9]*_";
const LABELLED = new RegExp(
  `(^|[^A-Za-z0-9_])(?:(?:${NAME_PART})*(?:${anyCase(LABEL_WORDS)}|[A-Za-z0-9]+(?:${CAMEL_WORDS})|[A-Za-z0-9]*[a-z][A-Z0-9]*(?:${CAMEL_SHORT}))|(?:${NAME_PART})+${anyCase("pass")})` +
    `\\s*[:=]\\s*("[^"\\n]{4,}"|'[^'\\n]{4,}'|[^\\s"',;<>]{4,})`,
  "g",
);
const IBAN = /\b[A-Z]{2}[0-9]{2}(?:[ .-]?[A-Z0-9]){11,30}\b/gi;
const RUN = /[A-Za-z0-9_-]{32,}/g;
const URL_IN_TEXT = /\bhttps?:\/\/[^\s"'<>]+/gi;
const CREDENTIAL_FRAGMENT = /(access_token|id_token|token|code)=/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CREDENTIAL_PARAM = /^(token|access_token|id_token|refresh_token|auth|authorization|code|state|signature|sig|key|api_key|apikey|password|pass|passcode|pwd|pw|pin|secret|session|sessionid|sid|otp)$/i;

const tokenShaped = (v: string) => /[0-9]/.test(v) || v.endsWith("=") || (/[A-Z]/.test(v.slice(1)) && /[a-z]/.test(v.slice(1)));

/** An address with its user info removed, each credential parameter's value masked and a fragment carrying a token
 *  dropped (url-mask.json's rule), or null when it has none of them. */
function credentialAddress(raw: string, mask: string): string | null {
  const u = new URL(raw);
  let changed = u.username !== "" || u.password !== "";
  u.username = u.password = "";
  if (CREDENTIAL_FRAGMENT.test(u.hash.slice(1))) {
    changed = true;
    u.hash = "";
  }
  const query = u.search.slice(1).split("&").map((pair) => {
    const [name] = pair.split("=");
    if (pair.includes("=") && CREDENTIAL_PARAM.test(decodeURIComponent(name))) {
      changed = true;
      return `${name}=${encodeURIComponent(mask)}`;
    }
    return pair;
  });
  if (!changed) return null;
  return `${u.protocol}//${u.host}${u.pathname}${u.search ? "?" + query.join("&") : ""}${u.hash}`;
}

/** Unicode's decimal digit runs: a digit's value is its distance from its run's first, mod ten. */
function digitValue(c: string): number {
  if (!/\p{Nd}/u.test(c)) return -1;
  let cp = c.codePointAt(0)!;
  let zero = cp;
  while (zero > cp - 100 && /\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero--;
  return (cp - zero) % 10;
}

/** The text as every rule reads it, and for each of its UTF-16 units the index in the text of the character it came
 *  from: a format character or a mark dropped, a fullwidth letter and any decimal digit as ASCII, any space separator a
 *  space, line breaks kept. */
function view(s: string): { v: string; back: number[] } {
  let v = "";
  const back: number[] = [];
  for (let i = 0; i < s.length; ) {
    const cp = s.codePointAt(i)!;
    const c = String.fromCodePoint(cp);
    const n = c.length;
    let out = c;
    if (cp >= 0x80) {
      if (/[\p{Cf}\p{M}]/u.test(c)) out = "";
      else if (cp >= 0xff21 && cp <= 0xff3a) out = String.fromCharCode(65 + cp - 0xff21);
      else if (cp >= 0xff41 && cp <= 0xff5a) out = String.fromCharCode(97 + cp - 0xff41);
      else if (/\p{Zs}/u.test(c)) out = " ";
      else if (digitValue(c) >= 0) out = String(digitValue(c));
    }
    for (let k = 0; k < out.length; k++) back.push(i);
    v += out;
    i += n;
  }
  return { v, back };
}

/** The reference rule: each shape masked wherever it is, then a bare run only near a credential word. */
function maskSecrets(s: string, label: string, mask: string): string {
  const { v, back } = view(s);
  const spans: { from: number; to: number; with: string }[] = [];
  const add = (from: number, to: number, w: string) => {
    if (!spans.some((sp) => from < sp.to && sp.from < to)) spans.push({ from, to, with: w });
  };
  for (const m of v.matchAll(PEM)) add(m.index, m.index + m[0].length, mask);
  for (const m of v.matchAll(URL_IN_TEXT)) {
    let u = m[0].replace(/[.,;:!?)\]}]+$/, "");
    const end = m.index + u.length;
    // A password with / ? # or @ in it reads to the last @: cut the user info first, then read the rest.
    const info = new RegExp(SCHEME_USER_INFO.source, "i").exec(u);
    let cut = false;
    if (info && info.index === 0 && /[/?#@]/.test(info[1])) {
      u = u.slice(0, info[0].length - 1 - info[1].length) + u.slice(info[0].length);
      cut = true;
    }
    const w = credentialAddress(u, mask) ?? (cut ? u : null);
    if (w !== null) {
      add(m.index, end, w);
      continue;
    }
  }
  for (const m of v.matchAll(SCHEME_USER_INFO)) {
    const from = m.index + m[0].length - 1 - m[1].length;
    add(from, from + m[1].length, mask);
  }
  for (const re of [KEY_PREFIX, JWT]) for (const m of v.matchAll(re)) add(m.index, m.index + m[0].length, mask);
  for (const m of v.matchAll(AUTH)) {
    const from = m.index + m[0].length - m[1].length;
    if (tokenShaped(m[1])) add(from, from + m[1].length, mask);
  }
  for (const m of v.matchAll(LABELLED)) {
    const value = m[2];
    const from = m.index + m[0].length - value.length;
    if (!/^https?:\/\//i.test(value)) add(from, from + value.length, mask);
  }
  for (const m of v.matchAll(IBAN)) {
    const chars = [...m[0]].map((c, i) => ({ c: c.toUpperCase(), end: m.index + i + 1 })).filter(({ c }) => /[A-Z0-9]/.test(c));
    for (let n = Math.min(chars.length, 34); n >= 15; n--) {
      const end = chars[n - 1].end;
      if (end < v.length && /[A-Za-z0-9]/.test(v[end])) continue;
      const id = chars.slice(0, n).map(({ c }) => c).join("");
      if (ibanValid(id)) {
        add(m.index, end, "•••• " + id.slice(-4));
        break;
      }
    }
  }
  for (const m of v.matchAll(RUN)) {
    const run = m[0];
    if (UUID.test(run) || !/[0-9]/.test(run) || !/[A-Za-z]/.test(run)) continue;
    if (credentialWordIn(label + "\n" + linesAround(v, m.index, m.index + run.length))) add(m.index, m.index + run.length, mask);
  }
  spans.sort((a, b) => a.from - b.from);
  let out = "";
  let at = 0;
  for (const sp of spans) {
    // The text's own stretch: from the first unit's character to the end of the last one's, dropped characters inside.
    const from = back[sp.from];
    const last = back[sp.to - 1];
    out += s.slice(at, from) + sp.with;
    at = last + String.fromCodePoint(s.codePointAt(last)!).length;
  }
  return out + s.slice(at);
}

describe("text-secret-mask.json", () => {
  it("masks each case as the vector says", () => {
    for (const c of vector.cases) {
      expect(maskSecrets(c.text, c.label ?? "", vector.mask), c.name).toBe(c.masked);
    }
  });

  it("pins both what is masked and what stays as written", () => {
    expect(vector.cases.some((c) => c.masked !== c.text)).toBe(true);
    expect(vector.cases.some((c) => c.masked === c.text)).toBe(true);
    expect(new Set(vector.cases.map((c) => c.name)).size).toBe(vector.cases.length);
  });

  it("has credential words in every language an app ships in", () => {
    const xc = JSON.parse(readFileSync(join(root, "ios", "Tafs", "Localizable.xcstrings"), "utf8")) as { strings: Record<string, { localizations?: Record<string, unknown> }> };
    const ios = new Set(Object.values(xc.strings).flatMap((s) => Object.keys(s.localizations ?? {})));
    const chrome = readdirSync(join(root, "chrome", "_locales")).map((l) => l.replace("_", "-"));
    const byWords = new Set(Object.keys(vector.credential_words));
    // The extension writes Serbian as sr, the apps as sr-Latn, and Portuguese as pt-PT beside pt-BR.
    const named = (l: string) => ({ sr: "sr-Latn", "pt-PT": "pt", "zh-TW": "zh-Hant" })[l] ?? l;
    for (const lang of [...ios, ...chrome].map(named)) {
      expect(byWords.has(lang), lang).toBe(true);
      expect(vector.credential_words[lang].length, lang).toBeGreaterThan(0);
    }
    for (const lang of vector.joined_languages) expect(byWords.has(lang), lang).toBe(true);
  });

  it("finds every credential word beside a key-shaped run, alone and as a field's label", () => {
    const run = "AbCdEf0123456789AbCdEf0123456789xy";
    for (const [lang, ws] of Object.entries(vector.credential_words)) {
      for (const w of ws) {
        expect(maskSecrets(`${w}: ${run}`, "", vector.mask), `${lang} ${w}`).not.toContain(run);
        expect(maskSecrets(run, w, vector.mask), `${lang} ${w} as a label`).toBe(vector.mask);
      }
    }
  });
});
