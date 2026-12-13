import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 35: seven more real jobs on test pages. A required list of days that takes several, a required message of spaces
// alone (which the browser takes as filled), a web address without its scheme, an appointment on a quarter-hour step, a
// week before the first one open, an email address with no dot after its @ (which the browser takes), and a phone number
// typed key by key before Enter, its plus sign kept. Each step is refused, or sent, exactly as the page would. Then an email
// address and a web address typed key by key with a space in the middle: a person's typing keeps the space, so the email
// is refused and the web address (which Chromium takes) goes with it; neither is ever sent with the space dropped.
const page = (title, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const days = `<h1>Delivery days</h1><form method="get" action="/days">
  <label for="d">Days</label><select id="d" name="days" multiple required>
  <option value="mon">Monday</option><option value="tue">Tuesday</option><option value="wed">Wednesday</option></select>
  <button type="submit">Save the days</button></form>`;
const message = `<h1>Message</h1><form method="get" action="/msg">
  <label for="m">Message to the shop</label><textarea id="m" name="msg" required></textarea>
  <button type="submit">Send the message</button></form>`;
const site = `<h1>Your shop</h1><form method="get" action="/site">
  <label for="u">Shop address</label><input id="u" name="url" type="url">
  <button type="submit">Save the address</button></form>`;
const visit = `<h1>Visit</h1><form method="get" action="/visit">
  <label for="v">Visit at</label><input id="v" name="at" type="datetime-local" step="900">
  <button type="submit">Book the visit</button></form>`;
const week = `<h1>Holiday</h1><form method="get" action="/week">
  <label for="w">Week off</label><input id="w" name="w" type="week" min="2026-W50">
  <button type="submit">Ask for the week</button></form>`;
const contact = `<h1>Contact</h1><form method="get" action="/contact">
  <label for="e">Work email</label><input id="e" name="email" type="email">
  <button type="submit">Save the email</button></form>`;
const phone = `<h1>Call me</h1><form method="get" action="/phone">
  <label for="p">Phone</label><input id="p" name="tel" type="tel" pattern="[+0-9 ]+">
  <button type="submit">Call me</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/delivery-days":
      return page("Delivery days", days);
    case "/message":
      return page("Message", message);
    case "/your-shop":
      return page("Your shop", site);
    case "/visits":
      return page("Visit", visit);
    case "/holiday":
      return page("Holiday", week);
    case "/contact-form":
      return page("Contact", contact);
    case "/call-me":
      return page("Call me", phone);
    case "/days":
    case "/msg":
    case "/site":
    case "/visit":
    case "/week":
    case "/contact":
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

async function choose(run, p, label, value) {
  const f = the(p, label, "fields");
  const r = await act(run, p, {
    kind: "select",
    ref: f.ref,
    label: f.label,
    value,
  });
  assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
  return r.page;
}

test(
  "a required list that takes several days is refused with none chosen; one day chosen goes",
  { skip },
  async () => {
    let { r } = await marked("no-day", "/delivery-days", [], "Save the days");
    refused(r, "/days", "a required multiple list with nothing chosen went");
    const run = newRun("tuesday");
    asked.length = 0;
    let p = await open(run, "/delivery-days");
    p = await choose(run, p, "Days", "Tuesday");
    r = await submit(run, p, "Save the days");
    sent(r, "/days", "GET shop.test /days?days=tue");
  },
);

test(
  "a required message of spaces alone counts as filled, as the browser reads it, and goes; empty is refused",
  { skip },
  async () => {
    let { r } = await marked("empty-msg", "/message", [], "Send the message");
    refused(r, "/msg", "an empty required message went");
    ({ r } = await marked(
      "spaces",
      "/message",
      [["Message to the shop", "   "]],
      "Send the message",
    ));
    sent(r, "/msg", "GET shop.test /msg?msg=+++");
  },
);

test(
  "a web address without its scheme is refused; with https it goes",
  { skip },
  async () => {
    let { r } = await marked(
      "bare",
      "/your-shop",
      [["Shop address", "shop.test/x"]],
      "Save the address",
    );
    refused(r, "/site", "an address with no scheme went");
    ({ r } = await marked(
      "full",
      "/your-shop",
      [["Shop address", "https://shop.test/x"]],
      "Save the address",
    ));
    sent(r, "/site", "GET shop.test /site?url=https%3A%2F%2Fshop.test%2Fx");
  },
);

test(
  "a visit off the quarter-hour step is refused; one on it goes",
  { skip },
  async () => {
    let { r } = await marked(
      "off-step",
      "/visits",
      [["Visit at", "2026-12-20T10:07"]],
      "Book the visit",
    );
    refused(r, "/visit", "10:07 went on a 15-minute step");
    ({ r } = await marked(
      "on-step",
      "/visits",
      [["Visit at", "2026-12-20T10:15"]],
      "Book the visit",
    ));
    sent(r, "/visit", "GET shop.test /visit?at=2026-12-20T10%3A15");
  },
);

test(
  "a week before the first one open is refused; a later one goes",
  { skip },
  async () => {
    let { r } = await marked(
      "early",
      "/holiday",
      [["Week off", "2026-W40"]],
      "Ask for the week",
    );
    refused(r, "/week", "week 40 went before min week 50");
    ({ r } = await marked(
      "late",
      "/holiday",
      [["Week off", "2026-W51"]],
      "Ask for the week",
    ));
    sent(r, "/week", "GET shop.test /week?w=2026-W51");
  },
);

test(
  "an email address with no dot after its @ is valid, as the browser reads it, and goes; one with no @ is refused",
  { skip },
  async () => {
    let { r } = await marked(
      "no-at",
      "/contact-form",
      [["Work email", "ana.shop"]],
      "Save the email",
    );
    refused(r, "/contact", "an address with no @ went");
    ({ r } = await marked(
      "no-dot",
      "/contact-form",
      [["Work email", "ana@shop"]],
      "Save the email",
    ));
    sent(r, "/contact", "GET shop.test /contact?email=ana%40shop");
  },
);

test(
  "a phone number typed key by key before Enter keeps its plus sign and spaces",
  { skip },
  async () => {
    const r = await typedEnter(
      "phone",
      "/call-me",
      "Phone",
      "+33 6 12 34 56 78",
    );
    sent(r, "/phone", "GET shop.test /phone?tel=%2B33+6+12+34+56+78");
  },
);

test(
  "an email address typed key by key with a space in it keeps the space and is refused, never sent without it",
  { skip },
  async () => {
    const r = await typedEnter(
      "email-space",
      "/contact-form",
      "Work email",
      "ana lee@shop.test",
    );
    refused(r, "/contact", "the address went with its space dropped");
  },
);

test(
  "a web address typed key by key with a space in its host goes with the space, as a person's typing sends it, never as another host",
  { skip },
  async () => {
    const r = await typedEnter(
      "url-space",
      "/your-shop",
      "Shop address",
      "https://shop test/x",
    );
    sent(r, "/site", "GET shop.test /site?url=https%3A%2F%2Fshop+test%2Fx");
  },
);
