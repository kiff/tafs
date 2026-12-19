// The Overview with no taf, end to end against the fake: the jobs tafs cloud lists (its line, a first taf, own words, a
// chip per category, each job opening its sheet, whose button puts the job's words in a new conversation's box in Coach),
// the first Home where no job is listed, and the empty line for someone who may not use Coach.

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

const coach = { agents: { setup: { use: true, oversee: false, manage: false } } };
const viewer = { agents: { setup: { use: false, oversee: false, manage: false } } };

async function noTafs() {
  const ctx = await browser.newContext({ locale: "en-US" });
  const p = await ctx.newPage();
  const problems = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  const answer = { ...JSON.parse(await readFile(new URL("../../contracts/home.json", import.meta.url), "utf8")).answer, tafs: [] };
  await p.route("**/fake/cloud/v1/home", (r) => r.fulfill({ json: answer }));
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  return { ctx, p, problems };
}

test("the jobs: tafs cloud's line, a first taf, own words, the chips, a job's sheet handing its words to Coach", async () => {
  fake.state.access = coach;
  const { ctx, p, problems } = await noTafs();
  await p.waitForSelector("#first-taf");
  assert.match(await p.textContent(".first-taf"), /A first taf to try.*Chase overdue invoices.*Set it up with Coach/s);
  assert.match(await p.textContent(".no-taf"), /Pick a job for your first taf\./);
  // tafs cloud's line is the sidebar's too, under Your tafs.
  assert.match(await p.textContent("#sidebar .list"), /YOUR TAFS|Your tafs/i);
  assert.match(await p.textContent("#sidebar .list"), /Pick a job for your first taf\./);
  const chips = await p.locator("[data-category]").count();
  assert.ok(chips > 1);
  const first = await p.getAttribute("[data-category]", "data-category");
  await p.click(`[data-category=${first}]`);
  assert.equal(await p.getAttribute(`[data-category=${first}]`, "aria-pressed"), "true");
  assert.equal(await p.locator(".no-taf > h2.eyebrow").count(), 1, "one category shown");
  await p.click(`[data-category=${first}]`);
  assert.equal(await p.locator(".no-taf > h2.eyebrow").count(), chips);
  // A job's sheet: what it ends, its Card in zones, and the button; Escape closes it and focus goes back to the job.
  await p.click("[data-recipe=refunds-within-a-limit]");
  await p.waitForSelector("[role=dialog][data-sheet=refunds-within-a-limit]");
  assert.equal(await p.textContent("#recipe-title"), "No refund waits overnight.");
  assert.ok(await p.locator("[data-zone=allows]").count());
  assert.equal(await p.textContent("#recipe-hand"), "Hand it to Coach");
  await p.keyboard.press("Escape");
  await p.waitForSelector("[role=dialog]", { state: "detached" });
  assert.equal(await p.evaluate(() => document.activeElement?.dataset.recipe), "refunds-within-a-limit");
  await p.click("[data-recipe=refunds-within-a-limit]");
  await p.click("#recipe-hand");
  await p.waitForSelector("#message");
  const say = (JSON.parse(await readFile(new URL("../../ios/Tafs/Samples/gallery.json", import.meta.url), "utf8"))).recipes.find((r) => r.id === "refunds-within-a-limit").say;
  assert.equal(await p.inputValue("#message"), say, "the job's words in the box, nothing sent");
  assert.equal(await p.getAttribute("#side-coach", "aria-current"), "page");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("someone who may not use Coach: no first taf, no own words, and a sheet with no button", async () => {
  fake.state.access = viewer;
  const { ctx, p } = await noTafs();
  await p.waitForSelector("[data-recipe]");
  assert.equal(await p.locator("#first-taf, #own-words").count(), 0);
  await p.click("[data-recipe=refunds-within-a-limit]");
  await p.waitForSelector("[role=dialog]");
  assert.equal(await p.locator("#recipe-hand").count(), 0);
  await ctx.close();
});

test("no job listed: the first Home for someone who may use Coach; tafs cloud's empty line for anyone else", async () => {
  fake.state.editRecipes = (a) => ({ ...a, home: { ...a.home, shown: false, words: "" } });
  fake.state.access = coach;
  let { ctx, p } = await noTafs();
  await p.waitForSelector("#first-home-coach");
  assert.match(await p.textContent(".no-taf"), /No tafs yet\.Tell Coach what you'd like done/);
  await p.click("#first-home-coach");
  await p.waitForSelector("#message");
  await ctx.close();
  fake.state.editRecipes = (a) => ({ ...a, home: { ...a.home, shown: false, words: "Tafs shared with you will show here." } });
  fake.state.access = viewer;
  ({ ctx, p } = await noTafs());
  await p.waitForFunction(() => document.querySelector(".panel.empty")?.textContent === "Tafs shared with you will show here.");
  await ctx.close();
  fake.state.editRecipes = undefined;
  fake.state.access = { agents: { rae: { use: true, oversee: true, manage: true } } };
});
