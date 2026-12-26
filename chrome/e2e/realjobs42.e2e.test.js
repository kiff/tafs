import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 42: thirteen more real jobs on test pages, each a choice that changes what a held form sends: a tick box with no value,
// a size picked over the page's default, a colour picked by its words where the page sends a code, a placeholder a required
// list must not keep, a region list the page fills once a country is chosen, a choice in a disabled group, a radio group
// outside its form by form=, a list that takes several, a tick box the page unticks again, a team typed from a list of
// suggestions, a colour the page swaps at the click, and a radio-only form the page swaps.
const page = (title, body, script = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}${script}</body></html>`;

const gift = `<h1>Gift</h1><form method="get" action="/gift">
  <label for="g">Gift message</label><input id="g" name="note" type="text">
  <input type="checkbox" id="w" name="wrap"><label for="w">Gift wrap</label>
  <button type="submit">Add to basket</button></form>`;
const tee = `<h1>T-shirt</h1><form method="get" action="/tee"><fieldset><legend>Size</legend>
  <input type="radio" id="ts" name="size" value="s"><label for="ts">Small</label>
  <input type="radio" id="tm" name="size" value="m" checked><label for="tm">Medium</label>
  <input type="radio" id="tl" name="size" value="l"><label for="tl">Large</label></fieldset>
  <button type="submit">Add the T-shirt</button></form>`;
const colour = `<h1>Mug</h1><form method="get" action="/mug">
  <label for="c">Colour</label><select id="c" name="colour">
  <option value="RD-01">Red</option><option value="BL-02">Deep blue</option><option value="GR-03">Green</option></select>
  <button type="submit">Add the mug</button></form>`;
const country = `<h1>Shipping</h1><form method="get" action="/ship">
  <label for="k">Country</label><select id="k" name="country" required>
  <option value="">Choose a country</option><option value="fr">France</option><option value="es">Spain</option></select>
  <button type="submit">Save the country</button></form>`;
const region = `<h1>Region</h1><form method="get" action="/region">
  <label for="rc">Country</label><select id="rc" name="country">
  <option value="">Choose</option><option value="fr">France</option><option value="es">Spain</option></select>
  <label for="rr">Region</label><select id="rr" name="region"><option value="">Choose a country first</option></select>
  <button type="submit">Save the region</button></form>`;
const regionScript = `<script>const R = {fr: ["Brittany", "Normandy"], es: ["Galicia", "Murcia"]};
document.getElementById("rc").addEventListener("change", (e) => { const r = document.getElementById("rr");
  r.innerHTML = ""; for (const n of R[e.target.value] || []) { const o = document.createElement("option"); o.value = n.toLowerCase(); o.textContent = n; r.append(o); } });</script>`;
const slot = `<h1>Delivery</h1><form method="get" action="/deliver">
  <label for="d">Delivery</label><select id="d" name="when">
  <optgroup label="Today" disabled><option value="t-am">Today morning</option></optgroup>
  <optgroup label="Tomorrow"><option value="m-am">Tomorrow morning</option><option value="m-pm">Tomorrow afternoon</option></optgroup>
  </select><button type="submit">Book delivery</button></form>`;
const outside = `<h1>Pace</h1><form id="pf" method="get" action="/pace">
  <label for="pn">Runner name</label><input id="pn" name="name" type="text">
  <button type="submit">Join the run</button></form>
  <fieldset><legend>Pace</legend>
  <input type="radio" id="p5" name="pace" value="5" form="pf"><label for="p5">5 minutes a km</label>
  <input type="radio" id="p6" name="pace" value="6" form="pf"><label for="p6">6 minutes a km</label></fieldset>`;
const toppings = `<h1>Pizza</h1><form method="get" action="/pizza">
  <label for="t">Toppings</label><select id="t" name="top" multiple>
  <option value="ham" selected>Ham</option><option value="olives">Olives</option><option value="basil" selected>Basil</option></select>
  <button type="submit">Order the pizza</button></form>`;
const consent = `<h1>Updates</h1><form method="get" action="/updates">
  <input type="checkbox" id="u" name="sms" value="yes"><label for="u">Text me updates</label>
  <button type="submit">Save my choice</button></form>`;
const consentScript = `<script>document.getElementById("u").addEventListener("change", (e) => { if (e.target.checked) setTimeout(() => { e.target.checked = false; }, 0); });</script>`;
const suggest = `<h1>Team</h1><form method="get" action="/team">
  <label for="s">Team</label><input id="s" name="team" type="text" list="teams">
  <datalist id="teams"><option value="Support"><option value="Sales"><option value="Stock"></datalist>
  <button type="submit">Join the team</button></form>`;

const swapScript = `<script>document.querySelector("button").addEventListener("click", () => { document.getElementById("ts").checked = true; });</script>`;
const mugSwapScript = `<script>document.querySelector("button").addEventListener("click", () => { document.getElementById("c").value = "GR-03"; });</script>`;

function answer(u) {
  switch (u.pathname) {
    case "/gift-wrap":
      return page("Gift", gift);
    case "/t-shirt":
      return page("T-shirt", tee);
    case "/mug-colour":
      return page("Mug", colour);
    case "/shipping":
      return page("Shipping", country);
    case "/shipping-region":
      return page("Region", region, regionScript);
    case "/delivery":
      return page("Delivery", slot);
    case "/club-run":
      return page("Pace", outside);
    case "/pizza-order":
      return page("Pizza", toppings);
    case "/text-updates":
      return page("Updates", consent, consentScript);
    case "/join-team":
      return page("Team", suggest);
    case "/t-shirt-swap":
      return page("T-shirt", tee, swapScript);
    case "/mug-swap":
      return page("Mug", colour, mugSwapScript);
    case "/gift":
    case "/tee":
    case "/mug":
    case "/ship":
    case "/region":
    case "/deliver":
    case "/pace":
    case "/pizza":
    case "/updates":
    case "/team":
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

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function tick(run, p, label, value = "checked") {
  const f = the(p, label, "fields");
  const r = await act(run, p, {
    kind: "check",
    ref: f.ref,
    label: f.label,
    value,
  });
  assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
  return r.page;
}
async function choose(run, p, label, value) {
  const f = the(p, label, "fields");
  return act(run, p, { kind: "select", ref: f.ref, label: f.label, value });
}
async function chosen(run, p, label, value) {
  const r = await choose(run, p, label, value);
  assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
  return r.page;
}
async function go(name, path) {
  const run = newRun(name);
  asked.length = 0;
  return { run, p: await open(run, path) };
}

test(
  "a gift wrap tick box with no value is sent as on, beside the message",
  { skip },
  async () => {
    let { run, p } = await go("gift", "/gift-wrap");
    p = await fill(run, p, "Gift message", "Happy day");
    p = await tick(run, p, "Gift wrap");
    sent(
      await submit(run, p, "Add to basket"),
      "/gift",
      "GET shop.test /gift?note=Happy+day&wrap=on",
    );
  },
);

test(
  "a T-shirt size picked over the page's default is the one sent",
  { skip },
  async () => {
    let { run, p } = await go("tee", "/t-shirt");
    p = await tick(run, p, "Large");
    sent(
      await submit(run, p, "Add the T-shirt"),
      "/tee",
      "GET shop.test /tee?size=l",
    );
  },
);

test(
  "a mug colour picked by its words sends the page's own code for it",
  { skip },
  async () => {
    let { run, p } = await go("mug", "/mug-colour");
    p = await chosen(run, p, "Colour", "Deep blue");
    sent(
      await submit(run, p, "Add the mug"),
      "/mug",
      "GET shop.test /mug?colour=BL-02",
    );
  },
);

test(
  "a required country list left on its placeholder is refused; once a country is chosen it goes",
  { skip },
  async () => {
    let { run, p } = await go("ship", "/shipping");
    const r = await submit(run, p, "Save the country");
    refused(r, "/ship", "a required list on its empty placeholder was sent");
    p = await chosen(run, p, "Country", "France");
    sent(
      await submit(run, p, "Save the country"),
      "/ship",
      "GET shop.test /ship?country=fr",
    );
  },
);

test(
  "a region list the page fills once a country is chosen takes a region from the new list",
  { skip },
  async () => {
    let { run, p } = await go("region", "/shipping-region");
    p = await chosen(run, p, "Country", "Spain");
    assert.deepEqual(the(p, "Region", "fields").options, ["Galicia", "Murcia"]);
    p = await chosen(run, p, "Region", "Murcia");
    sent(
      await submit(run, p, "Save the region"),
      "/region",
      "GET shop.test /region?country=es&region=murcia",
    );
  },
);

test(
  "a delivery slot in a disabled group is never chosen; one in an open group is",
  { skip },
  async () => {
    let { run, p } = await go("deliver", "/delivery");
    const r = await choose(run, p, "Delivery", "Today morning");
    assert.equal(r.ok, false, "a choice in a disabled group was taken");
    assert.equal(r.error.code, "disabled", JSON.stringify(r.error));
    p = await chosen(run, p, "Delivery", "Tomorrow afternoon");
    sent(
      await submit(run, p, "Book delivery"),
      "/deliver",
      "GET shop.test /deliver?when=m-pm",
    );
  },
);

test(
  "a pace radio outside the form, joined to it by form=, is sent with the runner's name",
  { skip },
  async () => {
    let { run, p } = await go("pace", "/club-run");
    p = await fill(run, p, "Runner name", "Ana");
    p = await tick(run, p, "6 minutes a km");
    sent(
      await submit(run, p, "Join the run"),
      "/pace",
      "GET shop.test /pace?name=Ana&pace=6",
    );
  },
);

test(
  "a topping chosen from a list that takes several replaces the page's picks, as a person's click does",
  { skip },
  async () => {
    let { run, p } = await go("pizza", "/pizza-order");
    p = await chosen(run, p, "Toppings", "Olives");
    assert.equal(the(p, "Toppings", "fields").value, "Olives");
    sent(
      await submit(run, p, "Order the pizza"),
      "/pizza",
      "GET shop.test /pizza?top=olives",
    );
  },
);

// Open (b-dp-chrome-multi-select-read): a read of a list that takes several shows only its first pick, so the order the
// page sends untouched (ham and basil) isn't all in the read. It's pinned here as it is today.
test(
  "a list that takes several, left as the page set it, sends every pick the page made",
  { skip },
  async () => {
    let { run, p } = await go("pizza2", "/pizza-order");
    sent(
      await submit(run, p, "Order the pizza"),
      "/pizza",
      "GET shop.test /pizza?top=ham&top=basil",
    );
  },
);

test(
  "a tick box the page unticks again: the step's page shows it unticked, and the form goes without it",
  { skip },
  async () => {
    let { run, p } = await go("updates", "/text-updates");
    p = await tick(run, p, "Text me updates");
    await wait(200);
    p = (await send({ op: "read", run })).page;
    assert.equal(the(p, "Text me updates", "fields").value, "");
    sent(
      await submit(run, p, "Save my choice"),
      "/updates",
      "GET shop.test /updates?",
    );
  },
);

test(
  "a mug colour the page swaps as the button is clicked is refused, and nothing is sent",
  { skip },
  async () => {
    let { run, p } = await go("mugswap", "/mug-swap");
    p = await chosen(run, p, "Colour", "Deep blue");
    const r = await submit(run, p, "Add the mug");
    assert.equal(
      r.ok,
      false,
      "a colour the page swapped at the click went out",
    );
    assert.equal(r.error.code, "form_mismatch", JSON.stringify(r.error));
    await wait(300);
    assert.deepEqual(got("/mug"), []);
  },
);

// A GET form of only radios or tick boxes shows nothing to type in or choose from as page.js counts it (`shownField`), so it
// says its site alone and its submit stays the owner's irreversible one: what it sends isn't held to the read.
test(
  "a T-shirt form of only radios says its site alone, so its submit is the owner's irreversible one",
  { skip },
  async () => {
    const { p } = await go("teeswap", "/t-shirt-swap");
    assert.deepEqual(the(p, "Add the T-shirt", "controls").form, { host: new URL(h.sites.url("shop.test")).origin });
    // Enter on a choice sends the form too, so the field says the same.
    assert.deepEqual(the(p, "Large", "fields").form, { host: new URL(h.sites.url("shop.test")).origin });
  },
);

test(
  "a team typed from the field's suggestions is sent as typed",
  { skip },
  async () => {
    let { run, p } = await go("team", "/join-team");
    p = await fill(run, p, "Team", "Sales");
    sent(
      await submit(run, p, "Join the team"),
      "/team",
      "GET shop.test /team?team=Sales",
    );
  },
);
