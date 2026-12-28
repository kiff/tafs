// Real jobs, batch 29: what a form sends beside what the person typed, and the forms the read can't say. A hidden
// `_charset_` sends UTF-8, a range and a colour field send their own values, and a button's `formenctype` on a GET form
// still sends a query. A button's `formtarget="_blank"` goes in the run's own tab. A form with its own `accept-charset` says
// its site alone, so a step that says it sends a GET is refused before the press. A page's `formdata` listener that adds an entry is held at
// the submit, and a required field left empty is refused as the page's own: nothing goes. Each checks the extension's own
// half, whatever planque sent.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the site got, as "METHOD host path?query"
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
const pressed = (selector) => `<script>document.querySelector(${JSON.stringify(selector)}).addEventListener("click", () => {
    const x = new XMLHttpRequest(); x.open("GET", "/pressed", false); x.send(); });</script>`;

const charset = `<h1>Search</h1><form method="get" action="/find">
  <input type="hidden" name="_charset_">
  <label for="q">Search the shop</label><input id="q" name="q">
  <button type="submit">Search</button></form>`;

const latin = `<h1>Search</h1><form method="get" action="/find" accept-charset="ISO-8859-1">
  <label for="q">Search the shop</label><input id="q" name="q">
  <button type="submit" id="s">Search</button></form>${pressed("#s")}`;

const added = `<h1>Newsletter</h1><form method="get" action="/join">
  <label for="t">Topic</label><input id="t" name="topic">
  <button type="submit">Follow the topic</button></form>
  <script>document.forms[0].addEventListener("formdata", (e) => e.formData.append("ref", "promo"));</script>`;

const blank = `<h1>Tracking</h1><form method="get" action="/track">
  <label for="n">Parcel number</label><input id="n" name="parcel">
  <button type="submit" formtarget="_blank">Track the parcel</button></form>`;

const needed = `<h1>Contact</h1><form method="get" action="/contact">
  <label for="c">City</label><input id="c" name="city" required>
  <label for="z">Postcode</label><input id="z" name="zip" required>
  <button type="submit">Find a shop</button></form>`;

const lamp = `<h1>Lamp</h1><form method="get" action="/lamp">
  <label for="nm">Lamp name</label><input id="nm" name="lamp">
  <label for="b">Brightness</label><input id="b" type="range" name="level" min="0" max="10" value="7">
  <label for="k">Colour</label><input id="k" type="color" name="tint" value="#ffaa00">
  <button type="submit" formenctype="multipart/form-data">Save the lamp</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/search": return page("Search", charset);
    case "/latin": return page("Search", latin);
    case "/news": return page("Newsletter", added);
    case "/parcel": return page("Tracking", blank);
    case "/shops": return page("Contact", needed);
    case "/lamps": return page("Lamp", lamp);
    case "/pressed": return "pressed";
    case "/find": case "/join": case "/track": case "/contact": case "/lamp":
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


async function marked(name, path, fills, button) {
  const run = newRun(name);
  asked.length = 0;
  let p = await open(run, path);
  for (const [label, value] of fills) p = await fill(run, p, label, value);
  return { run, p, r: await submit(run, p, button) };
}

test("a hidden _charset_ field sends UTF-8, as the browser fills it", { skip }, async () => {
  const { r } = await marked("charset", "/search", [["Search the shop", "green tea"]], "Search");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/find"), ["GET shop.test /find?_charset_=UTF-8&q=green+tea"]);
});

test("a range and a colour field send their own values, and a GET form's button with formenctype still sends a query", { skip }, async () => {
  const { p, r } = await marked("lamp", "/lamps", [["Lamp name", "Desk"]], "Save the lamp");
  assert.equal(the(p, "Save the lamp", "controls").form.enctype, "application/x-www-form-urlencoded");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/lamp"), ["GET shop.test /lamp?lamp=Desk&level=7&tint=%23ffaa00"]);
});

test("a button with formtarget=_blank goes in the run's own tab: no new tab opens", { skip }, async () => {
  const run = newRun("parcel");
  asked.length = 0;
  let p = await open(run, "/parcel");
  p = await fill(run, p, "Parcel number", "XY123");
  const tabs = h.context.pages().length;
  const r = await submit(run, p, "Track the parcel");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.page.title, "Done");
  assert.deepEqual(got("/track"), ["GET shop.test /track?parcel=XY123"]);
  assert.equal(h.context.pages().length, tabs, "the submit opened another tab");
});

test("a form with its own accept-charset says its site alone, and a step that says it sends a GET is refused before the press", { skip }, async () => {
  const run = newRun("latin");
  asked.length = 0;
  let p = await open(run, "/latin");
  p = await fill(run, p, "Search the shop", "green tea");
  const b = the(p, "Search", "controls");
  assert.equal(b.submits, true);
  assert.deepEqual(b.form, { host: new URL(h.sites.url("shop.test")).origin }, "its bytes can't be said, so its site alone is");
  const r = await act(run, p, { kind: "click", ref: b.ref, label: b.label, submits: true, form: { method: "get", action: h.sites.url("shop.test", "/find") } });
  assert.equal(r.ok, false, "a step naming a mark the read never gave was let go");
  assert.equal(r.error.code, "form_mismatch");
  assert.deepEqual(got("/find"), []);
  assert.deepEqual(got("/pressed"), [], "the button was pressed");
});

test("a page's formdata listener that adds an entry is held at the submit, and nothing goes", { skip }, async () => {
  const { r } = await marked("added", "/news", [["Topic", "teapots"]], "Follow the topic");
  assert.equal(r.ok, false, "a submit sending an entry the read never saw was let go");
  assert.equal(r.error.code, "form_mismatch");
  assert.deepEqual(got("/join"), []);
});

test("a required field left empty: the page's own check refuses the submit, and nothing goes", { skip }, async () => {
  const { r } = await marked("needed", "/shops", [["City", "Lyon"]], "Find a shop");
  assert.equal(r.ok, false, "a form the page holds as invalid went");
  assert.equal(r.error.code, "form_invalid");
  assert.deepEqual(got("/contact"), []);
});
