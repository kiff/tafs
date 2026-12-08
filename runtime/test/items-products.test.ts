import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRODUCER_KINDS } from "../src/cloud/items.js";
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
  });
});
