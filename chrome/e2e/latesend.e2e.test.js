import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun, tabAt } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// The send fence after an act (docs/chrome.md, "The send fence"): a page that sends a while after a click that submits nothing,
// past the act's load, is still stopped. The fence holds until the run's next step starts, or the run closes, and that step
// answers `sent_data` with the act's kind as `late`. Every way out is held the same: a fetch, a keepalive fetch, a sendBeacon.
const page = (title, body, script = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}${script}</body></html>`;
const button = (label) => `<h1>Your basket</h1><p>One blue mug</p><button id="b" type="button">${label}</button><p id="out"></p>`;
const onClick = (js) => `<script>document.getElementById("b").addEventListener("click", () => { ${js} });</script>`;
const LATE_MS = 2000;

const paths = {
  "/later": page("Basket", button("Check stock"), onClick(`setTimeout(() => fetch("/stock", { method: "POST", body: "mug" }), ${LATE_MS});`)),
  "/beacon": page("Basket", button("Check stock"), onClick(`setTimeout(() => navigator.sendBeacon("/stock", "mug"), ${LATE_MS});`)),
  "/keepalive": page(
    "Basket",
    button("Check stock"),
    onClick(`setTimeout(() => fetch("/stock", { method: "POST", body: "mug", keepalive: true }), ${LATE_MS});`),
  ),
  "/quiet": page("Basket", button("Show delivery times"), onClick(`document.getElementById("out").textContent = "Delivery in 2 days";`)),
  // The person's own order, after a taf's fill: a plain form, and one whose script posts it.
  "/order": page(
    "Order",
    `<h1>Your order</h1><form id="f" method="post" action="/placed"><label for="n">Note</label><input id="n" name="note"><button id="go">Place order</button></form>`,
  ),
  "/order-js": page(
    "Order",
    `<h1>Your order</h1><form id="f"><label for="n">Note</label><input id="n" name="note"><button id="go">Place order</button></form><p id="out"></p>`,
    `<script>document.getElementById("f").addEventListener("submit", (e) => { e.preventDefault(); fetch("/placed-js", { method: "POST", body: "note" }).then(() => { document.getElementById("out").textContent = "Placed"; }); });</script>`,
  ),
  "/placed": page("Placed", "<h1>Order placed</h1>"),
  // A page whose service worker posts for it: the click asks the worker, two seconds later, to post the basket.
  "/worker": page(
    "Basket",
    button("Check stock"),
    `<script>const reg = navigator.serviceWorker.register("/page-sw.js");
document.getElementById("b").addEventListener("click", () => { setTimeout(() => navigator.serviceWorker.ready.then((r) => r.active.postMessage("sync")), ${LATE_MS}); });</script>`,
  ),
  "/elsewhere": page("Account", "<h1>Your account</h1>"),
  // A page whose own script submits its form two seconds after a click, with no key or press of the person's near it.
  "/late-submit": page(
    "Basket",
    `${button("Check stock")}<form id="f" method="post" action="/placed"><input type="hidden" name="item" value="mug"></form>`,
    onClick(`setTimeout(() => document.getElementById("f").requestSubmit(), ${LATE_MS});`),
  ),
};
const PAGE_SW = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("message", () => { fetch("/sync", { method: "POST", body: "mug" }).catch(() => {}); });`;
before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    const u = new URL(req.url, "https://x");
    if (u.pathname !== "/favicon.ico") asked.push(req.method + " " + u.pathname);
    const body = req.method === "GET" ? paths[u.pathname] : null;
    if (u.pathname === "/page-sw.js") return res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" }).end(PAGE_SW);
    if (req.method === "POST" && u.pathname === "/sync") return res.writeHead(204).end();
    if (req.method === "POST" && /^\/placed/.test(u.pathname)) return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(paths["/placed"]);
    if (!body) return res.writeHead(404, { "content-type": "text/plain" }).end("not found");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(body);
  });
});
after(async () => {
  if (h) await h.close();
});
const send = (fields) => h.planque.sendStep(fields);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Opens [path] in a new run and clicks its one button, as a step that submits nothing; the click answers before the page sends.
async function clicked(path) {
  const run = newRun(path.slice(1));
  const o = await send({ op: "open", run, url: h.sites.url("shop.test", path) });
  assert.equal(o.ok, true, JSON.stringify(o.error));
  asked.length = 0;
  const b = (o.page.controls || []).find((x) => x.ref && /Check stock|Show delivery/.test(x.label));
  const r = await send({ op: "act", run, read_id: o.page.read_id, act: { kind: "click", ref: b.ref, label: b.label } });
  assert.equal(r.ok, true, "the click itself sent nothing: " + JSON.stringify(r.error));
  return { run, page: r.page };
}
const late = (r) => {
  assert.equal(r.ok, false, "a send the page made after the click went unremarked");
  assert.equal(r.error.code, "sent_data", JSON.stringify(r.error));
  assert.equal(r.error.late, "click", "told as the click's");
};

for (const [path, how] of [
  // Chrome marks the page's own requestSubmit() trusted: with no key or press of the person's just before it, page.js leaves it
  // to the fence, which stops it.
  ["/late-submit", "a form the page's own script submits"],
  ["/later", "a fetch"],
  ["/beacon", "a sendBeacon"],
  ["/keepalive", "a keepalive fetch"],
]) {
  test(`${how} two seconds after a click that submits nothing is stopped, and the next step answers sent_data`, { skip }, async () => {
    const { run, page: read } = await clicked(path);
    await wait(LATE_MS + 800);
    const next = await send({ op: "read", run, read_id: read.read_id });
    late(next);
    assert.deepEqual(asked.filter((x) => !x.startsWith("GET ")), [], "nothing reached the shop");
  });
}

test("a send two seconds after the last click, before the run closes, is stopped, and the close answers sent_data", { skip }, async () => {
  const { run } = await clicked("/later");
  await wait(LATE_MS + 800);
  const closed = await send({ op: "close", run });
  late(closed);
  assert.deepEqual(asked.filter((x) => !x.startsWith("GET ")), [], "nothing reached the shop");
});

test("a click whose page sends nothing later: the next step runs, and the close answers as ever", { skip }, async () => {
  const { run, page: read } = await clicked("/quiet");
  await wait(LATE_MS + 800);
  const next = await send({ op: "read", run, read_id: read.read_id });
  assert.equal(next.ok, true, JSON.stringify(next.error));
  assert.match(JSON.stringify(next.page), /Delivery in 2 days/);
  const closed = await send({ op: "close", run });
  assert.equal(closed.ok, true, JSON.stringify(closed.error));
  assert.deepEqual(asked, [], "nothing was asked of the shop after the open");
});

// The person's own submit right after a taf's act meets the held fence before their touch reaches the worker: page.js holds it
// until the fence is lifted, then sends it. It reaches the shop, and it's never the act's late send.
for (const [path, how, place, reached] of [
  ["/order", "Enter in the form", (p) => p.focus("#n").then(() => p.keyboard.press("Enter")), "POST /placed"],
  ["/order", "a click on its button", (p) => p.click("#go"), "POST /placed"],
  ["/order-js", "a click on a form its script posts", (p) => p.click("#go"), "POST /placed-js"],
]) {
  test(`after a taf's fill, the person's own order by ${how} reaches the shop, and the run's next step isn't sent_data`, { skip }, async () => {
    const run = newRun("person" + path.replace(/\W/g, ""));
    const url = h.sites.url("shop.test", path);
    const o = await send({ op: "open", run, url });
    assert.equal(o.ok, true, JSON.stringify(o.error));
    const note = (o.page.fields || []).find((x) => x.label === "Note");
    const filled = await send({ op: "act", run, read_id: o.page.read_id, act: { kind: "fill", ref: note.ref, label: "Note", value: "Ring twice" } });
    assert.equal(filled.ok, true, JSON.stringify(filled.error));
    asked.length = 0;
    const tab = tabAt(h, url);
    assert.ok(tab, "the run's tab");
    await place(tab);
    await wait(1500);
    assert.ok(asked.includes(reached), "the person's order reached the shop: " + JSON.stringify(asked));
    const next = await send({ op: "read", run });
    assert.notEqual(next.error && next.error.code, "sent_data", JSON.stringify(next.error));
  });
}

// The page hands its late send to its service worker, which serves the site in every tab. With no other tab of the person's on
// the site, the workers' rule holds and stops it. With one, it can't stop it without stopping theirs: it goes, and is still
// the act's, so the next step says so.
for (const [how, theirs, reaches] of [
  ["with no other tab of the person's on the site: it's stopped", false, false],
  ["while the person has the site open in another tab: it's seen", true, true],
]) {
  test(`a service worker's post two seconds after a click, ${how}, and the next step answers sent_data`, { skip }, async () => {
    const run = newRun("worker" + (theirs ? "-theirs" : ""));
    const url = h.sites.url("shop.test", "/worker?case=" + (theirs ? "theirs" : "kept"));
    // Earlier runs' tabs on the shop count as tabs on the site: none is left before this run opens. A tab on Chrome's block page
    // counts too: Playwright reads it as chrome-error://, but the extension's tabs.query gives the address it failed to load.
    for (const p of h.context.pages()) if (p.url().includes("shop.test") || p.url().startsWith("chrome-error:")) await p.close();
    const o = await send({ op: "open", run, url });
    assert.equal(o.ok, true, JSON.stringify(o.error));
    const tab = tabAt(h, url);
    await tab.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    let other = null;
    if (theirs) {
      other = await h.context.newPage();
      await other.goto(h.sites.url("shop.test", "/elsewhere"));
    }
    try {
      const b = (o.page.controls || []).find((x) => x.label === "Check stock");
      asked.length = 0;
      const r = await send({ op: "act", run, read_id: o.page.read_id, act: { kind: "click", ref: b.ref, label: b.label } });
      assert.equal(r.ok, true, JSON.stringify(r.error));
      await wait(LATE_MS + 1200);
      assert.equal(asked.includes("POST /sync"), reaches, JSON.stringify(asked));
      late(await send({ op: "read", run, read_id: r.page.read_id }));
    } finally {
      if (other) await other.close();
    }
  });
}
