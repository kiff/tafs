import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// vectors/text-secret-mask.json: a secret in a page's text, masked the same by planque (internal/browser MaskShown) and
// the owner's Chrome. This is the reference walk the two are held to. It reads an address's credential only as far as
// the vector's cases need (user info, and a query parameter by its exact name); url-mask.json is that rule in full.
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

const KEY_PREFIX = /\b(?:sk_live_|sk_test_|rk_live_|rk_test_|whsec_|AKIA|ASIA|ghp_|gho_|ghs_|ghu_|github_pat_|glpat-|xox[abposr]-|AIza|ya29\.|SG\.|eyJ[A-Za-z0-9_-]{8,}\.)[A-Za-z0-9_.-]{8,}/g;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g;
const PEM = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$(?![\s\S]))/g;
const AUTH = /\b(?:bearer|basic)[ \t]+([A-Za-z0-9._~+/-]{8,}=*)/gi;
const IBAN = /\b[A-Z]{2}[0-9]{2}(?:[ .-]?[A-Z0-9]){11,30}\b/gi;
const RUN = /[A-Za-z0-9_-](?:\p{Cf}*[A-Za-z0-9_-]){31,}/gu;
const URL_IN_TEXT = /\bhttps?:\/\/[^\s"'<>]+/gi;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CREDENTIAL_PARAM = /^(token|access_token|id_token|refresh_token|auth|authorization|code|state|signature|sig|key|api_key|apikey|password|pass|passcode|pwd|pw|pin|secret|session|sessionid|sid|otp)$/i;

const tokenShaped = (v: string) => /[0-9]/.test(v) || v.endsWith("=") || (/[A-Z]/.test(v.slice(1)) && /[a-z]/.test(v.slice(1)));

/** An address with its user info removed and each credential parameter's value masked, or null when it has neither. */
function credentialAddress(raw: string, mask: string): string | null {
  const u = new URL(raw);
  let changed = u.username !== "" || u.password !== "";
  u.username = u.password = "";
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

/** The reference rule: each shape masked wherever it is, then a bare run only near a credential word. */
function maskSecrets(s: string, label: string, mask: string): string {
  const spans: { from: number; to: number; with: string }[] = [];
  const add = (from: number, to: number, w: string) => {
    if (!spans.some((sp) => from < sp.to && sp.from < to)) spans.push({ from, to, with: w });
  };
  for (const m of s.matchAll(PEM)) add(m.index, m.index + m[0].length, mask);
  for (const m of s.matchAll(URL_IN_TEXT)) {
    const u = m[0].replace(/[.,;:!?)\]}]+$/, "");
    const w = credentialAddress(u, mask);
    if (w !== null) add(m.index, m.index + u.length, w);
  }
  for (const re of [KEY_PREFIX, JWT]) for (const m of s.matchAll(re)) add(m.index, m.index + m[0].length, mask);
  for (const m of s.matchAll(AUTH)) {
    const from = m.index + m[0].length - m[1].length;
    if (tokenShaped(m[1])) add(from, from + m[1].length, mask);
  }
  for (const m of s.matchAll(IBAN)) {
    const chars = [...m[0]].map((c, i) => ({ c: c.toUpperCase(), end: m.index + i + 1 })).filter(({ c }) => /[A-Z0-9]/.test(c));
    for (let n = Math.min(chars.length, 34); n >= 15; n--) {
      const end = chars[n - 1].end;
      if (end < s.length && /[A-Za-z0-9]/.test(s[end])) continue;
      const id = chars.slice(0, n).map(({ c }) => c).join("");
      if (ibanValid(id)) {
        add(m.index, end, "•••• " + id.slice(-4));
        break;
      }
    }
  }
  for (const m of s.matchAll(RUN)) {
    const plain = m[0].replace(/\p{Cf}/gu, "");
    if (plain.length < 32 || UUID.test(plain) || !/[0-9]/.test(plain) || !/[A-Za-z]/.test(plain)) continue;
    if (credentialWordIn(label + "\n" + linesAround(s, m.index, m.index + m[0].length))) add(m.index, m.index + m[0].length, mask);
  }
  spans.sort((a, b) => a.from - b.from);
  let out = "";
  let at = 0;
  for (const sp of spans) {
    out += s.slice(at, sp.from) + sp.with;
    at = sp.to;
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
