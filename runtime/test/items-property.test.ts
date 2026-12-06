import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  checkCreate, checkUpdate, ITEM_ICONS, ITEM_LIMITS, ITEM_REASONS, ITEM_STATES, type ItemContext, PRODUCER_KINDS, served,
  type StoredItem,
} from "../src/cloud/items.js";
import { LANGUAGES } from "../src/cloud/words/index.js";
import { schemaErrors } from "./json-schema.js";

const CONTRACT = JSON.parse(readFileSync(new URL("../../contracts/taf-item.json", import.meta.url), "utf8"));

/** A small seeded generator (mulberry32), so a failing run reproduces from its printed seed. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = <T>(xs: readonly T[]): T => xs[int(0, xs.length - 1)]!;
  return { next, int, pick, chance: (p: number) => next() < p };
}
type R = ReturnType<typeof rng>;

const SCRIPTS = ["Latin words ", "كلمات عربية ", "מילים בעברית ", "日本語の言葉", "中文词语", "ข้อความไทย", "😀👨‍👩‍👧 ", "\u202e\u200f\u2066", " \t", "x"];
const CURRENCIES = ["EUR", "USD", "JPY", "KWD", "GBP", "XYZ", "eur", "EURO"];

function str(r: R, max: number): string {
  if (r.chance(0.005)) return "";
  if (r.chance(0.005)) return "\u202e\u200b";
  // Each text starts with a letter, so it's empty once cleaned only when it's meant to be.
  let s = r.pick(["A", "ع", "א", "日", "ก"]);
  const len = r.chance(0.01) ? max + r.int(1, 5) : r.int(1, max);
  while ([...s].length < len) s += r.pick(SCRIPTS);
  return [...s].slice(0, len).join("");
}

function typedValue(r: R): unknown {
  if (r.chance(0.85)) {
    return r.pick([
      { type: "money", amount_minor: r.int(-(10 ** 6), 10 ** 6), currency: r.pick(["EUR", "USD", "JPY", "KWD"]) },
      { type: "money", amount_minor: r.pick([0, 1, 10 ** 13, -(10 ** 13)]), currency: r.pick(["EUR", "JPY", "KWD"]) },
      { type: "date", date: `2026-${String(r.int(1, 12)).padStart(2, "0")}-${String(r.int(1, 28)).padStart(2, "0")}` },
      { type: "datetime", at: r.pick(["2026-12-12T09:30:00Z", "2026-12-12T09:30:00+05:30", "2027-01-01T00:00:00.123-08:00"]) },
      { type: "count", n: r.int(0, 10 ** 9) },
      { type: "duration", seconds: r.int(0, 10 ** 6) },
    ]);
  }
  switch (r.int(0, 6)) {
    case 0: return { type: "money", amount_minor: r.pick([0, 1, -1, 4200, 10 ** 13, 10 ** 13 + 1, 1.5]), currency: r.pick(CURRENCIES) };
    case 1: return { type: "date", date: r.pick(["2026-12-12", "2026-02-30", "12/12/2026"]) };
    case 2: return { type: "datetime", at: r.pick(["2026-12-12T09:30:00Z", "2026-12-12T09:30:00+05:30", "2026-12-12 09:30"]) };
    case 3: return { type: "count", n: r.pick([0, 3, 10 ** 9, -1, 2.5]) };
    case 4: return { type: "duration", seconds: r.pick([0, 5400, 10 ** 9 + 1]) };
    case 5: return r.pick(["€10", "1000 EUR", "ten"]);
    default: return { type: r.pick(["percent", "text"]), text: "12" };
  }
}

const FILES = ["f_png", "f_svg", "f_none"];
const CONNECTIONS = ["conn_shop", "conn_none"];

/** A tool input: mostly well formed, with a share broken in one of the ways a model gets it wrong. */
function input(r: R): Record<string, unknown> {
  const o: Record<string, unknown> = {
    key: r.chance(0.95) ? `k${r.int(0, 10 ** 6)}` : r.pick(["", "has space", "x".repeat(65)]),
    kind: r.chance(0.9) ? `k_${r.int(0, 999)}${r.pick(["", "_x", "z"])}` : r.pick([...PRODUCER_KINDS, "Kind", "", "x".repeat(33)]),
    title: r.chance(0.95) ? { text: str(r, 120), ...(r.chance(0.2) ? { quoted: true } : {}) } : r.pick([undefined, "title", { text: "t", by: "tafs" }]),
  };
  if (r.chance(0.5)) o.kind_label = str(r, 40);
  if (r.chance(0.4)) o.icon = r.chance(0.9) ? r.pick(ITEM_ICONS) : "rocket";
  if (r.chance(0.2)) o.look = r.chance(0.8) ? `look_${r.int(0, 9)}` : r.pick(PRODUCER_KINDS);
  if (r.chance(0.6)) o.state = { code: r.chance(0.9) ? r.pick(ITEM_STATES) : r.pick(["waiting_on_you", "held", "gone"]), ...(r.chance(0.3) ? { note: str(r, 40) } : {}) };
  if (r.chance(0.5)) o.headline = { label: str(r, 40), value: typedValue(r) };
  if (r.chance(0.6)) {
    o.facts = Array.from({ length: r.int(0, ITEM_LIMITS.facts + (r.chance(0.1) ? 1 : 0)) }, () => ({
      label: str(r, 40),
      value: r.chance(0.5) ? { type: "text", text: str(r, 120), ...(r.chance(0.2) ? { quoted: true } : {}) } : typedValue(r),
    }));
  }
  if (r.chance(0.4)) {
    o.preview = r.pick([
      { type: "text", text: str(r, 280) },
      ((cols) => ({ type: "table", columns: Array.from({ length: cols }, () => str(r, 40)), rows: Array.from({ length: r.int(r.chance(0.95) ? 1 : 0, r.chance(0.95) ? 5 : 6) }, () => Array.from({ length: r.chance(0.95) ? cols : r.int(1, 4) }, () => str(r, 120))) }))(r.int(1, r.chance(0.95) ? 4 : 5)),
      { type: r.pick(["image", "chart"]), file: r.pick(FILES), alt: str(r, 120) },
      ...(r.chance(0.2) ? [{ type: "image", url: "https://tracker.example/p.gif", alt: "x" }] : []),
    ]);
  }
  if (r.chance(0.4)) o.steps = Array.from({ length: r.int(0, ITEM_LIMITS.steps + (r.chance(0.1) ? 1 : 0)) }, () => ({ text: str(r, 80), state: { code: r.chance(0.97) ? r.pick(ITEM_STATES) : "held" }, ...(r.chance(0.3) ? { at: "2026-12-06T10:00:00Z" } : {}) }));
  if (r.chance(0.3)) {
    o.links = Array.from({ length: r.int(0, ITEM_LIMITS.links + (r.chance(0.1) ? 1 : 0)) }, () => ({
      connection: r.chance(0.95) ? "conn_shop" : "conn_none",
      url: r.chance(0.9) ? r.pick(["https://admin.shopify.com/orders/1", "https://shop.admin.shopify.com/x"])
        : r.pick(["javascript:alert(1)", "https://admin.shopify.com@evil.example/", "https://1.2.3.4/", "http://admin.shopify.com/", "https://admin.shopify.com.evil.example/"]),
    }));
  }
  if (r.chance(0.2)) o.refs = { from: [r.chance(0.8) ? "quote:Q-1" : r.pick(["quote:Q-2", "bad id"])], ...(r.chance(0.5) ? { file: r.pick(FILES) } : {}) };
  if (r.chance(0.05)) o[r.pick(["display", "by", "actions", "source", "open", "gone", "lines", "tone"])] = "x";
  if (r.chance(0.03)) o[r.pick(["headline", "facts", "preview"])] = null;
  return o;
}

const ctx: ItemContext = {
  connection: async (id) => (id === "conn_shop" ? { host: "admin.shopify.com", app: "Shopify" } : undefined),
  file: async (id) => ({ f_png: { type: "png" as const }, f_svg: { type: "other" as const } })[id],
  item: async (id) => id === "quote:Q-1",
};

const SEED = Number(process.env.ITEMS_SEED) || Math.floor(Math.random() * 2 ** 31);
const RUNS = 5000;

describe("a taf's items, against the contract", () => {
  it("the contract's closed lists and limits are the code's", () => {
    expect(CONTRACT.reasons).toEqual([...ITEM_REASONS]);
    expect(CONTRACT.icons).toEqual([...ITEM_ICONS]);
    expect(CONTRACT.states).toEqual([...ITEM_STATES]);
    expect(CONTRACT.producer_kinds).toEqual([...PRODUCER_KINDS]);
    expect(CONTRACT.limits).toEqual(ITEM_LIMITS);
  });

  it(`keeps and serves, or refuses whole, ${RUNS} generated calls (seed ${SEED}; ITEMS_SEED=${SEED} reruns it)`, async () => {
    console.log(`items property seed: ${SEED}`);
    const r = rng(SEED);
    let kept = 0, refused = 0;
    for (let i = 0; i < RUNS; i++) {
      const call = input(r);
      const where = `seed ${SEED}, call ${i}: ${JSON.stringify(call).slice(0, 400)}`;
      const got = await checkCreate(call, ctx);
      if ("refused" in got) {
        refused++;
        expect(got.refused.length, where).toBeGreaterThan(0);
        for (const x of got.refused) {
          expect(ITEM_REASONS, where).toContain(x.reason);
          expect(typeof x.path, where).toBe("string");
        }
        expect(got, where).not.toHaveProperty("ok");
        continue;
      }
      kept++;
      // What's kept is always a valid call: the same item, sent again, would pass the published input shape.
      const { id, key, kind, fields } = got.ok;
      expect(schemaErrors({ key, kind, ...fields }, CONTRACT.tool_input.create_item, CONTRACT.tool_input), where).toEqual([]);
      const item: StoredItem = { id, key, kind, taf: "taf_1", version: 1, fields, at: "2026-12-06T10:00:00.000Z", updated_at: "2026-12-06T10:00:00.000Z" };
      const lang = r.pick(LANGUAGES);
      const out = served(item, { lang, zone: r.pick(["Europe/Paris", "Asia/Tokyo", "America/Los_Angeles"]), taf: "Desk", apps: () => "Shopify" });
      expect(schemaErrors(JSON.parse(JSON.stringify(out)), CONTRACT.served), `${where} (${lang})`).toEqual([]);
      // An update with a generated call keeps or refuses whole, too.
      const upd = await checkUpdate({ id, set: { ...input(r), key: undefined, kind: undefined } }, item, ctx);
      if ("ok" in upd) expect(schemaErrors({ key, kind, ...upd.ok }, CONTRACT.tool_input.create_item, CONTRACT.tool_input), where).toEqual([]);
      else for (const x of upd.refused) expect(ITEM_REASONS, where).toContain(x.reason);
    }
    console.log(`items property: kept ${kept}, refused ${refused}`);
    // Both ways are exercised every run.
    expect(kept).toBeGreaterThan(RUNS / 20);
    expect(refused).toBeGreaterThan(RUNS / 20);
  }, 60_000);
});
