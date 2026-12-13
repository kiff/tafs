import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// A message a page's own script puts on a field (`setCustomValidity`) is judged at a typed Enter as the browser judges it:
// on the field as it stands once the text is in and the page's listeners have run, not as it stood before the typing. A
// message set when the page opened stops the send; one the page sets as the text goes in stops it too; one it clears once
// the field is filled doesn't.
const page = (title, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const closed = `<h1>Gift</h1><form method="get" action="/wrap">
  <label for="g">Gift note</label><input id="g" name="note">
  <button type="submit">Wrap it</button></form>
  <script>document.getElementById("g").setCustomValidity("Notes are closed today");</script>`;
const noDigits = `<h1>Name tag</h1><form method="get" action="/tag">
  <label for="n">Name on the tag</label><input id="n" name="name">
  <button type="submit">Print it</button></form>
  <script>const n = document.getElementById("n");
  n.addEventListener("input", () => n.setCustomValidity(/[0-9]/.test(n.value) ? "Letters only" : ""));</script>`;
const untilFilled = `<h1>Delivery</h1><form method="get" action="/city">
  <label for="c">Delivery city</label><input id="c" name="city">
  <button type="submit">Check delivery</button></form>
  <script>const c = document.getElementById("c"); c.setCustomValidity("Type your city");
  c.addEventListener("input", () => c.setCustomValidity(c.value.trim() ? "" : "Type your city"));</script>`;

function answer(u) {
  switch (u.pathname) {
    case "/gift":
      return page("Gift", closed);
    case "/name-tag":
      return page("Name tag", noDigits);
    case "/delivery":
      return page("Delivery", untilFilled);
    case "/wrap":
    case "/tag":
    case "/city":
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
const got = (path) =>
  asked.filter((x) => x.split(" ")[2].split("?")[0] === path);

/** Types [text] into the field labelled [label] on [path], key by key, and presses Enter. */
async function typedEnter(name, path, label, text) {
  const run = newRun(name);
  asked.length = 0;
  const opened = await send({
    op: "open",
    run,
    url: h.sites.url("shop.test", path),
  });
  assert.equal(opened.ok, true, JSON.stringify(opened.error));
  const p = opened.page;
  const f = (p.fields || []).find((e) => e.label === label);
  assert.ok(f, `no field ${label} in ${JSON.stringify(p.fields)}`);
  return send({
    op: "act",
    run,
    read_id: p.read_id,
    act: {
      kind: "fill",
      ref: f.ref,
      label: f.label,
      value: text + "\n",
      keys: true,
      submits: true,
      form: f.form,
    },
  });
}
const refused = (r, path, what) => {
  assert.equal(r.ok, false, what);
  assert.equal(r.error.code, "form_invalid", JSON.stringify(r.error));
  assert.deepEqual(got(path), []);
};

test(
  "a message the page set when it opened stops a typed Enter, as the browser stops it",
  { skip },
  async () => {
    const r = await typedEnter("gift", "/gift", "Gift note", "Happy birthday");
    refused(r, "/wrap", "a typed note went past the page's own message");
  },
);

test(
  "a message the page sets as the text goes in stops a typed Enter; text it takes goes",
  { skip },
  async () => {
    let r = await typedEnter(
      "tag-digits",
      "/name-tag",
      "Name on the tag",
      "R2",
    );
    refused(r, "/tag", "a name the page marked as it was typed went");
    r = await typedEnter("tag-letters", "/name-tag", "Name on the tag", "Rae");
    assert.equal(r.ok, true, JSON.stringify(r.error));
    assert.deepEqual(got("/tag"), ["GET shop.test /tag?name=Rae"]);
  },
);

test(
  "a message the page clears once the field is filled doesn't stop a typed Enter",
  { skip },
  async () => {
    const r = await typedEnter("city", "/delivery", "Delivery city", "Lyon");
    assert.equal(r.ok, true, JSON.stringify(r.error));
    assert.deepEqual(got("/city"), ["GET shop.test /city?city=Lyon"]);
  },
);
