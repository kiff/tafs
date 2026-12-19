// A taf's Activity tab as the iPad's, end to end against the fake: its work (its health, the oldest case, Answer within,
// its requests with Send again), its runs with Run now, the runs it kept, then its calls by day with tafs cloud's filters
// and its next page. Every line is tafs cloud's, drawn as text; nothing is signed.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve, defaultWork, defaultKept, defaultRecord, SIGNED_RECEIPT } from "../fake/server.mjs";

let browser, fake;
before(async () => {
  fake = await serve(0);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  fake?.server.close();
});

async function onActivity() {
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
  await p.waitForSelector("tr[data-taf]");
  await p.click("tr[data-taf]");
  await p.waitForSelector(".taf-name");
  const from = fake.state.calls.length;
  await p.click("#tab-activity");
  await p.waitForSelector("#taf-calls");
  return { ctx, p, problems, from };
}

/** Each test starts from the fake's own work, runs kept and Activity, and nothing sent. */
function fresh() {
  fake.state.sent = [];
  fake.state.work = defaultWork();
  fake.state.kept = defaultKept();
  fake.state.activity = undefined;
  fake.state.runNow = { status: 200, body: { session: "s_run" } };
  fake.state.receipts = { "01KTRACE": SIGNED_RECEIPT };
  fake.state.receiptFail = undefined;
  fake.state.reportFail = undefined;
}

/** Waits, in this process, until the fake has seen what `seen` looks for. */
async function until(seen) {
  for (let i = 0; i < 100 && !seen(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(seen());
}

/** What went to KIFF other than a read, after the call numbered `from`: the tab sends KIFF nothing to sign. */
const signed = (from) => fake.state.calls.slice(from).filter((c) => c.includes("/fake/kiff/") && !c.startsWith("GET"));
/** The page's errors, less the browser's own line for a status the fake was told to answer. */
const real = (problems) => problems.filter((x) => !/^Failed to load resource: the server responded with a status of (409|503)/.test(x));

test("Activity: its work, said once, with the oldest case, Answer within and Send again; its runs; its calls by day", async () => {
  fresh();
  const { ctx, p, problems, from } = await onActivity();
  await p.waitForSelector("#taf-work .work-rows");
  await p.waitForSelector("#taf-kept-runs .work-rows");
  assert.equal(await p.getAttribute("#tab-activity", "aria-selected"), "true");
  assert.equal(await p.locator(".card-column .wallet-card").count(), 1, "its Cards beside it, as on the Chat tab");
  const work = await p.textContent("#taf-work");
  assert.match(work, /Its work/);
  // Home's health says why it's failing; the work's own line isn't its first reason, so it's said too.
  assert.match(work, /Next run Thu 19:00/);
  assert.match(work, /found work too big for one run/);
  assert.equal(await p.getAttribute("#work-oldest-waiting", "class"), "amber strong");
  assert.equal(await p.$eval("#work-answer-within", (s) => s.selectedOptions[0].textContent), "4 hours");
  assert.deepEqual(await p.$$eval("#taf-work .work-rows > li", (els) => els.map((e) => e.textContent)),
    ["Waiting for you: a refund of €640Used 3 credits", "10:00 was skipped: the last run was still working", "Answered 2 casesThe reply wasn't sent after 3 triesSend again"]);
  // Answer within: tafs cloud keeps it, and the work is read again.
  await p.selectOption("#work-answer-within", "24");
  await p.waitForFunction(() => document.querySelector("#work-answer-within")?.selectedOptions[0].textContent === "1 day");
  assert.deepEqual(fake.state.sent.filter((s) => s.route === "promise").map((s) => s.body), [{ hours: 24 }]);
  await p.selectOption("#work-answer-within", "");
  await p.waitForFunction(() => document.querySelector("#work-answer-within")?.selectedOptions[0].textContent === "Not set");
  assert.deepEqual(fake.state.sent.filter((s) => s.route === "promise").map((s) => s.body), [{ hours: 24 }, { hours: null }]);
  // Send again: the door's reply goes once more, and the line becomes tafs cloud's.
  await p.click("[data-send='run-1 door_reply']");
  await p.waitForFunction(() => !document.querySelector("[data-send]") && document.querySelector("#taf-work").textContent.includes("Replied in Slack"));
  assert.deepEqual(fake.state.sent.filter((s) => s.route === "send").map((s) => [s.run, s.place]), [["run-1", "door_reply"]]);
  // Its runs: when it runs next, and the runs it kept.
  assert.equal(await p.textContent("#taf-next-run"), "Next run Fri 16 Oct 12:30", "tafs cloud's own words for it");
  const kept = await p.textContent("#taf-kept-runs");
  assert.match(kept, /Its runs/);
  assert.match(kept, /Answered 2 casesUsed 2 creditsReplied in Slack/);
  // Its calls by day, as tafs cloud's contract sends them, with its filters.
  assert.equal(await p.textContent("#taf-calls .day-title"), "Today");
  assert.equal(await p.textContent("#taf-calls .call-row"), "Read a caseDone, within its Card12:00");
  assert.equal(await p.getAttribute("#taf-calls .call-row .dot", "class"), "dot ok");
  assert.deepEqual(await p.$$eval("#taf-calls [data-filter]", (els) => els.map((e) => [e.textContent, e.getAttribute("aria-pressed")])),
    [["All", "true"], ["Done", "false"], ["Held", "false"], ["Refused", "false"]]);
  assert.equal(await p.textContent("#taf-calls .end-words"), "Nothing older in this view");
  await p.click("[data-filter=held]");
  await p.waitForFunction(() => document.querySelector("[data-filter=held]")?.getAttribute("aria-pressed") === "true");
  assert.deepEqual(fake.state.sent.filter((s) => s.route === "activity").map((s) => s.query.filter), ["all", "held"]);
  assert.deepEqual(signed(from), [], "the tab signs nothing");
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("Run now: one click sends one request; a run it didn't start says tafs cloud's words, a refusal why", async () => {
  fresh();
  fake.state.runNow = { status: 200, body: { words: "It found nothing new to do." } };
  const { ctx, p, problems } = await onActivity();
  await p.click("#run-now");
  await p.waitForSelector("#taf-runs [role=status]");
  assert.equal(await p.textContent("#taf-runs [role=status]"), "It found nothing new to do.");
  fake.state.runNow = { status: 409, body: { error: "Rae is halted" } };
  await p.click("#run-now");
  await p.waitForSelector("#taf-runs [role=alert]");
  assert.equal(await p.textContent("#taf-runs [role=alert]"), "The run didn't start. Rae is halted");
  fake.state.runNow = { status: 200, body: { session: "s_run" } };
  const reads = fake.state.sent.filter((s) => s.route === "work/runs").length;
  await p.click("#run-now");
  await p.waitForFunction(() => !document.querySelector("#taf-runs [role=alert]") && document.querySelector("#run-now")?.textContent === "Run now");
  // A run it started reads the runs it kept again.
  await until(() => fake.state.sent.filter((s) => s.route === "work/runs").length > reads);
  assert.equal(fake.state.sent.filter((s) => s.route === "run").length, 3);
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("the next page when the list's end shows; a call's words drawn as text; Reconnect opens Connect apps", async () => {
  fresh();
  const call = (id, title) => ({ id, kind: "not_done", title, detail: "<img src=x onerror=window.hit=1>", time: "09:00", amount_text: "€12.00",
    next: { kind: "reconnect", words: "Sign in to Gmail again" } });
  fake.state.activity = {
    "": { groups: [{ id: "d1", title: "Today", entries: Array.from({ length: 30 }, (_, i) => call(`a${i}`, `Call ${i}`)) }], filters: [], next_cursor: "c2" },
    c2: { groups: [{ id: "d1", title: "", entries: [call("b0", "<script>window.hit=2</script>Later")] }, { id: "d0", title: "Yesterday", entries: [call("c0", "Older")] }],
      end_words: "Nothing older in this view" },
  };
  fake.state.work = null;
  const { ctx, p, problems } = await onActivity();
  await p.waitForSelector("#taf-work [role=alert]");
  assert.match(await p.textContent("#taf-work [role=alert]"), /Its work couldn't be read/);
  // Home's health still stands in for the work's own.
  assert.match(await p.textContent("#taf-work"), /found work too big for one run/);
  assert.equal(await p.locator("#taf-calls .end-words").count(), 0, "no end while there's more");
  await p.locator("#activity-more").scrollIntoViewIfNeeded();
  await p.waitForSelector("#taf-calls .end-words");
  assert.deepEqual(await p.$$eval("#taf-calls .day-title", (els) => els.map((e) => e.textContent)), ["Today", "Yesterday"]);
  assert.equal(await p.locator("#taf-calls .call-row").count(), 32);
  assert.deepEqual(fake.state.sent.filter((s) => s.route === "activity").map((s) => s.query.cursor ?? ""), ["", "c2"]);
  assert.match(await p.textContent("[data-call=b0]"), /<script>window.hit=2<\/script>Later<img src=x onerror=window.hit=1>/);
  assert.match(await p.textContent("[data-call=b0] .call-when"), /09:00€12.00/);
  assert.equal(await p.textContent("[data-call=b0] .next-step"), "Sign in to Gmail again");
  assert.equal(await p.evaluate(() => window.hit), undefined, "nothing in a call's words ran");
  await p.click("[data-call=c0] .next-step");
  await p.waitForSelector(".apps");
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("a call opens the Record's sheet on this taf, its receipt checked in the browser; one KIFF names no taf for stays a row", async () => {
  fresh();
  // The Record's paid invoice as the taf's Activity sends it (no `taf`: the page is the taf's), and a call with no actor.
  const { taf, ...paid } = defaultRecord().find((e) => e.id === "r1");
  assert.equal(taf.name, "Rae");
  const unnamed = { id: "u1", at: paid.at, kind: "done", title: "Read the orders", detail: "Within its Card · done", time: "09:10", call: { read_only: true } };
  fake.state.activity = { "": { groups: [{ id: "d1", title: "Today", entries: [paid, unnamed] }], filters: [], end_words: "Nothing older in this view" } };
  const { ctx, p, problems, from } = await onActivity();
  await p.waitForSelector("[data-call=r1] button.call-open");
  assert.equal(await p.getAttribute("[data-call=r1] button.call-open", "title"), "Shows the receipt");
  assert.equal(await p.locator("[data-call=u1] button").count(), 0, "a call KIFF names no taf for opens nothing");
  assert.match(await p.textContent("[data-call=u1]"), /Read the orders/);
  await p.click("[data-call=r1] button.call-open");
  await p.waitForSelector('#receipt-check[data-check="ok"]');
  assert.equal(await p.evaluate(() => document.activeElement?.id), "receipt-done");
  assert.equal(await p.textContent("#receipt-title"), "Paid invoice 1042 · €150.00");
  const facts = await p.$$eval("#receipt-facts .fact", (x) => x.map((f) => [...f.children].map((c) => c.textContent)));
  assert.deepEqual(facts.map((f) => f[0]), ["Taf", "When", "Outcome", "Decided by"]);
  assert.equal(facts[0][1], "Rae", "its taf is the page's");
  assert.equal(facts[2][1], "Done. €150.00 moved.");
  assert.deepEqual(fake.state.sent.filter((x) => x.route === "kiff/receipt").map((x) => x.trace), ["01KTRACE"]);
  // Escape closes it; focus goes back to the call that opened it.
  await p.keyboard.press("Escape");
  await p.waitForSelector(".record-receipt", { state: "detached" });
  assert.equal(await p.evaluate(() => document.activeElement?.dataset.call), "r1");
  // Report this payment: one click, nothing signed; the Activity is read again, and the sheet stays reported.
  const reads = fake.state.sent.filter((s) => s.route === "activity").length;
  await p.click("[data-call=r1] button.call-open");
  await p.click("#record-report");
  await p.waitForSelector("#record-report-done");
  assert.deepEqual(fake.state.sent.filter((x) => x.route === "record/report").map((x) => [x.trace, x.signed]), [["01KTRACE", false]]);
  await until(() => fake.state.sent.filter((s) => s.route === "activity").length > reads);
  await p.click("#receipt-done");
  await p.click("[data-call=r1] button.call-open");
  await p.waitForSelector("#record-report-done");
  // Open the taf's chat: the sheet closes on this page's Chat tab.
  await p.click("#receipt-open-taf");
  await p.waitForSelector(".record-receipt", { state: "detached" });
  assert.equal(await p.getAttribute("#tab-chat", "aria-selected"), "true");
  assert.deepEqual(signed(from), [], "nothing on the sheet is signed");
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("calls that couldn't be read say so, with Try again; the runs it kept the same", async () => {
  fresh();
  fake.state.activity = null;
  fake.state.kept = null;
  const { ctx, p, problems } = await onActivity();
  await p.waitForSelector("#activity-again");
  assert.match(await p.textContent("#taf-calls"), /Couldn't load from KIFF/);
  await p.waitForSelector("#kept-runs-again");
  fake.state.activity = undefined;
  fake.state.kept = defaultKept();
  await p.click("#activity-again");
  await p.waitForSelector("#taf-calls .call-row");
  await p.click("#kept-runs-again");
  await p.waitForSelector("#taf-kept-runs .work-rows");
  assert.equal(await p.locator("#activity-again, #kept-runs-again").count(), 0);
  assert.deepEqual(real(problems), []);
  await ctx.close();
});
