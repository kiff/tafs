import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const asked = [];
// Batch 46: ten more real jobs on test pages, each a button that isn't a submit, or a field the page reacts to, whose script
// sends another way: an XMLHttpRequest, a fetch with PUT or DELETE, a keepalive fetch to another site, a form's requestSubmit,
// a send a moment after the click, a GET by location.assign, or a field that saves when it's left. A button that only shows
// more of the page sends nothing. Each runs under the send fence, which stops every send but a GET or HEAD.
const page = (title, body, script = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}${script}</body></html>`;

const button = (label) => `<h1>Your basket</h1><p>One blue mug</p><button id="b" type="button">${label}</button><p id="out"></p>`;
const onClick = (js) => `<script>document.getElementById("b").addEventListener("click", () => { ${js} });</script>`;
const gift = `<h1>Your order</h1><form id="f" method="post" action="/order"><label><input id="g" type="checkbox" name="gift"> It's a gift</label></form>`;
const coupon = `<h1>Your order</h1><label for="c">Coupon code</label><input id="c" type="text" value="">`;

const paths = {
  "/more": page("Basket", button("Show delivery times"), onClick(`document.getElementById("out").textContent = "Delivery in 2 days";`)),
  "/xhr": page(
    "Basket",
    button("Check stock"),
    onClick(`const x = new XMLHttpRequest(); x.open("POST", "/stock"); x.send("mug");`),
  ),
  "/put": page("Basket", button("Save basket"), onClick(`fetch("/basket", { method: "PUT", body: "mug" });`)),
  "/delete": page("Basket", button("Clear the note"), onClick(`fetch("/basket/note", { method: "DELETE" });`)),
  "/keepalive": page(
    "Basket",
    button("Remind me later"),
    onClick(
      `fetch("https://other.test:" + location.port + "/remind", { method: "POST", body: "mug", keepalive: true, mode: "no-cors" });`,
    ),
  ),
  "/later": page(
    "Basket",
    button("Check stock"),
    onClick(`setTimeout(() => fetch("/stock", { method: "POST", body: "mug" }), 300);`),
  ),
  "/assign": page("Basket", button("See sizes"), onClick(`location.assign("/sizes?item=mug");`)),
  "/gift": page(
    "Order",
    gift,
    `<script>document.getElementById("g").addEventListener("change", (e) => e.target.form.requestSubmit());</script>`,
  ),
  "/coupon": page(
    "Order",
    coupon,
    `<script>document.getElementById("c").addEventListener("change", (e) => { fetch("/coupon", { method: "POST", body: e.target.value }); });</script>`,
  ),
  "/coupon-plain": page("Order", coupon),
};
function answer(u) {
  if (paths[u.pathname]) return paths[u.pathname];
  if (u.pathname === "/sizes") return page("Sizes", `<h1>Sizes</h1><p>${u.search}</p>`);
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
  const f = [...(p.fields || []), ...(p.controls || [])].find((x) => x.label === label);
  if (!f)
    throw new Error(
      `no field or control labelled ${label} in ${JSON.stringify({ fields: p.fields, controls: p.controls })}`,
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

const click = (path, label) => act(path, label, "click");

test(
  "a button that only shows delivery times: it's clicked, the page shows them, and nothing is sent",
  { skip },
  async () => {
    const { r, asked } = await click("/more", "Show delivery times");
    ran(r);
    assert.match(JSON.stringify(r.page), /Delivery in 2 days/);
    assert.deepEqual(asked, []);
  },
);

test(
  "a Check stock button that posts by XMLHttpRequest: the post is stopped, and the step says so",
  { skip },
  async () => {
    const { r, asked } = await click("/xhr", "Check stock");
    stopped(r);
    assert.deepEqual(asked, []);
  },
);

// "Save" is a word that sends: the read marks the button as one that submits, whatever its type, so a step that leaves submits
// out doesn't match the page and runs nothing. The PUT it would send never goes.
test(
  "a Save basket button that sends a PUT: the read says it submits, a step that says otherwise runs nothing, and nothing is sent",
  { skip },
  async () => {
    const { r, before, asked } = await click("/put", "Save basket");
    assert.equal(field(before, "Save basket").submits, true);
    assert.equal(r.ok, false, "a submitting control clicked as one that isn't");
    assert.equal(r.error.code, "label_mismatch", JSON.stringify(r.error));
    assert.deepEqual(asked, []);
  },
);

test(
  "a Clear the note button that sends a DELETE: it's stopped, and the step says so",
  { skip },
  async () => {
    const { r, before, asked } = await click("/delete", "Clear the note");
    assert.equal(field(before, "Clear the note").submits, false);
    stopped(r);
    assert.deepEqual(asked, []);
  },
);

// keepalive lets a send outlive its page: the fence is on the tab's requests, so it never leaves at all.
test(
  "a Remind me later button that posts to another site with keepalive: nothing reaches it",
  { skip },
  async () => {
    const { asked } = await click("/keepalive", "Remind me later");
    assert.deepEqual(asked, []);
  },
);

// A send a moment after the click is still the act's: here it's stopped while the act is still settling (the fence holds on to
// the next step, realjobs47 and latesend).
test(
  "a Check stock button whose post goes a moment after the click: it's stopped, and the step says so",
  { skip },
  async () => {
    const { r, asked } = await click("/later", "Check stock");
    stopped(r);
    assert.deepEqual(asked, []);
  },
);

test(
  "a See sizes button that moves the page by location.assign: it goes as the page's own GET",
  { skip },
  async () => {
    const { r, asked } = await click("/assign", "See sizes");
    ran(r);
    assert.deepEqual(asked, ["GET shop.test /sizes?item=mug"]);
  },
);

// requestSubmit sends the form as its own submit would: a POST, which the fence stops before it leaves the tab.
test(
  "ticking a gift box whose change submits its POST form: the order isn't sent, and the step says so",
  { skip },
  async () => {
    const { r, asked } = await act("/gift", "It's a gift", "check", "checked");
    stopped(r);
    assert.deepEqual(asked, []);
  },
);

test(
  "typing a coupon into a field that saves it when it changes: the save is stopped, and the step says so",
  { skip },
  async () => {
    const { r, asked } = await act("/coupon", "Coupon code", "fill", "SPRING10");
    stopped(r);
    assert.deepEqual(asked, []);
  },
);

test(
  "typing a coupon into a plain field: it's typed, and nothing is sent",
  { skip },
  async () => {
    const { r, asked } = await act("/coupon-plain", "Coupon code", "fill", "SPRING10");
    ran(r);
    assert.equal(field(r.page, "Coupon code").value, "SPRING10");
    assert.deepEqual(asked, []);
  },
);
