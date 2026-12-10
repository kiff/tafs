// The look (src/look.js, docs/chrome.md "The look"): its stops and covers are vectors/page-look.json's, the same as planque's
// hosted browser, and every row of the vector is run here: each field's kind, each frame, each text, and each page. Then the
// Looks class against a fake Chrome: what leaves this Chrome on a stop (nothing), and what a picture's answer and upload carry.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "../src/mask.js";
import { WHY, lookWhy, sameBoxes, Looks, lookKeyOf, sealLook, sealInfo } from "../src/look.js";
import { openLook } from "../e2e/planque.mjs";
import { sensitive, SENSITIVE } from "../src/sites.js";
import { LABEL, verify, newKeyPair, b64u, fromB64u, publicSPKI } from "../src/crypto.js";
import { result } from "../src/protocol.js";
import { createHash } from "node:crypto";

const V = JSON.parse(readFileSync(new URL("../../vectors/page-look.json", import.meta.url), "utf8"));
const S = JSON.parse(readFileSync(new URL("../../vectors/chrome-sensitive.json", import.meta.url), "utf8"));
const M = globalThis.TafsMask;


// planque's one-time key for a look (its chrome_look): the picture goes sealed to it, and only this test's private half opens it.
const RECIPIENT = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const LOOK_KEY = b64u(new Uint8Array(await crypto.subtle.exportKey("raw", RECIPIENT.publicKey)));

test("the stops are the vector's, in its order", () => {
  assert.deepEqual([...WHY], V.why);
  assert.equal(V.sensitive, "chrome-sensitive.json");
  assert.deepEqual(SENSITIVE.sites, S.sites, "the sensitive stop reads the shared list");
});

test("the look's lists are the vector's, entry for entry", () => {
  const L = M.LOOK_LISTS;
  for (const k of ["card_autocomplete", "card_names", "code_autocomplete", "code_names"]) assert.equal(L[k], new RegExp(V.kinds[k], "i").source, k);
  for (const k of ["card_words", "code_words"]) assert.deepEqual([...L[k]], V.kinds[k], k);
  assert.equal(L.payment_frames, new RegExp(V.payment_frames, "i").source);
});

test("every field row reads as its kind", () => {
  for (const f of V.fields) assert.equal(M.fieldKind(f.attrs), f.expect.kind, f.name);
});

test("every frame row is a payment frame or not, as the vector says", () => {
  for (const f of V.frames) assert.equal(M.paymentFrame(f.frame), f.expect.payment, f.name);
});

test("every text row holds a secret or not, as the vector says", () => {
  for (const t of V.texts) assert.equal(M.secretInText(t.text), t.expect.secret, t.name);
});

test("every page row stops where the vector stops, or is pictured with exactly its covers", () => {
  for (const c of V.pages) {
    const p = c.page;
    const page = {
      ...p,
      fields: p.fields.map((f) => ({ ref: f.ref, kind: M.fieldKind(f.attrs) })),
      frames: p.frames.map((f) => ({ ref: f.ref, same_origin: f.same_origin, payment: M.paymentFrame(f) })),
    };
    assert.deepEqual(lookWhy(page), c.expect, c.name);
  }
});

test("every sample host of the shared list is a look_sensitive stop exactly when the list marks it", () => {
  const page = (host) => ({ host, hidden: false, loaded: true, checkout: false, places_order: false, fields: [], frames: [], text_secret: false, measured: true });
  let stopped = 0;
  for (const [host, marked] of Object.entries(S.hosts)) {
    assert.equal(lookWhy(page(host)).look === "look_sensitive", marked, host);
    if (marked) stopped++;
  }
  assert.ok(stopped > 0);
  for (const site of S.sites) assert.equal(lookWhy(page("www." + site)).look, "look_sensitive", site);
});

test("two measures match within a pixel, and a box that moved, appeared or went doesn't", () => {
  const a = [{ x: 10, y: 20, w: 100, h: 30 }];
  assert.equal(sameBoxes(a, [{ x: 10.6, y: 19.5, w: 100, h: 30.9 }]), true);
  assert.equal(sameBoxes(a, [{ x: 12, y: 20, w: 100, h: 30 }]), false);
  assert.equal(sameBoxes(a, []), false);
  assert.equal(sameBoxes([], []), true);
});

test("a look's answer is signed inside its page: a stop's code, or a picture's hash and address", async () => {
  const keys = await newKeyPair();
  const spki = b64u(await publicSPKI(keys.publicKey));
  const step = { id: "op_1", nonce: "n1" };
  const stop = await result(keys.privateKey, step, "chr_1", { page: { look: "look_code" } });
  assert.deepEqual(stop.page, { look: "look_code" });
  assert.equal("look" in stop, false); // planque drops top-level fields before it checks the signature
  const { type, sig, ...body } = stop; // eslint-disable-line no-unused-vars
  assert.equal(await verify(spki, LABEL.result, body, sig), true);
  const seen = await result(keys.privateKey, step, "chr_1", { page: { look: "", sha256: "ab".repeat(32), url: "https://shop.example/p" } });
  assert.deepEqual([seen.page, seen.ok, "sha256" in seen], [{ look: "", sha256: "ab".repeat(32), url: "https://shop.example/p" }, true, false]);
  const { type: t2, sig: sig2, ...body2 } = seen; // eslint-disable-line no-unused-vars
  assert.equal(await verify(spki, LABEL.result, body2, sig2), true);
});

/** A fake Chrome and page for Looks: one tab, the page's facts, and a capture that's a tiny picture. */
function fakes({ tab = { active: true, windowId: 1, url: "https://shop.example/p" }, tabAfter, facts = {}, again, upload = 204, aimed = { ok: true } } = {}) {
  const calls = { captures: 0, posts: [], aims: [] };
  const baseFacts = { url: tab.url, loaded: true, checkout: false, places_order: false, fields: [], frames: [], text_secret: false, measured: true, boxes: [], width: 800, height: 600, ...facts };
  const chrome = {
    tabs: {
      // The tab as read before the capture, then as read again after it (`tabAfter`, when the test changes it in between).
      get: async () => (calls.captures && tabAfter !== undefined ? tabAfter : tab),
      captureVisibleTab: async () => {
        calls.captures++;
        return "data:image/png;base64,AAAA";
      },
    },
  };
  let n = 0;
  const inTab = async (_tabId, func, args) => {
    if (String(func).includes("lookAt")) {
      calls.aims.push(args);
      return aimed;
    }
    return inPage();
  };
  const inPage = async () => (n++ === 0 ? baseFacts : again !== undefined ? again : { boxes: baseFacts.boxes, width: baseFacts.width, height: baseFacts.height, url: tab.url });
  const fetch = async (url, init) => {
    if (String(url).startsWith("data:")) return { blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }) };
    calls.posts.push({ url, body: JSON.parse(init.body) });
    return { ok: upload >= 200 && upload < 300 };
  };
  const painted = [];
  const deps = {
    createImageBitmap: async () => ({ width: 1600, height: 1200, close() {} }),
    OffscreenCanvas: class {
      constructor(w, h) {
        Object.assign(this, { w, h });
      }
      getContext() {
        return { drawImage() {}, set fillStyle(v) {}, fillRect: (...r) => painted.push(r) };
      }
      async convertToBlob() {
        return new Blob([new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80])], { type: "image/webp" });
      }
    },
  };
  return { chrome, inTab, fetch, deps, calls, painted };
}

async function looks(f) {
  const keys = await newKeyPair();
  const spki = b64u(await publicSPKI(keys.publicKey));
  const l = new Looks({ chrome: f.chrome, inTab: f.inTab, keys: () => keys, pairing: () => ({ chromeId: "chr_1" }), base: "https://planque.example", fetch: f.fetch, deps: f.deps });
  return { l, spki };
}

test("a look of a plain page uploads one covered WebP under the look's label and answers its hash and address", async () => {
  const f = fakes({ facts: { fields: [{ kind: "password" }], boxes: [{ x: 10, y: 20, w: 100, h: 30 }] } });
  const { l, spki } = await looks(f);
  const out = await l.take({ tabId: 7, windowId: 1, lookKey: LOOK_KEY, stepId: "op_9" });
  assert.equal(out.look, "");
  assert.equal(out.url, "https://shop.example/p");
  assert.equal(f.calls.posts.length, 1);
  const post = f.calls.posts[0];
  assert.equal(post.url, "https://planque.example/v1/extension/steps/op_9/look");
  assert.deepEqual(Object.keys(post.body.image).sort(), ["ct", "epk", "iv"], "sealed: never the picture's own bytes");
  assert.deepEqual(Object.keys(post.body).sort(), ["chrome_id", "image", "sha256", "sig"]);
  const bytes = await openLook(RECIPIENT.privateKey, post.body.image, "chr_1", "op_9");
  assert.ok(bytes.length > 0, "opens with the step's key");
  const sha = createHash("sha256").update(bytes).digest("hex");
  assert.equal(out.sha256, sha);
  assert.equal(post.body.sha256, sha, "the plain picture's hash, which the signature covers");
  assert.equal(await verify(spki, LABEL.look, { chrome_id: "chr_1", step: "op_9", sha256: sha }, post.body.sig), true);
  assert.equal(await verify(spki, LABEL.screenshot, { chrome_id: "chr_1", step: "op_9", sha256: sha }, post.body.sig), false, "never a kept screenshot's");
  // The password's box, 2 CSS px past it, scaled to the encoded width (1280 of an 800 px viewport): painted on the image.
  assert.deepEqual(f.painted, [[12, 28, 168, 56]]);
});

test("on every stop nothing is captured and nothing leaves this Chrome", async () => {
  const cases = [
    ["look_hidden", { tab: { active: false, windowId: 1, url: "https://shop.example/p" } }],
    ["look_hidden", { tab: { active: true, windowId: 2, url: "https://shop.example/p" } }],
    ["look_sensitive", { tab: { active: true, windowId: 1, url: "https://www.paypal.com/myaccount" } }],
    ["look_uncovered", { facts: { loaded: false } }],
    ["look_payment", { facts: { checkout: true } }],
    ["look_payment", { facts: { fields: [{ kind: "card" }] } }],
    ["look_payment", { facts: { frames: [{ same_origin: false, payment: true }] } }],
    ["look_code", { facts: { fields: [{ kind: "code" }] } }],
    ["look_secret_text", { facts: { text_secret: true } }],
    ["look_uncovered", { facts: { measured: false } }],
    ["look_uncovered", { facts: { url: "https://shop.example/other" } }],
  ];
  for (const [want, opts] of cases) {
    const f = fakes(opts);
    const { l } = await looks(f);
    const out = await l.take({ tabId: 7, windowId: 1, lookKey: LOOK_KEY, stepId: "op_1" });
    assert.deepEqual(out, { look: want }, want + " " + JSON.stringify(opts));
    assert.equal(f.calls.captures, 0, want);
    assert.equal(f.calls.posts.length, 0, want);
  }
});

test("a box that moved after the capture, a page that moved, or a refused upload: no picture is named", async () => {
  const boxes = [{ x: 10, y: 20, w: 100, h: 30 }];
  for (const again of [{ boxes: [{ x: 40, y: 20, w: 100, h: 30 }], width: 800, height: 600, url: "https://shop.example/p" }, null, { boxes, width: 800, height: 600, url: "https://shop.example/q" }]) {
    const f = fakes({ facts: { fields: [{ kind: "password" }], boxes }, again });
    const { l } = await looks(f);
    assert.deepEqual(await l.take({ tabId: 7, windowId: 1, lookKey: LOOK_KEY, stepId: "op_1" }), { look: "look_uncovered" });
    assert.equal(f.calls.posts.length, 0);
  }
  const f = fakes({ upload: 404 });
  const { l } = await looks(f);
  assert.deepEqual(await l.take({ tabId: 7, windowId: 1, lookKey: LOOK_KEY, stepId: "op_1" }), { look: "look_uncovered" }, "planque took no picture: none is named");
});

test("the sensitive stop is the list's: a sensitive site is never pictured, whatever the page shows", () => {
  for (const site of S.sites) assert.equal(sensitive(site), true, site);
});

test("a look at one element brings it into view first, and one the page no longer has is refused with the act's code", async () => {
  const keys = await newKeyPair();
  const make = (f) => new Looks({ chrome: f.chrome, inTab: f.inTab, keys: () => keys, pairing: () => ({ chromeId: "chr_1" }), base: "https://planque.example", fetch: f.fetch, deps: f.deps });
  const f = fakes();
  const seen = await make(f).take({ tabId: 7, windowId: 1, lookKey: LOOK_KEY, stepId: "op_1", ref: "f12" });
  assert.deepEqual(f.calls.aims, [["f12"]]);
  assert.equal(seen.look, "");
  assert.equal(f.calls.posts.length, 1);
  const g = fakes({ aimed: { ok: false, code: "ref_unknown" } });
  assert.deepEqual(await make(g).take({ tabId: 7, windowId: 1, lookKey: LOOK_KEY, stepId: "op_2", ref: "f99" }), { error: { code: "ref_unknown" } });
  assert.equal(g.calls.captures + g.calls.posts.length, 0, "nothing taken, nothing sent");
  const h = fakes();
  await make(h).take({ tabId: 7, windowId: 1, lookKey: LOOK_KEY, stepId: "op_3" });
  assert.deepEqual(h.calls.aims, [], "no ref: the view as it is");
  // Hidden or sensitive tabs stop before anything is scrolled.
  const hid = fakes({ tab: { active: false, windowId: 1, url: "https://shop.example/p" } });
  assert.deepEqual(await make(hid).take({ tabId: 7, windowId: 1, lookKey: LOOK_KEY, stepId: "op_4", ref: "f1" }), { look: "look_hidden" });
  assert.deepEqual(hid.calls.aims, []);
});

test("a look's picture goes sealed only to a P-256 key planque sent: none, or a bad one, and nothing is captured or sent", async () => {
  const bad = [undefined, "", 7, LOOK_KEY.slice(0, 20), b64u(new Uint8Array(65)), b64u(new Uint8Array([4, ...new Uint8Array(64)])), b64u(new Uint8Array([2, ...new Uint8Array(32).fill(1)]))];
  for (const lookKey of bad) {
    assert.equal(await lookKeyOf(lookKey), null, String(lookKey));
    const f = fakes();
    const { l } = await looks(f);
    assert.deepEqual(await l.take({ tabId: 7, windowId: 1, stepId: "op_1", lookKey }), { look: "look_uncovered" }, String(lookKey));
    assert.equal(f.calls.captures + f.calls.posts.length, 0, String(lookKey));
  }
  assert.notEqual(await lookKeyOf(LOOK_KEY), null);
});

test("a look's key is the 65-byte point only: the same key compressed (33 bytes), which WebCrypto would import, is refused before any capture", async () => {
  const raw = fromB64u(LOOK_KEY);
  const compressed = new Uint8Array([2 + (raw[64] & 1), ...raw.slice(1, 33)]);
  await crypto.subtle.importKey("raw", compressed, { name: "ECDH", namedCurve: "P-256" }, false, []); // the browser alone would take it
  assert.equal(await lookKeyOf(b64u(compressed)), null);
  const f = fakes();
  const { l } = await looks(f);
  assert.deepEqual(await l.take({ tabId: 7, windowId: 1, stepId: "op_1", lookKey: b64u(compressed) }), { look: "look_uncovered" });
  assert.equal(f.calls.captures + f.calls.posts.length, 0);
});

test("a plain-http tab is never pictured: look_uncovered before any capture", async () => {
  for (const url of ["http://shop.example/p", "ftp://shop.example/p", "not an address"]) {
    const f = fakes({ tab: { active: true, windowId: 1, url } });
    const { l } = await looks(f);
    assert.deepEqual(await l.take({ tabId: 7, windowId: 1, lookKey: LOOK_KEY, stepId: "op_1" }), { look: "look_uncovered" }, url);
    assert.equal(f.calls.captures + f.calls.posts.length, 0, url);
  }
});

test("the tab is read again after the capture: moved to another address or window, sent behind, or closed, and nothing is sent", async () => {
  const tab = { active: true, windowId: 1, url: "https://shop.example/p" };
  for (const tabAfter of [{ ...tab, url: "https://shop.example/q" }, { ...tab, windowId: 2 }, { ...tab, active: false }, null]) {
    const f = fakes({ tab, tabAfter });
    const { l } = await looks(f);
    assert.deepEqual(await l.take({ tabId: 7, windowId: 1, lookKey: LOOK_KEY, stepId: "op_1" }), { look: "look_uncovered" }, JSON.stringify(tabAfter));
    assert.equal(f.calls.captures, 1, "the capture happened: it's the second read that stops it");
    assert.equal(f.calls.posts.length, 0, JSON.stringify(tabAfter));
  }
  const same = fakes({ tab, tabAfter: { ...tab } });
  assert.equal((await (await looks(same)).l.take({ tabId: 7, windowId: 1, lookKey: LOOK_KEY, stepId: "op_1" })).look, "");
});

test("a sealed picture opens only with its step's key, for its Chrome and step, untouched", async () => {
  const plain = new TextEncoder().encode("RIFF....WEBPVP8 a picture");
  const to = await lookKeyOf(LOOK_KEY);
  const sealed = await sealLook(plain, to, { chromeId: "chr_1", step: "op_1" });
  assert.deepEqual(await openLook(RECIPIENT.privateKey, sealed, "chr_1", "op_1"), plain);
  const other = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const otherEpk = (await sealLook(plain, to, { chromeId: "chr_1", step: "op_1" })).epk;
  const flip = (s) => { const b = fromB64u(s); b[0] ^= 1; return b64u(b); };
  const refused = {
    "another step's key": [other.privateKey, sealed, "chr_1", "op_1"],
    "another step": [RECIPIENT.privateKey, sealed, "chr_1", "op_2"],
    "another Chrome": [RECIPIENT.privateKey, sealed, "chr_2", "op_1"],
    "ct changed": [RECIPIENT.privateKey, { ...sealed, ct: flip(sealed.ct) }, "chr_1", "op_1"],
    "iv changed": [RECIPIENT.privateKey, { ...sealed, iv: flip(sealed.iv) }, "chr_1", "op_1"],
    "epk swapped": [RECIPIENT.privateKey, { ...sealed, epk: otherEpk }, "chr_1", "op_1"],
  };
  for (const [why, args] of Object.entries(refused)) assert.equal((await openLook(...args)).length, 0, why);
  // A fresh ephemeral key and IV each time: the same picture never seals the same way twice.
  const again = await sealLook(plain, to, { chromeId: "chr_1", step: "op_1" });
  assert.notEqual(again.epk, sealed.epk);
  assert.notEqual(again.iv, sealed.iv);
  assert.equal(fromB64u(sealed.iv).length, 12);
  assert.equal(fromB64u(sealed.ct).length, plain.length + 16);
  assert.equal(new TextDecoder().decode(sealInfo("chr_1", "op_1")), "tafs-chrome/look/v1\u0000chr_1\u0000op_1");
});

test("vectors/chrome-look-seal.json opens with its key to the picture its hash names, and not once touched", async () => {
  const v = JSON.parse(readFileSync(new URL("../../vectors/chrome-look-seal.json", import.meta.url), "utf8"));
  const priv = await crypto.subtle.importKey("pkcs8", fromB64u(v.test_only_recipient_private_key), { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const pub = await lookKeyOf(v.look_key);
  assert.notEqual(pub, null);
  const plain = await openLook(priv, v.image, v.chrome_id, v.step);
  assert.equal(createHash("sha256").update(plain).digest("hex"), v.sha256);
  assert.equal(b64u(sealInfo(v.chrome_id, v.step)), v.info);
  for (const [k, s] of Object.entries(v.image)) {
    const b = fromB64u(s); b[b.length - 1] ^= 1;
    assert.equal((await openLook(priv, { ...v.image, [k]: b64u(b) }, v.chrome_id, v.step)).length, 0, k);
  }
});

test("a field the phone filled (sealed) is covered as a password field is, whatever its kind", () => {
  const page = { host: "shop.example", hidden: false, loaded: true, checkout: false, places_order: false, frames: [], text_secret: false, measured: true };
  const fields = [{ ref: "f1", kind: "", sealed: true }, { ref: "f2", kind: "password" }, { ref: "f3", kind: "" }];
  assert.deepEqual(lookWhy({ ...page, fields }), { look: "", covers: ["f1", "f2"] });
});
