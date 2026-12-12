// Real jobs, batch 13: a long order history read in parts, and a help widget built as a web component (docs/chrome.md, "The
// structured read" and "View acts"): three reads with `max_elements` that go on from each `next_ref` and `next_print` cover
// every order once, in order; a row the page put in above the read's place answers `page_changed`, never another order; and a
// disclosure inside an open shadow root opens in place, while a closed root's words are never read. Each checks the
// extension's own half.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
const ORDERS = 120;

const orders = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Your orders</title></head><body>
<main><h1>Your orders</h1>
<ul id="orders">${Array.from({ length: ORDERS }, (_, i) => `<li>Order ${String(1001 + i)}</li>`).join("")}</ul>
</main>
<script>
// ?late=1: a newer order arrives on top a moment after the page loads, as a live list does.
if (new URLSearchParams(location.search).get("late") === "1") setTimeout(() => {
  const li = document.createElement("li");
  li.textContent = "Order 1000";
  document.getElementById("orders").prepend(li);
}, 1500);
</script></body></html>`;

const help = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Help</title></head><body>
<main><h1>Help</h1>
<help-faq></help-faq>
<private-note></private-note>
</main>
<script>
customElements.define("help-faq", class extends HTMLElement {
  connectedCallback() {
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = '<button id="q" type="button" aria-expanded="false" aria-controls="a">How long does delivery take?</button>' +
      '<div id="a" hidden><p>Two working days.</p></div>';
    const q = root.getElementById("q");
    q.addEventListener("click", () => { q.setAttribute("aria-expanded", "true"); root.getElementById("a").hidden = false; });
  }
});
customElements.define("private-note", class extends HTMLElement {
  connectedCallback() { this.attachShadow({ mode: "closed" }).innerHTML = "<p>Closed root words</p>"; }
});
</script></body></html>`;

before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    if (req.url !== "/favicon.ico") asked.push(req.method + " shop.test " + req.url);
    const page = { "/orders": orders, "/help": help }[new URL(req.url, "https://x").pathname];
    if (req.method === "GET" && page) return res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(page);
    res.writeHead(404, { "content-type": "text/plain" }).end("not found");
  });
});

after(async () => {
  if (h) await h.close();
});

async function send(fields) {
  const r = await h.planque.sendStep(fields);
  assert.equal(r.verified, true, "signed by the paired extension's key");
  return r;
}
const flatten = (nodes, out = []) => {
  for (const n of nodes || []) {
    out.push(n);
    if (n.children) flatten(n.children, out);
  }
  return out;
};
const named = (page, re) => flatten(page.tree).filter((n) => re.test(n.name || "")).map((n) => n.name);
async function opened(name, path) {
  const run = newRun(name);
  asked.length = 0;
  const o = await send({ op: "open", run, url: h.sites.url("shop.test", path) });
  assert.equal(o.ok, true, JSON.stringify(o.error));
  return run;
}

test("a long order history read in parts: each read goes on from the last one's next_ref, and every order comes once, in order", { skip }, async () => {
  const run = await opened("parts", "/orders");
  const seen = [];
  let r = await send({ op: "read_page", run, max_elements: 50 });
  let reads = 1;
  for (;;) {
    assert.equal(r.ok, true, JSON.stringify(r.error));
    seen.push(...named(r.page, /^Order /));
    if (!r.page.more) break;
    assert.match(r.page.next_print, /^[0-9a-f]{8}$/);
    r = await send({ op: "read_page", run, from: r.page.next_ref, from_print: r.page.next_print, max_elements: 50 });
    reads++;
    assert.ok(reads < 20, "the reads end");
  }
  assert.ok(reads >= 3, `read in ${reads} parts`);
  assert.deepEqual(seen, Array.from({ length: ORDERS }, (_, i) => "Order " + (1001 + i)), "every order once, in order");
  assert.deepEqual(asked, ["GET shop.test /orders"], "reading in parts asks the shop nothing more");
});

test("a row the page put in above the read's place: going on from next_ref answers page_changed, never another order", { skip }, async () => {
  const run = await opened("moved", "/orders?late=1");
  const first = await send({ op: "read_page", run, max_elements: 50 });
  assert.equal(first.ok, true, JSON.stringify(first.error));
  assert.equal(named(first.page, /^Order /)[0], "Order 1001", "read before the new order came");
  await new Promise((r) => setTimeout(r, 2500));
  const next = await send({ op: "read_page", run, from: first.page.next_ref, from_print: first.page.next_print, max_elements: 50 });
  assert.equal(next.ok, false, JSON.stringify(next).slice(0, 300));
  assert.equal(next.error.code, "page_changed");
  const again = await send({ op: "read_page", run, max_elements: 50 });
  assert.equal(named(again.page, /^Order /)[0], "Order 1000", "a fresh read starts from the page as it is");
});

test("a closed shadow root's words are never read; the open one's question is", { skip }, async () => {
  const run = await opened("help-read", "/help");
  const r = await send({ op: "read_page", run });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(named(r.page, /delivery|Closed root/), ["How long does delivery take?"]);
});

test("a disclosure inside an open shadow root opens in place", { skip }, async () => {
  const run = await opened("help-view", "/help");
  const r = await send({ op: "read_page", run });
  const q = flatten(r.page.tree).find((n) => n.name === "How long does delivery take?");
  assert.equal(q.act, "page");
  const v = await send({ op: "view", run, read_id: r.page.read_id, view: { ref: q.ref, kind: "page" } });
  assert.equal(v.ok, true, JSON.stringify(v.error));
  assert.equal(v.page.in_address, false);
  assert.deepEqual(named(v.page, /Two working days/), ["Two working days."]);
  assert.deepEqual(asked, ["GET shop.test /help"]);
});
