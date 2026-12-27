// End to end: a step that says what its form sends (`form`, row 5; docs/chrome.md, "The send fence"). In a real Chrome with the
// extension: the read gives the mark, a GET search said with it runs and lands on its results, and a page whose own script sends a
// POST instead on submit fails the step with form_mismatch, the POST stopped by Chrome's own rules before it left.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun, ref, runState, tabInfo } from "./harness.mjs";

const skip = !playwright;
let h;

before(async () => {
  if (!skip) h = await start();
});

after(async () => {
  if (h) await h.close();
});

async function openFind(run) {
  const r = await h.planque.sendStep({ op: "open", run, url: h.sites.url("shop.test", "/search-form") });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r.page;
}

const control = (page, label) => page.controls.find((c) => c.label === label);
const U = "application/x-www-form-urlencoded";
/** What a GET's mark says: its address, how it's written, and each field's name with how many of it. */
const get = (path, fields = { q: 1 }) => ({ method: "get", action: h.sites.url("shop.test", path), enctype: U, fields });
/** What every other form's mark says: the site it goes to, and nothing else. */
const site = (host = "shop.test") => ({ host: new URL(h.sites.url(host)).origin });

test("a read marks each search form's button and field with what its submit sends", { skip }, async () => {
  const page = await openFind(newRun("form-read"));
  const want = get("/results");
  assert.deepEqual(control(page, "Look").form, want);
  assert.deepEqual(page.fields.find((f) => f.label === "Find").form, want);
});

test("a GET search said with its form runs and lands on its results; nothing is posted", { skip }, async () => {
  const run = newRun("form-get");
  const page = await openFind(run);
  const filled = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "fill", ref: ref(page, "Find"), value: "boots" } });
  assert.equal(filled.ok, true, JSON.stringify(filled.error));
  const look = control(filled.page, "Look");
  const r = await h.planque.sendStep({ op: "act", run, read_id: filled.page.read_id, act: { kind: "click", ref: look.ref, label: "Look", submits: true, form: look.form } });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const s = await runState(h, run);
  assert.equal(new URL((await tabInfo(h, s.tab)).url).pathname, "/results");
  assert.equal(new URL((await tabInfo(h, s.tab)).url).searchParams.get("q"), "boots");
  assert.deepEqual(h.sites.posts.filter((x) => x.includes("/api/swap")), []);
});

test("a read says what a press sends as one word: the same for the same page, another once a field moved, and never a value", { skip }, async () => {
  const run = newRun("form-sends");
  const page = await openFind(run);
  const { sends } = control(page, "Look");
  assert.match(sends, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(page.fields.find((f) => f.label === "Find").sends, sends, "Enter sends the same");
  assert.equal(control(await openFind(newRun("form-sends-again")), "Look").sends, sends, "the page opened anew says the same");
  const filled = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "fill", ref: ref(page, "Find"), value: "boots" } });
  assert.equal(filled.ok, true, JSON.stringify(filled.error));
  assert.match(control(filled.page, "Look").sends, /^[A-Za-z0-9_-]{22}$/);
  assert.notEqual(control(filled.page, "Look").sends, sends);
  assert.deepEqual(control(filled.page, "Look").form, control(page, "Look").form, "what the read shows of it is as it was");
});

test("a page whose script sends a POST instead of the GET its form says fails the step with form_mismatch, and the POST never leaves", { skip }, async () => {
  const run = newRun("form-swap");
  const page = await openFind(run);
  const look = control(page, "Look too");
  assert.deepEqual(look.form, get("/results"));
  const r = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "click", ref: look.ref, label: "Look too", submits: true, form: look.form } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "form_mismatch");
  assert.deepEqual(h.sites.posts.filter((x) => x.includes("/api/swap")), [], "the POST was stopped before it left");
});

test("a step whose form isn't the page's is refused before anything runs", { skip }, async () => {
  const run = newRun("form-other");
  const page = await openFind(run);
  const look = control(page, "Look");
  const hits = h.sites.hits.length;
  const r = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "click", ref: look.ref, label: "Look", submits: true, form: get("/elsewhere") } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "form_mismatch");
  assert.deepEqual(h.sites.hits.slice(hits).filter((x) => x.includes("/elsewhere") || x.includes("/results")), [], "nothing was sent");
});

test("a form of only a button and hidden fields says its site alone, and a step that says it sends a GET is refused before anything is sent", { skip }, async () => {
  const run = newRun("form-unshown");
  const page = await openFind(run);
  const leave = control(page, "Leave the list");
  assert.ok(leave && leave.submits, JSON.stringify(leave));
  assert.deepEqual(leave.form, site(), "an unsubscribe of only hidden fields is never read as a search");
  const hits = h.sites.hits.length;
  const r = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "click", ref: leave.ref, label: "Leave the list", submits: true, form: get("/unsubscribe", { list: 1, who: 1 }) } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "form_mismatch");
  assert.deepEqual(h.sites.hits.slice(hits).filter((x) => x.includes("/unsubscribe")), [], "nothing was sent");
});

test("a search whose own script hides its only field at the click fails with form_mismatch at the submit, and nothing is sent", { skip }, async () => {
  const run = newRun("form-hidden-at-click");
  const page = await openFind(run);
  const look = control(page, "Look gone");
  assert.deepEqual(look.form, get("/results", { gone: 1 }));
  const hits = h.sites.hits.length;
  const r = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "click", ref: look.ref, label: "Look gone", submits: true, form: look.form } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "form_mismatch");
  assert.deepEqual(h.sites.hits.slice(hits).filter((x) => x.includes("gone=")), [], "nothing was sent");
});

test("a page whose script takes a GET search to another of the run's sites fails the step with form_mismatch, and that site is never asked", { skip }, async () => {
  const run = newRun("form-there");
  const page = await openFind(run);
  const look = control(page, "Look there");
  const hits = h.sites.hits.length;
  const r = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "click", ref: look.ref, label: "Look there", submits: true, form: look.form } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "form_mismatch");
  assert.deepEqual(h.sites.hits.slice(hits).filter((x) => x.startsWith("news.test ")), [], "news.test was never asked");
});

test("a page whose own form.submit() sends the step's GET to another path of the same site fails with form_mismatch, and that path is never asked", { skip }, async () => {
  const run = newRun("form-away");
  const page = await openFind(run);
  const look = control(page, "Look away");
  assert.deepEqual(look.form, get("/results"));
  const hits = h.sites.hits.length;
  const r = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "click", ref: look.ref, label: "Look away", submits: true, form: look.form } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "form_mismatch");
  assert.deepEqual(h.sites.hits.slice(hits).filter((x) => x.includes("/account/close")), [], "the other path was never asked");
});

test("a POST step said with its site posts there once, and the tab goes where the site answers", { skip }, async () => {
  for (const [label, path] of [["Keep it", "/save"], ["Keep it there", "/account/close"]]) {
    const run = newRun("form-post-" + label.length);
    const page = await openFind(run);
    const keep = control(page, label);
    assert.deepEqual(keep.form, site(), "the read says the site, and nothing else of the form");
    const posts = h.sites.posts.length;
    const r = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "click", ref: keep.ref, label, submits: true, form: keep.form } });
    assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
    const sent = h.sites.posts.slice(posts);
    assert.equal(sent.length, 1, label + ": " + JSON.stringify(sent));
    assert.ok(sent[0].startsWith("shop.test") && sent[0].includes(path), label + ": " + sent[0]);
  }
});

test("a POST step said with its site fails with form_mismatch, and nothing leaves, where the page sends it to another of the run's sites or by its own script", { skip }, async () => {
  for (const label of ["Keep it off", "Keep by script"]) {
    const run = newRun("form-post-off-" + label.length);
    const page = await openFind(run);
    const keep = control(page, label);
    assert.deepEqual(keep.form, site(), label);
    const hits = h.sites.hits.length;
    const posts = h.sites.posts.length;
    const r = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "click", ref: keep.ref, label, submits: true, form: keep.form } });
    assert.equal(r.ok, false, label);
    assert.equal(r.error.code, "form_mismatch", label);
    assert.deepEqual(h.sites.posts.slice(posts), [], label + ": nothing posted, there or anywhere");
    assert.deepEqual(h.sites.hits.slice(hits).filter((x) => /\/save|\/api\/swap/.test(x)), [], label + ": nothing asked");
  }
});

test("a POST step that names another site than the form's, or none that can be named, is refused before anything runs", { skip }, async () => {
  for (const form of [site("news.test"), { host: "" }]) {
    const run = newRun("form-post-named-" + form.host.length);
    const page = await openFind(run);
    const keep = control(page, "Keep it");
    const hits = h.sites.hits.length;
    const posts = h.sites.posts.length;
    const r = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "click", ref: keep.ref, label: "Keep it", submits: true, form } });
    assert.equal(r.ok, false, JSON.stringify(form));
    assert.equal(r.error.code, "form_mismatch", JSON.stringify(form));
    assert.deepEqual(h.sites.posts.slice(posts), [], "nothing posted");
    assert.deepEqual(h.sites.hits.slice(hits).filter((x) => /\/save/.test(x)), [], "nothing asked");
    const s = await runState(h, run);
    assert.equal(new URL((await tabInfo(h, s.tab)).url).pathname, "/search-form", "the page stays");
  }
});

test("a typed Enter in a GET search sends exactly the read's form with what was typed, and lands on its results", { skip }, async () => {
  const run = newRun("form-enter");
  const page = await openFind(run);
  const find = page.fields.find((f) => f.label === "Find");
  const r = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "fill", ref: find.ref, label: "Find", keys: true, value: "red boots; size=44\n", submits: true, form: find.form } });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const s = await runState(h, run);
  const at = new URL((await tabInfo(h, s.tab)).url);
  assert.equal(at.pathname, "/results");
  assert.equal(at.search, "?q=red+boots%3B+size%3D44");
});

test("a page that adds a field to the step's GET in its formdata event fails with form_mismatch, and that request never leaves", { skip }, async () => {
  const run = newRun("form-formdata");
  const page = await openFind(run);
  const more = control(page, "Look more");
  assert.deepEqual(more.form, get("/results", { q: 1, dry_run: 1 }));
  const hits = h.sites.hits.length;
  const r = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "click", ref: more.ref, label: "Look more", submits: true, form: more.form } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "form_mismatch");
  assert.deepEqual(h.sites.hits.slice(hits).filter((x) => x.includes("/results")), [], "Chrome stopped it at the exact address: the page's own check can't see a formdata entry");
});

test("a page that changes the step's hidden value at the click (c3) fails with form_mismatch at the submit, and nothing is sent", { skip }, async () => {
  const run = newRun("form-changed");
  const page = await openFind(run);
  const changed = control(page, "Look changed");
  const hits = h.sites.hits.length;
  const r = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "click", ref: changed.ref, label: "Look changed", submits: true, form: changed.form } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "form_mismatch");
  assert.deepEqual(h.sites.hits.slice(hits).filter((x) => x.includes("/results")), [], "nothing asked");
});

test("a GET search whose server redirects it to its results on the same site runs, the redirect let through", { skip }, async () => {
  // Five runs, since the hold comes down after the first request: a redirect that met it would fail one of them.
  for (let i = 0; i < 5; i++) {
    const run = newRun("form-moved-" + i);
    const page = await openFind(run);
    const look = control(page, "Look moved");
    assert.deepEqual(look.form, get("/search-moved"));
    const r = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "click", ref: look.ref, label: "Look moved", submits: true, form: look.form } });
    assert.equal(r.ok, true, "try " + i + ": " + JSON.stringify(r.error));
    const s = await runState(h, run);
    assert.equal(new URL((await tabInfo(h, s.tab)).url).pathname, "/results", "try " + i);
  }
});

test("a GET search whose button says formtarget into a frame runs in the tab, held to its mark, and lands on its results", { skip }, async () => {
  const run = newRun("form-framed");
  const page = await openFind(run);
  const filled = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "fill", ref: ref(page, "Find framed"), value: "framed" } });
  assert.equal(filled.ok, true, JSON.stringify(filled.error));
  const look = control(filled.page, "Look framed");
  assert.deepEqual(look.form, get("/results"));
  const r = await h.planque.sendStep({ op: "act", run, read_id: filled.page.read_id, act: { kind: "click", ref: look.ref, label: "Look framed", submits: true, form: look.form } });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const s = await runState(h, run);
  assert.equal(new URL((await tabInfo(h, s.tab)).url).pathname, "/results");
  assert.equal(new URL((await tabInfo(h, s.tab)).url).searchParams.get("q"), "framed");
});

test("a page whose own script sends the step's GET into a frame fails with form_mismatch, and the frame's request never leaves", { skip }, async () => {
  const run = newRun("form-hidden");
  const page = await openFind(run);
  const filled = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { kind: "fill", ref: ref(page, "Find hidden"), value: "hidden" } });
  assert.equal(filled.ok, true, JSON.stringify(filled.error));
  const look = control(filled.page, "Look hidden");
  const hits = h.sites.hits.length;
  const r = await h.planque.sendStep({ op: "act", run, read_id: filled.page.read_id, act: { kind: "click", ref: look.ref, label: "Look hidden", submits: true, form: look.form } });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "form_mismatch");
  assert.deepEqual(h.sites.hits.slice(hits).filter((x) => x.includes("q=hidden")), [], "the frame's request was never sent");
});

test("every POST says its site alone, whatever its enctype, and a step that names it posts there: a multipart click, Enter in a urlencoded POST's field, a GET form's button that posts", { skip }, async () => {
  for (const [label, act] of [
    ["Keep multi", { kind: "click", submits: true }],
    ["Note enter", { kind: "press", value: "Enter", submits: true }],
    ["Note enter", { kind: "fill", keys: true, value: "kept\n", submits: true }],
    ["Keep posted", { kind: "click", submits: true }],
  ]) {
    const run = newRun("form-post-read-" + label.length + act.kind);
    const page = await openFind(run);
    const item = control(page, label) || page.fields.find((f) => f.label === label);
    assert.deepEqual(item.form, site(), label + ": the read says its site");
    const posts = h.sites.posts.length;
    const r = await h.planque.sendStep({ op: "act", run, read_id: page.read_id, act: { ...act, ref: item.ref, label, form: item.form } });
    assert.equal(r.ok, true, label + " " + act.kind + ": " + JSON.stringify(r.error));
    const sent = h.sites.posts.slice(posts);
    assert.equal(sent.length, 1, label + " " + act.kind + ": " + JSON.stringify(sent));
    assert.ok(sent[0].startsWith("shop.test") && sent[0].includes("/save"), sent[0]);
  }
});
