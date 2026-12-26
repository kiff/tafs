import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const short = `<h1>Code</h1><form method="get" action="/code">
  <label for="z">Postcode</label><input id="z" name="zip" maxlength="5">
  <button type="submit">Check the postcode</button></form>`;
const long = `<h1>Nickname</h1><form method="get" action="/nick">
  <label for="n">Nickname</label><input id="n" name="nick" minlength="6">
  <label for="t">Tag</label><input id="t" name="tag" minlength="3">
  <button type="submit">Save the nickname</button></form>`;
const courier = `<h1>Courier</h1><form method="get" action="/courier">
  <label for="c">Note to the courier</label><textarea id="c" name="note" maxlength="20"></textarea>
  <button type="submit">Send the note</button></form>`;
const custom = `<h1>Delivery</h1><form method="get" action="/deliver">
  <label for="d">Delivery day</label><input id="d" name="day">
  <button type="submit">Choose the day</button></form>
  <script>const d = document.getElementById("d");
  d.addEventListener("input", () => d.setCustomValidity(d.value === "Sunday" ? "We don't deliver on Sundays" : ""));</script>`;
const own = `<h1>Subscribe</h1><form method="get" action="/sub" id="f">
  <label for="e">Topic</label><input id="e" name="topic">
  <button type="submit">Follow the topic</button></form>
  <script>document.getElementById("f").addEventListener("submit", (ev) => { ev.preventDefault();
    fetch("/api/sub?topic=" + encodeURIComponent(document.getElementById("e").value)); });</script>`;
const when = `<h1>Visit</h1><form method="get" action="/visit">
  <label for="t">When</label><input id="t" type="datetime-local" name="when">
  <label for="w">Week</label><input id="w" type="week" name="week">
  <button type="submit">Book the visit</button></form>`;
const note = `<h1>Note</h1><form method="get" action="/note">
  <label for="s">Subject</label><input id="s" name="subject">
  <div id="body" contenteditable="true" aria-label="Message" role="textbox"></div>
  <button type="submit">Send the note</button></form>`;

const posted = `<h1>Alerts</h1><form method="get" action="/alerts" id="g">
  <label for="k">Keyword</label><input id="k" name="keyword">
  <button type="submit">Follow the keyword</button></form>
  <script>document.getElementById("g").addEventListener("submit", (ev) => { ev.preventDefault();
    fetch("/api/alerts", { method: "POST", body: new URLSearchParams({ keyword: document.getElementById("k").value }) }); });</script>`;

function answer(u) {
  switch (u.pathname) {
    case "/postcode": return page("Code", short);
    case "/nickname": return page("Nickname", long);
    case "/delivery": return page("Delivery", custom);
    case "/couriers": return page("Courier", courier);
    case "/subscribe": return page("Subscribe", own);
    case "/visits": return page("Visit", when);
    case "/notes": return page("Note", note);
    case "/keywords": return page("Alerts", posted);
    case "/api/sub": return "ok";
    case "/code": case "/courier": case "/nick": case "/deliver": case "/sub": case "/visit": case "/note":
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
    const body = req.method === "GET" ? answer(u) : u.pathname === "/api/alerts" ? "ok" : null;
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

async function marked(name, path, fills, button) {
  const run = newRun(name);
  asked.length = 0;
  let p = await open(run, path);
  for (const [label, value] of fills) p = await fill(run, p, label, value);
  return { run, p, r: await submit(run, p, button) };
}
const settle = () => new Promise((ok) => setTimeout(ok, 800));

test("a value past the field's maxlength, which a person couldn't type, is refused at the submit, and nothing goes", { skip }, async () => {
  const { r } = await marked("long-code", "/postcode", [["Postcode", "740001234"]], "Check the postcode");
  assert.equal(r.ok, false, "a value longer than the field takes went");
  assert.equal(r.error.code, "form_invalid");
  assert.deepEqual(got("/code"), []);
});

test("the same field typed key by key with an Enter past its maxlength is refused too, and nothing goes", { skip }, async () => {
  const run = newRun("long-code-typed");
  asked.length = 0;
  const p = await open(run, "/postcode");
  const f = the(p, "Postcode", "fields");
  const r = await act(run, p, { kind: "fill", ref: f.ref, label: f.label, value: "740001234\n", keys: true, submits: true, form: f.form });
  assert.equal(r.ok, false, "a typed value longer than the field takes went");
  assert.equal(r.error.code, "form_invalid");
  assert.deepEqual(got("/code"), []);
});

test("a value within the maxlength goes as it was filled", { skip }, async () => {
  const { r } = await marked("code", "/postcode", [["Postcode", "74000"]], "Check the postcode");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/code"), ["GET shop.test /code?zip=74000"]);
});

test("a value short of the field's minlength, which the browser would stop, is refused at the submit, and nothing goes", { skip }, async () => {
  const { r } = await marked("short-nick", "/nickname", [["Nickname", "Al"]], "Save the nickname");
  assert.equal(r.ok, false, "a value shorter than the field asks went");
  assert.equal(r.error.code, "form_invalid");
  assert.deepEqual(got("/nick"), []);
});

test("a value at the minlength goes, and an empty field with a minlength isn't held by it", { skip }, async () => {
  const { r } = await marked("nick", "/nickname", [["Nickname", "Alexis"]], "Save the nickname");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/nick"), ["GET shop.test /nick?nick=Alexis&tag="]);
});

test("a textarea filled past its maxlength, its line breaks counted, is refused at the submit, and nothing goes", { skip }, async () => {
  const { r } = await marked("long-note", "/couriers", [["Note to the courier", "Ring twice\nthen wait\nby the door"]], "Send the note");
  assert.equal(r.ok, false, "a note longer than the box takes went");
  assert.equal(r.error.code, "form_invalid");
  assert.deepEqual(got("/courier"), []);
});

test("the same textarea within its maxlength goes as it was filled", { skip }, async () => {
  const { r } = await marked("note-ok", "/couriers", [["Note to the courier", "Ring twice\nthen wait"]], "Send the note");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/courier"), ["GET shop.test /courier?note=Ring+twice%0D%0Athen+wait"]);
});

test("a message the page's own script sets on a field (setCustomValidity) refuses the submit, and nothing goes", { skip }, async () => {
  const { r } = await marked("sunday", "/delivery", [["Delivery day", "Sunday"]], "Choose the day");
  assert.equal(r.ok, false, "a field the page holds as invalid went");
  assert.equal(r.error.code, "form_invalid");
  assert.deepEqual(got("/deliver"), []);
});

test("a submit the page's own script takes over with a GET fetch isn't the marked form: form_mismatch, and the form's address is never loaded", { skip }, async () => {
  const { r } = await marked("own-get", "/subscribe", [["Topic", "teapots"]], "Follow the topic");
  await settle();
  assert.equal(r.ok, false, "a submit that never sent the marked form came back done");
  assert.equal(r.error.code, "form_mismatch");
  assert.deepEqual(got("/sub"), []);
  // A GET the page's own script sends while a GET mark runs isn't fenced (docs/chrome.md, the send fence): it reached the site.
  assert.deepEqual(got("/api/sub"), ["GET shop.test /api/sub?topic=teapots"]);
});

test("a submit the page's own script takes over with a POST fetch is fenced: form_mismatch, and nothing reaches the site", { skip }, async () => {
  const { r } = await marked("own-post", "/keywords", [["Keyword", "matcha"]], "Follow the keyword");
  await settle();
  assert.equal(r.ok, false, "a submit that never sent the marked form came back done");
  assert.equal(r.error.code, "form_mismatch");
  assert.deepEqual(asked.filter((x) => !x.startsWith("GET shop.test /keywords")), []);
});

test("a form with only a date-and-time and a week field has no shown field, so its button says its site alone", { skip }, async () => {
  const run = newRun("visit");
  asked.length = 0;
  const p = await open(run, "/visits");
  const b = the(p, "Book the visit", "controls");
  assert.equal(b.submits, true);
  assert.deepEqual(b.form, { host: new URL(h.sites.url("shop.test")).origin }, "a form with no shown field was marked as a search");
});

test("a contenteditable box isn't offered as a field, and the form sends only its own entries", { skip }, async () => {
  const { p, r } = await marked("note", "/notes", [["Subject", "Hello"]], "Send the note");
  assert.equal((p.fields || []).some((f) => f.label === "Message"), false, "a contenteditable box was offered as a field");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/note"), ["GET shop.test /note?subject=Hello"]);
});
