import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// contracts/flows/welcome.json: when an app shows the first-run welcome, one file every app runs. tafs cloud's part is its
// answer (contracts/welcome.json, written from its own handler), so here the file is held to that answer: every answer
// tafs cloud gives is one of the file's cases, and the file's decision follows `welcome.show` alone. The decision itself is
// each app's, run by its own runner from its pin.
type Answer = { status: number; body: unknown } | "offline" | "late";
type Read = { id: string; given: { answer: Answer; same_session: boolean }; expect: { next: "celebrate" | "app" | "nothing" } };
type LetsGo = { id: string; given: { answer: Answer }; expect: { sends: { method: string; path: string; body: unknown }; sheet_closes: boolean } };
type Start = { id: string; given: { account_load: string; answer: Answer; same_session: boolean }; expect: { next: Read["expect"]["next"]; decided_before_account_load: boolean } };
type Open = { id: string; question: string };
const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as T;
const flow = read<{ flow: string; reads: Read[]; lets_go: LetsGo[]; starts: Start[]; open: Open[] }>("../../contracts/flows/welcome.json");
const cloud = read<{ cases: { name: string; method: string; path: string; status: number; body: unknown }[] }>("../../contracts/welcome.json");

// The rule as the file writes it: the welcome only for a 200 whose `welcome.show` is exactly true, in time, for the same session.
const decided = (answer: Answer, sameSession: boolean): Read["expect"]["next"] => {
  if (!sameSession) return "nothing";
  if (typeof answer === "string" || answer.status !== 200) return "app";
  const welcome = (answer.body as { welcome?: unknown } | null)?.welcome;
  return typeof welcome === "object" && welcome !== null && (welcome as { show?: unknown }).show === true ? "celebrate" : "app";
};
const same = (a: Answer, status: number, body: unknown) => typeof a !== "string" && a.status === status && JSON.stringify(a.body) === JSON.stringify(body);

describe("contracts/flows/welcome.json, held to tafs cloud's answers", () => {
  it("is the welcome flow, and every case has an id of its own", () => {
    expect(flow.flow).toBe("welcome");
    const ids = [...flow.reads, ...flow.lets_go, ...flow.starts, ...flow.open].map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has a read case for every answer tafs cloud gives the read", () => {
    const gets = cloud.cases.filter((c) => c.method === "GET");
    expect(gets.length).toBeGreaterThan(0);
    for (const c of gets) expect(flow.reads.some((r) => r.given.same_session && same(r.given.answer, c.status, c.body)), c.name).toBe(true);
  });

  it("has a Let's go case for every answer tafs cloud gives it, each sending what tafs cloud takes", () => {
    for (const c of cloud.cases.filter((c) => c.method === "POST")) {
      expect(flow.lets_go.some((l) => same(l.given.answer, c.status, c.body)), c.name).toBe(true);
    }
    for (const l of flow.lets_go) {
      expect(l.expect.sends, l.id).toEqual({ method: "POST", path: cloud.cases[0].path, body: {} });
      expect(l.expect.sheet_closes, l.id).toBe(true);
    }
  });

  for (const r of [...flow.reads, ...flow.starts]) {
    it(`${r.id}: ${r.expect.next}, as \`welcome.show\` alone decides`, () => expect(r.expect.next).toBe(decided(r.given.answer, r.given.same_session)));
  }

  it("shows the welcome in one case only, and opens nothing for a session that has ended", () => {
    expect(flow.reads.filter((r) => r.expect.next === "celebrate").length).toBe(1);
    expect(flow.reads.some((r) => !r.given.same_session && r.expect.next === "nothing")).toBe(true);
  });

  it("starts the read before the account's load", () => {
    for (const s of flow.starts) expect(s.expect.decided_before_account_load, s.id).toBe(true);
  });

  it("leaves the open cases to the file: each names its question", () => {
    for (const o of flow.open) expect(o.question.length, o.id).toBeGreaterThan(0);
  });
});
