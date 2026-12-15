import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun, tabAt, until } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 40: five more real jobs on test pages, each a form with no submit button, or one whose field the browser never
// checks. A newsletter form with a name and an email and no button, a postcode lookup with one field and no button, a
// town search with a field and a "remember" tick box and no button, a delivery form whose required hidden field is empty,
// and a shop filter whose second field is outside the form by form=. As the browser decides, Enter sends a form with no
// button only when it has at most one field that blocks implicit submission (text, email, number and the like).
const page = (title, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const news = `<h1>Newsletter</h1><form method="get" action="/news">
  <label for="n">Your name</label><input id="n" name="name" type="text">
  <label for="e">Your email</label><input id="e" name="email" type="email">
  </form>`;
const postcode = `<h1>Find a store</h1><form method="get" action="/lookup">
  <label for="pc">Postcode</label><input id="pc" name="pc" type="text">
  </form>`;
const town = `<h1>Pick-up town</h1><form method="get" action="/town">
  <label for="t">Town</label><input id="t" name="town" type="search">
  <label><input type="checkbox" name="remember" value="yes" checked> Remember my town</label>
  </form>`;
const delivery = `<h1>Delivery slot</h1><form method="get" action="/slot">
  <input type="hidden" name="token" value="" required>
  <label for="s">Slot</label><input id="s" name="slot" type="text" required>
  <button type="submit">Book the slot</button></form>`;
const club = `<h1>Book club</h1><form method="get" action="/club">
  <label for="b">Your name</label><input id="b" name="name" type="text">
  <label for="k">Club code</label><input id="k" name="code" type="text" pattern="[0-9]{4}" value="ab">
  </form>`;
const visit = `<h1>Pick a day</h1><form method="get" action="/day">
  <label for="v">Visit day</label><input id="v" name="day" type="date">
  </form>`;
const notify = `<h1>Back in stock</h1><form method="get" action="/notify">
  <label for="w">Email me when it's back</label><input id="w" name="email" type="email">
  </form>`;
const filter = `<h1>Shop filter</h1><form id="f" method="get" action="/filter">
  <label for="c">Colour</label><input id="c" name="colour" type="text">
  </form>
  <label for="z">Size</label><input id="z" name="size" type="number" form="f">`;

function answer(u) {
  switch (u.pathname) {
    case "/newsletter":
      return page("Newsletter", news);
    case "/find-a-store":
      return page("Find a store", postcode);
    case "/pick-up":
      return page("Pick-up town", town);
    case "/delivery-slot":
      return page("Delivery slot", delivery);
    case "/book-club":
      return page("Book club", club);
    case "/pick-a-day":
      return page("Pick a day", visit);
    case "/back-in-stock":
      return page("Back in stock", notify);
    case "/shop-filter":
      return page("Shop filter", filter);
    case "/news":
    case "/lookup":
    case "/town":
    case "/slot":
    case "/filter":
    case "/club":
    case "/day":
    case "/notify":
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

test(
  "Enter in a newsletter form with a name, an email and no button sends nothing, as a person's Enter doesn't",
  { skip },
  async () => {
    const run = newRun("news");
    asked.length = 0;
    let p = await open(run, "/newsletter");
    p = await fill(run, p, "Your name", "Ana Lee");
    const f = the(p, "Your email", "fields");
    const r = await act(run, p, {
      kind: "fill",
      ref: f.ref,
      label: f.label,
      value: "ana@shop.test\n",
      keys: true,
      submits: true,
      form: f.form,
    });
    assert.equal(r.ok, true, JSON.stringify(r.error));
    await wait(500);
    assert.deepEqual(
      got("/news"),
      [],
      "a form with two such fields and no button went on Enter",
    );
  },
);

test(
  "Enter in a postcode lookup with one field and no button sends it",
  { skip },
  async () => {
    const r = await typedEnter(
      "postcode",
      "/find-a-store",
      "Postcode",
      "75011",
    );
    sent(r, "/lookup", "GET shop.test /lookup?pc=75011");
  },
);

test(
  "Enter in a town search with a tick box and no button sends it: a tick box doesn't block Enter",
  { skip },
  async () => {
    const r = await typedEnter("town", "/pick-up", "Town", "Lyon");
    sent(r, "/town", "GET shop.test /town?town=Lyon&remember=yes");
  },
);

test(
  "a required hidden field left empty doesn't stop the form: the browser never checks a hidden field",
  { skip },
  async () => {
    let { r } = await marked(
      "slot-empty",
      "/delivery-slot",
      [],
      "Book the slot",
    );
    refused(r, "/slot", "an empty required slot went");
    ({ r } = await marked(
      "slot",
      "/delivery-slot",
      [["Slot", "Tuesday 9-11"]],
      "Book the slot",
    ));
    sent(r, "/slot", "GET shop.test /slot?token=&slot=Tuesday+9-11");
  },
);

test(
  "Enter in a filter form whose second field joins it by form= from outside sends nothing: two fields block Enter",
  { skip },
  async () => {
    const run = newRun("filter");
    asked.length = 0;
    const p = await open(run, "/shop-filter");
    const f = the(p, "Colour", "fields");
    const r = await act(run, p, {
      kind: "fill",
      ref: f.ref,
      label: f.label,
      value: "blue\n",
      keys: true,
      submits: true,
      form: f.form,
    });
    assert.equal(r.ok, true, JSON.stringify(r.error));
    await wait(500);
    assert.deepEqual(
      got("/filter"),
      [],
      "a form with two such fields and no button went on Enter",
    );
  },
);

test(
  "Enter on the town search's tick box, with no button, sends nothing: only a field like the town's sends on Enter",
  { skip },
  async () => {
    const run = newRun("town-box");
    asked.length = 0;
    const p = await open(run, "/pick-up");
    const box = the(p, "Remember my town", "fields");
    assert.equal(
      box.form,
      undefined,
      "a tick box whose Enter sends nothing has a form mark",
    );
    const r = await act(run, p, {
      kind: "press",
      ref: box.ref,
      label: box.label,
      value: "Enter",
      submits: true,
    });
    assert.equal(r.ok, true, JSON.stringify(r.error));
    await wait(500);
    assert.deepEqual(
      got("/town"),
      [],
      "Enter on a tick box in a form with no button went",
    );
  },
);

test(
  "Enter in a book club form with two fields and no button, one failing its pattern, sends nothing and is no refusal",
  { skip },
  async () => {
    // The browser checks nothing it doesn't send: Enter here sends nothing, so the club code's bad value refuses nothing.
    const r = await typedEnter("club", "/book-club", "Your name", "Ana Lee");
    assert.equal(r.ok, true, JSON.stringify(r.error));
    await wait(500);
    assert.deepEqual(
      got("/club"),
      [],
      "a form with two such fields and no button went on Enter",
    );
  },
);

test(
  "Enter on a lone date field in a form with no button sends nothing, as Chromium's own Enter",
  { skip },
  async () => {
    const run = newRun("day");
    asked.length = 0;
    let p = await open(run, "/pick-a-day");
    p = await fill(run, p, "Visit day", "2026-12-20");
    const f = the(p, "Visit day", "fields");
    assert.equal(
      f.form,
      undefined,
      "a date field whose Enter sends nothing has a form mark",
    );
    const r = await act(run, p, {
      kind: "press",
      ref: f.ref,
      label: f.label,
      value: "Enter",
      submits: true,
    });
    assert.equal(r.ok, true, JSON.stringify(r.error));
    await wait(500);
    assert.deepEqual(
      got("/day"),
      [],
      "Enter on a lone date field in a form with no button went",
    );
  },
);

test(
  "Enter in the newsletter's name field sends nothing either: the email field beside it blocks Enter",
  { skip },
  async () => {
    const r = await typedEnter(
      "news-name",
      "/newsletter",
      "Your name",
      "Ana Lee",
    );
    assert.equal(r.ok, true, JSON.stringify(r.error));
    await wait(500);
    assert.deepEqual(
      got("/news"),
      [],
      "a form with a name, an email and no button went on Enter in the name",
    );
  },
);

test(
  "Enter in a back-in-stock form with one email field and no button sends it",
  { skip },
  async () => {
    const r = await typedEnter(
      "notify",
      "/back-in-stock",
      "Email me when it's back",
      "ana@shop.test",
    );
    sent(r, "/notify", "GET shop.test /notify?email=ana%40shop.test");
  },
);
