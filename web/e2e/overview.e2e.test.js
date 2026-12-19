// The Overview as the iPad's, end to end against the fake: NEEDS YOU's rows opening Needs you, the four columns (who uses
// a taf for whoever manages it, Now, the Card's line from KIFF's numbers, Last result from its runs and report), the
// labels' chips filtering the table, and a taf whose runs can't be read saying so.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { serve, defaultHolds } from "../fake/server.mjs";

let browser, fake;
before(async () => {
  fake = await serve(0);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  fake?.server.close();
});

const homeFixture = async () => JSON.parse(await readFile(new URL("../../contracts/home.json", import.meta.url), "utf8")).answer;

async function signedIn(edit) {
  const ctx = await browser.newContext({ locale: "en-US" });
  const p = await ctx.newPage();
  const problems = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  if (edit) {
    const answer = edit(await homeFixture());
    await p.route("**/fake/cloud/v1/home", (r) => (r.request().method() === "GET" ? r.fulfill({ json: answer }) : r.continue()));
  }
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  return { ctx, p, problems };
}

const rae = "tr[data-taf=taf-aaaa0000000000000000]";

test("a taf's row: who uses it, Now, the Card's line and its Last result; the row opens its page", async () => {
  fake.state.holds = [];
  const { ctx, p, problems } = await signedIn();
  await p.waitForFunction((s) => document.querySelector(`${s} .last-result`)?.textContent.startsWith("Evidence"), rae);
  const cells = await p.locator(`${rae} td`).allTextContents();
  assert.match(cells[0], /^RRae/);
  assert.equal(await p.textContent(`${rae} .used-by`), "Support, ana@example.com · 2\u00a0people");
  assert.equal(cells[2], "€800 left today of €1,000");
  assert.equal(cells[3], "Evidence went on the disputes; one waits for you.");
  assert.deepEqual(await p.locator("thead th").allTextContents(), ["TAF", "NOW", "CARD", "LAST RESULT"]);
  await p.click(rae);
  await p.waitForSelector("#message");
  assert.deepEqual(problems, []);
  await ctx.close();
  fake.state.holds = defaultHolds();
});

test("NEEDS YOU: a row per held call, then tafs cloud's words for the rest; each opens Needs you", async () => {
  fake.state.holds = defaultHolds();
  const { ctx, p } = await signedIn((a) => ({ ...a, needs_you: { count: 3, words: "3 need you." } }));
  await p.waitForSelector("[data-needs-hold=exc_refund_1]");
  assert.match(await p.textContent("[data-needs-hold=exc_refund_1]"), /^Rae · Refund a paymentanswer by /);
  assert.equal(await p.textContent("#needs-rest"), "3 need you.›");
  await p.click("#needs-rest");
  await p.waitForSelector("section[data-hold=exc_refund_1]");
  assert.equal(await p.getAttribute("#side-needsYou", "aria-current"), "page");
  await ctx.close();
});

test("the labels' chips: All, two, +N; a chip filters the table and, pressed again, goes back to All", async () => {
  fake.state.holds = [];
  const { ctx, p } = await signedIn((a) => ({
    ...a,
    tafs: [{ ...a.tafs[0], labels: ["money", "ops", "eu"] }, { ...a.tafs[0], id: "taf-bo", name: "Bo", kiff_agent: "bo", labels: ["ops"] }],
    labels: [{ id: "money", name: "Money", count: 1, waiting: 1 }, { id: "ops", name: "Ops", count: 2 }, { id: "eu", name: "EU", count: 1 }],
  }));
  assert.deepEqual(await p.locator(".chips button").allTextContents(), ["All", "Money1", "Ops2", "+1"]);
  assert.equal(await p.locator("[data-label=money] .dot").count(), 1, "one of its tafs waits");
  assert.deepEqual(await p.locator(`${rae} .tag`).allTextContents(), ["Money", "Ops", "+1"]);
  await p.click("[data-label=money]");
  assert.deepEqual(await p.locator("tr[data-taf]").evaluateAll((r) => r.map((x) => x.dataset.taf)), ["taf-aaaa0000000000000000"]);
  assert.equal(await p.getAttribute("[data-label=money]", "aria-pressed"), "true");
  assert.equal(await p.evaluate(() => document.activeElement?.dataset.label), "money", "focus stays on the chip");
  await p.click("[data-label=money]");
  assert.equal(await p.locator("tr[data-taf]").count(), 2);
  assert.equal(await p.getAttribute("#label-all", "aria-pressed"), "true");
  await p.click("#label-more");
  assert.deepEqual(await p.locator(".chips button").allTextContents(), ["All", "Money1", "Ops2", "EU1"]);
  await ctx.close();
  fake.state.holds = defaultHolds();
});

test("runs that can't be read say so; a taf the person doesn't manage has no who-uses line", async () => {
  fake.state.runs = null;
  fake.state.access = { agents: { rae: { use: true, oversee: true, manage: false } } };
  const { ctx, p } = await signedIn();
  await p.waitForFunction((s) => document.querySelector(`${s} .last-result`)?.textContent.startsWith("Its runs"), rae);
  assert.equal(await p.textContent(`${rae} .last-result`), "Its runs couldn't be loaded. tafs cloud answered 500");
  assert.equal(await p.locator(`${rae} .used-by`).count(), 0);
  await ctx.close();
  fake.state.runs = "taf-runs.json";
  fake.state.access = { agents: { rae: { use: true, oversee: true, manage: true } } };
});
