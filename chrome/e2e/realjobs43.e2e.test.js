import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 43: ten more real jobs on test pages, each a page's own script changing a held GET form at the click or at its submit
// event, after the read: the button sent elsewhere, the form sent elsewhere, the method turned to POST, a field rewritten, a
// field added, a field the page fills, the submit stopped and sent by the page's own address change, a button that sends with
// requestSubmit, a button the page disables as it sends, and a form the page leaves as read.
const page = (title, body, script = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}${script}</body></html>`;

const find = `<h1>Find a book</h1><form id="f" method="get" action="/books">
  <label for="q">Title</label><input id="q" name="q" type="text">
  <button id="b" type="submit">Find the book</button></form>`;
const on = (ev, js, target = "b") =>
  `<script>document.getElementById("${target}").addEventListener("${ev}", (e) => { ${js} });</script>`;
const viaButton = `<h1>Find a book</h1><form id="f" method="get" action="/books">
  <label for="q">Title</label><input id="q" name="q" type="text">
  <button id="b" type="button">Find the book</button></form>
  <script>document.getElementById("b").addEventListener("click", () => document.getElementById("f").requestSubmit());</script>`;
const two = `<h1>Find a book</h1><form id="f" method="get" action="/books">
  <label for="q">Title</label><input id="q" name="q" type="text">
  <label for="a">Author</label><input id="a" name="author" type="text">
  <button id="b" type="submit">Find the book</button></form>`;

const paths = {
  "/as-read": page("Books", find),
  "/button-aimed": page(
    "Books",
    find,
    on("click", `e.target.setAttribute("formaction", "/elsewhere");`),
  ),
  "/form-aimed": page(
    "Books",
    find,
    on("click", `document.getElementById("f").action = "/elsewhere";`),
  ),
  "/to-post": page(
    "Books",
    find,
    on("click", `document.getElementById("f").method = "post";`),
  ),
  "/upper": page(
    "Books",
    find,
    on(
      "submit",
      `const q = document.getElementById("q"); q.value = q.value.toUpperCase();`,
      "f",
    ),
  ),
  "/token": page(
    "Books",
    find,
    on(
      "submit",
      `const t = document.createElement("input"); t.type = "hidden"; t.name = "t"; t.value = "x1"; e.target.append(t);`,
      "f",
    ),
  ),
  "/fills": page(
    "Books",
    two,
    on("click", `document.getElementById("a").value = "Anon";`),
  ),
  "/own-go": page(
    "Books",
    find,
    on(
      "submit",
      `e.preventDefault(); location.assign("/books?q=" + encodeURIComponent(document.getElementById("q").value) + "&via=page");`,
      "f",
    ),
  ),
  "/request-submit": page("Books", viaButton),
  "/disables": page(
    "Books",
    find,
    on("click", `setTimeout(() => { e.target.disabled = true; }, 0);`),
  ),
};
function answer(u) {
  if (paths[u.pathname]) return paths[u.pathname];
  if (u.pathname === "/books" || u.pathname === "/elsewhere")
    return page("Done", `<h1>Done</h1><p>${u.search}</p>`);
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

const mismatch = async (r, why) => {
  assert.equal(r.ok, false, why);
  assert.equal(r.error.code, "form_mismatch", JSON.stringify(r.error));
  await wait(800);
  assert.deepEqual(
    asked.filter((x) => /\/(books|elsewhere)/.test(x)),
    [],
    why,
  );
};

test("as read: the title typed is the search sent", { skip }, async () => {
  const { run, p, r } = await marked(
    "asread",
    "/as-read",
    [["Title", "Dune"]],
    "Find the book",
  );
  sent(r, "/books", "GET shop.test /books?q=Dune");
});

test(
  "the page aims the button elsewhere (formaction) at the click: nothing sent, form_mismatch",
  { skip },
  async () => {
    const { r } = await marked(
      "btnaim",
      "/button-aimed",
      [["Title", "Dune"]],
      "Find the book",
    );
    await mismatch(r, "the button sent elsewhere");
  },
);

test(
  "the page aims the form elsewhere (action) at the click: nothing sent, form_mismatch",
  { skip },
  async () => {
    const { r } = await marked(
      "formaim",
      "/form-aimed",
      [["Title", "Dune"]],
      "Find the book",
    );
    await mismatch(r, "the form sent elsewhere");
  },
);

test(
  "the page turns the GET into a POST at the click: nothing sent, form_mismatch",
  { skip },
  async () => {
    const { r } = await marked(
      "topost",
      "/to-post",
      [["Title", "Dune"]],
      "Find the book",
    );
    await mismatch(r, "the method turned to POST");
  },
);

test(
  "the page rewrites the title in its submit listener: nothing sent, form_mismatch",
  { skip },
  async () => {
    const { r } = await marked(
      "upper",
      "/upper",
      [["Title", "Dune"]],
      "Find the book",
    );
    await mismatch(r, "the title rewritten");
  },
);

test(
  "the page adds a field in its submit listener: nothing sent, form_mismatch",
  { skip },
  async () => {
    const { r } = await marked(
      "token",
      "/token",
      [["Title", "Dune"]],
      "Find the book",
    );
    await mismatch(r, "a field added");
  },
);

test(
  "the page fills a field the step left empty, at the click: nothing sent, form_mismatch",
  { skip },
  async () => {
    const { r } = await marked(
      "fills",
      "/fills",
      [["Title", "Dune"]],
      "Find the book",
    );
    await mismatch(r, "a field the page filled");
  },
);

test(
  "the page stops the submit and goes to its own address instead: form_mismatch, and nothing reaches the address",
  { skip },
  async () => {
    const { r } = await marked(
      "owngo",
      "/own-go",
      [["Title", "Dune"]],
      "Find the book",
    );
    await wait(700);
    await mismatch(r, "the page's own address, not the read's");
  },
);

test(
  "a type=button the page sends with requestSubmit: the search sent as read",
  { skip },
  async () => {
    const run = newRun("reqsub");
    asked.length = 0;
    let p = await open(run, "/request-submit");
    p = await fill(run, p, "Title", "Dune");
    const b = the(p, "Find the book", "controls");
    const r = await act(run, p, {
      kind: "click",
      ref: b.ref,
      label: b.label,
      submits: true,
      form: b.form,
    });
    assert.equal(
      r.ok,
      true,
      JSON.stringify(r.error) + " form=" + JSON.stringify(b.form),
    );
    await wait(800);
    assert.deepEqual(got("/books"), ["GET shop.test /books?q=Dune"]);
  },
);

test(
  "a button the page disables as it sends: sent once, as read",
  { skip },
  async () => {
    const { r } = await marked(
      "disables",
      "/disables",
      [["Title", "Dune"]],
      "Find the book",
    );
    sent(r, "/books", "GET shop.test /books?q=Dune");
    await wait(800);
    assert.equal(got("/books").length, 1);
  },
);
