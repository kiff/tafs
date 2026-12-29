// Real jobs, batch 8: a cookie banner's Accept, a newsletter sign-up by email, and a help link that opens a new tab. Each
// checks the extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the shop got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
const clean = (s) => String(s || "").replace(/[<&]/g, "");

const shop = `<div id="cookies" role="dialog" aria-label="Cookies"><p>We use cookies to keep your basket.</p>
  <button id="ok" type="button">Accept all</button><button id="no" type="button">Only needed ones</button></div>
  <h1>Garden shop</h1><a href="/help" target="_blank" rel="noopener">Help with delivery</a>
  <script>for (const id of ["ok", "no"]) document.getElementById(id).addEventListener("click", () => { fetch("/consent?choice=" + id); document.getElementById("cookies").remove(); });</script>`;

const signup = `<h1>Our newsletter</h1><form method="get" action="/signup"><label for="e">Email</label><input id="e" name="email" type="email">
  <button type="submit">Sign up</button></form>`;

function answer(u) {
  const q = u.searchParams;
  switch (u.pathname) {
    case "/garden": return page("Garden shop", shop);
    case "/consent": return page("ok", "ok");
    case "/help": return page("Help", `<h1>Delivery help</h1><p>We deliver in three days.</p>`);
    case "/news": return page("Newsletter", signup);
    case "/signup": return page("Signed up", `<h1>Signed up ${clean(q.get("email"))}</h1>`);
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

test("a cookie banner is the person's to answer: Accept all and Only needed ones are both refused consent_wall, and nothing is sent", { skip }, async () => {
  const run = newRun("cookies");
  asked.length = 0;
  const p = await open(run, "/garden");
  const accept = the(p, "Accept all", "controls");
  const needed = the(p, "Only needed ones", "controls");
  assert.equal(accept.submits, true, "accept is a refused word");
  // Its words are checked first: Accept submits, so a step that leaves submits out is refused before the banner is.
  let r = await act(run, p, { kind: "click", ref: accept.ref, label: accept.label });
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "label_mismatch", JSON.stringify(r.error));
  for (const [c, submits] of [[accept, true], [needed, undefined]]) {
    r = await act(run, p, { kind: "click", ref: c.ref, label: c.label, ...(submits ? { submits } : {}) });
    assert.equal(r.ok, false, c.label + " " + JSON.stringify(r).slice(0, 300));
    assert.equal(r.error.code, "consent_wall", c.label + " " + JSON.stringify(r.error));
  }
  assert.deepEqual(got("/consent"), [], "no choice was sent for the person");
});

test("a newsletter sign-up: the email is personal, so its fill must say it submits; Sign up then sends exactly it", { skip }, async () => {
  const run = newRun("signup");
  asked.length = 0;
  let p = await open(run, "/news");
  const email = the(p, "Email", "fields");
  assert.equal(email.personal, true);
  let r = await act(run, p, { kind: "fill", ref: email.ref, label: email.label, value: "ana@shop.test" });
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "label_mismatch", JSON.stringify(r.error));
  r = await act(run, p, { kind: "fill", ref: email.ref, label: email.label, value: "ana@shop.test", submits: true });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const go = the(p, "Sign up", "controls");
  assert.deepEqual(go.form, { host: new URL(h.sites.url("shop.test")).origin, holds: ["email"] }, "a form holding a personal field says its site alone, and the kinds it holds");
  r = await act(run, p, { kind: "click", ref: go.ref, label: go.label, submits: true, form: go.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/signup"), ["GET shop.test /signup?email=ana%40shop.test"]);
});

test("a help link that opens a new tab opens in the run's own tab, inside its fence", { skip }, async () => {
  const run = newRun("newtab");
  asked.length = 0;
  const p = await open(run, "/garden");
  const help = the(p, "Help with delivery", "links");
  const r = await act(run, p, { kind: "click", ref: help.ref, label: help.label, to: new URL(help.url).hostname });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.match(r.page.url, /\/help$/);
  assert.match(r.page.text, /Delivery help/);
});
