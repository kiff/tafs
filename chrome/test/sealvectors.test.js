// vectors/chrome-seal.json and chrome-release.json's v2 (docs/chrome.md, "Release v2 and the seal"): the generator still
// writes exactly these files, every seal opens to its value with the extension's test key, and every must-fail case
// doesn't. The generator checks itself against RFC 9180 A.3.1 before anything; the last test shows a changed byte there
// is caught.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createPublicKey, verify } from "node:crypto";
import { signingBytes } from "../src/crypto.js";

const gen = await import("../../scripts/chrome_seal_vectors.mjs");
const v = JSON.parse(readFileSync(new URL("../../vectors/chrome-seal.json", import.meta.url), "utf8"));
const r = JSON.parse(readFileSync(new URL("../../vectors/chrome-release.json", import.meta.url), "utf8"));
const fromB64u = (s) => Uint8Array.from(Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64"));
const info = new TextEncoder().encode(v.suite.info);
const extension = gen.keyPair(gen.hex(v.extension_key.sk));
const opens = (seal, aad) => { try { return gen.open(extension, info, aad, seal); } catch { return null; } };

test("the generator writes exactly the vectors in the repository", () => {
  const script = fileURLToPath(new URL("../../scripts/chrome_seal_vectors.mjs", import.meta.url));
  const run = spawnSync(process.execPath, [script, "--check"], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
});

test("each seal opens to its field's value, in a 256-byte bucket, bound to release v2's signed bytes", () => {
  assert.equal(v.release_v2_signed_bytes, r.v2.signed_bytes);
  assert.equal(v.extension_key.seal_pub, Buffer.from(extension.pk).toString("base64url"));
  assert.deepEqual(v.seals.map((s) => [s.field_ref, s.part]), r.v2.body.fields.map((f) => [f.field_ref, f.part]));
  for (const [i, s] of v.seals.entries()) {
    assert.equal(s.index, i);
    const seal = fromB64u(s.seal);
    assert.equal(seal.length, 65 + 256 + 16, "a seal's length never shows the value's");
    const aad = gen.aadOf(fromB64u(r.v2.signed_bytes), v.saved_origin, s.field_ref, s.part, i);
    assert.equal(Buffer.from(aad).toString("base64url"), s.aad);
    const pt = opens(seal, aad);
    assert.ok(pt, s.part);
    assert.equal(gen.unpad(pt), s.value);
  }
  const encs = v.seals.map((s) => Buffer.from(fromB64u(s.seal).slice(0, 65)).toString("hex"));
  assert.equal(new Set(encs).size, encs.length, "each seal has its own ephemeral key");
});

test("a seal made for another release, origin, field, part, place or label, or with any byte changed, doesn't open in the honest context", () => {
  assert.equal(v.must_fail_to_open.length, 10);
  for (const c of v.must_fail_to_open) {
    assert.equal(c.aad, v.seals[0].aad, "every case is opened in the honest context, as a real opener builds it: " + c.name);
    assert.equal(opens(fromB64u(c.seal), fromB64u(c.aad)), null, c.name);
    // A context case opens in the context it was made for, so it fails only because that context differs.
    if (c.made_with_aad) assert.ok(opens(fromB64u(c.seal), fromB64u(c.made_with_aad)), "opens where it was made: " + c.name);
  }
  assert.equal(v.must_fail_to_open.filter((c) => c.made_with_aad).length, 6);
});

test("the vectors' case lists are exactly these, so a dropped case fails", () => {
  assert.deepEqual(v.must_fail_to_open.map((c) => c.name), [
    "the two seals swapped: the password's seal opened as the username's",
    "a seal made for another release (its nonce changed)",
    "a seal made for another saved origin, opened on the release's own origin",
    "a seal made for the other part (password), opened as username",
    "a seal made for another field (f2), opened for f1",
    "a seal made for another place (index 1), opened at index 0",
    "a seal made under release v1's label over the same body",
    "one byte changed in enc",
    "one byte changed in the ciphertext",
    "one byte changed in the tag",
  ]);
  assert.deepEqual(v.must_fail_to_unpad.map((c) => c.name), ["a value length of 255, over 254", "a non-zero byte in the padding", "a value that isn't valid UTF-8"]);
  assert.deepEqual(v.extension_key.must_not_seal.map((c) => c.name), ["the signature over another chrome_id"]);
  assert.equal(r.v2.must_refuse.cases.length, 13);
});

test("the extension's encryption key verifies under its pinned signing key, and the must-not-seal case doesn't", () => {
  const k = v.extension_key;
  const spki = createPublicKey({ key: Buffer.from(fromB64u(k.signing_key_spki)), format: "der", type: "spki" });
  const ok = (body, sig) => verify("sha256", signingBytes(k.label, body), { key: spki, dsaEncoding: "ieee-p1363" }, Buffer.from(fromB64u(sig)));
  assert.equal(Buffer.from(signingBytes(k.label, k.signed_body)).toString("base64url"), k.signed_bytes);
  assert.equal(k.signed_body.seal_pub, k.seal_pub);
  assert.ok(ok(k.signed_body, k.sig));
  for (const c of k.must_not_seal) assert.equal(ok(c.signed_body, c.sig), false, c.name);
});

test("an allow's shape is checked before anything is read: the honest one passes, each must-refuse case doesn't", () => {
  gen.checkAllowShape(r.v2.must_refuse.honest_allow);
  for (const c of r.v2.must_refuse.cases) assert.throws(() => gen.checkAllowShape(c.allow), /seal_invalid/, c.name);
  // Planted: a check that only counts seals against fields takes most of the cases, so each rule is needed.
  const countOnly = (a) => { if (a.seals?.length !== a.fields?.length) throw new Error("seal_invalid"); };
  const took = r.v2.must_refuse.cases.filter((c) => { try { countOnly(c.allow); return true; } catch { return false; } });
  assert.ok(took.length >= 8, "a count-only check takes " + took.length);
});

test("a seal that opens but doesn't unpad strictly is refused", () => {
  assert.equal(v.must_fail_to_unpad.length, 3);
  // Planted: an unpad that only reads the length, as a lax client would, takes the padding and UTF-8 cases.
  const lax = (pt) => new TextDecoder().decode(pt.slice(2, 2 + Math.min((pt[0] << 8) | pt[1], 254)));
  let laxTook = 0;
  for (const c of v.must_fail_to_unpad) {
    const pt = opens(fromB64u(c.seal), fromB64u(c.aad));
    assert.ok(pt, "opens: " + c.name);
    assert.throws(() => gen.unpad(pt), /seal_invalid/, c.name);
    try { lax(pt); laxTook++; } catch { /* refused */ }
  }
  assert.equal(laxTook, 3, "the lax unpad takes all three, so the strict rule is what refuses them");
});

test("planted: a changed byte in the RFC's own vector is caught before anything is written", () => {
  gen.checkRfc(gen.A31);
  for (const k of ["ct", "pkRm", "base_nonce"]) {
    const bad = { ...gen.A31, [k]: gen.A31[k].slice(0, -1) + (gen.A31[k].endsWith("0") ? "1" : "0") };
    assert.throws(() => gen.checkRfc(bad), new RegExp("RFC 9180 A.3.1"), k);
  }
});
