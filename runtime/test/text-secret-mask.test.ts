import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// vectors/text-secret-mask.json: a secret in a page's text, masked the same by planque (internal/browser MaskShown) and
// the owner's Chrome. This is the reference walk the two are held to. Every rule reads the text folded one character
// for one (view), and what's masked is the text's own stretch. It reads an http address's credential only as far as the
// vector's cases need (user info, and a query parameter by its exact name); url-mask.json is that rule in full.
interface Case { name: string; text: string; label?: string; masked: string }
interface Vector {
  note: string;
  mask: string;
  credential_words: Record<string, string[]>;
  joined_languages: string[];
  password_words: Record<string, string[]>;
  password_is: Record<string, string[]>;
  pin_words: Record<string, string[]>;
  pin_is: Record<string, string[]>;
  cases: Case[];
}

const root = join(__dirname, "..", "..");
const vector = JSON.parse(readFileSync(join(root, "vectors", "text-secret-mask.json"), "utf8")) as Vector;

const fold = (s: string) => s.toLowerCase().replace(/\u03c2/g, "\u03c3").replace(/[\p{Cf}\p{M}]/gu, "");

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

/** The text lower-cased one character for one: a character whose lower case is longer (İ) is kept as it is, unless
 *  dropping its marks makes it one again (İ as i). */
function lowered(v: string): string {
  let out = "";
  for (const c of v) {
    const l = fold(c);
    out += l.length === c.length ? l : c;
  }
  return out;
}

// A password stated in prose ("Your temporary password is Xy7kq2Lm", "Mot de passe : Xy7kq2Lm", "パスワードは Xy7kq2Lm
// です", "Your password has been reset to Xy7kq2Lm", "Password" or "is:" and the value alone on a later line), and a PIN
// ("Your PIN is 4821"). Each word is read with the "is" words of every language that lists it (for a PIN word, its
// language's PIN "is" words too), longest first.
function statedEntries(table: Record<string, string[]>, pinIs: Record<string, string[]> | null) {
  return [...new Set(Object.values(table).flat().map(fold))].map((word) => {
    const langs = Object.entries(table).filter(([, ws]) => ws.some((w) => fold(w) === word)).map(([l]) => l);
    const is = [...new Set(langs.flatMap((l) => [...vector.password_is[l], ...(pinIs ? pinIs[l] : [])].map(fold)))];
    return { word, joined: langs.some((l) => vector.joined_languages.includes(l)), is: is.sort((a, b) => b.length - a.length), pin: !!pinIs };
  });
}
const passwordWords = [...statedEntries(vector.password_words, null), ...statedEntries(vector.pin_words, vector.pin_is)];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SP = "[ \\t]";
const COLON = "[:\uff1a\u17d6\u055d]";
const PUNCT = "[:\uff1a\u17d6\u055d=\\-\u2013\u2014]";
const LINE_PUNCT = "[:\uff1a\u17d6\u055d\\-\u2013\u2014]";
/** k words of letters, each after one or more spaces. */
const extra = (k: number) => (k ? `(?:${SP}+\\p{L}+){${k}}` : "");
/** The joiners after a password word, in the order they're tried; `line` asks for the value alone on its line. Each
 *  punctuation or "is" joiner is tried with its value on the same line, then alone on a later one. */
function joiners(joined: boolean, is: string[]): { re: RegExp; line: boolean }[] {
  const I = is.map(esc).join("|");
  const after = `${SP}*(?:${COLON}${SP}*)?`;
  const ahead = joined ? "" : `(?=[ \\t\\r\\n\u2028\u2029]|${COLON})`;
  // A line break is LF, CR, U+2028 or U+2029, each one; CR LF reads as a break and a blank line.
  const BR = "[\\r\\n\u2028\u2029]";
  const NL = `${BR}(?:${SP}*${BR})*${SP}*`;
  const ks = [0, 1, 2, 3];
  const both = (src: string): [string, boolean][] => [[src, false], [src + NL, true]];
  const list: [string, boolean][] = [
    ...ks.flatMap((k) => both(`${extra(k)}${SP}*${PUNCT}${SP}*`)),
    ...(I ? ks.flatMap((k) => both(`${extra(k)}${k || !joined ? `${SP}+` : `${SP}*`}(?:${I})${ahead}${after}`)) : []),
    [joined ? `${SP}*` : `${SP}+`, false],
    [`${SP}*(?:${LINE_PUNCT}${SP}*)?${NL}`, true],
  ];
  return list.map(([src, line]) => ({ re: new RegExp(src, "uy"), line }));
}
const QUOTES = "\"'`\u201c\u201d\u2018\u2019\u00ab\u00bb\u201e\u300c\u300d";
const VALUE = /[!#-&(-;=?-_a-~]+/y;
const passwordShaped = (p: string) =>
  (p.length >= 6 && /[0-9]/.test(p)) || (p.length >= 8 && (p.slice(1).match(/[A-Z]/g) ?? []).length >= 2 && /[a-z]/.test(p));

/** The value at q in the view, or null: an optional opening quote, then a run of ASCII (no quotes or <>), less trailing
 *  sentence marks, password-shaped and neither an address nor starting with //; with `line`, nothing but a closing quote and spaces after it. */
function statedValue(v: string, q: number, line: boolean, pin = false): [number, number] | null {
  if (q < v.length && QUOTES.includes(v[q])) q++;
  VALUE.lastIndex = q;
  const m = VALUE.exec(v);
  if (!m) return null;
  const end = q + m[0].length;
  const value = m[0].replace(/[.,;:!?)\]}]+$/, "");
  // An address, or the rest of one after its scheme (https: read as a word and a colon), is not a password.
  if (!(pin ? /^[0-9]{4,8}$/.test(value) : passwordShaped(value)) || /^(?:https?:)?\/\//i.test(value)) return null;
  if (line && !new RegExp(`^[${QUOTES}]?[ \\t]*(?:[\\r\\n\u2028\u2029]|$)`).test(v.slice(end))) return null;
  return [q, q + value.length];
}

/** Each password stated in prose, as [from, to) in the view, in order. */
function statedPasswords(v: string): [number, number][] {
  const lv = lowered(v);
  const found: [number, number][] = [];
  for (const { word, joined, is, pin } of passwordWords) {
    const alts = joiners(joined, is);
    for (let at = lv.indexOf(word); at >= 0; at = lv.indexOf(word, at + 1)) {
      const p = at + word.length;
      if (!joined && at > 0 && /\p{L}/u.test([...lv.slice(Math.max(0, at - 2), at)].pop() ?? "")) continue;
      if (!joined && p < lv.length && /\p{L}/u.test(String.fromCodePoint(lv.codePointAt(p)!))) continue;
      for (const { re, line } of alts) {
        re.lastIndex = p;
        const m = re.exec(lv);
        if (!m) continue;
        const span = statedValue(v, p + m[0].length, line, pin);
        if (span) {
          found.push(span);
          break;
        }
      }
    }
  }
  return found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/** The line [from, to) is in, and the last line before it with anything on it. */
function linesAround(s: string, from: number, to: number): string {
  // A line break is LF, CR, U+2028 or U+2029.
  const isBreak = (c: string) => /[\r\n\u2028\u2029]/.test(c);
  let start = from;
  while (start > 0 && !isBreak(s[start - 1])) start--;
  let end = to;
  while (end < s.length && !isBreak(s[end])) end++;
  const line = s.slice(start, end);
  const prev = s.slice(0, Math.max(start - 1, 0)).split(/[\r\n\u2028\u2029]/).reverse().find((l) => l.trim() !== "");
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
const AUTH = /\b(?:bearer|basic|token)\s+([A-Za-z0-9._~+/-]{8,}=*)/giu;
const SCHEME_USER_INFO = /\b[a-z][a-z0-9+.-]*:\/\/([^\s/?#@"'<>:]*:[^\s"'<>]*)@/gi;
const LABEL_WORDS =
  "password|passwd|pwd|passcode|pin|secret[_ -]?access[_ -]?key|secret|client[_ -]?secret|secret[_ -]?key|private[_ -]?key|api[_ -]?key|access[_ -]?key|access[_ -]?token|refresh[_ -]?token|auth[_ -]?token|token|cookie|session[_ -]?id";
// The name is a word alone, or ends an env-style name (its parts letters and digits, any empty, each followed by _), or
// ends a camelCase name (the word's first letter upper case after letters and digits; before pin and pwd, ones with a
// lower case letter among them, so SPIN= isn't S and PIN). JS has no inline flags, so the word is matched
// case-insensitively letter by letter, and the camelCase start case-sensitively.
// As planque's (?i) folds: s is also ſ (U+017F) and k the Kelvin sign (U+212A), in the words and the env-style parts.
const anyCase = (w: string) => w.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}${c === "s" ? "\u017f" : c === "k" ? "\u212a" : ""}]`);
const WORDS = LABEL_WORDS.split("|");
const SHORT_WORDS = ["pin", "pwd"];
const camelOf = (ws: string[]) => ws.map((w) => w[0].toUpperCase() + anyCase(w.slice(1))).join("|");
const CAMEL_WORDS = camelOf(WORDS.filter((w) => !SHORT_WORDS.includes(w)));
const CAMEL_SHORT = camelOf(SHORT_WORDS);
const NAME_PART = "[A-Za-z0-9\u017f\u212a]*_";
const LABELLED = new RegExp(
  `(^|[^A-Za-z0-9_\u017f\u212a])(?:(?:${NAME_PART})*(?:${anyCase(LABEL_WORDS)}|[A-Za-z0-9]+(?:${CAMEL_WORDS})|[A-Za-z0-9]*[a-z][A-Z0-9]*(?:${CAMEL_SHORT}))|(?:${NAME_PART})+${anyCase("pass")})` +
    `\\s*[:=]\\s*("[^"\\n]{4,}"[^\\s"',;<>]*|'[^'\\n]{4,}'[^\\s"',;<>]*|[^\\s"',;<>]{4,})`,
  "g",
);
const IBAN = /\b[A-Z]{2}[0-9]{2}(?:[ .-]?[A-Z0-9]){11,30}\b/gi;
const RUN = /[A-Za-z0-9_-]{32,}/g;
const URL_IN_TEXT = /\bhttps?:\/\/[^\s"'<>]+/gi;
const CREDENTIAL_FRAGMENT = /(access_token|id_token|token|code)=/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CREDENTIAL_PARAM = /^(token|access_token|id_token|refresh_token|auth|authorization|code|state|signature|sig|key|api_key|apikey|password|pass|passcode|pwd|pw|pin|secret|session|sessionid|sid|otp)$/i;

const tokenShaped = (v: string) => /[0-9]/.test(v) || v.endsWith("=") || (/[A-Z]/.test(v.slice(1)) && /[a-z]/.test(v.slice(1)));

/** Whether a parameter's value, as written or percent-decoded up to three times, holds a credential parameter: a piece
 *  at its start or after ? # & or ; whose name, before its =, is a credential's (next=%2Freset%3Ftoken%3D…). */
function holdsCredential(value: string): boolean {
  let d = value;
  for (let k = 0; k < 4; k++) {
    if (d.split(/[?#&;]/).some((piece) => piece.indexOf("=") > 0 && CREDENTIAL_PARAM.test(piece.slice(0, piece.indexOf("="))))) return true;
    let next: string;
    try {
      next = decodeURIComponent(d);
    } catch {
      return false;
    }
    if (next === d) return false;
    d = next;
  }
  return false;
}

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
    if (pair.includes("=") && (CREDENTIAL_PARAM.test(decodeURIComponent(name)) || holdsCredential(pair.slice(pair.indexOf("=") + 1)))) {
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
  // Labelled values that aren't an address: one that runs into a credential address goes whole, through its end.
  const labels = [...v.matchAll(LABELLED)]
    .map((m) => ({ value: m[2], from: m.index + m[0].length - m[2].length, to: m.index + m[0].length }))
    .filter((l) => !/^https?:\/\//i.test(l.value));
  let li = 0; // both in text order: one pointer finds the label an address runs out of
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
      while (li < labels.length && labels[li].to <= m.index) li++;
      const into = li < labels.length && labels[li].from < m.index ? labels[li] : null;
      if (into) add(into.from, Math.max(into.to, end), mask);
      else add(m.index, end, w);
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
  for (const l of labels) add(l.from, l.to, mask);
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
  for (const [from, to] of statedPasswords(v)) add(from, to, mask);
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

  it("has a password word, and its own is words, in every language, each a credential word", () => {
    expect(Object.keys(vector.password_words)).toEqual(Object.keys(vector.credential_words));
    expect(Object.keys(vector.password_is)).toEqual(Object.keys(vector.credential_words));
    for (const [lang, ws] of Object.entries(vector.password_words)) {
      expect(ws.length, lang).toBeGreaterThan(0);
      for (const w of ws) expect(vector.credential_words[lang], `${lang} ${w}`).toContain(w);
    }
  });

  it("reads a password stated after every password word, by each joiner, and leaves prose", () => {
    const pw = "Xy7kq2Lm";
    for (const [lang, ws] of Object.entries(vector.password_words)) {
      const joined = vector.joined_languages.includes(lang);
      for (const w of ws) {
        const texts = [`${w}: ${pw}`, `${w} - ${pw}`, `${w}\n${pw}`, `${w} ${pw}`, ...vector.password_is[lang].map((is) => `${w} ${is} ${pw}`)];
        if (joined) texts.push(...vector.password_is[lang].map((is) => `${w}${is}${pw}`));
        for (const t of texts) expect(maskSecrets(t, "", vector.mask), `${lang}: ${JSON.stringify(t)}`).toBe(t.replace(pw, vector.mask));
        for (const prose of ["incorrect", "Required", "8 characters", "required."]) {
          for (const t of [`${w} ${prose}`, ...vector.password_is[lang].map((is) => `${w} ${is} ${prose}`)]) {
            expect(maskSecrets(t, "", vector.mask), `${lang}: ${JSON.stringify(t)}`).toBe(t);
          }
        }
      }
    }
  }, 120_000);

  it("reads a PIN of 4 to 8 digits after every PIN word, by each joiner, and nothing else", () => {
    expect(Object.keys(vector.pin_words)).toEqual(Object.keys(vector.credential_words));
    expect(Object.keys(vector.pin_is)).toEqual(Object.keys(vector.credential_words));
    for (const lang of vector.joined_languages) expect(vector.pin_words[lang], lang).not.toContain("PIN");
    for (const [lang, ws] of Object.entries(vector.pin_words)) {
      const joined = vector.joined_languages.includes(lang);
      const is = [...vector.password_is[lang], ...vector.pin_is[lang]];
      for (const w of ws) {
        for (const pin of ["4821", "48213579"]) {
          const texts = [`${w}: ${pin}`, `${w} - ${pin}`, `${w}\n${pin}`, `${w} ${pin}.`, ...is.map((i) => `${w} ${i} ${pin}`)];
          if (joined) texts.push(...is.map((i) => `${w}${i}${pin}`));
          for (const t of texts) expect(maskSecrets(t, "", vector.mask), `${lang}: ${JSON.stringify(t)}`).toBe(t.replace(pin, vector.mask));
        }
        for (const kept of ["482", "482135790", "48a1", "Xy7kq2Lm"]) {
          for (const t of [`${w} ${kept}`, ...is.map((i) => `${w} ${i} ${kept}`)]) {
            expect(maskSecrets(t, "", vector.mask), `${lang}: ${JSON.stringify(t)}`).toBe(t);
          }
        }
      }
    }
  }, 120_000);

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
