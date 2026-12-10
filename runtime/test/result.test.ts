import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { answerOf } from "../src/cloud/plain.js";
import { ANSWER_MAX } from "../src/cloud/request.js";
import { CARD, cardsResult, checkedResult, RESULT_MAX, threadResult } from "../src/cloud/result.js";
import { handoffSource, retrySource } from "../src/cloud/runsource.js";
import type { Run } from "../src/cloud/agents.js";
import type { RequestView } from "../src/cloud/work.js";

/** The cases every app reads too (vectors/taf-result.json): what tafs cloud serves for each result kiff/agents kept. */
const vectors = JSON.parse(readFileSync(new URL("../../vectors/taf-result.json", import.meta.url), "utf8")) as {
  cases: Array<{ name: string; kept: unknown; served: unknown }>;
  read_aloud: { rule: string; cases: Array<{ state: string; result: boolean; read_aloud: boolean; why: string }> };
};

describe("▶ on a run's card, which every app with a voice reads (vectors/taf-result.json's read_aloud)", () => {
  it("names each state tafs cloud serves an item in, with and without a result, once, by the one rule", () => {
    const states = ["working", "waiting", "done", "stopped"];
    const rows = vectors.read_aloud.cases;
    expect(rows.map((r) => `${r.state}/${r.result}`).sort()).toEqual(states.flatMap((s) => [`${s}/false`, `${s}/true`]).sort());
    for (const r of rows) {
      expect(r.read_aloud, `${r.state}, result ${r.result}`).toBe(r.result && r.state !== "working");
      expect(r.why.length).toBeGreaterThan(0);
    }
  });
});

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

  it("holds a list's items, and a table's columns and cells, to a card's characters together, as kiff/agents does", () => {
    // 10 items of 2,000 is a card; one more character anywhere is a file, as kiff/agents keeps it.
    const list = (extra: string) => checkedResult({ kind: "list", title: "t", spoken: { short: "s" },
      body: { items: [...Array.from({ length: 10 }, () => "é".repeat(RESULT_MAX.item)), ...(extra ? [extra] : [])] } });
    expect(10 * RESULT_MAX.item).toBe(CARD.text);
    expect(list("")).toBeDefined();
    expect(list("x")).toBeUndefined();
    // A table's column names count too: 10 cells of 2,000 under a column named "a" are one character past a card.
    const table = (last: number) => checkedResult({ kind: "table", title: "t", spoken: { short: "s" },
      body: { columns: ["a"], rows: [...Array.from({ length: 9 }, () => ["é".repeat(RESULT_MAX.cell)]), ["é".repeat(last)]] } });
    expect(table(RESULT_MAX.cell - 1)).toBeDefined();
    expect(table(RESULT_MAX.cell)).toBeUndefined();
    // Characters, never bytes or code units: 20,000 emoji are a card's worth.
    const emoji = checkedResult({ kind: "list", title: "t", spoken: { short: "s" },
      body: { items: Array.from({ length: 10 }, () => "\u{1F4E7}".repeat(RESULT_MAX.item)) } });
    expect(emoji).toBeDefined();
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

  it("keeps the joiners words need: Persian, the Indic scripts and emoji sequences draw as written", () => {
    const r = checkedResult({ kind: "list", title: "می\u200cخواهم", spoken: { short: "क्\u200dष" },
      body: { items: ["\u{1F469}\u200d\u{1F4BB} team"] } });
    expect(r).toEqual({ kind: "list", title: "می\u200cخواهم", spoken: { short: "क्\u200dष" },
      body: { items: ["\u{1F469}\u200d\u{1F4BB} team"] } });
  });
});

describe("a run's plain answer, when it wrote no result (plain.ts answerOf)", () => {
  const done = { state: "done" } as unknown as RequestView;
  const run = (output: string) => ({ id: "run_1", session: "ses_1", created: "2026-12-05T16:00:00Z", output }) as unknown as Run;

  it("is plain text, as a result is: no control, format or direction character", () => {
    const t = threadResult(run("Invoice\u202e fdp.exe\u0007 from Acme.\u2066\nPaid."), done, "From Gmail", []);
    expect(t.state).toBe("done");
    expect(t.result).toBeUndefined();
    expect(t.answer).toBe("Invoice fdp.exe from Acme.\nPaid.");
  });

  it("stands when the run's result doesn't check, and is as plain", () => {
    const events = [{ run: "run_1", seq: 1, kind: "result", body: { kind: "chart", title: "t", spoken: { short: "s" }, body: { text: "x" } } }];
    const t = threadResult(run("One email\u200b."), done, "From Gmail", events as never);
    expect(t.result).toBeUndefined();
    expect(t.answer).toBe("One email.");
  });

  it("is cut by characters, never inside one", () => {
    const a = answerOf("\u{1F4E7}".repeat(ANSWER_MAX + 1), ANSWER_MAX);
    expect(a.answer_cut).toBe(true);
    expect([...a.answer!]).toHaveLength(ANSWER_MAX);
    expect(a.answer!.endsWith("\u{1F4E7}")).toBe(true);
    expect(answerOf("\u0007\u202e ", ANSWER_MAX)).toEqual({});
    expect(answerOf(undefined, ANSWER_MAX)).toEqual({});
  });

  it("never shows a door's mark for the owner, in the chat or anywhere an answer is drawn", () => {
    const answered = "Solo is \u20ac12.50 a month. KIFF's team will look at the rest.";
    expect(answerOf(`${answered}\nTAFS_FOR_OWNER`, ANSWER_MAX)).toEqual({ answer: answered });
    expect(answerOf(`${answered}\n  tafs for-owner  `, ANSWER_MAX)).toEqual({ answer: answered });
    expect(answerOf("TAFS_FOR_OWNER", ANSWER_MAX)).toEqual({});
    const t = threadResult(run(`${answered}\nTAFS_FOR_OWNER`), done, "From Gmail", [] as never);
    expect(t.answer).toBe(answered);
  });
});

describe("the record's count on a run's card (threadResult, countedLine)", () => {
  const run = (status: string, tally?: Run["tally"]) => ({ id: "run_1", session: "ses_1", created: "2026-12-05T16:00:00Z", status, output: "All three refunded.", ...(tally ? { tally } : {}) }) as unknown as Run;
  const view = (state: string) => ({ state }) as unknown as RequestView;
  const tally = { refund: { sent: 1, held: 1, refused: 1 } };

  it("goes on a run that waits or ended, in the reader's language, and never on one at work", () => {
    expect(threadResult(run("COMPLETED", tally), view("done"), "Its schedule", []).counted).toBe("From the Record — done: 1 · waiting for you: 1 · refused: 1");
    expect(threadResult(run("COMPLETED", tally), view("stopped"), "Its schedule", [], "de").counted).toBe("Laut Protokoll — erledigt: 1 · wartet auf dich: 1 · abgelehnt: 1");
    expect(threadResult(run("PAUSED", tally), view("needs_you"), "Its schedule", []).counted).toBe("From the Record — done: 1 · waiting for you: 1 · refused: 1");
    expect(threadResult(run("RUNNING", tally), view("working"), "Its schedule", []).counted).toBeUndefined();
    expect(threadResult(run("RUNNING", tally), view("retrying"), "Its schedule", []).counted).toBeUndefined();
  });

  it("is absent when the record counted nothing, and never comes from the taf's words", () => {
    expect(threadResult(run("COMPLETED"), view("done"), "Its schedule", []).counted).toBeUndefined();
    expect(threadResult(run("COMPLETED", { refund: {} }), view("done"), "Its schedule", []).counted).toBeUndefined();
    expect("counted" in threadResult(run("COMPLETED"), view("done"), "Its schedule", [])).toBe(false);
  });
});

describe("who gets a result card (cardsResult)", () => {
  const run = (x: Partial<Run>) => ({ id: "run_2", session: "ses_2", created: "2026-12-05T16:00:00Z", trigger: "owner", ...x }) as Run;

  it("a run an app's event or the timetable started (Run now fires the timetable), with no one asking", () => {
    expect(cardsResult(run({ source: "app_event" }))).toBe(true);
    expect(cardsResult(run({ trigger: "schedule", source: "sch_1" }))).toBe(true);
  });

  it("never a run that carries another run's words: a delivery retry or a hand-off, whoever the first run answered", () => {
    // A member's own chat run, retried or handed on, starts with no requester but holds what that member was told.
    expect(cardsResult(run({ source: retrySource("run_1", "drive:Invoices") }))).toBe(false);
    expect(cardsResult(run({ source: handoffSource("taf-0123456789abcdef0123", "run_1:taf-2") }))).toBe(false);
    expect(cardsResult(run({ source: handoffSource("Not A Taf Id", "run_1") }))).toBe(false);
  });

  it("never a run with no source: Coach's task in a person's chat starts under their grant, with no requester", () => {
    expect(cardsResult(run({}))).toBe(false);
    expect(cardsResult(run({ trigger: "api" }))).toBe(false);
    expect(cardsResult(run({ source: "api" }))).toBe(false);
  });

  it("never a run a person, an agent or a door started, by its requester or its door's source alike", () => {
    for (const kind of ["member", "agent", "door", "manager"]) {
      expect(cardsResult(run({ requester: { kind, id: "u_ana" } } as Partial<Run>)), kind).toBe(false);
      expect(cardsResult(run({ trigger: "schedule", source: "sch_1", requester: { kind, id: "u_ana" } } as Partial<Run>)), kind).toBe(false);
    }
    for (const source of ["email", "whatsapp", "slack", "telegram"]) expect(cardsResult(run({ source })), source).toBe(false);
  });
});
