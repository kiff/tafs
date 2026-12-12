// Real jobs, batch 9: a basket's delivery choice and gift wrap, then its total updated; and an order list paged to its
// second page. Each checks the extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the shop got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
const clean = (s) => String(s || "").replace(/[<&]/g, "");

const basket = `<h1>Your basket</h1><form method="get" action="/basket/total">
  <label for="d">Delivery</label><select id="d" name="delivery"><option value="standard">Standard</option>
  <option value="express">Express</option><option value="today" disabled>Same day (sold out)</option></select>
  <fieldset><legend>Wrap</legend>
  <input type="radio" id="w0" name="wrap" value="none" checked><label for="w0">No wrap</label>
  <input type="radio" id="w1" name="wrap" value="paper"><label for="w1">Paper</label>
  <input type="radio" id="w2" name="wrap" value="box"><label for="w2">Box</label></fieldset>
  <button type="submit">Update total</button></form>`;

const orders = (n) => `<h1>Your orders, page ${n}</h1><ul>${[1, 2, 3].map((i) => `<li>Order ${(n - 1) * 3 + i}</li>`).join("")}</ul>
  ${n < 2 ? `<a href="/orders?page=${n + 1}" rel="next">Next page</a>` : ""}`;

function answer(u) {
  const q = u.searchParams;
  switch (u.pathname) {
    case "/basket": return page("Basket", basket);
    case "/basket/total": return page("Total", `<h1>Total with ${clean(q.get("delivery"))}, ${clean(q.get("wrap"))}</h1>`);
    case "/orders": return page("Orders", orders(Number(q.get("page") || 1)));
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

test("a basket's delivery: a sold-out choice and a made-up one are refused, Express is chosen and read back", { skip }, async () => {
  const run = newRun("delivery");
  asked.length = 0;
  let p = await open(run, "/basket");
  const d = the(p, "Delivery", "fields");
  assert.equal(d.value, "Standard");
  assert.deepEqual(d.options, ["Standard", "Express", "Same day (sold out)"]);
  let r = await act(run, p, { kind: "select", ref: d.ref, label: d.label, value: "Same day (sold out)" });
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "disabled", JSON.stringify(r.error));
  r = await act(run, p, { kind: "select", ref: d.ref, label: d.label, value: "Overnight" });
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "option_unknown", JSON.stringify(r.error));
  r = await act(run, p, { kind: "select", ref: d.ref, label: d.label, value: "Express" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  assert.equal(the(p, "Delivery", "fields").value, "Express");
  assert.deepEqual(got("/basket/total"), [], "choosing sends nothing");
});

test("gift wrap: a radio is checked by choosing it, a checked one is never unchecked, and Update total sends both choices", { skip }, async () => {
  const run = newRun("wrap");
  asked.length = 0;
  let p = await open(run, "/basket");
  const none = the(p, "No wrap", "fields");
  let r = await act(run, p, { kind: "check", ref: none.ref, label: none.label, value: "unchecked" });
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "bad_step", JSON.stringify(r.error));
  const box = the(p, "Box", "fields");
  r = await act(run, p, { kind: "check", ref: box.ref, label: box.label, value: "checked" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  assert.equal(the(p, "Box", "fields").value, "checked");
  assert.equal(the(p, "No wrap", "fields").value, "", "the group's other choice is cleared");
  const d = the(p, "Delivery", "fields");
  r = await act(run, p, { kind: "select", ref: d.ref, label: d.label, value: "Express" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const go = the(p, "Update total", "controls");
  r = await act(run, p, { kind: "click", ref: go.ref, label: go.label, submits: true, ...(go.form ? { form: go.form } : {}) });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/basket/total"), ["GET shop.test /basket/total?delivery=express&wrap=box"]);
  assert.match(r.page.text, /Total with express, box/);
});

test("an order list: Next page follows its link to page 2, and page 2 has no Next page", { skip }, async () => {
  const run = newRun("paging");
  asked.length = 0;
  const p = await open(run, "/orders");
  assert.match(p.text, /Order 3/);
  const next = the(p, "Next page", "links");
  const r = await act(run, p, { kind: "click", ref: next.ref, label: next.label, to: new URL(next.url).hostname });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  // The read's address goes up without its query (docs/chrome.md): page 2 shows in the text and in what the shop got.
  assert.match(r.page.url, /\/orders$/);
  assert.match(r.page.text, /Order 4/);
  assert.equal((r.page.links || []).some((l) => l.label === "Next page"), false);
  assert.deepEqual(got("/orders"), ["GET shop.test /orders", "GET shop.test /orders?page=2"]);
  assert.equal(r.page.url.includes("?"), false, "no query goes up");
});
