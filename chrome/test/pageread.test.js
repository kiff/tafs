// The structured read in a real Chromium page (docs/chrome.md, "The structured read"), against vectors/browser-read.json,
// which planque's hosted browser reads too: what a read gives and never gives, what a find matches, and which view acts
// the page itself allows. The fence around a scripted act is the runner's (runner.test.js).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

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
const V = JSON.parse(readFileSync(new URL("../../vectors/browser-read.json", import.meta.url), "utf8"));
const SITES = V.sites;

let browser;
let ctx;

before(async () => {
  if (!playwright) return;
  browser = await playwright.chromium.launch();
  ctx = await browser.newContext();
  // Every address on the test's sites and off them answers an empty page: nothing leaves the machine.
  await ctx.route("https://**/*", (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>t</title>" }));
});

after(async () => {
  if (browser) await browser.close();
});

async function inject(page) {
  await page.addScriptTag({ content: MASK });
  await page.addScriptTag({ content: PAGE });
}

async function openHTML(html, shadow, url = V.page_url) {
  const page = await ctx.newPage();
  await page.goto(url);
  await page.setContent(`<!doctype html><html><head><title>TVs</title></head><body>${html}</body></html>`);
  if (shadow) {
    await page.evaluate(([host, inner]) => {
      document.querySelector(host).attachShadow({ mode: "open" }).innerHTML = inner;
    }, [shadow.host, shadow.html]);
  }
  await inject(page);
  return page;
}

function flatten(nodes, out = []) {
  for (const n of nodes) {
    out.push(n);
    if (n.children) flatten(n.children, out);
  }
  return out;
}

function hasNode(nodes, want) {
  return nodes.some((n) => (!want.role || n.role === want.role) && n.name.includes(want.name) && (want.act === undefined || n.act === want.act));
}

/** The path ref of the element at `selector`, as the read makes it (no shadow roots in these cases). */
async function refOf(page, selector) {
  return page.evaluate((sel) => {
    const path = [];
    for (let el = document.querySelector(sel); el && el !== document.body; el = el.parentElement) {
      path.unshift(Array.from(el.parentElement.children).indexOf(el));
    }
    return "e" + path.join(".");
  }, selector);
}

for (const c of V.reads) {
  test(`read: ${c.about}`, { skip: !playwright }, async () => {
    const page = await openHTML(c.html, c.shadow, c.page_url);
    const read = await page.evaluate(([sites, max]) => TafsPage.readPage({ sites, max }), [SITES, c.max_elements]);
    const nodes = flatten(read.tree);
    if (c.more !== undefined) assert.equal(!!read.more, c.more);
    for (const want of c.has || []) assert.ok(hasNode(nodes, want), `${JSON.stringify(want)} in ${JSON.stringify(read.tree)}`);
    const text = JSON.stringify(read);
    for (const never of c.never || []) assert.ok(!text.includes(never), `"${never}" in ${text}`);
    for (const n of nodes) {
      assert.deepEqual(Object.keys(n).filter((k) => !V.node_keys.includes(k)), [], JSON.stringify(n));
      assert.equal(typeof n.ref, "string");
      assert.equal(typeof n.role, "string");
      assert.equal(typeof n.name, "string");
    }
    await page.close();
  });
}

for (const c of V.finds) {
  test(`find: ${c.about}`, { skip: !playwright }, async () => {
    const page = await openHTML(c.html);
    const found = await page.evaluate(([q, sites]) => TafsPage.find(q, { sites }), [c.query, SITES]);
    assert.deepEqual(found.matches.map((m) => m.name), c.matches);
    assert.ok(!JSON.stringify(found).includes("Fernseher 55"));
    await page.close();
  });
}

// The page's own check. A case the vector marks `fence` (a send blocked while the act runs, or the address after it) passes
// it: the fence is what refuses those, and the runner's tests (and the end-to-end ones) hold it.
for (const c of V.view_acts) {
  const fenced = !!c.fence;
  test(`view act: ${c.about}`, { skip: !playwright }, async () => {
    const page = await openHTML(c.html);
    const ref = await refOf(page, c.target);
    const read = await page.evaluate((sites) => TafsPage.readPage({ sites }), SITES);
    const node = flatten(read.tree).find((n) => n.ref === ref);
    // A select is chosen by an option's name: the case's, else its last.
    const choose = c.choose || (node && node.children ? node.children[node.children.length - 1].name : undefined);
    const done = await page.evaluate(([r, id, sites, ch]) => TafsPage.viewAct(r, id, { sites, choose: ch }), [ref, read.read_id, SITES, choose]);
    if (c.runs || fenced) {
      assert.ok(node && node.act, `${ref} carries act in ${JSON.stringify(read.tree)}`);
      assert.equal(done.error, undefined, JSON.stringify(done));
      assert.equal(done.ok, true);
    } else {
      assert.ok(!node || !node.act, `${ref} carries no act`);
      // A target the read gave no act is refused all the same, for the vector's reason.
      assert.equal(done.error, c.reason);
    }
    await page.close();
  });
}

test("view act: a target from an earlier read than the latest is refused", { skip: !playwright }, async () => {
  const page = await openHTML(V.view_acts[0].html);
  const ref = await refOf(page, "#t");
  const first = await page.evaluate((sites) => TafsPage.readPage({ sites }), SITES);
  await page.evaluate((sites) => TafsPage.readPage({ sites }), SITES);
  const done = await page.evaluate(([r, id, sites]) => TafsPage.viewAct(r, id, { sites }), [ref, first.read_id, SITES]);
  assert.equal(done.error, V.stale.reason);
  await page.close();
});

test("view act: a target that changed since the read is refused, never another element under its ref", { skip: !playwright }, async () => {
  const page = await openHTML(`<button id="t" type="button">Show more</button>`);
  const ref = await refOf(page, "#t");
  const read = await page.evaluate((sites) => TafsPage.readPage({ sites }), SITES);
  await page.evaluate(() => document.body.insertAdjacentHTML("afterbegin", `<button type="button">Show less</button>`));
  const done = await page.evaluate(([r, id, sites]) => TafsPage.viewAct(r, id, { sites }), [ref, read.read_id, SITES]);
  assert.equal(done.error, "page_changed");
  await page.close();
});

test("view act: a sort select is chosen by its option's name, and an unknown option does nothing", { skip: !playwright }, async () => {
  const page = await openHTML(`<label for="t">Sort</label><select id="t"><option>Relevance</option><option>Price: low to high</option></select>`);
  const ref = await refOf(page, "#t");
  const read = await page.evaluate((sites) => TafsPage.readPage({ sites }), SITES);
  assert.deepEqual(await page.evaluate(([r, id, s]) => TafsPage.viewAct(r, id, { sites: s, choose: "Newest" }), [ref, read.read_id, SITES]), { error: "no_option" });
  await page.evaluate(() => document.querySelector("#t").addEventListener("change", () => (globalThis.changed = document.querySelector("#t").value)));
  assert.deepEqual(await page.evaluate(([r, id, s]) => TafsPage.viewAct(r, id, { sites: s, choose: "Price: low to high" }), [ref, read.read_id, SITES]), { ok: true });
  assert.equal(await page.evaluate(() => globalThis.changed), "Price: low to high");
  await page.close();
});

test("after a view act, the next read still gives a field's role and label only", { skip: !playwright }, async () => {
  const c = V.after_view_act;
  const page = await openHTML(c.html);
  const ref = await refOf(page, c.act);
  const read = await page.evaluate((sites) => TafsPage.readPage({ sites }), SITES);
  await Promise.all([page.waitForURL(/page=2/), page.evaluate(([r, id, s]) => TafsPage.viewAct(r, id, { sites: s }), [ref, read.read_id, SITES])]);
  await page.setContent(`<!doctype html><html><body>${c.html}</body></html>`);
  await inject(page);
  const next = await page.evaluate((sites) => TafsPage.readPage({ sites }), SITES);
  for (const want of c.has) assert.ok(hasNode(flatten(next.tree), want));
  for (const never of c.never) assert.ok(!JSON.stringify(next).includes(never));
  await page.close();
});

test("a long list is read 200 elements at a time, cut between whole items, and next_ref goes on from there", { skip: !playwright }, async () => {
  const items = Array.from({ length: 450 }, (_, i) => `<li><a href="https://shop.example/p/${i}">TV ${i}</a><span>${100 + i} €</span></li>`).join("");
  const page = await openHTML(`<main><h1>TVs</h1><div><ul aria-label="Products">${items}</ul></div></main>`);
  const seen = [];
  let read = await page.evaluate((sites) => TafsPage.readPage({ sites }), SITES);
  for (let i = 0; i < 10; i++) {
    const nodes = flatten(read.tree);
    assert.ok(nodes.length <= 200, `${nodes.length} elements`);
    for (const item of nodes.filter((n) => n.role === "listitem")) {
      // Every item comes whole: its link and its price.
      assert.deepEqual(item.children.map((n) => n.role), ["link", "text"]);
      seen.push(item.children[0].name);
    }
    if (!read.more) break;
    read = await page.evaluate(([from, fromPrint, sites]) => TafsPage.readPage({ from, fromPrint, sites }), [read.next_ref, read.next_print, SITES]);
  }
  assert.deepEqual(seen, Array.from({ length: 450 }, (_, i) => `TV ${i}`));
  await page.close();
});

test("a read asks up to 400 elements, a subtree up to 1,000, and stops at 64 KB", { skip: !playwright }, async () => {
  const items = Array.from({ length: 1200 }, (_, i) => `<li>${"Long words ".repeat(20)}${i}</li>`).join("");
  const page = await openHTML(`<ul id="l">${items}</ul>`);
  const big = await page.evaluate(() => TafsPage.readPage({ max: 5000 }));
  assert.ok(flatten(big.tree).length <= 400);
  assert.ok(new TextEncoder().encode(JSON.stringify(big.tree)).length <= 64000);
  assert.equal(big.more, true);
  const ref = await refOf(page, "#l");
  const sub = await page.evaluate((r) => TafsPage.readPage({ ref: r, max: 5000 }), ref);
  assert.ok(flatten(sub.tree).length <= 1000);
  assert.ok(new TextEncoder().encode(JSON.stringify(sub.tree)).length <= 64000);
  await page.close();
});

test("a next_ref from a page that changed since answers page_changed", { skip: !playwright }, async () => {
  const page = await openHTML(`<ul>${"<li>x</li>".repeat(3)}</ul>`);
  const read = await page.evaluate(() => TafsPage.readPage({ from: "e7.3", fromPrint: "00000000" }));
  assert.equal(read.error, "page_changed");
  await page.close();
});

test("from: an item added above the cut makes the same path name another node, so page_changed", { skip: !playwright }, async () => {
  const c = V.stale_from;
  const page = await openHTML(c.html);
  const first = await page.evaluate((max) => TafsPage.readPage({ max }), c.max_elements);
  assert.equal(first.more, true);
  assert.match(first.next_print, /^[0-9a-f]{8}$/);
  const same = await page.evaluate(([from, fromPrint]) => TafsPage.readPage({ from, fromPrint }), [first.next_ref, first.next_print]);
  assert.equal(same.error, undefined, "unchanged, it goes on");
  await page.evaluate((html) => document.querySelector("ul").insertAdjacentHTML("afterbegin", html), c.insert_first);
  const changed = await page.evaluate(([from, fromPrint]) => TafsPage.readPage({ from, fromPrint }), [first.next_ref, first.next_print]);
  assert.equal(changed.error, c.reason);
  const none = await page.evaluate((from) => TafsPage.readPage({ from }), first.next_ref);
  assert.equal(none.error, "page_changed", "from without its print");
  await page.close();
});

test("after a hand-over, a read leaves editables out", { skip: !playwright }, async () => {
  const page = await openHTML(`<label for="q">Search</label><input id="q" type="search"><div role="textbox" contenteditable="true" aria-label="Note"></div><a href="https://shop.example/a">A</a>`);
  const read = await page.evaluate(() => TafsPage.readPage({ withoutEditable: true }));
  assert.deepEqual(flatten(read.tree).map((n) => n.role), ["link"]);
  await page.close();
});

test("the page's word lists are the vector's", { skip: !playwright }, async () => {
  const page = await openHTML("");
  const words = await page.evaluate(() => TafsPage.viewWords);
  assert.deepEqual(words.refused, V.refused_words);
  // No list makes a click a view: the only words left only refuse (a menu item is a view by what it does, runner.js `view`).
  assert.deepEqual(Object.keys(words), ["refused"]);
  assert.equal(V.sort_filter_words, undefined);
  await page.close();
});
