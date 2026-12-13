import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 36: five more real jobs on test pages. A postcode field that asks for five digits (a phone shows its number pad,
// the value is the page's own pattern to check), two work emails typed key by key into one field that takes several, a
// visit booked on half-hour slots, and a reference that holds at most eight characters typed key by key, once too long
// and once exactly at the limit. Each step is refused, or sent, exactly as the page would.
const page = (title, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const postcode = `<h1>Delivery address</h1><form method="get" action="/address">
  <label for="z">Postcode</label><input id="z" name="zip" inputmode="numeric" pattern="[0-9]{5}" required>
  <button type="submit">Save the address</button></form>`;
const team = `<h1>Invoices</h1><form method="get" action="/team">
  <label for="t">Send invoices to</label><input id="t" name="to" type="email" multiple required>
  <button type="submit">Save the addresses</button></form>`;
const slot = `<h1>Call back</h1><form method="get" action="/slot">
  <label for="s">Call me at</label><input id="s" name="at" type="time" step="1800" min="09:00" max="17:00" required>
  <button type="submit">Book the call</button></form>`;
const ref = `<h1>Order reference</h1><form method="get" action="/ref">
  <label for="r">Reference</label><input id="r" name="ref" maxlength="8" required>
  <button type="submit">Find the order</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/delivery-address":
      return page("Delivery address", postcode);
    case "/invoices":
      return page("Invoices", team);
    case "/call-back":
      return page("Call back", slot);
    case "/order-reference":
      return page("Order reference", ref);
    case "/address":
    case "/team":
    case "/slot":
    case "/ref":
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
  "a postcode of five digits goes; one typed with a space, or four digits, is refused by the page's own pattern",
  { skip },
  async () => {
    let { r } = await marked(
      "zip-space",
      "/delivery-address",
      [["Postcode", "75 001"]],
      "Save the address",
    );
    refused(r, "/address", "a postcode with a space went past [0-9]{5}");
    ({ r } = await marked(
      "zip-four",
      "/delivery-address",
      [["Postcode", "7500"]],
      "Save the address",
    ));
    refused(r, "/address", "a four-digit postcode went past [0-9]{5}");
    ({ r } = await marked(
      "zip",
      "/delivery-address",
      [["Postcode", "75001"]],
      "Save the address",
    ));
    sent(r, "/address", "GET shop.test /address?zip=75001");
  },
);

test(
  "two work emails typed key by key into a field that takes several go together; one with no @ refuses them both",
  { skip },
  async () => {
    let r = await typedEnter(
      "two-emails",
      "/invoices",
      "Send invoices to",
      "ana@shop.test,leo@shop.test",
    );
    sent(
      r,
      "/team",
      "GET shop.test /team?to=ana%40shop.test%2Cleo%40shop.test",
    );
    r = await typedEnter(
      "one-bad",
      "/invoices",
      "Send invoices to",
      "ana@shop.test,leo",
    );
    refused(r, "/team", "a list of emails with one missing its @ went");
  },
);

test(
  "a call back on the half hour goes; a quarter past, or one after closing, is refused",
  { skip },
  async () => {
    let { r } = await marked(
      "quarter",
      "/call-back",
      [["Call me at", "10:15"]],
      "Book the call",
    );
    refused(r, "/slot", "10:15 went on half-hour slots");
    ({ r } = await marked(
      "late",
      "/call-back",
      [["Call me at", "17:30"]],
      "Book the call",
    ));
    refused(r, "/slot", "17:30 went past a 17:00 close");
    ({ r } = await marked(
      "half",
      "/call-back",
      [["Call me at", "10:30"]],
      "Book the call",
    ));
    sent(r, "/slot", "GET shop.test /slot?at=10%3A30");
  },
);

test(
  "a reference typed key by key past its eight characters is never sent, cut or whole; eight exactly goes",
  { skip },
  async () => {
    let r = await typedEnter(
      "ref-long",
      "/order-reference",
      "Reference",
      "ORD-12345",
    );
    assert.equal(
      r.ok,
      false,
      "a nine-character reference went into a field of eight",
    );
    assert.deepEqual(got("/ref"), []);
    r = await typedEnter("ref", "/order-reference", "Reference", "ORD-1234");
    sent(r, "/ref", "GET shop.test /ref?ref=ORD-1234");
  },
);
