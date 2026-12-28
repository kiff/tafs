// The signed-in page as the iPad's split view, end to end against the fake: the sidebar stays while its rows open their
// screens beside it, lists what tafs cloud and KIFF sent (the held calls, the person's own tafs, the ones shared with them,
// Account's line), says when Home can't be read and tries again, and goes with sign-out.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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

const homeFixture = async () => JSON.parse(await readFile(new URL("../../contracts/home.json", import.meta.url), "utf8")).answer;

/** Signed in, with Home's answer changed by `edit` (tafs cloud's word on what's relevant, a second taf). */
async function signedIn(edit) {
  const ctx = await browser.newContext({ locale: "en-US" });
  const p = await ctx.newPage();
  const problems = [];
  p.on("pageerror", (e) => problems.push(String(e)));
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
  await p.waitForSelector("#side-account .line");
  return { ctx, p, problems };
}

const two = (a) => ({ ...a, tafs: [{ ...a.tafs[0], relevant_now: true }, { ...a.tafs[0], id: "taf-bo", name: "Bo", kiff_agent: "bo", color: 3, relevant_now: true }, { ...a.tafs[0], id: "taf-cy", name: "Cy", kiff_agent: "cy", relevant_now: false }], needs_you: { count: 2, words: "2 need you." } });

test("the sidebar: the screens, the held calls, the person's tafs and the shared ones, the foot; rows open beside it", async () => {
  fake.state.holds = defaultHolds();
  fake.state.access = { agents: { rae: { use: true, oversee: true, manage: true }, bo: { use: true, oversee: false, manage: false } } };
  const { ctx, p, problems } = await signedIn(two);
  const side = p.locator("nav#sidebar");
  assert.equal(await side.getAttribute("aria-label"), "tafs");
  assert.equal(await p.getAttribute("#side-overview", "aria-current"), "page", "the Overview is open");
  assert.match(await p.textContent("#side-needsYou"), /Needs you\s*2/);
  assert.equal(await p.getAttribute("#side-needsYou .count", "aria-label"), "2 need you.");
  // KIFF's held calls under Needs you's eyebrow: the taf named where the list has it, KIFF's reason and the time to answer by.
  const held = p.locator("[data-side-hold=exc_refund_1]");
  assert.match(await held.textContent(), /^Rae: Refund a payment.*Over the €500 a call this Card allows · answer by/);
  assert.equal(await p.locator("[data-side-hold]").count(), 2, "the hold that doesn't read isn't a row");
  // Theirs, then the ones shared with them; Cy isn't relevant now, so it's on the Overview only.
  assert.deepEqual(await p.locator("#side-own [data-side-taf]").evaluateAll((els) => els.map((e) => e.dataset.sideTaf)), ["taf-aaaa0000000000000000"]);
  assert.deepEqual(await p.locator("#side-shared [data-side-taf]").evaluateAll((els) => els.map((e) => e.dataset.sideTaf)), ["taf-bo"]);
  assert.equal(await p.locator("[data-side-taf=taf-cy]").count(), 0);
  assert.equal(await p.textContent("#side-account .line"), "you@example.com");
  // A taf's row opens its page beside the sidebar, which stays; that row is the chosen one, and it stays listed.
  await p.click("[data-side-taf=taf-bo]");
  await p.waitForSelector("#message");
  assert.equal(await p.getAttribute("[data-side-taf=taf-bo]", "aria-current"), "page");
  assert.equal(await p.getAttribute("#side-overview", "aria-current"), null);
  assert.match(await p.textContent(".detail h1, .detail .chat-title"), /Bo/);
  // A held row opens its taf's page.
  await p.click("[data-side-hold=exc_refund_1]");
  await p.waitForFunction(() => document.querySelector("[data-side-taf=taf-aaaa0000000000000000]")?.getAttribute("aria-current") === "page");
  // The screens, Coach and Account, each open beside it and marked.
  await p.click("#side-needsYou");
  await p.waitForSelector("section[data-hold=exc_refund_1]");
  assert.equal(await p.getAttribute("#side-needsYou", "aria-current"), "page");
  await p.click("#side-connectApps");
  await p.waitForFunction(() => document.querySelector("#side-connectApps")?.getAttribute("aria-current") === "page");
  await p.click("#side-coach");
  await p.waitForSelector("#message");
  assert.equal(await p.getAttribute("#side-coach", "aria-current"), "page");
  await p.click("#side-account");
  await p.waitForSelector("#sign-out");
  assert.equal(await p.getAttribute("#side-account", "aria-current"), "page");
  await p.click("#side-overview");
  await p.waitForSelector("tr[data-taf]");
  assert.equal(await p.locator("nav#sidebar").count(), 1, "one sidebar, kept");
  assert.equal(await p.locator("main").count(), 1);
  assert.deepEqual(problems, []);
  await ctx.close();
  fake.state.access = { agents: { rae: { use: true, oversee: true, manage: true } } };
});

test("+ New with no gallery from tafs cloud opens a new conversation in Coach", async () => {
  const had = fake.state.gallery;
  fake.state.gallery = undefined;
  try {
    const { ctx, p, problems } = await signedIn();
    await p.click("#side-new");
    await p.waitForSelector("#message");
    assert.equal(await p.getAttribute("#side-coach", "aria-current"), "page");
    assert.deepEqual(problems, []);
    await ctx.close();
  } finally { fake.state.gallery = had; }
});

test("Home that can't be read says so at the foot with KIFF's status page, tries again, and clears once read", async () => {
  const { ctx, p } = await signedIn();
  let fail = true;
  await p.route("**/fake/cloud/v1/home", (r) => (fail ? r.abort() : r.continue()));
  await p.click("#side-overview");
  await p.waitForSelector("#sidebar .unreachable");
  assert.match(await p.textContent("#sidebar .unreachable"), /Can't reach KIFF · trying again\s*Status/);
  assert.equal(await p.getAttribute("#sidebar .unreachable a", "href"), "https://status.kiff.dev");
  fail = false;
  // The page's own next try (2 s on) reads it, and the line goes.
  await p.waitForSelector("#sidebar .unreachable", { state: "detached", timeout: 8000 });
  await ctx.close();
});

test("sign-out takes the sidebar with it: the welcome is the page alone", async () => {
  const { ctx, p } = await signedIn();
  await p.click("#side-account");
  await p.click("#sign-out");
  await p.click("#sign-out-confirm");
  await p.waitForSelector("#continue");
  assert.equal(await p.locator("nav#sidebar").count(), 0);
  await ctx.close();
});

test("a sidebar row's words are drawn as text, never as markup", async () => {
  fake.state.holds = [{ ...defaultHolds()[0], title: "<img src=x onerror=alert(1)>Refund" }];
  const { ctx, p } = await signedIn((a) => ({ ...a, tafs: [{ ...a.tafs[0], name: "<script>alert(1)</script>Rae", relevant_now: true }] }));
  assert.match(await p.textContent("[data-side-hold=exc_refund_1] .title"), /^<script>alert\(1\)<\/script>Rae: <img src=x onerror=alert\(1\)>Refund$/);
  // The mascot and the taf stills are the sidebar's own images (web/assets); nothing the rows' words carried became one.
  assert.equal(await p.locator('#sidebar img[src="x"], #sidebar img[onerror], #sidebar script').count(), 0);
  assert.ok(await p.locator("#sidebar img").evaluateAll((imgs) => imgs.every((i) => /\/assets\/mascot(-[a-z-]+)?\.png$/.test(i.src))), "every image is the mascot's");
  await ctx.close();
  fake.state.holds = defaultHolds();
});

test("signed out, nothing read for the last person is drawn for the next", async () => {
  fake.state.holds = defaultHolds();
  const { ctx, p } = await signedIn();
  await p.click("#side-account");
  await p.click("#sign-out");
  await p.click("#sign-out-confirm");
  await p.waitForSelector("#continue");
  fake.state.holds = [];
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  // The sidebar is drawn before its reads land: no held row of the last session in it, ever.
  await p.waitForSelector("nav#sidebar");
  assert.equal(await p.locator("[data-side-hold]").count(), 0);
  await p.waitForSelector("tr[data-taf]");
  assert.equal(await p.locator("[data-side-hold]").count(), 0);
  await ctx.close();
  fake.state.holds = defaultHolds();
});
