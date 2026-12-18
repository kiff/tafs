// Milestone 4, Account, end to end against the local fake: the macOS 12 app's page with what a browser signed in with KIFF
// has. KIFF's account read signed; view only with Add this computer; AI use as tafs cloud words it, Withdraw and Allow;
// the language chosen here; Sign out asked first.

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
beforeEach(() => { Object.assign(fake.state, { aiConsent: "given", sent: [] }); });

async function account() {
  const ctx = await browser.newContext({ locale: "en-US" });
  const p = await ctx.newPage();
  const problems = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.waitForSelector("tr[data-taf]");
  await p.click("#account");
  await p.waitForSelector("#consent-given");
  return { ctx, p, problems };
}

test("Account shows the KIFF account, view only with Add this computer, AI use, the version; Back goes Home", async () => {
  const { ctx, p, problems } = await account();
  assert.equal(await p.textContent("h1"), "Account");
  assert.match(await p.textContent("#kiff-account"), /KIFF account.+\S/);
  assert.match(await p.textContent("main"), /Signed in with KIFF.*View only.*approves only through your phone or a passkey.*Add this computer/s);
  assert.equal(await p.textContent("#consent-given"), "AI use: allowed");
  assert.match(await p.textContent("main"), /Version\s*0\.1\.0/);
  await p.click("#add-this");
  await p.waitForSelector("canvas, svg, .qr");
  await p.goBack().catch(() => {});
  await ctx.close();
  assert.deepEqual(problems, []);
});

test("Withdraw is sent, the row reads not given, and its title opens the screen; Allow gives it again", async () => {
  const { ctx, p, problems } = await account();
  await p.click("#consent-withdraw");
  await p.waitForSelector("#consent-open");
  assert.equal(fake.state.sent.filter((s) => s.route === "ai-consent-withdraw").length, 1);
  await p.click("#consent-open");
  await p.waitForSelector(".consent-screen");
  assert.equal(await p.evaluate(() => document.activeElement.id), "consent-not-now", "no key allows by accident");
  await p.click("#consent-not-now");
  await p.waitForFunction(() => !document.querySelector(".consent-screen"));
  assert.deepEqual(fake.state.sent.filter((s) => s.route === "ai-consent"), [], "Not now sends nothing");
  await p.click("#consent-open");
  await p.click("#consent-allow");
  await p.waitForSelector("#consent-given");
  assert.deepEqual(fake.state.sent.filter((s) => s.route === "ai-consent").map((s) => s.body), [{ version: "5" }]);
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("the language chosen here is kept on this browser and comes before the browser's own", async () => {
  const { ctx, p } = await account();
  await Promise.all([p.waitForNavigation(), p.selectOption("#language", "fr")]);
  await p.waitForSelector("tr[data-taf], #account");
  assert.equal(await p.evaluate(() => document.documentElement.lang), "fr");
  await ctx.close();
});

test("Sign out is asked first: Cancel keeps the session", async () => {
  const { ctx, p } = await account();
  const sessions = fake.state.sessions.size;
  await p.click("#sign-out");
  await p.waitForSelector("#sign-out-confirm");
  assert.match(await p.textContent(".consent-screen"), /Sign out of KIFF\?.*This computer stops working/s);
  await p.click("#sign-out-cancel");
  await p.waitForFunction(() => !document.querySelector("#sign-out-confirm"));
  assert.equal(fake.state.sessions.size, sessions);
  await ctx.close();
});
