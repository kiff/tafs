import { SEALED_CLAIM_INFO } from "../src/cloud/sealed_claim.js";

/** A throwaway X25519 key pair made in the test, never a real one: `secret` is the form tafs cloud's secret keeps it in. */
export interface TestKeys { kid: string; secret: string; publicKey: CryptoKey }

async function suite() {
  const { Aes256Gcm, CipherSuite, DhkemX25519HkdfSha256, HkdfSha256 } = await import("@hpke/core");
  return new CipherSuite({ kem: new DhkemX25519HkdfSha256(), kdf: new HkdfSha256(), aead: new Aes256Gcm() });
}

export async function testKeys(kid = "test-kid"): Promise<TestKeys> {
  const s = await suite();
  const pair = await s.kem.generateKeyPair();
  const raw = new Uint8Array(await s.kem.serializePrivateKey(pair.privateKey));
  return { kid, secret: `${kid}:${Buffer.from(raw).toString("base64url")}`, publicKey: pair.publicKey };
}

/** Seals `plain` as KIFF does (sealed-claim-v1): `<kid>.<base64url(enc ‖ ciphertext)>`. `info` may be given to plant a wrong one. */
export async function sealFor(keys: TestKeys, plain: Record<string, unknown>, info = SEALED_CLAIM_INFO + keys.kid): Promise<string> {
  const s = await suite();
  const { ct, enc } = await s.seal({ recipientPublicKey: keys.publicKey, info: new TextEncoder().encode(info) }, new TextEncoder().encode(JSON.stringify(plain)));
  return `${keys.kid}.${Buffer.concat([Buffer.from(enc), Buffer.from(ct)]).toString("base64url")}`;
}
