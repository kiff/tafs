// Real jobs, batch 24: a hidden field the page set (it goes, in the form's order), a named button (its name and value go),
// a field outside the form that names it (it goes, in the page's order), a disabled field (it never goes), a button
// with its own address (the form goes there), and a read-only field (its value goes as the page set it). Each checks
// the extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the site got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const hidden = `<h1>Summer sale</h1><form method="get" action="/b">
  <input type="hidden" name="ref" value="summer">
  <label for="q">Search the sale</label><input id="q" name="q">
  <button type="submit">Search</button></form>`;

const named = `<h1>Find a hat</h1><form method="get" action="/find">
  <label for="q">Words</label><input id="q" name="q">
  <button type="submit" name="go" value="search">Find</button></form>`;

const outside = `<h1>Track a parcel</h1><form id="t" method="get" action="/track">
  <label for="n">Parcel number</label><input id="n" name="parcel">
  <button type="submit">Track</button></form>
  <label for="z">Postcode</label><input id="z" name="zip" form="t">`;

const disabled = `<h1>Basket offers</h1><form method="get" action="/offers">
  <label for="p">Old code</label><input id="p" name="promo" value="SPRING10" disabled>
  <label for="s">Shoe size</label><input id="s" name="size">
  <button type="submit">Show offers</button></form>`;

const quick = `<h1>Jumpers</h1><form method="get" action="/full">
  <label for="q">Words</label><input id="q" name="q">
  <button type="submit" formaction="/quick">Quick look</button></form>`;

const readonly = `<h1>Price in euros</h1><form method="get" action="/convert">
  <label for="c">Currency</label><input id="c" name="cur" value="EUR" readonly>
  <label for="a">Amount</label><input id="a" name="amount">
  <button type="submit">Convert</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/sale": return page("Summer sale", hidden);
    case "/hat": return page("Find a hat", named);
    case "/parcel": return page("Track a parcel", outside);
    case "/basket": return page("Basket offers", disabled);
    case "/jumpers": return page("Jumpers", quick);
    case "/euros": return page("Price in euros", readonly);
    case "/b":
    case "/find":
    case "/track":
    case "/offers":
    case "/quick":
    case "/full":
    case "/convert":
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

async function job(name, path, fills, button) {
  const run = newRun(name);
  asked.length = 0;
  let p = await open(run, path);
  for (const [label, value] of fills) p = await fill(run, p, label, value);
  const r = await submit(run, p, button);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return p;
}

test("a hidden field the page set goes with the form, in its order", { skip }, async () => {
  await job("sale", "/sale", [["Search the sale", "sandals"]], "Search");
  assert.deepEqual(got("/b"), ["GET shop.test /b?ref=summer&q=sandals"]);
});

test("a named button: its name and value go with the form", { skip }, async () => {
  await job("hat", "/hat", [["Words", "straw hat"]], "Find");
  assert.deepEqual(got("/find"), ["GET shop.test /find?q=straw+hat&go=search"]);
});

test("a field outside the form that names it goes, in the page's order", { skip }, async () => {
  await job("parcel", "/parcel", [["Postcode", "59000"], ["Parcel number", "KX4471"]], "Track");
  assert.deepEqual(got("/track"), ["GET shop.test /track?parcel=KX4471&zip=59000"]);
});

test("a disabled field never goes", { skip }, async () => {
  const p = await job("basket", "/basket", [["Shoe size", "42"]], "Show offers");
  assert.equal(the(p, "Old code", "fields").disabled, true);
  assert.deepEqual(got("/offers"), ["GET shop.test /offers?size=42"]);
});

test("a button with its own address sends the form there", { skip }, async () => {
  await job("jumpers", "/jumpers", [["Words", "cardigan"]], "Quick look");
  assert.deepEqual(got("/quick"), ["GET shop.test /quick?q=cardigan"]);
  assert.deepEqual(got("/full"), []);
});

test("a read-only field goes as the page set it", { skip }, async () => {
  await job("euros", "/euros", [["Amount", "120"]], "Convert");
  assert.deepEqual(got("/convert"), ["GET shop.test /convert?cur=EUR&amount=120"]);
});
