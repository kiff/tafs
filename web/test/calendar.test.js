import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readCalendarPage, eventsOn, eventsIn, marks, countOn, saysWhy, dateOf, addDays, weekOf, monthGrid, monthDays, addMonths,
  rangeOf, calendarPath, hoursCovering, todayIn, daysShown, step, titleOf, dayHeadingOf, mediumDate, tafOf, NOTHING,
} from "../src/calendar.js";
import { makeWords } from "../src/words.js";
import en from "../../app/strings/en/calendar.json" with { type: "json" };

const w = makeWords(en, "en");
const ev = (over = {}) => ({ taf: "t1", name: "Rae", color: 2, kind: "schedule", at: "2026-12-16T08:00:00Z", day: "2026-12-16", time: "09:00", minute: 540, words: "Every day at 09:00", ...over });

test("a read needs its list; an event that doesn't read is left out, and what may be missing falls back as the Mac's", () => {
  assert.equal(readCalendarPage({}), undefined, "no list is unreadable, never an empty week");
  assert.equal(readCalendarPage({ events: "x" }), undefined);
  assert.equal(readCalendarPage(null), undefined);
  const page = readCalendarPage({ events: [ev(), { taf: "t2" }, ev({ minute: "540" }), ev({ taf: "t3", name: 7, color: "x", kind: 1, words: null, count: 0 })] });
  assert.deepEqual(page.events.map((e) => e.taf), ["t1", "t3"]);
  assert.deepEqual(page.events[1], { taf: "t3", at: "2026-12-16T08:00:00Z", day: "2026-12-16", time: "09:00", minute: 540, name: "", color: 0, kind: "schedule", words: "", count: 1, id: "t3|schedule|2026-12-16T08:00:00Z" });
  assert.equal(page.timeZone, "UTC");
  assert.equal(page.words, "");
  assert.equal(page.more, false);
  assert.equal(page.halted, false);
  assert.equal(readCalendarPage({ events: [], time_zone: "Europe/Paris" }).timeZone, "Europe/Paris");
});

test("a day's events by time then name, an hour's stacked, three dots at most, and each firing counted", () => {
  const page = readCalendarPage({ events: [
    ev({ taf: "b", name: "Bo", minute: 540, color: 1 }), ev({ taf: "a", name: "Al", minute: 540, color: 3 }), ev({ taf: "a", name: "Al", minute: 390, time: "06:30", count: 108, at: "x" }),
    ev({ taf: "c", name: "Cy", minute: 600, color: 4 }), ev({ taf: "d", name: "Di", minute: 610, color: 5 }), ev({ day: "2026-12-17" }),
  ] });
  assert.deepEqual(eventsOn(page, "2026-12-16").map((e) => `${e.time} ${e.name}`), ["06:30 Al", "09:00 Al", "09:00 Bo", "09:00 Cy", "09:00 Di"]);
  assert.deepEqual(eventsIn(page, "2026-12-16", 9).map((e) => e.name), ["Al", "Bo"]);
  assert.deepEqual(eventsIn(page, "2026-12-16", 10).map((e) => e.name), ["Cy", "Di"]);
  assert.deepEqual(marks(page, "2026-12-16"), [2, 1, 4], "one dot per taf, in time order, three at most");
  assert.equal(countOn(page, "2026-12-16"), 108 + 4);
  assert.equal(countOn(page, "2026-12-18"), 0);
});

test("tafs cloud's line says why when it halted or cut the read, and has words", () => {
  const p = (o) => readCalendarPage({ events: [], ...o });
  assert.equal(saysWhy(p({ halted: true, words: "Halted" })), true);
  assert.equal(saysWhy(p({ more: true, words: "Only the first 500" })), true);
  assert.equal(saysWhy(p({ halted: true, words: "  " })), false);
  assert.equal(saysWhy(p({ words: "3 to come" })), false);
});

test("days have no zone: a date that isn't one is refused, weeks start on Monday across a month's and a year's end", () => {
  assert.equal(dateOf("2026-02-30"), undefined);
  assert.equal(dateOf("2026-2-3"), undefined);
  assert.equal(dateOf("2028-02-29")?.toISOString().slice(0, 10), "2028-02-29");
  assert.equal(addDays(1, "2026-12-31"), "2027-01-01");
  assert.equal(addDays(-1, "2026-03-01"), "2026-02-28");
  assert.equal(addDays(1, "nope"), undefined);
  assert.deepEqual(weekOf("2027-01-01"), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  assert.deepEqual(weekOf("2026-12-20")[0], "2026-12-14", "a Sunday is its week's last day");
  const grid = monthGrid("2026-12-19");
  assert.equal(grid.length, 42);
  assert.equal(grid[0], "2026-11-30");
  assert.equal(grid.at(-1), "2027-01-10");
  assert.deepEqual(rangeOf("2026-12-01"), { from: "2026-11-30", to: "2027-01-10" }, "one read covers the six weeks");
  assert.equal(monthDays("2026-02-10").length, 28);
  assert.equal(calendarPath("2026-11-30", "2027-01-10"), "/v1/calendar?from=2026-11-30&to=2027-01-10");
});

test("the arrows move by a day, a week or a month; a month on from the 31st is the next month's last", () => {
  assert.equal(addMonths(1, "2026-01-31"), "2026-02-28");
  assert.equal(addMonths(1, "2028-01-31"), "2028-02-29");
  assert.equal(addMonths(-1, "2026-01-15"), "2025-12-15");
  assert.equal(addMonths(13, "2026-12-31"), "2028-01-31");
  assert.equal(step("day", "2026-12-31", 1), "2027-01-01");
  assert.equal(step("week", "2026-12-19", -1), "2026-12-12");
  assert.equal(step("month", "2026-03-31", -1), "2026-02-28");
  assert.deepEqual(daysShown("day", "2026-12-19"), ["2026-12-19"]);
  assert.equal(daysShown("week", "2026-12-19").length, 7);
  assert.equal(daysShown("month", "2026-12-19").length, 31);
});

test("the grid shows 08:00 to 18:00, wider for an event outside; today is the account zone's day", () => {
  assert.deepEqual([hoursCovering([])[0], hoursCovering([]).at(-1)], [8, 18]);
  assert.deepEqual([hoursCovering([390, 1170])[0], hoursCovering([390, 1170]).at(-1)], [6, 19]);
  assert.deepEqual([hoursCovering([0, 1439])[0], hoursCovering([0, 1439]).at(-1)], [0, 23]);
  const late = new Date("2026-03-02T04:30:00Z");
  assert.equal(todayIn("America/New_York", late), "2026-03-01");
  assert.equal(todayIn("Asia/Tokyo", late), "2026-03-02");
  assert.match(todayIn("Not/A_Zone", late), /^\d{4}-\d{2}-\d{2}$/, "a zone the browser can't read falls back to its own");
});

test("titles are the shared words: Day, Week across a month and a year, and Month's own title", () => {
  assert.equal(titleOf("day", "2026-12-16", w), "Wed 16 December 2026");
  assert.equal(titleOf("week", "2026-11-11", w), "9 – 15 November 2026");
  assert.equal(titleOf("week", "2026-12-02", w), "30 November – 6 December 2026");
  assert.equal(titleOf("week", "2026-12-30", w), "28 December 2026 – 3 January 2027");
  assert.equal(titleOf("month", "2026-12-30", w), "December 2026");
  assert.equal(dayHeadingOf("2026-12-16", w), "Wed 16 December");
  assert.equal(mediumDate("2026-11-15", "en-US"), "Nov 15, 2026");
  assert.equal(mediumDate("nope", "en-US"), "nope");
  for (const k of Object.values(NOTHING)) assert.notEqual(w(k), k, k);
});

test("an event opens the taf Home lists under tafs cloud's id, and none for a taf no longer listed", () => {
  const tafs = [{ id: "t1", name: "Rae" }];
  assert.equal(tafOf({ taf: "t1" }, tafs), tafs[0]);
  assert.equal(tafOf({ taf: "t9" }, tafs), undefined);
});
