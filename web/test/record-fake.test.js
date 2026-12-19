// The fake's Record (web/fake/server.mjs `defaultRecord`), dated by the page's midnight: at every hour of a Paris day,
// on a plain day and on both summer-time days, today's four entries are today, one is yesterday and one three days back,
// none in the future and newest first. The Record e2e relies on it: it once failed every night from 00:00 to 02:00.

import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultRecord } from "../fake/server.mjs";

const ZONE = "Europe/Paris";
const dateIn = (t) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
const sinceMidnight = (t) => {
  const [h, m, s] = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    .format(t).split(":").map(Number);
  return h + m / 60 + s / 3600;
};
const daysBefore = (ymd, n) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
};

for (const day of ["2026-12-20", "2026-03-29", "2026-10-25"]) {
  test(`every five minutes of ${day} in Paris, each entry is on its day`, () => {
    // From 22:00Z the day before (00:00 or 23:00 Paris) through the whole Paris day.
    const start = Date.parse(`${daysBefore(day, 1)}T21:00:00Z`);
    let checked = 0;
    for (let t = start; t < start + 27 * 3600_000; t += 5 * 60_000) {
      const today = dateIn(t);
      const record = defaultRecord(t, sinceMidnight(t));
      const on = Object.fromEntries(record.map((e) => [e.id, dateIn(Date.parse(e.at))]));
      const at = new Date(t).toISOString();
      for (const id of ["r1", "r2", "r3", "r4"]) assert.equal(on[id], today, `${id} at ${at}`);
      assert.equal(on.r5, daysBefore(today, 1), `r5 at ${at}`);
      assert.equal(on.r6, daysBefore(today, 3), `r6 at ${at}`);
      const times = record.map((e) => Date.parse(e.at));
      assert.ok(times.every((x) => x <= t), `none in the future at ${at}`);
      assert.deepEqual([...times].sort((a, b) => b - a), times, `newest first at ${at}`);
      checked++;
    }
    assert.ok(checked > 300);
  });
}
