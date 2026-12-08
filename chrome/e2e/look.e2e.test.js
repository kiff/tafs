// End to end: the look (docs/chrome.md, "The look"), taken by the real extension in real Chromium. planque sends a `look`
// after a read; the extension checks the page against the look's stops (vectors/page-look.json), and only when none
// applies captures the run's tab, paints a box over each password field and each other site's frame on the image itself,
// and uploads the WebP signed under tafs-chrome/look/v1 over {chrome_id, step, sha256}. Its answer is inside the signed page:
// {look: "", sha256, url}, or {look: "<why>"} with nothing uploaded. Unit tests stand in for the capture and the canvas;
// this one checks what only Chrome does: that the capture is allowed, and that the box lands on the password in the picture.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { playwright, start, tabAt, tabIdAt, inWorker, newRun, ref, until } from "./harness.mjs";
import { PASSWORD } from "./sites.mjs";
import { MAX_BYTES } from "../src/shot.js";

const skip = !playwright;
let h;

before(async () => {
  if (!skip) h = await start({ pictures: true });
});

after(async () => {
  if (h) await h.close();
});

async function send(fields) {
  const r = await h.planque.sendStep(fields);
  assert.equal(r.verified, true, "signed by the paired extension's key");
  return r;
}

/** The colour at (x, y) of a WebP, decoded by Chromium itself. */
async function pixel(bytes, x, y) {
  const p = await h.context.newPage();
  try {
    return await p.evaluate(async ({ b64, x, y }) => {
      const img = new Image();
      img.src = "data:image/webp;base64," + b64;
      await img.decode();
      const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      const [r, gr, b] = g.getImageData(x, y, 1, 1).data;
      return { width: img.naturalWidth, rgb: [r, gr, b] };
    }, { b64: Buffer.from(bytes).toString("base64"), x, y });
  } finally {
    await p.close();
  }
}

test("a look at a page with a password field uploads one WebP with the field painted over, and answers its hash and address", { skip }, async () => {
  const run = newRun("look");
  const url = h.sites.url("shop.test", "/form");
  let r = await send({ op: "open", run, url });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const tab = await until(() => tabAt(h, url), "the form's tab");
  await tab.bringToFront();
  r = await send({ op: "read", run });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const box = await tab.locator("#pw").boundingBox();
  const cssWidth = await tab.evaluate(() => innerWidth);
  const before = h.planque.uploads.length;
  const sent = await h.planque.step({ op: "look", run });
  const uploaded = h.planque.next("upload", (u) => u.step === sent.step.id, 20_000);
  r = await h.planque.sendRaw(sent);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const got = await uploaded;
  assert.equal(got.kind, "look");
  assert.equal(got.chrome_id, h.planque.chromeId);
  assert.equal(got.verified, true, "signed under tafs-chrome/look/v1 over {chrome_id, step, sha256}");
  const b = Buffer.from(got.bytes);
  assert.equal(b.toString("latin1", 8, 12), "WEBP");
  assert.ok(b.length <= MAX_BYTES, `${b.length} bytes, at most ${MAX_BYTES}`);
  assert.ok(!b.includes(Buffer.from(PASSWORD)), "no password's text in the picture's bytes");
  // The answer, inside the signed page: the picture's hash, as planque re-hashes the bytes it was sent, and the page's address.
  assert.deepEqual(r.page, { look: "", sha256: createHash("sha256").update(b).digest("hex"), url });
  assert.equal(h.planque.uploads.length - before, 1, "one picture for one look");
  // The password field's middle, in the picture: painted black, whatever the field showed.
  const mid = await pixel(b, 0, 0).then(({ width }) => width / cssWidth).then((scale) => pixel(b, Math.round((box.x + box.width / 2) * scale), Math.round((box.y + box.height / 2) * scale)));
  assert.ok(mid.rgb.every((c) => c < 24), "the password field is covered: " + JSON.stringify(mid.rgb));
});

test("a look at a page with a card number in its text stops, says why, and uploads nothing", { skip }, async () => {
  const run = newRun("look-stop");
  const url = h.sites.url("shop.test", "/huge");
  let r = await send({ op: "open", run, url });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const tab = await until(() => h.context.pages().filter((p) => p.url() === url).at(-1), "the page's tab");
  await tab.bringToFront();
  const before = h.planque.uploads.length;
  r = await send({ op: "look", run });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(r.page, { look: "look_secret_text" });
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(h.planque.uploads.length, before, "a stop sends no picture");
});

test("a look while the run's tab is behind the person's stops, and the person's tab is never pictured", { skip }, async () => {
  const run = newRun("look-behind");
  const url = h.sites.url("shop.test", "/form");
  let r = await send({ op: "open", run, url });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  await until(() => h.context.pages().filter((p) => p.url() === url).at(-1), "the form's tab");
  await h.context.pages()[0].bringToFront();
  const before = h.planque.uploads.length;
  r = await send({ op: "look", run });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(typeof r.page.look, "string");
  assert.notEqual(r.page.look, "", "no picture of a tab that isn't in front");
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(h.planque.uploads.length, before);
});

test("a look at one field of the latest read takes it in view; a ref the read never gave is refused, and nothing is sent", { skip }, async () => {
  const run = newRun("look-ref");
  const url = h.sites.url("shop.test", "/form");
  let r = await send({ op: "open", run, url });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const tab = await until(() => h.context.pages().filter((p) => p.url() === url).at(-1), "the form's tab");
  await tab.bringToFront();
  const read = await send({ op: "read", run });
  assert.equal(read.ok, true, JSON.stringify(read.error));
  const before = h.planque.uploads.length;
  r = await send({ op: "look", run, ref: ref(read.page, "Full name") });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.page.look, "");
  assert.equal(h.planque.uploads.length - before, 1);
  r = await send({ op: "look", run, ref: "f999" });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "ref_unknown");
  r = await send({ op: "look", run, ref: "x1" });
  assert.deepEqual([r.ok, r.error.code], [false, "bad_step"]);
  await new Promise((done) => setTimeout(done, 1000));
  assert.equal(h.planque.uploads.length - before, 1, "no picture for a refused look");
});

/** Opens `path` on shop.test in a new run, brings its tab to the front and reads it: the run, the tab and the read. */
async function opened(name, path) {
  const run = newRun(name);
  const url = h.sites.url("shop.test", path);
  let r = await send({ op: "open", run, url });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const tab = await until(() => h.context.pages().filter((p) => p.url() === url).at(-1), "the page's tab");
  await tab.bringToFront();
  r = await send({ op: "read", run });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  return { run, url, tab };
}

/** A look that must stop with `why`, and upload nothing. */
async function stops(run, why) {
  const before = h.planque.uploads.length;
  const r = await send({ op: "look", run });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(r.page, { look: why });
  await new Promise((done) => setTimeout(done, 1000));
  assert.equal(h.planque.uploads.length, before, "a stop sends no picture");
}

test("a password inside a frame of the page's own origin is covered on the picture; a card field inside one stops the look", { skip }, async () => {
  const { run, url, tab } = await opened("look-frame-pw", "/look-frame-pw");
  // The field's box in the tab: the frame's box, its border, then the field's box in the frame.
  const box = await tab.evaluate(() => {
    const f = document.getElementById("f");
    const r = f.getBoundingClientRect();
    const p = f.contentDocument.getElementById("pw").getBoundingClientRect();
    return { x: r.left + f.clientLeft + p.left, y: r.top + f.clientTop + p.top, width: p.width, height: p.height, css: innerWidth };
  });
  const sent = await h.planque.step({ op: "look", run });
  const uploaded = h.planque.next("upload", (u) => u.step === sent.step.id, 20_000);
  const r = await h.planque.sendRaw(sent);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.page.look, "", "a framed password is covered, not a stop");
  assert.equal(r.page.url, url);
  const b = Buffer.from((await uploaded).bytes);
  assert.ok(!b.includes(Buffer.from(PASSWORD)));
  const scale = (await pixel(b, 0, 0)).width / box.css;
  const mid = await pixel(b, Math.round((box.x + box.width / 2) * scale), Math.round((box.y + box.height / 2) * scale));
  assert.ok(mid.rgb.every((c) => c < 24), "the framed password field is covered: " + JSON.stringify(mid.rgb));

  const card = await opened("look-frame-card", "/look-frame-card");
  await stops(card.run, "look_payment");
});

test("a secret typed into a plain text field stops the look: the field's value is read, as the page's text is", { skip }, async () => {
  const { run, tab } = await opened("look-typed", "/form");
  // A secret row of vectors/page-look.json, typed where the page shows no such text.
  const rows = JSON.parse(readFileSync(new URL("../../vectors/page-look.json", import.meta.url), "utf8")).texts;
  const secret = rows.find((x) => x.name === "A Stripe secret key");
  assert.equal(secret.expect.secret, true);
  await tab.fill("#name", secret.text);
  await stops(run, "look_secret_text");
});

test("a page past the look's text cap is never judged on part of it: look_uncovered, and nothing is sent", { skip }, async () => {
  const { run } = await opened("look-many", "/look-many");
  await stops(run, "look_uncovered");
  // The same page under the cap is pictured: it's the count that stops it, not the page.
  const few = await opened("look-few", "/look-few");
  const r = await send({ op: "look", run: few.run });
  assert.equal(r.page.look, "", JSON.stringify(r.page));
});

/** The framed password's box in the tab, measured by the page itself: the frame's box, its border and its padding, then the field. */
function framedBox(tab) {
  return tab.evaluate(() => {
    const f = document.getElementById("f");
    const r = f.getBoundingClientRect();
    const cs = getComputedStyle(f);
    const p = f.contentDocument.getElementById("pw").getBoundingClientRect();
    const x = r.left + f.clientLeft + parseFloat(cs.paddingLeft) + p.left;
    const y = r.top + f.clientTop + parseFloat(cs.paddingTop) + p.top;
    return { x, y, width: p.width, height: p.height, css: innerWidth };
  });
}

test("a password inside a padded frame is covered where it is: its middle and its far corner are black", { skip }, async () => {
  const { run, tab } = await opened("look-frame-pad", "/look-frame-pad");
  const box = await framedBox(tab);
  const sent = await h.planque.step({ op: "look", run });
  const uploaded = h.planque.next("upload", (u) => u.step === sent.step.id, 20_000);
  const r = await h.planque.sendRaw(sent);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.page.look, "", JSON.stringify(r.page));
  const b = Buffer.from((await uploaded).bytes);
  const scale = (await pixel(b, 0, 0)).width / box.css;
  // A cover off by the padding (20 px up and left) still darkens the middle, but not the far corner.
  for (const [px, py] of [[box.x + box.width / 2, box.y + box.height / 2], [box.x + box.width - 6, box.y + box.height - 6]]) {
    const at = await pixel(b, Math.round(px * scale), Math.round(py * scale));
    assert.ok(at.rgb.every((c) => c < 24), `covered at (${Math.round(px)}, ${Math.round(py)}): ${JSON.stringify(at.rgb)}`);
  }
});

test("a frame that moved after the look read the page is measured where it went: the boxes differ, so no picture would go up", { skip }, async () => {
  const { url, tab } = await opened("look-frame-scroll", "/look-frame-pad");
  const tabId = await until(() => tabIdAt(h, url), "the run's tab id");
  // In the extension's own world, as a look runs them: the facts, then the page scrolls, then the measure the capture is checked by.
  const got = await inWorker(h, (id) => chrome.scripting.executeScript({ target: { tabId: id }, func: () => {
    const facts = globalThis.TafsPage.lookFacts();
    scrollBy(0, 50);
    return { facts: facts.boxes, again: globalThis.TafsPage.lookMeasure().boxes };
  } }).then(([r]) => r.result), tabId);
  assert.equal(got.facts.length, 1, "the framed password is one box");
  assert.ok(Math.abs(got.facts[0].y - got.again[0].y - 50) < 1, "measured again, it's 50 px higher: " + JSON.stringify(got));
  await tab.evaluate(() => scrollTo(0, 0));
});
