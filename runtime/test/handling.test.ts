import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chatHandlingAccess, HANDLING_MAX, handlingFor, handlingOf, type OpenCase } from "../src/cloud/handling.js";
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


