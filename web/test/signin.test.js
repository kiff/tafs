import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createPublicKey } from "node:crypto";
import { newTrip, authorizeURL, keepTrip, readReturn, tokenBody, exchange, CLIENT_ID } from "../src/signin.js";
import { newKeyPair } from "../../chrome/src/crypto.js";

function tab() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test("a trip: a 43-character verifier, its S256 challenge, and a 128-bit state", async () => {
  const t = await newTrip();
  assert.equal(t.verifier.length, 43);
  assert.equal(t.challenge, createHash("sha256").update(t.verifier).digest("base64url"));
  assert.equal(Buffer.from(t.state, "base64url").length, 16);
  assert.notEqual((await newTrip()).state, t.state);
});

test("KIFF's authorize address names the client, the way back, PKCE S256 and the state", async () => {
  const t = await newTrip();
  const u = new URL(authorizeURL("https://api.kiff.dev", t, "https://tafs.kiff.dev/", "pt-BR"));
  assert.equal(u.origin + u.pathname, "https://api.kiff.dev/oauth/authorize");
  const q = Object.fromEntries(u.searchParams);
  assert.deepEqual(q, { response_type: "code", client_id: CLIENT_ID, redirect_uri: "https://tafs.kiff.dev/", code_challenge: t.challenge, code_challenge_method: "S256", state: t.state, ui_locales: "pt" });
  assert.equal(q.code_verifier, undefined, "the verifier never leaves this tab");
});

test("the way back is taken only with this tab's state, once, and the code leaves the address first", async () => {
  const s = tab();
  const t = await newTrip();
  keepTrip(s, t, "2026-12-01");
  let cleaned = 0;
  const back = readReturn(`https://tafs.kiff.dev/?code=c1&state=${t.state}`, s, () => cleaned++);
  assert.deepEqual(back, { code: "c1", verifier: t.verifier, termsVersion: "2026-12-01" });
  assert.equal(cleaned, 1);
  assert.equal(readReturn(`https://tafs.kiff.dev/?code=c1&state=${t.state}`, s, () => cleaned++), undefined, "a trip is used once");
});

test("another state's code is never traded; a declined page says so; a plain visit is no return", async () => {
  const s = tab();
  const t = await newTrip();
  keepTrip(s, t, "v");
  let cleaned = 0;
  assert.equal(readReturn("https://tafs.kiff.dev/?code=c1&state=someone-elses", s, () => cleaned++), undefined);
  assert.equal(cleaned, 1, "even a wrong state's code leaves the address");
  keepTrip(s, t, "v");
  assert.deepEqual(readReturn(`https://tafs.kiff.dev/?error=access_denied&state=${t.state}`, s, () => {}), { declined: "access_denied" });
  assert.equal(readReturn("https://tafs.kiff.dev/", s, () => assert.fail("nothing to clean")), undefined);
});

test("the token request: the code's half and a view-only device, with no approval key", async () => {
  const k = await newKeyPair();
  const b = await tokenBody({ code: "c", verifier: "v", termsVersion: "2026-12-01", redirect: "https://tafs.kiff.dev/", keyPair: k, name: "Chrome · macOS" });
  assert.deepEqual(Object.keys(b).sort(), ["approval", "client_id", "code", "code_verifier", "device_name", "key_store", "platform", "public_key", "redirect_uri", "terms_version"]);
  assert.equal(b.platform, "web");
  assert.equal(b.approval, "passkey");
  assert.equal(b.key_store, "software");
  assert.equal(b.approval_public_key, undefined);
  // KIFF reads the key as standard base64 of its SPKI DER (auth.ParseDeviceKey).
  const key = createPublicKey({ key: Buffer.from(b.public_key, "base64"), format: "der", type: "spki" });
  assert.equal(key.asymmetricKeyDetails.namedCurve, "prime256v1");
});

function fetchOnce(status, body, seen = []) {
  return async (url, init) => {
    seen.push({ url, init });
    if (url.endsWith("/logout")) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
}

test("a view-only session is kept", async () => {
  const r = await exchange({ fetch: fetchOnce(200, { access_token: "tok", tenant: "t", subject: "s", approval_mode: "view" }), kiff: "https://k", body: {} });
  assert.deepEqual(r, { session: { token: "tok", tenant: "t", subject: "s" } });
});

test("a session that could approve is signed out at once and never kept", async () => {
  const seen = [];
  const r = await exchange({ fetch: fetchOnce(200, { access_token: "tok", tenant: "t", approval_mode: "phone" }, seen), kiff: "https://k", body: {} });
  assert.deepEqual(r, { error: "not_view_only" });
  assert.equal(seen[1].url, "https://k/v1/auth/device/logout");
  assert.equal(seen[1].init.headers.authorization, "Bearer tok");
});

test("KIFF's refusals come back by their word", async () => {
  assert.equal((await exchange({ fetch: fetchOnce(409, { error: "terms_outdated" }), kiff: "https://k", body: {} })).error, "terms_outdated");
  assert.deepEqual(await exchange({ fetch: fetchOnce(403, { error: "unsupported_client", words: "Not on yet" }), kiff: "https://k", body: {} }), { error: "unsupported_client", words: "Not on yet" });
  assert.equal((await exchange({ fetch: async () => new Response("x", { status: 502 }), kiff: "https://k", body: {} })).error, "502");
});
