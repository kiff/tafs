// Real jobs, batch 18: a second submit button that carries its own name, value and formaction (Sort by price), a post
// form whose Preview button sends a GET (formmethod), a month and a time typed into their own inputs, a reset button
// that sends nothing and clears what was typed, and a field with suggestions from a datalist. Each checks the
// extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the site got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const sort = `<h1>Lamps</h1><form method="get" action="/search">
  <label for="q">Search for</label><input id="q" name="q" type="search">
  <button type="submit">Search</button>
  <button type="submit" name="sort" value="price" formaction="/sort">Sort by price</button></form>`;

const note = `<h1>New note</h1><form method="post" action="/save">
  <label for="ti">Title</label><input id="ti" name="title" type="text">
  <button type="submit" formmethod="get" formaction="/preview">Preview</button></form>`;

const slots = `<h1>Book a call</h1><form method="get" action="/slots">
  <label for="mo">Month</label><input id="mo" name="month" type="month">
  <label for="at">Time</label><input id="at" name="at" type="time">
  <button type="submit">Find a slot</button></form>`;

const contact = `<h1>Contact</h1><form method="get" action="/send">
  <label for="nm">Your name</label><input id="nm" name="name" type="text">
  <button type="reset">Clear</button><button type="submit">Send it</button></form>`;

const stores = `<h1>Find a store</h1><form method="get" action="/stores">
  <label for="c">City</label><input id="c" name="city" list="cities">
  <datalist id="cities"><option value="Lyon"><option value="Lille"><option value="Nantes"></datalist>
  <button type="submit">Find</button></form>`;

function answer(u) {
  const q = u.searchParams;
  switch (u.pathname) {
    case "/lamps": return page("Lamps", sort);
    case "/search": case "/sort": return page("Lamps", `<h1>Lamps</h1><p>${u.pathname}${u.search}</p>`);
    case "/note": return page("New note", note);
    case "/preview": return page("Preview", `<h1>Preview</h1><p>title=${q.get("title")}</p>`);
    case "/book": return page("Book a call", slots);
    case "/slots": return page("Slots", `<h1>Slots</h1><p>${u.search}</p>`);
    case "/contact": return page("Contact", contact);
    case "/send": return page("Sent", `<h1>Sent</h1>`);
    case "/find": return page("Find a store", stores);
    case "/stores": return page("Stores", `<h1>Stores</h1><p>city=${q.get("city")}</p>`);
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

test("a second submit button with its own name, value and formaction: the search goes there with sort=price", { skip }, async () => {
  const run = newRun("sort");
  asked.length = 0;
  let p = await open(run, "/lamps");
  p = await fill(run, p, "Search for", "desk");
  const r = await submit(run, p, "Sort by price");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(asked.filter((x) => !x.endsWith(" /lamps")), ["GET shop.test /sort?q=desk&sort=price"]);
});

test("a post form's Preview with formmethod=get: the title goes as a GET to /preview and nothing is posted", { skip }, async () => {
  const run = newRun("preview");
  asked.length = 0;
  let p = await open(run, "/note");
  p = await fill(run, p, "Title", "Hi there");
  const r = await submit(run, p, "Preview");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/preview"), ["GET shop.test /preview?title=Hi+there"]);
  assert.deepEqual(got("/save"), []);
  assert.match(r.page.text, /title=Hi there/);
});

test("a month and a time typed go as the slot search, in the input's own formats", { skip }, async () => {
  const run = newRun("slots");
  asked.length = 0;
  let p = await open(run, "/book");
  p = await fill(run, p, "Month", "2027-01");
  p = await fill(run, p, "Time", "09:30");
  const r = await submit(run, p, "Find a slot");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/slots"), ["GET shop.test /slots?month=2027-01&at=09%3A30"]);
});

test("Clear (a reset button) sends nothing, and the name typed is gone", { skip }, async () => {
  const run = newRun("reset");
  asked.length = 0;
  let p = await open(run, "/contact");
  p = await fill(run, p, "Your name", "Rae");
  const c = the(p, "Clear", "controls");
  assert.notEqual(c.submits, true, "a reset button never submits: " + JSON.stringify(c));
  const r = await act(run, p, { kind: "click", ref: c.ref, label: c.label });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(asked.filter((x) => !x.endsWith(" /contact")), []);
  const read = await send({ op: "read_page", run });
  assert.equal(read.ok, true, JSON.stringify(read.error));
  const all = JSON.stringify(read.page);
  assert.match(all, /Your name/);
  assert.doesNotMatch(all, /Rae/);
});

test("a city typed into a field with suggestions (datalist) goes as typed", { skip }, async () => {
  const run = newRun("stores");
  asked.length = 0;
  let p = await open(run, "/find");
  p = await fill(run, p, "City", "Lyon");
  const r = await submit(run, p, "Find");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/stores"), ["GET shop.test /stores?city=Lyon"]);
});
