import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { maskSecrets, maskURL } from "../src/cloud/page-secrets.js";

// vectors/text-secret-mask.json: a secret in a page's text, masked the same by planque (internal/browser MaskShown), the
// owner's Chrome and tafs cloud (src/cloud/page-secrets.ts, which a page's text goes through at the server). Every rule
// reads the text folded one character for one, and what's masked is the text's own stretch. An address in the text is
// masked by url-mask.json's rule in full (maskURL), held here to every case of that vector too.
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

// An address in a page's text is masked as the extension and planque mask one (vectors/url-mask.json), case for case.
describe("url-mask.json", () => {
  const urls = JSON.parse(readFileSync(join(root, "vectors", "url-mask.json"), "utf8")) as { cases: { name: string; in: string; out: string }[] };

  it("answers every case as planque's MaskURL and the extension's maskURL do", () => {
    expect(urls.cases.length).toBeGreaterThan(0);
    for (const c of urls.cases) expect(maskURL(c.in), c.name).toBe(c.out);
  });

  it("masks an address in the text by that rule: a key in its path, and a token in its query", () => {
    const key = "Qm9vZ2xlS2V5MTIzNDU2Nzg5MGFiY2RlZg";
    const text = `Sign in: https://shop.example/login/${key}?token=${key}&lang=en then go on.`;
    expect(maskSecrets(text)).toBe("Sign in: https://shop.example/login/%5Bmasked%5D?token=%5Bmasked%5D&lang=en then go on.");
    expect(maskSecrets("See https://shop.example/p/late-parcels-2024 for more.")).toBe("See https://shop.example/p/late-parcels-2024 for more.");
  });
});
