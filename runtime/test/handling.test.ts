import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chatHandlingAccess, HANDLING_MAX, handlingCountOf, HandlingCursorError, handlingFor, handlingOf, handlingPage, type OpenCase } from "../src/cloud/handling.js";
import { wordsIn } from "../src/cloud/words/index.js";
import type { RunStatus } from "../src/cloud/agents.js";

const w = wordsIn("en");
const at = (n: number) => `2026-12-14T10:${String(n).padStart(2, "0")}:00Z`;
const run = (id: string, status: RunStatus, n: number) => ({ id, status, updated: at(n) });

describe("handlingOf (what I'm handling)", () => {
  it("lists open cases and runs paused on the person, those that need the person first, then newest first", () => {
    const cases: OpenCase[] = [
      { id: "c-working", status: "working", at: at(30) },
      { id: "c-needs", status: "waiting_on_you", at: at(10) },
      { id: "c-them", status: "waiting_on_them", at: at(20) },
      { id: "c-handled", status: "handled", at: at(40) },
      { id: "c-closed", status: "closed", at: at(50) },
    ];
    const runs = [run("r-paused", "PAUSED", 15), run("r-running", "RUNNING", 45), run("r-done", "COMPLETED", 46)];
    expect(handlingOf(cases, runs, new Set(), w)).toEqual({
      handling: [
        { item: "r-paused", kind: "run", state: "waiting_on_you", line: "Needs you", since: at(15) },
        { item: "c-needs", kind: "case", state: "waiting_on_you", line: "Needs you", since: at(10) },
        { item: "c-working", kind: "case", state: "working", line: "Working on it", since: at(30) },
        { item: "c-them", kind: "case", state: "waiting_on_them", line: "Waiting for them", since: at(20) },
      ],
      more: 0,
    });
  });

  it("lists a paused run once: as its case when a case stands for it", () => {
    const got = handlingOf([{ id: "c1", status: "waiting_on_you", at: at(1) }], [run("r1", "PAUSED", 2)], new Set(["r1"]), w);
    expect(got.handling.map((i) => i.item)).toEqual(["c1"]);
  });

  it("serves at most HANDLING_MAX items and counts the rest", () => {
    const cases: OpenCase[] = Array.from({ length: HANDLING_MAX + 3 }, (_, i) => ({ id: `c${i}`, status: "working" as const, at: at(i) }));
    const got = handlingOf(cases, [], new Set(), w);
    expect(got.handling).toHaveLength(HANDLING_MAX);
    expect(got.more).toBe(3);
    expect(got.handling[0]!.item).toBe(`c${HANDLING_MAX + 2}`);
  });

  it("counts every open item for the chat's line, never only the HANDLING_MAX it lists", () => {
    const cases: OpenCase[] = [
      ...Array.from({ length: HANDLING_MAX + 7 }, (_, i) => ({ id: `c${i}`, status: "working" as const, at: at(i % 60) })),
      ...Array.from({ length: 4 }, (_, i) => ({ id: `n${i}`, status: "waiting_on_you" as const, at: at(i) })),
      { id: "c-closed", status: "closed", at: at(59) },
    ];
    const runs = [run("r-paused", "PAUSED", 5), run("r-running", "RUNNING", 6)];
    const listed = handlingOf(cases, runs, new Set(), w);
    expect(listed.handling).toHaveLength(HANDLING_MAX);
    expect(listed.more).toBe(HANDLING_MAX + 7 + 4 + 1 - HANDLING_MAX);
    expect(handlingCountOf(cases, runs, new Set())).toEqual({ open: HANDLING_MAX + 7 + 4 + 1, need_you: 5 });
  });

  it("carries a case's door as the case list names it, and never on a run or a case whose door has no name", () => {
    const got = handlingOf([
      { id: "c-mail", status: "working", at: at(3), channel: "email" },
      { id: "c-none", status: "working", at: at(2) },
    ], [run("r1", "PAUSED", 1)], new Set(), w);
    expect(got.handling.map((i) => [i.item, i.door])).toEqual([["r1", undefined], ["c-mail", "email"], ["c-none", undefined]]);
    expect(got.handling.find((i) => i.item === "c-none")).not.toHaveProperty("door");
    expect(got.handling.find((i) => i.item === "r1")).not.toHaveProperty("door");
  });

  it("words each line in the person's language, from tafs cloud's own words", () => {
    const de = wordsIn("de");
    expect(handlingOf([{ id: "c1", status: "waiting_on_you", at: at(1) }], [], new Set(), de).handling[0]!.line).toBe(de.case_state_waiting_on_you);
  });
});

describe("who gets the running list (TAFS_CHAT_HANDLING, TAFS_CHAT_HANDLING_TENANTS)", () => {
  it("reads the switch and the accounts, \";\" between them, as voice's list is read", () => {
    expect(chatHandlingAccess({})).toEqual({ on: false });
    expect(chatHandlingAccess({ TAFS_CHAT_HANDLING: "on" })).toEqual({ on: true });
    expect(chatHandlingAccess({ TAFS_CHAT_HANDLING: "yes" })).toEqual({ on: false });
    expect(chatHandlingAccess({ TAFS_CHAT_HANDLING: "on", TAFS_CHAT_HANDLING_TENANTS: " t_a ; ;t_b " })).toEqual({ on: true, tenants: ["t_a", "t_b"] });
    expect(chatHandlingAccess({ TAFS_CHAT_HANDLING: "on", TAFS_CHAT_HANDLING_TENANTS: " ; " })).toEqual({ on: true });
  });

  it("is what tafs cloud runs with: the lambda reads both settings, never the bare switch alone", () => {
    const lambda = readFileSync(new URL("../src/cloud/lambda.ts", import.meta.url), "utf8");
    expect(lambda).toMatch(/chatHandling: chatHandlingAccess\(process\.env\)/);
    expect(lambda).not.toMatch(/chatHandling: process\.env\.TAFS_CHAT_HANDLING/);
  });

  it("gives it to a listed account only, to every account with no list, and to none while the switch is off", () => {
    expect(handlingFor({ on: true, tenants: ["t_a"] }, "t_a")).toBe(true);
    expect(handlingFor({ on: true, tenants: ["t_a"] }, "t_b")).toBe(false);
    // A listed tenant lets in that tenant alone: no prefix, suffix or substring match.
    expect(handlingFor({ on: true, tenants: ["t_a"] }, "t_ab")).toBe(false);
    expect(handlingFor({ on: true, tenants: ["t_ab"] }, "t_a")).toBe(false);
    expect(handlingFor({ on: true, tenants: ["a"] }, "t_a")).toBe(false);
    expect(handlingFor({ on: true, tenants: ["t_a"] }, "")).toBe(false);
    expect(handlingFor({ on: true }, "t_b")).toBe(true);
    expect(handlingFor({ on: false, tenants: ["t_a"] }, "t_a")).toBe(false);
    expect(handlingFor(undefined, "t_a")).toBe(false);
    expect(handlingFor(true, "t_a")).toBe(true);
  });
});

describe("a paused run in the running list", () => {
  it("waits on the person unless it waits on nothing but the vendor's event, which waits on them", () => {
    const w = wordsIn("en");
    const at = (h: number) => new Date(Date.UTC(2026, 11, 15, h)).toISOString();
    const event = { call_id: "c", tool: "t", input: {}, operation: "o", expires: at(9), kind: "event" };
    const card = { call_id: "d", tool: "t", input: {}, operation: "o", expires: at(9), kind: "card" };
    const got = handlingOf([], [
      { id: "r-event", status: "PAUSED", updated: at(3), requirements: [event] },
      { id: "r-card", status: "PAUSED", updated: at(2), requirements: [event, card] },
      { id: "r-unread", status: "PAUSED", updated: at(1) },
    ], new Set(), w);
    expect(got.handling.map((i) => [i.item, i.state, i.line])).toEqual([
      ["r-card", "waiting_on_you", "Needs you"],
      ["r-unread", "waiting_on_you", "Needs you"],
      ["r-event", "waiting_on_them", "Waiting for them"],
    ]);
  });
});



describe("handlingPage (the running list's full page)", () => {
  const titles = { need_you: "Needs you", today: "Today", this_week: "This week", earlier: "Earlier" };
  // Thursday 17 Dec 2026, 11:00 in Paris.
  const now = new Date("2026-12-17T10:00:00Z");
  const page = (input: Partial<Parameters<typeof handlingPage>[0]>) =>
    handlingPage({ taf: "taf_1", cases: [], runs: [], caseRuns: new Set(), w, titles, now, zone: "Europe/Paris", lang: "fr", ...input });

  it("groups Needs you first, then Today, This week and Earlier, each newest first, by the account's day and the locale's week", () => {
    const cases: OpenCase[] = [
      { id: "c-old-needs", status: "waiting_on_you", at: "2026-11-30T09:00:00Z" },
      { id: "c-today-late", status: "working", at: "2026-12-17T09:00:00Z" },
      // 00:30 on the 17th in Paris: today, though it's the 16th in UTC.
      { id: "c-today-early", status: "handled", at: "2026-12-16T23:30:00Z" },
      // 23:30 on the 16th in Paris: this week.
      { id: "c-wed", status: "waiting_on_them", at: "2026-12-16T22:30:00Z" },
      // Sunday the 13th: this week where it starts on Sunday (en), earlier where it starts on Monday (fr).
      { id: "c-sun", status: "closed", at: "2026-12-13T11:00:00Z" },
      { id: "c-nov", status: "handled", at: "2026-11-02T09:00:00Z" },
    ];
    const fr = page({ cases, lang: "fr" });
    expect(fr.groups.map((g) => [g.group, g.title, g.items.map((i) => i.item)])).toEqual([
      ["need_you", "Needs you", ["c-old-needs"]],
      ["today", "Today", ["c-today-late", "c-today-early"]],
      ["this_week", "This week", ["c-wed"]],
      ["earlier", "Earlier", ["c-sun", "c-nov"]],
    ]);
    expect(fr.next).toBeUndefined();
    const en = page({ cases, lang: "en" });
    expect(en.groups.find((g) => g.group === "this_week")!.items.map((i) => i.item)).toEqual(["c-wed", "c-sun"]);
  });

  it("lists closed cases with their own lines, and every row opens its item: a case, Needs you's card for a run waiting on the person, or Activity's record of a run waiting on others", () => {
    const got = page({
      cases: [{ id: "c1", status: "handled", at: "2026-12-17T08:00:00Z", channel: "email" }, { id: "c2", status: "closed", at: "2026-12-17T07:00:00Z" }],
      runs: [run("r1", "PAUSED", 1), run("r-run", "RUNNING", 2), run("r-case", "PAUSED", 3)],
      caseRuns: new Set(["r-case"]),
    });
    const items = got.groups.flatMap((g) => g.items);
    expect(items.map((i) => [i.item, i.state, i.line])).toEqual([
      ["r1", "waiting_on_you", "Needs you"],
      ["c1", "handled", "Handled"],
      ["c2", "closed", "Closed"],
    ]);
    expect(items[1]).toMatchObject({ kind: "case", door: "email", open: { screen: "case", taf: "taf_1", case: "c1" } });
    // Activity is a record with no buttons (the 14 Dec ruling), so a run waiting on the person opens where its answer is.
    expect(items[0]).toMatchObject({ kind: "run", open: { screen: "needs_you", taf: "taf_1", run: "r1" } });
    expect(items[0]).not.toHaveProperty("door");
    // A run waiting on someone else has nothing for the person to do: it opens its record.
    const vendor = page({ cases: [], runs: [{ ...run("r2", "PAUSED", 1), requirements: [{ call_id: "c", tool: "desk_reply", input: {}, operation: "", expires: "2026-12-17T13:00:00Z", kind: "event", wait: { grant: "g", event: "E", key: "k", words: "w" } }] as never }], caseRuns: new Set() });
    expect(vendor.groups.flatMap((g) => g.items)[0]).toMatchObject({ kind: "run", state: "waiting_on_them", open: { screen: "activity", taf: "taf_1", run: "r2" } });
  });

  it("pages with a cursor that a newer item never shifts, Needs you first and counted in the page", () => {
    const cases: OpenCase[] = [
      { id: "n1", status: "waiting_on_you", at: "2026-12-17T09:30:00Z" },
      ...[1, 2, 3, 4, 5].map((i) => ({ id: `c${i}`, status: "working" as const, at: `2026-12-1${i}T09:00:00Z` })),
    ];
    const first = page({ cases, limit: 2 });
    expect(first.groups.map((g) => [g.group, g.items.map((i) => i.item)])).toEqual([["need_you", ["n1"]], ["this_week", ["c5"]]]);
    expect(first.next).toEqual(expect.any(String));
    // A new item since the first page: the next page goes on where it was.
    const more = [...cases, { id: "c-new", status: "working" as const, at: "2026-12-17T09:59:00Z" }];
    const second = page({ cases: more, limit: 2, cursor: first.next });
    expect(second.groups.map((g) => [g.group, g.items.map((i) => i.item)])).toEqual([["this_week", ["c4"]], ["earlier", ["c3"]]]);
    const third = page({ cases: more, limit: 2, cursor: second.next });
    expect(third.groups.map((g) => g.items.map((i) => i.item))).toEqual([["c2", "c1"]]);
    expect(third.next).toBeUndefined();
  });

  it("serves every row once across pages, with ids that differ only in case at the same time (sort and cursor compare alike)", () => {
    const cases: OpenCase[] = [
      { id: "c-a1", status: "working", at: "2026-12-16T09:00:00Z" },
      { id: "c-B2", status: "working", at: "2026-12-16T09:00:00Z" },
      { id: "c-z3", status: "working", at: "2026-12-15T09:00:00Z" },
    ];
    const served: string[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 5; i++) {
      const p = page({ cases, limit: 1, ...(cursor ? { cursor } : {}) });
      served.push(...p.groups.flatMap((g) => g.items.map((r) => r.item)));
      if (!p.next) break;
      cursor = p.next;
    }
    expect([...served].sort()).toEqual(["c-B2", "c-a1", "c-z3"]);
    expect(served).toHaveLength(3);
  });

  it("keeps its limit between 1 and 20, and refuses a cursor it didn't make", () => {
    const cases: OpenCase[] = Array.from({ length: 60 }, (_, i) => ({ id: `c${i}`, status: "working" as const, at: `2026-12-17T0${i % 10}:00:00Z` }));
    // Every list pages at 20.
    expect(page({ cases, limit: 500 }).groups.flatMap((g) => g.items)).toHaveLength(20);
    expect(page({ cases }).groups.flatMap((g) => g.items)).toHaveLength(20);
    expect(page({ cases, limit: 0 }).groups.flatMap((g) => g.items)).toHaveLength(1);
    expect(() => page({ cases, cursor: "not-ours" })).toThrow(HandlingCursorError);
  });

  it("counts what the chat's line says: every open item, and those that need the person", () => {
    expect(handlingCountOf([
      { id: "c1", status: "waiting_on_you", at: at(1) }, { id: "c2", status: "working", at: at(2) }, { id: "c3", status: "handled", at: at(3) },
    ], [run("r1", "PAUSED", 4), run("r2", "RUNNING", 5)], new Set())).toEqual({ open: 3, need_you: 2 });
  });

  it("pages at 20 with what needs the person counted in the 20, first, and goes on with it on the next page", () => {
    const cases: OpenCase[] = [
      ...Array.from({ length: 23 }, (_, i) => ({ id: `n${String(i).padStart(2, "0")}`, status: "waiting_on_you" as const, at: `2026-12-17T09:${String(i).padStart(2, "0")}:00Z` })),
      ...Array.from({ length: 5 }, (_, i) => ({ id: `w${i}`, status: "working" as const, at: `2026-12-17T08:0${i}:00Z` })),
    ];
    const first = page({ cases });
    expect(first.groups.map((g) => [g.group, g.items.length])).toEqual([["need_you", 20]]);
    expect(first.groups[0].items[0].item).toBe("n22");
    const second = page({ cases, cursor: first.next });
    expect(second.groups.map((g) => [g.group, g.items.map((i) => i.item)])).toEqual([["need_you", ["n02", "n01", "n00"]], ["today", ["w4", "w3", "w2", "w1", "w0"]]]);
    expect(second.next).toBeUndefined();
  });

  it("names the hold of a run waiting on the person, so Needs you opens at that hold's card", () => {
    const held = { ...run("r-held", "PAUSED", 1), requirements: [
      { call_id: "c1", tool: "t", input: {}, operation: "", expires: "2026-12-17T13:00:00Z", exception: "ex-done", answered: "2026-12-17T08:00:00Z" },
      { call_id: "c2", tool: "t", input: {}, operation: "", expires: "2026-12-17T13:00:00Z", exception: "ex-open" },
    ] };
    const card = { ...run("r-card", "PAUSED", 2), requirements: [{ call_id: "c3", tool: "t", input: {}, operation: "", expires: "2026-12-17T13:00:00Z", kind: "card" }] };
    const items = page({ cases: [], runs: [held, card] as never, caseRuns: new Set() }).groups.flatMap((g) => g.items);
    expect(items.find((i) => i.item === "r-held")).toMatchObject({ open: { screen: "needs_you", taf: "taf_1", run: "r-held", hold: "ex-open" } });
    // A card's answer is in the chat, not a hold: Needs you opens at the top.
    expect(items.find((i) => i.item === "r-card")?.open).toEqual({ screen: "needs_you", taf: "taf_1", run: "r-card" });
  });

  it("names each case row by its handle, and a run's row by none, in both the chat's list and the full page", () => {
    const cases: OpenCase[] = [{ id: "c1", status: "working", at: at(1), handle: "Case 7" }, { id: "c2", status: "handled", at: at(2) }];
    const items = page({ cases, runs: [run("r1", "PAUSED", 3)], caseRuns: new Set() }).groups.flatMap((g) => g.items);
    expect(items.find((i) => i.item === "c1")).toMatchObject({ handle: "Case 7" });
    expect(items.find((i) => i.item === "c2")).not.toHaveProperty("handle");
    expect(items.find((i) => i.item === "r1")).not.toHaveProperty("handle");
  });
});
