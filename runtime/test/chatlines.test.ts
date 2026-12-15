import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHAT_LINES_DONE_KEPT_MS, CHAT_LINES_MAX, chatLinesAccess, type KeptLine, lineID, linesFor, linesOf, servedLines } from "../src/cloud/chatlines.js";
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
    for (const end of ["COMPLETED", "ERROR", "CANCELLED"] as const) {
      expect(linesOf(TAF, running, { runs: [{ id: "r1", status: end, updated: at(8) }], caseRuns: none }, NOW).lines[0]).toMatchObject({ kind: "done", state: "handled" });
    }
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
