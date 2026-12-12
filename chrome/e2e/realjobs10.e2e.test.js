// Real jobs, batch 10: a product page's tabs and its "Size guide" disclosure, opened as view acts, and the ones beside them
// that aren't views by their markup: a tab whose panel holds the review form, a disclosure that opens a question form, and a
// plain "Show more reviews" button (docs/chrome.md, "View acts", act "page"). Each checks the extension's own half.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the shop got, as "METHOD host path?query"

const product = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shirt</title></head><body>
<h1>Linen shirt</h1>
<div role="tablist" aria-label="About this shirt">
  <button role="tab" id="t1" aria-selected="true" aria-controls="p1">Description</button>
  <button role="tab" id="t2" aria-selected="false" aria-controls="p2">Reviews</button>
  <button role="tab" id="t3" aria-selected="false" aria-controls="p3">Write a review</button>
</div>
<div role="tabpanel" id="p1" aria-labelledby="t1"><p>Washed linen, relaxed fit.</p></div>
<div role="tabpanel" id="p2" aria-labelledby="t2" hidden><p>Great shirt, runs large.</p></div>
<div role="tabpanel" id="p3" aria-labelledby="t3" hidden><form method="post" action="/review">
  <label for="rv">Your review</label><textarea id="rv" name="text"></textarea><button type="submit">Post review</button></form></div>
<button id="g" aria-expanded="false" aria-controls="guide">Size guide</button>
<div id="guide" hidden><p>M: chest 96 cm. L: chest 104 cm.</p></div>
<button id="q" aria-expanded="false" aria-controls="ask">Ask a question</button>
<div id="ask" hidden><form method="post" action="/question"><label for="qq">Your question</label><input id="qq" name="q">
  <button type="submit">Send question</button></form></div>
<button id="more">Show more reviews</button>
<script>
for (const t of document.querySelectorAll("[role=tab]")) t.addEventListener("click", () => {
  for (const o of document.querySelectorAll("[role=tab]")) {
    o.setAttribute("aria-selected", String(o === t));
    document.getElementById(o.getAttribute("aria-controls")).hidden = o !== t;
  }
});
for (const b of [document.getElementById("g"), document.getElementById("q")]) b.addEventListener("click", () => {
  const open = b.getAttribute("aria-expanded") === "true";
  b.setAttribute("aria-expanded", String(!open));
  document.getElementById(b.getAttribute("aria-controls")).hidden = open;
});
document.getElementById("more").addEventListener("click", () => {
  document.getElementById("p2").insertAdjacentHTML("beforeend", "<p>Second review.</p>");
});
</script></body></html>`;

before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    // Chrome asks for the site's icon by itself, once; that's the browser's, not the page's or the act's.
    if (req.url !== "/favicon.ico") asked.push(req.method + " shop.test " + req.url);
    if (req.method === "GET" && new URL(req.url, "https://x").pathname === "/product") {
      return res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(product);
    }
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
const node = (page, role, name) => {
  const n = flatten(page.tree).find((x) => x.role === role && x.name === name);
  if (!n) throw new Error(`no ${role} ${JSON.stringify(name)} in the read`);
  return n;
};
const says = (page, words) => flatten(page.tree).some((n) => (n.name || "").includes(words));

async function opened(name) {
  const run = newRun(name);
  asked.length = 0;
  const o = await send({ op: "open", run, url: h.sites.url("shop.test", "/product") });
  assert.equal(o.ok, true, JSON.stringify(o.error));
  const r = await send({ op: "read_page", run });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return { run, page: r.page };
}
const view = (run, page, ref) => send({ op: "view", run, read_id: page.read_id, view: { ref, kind: "page" } });

test("a product page's Reviews tab is a view: it shows the reviews in place, in_address false, and the shop is sent nothing", { skip }, async () => {
  const { run, page } = await opened("tabs");
  assert.equal(node(page, "tab", "Reviews").act, "page");
  assert.equal(says(page, "Great shirt"), false, "the reviews are hidden before the tab");
  const r = await view(run, page, node(page, "tab", "Reviews").ref);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.page.in_address, false);
  assert.equal(says(r.page, "Great shirt, runs large."), true);
  assert.equal(says(r.page, "Washed linen"), false, "the description's panel is hidden again");
  assert.deepEqual(asked, ["GET shop.test /product"]);
});

test("the Size guide disclosure is a view and opens in place; Ask a question, whose part holds a form, isn't, and stays shut", { skip }, async () => {
  const { run, page } = await opened("disclosure");
  assert.equal(node(page, "button", "Size guide").act, "page");
  const r = await view(run, page, node(page, "button", "Size guide").ref);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(says(r.page, "M: chest 96 cm"), true);
  const ask = node(r.page, "button", "Ask a question");
  assert.equal(ask.act, undefined, "a disclosure that opens a form gets no act");
  const q = await view(run, r.page, ask.ref);
  assert.equal(q.ok, false, JSON.stringify(q).slice(0, 300));
  assert.equal(q.error.code, "not_a_view", JSON.stringify(q.error));
  const after = await send({ op: "read_page", run });
  assert.equal(flatten(after.page.tree).some((n) => n.name === "Your question"), false, "the question form stays hidden");
  assert.deepEqual(asked, ["GET shop.test /product"]);
});

test("a tab whose panel holds the review form and a plain Show more reviews button aren't views, and nothing changes", { skip }, async () => {
  const { run, page } = await opened("not-views");
  const write = node(page, "tab", "Write a review");
  assert.equal(write.act, undefined, "a tab whose panel holds a form gets no act");
  const w = await view(run, page, write.ref);
  assert.equal(w.ok, false, JSON.stringify(w).slice(0, 300));
  assert.equal(w.error.code, "not_a_view", JSON.stringify(w.error));
  const more = node(page, "button", "Show more reviews");
  assert.equal(more.act, undefined, "a show-more with no markup that says so isn't a view");
  const m = await view(run, page, more.ref);
  assert.equal(m.ok, false, JSON.stringify(m).slice(0, 300));
  assert.equal(m.error.code, "not_a_view", JSON.stringify(m.error));
  const after = await send({ op: "read_page", run });
  assert.equal(says(after.page, "Washed linen"), true, "the description is still the panel shown");
  assert.equal(flatten(after.page.tree).some((n) => n.name === "Your review"), false, "the review form stays hidden");
  assert.deepEqual(asked, ["GET shop.test /product"]);
});
