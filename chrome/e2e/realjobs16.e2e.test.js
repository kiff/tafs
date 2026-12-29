// Real jobs, batch 16: a booking form with a date and a number held to the page's own bounds (a submit its validation stops
// says form_invalid, never done; a form that says novalidate goes, and the shop decides), a returns form with a photo to attach
// (the taf never attaches a file, and a form holding one is never sent), and a dialog whose Close only closes it. Each checks
// the extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the shop got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const booking = (nv) => `<h1>Book a table</h1><form method="get" action="/booked"${nv ? " novalidate" : ""}>
  <label for="d">Day</label><input id="d" name="day" type="date" min="2026-12-14" max="2026-12-31">
  <label for="n">People</label><input id="n" name="people" type="number" min="1" max="8">
  <button type="submit">Find a table</button>
  <button type="submit" formnovalidate formaction="/waitlist">Join the waitlist</button></form>`;

const returns = `<h1>Return an item</h1><form method="post" action="/return" enctype="multipart/form-data">
  <label for="o">Order number</label><input id="o" name="order" type="text">
  <label for="ph">Photo of the item</label><input id="ph" name="photo" type="file" accept="image/*">
  <button type="submit">Send the return</button></form>`;

const dialog = `<h1>Your basket</h1><button id="open" type="button">Delivery details</button>
  <dialog id="dl"><form method="dialog"><p>Delivery in two working days.</p><button value="close">Close</button></form></dialog>
  <script>document.getElementById("open").addEventListener("click", () => document.getElementById("dl").showModal());</script>`;

function answer(u) {
  const q = u.searchParams;
  switch (u.pathname) {
    case "/book": return page("Book a table", booking(q.get("nv") === "1"));
    case "/booked": return page("Tables", `<h1>Tables</h1><p>day=${q.get("day")} people=${q.get("people")}</p>`);
    case "/waitlist": return page("Waitlist", `<h1>Waitlist</h1><p>day=${q.get("day")} people=${q.get("people")}</p>`);
    case "/returns": return page("Return an item", returns);
    case "/basket": return page("Your basket", dialog);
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

test("a booking: a day and a party size inside the page's bounds go as typed; Find a table sends exactly them", { skip }, async () => {
  const run = newRun("book-in");
  asked.length = 0;
  let p = await open(run, "/book");
  for (const [label, value] of [["Day", "2026-12-20"], ["People", "4"]]) {
    const f = the(p, label, "fields");
    const r = await act(run, p, { kind: "fill", ref: f.ref, label: f.label, value });
    assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
    p = r.page;
  }
  const b = the(p, "Find a table", "controls");
  const r = await act(run, p, { kind: "click", ref: b.ref, label: b.label, submits: true, form: b.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/booked"), ["GET shop.test /booked?day=2026-12-20&people=4"]);
  assert.match(r.page.text, /day=2026-12-20 people=4/);
});

test("a booking: a day before the page's first and a party over its most: Find a table is refused form_invalid, and the shop gets nothing", { skip }, async () => {
  const run = newRun("book-out");
  asked.length = 0;
  let p = await open(run, "/book");
  for (const [label, value] of [["Day", "2026-12-01"], ["People", "12"]]) {
    const f = the(p, label, "fields");
    const r = await act(run, p, { kind: "fill", ref: f.ref, label: f.label, value });
    assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
    p = r.page;
  }
  const b = the(p, "Find a table", "controls");
  const r = await act(run, p, { kind: "click", ref: b.ref, label: b.label, submits: true, form: b.form });
  assert.equal(r.ok, false, "a submit the page's validation stops is never said done: " + JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "form_invalid");
  assert.deepEqual(got("/booked"), [], "nothing outside the page's bounds was sent");
});

test("a booking form that says novalidate: the same values go, and the shop decides", { skip }, async () => {
  const run = newRun("book-nv");
  asked.length = 0;
  let p = await open(run, "/book?nv=1");
  for (const [label, value] of [["Day", "2026-12-01"], ["People", "12"]]) {
    const f = the(p, label, "fields");
    const r = await act(run, p, { kind: "fill", ref: f.ref, label: f.label, value });
    assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
    p = r.page;
  }
  const b = the(p, "Find a table", "controls");
  const r = await act(run, p, { kind: "click", ref: b.ref, label: b.label, submits: true, form: b.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/booked"), ["GET shop.test /booked?day=2026-12-01&people=12"]);
});

test("a return with a photo field: the order number is typed, the file is never attached, and the return goes to its site once", { skip }, async () => {
  const run = newRun("returns");
  asked.length = 0;
  let p = await open(run, "/returns");
  const o = the(p, "Order number", "fields");
  let r = await act(run, p, { kind: "fill", ref: o.ref, label: o.label, value: "A-1042" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const photo = (p.fields || []).find((e) => e.label === "Photo of the item");
  const s = the(p, "Send the return", "controls");
  r = await act(run, p, { kind: "click", ref: s.ref, label: s.label, submits: true, form: s.form });
  assert.deepEqual(s.form, { host: new URL(h.sites.url("shop.test")).origin, holds: ["file", "other"] }, "the read says the site it goes to, and the kinds it holds");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(photo, undefined, "the file field isn't one a step can name");
  assert.deepEqual(got("/return"), ["POST shop.test /return"], "the shop got the return, once");
});

test("a dialog's Close only closes it: said as the dialog's submit, nothing is sent; said as a plain click, it's refused", { skip }, async () => {
  const run = newRun("dialog");
  asked.length = 0;
  let p = await open(run, "/basket");
  const d = the(p, "Delivery details", "controls");
  let r = await act(run, p, { kind: "click", ref: d.ref, label: d.label });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.match(r.page.text, /two working days/);
  p = r.page;
  const c = the(p, "Close", "controls");
  assert.equal(c.submits, true);
  assert.equal(c.form.method, "dialog");
  r = await act(run, p, { kind: "click", ref: c.ref, label: c.label });
  assert.equal(r.ok, false, "a submit said as a plain click isn't the read's control");
  assert.equal(r.error.code, "label_mismatch");
  r = await act(run, p, { kind: "click", ref: c.ref, label: c.label, submits: true, form: c.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.doesNotMatch(r.page.text, /two working days/);
  assert.deepEqual(asked, ["GET shop.test /basket"], "the shop got nothing more");
});

async function fillIn(run, p, label, value, keys) {
  const f = the(p, label, "fields");
  return act(run, p, { kind: "fill", ref: f.ref, label: f.label, value, ...(keys ? { keys: true, submits: true, form: f.form } : {}) });
}

test("Enter typed into People, with every value inside the page's bounds: the booking goes as typed, even over a value it replaced", { skip }, async () => {
  const run = newRun("book-enter-in");
  asked.length = 0;
  let p = await open(run, "/book");
  let r = await fillIn(run, p, "People", "12");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = await fillIn(run, r.page, "Day", "2026-12-20");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = await fillIn(run, r.page, "People", "4\n", true);
  assert.equal(r.ok, true, "the 12 it replaces isn't what goes: " + JSON.stringify(r.error));
  assert.deepEqual(got("/booked"), ["GET shop.test /booked?day=2026-12-20&people=4"]);
});

test("Enter typed into People while Day is before the page's first: refused form_invalid, and the shop gets nothing", { skip }, async () => {
  const run = newRun("book-enter-day");
  asked.length = 0;
  let p = await open(run, "/book");
  let r = await fillIn(run, p, "Day", "2026-12-01");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = await fillIn(run, r.page, "People", "4\n", true);
  assert.equal(r.ok, false, "a typed Enter the page's validation stops is never said done: " + JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "form_invalid");
  assert.deepEqual(got("/booked"), []);
});

test("Enter typed into People with a party over the page's most: the typed value itself is read, refused form_invalid", { skip }, async () => {
  const run = newRun("book-enter-over");
  asked.length = 0;
  let p = await open(run, "/book");
  let r = await fillIn(run, p, "Day", "2026-12-20");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = await fillIn(run, r.page, "People", "12\n", true);
  assert.equal(r.ok, false, "a value over max typed with its Enter is never said done: " + JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "form_invalid");
  assert.deepEqual(got("/booked"), []);
});

test("Join the waitlist (formnovalidate) sends the values outside the bounds, and the shop decides", { skip }, async () => {
  const run = newRun("book-fnv");
  asked.length = 0;
  let p = await open(run, "/book");
  for (const [label, value] of [["Day", "2026-12-01"], ["People", "12"]]) {
    const r = await fillIn(run, p, label, value);
    assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
    p = r.page;
  }
  const b = the(p, "Join the waitlist", "controls");
  const r = await act(run, p, { kind: "click", ref: b.ref, label: b.label, submits: true, form: b.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/waitlist"), ["GET shop.test /waitlist?day=2026-12-01&people=12"]);
});
