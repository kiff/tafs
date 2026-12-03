import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * The shared vector for the plan cards (vectors/plan-cards.json): what each plan's card draws in the button's place, its heading
 * and its lines, on every app's single list. Each case starts from a case of vectors/offering-buy.json, whose draw decides each
 * item; this reference walk runs the cards' rule on it here, so a case that says the wrong thing fails before an app's does.
 */

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
interface Item { id: string; kind: string; product?: string; line?: string; included?: string[]; price?: { text?: string } }
interface Answer { store: string; billed_by?: string; items: Item[]; words?: { billed_elsewhere?: string; cancel_first?: string; none?: string; per_month?: string } }
interface BuyCase { name: string; contract: string; set?: Record<string, Json>; remove?: string[]; expect: { draw: Record<string, string> } }
interface Card { id: string; slot: string; price: string | null; everything_in: string | null; lines: string[] }
interface CardCase { name: string; from: string; set?: Record<string, Json>; remove?: string[]; priced?: string[]; no_period?: string[]; app?: string; expect: { cards: Card[]; none?: boolean } }

const root = new URL("../../", import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, root), "utf8")) as Record<string, Json>;
const buy = read("vectors/offering-buy.json") as unknown as { store_biller: Record<string, string>; cases: BuyCase[] };
const vector = read("vectors/plan-cards.json") as unknown as { cases: CardCase[] };

const tokens = (pointer: string) => pointer.split("/").slice(1).map((t) => t.replace(/~1/g, "/").replace(/~0/g, "~"));

function parent(doc: Json, pointer: string): [Json[] | { [k: string]: Json }, string] {
  const path = tokens(pointer);
  let at = doc;
  for (const t of path.slice(0, -1)) {
    at = Array.isArray(at) ? at[Number(t)]! : (at as { [k: string]: Json })[t]!;
    if (typeof at !== "object" || at === null) throw new Error(`no ${pointer}`);
  }
  return [at as Json[] | { [k: string]: Json }, path[path.length - 1]!];
}

function apply(doc: Json, set: Record<string, Json> = {}, remove: string[] = []): void {
  for (const [pointer, value] of Object.entries(set)) {
    const [p, key] = parent(doc, pointer);
    if (Array.isArray(p)) p[Number(key)] = value; else p[key] = value;
  }
  for (const pointer of remove) {
    const [p, key] = parent(doc, pointer);
    if (Array.isArray(p)) {
      if (Number(key) >= p.length) throw new Error(`no ${pointer}`);
      p.splice(Number(key), 1);
    } else {
      if (!(key in p)) throw new Error(`no ${pointer}`);
      delete p[key];
    }
  }
}

/** A plan builds on the one before: it has lines and a credits `line`, and at most one is missing here, only its credits line. */
function builds(plan: Item, before: Item): boolean {
  const has = new Set(plan.included ?? []);
  const missing = (before.included ?? []).filter((l) => !has.has(l));
  const line = before.line ?? "";
  return (before.included ?? []).length > 0 && line !== "" && missing.length <= 1 && missing.every((l) => l.startsWith(line));
}

/** The reference rule, as the apps draw each plan card. */
function cards(a: Answer, draw: Record<string, string>, priced?: string[], noPeriod: string[] = [], app?: string): { cards: Card[]; none?: boolean } {
  const biller = buy.store_biller[a.store];
  const plans = a.items.filter((i) => i.kind === "plan");
  const out = plans.map((p, n): Card => {
    const d = draw[p.id];
    let slot: string;
    const web = a.store === "web";
    // A price is drawn only with its period: KIFF's words.per_month, else (in a store's channel) the store's own.
    const period = !!a.words?.per_month || (!web && !noPeriod.includes(p.product ?? ""));
    const sold = web || (!!p.product && (priced === undefined || priced.includes(p.product)));
    if (d === "current") slot = "current";
    else if (d === "choose") slot = sold && period ? "choose" : "not_priced";
    else if (a.billed_by !== undefined && a.billed_by !== biller && a.words?.billed_elsewhere) slot = "billed_elsewhere";
    else if (a.store === "web" && a.billed_by === biller && a.words?.cancel_first) slot = "cancel_first";
    else slot = "not_available";
    // The Mac sells nothing and links nowhere to buy: no price, and a card is current, KIFF's billed_elsewhere, or not_available.
    const mac = app === "mac";
    if (mac && slot !== "current" && slot !== "billed_elsewhere") slot = "not_available";
    const before = n > 0 ? plans[n - 1] : undefined;
    const on = before !== undefined && builds(p, before);
    const had = new Set(before?.included ?? []);
    const lines = on ? (p.included ?? []).filter((l) => !had.has(l)) : [...(p.included ?? [])];
    return {
      id: p.id, slot, price: mac || !(sold && period) ? null : web ? (p.price?.text ?? null) : "store",
      everything_in: on && lines.length > 0 ? before!.id : null, lines,
    };
  });
  return plans.length === 0 ? { cards: out, none: a.words?.none !== undefined } : { cards: out };
}

describe("plan cards (vectors/plan-cards.json)", () => {
  it("starts every case from an offering-buy case, and covers each of them that lists a plan", () => {
    const names = new Set(buy.cases.map((c) => c.name));
    for (const c of vector.cases) expect(names.has(c.from), c.from).toBe(true);
    const from = new Set(vector.cases.map((c) => c.from));
    for (const b of buy.cases) expect(from.has(b.name), b.name).toBe(true);
  });

  for (const c of vector.cases) {
    it(c.name, () => {
      const base = buy.cases.find((b) => b.name === c.from)!;
      const doc = structuredClone(read(base.contract).answer!);
      apply(doc, base.set, base.remove);
      apply(doc, c.set, c.remove);
      expect(cards(doc as unknown as Answer, base.expect.draw, c.priced, c.no_period, c.app)).toEqual(c.expect);
    });
  }

  it("draws a Mac card as current, billed_elsewhere or not_available, never with a price", () => {
    for (const c of vector.cases.filter((c) => c.app === "mac")) for (const card of c.expect.cards) {
      expect(card.price, c.name).toBeNull();
      expect(["current", "billed_elsewhere", "not_available"], c.name).toContain(card.slot);
    }
  });

  it("never leaves a card's button place empty", () => {
    for (const c of vector.cases) for (const card of c.expect.cards) {
      expect(["choose", "current", "billed_elsewhere", "cancel_first", "not_priced", "not_available"], c.name).toContain(card.slot);
    }
  });
});
