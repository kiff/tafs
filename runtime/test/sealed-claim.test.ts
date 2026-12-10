import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hpkeOpen, hpkeOpenWith, openingKeyOf, openSealedClaim, SEALED_CLAIM_INFO, SEALED_CLAIM_KEY_KEPT_MS, SealedClaimRefused, sealedClaimKey } from "../src/cloud/sealed_claim.js";
import { sealFor, testKeys } from "./sealed-claim-keys.js";

const CONTRACTS = new URL("../../contracts/", import.meta.url);
const hex = (s: string) => new Uint8Array(Buffer.from(s, "hex"));

/** KIFF's vector, kept valid by its own test (kiff/cloud `agentdrafts/testdata/sealed-claim-v1.json`), copied as is. */
const KIFF = JSON.parse(readFileSync(new URL("sealed-claim-v1.json", CONTRACTS), "utf8")) as {
  kid: string; private_key_b64url: string; now: string; info: string;
  open: { sealed_claim: string; tenant_id: string; draft_id: string; agent_id: string; claim_secret: string };
  refuse: Array<{ what: string; sealed_claim: string; tenant_id: string; draft_id: string; agent_id: string }>;
};
/** RFC 9180's own vector for this one suite, base mode. */
const RFC = JSON.parse(readFileSync(new URL("hpke-rfc9180-base-x25519-sha256-aes256gcm.json", CONTRACTS), "utf8")) as {
  kem_id: number; kdf_id: number; aead_id: number; skRm: string; enc: string; info: string; encryption: { aad: string; ct: string; pt: string };
};

describe("A Setup draft's sealed claim (KIFF seals it, tafs cloud opens it)", () => {
  it("opens RFC 9180's vector for DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, AES-256-GCM with the library's open", async () => {
    expect([RFC.kem_id, RFC.kdf_id, RFC.aead_id]).toEqual([0x20, 0x01, 0x02]);
    const pt = await hpkeOpenWith(hex(RFC.skRm), hex(RFC.enc), hex(RFC.encryption.ct), hex(RFC.info), hex(RFC.encryption.aad));
    expect(Buffer.from(pt).toString("hex")).toBe(RFC.encryption.pt);
  });

  it("opens KIFF's vector to its claim secret, and refuses each of its 7 cases with the one refusal", async () => {
    expect(KIFF.info).toBe(`${SEALED_CLAIM_INFO}${KIFF.kid}`);
    const key = openingKeyOf(`${KIFF.kid}:${KIFF.private_key_b64url}`);
    const now = new Date(KIFF.now);
    const o = KIFF.open;
    expect(await openSealedClaim(o.sealed_claim, key, { tenant: o.tenant_id, draft: o.draft_id, agent: o.agent_id, now }, hpkeOpen)).toBe(o.claim_secret);
    expect(KIFF.refuse.length).toBe(7);
    expect(KIFF.refuse.map((r) => r.what)).toContain("another agent");
    for (const r of KIFF.refuse) {
      await expect(openSealedClaim(r.sealed_claim, key, { tenant: r.tenant_id, draft: r.draft_id, agent: r.agent_id, now }, hpkeOpen), r.what).rejects.toBeInstanceOf(SealedClaimRefused);
    }
  });

  it("refuses at the expiry itself, another account, another draft, another agent, another version, a missing secret and a short blob", async () => {
    const keys = await testKeys();
    const key = openingKeyOf(keys.secret);
    const at = new Date("2026-12-10T03:00:00Z");
    const plain = { v: 1, kid: keys.kid, tenant_id: "t_acme", draft_id: "drf_setup", agent_id: "setup", claim_secret: "dcs_s", expires_at: "2026-12-10T04:00:00Z" };
    const open = (wire: string, now = at, tenant = "t_acme", draft = "drf_setup") => openSealedClaim(wire, key, { tenant, draft, agent: "setup", now }, hpkeOpen);
    expect(await open(await sealFor(keys, plain))).toBe("dcs_s");
    for (const [what, wire, now, tenant, draft] of [
      ["at its expiry", await sealFor(keys, plain), new Date("2026-12-10T04:00:00Z")],
      ["another account", await sealFor(keys, plain), at, "t_other"],
      ["another draft", await sealFor(keys, plain), at, "t_acme", "drf_other"],
      ["another agent", await sealFor(keys, { ...plain, agent_id: "nora" }), at],
      ["no agent", await sealFor(keys, { ...plain, agent_id: undefined }), at],
      ["version 2", await sealFor(keys, { ...plain, v: 2 }), at],
      ["another kid inside", await sealFor(keys, { ...plain, kid: "other" }), at],
      ["no claim secret", await sealFor(keys, { ...plain, claim_secret: "" }), at],
      ["no expiry", await sealFor(keys, { ...plain, expires_at: undefined }), at],
      ["sealed without the kid in info", await sealFor(keys, plain, SEALED_CLAIM_INFO.trimEnd()), at],
      // Sealed to this very key, but under another kid throughout (the wire, info and plaintext): only the wire's kid,
      // compared with the key's, refuses it.
      ["another kid, sealed to this key", await sealFor({ ...keys, kid: "other" }, { ...plain, kid: "other" }), at],
      ["too short", `${keys.kid}.${Buffer.alloc(40).toString("base64url")}`, at],
      ["no kid", Buffer.alloc(80).toString("base64url"), at],
    ] as Array<[string, string, Date, string?, string?]>) {
      await expect(open(wire, now, tenant, draft), what).rejects.toBeInstanceOf(SealedClaimRefused);
    }
  });

  it("keeps its key out of every refusal", async () => {
    const keys = await testKeys();
    const key = openingKeyOf(keys.secret);
    const err = await openSealedClaim(`${keys.kid}.AAAA`, key, { tenant: "t_acme", draft: "drf_setup", agent: "setup", now: new Date() }, hpkeOpen).catch((e: Error) => e);
    expect(String(err)).not.toContain(keys.secret.split(":")[1]);
    expect(() => openingKeyOf("no-colon")).toThrow(/isn't <kid>:<base64url key>/);
  });
});

describe("tafs cloud's opening key, read from its own secret", () => {
  it("is read once and kept for 10 minutes, then read again, so a new kid reaches a running container", async () => {
    let at = 0, reads = 0;
    const key = sealedClaimKey(async () => `k${++reads}:x`, () => at);
    expect(await key()).toBe("k1:x");
    at = SEALED_CLAIM_KEY_KEPT_MS - 1;
    expect(await key()).toBe("k1:x");
    at = SEALED_CLAIM_KEY_KEPT_MS;
    expect(await key()).toBe("k2:x");
    expect(reads).toBe(2);
  });

  it("doesn't keep a read that fails: the next call reads again", async () => {
    let reads = 0;
    const key = sealedClaimKey(async () => { if (++reads === 1) throw new Error("throttled"); return "k:x"; }, () => 0);
    await expect(key()).rejects.toThrow("throttled");
    expect(await key()).toBe("k:x");
    expect(reads).toBe(2);
  });
});
