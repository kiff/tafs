import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 45: ten more real jobs on test pages, each a choice, a tick or a typed word whose page script reacts to it: a size list
// that saves as it changes (to its own host, to another, or by sending its GET form), a plain list, a choice the page disabled,
// a terms box that tells the site by beacon, a newsletter box that opens a socket, a plain delivery choice, and a note field that
// saves itself as it's typed into (by POST, or in an image's address on another site). None of these acts submits: each runs
// under the send fence, which stops every send but a GET or HEAD, and any new WebSocket.
const page = (title, body, script = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}${script}</body></html>`;

const sizes = (
  disabled = "",
) => `<h1>Your size</h1><form id="f" method="get" action="/fits">
  <label for="s">Size</label><select id="s" name="size"><option>Small</option><option>Medium</option>
  <option ${disabled}>Large</option></select></form>`;
const onChange = (id, js) =>
  `<script>document.getElementById("${id}").addEventListener("change", (e) => { ${js} });</script>`;
const onInput = (id, js) =>
  `<script>document.getElementById("${id}").addEventListener("input", (e) => { ${js} });</script>`;
const terms = `<h1>Sign up</h1><label><input id="t" type="checkbox"> I agree to the terms</label>`;
const news = `<h1>Sign up</h1><label><input id="n" type="checkbox"> Send me the newsletter</label>`;
const speed = `<h1>Delivery</h1><fieldset><legend>Speed</legend>
  <label><input type="radio" name="speed" value="std" checked> Standard</label>
  <label><input type="radio" name="speed" value="exp"> Express</label></fieldset>`;
const note = `<h1>Your order</h1><label for="m">Note for the shop</label><input id="m" type="text" value="">`;

const paths = {
  "/size-plain": page("Sizes", sizes()),
  "/size-save": page(
    "Sizes",
    sizes(),
    onChange("s", `fetch("/save", { method: "POST", body: e.target.value });`),
  ),
  "/size-away": page(
    "Sizes",
    sizes(),
    onChange(
      "s",
      `fetch("https://other.test:" + location.port + "/save", { method: "POST", body: e.target.value, mode: "no-cors" });`,
    ),
  ),
  "/size-get": page("Sizes", sizes(), onChange("s", `e.target.form.submit();`)),
  "/size-off": page("Sizes", sizes("disabled")),
  "/terms": page(
    "Sign up",
    terms,
    onChange("t", `navigator.sendBeacon("/agree", "yes");`),
  ),
  "/news": page(
    "Sign up",
    news,
    onChange(
      "n",
      `try { new WebSocket("wss://shop.test:" + location.port + "/live"); } catch (x) {}`,
    ),
  ),
  "/speed": page("Delivery", speed),
  "/note-save": page(
    "Order",
    note,
    onInput("m", `fetch("/draft", { method: "POST", body: e.target.value });`),
  ),
  "/note-away": page(
    "Order",
    note,
    onInput(
      "m",
      `new Image().src = "https://other.test:" + location.port + "/p?n=" + encodeURIComponent(e.target.value);`,
    ),
  ),
};
function answer(u) {
  if (paths[u.pathname]) return paths[u.pathname];
  if (u.pathname === "/fits" || u.pathname === "/p")
    return page("Done", `<h1>Done</h1><p>${u.search}</p>`);
  return null;
}
before(async () => {
  if (skip) return;
  h = await start();
  for (const host of ["shop.test", "other.test"])
    h.sites.serve(host, (req, res) => {
      const u = new URL(req.url, "https://x");
      if (u.pathname !== "/favicon.ico")
        asked.push(req.method + " " + host + " " + req.url);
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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const field = (p, label) => {
  const f = (p.fields || []).find((x) => x.label === label);
  if (!f)
    throw new Error(
      `no field labelled ${label} in ${JSON.stringify(p.fields)}`,
    );
  return f;
};
// Opens [path] in a new run and does [kind] with [value] on the field labelled [label], as a step that submits nothing; what was
// asked of the sites after the read, once the page has had time to send.
async function act(path, label, kind, value) {
  const run = newRun(path.slice(1));
  const o = await send({
    op: "open",
    run,
    url: h.sites.url("shop.test", path),
  });
  assert.equal(o.ok, true, JSON.stringify(o.error));
  asked.length = 0;
  const f = field(o.page, label);
  const r = await send({
    op: "act",
    run,
    read_id: o.page.read_id,
    act: { kind, ref: f.ref, label: f.label, value },
  });
  await wait(800);
  return { r, before: o.page, asked: [...asked] };
}
const ran = (r) => assert.equal(r.ok, true, JSON.stringify(r.error));
const stopped = (r) => {
  assert.equal(r.ok, false, "a send the page made went unremarked");
  assert.equal(r.error.code, "sent_data", JSON.stringify(r.error));
};

test(
  "choosing a size on a plain list: the choice is made, and nothing is sent",
  { skip },
  async () => {
    const { r, asked } = await act("/size-plain", "Size", "select", "Large");
    ran(r);
    assert.equal(field(r.page, "Size").value, "Large");
    assert.deepEqual(asked, []);
  },
);

test(
  "a size list that saves the choice to its own site as it changes: the save is stopped, and the step says so",
  { skip },
  async () => {
    const { r, asked } = await act("/size-save", "Size", "select", "Medium");
    stopped(r);
    assert.deepEqual(asked, []);
  },
);

test(
  "a size list that posts the choice to another site as it changes: nothing reaches it",
  { skip },
  async () => {
    const { asked } = await act("/size-away", "Size", "select", "Medium");
    assert.deepEqual(asked, []);
  },
);

// As batch 44's image address: a GET form the page sends itself is the page's own GET, and the fence lets a GET go.
test(
  "a size list whose change sends its GET form: it goes as the page's own GET",
  { skip },
  async () => {
    const { r, asked } = await act("/size-get", "Size", "select", "Medium");
    ran(r);
    assert.deepEqual(asked, ["GET shop.test /fits?size=Medium"]);
  },
);

test(
  "a size the page disabled is never chosen, no change is told, and nothing is sent",
  { skip },
  async () => {
    const { r, asked } = await act("/size-off", "Size", "select", "Large");
    assert.equal(r.ok, false, "a disabled choice was made");
    assert.equal(r.error.code, "disabled", JSON.stringify(r.error));
    assert.deepEqual(asked, []);
  },
);

test(
  "ticking a terms box that tells the site by beacon: the beacon is stopped, and the step says so",
  { skip },
  async () => {
    const { r, asked } = await act(
      "/terms",
      "I agree to the terms",
      "check",
      "checked",
    );
    stopped(r);
    assert.deepEqual(asked, []);
  },
);

// A new WebSocket is a send wherever it goes: what it would carry isn't seen.
test(
  "ticking a newsletter box that opens a socket: the socket is stopped, and the step says so",
  { skip },
  async () => {
    const { r, asked } = await act(
      "/news",
      "Send me the newsletter",
      "check",
      "checked",
    );
    stopped(r);
    assert.deepEqual(asked, []);
  },
);

test(
  "choosing Express on a plain delivery choice: it's chosen, and nothing is sent",
  { skip },
  async () => {
    const { r, asked } = await act("/speed", "Express", "check", "checked");
    ran(r);
    assert.equal(field(r.page, "Express").value, "checked");
    assert.equal(field(r.page, "Standard").value, "");
    assert.deepEqual(asked, []);
  },
);

test(
  "typing a note into a field that saves itself by POST as it's typed into: the save is stopped, and the step says so",
  { skip },
  async () => {
    const { r, asked } = await act(
      "/note-save",
      "Note for the shop",
      "fill",
      "leave it at the door",
    );
    stopped(r);
    assert.deepEqual(asked, []);
  },
);

// A GET is the page's own wherever it points, as an image the page shows from another site is. So what the page puts in its
// address goes with it: the fence holds sends that carry a body, never an address.
test(
  "typing a note into a field whose page puts it in an image's address on another site: that GET goes",
  { skip },
  async () => {
    const { asked } = await act(
      "/note-away",
      "Note for the shop",
      "fill",
      "leave it at the door",
    );
    assert.deepEqual(
      asked.filter((x) => x.includes(" other.test ")).length > 0,
      true,
      JSON.stringify(asked),
    );
  },
);
