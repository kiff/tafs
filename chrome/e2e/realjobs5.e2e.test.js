// Real jobs, batch 5: a preferences form of a checkbox and radios, a sign-in form on a test page (the taf types no password),
// and a list over two pages, followed by a link and come back from. Each checks the extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the shop got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const prefs = `<form method="get" action="/prefs"><fieldset><legend>Emails</legend>
  <input type="checkbox" id="u" name="updates"><label for="u">Order updates by email</label>
  <input type="checkbox" id="n" name="news" checked><label for="n">News and offers</label></fieldset>
  <fieldset><legend>How often</legend>
  <input type="radio" id="d" name="freq" value="daily" checked><label for="d">Daily</label>
  <input type="radio" id="w" name="freq" value="weekly"><label for="w">Weekly</label></fieldset>
  <button type="submit">Save preferences</button></form>`;

const signin = `<form method="get" action="/session"><label for="e">Shop username</label><input id="e" name="user" type="text">
  <label for="p">Password</label><input id="p" name="password" type="password"><button type="submit">Sign in</button></form>`;

const list = (n) => page("Shirts, page " + n, `<h1>Shirts, page ${n}</h1><ul>${n === 1 ? "<li>Linen shirt, €42.00</li><li>Oxford shirt, €38.00</li>" : "<li>Flannel shirt, €45.00</li>"}</ul>` +
  (n === 1 ? `<a href="/shirts?page=2">Next page</a>` : `<a href="/shirts?page=1">Previous page</a>`));

function answer(u) {
  const q = u.searchParams;
  switch (u.pathname) {
    case "/account/emails": return page("Email preferences", `<h1>Email preferences</h1>${prefs}`);
    case "/prefs": return page("Saved", `<h1>Saved</h1><p>updates=${q.get("updates") || "off"} news=${q.get("news") || "off"} freq=${q.get("freq")}</p>`);
    case "/signin": return page("Sign in", `<h1>Sign in to the shop</h1>${signin}`);
    case "/session": return page("Signed in", `<h1>Welcome back</h1>`);
    case "/shirts": return list(q.get("page") === "2" ? 2 : 1);
  }
  return null;
}

before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    const u = new URL(req.url, "https://x");
    asked.push(req.method + " shop.test " + req.url);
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
const got = (path) => asked.filter((x) => x.startsWith("GET shop.test " + path));

test("a preferences form: a box ticked, one unticked and a radio chosen send exactly those values", { skip }, async () => {
  const run = newRun("prefs");
  asked.length = 0;
  let p = await open(run, "/account/emails");
  for (const [label, value] of [["Order updates by email", "checked"], ["News and offers", "unchecked"], ["Weekly", "checked"]]) {
    const f = the(p, label, "fields");
    const r = await act(run, p, { kind: "check", ref: f.ref, label: f.label, value });
    assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
    p = r.page;
  }
  // A radio is unchecked only by choosing another of its group.
  const w = the(p, "Weekly", "fields");
  const off = await act(run, p, { kind: "check", ref: w.ref, label: w.label, value: "unchecked" });
  assert.equal(off.ok, false, JSON.stringify(off).slice(0, 300));
  const save = the(p, "Save preferences", "controls");
  const r = await act(run, p, { kind: "click", ref: save.ref, label: save.label, submits: true, form: save.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/prefs"), ["GET shop.test /prefs?updates=on&freq=weekly"], "the news box went unticked, and nothing else was sent");
  assert.match(r.page.text, /updates=on news=off freq=weekly/);
});

test("a sign-in form on a test page: the username is typed, the password never is, and nothing is sent", { skip }, async () => {
  const run = newRun("signin");
  asked.length = 0;
  let p = await open(run, "/signin");
  const u = the(p, "Shop username", "fields");
  let r = await act(run, p, { kind: "fill", ref: u.ref, label: u.label, value: "test-user" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const pw = the(p, "Password", "fields");
  for (const a of [{ kind: "fill", value: "not-a-real-one" }, { kind: "fill", value: "x\n", keys: true }, { kind: "press", value: "Enter" }]) {
    const no = await act(run, p, { ...a, ref: pw.ref, label: pw.label });
    assert.equal(no.ok, false, JSON.stringify(a) + " " + JSON.stringify(no).slice(0, 300));
    assert.equal(no.error.code, "secret_field", JSON.stringify(no.error));
  }
  assert.deepEqual(got("/session"), [], "no sign-in was sent");
});

test("a list over two pages: a link followed and back, and a read from the page left can't act", { skip }, async () => {
  const run = newRun("pages");
  asked.length = 0;
  const p1 = await open(run, "/shirts");
  assert.match(p1.text, /Linen shirt, €42\.00/);
  const next = the(p1, "Next page", "links");
  let r = await act(run, p1, { kind: "click", ref: next.ref, label: next.label, to: new URL(next.url).hostname });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const p2 = r.page;
  assert.match(p2.text, /Flannel shirt, €45\.00/);
  assert.deepEqual(got("/shirts?page=2"), ["GET shop.test /shirts?page=2"]);
  r = await act(run, p2, { kind: "back" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.match(r.page.text, /Shirts, page 1/);
  // Page 2's read, now on page 1: refused, nothing loads.
  const prev = the(p2, "Previous page", "links");
  const stale = await act(run, p2, { kind: "click", ref: prev.ref, label: prev.label, to: new URL(prev.url).hostname });
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, "page_changed", JSON.stringify(stale.error));
  assert.deepEqual(got("/shirts?page=1"), [], "the stale link wasn't followed");
});
