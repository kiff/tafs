// A taf's open trial as the iPad's, end to end against the fake: its bar over its own chat ("Trying version 2", not live),
// tafs cloud's guide until its first message, a message to the trial and not to the live taf, where Go back and Install
// are answered (both are signed, so neither is offered here), and the live chat again once the trial ends.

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

const TRIAL = { id: "tr_1", n: 2, draft: "dr_1", session: "s_trial", started: "2026-12-18T09:00:00Z", used: "2026-12-18T10:00:00Z",
  label: "Trial", title: "Trying version 2", changed: "Answers refunds in French", try: "Ask it for a refund in French", ends: "2026-12-25T10:00:00Z", idle_days: 7 };

async function onRae() {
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
  const from = fake.state.calls.length;
  await p.click("tr[data-taf]");
  await p.waitForSelector(".taf-name");
  return { ctx, p, problems, from };
}

const signed = (from) => fake.state.calls.slice(from).filter((c) => c.includes("/fake/kiff/") && !c.startsWith("GET"));
const real = (problems) => problems.filter((x) => !/^Failed to load resource: the server responded with a status of 409/.test(x));

test("an open trial: its bar over its own chat, the guide, a message to the trial, and where Go back and Install are answered", async () => {
  fake.state.sent = [];
  fake.state.trial = TRIAL;
  fake.state.trialMessages = [];
  const { ctx, p, problems, from } = await onRae();
  await p.waitForSelector("#taf-trial");
  assert.equal(await p.textContent("#taf-trial .trial-head"), "Trying version 2not live");
  assert.equal(await p.textContent("#trial-where"), "This device can't approve. Approve on another device signed in to your account.");
  assert.equal(await p.locator("#taf-trial button").count(), 0, "neither Go back nor Install: both are signed");
  assert.deepEqual(await p.locator("#trial-guide p").allTextContents(), [
    "What's new: Answers refunds in French",
    "Try it with: Ask it for a refund in French",
    "Rae keeps working as it is. What this version does is real, under its own Card. The trial ends Dec 25, 2026 if you don't use it. Install makes it the live version; Go back ends the trial.",
  ]);
  // Its chat is the trial's own: none of the live chat's messages.
  assert.equal(await p.locator(".messages .msg").count(), 0);
  assert.equal(await p.locator(".card-column .wallet-card").count(), 1, "its Card beside it");
  await p.fill("#message", "A refund in French, please");
  await p.click("#send");
  await p.waitForSelector(".messages .msg.theirs");
  assert.deepEqual(fake.state.sent.filter((s) => s.route === "trial/messages").map((s) => s.body), [{ text: "A refund in French, please" }]);
  assert.deepEqual(await p.locator(".messages .msg").allTextContents(), ["A refund in French, please", "Version 2 here: done."]);
  assert.equal(await p.locator("#trial-guide").count(), 0, "the guide only before its first message");
  // Ended elsewhere: the live chat comes back.
  fake.state.trial = null;
  await p.fill("#message", "Still there?");
  await p.click("#send");
  await p.waitForSelector("#taf-trial", { state: "detached" });
  assert.equal(fake.state.sent.filter((s) => s.route === "trial/messages").length, 1, "no message to an ended trial");
  assert.deepEqual(signed(from), [], "nothing signed");
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("no open trial: the taf's own chat, and no bar", async () => {
  fake.state.trial = null;
  const { ctx, p, problems } = await onRae();
  await p.waitForSelector(".messages .msg");
  assert.equal(await p.locator("#taf-trial").count(), 0);
  assert.deepEqual(problems, []);
  await ctx.close();
});
