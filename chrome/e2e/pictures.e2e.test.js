// End to end: the picture kept of an act (docs/chrome.md, "Screenshots of a run's acts"), taken by the real extension in real
// Chromium, as it ships. Unit tests stand in for chrome.tabs.captureVisibleTab, so they can't see what only Chrome checks: that
// the manifest's host permissions let the extension capture a page at all (it takes `<all_urls>`; `https://*/*` isn't enough,
// and the capture then fails with nothing to show for it). This test acts on a fixture site and waits for the picture planque
// would be handed: WebP, within planque's limits, signed by the paired extension over {chrome_id, step, sha256}.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, tabAt, newRun, ref, until } from "./harness.mjs";
import { PASSWORD } from "./sites.mjs";
import { MAX_BYTES, MAX_WIDTH, MAX_HEIGHT } from "../src/shot.js";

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

/** A WebP file's size in pixels, from its first chunk (VP8, VP8L or VP8X). */
function webpSize(b) {
  const chunk = b.toString("latin1", 12, 16);
  if (chunk === "VP8X") return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (chunk === "VP8L") {
    const bits = b.readUInt32LE(21);
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
  }
  if (chunk === "VP8 ") return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  throw new Error("not a WebP chunk: " + chunk);
}

test("an act on a site is pictured: one WebP for its step, within planque's limits, signed by the extension", { skip }, async () => {
  const run = newRun("picture");
  const url = h.sites.url("shop.test", "/form");
  let r = await send({ op: "open", run, url });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const tab = await until(() => tabAt(h, url), "the form's tab");
  // The person looks at the run: its tab comes to the front of the window. A background tab is never pictured (the next test).
  await tab.bringToFront();
  const before = h.planque.uploads.length;
  const sent = await h.planque.step({ op: "act", run, read_id: r.page.read_id, act: { kind: "fill", ref: ref(r.page, "Full name"), value: "Ada Lovelace" }, shots: true });
  const uploaded = h.planque.next("upload", (u) => u.step === sent.step.id, 20_000);
  r = await h.planque.sendRaw(sent);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const got = await uploaded;
  assert.equal(got.kind, "screenshot", "kept under the screenshot route, not as a look");
  assert.equal(got.chrome_id, h.planque.chromeId);
  assert.equal(got.verified, true, "signed under tafs-chrome/screenshot/v1 over {chrome_id, step, sha256}");
  const b = Buffer.from(got.bytes);
  assert.equal(b.toString("latin1", 0, 4), "RIFF");
  assert.equal(b.toString("latin1", 8, 12), "WEBP");
  assert.ok(b.length > 0 && b.length <= MAX_BYTES, `${b.length} bytes, at most ${MAX_BYTES}`);
  const size = webpSize(b);
  assert.ok(size.width > 0 && size.width <= MAX_WIDTH && size.height > 0 && size.height <= MAX_HEIGHT, JSON.stringify(size));
  assert.ok(!b.includes(Buffer.from(PASSWORD)), "no password's text in the picture's bytes");
  assert.equal(h.planque.uploads.length - before, 1, "one picture for one act");
});

test("an act in a background tab isn't pictured, and still goes ahead", { skip }, async () => {
  const run = newRun("background");
  const url = h.sites.url("shop.test", "/form");
  let r = await send({ op: "open", run, url });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  // The newest tab at the form: the first test's run left its own.
  const tab = await until(() => h.context.pages().filter((p) => p.url() === url).at(-1), "the form's tab");
  await h.context.pages()[0].bringToFront();
  const before = h.planque.uploads.length;
  r = await send({ op: "act", run, read_id: r.page.read_id, act: { kind: "fill", ref: ref(r.page, "Full name"), value: "Grace Hopper" }, shots: true });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(await tab.inputValue("#name"), "Grace Hopper");
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(h.planque.uploads.length, before, "the window's front tab is the person's, which was never covered");
});

test("an act planque's signed step doesn't mark shots isn't pictured, and still goes ahead", { skip }, async () => {
  const run = newRun("no-shots");
  const url = h.sites.url("shop.test", "/form");
  let r = await send({ op: "open", run, url });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const tab = await until(() => h.context.pages().filter((p) => p.url() === url).at(-1), "the form's tab");
  // In front, as in the first test: only the step's mark keeps the picture from being taken.
  await tab.bringToFront();
  const before = h.planque.uploads.length;
  r = await send({ op: "act", run, read_id: r.page.read_id, act: { kind: "fill", ref: ref(r.page, "Full name"), value: "Mary Jackson" } });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(await tab.inputValue("#name"), "Mary Jackson");
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(h.planque.uploads.length, before, "no picture leaves the browser without the person's yes");
});

test("a picture mark planque didn't sign, sent beside its act, isn't pictured, and the act still goes ahead", { skip }, async () => {
  const run = newRun("mark-beside");
  const url = h.sites.url("shop.test", "/form");
  let r = await send({ op: "open", run, url });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const tab = await until(() => h.context.pages().filter((p) => p.url() === url).at(-1), "the form's tab");
  // In front, as in the first test: only where the mark sits keeps the picture from being taken.
  await tab.bringToFront();
  const before = h.planque.uploads.length;
  const sent = await h.planque.step({ op: "act", run, read_id: r.page.read_id, act: { kind: "fill", ref: ref(r.page, "Full name"), value: "Katherine Johnson" } });
  r = await h.planque.sendRaw({ ...sent, shots: true });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(await tab.inputValue("#name"), "Katherine Johnson");
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(h.planque.uploads.length, before, "a mark outside planque's signature takes no picture");
});

test("a read is never pictured", { skip }, async () => {
  const run = newRun("read-no-picture");
  const url = h.sites.url("news.test", "/article");
  const before = h.planque.uploads.length;
  const r = await send({ op: "open", run, url });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const read = await send({ op: "read", run });
  assert.equal(read.ok, true, JSON.stringify(read.error));
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(h.planque.uploads.length, before, "no picture for an open or a read");
});
