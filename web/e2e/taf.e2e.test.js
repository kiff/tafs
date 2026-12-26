// A taf's page as the iPad's, end to end against the fake: its head and share line for whoever manages it, Chat with its
// Cards beside it, the Card tab (the wallet, what the front Card lets the taf do, how KIFF counts it), tabs by the keyboard,
// and a taf shared with the person, whose page names the account as the Cards' issuer and has no share line.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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

const homeFixture = async () => JSON.parse(await readFile(new URL("../../contracts/home.json", import.meta.url), "utf8")).answer;

async function onRae(edit) {
  const ctx = await browser.newContext({ locale: "en-US" });
  const p = await ctx.newPage();
  const problems = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  if (edit) {
    const answer = edit(await homeFixture());
    await p.route("**/fake/cloud/v1/home", (r) => (r.request().method() === "GET" ? r.fulfill({ json: answer }) : r.continue()));
  }
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  await p.click("tr[data-taf]");
  await p.waitForSelector(".taf-name");
  return { ctx, p, problems };
}

test("a taf's page: its head, who it's shared with, Chat with its Card beside it, Share saying where it's done", async () => {
  const { ctx, p, problems } = await onRae();
  assert.equal(await p.textContent(".taf-name"), "Rae");
  // tafs cloud's state is working but no run is open, and the taf needs the person: no chip, as on the Mac.
  assert.equal(await p.locator("#taf-state").count(), 0);
  assert.equal(await p.locator("#back").count(), 0);
  assert.equal(await p.getAttribute("#tab-chat", "aria-selected"), "true");
  assert.deepEqual(await p.$$eval("[role=tab]", (els) => els.map((e) => e.textContent)), ["Chat", "Activity", "Card", "Setup"]);
  await p.waitForSelector("#message");
  await p.waitForFunction(() => document.querySelector("#taf-shared-with")?.textContent !== "Sharing…");
  assert.equal(await p.textContent("#taf-shared-with"), "Shared with Support and ana@example.com");
  await p.click("#taf-share");
  await p.waitForSelector(".share-line [role=status]");
  assert.match(await p.textContent(".share-line [role=status]"), /approve/i);
  assert.equal(await p.textContent(".card-column .eyebrow"), "Card");
  const face = await p.textContent(".card-column .card-face");
  assert.match(face, /Create refund/);
  assert.match(face, /€800/);
  assert.match(face, /left today of €1,000/);
  assert.match(face, /up to €100 each/);
  assert.match(face, /Issued byYou/);
  assert.match(face, /Until/);
  assert.equal(await p.textContent("#card-all-of"), "All of the Card");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("the Card tab: time zone, the rule with its limits; tabs move with the arrows; what was typed waits for the chat", async () => {
  const { ctx, p, problems } = await onRae();
  await p.waitForSelector("#message");
  await p.fill("#message", "half written");
  await p.click("#card-all-of");
  await p.waitForSelector("#card-rules");
  assert.equal(await p.getAttribute("#tab-card", "aria-selected"), "true");
  assert.equal(await p.evaluate(() => document.activeElement.id), "tab-card");
  assert.match(await p.textContent(".card-tab"), /Times in UTC/);
  const rule = await p.textContent("#card-rules");
  assert.match(rule, /Create refund/);
  assert.match(rule, /Outside: held for you/);
  assert.match(rule, /up to €100 each; more asks you first · €1,000 in total a day, then it asks you · 20 calls a day, then/);
  assert.equal(await p.locator("#card-counted").count(), 0, "KIFF sent no counting");
  await p.keyboard.press("ArrowLeft");
  await p.waitForFunction(() => document.activeElement?.id === "tab-activity");
  await p.keyboard.press("ArrowLeft");
  await p.waitForSelector("#message");
  assert.equal(await p.evaluate(() => document.activeElement.id), "tab-chat");
  assert.equal(await p.inputValue("#message"), "half written");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("two Cards: a click brings one to the front; KIFF's own lines, what's counted, and words drawn as text", async () => {
  const { ctx, p, problems } = await onRae((home) => {
    const card = home.tafs[0].card;
    card.cards.push({
      id: "card_mail", title: "<script>window.hit=1</script>Send mail", live: true, active: false, expires: "2026-12-01T00:00:00Z",
      rules: [], lines: ["May send mail", "<img src=x onerror=window.hit=2>"],
      counted: [{ tool: "mail_send", title: "Send mail", lines: ["Each message counts once"] }],
      calls: { limit: 10, used: 4, window: "week" },
    });
    return home;
  });
  await p.waitForSelector(".card-column .wallet-card");
  assert.equal(await p.textContent(".card-column .eyebrow"), "Cards");
  assert.deepEqual(await p.$$eval(".card-column .wallet-card", (els) => els.map((e) => e.dataset.card)), ["card_mail", "card_rae"]);
  // Only its band shows above the Card in front: the click lands there.
  await p.click(".card-column [data-card=card_mail]", { position: { x: 60, y: 12 } });
  await p.waitForFunction(() => document.querySelector(".card-column .wallet-card:last-child")?.dataset.card === "card_mail");
  assert.equal(await p.getAttribute(".card-column [data-card=card_mail]", "aria-pressed"), "true");
  const face = await p.textContent(".card-column [data-card=card_mail]");
  assert.match(face, /<script>window.hit=1<\/script>Send mail/);
  assert.match(face, /6calls left this week of 10/, "the figure, then its line");
  assert.match(face, /Ended/);
  assert.equal(await p.locator(".card-column [data-card=card_mail] .card-face.faded").count(), 1);
  await p.click("#tab-card");
  await p.waitForSelector("#card-rules");
  assert.equal(await p.textContent("#card-rules"), "May send mail<img src=x onerror=window.hit=2>");
  await p.click("#card-counted");
  await p.waitForSelector("[role=dialog]");
  assert.equal(await p.evaluate(() => document.activeElement.id), "counted-done");
  assert.match(await p.textContent("[role=dialog]"), /How this is counted.*Send mail.*Each message counts once/s);
  await p.keyboard.press("Escape");
  await p.waitForFunction(() => !document.querySelector("[role=dialog]"));
  assert.equal(await p.evaluate(() => document.activeElement.id), "card-counted");
  assert.equal(await p.evaluate(() => window.hit), undefined, "nothing in a Card's words ran");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("a taf shared with the person: no share line, and its Cards issued by the account, by its name", async () => {
  const had = fake.state.access;
  fake.state.access = { agents: { rae: { use: true, oversee: false, manage: false } } };
  try {
    const { ctx, p, problems } = await onRae();
    await p.waitForSelector(".card-column .card-face");
    assert.equal(await p.locator(".share-line").count(), 0);
    assert.match(await p.textContent(".card-column .card-face"), /Issued byFake Shop/);
    assert.deepEqual(problems, []);
    await ctx.close();
  } finally {
    fake.state.access = had;
  }
});

test("a held call in the taf's chat where the taf made it, from Needs you's list; gone once answered; its line alone unread", async () => {
  const { ctx, p, problems } = await onRae();
  await p.waitForSelector(".messages [data-held=exc_refund_1] .held-card");
  // After the taf's message it came after; the call Needs you no longer lists draws nothing.
  assert.deepEqual(await p.$$eval(".messages > li", (els) => els.map((e) => e.dataset.message ?? e.dataset.held)), ["m1", "exc_refund_1"]);
  assert.equal(await p.textContent("[data-held=exc_refund_1]"), "€640.00Refund a paymentOver the €500 a call this Card allowsNeeds you · approve");
  assert.equal(await p.locator("[data-held] button").count(), 0, "answered in Needs you, never here");
  assert.deepEqual(problems, []);
  await ctx.close();
  // KIFF lists no held call: the one the taf made was answered, and its card is gone.
  for (const [answer, drawn] of [[{ json: { exceptions: [] } }, 0], [{ status: 503, json: { error: "unavailable" } }, 1]]) {
    const c = await browser.newContext({ locale: "en-US" });
    const q = await c.newPage();
    await q.route("**/fake/kiff/v1/me/card-exceptions*", (r) => r.fulfill(answer));
    await q.goto(`${fake.url}/web/?fake`);
    await q.check("#consent");
    await q.click("#continue");
    await q.click("#approve");
    await q.click("#lets-go");
    await q.click("#onboarding-skip");
    await q.waitForSelector("tr[data-taf]");
    await q.click("tr[data-taf]");
    await q.waitForSelector(".messages [data-message=m1]");
    assert.equal(await q.locator("[data-held]").count(), drawn * 2, drawn ? "Needs you unread: its line where each call was made" : "none listed: none drawn");
    if (drawn) assert.equal(await q.textContent("[data-held=exc_refund_1]"), "Needs you · approve");
    await c.close();
  }
});
