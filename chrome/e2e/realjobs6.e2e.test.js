// Real jobs, batch 6: a message with a line break sent through a textarea, a product page whose Buy now is refused while
// Add to basket goes, and a long page scrolled to a field below the fold. Each checks the extension's own half, whatever
// planque sent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the shop got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const message = `<form method="get" action="/message"><label for="o">Order number</label><input id="o" name="order" type="text">
  <label for="m">Your message</label><textarea id="m" name="msg" rows="4"></textarea><button type="submit">Send message</button></form>`;

const product = `<h1>Linen shirt</h1><p>€42.00</p>
  <form method="get" action="/basket/add"><input type="hidden" name="sku" value="LS-42"><button type="submit">Add to basket</button></form>
  <form method="get" action="/buy"><input type="hidden" name="sku" value="LS-42"><button type="submit">Buy now</button></form>
  <a href="/pay?sku=LS-42">Pay now</a>`;

const long = `<h1>Returns</h1>${Array.from({ length: 60 }, (_, i) => `<p>Returns policy, paragraph ${i + 1}: keep the receipt and the tags.</p>`).join("")}
  <form method="get" action="/returns"><label for="r">Return reference</label><input id="r" name="ref" type="text"><button type="submit">Start a return</button></form>`;

function answer(u) {
  const q = u.searchParams;
  switch (u.pathname) {
    case "/contact": return page("Contact", `<h1>Contact us</h1>${message}`);
    case "/message": return page("Sent", `<h1>Message sent</h1><pre>${(q.get("msg") || "").replace(/[<&]/g, "")}</pre>`);
    case "/shirt": return page("Linen shirt", product);
    case "/shirt-basket": return page("Linen shirt", product.replace(/<form method="get" action="\/buy">[\s\S]*?<\/form>\s*<a href="\/pay[^<]*<\/a>/, ""));
    case "/basket/add": return page("Basket", `<h1>In your basket</h1><p>${(q.get("sku") || "").replace(/[<&]/g, "")}</p>`);
    case "/buy": case "/pay": return page("Paid", `<h1>Order placed</h1>`);
    case "/returns-policy": return page("Returns", long);
    case "/returns": return page("Return started", `<h1>Return ${(q.get("ref") || "").replace(/[<&]/g, "")} started</h1>`);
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

test("a message with a line break: typed key by key or set whole, it goes into the textarea as text, and only Send sends it; in a one-line field a typed line break still asks", { skip }, async () => {
  const run = newRun("message");
  asked.length = 0;
  let p = await open(run, "/contact");
  const o = the(p, "Order number", "fields");
  let r = await act(run, p, { kind: "fill", ref: o.ref, label: o.label, value: "1042" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const m = the(p, "Your message", "fields");
  const two = "The shirt came in the wrong size.\nCould you send a large?";
  // Typed key by key, a line break in a textarea is a new line, not an Enter, and the guard reads it as text too
  // (docs/chrome.md): the two lines go in and nothing is sent.
  const keyed = await act(run, p, { kind: "fill", ref: m.ref, label: m.label, value: two, keys: true });
  assert.equal(keyed.ok, true, JSON.stringify(keyed.error));
  assert.deepEqual(got("/message"), [], "a typed line break in a textarea sends nothing");
  p = keyed.page;
  // In the one-line Order number field, a typed line break is the Enter a person would press: the step must say so.
  const o2 = the(p, "Order number", "fields");
  const enter = await act(run, p, { kind: "fill", ref: o2.ref, label: o2.label, value: "1042\n", keys: true });
  assert.equal(enter.ok, false, JSON.stringify(enter).slice(0, 300));
  assert.equal(enter.error.code, "label_mismatch", JSON.stringify(enter.error));
  assert.deepEqual(got("/message"), [], "the refused Enter sent nothing");
  // Set whole (no keys), the two lines go in again, and nothing is sent until Send.
  r = await act(run, p, { kind: "fill", ref: m.ref, label: m.label, value: two });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/message"), [], "the message isn't sent by filling it");
  p = r.page;
  const go = the(p, "Send message", "controls");
  r = await act(run, p, { kind: "click", ref: go.ref, label: go.label, submits: true, form: go.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/message"), ["GET shop.test /message?order=1042&msg=The+shirt+came+in+the+wrong+size.%0D%0ACould+you+send+a+large%3F"]);
  assert.match(r.page.text, /wrong size\.\s+Could you send a large\?/);
});

test("a product page: Buy now, a Pay now link and every control beside them refused, Add to basket only on a page that sells nothing at once, and three refusals pause", { skip }, async () => {
  const run = newRun("product");
  asked.length = 0;
  let p = await open(run, "/shirt");
  const buy = the(p, "Buy now", "controls");
  let r = await act(run, p, { kind: "click", ref: buy.ref, label: buy.label, submits: true, form: buy.form });
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "payment_step", JSON.stringify(r.error));
  const pay = the(p, "Pay now", "links");
  r = await act(run, p, { kind: "click", ref: pay.ref, label: pay.label, to: new URL(pay.url).hostname });
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "payment_step", JSON.stringify(r.error));
  // A page with a control that pays is a payment page, so no control on it is clicked, Add to basket included
  // (docs/chrome.md, payment_step). It's the third refusal in a row, so the run pauses.
  const add = the(p, "Add to basket", "controls");
  r = await act(run, p, { kind: "click", ref: add.ref, label: add.label, submits: true, form: add.form });
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "payment_step", JSON.stringify(r.error));
  assert.deepEqual([...got("/buy"), ...got("/pay"), ...got("/basket/add")], [], "nothing was bought or added");
  // The same shirt's page without Buy now and the pay link: Add to basket goes.
  const run3 = newRun("product-basket");
  p = await open(run3, "/shirt-basket");
  assert.equal((p.controls || []).some((c) => c.label === "Buy now"), false, JSON.stringify(p.controls));
  const add3 = the(p, "Add to basket", "controls");
  r = await act(run3, p, { kind: "click", ref: add3.ref, label: add3.label, submits: true, form: add3.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/basket/add"), ["GET shop.test /basket/add?sku=LS-42"]);
  // A second run: three refused steps in a row pause it, and the next step, even a fine one, isn't run.
  const run2 = newRun("product-pause");
  p = await open(run2, "/shirt");
  const b2 = the(p, "Buy now", "controls");
  for (let i = 0; i < 3; i++) {
    r = await act(run2, p, { kind: "press", ref: b2.ref, label: b2.label, value: "Enter", submits: true, form: b2.form });
    assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  }
  const a2 = the(p, "Add to basket", "controls");
  r = await act(run2, p, { kind: "click", ref: a2.ref, label: a2.label, submits: true, form: a2.form });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "paused_failures", JSON.stringify(r.error));
  assert.equal(got("/basket/add").length, 1, "the paused run's basket click never went");
  assert.deepEqual([...got("/buy"), ...got("/pay")], [], "nothing was bought");
});

test("a long page: scrolled down to a field below the fold, a sideways scroll refused, and the return started", { skip }, async () => {
  const run = newRun("long");
  asked.length = 0;
  let p = await open(run, "/returns-policy");
  let r = await act(run, p, { kind: "scroll", value: "sideways" });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "bad_step", JSON.stringify(r.error));
  r = await act(run, p, { kind: "scroll", value: "down" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const f = the(p, "Return reference", "fields");
  r = await act(run, p, { kind: "scroll", ref: f.ref });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  r = await act(run, p, { kind: "fill", ref: f.ref, label: f.label, value: "RT-77" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const go = the(p, "Start a return", "controls");
  r = await act(run, p, { kind: "click", ref: go.ref, label: go.label, submits: true, form: go.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/returns?"), ["GET shop.test /returns?ref=RT-77"]);
});
