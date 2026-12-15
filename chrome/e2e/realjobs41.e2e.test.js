import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun, tabAt } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 41: real jobs on test pages around a form's default button as Enter finds it. A sign-up form whose Join button stays
// disabled until the terms are ticked, a search whose first button is a disabled old one, a form whose only button is a
// plain "Help" button, a search sent by an image button, a message box (a textarea), a form with Clear before Go, a form
// whose Go button is hidden, a draft form whose first button skips the checks (formnovalidate) and a form that says
// novalidate. Each answer is what Chromium 158 does on a person's own Enter there, probed first.
const page = (title, body, script = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}${script}</body></html>`;

const join = `<h1>Join the club</h1><form method="get" action="/joined">
  <label for="jn">Your name</label><input id="jn" name="name" type="text" required>
  <label for="je">Your email</label><input id="je" name="email" type="email">
  <label><input id="jt" type="checkbox" name="terms" value="yes"> I accept the terms</label>
  <button id="jb" type="submit" disabled>Join</button></form>`;
const joinScript = `<script>document.getElementById("jt").addEventListener("change", (e) => {
  document.getElementById("jb").disabled = !e.target.checked; });</script>`;
const oldSearch = `<h1>Find a part</h1><form method="get" action="/parts">
  <label for="pq">Part number</label><input id="pq" name="q" type="text">
  <button type="submit" name="v" value="old" disabled>Old search (closed)</button>
  <button type="submit" name="v" value="new">Search</button></form>`;
const help = `<h1>Track a parcel</h1><form method="get" action="/track">
  <label for="tn">Tracking number</label><input id="tn" name="n" type="text">
  <button type="button">Help</button></form>`;
const image = `<h1>Search the shop</h1><form method="get" action="/search">
  <label for="sq">Search</label><input id="sq" name="q" type="search">
  <input type="image" name="go" alt="Search" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></form>`;
const message = `<h1>Write to us</h1><form method="get" action="/message">
  <label for="mm">Your message</label><textarea id="mm" name="msg"></textarea>
  <button type="submit">Send</button></form>`;
const clear = `<h1>Gift card balance</h1><form method="get" action="/balance">
  <label for="gc">Card number</label><input id="gc" name="card" type="text">
  <button type="reset">Clear</button><button type="submit">Check</button></form>`;
const hidden = `<h1>Opening hours</h1><form method="get" action="/hours">
  <label for="hc">City</label><input id="hc" name="city" type="text">
  <label for="hd">Day</label><input id="hd" name="day" type="text">
  <button type="submit" style="display:none">Go</button></form>`;
const draft = `<h1>Your review</h1><form method="get" action="/review">
  <label for="rt">Title</label><input id="rt" name="title" type="text">
  <label for="rb">Review</label><input id="rb" name="body" type="text" required>
  <button type="submit" name="as" value="draft" formnovalidate>Save as draft</button>
  <button type="submit" name="as" value="post">Post</button></form>`;
const loose = `<h1>Quick note</h1><form method="get" action="/note" novalidate>
  <label for="nt">Note</label><input id="nt" name="note" type="text">
  <label for="nw">Who</label><input id="nw" name="who" type="text" required>
  <button type="submit">Save</button></form>`;

function answer(u) {
  switch (u.pathname) {
    case "/join":
      return page("Join the club", join, joinScript);
    case "/find-a-part":
      return page("Find a part", oldSearch);
    case "/track-a-parcel":
      return page("Track a parcel", help);
    case "/shop-search":
      return page("Search the shop", image);
    case "/write-to-us":
      return page("Write to us", message);
    case "/gift-card":
      return page("Gift card balance", clear);
    case "/opening-hours":
      return page("Opening hours", hidden);
    case "/your-review":
      return page("Your review", draft);
    case "/live-join":
      return page("Live join", liveJoin, liveScript);
    case "/live-join-get":
      return page("Live join", liveJoinGet, liveScript);
    case "/one-field":
      return page("Ask us", shrink, shrinkScript);
    case "/timed-join":
      return page("Live join", liveJoinGet, timedScript);
    case "/key-join":
      return page("Live join", liveJoinGet, keyOpenScript);
    case "/key-submit":
      return page("Live join", liveJoin, keySubmitScript);
    case "/key-submit-raw-get":
      return page("Live join", liveJoinGet, keyRawScript);
    case "/key-submit-raw-frame":
      return page("Live join", liveJoinFrame, keyRawScript);
    case "/key-submit-raw-base":
      return page("Live join", liveJoinBase, keyRawScript);
    case "/key-submit-raw":
      return page("Live join", liveJoin, keyRawScript);
    case "/gift-wrap":
      return page("Gift wrap", locked);
    case "/quick-note":
      return page("Quick note", loose);
    case "/joined":
    case "/parts":
    case "/track":
    case "/search":
    case "/message":
    case "/balance":
    case "/hours":
    case "/review":
    case "/note":
    case "/wrap":
    case "/livejoined":
    case "/ask":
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
// A typed Enter: the text typed key by key into the field, then Enter, as a person types it (realjobs8's shape).
const typed = (run, p, label, text) => {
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
};
async function typedEnter(name, path, label, text) {
  const run = newRun(name);
  asked.length = 0;
  const p = await open(run, path);
  return { p, r: await typed(run, p, label, text) };
}
const sent = (r, path, line) => {
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got(path), [line]);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function nothing(r, path, what) {
  assert.equal(r.ok, true, JSON.stringify(r.error));
  await wait(500);
  assert.deepEqual(got(path), [], what);
}

test(
  "Enter in a sign-up form whose Join button is still disabled sends nothing, and an empty required name refuses nothing",
  { skip },
  async () => {
    const run = newRun("join-closed");
    asked.length = 0;
    const p = await open(run, "/join");
    const f = the(p, "Your email", "fields");
    assert.equal(
      f.form,
      undefined,
      "a field whose Enter sends nothing (its form's default button is disabled) has a form mark",
    );
    const r = await typed(run, p, "Your email", "ana@shop.test");
    await nothing(r, "/joined", "Enter went with the Join button disabled");
  },
);

test(
  "once the terms are ticked the page opens Join, and Enter in the email sends the form",
  { skip },
  async () => {
    const run = newRun("join-open");
    asked.length = 0;
    let p = await open(run, "/join");
    p = await fill(run, p, "Your name", "Ana Lee");
    const box = the(p, "I accept the terms", "fields");
    const c = await act(run, p, {
      kind: "check",
      ref: box.ref,
      value: "checked",
    });
    assert.equal(c.ok, true, JSON.stringify(c.error));
    p = c.page;
    const r = await typed(run, p, "Your email", "ana@shop.test");
    sent(
      r,
      "/joined",
      "GET shop.test /joined?name=Ana+Lee&email=ana%40shop.test&terms=yes",
    );
  },
);

test(
  "Enter in a search whose first button is a disabled old one sends nothing: the browser's default button is the first",
  { skip },
  async () => {
    const { p, r } = await typedEnter(
      "old",
      "/find-a-part",
      "Part number",
      "A-113",
    );
    assert.equal(
      the(p, "Part number", "fields").form,
      undefined,
      "a field whose Enter sends nothing has a form mark",
    );
    await nothing(r, "/parts", "Enter went past a disabled first button");
  },
);

test(
  "Enter in a parcel form whose only button is a plain Help button sends it: a type=button isn't a submit button",
  { skip },
  async () => {
    const { r } = await typedEnter(
      "track",
      "/track-a-parcel",
      "Tracking number",
      "KX42",
    );
    sent(r, "/track", "GET shop.test /track?n=KX42");
  },
);

test(
  "Enter in a search sent by an image button is refused with nothing sent: an image submit's entries aren't said yet",
  { skip },
  async () => {
    // Chromium sends q=lamp&go.x=0&go.y=0 here. The read marks the form, but the submit hold never lets an image submitter
    // go (its click point counts and the read can't say it), so the job stops with form_mismatch and nothing leaves.
    const { r } = await typedEnter("image", "/shop-search", "Search", "lamp");
    assert.equal(r.ok, false, "an image submit went unheld");
    assert.equal(r.error.code, "form_mismatch", JSON.stringify(r.error));
    await wait(500);
    assert.deepEqual(got("/search"), []);
  },
);

test(
  "a line typed into a message box with Enter sends nothing: Enter in a textarea is a new line",
  { skip },
  async () => {
    const run = newRun("message");
    asked.length = 0;
    const p = await open(run, "/write-to-us");
    const f = the(p, "Your message", "fields");
    assert.equal(f.form, undefined, "a textarea has a form mark");
    // Enter in a textarea sends nothing, so the step says no submits and no form: it's a fill with a line break.
    const r = await act(run, p, {
      kind: "fill",
      ref: f.ref,
      label: f.label,
      value: "Hello\nSee you",
      keys: true,
    });
    assert.equal(r.ok, true, JSON.stringify(r.error));
    await wait(500);
    assert.deepEqual(got("/message"), [], "Enter in a textarea sent its form");
  },
);

test(
  "Enter in a gift card form with Clear before Check sends it by Check: a reset button is never the default",
  { skip },
  async () => {
    const { r } = await typedEnter(
      "gift",
      "/gift-card",
      "Card number",
      "6011 0000",
    );
    sent(r, "/balance", "GET shop.test /balance?card=6011+0000");
  },
);

test(
  "Enter in a two-field form whose Go button is hidden sends it: a hidden default button still sends",
  { skip },
  async () => {
    const run = newRun("hours");
    asked.length = 0;
    let p = await open(run, "/opening-hours");
    p = await fill(run, p, "City", "Lille");
    const r = await typed(run, p, "Day", "Monday");
    sent(r, "/hours", "GET shop.test /hours?city=Lille&day=Monday");
  },
);

test(
  "Enter in a review whose first button saves a draft without checks sends it, the required review empty",
  { skip },
  async () => {
    const { r } = await typedEnter(
      "draft",
      "/your-review",
      "Title",
      "Good lamp",
    );
    sent(r, "/review", "GET shop.test /review?title=Good+lamp&body=&as=draft");
  },
);

test(
  "Enter in a novalidate form sends it with the required field empty: the form says not to check",
  { skip },
  async () => {
    const { r } = await typedEnter("note", "/quick-note", "Note", "call back");
    sent(r, "/note", "GET shop.test /note?note=call+back&who=");
  },
);

const locked = `<h1>Gift wrap</h1><form method="get" action="/wrap">
  <label for="wn">Gift message</label><input id="wn" name="note" type="text">
  <fieldset disabled><legend>Wrapping (sold out)</legend><button type="submit">Wrap it</button></fieldset>
  <button type="submit">Skip wrapping</button></form>`;

test(
  "Enter in a gift wrap form whose first button is in a disabled fieldset sends nothing, as Chromium",
  { skip },
  async () => {
    const { p, r } = await typedEnter(
      "wrap",
      "/gift-wrap",
      "Gift message",
      "Happy birthday",
    );
    assert.equal(
      the(p, "Gift message", "fields").form,
      undefined,
      "a field whose Enter sends nothing has a form mark",
    );
    await nothing(r, "/wrap", "Enter went by a button in a disabled fieldset");
  },
);

// A page that opens its button, or drops a field, while the keys go in: the read saw Enter send nothing there, so the field has
// no form mark and its Enter no submit hold. Enter must not go unheld when the page turns it on during the step.
const liveJoin = `<h1>Live join</h1><form method="post" action="/livejoined">
  <label for="le">Your email</label><input id="le" name="email" type="email">
  <button id="lb" type="submit" disabled>Join</button></form>`;
const liveJoinGet = liveJoin.replace('method="post"', 'method="get"');
const liveJoinFrame =
  liveJoin.replace('method="post"', 'method="post" target="sink"') +
  '<iframe name="sink" title="sink"></iframe>';
const liveJoinBase =
  '<base target="sink">' +
  liveJoin +
  '<iframe name="sink" title="sink"></iframe>';
const liveScript = `<script>document.getElementById("le").addEventListener("input", (e) => {
  document.getElementById("lb").disabled = !e.target.value.includes("."); });</script>`;
const shrink = `<h1>Ask us</h1><form method="get" action="/ask">
  <label for="aq">Your question</label><input id="aq" name="q" type="text">
  <label id="anl" for="an">Order number</label><input id="an" name="n" type="text"></form>`;
const shrinkScript = `<script>document.getElementById("aq").addEventListener("input", () => {
  for (const id of ["an", "anl"]) { const x = document.getElementById(id); if (x) x.remove(); } });</script>`;

for (const [name, path, method] of [
  ["post", "/live-join", "POST"],
  ["get", "/live-join-get", "GET"],
]) {
  test(
    `Enter in a ${method} form whose Join opens while the email is typed is refused, and nothing is sent`,
    { skip },
    async () => {
      const { p, r } = await typedEnter(
        "live-" + name,
        path,
        "Your email",
        "ana@shop.test",
      );
      assert.equal(
        the(p, "Your email", "fields").form,
        undefined,
        "the read marked a field whose Enter sent nothing then",
      );
      assert.equal(
        r.ok,
        false,
        "an Enter the page turned on during the step went unheld",
      );
      assert.equal(r.error.code, "form_mismatch", JSON.stringify(r.error));
      await wait(500);
      assert.deepEqual(got("/livejoined"), []);
    },
  );
}

test(
  "Enter in a form whose second field the page drops as the question is typed is refused, and nothing is sent",
  { skip },
  async () => {
    const { p, r } = await typedEnter(
      "shrink",
      "/one-field",
      "Your question",
      "Where is my order",
    );
    assert.equal(the(p, "Your question", "fields").form, undefined);
    assert.equal(
      r.ok,
      false,
      "an Enter the page turned on during the step went unheld",
    );
    assert.equal(r.error.code, "form_mismatch", JSON.stringify(r.error));
    await wait(500);
    assert.deepEqual(got("/ask"), []);
  },
);

const timedScript = `<script>setTimeout(() => { document.getElementById("lb").disabled = false; }, 1500);</script>`;

test(
  "a pressed Enter on a field whose Join the page opens after the read is refused, and nothing is sent",
  { skip },
  async () => {
    const run = newRun("timed");
    asked.length = 0;
    const p = await open(run, "/timed-join");
    const f = the(p, "Your email", "fields");
    assert.equal(
      f.form,
      undefined,
      "the read marked a field whose Join was still disabled",
    );
    await wait(2000);
    const r = await act(run, p, {
      kind: "press",
      ref: f.ref,
      label: f.label,
      value: "Enter",
      submits: true,
    });
    assert.equal(
      r.ok,
      false,
      "an Enter the page turned on after the read went unheld",
    );
    assert.equal(r.error.code, "form_mismatch", JSON.stringify(r.error));
    await wait(500);
    assert.deepEqual(got("/livejoined"), []);
  },
);

// The page's own Enter listener runs inside the key the step presses, after every check made before it: one that opens Join, or
// submits the form itself, must not send what the read saw Enter send nothing from.
const keyOpenScript = `<script>document.getElementById("le").addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("lb").disabled = false; });</script>`;
const keySubmitScript = `<script>document.getElementById("le").addEventListener("keydown", (e) => {
  if (e.key === "Enter") e.target.form.requestSubmit(); });</script>`;
const keyRawScript = `<script>document.getElementById("le").addEventListener("keydown", (e) => {
  if (e.key === "Enter") e.target.form.submit(); });</script>`;

for (const [name, path, how] of [
  ["key-join", "/key-join", "opens Join"],
  ["key-submit", "/key-submit", "submits the form itself"],
]) {
  test(
    `a typed Enter on a field whose page ${how} in its own Enter key listener is refused, and nothing is sent`,
    { skip },
    async () => {
      const { p, r } = await typedEnter(
        name,
        path,
        "Your email",
        "ana@shop.test",
      );
      assert.equal(the(p, "Your email", "fields").form, undefined);
      assert.equal(
        r.ok,
        false,
        "an Enter the page's key listener turned on went unheld",
      );
      assert.equal(r.error.code, "form_mismatch", JSON.stringify(r.error));
      await wait(500);
      assert.deepEqual(got("/livejoined"), []);
    },
  );
  test(
    `a pressed Enter on a field whose page ${how} in its own Enter key listener is refused, and nothing is sent`,
    { skip },
    async () => {
      const run = newRun(name + "-press");
      asked.length = 0;
      const p = await open(run, path);
      const f = the(p, "Your email", "fields");
      assert.equal(f.form, undefined);
      const r = await act(run, p, {
        kind: "press",
        ref: f.ref,
        label: f.label,
        value: "Enter",
        submits: true,
      });
      assert.equal(
        r.ok,
        false,
        "an Enter the page's key listener turned on went unheld",
      );
      assert.equal(r.error.code, "form_mismatch", JSON.stringify(r.error));
      await wait(500);
      assert.deepEqual(got("/livejoined"), []);
    },
  );
}

// A page that sends its form with `form.submit()` in its own Enter key listener fires no submit event, and its navigation starts
// after the step has answered: it is stopped then, so nothing goes, and the step answers what went out, which is nothing.
for (const [form, path] of [
  ["POST", "/key-submit-raw"],
  ["GET", "/key-submit-raw-get"],
  ["POST into an iframe", "/key-submit-raw-frame"],
  ["POST into an iframe by <base target>", "/key-submit-raw-base"],
]) {
  for (const press of [false, true]) {
    test(
      `a ${press ? "pressed" : "typed"} Enter on a field whose page sends its ${form} form with form.submit() in its own Enter key listener sends nothing`,
      { skip },
      async () => {
        const name =
          "key-raw" + path.replace(/\W/g, "") + (press ? "-press" : "");
        let p, r;
        if (press) {
          const run = newRun(name);
          asked.length = 0;
          p = await open(run, path);
          const f = the(p, "Your email", "fields");
          r = await act(run, p, {
            kind: "press",
            ref: f.ref,
            label: f.label,
            value: "Enter",
            submits: true,
          });
        } else
          ({ p, r } = await typedEnter(
            name,
            path,
            "Your email",
            "ana@shop.test",
          ));
        assert.equal(the(p, "Your email", "fields").form, undefined);
        await wait(1500);
        // The page's own aim is set back as the step ends.
        const tab = tabAt(h, h.sites.url("shop.test", path));
        if (tab)
          assert.equal(
            await tab.evaluate(() => document.forms[0].getAttribute("target")),
            path.endsWith("-frame") ? "sink" : null,
          );
        else assert.fail("the run's tab isn't at " + path);
        assert.deepEqual(
          got("/livejoined"),
          [],
          "the page's form.submit() went out unheld",
        );
        if (r.ok)
          assert.match(
            r.page.url,
            new RegExp(path.replace(/\//g, "\\/") + "$"),
          );
      },
    );
  }
}
