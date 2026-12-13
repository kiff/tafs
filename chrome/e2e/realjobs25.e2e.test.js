// Real jobs, batch 25: checkboxes (only the checked one goes, as "on" without a value), radios (only the chosen one),
// a multiple select (each chosen option, in order), a disabled fieldset with a nameless field (neither goes), a
// textarea's line breaks (sent as CRLF), and a `_charset_` field (it goes as UTF-8). Each checks the extension's own
// half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the site got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const boxes = `<h1>Gift options</h1><form method="get" action="/gift">
  <label for="m">Message</label><input id="m" name="msg">
  <input type="checkbox" id="w" name="wrap" checked><label for="w">Gift wrap</label>
  <input type="checkbox" id="n" name="news" value="yes"><label for="n">Newsletter</label>
  <button type="submit">Save</button></form>`;

const radios = `<h1>Delivery</h1><form method="get" action="/ship">
  <label for="pc">Postcode</label><input id="pc" name="pc">
  <input type="radio" id="h" name="ship" value="home"><label for="h">Home</label>
  <input type="radio" id="k" name="ship" value="pickup" checked><label for="k">Pickup point</label>
  <button type="submit">Continue</button></form>`;

const colours = `<h1>Filter</h1><form method="get" action="/filter">
  <label for="c">Colours</label><select id="c" name="col" multiple>
    <option value="red" selected>Red</option><option value="green">Green</option><option value="blue" selected>Blue</option>
  </select>
  <label for="w">Words</label><input id="w" name="q">
  <button type="submit">Filter</button></form>`;

const fieldset = `<h1>Returns</h1><form method="get" action="/returns">
  <fieldset disabled><legend>Old order</legend><label for="o">Old number</label><input id="o" name="old" value="A-1"></fieldset>
  <label for="r">Order number</label><input id="r" name="order">
  <label for="x">Notes (not sent)</label><input id="x" value="kept here">
  <button type="submit">Find</button></form>`;

const note = `<h1>Note to the shop</h1><form method="get" action="/note">
  <label for="t">Note</label><textarea id="t" name="note"></textarea>
  <button type="submit">Send note</button></form>`;

const charset = `<h1>Search</h1><form method="get" action="/s">
  <input type="hidden" name="_charset_">
  <label for="q">Search for</label><input id="q" name="q">
  <button type="submit">Go</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/gifts": return page("Gift options", boxes);
    case "/delivery": return page("Delivery", radios);
    case "/colours": return page("Filter", colours);
    case "/return": return page("Returns", fieldset);
    case "/write": return page("Note to the shop", note);
    case "/search": return page("Search", charset);
    case "/gift":
    case "/ship":
    case "/filter":
    case "/returns":
    case "/note":
    case "/s":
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

test("only the checked checkbox goes, as on without a value", { skip }, async () => {
  await job("gift", "/gifts", [["Message", "happy birthday"]], "Save");
  assert.deepEqual(got("/gift"), ["GET shop.test /gift?msg=happy+birthday&wrap=on"]);
});

test("only the chosen radio goes", { skip }, async () => {
  await job("delivery", "/delivery", [["Postcode", "59000"]], "Continue");
  assert.deepEqual(got("/ship"), ["GET shop.test /ship?pc=59000&ship=pickup"]);
});

test("a multiple select sends each chosen option, in order", { skip }, async () => {
  await job("colours", "/colours", [["Words", "scarf"]], "Filter");
  assert.deepEqual(got("/filter"), ["GET shop.test /filter?col=red&col=blue&q=scarf"]);
});

test("a disabled fieldset's fields and a nameless field never go", { skip }, async () => {
  await job("returns", "/return", [["Order number", "B-22"]], "Find");
  assert.deepEqual(got("/returns"), ["GET shop.test /returns?order=B-22"]);
});

test("a textarea's line breaks go as CRLF", { skip }, async () => {
  await job("note", "/write", [["Note", "leave it\nat the door"]], "Send note");
  assert.deepEqual(got("/note"), ["GET shop.test /note?note=leave+it%0D%0Aat+the+door"]);
});

test("a _charset_ field goes as UTF-8", { skip }, async () => {
  await job("charset", "/search", [["Search for", "café"]], "Go");
  assert.deepEqual(got("/s"), ["GET shop.test /s?_charset_=UTF-8&q=caf%C3%A9"]);
});
