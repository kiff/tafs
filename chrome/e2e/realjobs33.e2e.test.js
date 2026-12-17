import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 33: seven more real jobs on test pages. A tip in a number field with a step, an opening-hours time field, a code
// whose pattern is case-sensitive and whole, a size list whose chosen "not sure" option has no value, a reference field
// the page made read-only, a required field outside its form that joins it by its form attribute, and a message the
// page's own script set on a field: kept on a read-only field it stops nothing, on an open one it stops the send. Each
// step is refused, or sent, exactly as the page would.
const page = (title, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const tip = `<h1>Tip</h1><form method="get" action="/tip">
  <label for="a">Tip in euros</label><input id="a" name="amount" type="number" min="0" step="0.5">
  <button type="submit">Leave the tip</button></form>`;
const hours = `<h1>Call back</h1><form method="get" action="/slot">
  <label for="t">Call me at</label><input id="t" name="at" type="time" min="09:00" max="17:00">
  <button type="submit">Ask for a call</button></form>`;
const code = `<h1>Voucher</h1><form method="get" action="/code">
  <label for="c">Voucher code</label><input id="c" name="c" pattern="[A-Z]{3}" title="Three capital letters">
  <button type="submit">Use the code</button></form>`;
const sizes = `<h1>Hat</h1><form method="get" action="/hat">
  <label for="s">Size</label><select id="s" name="size" required>
  <option value="s">Small</option><option value="" selected>Not sure</option><option value="l">Large</option></select>
  <button type="submit">Add the hat</button></form>`;
const order = `<h1>Your order</h1><form method="get" action="/track">
  <label for="r">Order reference</label><input id="r" name="ref" required readonly>
  <label for="z">Postcode</label><input id="z" name="zip" required>
  <button type="submit">Track it</button></form>`;
const outside = `<h1>Newsletter</h1><form id="news" method="get" action="/join">
  <button type="submit">Join</button></form>
  <p>Fill in the topic you want:</p>
  <label for="t">Topic</label><input id="t" name="topic" form="news" required>`;

const reserve = `<h1>Reserve a book</h1><form method="get" action="/hold">
  <label for="p">Branch</label><input id="p" name="branch" value="Oberkampf" readonly>
  <label for="n">Copies</label><input id="n" name="copies" type="number" min="1" value="2">
  <button type="submit">Reserve it</button></form>
  <script>document.getElementById("p").setCustomValidity("This branch is closed for works");</script>`;
const gift = `<h1>Gift</h1><form method="get" action="/wrap">
  <label for="g">Gift note</label><input id="g" name="note" value="Happy birthday">
  <button type="submit">Wrap it</button></form>
  <script>document.getElementById("g").setCustomValidity("Notes are closed today");</script>`;

function answer(u) {
  switch (u.pathname) {
    case "/tip-jar":
      return page("Tip", tip);
    case "/call-back":
      return page("Call back", hours);
    case "/voucher":
      return page("Voucher", code);
    case "/hats":
      return page("Hat", sizes);
    case "/order":
      return page("Your order", order);
    case "/newsletter":
      return page("Newsletter", outside);
    case "/reserve":
      return page("Reserve a book", reserve);
    case "/gift":
      return page("Gift", gift);
    case "/tip":
    case "/slot":
    case "/code":
    case "/hat":
    case "/track":
    case "/join":
    case "/hold":
    case "/wrap":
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

test(
  "a tip off the field's step is refused at the submit; one on the step goes",
  { skip },
  async () => {
    let { r } = await marked(
      "tip-off",
      "/tip-jar",
      [["Tip in euros", "1.25"]],
      "Leave the tip",
    );
    refused(r, "/tip", "1.25 went in a field that steps by 0.5");
    ({ r } = await marked(
      "tip-on",
      "/tip-jar",
      [["Tip in euros", "1.5"]],
      "Leave the tip",
    ));
    assert.equal(r.ok, true, JSON.stringify(r.error));
    assert.deepEqual(got("/tip"), ["GET shop.test /tip?amount=1.5"]);
  },
);

test(
  "a call-back time after the page's closing time is refused; one within its hours goes",
  { skip },
  async () => {
    let { r } = await marked(
      "late",
      "/call-back",
      [["Call me at", "18:30"]],
      "Ask for a call",
    );
    refused(r, "/slot", "18:30 went past max 17:00");
    ({ r } = await marked(
      "in-hours",
      "/call-back",
      [["Call me at", "10:00"]],
      "Ask for a call",
    ));
    assert.equal(r.ok, true, JSON.stringify(r.error));
    assert.deepEqual(got("/slot"), ["GET shop.test /slot?at=10%3A00"]);
  },
);

test(
  "a code the pattern takes only whole and in capitals: lower case and one letter too many are refused; three capitals go",
  { skip },
  async () => {
    for (const [name, text] of [
      ["lower", "abc"],
      ["long", "ABCD"],
    ]) {
      const { r } = await marked(
        name,
        "/voucher",
        [["Voucher code", text]],
        "Use the code",
      );
      refused(r, "/code", `${text} went past pattern [A-Z]{3}`);
    }
    const { r } = await marked(
      "caps",
      "/voucher",
      [["Voucher code", "ABC"]],
      "Use the code",
    );
    assert.equal(r.ok, true, JSON.stringify(r.error));
    assert.deepEqual(got("/code"), ["GET shop.test /code?c=ABC"]);
  },
);

test(
  "a required size list on an empty-valued option that isn't its first holds a choice, as the browser reads it, and sends it empty",
  { skip },
  async () => {
    const { r } = await marked("not-sure", "/hats", [], "Add the hat");
    assert.equal(r.ok, true, JSON.stringify(r.error));
    assert.deepEqual(got("/hat"), ["GET shop.test /hat?size="]);
  },
);

test(
  "a required field the page made read-only isn't checked, as the browser skips it; the postcode still is",
  { skip },
  async () => {
    let { r } = await marked("no-zip", "/order", [], "Track it");
    refused(r, "/track", "an empty required postcode went");
    ({ r } = await marked(
      "zip",
      "/order",
      [["Postcode", "75011"]],
      "Track it",
    ));
    assert.equal(r.ok, true, JSON.stringify(r.error));
    assert.deepEqual(got("/track"), ["GET shop.test /track?ref=&zip=75011"]);
  },
);

test(
  "a required field outside the form that joins it by its form attribute is checked with it: empty is refused, filled it goes",
  { skip },
  async () => {
    let { r } = await marked("no-topic", "/newsletter", [], "Join");
    refused(r, "/join", "an empty required field joined by form= went");
    ({ r } = await marked(
      "topic",
      "/newsletter",
      [["Topic", "Gardening"]],
      "Join",
    ));
    assert.equal(r.ok, true, JSON.stringify(r.error));
    assert.deepEqual(got("/join"), ["GET shop.test /join?topic=Gardening"]);
  },
);

test(
  "a message the page set on a read-only field stops nothing, as the browser skips that field; on an open field it stops the send",
  { skip },
  async () => {
    let { r } = await marked("branch", "/reserve", [], "Reserve it");
    assert.equal(r.ok, true, JSON.stringify(r.error));
    assert.deepEqual(got("/hold"), [
      "GET shop.test /hold?branch=Oberkampf&copies=2",
    ]);
    ({ r } = await marked("gift", "/gift", [], "Wrap it"));
    refused(r, "/wrap", "a field the page marked with its own message went");
  },
);
