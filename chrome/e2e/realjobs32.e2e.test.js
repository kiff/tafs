import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
const page = (title, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const note = `<h1>Gift note</h1><form method="get" action="/gift">
  <label for="n">Card note</label><input id="n" name="note" maxlength="4">
  <button type="submit">Add the note</button></form>`;
const mail = `<h1>Receipts</h1><form method="get" action="/receipt">
  <label for="e">Receipt email</label><input id="e" type="email" name="email">
  <button type="submit">Send the receipt</button></form>`;
const many = `<h1>Share</h1><form method="get" action="/share">
  <label for="t">Share with</label><input id="t" type="email" name="to" multiple>
  <button type="submit">Share the list</button></form>`;
const site = `<h1>Shop link</h1><form method="get" action="/link">
  <label for="u">Your shop's address</label><input id="u" type="url" name="site">
  <button type="submit">Save the address</button></form>`;
const size = `<h1>Gloves</h1><form method="get" action="/gloves">
  <label for="c">Glove colour</label><input id="c" name="colour">
  <fieldset><legend>Size</legend>
  <input type="radio" id="s" name="size" value="s" required><label for="s">Small</label>
  <input type="radio" id="l" name="size" value="l"><label for="l">Large</label></fieldset>
  <button type="submit">Find gloves</button></form>`;
const spaces = `<h1>Engraving</h1><form method="get" action="/engrave">
  <label for="w">Words to engrave</label><input id="w" name="words" required>
  <button type="submit">Engrave it</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/gift-note":
      return page("Gift note", note);
    case "/receipts":
      return page("Receipts", mail);
    case "/share-list":
      return page("Share", many);
    case "/shop-link":
      return page("Shop link", site);
    case "/glove-search":
      return page("Gloves", size);
    case "/engraving":
      return page("Engraving", spaces);
    case "/gift":
    case "/receipt":
    case "/share":
    case "/link":
    case "/gloves":
    case "/engrave":
      return page("Done", `<h1>Done</h1><p>${u.search}</p>`);
  }
  return null;
}
before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    const u = new URL(req.url, "https://x");
    if (u.pathname !== "/favicon.ico")
      asked.push(req.method + " shop.test " + req.url);
    const body = req.method === "GET" ? answer(u) : null;
    if (!body)
      return res
        .writeHead(404, { "content-type": "text/plain" })
        .end("not found");
    res
      .writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      })
      .end(body);
  });
});

after(async () => {
  if (h) await h.close();
});

const send = (fields) => h.planque.sendStep(fields);
const the = (p, label, kind) => {
  const x = (p[kind] || []).find((e) => e.label === label);
  if (!x)
    throw new Error(
      `no ${kind} labelled ${JSON.stringify(label)} in ${JSON.stringify(p[kind])}`,
    );
  return x;
};
async function open(run, path) {
  const r = await send({
    op: "open",
    run,
    url: h.sites.url("shop.test", path),
  });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r.page;
}
const act = (run, p, a) => send({ op: "act", run, read_id: p.read_id, act: a });
const got = (path) =>
  asked.filter((x) => x.split(" ")[2].split("?")[0] === path);
async function fill(run, p, label, value) {
  const f = the(p, label, "fields");
  // A personal field (an email) sends what's in it, so its fill must say it submits (the guard's rule, as in realjobs8).
  const r = await act(run, p, {
    kind: "fill",
    ref: f.ref,
    label: f.label,
    value,
    ...(f.personal ? { submits: true } : {}),
  });
  assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
  return r.page;
}
async function submit(run, p, label) {
  const b = the(p, label, "controls");
  return act(run, p, {
    kind: "click",
    ref: b.ref,
    label: b.label,
    submits: true,
    form: b.form,
  });
}

async function marked(name, path, fills, button) {
  const run = newRun(name);
  asked.length = 0;
  let p = await open(run, path);
  for (const [label, value] of fills) p = await fill(run, p, label, value);
  return { run, p, r: await submit(run, p, button) };
}

test(
  "a note past maxlength by one emoji's two code units is refused, as a person couldn't type it; within it, it goes",
  { skip },
  async () => {
    let { r } = await marked(
      "emoji-long",
      "/gift-note",
      [["Card note", "tea\u{1F375}"]],
      "Add the note",
    );
    assert.equal(r.ok, false, "five code units went past maxlength 4");
    assert.equal(r.error.code, "form_invalid");
    assert.deepEqual(got("/gift"), []);
    ({ r } = await marked(
      "emoji-fits",
      "/gift-note",
      [["Card note", "t\u00e9\u{1F375}"]],
      "Add the note",
    ));
    assert.equal(r.ok, true, JSON.stringify(r.error));
    assert.deepEqual(got("/gift"), [
      "GET shop.test /gift?note=t%C3%A9%F0%9F%8D%B5",
    ]);
  },
);

test(
  "an email field filled with words that aren't an address is refused at the submit; an address goes",
  { skip },
  async () => {
    let { r } = await marked(
      "mail-bad",
      "/receipts",
      [["Receipt email", "ana at the shop"]],
      "Send the receipt",
    );
    assert.equal(r.ok, false, "an address with no @ went");
    assert.equal(r.error.code, "form_invalid");
    assert.deepEqual(got("/receipt"), []);
    ({ r } = await marked(
      "mail-good",
      "/receipts",
      [["Receipt email", "ana@shop.test"]],
      "Send the receipt",
    ));
    assert.equal(r.ok, true, JSON.stringify(r.error));
    assert.deepEqual(got("/receipt"), [
      "GET shop.test /receipt?email=ana%40shop.test",
    ]);
  },
);

test(
  "a multiple email field sends the addresses as the browser cleans them, with no spaces after the commas",
  { skip },
  async () => {
    const { r } = await marked(
      "many",
      "/share-list",
      [["Share with", "ana@shop.test, ben@shop.test"]],
      "Share the list",
    );
    assert.equal(r.ok, true, JSON.stringify(r.error));
    assert.deepEqual(got("/share"), [
      "GET shop.test /share?to=ana%40shop.test%2Cben%40shop.test",
    ]);
  },
);

test(
  "a url field filled with a bare name is refused at the submit; a full address goes",
  { skip },
  async () => {
    let { r } = await marked(
      "url-bad",
      "/shop-link",
      [["Your shop's address", "my shop"]],
      "Save the address",
    );
    assert.equal(r.ok, false, "a bare name went as a url");
    assert.equal(r.error.code, "form_invalid");
    assert.deepEqual(got("/link"), []);
    ({ r } = await marked(
      "url-good",
      "/shop-link",
      [["Your shop's address", "https://shop.test/ana"]],
      "Save the address",
    ));
    assert.equal(r.ok, true, JSON.stringify(r.error));
    assert.deepEqual(got("/link"), [
      "GET shop.test /link?site=https%3A%2F%2Fshop.test%2Fana",
    ]);
  },
);

test(
  "a required radio group with nothing picked is refused, and nothing goes",
  { skip },
  async () => {
    const { r } = await marked(
      "radio",
      "/glove-search",
      [["Glove colour", "red"]],
      "Find gloves",
    );
    assert.equal(r.ok, false, "a form with its required size unpicked went");
    assert.equal(r.error.code, "form_invalid");
    assert.deepEqual(got("/gloves"), []);
  },
);

test(
  "a required field filled with spaces holds a value, as the browser reads it, and sends them",
  { skip },
  async () => {
    const { r } = await marked(
      "spaces",
      "/engraving",
      [["Words to engrave", "   "]],
      "Engrave it",
    );
    assert.equal(r.ok, true, JSON.stringify(r.error));
    assert.deepEqual(got("/engrave"), ["GET shop.test /engrave?words=+++"]);
  },
);

test(
  "a url typed key by key and sent with Enter is checked as the field's own submit would be: a bare name stays, a full address goes",
  { skip },
  async () => {
    for (const [name, text, sent] of [
      ["url-enter-bad", "my shop\n", []],
      [
        "url-enter-good",
        "https://shop.test/ben\n",
        ["GET shop.test /link?site=https%3A%2F%2Fshop.test%2Fben"],
      ],
    ]) {
      const run = newRun(name);
      asked.length = 0;
      const p = await open(run, "/shop-link");
      const f = the(p, "Your shop's address", "fields");
      const r = await act(run, p, {
        kind: "fill",
        ref: f.ref,
        label: f.label,
        value: text,
        keys: true,
        submits: true,
        form: f.form,
      });
      if (sent.length) assert.equal(r.ok, true, JSON.stringify(r.error));
      else {
        assert.equal(r.ok, false, "a bare name typed with Enter went as a url");
        assert.equal(r.error.code, "form_invalid", JSON.stringify(r.error));
      }
      assert.deepEqual(got("/link"), sent);
    }
  },
);
