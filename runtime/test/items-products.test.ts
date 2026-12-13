import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRODUCER_KINDS, productsPreviewProblems } from "../src/cloud/items.js";
import { schemaErrors } from "./json-schema.js";

const CONTRACT = JSON.parse(readFileSync(new URL("../../contracts/taf-item.json", import.meta.url), "utf8"));
const F = JSON.parse(readFileSync(new URL("../../contracts/items-products.json", import.meta.url), "utf8"));
const RESULTS = JSON.parse(readFileSync(new URL("../../contracts/commerce-v1-fixtures/results-cards.json", import.meta.url), "utf8"));

// The products item: what a taf's search found, kept in the taf's items and its Activity, drawn from the same products
// as the chat's cards. tafs cloud is its only producer; a taf can't use it as a kind or a look.
describe("the products item", () => {
  it("is a producer's kind, in the contract and the engine alike", () => {
    expect(PRODUCER_KINDS).toContain("products");
    expect(CONTRACT.producer_kinds).toContain("products");
  });

  it("serves in the published shape", () => {
    expect(schemaErrors(F.served, CONTRACT.served)).toEqual([]);
  });

  it("draws the same products as the chat's cards, the shop's words as theirs, pictures only through tafs cloud", () => {
    const cards = RESULTS.events.filter((e: { kind: string }) => e.kind === "product").map((e: { product: { id: string; rank: number; price_minor: number } }) => e.product);
    const items = F.served.preview.items as Array<{ product: string; rank?: number; title: { by: string }; thumb?: { src: string }; price: { value: { amount_minor: number } } }>;
    expect(items.map((i) => [i.product, i.rank, i.price.value.amount_minor])).toEqual(cards.map((c: { id: string; rank: number; price_minor: number }) => [c.id, c.rank, c.price_minor]));
    for (const i of items) {
      expect(i.title.by).toBe("them");
      expect(i.thumb?.src.startsWith("/v1/thumbs/")).toBe(true);
    }
  });

  it("has no buy action: buying is the taf's offer in the chat, approved on the phone", () => {
    expect((F.served.actions as Array<{ id: string }>).map((a) => a.id)).toEqual(["ask", "search_again"]);
    expect(JSON.stringify(F.served.actions).toLowerCase()).not.toContain("buy");
  });

  it("refuses a shop's picture address, more than eight ranked products, and a product's words as tafs's", () => {
    const bad = (mutate: (s: Record<string, any>) => void) => {
      const s = JSON.parse(JSON.stringify(F.served));
      mutate(s);
      return schemaErrors(s, CONTRACT.served).length;
    };
    expect(bad((s) => { s.preview.items[0].thumb.src = "https://www.tv-shop-a.example/img.jpg"; })).toBeGreaterThan(0);
    expect(bad((s) => { s.preview.items[0].rank = 9; })).toBeGreaterThan(0);
    expect(bad((s) => { s.preview.items[0].title.by = "tafs"; })).toBeGreaterThan(0);
    // A negative price, a picture path that climbs out or carries a query, and a product both ranked and late, or neither.
    expect(bad((s) => { s.preview.items[0].price.value.amount_minor = -1; })).toBeGreaterThan(0);
    expect(bad((s) => { s.preview.items[0].thumb.src = "/v1/thumbs/../x"; })).toBeGreaterThan(0);
    expect(bad((s) => { s.preview.items[0].thumb.src = "/v1/thumbs/th_1?size=big"; })).toBeGreaterThan(0);
    expect(bad((s) => { s.preview.items[0].late = true; })).toBeGreaterThan(0);
    expect(bad((s) => { delete s.preview.items[0].rank; })).toBeGreaterThan(0);
    // An earlier price stays the shop's claim, the how line tafs's, each product's fields closed, its price typed money, and
    // at most twelve products (eight ranked and late finds).
    expect(bad((s) => { s.preview.items[0].was.by = "tafs"; })).toBeGreaterThan(0);
    expect(bad((s) => { s.preview.how.by = "taf"; })).toBeGreaterThan(0);
    expect(bad((s) => { s.preview.items[0].buy_url = "https://www.tv-shop-a.example/checkout"; })).toBeGreaterThan(0);
    expect(bad((s) => { delete s.preview.items[0].price; })).toBeGreaterThan(0);
    expect(bad((s) => { s.preview.items[0].price.value.type = "text"; })).toBeGreaterThan(0);
    expect(bad((s) => { s.preview.items = Array.from({ length: 13 }, () => s.preview.items[1]); })).toBeGreaterThan(0);
  });

  it("takes the taf's reasons as the taf's and the shop's seller, delivery and returns as the shop's, each optional", () => {
    const withFacts = (mutate: (s: Record<string, any>) => void = () => {}) => {
      const s = JSON.parse(JSON.stringify(F.served));
      s.preview.left_out = { text: "Two sets over the budget once delivery was added", by: "taf" };
      Object.assign(s.preview.items[0], {
        reason: { text: "The lowest price for a 55-inch set", by: "taf" },
        trade_off: { text: "No wall mount in the box", by: "taf" },
        seller: { text: "TV Shop A Ltd", by: "them" },
        delivery: { rate: { value: { type: "money", amount_minor: 0, currency: "EUR" }, display: "€0.00" }, min_days: 2, max_days: 4, by: "them" },
        returns: { window: "finite", days: 30, free: true, by: "them" },
      });
      mutate(s);
      return schemaErrors(s, CONTRACT.served).length;
    };
    expect(withFacts()).toBe(0);
    // Each one is optional: the fixture without any of them serves (the test above), and one alone does too.
    expect(withFacts((s) => { for (const k of ["reason", "trade_off", "seller", "delivery"]) delete s.preview.items[0][k]; })).toBe(0);
    // The taf's view never passes as the shop's, nor the shop's facts as the taf's or tafs's.
    expect(withFacts((s) => { s.preview.items[0].reason.by = "them"; })).toBeGreaterThan(0);
    expect(withFacts((s) => { s.preview.items[0].trade_off.by = "tafs"; })).toBeGreaterThan(0);
    expect(withFacts((s) => { s.preview.left_out.by = "them"; })).toBeGreaterThan(0);
    expect(withFacts((s) => { s.preview.items[0].seller.by = "taf"; })).toBeGreaterThan(0);
    expect(withFacts((s) => { s.preview.items[0].delivery.by = "taf"; })).toBeGreaterThan(0);
    expect(withFacts((s) => { s.preview.items[0].returns.by = "tafs"; })).toBeGreaterThan(0);
    // Delivery and returns are typed, never a sentence: each app words them. Closed and non-empty, within planque's bounds.
    expect(withFacts((s) => { s.preview.items[0].delivery.display = "Free, in 2 to 4 days"; })).toBeGreaterThan(0);
    expect(withFacts((s) => { s.preview.items[0].delivery = { by: "them" }; })).toBeGreaterThan(0);
    expect(withFacts((s) => { s.preview.items[0].delivery.max_days = 366; })).toBeGreaterThan(0);
    expect(withFacts((s) => { s.preview.items[0].delivery.rate.value.amount_minor = -1; })).toBeGreaterThan(0);
    expect(withFacts((s) => { s.preview.items[0].returns.window = "30 days"; })).toBeGreaterThan(0);
    expect(withFacts((s) => { s.preview.items[0].returns.free = false; })).toBeGreaterThan(0);
    expect(withFacts((s) => { s.preview.items[0].returns = { window: "unlimited", by: "them" }; })).toBe(0);
    expect(withFacts((s) => { s.preview.items[0].reason.text = ""; })).toBeGreaterThan(0);
    expect(withFacts((s) => { s.preview.items[0].returns.url = "https://www.tv-shop-a.example/returns"; })).toBeGreaterThan(0);
  });

  it("needs its how line, and keeps a was price to the price's currency and the ranks in order, late finds after", () => {
    const missingHow = JSON.parse(JSON.stringify(F.served));
    delete missingHow.preview.how;
    expect(schemaErrors(missingHow, CONTRACT.served).length).toBeGreaterThan(0);
    expect(productsPreviewProblems(F.served.preview)).toEqual([]);
    const p = JSON.parse(JSON.stringify(F.served.preview));
    p.items[0].was = { value: { type: "money", amount_minor: 39900, currency: "USD" }, display: "$399", by: "them" };
    expect(productsPreviewProblems(p)).toEqual(["items[0].was"]);
    const order = JSON.parse(JSON.stringify(F.served.preview));
    order.items[1].rank = 3;
    expect(productsPreviewProblems(order)).toEqual(["items[1].rank"]);
    const late = JSON.parse(JSON.stringify(F.served.preview));
    late.items.push({ ...late.items[0], product: "prd_late", rank: undefined, late: true });
    delete late.items[3].rank;
    expect(productsPreviewProblems(late)).toEqual([]);
    late.items.push({ ...late.items[1], product: "prd_after", rank: 4 });
    expect(productsPreviewProblems(late)).toEqual(["items[4].rank"]);
  });
});
