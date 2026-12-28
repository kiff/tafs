// The AI-data consent's what's new, end to end against the local fake: a person whose yes is at an earlier version sees
// what's new over Home, above the current version's lines, as the other apps show it at launch. Allow answers the current
// version; Not now is kept by tafs cloud (`upgrade-seen`), so a reload doesn't ask again.

import { test, before, after, beforeEach } from "node:test";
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
beforeEach(() => {
  Object.assign(fake.state, { aiConsent: "earlier", upgradeSeenMissing: false, holdUpgradeSeen: false, sent: [] });
});

async function signedIn() {
  const ctx = await browser.newContext({ locale: "en-US" });
  const p = await ctx.newPage();
  const problems = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) problems.push(m.text()); });
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  return { ctx, p, problems };
}

const sent = (route) => fake.state.sent.filter((s) => s.route === route);

test("what's new is shown over Home, above the new lines, with Not now in focus; Not now is kept, and a reload doesn't ask", async () => {
  const { ctx, p, problems } = await signedIn();
  await p.waitForSelector(".consent-screen .whats-new");
  assert.match(await p.textContent(".consent-screen .whats-new"), /^Said more clearly:/);
  const order = await p.$$eval(".consent-screen > *", (els) => els.map((e) => e.className || e.tagName));
  assert.equal(order.indexOf("whats-new"), 1, "what's new comes right under the title, above the lines");
  assert.equal(await p.evaluate(() => document.activeElement.id), "consent-not-now", "no key allows by accident");
  assert.equal(await p.locator("tr[data-taf]").count() > 0, true, "Home is still drawn under it");
  await p.click("#consent-not-now");
  await p.waitForFunction(() => !document.querySelector(".consent-screen"));
  assert.deepEqual(sent("upgrade-seen").map((s) => s.body), [{ version: "5" }]);
  assert.deepEqual(sent("ai-consent"), [], "Not now gives nothing");
  await p.reload();
  await p.waitForSelector("tr[data-taf]");
  await p.waitForTimeout(300);
  assert.equal(await p.locator(".consent-screen").count(), 0, "kept for the person: not asked again");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("Allow answers the current version, and what's new is gone", async () => {
  const { ctx, p, problems } = await signedIn();
  await p.waitForSelector(".consent-screen .whats-new");
  await p.click("#consent-allow");
  await p.waitForFunction(() => !document.querySelector(".consent-screen"));
  assert.deepEqual(sent("ai-consent").map((s) => s.body), [{ version: "5" }]);
  assert.equal(fake.state.aiConsent, "given");
  await p.reload();
  await p.waitForSelector("tr[data-taf]");
  await p.waitForTimeout(300);
  assert.equal(await p.locator(".consent-screen").count(), 0);
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("Not now closes at once, as the iPad's, while tafs cloud's answer is still on its way; nothing is given", async () => {
  fake.state.holdUpgradeSeen = true;
  const { ctx, p } = await signedIn();
  await p.waitForSelector(".consent-screen .whats-new");
  await p.click("#consent-not-now");
  // Closed before tafs cloud has answered: the person is never held on the sheet.
  await p.waitForFunction(() => !document.querySelector(".consent-screen"));
  assert.deepEqual(sent("ai-consent"), [], "Not now never gives consent");
  fake.state.release();
  await p.waitForTimeout(200);
  assert.equal(sent("upgrade-seen").length, 1);
  assert.equal(await p.locator(".consent-screen").count(), 0);
  await ctx.close();
});

test("Not now closes even when tafs cloud can't be reached: no note, no consent, and this page doesn't ask again", async () => {
  const { ctx, p } = await signedIn();
  await p.route("**/v1/me/ai-consent/upgrade-seen", (route) => route.abort("failed"));
  await p.waitForSelector(".consent-screen .whats-new");
  await p.click("#consent-not-now");
  await p.waitForFunction(() => !document.querySelector(".consent-screen"));
  assert.equal(await p.locator("text=/didn.t reach/i").count(), 0, "no 'It didn't reach the server' left behind");
  assert.deepEqual(sent("ai-consent"), [], "Not now never gives consent");
  await p.click("#side-coach");
  await p.waitForSelector(".chat-title");
  await p.click("#side-overview");
  await p.waitForSelector("tr[data-taf]");
  await p.waitForTimeout(300);
  assert.equal(await p.locator(".consent-screen").count(), 0, "not asked again on this page");
  await ctx.close();
});

test("a tafs cloud that doesn't keep Not now yet (404) still closes it for this page; a person with no earlier yes sees nothing", async () => {
  fake.state.upgradeSeenMissing = true;
  const { ctx, p } = await signedIn();
  await p.waitForSelector(".consent-screen .whats-new");
  await p.click("#consent-not-now");
  await p.waitForFunction(() => !document.querySelector(".consent-screen"));
  await p.click("#side-coach");
  await p.waitForSelector(".chat-title");
  await p.click("#side-overview");
  await p.waitForSelector("tr[data-taf]");
  await p.waitForTimeout(300);
  assert.equal(await p.locator(".consent-screen").count(), 0, "answered on this page");
  await ctx.close();
  fake.state.aiConsent = "given";
  const other = await signedIn();
  await other.p.waitForTimeout(300);
  assert.equal(await other.p.locator(".consent-screen").count(), 0);
  await other.ctx.close();
});
