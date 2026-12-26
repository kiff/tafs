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
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  return { ctx, p, problems };
}

test("a Home row opens its taf's page on its chat: its question answered by a choice, a message sent, the Overview again", async () => {
  const { ctx, p, problems } = await signedIn();
  await p.click("tr[data-taf]");
  await p.waitForSelector(".msg.theirs");
  assert.equal(await p.textContent(".taf-name"), "Rae");
  assert.equal(await p.locator("#back").count(), 0, "a taf's page has no Back, as on the Mac");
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
  await p.click("#side-overview");
  await p.waitForSelector("tr[data-taf]");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("a message typed while the taf's run works goes into that run (steer), never as a new message", async () => {
  const { ctx, p, problems } = await signedIn();
  const id = await p.getAttribute("tr[data-taf]", "data-taf");
  await p.click("tr[data-taf]");
  await p.waitForSelector(".msg.theirs");
  // tafs cloud's chat as it reads while a run works: the run a message typed now is written to.
  fake.state.chats.get(id).working = { session: "s1", run: "run-working" };
  const before = fake.state.sent.filter((s) => s.route === "messages").length;
  await p.click("#side-overview");
  await p.waitForSelector("tr[data-taf]");
  await p.click("tr[data-taf]");
  await p.waitForSelector(".msg.theirs");
  await p.fill("#message", "Do the oldest first");
  await p.click("#send");
  await p.waitForFunction(() => document.querySelector("#message")?.value === "");
  const steer = fake.state.sent.filter((s) => s.route === "steer");
  assert.equal(steer.length, 1);
  assert.deepEqual({ run: steer[0].body.run, text: steer[0].body.text, hold: steer[0].body.hold }, { run: "run-working", text: "Do the oldest first", hold: true });
  assert.equal(fake.state.sent.filter((s) => s.route === "messages").length, before, "no new message");
  fake.state.chats.get(id).working = null;
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("Ask Coach opens Coach's chat, drawn as its contract writes it, and sends to it", async () => {
  const { ctx, p } = await signedIn();
  await p.click("#side-coach");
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
  await p.click("#side-coach");
  await p.waitForSelector(".msg.theirs");
  await p.fill("#message", "Hello Coach");
  await p.click("#send");
  await p.waitForSelector(".consent-screen");
  assert.equal(await p.textContent("#consent-title"), "Your data and the AI");
  const before = fake.state.sent.filter((s) => s.route === "messages").length;
  // No key answers it: Return, Space, or Tab to Allow and then Space or Return. Consent is always a click.
  assert.equal(await p.evaluate(() => document.activeElement?.id), "consent-not-now", "the screen opens on Not now");
  await p.focus("#consent-allow");
  await p.keyboard.press(" ");
  await p.keyboard.press("Enter");
  await p.waitForTimeout(300);
  assert.equal(fake.state.aiConsent, "not");
  assert.ok(!fake.state.sent.some((s) => s.route === "ai-consent"));
  await p.click("#consent-allow");
  await p.waitForFunction(() => [...document.querySelectorAll(".msg.mine")].some((m) => m.textContent.includes("Hello Coach")));
  assert.deepEqual(fake.state.sent.find((s) => s.route === "ai-consent").body, { version: "5" });
  assert.ok(fake.state.sent.filter((s) => s.route === "messages").length > before);
  await ctx.close();
});

test("Not now allows nothing and sends nothing more", async () => {
  const { ctx, p } = await signedIn();
  fake.state.aiConsent = "not";
  await p.click("#side-coach");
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

test("a half-typed message survives the chat being read again", async () => {
  const { ctx, p } = await signedIn();
  await p.click("tr[data-taf]");
  await p.waitForSelector(".msg.theirs");
  await p.fill("#message", "First words");
  await p.click("#send");
  await p.waitForFunction(() => [...document.querySelectorAll(".msg.mine")].some((m) => m.textContent.includes("First words")));
  assert.equal(await p.inputValue("#message"), "", "a sent message leaves the box");
  await p.click("#message");
  await p.keyboard.type("Half a thou");
  const reads = fake.state.calls.length;
  // Just after a send the chat is read again every 4 seconds.
  await p.waitForTimeout(5000);
  assert.ok(fake.state.calls.length > reads, "the chat was read again");
  assert.equal(await p.inputValue("#message"), "Half a thou");
  assert.equal(await p.evaluate(() => document.activeElement?.id), "message", "the caret stays in the box");
  await ctx.close();
});

test("two quick clicks on Allow send the message once, with the id it had at Send", async () => {
  const { ctx, p } = await signedIn();
  fake.state.aiConsent = "not";
  await p.click("#side-coach");
  await p.waitForSelector(".msg.theirs");
  await p.fill("#message", "Only once");
  await p.click("#send");
  await p.waitForSelector(".consent-screen");
  const refused = fake.state.sent.filter((s) => s.route === "messages" && s.body.text === "Only once");
  const consentsBefore = fake.state.sent.filter((s) => s.route === "ai-consent").length;
  await p.click("#consent-allow", { clickCount: 2, delay: 10 });
  await p.waitForFunction(() => [...document.querySelectorAll(".msg.mine")].some((m) => m.textContent.includes("Only once")));
  await p.waitForTimeout(500);
  const sent = fake.state.sent.filter((s) => s.route === "messages" && s.body.text === "Only once");
  const kept = fake.state.chats.get("coach-1").messages.filter((m) => m.text === "Only once");
  assert.equal(kept.length, 1, "tafs cloud keeps it once");
  assert.equal(fake.state.sent.filter((s) => s.route === "ai-consent").length - consentsBefore, 1, "one consent");
  assert.ok(sent.every((s) => s.body.client_message_id === sent[0].body.client_message_id), "one id, from Send");
  assert.equal(sent.length, refused.length + 1);
  fake.state.aiConsent = "given";
  await ctx.close();
});

test("the keyboard alone can give the consent, once the person Tabs to Allow; a key elsewhere never does", async () => {
  const { ctx, p } = await signedIn();
  fake.state.aiConsent = "not";
  await p.click("#side-coach");
  await p.waitForSelector(".msg.theirs");
  await p.fill("#message", "By keyboard");
  await p.click("#send");
  await p.waitForSelector(".consent-screen");
  assert.equal(await p.evaluate(() => document.activeElement?.id), "consent-not-now");
  await p.keyboard.press("Tab");
  assert.equal(await p.evaluate(() => document.activeElement?.id), "consent-allow");
  await p.keyboard.press("Enter");
  await p.waitForFunction(() => [...document.querySelectorAll(".msg.mine")].some((m) => m.textContent.includes("By keyboard")));
  assert.equal(fake.state.aiConsent, "given");
  fake.state.aiConsent = "given";
  await ctx.close();
});

test("Allow clicked while offline works again once back online", async () => {
  const { ctx, p } = await signedIn();
  fake.state.aiConsent = "not";
  await p.click("#side-coach");
  await p.waitForSelector(".msg.theirs");
  await p.fill("#message", "After the outage");
  await p.click("#send");
  await p.waitForSelector(".consent-screen");
  await p.route("**/fake/cloud/v1/me/ai-consent", (r) => (r.request().method() === "POST" ? r.abort() : r.continue()));
  await p.click("#consent-allow");
  await p.waitForSelector("[role=alert]");
  assert.equal(fake.state.aiConsent, "not");
  await p.unroute("**/fake/cloud/v1/me/ai-consent");
  await p.click("#consent-allow");
  await p.waitForFunction(() => [...document.querySelectorAll(".msg.mine")].some((m) => m.textContent.includes("After the outage")));
  assert.equal(fake.state.aiConsent, "given");
  await ctx.close();
});

test("a re-read while the consent screen is up keeps the person's focus and their Tab", async () => {
  const { ctx, p } = await signedIn();
  fake.state.aiConsent = "not";
  await p.click("#side-coach");
  await p.waitForSelector(".msg.theirs");
  await p.fill("#message", "Kept focus");
  await p.click("#send");
  await p.waitForSelector(".consent-screen");
  await p.keyboard.press("Tab");
  assert.equal(await p.evaluate(() => document.activeElement?.id), "consent-allow");
  const reads = fake.state.calls.length;
  // Just after a send the chat is read again every 4 seconds.
  await p.waitForTimeout(5000);
  assert.ok(fake.state.calls.length > reads, "the chat was read again");
  assert.equal(await p.evaluate(() => document.activeElement?.id), "consent-allow", "focus stays on Allow");
  await p.keyboard.press("Enter");
  await p.waitForFunction(() => [...document.querySelectorAll(".msg.mine")].some((m) => m.textContent.includes("Kept focus")));
  assert.equal(fake.state.aiConsent, "given");
  await ctx.close();
});

test("while Allow is on its way, Not now waits for its answer: one consent, one message", async () => {
  const { ctx, p } = await signedIn();
  const problems = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  fake.state.aiConsent = "not";
  await p.click("#side-coach");
  await p.waitForSelector(".msg.theirs");
  await p.fill("#message", "Slow allow");
  await p.click("#send");
  await p.waitForSelector(".consent-screen");
  const consentsBefore = fake.state.sent.filter((s) => s.route === "ai-consent").length;
  let release;
  const held = new Promise((r) => { release = r; });
  await p.route("**/fake/cloud/v1/me/ai-consent", async (r) => { if (r.request().method() !== "POST") return r.continue(); await held; await r.continue(); });
  await p.click("#consent-allow");
  await p.waitForSelector("#consent-not-now[disabled]");
  assert.equal(await p.getAttribute("#consent-not-now", "aria-disabled"), "true");
  await p.click("#consent-not-now", { force: true });
  await p.keyboard.press("Escape");
  assert.equal(await p.locator(".consent-screen").count(), 1, "Not now and Esc wait while Allow is on its way");
  release();
  await p.waitForFunction(() => [...document.querySelectorAll(".msg.mine")].some((m) => m.textContent.includes("Slow allow")));
  assert.equal(fake.state.sent.filter((s) => s.route === "ai-consent").length - consentsBefore, 1);
  assert.equal(fake.state.chats.get("coach-1").messages.filter((m) => m.text === "Slow allow").length, 1);
  assert.deepEqual(problems, []);
  await p.unroute("**/fake/cloud/v1/me/ai-consent");
  await ctx.close();
});

test("words that changed (409) open a fresh screen: Not now in focus, the earlier Tab forgotten", async () => {
  const { ctx, p } = await signedIn();
  fake.state.aiConsent = "not";
  fake.state.wordsChangeTo = "6";
  await p.click("#side-coach");
  await p.waitForSelector(".msg.theirs");
  await p.fill("#message", "New words");
  await p.click("#send");
  await p.waitForSelector(".consent-screen");
  await p.keyboard.press("Tab");
  await p.keyboard.press("Enter");
  await p.waitForFunction(() => document.querySelector("#consent-title")?.textContent.includes("updated"));
  assert.equal(await p.evaluate(() => document.activeElement?.id), "consent-not-now", "the new screen opens on Not now");
  await p.keyboard.press("Enter");
  await p.waitForFunction(() => !document.querySelector(".consent-screen"));
  assert.equal(fake.state.aiConsent, "not", "Return on the new screen answered Not now, never Allow");
  assert.ok(!fake.state.chats.get("coach-1").messages.some((m) => m.text === "New words"));
  fake.state.wordsChangeTo = undefined;
  fake.state.aiConsent = "given";
  await ctx.close();
});

test("Back while Allow is on its way: nothing is sent from Home", async () => {
  const { ctx, p } = await signedIn();
  fake.state.aiConsent = "not";
  await p.click("#side-coach");
  await p.waitForSelector(".msg.theirs");
  await p.fill("#message", "Left mid-allow");
  await p.click("#send");
  await p.waitForSelector(".consent-screen");
  let release;
  const held = new Promise((r) => { release = r; });
  await p.route("**/fake/cloud/v1/me/ai-consent", async (r) => { if (r.request().method() !== "POST") return r.continue(); await held; await r.continue(); });
  await p.click("#consent-allow");
  // Leaving through the sidebar, under the screen (Coach has no Back, as on the iPad): the screen sits over the page's middle.
  await p.locator("#side-overview").dispatchEvent("click");
  await p.waitForSelector("tr[data-taf]");
  release();
  await p.waitForTimeout(800);
  assert.ok(!fake.state.chats.get("coach-1").messages.some((m) => m.text === "Left mid-allow"), "nothing sent from a page they left");
  assert.equal(await p.locator("tr[data-taf]").count() > 0, true, "Home stays drawn");
  await p.unroute("**/fake/cloud/v1/me/ai-consent");
  fake.state.aiConsent = "given";
  await ctx.close();
});

test("Esc while Allow is on its way does nothing: the screen stays, one consent, one message", async () => {
  const { ctx, p } = await signedIn();
  fake.state.aiConsent = "not";
  await p.click("#side-coach");
  await p.waitForSelector(".msg.theirs");
  await p.fill("#message", "Esc mid-allow");
  await p.click("#send");
  await p.waitForSelector(".consent-screen");
  const consentsBefore = fake.state.sent.filter((s) => s.route === "ai-consent").length;
  let release;
  const held = new Promise((r) => { release = r; });
  await p.route("**/fake/cloud/v1/me/ai-consent", async (r) => { if (r.request().method() !== "POST") return r.continue(); await held; await r.continue(); });
  await p.click("#consent-allow");
  await p.waitForSelector("#consent-not-now[disabled]");
  // Focus inside the screen, so Esc reaches it.
  assert.equal(await p.evaluate(() => document.activeElement?.closest(".consent-screen") !== null), true);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(200);
  assert.equal(await p.locator(".consent-screen").count(), 1, "Esc waits for Allow's answer");
  release();
  await p.waitForFunction(() => [...document.querySelectorAll(".msg.mine")].some((m) => m.textContent.includes("Esc mid-allow")));
  assert.equal(fake.state.sent.filter((s) => s.route === "ai-consent").length - consentsBefore, 1);
  assert.equal(fake.state.chats.get("coach-1").messages.filter((m) => m.text === "Esc mid-allow").length, 1);
  await p.unroute("**/fake/cloud/v1/me/ai-consent");
  await ctx.close();
});

test("the message box: Return sends, Shift-Return adds a line, and it grows to six lines, then scrolls", async () => {
  const { ctx, p } = await signedIn();
  await p.click("#side-coach");
  await p.waitForSelector("#message");
  const one = await p.evaluate(() => document.getElementById("message").offsetHeight);
  await p.click("#message");
  await p.keyboard.type("First line");
  await p.keyboard.press("Shift+Enter");
  await p.keyboard.type("Second line");
  assert.equal(await p.inputValue("#message"), "First line\nSecond line", "Shift-Return adds a line, sends nothing");
  const two = await p.evaluate(() => document.getElementById("message").offsetHeight);
  assert.ok(two > one, "it grows with its lines");
  for (let i = 0; i < 10; i++) { await p.keyboard.press("Shift+Enter"); await p.keyboard.type("more"); }
  const tall = await p.evaluate(() => { const b = document.getElementById("message"); return { h: b.offsetHeight, scrolls: b.scrollHeight > b.clientHeight }; });
  assert.ok(tall.scrolls, "past six lines it scrolls");
  assert.ok(tall.h < one * 6, "it stops growing at six lines");
  const before = fake.state.sent.filter((s) => s.route === "messages").length;
  await p.keyboard.press("Enter");
  await p.waitForFunction((n) => true, before);
  await p.waitForSelector(".msg.mine:last-child, .msg.mine");
  await p.waitForTimeout(300);
  assert.equal(fake.state.sent.filter((s) => s.route === "messages").length, before + 1, "Return sends");
  assert.match(fake.state.sent.filter((s) => s.route === "messages").at(-1).body.text, /^First line\nSecond line/);
  await ctx.close();
});

test("Return that ends an input method's composition never sends", async () => {
  const { ctx, p } = await signedIn();
  await p.click("#side-coach");
  await p.waitForSelector("#message");
  await p.fill("#message", "こんにちは");
  const before = fake.state.sent.filter((s) => s.route === "messages").length;
  await p.evaluate(() => {
    const box = document.getElementById("message");
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true }));
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true }));
  });
  await p.waitForTimeout(400);
  assert.equal(fake.state.sent.filter((s) => s.route === "messages").length, before, "nothing sent while composing");
  assert.equal(await p.inputValue("#message"), "こんにちは");
  await ctx.close();
});
