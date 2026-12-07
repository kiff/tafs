import { describe, expect, it } from "vitest";
import { EARLY_EVENT_KEPT_MS } from "../src/cloud/doors/doors.js";
import { HOLD, keptUntil } from "../src/cloud/doors/hold.js";
import { DOOR } from "../src/cloud/doors/model.js";
import { freshNotes, TASK_KEPT_MS } from "../src/cloud/coach.js";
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
});
