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

import { createECDH, createHmac, createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, sign as nodeSign, verify as nodeVerify } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { signingBytes, b64u, bytes, concat } from "../chrome/src/crypto.js";

const ROOT = new URL("../", import.meta.url);
const hex = (h) => Uint8Array.from(Buffer.from(h, "hex"));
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

export { A31, INFO, deriveKeyPair, keyPair, seal, open, pad, aadOf, hex };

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
const releaseBytes = signingBytes(LABELS.release2, release);
const values = { username: "ana_test", password: "correct horse battery 7" };
const seals = release.fields.map(({ field_ref, part }, index) => {
  const aad = aadOf(releaseBytes, origin, field_ref, part, index);
  const s = seal(deriveKeyPair(seed(`phone-ephemeral-${index}`)), extension.pk, bytes(INFO), aad, pad(values[part]));
  if (s.sealed.length !== 65 + BUCKET + NT) throw new Error("seal length");
  return { field_ref, part, index, value: values[part], aad: b64u(aad), seal: b64u(s.sealed), box: s.sealed, aadBytes: aad };
});
for (const s of seals) {
  const pt = open(extension, bytes(INFO), s.aadBytes, s.box);
  const n = (pt[0] << 8) | pt[1];
  if (new TextDecoder().decode(pt.slice(2, 2 + n)) !== s.value || pt.slice(2 + n).some((b) => b !== 0)) throw new Error("open " + s.part);
}

// Each must fail to open: the extension's test runs every one.
const flip = (box, at) => { const b = box.slice(); b[at] ^= 0x01; return b; };
const [u, p] = seals;
const otherNonce = signingBytes(LABELS.release2, { ...release, nonce: "AAECAwQFBgcICQoLDA0OEA" });
const mustFail = [
  { name: "the two seals swapped", seal: p.box, aad: u.aadBytes },
  { name: "a seal from another release (its nonce changed)", seal: u.box, aad: aadOf(otherNonce, origin, "f1", "username", 0) },
  { name: "a seal made for another saved origin, opened on the release's own origin", seal: u.box, aad: aadOf(releaseBytes, "https://other.example", "f1", "username", 0) },
  { name: "the part flipped, username to password", seal: u.box, aad: aadOf(releaseBytes, origin, "f1", "password", 0) },
  { name: "another field", seal: u.box, aad: aadOf(releaseBytes, origin, "f2", "username", 0) },
  { name: "another index", seal: u.box, aad: aadOf(releaseBytes, origin, "f1", "username", 1) },
  { name: "one byte changed in enc", seal: flip(u.box, 10), aad: u.aadBytes },
  { name: "one byte changed in the ciphertext", seal: flip(u.box, 65 + 3), aad: u.aadBytes },
  { name: "one byte changed in the tag", seal: flip(u.box, u.box.length - 1), aad: u.aadBytes },
  { name: "a release v1 label over the same body", seal: u.box, aad: aadOf(signingBytes("tafs-chrome/release/v1", release), origin, "f1", "username", 0) },
].map((c) => {
  if (opens(extension, bytes(INFO), c.aad, c.seal)) throw new Error("opened, and must not: " + c.name);
  return { name: c.name, seal: b64u(c.seal), aad: b64u(c.aad) };
});

const sealVectors = {
  about: "The sealed fill's seal (docs/chrome.md, Sealed values): one HPKE seal per field of release v2, which the phone makes to the paired extension's encryption key and only the extension opens. RFC 9180 base mode, DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, AES-128-GCM, single shot (sequence 0). A seal is enc ‖ ciphertext ‖ tag, base64url without padding: 65 + 256 + 16 bytes. Made by scripts/chrome_seal_vectors.mjs, which checks itself against RFC 9180 A.3.1 first. Every key here is a test key from a fixed seed. KIFF and planque carry seals unread and never log them.",
  suite: { mode: 0, kem_id: KEM_ID, kdf_id: KDF_ID, aead_id: AEAD_ID, info: INFO },
  rfc9180_a3_1: A31,
  plaintext: { bucket: BUCKET, rule: "the value's UTF-8 length as 2 bytes big-endian, the value, then zero bytes up to 256; a value over 254 bytes isn't sealed (the phone refuses it before the fingerprint)" },
  aad: { rule: "len ‖ release_bytes ‖ len ‖ saved_origin ‖ len ‖ field_ref ‖ len ‖ part ‖ index: each len 4 bytes big-endian, index one byte (the field's place in the release's fields); release_bytes are release v2's signed bytes (chrome-release.json v2.signed_bytes)" },
  extension_key: {
    about: "The extension's encryption key, as the phone reads it from the Chrome's record and takes it only under the pinned signing key's signature. sk is the test key's, for the opener's tests only.",
    ikm: b64u(seed("extension-encryption-key")), sk: toHex(extension.sk), seal_pub: b64u(extension.pk),
    signed_body: sealKeyBody, label: LABELS.sealKey, signed_bytes: b64u(sealKeyBytes),
    signing_key_spki: b64u(new Uint8Array(signingPub.export({ format: "der", type: "spki" }))), sig: b64u(sealKeySig),
    must_not_seal: [{ name: "the signature over another chrome_id", signed_body: otherChrome, sig: b64u(sealKeySig) }],
  },
  release_v2_signed_bytes: b64u(releaseBytes),
  saved_origin: origin,
  seals: seals.map(({ field_ref, part, index, value, aad, seal: s }) => ({ field_ref, part, index, value, phone_ephemeral_ikm: b64u(seed(`phone-ephemeral-${index}`)), aad, seal: s })),
  must_fail_to_open: mustFail,
};

const releaseFile = new URL("vectors/chrome-release.json", ROOT);
const releaseVectors = JSON.parse(readFileSync(releaseFile, "utf8"));
releaseVectors.v2 = {
  about: "Release v2: one sheet and one fingerprint for 1 or 2 fields of one read on one origin. Signed as label tafs-chrome/release/v2 ‖ 0x00 ‖ JCS of {chrome_id, op, origin, read_id, fields: [{field_ref, part}], nonce, exp}, part username or password. The allow carries {v: 2, chrome_id, op, origin, read_id, fields, nonce, exp, sig, seals}, seals in fields order (chrome-seal.json). A v2 act is one step carrying fields: [{ref, part}], signed by planque, and the extension rebuilds the signed body from the step (op, read_id, fields) and the tab's live origin, taking only nonce and exp from the release, so a step whose fields aren't the release's fails the signature. An act with fields takes only a v: 2 release, and one with sealed only a v1: they never mix, and a v1 release carrying seals is refused.",
  label: LABELS.release2,
  body: release,
  signed_bytes: b64u(releaseBytes),
  act: { kind: "fill", fields: [{ ref: "f1", part: "username" }, { ref: "f2", part: "password" }] },
  checks: "before opening: v is 1 or 2 and picks the label; fields has 1 or 2 entries with distinct field_ref and distinct part; seals is as long as fields; each seal decodes as strict base64url to exactly 65 + 256 + 16 bytes, enc starting 0x04; else seal_invalid and nothing is filled",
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
