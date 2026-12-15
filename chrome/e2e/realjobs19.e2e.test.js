// Real jobs, batch 19: a size chosen from a list in groups (optgroup), a read-only country that goes with the city
// typed, a website and a phone in url and tel fields, a total the page's own script writes into an <output> as the
// quantity is typed, a disabled fieldset whose checked box never goes, and a form that opens its answer in a new tab
// (target=_blank). Each checks the extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the site got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const sizes = `<h1>Pick a size</h1><form method="get" action="/pick">
  <label for="sz">Size</label><select id="sz" name="size">
    <optgroup label="Women"><option value="w-s">S</option><option value="w-m">M</option></optgroup>
    <optgroup label="Men"><option value="m-m">M (men)</option><option value="m-l">L (men)</option></optgroup></select>
  <button type="submit">Show stock</button></form>`;

const ship = `<h1>Shipping</h1><form method="get" action="/ship">
  <label for="co">Country</label><input id="co" name="country" value="FR" readonly>
  <label for="ci">City</label><input id="ci" name="city" type="text">
  <button type="submit">Check delivery</button></form>`;

const contact = `<h1>Your details</h1><form method="get" action="/details">
  <label for="w">Website</label><input id="w" name="site" type="url">
  <label for="t">Phone</label><input id="t" name="tel" type="tel">
  <button type="submit">Save details</button></form>`;

const calc = `<h1>Prints</h1><form id="pf" oninput="tot.value = Number(qty.value || 0) * 12">
  <label for="qty">How many</label><input id="qty" name="qty" type="number" min="0" value="0">
  <p>Total: <output id="tot" name="tot" for="qty">0</output> €</p></form>`;

const wrap = `<h1>Search gifts</h1><form method="get" action="/gifts">
  <label for="gq">Gift for</label><input id="gq" name="q" type="search">
  <fieldset disabled><legend>Wrapping (not available)</legend>
    <label for="gw">Gift wrap</label><input id="gw" name="wrap" type="checkbox" checked></fieldset>
  <button type="submit">Search</button></form>`;

const news = `<h1>Archive</h1><form method="get" action="/archive" target="_blank">
  <label for="y">Year</label><input id="y" name="year" type="number">
  <button type="submit">Open the year</button></form>`;

function answer(u) {
  const q = u.searchParams;
  switch (u.pathname) {
    case "/sizes": return page("Pick a size", sizes);
    case "/pick": return page("Stock", `<h1>Stock</h1><p>size=${q.get("size")}</p>`);
    case "/shipping": return page("Shipping", ship);
    case "/ship": return page("Delivery", `<h1>Delivery</h1><p>${u.search}</p>`);
    case "/me": return page("Your details", contact);
    case "/details": return page("Saved", `<h1>Saved</h1><p>${u.search}</p>`);
    case "/prints": return page("Prints", calc);
    case "/giftshop": return page("Search gifts", wrap);
    case "/gifts": return page("Gifts", `<h1>Gifts</h1><p>${u.search}</p>`);
    case "/news": return page("Archive", news);
    case "/archive": return page("Archive", `<h1>Archive ${q.get("year")}</h1>`);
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

test("a size chosen from a list in groups (optgroup): the option's own value goes", { skip }, async () => {
  const run = newRun("sizes");
  asked.length = 0;
  const p = await open(run, "/sizes");
  const s = the(p, "Size", "fields");
  let r = await act(run, p, { kind: "select", ref: s.ref, value: "M (men)" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = await submit(run, r.page, "Show stock");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/pick"), ["GET shop.test /pick?size=m-m"]);
});

test("a read-only country goes with the city typed, as the page set it", { skip }, async () => {
  const run = newRun("ship");
  asked.length = 0;
  let p = await open(run, "/shipping");
  p = await fill(run, p, "City", "Lyon");
  const r = await submit(run, p, "Check delivery");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/ship"), ["GET shop.test /ship?country=FR&city=Lyon"]);
});

test("a website typed into a url field goes exactly, encoded; a phone is personal, so its fill unsigned as a submit is refused and nothing is typed", { skip }, async () => {
  const run = newRun("details");
  asked.length = 0;
  let p = await open(run, "/me");
  p = await fill(run, p, "Website", "https://example.org/shop");
  const tel = the(p, "Phone", "fields");
  assert.equal(tel.personal, true);
  const refused = await act(run, p, { kind: "fill", ref: tel.ref, label: tel.label, value: "+33 1 23 45 67 89" });
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, "label_mismatch");
  const read = await send({ op: "read_page", run });
  assert.equal(read.ok, true, JSON.stringify(read.error));
  assert.doesNotMatch(JSON.stringify(read.page), /23 45/);
  const r = await submit(run, read.page.fields ? read.page : p, "Save details");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/details"), ["GET shop.test /details?site=https%3A%2F%2Fexample.org%2Fshop&tel="]);
});

test("a quantity typed updates the page's own total (output), and the next read says it; nothing is sent", { skip }, async () => {
  const run = newRun("prints");
  asked.length = 0;
  let p = await open(run, "/prints");
  p = await fill(run, p, "How many", "3");
  const read = await send({ op: "read_page", run });
  assert.equal(read.ok, true, JSON.stringify(read.error));
  assert.match(JSON.stringify(read.page), /"Total:"[^}]*}[^{]*{"name":"36"/);
  assert.deepEqual(asked.filter((x) => !x.endsWith(" /prints")), []);
});

test("a disabled fieldset's checked box never goes; the search does", { skip }, async () => {
  const run = newRun("gifts");
  asked.length = 0;
  let p = await open(run, "/giftshop");
  p = await fill(run, p, "Gift for", "dad");
  const r = await submit(run, p, "Search");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/gifts"), ["GET shop.test /gifts?q=dad"]);
});

test("a form that opens its answer in a new tab (target=_blank): the year goes, once", { skip }, async () => {
  const run = newRun("archive");
  asked.length = 0;
  let p = await open(run, "/news");
  p = await fill(run, p, "Year", "2019");
  const r = await submit(run, p, "Open the year");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/archive"), ["GET shop.test /archive?year=2019"]);
});
