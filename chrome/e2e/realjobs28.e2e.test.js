// Real jobs, batch 28: a step that says a search, for a submit the read can't say to the byte, is refused by the read itself,
// before the button is pressed, and not only by the hold at the submit: the page's own click listener on that button pings the
// site at once, and the ping never comes. An image button, a form-associated element of the page's own, a field that sends its
// writing direction (`dirname`) and a file field each say their form's site alone. Then two that go: an output and a named
// fieldset send nothing beside the fields, and of two named buttons, only the one pressed sends its value. Each checks the
// extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the site got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

// The page's own listener on [selector]'s clicks: a synchronous ping to /pressed, so the site has it before the click returns.
const pressed = (selector) => `<script>document.querySelector(${JSON.stringify(selector)}).addEventListener("click", () => {
    const x = new XMLHttpRequest(); x.open("GET", "/pressed", false); x.send(); });</script>`;

const map = `<h1>Map</h1><form method="get" action="/map">
  <label for="p">Place</label><input id="p" name="place">
  <input type="image" name="go" title="Search the map" width="40" height="20"
    src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs="></form>${pressed("[name=go]")}`;

const rating = `<h1>Review</h1><form method="get" action="/rate">
  <label for="w">Review</label><input id="w" name="words">
  <star-rating name="stars"></star-rating>
  <button type="submit" id="send">Send the review</button></form>
  <script>customElements.define("star-rating", class extends HTMLElement {
    static formAssociated = true;
    constructor() { super(); this.attachInternals().setFormValue("5"); }
  });</script>${pressed("#send")}`;

const claim = `<h1>Returns</h1><form method="get" action="/claim">
  <label for="o">Order number</label><input id="o" name="order">
  <label for="ph">A photo of the parcel (optional)</label><input id="ph" type="file" name="photo">
  <button type="submit" id="ret">Start the return</button></form>${pressed("#ret")}`;

const note = `<h1>Gift note</h1><form method="get" action="/note">
  <label for="m">Your message</label><input id="m" name="message" dirname="message.dir">
  <button type="submit" id="add">Add the note</button></form>${pressed("#add")}`;

const basket = `<h1>Basket</h1><form method="get" action="/basket" oninput="total.value = Number(qty.value || 0) * 4">
  <fieldset name="item"><legend>Green tea, 4 €</legend>
    <label for="q">How many</label><input id="q" name="qty" value="1"></fieldset>
  <output name="total" for="q">4</output>
  <button type="submit">Update the basket</button></form>`;

const post = `<h1>New post</h1><form method="get" action="/post">
  <label for="t">Title</label><input id="t" name="title">
  <button type="submit" name="action" value="draft">Save as draft</button>
  <button type="submit" name="action" value="publish">Publish</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/where": return page("Map", map);
    case "/review": return page("Review", rating);
    case "/returns": return page("Returns", claim);
    case "/gift": return page("Gift note", note);
    case "/cart": return page("Basket", basket);
    case "/write": return page("New post", post);
    case "/pressed": return "pressed";
    case "/map":
    case "/rate":
    case "/claim":
    case "/note":
    case "/basket":
    case "/post":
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

async function refusedAsASearch(name, path, fills, button, sent) {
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
  // Refused by the read, before the press: the page's own click listener never ran.
  assert.deepEqual(got("/pressed"), [], "the button was pressed: only the hold at the submit stopped it");
}

test("an image button said as a search: refused before the press, so the page's click listener never runs and nothing goes", { skip }, async () => {
  await refusedAsASearch("map", "/where", [["Place", "Annecy"]], "Search the map", "/map");
});

test("an element of the page's own that joins the form, said as a search: refused before the press, so its button is never pressed and nothing goes", { skip }, async () => {
  await refusedAsASearch("rating", "/review", [["Review", "Lovely tea"]], "Send the review", "/rate");
});

test("a file field, even left empty: the read says its form's site alone, and a step that says it sends a GET is refused before the press", { skip }, async () => {
  const run = newRun("returns");
  asked.length = 0;
  let p = await open(run, "/returns");
  p = await fill(run, p, "Order number", "A-1042");
  const b = the(p, "Start the return", "controls");
  assert.equal(b.submits, true);
  assert.deepEqual(b.form, { host: new URL(h.sites.url("shop.test")).origin, holds: ["file", "other"] }, "a form with a file field was marked as a search");
  const r = await act(run, p, { kind: "click", ref: b.ref, label: b.label, submits: true, form: { method: "get", action: h.sites.url("shop.test", "/claim") } });
  assert.equal(r.ok, false, "a step naming a mark the read never gave was let go");
  assert.equal(r.error.code, "form_mismatch");
  assert.deepEqual(got("/claim"), []);
  assert.deepEqual(got("/pressed"), [], "the button was pressed");
});

test("a field that sends its writing direction (dirname), said as a search: refused before the press, and nothing goes", { skip }, async () => {
  await refusedAsASearch("note", "/gift", [["Your message", "Happy birthday"]], "Add the note", "/note");
});

test("an output and a named fieldset send nothing: only the field goes", { skip }, async () => {
  await job("basket", "/cart", [["How many", "3"]], "Update the basket");
  assert.deepEqual(got("/basket"), ["GET shop.test /basket?qty=3"]);
});

test("of two named buttons, only the one pressed sends its value", { skip }, async () => {
  await job("post", "/write", [["Title", "Spring teas"]], "Publish");
  assert.deepEqual(got("/post"), ["GET shop.test /post?title=Spring+teas&action=publish"]);
});
