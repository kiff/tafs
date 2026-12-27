// The sealed fill's open (src/seal.js) against the shared bytes every client builds to: RFC 9180's own A.3.1 vector,
// vectors/chrome-seal.json (the phone seals, the extension opens) and vectors/chrome-release.json's v2. The opener builds
// every AAD itself, from the honest context, as it does for a real step.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { b64u, fromB64u, newKeyPair, publicSPKI, sign, signingBytes } from "../src/crypto.js";
import { memoryStore } from "../src/store.js";
import {
  BUCKET,
  SEAL,
  SEAL_BYTES,
  aadFor,
  checkAllowShape,
  checkReleaseV2,
  checkSealKey,
  keptSealKey,
  newSealKey,
  open,
  openAll,
  schedule,
  sealPub,
  signedSealKey,
  unpad,
} from "../src/seal.js";

const v = JSON.parse(readFileSync(new URL("../../vectors/chrome-seal.json", import.meta.url), "utf8"));
const r = JSON.parse(readFileSync(new URL("../../vectors/chrome-release.json", import.meta.url), "utf8")).v2;

const hex = (h) => Uint8Array.from(h.match(/../g).map((b) => parseInt(b, 16)));
const enc = (s) => new TextEncoder().encode(s);

/** The vector's test key as WebCrypto holds it (the extension's own is never exported; this one exists only in the file). */
async function recipientOf(sk, pub) {
  const jwk = { kty: "EC", crv: "P-256", d: b64u(sk), x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)) };
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
}

const extPub = fromB64u(v.extension_key.seal_pub);
const extKey = await recipientOf(hex(v.extension_key.sk), extPub);
const releaseBytes = fromB64u(v.release_v2_seal_context_bytes);
const honestAad = aadFor(releaseBytes, v.saved_origin, v.seals[0].field_ref, v.seals[0].part, v.seals[0].index);
const openSeal = (sealB64u, aad) => {
  const s = fromB64u(sealB64u);
  return open(extKey, extPub, s.subarray(0, 65), s.subarray(65), aad);
};

test("the key schedule is RFC 9180's own: A.3.1 opens, byte for byte", async () => {
  const a = v.rfc9180_a3_1;
  const pkR = hex(a.pkRm);
  const sk = await recipientOf(hex(a.skRm), pkR);
  const keys = await schedule(sk, pkR, hex(a.pkEm), hex(a.info));
  assert.equal(b64u(keys.shared), b64u(hex(a.shared_secret)));
  assert.equal(b64u(keys.key), b64u(hex(a.key)));
  assert.equal(b64u(keys.nonce), b64u(hex(a.base_nonce)));
  assert.equal(b64u(await open(sk, pkR, hex(a.pkEm), hex(a.ct), hex(a.aad), hex(a.info))), b64u(hex(a.pt)));
});

test("each seal opens under the AAD built here, and unpads to its value", async () => {
  assert.equal(b64u(releaseBytes), r.seal_context_bytes, "the seal file and the release file pin the same seal context");
  for (const s of v.seals) {
    const aad = aadFor(releaseBytes, v.saved_origin, s.field_ref, s.part, s.index);
    assert.equal(b64u(aad), s.aad, "AAD for " + s.part);
    assert.equal(fromB64u(s.seal).length, SEAL_BYTES);
    assert.equal(unpad(await openSeal(s.seal, aad)), s.value);
  }
});

test("a seal made under any other context, or changed by one byte, doesn't open in the honest one", async () => {
  assert.equal(v.must_fail_to_open.length, 10);
  for (const c of v.must_fail_to_open) {
    assert.equal(c.aad, b64u(honestAad), "the case's AAD is the honest one: " + c.name);
    await assert.rejects(openSeal(c.seal, honestAad), /seal_invalid/, c.name);
    if (c.made_with_aad) assert.ok(await openSeal(c.seal, fromB64u(c.made_with_aad)), "opens where it was made: " + c.name);
  }
});

test("a bucket is unpadded strictly: an over-long length, a non-zero pad byte or bad UTF-8 is seal_invalid", async () => {
  assert.equal(v.must_fail_to_unpad.length, 3);
  for (const c of v.must_fail_to_unpad) {
    const bucket = await openSeal(c.seal, honestAad);
    assert.equal(bucket.length, BUCKET, "opens: " + c.name);
    assert.throws(() => unpad(bucket), /seal_invalid/, c.name);
    assert.ok(bucket.every((b) => b === 0), "the bucket is zeroed after: " + c.name);
  }
  const ok = new Uint8Array(BUCKET);
  ok.set([0, 3, 0x61, 0x62, 0x63]);
  assert.equal(unpad(ok), "abc");
  assert.ok(ok.every((b) => b === 0), "zeroed after a good unpad too");
  const full = new Uint8Array(BUCKET);
  full.set([0, 254]);
  full.fill(0x61, 2);
  assert.equal(unpad(full).length, 254, "254 bytes is the longest value");
  assert.throws(() => unpad(new Uint8Array(BUCKET - 1)), /seal_invalid/, "a short bucket");
});

test("an allow's shape is refused before any signature or seal is read", async () => {
  assert.equal(checkAllowShape(r.must_refuse.honest_allow).length, 2);
  assert.equal(r.must_refuse.cases.length, 16);
  // Each digest is SHA-256 of a seal, so checkReleaseV2 compares it with the seal (async) before the signature. Every other
  // case is refused by the shape alone.
  const digestCase = /seal_sha256 the other seal's$/;
  assert.equal(r.must_refuse.cases.filter((c) => digestCase.test(c.name)).length, 1);
  for (const c of r.must_refuse.cases) if (!digestCase.test(c.name)) assert.throws(() => checkAllowShape(c.allow), /seal_invalid/, c.name);
  // All 16 are refused by checkReleaseV2, even signed by the phone over their own body: a digest that isn't its seal's is
  // refused whatever signs it.
  const { at } = await released();
  const phone = await newKeyPair();
  const ctx = { ...at, phoneKey: b64u(await publicSPKI(phone.publicKey)) };
  for (const c of r.must_refuse.cases) {
    const { v: _v, seals: _s, ...body } = c.allow;
    await assert.rejects(checkReleaseV2({ ...c.allow, sig: await sign(phone.privateKey, SEAL.releaseV2, body) }, ctx), /seal_invalid/, c.name);
  }
});

/** A paired phone's v2 release over the vector's body, signed by a key made here. */
async function released() {
  const phone = await newKeyPair();
  const phoneKey = b64u(await publicSPKI(phone.publicKey));
  const body = r.body;
  assert.equal(b64u(signingBytes(SEAL.releaseV2, body)), r.signed_bytes, "the release body's bytes are the vector's");
  const release = { ...r.must_refuse.honest_allow, sig: await sign(phone.privateKey, SEAL.releaseV2, body) };
  const step = { id: body.op, read_id: body.read_id, act: r.act };
  return { release, at: { phoneKey, chromeId: body.chrome_id, step, origin: body.origin, now: body.exp - 30_000 } };
}

test("a v2 release holds only as the extension rebuilds it from the step and the tab's live origin", async () => {
  const { release, at } = await released();
  const checked = await checkReleaseV2(release, at);
  assert.deepEqual(checked.body, r.body);
  assert.equal(b64u(signingBytes(SEAL.releaseV2, checked.body)), r.signed_bytes);
  assert.equal(b64u(checked.contextBytes), r.seal_context_bytes, "the seals' AAD binds the body without the digests");
  const refused = async (rel, ctx, why) => assert.rejects(checkReleaseV2(rel, ctx), /seal_invalid/, why);
  const { step } = at;
  await refused(release, { ...at, origin: "https://other.example" }, "another live origin");
  await refused(release, { ...at, chromeId: "chr_other" }, "another Chrome");
  await refused(release, { ...at, step: { ...step, id: "op_other" } }, "another step");
  await refused(release, { ...at, step: { ...step, read_id: "rd_8" } }, "another read");
  await refused(release, { ...at, step: { ...step, act: { ...step.act, fields: [...step.act.fields].reverse() } } }, "the step's fields in another order");
  await refused(release, { ...at, step: { ...step, act: { ...step.act, fields: [step.act.fields[0]] } } }, "the step names one field of two");
  await refused(release, { ...at, step: { ...step, act: { ...step.act, sealed: "password" } } }, "a v1 handle beside v2 fields");
  await refused({ ...release, nonce: "AAECAwQFBgcICQoLDA0OEA" }, at, "another nonce");
  await refused({ ...release, exp: release.exp + 1 }, at, "another exp");
  await refused(release, { ...at, now: release.exp + 1 }, "late");
  await refused(release, { ...at, now: release.exp - 121_000 }, "too far ahead");
  await refused({ ...release, sig: undefined }, at, "no signature");
  await refused({ ...release, v: 1 }, at, "v1 carrying seals");
  // Signed over the honest body, but carrying other words beside it: the release's own fields and origin are the step's
  // and the tab's, or nothing opens.
  await refused({ ...release, fields: [...release.fields].reverse(), seals: [...release.seals].reverse() }, at, "the release's fields in another order than the step's");
  await refused({ ...release, origin: "https://other.example" }, at, "the release names another origin than the tab's");
  await refused({ ...release, read_id: "rd_8" }, at, "the release names another read");
});

test("a seal the phone didn't sign is refused at the signature, though it would open", async () => {
  const { release, at } = await released();
  assert.equal(r.must_refuse_signed.cases.length, 2);
  for (const c of r.must_refuse_signed.cases) {
    assert.equal(checkAllowShape(c.allow).length, 2, "its shape passes: " + c.name);
    await assert.rejects(checkReleaseV2({ ...c.allow, sig: release.sig }, at), /seal_invalid/, c.name);
  }
  // The allow's own seal_sha256 is never taken: the phone's digests beside a carrier's seal are refused too.
  const carrier = r.must_refuse_signed.cases[1].allow.seals;
  await assert.rejects(checkReleaseV2({ ...release, seals: [release.seals[0], carrier[1]] }, at), /seal_invalid/, "the phone's digests, a carrier's seal");
  // And the allow's own digests must be its seals': the phone's seals and signature, with the two digests swapped, are refused
  // as planque and KIFF refuse them.
  const [d1, d2] = release.fields.map((f) => f.seal_sha256);
  await assert.rejects(checkReleaseV2({ ...release, fields: [{ ...release.fields[0], seal_sha256: d2 }, { ...release.fields[1], seal_sha256: d1 }] }, at), /seal_invalid/, "the digests swapped");
  // What that stops: opened under the honest context, without the digests' check, a carrier's seals fill its own values.
  const unchecked = { body: r.body, seals: carrier.map((s) => fromB64u(s)), contextBytes: fromB64u(r.seal_context_bytes) };
  assert.deepEqual(await openAll(unchecked, { recipient: extKey, recipientPub: extPub, origin: v.saved_origin }), ["chosen-by-carrier-username", "chosen-by-carrier-password"]);
});

test("three fields are refused even with three distinct seals", async () => {
  const other = v.must_fail_to_open.find((c) => c.made_with_aad).seal;
  const three = {
    ...r.must_refuse.honest_allow,
    fields: [...r.must_refuse.honest_allow.fields, { field_ref: "f3", part: "username", seal_sha256: r.must_refuse.honest_allow.fields[0].seal_sha256 }],
    seals: [...r.must_refuse.honest_allow.seals, other],
  };
  assert.equal(new Set(three.seals.map((s) => s.slice(0, 87))).size, 3, "three distinct encs");
  assert.throws(() => checkAllowShape(three), /seal_invalid/);
});

test("both values open, in fields order, only on the release's own origin", async () => {
  const { release, at } = await released();
  const checked = await checkReleaseV2(release, at);
  const values = await openAll(checked, { recipient: extKey, recipientPub: extPub, origin: v.saved_origin });
  assert.deepEqual(values, v.seals.map((s) => s.value));
  await assert.rejects(openAll(checked, { recipient: extKey, recipientPub: extPub, origin: "https://other.example" }), /seal_invalid/);
  const swapped = { ...checked, seals: [...checked.seals].reverse() };
  await assert.rejects(openAll(swapped, { recipient: extKey, recipientPub: extPub, origin: v.saved_origin }), /seal_invalid/, "swapped seals");
  const other = await newSealKey();
  await assert.rejects(openAll(checked, { recipient: other.privateKey, recipientPub: await sealPub(other.publicKey), origin: v.saved_origin }), /seal_invalid/, "another extension's key");
});

test("the encryption key reaches the phone only under the extension's pinned signing key", async () => {
  const k = v.extension_key;
  const spki = k.signing_key_spki;
  assert.equal(await checkSealKey({ ...k.signed_body, sig: k.sig }, { signingPublic: spki, chromeId: k.signed_body.chrome_id }), true);
  for (const m of k.must_not_seal) assert.equal(await checkSealKey({ ...m.signed_body, sig: m.sig }, { signingPublic: spki, chromeId: m.signed_body.chrome_id }), false, m.name);
  // A key made here: kept unexported, signed under seal-key/v1, refused for another Chrome or another signer.
  const signer = await newKeyPair();
  const seal = await newSealKey();
  assert.equal(seal.privateKey.extractable, false);
  const pub = await sealPub(seal.publicKey);
  assert.equal(pub.length, 65);
  const signed = await signedSealKey(signer.privateKey, { chromeId: "chr_a", sealPublic: pub, created: 1795430400000 });
  const signingPublic = b64u(await publicSPKI(signer.publicKey));
  assert.equal(await checkSealKey(signed, { signingPublic, chromeId: "chr_a" }), true);
  assert.equal(await checkSealKey(signed, { signingPublic, chromeId: "chr_b" }), false, "another Chrome");
  const stranger = await newKeyPair();
  assert.equal(await checkSealKey(signed, { signingPublic: b64u(await publicSPKI(stranger.publicKey)), chromeId: "chr_a" }), false, "another signer");
  assert.equal(await checkSealKey({ ...signed, seal_pub: b64u(enc("not a point")) }, { signingPublic, chromeId: "chr_a" }), false, "not a point");
});

test("the encryption key is made once per pairing, kept unexported, and remade for another pairing", async () => {
  const store = memoryStore();
  const signer = await newKeyPair();
  const signingPublic = b64u(await publicSPKI(signer.publicKey));
  const first = await keptSealKey(store, { signingKey: signer.privateKey, chromeId: "chr_a", now: 1795430400000 });
  assert.equal(first.recipient.extractable, false);
  assert.equal(await checkSealKey(first.signed, { signingPublic, chromeId: "chr_a" }), true);
  assert.equal(first.signed.created, 1795430400000);
  const again = await keptSealKey(store, { signingKey: signer.privateKey, chromeId: "chr_a", now: 1795430500000 });
  assert.equal(again.signed.seal_pub, first.signed.seal_pub, "the same key while the pairing stands");
  assert.equal(again.recipient, first.recipient);
  const other = await keptSealKey(store, { signingKey: signer.privateKey, chromeId: "chr_b", now: 1795430600000 });
  assert.notEqual(other.signed.seal_pub, first.signed.seal_pub, "a new pairing gets a new key");
  assert.equal(other.signed.chrome_id, "chr_b");
  // The kept key opens what's sealed to its signed public point, by the generator's own node:crypto sealer (as a phone).
  const gen = await import("../../scripts/chrome_seal_vectors.mjs");
  const aad = aadFor(releaseBytes, v.saved_origin, "f1", "username", 0);
  const box = gen.seal(gen.keyPair(crypto.getRandomValues(new Uint8Array(32))), fromB64u(other.signed.seal_pub), enc(gen.INFO), aad, gen.pad("ana_test")).sealed;
  assert.equal(unpad(await open(other.recipient, other.recipientPub, box.subarray(0, 65), box.subarray(65), aad)), "ana_test");
  await assert.rejects(open(first.recipient, first.recipientPub, box.subarray(0, 65), box.subarray(65), aad), /seal_invalid/, "the first pairing's key doesn't open it");
  await store.wipe();
  const fresh = await keptSealKey(store, { signingKey: signer.privateKey, chromeId: "chr_b", now: 1795430700000 });
  assert.notEqual(fresh.signed.seal_pub, other.signed.seal_pub, "unpairing wipes it");
});

test("the sealed fill ships off, and the service worker hands the runner the switch, the seal key and session-kept nonces", async () => {
  const { ENVIRONMENTS, config } = await import("../src/config.js");
  for (const [name, env] of Object.entries(ENVIRONMENTS)) assert.equal(env.sealedFill, false, name + " ships it off");
  assert.equal(config().sealedFill, false);
  const sw = readFileSync(new URL("../src/sw.js", import.meta.url), "utf8");
  assert.match(sw, /new Runner\(\{[^\n]*sealedFill: config\(\)\.sealedFill, sealKey: \(\) => kept\.sealKey, sendsKey: \(\) => kept\.sendsKey, sealNonces,/);
  assert.match(sw, /const sealNonces = new Nonces\(Date\.now, \{ get: async \(\) => \(await chrome\.storage\.session\.get\("sealNonces"\)\)\.sealNonces/);
  assert.ok(!/storage\.local[^\n]*sealNonces/.test(sw), "never on disk");
});
