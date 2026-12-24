import grammarFile from "./card-grammar.json" with { type: "json" };

/**
 * KIFF's Card grammar: what a Card may say (its quantity forms, windows, measures, `on_exceed`, its one guard total and
 * its bounds), as KIFF's `Validate` enforces it. card-grammar.json is kiff/cloud's contract/cardgrammar.json byte for byte
 * (its hashes pinned in card-grammar.test.ts), the file KIFF serves at `GET /v1/contract/card-grammar` with
 * `KIFF-Grammar-SHA256` over its canonical form (GRAMMAR_SHA256 here). tafs cloud keeps no copy of these terms of its own:
 * a check that needs one reads it here, and a change to the grammar comes only from KIFF's file.
 *
 * The file is read once, when this module loads, and read strictly: a missing or unknown key, a repeated id, a window
 * without its reset (or a rolling one without its length), or a guard or bound not in its shape stops the module, never a
 * default. Words stay out: what a window is called is the words', never the grammar's.
 */
export interface CardGrammar {
  quantities: ReadonlyArray<{ id: string; parameter: boolean; per_action: boolean }>;
  windows: ReadonlyArray<{ id: string; resets: "midnight_local" | "rolling" | "never"; minutes?: number }>;
  measures: ReadonlyArray<{ id: string; default_for: string }>;
  on_exceed: ReadonlyArray<{ id: string; held_for_owner: boolean }>;
  guard: { quantity: string; limit: number; window: string; measure: string; per_card_max: number };
  bounds: Readonly<Record<(typeof BOUNDS)[number], number | string>>;
}

const BOUNDS = [
  "grants_min", "totals_min", "per_action_max_min", "zero_count_asks_every_call_on", "hold_expiry_min_seconds",
  "hold_expiry_max_seconds", "hold_expiry_default_seconds", "title_max_characters", "holders_max", "resource_values_max", "resource_value_max_bytes",
  "opens_max", "opening_value_max_bytes",
] as const;

const ID = /^[a-z][a-z0-9_]{0,31}$/;

/** KIFF's grammar as the file says it, read strictly (readCardGrammar); it throws on anything not in the grammar's shape. */
export function readCardGrammar(raw: unknown): CardGrammar {
  const fail = (what: string): never => {
    throw new Error(`card grammar: ${what}`);
  };
  const obj = (v: unknown, keys: readonly string[], optional: readonly string[], at: string): Record<string, unknown> => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return fail(`${at} isn't an object`);
    const o = v as Record<string, unknown>;
    for (const k of Object.keys(o)) if (!keys.includes(k) && !optional.includes(k)) fail(`${at} has an unknown key "${k}"`);
    for (const k of keys) if (!(k in o)) fail(`${at} lacks "${k}"`);
    return o;
  };
  const posInt = (v: unknown, at: string): number => (Number.isSafeInteger(v) && (v as number) > 0 ? (v as number) : fail(`${at} isn't a whole number above 0`));
  const bool = (v: unknown, at: string): boolean => (typeof v === "boolean" ? v : fail(`${at} isn't true or false`));
  const id = (v: unknown, at: string): string => (typeof v === "string" && ID.test(v) ? v : fail(`${at} isn't an id`));
  const list = <T>(v: unknown, at: string, each: (x: unknown, at: string) => T & { id: string }): T[] => {
    if (!Array.isArray(v) || v.length === 0) return fail(`${at} isn't a list with something on it`);
    const out = v.map((x, i) => each(x, `${at}[${i}]`));
    if (new Set(out.map((x) => x.id)).size !== out.length) fail(`${at} names an id twice`);
    return out;
  };

  const top = obj(raw, ["quantities", "windows", "measures", "on_exceed", "guard", "bounds"], [], "the grammar");
  const quantities = list(top.quantities, "quantities", (x, at) => {
    const q = obj(x, ["id", "parameter", "per_action"], [], at);
    return { id: id(q.id, `${at}.id`), parameter: bool(q.parameter, `${at}.parameter`), per_action: bool(q.per_action, `${at}.per_action`) };
  });
  const windows = list(top.windows, "windows", (x, at) => {
    const w = obj(x, ["id", "resets"], ["minutes"], at);
    type Resets = CardGrammar["windows"][number]["resets"];
    const resets: Resets = w.resets === "midnight_local" || w.resets === "rolling" || w.resets === "never" ? w.resets : fail(`${at}.resets isn't one KIFF names`);
    // A window that resets has a length; one that never does has none.
    if (resets === "never" ? "minutes" in w : !("minutes" in w)) fail(`${at}.minutes doesn't go with resets "${resets}"`);
    return { id: id(w.id, `${at}.id`), resets, ...(resets === "never" ? {} : { minutes: posInt(w.minutes, `${at}.minutes`) }) };
  });
  const measures = list(top.measures, "measures", (x, at) => {
    const m = obj(x, ["id", "default_for"], [], at);
    return { id: id(m.id, `${at}.id`), default_for: id(m.default_for, `${at}.default_for`) };
  });
  const onExceed = list(top.on_exceed, "on_exceed", (x, at) => {
    const o = obj(x, ["id", "held_for_owner"], [], at);
    return { id: id(o.id, `${at}.id`), held_for_owner: bool(o.held_for_owner, `${at}.held_for_owner`) };
  });
  const quantityIds = new Set(quantities.map((q) => q.id));
  // Each quantity has exactly one default measure, and each measure is the default of a quantity the grammar names.
  for (const m of measures) if (!quantityIds.has(m.default_for)) fail(`measure "${m.id}" is the default for no quantity`);
  for (const q of quantities) if (measures.filter((m) => m.default_for === q.id).length !== 1) fail(`quantity "${q.id}" hasn't one default measure`);
  if (onExceed.filter((o) => o.held_for_owner).length !== 1) fail("on_exceed hasn't exactly one way that holds for the owner");

  const g = obj(top.guard, ["quantity", "limit", "window", "measure", "per_card_max"], [], "guard");
  const guard = {
    quantity: id(g.quantity, "guard.quantity"), limit: posInt(g.limit, "guard.limit"), window: id(g.window, "guard.window"),
    measure: id(g.measure, "guard.measure"), per_card_max: posInt(g.per_card_max, "guard.per_card_max"),
  };
  if (!quantityIds.has(guard.quantity) || quantities.find((q) => q.id === guard.quantity)!.parameter) fail("guard.quantity isn't a quantity of calls");
  if (!windows.some((w) => w.id === guard.window)) fail("guard.window isn't a window");
  if (measures.find((m) => m.default_for === guard.quantity)?.id !== guard.measure) fail("guard.measure isn't its quantity's default");

  const b = obj(top.bounds, BOUNDS, [], "bounds");
  const bounds = {} as Record<(typeof BOUNDS)[number], number | string>;
  for (const k of BOUNDS) {
    if (k === "zero_count_asks_every_call_on") {
      const on = id(b[k], `bounds.${k}`);
      if (!onExceed.some((o) => o.id === on)) fail(`bounds.${k} isn't an on_exceed`);
      bounds[k] = on;
    } else bounds[k] = posInt(b[k], `bounds.${k}`);
  }
  if ((bounds.hold_expiry_min_seconds as number) > (bounds.hold_expiry_max_seconds as number)) fail("bounds: hold_expiry's least is past its most");
  // KIFF's default wait for a held call (mandate.DefaultHoldExpiry), within its least and most, as KIFF's own Validate holds it.
  const dflt = bounds.hold_expiry_default_seconds as number;
  if (dflt < (bounds.hold_expiry_min_seconds as number) || dflt > (bounds.hold_expiry_max_seconds as number)) fail("bounds: hold_expiry's default is outside its least and most");

  return { quantities, windows, measures, on_exceed: onExceed, guard, bounds };
}

/**
 * The first key an object of a JSON text names twice, or undefined: JSON.parse keeps the last of two quietly, so a
 * grammar that says a bound twice would be read as its second. The text is taken as JSON already (its parse is
 * JSON.parse's); this only walks its strings and braces.
 */
export function repeatedKey(text: string): string | undefined {
  const stack: Array<Set<string> | null> = [];
  let expectKey = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === "\"") {
      let j = i + 1;
      while (j < text.length && text[j] !== "\"") j += text[j] === "\\" ? 2 : 1;
      const str = JSON.parse(text.slice(i, j + 1)) as string;
      i = j;
      const keys = stack[stack.length - 1];
      if (keys && expectKey) {
        if (keys.has(str)) return str;
        keys.add(str);
        expectKey = false;
      }
    } else if (ch === "{") {
      stack.push(new Set());
      expectKey = true;
    } else if (ch === "[") stack.push(null);
    else if (ch === "}" || ch === "]") stack.pop();
    else if (ch === ",") expectKey = stack[stack.length - 1] != null;
  }
  return undefined;
}

/** KIFF's grammar, read from kiff/cloud's file when this module loads. */
export const GRAMMAR: CardGrammar = readCardGrammar(grammarFile);

/**
 * The hex SHA-256 of the grammar's canonical form (RFC 8785), as KIFF serves it in `KIFF-Grammar-SHA256` and its ETag:
 * a KIFF that serves another grammar than tafs cloud reads shows as another digest.
 */
export const GRAMMAR_SHA256 = "fe734aecf3d135dbeedcb4039e7a6d1f01683a4cb328a9b591f0a2d8249ec4af";

/**
 * How long a call a Card holds waits for its owner when the Card asks, as tafs cloud writes `hold_expiry` on the Cards it
 * builds itself: KIFF's own default (`hold_expiry_default_seconds`), in whole hours or minutes where it divides, so the wait tafs
 * cloud writes is the one KIFF's Card lines say.
 */
export const HOLD_EXPIRY_DEFAULT: string = ((s: number) => (s % 3600 === 0 ? `${s / 3600}h` : s % 60 === 0 ? `${s / 60}m` : `${s}s`))(GRAMMAR.bounds.hold_expiry_default_seconds as number);

/** Whether `v` is a `hold_expiry` KIFF takes: a length of time as KIFF writes one ("24h", "1h30m"), inside its least and most. */
export function isHoldExpiry(v: unknown): boolean {
  if (typeof v !== "string" || !/^(?:\d+(?:\.\d+)?[hms])+$/.test(v)) return false;
  const each = { h: 3600, m: 60, s: 1 };
  const seconds = [...v.matchAll(/([\d.]+)([hms])/g)].reduce((n, [, figure, unit]) => n + Number(figure) * each[unit as keyof typeof each], 0);
  return seconds >= (GRAMMAR.bounds.hold_expiry_min_seconds as number) && seconds <= (GRAMMAR.bounds.hold_expiry_max_seconds as number);
}

/** The windows a Card's total may be over, by KIFF's id. */
export const CARD_WINDOWS: ReadonlySet<string> = new Set(GRAMMAR.windows.map((w) => w.id));

/** The `on_exceed` values a Card may have, by KIFF's id. */
export const ON_EXCEED: ReadonlySet<string> = new Set(GRAMMAR.on_exceed.map((o) => o.id));

/** The `on_exceed` that holds a call for the owner (a Card that leaves it unsaid is this one, as KIFF reads a new Card). */
export const ON_EXCEED_OWNER: string = GRAMMAR.on_exceed.find((o) => o.held_for_owner)!.id;

/**
 * A quantity as a Card writes it: a quantity with no parameter by its id (`count`), one with a parameter as
 * `<id>(<argument>)` (`sum(amount)`), the argument as kiff/agents' schema takes it.
 */
export const QUANTITY = new RegExp(
  `^(${GRAMMAR.quantities.map((q) => (q.parameter ? `${q.id}\\([A-Za-z0-9_.]{1,64}\\)` : q.id)).join("|")})$`,
);

/** The measure KIFF counts a total in by default: its quantity's (`count` counts attempts, `sum(...)` effects). */
export function defaultMeasure(quantity: string): string | undefined {
  const q = quantity.trim();
  const kind = q.includes("(") ? q.slice(0, q.indexOf("(")) : q;
  return GRAMMAR.measures.find((m) => m.default_for === kind)?.id;
}

/** KIFF's own total on a Card, never the owner's: a count of calls a calendar day, for no item, marked `guard`. */
export const KIFF_GUARD: Readonly<CardGrammar["guard"]> = GRAMMAR.guard;
