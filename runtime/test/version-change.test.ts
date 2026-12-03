import { describe, expect, it } from "vitest";
import type { AgentDefinition } from "../src/cloud/agents.js";
import { cardsHoldEveryWrite, definitionChanges, versionChange } from "../src/cloud/version-change.js";

const def = (over: Partial<AgentDefinition> = {}): AgentDefinition => ({
  instructions: "Read the shops' pages and say the price.", model: "m", price: { input: 1, output: 2 } as never, max_tokens: 1000,
  gateway: "https://mcp.example", key_ref: "k", keep: {} as never, max_cost_micro_usd: 500_000, history: 10, ...over,
});

// A Card that holds every call: its count for the whole Card is 0, as KIFF's list reads it.
const held = (actions: string[], extra: Record<string, unknown> = {}) => ({ on_exceed: "owner", grants: actions.map((action) => ({ action })),
  aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }], ...extra });
const runs = (actions: string[]) => ({ on_exceed: "owner", grants: actions.map((action) => ({ action })),
  aggregates: [{ quantity: "count", limit: 10, window: "calendar_day" }] });
const tools = [{ name: "browse_open_aaa1", read_only: false }, { name: "get_balance_aaa1", read_only: true },
  { name: "send_email_k3f9" }, { name: "list_invoices_0nc8", read_only: true }];

describe("A version's change against the live one", () => {
  it("names the definition's fields that differ, whole, with the fields kiff/agents adds left out", () => {
    expect(definitionChanges(def(), def())).toEqual([]);
    expect(definitionChanges({ ...def(), tenant: "t", id: "a" }, def())).toEqual([]);
    // kiff/agents' own number for the stored version: the live one's on the agent, the version's own on it.
    expect(definitionChanges({ ...def(), version: 6 } as AgentDefinition, { ...def({ instructions: "Only read." }), version: 7 } as AgentDefinition)).toEqual(["instructions"]);
    expect(definitionChanges(def(), def({ instructions: "Only read." }))).toEqual(["instructions"]);
    // Any field, at any depth, added or dropped: the budget, a disclosure's tool, the files tool.
    expect(definitionChanges(def(), def({ max_cost_micro_usd: 900_000, instructions: "x" }))).toEqual(["instructions", "max_cost_micro_usd"]);
    expect(definitionChanges(def({ disclose: { line: "AI", in: [{ tool: "a", fields: ["b"] }] } }), def({ disclose: { line: "AI", in: [{ tool: "a", fields: ["c"] }] } }))).toEqual(["disclose"]);
    expect(definitionChanges(def(), def({ files: true }))).toEqual(["files"]);
    // Key order inside a field is not a change.
    expect(definitionChanges(def({ price: { input: 1, output: 2 } as never }), def({ price: { output: 2, input: 1 } as never }))).toEqual([]);
  });

  it("is words only when nothing but the instructions changed, with no draft or setting of its own", () => {
    expect(versionChange(["instructions"], { settings: [] }, true)).toEqual({ kind: "words", changed: ["instructions"], confirm: "tap" });
    expect(versionChange([], { settings: [] }, true)).toMatchObject({ kind: "words", confirm: "tap" });
  });

  it("widens on any other field, a setting of its own, a definition it couldn't read, or a draft KIFF doesn't call narrow", () => {
    expect(versionChange(["instructions", "max_cost_micro_usd"], { settings: [] }, true)).toEqual({ kind: "widen", changed: ["instructions", "max_cost_micro_usd"], confirm: "fingerprint" });
    expect(versionChange(["instructions"], { settings: ["browse"] }, true)).toMatchObject({ kind: "widen", changed: ["instructions", "browse"], confirm: "fingerprint" });
    expect(versionChange(undefined, { settings: [] }, true)).toEqual({ kind: "widen", changed: ["definition_unread"], confirm: "fingerprint" });
    expect(versionChange(["instructions"], { draft: { confirmKey: "critical" }, settings: [] }, true)).toMatchObject({ kind: "widen", confirm: "fingerprint" });
    // A draft KIFF said nothing about: widening.
    expect(versionChange(["instructions"], { draft: {}, settings: [] }, true)).toMatchObject({ kind: "widen", changed: ["instructions", "card"], confirm: "fingerprint" });
  });

  it("is narrow on a draft KIFF confirms in a window, since it widens nothing in force", () => {
    expect(versionChange(["instructions"], { draft: { confirmKey: "window" }, settings: [] }, true)).toEqual({ kind: "narrow", changed: ["instructions", "card"], confirm: "tap" });
  });

  it("asks the fingerprint whenever a Card lets a write run unattended, whatever the kind", () => {
    expect(versionChange(["instructions"], { settings: [] }, false)).toEqual({ kind: "words", changed: ["instructions"], confirm: "fingerprint" });
    expect(versionChange(["instructions"], { draft: { confirmKey: "window" }, settings: [] }, false)).toMatchObject({ kind: "narrow", confirm: "fingerprint" });
  });
});

describe("Whether the Cards in force hold every write", () => {
  it("holds when the only writes are on Cards whose count is 0, and reads run", () => {
    expect(cardsHoldEveryWrite([runs(["get_balance_aaa1", "list_invoices_0nc8"]), held(["browse_open_aaa1", "send_email_k3f9"])], tools)).toBe(true);
    // Reads only: nothing to hold.
    expect(cardsHoldEveryWrite([runs(["get_balance_aaa1"])], tools)).toBe(true);
    // KIFF matches an action ignoring case and spaces around it.
    expect(cardsHoldEveryWrite([runs([" GET_BALANCE_aaa1 "])], tools)).toBe(true);
  });

  it("doesn't hold when a write can run: up to a limit, on a second Card, or with extra room given on a held call", () => {
    expect(cardsHoldEveryWrite([runs(["browse_open_aaa1"])], tools)).toBe(false);
    // The same write held on one Card and allowed on another: a call can run under the second.
    expect(cardsHoldEveryWrite([held(["send_email_k3f9"]), runs(["send_email_k3f9"])], tools)).toBe(false);
    expect(cardsHoldEveryWrite([held(["send_email_k3f9"], { limits: [{ quantity: "count", limit: 3, status: "ok", base_limit: 0, extra_room: 3 }] })], tools)).toBe(false);
    // A count kept for each value of an argument apart isn't the Card's: it lets a call per value run.
    expect(cardsHoldEveryWrite([{ grants: [{ action: "send_email_k3f9" }], aggregates: [{ quantity: "count", limit: 0, per: "to" }] }], tools)).toBe(false);
  });

  // Card counts 1c: KIFF's safety ceiling beside a count of 0 lets no call run; the 0 binds first. Any other count line
  // with room still does.
  it("holds when the only room beside a count of 0 is KIFF's safety ceiling", () => {
    const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
    const zero = { quantity: "count", limit: 0, status: "ok" };
    const withGuard = held(["send_email_k3f9"], { aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }, guard], limits: [zero, { ...guard, status: "ok" }] });
    expect(cardsHoldEveryWrite([withGuard], tools)).toBe(true);
    const { origin: _, ...plain } = guard;
    expect(cardsHoldEveryWrite([{ ...withGuard, limits: [zero, { ...plain, status: "ok" }] }], tools)).toBe(false);
    expect(cardsHoldEveryWrite([{ ...withGuard, limits: [zero, { ...guard, origin: "owner", status: "ok" }] }], tools)).toBe(false);
  });

  it("counts a tool the gateway doesn't list, or lists without read_only true, as a write", () => {
    expect(cardsHoldEveryWrite([runs(["send_email_k3f9"])], tools)).toBe(false);
    expect(cardsHoldEveryWrite([runs(["export_contacts_zz99"])], tools)).toBe(false);
    expect(cardsHoldEveryWrite([runs(["get_balance_aaa1"])], [{ name: "get_balance_aaa1", read_only: "true" }])).toBe(false);
  });

  it("counts a read whose words go out to a third party as a write, however its name is written", () => {
    for (const name of ["web_search_k3f9", "webSearch", "fetchUrl", "googleSearch", "websearch", "read_webpage", "fetch_page", "get_URL", "http_get", "crawlSite",
      "browse_read_aaa1", "runQuery", "lookupCompany"]) {
      expect(cardsHoldEveryWrite([runs([name])], [{ name, read_only: true }]), name).toBe(false);
    }
    // By the vendor's own name too, whatever KIFF's says.
    expect(cardsHoldEveryWrite([runs(["find_k3f9"])], [{ name: "find_k3f9", vendor_tool: "searchWeb", read_only: true }])).toBe(false);
    // A plain read stays one.
    expect(cardsHoldEveryWrite([runs(["list_invoices_0nc8", "get_balance_aaa1"])], tools)).toBe(true);
  });

  it("says no when the Cards or the tools couldn't be read, or a Card has no grants list", () => {
    expect(cardsHoldEveryWrite(undefined, tools)).toBe(false);
    // No Card in force at all: a read that may have missed them, never a yes.
    expect(cardsHoldEveryWrite([], tools)).toBe(false);
    expect(cardsHoldEveryWrite([held(["send_email_k3f9"])], undefined)).toBe(false);
    expect(cardsHoldEveryWrite([{ aggregates: [{ quantity: "count", limit: 0 }] }], tools)).toBe(false);
  });
});
