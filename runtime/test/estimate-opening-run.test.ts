import { describe, expect, it } from "vitest";
import { estimate, paceLine, weekOneOf } from "../src/cloud/estimate.js";

// Cases batch 39: a taf's first run is its schedule fired once at its start (POST /v1/tafs). A pace that counts it as one
// of the schedule's runs says a weekly taf runs twice as often as it does, and a daily one a seventh more.
const H = 3_600_000, DAY = 24 * H;
const START = Date.parse("2026-11-04T08:50:00Z"); // a Wednesday
const at = (ms: number) => new Date(START + ms).toISOString();

describe("a taf's pace leaves out the run fired at its start", () => {
  // "Every Sunday at 9, which Gorgias tickets have waited over a day": its first run at its start, then Sunday's.
  const weekly = { runs: [{ at: at(5 * 60_000), credits: 40 }, { at: at(4 * DAY + 10 * 60_000), credits: 40 }], from: at(0) };
  const now = new Date(START + 7 * DAY + H);

  it("says a weekly taf's month as four or five runs, not nine", () => {
    const e = estimate({ own: weekly, now, plan: { kind: "solo", included: 500, limit_cents: 0 } });
    expect(e.runs_a_month).toEqual({ low: 4, high: 4 });
    expect(e.credits).toEqual({ low: 160, high: 160 });
    expect(paceLine(weekly, now)).toBe("At this pace, about 170 this month");
  });

  it("says a daily taf's month as thirty runs", () => {
    // Started at 08:50, its first run then, and the 09:00 timetable each of the seven days since.
    const runs = [{ at: at(5 * 60_000), credits: 10 }, ...Array.from({ length: 7 }, (_, d) => ({ at: at(d * DAY + 12 * 60_000), credits: 10 }))];
    expect(estimate({ own: { runs, from: at(0) }, now: new Date(START + 7 * DAY + 5 * 60_000) }).runs_a_month).toEqual({ low: 30, high: 30 });
  });

  it("keeps a run near the start of a thirty-day window, which no taf's start fired", () => {
    const old = new Date(START + 40 * DAY);
    const cutoff = old.getTime() - 30 * DAY;
    const runs = [0, 7, 14, 21, 28].map((d) => ({ at: new Date(cutoff + d * DAY + 60_000).toISOString(), credits: 40 }));
    expect(estimate({ own: { runs, from: at(0) }, now: old }).runs_a_month).toEqual({ low: 5, high: 5 });
  });

  it("counts the start's run in the first week's credits, and not in its month at that pace", () => {
    const w1 = weekOneOf(weekly.runs, now, START);
    expect(w1.credits).toBe(80);
    expect(w1.month).toBe(170);
  });
});
