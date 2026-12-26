// Real jobs, batch 26: a submit input that carries its own name and value (only the one clicked goes), a value with
// characters the address reserves (each escaped), a submit input with no value (it shows Chrome's own label, which the
// read can't say, so a click on it is held and nothing goes), a hard-wrapped text area (its breaks can't be said ahead,
// so it says its site alone and goes there), a plain button and a reset button with names (neither goes), and a chosen option that is disabled (it
// never goes). Each checks the extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the site got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const pick = `<h1>Library search</h1><form method="get" action="/find">
  <label for="t">Title</label><input id="t" name="t">
  <input type="submit" name="in" value="Books">
  <input type="submit" name="in" value="Films">
  </form>`;

const order = `<h1>Order note</h1><form method="get" action="/order">
  <label for="d">Dish</label><input id="d" name="dish">
  <button type="submit">Add</button></form>`;

const bare = `<h1>Newsletter</h1><form method="get" action="/join">
  <label for="e">Town</label><input id="e" name="town">
  <input type="submit" name="go"></form>`;

const letter = `<h1>Letter</h1><form method="get" action="/letter">
  <label for="l">Letter</label><textarea id="l" name="body" cols="20" wrap="hard"></textarea>
  <button type="submit">Post the letter</button></form>`;

const quiet = `<h1>Size guide</h1><form method="get" action="/guide">
  <label for="h">Height in cm</label><input id="h" name="cm">
  <button type="button" name="unit" value="in">Use inches</button>
  <button type="reset" name="clear" value="1">Clear</button>
  <button type="submit">Show my size</button></form>`;

const sizes = `<h1>Shoes</h1><form method="get" action="/shoes">
  <label for="z">Sizes</label><select id="z" name="size" multiple>
    <option value="40" selected disabled>40 (sold out)</option><option value="41" selected>41</option><option value="42">42</option>
  </select>
  <label for="c">Colour</label><input id="c" name="colour">
  <button type="submit">Show shoes</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/library": return page("Library search", pick);
    case "/note": return page("Order note", order);
    case "/news": return page("Newsletter", bare);
    case "/write": return page("Letter", letter);
    case "/sizes": return page("Size guide", quiet);
    case "/shop": return page("Shoes", sizes);
    case "/find":
    case "/order":
    case "/join":
    case "/letter":
    case "/guide":
    case "/shoes":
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

async function goesToItsSite(name, path, fills, button, sent) {
  const run = newRun(name);
  asked.length = 0;
  let p = await open(run, path);
  for (const [label, value] of fills) p = await fill(run, p, label, value);
  assert.deepEqual(the(p, button, "controls").form, { host: new URL(h.sites.url("shop.test")).origin }, "what can't be said ahead was marked as a search");
  const r = await submit(run, p, button);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const went = got(sent);
  assert.equal(went.length, 1, JSON.stringify(went));
  assert.ok(went[0].startsWith("GET shop.test " + sent + "?"), went[0]);
}

test("a submit input with its own name and value: only the one clicked goes", { skip }, async () => {
  await job("library", "/library", [["Title", "dune"]], "Films");
  assert.deepEqual(got("/find"), ["GET shop.test /find?t=dune&in=Films"]);
});

test("a value with characters the address reserves: each is escaped", { skip }, async () => {
  await job("order", "/note", [["Dish", "fish & chips = 2+1 #5 100%"]], "Add");
  assert.deepEqual(got("/order"), ["GET shop.test /order?dish=fish+%26+chips+%3D+2%2B1+%235+100%25"]);
});

test("a submit input with no value shows Chrome's own label, which the read can't say: it's read with none, a click on it is held, and nothing goes", { skip }, async () => {
  const run = newRun("join");
  asked.length = 0;
  let p = await open(run, "/news");
  p = await fill(run, p, "Town", "Lille");
  const b = (p.controls || []).find((c) => c.submits && c.form && c.form.host === new URL(h.sites.url("shop.test")).origin);
  assert.ok(b, "no submit control for the newsletter form in " + JSON.stringify(p.controls));
  assert.equal(b.label, "", "the read named a label the page never wrote");
  const r = await act(run, p, { kind: "click", ref: b.ref, label: b.label, submits: true, form: b.form });
  assert.equal(r.ok, false, "a submit input with no value was let go");
  assert.equal(r.error.code, "label_mismatch");
  assert.deepEqual(got("/join"), []);
});

test("a hard-wrapped text area: its breaks can't be said ahead, so it says its site alone, and goes there once", { skip }, async () => {
  await goesToItsSite("letter", "/write", [["Letter", "Dear shop, the parcel came open and two of the plates were broken."]], "Post the letter", "/letter");
});

test("a plain button and a reset button with names never go", { skip }, async () => {
  await job("guide", "/sizes", [["Height in cm", "172"]], "Show my size");
  assert.deepEqual(got("/guide"), ["GET shop.test /guide?cm=172"]);
});

test("a chosen option that is disabled never goes", { skip }, async () => {
  await job("shoes", "/shop", [["Colour", "navy"]], "Show shoes");
  assert.deepEqual(got("/shoes"), ["GET shop.test /shoes?size=41&colour=navy"]);
});
