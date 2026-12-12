// Real jobs, batch 23: an option with no value of its own (its text goes), a form whose address carries a query (a GET
// replaces it with the form's fields), a form with no address (it goes to the page's own), two typed fields of one name
// (both go, in the page's order), a slider set to a value (it goes as set), and a note with a tab and leading spaces in a
// text area (it goes exactly). Each checks the extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the site got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const colour = `<h1>Wool scarf</h1><form method="get" action="/pick">
  <label for="c">Colour</label><select id="c" name="colour"><option>Grey</option><option>Navy blue</option></select>
  <button type="submit">Choose</button></form>`;

const lang = `<h1>Search in French</h1><form method="get" action="/s?lang=fr">
  <label for="q">Words</label><input id="q" name="q">
  <button type="submit">Search</button></form>`;

const self = `<h1>Stock check</h1><form method="get">
  <label for="k">Product code</label><input id="k" name="code">
  <button type="submit">Check stock</button></form>`;

const tags = `<h1>Saved search</h1><form method="get" action="/saved-search">
  <label for="t1">First tag</label><input id="t1" name="tag">
  <label for="t2">Second tag</label><input id="t2" name="tag">
  <button type="submit">Save search</button></form>`;

const range = `<h1>Price alert</h1><form method="get" action="/alert">
  <label for="r">Most you'd pay</label><input id="r" name="max" type="range" min="0" max="100" step="5" value="50">
  <button type="submit">Set alert</button></form>`;

const note = `<h1>Gift note</h1><form method="get" action="/note">
  <label for="n">Note</label><textarea id="n" name="note"></textarea>
  <button type="submit">Add note</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/scarf": return page("Wool scarf", colour);
    case "/fr": return page("Search in French", lang);
    case "/stock": return page("Stock check", self);
    case "/tags": return page("Saved search", tags);
    case "/price": return page("Price alert", range);
    case "/gift": return page("Gift note", note);
    case "/pick":
    case "/s":
    case "/saved-search":
    case "/alert":
    case "/note":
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

const tick = async (run, p, label) => {
  const r = await act(run, p, { kind: "check", ref: the(p, label, "fields").ref, value: "checked" });
  assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
  return r.page;
};

test("an option with no value of its own: its text goes", { skip }, async () => {
  const run = newRun("scarf");
  asked.length = 0;
  const p = await open(run, "/scarf");
  let r = await act(run, p, { kind: "select", ref: the(p, "Colour", "fields").ref, value: "Navy blue" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = await submit(run, r.page, "Choose");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/pick"), ["GET shop.test /pick?colour=Navy+blue"]);
});

test("a form whose address carries a query: a GET replaces it with the form's fields, as browsers do", { skip }, async () => {
  const run = newRun("fr");
  asked.length = 0;
  let p = await open(run, "/fr");
  p = await fill(run, p, "Words", "pull");
  const r = await submit(run, p, "Search");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/s"), ["GET shop.test /s?q=pull"]);
});

test("a form with no address goes to the page's own", { skip }, async () => {
  const run = newRun("stock");
  asked.length = 0;
  let p = await open(run, "/stock");
  p = await fill(run, p, "Product code", "SC-204");
  const r = await submit(run, p, "Check stock");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/stock"), ["GET shop.test /stock", "GET shop.test /stock?code=SC-204"]);
});

test("two typed fields of one name: both go, in the page's order", { skip }, async () => {
  const run = newRun("tags");
  asked.length = 0;
  let p = await open(run, "/tags");
  p = await fill(run, p, "Second tag", "wool");
  p = await fill(run, p, "First tag", "winter");
  const r = await submit(run, p, "Save search");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/saved-search"), ["GET shop.test /saved-search?tag=winter&tag=wool"]);
});

test("a slider set to a value goes as set", { skip }, async () => {
  const run = newRun("price");
  asked.length = 0;
  let p = await open(run, "/price");
  p = await fill(run, p, "Most you'd pay", "35");
  const r = await submit(run, p, "Set alert");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/alert"), ["GET shop.test /alert?max=35"]);
});

test("a note with a tab and leading spaces in a text area goes exactly", { skip }, async () => {
  const run = newRun("gift");
  asked.length = 0;
  let p = await open(run, "/gift");
  p = await fill(run, p, "Note", "  Happy\tbirthday");
  const r = await submit(run, p, "Add note");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/note"), ["GET shop.test /note?note=++Happy%09birthday"]);
});
