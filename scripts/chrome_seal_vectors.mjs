#!/usr/bin/env node
// Writes vectors/chrome-seal.json and chrome-release.json's v2 block: the sealed fill's release v2 and one HPKE seal per
// field (docs/chrome.md, "Sealed values"). The phones seal, the extension opens, KIFF and planque
// carry the seal unread; each checks these bytes in its own tests.
//
// HPKE is RFC 9180 base mode, DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, AES-128-GCM, written here from the RFC with
// node:crypto's ECDH, HMAC and AES-GCM only, as the extension and the phones build it. Before it writes anything it
// checks itself against the RFC's own test vector for exactly this suite (Appendix A.3.1, sequence 0), and stops if a
// byte differs. Every key here is a test key, made from a fixed seed: none is used anywhere else.
//
// Usage: node scripts/chrome_seal_vectors.mjs            # writes the two files
//        node scripts/chrome_seal_vectors.mjs --check    # exits 1 if the files differ from what it would write

import { createECDH, createHash, createHmac, createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, sign as nodeSign, verify as nodeVerify } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { signingBytes, b64u, bytes, concat } from "../chrome/src/crypto.js";

const ROOT = new URL("../", import.meta.url);
const hex = (h) => Uint8Array.from(Buffer.from(h, "hex"));
const fromB64uLocal = (t) => Uint8Array.from(Buffer.from(t.replace(/-/g, "+").replace(/_/g, "/"), "base64"));
const toHex = (b) => Buffer.from(b).toString("hex");
const i2osp = (n, len) => { const o = new Uint8Array(len); for (let i = len - 1; i >= 0; i--) { o[i] = n & 0xff; n >>>= 8; } return o; };

// The suite (RFC 9180 §7): KEM 0x0010, KDF 0x0001, AEAD 0x0001.
const KEM_ID = 0x0010, KDF_ID = 0x0001, AEAD_ID = 0x0001;
const SUITE_KEM = concat(bytes("KEM"), i2osp(KEM_ID, 2));
const SUITE_HPKE = concat(bytes("HPKE"), i2osp(KEM_ID, 2), i2osp(KDF_ID, 2), i2osp(AEAD_ID, 2));
const NH = 32, NK = 16, NN = 12, NT = 16;
const P256_ORDER = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");

const hmac = (key, data) => new Uint8Array(createHmac("sha256", key.length ? key : new Uint8Array(NH)).update(data).digest());
const extract = (salt, ikm) => hmac(salt, ikm);
function expand(prk, info, len) {
  let t = new Uint8Array(0), out = new Uint8Array(0);
  for (let i = 1; out.length < len; i++) { t = hmac(prk, concat(t, info, new Uint8Array([i]))); out = concat(out, t); }
  return out.slice(0, len);
}
const labeledExtract = (suite, salt, label, ikm) => extract(salt, concat(bytes("HPKE-v1"), suite, bytes(label), ikm));
const labeledExpand = (suite, prk, label, info, len) => expand(prk, concat(i2osp(len, 2), bytes("HPKE-v1"), suite, bytes(label), info), len);

// DeriveKeyPair (RFC 9180 §7.1.3), P-256: bitmask 0xff.
function deriveKeyPair(ikm) {
  const prk = labeledExtract(SUITE_KEM, new Uint8Array(0), "dkp_prk", ikm);
  for (let counter = 0; counter < 256; counter++) {
    const b = labeledExpand(SUITE_KEM, prk, "candidate", new Uint8Array([counter]), 32);
    const sk = BigInt("0x" + toHex(b));
    if (sk !== 0n && sk < P256_ORDER) return keyPair(b);
  }
  throw new Error("DeriveKeyPair: no key");
}
function keyPair(sk) {
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(Buffer.from(sk));
  return { sk: new Uint8Array(sk), pk: new Uint8Array(ecdh.getPublicKey(null, "uncompressed")), ecdh };
}
const dh = (pair, pk) => new Uint8Array(pair.ecdh.computeSecret(Buffer.from(pk)));

function extractAndExpand(dhv, kemContext) {
  const prk = labeledExtract(SUITE_KEM, new Uint8Array(0), "eae_prk", dhv);
  return labeledExpand(SUITE_KEM, prk, "shared_secret", kemContext, NH);
}
// Encap with a fixed ephemeral pair (the RFC's ikmE, or ours), so the output is reproducible.
function encap(ephemeral, pkR) {
  const enc = ephemeral.pk;
  return { enc, shared: extractAndExpand(dh(ephemeral, pkR), concat(enc, pkR)) };
}
function decap(enc, recipient) {
  return extractAndExpand(dh(recipient, enc), concat(enc, recipient.pk));
}
function keySchedule(shared, info) {
  const pskIdHash = labeledExtract(SUITE_HPKE, new Uint8Array(0), "psk_id_hash", new Uint8Array(0));
  const infoHash = labeledExtract(SUITE_HPKE, new Uint8Array(0), "info_hash", info);
  const ctx = concat(new Uint8Array([0]), pskIdHash, infoHash);
  const secret = labeledExtract(SUITE_HPKE, shared, "secret", new Uint8Array(0));
  return { key: labeledExpand(SUITE_HPKE, secret, "key", ctx, NK), nonce: labeledExpand(SUITE_HPKE, secret, "base_nonce", ctx, NN) };
}
function aeadSeal(key, nonce, aad, pt) {
  const c = createCipheriv("aes-128-gcm", key, nonce);
  c.setAAD(aad);
  return concat(c.update(pt), c.final(), c.getAuthTag());
}
function aeadOpen(key, nonce, aad, ct) {
  const d = createDecipheriv("aes-128-gcm", key, nonce);
  d.setAAD(aad);
  d.setAuthTag(ct.slice(ct.length - NT));
  return concat(d.update(ct.slice(0, ct.length - NT)), d.final());
}
// Single-shot seal and open (sequence 0): the seal is enc ‖ ciphertext ‖ tag.
function seal(ephemeral, pkR, info, aad, pt) {
  const { enc, shared } = encap(ephemeral, pkR);
  const { key, nonce } = keySchedule(shared, info);
  return { enc, shared, key, nonce, sealed: concat(enc, aeadSeal(key, nonce, aad, pt)) };
}
function open(recipient, info, aad, sealedBox) {
  const enc = sealedBox.slice(0, 65), ct = sealedBox.slice(65);
  const { key, nonce } = keySchedule(decap(enc, recipient), info);
  return aeadOpen(key, nonce, aad, ct);
}
const opens = (...a) => { try { open(...a); return true; } catch { return false; } };

// 1. The RFC's own vector for this suite, A.3.1, sequence 0. Nothing is written unless every byte matches.
const A31 = Object.freeze({
  info: "4f6465206f6e2061204772656369616e2055726e",
  ikmE: "4270e54ffd08d79d5928020af4686d8f6b7d35dbe470265f1f5aa22816ce860e",
  skEm: "4995788ef4b9d6132b249ce59a77281493eb39af373d236a1fe415cb0c2d7beb",
  pkEm: "04a92719c6195d5085104f469a8b9814d5838ff72b60501e2c4466e5e67b325ac98536d7b61a1af4b78e5b7f951c0900be863c403ce65c9bfcb9382657222d18c4",
  ikmR: "668b37171f1072f3cf12ea8a236a45df23fc13b82af3609ad1e354f6ef817550",
  skRm: "f3ce7fdae57e1a310d87f1ebbde6f328be0a99cdbcadf4d6589cf29de4b8ffd2",
  pkRm: "04fe8c19ce0905191ebc298a9245792531f26f0cece2460639e8bc39cb7f706a826a779b4cf969b8a0e539c7f62fb3d30ad6aa8f80e30f1d128aafd68a2ce72ea0",
  shared_secret: "c0d26aeab536609a572b07695d933b589dcf363ff9d93c93adea537aeabb8cb8",
  key: "868c066ef58aae6dc589b6cfdd18f97e",
  base_nonce: "4e0bc5018beba4bf004cca59",
  pt: "4265617574792069732074727574682c20747275746820626561757479",
  aad: "436f756e742d30",
  ct: "5ad590bb8baa577f8619db35a36311226a896e7342a6d836d8b7bcd2f20b6c7f9076ac232e3ab2523f39513434",
});
export function checkRfc(A31) {
  const e = deriveKeyPair(hex(A31.ikmE)), r = deriveKeyPair(hex(A31.ikmR));
  const s = seal(e, r.pk, hex(A31.info), hex(A31.aad), hex(A31.pt));
  const got = { skEm: toHex(e.sk), pkEm: toHex(e.pk), skRm: toHex(r.sk), pkRm: toHex(r.pk), shared_secret: toHex(s.shared), key: toHex(s.key), base_nonce: toHex(s.nonce), ct: toHex(s.sealed.slice(65)) };
  for (const [k, v] of Object.entries(got)) if (v !== A31[k]) throw new Error(`RFC 9180 A.3.1 ${k}: got ${v}, want ${A31[k]}`);
  if (toHex(open(r, hex(A31.info), hex(A31.aad), s.sealed)) !== A31.pt) throw new Error("RFC 9180 A.3.1: open");
}

export { A31, INFO, deriveKeyPair, keyPair, seal, open, pad, unpad, aadOf, hex, checkAllowShape, sealSha256 };

// 2. Our suite's use.
const INFO = "tafs-chrome/seal/v1";
const LABELS = { release2: "tafs-chrome/release/v2", sealKey: "tafs-chrome/seal-key/v1" };
const BUCKET = 256;
// The plaintext: the value's UTF-8 length as 2 bytes big-endian, the value, then zero bytes up to 256. A value longer
// than 254 bytes isn't sealed: the phone refuses it before the fingerprint.
function pad(value) {
  const v = bytes(value);
  if (v.length > BUCKET - 2) throw new Error("value too long to seal");
  const out = new Uint8Array(BUCKET);
  out.set(i2osp(v.length, 2), 0);
  out.set(v, 2);
  return out;
}
// Unpad strictly: a length over 254, any non-zero byte after the value, or a value that isn't valid UTF-8 is
// seal_invalid, never a best-effort value.
function unpad(pt) {
  if (pt.length !== BUCKET) throw new Error("seal_invalid: plaintext length");
  const n = (pt[0] << 8) | pt[1];
  if (n > BUCKET - 2) throw new Error("seal_invalid: value length");
  if (pt.slice(2 + n).some((b) => b !== 0)) throw new Error("seal_invalid: padding");
  try { return new TextDecoder("utf-8", { fatal: true }).decode(pt.slice(2, 2 + n)); } catch { throw new Error("seal_invalid: not UTF-8"); }
}
// The allow's shape, checked before its signature and before anything is opened (chrome-release.json v2.checks). Throws
// seal_invalid on the first thing wrong.
const PARTS = ["username", "password"];
function checkAllowShape(allow) {
  const bad = (why) => { throw new Error("seal_invalid: " + why); };
  if (allow.v === 1) { if ("seals" in allow || "fields" in allow) bad("v1 with seals or fields"); return; }
  if (allow.v !== 2) bad("v");
  const f = allow.fields;
  if (!Array.isArray(f) || f.length < 1 || f.length > 2) bad("fields count");
  if (f.some((x) => typeof x?.field_ref !== "string" || !x.field_ref || !PARTS.includes(x?.part))) bad("field");
  if (f.some((x) => typeof x.seal_sha256 !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(x.seal_sha256))) bad("seal_sha256");
  if (new Set(f.map((x) => x.field_ref)).size !== f.length || new Set(f.map((x) => x.part)).size !== f.length) bad("repeated field_ref or part");
  if (!Array.isArray(allow.seals) || allow.seals.length !== f.length) bad("seals count");
  const encs = allow.seals.map((t) => {
    if (typeof t !== "string" || !/^[A-Za-z0-9_-]+$/.test(t)) bad("not strict base64url");
    const b = Uint8Array.from(Buffer.from(t, "base64url"));
    if (b.length !== 65 + BUCKET + NT || Buffer.from(b).toString("base64url") !== t) bad("seal length");
    if (b[0] !== 0x04) bad("enc not uncompressed");
    return Buffer.from(b.slice(0, 65)).toString("hex");
  });
  if (new Set(encs).size !== encs.length) bad("two seals share an enc");
  if (allow.seals.some((t, i) => sealSha256(Uint8Array.from(Buffer.from(t, "base64url"))) !== f[i].seal_sha256)) bad("seal_sha256 not its seal's");
}
// A seal's digest, as the phone signs it in its field: SHA-256 over the seal's 337 bytes, base64url without padding.
const sealSha256 = (box) => b64u(new Uint8Array(createHash("sha256").update(box).digest()));
const len4 = (b) => concat(i2osp(b.length, 4), b);
// The AAD: len ‖ release_bytes ‖ len ‖ saved_origin ‖ len ‖ field_ref ‖ len ‖ part ‖ index, each len 4 bytes
// big-endian, index one byte: its place in the release's fields.
const aadOf = (releaseBytes, savedOrigin, fieldRef, part, index) =>
  concat(len4(releaseBytes), len4(bytes(savedOrigin)), len4(bytes(fieldRef)), len4(bytes(part)), new Uint8Array([index]));

// Only when run as a script: a test imports the functions above and writes nothing.
import { pathToFileURL } from "node:url";
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

function main() {
checkRfc(A31);

// Test keys, each from a fixed seed (DeriveKeyPair): the extension's encryption key, the phone's ephemerals, and the
// extension's pinned signing key, which signs its encryption key.
const seed = (s) => bytes(`tafs-chrome/seal-vectors/${s}`);
const extension = deriveKeyPair(seed("extension-encryption-key"));
const signing = deriveKeyPair(seed("extension-signing-key"));
const jwk = (pair, priv) => {
  const x = b64u(pair.pk.slice(1, 33)), y = b64u(pair.pk.slice(33));
  return priv ? { kty: "EC", crv: "P-256", x, y, d: b64u(pair.sk) } : { kty: "EC", crv: "P-256", x, y };
};
const signingPriv = createPrivateKey({ key: jwk(signing, true), format: "jwk" });
const signingPub = createPublicKey({ key: jwk(signing, false), format: "jwk" });
const ecdsa = (data) => new Uint8Array(nodeSign("sha256", data, { key: signingPriv, dsaEncoding: "ieee-p1363" }));
const ecdsaOK = (data, sig) => nodeVerify("sha256", data, { key: signingPub, dsaEncoding: "ieee-p1363" }, Buffer.from(sig));

const chromeId = "chr_01HZX5";
const sealKeyBody = { chrome_id: chromeId, seal_pub: b64u(extension.pk), created: 1795430400000 };
const sealKeyBytes = signingBytes(LABELS.sealKey, sealKeyBody);
// ECDSA is randomised, so a signature already in the file is kept while it still verifies over the same bytes: the
// file stays the same from run to run, and --check can compare it.
let sealKeySig;
try {
  const kept = JSON.parse(readFileSync(new URL("vectors/chrome-seal.json", ROOT), "utf8")).extension_key;
  const sig = Uint8Array.from(Buffer.from(kept.sig.replace(/-/g, "+").replace(/_/g, "/"), "base64"));
  if (kept.signed_bytes === b64u(sealKeyBytes) && ecdsaOK(sealKeyBytes, sig)) sealKeySig = sig;
} catch { /* no file yet */ }
sealKeySig ??= ecdsa(sealKeyBytes);
const otherChrome = { ...sealKeyBody, chrome_id: "chr_other" };
if (!ecdsaOK(sealKeyBytes, sealKeySig) || ecdsaOK(signingBytes(LABELS.sealKey, otherChrome), sealKeySig)) throw new Error("seal key signature");

const origin = "https://shop.example";
const release = {
  chrome_id: chromeId, op: "op_9K3T", origin, read_id: "rd_7c1",
  fields: [{ field_ref: "f1", part: "username" }, { field_ref: "f2", part: "password" }],
  nonce: "AAECAwQFBgcICQoLDA0ODw", exp: 1795430460000,
};
// The seals' context: the release's bytes without the seals' digests (they can't be in their own AAD). The phone signs
// the body with each field's seal_sha256 in it, so its signature covers the seals themselves.
const releaseBytes = signingBytes(LABELS.release2, release);
const values = { username: "ana_test", password: "correct horse battery 7" };
const seals = release.fields.map(({ field_ref, part }, index) => {
  const aad = aadOf(releaseBytes, origin, field_ref, part, index);
  const s = seal(deriveKeyPair(seed(`phone-ephemeral-${index}`)), extension.pk, bytes(INFO), aad, pad(values[part]));
  if (s.sealed.length !== 65 + BUCKET + NT) throw new Error("seal length");
  return { field_ref, part, index, value: values[part], aad: b64u(aad), seal: b64u(s.sealed), box: s.sealed, aadBytes: aad };
});
for (const s of seals) {
  if (unpad(open(extension, bytes(INFO), s.aadBytes, s.box)) !== s.value) throw new Error("open " + s.part);
}
const withDigests = (boxes) => ({ ...release, fields: release.fields.map((f, i) => ({ ...f, seal_sha256: sealSha256(boxes[i]) })) });
const signed = withDigests(seals.map((x) => x.box));
const signedBytes = signingBytes(LABELS.release2, signed);

// Each must fail to open, and the extension's test runs every one through its real opener: aad is always the honest
// context the opener builds itself (the first seal's: field f1, username, index 0, on the release and its origin). A
// context case is a seal made under a changed context (made_with), so a client whose own AAD drops that part of the
// context opens it and fails the test. Every seal here has its own ephemeral key, as the phone's must.
const flip = (box, at) => { const b = box.slice(); b[at] ^= 0x01; return b; };
const [u, p] = seals;
const otherNonce = signingBytes(LABELS.release2, { ...release, nonce: "AAECAwQFBgcICQoLDA0OEA" });
const v1Bytes = signingBytes("tafs-chrome/release/v1", release);
const madeUnder = (k, aad, pt = pad(values.username)) => seal(deriveKeyPair(seed(`must-fail-${k}`)), extension.pk, bytes(INFO), aad, pt).sealed;
const contexts = [
  ["a seal made for another release (its nonce changed)", "release_bytes of the release with nonce AAECAwQFBgcICQoLDA0OEA", aadOf(otherNonce, origin, "f1", "username", 0)],
  ["a seal made for another saved origin, opened on the release's own origin", "saved_origin https://other.example", aadOf(releaseBytes, "https://other.example", "f1", "username", 0)],
  ["a seal made for the other part (password), opened as username", "part password", aadOf(releaseBytes, origin, "f1", "password", 0)],
  ["a seal made for another field (f2), opened for f1", "field_ref f2", aadOf(releaseBytes, origin, "f2", "username", 0)],
  ["a seal made for another place (index 1), opened at index 0", "index 1", aadOf(releaseBytes, origin, "f1", "username", 1)],
  ["a seal made under release v1's label over the same body", "release_bytes under tafs-chrome/release/v1", aadOf(v1Bytes, origin, "f1", "username", 0)],
];
const mustFail = [
  { name: "the two seals swapped: the password's seal opened as the username's", seal: p.box, made_with: "the second field's own context (f2, password, index 1)" },
  ...contexts.map(([name, made_with, aad], k) => ({ name, seal: madeUnder(k, aad), made_with, made_with_aad: aad })),
  { name: "one byte changed in enc", seal: flip(u.box, 10), made_with: "the honest context" },
  { name: "one byte changed in the ciphertext", seal: flip(u.box, 65 + 3), made_with: "the honest context" },
  { name: "one byte changed in the tag", seal: flip(u.box, u.box.length - 1), made_with: "the honest context" },
].map((c) => {
  if (opens(extension, bytes(INFO), u.aadBytes, c.seal)) throw new Error("opened, and must not: " + c.name);
  if (c.made_with_aad && !opens(extension, bytes(INFO), c.made_with_aad, c.seal)) throw new Error("doesn't open in its own context: " + c.name);
  const out = { name: c.name, made_with: c.made_with, seal: b64u(c.seal), aad: u.aad };
  if (c.made_with_aad) out.made_with_aad = b64u(c.made_with_aad);
  return out;
});

// Each opens under the honest context but must not unpad: seal_invalid, nothing filled.
const badPlaintext = (n, body, tail = 0) => { const pt = new Uint8Array(BUCKET); pt.set(i2osp(n, 2), 0); pt.set(body, 2); if (tail) pt[BUCKET - 1] = tail; return pt; };
const mustFailToUnpad = [
  ["a value length of 255, over 254", badPlaintext(255, bytes("ana_test"))],
  ["a non-zero byte in the padding", badPlaintext(8, bytes("ana_test"), 0x01)],
  ["a value that isn't valid UTF-8", badPlaintext(2, new Uint8Array([0xc3, 0x28]))],
].map(([name, pt], k) => {
  const box = madeUnder(`unpad-${k}`, u.aadBytes, pt);
  const opened = open(extension, bytes(INFO), u.aadBytes, box);
  try { unpad(opened); } catch { return { name, seal: b64u(box), aad: u.aad }; }
  throw new Error("unpadded, and must not: " + name);
});

// Allows whose shape is refused before the signature or any seal is read (v2.checks): the extension and the phones run
// the same list. Each starts from the honest allow and changes one thing.
const honest = { v: 2, ...signed, seals: seals.map((x) => x.seal) };
checkAllowShape(honest);
const sealBytes = (t) => Uint8Array.from(Buffer.from(t, "base64url"));
const [f1, f2] = signed.fields;
const third = { field_ref: "f3", part: "username", seal_sha256: f1.seal_sha256 };
const mustRefuse = [
  ["no fields", { fields: [], seals: [] }],
  ["three fields", { fields: [...signed.fields, third], seals: [...honest.seals, honest.seals[0]] }],
  ["a repeated field_ref", { fields: [f1, { ...f2, field_ref: "f1" }] }],
  ["a repeated part", { fields: [f1, { ...f2, part: "username" }] }],
  ["a part that isn't username or password", { fields: [f1, { ...f2, part: "token" }] }],
  ["a field without seal_sha256", { fields: [f1, { field_ref: f2.field_ref, part: f2.part }] }],
  ["a seal_sha256 in padded base64", { fields: [f1, { ...f2, seal_sha256: Buffer.from(f2.seal_sha256, "base64url").toString("base64") }] }],
  ["each field's seal_sha256 the other seal's", { fields: [{ ...f1, seal_sha256: f2.seal_sha256 }, { ...f2, seal_sha256: f1.seal_sha256 }] }],
  ["fewer seals than fields", { seals: [honest.seals[0]] }],
  ["a seal one byte short", { seals: [b64u(sealBytes(honest.seals[0]).slice(0, -1)), honest.seals[1]] }],
  ["a seal one byte long", { seals: [b64u(concat(sealBytes(honest.seals[0]), new Uint8Array([0]))), honest.seals[1]] }],
  ["enc not starting 0x04", { seals: [b64u((() => { const b = sealBytes(honest.seals[0]); b[0] = 0x02; return b; })()), honest.seals[1]] }],
  ["a seal in padded base64", { seals: [Buffer.from(sealBytes(honest.seals[0])).toString("base64"), honest.seals[1]] }],
  ["two seals sharing an enc", { seals: [honest.seals[0], b64u(concat(sealBytes(honest.seals[0]).slice(0, 65), sealBytes(honest.seals[1]).slice(65)))] }],
  ["v1 carrying seals", { v: 1 }],
  ["v 3", { v: 3 }],
].map(([name, change]) => {
  const allow = { ...honest, ...change };
  try { checkAllowShape(allow); } catch { return { name, allow }; }
  throw new Error("shape accepted, and must not be: " + name);
});

// Allows that pass the shape and carry the phone's signature over v2.body, but aren't what it signed: each must fail the
// signature. A carrier holds the extension's seal_pub (it's public) and the AAD's context, so it can make a seal that
// opens to a value it chose; only the seal's digest inside the signed body tells it from the phone's.
const chosen = { username: "chosen-by-carrier-username", password: "chosen-by-carrier-password" };
const carrierSeal = (i) => seal(deriveKeyPair(seed(`carrier-${i}`)), extension.pk, bytes(INFO), seals[i].aadBytes, pad(chosen[seals[i].part])).sealed;
const carrier = [carrierSeal(0), carrierSeal(1)];
for (const [i, box] of carrier.entries()) {
  if (unpad(open(extension, bytes(INFO), seals[i].aadBytes, box)) !== chosen[seals[i].part]) throw new Error("a carrier's seal must open, to show what the digest stops");
}
const asCarried = (boxes) => ({ ...honest, fields: withDigests(boxes).fields, seals: boxes.map(b64u) });
const mustRefuseSigned = [
  ["the password's seal made by the carrier from seal_pub alone, with its own seal_sha256", [seals[0].box, carrier[1]]],
  ["both seals made by the carrier, each with its own seal_sha256", carrier],
].map(([name, boxes]) => {
  const allow = asCarried(boxes);
  checkAllowShape(allow);
  const { v, seals: _s, ...body } = allow;
  if (b64u(signingBytes(LABELS.release2, body)) === b64u(signedBytes)) throw new Error("signs the same bytes, and must not: " + name);
  return { name, allow };
});

const encs = [...seals.map((x) => x.box), ...mustFail.map((c) => fromB64uLocal(c.seal))].map((b) => toHex(b.slice(0, 65)));
if (new Set(encs.slice(0, seals.length)).size !== seals.length) throw new Error("two seals share an ephemeral key");

const sealVectors = {
  about: "The sealed fill's seal (docs/chrome.md, Sealed values): one HPKE seal per field of release v2, which the phone makes to the paired extension's encryption key and only the extension opens. RFC 9180 base mode, DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, AES-128-GCM, single shot (sequence 0). A seal is enc ‖ ciphertext ‖ tag, base64url without padding: 65 + 256 + 16 bytes. Made by scripts/chrome_seal_vectors.mjs, which checks itself against RFC 9180 A.3.1 first. Every key here is a test key from a fixed seed. KIFF and planque carry seals unread and never log them.",
  suite: { mode: 0, kem_id: KEM_ID, kdf_id: KDF_ID, aead_id: AEAD_ID, info: INFO },
  rfc9180_a3_1: A31,
  plaintext: { bucket: BUCKET, rule: "the value's UTF-8 length as 2 bytes big-endian, the value, then zero bytes up to 256; a value over 254 bytes isn't sealed (the phone refuses it before the fingerprint). Unpadding is strict: a length over 254, any non-zero byte after the value, or invalid UTF-8 is seal_invalid (must_fail_to_unpad)" },
  ephemeral: "the phone makes a fresh ephemeral key pair for every seal, never reused within a release or across releases: two seals under one ephemeral share an AES-GCM key and nonce, which exposes the XOR of the two values and lets a tag be forged. A release whose seals share an enc is refused before opening",
  aad: { rule: "len ‖ release_bytes ‖ len ‖ saved_origin ‖ len ‖ field_ref ‖ len ‖ part ‖ index: each len 4 bytes big-endian, index one byte (the field's place in the release's fields); release_bytes are release v2's seal context, its signed bytes without the seals' digests (chrome-release.json v2.seal_context_bytes): a seal can't be in its own AAD, and the phone's signature covers each seal through its field's seal_sha256" },
  extension_key: {
    about: "The extension's encryption key, as the phone reads it from the Chrome's record and takes it only under the pinned signing key's signature. sk is the test key's, for the opener's tests only.",
    ikm: b64u(seed("extension-encryption-key")), sk: toHex(extension.sk), seal_pub: b64u(extension.pk),
    signed_body: sealKeyBody, label: LABELS.sealKey, signed_bytes: b64u(sealKeyBytes),
    signing_key_spki: b64u(new Uint8Array(signingPub.export({ format: "der", type: "spki" }))), sig: b64u(sealKeySig),
    must_not_seal: [{ name: "the signature over another chrome_id", signed_body: otherChrome, sig: b64u(sealKeySig) }],
  },
  release_v2_seal_context_bytes: b64u(releaseBytes),
  saved_origin: origin,
  seals: seals.map(({ field_ref, part, index, value, aad, seal: s }) => ({ field_ref, part, index, value, phone_ephemeral_ikm: b64u(seed(`phone-ephemeral-${index}`)), aad, seal: s })),
  must_fail_to_open: mustFail,
  must_fail_to_unpad: mustFailToUnpad,
};

const releaseFile = new URL("vectors/chrome-release.json", ROOT);
const releaseVectors = JSON.parse(readFileSync(releaseFile, "utf8"));
releaseVectors.v2 = {
  about: "Release v2: one sheet and one fingerprint for 1 or 2 fields of one read on one origin. Signed as label tafs-chrome/release/v2 ‖ 0x00 ‖ JCS of {chrome_id, op, origin, read_id, fields: [{field_ref, part, seal_sha256}], nonce, exp}, part username or password, seal_sha256 the base64url (no padding) SHA-256 of that field's seal, all 337 bytes: HPKE base mode lets anyone holding seal_pub make a seal that opens, so the phone's signature names its own seals. The seals' AAD binds the seal context, the same body with each field as {field_ref, part} only (seal_context_bytes). The extension computes each digest from the seal it received and refuses an allow whose seal_sha256 differs, so a seal not the phone's fails the signature (must_refuse_signed). The allow carries {v: 2, chrome_id, op, origin, read_id, fields, nonce, exp, sig, seals}, seals in fields order (chrome-seal.json). A v2 act is one step carrying fields: [{ref, part}], signed by planque, and the extension rebuilds the signed body from the step (op, read_id, fields) and the tab's live origin, taking only nonce and exp from the release, so a step whose fields aren't the release's fails the signature. An act with fields takes only a v: 2 release, and one with sealed only a v1: they never mix, and a v1 release carrying seals is refused.",
  label: LABELS.release2,
  body: signed,
  signed_bytes: b64u(signedBytes),
  seal_context: release,
  seal_context_bytes: b64u(releaseBytes),
  act: { kind: "fill", fields: [{ ref: "f1", part: "username" }, { ref: "f2", part: "password" }] },
  must_refuse: { about: "each refused as seal_invalid from its shape alone, before the signature (sig is left out) and before any seal is opened; each changes one thing in the honest allow (honest_allow)", honest_allow: honest, cases: mustRefuse },
  must_refuse_signed: { about: "each passes the shape, carries the phone's signature over body (the test adds it, as for honest_allow), and is refused as seal_invalid at the signature, before any seal is opened: its seals aren't the ones the phone signed. Each carrier seal opens in the honest context to a value the carrier chose, so a client that drops seal_sha256 from what it verifies fills them", cases: mustRefuseSigned },
  checks: "before opening: v is 1 or 2 and picks the label; fields has 1 or 2 entries with distinct field_ref and distinct part, each with a seal_sha256 of 43 strict base64url characters; seals is as long as fields; each seal decodes as strict base64url to exactly 65 + 256 + 16 bytes, enc starting 0x04; no two seals share an enc; each field's seal_sha256 is its own seal's; then the phone's signature over the body rebuilt with the digests computed here; else seal_invalid and nothing is filled",
};

const out = [
  [new URL("vectors/chrome-seal.json", ROOT), JSON.stringify(sealVectors, null, 2) + "\n"],
  [releaseFile, JSON.stringify(releaseVectors, null, 2) + "\n"],
];
if (process.argv.includes("--check")) {
  const stale = out.filter(([f, text]) => readFileSync(f, "utf8") !== text).map(([f]) => f.pathname);
  if (stale.length) { console.error("stale: " + stale.join(", ") + " (run node scripts/chrome_seal_vectors.mjs)"); process.exit(1); }
  console.log("chrome seal vectors: up to date");
} else {
  for (const [f, text] of out) writeFileSync(f, text);
  console.log("RFC 9180 A.3.1 matched; wrote vectors/chrome-seal.json and chrome-release.json's v2");
}
}
