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

// Row 5, `form`: what a submit sends, read from the page's structure only. Each page's marks are the same whatever its words or
// language; a form no step may name says a site that can't be read.
test("the form pages are two unrelated pages in two languages, a rename, and forms that say their site alone", () => {
  assert.ok(VECTOR.forms.length >= 4);
  assert.ok(VECTOR.forms.some((f) => f.marks.some((m) => m.form && m.form.host === "")) && VECTOR.forms.some((f) => f.marks.some((m) => m.form && m.form.method === "get")));
  assert.ok(VECTOR.form_steps.some((s) => s.answer === null) && VECTOR.form_steps.some((s) => s.answer === "form_mismatch"));
});

for (const f of VECTOR.forms) {
  test("a read gives the form mark: " + f.name, { skip: !playwright }, async () => {
    const page = await open(f.html);
    const read = await page.evaluate(() => TafsPage.read());
    for (const m of f.marks) {
      const item = m.control !== undefined ? read.controls.find((c) => c.label === m.control) : read.fields.find((x) => x.label === m.field);
      assert.ok(item, "no " + (m.control ?? m.field) + " in " + JSON.stringify(read));
      assert.deepEqual(item.form ?? null, m.chrome ?? m.form, m.control ?? m.field);
    }
    await page.close();
  });
}

for (const s of VECTOR.form_steps) {
  test("a step's form: " + s.name, () => {
    const off = mismatch(VECTOR.form_page, s.act);
    assert.equal(off ? off.code : null, s.answer, off && off.why);
  });
}

// No extension reads the body Chrome sends, so a POST says its site alone here, and KIFF never takes one for something it knows.
test("no read in the owner's Chrome says a POST whole", () => {
  const said = VECTOR.forms.flatMap((f) => f.marks.map((m) => m.chrome ?? m.form));
  assert.equal(said.filter((f) => f && f.method === "post").length, 0);
  assert.ok(VECTOR.forms.some((f) => f.marks.some((m) => m.chrome)));
});

// Beyond the shared vector: a GET that says its names, which a step says whole or not at all.
test("a step says a GET by its method and address, or with every name and count the read gave", () => {
  const at = "https://shop.example/search";
  const U = "application/x-www-form-urlencoded";
  const read = { method: "get", action: at, enctype: U, fields: { q: 1, size: 2 } };
  const page = { ...VECTOR.form_page, controls: [{ ref: "c1", label: "Go", submits: true, form: read }] };
  for (const [form, answer] of [
    [{ method: "get", action: at }, null],
    [read, null],
    [{ ...read, fields: { size: 2, q: 1 } }, null],
    [{ ...read, fields: { q: 1 } }, "form_mismatch"],
    [{ ...read, fields: { q: 1, size: 1 } }, "form_mismatch"],
    [{ ...read, fields: { q: 1, size: 2, extra: 1 } }, "form_mismatch"],
    [{ ...read, fields: { q: 1, constructor: 2 } }, "form_mismatch"],
    [{ ...read, enctype: "multipart/form-data" }, "form_mismatch"],
    [{ method: "get", action: at, enctype: U }, "form_mismatch"],
    [{ ...read, target: "_self" }, "form_mismatch"],
  ]) {
    const off = mismatch(page, { kind: "click", ref: "c1", label: "Go", submits: true, form });
    assert.equal(off ? off.code : null, answer, JSON.stringify(form));
  }
});
