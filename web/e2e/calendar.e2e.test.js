// The Calendar, end to end against the fake: the sidebar's item opens it on this week in the account's zone, with one
// read for the six weeks around it; Day, Week and Month; the arrows and Today; a listed taf's event opens it; a calendar
// that can't be read says why with Try again; a halted account's line in red.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "../fake/server.mjs";

let browser, fake;
before(async () => {
  fake = await serve(0);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  fake?.server.close();
});

function fresh() {
  fake.state.sent = [];
  fake.state.calendarFail = undefined;
  fake.state.calendarHalted = false;
  fake.state.calendarZone = "Europe/Paris";
}

async function calendar(timezoneId = "Europe/Paris") {
  const ctx = await browser.newContext({ locale: "en-GB", timezoneId });
  const p = await ctx.newPage();
  const problems = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("#side-calendar");
  await p.click("#side-calendar");
  await p.waitForSelector("main.calendar");
  return { ctx, p, problems };
}

const reads = () => fake.state.sent.filter((x) => x.route === "calendar");
const real = (problems) => problems.filter((x) => !/^Failed to load resource/.test(x));
const today = (zone) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

test("the Calendar: this week from one read, Day and Month, the arrows, Today, and a listed taf's event opens it", async () => {
  fresh();
  const { ctx, p, problems } = await calendar();
  await p.waitForSelector("#cal-agenda");
  assert.equal(await p.getAttribute("#side-calendar", "aria-current"), "page");
  assert.equal(await p.textContent("main.calendar h1"), "Calendar");
  assert.equal(reads().length, 1);
  const day = today("Europe/Paris");
  assert.ok(reads()[0].from <= day && day <= reads()[0].to, "the six weeks around today");
  assert.equal(await p.getAttribute('#cal-modes [data-mode="week"]', "aria-pressed"), "true");
  assert.equal(await p.$$eval("#cal-days .cal-col-head", (x) => x.length), 7);
  assert.equal(await p.getAttribute("#cal-date", "value"), day);
  assert.equal(await p.getAttribute(`#cal-card [data-day="${day}"]`, "aria-current"), "date");
  assert.match(await p.textContent("#cal-line"), /^\d+ to come$/);
  // Today's 09:00, on the grid and in the agenda; the event tafs cloud sent unreadable is left out.
  assert.equal(await p.getAttribute(`#cal-days .cal-slot[data-day="${day}"][data-hour="9"] .cal-chip`, "aria-label"), "Rae, at 09:00");
  assert.equal(await p.textContent(`#cal-agenda [data-day="${day}"] .cal-time`), "09:00");

  // Day: the day after tomorrow's dense check, folded ×108, and the grid opens at 06:00.
  await p.click('#cal-modes [data-mode="day"]');
  await p.click("#cal-next");
  await p.click("#cal-next");
  const later = await p.getAttribute("#cal-date", "value");
  const dense = p.locator(`#cal-days .cal-slot[data-day="${later}"][data-hour="6"] .cal-chip`);
  assert.equal(await dense.textContent(), "06:30 · Rae×108");
  assert.equal(await dense.getAttribute("aria-label"), "Rae, 108 times from 06:30");
  assert.equal(await p.textContent("#cal-days .cal-hour"), "06:00");
  // Month: each day's count; a month on and back reads again only outside the six weeks.
  await p.click('#cal-modes [data-mode="month"]');
  assert.equal(await p.textContent(`#cal-month-view [data-day="${later}"] .cal-count`), "109");
  await p.click("#cal-today");
  assert.equal(await p.getAttribute("#cal-date", "value"), day);
  const before = reads().length;
  await p.click("#cal-next");
  await p.waitForFunction((n) => document.querySelector("#cal-agenda") && n, before);
  await p.click("#cal-previous");
  await p.waitForSelector("#cal-agenda");
  assert.ok(reads().length >= before + 1, "the next month is outside the six weeks: read again");

  // Bo isn't listed: its event opens nothing. Rae's opens its taf.
  await p.click('#cal-modes [data-mode="week"]');
  await p.click("#cal-today");
  assert.equal(await p.$$eval("#cal-agenda .cal-event", (x) => x.filter((e) => e.textContent.includes("Bo")).every((e) => e.tagName === "DIV")), true);
  await p.click(`#cal-agenda [data-day="${day}"] button.cal-event`);
  await p.waitForSelector("main.taf, .taf-page, [data-taf-page]", { timeout: 5000 }).catch(() => {});
  assert.equal(await p.$("main.calendar"), null, "the taf opened in the Calendar's place");
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("a Calendar that can't be read says why, with Try again; a halted account's line is red", async () => {
  fresh();
  fake.state.calendarFail = 503;
  const { ctx, p, problems } = await calendar();
  await p.waitForSelector("#cal-unread");
  assert.equal(await p.$("#cal-agenda"), null, "never shown as an empty week");
  fake.state.calendarFail = undefined;
  fake.state.calendarHalted = true;
  await p.click("#cal-retry");
  await p.waitForSelector("#cal-line.no");
  assert.equal(await p.textContent("#cal-line"), "Halted: nothing runs until it's resumed");
  assert.equal(await p.textContent("#cal-none"), "Nothing scheduled this week.");
  assert.equal(await p.textContent("#cal-agenda-none"), "Halted: nothing runs until it's resumed");
  assert.deepEqual(real(problems).filter((x) => !/503/.test(x)), []);
  await ctx.close();
});

test("the account's zone names today: a browser a day behind goes to the account's day", async () => {
  fresh();
  fake.state.calendarZone = "Pacific/Kiritimati";
  const { ctx, p, problems } = await calendar("Pacific/Pago_Pago");
  await p.waitForSelector("#cal-agenda");
  assert.equal(await p.getAttribute("#cal-date", "value"), today("Pacific/Kiritimati"));
  assert.notEqual(today("Pacific/Kiritimati"), today("Pacific/Pago_Pago"));
  assert.deepEqual(real(problems), []);
  await ctx.close();
});
