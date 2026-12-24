import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CARD_WINDOWS, defaultMeasure, GRAMMAR, GRAMMAR_SHA256, KIFF_GUARD, ON_EXCEED, ON_EXCEED_OWNER, QUANTITY, readCardGrammar, repeatedKey, HOLD_EXPIRY_DEFAULT } from "../src/cloud/card-grammar.js";
import { sha256 } from "../src/cloud/jcs.js";
import { isKiffsGuard, KIFF_COUNT_A_DAY } from "../src/cloud/rules.js";

const FILE = new URL("../src/cloud/card-grammar.json", import.meta.url);
const raw = () => JSON.parse(readFileSync(FILE, "utf8")) as Record<string, any>;

describe("KIFF's Card grammar (kiff/cloud's contract/cardgrammar.json)", () => {
  it("is KIFF's file byte for byte, and its digest is the one KIFF serves", () => {
    // The sha-256 of kiff/cloud's contract/cardgrammar.json as cloud#935 makes it (its default wait for a held call,
    // hold_expiry_default_seconds). When KIFF's file changes, this copy and both hashes change with it.
    expect(createHash("sha256").update(readFileSync(FILE)).digest("hex")).toBe("32f9066000f08f9b1d26726656e98eb4b94639d9123a2dbf1483e08757253695");
    // KIFF-Grammar-SHA256 and the route's ETag: the sha-256 of the file's canonical form (RFC 8785).
    expect(sha256(raw())).toBe(GRAMMAR_SHA256);
  });

  it("names no key twice in any object: JSON.parse would keep only the second", () => {
    const text = readFileSync(FILE, "utf8");
    expect(repeatedKey(text)).toBeUndefined();
    expect(repeatedKey(text.replace('"opens_max": 6,', '"opens_max": 6,\n  "opens_max": 60,'))).toBe("opens_max");
    expect(repeatedKey(text.replace('"limit": 10000,', '"limit": 10000, "limit": 1,'))).toBe("limit");
    // The same key in two objects, or a key's name as a value, is no repeat.
    expect(repeatedKey('{"a": {"id": "x"}, "b": {"id": "x"}, "c": ["id", "id"], "d": "a"}')).toBeUndefined();
    expect(repeatedKey('{"a\\"b": 1, "a\\"b": 2}')).toBe('a"b');
  });

  it("says what tafs cloud's checks read, each pinned as a literal here", () => {
    // The whole grammar as one literal: any change to KIFF's file, a bound included, is read here first.
    expect(GRAMMAR).toEqual({
      quantities: [{ id: "count", parameter: false, per_action: false }, { id: "sum", parameter: true, per_action: true }],
      windows: [
        { id: "calendar_day", resets: "midnight_local", minutes: 1440 }, { id: "rolling_1h", resets: "rolling", minutes: 60 },
        { id: "rolling_24h", resets: "rolling", minutes: 1440 }, { id: "rolling_7d", resets: "rolling", minutes: 10080 },
        { id: "lifetime", resets: "never" },
      ],
      measures: [{ id: "attempts", default_for: "count" }, { id: "effects", default_for: "sum" }],
      on_exceed: [{ id: "owner", held_for_owner: true }, { id: "refuse", held_for_owner: false }],
      guard: { quantity: "count", limit: 10000, window: "calendar_day", measure: "attempts", per_card_max: 1 },
      bounds: {
        grants_min: 1, totals_min: 1, per_action_max_min: 1, zero_count_asks_every_call_on: "owner", hold_expiry_min_seconds: 60,
        hold_expiry_max_seconds: 604800, hold_expiry_default_seconds: 86400, title_max_characters: 60, holders_max: 20, resource_values_max: 100,
        resource_value_max_bytes: 256, opens_max: 6, opening_value_max_bytes: 64,
      },
    });
    // A change to any of these is a change to what KIFF signs: it comes with KIFF's file, and this test says it.
    expect(KIFF_GUARD).toEqual({ quantity: "count", limit: 10000, window: "calendar_day", measure: "attempts", per_card_max: 1 });
    expect(KIFF_COUNT_A_DAY).toBe(10000);
    expect([...CARD_WINDOWS]).toEqual(["calendar_day", "rolling_1h", "rolling_24h", "rolling_7d", "lifetime"]);
    expect([...ON_EXCEED]).toEqual(["owner", "refuse"]);
    expect(ON_EXCEED_OWNER).toBe("owner");
    expect(defaultMeasure("count")).toBe("attempts");
    expect(defaultMeasure("sum(amount)")).toBe("effects");
    expect(defaultMeasure(" sum(amount) ")).toBe("effects");
    expect(defaultMeasure("max(amount)")).toBeUndefined();
    for (const q of ["count", "sum(amount)", "sum(line_items.total)"]) expect(QUANTITY.test(q), q).toBe(true);
    for (const q of ["sum", "sum()", "count(amount)", "max(amount)", "sum(a b)", ` count`, `sum(${"a".repeat(65)})`]) expect(QUANTITY.test(q), q).toBe(false);
    expect(GRAMMAR.bounds).toMatchObject({ zero_count_asks_every_call_on: "owner", hold_expiry_max_seconds: 604800, opens_max: 6 });
  });

  // tafs cloud writes the wait on the Cards it builds itself (Coach's lookups, the doors, the phone) from KIFF's default,
  // so the wait a Card holds a call for is the one KIFF's Card lines say.
  it("writes a held call's wait from KIFF's default, in KIFF's duration form", () => {
    expect(GRAMMAR.bounds.hold_expiry_default_seconds).toBe(86400);
    expect(HOLD_EXPIRY_DEFAULT).toBe("24h");
  });

  it("takes KIFF's own count only in the guard's shape", () => {
    const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
    expect(isKiffsGuard(guard)).toBe(true);
    for (const other of [{ limit: 9999 }, { limit: 10001 }, { window: "rolling_24h" }, { quantity: "sum(amount)" }, { per: "customer" }, { origin: "owner" }]) {
      expect(isKiffsGuard({ ...guard, ...other }), JSON.stringify(other)).toBe(false);
    }
  });

  it("reads the file strictly: anything not in the grammar's shape stops it, never a default", () => {
    expect(readCardGrammar(raw())).toEqual(GRAMMAR);
    const broken: Array<[string, (g: Record<string, any>) => void]> = [
      ["a key missing", (g) => delete g.measures],
      ["an unknown key", (g) => (g.ceiling = 3)],
      ["a window named twice", (g) => g.windows.push({ ...g.windows[0] })],
      ["a window without its reset", (g) => delete g.windows[1].resets],
      ["a rolling window without its length", (g) => delete g.windows[1].minutes],
      ["a length on a window that never resets", (g) => (g.windows[4].minutes = 60)],
      ["a length of 0", (g) => (g.windows[0].minutes = 0)],
      ["a reset KIFF doesn't name", (g) => (g.windows[0].resets = "weekly")],
      ["no windows", (g) => (g.windows = [])],
      ["a guard of 0", (g) => (g.guard.limit = 0)],
      ["a guard in another measure", (g) => (g.guard.measure = "effects")],
      ["a guard over a window that isn't one", (g) => (g.guard.window = "rolling_30d")],
      ["a guard on a quantity with a parameter", (g) => (g.guard.quantity = "sum")],
      ["a guard with extra room", (g) => (g.guard.room = 10)],
      ["a bound missing", (g) => delete g.bounds.opens_max],
      ["a bound of 0", (g) => (g.bounds.holders_max = 0)],
      ["a bound that isn't a whole number", (g) => (g.bounds.title_max_characters = 60.5)],
      ["an ask-every-call on that isn't an on_exceed", (g) => (g.bounds.zero_count_asks_every_call_on = "ask")],
      ["a hold's least past its most", (g) => (g.bounds.hold_expiry_min_seconds = 604801)],
      ["a hold's default wait below its least", (g) => (g.bounds.hold_expiry_default_seconds = 1)],
      ["a hold's default wait past its most", (g) => (g.bounds.hold_expiry_default_seconds = 604801)],
      ["a measure that is no quantity's default", (g) => (g.measures[1].default_for = "max")],
      ["a quantity with no default measure", (g) => g.quantities.push({ id: "max", parameter: true, per_action: true })],
      ["two on_exceeds that hold for the owner", (g) => (g.on_exceed[1].held_for_owner = true)],
      ["an id that isn't one", (g) => (g.windows[0].id = "Calendar Day")],
    ];
    for (const [what, change] of broken) {
      const g = raw();
      change(g);
      expect(() => readCardGrammar(g), what).toThrow(/^card grammar: /);
    }
  });
});
