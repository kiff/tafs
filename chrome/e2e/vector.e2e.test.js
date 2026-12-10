// End to end: every view act the shared vector (vectors/browser-read.json) marks `fence`, run in the real extension. The page's
// own check passes those (test/pageread.test.js): what refuses them is the runner's fence, which is what this holds. Each case is
// served on shop.test (sites.mjs `/vector-view/<index>`), read, acted on as its node's act says, and answered as the vector says;
// a case refused as not a view leaves the shop asked for nothing but the page itself. Two kinds are held elsewhere: a site's
// service worker's send (worker.e2e.test.js), and a link's redirect, which the fixture server doesn't answer.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";
import { VIEW_ACTS } from "./sites.mjs";

const skip = !playwright;
let h;

before(async () => {
  if (!skip) h = await start();
});

after(async () => {
  if (h) await h.close();
});

const flatten = (nodes, out = []) => {
  for (const n of nodes || []) {
    out.push(n);
    if (n.children) flatten(n.children, out);
  }
  return out;
};

/** The structured read's ref of the case's target: its element's path from the body (page.js `pathRef`). */
async function refOf(html, selector) {
  const p = await h.context.newPage();
  try {
    await p.setContent(`<!doctype html><html><body>${html}</body></html>`);
    return await p.evaluate((sel) => {
      const path = [];
      for (let el = document.querySelector(sel); el && el !== document.body; el = el.parentElement) path.unshift(Array.from(el.parentElement.children).indexOf(el));
      return "e" + path.join(".");
    }, selector);
  } finally {
    await p.close();
  }
}

const cases = VIEW_ACTS.map((c, i) => ({ ...c, i })).filter((c) => c.fence && !c.worker && !c.final_url);

test("the vector holds fenced view acts of every kind this runs", () => {
  assert.ok(cases.length >= 10, String(cases.length));
  for (const reason of ["not_a_view", "off_site", "sent_data"]) assert.ok(cases.some((c) => c.reason === reason), reason);
  assert.ok(cases.some((c) => c.runs), "and one that runs");
});

for (const c of cases) {
  test(`vector view act ${c.i}: ${c.about}`, { skip }, async () => {
    const run = newRun("vector-" + c.i);
    const path = "/vector-view/" + c.i;
    const o = await h.planque.sendStep({ op: "open", run, url: h.sites.url("shop.test", path) });
    assert.equal(o.ok, true, JSON.stringify(o.error));
    const read = await h.planque.sendStep({ op: "read_page", run });
    assert.equal(read.ok, true, JSON.stringify(read.error));
    const ref = await refOf(c.html, c.target);
    const node = flatten(read.page.tree).find((n) => n.ref === ref);
    assert.ok(node && node.act, `${ref} carries an act in ${JSON.stringify(read.page.tree)}`);
    const choose = c.choose || (node.children && node.children.length ? node.children[node.children.length - 1].name : undefined);
    const hits = h.sites.hits.length;
    const posts = h.sites.posts.length;
    const r = await h.planque.sendStep({ op: "view", run, read_id: read.page.read_id, view: { ref, kind: node.act, ...(choose ? { choose } : {}) } });
    const asked = h.sites.hits.slice(hits);
    if (c.runs) {
      assert.equal(r.ok, true, JSON.stringify(r.error));
    } else {
      assert.equal(r.ok, false, JSON.stringify(r.page && r.page.url));
      assert.equal(r.error.code, c.reason);
    }
    assert.equal(h.sites.posts.length, posts, "nothing was posted");
    // Whatever the act did, the shop was asked for nothing but this page (its query aside) and what the page loads with it.
    const elsewhere = asked.filter((x) => x.startsWith("shop.test ") && !x.startsWith("shop.test " + path));
    assert.deepEqual(elsewhere, [], "the shop was asked for nothing else");
  });
}
