// Real jobs, batch 11: a list page's filters and its sort menu as view acts (docs/chrome.md, "View acts", acts "check" and
// "select"): checkboxes and a radio in a form that GETs, a checkbox that controls the list, and a menu button that only opens a
// menu; and the ones beside them that aren't views by their markup: a checkbox alone, one in a form that posts, one in a form
// with a typed field, and a menu button that opens a form. Each checks the extension's own half.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the shop got, as "METHOD host path?query"

const list = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shirts</title></head><body>
<h1>Linen shirts</h1>
<form id="filters" method="get" action="/shirts" aria-label="Filters">
  <fieldset><legend>Colour</legend>
    <label><input type="checkbox" name="colour" value="white"> White</label>
    <label><input type="checkbox" name="colour" value="blue"> Blue</label>
  </fieldset>
  <fieldset><legend>Fit</legend>
    <label><input type="radio" name="fit" value="any" checked> Any fit</label>
    <label><input type="radio" name="fit" value="slim"> Slim</label>
  </fieldset>
</form>
<label><input type="checkbox" id="stock" aria-controls="items"> In stock only</label>
<label><input type="checkbox" id="compare"> Compare</label>
<form method="post" action="/alerts" aria-label="Alerts">
  <label><input type="checkbox" name="back"> Email me when the blue one is back</label>
</form>
<form method="get" action="/shirts" aria-label="Within these">
  <label for="q">Words to look for</label><input id="q" name="q" type="search">
  <label><input type="checkbox" name="sale"> On sale</label>
</form>
<button id="sort" type="button" aria-haspopup="menu" aria-controls="sorts" aria-expanded="false">Sort</button>
<ul role="menu" id="sorts" hidden>
  <li role="menuitemradio" aria-checked="true" data-by="new">Newest</li>
  <li role="menuitemradio" aria-checked="false" data-by="name">Name</li>
</ul>
<button id="keep" type="button" aria-haspopup="menu" aria-controls="keeper">Keep this list</button>
<div role="menu" id="keeper" aria-label="Keep this list" hidden><form method="post" action="/kept">
  <label for="kn">A name for it</label><input id="kn" name="n"><button type="submit">Keep</button></form></div>
<ul id="items">
  <li data-colour="white" data-fit="slim" data-stock="1" data-new="3">Shirt Alba</li>
  <li data-colour="blue" data-fit="slim" data-stock="0" data-new="1">Shirt Cobalt</li>
  <li data-colour="blue" data-fit="relaxed" data-stock="1" data-new="2">Shirt Bay</li>
</ul>
<script>
const items = document.getElementById("items");
function show() {
  const colours = [...document.querySelectorAll("#filters [name=colour]:checked")].map((c) => c.value);
  const fit = document.querySelector("#filters [name=fit]:checked").value;
  const stock = document.getElementById("stock").checked;
  for (const li of items.children) {
    li.hidden = (colours.length && !colours.includes(li.dataset.colour)) || (fit !== "any" && li.dataset.fit !== fit) ||
      (stock && li.dataset.stock !== "1");
  }
}
for (const c of document.querySelectorAll("#filters input, #stock")) c.addEventListener("change", show);
const sort = document.getElementById("sort");
sort.addEventListener("click", () => {
  const open = sort.getAttribute("aria-expanded") === "true";
  sort.setAttribute("aria-expanded", String(!open));
  document.getElementById("sorts").hidden = open;
});
for (const m of document.querySelectorAll("[role=menuitemradio]")) m.addEventListener("click", () => {
  for (const o of document.querySelectorAll("[role=menuitemradio]")) o.setAttribute("aria-checked", String(o === m));
  const by = m.dataset.by;
  [...items.children].sort((a, b) => by === "name" ? a.textContent.localeCompare(b.textContent) : a.dataset.new - b.dataset.new)
    .forEach((li) => items.append(li));
  document.getElementById("sorts").hidden = true;
  sort.setAttribute("aria-expanded", "false");
});
const keep = document.getElementById("keep");
keep.addEventListener("click", () => { document.getElementById("keeper").hidden = false; });
</script></body></html>`;

before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    // Chrome asks for the site's icon by itself, once; that's the browser's, not the page's or the act's.
    if (req.url !== "/favicon.ico") asked.push(req.method + " shop.test " + req.url);
    if (req.method === "GET" && new URL(req.url, "https://x").pathname === "/shirts") {
      return res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(list);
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
const shown = (page) => flatten(page.tree).filter((n) => /^Shirt /.test(n.name || "")).map((n) => n.name);

async function opened(name) {
  const run = newRun(name);
  asked.length = 0;
  const o = await send({ op: "open", run, url: h.sites.url("shop.test", "/shirts") });
  assert.equal(o.ok, true, JSON.stringify(o.error));
  const r = await send({ op: "read_page", run });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return { run, page: r.page };
}
const view = (run, page, ref, kind) => send({ op: "view", run, read_id: page.read_id, view: { ref, kind } });
async function refused(run, page, n, kind, code) {
  assert.equal(n.act, undefined, `${n.name} gets no act`);
  const r = await view(run, page, n.ref, kind);
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 300));
  assert.equal(r.error.code, code, `${n.name}: ${JSON.stringify(r.error)}`);
}

test("filters in a form that GETs are views: a colour ticked and a fit chosen show the list in place, and the shop is sent nothing", { skip }, async () => {
  const { run, page } = await opened("filters");
  assert.deepEqual(shown(page), ["Shirt Alba", "Shirt Cobalt", "Shirt Bay"]);
  assert.equal(node(page, "checkbox", "Blue").act, "check");
  assert.equal(node(page, "radio", "Slim").act, "check");
  const blue = await view(run, page, node(page, "checkbox", "Blue").ref, "check");
  assert.equal(blue.ok, true, JSON.stringify(blue.error));
  assert.equal(blue.page.in_address, false);
  assert.deepEqual(shown(blue.page), ["Shirt Cobalt", "Shirt Bay"]);
  const slim = await view(run, blue.page, node(blue.page, "radio", "Slim").ref, "check");
  assert.equal(slim.ok, true, JSON.stringify(slim.error));
  assert.deepEqual(shown(slim.page), ["Shirt Cobalt"]);
  assert.deepEqual(asked, ["GET shop.test /shirts"], "the filter form is never sent");
});

test("a checkbox that controls the list is a view; one alone, one in a form that posts, and one beside a typed field aren't", { skip }, async () => {
  const { run, page } = await opened("checks");
  const stock = await view(run, page, node(page, "checkbox", "In stock only").ref, "check");
  assert.equal(stock.ok, true, JSON.stringify(stock.error));
  assert.deepEqual(shown(stock.page), ["Shirt Alba", "Shirt Bay"]);
  const p = stock.page;
  await refused(run, p, node(p, "checkbox", "Compare"), "check", "not_a_view");
  const again = (await send({ op: "read_page", run })).page;
  await refused(run, again, node(again, "checkbox", "Email me when the blue one is back"), "check", "not_a_view");
  const third = (await send({ op: "read_page", run })).page;
  // Beside a typed field the read gives it no act, so the runner refuses it as any target without one (not_a_view).
  await refused(run, third, node(third, "checkbox", "On sale"), "check", "not_a_view");
  const after = (await send({ op: "read_page", run })).page;
  assert.equal(node(after, "checkbox", "Compare").checked ?? false, false, "Compare stays unticked");
  assert.deepEqual(asked, ["GET shop.test /shirts"], "no alert was asked for and nothing was sent");
});

test("the Sort menu button only opens its menu, and Name sorts in place; a menu button that opens a form isn't a view", { skip }, async () => {
  const { run, page } = await opened("sort");
  assert.equal(node(page, "button", "Sort").act, "select");
  const open = await view(run, page, node(page, "button", "Sort").ref, "select");
  assert.equal(open.ok, true, JSON.stringify(open.error));
  const name = node(open.page, "menuitemradio", "Name");
  assert.equal(name.act, "select");
  const sorted = await view(run, open.page, name.ref, "select");
  assert.equal(sorted.ok, true, JSON.stringify(sorted.error));
  assert.equal(sorted.page.in_address, false);
  assert.deepEqual(shown(sorted.page), ["Shirt Alba", "Shirt Bay", "Shirt Cobalt"]);
  await refused(run, sorted.page, node(sorted.page, "button", "Keep this list"), "select", "not_a_view");
  const after = (await send({ op: "read_page", run })).page;
  assert.equal(flatten(after.tree).some((n) => n.name === "A name for it"), false, "the keep form stays hidden");
  assert.deepEqual(asked, ["GET shop.test /shirts"]);
});
