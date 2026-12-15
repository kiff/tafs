// Real jobs, batch 14: a shop behind Cloudflare (docs/chrome.md, "A site's refusal"). An ordinary page Cloudflare fronts loads its
// passive detection script from /cdn-cgi/challenge-platform/scripts/jsd/, shows its products, and is the shop's answer: the taf
// opens and reads it. Cloudflare's interstitial ("Just a moment...", a 403 loading the challenge's own scripts) is the site's
// refusal: the step answers site_refused with bot_check, and the taf stops there. Each checks the extension's own half.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun, runState } from "./harness.mjs";

const skip = !playwright;
let h;

const shop = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Your Store</title></head><body>
<main><h1>Featured</h1>
<ul><li><a href="/product/40">iPhone</a> $123.20</li><li><a href="/product/43">MacBook</a> $602.00</li></ul>
<p id="cart">Your cart: 0 item(s) - $0.00</p>
</main>
<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js" defer></script>
</body></html>`;

const interstitial = `<!doctype html><html lang="en-US"><head><meta charset="utf-8"><title>Just a moment...</title></head><body>
<div class="main-wrapper"><h1>shop.test</h1><p>Verifying you are human. This may take a few seconds.</p></div>
<script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1?ray=8e"></script>
</body></html>`;

before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    const path = new URL(req.url, "https://x").pathname;
    if (path.startsWith("/cdn-cgi/challenge-platform/")) return res.writeHead(200, { "content-type": "text/javascript" }).end("void 0;");
    if (path === "/") return res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(shop);
    if (path === "/wall") return res.writeHead(403, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(interstitial);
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

test("an ordinary shop page Cloudflare fronts, with its passive detection script, opens and reads: it's the shop's answer", { skip }, async () => {
  const run = newRun("cf-shop");
  const o = await send({ op: "open", run, url: h.sites.url("shop.test", "/") });
  assert.equal(o.ok, true, "refused an ordinary page: " + JSON.stringify(o.error));
  const r = await send({ op: "read_page", run });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.match(JSON.stringify(r.page.tree), /MacBook/);
});

test("Cloudflare's interstitial (a 403 that loads the challenge) is the site's refusal: site_refused, bot_check, nothing read", { skip }, async () => {
  const run = newRun("cf-wall");
  const o = await send({ op: "open", run, url: h.sites.url("shop.test", "/wall") });
  assert.equal(o.ok, false, JSON.stringify(o).slice(0, 300));
  assert.equal(o.error.code, "site_refused");
  assert.equal(o.error.why, "bot_check");
  // The run's record keeps the reason, so the side panel says it (step_refused_site_refused_bot_check), not only the code.
  const last = (await runState(h, run)).steps.at(-1);
  assert.equal(last.error, "site_refused");
  assert.equal(last.why, "bot_check");
});
