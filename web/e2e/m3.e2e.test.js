// Milestone 3, Needs you, end to end against the local fake: KIFF's held calls drawn, the clock counting down, Refuse asked
// first then signed with the device key (the fake checks the answer's signature as KIFF does), the list read again.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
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

test("Needs you draws KIFF's holds; Refuse asks first, signs with the device key, and the list is read again", async () => {
  fake.state.holds = defaultHolds();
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
  await p.click("#needs-you");
  await p.waitForSelector("[data-hold=exc_refund_1]");
  const card = p.locator("[data-hold=exc_refund_1]");
  assert.match(await card.textContent(), /Rae.*€640\.00.*Refund a payment.*Over the €500.*The taf says.*Order 1042.*Nothing is sent until you approve/s);
  assert.match(await p.textContent("main"), /1 held call can't be shown here/);
  assert.equal(await p.locator("[data-hold=exc_buy_1] button.refuse").count(), 0, "a purchase isn't refused from here");
  const first = await card.locator(".clock").textContent();
  await p.waitForFunction((f) => document.querySelector("[data-hold=exc_refund_1] .clock").textContent !== f, first);
  // Cancel signs nothing.
  await card.locator("button.refuse").click();
  await p.click("#refuse-cancel");
  assert.deepEqual(fake.state.refused, []);
  await card.locator("button.refuse").click();
  await p.click("#refuse-confirm");
  await p.waitForFunction(() => !document.querySelector("[data-hold=exc_refund_1]"));
  assert.deepEqual(fake.state.refused, ["exc_refund_1"]);
  assert.deepEqual(problems, []);
  await ctx.close();
});

async function signedIn() {
  const ctx = await browser.newContext({ locale: "en-US" });
  const p = await ctx.newPage();
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.waitForSelector("tr[data-taf]");
  return { ctx, p };
}

test("add this browser with the phone: a new key's QR, the phone signs, the new session is kept and the old one ended", async () => {
  fake.state.holds = defaultHolds();
  const { ctx, p } = await signedIn();
  const oldToken = [...fake.state.sessions.keys()].pop();
  await p.click("#needs-you");
  await p.waitForSelector("#pair");
  await p.click("#pair");
  await p.waitForSelector("#check-code");
  assert.match(await p.textContent("#check-code"), /^[A-Z2-7]{6}$/);
  assert.match(await p.textContent("h1"), /Add this computer with your phone/);
  // The QR is offered to KIFF once the page claims it; the phone then signs it.
  await p.waitForFunction(() => true);
  for (let i = 0; i < 20 && !fake.state.offers.size; i++) await p.waitForTimeout(250);
  const signed = await (await fetch(`${fake.url}/fake/phone/approve`)).json();
  assert.equal(JSON.parse(JSON.stringify(signed.offer)).pub.length > 40, true);
  await p.waitForSelector("[data-hold=exc_refund_1]", { timeout: 15000 });
  assert.equal(await p.locator("#pair").count(), 0, "it asks its phone now: no Add");
  assert.ok(!fake.state.sessions.has(oldToken), "the old view-only session is ended at KIFF");
  // The held list was read with a signature the fake checked against the new key.
  assert.ok(fake.state.calls.filter((c) => c === "GET /fake/kiff/v1/me/card-exceptions").length >= 2);
  await ctx.close();
});

test("Cancel on the QR changes nothing: the old key and session stay", async () => {
  const { ctx, p } = await signedIn();
  const token = [...fake.state.sessions.keys()].pop();
  await p.click("#needs-you");
  await p.click("#pair");
  await p.waitForSelector("#check-code");
  await p.click("#pair-cancel");
  await p.waitForSelector("#pair");
  assert.ok(fake.state.sessions.has(token));
  await ctx.close();
});
