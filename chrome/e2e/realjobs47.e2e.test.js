import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 47: ten real jobs on test pages whose script sends a while after an act that submits nothing, every way out of the
// tab: a debounced save of a typed coupon, a box ticked, a sort chosen, an XMLHttpRequest, a new WebSocket, a form posted by
// script, a post to a payment host, and a post to a site the run doesn't name. Each is stopped by the fence the act leaves up
// until the run's next step (docs/chrome.md, "The send fence holds after the act"), and the next step says so. A GET with the
// basket in its address and an EventSource are GETs, and go, as the fence lets every GET through.
const page = (title, body, script = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}${script}</body></html>`;
const LATE = 2000;
const later = (js) => `setTimeout(() => { ${js} }, ${LATE});`;
const button = (label) => `<h1>Your basket</h1><p>One blue mug</p><button id="b" type="button">${label}</button>`;
const onClick = (js) => `<script>document.getElementById("b").addEventListener("click", () => { ${later(js)} });</script>`;
const coupon = `<h1>Your order</h1><label for="c">Coupon code</label><input id="c" type="text" value="">`;
const gift = `<h1>Your order</h1><label><input id="g" type="checkbox" name="gift"> It's a gift</label>`;
const sort = `<h1>Mugs</h1><label for="s">Sort by</label><select id="s"><option>Newest</option><option>Price</option></select>`;
const on = (id, ev, js) => `<script>document.getElementById("${id}").addEventListener("${ev}", (e) => { ${later(js)} });</script>`;

const paths = {
  "/coupon": page("Order", coupon, on("c", "input", `fetch("/coupon", { method: "POST", body: document.getElementById("c").value });`)),
  "/gift": page("Order", gift, on("g", "change", `fetch("/gift", { method: "POST", body: "yes" });`)),
  "/sort": page("Mugs", sort, on("s", "change", `navigator.sendBeacon("/prefs", "sort=" + document.getElementById("s").value);`)),
  "/xhr": page("Basket", button("Check stock"), onClick(`const x = new XMLHttpRequest(); x.open("POST", "/stock"); x.send("mug");`)),
  "/socket": page("Basket", button("Watch the price"), onClick(`new WebSocket("wss://" + location.host + "/price");`)),
  "/form": page(
    "Basket",
    `${button("Keep it for me")}<form id="f" method="post" action="/keep"><input type="hidden" name="item" value="mug"></form>`,
    onClick(`document.getElementById("f").submit();`),
  ),
  "/pay": page("Basket", button("Check the card"), onClick(`fetch("https://api.stripe.com/v1/tokens", { method: "POST", body: "card", mode: "no-cors" });`)),
  "/other": page(
    "Basket",
    button("Remind me"),
    onClick(`fetch("https://other.test:" + location.port + "/remind", { method: "POST", body: "mug", mode: "no-cors" });`),
  ),
  "/get": page("Basket", button("Show sizes"), onClick(`fetch("/track?item=mug");`)),
  "/events": page("Basket", button("Follow the stock"), onClick(`new EventSource("/stream?item=mug");`)),
};
before(async () => {
  if (skip) return;
  h = await start();
  for (const host of ["shop.test", "other.test"])
    h.sites.serve(host, (req, res) => {
      const u = new URL(req.url, "https://x");
      if (u.pathname !== "/favicon.ico") asked.push(req.method + " " + host + " " + req.url);
      const body = req.method === "GET" ? paths[u.pathname] : null;
      if (!body) return res.writeHead(404, { "content-type": "text/plain" }).end("not found");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(body);
    });
});
after(async () => {
  if (h) await h.close();
});
const send = (fields) => h.planque.sendStep(fields);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const field = (p, label) => {
  const f = [...(p.fields || []), ...(p.controls || [])].find((x) => x.label === label);
  if (!f) throw new Error(`no field or control labelled ${label} in ${JSON.stringify({ fields: p.fields, controls: p.controls })}`);
  return f;
};
// Opens [path] in a new run, does [kind] (with [value]) on what's labelled [label] as a step that submits nothing, waits past
// the page's late send, and reads again: the act's answer, the read's, and what was asked of the sites after the open.
async function job(path, label, kind, value) {
  const run = newRun(path.slice(1));
  const o = await send({ op: "open", run, url: h.sites.url("shop.test", path) });
  assert.equal(o.ok, true, JSON.stringify(o.error));
  asked.length = 0;
  const f = field(o.page, label);
  const act = await send({ op: "act", run, read_id: o.page.read_id, act: { kind, ref: f.ref, label: f.label, value } });
  assert.equal(act.ok, true, "the act itself sent nothing: " + JSON.stringify(act.error));
  await wait(LATE + 800);
  const next = await send({ op: "read", run, read_id: act.page.read_id });
  return { run, act, next, asked: [...asked] };
}
const told = (next, kind) => {
  assert.equal(next.ok, false, "a send the page made after the act went unremarked");
  assert.deepEqual(next.error, { code: "sent_data", late: kind });
};
const noSends = (asked) => assert.deepEqual(asked.filter((x) => !x.startsWith("GET ")), [], "nothing but a GET reached a site");

test("a coupon field that saves itself two seconds after it's typed: the save is stopped, the next step says so, and the one after runs", { skip }, async () => {
  const { run, next, asked } = await job("/coupon", "Coupon code", "fill", "SPRING");
  told(next, "fill");
  noSends(asked);
  const again = await send({ op: "read", run });
  assert.equal(again.ok, true, "told once: " + JSON.stringify(again.error));
});

test("a gift box whose page posts two seconds after it's ticked: stopped, and the next step says so", { skip }, async () => {
  const { next, asked } = await job("/gift", "It's a gift", "check", "checked");
  told(next, "check");
  noSends(asked);
});

test("a sort whose page beacons the choice two seconds later: stopped, and the next step says so", { skip }, async () => {
  const { next, asked } = await job("/sort", "Sort by", "select", "Price");
  told(next, "select");
  noSends(asked);
});

test("a Check stock button whose XMLHttpRequest posts two seconds later: stopped, and the next step says so", { skip }, async () => {
  const { next, asked } = await job("/xhr", "Check stock", "click");
  told(next, "click");
  noSends(asked);
});

test("a Watch the price button that opens a WebSocket two seconds later: never opened, and the next step says so", { skip }, async () => {
  const { next, asked } = await job("/socket", "Watch the price", "click");
  told(next, "click");
  assert.deepEqual(asked, [], "no socket reached the shop");
});

test("a Keep it for me button whose page posts a form by script two seconds later: never sent, and the next step says so", { skip }, async () => {
  const { next, asked } = await job("/form", "Keep it for me", "click");
  told(next, "click");
  noSends(asked);
});

test("a Check the card button that posts to a payment host two seconds later: stopped, and the next step says so", { skip }, async () => {
  const { next } = await job("/pay", "Check the card", "click");
  told(next, "click");
});

// A send to a site the run doesn't name is stopped as any is, and isn't the run's to answer for: the next step runs.
test("a Remind me button that posts to another site two seconds later: nothing reaches it, and the next step runs", { skip }, async () => {
  const { next, asked } = await job("/other", "Remind me", "click");
  assert.equal(next.ok, true, JSON.stringify(next.error));
  assert.deepEqual(asked.filter((x) => x.includes("other.test")), [], "other.test got nothing");
});

// What the fence doesn't catch (docs/chrome.md): a GET goes, the data in its address with it, after an act as during one.
test("a Show sizes button that GETs with the basket in its address two seconds later: it goes, as any GET, and the next step runs", { skip }, async () => {
  const { next, asked } = await job("/get", "Show sizes", "click");
  assert.equal(next.ok, true, JSON.stringify(next.error));
  assert.ok(asked.includes("GET shop.test /track?item=mug"), JSON.stringify(asked));
});

test("a Follow the stock button that opens an EventSource two seconds later: a GET, it goes, and the next step runs", { skip }, async () => {
  const { next, asked } = await job("/events", "Follow the stock", "click");
  assert.equal(next.ok, true, JSON.stringify(next.error));
  assert.ok(asked.includes("GET shop.test /stream?item=mug"), JSON.stringify(asked));
});
