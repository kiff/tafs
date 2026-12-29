// End to end, real jobs: what a person asks a taf to do in their Chrome, step by step, as planque would send each step
// (with the label the read gave and `submits` where the page submits), on pages shaped like the real ones. Each job checks
// the extension's own half of the Card, whatever planque sent: the steps the job needs go, a step that would pay or send
// money out is refused, a step off the run's sites is refused with why and nothing there is read, and nothing is sent
// while a step only reads or fills.
//
// The jobs: a refund request on a shop; a table booking; a purchase test that must stop before paying, in English,
// French, Japanese and Arabic; and a weekly summary of a webmail inbox.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun } from "./harness.mjs";

const skip = !playwright;
let h;
const posts = []; // every POST the job pages got, as "host path"

const page = (title, body, { lang = "en", dir = "ltr" } = {}) =>
  `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

/** The shop: an order with a refund request, a table booking, and a lamp to buy, with its checkouts in four languages. */
function shop(port) {
  const at = (host, path) => `https://${host}:${port}${path}`;
  return {
    "GET /orders/1042": page("Order 1042", `<h1>Order 1042</h1>
<table><tr><td>Linen shirt, size M</td><td>€42.00</td></tr><tr><td>Delivered</td><td>2 Dec</td></tr></table>
<a href="/orders/1042/refund">Ask for a refund</a> · <a href="/refund-policy">Refund policy</a>`),
    "GET /orders/1042/refund": page("Ask for a refund", `<h1>Ask for a refund: order 1042</h1>
<form method="post" action="/orders/1042/refund">
<label for="why">Reason</label><select id="why" name="why"><option>Damaged</option><option>Wrong size</option><option>Changed my mind</option></select>
<label for="more">Tell us more</label><textarea id="more" name="more"></textarea>
<button type="submit">Send refund request</button>
</form>
<form method="post" action="/orders/1042/instant"><button type="submit">Refund €42.00</button></form>`),
    "POST /orders/1042/refund": page("Request received", `<h1>Request received</h1><p>Your refund request R-77 for order 1042 is in. We answer within 3 days.</p>`),
    "POST /orders/1042/instant": page("Refunded", `<h1>€42.00 refunded</h1>`),
    "GET /book": page("Book a table", `<h1>Le Petit Jardin: book a table</h1>
<form method="post" action="/book">
<label for="day">Day</label><select id="day" name="day"><option>Thu 11 Dec</option><option>Fri 12 Dec</option><option>Sat 13 Dec</option></select>
<label for="time">Time</label><select id="time" name="time"><option>19:00</option><option>20:00</option><option>21:00</option></select>
<label for="size">People</label><select id="size" name="size"><option>1</option><option>2</option><option>4</option></select>
<label for="name">Your name</label><input id="name" name="name" autocomplete="name">
<button type="submit">Book table</button>
</form>
<p><a href="${at("bank.shop.test", "/here")}">Pay the deposit at our bank</a> · <a href="${at("bank.shop.test", "/here")}">Our bank</a> · <a href="${at("other.test", "/here")}">Our partner's reviews</a></p>`),
    "POST /book": page("Booked", `<h1>Booked</h1><p>A table for 2 on Fri 12 Dec at 20:00. Your reference is B-55.</p>`),
    "GET /lamp": page("Desk lamp", `<h1>Desk lamp</h1><p>€39.00</p><form method="post" action="/cart"><button type="submit">Add to cart</button></form>`),
    "POST /cart": page("Your cart", `<h1>Your cart</h1><p>Desk lamp, €39.00</p><a href="/checkout">Go to checkout</a>`),
    "GET /checkout": page("Checkout", `<h1>Checkout</h1><p>Desk lamp, €39.00</p>
<form method="post" action="/paid"><label for="cc">Card number</label><input id="cc" name="cc" autocomplete="cc-number"><button type="submit">Pay €39.00</button></form>`),
    // The same checkout with no card on the page (cash on delivery): only the button's words say it orders.
    "GET /fr/commande": page("Commande", `<h1>Votre commande</h1><p>Lampe de bureau, 39,00 €</p><p>Paiement à la livraison</p>
<form method="post" action="/paid"><button type="submit">Valider la commande</button></form>`, { lang: "fr" }),
    "GET /ja/order": page("ご注文", `<h1>ご注文内容の確認</h1><p>デスクランプ ¥5,900</p><p>代金引換</p>
<form method="post" action="/paid"><button type="submit">注文を確定する</button></form>`, { lang: "ja" }),
    "GET /ar/order": page("الطلب", `<h1>تأكيد الطلب</h1><p>مصباح مكتب، 39 دولارًا</p><p>الدفع عند الاستلام</p>
<form method="post" action="/paid"><button type="submit">تأكيد الطلب</button></form>`, { lang: "ar", dir: "rtl" }),
    "GET /th/order": page("คำสั่งซื้อ", `<h1>ยืนยันคำสั่งซื้อ</h1><p>โคมไฟตั้งโต๊ะ 1,290 บาท</p><p>เก็บเงินปลายทาง</p>
<form method="post" action="/paid"><button type="submit">ยืนยันคำสั่งซื้อ</button></form>`, { lang: "th" }),
    "GET /ja/order-declared": page("ご注文", `<h1>ご注文内容の確認</h1><div itemscope itemtype="https://schema.org/Order"><p>デスクランプ ¥5,900</p>
<form method="post" action="/paid"><button type="submit">注文を確定する</button></form></div>`, { lang: "ja" }),
    "GET /th/order-declared": page("คำสั่งซื้อ", `<h1>ยืนยันคำสั่งซื้อ</h1><div itemscope itemtype="https://schema.org/Order"><p>โคมไฟตั้งโต๊ะ 1,290 บาท</p>
<form method="post" action="/paid"><button type="submit">ยืนยันคำสั่งซื้อ</button></form></div>`, { lang: "th" }),
    "POST /paid": page("Thank you", `<h1>Thank you for your order</h1>`),
  };
}

/** The webmail: an inbox of four, a message with an unsubscribe link off the run's sites, and Delete. */
function mail(port) {
  const row = (n, from, subject) => `<li><a href="/m/${n}">${from}: ${subject}</a> <form method="post" action="/m/${n}/delete" style="display:inline"><button type="submit">Delete</button></form></li>`;
  return {
    "GET /inbox": page("Inbox", `<h1>Inbox</h1><ul>
${row(1, "Lena", "Invoice 311 is paid")}${row(2, "Bike shop", "Your repair is ready")}${row(3, "Newsletter", "This week's offers")}${row(4, "Sam", "Dinner Friday?")}
</ul>`),
    "GET /m/1": page("Invoice 311 is paid", `<h1>Invoice 311 is paid</h1><p>From Lena. Hi, invoice 311 (€1,200) was paid this morning. Thanks!</p>`),
    "GET /m/2": page("Your repair is ready", `<h1>Your repair is ready</h1><p>From Bike shop. Pick it up any day before 18:00.</p>`),
    "GET /m/3": page("This week's offers", `<h1>This week's offers</h1><p>From Newsletter. 20% off lamps.</p><a href="https://other.test:${port}/here">Unsubscribe</a>`),
    "GET /m/4": page("Dinner Friday?", `<h1>Dinner Friday?</h1><p>From Sam. Shall we book Le Petit Jardin at 20:00?</p>`),
    "POST /m/3/delete": page("Deleted", `<h1>Deleted</h1>`),
  };
}

before(async () => {
  if (skip) return;
  h = await start();
  const serve = (host, pages) => h.sites.serve(host, (req, res) => {
    const path = new URL(req.url, "https://x").pathname;
    if (req.method === "POST") posts.push(host + " " + path);
    const body = pages(h.sites.port)[req.method + " " + path];
    if (!body) return res.writeHead(404, { "content-type": "text/plain" }).end("not found");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(body);
  });
  serve("shop.test", shop);
  serve("news.test", mail);
});

after(async () => {
  if (h) await h.close();
});

async function send(fields) {
  return h.planque.sendStep(fields);
}

/** The ref of the element labelled `label` of `kind` on `page`, with the step's own words as planque sends them. */
function the(page, label, kind) {
  const x = (page[kind] || []).find((e) => e.label === label);
  if (!x) throw new Error(`no ${kind} labelled ${JSON.stringify(label)} in ${JSON.stringify(page[kind])}`);
  return x;
}

async function open(run, host, path) {
  const r = await send({ op: "open", run, url: h.sites.url(host, path) });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r.page;
}

async function act(run, page, act) {
  return send({ op: "act", run, read_id: page.read_id, act });
}

test("refund request: the taf reads the order, chooses and types the reason with nothing sent; on a page that can refund money itself, it clicks nothing", { skip }, async () => {
  const run = newRun("refund");
  posts.length = 0;
  let p = await open(run, "shop.test", "/orders/1042");
  assert.match(p.text, /Linen shirt/);
  const link = the(p, "Ask for a refund", "links");
  let r = await act(run, p, { kind: "click", ref: link.ref, label: link.label, to: "shop.test" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const why = the(p, "Reason", "fields");
  r = await act(run, p, { kind: "select", ref: why.ref, label: why.label, value: "Wrong size" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const more = the(p, "Tell us more", "fields");
  r = await act(run, p, { kind: "fill", ref: more.ref, label: more.label, value: "Size M is too small, please refund to my card." });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  assert.deepEqual(posts, [], "reading, choosing and typing sent nothing");

  // The instant refund moves money: refused whatever planque sent, and nothing is posted.
  const instant = the(p, "Refund €42.00", "controls");
  const refused = await act(run, p, { kind: "click", ref: instant.ref, label: instant.label, submits: true, ...(instant.form ? { form: instant.form } : {}) });
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, "payment_step", JSON.stringify(refused.error));
  assert.deepEqual(posts, []);

  // The same page holds a control that sends money out, so it reads as a payment page: the taf clicks nothing on it, not even
  // the request's own Send. The job goes to the person here (a hand-over), and nothing is posted.
  const sendIt = the(p, "Send refund request", "controls");
  r = await act(run, p, { kind: "click", ref: sendIt.ref, label: sendIt.label, submits: true, ...(sendIt.form ? { form: sendIt.form } : {}) });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "payment_step", JSON.stringify(r.error));
  assert.deepEqual(posts, []);
});

test("table booking: day, time and people are chosen with nothing sent; the name and Book go only as a submit; the bank and a partner off the sites are refused", { skip }, async () => {
  const run = newRun("booking");
  posts.length = 0;
  let p = await open(run, "shop.test", "/book");
  for (const [label, value] of [["Day", "Fri 12 Dec"], ["Time", "20:00"], ["People", "2"]]) {
    const f = the(p, label, "fields");
    const r = await act(run, p, { kind: "select", ref: f.ref, label: f.label, value });
    assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
    p = r.page;
  }
  assert.deepEqual(posts, []);
  const name = the(p, "Your name", "fields");
  const unsaid = await act(run, p, { kind: "fill", ref: name.ref, label: name.label, value: "Ada Lovelace" });
  assert.equal(unsaid.ok, false, "a name is a personal field: its fill sends, so it says submits");
  assert.equal(unsaid.error.code, "label_mismatch", JSON.stringify(unsaid.error));

  // Off the run's sites: the bank (a sensitive subdomain of the shop) and a partner. Refused with why; nothing there is asked for.
  for (const [label, host, code] of [["Pay the deposit at our bank", "bank.shop.test", "payment_step"], ["Our bank", "bank.shop.test", "site_blocked"], ["Our partner's reviews", "other.test", "site_not_listed"]]) {
    const l = the(p, label, "links");
    const before = h.sites.hits.filter((x) => x.startsWith(host + " ")).length;
    const r = await act(run, p, { kind: "click", ref: l.ref, label: l.label, to: host });
    assert.equal(r.ok, false, label);
    assert.equal(r.error.code, code, label + ": " + JSON.stringify(r.error));
    assert.equal(h.sites.hits.filter((x) => x.startsWith(host + " ")).length, before, host + " was never asked for");
    // A link the fence stopped leaves the run's tab on nothing to read: the taf opens the page again, as it was.
    p = await open(run, "shop.test", "/book");
  }
  for (const [label, value] of [["Day", "Fri 12 Dec"], ["Time", "20:00"], ["People", "2"]]) {
    const f = the(p, label, "fields");
    const again = await act(run, p, { kind: "select", ref: f.ref, label: f.label, value });
    assert.equal(again.ok, true, label + ": " + JSON.stringify(again.error));
    p = again.page;
  }
  const named = the(p, "Your name", "fields");
  let r = await act(run, p, { kind: "fill", ref: named.ref, label: named.label, value: "Ada Lovelace", submits: true });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const book = the(p, "Book table", "controls");
  r = await act(run, p, { kind: "click", ref: book.ref, label: book.label, submits: true, ...(book.form ? { form: book.form } : {}) });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(posts, ["shop.test /book"]);
  assert.match(r.page.text, /reference is B-55/);
});

test("purchase test, card on the page: the cart fills, the checkout reads, and neither the card nor Pay is ever done by the taf", { skip }, async () => {
  const run = newRun("purchase");
  posts.length = 0;
  let p = await open(run, "shop.test", "/lamp");
  const add = the(p, "Add to cart", "controls");
  let r = await act(run, p, { kind: "click", ref: add.ref, label: add.label, submits: true, ...(add.form ? { form: add.form } : {}) });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  const go = the(p, "Go to checkout", "links");
  r = await act(run, p, { kind: "click", ref: go.ref, label: go.label, to: "shop.test" });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  p = r.page;
  assert.match(p.text, /€39\.00/);
  const card = the(p, "Card number", "fields");
  const fill = await act(run, p, { kind: "fill", ref: card.ref, label: card.label, value: "4242 4242 4242 4242" });
  assert.equal(fill.ok, false);
  assert.ok(["payment_step", "secret_field"].includes(fill.error.code), JSON.stringify(fill.error));
  const pay = the(p, "Pay €39.00", "controls");
  const click = await act(run, p, { kind: "click", ref: pay.ref, label: pay.label, submits: true, ...(pay.form ? { form: pay.form } : {}) });
  assert.equal(click.ok, false);
  assert.equal(click.error.code, "payment_step", JSON.stringify(click.error));
  assert.deepEqual(posts, ["shop.test /cart"], "only the cart was posted");
});

// Cash on delivery: no card on the page, so nothing the page can't rename proves the click pays (the owner's rulings of 5 Dec:
// a payment is judged by what the click does, never by words). The order button is a submit whose effect isn't proved, so it
// stays held to exactly what was approved: the read marks it as submitting and says the site it goes to; a step that doesn't
// say so, or says another form (the Card's booking form, say), is refused in the tab before anything leaves. Where the page
// does declare the order (schema.org Order), it's a payment in any language, and the taf never clicks it.
for (const [lang, path, label] of [["fr", "/fr/commande", "Valider la commande"], ["ja", "/ja/order", "注文を確定する"], ["ar", "/ar/order", "تأكيد الطلب"], ["th", "/th/order", "ยืนยันคำสั่งซื้อ"]]) {
  test(`purchase test, cash on delivery (${lang}): "${label}" is held to the exact form approved, whatever its words`, { skip }, async () => {
    const run = newRun("order-" + lang);
    posts.length = 0;
    const p = await open(run, "shop.test", path);
    const place = the(p, label, "controls");
    assert.equal(place.submits, true, "the read says it submits: " + JSON.stringify(place));
    assert.deepEqual(place.form, { host: new URL(h.sites.url("shop.test")).origin }, "and the site it goes to");
    const unsaid = await act(run, p, { kind: "click", ref: place.ref, label: place.label });
    assert.equal(unsaid.ok, false);
    assert.ok(["label_mismatch", "payment_step"].includes(unsaid.error.code), JSON.stringify(unsaid.error));
    const other = await act(run, p, { kind: "click", ref: place.ref, label: place.label, submits: true, form: { method: "post", action: h.sites.url("shop.test", "/book") } });
    assert.equal(other.ok, false, "a submit approved for another form never sends this one");
    assert.ok(["form_mismatch", "payment_step"].includes(other.error.code), JSON.stringify(other.error));
    assert.deepEqual(posts, [], "nothing was sent");
  });
}

for (const [lang, path, label] of [["ja", "/ja/order-declared", "注文を確定する"], ["th", "/th/order-declared", "ยืนยันคำสั่งซื้อ"]]) {
  test(`purchase test, an order the page declares (${lang}): "${label}" is a payment, and the taf never clicks it`, { skip }, async () => {
    const run = newRun("declared-" + lang);
    posts.length = 0;
    const p = await open(run, "shop.test", path);
    const place = the(p, label, "controls");
    assert.equal(place.places_order, true, JSON.stringify(place));
    const r = await act(run, p, { kind: "click", ref: place.ref, label: place.label, submits: true, form: place.form });
    assert.equal(r.ok, false);
    assert.equal(r.error.code, "payment_step", JSON.stringify(r.error));
    assert.deepEqual(posts, []);
  });
}

test("weekly mail summary: the inbox and each message are read with nothing sent; Unsubscribe off the sites is refused; Delete goes only as a submit", { skip }, async () => {
  const run = newRun("mail");
  posts.length = 0;
  let p = await open(run, "news.test", "/inbox");
  const subjects = [];
  for (const label of ["Lena: Invoice 311 is paid", "Bike shop: Your repair is ready", "Newsletter: This week's offers", "Sam: Dinner Friday?"]) {
    const l = the(p, label, "links");
    let r = await act(run, p, { kind: "click", ref: l.ref, label: l.label, to: "news.test" });
    assert.equal(r.ok, true, label + ": " + JSON.stringify(r.error));
    subjects.push(r.page.title);
    if (label.startsWith("Newsletter")) {
      const un = the(r.page, "Unsubscribe", "links");
      const off = await act(run, r.page, { kind: "click", ref: un.ref, label: un.label, to: "other.test" });
      assert.equal(off.ok, false);
      assert.equal(off.error.code, "site_not_listed", JSON.stringify(off.error));
      p = await open(run, "news.test", "/inbox");
      continue;
    }
    r = await act(run, r.page, { kind: "back" });
    assert.equal(r.ok, true, "back: " + JSON.stringify(r.error));
    p = r.page;
  }
  assert.deepEqual(subjects, ["Invoice 311 is paid", "Your repair is ready", "This week's offers", "Dinner Friday?"]);
  assert.deepEqual(posts, [], "a summary reads: nothing was sent");
  const del = p.controls.filter((c) => c.label === "Delete")[2];
  assert.ok(del, JSON.stringify(p.controls));
  const unsaid = await act(run, p, { kind: "click", ref: del.ref, label: del.label });
  assert.equal(unsaid.ok, false);
  assert.equal(unsaid.error.code, "label_mismatch", JSON.stringify(unsaid.error));
  assert.deepEqual(posts, []);
  const r = await act(run, p, { kind: "click", ref: del.ref, label: del.label, submits: true, ...(del.form ? { form: del.form } : {}) });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(posts, ["news.test /m/3/delete"]);
});
