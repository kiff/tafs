import { describe, expect, it } from "vitest";
import {
  checkCreate, checkUpdate, display, ITEM_ICONS, ITEM_LIMITS, ITEM_REASONS, ITEM_STATES, type ItemContext, readsAsMoney,
  CARD_FACTS, served, type StoredItem,
} from "../src/cloud/items.js";

const ctx: ItemContext = {
  connection: async (id) => (id === "Shopify" ? { host: "admin.shopify.com", app: "Shopify" } : undefined),
  file: async (id) => ({ f_png: { type: "png" as const }, f_svg: { type: "other" as const } })[id],
  item: async (id) => id === "quote:Q-1",
};

const viewer = { lang: "en" as const, zone: "Europe/Paris", taf: "Returns desk", apps: (c: string) => (c === "Shopify" ? "Shopify" : undefined) };

function stored(id: string, kind: string, key: string, fields: StoredItem["fields"]): StoredItem {
  return { id, kind, key, taf: "taf_1", version: 1, fields, at: "2026-12-06T10:00:00Z", updated_at: "2026-12-06T10:00:00Z" };
}

describe("a taf's item, checked", () => {
  it("keeps a whole item and serves every word and value for the viewer", async () => {
    const got = await checkCreate({
      key: "r_9f2", kind: "refund", kind_label: "Refund", icon: "receipt",
      title: { text: "Refunded the duplicate charge on order 4471" },
      state: { code: "done", note: "Refunded" },
      headline: { label: "Amount", value: { type: "money", amount_minor: 4200, currency: "EUR" } },
      facts: [{ label: "Order", value: { type: "text", text: "#4471" } }, { label: "Customer", value: { type: "text", text: "Ana L.", quoted: true } }],
      links: [{ connection: "Shopify", url: "https://admin.shopify.com/store/x/orders/4471" }],
    }, ctx);
    if (!("ok" in got)) throw new Error(JSON.stringify(got));
    expect(got.ok.id).toBe("refund:r_9f2");
    const item = served(stored(got.ok.id, got.ok.kind, got.ok.key, got.ok.fields), viewer);
    expect(item.state).toEqual({ code: "done", label: "Done", tone: "done", note: { text: "Refunded", by: "taf" } });
    expect(item.headline?.display).toBe("€42.00");
    expect(item.source.line).toBe("by Returns desk");
    expect(item.facts?.[1]).toMatchObject({ display: "Ana L.", by: "them" });
    expect(item.links).toEqual([{ text: "Open in Shopify", host: "admin.shopify.com", url: "https://admin.shopify.com/store/x/orders/4471" }]);
    expect(item.kind_label).toEqual({ text: "Refund", by: "taf" });
    expect(item).not.toHaveProperty("actions");
  });

  it("refuses a hostile item whole, with every problem at once and nothing half-kept", async () => {
    const got = await checkCreate({
      key: "x", kind: "purchase", look: "purchase", display: "€10", actions: [{ id: "pay_now" }],
      title: { text: "\u202egnp.exe" },
      state: { code: "waiting_on_you", label: "Paid in full" },
      headline: { label: "Total", value: "€10" },
      facts: [{ label: "Paid", value: { type: "text", text: "€1,000" } }, { label: "Fee", value: { type: "money", amount_minor: 1.5, currency: "EUR" } }],
      links: [
        { connection: "Shopify", url: "javascript:alert(1)" },
        { connection: "Shopify", url: "https://admin.shopify.com@evil.example/x" },
        { connection: "Shopify", url: "https://admin.shopify.com.evil.example/x" },
        { connection: "Shopify", url: "https://admin.shopify.com:8443/x" },
      ],
      preview: { type: "image", file: "f_svg", alt: "chart" },
    }, ctx);
    if (!("refused" in got)) throw new Error("kept");
    const paths = got.refused.map((r) => `${r.path} ${r.reason}`);
    expect(paths).toEqual(expect.arrayContaining([
      "display unknown_field", "actions unknown_field", "kind not_allowed", "look not_allowed", "state.code not_allowed",
      "state.label unknown_field", "headline.value money_as_text", "facts[0].value.text money_as_text",
      "facts[1].value.amount_minor bad_value", "links[0].url bad_link", "links[1].url bad_link", "links[2].url bad_link",
      "links[3].url bad_link", "preview.file bad_value",
    ]));
    for (const r of got.refused) expect(ITEM_REASONS).toContain(r.reason);
  });

  it("strips direction controls from a title and keeps it plain", async () => {
    const got = await checkCreate({ key: "a", kind: "note", title: { text: "\u202egnp.exe\u200f" } }, ctx);
    if (!("ok" in got)) throw new Error(JSON.stringify(got));
    expect(got.ok.fields.title.text).toBe("gnp.exe");
    expect(got.ok.fields.state).toEqual({ code: "in_progress" });
  });

  it("refuses past each limit, never cutting short", async () => {
    const many = Array.from({ length: ITEM_LIMITS.facts + 1 }, (_, i) => ({ label: `F${i}`, value: { type: "count", n: i } }));
    const got = await checkCreate({ key: "a", kind: "note", title: { text: "x".repeat(121) }, facts: many }, ctx);
    expect("refused" in got && got.refused.map((r) => `${r.path} ${r.reason}`)).toEqual(["title.text too_long", "facts too_many"]);
  });

  it("names the allowed icons and states when one is unknown", async () => {
    const got = await checkCreate({ key: "a", kind: "note", icon: "rocket", title: { text: "t" }, state: { code: "held" } }, ctx);
    if (!("refused" in got)) throw new Error("kept");
    expect(got.refused).toEqual([
      { path: "icon", reason: "unknown_icon", allowed: [...ITEM_ICONS] },
      { path: "state.code", reason: "not_allowed", allowed: [...ITEM_STATES] },
    ]);
  });

  it("updates whole fields, clears an optional one with null and appends steps within the cap", async () => {
    const item = stored("trip:T1", "trip", "T1", { title: { text: "Lisbon" }, state: { code: "in_progress" }, preview: { type: "text", text: "Draft" } });
    const got = await checkUpdate({ id: "trip:T1", set: { state: { code: "done" }, preview: null }, add_steps: [{ text: "Booked", state: { code: "done" } }] }, item, ctx);
    if (!("ok" in got)) throw new Error(JSON.stringify(got));
    expect(got.ok).toEqual({ title: { text: "Lisbon" }, state: { code: "done" }, steps: [{ text: "Booked", state: { code: "done" } }] });
    const full = { ...item, fields: { ...item.fields, steps: Array.from({ length: ITEM_LIMITS.steps }, () => ({ text: "s", state: { code: "done" as const } })) } };
    const over = await checkUpdate({ id: "trip:T1", add_steps: [{ text: "one more", state: { code: "done" } }] }, full, ctx);
    expect(over).toEqual({ refused: [{ path: "add_steps", reason: "too_many" }] });
    const keyed = await checkUpdate({ id: "trip:T1", set: { kind: "other", title: null } }, item, ctx);
    expect("refused" in keyed && keyed.refused.map((r) => `${r.path} ${r.reason}`)).toEqual(["set.kind unknown_field", "set.title bad_value"]);
  });

  it("formats money exactly at 10^13 minor units, in currencies with 0, 2 and 3 decimals", () => {
    expect(display({ type: "money", amount_minor: 10 ** 13, currency: "EUR" }, "en", "UTC")).toBe("€100,000,000,000.00");
    expect(display({ type: "money", amount_minor: 1, currency: "JPY" }, "en", "UTC")).toBe("JP¥1");
    expect(display({ type: "money", amount_minor: 1, currency: "KWD" }, "en", "UTC").replace(/\s/gu, " ")).toBe("KWD 0.001");
    expect(display({ type: "money", amount_minor: 0, currency: "USD" }, "en", "UTC")).toBe("US$0.00");
  });

  it("reads money in text only beside a currency's mark", () => {
    for (const s of ["€10", "10 EUR", "$1,000", "1 000 zł"]) expect(readsAsMoney(s), s).toBe(true);
    for (const s of ["#4471", "Q-0042", "3 travellers", "Ana L."]) expect(readsAsMoney(s), s).toBe(false);
  });

  it("refuses a link to another connection's host, an unknown connection and a ref to another taf's item", async () => {
    const got = await checkCreate({
      key: "a", kind: "note", title: { text: "t" },
      links: [{ connection: "Stripe", url: "https://admin.shopify.com/x" }, { connection: "Shopify", url: "https://shopify.evil.example/x" }],
      refs: { from: ["quote:Q-1", "quote:Q-2", "note:a"] },
    }, ctx);
    expect("refused" in got && got.refused.map((r) => `${r.path} ${r.reason}`)).toEqual([
      "links[0].connection not_found", "links[1].url bad_link", "refs.from[1] not_found", "refs.from[2] not_found",
    ]);
  });
});

describe("what a card shows, marked by tafs cloud so no app counts or picks", () => {
  const text = (t: string) => ({ type: "text" as const, text: t });
  const base = { title: { text: "A trip" }, state: { code: "in_progress" as const } };

  it("marks the first four facts card: true and leaves the rest for the opened item", () => {
    const facts = Array.from({ length: 6 }, (_, i) => ({ label: `F${i}`, value: text(`v${i}`) }));
    const item = served(stored("trip:t1", "trip", "t1", { ...base, facts }), viewer);
    expect(CARD_FACTS).toBe(4);
    expect(item.facts?.map((f) => "card" in f && f.card === true)).toEqual([true, true, true, true, false, false]);
    const few = served(stored("trip:t2", "trip", "t2", { ...base, facts: facts.slice(0, 2) }), viewer);
    expect(few.facts?.every((f) => "card" in f && f.card === true)).toBe(true);
  });

  it("marks the first step that isn't done current, and none once every step is done", () => {
    const step = (t: string, code: "done" | "in_progress" | "neutral" | "failed") => ({ text: t, state: { code } });
    const at = (steps: Array<ReturnType<typeof step>>) =>
      served(stored("trip:t3", "trip", "t3", { ...base, steps }), viewer).steps?.map((s) => "current" in s && s.current === true);
    expect(at([step("Booked", "done"), step("Paid", "in_progress"), step("Delivered", "neutral")])).toEqual([false, true, false]);
    expect(at([step("Booked", "done"), step("Paid", "failed"), step("Delivered", "neutral")])).toEqual([false, true, false]);
    expect(at([step("Booked", "neutral"), step("Paid", "done")])).toEqual([true, false]);
    expect(at([step("Booked", "done"), step("Paid", "done")])).toEqual([false, false]);
  });
});
