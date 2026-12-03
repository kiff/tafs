import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// vectors/page-look.json: when a taf may see a picture of its page, the same in the hosted browser (planque's worker)
// and the owner's Chrome (tafs' extension), and what a picture covers. This is the reference the two are held to.
type Attrs = Record<string, string>;
interface Frame { ref: string; src: string; name?: string; title?: string; same_origin: boolean }
interface Page {
  host: string; hidden: boolean; loaded: boolean; checkout: boolean; places_order: boolean;
  fields: { ref: string; attrs: Attrs }[]; frames: Frame[]; text_secret: boolean; measured: boolean;
}
interface Vector {
  about: string; why: string[]; sensitive: string;
  kinds: Record<"password_autocomplete" | "card_autocomplete" | "card_names" | "code_autocomplete" | "code_names", string>;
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

function kindOf(a: Attrs): string {
  const ac = a.autocomplete ?? "";
  const named = [a.name, a.id, a["aria-label"], a["data-elements"]].map((s) => s ?? "").join(" ");
  if ((a.type ?? "").toLowerCase() === "password" || re(vector.kinds.password_autocomplete).test(ac)) return "password";
  if (re(vector.kinds.card_autocomplete).test(ac) || re(vector.kinds.card_names).test(named)) return "card";
  if (re(vector.kinds.code_autocomplete).test(ac) || re(vector.kinds.code_names).test(named)) return "code";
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

  it("holds every field kind, a payment frame and not, and a secret text and not", () => {
    expect(new Set(vector.fields.map((f) => f.expect.kind))).toEqual(new Set(["", "password", "card", "code"]));
    expect(new Set(vector.frames.map((f) => f.expect.payment))).toEqual(new Set([true, false]));
    expect(new Set(vector.texts.map((t) => t.expect.secret))).toEqual(new Set([true, false]));
  });

  for (const f of vector.fields) it(`field: ${f.name}`, () => expect(kindOf(f.attrs)).toBe(f.expect.kind));
  for (const f of vector.frames) it(`frame: ${f.name}`, () => expect(paymentFrame(f.frame)).toBe(f.expect.payment));
  for (const c of vector.pages) it(c.name, () => expect(look(c.page)).toEqual(c.expect));
});
