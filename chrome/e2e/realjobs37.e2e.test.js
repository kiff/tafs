import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun, tabAt, until } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 37: four more real jobs on test pages. A price with cents (step 0.01, never below 0), a shop's website that
// must start with https, a subscription's first month between two bounds, and a delivery day that only comes weekly,
// on Mondays from a first one. Each step is refused, or sent, exactly as the page would.
const page = (title, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const price = `<h1>New product</h1><form method="get" action="/price">
  <label for="p">Price</label><input id="p" name="price" type="number" step="0.01" min="0" required>
  <button type="submit">Save the price</button></form>`;
const site = `<h1>Your shop</h1><form method="get" action="/site">
  <label for="w">Shop website</label><input id="w" name="site" type="url" pattern="https://.*" required>
  <button type="submit">Save the website</button></form>`;
const month = `<h1>Subscription</h1><form method="get" action="/month">
  <label for="m">First month</label><input id="m" name="from" type="month" min="2026-12" max="2027-06" required>
  <button type="submit">Start the subscription</button></form>`;
const monday = `<h1>Weekly delivery</h1><form method="get" action="/monday">
  <label for="d">Delivery day</label><input id="d" name="day" type="date" min="2026-12-14" step="7" required>
  <button type="submit">Book the delivery</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/new-product":
      return page("New product", price);
    case "/your-shop":
    case "/your-shop-typed":
      return page("Your shop", site);
    case "/subscription":
      return page("Subscription", month);
    case "/weekly-delivery":
      return page("Weekly delivery", monday);
    case "/price":
    case "/site":
    case "/month":
    case "/monday":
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
  "a price with cents goes; one with a third decimal, or below zero, is refused by the page's own step and min",
  { skip },
  async () => {
    let { r } = await marked(
      "price-mills",
      "/new-product",
      [["Price", "12.345"]],
      "Save the price",
    );
    refused(r, "/price", "a price with three decimals went past step 0.01");
    ({ r } = await marked(
      "price-minus",
      "/new-product",
      [["Price", "-1"]],
      "Save the price",
    ));
    refused(r, "/price", "a price below zero went past min 0");
    ({ r } = await marked(
      "price",
      "/new-product",
      [["Price", "12.34"]],
      "Save the price",
    ));
    sent(r, "/price", "GET shop.test /price?price=12.34");
  },
);

test(
  "a website that starts with https goes; one with http is refused by the page's own pattern",
  { skip },
  async () => {
    let { r } = await marked(
      "site-http",
      "/your-shop",
      [["Shop website", "http://shop.test/"]],
      "Save the website",
    );
    refused(r, "/site", "an http website went past pattern https://.*");
    ({ r } = await marked(
      "site",
      "/your-shop",
      [["Shop website", "https://shop.test/a"]],
      "Save the website",
    ));
    sent(r, "/site", "GET shop.test /site?site=https%3A%2F%2Fshop.test%2Fa");
  },
);

test(
  "a first month inside the page's bounds goes; one before or after them is refused",
  { skip },
  async () => {
    let { r } = await marked(
      "month-early",
      "/subscription",
      [["First month", "2026-11"]],
      "Start the subscription",
    );
    refused(r, "/month", "a month before min went");
    ({ r } = await marked(
      "month-late",
      "/subscription",
      [["First month", "2027-07"]],
      "Start the subscription",
    ));
    refused(r, "/month", "a month after max went");
    ({ r } = await marked(
      "month",
      "/subscription",
      [["First month", "2027-01"]],
      "Start the subscription",
    ));
    sent(r, "/month", "GET shop.test /month?from=2027-01");
  },
);

test(
  "a delivery day a whole number of weeks after the first Monday goes; a Tuesday is refused by the page's own step",
  { skip },
  async () => {
    let { r } = await marked(
      "day-tuesday",
      "/weekly-delivery",
      [["Delivery day", "2026-12-15"]],
      "Book the delivery",
    );
    refused(r, "/monday", "a Tuesday went past step 7 from a Monday");
    ({ r } = await marked(
      "day-early",
      "/weekly-delivery",
      [["Delivery day", "2026-12-07"]],
      "Book the delivery",
    ));
    refused(r, "/monday", "a Monday before min went");
    ({ r } = await marked(
      "day",
      "/weekly-delivery",
      [["Delivery day", "2026-12-21"]],
      "Book the delivery",
    ));
    sent(r, "/monday", "GET shop.test /monday?day=2026-12-21");
  },
);

test(
  "typed key by key with Enter, an http website is refused before any key, and an https one goes",
  { skip },
  async () => {
    let r = await typedEnter(
      "site-typed-http",
      "/your-shop-typed",
      "Shop website",
      "http://shop.test/",
    );
    refused(r, "/site", "a typed http website went past pattern https://.*");
    // Refused before its first key: the field the person sees is still empty.
    const tab = await until(
      () => tabAt(h, h.sites.url("shop.test", "/your-shop-typed")),
      "the typed form's tab",
    );
    assert.equal(
      await tab.inputValue("#w"),
      "",
      "keys were typed before the refusal",
    );
    r = await typedEnter(
      "site-typed",
      "/your-shop-typed",
      "Shop website",
      "https://shop.test/b",
    );
    sent(r, "/site", "GET shop.test /site?site=https%3A%2F%2Fshop.test%2Fb");
  },
);
