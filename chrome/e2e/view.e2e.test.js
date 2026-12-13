// End to end: the structured read and view acts (docs/chrome.md, "The structured read", "View acts"), in the real extension.
// A view act runs fenced: the shop is sent nothing while it runs (the fixture server's POST log stays empty), nothing off the
// run's sites is asked for, and the act answers with the read after it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun, until, sessionRules } from "./harness.mjs";

const skip = !playwright;
let h;

before(async () => {
  if (!skip) h = await start();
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
const node = (page, role, name) => flatten(page.tree).find((n) => n.role === role && n.name === name);

async function opened(name) {
  const run = newRun(name);
  const o = await send({ op: "open", run, url: h.sites.url("shop.test", "/view") });
  assert.equal(o.ok, true, JSON.stringify(o.error));
  const r = await send({ op: "read_page", run });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return { run, page: r.page };
}

test("read_page gives the list as nodes with refs and the act each allows; find matches the page's words", { skip }, async () => {
  const { run, page } = await opened("tree");
  assert.equal(node(page, "combobox", "Sort").act, "select");
  assert.equal(node(page, "link", "Next page").act, "link");
  assert.equal(node(page, "button", "Show more").act, "page");
  assert.equal(node(page, "button", "In den Warenkorb").act, undefined);
  assert.ok(flatten(page.tree).some((n) => n.role === "text" && n.name === "288 €"));
  const f = await send({ op: "find", run, query: "link next" });
  assert.equal(f.ok, true, JSON.stringify(f.error));
  assert.deepEqual(f.page.matches.map((m) => m.name), ["Next page"]);
});

test("a sort done by script answers the read after it, in_address false, and nothing was sent", { skip }, async () => {
  const { run, page } = await opened("sort");
  const posts = h.sites.posts.length;
  const r = await send({ op: "view", run, read_id: page.read_id, view: { ref: node(page, "combobox", "Sort").ref, kind: "select", choose: "Price" } });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.page.in_address, false);
  assert.ok(flatten(r.page.tree).some((n) => n.name === "Order: Price"));
  assert.equal(h.sites.posts.length, posts);
  // The send block holds after the act, for the tab alone (docs/chrome.md, "The send fence holds after the act"), and is lifted
  // as the run's next step starts: then only the tab's fence is left.
  const held = (await sessionRules(h)).filter((x) => x.condition.excludedRequestMethods);
  assert.ok(held.length && held.every((x) => !x.condition.tabIds.includes(-1)), "the tab's send block holds after the act, the workers' doesn't");
  const next = await send({ op: "read", run, read_id: r.page.read_id });
  assert.equal(next.ok, true, JSON.stringify(next.error));
  assert.ok(!(await sessionRules(h)).some((x) => x.condition.excludedRequestMethods), "no send block once the next step has started");
});

test("a sort whose script posts to the shop: the post is never sent, and the act answers sent_data", { skip }, async () => {
  const { run, page } = await opened("sent");
  const r = await send({ op: "view", run, read_id: page.read_id, view: { ref: node(page, "combobox", "Sort and tell").ref, kind: "select", choose: "Newest" } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "sent_data");
  assert.ok(!h.sites.posts.some((x) => x.startsWith("shop.test /track")), "the shop got no post");
});

test("a sort whose script submits a form to the shop: the form's post is never sent, and the act answers sent_data", { skip }, async () => {
  const { run, page } = await opened("sent-form");
  const r = await send({ op: "view", run, read_id: page.read_id, view: { ref: node(page, "combobox", "Sort and save").ref, kind: "select", choose: "Oldest" } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "sent_data");
  assert.ok(!h.sites.posts.some((x) => x.startsWith("shop.test /track?case=form")), "the form's post never reached the shop");
});

test("a link on the run's sites is followed as a plain navigation: in_address true, and the next page is read", { skip }, async () => {
  const { run, page } = await opened("link");
  const r = await send({ op: "view", run, read_id: page.read_id, view: { ref: node(page, "link", "Next page").ref, kind: "link" } });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.page.in_address, true);
  assert.ok(flatten(r.page.tree).some((n) => n.name === "TV 2A"));
});

test("a show-more whose script heads off the run's sites answers off_site, and other.test is asked for nothing", { skip }, async () => {
  const { run, page } = await opened("off");
  const r = await send({ op: "view", run, read_id: page.read_id, view: { ref: node(page, "button", "Show more").ref, kind: "page" } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "off_site");
  assert.ok(!h.sites.hits.some((x) => x.startsWith("other.test /?from=view")));
});

// A menu item is a view by what it does, whatever its menu is called (no sort or filter word on this page, in either
// language): it may change the page in place or its query, and it may send nothing and go nowhere else, a subdomain included.
async function menus(name) {
  const run = newRun(name);
  const o = await send({ op: "open", run, url: h.sites.url("shop.test", "/menus") });
  assert.equal(o.ok, true, JSON.stringify(o.error));
  const r = await send({ op: "read_page", run });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return { run, page: r.page };
}
const item = (page, name) => flatten(page.tree).find((n) => n.role === "menuitem" && n.name === name);

test("a menu item in a menu named like no sort, in German or Japanese, runs: in place, or by its query on the same host", { skip }, async () => {
  const { run, page } = await menus("menu-ok");
  for (const name of ["Kacheln", "Merken", "Anderswo", "Weiter", "Springen", "グリッド"]) assert.equal(item(page, name).act, "select", name);
  const ja = await send({ op: "view", run, read_id: page.read_id, view: { ref: item(page, "グリッド").ref, kind: "select" } });
  assert.equal(ja.ok, true, JSON.stringify(ja.error));
  assert.equal(ja.page.in_address, false);
  assert.ok(flatten(ja.page.tree).some((n) => n.name === "グリッド" && n.role === "text"));
  const hash = await send({ op: "view", run, read_id: ja.page.read_id, view: { ref: item(ja.page, "Springen").ref, kind: "select" } });
  assert.equal(hash.ok, true, JSON.stringify(hash.error));
  const de = await send({ op: "view", run, read_id: hash.page.read_id, view: { ref: item(hash.page, "Kacheln").ref, kind: "select" } });
  assert.equal(de.ok, true, JSON.stringify(de.error));
  assert.equal(de.page.in_address, true);
  const seen = h.sites.agents.filter((x) => x.hit === "shop.test /menus?ansicht=kacheln");
  assert.equal(seen.length, 1);
  // The held path's allow is under the tab's agent header: the page it loads still says it's an agent.
  assert.match(seen[0].ua, /\S KIFF-User\/1 \(\+https:\/\/agent\.kiff\.dev\)$/);
});

test("a menu item whose script posts answers sent_data, and the shop is sent nothing", { skip }, async () => {
  const { run, page } = await menus("menu-post");
  const posts = h.sites.posts.length;
  const r = await send({ op: "view", run, read_id: page.read_id, view: { ref: item(page, "Merken").ref, kind: "select" } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "sent_data");
  assert.equal(h.sites.posts.length, posts);
});

test("a menu item whose script loads another path on the same host answers not_a_view, and that path is asked for nothing", { skip }, async () => {
  const { run, page } = await menus("menu-path");
  const r = await send({ op: "view", run, read_id: page.read_id, view: { ref: item(page, "Weiter").ref, kind: "select" } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "not_a_view");
  assert.ok(!h.sites.hits.some((x) => x.includes("from=menu-path")), JSON.stringify(h.sites.hits.slice(-5)));
});

test("a menu item whose script loads a subdomain of the run's site answers off_site, and the subdomain is asked for nothing", { skip }, async () => {
  const { run, page } = await menus("menu-sub");
  const r = await send({ op: "view", run, read_id: page.read_id, view: { ref: item(page, "Anderswo").ref, kind: "select" } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "off_site");
  assert.ok(!h.sites.hits.some((x) => x.startsWith("bank.shop.test ")), JSON.stringify(h.sites.hits.slice(-5)));
  assert.ok(!(await sessionRules(h)).some((x) => x.condition.excludedRequestDomains), "the host hold is lifted with the act");
});

test("a show-more whose script opens a WebSocket answers sent_data, and the shop's server sees no handshake (0.2.28)", { skip }, async () => {
  const { run, page } = await opened("ws");
  const before = h.sites.hits.filter((x) => x.startsWith("shop.test /live")).length;
  const r = await send({ op: "view", run, read_id: page.read_id, view: { ref: node(page, "button", "Show live prices").ref, kind: "page" } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "sent_data");
  assert.equal(h.sites.hits.filter((x) => x.startsWith("shop.test /live")).length, before, "no handshake reached the shop");
});

for (const [name, button, path] of [["a dedicated worker", "Show live stock", "/live-worker"]]) {
  test(`a show-more whose script starts ${name} that opens a WebSocket answers sent_data, with no handshake at the shop (0.2.28)`, { skip }, async () => {
    const { run, page } = await opened("ws-" + path.slice(6));
    const before = h.sites.hits.filter((x) => x.startsWith("shop.test " + path)).length;
    const r = await send({ op: "view", run, read_id: page.read_id, view: { ref: node(page, "button", button).ref, kind: "page" } });
    assert.equal(r.ok, false);
    assert.equal(r.error.code, "sent_data");
    assert.equal(h.sites.hits.filter((x) => x.startsWith("shop.test " + path)).length, before, "no handshake reached the shop");
  });
}

// A limit, held so it's seen if it changes (docs/chrome.md, "what the fence can't stop"): Chrome shows a shared worker's
// socket to no extension, so the fence neither blocks it nor sees it, and the act answers ok.
test("a shared worker's WebSocket is outside the extension's fence: its handshake reaches the shop and the act answers ok (the limit)", { skip }, async () => {
  const { run, page } = await opened("ws-shared-limit");
  const r = await send({ op: "view", run, read_id: page.read_id, view: { ref: node(page, "button", "Show live offers").ref, kind: "page" } });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  await until(() => h.sites.hits.some((x) => x.startsWith("shop.test /live-shared")), "the shared worker's handshake");
});

test("after an open, a view act needs a read of the page first (0.2.28)", { skip }, async () => {
  const { run, page } = await opened("stale-open");
  await send({ op: "open", run, url: h.sites.url("shop.test", "/view?page=2") });
  const r = await send({ op: "view", run, read_id: page.read_id, view: { ref: node(page, "link", "Next page").ref, kind: "link" } });
  assert.equal(r.error.code, "page_changed");
});

test("a target the read gave no act, a stale read and a wrong kind are refused, with nothing done", { skip }, async () => {
  const { run, page } = await opened("refused");
  const cart = await send({ op: "view", run, read_id: page.read_id, view: { ref: node(page, "button", "In den Warenkorb").ref, kind: "page" } });
  assert.equal(cart.error.code, "not_a_view");
  const kind = await send({ op: "view", run, read_id: page.read_id, view: { ref: node(page, "link", "Next page").ref, kind: "select" } });
  assert.equal(kind.error.code, "not_a_view");
  await send({ op: "read_page", run });
  const stale = await send({ op: "view", run, read_id: page.read_id, view: { ref: node(page, "link", "Next page").ref, kind: "link" } });
  assert.equal(stale.error.code, "page_changed");
  await until(async () => true, "settled");
});
