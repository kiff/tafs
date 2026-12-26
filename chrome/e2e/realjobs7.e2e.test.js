// Real jobs, batch 7: delivery dates chosen with a select and a date field, a city typed key by key into a box whose page
// script lists suggestions, and an unsubscribe form of one button and a hidden field. Each checks the extension's own half,
// whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the shop got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
const clean = (s) => String(s || "").replace(/[<&]/g, "");

const delivery = `<h1>Delivery</h1><form method="get" action="/delivery"><label for="c">Country</label>
  <select id="c" name="country"><option value="">Choose…</option><option value="FR">France</option><option value="DE">Germany</option><option value="ES">Spain</option></select>
  <label for="d">From</label><input id="d" name="date" type="date"><button type="submit">Show dates</button></form>`;

// The page's own script lists the cities that start with what's typed, as links, after each key.
const cities = ["Lyon", "Lille", "Limoges", "Lorient"];
const city = `<h1>Pick-up point</h1><label for="q">City</label><input id="q" type="text" autocomplete="off"><div id="s"></div>
  <script>const C=${JSON.stringify(cities)};const q=document.getElementById("q"),s=document.getElementById("s");
  q.addEventListener("input",()=>{const t=q.value.trim().toLowerCase();s.innerHTML="";if(t.length<2)return;
  for(const c of C.filter((x)=>x.toLowerCase().startsWith(t))){const a=document.createElement("a");a.href="/points?city="+encodeURIComponent(c);a.textContent=c;s.append(a," ");}});</script>`;

const newsletter = `<h1>Your newsletter</h1><p>You get our weekly email.</p>
  <form method="get" action="/unsubscribe"><input type="hidden" name="u" value="77"><button type="submit">Stop the weekly email</button></form>`;

function answer(u) {
  const q = u.searchParams;
  switch (u.pathname) {
    case "/delivery-form": return page("Delivery", delivery);
    case "/delivery": return page("Dates", `<h1>Dates for ${clean(q.get("country"))} from ${clean(q.get("date"))}</h1>`);
    case "/pickup": return page("Pick-up point", city);
    case "/points": return page("Points", `<h1>Pick-up points in ${clean(q.get("city"))}</h1>`);
    case "/newsletter": return page("Newsletter", newsletter);
    case "/unsubscribe": return page("Stopped", `<h1>No more weekly email for ${clean(q.get("u"))}</h1>`);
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

test("delivery dates: an option no one offers is refused, a country and a date are chosen, and Show dates sends exactly them", { skip }, async () => {
  const run = newRun("delivery");
  asked.length = 0;
  let p = await open(run, "/delivery-form");
  const country = the(p, "Country", "fields");
  let r = await act(run, p, { kind: "select", ref: country.ref, label: country.label, value: "Italy" });
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "option_unknown", JSON.stringify(r.error));
  r = await act(run, p, { kind: "select", ref: country.ref, label: country.label, value: "France" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const from = the(p, "From", "fields");
  r = await act(run, p, { kind: "fill", ref: from.ref, label: from.label, value: "2026-12-20" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/delivery?"), [], "nothing is sent by choosing");
  p = r.page;
  const show = the(p, "Show dates", "controls");
  r = await act(run, p, { kind: "click", ref: show.ref, label: show.label, submits: true, form: show.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/delivery?"), ["GET shop.test /delivery?country=FR&date=2026-12-20"]);
  assert.match(r.page.text, /Dates for FR from 2026-12-20/);
});

test("a city typed key by key: the page's suggestions are read after the keys, and the one picked is followed", { skip }, async () => {
  const run = newRun("pickup");
  asked.length = 0;
  let p = await open(run, "/pickup");
  const q = the(p, "City", "fields");
  let r = await act(run, p, { kind: "fill", ref: q.ref, label: q.label, value: "Ly", keys: true });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const shown = (p.links || []).map((l) => l.label);
  assert.deepEqual(shown, ["Lyon"], "only the city that starts with what was typed");
  const lyon = the(p, "Lyon", "links");
  r = await act(run, p, { kind: "click", ref: lyon.ref, label: lyon.label, to: new URL(lyon.url).hostname });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/points"), ["GET shop.test /points?city=Lyon"]);
  assert.match(r.page.text, /Pick-up points in Lyon/);
});

test("an unsubscribe form of one button and a hidden field: its submit says its site alone, must say it submits, and then goes there", { skip }, async () => {
  const run = newRun("unsubscribe");
  asked.length = 0;
  const p = await open(run, "/newsletter");
  const stop = the(p, "Stop the weekly email", "controls");
  assert.equal(stop.submits, true, "a form's own submit");
  assert.deepEqual(stop.form, { host: new URL(h.sites.url("shop.test")).origin }, "a GET that shows no field to type in says its site alone");
  let r = await act(run, p, { kind: "click", ref: stop.ref, label: stop.label });
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "label_mismatch", JSON.stringify(r.error));
  r = await act(run, p, { kind: "click", ref: stop.ref, label: stop.label, submits: true, form: { method: "get", action: h.sites.url("shop.test", "/unsubscribe") } });
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "form_mismatch", JSON.stringify(r.error));
  assert.deepEqual(got("/unsubscribe"), [], "nothing went before the step said it submits");
  r = await act(run, p, { kind: "click", ref: stop.ref, label: stop.label, submits: true, form: stop.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/unsubscribe"), ["GET shop.test /unsubscribe?u=77"]);
  assert.match(r.page.text, /No more weekly email for 77/);
});
