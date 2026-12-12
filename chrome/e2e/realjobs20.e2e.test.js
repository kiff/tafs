// Real jobs, batch 20: a city typed from a suggestion list (datalist), a delivery speed chosen by radio, a note with a
// line break typed into a text area, a button that sends its form somewhere else (formaction), a date typed into a date
// field, and one choice made in a list that takes several (select multiple). Each checks the extension's own half,
// whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the site got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const cities = `<h1>Find a store</h1><form method="get" action="/stores">
  <label for="c">City</label><input id="c" name="city" list="cl">
  <datalist id="cl"><option value="Lyon"><option value="Lille"><option value="Lisbon"></datalist>
  <button type="submit">Find stores</button></form>`;

const speed = `<h1>Delivery</h1><form method="get" action="/speed">
  <fieldset><legend>Speed</legend>
    <label><input type="radio" name="speed" value="std" checked> Standard</label>
    <label><input type="radio" name="speed" value="exp"> Express</label></fieldset>
  <button type="submit">See dates</button></form>`;

const note = `<h1>Gift note</h1><form method="get" action="/note">
  <label for="n">Note</label><textarea id="n" name="note"></textarea>
  <button type="submit">Preview note</button></form>`;

const twoWays = `<h1>Compare</h1><form method="get" action="/list">
  <label for="k">Product</label><input id="k" name="k" type="search">
  <button type="submit">Show list</button>
  <button type="submit" formaction="/grid">Show grid</button></form>`;

const when = `<h1>Pick a day</h1><form method="get" action="/day">
  <label for="d">Day</label><input id="d" name="day" type="date">
  <button type="submit">Check slots</button></form>`;

const many = `<h1>Filters</h1><form method="get" action="/filter">
  <label for="f">Colours</label><select id="f" name="colour" multiple size="3">
    <option value="red">Red</option><option value="blue">Blue</option><option value="green">Green</option></select>
  <button type="submit">Apply filters</button></form>`;

function answer(u) {
  const q = u.searchParams;
  switch (u.pathname) {
    case "/find": return page("Find a store", cities);
    case "/stores": return page("Stores", `<h1>Stores in ${q.get("city")}</h1>`);
    case "/delivery": return page("Delivery", speed);
    case "/speed": return page("Dates", `<h1>Dates</h1><p>${u.search}</p>`);
    case "/gift": return page("Gift note", note);
    case "/note": return page("Preview", `<h1>Preview</h1><p>${u.search}</p>`);
    case "/compare": return page("Compare", twoWays);
    case "/list": return page("List", `<h1>List</h1><p>${u.search}</p>`);
    case "/grid": return page("Grid", `<h1>Grid</h1><p>${u.search}</p>`);
    case "/when": return page("Pick a day", when);
    case "/day": return page("Slots", `<h1>Slots</h1><p>${u.search}</p>`);
    case "/filters": return page("Filters", many);
    case "/filter": return page("Filtered", `<h1>Filtered</h1><p>${u.search}</p>`);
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

test("a city typed from a suggestion list (datalist) goes as typed", { skip }, async () => {
  const run = newRun("stores");
  asked.length = 0;
  let p = await open(run, "/find");
  p = await fill(run, p, "City", "Lille");
  const r = await submit(run, p, "Find stores");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/stores"), ["GET shop.test /stores?city=Lille"]);
});

test("a delivery speed chosen by radio: the chosen one's value goes, and only it", { skip }, async () => {
  const run = newRun("speed");
  asked.length = 0;
  const p = await open(run, "/delivery");
  const exp = the(p, "Express", "fields");
  let r = await act(run, p, { kind: "check", ref: exp.ref });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = await submit(run, r.page, "See dates");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/speed"), ["GET shop.test /speed?speed=exp"]);
});

test("a line break typed key by key into a text area is text, not Enter: nothing goes until the submit, then both lines", { skip }, async () => {
  const run = newRun("note");
  asked.length = 0;
  const p = await open(run, "/gift");
  const n = the(p, "Note", "fields");
  let r = await act(run, p, { kind: "fill", ref: n.ref, label: n.label, value: "Happy birthday\nLove, Ana", keys: true });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/note"), [], "the line break submitted nothing");
  r = await submit(run, r.page, "Preview note");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/note"), ["GET shop.test /note?note=Happy+birthday%0D%0ALove%2C+Ana"]);
});

test("a button that sends its form elsewhere (formaction): the step's form mark is that address, and the search goes there", { skip }, async () => {
  const run = newRun("grid");
  asked.length = 0;
  let p = await open(run, "/compare");
  p = await fill(run, p, "Product", "kettle");
  const grid = the(p, "Show grid", "controls");
  assert.ok(grid.form && /\/grid$/.test(grid.form.action), JSON.stringify(grid.form));
  const r = await submit(run, p, "Show grid");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/grid"), ["GET shop.test /grid?k=kettle"]);
  assert.deepEqual(got("/list"), []);
});

test("a date typed into a date field goes in the page's own form", { skip }, async () => {
  const run = newRun("day");
  asked.length = 0;
  let p = await open(run, "/when");
  p = await fill(run, p, "Day", "2026-12-24");
  const r = await submit(run, p, "Check slots");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/day"), ["GET shop.test /day?day=2026-12-24"]);
});

test("one choice in a list that takes several (select multiple): that one goes", { skip }, async () => {
  const run = newRun("filters");
  asked.length = 0;
  const p = await open(run, "/filters");
  const f = the(p, "Colours", "fields");
  let r = await act(run, p, { kind: "select", ref: f.ref, value: "Blue" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = await submit(run, r.page, "Apply filters");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/filter"), ["GET shop.test /filter?colour=blue"]);
});
