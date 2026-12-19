// Plan & usage, end to end against the fake: the sidebar's item opens it; the balance, the meter and the phone's line;
// This period and Last period; each half read on its own, one that can't be read saying so with Read it again; who
// bills the plan from KIFF, read signed by the device key; and nothing but reads sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve, defaultCredits } from "../fake/server.mjs";

let browser, fake, balance;
before(async () => {
  fake = await serve(0);
  balance = structuredClone(fake.state.balance);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  fake?.server.close();
});

function fresh() {
  fake.state.sent = [];
  fake.state.balance = structuredClone(balance);
  fake.state.credits = defaultCredits();
  fake.state.creditsFail = undefined;
  fake.state.kiffUsage = { plan: "solo", billing: { source: "apple" }, requests: [] };
  fake.state.meCapabilities = undefined;
}

async function usage() {
  const ctx = await browser.newContext({ locale: "en-GB", timezoneId: "Europe/Paris" });
  const p = await ctx.newPage();
  const problems = [], methods = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("#side-usage");
  p.on("request", (r) => { if (/\/fake\/(cloud|kiff)\//.test(r.url())) methods.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  await p.click("#side-usage");
  await p.waitForSelector("main.usage");
  return { ctx, p, problems, methods };
}

const real = (problems) => problems.filter((x) => !/^Failed to load resource/.test(x));

test("Plan & usage: the balance with its meter and the phone's line, both periods, and who bills it", async () => {
  fresh();
  const { ctx, p, problems, methods } = await usage();
  await p.waitForSelector("#usage-total");
  await p.waitForSelector("#usage-billing");
  assert.equal(await p.getAttribute("#side-usage", "aria-current"), "page");
  assert.equal(await p.textContent("main.usage h1"), "Plan & usage");
  assert.equal(await p.textContent("#usage-words"), "588 credits left");
  assert.equal(await p.getAttribute("#usage-meter", "value"), "41");
  assert.match(await p.textContent("#usage-buy-phone"), /Buy Solo or credits in the tafs app on your phone\.$/);
  assert.equal(await p.getAttribute('#usage-periods [data-period="current"]', "aria-pressed"), "true");
  assert.equal(await p.textContent("#usage-total"), "412 credits used this period");
  assert.deepEqual(await p.$$eval(".usage-taf", (r) => r.map((x) => x.textContent)), ["Rae · 400 credits · 50 runsAt this pace, about 640 this month", "Removed tafs · 12 credits"]);
  assert.equal(await p.textContent("#usage-coach"), "Coach, past what's included · 30 credits");
  assert.deepEqual(await p.$$eval("#usage-not-counted p", (r) => r.map((x) => x.textContent)), ["19 runs weren't counted", "Coach, included · 16 runs", "Failed runs · 3 runs"]);
  assert.equal(await p.textContent("#usage-note"), "Credits are counted when a run ends.");
  assert.equal(await p.textContent("#usage-billed"), "Billed by Apple");
  assert.equal(await p.getAttribute("#usage-manage", "href"), "https://apps.apple.com/account/subscriptions");

  await p.click('#usage-periods [data-period="previous"]');
  await p.waitForFunction(() => document.querySelector("#usage-total")?.textContent === "950 credits used last period");
  assert.equal(await p.$("#usage-coach"), null);
  assert.deepEqual(fake.state.sent.filter((x) => x.route === "usage/credits").map((x) => x.period), ["current", "previous"]);
  // Only reads, and nothing to buy here.
  assert.deepEqual(methods.filter((m) => !m.startsWith("GET ")), []);
  assert.equal(await p.$("main.usage a[href*='checkout'], main.usage form"), null);
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("each half alone: credits that can't be read say why with Read it again; a member sees no phone line; KIFF moved from Solo", async () => {
  fresh();
  fake.state.creditsFail = 503;
  fake.state.meCapabilities = ["cards.manage"];
  fake.state.balance.balance.state = "waiting";
  fake.state.balance.balance.warning = "Your tafs wait for credits";
  fake.state.kiffUsage = { plan: "team", billing: { source: "stripe", apple_solo_until: "2027-01-12T10:00:00Z" } };
  const { ctx, p, problems } = await usage();
  await p.waitForSelector("#usage-credits-unread");
  assert.equal(await p.textContent("#usage-credits-unread p"), "Credits couldn't be read. Credits are being counted. Try again in a minute.");
  assert.equal(await p.textContent("#usage-words"), "588 credits left", "the balance still drawn");
  assert.equal(await p.getAttribute("#usage-balance", "class"), "panel usage-balance bad");
  assert.equal(await p.getAttribute("#usage-warning", "class"), "no");
  assert.equal(await p.$("#usage-buy-phone"), null, "a member doesn't buy");
  await p.waitForSelector("#usage-solo-renews");
  assert.equal(await p.textContent("#usage-billed"), "Billed by KIFF");
  assert.match(await p.textContent("#usage-solo-renews"), /renews on January 12, 2027 unless/);
  assert.equal(await p.$("#usage-manage"), null);
  fake.state.creditsFail = undefined;
  await p.click("#usage-credits-again");
  await p.waitForSelector("#usage-total");
  assert.deepEqual(real(problems).filter((x) => !/503/.test(x)), []);
  await ctx.close();
});
