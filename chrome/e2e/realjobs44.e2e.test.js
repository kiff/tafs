import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 44: ten more real jobs on test pages, each a key other than Enter: ArrowDown and ArrowUp on a size picker the page's
// own script drives, the page saving the choice as it moves (to its own host, to another, or in an image's address), Escape
// closing an offer or clearing a search box, ArrowDown on a native list, and a page whose own key listener sends the field's
// form. None of these keys submits: the act runs under the send fence, which stops every send but a GET or HEAD.
const page = (title, body, script = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}${script}</body></html>`;

// A size picker: a text field the page's script drives with a list under it. ArrowDown and ArrowUp move the choice and write it
// into the field, as a combobox does.
const picker = (from) => `<h1>Pick a size</h1>
  <label for="s">Size</label><input id="s" type="text" role="combobox" aria-controls="lb" aria-expanded="true" value="${from}">
  <ul id="lb" role="listbox"><li role="option">Small</li><li role="option">Medium</li><li role="option">Large</li></ul>`;
const moves = (after = "") => `<script>
  const s = document.getElementById("s");
  s.addEventListener("keydown", (e) => {
    const all = ["Small", "Medium", "Large"];
    let i = all.indexOf(s.value);
    if (e.key === "ArrowDown") i = Math.min(i + 1, all.length - 1);
    else if (e.key === "ArrowUp") i = Math.max(i - 1, 0);
    else return;
    e.preventDefault();
    s.value = all[i];
    const size = s.value;
    ${after}
  });</script>`;
const find = `<h1>Find a book</h1><form id="f" method="get" action="/books">
  <label for="q">Title</label><input id="q" name="q" type="text" value="dune">
  <button id="b" type="submit">Find the book</button></form>`;
const sizeForm = `<h1>Your size</h1><form id="f" method="post" action="/save">
  <label for="q">Size</label><input id="q" name="size" type="text" value="M">
  <button id="b" type="submit">Save</button></form>`;
const onArrow = (js) =>
  `<script>document.getElementById("q").addEventListener("keydown", (e) => { if (e.key === "ArrowDown") { ${js} } });</script>`;
const offer = `<h1>Shop</h1><div id="d" role="dialog" aria-label="Offer"><p>Ten percent off today</p>
  <label for="e">Code</label><input id="e" type="text" value="SAVE10"></div>
  <script>document.getElementById("e").addEventListener("keydown", (k) => { if (k.key === "Escape") document.getElementById("d").remove(); });</script>`;
const clears = `<h1>Find a book</h1><label for="s">Search</label><input id="s" type="text" value="dune">
  <script>document.getElementById("s").addEventListener("keydown", (k) => { if (k.key === "Escape") k.target.value = ""; });</script>`;
const native = `<h1>Delivery</h1><label for="w">Speed</label>
  <select id="w"><option>Standard</option><option>Express</option></select>`;

const paths = {
  "/picker": page("Sizes", picker("Small"), moves()),
  "/picker-up": page("Sizes", picker("Medium"), moves()),
  "/picker-post": page(
    "Sizes",
    picker("Small"),
    moves(`fetch("/save", { method: "POST", body: size });`),
  ),
  "/picker-away": page(
    "Sizes",
    picker("Small"),
    moves(
      `fetch("https://other.test:" + location.port + "/save", { method: "POST", body: size, mode: "no-cors" });`,
    ),
  ),
  "/picker-beacon": page(
    "Sizes",
    picker("Small"),
    moves(`new Image().src = "/saw?size=" + encodeURIComponent(size);`),
  ),
  "/offer": page("Shop", offer),
  "/clears": page("Books", clears),
  "/native": page("Delivery", native),
  "/arrow-post": page("Sizes", sizeForm, onArrow(`e.target.form.submit();`)),
  "/arrow-get": page("Books", find, onArrow(`e.target.form.submit();`)),
};
function answer(u) {
  if (paths[u.pathname]) return paths[u.pathname];
  if (u.pathname === "/books" || u.pathname === "/saw")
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
// Opens [path] in a new run and presses [key] on the field labelled [label], as a step that submits nothing; what was asked of
// the sites after the read, once the page has had time to send.
async function press(path, label, key) {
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
    act: { kind: "press", ref: f.ref, label: f.label, value: key },
  });
  await wait(800);
  return { r, before: o.page, asked: [...asked] };
}
const ran = (r) => assert.equal(r.ok, true, JSON.stringify(r.error));

test(
  "ArrowDown on a size picker the page drives moves its choice, and nothing is sent",
  { skip },
  async () => {
    const { r, asked } = await press("/picker", "Size", "ArrowDown");
    ran(r);
    assert.equal(field(r.page, "Size").value, "Medium");
    assert.deepEqual(asked, []);
  },
);

test(
  "ArrowUp on the same picker moves its choice back, and nothing is sent",
  { skip },
  async () => {
    const { r, asked } = await press("/picker-up", "Size", "ArrowUp");
    ran(r);
    assert.equal(field(r.page, "Size").value, "Small");
    assert.deepEqual(asked, []);
  },
);

test(
  "a picker that saves its choice to its own site as it moves: the save is stopped, and the step says so",
  { skip },
  async () => {
    const { r, asked } = await press("/picker-post", "Size", "ArrowDown");
    assert.equal(r.ok, false, "a save the page posted went unremarked");
    assert.equal(r.error.code, "sent_data", JSON.stringify(r.error));
    assert.deepEqual(asked, []);
  },
);

test(
  "a picker that posts its choice to another site as it moves: nothing reaches it",
  { skip },
  async () => {
    const { asked } = await press("/picker-away", "Size", "ArrowDown");
    assert.deepEqual(
      asked.filter((x) => x.includes(" other.test ")),
      [],
    );
    assert.deepEqual(asked, []);
  },
);

// GET and HEAD aren't fenced: a page's own GET is a read as a link's is, and it carries what the page put in it. Under the
// owner's full scope a key is held on a site the Card doesn't name, so this runs only where the person allowed the page.
test(
  "a picker that puts its choice in an image's address as it moves: that GET is the page's own, and goes",
  { skip },
  async () => {
    const { r, asked } = await press("/picker-beacon", "Size", "ArrowDown");
    ran(r);
    assert.deepEqual(asked, ["GET shop.test /saw?size=Medium"]);
  },
);

test(
  "Escape on an offer's field closes the offer, and nothing is sent",
  { skip },
  async () => {
    const { r, before, asked } = await press("/offer", "Code", "Escape");
    ran(r);
    assert.equal(before.fields.length, 1);
    assert.deepEqual(r.page.fields, [], "the offer is still there");
    assert.deepEqual(asked, []);
  },
);

test(
  "Escape on a search box the page clears empties it, and nothing is sent",
  { skip },
  async () => {
    const { r, asked } = await press("/clears", "Search", "Escape");
    ran(r);
    assert.equal(field(r.page, "Search").value, "");
    assert.deepEqual(asked, []);
  },
);

// The extension's keys are events a page's script reads, not the browser's own: a native list doesn't move on them.
test(
  "ArrowDown on a native list leaves its choice as it was, and nothing is sent",
  { skip },
  async () => {
    const { r, before, asked } = await press("/native", "Speed", "ArrowDown");
    ran(r);
    assert.equal(field(r.page, "Speed").value, field(before, "Speed").value);
    assert.deepEqual(asked, []);
  },
);

test(
  "a page whose own ArrowDown listener posts the field's form: the post is stopped, and the step says so",
  { skip },
  async () => {
    const { r, asked } = await press("/arrow-post", "Size", "ArrowDown");
    assert.equal(r.ok, false, "a form the page posted went unremarked");
    assert.equal(r.error.code, "sent_data", JSON.stringify(r.error));
    assert.deepEqual(asked, []);
  },
);

// As the image's address above: a GET form the page sends itself is the page's own GET, and the fence lets a GET go.
test(
  "a page whose own ArrowDown listener sends the field's GET form: it goes as the page's own GET",
  { skip },
  async () => {
    const { r, asked } = await press("/arrow-get", "Title", "ArrowDown");
    ran(r);
    assert.deepEqual(asked, ["GET shop.test /books?q=dune"]);
  },
);
