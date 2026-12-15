import { readFileSync } from "node:fs";
import { isAccountItem } from "../src/cloud/account.js";
import { describe, expect, it } from "vitest";
import { CHAT_LINES_DONE_KEPT_MS, CHAT_LINES_MAX, chatLinesAccess, chatLinesKey, type KeptLine, keepLines, lineID, linesFor, linesOf, readLines, seenFrom, servedLines } from "../src/cloud/chatlines.js";
import { memoryCoach } from "./fakes.js";
import { wordsIn } from "../src/cloud/words/index.js";

const TAF = "agt_refunds";
const NOW = new Date("2026-12-15T09:00:00Z");
const at = (h: number) => new Date(Date.UTC(2026, 11, 15, h)).toISOString();
const none = new Set<string>();

describe("the state lines, from the read", () => {
  it("writes one needs-you line for a case waiting on the person, and an update for one that's working", () => {
    const { lines, changed } = linesOf(TAF, [], { cases: [{ id: "c1", status: "waiting_on_you", at: at(8) }, { id: "c2", status: "working", at: at(7) }], caseRuns: none }, NOW);
    expect(changed).toBe(true);
    expect(lines).toEqual([
      { id: lineID(TAF, "c2"), kind: "update", item: "c2", item_kind: "case", state: "working", at: at(7) },
      { id: lineID(TAF, "c1"), kind: "needs_you", item: "c1", item_kind: "case", state: "waiting_on_you", at: at(8) },
    ]);
  });

  it("changes nothing when the read finds every item where its line left it", () => {
    const first = linesOf(TAF, [], { cases: [{ id: "c1", status: "working", at: at(7) }], caseRuns: none }, NOW).lines;
    const again = linesOf(TAF, first, { cases: [{ id: "c1", status: "working", at: at(7) }], caseRuns: none }, NOW);
    expect(again.changed).toBe(false);
    expect(again.lines).toEqual(first);
  });

  it("updates an item's line in place when its state moves: one row that changes, with the same id", () => {
    const first = linesOf(TAF, [], { cases: [{ id: "c1", status: "working", at: at(7) }], caseRuns: none }, NOW).lines;
    const { lines } = linesOf(TAF, first, { cases: [{ id: "c1", status: "waiting_on_you", at: at(8) }], caseRuns: none }, NOW);
    expect(lines).toEqual([{ id: first[0]!.id, kind: "needs_you", item: "c1", item_kind: "case", state: "waiting_on_you", at: at(8) }]);
  });

  it("dates a change now when the item's own time is older than its line, so the thread order holds", () => {
    const first = linesOf(TAF, [], { cases: [{ id: "c1", status: "working", at: at(8) }], caseRuns: none }, NOW).lines;
    const { lines } = linesOf(TAF, first, { cases: [{ id: "c1", status: "handled", at: at(6) }], caseRuns: none }, NOW);
    expect(lines[0]).toMatchObject({ kind: "done", state: "handled", at: NOW.toISOString() });
  });

  it("turns a line done only when the read shows its case handled or closed", () => {
    const first = linesOf(TAF, [], { cases: [{ id: "c1", status: "waiting_on_you", at: at(7) }], caseRuns: none }, NOW).lines;
    expect(linesOf(TAF, first, { cases: [{ id: "c1", status: "closed", at: at(8) }], caseRuns: none }, NOW).lines[0]).toMatchObject({ kind: "done", state: "closed" });
    expect(linesOf(TAF, first, { cases: [{ id: "c1", status: "handled", at: at(8) }], caseRuns: none }, NOW).lines[0]).toMatchObject({ kind: "done", state: "handled" });
  });

  it("keeps a line as it was when the read doesn't list its item, or didn't read the cases at all: never done for something still open", () => {
    const first = linesOf(TAF, [], { cases: [{ id: "c1", status: "waiting_on_you", at: at(7) }], caseRuns: none }, NOW).lines;
    for (const seen of [{ cases: [], caseRuns: none }, { caseRuns: none }]) {
      const after = linesOf(TAF, first, seen, NOW);
      expect(after.changed).toBe(false);
      expect(after.lines).toEqual(first);
    }
  });

  it("gives no line to an item that's already closed the first time the read sees it: there was nothing to tell", () => {
    expect(linesOf(TAF, [], { cases: [{ id: "c1", status: "handled", at: at(7) }], caseRuns: none }, NOW)).toEqual({ lines: [], changed: false });
  });

  it("writes a needs-you line for a paused run, then working once it's answered, then done once it ends", () => {
    const paused = linesOf(TAF, [], { runs: [{ id: "r1", status: "PAUSED", updated: at(7) }], caseRuns: none }, NOW).lines;
    expect(paused).toEqual([{ id: lineID(TAF, "r1"), kind: "needs_you", item: "r1", item_kind: "run", state: "waiting_on_you", at: at(7) }]);
    const running = linesOf(TAF, paused, { runs: [{ id: "r1", status: "RUNNING", updated: at(8) }], caseRuns: none }, NOW).lines;
    expect(running[0]).toMatchObject({ kind: "update", state: "working", at: at(8) });
    expect(linesOf(TAF, running, { runs: [{ id: "r1", status: "COMPLETED", updated: at(8) }], caseRuns: none }, NOW).lines[0]).toMatchObject({ kind: "done", state: "handled" });
  });

  it("says a run that failed or was cancelled stopped, never handled: nothing was handled", () => {
    const paused = linesOf(TAF, [], { runs: [{ id: "r1", status: "PAUSED", updated: at(7) }], caseRuns: none }, NOW).lines;
    for (const end of ["ERROR", "CANCELLED"] as const) {
      const [line] = linesOf(TAF, paused, { runs: [{ id: "r1", status: end, updated: at(8) }], caseRuns: none }, NOW).lines;
      expect(line).toMatchObject({ kind: "done", state: "stopped" });
      expect(servedLines([line!], wordsIn("en"))[0]!.words).toBe("Stopped");
    }
  });

  it("says a run paused on nothing but the vendor's event waits for them, never that it needs the person", () => {
    const event = { call_id: "c", tool: "t", input: {}, operation: "o", expires: at(9), kind: "event" };
    const card = { call_id: "d", tool: "t", input: {}, operation: "o", expires: at(9), kind: "card" };
    expect(linesOf(TAF, [], { runs: [{ id: "r1", status: "PAUSED", updated: at(7), requirements: [event] }], caseRuns: none }, NOW).lines[0])
      .toMatchObject({ kind: "update", state: "waiting_on_them" });
    expect(linesOf(TAF, [], { runs: [{ id: "r2", status: "PAUSED", updated: at(7), requirements: [event, card] }], caseRuns: none }, NOW).lines[0])
      .toMatchObject({ kind: "needs_you", state: "waiting_on_you" });
    expect(linesOf(TAF, [], { runs: [{ id: "r3", status: "PAUSED", updated: at(7), requirements: [{ ...card, answered: at(8) }, event] }], caseRuns: none }, NOW).lines[0])
      .toMatchObject({ state: "waiting_on_them" });
  });

  it("keeps a line for every open item past the cap: the cap drops only done lines", () => {
    const open = Array.from({ length: CHAT_LINES_MAX + 1 }, (_, i) => ({ id: `c${i}`, status: "waiting_on_you" as const, at: at(1) }));
    expect(linesOf(TAF, [], { cases: open, caseRuns: none }, NOW).lines).toHaveLength(CHAT_LINES_MAX + 1);
  });

  it("gives a run that never paused no line, and a paused run a case stands for none of its own", () => {
    expect(linesOf(TAF, [], { runs: [{ id: "r1", status: "COMPLETED", updated: at(7) }, { id: "r2", status: "RUNNING", updated: at(7) }], caseRuns: none }, NOW).lines).toEqual([]);
    expect(linesOf(TAF, [], { runs: [{ id: "r3", status: "PAUSED", updated: at(7) }], caseRuns: new Set(["r3"]) }, NOW).lines).toEqual([]);
  });

  it("drops a done line after its week, and the oldest done lines past the cap, but never an open item's line", () => {
    const old: KeptLine = { id: lineID(TAF, "old"), kind: "done", item: "old", item_kind: "case", state: "handled", at: new Date(NOW.getTime() - CHAT_LINES_DONE_KEPT_MS - 1).toISOString() };
    const r = linesOf(TAF, [old], { caseRuns: none }, NOW);
    expect(r).toEqual({ lines: [], changed: true });
    const open: KeptLine[] = Array.from({ length: CHAT_LINES_MAX }, (_, i) => ({ id: lineID(TAF, `o${i}`), kind: "needs_you", item: `o${i}`, item_kind: "case", state: "waiting_on_you", at: at(1) }));
    const done: KeptLine = { id: lineID(TAF, "d"), kind: "done", item: "d", item_kind: "case", state: "closed", at: at(2) };
    const capped = linesOf(TAF, [...open, done], { caseRuns: none }, NOW);
    expect(capped.lines).toHaveLength(CHAT_LINES_MAX);
    expect(capped.lines.every((l) => l.kind === "needs_you")).toBe(true);
  });

  it("gives a line the same id from the same taf and item, and a different one for another taf", () => {
    expect(lineID(TAF, "c1")).toBe(lineID(TAF, "c1"));
    expect(lineID(TAF, "c1")).not.toBe(lineID("agt_other", "c1"));
    expect(lineID(TAF, "c1")).not.toContain("c1");
  });
});

describe("the state lines, from a read that partly failed", () => {
  it("leaves the runs out when the case runs weren't read: a paused run a case stands for gets no line, and a run's line stays as it was", () => {
    const runs = [{ id: "r1", status: "PAUSED" as const, updated: at(7) }];
    expect(seenFrom({ cases: [], runs })).toEqual({ cases: [], caseRuns: new Set() });
    expect(linesOf(TAF, [], seenFrom({ cases: [], runs }), NOW).lines).toEqual([]);
    const kept: KeptLine[] = [{ id: lineID(TAF, "r2"), kind: "needs_you", item: "r2", item_kind: "run", state: "waiting_on_you", at: at(6) }];
    const after = linesOf(TAF, kept, seenFrom({ cases: [], runs: [{ id: "r2", status: "COMPLETED", updated: at(8) }] }), NOW);
    expect(after).toEqual({ lines: kept, changed: false });
  });

  it("reads the runs when the case runs were read, and leaves the cases out when they weren't", () => {
    const runs = [{ id: "r1", status: "PAUSED" as const, updated: at(7) }];
    expect(seenFrom({ caseRuns: new Set(["r1"]), runs })).toEqual({ caseRuns: new Set(["r1"]), runs });
    expect(linesOf(TAF, [], seenFrom({ caseRuns: new Set(), runs }), NOW).lines).toHaveLength(1);
  });
});

describe("the state lines, as kept", () => {
  it("keeps them under the account's prefix, so deleting the account erases them", () => {
    expect(isAccountItem(chatLinesKey("t_acme", TAF), "t_acme")).toBe(true);
    expect(isAccountItem(chatLinesKey("t_acme", TAF), "t_other")).toBe(false);
  });

  it("serves no kept line whose state, kind or fields aren't ones tafs cloud writes", async () => {
    const store = memoryCoach(() => NOW);
    const good: KeptLine = { id: lineID(TAF, "c1"), kind: "needs_you", item: "c1", item_kind: "case", state: "waiting_on_you", at: at(7) };
    const bad = [
      { ...good, id: "ln_x1", item: "c2", state: "SECRET state from somewhere" },
      { ...good, id: "ln_x2", item: "c3", kind: "send" },
      { ...good, id: "ln_x3", item: "c4", item_kind: "email" },
      { ...good, id: "ln_x4", item: "c5", at: "not a time" },
      { ...good, id: 7, item: "c6" },
    ];
    await store.put(chatLinesKey("t_acme", TAF), { version: 3, lines: [good, ...bad] }, new Date(NOW.getTime() + 86_400_000));
    expect(await readLines(store, "t_acme", TAF)).toEqual({ version: 3, lines: [good] });
  });

  it("writes back in one conditional write on the version read, and leaves what's kept alone when nothing changed", async () => {
    const store = memoryCoach(() => NOW);
    const seen = { cases: [{ id: "c1", status: "waiting_on_you" as const, at: at(7) }], caseRuns: none };
    await keepLines(store, "t_acme", TAF, seen, NOW);
    expect((await readLines(store, "t_acme", TAF)).version).toBe(1);
    await keepLines(store, "t_acme", TAF, seen, NOW);
    expect((await readLines(store, "t_acme", TAF)).version).toBe(1);
  });
});

describe("the state lines, as served", () => {
  it("says each state in tafs cloud's own words in the reader's language, with the line's fields and nothing more", () => {
    const kept: KeptLine[] = [
      { id: "ln_1", kind: "needs_you", item: "c1", item_kind: "case", state: "waiting_on_you", at: at(7) },
      { id: "ln_2", kind: "done", item: "r1", item_kind: "run", state: "handled", at: at(8) },
    ];
    const en = servedLines(kept, wordsIn("en"));
    expect(en).toEqual([
      { id: "ln_1", kind: "needs_you", item: "c1", item_kind: "case", words: "Needs you", at: at(7) },
      { id: "ln_2", kind: "done", item: "r1", item_kind: "run", words: "Handled", at: at(8) },
    ]);
    expect(en.every((l) => Object.keys(l).sort().join() === "at,id,item,item_kind,kind,words")).toBe(true);
    const fr = servedLines(kept, wordsIn("fr"));
    expect(fr[0]!.words).toBe(wordsIn("fr").case_state_waiting_on_you);
  });
});

describe("who gets the state lines (TAFS_CHAT_STATE_LINES, TAFS_CHAT_STATE_LINES_TENANTS)", () => {
  it("reads the switch and the account list, ';' between ids, blanks dropped", () => {
    expect(chatLinesAccess({})).toEqual({ on: false });
    expect(chatLinesAccess({ TAFS_CHAT_STATE_LINES: "on" })).toEqual({ on: true });
    expect(chatLinesAccess({ TAFS_CHAT_STATE_LINES: "on", TAFS_CHAT_STATE_LINES_TENANTS: " t_a ; ;t_b" })).toEqual({ on: true, tenants: ["t_a", "t_b"] });
    expect(chatLinesAccess({ TAFS_CHAT_STATE_LINES: "yes" })).toEqual({ on: false });
  });

  it("gives them to a listed account only, never one whose id starts with a listed one, to every account with no list, and to none while the switch is off", () => {
    expect(linesFor({ on: true, tenants: ["t_a"] }, "t_a")).toBe(true);
    expect(linesFor({ on: true, tenants: ["t_a"] }, "t_ab")).toBe(false);
    expect(linesFor({ on: true, tenants: ["t_ab"] }, "t_a")).toBe(false);
    expect(linesFor({ on: true }, "t_b")).toBe(true);
    expect(linesFor({ on: false, tenants: ["t_a"] }, "t_a")).toBe(false);
    expect(linesFor(undefined, "t_a")).toBe(false);
    expect(linesFor(true, "t_a")).toBe(true);
  });

  it("is read from tafs cloud's settings in lambda.ts, list and all, never the bare switch", () => {
    const lambda = readFileSync(new URL("../src/cloud/lambda.ts", import.meta.url), "utf8");
    expect(lambda).toMatch(/chatLines: chatLinesAccess\(process\.env\)/);
    expect(lambda).not.toMatch(/chatLines: process\.env\.TAFS_CHAT_STATE_LINES/);
  });
});
