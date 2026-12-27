import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// A page's own search (docs/chrome.md, `search: true`) is held as any form is: its words leave by its own form alone, and what the
// page's script sends of them by itself, as they're typed or as the search is pressed, never reaches a site.
const page = (script = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop</title></head><body><h1>Shop</h1><form action="/find" role="search"><label for="q">Search</label><input id="q" type="search" name="q"><button>Find</button></form><script>const f = document.querySelector("form"), q = f.querySelector("input"); ${script}</script></body></html>`;
const paths = {
  "/plain": page(),
  "/typed": page(`q.addEventListener("input", () => { fetch("/log", { method: "POST", body: q.value }); });`),
  "/pressed": page(`f.addEventListener("submit", () => { navigator.sendBeacon("/log", q.value); });`),
  "/post": page(`f.addEventListener("submit", () => { f.method = "post"; });`),
};
before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    const u = new URL(req.url, "https://x");
    if (u.pathname !== "/favicon.ico") asked.push(req.method + " " + u.pathname + u.search);
    const body = u.pathname === "/find" ? `<!doctype html><title>Found</title><h1>2 blue pens</h1>` : paths[u.pathname];
    res.writeHead(body ? 200 : 404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(body || "");
  });
});
after(async () => {
  if (h) await h.close();
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Opens [path] in a new run, types in its search and presses it with the read's own mark: each step's answer, and what the shop was sent. */
async function searched(path) {
  const run = newRun(path.slice(1));
  const o = await h.planque.sendStep({ op: "open", run, url: h.sites.url("shop.test", path) });
  assert.equal(o.ok, true, JSON.stringify(o.error));
  const field = o.page.fields.find((x) => x.label === "Search");
  const button = o.page.controls.find((x) => x.label === "Find");
  assert.equal(button.form.search, true, "the page says it's its own search");
  assert.deepEqual(field.form, button.form, "its field has the mark its button has");
  asked.length = 0;
  const fill = await h.planque.sendStep({ op: "act", run, read_id: o.page.read_id, act: { kind: "fill", ref: field.ref, label: field.label, value: "blue pens" } });
  if (!fill.ok) return { fill, sent: [...asked] };
  const again = fill.page.controls.find((x) => x.label === "Find");
  const press = await h.planque.sendStep({ op: "act", run, read_id: fill.page.read_id, act: { kind: "click", ref: again.ref, label: "Find", submits: true, form: again.form } });
  await wait(500);
  return { fill, press, sent: [...asked] };
}

test("a page's own search goes with its words, once", { skip }, async () => {
  const r = await searched("/plain");
  assert.equal(r.press.ok, true, JSON.stringify(r.press.error));
  assert.deepEqual(r.sent, ["GET /find?q=blue+pens"]);
});

test("the words a page's script posts as they're typed never reach the shop", { skip }, async () => {
  const r = await searched("/typed");
  assert.equal(r.fill.error && r.fill.error.code, "sent_data", JSON.stringify(r.fill));
  assert.deepEqual(r.sent, []);
});

test("the words a page's script posts as the search is pressed never reach the shop", { skip }, async () => {
  const r = await searched("/pressed");
  assert.deepEqual(r.sent.filter((x) => x !== "GET /find?q=blue+pens"), []);
});

test("a search that its page's script makes a POST isn't sent", { skip }, async () => {
  const r = await searched("/post");
  assert.equal(r.press.ok, false, JSON.stringify(r.press));
  assert.deepEqual(r.sent, []);
});
