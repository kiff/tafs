// Account › Brand, end to end against the fake, as the iPad's `BrandRow` and `BrandView`: the row shows once tafs cloud's
// read gives its title, with the kit's name; the page draws the signed kit in tafs cloud's words, read only (no edit row,
// since signing is a phone's); a kit that isn't exactly as signed is said to be unread, never drawn.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { serve } from "../fake/server.mjs";
import { createHash } from "node:crypto";
import { sortedJSON } from "../src/coachstart.js";

const contract = JSON.parse(readFileSync(new URL("../../contracts/brand-kit-v2.json", import.meta.url), "utf8")).answer;

let browser, fake;
before(async () => {
  fake = await serve(0);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  fake?.server.close();
});

async function settings() {
  const ctx = await browser.newContext({ locale: "en-GB", timezoneId: "Europe/Paris" });
  const p = await ctx.newPage();
  const problems = [], calls = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("#side-account");
  p.on("request", (r) => { if (/\/fake\/(cloud|kiff|planque)\//.test(r.url())) calls.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  await p.click("#side-account");
  // The row comes once the brand read answers.
  await p.waitForSelector("#brand");
  return { ctx, p, problems, calls };
}

const real = (problems) => problems.filter((x) => !/^Failed to load resource/.test(x));

test("the Brand row opens the signed kit, read only, in tafs cloud's words", async () => {
  fake.state.brand = undefined;
  const { ctx, p, problems, calls } = await settings();
  assert.match(await p.textContent("#brand"), /Brand\s*Acme support/);
  await p.click("#brand");
  await p.waitForSelector("main.brand-page");
  assert.equal(await p.textContent("h1"), "Brand");
  assert.match(await p.textContent("#brand-name"), /Sender name\s*Acme support/);
  assert.equal(await p.textContent("#brand-signed"), "Signed Dec 1, 2026 · version 1");
  assert.match(await p.textContent("#brand-accent"), /Accent colour\s*#ff9a1a/);
  const main = await p.textContent("main");
  for (const line of ["Company name", "Reply to this email to write back.", "Website", "help.acme.example", "Support@acme.example", "Status", "status.acme.example"]) {
    assert.ok(main.includes(line), line);
  }
  // Read only: none of the edit screen's buttons, and nothing written.
  for (const words of Object.values(contract.words.actions)) assert.ok(!main.includes(words), words);
  assert.deepEqual(calls.filter((c) => c.includes("/v1/brand") && !c.startsWith("GET ")), []);
  assert.ok(calls.includes("GET /fake/cloud/v1/brand"));
  assert.ok(!calls.some((c) => c.includes("/v1/brand/logo/")), "no logo signed, none read");
  await p.click("#back");
  await p.waitForSelector("#brand");
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("a kit that isn't exactly as signed is said to be unread, never drawn", async () => {
  const kit = { ...structuredClone(contract.kit), name: "Acme sales" };
  fake.state.brand = { ...structuredClone(contract), kit };
  const { ctx, p, problems } = await settings();
  // The row has the title, and no kit name: the kit isn't drawn anywhere.
  assert.match(await p.textContent("#brand"), /^\s*Brand\s*$/);
  await p.click("#brand");
  await p.waitForSelector("#brand-unread");
  assert.equal(await p.textContent("#brand-unread"), contract.words.unread);
  assert.ok(!(await p.textContent("main")).includes("Acme"), "nothing of the kit is drawn");
  assert.deepEqual(real(problems), []);
  fake.state.brand = undefined;
  await ctx.close();
});

/** The contract's kit with a logo, signed again: `logo_sha256` in `signed_form` is the bytes' hash, `kit_sha256` rebuilt. */
function withLogo(bytes) {
  const a = structuredClone(contract);
  const sha = createHash("sha256").update(bytes).digest("hex");
  a.kit.logo = { sha256: sha, width: 64, height: 64 };
  a.kit.signed_form = { ...a.kit.signed_form, logo_sha256: sha };
  a.kit.kit_sha256 = createHash("sha256").update(sortedJSON(a.kit.signed_form)).digest("hex");
  return a;
}

test("the logo is read at its signed hash's path and drawn only when its bytes are the signed ones", async () => {
  const logo = readFileSync(new URL("../assets/icon-64.png", import.meta.url));
  fake.state.brand = withLogo(logo);
  fake.state.brandLogo = logo;
  let { ctx, p, problems, calls } = await settings();
  await p.click("#brand");
  await p.waitForSelector("#brand-logo");
  assert.match(await p.getAttribute("#brand-logo", "src"), /^data:image\/png;base64,/);
  assert.ok(calls.includes(`GET /fake/cloud/v1/brand/logo/${fake.state.brand.kit.logo.sha256}`));
  assert.deepEqual(real(problems), []);
  await ctx.close();
  // Other bytes at the same path: the kit is drawn, the picture never is.
  fake.state.brandLogo = Buffer.from("not the signed logo");
  ({ ctx, p, problems, calls } = await settings());
  await p.click("#brand");
  await p.waitForSelector("#brand-name");
  await p.waitForFunction(() => performance.getEntriesByType("resource").some((e) => e.name.includes("/v1/brand/logo/")));
  assert.equal(await p.$("#brand-logo"), null);
  assert.deepEqual(real(problems), []);
  fake.state.brand = undefined;
  fake.state.brandLogo = undefined;
  await ctx.close();
});
