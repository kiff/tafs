import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * The shared vector for buying from KIFF's offering (vectors/offering-buy.json): what a plan screen draws, and what a tap buys,
 * given KIFF's answer and what this device's store holds. Each app's plan screen runs its cases; this reference walk runs them
 * here too, so a case that says the wrong thing fails in tafs cloud's CI before an app's, and KIFF's answers pinned in contracts/
 * are where every case starts.
 */

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
interface Item { id: string; kind: string; product?: string; current?: boolean; buy?: boolean; change?: string; google_replacement?: string }
interface Answer { store: string; billed_by?: string; items: Item[] }
type Tap = { do: "purchase"; product: string } | { do: "replace"; from: string; to: string; mode?: string } | { do: "nothing"; why: string };
interface Case {
  name: string; contract: string; set?: Record<string, Json>; remove?: string[];
  store: { owns: string | null; trial: boolean }; tap: string; expect: { draw: Record<string, string>; tap: Tap };
}

const root = new URL("../../", import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, root), "utf8")) as Record<string, Json>;
const vector = read("vectors/offering-buy.json") as unknown as {
  store_biller: Record<string, string>; google_modes: string[]; cases: Case[];
};

/** Splits an RFC 6901 pointer into its tokens. */
const tokens = (pointer: string) => pointer.split("/").slice(1).map((t) => t.replace(/~1/g, "/").replace(/~0/g, "~"));

/** Walks to the parent of a pointer's last token in a copy of the document. */
function parent(doc: Json, pointer: string): [Json[] | { [k: string]: Json }, string] {
  const path = tokens(pointer);
  let at = doc;
  for (const t of path.slice(0, -1)) {
    at = Array.isArray(at) ? at[Number(t)]! : (at as { [k: string]: Json })[t]!;
    if (typeof at !== "object" || at === null) throw new Error(`no ${pointer}`);
  }
  return [at as Json[] | { [k: string]: Json }, path[path.length - 1]!];
}

function apply(answer: Json, c: Case): Answer {
  const doc = structuredClone(answer);
  for (const [pointer, value] of Object.entries(c.set ?? {})) {
    const [p, key] = parent(doc, pointer);
    if (Array.isArray(p)) p[Number(key)] = value; else p[key] = value;
  }
  for (const pointer of c.remove ?? []) {
    const [p, key] = parent(doc, pointer);
    if (Array.isArray(p)) {
      if (Number(key) >= p.length) throw new Error(`no ${pointer}`);
      p.splice(Number(key), 1);
    } else {
      if (!(key in p)) throw new Error(`no ${pointer}`);
      delete p[key];
    }
  }
  return doc as unknown as Answer;
}

/** The reference rule, as the apps draw and buy. */
function offering(a: Answer) {
  const current = a.items.find((i) => i.kind === "plan" && i.current);
  const billedElsewhere = a.billed_by !== undefined && a.billed_by !== vector.store_biller[a.store];
  const replaces = (i: Item) => i.kind === "plan" && (i.change !== undefined || a.billed_by !== undefined || current !== undefined);
  const canReplace = (i: Item) => {
    if (a.store === "web" || !current?.product) return false;
    return a.store !== "google" || vector.google_modes.includes(i.google_replacement ?? "");
  };
  const draw = (i: Item) => {
    if (i.current) return "current";
    if (!i.buy || !i.product) return "none";
    if (i.kind === "plan" && billedElsewhere) return "none";
    if (replaces(i) && !canReplace(i)) return "none";
    return "choose";
  };
  const tap = (id: string, owns: string | null): Tap => {
    const i = a.items.find((x) => x.id === id);
    if (!i || draw(i) !== "choose") return { do: "nothing", why: "not_drawn" };
    if (!replaces(i)) return { do: "purchase", product: i.product! };
    if (owns !== current!.product) return { do: "nothing", why: "store_account" };
    return a.store === "google"
      ? { do: "replace", from: current!.product!, to: i.product!, mode: i.google_replacement! }
      : { do: "replace", from: current!.product!, to: i.product! };
  };
  return { draw: Object.fromEntries(a.items.map((i) => [i.id, draw(i)])), tap };
}

describe("Buying from KIFF's offering, as the apps draw and buy", () => {
  // Invariant: a plan is bought fresh only when the account has no plan to replace; otherwise the store replaces the one held
  // Category: money
  // Attack: an offering without the current plan, a plan billed elsewhere, or a store account that doesn't hold the plan
  // Refused: Choose without KIFF's buy and a product, any plan Choose while another channel bills, a replace without the current
  // plan's product or a known mode, any plan change on the web, a replace the store account doesn't own
  for (const c of vector.cases) {
    it(c.name, () => {
      const o = offering(apply((read(c.contract).answer as Json), c));
      expect(o.draw).toEqual(c.expect.draw);
      expect(o.tap(c.tap, c.store.owns)).toEqual(c.expect.tap);
    });
  }

  it("a trial never changes what's drawn or bought: each trial case has a twin without it", () => {
    for (const t of vector.cases.filter((c) => c.store.trial)) {
      const twin = vector.cases.find((c) => !c.store.trial && c.contract === t.contract && c.tap === t.tap &&
        JSON.stringify([c.set, c.remove, c.store.owns]) === JSON.stringify([t.set, t.remove, t.store.owns]));
      expect(twin?.expect, t.name).toEqual(t.expect);
    }
  });

  it("covers every store, the offering's empty answer, both refusals, a fresh purchase and a replace on each store that has one", () => {
    const stores = new Set(vector.cases.map((c) => (read(c.contract).answer as { store: string }).store));
    expect([...stores].sort()).toEqual(["apple", "google", "web"]);
    const taps = vector.cases.map((c) => c.expect.tap);
    expect(taps.filter((t) => t.do === "nothing").map((t) => (t as { why: string }).why)).toEqual(expect.arrayContaining(["not_drawn", "store_account"]));
    expect(taps.some((t) => t.do === "purchase")).toBe(true);
    expect(taps.filter((t) => t.do === "replace").map((t) => ("mode" in t ? "google" : "apple")).sort()).toEqual(expect.arrayContaining(["apple", "google"]));
    expect(vector.cases.some((c) => c.contract.endsWith("kiff-offering-none.json"))).toBe(true);
  });

  it("gives every store the rules that hold on every store: nothing on sale, a plan without buy or a product, a pack", () => {
    for (const store of ["apple", "google", "web"]) {
      const mine = vector.cases.filter((c) => (read(c.contract).answer as { store: string }).store === store);
      const removes = (c: Case, key: string) => (c.remove ?? []).some((p) => new RegExp(`^/items/\\d+/${key}$`).test(p));
      expect(mine.some((c) => Object.keys(c.expect.draw).length === 0), `${store}: nothing on sale`).toBe(true);
      expect(mine.some((c) => removes(c, "buy") && c.expect.draw[c.tap] === "none"), `${store}: a plan without buy`).toBe(true);
      expect(mine.some((c) => removes(c, "product") && c.expect.draw[c.tap] === "none"), `${store}: a plan without a product`).toBe(true);
      expect(mine.some((c) => c.expect.tap.do === "purchase" && c.tap.startsWith("credits-")), `${store}: a pack bought`).toBe(true);
      // A store account holding the current plan still buys a pack fresh: a pack never replaces anything.
      if (store !== "web") {
        expect(mine.some((c) => c.expect.tap.do === "purchase" && c.tap.startsWith("credits-") && c.store.owns !== null),
          `${store}: a pack bought while the account holds a plan`).toBe(true);
      }
    }
  });
});
