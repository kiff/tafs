// Milestone 1 end to end: the real page in Chromium against the local fake of KIFF and tafs cloud (fake/server.mjs). Sign in
// with KIFF, the way back, Home, a reload that stays signed in, a session KIFF ended, the Terms changed, a session that
// could approve refused, a stranger's return, the page's CSP holding with nothing inline, and no cookie, with the session gone from IndexedDB
// at Sign out.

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

async function page() {
  const ctx = await browser.newContext({ locale: "en-US" });
  const p = await ctx.newPage();
  const problems = [];
  p.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  p.on("pageerror", (e) => problems.push(String(e)));
  return { ctx, p, problems };
}

/** The keys in this origin's IndexedDB store, as the page keeps them (chrome/src/store.js: "tafs", "kept"). */
function kept(p) {
  return p.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open("tafs", 1);
    req.onsuccess = () => {
      const keys = req.result.transaction("kept").objectStore("kept").getAllKeys();
      keys.onsuccess = () => { req.result.close(); resolve(keys.result.map(String)); };
      keys.onerror = () => reject(keys.error);
    };
    req.onerror = () => reject(req.error);
  }));
}

async function signIn(p) {
  await p.goto(`${fake.url}/web/?fake`);
  await p.waitForSelector("#continue");
  assert.equal(await p.isDisabled("#continue"), true, "Continue waits on the tick");
  await p.check("#consent");
  await p.click("#continue");
  await p.waitForSelector("#approve");
  await p.click("#approve");
}

test("sign in with KIFF, come back view-only, and see Home", async () => {
  fake.state.terms = "2026-12-01";
  fake.state.mode = "view";
  const { ctx, p, problems } = await page();
  await signIn(p);
  await p.waitForSelector("#lets-go");
  assert.equal(new URL(p.url()).search, "?fake", "the code and state left the address");
  const sent = fake.state.tokens.at(-1);
  assert.equal(sent.platform, "web");
  assert.equal(sent.key_store, "software");
  assert.equal(sent.approval_public_key, undefined);
  assert.equal(sent.terms_version, "2026-12-01");
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  assert.equal(await p.textContent("h1"), "Overview");
  assert.match(await p.textContent("tr[data-taf]"), /Rae/);
  assert.ok(fake.state.calls.includes("GET /fake/kiff/v1/me"), "KIFF's signed read held: the fake checks the signature");
  // A reload stays signed in: the session and the key are kept in this origin's IndexedDB.
  await p.reload();
  await p.waitForSelector("tr[data-taf]");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("a session KIFF ended sends the page back to sign-in, once, saying so", async () => {
  fake.state.terms = "2026-12-01";
  const { ctx, p } = await page();
  await signIn(p);
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  await fetch(`${fake.url}/fake/revoke`);
  await p.reload();
  await p.waitForSelector("#continue");
  assert.match(await p.textContent("[role=alert]"), /Signed out of KIFF/);
  await ctx.close();
});

test("Terms that changed since the tick untick the box and say so", async () => {
  const { ctx, p } = await page();
  fake.state.terms = "2026-12-01";
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.waitForSelector("#approve");
  fake.state.terms = "2026-12-18";
  await p.click("#approve");
  await p.waitForSelector("[role=alert]");
  assert.match(await p.textContent("[role=alert]"), /Terms changed/);
  assert.equal(await p.isChecked("#consent"), false);
  fake.state.terms = "2026-12-01";
  await ctx.close();
});

test("a session that could approve is signed out at once, never kept", async () => {
  fake.state.mode = "phone";
  const { ctx, p } = await page();
  await signIn(p);
  await p.waitForSelector("[role=alert]");
  assert.match(await p.textContent("[role=alert]"), /Signing in didn't work/);
  assert.ok(fake.state.calls.at(-1) === "POST /fake/kiff/v1/auth/device/logout");
  fake.state.mode = "view";
  await ctx.close();
});

test("a return with a stranger's state redeems nothing and leaves the address clean", async () => {
  const { ctx, p } = await page();
  const before = fake.state.tokens.length;
  await p.goto(`${fake.url}/web/?fake&code=stolen&state=not-this-tab`);
  await p.waitForSelector("#continue");
  assert.equal(fake.state.tokens.length, before);
  assert.equal(new URL(p.url()).search, "?fake");
  await ctx.close();
});

test("Sign out ends the session at KIFF and forgets it here", async () => {
  const { ctx, p } = await page();
  await signIn(p);
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  const keyBefore = fake.state.tokens.at(-1).public_key;
  // Signed in: the session and the key are this origin's IndexedDB, and no cookie was ever set or kept.
  assert.deepEqual((await kept(p)).sort(), ["device_key", "session"]);
  assert.deepEqual(await ctx.cookies(), []);
  assert.equal(await p.evaluate(() => document.cookie), "");
  await p.click("#side-account");
  await p.click("#sign-out");
  await p.click("#sign-out-confirm");
  await p.waitForSelector("#continue");
  // Signed out: the token is gone from IndexedDB (only a fresh device key is kept), and still no cookie.
  assert.deepEqual(await kept(p), ["device_key"]);
  assert.deepEqual(await ctx.cookies(), []);
  await p.reload();
  await p.waitForSelector("#continue");
  // The next sign-in on this computer is a new device: a new key.
  await signIn(p);
  await p.waitForSelector("#lets-go");
  assert.notEqual(fake.state.tokens.at(-1).public_key, keyBefore);
  await ctx.close();
});

test("French: the page reads in the person's language", async () => {
  const ctx = await browser.newContext({ locale: "fr-FR" });
  const p = await ctx.newPage();
  await p.goto(`${fake.url}/web/?fake`);
  await p.waitForSelector("#continue");
  assert.equal(await p.getAttribute("html", "lang"), "fr");
  assert.equal(await p.textContent("#continue"), "Continuer");
  await ctx.close();
});

test("Arabic: the page mirrors", async () => {
  const ctx = await browser.newContext({ locale: "ar" });
  const p = await ctx.newPage();
  await p.goto(`${fake.url}/web/?fake`);
  await p.waitForSelector("#continue");
  assert.equal(await p.getAttribute("html", "dir"), "rtl");
  await ctx.close();
});

test("words that can't be read leave a line and a way to try again, never a blank page", async () => {
  const ctx = await browser.newContext({ locale: "en-US" });
  const p = await ctx.newPage();
  await p.route("**/app/strings/**", (r) => r.fulfill({ status: 404, body: "" }));
  await p.goto(`${fake.url}/web/?fake`);
  await p.waitForSelector("#reload");
  assert.equal(await p.textContent("[role=alert]"), "tafs");
  await ctx.close();
});

test("KIFF's page sending back a refusal: off says so, a decline says nothing", async () => {
  const { ctx, p } = await page();
  fake.state.authorizeError = "unsupported_client";
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.waitForSelector("[role=alert]");
  assert.match(await p.textContent("[role=alert]"), /isn't on yet/);
  assert.equal(new URL(p.url()).search, "?fake");
  fake.state.authorizeError = "access_denied";
  await p.check("#consent");
  await Promise.all([p.waitForURL(/[?&]error=access_denied/), p.click("#continue")]);
  await p.waitForFunction(() => new URL(location.href).search === "?fake" && document.querySelector("#continue"));
  assert.equal(await p.locator("[role=alert]").count(), 0);
  fake.state.authorizeError = undefined;
  await ctx.close();
});
