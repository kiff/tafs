import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun, tabAt, until } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 39: five more real jobs on test pages. A callback number with a shortest and a longest length, a shop search
// with a shortest length typed key by key with Enter, a gift note that may be left empty but not left short, a contact
// address with a longest length, and a phone number whose pattern takes digits and spaces typed key by key with Enter.
// Each step is refused, or sent, exactly as the page would.
const page = (title, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const callback = `<h1>Call me back</h1><form method="get" action="/callback">
  <label for="p">Phone number</label><input id="p" name="phone" type="tel" minlength="10" maxlength="14" required>
  <button type="submit">Ask for a call</button></form>`;
const search = `<h1>Wool shop</h1><form method="get" action="/search" role="search">
  <label for="s">Search the shop</label><input id="s" name="q" type="search" minlength="3" required>
  <button type="submit">Search</button></form>`;
const gift = `<h1>Gift wrap</h1><form method="get" action="/gift">
  <label for="g">Gift note</label><textarea id="g" name="note" minlength="10"></textarea>
  <button type="submit">Wrap the gift</button></form>`;
const contact = `<h1>Stay in touch</h1><form method="get" action="/touch">
  <label for="m">Contact email</label><input id="m" name="email" type="email" maxlength="24" required>
  <button type="submit">Keep me posted</button></form>`;
const delivery = `<h1>Delivery phone</h1><form method="get" action="/phone">
  <label for="d">Phone for the driver</label><input id="d" name="phone" type="tel" pattern="[0-9 ]{10,14}" required>
  <button type="submit">Save the phone</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/call-me-back":
      return page("Call me back", callback);
    case "/wool":
      return page("Wool shop", search);
    case "/gift-wrap":
      return page("Gift wrap", gift);
    case "/stay-in-touch":
      return page("Stay in touch", contact);
    case "/delivery-phone":
      return page("Delivery phone", delivery);
    case "/callback":
    case "/search":
    case "/gift":
    case "/touch":
    case "/phone":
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

const refused = (r, path, what) => {
  assert.equal(r.ok, false, what);
  assert.equal(r.error.code, "form_invalid", JSON.stringify(r.error));
  assert.deepEqual(got(path), []);
};

// A typed Enter: the text typed key by key into the field, then Enter, as a person types it (realjobs8's shape).
async function typedEnter(name, path, label, text) {
  const run = newRun(name);
  asked.length = 0;
  const p = await open(run, path);
  const f = the(p, label, "fields");
  return act(run, p, {
    kind: "fill",
    ref: f.ref,
    label: f.label,
    value: text + "\n",
    keys: true,
    submits: true,
    form: f.form,
  });
}
const sent = (r, path, line) => {
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got(path), [line]);
};

test(
  "a callback number of ten to fourteen characters goes; a shorter or a longer one is refused by its own lengths",
  { skip },
  async () => {
    let { r } = await marked(
      "callback-short",
      "/call-me-back",
      [["Phone number", "0612"]],
      "Ask for a call",
    );
    refused(r, "/callback", "a 4-character number went past minlength 10");
    ({ r } = await marked(
      "callback-long",
      "/call-me-back",
      [["Phone number", "+33 6 12 34 56 78 90"]],
      "Ask for a call",
    ));
    refused(r, "/callback", "a 20-character number went past maxlength 14");
    ({ r } = await marked(
      "callback",
      "/call-me-back",
      [["Phone number", "0612345678"]],
      "Ask for a call",
    ));
    sent(r, "/callback", "GET shop.test /callback?phone=0612345678");
  },
);

test(
  "typed key by key with Enter, a two-letter search is refused before any key, and a longer one goes",
  { skip },
  async () => {
    let r = await typedEnter("search-short", "/wool", "Search the shop", "ab");
    refused(r, "/search", "a typed 2-letter search went past minlength 3");
    // Refused before its first key: the field the person sees is still empty.
    const tab = await until(
      () => tabAt(h, h.sites.url("shop.test", "/wool")),
      "the search form's tab",
    );
    assert.equal(
      await tab.inputValue("#s"),
      "",
      "keys were typed before the refusal",
    );
    r = await typedEnter("search", "/wool", "Search the shop", "merino");
    sent(r, "/search", "GET shop.test /search?q=merino");
  },
);

test(
  "a gift note left empty goes, a short one is refused by the textarea's minlength, and a full one goes",
  { skip },
  async () => {
    let { r } = await marked("gift-empty", "/gift-wrap", [], "Wrap the gift");
    sent(r, "/gift", "GET shop.test /gift?note=");
    ({ r } = await marked(
      "gift-short",
      "/gift-wrap",
      [["Gift note", "Hi"]],
      "Wrap the gift",
    ));
    refused(r, "/gift", "a 2-character note went past minlength 10");
    ({ r } = await marked(
      "gift",
      "/gift-wrap",
      [["Gift note", "Happy birthday"]],
      "Wrap the gift",
    ));
    sent(r, "/gift", "GET shop.test /gift?note=Happy+birthday");
  },
);

test(
  "a contact email within twenty-four characters goes; a longer one is refused by its maxlength",
  { skip },
  async () => {
    let { r } = await marked(
      "touch-long",
      "/stay-in-touch",
      [["Contact email", "ana.lee.long.name@shop.test"]],
      "Keep me posted",
    );
    refused(r, "/touch", "a 27-character email went past maxlength 24");
    ({ r } = await marked(
      "touch",
      "/stay-in-touch",
      [["Contact email", "ana@shop.test"]],
      "Keep me posted",
    ));
    sent(r, "/touch", "GET shop.test /touch?email=ana%40shop.test");
  },
);

test(
  "typed key by key with Enter, a phone with letters is refused before any key, and digits with spaces go",
  { skip },
  async () => {
    let r = await typedEnter(
      "phone-letters",
      "/delivery-phone",
      "Phone for the driver",
      "06 12 AB CD 78",
    );
    refused(r, "/phone", "a typed phone with letters went past the pattern");
    const tab = await until(
      () => tabAt(h, h.sites.url("shop.test", "/delivery-phone")),
      "the phone form's tab",
    );
    assert.equal(
      await tab.inputValue("#d"),
      "",
      "keys were typed before the refusal",
    );
    r = await typedEnter(
      "phone",
      "/delivery-phone",
      "Phone for the driver",
      "06 12 34 56 78",
    );
    sent(r, "/phone", "GET shop.test /phone?phone=06+12+34+56+78");
  },
);
