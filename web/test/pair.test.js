import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicKey } from "node:crypto";
import { base32, checkCode, newPairing, claimPairing, startPairing, WEB_PAIRING } from "../src/pair.js";

test("base32 is RFC 4648's, without padding", () => {
  const v = { "": "", f: "MY", fo: "MZXQ", foo: "MZXW6", foob: "MZXW6YQ", fooba: "MZXW6YTB", foobar: "MZXW6YTBOI" };
  for (const [plain, coded] of Object.entries(v)) assert.equal(base32(new TextEncoder().encode(plain)), coded);
});

test("the check code is every app's: the shared vector for the public key of private key 1 is LTJFF6", async () => {
  // P-256's generator: the public key of private key 1, as tafs-macos's pairing test and the phones' vector take it.
  const G = { kty: "EC", crv: "P-256", x: "axfR8uEsQkf4vOblY6RA8ncDfYEt6zOg9KE5RdiYwpY", y: "T-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU" };
  const spki = new Uint8Array(createPublicKey({ key: G, format: "jwk" }).export({ type: "spki", format: "der" }));
  assert.equal(await checkCode(spki), "LTJFF6");
});

test("a pairing makes a new key and KIFF's QR as the web device: a software key, no approval key", async () => {
  const p = await newPairing({ name: "Chrome · macOS", now: Date.parse("2026-12-18T05:00:00Z") });
  const f = JSON.parse(p.text);
  assert.equal(f.v, "kiff.pair.v1");
  assert.equal(f.platform, WEB_PAIRING.platform);
  assert.equal(f.kind, WEB_PAIRING.kind);
  assert.equal(f.key_store, "software");
  assert.equal(f.approval_pub, undefined);
  assert.match(p.check, /^[A-Z2-7]{6}$/);
  assert.ok(Date.parse(p.exp) - Date.parse("2026-12-18T05:00:00Z") <= 5 * 60 * 1000);
  assert.notEqual((await newPairing({ name: "x" })).pub, p.pub, "each pairing has its own key");
});

const answer = (status, body, seen = []) => async (url, init) => {
  seen.push({ url, init });
  if (url.endsWith("/logout")) return new Response(null, { status: 204 });
  return new Response(JSON.stringify(body), { status });
};

test("the claim keeps a session that asks the phone; one that would approve here is ended at once", async () => {
  const p = await newPairing({ name: "x" });
  assert.deepEqual(await claimPairing({ fetch: answer(200, { access_token: "t", tenant: "te", subject: "s", approval_mode: "phone" }), base: "https://k", pairing: p }), { session: { token: "t", tenant: "te", subject: "s", asksPhone: true } });
  const seen = [];
  assert.deepEqual(await claimPairing({ fetch: answer(200, { access_token: "t", approval_mode: "key" }, seen), base: "https://k", pairing: p }), { error: "not_view_only" });
  assert.equal(seen[1].url, "https://k/v1/auth/device/logout");
  assert.deepEqual(await claimPairing({ fetch: answer(400, { error: "authorization_pending" }), base: "https://k", pairing: p }), { pending: true });
  assert.deepEqual(await claimPairing({ fetch: answer(400, { error: "slow_down" }), base: "https://k", pairing: p }), { slowDown: true });
  assert.deepEqual(await claimPairing({ fetch: answer(400, { error: "expired_token" }), base: "https://k", pairing: p }), { expired: true });
  // A refusal is never a session, even one that carries a token.
  const kept = await claimPairing({ fetch: answer(400, { error: "access_denied", access_token: "t", approval_mode: "phone" }), base: "https://k", pairing: p });
  assert.equal(kept.session, undefined, "a 400 that carries a token keeps nothing");
});

test("a code renews itself before KIFF's 5 minutes, and a stopped pairing's late answer is dropped", async () => {
  let clock = Date.parse("2026-12-18T05:00:00Z");
  const shown = [];
  let done = 0;
  const fetch = answer(400, { error: "authorization_pending" });
  const stop = startPairing({ fetch, base: "https://k", name: "x", show: (p) => shown.push(p.nonce), done: () => done++, failed: () => assert.fail("no failure"), now: () => clock, sleep: async () => { clock += 60_000; } });
  // Waits for the renewal itself, not a fixed time: on a slow machine 50 ms wasn't always enough for the second code.
  for (let waited = 0; shown.length < 2 && waited < 2000; waited += 10) await new Promise((r) => setTimeout(r, 10));
  stop();
  assert.ok(shown.length >= 2, "renewed silently");
  assert.notEqual(shown[0], shown[1]);
  assert.equal(done, 0);
});

// A claim that hands over a session, then each logout recorded.
function handsOver(session, seen) {
  return async (url, init) => {
    seen.push({ url, auth: init?.headers?.authorization });
    if (url.endsWith("/v1/pair/claim")) return new Response(JSON.stringify({ access_token: "new", approval_mode: "phone", ...session }), { status: 200 });
    return new Response("{}", { status: 200 });
  };
}

// Waits until ok() holds, up to two seconds, rather than a fixed time: on a slow machine 50 ms wasn't always enough.
async function until(ok) {
  for (let waited = 0; !ok() && waited < 2000; waited += 10) await new Promise((r) => setTimeout(r, 10));
}

test("a pairing stopped while its claim is on its way signs the session it got out at KIFF, and keeps nothing", async () => {
  const seen = [];
  let done = 0, stop;
  const fetch = async (url, init) => { if (url.endsWith("/v1/pair/claim")) stop(); return handsOver({ tenant: "t1", subject: "s1" }, seen)(url, init); };
  stop = startPairing({ fetch, base: "https://k", name: "x", expect: { tenant: "t1", subject: "s1" }, show: () => {}, done: () => done++, failed: () => assert.fail("no failure"), sleep: async () => {} });
  await until(() => seen.some((x) => x.url.endsWith("/logout")));
  assert.equal(done, 0);
  assert.deepEqual(seen.filter((s) => s.url.endsWith("/logout")).map((s) => s.auth), ["Bearer new"]);
});

test("a phone on another account, or another person's, never switches this browser: its session is signed out, the pairing fails", async () => {
  for (const other of [{ tenant: "t2", subject: "s1" }, { tenant: "t1", subject: "s2" }]) {
    const seen = [];
    let done = 0, why;
    startPairing({ fetch: handsOver(other, seen), base: "https://k", name: "x", expect: { tenant: "t1", subject: "s1" }, show: () => {}, done: () => done++, failed: (w) => { why = w; }, sleep: async () => {} });
    await until(() => why && seen.some((x) => x.url.endsWith("/logout")));
    assert.equal(done, 0);
    assert.equal(why.kind, "another_account");
    assert.deepEqual(seen.filter((s) => s.url.endsWith("/logout")).map((s) => s.auth), ["Bearer new"]);
  }
  // Their own: kept.
  let kept;
  startPairing({ fetch: handsOver({ tenant: "t1", subject: "s1" }, []), base: "https://k", name: "x", expect: { tenant: "t1", subject: "s1" }, show: () => {}, done: (p, s) => { kept = s; }, failed: () => assert.fail("no failure"), sleep: async () => {} });
  await until(() => kept);
  assert.equal(kept.token, "new");
});

import { failureWords } from "../src/ui/pair.js";

test("a failed pairing says why in words: the network's line, a refusal's served words, else KIFF's status; never a raw code", () => {
  const w = (k, v) => `${k}${v ? JSON.stringify(v) : ""}`;
  assert.equal(failureWords(w, { kind: "offline" }), "error.offline");
  assert.equal(failureWords(w, { kind: "invalid_grant", status: 400, words: "That code was used." }), "That code was used.");
  assert.equal(failureWords(w, { kind: "invalid_grant", status: 400 }), 'error.kiff_answered{"status":400}');
  assert.equal(failureWords(w, undefined), "error.offline");
});

test("with no account or person to compare, a pairing fails closed: the claimed session is signed out, never switched to", async () => {
  for (const expect of [undefined, { tenant: "t1" }, { subject: "s1" }]) {
    const seen = [];
    let done = 0, why;
    startPairing({ fetch: handsOver({ tenant: "t1", subject: "s1" }, seen), base: "https://k", name: "x", expect, show: () => {}, done: () => done++, failed: (w) => { why = w; }, sleep: async () => {} });
    await until(() => why && seen.some((x) => x.url.endsWith("/logout")));
    assert.equal(done, 0);
    assert.equal(why.kind, "another_account");
    assert.deepEqual(seen.filter((s) => s.url.endsWith("/logout")).map((s) => s.auth), ["Bearer new"]);
  }
});

import { keepPaired } from "../src/pair.js";

test("a pairing keeps the new key and session first, then signs the old session out; a failed keep puts both back and signs the new one out", async () => {
  const run = async (failAt) => {
    const order = [];
    const store = { set: async (k, v) => { order.push(`store ${v}`); if (failAt === "store" && v === "newKey") throw new Error("x"); } };
    const watch = { keep: async (s) => { order.push(`keep ${s.token}`); if (failAt === "keep" && s.token === "new") throw new Error("x"); } };
    const fetch = async (url, init) => { order.push(`logout ${init.headers.authorization}`); return new Response(null, { status: 204 }); };
    const r = await keepPaired({ fetch, base: "https://k", store, watch, keyPair: "newKey", oldKey: "oldKey", old: { token: "old" }, session: { token: "new" } });
    return { r, order };
  };
  const ok = await run();
  assert.deepEqual(ok.r, { kept: true });
  assert.deepEqual(ok.order, ["store newKey", "keep new", "logout Bearer old"], "the old session ends only after the new one is kept");
  for (const at of ["store", "keep"]) {
    const bad = await run(at);
    assert.deepEqual(bad.r, { kept: false });
    assert.deepEqual(bad.order.slice(-3), ["store oldKey", "keep old", "logout Bearer new"], `${at}: both put back, the new session ended`);
    assert.ok(!bad.order.includes("logout Bearer old"), "the old session stays");
  }
});
