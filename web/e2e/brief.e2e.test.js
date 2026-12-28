// Your brief as the iPad's, end to end against the fake: drawn when tafs cloud serves one, Needs you when it doesn't; an
// answer opens where it lives, Later puts a decision off, the label chips narrow it. Nothing is signed from here.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "../fake/server.mjs";

let browser, fake;
before(async () => { fake = await serve(0); browser = await chromium.launch(); });
after(async () => { await browser?.close(); fake?.server.close(); });

const BRIEF = () => ({
  at: "2026-11-01T07:00:00.000Z", next_at: "2026-11-01T17:00:00.000Z",
  decisions: [
    { id: "d-hold", question: "Refund €640 to the customer?", answers: [{ words: "Approve", answer: "approve", recommended: true }, { words: "Refuse", answer: "refuse", decline: true }],
      why: "The order arrived damaged.", meanwhile: "nothing is sent.", deadline_words: "by Fri 12:00", urgent: false, later: { words: "Later" }, ref: { kind: "hold", id: "h1", taf: "taf-aaaa0000000000000000" },
      moves: { read: true, text: "€640.00" } },
    { id: "d-sign", question: "Outlook needs you to sign in again", answers: [{ words: "Sign in again", answer: "open" }], meanwhile: "", urgent: true, ref: { kind: "connection", id: "Outlook", taf: "" } },
  ],
  done: [{ cases: [{ name: "Nord Atelier, call booked", words: "confirmed Thursday · closed", state: "closed" }] }],
  rest: { count: 3, words: "3 things wait that need nothing from you now" },
  credits: { words: "Today: 38 credits." },
  labels: [{ id: "lab-1", name: "Refunds", count: 1, waiting: 1 }],
  words: { title: "Your brief", when: "Morning brief · 08:00 · next at 18:00", all: "All" },
});

async function signIn() {
  const ctx = await browser.newContext({ locale: "en-US", timezoneId: "Europe/Paris" });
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
  return { ctx, p, problems };
}

test("the sidebar's first screen is Your brief when tafs cloud serves one, as the iPad's", async () => {
  fake.state.sent = [];
  fake.state.brief = BRIEF();
  const { ctx, p, problems } = await signIn();
  try {
    await p.click("#side-needsYou");
    await p.waitForSelector("main.brief");
    assert.equal(await p.textContent("main.brief h1"), "Your brief");
    // The sidebar's row takes the brief's own word, as the iPad's.
    assert.equal(await p.textContent("#side-needsYou .title"), "Your brief");
    assert.match(await p.textContent(".brief-when"), /Morning brief · 08:00/);
    assert.deepEqual(await p.$$eval(".brief-chip", (els) => els.map((e) => e.textContent)), ["All", "Refunds1"]);
    const hold = '[data-decision="d-hold"]';
    assert.match(await p.textContent(`${hold} .brief-deadline`), /by Fri 12:00/);
    assert.equal(await p.textContent(`${hold} .brief-moves`), "Amount: €640.00");
    assert.match(await p.textContent(`${hold} .brief-recommends`), /Coach recommends: Approve\s*The order arrived damaged\./);
    assert.equal(await p.locator('[data-decision="d-sign"] .brief-urgent').count(), 1);
    assert.equal(await p.locator('[data-decision="d-sign"] [data-later]').count(), 0);
    assert.match(await p.textContent("#brief-done"), /Nord Atelier, call booked/);
    assert.equal(await p.textContent(".brief-credits"), "Today: 38 credits.");
    // Later moves it off, once tafs cloud has.
    await p.click(`${hold} [data-later]`);
    await p.waitForFunction(() => !document.querySelector('[data-decision="d-hold"]'));
    assert.deepEqual(fake.state.sent.filter((s) => s.route === "later").map((s) => s.id), ["d-hold"]);
    // A label narrows it, read again with ?label=.
    await p.click('.brief-chip[data-label="lab-1"]');
    await p.waitForFunction(() => document.querySelector('.brief-chip[data-label="lab-1"]')?.getAttribute("aria-pressed") === "true");
    assert.ok(fake.state.sent.some((s) => s.route === "brief" && s.label === "lab-1"));
    assert.deepEqual(problems, []);
  } finally {
    await ctx.close();
    fake.state.brief = undefined;
  }
});

test("an answer opens where it lives (a sign-in, Connect apps) and the rest opens Needs you; no brief is Needs you", async () => {
  fake.state.brief = BRIEF();
  const { ctx, p } = await signIn();
  try {
    await p.click("#side-needsYou");
    await p.waitForSelector('[data-decision="d-sign"]');
    await p.click('[data-decision="d-sign"] [data-answer="open"]');
    await p.waitForSelector("main.connect-apps, #connect-apps, main.apps");
    await p.click("#side-needsYou");
    await p.waitForSelector("#brief-rest");
    await p.click("#brief-rest");
    await p.waitForFunction(() => !document.querySelector("main.brief"));
    fake.state.brief = undefined;
    await p.click("#side-needsYou");
    await p.waitForFunction(() => !document.querySelector("main.brief") && document.querySelector("main"));
    assert.equal(await p.locator("main.brief").count(), 0);
  } finally {
    await ctx.close();
    fake.state.brief = undefined;
  }
});

test("the next move's Start is offered only to somebody who may use Coach, and opens Coach with the move written in", async () => {
  const access = fake.state.access;
  fake.state.brief = { ...BRIEF(), next_move: { words: "Draft a follow-up to Nord Atelier?", start: "Start", dismiss: "Dismiss" } };
  try {
    // Nobody gave this person Coach: the move is there, with Dismiss alone, so no button does nothing.
    let { ctx, p, problems } = await signIn();
    await p.click("#side-needsYou");
    await p.waitForSelector("#brief-next");
    assert.equal(await p.locator("#brief-next-start").count(), 0);
    assert.equal(await p.textContent("#brief-next-dismiss"), "Dismiss");
    assert.deepEqual(problems, []);
    await ctx.close();
    // Somebody who may: Start opens a new Coach chat with the move in the box, theirs to change or send.
    fake.state.access = { agents: { ...access?.agents, setup: { use: true, oversee: false, manage: false } } };
    ({ ctx, p, problems } = await signIn());
    try {
      await p.click("#side-needsYou");
      await p.click("#brief-next-start");
      await p.waitForSelector("#message");
      assert.equal(await p.inputValue("#message"), "Draft a follow-up to Nord Atelier?");
      assert.equal(await p.isEnabled("#send"), true);
      assert.deepEqual(problems, []);
    } finally {
      await ctx.close();
    }
  } finally {
    fake.state.access = access;
    fake.state.brief = undefined;
  }
});

test("a session that ends while the brief is read brings the welcome, with nothing of Needs you behind it", async () => {
  fake.state.briefEnded = true;
  const { ctx, p, problems } = await signIn();
  try {
    await p.click("#side-needsYou");
    await p.waitForSelector("#consent");
    // A moment for anything late to draw, then the welcome stands alone.
    await p.waitForTimeout(500);
    assert.equal(await p.locator(".needs-you-screen, main.brief, h1.display.s34, [role=alert]").count(), 0);
    assert.equal(await p.locator("#consent").count(), 1);
    assert.deepEqual(problems, []);
  } finally {
    await ctx.close();
    fake.state.briefEnded = undefined;
  }
});
