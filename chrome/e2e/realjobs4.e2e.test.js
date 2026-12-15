// Real jobs, batch 4: a form over two pages (an order looked up, then its delivery slot chosen), a search whose answer redirects
// off the run's sites, and a search sent with Enter in the box. Each checks the extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the shop got, as "METHOD host path?query"

const page = (title, body, script = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}${script ? `<script>${script}</script>` : ""}</body></html>`;

const box = (action = "/search") => `<form method="get" action="${action}" role="search"><label for="q">Search the shop</label><input id="q" name="q" type="search"><button type="submit">Search</button></form>`;

const lookup = `<form method="get" action="/lookup"><label for="o">Order number</label><input id="o" name="order" type="text"><button type="submit">Find order</button></form>`;
const slots = (order) => `<form method="get" action="/slot"><input type="hidden" name="order" value="${order}">
  <label for="s">Delivery slot</label><select id="s" name="slot"><option value="morning">Morning, 8–12</option><option value="evening">Evening, 18–21</option></select>
  <button type="submit">Choose slot</button></form>`;

function answer(u) {
  const q = u.searchParams;
  switch (u.pathname) {
    case "/": return page("Shop", `<h1>The shop</h1>${box()}`);
    case "/away": return page("Shop", `<h1>The shop</h1>${box("/leave")}`);
    case "/redelivery": return page("Redelivery", `<h1>Book a redelivery</h1>${lookup}`);
    case "/lookup": {
      const o = (q.get("order") || "").replace(/\D/g, "");
      return o === "1042" ? page("Order 1042", `<h1>Order 1042</h1><p>Linen shirt, missed on 2 Dec.</p>${slots(o)}`) : page("Not found", `<h1>No order ${o}</h1>`);
    }
    case "/slot": return page("Booked", `<h1>Redelivery booked</h1><p>Order ${(q.get("order") || "").replace(/\D/g, "")}, ${q.get("slot") === "evening" ? "evening, 18–21" : "morning, 8–12"}.</p>`);
    case "/search": return page("Results", `<h1>Results for ${(q.get("q") || "").replace(/[<&]/g, "")}</h1><p>${/linen/i.test(q.get("q") || "") ? "Linen shirt, €42.00" : "Nothing found"}</p>`);
  }
  return null;
}

before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    const u = new URL(req.url, "https://x");
    asked.push(req.method + " shop.test " + req.url);
    // The shop's search on /leave sends the taf to another site's results.
    if (u.pathname === "/leave") return res.writeHead(302, { location: h.sites.url("other.test", "/results?" + u.searchParams) }).end();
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
const otherHits = () => h.sites.hits.filter((x) => x.startsWith("other.test "));

test("a form over two pages: each page's form sends exactly its own fields, and the first page's read can't act on the second", { skip }, async () => {
  const run = newRun("two-pages");
  asked.length = 0;
  let p = await open(run, "/redelivery");
  const o = the(p, "Order number", "fields");
  let r = await act(run, p, { kind: "fill", ref: o.ref, label: o.label, value: "1042" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const first = r.page;
  const find = the(first, "Find order", "controls");
  r = await act(run, first, { kind: "click", ref: find.ref, label: find.label, submits: true, form: find.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/lookup"), ["GET shop.test /lookup?order=1042"]);
  p = r.page;
  assert.match(p.text, /missed on 2 Dec/);
  // The first page's read, on the second page: refused, nothing sent.
  const stale = await act(run, first, { kind: "click", ref: find.ref, label: find.label, submits: true, form: find.form });
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, "page_changed", JSON.stringify(stale.error));
  assert.equal(got("/lookup").length, 1, "the lookup went once");
  const s = the(p, "Delivery slot", "fields");
  r = await act(run, p, { kind: "select", ref: s.ref, label: s.label, value: "Evening, 18–21" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const choose = the(p, "Choose slot", "controls");
  assert.equal(choose.form?.method, "get", JSON.stringify(choose));
  r = await act(run, p, { kind: "click", ref: choose.ref, label: choose.label, submits: true, form: choose.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/slot"), ["GET shop.test /slot?order=1042&slot=evening"], "the hidden order went with the slot, and nothing else");
  assert.match(r.page.text, /Order 1042, evening, 18–21/);
});

test("a search whose answer redirects off the run's sites: the shop is asked, the other site never is, and the step says so", { skip }, async () => {
  const run = newRun("redirect-after-submit");
  asked.length = 0;
  const before = otherHits().length;
  let p = await open(run, "/away");
  const q = the(p, "Search the shop", "fields");
  const r = await act(run, p, { kind: "fill", ref: q.ref, label: q.label, value: "linen shirt" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const go = the(p, "Search", "controls");
  const sent = await act(run, p, { kind: "click", ref: go.ref, label: go.label, submits: true, form: go.form });
  assert.deepEqual(got("/leave"), ["GET shop.test /leave?q=linen+shirt"], "the shop's own address was asked");
  assert.equal(otherHits().length, before, "other.test was never asked: " + JSON.stringify(otherHits()));
  assert.ok(!(sent.ok && /Results for/.test(sent.page?.text || "")), "no page off the sites was read: " + JSON.stringify(sent).slice(0, 400));
});

test("a search sent with Enter in the box: held to the form as a click is, exactly that query, and refused unsaid", { skip }, async () => {
  const run = newRun("enter");
  asked.length = 0;
  let p = await open(run, "/");
  const q = the(p, "Search the shop", "fields");
  let r = await act(run, p, { kind: "fill", ref: q.ref, label: q.label, value: "linen shirt" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const box = the(p, "Search the shop", "fields");
  // Enter not said as a submit: refused, nothing loads.
  const unsaid = await act(run, p, { kind: "press", ref: box.ref, label: box.label, value: "Enter" });
  assert.equal(unsaid.ok, false, JSON.stringify(unsaid).slice(0, 300));
  assert.deepEqual(got("/search"), []);
  r = await act(run, p, { kind: "press", ref: box.ref, label: box.label, value: "Enter", submits: true, form: box.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/search"), ["GET shop.test /search?q=linen+shirt"]);
  assert.match(r.page.text, /Linen shirt, €42\.00/);
});
