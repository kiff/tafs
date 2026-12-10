// vectors/chrome-seal.json and chrome-release.json's v2 (docs/chrome.md, "Release v2 and the seal"): the generator still
// writes exactly these files, every seal opens to its value with the extension's test key, and every must-fail case
// doesn't. The generator checks itself against RFC 9180 A.3.1 before anything; the last test shows a changed byte there
// is caught.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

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
    const n = (pt[0] << 8) | pt[1];
    assert.equal(new TextDecoder().decode(pt.slice(2, 2 + n)), s.value);
    assert.ok(pt.slice(2 + n).every((b) => b === 0));
  }
});

test("a seal moved to another release, origin, field, part or place, or with any byte changed, doesn't open", () => {
  assert.ok(v.must_fail_to_open.length >= 9);
  for (const c of v.must_fail_to_open) assert.equal(opens(fromB64u(c.seal), fromB64u(c.aad)), null, c.name);
});

test("planted: a changed byte in the RFC's own vector is caught before anything is written", () => {
  gen.checkRfc(gen.A31);
  for (const k of ["ct", "pkRm", "base_nonce"]) {
    const bad = { ...gen.A31, [k]: gen.A31[k].slice(0, -1) + (gen.A31[k].endsWith("0") ? "1" : "0") };
    assert.throws(() => gen.checkRfc(bad), new RegExp("RFC 9180 A.3.1"), k);
  }
});
