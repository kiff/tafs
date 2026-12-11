// The sealed fill's open (docs/chrome.md, "Release v2 and the seal"): one or two values the paired phone sealed to this
// extension's own encryption key, for one fill it signed. Nothing here types a value or keeps one: the runner calls it only
// for a step carrying a checked release, behind the sealed-fill switch, and every refusal is `seal_invalid`.
//
// HPKE (RFC 9180) base mode, DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, AES-128-GCM, single shot. WebCrypto has ECDH, HMAC and
// AES-GCM but not HPKE, and its HKDF doesn't give Extract and Expand apart, so the key schedule is built on HMAC here, with
// no library. It is checked against RFC 9180's own A.3.1 vector and vectors/chrome-seal.json.

import { bytes, concat, fromB64u, b64u, sha256, sign, signingBytes, verify } from "./crypto.js";
import { RELEASE_MAX_AHEAD_MS } from "./protocol.js";

export const SEAL = Object.freeze({
  info: "tafs-chrome/seal/v1", // HPKE's info for every seal
  releaseV2: "tafs-chrome/release/v2", // the phone signs one fill of 1 or 2 fields
  sealKey: "tafs-chrome/seal-key/v1", // this extension signs its encryption key, for the phone to take it
});

/** A seal is enc ‖ ciphertext ‖ tag: an uncompressed P-256 point, the 256-byte bucket, AES-GCM's 16-byte tag. */
export const ENC_BYTES = 65;
export const BUCKET = 256;
export const SEAL_BYTES = ENC_BYTES + BUCKET + 16;
/** The longest value a bucket holds: 2 bytes of length, then the value. */
export const MAX_VALUE = 254;
export const PARTS = Object.freeze(["username", "password"]);

const subtle = globalThis.crypto.subtle;
const ECDH = { name: "ECDH", namedCurve: "P-256" };

/** Every refusal here is one error, `seal_invalid`, with nothing of the value or the seal in it. */
export class SealInvalid extends Error {
  constructor() {
    super("seal_invalid");
    this.code = "seal_invalid";
  }
}

function refuse() {
  throw new SealInvalid();
}

function i2osp(n, len) {
  const out = new Uint8Array(len);
  for (let i = len - 1; i >= 0; i--) {
    out[i] = n & 0xff;
    n = Math.floor(n / 256);
  }
  return out;
}

async function hmac(key, data) {
  // HKDF-Extract with an empty salt uses a key of HashLen zeros (RFC 5869 2.2).
  const k = await subtle.importKey("raw", key.length ? key : new Uint8Array(32), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await subtle.sign("HMAC", k, data));
}

async function expand(prk, info, len) {
  let t = new Uint8Array(0);
  let out = new Uint8Array(0);
  for (let i = 1; out.length < len; i++) {
    t = await hmac(prk, concat(t, info, new Uint8Array([i])));
    out = concat(out, t);
  }
  return out.slice(0, len);
}

const HPKE_V1 = bytes("HPKE-v1");
const KEM_ID = concat(bytes("KEM"), i2osp(0x0010, 2));
const SUITE_ID = concat(bytes("HPKE"), i2osp(0x0010, 2), i2osp(0x0001, 2), i2osp(0x0001, 2));
const EMPTY = new Uint8Array(0);

const labeledExtract = (suite, salt, label, ikm) => hmac(salt, concat(HPKE_V1, suite, bytes(label), ikm));
const labeledExpand = (suite, prk, label, info, len) => expand(prk, concat(i2osp(len, 2), HPKE_V1, suite, bytes(label), info), len);

/**
 * HPKE base-mode key schedule for one received `enc`: the shared secret, the AES key and the base nonce. `recipient` is the
 * private ECDH key (never exported), `recipientPub` its raw public point, for the KEM context.
 */
export async function schedule(recipient, recipientPub, enc, info) {
  const pkE = await subtle.importKey("raw", enc, ECDH, false, []);
  const dh = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: pkE }, recipient, 256));
  const eaePrk = await labeledExtract(KEM_ID, EMPTY, "eae_prk", dh);
  const shared = await labeledExpand(KEM_ID, eaePrk, "shared_secret", concat(enc, recipientPub), 32);
  dh.fill(0);
  const context = concat(
    new Uint8Array([0]),
    await labeledExtract(SUITE_ID, EMPTY, "psk_id_hash", EMPTY),
    await labeledExtract(SUITE_ID, EMPTY, "info_hash", info),
  );
  const secret = await labeledExtract(SUITE_ID, shared, "secret", EMPTY);
  const key = await labeledExpand(SUITE_ID, secret, "key", context, 16);
  const nonce = await labeledExpand(SUITE_ID, secret, "base_nonce", context, 12);
  return { shared, key, nonce };
}

/** Opens one HPKE single-shot ciphertext (sequence 0). Any failure, a bad point or tag included, is `seal_invalid`. */
export async function open(recipient, recipientPub, enc, ciphertext, aad, info = bytes(SEAL.info)) {
  let keys;
  try {
    keys = await schedule(recipient, recipientPub, enc, info);
    const aes = await subtle.importKey("raw", keys.key, "AES-GCM", false, ["decrypt"]);
    return new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: keys.nonce, additionalData: aad }, aes, ciphertext));
  } catch {
    return refuse();
  } finally {
    if (keys) for (const k of [keys.shared, keys.key, keys.nonce]) k.fill(0);
  }
}

/**
 * The seal's AAD: len ‖ release_bytes ‖ len ‖ saved_origin ‖ len ‖ field_ref ‖ len ‖ part ‖ index, each len 4 bytes
 * big-endian and index one byte, the field's place in the release's fields. The extension builds it itself, from the release
 * it checked, the tab's live origin and the step; it never takes one from outside.
 */
export function aadFor(releaseBytes, savedOrigin, fieldRef, part, index) {
  const lp = (b) => concat(i2osp(b.length, 4), b);
  return concat(lp(releaseBytes), lp(bytes(savedOrigin)), lp(bytes(fieldRef)), lp(bytes(part)), new Uint8Array([index]));
}

/**
 * The value from an opened bucket, strictly: 2 bytes of length, at most 254, the value as UTF-8, then only zero bytes up to
 * 256. Anything else is `seal_invalid`, never a best-effort value. The bucket is zeroed either way.
 */
export function unpad(bucket) {
  try {
    if (!(bucket instanceof Uint8Array) || bucket.length !== BUCKET) return refuse();
    const n = (bucket[0] << 8) | bucket[1];
    if (n > MAX_VALUE) return refuse();
    for (let i = 2 + n; i < BUCKET; i++) if (bucket[i] !== 0) return refuse();
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bucket.subarray(2, 2 + n));
    } catch {
      return refuse();
    }
  } finally {
    if (bucket instanceof Uint8Array) bucket.fill(0);
  }
}

/**
 * An allow's shape, before its signature or any seal is read: v 2; 1 or 2 fields with distinct field_ref and distinct part,
 * each part username or password, each with a seal_sha256 of 43 strict base64url characters; as many seals as fields, each strict base64url of exactly 337 bytes with enc starting 0x04;
 * no two seals sharing an enc. Returns the decoded seals; anything else is `seal_invalid`.
 */
export function checkAllowShape(allow) {
  if (!allow || typeof allow !== "object" || allow.v !== 2) return refuse();
  const { fields, seals } = allow;
  if (!Array.isArray(fields) || fields.length < 1 || fields.length > 2) return refuse();
  for (const f of fields) {
    if (!f || typeof f !== "object" || typeof f.field_ref !== "string" || !f.field_ref || !PARTS.includes(f.part)) return refuse();
    if (typeof f.seal_sha256 !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(f.seal_sha256)) return refuse();
  }
  if (new Set(fields.map((f) => f.field_ref)).size !== fields.length) return refuse();
  if (new Set(fields.map((f) => f.part)).size !== fields.length) return refuse();
  if (!Array.isArray(seals) || seals.length !== fields.length) return refuse();
  const decoded = seals.map((s) => {
    let b;
    try {
      b = fromB64u(s);
    } catch {
      return refuse();
    }
    if (b.length !== SEAL_BYTES || b[0] !== 0x04) return refuse();
    return b;
  });
  const encs = decoded.map((b) => b64u(b.subarray(0, ENC_BYTES)));
  if (new Set(encs).size !== encs.length) return refuse();
  return decoded;
}

/** The fields a v2 act names, as the release signs them: the step's own `[{ref, part}]`, in its order. */
export function fieldsOf(step) {
  const fields = step && step.act && step.act.fields;
  if (!Array.isArray(fields)) return null;
  return fields.map((f) => ({ field_ref: f && f.ref, part: f && f.part }));
}

/**
 * Checks a v2 release for this step, live: the shape; the fields the step names are the release's, in order; each field's
 * `seal_sha256` is the SHA-256 of the seal it received; the phone's `tafs-chrome/release/v2` signature over the body rebuilt
 * from the step, those digests and the tab's live top-level `origin`, taking only `nonce` and `exp` from the release; and
 * `exp` within its window. HPKE base mode lets anyone with this extension's public key make a seal that opens, so only the
 * digests inside the signature say the seals are the phone's. Returns the signed body, the decoded seals and the seals'
 * context (the signed bytes without the digests, which their AAD binds), or throws `seal_invalid`. An act with `sealed`
 * (v1) never comes here.
 */
export async function checkReleaseV2(release, { phoneKey, chromeId, step, origin, now = Date.now() }) {
  const seals = checkAllowShape(release);
  if (!step || typeof step.id !== "string" || typeof step.read_id !== "string" || !step.read_id) return refuse();
  if (step.act && step.act.sealed !== undefined) return refuse();
  const fields = fieldsOf(step);
  if (!fields || JSON.stringify(fields) !== JSON.stringify(release.fields.map((f) => ({ field_ref: f.field_ref, part: f.part })))) return refuse();
  if (typeof release.nonce !== "string" || typeof release.exp !== "number" || release.exp < now || release.exp > now + RELEASE_MAX_AHEAD_MS) return refuse();
  if (release.chrome_id !== chromeId || release.op !== step.id || release.origin !== origin || release.read_id !== step.read_id) return refuse();
  // Each digest is computed here from the seal received, never taken from the release.
  const digests = await Promise.all(seals.map(async (seal) => b64u(await sha256(seal))));
  if (digests.some((d, i) => release.fields[i].seal_sha256 !== d)) return refuse();
  const context = { chrome_id: chromeId, op: step.id, origin, read_id: step.read_id, fields, nonce: release.nonce, exp: release.exp };
  const body = { ...context, fields: fields.map((f, i) => ({ ...f, seal_sha256: digests[i] })) };
  if (!(await verify(phoneKey, SEAL.releaseV2, body, release.sig))) return refuse();
  // The seals' context: label ‖ 0x00 ‖ JCS of the body without the digests (a seal can't be in its own AAD).
  return { body, seals, contextBytes: signingBytes(SEAL.releaseV2, context) };
}

/**
 * Opens every seal of a checked release, in fields order, each under the AAD built here from the seals' context, the tab's
 * live origin (the saved detail's origin must be the page's, exactly), the field, the part and its place. Returns the
 * values, or throws `seal_invalid` at the first that doesn't open or unpad, having zeroed what it opened.
 */
export async function openAll(checked, { recipient, recipientPub, origin }) {
  const values = [];
  try {
    for (let i = 0; i < checked.seals.length; i++) {
      const { field_ref, part } = checked.body.fields[i];
      const seal = checked.seals[i];
      const aad = aadFor(checked.contextBytes, origin, field_ref, part, i);
      values.push(unpad(await open(recipient, recipientPub, seal.subarray(0, ENC_BYTES), seal.subarray(ENC_BYTES), aad)));
    }
    return values;
  } catch {
    values.length = 0;
    return refuse();
  }
}

/** A new encryption key pair for this extension: ECDH P-256, its private half not extractable, kept beside the signing key. */
export async function newSealKey() {
  return subtle.generateKey(ECDH, false, ["deriveBits"]);
}

/** The public point, raw and uncompressed (65 bytes, 0x04 first), as the phone seals to it. */
export async function sealPub(publicKey) {
  return new Uint8Array(await subtle.exportKey("raw", publicKey));
}

/**
 * The encryption key as the phone takes it: `{chrome_id, seal_pub, created}` signed by this extension's pinned signing key
 * under `tafs-chrome/seal-key/v1`, so no server can put a key of its own in its place.
 */
export async function signedSealKey(signingKey, { chromeId, sealPublic, created }) {
  const body = { chrome_id: chromeId, seal_pub: b64u(sealPublic), created };
  return { ...body, sig: await sign(signingKey, SEAL.sealKey, body) };
}

/** Whether a signed encryption key is `signingPublic`'s, for `chromeId`: what the phone checks before it seals anything. */
export async function checkSealKey(signed, { signingPublic, chromeId }) {
  if (!signed || signed.chrome_id !== chromeId || typeof signed.seal_pub !== "string" || typeof signed.created !== "number") return false;
  let pub;
  try {
    pub = fromB64u(signed.seal_pub);
  } catch {
    return false;
  }
  if (pub.length !== ENC_BYTES || pub[0] !== 0x04) return false;
  return verify(signingPublic, SEAL.sealKey, { chrome_id: signed.chrome_id, seal_pub: signed.seal_pub, created: signed.created }, signed.sig);
}


/**
 * This extension's encryption key for its pairing, kept in `store` (the kept IndexedDB store, wiped with the pairing) under
 * `seal_key`: made once per pairing, its private half not extractable, and signed by the pairing's signing key for that
 * `chrome_id`. A kept key signed for another pairing is replaced. Returns `{recipient, recipientPub, signed}`.
 */
export async function keptSealKey(store, { signingKey, chromeId, now = Date.now() }) {
  const kept = await store.get("seal_key");
  if (kept && kept.signed && kept.signed.chrome_id === chromeId && kept.privateKey && kept.pub instanceof Uint8Array) {
    return { recipient: kept.privateKey, recipientPub: kept.pub, signed: kept.signed };
  }
  const pair = await newSealKey();
  const pub = await sealPub(pair.publicKey);
  const signed = await signedSealKey(signingKey, { chromeId, sealPublic: pub, created: now });
  await store.set("seal_key", { privateKey: pair.privateKey, pub, signed });
  return { recipient: pair.privateKey, recipientPub: pub, signed };
}
