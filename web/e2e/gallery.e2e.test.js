// + New and Explore jobs, end to end against the fake, as the iPad's `RecipeGallerySheet`: + New opens every job with
// "Say it in your own words" first; Explore and See all jobs open the same jobs to browse, titled "Explore jobs"; a job
// opens its sheet, whose one button puts its words in a new conversation's box in Coach, nothing sent; a strip job opens
// its sheet over the page; Close and Escape go back where they came from.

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

// Coach is KIFF's `use` on the Setup agent, as every app reads it.
const RAE = { use: true, oversee: true, manage: true };
async function signedIn(setup = { use: true, oversee: false, manage: false }) {
  fake.state.access = { agents: { rae: RAE, setup } };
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
  await p.waitForSelector("#side-explore");
  p.on("request", (r) => { if (r.method() !== "GET" && /\/fake\//.test(r.url())) sent.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  return { ctx, p, problems, sent };
}

test("+ New: every job, Say it in your own words first; a job's sheet hands its words to Coach's box, nothing sent", async () => {
  const { ctx, p, problems, sent } = await signedIn();
  await p.click("#side-new");
  await p.waitForSelector(".gallery-sheet");
  assert.equal(await p.textContent("#gallery-title"), "New taf");
  assert.equal(await p.evaluate(() => document.activeElement.id), "gallery-close");
  assert.match(await p.textContent("#gallery-own-words"), /Say it in your own words\s*Tell Coach the job/);
  assert.match(await p.textContent(".gallery-sheet"), /All jobs/);
  assert.equal(await p.locator(".gallery-sheet [data-recipe]").count(), 5);
  // A chip keeps one category's jobs.
  const chip = p.locator(".gallery-sheet [data-category]").first();
  await chip.click();
  assert.equal(await chip.getAttribute("aria-pressed"), "true");
  assert.ok(await p.locator(".gallery-sheet [data-recipe]").count() < 5);
  await chip.click();
  await p.click('.gallery-sheet [data-recipe="refunds-within-a-limit"]');
  await p.waitForSelector(".recipe-sheet");
  assert.equal(await p.textContent("#recipe-hand"), "Hand it to Coach");
  // Escape closes the job's sheet, back on its row in the gallery.
  await p.keyboard.press("Escape");
  await p.waitForSelector(".recipe-sheet", { state: "detached" });
  assert.equal(await p.evaluate(() => document.activeElement.dataset.recipe), "refunds-within-a-limit");
  await p.click('.gallery-sheet [data-recipe="refunds-within-a-limit"]');
  await p.click("#recipe-hand");
  await p.waitForSelector("#message");
  assert.equal(await p.inputValue("#message"), "Handle refund requests.");
  assert.equal(await p.locator(".gallery-sheet, .recipe-sheet").count(), 0);
  assert.deepEqual(sent, [], "nothing sent for the person");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("Say it in your own words opens Coach with an empty box; Close goes back to + New", async () => {
  const { ctx, p, problems } = await signedIn();
  await p.click("#side-new");
  await p.click("#gallery-close");
  await p.waitForSelector(".gallery-sheet", { state: "detached" });
  assert.equal(await p.evaluate(() => document.activeElement.id), "side-new");
  await p.click("#side-new");
  await p.click("#gallery-own-words");
  await p.waitForSelector("#message");
  assert.equal(await p.inputValue("#message"), "");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("Explore jobs and See all jobs: the jobs to browse, no own-words row; a strip job's sheet over the page", async () => {
  const { ctx, p, problems } = await signedIn();
  await p.click("#side-explore");
  await p.waitForSelector(".gallery-sheet");
  assert.equal(await p.textContent("#gallery-title"), "Explore jobs");
  assert.equal(await p.locator("#gallery-own-words").count(), 0);
  await p.keyboard.press("Escape");
  await p.waitForSelector(".gallery-sheet", { state: "detached" });
  assert.equal(await p.evaluate(() => document.activeElement.id), "side-explore");
  await p.click("#side-see-all");
  assert.equal(await p.textContent("#gallery-title"), "Explore jobs");
  await p.click("#gallery-close");
  await p.click('[data-side-recipe="chase-overdue-invoices"]');
  await p.waitForSelector(".recipe-sheet");
  assert.equal(await p.locator(".gallery-sheet").count(), 0, "the strip opens the job alone");
  await p.click("#recipe-close");
  await p.waitForSelector(".recipe-sheet", { state: "detached" });
  assert.equal(await p.evaluate(() => document.activeElement.dataset.sideRecipe), "chase-overdue-invoices");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("someone who may not use Coach browses: no own-words row and no button on a job", async () => {
  try {
    const { ctx, p, problems } = await signedIn({ use: false, oversee: false, manage: false });
    await p.click("#side-new");
    await p.waitForSelector(".gallery-sheet");
    assert.equal(await p.locator("#gallery-own-words").count(), 0);
    await p.click('.gallery-sheet [data-recipe="refunds-within-a-limit"]');
    await p.waitForSelector(".recipe-sheet");
    assert.equal(await p.locator("#recipe-hand").count(), 0);
    assert.deepEqual(problems, []);
    await ctx.close();
  } finally { fake.state.access = { agents: { rae: RAE } }; }
});
