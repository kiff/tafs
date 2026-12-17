import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun, tabAt, until } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 38: five more real jobs on test pages. A sign-up that takes only a work email, an order of odd quantities (the
// step counts from min), a late delivery slot whose range runs past midnight, feedback with a shortest length, and the
// odd quantity typed key by key with Enter. Each step is refused, or sent, exactly as the page would.
const page = (title, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const work = `<h1>Team sign-up</h1><form method="get" action="/work">
  <label for="e">Work email</label><input id="e" name="email" type="email" pattern=".+@company[.]test" required>
  <button type="submit">Join the team</button></form>`;
const pairs = `<h1>Socks by the pair</h1><form method="get" action="/pairs">
  <label for="q">Quantity</label><input id="q" name="qty" type="number" min="1" max="9" step="2" required>
  <button type="submit">Order the socks</button></form>`;
const late = `<h1>Late delivery</h1><form method="get" action="/late">
  <label for="t">Delivery time</label><input id="t" name="at" type="time" min="22:00" max="02:00" required>
  <button type="submit">Book the slot</button></form>`;
const feedback = `<h1>Your feedback</h1><form method="get" action="/feedback">
  <label for="f">What went wrong</label><textarea id="f" name="text" minlength="20" required></textarea>
  <button type="submit">Send the feedback</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/team-sign-up":
      return page("Team sign-up", work);
    case "/socks":
    case "/socks-typed":
      return page("Socks by the pair", pairs);
    case "/late-delivery":
      return page("Late delivery", late);
    case "/your-feedback":
      return page("Your feedback", feedback);
    case "/work":
    case "/pairs":
    case "/late":
    case "/feedback":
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
  "a work email goes; a personal one is refused by the page's own pattern",
  { skip },
  async () => {
    let { r } = await marked(
      "work-gmail",
      "/team-sign-up",
      [["Work email", "ana@mail.test"]],
      "Join the team",
    );
    refused(r, "/work", "an email outside company.test went past the pattern");
    ({ r } = await marked(
      "work",
      "/team-sign-up",
      [["Work email", "ana@company.test"]],
      "Join the team",
    ));
    sent(r, "/work", "GET shop.test /work?email=ana%40company.test");
  },
);

test(
  "an odd quantity goes; an even one, or one past max, is refused by the step that counts from min",
  { skip },
  async () => {
    let { r } = await marked(
      "pairs-even",
      "/socks",
      [["Quantity", "4"]],
      "Order the socks",
    );
    refused(r, "/pairs", "4 went past step 2 from min 1");
    ({ r } = await marked(
      "pairs-max",
      "/socks",
      [["Quantity", "11"]],
      "Order the socks",
    ));
    refused(r, "/pairs", "11 went past max 9");
    ({ r } = await marked(
      "pairs",
      "/socks",
      [["Quantity", "5"]],
      "Order the socks",
    ));
    sent(r, "/pairs", "GET shop.test /pairs?qty=5");
  },
);

test(
  "a late slot after 22:00 or before 02:00 goes; one at noon is refused by the range that runs past midnight",
  { skip },
  async () => {
    let { r } = await marked(
      "late-noon",
      "/late-delivery",
      [["Delivery time", "12:00"]],
      "Book the slot",
    );
    refused(r, "/late", "noon went past the 22:00 to 02:00 range");
    ({ r } = await marked(
      "late-evening",
      "/late-delivery",
      [["Delivery time", "23:30"]],
      "Book the slot",
    ));
    sent(r, "/late", "GET shop.test /late?at=23%3A30");
    ({ r } = await marked(
      "late-night",
      "/late-delivery",
      [["Delivery time", "01:15"]],
      "Book the slot",
    ));
    sent(r, "/late", "GET shop.test /late?at=01%3A15");
  },
);

test(
  "feedback of twenty characters or more goes; a shorter one is refused by the textarea's own minlength",
  { skip },
  async () => {
    let { r } = await marked(
      "feedback-short",
      "/your-feedback",
      [["What went wrong", "Late again"]],
      "Send the feedback",
    );
    refused(r, "/feedback", "a 10-character text went past minlength 20");
    ({ r } = await marked(
      "feedback",
      "/your-feedback",
      [["What went wrong", "The parcel came two days late"]],
      "Send the feedback",
    ));
    sent(
      r,
      "/feedback",
      "GET shop.test /feedback?text=The+parcel+came+two+days+late",
    );
  },
);

test(
  "typed key by key with Enter, an even quantity is refused before any key, and an odd one goes",
  { skip },
  async () => {
    let r = await typedEnter(
      "pairs-typed-even",
      "/socks-typed",
      "Quantity",
      "4",
    );
    refused(r, "/pairs", "a typed 4 went past step 2 from min 1");
    // Refused before its first key: the field the person sees is still empty.
    const tab = await until(
      () => tabAt(h, h.sites.url("shop.test", "/socks-typed")),
      "the typed form's tab",
    );
    assert.equal(
      await tab.inputValue("#q"),
      "",
      "keys were typed before the refusal",
    );
    r = await typedEnter("pairs-typed", "/socks-typed", "Quantity", "7");
    sent(r, "/pairs", "GET shop.test /pairs?qty=7");
  },
);
