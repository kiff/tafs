// A taf's Setup tab as the iPad's in KIFF mode, end to end against the fake: its whole job from the tafs list, then what it
// remembers from its setup, each in tafs cloud's words, read each time the tab opens; a read that fails says why, with Try again.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { serve } from "../fake/server.mjs";

// Home's Rae as tafs cloud's contract has her, under attention (`work.attention`, its line); and the same taf without it.
const RAE = JSON.parse(readFileSync(new URL("../../contracts/home.json", import.meta.url), "utf8")).answer.tafs[0];
const calmRae = () => ({ ...RAE, work: { ...RAE.work, attention: false } });

let browser, fake;
before(async () => {
  fake = await serve(0);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  fake?.server.close();
});

async function onSetup() {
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
  await p.click("tr[data-taf]");
  await p.waitForSelector(".taf-name");
  await p.click("#tab-setup");
  return { ctx, p, problems };
}

test("Setup shows the taf's whole job and what it remembers, as tafs cloud words them", async () => {
  fake.state.sent = [];
  fake.state.tafsList = { tafs: [{ id: "taf-aaaa0000000000000000", name: "Rae", job: "Answer refund requests the same day.\nNever more than €100 each." }], removing: [] };
  fake.state.setups = { "taf-aaaa0000000000000000": { memory: { count: 2, title: "2 notes", latest: "Regulars get a reply the same morning." } } };
  const { ctx, p, problems } = await onSetup();
  try {
    await p.waitForSelector("#setup-job");
    assert.match(await p.textContent("#setup-job"), /The job/);
    assert.match(await p.textContent("#setup-job .job"), /Answer refund requests the same day\.\s*Never more than €100 each\./);
    await p.waitForSelector("#setup-memory");
    assert.match(await p.textContent("#setup-memory"), /What it remembers/);
    assert.equal(await p.textContent("#setup-memory .memory-title"), "2 notes");
    assert.equal(await p.textContent("#setup-memory .memory-latest"), "Regulars get a reply the same morning.");
    assert.deepEqual(fake.state.sent.filter((s) => s.route === "tafs" || s.route === "setup").map((s) => s.route).sort(), ["setup", "tafs"]);
    assert.deepEqual(problems, []);
  } finally {
    await ctx.close();
    fake.state.tafsList = undefined;
    fake.state.setups = undefined;
  }
});

test("a Setup read that fails says why and reads again on Try again", async () => {
  fake.state.tafsList = undefined;
  fake.state.setups = { "taf-aaaa0000000000000000": null };
  const { ctx, p } = await onSetup();
  try {
    await p.waitForSelector("#setup-job");
    await p.waitForSelector("#setup-again");
    assert.doesNotMatch(await p.textContent("main"), /What it remembers/);
    fake.state.setups = undefined;
    await p.click("#setup-again");
    await p.waitForSelector("#setup-memory");
    assert.equal(await p.textContent("#setup-memory .memory-title"), "0 notes");
  } finally {
    await ctx.close();
    fake.state.setups = undefined;
  }
});

test("See all shows every note as the iPad's, read with all=true, each with its Forget", async () => {
  fake.state.sent = [];
  fake.state.setups = { "taf-aaaa0000000000000000": { memory: { count: 2, title: "2 notes", latest: "Customers who write every week get a reply the same morning." } } };
  const { ctx, p, problems } = await onSetup();
  try {
    await p.click("#memory-see-all");
    await p.waitForSelector("#setup-notes .note");
    assert.deepEqual(await p.$$eval("#setup-notes .note-content", (els) => els.map((e) => e.textContent)), [
      "Customers who write every week get a reply the same morning.", "You'd rather I explain a decision in one line than in a paragraph."]);
    assert.match(await p.textContent("#setup-notes .note-meta"), /^customers · regulars · /);
    assert.match(await p.textContent("#setup-notes"), /Every run and chat starts with these\./);
    assert.equal(await p.locator("#setup-notes button.forget").count(), 2);
    assert.deepEqual(fake.state.sent.filter((s) => s.route === "memory").map((s) => s.query.all), ["true"]);
    assert.deepEqual(problems, []);
  } finally {
    await ctx.close();
    fake.state.setups = undefined;
  }
});

test("Starts when shows what starts it as the iPad's, read only, and Back returns to Setup", async () => {
  fake.state.sent = [];
  fake.state.homeNeeds = { tafs: [calmRae()] };
  fake.state.tafsList = { tafs: [{ id: "taf-aaaa0000000000000000", name: "Rae", job: "Refunds.", next_run_words: "Next run Mon 09:00", time_zone: "Europe/Paris" }], removing: [] };
  const { ctx, p, problems } = await onSetup();
  try {
    await p.waitForSelector("#setup-job");
    await p.click("#setup-starts");
    await p.waitForSelector("#starts-schedule");
    assert.match(await p.textContent("#starts-schedule"), /Its schedule\s*Every weekday at 09:00/);
    assert.equal(await p.textContent("#starts-schedule .next-run"), "Next run Mon 09:00 · Europe/Paris");
    assert.equal(await p.getAttribute('#starts-schedule [data-busy="skip"]', "aria-checked"), "true");
    // The chosen one is drawn as chosen, as the iPad's segmented control (its white thumb, in light).
    assert.equal(await p.$eval('#starts-schedule [data-busy="skip"]', (e) => getComputedStyle(e).backgroundColor), "rgb(255, 255, 255)");
    assert.equal(await p.locator("#starts-schedule .seg button:not([disabled])").count(), 0);
    assert.deepEqual(await p.$$eval("#starts-events .start-event p", (els) => els.map((e) => e.textContent)), ["New ticket", "When a ticket comes in on Zendesk"]);
    assert.deepEqual(fake.state.sent.filter((s) => s.route === "knob").length, 1);
    assert.match(await p.textContent("#starts-follow-ups"), /Follow-ups it set itself\s*Check ticket #4825 again\s*Nov 4, 2026, \d/);
    assert.equal(await p.locator("#starts-follow-ups button").count(), 0);
    await p.click("#setup-back");
    await p.waitForSelector("#setup-job");
    assert.deepEqual(problems, []);
  } finally {
    await ctx.close();
    fake.state.tafsList = undefined;
    fake.state.homeNeeds = undefined;
  }
});

test("a taf under attention draws no next run on Starts when, as the iPad's showsNextRun", async () => {
  fake.state.tafsList = { tafs: [{ id: "taf-aaaa0000000000000000", name: "Rae", job: "Refunds.", next_run_words: "Next run Mon 09:00", time_zone: "Europe/Paris" }], removing: [] };
  const { ctx, p } = await onSetup();
  try {
    await p.waitForSelector("#setup-job");
    await p.click("#setup-starts");
    await p.waitForSelector("#starts-schedule");
    assert.equal(await p.locator("#starts-schedule .next-run").count(), 0);
    assert.match(await p.textContent("#starts-schedule"), /Every weekday at 09:00/);
  } finally {
    await ctx.close();
    fake.state.tafsList = undefined;
  }
});

test("a taf with no schedule that works from its chat says so", async () => {
  fake.state.tafsList = { tafs: [{ id: "taf-aaaa0000000000000000", name: "Rae", job: "Refunds.", unscheduled: true }], removing: [] };
  fake.state.knobs = { "taf-aaaa0000000000000000": { wakes: [], setting: { wakes: [], busy: "skip", results: [] } } };
  const { ctx, p } = await onSetup();
  try {
    await p.waitForSelector("#setup-job");
    await p.click("#setup-starts");
    await p.waitForSelector("#starts-schedule");
    assert.equal(await p.textContent("#starts-schedule .start-none"), "When you tell it, in its chat.");
    assert.equal(await p.locator("#starts-schedule .seg").count(), 0);
    assert.equal(await p.locator("#starts-events").count(), 0);
  } finally {
    await ctx.close();
    fake.state.tafsList = undefined;
    fake.state.knobs = undefined;
  }
});

test("Results go to shows tafs' own places as the live taf has them and the apps' from its knob, read only", async () => {
  fake.state.tafsList = { tafs: [{ id: "taf-aaaa0000000000000000", name: "Rae", job: "Refunds.", results: ["door_reply", "owner_email"] }], removing: [] };
  const { ctx, p, problems } = await onSetup();
  try {
    await p.waitForSelector("#setup-job");
    await p.click("#setup-results");
    await p.waitForSelector("#results-tafs");
    const on = await p.$$eval("#results-tafs .place-row", (rows) => rows.map((r) => [r.dataset.place, r.querySelector(".switch").getAttribute("aria-checked")]));
    assert.deepEqual(on, [["door_reply", "true"], ["app", "false"], ["owner_email", "true"]]);
    assert.match(await p.textContent('#results-tafs [data-place="owner_email"]'), /Email me\s*Its answer to .+@.+; not when you wrote the message/);
    assert.match(await p.textContent("#results-apps"), /In your connected apps\s*A row in Notion\s*Each answered ticket, in the Support log/);
    assert.equal(await p.locator('.switch[aria-disabled="true"]').count(), 4);
    await p.click("#setup-back");
    await p.waitForSelector("#setup-results");
    assert.deepEqual(problems, []);
  } finally {
    await ctx.close();
    fake.state.tafsList = undefined;
  }
});

test("Forget asks first, Cancel sends nothing, Forget deletes that one note; a refused Forget says why", async () => {
  fake.state.sent = [];
  fake.state.notes = undefined;
  fake.state.setups = { "taf-aaaa0000000000000000": { memory: { count: 2, title: "2 notes" } } };
  const { ctx, p, problems } = await onSetup();
  try {
    await p.click("#memory-see-all");
    await p.waitForSelector('[data-forget="n-1"]');
    await p.click('[data-forget="n-1"]');
    await p.waitForSelector("#forget-title");
    assert.equal(await p.textContent("#forget-title"), "Forget this note?");
    assert.match(await p.textContent("#forget-body"), /You'd rather I explain a decision in one line than in a paragraph\.[\s\S]*can't be undone/);
    assert.equal(await p.evaluate(() => document.activeElement?.id), "forget-no");
    await p.click("#forget-no");
    assert.equal(fake.state.sent.filter((s) => s.route === "forget").length, 0);
    await p.click('[data-forget="n-1"]');
    await p.click("#forget-yes");
    await p.waitForFunction(() => !document.querySelector('[data-note="n-1"]'));
    assert.deepEqual(fake.state.sent.filter((s) => s.route === "forget").map((s) => s.note), ["n-1"]);
    assert.equal(await p.locator('[data-note="n-2"]').count(), 1);
    fake.state.forgetFails = true;
    await p.click('[data-forget="n-2"]');
    await p.click("#forget-yes");
    await p.waitForSelector("#forget-failed");
    assert.match(await p.textContent("#forget-failed"), /^It wasn't forgotten\./);
    assert.equal(await p.locator('[data-note="n-2"]').count(), 1);
    assert.deepEqual(problems, []);
  } finally {
    await ctx.close();
    fake.state.setups = undefined;
    fake.state.notes = undefined;
    fake.state.forgetFails = false;
  }
});

test("Setup's connected apps read with this browser's planque proof, drawn as the iPad's ring with its workflow", async () => {
  fake.state.sent = [];
  fake.state.setups = undefined;
  const { ctx, p, problems } = await onSetup();
  try {
    await p.waitForSelector("#setup-ring .ring-app");
    assert.deepEqual(await p.$$eval("#setup-ring .ring-app", (els) => els.map((e) => [e.querySelector(".ring-name").textContent, e.querySelector(".ring-words").textContent])), [["Gmail", "1 action"]]);
    assert.equal(await p.locator("#setup-ring .ring-centre").count(), 1);
    assert.equal(await p.locator("#setup-ring .ring-line").count(), 1);
    assert.match(await p.textContent("#setup-workflow summary"), /Workflow/);
    // Opened, it stays open when the page is drawn again, here by going to Chat and back, until the person closes it.
    await p.click("#setup-workflow summary");
    await p.click("#tab-chat");
    await p.click("#tab-setup");
    await p.waitForSelector("#setup-workflow");
    assert.equal(await p.$eval("#setup-workflow", (d) => d.open), true);
    await p.click("#setup-workflow summary");
    await p.click("#tab-chat");
    await p.click("#tab-setup");
    await p.waitForSelector("#setup-workflow");
    assert.equal(await p.$eval("#setup-workflow", (d) => d.open), false);
    // The setup read carried a proof, and tafs cloud answered with the connections it reads with it.
    assert.deepEqual(fake.state.sent.filter((s) => s.route === "setup-proof").map((s) => s.proved), [true]);
    assert.deepEqual(problems, []);
  } finally {
    await ctx.close();
  }
});

// KIFF's access with Coach (`setup`) usable, beside Rae's own.
const withCoach = (use) => ({ agents: { rae: { use: true, oversee: true, manage: true }, setup: { use, oversee: false, manage: false } } });

test("Improve in Coach opens a new Coach chat on the taf, as the iPad's, and its first message goes to improve", async () => {
  fake.state.sent = [];
  const before = fake.state.access;
  fake.state.access = withCoach(true);
  const { ctx, p, problems } = await onSetup();
  try {
    await p.waitForSelector("#setup-improve");
    assert.equal(await p.textContent("#setup-improve"), "Improve in Coach");
    await p.click("#setup-improve");
    await p.waitForSelector("#improve-start");
    assert.equal(await p.textContent("#improve-start .improve-title"), "Improve Rae");
    assert.match(await p.textContent("#improve-start .improve-line"), /what Rae did and what its Card allows/);
    assert.deepEqual(await p.$$eval(".improve-example", (els) => els.map((e) => e.textContent)),
      ["How is it going?", "Why was something refused or held?", "It can't find the work it should do"]);
    await p.click("#improve-example-0");
    await p.waitForFunction(() => !document.getElementById("improve-start"));
    assert.deepEqual(fake.state.sent.filter((s) => s.route === "improve").map((s) => [s.id, s.text]), [["taf-aaaa0000000000000000", "How is it going?"]]);
    assert.deepEqual(problems, []);
  } finally {
    await ctx.close();
    fake.state.access = before;
  }
});

test("a manager who may not use Coach sees no Improve in Coach, as the iPad's mayUseCoach", async () => {
  const before = fake.state.access;
  fake.state.access = withCoach(false);
  const { ctx, p } = await onSetup();
  try {
    await p.waitForSelector("#setup-job");
    assert.equal(await p.locator("#setup-improve").count(), 0);
  } finally {
    await ctx.close();
    fake.state.access = before;
  }
});
