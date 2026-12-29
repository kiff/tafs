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
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  await p.click("#side-needsYou");
  await p.waitForSelector("[data-hold=exc_refund_1]");
  const card = p.locator("[data-hold=exc_refund_1]");
  // The iPad's order (book page 3): the taf, KIFF's amount, the action, the taf's own words, then why it's held right above the answers.
  assert.match(await card.textContent(), /Rae.*€640\.00.*Refund a payment.*The taf says.*Order 1042.*Over the €500.*Nothing is sent until you approve/s);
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
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  return { ctx, p };
}

test("add this browser with the phone: a new key's QR, the phone signs, the new session is kept and the old one ended", async () => {
  fake.state.holds = defaultHolds();
  const { ctx, p } = await signedIn();
  const oldToken = [...fake.state.sessions.keys()].pop();
  await p.click("#side-needsYou");
  await p.waitForSelector("#pair");
  const offers = fake.state.offers.size;
  await p.click("#pair");
  await p.waitForSelector("#check-code");
  assert.match(await p.textContent("#check-code"), /^[A-Z2-7]{6}$/);
  assert.match(await p.textContent("h1"), /Add this computer with your phone/);
  // The QR is offered to KIFF once the page claims it; the phone then signs it.
  for (let i = 0; i < 40 && fake.state.offers.size === offers; i++) await p.waitForTimeout(250);
  const signed = await (await fetch(`${fake.url}/fake/phone/approve`)).json();
  assert.ok(signed.offer.pub.length > 40, "the phone signed this browser's new key");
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
  await p.click("#side-needsYou");
  await p.click("#pair");
  await p.waitForSelector("#check-code");
  await p.click("#pair-cancel");
  await p.waitForSelector("#pair");
  assert.ok(fake.state.sessions.has(token));
  await ctx.close();
});

async function pairedOnNeedsYou() {
  const { ctx, p } = await signedIn();
  await p.click("#side-needsYou");
  const offers = fake.state.offers.size;
  await p.click("#pair");
  await p.waitForSelector("#check-code");
  // The phone signs this page's own new code, once KIFF has seen it claimed.
  for (let i = 0; i < 40 && fake.state.offers.size === offers; i++) await p.waitForTimeout(250);
  await fetch(`${fake.url}/fake/phone/approve`);
  await p.waitForSelector("[data-ask=exc_refund_1]", { timeout: 15000 });
  return { ctx, p };
}

test("Approve once asks the phone: the ask names the hold with no body; approved on the phone, the hold goes", async () => {
  fake.state.holds = defaultHolds();
  fake.state.askRefusal = undefined;
  const { ctx, p } = await pairedOnNeedsYou();
  assert.equal(await p.locator("[data-hold=exc_buy_1] [data-ask]").count(), 0, "a purchase is never asked from here");
  await p.click("[data-ask=exc_refund_1]");
  await p.waitForSelector("[data-cancel=exc_refund_1]");
  assert.match(await p.textContent("[data-hold=exc_refund_1] .ask"), /Sent to Ana's iPhone\. Open tafs there to answer it\./);
  const asked = [...fake.state.asks.values()].at(-1);
  assert.equal(asked.hold, "exc_refund_1");
  await fetch(`${fake.url}/fake/phone/answer?status=done`);
  await p.waitForFunction(() => !document.querySelector("[data-hold=exc_refund_1]"), null, { timeout: 10000 });
  await ctx.close();
});

test("declined on the phone offers Ask again; Cancel withdraws the ask; a paused computer names the phone", async () => {
  fake.state.holds = defaultHolds();
  const { ctx, p } = await pairedOnNeedsYou();
  await p.click("[data-ask=exc_refund_1]");
  await p.waitForSelector("[data-cancel=exc_refund_1]");
  await fetch(`${fake.url}/fake/phone/answer?status=declined`);
  await p.waitForFunction(() => /Declined on Ana's iPhone/.test(document.querySelector("[data-hold=exc_refund_1] .ask")?.textContent ?? ""), null, { timeout: 10000 });
  await p.click("[data-ask=exc_refund_1]");
  await p.waitForSelector("[data-cancel=exc_refund_1]");
  await p.click("[data-cancel=exc_refund_1]");
  await p.waitForFunction(() => /Cancelled\. Nothing changed\./.test(document.querySelector("[data-hold=exc_refund_1] .ask")?.textContent ?? ""));
  assert.ok(fake.state.calls.some((c) => c.startsWith("cancelled ")));
  fake.state.holds = defaultHolds();
  fake.state.askRefusal = "asks_paused";
  await p.click("#side-overview");
  await p.click("#side-needsYou");
  await p.waitForSelector("[data-ask=exc_refund_1]");
  await p.click("[data-ask=exc_refund_1]");
  await p.waitForFunction(() => /can't ask Ana's iPhone for now/.test(document.querySelector("[data-hold=exc_refund_1] .ask")?.textContent ?? ""));
  // A paused computer says where on the phone the pause ends, and offers Ask again for once it has: KIFF says paused again
  // if it hasn't, so the button is never a dead end (as the Mac's HeldAsk, `asksAgain` for paused).
  assert.match(await p.locator("[data-hold=exc_refund_1] .ask").textContent(), /open Devices in tafs on your phone/, "says how the pause ends");
  assert.equal(await p.locator("[data-hold=exc_refund_1] [data-ask]").count(), 1, "Ask again while paused");
  fake.state.askRefusal = undefined;
  await ctx.close();
});

test("one ask at a time: while one card's ask waits, the others offer no Approve once; a hold no app asks for offers none", async () => {
  const holds = defaultHolds();
  holds.push({ ...holds[0], id: "exc_refund_2", created_at: "2026-12-18T04:02:00Z" });
  holds.push({ ...holds[0], id: "exc_install_1", action: "version_install", created_at: "2026-12-18T04:03:00Z" });
  fake.state.holds = holds;
  fake.state.askRefusal = undefined;
  const { ctx, p } = await pairedOnNeedsYou();
  await p.waitForSelector("[data-ask=exc_refund_2]");
  assert.equal(await p.locator("[data-hold=exc_install_1] [data-ask]").count(), 0, "an install is never asked from here");
  await p.click("[data-ask=exc_refund_1]");
  await p.waitForSelector("[data-cancel=exc_refund_1]");
  assert.equal(await p.locator("[data-hold=exc_refund_2] [data-ask]").count(), 0, "no second ask while one waits");
  await p.click("[data-cancel=exc_refund_1]");
  await p.waitForSelector("[data-ask=exc_refund_2]");
  await ctx.close();
});

test("a phone on another account never switches this browser: its session is signed out at KIFF, the old one stays", async () => {
  fake.state.holds = defaultHolds();
  fake.state.pairTenant = "01othertenant000000000000";
  const { ctx, p } = await signedIn();
  const before = fake.state.sessions.size;
  await p.click("#side-needsYou");
  const offers = fake.state.offers.size;
  await p.click("#pair");
  await p.waitForSelector("#check-code");
  for (let i = 0; i < 40 && fake.state.offers.size === offers; i++) await p.waitForTimeout(250);
  await fetch(`${fake.url}/fake/phone/approve`);
  await p.waitForSelector("#pair-again", { timeout: 15000 });
  assert.match(await p.textContent("[role=alert]"), /Your phone couldn't add this computer/);
  assert.equal(fake.state.sessions.has(fake.state.claimed.at(-1)), false, "the other account's session is signed out");
  assert.equal(fake.state.sessions.size, before, "the old session stays");
  fake.state.pairTenant = undefined;
  await ctx.close();
});

test("Approve once clicked twice sends one ask", async () => {
  fake.state.holds = defaultHolds();
  fake.state.askRefusal = undefined;
  const { ctx, p } = await pairedOnNeedsYou();
  const asks = fake.state.asks.size;
  await p.dblclick("[data-ask=exc_refund_1]");
  await p.waitForSelector("[data-cancel=exc_refund_1]");
  await p.waitForTimeout(300);
  assert.equal(fake.state.asks.size, asks + 1);
  await p.click("[data-cancel=exc_refund_1]");
  await ctx.close();
});

test("an ask that runs out is never sent again by itself: no answer, Ask again shown, still one ask", async () => {
  fake.state.holds = defaultHolds();
  fake.state.askRefusal = undefined;
  const { ctx, p } = await pairedOnNeedsYou();
  const asks = fake.state.asks.size;
  await p.click("[data-ask=exc_refund_1]");
  await p.waitForSelector("[data-cancel=exc_refund_1]");
  await fetch(`${fake.url}/fake/phone/answer?status=expired`);
  await p.waitForFunction(() => /no answer/i.test(document.querySelector("[data-hold=exc_refund_1] .ask")?.textContent ?? ""), null, { timeout: 10000 });
  assert.equal(await p.locator("[data-hold=exc_refund_1] [data-ask]").count(), 1, "Ask again is offered");
  // Long enough for two of the page's 2-second reads: nothing is sent again.
  await p.waitForTimeout(4500);
  assert.equal(fake.state.asks.size, asks + 1, "one ask, never re-sent by itself");
  await ctx.close();
});

test("Needs you lists Home's parts before the held calls, in the Mac's order, each opening where it's answered", async () => {
  const { PARTS } = await import("../test/needsparts.test.js");
  fake.state.holds = defaultHolds();
  fake.state.homeNeeds = PARTS;
  const { ctx, p } = await signedIn();
  await p.click("#side-needsYou");
  await p.waitForSelector("[data-reply]");
  const order = await p.$$eval("main > section", (els) => els.map((e) => e.dataset.coach ? "coach" : e.dataset.reply ? "reply" : e.dataset.reconnect ? "reconnect" : e.dataset.hold ? "hold" : "other"));
  assert.deepEqual(order.filter((x) => x !== "other").slice(0, 4), ["coach", "reply", "reconnect", "hold"]);
  assert.match(await p.textContent("[data-reply]"), /Rae.*Rae asked you a question\..*Which order first\?/s);
  await p.click("[data-reply] button");
  await p.waitForSelector(".taf-name");
  assert.equal(await p.textContent(".taf-name"), "Rae");
  await p.click("#side-needsYou");
  await p.waitForSelector("[data-reconnect]");
  await p.click("[data-reconnect] button");
  await p.waitForSelector("[data-app]");
  fake.state.homeNeeds = undefined;
  await ctx.close();
});

test("with no held call, Home's parts still show, and never \"Nothing is waiting\"", async () => {
  const { PARTS } = await import("../test/needsparts.test.js");
  fake.state.holds = [];
  fake.state.homeNeeds = { coach_waiting: PARTS.coach_waiting };
  const { ctx, p } = await signedIn();
  await p.click("#side-needsYou");
  await p.waitForSelector("[data-coach]");
  assert.doesNotMatch(await p.textContent("main"), /Nothing is waiting/);
  await p.click("[data-coach] button");
  await p.waitForSelector(".chat-title");
  assert.equal(await p.textContent(".chat-title"), "Coach");
  fake.state.homeNeeds = undefined;
  fake.state.holds = defaultHolds();
  await ctx.close();
});

test("Your step comes first; Done is signed over kiff.handoff.v1 (checked as KIFF does) and the step leaves the list", async () => {
  const { STEP } = await import("../test/needsparts.test.js");
  fake.state.holds = defaultHolds();
  fake.state.handoffs = { hof_1: { version: 1, status: "waiting" }, hof_2: { version: 1, status: "waiting" } };
  fake.state.homeNeeds = { your_steps: [STEP, { ...STEP, handoff: "hof_2" }] };
  fake.state.answeredSteps = [];
  const { ctx, p } = await signedIn();
  await p.click("#side-needsYou");
  await p.waitForSelector("[data-step=hof_1]");
  assert.equal(await p.$eval("main > section", (e) => e.dataset.step), "hof_1", "Your step is first");
  assert.match(await p.textContent("[data-step=hof_1]"), /Rae.*Your step.*Approve the transfer.*Only you may approve/s);
  assert.equal(await p.getAttribute("[data-step=hof_1] a", "href"), "https://bank.example/transfers/42");
  await p.click("[data-done=hof_1]");
  await p.waitForFunction(() => !document.querySelector("[data-step=hof_1]"));
  assert.deepEqual(fake.state.answeredSteps, [{ id: "hof_1", answer: "done" }]);
  await p.click("[data-skip=hof_2]");
  await p.waitForFunction(() => !document.querySelector("[data-step=hof_2]"));
  assert.deepEqual(fake.state.answeredSteps.at(-1), { id: "hof_2", answer: "skipped" });
  fake.state.homeNeeds = undefined;
  await ctx.close();
});

test("Coach's waiting chats: Set aside ends one; Set all aside asks first in tafs cloud's words, No in focus, then ends them all", async () => {
  const { PARTS } = await import("../test/needsparts.test.js");
  const two = [PARTS.coach_waiting[0], { ...PARTS.coach_waiting[0], session: "s10" }, { ...PARTS.coach_waiting[0], session: "s11" }];
  fake.state.holds = [];
  fake.state.homeNeeds = { coach_waiting: two, coach_waiting_clear: { words: { button: "Set all aside", title: "Set all 3 aside?", text: "Their runs end. Nothing is approved.", yes: "Set all aside", no: "Not now" } } };
  fake.state.setAside = [];
  const { ctx, p } = await signedIn();
  await p.click("#side-needsYou");
  await p.waitForSelector("[data-set-aside=s9]");
  await p.click("[data-set-aside=s9]");
  await p.waitForFunction(() => !document.querySelector("[data-coach=s9]"));
  assert.deepEqual(fake.state.setAside, ["s9"]);
  await p.click("#set-all-aside");
  await p.waitForSelector("#set-all-yes");
  assert.equal(await p.evaluate(() => document.activeElement.id), "set-all-no", "No in focus");
  assert.match(await p.textContent(".consent-screen"), /Set all 3 aside\?.*Their runs end\. Nothing is approved\./s);
  await p.click("#set-all-no");
  assert.deepEqual(fake.state.setAside, ["s9"], "No sends nothing");
  // With two left, tafs cloud still sends its clear words in this fake.
  fake.state.homeNeeds.coach_waiting_clear = { words: { button: "Set all aside", title: "Set both aside?", yes: "Set all aside", no: "Not now" } };
  await p.click("#side-overview");
  await p.click("#side-needsYou");
  await p.waitForSelector("#set-all-aside");
  await p.click("#set-all-aside");
  await p.click("#set-all-yes");
  await p.waitForFunction(() => !document.querySelector("[data-coach]"));
  assert.deepEqual(fake.state.setAside, ["s9", "s10", "s11"]);
  assert.match(await p.textContent("main"), /Nothing is waiting\./);
  fake.state.homeNeeds = undefined;
  fake.state.holds = defaultHolds();
  await ctx.close();
});

test("sign-ins on Needs you: Why? in place; Skip this run and Later each answered at tafs cloud, and the item goes", async () => {
  const { readFileSync } = await import("node:fs");
  const signIns = JSON.parse(readFileSync(new URL("../../contracts/home-sign-ins.json", import.meta.url), "utf8")).answer.sign_ins;
  fake.state.holds = [];
  fake.state.homeNeeds = { sign_ins: structuredClone(signIns) };
  fake.state.signInAnswers = [];
  const { ctx, p } = await signedIn();
  await p.click("#side-needsYou");
  await p.waitForSelector("[data-sign-in='grt_cloud/shop.example']");
  assert.match(await p.textContent("[data-sign-in='grt_cloud/shop.example']"), /Sign-in · stopped working.*Rae.*Your sign-in at shop\.example.*won't run with a broken sign-in/s);
  assert.equal(await p.locator("[data-sign-in] .why").count(), 0, "Why? is closed at first");
  assert.equal(await p.locator("[data-why='grt_cloud/shop.example']").count(), 0, "why a site ended a sign-in isn't seen, so there's nothing to press");
  await p.click("[data-why='grt_cloud/portal.example']");
  assert.match(await p.textContent("[data-sign-in='grt_cloud/portal.example'] .why"), /^The site set your saved sign-in to end on /);
  await p.click("[data-sign-in-answer='grt_cloud/shop.example']");
  await p.waitForFunction(() => !document.querySelector("[data-sign-in='grt_cloud/shop.example']"));
  await p.click("[data-sign-in-answer='grt_cloud/portal.example']");
  await p.waitForFunction(() => !document.querySelector("[data-sign-in]"));
  assert.deepEqual(fake.state.signInAnswers, ["skip taf-aaaa0000000000000000", "later portal.example"]);
  fake.state.homeNeeds = undefined;
  fake.state.holds = defaultHolds();
  await ctx.close();
});

test("Your turn and held sends: Open signs at planque and opens its view in its own tab; Not now and OK end them; a view off planque's origin opens nothing", async () => {
  const { TURN, SEND, NOT_SHOWN } = await import("../test/hands.test.js");
  fake.state.holds = [];
  fake.state.homeNeeds = { your_turns: [structuredClone(TURN)], held_sends: [structuredClone(SEND), structuredClone(NOT_SHOWN)] };
  fake.state.planque = [];
  const { ctx, p } = await signedIn();
  await p.click("#side-needsYou");
  await p.waitForSelector("[data-turn=hnd_1]");
  assert.match(await p.textContent("[data-turn=hnd_1]"), /Your turn on portal\.example.*Type the code from your letter.*Open until 18:30/s);
  assert.equal(await p.locator("[data-turn=hnd_3] [data-turn-open]").count(), 0, "one planque couldn't show has its OK only");
  // Open: a new tab, given planque's view, on planque's origin.
  const [tab] = await Promise.all([ctx.waitForEvent("page"), p.click("[data-turn-open=hnd_1]")]);
  await tab.waitForURL(/\/fake\/planque\/view\/hnd_1$/);
  assert.equal(await tab.evaluate(() => window.opener), null, "no opener");
  await tab.close();
  // Not now on the held send, and OK on the one not shown: each signed, and each row goes.
  await p.click("[data-turn-not-now=hnd_2]");
  await p.waitForFunction(() => !document.querySelector("[data-turn=hnd_2]"));
  await p.click("[data-turn-ok=hnd_3]");
  await p.waitForFunction(() => !document.querySelector("[data-turn=hnd_3]"));
  assert.deepEqual(fake.state.planque, ["view hnd_1", "decline hnd_2", "decline hnd_3"]);
  // Plant: planque's answer names another origin, so the tab it made closes and nothing opens.
  fake.state.planqueOffOrigin = true;
  const opened = [];
  ctx.on("page", (pg) => opened.push(pg));
  await p.click("[data-turn-open=hnd_1]");
  await p.waitForSelector("[data-turn=hnd_1] [role=alert]");
  assert.match(await p.textContent("[data-turn=hnd_1] [role=alert]"), /It changed in the meantime/);
  for (const pg of opened) assert.ok(pg.isClosed() || !/evil\.example/.test(pg.url()), "never the other origin");
  fake.state.planqueOffOrigin = false;
  // planque wants the phone: said as a device that can't approve.
  fake.state.planqueWindow = true;
  await p.click("[data-turn-open=hnd_1]");
  await p.waitForFunction(() => /can't approve/.test(document.querySelector("[data-turn=hnd_1] [role=alert]")?.textContent ?? ""));
  fake.state.planqueWindow = false;
  // A hand no longer waiting (410): the row goes on the next read.
  fake.state.homeNeeds.your_turns = [];
  await p.click("[data-turn-open=hnd_1]");
  await p.waitForFunction(() => !document.querySelector("[data-turn=hnd_1]"));
  fake.state.homeNeeds = undefined;
  fake.state.holds = defaultHolds();
  await ctx.close();
});

test("a sign-in's Sign in again opens planque's sign-in view in its own tab, signed by the device key", async () => {
  const { readFileSync } = await import("node:fs");
  const signIns = JSON.parse(readFileSync(new URL("../../contracts/home-sign-ins.json", import.meta.url), "utf8")).answer.sign_ins;
  fake.state.holds = [];
  fake.state.homeNeeds = { sign_ins: structuredClone(signIns) };
  fake.state.planque = [];
  const { ctx, p } = await signedIn();
  await p.click("#side-needsYou");
  await p.waitForSelector("[data-sign-in-open='grt_cloud/shop.example']");
  assert.equal(await p.textContent("[data-sign-in-open='grt_cloud/shop.example']"), "Sign in again");
  const [tab] = await Promise.all([ctx.waitForEvent("page"), p.click("[data-sign-in-open='grt_cloud/shop.example']")]);
  await tab.waitForURL(/\/fake\/planque\/view\/grt_cloud$/);
  await tab.close();
  assert.deepEqual(fake.state.planque, ["sign-in grt_cloud"]);
  // A view off planque's own address opens nothing, and says so in the sign-in's own line.
  fake.state.planqueOffOrigin = true;
  await p.click("[data-sign-in-open='grt_cloud/shop.example']");
  await p.waitForFunction(() => /wasn't on the connection's own address/.test(document.querySelector("[data-sign-in='grt_cloud/shop.example'] [role=alert]")?.textContent ?? ""));
  fake.state.planqueOffOrigin = false;
  fake.state.homeNeeds = undefined;
  fake.state.holds = defaultHolds();
  await ctx.close();
});

test("Coach's start on a browser that asks its phone: Start asks for the first start's batch; the phone signs; Coach's chat follows", async () => {
  fake.state.holds = defaultHolds();
  fake.state.askRefusal = undefined;
  const { ctx, p } = await pairedOnNeedsYou();
  fake.state.noCoach = true;
  await p.click("#side-overview");
  await p.click("#side-coach");
  await p.waitForSelector("#coach-start-ask");
  assert.match(await p.textContent("#coach-start"), /This device can't approve.*Start/s);
  // A start KIFF refuses as not askable says "can't approve" once, not twice.
  fake.state.askRefusal = "not_askable";
  await p.click("#coach-start-ask");
  await p.waitForFunction(() => !document.querySelector("#coach-start-ask")?.disabled);
  assert.equal((await p.textContent("#coach-start")).split("This device can't approve").length - 1, 1);
  fake.state.askRefusal = undefined;
  await p.click("#side-overview");
  await p.click("#side-coach");
  await p.waitForSelector("#coach-start-ask");
  await p.click("#coach-start-ask");
  await p.waitForSelector("#coach-start-cancel");
  assert.match(await p.textContent("#coach-start"), /Sent to Ana's iPhone/);
  const asked = [...fake.state.asks.values()].at(-1);
  const { SETUP_START } = await import("../test/coachstart.test.js");
  assert.deepEqual(JSON.parse(asked.start), SETUP_START.start.requests.find((r) => r.id === "connect").body, "the batch tafs cloud described");
  // Cancel withdraws it; Start asks again. A read already on its way when Cancel is pressed doesn't bring "Sent to" back.
  fake.state.askReadDelay = 1500;
  fake.state.askReadsHeld = 0;
  while (!fake.state.askReadsHeld) await new Promise((r) => setTimeout(r, 50));
  await p.click("#coach-start-cancel");
  await p.waitForFunction(() => document.querySelector("#coach-start-ask")?.textContent === "Start");
  assert.equal([...fake.state.asks.values()].at(-1).status, "cancelled");
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(await p.locator("#coach-start-cancel").count(), 0, "the held read's answer is dropped");
  assert.equal(await p.textContent("#coach-start-ask"), "Start");
  fake.state.askReadDelay = undefined;
  await p.click("#coach-start-ask");
  await p.waitForSelector("#coach-start-cancel");
  // The phone signs the pair: Coach starts, and the chat is read.
  await fetch(`${fake.url}/fake/phone/answer?status=done`);
  await p.waitForSelector("ol.messages", { timeout: 15000 });
  assert.equal(await p.locator("#coach-start").count(), 0);
  fake.state.noCoach = false;
  await ctx.close();
});

test("Coach's start on a view-only browser asks nothing: it says to start Coach on the phone", async () => {
  fake.state.noCoach = true;
  const { ctx, p } = await signedIn();
  await p.click("#side-coach");
  await p.waitForFunction(() => /Start Coach on your phone first/.test(document.querySelector("main")?.textContent ?? ""));
  assert.equal(await p.locator("#coach-start-ask").count(), 0);
  fake.state.noCoach = false;
  await ctx.close();
});
