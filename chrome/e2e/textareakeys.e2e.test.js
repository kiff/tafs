// A message with a line break typed key by key into a textarea: the line break is text there, as the page types it, so the
// step submits nothing and runs under the send fence. A line break typed into a one-line field is still the Enter a person
// would press there, and the step must say so.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = []; // every request the shop got, as "METHOD host path?query"

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

// The page's own script listens for Enter in the textarea, as a chat box that sends on Enter does, and says so in its title.
const contact = page("Contact", `<h1>Contact us</h1><form method="get" action="/message"><label for="o">Order number</label><input id="o" name="order" type="text">
  <label for="m">Your message</label><textarea id="m" name="msg" rows="4"></textarea><button type="submit">Send message</button></form>
  <script>document.getElementById("m").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.keyCode === 13) document.title = "Enter pressed"; });</script>`);

before(async () => {
  if (skip) return;
  h = await start();
  h.sites.serve("shop.test", (req, res) => {
    const u = new URL(req.url, "https://x");
    asked.push(req.method + " shop.test " + req.url);
    const body = req.method !== "GET" ? null
      : u.pathname === "/contact" ? contact
      : u.pathname === "/message" ? page("Sent", `<h1>Message sent</h1><pre>${(u.searchParams.get("msg") || "").replace(/[<&]/g, "")}</pre>`)
      : null;
    if (!body) return res.writeHead(404, { "content-type": "text/plain" }).end("not found");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(body);
  });
});

after(async () => {
  if (h) await h.close();
});

const send = (fields) => h.planque.sendStep(fields);
const the = (p, label, kind) => {
  const x = (p[kind] || []).find((e) => e.label === label);
  if (!x) throw new Error(`no ${kind} labelled ${JSON.stringify(label)} in ${JSON.stringify(p[kind])}`);
  return x;
};
async function open(run, path) {
  const r = await send({ op: "open", run, url: h.sites.url("shop.test", path) });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r.page;
}
const act = (run, p, a) => send({ op: "act", run, read_id: p.read_id, act: a });
const got = (path) => asked.filter((x) => x.startsWith("GET shop.test " + path));

test("two lines typed key by key into a textarea go in as two lines, send nothing and press no Enter; Send sends them", { skip }, async () => {
  const run = newRun("textarea-keys");
  asked.length = 0;
  let p = await open(run, "/contact");
  const o = the(p, "Order number", "fields");
  let r = await act(run, p, { kind: "fill", ref: o.ref, label: o.label, value: "1042" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const m = the(p, "Your message", "fields");
  assert.equal(m.kind, "textarea");
  const two = "The shirt came in the wrong size.\nCould you send a large?";
  // Saying it submits is refused: the page says a textarea's line break sends nothing.
  const said = await act(run, p, { kind: "fill", ref: m.ref, label: m.label, value: two, keys: true, submits: true });
  assert.equal(said.ok, false, JSON.stringify(said).slice(0, 300));
  assert.equal(said.error.code, "label_mismatch", JSON.stringify(said.error));
  r = await act(run, p, { kind: "fill", ref: m.ref, label: m.label, value: two, keys: true });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/message"), [], "the message isn't sent by typing it");
  assert.equal(r.page.title, "Contact", "the page's own Enter listener heard no Enter");
  p = r.page;
  const go = the(p, "Send message", "controls");
  r = await act(run, p, { kind: "click", ref: go.ref, label: go.label, submits: true, form: go.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/message"), ["GET shop.test /message?order=1042&msg=The+shirt+came+in+the+wrong+size.%0D%0ACould+you+send+a+large%3F"]);
  assert.match(r.page.text, /wrong size\.\s+Could you send a large\?/);
});

test("a line break typed key by key into a one-line field is still Enter: the step must say it submits, and then it sends the form", { skip }, async () => {
  const run = newRun("input-keys");
  asked.length = 0;
  const p = await open(run, "/contact");
  const o = the(p, "Order number", "fields");
  const unsaid = await act(run, p, { kind: "fill", ref: o.ref, label: o.label, value: "1042\n", keys: true });
  assert.equal(unsaid.ok, false, JSON.stringify(unsaid).slice(0, 300));
  assert.equal(unsaid.error.code, "label_mismatch", JSON.stringify(unsaid.error));
  assert.deepEqual(got("/message"), []);
  const r = await act(run, p, { kind: "fill", ref: o.ref, label: o.label, value: "1042\n", keys: true, submits: true, form: o.form });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(got("/message"), ["GET shop.test /message?order=1042&msg="]);
});
