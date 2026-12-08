// A consent wall (docs/chrome.md, "A consent wall"), in a real Chromium page (Playwright, which CI installs; skipped where it
// isn't there): every case of vectors/consent-wall.json, the vector the hosted browser reads too, run through the content
// script's act; a view act on a link under a banner; and the runner's refusal, which carries the banner's name.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { refusalOf } from "../src/runner.js";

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
const SIGNS = readFileSync(new URL("../src/signs.js", import.meta.url), "utf8");
const VECTOR = JSON.parse(readFileSync(new URL("../../vectors/consent-wall.json", import.meta.url), "utf8"));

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
  await page.goto("https://shop.example/shoes");
  await page.evaluate(() => (globalThis.chrome = { runtime: { sendMessage: () => {} } }));
  await page.addScriptTag({ content: MASK });
  await page.addScriptTag({ content: SIGNS });
  await page.addScriptTag({ content: PAGE });
  // Every click and fill is counted: a refused act runs nothing.
  await page.evaluate(() => {
    globalThis.__ran = 0;
    for (const t of ["click", "input"]) document.addEventListener(t, () => (globalThis.__ran += 1), true);
  });
  return page;
}

test("the vector has cases of every answer", () => {
  const codes = new Set(VECTOR.cases.map((c) => c.expect.code));
  for (const code of ["consent_wall", "not_visible", ""]) assert.ok(codes.has(code), code);
});

for (const c of VECTOR.cases) {
  test(`consent wall: ${c.name}`, { skip: !playwright }, async () => {
    const page = await open(c.html);
    const read = await page.evaluate(() => TafsPage.read());
    const item = read[c.target.list].find((x) => x.label === c.target.label);
    assert.ok(item, `the read has ${c.target.list} "${c.target.label}"`);
    const act = { ...(c.act || { kind: "click" }), ref: item.ref };
    const got = await page.evaluate(([a, id]) => {
      TafsPage.aim(a.ref, id, "");
      return TafsPage.act(a, id);
    }, [act, read.read_id]);
    if (c.expect.code === "") {
      assert.equal(got.ok, true, JSON.stringify(got));
    } else {
      const want = { ok: false, code: c.expect.code };
      if (c.expect.code === "consent_wall") want.wall = c.expect.wall;
      assert.deepEqual(got, want);
      assert.equal(await page.evaluate(() => globalThis.__ran), 0, "nothing ran");
    }
    await page.close();
  });
}

test("a view act on a link under a banner is the person's, and so is one in it", { skip: !playwright }, async () => {
  const page = await open(
    '<div><a href="https://shop.example/shoes?page=2">Next page</a></div>' +
      '<div id="onetrust-consent-sdk"><div style="position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.4)">' +
      '<div role="dialog" aria-label="Privacy choices" style="margin:20vh auto;width:300px;background:#fff">' +
      '<a href="https://shop.example/cookie-policy">Cookie policy</a></div></div></div>',
  );
  const sites = ["shop.example"];
  const tree = await page.evaluate((s) => TafsPage.readPage({ sites: s }), sites);
  const nodes = [];
  const walk = (list) => {
    for (const n of list || []) {
      nodes.push(n);
      walk(n.children);
    }
  };
  walk(tree.tree);
  const under = nodes.find((n) => n.name === "Next page");
  const inside = nodes.find((n) => n.name === "Cookie policy");
  assert.ok(under && inside, "both links are read");
  assert.equal(inside.act, undefined, "a link in a banner is never offered as a view act");
  assert.deepEqual(await page.evaluate(([r, id, s]) => TafsPage.viewAct(r, id, { sites: s }), [under.ref, tree.read_id, sites]), { error: "consent_wall", wall: "Privacy choices" });
  // In it: the shared read vector's reason, `consent`, as the hosted browser says it too.
  assert.deepEqual(await page.evaluate(([r, id, s]) => TafsPage.viewAct(r, id, { sites: s }), [inside.ref, tree.read_id, sites]), { error: "consent" });
  assert.equal(page.url(), "https://shop.example/shoes", "nothing was followed");
  await page.close();
});

test("the runner's refusal carries a consent wall's name, cut, and nothing else's", () => {
  assert.deepEqual(refusalOf("consent_wall", { wall: "Your choices about cookies" }), { code: "consent_wall", wall: "Your choices about cookies" });
  assert.deepEqual(refusalOf("consent_wall", { wall: "x".repeat(200) }).wall.length, 80);
  assert.deepEqual(refusalOf("consent_wall", {}), { code: "consent_wall", wall: "" });
  assert.deepEqual(refusalOf("not_visible", { wall: "Your choices about cookies" }), { code: "not_visible" });
  assert.deepEqual(refusalOf(undefined, null), { code: "page_unresponsive" });
});
