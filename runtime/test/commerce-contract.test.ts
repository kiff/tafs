import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sha256 } from "../src/cloud/jcs.js";

// contracts/commerce-v1.json and its fixtures: the v1 commerce contract, written by hand while the apps build their
// screens on fake data. This reader holds every fixture to the contract's fields, types and enums, and keeps the money
// rules true: integer minor units, one shop and one currency per cart, totals that add up.
const root = new URL("../../contracts/", import.meta.url);
const contract = JSON.parse(readFileSync(new URL("commerce-v1.json", root), "utf8"));
const dir = new URL("commerce-v1-fixtures/", root);
const fixtures: Record<string, any> = Object.fromEntries(
  readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => [f, JSON.parse(readFileSync(new URL(f, dir), "utf8"))]),
);
const objects = contract.objects;
const codes: string[] = contract.refusal_codes.map((c: { code: string }) => c.code);
const ISO = /^[A-Z]{3}$/;
const DATETIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;

// Checks one value against a field's spec: a type name, "a|b|null", "enum:x|y", "t[]", a nested object or [object].
function check(value: unknown, spec: unknown, path: string): void {
  if (Array.isArray(spec)) {
    expect(Array.isArray(value), path).toBe(true);
    (value as unknown[]).forEach((v, i) => check(v, spec[0], `${path}[${i}]`));
    return;
  }
  if (typeof spec === "object" && spec !== null) {
    expect(typeof value === "object" && value !== null && !Array.isArray(value), path).toBe(true);
    expect(Object.keys(value as object).sort(), path).toEqual(Object.keys(spec).sort());
    for (const [k, s] of Object.entries(spec)) check((value as Record<string, unknown>)[k], s, `${path}.${k}`);
    return;
  }
  const s = spec as string;
  if (s.startsWith("enum:")) {
    const allowed = s.slice(5).split("|");
    expect(allowed, `${path} = ${JSON.stringify(value)}`).toContain(value === null ? "null" : value);
    return;
  }
  const alts = s.split("|");
  if (value === null) {
    expect(alts, `${path} is null`).toContain("null");
    return;
  }
  const errors: string[] = [];
  for (const alt of alts.filter((a) => a !== "null")) {
    try {
      one(value, alt, path);
      return;
    } catch (e) {
      errors.push(String(e));
    }
  }
  throw new Error(`${path}: ${JSON.stringify(value)} is not ${s}\n${errors.join("\n")}`);
}

function one(value: unknown, t: string, path: string): void {
  if (t.endsWith("[]")) {
    expect(Array.isArray(value), path).toBe(true);
    (value as unknown[]).forEach((v, i) => one(v, t.slice(0, -2), `${path}[${i}]`));
    return;
  }
  switch (t) {
    case "string": expect(typeof value, path).toBe("string"); return;
    case "boolean": expect(typeof value, path).toBe("boolean"); return;
    case "integer": expect(Number.isInteger(value), path).toBe(true); return;
    case "object": expect(typeof value === "object" && !Array.isArray(value), path).toBe(true); return;
    case "datetime": expect(value, path).toMatch(DATETIME); return;
    case "refusal_code": expect(codes, path).toContain(value); return;
    default:
      expect(objects[t], `${path}: unknown type ${t}`).toBeTruthy();
      check(value, objects[t].fields, path);
  }
}

const is = (o: unknown, t: string, path: string) => check(o, objects[t].fields, path);

function moneyFieldsAreIntegers(o: unknown, path: string): void {
  if (Array.isArray(o)) return o.forEach((v, i) => moneyFieldsAreIntegers(v, `${path}[${i}]`));
  if (typeof o !== "object" || o === null) return;
  for (const [k, v] of Object.entries(o)) {
    if (k.endsWith("_minor") && v !== null) expect(Number.isInteger(v) && (v as number) >= 0, `${path}.${k}`).toBe(true);
    if (k === "currency" && v !== null) {
      expect(v, `${path}.${k}`).toMatch(ISO);
      // A currency outside the table is refused, never shown at 2 digits.
      expect(Object.keys(contract.money.minor_unit_digits), `${path}.${k}`).toContain(v);
      expect(contract.money.minor_unit_digits_allowed, `${path}.${k}`).toContain(contract.money.minor_unit_digits[v as string]);
    }
    moneyFieldsAreIntegers(v, `${path}.${k}`);
  }
}

const allEvents = () => Object.values(fixtures).flatMap((f) => f.events ?? []);
const F = (name: string) => fixtures[name];

describe("the commerce v1 contract", () => {
  it("puts checkouts, approvals and orders behind KIFF, and everything else on tafs cloud", () => {
    for (const c of contract.calls) {
      const kiff = /\/v1\/(checkouts|orders)/.test(c.call);
      expect(c.served_by, c.call).toBe(kiff ? "kiff" : "tafs_cloud");
      if (kiff) expect(c.relayed_by, c.call).toBe("tafs_cloud");
    }
    expect(contract.calls.find((c: { call: string }) => c.call.endsWith("/approve")).caller).toBe("the person's device only");
  });

  it("lists every refusal code once, with its money state and its next step among the next steps the apps know", () => {
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).toEqual(expect.arrayContaining(["merchant", "currency_not_card", "shop_bot_check", "total_changed", "over_card_limit", "approval_expired", "pay_not_described", "out_of_stock", "payment_unknown", "test_mode"]));
    const kinds = objects.next_step.fields.kind.slice(5).split("|");
    for (const c of contract.refusal_codes) {
      expect(["none", "settled", "unknown"]).toContain(c.money);
      for (const k of c.next_steps) expect(kinds).toContain(k);
    }
    // Only an unknown payment leaves money unknown, and nothing retries it or a bot check.
    expect(contract.refusal_codes.filter((c: { money: string }) => c.money === "unknown").map((c: { code: string }) => c.code)).toEqual(["payment_unknown"]);
    for (const c of ["shop_bot_check", "payment_unknown"]) expect(contract.refusal_codes.find((r: { code: string }) => r.code === c).can_retry).toBe(false);
  });

  it("keeps the order's states equal to KIFF's purchase case states", () => {
    const purchase = JSON.parse(readFileSync(new URL("purchase.json", root), "utf8"));
    const e = (s: string) => s.slice(5).split("|").sort();
    expect(e(objects.order.fields.state)).toEqual(purchase.states.case.map((s: { state: string }) => s.state).sort());
    expect(e(objects.order.fields.payment)).toEqual([...purchase.states.money].sort());
    expect(e(objects.order.fields.order_state)).toEqual([...purchase.states.order].sort());
    expect(e(objects.order.fields.reconciliation)).toEqual([...purchase.execution.outcome].sort());
  });

  it("signs KIFF's purchase answer, built from the checkout, and adds no signed format of its own", () => {
    const purchase = JSON.parse(readFileSync(new URL("purchase.json", root), "utf8"));
    // One builder for KIFF's answer: it reproduces purchase.json's own vector, then the checkout fixture's.
    const build = (a: { tenant: string; exception_id: string; answer: string; next_step: string; note: string; hold_version: number; signed_at: string }, c: { case_id: string; version: number; digest: string }) =>
      ["kiff.answer.v1", a.tenant, a.exception_id, a.answer, a.next_step, a.note, String(a.hold_version), a.signed_at, `purchase:${c.case_id}:${c.version}:${c.digest}`].join("\n");
    expect(build(purchase.answer.vector, purchase.answer.value.purchase)).toBe(purchase.answer.vector.message);
    const { checkout, answer } = fixtures["approval.json"];
    const msg = build({ ...answer, tenant: checkout.tenant, exception_id: checkout.hold.exception_id, hold_version: checkout.hold.hold_version }, { case_id: checkout.id, version: checkout.version, digest: checkout.case_digest });
    expect(msg).toBe(answer.message);
    expect(checkout.id).toMatch(/^pc_/);
    expect(contract.signing.answer_format).toBe("purchase.json#answer");
    expect(contract.signed_bytes).toBeUndefined();
    expect(contract.signing.words_check).toMatch(/refuses to sign/);
  });
});

describe("the commerce v1 fixtures", () => {
  it("are all marked as example data, with synthetic shops only", () => {
    expect(Object.keys(fixtures).length).toBeGreaterThanOrEqual(10);
    for (const [name, f] of Object.entries(fixtures)) {
      expect(f.example_data, name).toBe(true);
      expect(f.note, name).toMatch(/^Example data/);
      for (const m of JSON.stringify(f).matchAll(/https?:\/\/([^/"]+)/g)) expect(m[1], name).toMatch(/\.(example|invalid)$/);
    }
  });

  it("hold every object to the contract's fields, types and enums, and every amount to integer minor units", () => {
    for (const [name, f] of Object.entries(fixtures)) {
      moneyFieldsAreIntegers(f, name);
      if (f.search) is(f.search, "search", `${name}.search`);
      (f.events ?? []).forEach((e: unknown, i: number) => is(e, "event", `${name}.events[${i}]`));
      if (f.product) is(f.product, "product", `${name}.product`);
      if (f.cart) is(f.cart, "cart", `${name}.cart`);
      if (f.checkout) is(f.checkout, "checkout", `${name}.checkout`);
      (f.orders ?? []).forEach((o: unknown, i: number) => is(o, "order", `${name}.orders[${i}]`));
      (f.refusals ?? []).forEach((r: unknown, i: number) => is(r, "refusal", `${name}.refusals[${i}]`));
      if (f.phone_only) is(f.phone_only, "checkout", `${name}.phone_only`);
      if (f.seller_unstated) is(f.seller_unstated, f.checkout ? "checkout" : "product", `${name}.seller_unstated`);
      if (f.other_currency) is(f.other_currency.checkout, "checkout", `${name}.other_currency.checkout`);
      (f.regions ?? []).forEach((g: any, i: number) => {
        is(g.search, "search", `${name}.regions[${i}].search`);
        g.events.forEach((e: unknown, j: number) => is(e, "event", `${name}.regions[${i}].events[${j}]`));
        is(g.refusal, "refusal", `${name}.regions[${i}].refusal`);
      });
    }
  });

  it("carries exactly the one object its kind names on each event", () => {
    for (const e of allEvents()) {
      for (const k of ["shop_line", "product", "late"]) expect(e[k] === null, `${e.id}.${k}`).toBe(e.kind !== k);
    }
  });

  it("shows search lines in every end state the screens draw, and never retries a bot check", () => {
    const lines = F("search-shop-lines.json").events.map((e: any) => e.shop_line);
    expect(new Set(lines.map((l: any) => l.state))).toEqual(new Set(["searching", "found", "slow", "stopped", "timed_out", "none"]));
    const bot = lines.find((l: any) => l.reason === "bot_check");
    expect(bot).toMatchObject({ state: "stopped", final: true });
    expect(bot.next_steps.map((n: any) => n.kind)).toEqual(["open_in_your_chrome"]);
    for (const l of lines) for (const n of l.next_steps) expect(n.label).toBeTruthy();
    // Nothing comes after a final line for the same shop.
    const seenFinal = new Set<string>();
    for (const l of lines) {
      expect(seenFinal.has(l.shop_domain), l.shop_domain).toBe(false);
      if (l.final) seenFinal.add(l.shop_domain);
    }
    for (const l of lines) if (l.state === "none") expect(l.reason).toBeNull();
  });

  it("numbers the result cards once, and gives a late find no number and the price it beats", () => {
    const shown = F("results-cards.json").events.map((e: any) => e.product);
    expect(shown.map((p: any) => p.rank)).toEqual([1, 2, 3]);
    const late = F("late-lower-price.json").events.filter((e: any) => e.kind === "late").map((e: any) => e.late);
    const lower = late.find((l: any) => l.kind === "lower_price");
    const beaten = shown.find((p: any) => p.id === lower.beats_product_id);
    expect(beaten).toBeTruthy();
    expect(lower.was_minor).toBe(beaten.price_minor);
    expect(lower.product.price_minor).toBeLessThan(lower.was_minor);
    expect(lower.product.currency).toBe(beaten.currency);
    for (const l of late) expect(l.product.rank).toBeNull();
  });

  it("opens a link only on the product's own shop, named before it opens", () => {
    const f = F("product-detail.json");
    expect(new URL(f.product.url).hostname.endsWith(f.product.shop.domain)).toBe(true);
    expect(f.link_sheet.domain).toBe(f.product.shop.domain);
    expect(f.link_sheet.address).toBe(f.product.url);
    expect(Object.values(f.product.seller).every(Boolean)).toBe(true);
    expect(f.product.returns_policy).toBeTruthy();
    expect(f.product.image_refs.length).toBeGreaterThan(0);
    // A "was" price only from the feed's 30-day prior price, and above today's.
    expect(f.product.prior_30d_minor).toBeGreaterThan(f.product.price_minor);
  });

  it("names images only by KIFF refs, never by a shop's address", () => {
    const products = [
      ...allEvents().filter((e: any) => e.product).map((e: any) => e.product),
      ...allEvents().filter((e: any) => e.late).map((e: any) => e.late.product),
      F("product-detail.json").product,
      ...F("regions.json").regions.flatMap((g: any) => g.events.filter((e: any) => e.product).map((e: any) => e.product)),
    ];
    for (const p of products) for (const r of [p.thumb_ref, ...p.image_refs]) expect(r, p.id).toMatch(/^(th|img)_[a-z0-9_]+$/);
  });

  it("adds a cart up from its lines, keeps it to one shop and currency, and holds back the maximum until the shop signs", () => {
    const est = F("cart-estimate.json").cart;
    const priced = F("cart-priced.json").cart;
    for (const c of [est, priced]) {
      const lines = c.lines.reduce((s: number, l: any) => s + l.qty * l.unit_minor, 0);
      expect(c.total_minor).toBe(lines + (c.delivery_minor ?? 0) - c.discounts_minor);
    }
    expect(est).toMatchObject({ total_is_estimate: true, hash: null, max_hold_minor: null, expires_at: null });
    expect(priced.total_is_estimate).toBe(false);
    expect(priced.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(priced.max_hold_minor).toBeGreaterThanOrEqual(priced.total_minor);
    expect(priced.version).toBeGreaterThan(est.version);
    expect([priced.id, priced.shop_domain, priced.currency]).toEqual([est.id, est.shop_domain, est.currency]);
    // A signed checkout lasts 15 minutes at most.
    expect(Date.parse(priced.expires_at) - Date.parse(priced.priced_at)).toBeLessThanOrEqual(15 * 60 * 1000);
  });

  it("binds the approval to the priced cart's case digest and total, and signs the words it shows", () => {
    const priced = F("cart-priced.json").cart;
    const { checkout } = F("approval.json");
    expect(checkout.case_digest).toBe(priced.hash);
    expect(checkout.signed_total_minor).toBe(priced.total_minor);
    expect(checkout.max_hold_minor).toBe(priced.max_hold_minor);
    expect([checkout.currency, checkout.shop_domain, checkout.expires_at]).toEqual([priced.currency, priced.shop_domain, priced.expires_at]);
    expect(checkout.approval.words_sha256).toBe(sha256(checkout.approval.words));
    expect(checkout.seller).toEqual(priced.seller);
    expect(checkout.approval.approve_on).toEqual(["phone_biometric", "security_key"]);
    // The words are KIFF's approval words for the case: every key purchase.json's have, delivery included, plus only the declared additions.
    const purchase = JSON.parse(readFileSync(new URL("purchase.json", root), "utf8"));
    const kiffKeys = Object.keys(purchase.approval.value.words);
    const added: string[] = objects.checkout.words.added;
    for (const ck of [checkout, F("approval.json").phone_only, F("approval.json").seller_unstated, F("approval.json").other_currency.checkout]) {
      const keys = Object.keys(ck.approval.words);
      expect(keys, ck.id).toEqual(expect.arrayContaining(kiffKeys));
      for (const k of keys) expect([...kiffKeys, ...added], `${ck.id}.${k}`).toContain(k);
      expect(ck.approval.words.delivery, ck.id).toBeTruthy();
    }
    // The approval names the statement descriptor the order will carry.
    expect(checkout.approval.words.statement).toContain(F("orders.json").orders.find((o: any) => o.state === "done").statement_name);
    // A policy can narrow who may sign; a device that can't sign shows the shared "Approve on your phone" instead of the prompt.
    expect(F("approval.json").phone_only.approval.approve_on).toEqual(["phone_biometric"]);
    expect(F("approval.json").cannot_sign.words).toBe("Approve on your phone");
  });

  it("draws an order in every case state KIFF has, and names who charged once money was taken", () => {
    const orders = F("orders.json").orders;
    expect(new Set(orders.map((o: any) => o.state))).toEqual(new Set(objects.order.fields.state.slice(5).split("|")));
    for (const o of orders) {
      // An authorization never means ordered: only reconciliation says so.
      if (o.payment === "authorized") {
        expect(o.reconciliation, o.id).not.toBe("ordered");
        expect(o.order_state, o.id).not.toBe("confirmed");
      }
      if (o.order_state === "confirmed") expect(o.reconciliation, o.id).toBe("ordered");
      expect(o.bought_for, o.id).toMatch(/bought for you by tafs/);
      if (["captured", "refunded", "disputed"].includes(o.payment)) {
        for (const k of ["charged_by", "statement_name", "returns_to", "disputes_to"]) expect(o[k], `${o.id}.${k}`).toBeTruthy();
      }
      if (o.state === "unknown") expect(o.refusal).toMatchObject({ code: "payment_unknown", money: "unknown" });
      expect(o.timeline.length, o.id).toBeGreaterThan(0);
    }
  });

  it("has one refusal per code, in the code's own money state and next step", () => {
    const refusals = F("refusals.json").refusals;
    expect(refusals.map((r: any) => r.code).sort()).toEqual([...codes].sort());
    for (const r of refusals) {
      const c = contract.refusal_codes.find((x: any) => x.code === r.code);
      expect(r.money, r.code).toBe(c.money);
      expect(r.can_retry, r.code).toBe(c.can_retry);
      expect(r.next_steps.map((n: any) => n.kind), r.code).toEqual(c.next_steps);
      for (const n of r.next_steps) expect(n.label, r.code).toBeTruthy();
    }
    // A Card window is KIFF's id, worded by each app; the limit is in minor units.
    const limit = refusals.find((r: any) => r.code === "over_card_limit");
    expect(contract.card_windows.ids).toContain(limit.card_window);
    expect(Number.isInteger(limit.limit_minor)).toBe(true);
    for (const r of refusals) if (r.code !== "over_card_limit") expect(r.card_window, r.code).toBeNull();
    const changed = refusals.find((r: any) => r.code === "total_changed");
    expect(changed.now_minor).not.toBe(changed.was_minor);
  });

  it("searches from a photo used once, and says so", () => {
    const f = F("photo-search.json");
    expect(f.search.photo).toBe(true);
    expect(f.search.photo_note).toMatch(/not kept/);
    expect(f.unclear.words).toBeTruthy();
  });

  it("draws the same screens in other regions: a currency with no minor digits and a right-to-left locale, words in the search's locale", () => {
    const regions = F("regions.json").regions;
    const currencies = regions.map((g: any) => g.search.currency);
    expect(currencies.some((c: string) => contract.money.minor_unit_digits[c] === 0)).toBe(true);
    expect(regions.some((g: any) => /^(ar|he|fa|ur)\b/.test(g.search.locale))).toBe(true);
    for (const g of regions) {
      for (const e of g.events) {
        if (e.product) {
          expect(e.product.currency).toBe(g.search.currency);
          expect(e.product.shop.country).toBe(g.search.country);
        }
      }
      // Server words are in the search's locale: not plain ASCII for these two.
      expect(g.search.ack).toMatch(/[^\x00-\x7f]/);
      expect(g.refusal.words).toMatch(/[^\x00-\x7f]/);
    }
  });

  it("bounds the most the card can hold, says it in the words, and names both currencies when the issuer converts", () => {
    const { checkout, other_currency } = F("approval.json");
    const fx = other_currency.checkout;
    const r = contract.rules;
    expect(r.signed_total_root).toMatch(/planque\/checkout\/v2/);
    for (const k of ["untrusted_text", "links", "order_readers", "event_stream", "your_chrome", "max_hold", "other_currency"]) expect(r[k], k).toBeTruthy();
    // Same currency: the total plus the case's price rule, never more.
    expect(checkout.currency).toBe(checkout.card_currency);
    expect(checkout.conversion).toBeNull();
    expect(checkout.max_hold_minor).toBe(checkout.signed_total_minor + checkout.price_rule_up_to_minor);
    // Another currency isn't served in v1: refused before approval, and the fixture says so.
    expect(other_currency.not_served_yet).toBe(true);
    expect(r.other_currency).toMatch(/currency_not_card/);
    expect(codes).toContain("currency_not_card");
    // Its shape for later: the converted estimate plus the fee plus a stated margin, in the card's currency.
    expect(fx.currency).not.toBe(fx.card_currency);
    const c = fx.conversion;
    expect(fx.max_hold_minor).toBe(c.card_total_estimate_minor + c.fee_minor + c.margin_minor);
    expect(fx.approval.words.card_total).toBeTruthy();
    expect(fx.approval.words_sha256).toBe(sha256(fx.approval.words));
    for (const k of [checkout, fx]) expect(k.approval.words.grant).toMatch(/up to/);
  });

  it("only ever sends products whose link is on the shop's own site", () => {
    const products = [
      ...allEvents().filter((e: any) => e.product).map((e: any) => e.product),
      ...allEvents().filter((e: any) => e.late).map((e: any) => e.late.product),
      F("product-detail.json").product,
      ...F("regions.json").regions.flatMap((g: any) => g.events.filter((e: any) => e.product).map((e: any) => e.product)),
    ];
    for (const p of products) {
      const host = new URL(p.url).hostname;
      expect(host === p.shop.domain || host.endsWith("." + p.shop.domain), p.id).toBe(true);
    }
  });

  it("says plainly when a shop doesn't state its seller or returns policy, and still allows Approve", () => {
    expect(contract.rules.seller_unstated).toMatch(/commerce\.seller_unstated/);
    expect(contract.rules.seller_unstated).toMatch(/Approve is allowed without a seller line/);
    for (const t of ["product", "cart", "checkout"]) {
      expect(objects[t].fields.seller, t).toBe("seller|null");
      expect(objects[t].fields.returns_policy, t).toBe("string|null");
    }
    const p = F("product-detail.json");
    expect([p.seller_unstated.seller, p.seller_unstated.returns_policy]).toEqual([null, null]);
    expect(p.seller_unstated_note.line).toBe("commerce.seller_unstated");
    const ck = F("approval.json").seller_unstated;
    expect([ck.seller, ck.returns_policy]).toEqual([null, null]);
    // Its approval words are still KIFF's for the case, delivery included, without the seller and returns lines.
    expect(ck.approval.words.delivery).toBeTruthy();
    expect(ck.approval.words.seller).toBeUndefined();
    expect(ck.approval.words_sha256).toBe(sha256(ck.approval.words));
    expect(ck.approval.approve_on.length).toBeGreaterThan(0);
    // The words a person signs never name a seller the case doesn't: no legal name from any fixture appears in them.
    const legalNames = new Set<string>();
    const collect = (o: any): void => {
      if (Array.isArray(o)) return o.forEach(collect);
      if (o && typeof o === "object") {
        if (typeof o.legal_name === "string") legalNames.add(o.legal_name);
        Object.values(o).forEach(collect);
      }
    };
    Object.values(fixtures).forEach(collect);
    expect(legalNames.size).toBeGreaterThan(0);
    const signed = JSON.stringify(ck.approval.words);
    for (const n of legalNames) expect(signed, n).not.toContain(n);
    expect(F("approval.json").seller_unstated_line.line).toBe("commerce.seller_unstated");
  });
});
