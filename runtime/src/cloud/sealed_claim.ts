/**
 * A Setup draft's claim secret, sealed by KIFF to tafs cloud's own key (docs/coach.md, "Coach on a computer that can't
 * approve"). A session that approves nothing may submit Setup's no-tools draft, but it never holds what mints the
 * agent's key: KIFF answers it with `sealed_claim` in place of `claim_secret`, and only tafs cloud can open it.
 *
 * The seal is HPKE (RFC 9180), base mode, single-shot: DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, AES-256-GCM, empty
 * AAD, info `kiff/sealed-claim/v1 <kid>`. On the wire: `<kid>.<base64url, no padding, of enc (32 bytes) ‖ ciphertext>`.
 * Its plaintext names what it's for: `{"v":1,"kid","tenant_id","draft_id","agent_id","claim_secret","expires_at"}`.
 *
 * Every way it can be wrong answers the same refusal, so a caller learns nothing from which check failed.
 */

/** The info string's prefix; the key id follows it, after one space. */
export const SEALED_CLAIM_INFO = "kiff/sealed-claim/v1 ";
const KID = /^[A-Za-z0-9_-]{1,64}$/;
const B64URL = /^[A-Za-z0-9_-]+$/;
/** DHKEM(X25519)'s encapsulated key, before the ciphertext. */
const ENC_BYTES = 32;
/** AES-256-GCM's tag: a ciphertext shorter than it holds nothing. */
const TAG_BYTES = 16;

/** One refusal for every failure: the kid, the seal, the version, the account, the draft, the agent or the time. */
export class SealedClaimRefused extends Error {
  constructor() { super("that sealed claim can't be opened here"); }
}

/** HPKE's single-shot open for the suite above. Kept apart so the one implementation is what tests and production use. */
export type HPKEOpen = (privateKey: Uint8Array, enc: Uint8Array, ciphertext: Uint8Array, info: Uint8Array) => Promise<Uint8Array>;

/** tafs cloud's opening key as its secret keeps it: `<kid>:<base64url X25519 private key>`. */
export interface OpeningKey { kid: string; privateKey: Uint8Array }

export function openingKeyOf(text: string): OpeningKey {
  const at = text.indexOf(":");
  const kid = text.slice(0, at).trim(), key = text.slice(at + 1).trim();
  if (at < 0 || !KID.test(kid) || !B64URL.test(key)) throw new Error("the sealed-claim key isn't <kid>:<base64url key>");
  const privateKey = new Uint8Array(Buffer.from(key, "base64url"));
  if (privateKey.length !== 32) throw new Error("the sealed-claim key isn't an X25519 private key");
  return { kid, privateKey };
}

/**
 * The claim secret inside `wire`, once every check holds: the wire's kid is this key's, the seal opens, the plaintext is
 * version 1 and names the same kid, `tenant`, `draft` and `agent`, and `now` is before its expiry.
 */
export async function openSealedClaim(wire: string, key: OpeningKey, expect: { tenant: string; draft: string; agent: string; now: Date }, open: HPKEOpen): Promise<string> {
  const dot = wire.indexOf(".");
  const kid = dot > 0 ? wire.slice(0, dot) : "";
  const body = dot > 0 ? wire.slice(dot + 1) : "";
  if (!KID.test(kid) || kid !== key.kid || !B64URL.test(body)) throw new SealedClaimRefused();
  const bytes = new Uint8Array(Buffer.from(body, "base64url"));
  if (bytes.length <= ENC_BYTES + TAG_BYTES) throw new SealedClaimRefused();
  let plain: Uint8Array;
  try {
    plain = await open(key.privateKey, bytes.subarray(0, ENC_BYTES), bytes.subarray(ENC_BYTES), new TextEncoder().encode(SEALED_CLAIM_INFO + kid));
  } catch {
    throw new SealedClaimRefused();
  }
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain)) as Record<string, unknown>;
  } catch {
    throw new SealedClaimRefused();
  }
  const expires = typeof p.expires_at === "string" ? Date.parse(p.expires_at) : NaN;
  if (p.v !== 1 || p.kid !== kid || p.tenant_id !== expect.tenant || p.draft_id !== expect.draft || p.agent_id !== expect.agent ||
      typeof p.claim_secret !== "string" || !p.claim_secret || !Number.isFinite(expires) || expect.now.getTime() >= expires) {
    throw new SealedClaimRefused();
  }
  return p.claim_secret;
}

/**
 * HPKE's single-shot open for the suite above, from the hpke-js library (RFC 9180), never one of our own. The suite is
 * fixed here: a blob sealed under any other suite doesn't open. `aad` is for RFC 9180's own vectors; a sealed claim's is
 * empty (`hpkeOpen`).
 */
export async function hpkeOpenWith(privateKey: Uint8Array, enc: Uint8Array, ciphertext: Uint8Array, info: Uint8Array, aad = new Uint8Array()): Promise<Uint8Array> {
  const { Aes256Gcm, CipherSuite, DhkemX25519HkdfSha256, HkdfSha256 } = await import("@hpke/core");
  const suite = new CipherSuite({ kem: new DhkemX25519HkdfSha256(), kdf: new HkdfSha256(), aead: new Aes256Gcm() });
  const recipientKey = await suite.kem.importKey("raw", privateKey.slice().buffer, false);
  return new Uint8Array(await suite.open({ recipientKey, enc, info }, ciphertext, aad));
}

export const hpkeOpen: HPKEOpen = (privateKey, enc, ciphertext, info) => hpkeOpenWith(privateKey, enc, ciphertext, info);
