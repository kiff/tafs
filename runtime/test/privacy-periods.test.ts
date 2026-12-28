import { describe, expect, it } from "vitest";
import { EARLY_EVENT_KEPT_MS } from "../src/cloud/doors/doors.js";
import { HOLD, keptUntil } from "../src/cloud/doors/hold.js";
import { DOOR } from "../src/cloud/doors/model.js";
import { readFileSync } from "node:fs";
import { appendKeptPut, appendKeptUpdate, appendKeptWrites, freshNotes, TASK_KEPT_MS } from "../src/cloud/coach.js";
import { memoryCoach } from "./fakes.js";
import { CONSENT_KEPT_MS } from "../src/cloud/consent.js";
import { DELIVERY } from "../src/cloud/delivery.js";
import { REPORTS } from "../src/cloud/reports.js";
import { RETENTION_NS } from "../src/cloud/tafdef.js";

const DAY_MS = 24 * 3600_000;

// The periods tafs Privacy states, each pinned to the code that keeps it. Changing one of these changes what the page
// promises: change the page in the same release, in every language, then this test.
describe("the periods tafs Privacy states: App events", () => {
  it("an event that comes before the taf is ready to read it waits up to 10 minutes", () => {
    expect(EARLY_EVENT_KEPT_MS).toBe(10 * 60_000);
  });

  it("one that comes with no credits, or while the taf waits for AI consent, waits up to 48 hours", () => {
    expect(HOLD.hours).toBe(48);
  });

  it("then is said unanswered and deleted within a day after", () => {
    const at = "2026-12-07T12:00:00.000Z";
    expect(keptUntil(at).toISOString()).toBe("2026-12-10T12:00:00.000Z");
  });
});

describe("the periods tafs Privacy states: what tafs keeps", () => {
  it("a run's record and its chat are kept 30 days", () => {
    expect(RETENTION_NS).toBe(30 * DAY_MS * 1_000_000);
  });

  it("a record of each consent is kept 10 years from its last change", () => {
    expect(CONSENT_KEPT_MS).toBe(10 * 365 * DAY_MS);
  });

  it("files your tafs deliver are kept 30 days from when the run made them", () => {
    expect(DELIVERY.keptDays).toBe(30);
  });

  it("a knock waits up to 30 days after the latest one", () => {
    expect(DOOR.knockDays).toBe(30);
  });

  it("a reported answer, its reason and note are kept 180 days", () => {
    expect(REPORTS.days).toBe(180);
  });
});

describe("the periods tafs Privacy states: Coach's short notes", () => {
  it("are kept until Coach's next answer takes them, at most 7 days", () => {
    expect(TASK_KEPT_MS).toBe(7 * DAY_MS);
  });

  it("drop a note older than that, though a newer note kept the list in the store", () => {
    const now = new Date("2026-12-07T12:00:00.000Z");
    const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
    const lines = [{ at: ago(7 * DAY_MS), text: "old" }, { at: ago(7 * DAY_MS - 60_000), text: "inside" }, { at: ago(0), text: "new" }];
    expect(freshNotes(lines, now).map((l) => l.text)).toEqual(["inside", "new"]);
  });

  it("are stored no longer: a newer note never moves the list's ttl, in DynamoDB's write", () => {
    const at = new Date("2026-12-07T12:00:00.000Z");
    const u = appendKeptUpdate("t", "k", { text: "n" }, new Date(at.getTime() + TASK_KEPT_MS), at);
    // The ttl is set only where none is, so the list's first note sets it; a list past it is put again, not added to.
    expect(u.UpdateExpression).toContain("#ttl = if_not_exists(#ttl, :ttl)");
    expect(u.UpdateExpression).not.toMatch(/#ttl = :ttl/);
    expect(u.ConditionExpression).toBe("attribute_not_exists(#ttl) OR #ttl > :now");
    expect(u.ExpressionAttributeValues[":ttl"].N).toBe(String((at.getTime() + TASK_KEPT_MS) / 1000));
  });

  it("are stored no longer: a list started 6 days ago is gone at its 7th, with the note added since", async () => {
    let clock = new Date("2026-12-01T12:00:00.000Z");
    const store = memoryCoach(() => clock);
    const add = (text: string) => store.appendKept("k", { at: clock.toISOString(), text }, new Date(clock.getTime() + TASK_KEPT_MS));
    await add("first");
    clock = new Date(clock.getTime() + 6 * DAY_MS);
    await add("sixth day");
    expect(store.held.get("k")?.until).toBe(Date.parse("2026-12-08T12:00:00.000Z"));
    clock = new Date("2026-12-08T12:00:00.000Z");
    expect(await store.get("k")).toBeUndefined();
  });

  it("are never lost when two writers find the same expired list: the second joins the first's fresh list", async () => {
    // A small table that checks appendKeptUpdate's and appendKeptPut's conditions as DynamoDB does.
    const now = new Date("2026-12-08T12:00:00.000Z");
    const sec = (d: Date) => Math.floor(d.getTime() / 1000);
    let row: { list: string[]; ttl: number } | undefined = { list: ["old"], ttl: sec(now) - 60 };
    const conflict = new Error("conditional check failed");
    const live = () => row !== undefined && row.ttl > sec(now);
    const put = appendKeptPut("t", "k", { text: "x" }, new Date(now.getTime() + TASK_KEPT_MS), now);
    expect(put.ConditionExpression).toBe("attribute_not_exists(#ttl) OR #ttl <= :now");
    expect(put.ExpressionAttributeValues[":now"].N).toBe(String(sec(now)));
    const writer = (text: string, gate: Promise<void>, afterUpdate: () => void) => ({
      update: async () => {
        if (row && !live()) {
          afterUpdate();
          throw conflict;
        }
        row = row ? { ...row, list: [...row.list, text] } : { list: [text], ttl: sec(now) + TASK_KEPT_MS / 1000 };
      },
      put: async () => {
        await gate;
        if (live()) throw conflict;
        row = { list: [text], ttl: sec(now) + TASK_KEPT_MS / 1000 };
      },
    });
    // Both writers see the expired list before either puts; A puts first, then B.
    let failed = 0;
    let bothFailed!: () => void;
    const both = new Promise<void>((r) => (bothFailed = r));
    const seen = () => ++failed === 2 && bothFailed();
    let aPut!: () => void;
    const aDone = new Promise<void>((r) => (aPut = r));
    const isConflict = (e: unknown) => e === conflict;
    await Promise.all([
      appendKeptWrites(writer("a", both, seen), isConflict).then(aPut),
      appendKeptWrites(writer("b", both.then(() => aDone), seen), isConflict),
    ]);
    expect(row?.list).toEqual(["a", "b"]);
  });

  it("keep trying a few rounds at most, and throw any other error at once", async () => {
    const conflict = new Error("conditional check failed");
    let calls = 0;
    const always = { update: async () => { calls++; throw conflict; }, put: async () => { calls++; throw conflict; } };
    await expect(appendKeptWrites(always, (e) => e === conflict)).rejects.toBe(conflict);
    expect(calls).toBe(6);
    const other = new Error("throttled");
    calls = 0;
    await expect(appendKeptWrites({ update: async () => { calls++; throw other; }, put: async () => {} }, (e) => e === conflict)).rejects.toBe(other);
    expect(calls).toBe(1);
  });

  it("are put again in DynamoDB only with appendKeptPut's condition", () => {
    const src = readFileSync(new URL("../src/cloud/lambda.ts", import.meta.url), "utf8");
    const body = src.slice(src.indexOf("async appendKept("), src.indexOf("async take("));
    expect(body).toContain("appendKeptWrites(");
    expect(body).toContain("new PutItemCommand(appendKeptPut(");
    expect(body).not.toMatch(/PutItemCommand\(\{/);
  });

  it("are written with appendKept wherever tafs cloud keeps them, and put back with each note's own period", () => {
    const src = readFileSync(new URL("../src/cloud/handler.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/\.append\(coachKeys\.(notes|chatNotes)\(/);
    expect(src.match(/\.appendKept\(coachKeys\.(notes|chatNotes)\(/g)?.length).toBe(11);
    // takeCoachLines' put back: the line's own time, never the put back's.
    expect(src).toMatch(/Date\.parse\(line\.at\) : now;\s*await store\.appendKept\(key, line, new Date\(at \+ TASK_KEPT_MS\)\)/);
  });
});
