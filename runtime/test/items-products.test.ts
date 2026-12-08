import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AMOUNT_PATTERNS_KEPT, amountInText, amountPatternsKept, PRODUCER_KINDS, productsPreviewProblems } from "../src/cloud/items.js";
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

  // Frames 2 and 3 of the purchase companion: the taf's reasons as the taf's, the shop's delivery and returns as the shop's
  // (from tafs cloud's read of the shop's page, never the taf's text), and actions that only open the taf's chat.
  it("keeps the taf's reasons the taf's, delivery and returns the shop's, and an action to the taf's chat", () => {
    const items = F.served.preview.items as Array<Record<string, { by: string } | undefined>>;
    expect(items.every((i) => i.reason?.by === "taf" && i.trade_off?.by === "taf")).toBe(true);
    expect(items.some((i) => i.delivery?.by === "them") && items.some((i) => i.returns?.by === "them")).toBe(true);
    // A page that doesn't state it leaves it out: the app says it's not stated by the shop.
    expect(items.some((i) => i.delivery === undefined)).toBe(true);
    expect(F.served.preview.left_out.by).toBe("taf");
    const actions = F.served.actions as Array<{ id: string; chat: { taf: string; message?: string } }>;
    expect(actions.map((a) => [a.id, a.chat.taf === F.served.taf, a.chat.message !== undefined])).toEqual([["ask", true, false], ["search_again", true, true]]);
    const bad = (mutate: (s: Record<string, any>) => void) => {
      const s = JSON.parse(JSON.stringify(F.served));
      mutate(s);
      return schemaErrors(s, CONTRACT.served).length;
    };
    for (const by of ["them", "tafs"]) {
      expect(bad((s) => { s.preview.items[0].reason.by = by; }), by).toBeGreaterThan(0);
      expect(bad((s) => { s.preview.items[0].trade_off.by = by; }), by).toBeGreaterThan(0);
      expect(bad((s) => { s.preview.left_out.by = by; }), by).toBeGreaterThan(0);
    }
    for (const by of ["taf", "tafs"]) {
      expect(bad((s) => { s.preview.items[0].delivery.by = by; }), by).toBeGreaterThan(0);
      expect(bad((s) => { s.preview.items[0].returns.by = by; }), by).toBeGreaterThan(0);
    }
    expect(bad((s) => { s.preview.items[0].reason.text = "x".repeat(281); })).toBeGreaterThan(0);
    expect(bad((s) => { s.preview.items[0].delivery.price = "free"; })).toBeGreaterThan(0);
    expect(bad((s) => { delete s.actions[0].chat.taf; })).toBeGreaterThan(0);
    expect(bad((s) => { s.actions[1].chat.send = true; })).toBeGreaterThan(0);
    expect(bad((s) => { s.actions[1].chat.message = ""; })).toBeGreaterThan(0);
  });

  // The producer's security conditions: the only price on a card is the shop's, from a structured offer, and when it was read.
  it("refuses a money amount in the taf's own words, a was not above its price, and a product with no read time", () => {
    // Both lists stay: a later change can't narrow the check, or widen it into the product's own specs, without failing.
    const cur = ["EUR", "USD", "INR", "PLN", "SEK", "CZK", "JPY", "RUB"];
    for (const yes of ["€20 less than model B", "20 € less", "only $379", "EUR 379", "379 EUR", "1 299,00 € delivered", "¥50000", "₹ 2,000",
      "429 eur", "429 euros", "only 429 dollars", "429 rupees", "429 zł", "429 kr", "1 299,- Kč", "٤٢٩ €", "४२९ ₹", "４２９円"]) expect(amountInText(yes, cur), yes).toBe(true);
    for (const no of ["The cheapest of the 3 shops that answered.", "A 55-inch QLED panel", "55-inch QLED", "LED 55 is brighter", "4K at 120 Hz", "KD-55X85L",
      "2 HDMI 2.1 ports", "3 Dolby Vision modes", "30% brighter", "rated 4.5 by 1 200 buyers", "1 an de garantie", "Returns within 30 days",
      "It costs more than model B.", "2 Europe plugs"]) expect(amountInText(no, cur), no).toBe(false);
    // Only the preview's own currencies count: "K" is the kina's sign and "KD" the dinar's, never refused unless a price is in them.
    expect(amountInText("4K at 120 Hz", ["EUR"])).toBe(false);
    // Each language's false friends, with the one currency the sentence's word comes from: a name before a number is an
    // everyday word, and a weight word after one is a weight. A refused preview drops the whole product card.
    for (const [no, c] of [["Livre 2 jours plus tôt", "GBP"], ["Lire 2 recensioni", "GBP"], ["Pesa 2 kg menos", "MXN"], ["El peso 2,5 kg menos", "MXN"],
      ["Resolução real 4K", "BRL"], ["De rand 2 mm dunner", "ZAR"], ["Garansi resmi Amerika 2 tahun", "USD"], ["Fabricado no Brasil 2 anos", "BRL"],
      ["Euro 6 emissions", "EUR"], ["British 2-pin plug", "GBP"], ["La libra 2 kg", "GBP"], ["A 5 pound lighter frame", "GBP"],
      ["Etwa 5 Pfund leichter", "GBP"], ["2 polskie sklepy", "PLN"], ["3 české obchody", "CZK"],
      ["2 български магазина", "BGN"],
      ["3 British shops", "GBP"], ["2 britische Läden", "GBP"], ["2 Swiss shops", "CHF"], ["2 Danish shops", "DKK"], ["2 Turkish shops", "TRY"],
      ["2 sterling silver rings", "GBP"], ["2 dollar-store brands", "USD"], ["Model B: 2 euro-plugs included", "EUR"]] as const) expect(amountInText(no, [c]), no).toBe(false);
    // The amounts beside them stay caught, CJK signs with the next word straight after them included.
    for (const [yes, c] of [["20 euros less", "EUR"], ["R$ 20 a menos", "BRL"], ["20 reais a menos", "BRL"], ["20 Euro weniger", "EUR"],
      ["20 britische Pfund weniger", "GBP"], ["20 British pounds less", "GBP"], ["£20 less", "GBP"], ["20 lei mai ieftin", "RON"], ["CHF 20", "CHF"],
      ["₹20", "INR"], ["2000円安い", "JPY"], ["2만 원 저렴", "KRW"], ["便宜20元", "CNY"], ["o 20 korun levnější", "CZK"], ["20 TL daha ucuz", "TRY"],
      ["20 pesos menos", "MXN"], ["20 rand cheaper", "ZAR"], ["20 złotych taniej", "PLN"],
      ["20 лева по-евтино", "BGN"],
      ["20 ש״ח פחות", "ILS"], ['20 ש"ח פחות', "ILS"], ["20 שקלים פחות", "ILS"], ["₪20", "ILS"], ["20 Franken weniger", "CHF"],
      ["20 kronor billigare", "SEK"], ["20 DKK billigere", "DKK"]] as const) expect(amountInText(yes, [c]), yes).toBe(true);
    // A shop's page chooses the codes, so a thousand different sets keep a bounded cache, and a code Intl doesn't know is
    // only itself.
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (let i = 0; i < 1000; i++) amountInText("2 shops", ["EUR", `Q${letters[Math.floor(i / 26) % 26]}${letters[i % 26]}`]);
    expect(amountPatternsKept()).toBeLessThanOrEqual(AMOUNT_PATTERNS_KEPT);
    expect(amountInText("20 QQQ less", ["QQQ"])).toBe(true);
    expect(amountInText("20 euros less", ["EUR", "QZZ"])).toBe(true);
    const p = JSON.parse(JSON.stringify(F.served.preview));
    p.items[0].reason.text = "€20 less than model B";
    p.items[1].trade_off.text = "It costs 30 euros more.";
    p.left_out.text = "Two TVs over €600.";
    expect(productsPreviewProblems(p)).toEqual(["left_out", "items[0].reason", "items[1].trade_off"]);
    // A was is a strikethrough above the price, never equal to it or below.
    const was = JSON.parse(JSON.stringify(F.served.preview));
    was.items[0].was.value.amount_minor = was.items[0].price.value.amount_minor;
    expect(productsPreviewProblems(was)).toEqual(["items[0].was"]);
    const noTime = JSON.parse(JSON.stringify(F.served));
    delete noTime.preview.items[0].read_at;
    expect(schemaErrors(noTime, CONTRACT.served).length).toBeGreaterThan(0);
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
