// Real jobs, batch 27: a box in a disabled fieldset's first legend (the legend's fields stay enabled, so it goes, and the
// fieldset's other box doesn't), an image button (its click point counts, which the read can't say, so it says its
// site alone and goes there), a dropdown and a list box with nothing marked chosen (the dropdown's first option goes, the list box sends
// nothing), a field inside one form that names another (it goes with the one it names), an element of the page's own
// that joins the form (what it sends can't be said: its site alone, too), and field names with a space and an accent
// (each escaped). Each checks the extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the site got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const recipes = `<h1>Recipes</h1><form method="get" action="/recipes">
  <label for="q">Dish</label><input id="q" name="q">
  <fieldset disabled><legend><label><input type="checkbox" name="veg" value="1" checked> Vegetarian only</label></legend>
    <label><input type="checkbox" name="quick" value="1" checked> Under 30 minutes</label></fieldset>
  <button type="submit">Find recipes</button></form>`;

const map = `<h1>Map</h1><form method="get" action="/map">
  <label for="p">Place</label><input id="p" name="place">
  <input type="image" name="go" title="Search the map" width="40" height="20"
    src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs="></form>`;

const flights = `<h1>Flights</h1><form method="get" action="/flights">
  <label for="f">From</label><input id="f" name="from">
  <label for="c">Cabin</label><select id="c" name="cabin"><option value="economy">Economy</option><option value="business">Business</option></select>
  <label for="s">Stops</label><select id="s" name="stops" size="3"><option value="0">Direct</option><option value="1">One stop</option></select>
  <button type="submit">Search flights</button></form>`;

const hotel = `<h1>Hotel</h1><form id="book" method="get" action="/book">
  <label for="n">Nights</label><input id="n" name="nights">
  <label for="v">Voucher</label><input id="v" name="voucher" form="gift">
  <button type="submit">Check rooms</button></form>
  <form id="gift" method="get" action="/gift"><button type="submit">Use the voucher</button></form>`;

const rating = `<h1>Review</h1><form method="get" action="/rate">
  <label for="w">Review</label><input id="w" name="words">
  <star-rating name="stars"></star-rating>
  <button type="submit">Send the review</button></form>
  <script>customElements.define("star-rating", class extends HTMLElement {
    static formAssociated = true;
    constructor() { super(); this.attachInternals().setFormValue("5"); }
  });</script>`;

const ask = `<h1>Ask the shop</h1><form method="get" action="/ask">
  <label for="a">Your question</label><input id="a" name="your question">
  <input type="hidden" name="catégorie" value="thé">
  <button type="submit">Ask</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/cook": return page("Recipes", recipes);
    case "/where": return page("Map", map);
    case "/fly": return page("Flights", flights);
    case "/stay": return page("Hotel", hotel);
    case "/review": return page("Review", rating);
    case "/contact": return page("Ask the shop", ask);
    case "/recipes":
    case "/map":
    case "/flights":
    case "/book":
    case "/gift":
    case "/rate":
    case "/ask":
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

async function asksWithItsSite(name, path, fills, button, sent) {
  const run = newRun(name);
  asked.length = 0;
  let p = await open(run, path);
  for (const [label, value] of fills) p = await fill(run, p, label, value);
  const b = the(p, button, "controls");
  assert.deepEqual(b.form, { host: new URL(h.sites.url("shop.test")).origin }, "what can't be said ahead was marked as a search");
  const said = await act(run, p, { kind: "click", ref: b.ref, label: b.label, submits: true, form: { method: "get", action: h.sites.url("shop.test", sent) } });
  assert.equal(said.ok, false, "a step that says it sends a GET was let go");
  assert.equal(said.error.code, "form_mismatch");
  assert.deepEqual(got(sent), []);
  const r = await submit(run, p, button);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const went = got(sent);
  assert.equal(went.length, 1, JSON.stringify(went));
  assert.ok(went[0].startsWith("GET shop.test " + sent + "?"), went[0]);
}

test("a box in a disabled fieldset's first legend stays enabled and goes; the fieldset's other box never does", { skip }, async () => {
  await job("recipes", "/cook", [["Dish", "soup"]], "Find recipes");
  assert.deepEqual(got("/recipes"), ["GET shop.test /recipes?q=soup&veg=1"]);
});

test("an image button sends its click point, which the read can't say: it says its site alone, and goes there once", { skip }, async () => {
  await asksWithItsSite("map", "/where", [["Place", "Annecy"]], "Search the map", "/map");
});

test("nothing marked chosen: a dropdown sends its first option, and a list box sends nothing", { skip }, async () => {
  await job("flights", "/fly", [["From", "Lyon"]], "Search flights");
  assert.deepEqual(got("/flights"), ["GET shop.test /flights?from=Lyon&cabin=economy"]);
});

test("a field inside one form that names another goes with the one it names, never with the form around it", { skip }, async () => {
  await job("hotel", "/stay", [["Nights", "3"], ["Voucher", "GIFT-77"]], "Check rooms");
  assert.deepEqual(got("/book"), ["GET shop.test /book?nights=3"]);
  assert.deepEqual(got("/gift"), []);
});

test("an element of the page's own that joins the form: what it sends can't be said, so it says its site alone, and goes there once", { skip }, async () => {
  await asksWithItsSite("rating", "/review", [["Review", "Lovely tea"]], "Send the review", "/rate");
});

test("field names with a space and an accent: each is escaped, as the values are", { skip }, async () => {
  await job("ask", "/contact", [["Your question", "Is it organic?"]], "Ask");
  assert.deepEqual(got("/ask"), ["GET shop.test /ask?your+question=Is+it+organic%3F&cat%C3%A9gorie=th%C3%A9"]);
});
