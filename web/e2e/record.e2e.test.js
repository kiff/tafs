// The Record, end to end against the fake: the sidebar's row opens it; every call by day in the browser's zone, newest
// first; a day's reads folded under All; the taf and filter chips; the next page as its end comes into view; a search
// once typing pauses, its More, and tafs cloud's words for nothing found; a Record that can't be read says why.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve, defaultRecord } from "../fake/server.mjs";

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
  fake.state.recordPage = 20;
  fake.state.recordFail = undefined;
  fake.state.recordChanged = false;
  fake.state.recordSlowFor = undefined;
  fake.state.record = defaultRecord();
}

async function record() {
  const ctx = await browser.newContext({ locale: "en-US", timezoneId: "Europe/Paris" });
  const p = await ctx.newPage();
  const problems = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.waitForSelector("#side-record");
  await p.click("#side-record");
  await p.waitForSelector("main.record");
  return { ctx, p, problems };
}

const reads = () => fake.state.sent.filter((x) => x.route === "record");
const real = (problems) => problems.filter((x) => !/^Failed to load resource/.test(x));
const shownIds = (p) => p.$$eval(".record-row, .record-step", (rows) => rows.map((r) => r.dataset.entry));

test("the Record: by day, newest first, a day's reads folded under All, the chips keeping what they name", async () => {
  fresh();
  const { ctx, p, problems } = await record();
  await p.waitForSelector(".record-day");
  assert.equal(await p.getAttribute("#side-record", "aria-current"), "page");
  assert.equal(await p.textContent("main.record h1"), "Record");
  assert.equal(await p.getAttribute("#record-search", "placeholder"), "Search by order, invoice, amount or action");
  const titles = await p.$$eval(".day-title", (x) => x.map((t) => t.textContent));
  assert.equal(titles.length, 3);
  assert.match(titles[0], /^TODAY · [A-Z]{3} \d+$/);
  assert.match(titles[1], /^YESTERDAY · [A-Z]{3} \d+$/);
  assert.match(titles[2], /^[A-Z]+DAY · [A-Z]{3} \d+$/);
  // Today's two reads fold into one line; Show draws them, Hide folds them again.
  assert.deepEqual(await shownIds(p), ["r1", "r4", "r5", "r6"]);
  assert.equal(await p.textContent(".record-day .reads"), "· 2 reads of data, within its Card · Show");
  await p.click(".record-day .reads");
  // Shown, a day's reads come after its other calls, as on the iPad.
  assert.deepEqual(await shownIds(p), ["r1", "r4", "r2", "r3", "r5", "r6"]);
  assert.equal(await p.getAttribute(".record-day .reads", "aria-expanded"), "true");
  await p.click(".record-day .reads");
  assert.deepEqual(await shownIds(p), ["r1", "r4", "r5", "r6"]);
  // A call's line: its taf, what it did and its amount, its time, then its words.
  assert.equal(await p.textContent('[data-entry="r1"] strong'), "Rae · Paid invoice 1042 · €150.00");
  assert.equal(await p.textContent('[data-entry="r1"] .time'), "09:12");
  assert.equal(await p.textContent('[data-entry="r1"] .record-line'), "Within its Card · done");
  assert.match(await p.getAttribute('[data-entry="r5"] .kind-dot', "class"), /\bno\b/);
  // The filters keep the iPad's kinds; under one the reads aren't folded.
  await p.click('[data-filter="money_moved"]');
  assert.deepEqual(await shownIds(p), ["r1"]);
  await p.click('[data-filter="stopped"]');
  assert.deepEqual(await shownIds(p), ["r5"]);
  await p.click('[data-filter="waiting"]');
  assert.deepEqual(await shownIds(p), ["r4"]);
  await p.click('[data-filter="all"]');
  // A chip for each listed taf: Bo isn't listed, so has none; Rae's keeps only its calls.
  assert.deepEqual(await p.$$eval("#record-tafs .chip", (x) => x.map((c) => c.textContent)), ["All tafs", "Rae"]);
  await p.click('#record-tafs [data-taf="taf-aaaa0000000000000000"]');
  assert.deepEqual(await shownIds(p), ["r1", "r4", "r6"]);
  assert.equal(await p.textContent("#record-end"), "That's everything.");
  assert.equal(reads().length, 1);
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("the next page loads as the list's end comes into view; a cursor refused starts again from the top", async () => {
  fresh();
  fake.state.recordPage = 2;
  const { ctx, p, problems } = await record();
  await p.waitForSelector("#record-end");
  assert.deepEqual(reads().map((r) => r.query.cursor ?? ""), ["", "cur_2", "cur_4"]);
  await p.click(".record-day .reads");
  assert.deepEqual(await shownIds(p), ["r1", "r4", "r2", "r3", "r5", "r6"]);
  fake.state.sent = [];
  fake.state.recordChanged = true;
  await p.click("#side-record");
  await p.waitForSelector("#record-end");
  assert.deepEqual(reads().map((r) => r.query.cursor ?? ""), ["", "cur_2", "", "cur_2", "cur_4"]);
  assert.equal(await p.$$eval(".record-row", (x) => x.length), 4);
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("a search once typing pauses, in the list's place; More reads its next page; nothing found in tafs cloud's words", async () => {
  fresh();
  fake.state.recordPage = 1;
  const { ctx, p, problems } = await record();
  await p.waitForSelector("#record-end");
  fake.state.sent = [];
  await p.type("#record-search", "refund", { delay: 30 });
  await p.waitForSelector(".record-group");
  // Typed letter by letter, it's one search; the box keeps its focus through every redraw.
  assert.deepEqual(reads().map((r) => r.query.q), ["refund"]);
  assert.equal(await p.evaluate(() => document.activeElement.id), "record-search");
  assert.equal(await p.$("#record-tafs"), null);
  assert.deepEqual(await shownIds(p), ["r4"]);
  await p.click("#record-more");
  await p.waitForFunction(() => document.querySelectorAll(".record-step").length === 2);
  assert.deepEqual(await shownIds(p), ["r4", "r5"]);
  assert.equal(await p.textContent("#record-end"), "That's everything.");
  // Enter searches at once; nothing found says so in tafs cloud's words.
  await p.fill("#record-search", "zebra");
  await p.press("#record-search", "Enter");
  await p.waitForSelector("#record-none");
  assert.equal(await p.textContent("#record-none"), "Nothing matches “zebra”.");
  // An emptied box shows the list again, with nothing read.
  const before = reads().length;
  await p.fill("#record-search", "");
  await p.waitForSelector("#record-tafs");
  assert.equal(reads().length, before);
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("a slower, older search is dropped; a Record that can't be read says why, and Try again reads it", async () => {
  fresh();
  fake.state.recordSlowFor = "invoice";
  const { ctx, p } = await record();
  await p.waitForSelector(".record-day");
  await p.fill("#record-search", "invoice");
  await p.press("#record-search", "Enter");
  await p.fill("#record-search", "refund");
  await p.press("#record-search", "Enter");
  await p.waitForSelector(".record-group");
  await p.waitForTimeout(1000);
  assert.deepEqual(await shownIds(p), ["r4", "r5"]);
  fake.state.recordFail = 503;
  await p.fill("#record-search", "");
  await p.click("#side-overview").catch(() => {});
  await p.click("#side-record");
  await p.waitForSelector("#record-unread");
  assert.match(await p.textContent("#record-unread"), /^Couldn't load from KIFF/);
  fake.state.recordFail = undefined;
  await p.click("#record-retry");
  await p.waitForSelector(".record-day");
  await ctx.close();
});

test("a search's hit as its taf's Activity draws it; what it's about opens its case, oldest first, the failed step first", async () => {
  fresh();
  const rae = { id: "taf-aaaa0000000000000000", name: "Rae" };
  fake.state.record.splice(4, 0, { id: "r4a", at: new Date(Date.now() - 25 * 3600_000).toISOString(), kind: "refused", title: "Refund order 1042", detail: "Refused by its Card", time: "Yesterday", amount_text: "€40.00", about: "Order 1042", taf: rae, next: { kind: "ask_coach", words: "Ask Coach to change its Card, then try again." } });
  const { ctx, p, problems } = await record();
  await p.waitForSelector(".record-day");
  await p.fill("#record-search", "1042");
  await p.press("#record-search", "Enter");
  await p.waitForSelector(".record-step");
  // A listed taf's call: its taf in capitals, title over words, time over amount, its next step; Bo's isn't listed: boxed.
  assert.equal(await p.textContent('[data-entry="r4a"] .step-taf'), "RAE");
  assert.equal(await p.textContent('[data-entry="r4a"] .next'), "Ask Coach to change its Card, then try again.");
  assert.equal(await p.textContent('[data-entry="r4a"] .step-side'), "Yesterday€40.00");
  await p.click('[data-entry="r4"] .about');
  await p.waitForSelector(".record-case [data-entry]");
  assert.equal(await p.getAttribute(".record-case", "role"), "dialog");
  assert.equal(await p.textContent("#case-title"), "Order 1042");
  assert.equal(await p.textContent("#case-failed"), "Refund order 1042 didn't go through: Refused by its Card");
  assert.deepEqual(await p.$$eval(".record-case .record-step", (x) => x.map((r) => r.dataset.entry)), ["r4a", "r4"]);
  assert.equal(await p.$(".record-case .about"), null);
  assert.equal(await p.evaluate(() => document.querySelector(".record-case").contains(document.activeElement)), true);
  assert.deepEqual(fake.state.sent.filter((x) => x.route === "record/case").map((x) => x.about), ["Order 1042"]);
  // Escape closes it, and focus goes back to the link that opened it.
  await p.keyboard.press("Escape");
  assert.equal(await p.$(".record-case"), null);
  assert.equal(await p.evaluate(() => document.activeElement.dataset.about), "Order 1042");
  // A case tafs cloud can't find says so in its words.
  fake.state.record = fake.state.record.map((e) => (e.id === "r1" ? { ...e, about: "Invoice 9" } : e));
  await p.fill("#record-search", "invoice");
  await p.press("#record-search", "Enter");
  await p.waitForSelector('[data-entry="r1"] .about');
  fake.state.record = fake.state.record.map((e) => (e.id === "r1" ? { ...e, about: "Gone" } : e));
  await p.click('[data-entry="r1"] .about');
  await p.waitForSelector("#case-error");
  assert.equal(await p.textContent("#case-error"), "No call of yours is about that.");
  await p.click("#case-done");
  assert.equal(await p.$(".record-case"), null);
  assert.deepEqual(real(problems), []);
  await ctx.close();
});
