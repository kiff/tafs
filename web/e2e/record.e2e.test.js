// The Record, end to end against the fake: the sidebar's row opens it; every call by day in the browser's zone, newest
// first; a day's reads folded under All; the taf and filter chips; the next page as its end comes into view; a search
// once typing pauses, its More, and tafs cloud's words for nothing found; a Record that can't be read says why.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve, defaultRecord, SIGNED_RECEIPT } from "../fake/server.mjs";

let browser, fake;
before(async () => {
  fake = await serve(0);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  fake?.server.close();
});

// The hours since midnight in the zone the page draws in (Europe/Paris, `record()`), so each entry stays on its day.
function sinceParisMidnight(now = Date.now()) {
  const [h, m, s] = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    .format(now).split(":").map(Number);
  return h + m / 60 + s / 3600;
}

function fresh() {
  fake.state.sent = [];
  fake.state.recordPage = 20;
  fake.state.recordFail = undefined;
  fake.state.recordChanged = false;
  fake.state.recordSlowFor = undefined;
  const now = Date.now();
  fake.state.record = defaultRecord(now, sinceParisMidnight(now));
  fake.state.receipts = { "01KTRACE": SIGNED_RECEIPT };
  fake.state.receiptFail = undefined;
  fake.state.reportFail = undefined;
  fake.state.tafCalls = {};
  fake.state.exportMissing = 1;
  fake.state.exportFail = undefined;
  fake.state.access = { agents: { rae: { use: true, oversee: true, manage: true } } };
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
  await p.click("#onboarding-skip");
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
  // The day spent €150 (r1, Money moved, in tafs's own currency table): its heading says so, in capitals.
  assert.match(titles[0], /^TODAY · [A-Z]{3} \d+ · €150 SPENT$/);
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
  // A line with a receipt: who decided, then the result, as the Mac draws it; "KIFF receipt" under it.
  assert.equal(await p.textContent('[data-entry="r1"] .record-line'), "within its Card · done");
  assert.equal(await p.textContent('[data-entry="r1"] .kiff-receipt'), "KIFF receipt");
  assert.equal(await p.textContent('[data-entry="r4"] .record-line'), "Waiting for you");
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

const json = JSON.parse(SIGNED_RECEIPT.toString("utf8"));
const bytesOf = (text) => Buffer.from(text, "utf8");

test("a line's sheet: its facts, KIFF's receipt checked in the browser, what happened only once it checks out", async () => {
  fresh();
  const { ctx, p, problems } = await record();
  await p.waitForSelector('[data-entry="r1"]');
  // A row is a button that opens its sheet; a line done in tafs isn't.
  assert.equal(await p.getAttribute('[data-entry="r1"]', "title"), "Shows the receipt");
  assert.equal(await p.$eval('[data-entry="r6"]', (r) => r.tagName), "DIV");
  await p.click('[data-entry="r1"]');
  await p.waitForSelector('#receipt-check[data-check="ok"]');
  assert.equal(await p.evaluate(() => document.activeElement?.id), "receipt-done");
  assert.equal(await p.textContent("#receipt-title"), "Paid invoice 1042 · €150.00");
  assert.equal(await p.textContent(".record-receipt .receipt-label"), "Done within the Card");
  const facts = await p.$$eval("#receipt-facts .fact", (x) => x.map((f) => [...f.children].map((c) => c.textContent)));
  assert.deepEqual(facts.map((f) => f[0]), ["Taf", "When", "Outcome", "Decided by"]);
  assert.equal(facts[0][1], "Rae");
  assert.equal(facts[2][1], "Done. €150.00 moved.");
  assert.match(await p.textContent("#receipt-check"), /checked on this/);
  // KIFF's words for a step are drawn as text: its "<€100>" never becomes markup.
  const steps = await p.$$eval("#receipt-what-happened .receipt-step > div:first-child", (x) => x.map((s) => s.textContent));
  assert.deepEqual(steps, ["Held: over <€100> & more", "Settled"]);
  assert.equal(await p.$$eval(".record-receipt *", (x) => x.filter((n) => n.tagName === "SCRIPT" || n.tagName === "IMG").length), 0);
  await p.click(".full-receipt summary");
  const full = await p.textContent(".full-receipt pre");
  assert.match(full, /^receipt 01KTRACE · signer 0x2c75…5c23\n1  held: over <€100> & more/);
  assert.match(full, /secp256k1 \+ keccak256/);
  // The read was KIFF's signed one, by the receipt's trace.
  assert.deepEqual(fake.state.sent.filter((x) => x.route === "kiff/receipt").map((x) => x.trace), ["01KTRACE"]);
  // Escape closes it; focus goes back to the row that opened it.
  await p.keyboard.press("Escape");
  await p.waitForSelector(".record-receipt", { state: "detached" });
  assert.equal(await p.evaluate(() => document.activeElement?.dataset.entry), "r1");
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("a receipt changed after signing, one not signed yet, and one that can't be read say so, and show nothing as what happened", async () => {
  fresh();
  // One byte of the chain changed: the signature no longer recovers the signer it names.
  fake.state.receipts["01KTRACE"] = bytesOf(SIGNED_RECEIPT.toString("utf8").replace('"data_hash":"aa"', '"data_hash":"ab"'));
  let { ctx, p, problems } = await record();
  await p.click('[data-entry="r1"]');
  await p.waitForSelector('#receipt-check[data-check="no"]');
  const text = await p.textContent("#receipt-check");
  assert.match(text, /^KIFF's receipt doesn't check out/);
  assert.match(text, /changed after KIFF signed it/);
  assert.equal(await p.$("#receipt-what-happened"), null);
  await ctx.close();
  // Not signed yet: no attestation.
  fresh();
  const { attestation, ...unsigned } = json;
  fake.state.receipts["01KTRACE"] = bytesOf(JSON.stringify(unsigned));
  ({ ctx, p, problems } = await record());
  await p.click('[data-entry="r1"]');
  await p.waitForSelector('#receipt-check[data-check="pending"]');
  assert.match(await p.textContent("#receipt-check"), /not signed yet/);
  assert.equal(await p.$("#receipt-what-happened"), null);
  await ctx.close();
  // KIFF can't be reached: why, and Try again reads it again.
  fresh();
  fake.state.receiptFail = 503;
  ({ ctx, p, problems } = await record());
  await p.click('[data-entry="r1"]');
  await p.waitForSelector("#receipt-error");
  assert.match(await p.textContent("#receipt-error"), /^KIFF's receipt couldn't be loaded\./);
  fake.state.receiptFail = undefined;
  await p.click("#receipt-retry");
  await p.waitForSelector('#receipt-check[data-check="ok"]');
  assert.equal(fake.state.sent.filter((x) => x.route === "kiff/receipt").length, 2);
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("Report this payment: one click, unsigned, the button gone once tafs cloud answers; a failure says nothing changed", async () => {
  fresh();
  fake.state.reportFail = 503;
  const { ctx, p, problems } = await record();
  await p.click('[data-entry="r1"]');
  await p.waitForSelector("#record-report");
  assert.match(await p.textContent(".report-payment"), /Report a payment you didn't expect: Rae paid €150\.00 on/);
  await p.click("#record-report");
  await p.waitForSelector("#record-report-failed");
  assert.ok(await p.$("#record-report"), "the button stays to try again");
  fake.state.reportFail = undefined;
  await p.click("#record-report");
  await p.waitForSelector("#record-report-done");
  assert.equal(await p.$("#record-report"), null);
  const sent = fake.state.sent.filter((x) => x.route === "record/report");
  assert.deepEqual(sent.map((x) => [x.trace, x.signed]), [["01KTRACE", false], ["01KTRACE", false]]);
  // Opened again, it stays reported.
  await p.click("#receipt-done");
  await p.click('[data-entry="r1"]');
  await p.waitForSelector("#record-report-done");
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("a held line KIFF no longer holds says so, and a line is named by the value KIFF hashed", async () => {
  fresh();
  const r4 = fake.state.record.find((e) => e.id === "r4");
  r4.call = { proposal_id: "p-gone" };
  const r1 = fake.state.record.find((e) => e.id === "r1");
  const { createHash } = await import("node:crypto");
  r1.call = { ...r1.call, entity_id: "inv_1", on_arg: "invoice", on_hash: "sha256:" + createHash("sha256").update("in_1042ABCDE").digest("hex") };
  fake.state.tafCalls["taf-aaaa0000000000000000"] = [{ invocation: "inv_1", value: "in_1042ABCDE" }, { invocation: "inv_x", value: "other" }];
  // KIFF's held list, read whole: r4's call isn't in it. With a call that doesn't read, every held line still waits.
  const holds = fake.state.holds;
  fake.state.holds = holds.filter((h) => typeof h.id === "string");
  let { ctx, p, problems } = await record();
  await p.waitForFunction(() => document.querySelector('[data-entry="r4"] .record-line')?.textContent === "no longer waiting · nothing sent");
  await p.waitForFunction(() => document.querySelector('[data-entry="r1"] .record-line')?.textContent === "invoice …ABCDE · within its Card · done");
  // Only the person's listed tafs are asked: Bo isn't listed.
  assert.deepEqual(fake.state.sent.filter((x) => x.route === "taf/calls").map((x) => x.id), ["taf-aaaa0000000000000000"]);
  await p.click('[data-entry="r1"]');
  await p.waitForSelector('#receipt-check[data-check="ok"]');
  const facts = await p.$$eval("#receipt-facts .fact", (x) => x.map((f) => [...f.children].map((c) => c.textContent)));
  assert.deepEqual(facts.find((f) => f[0] === "On"), ["On", "invoice in_1042ABCDE"]);
  assert.deepEqual(real(problems), []);
  await ctx.close();
  fake.state.holds = holds;
  ({ ctx, p, problems } = await record());
  await p.waitForFunction(() => document.querySelector('[data-entry="r1"] .record-line')?.textContent.startsWith("invoice"));
  assert.equal(await p.textContent('[data-entry="r4"] .record-line'), "Waiting for you");
  await ctx.close();
});

test("Export receipts: for whoever sees every taf's Record, a range's two files saved as tafs cloud sent them", async () => {
  fresh();
  const { ctx, p, problems } = await record();
  await p.waitForSelector(".record-day");
  assert.equal(await p.textContent("#export-open"), "Export receipts");
  assert.equal(await p.$("#export-days"), null, "the ranges stay closed until asked");
  await p.click("#export-open");
  assert.deepEqual(await p.$$eval("#export-days button", (b) => b.map((x) => x.textContent)), ["Last 7 days", "Last 30 days", "Last 90 days"]);
  const saved = [];
  p.on("download", (d) => saved.push(d));
  await p.click('#export-days [data-days="7"]');
  await p.waitForSelector("#export-missing");
  while (saved.length < 2) await new Promise((r) => setTimeout(r, 50));
  assert.equal(await p.textContent("#export-missing"), "1 call has no receipt yet.");
  assert.equal(await p.$("#export-days"), null, "closed once exported");
  const asked = fake.state.sent.filter((x) => x.route === "record/receipts");
  assert.equal(asked.length, 1);
  assert.equal(asked[0].signed, false, "an export signs nothing");
  // Seven calendar days in the browser's zone, today among them.
  const days = (Date.parse(asked[0].to) - Date.parse(asked[0].from)) / 86_400_000 + 1;
  assert.equal(days, 7);
  const names = saved.map((d) => d.suggestedFilename());
  assert.deepEqual(names, [`receipts-${asked[0].from}-to-${asked[0].to}.json`, `receipts-${asked[0].from}-to-${asked[0].to}.csv`]);
  const read = async (d) => { const chunks = []; for await (const c of await d.createReadStream()) chunks.push(c); return Buffer.concat(chunks).toString("utf8"); };
  const json = JSON.parse(await read(saved[0]));
  assert.equal(json.from, asked[0].from);
  assert.ok(Array.isArray(json.receipts));
  assert.equal(await read(saved[1]), json.csv, "the CSV is tafs cloud's");
  assert.equal(await p.evaluate(() => document.activeElement?.id), "export-open");

  // A refusal says why, in tafs cloud's words, and nothing is saved.
  fake.state.exportFail = 403;
  await p.click("#export-open");
  await p.click('#export-days [data-days="30"]');
  await p.waitForSelector("#export-why");
  assert.equal(await p.textContent("#export-why"), "They couldn't be exported. Only someone who sees every taf's Record can export its receipts.");
  assert.equal(saved.length, 2);
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("Export receipts isn't offered to someone who neither oversees nor manages every taf", async () => {
  fresh();
  fake.state.access = { agents: { rae: { use: true, oversee: false, manage: false } } };
  const { ctx, p, problems } = await record();
  await p.waitForSelector(".record-day");
  assert.equal(await p.$("#export-receipts"), null);
  assert.deepEqual(real(problems), []);
  await ctx.close();
});
