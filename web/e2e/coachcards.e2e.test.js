// Coach's cards in its chat, end to end against the fake (docs/web.md, "Coach's cards"): each card where tafs cloud placed
// it, drawn as the Mac draws it: an approval, a sign-in and a drive say to approve on another device, a questions card is
// answered here as on the Mac, and a hand-over opens the taf once the account lists it.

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

const at = (s) => `2026-12-19T10:00:${String(s).padStart(2, "0")}.000Z`;
const card = (s, component, answer) => ({ type: "card", card: { at: at(s), session: "s1", run: "r1", key: "s1#" + component.id, component, ...(answer ? { answer } : {}) } });

function coachChat() {
  const messages = [
    { id: "m0", at: at(0), from: "owner", kind: "message", text: "Set up refunds", session: "s1" },
    { id: "m9", at: at(30), from: "taf", kind: "message", text: "Here is where it stands.", session: "s1" },
  ];
  const items = [
    { type: "message", message: messages[0] },
    card(2, { type: "steps", id: "plan", steps: [{ label: "Connect Stripe", status: "done" }, { label: "Agree the Card", status: "active" }, { label: "Try it", status: "pending" }] }),
    card(4, { type: "notice", id: "n1", tone: "warning", title: "Heads up", text: "Refunds over €50 ask you." }),
    card(6, { type: "approval", id: "old", grant: "g1", title: "Connect Stripe", waits: "owner" }, { state: "answered", words: "Approved", answer: "approved" }),
    card(8, { type: "approval", id: "card", grant: "g1", draft: "drf_1", title: "Refunds' Card", text: "Approve the Card for Refunds.", waits: "owner" }),
    card(10, { type: "sign_in", id: "si", service: "Shippo", waits: "owner" }),
    card(12, { type: "questions", id: "q", title: "Refunds' limits", questions: [{ id: "a", text: "Most for one refund?", options: [] }], waits: "owner" }),
    card(14, { type: "drive", id: "dr", text: "Open the Stripe app", waits: "owner" }),
    card(16, { type: "hologram", id: "new" }),
    card(18, { type: "result", id: "done", text: "Rae is ready.", taf: { agent: "rae", name: "Rae" }, waits: "service" }, { state: "answered", words: "" }),
    { type: "message", message: messages[1] },
  ];
  return { messages, components: items.filter((i) => i.type === "card").map((i) => i.card), items, working: null };
}

async function coachOpen(chat = coachChat()) {
  const ctx = await browser.newContext({ locale: "en-GB", timezoneId: "Europe/Paris" });
  const p = await ctx.newPage();
  const problems = [], sent = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  fake.state.chats.set("coach-1", chat);
  fake.state.drafts = { drf_1: { id: "drf_1", agent_id: "rae", status: "draft", version: "1", label: "Rae", cards: [{ lines: ["Refund up to €50 a call", "Ask you past €200 a day"] }] } };
  p.on("request", (r) => { if (r.method() !== "GET" && /\/fake\//.test(r.url())) sent.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  // What the fake heard, from this chat's opening on.
  fake.state.sent.length = 0;
  await p.click("#side-coach");
  await p.waitForSelector(".coach-card.notice");
  return { ctx, p, problems, sent };
}

test("every card where it came, drawn by its kind, with nothing to approve here", async () => {
  const { ctx, p, problems, sent } = await coachOpen();
  const order = await p.$$eval(".messages > li", (lis) => lis.map((li) => li.dataset.key ?? li.dataset.message));
  assert.deepEqual(order, ["m0", "s1#plan", "s1#n1", "s1#old", "s1#card", "s1#si", "s1#q", "s1#dr", "s1#new", "s1#done", "m9"]);
  const text = (key) => p.textContent(`[data-key="${key}"]`);
  assert.match(await text("s1#plan"), /Plan · 1 of 3.*Agree the Card/);
  assert.match(await text("s1#n1"), /Heads up.*Refunds over €50 ask you\./);
  assert.equal(await text("s1#old"), "Approved · Coach asked for more below", "a request a newer one replaced is history");
  assert.match(await text("s1#card"), /Needs you · approve.*Refunds' Card.*This device can't approve/);
  assert.match(await text("s1#si"), /Needs you · sign in.*Sign in at Shippo.*This device can't approve/);
  assert.match(await text("s1#q"), /Refunds' limits.*0 of 1 answered.*1\. Most for one refund\?.*Something else….*Send answers.*Chat about this/);
  assert.match(await text("s1#dr"), /Needs you · let Coach drive.*Open the Stripe app.*Approve on your phone instead/);
  assert.match(await text("s1#new"), /This needs a newer tafs/);
  assert.match(await text("s1#done"), /Set up · Rae.*Rae is ready\./);
  assert.equal(await p.locator(".coach-card button.approve:not([id^='see-taf'])").count(), 0, "no Approve on any card");
  assert.equal(await p.locator(".chat > .needs-you").count(), 0, "each card says itself where it waits");
  await p.waitForTimeout(300);
  assert.deepEqual(sent, [], "drawing the cards sends nothing");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("the plan opens to every step and folds again; See it on Rae opens Rae's page", async () => {
  const { ctx, p, problems } = await coachOpen();
  // Narrower than Taking shape needs, so the plan is in the chat.
  await p.setViewportSize({ width: 760, height: 900 });
  await p.click(".plan-head");
  assert.equal(await p.locator(".messages .plan-steps .step").count(), 3);
  assert.equal(await p.getAttribute(".plan-head", "aria-expanded"), "true");
  assert.equal(await p.locator(".messages .plan-steps .step.active").count(), 1);
  assert.equal(await p.evaluate(() => document.activeElement?.classList.contains("plan-head")), true, "focus stays on the plan");
  await p.click(".plan-head");
  assert.equal(await p.locator(".messages .plan-steps").count(), 0);
  await p.click("#see-taf-s1\\#done");
  await p.waitForSelector(".taf-name");
  assert.equal(await p.textContent(".taf-name"), "Rae");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("Taking shape shows beside a wide Coach, its plan the panel's; narrower, it's gone and the plan is in the chat", async () => {
  const { ctx, p, problems } = await coachOpen();
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.waitForSelector(".shape-panel", { state: "visible" });
  assert.match(await p.textContent(".shape-panel"), /Taking shape.*Rae.*Plan · 1 of 3/);
  assert.deepEqual(await p.$$eval(".shape-panel .step", (s) => s.map((x) => x.className)), ["step done", "step needs_you", "step to_do"]);
  assert.match(await p.textContent(".shape-panel .step.needs_you"), /Agree the Card.*Needs you/);
  assert.equal(await p.isVisible('[data-key="s1#plan"]'), false, "the plan is the panel's");
  await p.setViewportSize({ width: 760, height: 900 });
  await p.waitForSelector(".shape-panel", { state: "hidden" });
  assert.equal(await p.isVisible('[data-key="s1#plan"]'), true);
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("Taking shape's Card is KIFF's draft, read once with the session, dashed until it's confirmed", async () => {
  const { ctx, p, problems, sent } = await coachOpen();
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.waitForSelector(".shape-card");
  assert.match(await p.textContent(".shape-card"), /Card · draft · by KIFF.*Rae's Card.*Refund up to €50 a call.*Ask you past €200 a day.*A draft until you approve it/);
  assert.equal(await p.locator(".shape-card-face.confirmed").count(), 0);
  await p.waitForTimeout(500);
  assert.equal(fake.state.sent.filter((s) => s.route === "kiff/draft").length, 1, "read once while its card stays as it is");
  assert.deepEqual(sent, [], "only reads");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("Taking shape's Tools are planque's grants the cards name, read signed by this browser alone; a connected one says so on its approval", async () => {
  fake.state.planqueGrants = [
    { id: "g1", status: "connected", vendor: "Stripe", status_words: "Connected", request: { server: "https://mcp.stripe.com", tools: [{ tool: "refunds.create", name: "stripe_refund" }, { tool: "charges.read", name: "stripe_read_charge" }] } },
    { id: "g9", status: "connected", vendor: "Gmail", request: { server: "x", tools: [{ tool: "send" }] } },
  ];
  try {
    const { ctx, p, problems, sent } = await coachOpen();
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.waitForSelector(".shape-tools");
    assert.deepEqual(await p.$$eval(".shape-tool", (t) => t.map((x) => x.dataset.grant)), ["g1"], "only the connections the cards name");
    assert.match(await p.textContent(".shape-tools"), /Tools.*Stripe.*Connected.*stripe_refund, stripe_read_charge.*No taf sees your sign-ins\./);
    assert.match(await p.textContent('[data-key="s1#card"]'), /Needs you · approve.*Refunds' Card.*Stripe is connected.*This device can't approve/);
    assert.doesNotMatch(await p.textContent('[data-key="s1#card"]'), /Approve the Card for Refunds\./, "the request's words aren't shown as if it still waited");
    await p.waitForTimeout(500);
    const reads = fake.state.sent.filter((s) => s.route === "planque/grants");
    assert.equal(reads.length, 1, "read once: every connection named is connected");
    assert.deepEqual(reads[0], { route: "planque/grants", zone: "Europe/Paris", authorization: null, cookie: null }, "no session token or cookie goes to planque");
    assert.deepEqual(sent, [], "only reads");
    assert.deepEqual(problems, []);
    await ctx.close();
  } finally {
    fake.state.planqueGrants = [];
  }
});

test("planque refusing the read leaves the cards as they read without it, and it isn't asked again while they stay", async () => {
  fake.state.planqueGrantsFail = 403;
  try {
    const { ctx, p, problems } = await coachOpen();
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.waitForSelector(".shape-panel", { state: "visible" });
    await p.waitForTimeout(4500);
    assert.equal(fake.state.sent.filter((s) => s.route === "planque/grants").length, 1);
    assert.equal(await p.locator(".shape-tools").count(), 0);
    assert.match(await p.textContent('[data-key="s1#card"]'), /Approve the Card for Refunds\./);
    assert.deepEqual(problems.filter((x) => !/403/.test(x)), []);
    await ctx.close();
  } finally {
    fake.state.planqueGrantsFail = undefined;
  }
});

/** Coach's chat with one questions card of two questions, a choice and a multi one, waiting. */
function questionsChat() {
  const chat = coachChat();
  const q = chat.components.find((c) => c.component.id === "q");
  q.component = { type: "questions", id: "q", title: "Refunds' limits", text: "Two things first.", waits: "owner", questions: [
    { id: "mode", text: "Test or live?", options: [{ value: "test", label: "Test mode", description: "Nothing real moves" }, { value: "live", label: "Live" }] },
    { id: "days", text: "Which days?", multi: true, note: "Pick any.", options: [{ value: "mon", label: "Mon" }, { value: "tue", label: "Tue" }] },
  ] };
  return chat;
}

test("a questions card is answered here: a choice, Something else in the person's words, then Send answers once each has one", async () => {
  const { ctx, p, problems } = await coachOpen(questionsChat());
  const q = '[data-key="s1#q"]';
  const send = p.locator("#q-send-s1\\#q");
  assert.match(await p.textContent(q), /Two things first\..*Refunds' limits.*0 of 2 answered.*1\. Test or live\?.*Test mode.*Nothing real moves.*2\. Which days\?.*Pick any\./);
  assert.equal(await send.isDisabled(), true, "nothing answered yet");
  await p.click("#q-s1\\#q-mode-o0");
  assert.equal(await p.getAttribute("#q-s1\\#q-mode-o0", "aria-pressed"), "true");
  assert.match(await p.textContent(q), /1 of 2 answered/);
  await p.click("#q-s1\\#q-days-o1");
  await p.click("#q-s1\\#q-days-o0");
  assert.match(await p.textContent(q), /2 of 2 answered/);
  // Something else takes the picks away, and the person writes there next.
  await p.click("#q-s1\\#q-days-own");
  assert.equal(await p.evaluate(() => document.activeElement?.id), "q-s1#q-days-words");
  assert.equal(await p.getAttribute("#q-s1\\#q-days-words", "aria-label"), "Your own answer to: Which days?");
  assert.equal(await p.getAttribute("#q-s1\\#q-days-o0", "aria-pressed"), "false");
  assert.equal(await send.isDisabled(), true, "an own answer with no words is none");
  assert.match(await p.textContent(q), /1 of 2 answered/);
  await p.keyboard.type("Weekends only");
  assert.equal(await send.isDisabled(), false, "words typed are an answer at once");
  assert.match(await p.textContent(q), /2 of 2 answered/);
  assert.equal(await p.evaluate(() => document.activeElement?.id), "q-s1#q-days-words", "typing redraws nothing");
  // A pick elsewhere redraws the card: what was typed stays.
  await p.click("#q-s1\\#q-mode-o1");
  assert.equal(await p.inputValue("#q-s1\\#q-days-words"), "Weekends only");
  assert.equal(await send.isDisabled(), false);
  fake.state.sent.length = 0;
  await send.click();
  await p.waitForSelector(`${q} .card-outcome`);
  const answered = fake.state.sent.filter((s) => s.route === "components");
  assert.deepEqual(answered.map((s) => s.body), [{ answer: { mode: { value: "live" }, days: { own: "Weekends only" } }, session: "s1" }]);
  assert.equal(await p.textContent(q), "Your answers · live · Weekends only", "tafs cloud's words for the answer (the fake's are its values)");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("an answer that doesn't reach Setup says so and keeps the picks; Chat about this puts the card away and back", async () => {
  fake.state.answerFail = 500;
  try {
    const { ctx, p, problems } = await coachOpen(questionsChat());
    const q = '[data-key="s1#q"]';
    await p.click("#q-s1\\#q-mode-o0");
    await p.click("#q-s1\\#q-days-o0");
    await p.click("#q-send-s1\\#q");
    await p.waitForSelector(`${q} [role="alert"]`);
    assert.equal(await p.textContent(`${q} [role="alert"]`), "Your answer didn't reach Coach. Tap it again.");
    assert.equal(await p.getAttribute("#q-s1\\#q-mode-o0", "aria-pressed"), "true", "the picks stay");
    assert.equal(await p.isDisabled("#q-send-s1\\#q"), false, "and Send answers works again");
    await p.click("#q-chat-s1\\#q");
    assert.match(await p.textContent(q), /You're talking these questions through with Coach\. Show them again/);
    assert.equal(await p.evaluate(() => document.activeElement?.id), "message", "the person writes in the chat next");
    await p.click("#q-again-s1\\#q");
    assert.equal(await p.getAttribute("#q-s1\\#q-mode-o0", "aria-pressed"), "true", "shown again as it was");
    assert.deepEqual(problems.filter((x) => !/500/.test(x)), []);
    await ctx.close();
  } finally {
    fake.state.answerFail = undefined;
  }
});

test("an answer refused for want of the AI-data consent opens its screen; Allow sends the answer as it was refused", async () => {
  try {
    const { ctx, p, problems } = await coachOpen(questionsChat());
    fake.state.aiConsent = "not_yet";
    await p.click("#q-s1\\#q-mode-o0");
    await p.click("#q-s1\\#q-days-o0");
    fake.state.sent.length = 0;
    await p.click("#q-send-s1\\#q");
    await p.waitForSelector(".consent-screen");
    // A pick changed behind the screen isn't what Allow sends.
    await p.evaluate(() => document.getElementById("q-s1#q-mode-o1").click());
    await p.click("#consent-allow");
    await p.waitForSelector('[data-key="s1#q"] .card-outcome');
    const answers = fake.state.sent.filter((s) => s.route === "components").map((s) => s.body.answer);
    assert.deepEqual(answers, [{ mode: { value: "test" }, days: { values: ["mon"] } }, { mode: { value: "test" }, days: { values: ["mon"] } }], "refused, then sent again as refused");
    assert.equal(fake.state.sent.filter((s) => s.route === "ai-consent").length, 1);
    assert.deepEqual(problems.filter((x) => !/403/.test(x)), []);
    await ctx.close();
  } finally {
    fake.state.aiConsent = "given";
  }
});
