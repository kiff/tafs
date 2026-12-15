// Real jobs, batch 12: a product page's selects and disclosures as view acts (docs/chrome.md, "View acts", acts "select" and
// "page"): a select outside any form that shows more in place, a select whose own script sends its form that GETs, and a
// disclosure that opens in place; and the ones beside them that aren't views: a select whose change posts (stopped by the
// send fence), a select in a card form, a disclosure with a price in its name, one whose part is already shown, and a
// native <details>. Each checks the extension's own half.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the shop got, as "METHOD host path?query"

const lamp = (order) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Desk lamp</title></head><body>
<h1>Desk lamp</h1>
<label for="per">Reviews per page</label>
<select id="per"><option value="2" selected>2</option><option value="4">4</option></select>
<form method="get" action="/lamp" aria-label="Sort reviews">
  <label for="order">Sort by</label>
  <select id="order" name="order" onchange="this.form.submit()">
    <option value="newest"${order === "oldest" ? "" : " selected"}>Newest first</option>
    <option value="oldest"${order === "oldest" ? " selected" : ""}>Oldest first</option>
  </select>
</form>
<p id="ordered">Shown: ${order === "oldest" ? "oldest" : "newest"} first</p>
<ul id="reviews">
  <li>Review one</li><li>Review two</li><li hidden>Review three</li><li hidden>Review four</li>
</ul>
<form method="post" action="/engrave" aria-label="Engraving">
  <label for="font">Engraving font</label>
  <select id="font" name="font"><option value="serif" selected>Serif</option><option value="script">Script</option></select>
</form>
<form method="post" action="/pay" aria-label="Card">
  <label for="exp">Expiry month</label>
  <select id="exp" name="exp" autocomplete="cc-exp-month"><option value="01">01</option><option value="02">02</option></select>
</form>
<button id="care" type="button" aria-expanded="false" aria-controls="care-part">Care instructions</button>
<div id="care-part" hidden><p>Wipe with a dry cloth.</p></div>
<button id="gift" type="button" aria-expanded="false" aria-controls="gift-part">Gift wrap from €2.50</button>
<div id="gift-part" hidden><p>Paper and a ribbon.</p></div>
<button id="ship" type="button" aria-expanded="false" aria-controls="ship-part">Shipping</button>
<div id="ship-part"><p>Ships in two days.</p></div>
<details id="dims"><summary>Dimensions</summary><p>Height 45 cm, base 15 cm.</p></details>
<script>
document.getElementById("per").addEventListener("change", (e) => {
  const n = Number(e.target.value);
  [...document.querySelectorAll("#reviews li")].forEach((li, i) => { li.hidden = i >= n; });
});
document.getElementById("font").addEventListener("change", (e) => {
  fetch("/engrave/price", { method: "POST", body: e.target.value }).catch(() => {});
});
for (const id of ["care", "gift", "ship"]) {
  const b = document.getElementById(id);
  b.addEventListener("click", () => {
    b.setAttribute("aria-expanded", "true");
    document.getElementById(id + "-part").hidden = false;
  });
}
</script></body></html>`;

before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    if (req.url !== "/favicon.ico") asked.push(req.method + " shop.test " + req.url);
    const u = new URL(req.url, "https://x");
    if (req.method === "GET" && u.pathname === "/lamp") {
      return res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(lamp(u.searchParams.get("order")));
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
const find = (page, role, name) => flatten(page.tree).find((x) => x.role === role && x.name === name);
const node = (page, role, name) => {
  const n = find(page, role, name);
  if (!n) throw new Error(`no ${role} ${JSON.stringify(name)} in the read`);
  return n;
};
const says = (page, text) => flatten(page.tree).some((n) => (n.name || "").includes(text) || (n.text || "").includes(text));
const reviews = (page) => flatten(page.tree).filter((n) => /^Review /.test(n.name || "")).map((n) => n.name);

async function opened(name) {
  const run = newRun(name);
  asked.length = 0;
  const o = await send({ op: "open", run, url: h.sites.url("shop.test", "/lamp") });
  assert.equal(o.ok, true, JSON.stringify(o.error));
  const r = await send({ op: "read_page", run });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return { run, page: r.page };
}
const view = (run, page, ref, kind, choose) => send({ op: "view", run, read_id: page.read_id, view: { ref, kind, ...(choose !== undefined ? { choose } : {}) } });
async function refused(run, page, n, kind, code) {
  assert.equal(n.act, undefined, `${n.name} gets no act`);
  const r = await view(run, page, n.ref, kind);
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, code, `${n.name}: ${JSON.stringify(r.error)}`);
}

test("a select outside any form shows more reviews in place; Sort by, whose own script sends its form that GETs, loads the oldest first", { skip }, async () => {
  const { run, page } = await opened("selects");
  assert.deepEqual(reviews(page), ["Review one", "Review two"]);
  assert.equal(node(page, "combobox", "Reviews per page").act, "select");
  const per = await view(run, page, node(page, "combobox", "Reviews per page").ref, "select", "4");
  assert.equal(per.ok, true, JSON.stringify(per.error));
  assert.equal(per.page.in_address, false);
  assert.deepEqual(reviews(per.page), ["Review one", "Review two", "Review three", "Review four"]);
  assert.deepEqual(asked, ["GET shop.test /lamp"], "showing more asked the shop nothing");
  const sortBy = node(per.page, "combobox", "Sort by");
  assert.equal(sortBy.act, "select");
  const sorted = await view(run, per.page, sortBy.ref, "select", "Oldest first");
  assert.equal(sorted.ok, true, JSON.stringify(sorted.error));
  assert.equal(sorted.page.in_address, true, "the sorted list has its own address");
  assert.equal(says(sorted.page, "Shown: oldest first"), true);
  assert.deepEqual(asked, ["GET shop.test /lamp", "GET shop.test /lamp?order=oldest"], "only the GET the form makes");
});

test("a select whose change posts is stopped by the send fence and the shop never gets it; a card form's select isn't a view", { skip }, async () => {
  const { run, page } = await opened("posting");
  const font = node(page, "combobox", "Engraving font");
  assert.equal(font.act, "select", "a select in a form with no typed field is one, held to the fence");
  const r = await view(run, page, font.ref, "select", "Script");
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, "sent_data");
  const again = (await send({ op: "read_page", run })).page;
  await refused(run, again, node(again, "combobox", "Expiry month"), "select", "not_a_view");
  assert.deepEqual(asked, ["GET shop.test /lamp"], "no engraving price was asked for and no card form was touched");
});

test("Care instructions opens in place; Gift wrap with a price in its name and Shipping, already shown, aren't views; a closed <details> is read as it is", { skip }, async () => {
  const { run, page } = await opened("disclosures");
  assert.equal(says(page, "Wipe with a dry cloth."), false);
  assert.equal(says(page, "Height 45 cm, base 15 cm."), true, "a closed <details> is on the page, and the read has it");
  const care = await view(run, page, node(page, "button", "Care instructions").ref, "page");
  assert.equal(care.ok, true, JSON.stringify(care.error));
  assert.equal(care.page.in_address, false);
  assert.equal(says(care.page, "Wipe with a dry cloth."), true);
  await refused(run, care.page, node(care.page, "button", "Gift wrap from €2.50"), "page", "not_a_view");
  const again = (await send({ op: "read_page", run })).page;
  await refused(run, again, node(again, "button", "Shipping"), "page", "not_a_view");
  const after = (await send({ op: "read_page", run })).page;
  assert.equal(says(after, "Paper and a ribbon."), false, "gift wrap stays shut");
  assert.equal(node(after, "button", "Shipping").expanded ?? "false", "false", "Shipping wasn't pressed");
  assert.deepEqual(asked, ["GET shop.test /lamp"]);
});
