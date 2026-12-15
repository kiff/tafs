// Real jobs, batch 17: a library catalogue searched with a type chosen from a list, an order tracked from a button that
// sits outside its form (form="…"), a results list whose "Load more" fetches the next items, a filter form with a hidden
// category and a disabled field (the hidden one goes, the disabled one never), and a delivery quote with a speed chosen
// by radio. Each checks the extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the site got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const catalogue = `<h1>Library catalogue</h1><form method="get" action="/search">
  <label for="q">Search for</label><input id="q" name="q" type="search">
  <label for="t">Type</label><select id="t" name="type"><option value="books">Books</option><option value="films">Films</option><option value="music">Music</option></select>
  <button type="submit">Search</button></form>`;

const track = `<h1>Track an order</h1><form id="tf" method="get" action="/track">
  <label for="o">Order number</label><input id="o" name="order" type="text"></form>
  <p>Orders ship from Lyon.</p><button type="submit" form="tf">Track</button>`;

const results = `<h1>Lamps</h1><ul id="list"><li>Desk lamp</li><li>Floor lamp</li><li>Wall lamp</li></ul>
  <button id="more" type="button">Load more</button>
  <script>document.getElementById("more").addEventListener("click", async () => {
    const r = await fetch("/more?page=2"); const items = await r.json();
    for (const t of items) { const li = document.createElement("li"); li.textContent = t; document.getElementById("list").append(li); }
  });</script>`;

const filter = `<h1>Lamps</h1><form method="get" action="/filter">
  <input type="hidden" name="cat" value="lamps">
  <label for="mx">Highest price</label><input id="mx" name="max" type="number">
  <label for="mn">Lowest price</label><input id="mn" name="min" type="number" value="5" disabled>
  <button type="submit">Filter</button></form>`;

const quote = `<h1>Delivery quote</h1><form method="get" action="/quote">
  <label for="z">Postcode</label><input id="z" name="zip" type="text">
  <fieldset><legend>Speed</legend>
  <input id="s1" type="radio" name="speed" value="standard" checked><label for="s1">Standard</label>
  <input id="s2" type="radio" name="speed" value="express"><label for="s2">Express</label></fieldset>
  <button type="submit">Get a quote</button></form>`;

function answer(u) {
  const q = u.searchParams;
  switch (u.pathname) {
    case "/catalogue": return page("Library catalogue", catalogue);
    case "/search": return page("Results", `<h1>Results</h1><p>q=${q.get("q")} type=${q.get("type")}</p>`);
    case "/orders": return page("Track an order", track);
    case "/track": return page("Your order", `<h1>Your order</h1><p>order=${q.get("order")}</p>`);
    case "/lamps": return page("Lamps", results);
    case "/browse": return page("Lamps", filter);
    case "/filter": return page("Lamps", `<h1>Lamps</h1><p>${u.search}</p>`);
    case "/delivery": return page("Delivery quote", quote);
    case "/quote": return page("Quote", `<h1>Quote</h1><p>zip=${q.get("zip")} speed=${q.get("speed")}</p>`);
  }
  return null;
}

before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    const u = new URL(req.url, "https://x");
    if (u.pathname !== "/favicon.ico") asked.push(req.method + " shop.test " + req.url);
    if (req.method === "GET" && u.pathname === "/more") {
      return res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(["Reading lamp", "Clip lamp"]));
    }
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

test("a catalogue search: a word typed and a type chosen from the list go as the search, exactly", { skip }, async () => {
  const run = newRun("catalogue");
  asked.length = 0;
  let p = await open(run, "/catalogue");
  p = await fill(run, p, "Search for", "bees");
  const t = the(p, "Type", "fields");
  let r = await act(run, p, { kind: "select", ref: t.ref, value: "Films" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = await submit(run, r.page, "Search");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/search"), ["GET shop.test /search?q=bees&type=films"]);
  assert.match(r.page.text, /q=bees type=films/);
});

test("a Track button outside its form (form=\"tf\") submits that form: the order number goes, nothing else", { skip }, async () => {
  const run = newRun("track");
  asked.length = 0;
  let p = await open(run, "/orders");
  p = await fill(run, p, "Order number", "A-1042");
  const b = the(p, "Track", "controls");
  assert.equal(b.submits, true, "a button whose form attribute names a form submits it: " + JSON.stringify(b));
  const r = await submit(run, p, "Track");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/track"), ["GET shop.test /track?order=A-1042"]);
});

test("Load more fetches the next items from the same site, and the new read shows them", { skip }, async () => {
  const run = newRun("more");
  asked.length = 0;
  const p = await open(run, "/lamps");
  const m = the(p, "Load more", "controls");
  const r = await act(run, p, { kind: "click", ref: m.ref, label: m.label });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/more"), ["GET shop.test /more?page=2"]);
  const read = await send({ op: "read_page", run });
  assert.equal(read.ok, true, JSON.stringify(read.error));
  assert.match(JSON.stringify(read.page.tree || read.page.text), /Clip lamp/);
});

test("a filter: the hidden category goes with the price typed, and the disabled field never does", { skip }, async () => {
  const run = newRun("filter");
  asked.length = 0;
  let p = await open(run, "/browse");
  p = await fill(run, p, "Highest price", "40");
  const r = await submit(run, p, "Filter");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/filter"), ["GET shop.test /filter?cat=lamps&max=40"]);
});

test("a delivery quote: a postcode and Express chosen by radio go as the quote", { skip }, async () => {
  const run = newRun("quote");
  asked.length = 0;
  let p = await open(run, "/delivery");
  p = await fill(run, p, "Postcode", "75011");
  const e = the(p, "Express", "fields");
  let r = await act(run, p, { kind: "check", ref: e.ref, value: "checked" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = await submit(run, r.page, "Get a quote");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/quote"), ["GET shop.test /quote?zip=75011&speed=express"]);
});
