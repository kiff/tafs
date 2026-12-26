// Halt as the iPad's, end to end against the fake: a taf's Halt row on its Card tab and the sidebar's Halt all, each
// opening its sheet; Halt now with one call and no key, Halting… then Halted once every part holds it; Halt all's ⓘ in
// tafs cloud's words; a halt not taken says why. Resuming is signed, so the web says where to resume and sends nothing.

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

const TAF = "taf-aaaa0000000000000000";

function fresh() {
  fake.state.sent = [];
  fake.state.halts = {};
  fake.state.haltRefused = undefined;
  fake.state.meCapabilities = undefined;
}

async function signedIn() {
  const ctx = await browser.newContext({ locale: "en-US", timezoneId: "Europe/Paris" });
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
  return { ctx, p, problems, from: fake.state.calls.length };
}

/** What went to KIFF other than a read, after the call numbered `from`: a halt asks KIFF to sign nothing. */
const signed = (from) => fake.state.calls.slice(from).filter((c) => c.includes("/fake/kiff/") && !c.startsWith("GET"));
const posts = (id) => fake.state.sent.filter((x) => x.route === "halt" && x.method === "POST" && x.id === id);
const real = (problems) => problems.filter((x) => !/^Failed to load resource: the server responded with a status of 403/.test(x));

test("a taf's Halt: its row on the Card tab, Halt now with no key, Halting… then Halted with every part, and where to resume", async () => {
  fresh();
  const { ctx, p, problems, from } = await signedIn();
  await p.click("tr[data-taf]");
  await p.waitForSelector(".taf-name");
  await p.click("#tab-card");
  await p.waitForSelector("#taf-halt");
  // Revoke is signed: where the iPad offers it, the web says where it's done.
  assert.equal(await p.textContent("#card-revoke-elsewhere"), "To revoke this Card, use a device that can approve.");
  assert.match(await p.textContent("#taf-halt"), /^HaltStop it until you resume$/);
  await p.click("#taf-halt");
  await p.waitForSelector(".sheet.halt");
  assert.equal(await p.getAttribute(".sheet.halt", "role"), "dialog");
  assert.equal(await p.textContent("#halt-state"), "Running");
  assert.match(await p.textContent(".sheet.halt"), /Halting stops it until you resume\. A call already sent may still arrive\./);
  assert.equal(await p.locator("#halt-info").count(), 0, "a taf's halt has no ⓘ: tafs cloud sends the sheet for Halt all only");
  assert.equal(await p.textContent("#halt-now"), "Halt now");
  await p.click("#halt-now");
  // One call, an empty body, no key.
  await p.waitForSelector("#halt-again");
  assert.equal(posts(TAF).length, 1);
  assert.deepEqual(posts(TAF)[0].body, {});
  assert.equal(await p.textContent("#halt-state"), "Halting…");
  assert.match(await p.textContent(".sheet.halt"), /Who holds the halt.*No run startsDone.*KIFF refuses its callsWaiting/s);
  // Followed while it's halting: Halted once every part holds it, with when.
  await p.waitForFunction(() => document.getElementById("halt-state")?.textContent === "Halted", null, { timeout: 8000 });
  assert.equal(await p.locator(".halt-part .tick.ok").count(), 3);
  assert.match(await p.textContent(".sheet.halt"), /Since .+\. Resuming starts only new work\./);
  // Resuming is signed: the web says where it's approved, and offers nothing to send.
  assert.equal(await p.textContent("#halt-resume-where"), "This device can't approve. Approve on another device signed in to your account.");
  // What runs first once it's resumed, in tafs cloud's words, under it.
  assert.equal(await p.textContent("#halt-held-line"), "2 messages wait: they run as soon as you resume, oldest first.");
  assert.equal(await p.locator(".sheet.halt button").count(), 1, "Done alone");
  await p.keyboard.press("Escape");
  await p.waitForSelector(".sheet.halt", { state: "detached" });
  assert.equal(await p.evaluate(() => document.activeElement?.id), "taf-halt", "focus back on its row");
  assert.match(await p.textContent("#taf-halt"), /^HaltHalted$/);
  assert.deepEqual(signed(from), [], "nothing signed");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("Halt all: in the sidebar, its ⓘ in tafs cloud's words, Halt all now, and the row in red once halting", async () => {
  fresh();
  const { ctx, p, problems, from } = await signedIn();
  await p.waitForSelector("#side-halt-all");
  assert.equal(await p.textContent("#side-halt-all"), "Halt all", "where it stands only once it isn't running");
  await p.click("#side-halt-all");
  await p.waitForSelector("#halt-info");
  assert.equal(await p.textContent("#halt-title"), "Halt all");
  assert.match(await p.textContent(".sheet.halt"), /All your tafs.*Running.*Halting stops your tafs until you resume\./s);
  assert.equal(await p.getAttribute("#halt-info", "aria-expanded"), "false");
  await p.click("#halt-info");
  await p.waitForSelector("#halt-info-sheet");
  assert.equal(await p.textContent("#halt-info-sheet"), "Halt allWhat it doesEvery taf stops at once.What waitsMail that comes in is kept.");
  assert.equal(await p.getAttribute("#halt-info", "aria-expanded"), "true");
  assert.equal(await p.textContent("#halt-now"), "Halt all now");
  await p.click("#halt-now");
  await p.waitForSelector("#halt-again");
  assert.equal(posts("").length, 1);
  assert.match(await p.textContent("#side-halt-all"), /^Halt all(Halting…|Halted)$/);
  await p.waitForFunction(() => document.getElementById("halt-state")?.textContent === "Halted", null, { timeout: 8000 });
  await p.click("#halt-done");
  await p.waitForSelector(".sheet.halt", { state: "detached" });
  assert.equal(await p.evaluate(() => document.activeElement?.id), "side-halt-all");
  assert.equal(await p.textContent("#side-halt-all"), "Halt allHalted");
  assert.deepEqual(signed(from), []);
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("a halt tafs cloud doesn't take says why, in its words, and the sheet stays to try again", async () => {
  fresh();
  fake.state.haltRefused = { status: 403, body: { error: "your role on this KIFF account cannot manage Cards", words: "Your role can't halt tafs." } };
  const { ctx, p, problems } = await signedIn();
  await p.click("#side-halt-all");
  await p.waitForSelector("#halt-now");
  await p.click("#halt-now");
  await p.waitForSelector(".sheet.halt [role=alert]");
  assert.equal(await p.textContent(".sheet.halt [role=alert]"), "tafs couldn't halt your tafs. Your role can't halt tafs.");
  assert.equal(await p.textContent("#halt-state"), "Running");
  assert.equal(await p.isEnabled("#halt-now"), true);
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("Halt all isn't offered to someone who doesn't manage the account's Cards", async () => {
  fresh();
  fake.state.meCapabilities = ["holds.answer"];
  const { ctx, p } = await signedIn();
  await p.waitForSelector("#side-overview");
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await p.locator("#side-halt-all").count(), 0);
  await ctx.close();
});
