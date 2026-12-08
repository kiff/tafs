// Which acts submit, as the page decides, and a step's own words checked against the page (docs/chrome.md, "The send fence"
// and "A step's own words"): every case of vectors/browser-acts.json, the vector the hosted browser reads too. The marks run in a
// real Chromium page (Playwright, which CI installs; skipped where it isn't there); the steps run through the guard.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { mismatch, submitting } from "../src/guard.js";

const require = createRequire(import.meta.url);
let playwright = null;
try {
  playwright = require("playwright");
} catch {
  if (process.env.CI) throw new Error("Playwright is needed for the page tests in CI");
  playwright = null;
}

const MASK = readFileSync(new URL("../src/mask.js", import.meta.url), "utf8");
const PAGE = readFileSync(new URL("../src/page.js", import.meta.url), "utf8");
const VECTOR = JSON.parse(readFileSync(new URL("../../vectors/browser-acts.json", import.meta.url), "utf8"));

let browser;
let ctx;

before(async () => {
  if (!playwright) return;
  browser = await playwright.chromium.launch();
  ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
});

after(async () => {
  if (browser) await browser.close();
});

async function open(body) {
  const page = await ctx.newPage();
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Shop</title></head><body>${body}</body></html>`;
  await page.route("https://shop.example/**", (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html }));
  await page.goto("https://shop.example/");
  await page.evaluate(() => (globalThis.chrome = { runtime: { sendMessage: () => {} } }));
  await page.addScriptTag({ content: MASK });
  await page.addScriptTag({ content: PAGE });
  return page;
}

test("the vector has marks of each kind and steps of each answer", () => {
  assert.ok(VECTOR.marks.some((m) => m.submits === true) && VECTOR.marks.some((m) => m.submits === false));
  assert.ok(VECTOR.marks.some((m) => m.personal === true) && VECTOR.marks.some((m) => m.personal === false));
  assert.ok(VECTOR.steps.some((s) => s.submitting) && VECTOR.steps.some((s) => !s.submitting));
  assert.ok(VECTOR.steps.some((s) => s.answer === null) && VECTOR.steps.some((s) => s.answer === "label_mismatch"));
});

test("the page's submit words and personal-field lists are the vector's", { skip: !playwright }, async () => {
  const page = await open("");
  const words = await page.evaluate(() => TafsPage.actWords);
  assert.deepEqual(words.submit, VECTOR.submit_words);
  assert.deepEqual(words.personalTypes, VECTOR.personal.types);
  assert.deepEqual(words.personalAutocomplete, VECTOR.personal.autocomplete);
  await page.close();
});

for (const m of VECTOR.marks) {
  test("a read marks " + m.name, { skip: !playwright }, async () => {
    const page = await open(m.html);
    const read = await page.evaluate(() => TafsPage.read());
    if (m.control !== undefined) {
      const control = read.controls.find((c) => c.label === m.control);
      assert.ok(control, "no control " + m.control + " in " + JSON.stringify(read.controls));
      assert.equal(control.submits, m.submits);
      if (m.places_order !== undefined) assert.equal(control.places_order === true, m.places_order, "places_order");
    } else {
      const field = read.fields.find((f) => f.label === m.field);
      assert.ok(field, "no field " + m.field + " in " + JSON.stringify(read.fields));
      assert.equal(field.personal === true, m.personal);
    }
    await page.close();
  });
}

for (const s of VECTOR.steps) {
  test("a step: " + s.name, () => {
    assert.equal(submitting(VECTOR.page, s.act), s.submitting, "submitting");
    const off = mismatch(VECTOR.page, s.act);
    assert.equal(off ? off.code : null, s.answer);
  });
}
