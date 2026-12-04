import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// vectors/page-look.json: when a taf may see a picture of its page, the same in the hosted browser (planque's worker)
// and the owner's Chrome (tafs' extension), and what a picture covers. This is the reference the two are held to for
// field kinds, payment frames and pages; the texts are each browser's own to run (planque's SecretInText, the
// extension's look), and here only their shape is checked.
type Attrs = Record<string, string>;
interface Frame { ref: string; src: string; name?: string; title?: string; same_origin: boolean }
interface Page {
  host: string; hidden: boolean; loaded: boolean; checkout: boolean; places_order: boolean;
  fields: { ref: string; attrs: Attrs }[]; frames: Frame[]; text_secret: boolean; measured: boolean;
}
interface Vector {
  about: string; why: string[]; sensitive: string; labels: { most: number; chars: number };
  kinds: Record<"password_autocomplete" | "password_names" | "card_autocomplete" | "card_names" | "code_autocomplete" | "code_names", string> & {
    password_words: string[];
    password_phrases: string[];
    card_words: string[];
    code_words: string[];
  };
  words: { name: string; words: string }[];
  payment_frames: string;
  fields: { name: string; attrs: Attrs; expect: { kind: string } }[];
  frames: { name: string; frame: Omit<Frame, "ref" | "same_origin">; expect: { payment: boolean } }[];
  texts: { name: string; text: string; expect: { secret: boolean } }[];
  pages: { name: string; page: Page; expect: { look: string; covers?: string[] } }[];
}
interface Sensitive { sites: string[]; labels: string }

const dir = join(__dirname, "..", "..", "vectors");
const vector = JSON.parse(readFileSync(join(dir, "page-look.json"), "utf8")) as Vector;
const sensitive = JSON.parse(readFileSync(join(dir, vector.sensitive), "utf8")) as Sensitive;
const re = (p: string) => new RegExp(p, "i");

/** A field's names as words: split at anything but a letter or a decimal digit, between a letter and a digit, before an
 * upper-case letter after one that isn't, and before the last capital of an acronym a lower-case letter follows. A mark
 * belongs to the letter before it. */
function nameWords(s: string): string {
  const cls = (c: string) => (/[\p{L}\p{M}]/u.test(c) ? 1 : /\p{Nd}/u.test(c) ? 2 : 0);
  const up = (c: string) => /\p{Lu}/u.test(c);
  const cs = Array.from(s);
  const out: string[] = [];
  let cur = "";
  let prev = "";
  cs.forEach((c, i) => {
    const k = cls(c);
    if (!k) {
      if (cur) out.push(cur.toLowerCase());
      cur = "";
      return;
    }
    const next = cs[i + 1] ?? "";
    if (cur && (cls(prev) !== k || (k === 1 && up(c) && (!up(prev) || (cls(next) === 1 && !up(next)))))) {
      out.push(cur.toLowerCase());
      cur = "";
    }
    cur += c;
    prev = c;
  });
  if (cur) out.push(cur.toLowerCase());
  return out.join(" ");
}

/** A password phrase in Latin, Cyrillic or Greek letters holds where a word starts; any other anywhere in the words. */
const phraseHeld = (words: string, p: string) =>
  /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u.test(p) ? ` ${words}`.includes(` ${p}`) : words.includes(p);

function kindOf(a: Attrs): string {
  const ac = a.autocomplete ?? "";
  const type = (a.type ?? "text").toLowerCase();
  const named = [a.name, a.id, a["aria-label"], a["data-elements"]].map((s) => s ?? "").join(" ");
  const names = [a.name, a.id, a["aria-label"], a.placeholder, a["data-elements"]].map((s) => s ?? "").join(" ");
  const words = nameWords(names);
  const held = (list: string[], w = words) => list.some((e) => ` ${w} `.includes(` ${e} `));
  const k = vector.kinds;
  // A password's text adds the field's <label>s to its names.
  // A row's label is one <label>'s text, cut to the vector's bound (code points).
  const pw = `${names} ${Array.from(a.label ?? "").slice(0, vector.labels.chars).join("")}`;
  const pwWords = nameWords(pw);
  const passwordNamed = re(k.password_names).test(pw) || held(k.password_words, pwWords) || k.password_phrases.some((p) => phraseHeld(pwWords, p));
  const typable = !["checkbox", "radio", "hidden", "submit", "button", "image", "reset", "file", "range", "color"].includes(type);
  if (type === "password" || re(k.password_autocomplete).test(ac) || (typable && (a.was_password === "true" || passwordNamed))) return "password";
  if (re(k.card_autocomplete).test(ac) || re(k.card_names).test(named) || held(k.card_words)) return "card";
  if (re(k.code_autocomplete).test(ac) || re(k.code_names).test(named) || held(k.code_words)) return "code";
  return "";
}

const paymentFrame = (f: { src: string; name?: string; title?: string }) =>
  re(vector.payment_frames).test([f.src, f.name ?? "", f.title ?? ""].join(" "));

function isSensitive(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return sensitive.sites.some((s) => h === s || h.endsWith("." + s)) || re(sensitive.labels).test(h);
}

/** The reference rule: the first refusal that holds, in the vector's order; else the picture's covers. */
function look(p: Page): { look: string; covers?: string[] } {
  const kinds = p.fields.map((f) => ({ ref: f.ref, kind: kindOf(f.attrs) }));
  if (p.hidden) return { look: "look_hidden" };
  if (isSensitive(p.host)) return { look: "look_sensitive" };
  if (!p.loaded) return { look: "look_uncovered" };
  if (p.checkout || p.places_order || p.frames.some(paymentFrame) || kinds.some((k) => k.kind === "card")) return { look: "look_payment" };
  if (kinds.some((k) => k.kind === "code")) return { look: "look_code" };
  if (p.text_secret) return { look: "look_secret_text" };
  if (!p.measured) return { look: "look_uncovered" };
  const covers = [...kinds.filter((k) => k.kind === "password").map((k) => k.ref), ...p.frames.filter((f) => !f.same_origin).map((f) => f.ref)];
  return { look: "", covers };
}

describe("page look (vectors/page-look.json)", () => {
  it("names only its refusals, and every one has a page", () => {
    const seen = new Set(vector.pages.map((c) => c.expect.look));
    expect([...seen].sort()).toEqual(["", ...vector.why].sort());
    for (const c of vector.pages) expect(c.expect.look === "" ? Array.isArray(c.expect.covers) : c.expect.covers === undefined).toBe(true);
  });

  it("uses no pattern RE2 can't run (no lookaround, no backreference), and lists only words as the split gives them", () => {
    const patterns = [...Object.entries(vector.kinds).filter(([, v]) => typeof v === "string").map(([, v]) => v as string), vector.payment_frames];
    for (const p of patterns) expect(p).not.toMatch(/\(\?[=!<]|\\[1-9]/);
    for (const w of [...vector.kinds.password_words, ...vector.kinds.card_words, ...vector.kinds.code_words]) expect(w).toBe(nameWords(w));
  });

  it("bounds the label text it reads: at most 8 labels, each its first 256 code points", () => {
    expect(vector.labels).toEqual({ most: 8, chars: 256 });
  });

  it("lists each password phrase as words, once, and none that's already a whole word", () => {
    for (const p of vector.kinds.password_phrases) expect(p).toBe(nameWords(p));
    expect(new Set(vector.kinds.password_phrases).size).toBe(vector.kinds.password_phrases.length);
    for (const w of vector.kinds.password_words) expect(vector.kinds.password_phrases).not.toContain(w);
  });

  it("holds every field kind, a payment frame and not, and a secret text and not", () => {
    expect(new Set(vector.fields.map((f) => f.expect.kind))).toEqual(new Set(["", "password", "card", "code"]));
    expect(new Set(vector.frames.map((f) => f.expect.payment))).toEqual(new Set([true, false]));
    expect(new Set(vector.texts.map((t) => t.expect.secret))).toEqual(new Set([true, false]));
  });

  for (const w of vector.words) it(`words: ${JSON.stringify(w.name)}`, () => expect(nameWords(w.name)).toBe(w.words));
  for (const f of vector.fields) it(`field: ${f.name}`, () => expect(kindOf(f.attrs)).toBe(f.expect.kind));
  for (const f of vector.frames) it(`frame: ${f.name}`, () => expect(paymentFrame(f.frame)).toBe(f.expect.payment));
  for (const c of vector.pages) it(c.name, () => expect(look(c.page)).toEqual(c.expect));
});
