import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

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
};
before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    const u = new URL(req.url, "https://x");
    if (u.pathname !== "/favicon.ico") asked.push(req.method + " " + u.pathname);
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
