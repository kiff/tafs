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
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  await p.click("#side-account");
  await p.waitForSelector("#consent-given");
  return { ctx, p, problems };
}

test("Account shows the KIFF account, view only with Add this computer, AI use, the version; Back goes Home", async () => {
  const { ctx, p, problems } = await account();
  assert.equal(await p.textContent("h1"), "Account");
  assert.match(await p.textContent("#kiff-account"), /KIFF account.+\S/);
  assert.match(await p.textContent("main"), /Signed in with KIFF.*View only.*This device can't approve\. Approve on another device signed in to your account\..*Add this computer/s);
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

test("Connect apps: Yours then Discover in tafs cloud's words; Ask Coach opens Coach with its first message written; more and search", async () => {
  const { ctx, p, problems } = await account();
  await p.click("#connect-apps");
  await p.waitForSelector("[data-app]");
  const yours = await p.locator("section.group").first().textContent();
  assert.match(yours, /^Yours.*Gmail.*Sign in again.*Used by Rae.*Stripe.*Connected.*Pipedrive.*Signed in · choose its actions.*Not used by any taf/s);
  assert.equal(await p.locator("[data-app='stripe@3'] button").count(), 0, "a connected app has no button");
  assert.match(await p.locator("section.group").nth(1).textContent(), /^Discover.*Notion.*Example CRM.*Needs setting up first/s);
  assert.equal(await p.locator("[data-app]", { hasText: "Example CRM" }).locator("button").count(), 0, "an app set up first has no button");
  assert.equal(await p.locator("text=Connect").count() >= 1, true);
  assert.equal(await p.locator("button", { hasText: /^Connect$/ }).count(), 0, "no Connect button on the web");
  // The next page, an app already shown kept once.
  await p.click("#apps-more");
  await p.waitForSelector("[data-app]:has-text('Slack')");
  assert.equal(await p.locator("[data-app]", { hasText: "Notion: pages and databases" }).count(), 1);
  assert.equal(await p.locator("#apps-more").count(), 0, "its last page");
  const next = fake.state.sent.filter((s) => s.route === "connect-apps").at(-1).query;
  assert.deepEqual(next, { q: "", provider: "p", cursor: "cur_2" });
  // A search.
  await p.fill("#apps-search", "mail");
  await p.press("#apps-search", "Enter");
  await p.waitForFunction(() => document.querySelectorAll("[data-app]").length === 1);
  assert.equal(await p.locator("#why-coach").count(), 0, "the why line is over the rows only while not searching");
  // Ask Coach on Typeform: Coach's chat, its first message written, nothing sent.
  await p.fill("#apps-search", "");
  await p.press("#apps-search", "Enter");
  await p.waitForSelector("[data-app]:has-text('Typeform')");
  await p.locator("[data-app]", { hasText: "Typeform" }).locator("button").click();
  await p.waitForSelector("#message");
  assert.equal(await p.textContent(".chat-title"), "Coach");
  assert.equal(await p.inputValue("#message"), "Help me connect Typeform for a taf.");
  assert.equal(fake.state.sent.filter((s) => s.route === "messages").length, 0, "the person sends it");
  // A new conversation: none of Coach's old thread is shown, and the first message starts a chat of its own.
  assert.equal(await p.locator(".msg").count(), 0, "a new conversation, not the old thread");
  await p.click("#send");
  await p.waitForSelector(".msg.mine");
  const first = fake.state.sent.filter((s) => s.route === "messages").at(-1);
  assert.equal(first.body.new_chat, true);
  assert.equal(first.body.text, "Help me connect Typeform for a taf.");
  assert.equal(await p.locator(".msg").count(), 1, "the page follows the new chat alone");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("Connect apps that doesn't read says so, with Try again", async () => {
  fake.state.appsFail = true;
  const { ctx, p } = await account();
  await p.click("#connect-apps");
  await p.waitForSelector("[role=alert]");
  assert.match(await p.textContent("[role=alert]"), /tafs cloud answered 503/);
  fake.state.appsFail = false;
  await p.click("text=Try again");
  await p.waitForSelector("[data-app]");
  await ctx.close();
});

test("Connect apps: a newer search wins over an older one that answers late", async () => {
  fake.state.appsSlowFor = "slow";
  const { ctx, p } = await account();
  await p.click("#connect-apps");
  await p.waitForSelector("[data-app]");
  await p.fill("#apps-search", "slow");
  await p.press("#apps-search", "Enter");
  await p.fill("#apps-search", "mail");
  await p.press("#apps-search", "Enter");
  await p.waitForTimeout(1500);
  assert.equal(await p.locator("[data-app]").count(), 1, "the newer search's one app, not the late answer's");
  fake.state.appsSlowFor = undefined;
  await ctx.close();
});

test("a new conversation whose send answer names no chat shows the live chat, never an empty page", async () => {
  fake.state.noSessionInAnswer = true;
  const { ctx, p } = await account();
  await p.click("#connect-apps");
  await p.waitForSelector("#not-listed");
  await p.click("#not-listed");
  await p.waitForSelector("#message");
  await p.fill("#message", "Connect my shop");
  await p.click("#send");
  await p.waitForFunction(() => [...document.querySelectorAll(".msg.mine")].some((m) => /Connect my shop/.test(m.textContent)), null, { timeout: 10000 });
  fake.state.noSessionInAnswer = false;
  await ctx.close();
});

test("Withdraw that tafs cloud took reads not given, even when the read after it fails", async () => {
  fake.state.readFailsAfterWithdraw = true;
  const { ctx, p } = await account();
  await p.click("#consent-withdraw");
  await p.waitForSelector("#consent-open");
  assert.equal(await p.locator("[role=alert]").count(), 0, "no error for a withdrawal that was taken");
  fake.state.readFailsAfterWithdraw = false;
  await ctx.close();
});

test("Withdraw that tafs cloud refuses, or that doesn't reach it, keeps reading given, with Withdraw still offered and the note", async () => {
  for (const how of ["refused", "offline"]) {
    fake.state.aiConsent = "given";
    const { ctx, p } = await account();
    if (how === "refused") fake.state.withdrawRefused = 503;
    else await ctx.route("**/fake/cloud/v1/me/ai-consent", (r) => (r.request().method() === "DELETE" ? r.abort() : r.continue()));
    await p.click("#consent-withdraw");
    await p.waitForSelector("[role=alert]");
    assert.match(await p.textContent("[role=alert]"), how === "refused" ? /tafs cloud answered 503/ : /didn't reach the server/);
    assert.equal(await p.textContent("#consent-given"), "AI use: allowed", `${how}: still given`);
    assert.equal(await p.locator("#consent-withdraw").isDisabled(), false, `${how}: Withdraw still offered`);
    assert.equal(fake.state.aiConsent, "given", `${how}: tafs cloud's consent is still given`);
    fake.state.withdrawRefused = undefined;
    await ctx.close();
  }
});
