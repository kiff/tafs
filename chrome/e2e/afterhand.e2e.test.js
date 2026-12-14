// End to end: what a run reads and pictures of a page the person filled (docs/chrome.md, "A step handed to the person", "The
// look"). After the person's Done, and until the tab leaves that page's origin and path, a read leaves every field's value out
// and a look covers every field the person could have filled. A field Chrome itself autofilled is the person's data with or
// without a hand-over: its value is never read, and every look covers it. A fresh page, once the tab has left, reads as usual.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun, ref, until, tabAt } from "./harness.mjs";

const skip = !playwright;
let h;

before(async () => {
  if (!skip) h = await start({ pictures: true, realViewport: true });
});

after(async () => {
  if (h) await h.close();
});

const TYPED_NAME = "Ana Typed-Name";
const TYPED_EMAIL = "ana.typed@shop.test";
const TYPED_NOTE = "Ring twice at the back door";

async function send(fields) {
  const r = await h.planque.sendStep(fields);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return r;
}

/** The run's tab at the contact form, in front: a look pictures only the tab in front. */
async function openContact(name) {
  const run = newRun(name);
  const url = h.sites.url("shop.test", "/contact?case=" + name);
  const opened = await send({ op: "open", run, url });
  const tab = await until(() => tabAt(h, url), "the form's tab");
  await tab.bringToFront();
  return { run, url, opened, tab };
}

/** An act's kept picture (a scroll, which touches no field): the picture planque was sent, as bytes. */
async function actPicture(run, tab) {
  // An act that moves nothing, whatever the window's size: a scroll up from the top. The boxes measured after it are where the
  // picture has them (a scroll down moves the page wherever the window is shorter than it, as on CI's display).
  await tab.evaluate(() => window.scrollTo(0, 0));
  const read = await send({ op: "read", run });
  const sent = await h.planque.step({ op: "act", run, read_id: read.page.read_id, act: { kind: "scroll", direction: "up" }, shots: true });
  const uploaded = h.planque.next("upload", (u) => u.step === sent.step.id, 20_000);
  const r = await h.planque.sendRaw(sent);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const got = await uploaded;
  assert.equal(got.kind, "screenshot");
  return Buffer.from(got.bytes);
}

/** A look: the picture planque was sent, as bytes. */
async function look(run) {
  const sent = await h.planque.step({ op: "look", run });
  const uploaded = h.planque.next("upload", (u) => u.step === sent.step.id, 20_000);
  const r = await h.planque.sendRaw(sent);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.page.look, "", "a picture, not a stop: " + JSON.stringify(r.page));
  return Buffer.from((await uploaded).bytes);
}

/** Whether the middle of `selector`'s box is painted over (black) in the picture, decoded by Chromium itself. */
async function covered(bytes, tab, selector) {
  const box = await tab.locator(selector).boundingBox();
  const cssWidth = await tab.evaluate(() => innerWidth);
  const p = await h.context.newPage();
  try {
    const rgb = await p.evaluate(async ({ b64, x, y, cssWidth }) => {
      const img = new Image();
      img.src = "data:image/webp;base64," + b64;
      await img.decode();
      const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      const scale = img.naturalWidth / cssWidth;
      return Array.from(g.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data.slice(0, 3));
    }, { b64: bytes.toString("base64"), x: box.x + box.width / 2, y: box.y + box.height / 2, cssWidth });
    if (rgb.every((v) => v < 24)) return true;
    if (rgb.every((v) => v > 230)) return false;
    throw new Error(selector + " is neither covered nor the field's white: " + JSON.stringify(rgb));
  } finally {
    await p.close();
  }
}

const valueOf = (page, label) => page.fields.find((f) => f.label === label).value;

/** Hands the form to the person, who fills it and presses Done. */
async function fillAndDone(run, opened, tab) {
  const handed = await h.planque.step({ op: "hand", run, read_id: opened.page.read_id, hand: { words: "Write your details, then press Done", ref: ref(opened.page, "Full name") } });
  assert.equal((await h.planque.sendRaw(handed)).handed, true);
  await until(async () => {
    await h.fromPanel({ type: "state" });
    const s = await h.inPanel("chrome.storage.session.get('state').then((x) => x.state)");
    const mine = s && s.runs.find((x) => x.id === run);
    return mine && mine.hand ? mine : null;
  }, "the panel's Your turn");
  await tab.fill("#name", TYPED_NAME);
  await tab.fill("#email", TYPED_EMAIL);
  await tab.fill("#note", TYPED_NOTE);
  const answer = h.planque.next("hand_result", (m) => m.hand === handed.step.id);
  assert.deepEqual(await h.fromPanel({ type: "hand_answer", run, outcome: "done" }), { ok: true });
  await answer;
  await tab.bringToFront();
}

test("after Done, a read of the page the person filled carries no field's value and none of what they typed", { skip }, async () => {
  const { run, opened, tab } = await openContact("after-done-read");
  assert.equal(valueOf(opened.page, "City"), "Lyon", "before the hand-over, the page's own values are read");
  await fillAndDone(run, opened, tab);
  const r = await send({ op: "read", run });
  for (const f of r.page.fields) assert.equal(f.value, undefined, f.label + " goes without its value");
  assert.deepEqual(r.page.fields.map((f) => f.label), ["Full name", "Email", "City"], "the taf still learns the fields are there");
  const sent = JSON.stringify(r);
  for (const typed of [TYPED_NAME, TYPED_EMAIL, TYPED_NOTE]) assert.ok(!sent.includes(typed), typed + " was read: " + sent);
  assert.ok(r.page.text.includes("Contact us"), "the page's own text still goes");
});

test("after Done, a look at the page the person filled covers every field and the editable region", { skip }, async () => {
  const { run, opened, tab } = await openContact("after-done-look");
  await fillAndDone(run, opened, tab);
  const bytes = await look(run);
  for (const sel of ["#name", "#email", "#city", "#note"]) assert.equal(await covered(bytes, tab, sel), true, sel + " is covered");
  for (const typed of [TYPED_NAME, TYPED_EMAIL]) assert.ok(!bytes.includes(Buffer.from(typed)), typed);
  // An act's kept picture, on the same page: the same covers.
  const kept = await actPicture(run, tab);
  for (const sel of ["#name", "#email", "#city", "#note"]) assert.equal(await covered(kept, tab, sel), true, sel + " is covered in the act's picture");
});

test("once the tab has left the filled page, the page it comes back to is fresh: read and pictured as usual", { skip }, async () => {
  const { run, opened, tab } = await openContact("after-done-leave");
  await fillAndDone(run, opened, tab);
  const filled = await send({ op: "read", run });
  assert.equal(valueOf(filled.page, "City"), undefined);
  // The run leaves by the page's own link, and comes back by the thank-you page's: a different path, then a fresh load.
  await send({ op: "act", run, read_id: filled.page.read_id, act: { kind: "click", ref: ref(filled.page, "Thanks page", "links") } });
  await until(() => tab.url().includes("/contact-thanks"), "the thank-you page");
  const thanks = await send({ op: "read", run });
  await send({ op: "act", run, read_id: thanks.page.read_id, act: { kind: "click", ref: ref(thanks.page, "Write again", "links") } });
  await until(() => new URL(tab.url()).pathname === "/contact", "the form again");
  await tab.waitForLoadState("load");
  await tab.bringToFront();
  const fresh = await send({ op: "read", run });
  assert.equal(valueOf(fresh.page, "City"), "Lyon", "a fresh page's own value is read again");
  const bytes = await look(run);
  assert.equal(await covered(bytes, tab, "#city"), false, "and a field isn't covered for being a field");
  assert.equal(await covered(await actPicture(run, tab), tab, "#city"), false, "nor in an act's picture");
});

test("a field Chrome autofilled is never read and always covered, with no hand-over at all", { skip }, async () => {
  const { run, tab } = await openContact("autofill");
  // Chrome's own autofill, as when the person picks one of their saved addresses (DevTools' Autofill.trigger).
  const cdp = await h.context.newCDPSession(tab);
  const { root } = await cdp.send("DOM.getDocument");
  const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#name" });
  const { node } = await cdp.send("DOM.describeNode", { nodeId });
  await cdp.send("Autofill.trigger", { fieldId: node.backendNodeId, address: { fields: [{ name: "NAME_FULL", value: "Ana Autofill" }, { name: "EMAIL_ADDRESS", value: "ana.autofill@shop.test" }] } });
  await until(() => tab.evaluate(() => document.querySelector("#email").matches(":autofill")), "Chrome's autofill");
  await cdp.detach();
  // Picking a saved address is the person's own input in the run's tab: it pauses the run, as typing does. They resume it.
  assert.equal((await h.planque.sendStep({ op: "read", run })).error.code, "paused_by_owner");
  await h.fromPanel({ type: "resume", run });
  const r = await send({ op: "read", run });
  assert.equal(valueOf(r.page, "Full name"), undefined);
  assert.equal(valueOf(r.page, "Email"), undefined);
  assert.equal(valueOf(r.page, "City"), "Lyon", "a field the page filled itself is read as usual");
  assert.ok(!JSON.stringify(r).includes("Autofill"), JSON.stringify(r.page.fields));
  const bytes = await look(run);
  assert.equal(await covered(bytes, tab, "#name"), true, "the autofilled name is covered");
  assert.equal(await covered(bytes, tab, "#email"), true, "the autofilled email is covered");
  assert.equal(await covered(bytes, tab, "#city"), false, "the page's own value isn't");
  const kept = await actPicture(run, tab);
  assert.equal(await covered(kept, tab, "#name"), true, "the autofilled name is covered in an act's picture");
  assert.equal(await covered(kept, tab, "#email"), true, "and the email");
  assert.equal(await covered(kept, tab, "#city"), false, "the page's own value isn't");
});
