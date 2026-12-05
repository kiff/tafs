import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CARD, checkedResult, RESULT_MAX } from "../src/cloud/result.js";

/** The cases every app reads too (vectors/taf-result.json): what tafs cloud serves for each result kiff/agents kept. */
const vectors = JSON.parse(readFileSync(new URL("../../vectors/taf-result.json", import.meta.url), "utf8")) as {
  cases: Array<{ name: string; kept: unknown; served: unknown }>;
};

describe("a run's result, checked again (result.ts)", () => {
  for (const c of vectors.cases) {
    it(`serves ${c.name}`, () => {
      expect(checkedResult(c.kept) ?? null).toEqual(c.served);
    });
  }

  it("keeps a stranger's words as plain text: no control, format or direction characters", () => {
    const r = checkedResult({ kind: "summary", title: "Refund\u202e from\nAcme", spoken: { short: "One email.\u200b", more: "Two\nphotos.\u0007" },
      body: { text: "Ana asks.\u2066", fields: [{ label: "From\t", value: "Ana\nLind" }] } });
    expect(r).toEqual({ kind: "summary", title: "Refund from Acme", spoken: { short: "One email.", more: "Two\nphotos." },
      body: { text: "Ana asks.", fields: [{ label: "From", value: "Ana Lind" }] } });
  });

  it("holds each word to its cap, as kiff/agents' result tool does", () => {
    const at = (title: string, short: string, more = "") => checkedResult({ kind: "list", title, spoken: { short, ...(more ? { more } : {}) }, body: { items: ["a"] } });
    expect(at("t".repeat(RESULT_MAX.title), "s".repeat(RESULT_MAX.short), "m".repeat(RESULT_MAX.more))).toBeDefined();
    expect(at("t".repeat(RESULT_MAX.title + 1), "s")).toBeUndefined();
    expect(at("t", "s".repeat(RESULT_MAX.short + 1))).toBeUndefined();
    expect(at("t", "s", "m".repeat(RESULT_MAX.more + 1))).toBeUndefined();
    expect(at("t", "\u200b")).toBeUndefined();
  });

  it("never serves a card's body past what a card holds: kiff/agents keeps that as a file", () => {
    const items = (n: number) => checkedResult({ kind: "list", title: "t", spoken: { short: "s" }, body: { items: Array.from({ length: n }, (_, i) => `${i}`) } });
    expect(items(CARD.items)).toBeDefined();
    expect(items(CARD.items + 1)).toBeUndefined();
    const rows = (n: number) => checkedResult({ kind: "table", title: "t", spoken: { short: "s" }, body: { columns: ["a"], rows: Array.from({ length: n }, () => ["x"]) } });
    expect(rows(CARD.rows)).toBeDefined();
    expect(rows(CARD.rows + 1)).toBeUndefined();
    const text = (n: number) => checkedResult({ kind: "summary", title: "t", spoken: { short: "s" }, body: { text: "é".repeat(n) } });
    expect(text(CARD.text)).toBeDefined();
    expect(text(CARD.text + 1)).toBeUndefined();
  });

  it("serves a body only of its own kind, and a file only as a file", () => {
    const base = { title: "t", spoken: { short: "s" } };
    expect(checkedResult({ ...base, kind: "list", body: { items: ["a"], text: "b" } })).toBeUndefined();
    expect(checkedResult({ ...base, kind: "table", body: { columns: ["a", "b"], rows: [["1"]] } })).toBeUndefined();
    expect(checkedResult({ ...base, kind: "table", body: { columns: ["a"], rows: [[1]] } })).toBeUndefined();
    expect(checkedResult({ ...base, kind: "chart", body: { text: "a" } })).toBeUndefined();
    expect(checkedResult({ ...base, kind: "file", of: "list", file: { id: "../x", name: "a.txt", type: "text/plain", size: 1 } })).toBeUndefined();
    expect(checkedResult({ ...base, kind: "file", of: "list", file: { id: "f1", name: "a.html", type: "text/html", size: 1 } })).toBeUndefined();
    expect(checkedResult("a string")).toBeUndefined();
  });
});
