import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const tick = `<h1>Newsletter</h1><form method="get" action="/join">
  <label for="t">Topic</label><input id="t" name="topic">
  <input type="checkbox" id="k" name="weekly" required><label for="k">Weekly digest</label>
  <button type="submit">Join the list</button></form>`;
const sorts = `<h1>Teas</h1><form method="get" action="/teas">
  <label for="q">Search teas</label><input id="q" name="q">
  <button type="submit" name="sort" value="price">Sort by price</button>
  <button type="submit" name="sort" value="rating">Sort by rating</button></form>`;
const unnamed = `<h1>Mugs</h1><form method="get" action="/mugs">
  <label for="c">Colour</label><input id="c" name="colour">
  <label for="n">Note to self</label><input id="n">
  <button type="submit">Find mugs</button></form>`;
const queried = `<h1>Pots</h1><form method="get" action="/pots?lang=en">
  <label for="p">Pot size</label><input id="p" name="size">
  <button type="submit">Find pots</button></form>`;
const fragment = `<h1>Cups</h1><form method="get" action="/cups#results">
  <label for="m">Material</label><input id="m" name="material">
  <button type="submit">Find cups</button></form>`;
const selfish = `<h1>Spoons</h1><form method="get">
  <label for="s">Spoon kind</label><input id="s" name="kind">
  <button type="submit">Find spoons</button></form>`;
const dialog = `<h1>Saucers</h1><dialog open><form method="dialog">
  <label for="d">Saucer note</label><input id="d" name="note">
  <button type="submit" value="ok">Close the note</button></form></dialog>`;

function answer(u) {
  switch (u.pathname) {
    case "/newsletter": return page("Newsletter", tick);
    case "/tea-search": return page("Teas", sorts);
    case "/mug-search": return page("Mugs", unnamed);
    case "/pot-search": return page("Pots", queried);
    case "/cup-search": return page("Cups", fragment);
    case "/spoons": return page("Spoons", selfish);
    case "/saucers": return page("Saucers", dialog);
    case "/join": case "/teas": case "/mugs": case "/pots": case "/cups":
      return page("Done", `<h1>Done</h1><p>${u.search}</p>`);
  }
  return null;
}
before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    const u = new URL(req.url, "https://x");
    if (u.pathname !== "/favicon.ico") asked.push(req.method + " shop.test " + req.url);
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
const got = (path) => asked.filter((x) => x.split(" ")[2].split("?")[0] === path);
async function fill(run, p, label, value) {
  const f = the(p, label, "fields");
  const r = await act(run, p, { kind: "fill", ref: f.ref, label: f.label, value });
  assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
  return r.page;
}
async function submit(run, p, label) {
  const b = the(p, label, "controls");
  return act(run, p, { kind: "click", ref: b.ref, label: b.label, submits: true, form: b.form });
}

async function job(name, path, fills, button) {
  const run = newRun(name);
  asked.length = 0;
  let p = await open(run, path);
  for (const [label, value] of fills) p = await fill(run, p, label, value);
  const r = await submit(run, p, button);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return p;
}


async function marked(name, path, fills, button) {
  const run = newRun(name);
  asked.length = 0;
  let p = await open(run, path);
  for (const [label, value] of fills) p = await fill(run, p, label, value);
  return { run, p, r: await submit(run, p, button) };
}

test("a required checkbox left unticked: the page's own check refuses the submit, and nothing goes", { skip }, async () => {
  const { r } = await marked("tick", "/newsletter", [["Topic", "teapots"]], "Join the list");
  assert.equal(r.ok, false, "a form with its required box unticked went");
  assert.equal(r.error.code, "form_invalid");
  assert.deepEqual(got("/join"), []);
});

test("of two named submit buttons, the one pressed sends its own name and value, and only it", { skip }, async () => {
  const { r } = await marked("sorts", "/tea-search", [["Search teas", "oolong"]], "Sort by rating");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/teas"), ["GET shop.test /teas?q=oolong&sort=rating"]);
});

test("a field with no name is filled as a person would, and sends nothing", { skip }, async () => {
  const { r } = await marked("unnamed", "/mug-search", [["Colour", "blue"], ["Note to self", "for Ana"]], "Find mugs");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/mugs"), ["GET shop.test /mugs?colour=blue"]);
});

test("a GET form whose action has its own query sends the form's entries in its place, as the browser does", { skip }, async () => {
  const { p, r } = await marked("queried", "/pot-search", [["Pot size", "large"]], "Find pots");
  assert.equal(the(p, "Find pots", "controls").form.action, h.sites.url("shop.test", "/pots"));
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/pots"), ["GET shop.test /pots?size=large"]);
});

test("a GET form whose action has a fragment sends the query, and the fragment never reaches the site", { skip }, async () => {
  const { r } = await marked("fragment", "/cup-search", [["Material", "clay"]], "Find cups");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/cups"), ["GET shop.test /cups?material=clay"]);
});

test("a GET form with no action goes to the page's own address, its old query replaced", { skip }, async () => {
  const { p, r } = await marked("selfish", "/spoons?page=2", [["Spoon kind", "wooden"]], "Find spoons");
  assert.equal(the(p, "Find spoons", "controls").form.action, h.sites.url("shop.test", "/spoons"));
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(asked.filter((x) => x.startsWith("GET shop.test /spoons?kind")), ["GET shop.test /spoons?kind=wooden"]);
});

test("a dialog's own form closes the dialog and sends nothing to the site", { skip }, async () => {
  const { p, r } = await marked("dialog", "/saucers", [["Saucer note", "chipped"]], "Close the note");
  assert.equal(the(p, "Close the note", "controls").form.method, "dialog");
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(asked, ["GET shop.test /saucers"], "something besides the page itself reached the site");
  assert.equal(r.page.title, "Saucers");
});
