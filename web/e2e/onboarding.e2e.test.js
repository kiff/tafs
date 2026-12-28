// How tafs works, end to end against the fake (docs/web.md, "How tafs works"): the four cards after the first sign-in on
// this browser, once, before the first Home; and the page that opens them again, from the first Home and from Account,
// with KIFF's and tafs's privacy and terms pages. Nothing is sent.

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

async function signedIn(ctx) {
  const p = await ctx.newPage();
  const problems = [], sent = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  p.on("request", (r) => { if (r.method() !== "GET" && /\/fake\/(cloud|planque)\//.test(r.url())) sent.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  return { p, problems, sent };
}

test("the cards follow the first sign-in here: Next and the arrow keys go through them, Get started opens Home; once on this browser", async () => {
  const ctx = await browser.newContext({ locale: "en-GB" });
  const { p, problems, sent } = await signedIn(ctx);
  await p.waitForSelector("#onboarding-next");
  assert.equal(await p.textContent("#ob-title"), "Your tafs work for you");
  assert.equal(await p.evaluate(() => document.activeElement?.id), "onboarding-next");
  assert.match(await p.textContent(".ob-art"), /Support replies.*Late parcels.*Lead follow-up/);
  assert.equal(await p.getAttribute(".ob-art", "aria-hidden"), "true", "a picture, not something to read twice");
  await p.click("#onboarding-next");
  assert.equal(await p.textContent("#ob-title"), "Coach sets it up with you");
  assert.match(await p.textContent(".ob-art"), /Set up support replies for my online shop.*Step 3 of 6 · Your rules/);
  await p.keyboard.press("ArrowLeft");
  assert.equal(await p.textContent("#ob-title"), "Your tafs work for you");
  await p.keyboard.press("ArrowLeft");
  assert.equal(await p.textContent("#ob-title"), "Your tafs work for you", "never before the first");
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("ArrowRight");
  assert.equal(await p.textContent("#ob-title"), "A Card is your permission");
  assert.match(await p.textContent(".ob-art"), /Support replies · Zendesk.*28.*Deploys.*Deploy api v2\.14\.1.*Nothing is sent until you approve\./);
  assert.match(await p.textContent(".ob-words"), /Each taf works within a Card you issue/);
  await p.keyboard.press("ArrowRight");
  assert.equal(await p.textContent("#ob-title"), "Credits pay for the work");
  assert.equal(await p.textContent("#onboarding-next"), "Get started");
  await p.keyboard.press("ArrowRight");
  assert.equal(await p.textContent("#ob-title"), "Credits pay for the work", "only its button ends the cards");
  assert.equal(await p.locator(".ob-dots .on").count(), 1);
  await p.click("#onboarding-next");
  await p.waitForSelector("tr[data-taf]");
  // Signed out and in again on this browser: straight to Home.
  await p.click("#side-account");
  await p.click("#sign-out");
  await p.click("#sign-out-confirm");
  await p.waitForSelector("#continue");
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.waitForSelector("tr[data-taf]");
  assert.equal(await p.locator("#onboarding-next").count(), 0);
  assert.deepEqual(sent, [], "the cards send nothing");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("How tafs works from the first Home: each card opens where it's chosen and goes back to the page; the legal pages open apart", async () => {
  fake.state.access = { agents: { setup: { use: true, oversee: false, manage: false } } };
  fake.state.editRecipes = (a) => ({ ...a, home: { ...a.home, shown: false, words: "" } });
  const ctx = await browser.newContext({ locale: "en-GB" });
  try {
    const answer = { ...JSON.parse(await readFile(new URL("../../contracts/home.json", import.meta.url), "utf8")).answer, tafs: [] };
    await ctx.route("**/fake/cloud/v1/home", (r) => r.fulfill({ json: answer }));
    const { p, problems, sent } = await signedIn(ctx);
    await p.click("#onboarding-skip");
    await p.waitForSelector("#first-home-how");
    await p.click("#first-home-how");
    await p.waitForSelector(".how-it-works");
    assert.equal(await p.textContent(".how-it-works h1"), "How tafs works");
    assert.deepEqual(await p.$$eval(".how-it-works button.row", (b) => b.map((x) => x.id)), ["how-tafs", "how-coach", "how-card", "how-credits"]);
    const links = await p.$$eval(".how-it-works a", (a) => a.map((x) => [x.textContent, x.getAttribute("href"), x.target, x.rel]));
    assert.deepEqual(links.map((l) => l[1]), ["https://kiff.dev/privacy", "https://kiff.dev/tafs/privacy", "https://kiff.dev/terms", "https://kiff.dev/tafs/terms"]);
    assert.ok(links.every((l) => l[2] === "_blank" && l[3] === "noopener noreferrer"));
    await p.click("#how-card");
    await p.waitForSelector("#onboarding-next");
    assert.equal(await p.textContent("#ob-title"), "A Card is your permission");
    await p.click("#onboarding-skip");
    await p.waitForSelector(".how-it-works");
    assert.equal(await p.evaluate(() => document.activeElement?.id), "how-card", "focus goes back to the card chosen");
    await p.click("#back");
    await p.waitForSelector("#first-home-how");
    assert.deepEqual(sent, []);
    assert.deepEqual(problems, []);
  } finally {
    await ctx.close();
    fake.state.editRecipes = undefined;
    fake.state.access = { agents: { rae: { use: true, oversee: true, manage: true } } };
  }
});

test("How tafs works from Account, and Back to Account; the cards' Get started goes back to the page", async () => {
  const ctx = await browser.newContext({ locale: "en-GB" });
  const { p, problems } = await signedIn(ctx);
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  await p.click("#side-account");
  await p.click("#how-it-works");
  await p.waitForSelector(".how-it-works");
  await p.click("#how-credits");
  assert.equal(await p.textContent("#onboarding-next"), "Get started");
  await p.click("#onboarding-next");
  await p.waitForSelector(".how-it-works");
  await p.click("#back");
  await p.waitForSelector("#how-it-works");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("the welcome holds a middle column on a wide window, as the iPad's, and Continue isn't the whole window across", async () => {
  const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 800 } });
  try {
    const p = await ctx.newPage();
    await p.goto(`${fake.url}/web/?fake`);
    await p.waitForSelector("#continue");
    const box = await p.locator(".sign-in.welcome").boundingBox();
    assert.ok(box.width <= 560, `the column is ${box.width} wide`);
    assert.ok(Math.abs(box.x - (1280 - box.width - box.x)) <= 2, "it stands in the middle");
    assert.ok((await p.locator("#continue").boundingBox()).width <= 560, "Continue keeps to the column");
  } finally {
    await ctx.close();
  }
});
