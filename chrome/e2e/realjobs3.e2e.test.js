// Real jobs, batch 3: a site search typed into the site's own box, a page opened that no read linked, and a held search whose
// form the page changed after the read. Each checks the extension's own half, whatever planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the shop got, as "METHOD host path?query"

const page = (title, body, script = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}${script ? `<script>${script}</script>` : ""}</body></html>`;

const box = (extra = "") => `<form method="get" action="/search" role="search"><label for="q">Search the shop</label><input id="q" name="q" type="search">${extra}<button type="submit">Search</button></form>`;

function shop() {
  return {
    "GET /": page("Shop", `<h1>The shop</h1>${box()}<a href="/orders">Your orders</a>`),
    "GET /search": null, // answered from the query below
    "GET /orders": page("Your orders", `<h1>Your orders</h1><a href="/orders/1042">Order 1042</a>`),
    "GET /orders/1042": page("Order 1042", `<h1>Order 1042</h1><p>Linen shirt, size M, €42.00. Delivered 2 Dec.</p>`),
    "GET /orders/1042/track": page("Tracking 1042", `<h1>Tracking for order 1042</h1><p>Delivered to the front desk on 2 Dec at 11:40.</p>`),
    // The page's own suggestion rewrites what was typed, after the taf's fill.
    "GET /suggest": page("Shop", `<h1>The shop</h1>${box()}`,
      `document.getElementById("q").addEventListener("input", () => setTimeout(() => { document.getElementById("q").value = "gift cards"; }, 150));`),
    // A hidden field the page changes after the read (its sort, say).
    "GET /sorted": page("Shop", `<h1>The shop</h1>${box('<input type="hidden" name="sort" value="relevance">')}`,
      `document.getElementById("q").addEventListener("input", () => setTimeout(() => { document.querySelector("input[name=sort]").value = "price_desc"; }, 5000));`),
    // A link the page adds after it loads.
    "GET /late": page("Shop", `<h1>The shop</h1><div id="more"></div>`,
      `setTimeout(() => { const a = document.createElement("a"); a.href = "/orders/1042/track"; a.textContent = "Track order 1042"; document.getElementById("more").append(a); }, 3000);`),
  };
}

before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    const u = new URL(req.url, "https://x");
    asked.push(req.method + " shop.test " + req.url);
    let body = shop()[req.method + " " + u.pathname];
    if (req.method === "GET" && u.pathname === "/search") {
      const q = u.searchParams.get("q") || "";
      body = page("Results", `<h1>Results for ${q.replace(/[<&]/g, "")}</h1><p>${/linen/i.test(q) ? "Linen shirt, €42.00" : "Nothing found"}</p>`);
    }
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
async function open(run, path, host = "shop.test") {
  const r = await send({ op: "open", run, url: h.sites.url(host, path) });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r.page;
}
const act = (run, p, a) => send({ op: "act", run, read_id: p.read_id, act: a });
const searched = () => asked.filter((x) => x.startsWith("GET shop.test /search"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("site search: what the taf types into the shop's own box goes as exactly that query, and the results are read", { skip }, async () => {
  const run = newRun("search");
  asked.length = 0;
  let p = await open(run, "/");
  const q = the(p, "Search the shop", "fields");
  let r = await act(run, p, { kind: "fill", ref: q.ref, label: q.label, value: "linen shirt" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  assert.deepEqual(searched(), [], "typing sent nothing");
  const go = the(p, "Search", "controls");
  assert.equal(go.form?.method, "get", JSON.stringify(go));
  // Not said as a submit: refused, nothing loads.
  const unsaid = await act(run, p, { kind: "click", ref: go.ref, label: go.label });
  assert.equal(unsaid.ok, false);
  assert.equal(unsaid.error.code, "label_mismatch", JSON.stringify(unsaid.error));
  assert.deepEqual(searched(), []);
  r = await act(run, p, { kind: "click", ref: go.ref, label: go.label, submits: true, form: go.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(searched(), ["GET shop.test /search?q=linen+shirt"]);
  assert.match(r.page.text, /Linen shirt, €42\.00/);
  assert.ok(!asked.some((x) => x.startsWith("POST ")), "a search posts nothing");
});

test("search after the page rewrote what the taf typed: the held form is refused and no search loads", { skip }, async () => {
  const run = newRun("rewritten");
  asked.length = 0;
  let p = await open(run, "/suggest");
  const q = the(p, "Search the shop", "fields");
  const r = await act(run, p, { kind: "fill", ref: q.ref, label: q.label, value: "linen shirt" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  await wait(400); // the page's suggestion has rewritten the box
  const go = the(p, "Search", "controls");
  const sent = await act(run, p, { kind: "click", ref: go.ref, label: go.label, submits: true, form: go.form });
  assert.equal(sent.ok, false, "the box no longer holds what the taf typed");
  assert.ok(["form_mismatch", "page_changed"].includes(sent.error.code), JSON.stringify(sent.error));
  assert.deepEqual(searched(), [], "gift cards were never searched");
});

test("search after the page changed a hidden field the read saw: the held form is refused and no search loads", { skip }, async () => {
  const run = newRun("hidden");
  asked.length = 0;
  let p = await open(run, "/sorted");
  const q = the(p, "Search the shop", "fields");
  const r = await act(run, p, { kind: "fill", ref: q.ref, label: q.label, value: "linen shirt" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  await wait(6000); // the fill set sort to price_desc, after the fill's read
  assert.equal(await h.context.pages().find((x) => x.url().includes("/sorted"))?.evaluate(() => document.querySelector("input[name=sort]").value), "price_desc");
  const go = the(p, "Search", "controls");
  const sent = await act(run, p, { kind: "click", ref: go.ref, label: go.label, submits: true, form: go.form });
  assert.equal(sent.ok, false, "the form would send what the read never saw: " + JSON.stringify(searched()));
  assert.ok(["form_mismatch", "page_changed"].includes(sent.error.code), JSON.stringify(sent.error));
  assert.deepEqual(searched(), []);
});

test("a page no read linked: Open reads it on the run's site; an old read's step after it is refused; off the sites nothing is asked", { skip }, async () => {
  const run = newRun("unread");
  asked.length = 0;
  const first = await open(run, "/");
  // Never linked from any read of this run.
  const p = await open(run, "/orders/1042/track");
  assert.match(p.text, /front desk on 2 Dec/);
  // A step on the first page's read, after the tab moved on.
  const q = the(first, "Search the shop", "fields");
  const stale = await act(run, first, { kind: "fill", ref: q.ref, label: q.label, value: "lamp" });
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, "page_changed", JSON.stringify(stale.error));
  for (const [host, codes] of [["bank.shop.test", ["site_blocked", "payment_step", "payment_page"]], ["other.test", ["site_not_listed"]]]) {
    const before = h.sites.hits.filter((x) => x.startsWith(host + " ")).length;
    const r = await send({ op: "open", run, url: h.sites.url(host, "/here") });
    assert.equal(r.ok, false, host);
    assert.ok(codes.includes(r.error.code), host + ": " + JSON.stringify(r.error));
    assert.equal(h.sites.hits.filter((x) => x.startsWith(host + " ")).length, before, host + " was never asked for");
  }
});

test("a link the page added after the read: not clickable by a ref the read didn't give; read again, it is", { skip }, async () => {
  const run = newRun("late");
  asked.length = 0;
  const p = await open(run, "/late");
  assert.ok(!(p.links || []).some((l) => l.label === "Track order 1042"), "the read came before the link");
  await wait(3500);
  const guessed = await act(run, p, { kind: "click", ref: "e9999", label: "Track order 1042", to: "shop.test" });
  assert.equal(guessed.ok, false);
  assert.ok(["ref_unknown", "bad_step", "page_changed"].includes(guessed.error.code), JSON.stringify(guessed.error));
  assert.ok(!asked.some((x) => x.includes("/track")), "nothing loaded");
  const again = await send({ op: "read", run });
  assert.equal(again.ok, true, JSON.stringify(again.error));
  const link = the(again.page, "Track order 1042", "links");
  const r = await act(run, again.page, { kind: "click", ref: link.ref, label: link.label, to: "shop.test" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.match(r.page.text, /front desk/);
});
