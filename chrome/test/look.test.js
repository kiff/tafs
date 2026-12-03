// When a taf may see a picture of its page (look.js), against the vector planque's hosted browser reads too
// (vectors/page-look.json): every field kind, payment frame, text and page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fieldKind, paymentFrame, secretInText, lookOf } from "../src/look.js";

const V = JSON.parse(readFileSync(new URL("../../vectors/page-look.json", import.meta.url), "utf8"));

test("a field's kind, as both browsers' page reads joined", () => {
  assert.ok(V.fields.length > 0);
  for (const c of V.fields) assert.equal(fieldKind(c.attrs), c.expect.kind, c.name);
});

test("a frame that takes a payment", () => {
  for (const c of V.frames) assert.equal(paymentFrame(c.frame), c.expect.payment, c.name);
});

test("shown text that holds a secret, as planque's SecretInText reads it", () => {
  for (const c of V.texts) assert.equal(secretInText(c.text), c.expect.secret, c.name);
});

test("each page's look: the first refusal that holds, or a picture with its covers in the page's order", () => {
  assert.ok(V.pages.length > 0);
  for (const c of V.pages) {
    const got = lookOf(c.page);
    assert.equal(got.look, c.expect.look, c.name);
    assert.deepEqual(got.covers, c.expect.covers ?? [], c.name);
  }
});

test("a sensitive site is refused even when the owner allowed it, and a password is always covered", () => {
  const page = { host: "paypal.com", hidden: false, loaded: true, fields: [], frames: [], measured: true, allowed: true };
  assert.equal(lookOf(page).look, "look_sensitive");
  const pw = lookOf({ host: "shop.example", hidden: false, loaded: true, fields: [{ ref: "f1", attrs: { type: "password" } }], frames: [], measured: true });
  assert.deepEqual(pw, { look: "", covers: ["f1"] });
});
