import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildProducts, type ProductRead, SHOP_TEXT } from "../src/cloud/products.js";
import { en } from "../src/cloud/words/en.js";
import { wordsIn } from "../src/cloud/words/index.js";
import { checkCreate, display, served } from "../src/cloud/items.js";
import { schemaErrors } from "./json-schema.js";

// The products producer: a taf's picks made into one item from planque's kept reads. Every shop fact is the read's, the
// taf's lines are marked as the taf's, the how line is tafs cloud's, and a picture is only ever a /v1/thumbs/ id.
const CONTRACT = JSON.parse(readFileSync(new URL("../../contracts/taf-item.json", import.meta.url), "utf8"));
const F = JSON.parse(readFileSync(new URL("../../contracts/items-products.json", import.meta.url), "utf8"));
const PREVIEW = CONTRACT.served.properties.preview;

const read = (id: string, over: Partial<ProductRead["product"]> = {}, rest: Partial<ProductRead> = {}): ProductRead => ({
  id, agent: "agent_tv", run: "run_1", url: `https://www.tv-shop-a.example/p/${id}`, read_at: "2026-12-12T15:00:00Z",
  product: { name: `TV ${id}`, image: `https://img.tv-shop-a.example/${id}.jpg`, price: { minor: 37900, currency: "EUR" }, ...over },
  ...rest,
});
const reads = (...rs: ProductRead[]) => new Map(rs.map((r) => [r.id, r]));
const ctx = { agent: "agent_tv", run: "run_1", lang: "en" as const };
let n = 0;
const ids = () => `th_t${++n}`;
const refusedOf = (r: ReturnType<typeof buildProducts>) => ("refused" in r ? r.refused.map((x) => `${x.path} ${x.reason}`) : []);

describe("the products producer", () => {
  it("builds the published preview: the shop's facts from the reads, the taf's lines as the taf's, tafs cloud's how", () => {
    n = 0;
    const r = buildProducts({
      picks: [
        { read_id: "prd_A1", rank: 1, reason: "Lowest with delivery", trade_off: "No wall mount" },
        { read_id: "prd_B2", rank: 2 },
        { read_id: "prd_C3", late: true },
      ],
      left_out: "Two sets over the budget",
    }, reads(
      read("prd_A1", { was: { minor: 39900, currency: "EUR" }, seller: "TV Shop A Ltd", delivery: { rate: { minor: 0, currency: "EUR" }, min_days: 2, max_days: 4 },
        returns: { window: "finite", days: 30, free: true } }),
      read("prd_B2", { image: undefined, price: { minor: 41900, currency: "EUR" }, from: true }),
      read("prd_C3", { returns: { window: "not_permitted" } }),
    ), ctx, ids);
    expect("ok" in r).toBe(true);
    if (!("ok" in r)) return;
    const p = r.ok.preview as { items: Array<Record<string, any>>; how: unknown; left_out: unknown };
    // Every preview this builds is the contract's own products preview.
    expect(schemaErrors(p, PREVIEW)).toEqual([]);
    expect(p.how).toEqual({ text: en.picked_how, by: "tafs" });
    expect(p.left_out).toEqual({ text: "Two sets over the budget", by: "taf" });
    const [a, b, c] = p.items;
    expect(a).toMatchObject({ product: "prd_A1", rank: 1, title: { text: "TV prd_A1", by: "them" }, shop_domain: "tv-shop-a.example",
      price: { value: { type: "money", amount_minor: 37900, currency: "EUR" }, display: "€379.00" },
      was: { value: { amount_minor: 39900 }, by: "them" }, seller: { text: "TV Shop A Ltd", by: "them" },
      delivery: { rate: { value: { amount_minor: 0 } }, min_days: 2, max_days: 4, by: "them" },
      returns: { window: "finite", days: 30, free: true, by: "them" },
      reason: { text: "Lowest with delivery", by: "taf" }, trade_off: { text: "No wall mount", by: "taf" },
      thumb: { src: "/v1/thumbs/th_t1", alt: "TV prd_A1" }, open: { route: "product", id: "prd_A1" } });
    // No picture read, no thumb; a lowest-of-several price says so.
    expect(b.thumb).toBeUndefined();
    expect(b.price.from).toBe(true);
    expect(c).toMatchObject({ late: true, returns: { window: "not_permitted", by: "them" } });
    expect(c.rank).toBeUndefined();
    // The picture's address stays on the record, by its thumb id, and never in what's served.
    expect(r.ok.thumbs).toEqual({ th_t1: "https://img.tv-shop-a.example/prd_A1.jpg", th_t2: "https://img.tv-shop-a.example/prd_C3.jpg" });
    expect(JSON.stringify(p)).not.toContain("img.tv-shop-a.example");
  });

  it("fits inside the products fixture's item, so every app's cards draw it", () => {
    const r = buildProducts({ picks: [{ read_id: "prd_A1", rank: 1 }] }, reads(read("prd_A1")), ctx, ids);
    if (!("ok" in r)) throw new Error("refused");
    const served = { ...F.served, preview: r.ok.preview };
    expect(schemaErrors(served, CONTRACT.served)).toEqual([]);
  });

  it("finds no read of another taf, another run, or one that's gone, and says so the same way", () => {
    const p = { picks: [{ read_id: "prd_A1", rank: 1 }] };
    expect(refusedOf(buildProducts(p, reads(read("prd_A1", {}, { agent: "agent_other" })), ctx, ids))).toEqual(["picks[0].read_id not_found"]);
    expect(refusedOf(buildProducts(p, reads(read("prd_A1", {}, { run: "run_2" })), ctx, ids))).toEqual(["picks[0].read_id not_found"]);
    expect(refusedOf(buildProducts(p, reads(), ctx, ids))).toEqual(["picks[0].read_id not_found"]);
  });

  it("refuses a read that can't be a card: no price, or a page that isn't https", () => {
    const p = { picks: [{ read_id: "prd_A1", rank: 1 }] };
    expect(refusedOf(buildProducts(p, reads(read("prd_A1", { price: undefined })), ctx, ids))).toEqual(["picks[0].read_id not_allowed"]);
    expect(refusedOf(buildProducts(p, reads(read("prd_A1", {}, { url: "http://www.tv-shop-a.example/p/1" })), ctx, ids))).toEqual(["picks[0].read_id not_allowed"]);
  });

  it("never serves a picture it couldn't fetch safely, and keeps an earlier price only as a real one in the same currency", () => {
    for (const image of ["http://img.example/a.jpg", "https://user:pw@img.example/a.jpg", "javascript:alert(1)", "not a url"]) {
      const r = buildProducts({ picks: [{ read_id: "prd_A1", rank: 1 }] }, reads(read("prd_A1", { image })), ctx, ids);
      if (!("ok" in r)) throw new Error("refused");
      expect(r.ok.thumbs).toEqual({});
      expect((r.ok.preview as { items: Array<{ thumb?: unknown }> }).items[0].thumb).toBeUndefined();
    }
    for (const was of [{ minor: 39900, currency: "USD" }, { minor: 37900, currency: "EUR" }, { minor: 30000, currency: "EUR" }]) {
      const r = buildProducts({ picks: [{ read_id: "prd_A1", rank: 1 }] }, reads(read("prd_A1", { was })), ctx, ids);
      if (!("ok" in r)) throw new Error("refused");
      expect((r.ok.preview as { items: Array<{ was?: unknown }> }).items[0].was).toBeUndefined();
    }
  });

  it("serves the shop's text cleaned and cut to a card's length, never refused for it, and an empty name is no card", () => {
    const one = (over: Partial<ProductRead["product"]>) => {
      const r = buildProducts({ picks: [{ read_id: "prd_A1", rank: 1 }] }, reads(read("prd_A1", over)), ctx, ids);
      return r;
    };
    const long = one({ name: "TV ".repeat(150), seller: "Shop ".repeat(60) });
    if (!("ok" in long)) throw new Error("refused");
    const it0 = (long.ok.preview as { items: Array<Record<string, any>> }).items[0];
    expect([...it0.title.text].length).toBeLessThanOrEqual(SHOP_TEXT.title);
    expect(it0.title.text.endsWith("…")).toBe(true);
    expect([...it0.seller.text].length).toBeLessThanOrEqual(SHOP_TEXT.seller);
    expect(it0.thumb.alt).toBe(it0.title.text);
    // The caps are the contract's: a built preview at the cap is the published shape.
    expect(schemaErrors(long.ok.preview, PREVIEW)).toEqual([]);
    expect(CONTRACT.served.properties.preview.oneOf[3].properties.items.items.properties.title.properties.text.maxLength).toBe(SHOP_TEXT.title);
    expect(CONTRACT.served.properties.preview.oneOf[3].properties.items.items.properties.seller.properties.text.maxLength).toBe(SHOP_TEXT.seller);
    // A direction override or a control can't flip or hide what the card shows.
    const flipped = one({ name: "Cheap TV\u202e 99 €\u0007", seller: "\u2066Shop\u2069\nLtd" });
    if (!("ok" in flipped)) throw new Error("refused");
    const it1 = (flipped.ok.preview as { items: Array<Record<string, any>> }).items[0];
    expect(it1.title.text).toBe("Cheap TV 99 €");
    expect(it1.seller.text).toBe("Shop Ltd");
    expect(refusedOf(one({ name: "\u202e\u200b " }))).toEqual(["picks[0].read_id not_allowed"]);
    expect("ok" in one({ seller: "\u202e" }) && (one({ seller: "\u202e" }) as any).ok.preview.items[0].seller).toBeUndefined();
  });

  it("serves the typed facts only inside the contract's ranges: anything else isn't stated", () => {
    const edges: Array<[Partial<ProductRead["product"]>, (i: Record<string, any>) => void]> = [
      [{ delivery: { min_days: -1, max_days: 4 } }, (i) => expect(i.delivery).toEqual({ max_days: 4, by: "them" })],
      [{ delivery: { min_days: 5, max_days: 2 } }, (i) => expect(i.delivery).toBeUndefined()],
      [{ delivery: { max_days: 366 } }, (i) => expect(i.delivery).toBeUndefined()],
      [{ delivery: { rate: { minor: -100, currency: "EUR" }, min_days: 1 } }, (i) => expect(i.delivery).toEqual({ min_days: 1, by: "them" })],
      [{ returns: { window: "finite", days: 0 } }, (i) => expect(i.returns).toBeUndefined()],
      [{ returns: { window: "unlimited", days: 30 } }, (i) => expect(i.returns).toEqual({ window: "unlimited", by: "them" })],
      [{ returns: { window: "forever" as never } }, (i) => expect(i.returns).toBeUndefined()],
      [{ was: { minor: 1.5, currency: "EUR" } }, (i) => expect(i.was).toBeUndefined()],
    ];
    for (const [over, check] of edges) {
      const r = buildProducts({ picks: [{ read_id: "prd_A1", rank: 1 }] }, reads(read("prd_A1", over)), ctx, ids);
      if (!("ok" in r)) throw new Error("refused " + JSON.stringify(over));
      expect(schemaErrors(r.ok.preview, PREVIEW)).toEqual([]);
      check((r.ok.preview as { items: Array<Record<string, any>> }).items[0]);
    }
    // A price the contract can't take is no card.
    for (const price of [{ minor: -1, currency: "EUR" }, { minor: 100, currency: "eur" }, { minor: 0.5, currency: "EUR" }]) {
      expect(refusedOf(buildProducts({ picks: [{ read_id: "prd_A1", rank: 1 }] }, reads(read("prd_A1", { price })), ctx, ids))).toEqual(["picks[0].read_id not_allowed"]);
    }
  });
});

describe("the products item, kept and served", () => {
  const one = () => {
    const r = buildProducts({ picks: [{ read_id: "prd_A1", rank: 1, reason: "Lowest with delivery" }] },
      reads(read("prd_A1", { was: { minor: 39900, currency: "EUR" }, delivery: { rate: { minor: 490, currency: "EUR" }, max_days: 3 } })), ctx, () => "th_k1");
    if (!("ok" in r)) throw new Error("refused");
    return r.ok;
  };

  // The item keeps the typed facts only: no display string, no how line and no picture address, so each viewer's
  // language and zone are applied when it's served, and the picture is only ever its thumb id.
  it("keeps the facts typed, with no words, no display and no picture address", () => {
    const { stored, thumbs } = one();
    const kept = JSON.stringify(stored);
    for (const never of ["display", "how", "by", "€", "https://img", "/v1/thumbs/"]) expect(kept, never).not.toContain(never);
    expect(stored.items[0]).toMatchObject({ product: "prd_A1", rank: 1, title: "TV prd_A1", thumb: "th_k1",
      price: { amount_minor: 37900, currency: "EUR" }, was: { amount_minor: 39900, currency: "EUR" },
      delivery: { rate: { amount_minor: 490, currency: "EUR" }, max_days: 3 }, reason: "Lowest with delivery" });
    expect(thumbs).toEqual({ th_k1: "https://img.tv-shop-a.example/prd_A1.jpg" });
  });

  // served() speaks the viewer's language: the how line and each display are French for a French viewer, from the same
  // kept item, and what it serves is the contract's products preview.
  it("serves each display and the how line in the viewer's language", () => {
    const { stored: kept } = one();
    const item = { id: "products:run_1", kind: "products", key: "run_1", taf: "taf_1", version: 1, fields: { title: { text: "Picks" }, state: { code: "neutral" as const }, preview: kept },
      at: "2026-12-12T15:00:00Z", updated_at: "2026-12-12T15:00:00Z" };
    const fr = served(item, { lang: "fr", zone: "Europe/Paris", taf: "TV", apps: () => undefined }).preview as Record<string, any>;
    expect(fr.how).toEqual({ text: wordsIn("fr").picked_how, by: "tafs" });
    expect(fr.items[0].price.display).toBe(display({ type: "money", amount_minor: 37900, currency: "EUR" }, "fr", "Europe/Paris"));
    expect(fr.items[0].price.display).not.toBe(display({ type: "money", amount_minor: 37900, currency: "EUR" }, "en", "UTC"));
    expect(fr.items[0].thumb).toEqual({ src: "/v1/thumbs/th_k1", alt: "TV prd_A1" });
    expect(schemaErrors(fr, PREVIEW)).toEqual([]);
  });

  // Only the producer makes a products preview: a taf's create_item naming one is refused, as any type not its own is.
  it("is never a taf's own preview", async () => {
    const got = await checkCreate({ key: "k1", kind: "pick", title: { text: "x" }, state: { code: "neutral" }, preview: one().stored },
      { connection: async () => undefined, file: async () => undefined, item: async () => false });
    expect("refused" in got && got.refused.some((x) => x.path === "preview.type" && x.reason === "not_allowed")).toBe(true);
  });
});

describe("the products item's shell", () => {
  const item = (rs: ProductRead[], picks: Array<{ read_id: string; rank?: number; late?: true }>) => {
    const r = buildProducts({ picks }, reads(...rs), ctx, () => "th_s");
    if (!("ok" in r)) throw new Error(JSON.stringify(r.refused));
    return { id: "products:run_1", kind: "products", key: "run_1", taf: "taf_1", version: 1,
      fields: { title: { text: "A 55-inch TV under €600" }, state: { code: "done" as const }, preview: r.ok.stored },
      at: "2026-12-12T15:00:00Z", updated_at: "2026-12-12T15:01:00Z", run: "run_1" };
  };
  const view = (lang: "en" | "fr" = "en") => ({ lang, zone: "Europe/Paris", taf: "TV finder", apps: () => undefined });

  // Every word around the picks is tafs cloud's, the title is the taf's, and the whole item is the contract's served item.
  it("serves the contract's item: the taf's title, tafs cloud's kind, headline, facts and actions", () => {
    const s = served(item([read("prd_A1", {}, { read_at: "2026-12-12T15:00:00Z" }), read("prd_B2", { price: { minor: 41900, currency: "EUR" } }, { url: "https://shop-b.example/p", read_at: "2026-12-12T14:40:00Z" })],
      [{ read_id: "prd_A1", rank: 1 }, { read_id: "prd_B2", rank: 2 }]), view()) as Record<string, any>;
    expect(schemaErrors(s, CONTRACT.served)).toEqual([]);
    expect(s.title).toEqual({ text: "A 55-inch TV under €600", by: "taf" });
    expect(s).toMatchObject({ kind: "products", kind_label: { text: en.products_kind_label, by: "tafs" }, icon: "cart", look: "products",
      headline: { label: { text: en.products_lowest_found, by: "tafs" }, value: { type: "money", amount_minor: 37900, currency: "EUR" } },
      actions: [{ id: "ask", label: en.products_ask_about_it }, { id: "search_again", label: en.products_search_again }] });
    // Two shops, and the oldest read: one line stands for every price, so it's the stalest.
    expect(s.facts.map((f: any) => [f.label.text, f.value])).toEqual([
      [en.products_shops_picked_from, { type: "count", n: 2 }], [en.products_prices_as_of, { type: "datetime", at: "2026-12-12T14:40:00.000Z" }]]);
    expect(s.facts.every((f: any) => f.by === "tafs" && f.label.by === "tafs")).toBe(true);
    // No pick carries its read time: it's the item's fact only.
    expect(JSON.stringify(s.preview)).not.toContain("read_at");
  });

  // Prices in two currencies have no lowest: no headline, never a converted guess.
  it("has no headline when the picks' prices aren't in one currency", () => {
    const s = served(item([read("prd_A1"), read("prd_B2", { price: { minor: 30000, currency: "GBP" } }, { url: "https://shop-b.example/p" })],
      [{ read_id: "prd_A1", rank: 1 }, { read_id: "prd_B2", rank: 2 }]), view()) as Record<string, any>;
    expect(s.headline).toBeUndefined();
    expect(schemaErrors(s, CONTRACT.served)).toEqual([]);
  });

  // The headline is the lowest ranked price: a late find doesn't make it, whatever its price.
  it("takes the headline from the ranked picks, never a late one", () => {
    const s = served(item([read("prd_A1"), read("prd_C3", { price: { minor: 100, currency: "EUR" } })],
      [{ read_id: "prd_A1", rank: 1 }, { read_id: "prd_C3", late: true }]), view("fr")) as Record<string, any>;
    expect(s.headline.value.amount_minor).toBe(37900);
    expect(s.headline.label.text).toBe(wordsIn("fr").products_lowest_found);
  });
});
