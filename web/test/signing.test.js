import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createPublicKey, createVerify, webcrypto } from "node:crypto";
import { requestMessage, signatureHeader, signingTime } from "../src/signing.js";
import { newKeyPair, publicSPKI } from "../../chrome/src/crypto.js";

// KIFF's worked example (`docs/desktop-client.md` §2.4), as tafs-macos's MessagesTests holds it.
const EX = {
  tenant: "01exampletenant0000000000",
  signedAt: "2026-11-14T18:00:00Z",
  body: '{"message":"kiff.window.v1","expires":"2026-11-14T18:05:00Z","nonce":"n0nce-example-0123456789"}',
  bodyHash: "88c1f44661cc6ee2767971ef3fba6a8d71569987695534fbf2cb26ad434a3f72",
  messageHash: "6190890c9dae8c613e2930d15dde98e98416dfd7074083219bdb017e5e6b74be",
  publicKey: "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEuq6uAMg3330eLgKNwjg8RTxXLfC164Fzksg+3gI1gJsyV4iDPzJLgLSiMHvLSfKZg1w8QqHS5+XNYdilwVT9Yg==",
  signature: "MEUCIBHu5hb8DkEcTgrMlRGZAqi4CSYe4Pb2UyeFztiUNs9YAiEAgzTPpXwDIEthTaifyK8u12QGLKNBT94E3kSf7CQkyaw=",
};

test("a request's message is KIFF's worked example, with no trailing line", () => {
  assert.equal(createHash("sha256").update(EX.body).digest("hex"), EX.bodyHash);
  const m = requestMessage({ tenant: EX.tenant, method: "POST", path: "/v1/me/window", bodyHash: EX.bodyHash, signedAt: EX.signedAt });
  assert.equal(createHash("sha256").update(m).digest("hex"), EX.messageHash);
  assert.ok(!m.endsWith("\n"));
  const key = createPublicKey({ key: Buffer.from(EX.publicKey, "base64"), format: "der", type: "spki" });
  assert.ok(createVerify("SHA256").update(m).verify(key, Buffer.from(EX.signature, "base64")), "KIFF's own signature holds over our message");
});

test("the header is t=<time>,v1=<DER base64>, over the exact body, and holds under the device key", async () => {
  const k = await newKeyPair();
  const body = '{"a":1}';
  const header = await signatureHeader(k.privateKey, { tenant: "t1", method: "POST", path: "/v1/x?y=1", body, signedAt: "2026-12-18T04:00:00.000Z" });
  const [, t, sig] = /^t=([^,]+),v1=(.+)$/.exec(header);
  assert.equal(t, "2026-12-18T04:00:00.000Z");
  const der = Buffer.from(sig, "base64");
  assert.equal(der[0], 0x30, "DER, not WebCrypto's raw r‖s");
  const hash = createHash("sha256").update(body).digest("hex");
  const message = ["kiff.request.v1", "t1", "POST", "/v1/x?y=1", hash, t].join("\n");
  const key = createPublicKey({ key: Buffer.from(await publicSPKI(k.publicKey)), format: "der", type: "spki" });
  assert.ok(createVerify("SHA256").update(message).verify(key, der));
  // Planted fault: another body's signature doesn't hold.
  const other = ["kiff.request.v1", "t1", "POST", "/v1/x?y=1", createHash("sha256").update('{"a":2}').digest("hex"), t].join("\n");
  assert.ok(!createVerify("SHA256").update(other).verify(key, der));
});

test("an empty body is hashed as no bytes", async () => {
  const k = await newKeyPair();
  const header = await signatureHeader(k.privateKey, { tenant: "t", method: "GET", path: "/v1/me", signedAt: "S" });
  const sig = header.split(",v1=")[1];
  const message = ["kiff.request.v1", "t", "GET", "/v1/me", createHash("sha256").update("").digest("hex"), "S"].join("\n");
  const key = createPublicKey({ key: Buffer.from(await publicSPKI(k.publicKey)), format: "der", type: "spki" });
  assert.ok(createVerify("SHA256").update(message).verify(key, Buffer.from(sig, "base64")));
});

test("a signing time is never the same twice, and is RFC 3339 in UTC", () => {
  const a = signingTime(1_800_000_000_000), b = signingTime(1_800_000_000_000);
  assert.notEqual(a, b);
  assert.match(a, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.ok(Date.parse(b) > Date.parse(a));
});

test("the device key can't be exported", async () => {
  const k = await newKeyPair();
  await assert.rejects(webcrypto.subtle.exportKey("pkcs8", k.privateKey));
});
