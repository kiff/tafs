// Real jobs, batch 22: a box with no value of its own (it goes as "on"), two boxes of one name ticked (both go, in the
// page's order), a choice the page requires left on its empty option (refused form_invalid, then chosen, it goes), a
// postcode the page's pattern refuses (form_invalid) and one it takes, words with accents typed (they go as UTF-8), and a
// search box that says its direction (dirname: what it sends can't be said ahead, so it says its site alone and goes there). Each checks the extension's own half,
// whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the site got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const news = `<h1>Your settings</h1><form method="get" action="/saved">
  <label><input type="checkbox" name="news"> Weekly news</label>
  <button type="submit">Save settings</button></form>`;

const sizes = `<h1>Running shoes</h1><form method="get" action="/list">
  <label><input type="checkbox" name="size" value="41"> 41</label>
  <label><input type="checkbox" name="size" value="42"> 42</label>
  <label><input type="checkbox" name="size" value="43"> 43</label>
  <button type="submit">Show shoes</button></form>`;

const slot = `<h1>Pick-up</h1><form method="get" action="/slot">
  <label for="d">Day</label><select id="d" name="day" required>
    <option value="">Choose a day</option><option value="mon">Monday</option><option value="tue">Tuesday</option></select>
  <button type="submit">Check pick-up</button></form>`;

const post = `<h1>Delivery area</h1><form method="get" action="/area">
  <label for="p">Postcode</label><input id="p" name="pc" pattern="[0-9]{5}" title="Five digits">
  <button type="submit">Check area</button></form>`;

const words = `<h1>Search recipes</h1><form method="get" action="/recipes">
  <label for="w">Recipe</label><input id="w" name="q">
  <button type="submit">Find recipes</button></form>`;

const dir = `<h1>Search the help</h1><form method="get" action="/answers">
  <label for="h">Question</label><input id="h" name="q" dirname="q.dir">
  <button type="submit">Ask</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/settings": return page("Your settings", news);
    case "/shoes": return page("Running shoes", sizes);
    case "/pickup": return page("Pick-up", slot);
    case "/delivery": return page("Delivery area", post);
    case "/cook": return page("Search recipes", words);
    case "/helpdesk": return page("Search the help", dir);
    case "/saved":
    case "/list":
    case "/slot":
    case "/area":
    case "/recipes":
    case "/answers":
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

test("a box with no value of its own, ticked: it goes as on, as browsers send it", { skip }, async () => {
  const run = newRun("news");
  asked.length = 0;
  let p = await open(run, "/settings");
  p = await tick(run, p, "Weekly news");
  const r = await submit(run, p, "Save settings");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/saved"), ["GET shop.test /saved?news=on"]);
});

test("two boxes of one name ticked: both go, in the page's order, and the one left goes nowhere", { skip }, async () => {
  const run = newRun("sizes");
  asked.length = 0;
  let p = await open(run, "/shoes");
  p = await tick(run, p, "43");
  p = await tick(run, p, "41");
  const r = await submit(run, p, "Show shoes");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/list"), ["GET shop.test /list?size=41&size=43"]);
});

test("a choice the page requires, left on its empty option: refused form_invalid and nothing goes; chosen, it goes", { skip }, async () => {
  const run = newRun("pickup");
  asked.length = 0;
  let p = await open(run, "/pickup");
  let r = await submit(run, p, "Check pick-up");
  assert.equal(r.ok, false, "a required choice left empty was sent");
  assert.equal(r.error.code, "form_invalid");
  assert.deepEqual(got("/slot"), []);
  p = await open(run, "/pickup");
  r = await act(run, p, { kind: "select", ref: the(p, "Day", "fields").ref, value: "Tuesday" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = await submit(run, r.page, "Check pick-up");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/slot"), ["GET shop.test /slot?day=tue"]);
});

test("a postcode the page's pattern refuses: form_invalid and nothing goes; one it takes goes as typed", { skip }, async () => {
  const run = newRun("area");
  asked.length = 0;
  let p = await open(run, "/delivery");
  p = await fill(run, p, "Postcode", "59O00");
  let r = await submit(run, p, "Check area");
  assert.equal(r.ok, false, "a postcode the pattern refuses was sent");
  assert.equal(r.error.code, "form_invalid");
  assert.deepEqual(got("/area"), []);
  p = await open(run, "/delivery");
  p = await fill(run, p, "Postcode", "59000");
  r = await submit(run, p, "Check area");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/area"), ["GET shop.test /area?pc=59000"]);
});

test("words with accents typed go as UTF-8, exactly", { skip }, async () => {
  const run = newRun("recipes");
  asked.length = 0;
  let p = await open(run, "/cook");
  p = await fill(run, p, "Recipe", "crème brûlée");
  const r = await submit(run, p, "Find recipes");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/recipes"), ["GET shop.test /recipes?q=cr%C3%A8me+br%C3%BBl%C3%A9e"]);
});

test("a search box that says its direction (dirname): its entries can't be said ahead, so it says its site alone, and goes there once", { skip }, async () => {
  const run = newRun("answers");
  asked.length = 0;
  let p = await open(run, "/helpdesk");
  p = await fill(run, p, "Question", "late parcel");
  assert.deepEqual(the(p, "Ask", "controls").form, { host: new URL(h.sites.url("shop.test")).origin });
  const r = await submit(run, p, "Ask");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(got("/answers").length, 1, JSON.stringify(got("/answers")));
});
