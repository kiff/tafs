import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { ALLOW_FROM_NOW_OFFERED, buyRoute, DEFAULT_WAYS, HELD_WAY_WAIT_MS, loadTerms, type RouteFacts, type TermsRow, verdictFor, type Way, wayFor, waysOf, waysWithChoice } from "../src/cloud/buy-route.js";
import { HANDOFF_WAIT_MS } from "../src/cloud/yourstep.js";

// Example hosts only: public text never names a shop. The table's real rows stay in a private store.
const NOW = new Date("2026-12-08T15:00:00Z");
const TERMS: TermsRow[] = [
  { host: "shop-silent.example", country: "DE", verdict: "silent", read_on: "2026-11-29" },
  { host: "shop-silent.example", country: "FR", verdict: "forbids", read_on: "2026-11-29" },
  { host: "shop-limit.example", country: "ES", verdict: "silent_reuse_limit", read_on: "2026-11-29" },
  { host: "shop-approved-only.example", country: "US", verdict: "forbids_unless_approved", read_on: "2026-11-29" },
  { host: "shop-forbids.example", country: "JP", verdict: "forbids", read_on: "2026-11-29" },
  { host: "shop-stale.example", country: "DE", verdict: "allows", read_on: "2026-08-01" },
];
/** Every fact that lets our browser buy, for a silent shop in Germany. */
const ALL_IN: RouteFacts = {
  host: "shop-silent.example", country: "DE", terms: TERMS, now: NOW, robotsAllows: true, botCheckSeen: false, cardCovers: true,
  checkoutFillable: true, paySite: true, deliveryMatches: true, languageShown: true, chromeOnline: true,
};

describe("buy_route: the route to buy, from facts", () => {
  it("reads a host's verdict for its country, from fresh rows only, the weakest when the country is uncertain", () => {
    expect(verdictFor({ host: "shop-silent.example", country: "DE", terms: TERMS, now: NOW })).toBe("silent");
    expect(verdictFor({ host: "SHOP-SILENT.example", country: "fr", terms: TERMS, now: NOW })).toBe("forbids");
    // Country uncertain: the weakest row for the host.
    expect(verdictFor({ host: "shop-silent.example", terms: TERMS, now: NOW })).toBe("forbids");
    // No row for that country, no row at all, or older than 90 days: unknown.
    expect(verdictFor({ host: "shop-silent.example", country: "IT", terms: TERMS, now: NOW })).toBe("unknown");
    expect(verdictFor({ host: "shop-new.example", country: "DE", terms: TERMS, now: NOW })).toBe("unknown");
    expect(verdictFor({ host: "shop-stale.example", country: "DE", terms: TERMS, now: NOW })).toBe("unknown");
    // Country uncertain, one fresh silent row and one stale forbids row: the stale row counts as unknown, the weakest.
    const mixed: TermsRow[] = [{ host: "shop-mixed.example", country: "GB", verdict: "silent", read_on: "2026-11-29" }, { host: "shop-mixed.example", country: "US", verdict: "forbids", read_on: "2026-08-01" }];
    expect(verdictFor({ host: "shop-mixed.example", terms: mixed, now: NOW })).toBe("unknown");
    expect(buyRoute({ ...ALL_IN, host: "shop-mixed.example", country: undefined, terms: mixed }).route).toBe("R4");
    // A row dated in the future, or with no date to read, counts as unknown.
    expect(verdictFor({ host: "shop-future.example", country: "DE", terms: [{ host: "shop-future.example", country: "DE", verdict: "allows", read_on: "2027-06-01" }], now: NOW })).toBe("unknown");
    expect(verdictFor({ host: "shop-undated.example", country: "DE", terms: [{ host: "shop-undated.example", country: "DE", verdict: "allows", read_on: "soon" }], now: NOW })).toBe("unknown");
    // A look-alike host is another host.
    expect(verdictFor({ host: "shop-silent.example.evil.example", country: "DE", terms: TERMS, now: NOW })).toBe("unknown");
  });

  it("takes the shop's own MCP or API first, under every verdict", () => {
    for (const host of ["shop-silent.example", "shop-forbids.example", "shop-new.example"]) {
      expect(buyRoute({ ...ALL_IN, host, shopApi: true }).route, host).toBe("R1");
    }
    // Only when the Card covers the purchase, so the route given is one the person can finish.
    expect(buyRoute({ ...ALL_IN, shopApi: true, cardCovers: false }).refused.R1).toBe("card_doesnt_cover");
  });

  it("drives our browser only when every fact allows it, and names the first that doesn't", () => {
    expect(buyRoute(ALL_IN)).toEqual({ route: "R2", verdict: "silent", refused: { R1: "no_shop_api" } });
    const steps: Array<[Partial<RouteFacts>, string]> = [
      [{ robotsAllows: false }, "robots_disallow"],
      [{ botCheckSeen: true }, "shop_checks_robots"],
      [{ cardCovers: false }, "card_doesnt_cover"],
      [{ checkoutFillable: false }, "payment_frame"],
      [{ paySite: false }, "not_a_pay_site"],
      [{ deliveryMatches: false }, "doesnt_deliver_there"],
      [{ languageShown: false }, "order_screen_language"],
    ];
    for (const [change, code] of steps) expect(buyRoute({ ...ALL_IN, ...change }).refused.R2, code).toBe(code);
    // A bot check steps down to their Chrome, robots.txt doesn't (it holds for their Chrome too).
    expect(buyRoute({ ...ALL_IN, botCheckSeen: true }).route).toBe("R3");
    expect(buyRoute({ ...ALL_IN, robotsAllows: false }).route).toBe("R4");
  });

  it("counts every fact it doesn't know as the weaker answer", () => {
    for (const k of ["robotsAllows", "botCheckSeen", "cardCovers", "checkoutFillable", "paySite", "deliveryMatches", "languageShown"] as const) {
      const f = { ...ALL_IN } as Record<string, unknown>;
      delete f[k];
      expect(buyRoute(f as unknown as RouteFacts).route, k).not.toBe("R2");
    }
    const noChrome = { ...ALL_IN, botCheckSeen: true } as Record<string, unknown>;
    delete noChrome.chromeOnline;
    expect(buyRoute(noChrome as unknown as RouteFacts).route).toBe("R4");
    // Their Chrome with robots.txt not known: never R3, and robots.txt is why.
    const robotsUnknown = { ...ALL_IN, botCheckSeen: true } as Record<string, unknown>;
    delete robotsUnknown.robotsAllows;
    const a = buyRoute(robotsUnknown as unknown as RouteFacts);
    expect(a.route).toBe("R4");
    expect(a.refused.R3).toBe("robots_disallow");
  });

  it("a read date that isn't a real day counts as unknown, and isn't a row the loader takes", () => {
    for (const read_on of ["2026-02-30", "2026-11-31", "2026-13-01", "2026-11-29T00:00:00Z", "29 Nov 2026"]) {
      expect(verdictFor({ host: "shop-silent.example", country: "DE", now: NOW, terms: [{ host: "shop-silent.example", country: "DE", verdict: "silent", read_on }] }), read_on).toBe("unknown");
    }
    expect(verdictFor({ host: "shop-silent.example", country: "DE", now: NOW, terms: [{ host: "shop-silent.example", country: "DE", verdict: "silent", read_on: "2026-11-30" }] })).toBe("silent");
    const b = new TextEncoder().encode(JSON.stringify([{ ...TERMS[0], read_on: "2026-11-31" }]));
    expect(loadTerms(b, createHash("sha256").update(b).digest("hex")).problem).toBe("bad_row");
  });

  it("never lets their Chrome go round a forbids or an unknown verdict: the link only", () => {
    for (const [host, country, code] of [["shop-forbids.example", "JP", "shop_forbids_agents"], ["shop-approved-only.example", "US", "shop_forbids_agents"], ["shop-new.example", "DE", "shop_terms_unread"]] as const) {
      const a = buyRoute({ ...ALL_IN, host, country });
      expect(a.route, host).toBe("R4");
      expect(a.refused, host).toEqual({ R1: "no_shop_api", R2: code, R3: code });
    }
    expect(buyRoute({ ...ALL_IN, host: "shop-limit.example", country: "ES" }).route).toBe("R2");
  });

  it("only steps down during a purchase, never back up", () => {
    expect(buyRoute({ ...ALL_IN, floor: "R3" })).toEqual({ route: "R3", verdict: "silent", refused: { R1: "no_shop_api", R2: "stepped_down" } });
    expect(buyRoute({ ...ALL_IN, shopApi: true, floor: "R2" }).route).toBe("R2");
    expect(buyRoute({ ...ALL_IN, chromeOnline: false, botCheckSeen: true, floor: "R2" }).route).toBe("R4");
    // A floor that isn't a route counts as the link, never a step back up.
    expect(buyRoute({ ...ALL_IN, shopApi: true, floor: "R9" as never }).route).toBe("R4");
  });
});

describe("buy_route: the terms table loads only at its pinned sha256", () => {
  const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
  const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
  const good = enc({ rows: TERMS });

  it("loads every row when the bytes match the pin, in either case", () => {
    expect(loadTerms(good, sha(good))).toEqual({ rows: TERMS });
    expect(loadTerms(good, sha(good).toUpperCase()).rows).toHaveLength(TERMS.length);
    expect(loadTerms(enc(TERMS), sha(enc(TERMS))).rows).toEqual(TERMS);
  });
  it("uses no row when the pin is missing, malformed or another table's", () => {
    expect(loadTerms(good, undefined)).toEqual({ rows: [], problem: "sha_unpinned" });
    expect(loadTerms(good, "abc")).toEqual({ rows: [], problem: "sha_unpinned" });
    const changed = enc({ rows: [...TERMS, { host: "shop-x.example", country: "DE", verdict: "allows", read_on: "2026-12-01" }] });
    expect(loadTerms(changed, sha(good))).toEqual({ rows: [], problem: "sha_mismatch" });
  });
  it("uses no row when the table holds one it can't read", () => {
    const bad = (row: unknown) => { const b = enc({ rows: [TERMS[0], row] }); return loadTerms(b, sha(b)); };
    expect(bad({ ...TERMS[0], verdict: "maybe" })).toEqual({ rows: [], problem: "bad_row" });
    expect(bad({ ...TERMS[0], host: "Shop.EXAMPLE" }).problem).toBe("bad_row");
    expect(bad({ ...TERMS[0], country: "de" }).problem).toBe("bad_row");
    expect(bad({ ...TERMS[0], read_on: "29/11/2026" }).problem).toBe("bad_row");
    expect(bad(null).problem).toBe("bad_row");
    const notJson = new TextEncoder().encode("{rows:");
    expect(loadTerms(notJson, sha(notJson)).problem).toBe("not_json");
    const noRows = enc({ table: [] });
    expect(loadTerms(noRows, sha(noRows)).problem).toBe("not_rows");
  });
  it("a table not used leaves every shop unknown, so the route is the link", () => {
    const { rows } = loadTerms(good, sha(enc([])));
    expect(verdictFor({ ...ALL_IN, terms: rows })).toBe("unknown");
    expect(buyRoute({ ...ALL_IN, terms: rows }).route).toBe("R4");
  });
});

describe("the Card's ways, in the person's order (design/payment-way-chosen.md)", () => {
  // Every fact that lets each way fit.
  const all: RouteFacts = { ...ALL_IN, shopApi: true };

  it("takes the first of the Card's ways the facts allow, in the Card's order, not the strongest", () => {
    expect(wayFor(all, ["shop_system", "card_on_page"])).toMatchObject({ way: "shop_system", route: "R1" });
    // The person put their own Chrome first: it's taken, though the shop's system would fit.
    expect(wayFor(all, ["chrome_ready", "shop_system"])).toMatchObject({ way: "chrome_ready", route: "R3" });
    // No shop system: the default's second way.
    expect(wayFor({ ...all, shopApi: false }, DEFAULT_WAYS)).toMatchObject({ way: "card_on_page", route: "R2" });
  });

  it("never steps to a way the Card doesn't name: it asks, offering the ways that fit, the shop's page always among them", () => {
    // The payment company's own form (a fill is out) and no shop system: the default's two ways don't fit.
    const frame = { ...all, shopApi: false, checkoutFillable: false };
    const r = wayFor(frame, DEFAULT_WAYS);
    expect(r).toEqual({ needs_way: true, fits: ["chrome_ready", "shop_page"], verdict: "silent",
      refused: { shop_system: "no_shop_api", card_on_page: "payment_frame" } });
    // No Chrome paired: only the shop's page fits (the words' frame 3).
    expect(wayFor({ ...frame, chromeOnline: false }, DEFAULT_WAYS)).toMatchObject({ needs_way: true, fits: ["shop_page"] });
    // The Card allows Chrome too (frame 4): taken, with no question.
    expect(wayFor(frame, ["shop_system", "card_on_page", "chrome_ready"])).toMatchObject({ way: "chrome_ready" });
  });

  it("a Card with no ways, or ways it can't read, allows none: every purchase asks", () => {
    expect(wayFor(all, [])).toMatchObject({ needs_way: true, fits: ["shop_system", "card_on_page", "chrome_ready", "shop_page"] });
    expect(waysOf(["card_on_page", "pay_anyhow", "card_on_page", 7, "shop_page"])).toEqual(["card_on_page", "shop_page"]);
    expect(waysOf("shop_page")).toEqual([]);
    expect(wayFor(all, waysOf(["ask_me", "fallback"]))).toMatchObject({ needs_way: true });
  });

  it("keeps the checkout's floor: a way already tried at this checkout is never taken again, or offered", () => {
    // Stepped down to Chrome: the shop's page form, tried first, isn't taken again, though the Card names it first.
    expect(wayFor({ ...all, floor: "R3" }, ["card_on_page", "chrome_ready"])).toMatchObject({ way: "chrome_ready", route: "R3" });
    // Every fact allows the shop's system, and buyRoute keeps the floor: so does wayFor.
    expect(buyRoute({ ...all, floor: "R3" }).route).toBe("R3");
    expect(wayFor({ ...all, floor: "R3" }, ["shop_system", "card_on_page"])).toEqual({ needs_way: true, verdict: "silent",
      fits: ["chrome_ready", "shop_page"], refused: { shop_system: "stepped_down", card_on_page: "stepped_down" } });
    // A floor it can't read counts as the link, as in buyRoute: only the shop's page is left.
    expect(wayFor({ ...all, floor: "R9" as never }, DEFAULT_WAYS)).toMatchObject({ needs_way: true, fits: ["shop_page"] });
    // At the floor itself the way still fits.
    expect(wayFor({ ...all, floor: "R2" }, DEFAULT_WAYS)).toMatchObject({ way: "card_on_page", route: "R2" });
  });

  it("allows a way from now on only as the Card's one changed line, after the ways it had", () => {
    expect(waysWithChoice(DEFAULT_WAYS, "chrome_ready")).toEqual(["shop_system", "card_on_page", "chrome_ready"]);
    expect(waysWithChoice(["shop_page"], "shop_page")).toEqual(["shop_page"]);
    // The Card it came from is untouched: nothing changes until the person signs.
    const card: Way[] = ["card_on_page"];
    waysWithChoice(card, "shop_page");
    expect(card).toEqual(["card_on_page"]);
  });
});

describe("contracts/payment-ways.json says what wayFor does", () => {
  const C = JSON.parse(readFileSync(new URL("../../contracts/payment-ways.json", import.meta.url), "utf8")) as {
    ways: Array<{ id: Way; route: string }>; default: Way[]; held: { example: { fits: Way[]; refused: Record<string, string> } };
    allow_from_now: { offered: boolean; example: { before: Way[]; chosen: Way; after: Way[] } };
  } & { held: { wait: { hours: number } } };
  it("names the same ways, routes and default, and its examples are wayFor's own answers", () => {
    expect(C.ways.map((w) => w.id)).toEqual(["shop_system", "card_on_page", "chrome_ready", "shop_page"]);
    expect(C.ways.map((w) => w.route)).toEqual(["R1", "R2", "R3", "R4"]);
    expect(C.default).toEqual([...DEFAULT_WAYS]);
    const held = wayFor({ ...ALL_IN, shopApi: false, checkoutFillable: false }, C.default);
    expect(held).toMatchObject({ needs_way: true, fits: C.held.example.fits, refused: C.held.example.refused });
    const e = C.allow_from_now.example;
    expect(waysWithChoice(e.before, e.chosen)).toEqual(e.after);
  });
  it("says the owner's two open points as the code holds them: no \"Allow this way from now on…\" yet, and a week's wait", () => {
    expect(C.allow_from_now.offered).toBe(ALLOW_FROM_NOW_OFFERED);
    expect(ALLOW_FROM_NOW_OFFERED).toBe(false);
    expect(C.held.wait.hours * 3600_000).toBe(HELD_WAY_WAIT_MS);
    expect(HELD_WAY_WAIT_MS).toBe(HANDOFF_WAIT_MS);
  });
  it("words a refund's way as the tool the Card opens, never a field of the Card", () => {
    const R = (C as unknown as { refund: { field: unknown; example: { chosen_tool: string; card_opens: string[]; stays_closed: string[] } } }).refund;
    expect(R.field).toBeNull();
    expect(R.example.card_opens).toEqual([R.example.chosen_tool]);
    expect(R.example.stays_closed).not.toContain(R.example.chosen_tool);
    expect(Object.keys((C as unknown as { card_rule: { example: object } }).card_rule.example)).toEqual(["ways"]);
  });
});
