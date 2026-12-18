// Milestone 2 end to end: a taf's chat and Coach's, against the local fake. A Home row opens its taf's chat; its question
// is answered with a choice; a message is sent; Back goes Home; Ask Coach opens Coach's chat, drawn from its contract.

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

async function signedIn() {
  const ctx = await browser.newContext({ locale: "en-US" });
  const p = await ctx.newPage();
  const problems = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.waitForSelector("tr[data-taf]");
  return { ctx, p, problems };
}

test("a Home row opens its taf's chat: its question answered by a choice, a message sent, Back to Home", async () => {
  const { ctx, p, problems } = await signedIn();
  await p.click("tr[data-taf]");
  await p.waitForSelector(".msg.theirs");
  assert.equal(await p.textContent(".chat-title"), "Rae");
  assert.equal(await p.textContent(".msg.theirs strong"), "2 refunds", "the taf's Markdown is drawn");
  await p.click("text=The largest");
  await p.waitForFunction(() => !document.querySelector(".question"));
  const answer = fake.state.sent.find((s) => s.route === "components");
  assert.deepEqual(answer.body, { answer: "largest", session: "s1" });
  await p.fill("#message", "Thanks, go ahead");
  await p.click("#send");
  await p.waitForSelector(".msg.mine");
  const sent = fake.state.sent.find((s) => s.route === "messages");
  assert.equal(sent.body.text, "Thanks, go ahead");
  assert.match(sent.body.client_message_id, /^web_/);
  await p.click("#back");
  await p.waitForSelector("tr[data-taf]");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("Ask Coach opens Coach's chat, drawn as its contract writes it, and sends to it", async () => {
  const { ctx, p } = await signedIn();
  await p.click("#ask-coach");
  await p.waitForSelector(".msg.theirs");
  assert.equal(await p.textContent(".chat-title"), "Coach");
  assert.match(await p.textContent(".messages"), /Set up refunds for my shop/);
  await p.fill("#message", "Connect Stripe");
  await p.click("#send");
  await p.waitForFunction(() => [...document.querySelectorAll(".msg.mine")].some((m) => m.textContent.includes("Connect Stripe")));
  assert.equal(fake.state.sent.at(-1).id, "coach-1");
  await ctx.close();
});

test("a message refused for want of the AI-data consent opens tafs cloud's screen; Allow sends the version read, then the message", async () => {
  const { ctx, p } = await signedIn();
  fake.state.aiConsent = "not";
  await p.click("#ask-coach");
  await p.waitForSelector(".msg.theirs");
  await p.fill("#message", "Hello Coach");
  await p.click("#send");
  await p.waitForSelector(".consent-screen");
  assert.equal(await p.textContent("#consent-title"), "Your data and the AI");
  const before = fake.state.sent.filter((s) => s.route === "messages").length;
  // Return on the screen answers nothing: consent is always a deliberate click.
  await p.keyboard.press("Enter");
  assert.equal(fake.state.aiConsent, "not");
  await p.click("#consent-allow");
  await p.waitForFunction(() => [...document.querySelectorAll(".msg.mine")].some((m) => m.textContent.includes("Hello Coach")));
  assert.deepEqual(fake.state.sent.find((s) => s.route === "ai-consent").body, { version: "5" });
  assert.ok(fake.state.sent.filter((s) => s.route === "messages").length > before);
  await ctx.close();
});

test("Not now allows nothing and sends nothing more", async () => {
  const { ctx, p } = await signedIn();
  fake.state.aiConsent = "not";
  await p.click("#ask-coach");
  await p.waitForSelector(".msg.theirs");
  await p.fill("#message", "Not yet");
  await p.click("#send");
  await p.waitForSelector(".consent-screen");
  await p.click("#consent-not-now");
  await p.waitForFunction(() => !document.querySelector(".consent-screen"));
  assert.equal(fake.state.aiConsent, "not");
  assert.ok(!fake.state.sent.some((s) => s.route === "messages" && s.body.text === "Not yet" && fake.state.chats.get("coach-1").messages.some((m) => m.text === "Not yet")));
  fake.state.aiConsent = "given";
  await ctx.close();
});
