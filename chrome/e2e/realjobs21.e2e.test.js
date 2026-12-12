// Real jobs, batch 21: a box ticked then unticked (nothing of it goes), a quantity typed into a number field, a search
// typed key by key ending in a line break (Enter in a one-line field: the search goes, said as a submit), a field the page
// carries itself (hidden) going with the typed one, a field the page disables staying home, and a page with two forms
// where only the pressed button's form goes. Each checks the extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the site got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const wrap = `<h1>Your basket</h1><form method="get" action="/basket">
  <label><input type="checkbox" name="wrap" value="yes"> Gift wrap</label>
  <button type="submit">Update basket</button></form>`;

const qty = `<h1>Desk lamp</h1><form method="get" action="/add">
  <label for="q">Quantity</label><input id="q" name="qty" type="number" min="1" max="9" value="1">
  <button type="submit">Add to list</button></form>`;

const find = `<h1>Search the shop</h1><form method="get" action="/search">
  <label for="s">Search</label><input id="s" name="q" type="search">
  <button type="submit">Search</button></form>`;

const carried = `<h1>Help</h1><form method="get" action="/help">
  <input type="hidden" name="from" value="footer">
  <label for="t">Topic</label><input id="t" name="topic">
  <button type="submit">Find help</button></form>`;

const disabled = `<h1>Returns</h1><form method="get" action="/returns">
  <label for="o">Order</label><input id="o" name="order">
  <label for="r">Reason</label><input id="r" name="reason" value="late" disabled>
  <button type="submit">Look up</button></form>`;

const two = `<h1>Store</h1>
  <form method="get" action="/near"><label for="z">Postcode</label><input id="z" name="zip"><button type="submit">Find nearby</button></form>
  <form method="get" action="/track"><label for="n">Tracking number</label><input id="n" name="n"><button type="submit">Track</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/cart": return page("Your basket", wrap);
    case "/lamp": return page("Desk lamp", qty);
    case "/find": return page("Search the shop", find);
    case "/contact": return page("Help", carried);
    case "/return": return page("Returns", disabled);
    case "/store": return page("Store", two);
    case "/basket":
    case "/add":
    case "/search":
    case "/help":
    case "/returns":
    case "/near":
    case "/track":
      return page("Done", `<h1>Done</h1><p>${u.search}</p>`);
  }
  return null;
}

before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    const u = new URL(req.url, "https://x");
    if (u.pathname !== "/favicon.ico") asked.push(req.method + " shop.test " + req.url);
    const body = req.method === "GET" ? answer(u) : null;
    if (!body) return res.writeHead(404, { "content-type": "text/plain" }).end("not found");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(body);
  });
});

after(async () => {
  if (h) await h.close();
});

const send = (fields) => h.planque.sendStep(fields);
const the = (p, label, kind) => {
  const x = (p[kind] || []).find((e) => e.label === label);
  if (!x) throw new Error(`no ${kind} labelled ${JSON.stringify(label)} in ${JSON.stringify(p[kind])}`);
  return x;
};
async function open(run, path) {
  const r = await send({ op: "open", run, url: h.sites.url("shop.test", path) });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r.page;
}
const act = (run, p, a) => send({ op: "act", run, read_id: p.read_id, act: a });
const got = (path) => asked.filter((x) => x.split(" ")[2].split("?")[0] === path);
async function fill(run, p, label, value) {
  const f = the(p, label, "fields");
  const r = await act(run, p, { kind: "fill", ref: f.ref, label: f.label, value });
  assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
  return r.page;
}
async function submit(run, p, label) {
  const b = the(p, label, "controls");
  return act(run, p, { kind: "click", ref: b.ref, label: b.label, submits: true, form: b.form });
}

test("a box ticked then unticked: nothing of it goes", { skip }, async () => {
  const run = newRun("wrap");
  asked.length = 0;
  const p = await open(run, "/cart");
  const box = the(p, "Gift wrap", "fields");
  let r = await act(run, p, { kind: "check", ref: box.ref, value: "checked" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = await act(run, r.page, { kind: "check", ref: box.ref, value: "unchecked" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = await submit(run, r.page, "Update basket");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  // A form with nothing to send still sends its "?", as browsers do.
  assert.deepEqual(got("/basket"), ["GET shop.test /basket?"]);
});

test("a quantity typed into a number field replaces the page's own value", { skip }, async () => {
  const run = newRun("qty");
  asked.length = 0;
  let p = await open(run, "/lamp");
  p = await fill(run, p, "Quantity", "3");
  const r = await submit(run, p, "Add to list");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/add"), ["GET shop.test /add?qty=3"]);
});

test("a search typed key by key ending in a line break is Enter in a one-line field: said as a submit, the search goes once", { skip }, async () => {
  const run = newRun("search");
  asked.length = 0;
  const p = await open(run, "/find");
  const s = the(p, "Search", "fields");
  // Not said as a submit: refused, and nothing goes.
  let r = await act(run, p, { kind: "fill", ref: s.ref, label: s.label, value: "desk lamp\n", keys: true });
  assert.equal(r.ok, false, "a line break into a search field ran without saying it submits");
  assert.deepEqual(got("/search"), []);
  const fresh = await open(run, "/find");
  const s2 = the(fresh, "Search", "fields");
  r = await act(run, fresh, { kind: "fill", ref: s2.ref, label: s2.label, value: "desk lamp\n", keys: true, submits: true, form: s2.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/search"), ["GET shop.test /search?q=desk+lamp"]);
});

test("a field the page carries itself (hidden) goes with the typed one", { skip }, async () => {
  const run = newRun("help");
  asked.length = 0;
  let p = await open(run, "/contact");
  assert.equal((p.fields || []).some((f) => f.label === "from" || f.name === "from"), false, "a hidden field was read as one to fill");
  p = await fill(run, p, "Topic", "refund");
  const r = await submit(run, p, "Find help");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/help"), ["GET shop.test /help?from=footer&topic=refund"]);
});

test("a field the page disables stays home", { skip }, async () => {
  const run = newRun("returns");
  asked.length = 0;
  let p = await open(run, "/return");
  p = await fill(run, p, "Order", "A-1042");
  const r = await submit(run, p, "Look up");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/returns"), ["GET shop.test /returns?order=A-1042"]);
});

test("two forms on one page: only the pressed button's form goes", { skip }, async () => {
  const run = newRun("store");
  asked.length = 0;
  let p = await open(run, "/store");
  p = await fill(run, p, "Postcode", "59000");
  p = await fill(run, p, "Tracking number", "TRK77");
  const r = await submit(run, p, "Track");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/track"), ["GET shop.test /track?n=TRK77"]);
  assert.deepEqual(got("/near"), []);
});
