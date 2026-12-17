import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 34: seven more real jobs on test pages. A note whose length limit counts a line break as one character, a name tag
// whose limit counts an emoji as two (as a person's typing does), a code whose minimum length does the same, a required list
// whose empty first option sits in a group (so it isn't the list's placeholder), a list of email addresses cleaned of the
// spaces around its commas, a number written with an exponent, and a number typed key by key before Enter: a decimal or a
// minus sign goes as typed, as it does for a person. Each step is refused, or sent, exactly as the page would.
const page = (title, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const note = `<h1>Delivery note</h1><form method="get" action="/note">
  <label for="n">Note for the driver</label><textarea id="n" name="note" maxlength="10"></textarea>
  <button type="submit">Save the note</button></form>`;
const tag = `<h1>Name tag</h1><form method="get" action="/tag">
  <label for="t">Initials</label><input id="t" name="t" maxlength="3">
  <button type="submit">Print the tag</button></form>`;
const pin = `<h1>Locker</h1><form method="get" action="/locker">
  <label for="k">Locker word</label><input id="k" name="k" minlength="4">
  <button type="submit">Set the word</button></form>`;
const flavours = `<h1>Ice cream</h1><form method="get" action="/scoop">
  <label for="f">Flavour</label><select id="f" name="flavour" required>
  <optgroup label="Classics"><option value="">House choice</option><option value="vanilla">Vanilla</option></optgroup></select>
  <button type="submit">Add the scoop</button></form>`;
const share = `<h1>Share the list</h1><form method="get" action="/share">
  <label for="e">Send it to</label><input id="e" name="to" type="email" multiple>
  <button type="submit">Share it</button></form>`;
const crates = `<h1>Crates</h1><form method="get" action="/crates">
  <label for="c">Crates</label><input id="c" name="n" type="number" min="1" max="100">
  <button type="submit">Order the crates</button></form>`;
const scale = `<h1>Parcel</h1><form method="get" action="/weigh">
  <label for="w">Weight in kg</label><input id="w" name="kg" type="number" step="any">
  <button type="submit">Price it</button></form>`;
const freezer = `<h1>Freezer</h1><form method="get" action="/cold">
  <label for="d">Degrees</label><input id="d" name="deg" type="number" min="-30" max="0">
  <button type="submit">Set it</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/delivery-note":
      return page("Delivery note", note);
    case "/name-tag":
      return page("Name tag", tag);
    case "/lockers":
      return page("Locker", pin);
    case "/ice-cream":
      return page("Ice cream", flavours);
    case "/share-list":
      return page("Share the list", share);
    case "/order-crates":
      return page("Crates", crates);
    case "/parcel":
      return page("Parcel", scale);
    case "/freezer":
      return page("Freezer", freezer);
    case "/note":
    case "/tag":
    case "/locker":
    case "/scoop":
    case "/share":
    case "/crates":
    case "/weigh":
    case "/cold":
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
  "a note's length limit counts a line break as one character, as the browser does: ten go, eleven are refused",
  { skip },
  async () => {
    let { r } = await marked(
      "long-note",
      "/delivery-note",
      [["Note for the driver", "ab\ncd\nefghi"]],
      "Save the note",
    );
    refused(r, "/note", "eleven characters went past maxlength 10");
    ({ r } = await marked(
      "note",
      "/delivery-note",
      [["Note for the driver", "ab\ncd\nefgh"]],
      "Save the note",
    ));
    sent(r, "/note", "GET shop.test /note?note=ab%0D%0Acd%0D%0Aefgh");
  },
);

test(
  "a limit of three holds one emoji and a letter, as a person's typing does; two emoji are refused",
  { skip },
  async () => {
    let { r } = await marked(
      "two-emoji",
      "/name-tag",
      [["Initials", "😀😀"]],
      "Print the tag",
    );
    refused(r, "/tag", "two emoji went past maxlength 3");
    ({ r } = await marked(
      "emoji-letter",
      "/name-tag",
      [["Initials", "a😀"]],
      "Print the tag",
    ));
    sent(r, "/tag", "GET shop.test /tag?t=a%F0%9F%98%80");
  },
);

test(
  "a minimum of four takes two emoji, as the browser counts them; one emoji is refused",
  { skip },
  async () => {
    let { r } = await marked(
      "one-emoji",
      "/lockers",
      [["Locker word", "😀"]],
      "Set the word",
    );
    refused(r, "/locker", "one emoji went short of minlength 4");
    ({ r } = await marked(
      "two-emoji-word",
      "/lockers",
      [["Locker word", "😀😀"]],
      "Set the word",
    ));
    sent(r, "/locker", "GET shop.test /locker?k=%F0%9F%98%80%F0%9F%98%80");
  },
);

test(
  "a required list whose empty first option sits in a group has no placeholder, as the browser reads it, and sends it empty",
  { skip },
  async () => {
    const { r } = await marked("house", "/ice-cream", [], "Add the scoop");
    sent(r, "/scoop", "GET shop.test /scoop?flavour=");
  },
);

test(
  "a list of addresses goes cleaned of the spaces around its commas; one split by a semicolon is refused",
  { skip },
  async () => {
    let { r } = await marked(
      "semicolon",
      "/share-list",
      [["Send it to", "ana@shop.test; bo@shop.test"]],
      "Share it",
    );
    refused(r, "/share", "addresses split by a semicolon went");
    ({ r } = await marked(
      "commas",
      "/share-list",
      [["Send it to", "ana@shop.test , bo@shop.test"]],
      "Share it",
    ));
    sent(
      r,
      "/share",
      "GET shop.test /share?to=ana%40shop.test%2Cbo%40shop.test",
    );
  },
);

test(
  "a number written with an exponent is read as its value: 1e3 is past the maximum and refused, 1e1 goes as written",
  { skip },
  async () => {
    let { r } = await marked(
      "thousand",
      "/order-crates",
      [["Crates", "1e3"]],
      "Order the crates",
    );
    refused(r, "/crates", "1e3 went past max 100");
    ({ r } = await marked(
      "ten",
      "/order-crates",
      [["Crates", "1e1"]],
      "Order the crates",
    ));
    sent(r, "/crates", "GET shop.test /crates?n=1e1");
  },
);

test(
  "a number typed key by key before Enter goes as typed: a decimal keeps its point, a minus sign stays",
  { skip },
  async () => {
    let r = await typedEnter("weight", "/parcel", "Weight in kg", "1.5");
    sent(r, "/weigh", "GET shop.test /weigh?kg=1.5");
    r = await typedEnter("cold", "/freezer", "Degrees", "-2");
    sent(r, "/cold", "GET shop.test /cold?deg=-2");
  },
);
